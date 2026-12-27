// Lanefront "next" renderer: water (GEP 2026-12-23: "improve the quality of the water bodies"; 2026-12-26: "water reflections ... as
// realistic as possible"). The sea, the lakes and the ponds: what their sheets are made of and how they look. world.js lays them out
// and sinks them when a pond boils away.
//   - a sheet is a mesh in world x/z whose vertices know the water under them (attribute `wat`: how deep it is, how far the shore,
//     and `k`: on the sea how much of the swell runs there, on a pond 1 while nothing has disturbed it: its ice or scum, and clear),
//   - under it lies the picture of the solid things, bent by the waves: the bed, a wader's legs, a hull. The deeper, the more of its
//     light the water swallows, the red first; at the shore the light plays on it,
//   - small waves from three layers of one tiling picture, each turned its own way so no pattern repeats; a gust ruffles them,
//   - over it what it mirrors: the sky and its clouds, and whatever stands round it (banks, trees, houses, ships), looked up in that same
//     picture; and the sun as a path of glints. Clouds, houses and hulls throw their shadows on it,
//   - foam: lines running up the beach with a tail behind them and a ragged edge on the shore, white caps on the open sea,
//   - each land's own water (LOOK): farm ponds, clear green elven pools, the dwarves' dark lakes with ice along the shore, the
//     orcs' bogs with scum on them.
// The picture and its depth lie ready in finish.js's half-size targets, so nothing has to be copied back for it. Below level 2 the
// light on the bed (FINE) and the things round the water (MIRROR) are left out: there it mirrors only the sky.
import * as THREE from 'three/webgpu';
import { Break, Fn, If, Loop, abs, attribute, cameraPosition, clamp, cos, dot, exp, exp2, float, floor, fract, hash, int, interleavedGradientNoise, ivec2, length, log, log2, max, min, mix, normalize, positionGeometry, positionWorld, pow, renderGroup, screenCoordinate, screenUV, select, sin, smoothstep, sqrt, step, texture, time, uint, uniform, uniformArray, varying, vec2, vec3, vec4 } from 'three/tsl';
import { WIND, gustAt } from './air.js';
import { V, fogHere, load, pic, spotAt } from './frame.js';
import { GLOW, LAMP, QUIET, lumOf, skyLight, sunTo } from './light.js';
import { fightAt, frontAt, throughClouds } from './front.js';
import { skyToward } from './mist.js';
import { Pool, faded, sightAt } from './rig.js';
import { RIPPLE, bankAhead, liftAt, waterAt } from './ripples.js';
import { SUN, cloudTex } from './sky.js';
import { HITS, ringsAt } from './drops.js';
import { rng, col } from './kit.js';

export const FINE = uniform(1), MIRROR = uniform(1); // (view.js sets them with the graphics level: the light on the bed; what stands round the water, mirrored in it)
export const POOL = uniform(new THREE.Vector4(0.27, 1.5, 3, 0.74)); // the same for ponds, and at most how much: a lake is a mirror first, and from the player's height as well one has to see in it what stands round it (at 0.14 it was a flat navy hole)
export const GLASS = uniform(new THREE.Vector3(0.24, 1.3, 3)); // (a sea is mostly sky)
// how much it mirrors: looked straight down on, more toward the horizon, how suddenly (a little more than real water does, or nothing would show from up here. It has to be sudden: at one's feet one looks down into a pond, at its far side one sees the sky)

const sstep = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
const N = 256, clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
function tiling(d, aniso) {
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true;
  return t;
}
// small waves: RG how steep the surface is along u and v, B its height. Thirty-odd wave trains that each fit the tile a whole
// number of times, most of them running the same way, with peaked crests and broad troughs
function waveTexture() {
  const R = rng(4242), H = new Float32Array(N * N), U = new Float32Array(N * N), V = new Float32Array(N * N), d = new Uint8Array(N * N * 4);
  for (let w = 0; w < 34; w++) {
    const f = 2.5 + Math.pow(R(), 1.5) * 15, a = (R() + R() + R() - 1.5) * 1.5, kx = Math.round(Math.cos(a) * f), ky = Math.round(Math.sin(a) * f), k = Math.hypot(kx, ky); if (!k) continue;
    const amp = 1 / Math.pow(k, 1.25), ph = R() * 6.283, sx = [], cx = [];
    for (let i = 0; i < N; i++) { const p = kx * i / N * 6.28318 + ph; sx.push(Math.sin(p)); cx.push(Math.cos(p)); }
    for (let j = 0; j < N; j++) {
      const q = ky * j / N * 6.28318, sy = Math.sin(q), cy = Math.cos(q);
      for (let i = 0; i < N; i++) { const s = sx[i] * cy + cx[i] * sy, c = cx[i] * cy - sx[i] * sy, e = Math.exp((s - 1) * 1.2), n = j * N + i; H[n] += amp * e; U[n] += amp * e * c * kx; V[n] += amp * e * c * ky; }
    }
  }
  const norm = (A, mid) => { let m = 0, v = 0; for (const x of A) m += x; m = mid ? m / A.length : 0; for (const x of A) v += (x - m) * (x - m); return [m, 1 / Math.sqrt(v / A.length)]; };
  const [hm, hk] = norm(H, true), uk = norm(U)[1], vk = norm(V)[1], sk = Math.min(uk, vk), b = v => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let n = 0; n < N * N; n++) { d[n * 4] = b(0.5 + U[n] * sk / 6); d[n * 4 + 1] = b(0.5 + V[n] * sk / 6); d[n * 4 + 2] = b(0.5 + (H[n] - hm) * hk / 5); d[n * 4 + 3] = 255; }
  return tiling(d, 2);
}
// webs: R foam (a lace of bubbles, big holes and small ones), G the light on the bed (bright, thin, crossing lines), B soft blotches, A threads:
// thin veins that curl, run together and part again, as the last foam of a wave does (as many spots of each value: k of it is covered where it is over 1 - k)
function webTexture() {
  const R = rng(815), d = new Uint8Array(N * N * 4);
  const cells = n => { const P = []; for (let i = 0; i < n * n; i++) P.push(R(), R()); // -> distance to the nearest and the second nearest point, in cells
    return (u, v) => { const x = u * n, y = v * n, i = Math.floor(x), j = Math.floor(y); let a = 9, b = 9; for (let q = j - 1; q <= j + 1; q++) for (let p = i - 1; p <= i + 1; p++) { const k = (((q + n) % n) * n + (p + n) % n) * 2, dx = p + P[k] - x, dy = q + P[k + 1] - y, e = dx * dx + dy * dy; if (e < a) { b = a; a = e; } else if (e < b) b = e; } return [Math.sqrt(a), Math.sqrt(b)]; }; };
  const big = cells(9), mid = cells(19), lit = cells(7);
  const grid = c => { const g = Array.from({ length: c * c }, R), at = (p, q) => g[((q % c + c) % c) * c + (p % c + c) % c]; return (u, v) => { const x = u * c, y = v * c, i = Math.floor(x), j = Math.floor(y), a = sstep(x - i), b = sstep(y - j); return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b; }; };
  const s5 = grid(5), s9 = grid(9), s17 = grid(17), s31 = grid(31), soft = (u, v) => { const x = u + (s9(v, u) - 0.5) * 0.12, y = v + (s9(u, v) - 0.5) * 0.12; return clamp01((s5(x, y) * 0.4 + s9(x, y) * 0.3 + s17(x, y) * 0.19 + s31(x, y) * 0.11 - 0.5) * 1.5 + 0.5); }; // (bent, so the squares it is made on don't show)
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = i / N, v = j / N, w = soft(u, v), A = big(u + (w - 0.5) * 0.05, v), B = mid(u, v + (w - 0.5) * 0.04), C = lit(u + (s5(u, v) - 0.5) * 0.07, v + (s5(v, u) - 0.5) * 0.07), k = (j * N + i) * 4;
    const f = Math.max(1 - sstep((A[1] - A[0]) / 0.42), 0.8 * (1 - sstep((B[1] - B[0]) / 0.5)));
    d[k] = 255 * Math.min(1, f * 0.72 + w * 0.28); d[k + 1] = 255 * Math.pow(1 - Math.min(1, (C[1] - C[0]) / 0.75), 2.2); d[k + 2] = 255 * w; d[k + 3] = 255;
  }
  const g6 = grid(6), g13 = grid(13), g14 = grid(14), g27 = grid(27), g47 = grid(47), T = new Float32Array(N * N), ridge = (v, k) => { const r = 1 - Math.min(1, Math.abs(v - 0.5) * k); return r * r; };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = i / N, v = j / N, x = u + (g6(u, v) - 0.5) * 0.3 + (g13(v, u) - 0.5) * 0.09, y = v + (g6(v + 0.4, u + 0.7) - 0.5) * 0.3 + (g13(u + 0.3, v + 0.6) - 0.5) * 0.09;
    T[j * N + i] = Math.max(ridge(g14(x, y), 3.4), 0.86 * ridge(g27(y, x), 3), 0.62 * ridge(g47(x, y), 2.6)) + 0.12 * g6(y, x) + 0.1 * g47(u, v);
  }
  Array.from(T.keys()).sort((p, q) => T[p] - T[q]).forEach((n, i) => { d[n * 4 + 3] = 255 * i / (N * N - 1); });
  return tiling(d, 2);
}
let waves = null, webs = null;
export const waterTex = () => { waves = waves || waveTexture(); webs = webs || webTexture(); return { waves, webs }; }; // (spray.js is made of the same)

