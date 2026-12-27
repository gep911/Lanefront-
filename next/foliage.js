// Lanefront "next" renderer: everything that grows, built here from painted sprays of leaves (leafpaint.js), no model pack: each
// land's trees in two or three shapes, their bare burnt-out snags, stumps and fallen trunks, bushes, saplings and ferns, the tufts
// and leaf litter on the floor, and the far, light copies past the map's edge.
//
// How a crown is made: a trunk with roots forks low into a few boughs, and each carries its own cloud of leaves at its own height, with
// sky between them (boughs). A cloud is a small dark solid core (it throws the shadow and shuts the gaps) with leaf cards all round it that
// grow up and outward: round and light on its back, flat and shaded below (crown). A card is lit as part of its cloud, with a little of its
// own tilt; its colour comes from a ramp of three tones a kind of tree: how deep in the crown it sits (soft occlusion only, never a side of
// the sky). A card that is seen edge-on fades out, or it would be a green thorn. A fir is tiers of boughs that hang and lift their tips
// again, dark gaps between the tiers, with or without pads of snow on them (snowy); fir makes the far, light ones.
//
// One material for all of it, the rig material on the leaf sheet (what a copy's numbers mean: rig.js Pool.put; land 'tint': mv 1 =
// the whole model times the colour, act = snow). The weight of a leaf (0 wood .. 15 loose tips) rides in the rig code's upper part:
// code = 8 (sways) + 16 x weight + 512 x bough (+ 16384: only its shadow is there) + 32768 x where that bough leaves the trunk (x + 8, and
// 16 x (z + 8), whole units). Leaves flutter by it, let light through, and leave the shadow to wood and cores.
//
// No two trees alike, at no cost: every bough (its limb, its leaves) has a number, and where the tree stands says how far each one is
// turned round the trunk, how far it reaches, how high it is held, and which ones are dead and bare (bent below, the same sums in the shader).
import * as THREE from 'three/webgpu';
import { Fn, If, abs, attribute, cameraPosition, clamp as clamped, cos, cross, dFdx, dFdy, diffuseColor, dot, float, floor, fract, length, log2, max, min, mix, mod, normalLocal, normalViewGeometry, normalWorldGeometry, normalize, positionGeometry, positionLocal, positionView, positionWorld, select, sign, sin, smoothstep, step, texture, time, uniform, uv, vec2, vec3 } from 'three/tsl';
import { rigMaterial, U as RIG } from './rig.js';
import { windAt } from './air.js';
import { SUN } from './sky.js';
import { skyLight } from './light.js';
import { foughtAt, frontAt, throughClouds } from './front.js';
import { rng, col } from './kit.js';
import { SHEET, LEAF, SIZE, FLOOR, sheetTexture } from './leafpaint.js';

// ---------------------------------------------------------------- the materials
// Light in the crowns, which a crown's own shadow cannot take (light.js lays that over the sunlight). A spray at the rim, on the sun's side of its cloud, lets the low sun through: whole sprays glow green gold, by far the most
// when one looks into it, a cold edge under the moon. And leaves in the shade see much of the sky: cool green with light in it, never black (half as much of it where the sun shines on them, or the whole crown is pale). k: how much of it is leaf, 0 .. 1; sunny: how much of the sun the clouds let through to this tree, 0 .. 1
const glowing = (k, sunny) => Fn(() => {
  const n = normalize(normalWorldGeometry), eye = normalize(cameraPosition.sub(positionWorld)), L = SUN.dir, turned = clamped(dot(n, eye), 0, 1).oneMinus(), into = clamped(dot(eye, L).negate().mul(0.8).add(0.35), 0, 1), low = smoothstep(0.35, 0.92, L.y).oneMinus(), d = dot(n, L);
  const rim = smoothstep(0.25, 0.85, turned).mul(smoothstep(-0.35, 0.6, d)).mul(into.mul(into).mul(0.62).add(0.1)).add(smoothstep(0.1, 0.9, d).mul(0.1)).mul(low.mul(0.7).add(0.3));
  const moon = smoothstep(1.1, 2, SUN.col.z.div(max(SUN.col.x, 1e-3)));
  const own = diffuseColor.rgb, grey = vec3(dot(own, vec3(0.3, 0.56, 0.14))); // (a leaf in the shade is no emerald: part of the sky's grey is in it; under the moon hardly green at all)
  const through = own.div(own.add(0.12)).mul(0.42); // (what comes through a leaf is brighter and fuller than what it throws back, and nearly alike in a dark leaf and a pale one; half as much through dry red ones, or a rust oak burns)
  return SUN.col.mul(mix(through, grey, moon.mul(0.72))).mul(mix(vec3(1, 0.92, 0.46), vec3(1.4, 1.65, 1.9), moon)).mul(rim).mul(sunny).mul(smoothstep(1, 1.5, own.r.div(own.g.add(0.01))).mul(-0.5).add(1)).add(skyLight(normalize(mix(n, vec3(0, 1, 0), 0.5))).mul(mix(own, grey, 0.42)).mul(vec3(3.2, 2.3, 1.55)).mul(smoothstep(0, 0.75, d).mul(sunny).mul(-0.5).add(1))).mul(k).mul(SUN.flash);
})();
let leafM = null, floorM = null;
export const THIN = uniform(0.62); // (how much of a crown goes that hides a fight)
export const MASS = uniform(0.7); // (how far the single leaves of a crown run together into one tone)
export const FIRE_T = uniform(0); // (the battle's clock, set by world.js: a burning tree's phase is when it caught fire, a burnt one's when it had burnt out)
// where a tree standing at (sx, sz) has a vertex p of the code c, and whether a dead bough has lost it: what the shader does, for tools
export function bent(p, c, [sx, sz]) {
  const fr = v => v - Math.floor(v), b = Math.floor(c / 512) % 32, w = Math.floor(c / 16) % 32, seed = sx * 0.137 + sz * 0.291, rnd = (n, k) => fr(Math.sin(seed + n * 7.31 + k * 1.93) * 4373.7), ss = v => { v = Math.max(0, Math.min(1, v / 5)); return v * v * (3 - 2 * v); };
  const gentle = b > 15 ? 1 : 0, dying = (rnd(0, 5) > 0.94 ? 0.2 : 0.03) * (1 - gentle), f = 1 - 0.55 * gentle, wide = rnd(0, 1) * 0.42 + 0.8, on = b ? 1 : 0, a = (rnd(b, 1) - 0.5) * 1.15 * f * on, e = on ? (1 + (rnd(b, 2) - 0.5) * 0.56 * f) * (wide + (1 - wide) * gentle * 0.5) : 1, k = Math.floor(c / 32768), fx = on ? k % 16 - 8 : 0, fz = on ? Math.floor(k / 16) - 8 : 0, x = p[0] - fx, z = p[2] - fz, up = (rnd(b, 3) - 0.5) * 0.6 * f * on * Math.hypot(x, z) * ss(p[1]), C = Math.cos(a), S = Math.sin(a);
  return { p: [(x * C + z * S) * e + fx, p[1] * (1 + (1 - wide) * 0.5) + up, (z * C - x * S) * e + fz], hide: b > 0 && rnd(b, 4) < dying && (w > 4 || w === 1 || w === 2) }; // (a bare bough keeps its wood, weight 0, and its twigs, 3 and 4)
}
export const weightOf = c => Math.floor(c / 16) % 32, ghostOf = c => Math.floor(c / 16384) % 2 === 1;
export function leafMaterial() { // trees and everything cut from the leaf sheet
  if (leafM) return leafM; RIG.low.value = 0.42; // (a tree in a fight need not be as small as it was, now that one sees through its crown)
  const m = leafM = rigMaterial({ map: sheetTexture('leaf'), normals: true, leafMip: SHEET, land: 'tint', side: THREE.DoubleSide });
  const rg = attribute('rig', 'vec4'), code = rg.w, w = mod(floor(code.div(16).add(0.01)), 32).div(15), iA = attribute('iA', 'vec4'), own = m.positionNode, g = positionGeometry;
  // (its boughs, each laid its own way: the same sums as bent() below. Bough numbers from 16 on move half as far and never die)
  const bough = mod(floor(code.div(512).add(0.001)), 32), ghost = mod(floor(code.div(16384).add(0.0005)), 2), seed = iA.x.mul(0.137).add(iA.z.mul(0.291)).add(rg.x.mul(0.71)).add(rg.z.mul(0.53)), rnd = (b, k) => fract(sin(seed.add(b.mul(7.31)).add(k * 1.93)).mul(4373.7)), one = float(0), gentle = step(15.5, bough);
  const dying = select(rnd(one, 5).greaterThan(0.94), float(0.2), float(0.03)).mul(gentle.oneMinus()), bare = select(bough.greaterThan(0.5).and(rnd(bough, 4).lessThan(dying)).and(w.greaterThan(0.3).or(w.greaterThan(0.03).and(w.lessThan(0.17)))), float(1), float(0));
  const pos = Fn(() => { // (in a yard many trees are one mesh, each with its foot in rig.xyz and turned already: there the boughs turn round the foot)
    const fx = floor(code.div(32768).add(0.0001)), foot = vec3(mod(fx, 16).sub(8), 0, floor(fx.div(16).add(0.001)).sub(8)).mul(step(0.5, bough)).mul(step(dot(rg.xyz, rg.xyz), 1e-6)), q = g.sub(rg.xyz).sub(foot).toVar(), f = gentle.mul(-0.55).add(1), wide = rnd(one, 1).mul(0.42).add(0.8), on = step(0.5, bough), a = rnd(bough, 1).sub(0.5).mul(1.15).mul(f).mul(on), e = mix(float(1), rnd(bough, 2).sub(0.5).mul(0.56).mul(f).add(1).mul(mix(wide, float(1), gentle.mul(0.5))), on), up = rnd(bough, 3).sub(0.5).mul(0.6).mul(f).mul(on).mul(length(q.xz)).mul(smoothstep(0, 5, q.y)), c = cos(a), s = sin(a);
    positionLocal.assign(vec3(q.x.mul(c).add(q.z.mul(s)).mul(e), q.y.mul(wide.oneMinus().mul(0.5).add(1)).add(up), q.z.mul(c).sub(q.x.mul(s)).mul(e)).add(rg.xyz).add(foot)); return own;
  })();
  // (the tree bends as a whole: rig.js. Each bough heaves on its own, slowly, more the farther out; and its sprays shiver, a whole spray at once and not its corners each for itself, most at the rim and in a gust)
  const blow = windAt(iA.xyz), beat = bough.mul(2.4).add(iA.x.add(rg.x).mul(0.11)).add(iA.z.add(rg.z).mul(0.13)), at = g.x.mul(0.36).add(g.y.mul(0.5)).add(g.z.mul(0.42)).add(beat), q = w.mul(w).mul(blow.mul(0.34).add(0.05));
  const heave = min(length(g.xz.sub(rg.xz)), 14).mul(smoothstep(0, 6, g.y.sub(rg.y))).mul(step(0.5, bough)).mul(abs(attribute('iD', 'vec4').y).oneMinus().max(0)).mul(blow.mul(0.02).add(0.003));
  m.positionNode = pos.add(vec3(sin(time.mul(1.15).add(beat)), sin(time.mul(1.5).add(beat.mul(1.7))).mul(0.6), sin(time.mul(0.95).add(beat.mul(1.3)))).mul(heave)).add(vec3(sin(time.mul(3.1).add(at)), sin(time.mul(4.3).add(at.mul(1.3))).mul(0.7), sin(time.mul(3.7).add(at.mul(0.8)))).mul(q));
  // a crown that stands before a fight, or in it, thins out so that one sees what goes on behind: its sprays go one by one, each by its own number, bough by bough with the dark mass inside it, until a third are left (a fir, slim as it is, keeps more than half of its own, each with the snow on it); limbs and twigs stay, and so does its shadow. One that stands behind the fight (it is hotter on the camera's side of it than beyond it) hides nothing and keeps them all
  const past = normalize(iA.xz.sub(cameraPosition.xz)), fight = max(frontAt(iA.xz.add(past.mul(15))), frontAt(iA.xz.add(past.mul(36))).mul(0.9)).toVar(), before = smoothstep(0.08, 0.36, fight).mul(smoothstep(0.55, 0.8, fight.div(max(frontAt(iA.xz.sub(past.mul(24))), 0.02)))).mul(THIN).mul(step(LEAF.fir0[1] - 1, uv().y.mul(SHEET)).mul(step(uv().y.mul(SHEET), LEAF.fir0[1] + LEAF.fir0[3] + 1)).mul(-0.45).add(1)), spr = attribute('vcol', 'vec4').w.div(0.45), core = w.greaterThan(0.03).and(w.lessThan(0.1)), id = select(core, mix(spr.mul(0.4), rnd(bough, 6).mul(0.5), step(0.5, bough)), mix(spr, spr.mul(0.24).add(rnd(bough, 6).mul(0.76)), step(0.5, bough))), seen = w.greaterThan(0.3).or(w.greaterThan(0.1).and(w.lessThan(0.17))).or(core).and(spr.greaterThan(0.001)).and(id.lessThan(before)).select(float(1), float(0));
  const shed = w.greaterThan(0.1).and(w.lessThan(0.17)).and(abs(attribute('iD', 'vec4').y).greaterThan(0.4)); // (a fir that falls throws its snow off)
  m.positionNode = select(ghost.greaterThan(0.5).or(bare.greaterThan(0.5)).or(seen.greaterThan(0.5)).or(shed), vec3(iA.x, -400, iA.z), m.positionNode); // (a cone inside a snow fir: only its shadow is there; the leaves a dead bough has lost)
  // a tree's own hue (woods.js looks) is its leaves': of the wood it only takes how light or dark it is
  const tint = attribute('iC', 'vec4').xyz, t = uv().mul(SHEET), twig = step(LEAF.twig0[0], t.x).mul(step(t.x, LEAF.twigS[0] + LEAF.twigS[2])).mul(step(LEAF.twig0[1], t.y)).mul(step(t.y, LEAF.twig0[1] + LEAF.twig0[3])).toVar(), lone = vec3(smoothstep(0.02, 0.3, w).mul(0.68), throughClouds(vec3(iA.x.add(rg.x), iA.y, iA.z.add(rg.z))).mul(0.75).add(0.25), smoothstep(0.1, 0.5, foughtAt(iA.xz.add(rg.xz)))).toVarying('vThin'), thin = lone.x, wood = max(select(thin.lessThan(0.012), float(1), float(0)), twig);
  m.colorNode = m.colorNode.mul(mix(vec3(1), vec3(tint.y.mul(0.5).add(0.42)).div(max(tint, 0.05)).mul(mix(vec3(1), vec3(0.5, 0.44, 0.4), lone.z)), wood)); // (in the thick of a fight bark is sooty: a shelled wood stands dark behind the armies, no white antlers)
  const leafy = texture(sheetTexture('leaf'), uv()), blur = leafy.bias(2.4).rgb, crisp = leafy.rgb, mass = MASS.mul(select(thin.lessThan(0.012), float(0.12), twig.oneMinus().mul(smoothstep(0.02, 0.4, thin)))); m.colorNode = m.colorNode.mul(mix(vec3(1), blur.add(0.03).div(crisp.add(0.03)), mass)); // (each leaf light and dark was crumbs from where a battle is watched; bark keeps its cracks: blurred like the leaves a trunk was a thing of smooth clay)
  { // bark is deep: its cracks are dark and its plates catch a low sun, out of how light the scan is (a crack is a dark line in it), taken a pixel to the right and a pixel up from here
    const trunk_ = () => thin.lessThan(0.012).and(t.y.greaterThan(LEAF.bark0[1])), light_ = c => dot(c, vec3(0.3, 0.56, 0.14));
    m.normalNode = Fn(() => {
      const n = normalize(normalViewGeometry).toVar(), ux = dFdx(uv()).toVar(), uy = dFdy(uv()).toVar(), px = dFdx(positionView).toVar(), py = dFdy(positionView).toVar(), h0 = light_(crisp).toVar();
      If(trunk_(), () => {
        const h = by => light_(texture(sheetTexture('leaf'), uv().add(by)).grad(ux, uy).rgb).sub(h0).mul(1.2), a = cross(py, n), b = cross(n, px), det = dot(px, a).toVar(); // (1.2: how deep, in px of the land, a white plate stands over a black crack)
        n.assign(normalize(n.mul(abs(det).max(1e-7)).sub(a.mul(h(ux)).add(b.mul(h(uy))).mul(sign(det)))));
      });
      return n;
    })();
    m.colorNode = m.colorNode.mul(select(trunk_(), smoothstep(0.03, 0.34, light_(crisp)).mul(0.64).add(0.38), float(1)));
  }
  const px = max(dot(dFdx(t), dFdx(t)), dot(dFdy(t), dFdy(t))), more = max(float(0), log2(max(px, float(1e-8))).mul(0.5)).mul(0.32).add(1); // (what rig.js adds for the small sizes)
  m.opacityNode = m.opacityNode.div(more); // (the sheet's own small sizes keep their cover: leafpaint.js sizes)
  m.opacityNode = m.opacityNode.mul(mix(float(1), smoothstep(0.12, 0.34, abs(dot(normalize(cross(dFdx(positionView), dFdy(positionView))), normalize(positionView)))), step(0.64, thin))); // (a spray seen edge-on is a thorn of smeared leaves: it goes before it gets there)
  // (the cores throw the shadow of the whole mass of leaves: larger than they are, and pushed away from the sun, which leaves the shadow on the ground where it was and the sunny side of the crown free of it)
  m.castShadowPositionNode = Fn(() => { const p = vec3(pos).toVar(); p.addAssign(normalLocal.mul(1.3).sub(SUN.dir.mul(2.6)).mul(attribute('iB', 'vec4').x).mul(select(w.greaterThan(0.03).and(w.lessThan(0.1)), float(1), float(0)))); return select(w.greaterThan(0.1).or(bare.greaterThan(0.5)), vec3(iA.x, -400, iA.z), p); })();
  // a tree on fire: its leaves are eaten away from within, each spray with a glowing rim, and its bark cracks open; a burnt-out one (mv 0) and its
  // stump glow in their cracks for three quarters of a minute, from bright orange down to a dull red
  const lit = attribute('iB', 'vec4'), since = select(lit.y.greaterThan(0.001), max(FIRE_T.sub(lit.y), 0), float(-1)), up = lit.z.greaterThan(0.5), hot = vec3(select(since.lessThan(0).or(up.not()), float(0), smoothstep(0.4, 7, since).mul(1.1)), select(since.lessThan(0), float(0), select(up, smoothstep(1, 5, since), smoothstep(0, 45, since).oneMinus())), sin(g.x.mul(0.55).add(sin(g.z.mul(0.4)).mul(1.6))).mul(sin(g.y.mul(0.6).add(g.z.mul(0.5)))).mul(0.5).add(0.5)).toVarying('vHot');
  const burn = Fn(() => { // x: what is left of the leaf here, y: how much it glows
    const r = vec2(1, 0).toVar(); If(hot.x.add(hot.y).greaterThan(0.004), () => {
      const n = sin(t.x.mul(0.21).add(sin(t.y.mul(0.13)).mul(2.1))).mul(sin(t.y.mul(0.17).add(sin(t.x.mul(0.11)).mul(1.7)))).toVar(), left = hot.z.mul(0.7).add(n.mul(0.15)).add(0.18).sub(hot.x.mul(0.95)).toVar(); // (whole patches of the crown go, ragged at their rims; the bark glows along thin cracks)
      r.assign(mix(vec2(step(0, left), smoothstep(0.01, 0.075, left).oneMinus().mul(step(0.02, hot.x))), vec2(1, smoothstep(0.15, 0.03, dot(crisp, vec3(0.3, 0.56, 0.14))).add(0.04).mul(smoothstep(-0.25, 0.6, sin(t.x.mul(0.07).add(sin(t.y.mul(0.045)).mul(2.1))).mul(sin(t.y.mul(0.05).add(sin(t.x.mul(0.04)).mul(1.7)))))).mul(hot.y)), wood)); // (in wide patches the fire shows deep in the cracks of the bark, out of the scan: thin lines worked out here were a net of dashes round the trunk)
    }); return r; })().toVar();
  m.opacityNode = m.opacityNode.mul(burn.x); m.emissiveNode = m.emissiveNode.add(mix(vec3(0.42, 0.035, 0.008), vec3(1.9, 0.46, 0.07), burn.y).mul(burn.y));
  const needles = step(LEAF.fir0[1], t.y).mul(step(t.y, LEAF.fir0[1] + LEAF.fir0[3])), snow = max(step(LEAF.snow[0], t.x).mul(step(t.x, LEAF.snow[0] + LEAF.snow[2])).mul(step(LEAF.snow[1], t.y)), step(LEAF.snow0[0], t.x).mul(step(t.x, LEAF.snow1[0] + LEAF.snow1[2])).mul(needles)); /* (no light of its own in snow: it is as blue in the shade as the ground's) */ m.emissiveNode = m.emissiveNode.add(glowing(max(max(thin.mul(1.47).mul(twig.oneMinus()), wood.mul(0.26)), smoothstep(0.03, 0.06, w).mul(step(w, 0.1)).toVarying('vCore').mul(0.62).mul(step(LEAF.core[0], t.x)).mul(step(t.x, LEAF.core[0] + LEAF.core[2])).mul(step(LEAF.core[1], t.y))).mul(needles.mul(-0.6).add(1)).mul(snow.oneMinus()), lone.y).mul(burn.x)); m.leaf = thin.mul(twig.mul(-0.85).add(1)); m.holes = false; m.quiet = 0.45; // (light.js: the sun shines through its leaves, not through its wood; its shadow is that of wood and cores, which have no holes; beside a fight it steps back, but no crown goes black)
  return m;
}
// the floor sheet's boxes stand in a 4 x 4 grid: a copy's aux number (Pool.put) says which one it shows, so that one tuft and one
// flat pad draw every kind of grass, flower, litter and moss
export function floorMaterial() {
  if (floorM) return floorM;
  const k = attribute('iD', 'vec4').x, cell = vec2(k.mod(4), floor(k.div(4).add(0.01))).mul(0.25);
  const m = floorM = rigMaterial({ map: sheetTexture('floor'), normals: true, leafMip: SHEET, land: 'tint', side: THREE.DoubleSide, uv: uv().add(cell.toVarying('vCell')) });
  m.normalNode = normalViewGeometry; m.leaf = float(0.55); m.holes = false; m.opacityNode = m.opacityNode.mul(0.88); // (a tuft gets thinner far away, not a blot)
  return m;
}
export const CELL = Object.fromEntries(Object.entries(FLOOR).map(([k, [x, y]]) => [k, x / 256 + y / 64]));

