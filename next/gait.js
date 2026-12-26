// Lanefront "next" renderer: walks that walk. (GEP 2026-12-24: "Most units, if not all, slide their feet, make sure they
// actually walk, increase the size of their steps".)
//
// The soldiers' packs hold each walk as rows of bone matrices (skins.js). The library's walk is a real one, but the marches
// between its walk and its run were blends of the two, and in a blend no foot ever keeps pace with the ground; the dwarves' short
// legs and the beasts' small steps were worse. So when a pack has loaded, plantGaits() makes its walks again, legs only: the
// body, arms and weapon keep the motion they have, and each foot gets a path of its own:
//   on the ground it stays on one spot (it goes back under the body at exactly the speed the body goes forward), heel first,
//   then flat, then rolling off the toes; then it swings through to the next step.
// Two-bone IK bends hip and knee to the path, and the hips ride as high as the straighter leg lets them. The steps are as long
// as the legs can make them. The clip's stride (clip[5], metres a loop) is then exact, and since the view plays a walk by
// the distance covered, a foot on the ground stays where it was put, at any speed.
// Nothing here needs three.js: tools/feet-check.js runs the same file in Node.

const TAU = Math.PI * 2, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mod1 = (x) => x - Math.floor(x);
const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };

// ---------------------------------------------------------------- half floats (the packs' matrices)
const F2 = new Float32Array(1), I2 = new Uint32Array(F2.buffer);
let H2F = null;
const h2f = () => { if (H2F) return H2F; H2F = new Float32Array(65536); for (let h = 0; h < 65536; h++) { const e = (h >> 10) & 31, m = h & 1023, v = e ? (e === 31 ? NaN : (1 + m / 1024) * 2 ** (e - 15)) : m * 2 ** -24; H2F[h] = h >> 15 ? -v : v; } return H2F; };
export function toHalf(v) {
  F2[0] = v; const x = I2[0], s = (x >>> 16) & 0x8000, e = ((x >>> 23) & 255) - 112, m = x & 0x7fffff;
  if (e <= 0) { if (e < -10) return s; const k = (m | 0x800000) >> (1 - e); return s | ((k + 0x1000) >> 13); }
  if (e >= 31) return s | 0x7c00;
  return (s | (e << 10) | (m >> 13)) + ((m >> 12) & 1);
}
// the matrix rows of a pack as plain arrays (row r, bone b: 12 floats, three rows of a 3 x 4 matrix)
export function readRows(P, u16) {
  const T = h2f(), nb = P.nb || P.bones.length, W = nb * 12, page = P.page || 0, cols = page ? Math.ceil(P.rows / page) : 1, out = new Array(P.rows);
  return { W, get(r) { if (out[r]) return out[r]; const a = new Float32Array(W), o = page ? ((r % page) * cols + Math.floor(r / page)) * W : r * W; for (let i = 0; i < W; i++) a[i] = T[u16[o + i]]; return (out[r] = a); } };
}

// ---------------------------------------------------------------- small matrix and vector help
const at = (r, b) => [r[b * 12 + 3], r[b * 12 + 7], r[b * 12 + 11]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mul3 = (R, v) => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
const rotX = (a) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; }; // (a > 0: the toes go down)
// the turn that takes direction a to b, the body's sideways axis kept as it is as far as it can be: a leg swings, it does not twist
function swing(a, b) {
  const base = (d) => { const z = unit(d); let x = [1, 0, 0]; x = unit(add(x, z, -dot(x, z))); return [x, cross(z, x), z]; };
  const A = base(a), B = base(b), R = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) R[i * 3 + j] = B[0][i] * A[0][j] + B[1][i] * A[1][j] + B[2][i] * A[2][j];
  return R;
}
// bone b of row r turned by R about its joint, the joint put at p
function place(r, b, R, p) {
  const o = b * 12;
  for (let c = 0; c < 3; c++) { const v = mul3(R, [r[o + c], r[o + 4 + c], r[o + 8 + c]]); r[o + c] = v[0]; r[o + 4 + c] = v[1]; r[o + 8 + c] = v[2]; }
  r[o + 3] = p[0]; r[o + 7] = p[1]; r[o + 11] = p[2];
}
// ... and laid as in the row `from` turned by R (a foot: its flat stance, pitched)
function placeAs(r, b, from, R, p) { const o = b * 12; for (let i = 0; i < 12; i++) r[o + i] = from[o + i]; place(r, b, R, p); }
// where the knee goes: hip h, ankle a, the two bones' lengths, bent forward (+z)
// (a leg a little too short for its step stretches evenly, at most by STRETCH: some 4 cm over a man's whole leg, unseen)
const STRETCH = 1.05;
function kneeAt(h, a, l1, l2, side = 1) {
  const d = sub(a, h), D = Math.max(len(d), Math.abs(l1 - l2) + 1e-3), u = unit(d), x = Math.max(1, D / (l1 + l2 - 1e-4)); l1 *= x; l2 *= x;
  const k = (l1 * l1 - l2 * l2 + D * D) / (2 * D), q = Math.sqrt(Math.max(0, l1 * l1 - k * k));
  const f = unit(add([0, 0, side], u, -u[2] * side)); // forward, square to the leg
  return add(add(h, u, k), f, q);
}

