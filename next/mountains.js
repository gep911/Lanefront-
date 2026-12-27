// Lanefront "next" renderer: the rock mountains of the rolling maps (GEP 2026-12-23, with pictures of another RTS: lone rock
// stacks and clusters of them, sheer fluted cliffs, flat green tops, sandy feet).
// The sim (terrain.js) says where they stand: every part of a steep mountain is a wobbly ellipse that nothing on the ground
// enters, with a height of its own. Here each part is a stack, put together from cut blocks (stone.js), always inside the sim's
// outline, so a unit walks along the foot of the rock and never through it: a wall of pillars, each in a few courses that step
// back (the ledges), some standing proud of the brow, some broken off below it; lower buttresses in front of them; a core behind;
// a big stack has a second, lower floor on one side. On top lies the land's turf, crust or snow with a ragged lip over the edge,
// at the foot a skirt of sand with fallen blocks and stones. The same stacks, bigger and plainer, stand past the edge of the map
// (view only).
import * as THREE from 'three/webgpu';
import { Block, TOP, HIDE, Heap, LANDS, STONE, chunk, pebble, turnBy, landW, shadeHeaps, hideBuried, dressStone, heapNodes, mixA, toLin } from './stone.js';
import { LitMaterial } from './light.js';
import { rng } from './kit.js';

export const MV = 1.95; // how tall a mountain is drawn, per unit of the sim's height (it only needs to block shots there)
const TAU = Math.PI * 2, clamp = (v, a, b) => v < a ? a : v > b ? b : v, sstep = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t), lerp = (a, b, t) => a + (b - a) * t;
const wob = (p, a) => 1 + 0.13 * Math.sin(3 * a + p.n1) + 0.07 * Math.sin(5 * a + p.n2);
const blobQ = (p, x, y) => { const c = Math.cos(p.rot), s = Math.sin(p.rot), dx = x - p.x, dy = y - p.y, lx = (dx * c + dy * s) / p.rx, ly = (dy * c - dx * s) / p.ry; return Math.hypot(lx, ly) / wob(p, Math.atan2(ly, lx)); }; // (terrain.js)
const own = (p, k) => { const v = Math.sin(p.n1 * 127.1 + p.n2 * 311.7 + k * 74.7) * 43758.5453; return v - Math.floor(v); }; // (0..1, a part's own numbers)

// ---------------------------------------------------------------- how high a part stands
// One part of a mountain is its clear high point, the others stand lower, each by its own amount. A big part has a lower floor on one side,
// mostly the one turned to the camera: cut: { a, d } the line across it (sideOf > 0: on the lower floor), low: how high that floor is
export function shapeOf(p, H, big = Math.min(p.rx, p.ry) > 25 && Math.max(p.rx, p.ry) > 33) {
  if (!big || own(p, 6) > 0.72) return { H, low: H, cut: null };
  const way = Math.PI * (0.5 + (own(p, 3) - 0.5) * 0.9) - p.rot;
  return { H, low: H * (0.62 + 0.2 * own(p, 4)), cut: { a: Math.atan2(p.ry * Math.sin(way), p.rx * Math.cos(way)), d: 0.16 + 0.3 * own(p, 5) } };
}
export function partShape(m, p) { let hi = m.parts[0]; for (const o of m.parts) if (o.k > hi.k) hi = o; return shapeOf(p, m.h * MV * (p === hi ? 1.18 : Math.pow(p.k, 1.2) * (0.8 + 0.24 * own(p, 1)))); }
const sideOf = (p, cut, x, y) => { const c = Math.cos(p.rot), s = Math.sin(p.rot), dx = x - p.x, dy = y - p.y; return (dx * c + dy * s) / p.rx * Math.cos(cut.a) + (dy * c - dx * s) / p.ry * Math.sin(cut.a) - cut.d; };
// how high its top lies over the ground in its middle, at (x, y): gently domed and uneven
function lid(p, sh, x, y, lower) {
  const q = blobQ(p, x, y), k = sstep((0.86 - q) / 0.3), roll = (Math.sin(x * 0.13 + p.n1 * 5) * Math.cos(y * 0.11 - p.n2 * 5) + 0.5 * Math.sin(x * 0.27 - y * 0.21 + p.n1)) * 0.8;
  if (lower == null) lower = !!sh.cut && sideOf(p, sh.cut, x, y) > 0;
  return lower ? sh.low + (roll * 0.6 + 0.7) * k : sh.H + (roll + Math.min(3.4, Math.min(p.rx, p.ry) * 0.07) * (1 - q * q)) * k;
}
export const seat = (p, sh, x, y) => lid(p, sh, x, y);
export const atStep = (p, sh, x, y) => !!sh.cut && Math.abs(sideOf(p, sh.cut, x, y)) < 0.17; // (too near the step between its floors for a tree)
// how high the rock stands at (x, y) (what shells meet and aircraft keep above): steep at the rim like the sim's
export const rockTop = (p, sh, x, y, q) => lid(p, sh, x, y) * (1 - 0.9 * sstep((q - 0.76) / 0.24));

// ---------------------------------------------------------------- how each land's cliffs are built
// beds: where its ledges lie (shares of the height), one of these ways for each stack; step: how far each course steps back (px); snap: how strongly the pillars turn to the
// mountain's few joint directions (1: all of them); lean; wide: the pillars' width; proud, low: how many stand over the brow, how many are broken
// off under it; gap: clefts left open; lip: the turf's (th: thick, over: overhang, hang: how far its fringe hangs down, rag: how ragged, soft: under 1 for a hard crust); bandy: how much its beds differ
const STYLE = {
  human: { beds: [[0.2, 0.31, 0.7], [0.42, 0.54], [0.3, 0.76], [0.16, 0.5, 0.6]], step: [0.7, 2.3], snap: 0.6, lean: 0.1, wide: [9, 18], proud: 0.15, low: 0.24, gap: 0.22, lip: { th: 0.9, over: [0, 1.2], hang: [0.5, 2.8], rag: 0.5 }, bandy: 0.7, slant: 0.2 },
  elf: { beds: [[0.18, 0.29, 0.64], [0.38, 0.5], [0.27, 0.72], [0.22, 0.56, 0.66]], step: [0.7, 2.2], snap: 0.5, lean: 0.09, wide: [8, 17], proud: 0.12, low: 0.26, gap: 0.24, lip: { th: 1.1, over: [0.1, 1.5], hang: [0.7, 4], rag: 0.5 }, bandy: 0.5, slant: 0.24 },
  dwarf: { beds: [[0.3, 0.72], [0.14, 0.4, 0.5, 0.86], [0.56, 0.68], [0.2, 0.28, 0.78]], step: [0.7, 2.6], snap: 0.5, lean: 0.08, wide: [9, 19], proud: 0.22, low: 0.2, gap: 0.2, lip: { th: 1.8, over: [0.4, 1.5], hang: [0.4, 1.7] }, bandy: 0.5, slant: 0.5 },
  orc: { beds: [[0.08, 0.15, 0.56, 0.88], [0.3, 0.37, 0.43, 0.84], [0.2, 0.62, 0.69], [0.13, 0.48, 0.54, 0.6, 0.9]], step: [0.5, 2.7], snap: 0.56, lean: 0.07, wide: [10, 21], proud: 0.2, low: 0.2, gap: 0.24, lip: { th: 0.3, over: [-4.6, -1.3], hang: [0.75, 1.05], rag: 1.2, soft: 0.5 }, bandy: 0.92, slant: 0.4 }
};
const HUE = { heather: toLin('#8d6a7c'), bare: toLin('#9a8a62'), straw: toLin('#b7a869'), fern: toLin('#66703f'), fernD: toLin('#36452a'), vine: toLin('#46543a'), vineL: toLin('#676f4a'), grassD: toLin('#4a5230'), bone: toLin('#e2c795'), root: toLin('#8d7150'), dryD: toLin('#6f5636'), dry: toLin('#c0a263'), ice: toLin('#a9c9db'), iceD: toLin('#7ba4c0'), blue: toLin('#9db4cb'), white: toLin('#dbe3ea') };

