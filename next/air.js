// Lanefront "next" renderer: the air over the battle, shared by every material. The storm's haze (the far sides of the view and
// the land past the map's edge fade into it; the fog on the ground is mist.js), the wind and its gusts (trees, grass and flags follow them),
// and lightning lighting the mist from inside. Only numbers and shader nodes live here; storm.js moves them, stage.js uses them
// for the light, rig.js, world.js, fx.js and toon.js read them. With `on` at 0 (the model boards) nothing here shows.
import * as THREE from 'three/webgpu';
import { Fn, If, abs, clamp, dot, exp, float, length, max, mix, renderGroup, select, sin, smoothstep, texture, time, uniform, vec2, vec3 } from 'three/tsl';
import { slopes } from './sky.js';

// the wind blows from the south-west, the way smoke has always leaned
export const WIND = [0.894, -0.447];
// at most this many gusts at a time
const GUSTS = 4;

// (one buffer for every material, written once a pass: with a copy in each object's own numbers the processor wrote hundreds a frame)
const all = v => uniform(v).setGroup(renderGroup);
export const AIR = {
  on: all(0),                                   // 1: storm weather, 0: still, clear air
  dir: all(new THREE.Vector2(...WIND)),         // where the wind blows to (world x, z)
  calm: all(0.25),                              // the steady wind between gusts
  blows: all(0),                                // how many gusts there are now (0: the shaders skip them all)
  // each gust: the middle of its front (x, z) and which way it runs (x, z, one long); its strength, half width, length and a
  // number of its own (its shape)
  gusts: Array.from({ length: GUSTS }, () => ({ at: all(new THREE.Vector4(-1e6, 0, ...WIND)), is: all(new THREE.Vector4(0, 100, 300, 0)) })),
  drift: all(new THREE.Vector2()),              // how far the mist has blown (world px)
  mist: all(new THREE.Color('#8493a4')),        // the mist's colour as it is lit now
  focus: all(new THREE.Vector4(0, 0, 0, -1)),   // where the camera looks (x, z) and which way (x, z, one long)
  reach: all(700),                              // how far off the mist starts to close in (goes with the zoom)
  land: all(new THREE.Vector4(1376, 288, 0, 0)), // the map's half length, half depth, its middle (x, z)
  bolt: all(new THREE.Vector4(0, 0, 0, 500)),   // lightning: where it lights the mist (x, z), how bright, how wide
  lit: all(new THREE.Color(1, 1, 1)),           // the light on what the lamps don't reach (smoke cards)
  far: all(1)                                   // how thick the haze of the far sides is (stage.js: thinner in fair weather)
};

// a small tileable noise (R broad banks, G wisps)
function noiseTex() {
  const n = 128, d = new Uint8Array(n * n * 4); let s = 4711; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const [a, b, c, e, x, y] = [3, 6, 12, 24, 5, 5].map(k => slopes(R, k));
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const u0 = i / n, v0 = j / n, u = u0 + x(u0, v0) * 0.06, v = v0 + y(u0, v0) * 0.06, k = (j * n + i) * 4; d[k] = (0.51 + a(u, v) * 0.5 + b(u, v) * 0.42) * 255; d[k + 1] = (0.51 + b(u, v) * 0.4 + c(u, v) * 0.4 + e(u, v) * 0.27) * 255; d[k + 2] = 128; d[k + 3] = 255; }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}
let noise = null; export const streaks = () => noise || (noise = noiseTex());

