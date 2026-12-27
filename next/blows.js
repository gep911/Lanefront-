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
// All of it grows with the soldiers (view.js `off`): close up, where one sees the men themselves, there is no line and no tail, but the ground they fight on still flies, as large as they are (m).

const rnd = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), TAU = Math.PI * 2, HOT = [1, 0.92, 0.74], EMBER = [1, 0.46, 0.1];
// what a melee throws up, by the land it is fought in: fresh, thinned (linear), and the clods in it
const GROUND = {
  human: [[0.3, 0.24, 0.14], [0.5, 0.43, 0.29], [0.13, 0.09, 0.05]], elf: [[0.27, 0.25, 0.17], [0.47, 0.45, 0.34], [0.11, 0.1, 0.06]],
  orc: [[0.4, 0.24, 0.12], [0.62, 0.43, 0.25], [0.17, 0.085, 0.04]], dwarf: [[0.6, 0.68, 0.82], [0.8, 0.87, 0.98], [0.16, 0.12, 0.09]]
};
const POWDER = [[0.6, 0.58, 0.55], [0.5, 0.5, 0.51]];
// how high the line of a shot is (px) and how long it lasts, by what is shot
const LINE = { bullet: [0, 0], shell: [1.5, 0.2], flak: [1.2, 0.16], beam: [0, 0] }, AIRY = [[0.82, 0.84, 0.88], [0.6, 0.63, 0.68]]; // (a bullet has its tracer: impact.js)
// the tail of what flies slowly enough to be followed: how long and how high (px), how much of it shows
const TAIL = { shell: [44, 8.5, 1], ball: [30, 8, 1], bolt: [30, 3.4, 0.8], arrow: [24, 2.4, 0.62], javelin: [26, 3, 0.62] };

