// Lanefront "next" renderer: the parts a body moves by itself.
//
// A clip moves a soldier by some 65 bones and a horse by 68, and every copy of a model in the same frame of the same clip looks alike.
// What one copy does on top of its clip (feet on the ground it really stands on, a head that turns, a tail: steps.js; a body that
// falls) takes far fewer pieces: a pelvis, a chest, a head, arms and legs. This table says for every skeleton in the packs which
// part each bone belongs to, which part hangs on which, and about which joint it turns. pose.js holds the parts' matrices.
//
// PARTS[kind] = { n, up, at, off, of, legs }
//   n      how many parts
//   up     the part each part hangs on (-1: none)
//   at     the bone whose joint each part turns about, off: moved by so much from it (metres; most are null)
//   of     bone number -> part (128 numbers: a pack's bones never reach 128)
//   tail   how many of a beast's three tail parts are there
//   from   the bone whose joint a part turns about, where that is not its own (at then only says how the part is turned)
//   air    it flies: it has no steps of its own, only its clips (and its fall)
//   legs   its legs: { hip, knee, foot: part numbers (knee -1: a root without one), ball: the bone of the toes' joint or -1 }
// Kinds: man (every soldier, rider and giant on the soldiers' skeleton), dwarf (their own body), golem, and each beast by its name.
// Two-legged kinds share one list of parts (MAN), so whoever moves a man moves a dwarf and a golem too; beasts another (body, neck,
// head, three of tail, then three for every leg). More kinds, or more bones for a part (a wing), go in with addParts().
// No three.js in here (tools/steps-check.js runs it in Node).
import { LEGS } from './gait.js';

export const MAN = { pelvis: 0, chest: 1, head: 2, thighL: 3, shinL: 4, footL: 5, thighR: 6, shinR: 7, footR: 8, armL: 9, foreL: 10, handL: 11, armR: 12, foreR: 13, handR: 14, belly: 15, heldR: 16, heldL: 17 };
export const BEAST = { body: 0, neck: 1, head: 2, tail: 3, leg: 6 }; // (tail: 3 4 5; leg i: 6 + 3 i upper, + 1 lower, + 2 foot)
export const MAXPARTS = 24;
const MAN_UP = [-1, 15, 1, 0, 3, 4, 0, 6, 7, 1, 9, 10, 1, 12, 13, 0, 14, 11];
export const PARTS = {};

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
// kind: its name; d: { up, at, off, legs, own: { part: [bones] }, rest: the part of every bone not named }
export function addParts(kind, d) {
  const n = d.up.length, of = new Uint8Array(128).fill(d.rest || 0);
  for (const [p, l] of Object.entries(d.own)) for (const b of l) of[b] = +p;
  return (PARTS[kind] = { kind, n, up: d.up, at: d.at, off: d.off || new Array(n).fill(null), of, legs: d.legs || [], two: !!d.two });
}
const two = (kind, own, at, balls, rest = 0) => addParts(kind, { up: MAN_UP, at, own, rest, two: true, legs: [{ hip: 3, knee: 4, foot: 5, ball: balls[0] }, { hip: 6, knee: 7, foot: 8, ball: balls[1] }] });
// (65 and up: a gun that swings on a bone of its own, the ramrod: in his hands)
two('man', { 0: [0, 1], 15: [2, 3], 1: [4, 7, 31], 2: [5, 6], 9: [8], 10: [9], 11: range(10, 30), 12: [32], 13: [33], 14: range(34, 54), 3: [55], 4: [56], 5: [57, 58, 59], 6: [60], 7: [61], 8: [62, 63, 64], 16: range(65, 127) },
  [1, 4, 5, 55, 56, 57, 60, 61, 62, 8, 9, 10, 32, 33, 34, 2, 34, 10], [58, 63]);
two('dwarf', { 0: [0, 1], 15: [10, 11], 1: [12, 13, 17], 2: [21, 22, 23, 24], 9: [14], 10: [15], 11: [16], 12: [18], 13: [19], 14: [20], 3: [2], 4: [3], 5: [4, 5], 6: [6], 7: [7], 8: [8, 9], 16: range(25, 127) },
  [1, 12, 21, 2, 3, 4, 6, 7, 8, 14, 15, 16, 18, 19, 20, 10, 20, 16], [5, 9]);