// ---------------------------------------------------------------- two legs
// The gaits (lengths in leg lengths, hip to ankle): L how far the body goes while a foot is down (and 0.6 of the foot more, which it
// rolls over: more to a dwarf than to a man), s the share of the loop it is down (over 0.5 a walk with both feet down in between,
// under it a run with none), lift the foot's height in the swing, heel and toe how far the foot pitches as it lands and as it leaves
// (rad), bob how much the hips rise and fall, v the pace (leg lengths a second) the gait is for: the view takes the gait nearest the
// unit's own pace.
const MAN = {
  walk: { L: 1.08, s: 0.6, lift: 0.12, heel: 0.36, toe: 0.8, bob: 0.045, v: 1.2 },
  gait1: { L: 1.22, s: 0.49, lift: 0.18, heel: 0.34, toe: 0.9, bob: 0.06, v: 2.7 },
  gait2: { L: 1.22, s: 0.38, lift: 0.28, heel: 0.24, toe: 0.95, bob: 0.06, v: 4.2 },
  jog: { L: 1.26, s: 0.3, lift: 0.42, heel: 0.16, toe: 1.0, bob: 0.07, v: 7 },
};
MAN.push = MAN.gait1;
// the dwarves keep pace on legs less than half as long: into the run early, and as wide a stride as such legs can make (most: how far
// a leg may stretch for it: 4 cm of a dwarf's, under his coat)
const DWARF = Object.fromEntries(Object.entries({ walk: 1.6, gait1: 2.9, gait2: 5.2, jog: 10, push: 2.9 }).map(([k, v]) => [k, { ...MAN[k], L: MAN[k].L * 1.2, lift: MAN[k].lift * 1.25, most: 1.14, v }]));
// one foot over the loop, in the body's own frame (z ahead of the hip, y above the ground): the ankle and the foot's pitch
// (ph 0: the heel comes down). F: the flat foot (ankle height ay, the ball ahead of the ankle bz and its height by, the heel behind hz)
function footPath(g, F, zF) {
  const heelTo = 0.16, toeFrom = 0.5;
  const down = (u) => { // on the ground, u 0..1 of the stance: heel, flat, toes. The point it stands on goes back evenly
    const z0 = zF - g.L * u, k = u < heelTo ? -g.heel * (1 - smooth(u / heelTo)) : u > toeFrom ? g.toe * smooth((u - toeFrom) / (1 - toeFrom) * 0.5) * 2 : 0;
    const px = k < 0 ? -F.hz : F.bz, py = k < 0 ? 0 : F.by * 0.5, c = Math.cos(k), s = Math.sin(k), ry = F.ay - py, rz = -px; // the ankle from the point it turns about
    return { z: z0 + px + s * ry + c * rz, y: py + c * ry - s * rz, k, toe: k > 0 ? 1 : 0 };
  };
  const E = 1e-3, a0 = down(1), a1 = down(1 - E), b0 = down(0), b1 = down(E), w = 1 - g.s, sc = w / g.s / E;
  const va = { z: (a0.z - a1.z) * sc, y: (a0.y - a1.y) * sc, k: (a0.k - a1.k) * sc }, vb = { z: (b1.z - b0.z) * sc, y: (b1.y - b0.y) * sc, k: 0 };
  const herm = (t, p, q, m, n) => { const t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * p + (t3 - 2 * t2 + t) * m + (3 * t2 - 2 * t3) * q + (t3 - t2) * n; };
  return (ph) => {
    ph = mod1(ph); if (ph < g.s) return down(ph / g.s);
    const t = (ph - g.s) / w, l = Math.sin(Math.PI * Math.pow(t, 0.8)); // (up at once: a foot that is low is one that stands)
    const k = herm(t, a0.k, b0.k, va.k * 0.2, 0), toe = 1 - smooth(t * 3), s = Math.sin(k);
    const clear = F.by + Math.max(0, s) * F.bz - Math.cos(k) * (F.by - F.ay) + Math.max(0, Math.sin(k * (1 - toe))) * F.bz * 0.5; // (the toes hang as it swings: they clear the ground)
    return { z: herm(t, a0.z, b0.z, va.z * 0.6, vb.z * 0.6), y: Math.max(F.ay * 0.9, clear * Math.min(1, 0.9 + l), herm(t, a0.y, b0.y, va.y * 0.35, vb.y * 0.35)) + g.lift * l, k, toe };
  };
}
// make one walk again: rows start..start+n of `R` (edited in place), legs = [left, right] bone numbers { hip, knee, ank, ball, tip },
// flat = { l: row, r: row } rows in which that foot stands flat. Returns the stride (metres a loop) and the steps (see plantGaits)
function plantTwo(R, start, n, legs, flat, g0, up = 0) {
  const row = (f) => R.get(start + ((f % n) + n) % n), r0 = row(0), one = legs[0];
  const l1 = len(sub(at(r0, one.knee), at(r0, one.hip))), l2 = len(sub(at(r0, one.ank), at(r0, one.knee))), leg = l1 + l2;
  const F = legs.map((q, i) => { const a = at(flat[i], q.ank), b = at(flat[i], q.ball); return { ay: a[1] + up, bz: b[2] - a[2], by: b[1] + up, hz: 0.32 * (b[2] - a[2]) }; });
  const g = { ...g0, L: g0.L * leg + 0.6 * (F[0].bz + F[1].bz) / 2, lift: g0.lift * leg, bob: g0.bob * leg };
  // the loop's clock: the clip's own left foot furthest ahead = its heel about to come down
  let f0 = 0, best = -9; for (let f = 0; f < n; f++) { const z = at(row(f), one.ank)[2] - at(row(f), one.hip)[2]; if (z > best) { best = z; f0 = f; } }
  const mean = (fn) => { let s = 0; for (let f = 0; f < n; f++) s += fn(row(f)); return s / n; };
  const hipZ = mean(r => (at(r, legs[0].hip)[2] + at(r, legs[1].hip)[2]) / 2), hipY = mean(r => (at(r, legs[0].hip)[1] + at(r, legs[1].hip)[1]) / 2);
  const run = g.s < 0.45, paths = legs.map((q, i) => footPath(g, F[i], g.L * (run ? 0.42 : 0.48))); // (a runner lands nearer under the body)
  // (the swing carries the foot a little further than where it lands: the two furthest points fall together)
  let ahead = 0; for (let k = 0, z = -9; k < 100; k++) { const p = paths[0](0.5 + k / 200).z; if (p > z) { z = p; ahead = 0.5 + k / 200; } }
  const phase = (f, i) => mod1((f - f0) / n + ahead + i * 0.5);
  // each foot's track: halfway between the clip's own (its crossing sway) and its flat stance
  const side = legs.map((q, i) => mean(r => at(r, q.ank)[0]));
  // the hips: a rise and fall twice a loop, lowest as a foot comes down (a walk) or in mid stance (a run), as high as the legs reach
  const low = run ? g.s * 0.5 : 0.02, wave = (f) => -Math.cos((phase(f, 0) - low) * 2 * TAU) * g.bob, reach = leg * (g0.most || STRETCH);
  let H = hipY + up; // (never above the clip's own)
  for (let f = 0; f < n; f++) for (let i = 0; i < 2; i++) {
    const p = paths[i](phase(f, i)), h = at(row(f), legs[i].hip), dx = side[i] - h[0], dz = hipZ + p.z - h[2], q = reach * reach - dx * dx - dz * dz;
    const own = h[1] - (at(row(f), legs[0].hip)[1] + at(row(f), legs[1].hip)[1]) / 2; // (the hips' own tilt)
    if (q > 0) H = Math.min(H, p.y + Math.sqrt(q) - own - wave(f));
  }
  const legSet = new Set(legs.flatMap(q => [q.hip, q.knee, q.ank, q.ball, ...(q.tip != null ? [q.tip] : [])])), nb = R.W / 12;
  for (let f = 0; f < n; f++) {
    const r = row(f), dy = H + wave(f) - (at(r, legs[0].hip)[1] + at(r, legs[1].hip)[1]) / 2;
    for (let b = 0; b < nb; b++) if (!legSet.has(b)) r[b * 12 + 7] += dy;
    legs.forEach((q, i) => {
      const p = paths[i](phase(f, i)), h0 = at(r, q.hip), k0 = at(r, q.knee), a0 = at(r, q.ank), h = [h0[0], h0[1] + dy, h0[2]], a = [side[i], p.y, hipZ + p.z];
      const k = kneeAt(h, a, l1, l2), Rf = rotX(p.k), fr = flat[i], fa = at(fr, q.ank);
      place(r, q.hip, swing(sub(k0, h0), sub(k, h)), h); place(r, q.knee, swing(sub(a0, k0), sub(a, k)), k);
      placeAs(r, q.ank, fr, Rf, a);
      const b = add(a, mul3(Rf, sub(at(fr, q.ball), fa))), Rt = rotX(p.k * (1 - p.toe)); // (the toes lie flat while the heel lifts)
      placeAs(r, q.ball, fr, Rt, b);
      if (q.tip != null) placeAs(r, q.tip, fr, Rt, add(b, mul3(Rt, sub(at(fr, q.tip), at(fr, q.ball)))));
    });
  }
  return { stride: g.L / g.s, v: g.v * leg, steps: { s: g.s, L: g.L, ph: legs.map((q, i) => mod1(phase(0, i))), x: side, z: legs.map(() => hipZ + g.L * (run ? 0.42 : 0.48)), y: F.map(o => o.ay) } };
}

