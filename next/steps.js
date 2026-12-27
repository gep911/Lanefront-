// Lanefront "next" renderer: how a body stands, steps and carries itself on the ground it is on (GEP 2026-12-26: "Walking must have
// distinct stance and swing phases: feet stay planted during contact and lift cleanly during each step. Match stride length to
// movement speed. Use terrain sampling and inverse kinematics to keep feet on the ground. Add weight shifts, subtle body movement,
// balanced tail motion, head turns, and breathing").
//
// The clips (skins.js) give every copy the same walk on flat ground. Here each copy near the camera gets its own on top of that:
//   feet    A foot is either down or in the air. Down, it keeps the spot of the field it was put on, whatever the body above it does.
//           In the air it swings from where it stood to where the walk puts it next. A body that stands and turns, or is pushed off its
//           feet, takes a step with one foot, then with the other. The ground's height and slope are read under every foot.
//   legs    two-bone IK from the hip to the ankle, the knee bending as in the clip; the hips sink as far as the lower foot needs.
//   body    the weight goes over the foot that is down, hips and shoulders turn against each other, it leans into a start, a turn and a
//           slope; standing, it shifts its weight now and then and breathes, harder after a run.
//   head    looks at the enemy, where it is going, and around; a tail swings as three weights on springs, against the hips.
// All of it is where things are drawn: the battle's rules never see it. Everything goes by time (springs and phases, no "per picture"),
// so it looks alike at 60 and at 360 pictures a second.
//
// A copy's frame ("model"): metres, +z ahead, +y up, +x its left, the origin on the ground under the unit; T says how that lies in the
// world (view.js drawSkin). The parts' matrices go to pose.js. No three.js in here: tools/steps-check.js runs it in Node.
import { PARTS, MAN, BEAST, jointsIn, jointsOf, lowOf, contactOf, soleCount, solePoint } from './parts.js';
import { WALKER } from './gait.js';
import { BEND, FL, FR, HEAD, HIPS, KL, KR, KW, LUNGE, ROLL, TWIST, UL, UR, WR, fray } from './fray.js';

const TAU = Math.PI * 2, clamp = (v, a, b) => v < a ? a : v > b ? b : v, wrap = a => a > Math.PI || a < -Math.PI ? a - TAU * Math.round(a / TAU) : a; // (in one step: a loop never came back from a clock that had jumped)
const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }, mod1 = (x) => x - Math.floor(x);
const len2 = (x, y) => Math.sqrt(x * x + y * y), len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z); // (Math.hypot is several times slower)
const ease = (dt, t) => 1 - Math.exp(-dt / t); // the share of the way gone in dt for something that takes t to follow
// ... for the times below, once a picture: E[T07] is E[T07]
const TIMES = [0.02, 0.045, 0.05, 0.06, 0.07, 0.08, 0.1, 0.11, 0.12, 0.15, 0.18, 0.25, 0.32, 5, 9], E = new Float64Array(TIMES.length), [T02, T045, T05, T06, T07, T08, T10, T11, T12, T15, T18, T25, T32, T5S, T9S] = TIMES.keys(); let eased = -1;
const tick = (dt) => { if (dt === eased) return; eased = dt; for (let i = 0; i < E.length; i++) E[i] = ease(dt, TIMES[i]); };

// ---------------------------------------------------------------- the feet of every frame
// for row r of a model's pack and each leg: x, z of the spot its foot stands on (or would, straight under the ankle), whether it is down (1, 0), how far through
// its swing it is, the z its spot has in the middle of a step, its ankle's height when the lowest point of its sole touches the ground, and how much higher than in the
// clip the ankle has to be: on the ground its lowest point touches it, in the air it clears it; and which way the foot points in the clip (rad left of ahead,
// two legs only); and how far to its left and ahead the clip's own foot has slid. A walk made by gait.js knows its own steps (clip[8]); in any other clip a foot is down while it is low and slow
const NF = 10;
function feetOf(m, r) {
  const pk = m.pk; if (m.feetFrom !== pk.anim) { m.feetFrom = pk.anim; m.feet = new Array(pk.rows); } if (m.feet[r]) return m.feet[r];
  let own = CLIPS.get(pk.clips); if (!own) { CLIPS.set(pk.clips, own = new Array(pk.rows)); for (const k in pk.clips) { const q = pk.clips[k]; for (let f = 0; f < q[1]; f++) own[pk.skels + q[0] + f] = q; } }
  const kind = m.kind, q = own[r], legs = PARTS[kind].legs, n = q ? q[1] : 1, a0 = q ? pk.skels + q[0] : r, st = q && q[8], size = PARTS[kind].two ? 1 : 1.6;
  const ankle = (f, i) => { const J = jointsOf(pk, kind, a0 + f), o = legs[i].foot * 3; return [J[o], J[o + 1], J[o + 2]]; };
  const out = Array.from({ length: n }, () => new Float32Array(legs.length * NF));
  legs.forEach((_, i) => {
    const e = i * NF, low = Array.from({ length: n }, (_, f) => lowOf(m, i, a0 + f)), sole = low[0] != null, way = sole && PARTS[kind].two ? waysOf(m, i, a0, n) : null; if (way) for (let f = 0; f < n; f++) out[f][e + 7] = way[f];
    if (st && st.x[i] != null) {
      const near = (ph) => { let b = 9, k = 0; for (let f = 0; f < n; f++) { const d = Math.abs(mod1(f / n + st.ph[i] - ph + 0.5) - 0.5); if (d < b) { b = d; k = f; } } return k; };
      const spot = (ph) => st.z[i] - q[5] * ph, off = (f, ph) => ankle(f, i)[2] - spot(ph + mod1(f / n + st.ph[i] - ph + 0.5) - 0.5), fOn = near(0.02), fOff = near(st.s - 0.02), o0 = off(fOff, st.s), o1 = off(fOn, 0); // (a frame a little before the foot comes down counts as one below 0)
      if (way) for (const o of out) o[e + 7] = way[near(st.s * 0.4)]; // (it rolls, and never turns)
      const l0 = sole ? -low[fOff] : 0, l1 = sole ? -low[fOn] : 0;
      // (the feet of the clip itself may slide, a big beast's front ones by a fifth of the way: how far so far, against what touches the ground, to be taken off again)
      const phase = (f) => mod1(f / n + st.ph[i]), stand = out.map((_, f) => f).filter(f => phase(f) < st.s).sort((a, b) => phase(a) - phase(b)), last = stand[stand.length - 1], first = stand[0];
      if (sole && stand.length > 2) {
        const go = contactOf(m, i, stand.map(f => a0 + f), 0.02 * size); let mx = 0, mz = 0; stand.forEach((f, k) => { mx += (go[k * 2] -= ankle(f, i)[0]) / stand.length; mz += (go[k * 2 + 1] -= spot(phase(f))) / stand.length; });
        stand.forEach((f, k) => { out[f][e + 8] = go[k * 2] - mx; out[f][e + 9] = go[k * 2 + 1] - mz; });
      }
      for (let f = 0; f < n; f++) {
        const ph = phase(f), on = ph < st.s, u = on ? 0 : (ph - st.s) / (1 - st.s), a = ankle(f, i), o = out[f];
        o[e] = a[0]; o[e + 1] = on ? spot(ph) : a[2] - o0 - (o1 - o0) * smooth(u); o[e + 2] = on ? 1 : 0; if (!on) for (const c of [e + 8, e + 9]) o[c] = out[last][c] + (out[first][c] - out[last][c]) * smooth(u); o[e + 3] = u; o[e + 4] = st.z[i] - st.L / 2; o[e + 5] = a[1] - (sole ? low[f] : on ? 0 : a[1] - st.y[i]);
        o[e + 6] = !sole ? 0 : on ? -low[f] : Math.max(l0 + (l1 - l0) * smooth(u), 0.035 * size * Math.min(1, 6 * u * (1 - u)) - low[f]);
      }
      return;
    }
    let lo = 9, base = 9; const p = []; for (let f = 0; f < n; f++) { p.push(ankle(f, i)); lo = Math.min(lo, p[f][1]); }
    const T = q ? q[2] / n || 0.04 : 1, loop = q && q[3], on = p.map((a, f) => { const b = p[loop ? (f + n - 1) % n : Math.max(0, f - 1)], d = p[loop ? (f + 1) % n : Math.min(n - 1, f + 1)]; return Math.hypot(d[0] - b[0], d[2] - b[2]) / (2 * T) < 0.45 && a[1] < lo + 0.07; });
    if (sole) { on.forEach((v, f) => { if (v) base = Math.min(base, low[f]); }); if (base > 8) base = Math.min(...low); } else base = 0; // (base: how high its sole is as it stands in this clip)
    for (let f = 0; f < n; f++) { const o = out[f]; o[e] = p[f][0]; o[e + 1] = o[e + 4] = p[f][2]; o[e + 2] = on[f] ? 1 : 0; o[e + 3] = 0.5; o[e + 5] = sole ? p[f][1] - low[f] : lo; o[e + 6] = !sole ? 0 : on[f] ? -low[f] : Math.max(-base, -low[f]); }
  });
  for (let f = 0; f < n; f++) m.feet[a0 + f] = out[f];
  return m.feet[r];
}
const CLIPS = new WeakMap(); // a pack's clips -> the clip of every row
// which way foot i points in the n rows from a0 on: from heel to toes, seen from above (where it stands on its toes: as before that)
function waysOf(m, i, a0, n) {
  const idle = m.pk.skels + m.pk.clips[m.style.idle][0], P = Array.from({ length: soleCount(m, i) }, (_, p) => solePoint(m, i, idle, p)); let far = 0, h = 0, t = 0;
  for (let a = 0; a < P.length; a++) for (let b = 0; b < P.length; b++) { const d = Math.hypot(P[b][0] - P[a][0], P[b][2] - P[a][2]); if (P[b][2] > P[a][2] && d > far) { far = d; h = a; t = b; } }
  const o = new Float32Array(n); let was = null;
  for (let k = 0; k < 2 * n; k++) { const f = k % n, a = solePoint(m, i, a0 + f, h), b = solePoint(m, i, a0 + f, t), x = b[0] - a[0], z = b[2] - a[2]; if (Math.hypot(x, z) > 0.55 * far) was = Math.atan2(x, z); o[f] = was || 0; }
  return o;
}
// all that for the clips a model stands, walks and strikes in, ahead of time (skins.js, when its pack loads)
export function warmFeet(m) {
  if (!m.kind || m.fly || PARTS[m.kind].air) return; const S = m.style, C = m.pk.clips, pre = S.pre || '', mv = S.mv ? '_' + S.mv : '';
  for (const k of new Set([S.idle, S.ready, S.attack, ...(S.alt || []), S.walk, ...['walk', 'gait1', 'gait2', 'jog'].map(n => pre + n + mv), m.kind + '.walk', m.kind + '.trot', m.kind + '.run'])) if (k && C[k]) feetOf(m, m.pk.skels + C[k][0]);
}