// ---------------------------------------------------------------- small vector sums
const V = { add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], k: (a, s) => [a[0] * s, a[1] * s, a[2] * s], ad: (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], x: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len: a => Math.hypot(a[0], a[1], a[2]), n: a => { const l = Math.hypot(a[0], a[1], a[2]); return l > 1e-6 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0]; }, mix: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t] };
const TAU = Math.PI * 2, UP = [0, 1, 0], clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;

// a box of a sheet -> the part a card uses: [u0, u1, v at the stem, v at the tips]. c: that part, in the pixels it was painted in (p)
const uvBox = ([x, y, w, h], c, p = [w, h]) => { const [cx, cy, cw, ch] = c || [0, 0, ...p], kx = w / p[0], ky = h / p[1]; return [(x + cx * kx + 1.5) / SHEET, (x + (cx + cw) * kx - 1.5) / SHEET, (y + (cy + ch) * ky - 1.5) / SHEET, (y + cy * ky + 1.5) / SHEET]; };
const CUT = { broad0: [0, 22, 256, 204], broad1: [0, 22, 256, 204], broad2: [0, 22, 256, 204], oak0: [0, 22, 256, 204], oak1: [0, 22, 256, 204], elf0: [0, 0, 256, 236], elf1: [0, 30, 256, 208], elf2: [0, 0, 256, 236], rust0: [0, 16, 256, 210], rust1: [0, 16, 256, 210], bloss: [22, 24, 220, 180], fir0: [28, 0, 200, 250], fir1: [28, 0, 200, 250], firS: [28, 0, 200, 250], needle: [2, 36, 124, 172], snow: [6, 6, 116, 116], snow0: [1, 1, 254, 254], snow1: [1, 1, 254, 254], berry0: [0, 26, 256, 196] };
const BOX = {}; for (const [k, b] of Object.entries(LEAF)) BOX[k] = uvBox(b, CUT[k], SIZE[k] || [256, 256]);
const FBOX = uvBox(FLOOR.grass0);

// ---------------------------------------------------------------- the builder: one indexed geometry in the rig material's attributes
const foot8 = v => Math.max(0, Math.min(15, Math.round(v) + 8));
export class Plant {
  constructor(seed) { this.R = rng((seed * 2654435761) >>> 0); for (let i = 0; i < 4; i++) this.R(); this.P = []; this.N = []; this.T = []; this.C = []; this.W = []; this.I = []; this.n = 0; this.b = 0; this.at = [0, 0]; } // (b: the bough that is being built, 0: the trunk; at: x and z of where it leaves the trunk)
  r(a, b) { return a + (b - a) * this.R(); }
  v(p, n, u, v, c, w = 0, ghost = 0) { this.P.push(p[0], p[1], p[2]); this.N.push(n[0], n[1], n[2]); this.T.push(u, v); this.C.push(c[0], c[1], c[2], this.id || 0); this.W.push(0, 0, 0, 8 + 16 * w + 512 * this.b + 16384 * ghost + (this.b ? 32768 * (foot8(this.at[0]) + 16 * foot8(this.at[1])) : 0)); return this.n++; }
  tri(a, b, c) { this.I.push(a, b, c); }
  quad(a, b, c, d) { this.I.push(a, b, c, a, c, d); }
  // wood: a tube along pts (its radius at each of them), n sides, bark round it; col: a colour, or t -> colour
  tube(pts, rad, n, box, c, o = {}) {
    const [u0, u1, v0, v1] = BOX[box], m = pts.length; let len = 0; const at = [0]; for (let i = 1; i < m; i++) at.push(len += V.len(V.sub(pts[i], pts[i - 1])));
    const often = 1 / (o.grain || 9), v = this.R() * 2, tri = x => 1 - Math.abs(1 - x % 2), us = o.wrap || Math.min(1, Math.max(0.4, rad[0] * 0.55)), uo = this.R() * (1 - us), vs = [tri(v)]; let side = null, base = this.n;
    for (let i = 1, way = v < 1 ? 1 : -1; i < m; i++) { const w = vs[i - 1], step = (at[i] - at[i - 1]) * often; if (w + way * step > 1 || w + way * step < 0) way = w < 0.5 ? 1 : -1; vs.push(clamp(w + way * step, 0, 1)); } // (the bark along it: it turns back at a ring, never between two: there it was drawn out into straws)
    for (let i = 0; i < m; i++) {
      const d = V.n(V.sub(pts[Math.min(m - 1, i + 1)], pts[Math.max(0, i - 1)])); if (!side) side = V.n(V.x(d, Math.abs(d[1]) > 0.9 ? [0, 0, 1] : UP)); side = V.n(V.ad(side, d, -V.dot(side, d))); const up = V.x(d, side), t = at[i] / (len || 1), cc = typeof c === 'function' ? c(t, pts[i]) : c;
      for (let j = 0; j <= n; j++) { const a = (j % n) / n * TAU, e = V.add(V.k(side, Math.cos(a)), V.k(up, Math.sin(a))), bump = o.gnarl ? 1 + o.gnarl * Math.sin(a * 3 + i * 0.7) * (1 - t) : 1; this.v(V.ad(pts[i], e, rad[i] * bump), e, lerp(u0, u1, uo + tri((j % n + n % 2 / 4) / n * 2) * us), lerp(v0, v1, vs[i]), cc); } // (the bark runs out and back round the tube, so there is no seam, and up and back down along it, so it is nowhere drawn out. With an odd number of sides it turns back a little beside a corner: turning in the middle of a side it stood still there, and drew bars across the wood)
    }
    for (let i = 0; i + 1 < m; i++) for (let j = 0; j < n; j++) { const a = base + i * (n + 1) + j, b = a + n + 1; this.quad(a, b, b + 1, a + 1); }
    for (const [i, c, out] of [[m - 1, o.cap, 0], [0, o.foot, 0.35]]) if (c) { // the wood of its cut end (cap), or of its torn foot (seen when the tree has fallen)
      const d = V.n(i ? V.sub(pts[i], pts[i - 1]) : V.sub(pts[0], pts[1])), [a0, a1, b0, b1] = BOX.rings, k = this.v(V.ad(pts[i], d, out * rad[i]), d, (a0 + a1) / 2, (b0 + b1) / 2, c), first = this.n;
      for (let j = 0; j <= n; j++) { const q = (base + i * (n + 1) + j) * 3, a = j / n * TAU; this.v([this.P[q], this.P[q + 1], this.P[q + 2]], d, (a0 + a1) / 2 + Math.cos(a) * (a1 - a0) * 0.47, (b0 + b1) / 2 + Math.sin(a) * (b1 - b0) * 0.47, V.k(c, out ? 0.6 : 1)); }
      for (let j = 0; j < n; j++) this.tri(k, first + j, first + j + 1);
    }
  }
  // the dark inside of a puff: a rough ball (20 faces), flat below, where the leaves at the rim hide it; its light that of the puff
  core(c, r, col0, col1, box = 'core', lite = false) {
    this.id = (this.n * 0.6180339 % 1) * 0.44 + 0.002;
    const g = lite ? OCTA : CORE, [u0, u1, v0, v1] = BOX[box], b = this.n, tu = this.R() * TAU, ct = Math.cos(tu), st = Math.sin(tu); // (the leaves painted on it as seen from above)
    for (let i = 0; i < g.p.length; i++) { const n = g.p[i], k = 0.9 + this.R() * 0.16; this.v([c[0] + n[0] * r[0] * k, c[1] + n[1] * r[1] * k * (n[1] < 0 ? 0.42 : 1), c[2] + n[2] * r[2] * k], V.n([n[0] / r[0], n[1] / r[1], n[2] / r[2]]), lerp(u0, u1, 0.5 + 0.47 * (n[0] * ct - n[2] * st)), lerp(v0, v1, 0.5 + 0.47 * (n[0] * st + n[2] * ct)), V.mix(col0, col1, clamp(n[1] * 0.5 + 0.5, 0, 1)), 1); }
    for (const [i, j, k] of g.f) this.tri(b + i, b + j, b + k); this.id = 0;
  }
  // a leaf card: from its stem at p along d, len long and wid wide across s, its tip bent over by `droop` (a share of its length)
  // towards `down` (o.line: the points it runs through instead); n: point -> the light's normal; c: the colours at the stem, the middle and the tip; w: how loose
  card(p, d, s, len, wid, box, n, c, w, o = {}) {
    const [u0, u1, v0, v1] = Array.isArray(box) ? box : BOX[box], rows = o.line ? o.line.length : o.rows || 3, dr = o.droop == null ? 0.16 : o.droop, dn = o.down || [0, -1, 0], b = this.n, flip = o.flip ? 1 : 0, tip = o.tip == null ? 1 : o.tip; this.id = (b * 0.6180339 % 1) * 0.44 + 0.002;
    for (let i = 0; i < rows; i++) {
      const t = i / (rows - 1), m = o.line ? o.line[i] : V.ad(V.ad(p, d, len * t), dn, dr * len * t * t), hw = wid / 2 * lerp(1, tip, t), cc = rows === 2 ? (i ? c[2] : c[0]) : t < 0.5 ? V.mix(c[0], c[1], t * 2) : V.mix(c[1], c[2], t * 2 - 1);
      for (const e of [-1, 1]) { const q = V.ad(m, s, hw * e); this.v(q, n(q, t, e), (e < 0) !== !!flip ? u0 : u1, lerp(v0, v1, t), cc, Math.round(w * lerp(0.7, 1, t))); }
    }
    for (let i = 0; i + 1 < rows; i++) { const a = b + i * 2; this.quad(a, a + 1, a + 3, a + 2); } this.last = this.id; this.id = 0;
  }
  geometry() {
    if (this.raise) for (let i = 1; i < this.P.length; i += 3) { const t = clamp((this.P[i] - 2.5) / 6, 0, 1); this.P[i] += this.raise * t * t * (3 - 2 * t); } // (a taller trunk: what lies above its foot is lifted)
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.T, 2));
    g.setAttribute('vcol', new THREE.Float32BufferAttribute(this.C, 4)); g.setAttribute('rig', new THREE.Float32BufferAttribute(this.W, 4)); g.setIndex(this.n > 65535 ? new THREE.Uint32BufferAttribute(this.I, 1) : new THREE.Uint16BufferAttribute(this.I, 1));
    let top = 0, w = 0, d = 0; for (let i = 0; i < this.P.length; i += 3) { top = Math.max(top, this.P[i + 1]); w = Math.max(w, Math.abs(this.P[i])); d = Math.max(d, Math.abs(this.P[i + 2])); }
    g.userData = { attrs: ['position', 'normal', 'uv', 'vcol', 'rig'], top, tris: this.I.length / 3, size: [w * 2, d * 2] }; return g;
  }
}
const CORE = (() => { const t = (1 + Math.sqrt(5)) / 2, p = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(V.n), f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]]; return { p, f }; })();
const OCTA = { p: [[0, 1, 0], [1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1], [0, -1, 0]], f: [[0, 2, 1], [0, 3, 2], [0, 4, 3], [0, 1, 4], [5, 1, 2], [5, 2, 3], [5, 3, 4], [5, 4, 1]] };

// a smooth line through some points, in n steps
function curve(pts, n) {
  const out = [], m = pts.length - 1;
  for (let i = 0; i <= n; i++) { const q = i / n * m, k = Math.min(m - 1, Math.floor(q)), t = q - k, a = pts[Math.max(0, k - 1)], b = pts[k], c = pts[k + 1], d = pts[Math.min(m, k + 2)], t2 = t * t, t3 = t2 * t; out.push([0, 1, 2].map(j => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t2 + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t3))); }
  return out;
}
const RAMP = (a, b, c) => [col(a), col(b), col(c)];
const tone = (R, o) => { o = clamp(o, -0.25, 1.25); return o < 0 ? V.k(R[0], 1 + o * 0.8) : o < 0.5 ? V.mix(R[0], R[1], o * 2) : o <= 1 ? V.mix(R[1], R[2], o * 2 - 1) : V.k(R[2], 1 + (o - 1) * 0.6); };

// ---------------------------------------------------------------- wood
const TORN = [0.66, 0.5, 0.34]; // (the colour of torn wood and soil under a trunk)
// a trunk through pts (r0 at the foot .. r1 at the top), its foot spreading into roots that go down into the soil
function trunk(P, pts, r0, r1, o = {}) {
  const n = o.rings || 7, L = curve(pts, n), c = o.c || [1, 1, 1], box = o.box || 'bark0', dark = V.k(c, 0.5), H = L[n][1];
  L.unshift([L[0][0], -2.6, L[0][2]]); const rad = L.map((p, i) => i === 0 ? r0 * 1.35 : lerp(r0, r1, Math.pow(clamp((i - 1) / n, 0, 1), o.pow || 0.9)) * (1 + 0.55 * Math.exp(-Math.max(0, p[1]) * 0.9 / r0)));
  P.tube(L, rad, o.sides || 7, box, (t, p) => V.mix(dark, c, clamp(p[1] / (o.shade || 5) + 0.15, 0.2, 1) * (p[1] > H * 0.55 && o.leafy !== false ? 0.72 : 1)), { gnarl: o.gnarl == null ? 0.12 : o.gnarl, foot: TORN });
  const k = o.roots == null ? 5 : o.roots, a0 = P.r(0, TAU);
  for (let i = 0; i < k; i++) {
    const a = a0 + (i + P.r(-0.25, 0.25)) / k * TAU, l = r0 * P.r(2.3, 3.5) * (o.reach || 1), dx = Math.cos(a), dz = Math.sin(a), b = P.r(-0.5, 0.5);
    P.tube(curve([[dx * r0 * 0.45, r0 * P.r(1.2, 1.8), dz * r0 * 0.45], [dx * r0 * 1.25, r0 * 0.45, dz * r0 * 1.25], [dx * l * 0.72 - dz * b, 0.12, dz * l * 0.72 + dx * b], [dx * l - dz * b * 2, -1.1, dz * l + dx * b * 2]], 3), [r0 * 0.44, r0 * 0.42, r0 * 0.27, r0 * 0.06], o.fine ? 4 : 3, box, t => V.mix(V.k(c, 0.72), dark, t * 0.7));
  }
  return L.slice(1);
}
// a limb from the trunk line L (at the share h of it) to the point b, rising first
function limb(P, L, h, b, r, o = {}) {
  const q = h * (L.length - 1), i = Math.min(L.length - 2, Math.floor(q)), a = V.mix(L[i], L[i + 1], q - i), d = V.sub(b, a), l = V.len(d);
  const m1 = V.add(V.ad(a, d, 0.35), [P.r(-0.08, 0.08) * l, (o.rise == null ? 0.1 : o.rise) * l, P.r(-0.08, 0.08) * l]), m2 = V.add(V.ad(a, d, 0.7), [P.r(-0.07, 0.07) * l, (o.rise == null ? 0.1 : o.rise) * 0.8 * l, P.r(-0.07, 0.07) * l]);
  const n = o.seg || 3, pts = curve([a, m1, m2, b], n); P.tube(pts, pts.map((_, j) => lerp(r, o.r1 == null ? r * 0.22 : o.r1, j / n)), o.sides || 4, o.box || 'bark0', V.k(o.c || [1, 1, 1], o.k || 0.66)); return pts;
}

