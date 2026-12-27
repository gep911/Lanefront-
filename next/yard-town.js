// Lanefront "next" renderer: the town in a base (yard.js plans it, yard-parts.js melts it into the base's meshes): the HQ's square and all that
// stands on it, the front gate over the main street, and rows of small houses along the streets, whose people work in the buildings the player
// has placed. All of it is scenery on ground nobody has built on: a new building takes its place and the row closes up round it.
// Besides: how a player's own building is turned a little and which colour its roof is (leanOf, roofOf), view only, always the same for its spot.
import { own, stones, barrel, crate, sacks, bags, pennant, brazier, column, candles, stack, casks, firewood, cart, lorry, drape, GATES, LAMP, greatWall, greatStakes, rampart, bagwall, jersey, plinth, bare, NOCAP, dist, face } from './yard-sets.js';
import { BLD, decode } from './blds.js';

const P2 = Math.PI / 2, TAU = Math.PI * 2;
const STONE = { 1: 'field', 2: 'cut', 3: 'conc', 4: 'conc', 5: 'black' }, FINE = { 1: 'cut', 2: 'cut', 3: 'conc', 4: 'conc', 5: 'cut' };
const blaze = (b, y, k = 1) => { for (const [x, z, h, r] of [[0, 0, 4.4, 1], [0.9, 0.5, 2.9, 0.7], [-0.8, -0.6, 2.5, 0.65], [-0.2, 0.9, 1.9, 0.6]]) b.move(8, x * k, y, z * k).paint([0.6, 0.2, 0.034], 2).lathe([[r * 0.7 * k, y, 1.7], [r * k, y + h * 0.28 * k, 1.3], [r * 0.42 * k, y + h * 0.66 * k, 0.72], [0, y + h * k, 0.34]], 5, 'glow', { x: x * k, z: z * k, cap: false }).move(); }; // (a fire of a few tongues)
const drumOf = (b, r, y0, y1, mat, c = 1, n = 12, k = 0.985) => b.paint(c).lathe([[r, y0], [r * k, y1]], n, mat); // (one round step or drum)

// ---------------------------------------------------------------- the square
// what stands on top of its monument, race by race; y: where its foot is. About 12 px high
const TOP = {
  human(b, y) { // a knight in bronze, his sword up, his side's shield on his arm
    b.at(0, y, 0); b.paint([0.92, 0.86, 0.72]).lathe([[2.3, 0], [1.7, 3], [1.9, 6.6], [1.2, 7.8]], 7, 'brass').lathe([[0.8, 7.8], [1.15, 8.9], [0.3, 10.4]], 6, 'brass').pole([0, 6.8, 1.6], [2, 9.4, 2.9], 0.6, 0.5, 4, 'brass', NOCAP).pole([2, 8.6, 2.9], [2.6, 17, 3.1], 0.34, 0.12, 4, 'brass', NOCAP).box(0.5, 0.5, 2.4, 'brass', { x: 2.05, y: 9.6, z: 2.95, bottom: true });
    b.paint(1, 1).box(3, 4.2, 0.6, 'canvas', { x: 0.8, y: 3, z: -2.4, bottom: true, k: [0.8, 1] }); b.up();
  },
  elf(b, y) { // three blades of pale stone that hold a light
    b.at(0, y, 0); for (let i = 0; i < 3; i++) { const t = i * TAU / 3, c = Math.cos(t), s = Math.sin(t); b.paint([1.1, 1.1, 1.04]).pole([c * 2.6, 0, s * 2.6], [c * 3.6, 7, s * 3.6], 0.9, 0.6, 4, 'cut', NOCAP).pole([c * 3.6, 7, s * 3.6], [c * 1.1, 14.6, s * 1.1], 0.6, 0.1, 4, 'cut', NOCAP); }
    b.paint([0.05, 0.42, 0.34], 2).lathe([[0, 3.6], [1.5, 6.2], [0, 10.4]], 6, 'glow').up();
  },
  dwarf(b, y) { // an anvil and a hammer, of iron and brass
    b.at(0, y, 0); b.paint(1.1).box(5.6, 2.6, 4.6, 'iron', { c: 0.4 }).box(3, 2.4, 2.6, 'iron', { y: 2.6 }).box(9.4, 2.6, 4, 'iron', { y: 5, c: 0.5 }).paint(1.1).box(9.6, 0.7, 4.2, 'brass', { y: 5.6 }); b.paint(1.1).pole([-1, 7.6, -0.6], [3, 14.4, -0.6], 0.5, 0.5, 5, 'wood', NOCAP).box(3, 3.2, 5.4, 'brass', { x: 3, y: 13, z: -0.6, rz: -0.5, c: 0.4, bottom: true }); b.up();
  },
  orc(b, y) { // a horned skull over a fire
    b.at(0, y, 0); b.paint([1.05, 1, 0.84]).lathe([[1.7, 0.4], [2.6, 2.6], [2.7, 4.8], [1.4, 6.8]], 7, 'paint').paint([0.05, 0.03, 0.02]).box(0.3, 1.5, 1.2, 'white', { x: 2.55, y: 3.2, z: -1.1 }).box(0.3, 1.5, 1.2, 'white', { x: 2.55, y: 3.2, z: 1.1 }).paint([1.1, 1.02, 0.82]); for (const s of [-1, 1]) b.pole([0, 4.6, s * 2.2], [0.4, 7, s * 6.2], 0.9, 0.6, 5, 'paint', NOCAP).pole([0.4, 7, s * 6.2], [1.6, 12, s * 6.8], 0.6, 0.1, 5, 'paint', NOCAP); blaze(b, 6.2, 1.1); b.up();
  }
};
// the monument itself: steps, a basin or a plinth, the column, what stands on it
const monument = (race, age) => b => {
  const m = STONE[age], f = FINE[age], top = TOP[race] || TOP.human; b.ao = 5; b.low = 0.72;
  drumOf(b, 11.4, 0, 1.2, f, 1.02); drumOf(b, 9.4, 1.2, 2.4, f, 1.1);
  if (age < 3) { // a well: a round basin, water in it
    b.paint(1.05).lathe([[7.6, 2.4], [7.9, 5.2]], 12, m, { cap: false }).paint(1.2).lathe([[8.1, 5.2], [8.1, 5.9], [6.5, 5.9], [6.4, 4.4]], 12, f, { cap: false }).paint([0.07, 0.15, 0.18]).lathe([[6.5, 4.9], [0.01, 4.95]], 12, 'white', { cap: false });
    b.paint(1.05).lathe([[3, 2.4], [2.6, 6], [1.7, 7], [1.5, 13.4], [2.6, 14.6], [2.7, 15.6]], 9, f); for (let i = 0; i < 4; i++) { const t = i * P2 + 0.78; b.paint([0.42, 0.55, 0.6]).pole([Math.cos(t) * 2, 10.4, Math.sin(t) * 2], [Math.cos(t) * 4.8, 4.9, Math.sin(t) * 4.8], 0.16, 0.3, 3, 'white', NOCAP); } top(b, 15.6);
  } else if (age < 5) { // a plinth with the side's colours round it
    b.paint(1.04).box(9, 3, 9, f, { y: 2.4, c: 0.4 }).box(6.2, 9.4, 6.2, f, { y: 5.4, c: 0.3, k: [0.84, 0.84] }).box(6.6, 1.1, 6.6, f, { y: 14.8, c: 0.3 }); for (let i = 0; i < 4; i++) { b.at(0, 0, 0, i * P2); drape(b, 3.1, 14, 3.6, 7.4); b.up(); }
    if (age === 3) for (let i = 0; i < 8; i++) { const t = (i + 0.5) * TAU / 8; if (i % 4 === 3) continue; b.at(Math.cos(t) * 8.4, 2.4, Math.sin(t) * 8.4, P2 - t); bags(b, 5.4, 2, { l: 5.4 }); b.up(); }
    if (age === 3) top(b, 15.9); else { b.at(0, 15.4, 0); pennant(b, 27, 15, 9); b.up(); for (const s of [-1, 1]) { b.at(0, 2.4, s * 7.6); b.paint(1).box(1.8, 1.6, 1.8, 'plate').paint([0.5, 0.42, 0.28], 2).box(1.4, 0.4, 1.4, 'glow', { y: 1.6 }); b.up(); } }
  } else { // black steps, brass, a lit obelisk
    drumOf(b, 7.4, 2.4, 4.4, m, 1.2); b.paint(1.2).lathe([[4.8, 4.4], [4.2, 6], [2.7, 24], [0, 29]], 4, m, { ry: P2 / 2 }).paint(1.1); for (const [r, y] of [[4.5, 6.4], [3.9, 14.6], [3, 22.2]]) b.lathe([[r + 0.25, y], [r + 0.15, y + 1.3]], 4, 'brass', { ry: P2 / 2, cap: false }); for (let i = 0; i < 4; i++) { const t = i * P2; b.paint([0.62, 0.26, 0.06], 2).box(0.3, 4.4, 1, 'glow', { x: Math.cos(t) * 3, y: 9, z: Math.sin(t) * 3, ry: -t }); }
  }
};
// a tall banner of the side: a pole, its cloth hung from a yard-arm, brass at its head
const gonfalon = age => (b, k) => {
  const h = 24 + k * 1.4, m = age < 3 ? 'old' : 'iron'; b.ao = 4; b.paint(1.05).box(3.4, 1.6, 3.4, STONE[age], { c: 0.35 }).paint(1.15).pole([0, 1.4, 0], [0, h, 0], 0.5, 0.36, 5, m, NOCAP).pole([0.5, h - 2.2, -3.1], [0.5, h - 2.2, 3.1], 0.26, 0.26, 4, m, NOCAP);
  b.paint(1.25).lathe([[0.4, h], [0.95, h + 0.9], [0, h + 2.6]], 5, 'brass'); b.paint(1, 1).cloth([0.8, h - 2.3, -2.8], [0.8, h - 2.3, 2.8], [1.1, h - 13.4, 2.4], [1.1, h - 13.4, -2.4], 2, 3, 0.3); b.paint([1.25, 1.05, 0.55]); for (const s of [-1, 1]) b.quad([1.06 + s * 0.06, h - 12.6, -s * 2.5], [1.06 + s * 0.06, h - 12.6, s * 2.5], [1.06 + s * 0.06, h - 11.7, s * 2.5], [1.06 + s * 0.06, h - 11.7, -s * 2.5], 'canvas');
};
const CLOTHS = [[1.2, 1.1, 0.86], [1.15, 0.8, 0.34], null, [0.95, 0.42, 0.3]]; // (null: the side's own)
const stall = (b, k) => { // a booth: a striped cloth on four poles, a counter with wares, a crate or two behind it. Its front to +z
  const c = CLOTHS[k % 4]; b.ao = 5; b.low = 0.6; b.paint(1); for (const i of [-1, 1]) for (const j of [-1, 1]) b.pole([i * 5.8, 0, j * 3.4], [i * 5.8, j < 0 ? 9.6 : 7.8, j * 3.4], 0.36, 0.32, 4, 'old', NOCAP);
  for (let i = 0; i < 6; i++) { const x0 = -6.6 + i * 2.2, odd = i % 2; b.paint(odd ? [1.22, 1.14, 0.95] : c || 1, odd || c ? 0 : 1).quad([x0, 7.6, 4.8], [x0 + 2.2, 7.6, 4.8], [x0 + 2.2, 10, -4], [x0, 10, -4], 'canvas').quad([x0, 6.4, 4.9], [x0 + 2.2, 6.4, 4.9], [x0 + 2.2, 7.6, 4.8], [x0, 7.6, 4.8], 'canvas').quad([x0 + 2.2, 7.5, 4.7], [x0, 7.5, 4.7], [x0, 9.9, -4], [x0 + 2.2, 9.9, -4], 'canvas', 0.5); }
  b.paint(1.05).box(11, 3.2, 2.4, 'wood', { z: 2.6 }); for (let i = 0; i < 5; i++) b.paint([[1, 0.42, 0.2], [1, 0.86, 0.34], [0.5, 0.72, 0.3], [0.85, 0.72, 0.55]][(i + k) % 4].map(v => v * b.r(0.85, 1.1))).dome(0.95, 0.9, 0.9, 5, 'paint', { x: -4.2 + i * 2.1, y: 3.2, z: 2.6 }); crate(b, 3, 2.8, 3, { x: k % 2 ? -3.6 : 3.4, z: -1.8, ry: 0.2 }); if (k > 1) barrel(b, 1.3, 3.4, { x: 0.4, z: -2 });
};
const kiosk = (b, k) => { // the army's: a sheet over crates and tins
  b.ao = 5; b.low = 0.6; b.paint([[0.72, 0.76, 0.5], [0.8, 0.72, 0.52]][k & 1]); for (const i of [-1, 1]) for (const j of [-1, 1]) b.pole([i * 7, 0, j * 4], [i * 7, j < 0 ? 9.4 : 8, j * 4], 0.36, 0.32, 4, 'iron', NOCAP); b.cloth([-7.6, 8, 4.8], [7.6, 8, 4.8], [7.6, 9.4, -4.8], [-7.6, 9.4, -4.8], 3, 2, 0.7); crate(b, 5, 3.4, 3.4, { x: -3.6, z: 1, mat: 'dark', c: 1.5 }); crate(b, 5, 3.4, 3.4, { x: 2.6, z: 0.4, mat: 'dark', c: 1.4 }); crate(b, 4.4, 3, 3, { x: -0.6, y: 3.4, z: 0.6, mat: 'dark', c: 1.6, ry: 0.1 }); if (k) sacks(b, 1);
};
const planter = age => (b, k) => { b.ao = 3; const m = FINE[age]; b.paint(1.02).box(7.4, 2.4, 7.4, m, { c: 0.35 }).paint(0.6).plane(-3, 3, -3, 3, 'earth', 2.44); }; // (a tub; what grows in it: potted)
const potted = (T, age, u, v, s) => { if (T.put('planter', planter(age), 2, u, v, 0, s, null, { hp: 400, r: 5, kind: 'tree', shade: 0.7 }) != null) T.tree(u, v, 0.86 + 0.16 * T.H(u, v, 41), T.H(v, u, 42) * 0.32, 'small'); };
const BLOOM = [[0.62, 0.16, 0.1], [0.66, 0.5, 0.14], [0.6, 0.56, 0.5]];
const parterre = age => (b, k) => { // a planted bed: a kerb, a clipped hedge round it, flowers in rows
  b.ao = 2.2; const m = FINE[age], w = 11, d = 6.6; for (const s of [-1, 1]) b.paint(1.04).box(w * 2, 1.2, 1.2, m, { z: s * d, c: 0.2 }).box(1.2, 1.2, d * 2, m, { x: s * w, c: 0.2 }); b.paint([0.62, 0.56, 0.5]).plane(-w, w, -d, d, 'earth', 0.5); b.ao = 0;
  for (const s of [-1, 1]) b.paint([0.72, 0.84, 0.66]).ridge(w * 2 - 2.4, 2, 2.6, 4, 'leaf', { y: 0.4, z: s * (d - 1.9), rough: 0.08 }).ridge(d * 2 - 3, 2, 2.6, 3, 'leaf', { y: 0.4, x: s * (w - 1.9), ry: P2, rough: 0.08 });
  for (let j = 0; j < 3; j++) for (let i = 0; i < 7; i++) { const x = -7 + i * 2.35 + b.r(-0.3, 0.3), z = (j - 1) * 2.1 + b.r(-0.3, 0.3), c = BLOOM[(j + k) % 3]; b.paint([0.8, 0.95, 0.7]).dome(0.95, 1.1, 0.95, 4, 'leaf', { x, z, y: 0.5 }).paint(c.map(v => v * b.r(0.85, 1.15))).box(1, 0.4, 1, 'white', { x, z, y: 1.5, ry: b.r(0, 1.5) }); }
};
const slabbench = age => b => { b.ao = 1.6; b.paint(1.08).box(8, 0.9, 2.2, FINE[age], { y: 1.3, bottom: true, c: 0.2 }); for (const x of [-2.8, 2.8]) b.box(1.1, 1.4, 1.8, FINE[age], { x }); };
const landing = age => b => { const m = FINE[age]; b.ao = 2; b.low = 0.75; b.paint(1.02).box(15, 0.8, 38, m, { x: 1.5, c: 0.2 }).paint(1.1).box(11.4, 0.8, 32, m, { y: 0.8, c: 0.2 }).paint(1.16).box(8, 0.8, 26, m, { x: -1.4, y: 1.6, c: 0.2 }); }; // (three broad steps before the HQ's gate)
const rimstone = age => (b, k) => { const m = { 1: 'field', 2: 'cut', 3: 'conc', 4: 'conc', 5: 'black' }[age]; b.ao = 1.8; b.low = 0.66; b.paint(b.r(1, 1.16)).bar(12.9, age === 1 ? 1.5 : 1.7, 2.5, m, { c: 0.28 }); if (k === 0) { b.paint(1.1).box(2.4, 4.6, 2.4, m, { c: 0.3, k: [0.86, 0.86] }); if (age === 5) b.paint(1).box(2.5, 0.6, 2.5, 'brass', { y: 3.2 }); } if (age === 4 && k === 1) b.paint([1.15, 0.9, 0.24]).plane(-5, 5, -0.9, 0.6, 'paint', 1.76); };
const spot = b => { b.ao = 3; b.paint(1.04).box(3.8, 1.2, 3.8, 'conc', { c: 0.3 }).paint(1).box(1, 7.4, 1, 'iron', { y: 1.2 }).box(1.4, 1.8, 4.6, 'plate', { y: 8.2, bottom: true }).paint([0.62, 0.55, 0.42], 2); for (const z of [-1.2, 1.2]) b.quad([0.75, 8.5, z + 0.9], [0.75, 8.5, z - 0.9], [0.75, 9.7, z - 0.9], [0.75, 9.7, z + 0.9], 'glow'); };
const firebowl = age => b => { b.ao = 4; const m = STONE[age]; b.paint(1.1).box(4.4, 1.6, 4.4, m, { c: 0.4 }).box(3, 4.4, 3, m, { y: 1.6, k: [0.84, 0.84] }).box(3.8, 0.8, 3.8, FINE[age], { y: 6, c: 0.25 }).paint(1).lathe([[0.9, 6.8], [2.1, 7.9], [2.4, 9]], 8, age < 3 ? 'iron' : 'brass', { cap: false }).paint(0.2).lathe([[2.2, 8.5], [0, 8.6]], 8, 'dark', { cap: false }); blaze(b, 8.4, 1.05); };

