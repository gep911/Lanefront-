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
import { Break, Fn, If, Loop, abs, attribute, cameraPosition, clamp, cos, dot, exp, exp2, float, floor, fract, hash, int, interleavedGradientNoise, ivec2, length, log, log2, max, min, mix, normalize, positionGeometry, positionWorld, pow, screenCoordinate, screenUV, select, sin, smoothstep, sqrt, step, texture, time, uint, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { gustAt } from './air.js';
import { V, fogHere, load, pic, spotAt } from './frame.js';
import { skyLight, sunTo } from './light.js';
import { frontAt, throughClouds } from './front.js';
import { skyToward } from './mist.js';
import { Pool, faded, sightAt } from './rig.js';
import { RIPPLE, liftAt, waterAt } from './ripples.js';
import { SUN, cloudTex } from './sky.js';
import { HITS, ringsAt } from './drops.js';
import { rng, col } from './kit.js';

export const FINE = uniform(1), MIRROR = uniform(1); // (view.js sets them with the graphics level: the light on the bed; what stands round the water, mirrored in it)
export const GLASS = uniform(new THREE.Vector3(0.14, 0.86, 4)); // how much it mirrors: looked straight down on, more toward the horizon, how suddenly (a little more than real water does, or nothing would show from up here)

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
// webs: R foam (a lace of bubbles, big holes and small ones), G the light on the bed (bright, thin, crossing lines), B soft blotches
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
  return tiling(d, 1);
}
let waves = null, webs = null;
export const waterTex = () => { waves = waves || waveTexture(); webs = webs || webTexture(); return { waves, webs }; }; // (spray.js is made of the same)

// ---------------------------------------------------------------- the lands' water
// thin, deep: the water's own colour where it is shallow and where the bed is lost; clear: how fast that goes (per px of depth); drink:
// how much faster or slower it swallows red, green and blue; rough: how high the small waves stand; sky: what it makes of
// the sky in it, shine: how much, glint: the streak of light on it; light: the light on the bed; surf: how far from the shore the foam lines start (px), foam: how
// white; stir, froth: where it is churned up, and the froth of that (FOAM if it has no colour of its own); skin: what lies on it, 'ice' or 'scum'
const LOOK = {
  sea: { thin: '#54918b', deep: '#23545f', clear: 0.36, drink: [2.3, 0.8, 0.65], rough: 0.8, glint: 0.24, sky: [0.88, 0.97, 1.0], shine: 1, light: 0.5, surf: 30, foam: 0.95, stir: '#8fc7bd', sea: true },
  human: { thin: '#5f8a70', deep: '#1d4648', clear: 0.42, drink: [1.7, 0.75, 1.0], rough: 0.42, glint: 0.22, sky: [0.85, 0.97, 1], shine: 1, light: 0.4, surf: 7, foam: 0.5, stir: '#8d7f58', froth: '#e4decb' },
  elf: { thin: '#58b39a', deep: '#0c4a4c', clear: 0.27, drink: [2.6, 0.7, 0.8], rough: 0.36, glint: 0.3, sky: [0.8, 1.04, 0.98], shine: 1, light: 0.75, surf: 6, foam: 0.45, stir: '#8fd0b4', froth: '#e2f1e6' },
  dwarf: { thin: '#5d8fa3', deep: '#12384c', clear: 0.5, drink: [1.9, 0.9, 0.65], rough: 0.32, glint: 0.35, sky: [0.88, 0.99, 1.1], shine: 1.1, light: 0.2, surf: 5, foam: 0.3, stir: '#8fb6c6', skin: 'ice' },
  orc: { thin: '#6b6538', deep: '#1f2214', clear: 0.75, drink: [0.8, 0.95, 1.6], rough: 0.2, glint: 0.12, sky: [0.86, 0.88, 0.72], shine: 0.7, light: 0, surf: 5, foam: 0.35, stir: '#5d5230', froth: '#b9ad86', skin: 'scum' }
};
const FOAM = '#e6eef0';

