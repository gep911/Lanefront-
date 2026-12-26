// Empires Front 3D view: where raindrops fall on something (GEP 2026-12-26: "as realistic as possible"). Every material that lies in the
// rain asks here (light.js, water.js), only while it rains; the drops in the air are rain.js's. The patterns are worked out per pixel from
// the place and the rain's clock, so they need no particles and stay put on the ground as the camera moves.
import { Fn, atan, exp, floor, fract, hash, int, length, max, renderGroup, sin, step, uint, uniform, vec2 } from 'three/tsl';
import { SUN } from './sky.js';

export const HITS = uniform(0).setGroup(renderGroup); // how many drops are seen to fall on things, 0 .. 1 (rain.js; none on the lowest graphics levels)
// A grid lies over the land, px wide; in each cell a drop falls now and then (pace: how often a second), never twice on one spot.
// f: what it looks like: (toward: from its middle to here, in px; age: 0 .. 1 until the next one; n: this drop's own number)
const falling = (xz, px, turn, pace, few, k, f) => {
  const c = Math.cos(turn), s = Math.sin(turn), q = vec2(xz.x.mul(c).add(xz.y.mul(s)), xz.y.mul(c).sub(xz.x.mul(s))).div(px).toVar(), cell = floor(q).toVar();
  const seed = uint(int(cell.x).mul(1619).add(int(cell.y).mul(31337)).add(k * 977)).toVar(), clock = SUN.pour.mul(pace).add(hash(seed).mul(9)).toVar(), n = seed.add(uint(floor(clock)).mul(uint(7919))).toVar();
  const at = vec2(hash(n), hash(n.add(uint(1)))).mul(few).add((1 - few) / 2), falls = step(hash(n.add(uint(2))), HITS.mul(0.9));
  return f(q.sub(cell).sub(at).mul(px).toVar(), fract(clock).toVar(), n).mul(falls);
};
// rings on standing water: how steep they make it along x and z (which way exactly does not matter: they are rings)
export const ringsAt = Fn(([xz]) => {
  const ring = px => (d, age) => { const l = max(length(d), 1e-3).toVar(), w = l.div(px).sub(age.mul(0.36).add(0.02)).mul(22).toVar(); return d.div(l).mul(w).mul(exp(w.mul(w).negate())).mul(age.oneMinus()).mul(age.oneMinus()); };
  return falling(xz, 5.3, 0.3, 1.05, 0.24, 0, ring(5.3)).add(falling(xz, 7.9, 1.2, 0.8, 0.24, 1, ring(7.9)));
});
// drops bursting on what is solid: a bright point, then a ragged ring of beads flung out from it that is gone at once; 0 .. 1. No two
// alike and none of them even all round: five equal beads looked like a snowflake lying in the rain
export const burstsAt = Fn(([xz]) => {
  const crown = (d, age, n) => {
    const t = age.mul(3.8).toVar(), l = length(d).toVar(), left = max(t.oneMinus(), 0).toVar(), a = atan(d.y, d.x.add(1e-5)).toVar(), r = hash(n.add(uint(3))).mul(6.283).toVar();
    const flung = sin(a.mul(2).add(r)).mul(0.24).add(sin(a.mul(3).sub(r.mul(2))).mul(0.18)).add(0.7), w = l.sub(t.mul(flung).add(0.06)).div(0.085).toVar(), beads = max(sin(a.mul(5).add(r.mul(3))).add(sin(a.mul(7).sub(r))).mul(0.5), 0);
    return exp(l.mul(l).mul(-30)).mul(left).mul(left).add(exp(w.mul(w).negate()).mul(beads.mul(0.9).add(0.12)).mul(left));
  };
  return falling(xz, 4.6, 0.7, 1.5, 0.6, 2, crown).add(falling(xz, 6.1, 1.9, 1.3, 0.6, 3, crown));
});
