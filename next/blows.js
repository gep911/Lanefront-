// Lanefront "next" renderer: what tells a battle from two crowds that stand and look at each other, seen from where one is watched.
// In a blind comparison with Legion TD 2 (GEP 2026-12-26) the last and biggest thing our battles lacked was this: "the attacks do not
// show ... give each weapon a flash where it fires, a bright trail, and an impact that throws light on the ground. Smoke and dust
// should clear within about a second". The flash, the hit and the blast are others' (fx.js, shots.js, impact.js); here is what ties
// them together, so that in any one moment of a battle a good dozen blows can be seen:
//   a shot leaves a line of light in the air, from the muzzle to the one it is meant for, which thins out in a quarter of a second,
//   and throws its light on the ground round the gun
//   black powder (Ages 1 and 2) rolls out of the muzzle as a cloud, lit from inside, and is gone again before the next volley
//   a shell, a ball, an arrow draws a tail behind it for as long as it flies
//   a melee throws up what it is fought on: snow in the highlands, dust in the badlands, earth in the green
// All of it grows with the soldiers (view.js `off`): close up, where one sees the men themselves, there is nothing of it.

import { col } from './kit.js';

const hues = {}, hue = c => hues[c] || (hues[c] = col(c));
const rnd = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => v < a ? a : v > b ? b : v, TAU = Math.PI * 2;
// what a melee throws up, by the land it is fought in: fresh, thinned (linear), and the clods in it
const GROUND = {
  human: [[0.3, 0.24, 0.14], [0.5, 0.43, 0.29], [0.13, 0.09, 0.05]], elf: [[0.27, 0.25, 0.17], [0.47, 0.45, 0.34], [0.11, 0.1, 0.06]],
  orc: [[0.4, 0.24, 0.12], [0.62, 0.43, 0.25], [0.17, 0.085, 0.04]], dwarf: [[0.6, 0.68, 0.82], [0.8, 0.87, 0.98], [0.16, 0.12, 0.09]]
};
const POWDER = [[0.6, 0.58, 0.55], [0.5, 0.5, 0.51]];
// how high the line of a shot is (px) and how long it lasts, by what is shot
const LINE = { bullet: [2, 0.2], shell: [4.4, 0.3], flak: [2.6, 0.2], beam: [0, 0] };
// the tail of what flies slowly enough to be followed: how long and how high (px), how much of it shows
const TAIL = { shell: [44, 8.5, 1], ball: [30, 8, 1], bolt: [30, 3.4, 0.8], arrow: [24, 2.4, 0.62], javelin: [26, 3, 0.62] };