// ---------------------------------------------------------------- small matrices (3 x 3, rows; no garbage)
const mat = () => new Float64Array(9), vec = () => new Float64Array(3);
// turned left by y, bowed ahead by p, tipped to its right by r: Ry Rx Rz
function euler(o, y, p, r) {
  const a = Math.cos(y), b = Math.sin(y), c = Math.cos(p), d = Math.sin(p), e = Math.cos(r), f = Math.sin(r);
  o[0] = a * e + b * d * f; o[1] = b * d * e - a * f; o[2] = b * c; o[3] = c * f; o[4] = c * e; o[5] = -d; o[6] = a * d * f - b * e; o[7] = b * f + a * d * e; o[8] = a * c;
  return o;
}
// the point p, turned by R about a, and a put at b
function move(o, R, p, i, a, b) { const x = p[i] - a[0], y = p[i + 1] - a[1], z = p[i + 2] - a[2]; o[0] = b[0] + R[0] * x + R[1] * y + R[2] * z; o[1] = b[1] + R[3] * x + R[4] * y + R[5] * z; o[2] = b[2] + R[6] * x + R[7] * y + R[8] * z; return o; }
// the ground's slope (sx, sz: rise per metre to its left and ahead) as the turn that lays a flat foot on it, times Ry(y)
function onSlope(o, sx, sz, y) {
  const l = 1 / Math.sqrt(1 + sx * sx + sz * sz), vx = -sz * l, vz = sx * l, k = 1 / (1 + l), a = Math.cos(y), b = Math.sin(y);
  const m0 = 1 - k * vz * vz, m1 = -vz, m2 = k * vx * vz, m3 = vz, m4 = 1 - k * (vx * vx + vz * vz), m5 = -vx, m6 = m2, m7 = vx, m8 = 1 - k * vx * vx;
  o[0] = m0 * a - m2 * b; o[1] = m1; o[2] = m0 * b + m2 * a; o[3] = m3 * a - m5 * b; o[4] = m4; o[5] = m3 * b + m5 * a; o[6] = m6 * a - m8 * b; o[7] = m7; o[8] = m6 * b + m8 * a;
  return o;
}
// the turn R of something first stretched by x, y, z along its own axes
function broad(o, R, x, y, z) { o[0] = R[0] * x; o[1] = R[1] * y; o[2] = R[2] * z; o[3] = R[3] * x; o[4] = R[4] * y; o[5] = R[5] * z; o[6] = R[6] * x; o[7] = R[7] * y; o[8] = R[8] * z; }
// writes part i of a place: R about p, and p put at q
function part(d, at, i, R, px, py, pz, qx, qy, qz) {
  let o = (at + i * 3) * 4;
  d[o++] = R[0]; d[o++] = R[1]; d[o++] = R[2]; d[o++] = qx - R[0] * px - R[1] * py - R[2] * pz;
  d[o++] = R[3]; d[o++] = R[4]; d[o++] = R[5]; d[o++] = qy - R[3] * px - R[4] * py - R[5] * pz;
  d[o++] = R[6]; d[o++] = R[7]; d[o++] = R[8]; d[o] = qz - R[6] * px - R[7] * py - R[8] * pz;
}
// the turn that takes the bone a0 (unit) in the plane with normal n0 to b0 in the plane with normal n1, stretched by s along itself
function bone(o, a, n, b, m, s) {
  const ax = n[1] * a[2] - n[2] * a[1], ay = n[2] * a[0] - n[0] * a[2], az = n[0] * a[1] - n[1] * a[0], bx = m[1] * b[2] - m[2] * b[1], by = m[2] * b[0] - m[0] * b[2], bz = m[0] * b[1] - m[1] * b[0];
  o[0] = s * b[0] * a[0] + m[0] * n[0] + bx * ax; o[1] = s * b[0] * a[1] + m[0] * n[1] + bx * ay; o[2] = s * b[0] * a[2] + m[0] * n[2] + bx * az;
  o[3] = s * b[1] * a[0] + m[1] * n[0] + by * ax; o[4] = s * b[1] * a[1] + m[1] * n[1] + by * ay; o[5] = s * b[1] * a[2] + m[1] * n[2] + by * az;
  o[6] = s * b[2] * a[0] + m[2] * n[0] + bz * ax; o[7] = s * b[2] * a[1] + m[2] * n[1] + bz * ay; o[8] = s * b[2] * a[2] + m[2] * n[2] + bz * az;
  return o;
}
// a leg: hip, knee, ankle in the clip (hc, kc, ac) and where hip and ankle are to be (h, a); y: which way the knee has turned (about up), side: which way
// it bends when the leg is straight (+1 ahead). Writes the parts of thigh and shin; the ankle may be pulled in when it is out of reach
const U0 = vec(), U1 = vec(), P0 = vec(), P1 = vec(), N0 = vec(), N1 = vec(), T0 = vec(), T1 = vec(), S0 = vec(), S1 = vec(), K1 = vec(), RT = mat();
const STRETCH = 1.045;
const dir = (o, p, q) => { const x = q[0] - p[0], y = q[1] - p[1], z = q[2] - p[2], L = len3(x, y, z) || 1e-6; o[0] = x / L; o[1] = y / L; o[2] = z / L; return L; }; // from p to q, and how far
function leg(d, at, pt, ps, hc, kc, ac, h, a, y, side) {
  let ux = ac[0] - hc[0], uy = ac[1] - hc[1], uz = ac[2] - hc[2]; const D0 = len3(ux, uy, uz) || 1e-6; U0[0] = ux / D0; U0[1] = uy / D0; U0[2] = uz / D0;
  const tx = kc[0] - hc[0], ty = kc[1] - hc[1], tz = kc[2] - hc[2], t = tx * U0[0] + ty * U0[1] + tz * U0[2];
  let px = tx - U0[0] * t, py = ty - U0[1] * t, pz = tz - U0[2] * t + side * 0.02; const e = px * U0[0] + py * U0[1] + pz * U0[2]; px -= e * U0[0]; py -= e * U0[1]; pz -= e * U0[2]; let l = len3(px, py, pz) || 1e-6; P0[0] = px / l; P0[1] = py / l; P0[2] = pz / l;
  N0[0] = U0[1] * P0[2] - U0[2] * P0[1]; N0[1] = U0[2] * P0[0] - U0[0] * P0[2]; N0[2] = U0[0] * P0[1] - U0[1] * P0[0];
  // (the bones as they lie in the leg's plane, l1 and l2 long; the little the clip's knee stands out of it, o, stays)
  const o = tx * N0[0] + ty * N0[1] + tz * N0[2], sx = ac[0] - kc[0], sy = ac[1] - kc[1], sz = ac[2] - kc[2]; T0[0] = tx - o * N0[0]; T0[1] = ty - o * N0[1]; T0[2] = tz - o * N0[2]; S0[0] = sx + o * N0[0]; S0[1] = sy + o * N0[1]; S0[2] = sz + o * N0[2];
  const l1 = len3(T0[0], T0[1], T0[2]) || 1e-6, l2 = len3(S0[0], S0[1], S0[2]) || 1e-6; for (let i = 0; i < 3; i++) { T0[i] /= l1; S0[i] /= l2; }
  ux = a[0] - h[0]; uy = a[1] - h[1]; uz = a[2] - h[2]; let D = len3(ux, uy, uz) || 1e-6; const full = (l1 + l2) * 0.9995, least = Math.abs(l1 - l2) * 1.04 + (l1 + l2) * 0.02; let k = 1;
  if (D > full) { k = D / full; if (k > STRETCH) { const c = STRETCH / k; a[0] = h[0] + ux * c; a[1] = h[1] + uy * c; a[2] = h[2] + uz * c; ux *= c; uy *= c; uz *= c; D *= c; k = STRETCH; } } else if (D < least) k = D / least; // (folded as far as it goes: the whole leg a little shorter)
  U1[0] = ux / D; U1[1] = uy / D; U1[2] = uz / D;
  const c = Math.cos(y), s = Math.sin(y); px = P0[0] * c + P0[2] * s; py = P0[1]; pz = P0[2] * c - P0[0] * s; const f = px * U1[0] + py * U1[1] + pz * U1[2]; px -= f * U1[0]; py -= f * U1[1]; pz -= f * U1[2]; l = len3(px, py, pz) || 1e-6; P1[0] = px / l; P1[1] = py / l; P1[2] = pz / l;
  N1[0] = U1[1] * P1[2] - U1[2] * P1[1]; N1[1] = U1[2] * P1[0] - U1[0] * P1[2]; N1[2] = U1[0] * P1[1] - U1[1] * P1[0];
  const a1 = l1 * k, a2 = l2 * k, m = clamp((a1 * a1 - a2 * a2 + D * D) / (2 * D), -a1, a1), q = Math.sqrt(Math.max(0, a1 * a1 - m * m));
  for (let i = 0; i < 3; i++) { T1[i] = U1[i] * m + P1[i] * q; K1[i] = h[i] + T1[i]; S1[i] = (a[i] - K1[i]) / a2; T1[i] /= a1; K1[i] += o * N1[i]; }
  part(d, at, pt, bone(RT, T0, N0, T1, N1, k), hc[0], hc[1], hc[2], h[0], h[1], h[2]);
  part(d, at, ps, bone(RT, S0, N0, S1, N1, k), kc[0], kc[1], kc[2], K1[0], K1[1], K1[2]);
}

// a beast's leg, the same but gentler: its joints bend one way in the shoulder and the other in the hock, and pass through straight as it walks, so where
// the clip has it nearly straight the whole leg grows a little shorter or longer, and where it is bent it bends; most: how far it may stretch
function hind(d, at, pt, ps, hc, kc, ac, h, a, y, most) {
  let ux = ac[0] - hc[0], uy = ac[1] - hc[1], uz = ac[2] - hc[2]; const D0 = len3(ux, uy, uz) || 1e-6; U0[0] = ux / D0; U0[1] = uy / D0; U0[2] = uz / D0;
  const tx = kc[0] - hc[0], ty = kc[1] - hc[1], tz = kc[2] - hc[2], l1 = len3(tx, ty, tz), t = tx * U0[0] + ty * U0[1] + tz * U0[2], l2 = len3(ac[0] - kc[0], ac[1] - kc[1], ac[2] - kc[2]);
  let px = tx - U0[0] * t, py = ty - U0[1] * t, pz = tz - U0[2] * t; const q0 = len3(px, py, pz); if (q0 < 1e-5) { px = 0; py = -U0[2]; pz = U0[1]; } let l = len3(px, py, pz) || 1; P0[0] = px / l; P0[1] = py / l; P0[2] = pz / l;
  ux = a[0] - h[0]; uy = a[1] - h[1]; uz = a[2] - h[2]; let D = len3(ux, uy, uz) || 1e-6; const far = Math.max((l1 + l2) * most, D0); if (D > far) { const c = far / D; a[0] = h[0] + ux * c; a[1] = h[1] + uy * c; a[2] = h[2] + uz * c; ux *= c; uy *= c; uz *= c; D = far; }
  U1[0] = ux / D; U1[1] = uy / D; U1[2] = uz / D;
  const c = Math.cos(y), s = Math.sin(y); px = P0[0] * c + P0[2] * s; py = P0[1]; pz = P0[2] * c - P0[0] * s; const f = px * U1[0] + py * U1[1] + pz * U1[2]; px -= f * U1[0]; py -= f * U1[1]; pz -= f * U1[2]; l = len3(px, py, pz) || 1e-6; P1[0] = px / l; P1[1] = py / l; P1[2] = pz / l;
  const r = D / D0, b = smooth(q0 / (0.11 * (l1 + l2))), m = D < l1 + l2 ? (l1 * l1 - l2 * l2 + D * D) / (2 * D) : D * l1 / (l1 + l2), T = t * r + (m - t * r) * b, Q = q0 * r + (Math.sqrt(Math.max(0, l1 * l1 - m * m)) - q0 * r) * b;
  K1[0] = h[0] + U1[0] * T + P1[0] * Q; K1[1] = h[1] + U1[1] * T + P1[1] * Q; K1[2] = h[2] + U1[2] * T + P1[2] * Q;
  N0[0] = U0[1] * P0[2] - U0[2] * P0[1]; N0[1] = U0[2] * P0[0] - U0[0] * P0[2]; N0[2] = U0[0] * P0[1] - U0[1] * P0[0]; N1[0] = U1[1] * P1[2] - U1[2] * P1[1]; N1[1] = U1[2] * P1[0] - U1[0] * P1[2]; N1[2] = U1[0] * P1[1] - U1[1] * P1[0];
  dir(T0, hc, kc); const n1 = dir(T1, h, K1); dir(S0, kc, ac); const n2 = dir(S1, K1, a);
  part(d, at, pt, bone(RT, T0, N0, T1, N1, n1 / (l1 || 1)), hc[0], hc[1], hc[2], h[0], h[1], h[2]);
  part(d, at, ps, bone(RT, S0, N0, S1, N1, n2 / (l2 || 1)), kc[0], kc[1], kc[2], K1[0], K1[1], K1[2]);
}
// a treant's root: one piece from the trunk to where it holds the ground
function root(d, at, pt, hc, ac, h, a) {
  let x = ac[0] - hc[0], y = ac[1] - hc[1], z = ac[2] - hc[2]; const D0 = len3(x, y, z) || 1e-6; U0[0] = x / D0; U0[1] = y / D0; U0[2] = z / D0; x = a[0] - h[0]; y = a[1] - h[1]; z = a[2] - h[2]; const D = len3(x, y, z) || 1e-6; U1[0] = x / D; U1[1] = y / D; U1[2] = z / D;
  let l = len2(U0[2], U0[0]) || 1; N0[0] = U0[2] / l; N0[1] = 0; N0[2] = -U0[0] / l; l = len2(U1[2], U1[0]) || 1; N1[0] = U1[2] / l; N1[1] = 0; N1[2] = -U1[0] / l; // (both level: it does not twist)
  part(d, at, pt, bone(RT, U0, N0, U1, N1, D / D0), hc[0], hc[1], hc[2], h[0], h[1], h[2]);
}