// ---------------------------------------------------------------- the lands' water
// thin, deep: the water's own colour where it is shallow and where the bed is lost; clear: how fast that goes (per px of depth); drink:
// how much faster or slower it swallows red, green and blue; rough: how high the small waves stand; sky: what it makes of
// the sky in it, shine: how much, glint: the streak of light on it; light: the light on the bed; surf: how far from the shore the foam lines start (px), foam: how
// white; stir, froth: where it is churned up, and the froth of that (FOAM if it has no colour of its own); rag: how far its edge wanders in and out over the uneven bank (px of depth); skin: what lies on it, 'ice' or 'scum'
const LOOK = {
  sea: { thin: '#56827a', deep: '#1c3f45', clear: 0.14, drink: [2.9, 0.72, 0.85], rough: 0.85, glint: 0.2, sky: [0.97, 1, 1], shine: 1, light: 0.8, surf: 60, foam: 0.95, rag: 0.55, stir: '#8fc7bd', sea: true },
  human: { thin: '#5f917f', deep: '#0d3a40', sand: [1.1, 1, 0.8], bank: '#565636', clear: 0.2, drink: [1.5, 0.8, 1.05], rough: 0.7, glint: 0.16, sky: [0.97, 1, 0.98], shine: 1, light: 0.5, surf: 6, foam: 0.34, rag: 0.95, stir: '#5b4a2e', froth: '#b9ad92' },
  elf: { thin: '#69a48e', deep: '#0b3f42', sand: [1.04, 1, 0.84], bank: '#4a5c36', clear: 0.18, drink: [1.8, 0.7, 1.15], rough: 0.5, glint: 0.2, sky: [0.9, 1.02, 0.96], shine: 1, light: 0.8, surf: 5, foam: 0.32, rag: 0.8, stir: '#56603f', froth: '#c3d0bd' },
  dwarf: { thin: '#5f7f83', deep: '#0b1d24', sand: [0.96, 1, 1.02], bank: '#98a3aa', clear: 0.3, drink: [1.6, 0.88, 0.8], rough: 0.42, glint: 0.24, sky: [0.92, 0.98, 1], shine: 0.72, light: 0.2, surf: 5, foam: 0.3, rag: 0.4, stir: '#5f6a68', skin: 'ice' },
  orc: { thin: '#5f3d20', deep: '#1f140b', sand: [1.2, 0.98, 0.7], bank: '#54402c', clear: 0.42, drink: [0.7, 1.05, 1.8], rough: 0.3, glint: 0.12, sky: [0.98, 0.84, 0.66], shine: 0.56, light: 0, surf: 5, foam: 0.35, rag: 0.6, stir: '#5d5230', froth: '#b9ad86', skin: 'scum' }
};
const FOAM = '#e6eef0', FISH = 52; // (FISH: a pond's fish come up one to a square of so many px)

// the sea's swell: three long wave trains, [toward x, toward z, length px, height px, speed px/s]
const SWELL = [[0.89, -0.45, 104, 0.95, 16], [0.62, 0.785, 71, 0.5, 13], [0.55, -0.83, 41, 0.17, 9]]; // (two long ones that cross, and a short one)
const swellOf = xz => { // -> height, and how steep it is along x and z
  let h = float(0), sx = float(0), sz = float(0);
  for (const [dx, dz, L, a, v] of SWELL) { const k = 6.28318 / L, p = xz.x.mul(dx * k).add(xz.y.mul(dz * k)).sub(time.mul(v * k)), c = cos(p).mul(a * k); h = h.add(sin(p).mul(a)); sx = sx.add(c.mul(dx)); sz = sz.add(c.mul(dz)); }
  return { h, s: vec2(sx, sz) };
};
// how much of the sun reaches the surface at p: past ships, trees and cliffs, and through the clouds. (The picture of the solid things has
// their shadows on the bed: over deep water a ship seemed to hang in the air above its own.)
const sunOn = (p, noise) => sunTo(p, 1.2, noise).mul(throughClouds(p, frontAt(p.xz)));
// when a wave runs up the beach here: each stretch of shore keeps its own time
const beat = (xz, f) => time.mul(f).add(sin(xz.x.mul(0.019).add(xz.y.mul(0.007))).mul(0.55)).add(sin(xz.x.mul(0.047).sub(xz.y.mul(0.031))).mul(0.27));

// ---------------------------------------------------------------- what stands round the water, seen in it
// A ray runs on from the water the way the light came from, step by step across the finished picture of the solid things (finish.js
// PIC.under, PIC.far2); where it goes in behind something, that is what the water shows there. Nothing found: the sky.
// from: the spot on the water, r: which way, soft: how much longer than usual rough water draws it out; -> the colour, and how sure (0 .. 1)
const REACH = 230, STEPS = 20;
const mirrored = Fn(([from, r, soft]) => {
  const out = vec4(0).toVar();
  If(MIRROR.greaterThan(0), () => {
    const R = V.right.div(dot(V.right, V.right)), Up = V.up.div(dot(V.up, V.up)), o = from.sub(V.eye), a = vec3(dot(o, R), dot(o, Up), dot(o, V.fwd)).toVar(), d = vec3(dot(r, R), dot(r, Up), dot(r, V.fwd)).toVar();
    const spot = t => { const q = a.add(d.mul(t)); return vec3(q.x.div(q.z).mul(0.5).add(0.5), q.y.div(q.z).mul(-0.5).add(0.5), q.z); }, far = uv => load('far2', ivec2(uv.mul(V.half.xy))).r;
    const t0 = float(0).toVar(), t1 = float(-1).toVar(), room = float(1).toVar(); // (room: how thick a thing may be taken to be)
    Loop({ start: int(0), end: int(STEPS), type: 'int', condition: '<' }, ({ i }) => {
      const k = float(i).add(0.5).div(STEPS) /* (the same steps for every pixel: with a number of its own each found a man standing there or missed him, and the water was full of dark grains) */, t = k.mul(k).mul(REACH).toVar(), q = spot(t).toVar();
      If(q.z.lessThan(4).or(max(abs(q.x.sub(0.5)), abs(q.y.sub(0.5))).greaterThan(0.5)), () => { Break(); });
      const gap = q.z.sub(far(q.xy)).toVar(); room.assign(t.sub(t0).mul(1.1).add(8));
      If(gap.greaterThan(0).and(gap.lessThan(room)), () => { t1.assign(t); Break(); });
      t0.assign(t);
    });
    If(t1.greaterThan(0), () => {
      Loop({ start: int(0), end: int(4), type: 'int', condition: '<' }, () => { const t = t0.add(t1).mul(0.5).toVar(), q = spot(t).toVar(); If(q.z.greaterThan(far(q.xy)), () => { t1.assign(t); }).Else(() => { t0.assign(t); }); });
      const q = spot(t1).toVar(), uv = q.xy, e = max(abs(uv.x.sub(0.5)), abs(uv.y.sub(0.5))), sum = vec4(0).toVar(), high = t1.mul(0.07).add(0.5).mul(0.5).mul(soft).div(length(V.up).mul(q.z)).toVar();
      // (rough water draws a thing out up and down, the more the further off it stands: five looks along that way. Where they find something nearer than the hit it is not the thing itself: so an image has soft ends, no cut edge)
      for (const [o, w] of [[-2, 0.14], [-1, 0.22], [0, 0.28], [1, 0.22], [2, 0.14]]) { const u = vec2(uv.x, uv.y.add(high.mul(o))).toVar(), d = far(clamp(u, 0.001, 0.999)).toVar(); sum.addAssign(vec4(min(pic('under').sample(u).level(float(0)).rgb, vec3(3)), 1).mul(smoothstep(0.2, 0.08, abs(d.sub(q.z)).div(q.z)).mul(w))); }
      out.assign(vec4(sum.rgb.div(max(sum.a, 1e-3)), sum.a.mul(smoothstep(0.5, 0.36, e)).mul(smoothstep(0.9, 0.35, t1.div(REACH))).mul(smoothstep(1, 0.3, q.z.sub(far(uv)).div(room)))));
    });
  });
  return out;
});

// The sun's glitter: countless small facets of the water, each rocking in its own time, and one that happens to throw the sun into the
// eye flashes for that instant. One facet to a cell of a grid about as fine as the picture shows, so from any height they are points.
// Most flashes are faint and few are bright, and they come in flocks that ride the bigger waves with darker water between them (all alike
// and evenly strewn they were stars on a night sky). hs: how a facet has to lie to flash (its steepness along x, z), pix: how big a
// pixel is there, flock: how many here, 0 .. 1; -> 0 .. 1
const glitter = (xz, hs, pix, rough, flock) => {
  const across = V.right.xz.div(max(length(V.right.xz), 1e-4)).toVar(), level = log2(pix.mul(2.7)).toVar(), sum = float(0).toVar();
  for (const k of [0, 1]) {
    const size = exp2(floor(level).add(k)), q = xz.div(size).toVar(), cell = floor(q).toVar(), seed = uint(int(cell.x).mul(1619).add(int(cell.y).mul(31337)).add(k * 977)).toVar(), h = n => hash(seed.mul(5).add(n));
    const turn = h(0).mul(6.28318).add(time.mul(h(1).mul(2.4).add(1.1))), s = vec2(cos(turn), sin(turn)).mul(sqrt(log(max(h(2), 0.002)).mul(-2))).mul(rough.mul(0.2).add(0.05)), d = hs.sub(s);
    const off = q.sub(cell).sub(vec2(h(3), h(4)).mul(0.5).add(0.25)), spot = length(vec2(dot(off, across).mul(0.5), off.x.mul(across.y).sub(off.y.mul(across.x)))).mul(size).div(pix); // (a dash lying across the picture, as the side of a ripple is; round ones were stars)
    sum.addAssign(exp(dot(d, d).mul(-240)).mul(smoothstep(1.1, 0.15, spot)).mul(k ? fract(level) : fract(level).oneMinus()).mul(step(h(5), flock)).mul(h(6).mul(h(6)).mul(h(6)).mul(1.3).add(0.12)));
  }
  return sum;
};