two('golem', { 0: [0], 15: [1], 1: [2, 3, 4, 7], 2: [10], 9: [5], 10: [6], 11: [18], 12: [8], 13: [9], 14: [19], 3: [11], 4: [12], 5: [15], 6: [13], 7: [14], 8: [16, 17] },
  [0, 2, 10, 11, 12, 15, 13, 14, 17, 5, 6, 18, 8, 9, 19, 1, 19, 18], [-1, -1]);

// a beast: neck, head, tail: the bones of each (the first is its joint); all else but the legs is its body. o.neckAt, o.headAt: the
// bone whose joint it turns about when that is not the first, with [x, y, z] metres from it. A leg of four joints keeps its first
// two bones together (shoulder and forearm, hip and thigh), one of two (a treant's root) has no knee
export function beast(kind, neck, head, tail, o = {}) {
  const own = { 1: neck, 2: head }, legs = [], up = [-1, 0, 1, 0, 3, 4], at = [o.body || 0, neck[0] ?? head[0], head[0], tail[0]?.[0] ?? 0, tail[1]?.[0] ?? 0, tail[2]?.[0] ?? 0], off = [null, o.neckOff || null, o.headOff || null, null, null, null];
  tail.forEach((l, i) => { own[3 + i] = l; });
  LEGS[kind].forEach((q, i) => {
    const p = 6 + i * 3, j = q.j, k = j.length;
    own[p] = k === 4 ? [j[0], j[1]] : [j[0]]; own[p + 1] = k === 2 ? [] : [j[k - 2]]; own[p + 2] = [j[k - 1], ...(q.foll || [])];
    up.push(0, p, k === 2 ? p : p + 1); at.push(j[0], k === 2 ? j[1] : j[k - 2], j[k - 1]); off.push(null, null, null);
    legs.push({ hip: p, knee: k === 2 ? -1 : p + 1, foot: p + 2, ball: -1 });
  });
  return Object.assign(addParts(kind, { up, at, off, own, legs, rest: 0 }), { tail: tail.length }); // (tail: how many pieces it has)
}
beast('horse', [4, 5, 6, 7, 8, 33, 34], [9, 10, 11, ...range(12, 32)], [[63], [64, 65], [66, 67]], { body: 1 });
beast('boar', [], [17, 18, 19], [[7], [8]], { body: 9 });
beast('wolf', [9, 10, 11], range(12, 28), [[2], [3], [4]], { body: 6 });
for (const k of ['elk', 'ram']) beast(k, [18, 19, 20], range(21, 29), [[35], [36]], { body: 11 });
beast('treant', [1], range(2, 34), [], { body: 0 }); // (no neck: the trunk bends, and the crown with its arms turns)
// the elephants are all from one donor whose unused bones each bake dropped: the neck's number, the head's (18 and the trunk's), its ears'.
// Their skeletons stand a third taller than the bodies they carry (the head's joint lies over the back): it turns about the neck
for (const [k, neck, ears, h] of [['behemoth', 26, [23, 24, 25], 3.08], ['mammoth3', 27, [23, 24, 25, 26, 28], 2.38], ['siegemammoth', 27, [23, 24, 25, 26, 28], 3.23], ['steelmammoth', 23, [22, 24], 2.69], ['rampager', 23, [22], 3.62], ['rhino', 22, [21], 2], ['behemoth5', 24, [22, 23, 25], 3.08], ['gorethrone', 23, [22], 3.62]])
  beast(k, [neck, 16, 17], [18, 19, 20, 21, ...ears], [[2], [3], [4]], { body: 13, neckOff: [0, -0.18 * h, -0.05 * h], headOff: [0, -0.36 * h, -0.02 * h] });