// ---------------------------------------------------------------- beasts: two to five legs, their own clips
// Each leg's joints by bone number, from hip or shoulder to the foot (the packs don't carry a beast's bone names; from the models'
// files, tools/next-skins recipes MOUNTS). foll: bones that ride on the foot; up: how much higher the foot has to stand than in its
// clip, where the clip sinks it into the ground; off, land: how soon a foot in the air leaves its level turn and is back in it (4 and 5:
// in the first quarter and the last fifth of its way; less: sooner, for feet with long claws, whose tips would go into the ground)
export const LEGS = {
  horse: [{ j: [35, 36, 37, 38], foll: [39, 40] }, { j: [41, 42, 43, 44], foll: [45, 46] }, { j: [50, 51, 52, 53], foll: [54, 55] }, { j: [56, 57, 58, 59], foll: [60, 61] }],
  boar: [{ j: [11, 12, 13] }, { j: [14, 15, 16] }, { j: [1, 2, 3] }, { j: [4, 5, 6] }],
  wolf: [[30, 31, 32, 33], [35, 36, 37, 38], [43, 44, 45, 46], [47, 48, 49, 50]].map(j => ({ j, off: 1.5, land: 1.9 })),
  elk: [{ j: [14, 15, 16, 17] }, { j: [31, 32, 33, 34] }, { j: [2, 3, 4, 5] }, { j: [6, 7, 8, 9] }],
  golem: [{ j: [11, 12, 15] }, { j: [13, 14, 17], foll: [16] }],
  treant: [{ j: [35, 36], up: 0.12 }, { j: [43, 44], up: 0.11 }, { j: [39, 40], up: 0.11 }, { j: [41, 42], up: 0.04 }, { j: [37, 38] }],
};
LEGS.ram = LEGS.elk;
// the elephants (all from one donor, whose unused bones each bake drops): the front legs' numbers differ
for (const [k, l, r] of [['behemoth', 32, 28], ['mammoth3', 34, 30], ['siegemammoth', 34, 30], ['steelmammoth', 30, 26], ['rampager', 28, 24], ['rhino', 28, 24], ['behemoth5', 31, 27], ['gorethrone', 28, 25]])
  LEGS[k] = [l, r, 10, 7].map(a => ({ j: [a, a + 1, a + 2], land: 1.9 }));
