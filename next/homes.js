// Lanefront "next" renderer: what people have put on their houses. The houses are models (world.js buildHouses); this finds their walls
// and roofs and adds lit windows with shutters and flower boxes, chimneys, thatch, ivy, a lamp and steps at the door. All of it is part of
// the village's one mesh (farmkit.js Place): the walls' things stand and fall with the walls, the roof's lift off with the roof.
// Lengths in the tables are the models' own units; u runs to the right along a wall as you stand before it.
import * as K from './farmkit.js';

const GLOW = 2, clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;
export const FACE = { s: 0, e: Math.PI / 2, n: Math.PI, w: -Math.PI / 2 }; // a wall -> the turn that brings +z outwards
const OUT = { s: [0, 1], e: [1, 0], n: [0, -1], w: [-1, 0] };

// ---------------------------------------------------------------- where the models have their doors and windows
// doors: [wall, u, how wide]; the first is the front door
export const DOORS = {
  'nat:house0': [['s', 0, 6], ['n', 0, 6]], 'nat:house1': [['s', -9.8, 6], ['n', 9.8, 6], ['e', 0, 6]], 'nat:house2': [['e', 0, 6]], 'nat:barn0': [['e', 0, 6]],
  'bio:elf:house-cottage': [['w', 0.3, 8], ['e', 0, 8]], 'bio:elf:house-hall': [['w', 0, 4], ['e', 0, 4]], 'bio:elf:house-barn': [['s', 0, 6], ['e', 0, 6], ['n', 0, 6], ['w', 0, 6]], 'bio:elf:house-tower': [['s', -0.5, 4]],
  'bio:dwf:house-cottage': [['s', 1.9, 5], ['n', 1.6, 5]], 'bio:dwf:house-hall': [['w', -0.2, 6], ['e', 0, 6]], 'bio:dwf:house-barn': [['w', 0, 10]], 'bio:dwf:house-tower': [['s', -1, 4]],
  'bio:orc:house-cottage': [['s', 0, 6]], 'bio:orc:house-hall': [['w', 0, 6], ['e', 0, 6]], 'bio:orc:house-barn': [['s', 0, 6]], 'bio:orc:house-tower': [['s', 0, 7], ['n', 0, 7], ['e', 0, 7], ['w', 0, 7]]
};
// windows: [u, y of its middle, wide, high, what (s shutters, f flower box, b barred)]. Humanity's houses have none of their own: they get
// whole ones, framed. The other lands' have theirs painted on; there it is only light behind the panes
const H0 = [[-6, 7.05, 2.4, 3, ''], [6, 7.05, 2.4, 3, ''], [0, 13.3, 3.2, 3.5, 'sf']], G1 = m => [[2.9 * m, 7.1, 2.5, 3, 'f'], [4.8 * m, 12, 2.6, 2.7, 's'], [11.5 * m, 11.8, 2, 2.4, ''], [-5.5 * m, 4.6, 2.8, 2.8, ''], [-11.8 * m, 4.6, 2.8, 2.8, '']], S2 = [[-7, 11.5, 2.7, 3, 's'], [0, 11.5, 2.7, 3, 's'], [7, 11.5, 2.7, 3, 's'], [-5.6, 5, 2, 2.4, 'b'], [5.6, 5, 2, 2.4, 'b']];
const WINDOWS = {
  'nat:house0': { s: H0, n: H0, w: [[-4, 4.9, 2.8, 2.9, 's'], [3.4, 4.9, 2.8, 2.9, 's']], e: [[-3.4, 4.9, 2.8, 2.9, 's'], [4, 4.9, 2.8, 2.9, 's']] },
  'nat:house1': { n: G1(1), s: G1(-1), w: [[-7.6, 4.6, 2.8, 2.8, ''], [0, 4.6, 2.8, 2.8, ''], [7.6, 4.6, 2.8, 2.8, '']], e: [[0, 13.2, 3, 3.2, 'sf'], [-5.6, 7.1, 2.2, 3, ''], [5.6, 7.1, 2.2, 3, '']] },
  'nat:house2': { e: [[-3.8, 12.4, 2.6, 3.2, 'f'], [3.8, 12.4, 2.6, 3.2, 'f'], [0, 19.4, 3, 3.3, 's']], w: [[-3.6, 12.4, 2.6, 3.2, 's'], [3.6, 12.4, 2.6, 3.2, 's'], [0, 19.4, 3, 3.3, ''], [0, 5, 2.2, 2.6, 'b']], n: S2, s: S2 },
  'nat:barn0': { w: [[0, 15, 3, 3, 's']] },
  'bio:elf:house-cottage': { pane: 'win2', w: [[0.1, 18.5, 2.8, 2.8]], e: [[0, 18.5, 2.8, 2.8]], n: [[-5.3, 7.1, 3, 3], [5.7, 7.1, 3, 3]], s: [[-5.5, 7.1, 3, 3], [5.6, 7.1, 3, 3]] },
  'bio:elf:house-hall': { pane: 'win1', w: [[0, 5, 2, 4.6]], e: [[0, 5, 2, 4.6]], n: [[-9.8, 4.8, 1.9, 4], [-4.9, 4.8, 1.9, 4], [-0.1, 4.8, 1.9, 4], [4.7, 4.8, 1.9, 4], [9.9, 4.8, 1.9, 4]], s: [[-9.7, 4.8, 1.9, 4], [-4.8, 4.8, 1.9, 4], [0.4, 4.8, 1.9, 4], [4.9, 4.8, 1.9, 4], [9.9, 4.8, 1.9, 4]] },
  'bio:elf:house-tower': { pane: 'win1', deep: 0.35, w: [[-5.9, 22.8, 1.5, 4.6], [2.1, 12.8, 1.4, 3.7], [6.7, 12.8, 1.4, 3.7], [2.2, 4.4, 1.4, 3.7]], e: [[-6.9, 12.8, 1.4, 3.7], [4.1, 12.8, 1.4, 3.7], [-7, 4.6, 1.4, 3.7], [-1.9, 4.6, 1.4, 3.7], [3.7, 4.6, 1.4, 3.7]], n: [[7.6, 23, 1.5, 4.8], [-2.2, 12.8, 1.4, 3.7], [-2.1, 5.6, 1.4, 3.4]], s: [[-6, 12.8, 1.4, 3.7], [-0.4, 12.8, 1.4, 3.8], [2.5, 12.8, 1.4, 3.8], [4.9, 12.8, 1.4, 3.7], [-2.6, 20, 1, 2.4], [-6.6, 4.5, 1.4, 3.7], [5.6, 4.5, 1.4, 3.7]] },
  'bio:dwf:house-cottage': { pane: 'win0', w: [[-3.5, 5.5, 2.3, 3.4], [4.9, 5.5, 2.3, 3.4]], e: [[-4.9, 5.5, 2.3, 3.4], [3.5, 5.5, 2.3, 3.4]] },
  'bio:dwf:house-hall': { pane: 'win0', frame: true, n: [[-6.6, 6.4, 2.4, 2.8, ''], [0.3, 6.4, 2.4, 2.8, ''], [7.8, 6.4, 2.4, 2.8, '']], s: [[-7.8, 6.4, 2.4, 2.8, ''], [-0.3, 6.4, 2.4, 2.8, ''], [6.6, 6.4, 2.4, 2.8, '']] },
  'bio:dwf:house-barn': { pane: 'win3', n: [[-5.5, 7.8, 2.5, 3.3], [5, 7.8, 2.5, 3.3]], s: [[-5, 7.8, 2.5, 3.3], [5.2, 7.8, 2.5, 3.3]] },
  'bio:dwf:house-tower': { pane: 'win0', deep: 0.2, w: [[1.2, 20.5, 2, 2.7]], e: [[-1, 20.5, 2, 2.7]], n: [[-1.9, 20.5, 1.7, 2.7], [4.1, 20.5, 1.7, 2.7]], s: [[-4, 20.5, 1.7, 2.7], [1.8, 20.5, 1.7, 2.7]] },
  'bio:orc:house-tower': { pane: 'win3', w: [[0, 17.3, 1.8, 2.2]], e: [[0.2, 17.3, 1.8, 2.2]] }
};
// chimneys to be built on the roof: [x, z, how thick]; flues: smoke comes from there without one of ours
const STACKS = { 'bio:elf:house-cottage': [[4.4, 3.4, 2.6]], 'bio:elf:house-hall': [[6.5, 2.4, 2.6]], 'nat:house0': [[4.6, -4.4, 3.6]], 'nat:house1': [[-12.6, -5.5, 3.8], [12.5, 3.6, 3.2]], 'nat:house2': [[-7.2, 3.6, 3.4]], 'bio:dwf:house-hall': [[7.5, -4.2, 4]], 'bio:dwf:house-tower': [[4.6, 4, 3.8]], 'bio:dwf:house-barn': [[7, 5, 3.6]] };
const RIDGE = { 'bio:elf:house-cottage': 1, 'bio:elf:house-tower': 1, 'bio:elf:house-hall': 1, 'nat:house0': 21.7, 'nat:house1': 21, 'nat:house2': 27.2, 'bio:dwf:house-hall': 25.5, 'bio:dwf:house-tower': 38, 'bio:dwf:house-barn': 24.6 };
const FLUES = { 'bio:dwf:house-cottage': [[6.7, 23, -3.7]], 'bio:orc:house-cottage': [[0, 19.5, 0]], 'bio:orc:house-hall': [[4, 18, 0]] };
// where a thatched roof goes on over the model's own: [ridge along x?, half its length, half its span, eave, ridge]
const THATCH = { 'nat:barn0': [true, 15.1, 14.9, 8.1, 25.4], 'nat:house0': [false, 7.7, 13, 7.3, 21.7] };

