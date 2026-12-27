// Lanefront "next" renderer: the dead fall as real bodies.
// (GEP 2026-12-26: "For each active bone, create a dynamic physical RigidBody (e.g., capsule colliders for limbs, spheres for head/joints).
// Connect parent and child bones in the physics world using Impulse Joints (Spherical and Revolute) configured with strict angular limits to
// enforce anatomical realism (e.g. elbows and knees only bending along a single axis from 0 to 145 degrees).")
//
// Who dies keeps the frame of the clip he died in, and from then on nothing plays: each of his parts (parts.js: pelvis, belly, chest, head,
// upper arms, forearms, hands, thighs, shins, feet; a beast's body, neck, head, tail and legs) becomes a body in our own physics (phys.js)
// where it was, as fast as it was moving, joined to the next one as bones are; the blow that killed him pushes them, and they fall. What he
// held falls out of his hand. pose.js draws the mesh by the bodies: a part's matrix is the way from where it died to where it is.
//
//   const D = createDolls(P);                       // P: the physics, shared with the pieces of buildings
//   const d = D.drop(mdl, rows, place, how);        // null: no parts known for it, or no room: play the old death
//   D.push(d, ...), D.blast(d, ...)                 // a blow, a blast
//   D.frame();                                      // once a picture, after P.step(): the matrices of everyone who moved
//   d.ref -> Pool.put's 17th value, D.free(d)
//
// The sizes come from each model's own mesh, once (rigOf): an orc's arms are thick, a dwarf's legs short, armour counts. No three.js in here
// but pose.js: tools/doll-check.js drops every model of every pack in Node.
import { MAN, BEAST, PARTS, jointsIn, jointsOf } from './parts.js';
import { boneAt, posed } from './mouths.js';
import { STEP, boxHull, rng } from './phys.js';

const DEG = Math.PI / 180, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.sqrt(dot(a, a)), unit = (a, or) => { const l = len(a); return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : or || [0, 1, 0]; };
const square = (v, x) => { const p = add(v, x, -dot(v, x)); if (len(p) > 1e-4) return unit(p); return unit(cross(x, Math.abs(x[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0])); }; // (v made square to the unit x)
const mv = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]], mtv = (m, v) => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];
const mm = (a, b) => { const o = new Array(9); for (let r = 0; r < 9; r += 3) for (let c = 0; c < 3; c++) o[r + c] = a[r] * b[c] + a[r + 1] * b[3 + c] + a[r + 2] * b[6 + c]; return o; };
// the number that a share q of the list lies below (as if it were sorted: only as much of it as that takes, a mesh has thousands of corners)
let QB = new Float64Array(4096);
function quant(l, q) {
  const n = l.length, k = Math.min(n - 1, Math.floor(n * q)); if (!n) return 0; if (QB.length < n) QB = new Float64Array(n * 2);
  const b = QB; for (let i = 0; i < n; i++) b[i] = l[i];
  for (let lo = 0, hi = n - 1; lo < hi;) {
    const v = b[(lo + hi) >> 1]; let i = lo, j = hi;
    while (i <= j) { while (b[i] < v) i++; while (v < b[j]) j--; if (i <= j) { const t = b[i]; b[i] = b[j]; b[j] = t; i++; j--; } }
    if (k <= j) hi = j; else if (k >= i) lo = i; else break;
  }
  return b[k];
}
// the turn whose y runs along y and whose x lies toward x, as x y z w
function quatOf(y, x) {
  const X = square(x, y), Z = cross(X, y), m = [X[0], y[0], Z[0], X[1], y[1], Z[1], X[2], y[2], Z[2]], t = m[0] + m[4] + m[8]; let q;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(m[7] - m[5]) / s, (m[2] - m[6]) / s, (m[3] - m[1]) / s, s / 4]; } else if (m[0] > m[4] && m[0] > m[8]) { const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2; q = [s / 4, (m[1] + m[3]) / s, (m[2] + m[6]) / s, (m[7] - m[5]) / s]; } else if (m[4] > m[8]) { const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2; q = [(m[1] + m[3]) / s, s / 4, (m[5] + m[7]) / s, (m[2] - m[6]) / s]; } else { const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2; q = [(m[2] + m[6]) / s, (m[5] + m[7]) / s, s / 4, (m[3] - m[1]) / s]; }
  const l = Math.hypot(q[0], q[1], q[2], q[3]); return q.map(v => v / l);
}
const matOf = (q) => { const [a, b, c, w] = q; return [1 - 2 * (b * b + c * c), 2 * (a * b - w * c), 2 * (a * c + w * b), 2 * (a * b + w * c), 1 - 2 * (a * a + c * c), 2 * (b * c - w * a), 2 * (a * c - w * b), 2 * (b * c + w * a), 1 - 2 * (a * a + b * b)]; };

// ---------------------------------------------------------------- how bodies are built and how far they bend
// share: of the whole mass (real people's). All bodies are capsules or balls; a trunk's lie across it, so a body lies flat
const M = MAN;
const LIMBS = [M.thighL, M.shinL, M.thighR, M.shinR, M.armL, M.foreL, M.armR, M.foreR], NEXT = { [M.thighL]: M.shinL, [M.shinL]: M.footL, [M.thighR]: M.shinR, [M.shinR]: M.footR, [M.armL]: M.foreL, [M.foreL]: M.handL, [M.armR]: M.foreR, [M.foreR]: M.handR };
const SHARE = { [M.pelvis]: 0.15, [M.belly]: 0.13, [M.chest]: 0.22, [M.head]: 0.08, [M.thighL]: 0.1, [M.thighR]: 0.1, [M.shinL]: 0.045, [M.shinR]: 0.045, [M.footL]: 0.02, [M.footR]: 0.02, [M.armL]: 0.03, [M.armR]: 0.03, [M.foreL]: 0.02, [M.foreR]: 0.02, [M.handL]: 0.012, [M.handR]: 0.012 };
// least and most radius, in metres for a man of 1.8 m
const FAT = { [M.pelvis]: [0.095, 0.2], [M.belly]: [0.09, 0.2], [M.chest]: [0.105, 0.23], [M.head]: [0.085, 0.17], [M.thighL]: [0.055, 0.125], [M.thighR]: [0.055, 0.125], [M.shinL]: [0.042, 0.1], [M.shinR]: [0.042, 0.1], [M.footL]: [0.032, 0.065], [M.footR]: [0.032, 0.065], [M.armL]: [0.038, 0.095], [M.armR]: [0.038, 0.095], [M.foreL]: [0.032, 0.085], [M.foreR]: [0.032, 0.085], [M.handL]: [0.035, 0.07], [M.handR]: [0.035, 0.07] };
// The joints, in degrees. Knees and elbows: hinges, 0 to 145 and no other way. The rest are balls in a cone: [how far along the first
// direction, how far across it] either side of the cone's middle, and the twist either way.
//   spine and neck: bent forward and back, to the side, turned; hips: 120 forward, 20 back, 48 out, 28 in; shoulders: the arm goes round
//   the front and up, not behind the back; ankles: toes up 28, down 52, over to the side 26
const BENDS = [
  { c: M.belly, p: M.pelvis, spine: 1, mid: 8, swing: [32, 22], twist: 22 }, { c: M.chest, p: M.belly, spine: 1, mid: 8, swing: [28, 20], twist: 24 }, { c: M.head, p: M.chest, spine: 1, mid: 4, swing: [48, 36], twist: 62 },
  { c: M.thighL, p: M.pelvis, hip: 1, swing: [70, 38], twist: 44 }, { c: M.thighR, p: M.pelvis, hip: -1, swing: [70, 38], twist: 44 },
  { c: M.shinL, p: M.thighL, hinge: [0, 145] }, { c: M.shinR, p: M.thighR, hinge: [0, 145] }, { c: M.footL, p: M.shinL, ankle: 1, swing: [40, 26], twist: 24 }, { c: M.footR, p: M.shinR, ankle: 1, swing: [40, 26], twist: 24 },
  { c: M.armL, p: M.chest, shoulder: 1, swing: [102, 80], twist: 78 }, { c: M.armR, p: M.chest, shoulder: -1, swing: [102, 80], twist: 78 },
  { c: M.foreL, p: M.armL, hinge: [0, 145] }, { c: M.foreR, p: M.armR, hinge: [0, 145] }, { c: M.handL, p: M.foreL, wrist: 1, swing: [58, 34], twist: 70 }, { c: M.handR, p: M.foreR, wrist: 1, swing: [58, 34], twist: 70 },
];
// who of one body can knock against whom (neighbours never: their joint keeps them)
const HITS = [[[M.foreL, M.handL, M.foreR, M.handR], [M.chest, M.belly, M.pelvis, M.head, M.thighL, M.thighR]], [[M.foreL, M.handL], [M.foreR, M.handR]], [[M.shinL, M.footL], [M.shinR, M.footR, M.thighR]], [[M.thighL], [M.shinR, M.footR]]];
// which way the rest pose of a skeleton stands: its left, up and front as the mesh was modelled (the golem came lying on its back)
const STANDS = { golem: [[1, 0, 0], [0, 0, -1], [0, 1, 0]] }, UPRIGHT = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

