// Empires Front 3D view: what stands on the ground close up. From where a battle is watched the painted turf is enough (turf.js); from low down it was "a clean green carpet, like a golf course
// under toy soldiers" (24 low cameras round one fight, 2026-12-26). So near the camera, and only there, things stand on it: short turf blade by blade, clumps of long grass that hide a foot, seed
// heads, clover, flowers of one kind together, thistles, pebbles. Where the armies trod (turf.js: the wear map) the grass lies flat, further in it is gone, and clods, torn sods, stones and
// broken shafts lie in the mud. One patch of ground, TILE px square, holds them all, no two alike; it is laid side by side, a quarter turn now and then, round the spot the camera looks at. What
// stands where is decided in the vertex shader, out of maps of the ground (its height, its colour, where anything grows, how worn it is): nothing is worked out or sent as the camera moves but the
// places of the patches. From high up nothing of it is drawn. Two draw calls: the patches close by, and those further off with a third of it all.
import * as THREE from 'three/webgpu';
import { Fn, attribute, clamp, cos, float, floor, fract, ivec2, length, max, min, mix, normalize, positionGeometry, select, sin, smoothstep, sqrt, texture, time, transformNormalToView, uniform, varyingProperty, vec2, vec3 } from 'three/tsl';
import { LitMaterial } from './light.js';
import { AIR, windAt } from './air.js';
import { V } from './frame.js';
import { rng } from './kit.js';
import { createMeadow } from './meadow.js'; // the bigger tufts and beds of grass, as far as one sees

const TILE = 56, CAP = 48, TURF = 0, LONG = 1, SEED = 2, BLOOM = 3, HERB = 4, CLOD = 5, STONE = 6, THISTLE = 7, SHAFT = 8, FLAT = 9; // (a man is some 11 px tall)
const WIDE = [310, 410], REACH = [118, 100]; // the picture's width (px of the lane) at which it starts to go, and is gone; how far round the camera's spot it is laid, by the zoom