export function createBlows({ fx, RAMP, landAt, shapes }) {
  let k = 0, m = 0.4, dt = 0, purse = 0;
  const lit = (x, y, z, r, c, life, a) => fx.sheen(x, y, z, r, c, life, a);
  return {
    // once a picture: how far off the battle is watched from (0 close up .. 1), the time since the last one
    begin(off, s) { k = off; m = 0.42 + 0.58 * off; dt = s; purse = Math.min(26, purse + s * 60); },

    // a shot: from (x, y, z) at the muzzle to (tx, ty, tz); gy: the ground under the gun; o: { proj, big, age, ramp, c }
    shot(x, y, z, tx, ty, tz, gy, o) {
      if (k < 0.05) return;
      const dx = tx - x, dy = ty - y, dz = tz - z, L = Math.hypot(dx, dy, dz) || 1, ux = dx / L, uy = dy / L, uz = dz / L, gun = o.proj === 'shell' || o.proj === 'rocket' || o.proj === 'flak' || o.big, powder = o.age <= 2;
      const [h, life] = LINE[o.proj] || LINE.beam;
      if (h && !o.lob && L > 24) { // (a howitzer's shell goes up, not across; a rocket has its smoke: exhaust.js). No line of light from the one to the other: the air it has torn open just before the muzzle, grey, gone at once
        const a = 7, q = Math.min(L - a, rnd(38, 60)), t = h * (o.big ? 1.3 : 1), m = a + q / 2;
        fx.card({ sheet: 'trace', fps: 0, frame: 0, lie: [dx, dy, dz], x: x + ux * m, y: y + uy * m, z: z + uz * m, vx: ux * 30, vy: uy * 30, vz: uz * 30, drag: 3, life: life * rnd(0.9, 1.2), s0: t, s1: t * 1.6, asp: q / (t * 4), a: 0.3 * k, cut: [0.14, 0.9], hold: 0.1, c0: AIRY[0], c1: AIRY[1], shade: 0.9, wind: 0.6, pull: 0 });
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
      const T = TAIL[kind], air = kind === 'arrow' || kind === 'bolt' || kind === 'javelin'; if (!T || k < 0.05 || !(dt > 0)) return; const len = Math.min(T[0] * s, flown), h = T[1] * s * 0.55; if (len < 6) return;
      fx.card({ sheet: 'trace', fps: 0, frame: 0, lie: [ux, uy, uz], x: x - ux * len * 0.42, y: y - uy * len * 0.42, z: z - uz * len * 0.42, life: dt * 1.5, s0: h, s1: h, asp: len / (h * 4), a: T[2] * k * (air ? 0.62 : 1), cut: [0.14, 0.14], ...(air ? { c0: AIRY[0], c1: AIRY[0], shade: 0.95 } : { heat: [0.05, 0.05], ramp }), pull: 0 }); // (what is loosed off a string or thrown shows by the air it stirs, it does not glow)
      if (kind === 'ball' && Math.random() < dt * 40) fx.card({ sheet: 'puff', fps: 0, x: x - ux * 5, y: y - uy * 5, z: z - uz * 5, vx: rnd(-2, 2), vy: rnd(0, 4), vz: rnd(-2, 2), life: rnd(0.4, 0.7), s0: 3.5, s1: 8, c0: POWDER[1], c1: POWDER[1], shade: 0.6, wind: 1, rot: rnd(0, TAU), a: 0.7, fade: 0.6 }, true);
    },

    // a heavy hit throws its light on the ground under it
    land(x, gy, z, big, c) { if (k > 0.05) lit(x, gy, z, 40 * big * k, c, 0.26, 0.46 * k); },

    // a blow in a melee at (x, z), the ground gy; hard: 0 a swing, 1 one that lands. What they stand on is thrown up between them, thin enough
    // to see the men through it; a blow that lands strikes a sheaf of sparks over their heads, where nobody in front hides them. dx, dz: the
    // way it goes
    melee(x, gy, z, hard, dx = 0, dz = 0) {
      if (purse < (hard ? -12 : 10)) return; purse--; // (in a great crowd the blows that land come first)
      const [c0, c1, clod] = GROUND[landAt(x, z)] || GROUND.human, q = hard ? 1 : 0.75, D = Math.hypot(dx, dz) || 1, ux = dx / D, uz = dz / D;
      for (let i = 0; i < (hard ? 3 : 2); i++) {
        const a = rnd(0, TAU), v = rnd(18, 40) * m;
        fx.card({ sheet: Math.random() < 0.4 ? 'smoke' : 'puff', fps: 0, x: x + rnd(-3, 3), y: gy + rnd(1, 5) * m, z: z + rnd(-3, 3), vx: Math.cos(a) * v, vy: rnd(10, 26) * q * m, vz: Math.sin(a) * v, drag: 2.6, wind: 0.8, life: rnd(0.7, 1.15), s0: 4 * q * m, s1: rnd(10, 14.5) * q * m, ease: 3, hold: 0.1, fade: 0.9, c0, c1, shade: 0.7, rot: rnd(0, TAU), spin: rnd(-0.6, 0.6), a: 0.13 + 0.47 * k, pull: 1.1 }, i > 0); // (right in front of one it is a breath: thick, each was a lump of bread)
      }
      for (let i = 0, n = hard ? 9 : 3; i < n; i++) { // (turf and mud, torn up by the foot he throws himself forward on: most of it goes on the way the blow went. Every other clod is of what lies on top)
        const a = rnd(0, TAU), v = rnd(10, 34) * (0.55 + 0.45 * m), c = i % 3 === 1 ? c0 : clod, on = hard ? rnd(4, 26) * (0.55 + 0.45 * m) : 0;
        fx.card({ sheet: 'puff', fps: 0, x: x - ux * 4 * m, y: gy + 2 * m, z: z - uz * 4 * m, vx: Math.cos(a) * v + ux * on, vy: rnd(40, 78) * q * (0.62 + 0.38 * m), vz: Math.sin(a) * v + uz * on, grav: 98, drag: 0.4, gy, life: rnd(0.7, 1.1), s0: rnd(1.7, 3.3) * m, s1: rnd(1, 2.1) * m, hold: 0.7, c0: c, c1: c, shade: 0.6, rot: rnd(0, TAU), spin: rnd(-5, 5), a: 1, pull: 2 }, i > 2);
      }
      if (!hard) return;
      const px = x + rnd(-2, 2) * m, py = gy + 13 * (0.72 + 0.28 * k); // (sparks where the blades meet, from afar over their heads: a small hot heart and a sheaf that flies on and falls)
      shapes.spot.add({ x: px, y: py, z, s: 0.75 * m, life: 0.12, hot: HOT, glow: 2.2, cool: EMBER }); shapes.spike.add({ x: px, y: py, z, d: [ux, 0.75, uz], s: 9 * m, p: 0.5, q: 0.034, r: gy, life: rnd(0.4, 0.55), hot: HOT, glow: 2.3, cool: EMBER });
      lit(x, gy, z, 26 * m, '#ffcf90', 0.2, 0.3 * m);
    },
    // one who stands in a melee, between the blows: his feet stir it now and then
    stand(x, gy, z) {
      if (Math.random() < dt * (0.7 + 0.7 * k)) { this.melee(x, gy, z, 0); this.feet(x, gy, z, rnd(0, TAU), 30, 5, false, true); }
      if (purse > 6 && Math.random() < dt * 1.8) { // (what so many feet have stirred up hangs over the ground, knee high and thin, and drifts off)
        purse -= 0.5; const [, c1] = GROUND[landAt(x, z)] || GROUND.human; fx.card({ sheet: 'smoke', fps: 0, x: x + rnd(-6, 6), y: gy + 3 * m, z: z + rnd(-6, 6), vx: rnd(-3, 3), vy: rnd(0.5, 1.8), vz: rnd(-3, 3), drag: 0.8, wind: 0.6, life: rnd(2, 3.2), s0: 8 * m, s1: rnd(17, 25) * m, ease: 1.5, hold: 0.2, fade: 0.95, c0: c1, c1, shade: 0.82, rot: rnd(-0.3, 0.3), spin: rnd(-0.12, 0.12), asp: rnd(1.5, 2.1) * (Math.random() < 0.5 ? -1 : 1), a: 0.09 + 0.2 * k, pull: 0.5 }, true);
      }
    },
    // what feet and hooves throw up behind them as they run: clods in a low arc and under them a short-lived breath of what they run on (mud and earth in the green, red dust in the badlands, snow in the
    // highlands). yaw: where he heads, v: how fast (px a second), r: how large he is, hoof: a horse, a boar, a ram: more of it. Also from right in front of him, thinner there
    feet(x, gy, z, yaw, v, r, hoof, now) {
      const q = clamp((v - 14) / 26, 0, 1) * (hoof ? 1.35 : 0.9); if (q <= 0 || !(dt > 0) || purse < 4 || !now && Math.random() > dt * (hoof ? 9 : 4.5) * (0.4 + q)) return; purse -= 0.6;
      const [c0, c1, clod] = GROUND[landAt(x, z)] || GROUND.human, big = 0.62 + 0.5 * k, bx = -Math.cos(yaw), bz = Math.sin(yaw), side = rnd(-0.3, 0.3) * r, px = x + bx * r * 0.45 - bz * side, pz = z + bz * r * 0.45 + bx * side;
      for (let i = 0, n = hoof ? 5 : 3; i < n; i++) {
        const s = rnd(-0.55, 0.55), w = rnd(16, 34) * q, dx = bx - bz * s, dz = bz + bx * s;
        fx.card({ sheet: 'puff', fps: 0, x: px + rnd(-1, 1), y: gy + 1, z: pz + rnd(-1, 1), vx: dx * w, vy: rnd(26, 52) * Math.sqrt(q), vz: dz * w, grav: 105, drag: 0.4, gy, life: rnd(0.5, 0.85), s0: rnd(0.9, 2) * big, s1: rnd(0.7, 1.4) * big, hold: 0.75, c0: i % 3 ? clod : c0, c1: i % 3 ? clod : c0, shade: 0.55, rot: rnd(0, TAU), spin: rnd(-6, 6), a: 0.95, pull: 1 }, i > 1);
      }
      fx.card({ sheet: Math.random() < 0.5 ? 'smoke' : 'puff', fps: 0, x: px, y: gy + 1.6, z: pz, vx: bx * rnd(5, 12), vy: rnd(4, 9), vz: bz * rnd(5, 12), drag: 2.4, wind: 0.7, life: rnd(0.55, 0.9), s0: 2.4 * big, s1: rnd(6, 9.5) * big * Math.sqrt(q), ease: 3, hold: 0.1, fade: 0.9, c0, c1, shade: 0.72, rot: rnd(0, TAU), spin: rnd(-0.6, 0.6), a: 0.16 + 0.18 * k, pull: 0.6 }, true);
    },
    clear() { purse = 0; }
  };
}