export function createBlows({ fx, RAMP, landAt }) {
  let k = 0, dt = 0, purse = 0, busy = 0; // busy: about how many blows landed in the last second
  const lit = (x, y, z, r, c, life, a) => fx.sheen(x, y, z, r, c, life, a);
  return {
    // once a picture: how far off the battle is watched from (0 close up .. 1), the time since the last one
    begin(off, s) { k = off; dt = s; purse = Math.min(26, purse + s * 60); busy *= Math.exp(-s); },

    // a shot: from (x, y, z) at the muzzle to (tx, ty, tz); gy: the ground under the gun; o: { proj, big, age, ramp, c }
    shot(x, y, z, tx, ty, tz, gy, o) {
      if (k < 0.05) return;
      const dx = tx - x, dy = ty - y, dz = tz - z, L = Math.hypot(dx, dy, dz) || 1, ux = dx / L, uy = dy / L, uz = dz / L, gun = o.proj === 'shell' || o.proj === 'rocket' || o.proj === 'flak' || o.big, powder = o.age <= 2;
      const [h, life] = LINE[o.proj] || LINE.beam;
      if (h && !o.lob && L > 24) { // (a howitzer's shell goes up, not across; a rocket has its smoke: exhaust.js)
        const a = 6, q = L - a, t = h * (o.big ? 1.4 : 1) * (powder ? 0.5 : 1), l = life * rnd(0.9, 1.15), m = a + q / 2; // (a musket ball leaves less of a line than a tracer)
        fx.card({ sheet: 'trace', fps: 0, frame: 0, lie: [dx, dy, dz], x: x + ux * m, y: y + uy * m, z: z + uz * m, life: l, s0: t, s1: t * 0.7, asp: q / (t * 4), a: 0.55 + 0.45 * k, cut: [0.16, 0.96], hold: 0.12, heat: [0.06, -0.16], ramp: powder && o.ramp === RAMP.fire ? RAMP.powder : o.ramp, pull: 0 });
        const w = t * 3.4, c = hue(o.c); fx.emit({ x: x + ux * m, y: y + uy * m, z: z + uz * m, vx: ux * 1e-3, vy: uy * 1e-3, vz: uz * 1e-3, life: l * 0.8, s0: w, a0: 0.34 * k, c0: c, c1: c, str: Math.max(10.1, q / w), spin: 0, drag: 0 }); // (the air glows round it)
      }
      lit(x + ux * 7, gy, z + uz * 7, (gun ? 46 : 20) * k, o.c, gun ? 0.22 : 0.15, (gun ? 0.5 : 0.34) * k);
      if (powder && o.smoke !== false && o.proj !== 'beam') this.powder(x, y, z, ux, Math.max(uy, 0), uz, gun ? 2.1 : 1);
    },

    // black powder's smoke: it bursts out of the muzzle along the shot, still burning inside for a moment, stops short in the air,
    // rolls and swells and leans off with the wind; big: 1 a musket's, 2 a cannon's
    powder(x, y, z, ux, uy, uz, big) {
      const n = big > 1.5 ? 7 : 3;
      for (let i = 0; i < n; i++) {
        const u = (i + 0.4) / n, v = rnd(26, 38) * big * (1 - 0.75 * u) * 1.6, s = (big > 1.5 ? 12 : 11.5) * big * rnd(0.8, 1.15) * (0.72 + 0.4 * u), w = (big > 1.5 ? 9 : 5) * big;
        fx.card({ sheet: 'puff', fps: 0, x: x + ux * 2 * big, y: y + uy * 2 * big, z: z + uz * 2 * big, vx: ux * v + rnd(-w, w), vy: uy * v + rnd(1, 8), vz: uz * v + rnd(-w, w), drag: 3.4, grav: -3, wind: 1.1, life: rnd(0.85, 1.2) * (big > 1.5 ? 1.35 : 1), s0: s * 0.3, s1: s * (0.5 + 0.5 * k), ease: 3,
          hold: 0.2, fade: 0.8, c0: POWDER[0], c1: POWDER[1], shade: 0.5, ramp: RAMP.powder, heat: [0.4, -3.2], rot: rnd(0, TAU), spin: rnd(-0.6, 0.6), a: 0.9 }, i > 1);
      }
    },

    // what flies, in this one picture: its tail, back from (x, y, z) against its way (ux, uy, uz); s: how large it is drawn, flown: px so far
    tail(kind, x, y, z, ux, uy, uz, s, flown, ramp) {
      const T = TAIL[kind]; if (!T || k < 0.05 || !(dt > 0)) return; const len = Math.min(T[0] * s, flown), h = T[1] * s * 0.55; if (len < 6) return;
      fx.card({ sheet: 'trace', fps: 0, frame: 0, lie: [ux, uy, uz], x: x - ux * len * 0.42, y: y - uy * len * 0.42, z: z - uz * len * 0.42, life: dt * 1.5, s0: h, s1: h, asp: len / (h * 4), a: T[2] * k, cut: [0.14, 0.14], heat: [0.05, 0.05], ramp, pull: 0 });
      if (kind === 'ball' && Math.random() < dt * 40) fx.card({ sheet: 'puff', fps: 0, x: x - ux * 5, y: y - uy * 5, z: z - uz * 5, vx: rnd(-2, 2), vy: rnd(0, 4), vz: rnd(-2, 2), life: rnd(0.4, 0.7), s0: 3.5, s1: 8, c0: POWDER[1], c1: POWDER[1], shade: 0.6, wind: 1, rot: rnd(0, TAU), a: 0.7, fade: 0.6 }, true);
    },

    // a heavy hit throws its light on the ground under it
    land(x, gy, z, big, c) { if (k > 0.05) lit(x, gy, z, 40 * big * k, c, 0.26, 0.46 * k); },

    // a blow in a melee at (x, z), the ground gy; hard: 0 a swing, 1 one that lands. What they stand on is thrown up between them, thin enough
    // to see the men through it; a blow that lands strikes a star and a sheaf of sparks over their heads, where nobody in front hides them
    melee(x, gy, z, hard) {
      if (k < 0.05 || purse < (hard ? -12 : 10)) return; purse--; // (in a great crowd the blows that land come first)
      const [c0, c1, clod] = GROUND[landAt(x, z)] || GROUND.human, q = hard ? 1 : 0.75;
      for (let i = 0; i < (hard ? 3 : 2); i++) {
        const a = rnd(0, TAU), v = rnd(18, 40);
        fx.card({ sheet: Math.random() < 0.4 ? 'smoke' : 'puff', fps: 0, x: x + rnd(-3, 3), y: gy + rnd(2, 6), z: z + rnd(-3, 3), vx: Math.cos(a) * v, vy: rnd(14, 30) * q, vz: Math.sin(a) * v, drag: 2.6, wind: 0.8, life: rnd(0.6, 1), s0: 4 * q, s1: rnd(10, 14) * q, ease: 3, hold: 0.1, fade: 0.9, c0, c1, shade: 0.7, rot: rnd(0, TAU), spin: rnd(-0.6, 0.6), a: 0.62 * k, pull: 1.1 }, i > 0);
      }
      for (let i = 0, n = hard ? 6 : 2; i < n; i++) { // (every other clod is of what lies on top)
        const a = rnd(0, TAU), v = rnd(12, 40), c = i % 2 ? c1 : clod;
        fx.card({ sheet: 'puff', fps: 0, x, y: gy + 6, z, vx: Math.cos(a) * v, vy: rnd(44, 80) * q, vz: Math.sin(a) * v, grav: 96, drag: 0.4, gy, life: rnd(0.75, 1.1), s0: rnd(1.7, 3.1), s1: rnd(1, 2), hold: 0.7, c0: c, c1: c, shade: 0.6, rot: rnd(0, TAU), spin: rnd(-5, 5), a: k, pull: 2 }, i > 1);
      }
      if (!hard) return;
      const px = x + rnd(-2, 2), py = gy + 15, r0 = rnd(0, TAU), rest = clamp((24 - ++busy) / 18, 0, 1); // (where blows are few each one's star stands for half a second; a great melee would be all stars)
      fx.card({ sheet: 'hit', fps: 6 + 14 * (1 - rest), frame: 0, x: px, y: py, z, life: rnd(0.26, 0.32) + 0.2 * rest, s0: 9, s1: 16, rot: r0, cut: [0.2, 0.7], hold: 0.55, ramp: RAMP.steel, a: k, pull: 1.6 });
      for (let i = 0; i < 6; i++) { const a = r0 + (i + rnd(-0.3, 0.3)) / 6 * TAU, v = rnd(60, 120); fx.card({ sheet: 'trace', fps: 0, frame: 0, along: true, x: px + Math.cos(a) * 4, y: py, z: z + Math.sin(a) * 4, vx: Math.cos(a) * v, vy: rnd(10, 60), vz: Math.sin(a) * v, grav: 130, drag: 1.6, life: rnd(0.45, 0.75), s0: 1.8, s1: 0.9, asp: 0.9, cut: [0.2, 0.7], hold: 0.6, heat: [0.12, -0.26], ramp: RAMP.fire, a: k, pull: 9 }, i > 2); }
      lit(x, gy, z, 30 * k, '#ffcf90', 0.3, 0.42 * k);
    },
    // one who stands in a melee, between the blows: his feet stir it now and then
    stand(x, gy, z) { if (k > 0.05 && Math.random() < dt * 0.6) this.melee(x, gy, z, 0); },
    clear() { purse = busy = 0; }
  };
}
