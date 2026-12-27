// Lanefront "next" renderer: cartoon effects drawn from the free effect packs (explosions, flames, smoke, muzzle flashes, hits,
// splashes; assets/next/fx.json, baked by tools/bake-fx.py). One instanced draw of cards, however many fly.
// The sheet holds no colours but two smooth fields for every frame: V, how hot (or, for smoke, how lit) each spot is, and D,
// how solid. The fragment looks V up in a ramp of flat colour bands (a row per kind of fire) and cuts the shape where D passes
// a threshold, so an edge is as sharp up close as from afar; raising the threshold eats a puff away in lumps instead of fading
// it, and adding heat to a smoke puff turns it into fire that cools through the bands back to smoke.
// Close up a frame of the sheet is a few hundred points for half the picture, and its flat patches looked like cut paper. So a body of
// gas (KIND: smoke, a blast's fire) takes from the sheet only its outline and roughly where it is hot; its surface is a picture of rolling
// gas worked out here (roll), sharp at any size, and its colours run the whole way from black soot over red and orange to a white heart
// (DEEP). Smoke is lit on it by sun, sky and the fires near it. A flame takes nothing from the sheet at all (flame_).
import * as THREE from 'three/webgpu';
import { abs, atan, attribute, vec2, vec3, vec4, float, floor, length, max, normalize, positionGeometry, cameraViewMatrix, cameraProjectionMatrix, texture, smoothstep, sin, cos, mix, clamp, dot, dFdx, dFdy, exp, min, mod, pow, screenUV, select, sign, sqrt, step, uniform, Fn, If, uv, varyingProperty } from 'three/tsl';
import { AIR, gustOf, mistCol, mistPlain } from './air.js';
import { behind } from './frame.js';
import { hearthAt } from './hearth.js';
import { dayAt, lampLight, lumOf, skyAt, sunAt } from './light.js';
import { SUN } from './sky.js';

const lin = s => { const c = new THREE.Color(s); return [c.r, c.g, c.b]; };
// ---------------------------------------------------------------- the ramps
// smoke: 0 its shadow side, 1 its lit side (the puff's own colour does the rest); fire: colours by where V passes them, a little
// brighter than white light so they still glow after tone mapping. A row per kind of fire
const SMOKE = [[0, 0], [0.12, 0.5], [0.245, 1]], FIRE_AT = 0.385;
const gleam = (a, b, c, d, e) => Object.assign([[FIRE_AT, a, 0.8], [0.45, b, 1], [0.57, c, 1.08], [0.72, d, 1.12], [0.9, e, 1.2]], { light: 1 }); // (light, not fire: it keeps its colour, and one sees through it toward its edge)
const fire = (a, b, c, d, e, top = 1.35, high = 1.35) => [[FIRE_AT, a, 0.62], [0.46, b, 1], [0.57, c, 1.3], [0.72, d, high], [0.9, e, top]];
const SOFT = 0.06; // how far one band runs into the next: still bands, a drawn fire, but no cut-out paper
export const RAMP = { fire: 0, powder: 1, plasma: 2, holy: 3, steel: 4, leaf: 5, moon: 6, sun: 7, crystal: 8, star: 9, forge: 10, molten: 11, blood: 12, serum: 13, blast: 14 };
const ROWS = [
  fire('#7c2008', '#de5010', '#ff8c1e', '#ffc23a', '#ffeaa0'), // fire
  fire('#ffa45e', '#f58f3c', '#ffa648', '#ffc668', '#ffd98c', 1.05, 1.1), // black powder: paler, sandier, no dark rim (it would draw lines on the white smoke)
  fire('#2b3fcc', '#2f6ef2', '#3fa4ff', '#68ccff', '#a0e4ff', 0.95, 1.2), // plasma (its heart ice-blue: any paler it would be a white hole)
  fire('#1f6a2c', '#4fae34', '#9ad848', '#dff28a', '#fcffe2'), // holy fire, acid
  Object.assign(fire('#6d5a44', '#c9a468', '#ffdc9a', '#fff1cf', '#ffffff'), { light: 1 }), // steel: sparks and clashes, near white
  gleam('#2f7a1e', '#5cb82e', '#98e04a', '#d6fa84', '#f4ffcc'), // leaf light (the elves' shots, shots-elf.js: this row and the next four)
  gleam('#3f5cc0', '#6f93f0', '#a2c0ff', '#cfe0ff', '#f6f9ff'), // moonlight
  gleam('#b8641a', '#f0982a', '#ffc24a', '#ffe28a', '#fff6d0'), // sunlight: paler and more golden than fire
  gleam('#0a6e78', '#0fb0a8', '#36e6cc', '#8ffbe6', '#e2fffa'), // crystal light
  gleam('#3c1ca6', '#7430ea', '#a64cff', '#d57af8', '#fbd2ff'), // starlight
  fire('#7a240a', '#e65210', '#ff9422', '#ffc850', '#ffde96', 1.08, 1.16), // a forge's fire, whiter in the middle than burning powder (the dwarves' shots, shots-dwf.js: this row and the next)
  fire('#6a1406', '#d63a0a', '#ff7a14', '#ffb83a', '#ffd67c', 1.06, 1.14), // molten metal: deep red at the edge, white hot inside
  fire('#6e0c06', '#d4200e', '#ff4a1c', '#ff8a3a', '#ffd296', 1.14, 1.2), // furnace red (the orcs' Age 5, shots-orc.js)
  fire('#17150a', '#5a3d0a', '#b4740f', '#e4ae28', '#f4dc7c', 1.05, 1.05), // burning serum (their Age 4): an amber fire in an olive rind, never white (yellow and green all through it was mould)
  fire('#6a1604', '#d2460a', '#ff7c14', '#ffa62a', '#ffca58', 1, 1.05) // an explosion's fire: so wide that its heart, any brighter, would bloom out to white
];
// A blast shows the whole way from black soot to a white heart (the rows above begin at bright orange, so all of it was orange and yellow, "two-tone
// popcorn"). Its rows lie under the others: what glows at each heat, by the light it gives (linear), from 0 (soot) to HEAT (white hot)
const HEAT = 1.3, DEEP_AT = [0, 0.16, 0.3, 0.44, 0.58, 0.74, 0.9, 1.06, HEAT];
// (its cool end is a dull orange, not red: pure red, however dark, came out of the film as flat red paint)
const DEEP = {
  [RAMP.blast]: [[0.022, 0.005, 0.0015], [0.13, 0.021, 0.004], [0.43, 0.082, 0.011], [0.92, 0.22, 0.02], [1.5, 0.46, 0.036], [2.4, 1.02, 0.12], [4.2, 2.3, 0.5], [6, 4.2, 1.7]],
  [RAMP.powder]: [[0.05, 0.016, 0.006], [0.22, 0.045, 0.01], [0.5, 0.1, 0.016], [0.96, 0.25, 0.034], [1.54, 0.53, 0.08], [2.35, 1.1, 0.24], [3.8, 2.3, 0.75], [5.2, 3.9, 1.85]],
  [RAMP.plasma]: [[0.002, 0.004, 0.03], [0.006, 0.02, 0.2], [0.02, 0.08, 0.62], [0.05, 0.25, 1.25], [0.14, 0.62, 2], [0.45, 1.4, 2.9], [1.5, 2.8, 4.2], [3.2, 4.6, 5.6]],
  [RAMP.serum]: [[0.011, 0.0065, 0.0022], [0.055, 0.021, 0.0045], [0.2, 0.066, 0.008], [0.52, 0.17, 0.013], [0.98, 0.4, 0.027], [1.7, 0.9, 0.075], [2.9, 1.95, 0.34], [4.2, 3.4, 1.2]] // (a scorched brown rind round an amber fire: green all through it was a ball of lime paint, mustard a ball of mould, and an olive rind a ball of amber glass by night)
};
DEEP[RAMP.fire] = DEEP[RAMP.blast];
DEEP[RAMP.forge] = [[0.024, 0.006, 0.0015], [0.14, 0.023, 0.004], [0.45, 0.088, 0.011], [0.97, 0.25, 0.022], [1.6, 0.54, 0.05], [2.5, 1.15, 0.17], [4.3, 2.6, 0.75], [6, 4.4, 2.1]];
DEEP[RAMP.molten] = [[0.026, 0.004, 0.001], [0.16, 0.017, 0.003], [0.52, 0.062, 0.007], [1.02, 0.17, 0.012], [1.6, 0.42, 0.025], [2.5, 0.95, 0.08], [4.2, 2.2, 0.42], [6, 4, 1.5]];
DEEP[RAMP.blood] = [[0.026, 0.002, 0.002], [0.17, 0.008, 0.005], [0.54, 0.028, 0.012], [1, 0.085, 0.022], [1.5, 0.24, 0.045], [2.3, 0.68, 0.13], [3.9, 1.75, 0.46], [5.8, 3.5, 1.4]];
const deepOf = (row, j) => DEEP[j] || (() => { const [a, b, c, d, e] = row.map(([, c]) => lin(c)), k = (x, v) => x.map(q => q * v), m = (x, y, t) => x.map((q, i) => q + (y[i] - q) * t); return [k(a, 0.05), k(a, 0.32), k(m(a, b, 0.6), 0.5), k(b, 0.95), k(c, 1.45), k(d, 2.3), k(e, 3.8), k(e, 5.4)]; })();
function rampTexture() {
  const W = 512, H = ROWS.length * 2, d = new Uint16Array(W * H * 4), h = THREE.DataUtils.toHalfFloat, ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  ROWS.forEach((row, j) => {
    const fc = row.map(([t, c, k]) => [t, lin(c).map(v => v * k)]);
    for (let i = 0; i < W; i++) {
      const v = (i + 0.5) / W; let tone = SMOKE[0][1]; for (let q = 1; q < 3; q++) tone += (SMOKE[q][1] - SMOKE[q - 1][1]) * ss(SMOKE[q][0] - 0.035, SMOKE[q][0] + 0.035, v);
      let c = fc[0][1].slice(); for (let q = 1; q < fc.length; q++) { const m = ss(fc[q][0] - SOFT, fc[q][0] + SOFT, v); c = c.map((x, n) => x + (fc[q][1][n] - x) * m); }
      const hot = ss(FIRE_AT - 0.008, FIRE_AT + 0.008, v), o = (j * W + i) * 4; // rgb: the fire's colour, or the smoke's tone; a: which (2: light)
      for (let n = 0; n < 3; n++) d[o + n] = h(hot > 0.5 ? c[n] : tone); d[o + 3] = h(hot > 0.5 ? (row.light ? 2 : 1) : 0);
    }
  });
  ROWS.forEach((row, j) => {
    const c = [[0, 0, 0], ...deepOf(row, j)];
    for (let i = 0; i < W; i++) { const v = (i + 0.5) / W * HEAT, o = ((j + ROWS.length) * W + i) * 4; let q = 1; while (q < DEEP_AT.length - 1 && v > DEEP_AT[q]) q++; const m = (v - DEEP_AT[q - 1]) / (DEEP_AT[q] - DEEP_AT[q - 1]); for (let n = 0; n < 3; n++) d[o + n] = h(c[q - 1][n] + (c[q][n] - c[q - 1][n]) * m); d[o + 3] = h(1); }
  });
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat, THREE.HalfFloatType); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

// ---------------------------------------------------------------- the sheet
// until fx.json is in (or if it never comes) every sheet is one round puff drawn here, so nothing waits and nothing breaks
function standIn() {
  const n = 64, d = new Uint8Array(n * n * 2);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i + 0.5) / n * 2 - 1, y = (j + 0.5) / n * 2 - 1, r = Math.hypot(x, y), a = Math.atan2(y, x), R = 0.8 + 0.09 * Math.sin(a * 5 + 1) + 0.05 * Math.sin(a * 9), q = Math.max(0, 1 - (r / R) ** 2);
    d[(j * n + i) * 2] = 255 * 0.35 * Math.min(1, Math.max(0, 0.55 - 0.35 * x - 0.5 * y)); d[(j * n + i) * 2 + 1] = 255 * Math.pow(q, 0.6);
  }
  const t = new THREE.DataTexture(d, n, n, THREE.RGFormat, THREE.UnsignedByteType); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