// is this spot on the square (m px inside its rim)?
export const onSquare = (T, u, v, m = 0) => { const q = T.plan.sq; if (!q || u < q.u0 + m || u > q.u1 - m || v < q.v0 + m || v > q.v1 - m) return false; const c = q.cut; return (u - (q.u1 - c)) + Math.max(q.v0 + c - v, v - (q.v1 - c)) < c - m * 0.4; };
export function* SQUARE(T) {
  const q = T.plan.sq, F = T.field, age = T.age, { hu, hv, front } = q, hq = T.plan.plots.find(p => p.hq); if (!hq) return; const early = age < 3, S1 = age < 3 ? 1.24 : 1.1;
  for (const [u, v] of [[(hu + q.u1) / 2, (q.v0 + hv) / 2], [(hu + q.u1) / 2, (q.v1 + hv) / 2], [q.u1, hv]]) T.plan.spots.push([u, v]);
  const flag = (u, v, a) => own(T, 'gonfalon', gonfalon(age), 2, u, v, a, { r: 2.4, hp: 260, s: 1.12 }), shut = (u, v, w) => [-w, 0, w].some(x => F.way(u + x, v) < 1.2); // (shut: does a street come in there?)
  // the rim: a kerb, a stone at every other joint, open where a street comes in
  for (let i = 0; i < q.pts.length; i++) { const a = q.pts[i], b = q.pts[(i + 1) % q.pts.length], l = dist(a, b), n = Math.max(1, Math.round(l / 12.9)), out = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; for (let k = 0; k < n; k++) { const t = (k + 0.5) / n, u = a[0] + (b[0] - a[0]) * t, v = a[1] + (b[1] - a[1]) * t; if (F.way(u + out[0] * 11, v + out[1] * 11) > 1.5 && F.plot(u + out[0] * 3, v + out[1] * 3) < 0) T.put('rimstone', rimstone(age), 3, u - out[0] * 0.6, v - out[1] * 0.6, out, l / n / 12.9, null, { flat: age < 5 ? 1 : 0, shade: 0.4, r: 6 }); } } yield;
  // before the HQ's gate: broad steps, fires and banners on either side
  if (front > 24) { T.put('landing', landing(age), 1, hu + 7.5, hv, 0, 1, null, { shade: 0.5, r: 10 }); for (const s of [-1, 1]) { if (own(T, 'firebowl', age === 4 ? spot : firebowl(age), 1, hu + 17, hv + s * 14.5, 0, { r: 3, kind: 'stone', hp: 500, s: 1.15 }) && age !== 4) T.fire(hu + 17, hv + s * 14.5, 14, 0.5); flag(hu + 12, hv + s * 23, 0.5 - P2); } } yield;
  if (q.mark) {
    const [mu, mv, R] = q.mark; own(T, 'monument' + T.race, monument(T.race, age), 1, mu, mv, 0, { r: 13, s: 1.28, kind: 'stone', hp: 2400, shade: 0.9 }); F.shade(mu, mv, 15, 0.6);
    for (let i = 0; i < 4; i++) { const t = (i + 0.5) * P2, d = R * 1.85 + 6, u = mu + Math.cos(t) * d, v = mv + Math.sin(t) * d; if (!onSquare(T, u, v, 9)) continue; if (age < 5) potted(T, age, u, v, 1.15); else if (own(T, 'firebowl', firebowl(age), 1, u, v, 0, { r: 3, kind: 'stone', hp: 500 }) && i < 2) T.fire(u, v, 12, 0.4); }
    for (let i = 0; i < 4; i++) { const t = (i + 0.5) * P2, d = R + 6, u = mu + Math.cos(t) * d, v = mv + Math.sin(t) * d; T.put('slabbench', slabbench(age), 1, u, v, [Math.cos(t), Math.sin(t)], 1.1, null, { shade: 0.4, r: 4 }); }
  } yield; yield; yield; yield;
  for (const s of [-1, 1]) {
    const v0 = s < 0 ? q.v0 : q.v1, deep = Math.abs(v0 - hv) - 49, v = v0 - s * 10.5, out = [0, -s]; // (deep: how much room there is between the HQ's plot and this side)
    // the market: booths in a row along the side, beside the HQ and on past its gate; the army's stores, or lights and columns
    if (deep > 8 || front > 40) for (let u = deep > 16 ? q.u0 + 16 : hu + 24, i = 0; u < q.u1 - q.cut - 6; u += 19.5, i++) {
      if (shut(u, v0 + s * 12, 9) || (u < hu + 14 && deep < 17)) continue; const h = T.H(u, v, 180), side = u < hu + 10;
      if (side && s < 0 && h < 0.45) { potted(T, age, u, v, 1.1); continue; } // (on the far side of the HQ trees show over its wall better than booths do)
      if (early) { if (h < 0.76) own(T, 'stall', stall, 4, u, v, out, { r: 8, s: S1, kind: 'cloth', shade: 0.85 }); else if (h < 0.9) own(T, 'cart', cart, 4, u, v, face(1, 0.2 * s), { r: 9, s: 1.35, hp: 160, shade: 0.75 }); else { own(T, 'casks', casks, 3, u - 4, v, h * 9, { r: 5, s: 1.2 }); own(T, 'stack', stack, 3, u + 5, v + s * 2, 0.2, { r: 5, s: 1.2 }); } }
      else if (age < 5) { if (h < 0.4) own(T, 'kiosk', kiosk, 2, u, v, out, { r: 9, s: S1, kind: 'cloth', shade: 0.85 }); else if (h < 0.8) own(T, 'lorry', lorry, 3, u, v, face(0.25, -s), { r: 9, s: 1.15, kind: 'iron', hp: 320, shade: 0.85 }); else own(T, 'stack', stack, 3, u, v, 0.1, { r: 6, s: 1.35 }); }
      else if (h < 0.4) own(T, 'candles', b => candles(b, 7), 3, u, v, 0, { r: 3, s: 1.3, kind: 'stone', hp: 60 }); else own(T, 'colq', b => { b.ao = 4; b.low = 0.66; column(b, 15); }, 1, u, v, 0, { r: 2.6, s: 1.1, kind: 'stone', hp: 600 });
    }
    // planted beds before it, on either side of the way in; banners in the front corners and at the mouth of the street
    if (early && q.mark && deep > 14) { const u = q.mark[0], w = v0 - s * 27; if (onSquare(T, u, w, 8) && Math.abs(w - q.mark[1]) > q.mark[2] * 1.85 + 9 && !shut(u, v0 + s * 12, 6)) T.put('parterre', parterre(age), 3, u, w, 0, 1, null, { hp: 200, r: 9, kind: 'tree', shade: 0.5 }); }
    const e = q.cut * 0.5 + 6; if (front > 40) { flag(q.u1 - e, v0 - s * e, -0.35 - P2 * (s < 0 ? 0.5 : 1)); LAMP[age](T, hu + 18, v0 - s * 4.5, face(0, -s)); } if (front > 50) flag(q.u1 - 7, hv + s * (T.L.street + 8), 0.35 - P2); yield;
  }
}