// the sea's swell: three long wave trains, [toward x, toward z, length px, height px, speed px/s]
const SWELL = [[0.89, -0.45, 96, 0.34, 15], [0.97, 0.26, 61, 0.21, 12], [0.55, -0.83, 41, 0.12, 9]];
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
// from: the spot on the water, r: which way; -> the colour, and how sure (0 .. 1)
const REACH = 230, STEPS = 14;
const mirrored = Fn(([from, r, noise]) => {
  const out = vec4(0).toVar();
  If(MIRROR.greaterThan(0), () => {
    const R = V.right.div(dot(V.right, V.right)), Up = V.up.div(dot(V.up, V.up)), o = from.sub(V.eye), a = vec3(dot(o, R), dot(o, Up), dot(o, V.fwd)).toVar(), d = vec3(dot(r, R), dot(r, Up), dot(r, V.fwd)).toVar();
    const spot = t => { const q = a.add(d.mul(t)); return vec3(q.x.div(q.z).mul(0.5).add(0.5), q.y.div(q.z).mul(-0.5).add(0.5), q.z); }, far = uv => load('far2', ivec2(uv.mul(V.half.xy))).r;
    const t0 = float(0).toVar(), t1 = float(-1).toVar(), room = float(1).toVar(); // (room: how thick a thing may be taken to be)
    Loop({ start: int(0), end: int(STEPS), type: 'int', condition: '<' }, ({ i }) => {
      const k = float(i).add(noise.mul(0.35)).add(0.5).div(STEPS), t = k.mul(k).mul(REACH).toVar(), q = spot(t).toVar();
      If(q.z.lessThan(4).or(max(abs(q.x.sub(0.5)), abs(q.y.sub(0.5))).greaterThan(0.5)), () => { Break(); });
      const gap = q.z.sub(far(q.xy)).toVar(); room.assign(t.sub(t0).mul(1.1).add(8));
      If(gap.greaterThan(0).and(gap.lessThan(room)), () => { t1.assign(t); Break(); });
      t0.assign(t);
    });
    If(t1.greaterThan(0), () => {
      Loop({ start: int(0), end: int(4), type: 'int', condition: '<' }, () => { const t = t0.add(t1).mul(0.5).toVar(), q = spot(t).toVar(); If(q.z.greaterThan(far(q.xy)), () => { t1.assign(t); }).Else(() => { t0.assign(t); }); });
      const q = spot(t1).toVar(), uv = q.xy, e = max(abs(uv.x.sub(0.5)), abs(uv.y.sub(0.5)));
      out.assign(vec4(min(pic('under').sample(uv).level(float(0)).rgb, vec3(4)), smoothstep(0.5, 0.42, e).mul(smoothstep(1, 0.6, t1.div(REACH))).mul(smoothstep(1, 0.4, q.z.sub(far(uv)).div(room)))));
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
  const level = log2(pix.mul(2.7)).toVar(), sum = float(0).toVar();
  for (const k of [0, 1]) {
    const size = exp2(floor(level).add(k)), q = xz.div(size).toVar(), cell = floor(q).toVar(), seed = uint(int(cell.x).mul(1619).add(int(cell.y).mul(31337)).add(k * 977)).toVar(), h = n => hash(seed.mul(5).add(n));
    const turn = h(0).mul(6.28318).add(time.mul(h(1).mul(2.4).add(1.1))), s = vec2(cos(turn), sin(turn)).mul(sqrt(log(max(h(2), 0.002)).mul(-2))).mul(rough.mul(0.3).add(0.09)), d = hs.sub(s);
    const spot = length(q.sub(cell).sub(vec2(h(3), h(4)).mul(0.5).add(0.25))).mul(size).div(pix);
    sum.addAssign(exp(dot(d, d).mul(-240)).mul(smoothstep(1.1, 0.15, spot)).mul(k ? fract(level) : fract(level).oneMinus()).mul(step(h(5), flock)).mul(h(6).mul(h(6)).mul(h(6)).mul(1.3).add(0.12)));
  }
  return sum;
};

function makeMaterial(land) {
  const K = LOOK[land] || LOOK.human, sea = !!K.sea; waves = waves || waveTexture(); webs = webs || webTexture();
  const m = new THREE.NodeMaterial(); m.name = 'water-' + land; m.transparent = true; m.depthWrite = false; m.fog = false; m.lights = false;
  const wat = attribute('wat', 'vec3'), f = sea ? 0.16 : 0.11, wash = sea ? 0.32 : 0.05;
  // the sheet heaves with the swell offshore; at the shore it washes up and down the beach
  const lift = Fn(() => {
    const xz = positionGeometry.xz, up = sin(beat(xz, f).mul(6.28318)).mul(wash).mul(float(1).sub(smoothstep(0, 34, wat.y)));
    return (sea ? up.add(swellOf(xz).h.mul(wat.z)) : up).add(liftAt(xz));
  })();
  m.positionNode = positionGeometry.add(vec3(0, lift, 0));
  const W = varying(vec3(wat.x.add(lift), wat.yz)); // (how deep it is, how far the shore, k)
  m.fragmentNode = Fn(() => {
    const wp = positionWorld.toVar(), xz = wp.xz, deep = max(W.x, 0).toVar(), shore = W.y, blow = gustAt(wp).toVar(), rough = float(K.rough).mul(blow.mul(0.8).add(1)).toVar();
    const E = normalize(cameraPosition.sub(wp)).toVar(), away = dot(wp.sub(cameraPosition), V.fwd).toVar(), noise = interleavedGradientNoise(screenCoordinate.xy).toVar();

    // ---- the small waves
    const layer = (turn, size, vx, vz) => { // one turned, drifting copy of the tile: its steepness in world x, z, and its height
      const c = Math.cos(turn), s = Math.sin(turn), q = xz.sub(time.mul(vec2(vx, vz))).mul(1 / size), t = texture(waves, vec2(q.x.mul(c).add(q.y.mul(s)), q.y.mul(c).sub(q.x.mul(s))));
      const u = t.r.sub(0.5).mul(6), v = t.g.sub(0.5).mul(6);
      return vec3(u.mul(c).sub(v.mul(s)), u.mul(s).add(v.mul(c)), t.b);
    };
    const a = layer(-0.46, sea ? 212 : 131, 7, -3.5).toVar(), b = layer(0.55, sea ? 87 : 57, 4.6, 1.8).toVar(), c = layer(-1.35, sea ? 34 : 25, 2, -3.6).toVar();
    const calm = smoothstep(0, sea ? 16 : 9, shore).mul(0.7).add(0.3); // (lower in the shallows)
    const slope = a.xy.mul(0.045).add(b.xy.mul(0.05)).add(c.xy.mul(0.055)).mul(rough).mul(calm).toVar();
    if (sea) slope.addAssign(swellOf(xz).s.mul(W.z));
    If(HITS.greaterThan(0.01), () => { slope.addAssign(ringsAt(xz).mul(0.42)); }); // (rain rings on it)
    // the waves that blasts, legs and hulls make (ripples.js): how high the water stands there, the foam on it, what is stirred up in it
    const stir = vec4(0).toVar(), tip = vec2(0).toVar();
    If(RIPPLE.on.greaterThan(0), () => { const q = waterAt(xz, E); stir.assign(q.all); tip.assign(q.slope); slope.addAssign(tip); });
    const crest = a.z.mul(0.45).add(b.z.mul(0.35)).add(c.z.mul(0.2)).toVar(); // about 0.5
    const n = normalize(vec3(slope.x.negate(), 1, slope.y.negate())).toVar();

    // ---- the light on it: the sun as far as nothing keeps it off, and the sky (veil: the same on what lies under it, finish.js)
    const veil = pic('veil').sample(screenUV).toVar(), sun = SUN.col.mul(SUN.flash).mul(sunOn(wp.add(vec3(slope.x, 0, slope.y).mul(16)), noise)).toVar(), sky = skyLight(vec3(0, 1, 0)).mul(SUN.flash).toVar(), lit = sky.add(sun.mul(max(SUN.dir.y, 0))).toVar(); // (lit: on a white sheet lying flat)

    // ---- what lies under it, bent by the waves; the deeper, the more of its light the water swallows, the red first
    const R = V.right.div(dot(V.right, V.right)), Up = V.up.div(dot(V.up, V.up)), tilt = vec3(n.x, 0, n.z).mul(min(deep, 9).mul(0.75).add(0.4)).div(away), bent = screenUV.add(vec2(dot(tilt, R).mul(0.5), dot(tilt, Up).mul(-0.5))).toVar();
    const z1 = load('far', ivec2(clamp(bent, 0, 0.9999).mul(V.size.xy))).r.toVar(), z0 = load('far', ivec2(screenCoordinate.xy)).r, under = z1.greaterThan(away).toVar(), at = select(under, bent, screenUV).toVar(), bed = spotAt(at, select(under, z1, z0)); // (not what stands before the water)
    const down = clamp(wp.y.sub(bed.y), 0, 60).toVar(), way = down.mul(2.3), lost = exp(down.mul(-K.clear)).oneMinus().toVar(), thin = vec3(...col(K.thin)), dark = vec3(...col(K.deep));
    const seenBed = min(pic('under').sample(at).level(float(0)).rgb, vec3(6)).toVar();
    if (K.light) If(FINE.greaterThan(0), () => { // the light on the bed: two nets of it crossing
      const q = xz.add(slope.mul(26)), g1 = texture(webs, q.mul(1 / 118).add(vec2(time.mul(0.011), time.mul(0.007)))).level(float(0)).g, g2 = texture(webs, vec2(q.y, q.x).mul(1 / 91).sub(vec2(time.mul(0.009), time.mul(-0.012)))).level(float(0)).g;
      seenBed.mulAssign(min(g1, g2).mul(5.5).sub(0.35).mul(smoothstep(0.1, 1.4, down)).mul(exp(down.mul(-0.22))).mul(K.light).mul(veil.r).mul(sea ? 1 : W.z.mul(0.7).add(0.3)).add(1));
    });
    const patch = texture(webs, xz.mul(1 / 620)).b.sub(0.5).mul(0.35).add(1); // (big, faint swathes)
    let own = mix(thin.mul(0.55), dark, lost).mul(patch).add(thin.mul(crest.sub(0.5).mul(sea ? 0.3 : 0.16)).mul(rough)); // light through the crests
    if (!sea) own = mix(own, vec3(...col('#5c5239')).mul(0.8), W.z.oneMinus().mul(0.62)); // (a pond the shells have churned up runs brown)
    // where air or mud has been driven into the water it is pale or brown and hides the bed; and light comes through the crest of a wave
    const cloud = clamp(stir.a, 0, 1).mul(smoothstep(0.7, 1.7, deep)).toVar(); lost.assign(max(lost, cloud.mul(0.85)));
    own = mix(own.add(thin.mul(clamp(stir.r, -1.5, 3)).mul(0.16)), vec3(...col(K.stir)).mul(0.8), cloud.mul(0.75));
    const body = seenBed.mul(exp(way.mul(vec3(...K.drink)).mul(-K.clear / 2.3))).add(max(own, vec3(0)).mul(lit).mul(lost)).toVar();

    // ---- what it mirrors: the sky and its clouds, over them what stands round it
    const facing = clamp(dot(n, E), 0, 1).toVar(), r = n.mul(facing.mul(2)).sub(E).toVar(); r.y.assign(max(r.y, 0.05)); r.assign(normalize(r));
    // (the clouds and what stands on the shore show in the broad waves, as shapes that bend; mirrored in every ripple they lay there as torn scraps)
    const flat = normalize(mix(vec3(0, 1, 0), n, 0.45)), r2 = flat.mul(dot(flat, E).mul(2)).sub(E).toVar(), heaven = skyToward(r).mul(SUN.flash).toVar(), cq = xz.add(r2.xz.div(max(r2.y, 0.16)).mul(1500)).sub(SUN.cloud.xy).mul(SUN.cloud.z), cv = texture(cloudTex(), cq).level(float(3)), lo = SUN.cloud.w.oneMinus();
    heaven.assign(mix(heaven, SUN.col.mul(cv.g.mul(0.5).add(0.45)).add(SUN.air.mul(0.9)), smoothstep(lo.sub(0.3), lo.add(0.5), cv.r).mul(SUN.storm.mul(0.75).oneMinus()).mul(0.75)));
    const what = mirrored(wp, normalize(vec3(r2.x, max(r2.y, 0.03), r2.z)), noise).toVar(); what.a.mulAssign(smoothstep(0.75, 0.3, length(tip))); // (on the side of a steep wave its way through the picture is too short to find anything but grains)
    // (where nothing is worked out for it: close in, the bank stands in the water, not the sky)
    const bank = smoothstep(0, sea ? 7 : 11, shore.add(slope.x.add(slope.y).mul(18))).mul(0.65).add(0.35), image = mix(heaven.mul(select(MIRROR.greaterThan(0), float(1), bank)), what.rgb, what.a).mul(vec3(...K.sky)).mul(K.shine);
    const fres = pow(facing.oneMinus(), GLASS.z).mul(GLASS.y).add(GLASS.x).toVar();
    // the sun on it: a broad, soft path toward it, in the path the waves that lean the right way shine, and on them lies the glitter
    const H = normalize(SUN.dir.add(E)), h0 = H.xz.div(max(H.y, 0.05)).toVar(), hs = h0.add(slope.mul(0.6)).toVar(), hw = h0.add(slope.mul(1.7)).toVar(), path = exp(dot(hs, hs).mul(-9)), pack = smoothstep(0.4, 0.68, a.z.mul(0.5).add(b.z.mul(0.5)).add(blow.mul(0.06))).toVar(); // (pack: where the waves crowd)
    const glint = sun.mul(glitter(xz, hs, away.div(V.lens.w.mul(2)), rough, pack.mul(0.85).add(0.06)).mul(mix(float(34), float(8), smoothstep(450, 1500, away))).add(path.mul(0.1)).add(exp(dot(hw, hw).mul(-42)).mul(0.42))).mul(K.glint);

    // ---- foam
    const lace = texture(webs, xz.mul(1 / 74).add(slope.mul(0.22)).add(vec2(time.mul(0.004), 0))).r.mul(0.6).add(texture(webs, vec2(xz.y, xz.x).mul(1 / 41).sub(slope.mul(0.3))).r.mul(0.4)).toVar();
    // a line's front is toward the shore and runs in ragged, as fast as the waves under it let it; its tail lies behind it
    const front = fract(shore.add(crest.sub(0.5).mul(K.surf * 0.55)).mul(1 / (K.surf * 0.52)).add(beat(xz, f))), run = pow(front.oneMinus(), 2.6).mul(smoothstep(0, 0.05, front)).mul(smoothstep(K.surf * 0.12, K.surf, shore.add(crest.sub(0.5).mul(K.surf * 0.9))).oneMinus());
    const rim = smoothstep(0, sea ? 3.6 : 1.8, shore.add(crest.sub(0.5).mul(sea ? 5 : 2.6))).oneMinus();
    const white = max(run.mul(0.72), rim.mul(0.8)), foam = smoothstep(white.oneMinus(), white.oneMinus().add(0.2), lace.mul(0.94)).toVar();
    if (sea) { // white caps: long, torn streaks lying along the swell's crests, soft at the edges, more of them under a gust
      const [dx, dz] = SWELL[0], q = vec2(xz.x.mul(dx).add(xz.y.mul(dz)).sub(time.mul(9)).mul(1 / 46), xz.y.mul(dx).sub(xz.x.mul(dz)).mul(1 / 170)).add(slope.mul(0.1));
      const cap = texture(waves, q).b.mul(0.5).add(crest.mul(0.5)).add(blow.mul(0.05)).add(SUN.storm.mul(0.04));
      foam.assign(max(foam, smoothstep(0.74, 0.94, cap).mul(smoothstep(0.1, 0.6, lace)).mul(smoothstep(14, 60, shore)).mul(0.75)));
    }
    foam.mulAssign(K.foam);
    // the foam of a blast, a wake, a wave that breaks (ripples.js): thick and full of small bubbles at first, then a lace that opens
    const froth = float(0).toVar(), churned = float(0).toVar();
    If(stir.b.greaterThan(0.02), () => {
      const fine = texture(webs, xz.add(E.xz.div(max(E.y, 0.3)).mul(clamp(stir.r, -4, 6))).mul(1 / 31).add(slope.mul(0.12))).r.mul(0.5).add(lace.mul(0.5)).toVar(), b = min(stir.b, 1);
      froth.assign(smoothstep(b.oneMinus(), b.oneMinus().add(0.22), fine.mul(0.93))); churned.assign(froth); foam.assign(max(foam, froth.mul(0.95))); froth.mulAssign(smoothstep(0.35, 0.8, fine).sub(0.75).mul(0.55).sub(dot(tip, SUN.dir.xz).mul(0.4)));
    });

    // ---- what lies on it (a wave's side toward the sun is the brighter)
    const out = mix(body, image, fres).mul(clamp(dot(tip, SUN.dir.xz).mul(-1.1), -0.5, 0.9).add(1)).add(glint).toVar(), diffuse = (c, bump) => c.mul(sky.add(sun.mul(max(dot(normalize(vec3(bump, 1, bump)), SUN.dir), 0))));
    if (K.skin === 'ice') { // a crust of ice along the shore, its edge ragged, cracked in plates, snow blown on it
      const e = shore.add(texture(webs, xz.mul(1 / 96)).b.sub(0.5).mul(17)), on = smoothstep(7.4, 8.2, e).oneMinus().mul(smoothstep(0.02, 0.3, W.z)).toVar(), cr = texture(webs, xz.mul(1 / 170).add(0.4)).g, sn = smoothstep(0.42, 0.7, texture(webs, xz.mul(1 / 57).add(0.17)).b);
      const plate = mix(vec3(...col('#7fa3b4')), vec3(...col('#dfe9ee')), sn.mul(0.8).add(0.1)).mul(smoothstep(0.8, 0.97, cr).mul(-0.5).add(1)).add(smoothstep(6.4, 7.6, e).mul(0.16));
      out.assign(mix(out, mix(diffuse(plate, sn.sub(0.5).mul(0.1)), image, fres.mul(0.5)), on.mul(0.94))); foam.mulAssign(on.oneMinus());
    } else if (K.skin === 'scum') { // rafts of scum drifting on the bog, thick along the shore, torn where it is open
      const q = xz.sub(time.mul(vec2(0.5, -0.25))), s1 = texture(webs, q.mul(1 / 210)).b.mul(0.62).add(texture(webs, q.mul(1 / 63).add(0.4)).b.mul(0.38)), on = smoothstep(0.53, 0.6, s1.add(smoothstep(18, 0, shore).mul(0.12)).sub(lace.mul(0.07))).mul(smoothstep(0.02, 0.4, W.z)).toVar();
      const raft = mix(vec3(...col('#4d5128')), vec3(...col('#7c7a3c')), smoothstep(0.55, 0.8, s1)).mul(lace.mul(0.5).add(0.72));
      out.assign(mix(out, diffuse(raft, lace.sub(0.5).mul(0.2)), on.mul(0.93))); foam.mulAssign(on.oneMinus());
    }
    out.assign(mix(out, (K.froth ? mix(vec3(...col(FOAM)), vec3(...col(K.froth)), churned) : vec3(...col(FOAM))).mul(lit).mul(clamp(froth.add(0.92), 0.5, 1.08)), foam));
    // unseen water loses its colour as the land does, and the fog lies over it. At the waterline the sheet thins out to nothing, so no
    // hard edge shows where it meets the bank
    return vec4(fogHere(faded(out, sightAt(wp))).rgb, smoothstep(0, sea ? 0.55 : 0.4, W.x));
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
  const material = pattern => {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false }), A = attribute('iA', 'vec4'), B = attribute('iB', 'vec4'), p = positionGeometry, c = cos(A.w), s = sin(A.w);
    m.positionNode = vec3(p.x.mul(c).add(p.z.mul(s)).mul(B.x).add(A.x), A.y, p.z.mul(c).sub(p.x.mul(s)).mul(B.x).add(A.z));
    const q = varying(p.xz), h = varying(vec3(B.y, B.z, B.x)), wp = positionWorld; // q: in hull half lengths (or the ring's radius); h: a number of its own, how strong, how big
    const lace = texture(webs, wp.xz.mul(1 / 43)).r.mul(0.55).add(texture(webs, vec2(wp.z, wp.x).mul(1 / 27).add(time.mul(0.01))).r.mul(0.45)), k = pattern(q, h);
    m.colorNode = Fn(() => fogHere(vec3(...col(FOAM)).mul(skyLight(vec3(0, 1, 0)).add(SUN.col.mul(sunOn(positionWorld, interleavedGradientNoise(screenCoordinate.xy))).mul(max(SUN.dir.y, 0)))).mul(SUN.flash).mul(0.92)))();
    m.fog = false; m.opacityNode = smoothstep(k.oneMinus(), k.oneMinus().add(0.22), lace.mul(0.95)).mul(0.92).mul(sightAt(wp));
    return m;
  };
  // the ship points to +x; its bow is at 1, its stern at -1
  const ship = new Pool(scene, patch(-4.6, 1.25, 2.1), material((q, h) => {
    const v = abs(q.y), aft = float(1.02).sub(q.x), arm = v.sub(aft.mul(0.3).add(0.05)), astern = float(-0.82).sub(q.x), wide = astern.mul(0.05).add(0.17);
    const arms = exp(arm.mul(arm).div(aft.mul(0.0032).add(0.0022)).negate()).mul(smoothstep(-0.02, 0.12, aft)).mul(exp(aft.mul(-0.4))).mul(0.98);
    const churn = smoothstep(wide.mul(0.55), wide, v).oneMinus().mul(smoothstep(-0.05, 0.14, astern)).mul(exp(max(astern, 0).mul(-0.42))).mul(0.9);
    const e = length(vec2(q.x.mul(0.96), q.y.mul(4.6))), hull = smoothstep(0.86, 1, e).mul(smoothstep(1.02, 1.3, e).oneMinus()); // (the waterline, near enough an ellipse)
    return max(max(arms, churn).mul(h.y), hull.mul(h.y.mul(0.35).add(0.52)));
  }), { cap: 24, shadow: false, receive: false, order: 3 });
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
