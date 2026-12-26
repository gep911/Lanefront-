// Lanefront "next" renderer: the archer's string in his fingers. (GEP 2026-12-26: "make sure his right hand holds the string and the
// string is at the right of his left hand".)
//
// The archers' clips move two hands and know nothing of a string: on a bow fixed to the left hand it ran straight through the forearm,
// and the right hand drew at the air beside it. So when a pack with bow clips has loaded, strungBows() reads where the two hands are in
// every row of the soldiers' clips and writes three bones there that no soldier uses (the last three of the row; bowRoom() makes
// them in a pack that has none to spare):
//   BOW   the stave in the left fist, turned about its own length until its string side looks at the right hand
//   LIMB  the same stave bent: what hangs on it comes back and together as the string is drawn (a limb hangs on it more towards its tip)
//   NOCK  the arrow: its end in the right fist, its shaft over the left one. The middle of the string sits at its end
// From the shot until the right hand is back at the bow the string is let go: straight from tip to tip, no arrow on it. So it is while
// he falls. On the march the clips swung the right hand ahead of the bow, so the arrow would have pointed at his own belly: carry()
// gives both arms of those walks the hold he stands with, low at his left, the arrow to the ground before him. A model makes use of the three by its weights, its bow and its arrow bound in their own measure, metres: the bow +x up its
// upper limb, +y its back towards the target, its grip at 0; the arrow +y from its end to its head (tools/next-machines/humanarms.py).
// Nothing here needs three.js.
import { toHalf } from './gait.js';

// where the hands hold, in their own bones' frames (metres; the men's rig): the grip, the way up the stave and to the target; the string
const GRIP = [0.0238, 0.121, 0.0154], UP = [0, 0, -1], BACK = [0, 1, 0], FIST = [-0.0238, 0.1, 0.0154];
// the bow (as sculpted): half its length, how far the string stands behind the grip at rest, how far a tip comes back and in at full
// draw, where the arrow lies over the left fist (up, forward, to his left)
const LONG = 11.5 / 16, BRACE = 3.4 / 16, BACKTIP = 2.6 / 16, INTIP = 1.15 / 16, REST = [1.5 / 16, 0, 0.62 / 16];
const NEAR = 0.26, FAR = 0.75; // the hand has the string again so near the grip (m); in a flinch it lets go when it is further than FAR

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const turn = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[4] * v[0] + m[5] * v[1] + m[6] * v[2], m[8] * v[0] + m[9] * v[1] + m[10] * v[2]];
const point = (m, v) => { const q = turn(m, v); return [q[0] + m[3], q[1] + m[7], q[2] + m[11]]; };
const mix3 = (o, ...l) => { const q = [...o]; for (let i = 0; i < l.length; i += 2) for (let c = 0; c < 3; c++) q[c] += l[i][c] * l[i + 1]; return q; };
const frame = (x, y, z, o) => [x[0], y[0], z[0], o[0], x[1], y[1], z[1], o[1], x[2], y[2], z[2], o[2]];
const half = (h) => { const e = (h >> 10) & 31, m = h & 1023, v = e ? (1 + m / 1024) * 2 ** (e - 15) : m * 2 ** -24; return h & 0x8000 ? -v : v; };

// a turn of the points m (3 x 4) about p: the shortest that takes direction a to b, or by `rad` about the axis a
const spin = (m, k, c, s, p) => {
  const R = [c + k[0] * k[0] * (1 - c), k[0] * k[1] * (1 - c) - k[2] * s, k[0] * k[2] * (1 - c) + k[1] * s, k[1] * k[0] * (1 - c) + k[2] * s, c + k[1] * k[1] * (1 - c), k[1] * k[2] * (1 - c) - k[0] * s, k[2] * k[0] * (1 - c) - k[1] * s, k[2] * k[1] * (1 - c) + k[0] * s, c + k[2] * k[2] * (1 - c)];
  const q = new Array(12), t = [m[3] - p[0], m[7] - p[1], m[11] - p[2]];
  for (let r = 0; r < 3; r++) { for (let i = 0; i < 3; i++) q[r * 4 + i] = R[r * 3] * m[i] + R[r * 3 + 1] * m[4 + i] + R[r * 3 + 2] * m[8 + i]; q[r * 4 + 3] = R[r * 3] * t[0] + R[r * 3 + 1] * t[1] + R[r * 3 + 2] * t[2] + p[r]; }
  return q;
};
const swing = (m, a, b, p) => { a = unit(a); b = unit(b); const k = cross(a, b), s = Math.hypot(...k), c = dot(a, b); return s < 1e-6 ? m : spin(m, [k[0] / s, k[1] / s, k[2] / s], c, s, p); };