// what glares in the last picture (splash.js takes it out of it): flames, beams and blasts are see-through, so the picture of the solid things
// that the water mirrors does not know them
export const GLARE = texture(new THREE.DataTexture(new Uint8Array(4), 1, 1));
// Fires in the water. A blast's lamp (light.js LAMP) is a point: the waves that lean the right way each show it, so on the water it is a long
// streak toward the eye, torn across by every ripple. What burns for longer (hearth.js: a coarse map of its light) is looked up along the
// mirrored way, a few steps out from here; and the flames themselves in the last picture, along the same way. E: toward the eye, slope: how steep the water is
// here, r: the mirrored way, lull: how high the water stands here, about 0.5, night: 0 .. 1
const lampAt = uniformArray(LAMP.at, 'vec4').setGroup(renderGroup), lampHue = uniformArray(LAMP.hue, 'vec4').setGroup(renderGroup);
const firesIn = (p, E, slope, r, lull, night) => {
  const out = vec3(0).toVar(), lean = dot(slope, E.xz).div(max(length(E.xz), 0.05)).toVar(); // (lean: how far this side of a ripple turns away from the eye, down to where a fire stands)
  If(LAMP.n.greaterThan(int(0)), () => {
    Loop({ start: int(0), end: LAMP.n, type: 'int', condition: '<' }, ({ i }) => {
      const at = lampAt.element(i), to = at.xyz.sub(p).toVar(), q = dot(to, to), H = normalize(normalize(to).add(E)), h = H.xz.div(max(H.y, 0.05)).add(slope.mul(2.4)).toVar(), near = clamp(float(1).sub(q.div(at.w.mul(at.w).mul(2.5))), 0, 1);
      out.addAssign(lampHue.element(i).xyz.mul(near).mul(night.mul(0.6).add(0.4)).mul(exp(dot(h, h).mul(-120)).mul(0.9).mul(smoothstep(-0.02, 0.05, lean).mul(0.8).add(0.2)).add(exp(dot(h, h).mul(-9)).mul(0.03))).mul(near)); // (narrow: a wide one laid a pink sheet over the whole pond)
    });
  });
  if (GLOW.at) If(GLOW.on.greaterThan(0.01), () => {
    const way = r.xz.div(max(length(r.xz), 0.05)).add(slope.mul(1.8)).toVar(), sum = vec3(0).toVar();
    for (const [t, k] of [[14, 0.55], [44, 0.45]]) sum.addAssign(GLOW.at(vec3(p.x.add(way.x.mul(t)), 2, p.z.add(way.y.mul(t)))).mul(k));
    out.addAssign(sum.mul(skyLight(vec3(0, 1, 0)).x.add(skyLight(vec3(0, 1, 0)).y)).mul(night.mul(0.28).add(0.06))); // (no more than a breath of it: it says how light the land is there, not what burns)
  });
  If(MIRROR.greaterThan(0), () => {
    const R = V.right.div(dot(V.right, V.right)), Up = V.up.div(dot(V.up, V.up)), way = normalize(vec3(r.x.sub(slope.x.mul(1.5)), max(r.y, 0.06), r.z.sub(slope.y.mul(1.5)))).toVar(), sum = vec3(0).toVar();
    for (const [t, k] of [[6, 0.12], [13, 0.16], [22, 0.18], [33, 0.18], [47, 0.16], [65, 0.13], [90, 0.09], [126, 0.05]]) {
      const q = p.add(way.mul(lull.mul(0.5).add(0.75).mul(t))).sub(V.eye).toVar() /* (lull: the waves themselves draw it out here and shorten it there. A number of each pixel's own wove a dotted cloth) */, z = max(dot(q, V.fwd), 1), uv = vec2(dot(q, R).div(z).mul(0.5).add(0.5), dot(q, Up).div(z).mul(-0.5).add(0.5)).toVar(), in_ = smoothstep(0.5, 0.46, max(abs(uv.x.sub(0.5)), abs(uv.y.sub(0.5))));
      sum.addAssign(min(max(GLARE.sample(uv).level(float(0)).rgb.sub(0.05), vec3(0)), vec3(4)).mul(in_).mul(k).mul(mix(float(1), smoothstep(-0.012, 0.055, lean), Math.min(1, 0.25 + t / 60)))); // (close under a fire it lies whole in the water, further out only the far side of each ripple still shows it: a streak torn into bars, with dark water between)
    }
    out.addAssign(sum.mul(vec3(1.08, 1.12, 0.5)).mul(night.mul(2.1).add(1.5))); // (a little more yellow than they are: a dim orange on blue water looked pink)
  });
  const L = max(out.r, max(out.g, out.b)).max(1e-4).toVar(); return out.mul(select(L.greaterThan(0.55), exp(L.sub(0.55).mul(-0.8)).oneMinus().mul(0.75).add(0.55).div(L), float(1))).mul(smoothstep(0.25, 0.75, lull).mul(0.5).add(0.72)); // (by its strongest colour: a pure red counts for little as light, slipped through and fed on its own picture from frame to frame until the pond glowed)
  // (never burnt out: a pond beside a blast was a sheet of cream)
};

