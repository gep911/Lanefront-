// Empires Front 3D view: the battle's picture, from bare light to the finished frame (GEP 2026-12-26). In this order:
//   1  the sun's shadow map (light.js), and the smoke in its way (smoke.js)
//   2  everything solid, in linear HDR light, as if the sun reached all of it
//   3  how far away each pixel is; how much sun and open sky each one gets (soft shadows, ambient occlusion); the fog before it
//      (mist.js). At half size: these change slowly from pixel to pixel
//   4  the three put together at full size: the light, its shadows and the fog over them
//   5  water, smoke, fire and the player's marks over that
//   6  the finish: bloom from what is brighter than 1.0 (half size), depth of field, tone mapping, a grade of lift, gamma and gain,
//      vignette 0.3, grain 0.04, chromatic aberration 0.0015, sRGB, and SMAA last
// Each effect has a switch (`on`), so a test can look at one alone. The graphics levels leave the dearer ones out (stage.js LEVELS).
import * as THREE from 'three/webgpu';
import { Fn, If, Loop, abs, acesFilmicToneMapping, acos, agxToneMapping, cos, clamp, cross, dot, exp, float, floor, hash, int, interleavedGradientNoise, ivec2, length, max, min, mix, normalize, pow, screenCoordinate, screenUV, select, sign, sin, smoothstep, sRGBTransferOETF, step, texture, uniform, vec2, vec3, vec4, vogelDiskSample, renderGroup } from 'three/tsl';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import { FOGGY, PIC, V, load, pic, rayAt, spotAt, target } from './frame.js';
import { SHADE, inShade, lumOf } from './light.js';
import { SUN } from './sky.js';
import { FRONT, beyond, frontAt, gapAt, roundAt, skyLeft, throughClouds } from './front.js';
import { HEARTH, hearthAt } from './hearth.js';
import { TALL, airPass } from './mist.js';
import { faded, sightAt } from './rig.js';
import { createSmokeShade, throughSmoke } from './smoke.js';

const all = (v, t) => uniform(v, t).setGroup(renderGroup), B8 = { type: THREE.UnsignedByteType };
// a pass: a rectangle over the whole of a picture
function pass(name, frag, o = {}) {
  const m = new THREE.NodeMaterial(); m.name = name; m.fragmentNode = frag; m.depthTest = m.depthWrite = false; m.blending = o.blend || THREE.NoBlending; m.transparent = !!o.blend; m.fog = false; m.lights = false;
  if (o.over) { m.blending = THREE.CustomBlending; m.transparent = true; m.blendSrc = THREE.SrcAlphaFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor; } // (what lies in the picture's alpha stays: the glow's pictures carry how bright the battle is there)
  const q = new THREE.QuadMesh(m); q.name = name; return q;
}
const here = () => ivec2(screenCoordinate.xy);
// A single pixel that is no number (NaN, infinity) would run through the whole glow and stand there as a black square. So whoever reads
// the picture first takes such a one for black. (Asked, not cut off with min and max: with those each graphics card does as it likes)
const sane = c => Fn(() => { const v = vec4(c).toVar(); return select(abs(dot(v, vec4(1))).lessThan(1e5), v, vec4(0)); })();

