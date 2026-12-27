// Empires Front 3D view: how men strike (2026-12-27, critics on every battle: "one red-blue heap", "hardly anyone striking; give wide weapon poses").
// The clips give each man of a kind the same short blow, and between two blows he all but stood at rest. Here whoever fights hand to hand gets a stance of his own on top of his clip: he draws
// back with his whole body, throws himself into the blow with a long step and is held there for an instant; between his blows he stands on guard, feels for an opening, shouts or reels from
// what he took, by his own number and never twice the same. Only as he is drawn: when a blow falls and whom it hits is the sim's. It costs a few numbers a man; steps.js bends the body to them.
//   fray.think(r, u, sk, o)   once a picture for whoever stands and fights: fills r.fr (below); o: { dt, clock, on: a foe is in reach, far: he stands and waits behind the line, atk, beat, clip, stab, big: 0 close up .. 1 from where a battle is watched }
//   fray.weapon(m, ro, out)   which way the weapon in his right hand points in the rows ro of his clip (model space), false: he has none
// r.fr: { k: how much of it all shows (0..1), v: the pose as it is now (P.. below), lead: the foot in front (0 left, 1 right), two: both hands hold the weapon }
import { MAN, PARTS, halfs, rowAt } from './parts.js';

export const TWIST = 0, BEND = 1, ROLL = 2, HEAD = 3, HIPS = 4, LUNGE = 5, UR = 6, FR = 9, WR = 12, UL = 15, FL = 18, KR = 21, KW = 22, KL = 23, SIZE = 24;
// a pose: how far his trunk is turned to his left (the right shoulder ahead), bent ahead, tipped to his right, the head bowed (rad); the hips ahead (m), the feet apart (1: a long step);
// then which way (his left, up, ahead) go: the right upper arm, its forearm, the weapon, the left upper arm, its forearm; and how much of that he takes: right arm, weapon, left arm
const pose = (body, u, f, w, U, F, k = [0.8, 0.85, 0.72]) => { const o = new Float64Array(SIZE); o.set(body); [u, f, w, U, F].forEach((d, i) => { const l = Math.hypot(...d); for (let e = 0; e < 3; e++) o[UR + i * 3 + e] = d[e] / l; }); o.set(k, KR); return o; };
const BLOWS = { // [drawn back, thrown forward]
  over: [pose([-0.62, -0.24, 0.1, -0.04, -0.13, 0.78], [-0.66, 0.62, -0.3], [-0.1, 0.9, -0.4], [0.3, 0.35, -0.9], [0.45, -0.1, 0.88], [0.05, 0.4, 0.9]), pose([0.52, 0.5, -0.06, -0.42, 0.22, 1.12], [-0.22, -0.02, 0.97], [0.05, -0.2, 0.97], [0.05, -0.38, 0.92], [0.86, -0.25, -0.4], [0.8, 0.05, 0.5])],
  side: [pose([-0.9, 0.04, 0.12, 0, -0.1, 0.8], [-0.92, 0.22, -0.28], [-0.6, 0.45, -0.66], [-0.3, 0.6, -0.72], [0.35, 0.02, 0.93], [-0.25, 0.25, 0.92]), pose([0.8, 0.32, -0.14, -0.3, 0.18, 1.08], [0.1, 0.02, 0.98], [0.42, 0, 0.9], [0.92, 0.08, 0.36], [0.9, -0.22, -0.4], [0.82, 0.15, 0.45])],
  stab: [pose([-0.75, 0.08, 0.04, 0, -0.14, 0.8], [-0.55, -0.3, -0.78], [-0.3, 0.12, 0.94], [0.06, 0.03, 1], [0.4, 0.02, 0.9], [0, 0.35, 0.94]), pose([0.76, 0.42, -0.04, -0.4, 0.22, 1.15], [-0.1, 0.08, 0.99], [0.02, 0.04, 1], [0, -0.06, 1], [0.86, -0.28, -0.42], [0.92, 0.02, 0.3])],
  bash: [pose([0.42, 0.14, -0.05, 0, -0.1, 0.78], [-0.72, 0.3, -0.5], [-0.35, 0.8, -0.4], [0.1, 0.6, -0.8], [0.7, -0.25, 0.3], [0.2, 0.35, 0.9]), pose([-0.62, 0.42, 0.05, -0.35, 0.24, 1.1], [-0.78, 0.12, -0.6], [-0.62, 0.55, -0.5], [-0.3, 0.55, -0.78], [0.2, 0.12, 0.97], [-0.1, 0.2, 0.97])],
};
const REST = [ // between two blows: on guard behind his shield, feeling for an opening, shouting with his weapon up, reeling
  pose([-0.45, 0.26, 0.05, -0.22, -0.02, 0.92], [-0.78, 0.18, -0.45], [-0.45, 0.8, 0], [0.2, 0.75, -0.6], [0.36, 0.08, 0.92], [-0.2, 0.42, 0.88]),
  pose([0.2, 0.2, -0.05, -0.08, 0.07, 0.92], [-0.5, -0.05, 0.85], [-0.08, 0.14, 0.98], [0.06, 0.16, 0.98], [0.8, -0.3, 0.3], [0.62, 0.3, 0.72]),
  pose([0.1, -0.28, 0.06, -0.3, 0.02, 0.78], [-0.55, 0.82, 0.1], [-0.25, 0.96, 0.05], [-0.2, 0.93, 0.28], [0.9, -0.1, 0.3], [0.86, 0.4, 0.32]),
  pose([-0.3, -0.44, 0.18, 0.1, -0.2, 0.95], [-0.92, 0.12, -0.15], [-0.82, 0.5, -0.05], [-0.6, 0.78, 0.1], [0.66, 0.25, 0.7], [0.2, 0.75, 0.62]) ];
