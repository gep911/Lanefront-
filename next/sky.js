// Empires Front 3D view: the sky over the battle (GEP 2026-12-26: "moving sun, soft shadows ... as realistic as possible"). It works
// out, on the processor and a little a frame, where the sun stands and what light comes from it and from the sky, and hands the
// numbers to everything that is lit (light.js), the fog (mist.js), the water (water.js) and the picture's finish (finish.js).
//   - the sun runs its true course for a spring day at 45 degrees north, seen by someone who looks south: up at the left, across the far
//     side at noon and never higher than 53 degrees, down at the right. So its shadows always fall toward the viewer and are never
//     shorter than what throws them, tops are lit, and it glitters on the water. Whoever plays the other side sees it from there the
//     same way. The battle's own clock drives it, so it stands still in a pause and both players of an online match have the same hour.
//   - the colours are worked out, not picked: sunlight reddened by the air it comes through, a sky lit by scattering (Rayleigh, Mie and
//     ozone, single scattering plus a share for the rest), so mornings are gold with long blue shadows and noon is white
//   - the night: a full moon opposite the sun, over the same far side. Cool light, a deep blue sky, soft shadows, and the fires and
//     muzzle flashes of the battle bright against it. It never gets too dark to play
//   - the weather: broken clouds whose shadows drift over the field, and every few minutes a storm front with its lightning (storm.js)
// Units: a white sheet lying in the noon sun is about 1.0 bright, whatever the hour: the eye gets used to a dimmer light (exposure).
import * as THREE from 'three/webgpu';
import { renderGroup, texture, uniform } from 'three/tsl';

const all = v => uniform(v).setGroup(renderGroup); // (one buffer for every material, written once a pass)
export const SUN = {
  dir: all(new THREE.Vector3(-0.62, 0.62, 0.48).normalize()), // toward the light: the sun, or for an instant a stroke of lightning
  col: all(new THREE.Vector3(0.8, 0.76, 0.68)),               // how bright it makes a white surface that faces it
  sh: Array.from({ length: 9 }, () => all(new THREE.Vector3())), // the light from everywhere else, by the way a surface faces (spherical harmonics)
  hue: all(new THREE.Vector3(1, 1, 1)), hueSky: all(new THREE.Vector3(1, 1, 1)), // the two lights' colours, each at brightness 1
  air: all(new THREE.Vector3(0.3, 0.33, 0.38)),               // what the air itself glows with, in the shade
  cloud: all(new THREE.Vector4(0, 0, 1 / 2600, 0.3)),         // the clouds' shadows: how far they have drifted (x, z), their scale, how much they cover
  dim: all(0.3),                                              // how much sunlight a cloud lets through
  storm: all(0),                                              // 0 fair .. 1 the storm is overhead
  flash: all(1),                                              // lightning: how much brighter everything is this instant
  rain: all(0), pour: all(0),                                 // how hard it rains, 0 .. 1; the rain's own clock (seconds of battle, slower in slow motion: rain.js)
  wet: all(0)                                                 // how wet everything is: 0 dry .. 1 soaked. A storm's rain wets it in a quarter of a minute, sun and wind dry it in a minute and a half
};