// the war birds, all on one eagle whose unused bones each bake dropped: a body, a head, two pieces of tail, two legs of up to three, two
// wings of three (upper arm, forearm, hand, each with its feathers). They never walk (air: steps.js leaves them to their clips), but they
// fall as bodies (ragdoll.js). A wing's hand moves with its great feathers' bone and turns about the wrist, the fourth in the list
function bird(kind, head, tail, legs, wings) {
  const own = { 2: head, 3: tail[0], 4: tail[1] }, up = [-1, 0, 1, 0, 3, 4], at = [0, head[0], head[0], tail[0][0], tail[1][0], tail[1][0]], from = [], L = [], W = [];
  legs.forEach((l, i) => { const p = 6 + i * 3, k = l.length; own[p] = l[0]; own[p + 1] = k > 2 ? l[1] : []; own[p + 2] = l[k - 1]; up.push(0, p, k > 2 ? p + 1 : p); at.push(l[0][0], l[1][0], l[k - 1][0]); L.push({ hip: p, knee: k > 2 ? p + 1 : -1, foot: p + 2, ball: -1 }); });
  wings.forEach((l) => { const p = up.length; own[p] = l[0]; own[p + 1] = l[1]; own[p + 2] = l[2]; up.push(0, p, p + 1); at.push(l[0][0], l[1][0], l[2][0]); from[p + 2] = l[3]; W.push({ arm: p, fore: p + 1, hand: p + 2 }); });
  return Object.assign(addParts(kind, { up, at, own, legs: L, rest: 0 }), { from, wings: W, air: true, tail: 0 });
}
bird('vulture', [33, 34], [[31], [32]], [[[2, 3], [4], range(5, 15)], [[16, 17], [18], range(19, 30)]], [[[35, 45, 46], [36, 39, 40, 43, 44], [42, 37, 38, 41], 41], [[47, 48, 49], [50, 52, 53, 54, 55], [57, 51, 56], 56]]);
for (const k of ['vulture3', 'owl']) bird(k, [10, 11], [[8], [9]], [[[2, 3], [4]], [[5, 6], [7]]], [[[12, 19, 20], [13, 15, 16, 18], [17, 14], 18], [[21, 22, 23], [24, 26, 27, 28], [29, 25], 28]]);
bird('carrion', [20, 21], [[18], [19]], [[[2, 3], [4], range(5, 16)]], [[[22, 30, 31], [23, 25, 26, 28, 29], [27, 24], 28], [[32, 33, 34], [35, 37, 38, 39, 40], [41, 36], 39]]);
bird('roc', [22, 23, 24], [[20], [21]], [[[2, 3], [4], range(5, 10)], [[11, 12], [13], range(14, 19)]], [[[25, 33, 34], [26, 28, 29, 31, 32], [30, 27], 31], [[35, 36, 37], [38, 40, 41, 42, 43], [44, 39], 42]]);
bird('bloodroc', [4, 5], [[2], [3]], [], [[[6, 12, 13], [7, 10, 11], [9, 8], 8], [[14, 15, 16], [17, 20, 21, 22], [19, 18, 23], 18]]);

// which skeleton a model stands on, from the clips it plays (d.style in the packs): null for one with no table
export function kindOf(style) {
  const id = (style && style.idle) || '', m = /^(\w+)\./.exec(id), k = m ? m[1] : /^D_/.test(id) ? 'dwarf' : 'man';
  return PARTS[k] ? k : null;
}
// a pack's bone numbers (four a vertex, one byte each) with the part each belongs to in the high byte: what the material reads. A
// number of 128 and more is a bone with something held in that hand (a weapon that a dying man drops): part 16 or 17
export function packBones(b8, kind) {
  const P = PARTS[kind], out = new Uint16Array(b8.length);
  for (let i = 0; i < b8.length; i++) { const b = b8[i] & 127, p = P ? P.of[b] : 0; out[i] = b | (b8[i] > 127 && P && P.two ? (p === MAN.handL || p === MAN.foreL ? MAN.heldL : MAN.heldR) : p) << 8; }
  return out;
}