// ---------------------------------------------------------------- crowns
// puffs: [{ c: middle, r: radii, ramp }], each a cloud of leaves with a round back and a flat, shaded underside; o: ramp, boxes, len (a card's length), asp (its
// width by its length), lift (how far the tips stand off), droop, dens, foot (how far below its middle a cloud's rim goes, a share of its height), fly (share of loose
// sprays standing out at the rim), up (the leaves climb steeply), flat (a pad's rim reaches out), crev (how dark it may get between two clouds), core (how large the
// dark mass inside is), bright. A puff's own: b its bough's number, dir the way that bough grows, hue its green.
// A clump of leaves (a card) grows as shoots do, up and outward to the light, never down like thatch; it is lit as one, by the round back of its cloud. (Until
// 2026-12-27 the tips hung down the slope, each card dark at its stem and light at its tip: every crown looked like wet kelp.)
function crown(P, puffs, o) {
  const lo = Math.min(...puffs.map(p => p.c[1] - p.r[1])), hi = Math.max(...puffs.map(p => p.c[1] + p.r[1])), mid = V.k(puffs.reduce((a, p) => V.add(a, p.c), [0, 0, 0]), 1 / puffs.length), far = Math.max(...puffs.map(p => Math.hypot(p.c[0] - mid[0], p.c[2] - mid[2]) + p.r[0]));
  const inside = (q, j) => { const p = puffs[j]; return Math.hypot((q[0] - p.c[0]) / p.r[0], (q[1] - p.c[1]) / p.r[1], (q[2] - p.c[2]) / p.r[2]); };
  puffs.forEach((p, me) => {
    P.b = p.b || 0; P.at = p.at || [0, 0]; const ramp = p.ramp || o.ramp, [rx, ry, rz] = p.r, dir = p.dir, L = p.len || o.len, W = L * (o.asp || 1.25), foot = -(o.foot == null ? 0.3 : o.foot), k = (o.core == null ? 0.7 : o.core) * 0.92;
    if (k > 0) P.core([p.c[0], p.c[1] + ry * 0.04, p.c[2]], [rx * k, ry * k * 0.8, rz * k], V.k(tone(ramp, -0.06), 0.95), V.k(tone(ramp, 0.42), 1), o.coreBox || 'core', p.lite);
    const own = p.hue || [1, 1, 1], hue = [P.r(0.92, 1.1) * own[0], own[1], P.r(0.88, 1.08) * own[2]], pk = P.r(-0.05, 0.05), e2 = Math.pow((Math.pow(rx * rz, 1.6) + Math.pow(rx * ry, 1.6) + Math.pow(rz * ry, 1.6)) / 3, 1 / 1.6), n = Math.max(4, Math.round((o.dens || 1) * TAU * e2 * (1 - foot) / (L * W * 0.41))), a0 = P.r(0, TAU);
    for (let i = 0; i < n; i++) {
      // (evenly over the back, from its top down to a little under its rim: a golden spiral, a little shaken)
      const y = 1 - (i + P.r(0.2, 0.8)) / n * (1 - foot), a = a0 + i * 2.39996 + P.r(-0.3, 0.3), st = Math.sqrt(Math.max(0, 1 - y * y)), ca = Math.cos(a), sa = Math.sin(a), low = Math.max(0, -y), flat = y < 0 ? 0.55 : 1, q = [p.c[0] + rx * st * ca, p.c[1] + ry * y * flat, p.c[2] + rz * st * sa], nn = V.n([st * ca / rx, y / ry, st * sa / rz]);
      let crev = 0, deep = false; for (let e = 0; e < puffs.length; e++) if (e !== me) { const d = inside(q, e); if (d < 0.76) { deep = true; break; } if (d < 1.35) crev += (1.35 - d) / 0.6 * (puffs[e].c[1] > p.c[1] ? 0.5 : 0.22); } if (deep) continue;
      const loose = st > 0.55 && P.R() < (o.fly == null ? 0.16 : o.fly), out = [ca, 0, sa], climb = o.up ? 1.5 : 0.62 - 0.45 * low;
      let g = V.add(V.add(V.k(out, 0.35 + 0.75 * st), [P.r(-0.5, 0.5), climb + P.r(-0.25, 0.25), P.r(-0.5, 0.5)]), dir ? V.k(dir, 0.55) : [0, 0, 0]); const s0 = V.dot(g, nn), lift = Math.tan((o.lift == null ? 0.34 : o.lift) + P.r(-0.16, 0.26) + (loose ? 0.4 : 0)); g = V.ad(g, nn, -s0); g = V.n(V.ad(V.n(g), nn, lift));
      const roll = P.r(-0.34, 0.34), s = V.n(V.add(V.n(V.x(g, nn)), V.k(nn, roll))), face = V.n(V.x(g, s)), fn = V.dot(face, nn) < 0 ? V.k(face, -1) : face, len = L * P.r(0.84, 1.18) * (loose ? 0.86 : 1), from = V.ad(V.ad(q, g, -len * (loose ? 0.3 : 0.48)), nn, -0.12 * L);
      const ox = (o.bright || 0) + (p.k || 0) + pk + 0.36 + 0.42 * y * (y < 0 ? 1.4 : 1) + 0.16 * (q[1] - lo) / (hi - lo || 1) - Math.min(o.crev || 0.5, crev) + P.r(-0.13, 0.13), old = dir ? P.R() : 1, dry = old < 0.028 ? [1.5, 1, 0.56] : [1, 1, 1], b = P.r(0.9, 1.1), jit = [hue[0] * P.r(0.94, 1.08) * dry[0] * b, own[1] * dry[1] * b, hue[2] * P.r(0.9, 1.08) * dry[2] * b]; // (a yellowed spray here and there)
      const c = [tone(ramp, ox - 0.1), tone(ramp, ox), tone(ramp, ox + 0.07)].map(v => [v[0] * jit[0], v[1] * jit[1], v[2] * jit[2]]), G = V.n([(q[0] - mid[0]) / far, (q[1] - lo) / (hi - lo || 1) - 0.25, (q[2] - mid[2]) / far]), whole = V.n(V.add(V.add(V.k(nn, 0.62), V.k(G, 0.34)), V.add(V.k(fn, 0.2), [P.r(-0.1, 0.1), 0.1, P.r(-0.1, 0.1)])));
      const nor = (x, u) => { const e = V.n([(x[0] - p.c[0]) / rx, (x[1] - p.c[1]) / ry, (x[2] - p.c[2]) / rz]); return V.n(V.add(V.k(whole, 0.7), V.k(e, 0.3))); };
      const bx = p.boxes || o.boxes; P.card(from, g, s, len, len * (o.asp || 1.25) * P.r(0.92, 1.1), bx[(P.R() * bx.length) | 0], nor, c, 10 + (loose ? 5 : P.r(0, 3)), { droop: (o.droop == null ? 0.1 : o.droop) * P.r(0.5, 1.4), flip: P.R() < 0.5, rows: 2 });
    }
  }); P.b = 0;
}
// a crown of boughs that stand apart: each a limb out of the trunk line L, twigs at its end and two or three masses of leaves on it, with air between
// it and the next, through which one sees limbs, trunk and ground. S: [{ a: which way (radians), d: how far out, y: how high, s: its size, h: where it leaves the
// trunk (a share), n: how many masses (3), dead: no leaves, ramp, k }]; o.gentle: they vary less from tree to tree, o.pad: how flat their masses are. -> the puffs for crown()
const HUES = [[1, 1, 1], [1.13, 1.03, 0.84], [0.88, 0.97, 1], [1.07, 0.96, 0.86], [0.92, 1.01, 0.92], [1.15, 1.05, 0.82]];
function boughs(P, L, S, o, bare) {
  const F = [], h0 = P.r(0, HUES.length) | 0; S.forEach((g, i) => {
    const h = g.h == null ? clamp((g.y - 3.4) / 24, 0.4, 0.95) : g.h, j = h * (L.length - 1), m = V.mix(L[Math.floor(j)], L[Math.min(L.length - 1, Math.floor(j) + 1)], j - Math.floor(j)), ca = Math.cos(g.a), sa = Math.sin(g.a), c = [m[0] + ca * g.d, g.y, m[2] + sa * g.d], sd = P.R() < 0.5 ? -1 : 1, s = g.s, at = (u, v, w) => [c[0] + (ca * u - sa * v) * s, c[1] + w * s, c[2] + (sa * u + ca * v) * s], r = (o.limb || 0.8) * (0.6 + 0.4 * s / 4);
    P.b = o.id || Math.min(15, i + 1) + (o.gentle ? 16 : 0); P.at = o.at || [m[0], m[2]];
    if (g.d > 1.5) {
      const l = limb(P, L, h, V.add(c, [ca * s * 0.35, -s * 0.22, sa * s * 0.35]), r, { c: o.bark, box: o.box, sides: o.sides || 4, r1: r * 0.14, rise: o.rise == null ? 0.02 : o.rise, k: 0.86 }), n = l.length;
      const w = V.n(V.sub(l[n - 1], l[n - 2])), tc = o.twig || [0.38, 0.34, 0.28]; P.card(l[n - 2], w, V.n([-w[2] + P.r(-0.3, 0.3), P.r(-0.4, 0.4), w[0] + P.r(-0.3, 0.3)]), V.len(V.sub(l[n - 1], l[n - 2])) + s * 1.05, s * 2, 'twig0', () => V.n([w[0] * 0.4, 0.8, w[2] * 0.4]), [V.k(tc, 0.8), tc, V.k(tc, 1.12)], 4, { rows: 2, droop: 0.05 }); // (twigs fan out through the leaves: all that a dead bough has)
      if (bare || g.dead) { spray(P, l[1], V.n(V.add(V.sub(l[n - 1], l[1]), [P.r(-2, 2), 2.4, P.r(-2, 2)])), s * 1.5, 'twig0', o.dead ? V.k(o.dead, 0.6) : V.k(BARK.dead, 0.7)); if (bare) return; }
    }
    if (bare || g.dead) return; const hue = HUES[(h0 + i * (g.d < 1.5 ? 1 : 1 + (i % 2))) % HUES.length], dir = V.n([ca, P.r(0, 0.24), sa]), add = (u, v, w, k, sq, kk) => F.push({ c: at(u, v, w * (o.pad || 1)), r: [s * k * 1.12, s * k * sq * (o.pad || 1), s * k * P.r(0.98, 1.18)], /* (wider than high, flat below: storeys with air between them, no balls) */ k: (g.k || 0) + kk, b: P.b, at: P.at, dir: V.n(V.add(dir, [-sa * v * 0.9, 0, ca * v * 0.9])), hue, ramp: g.ramp, lite: k < 0.75 }), n = g.n || 4;
    add(-0.05, 0, 0.06, 0.9, 0.7, 0.03); if (n > 1) add(0.84, sd * P.r(0.12, 0.44), P.r(-0.2, 0), 0.66, 0.66, -0.02); if (n > 2) add(P.r(-0.2, 0.24), -sd * P.r(0.72, 0.92), P.r(-0.16, 0.12), 0.64, 0.68, 0); if (n > 3) add(P.r(-0.9, -0.66), sd * P.r(0.1, 0.5), P.r(0.06, 0.26), 0.6, 0.66, 0.02);
  }); P.b = 0; P.at = [0, 0]; return F;
}
// the other crowns: each puff a bough of its own, held where the trunk line L passes under it; grip: what is built next belongs to it
const mark = (F, L, gentle = true) => { F.forEach((f, i) => { f.b = Math.min(15, i + 1) + (gentle ? 16 : 0); let j = 0; while (j < L.length - 1 && L[j + 1][1] < f.c[1] * 0.8) j++; f.at = [L[j][0], L[j][2]]; }); return F; };
const grip = (P, f) => { P.b = f ? f.b : 0; P.at = f ? f.at : [0, 0]; };
// strands hanging from a rim (willow, the old elf trees' beards)
function hang(P, at, len, wid, ramp, o = {}) {
  const out = V.n([at[0] - (o.mid ? o.mid[0] : 0), 0, at[2] - (o.mid ? o.mid[2] : 0)]), s = V.n([-out[2] + P.r(-0.35, 0.35), 0, out[0] + P.r(-0.35, 0.35)]), k = o.k || 0, a = P.r(0.75, 1.25);
  const nor = (q, t) => V.n([out[0] * 0.8 + P.r(-0.1, 0.1), 0.75 - t * 0.35, out[2] * 0.8]), line = [[0, 0], [0.13, -0.1], [0.2, -0.5], [0.17, -1]].map(([x, y]) => [at[0] + out[0] * x * a * len, at[1] + y * len, at[2] + out[2] * x * a * len]);
  P.card(at, UP, s, len, wid, P.R() < 0.5 ? 'will0' : 'will1', nor, [tone(ramp, 0.66 + k), tone(ramp, 0.5 + k), tone(ramp, 0.92 + k)], 13, { line, flip: P.R() < 0.5 });
}
// a fir: tiers of boughs round the trunk over dark cones. H high, W wide at the foot; box: 'fir0' green, 'firS' under snow
function fir(P, H, W, o = {}) {
  const T = o.tiers || 8, y0 = o.foot == null ? H * 0.13 : o.foot, lean = o.lean || [0, 0], at = y => [lean[0] * y / H * (y / H), y, lean[1] * y / H * (y / H)], box = o.box || 'fir0', c = o.c || [1, 1, 1], bc = o.bark || col('#a08468');
  if (o.far) P.tube([[0, -3, 0], [0, H * 0.3, 0], at(H * 0.97)], [H * 0.042, H * 0.03, 0.08], 4, 'bark0', V.k(bc, 0.8)); else P.tube([[0, -3, 0], [0, 0, 0], at(H * 0.35), at(H * 0.7), at(H * 0.97)], [H * 0.045, H * 0.038, H * 0.028, H * 0.016, 0.08], 6, 'bark0', V.k(bc, 0.8), { foot: TORN }); for (let i = 0; i < (o.far ? 0 : 4); i++) { const a = i * 1.57 + P.r(-0.4, 0.4), r = H * 0.036; P.tube([[Math.cos(a) * r * 0.5, r * 1.4, Math.sin(a) * r * 0.5], [Math.cos(a) * r * 1.5, r * 0.4, Math.sin(a) * r * 1.5], [Math.cos(a) * r * 2.9, -0.9, Math.sin(a) * r * 2.9]], [r * 0.45, r * 0.42, 0.08], 4, 'bark0', V.k(bc, 0.6)); }
  const half = u => W / 2 * (Math.pow(1 - u, o.pow || 0.86) * 0.94 + 0.06), Y = u => y0 + (H * 0.93 - y0) * u;
  if (o.core !== 0) for (let k = 0; k < 4; k++) { // the dark inside: four cones, each a skirt over the next
    const u0 = k / 4, u1 = (k + 1.45) / 4, r = half(u0) * (0.43 - k * 0.05), n = 7, [a0, a1, b0, b1] = BOX.coreN, b = P.n, yb = Y(u0) - half(u0) * 0.34, yt = Math.min(H * 0.86, Y(Math.min(1, u1))), dc = V.k(o.dark || [0.2, 0.32, 0.3], 1.5), m = at(yb), mt = at(yt);
    for (let j = 0; j <= n; j++) { const a = j / n * TAU, q = r * (j % n % 2 ? 0.86 : 1.08); P.v([m[0] + Math.cos(a) * q, yb - (j % n % 2 ? 0 : r * 0.12), m[2] + Math.sin(a) * q], V.n([Math.cos(a), 0.45, Math.sin(a)]), lerp(a0, a1, j / n), b1, dc); P.v([mt[0], yt, mt[2]], V.n([Math.cos(a), 0.7, Math.sin(a)]), lerp(a0, a1, j / n), b0, dc); }
    for (let j = 0; j < n; j++) P.tri(b + j * 2, b + j * 2 + 1, b + j * 2 + 2);
  }
  for (let k = 0; k < T; k++) for (const over of [0, 1]) { // a tier, and a shorter one between it and the next, in its gaps
    const u = (k + over * 0.5) / (T - 0.35), y = Y(u), R0 = half(u) * (over ? 0.84 : 1) * P.r(0.94, 1.06), n = Math.max(4, Math.round(lerp(o.n || 9, 4.6, Math.pow(u, 0.8)) - over * 1.2)), a0 = P.r(0, TAU); if (o.thin && P.R() < o.thin) continue;
    for (let j = 0; j < n; j++) {
      if (o.miss && P.R() < o.miss) continue;
      P.b = 1 + (k * 4 + j + over * 2) % 15 + (o.far ? 16 : 0); P.at = [0, 0]; const a = a0 + (j + P.r(-0.2, 0.2)) / n * TAU, L = (R0 + 0.6) * P.r(0.86, 1.14), m = at(y), ox = Math.cos(a), oz = Math.sin(a), fall = (o.fall == null ? 0.34 : o.fall) + P.r(-0.08, 0.1) - u * 0.14, d = V.n([ox, -fall, oz]), s = V.n([-oz, P.r(-0.14, 0.14), ox]), w = Math.min(L * 0.92, 2 + L * 0.72), green = over && o.inner && P.R() < (o.bared == null ? 0.6 : o.bared), white = !green && o.dust && P.R() < o.dust, lit = (0.72 + 0.36 * u + (over ? -0.12 : 0.05)) * P.r(0.9, 1.1), k3 = green ? o.inner : white ? [0.88, 0.86, 0.83] : c;
      const nor = (q, t) => V.n([ox * (0.5 + 0.35 * t) + P.r(-0.05, 0.05), 0.62 - 0.1 * t, oz * (0.5 + 0.35 * t)]);
      P.card([m[0] + ox * 0.2, y + P.r(-0.35, 0.35), m[2] + oz * 0.2], d, s, L * (green ? 1.16 : 1.04), w * (green ? 1.1 : 1), green ? 'fir0' : white ? 'firS' : box === 'fir0' && P.R() < 0.5 ? 'fir1' : box, nor, [V.k(k3, lit * 0.45), V.k(k3, lit * 0.92), V.k(k3, lit * 1.18)], 8, { droop: o.droop == null ? 0.16 : o.droop, flip: P.R() < 0.5, rows: o.rows || 3, tip: 0.9 });
    }
  }
  P.b = 0; const t = at(H * 0.93); for (let i = 0; i < 3; i++) { const a = i * 1.05 + 0.3, s = [Math.cos(a), 0, Math.sin(a)]; P.card([t[0], H * 0.82, t[2]], UP, s, H * 0.19, H * 0.085, box, () => V.n([s[2] * 0.5, 0.8, -s[0] * 0.5]), [V.k(c, 0.8), c, V.k(c, 1.15)], 6, { droop: 0, rows: 2 }); }
}
// a bough of needles through the points M (stem, middle, tip), wid wide across s at the stem: two slopes that fall away from its middle like a roof (sag: how steeply), narrower
// half way out, a point at its tip; c: the colours at the stem, the middle and the tip
function bough(P, M, s, wid, sag, box, nor, c, w) {
  const [u0, u1, v0, v1] = BOX[box], b = P.n, um = (u0 + u1) / 2, hu = (u1 - u0) / 2 * (P.R() < 0.5 ? -1 : 1); P.id = (b * 0.6180339 % 1) * 0.44 + 0.002;
  for (const [i, t, q] of [[0, 0, 1], [1, 0.5, 0.74]]) for (const e of [-1, 0, 1]) { const p = V.ad(M[i], s, e * wid / 2 * q); p[1] = Math.max(0.2, p[1] - Math.abs(e) * sag * wid * q); P.v(p, nor(t, e), um + hu * e * q, lerp(v0, v1, t), V.k(c[i], e ? 0.86 : 1.12), Math.round(w * (0.7 + 0.3 * t))); }
  P.v(M[2], nor(1, 0), um, v1, c[2], w); for (const j of [0, 1]) { P.quad(b + j, b + j + 1, b + j + 4, b + j + 3); P.tri(b + 3 + j, b + 4 + j, b + 6); } P.last = P.id; P.id = 0;
}
// the snow on that bough from the share t0 to t1 of its length, wid wide: a thick soft pillow, longer than wide, thickest in its middle. Its rim dips in among the needles, which hide it, and is blue, for it
// looks at the sky low down and away from the sun; its shoulder is round, its back smooth; no two have one outline, and none hangs under the ground. thick: how high, k: how white, n: how many corners
function pile(P, M, s, wid, t0, t1, thick, k, sag = 0, n = 8) { const taper = sag > 0; /* (it narrows as its bough does) */
  const [u0, u1, v0, v1] = BOX[P.R() < 0.5 ? 'snow0' : 'snow1'], b = P.n, a0 = P.r(0, TAU), p1 = P.r(0, TAU), p2 = P.r(0, TAU), tm = (t0 + t1) / 2, on = t => t < 0.5 ? V.mix(M[0], M[1], t * 2) : V.mix(M[1], M[2], t * 2 - 1), d = V.n(V.sub(on(Math.min(1, tm + 0.2)), on(Math.max(0, tm - 0.2)))); let up = V.n(V.x(s, d)); if (up[1] < 0) up = V.k(up, -1); up = V.n(V.add(up, [0, 0.7, 0]));
  const put = (t, e0, h, nn, c, x = 0, y = 0) => { const e = e0 * (taper ? (t < 0.5 ? 1.2 - 0.5 * t : 0.95 * (1.72 - 1.44 * t)) : 1), p = V.ad(V.ad(on(t), s, e * wid / 2), up, h); p[1] = Math.max(0.1, p[1] - Math.abs(e) * wid * sag); P.v(p, nn, lerp(u0, u1, 0.5 + x * 0.5), lerp(v0, v1, 0.5 + y * 0.5), [c[0] * k, c[1] * k, c[2] * k], 2); };
  for (const [q, h, side, rise, c, m] of [[1.24, -0.3, 1, 0.1, [0.74, 0.83, 0.95], 1], [0.74, 0.68, 0.64, 0.74, [0.9, 0.93, 0.98], 0.56]]) for (let j = 0; j < n; j++) { const a = a0 + j / n * TAU, ca = Math.cos(a), sa = Math.sin(a), r = q * (1 + 0.15 * Math.sin(a * 2 + p1) + 0.11 * Math.sin(a * 3 + p2)); put(clamp(tm + ca * r * (t1 - t0) / 2, 0.02, 1.03), sa * r, h * thick, V.n(V.add(V.add(V.k(d, ca * side), V.k(s, sa * side)), [0, rise, 0])), c, ca * m, sa * m); }
  put(tm + P.r(-0.06, 0.06) * (t1 - t0), 0, thick, V.n(V.add(up, [0, 0.6, 0])), [0.95, 0.97, 1]); for (let j = 0; j < n; j++) { const e = (j + 1) % n; P.quad(b + j, b + e, b + n + e, b + n + j); P.tri(b + n + j, b + n + e, b + 2 * n); }
}
// a fir, bowed down with snow or green: few heavy boughs in uneven tiers with dark gaps between them, in which one sees a trunk of rough bark and dead twigs. Each bough is green; what lies on it is a pillow of its
// own, and a good third of them have shed theirs. H high, W wide, T tiers, n boughs in the lowest; fall, droop: how the boughs hang; miss: boughs gone, bald: the side (an angle) that has lost its own;
// snow: how many boughs carry any (0: a fir of the green lands); broken: the share of the height where its top broke off
function snowy(P, { H, W, T, n = 8, foot = H * 0.1, pow = 0.9, fall = 0.5, droop = 0.24, miss = 0.06, bald = null, snow = 0.95, thick = 0.85, broken = 0, lean = [0, 0], green = [1.3, 0.9, 1], full = 1, bark = [0.5, 0.43, 0.36], stubs = 7, small = false }) { // (small: a young one, with a third of the corners)
  const at = y => [lean[0] * (y / H) ** 2, y, lean[1] * (y / H) ** 2], half = u => W / 2 * (Math.pow(1 - u, pow) * 0.9 + 0.1), top = broken || 0.97, bc = bark, Yu = u => lerp(foot, H * 0.93, u);
  if (small) P.tube([[0, -1, 0], at(H * 0.4), at(H * top)], [H * 0.036, H * 0.026, 0.05], 3, 'bark0', V.k(bc, 0.8)); else P.tube([[0, -3, 0], [0, 0.4, 0], at(H * 0.3), at(H * Math.min(0.66, top * 0.8)), at(H * top)], [H * 0.056, H * 0.047, H * 0.036, H * 0.021, broken ? H * 0.014 : 0.08], 6, 'bark0', (t, p) => V.k(bc, clamp(0.62 + p[1] / H * 0.7, 0.6, 1.1)), { foot: TORN, grain: 7, gnarl: 0.1, cap: broken ? [0.9, 0.78, 0.6] : null });
  for (let k = 0; k < (small ? 1 : 3); k++) { // three wide cones that are only its shadow, each a skirt over the next
    const u0 = k / 3, u1 = Math.min(top - 0.04, (k + (small ? 2.6 : 1.5)) / 3), r = half(u0) * (small ? 0.5 : 0.36), m = small ? 4 : 6, [a0, a1, b0, b1] = BOX.coreN, b = P.n, yb = Yu(u0) - half(u0) * 0.3, yt = Yu(u1), p = at(yb), q = at(yt), dc = [0.12, 0.15, 0.115]; if (u0 >= top) break;
    for (let j = 0; j <= m; j++) { const a = j / m * TAU, e = r * (j % m % 2 ? 0.7 : 1.16); P.v([p[0] + Math.cos(a) * e, yb, p[2] + Math.sin(a) * e], V.n([Math.cos(a), 0.45, Math.sin(a)]), lerp(a0, a1, j / m), b1, dc, 1, 1); P.v([q[0], yt, q[2]], V.n([Math.cos(a), 0.7, Math.sin(a)]), lerp(a0, a1, j / m), b0, dc, 1, 1); } for (let j = 0; j < m; j++) P.tri(b + j * 2, b + j * 2 + 1, b + j * 2 + 2);
  }
  const wind = bald == null ? P.r(0, TAU) : bald, tw = [bc[0] * 0.62, bc[1] * 0.6, bc[2] * 0.6]; // (wind: the side it blows the snow off)
  for (let i = 0; i < stubs; i++) { // the dead twigs in the gaps, brittle and grey, the longest low down
    const u = (i + P.r(0.1, 0.9)) / stubs * (broken || 0.86), y = Math.max(1.4, Yu(u) - half(u) * 0.12), a = i * 2.4 + P.r(-0.5, 0.5), o = at(y), d = V.n([Math.cos(a), P.r(-0.34, 0.06), Math.sin(a)]), l = half(u) * P.r(0.5, 0.86) + 0.8; P.card(o, d, V.n([-d[2], P.r(-0.8, 0.8), d[0]]), l, l * 0.8, 'twig0', () => V.n([d[0] * 0.6, 0.6, d[2] * 0.6]), [V.k(tw, 0.7), tw, V.k(tw, 1.25)], 4, { rows: 2, droop: 0.1 });
  }
  for (let k = 0; k < T; k++) { // tier by tier; a bough leaves the trunk level, hangs under its load and lifts its tip again
    const u = 1 - Math.pow(1 - clamp((k + P.r(-0.16, 0.16)) / (T - 0.45), 0, 1), 1.12); if (broken && u > broken - 0.06) break;
    const y = Yu(u), m = Math.max(5, Math.round(lerp(n, 5, u))), a0 = P.r(0, TAU), R0 = half(u) * P.r(0.84, 1.12) * (k % 2 ? 0.88 : 1.06), slid = a0 + P.r(0, TAU); // (slid: where this tier has shaken its snow off)
    for (let j = 0; j < m; j++) {
      const a = a0 + (j + P.r(-0.24, 0.24)) / m * TAU, lee = bald != null && Math.cos(a - bald) > 0.35; if (P.R() < miss || (lee && P.R() < 0.55 && u < 0.72)) continue;
      P.b = 1 + (k * 4 + j) % 15 + (j % 3 ? 16 : 0); P.at = [0, 0]; const w = P.r(0.8, 1.25), L = (R0 + 0.8) * P.r(0.82, 1.16), o = at(y), ox = Math.cos(a), oz = Math.sin(a), s = V.n([-oz, P.r(-0.2, 0.2), ox]), wid = Math.min(L * 1.08, 1.8 + L * 0.66 * full), down = (fall * w - u * 0.16) * L, y0 = y + P.r(-0.5, 0.5), lit = (0.7 + 0.34 * u) * P.r(0.82, 1.18), g = V.k(green, lit), sag = P.r(0.12, 0.22);
      const M = [[o[0] + ox * 0.2, y0, o[2] + oz * 0.2], [o[0] + ox * L * 0.54, Math.max(0.5, y0 - down * 0.5), o[2] + oz * L * 0.54], [o[0] + ox * L * 1.04, Math.max(0.35, y0 - down * (0.86 + droop * 0.6)), o[2] + oz * L * 1.04]], nor = (t, e) => V.n([ox * (0.45 + 0.4 * t) + s[0] * e * 0.6, 0.7 - 0.14 * t, oz * (0.45 + 0.4 * t) + s[2] * e * 0.6]);
      bough(P, M, s, wid * 1.12, sag, P.R() < 0.5 ? 'fir0' : 'fir1', nor, [V.k(g, 0.34), V.k(g, 0.84), V.k(g, 1.24)], 8);
      if (P.R() > snow * (Math.cos(a - slid) > 0.55 ? 0.14 : 0.94) * (Math.cos(a - wind) > 0.3 ? 0.34 : 1) || M[1][1] < 1.2) continue; const hi = thick * P.r(0.85, 1.45) * (0.5 + 0.5 * L / (W / 2)), white = 0.97, q = P.R(); P.id = P.last; // (the snow goes with its bough when a tree thins out before a fight)
      if (q < 0.26 && L > 6) { pile(P, M, s, wid * P.r(0.34, 0.46), P.r(0.12, 0.2), 0.5, hi * 0.85, white, sag, 6); pile(P, M, s, wid * P.r(0.36, 0.52), 0.58, P.r(0.86, 0.93), hi * 0.7, white, sag, 6); } else if (q < 0.5) pile(P, M, s, wid * P.r(0.4, 0.54), P.r(0.36, 0.48), P.r(0.86, 0.93), hi * 0.9, white, sag, 6); else pile(P, M, s, wid * P.r(0.4, 0.54), P.r(0.14, 0.24), P.r(0.8, 0.92), hi, white, sag, 6); P.id = 0;
    }
  }
  P.b = 0; if (broken) { // the splintered end
    const t = at(H * broken), a = P.r(0, TAU), r = H * 0.014; for (let i = 0; i < 4; i++) { const b = a + i * 1.6, e = [Math.cos(b) * r * 0.7, 0, Math.sin(b) * r * 0.7]; P.tube([V.add(t, V.add(e, [0, -0.5, 0])), V.add(t, V.add(V.k(e, 1.5), [0, P.r(1, 2.8), 0]))], [r * 0.55, 0.03], 3, 'bark0', [0.95, 0.8, 0.58]); }
  } else { const t = at(H * 0.93); for (let i = 0; i < 2; i++) { const a = i * 1.57 + 0.3, q = [Math.cos(a), 0, Math.sin(a)]; P.card([t[0], H * 0.82, t[2]], UP, q, H * 0.19, Math.max(1.3, W * 0.11), 'fir1', () => V.n([q[2] * 0.5, 0.8, -q[0] * 0.5]), [V.k(green, 0.6), V.k(green, 1.1), snow ? [1.7, 1.75, 1.8] : V.k(green, 1.35)], 6, { droop: 0, rows: 3 }); } }
}
// moss, grass and small leaves crowding round a foot of radius r
function skirt(P, r, n, ramp, h = 2.6) {
  const a0 = P.r(0, TAU); for (let i = 0; i < n; i++) { const a = a0 + (i + P.r(-0.3, 0.3)) / n * TAU, q = r * P.r(0.8, 1.25), o = [Math.cos(a), 0, Math.sin(a)], hh = h * P.r(0.7, 1.2); P.card([o[0] * q, -0.7, o[2] * q], V.n([o[0] * 0.35, 1, o[2] * 0.35]), [-o[2], 0, o[0]], hh, hh * 1.9, 'tuft', () => V.n([o[0] * 0.4, 1, o[2] * 0.4]), [tone(ramp, 0.1), tone(ramp, 0.6), tone(ramp, 1.05)], 3, { rows: 2, flip: P.R() < 0.5 }); }
}
// moss lying on a trunk or log: flat cards along the line pts (radius r), on its upper side
function mossOn(P, pts, r, n, ramp) { for (let i = 0; i < n; i++) { const q = P.r(0.05, 0.9) * (pts.length - 1), k = Math.min(pts.length - 2, Math.floor(q)), p = V.mix(pts[k], pts[k + 1], q - k), d = V.n(V.sub(pts[k + 1], pts[k])), l = r * P.r(1.6, 2.6), s = V.n(V.x(d, UP)); P.card(V.add(p, [-d[0] * l / 2, r * 1.02, -d[2] * l / 2]), V.n([d[0], d[1] * 0.6, d[2]]), s, l, l * 0.9, 'moss', () => UP, [tone(ramp, 0.3), tone(ramp, 0.55), tone(ramp, 0.8)], 1, { rows: 2, droop: 0 }); } }
// moss up one side of a standing trunk (radius r at its foot), thick at the foot, in tatters above
function mossUp(P, L, r, n, ramp) { const a0 = P.r(0, TAU); for (let i = 0; i < n; i++) { const a = a0 + P.r(-0.55, 0.55), y = -0.5 + i * 1.05 + P.r(-0.25, 0.25), k = Math.min(L.length - 1, Math.max(0, Math.round(y / L[L.length - 1][1] * (L.length - 1)))), o = [Math.cos(a), 0, Math.sin(a)], q = r * (1.02 + 0.55 * Math.exp(-Math.max(0, y) * 0.9 / r)) + 0.12, l = r * lerp(2.4, 1.2, i / Math.max(1, n - 1)) * P.r(0.85, 1.15); P.card([L[k][0] + o[0] * q, y, L[k][2] + o[2] * q], V.n([-o[0] * 0.3, 1, -o[2] * 0.3]), [-o[2], 0, o[0]], l, l * 1.05, 'moss', () => V.n([o[0], 0.55, o[2]]), [0.35, 0.6, 0.85].map(t => { const c = tone(ramp, t); return [c[0] * 1.3, c[1] * 0.86, c[2]]; }), 1, { rows: 2, droop: 0 }); } }
// a bare twig card at a limb's end
const spray = (P, at, d, len, box, c, k = 1) => { const s0 = V.n(V.x(d, UP)); for (let i = 0; i < 2; i++) { const s = i ? V.n(V.x(d, s0)) : s0; P.card(at, d, s, len, len * 0.95, box, () => V.n([d[0] * 0.4, 0.8, d[2] * 0.4]), [V.k(c, 0.6 * k), V.k(c, 0.72 * k), V.k(c, 0.8 * k)], 4, { rows: 2, droop: 0 }); } };