// ---------------------------------------------------------------- a house's shell: the model's triangles, stretched as world.js stretches them
export class Shell {
  constructor(raw, split, sc) { this.raw = raw; this.split = split == null ? raw.idx.length : split; this.sc = sc; this.views = {}; }
  // the triangles of a part ('b' walls, 'r' roof) that look that way, laid flat on it: [u0, v0, u1, v1, u2, v2, d0, d1, d2]
  view(way, part) {
    const k = way + part, c = this.views[k]; if (c) return c; const { pos, idx } = this.raw, [sx, sy, sz] = this.sc, o = [], a = part === 'r' ? this.split : 0, e = part === 'r' ? idx.length : this.split, P = [0, 0, 0];
    for (let i = a; i < e; i += 3) {
      const q = []; for (let j = 0; j < 3; j++) { const v = idx[i + j] * 3; P[0] = pos[v] * sx; P[1] = pos[v + 1] * sy; P[2] = pos[v + 2] * sz; if (way === 'top') q.push(P[0], -P[2], P[1]); else { const [ox, oz] = OUT[way]; q.push(P[0] * oz - P[2] * ox, P[1], P[0] * ox + P[2] * oz); } }
      const ar = (q[3] - q[0]) * (q[7] - q[1]) - (q[4] - q[1]) * (q[6] - q[0]); if (ar < 1e-4) continue; o.push([q[0], q[1], q[3], q[4], q[6], q[7], q[2], q[5], q[8], ar]); // (only the faces turned to us)
    }
    return (this.views[k] = o);
  }
  hit(way, part, u, v) { let best = null; for (const t of this.view(way, part)) { const s = ((u - t[0]) * (t[5] - t[1]) - (v - t[1]) * (t[4] - t[0])) / t[9], r = ((t[2] - t[0]) * (v - t[1]) - (t[3] - t[1]) * (u - t[0])) / t[9]; if (s < -1e-3 || r < -1e-3 || s + r > 1.002) continue; const d = t[6] * (1 - s - r) + t[7] * s + t[8] * r; if (best == null || d > best) best = d; } return best; }
  wall(way, u, y) { return this.hit(way, 'b', u, y); } // how far out from the house's middle the wall is there
  roof(x, z) { return this.hit('top', 'r', x, -z); }   // how high the roof is over (x, z)
  // a wall's plane at a window: the outermost of what is round it (its own hole does not count)
  plane(way, u, y, w, h) { let d = null; for (const [a, b] of [[0, 0], [-0.62, 0], [0.62, 0], [0, 0.62], [0, -0.62], [-0.5, -0.5], [0.5, 0.5]]) { const q = this.wall(way, u + a * w, y + b * h); if (q != null && (d == null || q > d)) d = q; } return d; }
}

// H: { key, land, shell, sc, seed, y0(lx, lz): the ground there below the house's foot }
const wide = (H, side) => 'ns'.includes(side) ? H.sc[0] : H.sc[2];
// the frame of a wall at (u, y) of the model: +z outwards from the wall's own face; false where there is no wall
function onWall(b, H, side, u, y, w, h, fn) {
  const k = wide(H, side), U = u * k, V = y * H.sc[1], d = H.shell.plane(side, U, V, w * k, h * H.sc[1]); if (d == null) return false; const [ox, oz] = OUT[side];
  b.push().at(oz * U + ox * d, V, -ox * U + oz * d).rot(0, FACE[side], 0); fn(w * k, h * H.sc[1]); b.pop(); return true;
}
// where a door is: its wall, its middle on the ground and the way out, in the house's own frame
export function doorOf(H, i = 0) { const l = DOORS[H.key], D = l && l[i]; if (!D) return null; const k = wide(H, D[0]), d = H.shell.plane(D[0], D[1] * k, 4 * H.sc[1], D[2] * k, 3), [ox, oz] = OUT[D[0]], q = d == null ? 12 : d; return { side: D[0], x: oz * D[1] * k + ox * q, z: -ox * D[1] * k + oz * q, ox, oz, w: D[2] * k }; }