// A sole is one stiff piece: what lies under the ankle and hangs on a foot for the most part gives the shin's share of its weights to the foot, the more the
// nearer it is to the ground (as baked the wide feet of the giants hung on the shin with a third, and bent and sank with every step). A mesh as it is
// loaded: positions, bones as packBones() gives them, weights (changed here), misc (which rest pose); pk: its pack (the rows of its rest poses)
export function stiffSoles(pos, bi, bw, misc, pk, kind) {
  const P = PARTS[kind]; if (!P || P.air) return; const legAt = new Int8Array(256).fill(-1), high = new Map(), A = pk.anim, H = HALF || halves(); P.legs.forEach((q, i) => { legAt[q.foot] = i; });
  // the ankle's height in a rest pose: where the point is that its matrix takes to the bone's own middle
  const ankle = (s, i) => {
    const id = s * 8 + i; let y = high.get(id); if (y != null) return y; const o = rowAt(pk, s) + P.at[P.legs[i].foot] * 12, m = (k) => H[A[o + k]], c = [m(5) * m(10) - m(6) * m(9), m(6) * m(8) - m(4) * m(10), m(4) * m(9) - m(5) * m(8)], d = m(0) * c[0] + m(1) * c[1] + m(2) * c[2];
    y = -(c[1] * m(3) + (m(0) * m(10) - m(2) * m(8)) * m(7) + (m(2) * m(4) - m(0) * m(6)) * m(11)) / (d || 1); high.set(id, y); return y;
  };
  for (let i = 0; i < bw.length; i += 4) {
    let leg = -1, w = 0, top = 0, rest = 0; for (let q = 0; q < 4; q++) { const l = bw[i + q] ? legAt[bi[i + q] >> 8] : -1; if (l >= 0 && (leg < 0 || l === leg)) { if (leg < 0 || bw[i + q] > bw[i + top]) top = q; leg = l; w += bw[i + q]; } else rest += bw[i + q]; }
    if (leg < 0 || !rest || w < 128) continue; const y = ankle(misc[i], leg), u = Math.min(1, Math.max(0, (pos[i / 4 * 3 + 1] / y - 0.3) / 0.6)), k = u * u * (3 - 2 * u); if (!(k < 1)) continue;
    for (let q = 0; q < 4; q++) if (bw[i + q] && legAt[bi[i + q] >> 8] !== leg) { const left = Math.round(bw[i + q] * k); bw[i + top] += bw[i + q] - left; bw[i + q] = left; }
  }
}

// ---------------------------------------------------------------- where the joints are, frame by frame
// the packs' matrices are half floats, one row a frame, wrapped into columns of pk.page rows (skins.js)
let HALF = null;
const halves = () => { HALF = new Float32Array(65536); for (let h = 0; h < 65536; h++) { const e = (h >> 10) & 31, f = h & 1023, s = h & 32768 ? -1 : 1; HALF[h] = e === 0 ? s * f * 2 ** -24 : e === 31 ? 0 : s * (1 + f / 1024) * 2 ** (e - 15); } return HALF; };
export const halfs = () => HALF || halves();
export function rowAt(pk, r) { const page = pk.page || pk.rows, W = pk.nb * 12; return ((r % page) * Math.ceil(pk.rows / page) + Math.floor(r / page)) * W; }
const CACHE = new WeakMap(); // the clips' numbers (packs may share them) -> kind -> rows
function rowsOf(pk, kind) { let c = CACHE.get(pk.anim); if (!c) CACHE.set(pk.anim, c = new Map()); let l = c.get(kind); if (!l) c.set(kind, l = new Array(pk.rows)); return l; }
// the joints of row r: x y z of each part's joint, then of each leg's ball (model space, metres, before the hunch)
export function jointsOf(pk, kind, r) {
  const l = rowsOf(pk, kind); if (l[r]) return l[r];
  const P = PARTS[kind], H = HALF || halves(), A = pk.anim, o = rowAt(pk, r), J = new Float32Array((P.n + P.legs.length) * 3);
  const put = (i, b, d) => { const q = o + b * 12; for (let k = 0; k < 3; k++) J[i * 3 + k] = H[A[q + k * 4 + 3]] + (d ? d[k] : 0); };
  for (let i = 0; i < P.n; i++) put(i, P.from && P.from[i] != null ? P.from[i] : P.at[i], P.off[i]);
  P.legs.forEach((q, i) => put(P.n + i, q.ball >= 0 ? q.ball : P.at[q.foot], null));
  return (l[r] = J);
}
// the race's hunch as the shader bends it (skins.js): ln metres ahead for each metre above the hips
export function hunch(J, ln, n = J.length) {
  if (!ln) return J;
  for (let i = 1; i < n; i += 3) { const y = J[i]; if (y <= 0.8) continue; const h = Math.min(1, (y - 0.8) / 0.45), dd = ((h * h * h - h * h * h * h * 0.5) * 0.45 + Math.max(y - 1.25, 0)) * ln; J[i] = y - 0.3 * dd; J[i + 1] += dd; }
  return J;
}
export const leanOf = (build) => Math.round(Math.min(1, ((build && build[2]) || 0) / 0.5) * 255) / 255 * 0.5;
// the joints in the pose ro ([row, row, blend], animate() in skins.js), hunched as model mdl is; out: where to put them
export function jointsIn(mdl, ro, out) {
  if (mdl.jointsFrom !== mdl.pk.anim) { mdl.jointsFrom = mdl.pk.anim; mdl.joints = rowsOf(mdl.pk, mdl.kind); } // (the model keeps its rows at hand)
  const l = mdl.joints, a = l[ro[0]] || jointsOf(mdl.pk, mdl.kind, ro[0]), b = l[ro[1]] || jointsOf(mdl.pk, mdl.kind, ro[1]), k = ro[2], n = a.length, J = out || new Float32Array(n);
  for (let i = 0; i < n; i++) J[i] = a[i] + (b[i] - a[i]) * k;
  return mdl.lean ? hunch(J, mdl.lean, n) : J;
}