// The orcs' beasts (their own packs, race-packs.js) are sculpted as they stand in the first picture of their idle clip, with their soles on
// the ground: on the ground, a foot in their walks stands just so too, as high and as level
const STAND = new Set(['boar', 'wolf', 'behemoth', 'mammoth3', 'siegemammoth', 'steelmammoth', 'rampager', 'rhino', 'behemoth5', 'gorethrone']);
// L, s, lift, bob, v as for the soldiers (v: metres a second for a leg of one metre); ph: when each leg comes down, the first one as in
// the clip (else all as there; the walks: hind foot, the fore foot of that side, then the other two, four even beats); most: how far a leg may stretch (an elephant's short thick ones hide it, and its belly stays off the ground)
const BEAST = {
  walk: { L: 0.95, s: 0.6, lift: 0.14, bob: 0.015, v: 1.3, ph: [0.25, 0.75, 0, 0.5] }, trot: { L: 0.95, s: 0.42, lift: 0.2, bob: 0.03, v: 2.7, ph: [0, 0.5, 0.5, 0] }, run: { L: 1.1, s: 0.27, lift: 0, bob: 0, v: 5.5 },
  heavy: { L: 0.95, s: 0.64, lift: 0.13, bob: 0.012, v: 1.2, most: 1.13, ph: [0.24, 0.74, 0, 0.5] }, golem: { L: 1.25, s: 0.56, lift: 0.2, bob: 0.05, v: 1.2 }, treant: { L: 2.3, s: 0.55, lift: 0.4, bob: 0.06, v: 1.2, most: 1.2, ph: [0, 0.04, 0.02, 0.5, 0.54] },
};
// a row between rows of a loop (Catmull-Rom on the matrices, set square again: a gallop of five pictures has no more to give)
function between(get, n, x, W) {
  const i = Math.floor(x), t = x - i, a = get(((i - 1) % n + n) % n), b = get((i % n + n) % n), c = get(((i + 1) % n + n) % n), d = get(((i + 2) % n + n) % n);
  if (t < 1e-6) return Float32Array.from(b);
  const o = new Float32Array(W), t2 = t * t, t3 = t2 * t, wa = -0.5 * t3 + t2 - 0.5 * t, wb = 1.5 * t3 - 2.5 * t2 + 1, wc = -1.5 * t3 + 2 * t2 + 0.5 * t, wd = 0.5 * t3 - 0.5 * t2;
  for (let k = 0; k < W; k++) o[k] = a[k] * wa + b[k] * wb + c[k] * wc + d[k] * wd;
  for (let q = 0; q < W; q += 12) {
    const col = (r, e) => [r[q + e], r[q + 4 + e], r[q + 8 + e]], l = [0, 1, 2].map(e => len(col(b, e)) || 1); // (the bone keeps its size)
    const x0 = unit(col(o, 0)), y0 = col(o, 1), y1 = unit(add(y0, x0, -dot(x0, y0))), z0 = cross(x0, y1), up = dot(z0, col(o, 2)) < 0 ? -1 : 1;
    [x0, y1, z0].forEach((v, e) => { for (let m = 0; m < 3; m++) o[q + m * 4 + e] = v[m] * l[e] * (e === 2 ? up : 1); });
  }
  return o;
}
// joints p (hip first) moved so that the last lies at T, bones as long as they were (FABRIK), the leg stretched a little where it must be
function reachFor(p, T, most) {
  const n = p.length, l = []; if (n === 2) return [p[0], T]; // (a treant's root: one bone, and the bark gives)
  let sum = 0; for (let i = 1; i < n; i++) { l.push(len(sub(p[i], p[i - 1]))); sum += l[i - 1]; }
  const far = len(sub(T, p[0])); if (far > sum * most) T = add(p[0], unit(sub(T, p[0])), sum * most);
  const x = Math.max(1, Math.min(far, sum * most) / (sum * 0.998)), q = p.map(v => v.slice());
  for (let k = 0; k < 24; k++) {
    q[n - 1] = T.slice(); for (let i = n - 2; i >= 0; i--) q[i] = add(q[i + 1], unit(sub(q[i], q[i + 1])), l[i] * x);
    q[0] = p[0].slice(); for (let i = 1; i < n; i++) q[i] = add(q[i - 1], unit(sub(q[i], q[i - 1])), l[i - 1] * x);
    if (len(sub(q[n - 1], T)) < 1e-4) break;
  }
  return q;
}
// one beast's walk made again into N rows. Each leg takes its poses from the clip (its own time in the step, wherever the new gait puts
// it), then its foot is led along the new path. Returns { rows, dy: how far the body went down in each row, stride } or null if the legs
// are not where they should be (another model under the same name)
async function plantMany(R, start, n, legs, g0, N, breath, stand) { // stand: the row in which its feet stand as they should, or null
  const get = (f) => R.get(start + f), W = R.W, M = 96, src = []; for (let i = 0; i < M; i++) { src.push(between(get, n, i / M * n, W)); if (i % 8 === 7) await breath(); }
  const sample = (x) => { const y = mod1(x) * M, i = Math.floor(y + 0.5) % M; return src[i]; };
  const J = legs.map(q => (r) => q.j.map(b => at(r, b)));
  const lens = J.map(f => { const p = f(src[0]); let s = 0; for (let i = 1; i < p.length; i++) s += len(sub(p[i], p[i - 1])); return s; });
  const info = legs.map((q, i) => {
    const E = src.map(r => { const p = J[i](r); return p[p.length - 1]; }), ys = E.map(e => e[1]), lo = Math.min(...ys), hi = Math.max(...ys), hip = src.map(r => at(r, q.j[0]));
    const hy = hip[0][1]; if (!(hy > 0.2 && lo > -0.4 * hy && lo < (q.j.length > 2 ? 0.45 : 0.8) * hy && lens[i] < 2 * hy)) return null;
    // the middle of its time on the ground (a mean round the clock, the lower and the more backward it goes the more it counts) and how long it is down
    const span = Math.max(hi - lo, 1e-3); let c = 0, s = 0, down = 0;
    for (let k = 0; k < M; k++) { const back = E[(k + M - 1) % M][2] - E[(k + 1) % M][2], w = Math.max(0, lo + span * 0.35 - ys[k]) * Math.max(0, back); c += w * Math.cos(k / M * TAU); s += w * Math.sin(k / M * TAU); if (w > 0) down++; }
    const mid = mod1(Math.atan2(s, c) / TAU), s0 = clamp(down / M, 0.18, 0.7), m = Math.round(mid * M) % M;
    const mean = (f) => { let a = 0; for (let k = 0; k < M; k++) a += f(k); return a / M; };
    return { mid, s0, y: stand ? at(stand, q.j[q.j.length - 1])[1] : ys[m] + (q.up || 0), x: mean(k => E[k][0]), hipZ: mean(k => hip[k][2]), z: mean(k => E[k][2] - hip[k][2]), leg: lens[i], own: (() => { const f = stand || src[m], b = q.j[q.j.length - 1]; return f.slice(b * 12, b * 12 + 12); })(), hi: hi - lo };
  });
  if (info.some(o => !o)) return null;
  const leg = lens.reduce((a, b) => a + b, 0) / lens.length, height = info.reduce((a, o, i) => a + src.reduce((s, r) => s + at(r, legs[i].j[0])[1], 0) / M - o.y, 0) / info.length;
  const L = g0.L * height, stride = L / g0.s, w = 1 - g0.s, bob = g0.bob * height;
  const path = (o, ph) => { // the foot from its hip's mean place: z ahead, y over where it stands
    const zF = clamp(o.z, -0.12 * height, 0.12 * height) + L / 2; if (ph < g0.s) return { z: zF - stride * ph, y: 0 };
    const t = (ph - g0.s) / w, t2 = t * t, t3 = t2 * t, m = -stride * w * 0.7;
    return { z: (2 * t3 - 3 * t2 + 1) * (zF - L) + (t3 - 2 * t2 + t) * m + (3 * t2 - 2 * t3) * zF + (t3 - t2) * m, y: Math.max(g0.lift * height, Math.min(o.hi * 0.8, height * 0.4)) * Math.sin(Math.PI * t) }; // (up at once: a foot that is low is one that stands)
  };
  const legBones = new Set(legs.flatMap(q => [...q.j, ...(q.foll || [])])), nb = W / 12, rows = [], dys = [];
  const phase = (f, i) => mod1(g0.ph ? f / N - g0.ph[i] + g0.ph[0] - info[0].mid + g0.s / 2 : f / N - info[i].mid + g0.s / 2);
  // how far down the body must go for every foot on the ground to be reached: the whole loop alike, with its rise and fall
  const wave = (f) => -Math.cos((phase(f, 0) - (g0.s < 0.5 ? g0.s / 2 : 0.02)) * 2 * TAU) * bob;
  let D = 0; const most = g0.most || STRETCH;
  for (let f = 0; f < N; f++) { const r = sample(f / N); legs.forEach((q, i) => { const o = info[i], ph = phase(f, i); if (ph > g0.s) return; const p = path(o, ph), h = at(r, q.j[0]), dz = o.hipZ + p.z - h[2], dx = o.x - h[0], a = lens[i] * most, up = a * a - dz * dz - dx * dx; D = Math.min(D, o.y + (up > 0 ? Math.sqrt(up) : 0) - h[1] - wave(f)); }); }
  D = Math.max(D, -0.16 * height);
  for (let f = 0; f < N; f++) {
    const body = sample(f / N), r = Float32Array.from(body), dy = D + wave(f);
    for (let b = 0; b < nb; b++) if (!legBones.has(b)) r[b * 12 + 7] += dy;
    legs.forEach((q, i) => {
      const o = info[i], ph = phase(f, i), p = path(o, ph);
      // the clip's own moment for this leg: on the ground to on the ground, in the air to in the air
      const u = ph < g0.s ? ph / g0.s * o.s0 : o.s0 + (ph - g0.s) / w * (1 - o.s0), from = sample(o.mid - o.s0 / 2 + u), P0 = J[i](from), h0 = P0[0], h = at(r, q.j[0]); h[1] = at(body, q.j[0])[1] + dy;
      const p0 = P0.map(v => add(h, sub(v, h0))), T = [o.x, o.y + p.y, o.hipZ + p.z], p1 = reachFor(p0, T, most), last = q.j.length - 1;
      for (let k = 0; k <= last; k++) {
        const b = q.j[k], bo = b * 12; for (let m = 0; m < 12; m++) r[bo + m] = from[bo + m];
        if (k < last) place(r, b, swing(sub(p0[k + 1], p0[k]), sub(p1[k + 1], p1[k])), p1[k]);
        else { // the foot: as it stands in mid step while it is down, its clip's own turn in the air
          const kGround = ph < g0.s ? 1 : Math.max(1 - (ph - g0.s) / w * (q.off || 4), 1 - (1 - (ph - g0.s) / w) * (q.land || 5), 0), e = smooth(kGround);
          const x0 = [0, 1, 2].map(m => from[bo + m * 4] * (1 - e) + o.own[m * 4] * e), y0 = [0, 1, 2].map(m => from[bo + m * 4 + 1] * (1 - e) + o.own[m * 4 + 1] * e), lx = len([o.own[0], o.own[4], o.own[8]]), ly = len([o.own[1], o.own[5], o.own[9]]), lz = len([o.own[2], o.own[6], o.own[10]]);
          const X = unit(x0), Y = unit(add(y0, X, -dot(X, y0))), Z = cross(X, Y);
          const old = [0, 1, 2].map(c => [0, 1, 2].map(m => from[bo + m * 4 + c]));
          for (let m = 0; m < 3; m++) { r[bo + m * 4] = X[m] * lx; r[bo + m * 4 + 1] = Y[m] * ly; r[bo + m * 4 + 2] = Z[m] * lz; r[bo + m * 4 + 3] = p1[k][m]; }
          if (q.foll) { // what rides on it turns with it
            const A = old.map(unit), B = [X, Y, Z], T3 = new Array(9); for (let a = 0; a < 3; a++) for (let c = 0; c < 3; c++) T3[a * 3 + c] = B[0][a] * A[0][c] + B[1][a] * A[1][c] + B[2][a] * A[2][c];
            for (const fb of q.foll) { const fp = add(p1[k], mul3(T3, sub(at(from, fb), at(from, b)))); for (let m = 0; m < 12; m++) r[fb * 12 + m] = from[fb * 12 + m]; place(r, fb, T3, fp); }
          }
        }
      }
    });
    rows.push(r); dys.push(dy); if (f % 4 === 3) await breath();
  }
  return { rows, dys, stride, v: g0.v * Math.sqrt(height), steps: { s: g0.s, L, ph: legs.map((q, i) => mod1(phase(0, i))), x: info.map(o => o.x), z: info.map(o => o.hipZ + clamp(o.z, -0.12 * height, 0.12 * height) + L / 2), y: info.map(o => o.y) } };
}