function makeMaterial(land) {
  const K = LOOK[land] || LOOK.human, sea = !!K.sea; waves = waves || waveTexture(); webs = webs || webTexture();
  const m = new THREE.NodeMaterial(); m.name = 'water-' + land; m.transparent = true; m.depthWrite = false; m.fog = false; m.lights = false;
  const wat = attribute('wat', 'vec3'), f = sea ? 0.16 : 0.11, wash = sea ? 0.8 : 0.05;
  // the sheet heaves with the swell offshore; at the shore it washes up and down the beach
  const lift = Fn(() => {
    const xz = positionGeometry.xz, up = sin(beat(xz, f).mul(6.28318)).mul(wash).mul(float(1).sub(smoothstep(0, 34, wat.y)));
    return (sea ? up.add(swellOf(xz).h.mul(wat.z)) : up).add(liftAt(xz));
  })();
  m.positionNode = positionGeometry.add(vec3(0, lift, 0));
  const W = varying(sea ? vec3(wat.x.add(lift), wat.yz) : vec4(wat.x.add(lift), wat.yz, bankAhead(positionGeometry.xz))); // (how deep it is, how far the shore, k; a pond: how much of its far bank a spot mirrors)
  const armies = sea ? null : varying(fightAt(positionGeometry.xz)); // (a pond steps back where they stand, as the land does: light.js QUIET)
  m.fragmentNode = Fn(() => {
    const wp = positionWorld.toVar(), xz = wp.xz, deep = max(W.x, 0).toVar(), shore = W.y, blow = gustAt(wp).toVar(), rough = float(K.rough).mul(blow.mul(0.8).add(1)).toVar();
    const night = (GLOW.on ? float(GLOW.on) : float(0)).toVar(); // (the picture lifts the dark; water that did the same shone like a lamp. It is the darkest thing in the land, and so every light shows in it)
    const low = max(smoothstep(0.55, 0.2, SUN.dir.y), night.mul(0.85)).toVar(); // (how low the sun stands: by a low one its light lies on the water as a road, as the moon's does, at noon it is a few sparks)
    const E = normalize(cameraPosition.sub(wp)).toVar(), away = dot(wp.sub(cameraPosition), V.fwd).toVar(), foot = away.div(V.lens.w.mul(2)).div(max(E.y, 0.2)).toVar(); // (foot: how much water one pixel covers, along the way one looks, px)

    // ---- where it ends. The bank is not smooth: the line wanders in and out over it, and toward it the water thins out to a film that hardly mirrors, so
    // nowhere is there an outline (stand: how far down it is to what is seen straight behind this spot)
    const z0 = load('far', ivec2(screenCoordinate.xy)).r.toVar(), stand = wp.y.sub(spotAt(screenUV, z0).y).toVar();
    const rag = texture(webs, xz.mul(1 / 61)).b.mul(0.5).add(texture(webs, vec2(xz.y, xz.x).mul(1 / 24)).b.mul(0.32)).add(texture(webs, xz.mul(1 / 8.7)).b.mul(0.18)).toVar();
    const brink = min(W.x, stand).sub(sea ? rag.mul(K.rag) : rag.sub(0.22).mul(K.rag * 0.5)).toVar(), film = smoothstep(0, sea ? 1.6 : 1.5, brink).toVar();

    // ---- the small waves. The wind comes in cat's-paws: a ruffled stretch, dark and full of ripples, beside a smooth one that mirrors the shore
    const wu = xz.x.mul(WIND[0]).add(xz.y.mul(WIND[1])).toVar(), wv = xz.y.mul(WIND[0]).sub(xz.x.mul(WIND[1])).toVar(); // (along the wind, across it)
    // (a pond lies as still as glass, and the wind ruffles it in soft fields a few men long: there it is a breath darker and mirrors nothing clearly)
    const paw = (sea ? smoothstep(0.34, 0.68, texture(webs, xz.sub(time.mul(vec2(3.4, -1.7))).mul(1 / 390)).b) : smoothstep(0.47, 0.7, texture(webs, vec2(wu.sub(time.mul(5)).mul(1 / 330), wv.mul(1 / 150))).b.mul(0.74).add(texture(webs, vec2(wu.sub(time.mul(3.6)).mul(1 / 92), wv.mul(1 / 43))).b.mul(0.26)))).toVar();
    if (sea) rough.mulAssign(paw.mul(0.6).add(0.65)); else { paw.assign(max(paw, SUN.storm.mul(0.9))); rough.assign(blow.mul(0.4).add(1).mul(K.rough / 0.7).mul(SUN.storm.mul(0.7).add(1))); }
    const layer = (turn, size, vx, vz) => { // one turned, drifting copy of the tile: its steepness in world x, z, and its height
      const c = Math.cos(turn), s = Math.sin(turn), q = xz.sub(time.mul(vec2(vx, vz))).mul(1 / size), t = texture(waves, vec2(q.x.mul(c).add(q.y.mul(s)), q.y.mul(c).sub(q.x.mul(s))));
      const u = t.r.sub(0.5).mul(6), v = t.g.sub(0.5).mul(6);
      return vec3(u.mul(c).sub(v.mul(s)), u.mul(s).add(v.mul(c)), t.b);
    };
    const b = layer(sea ? 0.55 : -0.12, sea ? 87 : 49, sea ? 4.6 : 2, sea ? 1.8 : 0.8).toVar(), a = sea ? layer(-0.46, 212, 7, -3.5).toVar() : b, c = layer(sea ? -1.35 : -0.86, sea ? 34 : 20, sea ? 2 : 1.6, sea ? -3.6 : -1.5).toVar(), d = layer(sea ? 0.95 : -0.3, sea ? 15 : 9, sea ? 2.6 : 2, sea ? 1.5 : -0.7).toVar(); // (on a pond they all run more or less with the wind, none longer than a man)
    const seen = size => smoothstep(0.5, 0.16, foot.mul(9 / size)).toVar(), kc = seen(sea ? 34 : 21), kd = seen(sea ? 15 : 10); // (from afar the fine ones go: a wave under three pixels long is no wave but a woven cloth. The long ones and the picture in the water carry it there)
    const calm = smoothstep(0, sea ? 16 : 9, shore).mul(0.7).add(0.3); // (lower in the shallows)
    const slope = (sea ? a.xy.mul(0.02).add(b.xy.mul(0.034)).add(c.xy.mul(0.07).mul(kc)).add(d.xy.mul(paw.mul(0.05).add(0.018)).mul(kd))
      : b.xy.mul(paw.mul(0.01).add(0.006)).add(c.xy.mul(kc).mul(paw.mul(0.03).add(0.003))).add(d.xy.mul(kd).mul(paw.mul(0.042).add(0.002)))).mul(rough).mul(calm).toVar(); // (a hand high at most: with more it was crumpled foil)
    if (sea) slope.addAssign(swellOf(xz).s.mul(W.z).mul(1.25));
    else if (!K.skin) { // a fish has come up: now here, now there a ring runs out over the deep and is gone
      const q = xz.div(FISH).toVar(), i = floor(q).toVar(), seed = uint(int(i.x).mul(1619).add(int(i.y).mul(31337))).toVar(), h = k => hash(seed.mul(5).add(k)), t = fract(time.mul(1 / 9).add(h(0))).toVar(), o = q.sub(i).sub(vec2(h(1), h(2)).mul(0.36).add(0.32)).mul(FISH).toVar(), r = length(o).toVar(), w = r.sub(t.mul(46)).toVar();
      slope.addAssign(o.div(max(r, 0.5)).mul(sin(w.mul(2))).mul(exp(w.mul(w).mul(-0.17))).mul(smoothstep(0.35, 0.06, t)).mul(step(h(3), 0.75)).mul(smoothstep(1.8, 3.2, W.x)).mul(SUN.storm.oneMinus()).mul(0.055));
    }
    const ringsLight = float(1).toVar(); If(HITS.greaterThan(0.01), () => { const q = ringsAt(xz).toVar(); slope.addAssign(q.mul(0.42)); ringsLight.assign(clamp(dot(q, E.xz).mul(3).add(1), 0.4, 2.2)); }); // (rain rings on it)
    // the waves that blasts, legs and hulls make (ripples.js): how high the water stands there, the foam on it, what is stirred up in it
    const stir = vec4(0).toVar(), tip = vec2(0).toVar();
    If(RIPPLE.on.greaterThan(0), () => { const q = waterAt(xz, E); stir.assign(q.all); tip.assign(q.slope); slope.addAssign(tip); slope.addAssign(c.xy.mul(kc).mul(0.075).add(d.xy.mul(kd).mul(0.09)).mul(smoothstep(0.03, 0.42, length(tip)).add(smoothstep(0.1, 0.8, stir.a).mul(0.5)))); }); // (and it is choppy where they run: a smooth swell alone looked airbrushed)
    const crest = a.z.mul(0.4).add(b.z.mul(0.33)).add(c.z.mul(0.27)).toVar(); // about 0.5
    const n = normalize(vec3(slope.x.negate(), 1, slope.y.negate())).toVar();

    // ---- the light on it: the sun as far as nothing keeps it off, and the sky (veil: the same on what lies under it, finish.js)
    const veil = pic('veil').sample(screenUV).toVar(), sun = SUN.col.mul(SUN.flash).mul(sea ? sunOn(wp.add(vec3(slope.x, 0, slope.y).mul(16)), interleavedGradientNoise(screenCoordinate.xy)) : pic('veil').sample(screenUV.add(vec2(slope.x, slope.y).mul(3).div(away))).r).toVar(), sky = skyLight(vec3(0, 1, 0)).mul(SUN.flash).toVar(), lit = sky.add(sun.mul(max(SUN.dir.y, 0))).toVar(); // (lit: on a white sheet lying flat)

    // ---- what lies under it, bent by the waves; the deeper, the more of its light the water swallows, the red first
    const R = V.right.div(dot(V.right, V.right)), Up = V.up.div(dot(V.up, V.up)), tilt = vec3(n.x, 0, n.z).mul(min(deep, 9).mul(0.75).add(0.4)).div(away), bent = screenUV.add(vec2(dot(tilt, R).mul(0.5), dot(tilt, Up).mul(-0.5))).toVar();
    const z1 = load('far', ivec2(clamp(bent, 0, 0.9999).mul(V.size.xy))).r.toVar(), under = z1.greaterThan(away).toVar(), at = select(under, bent, screenUV).toVar(), bed = spotAt(at, select(under, z1, z0)); // (not what stands before the water)
    const down = clamp(wp.y.sub(bed.y), 0, 60).toVar(), drop = sea ? null : smoothstep(1.3, 3, down.add(rag.sub(0.5).mul(2.6).mul(smoothstep(0.4, 1.6, down)))).toVar(), murk = (sea ? down : down.mul(0.8).add(drop.mul(9))).toVar(), way = murk.mul(2.3), lost = exp(murk.mul(-K.clear)).oneMinus().toVar(), // (drop: a pond has a shelf along its shore where one sees every stone, and then an edge, wandering in and out, beyond which it is deep)
       thin = vec3(...col(K.thin)), dark = vec3(...col(K.deep));
    const seenBed = min(pic('under').sample(at).level(float(0)).rgb, vec3(6)).toVar();
    if (sea) { // its bed: pebbles and gravel washed clean along the shore, further in dark beds of weed with bare silt between them
      const q = xz.add(slope.mul(min(down, 5).mul(2))).toVar(), t1 = texture(webs, q.mul(1 / 71)).b.mul(0.62).add(texture(webs, vec2(q.y, q.x.negate()).mul(1 / 27)).b.mul(0.38)).toVar(), stones = texture(webs, q.mul(1 / 19)).r, weed = smoothstep(0.47, 0.62, t1).mul(smoothstep(0.9, 2.2, down)).mul(0.25);
      seenBed.mulAssign(mix(vec3(1), vec3(0.36, 0.5, 0.22), weed)); seenBed.mulAssign(smoothstep(0.62, 0.2, stones).mul(0.75).add(0.66).sub(1).mul(smoothstep(2.6, 0.5, down)).mul(smoothstep(0, 0.35, down)).mul(smoothstep(1.1, 0.3, foot)).add(1));
    } else { // the shelf: pale sand with drifts of gravel on it, and toward its edge weed, all bent one way by the wind
      const q = xz.add(slope.mul(min(down, 5).mul(2.5))).toVar(), spots = texture(webs, q.mul(1 / 67)).b.toVar(), shelf = smoothstep(0.05, 0.7, down).mul(drop.oneMinus()).toVar();
      seenBed.assign(mix(seenBed, vec3(...K.sand).mul(lumOf(seenBed)).mul(spots.mul(0.7).add(0.62)), shelf.mul(K.skin ? 0.3 : 0.7))); // (the land's own mud, washed clean: with a paint of its own it was a mustard ring)
      const weed = smoothstep(0.5, 0.63, texture(webs, vec2(wu.mul(1 / 74).add(sin(wv.mul(0.17).add(time.mul(0.8))).mul(0.012)), wv.mul(1 / 15))).b).mul(smoothstep(0.4, 0.56, spots)).mul(smoothstep(0.5, 1.3, down)).mul(0.8);
      seenBed.mulAssign(mix(vec3(1), vec3(0.28, 0.44, 0.2), weed));
    }
    if (K.light) If(FINE.greaterThan(0), () => { // the light on the bed: two nets of it crossing
      const q = xz.add(slope.mul(26)), g1 = texture(webs, q.mul(1 / 66).add(vec2(time.mul(0.019), time.mul(0.012)))).level(float(0)).g, g2 = texture(webs, vec2(q.y, q.x).mul(1 / 49).sub(vec2(time.mul(0.016), time.mul(-0.021)))).level(float(0)).g;
      seenBed.mulAssign(min(g1, g2).mul(7).sub(0.35).mul(smoothstep(0.1, 1.2, down)).mul(exp(down.mul(-0.26))).mul(sea ? K.light : drop.oneMinus().mul(K.light * 0.6)).mul(veil.r).mul(sea ? 1 : W.z.mul(0.7).add(0.3)).mul(night.mul(-0.92).add(1)).add(1));
    });
    seenBed.mulAssign(night.mul(-0.5).add(1)); // (the moon does not reach down there)
    const patch = sea ? texture(webs, xz.mul(1 / 620)).b.sub(0.5).mul(0.35).add(1).mul(paw.mul(-0.3).add(1.16)) : paw.mul(-0.16).add(1.05); // (big, faint swathes, and the wind's)
    let own = mix(thin.mul(sea ? 0.42 : 0.52), dark, sea ? smoothstep(0, 0.92, lost) : smoothstep(0.1, 0.78, lost)).mul(patch).add(thin.mul(crest.sub(0.5).mul(sea ? 0.5 : 0.08)).mul(rough)); // light through the crests; and where the bed falls away a pond glows green before it goes dark
    if (!sea) own = mix(own, vec3(...col(K.skin === 'ice' ? '#36403f' : '#4c4029')).mul(0.62), W.z.oneMinus().mul(0.62)); // (a pond the shells have churned up runs brown, in the snow grey as slush)
    // where air or mud has been driven into the water it is pale or brown and hides the bed; and light comes through the crest of a wave
    const cloud = clamp(stir.a, 0, 1).mul(smoothstep(0.7, 1.7, deep)).toVar(); lost.assign(max(lost, cloud.mul(sea ? 0.85 : 0.72)));
    own = mix(own.add(thin.mul(clamp(stir.r, -1.5, 3)).mul(0.16)), vec3(...col(K.stir)).mul(0.62), cloud.mul(0.7)).mul(night.mul(-0.58).add(1));
    const body = seenBed.mul(exp(way.mul(vec3(...K.drink)).mul(-K.clear / 2.3))).add(max(own, vec3(0)).mul(sea ? mix(lit, sky.add(SUN.col.mul(max(SUN.dir.y, 0)).mul(0.5)), 0.72) : K.skin ? lit : mix(lit, sky.mul(1.15).add(SUN.col.mul(max(SUN.dir.y, 0)).mul(0.6)), 0.7)).mul(lost)).toVar(); // (the light in deep water has come from all round it: a cloud's shadow is no more than a breath on it, not a navy blot beside a turquoise one, and a lake in the shade keeps its colour)

    // ---- what it mirrors: the sky and its clouds, over them what stands round it
    const facing = clamp(dot(n, E), 0, 1).toVar(), r = n.mul(facing.mul(2)).sub(E).toVar(); r.y.assign(max(r.y, 0.05)); r.assign(normalize(r));
    // (the clouds and what stands on the shore show in the broad waves, as shapes that bend; mirrored in every ripple they lay there as torn scraps. And the
    // clouds are no more than a paler, cool breath in it: bright and warm, with an edge, they lay on it like scum)
    const fa = sea ? 0.05 : 0, fb = sea ? 0.055 : 0.014, fc = sea ? 0.03 : 0.016, bends = (sea ? rough : rough.mul(paw.mul(1.4).add(0.3))).toVar(), flat = normalize(vec3(a.x.mul(fa).add(b.x.mul(fb)).add(c.x.mul(kc).mul(fc)).mul(bends).add(tip.x.mul(0.4)).negate(), 1, a.y.mul(fa).add(b.y.mul(fb)).add(c.y.mul(kc).mul(fc)).mul(bends).add(tip.y.mul(0.4)).negate())), r2 = flat.mul(dot(flat, E).mul(2)).sub(E).toVar(), heaven = skyToward(r).mul(SUN.flash).toVar(), bright = lumOf(heaven).max(1e-4).toVar(), most = lumOf(sky).mul(1.15).add(lumOf(SUN.col).mul(0.35)).add(0.03).toVar(); // (the sky over a pond in the shade is as bright as over any other)
    // (never paler than the light that lies on the land: a whole sunset in a pond was a slab of cream. And less blue than overhead: haze and thin cloud are in it as well)
    heaven.assign(mix(vec3(bright), heaven, sea ? 0.7 : 0.55).mul(float(sea ? 1 : 1.15).div(bright.div(most).add(1)))); bright.assign(lumOf(heaven));
    if (!sea) {
      // a pond's sky has form, or it is a sheet of paint: paler low down (the pond's far side) and deeper overhead (at one's feet), one big soft cloud in it, and round the sun it is brighter and
      // warmer; and along its far side the bank stands in it, dark: so the water has a light and a dark side
      heaven.mulAssign(mix(float(1.32), float(0.72), smoothstep(0.3, 0.92, r2.y)));
      const cp = xz.add(r2.xz.div(max(r2.y, 0.2)).mul(230)).sub(SUN.cloud.xy.mul(0.4)).mul(1 / 1050), puff = smoothstep(0.4, 0.95, texture(cloudTex(), cp).level(float(2.6)).r).toVar();
      heaven.assign(mix(heaven.mul(0.62), max(heaven, mix(vec3(0.93, 0.99, 1.05), SUN.hue, 0.22).mul(min(lumOf(SUN.fleece).mul(0.92), bright.mul(1.9)))), puff.mul(SUN.storm.mul(0.45).oneMinus()).mul(0.55))); // (a breath of it: a whole white one was milk)
      if (!K.skin) { const li = lumOf(heaven).max(1e-4).toVar(), warm = smoothstep(0.1, 0.75, heaven.r.sub(heaven.b).div(li)).toVar(); heaven.assign(mix(heaven, vec3(0.7, 1.02, 1.3).mul(li).mul(0.8), warm.mul(0.72))); } // (smoky air over burning ground, or a low sun's haze, mirrored as it is made of a pond a pan of brown mud: water stays the one cool place in the picture, what is warm in it are the streaks of the sun and the fires, and what stands on the bank)
      if (!K.skin) heaven.mulAssign(mix(vec3(0.62, 1.02, 1.1), vec3(0.9, 1.01, 1.04), puff)); // (green-blue as the water under it, but for the cloud: grey on dark water was slate)
      heaven.addAssign(SUN.hue.mul(most).mul(pow(max(dot(r2, SUN.dir), 0), 10)).mul(SUN.storm.oneMinus()).mul(night.mul(-0.7).add(1)).mul(low.mul(0.7).add(0.12))); // (the sun's own side of it, warm)
      heaven.assign(mix(heaven, vec3(...col(K.bank)).mul(lit).mul(0.42), W.w.mul(0.86)));
    } else { // the sea has the colour of the air over it, golden toward a low sun and pewter away from it, darker at one's feet and paler further out; the clouds lie on it as wide, soft fields
      heaven.assign(mix(heaven, SUN.air.mul(bright.div(max(lumOf(SUN.air), 1e-3))), low.mul(0.3).add(0.2)).mul(mix(float(1.3), float(0.75), smoothstep(0.28, 0.9, r2.y))));
      const rs = vec3(E.x.negate(), E.y, E.z.negate()).toVar(), cp = xz.add(rs.xz.div(max(rs.y, 0.2)).mul(420)).add(slope.mul(230)).sub(SUN.cloud.xy.mul(0.4)).mul(1 / 1300);
      heaven.assign(mix(heaven.mul(0.84), max(heaven, mix(vec3(0.9, 0.99, 1.07), SUN.hue, low.mul(0.4)).mul(min(lumOf(SUN.fleece).mul(0.85), bright.mul(2.1)))), smoothstep(0.3, 0.92, texture(cloudTex(), cp).level(float(3.6)).r).mul(SUN.storm.mul(0.5).oneMinus()).mul(0.8)));
      heaven.addAssign(SUN.hue.mul(most).mul(pow(max(dot(r2, SUN.dir), 0), 8)).mul(SUN.storm.oneMinus()).mul(night.mul(-0.7).add(1)).mul(low.mul(0.95).add(0.06)));
    }
    // (each ripple's far side shows the pale sky low down, its near side the dark one overhead: broken streaks of light and dark lying across the picture. The big waves of a blast count for little here, or the pond was liquid metal)
    heaven.mulAssign(clamp(dot(slope.sub(tip.mul(0.75)), E.xz).div(max(length(E.xz), 0.05)).mul(sea ? 2.6 : mix(float(3), float(K.skin ? 2 : 1.4), smoothstep(0.5, 0.85, E.y))), sea ? -0.55 : -0.3, sea ? 0.9 : 0.4).add(1)); // (calmer from high above: there the armies are to be found at a glance)
    // (looked down on, a true mirror shows the bank as short as the bank itself is seen; drawn longer it reads as water at a glance)
    const what = mirrored(wp, normalize(vec3(r2.x, max(r2.y, 0.03).mul(sea ? 1 : mix(float(1), float(0.42), smoothstep(0.42, 0.8, E.y))), r2.z)), sea ? float(1) : paw.mul(2).add(1)).toVar(); what.a.mulAssign(smoothstep(0.75, 0.3, length(tip))); if (!sea) what.a.assign((K.skin ? what.a : smoothstep(0.2, 0.85, what.a)).mul(paw.mul(-0.5).add(1))); /* (what only one look in five finds is a scrap of red far out, no man) */ // (on the side of a steep wave its way through the picture is too short to find anything but grains)
    // (where nothing is worked out for it: close in, the bank stands in the water, not the sky)
    const bank = smoothstep(0, sea ? 7 : 11, shore.add(slope.x.add(slope.y).mul(18))).mul(0.65).add(0.35), image = mix(heaven.mul(select(MIRROR.greaterThan(0), float(1), bank)), what.rgb.mul(sea || K.skin ? 0.86 : 0.74), what.a).mul(vec3(...K.sky)).mul(K.shine).mul(paw.mul(sea ? -0.22 : -0.3).add(sea ? 1.1 : 1.08)).toVar();
    image.assign(mix(image, vec3(0.88, 0.98, 1.05).mul(lumOf(sky)).mul(ringsLight).mul(sea ? 0.75 : 0.85).mul(clamp(dot(slope, E.xz).div(max(length(E.xz), 0.05)).mul(sea ? 4 : 1.5), sea ? -0.6 : -0.3, sea ? 1 : 0.45).add(1)), SUN.rain.mul(sea ? 0.6 : 0.72))); // (a pond in the rain is pitted all over: it mirrors no shapes any more, it turns pale and grey)
    if (K.skin) { const li = lumOf(image).max(1e-4).toVar(), warm = smoothstep(0.1, 0.75, image.r.sub(image.b).div(li)).toVar(); image.assign(mix(image, vec3(0.7, 1.02, 1.3).mul(li).mul(0.8), warm.mul(0.72))); }
    image.mulAssign(night.mul(sea ? -0.68 : -0.8).add(1)); const fire = firesIn(wp, E, slope, r2, crest, night).toVar(), hot = lumOf(fire).toVar(); // (and in the dark every fire and every blast, drawn out toward the eye and broken by the waves)
    const glass = (sea ? pow(facing.oneMinus(), GLASS.z).mul(GLASS.y).add(GLASS.x).min(0.5) : pow(facing.oneMinus(), POOL.z).mul(POOL.y).add(K.skin === 'ice' ? 0.25 : POOL.x).min(POOL.w)).toVar(), fres = (sea || K.skin === 'ice' ? glass : glass.mul(drop.mul(0.45).add(0.55)).mul(paw.mul(-0.22).add(1)).add(max(what.a.mul(0.72), W.w.mul(drop.mul(0.5).add(0.5)).mul(0.3)).mul(K.skin ? 0 : 1))).add(SUN.rain.mul(sea ? 0.1 : 0.17)).mul(film.mul(0.82).add(0.18)).toVar(), flare = clamp(glass, 0.15, 0.24).mul(film).toVar(); // (flare: a fire is so much brighter than all else that it shows in the water from high above as well)
    // the sun on it: a broad, soft path toward it, in the path the waves that lean the right way shine, and on them lies the glitter
    const H = normalize(SUN.dir.add(E)), h0 = H.xz.div(max(H.y, 0.05)).toVar(), hs = h0.add(slope.mul(0.6)).toVar(), hw = h0.add(slope.mul(2.4)).toVar(), path = exp(dot(hs, hs).mul(-9)), pack = smoothstep(0.4, 0.68, a.z.mul(0.5).add(b.z.mul(0.5)).add(blow.mul(0.06))).toVar(); // (pack: where the waves crowd)
    const glint = (sea ? sun.mul(glitter(xz, hs, away.div(V.lens.w.mul(2)), rough, smoothstep(0.42, 1, pack).mul(0.7).add(0.004)).mul(mix(float(34), float(8), smoothstep(450, 1500, away))).mul(path.mul(0.3)).add(path.mul(low.mul(0.07).add(0.04))).add(exp(dot(hw, hw).mul(-46)).mul(low.mul(0.3).add(0.14))))
      : sun.mul(exp(dot(hs, hs).mul(-6.5)).mul(low.mul(low).mul(0.55).add(low.mul(0.2)).add(0.03)).mul(clamp(dot(slope, E.xz).div(max(length(E.xz), 0.05)).mul(6), -0.5, 1).add(1)))).mul(K.glint).mul(film).mul(night.mul(sea ? 0.6 : 1.8).add(1)); // (a pond does not glitter: white dust lay on it; the sun lies in it as one broad, soft glow. By night the moon lays a silver road on the black water)

    // ---- foam: a web of threads. Where it is thick only small holes are left in it, then they open and it hangs together in threads, at last a few of them
    // drift on the dark water. The waves pull it about, so the threads lie along them. k: how much of this spot's water it covers
    const pulled = xz.add(a.xy.mul(2.4)).add(b.xy.mul(1.2)).toVar(), t1 = texture(webs, pulled.mul(1 / 53).add(vec2(time.mul(0.004), 0))), t2 = texture(webs, vec2(pulled.y, pulled.x.negate()).mul(1 / 24).add(slope.mul(0.12)));
    const lace = t1.a.mul(0.5).add(t2.a.mul(0.32)).add(t2.r.mul(0.24)).sub(0.53).mul(1.5).add(0.5).toVar(), spun = (k, soft = 0.34) => smoothstep(k.oneMinus(), k.oneMinus().add(soft), lace).mul(k.mul(0.45).add(0.5));
    const gap = sea ? smoothstep(0.38, 0.64, texture(webs, xz.mul(1 / 103).add(time.mul(vec2(0.007, -0.005)))).b).toVar() : float(0.6); // (a wave does not break all along the shore at once: here it foams, there it glides)
    // a line's front is toward the shore and runs in ragged, as fast as the waves under it let it; its tail lies behind it
    const front = fract(shore.add(crest.sub(0.5).mul(K.surf * (sea ? 0.42 : 0.8))).mul(1 / (K.surf * 0.52)).add(beat(xz, f))), run = pow(front.oneMinus(), sea ? 1.35 : 1.9).mul(smoothstep(0, sea ? 0.05 : 0.09, front)).mul(smoothstep(K.surf * (sea ? 0.3 : 0.12), K.surf, shore.add(crest.sub(0.5).mul(K.surf * (sea ? 0.35 : 0.9)))).oneMinus());
    const rim = smoothstep(sea ? 1 : 0.34, 0.04, brink); // (the last of a wave, where it runs out on the sand)
    const foam = spun(max(run.mul(sea ? gap.mul(0.4).add(0.6) : gap.mul(0.75)).mul(sea ? 1 : SUN.storm.mul(0.6)), rim.mul(gap.mul(0.7).add(sea ? 0.4 : 0.05)).mul(sea ? 0.85 : SUN.storm.mul(0.2).add(0.03))), sea ? 0.5 : 0.34).toVar(); // (on a pond no wave runs up unless it storms)
    if (sea) { // white caps: where the crests are steepest a wave breaks: a bright line along its crest, behind it threads drawn out along the swell; more of them under a gust
      const drawn = texture(webs, vec2(wu.sub(time.mul(2)).mul(1 / 23), wv.mul(1 / 60)).add(a.xy.mul(0.05))).a.mul(0.6).add(lace.mul(0.4)).toVar();
      for (const [n, [dx, dz, L, , v]] of [SWELL[0], SWELL[1]].entries()) { // (b: how far behind the crest, 0 .. 1 of the way to the next one; which: this crest's own number; along it here and there a stretch breaks)
        const p = xz.x.mul(dx).add(xz.y.mul(dz)).sub(time.mul(v)).div(L).sub(0.25).add(texture(webs, xz.mul(1 / 240)).b.sub(0.5).mul(0.5)).toVar(), which = floor(p).add(1).toVar(), b = fract(p).oneMinus().toVar(), along = xz.y.mul(dx).sub(xz.x.mul(dz));
        const breaks = smoothstep(n ? 0.62 : 0.56, n ? 0.76 : 0.72, texture(webs, vec2(along.mul(1 / 330).add(which.mul(0.37)), which.mul(0.61).add(time.mul(0.006)))).level(float(0)).b.add(SUN.storm.mul(0.12)).add(blow.mul(0.05))), k = smoothstep(0, 0.018, b).mul(pow(b.oneMinus(), 18).mul(0.62).add(pow(b.oneMinus(), 5).mul(0.36))).mul(breaks).mul(smoothstep(16, 60, shore)).mul(smoothstep(0.3, 0.9, W.z)).toVar();
        foam.assign(max(foam, smoothstep(k.oneMinus(), k.oneMinus().add(0.28), drawn).mul(k.mul(0.5).add(0.45)).mul(SUN.storm.mul(0.2).add(0.72))));
      }
    }
    else {
      // a thread of foam where a pond's water meets the bank, there and gone again; and when it storms short white crests on the ruffled water, a few px long, lying across the wind
      foam.assign(max(foam, smoothstep(0.01, 0.05, brink).mul(smoothstep(0.17, 0.06, brink)).mul(smoothstep(0.5, 0.68, texture(webs, xz.mul(1 / 27).add(time.mul(0.006))).b.add(lace.sub(0.5).mul(0.4)))).mul(K.skin === 'ice' ? 0 : K.skin ? 0.5 : 0.26)));
      const crests = b.z.mul(0.6).add(c.z.mul(0.4)).toVar();
      foam.assign(max(foam, smoothstep(0.66, 0.84, crests).mul(smoothstep(0.35, 0.95, lace)).mul(SUN.storm).mul(smoothstep(4, 14, shore)).mul(1.5)));
    }
    foam.mulAssign(K.foam);
    // the foam of a blast, a wake, a wave that breaks (ripples.js): thick and full of small bubbles at first, then a lace that opens
    const froth = float(0).toVar(), churned = float(0).toVar();
    If(stir.b.greaterThan(0.02), () => {
      // (it gathers: whole where a lot of it has just been thrown up, then it draws together to threads and streaks with clear dark water between, and a thin milk of bubbles under them)
      const at = xz.add(E.xz.div(max(E.y, 0.3)).mul(clamp(stir.r, -4, 6))).toVar(), pull = at.add(a.xy.mul(3.4)).add(tip.mul(5)).toVar(), b = min(stir.b, 1).toVar(), pix = away.div(V.lens.w.mul(2)).mul(N * 1.4), look = (q, size) => texture(webs, q).level(log2(max(pix.div(size), 1))); // (its level is worked out: inside a branch the card cannot tell it)
      const S1 = sea ? 39 : 21, S2 = sea ? 17 : 9, S3 = sea ? 71 : 47, f1 = look(pull.mul(1 / S1), S1), f2 = look(vec2(pull.y, pull.x).mul(1 / S2), S2), f3 = look(vec2(pull.x.mul(0.6).sub(pull.y.mul(0.8)), pull.x.mul(0.8).add(pull.y.mul(0.6))).mul(1 / S3), S3), /* (finer on a pond, or it was marble) */ threads = f1.a.mul(0.3).add(f2.a.mul(0.22)).add(f2.r.mul(0.18)).add(f3.a.mul(0.17)).add(f1.b.mul(0.22)).sub(0.51).mul(1.75).add(0.5).toVar(), clots = f1.b.mul(0.4).add(f2.b.mul(0.2)).add(f3.b.mul(0.4)).sub(0.5).mul(3.1).add(0.5), torn = mix(threads, clots, smoothstep(0.35, 0.95, b).mul(0.68)).toVar(); // (thin it is threads, of three sizes; thick it lies in soft, torn clots: all threads it looked like marble)
      const drift = look(vec2(pull.x.mul(0.8).add(pull.y.mul(0.6)).mul(1 / 118), pull.y.mul(0.8).sub(pull.x.mul(0.6)).mul(1 / 54)), 54).b.sub(0.5).mul(1.2).toVar(); // (thick here, thin there)
      const k = b.mul(0.6).add(drift.mul(b.oneMinus().mul(0.7).add(0.8))).clamp(0, sea ? 0.72 : 0.52).toVar(); // (never the whole pond: a small one was a sheet of pink cream after two bombs)
      froth.assign(max(smoothstep(k.oneMinus(), k.oneMinus().add(0.5), torn).mul(k.mul(0.46).add(0.5)), smoothstep(0.1, 0.9, b).mul(0.2)).min(1)); churned.assign(froth); foam.assign(max(foam, froth.mul(sea ? 0.95 : K.skin ? 0.6 : 0.5))); froth.mulAssign(torn.sub(0.85).mul(0.62).sub(dot(tip, SUN.dir.xz).mul(0.5)));
    });

    // ---- what lies on it (a wave's side toward the sun is the brighter)
    const out = mix(body, image, K.skin === 'ice' ? fres.mul(0.62) : fres).mul(clamp(dot(tip, SUN.dir.xz).mul(-1.1), -0.5, 0.9).add(1)).add(glint).toVar(); out.assign(out.mul(smoothstep(0, 0.5, hot).mul(-0.75).add(1)).add(fire.mul(flare))); // (where a fire stands in it, it outshines the sky's blue: laid over it, orange turned to pink)
    const diffuse = (c, bump) => c.mul(sky.add(sun.mul(max(dot(normalize(vec3(bump, 1, bump)), SUN.dir), 0))));
    if (K.skin === 'ice') { // a crust of ice along the shore, its edge ragged, cracked in plates, snow blown on it
      { // further out the whole lake lies under dark, clear ice: white cracks run through it, the wind has drawn its snow out over it in long drifts. Where shells have struck it is open water, the broken edge white
        const calm = W.z.add(texture(webs, xz.mul(1 / 58)).b.sub(0.5).mul(0.5)).toVar(), sheet = smoothstep(0.42, 0.5, calm).mul(smoothstep(0.1, 0.5, down)).toVar(), torn = smoothstep(0.42, 0.5, calm).mul(smoothstep(0.66, 0.52, calm));
        const crack = max(smoothstep(0.86, 0.96, texture(webs, xz.mul(1 / 640).add(0.31)).g), smoothstep(0.88, 0.99, texture(webs, vec2(xz.y, xz.x.negate()).mul(1 / 290).add(0.13)).g).mul(0.5)).toVar();
        const drift = texture(webs, vec2(wu.mul(1 / 330), wv.mul(1 / 96))).b.mul(0.7).add(texture(webs, vec2(wu.mul(1 / 92), wv.mul(1 / 37)).add(0.4)).b.mul(0.3)).toVar(), laid = smoothstep(0.5, 0.64, drift).toVar();
        const clear = mix(vec3(...col('#0d1f29')), vec3(...col('#2c4c5b')), smoothstep(0.3, 0.72, texture(webs, xz.mul(1 / 170).add(0.6)).b)).add(vec3(...col('#9db7c2')).mul(crack.mul(0.8)));
        out.assign(mix(out, mix(mix(diffuse(clear, 0), image, fres.mul(0.9)), diffuse(vec3(...col('#c3d0d9')), laid.sub(0.5).mul(0.2)), max(laid.mul(0.86), torn.mul(0.7))), sheet)); foam.mulAssign(sheet.oneMinus());
      }
      // (each plate shrinks from its cracks the further out it lies: along the shore they are locked together, then dark water opens between them, at last single floes drift there. g: 1 on a crack, 0 in the middle of a plate)
      const e = shore.add(texture(webs, xz.mul(1 / 118)).b.sub(0.5).mul(26)).toVar(), there = smoothstep(0.02, 0.3, W.z), g = texture(webs, xz.mul(1 / 104).add(0.4)).g.toVar(), g2 = texture(webs, vec2(xz.y, xz.x.negate()).mul(1 / 61).add(0.13)).g, edge = mix(float(0.86), float(-0.05), smoothstep(4, 21, e)).toVar(), pix = clamp(foot.mul(0.09), 0.02, 0.3).toVar();
      const on = smoothstep(edge.add(pix), edge.sub(pix), g).mul(there).toVar(), snow = smoothstep(0.36, 0.56, texture(webs, xz.mul(1 / 49).add(0.17)).b.mul(0.8).add(texture(webs, xz.mul(1 / 17)).b.mul(0.2)).add(smoothstep(12, 0, e).mul(0.16)).sub(smoothstep(edge.sub(0.3), edge, g).mul(0.2))).toVar(), up = smoothstep(edge.sub(0.34), edge, g).toVar();
      const bare = mix(vec3(...col('#3d5a68')), vec3(...col('#7f9aa6')), smoothstep(0.2, 0.7, texture(webs, xz.mul(1 / 33).add(0.6)).b)).mul(smoothstep(0.45, 0.9, g2).mul(0.55).add(1)); // (grey-blue and glassy, hairline cracks in it white)
      const plate = mix(bare, vec3(...col('#cfd9e0')), snow.mul(0.93)).mul(up.mul(snow.mul(-0.2).add(0.34)).oneMinus());
      out.mulAssign(smoothstep(edge.add(0.34), edge, g).mul(there).mul(smoothstep(24, 15, e)).mul(-0.6).add(1)); // (they lie a hand thick on the water: it is dark under their edges)
      out.assign(mix(out, mix(diffuse(plate, snow.sub(0.5).mul(0.12)), image, fres.mul(snow.mul(-0.85).add(0.95))), on.mul(0.97))); foam.mulAssign(on.oneMinus());
    } else if (K.skin === 'scum') { // rafts of scum drifting on the bog, thick along the shore, torn where it is open
      const q = xz.sub(time.mul(vec2(0.5, -0.25))), s1 = texture(webs, q.mul(1 / 210)).b.mul(0.62).add(texture(webs, q.mul(1 / 63).add(0.4)).b.mul(0.38)), on = smoothstep(0.53, 0.63, s1.add(smoothstep(18, 0, shore).mul(0.12)).sub(lace.mul(0.1))).mul(smoothstep(0.02, 0.4, W.z)).toVar();
      const raft = mix(vec3(...col('#2b2d1b')), vec3(...col('#444328')), smoothstep(0.55, 0.8, s1)).mul(lace.mul(0.5).add(0.72));
      { // (oil: thin bands of colour, green to violet to gold, that follow each other round the thick of it; only as bright as the sky it throws back)
        const o1 = texture(webs, q.mul(1 / 155).add(0.23)).b.mul(0.7).add(texture(webs, vec2(q.y, q.x).mul(1 / 58).add(slope.mul(0.5))).b.mul(0.3)).toVar(), film_ = smoothstep(0.5, 0.6, o1).mul(smoothstep(0.02, 0.4, W.z)).mul(SUN.rain.mul(-0.7).add(1)).toVar();
        out.assign(mix(out, out.mul(0.5).add(cos(vec3(0, 2.1, 4.2).add(o1.mul(64))).mul(0.36).add(vec3(0.6, 0.55, 0.5)).mul(lumOf(image)).mul(0.36)), film_.mul(0.7)));
      }
      out.assign(mix(out, diffuse(raft, lace.sub(0.5).mul(0.2)), on.mul(0.93))); foam.mulAssign(on.oneMinus());
    }
    out.assign(mix(out, (K.froth ? mix(vec3(...col(FOAM)), vec3(...col(K.froth)), churned) : vec3(...col(FOAM))).mul(mix(lit, vec3(lumOf(lit)), 0.45)).mul(clamp(froth.add(0.92), 0.5, 1.08)).mul(sea ? lace.mul(0.34).add(0.72) : float(1)).mul(night.mul(-0.4).add(1)), foam));
    if (!sea) { // in the shade under a steep bank, and where armies stand: it steps back as the land round it does (light.js, the same numbers)
      out.mulAssign(smoothstep(0.05, 0.14, W.x.div(shore.add(1.5))).mul(smoothstep(8, 0.5, shore)).mul(-0.42).add(1));
      const usual = clamp(lumOf(SUN.col).mul(0.66).add(lumOf(sky).mul(0.9)), 0.3, 1.05).mul(0.17), k = armies.mul(0.8).toVar(), l = lumOf(out).toVar(); out.assign(mix(out, vec3(l), k.mul(QUIET.y).mul(0.25)).div(k.mul(QUIET.x).mul(min(l.div(usual), 5)).add(1)));
    }
    // unseen water loses its colour as the land does, and the fog lies over it
    return vec4(fogHere(faded(out, sightAt(wp))).rgb, smoothstep(0, 0.2, brink));
  })();
  return m;
}
const made = {};
export const waterMaterial = land => { const k = LOOK[land] ? land : 'human'; return made[k] || (made[k] = makeMaterial(k)); };