// ---------------------------------------------------------------- 3: sun and open sky
const lin = d => V.lens.x.div(V.lens.y.sub(d.mul(V.lens.z))); // the depth buffer's value -> how far away
export const SHADY = { sky: all(24), dark: all(1.35), soft: all(1), hug: all(15), press: all(0.8) }; // ambient occlusion: how far round it looks (world px), how dark it gets; soft: how blurred shadows are, beside what the sun's size makes of them
// q: { seek, taps: shadow map reads for the edge's width and for the edge itself; sides, steps: ambient occlusion (0: none); air: how many looks up through the air for the sun's shafts; smoke: smoke throws a shadow }
function sunAndSky(q, sunDepth) {
  const shade = texture(sunDepth);
  return Fn(() => {
    const p = here().toVar(), z = load('far2', p).r.toVar(), out = vec4(1, 1, 1, 1).toVar();
    If(z.lessThan(V.lens.y.mul(0.95)), () => {
      const c = p.mul(2).toVar(), at = (o, d) => spotAt(vec2(c).add(0.5).add(vec2(...o)).mul(V.size.zw), d), far = o => load('far', c.add(ivec2(...o))).r;
      const P = at([0, 0], z).toVar();
      // which way it faces: from the neighbour on each side that lies nearer to it (the other may belong to something behind)
      const zl = far([-1, 0]).toVar(), zr = far([1, 0]).toVar(), zu = far([0, -1]).toVar(), zd = far([0, 1]).toVar();
      const X = select(abs(zl.sub(z)).lessThan(abs(zr.sub(z))), P.sub(at([-1, 0], zl)), at([1, 0], zr).sub(P)), Y = select(abs(zu.sub(z)).lessThan(abs(zd.sub(z))), P.sub(at([0, -1], zu)), at([0, 1], zd).sub(P));
      const N = normalize(cross(Y, X)).toVar(), L = SUN.dir, nl = dot(N, L).toVar(), n1 = interleavedGradientNoise(vec2(p)).toVar(), n2 = interleavedGradientNoise(vec2(p).add(vec2(47, 17))).toVar(), phi = n1.mul(6.28318);

      // ---- the sun: first how far off what stands before it is (the further, the softer the edge), then how much of it is hidden.
      // The taps are compared along the surface's own slope as the sun sees it, so a wide edge does not shade the ground itself
      const texel = SHADE.size.w, s = inShade(P.add(N.mul(texel.mul(0.8).add(0.1)))).toVar(), box = SHADE.size.xy, deep = SHADE.size.z;
      const tilt = vec2(dot(N, SHADE.x.xyz).mul(box.x.mul(box.x)), dot(N, SHADE.y.xyz).mul(box.y.mul(box.y))).div(max(nl, 0.22).mul(deep)).toVar(), slack = texel.mul(0.7).add(0.12).div(deep).toVar();
      const inside = max(abs(s.x.sub(0.5)), abs(s.y.sub(0.5))).lessThan(0.499).and(s.z.lessThan(1));
      const read = d => shade.load(ivec2(s.xy.add(d).mul(SHADE.texels))).x, sun = float(1).toVar(), hot = frontAt(P.xz).toVar();
      If(inside, () => {
        const sum = float(0).toVar(), n = float(0).toVar();
        Loop({ start: int(0), end: int(q.seek), type: 'int', condition: '<' }, ({ i }) => { // (closer together toward the middle: a soldier's shadow is a small thing)
          const k = float(i).add(n2).div(q.seek), a = float(i).mul(2.39996).add(phi), d = vec2(cos(a), sin(a)).mul(k.mul(k).mul(0.92).add(0.08)).mul(SHADE.wide).div(box).toVar(), h = s.z.add(dot(tilt, d)).sub(slack).sub(read(d)).toVar();
          If(h.greaterThan(0), () => { sum.addAssign(h); n.addAssign(1); });
        });
        const off = sum.div(max(n, 1)).mul(deep).toVar(), blur = clamp(off.mul(SHADE.soft).mul(SHADY.soft), texel.mul(1.35), SHADE.wide).toVar(), hit = float(0).toVar();
        Loop({ start: int(0), end: int(q.taps), type: 'int', condition: '<' }, ({ i }) => {
          const d = vogelDiskSample(i, int(q.taps), phi).mul(blur).div(box).toVar();
          hit.addAssign(step(s.z.add(dot(tilt, d)).sub(slack), read(d)));
        });
        sun.assign(hit.div(q.taps));
        // (early and late a mountain's shadow is as long as the picture is wide, and whole fights lay in it. In the light that falls on a fight
        // only what stands near throws its full shadow: the further off it is, the more the sky's light eats it up)
        sun.assign(max(sun, smoothstep(36, 120, off).mul(smoothstep(0.08, 0.6, hot)).mul(FRONT.on).mul(0.88)));
      });
      const veil = throughClouds(P).toVar(); if (q.smoke) If(inside, () => { veil.mulAssign(throughSmoke(s)); }); out.r.assign(sun.mul(veil));

      // ---- the open sky: in each of a few directions across the picture, how high the horizon stands on both sides (GTAO, Jimenez 2016)
      if (q.sides) {
        const E = normalize(V.eye.sub(P)).toVar(), wide = clamp(SHADY.sky.mul(V.lens.w).div(z), 3, 64).toVar(), rn = normalize(V.right), un = normalize(V.up), seen = float(0).toVar(), stand = float(0).toVar(), near = float(0.01).toVar(), far2 = V.half.xy.sub(1);
        const sky = (o, low) => { // the horizon toward one side: the highest thing on the way
          const best = low.toVar();
          Loop({ start: int(0), end: int(q.steps), type: 'int', condition: '<' }, ({ i }) => {
            const t = float(i).add(n2).div(q.steps), r = max(pow(t, 1.7).mul(wide), float(i).add(1.3)), a = floor(clamp(vec2(p).add(0.5).add(o.mul(r)), vec2(0), far2)).toVar(), d = spotAt(a.mul(2).add(0.5).mul(V.size.zw), load('far2', ivec2(a)).r).sub(P).toVar(), l = max(length(d), 1e-4);
            best.assign(max(best, mix(low, dot(d, E).div(l), clamp(l.div(SHADY.sky).mul(1.7).oneMinus().add(0.7), 0, 1)))); // (what is far off counts less and less)
            const w = clamp(l.div(SHADY.hug).oneMinus(), 0, 1).toVar(); near.addAssign(w); stand.addAssign(w.mul(smoothstep(1.5, 8, dot(d, N))));
          });
          return best;
        };
        for (let k = 0; k < q.sides; k++) {
          const a = n1.add(k).mul(Math.PI / q.sides), ca = cos(a).toVar(), sa = sin(a).toVar(), o = vec2(ca, sa.negate()).toVar(), D = rn.mul(ca).add(un.mul(sa)).toVar();
          const T = D.sub(E.mul(dot(D, E))), A = normalize(cross(T, E)).toVar(), M = N.sub(A.mul(dot(N, A))).toVar(), ml = max(length(M), 1e-4).toVar(), cn = clamp(dot(M, E).div(ml), 0, 1).toVar(), g = sign(dot(T, M)).mul(acos(cn)).toVar();
          const h1 = acos(clamp(sky(o, cos(g.add(Math.PI / 2))), -1, 1)).toVar(), h0 = acos(clamp(sky(o.negate(), cos(g.sub(Math.PI / 2))), -1, 1)).negate().toVar(), arc = h => cn.add(h.mul(2).mul(sin(g))).sub(cos(h.mul(2).sub(g))).mul(0.25);
          seen.addAssign(ml.mul(arc(h0).add(arc(h1))));
        }
        out.g.assign(pow(clamp(seen.div(q.sides), 0.02, 1), SHADY.dark));
        // round the foot of what stands up, and between two that stand close, it is darker still, in the sun too: each soldier stands out
        // from the ground and from his neighbour (Luft et al. 2006, unsharp masking the depth buffer, from the same looks as the sky)
        const hug = stand.div(near).mul(SHADY.press).toVar(); out.g.mulAssign(hug.oneMinus()); out.r.mulAssign(hug.mul(0.85).oneMinus());
      }
      out.g.mulAssign(skyLeft(P.xz));

      // ---- the sun in the air over this spot, on the way to the eye: its shafts between houses and trees
      if (q.air) {
        const e = normalize(V.eye.sub(P)), way = e.mul(float(TALL).div(max(e.y, 0.3))).toVar(), got = float(0).toVar(), all_ = float(0).toVar();
        Loop({ start: int(0), end: int(q.air), type: 'int', condition: '<' }, ({ i }) => {
          const t = float(i).add(n2).div(q.air), a = inShade(P.add(way.mul(t))).toVar(), w = exp(t.mul(-2));
          got.addAssign(w.mul(select(max(abs(a.x.sub(0.5)), abs(a.y.sub(0.5))).lessThan(0.499), step(a.z.sub(0.002), shade.load(ivec2(a.xy.mul(SHADE.texels))).x), float(1)))); all_.addAssign(w);
        });
        out.b.assign(got.div(all_).mul(veil));
      } else out.b.assign(veil);
    });
    return out;
  })();
}
// the noise of the few looks above, spread over the neighbours that lie on the same surface
const smooth = src => Fn(() => {
  const p = here().toVar(), z = load('far2', p).r.toVar(), sum = vec4(src.load(p)).toVar(), w = float(1).toVar(), k = float(1).div(z.mul(0.009).add(0.6));
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (i || j) { const q = p.add(ivec2(i, j)), u = clamp(abs(load('far2', q).r.sub(z)).mul(k).oneMinus(), 0, 1).mul(i && j ? 0.8 : 1).toVar(); sum.addAssign(src.load(q).mul(u)); w.addAssign(u); }
  return sum.div(w);
})();