// how far the limbs give (0 .. about 1.2) for the string, as long as ever, to reach a point `up` along the stave and `back` behind it
function bend(up, back) {
  const len = (b) => { const x = LONG - INTIP * b, y = back - BRACE - BACKTIP * b; return Math.hypot(x - up, y) + Math.hypot(x + up, y); };
  if (len(0) <= 2 * LONG) return 0; let a = 0, b = 1.8; for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (len(m) > 2 * LONG) a = m; else b = m; } return (a + b) / 2;
}

// the march: where his bow hand is, seen from the chest (m: to his left, up, ahead), how near the string hand comes to it compared
// with the standing hold, and how far it turns in on the string (rad: the wrist clear of the belly)
const HOLD = [2.3 / 16, -4.0 / 16, 6.7 / 16], CLOSE = 0.8, INWARD = -0.6;
function carry(P, get, put) {
  const id = (n) => P.bones.indexOf(n), chest = id('spine_03'), arm = ['l', 'r'].map(s => ({ up: id('upperarm_' + s), low: id('lowerarm_' + s), hand: id('hand_' + s), rest: P.bones.map((n, i) => (new RegExp('^(index|middle|ring|pinky|thumb)_.*_' + s + '$').test(n) ? i : -1)).filter(i => i >= 0) }));
  const r0 = P.skels + P.clips.bowIdle[0], L0 = get(r0, arm[0].hand), R0 = get(r0, arm[1].hand), g0 = point(L0, GRIP), X0 = unit(turn(L0, UP)), R1 = spin(R0, X0, Math.cos(INWARD), Math.sin(INWARD), point(R0, FIST)), way = sub(point(R0, FIST), g0);
  for (const name of ['walk_bow', 'gait1_bow', 'gait2_bow', 'jog_bow']) {
    const c = P.clips[name]; if (!c) continue;
    for (let f = 0; f < c[1]; f++) {
      const r = P.skels + c[0] + f, C = get(r, chest), J = arm.map(a => [get(r, a.up), get(r, a.low), get(r, a.hand)]); let G = [C[3] + HOLD[0], C[7] + HOLD[1], C[11] + HOLD[2]];
      const at = (m) => [m[3], m[7], m[11]], S = at(J[0][0]), reach = 0.985 * (Math.hypot(...sub(at(J[0][1]), S)) + Math.hypot(...sub(at(J[0][2]), at(J[0][1]))));
      const wrist = (H, hold, to) => mix3(to, sub(at(H), point(H, hold)), 1), w = sub(wrist(L0, GRIP, G), S), d = Math.hypot(...w); if (d > reach) G = mix3(G, w, reach / d - 1); // (no further than his arm is long)
      const F = mix3(G, way, CLOSE);
      for (const [i, H, hold, to, pole] of [[0, L0, GRIP, G, [0.5, -1, -0.3]], [1, R1, FIST, F, [-1, -0.75, -0.35]]]) {
        const [U, E, W] = J[i], s = at(U), e = at(E), h = at(W), t = wrist(H, hold, to), l1 = Math.hypot(...sub(e, s)), l2 = Math.hypot(...sub(h, e)), v = sub(t, s), D = Math.min(Math.max(Math.hypot(...v), Math.abs(l1 - l2) + 0.02), l1 + l2 - 1e-3), u = unit(v);
        const k = (l1 * l1 - l2 * l2 + D * D) / (2 * D), q = Math.sqrt(Math.max(0, l1 * l1 - k * k)), side = unit(mix3(pole, u, -dot(pole, u))), elbow = mix3(s, u, k, side, q);
        put(r, arm[i].up, swing(U, sub(e, s), sub(elbow, s), s));
        const E1 = swing(E, sub(h, e), sub(t, elbow), e); E1[3] = elbow[0]; E1[7] = elbow[1]; E1[11] = elbow[2]; put(r, arm[i].low, E1);
        const o = sub(t, at(H)), H1 = [...H]; H1[3] += o[0]; H1[7] += o[1]; H1[11] += o[2]; put(r, arm[i].hand, H1);
        const T = get(r0, arm[i].hand); // the fingers as they hold in the standing pose
        for (const b of arm[i].rest) { let m = get(r0, b); if (i) m = spin(m, X0, Math.cos(INWARD), Math.sin(INWARD), point(T, FIST)); m[3] += o[0]; m[7] += o[1]; m[11] += o[2]; put(r, b, m); }
      }
    }
  }
}