// the turn of part i's bone since the mesh was modelled, in the pose ro (3 x 3; its scale taken out)
function turnOf(mdl, i, ro) {
  const P = PARTS[mdl.kind], m = boneAt(mdl.pk, mdl.geo.attributes.misc.array[0], P.at[i], ro), a = unit([m[0], m[4], m[8]]), b = square([m[1], m[5], m[9]], a), c = cross(a, b);
  return [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]];
}
const J3 = (J, i) => [J[i * 3], J[i * 3 + 1], J[i * 3 + 2]];
// ... turned on by the copy's own matrix for it (steps.js stretches a bone a little: taken out again)
function moved(own, p, T) { const e = p * 12, m = mm([own[e], own[e + 1], own[e + 2], own[e + 4], own[e + 5], own[e + 6], own[e + 8], own[e + 9], own[e + 10]], T), a = unit([m[0], m[3], m[6]]), b = square([m[1], m[4], m[7]], a), c = cross(a, b); return [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]]; }

// ---------------------------------------------------------------- what is in his hands
// The weapons are pieces of the mesh of their own, bound to one hand (or to the gun's own bone) and to nothing else. They are marked as
// parts 16 and 17 (parts.js), so that they can fall out of the hands. A glove is such a piece too: it stays on when there is no other hand
function* findHeld(mdl, geo) {
  const P = PARTS[mdl.kind]; if (!P || !P.two || geo.userData.held) return;
  const A = geo.attributes, pos = A.position.array, bi = A.bi.array, bw = A.bw.array, ix = geo.index.array, n = A.position.count, up = new Int32Array(n), at = new Map();
  const root = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  const f = new Float32Array(3), u = new Uint32Array(f.buffer); // corners at the same place are one corner
  for (let i = 0; i < n; i++) { up[i] = i; f[0] = pos[i * 3]; f[1] = pos[i * 3 + 1]; f[2] = pos[i * 3 + 2]; const k = Math.imul(u[0], 73856093) ^ Math.imul(u[1], 19349663) ^ Math.imul(u[2], 83492791), l = at.get(k); if (!l) at.set(k, [i]); else { const j = l.find(j => pos[j * 3] === f[0] && pos[j * 3 + 1] === f[1] && pos[j * 3 + 2] === f[2]); if (j != null) up[i] = root(j); else l.push(i); } }
  yield;
  for (let t = 0; t < ix.length; t += 3) { const a = root(ix[t]), b = root(ix[t + 1]), c = root(ix[t + 2]); up[b] = a; up[root(c)] = root(a); }
  yield; const J = jointsIn(mdl, idleOf(mdl)), V = posed({ ...mdl, geo }, null, idleOf(mdl)); yield; const S = new Map(), own = [0, 0], gun = mdl.kind === 'dwarf' ? 25 : 65;
  const bow = /bow/i.test(mdl.style.idle) ? mdl.pk.nb - 3 : 999; // (a strung bow hangs on three bones after the rig's own, bowhand.js: its stave and limbs are in the left hand, the arrow in the right)
  for (let i = 0; i < n; i++) { // what each piece hangs on: 0 the left hand, 1 the right, -1 something else as well
    const r = root(i); let s = S.get(r); if (!s) S.set(r, s = { side: null, far: 0, l: [], bow: false }); s.l.push(i); let L = 0, R = 0;
    for (let q = i * 4; q < i * 4 + 4; q++) { const b = bi[q] & 255, p = P.of[b]; if (bw[q] && (b === bow || b === bow + 1)) s.bow = true; if (p === M.handL && b === P.at[M.handL]) L += bw[q]; else if (b >= gun || (p === M.handR && b === P.at[M.handR])) R += bw[q]; }
    const side = L > 245 ? 0 : R > 245 ? 1 : -1; s.side = s.side == null || s.side === side ? side : -1;
  }
  for (const s of S.values()) { if (s.bow && s.side > 0) s.side = 0; if (s.side < 0) { for (const i of s.l) { const p = bi[i * 4] >> 8; if (p === M.handL) own[0]++; else if (p === M.handR) own[1]++; } } else { const h = s.side ? M.handR : M.handL; for (const i of s.l) s.far = Math.max(s.far, Math.hypot(V[i * 3] - J[h * 3], V[i * 3 + 1] - J[h * 3 + 1], V[i * 3 + 2] - J[h * 3 + 2])); } }
  const reach = [0, 0], tall = Math.max(0.5, J[M.head * 3 + 1] / 1.5); for (const s of S.values()) if (s.side >= 0) reach[s.side] = Math.max(reach[s.side], s.far); // (tall: against a man's)
  let any = false; for (const s of S.values()) {
    if (s.side < 0 || reach[s.side] < 0.27 * tall || (own[s.side] < 12 && s.far < 0.2 * tall)) continue; any = true; const p = (s.side ? M.heldR : M.heldL) << 8;
    for (const i of s.l) for (let q = i * 4; q < i * 4 + 4; q++) bi[q] = p | bi[q] & 255;
  }
  if (any) A.bi.needsUpdate = true; geo.userData.held = true;
}
const idleOf = (mdl) => { const c = mdl.pk.clips[mdl.style.idle], r = mdl.pk.skels + (c ? c[0] : 0); return [r, r, 0]; };

