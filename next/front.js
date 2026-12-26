// Where the fight is. In a blind comparison with Legion TD 2 the biggest thing our battles lacked was light on the fight: "the melees are
// as dark and dull as the grass under them ... make the front line the brightest zone and the picture edges much darker" (GEP 2026-12-26).
// So the clouds do what they do over a real field on a good day: they open over the place where the armies meet, the sun falls through,
// and the land round it lies in their shadow (finish.js); the low fog thins out there (mist.js: men, horses and fires dry it up). In a
// storm it is a gap in the clouds, at night the moon's (sky.js `gap`).
// Here: a coarse map of the lane that warms where units this side sees strike and are struck, a little where they only walk, spreads
// softly over a hundred px or so and cools again within seconds. It follows slowly, so the light lies on the place and not on the
// soldiers, and its edge wanders in and out, as a cloud's does: a round or square patch looks like a lamp. The clouds only close up
// round a fight the camera is near: whoever looks after the base meanwhile has the day's own light there.
import * as THREE from 'three/webgpu';
import { float, mix, renderGroup, smoothstep, texture, uniform, vec2 } from 'three/tsl';
import { SUN, cloudTex } from './sky.js';

const C = 32, EVERY = 0.12, COOL = 6, SLOW = 2.4, WIDE = 2.4; // a cell (px of the lane); seconds between two steps; how long heat lasts; how slowly the gap follows; how far the heat spreads (cells)
const all = v => uniform(v).setGroup(renderGroup), tex = new THREE.DataTexture(new Uint8Array(4), 2, 2, THREE.RedFormat, THREE.UnsignedByteType);
tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.needsUpdate = true;
export const FRONT = {
  map: texture(tex), at: all(new THREE.Vector4()), on: all(0), // on: 0 no fight in sight .. 1 a real one
  hush: all(0.36), dusk: all(0.36) // round a fight: how much more of the land clouds cover, how much of the open sky's light they take
};
export const frontAt = q => FRONT.map.sample(vec2(q.x.mul(FRONT.at.x).add(FRONT.at.y), q.y.mul(FRONT.at.z).add(FRONT.at.w))).level(0).r; // q: x, z; 0 .. 1
// how much of the sun the drifting clouds let through to a spot (P, in the world; hot: frontAt there). They open over a fight and close
// up round it; the opening's edge follows their own shapes and is as soft as a shadow from so high up
export const throughClouds = (P, hot) => {
  const lo = SUN.cloud.w.oneMinus().sub(FRONT.on.mul(FRONT.hush)).toVar(), v = texture(cloudTex(), P.xz.sub(SUN.cloud.xy).mul(SUN.cloud.z)).level(float(0)).r.toVar();
  return mix(float(1), SUN.dim, smoothstep(lo.sub(0.09), lo.add(0.09), v).mul(smoothstep(0.06, 0.82, hot.add(v.oneMinus().sub(0.5).mul(0.45))).oneMinus()));
};
export const skyLeft = hot => mix(FRONT.on.mul(FRONT.dusk).oneMinus(), float(1), smoothstep(0.08, 0.5, hot)); // what is left there of the open sky's light

export function createFront(S) {
  const M = 130; let w = 2, h = 2, H = null, A = null, B = null, V = null, rag = null, bytes = null, wait = 0, quick = 0, ex = 0, ez = 0, er = 1e6;
  const K = 6, kern = Array.from({ length: 2 * K + 1 }, (_, i) => Math.exp(-(i - K) * (i - K) / (2 * WIDE * WIDE))), ks = kern.reduce((a, b) => a + b);
  const wave = (x, y) => 0.5 + 0.22 * Math.sin(x * 0.61 + 1.7 * Math.sin(y * 0.37 + 1)) + 0.22 * Math.sin(y * 0.53 + 1.9 * Math.sin(x * 0.29 + 4)); // (0 .. 1, a few cells wide)
  function build() {
    w = Math.ceil(S.W / C) + 1; h = Math.ceil((S.H + 2 * M) / C) + 1; H = new Float32Array(w * h); A = new Float32Array(w * h); B = new Float32Array(w * h); V = new Float32Array(w * h); bytes = new Uint8Array(w * h); rag = Float32Array.from({ length: w * h }, (_, n) => 0.45 + 1.1 * wave(n % w, (n / w) | 0));
    tex.dispose(); tex.image = { data: bytes, width: w, height: h }; tex.needsUpdate = true;
    FRONT.at.value.set(1 / (C * w), (S.W / 2 + C / 2) / (C * w), 1 / (C * h), (S.MID + M + C / 2) / (C * h)); clear();
  }
  function clear() { if (!H) return; H.fill(0); V.fill(0); bytes.fill(0); tex.needsUpdate = true; FRONT.on.value = 0; wait = 0; quick = 3; } // (the first seconds of a match that is loaded half-way: at once)
  const spread = (F, G, dx, dy, W, L) => { for (let b = 0; b < L; b++) for (let a = 0; a < W; a++) { let v = 0; for (let i = Math.max(-K, -a), e = Math.min(K, W - 1 - a); i <= e; i++) v += F[(a + i) * dx + b * dy] * kern[i + K]; G[a * dx + b * dy] = v / ks; } };
  return {
    build, clear,
    // a unit at (x, z) for dt seconds: k 1 as it fights, less as it walks
    warm(x, z, k, dt) { if (!H) return; const i = Math.round((x + S.W / 2) / C), j = Math.round((z + S.MID + M) / C); if (i >= 0 && j >= 0 && i < w && j < h) H[j * w + i] += k * dt; },
    // where the camera looks, and how far round there a fight counts
    look(x, z, r) { ex = (x + S.W / 2) / C; ez = (z + S.MID + M) / C; er = r / C; },
    step(dt) {
      if (!H || !(dt > 0)) return; wait += dt; if (wait < EVERY) return; const t = Math.min(wait, 1); wait = 0; quick = Math.max(0, quick - t);
      const cool = Math.exp(-t / COOL), go = 1 - Math.exp(-t / (quick > 0 ? 0.4 : SLOW)); let top = 0;
      for (let n = 0; n < H.length; n++) { H[n] *= cool; B[n] = (1 - Math.exp(-H[n] * 0.9)) * rag[n]; } spread(B, A, 1, w, w, h); spread(A, B, w, 1, h, w);
      for (let n = 0; n < H.length; n++) { V[n] += (1 - Math.exp(-B[n] * 5) - V[n]) * go; if (V[n] > top) { const k = V[n] * Math.min(1, Math.max(0, 2 - Math.hypot(n % w - ex, ((n / w) | 0) - ez) / er)); if (k > top) top = k; } bytes[n] = V[n] * 255; }
      FRONT.on.value += (Math.min(1, Math.max(0, (top - 0.12) / 0.4)) - FRONT.on.value) * go; tex.needsUpdate = true;
    },
    get field() { return { V, w, h, C }; }
  };
}