// a thin stem from the point p, going the way a and up by the angle el, l long, with m sprays of leaves along it, left and right, the last at its tip
function stem(P, p, a, el, l, m, ramp, boxes, o) {
  P.b = o.b; P.at = o.at || [0, 0]; const ca = Math.cos(a), sa = Math.sin(a), d0 = V.n([ca * Math.cos(el), Math.sin(el), sa * Math.cos(el)]), side = [-sa, 0, ca], sag = l * 0.12 * Math.cos(el), on = t => [p[0] + d0[0] * l * t, p[1] + d0[1] * l * t - sag * t * t, p[2] + d0[2] * l * t], tc = o.twig || [0.32, 0.26, 0.2];
  P.card(p, d0, V.n([side[0], P.r(-0.6, 0.6), side[2]]), l * 1.04, l * 0.44, 'twig0', () => V.n([ca * 0.4, 0.8, sa * 0.4]), [V.k(tc, 0.6), tc, V.k(tc, 1.15)], 4, { rows: 2, droop: 0.12 * Math.cos(el) });
  for (let k = 0; k < m; k++) {
    const t = lerp(0.12, 0.92, m > 1 ? k / (m - 1) : 1), e = k === m - 1 ? P.r(-0.2, 0.2) : (k % 2 ? 1 : -1) * P.r(0.35, 1.05), q = on(t), d = V.n(V.add(V.ad(V.k(d0, 0.75), side, e), [0, P.r(-0.05, 0.4), 0])), s = V.n(V.add(V.n(V.x(d, UP)), [0, P.r(-0.5, 0.5), 0])), len = o.len * P.r(0.82, 1.16), face = V.n(V.x(d, s)), fn = face[1] < 0 ? V.k(face, -1) : face, ox = 0.46 + 0.4 * t + 0.07 * q[1] + (o.k || 0) + P.r(-0.14, 0.14), dry = P.R() < 0.07 ? [1.6, 0.98, 0.55] : [1, 1, 1], j = P.r(0.88, 1.1), n = V.n(V.add(V.ad([ca * 0.3, 0.72, sa * 0.3], fn, 0.55), [P.r(-0.12, 0.12), 0, P.r(-0.12, 0.12)]));
    P.card(V.ad(q, d, -len * 0.3), d, s, len, len * P.r(1.1, 1.34), boxes[(P.R() * boxes.length) | 0], () => n, [ox - 0.42, ox, ox + 0.16].map(v => { const c = tone(ramp, v); return [c[0] * o.hue[0] * dry[0] * j, c[1] * o.hue[1] * dry[1] * j, c[2] * o.hue[2] * dry[2] * j]; }), 11, { droop: P.r(0.05, 0.3), rows: 2, flip: P.R() < 0.5 });
  }
}
// a dead limb standing out of the crown, bare to its twigs, from the share h of the trunk L to b
function deadLimb(P, L, h, b, r, c, box) { const l = limb(P, L, h, b, r, { c, box, sides: 3, r1: 0.06, k: 0.8, rise: 0.05 }); spray(P, l[1], V.n(V.sub(l[3], l[1])), V.len(V.sub(l[3], l[1])) * 1.15, 'twig0', [0.3, 0.3, 0.27]); }

// ---------------------------------------------------------------- the lands' colours (sRGB: they multiply the sheet's pale tones; deep in the crown, its body, its lit tips)
export const TONES = { // (deep in the crown, its body, its sunny side: a shade that is still green, a middle, a light that is no lemon. Olive and moss green a land, each with some blue left in it, close together: far less colour than a uniform has)
  oak: RAMP('#444f3d', '#626c46', '#8f925f'), linden: RAMP('#45513f', '#666f48', '#949862'), birch: RAMP('#475440', '#6b724b', '#8f9264'), poplar: RAMP('#404e3e', '#5d6c4e', '#8a9265'), pine: RAMP('#35503f', '#4b6850', '#748862'),
  jade: RAMP('#3a4b3d', '#58664f', '#7c8769'), silver: RAMP('#39544d', '#617768', '#83957d'), moon: RAMP('#374a42', '#556859', '#788a73'), violet: RAMP('#524e61', '#897f97', '#b8aebc'), gold: RAMP('#5d4a30', '#85673a', '#a08a54'),
  rust: RAMP('#5c463a', '#8a6449', '#ae8a66'), blood: RAMP('#5a4035', '#844f3f', '#a67460'), sere: RAMP('#5f5140', '#857257', '#a69270'),
  bush: RAMP('#3a4934', '#4d5f3f', '#6c7952'), jadebush: RAMP('#2a453c', '#3f5f4b', '#64795e'), // (calmer than the trees: soldiers stand among them)
  hedge: RAMP('#3f4936', '#586341', '#7e8359'),
  moss: RAMP('#36482f', '#586a3e', '#808a55'), jademoss: RAMP('#2d4c42', '#527458', '#84a076'), frost: RAMP('#50645c', '#8ea07c', '#dfe6d8'), drymoss: RAMP('#4a3e2d', '#786841', '#a5905c')
};
const BARK = { oak: [0.8, 0.735, 0.62], linden: [0.78, 0.75, 0.66], birch: [0.5, 0.485, 0.44], poplar: [0.84, 0.82, 0.72], pine: [1.3, 0.84, 0.55], fir: [1.0, 0.78, 0.58], elf: [0.72, 0.68, 0.57], old: [0.62, 0.62, 0.55], orc: [0.82, 0.62, 0.5], dead: [0.8, 0.72, 0.64], frost: [0.95, 0.9, 0.86] }; // (they multiply the painted bark)

