// Lanefront "next" renderer: water (GEP 2026-12-23: "improve the quality of the water bodies"). The sea, the lakes and the ponds:
// what their sheets are made of and how they look. world.js lays them out and sinks them when a pond boils away.
//   - a sheet is a mesh in world x/z whose vertices know the water under them (attribute `wat`: how deep it is, how far the shore,
//     and `k`: on the sea how much of the swell runs there, on a pond 1 while nothing has disturbed it: its ice or scum, and clear),
//   - colour by depth: the bed shows through at the shore, with light playing on it, and is lost further out,
//   - small waves from three layers of one tiling picture, each turned its own way so no pattern repeats; a gust ruffles them,
//   - the storm's sky in it: clouds drifting, brighter toward the horizon, a stroke of lightning, a broken streak of light,
//   - foam: lines running up the beach with a tail behind them and a ragged edge on the shore, white caps on the open sea,
//   - each land's own water (LOOK): farm ponds, clear green elven pools, the dwarves' dark lakes with ice along the shore, the
//     orcs' bogs with scum on them.
// Nothing here copies the picture or its depth back, so it costs the same on WebGPU and WebGL 2 and at every graphics level;
// below level 2 (FINE 0) the light on the bed and the finest waves are left out.
import * as THREE from 'three/webgpu';
import { Fn, If, abs, attribute, cameraPosition, cameraViewMatrix, clamp, cos, exp, float, fract, length, max, min, mix, normalize, positionGeometry, positionWorld, pow, sin, smoothstep, texture, time, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { AIR, gustAt } from './air.js';
import { Pool, seenAt, fogged } from './rig.js';
import { rng, col } from './kit.js';

export const FINE = uniform(1); // (view.js sets it with the graphics level)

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

// ---------------------------------------------------------------- the lands' water
// thin, deep: the water's colour where it is shallow and where the bed is lost; clear: how fast that goes (per px of depth); see:
// how solid the sheet is over a bed just under it and over a deep one; rough: how high the small waves stand; sky: what it makes of
// the sky in it, shine: how much, glint: the streak of light on it; light: the light on the bed; surf: how far from the shore the foam lines start (px), foam: how
// white; skin: what lies on it, 'ice' or 'scum'
const LOOK = {
  sea: { thin: '#54918b', deep: '#23545f', clear: 0.36, see: [0.34, 0.95], rough: 0.8, glint: 0.24, sky: [0.88, 0.97, 1.0], shine: 1, light: 0.5, surf: 30, foam: 0.95, sea: true },
  human: { thin: '#5f8a70', deep: '#1d4648', clear: 0.42, see: [0.36, 0.95], rough: 0.42, glint: 0.22, sky: [0.85, 0.97, 1], shine: 1, light: 0.4, surf: 7, foam: 0.5 },
  elf: { thin: '#58b39a', deep: '#0c4a4c', clear: 0.27, see: [0.26, 0.92], rough: 0.36, glint: 0.3, sky: [0.8, 1.04, 0.98], shine: 1, light: 0.75, surf: 6, foam: 0.45 },
  dwarf: { thin: '#5d8fa3', deep: '#12384c', clear: 0.5, see: [0.45, 0.97], rough: 0.32, glint: 0.35, sky: [0.88, 0.99, 1.1], shine: 1.1, light: 0.2, surf: 5, foam: 0.3, skin: 'ice' },
  orc: { thin: '#6b6538', deep: '#1f2214', clear: 0.75, see: [0.6, 0.98], rough: 0.2, glint: 0.12, sky: [0.86, 0.88, 0.72], shine: 0.7, light: 0, surf: 5, foam: 0.35, skin: 'scum' }
};
const FOAM = '#e6eef0';

// the sea's swell: three long wave trains, [toward x, toward z, length px, height px, speed px/s]
const SWELL = [[0.89, -0.45, 96, 0.34, 15], [0.97, 0.26, 61, 0.21, 12], [0.55, -0.83, 41, 0.12, 9]];
const swellOf = xz => { // -> height, and how steep it is along x and z
  let h = float(0), sx = float(0), sz = float(0);
  for (const [dx, dz, L, a, v] of SWELL) { const k = 6.28318 / L, p = xz.x.mul(dx * k).add(xz.y.mul(dz * k)).sub(time.mul(v * k)), c = cos(p).mul(a * k); h = h.add(sin(p).mul(a)); sx = sx.add(c.mul(dx)); sz = sz.add(c.mul(dz)); }
  return { h, s: vec2(sx, sz) };
};
// when a wave runs up the beach here: each stretch of shore keeps its own time
const beat = (xz, f) => time.mul(f).add(sin(xz.x.mul(0.019).add(xz.y.mul(0.007))).mul(0.55)).add(sin(xz.x.mul(0.047).sub(xz.y.mul(0.031))).mul(0.27));

function makeMaterial(land) {
  const K = LOOK[land] || LOOK.human, sea = !!K.sea; waves = waves || waveTexture(); webs = webs || webTexture();
  const m = new THREE.MeshStandardNodeMaterial({ transparent: true, metalness: 0, depthWrite: false });
  const wat = attribute('wat', 'vec3'), f = sea ? 0.16 : 0.11, wash = sea ? 0.32 : 0.05;
  // the sheet heaves with the swell offshore; at the shore it washes up and down the beach
  const lift = Fn(() => {
    const xz = positionGeometry.xz, up = sin(beat(xz, f).mul(6.28318)).mul(wash).mul(float(1).sub(smoothstep(0, 34, wat.y)));
    return sea ? up.add(swellOf(xz).h.mul(wat.z)) : up;
  })();
  m.positionNode = positionGeometry.add(vec3(0, lift, 0));
  const W = varying(vec3(wat.x.add(lift), wat.yz)), deep = max(W.x, 0), shore = W.y;
  const wp = positionWorld, xz = wp.xz, blow = gustAt(wp).toVar(), rough = float(K.rough).mul(blow.mul(0.8).add(1));

  // ---- the small waves
  const layer = (turn, size, vx, vz) => { // one turned, drifting copy of the tile: its steepness in world x, z, and its height
    const c = Math.cos(turn), s = Math.sin(turn), q = xz.sub(time.mul(vec2(vx, vz))).mul(1 / size), t = texture(waves, vec2(q.x.mul(c).add(q.y.mul(s)), q.y.mul(c).sub(q.x.mul(s))));
    const u = t.r.sub(0.5).mul(6), v = t.g.sub(0.5).mul(6);
    return vec3(u.mul(c).sub(v.mul(s)), u.mul(s).add(v.mul(c)), t.b);
  };
  const a = layer(-0.46, sea ? 212 : 131, 7, -3.5).toVar(), b = layer(0.55, sea ? 87 : 57, 4.6, 1.8).toVar();
  const c = Fn(() => { const o = vec3(0, 0, 0.5).toVar(); If(FINE.greaterThan(0), () => { o.assign(layer(-1.35, sea ? 34 : 25, 2, -3.6)); }); return o; })().toVar();
  const calm = smoothstep(0, sea ? 16 : 9, shore).mul(0.7).add(0.3); // (lower in the shallows)
  let slope = a.xy.mul(0.05).add(b.xy.mul(0.055)).add(c.xy.mul(0.05)).mul(rough).mul(calm);
  if (sea) slope = slope.add(swellOf(xz).s.mul(W.z));
  const crest = a.z.mul(0.45).add(b.z.mul(0.35)).add(c.z.mul(0.2)).toVar(); // about 0.5
  const n = normalize(vec3(slope.x.negate(), 1, slope.y.negate())).toVar();

  // ---- the storm's sky in it
  const eye = normalize(cameraPosition.sub(wp)), nv = clamp(n.dot(eye), 0, 1), fres = pow(nv.oneMinus(), 4).mul(0.9).add(0.045).toVar();
  const r = n.mul(nv.mul(2)).sub(eye).toVar(), up = max(r.y, 0.06);
  const at = xz.mul(1 / 1400).add(r.xz.div(up.add(0.4)).mul(0.24)).add(AIR.drift.mul(-1 / 2300));
  const cloud = smoothstep(0.3, 0.72, texture(webs, at).b.mul(0.65).add(texture(webs, at.mul(2.7).add(0.31)).b.mul(0.35)));
  const mist = vec3(AIR.mist), sky = mix(mix(mist.mul(0.42), mist.mul(1.2), cloud), mist, pow(up.oneMinus(), 3)).mul(vec3(...K.sky)).add(vec3(0.5, 0.62, 0.85).mul(AIR.bolt.z.mul(0.5)));
  // a break in the clouds beyond the water: its light lies on the waves as a broken streak
  const side = r.x.mul(AIR.focus.w).sub(r.z.mul(AIR.focus.z)), away = r.x.mul(AIR.focus.z).add(r.z.mul(AIR.focus.w)).sub(0.66), glint = exp(side.mul(side).mul(-150).sub(away.mul(away).mul(26))).mul(smoothstep(0.35, 0.7, cloud).mul(0.8).add(0.2)).mul(smoothstep(0.66, 0.9, c.z.mul(0.8).add(b.z.mul(0.2))).mul(0.94).add(0.06));
  // close in, the bank stands in the water, not the sky
  const bank = smoothstep(0, sea ? 7 : 11, shore.add(slope.x.add(slope.y).mul(18))).mul(0.65).add(0.35);

  // ---- the water itself
  const lost = exp(deep.mul(-K.clear)).oneMinus().toVar(), thin = vec3(...col(K.thin)), dark = vec3(...col(K.deep));
  const patch = texture(webs, xz.mul(1 / 620)).b.sub(0.5).mul(0.35).add(1); // (big, faint swathes)
  let body = mix(thin, dark, lost).mul(patch).add(thin.mul(crest.sub(0.5).mul(sea ? 0.34 : 0.2)).mul(rough)); // light through the crests
  if (!sea) body = mix(body, vec3(...col('#5c5239')), W.z.oneMinus().mul(0.62)); // (a pond the shells have churned up runs brown)
  if (K.light) body = body.add(Fn(() => { // the light on the bed: two nets of it crossing
    const o = float(0).toVar();
    If(FINE.greaterThan(0), () => {
      const q = xz.add(slope.mul(26)), g1 = texture(webs, q.mul(1 / 118).add(vec2(time.mul(0.011), time.mul(0.007)))).g, g2 = texture(webs, vec2(q.y, q.x).mul(1 / 91).sub(vec2(time.mul(0.009), time.mul(-0.012)))).g;
      o.assign(min(g1, g2).mul(3).mul(smoothstep(0.1, 1.1, deep)).mul(exp(deep.mul(-0.42))));
    });
    return o;
  })().mul(K.light).mul(sea ? 1 : W.z.mul(0.7).add(0.3)).mul(thin.add(0.12)));

  // ---- foam
  const lace = texture(webs, xz.mul(1 / 74).add(slope.mul(0.22)).add(vec2(time.mul(0.004), 0))).r.mul(0.6).add(texture(webs, vec2(xz.y, xz.x).mul(1 / 41).sub(slope.mul(0.3))).r.mul(0.4)).toVar();
  const line = fract(shore.mul(1 / (K.surf * 0.52)).add(beat(xz, f))).oneMinus(); // a line's front is toward the shore, its tail behind it
  const run = pow(line, 2.6).mul(smoothstep(K.surf * 0.12, K.surf, shore.add(crest.sub(0.5).mul(K.surf * 0.9))).oneMinus());
  const rim = smoothstep(0, sea ? 3.6 : 1.8, shore.add(crest.sub(0.5).mul(sea ? 5 : 2.6))).oneMinus();
  const white = max(run.mul(0.72), rim.mul(0.8));
  let foam = smoothstep(white.oneMinus(), white.oneMinus().add(0.2), lace.mul(0.94));
  if (sea) { // white caps: long, torn streaks lying along the swell's crests, soft at the edges, more of them under a gust
    const [dx, dz] = SWELL[0], q = vec2(xz.x.mul(dx).add(xz.y.mul(dz)).sub(time.mul(9)).mul(1 / 46), xz.y.mul(dx).sub(xz.x.mul(dz)).mul(1 / 170)).add(slope.mul(0.1));
    const cap = texture(waves, q).b.mul(0.5).add(crest.mul(0.5)).add(blow.mul(0.05));
    foam = max(foam, smoothstep(0.72, 0.92, cap).mul(smoothstep(0.1, 0.6, lace)).mul(smoothstep(14, 60, shore)).mul(0.75));
  }
  foam = foam.mul(K.foam);

  // ---- what lies on it
  let base = body, matt = foam, solid = float(0), lay = float(0);
  if (K.skin === 'ice') { // a crust of ice along the shore, its edge ragged, cracked in plates, snow blown on it
    const e = shore.add(texture(webs, xz.mul(1 / 96)).b.sub(0.5).mul(17)), on = smoothstep(7.4, 8.2, e).oneMinus().mul(smoothstep(0.02, 0.3, W.z)), cr = texture(webs, xz.mul(1 / 170).add(0.4)).g, sn = smoothstep(0.42, 0.7, texture(webs, xz.mul(1 / 57).add(0.17)).b);
    const plate = mix(vec3(...col('#7fa3b4')), vec3(...col('#dfe9ee')), sn.mul(0.8).add(0.1)).mul(smoothstep(0.8, 0.97, cr).mul(-0.5).add(1)).add(smoothstep(6.4, 7.6, e).mul(0.16));
    lay = on; base = mix(base, plate, on); solid = on.mul(0.94); matt = max(foam.mul(on.oneMinus()), on.mul(0.7));
  } else if (K.skin === 'scum') { // rafts of scum drifting on the bog, thick along the shore, torn where it is open
    const q = xz.sub(time.mul(vec2(0.5, -0.25))), s1 = texture(webs, q.mul(1 / 210)).b.mul(0.62).add(texture(webs, q.mul(1 / 63).add(0.4)).b.mul(0.38)), on = smoothstep(0.53, 0.6, s1.add(smoothstep(18, 0, shore).mul(0.12)).sub(lace.mul(0.07))).mul(smoothstep(0.02, 0.4, W.z));
    const raft = mix(vec3(...col('#4d5128')), vec3(...col('#7c7a3c')), smoothstep(0.55, 0.8, s1)).mul(lace.mul(0.5).add(0.72));
    lay = on; base = mix(base, raft, on.mul(0.92)); solid = on.mul(0.95); matt = max(foam.mul(on.oneMinus()), on.mul(0.85));
  }
  foam = foam.mul(lay.oneMinus());

  const seen = seenAt(wp), wet = matt.oneMinus().toVar();
  m.colorNode = fogged(mix(base, vec3(...col(FOAM)), foam), seen);
  m.emissiveNode = sky.mul(fres).mul(bank).mul(K.shine).add(vec3(0.72, 0.82, 0.95).mul(glint).mul(K.glint)).mul(wet).mul(mix(float(0.25), float(1), seen));
  m.roughnessNode = mix(float(0.62), float(0.2), wet);
  m.normalNode = normalize(cameraViewMatrix.mul(vec4(n, 0)).xyz);
  // (at the waterline the sheet thins out to nothing, so no hard edge shows where it meets the bank)
  m.opacityNode = max(max(mix(float(K.see[0]), float(K.see[1]), lost), fres.mul(bank)), max(foam, solid)).mul(smoothstep(0, sea ? 0.55 : 0.4, W.x));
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
    m.colorNode = vec3(...col(FOAM)).mul(AIR.lit).mul(1.02); m.opacityNode = smoothstep(k.oneMinus(), k.oneMinus().add(0.22), lace.mul(0.95)).mul(0.92).mul(seenAt(wp));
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