const PAINT = [[0.13, 0.17, 0.08], [0.26, 0.19, 0.08], [0.3, 0.27, 0.2], [0.2, 0.1, 0.05], [0.1, 0.15, 0.12]]; // (shutters: moss, ochre, bone, russet, pine)
const LIT = [0.4, 0.32, 0.2], DARK = [0.05, 0.1, 0.2];
function pane(b, name, w, h, lit, z = 0.1) { b.card(name, [-w / 2, -h / 2, z], [w / 2, -h / 2, z], [w / 2, h / 2, z], [-w / 2, h / 2, z], { na: [0, 0.2, 1], col: lit ? LIT : DARK, f: lit ? GLOW : 0, kb: lit ? 0.92 : 1 }); }
function windowOf(b, w, h, what, lit, H) {
  const wd = K.LOOK[H.land].wood, c = K.mul(wd[0], 0.62), bar = what.includes('b'), t = 0.52;
  pane(b, bar ? 'win3' : 'win0', w, h, lit, 0.14);
  for (const s of [-1, 1]) b.box(t, h + t, 0.72, s * (w / 2 + t / 2 - 0.08), -h / 2 - t / 2, 0.2, { cell: 'planks', grain: 'y', col: c, lo: 0.82 });
  b.box(w + t * 1.9, t, 0.8, 0, h / 2 - 0.04, 0.2, { cell: 'planks', col: c, under: true, lo: 0.6 }); b.box(w + t * 3.2, 0.42, 1.25, 0, -h / 2 - 0.42, 0.35, { cell: bar ? 'stone1' : 'planks', col: bar ? K.LOOK[H.land].stone[0] : K.mul(c, 1.15), under: true, lo: 0.6 });
  if (what.includes('s')) { const p = H.paint, q = w * 0.56; for (const s of [-1, 1]) { b.push().at(s * (w / 2 + t + 0.02), 0, 0.22).rot(0, -s * b.rnd(0.12, 0.42), 0); b.box(q, h + 0.2, 0.2, s * q / 2, -h / 2 - 0.1, 0, { cell: 'planks', grain: 'y', col: K.mul(p, 2.2), jit: 0.03 }); for (const y of [-h * 0.3, h * 0.24]) b.box(q * 0.9, 0.3, 0.14, s * q / 2, y, 0.14, { cell: 'planks', col: K.mul(p, 1.5) }); b.pop(); } }
  if (what.includes('f')) { b.box(w + 0.7, 0.85, 1, 0, -h / 2 - 1.2, 0.85, { cell: 'planks', col: c, lo: 0.6, under: true }); for (let i = 0; i < 4; i++) { const x = (i - 1.5) * w * 0.29; b.push().at(x, -h / 2 - 0.6, 0.95).sway(); b.stand(b.R() < 0.5 ? 'flowers0' : 'flowers1', 0, -0.1, 0, 1.7, 1.55, b.rnd(-0.4, 0.4), { kb: 0.65, kt: 1.05, up: 0.8, s: [0, 0, 1, 0.8] }); b.pop(); } for (let i = 0; i < 2; i++) b.spray('ivy', (i - 0.5) * w * 0.7, -h / 2 - 1.1, 1.45, [0, 0.3, 1], 1.5, b.rnd(-0.3, 0.3), [1, 1, 0.9], 0.95, 0.1); }
}
// ivy up a wall from u0, wd wide at its foot, as high as top: sprays of leaves that lie on whatever face is there
function climber(b, H, side, u0, wd, top, n, cells) {
  const k = 1, [ox, oz] = OUT[side]; for (let i = 0; i < n; i++) {
    const t = Math.pow(b.R(), 0.8), y = 0.8 + t * top, spread = wd * (0.55 + 0.6 * Math.sin(t * 2.6 + 0.4)) * (1 - 0.35 * t), u = u0 + (b.R() - 0.5) * 2 * spread * k, a = b.rnd(-0.5, 0.5), s = b.rnd(2.4, 3.9) * (1 - 0.25 * t), c = b.pick(K.LOOK[H.land].leaf), sh = b.rnd(0.72, 1.06), d = H.shell.wall(side, u, y); if (d == null) continue;
    b.push().at(oz * u + ox * (d + 0.25), y, -ox * u + oz * (d + 0.25)).rot(0, FACE[side], 0); b.spray(b.pick(cells), 0, 0, 0, [b.rnd(-0.2, 0.2), 0.32, 1], s, a, c, sh, 0.16, 0.7); b.pop();
  }
}
// a house the war has been to (H.war: 1 boards nailed over its windows, 2 a shell has gone through its roof as well)
function boarded(b, w, h, H) {
  const wd = K.LOOK[H.land].wood, n = h > 3.6 ? 4 : 3; b.box(w + 0.2, h + 0.2, 0.12, 0, -h / 2 - 0.1, 0.1, { cell: 'white', col: [0.03, 0.025, 0.02], lo: 1 });
  for (let i = 0; i < n; i++) { b.push().at(b.rnd(-0.25, 0.25), ((i + 0.5) / n - 0.5) * h * 0.96, 0.44).rot(0, 0, b.rnd(-0.2, 0.2)); b.box(w + b.rnd(1.1, 2), h / n * b.rnd(0.6, 0.84), 0.24, 0, -h / n * 0.36, 0, { cell: 'planks', col: K.mul(b.pick(wd), b.rnd(0.85, 1.25)), jit: 0.06, under: true }); b.pop(); }
}
// a wall torn open by a shell, on the side the camera sees: a ragged black gap, the ends of the floor's joists and a beam hanging in it, and what
// came down with it spilt out into the garden
function breach(b, H) {
  const f = H.look || [0, 1], doors = (DOORS[H.key] || []).map((_, i) => doorOf(H, i)).filter(Boolean), S = K.LOOK[H.land].stone, W = K.LOOK[H.land].wood, coal = () => K.mul([0.05, 0.042, 0.036], b.rnd(0.7, 1.8));
  for (const side of [...'nesw'].sort((p, q) => OUT[q][0] * f[0] + OUT[q][1] * f[1] - OUT[p][0] * f[0] - OUT[p][1] * f[1])) for (const e of [0.4, -0.4, 0]) {
    const [ox, oz] = OUT[side], half = 'ns'.includes(side) ? H.half[0] : H.half[1], k = wide(H, side), u = e * half; if (half < 6 || doors.some(d => d.side === side && Math.abs(oz * d.x - ox * d.z - u) < 8)) continue;
    if (onWall(b, H, side, u / k, 4.6 / H.sc[1], 4.4 / k, 3.6 / H.sc[1], () => {
      const n = 13, U = K.cellOf('white'), c = [(U[0] + U[2]) / 2, (U[1] + U[3]) / 2], rim = [], dark = [0.016, 0.014, 0.013]; for (let i = 0; i < n; i++) { const a = i / n * 6.283, q = b.rnd(0.8, 1.16); rim.push([Math.cos(a) * q * 4.5, Math.sin(a) * q * (Math.sin(a) < 0 ? 4.3 : 3.6)]); }
      const m = b.vert(0, 0, 0.16, 0, 0, 1, ...c, dark), P = rim.map(([x, y]) => b.vert(x, y, 0.16, 0, 0.1, 1, ...c, dark)); P.forEach((q, i) => b.tri(m, q, P[(i + 1) % n]));
      b.box(5.6, 2.6, 0.1, -0.3, -1.4, 0.18, { cell: 'plaster', col: [0.13, 0.1, 0.065], jit: 0.4, round: 0, lo: 0.5, hi: 0.7 }); b.box(1.5, 1.9, 0.1, 1, -1, 0.24, { cell: 'white', col: dark }); // (the far wall of the room, its door)
      rim.forEach(([x, y], i) => { b.push().at(x * 1.02, y * 1.02 - 0.5, 0.1).rot(b.rnd(-0.2, 0.2), b.rnd(-0.3, 0.3), Math.atan2(y, x) + b.rnd(-0.3, 0.3)); b.box(b.rnd(1.2, 2), b.rnd(1, 1.5), b.rnd(0.9, 1.6), 0, 0, 0, { cell: 'stone' + i % 3, whole: true, col: K.mul(b.pick(S), b.rnd(0.5, 0.95)), jit: 0.16, round: 0.25, under: true, lo: 0.7 }); b.pop(); });
      for (let i = 0; i < 4; i++) b.beam([-2.8 + i * 1.8, 0.7, -0.4], [-2.8 + i * 1.8 + b.rnd(-0.2, 0.2), 0.7 - b.rnd(0, 0.5), b.rnd(0.9, 2.4)], 0.5, 0.6, { col: i % 2 ? coal() : K.mul(W[1], 0.8) }); b.beam([-3.4, 3, 0.4], [1.6, -3.6, 2.4], 0.6, 0.7, { col: coal() });
      const d = H.shell.plane(side, u, 4.6, 4.4, 3.6), gy = (x, z) => H.y0(oz * (u + x) + ox * (d + z), -ox * (u + x) + oz * (d + z)) - 4.6;
      for (let i = 0; i < 34; i++) { const z = 0.6 + 8.5 * Math.pow(b.R(), 1.5), x = b.rnd(-1, 1) * (3 + z * 0.55), s = b.rnd(0.8, 2.2) * (1.1 - z * 0.06), up = Math.max(0, 2.1 - z * 0.62) * b.R(); b.push().at(x, gy(x, z) - s * 0.2 + up, z).rot(b.rnd(-0.5, 0.5), b.rnd(0, 6), b.rnd(-0.5, 0.5)); b.box(s * 1.35, s * 0.8, s, 0, 0, 0, { cell: i % 5 ? 'stone' + i % 3 : 'plaster', whole: true, col: K.mul(b.pick(S), b.rnd(0.6, 1)), jit: s * 0.12, round: 0.3, lo: 0.5, tw: 0.88, td: 0.86 }); b.pop(); }
      for (let i = 0; i < 6; i++) { const z = b.rnd(1.5, 8), x = b.rnd(-4, 5), l = b.rnd(3, 6.5), a = b.rnd(0, 3.14); b.beam([x, gy(x, z) + 0.6 + b.rnd(0, 0.8), z], [x + Math.cos(a) * l, gy(x + Math.cos(a) * l, z + Math.sin(a) * l) + 0.3, z + Math.sin(a) * l], 0.42, 0.6, { cell: 'planks', col: i % 2 ? coal() : K.mul(b.pick(W), 0.85) }); }
    })) return;
  }
}
// where a burst has struck a wall: the plaster knocked off in pale rings round dark holes
function shotMarks(b, H, n) { for (let k = 0; k < n; k++) { const side = b.pick([...'nesw']), half = 'ns'.includes(side) ? H.half[0] : H.half[1], k0 = wide(H, side), u = b.rnd(-0.7, 0.7) * half, y = b.rnd(3, 7); onWall(b, H, side, u / k0, y / H.sc[1], 1.5 / k0, 1.5 / H.sc[1], () => { for (let i = 0, m = 6 + b.R() * 8; i < m; i++) { const x = (i / m - 0.5) * 7 + b.rnd(-0.7, 0.7), e = b.rnd(-1, 1) + x * 0.12, s = b.rnd(0.32, 0.62), Q = (r, z, c, a0) => { const a = [0, 1.57, 3.14, 4.71].map(t => [x + Math.cos(t + a0) * r, e + Math.sin(t + a0) * r, z]); b.card('white', a[0], a[1], a[2], a[3], { na: [0, 0.15, 1], col: c }); }; Q(s, 0.1, [0.36, 0.32, 0.26], b.rnd(0, 1.5)); Q(s * 0.5, 0.13, [0.03, 0.026, 0.022], b.rnd(0, 1.5)); } }); } }
// what is on the walls
export function dressBody(b, H) {
  if (H.war === 2) breach(b, H); if (H.war) shotMarks(b, H, H.war === 2 ? 5 : 3);
  const T = WINDOWS[H.key], human = H.land === 'human'; H.paint = PAINT[(b.R() * PAINT.length) | 0];
  if (T) for (const side of 'nesw') for (const [u, y, w, h, what = ''] of T[side] || []) { const lit = b.R() < (what.includes('b') ? 0.25 : 0.62); onWall(b, H, side, u, y, w, h, (W, Q) => { if (H.war && b.R() < (H.war === 1 ? 0.8 : 0.4)) boarded(b, W, Q, H); else if (human || T.frame || !T.pane) windowOf(b, W, Q, what, lit, H); else if (lit) pane(b, T.pane, W, Q, true, T.deep ? -T.deep : 0.08); }); }
  // the doors: stone steps down to the ground, a lamp beside it
  const D = DOORS[H.key] || []; D.forEach((q, i) => {
    const d = doorOf(H, i); if (!d || (i && H.key === 'bio:orc:house-tower')) return; const drop = -H.y0(d.x + d.ox * 3, d.z + d.oz * 3), n = clamp(Math.ceil((drop + 0.2) / 1.5), 1, 5), wd = clamp(d.w * 1.05, 4.6, 8.5), st = K.LOOK[H.land].stone;
    b.push().at(d.x, 0, d.z).rot(0, FACE[d.side], 0); for (let j = 0; j < n; j++) { const top = 0.45 - j * 1.5; b.box(wd + j * 0.9, 3, 2.1, b.rnd(-0.12, 0.12), top - 3, 1.1 + j * 1.9, { cell: 'slab', whole: true, col: b.pick(st), jit: 0.1, round: 0.3, lo: 0.45, hi: 0.98 }); }
    if (i === 0 || (human && H.key === 'nat:house1' && i === 1)) { const s = b.R() < 0.5 ? -1 : 1, x = s * (d.w / 2 + 1.9), y = H.land === 'orc' ? 6.4 : 7.4; if (H.land === 'orc') torch(b.push().at(x, 0, 1.2)); else { b.push().at(x, y, 0); b.beam([0, 1.7, -0.4], [0, 1.9, 1.7], 0.34, 0.34, { col: K.LOOK[H.land].wood[1] }); b.at(0, -0.65, 1.5); K.lamp(b); } b.pop(); }
    b.pop();
  });
  if (H.key === 'nat:barn0') barnFront(b, H);
  // something green up a wall away from the doors
  const free = [...'nesw'].filter(s => !D.some(q => q[0] === s)), len = s => H.shell.sc && ('ns'.includes(s) ? H.half[0] : H.half[1]);
  if (H.land !== 'orc' && H.land !== 'dwarf') for (const s of (free.length ? free : ['n']).slice(0, human ? 2 : 1)) if (b.R() < 0.85) { const L = len(s) * 0.72, e = b.R() < 0.5 ? -1 : 1; climber(b, H, s, e * (L - 2.5), 3.4, H.key === 'nat:house2' ? 15 : human ? 8 : 12, human ? 26 : 30, human ? ['ivy', 'ivy', 'hedge0'] : ['hedge2', 'ivy', 'hedge2']); }
}
export function torch(b) { const w = K.LOOK.orc.wood; b.log([0, -1, 0], [0.2, 8.2, 0.2], 0.42, 0.34, 6, { col: w[0] }); b.lathe([[0.45, 7.6, 0.6], [0.95, 8.6, 1], [0.8, 8.9, 0.7]], 7, { cell: 'iron', col: [0.14, 0.13, 0.12] }); for (let i = 0; i < 2; i++) b.lathe([[0.7 - i * 0.2, 8.7, 1], [0.8 - i * 0.25, 9.4, 1], [0.35 - i * 0.12, 10.4 + i * 0.4, 1], [0.02, 11.2 + i * 0.6, 0.9]], 6, { cell: 'white', col: i ? [0.62, 0.42, 0.14] : [0.5, 0.2, 0.035], f: GLOW, wob: 0.16 }); return b; }
function barnFront(b, H) { // the barn's open gable: a hay loft with its hoist, the great doors swung back, hay on the floor
  const w = K.LOOK.human.wood, c = K.mul(w[0], 0.8);
  onWall(b, H, 'e', 0, 14.6, 4, 4, (W, Q) => {
    b.box(W, Q, 0.3, 0, -Q / 2, 0.05, { cell: 'white', col: [0.035, 0.025, 0.018], lo: 1 }); for (const s of [-1, 1]) { b.box(0.6, Q + 0.6, 0.8, s * (W / 2 + 0.2), -Q / 2 - 0.3, 0.3, { cell: 'planks', grain: 'y', col: c }); b.push().at(s * (W / 2 + 0.4), 0, 0.5).rot(0, -s * 0.5, 0); b.box(W * 0.52, Q, 0.26, s * W * 0.26, -Q / 2, 0, { cell: 'planks', grain: 'y', col: K.mul(w[2], 0.8) }); b.pop(); }
    b.push().at(0, -Q / 2 + 0.2, 0.2); for (let i = 0; i < 7; i++) b.spray('straw', b.rnd(-W * 0.36, W * 0.36), b.rnd(0, Q * 0.42), b.rnd(0.2, 0.8), [b.rnd(-0.4, 0.4), 0.5, 1], b.rnd(1.7, 2.7), b.rnd(-0.6, 0.6), [0.7, 0.66, 0.58], b.rnd(0.75, 1), 0.15); b.pop();
    b.beam([0, Q * 0.86, -1], [0, Q * 0.92, 4.2], 0.75, 0.85, { col: c }); b.lathe([[0.7, Q * 0.6, 0.7], [0.75, Q * 0.7, 1]], 6, { cell: 'planks', col: w[1] }); b.beam([0, Q * 0.86, 3.6], [0, -4.2, 3.6], 0.14, 0.14, { cell: 'white', col: [0.42, 0.33, 0.2], end: null }); b.push().at(0, -7.3, 3.6); K.sack(b, [0.5, 0.42, 0.28], 1.1); b.pop();
  });
  const d = doorOf(H, 0); b.push().at(d.x, 0, d.z).rot(0, FACE.e, 0); const dw = d.w * 0.62, dh = 9.6 * H.sc[1];
  for (const s of [-1, 1]) { b.push().at(s * d.w * 0.52, 0.5, 0.35).rot(0, -s * b.rnd(0.18, 0.55), 0); b.box(dw, dh, 0.42, s * dw / 2, 0, 0, { cell: 'planks', grain: 'y', col: K.mul(w[2], 0.82) }); for (const y of [1.2, dh - 1.7]) b.box(dw * 0.94, 0.8, 0.3, s * dw / 2, y, 0.3, { cell: 'planks', col: c }); b.beam([s * 0.4, 1.8, 0.3], [s * dw * 0.92, dh - 1.6, 0.3], 0.3, 0.7, { cell: 'planks', col: c }); b.pop(); }
  b.push().at(0, 0.4, -2.2); for (let i = 0; i < 12; i++) { const x = b.rnd(-d.w * 0.42, d.w * 0.42), z = b.rnd(-5, 1.2); b.spray('straw', x, 0.25 + Math.max(0, -z) * 0.55 * b.R(), z, [b.rnd(-0.3, 0.3), 1, 0.5], b.rnd(2.2, 3.6), b.rnd(0, 6.28), [0.7, 0.66, 0.58], b.rnd(0.6, 0.95), 0.2); } b.pop(); b.pop();
}
// what is on the roof: chimney stacks and thatch. H.flues: where the smoke comes out
export function dressRoof(b, H) {
  const T = THATCH[H.key], thatched = T && (H.key === 'nat:barn0' || H.thatch); if (thatched) thatch(b, H, T);
  roofWear(b, H, thatched);
  H.flues = (FLUES[H.key] || []).map(f => [f[0] * H.sc[0], f[1] * H.sc[1], f[2] * H.sc[2]]);
  for (const [i, [x, z, t]] of (STACKS[H.key] || []).entries()) {
    if (i && b.R() < 0.4) continue; const X = x * H.sc[0], Z = z * H.sc[2]; let lo = 1e9, hi = -1e9; for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const y = H.shell.roof(X + a * t / 2, Z + c * t / 2); if (y != null) { lo = Math.min(lo, y); hi = Math.max(hi, y); } } if (hi < 0) continue; const ridge = (RIDGE[H.key] || 20) * H.sc[1], top = Math.max(hi + 4.2, ridge + 1.6 - i * 2), h = top - lo + 2.4;
    b.push().at(X, lo - 2.4, Z); stack(b, t, h, H.land); b.pop(); H.flues.push([X, top + 1.4, Z]);
  }
}
function stack(b, t, h, land) { // a chimney of fitted stones, black with soot towards its head, which is corbelled out, two clay pots
  const S = K.LOOK[land].stone, n = Math.max(3, Math.round(h / 1.75)), rh = h / n;
  for (let i = 0; i < n; i++) { const two = i % 2, k = (0.62 + 0.38 * Math.min(1, i / 2.5)) * (i > n - 2 ? 0.4 : i > n - 3 ? 0.7 : 1); for (const s of [-1, 1]) b.box(two ? t : t / 2 + 0.02, rh + 0.04, two ? t / 2 + 0.02 : t, two ? 0 : s * t / 4, i * rh, two ? s * t / 4 : 0, { cell: b.pick(['stone0', 'stone1', 'stone2']), whole: true, col: K.mul(b.pick(S), b.rnd(0.84, 1.05)), jit: 0.09, round: 0.22, lo: k * 0.86, hi: k }); }
  b.box(t + 1.1, 0.75, t + 1.1, 0, h, 0, { cell: 'slab', whole: true, col: K.mul(S[3], 0.45), jit: 0.06, under: true, lo: 0.6 }); b.box(t * 0.72, 0.16, t * 0.72, 0, h + 0.7, 0, { cell: 'white', col: [0.03, 0.028, 0.026] });
  if (land === 'human') for (const s of [-1, 1]) { b.push().at(s * t * 0.24, h + 0.7, s * 0.1); b.lathe([[0.66, 0, 0.7], [0.56, 0.8, 0.95], [0.7, 1.7, 1], [0.45, 1.72, 0.25], [0.02, 1.5, 0.1]], 8, { cell: 'plaster', col: [0.42, 0.2, 0.11], wob: 0.03 }); b.pop(); }
}
// what the years have done to a roof: moss in the shade and along the eaves, a place where tiles are gone and the battens show, a patch of new boards.
// Every house has its own, so that no two of a kind look alike
const TILE = { human: [[0.255, 0.21, 0.165], [0.37, 0.17, 0.108], [0.225, 0.235, 0.25]], elf: [[0.12, 0.32, 0.27], [0.12, 0.32, 0.27], [0.12, 0.32, 0.27]], dwarf: [[0.22, 0.24, 0.27], [0.22, 0.24, 0.27], [0.22, 0.24, 0.27]], orc: [[0.26, 0.15, 0.08], [0.26, 0.15, 0.08], [0.26, 0.15, 0.08]] };
function roofWear(b, H, thatched) {
  const top = (x, z) => H.shell.roof(x, z), W = H.half[0], D = H.half[1], wood = K.LOOK[H.land].wood, tile = TILE[H.land][(H.roof || 0) % 3];
  const flat = (x, z, e, bend) => { const m = top(x, z), a = top(x - e, z), c = top(x + e, z), d = top(x, z - e), f = top(x, z + e); if ([m, a, c, d, f].some(q => q == null) || Math.abs(a + c - 2 * m) > bend || Math.abs(d + f - 2 * m) > bend) return null; const nx = -(c - a) / (2 * e), nz = -(f - d) / (2 * e), l = Math.hypot(nx, 1, nz); return { x, y: m, z, n: [nx / l, 1 / l, nz / l] }; };
  const seek = (e, bend, steep, tries = 40) => { for (let i = 0; i < tries; i++) { const p = flat(b.rnd(-0.86, 0.86) * W, b.rnd(-0.86, 0.86) * D, e, bend); if (p && p.n[1] < steep && p.n[1] > 0.3) return p; } return null; };
  // the frame of a roof's face there: +y out of it, +z down the slope
  const on = (p, fn) => { const [nx, ny, nz] = p.n, q = Math.hypot(nx, nz) || 1, Z = [nx * ny / q, -q, nz * ny / q], X = [ny * Z[2] - nz * Z[1], nz * Z[0] - nx * Z[2], nx * Z[1] - ny * Z[0]]; b.push(); b.frame([p.x, p.y, p.z], X, p.n, Z); fn(); b.pop(); };
  if (!thatched && H.land !== 'orc' && H.land !== 'dwarf' && H.key !== 'bio:elf:house-barn') { // (the dwarves' roofs lie under deep snow)
    const p = seek(1.8, 0.5, 0.93); if (p && b.R() < 0.8) on(p, () => { const w = b.rnd(3.2, 4.4), l = b.rnd(3, 4.2); // tiles gone
      b.box(w, 0.16, l, 0, 0.12, 0, { cell: 'white', col: [0.05, 0.04, 0.034], jit: 0.12, round: 0 }); for (let i = 0; i < 3; i++) b.box(w + 0.3, 0.2, 0.3, 0, 0.24, (i - 1) * l * 0.32, { cell: 'planks', col: K.mul(wood[0], 0.8), jit: 0.05 }); for (const x of [-w * 0.3, w * 0.28]) b.box(0.34, 0.2, l + 0.4, x, 0.16, 0, { cell: 'planks', grain: 'y', col: K.mul(wood[1], 0.75) });
      for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283 + b.rnd(-0.2, 0.2), x = Math.cos(a) * w * 0.56, z = Math.sin(a) * l * 0.56; b.push().at(x, 0.2, z).rot(b.rnd(-0.05, 0.22), b.rnd(-0.4, 0.4), b.rnd(-0.12, 0.12)); b.box(b.rnd(1.2, 1.7), 0.24, b.rnd(1.3, 1.8), 0, 0, 0, { cell: 'shingle', col: K.mul(tile, b.rnd(1.3, 1.75)), jit: 0.08, under: true }); b.pop(); } });
    const q = b.R() < 0.55 && seek(2, 0.6, 0.93); if (q && !(p && Math.hypot(p.x - q.x, p.z - q.z) < 5)) on(q, () => { for (let i = 0; i < 4; i++) b.box(b.rnd(1, 1.3), 0.24, b.rnd(3.6, 5), (i - 1.5) * 1.15, 0.16 + (i % 2) * 0.1, b.rnd(-0.4, 0.4), { cell: 'planks', grain: 'y', col: K.mul(wood[2], b.rnd(0.85, 1.05)), jit: 0.05, under: true }); b.box(4.8, 0.2, 0.5, 0, 0.44, -1, { cell: 'planks', col: wood[2] }); }); // new boards nailed over a hole
  }
  if (H.war > 1) { // (on the side turned to the camera, where there is one; 3: a tarpaulin is lashed over the hole)
    const f = H.look || [0, 1]; let p = null; for (let i = 0; i < 160 && !p; i++) { const q = flat(b.rnd(-0.66, 0.66) * W, b.rnd(-0.62, 0.62) * D, 2.8, 1.8); if (q && q.n[1] > 0.3 && q.n[1] < 0.97 && (i > 110 || q.n[0] * f[0] + q.n[2] * f[1] > 0.15)) p = q; } if (p) on(p, () => H.war === 3 ? tarp(b, H, thatched) : holed(b, H, tile, thatched));
  }
  if (H.land === 'human' || H.land === 'elf') for (let k = 0, n = 1 + ((b.R() * 2) | 0); k < n; k++) { const c = seek(1, 1.4, 0.97); if (!c) continue; const m = b.rnd(1.2, 2.4), tone = b.pick([[1.35, 1.5, 0.75], [1.05, 1.35, 0.7], [1.6, 1.5, 0.72]]); for (let i = 0; i < 7; i++) { const p = flat(c.x + b.rnd(-m, m), c.z + b.rnd(-m, m), 0.7, 1.4); if (p) b.spray(b.R() < 0.6 ? 'hedge0' : 'bush', p.x, p.y + 0.12, p.z, p.n, b.rnd(1.2, 2.1), b.rnd(0, 6.28), K.mul(tone, 0.7), b.rnd(0.78, 1.04), 0.09, 0.8); } }
}
// a sheet of old canvas over a hole in the roof, held down by boards and stones, its corners roped; it sags where the rafters are gone
function tarp(b, H, thatched) {
  const w = b.rnd(8, 9.6), l = b.rnd(6.6, 7.8), c = b.pick([[0.4, 0.35, 0.24], [0.3, 0.31, 0.2], [0.46, 0.4, 0.29]]), W = K.LOOK[H.land].wood, S = K.LOOK[H.land].stone, p1 = b.rnd(0, 6); if (thatched) b.at(0, 1.8, 0);
  K.sheet(b, 7, 6, (u, v) => { const x = (u - 0.5) * w, z = (v - 0.5) * l, e = Math.min(u, 1 - u, v, 1 - v) * 2, sag = Math.exp(-((x / 2.4) ** 2 + (z / 2.1) ** 2)); return [x + 0.25 * Math.sin(v * 7 + p1), 0.34 + 0.34 * Math.min(1, e * 3) - 0.62 * sag + 0.13 * Math.sin(x * 1.9 + z * 0.8 + p1), z + (v > 0.9 ? 0.5 * Math.sin(u * 9 + p1) : 0), 0.72 + 0.34 * Math.min(1, e * 2) - 0.28 * sag]; }, { col: c, rep: [2, 2] });
  for (const [x, a] of [[-w * 0.36, 0.05], [w * 0.38, -0.07]]) { b.push().at(x, 0.72, 0).rot(0, a, 0); b.box(0.8, 0.3, l * 1.08, 0, 0, 0, { cell: 'planks', grain: 'y', col: K.mul(b.pick(W), 0.9), jit: 0.05 }); b.pop(); } b.push().at(0, 0.7, -l * 0.42).rot(0, 0.04, 0); b.box(w * 0.9, 0.3, 0.8, 0, 0, 0, { cell: 'planks', col: K.mul(b.pick(W), 0.85), jit: 0.05 }); b.pop();
  for (const [x, z] of [[-w * 0.1, l * 0.36], [w * 0.2, l * 0.4]]) { b.push().at(x, 0.6, z).rot(0, b.rnd(0, 6), 0); b.box(1.3, 0.9, 1, 0, 0, 0, { cell: 'stone1', whole: true, col: b.pick(S), jit: 0.14, round: 0.35, lo: 0.6 }); b.pop(); } for (const s of [-1, 1]) for (const e of [-1, 1]) b.log([s * w * 0.49, 0.45, e * l * 0.47], [s * w * 0.66, 0.2, e * l * 0.72], 0.09, 0.09, 3, { cell: 'white', col: [0.42, 0.34, 0.2], caps: false });
}
// a shell has gone through the roof: a ragged black hole, broken tiles round it, scorched ones up the slope, the burnt rafters standing in it (the frame: +y out of the roof, +z down it)
function holed(b, H, tile, thatched) {
  const r = b.rnd(3.2, 4.1), n = 13, U = K.cellOf('white'), u = (U[0] + U[2]) / 2, v = (U[1] + U[3]) / 2, rim = [], dark = [0.014, 0.012, 0.011], coal = () => K.mul([0.03, 0.026, 0.023], b.rnd(0.7, 1.8)), cell = thatched ? 'thatch' : 'shingle', T = thatched ? [0.72, 0.73, 0.78] : K.mul(tile, 1.4); if (thatched) b.at(0, 1.75, 0);
  for (let i = 0; i < n; i++) { const q = r * b.rnd(0.74, 1.16), a = i / n * 6.283; rim.push([Math.cos(a) * q * 1.08, Math.sin(a) * q]); }
  const m = b.vert(0, 0.17, 0, 0, 1, 0, u, v, dark), P = rim.map(([x, z]) => b.vert(x, 0.17, z, 0, 1, 0, u, v, dark)); P.forEach((q, i) => b.tri(m, P[(i + 1) % n], q));
  for (let i = 0; i < 26; i++) { const a = b.rnd(0, 6.283), d = r * b.rnd(1.05, i > 15 ? 1.7 : 1.95), z = Math.sin(a) * d - (i > 15 ? r * b.rnd(0.4, 1.3) : 0); b.push().at(Math.cos(a) * d * (i > 15 ? 0.6 : 0.95), 0.1, z - r * 0.25).rot(0, b.rnd(-0.12, 0.12), 0); b.box(b.rnd(0.9, 1.6), 0.12, b.rnd(1, 1.7), 0, 0, 0, { cell, col: K.mul(T, lerp(0.12, 0.5, clamp(d / r - 1, 0, 1))), jit: 0.12 }); b.pop(); }
  rim.forEach(([x, z], i) => { b.push().at(x * 1.05, 0.2, z * 1.05).rot(b.rnd(-0.25, 0.25), -Math.atan2(z, x) + b.rnd(-0.4, 0.4), b.rnd(0.05, 0.5)); b.box(b.rnd(1, 1.7), 0.28, b.rnd(1.2, 1.9), 0.25, 0, 0, { cell, col: K.mul(T, i % 3 ? b.rnd(0.12, 0.4) : b.rnd(0.5, 0.9)), jit: 0.1, under: true }); b.pop(); });
  for (let i = 0; i < 4; i++) { const x = (i - 1.5) * r * 0.55 + b.rnd(-0.25, 0.25); b.beam([x, 0.1, -r * 1.12], [x + b.rnd(-0.5, 0.5), b.rnd(0.35, 1.5), r * (i === 2 ? 1.05 : b.rnd(-0.4, 0.6))], 0.46, 0.6, { cell: 'planks', col: coal() }); }
  b.beam([-r * 1.05, 0.5, -r * 0.35], [r * b.rnd(0, 0.9), b.rnd(0.6, 1.6), -r * 0.3 + b.rnd(-0.5, 0.5)], 0.4, 0.5, { cell: 'planks', col: coal() });
}
// a thatched roof laid over the model's: a thick, slack mat of old straw. Its ridge has sunk between the rafters, its courses lie unevenly over each other, their ends hang
// out at the eaves and gables; grey from the weather, moss where the sun does not come, a patch of fresher straw; the ridge has a saddle of its own, pegged down with hazel rods
const OLD = [0.168, 0.13, 0.078], FRESH = [0.28, 0.215, 0.11], MOSS = [0.085, 0.1, 0.038], ENDS = [0.45, 0.4, 0.32];
function thatch(b, H, [alongX, L0, W0, y0, y1]) {
  const [sx, sy, sz] = H.sc, L = L0 * (alongX ? sx : sz) + 0.4, W = W0 * (alongX ? sz : sx), lo = y0 * sy, hi = y1 * sy, nx = clamp(Math.round(L * 2 / 2.4), 8, 15), slope = Math.hypot(W, hi - lo), nz = (hi - lo) / slope, ny = W / slope, p1 = b.rnd(0, 60), F = K.layFlag('thatch'), ss = (a, c, v) => { const t = clamp((v - a) / (c - a), 0, 1); return t * t * (3 - 2 * t); };
  const h2 = (i, j) => { const q = Math.sin(i * 127.1 + j * 311.7 + p1) * 43758.5; return q - Math.floor(q); }, ns = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = ss(0, 1, x - i), v = ss(0, 1, y - j); return lerp(lerp(h2(i, j), h2(i + 1, j), u), lerp(h2(i, j + 1), h2(i + 1, j + 1), u), v); };
  b.push(); if (!alongX) b.rot(0, Math.PI / 2, 0);
  const sunk = x => -1.5 * (1 - Math.pow(Math.abs(x / L), 2.4)) - 0.9 * (ns(x * 0.16, 9) - 0.5), bend = t => ss(0, 0.2, t), patch = [b.rnd(-0.6, 0.35) * L, b.rnd(0.24, 0.4), b.rnd(3.6, 5.4), b.R() < 0.5 ? 1 : -1];
  // a spot of it: t 0 the ridge .. 1 the eave, s the side, out: how far over the model's roof
  const at = (x, t, s, out) => { const k = bend(t), o = out + (ns(x * 0.3 + s * 7, t * 4) - 0.5) * 0.95 - 0.35 * t * (1 - t) * 4, c = Math.hypot(lerp(1, ny, k), nz * k); return [x + 0.5 * (ns(t * 5, x > 0 ? 3 : 8) - 0.5) * ss(0.8, 1, Math.abs(x / L)), lerp(hi, lo, t) + sunk(x) * (1 - 0.62 * t) + o * lerp(1, ny, k) / c, s * (W * t + o * nz * k / c)]; };
  const tone = (x, t, s) => { const g = ns(x * 0.19 + s * 5, t * 2.6), w = ns(x * 0.62 + 31 + s, t * 1.1), damp = ss(0.72, 1.02, t) * 0.4, fr = s === patch[3] ? ss(0.6, -0.2, Math.max(Math.abs(x - patch[0]) / patch[2] - 1, Math.abs(t - patch[1]) / 0.17 - 1) * 2) : 0, m = clamp((g - (s < 0 ? 0.44 : 0.6)) * 3.4, 0, 1) * (0.45 + 0.55 * t); return K.mix3(K.mix3(K.mul(OLD, (0.7 + 0.62 * w) * (1 - damp)), FRESH, fr * 0.8), MOSS, m * 0.86 * (1 - fr)); };
  const put = (x, t, s, out, k, c, n) => { const kk = bend(t), P = at(x, t, s, out), N = n || [0, lerp(1, ny, kk), s * nz * lerp(0.35, 1, kk)]; return b.vert(...P, ...N, ...b.lay('thatch', x + s * 5.5, t * slope), c || tone(x, t, s), k, F); };
  const C = [[0, 0.4], [0.33, 0.72], [0.65, 1]], fringe = (x0, x1, t, s, out, len, k) => { const A = at(x0, t, s, out), B = at(x1, t, s, out), l0 = len * b.rnd(0.65, 1.25), l1 = len * b.rnd(0.65, 1.25), su = b.rnd(0, 0.45), o = 0.42; b.card('straw', [A[0], A[1] - l0 * (nz * 0.9 + 0.25), A[2] + s * l0 * ny * 0.8], [B[0], B[1] - l1 * (nz * 0.9 + 0.25), B[2] + s * l1 * ny * 0.8], [B[0], B[1] + o * nz + 0.12, B[2] - s * o * ny], [A[0], A[1] + o * nz + 0.12, A[2] - s * o * ny], { na: [0, 0.5, s], nt: [0, 0.8, s], col: ENDS, kb: 0.62 * k, kt: 0.86 * k, s: [su, 0, su + 0.5, 1] }); };
  if (b.marks[b.marks.length - 1] !== b.count) b.marks.push(b.count);
  for (const s of [-1, 1]) for (const [c, [t0, t1]] of C.entries()) {
    const last = c === 2, X = i => -L + 2 * L * i / nx, E = i => t1 + (last ? 0.055 : 0.06) * (ns(i * 0.7 + c * 9, s * 3 + 5) - 0.5) + (last ? 0.03 : 0), o1 = last ? 2.35 : 1.75, rows = [[0, 0.95, 0.72], [0.5, 1.45, 0.94], [1, o1, 1]].map(([q, o, k], j) => { const r = []; for (let i = 0; i <= nx; i++) r.push(put(X(i), lerp(t0, E(i), q), s, o, c || j ? k : 0.95)); return r; });
    const lip = [], back = []; for (let i = 0; i <= nx; i++) { const e = E(i); lip.push(put(X(i), e - 0.012, s, last ? 0.5 : 0.85, 0.34, null, [0, -0.35, s])); if (last) back.push(put(X(i), e - 0.16, s, -0.5, 0.12, null, [0, -1, 0])); }
    const q4 = (A, B, D, E2) => s > 0 ? b.quad(A, B, D, E2) : b.quad(E2, D, B, A); for (let i = 0; i < nx; i++) { for (let j = 0; j < 2; j++) q4(rows[j + 1][i], rows[j + 1][i + 1], rows[j][i + 1], rows[j][i]); q4(lip[i], lip[i + 1], rows[2][i + 1], rows[2][i]); if (last) q4(back[i], back[i + 1], lip[i + 1], lip[i]); }
    for (let i = 0; i < nx; i++) { const x0 = X(i) - b.rnd(0, 0.5), x1 = X(i + 1) + b.rnd(0, 0.5), t = (E(i) + E(i + 1)) / 2 - 0.004; fringe(x0, x1, t, s, o1 - 0.05, last ? 2.1 : 0.95, last ? 1 : 0.86); if (last) fringe(x0 + 0.8, x1 + 0.6, t - 0.02, s, o1 - 0.7, 2.3, 0.62); }
    // the ends at the gables: the thickness of the mat, straw standing out of it
    for (const [i, d] of [[0, -1], [nx, 1]]) { const x = X(i), A = rows.map((_, j) => at(x, lerp(t0, E(i), j / 2), s, [0.95, 1.45, o1][j])), Q = A.map((p, j) => [b.vert(...p, d, 0.3, 0, ...b.lay('thatch', j * 1.5, 0), OLD, 0.75, F), b.vert(p[0] - d * 0.25, p[1] - 1.9, p[2] - s * 0.5, d, -0.3, 0, ...b.lay('thatch', j * 1.5, 2), OLD, 0.26, F)]); for (let j = 0; j < 2; j++) if (s * d > 0) b.quad(Q[j][1], Q[j + 1][1], Q[j + 1][0], Q[j][0]); else b.quad(Q[j][0], Q[j + 1][0], Q[j + 1][1], Q[j][1]);
      for (let j = 0; j < 2; j++) { const p = A[j], q = A[j + 1], l = b.rnd(0.9, 1.5), su = b.rnd(0, 0.4); b.card('straw', [p[0] + d * l, p[1] - 0.7, p[2]], [q[0] + d * l, q[1] - 0.7, q[2]], [q[0] - d * 0.3, q[1] + 0.12, q[2]], [p[0] - d * 0.3, p[1] + 0.12, p[2]], { na: [d, 0.6, 0], nt: [d * 0.4, 1, s * 0.4], col: ENDS, kb: 0.7, kt: 0.86, s: [su, 0, su + 0.55, 1] }); } }
  }
  // the saddle on the ridge, its edge cut in teeth, held by rods and crossed withies
  const T = 3.3 / slope, col = x => K.mul(K.mix3(OLD, [0.24, 0.205, 0.15], ns(x * 0.4, 2)), 0.92 + 0.3 * ns(x * 0.9, 6)), m = nx + 3, XX = i => -L - 0.35 + (2 * L + 0.7) * i / m; for (const s of [-1, 1]) {
    const A = [], B = [], D = []; for (let i = 0; i <= m; i++) { const x = XX(i), e = T * (i % 2 ? 1.28 : 0.98) + 0.012 * ns(i, 4); A.push(put(x, 0, s, 1.95, 1, col(x), [0, 1, s * 0.15])); B.push(put(x, e, s, 1.95, 0.94, col(x))); D.push(put(x, e + 0.004, s, 1.05, 0.34, col(x), [0, -0.2, s])); }
    for (let i = 0; i < m; i++) if (s > 0) { b.quad(B[i], B[i + 1], A[i + 1], A[i]); b.quad(D[i], D[i + 1], B[i + 1], B[i]); } else { b.quad(A[i], A[i + 1], B[i + 1], B[i]); b.quad(B[i], B[i + 1], D[i + 1], D[i]); }
    const rod = (x0, t0, x1, t1, r = 0.13) => b.log(at(x0, t0, s, 2.12), at(x1, t1, s, 2.12), r, r, 3, { cell: 'white', col: [0.115, 0.082, 0.052], caps: false }), n = Math.round(L / 2.1); for (let i = 0; i < n; i++) { const x0 = -L + 2 * L * i / n, x1 = -L + 2 * L * (i + 1) / n; rod(x0, T * 0.3, x1, T * 0.3); rod(x0, T * 0.86, x1, T * 0.86); rod(x0, T * 0.3, (x0 + x1) / 2, T * 0.86, 0.1); rod((x0 + x1) / 2, T * 0.86, x1, T * 0.3, 0.1); }
  }
  b.pop();
}