// What rolls: the surface of burning gas, tiling. No round domes (a heap of balls is popcorn) but folds that run into each other, bent about by a slow
// stream, small ones on the backs of the big ones. R: from a crease (0) to a crown (1), evenly spread; G, B: which way it leans; A: wide soft patches
function roll() {
  const n = 256, H = new Float32Array(n * n), A = new Float32Array(n * n); let sd = 11; const rand = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
  const noise = m => { const g = Array.from({ length: m * m }, () => { const a = rand() * 6.28318; return [Math.cos(a), Math.sin(a)]; }), f = t => t * t * t * (t * (t * 6 - 15) + 10); return (x, y) => {
    const X = (x - Math.floor(x)) * m, Y = (y - Math.floor(y)) * m, i = Math.min(m - 1, Math.floor(X)), j = Math.min(m - 1, Math.floor(Y)), u = X - i, v = Y - j, i1 = (i + 1) % m, j1 = (j + 1) % m, a = g[j * m + i], b = g[j * m + i1], c = g[j1 * m + i], d = g[j1 * m + i1], U = f(u), V = f(v);
    const p = a[0] * u + a[1] * v, q = b[0] * (u - 1) + b[1] * v, r = c[0] * u + c[1] * (v - 1), s = d[0] * (u - 1) + d[1] * (v - 1); return (p + (q - p) * U + (r + (s - r) * U - p - (q - p) * U) * V) * 1.6; }; };
  const w = [noise(4), noise(9), noise(4), noise(9)], fold = [[noise(5), 1], [noise(11), 0.55], [noise(23), 0.3], [noise(47), 0.15]], wide = [[noise(3), 0.5], [noise(7), 0.28], [noise(15), 0.16], [noise(31), 0.1]];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i + 0.5) / n, y = (j + 0.5) / n, wx = w[0](x, y) * 0.06 + w[1](x, y) * 0.022, wy = w[2](x, y) * 0.06 + w[3](x, y) * 0.022; let X = x + wx, Y = y + wy, h = 0, back = 1;
    fold.forEach(([f, a], q) => { const v = f(X, Y), b = Math.min(1, Math.sqrt(v * v + 9e-4) * 1.9); h += a * b * (q ? back : 1); back = 0.45 + 0.55 * Math.min(1, b * 1.6) * back; if (q < 2) { X += wx * 0.16; Y += wy * 0.16; } });
    H[j * n + i] = h; let a = 0; for (const [f, k] of wide) a += k * f(x + wy, y + wx); A[j * n + i] = a;
  }
  const even = (F, k) => { const at = Float32Array.from(F).sort(), top = at[at.length - 1], lut = new Float32Array(1025), lo = at[0]; for (let i = 0, q = 0; i <= 1024; i++) { const v = lo + (top - lo) * i / 1024; while (q < at.length - 1 && at[q] < v) q++; lut[i] = q / at.length; } for (let i = 0; i < F.length; i++) { const t = (F[i] - lo) / (top - lo) * 1024, a = Math.min(1023, Math.floor(t)), r = lut[a] + (lut[a + 1] - lut[a]) * (t - a); F[i] = r * k + (F[i] - lo) / (top - lo) * (1 - k); } };
  even(H, 0.55); even(A, 1);
  const d = new Uint8Array(n * n * 4), S = new Float32Array(n * n), of = (F, i, j) => F[((j + n) % n) * n + (i + n) % n], b8 = v => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) S[j * n + i] = (of(H, i, j) + of(H, i - 1, j) + of(H, i + 1, j) + of(H, i, j - 1) + of(H, i, j + 1)) / 5;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const o = (j * n + i) * 4; d[o] = b8(H[j * n + i]); d[o + 1] = b8(0.5 + of(S, i - 3, j) - of(S, i + 3, j)); d[o + 2] = b8(0.5 + of(S, i, j - 3) - of(S, i, j + 3)); d[o + 3] = b8(A[j * n + i]); } // (its lean is that of the broad folds: smoke with every wrinkle lit looks like wood)
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat, THREE.UnsignedByteType); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}
// The backs of a blast's lobes: round billows of three sizes that run into each other, small ones on the big ones; tiling. R: how high (0 a fold .. 1 a crown), G, B: which way it
// falls, A: wide soft patches (roll's own)
function billow(rolls) {
  const n = 256, W = rolls.image.data, H = new Float32Array(n * n), back = new Float32Array(n * n).fill(1), soft = (i, j) => W[((j % n) * n + i % n) * 4 + 3] / 255 - 0.5; let sd = 5; const rand = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
  for (const [m, a] of [[4, 1], [9, 0.52], [20, 0.26]]) {
    const cx = [], cy = [], s = []; for (let q = 0; q < m * m; q++) { cx.push(0.08 + 0.84 * rand()); cy.push(0.08 + 0.84 * rand()); s.push(9 / (0.78 + 0.44 * rand()) ** 2); }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const U = ((i + 0.5) / n + soft(i, j) * 0.05) * m, V = ((j + 0.5) / n + soft(i + 95, j + 182) * 0.05) * m, I = Math.floor(U), J = Math.floor(V), k = j * n + i; let all = 1e-9;
      for (let y = -1; y < 2; y++) for (let x = -1; x < 2; x++) { const q = ((J + y + m) % m) * m + (I + x + m) % m, dx = I + x + cx[q] - U, dy = J + y + cy[q] - V; all += Math.exp(-(dx * dx + dy * dy) * s[q]); }
      const b = Math.sqrt(Math.min(1, Math.max(0, 1 + Math.log(all) / 5.58))); H[k] += a * b * back[k]; back[k] = 0.35 + 0.65 * b;
    }
  }
  const order = Float32Array.from(H).sort(), lo = order[Math.floor(n * n * 0.01)], hi = order[Math.floor(n * n * 0.995)], d = new Uint8Array(n * n * 4), of = (F, i, j) => F[((j + n) % n) * n + (i + n) % n], b8 = v => Math.max(0, Math.min(255, Math.round(v * 255))); let S = H.map(v => Math.min(1, Math.max(0, (v - lo) / (hi - lo)))); H.set(S);
  for (let q = 0; q < 2; q++) { const Q = S; S = new Float32Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) S[j * n + i] = (of(Q, i, j) + of(Q, i - 1, j) + of(Q, i + 1, j) + of(Q, i, j - 1) + of(Q, i, j + 1)) / 5; }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = j * n + i, o = k * 4; d[o] = b8(H[k]); d[o + 1] = b8(0.5 + (of(S, i - 2, j) - of(S, i + 2, j)) * 1.6); d[o + 2] = b8(0.5 + (of(S, i, j - 2) - of(S, i, j + 2)) * 1.6); d[o + 3] = W[o + 3]; }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat, THREE.UnsignedByteType); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}
const bytes = s => { const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
async function grey(b64, w, h) { // a grey picture's bytes (createImageBitmap from a Blob: the claude.ai viewer refuses fetches of data: URLs)
  const im = await createImageBitmap(new Blob([bytes(b64)], { type: 'image/webp' }), { colorSpaceConversion: 'none' });
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0, w, h); if (im.close) im.close();
  return x.getImageData(0, 0, w, h).data;
}
let kept = null; // the sheet stays: a view that takes over from one whose graphics device was lost has it from its first frame
export async function loadSheet(url) {
  if (kept && kept.url === url) return kept;
  const doc = await (await fetch(url)).json(), [w, h] = doc.size, v = await grey(doc.v, w, h), d = await grey(doc.d, w, h), o = new Uint8Array(w * h * 2);
  for (let i = 0, n = w * h; i < n; i++) { o[i * 2] = v[i * 4]; o[i * 2 + 1] = d[i * 4]; }
  const t = new THREE.DataTexture(o, w, h, THREE.RGFormat, THREE.UnsignedByteType); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return (kept = { url, tex: t, w, h, sheets: doc.sheets });
}
// The films (assets/next/films.json, tools/bake-films.py): three explosions worked out by a real simulation of burning gas, a fan of earth thrown up by a
// shell and a column of smoke; every frame as three fields: R how hot, G how light its smoke, B how solid. Their colours and their light are the game's own
// (film_). half: a quarter of the memory, for the lowest graphics levels
const reels = {};
export function loadFilms(url, half = false) { const k = url + half; return reels[k] || (reels[k] = readFilms(url, half).catch(e => { delete reels[k]; throw e; })); }
async function readFilms(url, half) {
  const doc = await (await fetch(url)).json(), n = half ? 2 : 1, [w, h] = doc.size.map(v => v / n), a = await grey(doc.t, w, h), b = await grey(doc.s, w, h), c = await grey(doc.d, w, h), o = new Uint8Array(w * h * 4);
  for (let i = 0, m = w * h * 4; i < m; i += 4) { o[i] = a[i]; o[i + 1] = b[i]; o[i + 2] = c[i]; o[i + 3] = 255; }
  const t = new THREE.DataTexture(o, w, h, THREE.RGBAFormat, THREE.UnsignedByteType); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return { url, tex: t, w: doc.size[0], h: doc.size[1], sheets: doc.sheets }; // (w, h: the page as its sheets count it)
}
// ---------------------------------------------------------------- the cards
// what a card carries (one Float32Array, STRIDE numbers each)
const N = { x: 0, y: 1, z: 2, vx: 3, vy: 4, vz: 5, life: 6, age: 7, s0: 8, s1: 9, a: 10, cut0: 11, cut1: 12, hold: 13, h0: 14, h1: 15, r0: 16, g0: 17, b0: 18, r1: 19, g1: 20, b1: 21, rot: 22, spin: 23, drag: 24, grav: 25, wind: 26, gy: 27, asp: 28, ax: 29, ay: 30, pull: 31, ramp: 32, shade: 33, sheet: 34, f0: 35, fps: 36, dir: 37, ease: 38, fade: 39, lx: 40, ly: 41, lz: 42, kind: 43, ox: 44, oy: 45, oz: 46, lot: 47, keep: 48, thin: 49, crew: 50 };
const STRIDE = 51, OUT = 32, LOWER = new Int32Array(2048), UPPER = new Int32Array(2048);
// how far a sheet that plays once has come at a share t of its life: quick at first, 1 - (1 - t)^1.6, from a table
const ONCE = Float32Array.from({ length: 258 }, (_, i) => 1 - Math.pow(Math.max(0, 1 - i / 256), 1.6)), played = t => { const q = t * 256, b = q | 0; return ONCE[b] + (ONCE[b + 1] - ONCE[b]) * (q - b); };
// the lobes of a blast (ball_): where the middle of each lies, how wide it is, how far it stands out to the eye; the ball of all of them is about 1 across from its middle
const LOBES = [[0.03, -0.2, 0.47, 0.04], [-0.35, 0.08, 0.38, 0.12], [0.37, -0.02, 0.3, 0.17], [0.05, 0.36, 0.36, 0], [0.64, 0.34, 0.19, 0.05], [-0.66, -0.22, 0.16, 0.08]], CAP = [[0, 0.14, 0.46, 0], [-0.4, -0.02, 0.34, 0.12], [0.4, -0.03, 0.34, 0.13], [0.03, -0.18, 0.3, 0.24], [0.68, 0.06, 0.2, 0.05], [-0.69, 0.03, 0.21, 0.05]]; // (CAP: those of a mushroom's cap)
const SWAY = [[1, 0.3], [-0.7, 0.8], [0.2, -1], [-1, -0.4], [0.8, 0.8], [0.6, -0.8]]; // (how two noises lift and lower each lobe, each in its own way: so the folds between them wander. Two balls meet in a straight line: a great fire was put together out of cut paper)
export const RANKS = 64; // (how many fires can have a place of their own in the order of fires, fx.js)
// what a card is made of, by its sheet: 0 smoke and dust, 1 a blast's fire, 2 a flame, 3 a flash or a streak of light, 4 a drawing as it is, 5 a film of an explosion, 6 a column of
// smoke, a film that stands on its foot and leans with the wind, 7 earth thrown up (a film too, of grains), 8 a fire that burns on (films of flames, side by side)
const KIND = k => k === 'filmP' ? 6 : k === 'filmE' ? 7 : /^fire/.test(k) ? 8 : /^film/.test(k) ? 5 : /^(puff|smoke)$/.test(k) ? 0 : /^(boom|burst)/.test(k) ? 1 : /^flame/.test(k) ? 2 : /^(flash|hit|impact|trace)$/.test(k) ? 3 : 4;

// From where a battle is watched soldiers are drawn larger than life (view.js drawnScale), and so are the small things they do to each other:
// a muzzle flash, a tracer, a glint on armour. At their true size they were a pixel or two ("you do not see the blows", a blind comparison
// with Legion TD 2, 2026-12-26). What is big already, a blast, a column of smoke, hardly grows. LARGE.k: 0 close up .. about 1 from there
export const LARGE = { k: 0 }, large = s => 1 + LARGE.k / (1 + s * s / 484); // (a card of the size s is drawn so many times as large: Toon.step here and Batch.step in fx.js work it out in place)