// ---------------------------------------------------------------- the bodies of one model, measured on its mesh as it stands
// { n, tall, b: [{ part, move: parts it carries, limb: next part | null, c, u: middle and direction from the part's joint (in the bone's own
//   turn, metres), h: half its length, r, share }], held: [...], j: joints }
const RIGS = new WeakMap(); // (the mesh -> its rig; the light copy of a model shares it)
export const canDrop = (mdl) => !!(mdl && mdl.kind && PARTS[mdl.kind]);
const nearOf = (mdl) => mdl.pk.models.get(mdl.key.replace('~far', '')) || mdl;
export function rigOf(mdl) {
  if (!canDrop(mdl)) return null; const near = nearOf(mdl); let rig = RIGS.get(near); if (rig) return rig;
  const g = measure(near); for (let e = g.next(); ; e = g.next()) if (e.done) return e.value;
}
// all of a pack's, a few milliseconds at a time (skins.js, when a pack has come), so that no battle waits for one: for (const _ of warmRigs(pk)) await breath();
export function* warmRigs(pk) { for (const m of pk.models.values()) if (canDrop(m) && !RIGS.get(m)) { yield* measure(m); yield; } }
// ... and one of a pack that has only just come, or that nobody warmed (falls.js, when it comes to the field or, at the latest, dies): ms of the work at a time. True when it is done
const BEGUN = new WeakMap();
export function rigReady(mdl, ms) { const m = nearOf(mdl); if (RIGS.get(m)) return true; if (!(ms > 0)) return false; let g = BEGUN.get(m); if (!g) BEGUN.set(m, g = measure(m)); const t0 = performance.now(); do if (g.next().done) return true; while (performance.now() - t0 < ms); return false; }
function* measure(mdl) {
  yield* findHeld(mdl, mdl.geo); if (mdl.far && mdl.far !== mdl) { yield; yield* findHeld(mdl.far, mdl.far.geo); } yield;
  const P = PARTS[mdl.kind], ro = idleOf(mdl), J = jointsIn(mdl, ro), V = posed(mdl, null, ro), bi = mdl.geo.attributes.bi.array, bw = mdl.geo.attributes.bw.array, n = V.length / 3, L = Array.from({ length: Math.max(P.n, 18) }, () => []), wt = new Float64Array(32);
  for (let i = 0; i < n; i++) { wt.fill(0); let b = 0; for (let q = i * 4; q < i * 4 + 4; q++) { const p = bi[q] >> 8; wt[p] += bw[q]; if (wt[p] > wt[b]) b = p; } L[b].push([V[i * 3], V[i * 3 + 1], V[i * 3 + 2]]); }
  yield; const rig = { mdl, kind: mdl.kind, two: P.two, b: [], held: [], tall: 1, home: new Int8Array(P.n).fill(-1) }, stand = STANDS[mdl.kind] || UPRIGHT;
  const own = (part, d) => { rig.home[part] = rig.b.length; rig.b.push({ part, limb: null, c: [0, 0, 0], u: [0, 1, 0], h: 0, r: 0.05, share: 0.05, ...d }); };
  const local = (T, k, p) => mtv(T, sub(p, J3(J, k)));
  if (P.two) {
    const k = rig.tall = clamp(jointHeight(J) / 1.45, 0.45, 2), fat = (p, r) => clamp(r, FAT[p][0] * k, FAT[p][1] * k); // (tall: against a man of 1.8 m)
    for (const p of [M.pelvis, M.belly, M.chest]) { // across: as wide as he is there, as thick as he is deep
      yield; const T = turnOf(mdl, p, ro), l = L[p].map(v => mtv(T, sub(v, J3(J, p)))), ax = (d, q) => quant(l.map(v => dot(v, d)), q), [Lf, Up, Fr] = stand, has = l.length > 12;
      const w = has ? (ax(Lf, 0.9) - ax(Lf, 0.1)) / 2 : 0.15 * k, z0 = has ? ax(Fr, 0.12) : -0.1 * k, z1 = has ? ax(Fr, 0.88) : 0.1 * k, next = p === M.pelvis ? M.belly : p === M.belly ? M.chest : M.head, y = clamp(has ? (ax(Up, 0.1) + ax(Up, 0.9)) / 2 : 0.05 * k, p === M.pelvis ? -0.12 * k : 0.02 * k, len(sub(J3(J, next), J3(J, p))) * 0.8), r = fat(p, (z1 - z0) / 2), c = add([Up[0] * y, Up[1] * y, Up[2] * y], Fr, clamp((z0 + z1) / 2, -0.06 * k, 0.06 * k));
      own(p, { c, u: Lf, r, h: clamp(w - r, 0.035 * k, 0.16 * k), share: SHARE[p] });
    }
    yield; { const p = M.head, T = turnOf(mdl, p, ro), l = L[p].map(v => local(T, p, v)), c = l.length ? [0, 1, 2].map(i => quant(l.map(v => v[i]), 0.5)) : [0, 0.15 * k, 0], r = fat(p, quant(l.map(v => len(sub(v, c))), 0.5)); own(p, { c, r, share: SHARE[p] }); }
    yield; for (const p of LIMBS) { const a = J3(J, p), b = J3(J, NEXT[p]), d = sub(b, a), l2 = dot(d, d) || 1, l = []; for (const v of L[p]) { const t = dot(sub(v, a), d) / l2; if (t > 0.12 && t < 0.88) l.push(len(sub(v, add(a, d, t)))); } own(p, { limb: NEXT[p], r: Math.min(fat(p, quant(l, 0.5)), Math.sqrt(l2) * 0.42), share: SHARE[p] }); }
    yield; for (const p of [M.footL, M.footR]) { // from heel to toe, on the sole
      const T = turnOf(mdl, p, ro), l = L[p].map(v => local(T, p, v)), [, Up, Fr] = stand, ax = (d, q) => quant(l.map(v => dot(v, d)), q), has = l.length > 8, z0 = has ? ax(Fr, 0.06) : -0.06 * k, z1 = has ? ax(Fr, 0.94) : 0.16 * k, y0 = has ? ax(Up, 0.04) : -0.09 * k, x = has ? quant(l.map(v => dot(v, stand[0])), 0.5) : 0, r = fat(p, has ? (ax(stand[0], 0.85) - ax(stand[0], 0.15)) / 2 : 0.04 * k);
      own(p, { c: add(add([Up[0] * (y0 + r), Up[1] * (y0 + r), Up[2] * (y0 + r)], Fr, (z0 + z1) / 2), stand[0], x), u: Fr, r, h: Math.max(0.01, (z1 - z0) / 2 - r), share: SHARE[p] });
    }
    yield; for (const p of [M.handL, M.handR]) { const T = turnOf(mdl, p, ro), l = L[p].map(v => local(T, p, v)), c = l.length > 5 ? [0, 1, 2].map(i => quant(l.map(v => v[i]), 0.5)) : mtv(T, unit(sub(J3(J, p), J3(J, P.up[p])))).map(v => v * 0.07 * k); own(p, { c, r: fat(p, quant(l.map(v => len(sub(v, c))), 0.55)), share: SHARE[p] }); }
    for (const p of [M.heldR, M.heldL]) if (L[p].length > 7) { // what he holds: a box round it, along its own length
      yield; const hand = p === M.heldR ? M.handR : M.handL, T = turnOf(mdl, hand, ro), l = L[p].map(v => local(T, hand, v)), bx = boxRound(l); rig.held.push({ part: p, hand, ...bx, hull: null }); }
    rig.j = BENDS.map(q => ({ ...q }));
  } else yield* beastRig(mdl, P, rig, own, J, L, ro);
  // parts without a body of their own go with the one they hang on
  for (let i = 0; i < P.n; i++) { let q = i; while (rig.home[q] < 0 && P.up[q] >= 0) q = P.up[q]; if (rig.home[i] < 0) rig.home[i] = Math.max(0, rig.home[q]); }
  rig.self = rig.b.map(() => 0);
  if (P.two) for (const [A, B] of HITS) for (const a of A) for (const b of B) { const i = rig.home[a], j = rig.home[b]; if (i !== j) { rig.self[i] |= 1 << j; rig.self[j] |= 1 << i; } }
  rig.j = [...rig.j.filter(q => !q.hinge), ...rig.j.filter(q => q.hinge)]; // (whoever is worked out last holds best: knees and elbows are to give way least)
  rig.hinge = {}; for (const q of rig.j) if (q.hinge) { yield; rig.hinge[q.c] = hingeOf(mdl, q.p, q.c, P.two ? NEXT[q.c] : q.end); }
  RIGS.set(mdl, rig); return rig;
}
// how long he is from the soles to the neck, whatever he is doing (a rider sits)
const jointHeight = (J) => { const l = (a, b) => len(sub(J3(J, a), J3(J, b))); return l(M.head, M.chest) + l(M.chest, M.belly) + l(M.belly, M.pelvis) + (l(M.thighL, M.shinL) + l(M.shinL, M.footL)) + 0.12; };
// a box round points, along the three directions they spread in
function boxRound(l) {
  const m = [0, 1, 2].map(i => l.reduce((s, v) => s + v[i], 0) / l.length), C = [0, 0, 0, 0, 0, 0]; for (const v of l) { const d = sub(v, m); C[0] += d[0] * d[0]; C[1] += d[0] * d[1]; C[2] += d[0] * d[2]; C[3] += d[1] * d[1]; C[4] += d[1] * d[2]; C[5] += d[2] * d[2]; }
  const y = widest(C), D = [C[0], C[1], C[2], C[3], C[4], C[5]], e = dot(y, mv([D[0], D[1], D[2], D[1], D[3], D[4], D[2], D[4], D[5]], y)); D[0] -= e * y[0] * y[0]; D[1] -= e * y[0] * y[1]; D[2] -= e * y[0] * y[2]; D[3] -= e * y[1] * y[1]; D[4] -= e * y[1] * y[2]; D[5] -= e * y[2] * y[2];
  const x = square(widest(D), y), z = cross(x, y), ext = (d) => { let a = 1e9, b = -1e9; for (const v of l) { const t = dot(v, d); if (t < a) a = t; if (t > b) b = t; } return [(a + b) / 2, (b - a) / 2]; }, [cx, hx] = ext(x), [cy, hy] = ext(y), [cz, hz] = ext(z);
  return { c: [0, 1, 2].map(i => x[i] * cx + y[i] * cy + z[i] * cz), y, x, half: [Math.max(0.02, hx * 0.85), Math.max(0.04, hy * 0.97), Math.max(0.02, hz * 0.85)] };
}
// the direction a symmetric 3 x 3 (xx xy xz yy yz zz) is greatest in
function widest(C) { const m = [C[0], C[1], C[2], C[1], C[3], C[4], C[2], C[4], C[5]]; let v = [0.57, 0.58, 0.59]; for (let i = 0; i < 40; i++) v = unit(mv(m, v), v); return v; }

