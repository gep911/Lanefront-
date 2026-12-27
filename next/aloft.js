// Empires Front 3D view: the sky over a fight is a stage of its own (2026-12-27, all four critics of round 10: "six aircraft pile up, two fuse into one silhouette", "three identical airships
// clumped", "red planes, pines and fireball tangle into one knot", "give one hero ship clear air, push the rest back, smaller, hazier"). The sim flies every craft of a kind at one height and lets
// them cross. The view gives them height, room and an order; the sim knows nothing of it, and nothing of its random numbers is used:
//   heightOf   how high one flies. The trees are fifty px tall: gunships skim them, airships ride over them, planes fly above all that, and a bomber's dive ends just over the tops
//   Aloft      no two lie over each other as the camera sees them, and one of them leads
//   LEAD       where the one that leads is: whatever else flies steps back into the air behind it (stepBack, rig.js)
//   livery     the paint of what flies: one dark shape on the ground, its side's colour in large plain fields on tips, tail and nose
import * as THREE from 'three/webgpu';
import { Fn, clamp, dot, float, length, max, mix, smoothstep, step, uniform, vec3, vec4 } from 'three/tsl';

const lim = (v, a, b) => v < a ? a : v > b ? b : v;
export const lane = (u, k = 0.618034) => ((u.id * k) % 1) * 2 - 1; // its own number, -1 .. 1
const great = u => !u.plane && ((u.def && u.def.r) || 0) > 13;
// a: how high the sim has it, k: px for one of the sim's (a plane on a carrier's deck stands on it: it climbs from there)
export function heightOf(u, a, k) {
  const on = lim((a - 3.8) / 3.4, 0, 1), l = lane(u); if (!on) return a * k;
  return a * k * (1 - on) + on * (u.plane ? 40 + a * 1.12 + l * 6 : great(u) ? 27 + a * 1.1 + l * 7 : 14 + a * 1.12 + l * 5);
}

// How large it is as the camera sees it: half its length, height and width, and how far its middle lies over the height it flies at
function box(r, q) {
  const T = r.tm, m = T && T.mdl, d = m && m.d, s = (T && T.s) || 1, R = (r.o.def && r.o.def.r) || 10; if (q.of === m && q.s === s) return;
  q.of = m; q.s = s; if (d && d.size) { q.L = d.size[0] * 0.5 * s; q.T = d.size[1] * 0.5 * s; q.W = d.size[2] * 0.5 * s; q.mid = (d.top || 0) * s - q.T; } else { q.L = q.W = R * 1.2; q.T = R * 0.7; q.mid = R * 0.3; }
}

export const LEAD = { at: uniform(new THREE.Vector4(0, 0, 0, 40)), on: uniform(0) }; // (its middle and how far round it the air is clear; 0: nobody leads)