// ---------------------------------------------------------------- the front gate
// over the main street where it leaves for the lane, with a few lengths of wall on either side, each lower and more broken than the last: the armies
// have trampled the rest
const WING = { 1: [['gwall', greatWall, 4, 1.15], ['gstakes', greatStakes, 4, 1.05]], 2: [['rampart', rampart, 7, 1.5]], 3: [['bagwall', bagwall, 4, 1.4]], 4: [['jerseyn', b => jersey(b, 0), 3, 1.15]], 5: [['plinth', plinth, 5, 1.35]] };
export function* FRONTGATE(T) {
  const S = T.S, u = S.FRONT_X + 5, v = T.plan.gate, W = WING[T.age], k = T.race === 'orc' || T.race === 'elf' ? W.length - 1 : 0, [key, f, n, sy] = W[k];
  own(T, 'gatehouse', GATES[T.age], 1, u, v, [1, 0], { r: 14, kind: T.age < 2 ? 'wood' : 'stone', hp: 900 }); T.field.wear(u - 13, v, 17); T.field.wear(u + 14, v, 19); T.plan.spots.push([u, v]); yield;
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const b = v + s * (30 + i * 21.5), h = T.H(i, s, 181); if (b < T.v0 + 20 || b > T.v1 - 20 || (i === 2 && h < 0.4)) continue; own(T, key, f, n, u - 1 - i * 1.6 + h * 2, b, [1, (h - 0.5) * 0.16], { r: 10, s: 1.05, sy: sy * [1, 0.78, 0.42][i], kind: 'stone', hp: 420, shade: 0.6 }); if (i > 0) T.put('rubble' + (T.age === 5), b => { b.ao = 2; stones(b, 7, 2.6, 8, STONE[T.age]); }, 3, u + 3, b + s * 11, 0, 1, null, { flat: 1, shade: 0.35, r: 6 }); } yield;
}