// The axis a knee or elbow turns about, in the turn of the bone above it, and how far it goes in the clips: from every pose the skeleton is
// ever in. up, lo: the two parts, end: what the lower one ends in
const HINGES = new Map();
function rowsOfKind(pk, kind) { const out = []; for (const [n, c] of Object.entries(pk.clips)) { const m = /^(\w+)\./.exec(n), k = m && PARTS[m[1]] ? m[1] : m ? '' : /^D_/.test(n) ? 'dwarf' : 'man'; if (k === kind) for (let i = 0; i < c[1]; i += c[1] > 40 ? 4 : 2) out.push(pk.skels + c[0] + i); } return out; }
function hingeOf(mdl, up, lo, end) {
  const key = mdl.pk.age + ':' + mdl.kind + ':' + lo; let h = HINGES.get(key); if (h) return h;
  const l = [], C = [0, 0, 0, 0, 0, 0]; for (const r of rowsOfKind(mdl.pk, mdl.kind)) {
    const J = jointsOf(mdl.pk, mdl.kind, r), a = unit(sub(J3(J, lo), J3(J, up))), b = unit(sub(J3(J, end), J3(J, lo))), c = cross(a, b), v = mtv(turnOf(mdl, up, [r, r, 0]), c); l.push([v, Math.atan2(len(c), dot(a, b))]);
    C[0] += v[0] * v[0]; C[1] += v[0] * v[1]; C[2] += v[0] * v[2]; C[3] += v[1] * v[1]; C[4] += v[1] * v[2]; C[5] += v[2] * v[2]; }
  let x = widest(C), s = 0; for (const [v] of l) s += dot(v, x); if (s < 0) x = x.map(v => -v); let min = 9, max = -9; for (const [v, a] of l) { const q = dot(v, x) < 0 ? -a : a; min = Math.min(min, q); max = Math.max(max, q); }
  HINGES.set(key, h = { x, min, max }); return h;
}

