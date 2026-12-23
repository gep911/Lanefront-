// Lanefront "next" renderer: the air over the battle, shared by every material. The storm's mist (the far sides of the view and
// the land past the map's edge fade into it), the wind and its gusts (trees, grass, flags and the grass's sheen follow them),
// and lightning lighting the mist from inside. Only numbers and shader nodes live here; storm.js moves them, stage.js uses them
// for the light, rig.js, world.js, fx.js and toon.js read them. With `on` at 0 (the model boards) nothing here shows.
import * as THREE from 'three/webgpu';
import { Fn, If, abs, clamp, dot, exp, float, length, max, mix, output, positionWorld, select, sin, smoothstep, texture, time, uniform, vec2, vec3, vec4 } from 'three/tsl';

// the wind blows from the south-west, the way smoke has always leaned
export const WIND = [0.894, -0.447];
// at most this many gusts at a time
const GUSTS = 4;

export const AIR = {
  on: uniform(0),                                   // 1: storm weather, 0: still, clear air
  dir: uniform(new THREE.Vector2(...WIND)),         // where the wind blows to (world x, z)
  calm: uniform(0.25),                              // the steady wind between gusts
  blows: uniform(0),                                // how many gusts there are now (0: the shaders skip them all)
  // each gust: the middle of its front (x, z) and which way it runs (x, z, one long); its strength, half width, length and a
  // number of its own (its shape)
  gusts: Array.from({ length: GUSTS }, () => ({ at: uniform(new THREE.Vector4(-1e6, 0, ...WIND)), is: uniform(new THREE.Vector4(0, 100, 300, 0)) })),
  drift: uniform(new THREE.Vector2()),              // how far the mist has blown (world px)
  mist: uniform(new THREE.Color('#8493a4')),        // the mist's colour as it is lit now
  focus: uniform(new THREE.Vector4(0, 0, 0, -1)),   // where the camera looks (x, z) and which way (x, z, one long)
  reach: uniform(700),                              // how far off the mist starts to close in (goes with the zoom)
  land: uniform(new THREE.Vector4(1376, 288, 0, 0)), // the map's half length, half depth, its middle (x, z)
  bolt: uniform(new THREE.Vector4(0, 0, 0, 500)),   // lightning: where it lights the mist (x, z), how bright, how wide
  lit: uniform(new THREE.Color(1, 1, 1))            // the light on what the lamps don't reach (smoke cards)
};

// a small tileable noise (R broad banks, G wisps)
function noiseTex() {
  const n = 128, d = new Uint8Array(n * n * 4); let s = 4711; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const layer = c => { const g = Array.from({ length: c * c }, R), at = (i, j) => g[((j + c) % c) * c + (i + c) % c]; return (u, v) => { const x = u * c, y = v * c, i = Math.floor(x), j = Math.floor(y); let a = x - i, b = y - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b; }; };
  const a = layer(3), b = layer(6), c = layer(12), e = layer(24);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const u = i / n, v = j / n, k = (j * n + i) * 4; d[k] = (a(u, v) * 0.55 + b(u, v) * 0.45) * 255; d[k + 1] = (b(u, v) * 0.4 + c(u, v) * 0.38 + e(u, v) * 0.22) * 255; d[k + 2] = 128; d[k + 3] = 255; }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}
let noise = null; const streaks = () => noise || (noise = noiseTex());
// how much a gust veils what it passes over: everywhere in it, and in its wisps on top
const VEIL = [0.03, 0.27];

