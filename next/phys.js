// Lanefront "next" renderer: our own rigid bodies, for what falls: the dead (ragdoll.js) and the pieces of buildings.
// (GEP 2026-12-26: "Write the physics yourself: no physics library ... rigid bodies, collisions, constraints ... Deterministic: fixed
// timestep and no unseeded randomness, so every run looks the same.")
//
// It belongs to the view alone: sim.js never hears of it, so online matches stay in step. Nothing here needs three.js or a browser:
// tools/phys-check.js runs the same file in Node.
//
//   const P = createPhys({ ground: (x, z) => height, seed: 1 });
//   const b = P.body({ pts, mass, mat: 'stone', p: [x, y, z], q: [x, y, z, w], v, w, held: true });   // a convex piece (or hull: hullOf(pts))
//   const c = P.body({ r: 1, len: 4, mass, mat: 'flesh', p, q });                                      // a capsule along its own y (len 0: a ball)
//   P.fixed({ half: [hx, hy, hz], p, yaw });   P.joint({ a, b, ... });   P.remove(b);
//   every frame:  P.step(dt);   P.pose(b, out)   // where it is drawn: between the last two steps
//
// Units are the view's: y up, a soldier is 13 tall, 7.2 to the metre.
//
// How it works: time goes in steps of 1/60 s, never longer or shorter; slow motion (timeScale) means fewer of them, and pose()
// draws the way from one to the next. A step finds what touches (grids, then the hulls' faces and edges), then goes through four
// quarter steps in which contacts and joints pass impulses to each other, each starting from what held a moment ago ("soft"
// constraints, relaxed at the end of every quarter step: a pile neither trembles nor springs apart). What has come to rest falls asleep
// and costs nothing until something hits it hard or what it lay on goes. Flat arrays, no objects made while it runs, and the order of
// everything follows from the order the bodies were made in: the same start gives the same fall, to the last bit.

export const STEP = 1 / 60;
const SUB = 4, H = STEP / SUB, IH = 1 / H;
const SLOP = 0.03;      // overlap that is let be (units; 4 mm)
const SPEC = 0.35;      // contacts are looked for this far ahead of touching
const CELL = 16;        // broad phase grid
const SLEEP_V = 0.7;    // slower than this all over (10 cm a second) ...
const SLEEP_T = 0.45;   // ... for so long: asleep
const WAKE_DV = 3.2;    // a push that would move a sleeper faster than this wakes it
const HIT_V = 9;        // from this speed on a landing is told (onHit)
const BOUNCE_V = 7;     // slower than this nothing bounces
const MAX_W = 32, MAX_V = 420;

// soft constraints: how fast an error is taken back (hz) and how damped (z). [rate, share of the mass, share of the old impulse]
function soft(hz, z, h = H) { const w = 2 * Math.PI * hz, a1 = 2 * z + h * w, a2 = h * w * a1, a3 = 1 / (1 + a2); return [w / a1, a2 * a3, a3]; }
const [CR, CM, CI_] = soft(30, 10), [GR_, GM, GI] = soft(60, 10), [JR, JM, JI_] = soft(60, 2), [LR, LM, LI] = soft(60, 2);

// ---------------------------------------------------------------- what things are made of
// friction and bounce for each pair, in one place. push: how fast an overlap is pushed out (units a second); float: how well it swims
// (over 1 it floats); den: mass per cubic unit, where none is given
export const MATS = {
  ground: { i: 0 }, stone: { i: 1, den: 1, float: 0.4, ang: 0.5 }, wood: { i: 2, den: 0.35, float: 1.7, ang: 0.35 }, metal: { i: 3, den: 1.3, float: 0.2, ang: 0.3 },
  flesh: { i: 4, den: 0.45, float: 1.04, ang: 1.1 }, gear: { i: 5, den: 0.9, float: 0.6, ang: 0.35 },
};
const PAIR = { // [friction, bounce]
  'ground stone': [0.85, 0.05], 'ground wood': [0.6, 0.22], 'ground metal': [0.5, 0.3], 'ground flesh': [0.8, 0.03], 'ground gear': [0.6, 0.25],
  'stone stone': [0.75, 0.06], 'stone wood': [0.6, 0.15], 'stone metal': [0.45, 0.22], 'stone flesh': [0.7, 0.03], 'stone gear': [0.5, 0.25],
  'wood wood': [0.5, 0.2], 'wood metal': [0.42, 0.22], 'wood flesh': [0.6, 0.03], 'wood gear': [0.45, 0.22],
  'metal metal': [0.35, 0.3], 'metal flesh': [0.5, 0.03], 'metal gear': [0.35, 0.3], 'flesh flesh': [0.55, 0.0], 'flesh gear': [0.5, 0.05], 'gear gear': [0.4, 0.25],
};
const NM = 6, FRI = new Float64Array(NM * NM), BOU = new Float64Array(NM * NM), FLOAT = new Float64Array(NM), ANG = new Float64Array(NM);
export function setPair(a, b, friction, bounce) { const i = MATS[a].i, j = MATS[b].i; FRI[i * NM + j] = FRI[j * NM + i] = friction; BOU[i * NM + j] = BOU[j * NM + i] = bounce; }
for (const [k, [f, e]] of Object.entries(PAIR)) { const [a, b] = k.split(' '); setPair(a, b, f, e); }
for (const m of Object.values(MATS)) { FLOAT[m.i] = m.float || 0; ANG[m.i] = m.ang || 0; }

// a seeded stream of numbers 0..1 (never Math.random in here: every run looks the same)
export function rng(seed) { let s = (seed >>> 0) || 1; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------------------------------------------------------------- convex hulls
// pts: corners [[x, y, z], ...] (or flat), about the centre of mass. Gives the faces (planes with their corners in order), the edges
// with the two faces that meet there, the volume and the spread of the mass. About 30 microseconds for 12 corners: work it out once
// for each piece and hand it to every body made of it.
export function hullOf(pts) {
  const flat = pts.length && typeof pts[0] === 'number', src = []; for (let i = 0; i < pts.length; i += flat ? 3 : 1) src.push(flat ? [pts[i], pts[i + 1], pts[i + 2]] : [pts[i][0], pts[i][1], pts[i][2]]);
  let size = 0; for (const p of src) size = Math.max(size, Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2]));
  const eps = size * 2e-3 + 1e-9, V = []; for (const p of src) if (!V.some(q => Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]) < eps)) V.push(p);
  const n = V.length, faces = []; if (n < 4) return null;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
    const a = V[i], ux = V[j][0] - a[0], uy = V[j][1] - a[1], uz = V[j][2] - a[2], vx = V[k][0] - a[0], vy = V[k][1] - a[1], vz = V[k][2] - a[2];
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; const l = Math.sqrt(x * x + y * y + z * z); if (l < eps * size * 0.2) continue;
    x /= l; y /= l; z /= l; let d = x * a[0] + y * a[1] + z * a[2], up = 0, dn = 0;
    for (let q = 0; q < n; q++) { const e = x * V[q][0] + y * V[q][1] + z * V[q][2] - d; if (e > eps) up++; else if (e < -eps) dn++; if (up && dn) break; }
    if (up && dn) continue; if (!up && !dn) return null; // (all in one plane: no body)
    if (up) { x = -x; y = -y; z = -z; d = -d; }
    if (faces.some(f => f.x * x + f.y * y + f.z * z > 0.9995 && Math.abs(f.d - d) < eps * 3)) continue;
    faces.push({ x, y, z, d });
  }
  if (faces.length < 4) return null;
  const used = new Int32Array(n).fill(-1), vs = []; let nU = 0;
  for (const f of faces) { // its corners, in order round the outside
    const on = []; for (let q = 0; q < n; q++) if (f.x * V[q][0] + f.y * V[q][1] + f.z * V[q][2] - f.d > -eps * 1.5) on.push(q);
    let ax = 1, ay = 0, az = 0; if (Math.abs(f.x) > 0.8) { ax = 0; ay = 1; } const q = ax * f.x + ay * f.y + az * f.z; ax -= f.x * q; ay -= f.y * q; az -= f.z * q; const l = Math.sqrt(ax * ax + ay * ay + az * az); ax /= l; ay /= l; az /= l;
    const bx = f.y * az - f.z * ay, by = f.z * ax - f.x * az, bz = f.x * ay - f.y * ax, P2 = on.map(i => [V[i][0] * ax + V[i][1] * ay + V[i][2] * az, V[i][0] * bx + V[i][1] * by + V[i][2] * bz, i]);
    P2.sort((p, r) => p[0] - r[0] || p[1] - r[1]); // (a plane hull: corners on a straight side or inside are left out)
    const cr = (o, p, r) => (p[0] - o[0]) * (r[1] - o[1]) - (p[1] - o[1]) * (r[0] - o[0]), half = (L) => { const h = []; for (const p of L) { while (h.length > 1 && cr(h[h.length - 2], h[h.length - 1], p) <= eps * eps) h.pop(); h.push(p); } h.pop(); return h; };
    f.loop = P2.length < 3 ? [] : half(P2).concat(half(P2.slice().reverse())).map(p => p[2]);
    for (const i of f.loop) if (used[i] < 0) { used[i] = nU++; vs.push(V[i]); }
  }
  const F = faces.filter(f => f.loop.length > 2), E = new Map();
  F.forEach((f, i) => f.loop.forEach((a, k) => { const b = f.loop[(k + 1) % f.loop.length], key = Math.min(a, b) * 4096 + Math.max(a, b), e = E.get(key); if (e) { if (e[3] < 0) e[3] = i; } else E.set(key, [a, b, i, -1]); }));
  const v = new Float64Array(vs.length * 3); vs.forEach((p, i) => { v[i * 3] = p[0]; v[i * 3 + 1] = p[1]; v[i * 3 + 2] = p[2]; });
  const fn = new Float64Array(F.length * 4), fs = new Int32Array(F.length + 1), loop = []; F.forEach((f, i) => { fn[i * 4] = f.x; fn[i * 4 + 1] = f.y; fn[i * 4 + 2] = f.z; fn[i * 4 + 3] = f.d; fs[i] = loop.length; for (const a of f.loop) loop.push(used[a]); fs[i + 1] = loop.length; });
  const ed = []; for (const [a, b, i, j] of E.values()) { // (each edge runs so that it points along n1 x n0: the Gauss map test counts on it)
    if (j < 0) continue; const p = F[i], r = F[j], cx = r.y * p.z - r.z * p.y, cy = r.z * p.x - r.x * p.z, cz = r.x * p.y - r.y * p.x; if (cx * cx + cy * cy + cz * cz < 1e-4) continue; // (two faces that are nearly one)
    const w = (V[b][0] - V[a][0]) * cx + (V[b][1] - V[a][1]) * cy + (V[b][2] - V[a][2]) * cz; ed.push(w > 0 ? used[a] : used[b], w > 0 ? used[b] : used[a], i, j); }
  // volume, middle and second moments (the hull as tetrahedra from the body's own origin)
  let vol = 0; const c = [0, 0, 0], M = [0, 0, 0, 0, 0, 0], IX = [[0, 0], [0, 1], [0, 2], [1, 1], [1, 2], [2, 2]];
  for (const f of F) for (let k = 1; k + 1 < f.loop.length; k++) {
    const A = V[f.loop[0]], B = V[f.loop[k]], C = V[f.loop[k + 1]], q = (A[0] * (B[1] * C[2] - B[2] * C[1]) - A[1] * (B[0] * C[2] - B[2] * C[0]) + A[2] * (B[0] * C[1] - B[1] * C[0])) / 6;
    vol += q; const s = [0, 1, 2].map(i => A[i] + B[i] + C[i]); for (let i = 0; i < 3; i++) c[i] += q * s[i] / 4;
    IX.forEach(([i, j], t) => { M[t] += q / 20 * (A[i] * A[j] + B[i] * B[j] + C[i] * C[j] + s[i] * s[j]); });
  }
  if (!(vol > 1e-9)) return null;
  let rad = 0; for (const p of vs) rad = Math.max(rad, Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]));
  const m = M.map(x => x / vol), I = [m[3] + m[5], -m[1], -m[2], m[0] + m[5], -m[4], m[0] + m[3]]; // (the inertia of a mass of 1: xx xy xz yy yz zz)
  return { v, nv: vs.length, fn, nf: F.length, fs, loop: Int32Array.from(loop), ed: Int32Array.from(ed), ne: ed.length / 4, vol, com: c.map(x => x / vol), I, rad };
}
const BOX = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]];
export const boxHull = (hx, hy, hz) => hullOf(BOX.map(p => [p[0] * hx, p[1] * hy, p[2] * hz]));

// the inverse of a symmetric 3 x 3 (xx xy xz yy yz zz)
function inv6(o, a, b, c, d, e, f) {
  const A = d * f - e * e, B = c * e - b * f, C = b * e - c * d, det = a * A + b * B + c * C, k = det ? 1 / det : 0;
  o[0] = A * k; o[1] = B * k; o[2] = C * k; o[3] = (a * f - c * c) * k; o[4] = (b * c - a * e) * k; o[5] = (a * d - b * b) * k; return o;
}

// states of a body
const FREE = 0, AWAKE = 1, ASLEEP = 2, HELD = 3;
const HULL = 0, CAP = 1;
const SS = 20, PS = 8, KS = 16, CS = 28, JS = 100; // numbers a body (solver state, place, constants), a contact, a joint take

// what the caller holds on to
class Body {
  constructor(w, id) { this.world = w; this.id = id; this.hull = null; this.wv = null; this.wn = null; this.data = null; this.hit = null; }
  get awake() { return this.id > 0 && this.world._state(this.id) === AWAKE; }
  get held() { return this.id > 0 && this.world._state(this.id) === HELD; }
  set held(v) { if (this.id > 0 && !this.isFixed) this.world._hold(this, !!v); }
  set rest(v) { if (this.id > 0) this.world._rest(this.id, v); } // the speed below which it counts as lying still
  get gone() { return this.id <= 0; }
}