// ---- beasts: a body, a neck, a head, a tail, legs of three; how far each joint goes is what the clips show, and a little more
function* beastRig(mdl, P, rig, own, J, L, ro) {
  let vol = 0; const seg = (p, a, b, r) => { const T = turnOf(mdl, p, ro), d = sub(b, a), l = len(d), rr = Math.min(r, l * 0.5 + 0.02); vol += rr * rr * (l + rr); own(p, { c: mtv(T, sub(add(a, d, 0.5), J3(J, p))), u: mtv(T, unit(d)), h: Math.max(0.005, l / 2 - (p === BEAST.body ? rr : rr * 0.6)), r: rr, share: rr * rr * (l + rr) }); };
  const thick = (l, a, b, q) => { const d = sub(b, a), l2 = dot(d, d) || 1, o = []; for (const v of l) { const t = clamp(dot(sub(v, a), d) / l2, 0, 1); o.push(len(sub(v, add(a, d, t)))); } return quant(o, q); };
  const span = (l, d, q) => quant(l.map(v => dot(v, d)), q);
  { const l = L[BEAST.body], z0 = span(l, [0, 0, 1], 0.03), z1 = span(l, [0, 0, 1], 0.97), y0 = span(l, [0, 1, 0], 0.08), y1 = span(l, [0, 1, 0], 0.9), x1 = (span(l, [1, 0, 0], 0.94) - span(l, [1, 0, 0], 0.06)) / 2, y = (y0 + y1) / 2, r = Math.min(Math.max(x1, 0.1), (y1 - y0) / 2 * 1.15); seg(BEAST.body, [0, y, z0], [0, y, z1], r); }
  const chain = [[BEAST.neck, BEAST.head], [BEAST.head, -1], [3, 4], [4, 5], [5, -1]];
  for (const [p, nx] of chain) { const l = L[p]; if (!l || l.length < 9) continue; const a = J3(J, p); let b = nx >= 0 && L[nx] && L[nx].length > 8 ? J3(J, nx) : null; if (!b || len(sub(b, a)) < 0.05) { const m = [0, 1, 2].map(i => l.reduce((s, v) => s + v[i], 0) / l.length), d = unit(sub(m, a), [0, 0, p < 3 ? 1 : -1]); b = add(a, d, Math.max(0.05, quant(l.map(v => dot(sub(v, a), d)), 0.92))); } seg(p, a, b, clamp(thick(l, a, b, 0.5), 0.03, 0.6)); }
  const joints = []; for (const p of [BEAST.neck, BEAST.head, 3, 4, 5]) if (rig.home[p] >= 0) joints.push({ c: p, p: bodyUp(P, rig, p) });
  for (const q of P.legs) {
    const ps = [q.hip, q.knee, q.foot].filter(p => p >= 0 && L[p].length > 5); ps.forEach((p, i) => {
      const l = L[p], a = J3(J, p); let b = i + 1 < ps.length ? J3(J, ps[i + 1]) : null; if (!b || len(sub(b, a)) < 0.04) { const lo = quant(l.map(v => v[1]), 0.05), m = [0, 2].map(i => quant(l.map(v => v[i]), 0.5)); b = [m[0], Math.min(lo + 0.03, a[1] - 0.04), m[1]]; }
      seg(p, a, b, clamp(thick(l, a, b, 0.5), 0.025, 0.45)); const up = i ? ps[i - 1] : BEAST.body; joints.push(p === q.knee ? { c: p, p: up, hinge: null, end: q.foot } : { c: p, p: up });
    });
  }
  // wings: flat boards, each as long and deep as its feathers lie, that the air holds back as they fall
  for (const [side, q] of (P.wings || []).entries()) {
    const ps = [q.arm, q.fore, q.hand]; for (let i = 0; i < 3; i++) {
      const p = ps[i], l = L[p]; if (l.length < 12) continue; yield; const T = turnOf(mdl, p, ro), a = J3(J, p), b = boxRound(l.map(v => mtv(T, sub(v, a)))), h = [...b.half].sort((x, y) => x - y), m = [0, 1, 2].map(k => l.reduce((s, v) => s + v[k], 0) / l.length), to = i < 2 && len(sub(J3(J, ps[i + 1]), a)) > 0.1 ? J3(J, ps[i + 1]) : m;
      const v = h[2] * h[1] * 0.07; vol += v; own(p, { c: b.c, u: mtv(T, unit(sub(to, a))), h: len(sub(to, a)) / 2, r: h[1], share: v, box: { y: b.y, x: b.x, half: b.half.map(x => Math.max(0.035, x * (x === h[0] ? 0.5 : 0.92))) }, drag: 2.4, side }); joints.push({ c: p, p: i && rig.home[ps[i - 1]] >= 0 ? ps[i - 1] : BEAST.body });
    }
  }
  const t = rig.b[0], rest = vol - t.share; t.share = Math.max(t.share, rest * 0.4); // (all hangs on the body: a treant's is a small thing between five heavy roots, which would fling it about)
  for (const b of rig.b) b.share = Math.max(b.share / (rest + t.share), b.part >= BEAST.leg && !b.box ? 0.016 : 0.008); // (a ram's shin is thin as a stick: the weight above would crush it)
  rig.vol = vol * Math.PI; rig.tall = 1;
  rig.j = []; for (const q of joints) { if (q.hinge !== null) yield; rig.j.push(q.hinge === null ? { ...q, hinge: [0, 1] } : { ...q, ...swingOf(mdl, q.p, q.c, rig) }); }
}
const bodyUp = (P, rig, p) => { let q = P.up[p]; while (q >= 0 && rig.home[q] < 0) q = P.up[q]; return Math.max(0, q); };
// a beast's ball joint: the cone round all the ways its clips turn it
function swingOf(mdl, up, c, rig) {
  const b = rig.b[rig.home[c]].u, d = [], m = [0, 0, 0]; for (const r of rowsOfKind(mdl.pk, mdl.kind)) { const A = turnOf(mdl, up, [r, r, 0]), B = turnOf(mdl, c, [r, r, 0]), v = mtv(A, mv(B, b)); d.push(v); m[0] += v[0]; m[1] += v[1]; m[2] += v[2]; }
  const ax = unit(m), C = [0, 0, 0, 0, 0, 0]; for (const v of d) { const p = add(v, ax, -dot(v, ax)); C[0] += p[0] * p[0]; C[1] += p[0] * p[1]; C[2] += p[0] * p[2]; C[3] += p[1] * p[1]; C[4] += p[1] * p[2]; C[5] += p[2] * p[2]; }
  const ref = square(widest(C), ax), z = cross(ax, ref); let s = 0, t = 0; for (const v of d) { s = Math.max(s, Math.abs(Math.atan2(dot(v, ref), dot(v, ax)))); t = Math.max(t, Math.abs(Math.atan2(dot(v, z), dot(v, ax)))); }
  const wing = rig.b[rig.home[c]].box; // (a dead wing flops further than any wing beat goes: at the shoulder up over the back and down under the belly alike)
  if (wing && up === BEAST.body) { const x = unit([ax[0], 0.08, ax[2] * 0.6]); return { cone: { ax: x, ref: square([0, 1, 0], x) }, swing: [98, 60], twist: 40 }; }
  return { cone: { ax, ref }, swing: [clamp(s / DEG + 10, wing ? 85 : 14, 100), clamp(t / DEG + 8, wing ? 55 : 12, 60)], twist: wing ? 26 : 14 };
}