// a ring of k puffs round the middle m at the distance d; r: radii; o.dy: up and down, o.a: the first one's direction
const ring = (P, k, m, d, r, o = {}) => { const a0 = o.a == null ? P.r(0, TAU) : o.a, out = []; for (let i = 0; i < k; i++) { const a = a0 + (i + P.r(-0.3, 0.3)) / k * TAU, q = d * P.r(0.84, 1.16), s = P.r(0.72, 1.2); out.push({ c: [m[0] + Math.cos(a) * q, m[1] + P.r(-1, 1) * (o.dy || 0), m[2] + Math.sin(a) * q], r: [r[0] * s, r[1] * s, r[2] == null ? r[0] * s : r[2] * s], k: o.k || 0 }); } return out; };

// ---------------------------------------------------------------- the trees. Each: (P, v: which shape, bare: burnt out, no leaves)
const OAK = { ramp: RAMP('#454f3c', '#646d46', '#92945f'), boxes: ['oak0', 'oak1', 'broad0'], len: 4.1, asp: 1.24, dens: 0.92, fly: 0.2, core: 0.68, lift: 0.36, crev: 0.5 };
const TREES = {
  // ---- humanity: warm greens
  oak(P, v, bare) { // 0 old and wide, dead at its top; 1 split by lightning long ago: one half green, the other torn and nearly bare; 2 in its prime, bent by the wind, all to one side
    const A = P.r(0, TAU), B = (i, n, d, y, s, o = {}) => Object.assign({ a: A + (i + P.r(-0.14, 0.14)) / n * TAU, d, y, s }, o), O = { bark: BARK.oak, limb: 1.06, box: 'bark0', rise: -0.05 }; let L, S;
    if (v === 1) {
      const c = Math.cos(A), z = Math.sin(A); L = trunk(P, [[0, 0, 0], [-c * 0.5, 3.6, -z * 0.5], [-c * 2.4, 8.4, -z * 2.4], [-c * 4.4, 16, -z * 4.4]], 1.9, 0.6, { c: BARK.oak, roots: 6, reach: 1.2 });
      P.b = 9; P.at = [0, 0]; const M = curve([[c * 0.5, 1.6, z * 0.5], [c * 2.2, 5.2, z * 2.2], [c * 4.6, 8.4, z * 4.6 + 0.6], [c * 7, 12.6, z * 7]], 4); P.tube(M, [1.5, 1.24, 0.9, 0.62, 0.3], 6, 'bark0', t => V.k(BARK.oak, 0.8 - 0.1 * t), { gnarl: 0.16 }); P.b = 0;
      for (let i = 0; i < 4; i++) { const u = P.r(-0.8, 0.8); P.tube([[c * 0.4 - z * u, 2.2, z * 0.4 + c * u], [c * P.r(-0.2, 0.9) - z * u * 1.5, P.r(5, 8), z * 0.6 + c * u * 1.5]], [0.62, 0.05], 3, 'bark0', [1.5, 1.16, 0.78]); } // (the torn heartwood)
      S = [{ a: A + Math.PI, d: 5.4, y: 20.4, s: 6, k: 0.06, h: 0.7 }, { a: A + 2.1, d: 8, y: 16, s: 5.4, h: 0.5 }, { a: A - 2.15, d: 8.6, y: 17.4, s: 5.2, h: 0.56 }, { a: A + 3.4, d: 10, y: 13, s: 5, k: -0.03, h: 0.44 }, { a: A + 1.4, d: 4, y: 23, s: 4.8, n: 3, k: 0.08, h: 0.96 }];
      const F = boughs(P, L, S, O, bare), G = boughs(P, M, [{ a: A + 0.9, d: 4.4, y: 14.2, s: 4.6, n: 3, h: 0.8 }, { a: A - 0.7, d: 5.4, y: 13.4, s: 3.8, dead: 1, h: 0.62 }, { a: A + 0.1, d: 3.6, y: 18.4, s: 3.8, dead: 1, h: 0.96 }], Object.assign({ id: 9, at: [0, 0] }, O), bare); if (bare) return;
      crown(P, [...F, ...G], OAK); skirt(P, 2.7, 5, TONES.moss); mossUp(P, L, 1.9, 4, TONES.moss); return;
    }
    if (v === 2) { const c = Math.cos(A), z = Math.sin(A); L = trunk(P, [[0, 0, 0], [c * 0.5, 3.6, z * 0.5], [c * 1.8, 7, z * 1.8], [c * 3.6, 11, z * 3.6], [c * 5.4, 15.6, z * 5.4]], 1.6, 0.46, { c: BARK.oak, roots: 6, reach: 1.15 }); S = [{ a: A, d: 6.6, y: 16.2, s: 5.8, k: 0.02, h: 0.62 }, { a: A + 1.25, d: 7.6, y: 14.6, s: 5.4, h: 0.46 }, { a: A - 1.2, d: 8, y: 16.8, s: 5.5, h: 0.52 }, { a: A + 2.7, d: 6.4, y: 18.4, s: 5.2, k: 0.03, h: 0.5 }, { a: A - 2.5, d: 8.4, y: 13.2, s: 4.8, n: 3, k: -0.04, h: 0.36 }, { a: A + 0.6, d: 1.6, y: 22.2, s: 5.4, n: 3, k: 0.08, h: 0.96 }]; } else {
      const lx = P.r(-1, 1), lz = P.r(-1, 1); L = trunk(P, [[0, 0, 0], [lx * 0.4, 3.2, lz * 0.3], [lx, 6.2, lz], [lx * 1.6, 10.4, lz * 1.6], [lx * 1.2, 16, lz * 1.8]], 2, 0.5, { c: BARK.oak, roots: 7, reach: 1.2 });
      S = [B(0, 5, 10.6, 14.4, 6, { h: 0.36 }), B(1, 5, 9.6, 19, 5.2, { k: 0.03, n: 3, h: 0.5 }), B(2, 5, 12, 12.6, 5, { k: -0.03, n: 3, h: 0.34 }), B(3, 5, 9, 18, 5.6, { k: 0.02, h: 0.46 }), B(4, 5, 12, 15.8, 4.7, { n: 3, h: 0.4 }), { a: A + 1, d: 3.2, y: 23, s: 5.8, k: 0.08, h: 0.8 }, B(1.55, 5, 12.4, 10.6, 3.2, { dead: 1, h: 0.36 }), { a: A + 3.4, d: 2.4, y: 27.6, s: 3.2, dead: 1, h: 0.99 }];
    }
    const F = boughs(P, L, S, O, bare); if (bare) return; crown(P, F, OAK); skirt(P, 2.7, 5, TONES.moss); mossUp(P, L, v ? 1.6 : 1.95, 4, TONES.moss);
  },
  linden(P, v, bare) { // tall, its boughs in storeys with air between them; 1 its top broken off by a storm, the stump of it bare
    const lx = P.r(-0.8, 0.8), top = v ? 19 : 22, L = trunk(P, [[0, 0, 0], [lx * 0.5, 6, 0.3], [lx, 13, 0], [lx * 0.6, top, 0.4]], 1.4, v ? 0.6 : 0.4, { c: BARK.linden, box: 'bark0' }), A = P.r(0, TAU), B = (i, n, d, y, s, o = {}) => Object.assign({ a: A + (i + P.r(-0.16, 0.16)) / n * TAU, d, y, s, n: 3 }, o);
    const S = [B(0, 4, 7.4, 13, 4.1, { k: -0.03 }), B(1, 4, 6.2, 15.6, 4), B(2, 4, 7.8, 12, 3.9, { k: -0.05 }), B(3, 4, 6.4, 14.4, 4.2), B(0.5, 3, 5, 20.6, 4, { k: 0.04 }), B(1.5, 3, 4.6, 22, 3.8, { k: 0.06 }), v ? B(2.4, 3, 5.4, 19, 3.2, { dead: 1 }) : B(2.5, 3, 4.8, 19, 3.6, { k: 0.02 }), v ? B(2, 3, 2.6, 23, 2.6, { dead: 1, h: 0.97 }) : { a: A, d: 0.8, y: 26.4, s: 3.6, n: 3, k: 0.1 }];
    const F = boughs(P, L, S, { bark: BARK.linden, limb: 0.62, box: 'bark0' }, bare); if (bare) return;
    crown(P, F, { ramp: RAMP('#46523f', '#687047', '#97995f'), boxes: ['broad0', 'broad1', 'broad2'], len: 3.9, asp: 1.24, fly: 0.2, core: 0.66, crev: 0.5 }); skirt(P, 2.2, 5, TONES.moss); mossUp(P, L, 1.4, 3, TONES.moss);
  },
  birch(P, v, bare) { // slender and white, thin limbs, the leaves hanging from them; 1 two stems out of one foot, leaning apart
    const lx = P.r(-1.6, 1.6), lz = P.r(-0.8, 0.8), W = { c: BARK.birch, box: 'birch', sides: 6, leafy: false, gnarl: 0.05 }, A = P.r(0, TAU), L = trunk(P, [[0, 0, 0], [lx * 0.3 - v * 0.6, 7, lz * 0.4], [lx * 0.8 - v * 1.8, 15, lz], [lx - v * 2.4, 25, lz * 0.7]], 0.92, 0.16, { ...W, roots: 4 }), O = { bark: BARK.birch, box: 'birch', limb: 0.34, sides: 3, twig: [0.4, 0.36, 0.32], rise: 0.12 };
    const crownOf = (T, k0, S) => { const F = boughs(P, T, S, O, bare); if (!bare) crown(P, F, { ramp: TONES.birch, boxes: ['broad1', 'broad2', 'elf2'], len: 2.9, asp: 1.24, fly: 0.3, core: 0.56, droop: 0.3, crev: 0.5 }); };
    const S = []; for (let i = 0, n = v ? 5 : 7; i < n; i++) { const u = i / (n - 1); S.push({ a: A + i * 2.4 + P.r(-0.3, 0.3), d: lerp(5.6, 2.2, u) * P.r(0.85, 1.15), y: lerp(11.4, 23.4, u) + P.r(-0.8, 0.8), s: lerp(3.1, 2.5, u), n: 2 + (i % 2), k: u * 0.1 - 0.04, h: lerp(0.38, 0.92, u) }); } S.push({ a: A, d: 0.6, y: 26, s: 2.5, n: 2, k: 0.1 }); crownOf(L, 0, S);
    if (v === 1) { const M = trunk(P, [[1.5, 0, 1], [3.2, 6, 1.8], [4.6, 13, 2.4], [5.4, 19.4, 2.2]], 0.7, 0.16, { ...W, roots: 3, sides: 5 }); crownOf(M, 8, [{ a: 0.4, d: 3.4, y: 15, s: 2.6, n: 2, h: 0.62 }, { a: 2.5, d: 3, y: 12.6, s: 2.4, n: 2, h: 0.5 }, { a: 4.6, d: 2.8, y: 17.4, s: 2.5, n: 2, h: 0.8 }, { a: 1, d: 0.6, y: 20.6, s: 2.3, n: 2, k: 0.08 }]); }
    if (!bare) skirt(P, 1.5, 4, TONES.moss, 2.2);
  },
  poplar(P, v, bare) { // a tall flame: its boughs climb close to the stem, each ends in a tongue of its own
    const lx = P.r(-0.5, 0.5), L = trunk(P, [[0, 0, 0], [0.2, 8, 0], [lx, 18, 0], [lx, 30, 0]], 1.05, 0.15, { c: BARK.poplar }), F = [];
    for (let i = 0; i < 9; i++) { const u = i / 8, y = lerp(8.6, 28.6, u) + P.r(-0.6, 0.6), a = i * 2.4 + v, q = lerp(2.7, 0.2, u * u), r = lerp(2.7, 1.5, Math.abs(u - 0.3)) * P.r(0.85, 1.15), c = Math.cos(a), z = Math.sin(a); F.push({ c: [lx * u + c * q, y, z * q], r: [r, r * 1.35, r], k: u * 0.1 - 0.05, dir: V.n([c * 0.5, 1, z * 0.5]), hue: HUES[(i * 2) % 5], lite: i % 2 === 1 }); }
    mark(F, L, false); if (bare) { for (const f of F.slice(1)) { grip(P, f); limb(P, L, clamp((f.c[1] - 3) / 30, 0.3, 0.95), V.add(f.c, [f.c[0], 2, f.c[2]]), 0.24, { c: BARK.dead, sides: 3 }); spray(P, V.add(f.c, [f.c[0], 1.5, f.c[2]]), V.n([f.c[0], 3, f.c[2]]), 3.6, 'twig0', BARK.dead); } grip(P); return; }
    crown(P, F, { ramp: TONES.poplar, boxes: ['broad1', 'broad2'], len: 3.4, asp: 1.1, fly: 0.3, lift: 0.36, droop: -0.12, core: 0.6, crev: 0.45, up: 1 }); skirt(P, 1.7, 5, TONES.moss, 2.2);
  },
  fir(P, v, bare) { // drooping tiers with the dark between them: 0 tall and slim, 1 shorter and broad, leaning, its lee side half bare
    if (bare) return deadFir(P, 27, v); const b = P.r(0, TAU), bark = V.k(BARK.fir, 0.62);
    if (v === 0) snowy(P, { H: 31, W: 18.5, T: 10, n: 8, foot: 3, pow: 0.86, fall: 0.62, droop: 0.34, snow: 0, full: 1.2, bark, green: [1.34, 0.98, 0.84], lean: [P.r(-0.8, 0.8), P.r(-0.5, 0.5)] });
    else { snowy(P, { H: 25.5, W: 19.5, T: 8, n: 8, foot: 4.2, pow: 0.8, fall: 0.5, droop: 0.42, miss: 0.1, snow: 0, full: 1.25, bald: b, bark, green: [1.56, 1.04, 0.8], lean: [Math.cos(b) * -2.2, Math.sin(b) * -2.2] }); for (let i = 0; i < 4; i++) { const y = P.r(2.6, 9), a = b + P.r(-1.2, 1.2), q = P.r(2, 4.2); P.tube([[0, y, 0], [Math.cos(a) * q, y - 0.7, Math.sin(a) * q]], [0.22, 0.04], 3, 'bark0', V.k(BARK.dead, 0.7)); } }
    skirt(P, 1.9, 4, TONES.moss, 2); },
  pine(P, v, bare) { // a tall crooked orange trunk with the stubs of dead limbs, clouds of needles held apart on bare arms, the lowest half way down
    const s = v ? -1 : 1, A = P.r(0, TAU), L = trunk(P, [[0, 0, 0], [s * 0.7, 8, 0.4], [-s * 0.5, 16, -0.6], [s * 1.8, 24.6, 0]], 1.15, 0.42, { c: BARK.pine, roots: 5, leafy: false });
    for (let i = 0; i < 4; i++) { const y = P.r(4, 10), a = A + i * 1.9, l = P.r(1.8, 3.8); P.tube([[0, y, 0], [Math.cos(a) * l, y + P.r(-0.4, 0.5), Math.sin(a) * l]], [0.26, 0.05], 3, 'bark0', V.k(BARK.dead, 0.8)); }
    const F = boughs(P, L, [{ a: A, d: 6.2, y: 19.4, s: 4.2, n: 2 }, { a: A + 1.3, d: 5, y: 23.8, s: 3.8, n: 2, k: 0.05 }, { a: A + 2.6, d: 7, y: 15.6, s: 4, n: 2, k: -0.03 }, { a: A + 3.9, d: 5.2, y: 21.6, s: 4.1, n: 2, k: 0.03 }, { a: A + 5.1, d: 6.4, y: 12.8, s: 3.6, n: 2, k: -0.05 }, { a: A + 0.7, d: 0.8, y: 27, s: 4, n: 2, k: 0.1 }], { bark: BARK.pine, limb: 0.6, rise: 0.06, pad: 0.8, twig: [0.42, 0.28, 0.2] }, bare); if (bare) return;
    crown(P, F, { ramp: TONES.pine, boxes: ['needle'], len: 3.3, asp: 0.9, fly: 0.2, lift: 0.5, droop: -0.05, core: 0.66, coreBox: 'coreN' }); skirt(P, 1.9, 5, TONES.moss, 2.2);
  },
  // ---- elves: silver stems, crowns in floating pads, jade; now and then one in violet or gold
  spire(P, v, bare) { // tall and slim, flat pads winding up a curving stem that shows between them
    const s = v === 1 ? -1 : 1, H = v === 2 ? 35 : 40, L = trunk(P, [[0, 0, 0], [s * 1.9, H * 0.2, 0.8], [-s * 1.1, H * 0.45, -0.9], [s * 1.2, H * 0.72, 0.6], [s * 0.4, H * 0.95, 0]], 1.2, 0.26, { c: BARK.elf, box: 'bark1', rings: 10, roots: 5, reach: 1.25, leafy: false, gnarl: 0.06 }), F = [], n = v === 2 ? 4 : 5;
    const on = y => L[Math.min(L.length - 1, Math.round(y / (H * 0.95) * (L.length - 1)))];
    for (let i = 0; i < n; i++) { const u = i / (n - 1), a = i * 2.5 + v * 1.3, y = lerp(H * 0.33, H * 0.95, u), r = lerp(5.9, 2.9, Math.pow(u, 0.8)), q = lerp(4.1, 0.1, u), p = on(y); const z0 = P.r(0.7, 1.16); F.push({ c: [p[0] + Math.cos(a) * q, y + P.r(-1.4, 1.4), p[2] + Math.sin(a) * q], r: [r * z0, lerp(1.7, 2.6, u * u) * P.r(0.8, 1.3), r * 0.92 * z0], k: lerp(0, 0.1, u) }); if (i < n - 1) { const b = a + 2.6 + P.r(-0.4, 0.4), z = y + H * 0.055, e = on(z), d = lerp(5.2, 2.6, u); F.push({ c: [e[0] + Math.cos(b) * d, z, e[2] + Math.sin(b) * d], r: [r * 0.6, 0.95, r * 0.58], k: 0.02 }); } }
    if (v === 0) { F.length = 0; for (let i = 0; i < 9; i++) { const u = i / 8, a = i * 2.4, y = lerp(H * 0.27, H * 0.95, u) + P.r(-0.7, 0.7), p = on(y), r = lerp(4.9, 2.2, Math.pow(u, 0.9)) * P.r(0.76, 1.18), q = lerp(3.8, 0.1, u); F.push({ c: [p[0] + Math.cos(a) * q, y, p[2] + Math.sin(a) * q], r: [r, r * P.r(0.56, 0.76), r * P.r(0.86, 1.1)], k: lerp(-0.04, 0.1, u) }); } } // (a ragged flame, its puffs run together; the other shape keeps its pads apart)
    mark(F, L); for (const f of F) if (f.c[1] < H * 0.9) { grip(P, f); limb(P, L, clamp((f.c[1] - 2.2) / H * 1.04, 0.2, 0.95), V.add(f.c, [0, bare ? 0.4 : -0.6, 0]), 0.36, { c: BARK.elf, box: 'bark1', k: 0.9, rise: -0.05 }); } grip(P);
    if (bare) { for (const f of F) spray(P, f.c, V.n([f.c[0], 2.2, f.c[2]]), 4, 'twig0', BARK.dead); return; }
    crown(P, F, { ramp: v ? TONES.silver : TONES.jade, boxes: ['elf0', 'elf1', 'elf2'], len: 3.5, asp: 1.36, fly: 0.2, lift: 0.34, flat: 0.4, droop: 0.34, core: 0.74 }); deadLimb(P, L, 0.3, [s * -6.4, H * 0.3, 2.4], 0.34, BARK.elf, 'bark1'); deadLimb(P, L, 0.5, [s * 5.6, H * 0.55, -3], 0.28, BARK.elf, 'bark1'); skirt(P, 1.9, 6, TONES.jademoss, 2.6);
  },
  moonoak(P, v, bare) { // wide umbrellas on a forked silver stem
    const s = v ? -1 : 1, L = trunk(P, [[0, 0, 0], [s * 0.9, 5, 0.5], [s * 0.2, 10.5, 0], [-s * 0.6, 16, -0.4]], 1.6, 0.6, { c: BARK.elf, box: 'bark1', roots: 6, reach: 1.3, leafy: false, gnarl: 0.1 });
    const F = [{ c: [-s * 1.8, 26.6, -0.6], r: [6.8, 3.4, 6.4], k: 0.1 }, { c: [s * 7.8, 22.6, 1.6], r: [6.1, 2.9, 5.7], k: 0.03 }, { c: [-s * 8.6, 19.6, 3], r: [4.7, 2.4, 4.5] }, { c: [s * 1.4, 20.4, -7.8], r: [5.7, 2.6, 5.2] }, { c: [s * 0.4, 17.4, 8.2], r: [4.6, 2.2, 4.3], k: -0.03 }]; if (v === 1) F.push({ c: [s * 9.4, 16.4, -3.6], r: [3.8, 1.5, 3.6], k: -0.04 });
    mark(F, L); for (const f of F) { grip(P, f); limb(P, L, clamp(f.c[1] / 30, 0.45, 0.98), V.add(f.c, [0, bare ? 0.6 : -0.9, 0]), 0.66, { c: BARK.elf, box: 'bark1', k: 0.85, seg: 4, rise: 0.02 }); } grip(P);
    if (bare) { for (const f of F) spray(P, f.c, V.n([f.c[0], 5, f.c[2]]), 5.4, 'twig0', BARK.dead); return; }
    crown(P, F, { ramp: v === 1 ? TONES.silver : TONES.moon, boxes: ['elf1', 'elf0', 'elf2'], len: 3.9, asp: 1.4, fly: 0.2, lift: 0.34, flat: 0.4, droop: 0.34, core: 0.74 }); deadLimb(P, L, 0.6, [s * -9.6, 14.6, -3.6], 0.42, BARK.elf, 'bark1'); skirt(P, 2.5, 6, TONES.jademoss, 2.6);
  },
  beech(P, v, bare) { // a wide crown on a silver stem, open below: long limbs, each with its own cloud of leaves, held apart in storeys
    const lx = P.r(-1, 1), L = trunk(P, [[0, 0, 0], [lx * 0.6, 6, 0.6], [lx, 13, -0.4], [lx * 0.6, 22, 0]], 1.5, 0.42, { c: BARK.elf, box: 'bark1', roots: 6, reach: 1.25, leafy: false, gnarl: 0.08 }), A = P.r(0, TAU), B = (i, n, d, y, s, o = {}) => Object.assign({ a: A + (i + P.r(-0.16, 0.16)) / n * TAU, d, y, s }, o);
    const F = boughs(P, L, [B(0, 5, 9.4, 16, 4.5, { k: -0.03 }), B(1, 5, 8.4, 18.6, 4.5), B(2, 5, 10, 14.6, 4.2, { k: -0.04, n: 3 }), B(3, 5, 8.6, 17.6, 4.6), B(4, 5, 9.4, 15.4, 4.2, { k: -0.02, n: 3 }), B(0.6, 3, 5, 23, 4.4, { k: 0.04, n: 3 }), B(1.7, 3, 4.6, 24.4, 4.2, { k: 0.06, n: 3 }), { a: A, d: 0.8, y: 28, s: 3.8, n: 3, k: 0.1 }], { bark: BARK.elf, box: 'bark1', limb: 0.72, pad: 0.86, twig: [0.33, 0.34, 0.31] }, bare); if (bare) return;
    crown(P, F, { ramp: TONES.jade, boxes: ['elf2', 'elf0', 'broad2'], len: 3.5, dens: 1.05, asp: 1.3, fly: 0.24, core: 0.64, lift: 0.46, crev: 0.7, droop: 0.26 }); skirt(P, 2.2, 5, TONES.jademoss, 2.5); mossUp(P, L, 1.5, 3, TONES.jademoss);
  },
  willow(P, v, bare) { // a fountain of strands
    const L = trunk(P, [[0, 0, 0], [0.9, 4.6, 0.3], [0.2, 9.4, -0.3], [0.8, 14, 0]], 1.5, 0.6, { c: BARK.old, box: 'bark1', roots: 6, gnarl: 0.14 }), F = [{ c: [0.7, 19.6, 0], r: [5.4, 3.2, 5.2], k: 0.08 }, ...ring(P, 4, [0.5, 17, 0], 5.2, [4.5, 2.7, 4.3], { dy: 0.8 })];
    mark(F, L); for (const f of F) { grip(P, f); limb(P, L, 0.86, V.add(f.c, [0, bare ? 1 : -0.6, 0]), 0.5, { c: BARK.old, box: 'bark1' }); } grip(P); const over = a => F.slice(1).reduce((b, f) => Math.cos(Math.atan2(f.c[2], f.c[0] - 0.5) - a) > Math.cos(Math.atan2(b.c[2], b.c[0] - 0.5) - a) ? f : b); // (over: the bough a strand hangs from)
    if (bare) { for (const f of F) spray(P, f.c, V.n([f.c[0], 3.4, f.c[2]]), 5, 'twig0', BARK.dead); return; }
    const R = v ? TONES.silver : TONES.jade; crown(P, F, { ramp: R, boxes: ['elf0', 'elf2'], len: 4.3, asp: 1.36, fly: 0.1, lift: 0.22, droop: 0.4 });
    for (const [n, d, y, l, k] of [[15, 9.4, 16.6, 10.4, 0], [12, 7.6, 18, 9.6, -0.12], [8, 5, 17, 8.4, -0.3]]) for (let i = 0; i < n; i++) { const a = (i + P.r(-0.3, 0.3)) / n * TAU, q = d * P.r(0.86, 1.1); grip(P, over(a)); hang(P, [0.5 + Math.cos(a) * q, y + P.r(-1, 1), Math.sin(a) * q], l * P.r(0.84, 1.14), 4.7, R, { k }); }
    grip(P); skirt(P, 2.4, 6, TONES.jademoss, 2.4);
  },
  blossom(P, v, bare, ramp = TONES.violet, box = 'bloss') { // low and crooked, in flower: clouds of blossom on dark arms
    const L = trunk(P, [[0, 0, 0], [-1, 3.8, 0.5], [0.8, 7.6, -0.4], [0.2, 12, 0]], 1.1, 0.42, { c: BARK.old, box: 'bark1', roots: 5, gnarl: 0.14 }), A = P.r(0, TAU), B = (i, n, d, y, s, o = {}) => Object.assign({ a: A + (i + P.r(-0.18, 0.18)) / n * TAU, d, y, s, n: 3 }, o);
    const F = boughs(P, L, [B(0, 5, 6.4, 13.6, 3.6), B(1, 5, 5.4, 16, 3.5, { k: 0.04 }), B(2, 5, 7, 11.8, 3.3, { k: -0.04 }), B(3, 5, 5.8, 15, 3.6, { k: 0.02 }), B(4, 5, 6.8, 12.6, 3.2, { k: -0.03 }), { a: A + 1, d: 1.2, y: 19, s: 3.6, n: 3, k: 0.08 }], { bark: BARK.old, box: 'bark1', limb: 0.56, twig: [0.3, 0.28, 0.27], rise: 0.05 }, bare); if (bare) return;
    if (box === 'bloss') for (const f of F) f.hue = [1, 1, 1]; crown(P, F, { ramp, boxes: box === 'bloss' ? ['bloss', 'elf2', 'bloss'] : ['elf2', 'broad1', 'elf0'], len: 3.7, asp: 1.16, fly: 0.22, lift: 0.46, core: 0.6, crev: 0.55 }); skirt(P, 1.9, 5, TONES.jademoss, 2.2);
  },
  goldleaf(P, v, bare) { TREES.blossom(P, v, bare, TONES.gold, 'elf'); },
  ancient(P, v, bare) { // the wood's oldest: a hall of a tree
    const L = trunk(P, [[0, 0, 0], [1.6, 7, 0.6], [-0.6, 14.6, -0.8], [0.9, 23, 0.2]], 3.2, 1.2, { c: BARK.old, box: 'bark1', sides: 9, rings: 9, roots: 8, reach: 1.25, gnarl: 0.18, leafy: false, shade: 8 });
    const F = [{ c: [0.8, 38.2, 0], r: [9.4, 4, 9], k: 0.1 }, ...ring(P, 6, [0.4, 31, 0], 11.6, [7.6, 3, 7.2], { dy: 1.9 }), ...ring(P, 4, [0.2, 23, 0], 13.2, [5, 2, 4.8], { dy: 1.7, k: -0.06 })];
    mark(F, L); for (const f of F) { grip(P, f); limb(P, L, clamp((f.c[1] - 5) / 33, 0.45, 0.98), V.add(f.c, [0, bare ? 0.8 : -1.2, 0]), 1.15, { c: BARK.old, box: 'bark1', k: 0.82, seg: 5, sides: 5 }); } grip(P); // (its crown, too, thins out bough by bough: no single leaf hangs in the air)
    if (bare) { for (const f of F) spray(P, f.c, V.n([f.c[0], 7, f.c[2]]), 8, 'twig0', BARK.dead); return; }
    crown(P, F, { ramp: TONES.moon, boxes: ['elf0', 'elf1', 'elf2'], len: 4.9, asp: 1.38, fly: 0.18, lift: 0.32, flat: 0.4, droop: 0.34, core: 0.82 });
    for (let i = 0; i < 16; i++) { const f = F[1 + i % 10], a = P.r(0, TAU); grip(P, f); hang(P, [f.c[0] + Math.cos(a) * f.r[0] * 0.8, f.c[1] - 0.8, f.c[2] + Math.sin(a) * f.r[2] * 0.8], P.r(6, 9), 4, TONES.silver, { k: -0.1, mid: f.c }); } grip(P);
    skirt(P, 5, 9, TONES.jademoss, 3.2); mossOn(P, L.slice(0, 5), 3.1, 5, TONES.jademoss);
  },
  // ---- orcs: twisted, thin, rust red or dead
  rustoak(P, v, bare) { // crooked, its dry crown torn open: flat boughs in storeys, some of them long bare
    const s = v ? -1 : 1, L = trunk(P, [[0, 0, 0], [s * 1.7, 4.4, 0.7], [-s * 0.4, 9, -0.6], [s * 1.6, 14, 0.4]], 1.6, 0.6, { c: BARK.orc, roots: 6, reach: 1.2, gnarl: 0.2, leafy: false }), A = P.r(0, TAU);
    const S = [{ a: A, d: 2.6, y: 20.8, s: 4.7, n: 3, k: 0.06, h: 0.97 }, { a: A + 2.9, d: 7, y: 17.2, s: 4.4, n: 3 }, { a: A - 0.5, d: 8.6, y: 15.4, s: 4.2, n: 3, k: -0.02 }, { a: A + 1.6, d: 7.4, y: 16.4, s: 4.1, n: 2 }, { a: A - 1.8, d: 7.6, y: 13.4, s: 3.5, n: 2, k: -0.04, dead: v === 1 }, { a: A + 0.7, d: 9.8, y: 19.4, s: 3, dead: 1 }, { a: A - 2.5, d: 9.6, y: 11.4, s: 2.8, dead: 1 }];
    const F = boughs(P, L, S, { bark: BARK.orc, limb: 0.7, sides: 3, pad: 0.8, twig: [0.34, 0.28, 0.22], dead: BARK.orc, rise: -0.03 }, bare); if (bare) return;
    crown(P, F, { ramp: v === 2 ? TONES.sere : TONES.rust, boxes: ['rust0', 'oak1', 'rust1'], len: 3.4, asp: 1.26, fly: 0.26, dens: 0.94, core: 0.62, lift: 0.5, crev: 0.7 }); skirt(P, 2.5, 3, TONES.drymoss, 2.4);
  },
  withered(P, v, bare) { // almost bare: a few red rags left on it
    const s = v ? -1 : 1, L = trunk(P, [[0, 0, 0], [-s * 1.5, 4.2, 0.6], [s * 0.7, 8.6, -0.7], [-s * 1.6, 15.6, 0.3]], 1.25, 0.36, { c: BARK.orc, roots: 6, reach: 1.25, gnarl: 0.22, leafy: false }), A = P.r(0, TAU), Y = TONES.sere;
    const S = [{ a: A, d: 7.6, y: 17.2, s: 3, n: 2 }, { a: A + 2.6, d: 7, y: 15.2, s: 2.8, n: 2, ramp: Y }, { a: A + 1.2, d: 4.2, y: 20.4, s: 2.8, n: 2 }, { a: A - 1.6, d: 6.8, y: 13.8, s: 2.7, n: 2, ramp: Y, dead: v === 1 }, { a: A + 3.7, d: 3.4, y: 21.6, s: 2.7, n: 2 }, { a: A - 0.7, d: 7, y: 10.8, s: 3, dead: 1 }];
    const F = boughs(P, L, S, { bark: BARK.orc, limb: 0.62, sides: 3, pad: 0.72, twig: [0.34, 0.28, 0.22], dead: BARK.orc, rise: -0.05 }, bare); if (bare) return;
    for (const f of F) f.lite = true; crown(P, F, { ramp: TONES.blood, boxes: ['rust0', 'rust1'], len: 3.2, asp: 1.2, fly: 0.4, dens: 0.92, core: 0.5, lift: 0.52, crev: 0.7 }); skirt(P, 2.1, 4, TONES.drymoss, 2);
  },
  claw(P, v) { // dead long since: limbs like fingers
    const s = v ? -1 : 1, L = trunk(P, [[0, 0, 0], [s * 1.2, 5, 0.6], [-s * 0.6, 11, -0.4], [s * 0.7, 17, 0]], 1.7, 0.62, { c: BARK.dead, roots: 7, reach: 1.35, gnarl: 0.24, leafy: false });
    const n = 7; for (let i = 0; i < n; i++) { const a = i / n * TAU + P.r(-0.3, 0.3), d = P.r(6, 9.6), y = P.r(17, 27) - (i % 2) * 4, b = [Math.cos(a) * d, y, Math.sin(a) * d], l = limb(P, L, lerp(0.42, 1, i / (n - 1)), b, 0.72, { c: BARK.dead, seg: 5, rise: -0.16, r1: 0.05, k: 0.94, sides: 5 }); for (const q of [2, 3]) { const e = V.add(l[q], [Math.cos(a + (q === 2 ? 0.9 : -0.9)) * 3.6, P.r(2.4, 4.6), Math.sin(a + (q === 2 ? 0.9 : -0.9)) * 3.6]); P.tube(curve([l[q], V.add(V.mix(l[q], e, 0.5), [0, -0.5, 0]), e], 3), [0.3, 0.22, 0.13, 0.03], 3, 'bark0', V.k(BARK.dead, 0.9)); } if (i % 2) spray(P, l[4], V.n(V.sub(l[5], l[3])), 3.8, 'twig0', BARK.dead); }
  },
  deadpine(P, v, bare) { if (bare) return deadFir(P, 25, v); // a ragged spike, half its boughs gone, the rest brown
    fir(P, 27, 14.5, { tiers: 7, c: [3.3, 0.94, 1.06], dark: [0.3, 0.2, 0.16], bark: BARK.orc, miss: 0.5, thin: 0.16, n: 8, fall: 0.5, droop: 0.24, core: 0, lean: [P.r(-2.4, 2.4), P.r(-1.4, 1.4)] }); for (let i = 0; i < 9; i++) { const y = P.r(7, 24), a = P.r(0, TAU), l = (28 - y) * P.r(0.2, 0.36); P.tube([[0, y, 0], [Math.cos(a) * l * 0.6, y - 0.4, Math.sin(a) * l * 0.6], [Math.cos(a) * l, y - 1.8, Math.sin(a) * l]], [0.24, 0.15, 0.03], 3, 'bark0', V.k(BARK.orc, 0.8)); } skirt(P, 1.8, 4, TONES.drymoss, 2);
  },
  // ---- dwarves: firs under snow
  snowfir(P, v, bare) { // 0 broad and low, its skirts on the ground; 1 an old one, half its boughs gone on one side; 2 its top broken off
    if (bare) return deadFir(P, 27, v); const l = [P.r(-0.9, 0.9), P.r(-0.6, 0.6)];
    if (v === 0) return snowy(P, { H: 29, W: 27, T: 6, n: 9, foot: 1.8, pow: 0.84, fall: 0.46, droop: 0.34, thick: 1.2, lean: l });
    if (v === 1) { const b = P.r(0, TAU); snowy(P, { H: 34, W: 22, T: 8, n: 7, foot: 5.4, fall: 0.6, droop: 0.28, miss: 0.1, bald: b, snow: 0.86, full: 1.1, lean: [Math.cos(b) * -1.8, Math.sin(b) * -1.8] }); for (let i = 0; i < 6; i++) { const y = P.r(4, 15), a = b + P.r(-1.1, 1.1), q = P.r(2.6, 5.4); P.tube([[0, y, 0], [Math.cos(a) * q * 0.6, y - 0.3, Math.sin(a) * q * 0.6], [Math.cos(a) * q, y - 1.3, Math.sin(a) * q]], [0.3, 0.18, 0.04], 3, 'bark0', V.k(BARK.dead, 0.7)); } return; }
    snowy(P, { H: 32, W: 21, T: 8, n: 8, foot: 3, fall: 0.56, droop: 0.28, broken: 0.72, thick: 1, lean: l });
  },
  spruce(P, v, bare) { // 0 tall, its boughs in skirts, one over the other; 1 bowed, all its boughs hanging, leaning
    if (bare) return deadFir(P, 32, v); const l = [P.r(-1.2, 1.2), P.r(-0.7, 0.7)];
    if (v === 0) snowy(P, { H: 41, W: 20, T: 9, n: 8, foot: 2.4, pow: 0.96, fall: 0.62, droop: 0.32, thick: 0.95, miss: 0.04, full: 1.2, lean: l }); else snowy(P, { H: 34, W: 22, T: 7, n: 8, foot: 2.6, pow: 0.9, fall: 0.8, droop: 0.42, thick: 1.15, miss: 0.06, full: 1.15, lean: [l[0] * 2.6, l[1] * 2.6] });
  },
  darkfir(P, v, bare) { if (bare) return deadFir(P, 27, v); snowy(P, { H: 31, W: 20, T: 8, n: 8, foot: 2.2, fall: 0.54, droop: 0.26, snow: 0.55, thick: 0.75, full: 1.1, lean: [P.r(-0.8, 0.8), P.r(-0.5, 0.5)] }); }, // (the wind has blown half of the snow off it)
  frostbirch(P, v, bare) { // bare, its twigs in rime
    const lx = P.r(-1.4, 1.4), L = trunk(P, [[0, 0, 0], [lx * 0.4, 6, 0.4], [lx, 13, -0.3], [lx * 1.2, 21, 0]], 0.9, 0.18, { c: BARK.birch, box: 'birch', roots: 4, sides: 6, leafy: false, gnarl: 0.05 }), n = 9; for (let i = 0; i < n; i++) { const u = i / (n - 1), a = i * 2.4 + P.r(-0.3, 0.3), d = lerp(6, 1.6, u) * P.r(0.85, 1.1), b = [lx * u + Math.cos(a) * d, lerp(10, 22.5, u) + P.r(0, 1.5), Math.sin(a) * d]; const l = limb(P, L, lerp(0.34, 0.97, u), b, 0.3, { c: BARK.birch, box: 'birch', k: 0.9, sides: 3, r1: 0.06, rise: -0.06 }); spray(P, l[2], V.n(V.add(V.sub(b, l[1]), [0, 1, 0])), lerp(6.4, 5, u), bare ? 'twig0' : 'twigS', bare ? BARK.dead : [0.9, 0.88, 0.85]); }
  }
};
// a burnt fir: the bare pole and its broken boughs
function deadFir(P, H, v) {
  const lx = (v ? -1 : 1) * 1.1; P.tube([[0, -3, 0], [0, 0, 0], [lx * 0.2, H * 0.4, 0], [lx * 0.6, H * 0.72, 0.2], [lx, H * 0.93, 0.2]], [1.3, 1.05, 0.74, 0.42, 0.1], 6, 'bark0', V.k(BARK.dead, 0.9), { foot: TORN });
  for (let i = 0; i < 22; i++) { const u = (i + P.r(0, 0.8)) / 22, y = lerp(H * 0.16, H * 0.9, u), a = i * 2.4 + P.r(-0.4, 0.4), l = lerp(7, 1.4, u) * P.r(0.45, 1.05), b = lx * u * 0.9, dx = Math.cos(a), dz = Math.sin(a); P.tube([[b, y, 0], [b + dx * l * 0.55, y - l * 0.06, dz * l * 0.55], [b + dx * l, y - l * 0.26, dz * l]], [0.3 - u * 0.14, 0.17, 0.03], 3, 'bark0', V.k(BARK.dead, 0.85)); if (i % 3 === 0) spray(P, [b + dx * l * 0.6, y - l * 0.1, dz * l * 0.6], V.n([dx, 0.1, dz]), 2.8, 'twig0', BARK.dead); }
}