// ---------------------------------------------------------------- the patch: every blade, clod and stone of it. [far: the third that is drawn further off too]
function patch(seed) {
  const R = rng(seed), r = (a, b) => a + (b - a) * R(), P = [], N = [], Q = [], C = [], near = [], far = []; let I = near, at = [0, 0, 0, 0], own = 0;
  // n: a normal, c: its colour (0..1; 0.5 is the ground's own when own is 0, the mud's when it is -1; own 1: a colour of its own), h: how high on the plant, 0 .. 1
  const v = (x, y, z, n, c, h = 0) => { const l = Math.hypot(...n) || 1; P.push(x, y, z); N.push(n[0] / l * 127, n[1] / l * 127, n[2] / l * 127, own * 127); Q.push(...at); C.push(...c.map(q => Math.max(0, Math.min(255, q * 255))), h * 255); return P.length / 3 - 1; };
  const root = (kind, x = R() * TILE, z = R() * TILE) => { at = [x, z, kind, R()]; }, some = k => { I = R() < k ? far : near; };
  // a blade: from (x, z) l long, leaning towards a, w wide at its foot; it bends over the more the longer it is
  const blade = (x, z, l, a, lean, w, c0, c1, long) => {
    const ca = Math.cos(a), sa = Math.sin(a), t = r(-0.9, 0.9), wx = -Math.sin(a + t) * w / 2, wz = Math.cos(a + t) * w / 2, up = Math.sqrt(Math.max(0.1, 1 - lean * lean)), n0 = [-ca * 0.35 + wx, 0.9, -sa * 0.35 + wz], n1 = [-ca * 0.35 - wx, 0.9, -sa * 0.35 - wz];
    if (!long) { I.push(v(x - wx, 0, z - wz, n0, c0), v(x + wx, 0, z + wz, n1, c0), v(x + ca * l * lean, l * up, z + sa * l * lean, [-ca * 0.2, 1, -sa * 0.2], c1, 1)); return; }
    const m = 0.5, mx = x + ca * l * lean * 0.34, mz = z + sa * l * lean * 0.34, my = l * up * 0.62, cm = c0.map((q, i) => (q + c1[i]) * m), A = v(x - wx, 0, z - wz, n0, c0), B = v(x + wx, 0, z + wz, n1, c0), D = v(mx - wx * 0.86, my, mz - wz * 0.86, n0, cm, 0.6), E = v(mx + wx * 0.86, my, mz + wz * 0.86, n1, cm, 0.6), F = v(x + ca * l * lean, l * up, z + sa * l * lean, [ca * 0.1, 1, sa * 0.1], c1, 1);
    I.push(A, B, D, B, E, D, D, E, F);
  };
  const green = k => { const b = k * r(0.8, 1.2), y = r(-0.08, 0.1); return [(0.5 + y) * b, 0.5 * b, (0.42 - y) * b]; }, straw = k => { const b = k * r(0.85, 1.15); return [0.66 * b, 0.56 * b, 0.38 * b]; };
  // short turf: a few blades from one root
  for (let i = 0; i < 620; i++) { some(0.24); root(TURF); own = 0; const n = 4, a0 = r(0, 6.28); for (let j = 0; j < n; j++) { const l = r(1.1, 2.7), a = a0 + j / n * 6.28 + r(-0.6, 0.6), dry = R() < 0.2; blade(r(-0.6, 0.6), r(-0.6, 0.6), l, a, r(0.2, 0.75), r(0.2, 0.36), green(0.46), dry ? straw(1.45) : green(1.6), false); } }
  // clumps of long grass, thick and high in the middle: a fountain of blades. They stand together (three or four spots a patch)
  const beds = Array.from({ length: 7 }, () => [R() * TILE, R() * TILE, r(3, 8)]);
  for (let i = 0; i < 112; i++) { const b = beds[i % 7], a = r(0, 6.28), d = b[2] * Math.sqrt(R()), q = 1 - 0.45 * d / 8; some(0.42); if (i % 4) root(LONG, (b[0] + Math.cos(a) * d + TILE) % TILE, (b[1] + Math.sin(a) * d + TILE) % TILE); else root(LONG); own = 0; const n = 5, a0 = r(0, 6.28), dry = R() < 0.22; for (let j = 0; j < n; j++) { const e = a0 + j / n * 6.28 + r(-0.5, 0.5), c = dry || R() < 0.12; blade(r(-0.5, 0.5), r(-0.5, 0.5), r(3.2, 6) * q, e, r(0.14, 0.62), r(0.32, 0.5), green(0.4), c ? straw(1.55) : green(1.66), j < 4); } }
  // stalks with a seed head
  for (let i = 0; i < 26; i++) { const b = beds[i % 4]; I = far; root(SEED, (b[0] + r(-7, 7) + TILE) % TILE, (b[1] + r(-7, 7) + TILE) % TILE); for (let j = 0; j < 2; j++) { const a = r(0, 6.28), l = r(4, 6.2), k = r(0.08, 0.3), x = r(-0.6, 0.6), z = r(-0.6, 0.6), X = x + Math.cos(a) * l * k, Z = z + Math.sin(a) * l * k; own = 0; const c0 = green(0.7), c1 = straw(1.05); I.push(v(x - 0.07, 0, z, [0, 1, 0.2], c0), v(x + 0.07, 0, z, [0, 1, 0.2], c0), v(X, l, Z, [0, 1, 0.2], c1, 1)); const w = r(0.16, 0.24), t = r(0, 3), wx = Math.cos(t) * w, wz = Math.sin(t) * w, dx = Math.cos(a) * 0.4, dz = Math.sin(a) * 0.4, A = v(X, l - 0.35, Z, [0, 0.4, 1], straw(0.8), 0.95), B = v(X + wx + dx * 0.4, l + 0.4, Z + wz + dz * 0.4, [wx, 0.2, wz], straw(1.25), 1), D = v(X - wx + dx * 0.4, l + 0.4, Z - wz + dz * 0.4, [-wx, 0.2, -wz], straw(1), 1), E = v(X + dx, l + 1.35, Z + dz, [0, 1, 0], straw(1.35), 1); I.push(A, B, D, B, E, D); } }
  // flowers: a stalk, five petals round a yellow eye. (Their colour is the shader's: one kind together)
  for (let i = 0; i < 34; i++) { const b = beds[4 + i % 3]; I = i % 2 ? near : far; root(BLOOM, (b[0] + r(-8, 8) + TILE) % TILE, (b[1] + r(-8, 8) + TILE) % TILE); const l = r(1.4, 2.7), a = r(0, 6.28), X = Math.cos(a) * l * 0.2, Z = Math.sin(a) * l * 0.2, s = r(0.32, 0.5), c = green(0.75); own = 0; I.push(v(-0.06, 0, 0, [0, 1, 0], c), v(0.06, 0, 0, [0, 1, 0], c), v(X, l, Z, [0, 1, 0], c, 0.9)); own = 1; const n = 6, M = v(X, l + 0.02, Z, [0, 1, 0], [0.62, 0.42, 0.08], 0.2), E = []; for (let j = 0; j < n; j++) { const q = a + j / n * 6.283; E.push(v(X + Math.cos(q) * s, l + 0.1 + 0.1 * Math.cos(q - a), Z + Math.sin(q) * s, [Math.cos(q) * 0.4, 1, Math.sin(q) * 0.4], [0.9, 0.9, 0.9], 1)); } for (let j = 0; j < n; j++) I.push(M, E[(j + 1) % n], E[j]); }
  // clover and other low herbs: round leaves close to the ground
  for (let i = 0; i < 34; i++) { const b = beds[2 + i % 4]; I = near; root(HERB, (b[0] + r(-10, 10) + TILE) % TILE, (b[1] + r(-10, 10) + TILE) % TILE); own = 0; const n = 4, a0 = r(0, 6.28), l = r(0.7, 1.25); for (let j = 0; j < n; j++) { const a = a0 + j / n * 6.283 + r(-0.3, 0.3), ca = Math.cos(a), sa = Math.sin(a), w = l * 0.36, y = r(0.25, 0.6), c = green(0.86), e = green(1.06); I.push(v(0, 0.1, 0, [0, 1, 0], green(0.6), 0.1), v(ca * l * 0.62 - sa * w, y, sa * l * 0.62 + ca * w, [-ca * 0.2 - sa * 0.3, 1, 0], c, 0.7), v(ca * l * 0.62 + sa * w, y, sa * l * 0.62 - ca * w, [-ca * 0.2 + sa * 0.3, 1, 0], c, 0.7)); const k = P.length / 3; I.push(k - 2, v(ca * l, y * 0.8, sa * l, [ca * 0.4, 1, sa * 0.4], e, 1), k - 1); } }
  // a lump of earth or a stone: a low dome of five or six flat faces, each with its own light
  const lump = (x, z, s, tall, c, rough) => { const n = 5 + (R() < 0.4 ? 1 : 0), a0 = r(0, 6.28), E = [], T = [x + r(-0.25, 0.25) * s, s * tall * r(0.85, 1.15), z + r(-0.25, 0.25) * s]; for (let j = 0; j < n; j++) { const a = a0 + (j + r(-0.3, 0.3)) / n * 6.283, d = s * r(1 - rough, 1 + rough * 0.5); E.push([x + Math.cos(a) * d, -0.15, z + Math.sin(a) * d]); } const M = E.map(e => [x + (e[0] - x) * 0.72 + r(-0.08, 0.08) * s, T[1] * r(0.55, 0.85), z + (e[2] - z) * 0.72 + r(-0.08, 0.08) * s]);
    const face = (a, b, d, k) => { const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]], n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; if (n[1] < 0) n.forEach((q, i) => { n[i] = -q; }); const cc = c.map(q => q * k); I.push(v(...a, n, cc, 0), v(...b, n, cc, a === T ? 1 : 0.5), v(...d, n, cc, 0.5)); };
    if (s < 0.85) { T[1] *= 0.66; for (let j = 0; j < n; j++) face(T, E[(j + 1) % n], E[j], r(0.76, 1.14)); return; } // (a small one: a heap of five faces)
    for (let j = 0; j < n; j++) { const e = (j + 1) % n, k = r(0.84, 1.14); face(T, M[e], M[j], k); face(M[j], M[e], E[j], k * 0.86); face(E[j], M[e], E[e], k * 0.8); } };
  for (let i = 0; i < 120; i++) { I = i % 6 ? near : far; root(CLOD); own = -1; const b = r(0.34, 0.72); lump(0, 0, r(0.4, 0.84) + (R() < 0.16 ? r(0.3, 0.8) : 0), r(0.5, 0.9), [b, b * 0.97, b * 0.94], 0.34); }
  for (let i = 0; i < 16; i++) { I = i % 4 ? near : far; root(STONE); own = 1; const b = r(0.1, 0.22); lump(0, 0, r(0.3, 0.6) + (R() < 0.25 ? r(0.2, 0.7) : 0), r(0.5, 0.9), [b * 1.04, b, b * 0.92], 0.26); }
  // a thistle: spiny leaves up a stem, two or three purple heads
  for (let i = 0; i < 4; i++) { I = far; root(THISTLE); own = 0; const l = r(3.6, 5.2); for (let j = 0; j < 9; j++) { const q = j / 9, a = j * 2.4 + r(-0.3, 0.3), y = l * q * 0.86, e = (1 - q * 0.55) * r(1.2, 1.7), ca = Math.cos(a), sa = Math.sin(a), w = 0.26, c = green(0.7), t = green(1); I.push(v(-sa * w, y, ca * w, [-ca, 1, -sa], c, 0.2 + q * 0.5), v(sa * w, y, -ca * w, [-ca, 1, -sa], c, 0.2 + q * 0.5), v(ca * e, y + e * 0.42, sa * e, [ca * 0.3, 1, sa * 0.3], t, 0.4 + q * 0.6)); } I.push(v(-0.1, 0, 0, [0, 0.6, 1], green(0.6)), v(0.1, 0, 0, [0, 0.6, 1], green(0.6)), v(0, l, 0, [0, 0.6, 1], green(0.9), 0.9)); own = 1; for (let j = 0; j < 3; j++) { const a = j * 2.1 + r(0, 1), d = j ? 0.75 : 0, x = Math.cos(a) * d, z = Math.sin(a) * d, y = l - j * 0.55, s = r(0.3, 0.42), B = v(x, y - 0.1, z, [0, 0.2, 1], [0.12, 0.17, 0.06], 0.9), E = [0, 1, 2, 3].map(k => v(x + Math.cos(k * 1.571) * s, y + 0.62, z + Math.sin(k * 1.571) * s, [Math.cos(k * 1.571), 0.7, Math.sin(k * 1.571)], [0.42, 0.13, 0.4], 1)); for (let k = 0; k < 4; k++) I.push(B, E[k], E[(k + 1) % 4]); I.push(E[0], E[2], E[1], E[0], E[3], E[2]); } }
  // broken shafts and splinters
  for (let i = 0; i < 5; i++) { I = far; root(SHAFT); own = 1; const l = r(1.6, 3.6), a = r(0, 6.28), up = r(0.02, 0.3), w = r(0.1, 0.17), ca = Math.cos(a), sa = Math.sin(a), b = r(0.16, 0.3), c = [b, b * 0.76, b * 0.5], X = ca * l, Y = 0.12 + l * up, Z = sa * l; const S = [[-sa * w, 0, ca * w], [0, w * 1.6, 0], [sa * w, 0, -ca * w]]; for (let k = 0; k < 2; k++) { const A = S[k], B = S[k + 1], n = [A[0] + B[0], 0.5 + A[1] + B[1], A[2] + B[2]], q = c.map(t => t * (k ? 0.8 : 1.1)); I.push(v(A[0], A[1], A[2], n, q), v(B[0], B[1], B[2], n, q), v(X + A[0], Y + A[1], Z + A[2], n, q, 0), v(B[0], B[1], B[2], n, q), v(X + B[0] + ca * 0.3, Y + B[1], Z + B[2] + sa * 0.3, n, q, 0), v(X + A[0], Y + A[1], Z + A[2], n, q, 0)); } }
  // grass trodden into the ground: blades that lie along it, straw-coloured, round where a foot came down
  for (let i = 0; i < 84; i++) { some(0.3); root(FLAT); own = 0; const a0 = r(0, 6.28); for (let j = 0; j < 4; j++) { const a = a0 + r(-0.7, 0.7), l = r(1.2, 2.6), ca = Math.cos(a), sa = Math.sin(a), w = r(0.12, 0.2), x = r(-0.7, 0.7), z = r(-0.7, 0.7), c = R() < 0.6 ? straw(0.8) : green(0.8), e = R() < 0.6 ? straw(1.1) : green(1); I.push(v(x - sa * w, 0.1, z + ca * w, [-sa * 0.5, 1, ca * 0.5], c, 0.4), v(x + sa * w, 0.1, z - ca * w, [sa * 0.5, 1, -ca * 0.5], c, 0.4), v(x + ca * l, r(0.1, 0.5), z + sa * l, [0, 1, 0], e, 0.8)); } }
  const nor = new THREE.BufferAttribute(new Int8Array(N), 4, true), g = { position: new THREE.Float32BufferAttribute(P, 3), normal: nor, swN: nor, swR: new THREE.Float32BufferAttribute(Q, 4), swC: new THREE.BufferAttribute(new Uint8Array(C), 4, true) };
  return { g, index: new THREE.BufferAttribute(new Uint16Array([...far, ...near]), 1), far: far.length, all: far.length + near.length };
}