// ---------------------------------------------------------------- the houses
// w: wall [paint, tint], up: a second paint above its foot, frame: beams; roofs: any of [paint, tint]; steep: how steep; chim: its chimney
const HOUSE = {
  human: {
    1: { w: ['conc', [1.12, 1.03, 0.84]], frame: 'dark', roofs: [['straw', [0.52, 0.5, 0.52]], ['old', [0.62, 0.5, 0.4]], ['straw', [0.42, 0.42, 0.47]], ['brick', [0.72, 0.52, 0.42]], ['old', [0.42, 0.37, 0.34]]], steep: 1.15, chim: 'field' },
    2: { w: ['brick', [1, 0.94, 0.88]], frame: 'cut', roofs: [['brick', [0.82, 0.6, 0.5]], ['old', [0.5, 0.5, 0.54]], ['plate', [0.52, 0.56, 0.62]]], steep: 1.05, chim: 'brick' },
    3: { w: ['brick', [0.78, 0.74, 0.7]], frame: 'conc', roofs: [['rust', [0.8, 0.72, 0.64]], ['iron', [0.7, 0.72, 0.72]], ['old', [0.5, 0.44, 0.38]]], steep: 0.8, chim: 'brick' },
    4: { w: ['conc', [1.04, 1.02, 0.96]], frame: null, roofs: [['conc', [0.66, 0.68, 0.7]], ['conc', [0.92, 0.92, 0.9]], ['conc', [0.5, 0.56, 0.52]], ['conc', [0.78, 0.7, 0.6]]], steep: 0.24, chim: null },
    5: { w: ['black', [1.5, 1.42, 1.4]], frame: 'brass', roofs: [['black', [1.1, 1.05, 1.12]], ['plate', [0.4, 0.36, 0.36]]], steep: 1.6, chim: 'black', lit: 1 }
  },
  elf: {
    1: { w: ['cut', [1.1, 1.08, 0.98]], frame: 'wood', roofs: [['old', [0.54, 0.7, 0.56]], ['leaf', [0.5, 0.58, 0.42]], ['old', [0.72, 0.6, 0.44]]], steep: 1.8, chim: null },
    2: { w: ['cut', [1.12, 1.1, 1.02]], frame: 'wood', roofs: [['old', [0.5, 0.72, 0.64]], ['old', [0.7, 0.56, 0.44]], ['old', [0.62, 0.7, 0.5]]], steep: 1.8, chim: null },
    3: { w: ['cut', [0.92, 0.9, 0.84]], frame: 'wood', roofs: [['old', [0.38, 0.48, 0.42]], ['rust', [0.62, 0.58, 0.5]]], steep: 1.5, chim: 'field' }
  },
  dwarf: {
    1: { w: ['field', [1, 0.97, 0.92]], frame: 'dark', roofs: [['turf', [0.62, 0.8, 0.48]], ['old', [0.5, 0.42, 0.36]], ['field', [0.66, 0.66, 0.7]]], steep: 0.78, chim: 'field', stout: 1.2 },
    2: { w: ['field', [0.98, 0.95, 0.92]], frame: 'dark', roofs: [['plate', [0.5, 0.52, 0.58]], ['turf', [0.6, 0.76, 0.46]], ['field', [0.62, 0.6, 0.62]]], steep: 0.78, chim: 'brick', stout: 1.2 },
    3: { w: ['field', [0.86, 0.84, 0.82]], frame: 'iron', roofs: [['plate', [0.5, 0.5, 0.54]], ['rust', [0.7, 0.62, 0.54]]], steep: 0.7, chim: 'brick', stout: 1.2 }
  },
  orc: {
    1: { hut: 1, w: ['sack', [0.8, 0.62, 0.46]], roofs: [['sack', [0.72, 0.5, 0.36]], ['straw', [0.62, 0.48, 0.34]]] }, 2: { hut: 1, w: ['old', [0.8, 0.7, 0.6]], roofs: [['sack', [0.66, 0.46, 0.34]], ['old', [0.56, 0.42, 0.34]]] }, 3: { hut: 1, w: ['rust', [0.8, 0.72, 0.66]], roofs: [['rust', [0.7, 0.56, 0.46]], ['sack', [0.6, 0.46, 0.36]]] }
  }
};
const styleOf = (race, age) => (HOUSE[race] || HOUSE.human)[age] || HOUSE.human[age];
// a small house: its door to +z (the street), its ridge along the street or its gable to it. 13 to 19 px long, 11 deep
const SIZE = [[7.6, 5.4, 6], [8.8, 5.6, 6.4], [6.4, 6, 8.6], [9.4, 5.8, 6.2], [7, 5.6, 8.4], [8.2, 6.2, 6.4]];
const house = (st, n) => (b, k) => {
  const [L0, D0, H0] = SIZE[k % 6], roof = st.roofs[(k + n) % st.roofs.length], gable = k % 6 === 2 || k % 6 === 4, thick = st.stout || 1, L = L0, D = D0, h = H0 / thick, [wm, wc] = st.w, tone = b.r(0.9, 1.06), W = wc.map(v => v * tone), dark = [0.055, 0.045, 0.038]; b.ao = 5; b.low = 0.58;
  if (st.hut) { // a round hut of hides or sheets on poles that cross over its roof
    const r = L * 0.96; b.paint(W).lathe([[r, 0], [r * 1.02, h * 0.8]], 9, wm, { cap: false }).paint(roof[1].map(v => v * 1.3)).lathe([[r * 1.24, h * 0.62, 0.8], [r * 0.7, h * 1.24, 1], [r * 0.14, h * 2, 1.1]], 9, roof[0], { cap: false }).paint(0.3).lathe([[r * 0.8, h * 0.7], [r * 1.22, h * 0.6]], 9, roof[0], { cap: false }); for (let i = 0; i < 5; i++) { const t = i * TAU / 5 + 0.3; b.paint(b.r(0.8, 1.1)).pole([Math.cos(t) * r * 1.12, h * 0.6, Math.sin(t) * r * 1.12], [-Math.cos(t) * 1.6, h * 2.5, -Math.sin(t) * 1.6], 0.3, 0.2, 4, 'bark', NOCAP); }
    b.paint(dark).quad([-1.7, 0, r * 0.99], [1.7, 0, r * 0.99], [1.3, h * 0.78, r * 1.03], [-1.3, h * 0.78, r * 1.03], 'white').paint([1.1, 1.03, 0.86]); for (const s of [-1, 1]) b.pole([s * 2.2, 0, r + 0.6], [s * 1, h * 1.05, r + 1.6], 0.5, 0.14, 5, 'paint', NOCAP); return;
  }
  b.paint(0.9).box(L * 2 + 0.9, 1, D * 2 + 0.9, st.chim === 'brick' ? 'brick' : wm === 'black' ? 'black' : 'field').paint(W).box(L * 2, h, D * 2, wm);
  // the roof in a frame of its own: x along the ridge
  const [a, d] = gable ? [D, L] : [L, D]; if (gable) b.at(0, 0, 0, P2); const rise = d * st.steep, top = h + rise, o = 1.2, e = 1.5, y0 = h - e * st.steep * 0.9, R = roof[1].map(v => Math.min(1.2, v * b.r(1.25, 1.5)));
  for (const s of [-1, 1]) { if (st.steep > 0.4) b.paint(W).quad([s * a, h, s * d], [s * a, h, -s * d], [s * a, top - 0.3, -0.1 * s], [s * a, top - 0.3, 0.1 * s], wm); b.paint(R.map(v => v * (s > 0 ? 1.06 : 0.9))).quad([-s * (a + o), y0, s * (d + e)], [s * (a + o), y0, s * (d + e)], [s * (a + o), top, 0], [-s * (a + o), top, 0], roof[0]).paint(0.42).quad([-s * (a + o), y0 - 0.7, s * (d + e)], [s * (a + o), y0 - 0.7, s * (d + e)], [s * (a + o), y0, s * (d + e)], [-s * (a + o), y0, s * (d + e)], 'dark').paint(0.34).quad([s * (a + o), y0 - 0.1, s * (d + e)], [-s * (a + o), y0 - 0.1, s * (d + e)], [-s * a, h - 0.2, s * d], [s * a, h - 0.2, s * d], 'dark');
    b.paint(0.5); for (const i of [-1, 1]) b.pole([i * (a + o), y0 - 0.2, s * (d + e)], [i * (a + o), top + 0.1, 0], 0.36, 0.36, 4, 'dark', NOCAP); }
  if (st.steep > 0.4) b.paint(R.map(v => v * 0.8)).pole([-a - o, top + 0.1, 0], [a + o, top + 0.1, 0], 0.55, 0.55, 5, st.frame === 'brass' ? 'brass' : roof[0], NOCAP); else b.paint(0.9).box(3.4, 1.6, 2.6, 'plate', { x: a * 0.4, y: h + rise * 0.5, z: 1.6 });
  if (st.chim) { const x = (k & 1 ? 1 : -1) * a * 0.55, hh = Math.max(3.4, rise * 0.55 + 2.6); b.paint(0.95).box(2.2, hh, 2.2, st.chim, { x, y: top - rise * 0.5, z: -d * 0.42 }).paint(0.5).box(2.6, 0.6, 2.6, 'dark', { x, y: top - rise * 0.5 + hh, z: -d * 0.42 }); }
  if (gable) b.up();
  // door, windows with their shutters, beams
  const z = D + 0.06, dx = [1.6, -3, 0, 3.4, -1.4, 4][k % 6]; b.paint(dark).quad([dx - 1.2, 0.2, z], [dx + 1.2, 0.2, z], [dx + 1.2, 4.4, z], [dx - 1.2, 4.4, z], 'white').paint([0.8, 0.62, 0.46]).box(3.2, 0.5, 0.7, st.frame === 'brass' ? 'brass' : 'dark', { x: dx, y: 4.3, z }).box(3.4, 0.7, 1.9, 'cut', { x: dx, z: z + 0.9 });
  const pane = (x, y, zz, ry) => { b.at(x, y, zz, ry); if (st.lit || b.r() < 0.3) b.paint([0.42, 0.2, 0.05], 2).quad([-0.8, 0, 0.05], [0.8, 0, 0.05], [0.8, 1.8, 0.05], [-0.8, 1.8, 0.05], 'glow'); else b.paint(dark).quad([-0.8, 0, 0.05], [0.8, 0, 0.05], [0.8, 1.8, 0.05], [-0.8, 1.8, 0.05], 'white'); if (st.frame && st.frame !== 'brass') { b.paint([0.62, 0.7, 0.62]); for (const s of [-1, 1]) b.quad([s * 1.3 - 0.45, -0.1, 0.12], [s * 1.3 + 0.45, -0.1, 0.12], [s * 1.3 + 0.45, 1.9, 0.12], [s * 1.3 - 0.45, 1.9, 0.12], 'old'); } b.up(); };
  for (const x of [-L * 0.62, L * 0.62]) if (Math.abs(x - dx) > 2.6) pane(x, 2.1, z, 0); if (h > 7.4) pane(0, 5.8, z, 0); for (const s of [-1, 1]) pane(s * (L + 0.06), 2.1, b.r(-1.5, 1.5), s * P2);
  if (st.frame && st.frame !== 'brass') { b.paint(0.95); for (const x of [-L, L]) for (const s of [-1, 1]) b.box(0.7, h, 0.7, st.frame, { x: x * 0.99, z: s * D * 0.99 }); b.box(L * 2, 0.6, 0.4, st.frame, { y: h * 0.62, z: D }); if (st.frame === 'dark') b.pole([-L * 0.9, 0.6, D + 0.1], [-L * 0.45, h * 0.62, D + 0.1], 0.26, 0.26, 3, 'dark', NOCAP); }
  if (k % 6 === 3 || k % 6 === 1) { const s = k % 6 === 3 ? -1 : 1; b.at(s * (L + 2.4), 0, -0.8); b.paint(0.92).box(4.6, 3.4, 7, 'old').paint(R.map(v => v * 0.86)).quad([-2.8, s > 0 ? 5.4 : 3.2, 4.4], [2.8, s > 0 ? 3.2 : 5.4, 4.4], [2.8, s > 0 ? 3.2 : 5.4, -4.4], [-2.8, s > 0 ? 5.4 : 3.2, -4.4], roof[0]); b.up(); } // (a lean-to)
};
// behind and beside them: beds, washing on a line, a wood pile, a tree
const patch = (b, k) => { b.ao = 0; b.paint(0.92).ridge(14, 8, 0.9, 2, 'earth', { rough: 0.08 }); for (let j = 0; j < 3; j++) b.paint([[0.9, 1.05, 0.78], [1.15, 1.05, 0.55], [0.72, 0.95, 0.74]][(j + k) % 3]).ridge(12.6, 1.7, 1.7, 4, 'leaf', { y: 0.5, z: (j - 1) * 2.4, rough: 0.3 }); b.ao = 2; for (const s of [-1, 1]) for (let i = 0; i < 2; i++) b.paint(b.r(0.85, 1.05)).box(7.2, 2.3, 0.4, 'wicker', { x: (i - 0.5) * 7.3, z: s * 4.9 }); b.box(0.4, 2.3, 9.6, 'wicker', { x: -7.3 }); };
const washing = (b, k) => { b.ao = 2; b.paint(1); for (const x of [-6, 6]) b.pole([x, 0, 0], [x * 1.04, 6.8, 0], 0.32, 0.26, 4, 'old', NOCAP); b.paint(0.6).pole([-6.2, 6.3, 0], [0, 5.6, 0], 0.1, 0.1, 3, 'white', NOCAP).pole([0, 5.6, 0], [6.2, 6.3, 0], 0.1, 0.1, 3, 'white', NOCAP); const C = [[1.25, 1.2, 1.1], [0.95, 0.6, 0.45], [1.2, 1.12, 0.9], [0.62, 0.7, 0.8]]; for (let i = 0; i < 4; i++) { const x = -4.6 + i * 3, w = b.r(0.9, 1.3), y = 6 - (1 - Math.abs(x) / 6) * 0.5, l = b.r(2, 3.3); b.paint(C[(i + k) % 4]).cloth([x - w, y, 0], [x + w, y, 0], [x + w * 0.95, y - l, 0.25], [x - w * 0.95, y - l, 0.25], 1, 1, 0.1); } };
// ---------------------------------------------------------------- what a building of the player's has grown on its walls
// Two of a kind side by side must not look alike: each has other things against its walls, chosen by its spot (ANNEX, below). A piece stands
// with its back to the wall (z 0) and looks out along +z; x runs along the wall
const slope = (b, L, D, y0, y1, mat, c, o = 1) => b.paint(c).quad([-L / 2 - o, y1, D + o], [L / 2 + o, y1, D + o], [L / 2 + o, y0, -0.6], [-L / 2 - o, y0, -0.6], mat).paint(0.38).quad([L / 2 + o, y1 - 0.6, D + o], [-L / 2 - o, y1 - 0.6, D + o], [-L / 2 - o, y0 - 0.6, -0.6], [L / 2 + o, y0 - 0.6, -0.6], 'dark').paint(0.62).quad([-L / 2 - o, y1 - 0.7, D + o], [L / 2 + o, y1 - 0.7, D + o], [L / 2 + o, y1, D + o], [-L / 2 - o, y1, D + o], 'dark').quad([L / 2 + o, y1 - 0.6, D + o], [L / 2 + o, y0 - 0.6, -0.6], [L / 2 + o, y0, -0.6], [L / 2 + o, y1, D + o], 'dark').quad([-L / 2 - o, y0 - 0.6, -0.6], [-L / 2 - o, y1 - 0.6, D + o], [-L / 2 - o, y1, D + o], [-L / 2 - o, y0, -0.6], 'dark');
const leanto = (st, age) => (b, k) => { // a roof on posts against the wall, one end boarded up, wood, casks or crates under it
  const L = [15, 12, 18, 13][k & 3], D = 6.4, y0 = 10 + (k & 1), y1 = 6, R = st.roofs[k % st.roofs.length], s = k & 1 ? 1 : -1, m = age < 3 ? 'old' : 'iron'; b.ao = 4.5; b.low = 0.6;
  for (const x of k & 2 ? [-1, 0, 1] : [-1, 1]) b.paint(1.05).pole([x * L * 0.47, 0, D - 0.3], [x * L * 0.47, y1 - 0.3, D - 0.3], 0.55, 0.48, 5, m, NOCAP); b.paint(0.9).box(L, 0.6, 0.6, m, { y: y1 - 0.9, z: D - 0.3, bottom: true }).paint(st.w[1]).box(0.7, y1 - 0.6, D - 1, st.hut ? 'old' : st.w[0], { x: s * L * 0.47, z: D / 2 - 0.4 });
  slope(b, L, D, y0, y1, R[0], R[1].map(v => Math.min(1.25, v * 1.45))); b.at(-s * 1.2, 0, 3); (k & 2 ? firewood : k & 1 ? casks : stack)(b, 1); b.up(); if (k > 1) barrel(b, 1.7, 4.4, { x: -s * L * 0.42, z: D + 1.8 });
};
const staging = age => (b, k) => { // masons at work: poles, two floors of planks, a brace, a ladder, stones and a bucket up there
  const L = k & 1 ? 21 : 17, D = 4.8, m = age < 3 ? 'wood' : 'iron', H = 19 + k, s = k & 1 ? -1 : 1; b.ao = 5; b.low = 0.68;
  for (const x of [-0.5, 0, 0.5]) for (const z of [0.8, D]) b.paint(b.r(1, 1.25)).pole([x * L, 0, z], [x * L + b.r(-0.3, 0.3), H + b.r(-1, 2.6), z + b.r(-0.2, 0.2)], 0.42, 0.34, 4, m, NOCAP);
  for (const [y, a, c] of [[7.4, -1, 1], [14.4, s > 0 ? -0.1 : -1, s > 0 ? 1 : 0.1]]) { b.paint(1.1).pole([-L / 2 - 1.4, y - 0.5, D + 0.35], [L / 2 + 1.4, y - 0.5, D + 0.35], 0.3, 0.3, 4, m, NOCAP); for (let j = 0; j < 3; j++) b.paint(b.r(1, 1.3)).box((c - a) * L / 2 + b.r(0.4, 2.4), 0.5, 1.35, 'wood', { x: (a + c) * L / 4 + b.r(-0.6, 0.6), y, z: 1.2 + j * 1.5, bottom: true }); }
  b.paint(1.1).pole([-s * L * 0.5, 0.4, D + 0.45], [0, H - 4, D + 0.45], 0.28, 0.28, 4, m, NOCAP).pole([s * L * 0.5, 7.4, D + 0.45], [0, H - 3, D + 0.45], 0.28, 0.28, 4, m, NOCAP);
  const x = s * L * 0.3; for (const e of [-0.85, 0.85]) b.paint(1.15).pole([x + e, 0, D + 3.4], [x + e, 9.4, D + 0.6], 0.24, 0.22, 3, 'wood', NOCAP); for (let j = 1; j < 6; j++) b.pole([x - 0.85, 1.55 * j, D + 3.4 - 0.46 * j], [x + 0.85, 1.55 * j, D + 3.4 - 0.46 * j], 0.17, 0.17, 3, 'wood', NOCAP);
  b.paint(1.05).box(2.8, 1.4, 2, age < 3 ? 'cut' : 'brick', { x: -s * L * 0.3, y: 7.9, z: 2.4, c: 0.2 }).box(2.2, 1.1, 1.8, age < 3 ? 'cut' : 'brick', { x: -s * L * 0.3, y: 9.3, z: 2.4, ry: 0.4 }).paint(0.9).lathe([[0.7, 14.9], [0.95, 16.4]], 6, 'old', { x: s * L * 0.2, z: 2.6, cap: 'dark' });
};
const upstairs = age => (b, k) => { // a stair up the wall to a door of its own, a little roof over it
  const s = k & 1 ? 1 : -1, m = age < 3 ? 'wood' : 'iron'; b.ao = 4; b.low = 0.62; for (let i = 0; i < 7; i++) b.paint(b.r(1, 1.25)).box(2, 0.55, 3.7, m, { x: s * (-8.4 + i * 1.75), y: 1 + i * 1.5, z: 2.3, bottom: true }); b.paint(1.15).box(6.6, 0.6, 4.6, m, { x: s * 6.4, y: 10.6, z: 2.3, bottom: true });
  b.paint(0.95).pole([-s * 9.6, 0, 4.1], [s * 3.4, 10.8, 4.1], 0.42, 0.42, 4, m, NOCAP); for (const x of [3.6, 9.2]) b.pole([s * x, 0, 4.2], [s * x, 14.2, 4.2], 0.42, 0.36, 4, m, NOCAP); b.pole([-s * 8.6, 4.4, 4.2], [s * 3.6, 14.2, 4.2], 0.24, 0.24, 4, m, NOCAP).pole([s * 3.6, 14.2, 4.2], [s * 9.4, 14.2, 4.2], 0.24, 0.24, 4, m, NOCAP).pole([-s * 8.6, 1, 4.2], [-s * 8.6, 4.6, 4.2], 0.34, 0.3, 4, m, NOCAP);
  b.paint([0.42, 0.3, 0.2]).box(3.4, 5.6, 0.5, 'wood', { x: s * 6.4, y: 11.2, z: 0.2 }); b.at(s * 6.4, 0, 0); slope(b, 5, 3.4, 19, 17.4, 'old', [0.9, 0.72, 0.55], 0.6); b.up(); barrel(b, 1.7, 4.2, { x: s * 6.8, z: 2.4 });
};
const flue = st => (b, k) => { const m = st.chim || 'field', h = 25 + (k % 3) * 2.2; b.ao = 5; b.low = 0.6; b.paint(1.1).box(7.2, 6.4, 4.8, m, { z: 2, c: 0.5, k: [0.9, 1] }).box(4.9, 5.2, 3.8, m, { y: 6.2, z: 1.6, k: [0.72, 0.86] }).box(3.4, h - 11, 3.1, m, { y: 11.2, z: 1.4, k: [0.86, 0.86] }).paint(1.2).box(4.1, 0.9, 3.8, m === 'black' ? 'brass' : 'cut', { y: h, z: 1.4, c: 0.25, bottom: true }).paint(0.1).box(2, 0.2, 1.8, 'dark', { y: h + 0.9, z: 1.4 }); b.at(6, 0, 2.6); firewood(b); b.up(); }; // (a chimney built on outside, firewood by it)
const stripes = [[1.2, 0.42, 0.26], [1.15, 0.82, 0.3], [0.42, 0.62, 0.72]], shade = (b, k) => { // a striped cloth from the wall on two poles, goods under it
  const L = 13.2; b.ao = 4; b.low = 0.62; for (const s of [-1, 1]) b.paint(1.1).pole([s * L * 0.5, 0, 6.8], [s * L * 0.5, 7.4, 6.8], 0.4, 0.34, 4, 'old', NOCAP); for (let i = 0; i < 6; i++) { const x = -L / 2 + i * L / 6, w = L / 6, odd = i & 1; b.paint(odd ? [1.22, 1.14, 0.98] : stripes[k % 3]).quad([x, 7.2, 7.4], [x + w, 7.2, 7.4], [x + w, 10.6, 0], [x, 10.6, 0], 'canvas').quad([x, 5.9, 7.5], [x + w, 5.9, 7.5], [x + w, 7.2, 7.4], [x, 7.2, 7.4], 'canvas').quad([x + w, 7.1, 7.3], [x, 7.1, 7.3], [x, 10.5, 0], [x + w, 10.5, 0], 'canvas', 0.5); }
  b.at(-2.6, 0, 3); (k & 1 ? casks : sacks)(b, 1); b.up(); crate(b, 3.6, 3.2, 3.4, { x: 3.6, z: 2.8, ry: 0.2 });
};
const greens = (b, k) => { // a kitchen garden along the wall: a wattle fence, rows of green, a barrel for the rain
  b.ao = 0; b.paint(0.95).ridge(15, 7.4, 0.9, 3, 'earth', { rough: 0.08, z: 4.2 }); for (let j = 0; j < 3; j++) b.paint([[0.85, 1.1, 0.7], [1.2, 1.08, 0.5], [1.1, 0.7, 0.5]][(j + k) % 3]).ridge(13.4, 1.8, 1.9, 5, 'leaf', { y: 0.5, z: 1.9 + j * 2.2, rough: 0.34 }); b.ao = 2; for (const x of [-1, 0, 1]) b.paint(b.r(0.95, 1.2)).box(5.2, 2.6, 0.4, 'wicker', { x: x * 5.3, z: 8.2, ry: b.r(-0.05, 0.05) }); for (const s of [-1, 1]) b.box(0.4, 2.6, 7.6, 'wicker', { x: s * 7.9, z: 4.3 }); barrel(b, 1.7, 4.4, { x: 6 - 12 * (k & 1), z: 1.4 });
};
const lineout = (b, k) => { b.at(0, 0, 5.6); washing(b, k); b.up(); b.paint(0.95).lathe([[1.5, 0], [1.9, 1.8]], 8, 'wicker', { x: 3, z: 7.4, cap: 'canvas' }); };
// the armies': sheds of sheet iron, a tank, coolers and pipes, a mast, a net over crates
const shed = (b, k) => { const L = [13, 16, 11][k % 3], c = [[1.1, 0.96, 0.84], [0.78, 0.9, 0.7], [1.15, 0.84, 0.6]][k % 3]; b.ao = 4; b.low = 0.6; b.paint(c).box(L, 6.8, 6, k % 3 === 1 ? 'plate' : 'rust', { z: 3 }); slope(b, L, 6, 9.4, 6.9, 'iron', [1.1, 1.12, 1.12], 0.8); b.paint(0.14).quad([-1.9, 0.2, 6.07], [1.9, 0.2, 6.07], [1.9, 5.2, 6.07], [-1.9, 5.2, 6.07], 'white').paint(0.9).box(0.4, 5.4, 3.4, 'plate', { x: -2.2, z: 7.6 }); crate(b, 3.4, 3, 3, { x: L * 0.36, z: 8, mat: 'dark', c: 1.7, ry: 0.2 }); };
const fuel = (b, k) => { const L = 13 + (k % 3) * 2, r = 2.8, z = 3.9, y = 2 + r; b.ao = 4; b.low = 0.62; for (const s of [-1, 1]) b.paint(1).box(1.5, 2.8, 5.6, 'conc', { x: s * L * 0.3, z }); b.paint([[1.12, 1.08, 0.98], [0.86, 0.92, 0.66], [1.05, 0.56, 0.38]][k % 3]).lathe([[r * 0.62, -0.8], [r, 0], [r, L], [r * 0.62, L + 0.8]], 10, 'plate', { x: L / 2, y, z, rz: P2 }).paint([1.15, 0.8, 0.16]).lathe([[r + 0.07, 0.6], [r + 0.07, 1.9]], 10, 'paint', { x: L / 2, y, z, rz: P2, cap: false }); b.paint(1.1).pole([-L * 0.2, y + r - 0.2, z], [-L * 0.2, y + r + 2, z], 0.42, 0.42, 5, 'iron', NOCAP).pole([-L * 0.2, y + r + 1.8, z], [-L * 0.2, y + r + 1.8, -0.8], 0.42, 0.42, 5, 'iron', NOCAP).paint([1, 0.2, 0.1]).lathe([[1, 0], [1, 0.3]], 6, 'paint', { x: -L * 0.2, y: y + r + 2.2, z }); for (const s of [-1, 1]) b.paint(1.1).lathe([[0.9, 0], [0.9, 2.6]], 7, 'hazard', { x: s * (L * 0.5 + 0.6), z: z + 3.6 }); };
const coolers = (b, k) => { const n = 2 + (k & 1); b.ao = 3; for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * 5.6; b.paint(0.95).box(4.4, 1, 3, 'conc', { x, z: 2 }).paint([1.15, 1.13, 1.06]).box(4.8, 4.6, 3.1, 'plate', { x, y: 1, z: 2, c: 0.3 }).paint(0.12).lathe([[1.6, 0], [1.6, 0.14]], 9, 'dark', { x, y: 3.3, z: 3.52, rx: P2 }).paint(1.1).box(0.3, 3, 0.12, 'iron', { x, y: 1.8, z: 3.72 }); } for (const [x, h, r] of [[-n * 2.8 - 1.6, 18, 0.62], [-n * 2.8 - 3.2, 14, 0.44]]) b.paint([1.1, 1.05, 0.98]).pole([x, 0.5, 0.8], [x, h, 0.8], r, r, 6, 'plate', NOCAP).pole([x, h - 0.3, 0.8], [x, h - 0.3, -2], r, r, 6, 'plate', NOCAP).paint(0.8).box(1.8, 0.8, 1.2, 'iron', { x, y: h * 0.5, z: 0.8 }); };
const mast = (b, k) => { const h = 31 + k * 3, z = 3.4; b.ao = 4; b.paint(1).box(5.4, 1.5, 5.4, 'conc', { z, c: 0.3 }); const P = [[-1.9, -1.1], [1.9, -1.1], [0, 2.1]], at = (i, y) => { const q = 1 - 0.78 * y / h; return [P[i][0] * q, y, z + P[i][1] * q]; }; for (let i = 0; i < 3; i++) { b.paint(1.2).pole(at(i, 1), at(i, h * 0.82), 0.3, 0.22, 4, 'iron', NOCAP); for (let j = 0; j < 5; j++) b.pole(at(i, 2 + j * h * 0.16), at((i + 1) % 3, 2 + (j + 1) * h * 0.16), 0.14, 0.14, 3, 'iron', NOCAP); } b.pole([0, h * 0.8, z], [0, h, z], 0.22, 0.1, 4, 'iron', NOCAP); b.paint([1.2, 1.16, 1.08]).lathe([[0.3, 0], [2, 0.5], [3.1, 1.6]], 10, 'plate', { y: h * 0.58, z: z + 0.8, rx: 1.15, cap: false }).paint(0.55).lathe([[3.1, 1.62], [2, 0.6], [0.3, 0.12]], 10, 'plate', { y: h * 0.58, z: z + 0.8, rx: 1.15, cap: false }).paint([0.6, 0.05, 0.03], 2).box(0.7, 0.7, 0.7, 'glow', { y: h, z }); b.paint(0.95).box(3, 3.4, 2, 'plate', { x: 3.6, z: 1.6, c: 0.2 }); };
const net = (b, k) => { b.ao = 5; b.low = 0.6; for (const s of [-1, 1]) b.paint(1).pole([s * 7, 0, 7], [s * 7, 7, 7], 0.36, 0.3, 4, 'iron', NOCAP); b.paint([[0.72, 0.82, 0.5], [0.95, 0.82, 0.56], [0.62, 0.68, 0.46]][k % 3]).cloth([-8, 6.4, 8], [8, 6.6, 8], [7.4, 10.6, 0], [-7.4, 10.4, 0], 4, 3, 1); crate(b, 5, 3.6, 3.6, { x: -3.6, z: 3, mat: 'dark', c: 1.7 }); crate(b, 5, 3.6, 3.6, { x: 2.4, z: 3, mat: 'dark', c: 1.6 }); crate(b, 4.4, 3.2, 3.2, { x: -0.8, y: 3.6, z: 2.8, mat: 'dark', c: 1.8, ry: 0.12 }); };
// Age 5: a brass still with its pipes, a buttress with candles, a hooded figure of stone
const still = (b, k) => { const h = 11 + k; b.ao = 5; b.low = 0.6; b.paint(1.6).box(8, 1.4, 6.6, 'black', { z: 3.4, c: 0.3 }).paint(1.1).lathe([[2.7, 1.4], [3, 2.4], [3, h], [2.3, h + 1.8], [0.7, h + 2.6]], 10, k & 1 ? 'plate' : 'brass', { x: -1, z: 3.6 }).paint(1.2); for (const y of [3.4, h - 1.4]) b.lathe([[3.14, y], [3.14, y + 0.8]], 10, 'brass', { x: -1, z: 3.6, cap: false }); b.pole([-1, h + 2, 3.6], [-1, h + 5, 3.6], 0.5, 0.5, 6, 'brass', NOCAP).pole([-1, h + 4.7, 3.6], [-1, h + 4.7, -1], 0.5, 0.5, 6, 'brass', NOCAP).pole([2.8, 1.4, 4.4], [2.8, 8.4, 4.4], 0.44, 0.44, 6, 'brass', NOCAP).pole([2.8, 8.2, 4.4], [2.8, 8.2, -1], 0.44, 0.44, 6, 'brass', NOCAP).paint([0.75, 0.3, 0.06], 2).box(1.3, 1.9, 0.3, 'glow', { x: -1, y: 5, z: 6.5 }); };
const pier5 = (b, k) => { b.ao = 6; b.low = 0.62; b.paint(1.7).box(5.6, 13, 6.6, 'black', { z: 2.8, k: [0.74, 0.5], c: 0.4 }).box(3.6, 7, 2.6, 'black', { y: 13, z: 1.4, k: [0.1, 0.1] }).paint(1.15).box(6, 0.9, 7, 'brass', { y: 3.6, z: 2.8 }).box(4.6, 0.8, 4, 'brass', { y: 12.6, z: 2, bottom: true }).paint([0.85, 0.36, 0.08], 2).box(1.3, 4.4, 0.3, 'glow', { y: 5.4, z: 5.3 }); for (const s of [-1, 1]) { b.at(s * 4.6, 0, 5.2); candles(b, 3 + k); b.up(); } };
const saint = (b, k) => { b.ao = 5; b.low = 0.62; b.paint(1.7).box(6, 3.6, 5.6, 'black', { z: 3.4, c: 0.4 }).paint(1.15).box(6.3, 0.7, 5.9, 'brass', { y: 2.6, z: 3.4 }); b.at(0, 3.6, 3.4, P2 * 3); b.paint([1.35, 1.3, 1.2]).lathe([[2.3, 0], [1.7, 3.4], [1.9, 7.4], [1, 9.4]], 8, 'cut').lathe([[1.25, 8.8], [1.4, 10.4], [0.9, 12], [0, 12.8]], 7, 'cut', { x: 0.2 }).paint(0.12).box(0.3, 1.5, 1.2, 'white', { x: 1.42, y: 9.8 }).paint([1.35, 1.3, 1.2]); for (const s of [-1, 1]) b.pole([0.3, 7.6, s * 1.6], [2.6, 5.6, s * 0.4], 0.62, 0.5, 5, 'cut', NOCAP); b.paint([0.9, 0.4, 0.09], 2).box(0.9, 1.3, 0.9, 'glow', { x: 2.9, y: 5.2 }).up(); for (const s of [-1, 1]) { b.at(s * 2.4, 3.6, 5.4); candles(b, 2 + k); b.up(); } };
const shapeOf = m => decode((m.d.like && BLD.models.get(m.d.like)) || m).pos; // (a recoloured model has its twin's shape)
const HULLS = new WeakMap();
// how far a model's walls stand out on each side, a man's height above the ground: [back, front, one side, the other]
const hullOf = m => { let h = HULLS.get(m); if (h) return h; const P = shapeOf(m), E = [[], [], [], []]; for (let i = 0; i < P.length; i += 3) if (P[i + 1] > 2.5 && P[i + 1] < 11) { E[0].push(-P[i]); E[1].push(P[i]); E[2].push(-P[i + 2]); E[3].push(P[i + 2]); } h = E.map(l => { if (l.length < 12) return 12; l.sort((a, b) => a - b); return l[(l.length * 0.965) | 0]; }); HULLS.set(m, h); return h; };
// people at work, a dog, crows: small still figures (the crows go round)
const COATS = [[0.95, 0.62, 0.4], [0.5, 0.62, 0.72], [0.82, 0.76, 0.55], [0.55, 0.62, 0.4]];
const man = (b, x, z, ry, c, o = {}) => { // about 6 px high; o.arm: his hands [out, up], o.tool: what he holds, o.bend: how far he stoops
  b.at(x, o.y || 0, z, ry); b.paint([0.5, 0.42, 0.36]); for (const s of [-1, 1]) b.pole([s * 0.5, 0, s * 0.35], [s * 0.36, 2.5, 0], 0.4, 0.42, 4, 'canvas', NOCAP); b.at(0, 2.2, 0, 0, o.bend || 0); const [hz, hy] = o.arm || [1.1, 0.6];
  b.paint(c, o.team ? 1 : 0).lathe([[1, -0.3], [0.78, 0.8], [1.02, 2], [0.4, 2.6]], 6, 'canvas', { cap: false }); for (const s of [-1, 1]) b.pole([s * 0.95, 1.9, 0], [s * 0.7, hy, hz], 0.32, 0.26, 4, 'canvas', NOCAP); b.paint([1.05, 0.7, 0.5]).lathe([[0.3, 2.4], [0.66, 3], [0.6, 3.6], [0, 4]], 6, 'paint', { cap: false }).paint(o.hat || [0.9, 0.76, 0.46]).lathe([[o.steel ? 0.8 : 1.15, 3.4], [0.62, 3.7], [0, 4.3]], 7, o.steel ? 'iron' : 'straw', { cap: false });
  if (o.tool === 'spear') b.paint(1.1).pole([0.7, -2.2, hz], [0.7, 7, hz], 0.18, 0.16, 4, 'wood', NOCAP).paint(1.3).lathe([[0.34, 6.8], [0, 8.6]], 4, 'iron', { x: 0.7, z: hz, cap: false }); else if (o.tool === 'sack') b.paint(1.05).pillow(2.6, 1.7, 1.5, 'sack', { x: 0.2, y: 2.4, z: -0.7 }); else if (o.tool === 'hammer') b.paint(1.1).pole([0, hy, hz], [0, hy + 2.4, hz + 0.8], 0.16, 0.16, 4, 'wood', NOCAP).box(0.8, 0.8, 1.6, 'iron', { y: hy + 2.1, z: hz + 0.8, bottom: true }); else if (o.tool === 'rake') b.paint(1.1).pole([0.2, hy + 0.8, hz - 0.8], [0, -2.1, hz + 2.6], 0.16, 0.16, 4, 'wood', NOCAP).box(2, 0.3, 0.3, 'wood', { y: -2.1, z: hz + 2.6 }); b.up(); b.up();
};
const folk = age => (b, k) => {
  const c = COATS[k % 4], o = age > 2 ? { hat: [0.66, 0.68, 0.5], steel: 1 } : {}; if (k === 0) man(b, 0, 0, 0.3, c, { tool: 'sack', arm: [0.2, 2.6], ...o }); else if (k === 1) { man(b, 0, 0, 0, c, { tool: 'hammer', arm: [1.2, 1.2], bend: 0.35, ...o }); b.paint(1).box(2.4, 1.8, 2, age < 3 ? 'wood' : 'plate', { z: 2.7, c: 0.2 }); } else if (k === 2) man(b, 0, 0, 0, c, { tool: 'rake', arm: [1.1, 0.8], bend: 0.2, ...o }); else if (k === 3) { man(b, -1.5, 0, P2, c, { arm: [1.1, 1.6], ...o }); man(b, 1.8, 0.3, -P2 - 0.2, COATS[1], { ...o }); }
  else { b.paint([0.62, 0.44, 0.28]).pillow(2.8, 1.3, 1.3, 'canvas', { y: 1 }).lathe([[0.62, 0], [0.5, 0.8], [0.22, 1.7]], 5, 'canvas', { x: 1.5, y: 2, rz: -P2 + 0.2 }).pole([-1.2, 1.9, 0], [-2.4, 2.9, 0], 0.16, 0.08, 3, 'canvas', NOCAP); for (const [x, z] of [[-1, -0.4], [-1, 0.4], [1, -0.4], [1, 0.4]]) b.pole([x, 0, z], [x, 1.4, z], 0.2, 0.26, 3, 'canvas', NOCAP); } // (the yard's dog)
};
const guard = age => b => man(b, 0, 0, 0, [0.9, 0.9, 0.9], { tool: 'spear', arm: [0.9, 1.6], team: 1, steel: 1, hat: [1, 1, 1.05] });
const crows = (b, k) => { for (let i = 0; i < 5 + k; i++) { const a = b.r(0, TAU), d = b.r(9, 24), y = b.r(38, 52), w = b.r(1.7, 2.3); b.move(12 + 16, 0, y, 0); b.at(Math.cos(a) * d, y, Math.sin(a) * d, -a + P2 + b.r(-0.2, 0.2)); b.paint([0.05, 0.05, 0.06]); for (const s of [-1, 1]) { b.quad([1, 0, 0], [-0.9, 0, 0], [-1.1, 0.9, s * w], [0.3, 1, s * w], 'white').quad([-0.9, 0, 0], [1, 0, 0], [0.3, 1, s * w], [-1.1, 0.9, s * w], 'white'); } b.up(); b.move(); } };
// one or two of them on every building, on the walls that have room before them; not on its front, where its door is
export function* ANNEX(T) {
  const F = T.field, age = T.age, st = styleOf(T.race, age), S = T.S, L = T.plan.plots; let c = 0, smokes = 0, people = 0; const mid = L.filter(p => !p.hq && p.r.cat !== 'defense')[4];
  if (mid) T.put('crows', crows, 3, mid.u1 + 10, (mid.v0 + mid.v1) / 2, 0, 1, null, { wade: 1 }); // (over the working quarter)
  // (d px of free ground before a wall there? no other plot, no street, the way that runs by left open)
  const free = (p, u, v, m) => { if (F.way(u, v) < m || F.street(u, v) < m || u < 8 || u > S.BUILD_X + 30 || v < T.v0 + 6 || v > T.v1 - 6) return false; for (const q of L) if (q !== p && u > q.r.u0 - m && u < q.r.u1 + m && v > q.r.v0 - m && v < q.r.v1 + m) return false; return true; };
  for (const p of L) {
    const r = p.r; if (p.hq || r.quay || r.cat === 'defense' || !r.def) continue; const h = k => T.H(Math.round(r.x), Math.round(r.y), 300 + k), m = T.model(r.key, r.def.base || r.key), z = [1, 1, 1.3, 1.3, 1.7][S.cellsOf ? S.cellsOf(r.def) : 1] || 1, open = m && m.d.yard;
    const cu = (r.u0 + r.u1) / 2, cv = (r.v0 + r.v1) / 2, H0 = m ? hullOf(m).map(x => x * z) : [(r.u1 - r.u0) / 2 - 6, 0, (r.v1 - r.v0) / 2 - 6, (r.v1 - r.v0) / 2 - 6], t = leanOf(r.def, r.x, r.y), C = Math.cos(t), N = Math.sin(t), g = T.side ? -1 : 1;
    // (from the model's own measure to the yard's: view.js turns it by leanOf and half round on the far side)
    const at = (x, z) => [cu + x * C + z * N, cv + g * (z * C - x * N)], way = (x, z) => [x * C + z * N, g * (z * C - x * N)];
    const walls = [[0, -1, 0, H0[2] + H0[3]], [2, 0, -1, H0[0] + H0[1]], [3, 0, 1, H0[0] + H0[1]]].filter(w => H0[w[0]] < 60), first = (h(1) * 3) | 0; let left = open ? 1 : h(2) < 0.3 + (z > 1 ? 0.5 : 0) ? 3 : 2, used = -1;
    for (let i = 0; i < 3 && left > 0; i++) {
      const [e, nx, nz, len] = walls[(first + i) % 3], d = H0[e] - 0.4, out = way(nx, nz), mid = e === 0 ? (H0[3] - H0[2]) / 2 : (H0[1] - H0[0]) / 2;
      for (const f of z > 1 && e ? [-0.26, 0.26] : [(h(10 + i) - 0.5) * 0.4]) {
        if (left <= 0) break; const s = mid + f * len, [u, v] = e === 0 ? at(nx * d, s) : at(s, nz * d), n1 = out[0], n2 = out[1], ok = q => [-7.5, 0, 7.5].every(x => free(p, u + n1 * q - n2 * x, v + n2 * q + n1 * x, 0.8)); if (!ok(6)) continue;
        const wide = ok(10.5), a = h(20 + i * 3 + (f > 0 ? 1 : 0)); let key, fn, o = { r: 8, s: 1.08, hp: 240, kind: 'wood', shade: 0.7 }, nv = 4; const pick = l => { let j = (a * l.length) | 0; if (l[j][0] === used) j = (j + 1) % l.length; return l[j]; };
        if (age < 3) [key, fn, nv] = pick([['leanto' + T.race, leanto(st, age), 4], ['staging', staging(age), 4], ['upstairs', upstairs(age), 2], ['flue' + T.race, flue(st), 3], ['wallshade', shade, 3], wide ? ['wallgreens', greens, 4] : ['leanto' + T.race, leanto(st, age), 4], wide ? ['lineout', lineout, 3] : ['wallshade', shade, 3]]);
        else if (age < 5) [key, fn, nv] = pick([['shed', shed, 3], ['fuel', fuel, 3], ['coolers', coolers, 2], ['wallmast', mast, 3], ['wallnet', net, 3], ['staging', staging(age), 4], ['upstairs', upstairs(age), 2]]);
        else [key, fn, nv] = pick([['still', still, 3], ['pier5', pier5, 3], ['saint', saint, 2], ['pier5', pier5, 3], ['coolers', coolers, 2]]);
        if (age > 2) o.kind = age > 4 ? 'stone' : 'iron'; used = key; if (own(T, key, fn, nv, u, v, out, o)) { left--; F.wear(u + n1 * 8, v + n2 * 8, 9); if (key.startsWith('flue') && smokes < 3 && T.race !== 'elf') { smokes++; T.fire(u + n1 * 1.5, v + n2 * 1.5, 29, 0.6); } }
      }
    }
    if (h(46) < 0.4) { const w = h(47) < 0.5 ? 1 : -1, [fu, fv] = at(-H0[0] + 2.5, w * (H0[w < 0 ? 2 : 3] - 2.5)); T.put('houseflag', (b, k) => pennant(b, 27 + k * 4, 8.5, 4.2), 3, fu, fv, [0.4, 1], 1, null, { hp: 120, r: 3, kind: 'cloth' }); } // (its side's colours over a back corner)
    // a light at a front corner, and what waits to be carried in at the other
    const e = h(40) < 0.5 ? 1 : -1, lu = p.u1 + 2.4, lv = cv + e * ((r.v1 - r.v0) / 2 - 3), sv = cv - e * ((r.v1 - r.v0) / 2 - 5); if (h(41) < 0.62 && free(p, lu, lv, 1)) LAMP[age](T, lu, lv, [1, 0]); if (people < 12 && h(44) < 0.5 && free(p, lu + 3, cv + e * 4, 2)) { people++; T.put('folk', folk(age), 5, lu + 3, cv + e * 4, h(45) * 9, 1.05, null, { r: 2, shade: 0.4 }); } if (h(42) < 0.5 && free(p, lu + 1, sv, 3.4)) own(T, age < 3 ? 'casks' : 'stack', age < 3 ? casks : stack, 3, lu + 1, sv, h(43) * 9, { r: 5, s: 1.1 });
    if (++c % 2 === 0) yield;
  }
}