// ---------------------------------------------------------------- the air
const RE = 6360, RT = 6460, HR = 8, HM = 1.2, BR = [5.802e-3, 13.558e-3, 33.1e-3], HAZE = 2.4, BM = 3.996e-3 * HAZE, BMX = 4.44e-3 * HAZE, BO = [0.65e-3, 1.881e-3, 0.085e-3], G = 0.78;
const NH = 20, NM = 48, clamp = (v, a, b) => v < a ? a : v > b ? b : v, smooth = (a, b, v) => { v = clamp((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); }, mix = (a, b, t) => a + (b - a) * t;
const lum = c => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
const thick = (h, o) => { o[0] = Math.exp(-h / HR); o[1] = Math.exp(-h / HM); o[2] = Math.max(0, 1 - Math.abs(h - 25) / 15); return o; };
// how much light gets through from outside the air down to height h, coming in at an angle whose cosine to the vertical is m
let table = null;
function buildTable() {
  table = new Float32Array(NH * NM * 3); const d = [0, 0, 0];
  for (let i = 0; i < NH; i++) for (let j = 0; j < NM; j++) {
    const h = (i / (NH - 1)) ** 2 * 60, m = j / (NM - 1) * 1.2 - 0.2, r = RE + h, b = r * m, c = r * r - RT * RT, L = -b + Math.sqrt(Math.max(0, b * b - c)), k = (i * NM + j) * 3; let a0 = 0, a1 = 0, a2 = 0;
    const low = b * b - r * r + RE * RE; if (m < 0 && low > 0) { table[k] = table[k + 1] = table[k + 2] = 0; continue; } // (the earth is in the way)
    for (let s = 0; s < 24; s++) { const u = ((s + 0.5) / 24) ** 2 * L, w = (((s + 1) / 24) ** 2 - (s / 24) ** 2) * L; thick(Math.max(0, Math.sqrt(r * r + u * u + 2 * r * u * m) - RE), d); a0 += d[0] * w; a1 += d[1] * w; a2 += d[2] * w; }
    for (let q = 0; q < 3; q++) table[k + q] = Math.exp(-(BR[q] * a0 + BMX * a1 + BO[q] * a2));
  }
}
function through(h, m, o) {
  const y = clamp((m + 0.2) / 1.2, 0, 1) * (NM - 1), x = Math.sqrt(clamp(h / 60, 0, 1)) * (NH - 1), i = Math.min(NH - 2, x | 0), j = Math.min(NM - 2, y | 0), a = x - i, b = y - j, k = (i * NM + j) * 3, n = NM * 3;
  for (let q = 0; q < 3; q++) o[q] = (table[k + q] * (1 - b) + table[k + 3 + q] * b) * (1 - a) + (table[k + n + q] * (1 - b) + table[k + n + 3 + q] * b) * a;
  return o;
}
const T0 = [0, 0, 0], D0 = [0, 0, 0], STEPS = 12;
// the clear sky's brightness toward (x, y, z) with the sun at (sx, sy, sz), for a sun that would make a white surface pi bright
function skyAt(x, y, z, sx, sy, sz, out) {
  const r = RE + 0.2, m = Math.max(y, 0.015), b = r * m, L = -b + Math.sqrt(b * b - r * r + RT * RT), mu = x * sx + y * sy + z * sz;
  const pr = 3 / (16 * Math.PI) * (1 + mu * mu), pm = 3 / (8 * Math.PI) * (1 - G * G) * (1 + mu * mu) / ((2 + G * G) * Math.pow(1 + G * G - 2 * G * mu, 1.5)), iso = 0.115; // (iso: the light that has been scattered more than once, from all round)
  let a0 = 0, a1 = 0, a2 = 0, o0 = 0, o1 = 0, o2 = 0;
  for (let s = 0; s < STEPS; s++) {
    const u0 = (s / STEPS) ** 2.2 * L, u1 = ((s + 1) / STEPS) ** 2.2 * L, u = (u0 + u1) / 2, w = u1 - u0, ry = Math.sqrt(r * r + u * u + 2 * r * u * m), h = ry - RE; thick(h, D0);
    through(h, (r * sy + u * mu) / ry, T0); const q0 = a0 + D0[0] * w / 2, q1 = a1 + D0[1] * w / 2, q2 = a2 + D0[2] * w / 2;
    const R = D0[0] * w, M = D0[1] * w * BM * (pm + iso * 0.5);
    o0 += T0[0] * Math.exp(-(BR[0] * q0 + BMX * q1 + BO[0] * q2)) * (R * BR[0] * (pr + iso) + M);
    o1 += T0[1] * Math.exp(-(BR[1] * q0 + BMX * q1 + BO[1] * q2)) * (R * BR[1] * (pr + iso) + M);
    o2 += T0[2] * Math.exp(-(BR[2] * q0 + BMX * q1 + BO[2] * q2)) * (R * BR[2] * (pr + iso) + M);
    a0 += D0[0] * w; a1 += D0[1] * w; a2 += D0[2] * w;
  }
  out[0] = o0 * Math.PI; out[1] = o1 * Math.PI; out[2] = o2 * Math.PI; return out;
}

// ---------------------------------------------------------------- the clouds: one tiling picture, their shadows on the field and
// their likeness in the water (R how much cloud, G its lumps)
// noise that closes on itself every whole step of u and v, c cells across. slopes: Perlin's, -0.7 .. 0.7; it has no edges along its
// lattice, which plain blends of random values have (the fog's banks ended in straight lines). lumps: 0 .. 1, round ones, how near
// the closest of the cells' points is: a cumulus' cauliflower
const wrap = (v, c) => ((v % c) + c) % c, ease = a => a * a * a * (a * (a * 6 - 15) + 10);
export const slopes = (R, c) => {
  const g = Array.from({ length: c * c }, () => { const a = R() * 6.28319; return [Math.cos(a), Math.sin(a)]; }), at = (i, j, x, y) => { const q = g[wrap(j, c) * c + wrap(i, c)]; return q[0] * x + q[1] * y; };
  return (u, v) => { const x = u * c, y = v * c, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, p = ease(a), q = ease(b); return (at(i, j, a, b) * (1 - p) + at(i + 1, j, a - 1, b) * p) * (1 - q) + (at(i, j + 1, a, b - 1) * (1 - p) + at(i + 1, j + 1, a - 1, b - 1) * p) * q; };
};
const lumps = (R, c) => {
  const g = Array.from({ length: c * c }, () => [R(), R()]);
  return (u, v) => { const x = u * c, y = v * c, i = Math.floor(x), j = Math.floor(y); let d = 1; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const q = g[wrap(j + b, c) * c + wrap(i + a, c)], ex = i + a + q[0] - x, ey = j + b + q[1] - y; d = Math.min(d, ex * ex + ey * ey); } return 1 - Math.sqrt(d); };
};
function cloudTexture() {
  const n = 256, d = new Uint8Array(n * n * 4); let s = 90210; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const [a, b, c, e] = [3, 6, 13, 27].map(k => slopes(R, k)), l1 = lumps(R, 9), l2 = lumps(R, 20), [w1, w2] = [4, 4].map(k => slopes(R, k)), [w3, w4] = [11, 11].map(k => slopes(R, k)), V = new Float32Array(n * n), F = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u0 = i / n, v0 = j / n, u = u0 + w1(u0, v0) * 0.085 + w3(u0, v0) * 0.02, v = v0 + w2(u0, v0) * 0.085 + w4(u0, v0) * 0.02, k = j * n + i, L = l1(u, v) * 0.65 + l2(u, v) * 0.35 - 0.5;
    V[k] = a(u, v) * 0.9 + b(u, v) * 0.62 + c(u, v) * 0.34 + e(u, v) * 0.2 + L * 0.62; F[k] = c(v, u) * 0.5 + e(u, v) * 0.35 + L * 0.9;
  }
  // (spread evenly: as many spots of each value, so "how much of the sky is covered" is exactly that share of it)
  const rank = A => { const o = Array.from(A.keys()).sort((p, q) => A[p] - A[q]), r = new Float32Array(A.length); o.forEach((p, i) => { r[p] = i / (A.length - 1); }); return r; }, rv = rank(V), rf = rank(F);
  for (let k = 0; k < n * n; k++) { d[k * 4] = rv[k] * 255; d[k * 4 + 1] = rf[k] * 255; d[k * 4 + 2] = 128; d[k * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}
let clouds = null; export const cloudTex = () => clouds || (clouds = cloudTexture());

// the sky's picture for the water and for what shines: the upper half seen from below, the middle straight up, the rim the horizon
// (uv = dir.xz / (1 + dir.y) / 2 + 0.5); linear light, the exposure in it
const SN = 32, skyData = new Uint16Array(SN * SN * 4);
export const skyTex = new THREE.DataTexture(skyData, SN, SN, THREE.RGBAFormat, THREE.HalfFloatType); skyTex.magFilter = skyTex.minFilter = THREE.LinearFilter; skyTex.wrapS = skyTex.wrapT = THREE.ClampToEdgeWrapping; skyTex.needsUpdate = true;
export const skyNode = texture(skyTex);

// ---------------------------------------------------------------- the day
const LAT = 45 * Math.PI / 180, DEC = 8 * Math.PI / 180, RISE = 5.46, SET = 18.54;
export const DAY = 10 * 60, NIGHT = 2 * 60, START = 7.4; // how long the sun is up and how long the night lasts (seconds of battle; 15 and 3 minutes until GEP's "increase the cycle speed by 50%"), the hour a battle starts
const LOW = 9 * Math.PI / 180; // (lower than this the light would come level through every tree: it is held here while it fades)
const DUSK = -0.02, MOON = [0.74, 0.98, 1.3], NIGHTSKY = [0.016, 0.03, 0.064]; // the height at which the moon takes over from the sun; the colour of its light and of the sky at night
export function sunAt(hour, turn, out = new THREE.Vector3(), dec = DEC) { // toward the sun; turn: 1 for whoever looks from the other side
  const H = (hour - 12) * Math.PI / 12, e = -Math.cos(dec) * Math.sin(H), n = Math.cos(LAT) * Math.sin(dec) - Math.sin(LAT) * Math.cos(dec) * Math.cos(H), u = Math.sin(LAT) * Math.sin(dec) + Math.cos(LAT) * Math.cos(dec) * Math.cos(H), k = turn ? -1 : 1;
  return out.set(-e * k, u, n * k);
}
export const moonAt = (hour, turn, out) => sunAt(hour + 12, turn, out, -DEC); // (full: it rises as the sun sets)
// the battle's clock -> the hour of the day; the night runs from sunset to the next sunrise
export function hourAt(t) {
  const c = DAY + NIGHT, up = SET - RISE; let s = (t + (START - RISE) / up * DAY) % c; if (s < 0) s += c;
  return s < DAY ? RISE + s / DAY * up : (SET + (s - DAY) / NIGHT * (24 - up)) % 24;
}
// how stormy it is at a time of the battle: a front every five minutes or so, each with its own strength
const wave = (n, k) => { const v = Math.sin(n * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
export function stormAt(t, seed = 1) {
  const every = 300, n = Math.floor(t / every); let w = 0;
  for (const i of [n - 1, n, n + 1]) { const at = (i + 0.62 + 0.24 * wave(i, seed)) * every, long = 44 + 26 * wave(i, seed + 7), d = Math.abs(t - at); if (i >= 0) w = Math.max(w, (0.82 + 0.18 * wave(i, seed + 3)) * (1 - smooth(long * 0.5, long, d))); }
  return w;
}

// ---------------------------------------------------------------- the light, worked out again as the sun moves on
export function createSky() {
  if (!table) buildTable();
  const S = { hour: 9, storm: 0, night: 0, exposure: 1, dir: new THREE.Vector3(), up: 1, set: { hour: null, storm: null, wet: null }, rain: 0, wet: 0, base: new THREE.Vector3(), baseHue: new THREE.Vector3(1, 1, 1), gap: new THREE.Vector3(), gapHue: new THREE.Vector3(1, 1, 1), through: 1, rim: new THREE.Vector3(), white: 1 }; // (set: tests fix the hour or the weather)
  const row = new Float32Array(SN * SN * 3), rgb = [0, 0, 0], sun = new THREE.Vector3(), true_ = new THREE.Vector3(), moon = new THREE.Vector3(), c0 = [0, 0, 0]; let at = 0, first = true, key = null, told = 0, stormy = 0; // (stormy: the weather the light was last worked out for)
  const half = THREE.DataUtils.toHalfFloat, sh = Array.from({ length: 9 }, () => [0, 0, 0]);
  // The light is worked out for one place of the sun after the other, half a degree apart. What is shown glides from each to the next
  // in the time the sun took for the last step: at once, dusk and dawn went down in jerks of up to a twentieth of all the light there is.
  // Numbers: S.base, the sky's nine, the two hues, the air, the rim, then exposure, white, night, storm
  const NUM = 46, IN = NUM + SN * SN * 3, from = new Float32Array(IN), to = new Float32Array(IN), is = new Float32Array(IN); let u = 1, span = 1, since = 0, nth = 0; // u: how far from the one to the other
  function show() {
    for (let i = 0; i < NUM; i++) is[i] = mix(from[i], to[i], u);
    S.base.fromArray(is, 0); for (let b = 0; b < 9; b++) SUN.sh[b].value.fromArray(is, 3 + b * 3); SUN.hueSky.value.fromArray(is, 30); S.baseHue.fromArray(is, 33); SUN.air.value.fromArray(is, 36); S.rim.fromArray(is, 39);
    S.exposure = is[42]; S.white = is[43]; S.night = is[44]; SUN.storm.value = is[45];
    if (u < 1 && nth++ % 3) return; // (the sky's picture every third time: that is smooth enough for a mirror)
    for (let n = 0, i = NUM; n < SN * SN; n++) { for (let e = 0; e < 3; e++, i++) { is[i] = mix(from[i], to[i], u); skyData[n * 4 + e] = half(is[i]); } skyData[n * 4 + 3] = 15360; } skyTex.needsUpdate = true;
  }
  function glide(dt) { since += dt; if (u < 1 && dt > 0) { u = Math.min(1, u + dt / span); show(); } }
  // a few rows of the clear sky a call; true once it is all done
  function rows(n) {
    for (; n > 0 && at < SN; n--, at++) for (let i = 0; i < SN; i++) {
      const u = (i + 0.5) / SN * 2 - 1, v = (at + 0.5) / SN * 2 - 1, q = Math.min(1, u * u + v * v), y = (1 - q) / (1 + q), k = (at * SN + i) * 3, f = (1 + y), l = Math.hypot(u * f, y, v * f) || 1;
      skyAt(u * f / l, y / l, v * f / l, true_.x, true_.y, true_.z, rgb); row[k] = rgb[0]; row[k + 1] = rgb[1]; row[k + 2] = rgb[2];
    }
    return at >= SN;
  }
  // the whole light from the sun's place, the sky's picture and the weather
  function settle(now) { // now: shown at once
    from.set(is); u = now ? 1 : 0; span = clamp(since, 0.1, 2.5); since = 0;
    const w = S.storm, T = through(0.2, Math.max(0.02, true_.y), [0, 0, 0]), low = smooth(-0.02, 0.2, true_.y), dark = 1 - smooth(-0.13, 0.1, true_.y);
    // the sun through the air; behind storm clouds hardly any of it is left
    const K = 1.12, direct = low * mix(1, 0.05, smooth(0.25, 0.95, w)); for (let q = 0; q < 3; q++) c0[q] = mix(lum(T), T[q], 0.8) * K * direct;
    if (true_.y < DUSK) { const m = 0.12 * smooth(0.02, 0.22, moonAt(S.hour, 0, moon).y) * mix(1, 0.12, smooth(0.25, 0.95, w)); for (let q = 0; q < 3; q++) c0[q] = m * MOON[q]; } // (the sun is down: the moon)
    // the sky: clear and blue, or the storm's grey lid (brighter overhead). `day`: a stormy night keeps enough light to play by
    const day = Math.max(0.3, smooth(-0.1, 0.45, true_.y)), grey = [0.27 * day, 0.31 * day, 0.365 * day], cover = SUN.cloud.value.w; for (const c of sh) c[0] = c[1] = c[2] = 0; let sum = 0;
    for (let j = 0; j < SN; j++) for (let i = 0; i < SN; i++) {
      const u = (i + 0.5) / SN * 2 - 1, v = (j + 0.5) / SN * 2 - 1, q = u * u + v * v, k = (j * SN + i) * 3, y = Math.max(0, (1 - q) / (1 + q)), f = 1 + y, x = u * f, z = v * f, l = lum([row[k], row[k + 1], row[k + 2]]);
      const lid = (1 + 2 * y) / 3, white = l * 0.62 + 0.2 * day; // (white: what broken clouds make of the blue)
      for (let e = 0; e < 3; e++) { const clear = mix(mix(l, row[k + e], 0.82) * 1.5 * K, white, cover * 0.45) * (1 - dark) + mix(l * 1.5 * K, NIGHTSKY[e] * (1.5 - 0.7 * y), 0.85) * dark; rgb[e] = mix(clear, grey[e] * lid * 1.45, smooth(0.1, 0.9, w)); }
      const n = (j * SN + i) * 4; for (let e = 0; e < 3; e++) skyF[n + e] = rgb[e];
      if (q >= 1) continue; const dw = 4 / ((1 + q) * (1 + q)) * (2 / SN) * (2 / SN), Y = [0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x, 1.092548 * x * y, 1.092548 * y * z, 0.315392 * (3 * z * z - 1), 1.092548 * x * z, 0.546274 * (x * x - y * y)]; sum += dw;
      for (let b = 0; b < 9; b++) for (let e = 0; e < 3; e++) sh[b][e] += rgb[e] * Y[b] * dw;
    }
    // light thrown back up by the ground: grass and earth lit by sun and sky (the lower half of the sphere, evenly)
    const y0 = Math.max(0, S.dir.y), skyUp = e => (sh[0][e] * 0.886227 + sh[1][e] * 1.023328 + sh[6][e] * -0.247708 + sh[8][e] * -0.429043) / Math.PI; // (a white sheet lying flat, from the sky alone)
    const flat = [0, 1, 2].map(e => c0[e] * y0 + skyUp(e)), soil = [0.16, 0.17, 0.09];
    for (let e = 0; e < 3; e++) { const g = flat[e] * soil[e]; sh[0][e] += g * 0.282095 * 6.283185; sh[1][e] -= g * 0.488603 * Math.PI; }
    // the eye: most of the way to the same brightness at any hour, a little darker in a storm and late in the day
    const white = lum(flat), want = mix(0.92 * Math.pow(white / 1.0, 0.3), 0.46, dark) * mix(1, 0.8, w), X = want / white; let i = 0; const put = (a, b, c) => { to[i++] = a; to[i++] = b; to[i++] = c; };
    put(c0[0] * X, c0[1] * X, c0[2] * X);
    // (the usual constants fold the cosine lobe into the coefficients: light = sum of sh[i] x a polynomial of the normal; / pi)
    const F = [0.282095 * Math.PI, 0.488603 * 2.094395, 0.488603 * 2.094395, 0.488603 * 2.094395, 1.092548 * 0.785398, 1.092548 * 0.785398, 0.315392 * 0.785398, 1.092548 * 0.785398, 0.546274 * 0.785398];
    for (let b = 0; b < 9; b++) { const f = F[b] / Math.PI * X; put(sh[b][0] * f, sh[b][1] * f, sh[b][2] * f); }
    const sky = [0, 1, 2].map(e => skyUp(e) * X), ls = Math.max(1e-4, lum(sky)), l0 = Math.max(1e-4, lum(c0)); put(sky[0] / ls, sky[1] / ls, sky[2] / ls); put(c0[0] / l0, c0[1] / l0, c0[2] / l0);
    const A = 0.282095 * X; put(sh[0][0] * A, sh[0][1] * A, sh[0][2] * A); // (the average of all round)
    let edge = 0; const R = [0, 0, 0]; for (let j = 0; j < SN; j++) for (let i = 0; i < SN; i++) { const u = (i + 0.5) / SN * 2 - 1, v = (j + 0.5) / SN * 2 - 1, q = u * u + v * v, n = (j * SN + i) * 4; if (q > 0.72 && q < 1) { for (let e = 0; e < 3; e++) R[e] += skyF[n + e]; edge++; } } put(R[0] * X / edge, R[1] * X / edge, R[2] * X / edge); // (the sky's glow low down, all round)
    to[i++] = X; to[i++] = want; to[i++] = dark; to[i++] = stormy = w;
    for (let n = 0; n < SN * SN; n++) for (let e = 0; e < 3; e++) to[i++] = Math.min(60, skyF[n * 4 + e] * X);
    show();
  }
  // What falls through a gap in the clouds (they open over a fight: front.js). In fair weather that is the sun as it is. Behind a storm
  // hardly any sunlight is left: the low sun, or the moon, still finds the gap. A light at 9 degrees lights no ground at all (the whole
  // field lay flat and grey), so it stands higher than the true one early and late. `through`: how much of it the closed clouds let by,
  // so the land round the gap is as dark as it was. As the sun goes under, the moon comes up on the other side: for a moment nothing
  // falls through, or every shadow in a fight would jump across from one picture to the next
  function openUp(dark, gone) { // dark: 0 day .. 1 night; gone: how far the true sun is from where the moon takes over
    const hand = smooth(0, 0.07, gone), w = smooth(0.12, 0.7, S.storm), have = lum([S.base.x, S.base.y, S.base.z]) * smooth(0, 0.03, gone), much = Math.max(have, hand * 0.78 * w * (1 - 0.35 * dark), hand * 0.42 * dark), own = much > 1e-4 ? have / much : 0;
    const h = [0, 1, 2].map(e => mix(mix([1.16, 0.97, 0.72][e], MOON[e], dark), S.baseHue.getComponent(e), own)), l = lum(h); S.gapHue.set(h[0] / l, h[1] / l, h[2] / l); S.gap.copy(S.gapHue).multiplyScalar(much); S.through = own;
  }
  function lift(dark) {
    const low = Math.sin(mix(24, 33, Math.max(smooth(0.12, 0.7, S.storm), dark)) * Math.PI / 180), flat = Math.hypot(S.dir.x, S.dir.z) || 1; if (S.dir.y < low) { const c = Math.sqrt(1 - low * low) / flat; S.dir.set(S.dir.x * c, low, S.dir.z * c); }
  }
  const skyF = new Float32Array(SN * SN * 4);
  // t: the battle's clock (seconds), dt: how much of it this frame brings, turn: which side looks on, seed: the match's own weather
  const rainAt = w => smooth(0.45, 0.85, w), soak = (dt, r) => { S.wet = clamp(S.wet + (r > 0 ? dt * (0.02 + r * 0.075) * (S.wet < 0.25 + r ? 1 : 0) : -dt / 95), 0, 1); };
  S.step = (t, dt, turn, seed = 1) => {
    S.hour = S.set.hour != null ? S.set.hour : hourAt(t); S.storm = S.set.storm != null ? S.set.storm : stormAt(t, seed);
    if (first || Math.abs(t - told) > 20) { S.wet = 0; if (S.set.storm == null) for (let q = Math.max(0, t - 150); q < t; q += 3) soak(3, rainAt(stormAt(q, seed))); } told = t; // (a battle joined half way: as wet as its weather left it)
    const r = S.rain = rainAt(S.storm); soak(dt, r); if (S.set.wet != null) S.wet = S.set.wet; SUN.rain.value = r; SUN.wet.value = S.wet;
    sunAt(S.hour, turn, sun); S.dir.copy(sun);
    if (sun.y < DUSK) moonAt(S.hour, turn, S.dir); S.up = S.dir.y; // (neither gives any light as the one takes over from the other)
    if (S.dir.y < Math.sin(LOW)) { const h = Math.hypot(S.dir.x, S.dir.z) || 1, c = Math.cos(LOW); S.dir.set(S.dir.x / h * c, Math.sin(LOW), S.dir.z / h * c); }
    const dark = 1 - smooth(-0.04, 0.12, sun.y); lift(dark); SUN.dir.value.copy(S.dir);
    // the clouds: fair weather's drift with the wind; before a front they close up
    const C = SUN.cloud.value; C.x += dt * 15; C.y -= dt * 7.5; C.w = mix(0.27, 1, smooth(0.05, 0.75, S.storm));
    // the sky is worked out again whenever the sun has gone half a degree or the weather has changed: over a dozen frames, or at once
    const k = [Math.round(S.hour * 30), turn], off = key ? Math.abs(k[0] - key[0]) : 0, jump = first || Math.min(off, 720 - off) > 9 || k[1] !== key[1] || Math.abs(S.storm - stormy) > 0.15;
    glide(dt);
    if (jump || (at >= SN && k[0] !== key[0])) { at = 0; key = k; true_.copy(sun); if (jump) { rows(SN); settle(true); first = false; } }
    else if (at < SN) { if (rows(3)) settle(); }
    else if (Math.abs(S.storm - stormy) > 0.012) settle();
    openUp(dark, Math.abs(sun.y - DUSK)); SUN.dim.value = mix(0.42, 0.75, smooth(0.4, 1, S.storm)) * S.through;
  };
  return S;
}
