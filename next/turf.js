// The ground as the stage of a battle. From where a battle is watched the meadow was a blurred green-brown wash (a reviewer who saw our
// fights beside Legion TD 2's, not told which was whose, GEP 2026-12-26). Here it gets:
//   - painted patterns that stay sharp at that distance: tufts of grass, earth with clods and ruts, wind-blown snow, cracked badland.
//     Four pictures in the four channels of one texture, drawn when the game starts; the one that suits the ground's own colour (land,
//     field, yard) shades it, laid twice at two sizes and angles, so no tile is seen beside itself. Lush and bare grass meet in crisp,
//     tufted edges instead of a soft fade.
//   - wear: where armies walk, the ground wears. Trails run out from the bases, and the field where they meet is churned to mud. A coarse
//     map of the lane (a cell every 4 px) that the units you see tread down; a match that is loaded half-way (a reconnect, a snapshot)
//     starts with the trails its age would have left.
// View only: the sim knows nothing of it.
import * as THREE from 'three/webgpu';
import { texture, attribute, normalWorld, vec2, vec3, vec4, dFdx, dFdy, float, mix, smoothstep, dot, max, min, clamp, uniform } from 'three/tsl';
import { SUN } from './sky.js';
import { rng } from './kit.js';

const N = 1024, SIZE = 150, K = N / SIZE; // the picture's pixels, the ground it covers (px of the lane), pixels a px
const CELL = 4, TREAD_T = 0.2; // the wear map's cells; seconds between two treads
const clamp1 = v => v < 0 ? 0 : v > 1 ? 1 : v;

