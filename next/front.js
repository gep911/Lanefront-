// Where the fight is. In a blind comparison with Legion TD 2 the biggest thing our battles lacked was light on the fight: "the melees are
// as dark and dull as the grass under them ... make the front line the brightest zone and the picture edges much darker" (GEP 2026-12-26);
// next to Call of Duty: "a murky tabletop whose battle vanishes when you squint", "a lawn with things evenly scattered, no focus".
// So the clouds do what they do over a real field on a good day: they open over the place where the armies meet, the sun falls through,
// and the land round it lies in their shadow (finish.js), darker, cooler and calmer in its colours too (finish.js, the grade); the low fog
// thins out there (mist.js: men, horses and fires dry it up). In a storm it is a gap in the clouds, at night the moon's (sky.js `gap`).
// Here: a coarse map of the lane with two heats, one for each side, that warm where units this side sees strike and are struck, a little
// where they only walk, spread softly over sixty px or so and cool again within seconds. A fight is where BOTH lie on the same ground: an
// archer who shoots from afar does not open the clouds over himself. And one place is to read first: the hottest near the camera
// counts as 1 and all the rest is measured against it, so a line of skirmishes is not one long bright strip. The light follows slowly,
// so it lies on the place and not on the soldiers, and its edge wanders in and out, as a cloud's does: a round or square patch looks
// like a lamp. The clouds only close up round a fight the camera is near, and only as far as the camera sees well: the land behind keeps
// its own weather. Whoever looks after the base meanwhile has the day's own light there.
// The gap itself is far larger than the fight (round 9: "a lamp circle on open grass: a neat ellipse of yellow-green round the men, dull olive
// outside"): the heat spread wide, drawn out along the way the light comes, its edge torn by the clouds' own shapes; and round about, between
// great soft shadows, lie other, smaller pools of sun. It is sunlight and nothing else: no colour is painted on the ground.
import * as THREE from 'three/webgpu';
import { clamp, dot, float, length, max, mix, renderGroup, smoothstep, texture, uniform, vec2 } from 'three/tsl';
import { SUN, cloudTex } from './sky.js';
import { V as EYE } from './frame.js';

const C = 32, EVERY = 0.12, COOL = 6, SLOW = 2.4, WIDE = 2; // a cell (px of the lane); seconds between two steps; how long heat lasts; how slowly the gap follows; how far the heat spreads (cells)
const LEAST = 0.03; // the smallest fight that opens the clouds all the way: three against three
const all = v => uniform(v).setGroup(renderGroup), tex = new THREE.DataTexture(new Uint8Array(16), 2, 2, THREE.RGBAFormat, THREE.UnsignedByteType);
tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.needsUpdate = true;
export const FRONT = {
  map: texture(tex), at: all(new THREE.Vector4()), on: all(0), // on: 0 no fight in sight .. 1 a real one
  eye: all(new THREE.Vector4(0, 0, 1 / 420, 0)), // where the camera looks (x, z), and 1 / how far round there the clouds close up
  hush: all(0.78), dusk: all(0.34), deep: all(0.8) // round a fight: how much more of the land clouds cover, how much of the open sky's light they take, what is left there of the sunlight that clouds let through elsewhere (stage.js: by a low light they only break up, or the whole land lay in one brown or blue shade)
};
const look = q => FRONT.map.sample(vec2(q.x.mul(FRONT.at.x).add(FRONT.at.y), q.y.mul(FRONT.at.z).add(FRONT.at.w))).level(0);
export const frontAt = q => look(q).r; // q: x, z; 0 .. 1: is this the fight the eye is to go to
export const foughtAt = q => look(q).g; // 0 .. 1: is there any fighting here
export const gapAt = q => look(q).b.mul(FRONT.on); // 0 .. 1: how near the middle of the gap in the clouds over that fight
export const fightAt = q => { const v = look(q); return clamp(v.b.mul(FRONT.on).add(v.g.mul(0.6)), 0, 1); }; // 0 .. 1: do armies stand on this ground, or is it the land round about (light.js QUIET)
export const roundAt = q => FRONT.on.mul(smoothstep(1.15, 2.5, length(q.sub(FRONT.eye.xy)).mul(FRONT.eye.z)).oneMinus()); // how much the land here lies in the hush round a fight
// how far behind the fight the land lies as the camera sees it, 0 beside it .. 1 at the far side: there the air is pale (mist.js), and nothing is hushed
export const beyond = q => FRONT.on.mul(smoothstep(0.4, 1.3, dot(q.sub(FRONT.eye.xy), EYE.fwd.xz.div(max(length(EYE.fwd.xz), 0.05))).mul(FRONT.eye.z)));
// how far before the fight it lies as the camera sees it, 0 beside it .. 1 at the picture's lower edge and nearer
const nearSide = q => smoothstep(0.12, 0.62, dot(q.sub(FRONT.eye.xy), EYE.fwd.xz.div(max(length(EYE.fwd.xz), 0.05))).mul(FRONT.eye.z).negate());
// how much of the sun the drifting clouds let through to a spot (P, in the world). Great fields of shade with lumps along their edges, so that a
// picture a few hundred px wide has both, light and shade; they open over a fight and close up round it, most of all on the near side, before the
// camera's feet. A cloud's shadow has a shape one can see: a wide soft edge is only a grey stain
const cloudAt = q => texture(cloudTex(), q).level(float(0)).r;
export const throughClouds = P => {
  const round = roundAt(P.xz).toVar(), q = P.xz.sub(SUN.cloud.xy).toVar(), lumps = cloudAt(q.mul(1 / 940).add(vec2(0.37, 0.11))).toVar(), v = cloudAt(q.mul(SUN.cloud.z)).mul(0.56).add(lumps.mul(0.44)).toVar();
  // (far off the edge is wide and soft: a hard one stood in the haze there as a straight wall of light. And in a storm a hole in the lid that is not over a fight lets half as much through: it burnt the snow under it white)
  const off = smoothstep(0.5, 1.25, length(P.xz.sub(FRONT.eye.xy)).mul(FRONT.eye.z)).toVar();
  const near = nearSide(P.xz).toVar(), lo = SUN.cloud.w.oneMinus().sub(round.mul(FRONT.hush)).sub(round.mul(near).mul(0.28)).toVar(), soft = round.mul(0.01).add(0.045).add(off.mul(0.2)).toVar(), open = smoothstep(0.34, 0.6, gapAt(P.xz).mul(near.mul(-0.5).add(1)).add(lumps.oneMinus().sub(0.5).mul(0.5))).toVar();
  return mix(open.oneMinus().mul(SUN.storm).mul(-0.5).add(1), SUN.dim.mul(mix(float(1), FRONT.deep, round)), smoothstep(lo.sub(soft), lo.add(soft), v).mul(open.oneMinus()));
};
export const skyLeft = q => mix(roundAt(q).mul(FRONT.dusk).oneMinus(), float(1), smoothstep(0.2, 0.7, gapAt(q))); // what is left there of the open sky's light