// ---------------------------------------------------------------- the player's walls
// What a line of walls gathers, piece by piece, so that it is no row of equal blocks: a pier at every joint (some with a fire or a lamp), a
// stouter one with a flag where the line ends, earth, stones and stakes at its foot, shields or bags on it, shores and stores behind it.
// Built round the joint: +z looks to the enemy, x runs along the wall. h: how high the wall is there, by steps of 3 px
const wallpier = (age, hi, end) => (b, k) => {
  const s = k & 1 ? 1 : -1, H = hi * 3; b.ao = 6; b.low = 0.6;
  if (age === 1) { // logs bound together, a shore on either side
    for (const [x, z] of end ? [[-1.7, -1.6], [1.7, -1.6], [-1.7, 1.7], [1.7, 1.7]] : [[-1.1, 0.6], [1.2, -0.6]]) b.paint(b.r(1, 1.25)).pole([x, 0, z], [x + b.r(-0.2, 0.2), H + 4 + b.r(-1.4, 1.6), z], 1.35, 1.2, 6, 'bark', { tip: 1.8, tk: 1.6, cap: false, foot: false }); b.paint(1.15); for (const y of [H * 0.4, H * 0.86]) b.box(end ? 6.8 : 5, 1, end ? 6.6 : 3.8, 'wicker', { y, z: end ? 0 : 0 });
    b.paint(1.05).pole([s * 0.6, H * 0.8, -1], [s * 2.6, 0, -9.4], 0.8, 0.9, 5, 'bark', NOCAP).pole([-s * 1, H * 0.6, 1.4], [-s * 2, 0, 7.4], 0.7, 0.8, 5, 'bark', NOCAP);
  } else if (age === 2) { b.paint(1.12).box(end ? 9 : 6.4, H + 2, end ? 14 : 13, 'cut', { c: 0.5, k: [0.9, 0.7] }).paint(1.2).box(end ? 9.4 : 6.8, 1.2, end ? 11.4 : 10.2, 'cut', { y: H + 2, c: 0.3, bottom: true }); for (const z of [-3.4, 3.4]) b.paint(1.05).box(end ? 8.4 : 5.6, 2.4, 2.6, 'field', { y: H + 3.2, z, c: 0.3 }); }
  else if (age < 5) { b.paint(1.06).box(end ? 9 : 5.6, H + 1.6, end ? 15 : 14, 'conc', { c: 0.5, k: [0.9, 0.62] }).paint(1.1).box(end ? 8.8 : 5.4, 1, 9.6, 'plate', { y: H + 1.6, c: 0.2 }).paint(1).box(end ? 9.1 : 5.7, 1.7, 13.4, 'hazard', { y: H * 0.36, k: [1, 0.94] }); if (k > 1) { b.paint(1).box(1, 4.4, 1, 'iron', { y: H + 2.4 }).box(4.4, 2.2, 1.6, 'plate', { y: H + 6.4, bottom: true }).paint([0.8, 0.7, 0.5], 2); for (const x of [-1.1, 1.1]) b.quad([x - 0.8, H + 6.8, 0.85], [x + 0.8, H + 6.8, 0.85], [x + 0.8, H + 8.2, 0.85], [x - 0.8, H + 8.2, 0.85], 'glow'); } }
  else { b.paint(1.7).box(end ? 9 : 6, H, end ? 15 : 14, 'black', { c: 0.5, k: [0.86, 0.56] }).box(end ? 6 : 4.2, end ? 14 : 9, end ? 6 : 4.2, 'black', { y: H, k: [0.08, 0.08] }).paint(1.15).box(end ? 9.4 : 6.4, 1, 14.4, 'brass', { y: H * 0.3, k: [1, 0.94] }).box(end ? 8.4 : 5.6, 0.9, 8.6, 'brass', { y: H - 0.6 }).paint([0.85, 0.36, 0.08], 2).box(1.2, H * 0.36, 0.4, 'glow', { y: H * 0.42, z: 5.3 }); }
  if (end) { b.at(0, H + (age === 5 ? 8 : 2), 0, -P2); pennant(b, 15, 11, 6); b.up(); } else if (age < 3 && k > 1) { b.at(0, H + (age < 2 ? 1.5 : 5), 0); brazier(b, 0, 0.9); b.up(); }
};
const foot = age => (b, k) => { // before it: earth thrown up against it, stones, stakes or wire
  b.ao = 2; b.low = 0.7; const m = STONE[age]; if (age < 5) b.paint([0.95, 0.88, 0.78]).ridge(24, 7, 2.6 + (k & 1), 4, 'earth', { rough: 0.3, z: 1 }); b.at(0, 0, 3.4); stones(b, 7, age < 3 ? 2 : 1.7, 9, m); b.up(); if (k === 1 && age < 3) for (let i = 0; i < 5; i++) b.paint(b.r(1, 1.25)).pole([-8 + i * 4 + b.r(-0.5, 0.5), 0, 1.5], [-8 + i * 4 + b.r(-1, 1), b.r(3.6, 5), 7.4], 0.62, 0.5, 4, 'bark', { tip: 1.4, tk: 1.7, ...NOCAP });
  if (age > 2 && age < 5 && k === 1) { b.at(0, 0.6, 3.6); bags(b, 18, 2); b.up(); } if (age === 5) for (const x of [-7, 6]) { b.at(x, 0, 2.6); candles(b, 4); b.up(); }
};
const shields = hi => (b, k) => { b.ao = 0; for (let i = 0; i < 3; i++) { const x = (i - 1) * 6 + b.r(-0.5, 0.5), y = hi * 3 * 0.56 + b.r(-0.6, 0.6); b.at(x, y, 0.5, 0, P2 - 0.1); b.paint(i === (k % 3) ? [1.1, 1, 0.8] : 1, i === (k % 3) ? 0 : 1).lathe([[2.5, 0], [2.3, 0.5], [0, 0.9]], 9, 'canvas').paint(1.2).lathe([[2.75, -0.1], [2.75, 0.4], [2.4, 0.5]], 9, 'iron', { cap: false }).lathe([[0.7, 0.7], [0, 1.5]], 6, 'brass'); b.up(); } };
const hanging = hi => b => { const h = hi * 3; b.paint(1.15).pole([-3.4, h - 0.6, 0.9], [3.4, h - 0.6, 0.9], 0.3, 0.3, 4, 'iron', NOCAP).paint(1, 1).cloth([-3, h - 0.8, 0.9], [3, h - 0.8, 0.9], [2.6, h * 0.24, 1.5], [-2.6, h * 0.24, 1.5], 2, 3, 0); };
export function* WALLS(T) {
  const W = T.plan.walls || [], age = T.age, S = T.S, F = T.field; let c = 0; for (const w of W) {
    const u = T.side ? S.W - w.x : w.x, v = w.y - w.oy, m = T.model(w.key, w.def.base || w.key), H = m ? hullOf(m) : [6, 6, 24, 24], hi = Math.max(2, Math.min(9, Math.round((m ? topOf(m) : 14) / 3))), h = k => T.H(u, v, 340 + k), next = s => W.some(q => q !== w && Math.abs((T.side ? S.W - q.x : q.x) - u) < 13 && Math.abs(q.y - w.oy - v - s * 48) < 13);
    for (const s of [-1, 1]) { const on = next(s); if (on && s < 0) continue; own(T, 'wallpier' + hi + !on, wallpier(age, hi, !on), 4, u, v + s * 24, [1, 0], { r: 6, hp: 300, kind: age < 2 ? 'wood' : 'stone', shade: 0.5, s: 0.96 + 0.1 * T.H(u, v + s, 350) }); }
    for (const s of [-1, 1]) if (h(3 + s) < 0.8) T.put('wallfoot', foot(age), 3, u + H[1] + 1.6, v + s * 11, [1, (h(6 + s) - 0.5) * 0.12], 1, null, { flat: 1, hp: 200, r: 8, kind: 'stone', shade: 0.5 });
    const k = h(8); if (k < 0.34 && age < 4) T.put('shields' + hi, shields(hi), 3, u + H[1] - 0.6, v, [1, 0], 1, null, { hp: 160, r: 6 }); else if (k < 0.62) T.put('hanging' + hi, hanging(hi), 1, u + H[1] - 0.4, v, [1, 0], 1, null, { hp: 120, r: 5, kind: 'cloth' });
    if (h(11) < 0.3 && age < 5) T.put('guard', guard(age), 1, u, v + (h(12) - 0.5) * 24, [1, (h(13) - 0.5) * 0.6], 1.1, null, { y: hi * 3 - 1.4, hp: 60, r: 3, kind: 'cloth' });
    const b = u - H[0] - 5.4, q = h(9); if (q < 0.7 && bare(T, b, v, 4)) { if (q < 0.2) own(T, 'stack', stack, 3, b, v + 8, [-1, 0], { r: 5 }); else if (q < 0.4 && age < 4) own(T, 'firewood', firewood, 1, b, v - 7, [-1, 0], { r: 5 }); else if (q < 0.56) own(T, 'casks', casks, 3, b, v + 5, q * 9, { r: 5 }); else LAMP[age](T, b, v, [-1, 0]); } F.wear(u + 9, v, 15); F.wear(u - 9, v, 15);
    if (++c % 3 === 0) yield;
  }
}
const TOPS = new WeakMap(), topOf = m => { let t = TOPS.get(m); if (t == null) { const P = shapeOf(m), Y = []; for (let i = 1; i < P.length; i += 3) if (P[i] > 3) Y.push(P[i]); Y.sort((a, b) => a - b); TOPS.set(m, t = Y.length ? Y[(Y.length * 0.8) | 0] : 14); } return t; }; // (how high most of a wall stands, its spikes left out)