// ---------------------------------------------------------------- a pack
export const DWF = [{ hip: 2, knee: 3, ank: 4, ball: 5 }, { hip: 6, knee: 7, ank: 8, ball: 9 }]; // the dwarves' own body (GEP's model): its bones by number
// P: the pack as unpacked, u16: its matrices (half floats), seats: where a rider sits in each row (Int16, mm; may be null). Returns
// { u16, seats, n: rows made again }: new, longer arrays where a beast got more rows than it had. breath: awaited every few rows
// (unpack.js slices(): the game draws a frame). A clip made again has its stride (metres a loop) at [5], the pace it is for (metres
// a second) at [7] and its steps at [8]: { s: the share of the loop a foot is down, L: how far the body goes meanwhile, and for each leg
// ph: its phase as the loop begins (0: it comes down), x, z: where it comes down, y: its ankle's height as it stands }; on the ground
// its spot goes back from z to z - L, straight and evenly (steps.js holds it to the spot of the field it was put on).
export async function plantGaits(P, u16, seats, breath = () => null) {
  const R = readRows(P, u16), B = P.bones, S = P.skels, done = [], extra = [];
  const bone = (n) => { const i = B.indexOf(n); return i < 0 ? null : i; }, man = ['l', 'r'].map(s => ({ hip: bone('thigh_' + s), knee: bone('calf_' + s), ank: bone('foot_' + s), ball: bone('ball_' + s), tip: bone('ball_leaf_' + s) }));
  for (const [pre, legs, G] of [['', man, MAN], ['D_', DWF, DWARF]]) {
    const w = P.clips[pre + 'walk']; if (!w || legs.some(q => q.hip == null || q.ball == null)) continue;
    // where each foot stands flat: the walk's frame with ankle and ball at their lowest. The dwarves walk on their toes in theirs, heels up and boots in the
    // ground: their feet are laid as they stand in idleCast, and as much higher (metres) as their boots' soles are thick
    const cast = pre && P.clips.D_idleCast, up = cast ? 0.03 : 0;
    const flat = legs.map(q => { if (cast) return Float32Array.from(R.get(S + cast[0])); let best = 1e9, r = null; for (let f = 0; f < w[1]; f++) { const x = R.get(S + w[0] + f), y = at(x, q.ank)[1] + at(x, q.ball)[1]; if (y < best) { best = y; r = x; } } return Float32Array.from(r); });
    for (const [name, c] of Object.entries(P.clips)) {
      const m = /^(D_)?(walk|gait1|gait2|jog|push)(_.*)?$/.exec(name); if (!m || (m[1] || '') !== pre || !c[5]) continue;
      const o = plantTwo(R, S + c[0], c[1], legs, flat, G[m[2]], up); await breath();
      c[5] = o.stride; c[6] = c[6] || 0; c[7] = o.v; c[8] = o.steps; for (let f = 0; f < c[1]; f++) done.push(S + c[0] + f);
    }
  }
  // the beasts: their walk and run, and a trot between the two for those that run; new rows at the end of the pack
  const nb = P.nb || B.length, W = nb * 12, page = P.page || 0, room = page ? Infinity : 4096 - P.rows, put = [];
  for (const [mk, legs] of Object.entries(LEGS)) {
    const walk = P.clips[mk + '.walk'], run = P.clips[mk + '.run'], idle = P.clips[mk + '.idle'], jobs = [];
    if (walk && walk[5]) { jobs.push(['walk', walk, BEAST[mk] || (run ? BEAST.walk : BEAST.heavy)]); if (run) jobs.push(['trot', walk, BEAST.trot]); }
    if (run && run[5]) jobs.push(['run', run, BEAST.run]);
    for (const [role, c, g] of jobs) {
      const N = Math.max(c[1], 24), more = N > c[1] || role === 'trot'; if (more && extra.length + N > room) continue;
      const o = await plantMany(R, S + c[0], c[1], legs, g, N, breath, STAND.has(mk) && idle ? Float32Array.from(R.get(S + idle[0])) : null); if (!o) { console.info('next view: ' + mk + '.' + role + ' kept as baked (its legs are not the ones gait.js knows)'); continue; }
      const seat = (f) => { const x = f / N * c[1], i = Math.floor(x), t = x - i, a = (S + c[0] + i) * 3, b = (S + c[0] + (i + 1) % c[1]) * 3; return [0, 1, 2].map(k => Math.round(seats[a + k] + (seats[b + k] - seats[a + k]) * t + (k === 1 ? o.dys[f] * 1000 : 0))); };
      const at0 = more ? P.rows + extra.length : S + c[0], sv = seats ? o.rows.map((_, f) => seat(f)) : null;
      if (more) o.rows.forEach((r, f) => extra.push([r, sv && sv[f]]));
      put.push([role, mk, c, o, at0, N, more, sv]);
    }
  }
  for (const [role, mk, c, o, at0, N, more, sv] of put) {
    if (!more) o.rows.forEach((r, f) => { R.get(at0 + f).set(r); done.push(at0 + f); if (sv) seats.set(sv[f], (at0 + f) * 3); });
    P.clips[mk + '.' + role] = [at0 - S, N, c[2], 1, N / c[2], o.stride, 0, o.v, o.steps];
  }
  // back into the pack's matrices
  const total = P.rows + extra.length, cols = page ? Math.ceil(total / page) : 1, was = page ? Math.ceil(P.rows / page) : 1;
  let out = u16;
  if (extra.length) {
    out = new Uint16Array(W * cols * (page || total));
    if (cols === was) out.set(u16.subarray(0, Math.min(u16.length, out.length))); else for (let r = 0; r < P.rows; r++) { const a = ((r % page) * was + Math.floor(r / page)) * W; out.set(u16.subarray(a, a + W), ((r % page) * cols + Math.floor(r / page)) * W); }
    if (seats) { const s2 = new Int16Array(total * 3); s2.set(seats.subarray(0, P.rows * 3)); extra.forEach(([, s], i) => { if (s) s2.set(s, (P.rows + i) * 3); }); seats = s2; }
  }
  const write = (r, a) => { const o = page ? ((r % page) * cols + Math.floor(r / page)) * W : r * W; for (let i = 0; i < W; i++) out[o + i] = toHalf(a[i]); };
  for (const [i, r] of done.entries()) { write(r, R.get(r)); if (i % 64 === 63) await breath(); }
  for (const [i, [a]] of extra.entries()) { write(P.rows + i, a); if (i % 64 === 63) await breath(); }
  P.rows = total;
  return { u16: out, seats, n: done.length + extra.length };
}

// ---------------------------------------------------------------- the big walking machines (machines.js, rig.js code 15)
// Their legs are bent in the vertex shader, each from its hip, knee and ankle: the same step as above in fewer strokes. Lengths in
// hip heights: a foot comes down F ahead of its hip and leaves the ground B behind it, on the ground for the share s of the loop,
// so a loop covers (F + B) / s; it lands heel first (rad), rolls off the toes, and swings through lift high. ankle: how high the
// ankle is. The hull sinks by dip[0] + dip[1] x cos(...), lowest as a foot comes down, so that the straight leg reaches the ground.
export const WALKER = { F: 0.46, B: 0.58, s: 0.58, heel: 0.25, toe: 0.5, lift: 0.17, ankle: 0.15, dip: [0.055, 0.04], spider: 0.4 };
export const walkerStride = (h) => (WALKER.F + WALKER.B) / WALKER.s * h;
export const walkerDip = (ph, h) => h * (WALKER.dip[0] + WALKER.dip[1] * Math.cos((ph / TAU - 0.04) * 2 * TAU)); // ph: rad, as the shader has it