// Smoke never hides the fight. A grid lies over the picture. Every card of smoke says how thick it lies on the cells it covers; where more hangs there than the picture
// bears (less in its middle, and less everywhere once a quarter of it is under dense smoke), all of it gets thinner on that spot, the old before the fresh, and goes sooner;
// and before anybody who fights it opens. The shader reads the grid as one small soft picture: smoke thins out by the place, not card by card
const VW = 32, VH = 18, BEARS = 1.15, DENSE = 1.1;
class Veil {
  constructor() {
    const n = VW * VH, F = () => new Float32Array(n); this.tau = F(); this.keep = F().fill(1); this.who = F(); this.far = F(); this.sum = F(); this.bits = new Uint16Array(n * 4); this.men = []; this.was = new Float32Array(6); this.dense = 0;
    for (let i = 0; i < n; i++) this.bits[i * 4] = THREE.DataUtils.toHalfFloat(1);
    const t = this.tex = new THREE.DataTexture(this.bits, VW, VH, THREE.RGBAFormat, THREE.HalfFloatType); t.name = 'Veil'; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  }
  // an oval of thickness t round (x, y), half as wide and high as (hx, hy) say; all in halves of the picture
  lay(x, y, hx, hy, t) {
    const cx = (x * 0.5 + 0.5) * VW - 0.5, cy = (0.5 - y * 0.5) * VH - 0.5, rx = Math.max(hx * 0.5 * VW, 0.6), ry = Math.max(hy * 0.5 * VH, 0.6), small = Math.min(1, hx * VW * hy * VH * 0.7);
    const i0 = Math.max(0, Math.ceil(cx - rx)), i1 = Math.min(VW - 1, Math.floor(cx + rx)), j0 = Math.max(0, Math.ceil(cy - ry)), j1 = Math.min(VH - 1, Math.floor(cy + ry));
    for (let j = j0; j <= j1; j++) { const v = (j - cy) / ry, V = 1 - v * v; for (let i = i0; i <= i1; i++) { const u = (i - cx) / rx, w = V - u * u; if (w > 0) this.tau[j * VW + i] += t * small * Math.min(1, w * 1.7); } }
  }
  // how much of its thickness smoke keeps round (x, y)
  at(x, y, hx, hy) { const q = (x, y) => { const i = Math.floor((x * 0.5 + 0.5) * VW), j = Math.floor((0.5 - y * 0.5) * VH); return i < 0 || j < 0 || i >= VW || j >= VH ? 1 : this.keep[j * VW + i]; }; return (q(x, y) * 2 + q(x - hx * 0.5, y) + q(x + hx * 0.5, y) + q(x, y - hy * 0.5) + q(x, y + hy * 0.5)) / 6; }
  end(dt, cam) {
    const e = cam.matrixWorldInverse.elements, P = cam.projectionMatrix.elements, w = cam.matrixWorld.elements, W = this.was, n = VW * VH, { tau, keep, who, far, sum, bits, men } = this, h = THREE.DataUtils.toHalfFloat;
    const jump = Math.hypot(w[12] - W[0], w[13] - W[1], w[14] - W[2]) > 60 || e[2] * W[3] + e[6] * W[4] + e[10] * W[5] < 0.995; W[0] = w[12]; W[1] = w[13]; W[2] = w[14]; W[3] = e[2]; W[4] = e[6]; W[5] = e[10];
    who.fill(0); far.fill(0); sum.fill(0);
    for (let k = 0; k < men.length; k += 4) {
      const x = men[k], y = men[k + 1], z = men[k + 2], d = -(e[2] * x + e[6] * y + e[10] * z + e[14]); if (d < 5) continue;
      const cx = ((e[0] * x + e[4] * y + e[8] * z + e[12]) * P[0] / d * 0.5 + 0.5) * VW - 0.5, cy = (0.5 - (e[1] * x + e[5] * y + e[9] * z + e[13]) * P[5] / d * 0.5) * VH - 0.5, r = Math.min(5, Math.max(1.35, men[k + 3] * P[0] / d * 0.5 * VW * 1.25 + 0.6)); if (cx < -r || cy < -r || cx > VW + r || cy > VH + r) continue;
      for (let j = Math.max(0, Math.ceil(cy - r)); j <= Math.min(VH - 1, cy + r); j++) for (let i = Math.max(0, Math.ceil(cx - r)); i <= Math.min(VW - 1, cx + r); i++) { const q = 1 - ((i - cx) ** 2 + (j - cy) ** 2) / (r * r); if (q <= 0) continue; const c = j * VW + i, v = Math.min(1, q * 1.5); who[c] += v - who[c] * v; far[c] += v * d; sum[c] += v; }
    }
    men.length = 0; let dense = 0; for (let i = 0; i < n; i++) if (tau[i] > DENSE) dense++;
    this.dense = dense /= n; const bears = BEARS * Math.min(2.3, Math.max(0.6, Math.pow(0.17 / Math.max(dense, 1e-3), 0.95))), rate = jump ? 1 : Math.min(1, dt * 5);
    for (let j = 0, i = 0; j < VH; j++) for (let k = 0; k < VW; k++, i++) {
      const u = (k + 0.5) / VW * 2 - 1, v = (j + 0.5) / VH * 2 - 1, most = bears * (1 - 0.4 * Math.exp(-(u * u + v * v) * 1.7)), to = Math.min(1, most / Math.max(tau[i], 1e-3)); keep[i] += (to - keep[i]) * rate;
      bits[i * 4] = h(keep[i]); bits[i * 4 + 1] = h(who[i]); bits[i * 4 + 2] = h(sum[i] ? far[i] / sum[i] * who[i] : 0); tau[i] = 0;
    }
    this.tex.needsUpdate = true;
  }
}
export class Toon {
  // o.flat: the cards lie on the ground instead of facing the camera
  constructor(scene, cap, o = {}) {
    this.cap = cap; this.n = 0; this.flat = !!o.flat; this.p = new Float32Array(cap * STRIDE); this.key = new Float64Array(cap); [this.who, this.half, this.order] = [0, 0, 0].map(() => new Uint16Array(cap)); // (of the cards to be drawn: how deep each lies, which card it is, half sorted, sorted)
    this.rank = new Float32Array(RANKS).fill(1); // (how much each fire leads the picture, 0 .. 1; the first is that of cards that belong to none)
    this.names = []; this.small = []; this.kinds = []; this.cells = []; this.art = { w: 64, h: 64 }; this.veil = this.flat ? null : new Veil();
    const quad = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', quad.attributes.position); g.setAttribute('uv', quad.attributes.uv); g.setIndex(quad.index);
    this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * OUT), OUT); this.buf.setUsage(THREE.StreamDrawUsage);
    ['tA', 'tB', 'tC', 'tD', 'tE', 'tF', 'tG', 'tH'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    // A: xyz, height · B: the lit colour of smoke, alpha · C: turn, width / height, heat added, threshold · D: this frame's
    // corner on the sheet, the next one's · E: a cell's size on the sheet, how far to the next frame, ramp row · F: where the
    // card hangs on its point (x, y), how far it is drawn in front of it, how dark smoke's shadow side is
    // G: what it is made of (KIND x 2) and a number of its own (0 .. 1), which side of its cloud it is on (a direction, or nothing) · H: how much the veil spares
    // it (0 .. 1), how fast its film runs (a fire's). A fire (kind 8) works out its frames itself: D: its film's corner, the way to the next cell · E.z: columns + frames / 100
    const A = attribute('tA', 'vec4'), B = attribute('tB', 'vec4'), C = attribute('tC', 'vec4'), D = attribute('tD', 'vec4'), E = attribute('tE', 'vec4'), G = attribute('tF', 'vec4'), Q = attribute('tG', 'vec4'), O = attribute('tH', 'vec4');
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }); m.forceSinglePass = true; m.fog = false; // (both sides: a mirrored card, asp < 0, shows its back)
    m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; // (how much light a spot gives and how much it hides are two numbers: hot gas shines and hides little at its rim. With one number for both every rim of a fire was a dark red line over the fire behind it, and a ball of three cards three sheets of burning paper)
    const vDist = varyingProperty('float', 'vTnDist'), vFog = varyingProperty('vec4', 'vTnFog'), vMist = vFog.a, vMistC = vFog.rgb, vBall = varyingProperty('vec4', 'vTnBall'), vTurn = varyingProperty('vec2', 'vTnTurn'), vLamp = varyingProperty('vec4', 'vTnLamp'), vLampD = varyingProperty('vec2', 'vTnLampD'), flat = this.flat, now = this.now = uniform(0);
    m.vertexNode = Fn(() => {
      vFog.assign(vec4(mistCol(A.xyz), mistPlain(A.xyz))); // (the mist between it and the eye, by its middle: its colour, how much of it: air.js)
      { // the light of blasts and fires on it, by its middle: how much, and from which side as the camera sees it
        const m = i => cameraViewMatrix.element(i), r = vec3(m(0).x, m(1).x, m(2).x), u = vec3(m(0).y, m(1).y, m(2).y), a = lampLight(A.xyz, r).toVar(), b = lampLight(A.xyz, r.negate()).toVar(), c = lampLight(A.xyz, u).toVar(), e = lampLight(A.xyz, u.negate()).toVar(), all = a.add(b).add(c).add(e).mul(0.25).toVar(), k = float(0.7).div(lumOf(all).max(1e-4));
        const camp = hearthAt(A.xyz).mul(AIR.lit).toVar(); vLamp.assign(vec4(all.add(camp), sunAt(A.xyz.add(vec3(0, flat ? 1 : A.w.mul(0.2), 0))))); vLampD.assign(vec2(lumOf(a.sub(b)), lumOf(c.sub(e))).mul(k).mul(lumOf(all).div(lumOf(all.add(camp)).max(1e-4))).sub(vec2(0, lumOf(camp).div(lumOf(all.add(camp)).max(1e-4)).mul(0.75)))); // (a camp fire's light comes from below)
      }
      const l = vec2(positionGeometry.x.add(G.x).mul(C.y), positionGeometry.y.add(G.y)), own6 = floor(Q.x.mul(0.5)), tongue = own6.equal(2).or(own6.equal(6)).or(own6.equal(8)), c = select(tongue, float(1), cos(C.x)), s = select(tongue, float(0), sin(C.x));
      const off = select(tongue, vec2(l.x.sub(l.y.mul(C.x)), l.y.add(l.x.mul(Q.y))), vec2(l.x.mul(c).sub(l.y.mul(s)), l.x.mul(s).add(l.y.mul(c)))).mul(A.w); // (a flame: C.x how far it leans, its foot stays where it is, Q.y how steeply that foot runs along the hull)
      { const u = positionGeometry.xy.mul(vec2(sign(C.y).mul(2), 2)); vBall.assign(vec4(u.x.mul(c).sub(u.y.mul(s)), u.x.mul(s).add(u.y.mul(c)), u)); vTurn.assign(vec2(c, s)); } // (where on the card, -1 .. 1, as it is seen; and before it was turned)
      if (flat) { const q = cameraViewMatrix.mul(vec4(A.x.add(off.x), A.y, A.z.sub(off.y), 1)); vDist.assign(q.z.negate()); return cameraProjectionMatrix.mul(q); }
      // its depth is that of a point a little nearer (G.z), so a blast on the ground is not cut in half by the ground
      const q = cameraViewMatrix.mul(vec4(A.xyz, 1)), z = q.z.add(G.z).min(-5), P = cameraProjectionMatrix.mul(vec4(q.xy.add(off), q.z, 1)), near = cameraProjectionMatrix.mul(vec4(q.xy, z, 1));
      vDist.assign(z.negate());
      return vec4(P.xy, near.z.div(near.w).mul(P.w), P.w);
    })();
    this.tex = texture(o.standIn); this.reel = texture(o.standIn); this.ramp = texture(o.ramp); const rolls = texture(o.roll), backs = texture(o.back), size = this.size = uniform(new THREE.Vector2(64, 64));
    // smoke of thickness a (0 .. 1), so much of it burning (hot): what is left of it here (Veil). Its rags (torn, 0 .. 1) make the hole's edge, no round window
    let hung = null; const grid = flat ? null : texture(this.veil.tex);
    // (and its fire with it: deep, 0 at its rim .. 1 in its heart, 0 all over for what is not of a blast; where the smoke is thinned the fire burns away from its rim inwards. It used to stay, and hung in the clear air as loose orange rags)
    const veil_ = (a, hot, torn, deep = null, whole = null) => {
      if (flat) return a; const before = smoothstep(-5, 8, hung.z.div(max(hung.y, 1e-3)).sub(vDist)), open = smoothstep(0.1, 0.6, hung.y.add(torn.sub(0.5).mul(0.5))).mul(before).toVar(), k = mix(hung.x, float(1), O.x.mul(0.85)).mul(open.mul(O.x.mul(-0.25).add(0.77)).oneMinus());
      const wisp = mix(k.mul(torn.mul(torn).mul(2.3).add(0.1)), k, k.mul(k)), out = pow(max(a.mul(0.97).oneMinus(), 1e-3), mix(wisp, float(1), hot)).oneMinus(); if (!deep) return out;
      const gone = mix(hung.x, float(1), O.x.mul(0.85)).mul(open.mul(O.x.oneMinus()).mul(0.4).oneMinus()).oneMinus().mul(smoothstep(0.1, 0.45, O.z).mul(0.7).add(1.15)).toVar(); whole.assign(mix(float(1), smoothstep(gone.sub(0.5), gone.add(0.05), deep), hot.mul(step(0.001, deep)))); return out;
    };
    // (whole: how much of its fire is left there as a body, 1 all of it; the rest is a thin glow that hides nothing: eaten away with a hard edge it hung before the men as a dozen rags)
    // the light of a fire on smoke: it comes out of the deep of it, not over it. Orange only on the folds that are turned to it and close by, dark red brown a little further in, then
    // nothing: smoke is black, and lit all over it was flesh. way: how far this spot is turned to the fire (-1 .. 1), fold: 0 a crease .. 1 a crown, pale: how light the smoke itself is
    const lit_ = (way, fold, pale) => { const l = lumOf(vLamp.rgb).max(1e-4).toVar(), x = l.mul(l).div(l.mul(l).add(26)).mul(clamp(way.mul(0.8).add(0.24), 0, 1)).mul(fold.mul(fold).mul(0.85).add(0.15)).toVar(), c = vLamp.rgb.div(max(vLamp.r, max(vLamp.g, vLamp.b)).max(1e-4)).toVar(), own = pow(max(c.sub(min(c.r, min(c.g, c.b)).mul(0.92)), vec3(1e-4)), vec3(1.6)).toVar(); return own.div(lumOf(own).max(1e-3)).mul(x.mul(x).mul(pale.mul(0.55).add(0.07))); }; // (as deep a colour as the fire's own ramps have in their dull end: any paler or brighter, the film makes peach of it)
    const greyer = (c, k) => mix(c, vec3(lumOf(c)), k);
    // smoke stands in the light of its place (2026-12-27: a musket's puff in the shade of a cliff was white popcorn). shines: how much of the sun is there; skyHere: how much of the sky; litHere: AIR.lit, there
    const shines = vLamp.a, skyHere = skyAt(shines), litHere = dayAt(shines);
    // (the looks part ways below, so whatever needs the neighbouring pixels is worked out before that: u0, u1 how the card's face, s0, s1 how the roll on
    // it moves from pixel to pixel; step1: how many points of the sheet lie in one)
    // what glows at heat T (0 soot .. HEAT white)
    const deep_ = T => this.ramp.sample(vec2(clamp(T.div(HEAT), 0.002, 0.998), E.w.add(0.5))).level(0).rgb;
    // a flash, a streak of light, a spark, a ring, a clod of earth: as it is drawn
    const drawn_ = ({ kind, near, u0, u1, spot, s0, s1, step1 }) => {
      const flash = step(2.5, kind).mul(step(kind, 3.5)), r1 = rolls.sample(spot).grad(s0, s1).toVar(), seen = vBall.xy, rr = min(dot(seen, seen), 0.96), on = clamp(uv(), 0.012, 0.988), at = vec2(on.x, on.y.oneMinus()).mul(E.xy);
      const f = mix(this.tex.sample(D.xy.add(at)).grad(u0.mul(E.xy), u1.mul(E.xy)), this.tex.sample(D.zw.add(at)).grad(u0.mul(E.xy), u1.mul(E.xy)), E.z).toVar(), cut = C.w.add(near.oneMinus().mul(0.5)), w = step1.mul(0.06).max(flat ? 0.22 : 0.03);
      const cold = select(f.r.lessThan(0.37), C.z.max(0).mul(f.g.mul(1.35).add(0.1)), C.z), hot = f.r.add(cold).sub(flash.mul(smoothstep(0.15, 0.95, f.g).oneMinus().mul(0.42).add(r1.a.sub(0.5).mul(0.24)))).max(flash.mul(step(FIRE_AT, f.r)).mul(FIRE_AT + 0.012)).toVar();
      const r = this.ramp.sample(vec2(clamp(hot, 0.002, 0.998), E.w)).level(0).toVar(), isHot = min(r.a, 1), isLight = clamp(r.a.sub(1), 0, 1);
      const n = normalize(vec3(seen, sqrt(rr.oneMinus())).mul(min(dot(Q.yzw, Q.yzw), 1).mul(0.5).oneMinus()).add(cameraViewMatrix.mul(vec4(Q.yzw, 0)).xyz)).toVar(), toSky = dot(n, cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz).mul(0.5).add(0.5);
      const cool = mix(B.rgb.mul(G.w).mul(vec3(0.86, 0.95, 1.14)), B.rgb, mix(r.r, smoothstep(0.02, 0.34, f.r), 0.45)).mul(flat ? 1 : mix(float(0.8), float(1.1), toSky)).mul(litHere).add(B.rgb.mul(vLamp.rgb).mul(max(dot(n.xy, vLampD).add(1), 0.12))); // (cards take no light of their own: the weather's, and that of the fires near them)
      // fire is brightest in its thick; light is no thing, it lets through what is behind it and is whole only at its heart
      const solid = mix(float(1), smoothstep(FIRE_AT, 0.86, clamp(hot, 0, 1)).mul(0.72).add(0.28), isLight);
      const torch = deep_(hot.sub(FIRE_AT).div(1 - FIRE_AT).mul(1.1).add(0.06).add(r1.r.sub(0.5).mul(0.46))); // (a flash of fire has the colours of the other fires, and their folds)
      const shine = mix(r.rgb.mul(mix(float(0.88), float(1.1), smoothstep(0.3, 0.95, f.g))), torch, flash.mul(isLight.oneMinus()));
      return vec4(mix(mix(cool, shine, isHot), vMistC, vMist.mul(isHot.mul(0.6).oneMinus())), smoothstep(cut.sub(w), cut.add(w), f.g).mul(B.w).mul(solid));
    };
    // a blast: burning gas that turns to soot before one's eyes. The sheet says how far it reaches and roughly where it burns longest, its face rolls
    // (roll). White hot in its heart, orange on its billows, dark in their creases; toward its rim, and more and more as it cools, it is black smoke
    // that rolls over the fire, and what still burns then shows in the folds
    // (kind 0, smoke and dust, is the same stuff gone cold: it burns only as far as it was told to, heat, and stands in the light like any other thing)
    // what a blast leaves on the ground (a lying card of a blast's sheet): earth thrown out of the hole (or soot blown out from under a hull: its own colour says which). It flew in a few broad tongues, some far, some not,
    // and lies in clods: a skin of them by the hole, single ones outside; black in the middle, where a few embers glow for a while (C.z: how much, -0.1 .. -0.8 cold). (It was a round flat patch with a glowing rim, a red
    // oval on snow; then a sunburst of black needles)
    const scorch_ = ({ own, near, s0, s1 }) => {
      const at = vBall.zw.mul(0.4).add(own.mul(7)).toVar(), look = (map, k, by) => map.sample(at.mul(k).add(by)).grad(s0.mul(k), s1.mul(k)).toVar(), b1 = look(backs, 1.7, 0), b2 = look(backs, 4.6, 0.3), r2 = look(rolls, 3.1, 0.31), bent = rolls.sample(at.mul(0.9)).level(2).toVar();
      const to = vBall.xy.add(vec2(bent.a, bent.r).sub(0.5).mul(vec2(0.26, 0.2))).toVar(), rr = length(to).toVar(), turn = atan(to.y, to.x).div(6.28319).toVar(), ray = (k, blur) => rolls.sample(vec2(turn.mul(k), own.mul(3.7).add(k * 0.17).add(rr.mul(0.05)))).level(blur), reach = smoothstep(0.36, 0.7, ray(1, 2).a.mul(0.5).add(ray(2, 2.5).r.mul(0.5))).mul(0.6).add(0.3).toVar();
      const lump = b1.r.mul(0.45).add(b2.r.mul(0.55)).toVar(), gone = smoothstep(0.4, 1, C.w).toVar();
      const heap = rr.div(reach).oneMinus().mul(0.75).add(lump.sub(0.54).mul(rr.mul(2.2).add(0.7))).sub(gone.mul(0.22)).toVar(), a = smoothstep(gone.mul(-0.1).add(0.04), gone.mul(0.5).add(0.26), heap).mul(gone.mul(gone).oneMinus()).mul(smoothstep(0.82, 1, length(vBall.xy)).oneMinus()).mul(rr.mul(-0.35).add(1)).toVar(), slope = b1.gb.sub(0.5).mul(0.9).add(b2.gb.sub(0.5).mul(1.1)).toVar(), sunny = clamp(slope.x.mul(SUN.dir.x).sub(slope.y.mul(SUN.dir.z)).mul(2.2).add(0.5), 0.1, 1.3);
      const earth = B.rgb.mul(mix(float(0.42), float(1.5), sunny)).mul(smoothstep(0.02, 0.5, rr).mul(0.68).add(0.32)).mul(smoothstep(0.1, 0.5, heap).mul(0.35).add(0.65)).mul(litHere.mul(0.8).add(greyer(vLamp.rgb, 0.6).mul(0.3)));
      const T = smoothstep(0.02, 0.09, r2.r).oneMinus().mul(smoothstep(0.66, 0.92, r2.a)).mul(smoothstep(0.2, 0.5, rr).oneMinus()).mul(smoothstep(-0.8, -0.1, C.z)).toVar();
      return vec4(mix(earth, vMistC, vMist).add(deep_(T.mul(0.6)).mul(smoothstep(0.1, 0.4, T))), a.mul(B.w).mul(near));
    };
    const body_ = ({ kind, near, u0, u1, spot, s0, s1, step1 }) => {
      const blast = step(0.5, kind).toVar(), of = (a, b) => mix(float(a), float(b), blast);
      const roll_ = (k, by) => rolls.sample(spot.mul(k).add(by)).grad(s0.mul(k), s1.mul(k)).toVar(), r1 = roll_(1, 0), r2 = roll_(2.17, 0.31), wide = roll_(0.46, 0.7).a;
      const bump = r1.r.mul(0.72).add(r2.r.mul(0.28)).toVar(), g0 = r1.gb.sub(0.5).add(r2.gb.sub(0.5).mul(0.4)).toVar(), lean = vec2(g0.x.mul(vTurn.x).sub(g0.y.mul(vTurn.y)), g0.x.mul(vTurn.y).add(g0.y.mul(vTurn.x)));
      const on = clamp(uv().add(vec2(r1.a.sub(0.5), r2.a.sub(0.5)).mul(0.05)).add(g0.mul(0.03)), 0.012, 0.988), at = vec2(on.x, on.y.oneMinus()).mul(E.xy).toVar(), e0 = u0.mul(E.xy), e1 = u1.mul(E.xy);
      const f = mix(this.tex.sample(D.xy.add(at)).grad(e0, e1), this.tex.sample(D.zw.add(at)).grad(e0, e1), E.z).toVar(), calm = this.tex.sample(D.xy.add(at)).level(2.2).toVar(); // (calm: the same without the drawing's hard patches)
      const seen = vBall.xy.mul(of(1.2, 1.45)).toVar(), rr = min(dot(seen, seen), 1.2).toVar(), gone = smoothstep(0.36, 1, C.w).toVar(), cut = C.w.add(near.oneMinus().mul(0.5));
      // how solid: a blast's rim is torn; a puff that goes thins out, from the rim in and into wisps, instead of breaking into islands
      const torn = sqrt(min(rr, 1)).oneMinus().mul(0.6).add(r1.a.mul(0.58)).add(bump.mul(0.26)), puffy = mix(f.g.add(bump.sub(0.42).mul(0.46)).add(r1.a.sub(0.5).mul(0.2)), torn, gone.mul(0.85)), over = mix(puffy, mix(f.g, calm.g, 0.5).add(bump.sub(0.45).mul(0.34)).add(r2.a.sub(0.5).mul(0.12)), blast).sub(cut).toVar();
      const w = step1.mul(0.06).max(flat ? 0.22 : 0.03).toVar(), soft = w.add(mix(float(0.08), float(0.15), gone)), deep = smoothstep(0, 0.42, over);
      // how hot (0 soot .. HEAT white). A blast is hottest in its heart; from its rim soot rolls in over the fire, further here than there
      const lit0 = select(abs(C.z).lessThan(1e-4), float(0), smoothstep(-0.5, -0.12, C.z)).toVar(), rim = smoothstep(0.35, 1.1, rr), base = mix(mix(float(-1), C.z.mul(1.3).add(deep.mul(0.46)).add(wide.sub(0.5).mul(0.42)).sub(rim.mul(0.2)).sub(0.36), lit0), C.z.mul(0.95).add(deep.mul(0.4)).add(smoothstep(0, 0.5, rr).oneMinus().mul(0.3)).add(wide.sub(0.5).mul(0.3)).add(calm.r.sub(0.4).mul(0.16)).sub(smoothstep(0.12, 0.95, rr.add(wide.sub(0.5).mul(0.9))).mul(0.42)), blast).toVar();
      // (as it cools it does not fade to one even colour: lump by lump, not all at once, it goes over from burning gas, bright on its billows, to soot that only burns on in the
      // seams between them; the seams get thinner and duller, then they are out)
      const own_ = base.add(r1.a.sub(0.5).mul(0.62)).add(r2.a.sub(0.5).mul(0.34)), young = smoothstep(0.38, 0.68, own_).toVar(), ripe = smoothstep(-0.32, 0.42, base).toVar(), w1 = ripe.mul(0.25).add(0.035).toVar();
      const seam = max(smoothstep(w1.mul(0.25), w1, r1.r).oneMinus(), smoothstep(w1.mul(0.1), w1.mul(0.7), r2.r).oneMinus().mul(0.72)).mul(r2.a.mul(0.7).add(0.55)).toVar(), burns = mix(lit0, flat ? smoothstep(-0.8, -0.1, C.z) : smoothstep(-0.5, -0.1, C.z), blast).toVar();
      const late = young.oneMinus().toVar(), T = mix(seam.mul(ripe.mul(0.62).add(0.26)).mul(burns).mul(smoothstep(0, 0.6, ripe)), min(base.add(bump.sub(0.5).mul(of(1, 0.82))), mix(float(0.8), float(1.16), smoothstep(0.02, 0.3, rr).oneMinus())), young).toVar(), isHot = smoothstep(0.14, 0.34, T).toVar();
      // (its edge: fire is cut clean, soot is soft)
      const body = mix(smoothstep(soft.mul(-0.75), soft.mul(1.25), over).mul(smoothstep(-0.06, 0.4, over).mul(0.34).add(0.66)).mul(gone.mul(gone).mul(0.45).oneMinus()), smoothstep(-0.03, w.max(mix(float(0.42), float(0.14), isHot)), over).mul(gone.mul(0.55).oneMinus()), blast);
      const fire = deep_(T).mul(mix(mix(float(0.1), float(1.12), smoothstep(0.08, 0.6, bump)), float(0.9), late));
      // smoke and soot: a lit body. The ball of the puff, the side of its cloud it stands on and the roll make the way it faces; sun and sky light it, so do the
      // blasts and fires near it (vLamp), and the fire in it shines out of its creases
      const n = flat ? normalize(cameraViewMatrix.mul(vec4(g0.x, 0.9, g0.y.negate(), 0)).xyz).toVar() : normalize(vec3(seen, sqrt(max(rr.oneMinus(), 0.04))).mul(min(dot(Q.yzw, Q.yzw), 1).mul(0.5).oneMinus()).add(cameraViewMatrix.mul(vec4(Q.yzw, 0)).xyz).add(vec3(lean.mul(1.15), 0))).toVar();
      const sunny = SUN.col.y.div(SUN.col.y.add(SUN.air.y).max(1e-3)).mul(shines), toSun = smoothstep(-0.3, 0.95, dot(n, cameraViewMatrix.mul(vec4(SUN.dir, 0)).xyz)), toSky = dot(n, cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz).mul(0.5).add(0.5), folds = smoothstep(0, 0.75, bump);
      const pale = lumOf(B.rgb), body0 = B.rgb.mul(mix(float(flat ? 1 : 1.7), float(1), smoothstep(0.04, 0.3, pale))).toVar();
      const soot = mix(body0.mul(G.w).mul(vec3(0.88, 0.95, 1.08)).mul(of(0.92, 0.8)), body0.mul(of(1.14, 1.25)), clamp(mix(toSky, toSun.mul(0.85).add(toSky.mul(0.22)), sunny), 0, 1)).mul(mix(of(0.42, 0.34), float(1.2), folds)).mul(of(1, 0.7)).mul(greyer(litHere, 0.45)).add(lit_(dot(n.xy, vLampD.mul(1.6)), folds, lumOf(B.rgb))); // (however strong the blast beside it is, smoke stays smoke: lit on that side, in its billows)
      const inside = smoothstep(0, 0.8, base), glow = deep_(float(0.5)).mul(inside.mul(inside).mul(smoothstep(0, 0.5, bump).oneMinus()).mul(0.7).mul(mix(lit0, burns, blast)));
      const col = fire.mul(isHot.mul(0.75).add(0.25)).mul(mix(lit0, float(1), blast)).add(soot.mul(inside.mul(0.3).oneMinus()).add(glow).mul(isHot.oneMinus()));
      return vec4(mix(col, vMistC, vMist.mul(isHot.mul(0.6).oneMinus())), veil_(body.mul(mix(mix(float(1), deep.mul(0.28).add(0.72), blast), float(1), isHot)).mul(B.w), isHot, r1.a));
    };
    // a flame, all of it worked out here: a low bed of fire as wide as the card, that hugs what burns, and out of it licks of flame, one after the other, each in a place
    // and to a height of its own: they grow out of the bed, are drawn thin, tear off at the foot and go out on their way up, with dark gaps between them. The roll that races
    // up through all of it bends and frays them; yellow low in its thick, dull orange where it thins out. As it dies it sinks from the tip down. No two are alike (own)
    const flame_ = ({ own, near, spot, s0, s1 }) => {
      const v = uv().y.toVar(), W = clamp(abs(C.y), 0.5, 3.6).toVar(), r1 = rolls.sample(spot).grad(s0, s1).toVar(), r2 = rolls.sample(spot.mul(2.1).add(vec2(0.31, float(0.17).sub(now.mul(0.27).fract())))).grad(s0.mul(2.1), s1.mul(2.1)).toVar();
      const side = abs(uv().x.mul(2).sub(1)).toVar(), env = max(side.mul(side).oneMinus(), 1e-4).toVar(), x = uv().x.sub(0.5).mul(W).add(r1.a.sub(0.5).mul(0.5).mul(pow(max(v, 1e-4), 1.1))).add(r2.a.sub(0.5).mul(0.16).mul(v.mul(0.9).add(0.1))).toVar(); // (x: in heights of the card)
      const crest = rolls.sample(vec2(x.mul(0.42).add(own.mul(5.1)), now.mul(0.14).add(own.mul(2.7)))).level(1).toVar(), bank = pow(env, 0.7).mul(crest.r.oneMinus().mul(env.mul(0.24).add(0.2)).add(crest.a.mul(0.1)).add(0.05));
      const best = min(bank.sub(v).div(0.22), 1).toVar();
      for (let i = 0; i < 4; i++) { // (p: how far through its life this lick is; the next one, ph's whole part, comes up elsewhere)
        const h1 = own.mul(7.1 + 3.3 * i).add(i * 0.37).fract(), ph = now.mul(h1.mul(0.4).add(0.75)).add(own.mul(17)).add(i * 0.27).toVar(), p = ph.fract().toVar(), h2 = sin(ph.floor().mul(12.9898).add(i * 78.233).add(own.mul(37.7))).mul(437.5453).fract().toVar();
        const c = h2.sub(0.5).mul(0.9).add(i + 0.5).mul(0.25).sub(0.5).mul(0.72).toVar(), high = h2.mul(7.7).fract().mul(0.4).add(0.62).mul(abs(c).mul(1.15).oneMinus()).toVar();
        const tip = mix(float(0.2), high, smoothstep(0, 0.6, p)), foot = smoothstep(0.5, 1, p).mul(high).mul(0.72).sub(0.05).toVar(), u = v.sub(foot).div(max(tip.sub(foot), 0.05)).toVar();
        const wide = mix(float(0.27), float(0.13), p).mul(h1.mul(0.5).add(0.75)).mul(pow(clamp(u.oneMinus(), 1e-4, 1), 0.85)).mul(smoothstep(0, 0.32, u)).max(1e-3);
        best.assign(max(best, select(abs(u.sub(0.5)).lessThan(0.5), max(abs(x.sub(c.mul(W))).div(wide).oneMinus().mul(float(1.1).sub(u.mul(0.35))).sub(smoothstep(0.72, 1, p).mul(1.05)), -3), float(-3))));
      }
      const e = best.sub(smoothstep(0.8, 1, side).mul(1.3)).add(r2.r.sub(0.52).mul(v.mul(0.62).add(0.42))).sub(max(C.w.sub(0.24), 0).mul(v.mul(1.6).add(0.7))).toVar(), day = clamp(SUN.col.y.mul(0.6), 0, 1);
      const T = min(clamp(e, 0, 1).mul(float(1.12).sub(v.mul(0.55))).mul(0.5).add(r2.r.sub(0.5).mul(0.5)).add(0.27).add(C.z).sub(v.mul(0.1)), 0.88).toVar(), clear = mix(mix(float(0.7), float(0.45), day), float(1), smoothstep(0.22, 0.55, T));
      return vec4(mix(deep_(T), vMistC, vMist.mul(0.4)), smoothstep(0, 0.2, e).mul(smoothstep(0, 0.12, v.sub(side.mul(side).mul(0.1)).add(r2.a.sub(0.6).mul(0.07)))).mul(clear).mul(near.mul(0.6).add(0.4)).mul(B.w)); // (by day one looks through its thin parts)
    };
    // a film (films.json): the billows, the fire that breaks through them and the soot that closes over it are a real simulation's; the heat takes the colours of
    // our fires. The smoke stands in the game's light: it is lit from the side the sun is on (how thick is it between here and there?), the fire in it glows
    // on the folds round it. Close up the roll bends its outline and cuts its folds sharp
    const film_ = ({ kind, near, u0, u1, spot, s0, s1, hide }) => {
      const fine = step(6.5, kind).mul(0.9).add(1).toVar(), roll_ = (k, by) => rolls.sample(spot.mul(fine).mul(k).add(by)).grad(s0.mul(fine).mul(k), s1.mul(fine).mul(k)).toVar(), r0 = roll_(0.7, 0.13), r1 = roll_(1.5, 0), r2 = roll_(3.7, 0.31), r3 = roll_(8.3, 0.67), fold = r1.r.mul(0.42).add(r2.r.mul(0.34)).add(r3.r.mul(0.24)).sub(0.5).toVar(), earth = step(6.5, kind).toVar(), column = step(5.5, kind).mul(earth.oneMinus()).toVar();
      const clear = clamp(G.w.negate(), 0, 1).toVar(), dark = select(G.w.lessThan(0), float(0.27), G.w), ball = earth.oneMinus().mul(column.oneMinus()).mul(step(0.01, clear).oneMinus()).toVar(); // (a shade below nothing: how much of it is light alone, a blast of magic that leaves no soot and never hides who fights behind it. ball: burning gas and its soot)
      const up = uv().y.toVar(), on = uv().add(r0.gb.sub(0.5).mul(0.05).mul(ball)).add(r1.gb.sub(0.5).mul(0.026)).add(r2.gb.sub(0.5).mul(0.016)).add(r3.gb.sub(0.5).mul(0.008)).add(vec2(up.mul(up.oneMinus()).mul(C.x).mul(0.9).mul(sign(C.y)).mul(column).negate(), 0)).toVar();
      const spotOf = p => { const q = clamp(p, 0.008, 0.992); return vec2(q.x, q.y.oneMinus()).mul(E.xy); }, at = spotOf(on).toVar(), e0 = u0.mul(E.xy), e1 = u1.mul(E.xy);
      const f = mix(this.reel.sample(D.xy.add(at)).grad(e0, e1), this.reel.sample(D.zw.add(at)).grad(e0, e1), E.z).toVar();
      const sun = cameraViewMatrix.mul(vec4(SUN.dir, 0)).xyz.toVar(), way = vec2(sun.x.mul(vTurn.x).add(sun.y.mul(vTurn.y)).mul(sign(C.y)), sun.y.mul(vTurn.x).sub(sun.x.mul(vTurn.y))).toVar();
      const off = (by, blur) => { const q = spotOf(on.add(way.mul(by))).toVar(); return mix(this.reel.sample(D.xy.add(q)).level(blur), this.reel.sample(D.zw.add(q)).level(blur), E.z).toVar(); }, d1 = off(0.055, 2.4), d2 = off(0.17, 3.4);
      // The ball as a body: big lobes (r0) with smaller ones on their backs, and those the film has itself (what is hotter than all round it bulges out). crown: 0 in the fold between two lobes .. 1 on
      // the back of one; face: which way it is turned as it is seen (x to the right, y up); c: the same place with a blurred eye, so how far in from the rim; below: does it burn right under this spot?
      const mid = this.reel.sample(D.xy.add(at)).level(2.4).toVar(), high = v => v.b.mul(0.95).add(v.g.mul(0.6)), slope = vec2(high(mid).sub(high(this.reel.sample(D.xy.add(spotOf(on.add(vec2(0.04, 0))))).level(2.4))), high(mid).sub(high(this.reel.sample(D.xy.add(spotOf(on.add(vec2(0, 0.04))))).level(2.4)))).mul(vec2(sign(C.y), 1)).toVar(); // (mid: the same place with a softer eye; slope: which way its surface falls, out of how thick and how light the film is there: a lobe is a hill)
      const c = this.reel.sample(D.xy.add(at)).level(4.3).toVar(), below = this.reel.sample(D.xy.add(spotOf(on.sub(vec2(0, 0.12))))).level(3.3).r.toVar(), g = r0.gb.mul(0.5).add(r1.gb.mul(0.32)).add(r2.gb.mul(0.18)).sub(0.5).toVar(), face = vec2(g.x.mul(vTurn.x).sub(g.y.mul(vTurn.y)), g.x.mul(vTurn.y).add(g.y.mul(vTurn.x))).toVar();
      const own = clamp(f.r.sub(c.r.mul(0.94)).div(c.r.mul(0.6).add(0.14)), -1, 1), crown = smoothstep(0.14, 0.88, r0.r.sub(0.5).mul(0.6).add(r1.r.sub(0.5).mul(0.42)).add(r2.r.sub(0.5).mul(0.26)).add(r3.r.sub(0.5).mul(0.16)).add(own.mul(0.4)).add(0.5)).toVar(), edge = smoothstep(0.15, 0.95, c.b).toVar();
      // its heat: a small pale heart low down, orange on the backs of the lobes, dark red in the folds, duller toward the rim and wherever a lobe is turned up. Soot closes over it from the top, the folds
      // first (O.z: how far through its life; O.w: how much this fire leads the picture, fx.js)
      const seen = vBall.xy.toVar(), low = seen.y.add(0.26), fresh = smoothstep(0.03, 0.28, O.z).oneMinus().toVar(), heart = exp(seen.x.mul(seen.x).mul(11).add(low.mul(low).mul(13)).negate()).toVar(), crust = smoothstep(-0.05, 0.62, O.z.mul(2.3).sub(0.55).add(seen.y.mul(0.62)).sub(crown.sub(0.5).mul(0.8)).add(edge.oneMinus().mul(0.36)).add(O.w.oneMinus().mul(0.44))).toVar();
      const warmth = smoothstep(0.04, 0.96, mid.r.mul(0.62).add(f.r.mul(0.2)).add(c.r.mul(0.26))), gas = warmth.mul(f.r.mul(0.22).add(0.8)).mul(r2.r.mul(0.6).add(r3.r.mul(0.4)).sub(0.5).mul(0.7).mul(smoothstep(0.4, 0.95, f.r)).mul(heart.mul(fresh).oneMinus()).add(1)).toVar(); // (a patch of fire is hottest in its middle and runs softly out to its edge: clipped to one orange it was a paper leaf)
      const burns = gas.mul(mix(mix(crown.mul(0.8).add(0.17), crown.mul(0.56).add(0.27), fresh), float(0.92), heart.mul(fresh).mul(0.8)).mul(edge.mul(0.5).add(0.5)).sub(face.y.mul(0.4)).add(heart.mul(fresh.mul(0.36).add(0.22)))).mul(crust.mul(0.88).oneMinus()).mul(O.w.mul(0.14).add(0.86)).add(C.z.mul(smoothstep(0.02, 0.2, f.r))).mul(smoothstep(-0.55, -0.35, C.z)); // (what is only smoke has no fire of its own)
      const T0 = select(ball.greaterThan(0.5), burns, f.r.mul(clear.mul(-0.42).add(1.2)).mul(fold.mul(smoothstep(0.5, 1, f.r).mul(0.7).add(0.62)).add(1)).add(C.z.mul(smoothstep(0.02, 0.2, f.r)))).toVar(), T = select(T0.greaterThan(0.6), exp(T0.sub(0.6).mul(-1.7)).oneMinus().mul(mix(float(0.34), heart.mul(fresh.mul(0.3).add(0.1)).add(0.22), ball)).add(0.6), T0).toVar(), isHot = smoothstep(0.12, mix(float(0.46), float(0.36), ball), T).toVar();
      const sunny = clamp(d1.b.mul(0.5).add(d2.b.mul(0.62)).oneMinus().add(0.1), 0, 1).toVar(), light0 = clamp(f.g.mul(fold.mul(earth.mul(0.7).add(0.9)).add(1)).add(fold.mul(0.16)), 0, 1.2).toVar();
      const light = mix(light0, clamp(dot(face, sun.xy).mul(2.6).add(face.y.mul(0.5)).add(crown.mul(0.62)).add(0.06), 0, 1.15), ball.mul(smoothstep(0.03, 0.3, abs(f.g.sub(0.5))).mul(0.62).oneMinus())).toVar(), lit = light.mul(sunny.mul(0.85).add(0.42)).toVar(); // (the film knows nothing of the light on what still burned: soot that closes over fire takes it from the lobes)
      // Soot and smoke stand in the light like a cloud: the whole of it is a ball (a column: a post), its lobes are hills on that, the folds of the roll lie on those. The side of the sun or the moon is a pale brown
      // grey, the sky gives the rest its blue from above, the folds are dark, and what burns lights it from below in deep orange (it was black all over, a hole in the picture)
      const n = normalize(vec3(mix(seen.mul(0.7), vec2(seen.x, 0.12), column).add(vec2(slope.x.mul(vTurn.x).sub(slope.y.mul(vTurn.y)), slope.x.mul(vTurn.y).add(slope.y.mul(vTurn.x))).mul(2.6)).add(face.mul(1.5)), 0.6)).toVar(), upV = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz, sky = dot(n, upV).mul(0.5).add(0.5).toVar(), toSun = clamp(dot(n, sun).mul(0.8).add(0.2), 0, 1).toVar(), pit = mix(float(0.34), float(1), crown).toVar();
      const pale = lumOf(B.rgb).toVar(), body = B.rgb.mul(mix(float(3.1), float(1.1), smoothstep(0.04, 0.34, pale))).mul(mix(float(1), up.mul(0.9).add(0.8), column)).toVar();
      const beam = toSun.mul(toSun).mul(smoothstep(0.1, 0.95, sunny).mul(0.8).add(0.2)).mul(pit.mul(0.65).add(0.35)).toVar(), dusk = smoothstep(0.7, 1.9, SUN.col.y).oneMinus().toVar(), thin = edge.oneMinus().toVar(), behind1 = clamp(sun.z.mul(-0.9).add(0.1), 0, 1).mul(thin.mul(thin)).mul(0.5);
      const day = SUN.col.mul(shines).mul(beam.mul(1.3).add(behind1)).mul(vec3(1.06, 1, 0.94)).add(greyer(SUN.air, 0.7).mul(skyHere).mul(sky.mul(2.1).add(0.4)).mul(pit).mul(dusk.mul(0.05).add(1))).add(litHere.mul(vec3(1.1, 0.96, 0.8)).mul(pit.mul(0.07).add(0.015)).mul(dusk.mul(1.5).add(1)));
      const soot0 = mix(body.mul(day), body.mul(0).add(B.rgb).mul(mix(dark, float(1.3), lit)).mul(greyer(litHere, 0.62)), earth).add(lit_(dot(n.xy, vLampD.mul(1.3)), pit, lumOf(body)).mul(1.5)).toVar(), white = lumOf(soot0).toVar(), soot = soot0.mul(float(1).sub(max(white.sub(0.38), 0).mul(0.62).div(max(white, 1e-3)))); // (no smoke is as white as snow in the sun: its lit side ends below that, slowly)
      const foot = Q.z.mul(mix(smoothstep(0, dusk.mul(0.1).add(0.13), O.z).oneMinus().mul(clamp(n.y.mul(-0.55).sub(seen.y.mul(0.55)).add(0.36), 0, 1)).mul(1.3), exp(up.mul(-5.5)).mul(1.5), column)).mul(pit.mul(pit).mul(0.95).add(0.05)).mul(earth.oneMinus()).toVar(), lies = smoothstep(0.04, 1, foot).toVar();
      const heat0 = smoothstep(0.03, 0.5, max(below, c.r.mul(0.85)).add(C.z.mul(0.6))), ember = mix(deep_(float(0.44)).mul(smoothstep(0.1, 0.62, d1.r.add(C.z.mul(step(0.05, d1.r))))).mul(light.mul(0.5).add(0.04)), deep_(float(0.47)).mul(heat0).mul(pow(clamp(n.y.mul(-0.95).add(0.4), 1e-4, 1), 1.5)).mul(pit.mul(pit)).mul(smoothstep(0.14, 0.4, pale).mul(0.8).oneMinus()), ball).add(deep_(lies.mul(dusk.mul(0.13).add(0.42)))); // (what burns under it lights the folds that look down)
      const col = soot.mul(lies.mul(0.8).oneMinus()).mul(smoothstep(0.015, 0.2, T.add(c.r.mul(0.25))).mul(ball).mul(0.82).oneMinus()).add(ember).mul(isHot.oneMinus()).add(deep_(clamp(T, 0, 1.14)).mul(smoothstep(0.05, 0.2, T))); // (what lies next to fire is scorched brown first, also in white powder smoke: orange that ran straight into white was raw flesh)
      // (the fire shines through the soot: no painted edge between them)
      // how solid: what is left at the end is torn into rags, not faded; a column is dense at its foot and thins out above
      const D0 = mix(f.b, min(pow(max(f.b, 1e-4), 0.62).mul(1.15), 1).mul(smoothstep(0.3, 1.02, up).mul(0.78).oneMinus()), column).toVar(), rags = r1.a.mul(0.75).add(r2.a.mul(0.45)).add(0.3), some = smoothstep(0, 0.3, D0);
      const thick = smoothstep(0, mix(float(0.42), float(0.66), column).add(earth.mul(0.1)), D0.sub(C.w.mul(rags)).add(fold.mul(earth.mul(0.16).add(0.4)).mul(some))).toVar();
      thick.mulAssign(smoothstep(0.002, 0.075, min(min(on.x, on.x.oneMinus()), on.y.oneMinus()).add(r1.a.sub(0.5).mul(0.05)))); // (a cloud that reaches the edge of its film frays out there: it had square corners)
      thick.mulAssign(mix(float(1), smoothstep(0, 0.5, c.b.mul(1.5).add(crown.sub(0.5).mul(0.7)).add(r2.a.sub(0.5).mul(0.5)).sub(0.42)), ball)); // (its outline goes in between the lobes and frays into tongues)
      thick.mulAssign(mix(float(1), smoothstep(0, 0.4, float(1.03).sub(length(vBall.zw)).add(crown.sub(0.5).mul(0.34)).add(r2.a.sub(0.5).mul(0.2))), ball)); // (and late, when its smoke fills the film to the edge, it stays round: it had straight sides)
      thick.mulAssign(mix(float(1), smoothstep(0, 0.75, edge.add(crown.sub(0.5).mul(0.6)).add(r1.a.sub(0.5).mul(0.3))), smoothstep(0.12, 0.5, O.z).mul(ball).mul(isHot.oneMinus()))); // (old smoke has no edge: it was cut out of grey paper)
      const less = clamp(B.w.oneMinus(), 0, 1).mul(0.75).toVar(), solid = smoothstep(less.add(0.04), less.add(0.42), thick.sub(r2.a.sub(0.5).mul(0.3))), airy = clamp(B.w.oneMinus().mul(1.25).add(smoothstep(0.35, 1, O.z).mul(0.45)), 0, 1.2).toVar(), form = mix(float(1), smoothstep(airy.sub(0.25), airy.add(0.35), crown.mul(0.7).add(edge.mul(0.42)).add(r1.a.sub(0.5).mul(0.5)).add(0.02)), smoothstep(0, 0.3, airy)), whole = mix(thick.mul(mix(B.w, min(B.w.mul(1.5), 1).mul(form), ball)), solid.mul(smoothstep(0, 0.12, B.w)), isHot.mul(clear.oneMinus())); // (fire is there or it is not: seen half through, over snow, it was flesh. As a card fades its fire burns away from the edges inwards. Smoke that goes opens between its lobes: thinned all over it was a grey pane with an edge)
      // (hot gas hides what is behind it only where it is deep; its rim shines over that: no line round it, and the cards of one blast run into one fire. Soot hides at once, but there is none yet round a young one)
      const deep = smoothstep(0.25, 0.9, c.b.sub(0.12).add(crown.mul(0.2))); hide.assign(mix(float(1), mix(smoothstep(0.02, 0.2, O.z).oneMinus().mul(deep.oneMinus()).oneMinus(), deep.mul(0.9).add(0.06), isHot), ball));
      const left = float(1).toVar(), solid1 = veil_(whole.mul(near.mul(0.8).add(0.2)).mul(mix(float(1), smoothstep(0.06, 0.5, T).mul(0.86), clear)), isHot, r1.a.mul(0.6).add(r2.a.mul(0.4)), ball.mul(clamp(float(1.12).sub(length(seen.sub(vec2(0, -0.12))).mul(1.2)).add(crown.sub(0.5).mul(0.2)), 0.01, 1)), left).toVar();
      hide.mulAssign(left); return vec4(mix(col, vMistC, vMist.mul(isHot.mul(0.85).oneMinus())).mul(left.mul(0.76).add(0.24)), solid1); // (a glow of a quarter of its light)
    };
    // A blast as a painter would paint it (2026-12-27: "same-size red-black scraps, no hot core"; "a ball of equal orange scraps"). At every moment of its life three sizes: one heart, pale and soft, low
    // and off the middle, for the first half second; round it a handful of big round lobes (LOBES), three to one in size, one of which reaches out farther than the rest: orange where they face the heart, deep
    // red in the folds, their backs already soot; and soot that closes over all of it from above. Then what burns is two or three clefts between the lobes, low down; then there is only smoke, warm
    // underneath, as thick as it is deep, whose lobes run into one cloud that is torn open from its edge. (The films' own heat broke up into patches of one size, however it was coloured)
    const ball_ = ({ own, near, s0, s1, hide }) => {
      const cold = step(C.z, -0.55).toVar(), dusty = smoothstep(0.05, 0.1, lumOf(B.rgb)).mul(cold).toVar(), t = mix(O.z, O.z.mul(0.72).add(0.28), cold).toVar(), mir = sign(C.y).toVar(), old = smoothstep(0.1, 0.75, t).toVar(), gone = clamp(smoothstep(0.4, 1, t).add(C.w.mul(0.45)), 0, 1).toVar(), cool = smoothstep(0.05, 0.26, t).toVar(), dull = cool.mul(0.8).add(old.mul(1.4)).add(1).toVar(); // (cool: how much of it is smoke by now, dull: how much coarser its skin is looked at then; dusty: pale dust or old, thin smoke, no soot: softer in all its forms and finer grained. With the same hard folds a ring of it was a ring of cobbles, and close up each of them had the grain of wood)
      const g = exp(t.mul(-26)).oneMinus().mul(0.4).add(0.4).add(min(t.mul(1.2), 1).mul(0.1)).toVar(), spot = vBall.xy.mul(0.26).add(vec2(own.mul(7.31), own.mul(3.17).sub(t.mul(0.12)))).toVar(), soft_ = (k, by) => rolls.sample(spot.mul(k).add(by)).grad(s0.mul(k), s1.mul(k)).toVar(), w1 = soft_(1, 0), w2 = soft_(1, 0.41), w3 = soft_(2.7, 0.13);
      // seen: where on it, as it is seen; q: the same before it was turned and mirrored, there the lobes lie
      const seen = vBall.xy.add(vec2(0, 0.04)).div(g).add(vec2(w1.a, w2.a).sub(0.5).mul(old.mul(0.16).add(0.2).mul(dusty.mul(-0.35).add(1)))).add(w3.gb.sub(0.5).mul(old.add(dusty).mul(0.05).add(0.05))).toVar(), turned = v => vec2(v.x.mul(vTurn.x).add(v.y.mul(vTurn.y)).mul(mir), v.y.mul(vTurn.x).sub(v.x.mul(vTurn.y))), q = turned(seen).toVar(), q0 = turned(vBall.xy.add(vec2(0, 0.04)).div(g).add(w3.gb.sub(0.5).mul(0.07)).toVar()).toVar(); // (q0: the same without its bends: the billows on a lobe lie there. Bent with its outline they were stretched into the grain of wood)
      const best = float(-9).toVar(), next = float(-9).toVar(), mid = vec2(0).toVar(), R = float(1).toVar(), all = float(0).toVar(), out = exp(t.mul(-20)).oneMinus().mul(0.28).add(0.72).add(old.mul(0.1)).toVar();
      const cap = step(0.5, Q.y).toVar(), wander = old.mul(-0.7).add(1).mul(cold.mul(-0.45).add(1)).mul(0.42), sway1 = w3.r.sub(0.5).mul(wander).toVar(), sway2 = w3.a.sub(0.5).mul(wander).toVar(); LOBES.forEach((ball, i) => { const [x, y, r, z] = ball.map((v, j) => mix(float(v), float(CAP[i][j]), cap)); // (the nearest lobe wins; next: how far behind it the second one lies; all: the outline of all of them, run together)
        const h1 = own.mul(5.3 + 2.7 * i).add(i * 0.41).fract(), h2 = own.mul(11.7 + 4.1 * i).add(i * 0.23).fract().toVar(), c = vec2(h1.sub(0.5).mul(0.18).add(x), h2.sub(0.5).mul(0.16).add(y)).mul(out).add(vec2(0, old.mul(y.add(0.5)).mul(0.16))).toVar(), rr = h2.mul(0.3).add(0.85).mul(old.mul(0.3).add(1)).mul(r).toVar();
        const d = q.sub(c).div(rr).toVar(), dd = dot(d, d).toVar(), h = select(dd.lessThan(1), sqrt(max(dd.oneMinus(), 0)), dd.oneMinus().mul(0.8)).mul(rr).add(z).add(sway1.mul(SWAY[i][0])).add(sway2.mul(SWAY[i][1])).toVar(), up = h.greaterThan(best).toVar();
        next.assign(select(up, best, max(next, h))); mid.assign(select(up, c, mid)); R.assign(select(up, rr, R)); best.assign(max(best, h)); all.addAssign(exp(sqrt(dd).oneMinus().mul(rr).mul(12)));
      });
      const d = q.sub(mid).div(R).toVar(), high = sqrt(clamp(dot(d, d), 0, 0.94).oneMinus()).toVar(), skin = q0.sub(mid).div(R).div(high.mul(0.6).add(0.4)).mul(pow(R, 0.6)).mul(smoothstep(0, 0.5, t).mul(-0.1).add(0.52)).add(mid.mul(3.7)).add(own.mul(5)).toVar(); // (the billows lie on the lobe like a skin, and well outwards on it)
      // bump: the billows on the lobes, small ones on the big ones; gap: how far this spot lies out of the fold between two lobes; pit: how much of the open sky it sees (the folds are as dark as they are deep)
      const b1 = backs.sample(skin).grad(s0.mul(dull.mul(2)), s1.mul(dull.mul(2))).toVar(), b2 = backs.sample(skin.mul(2.6).add(0.37)).grad(s0.mul(dull.mul(5)), s1.mul(dull.mul(5))).toVar(), b3 = backs.sample(skin.mul(5.3).add(vec2(0.71, 0.13))).grad(s0.mul(10.6), s1.mul(10.6)).toVar(), bump = mix(b1.r.mul(0.64).add(b2.r.mul(0.36)), b1.r.mul(0.4).add(b2.r.mul(0.34)).add(b3.r.mul(0.26)), dusty.mul(0.65).add(0.35)).toVar(), gap = max(best.sub(next), 0).toVar(), fold = smoothstep(0, 0.3, gap.add(bump.sub(0.4).mul(0.12))).toVar(), pit0 = fold.mul(0.74).add(0.26).mul(smoothstep(0.08, 0.85, bump).mul(0.7).add(0.3)).toVar(), pit = mix(pit0, fold.mul(0.5).add(0.5).mul(smoothstep(0.1, 0.72, bump).mul(0.72).add(0.28)), dusty).toVar(), flat_ = dusty.mul(-0.45).add(1).toVar();
      const n0 = d.mul(flat_).add(b1.gb.sub(0.5).mul(flat_.mul(2)).add(b2.gb.sub(0.5).mul(1.5)).add(b3.gb.sub(0.5).mul(dusty.mul(0.7).add(0.5))).mul(old.mul(-0.3).add(1))).mul(vec2(mir, 1)).toVar(), n = normalize(vec3(n0.x.mul(vTurn.x).sub(n0.y.mul(vTurn.y)), n0.x.mul(vTurn.y).add(n0.y.mul(vTurn.x)), high.mul(0.85).add(0.1))).toVar();
      // the heart, and what it does to the lobes: gold where they are near and turned to it, deep red where they are not
      const from = vec3(mir.mul(0.07), -0.26, 0.16).sub(vec3(seen, best.mul(0.6))).toVar(), far = length(from.xy).toVar(), face = dot(n, normalize(from)).toVar(), sx = seen.x.sub(mir.mul(0.07)).toVar(), sy = seen.y.add(0.24).toVar(), heart = exp(sx.mul(sx).mul(9).add(sy.mul(sy).mul(13)).negate()).mul(smoothstep(0.05, 0.22, t).oneMinus()).toVar(), dim = O.w.oneMinus();
      const burns = float(1.02).sub(far.mul(0.62)).add(face.mul(0.3)).add(bump.sub(0.5).mul(0.5)).sub(fold.oneMinus().mul(cool.mul(0.18).add(0.12))).mul(smoothstep(0, 0.16, t).mul(-0.3).add(1)).add(heart.mul(0.34)).add(C.z.mul(0.7)).sub(dim.mul(0.06));
      // soot closes over it from above and from the rim, lump by lump
      const line = t.mul(-4.6).add(0.86).sub(dim.mul(0.3)), crust = smoothstep(line.sub(0.2), line.add(0.2), seen.y.mul(0.8).add(w1.a.sub(0.5).mul(0.5)).add(bump.sub(0.5).mul(0.55)).add(fold.sub(0.5).mul(0.3)).add(far.sub(0.4).mul(0.3))).toVar();
      // what burns on then: two or three places deep between the lobes, low down, one far brighter than the rest (off the middle: two alike side by side were a pair of eyes); they light the flanks of the folds round them (glows)
      const sx1 = sx.add(select(own.lessThan(0.5), float(0.3), float(-0.3))), sy1 = sy.sub(0.1), hole = exp(sx1.mul(sx1).mul(3.4).add(sy1.mul(sy1).mul(6)).negate()).mul(smoothstep(0.24, 0.52, t).oneMinus()).mul(smoothstep(0.03, 0.12, t)).mul(cold.oneMinus()).toVar(), open = smoothstep(0.3, 0.62, w1.r.mul(0.55).add(w2.r.mul(0.45))).toVar(), lick = smoothstep(0.42, 0.7, w3.r.mul(0.55).add(b2.r.mul(0.45))), cleft = exp(gap.mul(gap).mul(-60)).mul(lick.mul(0.85).add(0.3)).mul(hole).mul(open), glows = exp(gap.mul(-6)).mul(hole).mul(open.mul(0.65).add(0.35)).mul(smoothstep(0.25, 0.85, bump).mul(0.53).add(0.07)).toVar(); // (fire in a crack, broken up by the billows; what it lights are their crowns. Smooth, both were a smear of orange silk over the smoke)
      const T = clamp(max(burns.mul(crust.oneMinus()), cleft), 0, 1.16).mul(cold.oneMinus()).toVar(), isHot = smoothstep(0.14, 0.4, T).toVar();
      // soot is dark: against a light ground the cloud is the darkest thing in the picture. A hard light on the lobes' side of the sun or the moon, blue from the sky above, black in the folds and underneath
      const sun = cameraViewMatrix.mul(vec4(SUN.dir, 0)).xyz.toVar(), upV = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz, sky = dot(n, upV).mul(0.5).add(0.5).toVar(), toSun = clamp(dot(n, sun).mul(0.85).add(0.15), 0, 1).toVar(), side = clamp(dot(normalize(vec3(seen, 0.55)), sun).mul(0.9).add(0.35), 0, 1), low = smoothstep(-0.75, 0.15, seen.y).oneMinus().mul(old.mul(-0.6).add(1)).mul(-0.5).add(1).toVar();
      const pale = lumOf(B.rgb).toVar(), body = B.rgb.mul(mix(float(1.05), float(0.9), smoothstep(0.05, 0.3, pale))).mul(old.mul(0.45).add(1)).toVar(), dusk = smoothstep(0.7, 1.9, SUN.col.y).oneMinus().toVar();
      const day = SUN.col.mul(shines).mul(toSun.mul(toSun.mul(0.7).add(0.3)).mul(side.mul(0.85).add(0.15)).mul(pit.mul(0.75).add(0.25)).mul(low).mul(1.75)).mul(vec3(1.08, 1, 0.9)).add(greyer(SUN.air, 0.7).mul(skyHere).mul(sky.mul(sky).mul(2.3).add(0.25)).mul(pit).mul(low).mul(dusk.mul(0.6).add(1))).add(litHere.mul(vec3(1.1, 0.96, 0.8)).mul(pit.mul(0.05).add(0.01)).mul(dusk.mul(1.5).add(1)));
      const soot0 = body.mul(day).add(lit_(dot(n.xy, vLampD.mul(1.3)), pit, lumOf(body)).mul(1.5)).toVar(), white = lumOf(soot0).toVar(), soot = soot0.mul(float(1).sub(max(white.sub(0.3), 0).mul(0.66).div(max(white, 1e-3)))); // (no smoke is as white as snow in the sun: its lit side ends below that, slowly)
      const warm = vec3(deep_(float(0.5)).mul(pow(clamp(face.mul(0.85).add(0.15), 1e-4, 1), 1.5)).mul(exp(far.mul(-2.1))).mul(pit).mul(smoothstep(0.12, 0.6, t).oneMinus()).mul(cold.oneMinus()).mul(0.9).add(vec3(0.95, 0.36, 0.09).mul(Q.z.mul(smoothstep(0, 0.45, O.z).oneMinus()).mul(pow(clamp(n.y.mul(-0.62).sub(seen.y.mul(0.5)).add(0.1), 1e-4, 1), 1.4)).mul(pit).mul(0.6))).add(vec3(1.1, 0.29, 0.036).mul(glows))).toVar(); // (Q.z: what burns below it)
      const col = mix(soot.mul(smoothstep(0.02, 0.16, T).mul(-0.7).add(1)).mul(min(glows.mul(1.3), 1).mul(-0.7).add(1)).add(warm), max(deep_(T), warm), isHot); // (max: no dark line round what glows; the smoke beside it is scorched dark: orange on white smoke was raw flesh)
      // how solid: its outline is round billows, small ones on the big ones; then the wind and the cold tear it open from its edge inwards. A flame ends in a clean edge, smoke never does
      const rim = all.max(1e-6).log().div(12).add(bump.sub(0.62).mul(old.mul(0.1).add(0.24))).add(w2.a.sub(0.5).mul(gone).mul(0.6)).add(w3.a.sub(0.5).mul(old.mul(0.16).add(gone.mul(0.3)))).sub(gone.mul(0.3)).sub(old.mul(0.04)).toVar();
      const thick = max(exp(rim.max(0).mul(mix(mix(float(34), float(20), cool), float(5), old).mul(dusty.mul(-0.62).add(1))).negate()).oneMinus().mul(gone.mul(-0.4).add(1)), smoothstep(0, 0.05, rim).mul(isHot).mul(gone.oneMinus())).mul(smoothstep(0.9, 1.02, max(abs(vBall.z), abs(vBall.w))).oneMinus()).mul(B.w).toVar();
      const left = float(1).toVar(), solid = veil_(thick.mul(near.mul(0.8).add(0.2)), isHot, w3.a.mul(0.6).add(w2.a.mul(0.4)), clamp(float(1.12).sub(length(seen.add(vec2(0, 0.12))).mul(1.1)).add(fold.sub(0.5).mul(0.2)), 0.01, 1), left).toVar();
      hide.mulAssign(left); return vec4(mix(col, vMistC, vMist.mul(isHot.mul(0.85).oneMinus())).mul(left.mul(0.88).add(0.12)), solid); // (before whoever stands in it only an eighth of its light is left: a quarter was an orange pane over them)
    };
    // a fire that burns on: films of real flames (films.json fireL, fireB, fireO), four of them side by side, each at a moment, of a height and with a lean of its own, in one bed as wide
    // as the card; W: how wide for its height. As it dies it sinks into its bed, from the tips down
    const burn_ = ({ own, near, u0, u1, spot, s0, s1, hide }) => {
      const W = clamp(abs(C.y), 0.3, 4).toVar(), r1 = rolls.sample(spot).grad(s0, s1).toVar(), r2 = rolls.sample(spot.mul(2.3).add(0.37)).grad(s0.mul(2.3), s1.mul(2.3)).toVar(), r3 = rolls.sample(spot.mul(6.1).add(0.71)).grad(s0.mul(6.1), s1.mul(6.1)).toVar(), v = uv().y.toVar(), side = abs(uv().x.mul(2).sub(1)).toVar();
      const x = uv().x.sub(0.5).mul(W).add(r1.a.sub(0.5).mul(0.2).add(r2.a.sub(0.5).mul(0.07)).mul(v.mul(0.9).add(0.1))).toVar(), y = v.add(r2.r.sub(0.5).mul(0.05).mul(v)).toVar();
      const cols = floor(E.z).toVar(), n = E.z.sub(cols).mul(100).add(0.5).floor().toVar(), shape = E.x.div(E.y).div(1.5).toVar(), low = smoothstep(0, 0.9, C.w).toVar(), wd = clamp(W.mul(0.8), 1, 1.5).toVar(); // (shape: a cell's width for its height, 1.5: the pages are 2 wide and 3 high; wd: in a wide bed they are a little broader, so that they join. Any more and they were flat rags)
      // under the licks lies a bed of fire that joins them and hugs what burns, its crest never still
      const ridge = rolls.sample(vec2(x.mul(0.55).add(own.mul(5.1)), now.mul(0.21).add(own.mul(2.7)))).level(1).toVar(), env = side.mul(side).mul(side).oneMinus().max(0).toVar(), bed = smoothstep(0, 0.17, ridge.r.mul(0.2).add(ridge.a.mul(0.1)).add(0.06).mul(env).mul(low.mul(0.5).oneMinus()).sub(y)).mul(smoothstep(0.7, 1.5, W)).toVar();
      const T = bed.mul(ridge.r.mul(0.25).add(0.56)).toVar(), S = bed.toVar();
      for (let i = 0; i < 5; i++) {
        const h = own.mul(5.3 + 2.7 * i).add(i * 0.41).fract().toVar(), h2 = own.mul(11.7 + 4.1 * i).add(i * 0.23).fract().toVar(), high = mix(float(1), (i ? h2.mul(h2).mul(0.8).add(0.24) : h2.mul(0.25).add(0.75)).mul([1, 0.86, 0.8, 0.56, 0.52][i]), min(W, 1)).mul(low.mul(0.62).oneMinus()).toVar(), wide = shape.mul(high).mul(h.mul(0.5).add(0.95)).mul(wd).toVar();
        const room = i ? smoothstep([0, 0.6, 0.85, 1.2, 1.5][i], [0, 0.9, 1.15, 1.5, 1.8][i], W) : float(1), c = float([0.02, -0.2, 0.22, -0.36, 0.37][i]).add(h.sub(0.5).mul(0.22)).mul(max(W.sub(shape.mul(0.6).mul(wd)), 0)), q = x.sub(c).div(wide).mul(h2.sub(0.5).sign()).add(0.5).toVar(), up = y.div(high).toVar(), at = clamp(vec2(q, up.oneMinus()), 0.01, 0.99).mul(E.xy).toVar();
        const f = mod(now.mul(O.y).mul(h.mul(0.35).add(0.85)).add(h2.mul(n)), n).toVar(), a = floor(f).toVar(), b = mod(a.add(1), n).toVar(), corner = k => D.xy.add(vec2(mod(k, cols).mul(D.z), floor(k.div(cols).add(0.001)).mul(D.w))), k = vec2(W.div(wide), float(1).div(high)).mul(E.xy).toVar(), e0 = u0.mul(k), e1 = u1.mul(k);
        const t = mix(this.reel.sample(corner(a).add(at)).grad(e0, e1), this.reel.sample(corner(b).add(at)).grad(e0, e1), f.sub(a)).toVar(), inIt = smoothstep(0.38, 0.5, abs(q.sub(0.5)).add(r1.r.sub(0.5).mul(0.12))).oneMinus().mul(smoothstep(0.55, 0.97, up.add(r2.a.sub(0.5).mul(0.5))).oneMinus()).toVar(); // (its tips are torn: the films' own reach their cell's edge)
        inIt.mulAssign(room); T.assign(max(T.mul(smoothstep(0.1, 0.6, t.b.mul(inIt)).mul(0.45).oneMinus()), t.r.mul(inIt))); S.assign(S.add(t.b.mul(inIt).mul(S.oneMinus()))); // (room: only as many as fit side by side, and one dulls what burns behind it: five in one place were a yellow cloth)
      }
      // (hot where the film is hot, hottest low in the thick of it, orange above, dull red at the tips, that end in brown smoke; the folds of the roll break up its wide pale heart)
      const heat = min(pow(max(T, 1e-4), 1.9).mul(1.12).add(C.z.mul(0.7)).add(smoothstep(0.02, 0.4, v).oneMinus().mul(0.24).mul(T)).sub(v.mul(0.3)).add(r2.r.sub(0.5).mul(0.5).add(r3.r.sub(0.5).mul(0.4)).mul(T)), smoothstep(0.55, 0.05, side).mul(smoothstep(0.5, 0.12, v)).mul(0.22).add(0.68)).toVar(), foot = smoothstep(0, 0.16, v.sub(side.mul(side).mul(0.14)).add(r2.a.sub(0.6).mul(0.16)).add(r1.r.sub(0.55).mul(0.2))).mul(smoothstep(0, 0.05, v)), rim = smoothstep(0.86, 1, side).oneMinus(), fire = smoothstep(0.1, 0.4, heat).toVar();
      const fume = AIR.lit.mul(vec3(0.07, 0.058, 0.05)).mul(r1.r.mul(0.7).add(0.5)); hide.assign(mix(float(0.6), smoothstep(0.24, 0.62, heat).mul(0.62).add(0.3), fire)); // (its rim shines and hides little: no dark line round a flame)
      return vec4(mix(mix(fume, deep_(heat).mul(1.12), fire), vMistC, vMist.mul(0.15)), smoothstep(0.04, 0.5, S.sub(low.mul(0.25))).mul(mix(smoothstep(0.3, 0.8, v).mul(0.4), float(1), fire)).mul(foot).mul(rim).mul(near.mul(0.6).add(0.4)).mul(B.w));
    };
    m.colorNode = Fn(() => {
      if (grid) hung = grid.sample(screenUV).level(0).toVar();
      const kind = floor(Q.x.mul(0.5)).toVar(), own = Q.x.sub(kind.mul(2)).toVar(), u0 = dFdx(uv()).toVar(), u1 = dFdy(uv()).toVar(), tongue = step(1.5, kind).mul(step(kind, 2.5)).add(step(7.5, kind)), blast = step(0.5, kind).mul(step(kind, 1.5));
      // the relief under this spot: it lies on the card, turns with it and wells up slowly in it (in a flame it races up)
      const wide = vec2(vBall.z.mul(clamp(abs(C.y), 0.5, 5)), vBall.w), spot = mix(wide.mul(mix(float(0.27), float(0.4), blast)).sub(vec2(0, now.mul(mix(float(0.022), float(0.09), blast)))), vec2(uv().x.mul(2).sub(1).mul(0.12).mul(clamp(abs(C.y), 0.5, 3.6)), uv().y.mul(0.24).sub(now.mul(0.38))), tongue).add(vec2(own.mul(7.31), own.mul(3.17))).toVar();
      const s0 = dFdx(spot).toVar(), s1 = dFdy(spot).toVar(), step1 = max(length(u0.mul(E.xy).mul(size)), length(u1.mul(E.xy).mul(size))).toVar();
      const near = smoothstep(0, 1, behind().sub(vDist).div(flat ? 3 : A.w.mul(0.12).max(0.8))).toVar(); // (eaten away where it meets the ground)
      const out = vec4(0).toVar(), hide = float(1).toVar(), P = { kind, own, near, u0, u1, spot, s0, s1, step1, hide }; // (hide: how much of what a spot shows also covers what is behind it)
      (flat ? If(kind.lessThan(0.5), () => { out.assign(body_(P)); }).ElseIf(kind.lessThan(1.5), () => { out.assign(scorch_(P)); }) : If(kind.lessThan(1.5), () => { out.assign(body_(P)); })).ElseIf(kind.greaterThan(7.5), () => { out.assign(burn_(P)); }).ElseIf(tongue.greaterThan(0.5), () => { out.assign(flame_(P)); }).ElseIf(kind.greaterThan(4.5).and(kind.lessThan(5.5)).and(G.w.greaterThanEqual(0)), () => { out.assign(ball_(P)); }).ElseIf(kind.greaterThan(4.5), () => { out.assign(film_(P)); }).Else(() => { out.assign(drawn_(P)); });
      const seen = clamp(out.w, 0, 1).toVar(); return select(dot(out, vec4(1)).lessThan(1e4), vec4(out.rgb.mul(seen), seen.mul(hide)), vec4(0)); // (what is no number stays out of the picture: the glow would spread it)
    })();
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = flat ? 4 : 5; this.mesh.visible = false; scene.add(this.mesh);
    this.use({ tex: o.standIn, w: 64, h: 64, sheets: {} });
  }
  use(art) { this.art = art; this.tex.value = art.tex; this.size.value.set(art.w, art.h); this.cells = this.names.map(k => this.cellOf(k)); }
  play(reel) { this.films = reel; this.reel.value = reel.tex; this.cells = this.names.map(k => this.cellOf(k)); }
  cellOf(k) {
    const a = /^(film|fire)/.test(k) && this.films || this.art, q = a.sheets[k] && { dx: a.sheets[k].w, dy: a.sheets[k].h, ...a.sheets[k] }; return q ? { u: q.x / a.w, v: q.y / a.h, du: q.dx / a.w, dv: q.dy / a.h, w: q.w / a.w, h: q.h / a.h, cols: q.cols, n: q.n, asp: q.w / q.h, p: /^film[ABC]/.test(k) ? 0.64 : 0.74 } : { u: 0, v: 0, du: 0, dv: 0, w: 1, h: 1, cols: 1, n: 1, asp: 1, p: 0.74 };
  }
  id(k) { let i = this.names.indexOf(k); if (i < 0) { i = this.names.length; this.names.push(k); this.kinds.push(KIND(k)); this.cells.push(this.cellOf(k)); this.small.push(!/puff|smoke|ring|flame|film|fire/.test(k)); } return i; } // (small: a flash, a spark, a trace; smoke grows less, it would hide who fights, and so does a flame: it was a candle as high as a tree)
  // o: sheet; x, y, z; vx, vy, vz; life; s0, s1 (its height, from and to; grows fast, then slows); a (alpha); cut [from, to]
  // (0.32 whole .. 1.05 gone) once `hold` of its life is over; heat [from, to] added to the sheet's; c0, c1 the lit colour of its
  // smoke (linear); rot, spin, drag, grav (negative: rises), wind, gy (the ground it bounces on), asp (stretches it sideways),
  // ax, ay (0.5: hangs on its left edge / stands on its foot), pull (how far in front of its point it is drawn, in heights),
  // ramp (RAMP), shade (the shadow side's share of the lit colour); fps: loops at that rate, 0: one frame picked for good
  // (frame, or any), left out: plays once over its life (from `frame` on); dir [x, y, z]: points that way on the screen; delay; fade (0: whole to the
  // last shred .. 1: thinner and thinner from `hold` on, until it is clear); lie [x, y, z]: a stretch of a trail, lying that way however
  // it drifts, and as long as it was laid (asp x s0) while it swells; of [x, y, z]: the side of its cloud it stands on (one long at most):
  // the puffs of one cloud are then lit as one body, not each as a ball; crew: which fire it belongs to (rank): one that does not lead is smaller, duller, sooner over
  add(o) {
    if (!(Math.abs(o.x + o.y + o.z) + o.life + o.s0 < 1e6)) return -1; // (a spot that is no number would upset the sort)
    const sheet = o.sheet || 'puff', frame = o.frame, h0 = o.heat ? o.heat[0] : 0, h1 = o.heat ? o.heat[1] : 0;
    const p = this.p; let i = this.n;
    if (i < this.cap) this.n++;
    else for (let q = 0, most = -1e9; q < 8; q++) { // (full, as in every big battle: of a few picked by chance the one nearest its end makes room, a small one before a big one)
      const c = (Math.random() * this.cap) | 0, k = c * STRIDE, over = p[k + N.age] / p[k + N.life] - p[k + N.s1] * 0.015; if (over > most) { most = over; i = c; }
    }
    const j = i * STRIDE, id = this.id(sheet), cl = this.cells[id], c0 = o.c0 || WHITE, c1 = o.c1 || c0, once = o.fps == null;
    p[j] = o.x; p[j + 1] = o.y; p[j + 2] = o.z; p[j + N.life] = o.life; p[j + N.age] = o.delay ? -o.delay : 0;
    p[j + N.vx] = o.vx || 0; p[j + N.vy] = o.vy || 0; p[j + N.vz] = o.vz || 0; p[j + N.dir] = 0;
    if (o.dir) { p[j + N.dir] = 1; p[j + N.vx] = o.dir[0]; p[j + N.vy] = o.dir[1]; p[j + N.vz] = o.dir[2]; } // (a card with a direction keeps it in place of its speed: it stays put)
    if (o.along) p[j + N.dir] = 2; // (points along its flight)
    if (o.lie) { p[j + N.dir] = 3; p[j + N.lx] = o.lie[0]; p[j + N.ly] = o.lie[1]; p[j + N.lz] = o.lie[2]; }
    p[j + N.s0] = o.s0; p[j + N.s1] = o.s1 != null ? o.s1 : o.s0; p[j + N.a] = o.a != null ? o.a : 1;
    p[j + N.cut0] = o.cut ? o.cut[0] : 0.32; p[j + N.cut1] = o.cut ? o.cut[1] : 1.05; p[j + N.hold] = o.hold != null ? o.hold : 0.4;
    p[j + N.h0] = h0; p[j + N.h1] = h1;
    p[j + N.r0] = c0[0]; p[j + N.g0] = c0[1]; p[j + N.b0] = c0[2]; p[j + N.r1] = c1[0]; p[j + N.g1] = c1[1]; p[j + N.b1] = c1[2];
    p[j + N.rot] = o.rot != null ? o.rot : 0; p[j + N.spin] = o.spin || 0; p[j + N.drag] = o.drag || 0; p[j + N.grav] = o.grav || 0; p[j + N.wind] = o.wind || 0; p[j + N.gy] = o.gy != null ? o.gy : -1e9;
    p[j + N.asp] = o.asp != null ? o.asp : 1; p[j + N.ax] = o.ax || 0; p[j + N.ay] = o.ay || 0; p[j + N.pull] = o.pull != null ? o.pull : 0.15; p[j + N.ramp] = o.ramp || 0; p[j + N.shade] = o.shade != null ? o.shade : 0.42;
    if (this.kinds[id] === 2 || this.kinds[id] === 6 || this.kinds[id] === 8) { const q = o.axis; p[j + N.lx] = q ? q[0] : 0; p[j + N.ly] = q ? q[1] : 0; p[j + N.lz] = q ? q[2] : 0; } // (axis: the way its bed runs over the ground, one long)
    p[j + N.kind] = this.kinds[id]; p[j + N.ox] = o.of ? o.of[0] : 0; p[j + N.oy] = o.of ? o.of[1] : 0; p[j + N.oz] = o.of ? o.of[2] : 0; p[j + N.lot] = Math.random() * 0.96 + 0.02;
    p[j + N.sheet] = id; p[j + N.f0] = frame != null ? frame : once ? 0 : (Math.random() * 1e4) | 0; p[j + N.fps] = once ? -1 : o.fps; p[j + N.ease] = o.ease != null ? o.ease : 2; p[j + N.fade] = o.fade || 0; p[j + N.keep] = o.keep || 0; p[j + N.thin] = 1; p[j + N.crew] = o.crew || 0;
    if (cl.n > 1 && frame == null && !once) p[j + N.f0] %= cl.n;
    return i;
  }
  step(dt, cam, wind) {
    this.now.value = (this.now.value + dt) % 1000;
    const p = this.p, e = cam.matrixWorldInverse.elements, e0 = e[0], e1 = e[1], e2 = e[2], e4 = e[4], e5 = e[5], e6 = e[6], e8 = e[8], e9 = e[9], e10 = e[10], e12 = e[12], e13 = e[13], e14 = e[14], key = this.key, who = this.who, half = this.half, order = this.order, rank = this.rank, calm = !AIR.blows.value;
    const reach = cam.matrixWorld.elements[13] / Math.max(0.35, e6), V = this.veil, P0 = cam.projectionMatrix.elements[0], P5 = cam.projectionMatrix.elements[5]; // how far the camera is from the ground it looks at
    let live = 0, low = Infinity;
    for (let i = 0; i < this.n; i++) {
      const j = i * STRIDE; p[j + N.age] += dt * (1 + (1 - p[j + N.thin]) * 0.8) * (p[j + N.kind] === 5 ? 1.45 - 0.45 * rank[p[j + N.crew]] : 1); const age = p[j + N.age]; // (smoke that hangs where too much hangs already goes sooner)
      if (age >= p[j + N.life]) { const L = --this.n; if (i !== L) p.copyWithin(j, L * STRIDE, (L + 1) * STRIDE); i--; continue; }
      if (age < 0) continue; // not yet
      if (p[j + N.dir] !== 1) {
        const dr = Math.max(0, 1 - p[j + N.drag] * dt), wd = p[j + N.wind], wk = wd && wd * dt * (calm ? 1 : 1 + gustOf(p[j], p[j + 2]) * 2.2); // (a gust sweeps along only what it passes over)
        p[j + 3] *= dr; p[j + 4] = p[j + 4] * dr - p[j + N.grav] * dt; p[j + 5] *= dr;
        p[j] += p[j + 3] * dt + wind[0] * wk; p[j + 1] += p[j + 4] * dt; p[j + 2] += p[j + 5] * dt + wind[1] * wk;
        if (p[j + 1] < p[j + N.gy]) { p[j + 1] = p[j + N.gy]; p[j + 4] *= -0.25; p[j + 3] *= 0.6; p[j + 5] *= 0.6; }
      }
      p[j + N.rot] += p[j + N.spin] * dt;
      const d = Math.round((e2 * p[j] + e6 * p[j + 1] + e10 * p[j + 2] + e14 + p[j + N.pull] * p[j + N.s0]) * 16); if (d < low) low = d; key[live] = d; who[live++] = i;
    }
    // far ones first (they cover each other): sorted by their depth digit by digit, twice eleven bits, a tenth of the time of comparing them
    // all. Two at the same depth stay in the order they lie in, so they never change places from picture to picture
    LOWER.fill(0); UPPER.fill(0); for (let w = 0; w < live; w++) { const v = key[w] = Math.min(key[w] - low, 4194303); LOWER[v & 2047]++; UPPER[v >> 11]++; }
    for (let b = 0, l = 0, u = 0; b < 2048; b++) { const m = LOWER[b], q = UPPER[b]; LOWER[b] = l; UPPER[b] = u; l += m; u += q; }
    for (let w = 0; w < live; w++) half[LOWER[key[w] & 2047]++] = w;
    for (let w = 0; w < live; w++) { const q = half[w]; order[UPPER[key[q] >> 11]++] = who[q]; }
    const a = this.buf.array, cells = this.cells, small = this.small, k0 = LARGE.k, flat = this.flat;
    for (let w = 0; w < live; w++) {
      const j = order[w] * STRIDE, k = w * OUT, age = p[j + N.age], t = age / p[j + N.life], sh = p[j + N.sheet], cl = cells[sh], X = p[j], Y = p[j + 1], Z = p[j + 2], b0 = p[j + N.s0], ease = p[j + N.ease], kind = p[j + N.kind], lead = rank[p[j + N.crew]], column = kind === 6, fire = kind === 8, tongue = kind === 2 || fire || column;
      const g = ease === 1 ? t : ease === 2 ? 1 - (1 - t) * (1 - t) : 1 - Math.pow(1 - t, ease), s0 = b0 + (p[j + N.s1] - b0) * g, more = k0 / (1 + s0 * s0 / 484), sz = s0 * (1 + (small[sh] ? more : more * 0.3)) * (lead === 1 ? 1 : kind === 5 ? 0.84 + 0.16 * lead : fire ? 0.68 + 0.32 * lead : column ? 0.62 + 0.38 * lead : 1); // (more: large())
      const r0 = p[j + N.r0], g0 = p[j + N.g0], c0 = p[j + N.b0]; let al = p[j + N.a], high = sz;
      // a trail that hangs right before the eye would cover half the battle: a card goes clear from two fifths of the way to the ground on
      const eye = -(e2 * X + e6 * Y + e10 * Z + e14), far = flat ? 1 : Math.max(0, (eye / reach - 0.15) * 4);
      if (far < 1) { al *= far * far * (3 - 2 * far); if (!far) high = 0; }
      const dir = p[j + N.dir], lies = dir === 3; let rot = p[j + N.rot], asp = p[j + N.asp] * (tongue && !column ? 1 : cl.asp), tilt = p[j + N.ox];
      if (dir) { // turned to where it points as the camera sees it, and foreshortened
        // (what flies toward the eye or away from it also slides out from or in to the middle of the picture: m)
        const v = j + (lies ? N.lx : N.vx), x = p[v], y = p[v + 1], z = p[v + 2], L = Math.sqrt(x * x + y * y + z * z) || 1, m = (e2 * x + e6 * y + e10 * z) / Math.max(5, eye);
        const sx = e0 * x + e4 * y + e8 * z + (e0 * X + e4 * Y + e8 * Z + e12) * m, sy = e1 * x + e5 * y + e9 * z + (e1 * X + e5 * Y + e9 * Z + e13) * m;
        // (2.5: more than anything inside the picture needs. Without it a piece of a trail beside the camera, outside the picture, came out
        // a hundred times too long and lay across the whole screen as a flat pale band)
        rot += Math.atan2(sy, sx); asp *= Math.min(2.5, Math.max(0.35, Math.sqrt(sx * sx + sy * sy) / L));
        if (lies) asp = Math.sign(asp) * Math.max(1, Math.abs(asp) * 1.45 * b0 / sz); // (1.45: its ends are thin smoke, they run into the next stretch)
      }
      if (tongue) {
        rot -= Math.max(-0.7, Math.min(0.7, (e0 * wind[0] + e8 * wind[1]) * (column ? 0.085 : 0.028) * (calm ? 1 : 1 + gustOf(X, Z) * (column ? 0.8 : 1.6)))); // (it leans with the wind, its foot stays where it burns)
        const x = p[j + N.lx], z = p[j + N.lz]; if (x || z) { const y = p[j + N.ly], sx = e0 * x + e4 * y + e8 * z, sy = e1 * x + e5 * y + e9 * z; asp *= Math.max(0.55, Math.sqrt(sx * sx + sy * sy)); tilt = Math.max(-0.6, Math.min(0.6, sy / (Math.abs(sx) < 0.25 ? 0.25 * (sx < 0 ? -1 : 1) : sx))); }
      }
      const h = p[j + N.hold], q = t <= h ? 0 : (t - h) / (1 - h), fade = p[j + N.fade]; if (fade) al *= 1 - fade * q * (2 - q);
      // right before the eye a puff would fill the whole picture (the smoke of a shell whose arc passes the camera): it thins out there
      const clear = Math.max(55, sz * 0.9); if (eye < clear) al *= Math.max(0, (eye / clear - 0.3) / 0.7);
      if (kind === 2 || fire) al *= Math.min(1, t * 7); if (column) al *= Math.min(1, t * 3.4); // (a flame comes up, it does not pop up)
      const cut0 = p[j + N.cut0], h0 = p[j + N.h0]; let heat = h0 + (p[j + N.h1] - h0) * t, cut = cut0 + (p[j + N.cut1] - cut0) * q;
      const fps = p[j + N.fps], first = p[j + N.f0], n = cl.n; let f0 = 0, f1 = 0, fr = 0;
      if (n > 1) { fr = fps < 0 ? first + (n - 1 - first) * (kind >= 5 ? Math.pow(t, cl.p) : kind === 1 ? Math.pow(t, 0.7) : played(t)) : fps > 0 ? (first + age * fps) % n : first % n; f0 = Math.floor(fr); f1 = fps < 0 ? Math.min(n - 1, f0 + 1) : fps > 0 ? (f0 + 1) % n : f0; }
      const young = kind === 5 || kind === 7 || kind === 1 ? Math.max(0, 1 - t / 0.46) : 0, keep = Math.max(Math.min(1, p[j + N.keep] * (kind === 5 ? 1 - 0.75 * Math.min(1, Math.max(0, (t - 0.2) / 0.35)) : 1)), Math.min(1, young * 1.6)); // (the leading blast is spared while it burns; its smoke later is thinned like any other; only what keeps more than 1 stands, the cloud of a great strike)
      if (fire) heat -= 0.16 * (1 - lead); else if (column) al *= 0.35 + 0.65 * lead;
      if (V && !fire && kind !== 2 && kind !== 3 && kind !== 4 && al > 0.02 && eye > 5) { // (smoke: how thick it lies on which cells of the picture, and how much of it that leaves)
        const x = (e0 * X + e4 * Y + e8 * Z + e12) * P0 / eye, y = (e1 * X + e5 * Y + e9 * Z + e13 + p[j + N.ay] * sz) * P5 / eye, hx = sz * Math.abs(asp) * 0.38 * P0 / eye, hy = sz * 0.38 * P5 / eye; // (it fills three quarters of its card)
        if (Math.abs(x) < 1 + hx && Math.abs(y) < 1 + hy) {
          V.lay(x, y, hx, hy, al * (1 - 0.7 * q) * 2.6 * (kind === 0 ? 0.8 : 1 - 0.55 * young));
          const left = 1 - (1 - V.at(x, y, hx, hy)) * (1 - keep); p[j + N.thin] += (left - p[j + N.thin]) * Math.min(1, dt * 4 + (age < 0.1 ? 1 : 0)); const u = p[j + N.thin]; al *= 0.45 + 0.55 * u; cut += (1 - u) * (kind === 0 ? 0.22 : 0.3); // (the old go first: they tear open and thin out)
        }
      }
      a[k] = X; a[k + 1] = Y; a[k + 2] = Z; a[k + 3] = high; a[k + 4] = r0 + (p[j + N.r1] - r0) * t; a[k + 5] = g0 + (p[j + N.g1] - g0) * t; a[k + 6] = c0 + (p[j + N.b1] - c0) * t; a[k + 7] = al;
      a[k + 8] = rot; a[k + 9] = asp; a[k + 10] = heat; a[k + 11] = cut;
      if (fire) { a[k + 12] = cl.u; a[k + 13] = cl.v; a[k + 14] = cl.du; a[k + 15] = cl.dv; a[k + 18] = cl.cols + n / 100; }
      else { a[k + 12] = cl.u + (f0 % cl.cols) * cl.du; a[k + 13] = cl.v + Math.floor(f0 / cl.cols) * cl.dv; a[k + 14] = cl.u + (f1 % cl.cols) * cl.du; a[k + 15] = cl.v + Math.floor(f1 / cl.cols) * cl.dv; a[k + 18] = fr - f0; }
      a[k + 16] = cl.w; a[k + 17] = cl.h; a[k + 19] = (p[j + N.ramp] + 0.5) / (ROWS.length * 2);
      a[k + 20] = p[j + N.ax]; a[k + 21] = p[j + N.ay]; a[k + 22] = p[j + N.pull] * sz; a[k + 23] = p[j + N.shade];
      a[k + 24] = kind * 2 + p[j + N.lot]; a[k + 25] = tilt; a[k + 26] = p[j + N.oy]; a[k + 27] = p[j + N.oz];
      a[k + 28] = keep; a[k + 29] = fps > 0 ? fps : 15; a[k + 30] = t; a[k + 31] = lead;
    }
    if (V) V.end(dt, cam);
    this.mesh.geometry.instanceCount = live; this.mesh.visible = live > 0;
    if (live) { this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, live * OUT); this.buf.needsUpdate = true; }
  }
  clear() { this.n = 0; this.mesh.geometry.instanceCount = 0; this.mesh.visible = false; }
}
const WHITE = [1, 1, 1];
let shared = null;
// the standing and the lying cards, sharing one sheet (loaded in the background from url)
export function createToon(scene, url) {
  if (!shared) { const r = roll(); shared = { standIn: standIn(), ramp: rampTexture(), roll: r, back: billow(r) }; }
  const up = new Toon(scene, 2600, shared), flat = new Toon(scene, 300, { ...shared, flat: true }), T = { up, flat, ready: false };
  let half = null; // (the films: half as wide and high on the two lowest graphics levels)
  T.reel = small => {
    if (!url || half === small) return; const had = up.films; half = small;
    loadFilms(new URL('films.json', url).href, small).then(reel => { if (half !== small) return; up.play(reel); flat.play(reel); T.films = true; if (had && had !== reel) had.tex.dispose(); }).catch(e => console.warn('films', e && e.message || e));
  };
  T.loading = url ? loadSheet(url).then(art => { up.use(art); flat.use(art); T.ready = true; }).catch(e => console.warn('effects sheet', e && e.message || e)) : Promise.resolve();
  return T;
}