const MOST = 38, BIG = 1.26; // houses in a base; how large they are drawn
// ---------------------------------------------------------------- the ground round the guns and the towers
// what a post that is held gathers round it: earth thrown up, baskets or bags before it, shot and spent cases behind
const spoil = (b, k) => { b.ao = 2.4; b.low = 0.6; b.paint([0.86, 0.82, 0.76]).ridge(17 + k * 2, 7.4, 2.6 + k * 0.5, 4, 'earth', { rough: 0.3 }); stones(b, 5, 1.7, 7); };
const baskets3 = (b, k) => { b.ao = 4; b.low = 0.62; for (let i = 0; i < 4; i++) if (k !== 1 || i !== 2) b.paint(b.r(0.85, 1.05)).lathe([[2.1, 0], [2.4, 2.4], [2.2, 4.8]], 7, 'wicker', { x: -7 + i * 4.7, z: b.r(-0.5, 0.5), cap: 'earth' }); else b.paint(0.9).lathe([[2.1, 0], [2.4, 2.4], [2.2, 4.8]], 7, 'wicker', { x: -7 + i * 4.7, y: 2.1, z: 3, rx: P2 - 0.2, cap: 'earth' }); b.paint([0.9, 0.84, 0.76]).dome(6, 1.6, 3, 7, 'earth', { x: 1, z: 3.4, rough: 0.3 }); };
const pales = (b, k) => { b.ao = 3; for (let i = 0; i < 6; i++) { const x = -7.4 + i * 3 + b.r(-0.4, 0.4); b.paint(b.r(0.95, 1.2)).pole([x, 0, -0.6], [x + b.r(-0.8, 0.8), b.r(4.4, 6), 5], 0.62, 0.5, 4, 'bark', { tip: 1.3, tk: 1.7, ...NOCAP }); } b.paint(0.95).pole([-9, 2.4, 1], [9, 2.2, 1], 0.42, 0.4, 4, 'wood', NOCAP); };
const parapet = (b, k) => { b.ao = 3; b.low = 0.6; b.paint(0.9).ridge(18, 7, 1.7, 3, 'earth', { rough: 0.2, z: 1.4 }); for (let i = -1; i <= 1; i++) { b.at(i * 5.4, 0.4, -Math.abs(i) * 1.3, -i * 0.3); bags(b, 5.6, 2 + (i === 0 ? 1 : k & 1), { l: 5.4 }); b.up(); } };
const cases = (b) => { for (let i = 0; i < 13; i++) { const a = b.r(0, TAU), d = 5.4 * Math.sqrt(b.r()), t = b.r(0, 3), x = Math.cos(a) * d, z = Math.sin(a) * d; b.paint([1.05, 0.92, 0.66]).pole([x, 0.34, z], [x + Math.cos(t) * 2.1, 0.34, z + Math.sin(t) * 2.1], 0.34, 0.34, 5, 'brass', { cap: 'black' }); } };
const shot = (b) => { b.ao = 2; b.paint(0.42); for (const [x, y, z] of [[-1.3, 0, -1.3], [1.3, 0, -1.3], [-1.3, 0, 1.3], [1.3, 0, 1.3], [0, 1.7, 0]]) b.lump(1.25, 1.25, 1.25, 'iron', { x, y, z, soft: true, rough: 0, sink: 0 }); };
export function* WORKS(T) {
  const F = T.field, age = T.age; let c = 0; for (const p of T.plan.plots) {
    if (p.r.cat !== 'defense') continue; const h = k => T.H(p.u0, p.v0, 200 + k), cu = (p.u0 + p.u1) / 2, cv = (p.v0 + p.v1) / 2, free = (u, v, m = 1.4) => F.room(u, v) > m && bare(T, u, v, 2.5);
    const lay = (u, v, out, j) => { if (!free(u, v)) return; const x = h(10 + j); if (age < 3) own(T, x < 0.45 ? 'baskets3' : x < 0.8 ? 'pales' : 'spoil', x < 0.45 ? baskets3 : x < 0.8 ? pales : spoil, 3, u, v, out, { r: 8, hp: 260, kind: 'wood', shade: 0.7 }); else own(T, x < 0.72 ? 'parapet' : 'spoil', x < 0.72 ? parapet : spoil, 3, u, v, out, { r: 8, hp: 300, kind: 'cloth', shade: 0.7 }); F.wear(u + out[0] * 3, v + out[1] * 3, 10); };
    lay(p.u1 + 6.5, p.v0 + 9, [1, -0.3], 0); lay(p.u1 + 6.5, p.v1 - 9, [1, 0.3], 1); if (h(3) < 0.7) lay(cu + 4, p.v0 - 6.5, [0.2, -1], 2); if (h(4) < 0.7) lay(cu + 4, p.v1 + 6.5, [0.2, 1], 3);
    const u = p.u0 - 7, s = h(5) < 0.5 ? -1 : 1; if (free(u, cv + s * 8, 0.6)) { if (age > 2) T.put('cases', cases, 4, u, cv + s * 8, 0, 1.1, null, { flat: 1, shade: 0.3, r: 6 }); else own(T, 'shot', shot, 1, u, cv + s * 8, 0.3, { r: 3, kind: 'stone', hp: 260 }); F.wear(u, cv + s * 8, 9); } if (free(u, cv - s * 9)) own(T, 'stack', stack, 3, u, cv - s * 9, h(6), { r: 5 }); if (++c % 2 === 0) yield;
  }
}

