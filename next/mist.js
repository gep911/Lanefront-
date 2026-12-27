// Lanefront "next" renderer: the low fog of the battle (GEP 2026-12-23: "denser, a lot closer to the ground, units who go through
// it momentarily part the fog, the fog closes up behind units, explosions momentarily also split the fog where they explode"; then
// "combat also displaces fog", its density "down like 10%", and "the place where the fog is displaced thinner than what it is now":
// the gaps a third narrower), and the air over it.
// Since 2026-12-26 ("as realistic as possible") it lies in banks, as fog does: in hollows, over water, in the woods and past the
// field's edge, about as deep as a soldier is high, with open ground between them and long, thin edges; hardly any inside the
// bases. The sun lights it, clouds, houses and trees throw their shadows on it, and it lies thickest in the early morning, in the
// evening and in a storm. It is no thing of its own: once the solid things are drawn, one half-size pass (airPass, for finish.js)
// works out for every pixel how much fog lies between the eye and the spot, so nothing is sorted and it costs no draw call.
// It has a body ("reads as brushed white paint", said every critic of the flat one): the pass walks the last bit of the way to the spot in a
// few steps. The fog's top is a soft landscape of its own, broad swells and small billows that drift at two speeds, high in the middle of
// a bank and torn into low wisps at its edge; each step lies so far under that top, and the deeper it lies the less sun gets to it. So the
// tops are lit, the sides toward the sun warm, the insides blue, and what stands in it has its feet hidden and its head free.
//   land   a coarse map of the ground's height under the fog and of where fog gathers, made once a map
//   open   a finer one of where the fog is parted: units, blasts and the fighting push it aside here on the processor, it closes
//          by itself
// The far sides' haze (air.js) lies behind it, and over it a thin mist as high as a house, in which the sun's shafts show. It shows
// only what the player sees: hidden enemies leave no trail.
import * as THREE from 'three/webgpu';
import { Fn, If, abs, clamp, dot, exp, float, ivec2, length, max, min, mix, normalize, pow, renderGroup, screenCoordinate, smoothstep, texture, time, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { AIR, WIND, gustAt, hazeAt, streaks } from './air.js';
import { beyond, foughtAt, frontAt, gapAt, roundAt, skyLeft, throughClouds } from './front.js';
import { V, load, rayAt } from './frame.js';
import { SUN, cloudTex, skyNode } from './sky.js';
import { lumOf } from './light.js';
import { U, fogNode } from './rig.js';

const TOP = 12;        // how high it lies thick over level ground, about (px: a soldier is 13 tall)
const HIGH = 25;       // how high its billows reach in the middle of a bank
const SOFT = 9;        // how softly their tops end (px)
const DENSE = 0.062;   // how fast it hides what is behind it (per px of the way through)
const MOST = 0.84;     // what it hides at its thickest
export const TALL = 80; // how high the thin mist over it stands

const map2 = (type, format) => { const n = format === THREE.RedFormat ? 1 : 4, t = new THREE.DataTexture(type === THREE.HalfFloatType ? new Uint16Array(4 * n) : new Uint8Array(4 * n), 2, 2, format, type); t.magFilter = t.minFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; return t; };
const landTex = map2(THREE.HalfFloatType, THREE.RGBAFormat), openTex = map2(THREE.UnsignedByteType, THREE.RedFormat);
const all = v => uniform(v).setGroup(renderGroup);
export const LOW = {
  on: all(0), land: texture(landTex), landAt: all(new THREE.Vector4()), open: texture(openTex), openAt: all(new THREE.Vector4()),
  cover: all(0.34), // the share of open country the banks lie on (stage.js sets it by the hour and the weather)
  thin: all(1),     // how thick the thin mist is, beside a fair noon's
  dry: all(0.94),   // how much of it goes where armies fight (front.js)
  white: all(0.38), // how much of the light falling on it the fog throws back
  glow: all(0),     // 1 by a low sun and by the moon (stage.js): the air toward the light is bright and thick, away from it clear
  gilt: all(new THREE.Vector3(1, 1, 1)), // what dust makes of the sunlight that shows in the air (stage.js: gold in the evening)
  shafts: all(0),   // how much the light that falls through the holes in the clouds shows in the air (stage.js)
  curtain: all(0),  // how thick the rain hangs behind the fight
  still: all(0)     // how evenly the banks are lit, 0 .. 1 (stage.js: by the moon nearly alike, or the one that lay in a gap of the clouds stood there as a lone white ghost)
};
const ROOF = 300, SHAFTS = 4; // how high up (px) the air shows shafts of light and curtains of rain; how many looks on the way through it
const at = (t, m, q) => t.sample(vec2(q.x.mul(m.x).add(m.y), q.y.mul(m.z).add(m.w))).level(float(0)); // (a fixed level: these are read inside branches)
const noise = q => texture(streaks(), q).level(float(0)), banks = q => texture(cloudTex(), q).level(float(0));

// how high the fog's top stands at a spot, beside what the bank there has: broad swells and, near the eye, small billows on them, that slide
// over each other with the wind. (From far off the smallest ones would be a crumpled pattern: `fine`)
const swell = (q, fine) => {
  const a = noise(q.sub(AIR.drift.mul(0.55)).mul(1 / 620).add(vec2(0.37, time.mul(0.0012)))), b = noise(q.sub(AIR.drift.mul(1.05)).mul(1 / 250).sub(vec2(time.mul(0.0035), 0)));
  return a.r.mul(0.32).add(a.g.mul(0.24)).add(b.r.mul(0.26)).add(mix(float(0.09), b.g.mul(0.18), fine));
};
// the low fog between the eye and a spot: how much of it (0 .. 1), how much sun its lit parts have, how much of the sky's light. land:
// what the land map says there; E: the way to the eye; away: how far that is
function lowAt(p, land, E, away, steps, more) { // more: how many more banks lie here than the weather brings (behind a fight)
  const out = vec3(0, 1, 1).toVar(), h = p.y.sub(land.x).toVar();
  // (from far off a bank a few px high with a crisp top and an edge that stops was a flat pale strip lying on the grass. So with the distance it stands higher, its
  // top and its edges run out ever wider, and what is left of it is a soft rise and fall)
  const off = smoothstep(160, 820, away).toVar(), high = mix(float(HIGH), float(HIGH * 1.7), off).toVar(), soft = mix(float(SOFT), float(SOFT * 2), off).toVar();
  If(h.lessThan(high).and(LOW.on.greaterThan(0)), () => {
    const up = max(abs(E.y), 0.26).toVar(), fine = smoothstep(700, 1500, away).oneMinus().toVar(), a = p.xz.sub(AIR.drift.mul(0.6)).toVar();
    // the banks, drawn out along the wind: where the land gathers fog they lie sooner
    const bank = banks(vec2(a.x.mul(WIND[0]).add(a.y.mul(WIND[1])).mul(1 / 1900), a.y.mul(WIND[0]).sub(a.x.mul(WIND[1])).mul(1 / 1050)).add(0.31)).r.sub(LOW.cover.oneMinus()).add(land.z.mul(0.46)).add(more), much = smoothstep(off.mul(-0.14).sub(0.2), off.mul(0.14).add(0.36), bank).toVar();
    If(much.greaterThan(0.004), () => {
      // where it has been pushed aside it lies lower and thinner: ragged, and it only fades out toward the edge. No thicker rim there: that drew
      // a pale line round every unit (GEP: "make that outline invisible, it looks like the unit is being circled")
      const foot = p.xz.add(E.xz.mul(max(float(TOP).sub(h), 0).mul(0.5).div(up).min(16))).toVar(), rag = noise(a.mul(1 / 190)).rg.sub(0.5).toVar();
      const v = at(LOW.open, LOW.openAt, foot.add(rag.mul(11))).r.toVar(), gap = smoothstep(0.04, 0.9, v.add(rag.x.mul(smoothstep(0, 0.5, v)).mul(0.6))).mul(0.96).toVar();
      const low = max(h, 0).toVar(), way = high.sub(low).div(up).min(high.mul(2.4)).min(away).toVar(), dl = way.div(steps).toVar(), left = float(1).toVar(), lit = float(0).toVar(), open = float(0).toVar(), first = float(0).toVar();
      const full = much.mul(1.35).sub(0.36).sub(gap.mul(1.3)).toVar(), torn = rag.y.add(0.5).mul(0.9).toVar(), veil = much.mul(gap.oneMinus()).mul(0.13).toVar(), thin = land.y.mul(gap.mul(0.7).oneMinus()).mul(gustAt(p).mul(0.4).oneMinus()).mul(DENSE).toVar(), sink = float(0.075).div(max(SUN.dir.y, 0.3)).toVar();
      const rough = mix(float(1), float(2.5), fine).toVar(); // (from afar a torn edge is a hard outline, a flat cloud lying on the grass: there a bank just thins out)
      for (let i = steps - 1; i >= 0; i--) { // from the eye's side down to the spot
        const t = dl.mul(i + 0.5), q = p.xz.add(E.xz.mul(t)), y = low.add(up.mul(t)), sw = swell(q, fine).toVar(), core = full.add(sw.sub(0.5).mul(rough)).clamp(0, 1).toVar(), body = core.sub(core.oneMinus().mul(torn).mul(off.mul(0.3).oneMinus())).max(0).toVar(), under = body.add(veil).mul(high).sub(y).toVar(); // (torn: a bank's edge is eaten into wisps)
        const k = smoothstep(0, soft, under).mul(dl).mul(thin).mul(smoothstep(0, 0.8, body).mul(0.7).add(0.3)).negate().exp().oneMinus().mul(left).toVar();
        lit.addAssign(k.mul(max(under, 0).mul(sink).negate().exp())); open.addAssign(k.mul(y.div(high).mul(0.6).add(0.55))); left.subAssign(k); if (i === steps >> 1) first.assign(sw);
      }
      const some = max(left.oneMinus(), 1e-3), toSun = SUN.dir.xz.div(max(length(SUN.dir.xz), 0.05)), side = first.sub(swell(p.xz.add(E.xz.mul(way.mul(0.5))).add(toSun.mul(mix(float(40), float(20), fine))), fine)); // (side: does it fall away toward the light there, or rise; what stands up in a bank always shows through it: a whole tree in the fog's colour, before clear ground, was a hole cut out of paper)
      out.assign(vec3(left.oneMinus().mul(LOW.on).mul(MOST).mul(smoothstep(3, 14, h).mul(-0.55).add(1)), lit.div(some).mul(clamp(side.mul(9.5).add(1), 0.16, 2.3)), open.div(some)));
    });
  });
  return out;
}
// how much more light the mist sends on the way it was going already (1: the same everywhere); g: how much
const onward = (c, g) => float(1 - g * g).div(pow(max(float(1 + g * g).sub(c.mul(2 * g)), 0.02), 1.5));
export const skyToward = d => skyNode.sample(d.xz.div(max(d.y, 0).add(1)).mul(0.5).add(0.5)).level(float(0)).rgb;

// everything between the eye and each pixel: rgb the light it adds, a how much of what is behind still comes through
export const airPass = fine => Fn(() => {
  const p = ivec2(screenCoordinate.xy).toVar(), z = load('far2', p).r, ray = rayAt(vec2(p).mul(2).add(0.5).mul(V.size.zw)).toVar(), P = V.eye.add(ray.mul(min(z, 5200))).toVar(), E = normalize(ray).negate().toVar();
  const veil = load('veil', p).toVar(), land = at(LOW.land, LOW.landAt, P.xz).toVar();
  If(land.w.greaterThan(0.5).and(P.y.lessThan(land.x.sub(0.15))), () => { P.addAssign(E.mul(land.x.sub(P.y).div(max(E.y, 0.1)))); }); // (under water: the fog lies on the sheet, not on the bed)
  const ahead = dot(P.xz.sub(AIR.focus.xy), AIR.focus.zw).div(AIR.reach).toVar(); // (how far behind the middle of the picture the spot lies, before it below 0: right at the camera's feet a bank is a smudge on the lens)
  const away = length(V.eye.sub(P)).toVar(), h = P.y.sub(land.x), hot = frontAt(P.xz).toVar(), air = SUN.air.mul(skyLeft(P.xz)).toVar(), low = lowAt(P, land, E, away, fine ? 4 : 2, beyond(P.xz).mul(hot.oneMinus()).mul(0.17)).mul(vec3(smoothstep(-0.5, -0.08, ahead).mul(0.78).add(0.22), 1, 1)).mul(vec3(smoothstep(0.06, 0.6, foughtAt(P.xz)).mul(LOW.dry).oneMinus(), 1, 1)).toVar(), c = dot(SUN.dir, E).negate().toVar(), far = hazeAt(P, h).mul(AIR.far).mul(mix(float(1), smoothstep(-0.45, 0.75, c).mul(0.5).add(0.6), LOW.glow)).toVar();
  // (past the lane's edge the haze lies in the hollows and the brows stand out of it: so each crest has an edge, dark before the pale hollow behind it)
  const past = abs(P.xz.sub(AIR.land.zw)).sub(AIR.land.xy).toVar(); far.mulAssign(mix(float(1), clamp(land.z.mul(1.05).add(0.95), 0.4, 1.4), smoothstep(-10, 70, max(past.x, past.y)))); far.assign(min(far, 0.94));
  // (out of the player's sight the low fog is dim, like the ground it lies on)
  const seen = mix(float(1), at(fogNode, U.fogXf, P.xz).r, U.fogOn), sun = SUN.col.mul(SUN.flash), rgb = vec3(0).toVar(), a = float(1).toVar(), over = (col, k) => { rgb.assign(mix(rgb, col, k)); a.mulAssign(k.oneMinus()); };
  const strike = P.xz.sub(AIR.bolt.xy).div(AIR.bolt.w), bolt = vec3(0.62, 0.74, 1).mul(AIR.bolt.z).mul(exp(dot(strike, strike).negate()).mul(0.75).add(0.07)); // (lightning lights it up round where it strikes)
  // (what it glows with in the shade has been through much of it: no pure blue of the sky, which lay as violet smudges on a warm field. And by a low light a little of the sun gets round into every bank)
  const murk = mix(air, vec3(lumOf(air)).mul(mix(vec3(1), SUN.hue, LOW.glow.mul(0.3).add(0.1))), 0.6).toVar();
  // (behind a fight every bank has the same quiet share of the sun: where a hole in the clouds fell on one it was a cream-white patch with a hard edge, the brightest spot of the picture, over empty land)
  const far_ = max(beyond(P.xz), smoothstep(0.35, 1.1, ahead).mul(0.85)).toVar(), sunny = mix(max(mix(veil.r, veil.b, 0.6), LOW.glow.mul(0.26)), float(0.3), max(far_.mul(0.8), LOW.still));
  over(sun.mul(sunny).mul(seen.mul(0.88).add(0.12)).mul(low.y).mul(mix(float(0.8), onward(c, 0.45), 0.35)).mul(LOW.glow.mul(0.5).add(1.5)).add(murk.mul(LOW.glow.mul(-0.35).add(1.9)).mul(low.z)).add(bolt).mul(LOW.white).mul(far_.mul(-0.42).add(1)).mul(roundAt(P.xz).mul(beyond(P.xz).oneMinus()).mul(-0.34).add(1)).mul(mix(U.dark, float(1), seen)), low.x);
  const rim = skyToward(normalize(vec3(E.x.negate(), 0.12, E.z.negate())));
  over(mix(rim, SUN.air, 0.45).mul(beyond(P.xz).mul(0.04).add(0.82)).mul(LOW.glow.mul(-0.27).add(1)).add(sun.mul(mix(veil.b, float(0.45), far_.mul(0.55))).mul(onward(c, 0.5)).mul(LOW.glow.mul(0.17).add(0.1)).mul(far_.mul(-0.5).add(1))).add(bolt.mul(0.5)), far); // (never brighter than the sunlit ground of the fight)
  // the thin mist: the way through it is as long as the eye looks along the ground. (Hardly any over the fight: it laid a grey veil on it)
  // (and little of it on the near ground, which stays dark and rich: the air fills up behind the fight)
  const back = smoothstep(-0.2, 0.75, ahead).toVar(), gilt = sun.mul(LOW.gilt).toVar();
  if (fine) { const way = max(float(TALL).sub(max(h, 0)), 0).div(max(E.y, 0.3)).min(away), k = exp(way.mul(LOW.thin).mul(back.mul(0.75).add(0.25)).mul(mix(float(1), smoothstep(-0.4, 0.8, c).mul(0.95).add(0.35), LOW.glow)).mul(max(smoothstep(0.08, 0.6, hot), smoothstep(0.3, 0.8, gapAt(P.xz))).mul(-0.72).add(1)).mul(-0.00115)).oneMinus(); over(gilt.mul(veil.b).mul(onward(c, 0.4)).mul(far_.mul(-0.26).add(0.66)).add(murk.mul(0.5)).add(bolt.mul(0.4)), k); }
  // The holes in the clouds: what hangs in the air shows each as a slanting shaft. And in a storm the rain hangs in grey curtains behind the
  // fight, bright where the gap in the lid stands behind them.
  // A shaft is told by the plane it lies in with the eye: all looks along one sight line see the same strands, so they do not wash each other out and
  // one can count them. Where that plane meets the line across the ground through what the camera looks at is the strand's number: it stays where it
  // is in the land as the camera moves
  if (fine) If(LOW.shafts.greaterThan(1e-6), () => {
    const way = max(float(ROOF).sub(max(h, 0)), 0).div(max(E.y, 0.12)).min(away.mul(0.88)).toVar(), lean = SUN.dir.xz.div(max(SUN.dir.y, 0.52)).toVar(), got = float(0).toVar();
    If(LOW.curtain.greaterThan(1e-6).and(back.greaterThan(0.01)), () => {
      const rain = float(0).toVar(), side = normalize(V.right.xz.add(vec2(1e-5, 0))).toVar();
      for (let i = 0; i < 3; i++) { const q = P.add(E.mul(way.mul((i + 0.5) / 3))).toVar(), lines = noise(vec2(dot(q.xz, side).mul(1 / 240), q.y.mul(1 / 1300).add(time.mul(0.05)))).g; rain.addAssign(smoothstep(0.42, 0.62, noise(q.xz.mul(1 / 1150).sub(AIR.drift.mul(1 / 1600))).r).mul(lines.mul(0.9).add(0.55))); }
      over(mix(rim, SUN.air, 0.3).mul(1.05).add(bolt.mul(0.8)), rain.div(3).mul(way).mul(back).mul(LOW.curtain).negate().exp().oneMinus().mul(0.8));
    });
    for (let i = 0; i < SHAFTS; i++) {
      const q = P.add(E.mul(way.mul((i + 0.5) / SHAFTS))).toVar(), y = max(q.y.sub(land.x), 0).toVar(), g = q.xz.sub(lean.mul(y)).toVar();
      got.addAssign(smoothstep(0.3, 0.95, throughClouds(vec3(g.x, 0, g.y))).mul(y.div(ROOF).oneMinus().max(0).mul(0.6).add(0.4)));
    }
    const goes = d => d.xz.sub(lean.mul(d.y)), mid = goes(V.fwd).toVar(), dc = mid.div(max(length(mid), 0.05)).toVar(), dp = goes(ray).toVar(), over_ = V.eye.xz.sub(lean.mul(V.eye.y)).toVar();
    const s = dot(over_, vec2(dc.y.negate(), dc.x)).add(dot(AIR.focus.xy.sub(over_), dc).mul(dot(dp, vec2(dc.y.negate(), dc.x)).div(max(dot(dp, dc), 0.12)))).toVar();
    const strand = noise(vec2(s.sub(dot(AIR.drift, vec2(0.25))).mul(1 / 620), time.mul(0.004))).toVar(), beam = smoothstep(0.26, 0.8, strand.g).mul(0.62).add(smoothstep(0.28, 0.8, strand.r).mul(0.38)).toVar(); // (soft sides: a beam with a hard edge drew the eye to empty land)
    over(gilt.mul(onward(c, 0.45)).mul(seen.mul(0.8).add(0.2)), got.div(SHAFTS).mul(beam.mul(0.97).add(0.03)).mul(way).mul(LOW.shafts).mul(back.mul(0.86).add(0.14)).mul(smoothstep(0.1, 0.7, hot).mul(-0.6).add(1)).negate().exp().oneMinus());
  });
  // No haze outshines the ground the armies stand on: what the air is as bright as, where one sees nothing but air, closes in on that behind what the camera looks at. (By a low
  // sun the whole upper third was a cream-white glare over empty land, and the eye went there and not to the fight)
  const glare = lumOf(rgb).div(max(a.oneMinus(), 0.02)).toVar(), top = lumOf(sun).mul(0.1).add(lumOf(air).mul(0.3)).add(lumOf(bolt).mul(0.6)).toVar(); // (as bright as pale earth in the sun; lightning may light it up)
  rgb.mulAssign(mix(float(1), top.add(glare.sub(top).max(0).mul(0.2)).div(max(glare, 1e-3)).min(1), smoothstep(0.05, 0.5, ahead)));
  return vec4(rgb, a);
})();

// ---------------------------------------------------------------- the maps behind it
const sstep = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
function fill(tex, data, w, h) { tex.image = { data, width: w, height: h }; tex.dispose(); tex.needsUpdate = true; }

export function createLowFog(S) {
  // ---- the land: the fog's floor is the ground smoothed out, so hollows fill up and ridges stand out
  const LC = 12, PAST = 900;
  function build(world) {
    const M = 130, x0 = -PAST, y0 = -M - PAST, w = Math.round((S.W + 2 * PAST) / LC) + 1, h = Math.round((S.H + 2 * M + 2 * PAST) / LC) + 1, n = w * h;
    const G = new Float32Array(n), wet = new Uint8Array(n), sea = world.map && world.map.sea;
    const far = (x, y) => { const v = world.ground(x, y); return sea && v < world.water ? world.water : v; };
    const inside = (x, y) => x >= 0 && x <= S.W && y >= -M && y <= S.H + M;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const x = x0 + i * LC, y = y0 + j * LC, k = j * w + i;
      if (inside(x, y)) { const s = world.surface(x, y); G[k] = s != null ? s : world.hG ? world.hG(x, y) : world.hS(x, y); wet[k] = s != null ? 1 : 0; }
      else if (!(i % 4) && !(j % 4) || i === w - 1 || j === h - 1) { G[k] = far(x, y); if (sea && G[k] <= world.water + 0.01) wet[k] = 1; }
      else G[k] = NaN;
    }
    // (past the edge the hills are broad: every fourth point, the rest between them)
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = j * w + i; if (G[k] === G[k]) continue;
      const i0 = i - i % 4, j0 = j - j % 4, i1 = Math.min(w - 1, i0 + 4), j1 = Math.min(h - 1, j0 + 4), tx = (i - i0) / Math.max(1, i1 - i0), ty = (j - j0) / Math.max(1, j1 - j0), v = (a, b) => { const q = G[b * w + a]; return q === q ? q : far(x0 + a * LC, y0 + b * LC); };
      G[k] = (v(i0, j0) * (1 - tx) + v(i1, j0) * tx) * (1 - ty) + (v(i0, j1) * (1 - tx) + v(i1, j1) * tx) * ty; if (sea && G[k] <= world.water + 0.01) wet[k] = 1;
    }
    let A = G.slice(), B = new Float32Array(n);
    const blur = (r, dx, dy, W, H) => { for (let b = 0; b < H; b++) { let sum = 0; const g = i => A[(i < 0 ? 0 : i >= W ? W - 1 : i) * dx + b * dy]; for (let i = -r; i <= r; i++) sum += g(i); for (let i = 0; i < W; i++) { B[i * dx + b * dy] = sum / (2 * r + 1); sum += g(i + r + 1) - g(i - r); } } [A, B] = [B, A]; };
    for (let i = 0; i < 2; i++) { blur(2, 1, w, w, h); blur(2, w, 1, h, w); }
    const near = A.slice(); for (let i = 0; i < 4; i++) { blur(5, 1, w, w, h); blur(5, w, 1, h, w); } // (A: the land a hundred px round about)
    const D = new Uint16Array(n * 4), half = THREE.DataUtils.toHalfFloat, yard = S.FRONT_X || S.BUILD_X || S.BASE_W;
    // the woods on the field hold fog (those past its edge: world.woodsAt)
    const wood = new Float32Array(n); for (const wd of (world.map && world.map.woods) || []) for (const c of wd.blob || []) { const r = c.r + 14, i0 = Math.max(0, Math.floor((c.x - r - x0) / LC)), i1 = Math.min(w - 1, Math.ceil((c.x + r - x0) / LC)), j0 = Math.max(0, Math.floor((c.y - r - y0) / LC)), j1 = Math.min(h - 1, Math.ceil((c.y + r - y0) / LC)); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const d = Math.hypot(x0 + i * LC - c.x, y0 + j * LC - c.y) / r; if (d < 1) wood[j * w + i] = Math.max(wood[j * w + i], sstep((1 - d) * 2)); } }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = j * w + i, g = G[k], x = x0 + i * LC, e = (a, b) => G[b * w + a], sx = e(Math.min(w - 1, i + 1), j) - e(Math.max(0, i - 1), j), sy = e(i, Math.min(h - 1, j + 1)) - e(i, Math.max(0, j - 1)), steep = Math.hypot(sx, sy) / (2 * LC), over = g - near[k];
      const floor = wet[k] ? g : Math.max(g - 5, Math.min(g + 7, near[k]));
      let much = 1 - 0.8 * sstep((steep - 0.3) / 0.7) - 0.3 * sstep(over / 10) - 0.6 * sstep((g - A[k] - 3) / 14); // (it slides off steep sides and thins out on tops)
      if (wet[k]) much *= 0.6; // (the water shows through)
      const y = y0 + j * LC, d = Math.min(x, S.W - x), past = Math.max(Math.max(-x, x - S.W), Math.max(-M - y, y - S.H - M)), home = (1 - sstep((d - yard) / 150)) * (1 - sstep(past / 170)); much *= 1 - 0.55 * home; // (hardly any in the yards: people build there)
      // where it gathers: hollows, water, woods and the land past the field's edge; not on swells and hills, not in the yards
      const trees = inside(x, y) ? wood[k] : world.woodsAt ? world.woodsAt(x, y) : 0, off = sstep((Math.max(-y, y - S.H, -x, x - S.W) - 10) / 60);
      let gather = Math.max(-0.7, Math.min(0.75 - 0.5 * off, (near[k] - g) / 9)) - 0.12 * wet[k] + 0.45 * trees * (1 - 0.5 * off) + 0.24 * sstep(past / 420) - 0.95 * home - 0.16; // (past the edge the hollows are deep and long: filled to the brim they were flat white bands behind every crest)
      if (world.map && world.map.roll) gather -= 0.5 * sstep((g - 6) / 20);
      D[k * 4] = half(floor); D[k * 4 + 1] = half(Math.max(0.1, much)); D[k * 4 + 2] = half(Math.max(-1.2, Math.min(1.2, gather))); D[k * 4 + 3] = half(wet[k] ? 1 : 0);
    }
    fill(landTex, D, w, h);
    LOW.landAt.value.set(1 / (LC * w), (-x0 + S.W / 2 + LC / 2) / (LC * w), 1 / (LC * h), (-y0 + S.MID + LC / 2) / (LC * h));
    fresh(); LOW.on.value = 1;
  }

  // ---- where it is parted: 0 closed, 1 open; over 1: open for longer
  // Gone through some thirty times a second, not with every picture: a soldier walks a hand's breadth in that time, and the gaps have soft
  // edges. now: how much time this picture works off; 0: the map rests, only a shove or a shot is entered in it
  let C = 4, w = 0, h = 0, F = null, bytes = null, lo = null, hi = null, dirty = false, owe = 0, now = 0; const M = 130, PACE = 1 / 31, blasts = [], time = dt => dt > 0 ? Math.max(now, dt >= PACE ? dt : 0) : 0;
  function fresh() {
    C = S.W * (S.H + 2 * M) > 3e6 ? 5 : 4; const nw = Math.round(S.W / C), nh = Math.round((S.H + 2 * M) / C);
    if (nw !== w || nh !== h) { w = nw; h = nh; F = new Float32Array(w * h); bytes = new Uint8Array(w * h); lo = new Int32Array(h); hi = new Int32Array(h); fill(openTex, bytes, w, h); }
    LOW.openAt.value.set(1 / (C * w), S.W / 2 / (C * w), 1 / (C * h), (S.MID + M) / (C * h));
    clear();
  }
  function clear() { blasts.length = 0; owe = now = 0; if (!F) return; F.fill(0); bytes.fill(0); lo.fill(w); hi.fill(-1); dirty = false; openTex.needsUpdate = true; }
  // push it aside round (x, z), radius r: up to `v` in the middle, less toward the rim; k: how much of the way there this time;
  // edge: a blast's own ragged outline (ragged())
  function part(x, z, r, v, k, edge) {
    const f = F, cx = (x + S.W / 2) / C - 0.5, cy = (z + S.MID + M) / C - 0.5, q = r / C, q2 = q * q, dv = v / q2, j1 = Math.min(h - 2, Math.floor(cy + q));
    for (let j = Math.max(1, Math.ceil(cy - q)); j <= j1; j++) {
      const dy = j - cy, dy2 = dy * dy, wide = Math.sqrt(Math.max(0, q2 - dy2)), i0 = Math.max(1, Math.ceil(cx - wide)), i1 = Math.min(w - 2, Math.floor(cx + wide)); if (i1 < i0) continue;
      if (i0 < lo[j]) lo[j] = i0; if (i1 > hi[j]) hi[j] = i1;
      let n = j * w + i0, dx = i0 - cx; const end = n + i1 - i0;
      if (!edge) { const top = v - dy2 * dv; for (; n <= end; n++, dx++) { const was = f[n], t = top - dx * dx * dv - was; if (t > 0) f[n] = was + t * k; } continue; } // (six hundred units do this thirty times a second: the plain way round first)
      for (; n <= end; n++, dx++) {
        const s = Math.abs(dx) + Math.abs(dy), p = s > 0 ? dy / s : 0, a = (dx < 0 ? 2 - p : p < 0 ? 4 + p : p) * 32, b = a | 0, d = (dx * dx + dy2) / q2 * (edge[b] + (edge[b + 1] - edge[b]) * (a - b)); if (d >= 1) continue;
        const t = v * (1 - d) - f[n]; if (t > 0) f[n] += t * k;
      }
    }
  }
  // how far a blast reaches (lobes: in each of 32 directions), as part() looks it up: 1 / reach^2, by a stand-in for the angle that costs
  // a division, 0 .. 4 once round (dy / (|dx| + |dy|) in the first quarter): a big blast asks for it ten thousand times
  const ragged = lobes => Float32Array.from({ length: 129 }, (_, i) => { const q = Math.min(3, i >> 5), f = i / 32 - q, a = (q * Math.PI / 2 + Math.atan2(f, 1 - f)) / 6.28319 * 32, b = Math.floor(a), l = lobes[b & 31] + (lobes[(b + 1) & 31] - lobes[b & 31]) * (a - b); return 1 / (l * l); });
  return {
    build, clear, get field() { return { F, w, h, C }; },
    // a frame: it closes a little everywhere, the blasts go on opening
    begin(dt) {
      now = 0; if (!F || !(dt > 0)) return; owe += dt; if (owe < PACE) return; now = dt = Math.min(owe, 0.1); owe = 0; const f = F, less = 0.2 * dt, more = 0.24 * dt;
      for (let j = 0; j < h; j++) {
        let a = lo[j], b = hi[j]; if (a > b) continue;
        const r = j * w; for (let n = r + a, e = r + b; n <= e; n++) { const v = f[n]; if (v > 0) { const u = v - less - more * (v < 1.2 ? v : 1.2); f[n] = u > 0 ? u : 0; } }
        while (a <= b && f[r + a] === 0) bytes[r + a++] = 0; while (b >= a && f[r + b] === 0) bytes[r + b--] = 0;
        if (a > b) { lo[j] = w; hi[j] = -1; } else { lo[j] = a; hi[j] = b; } dirty = true;
      }
      for (let i = blasts.length - 1; i >= 0; i--) { const b = blasts[i]; b.t += dt; const u = Math.min(1, b.t / b.rise); part(b.x, b.z, b.r * (0.35 + 0.65 * u * (2 - u)), b.v, 1, b.edge); if (u >= 1) blasts.splice(i, 1); }
    },
    // someone on the ground at (x, z), r wide, at this speed: whoever stands still only thins it round them; act: 1 as they strike
    // or fire, 0 a third of a second later
    unit(x, z, r, speed, dt, act = 0) { const t = time(dt); if (F && t > 0) part(x, z, 5 + r + 2 * act, 0.4 + 0.72 * Math.min(1, speed / 14 + 0.6 * act), Math.min(1, t * 9)); },
    // a building's plot, r wide: half the fog, for as long as it stands (what stands round it would be lost in it)
    // v: more than half where it has come down and its pieces lie low
    plot(x, z, r, dt, v = 0.66) { const t = time(dt); if (F && t > 0) part(x, z, r, v, Math.min(1, t * 9)); },
    // one shove, r wide: a muzzle's breath, a blow, a shot striking (v: 0.4 thins it for a moment .. 1 clears it)
    shove(x, z, r, v) { if (F) part(x, z, r, v, 0.85); },
    // along the way of a shot or a beam, from h0 to h1 over the ground: only where that runs through the fog
    furrow(x0, z0, x1, z1, r, v, h0 = 0, h1 = 0) {
      const top = TOP + 3; if (!F || (h0 > top && h1 > top)) return;
      const a = h0 > top ? (h0 - top) / (h0 - h1) : 0, b = h1 > top ? (top - h0) / (h1 - h0) : 1, n = Math.min(80, Math.ceil(Math.hypot(x1 - x0, z1 - z0) * (b - a) / (r * 0.6)));
      for (let i = 0; i <= n; i++) { const t = a + (b - a) * (n ? i / n : 1); part(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, r, v, 0.85); }
    },
    // an explosion, its fire s wide
    blast(x, z, s) { if (F) { const r = Math.min(230, 6 + s * 0.78), p = [3, 5, 8, 13].map(n => [n, Math.random() * 6.283]), lobes = Array.from({ length: 32 }, (_, i) => 0.84 + p.reduce((v, [n, o]) => v + Math.sin(i / 32 * 6.28319 * n + o) * (0.13 - n * 0.006), 0)); blasts.push({ x, z, r, edge: ragged(lobes), t: 0, rise: 0.16 + r * 0.0023, v: 1.3 + Math.min(0.7, r / 110) }); if (blasts.length > 60) blasts.shift(); } },
    end() {
      if (!dirty) return; dirty = false; const f = F, to = bytes;
      for (let j = 0; j < h; j++) for (let n = j * w + lo[j], e = j * w + hi[j]; n <= e; n++) { const v = f[n]; to[n] = v >= 1 ? 255 : v * 255; }
      openTex.needsUpdate = true;
    }
  };
}