// ---------------------------------------------------------------- one foot
// at: the spot of the field it stands on (world x, z) and the way it points there (world yaw); down: it stands; ex, ez, ey: how far off its walk's own path it still
// is while it swings (world, dying out, v: their speeds); q: 0..1 through a step taken on its own (-1: none)
const newFoot = () => ({ x: 0, z: 0, yaw: 0, down: true, ex: 0, ez: 0, ea: 0, vx: 0, vz: 0, va: 0, q: -1, dur: 0.3, sx: 0, sz: 0, sa: 0, up: 0, lx: 0, lz: 0, ax: 0, az: 0, h: 0, lost: false, gx: 0, gz: 0, hx: 1e9, hz: 1e9, hy: 0, hgx: 0, hgz: 0, ht: 0, own: 0, sl: -1, up0: 0, high: 0, mx: 0, mz: 0, my: 0, on: 0, sw: 0 });
// how far off it is (ex, ez, ea) dies out, as fast as w allows without swinging over (critically damped; e: exp(-w dt))
function die(f, w, e, dt) {
  let a = f.vx + w * f.ex; f.ex = (f.ex + a * dt) * e; f.vx = (f.vx - w * a * dt) * e; a = f.vz + w * f.ez; f.ez = (f.ez + a * dt) * e; f.vz = (f.vz - w * a * dt) * e;
  a = f.va + w * f.ea; f.ea = (f.ea + a * dt) * e; f.va = (f.va - w * a * dt) * e;
}
const settle = (f, dur) => { f.q = 0; f.up0 = f.up; f.sx = f.x; f.sz = f.z; f.sa = f.yaw; f.dur = dur; f.lx = f.lz = 0; }; // (it sets off on a step of its own)

// how each gait moves the body: sway (metres over the standing foot), list (hips up on that side), turn (hips with the leg that goes ahead)
const ARMS = [MAN.armL, MAN.foreL, MAN.handL, MAN.armR, MAN.foreR, MAN.handR, MAN.heldR, MAN.heldL];
const GAIT = { walk: [0.008, 0.03, 0.05], gait1: [0.02, 0.06, 0.1], gait2: [0.016, 0.05, 0.12], jog: [0.012, 0.03, 0.12], push: [0.012, 0.03, 0.03] };
// ... and by what he is: sway, list, turn, how much he breathes, how much his chest works against his hips
const BUILDS = { hum: [1, 1, 1, 1, 1], orc: [1.25, 1.15, 1, 1.35, 1.25], elf: [0.8, 0.7, 1.15, 0.8, 0.8], dwf: [1.5, 1.7, 0.8, 1.2, 1] };

// how each walk of a beast moves its body: sway (metres), list, turn, nod of the body (rad), nod of the neck, dip as a foot takes the weight (metres); all for one as
// tall as a man, on top of what its clip does
const WALKS = { walk: [0.02, 0.03, 0.035, 0.012, 0.07, 0.004], trot: [0.01, 0.022, 0.014, 0.01, 0.025, 0.006], run: [0, 0.014, 0, 0.022, 0.035, 0], heavy: [0.012, 0.03, 0.022, 0.009, 0.035, 0.012] };
// what each beast is like: look (how far it turns its head, rad), neck (the neck's share of that), tail: how far it swings, how quick it is (rad a second), how
// hard it swishes, how often it does (a second), and how much of all that its root takes; trot, run: how its first two pieces lie then (rad down from
// straight back; else as in the clip); most: how far its legs may stretch
const BEASTS = {
  horse: { look: 1, neck: 0.6, tail: [0.16, 8.5, 0.55, 1.25, 0.55], trot: [0.6, 1.15], run: [0.3, 0.42], most: 1.05 }, wolf: { look: 1, neck: 0.5, tail: [0.2, 9.5, 0.34, 1.7, 0.6], run: [0.06, 0], most: 1.05 },
  boar: { look: 0.5, neck: 0, tail: [0.22, 13, 0.5, 2.6, 0.7], trot: [0.5, 0], most: 1.06 }, elk: { look: 0.95, neck: 0.6, tail: [0.14, 14, 0.4, 3, 0.8], run: [0.2, 0], most: 1.05 }, ram: { look: 0.8, neck: 0.6, tail: [0.14, 15, 0.4, 3.2, 0.8], run: [0.2, 0], most: 1.05 },
  treant: { look: 0.6, neck: 0.4, tail: null, most: 1.3 }, elephant: { look: 0.42, neck: 0.35, tail: [0.15, 6, 0.3, 0.85, 0.3], most: 1.12 },
};

// which walk a clip is ('walk', 'gait1', 'trot' ...), from its name
const ROLES = new Map(), roleOf = (clip) => { let r = ROLES.get(clip); if (r === undefined) { const m = /(walk|gait1|gait2|jog|push|trot|run)/.exec(clip); ROLES.set(clip, r = m ? m[1] : ''); } return r; };

// how far a body turns in dt when it wants to face dd (rad) further round: a horse slower than a man, a walking machine slower still, and what is heavy gets
// going, and stops, step by step. L: its state (r.f2 || r.f1), none for one without a body of its own
export function turned(L, dd, dt) {
  if (!L) return dd * Math.min(1, dt * 7); const to = clamp(dd * 7 / Math.max(1, L.slow), -L.most, L.most), up = L.most * dt / (0.8 * Math.max(0, L.slow - 1) + 1e-3);
  L.tv = L.tv * to < 0 ? 0 : L.tv; L.tv = Math.abs(to) < Math.abs(L.tv) ? to : L.tv + clamp(to - L.tv, -up, up); const go = L.tv * dt; return Math.abs(go) > Math.abs(dd) ? dd : go;
}
// v (metres a second) is no walk for it but a shuffle: held up in a crowd or pushed aside, it stands, and sets one foot after the other when it must (was: it did so a moment
// ago). The slow turning of a whole walk under it looked like wading, a big machine crossed its legs
export const shuffles = (L, v, was) => v < (was ? 0.45 : 0.32) * (L ? L.slow : 1);