export function* HOUSES(T) {
  const F = T.field, age = T.age, st = styleOf(T.race, age), P = T.plan, lots = []; let left = MOST, smoke = 0, seed = 0;
  const lines = []; lines.push([P.street.map(p => [p[0], p[1]]), T.L.street, 1]);
  const trunk = P.paths.map(p => p.filter(q => q[3] >= 4)).filter(p => p.length > 2); trunk.sort((a, b) => Math.min(...a.map(q => dist(q, [P.sq.hu, P.sq.hv]))) - Math.min(...b.map(q => dist(q, [P.sq.hu, P.sq.hv])))); for (const p of trunk) lines.push([p, T.L.side, 0]);
  for (const p of P.paths) lines.push([p, 5.2, 2]);
  const ok = (u, v, du, dv, L, D) => { for (const [x, y, m] of [[0, 1, 0.6], [-1, 1, 0.6], [1, 1, 0.6], [-1, 0, 1.5], [1, 0, 1.5], [0, 0, 3], [-1, -1, 1.5], [1, -1, 1.5], [0, -1, 1.5]]) if (F.room(u - dv * x * L + du * y * D, v + du * x * L + dv * y * D) < m) return false; return bare(T, u, v, 15) && u < T.S.BUILD_X - 6 && !lots.some(q => dist(q, [u, v]) < L + 8.4); };
  for (const [line, w, kind] of lines) {
    for (const s of [-1, 1]) {
      let next = 6, run = 0, at = 0; for (let i = 0; i + 1 < line.length && left > 0; i++) {
        const a = line[i], b = line[i + 1], l = dist(a, b); if (l < 1e-3) continue; const du = (b[0] - a[0]) / l, dv = (b[1] - a[1]) / l;
        while (next <= at + l && left > 0) {
          const t = next - at, u0 = a[0] + du * t, v0 = a[1] + dv * t, h = T.H(u0, v0 + s, 190), k = (h * 6) | 0, [L, D] = SIZE[k].map(v => v * BIG), away = Math.max(0, Math.hypot(u0 - P.sq.hu, v0 - P.sq.hv) - 70), nu = -dv * s, nv = du * s, off = w + 3.2 + D + (h * 7 % 1) * 3, u = u0 + nu * off, v = v0 + nv * off;
          if (T.H(Math.round(u0 / 58), Math.round(v0 / 58), 191) > (kind === 2 ? 0.55 : 1.2 - away / 260)) { next += 12; continue; } // (thick round the square, a few farther out)
          if (T.full()) return; if (onSquare(T, u0, v0, -4) || !ok(u, v, -nu, -nv, L + 1.4, D + 1)) { next += 4; run = 0; continue; }
          const tilt = (h * 13 % 1 - 0.5) * 0.24, c = Math.cos(tilt), n = Math.sin(tilt), dir = [-nu * c - nv * n, -nv * c + nu * n], n6 = k + 6 * ((T.H(v, u, 192) * 3) | 0);
          T.put('house' + T.race + n6, (b, q) => house(st, (n6 / 6) | 0)(b, n6), 1, u, v, dir, BIG * (0.85 + 0.19 * (h * 29 % 1)), null, { hp: 420, r: 10, kind: age < 2 ? 'wood' : 'stone', shade: 0.9 }); F.pave(1, u, v, L + 2.6, D + 2.8, 5); lots.push([u, v]); left--; seed++; yield;
          if (st.chim !== null && smoke < 2 && T.H(u, v, 193) < 0.3) { smoke++; T.fire(u, v, 21, 0.5); }
          const g = T.H(u, v, 194), bu = u + nu * (D + 10), bv = v + nv * (D + 10), room = Math.min(F.room(bu, bv), F.room(bu - nv * 7, bv + nu * 7), F.room(bu + nv * 7, bv - nu * 7)); // (behind it)
          if (room > 3.4 && bare(T, bu, bv, 10)) { if (age < 4 && g < 0.42) T.put('patch', patch, 3, bu, bv, [nu, nv], 1, null, { flat: 1, hp: 60, r: 8, kind: 'tree', shade: 0.3 }); else if (g < 0.62) T.put('washing', washing, 3, bu, bv, [nu, nv], 1, null, { hp: 60, r: 6, kind: 'cloth', shade: 0.25 }); else if (g < 0.76) own(T, 'firewood', age < 4 ? firewood : stack, 3, bu, bv, [nu, nv], { r: 5 }); else if (age < 5) T.tree(bu, bv, 0.9 + 0.34 * T.H(bu, bv, 43), T.H(bv, bu, 44), 'small'); F.wear(bu, bv, 8); }
          if (P.spots.length < 90 && seed % 3 === 0) P.spots.push([u, v]);
          run++; next += 2 * L + 3.4 + (T.H(u, v, 195) < 0.24 || run > 3 ? (run = 0, 13 + g * 10) : g * 3); // (after a few of them a gap: a yard, a way through)
        }
        at += l;
      }
    }
    yield;
  }
}