// ---------------------------------------------------------------- the soles
// Where a foot ends is the model's own matter (a dwarf's boots are thicker than an elf's): for each leg the points of the model's mesh that hang
// on its foot and are its lowest, however it is pitched (some 6 to 14). Kept as [bone, weight, x y z in that bone's own frame] four times over, so that
// lowOf() finds the lowest of them in any row. A foot that has no points of its own (an old elephant's) gives null
export function solesOf(mdl) {
  const pk = mdl.pk; if (mdl.solesFrom === pk.anim) return mdl.soles; mdl.solesFrom = pk.anim;
  const P = PARTS[mdl.kind], g = mdl.geo.attributes, pos = g.position.array, bi = g.bi.array, bw = g.bw.array, misc = g.misc.array, n = pos.length / 3, H = HALF || halves(), A = pk.anim, idle = rowAt(pk, pk.skels + pk.clips[mdl.style.idle][0]);
  const legAt = new Int8Array(256).fill(-1), all = P.legs.map(() => []); P.legs.forEach((q, i) => { legAt[q.foot] = i; });
  for (let i = 0; i < n; i++) {
    let leg = -1, w = 0; for (let q = 0; q < 4; q++) { const l = bw[i * 4 + q] ? legAt[bi[i * 4 + q] >> 8] : -1; if (l >= 0 && (leg < 0 || leg === l)) { leg = l; w += bw[i * 4 + q]; } } if (w < 128) continue;
    const s = rowAt(pk, misc[i * 4]), v = new Float32Array(20), x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]; let px = 0, py = 0, pz = 0;
    for (let q = 0; q < 4; q++) {
      const b = (bi[i * 4 + q] & 255) * 12, k = bw[i * 4 + q] / 255, o = q * 5, a = idle + b; if (!k) continue; v[o] = b; v[o + 1] = k;
      for (let e = 0; e < 3; e++) { const c = s + b + e * 4; v[o + 2 + e] = H[A[c]] * x + H[A[c + 1]] * y + H[A[c + 2]] * z + H[A[c + 3]]; }
      px += k * (H[A[a]] * v[o + 2] + H[A[a + 1]] * v[o + 3] + H[A[a + 2]] * v[o + 4] + H[A[a + 3]]); py += k * (H[A[a + 4]] * v[o + 2] + H[A[a + 5]] * v[o + 3] + H[A[a + 6]] * v[o + 4] + H[A[a + 7]]); pz += k * (H[A[a + 8]] * v[o + 2] + H[A[a + 9]] * v[o + 3] + H[A[a + 10]] * v[o + 4] + H[A[a + 11]]);
    }
    all[leg].push({ v, x: px, y: py, z: pz });
  }
  // (the lowest one for every way the foot may be pitched, k, and tipped, j)
  return (mdl.soles = all.map(l => {
    if (l.length < 4) return null; const own = new Map();
    for (let k = -4; k <= 4; k++) for (let j = -1; j <= 1; j++) { const s = Math.sin(k * 0.24), r = Math.sin(j * 0.25), c = Math.sqrt(1 - s * s - r * r); let best = 1e9, at = null; for (const p of l) { const y = p.y * c - p.z * s + p.x * r; if (y < best) { best = y; at = p; } } own.set(at.x.toFixed(3) + at.y.toFixed(3) + at.z.toFixed(3), at); }
    const o = new Float32Array(own.size * 20); [...own.values()].forEach((p, i) => o.set(p.v, i * 20)); return o;
  }));
}
// how high the lowest point of leg i's sole is in row r (metres over the model's ground), or t of the way from row r to row r2
export function lowOf(mdl, i, r, r2 = r, t = 0) {
  const o = solesOf(mdl)[i]; if (!o) return null; const A = mdl.pk.anim, H = HALF, a = rowAt(mdl.pk, r), c = t ? rowAt(mdl.pk, r2) - a : 0; let low = 1e9;
  for (let p = 0; p < o.length; p += 20) {
    let y = 0; for (let q = p; q < p + 20; q += 5) {
      const k = o[q + 1]; if (!k) continue; const b = a + o[q] + 4; y += k * (1 - t) * (H[A[b]] * o[q + 2] + H[A[b + 1]] * o[q + 3] + H[A[b + 2]] * o[q + 4] + H[A[b + 3]]);
      if (c) { const d = b + c; y += k * t * (H[A[d]] * o[q + 2] + H[A[d + 1]] * o[q + 3] + H[A[d + 2]] * o[q + 4] + H[A[d + 3]]); }
    }
    if (y < low) low = y;
  }
  return low;
}
// how many points leg i's sole has, and where point p is in row r (metres in the model)
export const soleCount = (mdl, i) => solesOf(mdl)[i].length / 20;
export function solePoint(mdl, i, r, p) { const o = solesOf(mdl)[i], A = mdl.pk.anim, H = HALF, a = rowAt(mdl.pk, r), v = [0, 0, 0]; for (let q = p * 20; q < p * 20 + 20; q += 5) { const k = o[q + 1]; if (k) for (let e = 0; e < 3; e++) { const b = a + o[q] + e * 4; v[e] += k * (H[A[b]] * o[q + 2] + H[A[b + 1]] * o[q + 3] + H[A[b + 2]] * o[q + 4] + H[A[b + 3]]); } } return v; }
// how what touches the ground under leg i's sole goes from row to row of rows (x and z, metres in the model, from 0 on): the points within h of the lowest one count, the lower the more
export function contactOf(mdl, i, rows, h) {
  const o = solesOf(mdl)[i], A = mdl.pk.anim, H = HALF, n = o.length / 20, way = new Float32Array(rows.length * 2); let was = new Float32Array(n * 3), now = new Float32Array(n * 3), low0 = 0;
  for (let k = 0; k < rows.length; k++) {
    const a = rowAt(mdl.pk, rows[k]); let low = 1e9, w = 0, x = 0, z = 0; now.fill(0);
    for (let q = 0, e = 0; q < o.length; q += 5) {
      if (q && q % 20 === 0) e += 3; const c = o[q + 1], b = a + o[q], u = o[q + 2], v = o[q + 3], t = o[q + 4]; if (!c) continue;
      now[e] += c * (H[A[b]] * u + H[A[b + 1]] * v + H[A[b + 2]] * t + H[A[b + 3]]); now[e + 1] += c * (H[A[b + 4]] * u + H[A[b + 5]] * v + H[A[b + 6]] * t + H[A[b + 7]]); now[e + 2] += c * (H[A[b + 8]] * u + H[A[b + 9]] * v + H[A[b + 10]] * t + H[A[b + 11]]);
    }
    for (let e = 1; e < now.length; e += 3) if (now[e] < low) low = now[e];
    if (k) {
      for (let e = 0; e < now.length; e += 3) { const q = Math.max(1e-6, 1 - (was[e + 1] - low0) / h) * Math.max(1e-6, 1 - (now[e + 1] - low) / h); w += q; x += q * (now[e] - was[e]); z += q * (now[e + 2] - was[e + 2]); }
      way[k * 2] = way[k * 2 - 2] + x / w; way[k * 2 + 1] = way[k * 2 - 1] + z / w;
    }
    const t = was; was = now; now = t; low0 = low;
  }
  return way;
}