// ---------------------------------------------------------------- falling
// P: phys.js; pose: pose.js (or what stands in for it in a test)
export function createDolls(P, pose) {
  const { hold, letGo, held, ref, POSE } = pose, live = new Set(); let groups = 1;
  const GR = 1.3; // a body falls a little faster than a stone's true 9.8: seen from so far up, true falling looks slow
  // mdl: the model, ro: the rows it was drawn with last ([row, row, blend]), at: { x, y, z, yaw, s, sy, sw, roll } (drawSkin's last)
  // how: { seed, vel: [x, y, z] the way he was going (units a second), rows, fps: the two frames of the clip he was between and how fast it was
  //   playing (0: standing still in it), own: a copy of his own parts' matrices as he was drawn last (steps.js; null: none), tone: seconds until
  //   his muscles have let go, grip: seconds until his hands open, large: how much larger than life he was drawn (view.js, from far up): his fall
  //   takes no longer for it, hit: told when his trunk lands (phys.js body's hit) }
  function drop(mdl, ro, at, how = {}) {
    const rig = rigOf(mdl); if (!rig) return null; const slot = hold(); if (slot < 0) return null; const large = how.large || 1, g = GR * large;
    const pk = mdl.pk, Pt = PARTS[mdl.kind], rnd = rng((how.seed || 1) * 7919 + 13), two = rig.two, stand = STANDS[mdl.kind] || UPRIGHT;
    // the way from the model's metres to the world, as the shader has it: build, roll, yaw, size, place
    const a = at.yaw + Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a), cr = Math.cos(at.roll || 0), sr = Math.sin(at.roll || 0), S = at.s, sw = at.sw, sy = at.sy;
    const Q = [ca * cr, -ca * sr, sa, sr, cr, 0, -sa * cr, sa * sr, ca], Lm = [Q[0] * sw * S, Q[1] * sy * S, Q[2] * sw * S, Q[3] * sw * S, Q[4] * sy * S, Q[5] * sw * S, Q[6] * sw * S, Q[7] * sy * S, Q[8] * sw * S];
    const Li = [Q[0] / sw / S, Q[3] / sw / S, Q[6] / sw / S, Q[1] / sy / S, Q[4] / sy / S, Q[7] / sy / S, Q[2] / sw / S, Q[5] / sw / S, Q[8] / sw / S], O = [at.x, at.y, at.z], W = (p) => add(O, mv(Lm, p)), dir = (v) => unit(mv(Lm, v));
    const J = jointsIn(mdl, ro), T = [], own = how.own; const turn = (p) => T[p] || (T[p] = own ? moved(own, p, turnOf(mdl, p, ro)) : turnOf(mdl, p, ro)), JW = [];
    if (own) for (let i = 0; i < Pt.n; i++) { const e = i * 12, x = J[i * 3], y = J[i * 3 + 1], z = J[i * 3 + 2]; for (let k = 0; k < 3; k++) J[i * 3 + k] = own[e + k * 4] * x + own[e + k * 4 + 1] * y + own[e + k * 4 + 2] * z + own[e + k * 4 + 3]; }
    for (let i = 0; i < Pt.n; i++) JW.push(W(J3(J, i)));
    // how fast each joint was moving: from one frame of the clip to the next, and along with him
    const vel = how.vel || [0, 0, 0], JV = JW.map(() => vel), vr = how.rows || ro; if (how.fps && vr[0] !== vr[1]) { const A = jointsOf(pk, mdl.kind, vr[0]), B = jointsOf(pk, mdl.kind, vr[1]); for (let i = 0; i < Pt.n; i++) { let v = mv(Lm, [(B[i * 3] - A[i * 3]) * how.fps, (B[i * 3 + 1] - A[i * 3 + 1]) * how.fps, (B[i * 3 + 2] - A[i * 3 + 2]) * how.fps]); const l = len(v), top = 5 * S; if (l > top) v = v.map(x => x * top / l); JV[i] = add(vel, v); } }
    const R = S * (sw + sy) / 2, mass = two ? 12.5 * Math.pow(R * rig.tall / 7.2, 3) : rig.vol * R * R * R * 0.45, group = groups = groups % 1e6 + 1, bs = [], doll = { mdl, rig, slot, ref: ref(slot), bodies: bs, extra: [], joints: [], t: 0, grip: how.grip != null ? how.grip : 0.25 + rnd() * 0.5, mass, Li, moved: true, asleep: false, size: S, x: at.x, y: at.y, z: at.z, rnd, n: Pt.n, M0: null, large, own: own ? Float64Array.from(own) : null, calm: 0, lain: 0, hushed: false, big: Math.max(1, R * rig.tall / 7.2) };
    for (let i = 0; i < rig.b.length; i++) {
      const d = rig.b[i], p = d.part, k = d.limb; let c, u, h, v = JV[p], w = [0, 0, 0], side;
      if (k != null) { // a limb: from joint to joint
        const A = JW[p], B = JW[k], q = sub(B, A), l = len(q); u = unit(q, [0, -1, 0]); c = add(A, q, 0.5); h = l / 2; const dv = sub(JV[k], JV[p]); v = add(JV[p], dv, 0.5); w = cross(u, dv).map(x => x / Math.max(l, 0.5)); side = [u[1], u[2], u[0]];
      } else { c = W(add(J3(J, p), mv(turn(p), d.c))); u = dir(mv(turn(p), d.u)); h = d.h * R; side = [u[1], u[2], u[0]]; const up = Pt.up[p]; if (up >= 0 && len(sub(JW[p], JW[up])) > 0.2) { const q = sub(JW[p], JW[up]); w = cross(q, sub(JV[p], JV[up])).map(x => x / dot(q, q)); v = add(JV[p], cross(w, sub(c, JW[p]))); } }
      const wl = len(w); if (wl > 14) w = w.map(x => x * 14 / wl);
      const box = d.box, shape = box ? { hull: boxHull(box.half[0] * R, box.half[1] * R, box.half[2] * R) } : { r: d.r * R, len: 2 * h }, b = P.body({ ...shape, mass: Math.max(0.02, d.share * mass), mat: 'flesh', p: c, q: box ? quatOf(dir(mv(turn(p), box.y)), dir(mv(turn(p), box.x))) : quatOf(u, side), v, w, group, bit: i, self: rig.self[i], cat: 2, mask: how.mask, g, hit: d.share > 0.12 ? how.hit : null, data: { doll, i } }); if (!b) { for (const q of bs) P.remove(q); letGo(slot); return null; } bs.push(b);
    }
    // the joints. Everything about them is said in the world as he stands now
    const tone = how.tone != null ? how.tone : 0.4, G = 70 * g, axW = (p, v) => dir(mv(turn(p), v));
    for (const q of rig.j) {
      const A = bs[rig.home[q.p]], B = bs[rig.home[q.c]]; if (A === B) continue; const d = { a: A, b: B, at: JW[q.c], fit: true }, mB = P.mass(B), L = rig.b[rig.home[q.c]], lever = mB * G * Math.max(L.h, L.r) * R;
      const bone = L.limb != null ? unit(sub(JW[L.limb], JW[q.c])) : axW(q.c, L.u);
      if (q.hinge) { // it turns in the plane it is bent in now; if it is straight, about the axis the clips turn it about
        const up = rig.b[rig.home[q.p]], ua = up.limb != null ? unit(sub(JW[q.c], JW[q.p])) : axW(q.p, up.u), H = rig.hinge[q.c], now = cross(ua, bone), s = len(now), k = clamp(s / 0.35, 0, 1), x0 = axW(q.p, H.x), sg = !two && dot(now, x0) < 0 ? -1 : 1, x = unit(add([now[0] * sg * k / (s || 1), now[1] * sg * k / (s || 1), now[2] * sg * k / (s || 1)], x0, 1 - k), x0);
        Object.assign(d, { hinge: true, axis: square(x, ua), ref: ua, refB: bone, min: two ? q.hinge[0] * DEG : H.min - 4 * DEG, max: two ? q.hinge[1] * DEG : H.max + 6 * DEG }); d.axisB = d.axis; d.kneeAxis = d.axis;
      } else if (q.spine) { const U = stand[1], F = stand[2], c = Math.cos(q.mid * DEG), sn = Math.sin(q.mid * DEG); d.axis = axW(q.p, add(U.map(v => v * c), F, sn)); d.ref = axW(q.p, add(F.map(v => v * c), U, -sn)); d.bone = axW(q.c, U); d.refB = axW(q.c, F); }
      else if (q.hip) { const [X, U, F] = stand, x = X.map(v => v * q.hip); d.axis = axW(q.p, unit(add(add(U.map(v => -v * 0.64), F, 0.75), x, 0.17))); d.ref = axW(q.p, add(F.map(v => v * 0.64), U, 0.75)); d.bone = bone; const H = rig.hinge[NEXT[q.c]]; d.refB = cross(bone, axW(q.c, H.x)); }
      else if (q.shoulder) { const [X, U, F] = stand, x = X.map(v => v * q.shoulder); d.axis = axW(q.p, unit(add(add(x.map(v => v * 0.74), F, 0.66), U, -0.12))); d.ref = axW(q.p, U); d.bone = bone; const H = rig.hinge[NEXT[q.c]]; d.refB = axW(q.c, H.x).map(v => -v * q.shoulder); }
      else if (q.ankle) { const U = stand[1], F = stand[2], sh = unit(sub(JW[q.p], JW[q.c])), H = rig.hinge[q.p], fw = square(cross(sh.map(v => -v), axW(P2(rig, q.p), H.x)), sh); d.axis = unit(add(sh, fw, 0.2)); d.ref = fw; d.bone = axW(q.c, U); d.refB = axW(q.c, F); }
      else if (q.wrist) { const f = unit(sub(JW[q.c], JW[q.p])); d.axis = f; d.ref = square(axW(q.p, stand[1]), f); d.bone = f; d.refB = d.ref; }
      else { d.axis = axW(q.p, q.cone.ax); d.ref = axW(q.p, q.cone.ref); d.bone = bone; d.refB = null; }
      if (!d.hinge) { d.swing = q.swing.map(v => v * DEG); d.twist = [-q.twist * DEG, q.twist * DEG]; if (!d.refB) d.refB = carried(d.axis, d.ref, bone); }
      d.drag = lever * (L.box ? 0.03 : 0.16); if (tone > 0) { const legs = q.hinge && two && (q.c === M.shinL || q.c === M.shinR); d.hold = { hz: legs ? 2.2 : q.spine ? 5 : 3.6, z: 0.9, t: tone * (0.7 + rnd() * 0.6) * (legs ? 0.7 : 1) }; }
      doll.joints.push(P.joint(d));
    }
    // what he holds hangs on his hand until it opens
    for (const q of rig.held) {
      const T0 = turn(q.hand), c = W(add(J3(J, q.hand), mv(T0, q.c))), y = dir(mv(T0, q.y)), x = dir(mv(T0, q.x)), hb = bs[rig.home[q.hand]], v = P.vel(hb), l = q.half[1] * 2; q.hull = q.hull || boxHull(...q.half.map(e => e)); const hull = boxHull(q.half[0] * R, q.half[1] * R, q.half[2] * R);
      const b = P.body({ hull, mass: Math.max(0.05, mass * (0.02 + 0.028 * Math.min(2.5, l))), mat: 'gear', p: c, q: quatOf(y, x), v: v.slice(0, 3), w: [0, 0, 0], group, bit: 30, self: 0, cat: 4, mask: how.mask, g, data: { doll, i: -1 } }); if (!b) continue;
      const grip = JW[q.hand], ax = unit(sub(c, grip), y); doll.extra.push({ part: q.part, b, j: P.joint({ a: hb, b, at: grip, axis: ax, ref: square(y, ax), swing: [0.5, 0.5], twist: [-0.4, 0.4], hold: { hz: 6, z: 1, t: doll.grip }, drag: 0.2 * mass }) });
    }
    // the matrices: a point of part k at his death is A m; its body carried it on. D = Li (Rt (R0' (A m - c0)) + ct - o)
    // (a bird: one of its wings hangs limp and holds less air, so it rolls over that side as it falls)
    const all = [...bs, ...doll.extra.map(e => e.b)], N = all.length; doll.all = all; if (rig.b.some(b => b.drag)) { const lame = rnd() < 0.5 ? 0 : 1; doll.wings = []; rig.b.forEach((q, i) => { if (!q.drag) return; const v = P.at(bs[i], []), r = matOf(v.slice(3, 7)); doll.wings.push({ b: bs[i], drag: q.drag * (q.side === lame ? 0.25 : 1.3), out: mtv(r, unit(sub(v, JW[q.part]))), prop: 0 }); }); wings(doll); } doll.M0 = new Float64Array(N * 12); const o = [];
    for (let i = 0; i < N; i++) { P.at(all[i], o); const r = matOf([o[3], o[4], o[5], o[6]]), rt = [r[0], r[3], r[6], r[1], r[4], r[7], r[2], r[5], r[8]], m = mm(rt, Lm), t = mv(rt, sub(O, [o[0], o[1], o[2]])), e = i * 12; for (let k = 0; k < 9; k++) doll.M0[e + k] = m[k]; doll.M0[e + 9] = t[0]; doll.M0[e + 10] = t[1]; doll.M0[e + 11] = t[2]; }
    doll.of = new Int8Array(Pt.n); for (let i = 0; i < Pt.n; i++) doll.of[i] = rig.home[i]; doll.extra.forEach((e, i) => { doll.of[e.part] = bs.length + i; });
    live.add(doll); write(doll); return doll;
  }
  const P2 = (rig, p) => PARTS[rig.kind].up[p]; // the part above
  const D = new Float64Array(24 * 12), o7 = new Float64Array(7);
  // every part's matrix, from where its body is between the last two steps. The copy itself is drawn at the first body's place (d.x, y, z)
  function write(d) {
    const all = d.all, M0 = d.M0, Li = d.Li, tex = POSE.data; let lift = d.lift || 0; P.pose(all[0], o7); const ox = d.x = o7[0], oy = d.y = o7[1], oz = d.z = o7[2]; d.y += lift;
    for (let i = 0; i < all.length; i++) {
      if (i) P.pose(all[i], o7); const a = o7[3], b = o7[4], c = o7[5], w = o7[6], e = i * 12;
      const r0 = 1 - 2 * (b * b + c * c), r1 = 2 * (a * b - w * c), r2 = 2 * (a * c + w * b), r3 = 2 * (a * b + w * c), r4 = 1 - 2 * (a * a + c * c), r5 = 2 * (b * c - w * a), r6 = 2 * (a * c - w * b), r7 = 2 * (b * c + w * a), r8 = 1 - 2 * (a * a + b * b);
      for (let k = 0; k < 4; k++) {
        const m0 = k < 3 ? M0[e + k] : M0[e + 9], m1 = k < 3 ? M0[e + 3 + k] : M0[e + 10], m2 = k < 3 ? M0[e + 6 + k] : M0[e + 11]; let x = r0 * m0 + r1 * m1 + r2 * m2, y = r3 * m0 + r4 * m1 + r5 * m2, z = r6 * m0 + r7 * m1 + r8 * m2; if (k === 3) { x += o7[0] - ox; y += o7[1] - oy; z += o7[2] - oz; }
        D[e + k] = Li[0] * x + Li[1] * y + Li[2] * z; D[e + 4 + k] = Li[3] * x + Li[4] * y + Li[5] * z; D[e + 8 + k] = Li[6] * x + Li[7] * y + Li[8] * z;
      }
    }
    const o = d.own; for (let p = 0, q = d.slot * 4; p < d.n; p++, q += 12) {
      const e = d.of[p] * 12; if (!o) { for (let k = 0; k < 12; k++) tex[q + k] = D[e + k]; continue; }
      const f = p * 12; for (let k = 0; k < 12; k += 4) { const x = D[e + k], y = D[e + k + 1], z = D[e + k + 2]; for (let c = 0; c < 4; c++) tex[q + k + c] = x * o[f + c] + y * o[f + 4 + c] + z * o[f + 8 + c] + (c === 3 ? D[e + k + 3] : 0); } // (his own pose first, then the fall)
    }
    held();
  }
  function open(d) { for (const e of d.extra) if (e.j != null) { P.unjoint(e.j); e.j = null; P.regroup(e.b, 0); } }
  function free(d) { if (!d || d.gone) return; d.gone = true; for (const b of d.all) P.remove(b); letGo(d.slot); live.delete(d); }
  // how fast each of his bodies loses its speed and its spin: more as he calms down
  function damp(d) { const k = d.calm; for (const b of d.all) P.damp(b, 0.04 + k * 3, 1.1 + k * 9, 0.7 * (1 + k * 1.3) * d.big); }
  // ... and for a wing (d.wings: { b, drag, out: the way from its joint to its middle, in its own turn }) what the air holds back: the more,
  // the faster it goes. True while one still stands up: it is about to tip over, however slowly it begins, and the bird does not come to
  // rest before it has (unless it leans on something, or its joint goes no further: `prop` seconds without moving)
  function wings(d) {
    let up = false; const k = d.calm; for (const q of d.wings) {
      P.vel(q.b, o7); const f = q.drag * Math.min(1, Math.sqrt(o7[0] * o7[0] + o7[1] * o7[1] + o7[2] * o7[2]) / 30), w = o7[3] * o7[3] + o7[4] * o7[4] + o7[5] * o7[5]; P.at(q.b, o7); const [x, y, z] = q.out, a = o7[3], b = o7[4], c = o7[5], s = o7[6];
      const on = 2 * (a * b + s * c) * x + (1 - 2 * (a * a + c * c)) * y + 2 * (b * c - s * a) * z > 0.45 && q.prop < 0.8; q.prop = on && w < 0.0016 ? q.prop + STEP : on ? 0 : q.prop; if (on) up = true;
      P.damp(q.b, 0.04 + f + (on ? 0 : k * 3), (on ? 0.4 : 1.1 + k * 9) + f * 0.6, on ? 0.005 : 0.7 * (1 + k * 1.3) * d.big);
    }
    return up;
  }
  const stirs = (d) => { for (const b of d.all) if (b.awake) return true; return false; };
  // by the step, not by the picture: the same fall at 60 pictures a second and at 360
  P.every(() => {
    for (const d of live) {
      if (!stirs(d)) continue; d.t += STEP; if (d.t > d.grip) open(d);
      // on the ground and slow: what is left of the movement dies away, so that no foot goes on twitching (hushed: there are too many of them, quicker)
      P.vel(d.bodies[0], o7); const v = Math.sqrt(o7[0] * o7[0] + o7[1] * o7[1] + o7[2] * o7[2]), was = d.calm, up = d.wings && wings(d); d.calm = v < (d.hushed ? 11 : 5) * d.large && !up ? Math.min(1, d.calm + STEP / (d.hushed ? 0.35 : 1.6)) : 0; if (d.calm !== was) { damp(d); if (d.wings) wings(d); }
      d.lain = d.calm === 1 ? d.lain + STEP : 0; if (d.lain > (d.hushed ? 0.2 : 2.5)) for (const b of d.all) P.sleep(b); // (one in two hundred would twitch for ever: a foot held between the ground and the stop of its ankle)
    }
  });
  return {
    drop, free, open, live,
    // once a picture, after P.step(dt): the matrices of everyone who moved
    frame() { for (const d of live) { const awake = stirs(d); if (awake || d.moved) write(d); d.moved = awake; d.asleep = !awake; } },
    hush(d) { d.hushed = true; }, // (lie still soon)
    // a blow: `p` (mass x speed, a vector) on the part nearest to the height y (or on the part named); the rest of him takes `share` of it.
    // What an arm cannot take without flying off goes into the chest
    push(d, px, py, pz, o = {}) {
      const bs = d.bodies, rb = d.rig.b, q = []; let k0 = o.part != null ? d.rig.home[o.part] : -1; if (k0 < 0) { let best = 1e9; for (let i = 0; i < bs.length; i++) { P.at(bs[i], q); const e = Math.abs(q[1] - o.y) + (rb[i].share > 0.07 ? 0 : d.size * 0.25); if (e < best) { best = e; k0 = i; } } }
      const all = o.share != null ? o.share : 0.45, on = 1 - all, l = Math.sqrt(px * px + py * py + pz * pz) * on, top = P.mass(bs[k0]) * 9 * Math.sqrt(d.size * d.large), k = l > top ? top / l : 1, r = d.rnd, j = 0.04 * d.size;
      const most = all + on * (1 - k); for (const c of bs) { const f = most * P.mass(c) / d.mass; P.impulse(c, px * f, py * f, pz * f); }
      P.at(bs[k0], q); P.impulse(bs[k0], px * on * k, py * on * k, pz * on * k, q[0] + (r() - 0.5) * j, q[1] + (r() - 0.5) * j, q[2] + (r() - 0.5) * j); d.moved = true;
    },
    // a blast at (x, y, z): v units a second for what is right beside it, less further out (gone at reach); lift: how much of it goes upward
    blast(d, x, y, z, v, reach, lift = 0.5) {
      const q = [], r = d.rnd; for (const b of d.all) {
        P.at(b, q); let dx = q[0] - x, dy = q[1] - y, dz = q[2] - z; const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, f = clamp(1.15 - l / reach, 0, 1); if (!f) continue; const m = P.mass(b), k = v * f * m * (0.85 + r() * 0.3), n = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1; dx /= n; dy = dy / n + lift; dz /= n;
        const s = b.world ? d.size * 0.05 : 0; P.impulse(b, dx * k, dy * k, dz * k, q[0] + (r() - 0.5) * s, q[1] + (r() - 0.5) * s, q[2] + (r() - 0.5) * s);
      } d.moved = true;
    },
    clear() { for (const d of [...live]) free(d); },
  };
}
// the direction square to `bone` that `ref` (square to ax) comes to when ax is turned the short way onto bone: no twist
function carried(ax, ref, bone) { const k = 1 / (1 + Math.max(-0.98, dot(ax, bone))), s = add(ax, bone); return square(add(ref, s, -dot(ref, s) * k), bone); }