// ---------------------------------------------------------------- the player's own buildings
const spotHash = (x, y, k) => { let h = Math.imul(Math.round(x), 374761393) ^ Math.imul(Math.round(y), 668265263) ^ Math.imul(k, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const PLAIN = new Set(['econ', 'support', 'intel', 'spawner']);
// how far a building stands turned about its middle (radians): 2 to 5 degrees (3 to 8 in an old town, before rulers), never one with guns, a wall, the HQ or one with its feet in the water
const plain = def => !!def && PLAIN.has(def.cat) && !def.sea && !def.weapons && !def.ram;
// two of a kind side by side: every other one of the small ones that send nobody out of a gate stands a quarter turned
export const TOWN = { cells: () => 1 }; // (how many cells of ground a building covers: the sim's own count, yard-parts.js sets it)
const cellOf = (x, y) => (Math.round(x / 44) + 2 * Math.round(y / 40)) & 3;
export const leanOf = (def, x, y) => { if (!plain(def)) return 0; const h = spotHash(x, y, 3), c = cellOf(x, y); return (h < 0.5 ? -1 : 1) * (0.035 + 0.055 * (h * 2 % 1)) * (def.age < 3 ? 1.5 : 1) + (def.cat !== 'spawner' && (c === 1 || c === 2) && TOWN.cells(def) < 2 ? (c - 1.5) * Math.PI : 0); };
// which roof it has: 0 its owner's colour as painted; 1 slate, 2 brown shingle, 3 red tile, 4 straw, 5 green copper, 6 the colour faded, 7 the colour deep, 8 the HQ's (patina.js)
const ROOFS = { human: [1, 2, 4, 1, 3, 2, 1], elf: [5, 2, 5, 1, 4, 2], dwarf: [1, 2, 1, 5, 2, 1], orc: [2, 4, 3, 2, 4, 1] }, LATER = [1, 2, 5, 1, 1, 2];
// (the HQ, 8, is the one roof in full colour. Where soldiers come from one in four still has its owner's colour, weathered; every other roof is of the land's own stuff with one painted band)
export const roofOf = (def, race, age, x, y) => { if (!def) return 8; if (def.weapons || def.cat === 'defense') return 7; if (!PLAIN.has(def.cat)) return 0; const h = spotHash(x, y, 5), k = spotHash(x, y, 7); if (def.cat === 'spawner' && h < 0.26) return h < 0.13 ? 7 : 6; const L = age > 2 ? LATER : ROOFS[race] || ROOFS.human; return L[(k * L.length) | 0]; };