// one stack. e: { p, sh, hG (the ground there), seed, land, far, sibs (its mountain's other parts: [{ p, sh }]) }, rock, bits: the heaps it goes to (bits: what casts
// no shadow), nz(x, y): a broad noise, soil(x, y): the ground's own colour, rich: how much small stuff (0..1: less on a map with many mountains)
function stack(rock, bits, e, nz, soil, ox, oz, rich) {
  const many = rich < 0.8; // (a map with more than 20 stacks: the edges of their turf and sand are divided more coarsely)
  const { p, sh, hG, land, far } = e, R = rng(e.seed), L = STONE[land], K = STYLE[land], li = LANDS.indexOf(land), h0 = rock.n, t0 = bits.n, blocks = [], later = [];
  const cx = p.x + ox, cz = p.y + oz, gc = hG(p.x, p.y), rad = Math.min(p.rx, p.ry), size = clamp(rad / 33, 0.6, 1.35), YA = gc + sh.H, YB = gc + sh.low;
  const ground = (x, z) => hG(x - ox, z - oz), inQ = (x, z) => blobQ(p, x - ox, z - oz), side = (x, z) => sh.cut ? sideOf(p, sh.cut, x - ox, z - oz) : -1, rr = (a, b) => a + (b - a) * R();
  const buried = (x, z, Y) => e.sibs.some(o => blobQ(o.p, x - ox, z - oz) < 0.72 && hG(o.p.x, o.p.y) + o.sh.low > Y - 3); // (inside a taller neighbour)
  // the outline, by its length
  const n = 128, O = []; let len = 0; { const c = Math.cos(p.rot), s = Math.sin(p.rot); for (let i = 0; i <= n; i++) { const a = i / n * TAU, k = wob(p, a), lx = Math.cos(a) * k * p.rx, ly = Math.sin(a) * k * p.ry, x = cx + lx * c - ly * s, z = cz + lx * s + ly * c; if (i) len += Math.hypot(x - O[i - 1][0], z - O[i - 1][1]); O.push([x, z, len]); } }
  const on = s => { s = ((s % len) + len) % len; let i = 1; while (i < n && O[i][2] < s) i++; const a = O[i - 1], b = O[i], t = (s - a[2]) / (b[2] - a[2] || 1); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
  const at = s => { const [x, z] = on(s), a = on(s - 3), b = on(s + 3), dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return { x, z, nx: dz / l, nz: -dx / l }; };
  // the mountain's joints (the few ways its faces turn) and beds (how its ledges lie: all leaning the same way)
  const J0 = own(e.root || p, 7) * TAU, joints = Array.from({ length: 7 }, (_, i) => J0 + (i + (own(e.root || p, 11 + i) - 0.5) * 0.5) * TAU / 7), bx = (own(e.root || p, 8) - 0.5) * 0.15, bz = (own(e.root || p, 9) - 0.5) * 0.15;
  const turnTo = (az, k) => { let d = 9; for (const j of joints) { const q = Math.atan2(Math.sin(j - az), Math.cos(j - az)); if (Math.abs(q) < Math.abs(d)) d = q; } return az + d * k; };
  const beds = K.beds[own(p, 23) * K.beds.length | 0].map(b => (b + rr(-0.03, 0.03)) * sh.H), juts = Array.from({ length: beds.length + 1 }, (_, i) => i ? rr(-0.5, 1.7) * size : 0), bedOf = y => { let i = 0; while (i < beds.length && y - gc > beds[i] + 0.5) i++; return i; }, band = Array.from({ length: beds.length + 1 }, (_, i) => clamp(own(p, 31 + i * 3) < 0.42 ? rr(0.55, 1) : rr(-0.1, 0.4), 0, 1) * K.bandy), shade = band.map(() => rr(-0.12, 0.12));
  // the colour of a block
  const paint = (Y0, tone, k = 1) => { const b = bedOf(Y0), base = clamp(0.33 + tone * 0.34 + shade[b], 0, 1); return (x, y, z, f) => { const t = clamp((y - gc) / (sh.H || 1), 0, 1), v = nz(x * 0.03, z * 0.03 + y * 0.02); let c = mixA(L.rock[0], L.rock[1], clamp(base + t * 0.2 - 0.06 + v * 0.3, 0, 1)); c = mixA(c, L.band[0], L.band[1] * band[b]); const u = k * (f.n[1] > 0.6 ? 1.07 : 1); return [c[0] * u, c[1] * u, c[2] * u]; }; };
  // what grows or lies on a face: ledges most, then what leans back
  const lies = (luck) => (f, x, y, z) => {
    const u = f.n[1], v = nz(x * 0.06 + 7, z * 0.06 + y * 0.05), t = clamp((y - gc) / (sh.H || 1), 0, 1);
    if (land === 'human') return u > 0.7 ? 0.2 + luck * 0.6 : u > 0.35 ? 0.14 + luck * 0.2 : clamp(0.08 + v * 0.35, 0, 0.3);
    if (land === 'elf') return u > 0.7 ? 0.4 + luck * 0.6 : u > 0.35 ? 0.26 + luck * 0.3 : clamp(0.14 + v * 0.6 - t * 0.08, 0, 0.44);
    if (land === 'dwarf') return u > 0.62 ? 0.95 : u > 0.3 ? 0.42 + luck * 0.4 : clamp(0.1 + v * 0.35, 0, 0.3);
    return u > 0.7 ? 0.35 + luck * 0.3 : 0;
  };
  const add = (B, o = {}) => { blocks.push(B); later.push({ land: li, rnd: R(), col: o.col || paint(o.y == null ? gc : o.y, o.tone == null ? R() : o.tone, o.k), cover: o.bare ? null : lies(R()), ground, brow: o.brow == null ? null : o.brow, joint: o.joint, thin: o.thin }); return B; }; // (drawn at the end, when it is known what the others hide of it)
  const level = (B, Y, t = 1) => { const l = Math.hypot(bx * t, 1, bz * t); return B.cut(-bx * t / l, 1 / l, -bz * t / l, (Y - bx * t * cx - bz * t * cz) / l, TOP); };
  const inside = B => { // shoves a block's foot back inside the sim's outline: [how far x, z]
    let mx = 0, mz = 0; for (let k = 0; k < 3; k++) { let hi = 0.985, hx = 0, hz = 0; const lo = B.box()[1] + 13; for (const f of B.F) for (const i of f.v) { if (B.V[i * 3 + 1] > lo) continue; const x = B.V[i * 3], z = B.V[i * 3 + 2], q = inQ(x, z); if (q > hi) { hi = q; hx = x; hz = z; } } if (hi === 0.985) break; const t = 1 - 0.975 / hi, dx = (cx - hx) * t, dz = (cz - hz) * t; B.move(dx, 0, dz); mx += dx; mz += dz; }
    return [mx, mz];
  };
  const trim = B => { // strikes off what still sticks out past the outline, higher up
    for (let k = 0; k < 6; k++) { let hi = 1, hx = 0, hz = 0; for (const f of B.F) for (const i of f.v) { const x = B.V[i * 3], z = B.V[i * 3 + 2], q = inQ(x, z); if (q > hi) { hi = q; hx = x; hz = z; } } if (hi === 1) return; const x = cx + (hx - cx) * 0.97 / hi, z = cz + (hz - cz) * 0.97 / hi, gx = inQ(x + 1, z) - inQ(x - 1, z), gz = inQ(x, z + 1) - inQ(x, z - 1), l = Math.hypot(gx, gz); B.cut(gx / l, 0, gz / l, (gx * x + gz * z) / l); }
  };

  // a pillar: at q (on the outline, or on the inner cliff), w wide, from `base` (null: the ground) to Y, its front `ins` px behind q. Its courses stand on each other,
  // each a little further back
  let tops = 0; const ledges = []; // (ledges: where grass takes hold on the wall)
  function pillar(q, w, ins, base, Y, o) {
    let fx0 = q.x - q.nx * ins, fz0 = q.z - q.nz * ins;
    const az = turnTo(Math.atan2(q.nz, q.nx) + rr(-0.2, 0.2), o.snap == null ? K.snap : o.snap), g = base == null ? Math.min(ground(q.x, q.z), ground(fx0, fz0)) : base, deep = o.deep || clamp(w * 1.15, 11, 22) * (far ? 1.4 : 1), lean = K.lean * rr(0.5, 1.5);
    // (no wall of bricks: a pillar has slipped along its cleft, so its beds don't meet its neighbour's; some stand unbroken from foot to brow, in others a thin bed lies between two thick ones)
    const slip = far ? 0 : R() < 0.45 ? rr(-5, 5) * size : rr(-1.4, 1.4), whole = far ? 0.5 : R() < 0.24 ? 0.3 : 0.84, cuts = []; for (const b of beds) { const y = gc + b + slip + rr(-0.9, 0.9); if (y > g + 4 && y < Y - 4 && y - (cuts[cuts.length - 1] || -1e9) > 2 && R() < whole) { cuts.push(y); const y2 = y + rr(1.7, 3.4) * size; if (!far && R() < 0.26 && y2 < Y - 5) cuts.push(y2); } } cuts.push(Y);
    if (o.brokenAt && cuts.length > 1) cuts.pop();
    let low = g, back = 0; const cl = 0.5 + R() * 0.55, cr = -0.5 - R() * 0.55, kl = rr(0.08, 0.34), kr = rr(0.08, 0.34), tone = R();
    cuts.forEach((y, i) => {
      const last = i === cuts.length - 1, bit = Math.min(w, y - low) / 13, a = az + rr(-0.07, 0.07), ww = w * rr(0.93, 1.05), t = lean * rr(0.6, 1.3), B = new Block(-deep, low - (i ? 0.5 : 6), -ww / 2, 1, y + 9, ww / 2); if (!last && Math.abs(side(q.x, q.z)) > 0.4) B.F[5].tag = HIDE; // (its back lies in the core; that of the top one may stand out over the brow)
      B.cut(Math.cos(t), Math.sin(t), 0, Math.sin(t) * low); // its face, leaning back
      B.chop(cl + rr(-0.1, 0.1), t * 0.8, 0, low, ww * (0.5 - kl)); B.chop(cr + rr(-0.1, 0.1), t * 0.8, 0, low, -ww * (0.5 - kr)); // the two sides struck off
      const in1 = back - (far ? 0 : juts[bedOf(low + 1)]); B.turn(turnBy(-a, 0, 0)).move(fx0 - Math.cos(a) * in1, 0, fz0 - Math.sin(a) * in1); // (a hard bed stands out over the one below it)
      if (last && o.slant) { const s = rr(0.25, 0.6), w1 = a + (R() < 0.5 ? 1 : -1) * rr(0.9, 2.2), nY = Math.cos(s); B.cut(Math.cos(w1) * Math.sin(s), nY, Math.sin(w1) * Math.sin(s), Math.cos(w1) * Math.sin(s) * (fx0 - Math.cos(a) * 4) + nY * y + Math.sin(w1) * Math.sin(s) * (fz0 - Math.sin(a) * 4), TOP); level(B, y + 3); }
      else if (last && !o.free) level(B, y - ++tops * 0.618 % 1 * 0.5, 0); else level(B, y, 1); // (no two tops at one height: where they overlap they would flicker)
      if (!far || last) B.chip(a + rr(-0.35, 0.35), rr(0.55, 0.95), rr(0.5, 2.6) * bit); // its upper edge worn off
      if (!far && R() < 0.4) B.chip(a + (R() < 0.5 ? 1 : -1) * rr(0.35, 1.2), rr(0.15, 0.8), rr(2.4, 5.2) * bit); // (and here and there a whole corner gone)
      if (!far) { B.chip(a + rr(0.5, 1.1), rr(0.2, 0.75), rr(0.4, 2.8) * bit); if (R() < 0.6) B.chip(a - rr(0.5, 1.1), rr(0.2, 0.75), rr(0.4, 2.8) * bit); }
      if (!i && base == null) { const [mx, mz] = inside(B); fx0 += mx; fz0 += mz; } // (the courses above go with it)
      trim(B);
      add(B, { y: low + 1 - slip, tone: clamp(tone + rr(-0.24, 0.24), 0, 1), brow: o.free ? (last ? Y + 4 : low > g + 1 ? y + 9 : null) : o.brow, joint: i > 0, thin: clamp(9 / Math.min(w, y - low + 3), 1, 2.5) });
      if (!last && !far) { const k = in1 + Math.tan(t) * (y - low) + 0.7; ledges.push([fx0 - Math.cos(a) * k, y, fz0 - Math.sin(a) * k]); }
      if (o.keep && last) o.keep.push(B);
      low = y; back += rr(...K.step) * size;
    });
  }
  const wide = () => Math.min(rad * 0.75, rr(...K.wide) * size * (far ? 1.75 : 1)), keepA = [], keepB = [];
  // the wall
  for (let s = R() * 30, s1 = s + len - 3; s < s1;) {
    const master = R() < 0.17, w = Math.min(wide() * (master ? 1.35 : 1), far ? 60 : 27, Math.max(6, s1 - s + 3)), q = at(s + w / 2), low = side(q.x - q.nx * 7, q.z - q.nz * 7) > 0, Y = low ? YB : YA, r = R(), ins = rad * (master ? rr(0.05, 0.1) : rr(0.09, 0.22)); s += w * 0.93 + (R() < K.gap ? rr(1.5, 4) * size : 0);
    if (buried(q.x, q.z, Y)) continue;
    const o = { brow: Y, keep: low ? keepB : keepA };
    if (r < K.proud && !far) pillar(q, w * 0.85, ins, null, Y + rr(1.4, 5.5) * size, { free: true, slant: R() < K.slant + 0.3 });
    else if (r < K.proud + K.low) pillar(q, w, ins * 0.8, null, gc + (Y - gc) * rr(0.5, 0.86), { free: true, slant: R() < K.slant, brokenAt: R() < 0.3 });
    else pillar(q, w, ins, null, Y - 0.2, o);
  }
  // the inner cliff over the lower floor
  if (sh.cut) {
    const E = []; for (let i = 0; i < n; i++) { const a = side(O[i][0], O[i][1]), b = side(O[i + 1][0], O[i + 1][1]); if (a > 0 !== b > 0) { const t = a / (a - b); E.push([lerp(O[i][0], O[i + 1][0], t), lerp(O[i][1], O[i + 1][1], t)]); } }
    if (E.length >= 2) { const [a, b] = E, L2 = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L2, uz = (b[1] - a[1]) / L2, sg = side((a[0] + b[0]) / 2 - uz * 4, (a[1] + b[1]) / 2 + ux * 4) > side((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) ? 1 : -1, nx = -uz * sg, nz2 = ux * sg;
      for (let s = rad * 0.12; s < L2 - rad * 0.12 - 3;) { const w = wide() * 1.05, m = s + w / 2, q = { x: a[0] + ux * m, z: a[1] + uz * m, nx, nz: nz2 }, r = R(); s += w * 0.93 + (R() < K.gap * 0.8 ? rr(1, 3) : 0); if (inQ(q.x, q.z) > 0.86 || buried(q.x, q.z, YA)) continue; const ins = rr(-1.5, 4) * size; if (r < K.low) pillar(q, w, ins - 1, YB - 1, YB + (YA - YB) * rr(0.35, 0.75), { free: true, slant: R() < K.slant }); else pillar(q, w, ins, YB - 1, r > 0.9 && !far ? YA + rr(1, 3.5) : YA - 0.2, r > 0.9 && !far ? { free: true } : { brow: YA, keep: keepA }); } }
  }
  // the core behind them, in courses too: it is the back wall of every cleft
  const core = (low, Y, keep) => {
    const P = O.filter(q => low || side(q[0], q[1]) < 0), W = p.rx * 1.4 + p.ry; if (P.length < 8) return;
    const A = Array.from({ length: 13 }, (_, j) => [J0 + j * TAU / 13 + rr(-0.12, 0.12), rad * rr(0.21, 0.28)]), Ys = far ? [Y] : [...beds.map(b => gc + b).filter(y => y < Y - 7), Y]; let y0 = gc - 3, back = 0;
    Ys.forEach((y, i) => {
      const last = i === Ys.length - 1, B = new Block(cx - W, y0 - (i ? 0.5 : 0), cz - W, cx + W, y, cz + W);
      for (const [a0, d] of A) { const a = a0 + rr(-0.05, 0.05), dx = Math.cos(a), dz = Math.sin(a), l = Math.hypot(1, 0.08); let m = -1e9; for (const q of P) m = Math.max(m, q[0] * dx + q[1] * dz); B.cut(dx / l, 0.08 / l, dz / l, (m - d - back - rr(0, 0.9) + 0.08 * gc) / l); }
      if (sh.cut && !low) { const c = Math.cos(p.rot), s = Math.sin(p.rot), gx = Math.cos(sh.cut.a) / p.rx, gy = Math.sin(sh.cut.a) / p.ry, nx = gx * c - gy * s, nz2 = gx * s + gy * c, l = Math.hypot(nx, nz2), m = (nx * cx + nz2 * cz + sh.cut.d) / l - 6 * size; B.cut(nx / l, 0, nz2 / l, m); }
      if (!far) trim(B);
      add(B, { y: last && i ? Y - 3 : y0 + 4, tone: rr(0.12, 0.38), brow: Y, bare: land !== 'elf', k: 0.86, joint: i > 0 }); if (last) keep.push(B); y0 = y; back += rr(0.6, 1.8) * size;
    });
  };
  core(false, YA - 0.8, keepA); if (sh.cut) core(true, YB - 0.8, keepB);

  // the turf (snow, crust) on a floor: out to where its blocks end at the brow, with a lip hanging over
  const lipAt = [], floors = []; // (floors: how far the turf of each reaches, by the way out from its middle)
  const covers = (x, z, w) => { const low = side(x, z) > 0, f = floors.find(f => f.lower === low); if (!f) return false; const dx = x - f.ax, dz = z - f.az, n = f.rs.length; return Math.hypot(dx, dz) + w < f.rs[((Math.round(Math.atan2(dz, dx) / TAU * n) % n) + n) % n]; };
  function cap(ax, az, Y, keep, lower) {
    if (!keep.length) return;
    const N = far ? (many ? 16 : 24) : 3 * clamp(Math.round(len / (many ? 11 : 9)), 14, 32), r = new Float32Array(N), hid = new Uint8Array(N), T = K.lip, th = T.th * (far ? 1.4 : 1), ov = [], hg = [], ph = R() * 9, lobe = (i, k) => 0.5 + 0.5 * Math.sin(i * 1.7 + ph + k) * Math.cos(i * 0.71 - ph * k);
    for (let i = 0; i < N; i++) {
      const a = i / N * TAU, dx = Math.cos(a), dz = Math.sin(a); let v = 0; for (const B of keep) v = Math.max(v, B.exit(ax, Y - 1.6, az, dx, dz));
      if (lower) { const s0 = side(ax, az), s1 = side(ax + dx * v, az + dz * v); if (s1 < -0.08) { v *= (s0 + 0.08) / (s0 - s1); hid[i] = 1; } }
      r[i] = v; if (buried(ax + dx * v, az + dz * v, Y)) hid[i] = 1; ov.push(lerp(T.over[0], T.over[1], lobe(i, 1)) + rr(-0.45, 0.45) * (T.rag || 0)); hg.push(lerp(T.hang[0], T.hang[1], lobe(i, 2) * rr(0.75, 1)));
    }
    if (!far) for (let b = 0, m = Math.round(len / 24 * rr(0.8, 1.3)); b < m; b++) { const c = R() * N | 0, h = 1 + R() * 3.4 | 0, d = rr(1.6, 6.4) * size; for (let i = -h; i <= h; i++) { const k = (c + i + N) % N; if (!hid[k]) ov[k] = Math.min(ov[k], -d * (1 - Math.abs(i) / (h + 1))); } } // (bites out of it: bare rock at the brow)
    { const step = 2.2 * len / N / (sh.cut ? 1.6 : 1); for (let t = 0; t < 2; t++) for (let j = 0; j < 2 * N; j++) for (const [i, k] of [[j % N, (j + 1) % N], [(2 * N - j) % N, (2 * N - j - 1) % N]]) if (r[k] > r[i] + step) r[k] = r[i] + step; } // (no wing of it juts out over a gap between the blocks)
    const rs = new Float32Array(N); for (let i = 0; i < N; i++) { let v = 0; for (let o = -3; o <= 3; o++) v += r[(i + o + N) % N]; rs[i] = Math.min(r[i], v / 7); } if (!far) for (let i = 0; i < N; i++) r[i] = Math.min(r[i], rs[i] + 2.2); // (nor a spike of it out along one block's sharp corner)
    floors.push({ ax, az, rs, lower }); const thin = { human: 0.27, elf: 0.19, dwarf: 0, orc: 0.34 }[land]; // (how thin the turf is: from half on its earth shows)
    const worn = (x, z) => thin && clamp(thin + 0.55 * sstep((nz(x * 0.034 + 5, z * 0.034) + 0.02) / 0.3), 0, 0.72);
    const under = mixA(L.soil, L.cover, 0.12), snow = land === 'dwarf', lies2 = { land: li, rnd: R(), ground, soft: T.soft };
    const turf = (x, z) => {
      const v = nz(x * 0.05 + 3, z * 0.05), w = nz(x * 0.14 + 11, z * 0.14); let c = mixA(L.cover, L.cover2, clamp(0.4 + v * 0.9 + w * 0.35, 0, 1)); c = mixA(c, soil(x - ox, z - oz), 0.3);
      if (land === 'human') c = mixA(c, HUE.bare, sstep((w - 0.2) / 0.24) * 0.55); if (land === 'elf') c = mixA(c, HUE.fernD, sstep((w - 0.05) / 0.3) * 0.5); if (land === 'orc') c = mixA(c, L.rock[1], sstep((v + 0.15) / 0.3) * 0.7); if (land === 'dwarf') c = mixA(c, HUE.blue, sstep((v - 0.1) / 0.4) * 0.35);
      const k = 1.1; return [c[0] * k, c[1] * k, c[2] * k];
    };
    const flat = (i, f, dy) => { const a = i / N * TAU, q = rs[i] * f, x = ax + Math.cos(a) * q, z = az + Math.sin(a) * q; return [x, gc + lid(p, sh, x - ox, z - oz, lower) + th - dy, z, turf(x, z), worn(x, z)]; };
    const st = far ? 2 : 3, F = far ? [0, 0.93] : [0, 0.36, 0.66, 0.9]; rock.sheet(Math.ceil(N / st), F.length, (i, j) => flat(i * st % N, F[j], j === F.length - 1 ? 0.12 : 0), true, lies2);
    const E = far ? [[-1, 0.7], [0, 0.3], [-0.6, -2.2]] : snow ? [[-1.8, 1], [-0.25, 0.85], [0, 0.2], [-0.35, 0], [-1.6, 0]] : [[-1.2, 1], [-0.1, 0.72], [-0.35, 0], [-1.6, 0]], hem = E.length - 2; // the lip: [px in from its edge, height (in turfs)]
    const fray = !far && !snow; (far ? rock : bits).sheet(N, E.length + 1, (i, j) => {
      const a = i / N * TAU, dx = Math.cos(a), dz = Math.sin(a), k = j - 1, bit = clamp(-ov[i] / 5, 0, 1); if (k < 0) { const q = flat(i, 0.84, 0); if (fray) q[5] = 9; return q; }
      let q = r[i] + ov[i] + E[k][0], y = Y + th * E[k][1], c = turf(ax + dx * r[i], az + dz * r[i]);
      if (far) c = k < 1 ? c : mixA(c, snow ? HUE.blue : under, k * 0.35);
      else if (k === hem + 1) { q = r[i] + Math.min(ov[i], 0) - 1.6; y = Y - Math.min(0.9, hg[i] * 0.6); c = under; } else if (k === hem) { y = Y - hg[i]; c = mixA(c, snow ? HUE.blue : under, snow ? 0.55 : 0.6); } else if (k === 2) c = mixA(c, HUE.white, 0.3); else c = mixA(c, snow ? HUE.white : L.cover2, k ? 0.5 : 0.3);
      if (fray && k >= hem) y -= 1.1;
      return [ax + dx * q, y, az + dz * q, c, thin && clamp(thin + [0.14, 0.3, 0.24, 0.2][Math.min(k, 3)] * (0.5 + lobe(i, 4)) + 0.36 * bit, 0, 0.78), fray ? (land === 'orc' ? [3.6, 1.6, 0, 0] : [6.5, 4.4, 0, 0])[Math.min(k, 3)] : 99];
    }, true, { ...lies2, skip: (i, j) => j >= 1 && hid[i] && hid[(i + 1) % N] });
    for (let i = 0; i < N; i++) if (!hid[i]) { const a = i / N * TAU; lipAt.push({ ax, az, dx: Math.cos(a), dz: Math.sin(a), r: r[i], ov: ov[i], hg: hg[i], Y, th, keep, lower }); }
  }
  const mid = f => { let x = 0, z = 0, m = 0; for (const q of O) if (f(q)) { x += q[0]; z += q[1]; m++; } return m ? [x / m, z / m] : [cx, cz]; };
  { const [x, z] = sh.cut ? mid(q => side(q[0], q[1]) < 0) : [cx, cz]; cap(lerp(x, cx, 0.35), lerp(z, cz, 0.35), YA, keepA, false); }
  if (sh.cut) { const [x, z] = mid(q => side(q[0], q[1]) > 0), s0 = side(cx, cz), s1 = side(x, z), k = clamp((s1 * 0.45 - s0) / (s1 - s0), 0, 1); cap(lerp(cx, x, k), lerp(cz, z, k), YB, keepB, true); } // (a point well out on the lower floor)

  // lower buttresses in front of the wall
  if (!far) for (let s = R() * 20, s1 = s + len - 5; s < s1;) {
    const w = Math.min(rad * 0.6, rr(...K.wide) * size * rr(0.7, 1.15)), q = at(s + w / 2); s += w * 0.95 + (R() < 0.6 ? rr(3, 22) * size : 0);
    const low = side(q.x - q.nx * 7, q.z - q.nz * 7) > 0, Y = low ? YB : YA; if (buried(q.x, q.z, Y - 6)) continue;
    pillar(q, w, rr(0.6, 3.2) * size, null, gc + (Y - gc) * Math.pow(R(), 1.35) * 0.66 + 3, { free: true, slant: R() < K.slant, deep: rad * 0.24 + 4 });
  }

  // the foot: a skirt of sand and rubble running out into the ground, thicker where more has come down. How much sand lies at a point goes with it (its cover): the
  // shader lets it thin out into the grass in rags of its own (stone.js: cut), whatever the mesh's corners do
  const M = far ? (many ? 12 : 16) : clamp(Math.round(len / (many ? 6 : 5)), 26, 54), Q = far ? [0.8, 1.02, 1.2] : [0.82, 0.95, 1.05, 1.15, 1.28], U = far ? [6, 1.2, -3] : [4.4, 2.3, 1.25, 0.85, 0.6], NQ = Q.length, pile = Array.from({ length: 5 }, () => [R() * TAU, rr(0.5, 1.3)]);
  const at2 = (a, q) => { const c = Math.cos(p.rot), s = Math.sin(p.rot), k = wob(p, a) * q, lx = Math.cos(a) * k * p.rx, ly = Math.sin(a) * k * p.ry; return [cx + lx * c - ly * s, cz + lx * s + ly * c]; }, heap = a => { let v = 0.62; for (const [b, k] of pile) { const d = Math.atan2(Math.sin(a - b), Math.cos(a - b)); v += k * Math.exp(-d * d * 9); } return Math.min(1.7, v); };
  const skirt0 = bits.n, lost = new Uint8Array(M); for (let i = 0; i < M; i++) { const [x, z] = at2(i / M * TAU, 0.97); if (e.sibs.some(o => blobQ(o.p, x - ox, z - oz) < 0.86)) lost[i] = 1; }
  bits.sheet(M, NQ, (i, j) => {
    const a = i / M * TAU, h = heap(a), q = Q[j] + (j > 1 ? nz(Math.cos(a) * 3 + p.n1, Math.sin(a) * 3) * 0.05 + (h - 1) * 0.03 * (j - 1) : 0), [x, z] = at2(a, q), v = nz(x * 0.09, z * 0.09);
    return [x, ground(x, z) + U[j] * (U[j] > 0 && j < 3 ? h * size : 1) + (j === 1 ? v * 0.9 : 0), z, soil(x - ox, z - oz), (far ? [1.2, 0.6, 0.05] : [1.2, 1, 0.74, 0.44, 0.1])[j] + (j && j < NQ - 1 ? (h - 1) * 0.16 : 0)];
  }, true, { land: li, rnd: R(), ground, skip: i => lost[i] && lost[(i + 1) % M] });
  for (let j = NQ - 2; j < NQ; j++) for (let i = 0; i < M; i++) { const k = (skirt0 + j * M + i) * 3, x = bits.pos[k], z = bits.pos[k + 2], gx = (ground(x + 3, z) - ground(x - 3, z)) / 6, gz = (ground(x, z + 3) - ground(x, z - 3)) / 6, l = Math.hypot(gx, 1, gz); bits.nor[k] = -gx / l; bits.nor[k + 1] = 1 / l; bits.nor[k + 2] = -gz / l; } // (its rim lies in the ground's own light)
  const stone = (H, B, x, z, s, sink, o = {}) => { const y = ground(x, z) + (o.up || 0); B.scale(s).turn(turnBy(R() * TAU, rr(0, o.tilt == null ? 0.5 : o.tilt), R() * TAU)).move(x, y + s * (0.3 - sink), z); const q = { land: li, rnd: R(), col: paint(gc + R() * sh.H, R(), rr(0.9, 1.08)), cover: o.bare ? null : lies(R() * 0.7), ground, brow: null, thin: clamp(8 / s, 1, 5) }; if (H) H.block(B, q); else { inside(B); trim(B); blocks.push(B); later.push(q); } };
  if (!far) {
    // blocks that have come down: big ones against the wall, before them smaller and smaller stones, out to pebbles in the grass
    for (let i = 0, m = Math.round(len / (land === 'orc' || land === 'dwarf' ? 15 : 18)); i < m; i++) {
      const f0 = pile[i % 5]; let s = R() < 0.55 ? O[(Math.round(f0[0] / TAU * n) + n) % n][2] + rr(-13, 13) * size : R() * len; for (let v = 0; v < 2 && at(s).nz < -0.2; v++) s = R() * len; const q = at(s), k = rr(2.4, 6.5) * size, // (more than half of it in the few places where the wall comes down, most on the side the camera sees)
         d = k * 0.75 + rr(0, 2.5), x = q.x - q.nx * d, z = q.z - q.nz * d; if (e.sibs.some(o => blobQ(o.p, x - ox, z - oz) < 0.95)) continue;
      stone(null, chunk(R, 6, 1.25), x, z, k * 1.5, 0.12, { up: 0.6, tilt: 0.6 });
      for (let j = 0, u = (7 + R() * 7) * (many ? rich * 0.6 : rich) | 0; j < u; j++) { const f = Math.pow(R(), 0.8), a = at(s + (R() + R() - 1) * k * (2.2 + 2.6 * f)), o = -2.6 + f * 10.5, v = (3.1 * (1 - f) * (1 - f) + 0.5) * rr(0.65, 1.25), B = v > 2.2 ? chunk(R, 3) : pebble(R, v > 1.1 ? 4 : 3); B.F[0].tag = HIDE; stone(bits, B, a.x + a.nx * o, a.z + a.nz * o, v * 1.5, 0.22, { up: clamp(1.6 - o * 0.35, 0.3, 2), bare: land !== 'dwarf' }); }
    }
    grow(li);
  }
  hideBuried(blocks, ground); blocks.forEach((B, i) => rock.block(B, later[i]));
  shadeHeaps(bits === rock ? [[rock, h0]] : [[rock, h0], [bits, t0]], blocks, ground, far ? 3.2 : 1.5, far ? 2 : 1);
  for (let j = 0; j < NQ; j++) for (let i = 0; i < M; i++) { const k = (skirt0 + j * M + i) * 4 + 2, v = bits.aux[k] / 255; bits.aux[k] = 255 * lerp(1, v, far ? 0.6 - 0.3 * j : [1, 0.75, 0.25, 0, 0][j]); } // (the skirt runs out into the open ground's own light)

  // what grows on it and hangs from it
  function grow(li) {
    const W = landW(li, 0.5), face = (l, y, r0) => { let v = 0; for (const B of blocks) v = Math.max(v, B.exit(l.ax, y, l.az, l.dx, l.dz)); return Math.min(v, r0 + 5); };
    const blade = land === 'human' ? [HUE.grassD, L.cover2] : land === 'elf' ? [HUE.fernD, HUE.fern] : land === 'orc' ? [HUE.dryD, HUE.dry] : [HUE.blue, HUE.white];
    for (const l of lipAt) {
      const u = R(), q = l.r + Math.min(l.ov, 0.4) - 0.3, x = l.ax + l.dx * q, z = l.az + l.dz * q;
      if (land === 'dwarf') { // icicles under the lip
        if (u < 0.62) { const k = l.r + l.ov - 0.5, h = 1.2 + 5.5 * R() * R(), w = 0.28 + h * 0.07, ix = l.ax + l.dx * k, iz = l.az + l.dz * k, y = l.Y - l.hg * 0.6; const c = [0, 1, 2].map(i => [ix + Math.cos(i * 2.094) * w, iz + Math.sin(i * 2.094) * w]); for (let i = 0; i < 3; i++) { const a = c[i], b = c[(i + 1) % 3], m = [(a[0] + b[0]) / 2 - ix, (a[1] + b[1]) / 2 - iz], v = Math.hypot(...m), N = [m[0] / v, 0.1, m[1] / v], f = (P, y, t) => bits.vert(P[0], y, P[1], ...N, ...N, W, 64, 64, 64, 64, t, 1, 60, 99, 0); bits.tri(f(b, y, HUE.white), f(a, y, HUE.white), f([ix, iz], y - h, HUE.ice)); } }
        continue;
      }
      if (land !== 'orc' || u > 0.7) for (let j = 0; j < 2 * rich; j++) { // blades hanging over the edge
        const tx = -l.dz, tz = l.dx, o = rr(-1.4, 1.4), k = l.r + l.ov - 0.25, w = rr(0.3, 0.6), d = rr(0.5, land === 'elf' ? 1.7 : 1.4), e = rr(0.2, 0.9), x0 = l.ax + l.dx * k + tx * o, z0 = l.az + l.dz * k + tz * o, y = l.Y + l.th * 0.65, N = [l.dx * 0.66, 0.75, l.dz * 0.66], c = mixA(blade[0], blade[1], rr(0.35, 1)), f = (s, h, q, t) => bits.vert(x0 + tx * s + l.dx * q, y + h, z0 + tz * s + l.dz * q, ...N, ...N, W, 64, 64, 64, 64, t, 1, 60, 99, 0);
        bits.tri(f(-w, 0, 0, c), f(w, 0, 0, c), f(rr(-0.4, 0.4), -d, e, blade[0]));
      }
      if (land !== 'orc' && R() < 0.1 * rich && !far) { // sods that have broken off and hang over the edge
        const az = Math.atan2(l.dz, l.dx), k = rr(1.7, 3.4), B = chunk(R, 4, 0.8);
        const r = l.r + Math.max(l.ov, -0.6) + 0.08 * k; B.scale(k).turn(turnBy(-az + rr(-0.4, 0.4), rr(0.5, 1.15), az)).move(l.ax + l.dx * r, l.Y - rr(0.1, 0.5) * k, l.az + l.dz * r); const c = mixA(L.cover, L.cover2, R() * 0.5).map(v => v * 0.8), wear = rr(0.2, 0.62);
        bits.block(B, { land: li, rnd: R(), col: (_x, _y, _z, f) => f.n[1] > 0 ? c : L.soil, cover: f => f.n[1] > 0.1 ? wear : 0.8, ground, brow: null, soft: 1 });
      }
      if (u < (land === 'orc' ? 0.14 : 0.42) * rich) bits.tuft(R, x, l.Y + l.th * 0.7, z, rr(1.4, 3) * (land === 'elf' ? 1.15 : 1), land === 'elf' ? 6 : 5, blade[0], land === 'human' && R() < 0.3 ? HUE.heather : blade[1], W, land === 'elf' ? 0.9 : 0.5, land === 'elf' ? 1 : 0.55);
      if (land === 'elf' ? u > 0.72 : land === 'human' ? u > 0.965 : false) { // vines (roots) down the rock, over its ledges
        const root = land === 'human', L2 = root ? rr(2.5, 6) : rr(5, Math.min(24, (l.Y - gc) * 0.6)), m = Math.max(2, Math.round(L2 / 2.6)), tx = -l.dz, tz = l.dx, w0 = root ? 0.2 : 0.5; let o = 0, pr = null, r0 = l.r + Math.max(0.3, l.ov);
        for (let i = 0; i <= m; i++) {
          const y = l.Y - l.hg * 0.4 - L2 * i / m, v = Math.max(face(l, y, l.r), i ? 0 : r0) + 0.35, w = w0 * (1 - 0.6 * i / m); o += rr(-0.5, 0.5) * (root ? 2 : 1); const X = l.ax + l.dx * v + tx * o, Z = l.az + l.dz * v + tz * o, N = [l.dx * 0.9, 0.42, l.dz * 0.9], c = root ? HUE.root : mixA(HUE.vine, HUE.vineL, R()), f = s => bits.vert(X + tx * w * s, y, Z + tz * w * s, ...N, ...N, W, 64, 64, 64, 64, c, 1, 60, 99, 0), a = f(-1), b = f(1);
          if (pr) { bits.tri(pr[1], pr[0], a); bits.tri(pr[1], a, b); } pr = [a, b];
          if (!root) for (const s of [-1, 1]) { const k = rr(0.8, 1.7), t = mixA(HUE.vine, HUE.vineL, R()); const g = (u, h, d) => bits.vert(X + tx * u + l.dx * d, y + h, Z + tz * u + l.dz * d, ...N, ...N, W, 64, 64, 64, 64, t, 1, 60, 99, 0), A = g(0, 0.5, 0), B = g(s * k, -0.2, 0.35), C = g(s * k * 0.5, -k, 0.2); if (s > 0) bits.tri(A, C, B); else bits.tri(A, B, C); }
        }
      }
    }
    if (land !== 'dwarf') for (const [x, y, z] of ledges) if (R() < { human: 0.42, elf: 0.6, orc: 0.14 }[land] * rich) bits.tuft(R, x, y - 0.15, z, rr(0.9, 2.1), land === 'elf' ? 5 : 4, blade[0], land === 'human' && R() < 0.3 ? HUE.heather : blade[1], W, land === 'elf' ? 0.9 : 0.55, 0.9);
    const area = p.rx * p.ry * 3.14;
    // where the turf is thin the bed breaks through in flat slabs, all leaning its way
    if (land !== 'dwarf') for (let i = 0, m = 2 + Math.round(area / 900); i < m; i++) { const [x, z] = at2(R() * TAU, 0.25 + 0.45 * R()), w = rr(4.5, 9) * size; if (Math.abs(side(x, z)) < 0.25 || buried(x, z, gc + sh.low) || !covers(x, z, w * 0.55)) continue; const y = gc + lid(p, sh, x - ox, z - oz) + K.lip.th, B = chunk(R, 6, 0.5).scale(w * 1.5).turn(turnBy(J0 + rr(-0.3, 0.3), rr(0.06, 0.2), J0 + 1)).move(x, y - w * 0.16, z); add(B, { y, tone: rr(0.5, 1) }); }
    for (let i = 0, m = area / 130 * Math.min(rich, 1); i < m; i++) { const [x, z] = at2(R() * TAU, Math.sqrt(R()) * 0.84); if (Math.abs(side(x, z)) < 0.12 || buried(x, z, gc + sh.low) || !covers(x, z, 0.8)) continue; const v = 0.4 + 1.3 * R() * R() * R(), B = pebble(R, v > 0.8 ? 4 : 3); stone(bits, B, x, z, v * 1.5, 0.24, { up: gc + lid(p, sh, x - ox, z - oz) + K.lip.th - ground(x, z), bare: land !== 'dwarf' }); } // (small stones in the turf)
    // on the floors: a few outcrops, heather, ferns, dry grass; at the foot: grass between the stones
    for (let i = 0, m = Math.round(area / 260); i < m; i++) { const [x, z] = at2(R() * TAU, Math.sqrt(R()) * 0.72); if (buried(x, z, gc + sh.low)) continue; const y = gc + lid(p, sh, x - ox, z - oz) + K.lip.th * 0.7; if (Math.abs(side(x, z)) < 0.2 || !covers(x, z, 3)) continue; if (R() < 0.3) { const s = rr(1.2, 3.8), B = chunk(R, 5).scale(s * 1.5).turn(turnBy(R() * TAU, rr(0, 0.4), R() * TAU)).move(x, y + s * 0.1, z); add(B, { y, tone: rr(0.4, 1) }); } else for (let j = 0; j < 3 * rich; j++) bits.tuft(R, x + rr(-3, 3), y - 0.2, z + rr(-3, 3), rr(1.3, 2.6), 5, blade[0], land === 'human' && R() < 0.55 ? HUE.heather : blade[1], W, 0.7, 0.8); }
    for (let i = 0, m = Math.round(len * rich / (land === 'orc' || land === 'dwarf' ? 11 : 5)); i < m; i++) { const a = R() * TAU, [x, z] = at2(a, rr(0.97, 1.1)); if (e.sibs.some(o => blobQ(o.p, x - ox, z - oz) < 1)) continue; bits.tuft(R, x, ground(x, z) + clamp((1.03 - inQ(x, z)) * 12, 0, 1.4), z, rr(1.2, 2.7), land === 'elf' ? 6 : 5, blade[0], land === 'human' && R() < 0.2 ? HUE.heather : blade[1], W, land === 'elf' ? 0.9 : 0.6, land === 'elf' ? 1 : 0.6); }
    if (land === 'orc') for (let i = 0, m = Math.max(3, Math.round(len / 44)); i < m; i++) { // slabs split off the wall and leaning on it, a big one and smaller ones about it
      let s0 = R() * len; for (let k = 0; k < 4 && at(s0).nz < 0.1; k++) s0 = R() * len; // (mostly on the side the camera sees)
      const tall = Math.min(sh.H * 0.42, rr(10, 21) * size); let o = 0;
      for (let j = 0, u = 2 + (R() * 2.6 | 0); j < u; j++) {
        const h = tall * (j ? rr(0.3, 0.75) : 1), w = h * rr(0.45, 0.85) + 1.5, th = rr(1.5, 2.9) * size, q = at(s0 + o), way = Math.atan2(q.nz, q.nx), d = rr(0.6, 2.4); o = (o > 0 ? -1 : 1) * (Math.abs(o) * 0.6 + w * rr(0.6, 1));
        const x = q.x - q.nx * d, z = q.z - q.nz * d; if (e.sibs.some(o => blobQ(o.p, x - ox, z - oz) < 0.95)) continue;
        const B = new Block(-th / 2, -2.5, -w / 2, th / 2, h, w / 2); B.chip(1.57, rr(0.35, 1.15), rr(0.08, 0.42) * w); B.chip(-1.57, rr(0.35, 1.15), rr(0.08, 0.5) * w); B.chip(rr(-0.5, 0.5), rr(0.3, 0.9), th * rr(0.2, 0.5)); if (R() < 0.6) B.chip(R() < 0.5 ? 1.57 : -1.57, rr(-0.1, 0.25), rr(0.05, 0.2) * w); for (const f of B.F) if (f.tag === TOP) f.tag = 0;
        B.turn(turnBy(-(way + rr(-0.4, 0.4)), rr(0.16, 0.42), way + Math.PI + rr(-0.3, 0.3))).move(x, ground(x, z), z); inside(B); trim(B); add(B, { y: gc + R() * sh.H, thin: clamp(9 / Math.min(w, h), 1, 2.5) });
      }
    }
  }
}

export function createMountains(grp, ctx) { // ctx: { noise, detail (textures), X, Z }
  let mat = null, leafy = null, meshes = [];
  function material() {
    if (mat) return mat;
    mat = new LitMaterial({ roughness: 0.97, metalness: 0 });
    return dressStone(mat, { ...heapNodes(), noise: ctx.noise, detail: ctx.detail });
  }
  const both = () => { if (!leafy) { leafy = dressStone(new (material().constructor)({ metalness: 0 }), { ...heapNodes(), noise: ctx.noise, detail: ctx.detail, cut: true }); leafy.side = THREE.DoubleSide; } return leafy; }; // (for what has blades and leaves in it: the same kind of material, seen from both sides)
  function clear() { for (const m of meshes) { grp.remove(m); m.geometry.dispose(); } meshes = []; }
  // list: [{ p, sh, hG, seed, land (name), far, sibs, root }]; binned across the map so what is off screen is not drawn. soil(x, y): the ground's colour
  function build(list, nz, soil) {
    clear(); const bins = new Map(), rich = clamp(2.2 - list.filter(e => !e.far).length * 0.07, 0.55, 1.4);
    for (const e of list) { const k = e.far ? Math.floor(e.p.x / 900) + 'f' : Math.floor(e.p.x / 460); let b = bins.get(k); if (!b) { b = { rock: new Heap(e.far ? 14000 : 30000) }; b.bits = e.far ? b.rock : new Heap(20000); bins.set(k, b); } stack(b.rock, b.bits, LANDS.includes(e.land) ? e : { ...e, land: 'human' }, nz, soil, ctx.X(0), ctx.Z(0), rich); }
    for (const b of bins.values()) for (const h of new Set([b.rock, b.bits])) { if (!h.t) continue; const casts = h === b.rock; const m = new THREE.Mesh(h.geometry(), casts ? material() : both()); m.castShadow = casts; m.receiveShadow = true; grp.add(m); meshes.push(m); }
  }
  return { build, clear, tris: () => meshes.reduce((n, m) => n + m.geometry.index.count / 3, 0) };
}