// (both hands on a long weapon: the left arm goes where the right one is: drawn back, thrown forward, between)
const BOTH = [[[-0.1, 0.8, 0.55], [-0.72, 0.6, -0.25]], [[-0.25, -0.05, 0.95], [-0.3, -0.25, 0.92]], [[-0.15, 0, 0.98], [-0.85, 0.25, 0.4]]].map(l => l.flat());
const WAIT = [pose([-0.35, 0.14, 0.04, 0, 0, 0.6], [-1, 0, 0], [0, 0, 1], [0, 1, 0], [1, 0, 0], [0, 0, 1], [0, 0, 0]), pose([0.3, -0.06, -0.05, -0.05, 0, 0.45], [-1, 0, 0], [0, 0, 1], [0, 1, 0], [1, 0, 0], [0, 0, 1], [0, 0, 0]), REST[2]];
const AIM = pose([0, -0.2, 0, -0.05, -0.03, 0.75], [-1, 0, 0], [0, 0, 1], [0, 1, 0], [1, 0, 0], [0, 0, 1], [0, 0, 0]); // (an archer: his feet apart, bent back to shoot over those in front)

const dice = (id, k) => { const v = Math.sin(id * k + 1.3) * 43758.5453; return v - Math.floor(v); };
const T = new Float64Array(SIZE);
export const fray = {
  think(r, u, sk, o) {
    const q0 = r.fr || (r.fr = { k: 0, v: new Float64Array(SIZE), lead: dice(u.id, 7.7) < 0.68 ? 0 : 1, two: false, n: 0, was: -1, ride: false, amp: u.def && u.def.commander ? 1.22 : 0.86 + 0.34 * dice(u.id, 3.1), arms: true, t: 0 }), v = q0.v, dt = o.dt;
    const S = sk.style || {}, on = o.on || o.far || o.aims; q0.k += ((on ? 1 : 0) - q0.k) * (1 - Math.exp(-dt / (on ? 0.12 : 0.16))); if (!on) { if (q0.k < 0.004) q0.k = 0; return q0; }
    q0.two = /kk2h/.test(S.attack || ''); q0.ride = !!sk.mount; q0.arms = !o.aims;
    let P, fast = 0.13, how = 2; const at = o.atk >= 0 ? o.atk - o.beat : 9;
    if (o.aims) P = AIM;
    else if (at < 0.46) { const c = o.clip || '', B = BLOWS[/bash|block/i.test(c) ? 'bash' : o.stab ? 'stab' : /slice|slash/i.test(c) ? 'side' : 'over']; if (at < -0.09) { P = B[0]; fast = 0.085; how = 0; } else { P = B[1]; fast = 0.04; how = 1; } if (q0.was < 0) { q0.n++; q0.was = 1; } } // (this blow is counted)
    else { q0.was = -1; const d = dice(u.id * 3 + q0.n * 7, 12.9898); P = o.far ? WAIT[Math.floor(dice(u.id, 5.3) * 2.6)] : r.hitBy && o.clock - r.hitBy.t < 0.5 && r.hitBy.melee ? REST[3] : REST[d < 0.4 ? 0 : d < 0.66 ? 1 : d < 0.86 ? 2 : 3]; }
    // his own: a little more or less of everything, the arms a hand's breadth higher or further out
    T.set(P); const a = q0.amp * (1 + 0.24 * (o.big || 0)), h = (dice(u.id + q0.n, 9.17) - 0.5) * 0.34, w = (dice(u.id + q0.n, 4.81) - 0.5) * 0.3; for (let i = 0; i < 6; i++) T[i] *= a; T[TWIST] += w * 0.5; T[UR + 1] += h; T[FR + 1] += h; T[UL + 1] -= h; T[FL + 1] -= h * 0.7; T[UR] -= Math.abs(w); T[WR] += w; T[WR + 1] += h;
    if (q0.lead && !(P === BLOWS.stab[1])) T[TWIST] *= 0.82; if (q0.ride) { T[LUNGE] = 0; T[HIPS] = 0; T[BEND] *= 0.4; T[TWIST] *= 0.55; T[KL] = 0; }
    if (q0.two && !o.aims && T[KR]) for (let i = 0; i < 6; i++) T[UL + i] = BOTH[how][i];
    if (o.big) { T[KR] *= 1 + 0.2 * o.big; T[KL] *= 1 + 0.2 * o.big; } // (seen from high up he is a finger's breadth tall: everything a little wider)
    const e = 1 - Math.exp(-dt / fast); for (let i = 0; i < SIZE; i++) v[i] += (T[i] - v[i]) * (q0.t ? e : 1); q0.t = 1; return q0;
  },
  weapon(m, ro, out) {
    const w = m.wd; if (!w) return false; const pk = m.pk, A = pk.anim, H = halfs(), a = rowAt(pk, ro[0]) + w.b * 12, b = rowAt(pk, ro[1]) + w.b * 12, t = ro[2], d = w.d;
    for (let e = 0; e < 3; e++) { let s = 0; for (let c = 0; c < 3; c++) s += (H[A[a + e * 4 + c]] * (1 - t) + H[A[b + e * 4 + c]] * t) * d[c]; out[e] = s; }
    const l = Math.sqrt(out[0] * out[0] + out[1] * out[1] + out[2] * out[2]) || 1; out[0] /= l; out[1] /= l; out[2] /= l; return true;
  },
  // measured once a model: the far end of what hangs on the hand that strikes, in the space of that hand (of a pole held in its middle the end that is ahead in the row r, the beat of his blow)
  measure(m, r) {
    const pk = m.pk, A = pk.anim, H = halfs(), g = m.geo.attributes, P = g.position.array, bi = g.bi.array, bw = g.bw.array, sk = g.misc.array, b = PARTS[m.kind].at[MAN.handR], q = [0, 0, 0], one = [0, 0, 0, 0], two = [0, 0, 0, 0], own = rowAt(pk, r) + b * 12 + 8; m.wd = null;
    for (const [far, other] of [[one, null], [two, one]]) for (let i = 0; i < sk.length / 4; i++) {
      let k = 0; for (let j = 1; j < 4; j++) if (bw[i * 4 + j] > bw[i * 4 + k]) k = j; if ((bi[i * 4 + k] & 255) !== b) continue;
      const o = rowAt(pk, sk[i * 4] & 15) + b * 12; for (let e = 0; e < 3; e++) q[e] = H[A[o + e * 4]] * P[i * 3] + H[A[o + e * 4 + 1]] * P[i * 3 + 1] + H[A[o + e * 4 + 2]] * P[i * 3 + 2] + H[A[o + e * 4 + 3]];
      const l = Math.hypot(...q); if (l > far[3] && (!other || q[0] * other[0] + q[1] * other[1] + q[2] * other[2] < -0.5 * l * other[3])) { far[0] = q[0]; far[1] = q[1]; far[2] = q[2]; far[3] = l; }
    }
    const ahead = v => H[A[own]] * v[0] + H[A[own + 1]] * v[1] + H[A[own + 2]] * v[2], d = two[3] > 0.4 * one[3] && ahead(two) > ahead(one) ? two : one; if (d[3] > 0) m.wd = { b, d: [d[0] / d[3], d[1] / d[3], d[2] / d[3]], l: d[3] };
  },
};