// poses: pose.js (place, ref, POSE); ground(x, z): the height of the ground at a spot of the world
export function createSteps({ poses, ground }) {
  const J = new Float32Array(120), F = new Float32Array(5 * NF), SP = new Float32Array(15), AN = new Float32Array(15), RP = mat(), RB = mat(), RC = mat(), RH = mat(), RA = mat(), RF = mat(), RS = mat();
  const RN = mat(), RI = mat(), TJ = [vec(), vec(), vec(), vec()], TR = [mat(), mat(), mat()];
  const p0 = vec(), p1 = vec(), hc = vec(), kc = vec(), ac = vec(), b0 = vec(), b1 = vec(), c0 = vec(), c1 = vec(), n1 = vec(), H = [vec(), vec(), vec(), vec(), vec()], A = [vec(), vec(), vec(), vec(), vec()], TILT = [mat(), mat(), mat(), mat(), mat()];
  const hs = new Float64Array(5), OUT = new Float64Array(2), stat = { posed: 0, stepping: 0 }; let seed = 1;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; // (not Math.random: the sim's own numbers are never touched, and a test repeats)

  // the ground under the spot (x, z in the model) in the model's metres, with its slope: into hs[i], and the foot's f.gx, f.gz
  function under(T, x, z, f, size, now) {
    const c = T.c, s = T.s1, k = T.S * T.sw, wx = T.x + (x * c + z * s) * k, wz = T.z + (z * c - x * s) * k, ox = wx - f.hx, oz = wz - f.hz;
    if (!(ox * ox + oz * oz < 1e-6) || now > f.ht - 1e-6) { // (the same spot as in the last picture: its ground is known, until a crater may have changed it. 1e-6: when the time is up just as a picture comes, it is up, whatever the clock's last digit says: the same battle then looks the same)
      const d = 0.16 * size * k, h = ground(wx, wz), q = T.sw / (T.sy * d); f.hx = wx; f.hz = wz; f.ht = now + 0.3; f.hy = h; f.hgx = (ground(wx + d, wz) - h) * q; f.hgz = (ground(wx, wz + d) - h) * q;
    }
    f.gx = clamp(f.hgx * c - f.hgz * s, -0.7, 0.7); f.gz = clamp(f.hgx * s + f.hgz * c, -0.7, 0.7); // (to its left, ahead)
    return (f.hy - T.y) / (T.S * T.sy);
  }
  const toWorld = (T, x, z, o) => { const k = T.S * T.sw; o.wx = T.x + (x * T.c + z * T.s1) * k; o.wz = T.z + (z * T.c - x * T.s1) * k; };
  const W = { wx: 0, wz: 0 }, HOW = { lead: 0.6, still: false, half: 9, on: 1, base: 1, plant: false }; // (feet(): lead: how far past its place a step of its own goes; still: halted in mid step; half: half the length a foot stands for (metres); on: -1 going backwards; base: walking aside, how far the places of its feet turn with its steps: a man's hips do, on four legs only the steps go aside)

  // where a clip has the feet in the rows ro: F (feetOf()), AN, the ankles, and SP, the spots they are to stand on (x, z, the way they point): halted, those of
  // the stance it goes over to from the first moment on, or a foot would still slide after them as it comes down
  function clipFeet(m, ro, fading, moving) {
    const legs = PARTS[m.kind].legs, n = legs.length, a = feetOf(m, ro[0]), b = feetOf(m, ro[1]), t = ro[2];
    for (let i = 0; i < n * NF; i++) F[i] = a[i] + (b[i] - a[i]) * t;
    if (fading) for (let i = 0; i < n; i++) { // (one clip going over into another: the new one says which feet are down, and halfway a foot is pitched as in neither)
      const e = i * NF, low = lowOf(m, i, ro[0], ro[1], t); F[e + 2] = a[e + 2]; F[e + 3] = a[e + 3]; if (low != null) { F[e + 5] = J[legs[i].foot * 3 + 1] - low; F[e + 6] = F[e + 2] ? -low : Math.max(F[e + 6], -low); }
    }
    const s = fading && !moving ? a : F; for (let i = 0; i < n; i++) { SP[i * 3] = s[i * NF]; SP[i * 3 + 1] = s[i * NF + 1]; SP[i * 3 + 2] = s[i * NF + 7]; }
    let up = 0; for (let i = 0; i < n; i++) { const o = legs[i].foot * 3, c = F[i * NF + 6]; AN[i * 3] = J[o]; AN[i * 3 + 1] = J[o + 1] + c; AN[i * 3 + 2] = J[o + 2]; up += c / n; } return up; // (how much higher its feet stand than in the clip, on the whole)
  }
  // the feet of a body for this picture, from F, AN and SP. L: its state, th: which way its legs go (left of ahead, rad), k: its steps' length against
  // the clip's. Leaves the ankles in A, the grounds' heights in hs, the turns in TILT, L.f[i].down
  function feet(L, T, dt, th, k, moving, o) {
    const n = L.f.length, cth = Math.cos(th), sth = Math.sin(th), cb = Math.cos(th * o.base), sb = Math.sin(th * o.base), ux = sth * T.c + cth * T.s1, uz = cth * T.c - sth * T.s1, K = T.S * T.sw, size = L.size, yaw = T.yaw;
    let air = 0; for (const f of L.f) if (!f.down || f.q >= 0) air++;
    const wd = (moving ? 15 : 18) / L.slow, ed = Math.exp(-wd * dt), slow = L.slow * (1 - 0.4 * L.busy), rest = 0.12 * slow * (1 - L.busy); // (a blow to strike: into its stance quickly, one foot right after the other)
    // (turning on the spot: its feet step to where the body will have turned to, and quicker)
    const ta = moving ? 0 : clamp(L.rate * 0.22 * L.slow, -0.6, 0.6), ct = Math.cos(ta), st = Math.sin(ta), quick = moving ? 0.7 : 1 - 0.35 * Math.min(1, Math.abs(ta) / 0.4);
    for (let i = 0; i < n; i++) {
      const f = L.f[i], e = i * NF, on = o.plant || F[e + 2] >= 0.5, zn = F[e + 4], sx = SP[i * 3], sz = zn + (SP[i * 3 + 1] - zn) * k;
      const way = yaw + th + SP[i * 3 + 2], go = sz - zn, mx = sx * cb + zn * sb + go * sth, mz = zn * cb - sx * sb + go * cth; toWorld(T, mx, mz, W); // where the clip would have the spot now
      // the ankle over its spot, as the clip rolls the foot (heel, sole, toes) or carries it through the air
      const ox = AN[i * 3] - F[e] - F[e + 8], oy = AN[i * 3 + 1], oz = AN[i * 3 + 2] - F[e + 1] - F[e + 9];
      if (L.fresh) { f.x = W.wx; f.z = W.wz; f.yaw = way; f.down = on; f.q = -1; f.ex = f.ez = f.ea = f.vx = f.vz = f.va = f.up = 0; }
      // halted in mid step: the foot in the air comes down where it is, and as soon as it is known how the body will stand, there (or on the way there: it steps
      // over a moment later)
      if (!f.down && f.q < 0 && (o.still || (!moving && on))) {
        f.x += (f.ax * T.c + f.az * T.s1) * K; f.z += (f.az * T.c - f.ax * T.s1) * K; f.own = 1; f.down = true; f.up = Math.max(0, f.high); f.h = 0; f.lost = true; settle(f, 0.2 * slow); // (its spot from here on is right under the ankle)
      }
      if (f.lost && !o.still) {
        const dx = f.x - W.wx, dz = f.z - W.wz, d = len2(dx, dz) + 1e-6, l = Math.min(d, 0.16 * size * K) / d / o.lead; f.lost = false;
        if (f.q >= 0 && !moving) {
          if (f.up < 0.06 * size) { f.q = -1; air--; L.wait = 0; } // (all but down: it stands there, and steps from there when it is its turn. It slid along the ground)
          else { settle(f, (0.15 + 0.26 * Math.min(1, d / (size * K))) * slow); f.h = Math.max(0, (0.05 + 0.12 * Math.min(1, d / (0.4 * size * K))) * size - f.up); f.lx = dx * l; f.lz = dz * l; L.wait = f.dur + rest; }
        }
      }
      if (f.q >= 0) { // a step of its own, to where it should stand: it lifts, goes over (g), is there a little before it is down
        f.q += dt / f.dur; const g = smooth((f.q - 0.05) / 0.8); let tx = W.wx, tz = W.wz; if (ta) { toWorld(T, mx * ct + mz * st, mz * ct - mx * st, W); tx = W.wx; tz = W.wz; toWorld(T, mx, mz, W); } tx += o.lead * f.lx; tz += o.lead * f.lz;
        if (f.q >= 1) { f.q = -1; f.down = true; f.up = 0; f.up0 = 0; air--; if (!o.still) { f.x = tx; f.z = tz; f.yaw = way + ta; } }
        else { if (!o.still) { f.x = f.sx + (tx - f.sx) * g; f.z = f.sz + (tz - f.sz) * g; f.yaw = f.sa + wrap(way + ta - f.sa) * g; } f.up = Math.sin(Math.PI * Math.pow(f.q, 0.85)) * f.h + f.up0 * (1 - smooth(f.q)); }
        if (moving && !on && !o.still) { f.q = -1; f.down = false; f.ex = f.x - W.wx; f.ez = f.z - W.wz; f.ea = wrap(f.yaw - way); f.vx = f.vz = f.va = 0; } // (off it goes: the walk takes the foot over)
      } else if (f.down) {
        if (!on && !o.still) { f.down = false; f.ex = f.x - W.wx; f.ez = f.z - W.wz; f.ea = wrap(f.yaw - way); f.vx = f.vz = f.va = 0; air++; }
        else {
          const dx = f.x - W.wx, dz = f.z - W.wz, w = wrap(f.yaw - way), spot = 0.24 * size; let d = len2(dx, dz) / K, far = d / spot + Math.abs(w) / 0.62;
          // (in a turn: how far it is behind it, a foot that has just stepped ahead of the body is where it should be)
          if (ta) { toWorld(T, mx * ct + mz * st, mz * ct - mx * st, W); d = len2(f.x - W.wx, f.z - W.wz) / K; far = (d - 2 * Math.sin(Math.abs(ta) / 2) * len2(mx, mz)) / spot + (Math.abs(wrap(w - ta)) - Math.abs(ta)) / 0.62; toWorld(T, mx, mz, W); }
          if (Math.abs(w) > 0.95) f.yaw = way + Math.sign(w) * 0.95; // (the body turned on: the foot turns on its ball)
          // out of place: a step, one foot at a time, the worse one first; when all is quiet a smaller fault will do
          L.off[i] = far; const lim = moving ? 2.2 : n > 2 && Math.abs(ta) > 0.05 ? 0.15 : L.calm > 0.5 ? 0.45 : n > 2 ? 0.7 : 1; // (four legs start round at once: the last one has to wait for the others)
          // (walking on, and left behind further than any step goes: at once, whatever the others do)
          const z1 = (sz + (dx * ux + dz * uz) / K - zn) * o.on, side = Math.abs(dx * uz - dz * ux) / K, late = moving && (z1 < -(o.half * k + 0.12 * size) || z1 > o.half * k + 0.3 * size || side > 0.3 * size);
          if (late || far > lim && air < (n > 2 ? 2 : 1) && (L.wait <= 0 || L.dy < -0.08 * size)) { // (nor does it wait when the body has to go down for its feet)
            let worst = true; if (!late) for (let j = 0; j < n; j++) if (j !== i && L.f[j].down && L.f[j].q < 0 && L.off[j] > far + 1e-3) worst = false;
            if (worst) { settle(f, (0.24 + 0.1 * Math.min(1, d / (0.5 * size))) * quick * slow); f.h = (0.05 + 0.12 * Math.min(1, d / (0.4 * size))) * size; const l = ta ? 0 : Math.min(1, 0.1 * size / (d + 1e-6)); f.lx = -dx * l; f.lz = -dz * l; air++; L.wait = f.dur * (n > 2 ? 0.45 : 0.75); stat.stepping++; }
          }
        }
      }
      if (f.q < 0 && f.up) f.up = f.up > 1e-3 ? f.up * (1 - E[T07]) : 0; // (what is left of a step of its own that the walk took over)
      if (!f.down) {
        die(f, wd, ed, dt);
        f.x = W.wx + f.ex; f.z = W.wz + f.ez; f.yaw = way + f.ea;
        if (on) { f.down = true; f.ex = f.ez = f.ea = 0; }
      }
      // back into the model: the spot, the way it points, the ground there
      const wx = (f.x - T.x) / K, wz = (f.z - T.z) / K, w = L.w, x = mx + (wx * T.c - wz * T.s1 - mx) * w, z = mz + (wx * T.s1 + wz * T.c - mz) * w, fy = th + wrap(f.yaw - yaw - th - F[e + 7]) * w;
      hs[i] = under(T, x, z, f, size, L.now) * w;
      // it lies on the slope as it stands, and less so in mid air; that much higher it goes, or its toes would brush the slope
      const u = f.q >= 0 ? f.q : f.down ? 1 : F[e + 3], air1 = u < 0.85 ? Math.sin(Math.PI * u / 0.85) : 0, lay = 1 - 0.45 * air1 * air1; f.sl = f.sl < 0 ? lay : f.sl + (lay - f.sl) * E[T06]; hs[i] += (1 - f.sl) * len2(f.gx, f.gz) * 0.24 * size * w;
      const R = onSlope(TILT[i], f.gx * f.sl * w, f.gz * f.sl * w, fy);
      // (a foot that has come down before its clip put it down, or that steps on its own: the ankle as it stands, eased over)
      const own = f.q >= 0 || (f.down && F[e + 2] < 0.5) ? 1 : 0; f.own = L.fresh ? own : f.own + (own - f.own) * E[T05]; const y0 = oy + (F[e + 5] - oy) * f.own, z0 = oz * (1 - f.own); f.high = f.down ? 0 : oy - F[e + 5];
      A[i][0] = x + R[0] * ox + R[1] * y0 + R[2] * z0; A[i][1] = hs[i] + f.up * w + R[3] * ox + R[4] * y0 + R[5] * z0; A[i][2] = z + R[6] * ox + R[7] * y0 + R[8] * z0;
      f.ax = A[i][0] - x; f.az = A[i][2] - z; f.mx = x; f.mz = z; f.my = fy; f.on = on ? 1 : 0; f.sw = F[e + 3];
    }
  }

  // a state for a body met for the first time, or again after a while (size: its legs against a man's, slow: how much longer such legs take for a step)
  const LEGS_OF = new Map();
  const legOf = (m) => { let l = LEGS_OF.get(m.kind); if (l == null) { const q = PARTS[m.kind].legs[0], c = m.pk.clips[m.style.idle], X = jointsOf(m.pk, m.kind, m.pk.skels + c[0]), D = (a, b) => len3(X[a * 3] - X[b * 3], X[a * 3 + 1] - X[b * 3 + 1], X[a * 3 + 2] - X[b * 3 + 2]); LEGS_OF.set(m.kind, l = q.knee < 0 ? D(q.hip, q.foot) : D(q.hip, q.knee) + D(q.knee, q.foot)); } return l; };
  // (most: how fast it can turn on the spot, rad a second: a horse slower than a man, a walking machine slower still)
  const fresh = (kind, n, size, T, most) => ({ kind, most: most / Math.max(1, Math.sqrt(size * T.S / 7.2)) ** 3, f: Array.from({ length: n }, newFoot), off: new Float64Array(5), size, slow: Math.sqrt(size * T.S / 7.2), w: 1, wait: 0, calm: 0, fresh: true, dy: 0, th: 0, mv: 0, k: 1, seed: rnd(),
    v: new Float64Array(10), hx: 0, hz: 0, vl: 0, ve: 0, yaw: null, rate: 0, tv: 0, look: 0, lookP: 0, lookT: 0, side: rnd() < 0.5 ? -1 : 1, sideT: 1 + rnd() * 5, br: rnd() * TAU, eff: 0, sl: 0, sr: 0, ph: 0, s: 0.5, stp: null, heavy: null, lr: 0, vy: null, turn: 0, pitch: 0, roll: 0, at: -1, now: 0, kept: null,
    tail: new Float64Array(12), BM: mat(), b0: vec(), b1: vec(), busy: 0, px: 0, pz: 0, swish: 2 + rnd() * 5 });
  function stateOf(r, slot, m, T, st) {
    let L = r[slot]; if (!L || L.kind !== m.kind || L.now < st.now - 0.25 || len2(T.x - L.px, T.z - L.pz) > T.S * L.size * 3) { L = r[slot] = fresh(m.kind, m.legs ? m.legs.length : PARTS[m.kind].legs.length, m.size || legOf(m) / 0.87, T, PARTS[m.kind] && !PARTS[m.kind].two ? 4 : 9); if (m.most) L.most = Math.min(L.most, m.most / L.slow); } // (new, out of sight for a while, or put somewhere else)
    L.now = st.now; L.px = T.x; L.pz = T.z; L.w = st.w; return L;
  }
  // a spring that follows `to` (w: how quick, z: 1 without swinging over). v[i] is where it is, v[i + 1] how fast it goes: L.v holds a body's: how far its head has
  // turned (HY, HP), how it leans (LEAN, BANK), which way its weight is (SH)
  const HY = 0, HP = 2, LEAN = 4, BANK = 6, SH = 8;
  const spring = (v, i, to, w, z, dt) => { const n = dt > 0.02 ? Math.ceil(dt / 0.02) : 1, h = dt / n, a = w * w * h, b = 2 * z * w * h; let x = v[i], u = v[i + 1]; for (let k = 0; k < n; k++) { u += a * (to - x) - b * u; x += u * h; } v[i] = x; v[i + 1] = u; };

  // what every body has in common: how fast it goes, turns, breathes; where it looks. st: { moving, spd (metres a second along the way it goes, back: below 0),
  // look (rad left of ahead, null: nothing to look at), lookP (rad down), busy (0..1: it strikes or shoots), kp, kr (a blow taken: bowed ahead, tipped to its right, rad) }; part: how much of its speed it feels (a rider)
  function common(L, T, dt, st, clip, part = 1) {
    L.wait -= dt; const yaw = T.yaw; L.busy += (st.busy - L.busy) * (L.fresh ? 1 : E[st.busy > L.busy ? T05 : T15]); // (into a blow at once, out of it gently)
    if (L.yaw == null) L.yaw = yaw; const rate = dt > 0 ? wrap(yaw - L.yaw) / dt : 0; L.yaw = yaw; L.rate += (clamp(rate, -8, 8) - L.rate) * E[T07];
    L.mv += ((clip ? 1 : 0) - L.mv) * E[T10];
    const v = clip ? st.spd * part : 0, quiet = !clip && Math.abs(L.rate) < 0.3 && L.busy < 0.1; L.calm = quiet ? Math.min(1, L.calm + dt * 2) : 0;
    L.vl += (v - L.vl) * E[T32]; L.ve = v - L.vl; // (how much faster it goes than a moment ago: it leans into that)
    L.eff += ((clip ? clamp(Math.abs(v) / 4, 0, 1) : 0) - L.eff) * E[clip ? T5S : T9S]; L.br += dt * TAU * (0.24 + 0.5 * L.eff);
    // it looks at the enemy; else about, now and then, on the march less and for a moment only
    L.lookT -= dt; if (L.lookT <= 0) { const go = clip ? 0.55 : 1, r = rnd(); if (L.look && r < (clip ? 0.8 : 0.45)) { L.look = 0; L.lookP = 0.02; L.lookT = (clip ? 2 : 1.2) + rnd() * 4; } else { L.look = (rnd() * 2 - 1) * 0.95 * go; L.lookP = (rnd() - 0.35) * 0.22; L.lookT = (clip ? 0.5 : 0.9) + rnd() * (clip ? 0.9 : 2.6); } }
    const at = st.look != null, y = at ? clamp(st.look, -1.15, 1.15) : clamp(L.look + L.rate * 0.16, -1.1, 1.1), p = at ? clamp(st.lookP || 0, -0.4, 0.4) : L.lookP;
    const q = Math.sqrt(Math.max(1, L.size)); // (a big head turns slowly)
    spring(L.v, HY, y * (1 - 0.75 * L.busy), (at ? 13 : 8.5) / q, 0.9, dt); spring(L.v, HP, p * (1 - L.busy), 9 / q, 1, dt);
  }
  // slope of the ground where it stands, ahead and to its left, evened out over its own length
  function slope(L, T, dt, len) {
    const k = T.S * T.sw * len, s = T.s1, c = T.c, f = (ground(T.x + s * k, T.z + c * k) - ground(T.x - s * k, T.z - c * k)) / (2 * len * T.S * T.sy), l = (ground(T.x + c * k, T.z - s * k) - ground(T.x - c * k, T.z + s * k)) / (2 * len * T.S * T.sy);
    const e = L.fresh ? 1 : E[T12]; L.sl += (clamp(f, -0.8, 0.8) - L.sl) * e; L.sr += (clamp(l, -0.8, 0.8) - L.sr) * e;
  }

  const joint = (o, i) => { o[0] = J[i * 3]; o[1] = J[i * 3 + 1]; o[2] = J[i * 3 + 2]; };
  // belly, chest, arms, head: each hangs on the one below (RP, p0, p1: the hips; RB, RC: the turns of belly and chest). b: the breath, yaw0, roll0: the head's own part
  // of what the body does
  function torso(d, at, n, L, b, w, lean, yaw0 = 0, roll0 = 0) {
    move(b1, RP, J, MAN.belly * 3, p0, p1); joint(b0, MAN.belly); move(c1, RB, J, MAN.chest * 3, b0, b1); joint(c0, MAN.chest);
    c1[1] += b * 0.004;
    broad(RA, RB, 1 + b * 0.005, 1, 1 + b * 0.012); part(d, at, MAN.belly, RA, b0[0], b0[1], b0[2], b1[0], b1[1], b1[2]);
    broad(RA, RC, 1 + b * 0.009, 1, 1 + b * 0.02); part(d, at, MAN.chest, RA, c0[0], c0[1], c0[2], c1[0], c1[1], c1[2]);
    // (arms and weapon go with the chest, the shoulders rising a little as it fills)
    for (const i of ARMS) if (i < n) part(d, at, i, RC, c0[0], c0[1], c0[2], c1[0], c1[1] + b * 0.004, c1[2]);
    move(n1, RC, J, MAN.head * 3, c0, c1); euler(RH, yaw0 + L.v[HY] * w, L.v[HP] * w + lean * 0.35 - b * 0.004, roll0 - L.v[HY + 1] * 0.012 * w); part(d, at, MAN.head, RH, J[MAN.head * 3], J[MAN.head * 3 + 1], J[MAN.head * 3 + 2], n1[0], n1[1], n1[2]);
  }

  // the arms of one who fights hand to hand (fray.js): upper arm, forearm and weapon led from where the clip has them toward where they are to point, about shoulder, elbow and wrist. After torso()
  const M1 = mat(), M2 = mat(), M3 = mat(), Q1 = mat(), S1a = vec(), E1a = vec(), W1a = vec(), DA = vec(), WD = vec();
  // o: the turn that takes the unit direction a by the share k of the way to v[i..], at most `most` rad
  function toward(o, a, v, i, k, most) {
    let x = v[i], y = v[i + 1], z = v[i + 2]; const l = len3(x, y, z) || 1; x /= l; y /= l; z /= l; let ax = a[1] * z - a[2] * y, ay = a[2] * x - a[0] * z, az = a[0] * y - a[1] * x; const s = len3(ax, ay, az), c = a[0] * x + a[1] * y + a[2] * z, th = Math.min(most, Math.atan2(s, c) * k);
    if (s < 1e-5) { o.fill(0); o[0] = o[4] = o[8] = 1; return o; } ax /= s; ay /= s; az /= s; const C = Math.cos(th), S = Math.sin(th), q = 1 - C;
    o[0] = C + ax * ax * q; o[1] = ax * ay * q - az * S; o[2] = ax * az * q + ay * S; o[3] = ax * ay * q + az * S; o[4] = C + ay * ay * q; o[5] = ay * az * q - ax * S; o[6] = ax * az * q - ay * S; o[7] = ay * az * q + ax * S; o[8] = C + az * az * q; return o;
  }
  const times = (o, A, B) => { for (let r = 0; r < 9; r += 3) for (let c = 0; c < 3; c++) Q1[r + c] = A[r] * B[c] + A[r + 1] * B[3 + c] + A[r + 2] * B[6 + c]; o.set(Q1); return o; };
  const turnBy = (o, R, x, y, z) => { o[0] = R[0] * x + R[1] * y + R[2] * z; o[1] = R[3] * x + R[4] * y + R[5] * z; o[2] = R[6] * x + R[7] * y + R[8] * z; const l = len3(o[0], o[1], o[2]) || 1e-6; o[0] /= l; o[1] /= l; o[2] /= l; return l; };
  function arm(d, at, up, fore, hand, held, V, iu, iv, k, iw, kw, armed) {
    const s = up * 3, e = fore * 3, h = hand * 3; move(S1a, RC, J, s, c0, c1);
    let l = turnBy(DA, RC, J[e] - J[s], J[e + 1] - J[s + 1], J[e + 2] - J[s + 2]); toward(M1, DA, V, iu, k, 1.5); times(M1, M1, RC); part(d, at, up, M1, J[s], J[s + 1], J[s + 2], S1a[0], S1a[1], S1a[2]);
    l = turnBy(DA, M1, J[e] - J[s], J[e + 1] - J[s + 1], J[e + 2] - J[s + 2]); for (let i = 0; i < 3; i++) E1a[i] = S1a[i] + DA[i] * l;
    l = turnBy(DA, M1, J[h] - J[e], J[h + 1] - J[e + 1], J[h + 2] - J[e + 2]); toward(M2, DA, V, iv, k, 1.9); times(M2, M2, M1); part(d, at, fore, M2, J[e], J[e + 1], J[e + 2], E1a[0], E1a[1], E1a[2]);
    l = turnBy(DA, M2, J[h] - J[e], J[h + 1] - J[e + 1], J[h + 2] - J[e + 2]); for (let i = 0; i < 3; i++) W1a[i] = E1a[i] + DA[i] * l;
    if (armed && kw > 0) { turnBy(DA, M2, WD[0], WD[1], WD[2]); toward(M3, DA, V, iw, kw, 1.9); times(M2, M3, M2); }
    for (const i of [hand, held]) part(d, at, i, M2, J[h], J[h + 1], J[h + 2], W1a[0], W1a[1], W1a[2]);
  }
  function arms(d, at, m, ro, V, k) {
    if (V[KR] * k > 0.01) arm(d, at, MAN.armR, MAN.foreR, MAN.handR, MAN.heldR, V, UR, FR, V[KR] * k, WR, V[KW] * k, fray.weapon(m, ro, WD));
    if (V[KL] * k > 0.01) arm(d, at, MAN.armL, MAN.foreL, MAN.handL, MAN.heldL, V, UL, FL, V[KL] * k, 0, 0, false);
  }

  // ---------------------------------------------------------------- a soldier, a dwarf, a giant on two legs
  // m: the model, a: its clip's state (animate() in skins.js), ro: its rows, T: { x, y, z, yaw, S (world px a metre), sw, sy }, st: see common(), and w: how much of
  // all this (0..1: it fades out far from the camera), dir (rad left of ahead: which way it goes), back: it goes backwards. Returns the place of its parts
  function soldier(r, slot, m, a, ro, T, st, dt) {
    tick(dt); const P = PARTS[m.kind]; T.c = Math.cos(T.yaw + Math.PI / 2); T.s1 = Math.sin(T.yaw + Math.PI / 2);
    const L = stateOf(r, slot, m, T, st), c = m.pk.clips[a.clip], g = c && c[8] ? c : null; common(L, T, dt, st, g); slope(L, T, dt, 0.5 * L.size);
    jointsIn(m, ro, J); const n = P.n;
    // which way the legs go: turned toward the way it walks when that is not where it looks (up to three quarters of a right angle)
    const th0 = g ? clamp(st.dir || 0, -1.3, 1.3) : 0; L.th += (th0 - L.th) * (L.fresh ? 1 : E[T11]); const th = L.th * st.w;
    L.k = g ? a.k || 1 : 1; // (skins.js counts the walk by the same length)
    const rise = clipFeet(m, ro, a.fade > 0, g) * st.w, Q = st.fr && st.fr.k > 0.004 ? st.fr : null, fk = Q ? Q.k * st.w * (1 - L.mv) : 0, V = Q ? Q.v : null, tw = Q ? V[TWIST] * fk : 0, bd = Q ? V[BEND] * fk : 0, rl = Q ? V[ROLL] * fk : 0;
    if (Q && !g && fk > 0.2) { const f = Q.lead, b = 1 - f, sf = f ? -1 : 1, e = V[LUNGE], z = L.size, k = Math.min(1, fk * 1.25), to = (i, x, y, w) => { SP[i * 3] += (x * z - SP[i * 3]) * k; SP[i * 3 + 1] += (y * z - SP[i * 3 + 1]) * k; SP[i * 3 + 2] += (w - SP[i * 3 + 2]) * k; }; to(f, sf * 0.12, 0.46 * e, sf * 0.1); to(b, -sf * 0.17, -0.4 * e, -sf * 0.75); } // (he fights with his feet apart, one ahead and the other turned out behind him, and steps into the blow: fray.js)
    HOW.lead = 0.6; HOW.still = g && st.still; HOW.half = g ? g[8].L / 2 : 9; HOW.on = st.spd < 0 ? -1 : 1; HOW.base = 1; HOW.plant = !g && fk > 0.2; feet(L, T, dt, th, L.k, !!g, HOW); HOW.plant = false; // (plant: both his feet are for standing on, whatever his clip does with them)
    // ---- the body
    const w = st.w, mv = L.mv * w, id = (1 - L.mv) * w * (1 - L.busy), G = GAIT[g ? roleOf(a.clip) : 'gait1'] || GAIT.gait1, B = BUILDS[m.race] || BUILDS.hum;
    if (g) L.ph = mod1(a.ph + g[8].ph[0]), L.s = g[8].s; const ph = (L.ph || 0) * TAU, over = Math.cos(ph - Math.PI * (L.s || 0.5)), reach = Math.cos(ph);
    // standing: the weight goes to one leg, stays a while and goes to the other
    L.sideT -= dt; if (L.sideT <= 0) { L.sideT = 3 + rnd() * 6; L.side = L.side > 0.3 || L.side < -0.3 ? (rnd() < 0.25 ? 0 : -Math.sign(L.side)) : rnd() < 0.5 ? 1 : -1; L.side *= 0.7 + rnd() * 0.3; }
    spring(L.v, SH, L.f[0].q >= 0 ? -1 : L.f[1].q >= 0 ? 1 : L.side * L.calm, L.f[0].q >= 0 || L.f[1].q >= 0 ? 10 : 3.2, 1, dt); // (a foot that lifts leaves the weight on the other)
    const sway = over * G[0] * B[0] * mv + L.v[SH] * 0.042 * id, list = over * G[1] * B[1] * mv + L.v[SH] * 0.06 * id, turn = -reach * G[2] * B[2] * mv * Math.min(1.1, L.k);
    // leaning: into a start, against a stop, into a turn, up a slope and back from one
    const sl = L.sl * w; spring(L.v, LEAN, clamp(L.ve * 0.085, -0.2, 0.26) + (sl > 0 ? sl * 0.42 : sl * 0.25) * (0.4 + 0.6 * L.mv), 9, 0.75, dt); spring(L.v, BANK, clamp(L.vl * L.rate * 0.03, -0.2, 0.2), 8, 0.8, dt);
    const lean = (L.v[LEAN] + (st.kp || 0)) * w * (1 - 0.7 * L.busy), bank = (L.v[BANK] - (st.kr || 0)) * w * (1 - 0.7 * L.busy);
    // breathing: in a little quicker than out
    const bp = Math.sin(L.br + 0.35 * Math.sin(L.br)), amp = (0.75 + 1.9 * L.eff) * B[3] * w * (1 - 0.6 * L.mv) * (1 - 0.6 * L.busy), b = bp * amp;
    // the hips
    const mx = (L.f[0].mx + L.f[1].mx) / 2 - (F[0] + F[NF]) / 2, mz = (L.f[0].mz + L.f[1].mz) / 2 - (F[1] + F[NF + 1]) / 2; // (standing on feet a little out of place, the body stands between them)
    const px = sway * Math.cos(th) + clamp(mx, -0.08, 0.08) * 0.6 * id, pz = -sway * Math.sin(th) + clamp(mz, -0.08, 0.08) * 0.6 * id;
    euler(RP, th * 0.72 + turn + tw * 0.38, lean * 0.3 + bd * 0.2, -bank * 0.35 + list + rl * 0.3); euler(RB, th * 0.36 + turn * 0.1 + tw * 0.72, lean * 0.62 - b * 0.006 + bd * 0.6, -bank * 0.7 - list * 0.25 + rl * 0.7);
    const cy = L.v[HY] * 0.2 * w * (1 - L.busy), cr = -bank - list * 0.55 * B[4]; euler(RC, th * 0.06 - turn * 0.75 * B[4] + cy + tw, lean - b * 0.018 + bd, cr + rl);
    for (let e = 0; e < 3; e++) { p0[e] = J[e]; p1[e] = J[e]; } p1[0] += px; p1[2] += pz; if (Q) { const k = g ? 0 : 0.9 * fk; p1[0] -= J[0] * k; p1[2] += V[HIPS] * fk * L.size - J[2] * k; } // (his own step takes the place of the one in the clip)
    const lh = H; let dy = 9;
    // halted with its feet still where the walk left them, it stays over them, and gets to where its clip has it as they step there
    let hx = 0, hz = 0; if (!g || L.hx || L.hz) {
      if (!g) { // (OUT: how far to the side each leg reaches from there, the hips a little lower at the most)
        for (let i = 0; i < 2; i++) {
          const q = P.legs[i], o = q.hip * 3, kn = q.knee * 3, an = q.foot * 3, f = L.f[i]; OUT[i] = -1; if (!f.down || (f.q >= 0 && f.q < 0.5)) continue; move(lh[i], RP, J, o, p0, p1);
          const l = len3(J[o] - J[kn], J[o + 1] - J[kn + 1], J[o + 2] - J[kn + 2]) + len3(J[kn] - J[an], J[kn + 1] - J[an + 1], J[kn + 2] - J[an + 2]), v = lh[i][1] + rise + Math.min(hs[0], hs[1]) - 0.02 * L.size - A[i][1]; OUT[i] = Math.sqrt(Math.max(0, l * l * 0.998 - v * v));
        }
        for (let t = 0; t < 8; t++) { const i = t & 1, ex = A[i][0] - lh[i][0] - hx, ez = A[i][2] - lh[i][2] - hz, D = len2(ex, ez); if (OUT[i] >= 0 && D > OUT[i]) { const q = (1 - OUT[i] / D) * (t < 7 ? 1 : 0.5); hx += ex * q; hz += ez * q; } }
      }
      const D = len2(hx, hz), most = 0.5 * L.size, k = D > most ? most / D : 1, e = L.fresh ? 1 : E[D > len2(L.hx, L.hz) ? T02 : T12]; L.hx += (hx * k - L.hx) * e; L.hz += (hz * k - L.hz) * e; if (!D && len2(L.hx, L.hz) < 1e-4) L.hx = L.hz = 0;
      p1[0] += L.hx * w; p1[2] += L.hz * w;
    }
    // how high the hips can ride: as the clip has them, higher for a shorter step, lower on a slope, and never out of reach of a foot that stands
    const Lh = g ? g[8].L / 2 : 0, l0 = len3(J[9] - J[12], J[10] - J[13], J[11] - J[14]) + len3(J[12] - J[15], J[13] - J[16], J[14] - J[17]);
    let up = 0; if (g && l0 > Lh * 1.02) { const R2 = (l0 * 0.985) ** 2, x = Lh * L.k; up = (Math.sqrt(Math.max(0.04, R2 - x * x)) - Math.sqrt(Math.max(0.04, R2 - Lh * Lh))) * 0.7; }
    for (let i = 0; i < 2; i++) {
      const q = P.legs[i], o = q.hip * 3, kn = q.knee * 3, an = q.foot * 3; move(lh[i], RP, J, o, p0, p1);
      const l = len3(J[o] - J[kn], J[o + 1] - J[kn + 1], J[o + 2] - J[kn + 2]) + len3(J[kn] - J[an], J[kn + 1] - J[an + 1], J[kn + 2] - J[an + 2]), ex = A[i][0] - lh[i][0], ez = A[i][2] - lh[i][2], h2 = l * l * 0.998 - ex * ex - ez * ez;
      const room = A[i][1] + Math.sqrt(Math.max(h2, l * l * 0.09)) - lh[i][1], f = L.f[i]; // (the highest the hips may be for this foot)
      dy = Math.min(dy, room + (f.down && f.q < 0 ? 0 : g ? 0.25 * (1 - smooth((f.sw - 0.55) / 0.4)) : 0.12));
    }
    dy = Math.min(dy, up + rise + Math.max(0, Math.min(hs[0], hs[1])) * 0.9) * w; const e = L.fresh ? 1 : E[dy < L.dy ? T045 : T15]; L.dy += (dy - L.dy) * e;
    p1[1] += L.dy + b * 0.0015;
    const at = poses.place(n), d = poses.POSE.data; part(d, at, MAN.pelvis, RP, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2]);
    for (let i = 0; i < 2; i++) {
      const q = P.legs[i], o = q.hip * 3, kn = q.knee * 3, an = q.foot * 3; move(lh[i], RP, J, o, p0, p1);
      hc[0] = J[o]; hc[1] = J[o + 1]; hc[2] = J[o + 2]; kc[0] = J[kn]; kc[1] = J[kn + 1]; kc[2] = J[kn + 2]; ac[0] = J[an]; ac[1] = J[an + 1]; ac[2] = J[an + 2];
      leg(d, at, q.hip, q.knee, hc, kc, ac, lh[i], A[i], L.f[i].my * 0.6 + (th * 0.72 + turn) * 0.4, 1);
      part(d, at, q.foot, TILT[i], ac[0], ac[1], ac[2], A[i][0], A[i][1], A[i][2]);
    }
    torso(d, at, n, L, b, w, lean + (Q ? V[HEAD] * fk * 2.8 : 0), th * 0.04, -bank * 0.35 - list * 0.1);
    if (Q && Q.arms) arms(d, at, m, ro, V, fk);
    L.fresh = false; stat.posed++; L.at = at; return poses.ref(at);
  }

  // ---------------------------------------------------------------- a beast: four legs (a treant: five roots), a neck, a tail
  // the same as soldier(); its body lies along the slope, its neck keeps the head level. L.BM, L.b0, L.b1: how the body has moved (for the rider)
  function beast(r, slot, m, a, ro, T, st, dt) {
    tick(dt); const P = PARTS[m.kind], K = BEASTS[m.kind] || BEASTS.elephant, tree = m.kind === 'treant'; T.c = Math.cos(T.yaw + Math.PI / 2); T.s1 = Math.sin(T.yaw + Math.PI / 2);
    const L = stateOf(r, slot, m, T, st), c = m.pk.clips[a.clip], g = c && c[8] ? c : null, w = st.w, sz = L.size, q = Math.sqrt(sz); common(L, T, dt, st, g); slope(L, T, dt, (tree ? 0.4 : 0.8) * sz);
    jointsIn(m, ro, J); const n = P.n, nl = P.legs.length, th0 = g && !tree ? clamp(st.dir || 0, -0.9, 0.9) : tree && g ? st.dir || 0 : 0; L.th += wrap(th0 - L.th) * (L.fresh ? 1 : E[T18]); const th = L.th * w;
    L.k = g ? a.k || 1 : 1; const rise = clipFeet(m, ro, a.fade > 0, g) * w; HOW.lead = 0.5; HOW.still = g && st.still; HOW.half = g ? g[8].L / 2 : 9; HOW.on = st.spd < 0 ? -1 : 1; HOW.base = tree ? 1 : 0.4; feet(L, T, dt, th, L.k, !!g, HOW);
    // the body: over the feet that stand, along the ground, into the turn
    const mv = L.mv * w, id = (1 - L.mv) * w * (1 - L.busy), role = g ? roleOf(a.clip) : '', heavy = L.heavy == null ? (L.heavy = !m.pk.clips[m.kind + '.run'] && !tree) : L.heavy, G = WALKS[heavy || tree ? 'heavy' : role || 'walk'];
    if (g) L.ph = a.ph, L.stp = g[8]; let lr = 0, rear = 0, fore = 0, dip = 0;
    if (L.stp) for (let i = 0; i < 4 && i < nl; i++) { const ph = mod1(L.ph + L.stp.ph[i]), o = Math.cos(ph * TAU - Math.PI * L.stp.s), side = i % 2 ? -1 : 1; lr += o * side * 0.35; if (i > 1) rear += o * side * 0.5; else fore += Math.cos(ph * 2 * TAU - 2 * Math.PI * L.stp.s) * 0.5; const u = ph / 0.22; if (u < 1) dip += Math.sin(Math.PI * Math.sqrt(u)); }
    L.sideT -= dt; if (L.sideT <= 0) { L.sideT = 4 + rnd() * 8; L.side = L.side ? 0 : (rnd() < 0.5 ? -1 : 1) * (0.6 + rnd() * 0.4); } spring(L.v, SH, L.side * L.calm, 2.4 / q, 1, dt);
    const sway = (lr * G[0] * mv + L.v[SH] * 0.03 * id) * sz, list = rear * G[1] * mv + L.v[SH] * 0.022 * id, turn = -rear * G[2] * mv;
    spring(L.v, LEAN, clamp(-L.ve * 0.022, -0.09, 0.09), 7 / q, 0.55, dt); spring(L.v, BANK, clamp(L.vl * L.rate * 0.02, -0.16, 0.16), 7 / q, 0.8, dt);
    const flat = tree ? 0.25 : 0.86, up = -Math.atan(L.sl) * flat, side = Math.atan(L.sr) * flat * 0.6, pitch = (up + L.v[LEAN] + (st.kp || 0) * 0.7) * w - fore * G[3] * mv, roll = (side - L.v[BANK] + (st.kr || 0) * 0.7) * w + list;
    const bp = Math.sin(L.br / Math.max(1, q) + 0.35 * Math.sin(L.br / Math.max(1, q))), b = bp * (0.8 + 1.8 * L.eff) * w * (1 - 0.7 * L.mv);
    euler(RP, turn + th * 0.4 * (tree ? 0 : 1), pitch, roll); for (let e = 0; e < 3; e++) { p0[e] = J[e]; p1[e] = J[e]; } p1[0] += sway;
    broad(RB, RP, 1 + b * 0.011, 1 + b * 0.005, 1); // (it breathes: a little wider and deeper)
    // how high it rides: over the ground under its feet, and no higher than its legs reach
    let sum = 0, cnt = 0, dy = 9; for (let i = 0; i < nl; i++) { const f = L.f[i], k = f.down ? 1 : 0.35; sum += hs[i] * k; cnt += k; }
    for (let i = 0; i < nl; i++) {
      const l = P.legs[i], o = l.hip * 3, kn = l.knee * 3, an = l.foot * 3, f = L.f[i]; move(H[i], RP, J, o, p0, p1);
      const D = len3(J[o] - J[an], J[o + 1] - J[an + 1], J[o + 2] - J[an + 2]), len = l.knee < 0 ? D * K.most : Math.max(D, (len3(J[o] - J[kn], J[o + 1] - J[kn + 1], J[o + 2] - J[kn + 2]) + len3(J[kn] - J[an], J[kn + 1] - J[an + 1], J[kn + 2] - J[an + 2])) * (1 + (K.most - 1) * 0.6));
      const ex = A[i][0] - H[i][0], ez = A[i][2] - H[i][2], room = A[i][1] + Math.sqrt(Math.max(len * len - ex * ex - ez * ez, len * len * 0.2)) - H[i][1]; dy = Math.min(dy, room + (f.down && f.q < 0 ? 0 : 0.3 * sz));
    }
    dy = Math.max(Math.min(dy, rise + sum / (cnt || 1) - dip * G[5] * mv * sz), -0.2 * sz) * w; L.dy += (dy - L.dy) * (L.fresh ? 1 : ease(dt, 0.07 * q)); p1[1] += L.dy;
    const at = poses.place(n), d = poses.POSE.data; part(d, at, BEAST.body, RB, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2]);
    for (let i = 0; i < nl; i++) {
      const l = P.legs[i], o = l.hip * 3, kn = l.knee * 3, an = l.foot * 3; move(H[i], RB, J, o, p0, p1); hc[0] = J[o]; hc[1] = J[o + 1]; hc[2] = J[o + 2]; ac[0] = J[an]; ac[1] = J[an + 1]; ac[2] = J[an + 2];
      if (l.knee < 0) root(d, at, l.hip, hc, ac, H[i], A[i]); else { kc[0] = J[kn]; kc[1] = J[kn + 1]; kc[2] = J[kn + 2]; hind(d, at, l.hip, l.knee, hc, kc, ac, H[i], A[i], L.f[i].my * 0.5 + turn * 0.5, K.most); }
      part(d, at, l.foot, TILT[i], ac[0], ac[1], ac[2], A[i][0], A[i][1], A[i][2]);
    }
    L.turn = turn; L.pitch = pitch; L.roll = roll;
    // neck and head: level where the body is not, first into a turn, toward what it looks at; a nod to each fore foot that comes down
    const hy = clamp(L.v[HY] * K.look, -K.look, K.look) * w, nod = fore * G[4] * mv, ny = turn * -0.8 + hy * K.neck + clamp(L.rate * 0.05, -0.2, 0.2) * w, sway2 = tree ? Math.sin(L.br * 0.35) * 0.03 * w : 0;
    euler(RN, ny, pitch * 0.45 + nod + L.v[HP] * 0.5 * w + b * 0.004, roll * 0.5 + sway2); const N = BEAST.neck * 3, Hd = BEAST.head * 3;
    move(b1, RB, J, N, p0, p1); part(d, at, BEAST.neck, RN, J[N], J[N + 1], J[N + 2], b1[0], b1[1], b1[2]); c0[0] = J[N]; c0[1] = J[N + 1]; c0[2] = J[N + 2];
    move(c1, RN, J, Hd, c0, b1); euler(RH, turn * -0.8 + hy, pitch * 0.2 - nod * 0.4 + L.v[HP] * w, roll * 0.25 - L.v[HY + 1] * 0.015 * w + sway2 * 1.6); part(d, at, BEAST.head, RH, J[Hd], J[Hd + 1], J[Hd + 2], c1[0], c1[1], c1[2]);
    if (K.tail) tail(L, m, K, d, at, dt, a.clip, role, lr, fore, mv, w); else for (let i = 0; i < 3; i++) part(d, at, BEAST.tail + i, RB, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2]);
    for (let e = 0; e < 3; e++) { L.b0[e] = p0[e]; L.b1[e] = p1[e]; } for (let i = 0; i < 9; i++) L.BM[i] = RP[i];
    L.fresh = false; stat.posed++; L.at = at; return poses.ref(at);
  }
  // the tail: three weights one behind the other. It stays behind when the body turns, swings against the hips, streams out at a run, hangs down on a slope,
  // and swishes now and then. t[i]: how far it is to the left, t[i + 3]: how it lies (rad down from straight back), t[i + 6], t[i + 9]: how fast that goes
  function tail(L, m, K, d, at, dt, clip, role, lr, fore, mv, w) {
    const t = L.tail, Q = K.tail, nT = PARTS[m.kind].tail, dyaw = L.rate * dt, q = Math.sqrt(L.size), run = role === 'run' ? 1 : role === 'trot' ? 0.5 : 0, as = lies(m, clip), to = mv > 0 && K[role]; L.swish -= dt;
    if (L.swish < -1.6 / Q[3]) L.swish = 2.5 + rnd() * 6 + (mv > 0.5 ? 3 : 0);
    const sw = L.swish < 0 ? Math.sin(-L.swish * Q[3] * TAU) * Math.sin(Math.PI * clamp(-L.swish * Q[3] / 1.6, 0, 1)) * Q[2] : 0, steps = dt > 0.02 ? Math.ceil(dt / 0.02) : 1, h = dt / steps;
    for (let i = 0; i < 3; i++) {
      const p = BEAST.tail * 3, b = p + i * 3, j = Math.min(i, Math.max(0, nT - 2)); TJ[i][0] = J[b]; TJ[i][1] = J[b + 1]; TJ[i][2] = J[b + 2];
      if (i >= nT) { part(d, at, BEAST.tail + i, RB, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2]); continue; }
      const now = Math.atan2(J[p + j * 3 + 1] - J[p + j * 3 + 4], J[p + j * 3 + 2] - J[p + j * 3 + 5]), sn = Math.sin(now), cs = Math.cos(now), share = i ? 1 : Q[4], wq = Q[1] * (1 - 0.14 * i) / q;
      t[i] = clamp(t[i] + dyaw * clamp(cs, 0, 1) * (0.5 + 0.25 * i), -1.1, 1.1);
      const toA = (-lr * Q[0] * mv + sw * (1 - 0.6 * run)) * share * (0.7 + 0.3 * i) + (i ? t[i - 1] * 0.55 : 0) - L.roll * 0.5, lie = as[j] + (to ? (to[j] - as[j]) * mv : 0) - fore * 0.05 * mv * (1 + run) * share + L.pitch * 0.75 * sn;
      if (L.fresh) { t[i + 3] = lie; t[i + 9] = 0; }
      for (let k = 0; k < steps; k++) { t[i + 6] += (wq * wq * (toA - t[i]) - 2 * 0.38 * wq * t[i + 6]) * h; t[i] += t[i + 6] * h; t[i + 9] += (wq * wq * wrap(lie - t[i + 3]) - 2 * 0.45 * wq * t[i + 9]) * h; t[i + 3] += t[i + 9] * h; }
      // left and right about the axis across the tail and straight up from it, then up and down about the one through its sides
      const A1 = t[i] * w, U = wrap(now - t[i + 3]) * w, C = Math.cos(A1), S = Math.sin(A1), cu = Math.cos(U), su = Math.sin(U), V = 1 - C, m11 = C + V * cs * cs, m12 = -V * cs * sn, m22 = C + V * sn * sn;
      RI[0] = C; RI[1] = -S * sn * cu - S * cs * su; RI[2] = S * sn * su - S * cs * cu; RI[3] = S * sn; RI[4] = m11 * cu + m12 * su; RI[5] = -m11 * su + m12 * cu; RI[6] = S * cs; RI[7] = m12 * cu + m22 * su; RI[8] = -m12 * su + m22 * cu;
      const R = TR[i]; for (let x = 0; x < 3; x++) for (let y = 0; y < 3; y++) R[x * 3 + y] = RP[x * 3] * RI[y] + RP[x * 3 + 1] * RI[3 + y] + RP[x * 3 + 2] * RI[6 + y];
      if (i) move(TJ[3], TR[i - 1], TJ[i], 0, TJ[i - 1], T1P[i - 1]); else move(TJ[3], RB, TJ[0], 0, p0, p1); const T1 = T1P[i]; T1[0] = TJ[3][0]; T1[1] = TJ[3][1]; T1[2] = TJ[3][2];
      part(d, at, BEAST.tail + i, R, TJ[i][0], TJ[i][1], TJ[i][2], T1[0], T1[1], T1[2]);
    }
  }
  // how the pieces of a tail lie in a clip, on the whole (rad down from straight back)
  const LIES = new WeakMap();
  function lies(m, clip) {
    let c = LIES.get(m.pk.clips); if (!c) LIES.set(m.pk.clips, c = {}); if (c[clip]) return c[clip];
    const q = m.pk.clips[clip], o = new Float32Array(2), p = BEAST.tail * 3; for (let j = 0; j < 2; j++) { let y = 0, z = 0; for (let f = 0; f < q[1]; f++) { const X = jointsOf(m.pk, m.kind, m.pk.skels + q[0] + f); y += X[p + j * 3 + 1] - X[p + j * 3 + 4]; z += X[p + j * 3 + 2] - X[p + j * 3 + 5]; } o[j] = Math.atan2(y, z); }
    return (c[clip] = o);
  }
  const T1P = [vec(), vec(), vec()];

  // ---------------------------------------------------------------- who sits on it
  // M: the mount's state after beast(); at0: where he sits on it in its clip (its model, metres), rs: the same spot in his own (metres, before his race's build).
  // His hips and legs go with the saddle, his back stays upright, his head is his own
  function rider(r, slot, m, a, ro, T, st, dt, M, at0, rs) {
    tick(dt); const P = PARTS[m.kind], L = stateOf(r, slot, m, T, st), w = st.w, n = P.n; common(L, T, dt, st, st.moving ? a : null, 0.4); jointsIn(m, ro, J);
    for (let e = 0; e < 3; e++) c0[e] = at0[e]; move(c1, M.BM, c0, 0, M.b0, M.b1); const kx = 1 / T.sw, ky = 1 / T.sy; // (the seat as it was, and where the mount has carried it)
    p0[0] = rs[0]; p0[1] = rs[1]; p0[2] = rs[2]; p1[0] = rs[0] + (c1[0] - c0[0]) * kx; p1[1] = rs[1] + (c1[1] - c0[1]) * ky; p1[2] = rs[2] + (c1[2] - c0[2]) * kx;
    const bp = Math.sin(L.br + 0.35 * Math.sin(L.br)), b = bp * (0.7 + 1.5 * L.eff) * w * (1 - 0.6 * L.busy), v = M.vy == null ? 0 : (c1[1] - M.vy) / Math.max(dt, 1e-3); M.vy = c1[1]; spring(L.v, LEAN, clamp(L.ve * 0.03 - v * 0.04, -0.16, 0.16), 10, 0.6, dt);
    const lean = L.v[LEAN] * w * (1 - 0.6 * L.busy), quiet = 1 - 0.7 * L.busy;
    const Q = st.fr && st.fr.k > 0.004 ? st.fr : null, fk = Q ? Q.k * w : 0, V = Q ? Q.v : null, tw = Q ? V[TWIST] * fk : 0, bd = Q ? V[BEND] * fk : 0;
    euler(RP, M.turn, M.pitch, M.roll); euler(RB, M.turn * 0.6 + tw * 0.6, M.pitch * 0.55 + lean * 0.5 + bd * 0.5, M.roll * 0.55); euler(RC, M.turn * 0.25 + L.v[HY] * 0.22 * w * quiet + tw, M.pitch * 0.22 + lean - b * 0.018 + bd, M.roll * 0.2);
    const at = poses.place(n), d = poses.POSE.data; for (const i of [0, 3, 4, 5, 6, 7, 8]) part(d, at, i, RP, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2]);
    torso(d, at, n, L, b, w, lean + bd); if (Q && Q.arms) arms(d, at, m, ro, V, fk); L.fresh = false; stat.posed++; L.at = at; return poses.ref(at);
  }

  // ---------------------------------------------------------------- a picture in which it is not worked out anew (view.js: far off, on a fast screen)
  // keep(): remembers the parts it has in this picture; again(): shows them once more
  function keep(L) { const n = PARTS[L.kind].n * 12, d = poses.POSE.data, o = L.at * 4, k = L.kept || (L.kept = new Float32Array(n)); for (let i = 0; i < n; i++) k[i] = d[o + i]; }
  function again(L) { const k = L.kept, n = k.length, at = poses.place(n / 12), d = poses.POSE.data, o = at * 4; for (let i = 0; i < n; i++) d[o + i] = k[i]; L.at = at; stat.posed++; return poses.ref(at); }

  // ---------------------------------------------------------------- a big walking machine (machines.js)
  // m: { kind: its name, size: its legs against a man's (model px), legs: [{ li, fwd (1: the knee bends ahead, -1: a hock), hip, knee, ank: [x, y, z] as it stands, toe:
  // how far the toes reach past the ankle }], h: the hips' height } in the frame of this file, in model px (T.S: world px a model px); ph: where its walk is (0..1).
  // Its walk is worked out as rig.js has it for the others (walkerLeg); three parts a leg (hip, shin, foot). Four legs come down one after the other (li: 0, 1 in
  // front, right and left, 3, 2 behind them), in the others two and two. Fills MO: how the hull moves
  const MO = { ref: 0, dx: 0, dy: 0, dz: 0, pitch: 0, roll: 0 }, RT0 = mat(), RK = mat();
  function machine(r, slot, m, ph, T, st, dt) {
    tick(dt); T.c = Math.cos(T.yaw + Math.PI / 2); T.s1 = Math.sin(T.yaw + Math.PI / 2); const L = stateOf(r, slot, m, T, st), w = st.w, n = m.legs.length, h = m.h, V = WALKER, two = n < 3, go = st.moving; common(L, T, dt, st, go ? m : null); slope(L, T, dt, 0.5 * L.size);
    const len = V.F + V.B, away = 1 - V.s, mm = len / V.s * away * -0.6; let lr = 0, dip = 0; L.k = go ? st.k : L.k;
    for (let i = 0; i < n; i++) {
      const q = m.legs[i], e = i * NF, p = mod1(ph + (q.li < 2 ? q.li / 2 : q.li === 3 ? 0.5 - 0.25 * w : 1 - 0.25 * w)), air = p > V.s, u = p / V.s, t = air ? (p - V.s) / away : 0, es = t * t * (3 - 2 * t), hz = q.hip[2], side = q.ank[0] >= 0 ? 1 : -1;
      // (standing: the leg as it is modelled)
      const x0 = !go ? q.ank[2] - hz : air ? h * (es * len - V.B + (2 * t * t * t - 3 * t * t + t) * mm) : h * (V.F - len * u), k = !go ? 0 : air ? V.toe + (-V.heel - V.toe) * es : smooth((u - 0.55) / 0.45) * V.toe - (1 - smooth(u / 0.16)) * V.heel;
      const rr = k > 0 ? q.toe : -q.toe * 0.5, ck = Math.cos(k), sk = Math.sin(k), ay = q.ank[1];
      F[e] = q.ank[0]; F[e + 1] = hz + x0; F[e + 2] = air && go ? 0 : 1; F[e + 3] = t; F[e + 4] = hz + h * (V.F - V.B) / 2; F[e + 5] = ay; F[e + 6] = F[e + 7] = F[e + 8] = F[e + 9] = 0; SP[i * 3] = F[e]; SP[i * 3 + 1] = F[e + 1]; SP[i * 3 + 2] = 0;
      AN[i * 3] = q.ank[0]; AN[i * 3 + 1] = rr * sk + ay * ck + (air && go ? t * t * (1 - t) * (1 - t) * 16 * V.lift * h : 0); AN[i * 3 + 2] = hz + x0 + rr - rr * ck + ay * sk; KP[i] = k;
      if (go) { lr += Math.cos(p * TAU - Math.PI * V.s) * side * (two ? 1 : 0.5); if (p < 0.13) dip += Math.sin(Math.PI * Math.sqrt(p / 0.13)); }
    }
    HOW.lead = 0.4; HOW.still = go && st.still; HOW.half = len * h / 2; HOW.on = st.spd < 0 ? -1 : 1; HOW.base = two ? 1 : 0; feet(L, T, dt, (L.th += ((go ? clamp(st.dir || 0, -1.3, 1.3) : 0) - L.th) * E[T25]) * w, L.k, go, HOW);
    const mv = L.mv * w; L.lr = (L.lr || 0) + (lr - (L.lr || 0)) * E[T08]; lr = L.lr;
    spring(L.v, LEAN, clamp(L.ve * 0.018, -0.05, 0.05), 5 / L.slow, 0.5, dt); spring(L.v, BANK, clamp(L.rate * 0.05, -0.05, 0.05), 5 / L.slow, 0.7, dt); spring(L.v, SH, dip, 16 / L.slow, 0.6, dt);
    const tilt = two ? 0.3 : 0.8, pitch = (-Math.atan(L.sl) * tilt + L.v[LEAN] + (st.kp || 0) * 0.6) * w + (two ? 0.014 : 0.008) * Math.sin(ph * 2 * TAU) * mv, roll = (Math.atan(L.sr) * tilt * 0.8 - L.v[BANK] + (st.kr || 0) * 0.6) * w + lr * (two ? 0.03 : 0.018) * mv, sway = lr * (two ? 0.05 : 0.022) * h * mv;
    euler(RP, 0, pitch, roll);
    // how high the hull can ride over the feet that stand
    let sum = 0, cnt = 0, dy = 9e9; for (let i = 0; i < n; i++) {
      const q = m.legs[i], f = L.f[i], g = f.down ? 1 : 0.3, H0 = H[i]; sum += hs[i] * g; cnt += g; H0[0] = RP[0] * q.hip[0] + RP[1] * q.hip[1] + RP[2] * q.hip[2] + sway; H0[1] = RP[3] * q.hip[0] + RP[4] * q.hip[1] + RP[5] * q.hip[2]; H0[2] = RP[6] * q.hip[0] + RP[7] * q.hip[1] + RP[8] * q.hip[2];
      const l = (q.l || (q.l = len3(q.hip[0] - q.knee[0], q.hip[1] - q.knee[1], q.hip[2] - q.knee[2]) + len3(q.knee[0] - q.ank[0], q.knee[1] - q.ank[1], q.knee[2] - q.ank[2]))) * 0.995, ex = A[i][0] - H0[0], ez = A[i][2] - H0[2];
      dy = Math.min(dy, A[i][1] + Math.sqrt(Math.max(l * l - ex * ex - ez * ez, l * l * 0.2)) - H0[1] + (f.down && f.q < 0 ? 0 : 0.2 * h));
    }
    dy = Math.max(-0.4 * h, Math.min(dy, sum / (cnt || 1) - (two ? V.dip[0] * 0.5 : 0.03) * h * mv - L.v[SH] * 0.012 * h * mv)); L.dy += (dy - L.dy) * (L.fresh ? 1 : ease(dt, 0.06 * L.slow));
    // the legs, in the hull's own frame (the hull's tilt is put on all of it by the copy itself)
    const at = poses.place(n * 3), d = poses.POSE.data;
    for (let i = 0; i < n; i++) {
      const q = m.legs[i], x = A[i][0] - sway, y = A[i][1] - L.dy, z = A[i][2], a = ac; a[0] = RP[0] * x + RP[3] * y + RP[6] * z; a[1] = RP[1] * x + RP[4] * y + RP[7] * z; a[2] = RP[2] * x + RP[5] * y + RP[8] * z;
      leg(d, at, i * 3, i * 3 + 1, q.hip, q.knee, q.ank, q.hip, a, L.f[i].my * 0.5, q.fwd * 500);
      const c = Math.cos(KP[i]), s = Math.sin(KP[i]), R = TILT[i]; for (let e = 0; e < 9; e += 3) { const u = R[e + 1], v = R[e + 2]; RT0[e] = R[e]; RT0[e + 1] = u * c + v * s; RT0[e + 2] = v * c - u * s; } // (the ground's turn, then the foot's own: heel or toes)
      for (let e = 0; e < 3; e++) for (let f = 0; f < 3; f++) RK[e * 3 + f] = RP[e] * RT0[f] + RP[3 + e] * RT0[3 + f] + RP[6 + e] * RT0[6 + f];
      part(d, at, i * 3 + 2, RK, q.ank[0], q.ank[1], q.ank[2], a[0], a[1], a[2]);
    }
    const S = T.S; MO.dx = sway * T.c * S; MO.dz = -sway * T.s1 * S; MO.dy = L.dy * S; MO.pitch = pitch; MO.roll = roll; MO.ref = poses.ref(at); L.fresh = false; stat.posed++; L.at = at; return MO;
  }
  const KP = new Float64Array(5);

  // which foot goes first when it sets off along dir (rad left of ahead): the one that is behind, or the one with no weight on it
  const lead = (L, dir) => { if (!L || L.f.length !== 2) return null; const s = Math.sin(dir), c = Math.cos(dir), d = (L.f[0].mx * s + L.f[0].mz * c) - (L.f[1].mx * s + L.f[1].mz * c); return Math.abs(d) > 0.05 * L.size ? (d < 0 ? 0 : 1) : L.side > 0 ? 1 : 0; };
  // how much the slope it is on shortens its steps (skins.js stepLength), most of all down one
  const steep = (L, back) => { if (!L) return 0; const up = back ? -L.sl : L.sl; return len2(L.sl, L.sr) + (up < 0 ? -0.9 : 0.35) * up; };
  const walker = (r, slot, m, a, ro, T, st, dt) => (PARTS[m.kind].two ? soldier : beast)(r, slot, m, a, ro, T, st, dt);
  return { walker, soldier, beast, rider, machine, keep, again, lead, steep, stat, feetOf, reset() { seed = 1; } }; // (reset: a new battle: the same numbers again)
}