// ---------------------------------------------------------------- what grows and lies under them
const UNDER = {
  bush(P, v, o = {}) { // stems fanning out of one root, high ones and low ones that trail along the ground, each with its sprays along it: ragged, one sees twigs and earth through it
    const ramp = o.ramp || TONES.bush, n = v ? 7 : 6, A = P.r(0, TAU), h0 = P.r(0, 6) | 0; P.core([0, 0.7, 0], [3, 1.9, 2.8], V.k(tone(ramp, 0.06), 0.9), V.k(tone(ramp, 0.42), 0.96)); // (a solid inside: no black holes between its leaves)
    for (let i = 0; i < n; i++) { const lo = i % 2; stem(P, [0, -0.3, 0], A + (i + P.r(-0.34, 0.34)) / n * TAU, lo ? P.r(0.3, 0.62) : P.r(0.85, 1.4), lo ? P.r(3.6, 5.4) : P.r(4.2, 6.2), 5, ramp, o.boxes || (v ? ['berry0', 'broad1', 'broad2', 'berry0', 'broad1'] : ['broad1', 'broad2', 'broad0']), { b: i + 1, hue: V.mix([1, 1, 1], HUES[(h0 + i) % 5], 0.5), len: 4.3, k: lo ? 0 : 0.06, twig: o.twig }); } grip(P);
  },
  brush(P, v, o = {}) { // a bush in winter: bare red-brown stems fanning out of one root, high and low ones, snow lying in their forks and round their foot
    const n = v ? 9 : 8, A = P.r(0, TAU), tc = o.twig || [0.36, 0.25, 0.18]; for (let i = 0; i < n; i++) {
      const lo = i % 2, a = A + (i + P.r(-0.34, 0.34)) / n * TAU, el = lo ? P.r(0.4, 0.8) : P.r(1, 1.42), l = (lo ? P.r(5, 7) : P.r(5.4, 7.8)) * (v ? 0.9 : 1), ca = Math.cos(a), sa = Math.sin(a), d = V.n([ca * Math.cos(el), Math.sin(el), sa * Math.cos(el)]), k = P.r(0.82, 1.14); P.b = i + 1; P.at = [0, 0];
      P.card([0, -0.3, 0], d, V.n([-sa, P.r(-0.6, 0.6), ca]), l, l * 0.62, i % 3 ? 'twig0' : 'twigS', () => V.n([ca * 0.4, 0.8, sa * 0.4]), [V.k(tc, 0.55 * k), V.k(tc, 0.95 * k), V.k(tc, 1.2 * k)], 4, { rows: 2, droop: 0.12 * Math.cos(el), flip: P.R() < 0.5 });
      if (lo) { const e = V.n([ca, P.r(0.1, 0.34), sa]), q = [ca * l * 0.16, 0.5 + P.r(0, 0.9), sa * l * 0.16]; { const w = l * P.r(0.5, 0.68); pile(P, [q, V.ad(q, e, w * 0.5), V.add(V.ad(q, e, w), [0, -0.16 * w, 0])], [-sa, P.r(-0.1, 0.1), ca], l * P.r(0.34, 0.5), 0.02, 0.98, P.r(0.5, 0.85), 0.9); } }
    } grip(P); for (let i = 0; i < 2; i++) { const a = A + i * 1.7, ca = Math.cos(a), sa = Math.sin(a); pile(P, [[-ca * 2.4, 0.1, -sa * 2.4], [0, 0.15, 0], [ca * 2.4, 0.2, sa * 2.4]], [-sa, 0, ca], 3.6, 0.02, 0.98, 0.7, 0.92); }
  },
  sapling(P, v, o = {}) { // a young tree: a thin stem, a few whips off it with their leaves
    const H = o.h || 10, lx = P.r(-0.9, 0.9), lz = P.r(-0.6, 0.6), ramp = o.ramp || TONES.linden, bx = o.boxes || ['broad1', 'broad2'], h0 = P.r(0, 6) | 0; P.tube([[0, -1, 0], [lx * 0.3, H * 0.4, 0], [lx, H * 0.86, lz]], [0.32, 0.2, 0.05], 4, o.bark || 'bark0', V.k(o.bc || BARK.linden, 0.8)); P.core([lx * 0.7, H * 0.62, lz * 0.6], [0.95, 1.5, 0.95], V.k(tone(ramp, 0.1), 0.86), V.k(tone(ramp, 0.42), 0.9), 'core', true);
    for (let i = 0; i < 7; i++) { const u = i / 6, y = lerp(H * 0.34, H * 0.84, u); stem(P, [lx * u, y, lz * u], i * 2.4 + P.r(-0.4, 0.4), lerp(0.42, 1.25, u * u), lerp(4.4, 2.6, u) * P.r(0.8, 1.15), 5, ramp, bx, { b: i + 1, at: [lx * u, lz * u], hue: HUES[(h0 + i) % 5], len: 3.1, k: 0.1 * u, twig: o.twig }); } grip(P);
  },
  hedge(P, v, o = {}) { // a length of old hedgerow, 12 px along x: five masses of leaves of five heights round one long dark core, grown into each other and into those of the next length, dark at the foot, whips and bare twigs standing out over it, long grass along it. Each length bends its bushes its own way (bent)
    const ramp = o.ramp || TONES.hedge, h0 = P.r(0, 6) | 0, bare = [[0.2, 0.17, 0.13], [0.3, 0.26, 0.2], [0.36, 0.32, 0.26]]; P.b = 0; P.core([0, 0.5, 0], [7.4, 3.5, 2.1], V.k(tone(ramp, -0.06), 0.7), V.k(tone(ramp, 0.42), 0.95), 'core', true);
    crown(P, [[-5.6, 0.3, 2.9, 3.4, 0.5], [-3, -0.4, 2.7, 4.6, 0.8], [-0.2, 0.3, 3, 3.1, 0.4], [2.7, -0.2, 2.6, 5.3, 1], [5.4, 0.3, 2.9, 3.8, 0.6]].map(([x, z, r, ry, y], i) => ({ c: [x, y, z], r: [r * 1.08, ry, r * 0.8], b: i + 17, at: [x, 0], hue: V.mix([1, 1, 1], HUES[(h0 + i * 2) % 5], 0.7), lite: true })), { ramp, boxes: ['broad0', 'oak1', 'broad1', 'broad2'], len: 3.6, asp: 1.3, dens: 0.86, core: 0, fly: 0.3, lift: 0.56, crev: 0.3, bright: -0.06 }); P.at = [0, 0];
    for (const [x, h, w] of [[-1.4, 7.6, 5.4]]) P.card([x, 0, 0], V.n([P.r(-0.3, 0.3), 1, 0.1]), [1, 0, 0], h, w, 'twig0', () => V.n([0, 0.8, 0.6]), bare, 4, { rows: 2, droop: 0 });
    for (const [x, z] of [[-2.8, 2.7], [2.8, -2.7]]) { const g = o.grass || TONES.moss, e = z > 0 ? 1 : -1; P.card([x, -0.5, z * 0.86], V.n([0, 1, e * 0.5]), [e, 0, 0], P.r(1.6, 2.4), P.r(6, 7.4), 'tuft', () => V.n([0, 1, e * 0.4]), [tone(g, 0.05), tone(g, 0.46), tone(g, 0.8)], 3, { rows: 2, flip: P.R() < 0.5 }); }
  },
  fern(P, v, o = {}) { const R = o.ramp || TONES.bush, n = 9, a0 = P.r(0, TAU); for (let i = 0; i < n; i++) { const a = a0 + (i + P.r(-0.2, 0.2)) / n * TAU, l = P.r(4.2, 5.8) * (i % 3 === 2 ? 0.75 : 1), up = i % 3 === 2 ? 1.5 : P.r(0.62, 0.95), d = V.n([Math.cos(a), up, Math.sin(a)]); P.card([0, -0.3, 0], d, [-Math.sin(a), 0, Math.cos(a)], l, l * 0.46, 'fern0', () => V.n([Math.cos(a) * 0.45, 0.85, Math.sin(a) * 0.45]), [tone(R, 0), tone(R, 0.5), tone(R, 0.9)], 8, { droop: 0.52, rows: 3 }); } },
  sprig(P, v, o = {}) { fir(P, o.h || 9, o.wide || 6.4, Object.assign({ tiers: 4, n: 7, foot: 0.8, c: [1.5, 0.97, 0.82], dark: [0.14, 0.23, 0.17], bark: BARK.fir, far: true }, o)); }, // a young fir
  log(P, v, o = {}) { // a fallen trunk, one end buried, moss and mushrooms on it
    const l = 13 + v * 3, r = 1.05, c = o.c || BARK.oak, pts = curve([[-l / 2, 0.7, 0], [-l / 6, 0.95, 0.4], [l / 6, 0.8, -0.3], [l / 2, 0.1, 0.2]], 5); P.tube(pts.slice().reverse(), [r * 0.72, r * 0.86, r * 0.95, r, r * 1.05, r * 1.12], 7, o.box || 'bark0', V.k(c, 0.72), { cap: V.k([0.9, 0.86, 0.8], 0.75), gnarl: 0.1 });
    for (const [x, a] of [[-l * 0.12, 0.9], [l * 0.2, -1]]) P.tube([[x, 1.2, 0], [x + 1.2, 2.4, a * 1.5], [x + 2, 2.9, a * 3]], [0.36, 0.22, 0.05], 4, o.box || 'bark0', V.k(c, 0.62)); if (o.snow) { const [u0, u1, v0, v1] = BOX.snow, b = P.n, m = pts.length - 1; pts.forEach((p, i) => { for (const e of [-1, 0, 1]) P.v([p[0] * (e ? 0.97 : 1.02), p[1] + (e ? r * 0.62 : r * (1.34 + 0.24 * Math.sin(i * 2.1))) * (i === 0 || i === m ? 0.8 : 1), p[2] + e * r * (0.94 + 0.1 * Math.sin(i * 3))], V.n([0, 0.9, e * 0.7]), lerp(u0, u1, i / m), lerp(v0, v1, 0.5 + e * 0.45), V.k([0.86, 0.88, 0.9], e ? 0.86 : 1), 1); }); for (let i = 0; i < m; i++) for (const j of [0, 1]) { const a = b + i * 3 + j; P.quad(a, a + 1, a + 4, a + 3); } }
    if (o.ramp !== null) { if (!o.snow) mossOn(P, pts, r, 6, o.ramp || TONES.moss); for (let i = 0; i < 4; i++) { const x = P.r(-0.42, 0.42) * l, e = P.R() < 0.5 ? -1 : 1; P.card([x, -0.5, e * 1.3], V.n([0, 1, e * 0.4]), [1, 0, 0], 2.2, 4.2, 'tuft', () => V.n([0, 1, e * 0.4]), [tone(o.ramp || TONES.moss, 0.1), tone(o.ramp || TONES.moss, 0.4), tone(o.ramp || TONES.moss, 0.75)], 2, { rows: 2 }); } }
  },
  drift(P, v) { // snow blown up against a trunk: a low uneven bank with a long tail down the wind (tinted like the ground it lies on, woods.js)
    const rx = 8.4, rz = 3.9, hh = 1.4, h = (x, z) => { const u = x / rx, r = Math.hypot(u, z / rz * (1 + 0.55 * Math.max(0, u)) + 0.2 * Math.sin(x * 0.7 + 0.6)); return r >= 1 ? -0.35 : hh * Math.pow(1 - r * r, 1.35) * (1 - 0.45 * u) * (1 + 0.32 * Math.sin(x * 1.1 + z * 0.8 + 1)) - 0.35 * r; }, [u0, u1, v0, v1] = BOX.snow;
    const pt = (x, z) => { const e = 0.2, n = V.n([(h(x - e, z) - h(x + e, z)) / (2 * e), 1, (h(x, z - e) - h(x, z + e)) / (2 * e)]); return P.v([x, h(x, z), z], n, lerp(u0, u1, 0.5 + x / rx * 0.48), lerp(v0, v1, 0.5 + z / rz * 0.48), V.k([0.985, 1, 1.02], lerp(0.76, 1, clamp(h(x, z) / (hh * 0.7), 0, 1))), 1); };
    const m = 13, c = pt(rx * 0.12, 0), R = [0.36, 0.7, 1.02].map((q, i) => { const f = P.n; for (let j = 0; j <= m; j++) { const a = j / m * TAU, w = 1 + 0.12 * Math.sin(a * 3 + i) + 0.07 * Math.sin(a * 5 + 2); pt(Math.cos(a) * rx * q * w, Math.sin(a) * rz * q * w); } return f; });
    for (let j = 0; j < m; j++) { P.tri(c, R[0] + j + 1, R[0] + j); P.quad(R[0] + j, R[0] + j + 1, R[1] + j + 1, R[1] + j); P.quad(R[1] + j, R[1] + j + 1, R[2] + j + 1, R[2] + j); }
  },
  branch(P, v, o = {}) { // a limb the wind has brought down, its dead twigs still on it
    const c = V.k(o.c || BARK.oak, 0.62), box = o.box || 'bark0', main = curve([[-5.6, 0.35, 0.3], [-1.6, 0.7, -0.4], [2.4, 0.5, 0.5], [6, 1.2, -0.3]], 4), side = [[1, 1.1, -3.4, -4.6, 0.5], [2, 3.6, 3.6, 3.9, 0.9]]; P.tube(main, [0.5, 0.44, 0.34, 0.22, 0.07], 5, box, c, { foot: TORN });
    for (const [i, x, z, z2, y] of side) P.tube([main[i], [x - 0.6, y + 0.3, z * 0.55], [x + 1.4, y, z2]], [0.28, 0.18, 0.04], 3, box, c);
    for (const [p, d, l] of [[main[3], [1, 0.12, -0.2], 5.4], [[1.2, 0.6, -2.4], [0.6, 0.1, -1], 4.6], [[3, 0.9, 2.2], [0.8, 0.14, 0.8], 4.6], [main[2], [0.6, 0.5, 0.7], 4]]) { const q = V.n(d), s = V.n(V.x(q, UP)); P.card(p, q, s, l, l * 0.95, 'twig0', () => V.n([0.1, 1, 0.1]), [[0.3, 0.31, 0.28], [0.38, 0.4, 0.36], [0.46, 0.48, 0.43]], 2, { rows: 2, droop: 0.05 }); }
  },
  stump(P, v, o = {}) { // a felled tree: torn on one side, roots in the ground
    const r = 1.5, c = o.c || BARK.oak; trunk(P, [[0, 0, 0], [0, 1, 0], [0.1, 2.1, 0]], r, r * 0.86, { c, box: o.box || 'bark0', rings: 2, roots: 6, leafy: false, shade: 2.4 }); const n = 7, [a0, a1, b0, b1] = BOX.rings, k = P.v([0.1, 2.1, 0], UP, (a0 + a1) / 2, (b0 + b1) / 2, [0.78, 0.74, 0.68]), f = P.n; for (let j = 0; j <= n; j++) { const a = j / n * TAU, h = j % n % 3 === 0 ? 0.8 : 0.05; P.v([0.1 + Math.cos(a) * r * 0.95, 2.05 + h, Math.sin(a) * r * 0.95], UP, (a0 + a1) / 2 + Math.cos(a) * (a1 - a0) * 0.47, (b0 + b1) / 2 + Math.sin(a) * (b1 - b0) * 0.47, [0.74, 0.7, 0.62]); } for (let j = 0; j < n; j++) P.tri(k, f + j + 1, f + j);
    for (let i = 0; i < 3; i++) { const a = P.r(0, TAU); P.tube([[Math.cos(a) * r * 0.7, 1.8, Math.sin(a) * r * 0.7], [Math.cos(a) * r * 0.8, 3.1 + i * 0.4, Math.sin(a) * r * 0.8]], [0.32, 0.03], 3, 'bark0', [0.8, 0.7, 0.54]); }
  }
};
// the trees past the lane's edge, of which hundreds stand there (o: as the kind they stand for). One shape does for many: each copy has its boughs laid its own
// way (bent) and is drawn out tall or pressed low by its own height (woods.js farTree)
const FAR = {
  field(P, v, o = {}) { // near the lane: a tree of the open field, forked low, its crown a heap of masses down to where the cattle reach. About 430 triangles
    const c = V.k(o.bc || BARK.oak, 0.74), bx = o.bark || 'bark0', lx = P.r(-0.6, 0.6), L = [[0, 0, 0], [lx * 0.5, 3.6, 0.2], [lx, 7.4, -0.2], [lx * 1.5, 15, 0.2]], A = P.r(0, TAU), F = []; P.tube([[0, -3, 0], ...L], [2.7, 1.95, 1.3, 1.1, 0.4], 5, bx, t => V.k(c, t < 0.3 ? 0.62 : 1), { gnarl: 0.14 });
    const put = (i, n, d, y, r, k) => { const a = A + (i + P.r(-0.16, 0.16)) / n * TAU, ca = Math.cos(a), sa = Math.sin(a); F.push({ c: [lx + ca * d, y, sa * d], r: [r * 1.08, r * (o.pad || 0.6), r * P.r(0.96, 1.16)], k, dir: V.n([ca, 0.12, sa]), lite: true, hue: HUES[(i * 2 + n) % HUES.length] }); };
    for (let i = 0; i < 5; i++) put(i, 5, P.r(7.8, 9.6), [12.2, 15.4, 11, 14.2, 12.8][i], [5.6, 4.6, 5.8, 4.4, 5.2][i], -0.04); for (let i = 0; i < 3; i++) put(i + 0.4, 3, P.r(4.2, 5.4), [18.2, 16.8, 19][i], [5.7, 6, 5.3][i], 0.03); F.push({ c: [lx, 22.8, 0], r: [5.2, 4.2, 5], k: 0.1, lite: true });
    F.forEach((f, i) => { f.b = i + 1; f.at = [lx, 0]; }); for (const i of [0, 2, 3, 6]) { const f = F[i]; grip(P, f); limb(P, L, i < 5 ? 0.42 : 0.7, V.add(f.c, [0, -1, 0]), 0.62, { c, box: bx, seg: 2, sides: 3, r1: 0.2, k: 0.8, rise: -0.04 }); } grip(P);
    crown(P, F, Object.assign({ ramp: TONES.oak, boxes: ['oak0', 'broad0', 'oak1'], len: 5.2, asp: 1.26, dens: 0.8, core: 0.66, fly: 0.24, crev: 0.5 }, o));
  },
  round(P, v, o = {}) { // far off: a fifth of that tree, three masses and a stem
    const c = o.bc || BARK.oak, A = P.r(0, TAU), F = []; P.tube([[0, -3, 0], [0.3, 6, 0], [0, 13, 0]], [1.9, 1.15, 0.5], 3, o.bark || 'bark0', V.k(c, 0.5));
    for (let i = 0; i < 2; i++) { const a = A + i * 2.7 + P.r(-0.3, 0.3), ca = Math.cos(a), sa = Math.sin(a), r = [7.8, 7.2][i]; F.push({ c: [ca * 6.6, [11.6, 14][i], sa * 6.6], r: [r, r * (o.pad || 0.8), r], k: -0.02, dir: V.n([ca, 0.12, sa]), lite: true, hue: HUES[i * 2] }); } F.push({ c: [0, 19.8, 0], r: [6.8, 5.8, 6.6], k: 0.08, lite: true });
    F.forEach((f, i) => { f.b = [1, 18, 19][i]; f.at = [0, 0]; }); crown(P, F, Object.assign({ ramp: TONES.oak, boxes: ['broad0', 'oak0'], len: 7, asp: 1.22, dens: 0.78, core: 0.62, fly: 0.2, crev: 0.4 }, o));
  },
  pads(P, v, o = {}) { // a slim tree with its leaves in pads, one over the other
    const H = o.h || 34, w = o.w || 11, F = [{ c: [0, H * 0.86, 0], r: [w * 0.56, H * 0.12, w * 0.56], k: 0.08 }, { c: [w * 0.34, H * 0.62, 0.6], r: [w * 0.66, H * 0.1, w * 0.64] }, { c: [-w * 0.4, H * 0.37, -0.4], r: [w * 0.74, H * 0.095, w * 0.7] }]; mark(F, [[0, 0, 0]], true);
    P.tube([[0, -3, 0], [0.4, H * 0.3, 0], [0, H * 0.6, 0]], [H * 0.05, H * 0.036, H * 0.02], 4, o.bark || 'bark0', V.k(o.bc || BARK.oak, 0.7)); crown(P, F, Object.assign({ ramp: TONES.oak, boxes: ['broad0'], len: w * 0.62, asp: 1.36, dens: 0.9, core: 0.7, fly: 0.16 }, o));
  },
  scrub(P, v, o = {}) { // the low thicket a far wood ends in, about 16 wide: hazel, thorn and bramble grown into each other, whips standing out over it. About 130 triangles
    const F = [[0, 0.4, 5, 5.2, 0.2], [5.6, 1.4, 4, 3.7, 0], [-5.2, -0.8, 4.3, 4.3, 0.1], [1.2 - v * 3, 4.6 - v * 9.4, 3.8, 3, -0.1]].map(([x, z, r, h, y], i) => ({ c: [x + P.r(-0.5, 0.5), y, z + P.r(-0.5, 0.5)], r: [r, h * P.r(0.9, 1.15), r * 0.92], k: i ? -0.03 : 0.04, b: i + 17, at: [x, z], lite: true, hue: HUES[(i * 2 + v) % 5] }));
    for (let i = 0; i < 3; i++) { const a = i * 2.2 + v, f = F[i]; grip(P, f); P.card([f.c[0], 0, f.c[2]], V.n([Math.cos(a) * 0.4, 1, Math.sin(a) * 0.4]), V.n([-Math.sin(a), 0, Math.cos(a)]), P.r(6.4, 8.6), 5, 'twig0', () => V.n([Math.cos(a) * 0.5, 0.8, Math.sin(a) * 0.5]), [[0.2, 0.17, 0.13], [0.3, 0.26, 0.2], [0.36, 0.32, 0.26]], 4, { rows: 2, droop: 0.06 }); } grip(P);
    crown(P, F, Object.assign({ ramp: TONES.hedge, boxes: ['broad0', 'oak1', 'broad1'], len: 4.8, asp: 1.26, dens: 0.86, core: 0.72, fly: 0.3, lift: 0.5, crev: 0.34, foot: -0.02 }, o));
  },
  spike(P, v, o = {}) { fir(P, o.h || 28, o.w || 18, Object.assign({ tiers: v ? 3 : 4, n: v ? 6 : 8, rows: v ? 2 : 3, fall: 0.42, droop: 0.24, c: [1.34, 0.92, 0.86], dark: [0.12, 0.2, 0.15], bark: BARK.fir, far: true }, o)); }, // (1: farther off, half of it)
  // by a door or in a tub: a small tree, but a grown one, about 14 high; v: 0 a lime, heart shaped, 1 an old apple tree, low and wide, forked at a man's height, with fruit on it, 2 a pear, slim, its boughs climbing. About 240 triangles
  yard(P, v, o = {}) {
    const c = o.bc || [0.86, 0.78, 0.66], bx = o.bark || 'bark0', A = P.r(0, TAU), lx = P.r(-0.5, 0.5), H = [7.6, 4.4, 9][v], L = [[0, 0, 0], [lx * 0.5, H * 0.35, 0.1], [lx, H * 0.7, -0.1], [lx * 1.2, H, 0.1]], F = []; P.tube([[0, -2, 0], ...L], [0.95, 0.72, 0.52, 0.42, 0.24], 5, bx, t => V.k(c, 0.62 + 0.38 * t), { gnarl: 0.16 });
    const put = (a, d, y, r, h, k) => { const ca = Math.cos(A + a), sa = Math.sin(A + a); F.push({ c: [lx + ca * d, y, sa * d], r: [r * 1.06, r * h, r * P.r(0.94, 1.1)], k, dir: V.n([ca, 0.2, sa]), lite: true, hue: V.mix([1, 1, 1], HUES[F.length % 5], 0.6) }); };
    if (v === 0) { for (let i = 0; i < 4; i++) put(i * 1.57 + P.r(-0.2, 0.2), 2.3, [6.7, 7.7, 6.2, 7.3][i], [3, 2.7, 2.9, 2.8][i], 0.8, -0.03); put(0.6, 0.9, 10.4, 3, 0.86, 0.04); put(3.4, 0.5, 12.8, 2, 1.05, 0.1); }
    else if (v === 1) { for (let i = 0; i < 5; i++) put(i * 1.26 + P.r(-0.24, 0.24), P.r(3.2, 4), [6.4, 7.8, 5.9, 7.3, 6.8][i], [2.8, 2.6, 2.7, 2.9, 2.4][i], 0.68, -0.02); put(1, 0.6, 9.4, 2.9, 0.7, 0.08); }
    else for (let i = 0; i < 6; i++) put(i * 2.4, [1.5, 1.6, 1.3, 1.2, 0.7, 0.1][i], [5.6, 7.4, 9.2, 10.8, 12.6, 14.6][i], [2.2, 2.3, 2.1, 1.9, 1.7, 1.2][i], 1, -0.04 + i * 0.03);
    F.forEach((f, i) => { f.b = i + 17; f.at = [lx, 0]; if (i < 5) { grip(P, f); P.tube([V.mix(L[1], L[3], v === 1 ? 0.2 + i * 0.05 : clamp((f.c[1] - 3.4) / H, 0, 0.9)), V.add(f.c, [0, -0.7, 0])], [0.34, 0.12], 3, bx, V.k(c, 0.8)); } }); grip(P);
    crown(P, F, Object.assign({ ramp: [TONES.linden, TONES.oak, TONES.poplar][v], boxes: v === 2 ? ['broad1', 'broad2'] : ['broad0', 'broad1', 'oak1'], len: 2.7, asp: 1.2, dens: 0.94, core: 0.7, fly: 0.24, lift: 0.4, crev: 0.4, up: v === 2 ? 1 : 0 }, o));
    if (o.fruit !== 0 && v) for (let i = 0; i < 9; i++) { const f = F[i % F.length], a = P.r(0, TAU), y = P.r(-0.2, 0.5), q = Math.sqrt(1 - y * y); P.b = f.b; P.at = f.at; P.core([f.c[0] + Math.cos(a) * q * f.r[0] * 1.04, f.c[1] + y * f.r[1], f.c[2] + Math.sin(a) * q * f.r[2] * 1.04], [0.34, 0.34, 0.34], v === 1 ? [0.3, 0.03, 0.02] : [0.3, 0.24, 0.05], v === 1 ? [0.5, 0.07, 0.03] : [0.5, 0.42, 0.1], 'snow', true); } grip(P);
  },
  dead(P) { const H = 23, L = [[0, 0, 0], [0.9, 6, 0.4], [0.5, 10, 0.2], [-0.4, 14, 0]]; P.tube([[0, -3, 0], ...L], [2.1, 1.6, 1.05, 0.8, 0.4], 4, 'bark0', V.k(BARK.dead, 0.8)); for (let i = 0; i < 5; i++) { const a = i / 5 * TAU + 0.4, b = [Math.cos(a) * 7, P.r(14, H), Math.sin(a) * 7]; limb(P, L, lerp(0.5, 1, i / 4), b, 0.5, { c: BARK.dead, seg: 2, sides: 3, r1: 0.05 }); spray(P, V.k(b, 0.7), V.n([b[0], 5, b[2]]), 6, 'twig0', BARK.dead); } }
};
// a clump of grass or flowers on the floor sheet: one tuft and two smaller ones beside it, each some cards leaning out all round, lit
// like the ground they stand on; and a flat pad lying on it (both show the box of a copy's aux number, floorMaterial)
export function tuftGeometry() {
  const P = new Plant(5);
  for (const [x, z, s, n, a0] of [[0, 0, 1, 4, 0.4], [0.5, 0.2, 0.74, 2, 1.3], [-0.34, 0.44, 0.6, 2, 2.3]]) for (let i = 0; i < n; i++) {
    const a = a0 + (i + P.r(-0.16, 0.16)) / n * TAU, o = [Math.cos(a), 0, Math.sin(a)], k = i % 2 ? 0.34 : 0.82, l = s * P.r(0.88, 1.1);
    P.card([x - o[0] * 0.08 * s, -0.05, z - o[2] * 0.08 * s], V.n([o[0] * k, 1, o[2] * k]), [-o[2], 0, o[0]], l, s, FBOX, () => V.n([o[0] * 0.25, 1, o[2] * 0.25]), [[0.56, 0.56, 0.56], [1, 1, 1], [1.12, 1.12, 1.12]], 5, { rows: 2, flip: P.R() < 0.5 });
  }
  return P.geometry();
}
export function padGeometry() { const P = new Plant(6), n = 6, [u0, u1, v0, v1] = FBOX, k = P.v([0, 0.05, 0], UP, (u0 + u1) / 2, (v0 + v1) / 2, [1, 1, 1]); for (let i = 0; i <= n; i++) { const a = i / n * TAU, q = 1.1547 / 2; P.v([Math.cos(a) * q, -0.01, Math.sin(a) * q], UP, (u0 + u1) / 2 + Math.cos(a) * (u1 - u0) * q, (v0 + v1) / 2 + Math.sin(a) * (v1 - v0) * q, [1, 1, 1]); } for (let i = 0; i < n; i++) P.tri(k, k + i + 2, k + i + 1); return P.geometry(); }