// P: a pack as it came, u16: its matrices (half floats), written in place. Returns how many rows it strung
export function strungBows(P, u16) {
  const nb = P.nb || P.bones.length, slot = nb - 3, W = nb * 12, page = P.page || 0, cols = page ? Math.ceil(P.rows / page) : 1, HL = P.bones.indexOf('hand_l'), HR = P.bones.indexOf('hand_r');
  if (slot < P.bones.length || HL < 0 || HR < 0 || !P.clips.bowIdle) return 0;
  const at = (r, b) => (page ? ((r % page) * cols + Math.floor(r / page)) * W : r * W) + b * 12, get = (r, b) => { const o = at(r, b), m = new Array(12); for (let i = 0; i < 12; i++) m[i] = half(u16[o + i]); return m; };
  const put = (r, b, m) => { const o = at(r, b); for (let i = 0; i < 12; i++) u16[o + i] = toHalf(m[i]); };
  // the rest poses: what is bound to the three is given in their own measure already
  for (let s = 0; s < P.skels; s++) for (let b = slot; b < nb; b++) { const o = at(s, b); if (u16.subarray(o, o + 12).every(v => !(v & 0x7fff))) put(s, b, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]); }
  carry(P, get, put); let done = 0;
  for (const [name, c] of Object.entries(P.clips)) {
    if (name.includes('.') || name.startsWith('D_')) continue; // (mounts and beasts have rigs of their own, dwarves no bows)
    const [start, n] = c, bow = /bow/i.test(name), flinch = /^hit/.test(name), beat = bow && !c[3] && c[6] ? Math.ceil(c[6] * (c[4] || P.fps) - 1e-3) : -1, F = [];
    for (let f = 0; f < n; f++) {
      const L = get(P.skels + start + f, HL), R = get(P.skels + start + f, HR), o = point(L, GRIP), X = unit(turn(L, UP)), Y = unit(turn(L, BACK)), Z = cross(X, Y), d = sub(point(R, FIST), o);
      const back = -dot(d, Y), side = dot(d, Z); F.push({ o, X, Y, Z, up: dot(d, X), far: Math.hypot(back, side), way: Math.atan2(side, back), on: bow });
    }
    if (beat >= 0) { let f = beat; for (; f < n && F[f].far > NEAR; f++) F[f].on = false; }
    if (flinch && F.every(q => q.far < FAR)) for (const q of F) q.on = true;
    // the stave's turn in the fist: to the right hand while that has the string, in between from the one to the next; a bow let go keeps
    // its string clear of the arm (to the right of it)
    const held = F.map((q, i) => (q.on ? i : -1)).filter(i => i >= 0), CLEAR = -1.05;
    for (let i = 1; i < held.length; i++) { const p = F[held[i - 1]], q = F[held[i]]; while (q.way - p.way > Math.PI) q.way -= 2 * Math.PI; while (q.way - p.way < -Math.PI) q.way += 2 * Math.PI; }
    F.forEach((q, i) => {
      if (q.on) return; const b = held.find(j => j > i), a = held.filter(j => j < i).pop();
      q.way = a == null ? (b == null ? CLEAR : F[b].way) : b == null ? F[a].way : F[a].way + (F[b].way - F[a].way) * (i - a) / (b - a);
    });
    F.forEach((q, f) => {
      const { o, X } = q, s = mix3([0, 0, 0], q.Y, -Math.cos(q.way), q.Z, Math.sin(q.way)), Y = [-s[0], -s[1], -s[2]], Z = cross(X, Y); // (s: from the grip to the string)
      const back = q.on ? Math.max(q.far, BRACE) : BRACE, up = q.on ? q.up : 0, b = q.on ? bend(up, back) : 0, N = mix3(o, X, up, s, back), r = P.skels + start + f;
      put(r, slot, frame(X, Y, Z, o));
      put(r, slot + 1, frame(X.map(v => v * (1 - INTIP * b / LONG)), Y, Z, mix3(o, s, BACKTIP * b)));
      const D = unit(sub(mix3(o, X, REST[0], Y, REST[1], Z, REST[2]), N)), k = q.on ? 1 : 0, x = unit(mix3(X, D, -dot(X, D))), z = cross(x, D);
      put(r, slot + 2, frame(x.map(v => v * k), D.map(v => v * k), z.map(v => v * k), N)); done++;
    });
  }
  return done;
}

// a pack with archers whose rows have no three bones to spare: the same rows, each three bones wider
export function bowRoom(P, u16) {
  const nb = P.nb || P.bones.length, to = P.bones.length + 3; if (!P.clips.bowIdle || nb >= to) return u16;
  const out = new Uint16Array(u16.length / nb * to); for (let from = 0, at = 0; from < u16.length; from += nb * 12, at += to * 12) out.set(u16.subarray(from, from + nb * 12), at);
  P.nb = to; return out;
}