// ---------------------------------------------------------------- wind
// A gust is a patch of moving air, not a wall of it: a bulging, ragged front, ragged sides, dying away behind.
// One gust over a spot: how strong it is there (0 none), and where in the gust the spot lies (along, across: its streaks' texture)
const oneGust = (p, g) => {
  const r = p.xz.sub(g.at.xy), al = dot(r, g.at.zw), ac = r.y.mul(g.at.z).sub(r.x.mul(g.at.w)), n = g.is.w, q = ac.div(g.is.y);
  const back = al.negate().sub(q.mul(q).mul(g.is.y).mul(0.5)).sub(sin(ac.mul(0.047).add(n)).mul(12)).sub(sin(ac.mul(0.017).add(n.mul(1.7))).mul(g.is.z).mul(0.07));
  const side = float(1).sub(smoothstep(0.35, 1, abs(q.add(sin(back.mul(0.011).add(n.mul(2.3))).mul(0.17)))));
  const env = smoothstep(0, g.is.z.mul(0.24), back).mul(float(1).sub(smoothstep(g.is.z.mul(0.38), g.is.z, back))).mul(side).mul(g.is.x);
  return { env, along: vec3(al, ac, n) };
};
// all of them over a spot: x: how strong, yzw: where in the strongest one it lies
const gustField = Fn(([p]) => {
  const o = vec4(0, 0, 0, 0).toVar();
  If(AIR.blows.greaterThan(0), () => { for (const g of AIR.gusts) { const { env, along } = oneGust(p, g); o.assign(select(env.greaterThan(o.x), vec4(env, along), o)); } });
  return o;
});
export const gustAt = Fn(([p]) => gustField(p).x); // p: world position
// a gust you can see: long wisps running with it. x: how strong the gust is there, y: the wisps (0 .. 1)
const wisps = f => { // (the height shifts the streaks, so they run along a wall too, not down it)
  const n1 = texture(streaks(), vec2(f.y.mul(1 / 460).add(f.w), f.z.mul(1 / 86))).g, n2 = texture(streaks(), vec2(f.y.mul(1 / 250).sub(time.mul(0.35)), f.z.mul(1 / 41).add(f.w))).g;
  return smoothstep(0.4, 0.74, n1.mul(0.62).add(n2.mul(0.38)));
};
export const gustSheen = Fn(([p]) => {
  const v = vec2(0, 0).toVar(); If(AIR.blows.greaterThan(0), () => { const f = gustField(p).toVar(); v.assign(vec2(f.x, wisps(f))); }); return v;
});
// how much of a gust's pale air lies over a spot (0 .. 0.35), thinner the higher up
const gustVeil = Fn(([p]) => {
  const v = float(0).toVar();
  If(AIR.blows.greaterThan(0), () => { const f = gustField(p).toVar(); v.assign(f.x.mul(wisps(vec4(f.xy, f.z.add(p.y.mul(0.8)), f.w)).mul(VEIL[1]).add(VEIL[0])).mul(exp(max(p.y, 0).mul(-1 / 240)))); });
  return v;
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

// ---------------------------------------------------------------- mist
// how much of the mist lies between the eye and a spot (0 .. 1): thicker away from where the camera looks (most towards the far
// side), much thicker past the map's edge, thin over the ground everywhere, thinner the higher up; n: the banks' shape there
const mistK = (p, n1, n2) => {
  const q = p.xz.sub(AIR.focus.xy), fw = dot(q, AIR.focus.zw), sd = q.x.mul(AIR.focus.w).sub(q.y.mul(AIR.focus.z));
  const e = length(vec2(select(fw.greaterThan(0), fw.mul(1.45), fw.mul(0.4)), sd)).div(AIR.reach);
  const far = smoothstep(0.42, 1.3, e);
  const o = abs(p.xz.sub(AIR.land.zw)).sub(AIR.land.xy), out = smoothstep(20, 620, max(max(o.x, o.y), 0));
  const bank = n1.mul(0.6).add(n2.mul(0.4)); // 0 .. 1, about 0.5
  const k = far.mul(0.56).mul(bank.mul(1.1).add(0.45)).add(out.mul(far.mul(0.55).add(0.32)).mul(bank.mul(0.5).add(0.75))).add(smoothstep(0.5, 0.85, bank).mul(0.09));
  return clamp(k.mul(exp(max(p.y, 0).mul(-1 / 170))), 0, 0.94).mul(AIR.on);
};
export const mistAt = Fn(([p]) => { // for solid things: with drifting banks and wisps
  const a = p.xz.sub(AIR.drift), n1 = texture(streaks(), a.mul(1 / 1500)).r, n2 = texture(streaks(), a.mul(1 / 560).add(AIR.drift.mul(-1 / 1900))).g;
  return mistK(p, smoothstep(0.25, 0.75, n1), smoothstep(0.25, 0.75, n2));
});
export const mistPlain = Fn(([p]) => mistK(p, float(0.5), float(0.5))); // for particles, by their middle (vertex shader: no texture)
// the mist's colour at a spot: lightning lights it up round where it strikes, and a little everywhere
export const mistCol = Fn(([p]) => {
  const d = p.xz.sub(AIR.bolt.xy).div(AIR.bolt.w), near = exp(dot(d, d).negate());
  return vec3(AIR.mist).add(vec3(0.62, 0.74, 1).mul(AIR.bolt.z).mul(near.mul(0.75).add(0.07)));
});
// the scene's fog node (every material with fog on): the mist, and over it the pale air a gust drives along. That way a gust shows
// over whatever it crosses, a base's paving and roofs as well as grass (GEP 2026-12-22: it went invisible over the base)
export const mistNode = () => Fn(() => {
  const p = positionWorld, c = mistCol(p).toVar();
  return vec4(mix(mix(output.rgb, c, mistAt(p)), c.mul(1.22).add(vec3(0.03, 0.028, 0.022)), gustVeil(p)), output.a);
})();