// ---------------------------------------------------------------- sheets
// a mesh of n points lying in world x/z, all normals up, with room for their depths; idx: its triangles
export function sheetGeometry(n, idx) {
  const g = new THREE.BufferGeometry(), nor = new Float32Array(n * 3); for (let i = 1; i < nor.length; i += 3) nor[i] = 1;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('wat', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setIndex(new THREE.BufferAttribute(n > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), 1));
  return g;
}
// how far a spot is from the nearest of these points (a shore), up to `far`
export function shoreIndex(pts, far) {
  const B = new Map(), key = (i, j) => i * 8192 + j; for (const p of pts) { const k = key(Math.floor(p[0] / far), Math.floor(p[1] / far)); if (!B.has(k)) B.set(k, []); B.get(k).push(p); }
  return (x, z) => { const i = Math.floor(x / far), j = Math.floor(z / far); let d = far * far; for (let v = j - 1; v <= j + 1; v++) for (let u = i - 1; u <= i + 1; u++) { const l = B.get(key(u, v)); if (l) for (const p of l) { const e = (p[0] - x) * (p[0] - x) + (p[1] - z) * (p[1] - z); if (e < d) d = e; } } return Math.sqrt(d); };
}

// ---------------------------------------------------------------- what moves in it
// Flat patches of foam on the surface, one draw for all ships and one for everything wading: a ship's wake (two arms spreading
// from the bow, the churned water behind the stern, a line of foam along the hull even when it lies still) and the rings round a
// soldier or a tank in the shallows. Patterns only, worked out per pixel; they need no particles.
export function createWakes(scene) {
  webs = webs || webTexture();
  const patch = (x0, x1, w) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([x0, 0, -w, x0, 0, w, x1, 0, -w, x1, 0, w]), 3)); g.setIndex([0, 1, 2, 2, 1, 3]); g.userData = { attrs: ['position'], tris: 2 }; return g; };
  const material = (pattern, shade = null) => { // (shade: how dark the water is there, 0 .. 1: under a ship's flank it lies in the hull's own shade)
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false }), A = attribute('iA', 'vec4'), B = attribute('iB', 'vec4'), p = positionGeometry, c = cos(A.w), s = sin(A.w);
    m.positionNode = vec3(p.x.mul(c).add(p.z.mul(s)).mul(B.x).add(A.x), A.y, p.z.mul(c).sub(p.x.mul(s)).mul(B.x).add(A.z));
    const q = varying(p.xz), h = varying(vec3(B.y, B.z, B.x)), wp = positionWorld; // q: in hull half lengths (or the ring's radius); h: a number of its own, how strong, how big
    const lace = texture(webs, wp.xz.mul(1 / 41)).a.mul(0.5).add(texture(webs, vec2(wp.z, wp.x).mul(1 / 19).add(time.mul(0.01))).a.mul(0.28)).add(texture(webs, vec2(wp.z, wp.x).mul(1 / 19).add(time.mul(0.01))).r.mul(0.28)).sub(0.53).mul(1.4).add(0.5), k = pattern(q, h);
    const white = smoothstep(k.oneMinus(), k.oneMinus().add(0.36), lace).mul(k.mul(0.45).add(0.47)), dark = shade ? shade(q, h).mul(white.oneMinus()) : float(0), whole = white.add(dark);
    m.colorNode = Fn(() => fogHere(mix(vec3(0.012, 0.022, 0.026), vec3(...col(FOAM)).mul(skyLight(vec3(0, 1, 0)).add(SUN.col.mul(sunOn(positionWorld, interleavedGradientNoise(screenCoordinate.xy))).mul(max(SUN.dir.y, 0)))).mul(SUN.flash).mul(0.86), white.div(max(whole, 1e-3)))))();
    m.fog = false; m.opacityNode = whole.mul(sightAt(wp));
    return m;
  };
  // the ship points to +x; its bow is at 1, its stern at -1
  const ship = new Pool(scene, patch(-4.6, 1.25, 2.1), material((q, h) => {
    const v = abs(q.y), aft = float(1.02).sub(q.x), arm = v.sub(aft.mul(0.3).add(0.05)), astern = float(-0.82).sub(q.x), wide = astern.mul(0.05).add(0.17);
    const arms = exp(arm.mul(arm).div(aft.mul(0.0032).add(0.0022)).negate()).mul(smoothstep(-0.02, 0.12, aft)).mul(exp(aft.mul(-0.4))).mul(0.98);
    const churn = smoothstep(wide.mul(0.55), wide, v).oneMinus().mul(smoothstep(-0.05, 0.14, astern)).mul(exp(max(astern, 0).mul(-0.42))).mul(0.9);
    const e = length(vec2(q.x.mul(0.96), q.y.mul(4.6))), hull = smoothstep(0.86, 1, e).mul(smoothstep(1.02, 1.3, e).oneMinus()); // (the waterline, near enough an ellipse)
    return max(max(arms, churn).mul(h.y), hull.mul(h.y.mul(0.35).add(0.52)));
  }, q => { const e = length(vec2(q.x.mul(0.97), q.y.mul(4.1))); return smoothstep(1.75, 0.98, e).mul(0.62); }), { cap: 24, shadow: false, receive: false, order: 3 });
  const wade = new Pool(scene, patch(-1, 1, 1), material((q, h) => {
    const d = length(q), ring = sin(d.mul(15).sub(time.mul(5)).add(h.x)).mul(0.5).add(0.5), out = smoothstep(0.35, 1, d).oneMinus();
    return pow(ring, 2).mul(0.92).mul(out).mul(h.y.mul(0.8).add(0.2)).add(smoothstep(0.5, 0.36, d).mul(0.3).mul(h.y.mul(0.6).add(0.4)));
  }), { cap: 64, shadow: false, receive: false, order: 3 });
  return {
    begin() { ship.begin(); wade.begin(); },
    // L: half the hull's length; k: how fast it goes, 0 .. 1
    ship(x, y, z, yaw, L, k) { ship.put(x, y, z, yaw, L, 0, k, 0, 1, 1, 1, 0, 0, 0, 0, 1e5); },
    wade(x, y, z, r, k, id) { wade.put(x, y, z, id, r, id * 2.4, k, 0, 1, 1, 1, 0, 0, 0, 0, 1e5); },
    end() { ship.end(); wade.end(); }
  };
}