// Two hulls that would lie over each other in the picture slide apart in the picture's own plane: aside, and one up and back, the other down and forward. Slowly, by their size; never farther from
// where the sim has them than a hull is wide, never down into the trees, and only as they are drawn (view.js drawnAt: shots, bars and clicks go where they are seen). One of them leads: the greatest
// one near what the camera looks at. It keeps its place and has a third more room, the others give way. When the camera has jumped round (a cut), they stand right at once.
//   step(list, dt, at, tall)   list: the records of all that flies (r.o the unit, r.yaw, r.tm), at(r): [x, y, z] where the sim has it, y as airOf says -> r.sky: x, y, z: how far from there it is drawn
//   tall: the giants on the ground, each [x, y, z, how wide, how tall]: what flies keeps clear of their heads ("mechs tangled with helicopters")
export function createAloft({ cam, yaw }) {
  let ry = 1e9, pitch = 0, tx = 0, tz = 0, lead = 0, k0 = 0; const Q = [], C = { x: 0, y: 0, z: 0 }, me = { step, cut: false, lead: () => lead };
  function step(list, dt, at, tall = []) {
    const y = yaw(), sp = Math.sin(cam.pitch), cp = Math.cos(cam.pitch), sy = Math.sin(y), cy = Math.cos(y), D = cam.dist, wrap = v => v - Math.PI * 2 * Math.round(v / (Math.PI * 2));
    C.x = cam.tx + sy * cp * D; C.y = sp * D; C.z = cam.tz + cy * cp * D;
    const cut = me.cut = Math.abs(wrap(y - ry)) + Math.abs(cam.pitch - pitch) > 0.22 || Math.hypot(cam.tx - tx, cam.tz - tz) > 500; ry = y; pitch = cam.pitch; tx = cam.tx; tz = cam.tz; Q.length = 0;
    for (const r of list) {
      const q = r.sky || (r.sky = { of: null, s: 0, L: 10, T: 5, W: 10, mid: 0, px: 0, py: 0, k: 1, A: 0, B: 0, ox: 0, oy: 0, fx: 0, fy: 0, x: 0, y: 0, z: 0, id: 0, lead: 0, big: false, w: 1, far: 34, up: 26, down: 8, pace: 20, at: [0, 0, 0], fresh: true, flag: 0 }), u = r.o; box(r, q); q.id = u.id;
      const p = q.at = at(r), dx = p[0] - C.x, dy = p[1] + q.mid - C.y, dz = p[2] - C.z, deep = -dx * sy * cp - dy * sp - dz * cy * cp; if (deep < 70) { q.lead = 0; continue; } // (behind the lens, or right before it)
      const k = q.k = Math.min(2.2, D / deep), e = r.yaw - y, c = Math.cos(e), s = Math.sin(e); q.px = (dx * cy - dz * sy) * k; q.py = (dy * cp - dx * sy * sp - dz * cy * sp) * k;
      q.A = Math.hypot(q.L * c, q.W * s) * k; q.B = Math.hypot(q.T * cp, Math.hypot(q.L * s, q.W * c) * sp) * k; q.w = q.L * q.T; q.big = great(u);
      const R = (u.def && u.def.r) || 10; q.far = q.big ? Math.max(36, R * 2.6) : R * 2.2; q.up = q.big ? 24 : 15; q.down = q.big ? 9 : 5; q.pace = q.big ? 16 : u.plane ? 14 + Math.min(70, (u.spd || 100) * 0.26) : 22; Q.push(q);
    }
    const own = Q.length; for (const t of tall) {
      const dx = t[0] - C.x, dy = t[1] + t[4] * 0.5 - C.y, dz = t[2] - C.z, deep = -dx * sy * cp - dy * sp - dz * cy * cp; if (deep < 70 || deep > D * 2.2) continue; const k = Math.min(2.2, D / deep);
      Q.push({ id: -1, w: 1e9, still: true, k, px: (dx * cy - dz * sy) * k, py: (dy * cp - dx * sy * sp - dz * cy * sp) * k, A: t[3] * k, B: (t[4] * 0.5 * cp + t[3] * 0.4 * sp) * k, ox: 0, oy: 0, fx: 0, fy: 0 });
    }
    // who leads: the greatest near the middle of the picture; it stays the one until another is clearly the better
    let best = null, top = 0; for (const q of Q) { if (q.still) continue; const s = q.w * Math.exp(-(q.px * q.px + q.py * q.py) / (D * D * 0.11)) * (q.id === lead ? 1.5 : 1); if (s > top) { top = s; best = q; } }
    if (best && best.id !== lead && !cut && LEAD.on.value > 0.02) k0 = 0; else { lead = best ? best.id : 0; k0 = best && own > 1 ? 1 : 0; }
    const n = cut ? 34 : 1;
    for (let t = 0; t < n; t++) {
      for (const q of Q) q.fx = q.fy = 0;
      for (let i = 0; i < Q.length; i++) for (let j = i + 1; j < Q.length; j++) {
        const a = Q[i], b = Q[j]; if (a.still && b.still) continue; const first = a.id === lead || b.id === lead, m = a.still || b.still ? 1 : first ? 1.3 : 1.1, A = (a.A + b.A) * m + 2, dx = a.px + a.ox - b.px - b.ox; if (dx > A || dx < -A) continue;
        const B = (a.B + b.B) * m + 2, dy = a.py + a.oy - b.py - b.oy; if (dy > B || dy < -B) continue;
        let X = dx / A, Y = dy / B, l = Math.hypot(X, Y); if (l >= 1) continue; if (l < 0.05) { const g = (a.id * 1.3 + b.id * 2.1) % 6.28; X = Math.cos(g); Y = Math.sin(g); l = 1; if (cut || dt) { a.ox += X * 0.5; b.ox -= X * 0.5; } }
        const f = (1 - Math.min(l, 0.95)) / l, w = a.still ? 0 : b.still ? 1 : a.id === lead ? 0.1 : b.id === lead ? 0.9 : b.w / (a.w + b.w); a.fx += X * f * A * w; a.fy += Y * f * B * w; b.fx -= X * f * A * (1 - w); b.fy -= Y * f * B * (1 - w);
      }
      for (const q of Q) {
        if (q.still) continue; const rate = cut ? 0.55 : Math.min(0.5, dt * (q.big ? 2.6 : 6)); let vx = q.fx * rate - q.ox * rate * 0.05, vy = q.fy * rate - q.oy * rate * 0.05; if (!cut && !q.fresh) { const v = Math.hypot(vx, vy), most = q.pace * dt; if (v > most) { vx *= most / v; vy *= most / v; } }
        q.ox += vx; q.oy += vy; const g = Math.hypot(q.ox, q.oy * sp) / q.k; if (g > q.far) { q.ox *= q.far / g; q.oy *= q.far / g; } const h = q.oy * cp / q.k; if (h > q.up) q.oy = q.up * q.k / cp; else if (h < -q.down) q.oy = -q.down * q.k / cp;
      }
    }
    Q.length = own; for (const q of Q) { const ox = q.ox / q.k, oy = q.oy / q.k; q.x = ox * cy - oy * sy * sp; q.y = oy * cp; q.z = -ox * sy - oy * cy * sp; q.fresh = false; q.lead = q.id === lead ? 1 : 0; }
    const L = Q.find(q => q.id === lead), v = LEAD.on; v.value = cut ? k0 : v.value + lim(k0 - v.value, -dt * 1.2, dt * 0.8); if (L) LEAD.at.value.set(L.at[0] + L.x, L.at[1] + L.mid + L.y, L.at[2] + L.z, Math.max(L.L, L.W) * 1.12);
  }
  return me;
}