export function createFront(S) {
  const M = 130; let w = 2, h = 2, H = null, A = null, B = null, T = null, V = null, W = null, rag = null, bytes = null, G = null, Q = null, wait = 0, quick = 0, ex = 0, ez = 0, er = 1e6, most = 0; // (H, A: the heat of each side, and spread; V: the fight to look at, W: any fighting)
  const K = 5, kern = Array.from({ length: 2 * K + 1 }, (_, i) => Math.exp(-(i - K) * (i - K) / (2 * WIDE * WIDE))), ks = kern.reduce((a, b) => a + b), step = v => { v = v < 0 ? 0 : v > 1 ? 1 : v; return v * v * (3 - 2 * v); };
  const wave = (x, y) => 0.5 + 0.22 * Math.sin(x * 0.61 + 1.7 * Math.sin(y * 0.37 + 1)) + 0.22 * Math.sin(y * 0.53 + 1.9 * Math.sin(x * 0.29 + 4)); // (0 .. 1, a few cells wide)
  function build() {
    w = Math.ceil(S.W / C) + 1; h = Math.ceil((S.H + 2 * M) / C) + 1; const n = w * h, F = () => new Float32Array(n);
    H = [F(), F()]; A = [F(), F()]; B = F(); T = F(); V = F(); W = F(); G = F(); Q = F(); bytes = new Uint8Array(n * 4); rag = Float32Array.from({ length: n }, (_, n) => 0.75 + 0.5 * wave(n % w, (n / w) | 0));
    tex.dispose(); tex.image = { data: bytes, width: w, height: h }; tex.needsUpdate = true;
    FRONT.at.value.set(1 / (C * w), (S.W / 2 + C / 2) / (C * w), 1 / (C * h), (S.MID + M + C / 2) / (C * h)); clear();
  }
  function clear() { if (!H) return; for (const a of [...H, V, W, G, bytes]) a.fill(0); tex.needsUpdate = true; FRONT.on.value = 0; wait = most = 0; quick = 3; } // (the first seconds of a match that is loaded half-way: at once)
  const put = (q, x, z, v) => { const i = Math.round((x + S.W / 2) / C), j = Math.round((z + S.MID + M) / C); if (i >= 0 && j >= 0 && i < w && j < h) q[j * w + i] += v; };
  const spread = (F, G, dx, dy, W, L) => { for (let b = 0; b < L; b++) for (let a = 0; a < W; a++) { let v = 0; for (let i = Math.max(-K, -a), e = Math.min(K, W - 1 - a); i <= e; i++) v += F[(a + i) * dx + b * dy] * kern[i + K]; G[a * dx + b * dy] = v / ks; } };
  // the gap in the clouds: the fight spread wide, and drawn out along the way the light comes, as a hole in a deck of clouds lies on the land under a slanting sun
  const LONG = 6, far = Array.from({ length: 2 * LONG + 1 }, (_, i) => Math.exp(-(((i - LONG) / LONG * 1.5) ** 2))), fs = far.reduce((a, b) => a + b); let ux = 0, uz = 0;
  function gap(n) {
    const L = SUN.dir.value, l = Math.hypot(L.x, L.z) || 1, go = ux || uz ? 0.12 : 1; ux += (L.x / l - ux) * go; uz += (L.z / l - uz) * go; spread(V, T, 1, w, w, h); // (slowly: a stroke of lightning is the sun for an instant)
    spread(T, Q, w, 1, h, w); let top = 0;
    for (let i = 0; i < n; i++) { const x = i % w, y = (i / w) | 0; let v = 0; for (let t = 0; t <= 2 * LONG; t++) { const a = Math.round(x + ux * (t - LONG) * 1.15), b = Math.round(y + uz * (t - LONG) * 1.15); if (a >= 0 && b >= 0 && a < w && b < h) v += Q[b * w + a] * far[t]; } G[i] = v / fs; if (G[i] > top) top = G[i]; }
    const by = 255 / Math.max(top, 0.045); for (let i = 0; i < n; i++) bytes[i * 4 + 2] = Math.min(255, G[i] * by); // (a dozen men who fight open it all the way: with less the clouds' own lumps decided where the light fell, beside them as often as on them)
  }
  return {
    build, clear,
    // a unit of one side at (x, z) for dt seconds: k 1 as it fights, less as it walks, 0 in the air; r: how big it is (a tank counts for five
    // men); aim: whom it strikes. The blows land there, so that place warms as much: tanks and guns fight from afar, their own two places never meet
    warm(x, z, k, dt, side = 0, r = 5, aim = null) { if (!H) return; const q = H[side ? 1 : 0], v = Math.min(6, Math.max(1, r * r / 40)) * dt; if (k > 0) put(q, x, z, k * v); if (aim) put(q, aim.x - S.W / 2, aim.y - S.MID, v); },
    // where the camera looks, and how far round there a fight counts
    look(x, z, r) { ex = (x + S.W / 2) / C; ez = (z + S.MID + M) / C; er = r / C; FRONT.eye.value.set(x, z, 1 / r, 0); },
    step(dt) {
      if (!H || !(dt > 0)) return; wait += dt; if (wait < EVERY) return; const t = Math.min(wait, 1); wait = 0; quick = Math.max(0, quick - t);
      const cool = Math.exp(-t / COOL), go = 1 - Math.exp(-t / (quick > 0 ? 0.4 : SLOW)), n = w * h; let top = 0;
      for (const s of [0, 1]) { const q = H[s]; for (let i = 0; i < n; i++) { q[i] *= cool; B[i] = 1 - Math.exp(-q[i] * 0.12); } spread(B, T, 1, w, w, h); spread(T, A[s], w, 1, h, w); }
      for (let i = 0; i < n; i++) { const a = A[0][i], b = A[1][i], v = (Math.sqrt(a * b) + 0.22 * (a + b)) * rag[i]; B[i] = v; if (v > top) { const k = v * Math.min(1, Math.max(0, 2 - Math.hypot(i % w - ex, ((i / w) | 0) - ez) / er)); if (k > top) top = k; } }
      most += (top - most) * go; const by = 1 / Math.max(most, LEAST);
      for (let i = 0; i < n; i++) { V[i] += (step((B[i] * by - 0.2) / 0.6) - V[i]) * go; W[i] += (1 - Math.exp(-(A[0][i] + A[1][i]) * 14) - W[i]) * go; bytes[i * 4] = V[i] * 255; bytes[i * 4 + 1] = W[i] * 255; }
      gap(n);
      FRONT.on.value += (Math.min(1, Math.max(0, (most - 0.012) / 0.04)) - FRONT.on.value) * go; tex.needsUpdate = true;
    },
    get field() { return { V, w, h, C }; }
  };
}