// ---------------------------------------------------------------- 4: the picture put together
export const ON = Object.fromEntries(['shadow', 'ao', 'fog', 'bloom', 'dof', 'tone', 'grade', 'vignette', 'grain', 'ca', 'smaa', 'crisp'].map(k => [k, k === 'fog' ? FOGGY : all(1)]));
// half-size values at a full-size pixel: smooth between its four neighbours, but from the one that lies nearest in depth where a
// thing's edge runs between them (so no light or fog bleeds over an edge)
const halfAt = (p, z) => {
  const h = p.div(2).toVar(), o = p.sub(h.mul(2)).toVar(), top = ivec2(V.half.xy).sub(1), d = e => abs(load('far2', min(h.add(e), top)).r.sub(z)).toVar();
  const c = [ivec2(0, 0), ivec2(o.x, 0), ivec2(0, o.y), o], e = c.map(d), best = c[0].toVar(), least = e[0].toVar();
  for (let i = 1; i < 4; i++) { const n = e[i].lessThan(least); best.assign(select(n, c[i], best)); least.assign(select(n, e[i], least)); }
  const edge = max(max(e[0], e[1]), max(e[2], e[3])).greaterThan(z.mul(0.012).add(0.8));
  return select(edge, vec2(h.add(best)), vec2(h).add(vec2(o).mul(0.5))).add(0.5).mul(V.half.zw).toVar();
};
// c: the light as if the sun reached everything, in alpha what share of it is the sun's; v: how much sun and how much open sky there is
const shaded = (c, v) => {
  const sun = mix(float(1), v.r, ON.shadow), a = mix(float(1), v.g, ON.ao).toVar(), open = max(a, a.mul(0.28).sub(0.797).mul(a).add(1.517).mul(a)); // (light bounces about in a corner too: it is never quite as dark as the open sky it has lost)
  // how much of each colour is sunlight: the sun's share of the brightness, with the two lights' own colours
  const f = c.a.mul(SUN.hue), share = f.div(max(f.add(c.a.oneMinus().mul(SUN.hueSky)), 1e-4));
  return c.rgb.mul(share.mul(sun).mul(a.mul(0.42).add(0.58)).add(share.oneMinus().mul(open)));
};
// The light catches the edge of whatever stands up against something further off, on the side it comes from: a cap, a shoulder, a ledge, a crown. By a low
// sun and by the moon that thin bright line lifts each soldier and each cliff off the dark behind it (LOOK.toward: which way the light lies in the
// picture, in pixels of one 900 high; how strong the line is). Two looks at how far away the neighbours on that side are; nothing else is asked
const edgeLit = (p, z) => { const top = ivec2(V.size.xy).sub(1), o = LOOK.toward.xy.mul(V.size.y.div(900)); return [[1.1, 0.62], [2.5, 0.38]].reduce((a, [k, w]) => a.add(smoothstep(z.mul(0.008).add(3), z.mul(0.03).add(16), load('far', clamp(p.add(ivec2(floor(o.mul(k).add(0.5)))), ivec2(0), top)).r.sub(z)).mul(w)), float(0)); };
const together = lit => Fn(() => {
  const p = here().toVar(), z = load('far', p).r.toVar(), at = halfAt(p, z), air = pic('air').sample(at).toVar(), veil = pic('veil').sample(at).toVar();
  // what this side does not see lies under thick clouds: no sun, only the sky's light, and little of its colour is left
  const P = spotAt(screenUV, z).toVar(), seen = sightAt(P).toVar(), raw = sane(lit.load(p)).toVar(), c = shaded(raw, vec4(veil.r.mul(seen.mul(0.88).add(0.12)), veil.gba)).toVar(), haze = air.rgb.toVar();
  c.addAssign(raw.rgb.mul(1.15).add(SUN.col.mul(0.085)).mul(edgeLit(p, z)).mul(LOOK.toward.z).mul(veil.r.mul(0.62).add(0.38)).mul(seen));
  // the light of windows, lanterns and fires, on the things near them and in the fog round them (by day the gold of the sun is taken off them first, or a
  // fire's light on them would be red paint)
  If(HEARTH.on.greaterThan(0), () => { const g = hearthAt(P).mul(seen).toVar(); c.addAssign(min(raw.rgb.div(mix(SUN.hue, vec3(1), LOOK.night)), 0.35).mul(g).mul(veil.g.mul(0.6).add(0.4))); haze.mulAssign(g.mul(0.55).add(1)); });
  return vec4(faded(c, seen).mul(mix(float(1), air.a, ON.fog)).add(haze.mul(ON.fog)), 1);
})();
// the same without the fog, small: what lies under the water and what it mirrors (water.js)
const under = lit => Fn(() => vec4(shaded(sane(lit.sample(screenUV)).toVar(), load('veil', here()).toVar()), 1))(); // (a half-size pixel's middle lies between four full ones: their average)