// How far a spot of what flies steps back into the air: 0 at the one that leads, more the farther behind it, a little on what is before it. p: where it is, eye: the camera's place
export const stepBack = (p, eye) => {
  const to = p.sub(LEAD.at.xyz).toVar(), R = LEAD.at.w, off = smoothstep(R, R.mul(1.35), length(to)), way = LEAD.at.xyz.sub(eye), behind = dot(to, way).div(max(length(way), 1)); return off.mul(smoothstep(-20, 90, behind).mul(0.62).add(0.38)).mul(LEAD.on);
};

// ... and how much of it stands in a hero's light (light.js: hero): 1 on the one that leads
export const leads = p => smoothstep(LEAD.at.w.mul(1.05), LEAD.at.w.mul(1.3), length(p.sub(LEAD.at.xyz))).oneMinus().mul(LEAD.on);

// The paint of a plane (2026-12-27: seen from two hundred metres its camouflage, its scallops and the chips in them were a goldfish): above one dark, dull tone, below the pale grey of the sky, and its side's colour in three
// large plain fields, the outer third of the wings, the tail, the nose. c: as painted till now, side: its owner's colour, q: metres on the model, N: which way it faces there, half: how far its wings reach (px),
// span: how far out this spot is, 0 .. 1.., n: its number, broad, fine: the page of wear -> xyz: the colour, w: how much of it is the side's
export const livery = ({ c, side, team, q, N, span, n, broad, fine, gap, px }) => Fn(() => {
  const l = max(dot(c, vec3(0.299, 0.587, 0.114)), 0.004).toVar(), k = n.mul(0.37).fract().toVar(), e = max(px.mul(0.9), 0.02).toVar();
  const above = mix(vec3(0.052, 0.056, 0.05), mix(vec3(0.075, 0.062, 0.045), vec3(0.058, 0.068, 0.078), step(0.66, k)), step(0.33, k)).toVar(), below = vec3(0.2, 0.215, 0.225), up = smoothstep(-0.12, 0.2, N.y).toVar();
  const hull = mix(below, above, up).mul(clamp(l.div(0.12).pow(0.45), 0.55, 1.5)).mul(broad.r.mul(0.5).add(0.76)).toVar();
  const at = span.add(broad.g.sub(0.5).mul(0.02)).toVar(), tip = smoothstep(float(0.6).sub(e), float(0.6).add(e), at).toVar(), line = smoothstep(float(0.545).sub(e), float(0.545).add(e), at).mul(tip.oneMinus()).toVar();
  const own = max(tip, team).toVar(), paint = side.mul(clamp(l.div(0.16).pow(0.35), 0.62, 1.25)).mul(broad.r.mul(0.35).add(0.83)).mul(mix(float(0.72), float(1), up)).toVar();
  const o = mix(mix(hull, vec3(0.42, 0.41, 0.37), line.mul(0.8)), paint, own).mul(fine.r.sub(0.5).mul(0.14).add(1)).mul(gap.mul(0.6).oneMinus());
  return vec4(o, own);
})();