// ---------------------------------------------------------------- the patterns (grey 128 = the ground's own colour; darker, paler)
function canvas() { const c = document.createElement('canvas'); c.width = c.height = N; const t = c.getContext('2d', { willReadFrequently: true }); t.fillStyle = '#808080'; t.fillRect(0, 0, N, N); return t; }
// draws f at x, y and again across every edge it reaches over, so the picture tiles
function wrap(t, x, y, r, f) {
  for (const ox of [0, x < r ? N : x > N - r ? -N : null]) for (const oy of [0, y < r ? N : y > N - r ? -N : null]) { if (ox === null || oy === null) continue; t.save(); t.translate(x + ox, y + oy); f(t); t.restore(); }
}
const grey = (v, a) => `rgba(${v | 0},${v | 0},${v | 0},${a})`;
function blots(t, R, n, r0, r1, a) { // soft light and dark swathes
  for (let i = 0; i < n; i++) { const r = (r0 + R() * (r1 - r0)) * K, v = R() < 0.5 ? 0 : 255, k = a * (0.4 + 0.6 * R()); wrap(t, R() * N, R() * N, r, t => { const g = t.createRadialGradient(0, 0, 0, 0, 0, r); g.addColorStop(0, grey(v, k)); g.addColorStop(1, grey(v, 0)); t.fillStyle = g; t.fillRect(-r, -r, r * 2, r * 2); }); }
}
function clods(t, R, n, s0, s1) { // pebbles and clods, lit from the upper left, each with its shadow
  for (let i = 0; i < n; i++) {
    const s = (s0 + R() * R() * (s1 - s0)) * K, v = 118 + R() * 84, p = Array.from({ length: 7 }, (_, j) => { const a = j / 7 * 6.283, q = s * (0.72 + R() * 0.42); return [Math.cos(a) * q, Math.sin(a) * q * 0.74]; });
    const shape = (t, x, y, k) => { t.beginPath(); p.forEach(([a, b], j) => t[j ? 'lineTo' : 'moveTo'](a * k + x, b * k + y)); t.closePath(); t.fill(); };
    wrap(t, R() * N, R() * N, s * 2, t => { t.fillStyle = 'rgba(0,0,0,.42)'; shape(t, s * 0.24, s * 0.34, 1.08); t.fillStyle = grey(v * 0.72, 1); shape(t, 0, 0, 1); t.fillStyle = grey(v, 1); shape(t, -s * 0.12, -s * 0.15, 0.72); });
  }
}
function grass(R) {
  const t = canvas(); blots(t, R, 150, 5, 18, 0.2);
  const T = Array.from({ length: 4200 }, () => [R() * N, R() * N]).sort((a, b) => a[1] - b[1]); // (the nearer tufts stand before the farther)
  for (const [x, y] of T) {
    const s = (1.5 + R() * R() * 3.4) * K, v = 84 + R() * 78, n = 5 + (R() * 4 | 0), B = Array.from({ length: n }, (_, i) => [((i + 0.5) / n - 0.5) * 2 + (R() - 0.5) * 0.4, 0.62 + R() * 0.5, 0.75 + R() * 0.5]);
    wrap(t, x, y, s * 1.3, t => {
      t.fillStyle = 'rgba(0,0,0,.2)'; t.beginPath(); t.ellipse(0, s * 0.05, s * 0.62, s * 0.24, 0, 0, 7); t.fill();
      for (const [a, l, b] of B) {
        const tx = a * s * 0.72, ty = -l * s * (1 - Math.abs(a) * 0.34), w = s * 0.13;
        t.fillStyle = grey(v * b * 0.66, 0.95); t.beginPath(); t.moveTo(a * s * 0.2 - w, 0); t.quadraticCurveTo(a * s * 0.3 - w * 0.6, ty * 0.6, tx, ty); t.quadraticCurveTo(a * s * 0.3 + w * 1.2, ty * 0.5, a * s * 0.2 + w, 0); t.fill();
        t.fillStyle = grey(Math.min(236, v * b * 1.34), 0.9); t.beginPath(); t.moveTo(a * s * 0.26 - w * 0.5, ty * 0.42); t.quadraticCurveTo(a * s * 0.36 - w * 0.3, ty * 0.7, tx, ty); t.quadraticCurveTo(a * s * 0.36 + w * 0.7, ty * 0.6, a * s * 0.26 + w * 0.5, ty * 0.4); t.fill();
      }
    });
  }
  return t;
}
function earth(R) {
  const t = canvas(); blots(t, R, 220, 4, 20, 0.26); t.lineCap = 'round';
  for (let i = 0; i < 150; i++) { // ruts, along the way the armies walk
    const l = (9 + R() * 34) * K, a = (R() - 0.5) * 0.7, b = (R() - 0.5) * l * 0.18, w = (0.5 + R() * 0.7) * K, pair = R() < 0.45 ? 3.4 * K : 0;
    wrap(t, R() * N, R() * N, l, t => { t.rotate(a); for (const o of pair ? [0, pair] : [0]) for (const [d, c] of [[w * 0.8, 'rgba(255,255,255,.2)'], [0, 'rgba(0,0,0,.3)']]) { t.strokeStyle = c; t.lineWidth = w; t.beginPath(); t.moveTo(-l / 2, o + d); t.quadraticCurveTo(0, o + d + b, l / 2, o + d); t.stroke(); } });
  }
  for (let i = 0; i < 700; i++) { const s = (0.35 + R() * 0.35) * K, a = (R() - 0.5) * 1.2; wrap(t, R() * N, R() * N, s * 5, t => { t.rotate(a); t.fillStyle = 'rgba(0,0,0,.26)'; for (const [x, y] of [[-s * 2, -s], [s * 1.4, s]]) { t.beginPath(); t.ellipse(x, y, s * 1.35, s * 0.62, 0, 0, 7); t.fill(); } }); } // boot prints
  clods(t, R, 1150, 0.3, 1.9);
  return t;
}
function snow(R) {
  const t = canvas(); blots(t, R, 160, 8, 26, 0.16); t.lineCap = 'round';
  for (let i = 0; i < 420; i++) { // the wind's drifts: a lit crest, a blue hollow behind it
    const l = (5 + R() * R() * 26) * K, a = 0.32 + (R() - 0.5) * 0.5, b = l * (0.1 + R() * 0.16), w = (0.7 + R() * 1.5) * K;
    wrap(t, R() * N, R() * N, l, t => { t.rotate(a); for (const [d, c, k] of [[w * 1.1, 'rgba(0,0,0,.07)', 2.4], [w * 0.7, 'rgba(0,0,0,.1)', 1.3], [0, 'rgba(255,255,255,.34)', 0.9]]) { t.strokeStyle = c; t.lineWidth = w * k; t.beginPath(); t.moveTo(-l / 2, d + b); t.quadraticCurveTo(0, d - b, l / 2, d + b); t.stroke(); } });
  }
  for (let i = 0; i < 260; i++) { const s = (0.4 + R() * 0.6) * K; wrap(t, R() * N, R() * N, s * 2, t => { t.fillStyle = 'rgba(0,0,0,.2)'; t.beginPath(); t.ellipse(0, 0, s, s * 0.6, 0, 0, 7); t.fill(); t.fillStyle = 'rgba(255,255,255,.3)'; t.beginPath(); t.ellipse(-s * 0.2, s * 0.5, s, s * 0.35, 0, 0, 7); t.fill(); }); }
  return t;
}
function badland(R) { // plates of dried mud, cracks between them
  const t = canvas(), d = t.getImageData(0, 0, N, N), a = d.data, G = 17, s = N / G, P = Array.from({ length: G * G }, (_, k) => [((k % G) + 0.5 + (R() - 0.5) * 0.86) * s, ((k / G | 0) + 0.5 + (R() - 0.5) * 0.86) * s, 96 + R() * 58]);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i0 = x / s | 0, j0 = y / s | 0; let d1 = 1e9, d2 = 1e9, p = null, px = 0, py = 0;
    for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) { const q = P[((j + G) % G) * G + (i + G) % G], dx = x - q[0] - (i < 0 ? -N : i >= G ? N : 0), dy = (y - q[1] - (j < 0 ? -N : j >= G ? N : 0)) * 1.3, v = dx * dx + dy * dy; if (v < d1) { d2 = d1; d1 = v; p = q; px = dx; py = dy; } else if (v < d2) d2 = v; }
    const e = (Math.sqrt(d2) - Math.sqrt(d1)) / K, l = (-px * 0.5 - py * 0.86) / (s * 0.6), v = e < 0.5 ? 26 + e * 90 : p[2] + l * 24 * Math.min(1, 2.4 / e) + (e < 1.3 ? 26 * l : 0), k = (y * N + x) * 4;
    a[k] = a[k + 1] = a[k + 2] = v < 0 ? 0 : v > 255 ? 255 : v;
  }
  t.putImageData(d, 0, 0); blots(t, R, 160, 5, 22, 0.24); clods(t, R, 620, 0.3, 2.1);
  return t;
}
function turfTexture() {
  const out = new Uint8Array(N * N * 4), R = rng(4711);
  [grass, earth, snow, badland].forEach((f, c) => {
    const a = f(R).getImageData(0, 0, N, N).data; let m = 0; for (let i = 0; i < N * N; i++) m += a[i * 4]; m = 128 - m / (N * N); // (its middle is the ground's own colour)
    for (let i = 0; i < N * N; i++) { const v = a[i * 4] + m; out[i * 4 + c] = v < 0 ? 0 : v > 255 ? 255 : v; }
  });
  const t = new THREE.DataTexture(out, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

export function createTurf(S, TR, noise, MARGIN) {
  const tex = turfTexture(), T = Object.fromEntries(Object.entries({ grass: 1.0, earth: 1.0, snow: 0.6, patch: 1, wear: 1, dark: 0.86, torn: 5, dry: 0.33 }).map(([k, v]) => [k, uniform(v)]));
  const wearTex = new THREE.DataTexture(new Uint8Array(4), 2, 2, THREE.RedFormat); wearTex.magFilter = wearTex.minFilter = THREE.LinearFilter; wearTex.needsUpdate = true;
  let A = new Float32Array(4), w = 2, h = 2, dirty = false, at = 0, sentAt = 0, clock = 0; const was = new Map();

  // the ground's colour with its pattern and wear. plain: its own colour; paint: what lies on it (fields, yards, craters: rgb, how much); wp: where; the vertex attribute 'gmud': the bared earth's colour
  // there and how much of a badland it is; uv: the lane's (0..1, for the wear map); inside: 1 on the lane, 0 past it
  function lay(plain, paint, wp, uv, inside) {
    const p = wp.xz, mud = attribute('gmud', 'vec4'), q = vec2(p.x.mul(0.9).sub(p.y.mul(0.436)), p.x.mul(0.436).add(p.y.mul(0.9)));
    const big = texture(noise, p.mul(1 / 540).add(0.13)).r, near = texture(noise, p.mul(1 / 118).add(0.41)), mid = near.r;
    const t = mix(texture(tex, p.mul(1 / SIZE)), texture(tex, q.mul(1 / 197).add(vec2(0.37, 0.11))), smoothstep(0.43, 0.57, mid)).toVar();
    // (where paint thins out it breaks up into clods and tufts: a crisp, ragged edge instead of a blur)
    const thin = paint.a.mul(inside).toVar(), flat = mix(plain, paint.rgb, smoothstep(0.14, 0.86, thin.add(t.g.sub(0.5).mul(thin.mul(thin.oneMinus())).mul(T.torn)))).toVar();
    const lum = dot(flat, vec3(0.299, 0.587, 0.114)), hi = max(flat.r, max(flat.g, flat.b)), sat = hi.sub(min(flat.r, min(flat.g, flat.b))).div(hi.add(0.02)), pale = smoothstep(0.3, 0.58, lum).mul(smoothstep(0.4, 0.18, sat)).toVar();
    // where snow thins out over grass it lies in patches with an edge, not as a pale green smear (half: where the two mix; lies: snow here)
    const half = smoothstep(0.02, 0.2, pale).mul(smoothstep(0.98, 0.8, pale)).mul(smoothstep(0.004, 0.03, flat.g.sub(max(flat.r, flat.b)))).toVar(), lies = smoothstep(0.36, 0.6, pale.add(t.g.sub(0.5).mul(1.2)).add(mid.sub(0.5).mul(1.1))).toVar();
    const base = mix(flat, mix(flat.mul(vec3(0.46, 0.62, 0.34)), vec3(0.78, 0.8, 0.8), lies), half).toVar(), white = mix(pale, lies, half).toVar();
    const green = smoothstep(-0.004, 0.034, base.g.sub(max(base.r, base.b).mul(0.98))).mul(white.oneMinus()), bare = white.oneMinus().mul(green.oneMinus());
    // lush and drier grass: the edge follows the tufts
    const lush = smoothstep(-0.035, 0.035, big.sub(0.5).add(mid.sub(0.5).mul(0.55)).add(t.r.sub(0.5).mul(0.3))), land = base.mul(mix(vec3(1, 1, 1), mix(vec3(0.62, 0.78, 0.66), vec3(1.16, 1.08, 0.9), lush), green.mul(T.patch)));
    // what is trodden bare: the ground gives way tuft by tuft, a dry rim, wet and dark in the middle
    const w0 = texture(wearTex, uv).r.mul(inside).mul(T.wear), k = w0.add(t.g.sub(0.5).mul(0.34)).sub(t.r.sub(0.5).mul(0.22)).add(mid.sub(0.5).mul(0.3)).mul(smoothstep(0.02, 0.1, w0)).toVar();
    const worn = smoothstep(0.24, 0.34, k), wet = smoothstep(0.5, 0.86, k);
    const soil = mud.rgb.mul(mix(vec3(1.22, 1.16, 1.06), vec3(0.62, 0.6, 0.62), wet)), c = mix(land, soil, worn.mul(0.92));
    // the pattern: cool and dark in its hollows, warm and pale on its tips
    const v = mix(t.r.sub(0.5).mul(T.grass).mul(green).add(t.b.sub(0.5).mul(T.snow).mul(white)).add(mix(t.g, t.a, mud.w).sub(0.5).mul(T.earth).mul(bare)), t.g.sub(0.5).mul(T.earth), worn).toVar();
    // how steep the pattern is, as if it were heights: from how it changes from pixel to pixel
    const a = dFdx(p), b = dFdy(p), d = a.x.mul(b.y).sub(a.y.mul(b.x)), h = vec2(dFdx(v), dFdy(v)), s = vec2(h.x.mul(b.y).sub(h.y.mul(a.y)), h.y.mul(a.x).sub(h.x.mul(b.x))).div(max(d.abs(), 1e-6)).mul(d.sign());
    // rain: bare earth and paving drink more of it than turf and shine more, snow hardly shows it; and where the ground is level, puddles
    // stand in its hollows, in ruts and in what the armies churned up: the wetter, the more of them and the wider
    const open = max(bare, worn).mul(white.oneMinus()), drinks = open.mul(0.55).add(0.45).mul(white.mul(0.8).oneMinus()), sheen = open.mul(0.34).add(0.08);
    const low = float(0.5).sub(texture(noise, q.add(near.ba.sub(0.5).mul(34)).mul(1 / 173).add(0.7)).r).add(float(0.5).sub(mid).mul(0.55)).add(float(0.5).sub(t.g).mul(0.24)).add(worn.mul(wet).mul(0.07));
    const film = smoothstep(0, 0.07, low.sub(SUN.wet.mul(-0.16).add(T.dry))).mul(smoothstep(0.975, 0.994, normalWorld.y)).mul(open).mul(smoothstep(0.15, 0.4, SUN.wet));
    return { film, drinks, sheen, relief: vec4(near.ba.sub(0.5), clamp(s.mul(1.6), vec2(-0.8, -0.8), vec2(0.8, 0.8))), color: c.mul(mix(vec3(0.42, 0.52, 0.58), vec3(1.56, 1.46, 1.26), clamp(v.add(0.5), 0, 1))).mul(T.dark), wet: worn.mul(wet) };
  }

  // ---------------------------------------------------------------- the wear map
  function tread(x, y, r, a) { // battlefield px
    const fx = x / CELL, fy = (y + MARGIN) / CELL, k = r / CELL, i0 = Math.max(0, Math.ceil(fx - k)), i1 = Math.min(w - 1, Math.floor(fx + k)), j0 = Math.max(0, Math.ceil(fy - k)), j1 = Math.min(h - 1, Math.floor(fy + k));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const d = ((i - fx) ** 2 + (j - fy) ** 2) / (k * k); if (d < 1) { const n = j * w + i; A[n] += a * (1 - d) * (1 - A[n]); } }
    dirty = true;
  }
  function send() { const d = wearTex.image.data; for (let i = 0; i < d.length; i++) d[i] = A[i] * 255; wearTex.needsUpdate = true; dirty = false; }
  // The trails a match of this age (s) would have left: from every base's front to the one across, row by row, each a cheapest way round
  // the rocks, ponds and houses with a little wandering of its own; churned ground where they meet.
  function trails(map, age, seed) {
    const k = clamp1((age - 40) / 360); if (!(k > 0) || !map || map.empty) return;
    const G = 16, nx = Math.ceil(S.W / G), R = rng(seed * 17 + 3), LH = S.LANE_H || S.H, front = (S.FRONT_X || S.BUILD_X || 300) + 10, bad = { [TR.WATER ?? 5]: 1, 9: 1, 11: 1, 4: 1, 8: 1, 2: 1 };
    for (const oy of S.BASE_DY > 0 ? [0, S.BASE_DY] : [0]) {
      const y0 = oy + 60, ny = Math.floor((LH - 120) / G), cost = new Float32Array(nx * ny), from = new Int8Array(nx * ny), C = new Float32Array(nx * ny);
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const x = (i + 0.5) * G, y = y0 + (j + 0.5) * G, t = TR.typeAt(map, x, y); C[i * ny + j] = bad[t] ? 60 : t === 1 ? 4 : 1; }
      for (let i = 1; i < nx - 1; i++) for (let j = 1; j < ny - 1; j++) if (C[i * ny + j] < 5 && (C[i * ny + j - 1] > 50 || C[i * ny + j + 1] > 50 || C[(i + 1) * ny + j] > 50 || C[(i - 1) * ny + j] > 50)) C[i * ny + j] += 2; // (not along the very edge)
      for (let n = 0; n < 9; n++) {
        const row = (n + 0.5) / 9 * ny, ph = R() * 6.283, f = 0.05 + R() * 0.05, a = ny * (0.05 + R() * 0.09), i0 = Math.floor(front / G), i1 = nx - i0;
        for (let i = i0; i < i1; i++) { const mid = 1 - Math.abs(i / nx - 0.5) * 2, want = row + (ny / 2 - row) * mid * 0.42 + Math.sin(i * f + ph) * a; for (let j = 0; j < ny; j++) {
          let b = 1e9, o = 0; if (i === i0) b = 0; else for (let d = -1; d <= 1; d++) { const q = j + d; if (q < 0 || q >= ny) continue; const v = cost[(i - 1) * ny + q] + (d ? 0.5 : 0); if (v < b) { b = v; o = d; } }
          cost[i * ny + j] = b + C[i * ny + j] + Math.abs(j - want) * 0.16; from[i * ny + j] = o; } }
        let j = 0; for (let q = 1; q < ny; q++) if (cost[(i1 - 1) * ny + q] < cost[(i1 - 1) * ny + j]) j = q;
        const P = []; for (let i = i1 - 1; i >= i0; i--) { P.push([(i + 0.5) * G, y0 + (j + 0.5) * G]); j += from[i * ny + j]; }
        const Q = P.map((p, i) => { let v = 0, m = 0; for (let d = -3; d <= 3; d++) { const q = P[Math.min(P.length - 1, Math.max(0, i + d))]; v += q[1]; m++; } return [p[0], v / m]; });
        const wide = 6 + R() * 7, deep = (0.2 + 0.2 * R()) * k;
        for (let i = 1; i < Q.length; i++) for (let s = 0; s < 4; s++) { const u = s / 4, on = Math.min(1, i / 16, (Q.length - i) / 16), x = Q[i - 1][0] + (Q[i][0] - Q[i - 1][0]) * u, y = Q[i - 1][1] + (Q[i][1] - Q[i - 1][1]) * u; tread(x + (R() - 0.5) * 5, y + (R() - 0.5) * 6, wide * (0.7 + R() * 0.7) * (0.6 + 0.4 * on), deep * on * on); } // (it begins as a few footprints)
        for (const [x, y] of Q) { const m = Math.abs(x / S.W - 0.5); if (m < 0.17 && R() < 0.8 * (1 - m / 0.17)) tread(x + (R() - 0.5) * 70, y + (R() - 0.5) * 80, 10 + R() * 26, (0.16 + R() * 0.3) * k); } // where the armies meet
      }
    }
  }
  return {
    T, lay, tread,
    build(s, map) {
      w = Math.ceil(S.W / CELL); h = Math.ceil((S.H + 2 * MARGIN) / CELL); A = new Float32Array(w * h); was.clear();
      wearTex.dispose(); wearTex.image = { data: new Uint8Array(w * h), width: w, height: h };
      trails(map, s.t || 0, map && map.seed || 1); send();
    },
    // the units you see tread the ground down as they go (a fight on the spot churns it too)
    walk(s, dt, seen) {
      clock += dt; if (clock - at < TREAD_T) return; const gone = clock - at; at = clock;
      if (gone < 2) for (const u of s.units) {
        if (!u.alive || u.fly || (u.def && (u.def.sea || u.def.fly)) || !seen(u.x, u.y)) { was.delete(u.id); continue; }
        const p = was.get(u.id); if (!p) { was.set(u.id, [u.x, u.y]); continue; }
        const d = Math.hypot(u.x - p[0], u.y - p[1]), r = Math.max(3.4, Math.min(9, (u.r || 5) * 0.9)); p[0] = u.x; p[1] = u.y; if (d > 40) continue;
        tread(u.x, u.y, r, (0.0016 + Math.min(d, 8) * 0.0012) * (r > 6 ? 2.6 : 1));
        const foe = u.aim, arm = u.weapons && u.weapons[0]; if (d < 2 && foe && foe.alive && arm && arm.melee && Math.hypot(foe.x - u.x, foe.y - u.y) < 34) tread(u.x + (Math.random() - 0.5) * 9, u.y + (Math.random() - 0.5) * 9, r * 1.7, 0.024); // (a melee tramples its place to mud within seconds)
      }
      if (dirty && clock - sentAt > 1.2) { sentAt = clock; send(); }
    },
    wear: () => ({ w, h, A })
  };
}