// ---------------------------------------------------------------- the shelf: a name -> its model, built the first time it is asked for
// (the names are those of the packs' trees, 'hum:tree-oak-1', so world.js and the mountains take them the same way: biomes.js)
const shelf = new Map(), put = (land, name, shapes, make, bare) => { for (let v = 0; v < shapes; v++) shelf.set(`${land}:${name}-${v}`, { key: `${land}:${name}-${v}`, make, v, bare, plant: true, geo: null }); };
const HUM = ['oak', 'linden', 'birch', 'poplar', 'fir', 'pine'], ELF = ['spire', 'moonoak', 'beech', 'willow', 'blossom', 'goldleaf', 'ancient'], ORC = ['rustoak', 'withered', 'claw', 'deadpine'], DWF = ['snowfir', 'spruce', 'darkfir', 'frostbirch'];
export const SHAPES = { oak: 3, linden: 2, birch: 2, poplar: 1, fir: 2, pine: 1, spire: 2, moonoak: 2, beech: 1, willow: 1, blossom: 1, goldleaf: 1, ancient: 1, rustoak: 3, withered: 2, claw: 1, deadpine: 1, snowfir: 3, spruce: 2, darkfir: 1, frostbirch: 1 };
for (const [land, ks] of [['hum', HUM], ['elf', ELF], ['orc', ORC], ['dwf', DWF]]) for (const k of ks) { put(land, 'tree-' + k, SHAPES[k], TREES[k]); put(land, 'snag-' + k, 1, TREES[k], true); }
const under = (land, name, n, f, o) => put(land, name, n, (P, v) => f(P, v, o)), U = UNDER;
under('hum', 'bush', 2, U.bush, {}); under('hum', 'brush', 2, U.brush, {}); under('dwf', 'brush', 2, U.brush, { twig: [0.31, 0.23, 0.18] }); under('hum', 'hedge', 1, U.hedge, {}); under('hum', 'sapling', 1, U.sapling, { ramp: TONES.linden }); under('hum', 'fern', 1, U.fern, { ramp: TONES.moss }); under('hum', 'sprig', 1, U.sprig, {}); under('hum', 'log', 1, U.log, {}); under('hum', 'branch', 1, U.branch, {}); under('hum', 'stump', 1, U.stump, {});
under('elf', 'branch', 1, U.branch, { c: BARK.old, box: 'bark1' }); under('elf', 'bush', 2, U.bush, { ramp: TONES.jadebush, boxes: ['elf1', 'elf0', 'elf2'], droop: 0.36 }); under('elf', 'sapling', 1, U.sapling, { ramp: TONES.moon, boxes: ['elf0', 'elf2'], bark: 'bark1', bc: BARK.elf }); under('elf', 'fern', 1, U.fern, { ramp: TONES.jademoss }); under('elf', 'log', 1, U.log, { c: BARK.old, box: 'bark1', ramp: TONES.jademoss }); under('elf', 'stump', 1, U.stump, { c: BARK.old, box: 'bark1' });
under('orc', 'branch', 1, U.branch, { c: BARK.dead }); under('orc', 'bush', 2, U.bush, { ramp: TONES.sere, boxes: ['rust0', 'rust1'], dens: 0.86, core: 0.36, asp: 1.2 }); under('orc', 'log', 1, U.log, { c: BARK.dead, ramp: null }); under('orc', 'stump', 1, U.stump, { c: BARK.orc });
under('dwf', 'sprig', 1, (P, v, o) => snowy(P, o), { H: 11, W: 9.2, T: 4, n: 5, foot: 0.6, fall: 0.5, droop: 0.3, snow: 0.7, thick: 0.75, miss: 0.04, full: 1.25, stubs: 0, small: true }); under('dwf', 'log', 1, U.log, { c: BARK.frost, ramp: TONES.frost, snow: true }); under('dwf', 'drift', 1, U.drift, {}); under('dwf', 'stump', 1, U.stump, { c: BARK.frost });
under('hum', 'yard', 3, FAR.yard, {}); under('elf', 'yard', 2, FAR.yard, { ramp: TONES.moon, boxes: ['elf1', 'elf0', 'elf2'], bark: 'bark1', bc: BARK.elf, fruit: 0 }); under('orc', 'yard', 2, FAR.yard, { ramp: TONES.rust, boxes: ['rust0', 'oak1', 'rust1'], bc: BARK.orc, fruit: 0 });
under('hum', 'far-scrub', 2, FAR.scrub, {}); under('elf', 'far-scrub', 2, FAR.scrub, { ramp: TONES.jadebush, boxes: ['elf1', 'elf0', 'elf2'] }); under('orc', 'far-scrub', 2, FAR.scrub, { ramp: TONES.sere, boxes: ['rust0', 'rust1'], core: 0.5 });
under('hum', 'far-field', 1, FAR.field, { ramp: TONES.oak }); under('hum', 'far-round', 2, FAR.round, { ramp: TONES.oak }); under('hum', 'far-spike', 1, FAR.spike, {}); under('elf', 'far-pads', 2, FAR.pads, { ramp: TONES.jade, boxes: ['elf0', 'elf1'], h: 34, w: 10.5, bark: 'bark1', bc: BARK.elf }); under('elf', 'far-field', 1, FAR.field, { ramp: TONES.jade, boxes: ['elf1', 'elf0', 'elf2'], pad: 0.62, bark: 'bark1', bc: BARK.elf }); under('elf', 'far-round', 1, FAR.round, { ramp: TONES.jade, boxes: ['elf1'], pad: 0.66, bark: 'bark1', bc: BARK.elf });
under('orc', 'far-round', 1, FAR.round, { ramp: TONES.rust, boxes: ['rust0', 'oak1'], bc: BARK.orc, len: 7 }); under('orc', 'far-field', 1, FAR.field, { ramp: TONES.rust, boxes: ['rust0', 'oak1', 'rust1'], pad: 0.6, bc: BARK.orc, dens: 0.95, len: 6, core: 0.34, fly: 0.3 }); under('orc', 'far-dead', 1, FAR.dead, {}); under('dwf', 'far-spike', 2, (P, v) => snowy(P, { H: 28, W: v ? 21 : 20, T: v ? 4 : 5, n: v ? 5 : 6, foot: v ? 5.4 : 4.6, pow: 0.86, fall: v ? 0.98 : 0.84, droop: 0.2, snow: 0.8, thick: v ? 1.4 : 1.15, miss: 0, full: v ? 1.7 : 1.45, stubs: 0, small: true })); // (the firs of the far snow are those of the near woods, with a third of the boughs, which hang down over each other)