// o: { grp, S, MARGIN, GD, noise: the ground's own noise, wear: the wear map, tone(base, p): the ground's colour with its swathes of dry and lush grass (turf.js) }
export function createSward(o) {
  const { S, MARGIN, GD } = o, at = uniform(new THREE.Vector4()) /* the middle of what is laid, how far out, how much of it shows */, G = uniform(new THREE.Vector4(1, 1, 1, 1)), B = uniform(new THREE.Vector4(1, 1, 1, 1)), dummy = (f, t) => { const x = new THREE.DataTexture(t === THREE.FloatType ? new Float32Array(4) : new Uint8Array(16), 2, 2, f, t); x.needsUpdate = true; return x; };
  const high = dummy(THREE.RedFormat, THREE.FloatType), land = dummy(THREE.RGBAFormat, THREE.UnsignedByteType), soil = dummy(THREE.RGBAFormat, THREE.UnsignedByteType); for (const t of [land, soil]) t.magFilter = t.minFilter = THREE.LinearFilter; // (land: the ground's colour, its root; alpha: how well anything grows there. soil: the bare earth's; alpha: how deep the snow lies)
  let nx = 2, ny = 2, meshes = null, key = '', HG = null; const T = [new Float32Array(CAP * 4), new Float32Array(CAP * 4)], buf = T.map(a => { const b = new THREE.InstancedBufferAttribute(a, 4); b.setUsage(THREE.DynamicDrawUsage); return b; });

  const meadow = createMeadow(o, at);

  function material(paint) {
    const m = new LitMaterial({ roughness: 0.9, metalness: 0, side: THREE.DoubleSide }); m.name = 'Sward';
    const vC = varyingProperty('vec3', 'vSwC'), vN = varyingProperty('vec3', 'vSwN'), vL = varyingProperty('float', 'vSwL');
    m.positionNode = Fn(() => {
      const A = attribute('swT', 'vec4'), Q = attribute('swR', 'vec4'), C = attribute('swC', 'vec4'), swN = attribute('swN', 'vec4'), own = swN.w, q = positionGeometry, turn = p => vec2(p.x.mul(A.z).sub(p.y.mul(A.w)), p.x.mul(A.w).add(p.y.mul(A.z)));
      const w = A.xy.add(turn(Q.xy.sub(TILE / 2))).toVar(), kind = Q.z, is = k => kind.sub(k).abs().lessThan(0.5), seed = fract(Q.w.add(sin(A.x.mul(0.37).add(A.y.mul(0.73))).mul(3.7))).toVar(); // (w: where its root stands, in the world)
      const f = clamp(w.add(B.xy).div(GD), vec2(0), G.xy.sub(1.001)).toVar(), c = floor(f).toVar(), t = f.sub(c).toVar(), H = (a, b) => texture(high).load(ivec2(c.add(vec2(a, b)))).r;
      const h00 = H(0, 0).toVar(), h10 = H(1, 0).toVar(), h01 = H(0, 1).toVar(), h11 = H(1, 1).toVar(), y = mix(mix(h00, h10, t.x), mix(h01, h11, t.x), t.y), gn = normalize(vec3(mix(h00.sub(h10), h01.sub(h11), t.y).div(GD), 1, mix(h00.sub(h01), h10.sub(h11), t.x).div(GD)));
      const uv = f.add(0.5).div(G.xy).toVar(), L = texture(land, uv).level(0).toVar(), D = texture(soil, uv).level(0).toVar(), over = w.add(B.xy).div(B.zw).toVar();
      const n1 = texture(o.noise, w.mul(1 / 118).add(0.41)).level(0).toVar(), n2 = texture(o.noise, w.mul(1 / 233).add(vec2(0.17, 0.63))).level(0).toVar(), painted = texture(paint, vec2(over.x, over.y.oneMinus())).level(0).a;
      // how worn the ground is, as the ground's own shader has it (turf.js: k)
      const w0 = texture(o.wear, over).level(0).r.toVar(), k = clamp(w0.sub(0.06).mul(1.55).add(n1.r.sub(0.5).mul(0.9)).add(n1.g.sub(0.5).mul(0.2)).mul(smoothstep(0.03, 0.2, w0)), 0, 1).add(seed.sub(0.5).mul(0.14)).toVar();
      const inside = smoothstep(0, 24, min(min(over.x, over.x.oneMinus()).mul(B.z), min(over.y, over.y.oneMinus()).mul(B.w))), grow = L.a.mul(smoothstep(0.92, 0.66, painted)).mul(inside).toVar(), base = L.rgb.mul(L.rgb).toVar(), mud = D.rgb.mul(D.rgb).toVar(), snow = D.a.toVar();
      const stands = grow.mul(smoothstep(0.44, 0.24, k)).toVar(), lies = smoothstep(0.02, 0.24, k).toVar(), clump = n2.r.sub(0.5).mul(1.5).add(n1.r.sub(0.5).mul(0.9)).add(n1.g.sub(0.5).mul(0.5)).toVar(), lush = smoothstep(0, 0.05, base.g.sub(max(base.r, base.b).mul(0.98))).mul(snow.mul(9).oneMinus().max(0)).toVar(), bed = n2.g.sub(0.5).add(n1.r.sub(0.5).mul(0.5)).toVar();
      const s = select(is(TURF), stands.mul(smoothstep(0.2, 0.04, snow)).mul(n1.g.mul(0.7).add(0.65)),
        select(is(LONG), stands.mul(smoothstep(-0.13, 0.15, clump.sub(seed.sub(0.5).mul(0.34)))).mul(seed.mul(0.4).add(0.8)).mul(mix(1, 0.8, lush)).mul(smoothstep(0.75, 0.2, snow)),
        select(is(SEED), stands.mul(smoothstep(0, 0.16, clump.sub(seed.sub(0.5).mul(0.3)))).mul(seed.mul(0.4).add(0.75)).mul(smoothstep(0.5, 0.1, snow)),
        select(is(BLOOM), stands.mul(lush).mul(smoothstep(0.02, 0.12, bed.sub(seed.sub(0.5).mul(0.2)))).mul(seed.mul(0.4).add(0.8)),
        select(is(HERB), stands.mul(lush).mul(smoothstep(-0.02, -0.14, bed.add(seed.sub(0.5).mul(0.2)))).mul(seed.mul(0.6).add(0.9)),
        select(is(CLOD), smoothstep(0.2, 0.46, k.sub(seed.mul(0.22)).add(0.04)).mul(inside).mul(seed.mul(0.5).add(0.8)),
        select(is(STONE), max(smoothstep(0.26, 0.5, k), smoothstep(0.24, 0.12, seed)).mul(inside).mul(L.a.mul(0.5).add(0.5)).mul(smoothstep(0.6, 0.3, snow)),
        select(is(THISTLE), stands.mul(smoothstep(0.55, 0.62, fract(seed.mul(7.3)))).mul(smoothstep(-0.02, 0.1, clump)).mul(seed.mul(0.4).add(0.75)).mul(smoothstep(0.3, 0.1, snow)),
        select(is(SHAFT), smoothstep(0.5, 0.6, k).mul(smoothstep(0.35, 0.45, fract(seed.mul(5.1)))).mul(inside), smoothstep(0.1, 0.2, k).mul(smoothstep(0.68, 0.46, k)).mul(grow).mul(smoothstep(0.5, 0.2, snow)))))))))))
        .mul(smoothstep(at.z, at.z.mul(0.7), length(w.sub(at.xy)))).mul(at.w).toVar();
      const plant = kind.lessThan(4.5).or(is(THISTLE)), up = select(plant, C.a, float(0)).toVar(), p = vec3(q).toVar(), xz = turn(p.xz).toVar();
      // trodden: it lies over, each blade its own way; and the wind bends what stands
      const way = seed.mul(37), tall = p.y.toVar(), sag = select(plant, lies, float(0)).toVar(), wind = windAt(vec3(w.x, 0, w.y)).toVar(), sway = up.mul(up).mul(tall).mul(sag.oneMinus()).toVar(); p.y.mulAssign(sag.mul(-0.74).add(1));
      xz.addAssign(vec2(cos(way), sin(way)).mul(sag.mul(tall).mul(0.85))); xz.addAssign(AIR.dir.mul(sway).mul(wind.mul(0.34).add(sin(time.mul(2.3).add(w.x.mul(0.13)).add(w.y.mul(0.19)).add(seed.mul(4))).mul(wind.mul(0.11).add(0.03)))));
      // its colour: the ground's where it stands, dark at the root, pale at the tip; or a clod's, or its own
      const tone = o.tone(base, w).toVar(), dead = mix(vec3(0.3, 0.25, 0.13), vec3(0.27, 0.25, 0.2), snow), withered = mix(tone, dead, max(smoothstep(0.02, 0.12, snow).mul(0.8), sag.mul(0.5))), petal = select(n2.b.greaterThan(0.53), vec3(0.72, 0.52, 0.06), select(n2.b.lessThan(0.47), vec3(0.42, 0.27, 0.62), vec3(0.8, 0.79, 0.72)));
      const mine = select(is(BLOOM).and(C.a.greaterThan(0.95)), petal, C.rgb), shadeOf = select(plant.or(is(FLAT)), mix(float(0.5), float(1.12), sqrt(C.a)), mix(float(0.66), float(1.08), C.a)), damp = smoothstep(0.55, 0.9, k).mul(-0.3).add(1);
      vC.assign(select(own.greaterThan(0.5), mine, select(own.lessThan(-0.5), mud.mul(C.rgb).mul(2).mul(damp), withered.mul(C.rgb).mul(2))).mul(shadeOf));
      const n = swN.xyz.toVar(), nt = turn(n.xz).toVar(); vN.assign(normalize(select(plant, vec3(nt.x, n.y, nt.y).mul(0.55).add(gn), vec3(nt.x, n.y, nt.y).add(gn.mul(0.2))))); vL.assign(select(plant.or(is(FLAT)), float(0.62), float(0)));
      return vec3(w.x.add(xz.x.mul(s)), y.add(p.y.mul(s)).sub(0.06), w.y.add(xz.y.mul(s)));
    })();
    m.colorNode = vC; m.normalNode = transformNormalToView(vN).normalize(); m.leaf = vL; m.drinks = float(0.4);
    return m;
  }

  return {
    // map: the sim's; hG: the ground's heights, gcol, gmud: its colours (world.js: the ground mesh), grows(x, y): 0 .. 1 how well anything grows there; paint: what is painted on it; wet: the water's height at each point, NaN where it is dry; far, wooded(x, y): the land round the lane (meadow.js)
    build(h, gnx, gny, gcol, gmud, grows, paint, wet, far, wooded) {
      nx = gnx + 1; ny = gny + 1; HG = h; G.value.set(nx, ny, 0, 0); B.value.set(S.W / 2, S.MID + MARGIN, S.W, S.H + 2 * MARGIN); key = '';
      const n = nx * ny, a = new Uint8Array(n * 4), b = new Uint8Array(n * 4), root = v => Math.max(0, Math.min(255, Math.sqrt(Math.max(0, v)) * 255));
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = (j * nx + i) * 4; for (let q = 0; q < 3; q++) { a[k + q] = root(gcol[k + q]); b[k + q] = root(gmud[k + q]); } a[k + 3] = grows(i * GD, j * GD - MARGIN) * 255; b[k + 3] = Math.max(0, Math.min(1, gcol[k + 3])) * 255; }
      for (const [t, d] of [[high, h], [land, a], [soil, b]]) { t.dispose(); t.image = { data: d, width: nx, height: ny }; t.needsUpdate = true; }
      meadow.build({ nx, ny, h, grown: Float32Array.from({ length: n }, (_, i) => a[i * 4 + 3] / 255), gcol, gmud, wet }, far, wooded, paint);
      if (meshes) return; const P = patch(20261226), m = material(paint);
      meshes = [P.all, P.far].map((count, i) => { const g = new THREE.InstancedBufferGeometry(); for (const k in P.g) g.setAttribute(k, P.g[k]); g.setIndex(P.index); g.setDrawRange(0, count); g.setAttribute('swT', buf[i]); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); const q = new THREE.Mesh(g, m); q.name = 'sward' + i; q.frustumCulled = false; q.visible = false; q.receiveShadow = true; o.grp.add(q); return q; });
    },
    dug() { if (HG) { high.needsUpdate = true; meadow.dug(HG); } }, high, // (a shell hole; craters.js reads the heights too)
    // each frame: the patches the camera sees round the spot it looks at, if it is near enough
    // dense: how much of the wide view's grass is drawn (meadow.js)
    frame(on, dense) {
      if (!meshes) return; const e = V.eye.value, F = V.fwd.value, r = V.right.value, u = V.up.value, hw = r.length(), hh = u.length(), A = AIR.focus.value, away = Math.hypot(e.x - A.x, e.y, e.z - A.y), wide = 2 * away * hw, fade = Math.max(0, Math.min(1, (WIDE[1] - wide) / (WIDE[1] - WIDE[0])));
      if (!on || !(fade > 0.02) || !(away > 1)) { at.value.w = 0; meadow.frame(on ? dense : 0); if (key !== '-') { key = '-'; for (const m of meshes) { m.visible = false; m.geometry.instanceCount = 0; } } return; }
      const R = Math.max(REACH[1], Math.min(REACH[0], REACH[0] - (wide - 170) * 0.45)), l = Math.hypot(F.x, F.z) || 1, cx = A.x + F.x / l * R * 0.22, cz = A.y + F.z / l * R * 0.22, L = [[], []], sw = Math.sqrt(1 + hw * hw), sh = Math.sqrt(1 + hh * hh), half = TILE * 0.72 + 3; at.value.set(cx, cz, R, fade * fade * (3 - 2 * fade)); meadow.frame(dense);
      for (let j = Math.floor((cz - R) / TILE); j <= (cz + R) / TILE; j++) for (let i = Math.floor((cx - R) / TILE); i <= (cx + R) / TILE; i++) {
        const x = (i + 0.5) * TILE, z = (j + 0.5) * TILE, dx = Math.max(0, Math.abs(x - cx) - TILE / 2), dz = Math.max(0, Math.abs(z - cz) - TILE / 2); if (dx * dx + dz * dz > R * R * 0.96) continue;
        const px = x - e.x, py = -e.y, pz = z - e.z, d = px * F.x + py * F.y + pz * F.z; if (d < -half || Math.abs(px * r.x + py * r.y + pz * r.z) / hw > d * hw + half * sw || Math.abs(px * u.x + py * u.y + pz * u.z) / hh > d * hh + (half + 14) * sh) continue;
        L[d < away * (1.08 - Math.max(0, wide - 130) * 0.009) ? 0 : 1].push([d, x, z, (Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 3 & 3]);
      }
      const now = L.map(q => q.map(t => t[1] + ',' + t[2]).sort().join(';')).join('|');
      if (now !== key) { key = now; L.forEach((q, n) => { q.sort((a, b) => a[0] - b[0]); const c = Math.min(CAP, q.length); for (let i = 0; i < c; i++) { const t = q[i][3], k = i * 4; T[n][k] = q[i][1]; T[n][k + 1] = q[i][2]; T[n][k + 2] = [1, 0, -1, 0][t]; T[n][k + 3] = [0, 1, 0, -1][t]; } buf[n].needsUpdate = true; meshes[n].geometry.instanceCount = c; }); }
      for (const m of meshes) m.visible = m.geometry.instanceCount > 0;
    },
    get tris() { return meshes ? [...meshes.map(m => [m.geometry.drawRange.count / 3, m.geometry.instanceCount]), ...meadow.tris || []] : null; }
  };
}