// ---------------------------------------------------------------- 6: the finish
const softThere = all(1); // (0 on the lowest graphics levels: their glow is not that wide)
const asSeen = l => l.div(l.add(0.35)); // how bright the eye takes a light to be, 0 .. 1 (a flame is not a hundred times as bright as the grass to it)
export const LOOK = {
  crisp: all(1.2),                                               // how much forms stand out from what lies round them
  side: all(0), glare: all(0),                                   // how much warmer the light's side of the picture is than the other; how much of the light itself fills the air there
  bloom: all(0.55), from: all(1),                                // how strong; from which brightness on
  focus: all(new THREE.Vector4(600, 1, 0, 1)),                   // depth of field: the distance that is sharp; how far behind it all is still sharp; how blurred the skyline gets (half-size pixels of a picture 900 high; 0 none); how far before it all is still sharp
  exposure: all(1), agx: all(1),                                 // 1 AgX, 0 ACES
  lift: all(new THREE.Vector3(0, 0, 0)), gamma: all(new THREE.Vector3(1, 1, 1)), gain: all(new THREE.Vector3(1, 1, 1)), colour: all(1), contrast: all(1),
  // round a fight (front.js): the light on the fight itself, what is left of it on the land round it, by colour; how much of its colours the
  // land keeps, and how strong the fight's are (a strong sun washes them out: blue and red must stay blue and red)
  fight: all(1.1), behind: all(0.42), night: all(0), hush: all(new THREE.Vector3(0.74, 0.79, 0.9)), calm: all(0.94), vivid: all(1.12),
  // toe: how far what is dark sinks, and leaves the lights where they are (a photograph has a third of its picture in the dark and few middle greys);
  // cool, warm: what the shade and what the lights are tinted with
  toward: all(new THREE.Vector3(0, 0, 0)), toe: all(0), cool: all(new THREE.Vector3(1, 1, 1)), warm: all(new THREE.Vector3(1, 1, 1)),
  vignette: all(0.3), foot: all(0.32), near: all(new THREE.Vector3(1.12, 1, 0.8)), grain: all(0.04), ca: all(0.0015) // (foot: how much darker the picture is along its lower edge, most in the corners, least on a fight: a dark frame before what lies in the light. near: how that share falls on red, green and blue: the shade before one's feet is cool)
};
// how blurred a spot at distance z is (half-size pixels), as a lens does it: what is far goes soft slowly and never by more than a little, what
// stands right before the lens by a lot. (A photograph of real men is sharp from three metres to the skyline; one with a shallow focus is a
// photograph of toys: "tilt-shift", said the critics of the last one)
const NEARER = 3, SOFTEST = 6.5;
const blurAt = z => max(z.sub(LOOK.focus.x).sub(LOOK.focus.y), LOOK.focus.x.sub(z).sub(LOOK.focus.w).max(0).mul(NEARER)).max(0).div(max(z, 1)).mul(LOOK.focus.z).mul(V.half.y.div(450)).min(SOFTEST);
export function createFinish(renderer, scene, camera, shadow, show, put) { // (show: told before each pass whether it draws for the sun's shadows or for the picture; put: draws one thing, again.js)
  const D = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType); D.name = 'depth'; D.minFilter = D.magFilter = THREE.NearestFilter;
  const T = target('picture', { depthBuffer: true, depthTexture: D }), A = target('light', { depthBuffer: true, depthTexture: D }); // (the later one owns the depth and is drawn first)
  const raw = target('veil-raw', B8), half = target('half'), dof = target('dof'), done = target('done', B8), split = target('split', B8), B = [0, 1, 2, 3, 4].map(i => target('bloom' + i));
  const full = [T, A, PIC.far, done, split], small = [PIC.far2, raw, PIC.veil, PIC.air, PIC.under, half, dof];
  const Tn = texture(T.texture), Hn = texture(half.texture), Bn = B.map(b => texture(b.texture)), Rn = texture(raw.texture), Dn = texture(dof.texture), An = texture(A.texture), Zn = texture(D);

  const P = {
    far: pass('far', lin(Zn.load(here()).x)),
    far2: pass('far2', load('far', here().mul(2)).r),
    smooth: pass('smooth', smooth(Rn)),
    together: pass('together', together(An)),
    under: pass('under', under(An)),
    half: pass('half', sane(Tn.sample(screenUV))),
    // what is brighter than 1.0, softly from there on; a single glaring pixel counts for less than a patch, or it would twinkle
    glow: pass('glow', Fn(() => {
      const u = screenUV, d = V.size.zw, sum = vec3(0).toVar(), w = float(0).toVar(), all_ = float(0).toVar();
      for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const c = sane(Tn.sample(u.add(d.mul(vec2(x, y))))).rgb.toVar(), l = lumOf(c).toVar(), k = float(1).div(l.add(1)); sum.addAssign(c.mul(max(l.sub(LOOK.from), 0).div(max(l, 1e-4))).mul(k)); w.addAssign(k); all_.addAssign(asSeen(l)); }
      return vec4(sum.div(w), all_.mul(0.25)); // (a: how bright the picture itself is, for `crisp`)
    })()),
    // a: how much of the spot is covered by something blurred before it, whose edge runs out over what is sharp behind it
    dof: pass('dof', Fn(() => {
      const u = screenUV, p = here().toVar(), top = ivec2(V.half.xy).sub(1), z = load('far2', p).r.toVar(), own = blurAt(z).toVar(), r = own.toVar(), c = Hn.sample(u).toVar(), sum = c.rgb.toVar(), w = float(1).toVar(), over = float(0).toVar();
      for (const [x, y] of [[5, 1], [-1, 5], [-5, -1], [1, -5], [3, -3], [-3, 3], [2, 2], [-2, -2]]) { const q = load('far2', clamp(p.add(ivec2(x, y)), ivec2(0), top)).r.toVar(); r.assign(max(r, select(q.lessThan(min(z, LOOK.focus.x).mul(0.93)), blurAt(q), float(0)))); }
      If(r.greaterThan(0.35), () => { // (the looks lie in the same places for every pixel: turned at random, they left grain)
        Loop({ start: int(0), end: int(20), type: 'int', condition: '<' }, ({ i }) => {
          const o = vogelDiskSample(i, int(20), float(0.7)).mul(r).toVar(), q = u.add(o.mul(V.half.zw)).toVar(), zq = load('far2', ivec2(clamp(q, 0, 0.9999).mul(V.half.xy))).r.toVar(), b = blurAt(zq).toVar(), far = step(z.mul(0.97), zq).toVar(), k = clamp(mix(b, min(b, own), far).sub(length(o)).add(1), 0.02, 1).toVar();
          sum.addAssign(Hn.sample(q).rgb.mul(k)); w.addAssign(k); over.addAssign(k.mul(far.oneMinus()).mul(step(0.5, b)));
        });
      });
      return vec4(sum.div(w), clamp(over.div(9), 0, 1));
    })())
  };
  const down = [1, 2, 3, 4].map(i => pass('down' + i, Fn(() => { // thirteen looks in five squares: nothing flickers as it moves
    const s = Bn[i - 1], u = screenUV, d = vec2(1).div(vec2(s.size())), g = (x, y) => s.sample(u.add(d.mul(vec2(x, y))));
    const c = g(0, 0).mul(0.125).add(g(-2, -2).add(g(2, -2)).add(g(-2, 2)).add(g(2, 2)).mul(0.03125)).add(g(0, -2).add(g(-2, 0)).add(g(2, 0)).add(g(0, 2)).mul(0.0625)).add(g(-1, -1).add(g(1, -1)).add(g(-1, 1)).add(g(1, 1)).mul(0.125));
    return c;
  })()));
  const upTo = [3, 2, 1, 0].map(i => pass('up' + i, Fn(() => {
    const s = Bn[i + 1], u = screenUV, d = vec2(1).div(vec2(s.size())), g = (x, y) => s.sample(u.add(d.mul(vec2(x, y)))).rgb;
    const c = g(0, 0).mul(0.25).add(g(-1, 0).add(g(1, 0)).add(g(0, -1)).add(g(0, 1)).mul(0.125)).add(g(-1, -1).add(g(1, -1)).add(g(-1, 1)).add(g(1, 1)).mul(0.0625));
    return vec4(c, 0.62);
  })(), { over: true }));

  // ---- everything from tone mapping to sRGB
  const last = spread => Fn(() => {
    const u = screenUV, p = here().toVar(), c = sane(Tn.load(p)).rgb.toVar(), z = load('far', p).r.toVar(), top = ivec2(V.size.xy).sub(1), sum = vec3(0).toVar(), w = float(0).toVar();
    // a hair of steel, a rotor's blade, a lance is thinner than a pixel: it stood there as a broken, glaring white line, which the smoothing at the end
    // leaves as it is. So a pixel that outshines its four neighbours gives way to them, as far as the eye sees the step (a bright one counts for less)
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const q = sane(Tn.load(clamp(p.add(ivec2(x, y)), ivec2(0), top))).rgb.toVar(), k = float(1).div(lumOf(q).add(1)); sum.addAssign(q.mul(k)); w.addAssign(k); }
    { const mean = sum.div(w).toVar(), a = lumOf(c).toVar(), b = lumOf(mean).toVar(); c.assign(mix(c, mean, smoothstep(0.1, 0.34, a.div(a.add(0.45)).sub(b.div(b.add(0.45)))).mul(0.72).mul(ON.smaa))); }
    if (spread) { const b = Dn.sample(u).toVar(); c.assign(mix(c, b.rgb, max(smoothstep(0.35, 1.3, blurAt(z)), b.a).mul(ON.dof))); }
    // (what burns keeps its colour wherever it stands: a fire high in the picture was graded as the far land behind it, cooled and greyed, and turned to salmon)
    const fire = smoothstep(0.8, 0.94, c.b.div(max(c.r, 1e-4)).oneMinus()).mul(smoothstep(0.22, 0.7, c.r)).toVar();
    const ray = rayAt(u).toVar(), Q = V.eye.xz.add(ray.xz.mul(V.eye.y.sub(8).div(max(ray.y.negate(), 0.04)).clamp(0, 5200))).toVar(), round = roundAt(Q).mul(ON.grade).toVar(), back = beyond(Q).toVar(), bell = smoothstep(0.1, 0.9, gapAt(Q)).toVar();
    // what gives a photograph its weight: forms some twenty to eighty pixels wide, a man, a hull, a boulder, a furrow, stand out from what lies round them.
    // Each spot against the soft picture of its own neighbourhood (the glow's small pictures carry that in their alpha: no pass and no picture more). Held in,
    // so that no pale rim runs round what is dark; not on fire, which is all one light; most on the fight, less round it, least on the far land, which stays calm
    { const o = vec2(1).div(vec2(Bn[3].size())).mul(0.75), wide = [[1, 1], [-1, 1], [1, -1], [-1, -1]].reduce((a, [x, y]) => a.add(Bn[3].sample(u.add(o.mul(vec2(x, y)))).a), float(0)).mul(0.25), more = clamp(asSeen(lumOf(c)).sub(wide), -0.17, 0.16);
      c.mulAssign(pow(float(2), more.mul(LOOK.crisp).mul(ON.crisp).mul(softThere).mul(fire.oneMinus()).mul(back.mul(-0.5).add(1)).mul(mix(float(1), bell.mul(0.5).add(0.75), round)))); }
    c.addAssign(Bn[0].sample(u).rgb.mul(LOOK.bloom).mul(ON.bloom));
    // one side of the picture is the light's: there the lens and the air fill with it, warm by a low sun; away from it everything is a little cooler and
    // deeper. So a wide view has an order from one side to the other, not the same mixture of hues everywhere
    { const to = dot(normalize(ray), SUN.dir).toVar(), warm = smoothstep(-0.6, 0.5, to).toVar(), k = LOOK.side.mul(ON.grade).mul(fire.oneMinus()).toVar();
      c.mulAssign(mix(vec3(1), mix(vec3(0.84, 0.92, 1.05), vec3(1.12, 1.02, 0.84), warm), k)); c.addAssign(SUN.hue.mul(vec3(1, 1.08, 0.9)).mul(pow(max(to, 0), 3)).mul(LOOK.glare).mul(ON.grade)); }
    // one place reads first: the fight stands in the light, and the land round it is darker and calmer. The clouds' shadows do it (front.js); this only goes
    // with them, over water, smoke and shining things too, as wide and as soft as the gap in the clouds is, and with hardly a change of colour: stronger,
    // it was a lamp's circle on the grass
    // (asked for where the eye's way meets level ground, not for what it hits: a rock behind smoke would show its outline in the smoke. So the top
    // of a rock that towers over the fight is graded like the land behind it, and is not the brightest thing in the picture)
    const hot = max(bell, fire).toVar();
    c.mulAssign(mix(vec3(1), mix(mix(LOOK.hush, vec3(0.68, 0.75, 0.88), LOOK.night), vec3(LOOK.fight), hot), round.mul(back.oneMinus())));
    // nothing behind the fight is brighter than the fight: sunlit fog far up the picture ran out to a white patch that drew the eye onto empty land. What is over `behind` there closes in slowly; fires keep their light
    { const l = lumOf(c).toVar(), top = LOOK.behind; c.mulAssign(mix(float(1), select(l.greaterThan(top), top.add(l.sub(top).mul(0.28)).div(max(l, 1e-4)), float(1)), back.mul(fire.oneMinus()).mul(ON.grade))); }
    const blaze = smoothstep(0.8, 0.94, c.b.div(max(c.r, 1e-4)).oneMinus()).mul(smoothstep(0.8, 1.8, c.r)).toVar();
    // tone mapping: AgX keeps a colour's hue as it gets brighter (fire stays orange on its way to white)
    const t = mix(clamp(c, 0, 1), mix(acesFilmicToneMapping(c, LOOK.exposure), agxToneMapping(c, LOOK.exposure), LOOK.agx), ON.tone).toVar();
    // the grade: lift the shadows, bend the middle, scale the lights; then how strong the colours are
    // (AgX makes peach of a bright orange: what burns gets its gold and its red back)
    const l = lumOf(t), g = mix(vec3(l), t, blaze.mul(0.4).add(1).mul(LOOK.colour).mul(mix(float(1), mix(LOOK.calm, LOOK.vivid, hot), round)).mul(back.mul(fire.oneMinus()).mul(-0.2).add(1))), e = pow(max(g, 0), vec3(1 / 2.2)).toVar(), el = clamp(lumOf(e), 0.02, 1).toVar(), low = el.oneMinus().toVar();
    e.mulAssign(pow(el, low.mul(low).mul(LOOK.toe)).mul(mix(LOOK.cool, LOOK.warm, smoothstep(0.16, 0.66, el)))); const s = mix(e, e.mul(e).mul(e.mul(-2).add(3)), LOOK.contrast.sub(1));
    const q = pow(max(s.mul(LOOK.gain.sub(LOOK.lift)).add(LOOK.lift), 0), LOOK.gamma.reciprocal().mul(2.2));
    t.assign(mix(t, q, ON.grade));
    // darker toward the corners, and the film's grain: as strong for the eye in the dark as in the light
    const o = u.sub(0.5).mul(vec2(V.size.x.mul(V.size.w).mul(0.5).add(0.5), 1)), v = smoothstep(0.25, 1.05, length(o).mul(1.18));
    t.mulAssign(v.mul(LOOK.vignette).mul(ON.vignette).oneMinus()); t.mulAssign(LOOK.near.mul(smoothstep(0.46, 1.06, u.y).mul(smoothstep(0.05, 0.45, abs(u.x.sub(0.5))).mul(0.5).add(0.5)).mul(LOOK.foot).mul(FRONT.on.mul(0.6).add(0.4)).mul(hot.mul(-0.35).add(1)).mul(ON.vignette)).oneMinus());
    const n = hash(floor(u.mul(V.size.xy)).dot(vec2(1, 4099)).add(V.frame.mul(7919))).sub(0.5).mul(LOOK.grain).mul(ON.grain);
    t.addAssign(n.mul(pow(max(lumOf(t), 0.0004), 0.58)).mul(2.3));
    return vec4(sRGBTransferOETF(max(t, 0)), 1);
  })();
  const final = [pass('final', last(false)), pass('final+', last(true))];
  // chromatic aberration: red is drawn a hair larger than green, blue a hair smaller (it only shows toward the edges)
  const En = texture(done.texture), fringe = pass('fringe', Fn(() => {
    const u = screenUV, o = u.sub(0.5).mul(LOOK.ca).mul(ON.ca); return vec4(En.sample(u.sub(o)).r, En.load(here()).g, En.sample(u.add(o)).b, 1);
  })());
  // SMAA (three.js's): edges, how far each one runs, and the blend, that goes straight to the screen
  const S = smaa(texture(split.texture)), lines = S._renderTargetEdges, weigh = S._renderTargetWeights; lines.texture.type = weigh.texture.type = THREE.UnsignedByteType; S.setup({ getSharedContext: () => ({}) });
  const sm = [S._materialEdges, S._materialWeights, S._materialBlend].map(m => { m.depthTest = m.depthWrite = false; m.fog = false; return new THREE.QuadMesh(m); }); full.push(lines, weigh);

  const smoke = createSmokeShade(renderer);
  const made = new Map(), veilPass = q => { const k = JSON.stringify([q.seek, q.taps, q.sides, q.steps, q.air, q.smoke]); if (!made.has(k)) made.set(k, pass('veil', sunAndSky(q, shadow.depth))); return made.get(k); };
  const airs = new Map(), airOf = q => { const k = q.fine ? 1 : 0; if (!airs.has(k)) airs.set(k, pass('air', airPass(!!q.fine))); return airs.get(k); };
  const draw = (q, to) => { renderer.setRenderTarget(to); q.render(renderer); };
  const field = to => { renderer.setRenderTarget(to); renderer.setRenderObjectFunction(put); try { renderer.render(scene, camera); } finally { renderer.setRenderObjectFunction(null); } }; // (what stands on the field)
  // Every level's passes are made ready aside while the game loads, one a frame: made at the first change of the level, a pass
  // would hold the picture up
  const ahead = [], ready = (q, to) => ahead.push([q, to]);
  let w = 0, h = 0, n = 0;
  const F = {
    q: null, water: () => false, first: null, smoke, light: A, picture: T, glow: B[0], // (first: a pass of its own before the picture's: the moving water, ripples.js) (the last three for tests: the solid things' light, everything before the finish, the bloom)
    prepare(levels) {
      for (const q of levels) { ready(veilPass(q), raw); ready(airOf(q), PIC.air); }
      ready(P.under, PIC.under); ready(P.half, half); ready(P.dof, dof); for (const f of final) { ready(f, done); ready(f, null); } ready(fringe, split); down.forEach((d, i) => ready(d, B[i + 1])); upTo.forEach((u, i) => ready(u, B[3 - i])); sm.forEach((m, i) => ready(m, [lines, weigh, null][i]));
    },
    // -> how many are left
    ahead() {
      const j = ahead.shift(); if (!j) return 0; const [q, to] = j;
      renderer.setRenderTarget(to); try { renderer.compileAsync(q, q.camera).catch(() => {}); } finally { renderer.setRenderTarget(null); } return ahead.length;
    },
    resize(W, H) {
      if (W === w && H === h) return; w = W; h = H; const a = Math.ceil(W / 2), b = Math.ceil(H / 2);
      for (const t of full) t.setSize(W, H); for (const t of small) t.setSize(a, b); B.forEach((t, i) => t.setSize(Math.max(1, Math.ceil(a / 2 ** i)), Math.max(1, Math.ceil(b / 2 ** i))));
      V.size.value.set(W, H, 1 / W, 1 / H); V.half.value.set(a, b, 1 / a, 1 / b); S._invSize.value.set(1 / W, 1 / H);
    },
    // the camera's numbers, for the passes that have no camera of their own
    look() {
      const e = camera.matrixWorld.elements, t = Math.tan(camera.fov * Math.PI / 360), far = camera.far, near = camera.near;
      V.eye.value.setFromMatrixPosition(camera.matrixWorld); V.fwd.value.set(-e[8], -e[9], -e[10]).normalize(); V.right.value.set(e[0], e[1], e[2]).normalize().multiplyScalar(t * camera.aspect); V.up.value.set(e[4], e[5], e[6]).normalize().multiplyScalar(t);
      V.lens.value.set(near * far, far, far - near, V.half.value.y / (2 * t)); V.frame.value = n = (n + 1) % 4096;
    },
    // q: the graphics level's settings (stage.js LEVELS)
    render(q, shadowNow = true) {
      const auto = renderer.autoClear, bg = scene.background; scene.background = null; renderer.autoClear = true;
      try {
        if (F.first) F.first();
        if (shadowNow) { show(true); shadow.render(); smoke.render(q.smoke); } show(false);
        renderer.transparent = false; field(A); renderer.transparent = true;
        draw(P.far, PIC.far); draw(P.far2, PIC.far2); draw(veilPass(q), raw); draw(P.smooth, PIC.veil); draw(airOf(q), PIC.air);
        renderer.autoClear = false; draw(P.together, T);
        if (F.water() || F.glass) draw(P.under, PIC.under); // (glass: a shield is in sight, its rim bends that picture: veil.js)
        renderer.opaque = false; field(T); renderer.opaque = true; renderer.autoClear = true;
        // the finish
        draw(P.glow, B[0]); const deep = Math.min(4, q.bloom); softThere.value = deep > 2 ? 1 : 0; for (let i = 0; i < deep; i++) draw(down[i], B[i + 1]); renderer.autoClear = false; for (let i = 4 - deep; i < 4; i++) draw(upTo[i], B[3 - i]); renderer.autoClear = true;
        const soft = q.dof && LOOK.focus.value.z > 0.4 && ON.dof.value > 0; if (soft) { draw(P.half, half); draw(P.dof, dof); }
        const edges = q.smaa && ON.smaa.value > 0; draw(final[soft ? 1 : 0], q.smaa ? done : null); if (q.smaa) draw(fringe, edges ? split : null); if (edges) { draw(sm[0], lines); draw(sm[1], weigh); draw(sm[2], null); }
      } finally { renderer.autoClear = auto; renderer.opaque = renderer.transparent = true; scene.background = bg; renderer.setRenderTarget(null); }
    },
    dispose() { for (const t of [...full, raw, half, dof, ...B]) t.dispose(); D.dispose(); smoke.dispose(); }
  };
  return F;
}