// ---------------------------------------------------------------- wind
// A gust is a patch of moving air, not a wall of it: a bulging, ragged front, ragged sides, dying away behind.
// (What you see of it are the lines in wind.js.) One gust over a spot: how strong it is there, 0 none
const oneGust = (p, g) => {
  const r = p.xz.sub(g.at.xy), al = dot(r, g.at.zw), ac = r.y.mul(g.at.z).sub(r.x.mul(g.at.w)), n = g.is.w, q = ac.div(g.is.y);
  const back = al.negate().sub(q.mul(q).mul(g.is.y).mul(0.5)).sub(sin(ac.mul(0.047).add(n)).mul(12)).sub(sin(ac.mul(0.017).add(n.mul(1.7))).mul(g.is.z).mul(0.07));
  const side = float(1).sub(smoothstep(0.35, 1, abs(q.add(sin(back.mul(0.011).add(n.mul(2.3))).mul(0.17)))));
  return smoothstep(0, g.is.z.mul(0.24), back).mul(float(1).sub(smoothstep(g.is.z.mul(0.38), g.is.z, back))).mul(side).mul(g.is.x);
};
// all of them over a spot: the strongest there (p: world position)
export const gustAt = Fn(([p]) => {
  const k = float(0).toVar();
  If(AIR.blows.greaterThan(0), () => { for (const g of AIR.gusts) k.assign(max(k, oneGust(p, g))); });
  return k;
});
// the wind at a spot: the steady wind, breathing a little, and the gust on top (0 with the storm off)
export const windAt = Fn(([p]) => {
  const s = dot(p.xz, AIR.dir);
  return AIR.calm.mul(sin(time.mul(0.8).sub(s.mul(0.012))).mul(0.35).add(1)).add(gustAt(p)).mul(AIR.on);
});
// the strength on the processor (smoke, sound)
export function gustOf(x, z) {
  if (!AIR.blows.value) return 0;
  const st = (a, b, v) => { v = Math.min(1, Math.max(0, (v - a) / (b - a))); return v * v * (3 - 2 * v); };
  let best = 0;
  for (const { at: { value: A }, is: { value: B } } of AIR.gusts) {
    if (B.x <= best) continue;
    const rx = x - A.x, rz = z - A.y, al = rx * A.z + rz * A.w, ac = rz * A.z - rx * A.w, q = ac / B.y; if (q > 1.2 || q < -1.2) continue;
    const back = -al - q * q * B.y * 0.5 - Math.sin(ac * 0.047 + B.w) * 12 - Math.sin(ac * 0.017 + B.w * 1.7) * B.z * 0.07;
    best = Math.max(best, st(0, B.z * 0.24, back) * (1 - st(B.z * 0.38, B.z, back)) * (1 - st(0.35, 1, Math.abs(q + Math.sin(back * 0.011 + B.w * 2.3) * 0.17))) * B.x);
  }
  return best;
}

// ---------------------------------------------------------------- haze
// The far sides of the view fade: how much haze lies between the eye and a spot (0 .. 1). Thicker away from where the camera looks
// (most towards the far side), much thicker past the map's edge, thinner the higher up (h: over the ground), so that tree tops
// and hills stand out of it; n: the banks' shape there. (The dense fog on the ground is mist.js.)
const hazeK = (p, n1, n2, h) => {
  const q = p.xz.sub(AIR.focus.xy), fw = dot(q, AIR.focus.zw), sd = q.x.mul(AIR.focus.w).sub(q.y.mul(AIR.focus.z));
  const e = length(vec2(select(fw.greaterThan(0), fw.mul(1.45), fw.mul(0.4)), sd)).div(AIR.reach);
  const far = smoothstep(0.42, 1.3, e), deep = smoothstep(0.75, 3.6, e); // (in two layers: a breath of it behind what the camera looks at, then more and more: each ridge is paler than the one before it)
  const o = abs(p.xz.sub(AIR.land.zw)).sub(AIR.land.xy), out = smoothstep(10, 520, max(max(o.x, o.y), 0));
  const bank = n1.mul(0.6).add(n2.mul(0.4)); // 0 .. 1, about 0.5
  const k = far.mul(0.3).mul(bank.mul(1.9).add(0.05)).add(deep.mul(0.6).mul(bank.mul(0.9).add(0.5))).add(out.mul(far.mul(0.5).add(0.24)).mul(bank.mul(1.15).add(0.36))); // (in banks with clear gaps between them: an even veil was one flat brown or grey)
  return clamp(k.mul(exp(max(h, 0).mul(mix(float(-1 / 60), float(-1 / 170), out)))), 0, 0.94).mul(AIR.on);
};
export const hazeAt = Fn(([p, h]) => { // for solid things: with drifting banks and wisps
  const a = p.xz.sub(AIR.drift), n1 = texture(streaks(), a.mul(1 / 1500)).r, n2 = texture(streaks(), a.mul(1 / 560).add(AIR.drift.mul(-1 / 1900))).g;
  return hazeK(p, smoothstep(0.25, 0.75, n1), smoothstep(0.25, 0.75, n2), h);
});
export const mistPlain = Fn(([p]) => hazeK(p, float(0.5), float(0.5), p.y)); // for particles, by their middle (vertex shader: no texture)
// the mist's colour at a spot: lightning lights it up round where it strikes, and a little everywhere
export const mistCol = Fn(([p]) => {
  const d = p.xz.sub(AIR.bolt.xy).div(AIR.bolt.w), near = exp(dot(d, d).negate());
  return vec3(AIR.mist).add(vec3(0.62, 0.74, 1).mul(AIR.bolt.z).mul(near.mul(0.75).add(0.07)));
});