const RAISE = { oak: 2, linden: 1.4, birch: 1.2, poplar: 0.6, pine: 1.6, beech: 1.6, moonoak: 1.6, blossom: 1.4, goldleaf: 1.2, rustoak: 2.4, withered: 2.4, field: 0.4 }; // (by how much a kind's crown is lifted off the ground)
export const plantModel = k => shelf.get(k) || null;
export const plantNames = (land, prefix) => [...shelf.keys()].filter(k => k.startsWith(land + ':' + prefix)).map(k => k.slice(land.length + 1));
export function plantGeometry(m) { if (!m.geo) { let h = 7; for (const c of m.key) h = (h * 31 + c.charCodeAt(0)) >>> 0; const P = new Plant(h % 99991); P.raise = RAISE[m.key.replace(/^.*?-|-\d+$/g, '')] || 0; m.make(P, m.v, !!m.bare); m.geo = P.geometry(); } return m.geo; }
// (what the packs' models have under d: their size and how high they are; rest: how far over a felled tree lies, in quarter turns: on
// its crown, with the trunk held up by it, or on its boughs, almost flat)
for (const m of shelf.values()) Object.defineProperty(m, 'd', { get() { const u = plantGeometry(m).userData, r = Math.min(...u.size) / 2; return { size: u.size, top: u.top, rest: /fir|spruce|deadpine/.test(m.key) ? 0.95 : 1 - Math.atan(0.42 * r / (0.62 * u.top)) / (Math.PI / 2) }; } });