// o.ground(x, z, y): the height of the ground under a body at height y (y: for whoever has more than one floor there, a bridge); o.water(x, z): the water's surface there, or null; o.gravity; o.seed; o.max: bodies at most
export function createPhys(o = {}) {
  const ground = o.ground || (() => 0), water = o.water || null, G = o.gravity != null ? o.gravity : 70, MAXB = Math.min(16000, o.max || 6000);
  let cap = 256;
  let S = new Float64Array(cap * SS);   // v3 w3 | moved3 turned3 since the step began | 1/m, 1/I (xx xy xz yy yz zz) | -
  let X = new Float64Array(cap * PS);   // place 3, turn 4 (x y z w), -
  let X0 = new Float64Array(cap * PS);  // ... one step ago
  let K = new Float64Array(cap * KS);   // 1/m, 1/I in the body's own frame 6, reach, capsule r, half its length, drag, spin drag, gravity share, mass, wet, how slow it has to be to fall asleep (squared)
  let BB = new Float64Array(cap * 6);
  let EN = new Float64Array(cap * 4);   // a capsule: from its middle to its first end
  let ST = new Uint8Array(cap), TY = new Uint8Array(cap), MT = new Uint8Array(cap), CAT = new Uint16Array(cap), MASK = new Uint16Array(cap), BIT = new Uint8Array(cap);
  let GRP = new Int32Array(cap), SELF = new Int32Array(cap), QT = new Float64Array(cap), UF = new Int32Array(cap), AT = new Int32Array(cap);
  let AW = new Int32Array(cap), nAw = 0;
  const B = [null]; let nB = 1; const freeB = [];
  const wide = (T, A, k) => { const N = new T(cap * k); N.set(A); return N; }, grow = (T, A, k) => { const N = new T(A.length * k); N.set(A); return N; };
  function more() {
    cap *= 2; S = wide(Float64Array, S, SS); X = wide(Float64Array, X, PS); X0 = wide(Float64Array, X0, PS); K = wide(Float64Array, K, KS); BB = wide(Float64Array, BB, 6); EN = wide(Float64Array, EN, 4);
    ST = wide(Uint8Array, ST, 1); TY = wide(Uint8Array, TY, 1); MT = wide(Uint8Array, MT, 1); CAT = wide(Uint16Array, CAT, 1); MASK = wide(Uint16Array, MASK, 1); BIT = wide(Uint8Array, BIT, 1);
    GRP = wide(Int32Array, GRP, 1); SELF = wide(Int32Array, SELF, 1); QT = wide(Float64Array, QT, 1); UF = wide(Int32Array, UF, 1); AT = wide(Int32Array, AT, 1); AW = wide(Int32Array, AW, 1);
  }

  // ---------------------------------------------------------------- the grids: who is near whom
  // Two of them, each a table of buckets with a chained list: `still` keeps the sleeping, held and fixed bodies and changes only when one of
  // them does; `live` is filled again every step
  const NBK = 8192, bucket = (i, j) => ((Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 0) & (NBK - 1);
  // rough: which strips of 2 units the box covers, sixteen that begin again after 32: x in the lower half of the number, z in the upper. Two that share
  // no strip either way are apart, and most in a cell are: one look at one number instead of at two boxes
  const still = { head: new Int32Array(NBK).fill(-1), next: new Int32Array(1024), who: new Int32Array(1024), rough: new Int32Array(1024), n: 0, free: -1, used: null, nu: 0 };
  const live = { head: new Int32Array(NBK).fill(-1), next: new Int32Array(1024), who: new Int32Array(1024), rough: new Int32Array(1024), n: 0, free: -1, used: new Int32Array(1024), nu: 0 };
  const strips = (a, b) => { const i = Math.floor(a / 2), n = Math.floor(b / 2) - i + 1; if (n >= 16) return 0xffff; const m = (1 << n) - 1 << (i & 15); return (m | m >>> 16) & 0xffff; };
  function put(gd, k, b, rough) {
    let e = gd.free; if (e >= 0) gd.free = gd.next[e]; else { e = gd.n++; if (e >= gd.next.length) { gd.next = grow(Int32Array, gd.next, 2); gd.who = grow(Int32Array, gd.who, 2); gd.rough = grow(Int32Array, gd.rough, 2); } }
    gd.next[e] = gd.head[k]; gd.who[e] = b; gd.rough[e] = rough; gd.head[k] = e;
  }
  const cellOf = (v) => Math.floor(v / CELL);
  function stillIn(b) { const q = b * 6, rough = strips(BB[q], BB[q + 3]) | strips(BB[q + 2], BB[q + 5]) << 16; for (let i = cellOf(BB[q]), i1 = cellOf(BB[q + 3]); i <= i1; i++) for (let j = cellOf(BB[q + 2]), j1 = cellOf(BB[q + 5]); j <= j1; j++) put(still, bucket(i, j), b, rough); }
  function stillOut(b) {
    const q = b * 6; for (let i = cellOf(BB[q]), i1 = cellOf(BB[q + 3]); i <= i1; i++) for (let j = cellOf(BB[q + 2]), j1 = cellOf(BB[q + 5]); j <= j1; j++) {
      const k = bucket(i, j); let e = still.head[k], p = -1; while (e >= 0 && still.who[e] !== b) { p = e; e = still.next[e]; }
      if (e >= 0) { if (p < 0) still.head[k] = still.next[e]; else still.next[p] = still.next[e]; still.next[e] = still.free; still.free = e; still.who[e] = 0; }
    }
  }

  // ---------------------------------------------------------------- bodies
  const _i6 = new Float64Array(6);
  function make(d) {
    if (nB - freeB.length > MAXB) return null;
    let id; if (freeB.length) id = freeB.pop(); else { id = nB++; if (id >= cap) more(); }
    const b = new Body(P, id); B[id] = b; b.data = d.data || null; b.hit = d.hit || null; // (hit: told of this body's landings, as onHit is of all)
    const mt = MATS[d.mat || 'stone'] || MATS.stone; MT[id] = mt.i; TY[id] = d.r != null ? CAP : HULL;
    const k = id * KS, x = id * PS; let m = d.mass;
    if (TY[id] === CAP) {
      const r = d.r, h = (d.len || 0) / 2, vol = Math.PI * r * r * (2 * h + 4 / 3 * r); if (!(m > 0)) m = vol * (mt.den || 1);
      // a cylinder with two half balls; the spin about its own length is counted heavier than it is (d.fat): a thin limb would whirl
      const mc = m * (2 * h) / (2 * h + 4 / 3 * r), ms = m - mc, Iy = mc * r * r / 2 + ms * 0.4 * r * r, Ix = mc * (r * r / 4 + h * h / 3) + ms * (0.4 * r * r + h * h + 0.75 * h * r), Iu = Math.max(Iy, Ix * (d.fat != null ? d.fat : 0.35));
      K[k + 1] = 1 / Ix; K[k + 2] = 0; K[k + 3] = 0; K[k + 4] = 1 / Iu; K[k + 5] = 0; K[k + 6] = 1 / Ix; K[k + 7] = h + r; K[k + 8] = r; K[k + 9] = h;
    } else {
      const hu = b.hull = d.hull || (d.pts ? hullOf(d.pts) : null); if (!hu) { ST[id] = FREE; B[id] = null; freeB.push(id); b.id = 0; return null; }
      if (!(m > 0)) m = hu.vol * (mt.den || 1);
      const I = hu.I, t = (I[0] + I[3] + I[5]) / 3 * 0.12; inv6(_i6, I[0] + t, I[1], I[2], I[3] + t, I[4], I[5] + t); // (a plank spins about its length a little slower than it would)
      for (let i = 0; i < 6; i++) K[k + 1 + i] = _i6[i] / m; K[k + 7] = hu.rad; K[k + 8] = 0; K[k + 9] = 0;
      b.wv = new Float64Array(hu.nv * 3); b.wn = new Float64Array(hu.nf * 4);
    }
    K[k] = 1 / m; K[k + 13] = m; K[k + 15] = (d.rest || SLEEP_V) ** 2; K[k + 10] = d.drag != null ? d.drag : 0.04; K[k + 11] = d.spin != null ? d.spin : ANG[mt.i]; K[k + 12] = d.g != null ? d.g : 1; K[k + 14] = 0;
    const p = d.p || [0, 0, 0], q = d.q || [0, 0, 0, 1], v = d.v, w = d.w; X[x] = p[0]; X[x + 1] = p[1]; X[x + 2] = p[2]; X[x + 3] = q[0]; X[x + 4] = q[1]; X[x + 5] = q[2]; X[x + 6] = q[3]; for (let i = 0; i < 7; i++) X0[x + i] = X[x + i];
    const s = id * SS; for (let i = 0; i < SS; i++) S[s + i] = 0; if (v) { S[s] = v[0]; S[s + 1] = v[1]; S[s + 2] = v[2]; } if (w) { S[s + 3] = w[0]; S[s + 4] = w[1]; S[s + 5] = w[2]; }
    CAT[id] = d.cat || 1; MASK[id] = d.mask != null ? d.mask : 0xffff; GRP[id] = d.group || 0; BIT[id] = d.bit || 0; SELF[id] = d.self || 0; QT[id] = 0; AT[id] = -1;
    reach(id); if (d.held || d.fixed) { ST[id] = HELD; b.isFixed = !!d.fixed; stillIn(id); } else { ST[id] = AWAKE; AT[id] = nAw; AW[nAw++] = id; }
    return b;
  }
  // its corners and planes where it stands now, and the box round it
  function reach(id) {
    const x = id * PS, q = id * 6, px = X[x], py = X[x + 1], pz = X[x + 2], a = X[x + 3], b = X[x + 4], c = X[x + 5], w = X[x + 6];
    if (TY[id] === CAP) {
      const k = id * KS, r = K[k + 8], h = K[k + 9], ux = 2 * (a * b - w * c) * h, uy = (1 - 2 * (a * a + c * c)) * h, uz = 2 * (b * c + w * a) * h, ax = Math.abs(ux) + r, ay = Math.abs(uy) + r, az = Math.abs(uz) + r; EN[id * 4] = ux; EN[id * 4 + 1] = uy; EN[id * 4 + 2] = uz;
      BB[q] = px - ax; BB[q + 1] = py - ay; BB[q + 2] = pz - az; BB[q + 3] = px + ax; BB[q + 4] = py + ay; BB[q + 5] = pz + az; return;
    }
    const hu = B[id].hull, v = hu.v, wv = B[id].wv, fn = hu.fn, wn = B[id].wn, n = hu.nv * 3, m = hu.nf * 4;
    const m0 = 1 - 2 * (b * b + c * c), m1 = 2 * (a * b - w * c), m2 = 2 * (a * c + w * b), m3 = 2 * (a * b + w * c), m4 = 1 - 2 * (a * a + c * c), m5 = 2 * (b * c - w * a), m6 = 2 * (a * c - w * b), m7 = 2 * (b * c + w * a), m8 = 1 - 2 * (a * a + b * b);
    let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
    for (let i = 0; i < n; i += 3) {
      const e = v[i], f = v[i + 1], g = v[i + 2], ex = m0 * e + m1 * f + m2 * g + px, ey = m3 * e + m4 * f + m5 * g + py, ez = m6 * e + m7 * f + m8 * g + pz; wv[i] = ex; wv[i + 1] = ey; wv[i + 2] = ez;
      if (ex < x0) x0 = ex; if (ex > x1) x1 = ex; if (ey < y0) y0 = ey; if (ey > y1) y1 = ey; if (ez < z0) z0 = ez; if (ez > z1) z1 = ez;
    }
    for (let i = 0; i < m; i += 4) { const e = fn[i], f = fn[i + 1], g = fn[i + 2], nx = m0 * e + m1 * f + m2 * g, ny = m3 * e + m4 * f + m5 * g, nz = m6 * e + m7 * f + m8 * g; wn[i] = nx; wn[i + 1] = ny; wn[i + 2] = nz; wn[i + 3] = fn[i + 3] + nx * px + ny * py + nz * pz; }
    BB[q] = x0; BB[q + 1] = y0; BB[q + 2] = z0; BB[q + 3] = x1; BB[q + 4] = y1; BB[q + 5] = z1;
  }
  // 1/I as it lies now
  function spinOf(id) {
    const x = id * PS, k = id * KS + 1, s = id * SS + 13, a = X[x + 3], b = X[x + 4], c = X[x + 5], w = X[x + 6];
    const m0 = 1 - 2 * (b * b + c * c), m1 = 2 * (a * b - w * c), m2 = 2 * (a * c + w * b), m3 = 2 * (a * b + w * c), m4 = 1 - 2 * (a * a + c * c), m5 = 2 * (b * c - w * a), m6 = 2 * (a * c - w * b), m7 = 2 * (b * c + w * a), m8 = 1 - 2 * (a * a + b * b);
    const xx = K[k], xy = K[k + 1], xz = K[k + 2], yy = K[k + 3], yz = K[k + 4], zz = K[k + 5];
    const t0 = m0 * xx + m1 * xy + m2 * xz, t1 = m0 * xy + m1 * yy + m2 * yz, t2 = m0 * xz + m1 * yz + m2 * zz, t3 = m3 * xx + m4 * xy + m5 * xz, t4 = m3 * xy + m4 * yy + m5 * yz, t5 = m3 * xz + m4 * yz + m5 * zz, t6 = m6 * xx + m7 * xy + m8 * xz, t7 = m6 * xy + m7 * yy + m8 * yz, t8 = m6 * xz + m7 * yz + m8 * zz;
    S[s] = t0 * m0 + t1 * m1 + t2 * m2; S[s + 1] = t0 * m3 + t1 * m4 + t2 * m5; S[s + 2] = t0 * m6 + t1 * m7 + t2 * m8; S[s + 3] = t3 * m3 + t4 * m4 + t5 * m5; S[s + 4] = t3 * m6 + t4 * m7 + t5 * m8; S[s + 5] = t6 * m6 + t7 * m7 + t8 * m8;
  }
  function awakeOut(id) { const i = AT[id]; if (i < 0) return; const l = AW[--nAw]; AW[i] = l; AT[l] = i; AT[id] = -1; } // (the last one takes its place: the order still follows from what happened)
  // wake a sleeper, and whatever lies on it
  const stack = [];
  function wake(id) {
    if (ST[id] !== ASLEEP) return; stack.push(id);
    while (stack.length) {
      const b = stack.pop(); if (ST[b] !== ASLEEP) continue;
      stillOut(b); ST[b] = AWAKE; QT[b] = 0; AT[b] = nAw; AW[nAw++] = b; const s = b * SS; for (let i = 0; i < 6; i++) S[s + i] = 0; ready(b);
      wakeOver(b); wakeJoined(b);
    }
  }
  // the sleepers that may lie on body b (their box touches its box and they are not below it)
  function wakeOver(b) {
    const q = b * 6, e = 0.4, x0 = BB[q] - e, y0 = BB[q + 1] - e, z0 = BB[q + 2] - e, x1 = BB[q + 3] + e, y1 = BB[q + 4] + e, z1 = BB[q + 5] + e, my = (BB[q + 1] + BB[q + 4]) / 2;
    for (let i = cellOf(x0), i1 = cellOf(x1); i <= i1; i++) for (let j = cellOf(z0), j1 = cellOf(z1); j <= j1; j++) for (let c = still.head[bucket(i, j)]; c >= 0; c = still.next[c]) {
      const t = still.who[c], r = t * 6; if (ST[t] !== ASLEEP || t === b) continue;
      if (BB[r] < x1 && BB[r + 3] > x0 && BB[r + 1] < y1 && BB[r + 4] > y0 && BB[r + 2] < z1 && BB[r + 5] > z0 && (BB[r + 1] + BB[r + 4]) / 2 > my - 0.2) stack.push(t);
    }
  }
  function drain() { while (stack.length) wake(stack.pop()); }
  function sleep(id) { const s = id * SS, x = id * PS; awakeOut(id); ST[id] = ASLEEP; for (let i = 0; i < 12; i++) S[s + i] = 0; for (let i = 0; i < 7; i++) X0[x + i] = X[x + i]; reach(id); stillIn(id); }

  // ---------------------------------------------------------------- joints
  let jcap = 256, JD = new Float64Array(jcap * JS), JA = new Int32Array(jcap), JB = new Int32Array(jcap), JT = new Uint8Array(jcap), jn = 0; const freeJ = [], jOf = new Map(); // (jOf: body -> its joints)
  let LJ = new Int32Array(jcap), LA = new Int32Array(jcap), LB = new Int32Array(jcap), nLJ = 0; // the joints at work this step, and where their two bodies stand in S (0: it does not move)
  const HINGE = 2, BALL = 1;
  // d.a, d.b: bodies; d.at: where they meet (world); the frame of the joint, in the world as the bodies stand now:
  //  hinge (d.hinge: true): d.axis what it turns about; d.ref and d.refB (default ref): the directions on a and on b that are parallel at
  //        angle 0; d.min, d.max (rad): how far b may turn about the axis from there
  //  ball: d.axis the middle of the cone on a; d.ref a direction square to it; d.bone the direction on b that has to stay in the cone, d.refB the
  //        one square to it that measures the twist; d.swing [along ref, along axis x ref] half angles of the cone; d.twist [min, max]
  // d.drag: how stiff it is against turning (a torque limit, in units of inertia x speed); d.hold: { hz, z, t } a pull back to the pose it has now
  // that fades within t seconds (muscles letting go)
  function joint(d) {
    let j; if (freeJ.length) j = freeJ.pop(); else { j = jn++; if (j >= jcap) { jcap *= 2; const a = new Float64Array(jcap * JS); a.set(JD); JD = a; const g2 = (A, T) => { const N = new T(jcap); N.set(A); return N; }; JA = g2(JA, Int32Array); JB = g2(JB, Int32Array); JT = g2(JT, Uint8Array); LJ = g2(LJ, Int32Array); LA = g2(LA, Int32Array); LB = g2(LB, Int32Array); } }
    const a = d.a.id, b = d.b.id, D = JD, e = j * JS; for (let i = 0; i < JS; i++) D[e + i] = 0; JA[j] = a; JB[j] = b; JT[j] = d.hinge ? HINGE : BALL;
    const xa = a * PS, xb = b * PS, back = (x, v, at, t) => { const c = -X[x + 3], f = -X[x + 4], g = -X[x + 5], w = X[x + 6], tx = 2 * (f * v[2] - g * v[1]), ty = 2 * (g * v[0] - c * v[2]), tz = 2 * (c * v[1] - f * v[0]); D[at] = v[0] + w * tx + f * tz - g * ty; D[at + 1] = v[1] + w * ty + g * tx - c * tz; D[at + 2] = v[2] + w * tz + c * ty - f * tx; };
    back(xa, [d.at[0] - X[xa], d.at[1] - X[xa + 1], d.at[2] - X[xa + 2]], e); back(xb, [d.at[0] - X[xb], d.at[1] - X[xb + 1], d.at[2] - X[xb + 2]], e + 3);
    const nz = (v) => { const l = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }, sq = (v, x) => { const k = v[0] * x[0] + v[1] * x[1] + v[2] * x[2]; return nz([v[0] - x[0] * k, v[1] - x[1] * k, v[2] - x[2] * k]); }, cr = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    const ax = nz(d.axis), ay = sq(d.ref, ax), az = cr(ax, ay), bx = d.hinge ? nz(d.axisB || d.axis) : nz(d.bone || d.axis), by = sq(d.refB || d.ref, bx);
    back(xa, ax, e + 6); back(xa, ay, e + 9); back(xa, az, e + 12); back(xb, bx, e + 15); back(xb, by, e + 18);
    const lim = d.hinge ? [d.min, d.max] : (d.twist || [-0.5, 0.5]).slice(), sw = d.swing || [0.6, 0.6], dt3 = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2]; let Ty = Math.tan(Math.min(2.9, sw[0]) / 2), Tz = Math.tan(Math.min(2.9, sw[1]) / 2);
    if (d.fit) { // (it starts outside: a clip bent him further than that. It may stay so far, and goes no further)
      let f = ay; if (!d.hinge) { const k = 1 / (1 + Math.max(-0.98, dt3(ax, bx))), ty = dt3(ay, bx) * k, tz = dt3(az, bx) * k, o = Math.sqrt(ty * ty / (Ty * Ty) + tz * tz / (Tz * Tz)) * 1.01; if (o > 1) { Ty *= o; Tz *= o; } f = [0, 1, 2].map(i => ay[i] - ty * (ax[i] + bx[i])); }
      const now = Math.atan2(dt3(cr(f, by), bx), dt3(f, by)); if (now < lim[0]) lim[0] = now; if (now > lim[1]) lim[1] = now;
    }
    const mid = (lim[0] + lim[1]) / 2, hf = Math.min(3.1, Math.max(0.01, (lim[1] - lim[0]) / 2));
    D[e + 21] = Ty; D[e + 22] = Tz; D[e + 23] = Math.cos(mid); D[e + 24] = Math.sin(mid); D[e + 25] = Math.cos(hf); D[e + 26] = Math.sin(hf);
    D[e + 27] = d.drag || 0;
    if (d.hold) { D[e + 28] = d.hold.hz; D[e + 29] = d.hold.z != null ? d.hold.z : 1; D[e + 30] = D[e + 31] = d.hold.t; } // (31: what is left of it)
    { const p = X[xa + 3], q = X[xa + 4], r = X[xa + 5], w = X[xa + 6], p2 = X[xb + 3], q2 = X[xb + 4], r2 = X[xb + 5], w2 = X[xb + 6]; // b's turn as a sees it now: a* x b
      D[e + 32] = w * p2 - p * w2 - q * r2 + r * q2; D[e + 33] = w * q2 + p * r2 - q * w2 - r * p2; D[e + 34] = w * r2 - p * q2 + q * p2 - r * w2; D[e + 35] = w * w2 + p * p2 + q * q2 + r * r2; }
    brace(a, D[e], D[e + 1], D[e + 2]); brace(b, D[e + 3], D[e + 4], D[e + 5]);
    for (const id of [a, b]) { let l = jOf.get(id); if (!l) jOf.set(id, l = []); l.push(j); }
    return j;
  }
  // what hangs on a body far from its middle turns it as if by a long lever: a small ball with five legs on it would be whirled about by them.
  // So it counts as at least as hard to turn as a bar that reaches out to the joint would be
  function brace(id, x, y, z) {
    if (ST[id] === HELD) return; const r2 = x * x + y * y + z * z, k = id * KS + 1, need = 0.3 * K[id * KS + 13] * r2; if (r2 < 1e-6) return;
    inv6(_i6, K[k], K[k + 1], K[k + 2], K[k + 3], K[k + 4], K[k + 5]); const a = _i6[0], b = _i6[1], c = _i6[2], d = _i6[3], e = _i6[4], f = _i6[5], along = (a * x * x + d * y * y + f * z * z + 2 * (b * x * y + c * x * z + e * y * z)) / r2, m = need - (a + d + f - along) / 2; if (m <= 0) return;
    inv6(_i6, a + m * (1 - x * x / r2), b - m * x * y / r2, c - m * x * z / r2, d + m * (1 - y * y / r2), e - m * y * z / r2, f + m * (1 - z * z / r2)); for (let i = 0; i < 6; i++) K[k + i] = _i6[i];
  }
  function wakeJoined(id) { const l = jOf.get(id); if (l) for (const j of l) { const t = JA[j] === id ? JB[j] : JA[j]; if (ST[t] === ASLEEP) stack.push(t); } }
  function unjoint(j) { if (!JT[j]) return; for (const id of [JA[j], JB[j]]) { const l = jOf.get(id); if (l) { const i = l.indexOf(j); if (i >= 0) l.splice(i, 1); if (!l.length) jOf.delete(id); } } JT[j] = 0; freeJ.push(j); }

  // ---------------------------------------------------------------- contacts
  // C: normal (from a to b) 3, arm on a 3, arm on b 3, gap 1, mass along it 1, two directions across it 6, masses 2, impulses 3 (normal, across),
  // friction, bounce, speed it met at, hardest push, push-out speed, -
  let ccap = 1024, C = new Float64Array(ccap * CS), CI = new Int32Array(ccap * 4), nC = 0, C2 = new Float64Array(ccap * CS), CI2 = new Int32Array(ccap * 4); // CI: a, b (offsets in S), pair, which corner
  // PR: the pairs looked at: key, first contact, how many, kind of the last axis (1 a face of a, 2 of b, 3 edges), which, which other, steps since it was looked for in full, touching
  const PRS = 8; let pcap = 1024, PR = new Int32Array(pcap * PRS), nP = 0, PR2 = new Int32Array(pcap * PRS), nP2 = 0, HK = new Int32Array(4096), hm = 4095;
  function hashPairs() { // last step's pairs, found by key
    if (nP2 * 2 > hm) { hm = (hm + 1) * 2 - 1; while (nP2 * 2 > hm) hm = hm * 2 + 1; HK = new Int32Array(hm + 1); } else HK.fill(0);
    for (let i = 0; i < nP2; i++) { let h = (Math.imul(PR2[i * PRS], 0x9E3779B1) >>> 0) & hm; while (HK[h]) h = (h + 1) & hm; HK[h] = i + 1; }
  }
  function lastPair(key) { let h = (Math.imul(key, 0x9E3779B1) >>> 0) & hm; for (;;) { const i = HK[h]; if (!i) return -1; if (PR2[(i - 1) * PRS] === key) return i - 1; h = (h + 1) & hm; } }
  // the pair being looked at: its number (-1: not written down yet; one that does not touch never is, unless it is two hulls, which remember
  // what held them apart), its key, the numbers and the solver offsets of a and b, its materials
  let curP = 0, oldP = -1, pKey = 0, pIA = 0, pIB = 0, pA = 0, pB = 0, pM = 0;
  function openPair(key) {
    if (nP >= pcap) { pcap *= 2; const a = new Int32Array(pcap * PRS), b = new Int32Array(pcap * PRS); a.set(PR); b.set(PR2); PR = a; PR2 = b; }
    curP = nP++; oldP = lastPair(key); const q = curP * PRS; PR[q] = key; PR[q + 1] = nC; PR[q + 2] = 0; if (oldP >= 0) { const r = oldP * PRS; PR[q + 3] = PR2[r + 3]; PR[q + 4] = PR2[r + 4]; PR[q + 5] = PR2[r + 5]; PR[q + 6] = PR2[r + 6]; } else PR[q + 3] = PR[q + 4] = PR[q + 5] = PR[q + 6] = 0;
  }
  // a contact at (x, y, z), normal n from a to b, `gap` apart (under 0: overlapping): these seven in `tc`; f: which corner it is, the same from step to step
  const tc = new Float64Array(7);
  function touch(f) {
    if (curP < 0) openPair(pKey);
    if (nC >= ccap) { ccap *= 2; const g = (A, T, k) => { const N = new T(ccap * k); N.set(A); return N; }; C = g(C, Float64Array, CS); C2 = g(C2, Float64Array, CS); CI = g(CI, Int32Array, 4); CI2 = g(CI2, Int32Array, 4); }
    const D = C, O = C2, c = nC * CS, i = nC * 4, a = pA, b = pB, s = S, x = tc[0], y = tc[1], z = tc[2], nx = tc[3], ny = tc[4], nz = tc[5]; nC++; PR[curP * PRS + 2]++; CI[i] = a; CI[i + 1] = b; CI[i + 2] = curP; CI[i + 3] = f;
    let ax = 0, ay = 0, az = 0; if (a) { const q = pIA * PS; ax = x - X[q]; ay = y - X[q + 1]; az = z - X[q + 2]; } const r = pIB * PS, bx = x - X[r], by = y - X[r + 1], bz = z - X[r + 2];
    D[c] = nx; D[c + 1] = ny; D[c + 2] = nz; D[c + 3] = ax; D[c + 4] = ay; D[c + 5] = az; D[c + 6] = bx; D[c + 7] = by; D[c + 8] = bz; D[c + 9] = tc[6];
    let vx = s[b] + s[b + 4] * bz - s[b + 5] * by, vy = s[b + 1] + s[b + 5] * bx - s[b + 3] * bz, vz = s[b + 2] + s[b + 3] * by - s[b + 4] * bx; if (a) { vx -= s[a] + s[a + 4] * az - s[a + 5] * ay; vy -= s[a + 1] + s[a + 5] * ax - s[a + 3] * az; vz -= s[a + 2] + s[a + 3] * ay - s[a + 4] * ax; }
    let tx, ty, tz; // the two directions across
    if (Math.abs(nx) > 0.7) { tx = -nz; ty = 0; tz = nx; } else { tx = 0; ty = nz; tz = -ny; } let l = Math.sqrt(tx * tx + ty * ty + tz * tz); tx /= l; ty /= l; tz /= l;
    const ux = ny * tz - nz * ty, uy = nz * tx - nx * tz, uz = nx * ty - ny * tx; D[c + 11] = tx; D[c + 12] = ty; D[c + 13] = tz; D[c + 14] = ux; D[c + 15] = uy; D[c + 16] = uz;
    // the mass that meets there, along each of the three
    const mb = s[b + 12], B0 = s[b + 13], B1 = s[b + 14], B2 = s[b + 15], B3 = s[b + 16], B4 = s[b + 17], B5 = s[b + 18], ma = s[a + 12], A0 = s[a + 13], A1 = s[a + 14], A2 = s[a + 15], A3 = s[a + 16], A4 = s[a + 17], A5 = s[a + 18];
    for (let d = 0; d < 3; d++) {
      const e = d === 0 ? c : c + 8 + d * 3, ex = D[e], ey = D[e + 1], ez = D[e + 2]; let p = by * ez - bz * ey, q = bz * ex - bx * ez, w = bx * ey - by * ex, k = mb + p * (B0 * p + 2 * (B1 * q + B2 * w)) + q * (B3 * q + 2 * B4 * w) + w * w * B5;
      if (a) { p = ay * ez - az * ey; q = az * ex - ax * ez; w = ax * ey - ay * ex; k += ma + p * (A0 * p + 2 * (A1 * q + A2 * w)) + q * (A3 * q + 2 * A4 * w) + w * w * A5; } D[d === 0 ? c + 10 : c + 16 + d] = 1 / k;
    }
    D[c + 22] = FRI[pM]; D[c + 23] = BOU[pM]; D[c + 24] = vx * nx + vy * ny + vz * nz; D[c + 25] = 0; D[c + 26] = a ? 5 : 8; D[c + 19] = D[c + 20] = D[c + 21] = 0;
    if (oldP >= 0) for (let q = PR2[oldP * PRS + 1], e = q + PR2[oldP * PRS + 2]; q < e; q++) if (CI2[q * 4 + 3] === f) { // what it carried a moment ago
      const g = q * CS, l1 = O[g + 20], l2 = O[g + 21], wx = O[g + 11] * l1 + O[g + 14] * l2, wy = O[g + 12] * l1 + O[g + 15] * l2, wz = O[g + 13] * l1 + O[g + 16] * l2;
      D[c + 19] = O[g + 19]; D[c + 20] = wx * tx + wy * ty + wz * tz; D[c + 21] = wx * ux + wy * uy + wz * uz; break; }
  }

  // ---- body against the ground
  const pick = new Float64Array(64 * 5); let nPick = 0; // points to choose from: x y z gap id
  function onGround(id) {
    const q = id * 6, x = id * PS, r = K[id * KS + 7], s = id * SS, px = X[x], pz = X[x + 2], ahead = SPEC + Math.max(0, -S[s + 1]) * STEP;
    const e = Math.min(6, Math.max(1.2, r * 0.6)), py = X[x + 1], g = ground(px, pz, py); if (BB[q + 1] > g + ahead + r * 0.9 + 3) return; // (well over it, however the land slopes)
    const gx = (ground(px + e, pz, py) - ground(px - e, pz, py)) / (2 * e), gz = (ground(px, pz + e, py) - ground(px, pz - e, py)) / (2 * e), l = 1 / Math.sqrt(1 + gx * gx + gz * gz), nx = -gx * l, ny = l, nz = -gz * l;
    pIA = 0; pIB = id; pA = 0; pB = s; pM = MT[id]; pKey = id; curP = -1; // (key: a = 0, the ground)
    if (TY[id] === CAP) {
      const k = id * KS, cr = K[k + 8], h = K[k + 9], ux = EN[id * 4], uy = EN[id * 4 + 1], uz = EN[id * 4 + 2];
      for (let i = 0; i < (h > 0.02 ? 2 : 1); i++) { const f = h > 0.02 ? 1 - 2 * i : 0, cx = px + ux * f, cy = py + uy * f, cz = pz + uz * f, gap = (cy - ground(cx, cz, py)) * ny - cr; if (gap < ahead) { const d = cr + gap / 2; tc[0] = cx - nx * d; tc[1] = cy - ny * d; tc[2] = cz - nz * d; tc[3] = nx; tc[4] = ny; tc[5] = nz; tc[6] = gap; touch(i); } }
    } else {
      openPair(pKey); const v = B[id].wv, n = B[id].hull.nv * 3; nPick = 0;
      for (let i = 0; i < n; i += 3) { const gap = (v[i + 1] - ground(v[i], v[i + 2], py)) * ny; if (gap < ahead && nPick < 64) { const t = nPick++ * 5; pick[t] = v[i] - nx * gap / 2; pick[t + 1] = v[i + 1] - ny * gap / 2; pick[t + 2] = v[i + 2] - nz * gap / 2; pick[t + 3] = gap; pick[t + 4] = i; } }
      few(nx, ny, nz, 6);
    }
  }
  const take = (i, nx, ny, nz) => { const p = pick, t = i * 5; tc[0] = p[t]; tc[1] = p[t + 1]; tc[2] = p[t + 2]; tc[3] = nx; tc[4] = ny; tc[5] = nz; tc[6] = p[t + 3]; touch(p[t + 4]); };
  // of the points found the ones that hold best: the deepest, the furthest from it, the ones widest to either side, and on the ground two more.
  // Whoever carried weight a step ago goes before the others: a stone whose choice changed from step to step would never lie still
  const bore = new Uint8Array(64);
  function few(nx, ny, nz, most) {
    if (nPick <= most) { for (let i = 0; i < nPick; i++) take(i, nx, ny, nz); return; }
    const p = pick; for (let i = 0; i < nPick; i++) { bore[i] = 0; if (oldP >= 0) for (let q = PR2[oldP * PRS + 1], e = q + PR2[oldP * PRS + 2]; q < e; q++) if (CI2[q * 4 + 3] === p[i * 5 + 4]) { if (C2[q * CS + 19] > 0) bore[i] = 1; break; } }
    let a = 0, best = 1e9; for (let i = 0; i < nPick; i++) { const g = p[i * 5 + 3] - bore[i] * 0.06; if (g < best - 1e-3) { best = g; a = i; } }
    let b = -1; best = -1; for (let i = 0; i < nPick; i++) { const dx = p[i * 5] - p[a * 5], dy = p[i * 5 + 1] - p[a * 5 + 1], dz = p[i * 5 + 2] - p[a * 5 + 2], d = (dx * dx + dy * dy + dz * dz) * (1 + bore[i]); if (d > best + 1e-6) { best = d; b = i; } }
    const ex = p[b * 5] - p[a * 5], ey = p[b * 5 + 1] - p[a * 5 + 1], ez = p[b * 5 + 2] - p[a * 5 + 2]; let c = -1, d = -1, hi = 1e-4, lo = -1e-4;
    for (let i = 0; i < nPick; i++) { if (i === a || i === b) continue; const fx = p[i * 5] - p[a * 5], fy = p[i * 5 + 1] - p[a * 5 + 1], fz = p[i * 5 + 2] - p[a * 5 + 2], w = ((ey * fz - ez * fy) * nx + (ez * fx - ex * fz) * ny + (ex * fy - ey * fx) * nz) * (1 + bore[i]); if (w > hi) { hi = w; c = i; } if (w < lo) { lo = w; d = i; } }
    take(a, nx, ny, nz); take(b, nx, ny, nz); if (c >= 0) take(c, nx, ny, nz); if (d >= 0) take(d, nx, ny, nz); if (most <= 4) return;
    for (let k = 4; k < most; k++) { let u = -1; best = 0.02; for (let i = 0; i < nPick; i++) if (i !== a && i !== b && i !== c && i !== d) { const g = p[i * 5 + 3] - bore[i] * 0.06; if (g < best) { best = g; u = i; } } if (u < 0) return; take(u, nx, ny, nz); p[u * 5 + 3] = 9; }
  }

  // ---- hull against hull: the direction in which they overlap least (their faces, then pairs of edges), then the corners of one face cut
  // to the shape of the other
  let sepS = 0, sepF = 0, sepG = 0, sepX = 0, sepY = 0, sepZ = 0;
  function gapAt(wn, f, wv, n) { const o = f * 4, x = wn[o], y = wn[o + 1], z = wn[o + 2]; let m = 1e9; for (let i = 0; i < n; i += 3) { const d = wv[i] * x + wv[i + 1] * y + wv[i + 2] * z; if (d < m) m = d; } return m - wn[o + 3]; }
  function byFaces(a, b, ahead) { // the face of a with b furthest out in front of it
    const wn = a.wn, nf = a.hull.nf, wv = b.wv, n = b.hull.nv * 3; sepS = -1e9; sepF = 0;
    for (let f = 0; f < nf; f++) { const s = gapAt(wn, f, wv, n); if (s > sepS) { sepS = s; sepF = f; if (s > ahead) return; } }
  }
  function byEdges(a, b, xa, ahead) {
    const ea = a.hull.ed, eb = b.hull.ed, na = a.wn, nb = b.wn, va = a.wv, vb = b.wv, nA = ea.length, nBe = eb.length, cx = X[xa], cy = X[xa + 1], cz = X[xa + 2]; sepS = -1e9;
    for (let i = 0; i < nA; i += 4) {
      const p = ea[i] * 3, q = ea[i + 1] * 3, f = ea[i + 2] * 4, g = ea[i + 3] * 4, ux = va[q] - va[p], uy = va[q + 1] - va[p + 1], uz = va[q + 2] - va[p + 2], ax = na[f], ay = na[f + 1], az = na[f + 2], bx = na[g], by = na[g + 1], bz = na[g + 2];
      for (let j = 0; j < nBe; j += 4) {
        const c = eb[j + 2] * 4, d = eb[j + 3] * 4, cba = -(nb[c] * ux + nb[c + 1] * uy + nb[c + 2] * uz), dba = -(nb[d] * ux + nb[d + 1] * uy + nb[d + 2] * uz); if (cba * dba >= 0) continue;
        const r = eb[j] * 3, t = eb[j + 1] * 3, wx = vb[t] - vb[r], wy = vb[t + 1] - vb[r + 1], wz = vb[t + 2] - vb[r + 2], adc = ax * wx + ay * wy + az * wz, bdc = bx * wx + by * wy + bz * wz; if (adc * bdc >= 0 || cba * bdc <= 0) continue;
        let x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx; const l2 = x * x + y * y + z * z; if (l2 < 0.0025 * (ux * ux + uy * uy + uz * uz) * (wx * wx + wy * wy + wz * wz)) continue;
        let l = 1 / Math.sqrt(l2); if (x * (va[p] - cx) + y * (va[p + 1] - cy) + z * (va[p + 2] - cz) < 0) l = -l; x *= l; y *= l; z *= l;
        const s = x * (vb[r] - va[p]) + y * (vb[r + 1] - va[p + 1]) + z * (vb[r + 2] - va[p + 2]); if (s > sepS) { sepS = s; sepF = i; sepG = j; sepX = x; sepY = y; sepZ = z; if (s > ahead) return; }
      }
    }
  }
  const poly = [new Float64Array(64 * 4), new Float64Array(64 * 4)]; // (x y z id)
  // face f of hull r (a if it is a's: turned = false) with the face of the other that looks at it most
  function byFace(r, f, i, ahead, turned) {
    const o = f * 4, rn = r.wn, nx = rn[o], ny = rn[o + 1], nz = rn[o + 2], d0 = rn[o + 3], hr = r.hull, hi = i.hull, inn = i.wn; let g = 0, best = 2;
    for (let k = 0; k < hi.nf; k++) { const w = inn[k * 4] * nx + inn[k * 4 + 1] * ny + inn[k * 4 + 2] * nz; if (w < best) { best = w; g = k; } }
    let P0 = poly[0], P1 = poly[1], n = 0; for (let k = hi.fs[g]; k < hi.fs[g + 1]; k++) { const v = hi.loop[k] * 3, t = n++ * 4; P0[t] = i.wv[v]; P0[t + 1] = i.wv[v + 1]; P0[t + 2] = i.wv[v + 2]; P0[t + 3] = hi.loop[k]; }
    const s0 = hr.fs[f], s1 = hr.fs[f + 1], wv = r.wv;
    for (let k = s0; k < s1 && n; k++) { // cut by each side of the face
      const u = hr.loop[k] * 3, w = hr.loop[k + 1 < s1 ? k + 1 : s0] * 3, ex = wv[w] - wv[u], ey = wv[w + 1] - wv[u + 1], ez = wv[w + 2] - wv[u + 2], sx = ey * nz - ez * ny, sy = ez * nx - ex * nz, sz = ex * ny - ey * nx, sd = sx * wv[u] + sy * wv[u + 1] + sz * wv[u + 2]; let m = 0;
      for (let c = 0; c < n; c++) {
        const p = c * 4, q = (c + 1 < n ? c + 1 : 0) * 4, dp = P0[p] * sx + P0[p + 1] * sy + P0[p + 2] * sz - sd, dq = P0[q] * sx + P0[q + 1] * sy + P0[q + 2] * sz - sd;
        if (dp <= 0) { const t = m++ * 4; P1[t] = P0[p]; P1[t + 1] = P0[p + 1]; P1[t + 2] = P0[p + 2]; P1[t + 3] = P0[p + 3]; }
        if ((dp <= 0) !== (dq <= 0)) { const h = dp / (dp - dq), t = m++ * 4; P1[t] = P0[p] + (P0[q] - P0[p]) * h; P1[t + 1] = P0[p + 1] + (P0[q + 1] - P0[p + 1]) * h; P1[t + 2] = P0[p + 2] + (P0[q + 2] - P0[p + 2]) * h; P1[t + 3] = (k - s0 + 1) * 1024 + (P0[p + 3] & 1023) * 2 + (dp <= 0 ? 1 : 0); }
        if (m > 60) break;
      }
      n = m; const T = P0; P0 = P1; P1 = T;
    }
    nPick = 0; const back = turned ? 1 << 20 : 0;
    for (let c = 0; c < n; c++) { const p = c * 4, gap = P0[p] * nx + P0[p + 1] * ny + P0[p + 2] * nz - d0; if (gap < ahead) { const t = nPick++ * 5; pick[t] = P0[p] - nx * gap / 2; pick[t + 1] = P0[p + 1] - ny * gap / 2; pick[t + 2] = P0[p + 2] - nz * gap / 2; pick[t + 3] = gap; pick[t + 4] = P0[p + 3] + back; } }
    if (!nPick) { // nothing of it lies over this face, by a hair, though they overlap: then the corner that is in deepest carries
      const w = i.wv, m = hi.nv * 3; let g = -0.02, u = -1; for (let c = 0; c < m; c += 3) { const gap = w[c] * nx + w[c + 1] * ny + w[c + 2] * nz - d0; if (gap < g) { g = gap; u = c; } }
      if (u >= 0) { nPick = 1; pick[0] = w[u] - nx * g / 2; pick[1] = w[u + 1] - ny * g / 2; pick[2] = w[u + 2] - nz * g / 2; pick[3] = g; pick[4] = u / 3 + back; }
    }
    if (turned) few(-nx, -ny, -nz, 4); else few(nx, ny, nz, 4);
  }
  function hulls(ia, ib, calm, ahead) {
    const a = B[ia], b = B[ib], q = curP * PRS, kind = PR[q + 3], TOL = 0.06;
    // what held them apart, or bore the weight, a step ago: most of the time it still does
    if (kind === 1 || kind === 2) {
      const r = kind === 1 ? a : b, i = kind === 1 ? b : a, s = gapAt(r.wn, PR[q + 4], i.wv, i.hull.nv * 3); if (s > ahead) return;
      if (calm && PR[q + 6] < 10 && oldP >= 0 && PR2[oldP * PRS + 2] > 0) { PR[q + 6]++; byFace(r, PR[q + 4], i, ahead, kind === 2); return; }
    }
    PR[q + 6] = 0;
    byFaces(a, b, ahead); const sa = sepS, fa = sepF; if (sa > ahead) { PR[q + 3] = 1; PR[q + 4] = fa; return; }
    byFaces(b, a, ahead); const sb = sepS, fb = sepF; if (sb > ahead) { PR[q + 3] = 2; PR[q + 4] = fb; return; }
    if (P.crowd) sepS = -1e9; else byEdges(a, b, ia * PS, ahead); const se = sepS; if (se > ahead) { PR[q + 3] = 3; return; }
    if (se > Math.max(sa, sb) + TOL && se > 0.9 * Math.max(sa, sb)) { // two edges cross
      const ea = a.hull.ed, eb = b.hull.ed, p = ea[sepF] * 3, r = ea[sepF + 1] * 3, s = eb[sepG] * 3, t = eb[sepG + 1] * 3, va = a.wv, vb = b.wv; PR[q + 3] = 3;
      nearest(va[p], va[p + 1], va[p + 2], va[r], va[r + 1], va[r + 2], vb[s], vb[s + 1], vb[s + 2], vb[t], vb[t + 1], vb[t + 2]);
      tc[0] = (nr[0] + nr[3]) / 2; tc[1] = (nr[1] + nr[4]) / 2; tc[2] = (nr[2] + nr[5]) / 2; tc[3] = sepX; tc[4] = sepY; tc[5] = sepZ; tc[6] = se; touch(1 << 21); return;
    }
    const useB = sb > sa + (kind === 2 ? -TOL : TOL); PR[q + 3] = useB ? 2 : 1; PR[q + 4] = useB ? fb : fa;
    if (useB) byFace(b, fb, a, ahead, true); else byFace(a, fa, b, ahead, false);
  }
  // the nearest points of two stretches p-q and r-s: nr = [on the first 3, on the second 3, share along each]
  const nr = new Float64Array(8);
  function nearest(px, py, pz, qx, qy, qz, rx, ry, rz, sx, sy, sz) {
    const ux = qx - px, uy = qy - py, uz = qz - pz, vx = sx - rx, vy = sy - ry, vz = sz - rz, wx = px - rx, wy = py - ry, wz = pz - rz, a = ux * ux + uy * uy + uz * uz, e = vx * vx + vy * vy + vz * vz, f = vx * wx + vy * wy + vz * wz; let s = 0, t = 0;
    if (a <= 1e-9 && e <= 1e-9) { s = t = 0; } else if (a <= 1e-9) { t = Math.min(1, Math.max(0, f / e)); } else { const c = ux * wx + uy * wy + uz * wz; if (e <= 1e-9) s = Math.min(1, Math.max(0, -c / a)); else { const b = ux * vx + uy * vy + uz * vz, d = a * e - b * b; s = d > 1e-9 * a * e ? Math.min(1, Math.max(0, (b * f - c * e) / d)) : 0.5; t = (b * s + f) / e; if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); } } }
    nr[0] = px + ux * s; nr[1] = py + uy * s; nr[2] = pz + uz * s; nr[3] = rx + vx * t; nr[4] = ry + vy * t; nr[5] = rz + vz * t; nr[6] = s; nr[7] = t;
  }
  const seg = new Float64Array(12);
  function ends(id, at) { const x = id * PS, ux = EN[id * 4], uy = EN[id * 4 + 1], uz = EN[id * 4 + 2]; seg[at] = X[x] + ux; seg[at + 1] = X[x + 1] + uy; seg[at + 2] = X[x + 2] + uz; seg[at + 3] = X[x] - ux; seg[at + 4] = X[x + 1] - uy; seg[at + 5] = X[x + 2] - uz; }
  function capsules(ia, ib, ahead) {
    const x = ia * PS, y = ib * PS, i = ia * 4, j = ib * 4, ra = K[ia * KS + 8], rb = K[ib * KS + 8], ex = EN[i], ey = EN[i + 1], ez = EN[i + 2], fx = EN[j], fy = EN[j + 1], fz = EN[j + 2];
    // (the two stretches they are drawn round, and the nearest points of them: nearest(), written out)
    const px = X[x] + ex, py = X[x + 1] + ey, pz = X[x + 2] + ez, rx = X[y] + fx, ry = X[y + 1] + fy, rz = X[y + 2] + fz, ux = X[x] - ex - px, uy = X[x + 1] - ey - py, uz = X[x + 2] - ez - pz, vx = X[y] - fx - rx, vy = X[y + 1] - fy - ry, vz = X[y + 2] - fz - rz, wx = px - rx, wy = py - ry, wz = pz - rz;
    const a = ux * ux + uy * uy + uz * uz, e = vx * vx + vy * vy + vz * vz, f = vx * wx + vy * wy + vz * wz; let s = 0, t = 0;
    if (a <= 1e-9) { if (e > 1e-9) t = Math.min(1, Math.max(0, f / e)); } else { const c = ux * wx + uy * wy + uz * wz; if (e <= 1e-9) s = Math.min(1, Math.max(0, -c / a)); else { const b = ux * vx + uy * vy + uz * vz, d = a * e - b * b; s = d > 1e-9 * a * e ? Math.min(1, Math.max(0, (b * f - c * e) / d)) : 0.5; t = (b * s + f) / e; if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); } } }
    const sx = px + ux * s, sy = py + uy * s, sz = pz + uz * s; let nx = rx + vx * t - sx, ny = ry + vy * t - sy, nz = rz + vz * t - sz, d = Math.sqrt(nx * nx + ny * ny + nz * nz); const gap = d - ra - rb; if (gap > ahead) return;
    if (d < 1e-6) { nx = 0; ny = 1; nz = 0; d = 1; } nx /= d; ny /= d; nz /= d; tc[3] = nx; tc[4] = ny; tc[5] = nz;
    const ha = K[ia * KS + 9], hb = K[ib * KS + 9], g = seg, w = ux * vx + uy * vy + uz * vz;
    if (ha > 0.3 && hb > 0.3 && w * w > 0.9 * a * e) { // side by side: held at both ends of the shorter one
      const short = ha < hb ? 0 : 6, o = short ? 0 : 6; let got = 0; ends(ia, 0); ends(ib, 6);
      for (let i = 0; i < 2; i++) { const e = short + i * 3; nearest(g[e], g[e + 1], g[e + 2], g[e], g[e + 1], g[e + 2], g[o], g[o + 1], g[o + 2], g[o + 3], g[o + 4], g[o + 5]); const s = short ? -1 : 1, qx = (nr[3] - nr[0]) * s, qy = (nr[4] - nr[1]) * s, qz = (nr[5] - nr[2]) * s, gp = qx * nx + qy * ny + qz * nz - ra - rb; if (gp < ahead) { got++; const bx = short ? nr[3] : nr[0], by = short ? nr[4] : nr[1], bz = short ? nr[5] : nr[2], m = ra + gp / 2; tc[0] = bx + nx * m; tc[1] = by + ny * m; tc[2] = bz + nz * m; tc[6] = gp; touch(i + 1); } }
      if (got) return;
    }
    const m = ra + gap / 2; tc[0] = sx + nx * m; tc[1] = sy + ny * m; tc[2] = sz + nz * m; tc[6] = gap; touch(0);
  }
  // a capsule against a hull: its two ends and the place between them that comes nearest, each against the plane it is least deep behind
  // flip: the hull is body b of the pair, so the normal (out of the hull, toward the capsule) runs from b to a
  function capHull(ic, ih, flip, ahead) {
    const h = B[ih], wn = h.wn, nf = h.hull.nf, r = K[ic * KS + 8], hl = K[ic * KS + 9], x = ih * PS; ends(ic, 0); const g = seg; let tm = 0.5;
    if (hl > 0.3) { const ux = g[3] - g[0], uy = g[4] - g[1], uz = g[5] - g[2]; tm = ((X[x] - g[0]) * ux + (X[x + 1] - g[1]) * uy + (X[x + 2] - g[2]) * uz) / (ux * ux + uy * uy + uz * uz); }
    for (let i = 0; i < (hl > 0.3 ? 3 : 1); i++) {
      const t = hl > 0.3 ? (i < 2 ? i : tm) : 0.5; if (i === 2 && (t < 0.15 || t > 0.85)) break; const cx = g[0] + (g[3] - g[0]) * t, cy = g[1] + (g[4] - g[1]) * t, cz = g[2] + (g[5] - g[2]) * t; let s = -1e9, f = 0;
      for (let k = 0; k < nf; k++) { const o = k * 4, d = wn[o] * cx + wn[o + 1] * cy + wn[o + 2] * cz - wn[o + 3]; if (d > s) { s = d; f = k; if (s > r + ahead) break; } }
      const gap = s - r; if (gap > ahead) continue; const o = f * 4, nx = wn[o], ny = wn[o + 1], nz = wn[o + 2], m = r + gap / 2, k = flip ? -1 : 1; tc[0] = cx - nx * m; tc[1] = cy - ny * m; tc[2] = cz - nz * m; tc[3] = nx * k; tc[4] = ny * k; tc[5] = nz * k; tc[6] = gap; touch(i);
    }
  }

  // two bodies whose boxes touch; i is awake, j awake or not (then it counts as fixed, unless it is hit so hard that it has to wake: true)
  function meet(i, j) {
    if (!(GRP[i] && GRP[i] === GRP[j]) && (!(MASK[i] & CAT[j]) || !(MASK[j] & CAT[i]))) return false; // (two of one group: pairs() has looked)
    const both = ST[j] === AWAKE, a = both && i < j ? i : j, b = a === i ? j : i, s = S, sa = a * SS, sb = b * SS, dvx = s[sb] - s[sa], dvy = s[sb + 1] - s[sa + 1], dvz = s[sb + 2] - s[sa + 2], v = Math.sqrt(dvx * dvx + dvy * dvy + dvz * dvz), ahead = Math.min(3, SPEC + v * STEP), n0 = nC; // (the one that does not move is a)
    const ra = K[a * KS + 7], rb = K[b * KS + 7]; pIA = a; pIB = b; pA = both ? sa : 0; pB = sb; pM = MT[a] * NM + MT[b]; pKey = a * 32768 + b; curP = oldP = -1;
    if (TY[a] === CAP && TY[b] === CAP) { const x = a * PS, y = b * PS, dx = X[x] - X[y], dy = X[x + 1] - X[y + 1], dz = X[x + 2] - X[y + 2], far = ra + rb + ahead + 1e-6; if (dx * dx + dy * dy + dz * dz > far * far) return false; capsules(a, b, ahead); }
    else if (TY[a] === CAP) capHull(a, b, true, ahead); else if (TY[b] === CAP) capHull(b, a, false, ahead);
    else { openPair(pKey); const wa = Math.sqrt(s[sa + 3] * s[sa + 3] + s[sa + 4] * s[sa + 4] + s[sa + 5] * s[sa + 5]), wb = Math.sqrt(s[sb + 3] * s[sb + 3] + s[sb + 4] * s[sb + 4] + s[sb + 5] * s[sb + 5]); hulls(a, b, (v + wa * ra + wb * rb) * STEP < 0.08, ahead); }
    if (ST[j] === ASLEEP && nC > n0) { const m = K[i * KS + 13], k = m / (m + K[j * KS + 13]); for (let c = n0; c < nC; c++) if (-C[c * CS + 24] * k > WAKE_DV) { jolt(i, j, m * -C[c * CS + 24]); return true; } }
    return false;
  }
  // a blow of so much (mass x speed) from i on the sleeper j: it wakes, and as much of what it touches as the blow can set moving
  const line = [];
  function jolt(i, j, blow) {
    const x = i * PS, far = K[i * KS + 7] * 2 + 14, px = X[x], py = X[x + 1], pz = X[x + 2]; let left = blow / WAKE_DV, n = 0; line.length = 0; line.push(j);
    for (let h = 0; h < line.length && left > 0 && n < 60; h++) {
      const b = line[h]; if (ST[b] !== ASLEEP) continue; left -= K[b * KS + 13]; n++; const q = b * 6, e = 0.3, x0 = BB[q] - e, y0 = BB[q + 1] - e, z0 = BB[q + 2] - e, x1 = BB[q + 3] + e, y1 = BB[q + 4] + e, z1 = BB[q + 5] + e;
      if (line.length < 240) for (let ci = cellOf(x0), i1 = cellOf(x1); ci <= i1; ci++) for (let cj = cellOf(z0), j1 = cellOf(z1); cj <= j1; cj++) for (let c = still.head[bucket(ci, cj)]; c >= 0; c = still.next[c]) {
        const t = still.who[c], r = t * 6, y = t * PS; if (ST[t] === ASLEEP && t !== b && BB[r] < x1 && BB[r + 3] > x0 && BB[r + 1] < y1 && BB[r + 4] > y0 && BB[r + 2] < z1 && BB[r + 5] > z0 && Math.abs(X[y] - px) < far && Math.abs(X[y + 1] - py) < far && Math.abs(X[y + 2] - pz) < far && !line.includes(t)) line.push(t);
      }
      wake(b);
    }
  }
  function pairs() {
    // the live grid, filled as we go: each pair of awake bodies turns up once, in the cell where their overlap begins
    const hd = live.head, box = BB; for (let i = 0; i < live.nu; i++) hd[live.used[i]] = -1; live.nu = 0; live.n = 0;
    for (let k = 0; k < nAw; k++) { // (whoever is woken on the way joins the end of the queue)
      const i = AW[k], q = i * 6, s = i * SS, vx = S[s] * STEP, vy = S[s + 1] * STEP, vz = S[s + 2] * STEP, m = SPEC / 2 + 0.02, gi = GRP[i], si = SELF[i]; let nn = 0;
      const x0 = box[q] += Math.min(0, vx) - m, y0 = box[q + 1] += Math.min(0, vy) - m, z0 = box[q + 2] += Math.min(0, vz) - m, x1 = box[q + 3] += Math.max(0, vx) + m, y1 = box[q + 4] += Math.max(0, vy) + m, z1 = box[q + 5] += Math.max(0, vz) + m, rough = strips(x0, x1) | strips(z0, z1) << 16;
      for (let ci = cellOf(x0), i1 = cellOf(x1); ci <= i1; ci++) for (let cj = cellOf(z0), j1 = cellOf(z1); cj <= j1; cj++) {
        const bk = bucket(ci, cj); let next = live.next, who = live.who, rg = live.rough;
        for (let e = hd[bk]; e >= 0; e = next[e]) {
          const g = rough & rg[e]; if (((g & 0xffff) - 1 | (g >>> 16) - 1) < 0) continue; const j = who[e]; if (gi && GRP[j] === gi && !((si >>> BIT[j]) & 1)) continue;
          const r = j * 6; if (box[r] < x1 && box[r + 3] > x0 && box[r + 1] < y1 && box[r + 4] > y0 && box[r + 2] < z1 && box[r + 5] > z0 && j !== i && cellOf(Math.max(x0, box[r])) === ci && cellOf(Math.max(z0, box[r + 2])) === cj) meet(i, j);
        }
        next = still.next; who = still.who; rg = still.rough;
        for (let e = still.head[bk]; e >= 0; e = next[e]) {
          const g = rough & rg[e]; if (((g & 0xffff) - 1 | (g >>> 16) - 1) < 0) continue; const j = who[e]; if (gi && GRP[j] === gi && !((si >>> BIT[j]) & 1)) continue;
          const r = j * 6; if (box[r] < x1 && box[r + 3] > x0 && box[r + 1] < y1 && box[r + 4] > y0 && box[r + 2] < z1 && box[r + 5] > z0 && cellOf(Math.max(x0, box[r])) === ci && cellOf(Math.max(z0, box[r + 2])) === cj) { if (nn >= near.length) near = grow(Int32Array, near, 2); near[nn++] = j; }
        }
        if (hd[bk] < 0) { if (live.nu >= live.used.length) live.used = grow(Int32Array, live.used, 2); live.used[live.nu++] = bk; } put(live, bk, i, rough);
      }
      if (nn) { const c0 = nC, p0 = nP; for (let n = 0; n < nn; n++) if (ST[near[n]] !== AWAKE && meet(i, near[n])) { nC = c0; nP = p0; n = -1; } } // (one woke: again, with those that still sleep)
    }
  }
  let near = new Int32Array(64);

  // ---------------------------------------------------------------- the solver
  // Every contact and every joint is gone through eight times a step or more, a hundred thousand sums each time in a big battle. So these are
  // written out in full: the speeds of the two bodies are taken out of S once, worked on as plain numbers and put back once, and nothing is
  // handed to a helper (numbers handed over are wrapped up as objects, and that alone was half the time). Body 0 is all zeros: whoever does not
  // move takes part like any other and is only never written back
  function warmContacts() {
    const c = C, s = S, ci = CI, m = nC; for (let i = 0, o = 0, q = 0; i < m; i++, o += CS, q += 4) {
      const n = c[o + 19]; if (!n) continue; const a = ci[q], b = ci[q + 1], t = c[o + 20], u = c[o + 21];
      const px = c[o] * n + c[o + 11] * t + c[o + 14] * u, py = c[o + 1] * n + c[o + 12] * t + c[o + 15] * u, pz = c[o + 2] * n + c[o + 13] * t + c[o + 16] * u;
      { const rx = c[o + 6], ry = c[o + 7], rz = c[o + 8], x = ry * pz - rz * py, y = rz * px - rx * pz, z = rx * py - ry * px, k = s[b + 12], I1 = s[b + 14], I2 = s[b + 15], I4 = s[b + 17];
        s[b] += px * k; s[b + 1] += py * k; s[b + 2] += pz * k; s[b + 3] += s[b + 13] * x + I1 * y + I2 * z; s[b + 4] += I1 * x + s[b + 16] * y + I4 * z; s[b + 5] += I2 * x + I4 * y + s[b + 18] * z; }
      if (a) { const rx = c[o + 3], ry = c[o + 4], rz = c[o + 5], x = ry * pz - rz * py, y = rz * px - rx * pz, z = rx * py - ry * px, k = s[a + 12], I1 = s[a + 14], I2 = s[a + 15], I4 = s[a + 17];
        s[a] -= px * k; s[a + 1] -= py * k; s[a + 2] -= pz * k; s[a + 3] -= s[a + 13] * x + I1 * y + I2 * z; s[a + 4] -= I1 * x + s[a + 16] * y + I4 * z; s[a + 5] -= I2 * x + I4 * y + s[a + 18] * z; }
    }
  }
  function push(s, a, b, c, o, px, py, pz) {
    let rx = c[o + 6], ry = c[o + 7], rz = c[o + 8], x = ry * pz - rz * py, y = rz * px - rx * pz, z = rx * py - ry * px, m = s[b + 12];
    s[b] += px * m; s[b + 1] += py * m; s[b + 2] += pz * m; s[b + 3] += s[b + 13] * x + s[b + 14] * y + s[b + 15] * z; s[b + 4] += s[b + 14] * x + s[b + 16] * y + s[b + 17] * z; s[b + 5] += s[b + 15] * x + s[b + 17] * y + s[b + 18] * z;
    if (a) { rx = c[o + 3]; ry = c[o + 4]; rz = c[o + 5]; x = ry * pz - rz * py; y = rz * px - rx * pz; z = rx * py - ry * px; m = s[a + 12]; s[a] -= px * m; s[a + 1] -= py * m; s[a + 2] -= pz * m; s[a + 3] -= s[a + 13] * x + s[a + 14] * y + s[a + 15] * z; s[a + 4] -= s[a + 14] * x + s[a + 16] * y + s[a + 17] * z; s[a + 5] -= s[a + 15] * x + s[a + 17] * y + s[a + 18] * z; }
  }
  // bias: take back what overlaps (the first pass of a quarter step); without it: only no closing speed (the second)
  function solveContacts(bias) {
    const c = C, s = S, ci = CI, m = nC, ih = IH;
    for (let i = 0, o = 0, q = 0; i < m; i++, o += CS, q += 4) {
      const a = ci[q], b = ci[q + 1], nx = c[o], ny = c[o + 1], nz = c[o + 2], bx = c[o + 6], by = c[o + 7], bz = c[o + 8]; let b0 = s[b], b1 = s[b + 1], b2 = s[b + 2], b3 = s[b + 3], b4 = s[b + 4], b5 = s[b + 5];
      let vx = b0 + b4 * bz - b5 * by, vy = b1 + b5 * bx - b3 * bz, vz = b2 + b3 * by - b4 * bx; const t3 = s[b + 9], t4 = s[b + 10], t5 = s[b + 11]; let gap = c[o + 9] + nx * (s[b + 6] + t4 * bz - t5 * by) + ny * (s[b + 7] + t5 * bx - t3 * bz) + nz * (s[b + 8] + t3 * by - t4 * bx);
      const l0 = c[o + 19], t0 = c[o + 20], u0 = c[o + 21];
      if (!a) { // against what does not move: the ground, a sleeper
        let e = 0, mk = 1, ik = 0; if (gap > 0) e = gap * ih; else if (bias) { e = Math.max(GR_ * Math.min(0, gap + SLOP), -c[o + 26]); mk = GM; ik = GI; }
        let l = l0 - c[o + 10] * mk * (vx * nx + vy * ny + vz * nz + e) - ik * l0; if (l < 0) l = 0; const dn = l - l0; if (!dn && l === 0 && t0 === 0 && u0 === 0) continue;
        c[o + 19] = l; if (l > c[o + 25]) c[o + 25] = l; const mb = s[b + 12], B0 = s[b + 13], B1 = s[b + 14], B2 = s[b + 15], B3 = s[b + 16], B4 = s[b + 17], B5 = s[b + 18];
        if (dn) { const px = nx * dn, py = ny * dn, pz = nz * dn, x = by * pz - bz * py, y = bz * px - bx * pz, z = bx * py - by * px; b0 += px * mb; b1 += py * mb; b2 += pz * mb; b3 += B0 * x + B1 * y + B2 * z; b4 += B1 * x + B3 * y + B4 * z; b5 += B2 * x + B4 * y + B5 * z; vx = b0 + b4 * bz - b5 * by; vy = b1 + b5 * bx - b3 * bz; vz = b2 + b3 * by - b4 * bx; }
        if (l !== 0 || t0 !== 0 || u0 !== 0) {
          const tx = c[o + 11], ty = c[o + 12], tz = c[o + 13], ux = c[o + 14], uy = c[o + 15], uz = c[o + 16]; let t = t0 - c[o + 17] * (vx * tx + vy * ty + vz * tz), u = u0 - c[o + 18] * (vx * ux + vy * uy + vz * uz); const f = c[o + 22] * l, w = t * t + u * u; if (w > f * f) { const k = f / Math.sqrt(w); t *= k; u *= k; }
          c[o + 20] = t; c[o + 21] = u; t -= t0; u -= u0; const px = tx * t + ux * u, py = ty * t + uy * u, pz = tz * t + uz * u, x = by * pz - bz * py, y = bz * px - bx * pz, z = bx * py - by * px; b0 += px * mb; b1 += py * mb; b2 += pz * mb; b3 += B0 * x + B1 * y + B2 * z; b4 += B1 * x + B3 * y + B4 * z; b5 += B2 * x + B4 * y + B5 * z;
        }
        s[b] = b0; s[b + 1] = b1; s[b + 2] = b2; s[b + 3] = b3; s[b + 4] = b4; s[b + 5] = b5; continue;
      }
      const ax = c[o + 3], ay = c[o + 4], az = c[o + 5]; let a0 = s[a], a1 = s[a + 1], a2 = s[a + 2], a3 = s[a + 3], a4 = s[a + 4], a5 = s[a + 5]; vx -= a0 + a4 * az - a5 * ay; vy -= a1 + a5 * ax - a3 * az; vz -= a2 + a3 * ay - a4 * ax;
      { const r3 = s[a + 9], r4 = s[a + 10], r5 = s[a + 11]; gap -= nx * (s[a + 6] + r4 * az - r5 * ay) + ny * (s[a + 7] + r5 * ax - r3 * az) + nz * (s[a + 8] + r3 * ay - r4 * ax); }
      let e = 0, mk = 1, ik = 0; if (gap > 0) e = gap * ih; else if (bias) { e = Math.max(CR * Math.min(0, gap + SLOP), -c[o + 26]); mk = CM; ik = CI_; }
      let l = l0 - c[o + 10] * mk * (vx * nx + vy * ny + vz * nz + e) - ik * l0; if (l < 0) l = 0; const dn = l - l0; if (!dn && l === 0 && t0 === 0 && u0 === 0) continue;
      c[o + 19] = l; if (l > c[o + 25]) c[o + 25] = l; const mb = s[b + 12], B0 = s[b + 13], B1 = s[b + 14], B2 = s[b + 15], B3 = s[b + 16], B4 = s[b + 17], B5 = s[b + 18], ma = s[a + 12], A0 = s[a + 13], A1 = s[a + 14], A2 = s[a + 15], A3 = s[a + 16], A4 = s[a + 17], A5 = s[a + 18];
      if (dn) {
        const px = nx * dn, py = ny * dn, pz = nz * dn; let x = by * pz - bz * py, y = bz * px - bx * pz, z = bx * py - by * px; b0 += px * mb; b1 += py * mb; b2 += pz * mb; b3 += B0 * x + B1 * y + B2 * z; b4 += B1 * x + B3 * y + B4 * z; b5 += B2 * x + B4 * y + B5 * z;
        x = ay * pz - az * py; y = az * px - ax * pz; z = ax * py - ay * px; a0 -= px * ma; a1 -= py * ma; a2 -= pz * ma; a3 -= A0 * x + A1 * y + A2 * z; a4 -= A1 * x + A3 * y + A4 * z; a5 -= A2 * x + A4 * y + A5 * z;
        vx = b0 + b4 * bz - b5 * by; vy = b1 + b5 * bx - b3 * bz; vz = b2 + b3 * by - b4 * bx; vx -= a0 + a4 * az - a5 * ay; vy -= a1 + a5 * ax - a3 * az; vz -= a2 + a3 * ay - a4 * ax;
      }
      if (l !== 0 || t0 !== 0 || u0 !== 0) {
        const tx = c[o + 11], ty = c[o + 12], tz = c[o + 13], ux = c[o + 14], uy = c[o + 15], uz = c[o + 16]; let t = t0 - c[o + 17] * (vx * tx + vy * ty + vz * tz), u = u0 - c[o + 18] * (vx * ux + vy * uy + vz * uz); const f = c[o + 22] * l, w = t * t + u * u; if (w > f * f) { const k = f / Math.sqrt(w); t *= k; u *= k; }
        c[o + 20] = t; c[o + 21] = u; t -= t0; u -= u0; const px = tx * t + ux * u, py = ty * t + uy * u, pz = tz * t + uz * u; let x = by * pz - bz * py, y = bz * px - bx * pz, z = bx * py - by * px; b0 += px * mb; b1 += py * mb; b2 += pz * mb; b3 += B0 * x + B1 * y + B2 * z; b4 += B1 * x + B3 * y + B4 * z; b5 += B2 * x + B4 * y + B5 * z;
        x = ay * pz - az * py; y = az * px - ax * pz; z = ax * py - ay * px; a0 -= px * ma; a1 -= py * ma; a2 -= pz * ma; a3 -= A0 * x + A1 * y + A2 * z; a4 -= A1 * x + A3 * y + A4 * z; a5 -= A2 * x + A4 * y + A5 * z;
      }
      s[b] = b0; s[b + 1] = b1; s[b + 2] = b2; s[b + 3] = b3; s[b + 4] = b4; s[b + 5] = b5; s[a] = a0; s[a + 1] = a1; s[a + 2] = a2; s[a + 3] = a3; s[a + 4] = a4; s[a + 5] = a5;
    }
  }
  function bounce() {
    const c = C, s = S; for (let i = 0, o = 0, q = 0; i < nC; i++, o += CS, q += 4) {
      const v0 = c[o + 24]; if (v0 > -BOUNCE_V || c[o + 25] === 0 || c[o + 23] === 0) continue; const a = CI[q], b = CI[q + 1], nx = c[o], ny = c[o + 1], nz = c[o + 2], bx = c[o + 6], by = c[o + 7], bz = c[o + 8];
      let v = nx * (s[b] + s[b + 4] * bz - s[b + 5] * by) + ny * (s[b + 1] + s[b + 5] * bx - s[b + 3] * bz) + nz * (s[b + 2] + s[b + 3] * by - s[b + 4] * bx); if (a) { const ax = c[o + 3], ay = c[o + 4], az = c[o + 5]; v -= nx * (s[a] + s[a + 4] * az - s[a + 5] * ay) + ny * (s[a + 1] + s[a + 5] * ax - s[a + 3] * az) + nz * (s[a + 2] + s[a + 3] * ay - s[a + 4] * ax); }
      const l0 = c[o + 19], l = Math.max(0, l0 - c[o + 10] * (v + c[o + 23] * v0)); c[o + 19] = l; push(s, a, b, c, o, nx * (l - l0), ny * (l - l0), nz * (l - l0));
    }
  }

  // ---- joints. Working numbers of a joint, from 36 on: 36 the soft pull: how fast it closes what is off, how much of its mass counts, how much
  // of what it gave before it keeps (measure() works them out once a step) | 40 arm a, 43 arm b, 46 1/K of the point 6, 52 the point's impulse 3, 55 its error at the start
  // of the step's quarter 3 | 58 1/K of the turn 6, 64 the drag's impulse 3, 67 the pull back to the pose: error 3 | 70 the swing (or a hinge's
  // stop): axis 3, how far off, mass, impulse | 76 the twist: the same | 82 a hinge's two directions 6, masses 2, impulses 2, errors 2 | 94 soft pull:
  // strength | 96 how far the two had turned against each other when all this was measured 3
  function prepJoints() { nLJ = 0; for (let j = 0; j < jn; j++) if (JT[j]) { const a = ST[JA[j]] === AWAKE ? JA[j] * SS : 0, b = ST[JB[j]] === AWAKE ? JB[j] * SS : 0; if (!a && !b) continue; LA[nLJ] = a; LB[nLJ] = b; LJ[nLJ++] = j; measure(j, a, b, STEP); } }
  function quick() { const D = JD, s = S, n = nLJ; for (let k = 0; k < n; k++) { const j = LJ[k], e = j * JS, a = LA[k], b = LB[k], x = s[b + 3] - s[a + 3], y = s[b + 4] - s[a + 4], z = s[b + 5] - s[a + 5]; if (x * x + y * y + z * z > 49 || D[e + 75] > 0 || D[e + 81] > 0) measure(j, a, b, 0); } } // (a limb that whirls, or lies against a stop, is measured again in every quarter step)
  function measure(j, a, b, dt) {
    const D = JD, s = S, P = X, e = j * JS, xa = JA[j] * PS, xb = JB[j] * PS; D[e + 96] = s[b + 9] - s[a + 9]; D[e + 97] = s[b + 10] - s[a + 10]; D[e + 98] = s[b + 11] - s[a + 11];
    // the axes as they stand: a vector v turned by a quaternion (p q r w) is v + w t + (p q r) x t, with t = 2 (p q r) x v
    const p = P[xa + 3], q = P[xa + 4], r = P[xa + 5], w = P[xa + 6], p2 = P[xb + 3], q2 = P[xb + 4], r2 = P[xb + 5], w2 = P[xb + 6]; let vx = D[e + 6], vy = D[e + 7], vz = D[e + 8], tx = 2 * (q * vz - r * vy), ty = 2 * (r * vx - p * vz), tz = 2 * (p * vy - q * vx);
    const cx = vx + w * tx + q * tz - r * ty, cy = vy + w * ty + r * tx - p * tz, cz = vz + w * tz + p * ty - q * tx; vx = D[e + 9]; vy = D[e + 10]; vz = D[e + 11]; tx = 2 * (q * vz - r * vy); ty = 2 * (r * vx - p * vz); tz = 2 * (p * vy - q * vx);
    const rx = vx + w * tx + q * tz - r * ty, ry = vy + w * ty + r * tx - p * tz, rz = vz + w * tz + p * ty - q * tx; vx = D[e + 15]; vy = D[e + 16]; vz = D[e + 17]; tx = 2 * (q2 * vz - r2 * vy); ty = 2 * (r2 * vx - p2 * vz); tz = 2 * (p2 * vy - q2 * vx);
    const bx = vx + w2 * tx + q2 * tz - r2 * ty, by = vy + w2 * ty + r2 * tx - p2 * tz, bz = vz + w2 * tz + p2 * ty - q2 * tx; vx = D[e + 18]; vy = D[e + 19]; vz = D[e + 20]; tx = 2 * (q2 * vz - r2 * vy); ty = 2 * (r2 * vx - p2 * vz); tz = 2 * (p2 * vy - q2 * vx);
    const qx = vx + w2 * tx + q2 * tz - r2 * ty, qy = vy + w2 * ty + r2 * tx - p2 * tz, qz = vz + w2 * tz + p2 * ty - q2 * tx;
    const I0 = s[a + 13] + s[b + 13], I1 = s[a + 14] + s[b + 14], I2 = s[a + 15] + s[b + 15], I3 = s[a + 16] + s[b + 16], I4 = s[a + 17] + s[b + 17], I5 = s[a + 18] + s[b + 18]; // (how easily the two turn against each other)
    { const A = I3 * I5 - I4 * I4, B = I2 * I4 - I1 * I5, C = I1 * I4 - I2 * I3, det = I0 * A + I1 * B + I2 * C, k = det ? 1 / det : 0; D[e + 58] = A * k; D[e + 59] = B * k; D[e + 60] = C * k; D[e + 61] = (I0 * I5 - I2 * I2) * k; D[e + 62] = (I1 * I2 - I0 * I4) * k; D[e + 63] = (I0 * I3 - I1 * I1) * k; }
    const oldS = D[e + 75], oldT = D[e + 81]; D[e + 74] = 0; D[e + 80] = 0; D[e + 75] = 0; D[e + 81] = 0; let c, n, sx, sy, sz;
    if (JT[j] === HINGE) {
      // the two directions square to the axis in which it must not tip
      const ux = ry * cz - rz * cy, uy = rz * cx - rx * cz, uz = rx * cy - ry * cx, ex = cy * bz - cz * by, ey = cz * bx - cx * bz, ez = cx * by - cy * bx;
      D[e + 82] = rx; D[e + 83] = ry; D[e + 84] = rz; D[e + 85] = ux; D[e + 86] = uy; D[e + 87] = uz; D[e + 88] = 1 / (rx * (I0 * rx + 2 * (I1 * ry + I2 * rz)) + ry * (I3 * ry + 2 * I4 * rz) + rz * rz * I5); D[e + 89] = 1 / (ux * (I0 * ux + 2 * (I1 * uy + I2 * uz)) + uy * (I3 * uy + 2 * I4 * uz) + uz * uz * I5); D[e + 92] = ex * rx + ey * ry + ez * rz; D[e + 93] = ex * ux + ey * uy + ez * uz;
      c = rx * qx + ry * qy + rz * qz; n = (ry * qz - rz * qy) * cx + (rz * qx - rx * qz) * cy + (rx * qy - ry * qx) * cz; sx = cx; sy = cy; sz = cz;
    } else {
      vx = D[e + 12]; vy = D[e + 13]; vz = D[e + 14]; tx = 2 * (q * vz - r * vy); ty = 2 * (r * vx - p * vz); tz = 2 * (p * vy - q * vx); const zx = vx + w * tx + q * tz - r * ty, zy = vy + w * ty + r * tx - p * tz, zz = vz + w * tz + p * ty - q * tx;
      const dx = Math.max(-0.98, cx * bx + cy * by + cz * bz), dy = rx * bx + ry * by + rz * bz, dz = zx * bx + zy * by + zz * bz, k = 1 / (1 + dx), ly = dy * k, lz = dz * k, Ty = D[e + 21], Tz = D[e + 22], o = Math.sqrt(ly * ly / (Ty * Ty) + lz * lz / (Tz * Tz));
      if (o > 0.55) { // near the edge of its cone: along which way out, and how far
        const t = Math.sqrt(ly * ly + lz * lz), tb = t / o; let gy = ly / (Ty * Ty), gz = lz / (Tz * Tz); const gl = Math.sqrt(gy * gy + gz * gz) || 1; gy /= gl; gz /= gl;
        const off = 2 * (tb - t) / (1 + tb * t) * (t > 1e-6 ? (ly * gy + lz * gz) / t : 1), m = 1 + t * t, dn = ly * gy + lz * gz; // (the way out on the sphere of directions, in the cone's own axes)
        let ox = -4 * dn / (m * m), oy = 2 * gy / m - 4 * ly * dn / (m * m), oz = 2 * gz / m - 4 * lz * dn / (m * m); const ol = 1 / Math.sqrt(ox * ox + oy * oy + oz * oz); ox *= ol; oy *= ol; oz *= ol;
        const wx = cx * ox + rx * oy + zx * oz, wy = cy * ox + ry * oy + zy * oz, wz = cz * ox + rz * oy + zz * oz, nx = -(by * wz - bz * wy), ny = -(bz * wx - bx * wz), nz = -(bx * wy - by * wx);
        D[e + 70] = nx; D[e + 71] = ny; D[e + 72] = nz; D[e + 73] = off; D[e + 74] = 1 / (nx * (I0 * nx + 2 * (I1 * ny + I2 * nz)) + ny * (I3 * ny + 2 * I4 * nz) + nz * nz * I5); D[e + 75] = oldS;
      }
      // the twist: a's reference carried along by the swing, against b's
      const fx = rx - ly * (cx + bx), fy = ry - ly * (cy + by), fz = rz - ly * (cz + bz); c = fx * qx + fy * qy + fz * qz; n = (fy * qz - fz * qy) * bx + (fz * qx - fx * qz) * by + (fx * qy - fy * qx) * bz; sx = (cx + bx) * k; sy = (cy + by) * k; sz = (cz + bz) * k;
    }
    { // the stop for its angle (cosine c, sine n), which may lie within half of mid: which stop is near, and how far off it is
      const cm = D[e + 23], sm = D[e + 24], ch = D[e + 25], sh = D[e + 26], c1 = c * cm + n * sm, s1 = n * cm - c * sm, as = Math.abs(s1), sd = sh * c1 - ch * as, cd = ch * c1 + sh * as; // (sin and cos of what is left to the stop)
      if (!(sd > 0.56 && cd > 0)) { const k = s1 > 0 ? -1 : 1, off = cd > 0 ? sd : sd > 0 ? 1.5 : -1.5; D[e + 76] = sx * k; D[e + 77] = sy * k; D[e + 78] = sz * k; D[e + 79] = off; if (!(off > 1)) { D[e + 80] = 1 / (sx * (I0 * sx + 2 * (I1 * sy + I2 * sz)) + sy * (I3 * sy + 2 * I4 * sz) + sz * sz * I5); D[e + 81] = oldT; } }
    }
    // the muscles letting go: a pull back to the pose it died in, weaker by the moment
    D[e + 94] = 0; if (D[e + 31] > 0) {
      D[e + 31] -= dt; const f0 = Math.max(0, D[e + 31] / D[e + 30]), f = f0 * f0; D[e + 94] = f; if (f > 0) { const om = 2 * Math.PI * D[e + 28] * Math.sqrt(f), zt = D[e + 29], a1 = 2 * zt + H * om, a2 = H * om * a1, a3 = 1 / (1 + a2); D[e + 36] = om / a1; D[e + 37] = a2 * a3; D[e + 38] = a3; }
      const h0 = D[e + 32], h1 = D[e + 33], h2 = D[e + 34], h3 = D[e + 35], gx = w * h0 + p * h3 + q * h2 - r * h1, gy = w * h1 - p * h2 + q * h3 + r * h0, gz = w * h2 + p * h1 - q * h0 + r * h3, gw = w * h3 - p * h0 - q * h1 - r * h2; // where b would be
      const m0 = w2 * -gx + p2 * gw + q2 * -gz - r2 * -gy, m1 = w2 * -gy - p2 * -gz + q2 * gw + r2 * -gx, m2 = w2 * -gz + p2 * -gy - q2 * -gx + r2 * gw, m3 = w2 * gw - p2 * -gx - q2 * -gy - r2 * -gz, g2 = m3 < 0 ? -2 : 2; D[e + 67] = m0 * g2; D[e + 68] = m1 * g2; D[e + 69] = m2 * g2;
    }
  }
  // where the two ends of each joint are now, and how to move them together
  function placeJoints() {
    const D = JD, s = S, P = X, N = nLJ; for (let k = 0; k < N; k++) {
      const j = LJ[k], e = j * JS, xa = JA[j] * PS, xb = JB[j] * PS, a = LA[k], b = LB[k];
      let p = P[xa + 3], q = P[xa + 4], r = P[xa + 5], w = P[xa + 6], vx = D[e], vy = D[e + 1], vz = D[e + 2], tx = 2 * (q * vz - r * vy), ty = 2 * (r * vx - p * vz), tz = 2 * (p * vy - q * vx); const ax = vx + w * tx + q * tz - r * ty, ay = vy + w * ty + r * tx - p * tz, az = vz + w * tz + p * ty - q * tx; D[e + 40] = ax; D[e + 41] = ay; D[e + 42] = az;
      p = P[xb + 3]; q = P[xb + 4]; r = P[xb + 5]; w = P[xb + 6]; vx = D[e + 3]; vy = D[e + 4]; vz = D[e + 5]; tx = 2 * (q * vz - r * vy); ty = 2 * (r * vx - p * vz); tz = 2 * (p * vy - q * vx); const bx = vx + w * tx + q * tz - r * ty, by = vy + w * ty + r * tx - p * tz, bz = vz + w * tz + p * ty - q * tx; D[e + 43] = bx; D[e + 44] = by; D[e + 45] = bz;
      D[e + 55] = P[xb] + bx - P[xa] - ax; D[e + 56] = P[xb + 1] + by - P[xa + 1] - ay; D[e + 57] = P[xb + 2] + bz - P[xa + 2] - az;
      const m = s[a + 12] + s[b + 12]; let xx = m, xy = 0, xz = 0, yy = m, yz = 0, zz = m; // [r]x I [r]x^T of either
      if (a) { const I0 = s[a + 13], I1 = s[a + 14], I2 = s[a + 15], I3 = s[a + 16], I4 = s[a + 17], I5 = s[a + 18], t0 = ay * I2 - az * I1, t1 = ay * I4 - az * I3, t2 = ay * I5 - az * I4, u0 = az * I0 - ax * I2, u1 = az * I1 - ax * I4, u2 = az * I2 - ax * I5, w0 = ax * I1 - ay * I0, w1 = ax * I3 - ay * I1;
        xx += ay * t2 - az * t1; xy += az * t0 - ax * t2; xz += ax * t1 - ay * t0; yy += az * u0 - ax * u2; yz += ax * u1 - ay * u0; zz += ax * w1 - ay * w0; }
      if (b) { const I0 = s[b + 13], I1 = s[b + 14], I2 = s[b + 15], I3 = s[b + 16], I4 = s[b + 17], I5 = s[b + 18], t0 = by * I2 - bz * I1, t1 = by * I4 - bz * I3, t2 = by * I5 - bz * I4, u0 = bz * I0 - bx * I2, u1 = bz * I1 - bx * I4, u2 = bz * I2 - bx * I5, w0 = bx * I1 - by * I0, w1 = bx * I3 - by * I1;
        xx += by * t2 - bz * t1; xy += bz * t0 - bx * t2; xz += bx * t1 - by * t0; yy += bz * u0 - bx * u2; yz += bx * u1 - by * u0; zz += bx * w1 - by * w0; }
      const A = yy * zz - yz * yz, B = xz * yz - xy * zz, C = xy * yz - xz * yy, det = xx * A + xy * B + xz * C, g = det ? 1 / det : 0; D[e + 46] = A * g; D[e + 47] = B * g; D[e + 48] = C * g; D[e + 49] = (xx * zz - xz * xz) * g; D[e + 50] = (xy * xz - xx * yz) * g; D[e + 51] = (xx * yy - xy * xy) * g;
    }
  }
  function warmJoints() { // (what held them a moment ago: at the point they share, then what turned them)
    const D = JD, s = S, N = nLJ; for (let k = 0; k < N; k++) {
      const j = LJ[k], e = j * JS, a = LA[k], b = LB[k], px = D[e + 52], py = D[e + 53], pz = D[e + 54], g = D[e + 75], h = D[e + 81];
      let x = D[e + 64] + D[e + 70] * g + D[e + 76] * h, y = D[e + 65] + D[e + 71] * g + D[e + 77] * h, z = D[e + 66] + D[e + 72] * g + D[e + 78] * h; if (JT[j] === HINGE) { const p = D[e + 90], q = D[e + 91]; x += D[e + 82] * p + D[e + 85] * q; y += D[e + 83] * p + D[e + 86] * q; z += D[e + 84] * p + D[e + 87] * q; }
      if (a) { const rx = D[e + 40], ry = D[e + 41], rz = D[e + 42], u = ry * pz - rz * py, v = rz * px - rx * pz, w = rx * py - ry * px, m = s[a + 12], I0 = s[a + 13], I1 = s[a + 14], I2 = s[a + 15], I3 = s[a + 16], I4 = s[a + 17], I5 = s[a + 18]; s[a] -= px * m; s[a + 1] -= py * m; s[a + 2] -= pz * m;
        s[a + 3] = s[a + 3] - (I0 * u + I1 * v + I2 * w) - (I0 * x + I1 * y + I2 * z); s[a + 4] = s[a + 4] - (I1 * u + I3 * v + I4 * w) - (I1 * x + I3 * y + I4 * z); s[a + 5] = s[a + 5] - (I2 * u + I4 * v + I5 * w) - (I2 * x + I4 * y + I5 * z); }
      if (b) { const rx = D[e + 43], ry = D[e + 44], rz = D[e + 45], u = ry * pz - rz * py, v = rz * px - rx * pz, w = rx * py - ry * px, m = s[b + 12], I0 = s[b + 13], I1 = s[b + 14], I2 = s[b + 15], I3 = s[b + 16], I4 = s[b + 17], I5 = s[b + 18]; s[b] += px * m; s[b + 1] += py * m; s[b + 2] += pz * m;
        s[b + 3] = s[b + 3] + (I0 * u + I1 * v + I2 * w) + (I0 * x + I1 * y + I2 * z); s[b + 4] = s[b + 4] + (I1 * u + I3 * v + I4 * w) + (I1 * x + I3 * y + I4 * z); s[b + 5] = s[b + 5] + (I2 * u + I4 * v + I5 * w) + (I2 * x + I4 * y + I5 * z); }
    }
  }
  function solveJoints(bias) {
    const D = JD, s = S, N = nLJ, mk = bias ? JM : 1, ik = bias ? JI_ : 0, er = bias ? JR : 0;
    for (let k = 0; k < N; k++) {
      const j = LJ[k], e = j * JS, a = LA[k], b = LB[k];
      let a0 = s[a], a1 = s[a + 1], a2 = s[a + 2], a3 = s[a + 3], a4 = s[a + 4], a5 = s[a + 5], b0 = s[b], b1 = s[b + 1], b2 = s[b + 2], b3 = s[b + 3], b4 = s[b + 4], b5 = s[b + 5];
      const A0 = s[a + 13], A1 = s[a + 14], A2 = s[a + 15], A3 = s[a + 16], A4 = s[a + 17], A5 = s[a + 18], B0 = s[b + 13], B1 = s[b + 14], B2 = s[b + 15], B3 = s[b + 16], B4 = s[b + 17], B5 = s[b + 18];
      // how far each has turned since the step began: the stops were measured then
      const tx = s[b + 9] - s[a + 9] - D[e + 96], ty = s[b + 10] - s[a + 10] - D[e + 97], tz = s[b + 11] - s[a + 11] - D[e + 98];
      // stiffness: the pull back to the pose while it lasts, then only drag, up to a limit
      const f = D[e + 94], dr = D[e + 27]; if (f > 0 || dr > 0) {
        let x = b3 - a3, y = b4 - a4, z = b5 - a5, n0, n1, n2; const l0 = D[e + 64], l1 = D[e + 65], l2 = D[e + 66], k1 = D[e + 59], k2 = D[e + 60], k4 = D[e + 62];
        if (f > 0) {
          const r = D[e + 36], m = D[e + 37], q = D[e + 38]; x += r * (D[e + 67] + tx); y += r * (D[e + 68] + ty); z += r * (D[e + 69] + tz);
          n0 = l0 - m * (D[e + 58] * x + k1 * y + k2 * z) - q * l0; n1 = l1 - m * (k1 * x + D[e + 61] * y + k4 * z) - q * l1; n2 = l2 - m * (k2 * x + k4 * y + D[e + 63] * z) - q * l2;
        } else {
          n0 = l0 - (D[e + 58] * x + k1 * y + k2 * z); n1 = l1 - (k1 * x + D[e + 61] * y + k4 * z); n2 = l2 - (k2 * x + k4 * y + D[e + 63] * z); const lm = dr * H, l = Math.sqrt(n0 * n0 + n1 * n1 + n2 * n2); if (l > lm) { const u = lm / l; n0 *= u; n1 *= u; n2 *= u; }
        }
        D[e + 64] = n0; D[e + 65] = n1; D[e + 66] = n2; x = n0 - l0; y = n1 - l1; z = n2 - l2; a3 -= A0 * x + A1 * y + A2 * z; a4 -= A1 * x + A3 * y + A4 * z; a5 -= A2 * x + A4 * y + A5 * z; b3 += B0 * x + B1 * y + B2 * z; b4 += B1 * x + B3 * y + B4 * z; b5 += B2 * x + B4 * y + B5 * z;
      }
      if (JT[j] === HINGE) { // no tipping, in either direction
        let ux = D[e + 82], uy = D[e + 83], uz = D[e + 84], l0 = D[e + 90], l = -D[e + 88] * mk * ((b3 - a3) * ux + (b4 - a4) * uy + (b5 - a5) * uz + (bias ? JR * (D[e + 92] + tx * ux + ty * uy + tz * uz) : 0)) - ik * l0, x = ux * l, y = uy * l, z = uz * l; D[e + 90] = l0 + l;
        a3 -= A0 * x + A1 * y + A2 * z; a4 -= A1 * x + A3 * y + A4 * z; a5 -= A2 * x + A4 * y + A5 * z; b3 += B0 * x + B1 * y + B2 * z; b4 += B1 * x + B3 * y + B4 * z; b5 += B2 * x + B4 * y + B5 * z;
        ux = D[e + 85]; uy = D[e + 86]; uz = D[e + 87]; l0 = D[e + 91]; l = -D[e + 89] * mk * ((b3 - a3) * ux + (b4 - a4) * uy + (b5 - a5) * uz + (bias ? JR * (D[e + 93] + tx * ux + ty * uy + tz * uz) : 0)) - ik * l0; x = ux * l; y = uy * l; z = uz * l; D[e + 91] = l0 + l;
        a3 -= A0 * x + A1 * y + A2 * z; a4 -= A1 * x + A3 * y + A4 * z; a5 -= A2 * x + A4 * y + A5 * z; b3 += B0 * x + B1 * y + B2 * z; b4 += B1 * x + B3 * y + B4 * z; b5 += B2 * x + B4 * y + B5 * z;
      }
      for (let g = e + 70; g <= e + 76; g += 6) { const m = D[g + 4]; if (!m) continue; // the stops: they only push back
        const ux = D[g], uy = D[g + 1], uz = D[g + 2], off = D[g + 3] + tx * ux + ty * uy + tz * uz, l0 = D[g + 5]; let v = 0, m2 = 1, q = 0; if (off > 0) v = off * IH; else if (bias) { v = Math.max(LR * off, -12); m2 = LM; q = LI; }
        const l = Math.max(0, l0 - m * m2 * ((b3 - a3) * ux + (b4 - a4) * uy + (b5 - a5) * uz + v) - q * l0); D[g + 5] = l; const d = l - l0; if (d) { const x = ux * d, y = uy * d, z = uz * d; a3 -= A0 * x + A1 * y + A2 * z; a4 -= A1 * x + A3 * y + A4 * z; a5 -= A2 * x + A4 * y + A5 * z; b3 += B0 * x + B1 * y + B2 * z; b4 += B1 * x + B3 * y + B4 * z; b5 += B2 * x + B4 * y + B5 * z; }
      }
      // the point they share
      const ax = D[e + 40], ay = D[e + 41], az = D[e + 42], bx = D[e + 43], by = D[e + 44], bz = D[e + 45], j0 = D[e + 52], j1 = D[e + 53], j2 = D[e + 54], c1 = D[e + 47], c2 = D[e + 48], c4 = D[e + 50];
      const vx = b0 + b4 * bz - b5 * by - a0 - a4 * az + a5 * ay + er * D[e + 55], vy = b1 + b5 * bx - b3 * bz - a1 - a5 * ax + a3 * az + er * D[e + 56], vz = b2 + b3 * by - b4 * bx - a2 - a3 * ay + a4 * ax + er * D[e + 57];
      const px = -mk * (D[e + 46] * vx + c1 * vy + c2 * vz) - ik * j0, py = -mk * (c1 * vx + D[e + 49] * vy + c4 * vz) - ik * j1, pz = -mk * (c2 * vx + c4 * vy + D[e + 51] * vz) - ik * j2; D[e + 52] = j0 + px; D[e + 53] = j1 + py; D[e + 54] = j2 + pz;
      if (a) { const x = ay * pz - az * py, y = az * px - ax * pz, z = ax * py - ay * px, m = s[a + 12]; s[a] = a0 - px * m; s[a + 1] = a1 - py * m; s[a + 2] = a2 - pz * m; s[a + 3] = a3 - (A0 * x + A1 * y + A2 * z); s[a + 4] = a4 - (A1 * x + A3 * y + A4 * z); s[a + 5] = a5 - (A2 * x + A4 * y + A5 * z); }
      if (b) { const x = by * pz - bz * py, y = bz * px - bx * pz, z = bx * py - by * px, m = s[b + 12]; s[b] = b0 + px * m; s[b + 1] = b1 + py * m; s[b + 2] = b2 + pz * m; s[b + 3] = b3 + (B0 * x + B1 * y + B2 * z); s[b + 4] = b4 + (B1 * x + B3 * y + B4 * z); s[b + 5] = b5 + (B2 * x + B4 * y + B5 * z); }
    }
  }

  function speeds() { // gravity, drag, water
    for (let k = 0; k < nAw; k++) {
      const i = AW[k], s = i * SS, q = i * KS, wet = K[q + 14], dl = 1 / (1 + H * (K[q + 10] + wet * 3)), dw = 1 / (1 + H * (K[q + 11] + wet * 3)); S[s] *= dl; S[s + 1] = (S[s + 1] - G * K[q + 12] * (1 - wet * FLOAT[MT[i]]) * H) * dl; S[s + 2] *= dl; S[s + 3] *= dw; S[s + 4] *= dw; S[s + 5] *= dw;
      const w2 = S[s + 3] * S[s + 3] + S[s + 4] * S[s + 4] + S[s + 5] * S[s + 5]; if (w2 > MAX_W * MAX_W) { const f = MAX_W / Math.sqrt(w2); S[s + 3] *= f; S[s + 4] *= f; S[s + 5] *= f; } const v2 = S[s] * S[s] + S[s + 1] * S[s + 1] + S[s + 2] * S[s + 2]; if (v2 > MAX_V * MAX_V) { const f = MAX_V / Math.sqrt(v2); S[s] *= f; S[s + 1] *= f; S[s + 2] *= f; }
    }
  }
  function places() {
    for (let k = 0; k < nAw; k++) {
      const i = AW[k], s = i * SS, x = i * PS, whirl = S[s + 3] * S[s + 3] + S[s + 4] * S[s + 4] + S[s + 5] * S[s + 5]; if (whirl > 2 * MAX_W * MAX_W) { const f = 1.41 * MAX_W / Math.sqrt(whirl); S[s + 3] *= f; S[s + 4] *= f; S[s + 5] *= f; } // (a light piece between heavy ones must not whirl itself apart)
      const vx = S[s] * H, vy = S[s + 1] * H, vz = S[s + 2] * H, wx = S[s + 3] * H, wy = S[s + 4] * H, wz = S[s + 5] * H; X[x] += vx; X[x + 1] += vy; X[x + 2] += vz; S[s + 6] += vx; S[s + 7] += vy; S[s + 8] += vz; S[s + 9] += wx; S[s + 10] += wy; S[s + 11] += wz;
      const a = X[x + 3], b = X[x + 4], c = X[x + 5], w = X[x + 6], hx = wx / 2, hy = wy / 2, hz = wz / 2, a2 = a + hx * w + hy * c - hz * b, b2 = b + hy * w + hz * a - hx * c, c2 = c + hz * w + hx * b - hy * a, w2 = w - hx * a - hy * b - hz * c, l = 1 / Math.sqrt(a2 * a2 + b2 * b2 + c2 * c2 + w2 * w2); X[x + 3] = a2 * l; X[x + 4] = b2 * l; X[x + 5] = c2 * l; X[x + 6] = w2 * l;
    }
  }

  // ---------------------------------------------------------------- one step
  const root = (i) => { while (UF[i] !== i) { UF[i] = UF[UF[i]]; i = UF[i]; } return i; };
  const hits = []; let ticks = 0;
  function ready(i) {
    const x = i * PS, s = i * SS; for (let q = 0; q < 7; q++) X0[x + q] = X[x + q]; for (let q = 6; q < 12; q++) S[s + q] = 0; S[s + 12] = K[i * KS]; spinOf(i); reach(i);
    if (water) { const l = water(X[x], X[x + 2]), r = K[i * KS + 7]; K[i * KS + 14] = l == null ? 0 : Math.min(1, Math.max(0, (l - X[x + 1] + r) / (2 * r))); }
  }
  function tick() {
    ticks++;
    { const T = C; C = C2; C2 = T; const U = CI; CI = CI2; CI2 = U; const V = PR; PR = PR2; PR2 = V; nP2 = nP; nC = 0; nP = 0; } hashPairs();
    for (let k = 0; k < nAw; k++) ready(AW[k]); pairs(); for (let k = 0; k < nAw; k++) onGround(AW[k]); prepJoints();
    for (let q = 0; q < SUB; q++) { speeds(); if (q) quick(); placeJoints(); warmJoints(); warmContacts(); solveContacts(true); solveJoints(true); places(); solveContacts(false); solveJoints(false); } // (joints last: bones hold)
    bounce(); tell(); rest();
  }
  // landings: the hardest touch of each pair that was not touching a step ago
  function tell() {
    for (let i = 0; i < nP; i++) {
      const q = i * PRS, n = PR[q + 2]; if (!n) continue; let b = -1, best = -HIT_V; for (let c = PR[q + 1], e = c + n; c < e; c++) if (C[c * CS + 25] > 0 && C[c * CS + 24] < best) { best = C[c * CS + 24]; b = c; } if (b < 0) continue;
      const key = PR[q], o = b * CS, ib = key & 32767, ia = key >> 15, x = ib * PS; hits.push(B[ib], ia ? B[ia] : null, X0[x] + C[o + 6], X0[x + 1] + C[o + 7], X0[x + 2] + C[o + 8], -best, ticks);
    }
  }
  function rest() {
    // (how far it really went in this step counts, not its speed: a foot held between the ground and the stop of its ankle can have a speed and stay where it is)
    for (let k = 0; k < nAw; k++) { const i = AW[k], s = i * SS, r = K[i * KS + 7], v = S[s + 6] * S[s + 6] + S[s + 7] * S[s + 7] + S[s + 8] * S[s + 8], w = S[s + 9] * S[s + 9] + S[s + 10] * S[s + 10] + S[s + 11] * S[s + 11]; UF[i] = i; QT[i] = v + w * r * r < K[i * KS + 15] * STEP * STEP ? QT[i] + STEP : 0; }
    for (let i = 0; i < nP; i++) { const q = i * PRS; if (!PR[q + 2]) continue; const a = PR[q] >> 15, b = PR[q] & 32767; if (a && ST[a] === AWAKE) { const x = root(a), y = root(b); if (x !== y) UF[Math.max(x, y)] = Math.min(x, y); } }
    for (let k = 0; k < nLJ; k++) { const j = LJ[k], a = JA[j], b = JB[j]; if (ST[a] === AWAKE && ST[b] === AWAKE) { const x = root(a), y = root(b); if (x !== y) UF[Math.max(x, y)] = Math.min(x, y); } }
    for (let k = 0; k < nAw; k++) { const i = AW[k], r = root(i); if (QT[i] < QT[r]) QT[r] = QT[i]; } // (a pile sleeps as one: when its liveliest piece has been quiet long enough)
    for (let k = nAw - 1; k >= 0; k--) { const i = AW[k]; if (QT[root(i)] > SLEEP_T) zz.push(i); } for (const i of zz) sleep(i); zz.length = 0;
  }
  const zz = [];

  // ---------------------------------------------------------------- what the view calls
  let owe = 0, slow = null; const told = [];
  const P = {
    onTick: null, // told at the start of every step, with its number: what is let go there goes at the same moment at any picture rate
    every(f) { told.push(f); }, // ... and f as well
    onHit: null,
    timeScale: 1, // 1 as it is, 0.05 all but standing still
    crowd: false, // hundreds of pieces at once: hulls meet by their faces only (two edges that cross in the air push each other a little early: a quarter of the work less)
    maxSteps: 4,  // steps at most in one frame: a page that hangs lets time go instead of piling it up
    steps: 0, ms: 0, // (steps done in the last frame, and how long they took)
    body: make, ground, // (ground(x, z, y): how high the ground is there)
    fixed(d) { const y = (d.yaw || 0) / 2; return make({ ...d, hull: d.hull || (d.half ? boxHull(d.half[0], d.half[1], d.half[2]) : undefined), q: d.q || [0, Math.sin(y), 0, Math.cos(y)], mass: 1e9, fixed: true }); },
    joint, unjoint,
    remove(b) {
      const id = b && b.id; if (!(id > 0)) return; const l = jOf.get(id); if (l) for (const j of l.slice()) unjoint(j);
      if (ST[id] === AWAKE) awakeOut(id); else { stillOut(id); wakeOver(id); } ST[id] = FREE; drain(); B[id] = null; b.id = 0; freeB.push(id);
      for (let i = 0; i < nP; i++) { const q = i * PRS; if ((PR[q] & 32767) === id || (PR[q] >> 15) === id) PR[q + 2] = 0, PR[q] = -1; } // (its number may be used again: nothing is remembered under it)
    },
    // slow motion: after `wait` seconds down to `to`, `hold` seconds of it, then back to normal over `back` seconds (real seconds)
    slowmo(to = 0.05, hold = 0.35, back = 1.1, wait = 0) { slow = { to: Math.min(to, P.timeScale), hold, back, t: -wait, from: P.timeScale }; },
    get slowing() { return !!slow; },
    // dt: real seconds since the last frame. Whole steps only; what is left over waits for the next frame
    step(dt) {
      if (slow) { // eased down within a twentieth of a second, held, eased back: 3 x^2 - 2 x^3
        slow.t += dt; const e = (x) => x * x * (3 - 2 * x), dn = 0.05, t = Math.max(0, slow.t); if (t < dn) P.timeScale = slow.from + (slow.to - slow.from) * e(t / dn); else if (t < dn + slow.hold) P.timeScale = slow.to; else if (t < dn + slow.hold + slow.back) P.timeScale = slow.to + (1 - slow.to) * e((t - dn - slow.hold) / slow.back); else { P.timeScale = 1; slow = null; }
      }
      const t0 = now(); owe += Math.min(dt, 0.25) * P.timeScale; let n = 0; while (owe >= STEP - 1e-9 && n < P.maxSteps) { owe -= STEP; if (P.onTick) P.onTick(ticks); for (const f of told) f(ticks); tick(); n++; } if (owe > STEP) owe = STEP * 0.999; if (owe < 0) owe = 0; P.steps = n; if (n) P.ms = now() - t0;
      for (let i = 0; i < hits.length; i += 7) { const b = hits[i], o = hits[i + 1]; if (b.id > 0 && b.hit) b.hit(b, o, hits[i + 2], hits[i + 3], hits[i + 4], hits[i + 5], hits[i + 6]); if (o && o.id > 0 && o.hit) o.hit(o, b, hits[i + 2], hits[i + 3], hits[i + 4], hits[i + 5], hits[i + 6]); if (b.id > 0 && P.onHit) P.onHit(b, o, hits[i + 2], hits[i + 3], hits[i + 4], hits[i + 5], hits[i + 6]); } hits.length = 0; return n;
    },
    get alpha() { return owe / STEP; }, // how far the picture is between the last two steps
    // where it is drawn: [x, y, z, qx, qy, qz, qw]
    pose(b, out = []) {
      const x = b.id * PS, k = owe / STEP; if (ST[b.id] !== AWAKE) { for (let i = 0; i < 7; i++) out[i] = X[x + i]; return out; }
      out[0] = X0[x] + (X[x] - X0[x]) * k; out[1] = X0[x + 1] + (X[x + 1] - X0[x + 1]) * k; out[2] = X0[x + 2] + (X[x + 2] - X0[x + 2]) * k;
      const s = X0[x + 3] * X[x + 3] + X0[x + 4] * X[x + 4] + X0[x + 5] * X[x + 5] + X0[x + 6] * X[x + 6] < 0 ? -k : k, r = 1 - k, a = X0[x + 3] * r + X[x + 3] * s, c = X0[x + 4] * r + X[x + 4] * s, d = X0[x + 5] * r + X[x + 5] * s, w = X0[x + 6] * r + X[x + 6] * s, l = 1 / Math.sqrt(a * a + c * c + d * d + w * w);
      out[3] = a * l; out[4] = c * l; out[5] = d * l; out[6] = w * l; return out;
    },
    at(b, out = []) { const x = b.id * PS; for (let i = 0; i < 7; i++) out[i] = X[x + i]; return out; }, // where the last step left it
    vel(b, out = []) { const s = b.id * SS; for (let i = 0; i < 6; i++) out[i] = S[s + i]; return out; },
    setVel(b, v, w) { const s = b.id * SS; if (ST[b.id] === ASLEEP) wake(b.id); if (v) { S[s] = v[0]; S[s + 1] = v[1]; S[s + 2] = v[2]; } if (w) { S[s + 3] = w[0]; S[s + 4] = w[1]; S[s + 5] = w[2]; } },
    // a push (mass x speed) at a point of the world (default: its middle)
    impulse(b, px, py, pz, x, y, z) {
      const id = b.id; if (!(id > 0) || ST[id] === HELD) return; if (ST[id] === ASLEEP) wake(id); const s = id * SS, q = id * PS, m = K[id * KS]; S[s] += px * m; S[s + 1] += py * m; S[s + 2] += pz * m; if (x == null) return;
      spinOf(id); const rx = x - X[q], ry = y - X[q + 1], rz = z - X[q + 2], tx = ry * pz - rz * py, ty = rz * px - rx * pz, tz = rx * py - ry * px; S[s + 3] += S[s + 13] * tx + S[s + 14] * ty + S[s + 15] * tz; S[s + 4] += S[s + 14] * tx + S[s + 16] * ty + S[s + 17] * tz; S[s + 5] += S[s + 15] * tx + S[s + 17] * ty + S[s + 18] * tz;
    },
    mass(b) { return K[b.id * KS + 13]; },
    sleep(b) { if (b.id > 0 && ST[b.id] === AWAKE) sleep(b.id); }, // (put to rest at once: what hits it hard still wakes it)
    regroup(b, g) { if (b.id > 0) GRP[b.id] = g; }, // (0: it knocks against everyone)
    damp(b, drag, spin, still = SLEEP_V) { const k = b.id * KS; K[k + 10] = drag; K[k + 11] = spin; K[k + 15] = still * still; }, // (how fast its speed and its spin die away, share a second; how slow it has to be to fall asleep)
    half(b) { return K[b.id * KS + 9]; }, // (a capsule's half length, without its round ends)
    // the sleepers round a spot (their ground or their support has changed); y0, y1: only those between these heights
    wake(x, z, r) { P.each(x, z, r, (b, st) => { if (st === ASLEEP) stack.push(b.id); }); drain(); },
    // every body with its box within r of a spot: f(body, state)
    each(x, z, r, f) {
      const seen = new Set(), x0 = x - r, x1 = x + r, z0 = z - r, z1 = z + r, hit = (b) => { const q = b * 6; return b && BB[q] < x1 && BB[q + 3] > x0 && BB[q + 2] < z1 && BB[q + 5] > z0; }, list = [];
      for (let i = cellOf(x0), i1 = cellOf(x1); i <= i1; i++) for (let j = cellOf(z0), j1 = cellOf(z1); j <= j1; j++) for (let e = still.head[bucket(i, j)]; e >= 0; e = still.next[e]) { const b = still.who[e]; if (!seen.has(b) && hit(b)) { seen.add(b); list.push(b); } }
      for (let k = 0; k < nAw; k++) if (hit(AW[k])) list.push(AW[k]); list.sort((a, b) => a - b); for (const b of list) if (B[b]) f(B[b], ST[b]);
    },
    ASLEEP, AWAKE, HELD,
    clear() { for (let i = 1; i < nB; i++) if (B[i]) { B[i].id = 0; B[i] = null; } nB = 1; freeB.length = 0; nAw = 0; ST.fill(0); nC = nP = nP2 = 0; jn = 0; freeJ.length = 0; jOf.clear(); JT.fill(0); still.head.fill(-1); still.n = 0; still.free = -1; live.head.fill(-1); live.n = live.nu = 0; owe = 0; slow = null; P.timeScale = 1; hits.length = stack.length = 0; },
    stats() { let asleep = 0, held = 0; for (let i = 1; i < nB; i++) { if (ST[i] === ASLEEP) asleep++; else if (ST[i] === HELD) held++; } return { awake: nAw, asleep, held, contacts: nC, pairs: nP, joints: nLJ, ms: P.ms, steps: P.steps, ticks }; },
    get awake() { return nAw; }, get ticks() { return ticks; },
    // a number that is the same only if everything is where it was in another run (tools/phys-check.js)
    hash() { let h = 2166136261; const f = new Float64Array(1), u = new Uint32Array(f.buffer); for (let i = 1; i < nB; i++) if (B[i]) for (let k = 0; k < 7; k++) { f[0] = X[i * PS + k]; h = Math.imul(h ^ u[0], 16777619); h = Math.imul(h ^ u[1], 16777619); } return h >>> 0; },
    _state: (id) => ST[id], _rest(id, v) { K[id * KS + 15] = v * v; },
    _debug(id) { const o = []; for (let i = 0; i < nC; i++) if (CI[i * 4] === id * SS || CI[i * 4 + 1] === id * SS) { const c = i * CS; o.push(`[${CI[i * 4] / SS}-${CI[i * 4 + 1] / SS} f${CI[i * 4 + 3]} n${[0, 1, 2].map(k => C[c + k].toFixed(2))} gap ${C[c + 9].toFixed(3)} l ${C[c + 19].toFixed(2)} t ${C[c + 20].toFixed(2)},${C[c + 21].toFixed(2)}]`); } return o.join(' '); },
    _hold(b, on) { const id = b.id; if (on) { if (ST[id] === HELD) return; if (ST[id] === AWAKE) awakeOut(id); else stillOut(id); ST[id] = HELD; for (let i = 0; i < 12; i++) S[id * SS + i] = 0; for (let i = 0; i < 7; i++) X0[id * PS + i] = X[id * PS + i]; reach(id); stillIn(id); } else if (ST[id] === HELD) { stillOut(id); ST[id] = AWAKE; QT[id] = 0; AT[id] = nAw; AW[nAw++] = id; wakeOver(id); drain(); } },
  };
  return P;
}
const now = typeof performance !== 'undefined' ? () => performance.now() : () => 0;
