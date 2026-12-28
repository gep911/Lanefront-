// Lanefront "next" renderer: one material that draws every instanced model (units, buildings, trees, houses, debris) and the
// pools that feed it.
// A pool is one model drawn many times in ONE draw call: per copy 20 floats (position, yaw, scale, walk phase, how much it
// is moving, attack, team colour, hit flash, turret yaw, fall, char, build cut, pitch, and a turret blown off its hull:
// lift, tumble, aside; lift below 0: a living walker's legs, pose.js). The vertex shader moves the model's parts (legs, arms, turret, rotors, banners, swaying leaves)
// from those numbers, so hundreds of soldiers cost the CPU one small buffer upload a frame and the GPU a handful of draws.
import { AIR, windAt } from './air.js';
import { leads, livery as planePaint, stepBack } from './aloft.js';
import { wear } from './patina.js';
import { WALKER } from './gait.js';
import { GLOW, LitMaterial, SHADE, firm, lumOf, skyLight } from './light.js';
import { SUN } from './sky.js';
import { inBattle } from './frame.js';
import { frontAt } from './front.js';
import { partOf } from './pose.js';
import { rowsOf } from './pieces.js';
import { BREAK } from './cut.js';
import { MUD, grime, paintRelief } from './grime.js';
import { belly, brass, golden, bumped, burntHull, coat, envelope, furnace, gilded, laidOn, livery, mired, plated, riddled, sewn } from './near.js';
import { living } from './living.js';
import * as THREE from 'three/webgpu';
import { frontFacing, dFdx, dFdy, log2, sqrt, inverseSqrt, Fn, If, attribute, positionLocal, normalLocal, positionWorld, positionGeometry, normalGeometry, length, varying, vec2, vec3, vec4, float, sin, cos, abs, floor, mod, mix, min, max, dot, time, uniform, texture, uv, clamp, smoothstep, step, fract, sign, select, acos, atan, mx_noise_float, renderGroup, normalize, cross, cameraPosition, positionView, normalView, normalViewGeometry, normalWorldGeometry, normalWorld, positionViewDirection, pow, int, screenCoordinate } from 'three/tsl';

// ---------------------------------------------------------------- fog of war (shared by every material)
// A small greyscale map of what this side sees (1 seen, 0 not), sampled by world x/z. fogXf maps world x/z to its uv.
const fogData = new Uint8Array(4 * 4).fill(255);
export const fogTex = new THREE.DataTexture(fogData, 4, 4, THREE.RedFormat, THREE.UnsignedByteType);
fogTex.magFilter = fogTex.minFilter = THREE.LinearFilter; fogTex.wrapS = fogTex.wrapT = THREE.ClampToEdgeWrapping; fogTex.needsUpdate = true;
const all = v => uniform(v).setGroup(renderGroup); // (one buffer for every material, written once a pass)
export const U = { fogOn: all(0), fogXf: all(new THREE.Vector4(0, 0.5, 0, 0.5)), sunTint: all(new THREE.Color('#ffffff')), read: all(0), rim: all(0), dark: all(0.74), haze: all(0.012), flame: all(1), low: all(0.56), eye: all(0), blur: all(0) }; // (read: unitPaint; rim: unitEdge; low: how much smaller a tree in a fight is; dark: how much light is left where this side does not see, haze: the cool mist that lies there; flame: 0 where exhaust.js draws the engines' fire in place of the models' own)
export const fogNode = texture(fogTex);
// how well this side sees a spot (0 .. 1). In the battle the finished picture asks for it, once a pixel (finish.js); solid things there
// need not: for them it is 1
export const sightAt = Fn(([wp]) => mix(float(1), fogNode.sample(vec2(wp.x.mul(U.fogXf.x).add(U.fogXf.y), wp.z.mul(U.fogXf.z).add(U.fogXf.w))).level(float(0)).r, U.fogOn));
export const seenAt = wp => Fn(builder => inBattle(builder) ? float(1) : sightAt(wp))();
// what is out of sight has lost half its colour and some of its light: the lie of the land still shows (c: as it is lit, there without
// the sun: finish.js)
export const faded = Fn(([c, k]) => mix(mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))).mul(vec3(0.9, 1, 1.13)), c, 0.55).mul(U.dark).add(vec3(0.62, 0.9, 1.25).mul(U.haze)), c, k));
export const fogged = (c, k) => Fn(builder => inBattle(builder) ? vec3(c) : faded(vec3(c), k))();

// ---------------------------------------------------------------- units stand out
// A battle is watched from so far off that a soldier is a few dozen pixels of mostly dark cloth. Side by side with Legion TD 2 a reviewer
// who knew neither game saw "near-black specks told apart only by hair-thin rings" (GEP 2026-12-26). So with the distance (U.read: 0 close
// up, where the models are as painted, 1 from where a battle is watched; view.js) a unit's paint is turned up, its dark parts the most;
// what faces the sky, all one sees from up there (helmets, shoulders, a horse's back, turret roofs, wings), wears its side's colour;
// and its upper edges catch the light (U.rim: less of it at night and from very far). The dead and the burnt out stay dark. dead: 0 alive .. 1
// lift, gain, top: dark paint is raised, and none of it over top; sat: how much richer it gets. hue, rich, keep: the cloth in the side's colour,
// how strong, how pure, and how far a low sun's orange light is taken out of it (it would turn blue cloth grey). from, worn: from which slope
// on a soldier wears it, and how much. wave, wide, camo: a machine's bands of it, how close together, how much of the hull stays bare, how
// strong. rim, mixed, thin: the light on the upper edges, how strong, how much of it in the side's colour, how thin a line
const PAINT = { lift: 0.06, gain: 1.08, top: 0.72, sat: 1.1, hue: 1.35, rich: 1.3, keep: 0.75, from: 0.66, worn: 0.12, wave: 0.36, wide: 0.52, camo: 0.9, rim: 0.26, mixed: 0.3, thin: 2.4 }; // (sat, worn, rim: less of each since light.js lights the units themselves: helmets in the side's colour made one blue lump of a troop)
export const unitPaint = Fn(([c, side, dead, wear]) => {
  const k = U.read.mul(smoothstep(0, 0.12, dead).oneMinus()), l = max(dot(c, vec3(0.299, 0.587, 0.114)), float(0.004)), l1 = min(pow(l, float(1 - PAINT.lift)).mul(PAINT.gain), float(PAINT.top));
  const lit = clamp(mix(vec3(l1, l1, l1), c.mul(l1.div(l)), PAINT.sat), 0, 0.95), cloth = pow(side, vec3(PAINT.rich, PAINT.rich, PAINT.rich)).mul(PAINT.hue).add(0.012).mul(l1.add(0.05)).div(mix(vec3(1, 1, 1), SUN.hue, PAINT.keep));
  return mix(c, mix(lit, cloth, clamp(wear, 0, 1)), k);
});
// Whoever flies between the lens and the fight thins out before he fills the picture (2026-12-27: "a plane right before the camera"): 1 whole .. 0 gone, by how near he is against
// how far off the ground is that the camera looks at (U.eye, view.js; 0: never). Pixel by pixel, so nothing has to be sorted, and in a blink: half gone he is a net of dots; his shadow stays. at: where he is, k: how much of him shows
export const lensFade = at => select(U.eye.greaterThan(1), smoothstep(0.375, 0.395, length(cameraPosition.sub(at)).div(max(U.eye, 1))), float(1));
export const thinned = (a, k) => a.mul(select(k.lessThan(0.99).and(fract(fract(dot(floor(screenCoordinate.xy), vec2(0.06711056, 0.00583715))).mul(52.9829189)).greaterThan(k)), float(0), float(1)));
// One clean family of paint to a hull (2026-12-27: "tanks lime green on snow", "violet-grey hulls match the mud"): what the page has green is olive drab, what it has grey is iron with a breath of warmth (a blue
// sky and a red sun make violet of a blue grey), and neither is as light as the pages have it: a hull is darker than the ground it stands on. Brass, bone and its side's colours stay as they are
export const hullPaint = Fn(([c]) => {
  const l = max(dot(c, vec3(0.299, 0.587, 0.114)), float(0.002)).toVar(), d = c.div(l).toVar(), hi = max(d.r, max(d.g, d.b)), lo = min(d.r, min(d.g, d.b)), span = hi.sub(lo).div(hi).toVar();
  const green = smoothstep(-0.16, 0.04, d.g.sub(d.r)).mul(smoothstep(0.12, 0.34, d.g.sub(d.b))).toVar(), grey = smoothstep(0.52, 0.28, span).mul(green.oneMinus()).toVar();
  return mix(mix(d, vec3(1.17, 1, 0.5), green.mul(0.92)), vec3(1.005, 1.01, 0.95), grey.mul(0.85)).mul(l.div(l.mul(green.mul(3).add(grey)).add(1)));
});
// how much of its side's colour a spot wears: a soldier on helmet and shoulders, a machine in broad war paint across its top
export const wornTop = () => smoothstep(PAINT.from, 0.95, normalWorld.y).mul(PAINT.worn);
export const warPaint = () => { const q = positionGeometry; return smoothstep(PAINT.wide, PAINT.wide + 0.2, sin(q.x.mul(PAINT.wave).add(sin(q.z.mul(0.55).add(q.y.mul(0.35))).mul(1.3)))).mul(smoothstep(0.3, 0.75, normalWorld.y)).mul(PAINT.camo); };
export const unitEdge = Fn(([side, dead]) => {
  const k = U.rim.mul(smoothstep(0, 0.12, dead).oneMinus()), rim = pow(clamp(float(1).sub(dot(normalView, positionViewDirection)), 0, 1), float(PAINT.thin));
  return mix(vec3(0.95, 0.92, 0.84), side.mul(2.2), PAINT.mixed).mul(rim).mul(clamp(normalWorld.y, 0, 1).mul(0.75).add(0.25)).mul(k).mul(PAINT.rim);
});

// ---- what a break shows (GEP 2026-12-26: a destroyed building "breaks into pieces cut from its own model"). The faces of a break have no paint
// of their own on the page: cut.js gives them a uv off it instead (BREAK): how far along the break a spot lies, x up its courses, y across them.
// The stones a wall is built of show there, laid in courses, each with its own shade, rounded edges and dark joints round it; concrete (twice as
// far off the page) is rough and pitted. -> x how light it is (1: as its colour says), y and z its slope, as a relief has it
const STONE = { high: 2.7, wide: 3.9 };
const brokenFace = Fn(() => {
  const st = uv(), px = max(dFdx(st).length(), dFdy(st).length()).toVar(), out = vec3(1, 0, 0).toVar(); // (px: how much of a break one pixel covers: far off the joints melt into the stones)
  If(st.x.greaterThan(BREAK * 0.5), () => {
    const p = st.sub(vec2(BREAK * 1.5, 0)).toVar(), n = mx_noise_float(vec3(st.mul(0.55), 0)).toVar(), soft = smoothstep(0.35, 1.5, px).toVar();
    If(st.x.lessThan(BREAK * 2), () => {
      const q = p.add(vec2(sin(p.y.mul(0.83)), sin(p.x.mul(0.71).add(1.7))).mul(0.3)).add(n.mul(0.35)).toVar(), row = floor(q.x.div(STONE.high)).toVar(), any = (a, b) => fract(sin(a.mul(12.9898).add(b)).mul(43758.5453));
      const wide = any(row, 1.3).mul(0.7).add(0.7).mul(STONE.wide).toVar(), y = q.y.div(wide).add(any(row, 4.1)).toVar(), col = floor(y).toVar(), id = any(row.add(col.mul(6.0312)), 2.7).toVar();
      const a = q.x.div(STONE.high).sub(row).sub(0.5).toVar(), b = y.sub(col).sub(0.5).toVar(), da = float(0.5).sub(abs(a)).mul(STONE.high).toVar(), db = float(0.5).sub(abs(b)).mul(wide).toVar(), e = da.mul(db).div(da.add(db).add(0.02)); // (e: how far from the joint; the corners are round)
      const on = smoothstep(px.mul(-0.4).add(0.05), px.mul(0.6).add(0.3), e), edge = d => smoothstep(0.1, 0.95, d).oneMinus(), hard = soft.oneMinus();
      out.x.assign(mix(float(0.3), id.mul(0.6).add(0.76).add(n.mul(0.2)), on));
      out.y.assign(sign(a).mul(edge(da)).mul(0.6).add(any(row.add(col), 7.7).sub(0.5).mul(0.45)).mul(hard)); out.z.assign(sign(b).mul(edge(db)).mul(0.6).add(any(row.sub(col.mul(3)), 9.1).sub(0.5).mul(0.45)).mul(hard));
    }).Else(() => {
      const m = mx_noise_float(vec3(st.mul(1.9), 3)).toVar(); out.x.assign(n.mul(0.24).add(1).mul(smoothstep(0.3, 0.62, m).mul(-0.26).mul(soft.oneMinus()).add(1))); out.y.assign(m.mul(soft.oneMinus()).mul(0.55)); out.z.assign(n.mul(soft.oneMinus()).mul(0.4));
    });
  });
  return out;
});

// the relief's normal at this pixel: x along the way u grows on the surface, y along v, both across the model's own normal. They come
// from how position and uv change from pixel to pixel, so the packs carry no tangents and a part may turn, stretch or mirror.
// Tilts under lo are dropped and those up to hi softened: the faint waves the modelling left on flat plates and walls.
// broken: the slopes of a break (brokenFace), or null where nothing breaks; without a texture (null) it is all there is
const reliefNormal = (tex, lo, hi, broken) => Fn(() => {
  const st = uv(), slope = () => { const h = vec2(st.x.mul(0.5), st.y), r = vec2(tex.sample(h).bias(float(-0.5)).r, tex.sample(h.add(vec2(0.5, 0))).bias(float(-0.5)).r).mul(255 / 127).sub(128 / 127); return r.mul(smoothstep(lo, hi, r.length())); };
  const g = !tex ? broken : broken ? select(st.x.greaterThan(BREAK * 0.5), broken, slope()) : slope();
  const N = normalView, q0 = dFdx(positionView), q1 = dFdy(positionView), s0 = dFdx(st), s1 = dFdy(st), c1 = cross(q1, N), c0 = cross(N, q0);
  const T = c1.mul(s0.x).add(c0.mul(s1.x)), B = c1.mul(s0.y).add(c0.mul(s1.y)), len = (v) => float(1).div(sqrt(max(dot(v, v), float(1e-30))));
  return normalize(T.mul(len(T)).mul(g.x).add(B.mul(len(B)).mul(g.y)).add(N.mul(sqrt(max(float(1).sub(dot(g, g)), float(0.04))))));
})();

const l1 = c => clamp(sqrt(dot(c, vec3(0.299, 0.587, 0.114))).mul(1.3).add(0.42), 0.45, 1); // (bare metal: a little darker where the paint over it was dark)
const rotY = (v, a) => vec3(v.x.mul(cos(a)).add(v.z.mul(sin(a))), v.y, v.z.mul(cos(a)).sub(v.x.mul(sin(a))));
const rotZ = (v, a) => vec3(v.x.mul(cos(a)).sub(v.y.mul(sin(a))), v.x.mul(sin(a)).add(v.y.mul(cos(a))), v.z);
const rotX = (v, a) => vec3(v.x, v.y.mul(cos(a)).sub(v.z.mul(sin(a))), v.y.mul(sin(a)).add(v.z.mul(cos(a))));

// one leg of a big walking machine over its loop (gait.js WALKER). q: the vertex from the hip; piv: hip x, hip height, how far the toes
// reach past the ankle; kn: knee x, knee height, ankle x, how much of the vertex is below the knee; a: the leg's own phase (rad); fwd: 1
// for a knee that bends forward, -1 for a hock. The foot's place comes first and hip and knee follow it: on the ground it goes
// back exactly as fast as the hull goes forward. Returns the vertex from the hip, and in w how far it turned
const walkerLeg = Fn(([q, y, piv, kn, a, mv, fwd]) => {
  const W = WALKER, h = piv.y, toe = piv.z, heel = toe.mul(0.5), ay = h.mul(W.ankle), L = h.mul(W.F + W.B);
  const ph = fract(a.div(Math.PI * 2)), u = ph.div(W.s), t = clamp(ph.sub(W.s).div(1 - W.s), 0, 1), t2 = t.mul(t), t3 = t2.mul(t), air = ph.greaterThan(W.s);
  // where the flat foot's ankle would be, and the foot's pitch about heel (-) or toes (+)
  const m = (W.F + W.B) / W.s * (1 - W.s) * -0.6, ease = t2.mul(3).sub(t3.mul(2));
  const x0 = air.select(h.mul(ease.mul(W.F + W.B).sub(W.B).add(t3.mul(2).sub(t2.mul(3)).add(t).mul(m))), h.mul(W.F).sub(L.mul(u)));
  const k = air.select(mix(float(W.toe), float(-W.heel), ease), smoothstep(0.55, 1, u).mul(W.toe).sub(float(1).sub(smoothstep(0, 0.16, u)).mul(W.heel)));
  const ck = cos(k), sk = sin(k), r = k.greaterThan(0).select(toe, heel.negate());
  const T = vec2(x0.add(r).sub(r.mul(ck)).add(ay.mul(sk)), r.mul(sk).add(ay.mul(ck)).add(t2.mul(float(1).sub(t).pow(2)).mul(16 * W.lift).mul(h)));
  const down = h.mul(cos(a.div(Math.PI * 2).sub(0.04).mul(Math.PI * 4)).mul(W.dip[1]).add(W.dip[0])); // (the hull's own dip: gait.js walkerDip)
  const G = vec2(T.x, T.y.sub(h).add(down)); // from the hip
  const K = vec2(kn.x.sub(piv.x), kn.y.sub(h)), N = vec2(kn.z.sub(kn.x), ay.sub(kn.y)), l1 = K.length(), l2 = N.length(), d = min(G.length(), l1.add(l2).mul(0.9995));
  const bend = acos(clamp(l1.mul(l1).add(d.mul(d)).sub(l2.mul(l2)).div(l1.mul(d).mul(2)), -1, 1)), aim = atan(G.y, G.x), th = aim.add(bend.mul(fwd));
  const kx = cos(th).mul(l1), ky = sin(th).mul(l1), dir = G.div(max(G.length(), 0.001)).mul(d);
  const hip = th.sub(atan(K.y, K.x)).mul(mv), shin = atan(dir.y.sub(ky), dir.x.sub(kx)).sub(atan(N.y, N.x)).mul(mv), foot = k.negate().mul(mv);
  const K3 = vec3(K, 0), N3 = vec3(N, 0), kn1 = rotZ(K3, hip), an1 = kn1.add(rotZ(N3, shin)), isFoot = smoothstep(ay.mul(0.75), ay.mul(1.45), y).oneMinus();
  const p1 = mix(rotZ(q, hip), kn1.add(rotZ(q.sub(K3), shin)), kn.w), p2 = an1.add(rotZ(q.sub(K3).sub(N3), foot));
  return vec4(mix(p1, p2, isFoot), mix(mix(hip, shin, kn.w), foot, isFoot));
});

// o.bob: how high a walker bobs per step (infantry, horses); o.fog: false for things drawn over the fog (none yet)
// o.map: a texture atlas (models from blds.js: colour = vcol x texture; vertex flag 8 = the texture's cloth takes the team
// colour where its alpha says so); o.normals: shade with the model's own normals instead of flat faces; o.side: THREE.DoubleSide
// and such; o.leafMip: the atlas size, for leaf cards that keep their cover far away (o.uv: where on it, when a copy picks its own part, foliage.js)
// o.legs: war machines (machines.js): a second pivot per vertex ('rig2': the knee, and in .w how much of the vertex is below
// it) for walker legs (15), and the parts that turn (turret, wheels, legs) turn their normals too
// o.painted: the team colour keeps the texture's painted light and dark (roof tiles, folds): the buildings' packs
// o.gain: the page is only the painting (grain, joints, edges) of a model in plain colours, over them: up to `gain` times as bright
// (tools/next-blds/paint-kit.py); the team colour takes it whole
// o.relief: the atlas page's fine surface (atlas.js; tools/sharpbake.py relief()): the roof tiles, beams, stones and rivets that the
// model's few thousand triangles cannot hold, as normals; o.plates: a machine's or ship's plates, kept flatter than masonry
// o.solid: a closed shell (the TRELLIS models): through an open gate, a window or a half-built wall its inside shows, dark, not the
// ground behind it. o.thin: of closed pieces and thin sheets with a face on each side (leaves, sails; tools/next-blds/bldkit.py):
// nothing in it is ever seen from within
// o.unit: a soldier, a machine, an aircraft: it stands out from the ground at the distance a battle is watched from (unitPaint, unitEdge)
// o.land (world.js scenery in a race's land, GEP 2026-12-21): 'tint' recolours the model by the instance colour as its mv says
// (no team colour: an orc land's withered leaves and rusty rock, an elf land's golden crowns); with any value the instance's
// act lays snow on the faces that look up (a dwarf land's snowed-in woods, rocks and houses), 0 none .. 1 thick
// o.frost: the model's own painted snow is a bright cyan and is drawn white (the dwarves' houses and ruins)
// which texture page a material or texture belongs to (atlas.js: the pages in use). Not enumerable: three.js clones userData as JSON,
// and a page leads back to its texture
export const usesPage = (m, page) => Object.defineProperty(m.userData, 'page', { value: page, enumerable: false, configurable: true });
// light out of cut crystal: its own colour, twice as far from grey. (Anything much brighter than paper turns white on the screen,
// whatever its hue, so a crystal shines by its colour, not by its strength. A little less red, or amethyst turns pink.)
export const gemLight = (c, lum) => max(mix(vec3(lum), c, 2), 0).mul(vec3(0.78, 1, 1));
// ... and it is deep: brightest where one looks straight into it, dark towards its rim, a slow light moving in it, and more moon than mint (2026-12-27: "portholes are flat mint discs")
export const gemDeep = () => { const P = positionGeometry, nv = clamp(dot(normalView, positionViewDirection), 0, 1), w = sin(P.x.mul(2.3).add(sin(P.y.mul(2.9).add(time.mul(0.8))).mul(1.5)).add(P.z.mul(1.9))).mul(0.5).add(0.5); return vec3(0.8, 0.68, 0.98).mul(nv.mul(nv).mul(0.8).add(0.2)).mul(w.mul(1.05).add(0.32)); };
// light out of a fire, for a race that burns (race-packs.js, fire): its green and blue fall off twice as steeply from its red, and it is
// drawn less bright. An orange drawn far brighter than paper leaves the finished picture's tone curve as cream, not as fire
// (what is greener than it is red is the orcs' serum: it glows dully behind its glass. 2026-12-27: measured by its red it came out as neon)
export const fireLight = c => c.mul(c.div(max(max(c.r, max(c.g, c.b)), 0.001))).mul(mix(float(0.6), float(0.2), smoothstep(1.05, 1.6, c.g.div(c.r.add(0.001)))));
// A race whose armour and hulls are cut crystal (race-packs.js, glass: how much of it, 0 to 1). What is painted green or blue takes the
// crystal's own colour, teal above and violet towards the ground (up: 0 at the foot, 1 at the top), as light or dark as its paint;
// amethyst, silver and white stay as they are. Its light gathers where the surface turns away from the eye, and a little of it
// shines from within: glassLight, with the owner's colour (tc) where team is 1.
const glassTone = up => mix(vec3(0.36, 0.1, 0.95), vec3(0.03, 0.8, 0.7), clamp(up, 0, 1));
// (own: a machine's owner's colour. 2026-12-27, "the turquoise crab": a hull of crystal is sapphire on one side, ruby on the other, its light still changing from its foot to its back)
const ownGlass = (up, own) => mix(glassTone(up), mix(mix(vec3(0.07, 0.05, 0.62), vec3(0.03, 0.36, 0.9), clamp(up, 0, 1)), mix(vec3(0.34, 0.015, 0.16), vec3(0.85, 0.075, 0.07), clamp(up, 0, 1)), step(own.b, own.r)), 0.82);
export const glassPaint = (k, c, lum, up, own = null) => mix(c, own ? ownGlass(up, own).mul(lum.mul(1.05).add(0.04)) : glassTone(up).mul(lum.mul(1.5).add(0.05)), clamp(c.g.sub(c.r).mul(8), 0, 1).mul((own ? 0.9 : 0.75) * k));
export const glassLight = (k, c, lum, up, team, tc, own = null) => mix(own ? ownGlass(up, own) : glassTone(up), tc.mul(1.4), team).mul(pow(clamp(float(1).sub(dot(normalView, positionViewDirection)), 0, 1), 4)).mul(1.4 * k).add(c.mul(lum).mul(0.8 * k));
// How far a ship's gun turns when her guns bear on `a` (0: dead ahead): one that rests facing aft (rest 1), to starboard (2) or to port (3)
// lays itself on the target too, as far as its arc goes, and swings back to its rest once her own upperworks are in the way
// (mouths.js restTurn: the same, for where its shots leave)
const restTurn = (rest, a) => {
  const d = a.sub(rest.lessThan(1.5).select(float(Math.PI), rest.lessThan(2.5).select(float(-Math.PI / 2), float(Math.PI / 2)))), w = d.sub(floor(d.div(Math.PI * 2).add(0.5)).mul(Math.PI * 2)), arc = rest.lessThan(1.5).select(float(2.45), float(1.4));
  return rest.lessThan(0.5).select(a, w.mul(smoothstep(arc, arc.add(0.5), abs(w)).oneMinus()));
};
// The fire beside a machine lights it (2026-12-27: "the inferno leaves no light on it", "the airship ignores the fire behind it"). The map of fires (hearth.js) says how bright the ground is, and only a few metres round a
// flame; so it is asked in five places round about, a tank's length off, a giant's twice as far, and right below what flies. n: which way the spot faces, big: 1 a giant, aloft: 1 it flies -> how much falls on it there
const fireBeside = Fn(([n, big, aloft]) => {
  const out = vec3(0).toVar(), p = positionWorld;
  If(GLOW.on.greaterThan(0.01), () => {
    const R = mix(float(38), float(78), big).toVar(), y = p.y.mul(0.16).add(3).toVar(), up = max(n.y.negate().mul(0.75).add(0.32), 0).mul(aloft.mul(0.9).add(0.25)).toVar();
    for (let i = 0; i < 5; i++) { const t = i / 5 * Math.PI * 2 + 0.5, x = Math.cos(t), z = Math.sin(t); out.addAssign(GLOW.at(vec3(p.x.add(R.mul(x)), y, p.z.add(R.mul(z)))).mul(max(n.x.mul(x * 0.92).add(n.z.mul(z * 0.92)).sub(n.y.mul(0.28)).add(0.04), 0)).mul(0.95)); }
    out.addAssign(GLOW.at(vec3(p.x, 3, p.z)).mul(up)); out.divAssign(lumOf(out).mul(1.3).add(1)); // (a great fire does not make a hull glow of itself)
  });
  return out;
});
export function rigMaterial(o = {}) {
  const m = new LitMaterial({ flatShading: !o.normals }); m.quiet = 0.5; // (houses, carts, props: half as far as the bare ground)
  if (o.side != null) m.side = o.side; else if (o.solid) { m.side = o.thin ? THREE.FrontSide : THREE.DoubleSide; m.shadowSide = THREE.BackSide; }
  if (o.map && o.map.userData.page) usesPage(m, o.map.userData.page);
  const iA = attribute('iA', 'vec4'), iB = attribute('iB', 'vec4'), iC = attribute('iC', 'vec4'), iD = attribute('iD', 'vec4'), iE = attribute('iE', 'vec4');
  const rg = attribute('rig', 'vec4'), vc = attribute('vcol', 'vec4'), rg2 = o.legs ? attribute('rig2', 'vec4') : null;
  const bob = float(o.bob || 0), breaks = m.userData.breaks = !o.bob && !o.land; // (breaks: what is built, and the machines parked in its yard, may come down in pieces: breakup.js)
  m.leaf = varying(select(abs(mod(rg.w, 16).sub(8)).lessThan(0.5), float(o.leafMip ? 0.75 : 0.5), float(0)), 'vLeaf'); m.holes = !!o.leafMip; // (light shines through leaves, and their shadow has holes: light.js)
  // track links (code 14, sub 0): where the vertex sits along the belt (x, model space) and which run (above or below the
  // belt's middle), with the distance driven in model units; the fragment draws links that run with it
  const tread = o.legs ? varying(vec4(positionGeometry.x, positionGeometry.y.sub(rg.y), iB.y.div(max(iB.x, 0.01)),
    select(abs(mod(rg.w, 16).sub(14)).lessThan(0.5).and(rg.w.lessThan(16)), float(1), float(0))), 'vTread') : null;
  m.positionNode = Fn(() => {
    const code = rg.w, type = mod(code, 16), sub = floor(code.div(16).add(0.01));
    const piv = rg.xyz, phase = iB.y, mv = iB.z, act = iB.w;
    const spins = iD.z.lessThan(0.5).select(float(1), float(0)); // rotors and propellers stop on a burnt-out wreck (char 0.5 and up)
    const q = positionLocal.sub(piv).toVar();
    if (o.legs) { // (what its crew has hung on it: a copy carries one load of three, by its number (stowage.js); and a wreck has lost some of its wheels)
      const own = mod(iE.z.div(Math.PI * 2).add(0.5).floor(), 32), kit = mod(floor(vc.w.add(0.5).div(64)), 4), lost = type.greaterThan(12.5).and(type.lessThan(13.5)).and(iD.z.greaterThan(0.5)).and(fract(sin(piv.x.mul(3.17).add(piv.z.mul(1.31)).add(own.mul(7.7))).mul(437.58)).lessThan(0.32));
      q.mulAssign(select(kit.greaterThan(0.5).and(abs(kit.sub(mod(own, 3)).sub(1)).greaterThan(0.5)).or(lost), float(0), float(1)));
    }
    const dead = iD.z.greaterThan(0.001).select(float(1), float(0)); // (only the dead and wrecks are charred at all)
    // a dead unit's team disc (kit flag 16); on a textured model (o.map) flag 16 means hot, lava and forge glow (blds packs), and a
    // charred building must keep those parts
    const feet = o.map ? float(0) : mod(floor(floor(vc.w.add(0.5)).mul(1 / 16)), 2).mul(dead);
    const nq = o.normals ? normalLocal.toVar() : null; // the normal turns with its part (turrets, wheels, legs)
    let chain = If(type.lessThan(0.5), () => { /* still */ })
      .ElseIf(type.lessThan(1.5), () => { q.assign(rotZ(q, sin(phase.add(sub.mul(Math.PI))).mul(0.62).mul(mv))); }) // legs
      .ElseIf(type.lessThan(2.5), () => { q.assign(rotZ(q, sin(phase.add(sub.mul(Math.PI))).mul(-0.45).mul(mv))); }) // free arm
      .ElseIf(type.lessThan(3.5), () => { // weapon arm: 0 gun kicks back, 1 chop, 2 thrust, 3 draw
        If(sub.lessThan(0.5), () => { q.x.subAssign(act.mul(1.3)); q.assign(rotZ(q, sin(phase).mul(0.06).mul(mv))); })
          .ElseIf(sub.lessThan(1.5), () => { q.assign(rotZ(q, act.mul(act).mul(2.3).add(sin(phase).mul(0.15).mul(mv)))); })
          .ElseIf(sub.lessThan(2.5), () => { q.x.addAssign(sin(act.mul(Math.PI)).mul(3.2)); })
          .Else(() => { q.x.subAssign(act.mul(0.8)); });
      })
      .ElseIf(type.lessThan(4.5), () => { const ty = restTurn(sub, iD.x); q.assign(rotY(q, ty)); if (o.normals) nq.assign(rotY(nq, ty)); }) // turret (sub 1, 2, 3: one that rests facing aft, to starboard, to port)
      .ElseIf(type.lessThan(5.5), () => { // barrel: recoil, then the turret's turn (sub 1: a casemate gun fixed in the hull, recoil only; 2, 3, 4: of a turret that rests facing aft, to starboard, to port)
        const rest = max(sub.sub(1), 0), ty = sub.greaterThan(0.5).and(sub.lessThan(1.5)).select(float(0), restTurn(rest, iD.x)), back = act.mul(1.8);
        if (o.legs) { const own = mod(floor(iE.z.div(Math.PI * 2).add(0.5)), 32), any = k => fract(sin(own.mul(12.9898).add(k)).mul(4375.85)), long = max(abs(q.x).sub(3), 0), on = iD.z.greaterThan(0.45).select(float(1), float(0)), sag = long.mul(long).mul(on); q.y.subAssign(sag.mul(any(1.7).mul(0.017).add(0.003))); q.z.addAssign(sag.mul(any(4.1).sub(0.5).mul(0.02))); q.assign(rotZ(q, on.mul(any(2.9).mul(-0.24).sub(0.05)))); } // (its crew dead, the gun droops, and the fire has bent it: no two hang alike)
        q.x.subAssign(back.mul(rest.lessThan(0.5).select(float(1), rest.lessThan(1.5).select(float(-1), float(0))))); q.z.subAssign(back.mul(rest.lessThan(1.5).select(float(0), rest.lessThan(2.5).select(float(1), float(-1)))));
        q.assign(rotY(q, ty)); if (o.normals) nq.assign(rotY(nq, ty));
      })
      .ElseIf(type.lessThan(6.5), () => { q.assign(rotY(q, time.mul(sub.greaterThan(0.5).select(-26, 26)).mul(spins))); if (o.legs) q.xz.mulAssign(spins.mul(U.blur).mul(-0.86).add(1)); }) // rotor (U.blur: while it spins only its hub is left, its blades are a disc in the air: exhaust.js)
      .ElseIf(type.lessThan(7.5), () => { q.assign(rotX(q, time.mul(sub.greaterThan(0.5).select(sub.mul(0.7), float(32))).mul(spins))); if (o.legs) q.yz.mulAssign(select(sub.lessThan(0.5).or(abs(sub.sub(10)).lessThan(0.5)), spins.mul(U.blur).mul(-0.9).add(1), float(1))); }) // propeller, windmill
      .ElseIf(type.lessThan(8.5), () => { // leaves in the wind (more the higher), stilled once fallen
        const s = q.y.mul(0.028).mul(float(1).sub(abs(iD.y)));
        const w = time.mul(1.3).add(iA.x.mul(0.031)).add(iA.z.mul(0.047));
        // the wind where it stands (air.js; 0 in still air): it bends over downwind, the more the taller, sways wider and shivers
        const W = windAt(iA.xyz), lean = rotY(vec3(AIR.dir.x, 0, AIR.dir.y), iA.w.negate()), y = max(q.y, 0), bend = min(y.mul(y).mul(0.0032).add(y.mul(0.05)), y.mul(0.3)).mul(W).mul(float(1).sub(abs(iD.y)));
        const quake = sin(time.mul(6.3).add(iA.x.mul(0.21)).add(q.y.mul(0.09))).mul(W).mul(0.42);
        q.x.addAssign(sin(w).mul(W.mul(1.1).add(1)).add(quake).mul(s).add(lean.x.mul(bend))); q.z.addAssign(cos(w.mul(0.8).add(1.3)).mul(0.6).mul(W.mul(1.1).add(1)).add(quake.mul(0.7)).mul(s).add(lean.z.mul(bend)));
      })
      .ElseIf(type.lessThan(9.5), () => { q.assign(rotZ(q, sin(phase.mul(1.0).add(sub.mul(Math.PI * 0.5))).mul(0.6).mul(mv))); }) // horse legs
      .ElseIf(type.lessThan(10.5), () => { // cloth: 0 a flag along +x, 1 a banner hanging down
        const W = windAt(iA.xyz); // (a gust makes it snap)
        If(sub.lessThan(0.5), () => { q.z.addAssign(sin(time.mul(5).add(q.x.mul(0.35)).add(iA.x)).mul(0.09).add(sin(time.mul(14).add(q.x.mul(0.9)).add(iA.x)).mul(W).mul(0.07)).mul(q.x)); })
          .Else(() => { q.z.addAssign(sin(time.mul(3).add(q.y.mul(0.4)).add(iA.x)).mul(0.05).add(sin(time.mul(8.5).add(q.y.mul(0.7)).add(iA.x)).mul(W).mul(0.06)).mul(q.y.negate())); });
      })
      .ElseIf(type.lessThan(11.5), () => { // big walker legs: a slow stride that lifts the foot
        const s = sin(phase.add(sub.mul(Math.PI)));
        q.assign(rotZ(q, s.mul(0.36).mul(mv)));
        q.y.addAssign(max(s, 0).mul(mv).mul(1.6));
      })
      .ElseIf(type.lessThan(12.5), () => { q.assign(rotY(q, time.mul(sub.greaterThan(0.5).select(sub.mul(0.6), float(1))))); }) // spinning radar, beacon
      .ElseIf(type.lessThan(13.5), () => { // a wheel rolls by the distance driven (phase, sim px) over its radius (sub / 8, scaled)
        const a = phase.negate().div(max(sub.div(8).mul(iB.x), 0.05));
        q.assign(rotZ(q, a)); if (o.normals) nq.assign(rotZ(nq, a));
      })
      .ElseIf(type.lessThan(14.5), () => { // 2: a jet or rocket flame flickers along its length (-x); 3: a tail rotor (spins
        // about z); 4: a bomb carried under the belly, gone (shrunk to its pivot) once dropped (machines.js: turret channel 1);
        // 0: track links (fragment)
        If(sub.greaterThan(3.5), () => { q.mulAssign(iD.x.greaterThan(0.5).select(float(0), float(1))); })
          .ElseIf(sub.greaterThan(2.5), () => { q.assign(rotZ(q, time.mul(38).mul(spins))); if (o.legs) q.xy.mulAssign(spins.mul(U.blur).mul(-0.8).add(1)); }).ElseIf(sub.greaterThan(1.5), () => {
          const f = sin(time.mul(41).add(iA.x.mul(0.37))).mul(0.1).add(sin(time.mul(67).add(iA.z.mul(0.21))).mul(0.07)).add(0.92);
          q.x.mulAssign(f); q.y.mulAssign(f.mul(0.4).add(0.6)); q.z.mulAssign(f.mul(0.4).add(0.6)); q.mulAssign(U.flame);
        });
      });
    if (o.legs) chain.Else(() => { // walker legs: hip (pivot), knee and ankle (rig2, see machines.js geometry())
      // sub: leg (0-3: odd legs half a stride behind) + 4 x style (0 legs under the body swinging fore and aft, knees bending
      // back; 1 spider legs out to the sides sweeping round the hip and lifting; 2 as 0 with knees bending forward; 3 wings)
      const li = mod(sub, 4), st = floor(sub.div(4).add(0.01)), a = phase.add(mod(li, 2).mul(Math.PI));
      If(st.lessThan(0.5).or(st.greaterThan(1.5).and(st.lessThan(2.5))), () => {
        If(iE.y.lessThan(-0.5), () => { // near the camera: legs of its own, on the ground it stands on (steps.js machine(): hip, shin and foot of each leg in the pose texture, +z ahead)
          const at0 = int(iE.y.negate().sub(0.5)).add(int(li.add(0.5)).mul(9)).toVar(), s = vec3(positionGeometry.z.negate(), positionGeometry.y, positionGeometry.x).toVar(), ay = piv.y.mul(WALKER.ankle), ft = smoothstep(ay.mul(0.75), ay.mul(1.45), s.y).oneMinus().toVar();
          const by = (v, w) => mix(mix(partOf(at0, v, w), partOf(at0.add(3), v, w), rg2.w), partOf(at0.add(6), v, w), ft).toVar(), p1 = by(s, 1);
          q.assign(vec3(p1.z, p1.y, p1.x.negate()).sub(piv)); if (o.normals) { const n1 = by(vec3(nq.z.negate(), nq.y, nq.x), 0); nq.assign(vec3(n1.z, n1.y, n1.x.negate())); }
        }).Else(() => {
          const v = walkerLeg(q, positionGeometry.y, piv, rg2, a, mv, st.greaterThan(1.5).select(float(-1), float(1))).toVar();
          q.assign(v.xyz); if (o.normals) nq.assign(rotZ(nq, v.w));
        });
      }).ElseIf(st.lessThan(1.5), () => { // (on the ground half the loop, sweeping back evenly)
        const sg = sign(piv.z), u = fract(a.div(Math.PI * 2)).mul(2), w = u.sub(1), sw = u.lessThan(1).select(float(0.5).sub(u), smoothstep(0, 1, w).sub(0.5)).mul(2);
        const yw = sw.mul(WALKER.spider).mul(mv).mul(sg), lf = sin(max(w, 0).mul(Math.PI)).mul(0.3).mul(mv).mul(sg).negate();
        q.assign(rotX(rotY(q, yw), lf)); if (o.normals) nq.assign(rotX(rotY(nq, yw), lf));
      }).Else(() => { // 3: wings beat up and down about the root (pivot) with a little sweep (machines.js runs the phase by time)
        const sg = sign(piv.z), fl = sin(a).mul(0.55).mul(mv).mul(sg), yw = cos(a).mul(0.12).mul(mv).mul(sg);
        q.assign(rotX(rotY(q, yw), fl)); if (o.normals) nq.assign(rotX(rotY(nq, yw), fl));
      });
    });
    else chain.Else(() => { // 15 on a building or ship (blds.js, ships.js d.parts): its machinery, going on by itself. sub = kind + 16 x n:
      // 0 hangs in the air: bobs, out of step with the others, and turns about y; 1 a piston and 2 a hammer (up slowly, down at once),
      // whose pivot is its stroke instead, from where it was modelled; 3 a lever, rocking about z; 4 and 5 turn about x, 6 and 7
      // about z, 8 and 9 about y, the even ones forwards and the odd ones back. n: how fast, a quarter radian a second each (1 to 3: n + 1)
      const kind = mod(sub, 16), n = floor(sub.div(16).add(0.005)), a = time.mul(n).mul(0.25).mul(spins).mul(mod(kind, 2).lessThan(0.5).select(float(1), float(-1))), t = time.mul(n.add(1));
      const turns = (f, w) => { q.assign(f(q, w)); if (o.normals) nq.assign(f(nq, w)); };
      If(kind.lessThan(0.5), () => { turns(rotY, a); q.y.addAssign(sin(time.mul(1.3).add(piv.x.mul(0.9)).add(piv.z.mul(1.7)).add(iA.x)).mul(0.55).mul(spins)); })
        .ElseIf(kind.lessThan(1.5), () => { q.addAssign(piv.mul(sin(t).mul(0.5).add(0.5)).mul(spins)); })
        .ElseIf(kind.lessThan(2.5), () => { const u = fract(t.mul(0.25)); q.addAssign(piv.mul(smoothstep(0, 0.7, u).mul(float(1).sub(smoothstep(0.86, 0.94, u)))).mul(spins)); })
        .ElseIf(kind.lessThan(3.5), () => { turns(rotZ, sin(t).mul(0.35).mul(spins)); })
        .ElseIf(kind.lessThan(5.5), () => { turns(rotX, a); })
        .ElseIf(kind.lessThan(7.5), () => { turns(rotZ, a); })
        .Else(() => { turns(rotY, a); });
    });
    // the dead let their arms fall to their sides (a rifle lies along the body, not pointing at the sky)
    q.assign(rotZ(q, type.greaterThan(1.5).and(type.lessThan(3.5)).select(float(-1.15), float(0)).mul(dead)));
    if (breaks) If(rg.w.lessThan(-8), () => { // a piece of a ruin, where the physics has it (pieces.js; iE.y or, where many ruins are one mesh, rig.x: the ruin's place there)
      const [a, b, c] = rowsOf(rg.x.add(iE.y), rg.w), at = vec4(positionGeometry, 1); q.assign(vec3(dot(a, at), dot(b, at), dot(c, at)).sub(piv)); if (o.normals) nq.assign(normalize(vec3(dot(a.xyz, nq), dot(b.xyz, nq), dot(c.xyz, nq))));
    });
    // a turret (and its gun) blown off a wrecked hull: tumbling about its ring, thrown up (iE.y) and aside (iE.w)
    const off = type.greaterThan(3.5).and(type.lessThan(5.5)).select(float(1), float(0));
    const tumble = iE.z.sub(floor(iE.z.div(Math.PI * 2).add(0.5)).mul(Math.PI * 2)).mul(off); // (the whole turns, which say other things, taken off: a sine of 16,000 is no sine on some cards)
    q.assign(rotX(q, tumble)); if (o.normals) nq.assign(rotX(nq, tumble));
    const p = q.add(piv).mul(float(1).sub(feet)).toVar(); // (the disc shrinks to a point)
    p.y.addAssign(max(iE.y, 0).mul(off)); p.z.addAssign(iE.w.mul(off));
    p.y.addAssign(abs(sin(phase)).mul(bob).mul(mv));
    if (o.legs) { const w = positionGeometry.mul(0.2).add(iA.x.mul(0.013)).toVar(), k = smoothstep(0.35, 0.9, iD.z); p.addAssign(vec3(sin(w.y.mul(2.3).add(w.z.mul(1.4))), sin(w.x.mul(1.7).add(w.z.mul(2.2)).add(1.3)).mul(1.1).sub(0.25), sin(w.x.mul(1.9).sub(w.y.mul(1.2)).add(2.1))).mul(0.44).add(vec3(sin(w.z.mul(6.1).add(w.y.mul(3))), sin(w.x.mul(5.3).add(w.z.mul(4.1))), sin(w.x.mul(6.7).add(w.y.mul(5.1)))).mul(0.22)).mul(k).mul(clamp(iD.w.mul(1e-5), 0, 1)));
      // and where the shot went in (near.js torn(): the same place) its side is stove in, a hand to an arm deep: no wreck keeps the outline of a box
      const own = mod(floor(iE.z.div(Math.PI * 2).add(0.5)), 32), any = c => fract(sin(own.div(32).mul(91.7).add(c)).mul(4375.85)), hand = mod(own, 2).mul(2).sub(1), size = select(iE.z.div(Math.PI * 2).greaterThan(1279), float(2.1), float(1)), at = vec3(any(1.3).sub(0.55).mul(2.6), any(2.9).mul(0.5).add(0.95), hand.mul(1.32)).mul(size.mul(7.2)).toVar();
      const d = positionGeometry.sub(at).mul(vec3(0.72, 0.8, 0.8)).length().div(size.mul(7.2)), push = smoothstep(1.35, 0.15, d).mul(k).mul(off.oneMinus()).mul(size).mul(clamp(iD.w.mul(1e-5), 0, 1)).toVar(); p.z.subAssign(hand.mul(push).mul(4.6)); p.y.subAssign(push.mul(step(at.y, positionGeometry.y)).mul(3.4)); } // (the blast and the fire have bent its plates and its gun: no wreck is a whole hull painted black)
    const sq = iD.w.greaterThan(2e6).select(iD.w.div(SQUASH), float(1)).toVar(); p.y.mulAssign(sq); p.xz.mulAssign(inverseSqrt(sq)); // squashed by a blow: as much broader as it is lower
    p.assign(rotZ(rotX(p, iD.y.mul(Math.PI / 2)), iE.x)); // falls over (and planes bank), then pitch: nose up (+) or down (-)
    // under construction: cut at the height built so far. From 3e4 up it cuts nothing and says how far a whole model is stretched
    // upwards instead (1e5: not at all, 1.2e5: a fifth taller): a building that lands, springs up or bows (lively.js)
    p.y.assign(min(p.y.mul(select(iD.w.greaterThan(3e4).and(iD.w.lessThan(2e6)), iD.w.mul(1e-5), float(1))), iD.w)); // (above that: SQUASH)
    if (o.normals) normalLocal.assign(rotY(rotZ(rotX(nq, iD.y.mul(Math.PI / 2)), iE.x), iA.w));
    // From where a battle is watched soldiers are drawn larger than life (view.js), and a tree that stands in the thick of a fight (aux 7) smaller:
    // it hid the very spot where the two lines meet. It is still there, a shelter as before, but one sees over it
    const low = o.land === 'tint' && !o.uv ? iD.x.greaterThan(6.5).select(smoothstep(0.2, 0.48, frontAt(iA.xz.sub(vec2(0, 14)))).mul(U.read).mul(U.low), float(0)).oneMinus() : float(1);
    return rotY(p, iA.w).mul(iB.x).mul(low).add(iA.xyz);
  })();
  const fl = floor(vc.w.add(0.5)), glow = mod(floor(fl.mul(0.5)), 2), metal = mod(floor(fl.mul(0.25)), 2), hot = mod(floor(fl.mul(0.0625)), 2);
  // (a machine whose mesh knows itself (machines.js KNOWS): its corners say how much sky they see and how the hull bends there, not a colour)
  const wise = o.legs ? step(255.5, fl).toVar() : null, sky = wise ? mix(float(1), vc.x, wise).toVar() : null, bent = wise ? mix(float(0), vc.y.mul(2).sub(1), wise).toVar() : null, gas = wise ? wise.mul(step(vc.z, 0.5)).toVar() : null; let raw = null;
  let team = mod(fl, 2), base = wise ? mix(vc.xyz, vec3(1), wise) : vc.xyz, heat = float(0), ink = null, link = null;
  const broken = o.white ? brokenFace().toVar() : null; if (o.white) m.userData.white = o.white; // (white: its page's white square, where plain colours lie: what may break, breakup.js)
  if (o.map) {
    const at = broken ? select(uv().x.greaterThan(BREAK * 0.5), vec2(o.white[0], o.white[1]), uv()) : (o.uv || uv()), tx = o.skin ? o.skin(at) : o.leafMip ? texture(o.map, at) : texture(o.map, at).bias(float(-0.5)); // (half a mip sharper at normal zoom; leaf cards count their own mips; o.skin: walls.js lays scans there)
    raw = tx.rgb; base = base.mul(tx.rgb); if (broken) base = base.mul(broken.x); if (o.legs) base = mix(base, vc.xyz, mod(floor(fl.mul(1 / 32)), 2));
    if (o.gain) { base = base.mul(o.gain); ink = dot(tx.rgb, vec3(0.299, 0.587, 0.114)).mul(o.gain); }
    team = max(team, mod(floor(fl.mul(0.125)), 2).mul(clamp(float(1).sub(tx.a).div(0.45), 0, 1)));
    // vertex flag 16 (lava and forge buildings): the texture's hot texels glow, bright saturated orange (molten cracks, lit furnace
    // mouths), not gold trim (too yellow) or pale highlights
    const rr = max(tx.r, 0.01);
    heat = hot.mul(smoothstep(0.55, 0.85, tx.r)).mul(smoothstep(0.55, 0.8, tx.r.sub(tx.b).div(rr))).mul(smoothstep(0.3, 0.45, tx.r.sub(tx.g).div(rr)));
    let a = tx.a;
    if (o.leafMip) { // leaf cards: mipmaps average their alpha down and the crowns thin out with distance; raise it per mip level
      const t = (o.uv || uv()).mul(o.leafMip), d = max(dot(dFdx(t), dFdx(t)), dot(dFdy(t), dFdy(t)));
      a = a.mul(max(float(0), log2(max(d, float(1e-8))).mul(0.5)).mul(0.32).add(1));
    }
    m.opacityNode = a; m.alphaTest = 0.5; // leaves are cut-outs; team cloth keeps alpha 0.55 and up
  }
  if (o.grain) { // flat-coloured models: a faint mottle in world space (broad patches and a finer grain), so walls and roofs
    // read hand-painted rather than plastic
    const pw = positionWorld;
    base = base.mul(mx_noise_float(pw.mul(0.07)).mul(o.grain).add(mx_noise_float(pw.mul(0.45)).mul(o.grain * 0.55)).add(1));
  }
  if (tread) { // track links: plates with dark gaps between them, running back along the bottom run and forward along the top
    const sx = tread.x.add(tread.z.mul(select(tread.y.lessThan(0), float(1), float(-1))));
    const l = fract(sx.mul(0.8)), plate = link = smoothstep(0, 0.14, l).mul(smoothstep(1, 0.78, l)).toVar();
    const tl = dot(base, vec3(0.299, 0.587, 0.114));
    base = mix(base, mix(vec3(tl, tl, tl), base, 0.5).mul(plate.mul(0.62).add(0.38)), tread.w);
  }
  if (o.land === 'tint') { // mv picks how: 0 as painted, 1 the whole model times the colour (red rock), 2 its green parts (leaves,
    // grass) take the colour's hue at their own brightness (withered, golden, silver crowns) and the rest stays as painted, 3 a tuft of
    // grass in the colour of the turf it stands in, darker at its roots (the kit painted it nearly black: ink strokes on a sunny meadow)
    const lumB = dot(base, vec3(0.3, 0.59, 0.11)), gm = smoothstep(0.012, 0.08, base.g.sub(max(base.r, base.b)));
    const recol = mix(base, iC.xyz.mul(lumB).mul(1.7), gm), mode = iB.z;
    base = mode.lessThan(0.5).select(base, mode.lessThan(1.5).select(base.mul(iC.xyz), mode.lessThan(2.5).select(recol, iC.xyz.mul(sqrt(lumB).mul(2.3).add(0.42))))); team = float(0);
    if (o.frost) { // the dwarves' painted snow and ice is a bright cyan: as white as the snow on the ground, blue only in its shade
      const ice = smoothstep(0.3, 0.58, base.b.sub(base.r).div(base.b.add(0.03))).mul(smoothstep(0.035, 0.2, base.b)), v = base.g.mul(0.55).add(base.b.mul(0.45));
      base = mix(base, vec3(0.9, 0.97, 1.05).mul(v), ice.mul(0.88));
    }
  }
  const lum = dot(base, vec3(0.299, 0.587, 0.114)), up = o.glass ? positionWorld.y.sub(iA.y).div(iB.x.mul(o.tall || 12)).add(0.25) : null; // (up: a walker's feet to its back; what flies hangs about its own middle; o.tall: a building or ship, the height it turns teal over)
  if (o.glass) base = glassPaint(o.glass, base, lum, up, o.unit && o.map ? iC.xyz : null);
  if (o.fire) base = mix(base, fireLight(base), glow);
  // o.painted: dark painted cloth and roofs (TRELLIS's navy, 0.02 to 0.15 linear) went flat in the team colour, tiles and folds
  // gone: there the paint's own light and dark sets how bright the team colour is (GEP 2026-12-22, blurry textures)
  const tk = ink ? dot(vc.xyz, vec3(0.299, 0.587, 0.114)).mul(0.62).add(0.5).mul(ink) : lum.mul(0.62).add(0.5), tl = o.painted ? mix(clamp(sqrt(lum).mul(2.5).sub(0.02), 0.18, 1.1), tk, mod(fl, 2)) : tk;
  const tc = iC.xyz.mul(tl);
  if (o.unit && o.map && !o.glass) base = mix(hullPaint(base), base, clamp(glow.add(heat), 0, 1));
  const ch = iD.z; let c0 = mix(base, tc, team), G = null, burnt = null, near = null, paint = float(0);
  // a war machine's own number, the land it drives through and how battered it is ride on its turret's tumble as whole turns, which turn nothing
  // (view.js ownTurns; a wreck's turret tumbles by less than half a turn either way besides): worn paint, bare steel, mud, dust and soot of its own (grime.js)
  if (o.unit && o.map) {
    const num = iE.z.div(Math.PI * 2).add(0.5).floor(), flies = mod(floor(num.sub(step(1279.5, num).mul(1280)).div(32)), 5).greaterThan(3.5); // (it flies or swims: view.js ownTurns)
    // (WebGPU takes 16 values from the corners to the pixels, front_facing among them, and draws nothing at all with a material that has more. The elves' machines of Ages 4 and 5 had 17, and only their
    // shadows were seen, 2026-12-28: the place on the model came over twice, on its own and packed with the number. It comes over once now, and the number shares its way with the leaves')
    const who = varying(vec2(num.add(select(flies, lensFade(iA.xyz), float(1)).mul(0.9).add(0.05)), select(abs(mod(rg.w, 16).sub(8)).lessThan(0.5), float(o.leafMip ? 0.75 : 0.5), float(0))), 'vHull'), P = positionGeometry, code0 = who.x.floor().toVar(), champ = step(1279.5, code0).toVar(), w = code0.sub(champ.mul(1280)).toVar(), n = mod(w, 32), land = mod(floor(w.div(32)), 5), v = i => vec3(...MUD[i]); // (champ: a giant, a hero's machine: view.js ownTurns)
    m.opacityNode = thinned(m.opacityNode, who.x.fract().sub(0.05).div(0.9)); m.leaf = who.y;
    // From where a battle is watched the fine dirt was noise the size of a pixel, on living and dead alike. It melts away as a pixel covers more of the hull (calm: 0 near .. 1), and broad things stay: mud at the
    // feet, soot, worn edges, calm paint between them
    const far1 = length(dFdx(P)).toVar(), calm = smoothstep(0.06, 0.2, far1).toVar(); // (how much of the hull a pixel covers)
    const speck = mx_noise_float(P.mul(1.35).add(n.mul(3.7))).mul(calm.oneMinus()).toVar(), px = dFdx(positionView), py = dFdy(positionView), N = normalViewGeometry;
    // (its edges, where the surface bends away on both sides, are rubbed bare first: how much it bends a px, broken up by the noise)
    // (a sliver of a triangle, over which the surface turns within one pixel, is no edge: such slivers drew rows of white dashes over a giant's plates)
    const leap = length(dFdx(N)).add(length(dFdy(N))), most = far1.mul(3).add(0.14), bend = dot(dFdx(N), px).add(dot(dFdy(N), py)).div(max(dot(px, px).add(dot(py, py)), 1e-5)).mul(smoothstep(most, most.mul(1.6), leap).oneMinus()).toVar(), edge0 = smoothstep(0.55, 1.5, bend).mul(smoothstep(-0.32, 0.22, speck)).mul(w.greaterThan(0.5).select(n.mul(0.012).add(0.6), float(0))).mul(champ.mul(smoothstep(0.1, 0.04, far1)).mul(0.85).oneMinus()).toVar(); // (from close by, such an edge0 is one pixel wide and breaks into dashes on a giant)
    // Paint on steel, not clay (2026-12-26, "machines up close look like clay"). Where the page itself draws a dark line, plates meet: a gap no light
    // gets into; where it draws a light one, a rim: the paint has gone there first, down to bright metal, and a dull undercoat shows round the
    // place. Oil and rain have run down the sides from hatches and rivets; where the links of a track touch the ground they are polished
    const own2 = w.greaterThan(0.5).select(float(1), float(0)), driven = step(land, 3.5).mul(own2).toVar() /* it drives or walks */, grey = v => dot(v, vec3(0.299, 0.587, 0.114)), sharp = sqrt(grey(texture(o.map, uv()).bias(float(-0.5)).rgb)), softC = texture(o.map, uv()).bias(float(2.6)).rgb.toVar(), soft = sqrt(grey(softC)), line = sharp.sub(soft).toVar();
    const gap0 = max(smoothstep(0.025, 0.13, line.negate()), smoothstep(0.5, 1.6, bend.negate()).mul(0.7)).mul(own2).toVar(), ridge = smoothstep(0.05, 0.16, line).mul(smoothstep(-0.2, 0.3, speck)).mul(own2).toVar(), side = smoothstep(0.75, 0.3, abs(normalWorldGeometry.y)), links = tread ? tread.w.mul(own2) : float(0);
    // what the page is too coarse for (near.js): shards of paint off, down to the undercoat or to bare steel, each with the shadow of the paint's edge; scratches along
    // the hull; rust and oil that ran down from rivets and hatches; a grain. From afar the small page is an even grey and all of it is gone
    const face = varying(vec4(normalGeometry, select(rg.w.lessThan(0.5), rg2 ? select(rg2.w.greaterThan(7), rg2.w, float(1)) : float(1), rg2 ? select(abs(mod(rg.w, 16).sub(5)).lessThan(0.5), rg2.w.negate(), select(abs(mod(rg.w, 16).sub(4)).lessThan(0.5), select(rg2.w.greaterThan(7), rg2.w, float(2)), select(abs(mod(rg.w, 16).sub(15)).lessThan(0.5), min(rg.y.div(80), 0.95).add(3), float(0)))) : float(0))), 'vFace'), N0 = normalize(face.xyz).toVar(), legged = step(2.99, face.w).mul(step(face.w, 3.99)).toVar(), skin0 = select(face.w.greaterThan(1.5), step(1e6, face.w), max(face.w, 0)).toVar(), lay = laidOn(P, N0), off = n.mul(0.137).toVar(), fine = lay(15, 15, off).toVar(), broad = lay(47, 47, off.mul(1.9)).toVar(), dull = own2.mul(1 - 0.75 * (o.glass || 0)), runs = lay(21, 27, off.mul(2.7)).a.mul(side).mul(dull).toVar(); // (dull: cut crystal hardly rusts or chips)
    const gate = float(o.coat === 1 ? 0.3 : o.furnace ? 0.4 : 1).mul(smoothstep(0.35, 0.55, broad.r.mul(0.5).add(ridge.mul(0.3)).add(edge0.mul(0.4)).add(n.mul(0.01)).sub(champ.mul(0.12).add(0.08))).mul(champ.mul(0.85).oneMinus())).toVar(); // (where paint comes off in broad shards: not everywhere, or the hull is blotched all over; on a war coat hardly anywhere: from ten metres off such shards were a camouflage of square pixels)
    const hit = smoothstep(0.42, 0.6, broad.g.add(ridge.mul(0.2)).add(edge0.mul(0.4)).add(n.mul(0.008)).add(team.mul(0.09)).sub(champ.mul(0.1).add(0.2))).mul(dull).toVar(), flake = max(smoothstep(0.55, 0.64, fine.b).mul(hit), smoothstep(0.56, 0.6, broad.b).mul(gate).mul(dull).mul(calm.mul(0.85).oneMinus())).toVar(), lip = smoothstep(0.46, 0.3, fine.b).mul(hit).toVar(), scratch = smoothstep(0.62, 0.8, lay(34, 6.5, off.mul(3.3), 1.5).r).mul(smoothstep(0.45, 0.6, broad.r)).mul(own2).mul(max(calm.mul(0.8), champ.mul(0.92)).oneMinus()).toVar(); // (a giant is kept clean: on plates that size a scratch was a row of white dashes)
    const gap = wise ? max(mix(gap0, smoothstep(0.025, 0.13, line.negate()).mul(own2), wise), smoothstep(-0.3, -0.85, bent).mul(0.75).mul(own2)).toVar() : gap0, edge = wise ? max(edge0.mul(wise.oneMinus()), smoothstep(0.5, 0.62, min(bent, driven.mul(-0.42).add(1)).mul(0.5).add(fine.g.mul(0.42)).add(broad.r.mul(0.12))).mul(smoothstep(0.2, 0.5, sky)).mul(calm.mul(0.5).oneMinus()).mul(gas.oneMinus()).mul(0.9).mul(own2)).toVar() : edge0; // (joints and proud edges as the mesh itself knows them)
    const under = smoothstep(0.6, 0.86, N0.y.negate()).mul(skin0).mul(own2).toVar(), B = Fn(() => { const b = vec4(0, 1, 0, 0).toVar(), f = far1.div(7.2).toVar(), k = float(under).toVar(); If(k.greaterThan(0.01), () => { b.assign(mix(b, belly(P.div(7.2), f), k)); }); return b; })().toVar(); // (f: how it changes from pixel to pixel is asked outside the branch)
    // its coat of paint for this war and this land (near.js): laid on before all that wears it
    const flat0 = mod(floor(fl.mul(1 / 32)), 2);
    if (o.coat && !o.glass) /* what flies */ { const kept = clamp(max(team, max(glow.add(heat), flat0)), 0, 1), look = { c: c0, kept, q: P.div(7.2), N: N0, n, land, broad, px: far1.div(7.2) }; if (o.coat === 2) c0 = mix(c0, sewn(look), step(3.5, land)).toVar(); else { const p = coat({ ...look, pale: !!o.pale, page: sharp.add(0.02).div(soft.add(0.02)), gap, worn: max(ridge, edge) }).toVar(); c0 = mix(c0, p.xyz, own2).toVar(); paint = p.w.mul(own2).toVar(); } }
    if (!o.glass) { const p = livery({ c: c0, page: mix(raw, vc.xyz, flat0), lit: sharp.add(0.02).div(soft.add(0.02)), kept: clamp(max(team, glow.add(heat)), 0, 1), plain: flat0, side: iC.xyz, q: P.div(7.2), N: N0, n, body: step(0.5, face.w), barrel: select(face.w.lessThan(-0.0005), face.w.negate(), float(-1)), leg: legged, link: tread ? tread.w : float(0), champ, broad, fine, sky: sky || float(1), gap, age: o.age, race: o.race }).toVar(); c0 = mix(c0, p.xyz, driven).toVar(); paint = mix(paint, p.w, driven).toVar(); c0 = mix(c0, mix(vec3(dot(c0, vec3(0.299, 0.587, 0.114))), c0, mix(float(0.78), float(0.84), step(iC.z, iC.x))).mul(0.46), team.mul(driven)).toVar(); } // (near.js: whose it is; its bright cloth and signs are old enamel, not a toy's)
    const sheet = o.glass ? null : plated(P.div(7.2), N0, far1.div(7.2), max(champ, own2.mul(0.62)).mul(smoothstep(0.3, 0.16, far1)).mul(max(smoothstep(0.34, 0.6, c0.b.div(max(c0.r, 0.01))), paint)).mul(skin0.mul(0.5).add(0.5))).toVar(); // (not on gilding, whose blue is low)
    const gilt0 = o.glass ? float(0) : mix(float(1), gilded({ q: P.div(7.2), N: N0, champ, broad, bend: bent || float(0) }), driven).toVar(), gild = o.glass ? null : brass({ c: c0, page: raw, soft: softC, own: clamp(float(1).sub(max(max(team, paint.mul(driven)), max(glow.add(heat), flat0))), 0, 1), N: N0, broad, fine, gap, worn: edge, sky: sky || float(1), bend: bent || float(0), calm, gilt: gilt0, deep: o.age === 5 && o.race !== 'orc' }).toVar(), roped = gild ? golden(raw, o.age === 5 && o.race !== 'orc').mul(own2).mul(team.oneMinus()).mul(paint.mul(driven).oneMinus()).toVar() : null; if (gild) c0 = mix(c0, gild.xyz, own2).toVar();
    if (gas) { const k = gas.mul(own2).toVar(); c0 = mix(c0, envelope({ c: c0, team, q: P.div(7.2), N: N0, n, broad, fine, runs }), k).toVar(); }
    // no sky gets into its joints, under its shoulders, between its legs: oil and soot lie there and it is dark (the pages have hardly any of that)
    if (sky) { const k = sky.add(broad.r.sub(0.5).mul(0.16)).toVar(); c0 = mix(c0, vec3(0.04, 0.033, 0.028).mul(broad.g.mul(0.8).add(0.6)), smoothstep(0.42, 0.14, k).mul(0.62).mul(own2)).mul(mix(float(1), mix(float(0.34), float(1.1), smoothstep(0.12, 0.74, k)), own2)).toVar(); }
    if (sheet) c0 = c0.mul(sheet.w.sub(0.5).mul(0.32).mul(own2).add(1)).mul(sheet.x.mul(0.62).oneMinus()).mul(sheet.y.mul(0.4).add(sheet.z.mul(0.22)).add(1));
    // Its owner's band over the turret, front to back between two lines of white, as tanks wear it for their own airmen: from above a side reads at thirty pixels. Worn like the rest of the paint
    // (machines.js: a turret's vertices say where its middle is, how wide it is and how high; a plane's hull how far its wings reach: there the band goes round each of them short of its tip)
    const tw = max(face.w.sub(8), 0).add(0.5).floor().toVar(), wing = step(1e6, tw).toVar(), half = max(mod(floor(tw.div(128)), 64).mul(wing.mul(0.75).add(0.25)), 0.5).toVar(), across0 = abs(P.z.sub(mod(tw, 128).div(2).sub(32))).div(half), across = mix(across0, abs(across0.sub(0.79)).mul(2.6), wing).toVar(), aw = far1.div(half).mul(wing.mul(1.1).add(0.7)).add(0.012).toVar();
    const top = smoothstep(0.5, 0.72, mix(N0.y, abs(N0.y), wing).add(abs(N0.x).mul(0.25))).mul(step(4, face.w)).mul(own2).toVar(), whole = smoothstep(0.3, 0.46, broad.r.mul(0.62).add(fine.r.mul(0.38))).mul(0.55).add(0.45).toVar(), wideB = mix(float(0.62), float(0.21), wing).toVar(), band = smoothstep(aw.negate(), aw, wideB.sub(across)).mul(top).toVar(), lines = smoothstep(aw.negate(), aw, wideB.add(0.06).sub(across)).mul(top).sub(band).clamp(0, 1).toVar(); // (2026-12-27: "tan tanks vanish on brown mush": the whole roof of a turret but its rim is in its side's fresh colour)
    const page0 = c0, team0 = team; if (rg2) { c0 = mix(mix(c0, iC.xyz.mul(driven.mul(-0.36).add(0.64)), band.mul(whole)), vec3(0.3, 0.285, 0.25), lines.mul(whole).mul(0.8)); team = max(team, band.mul(0.9)); }
    if (o.fleet && rg2) { const k = wing.mul(own2).toVar(), sprayed = planePaint({ c: page0, side: iC.xyz, team: team0, q: P.div(7.2), N: N0, span: across0, n, broad, fine, gap, px: far1.div(half) }).toVar(); c0 = mix(c0, sprayed.xyz, k).toVar(); team = mix(team, sprayed.w, k).toVar(); } // (a plane: aloft.js)
    c0 = mix(c0, c0.mul(pow(max(grey(c0), float(0.004)), float(-0.17))), own2.mul(driven.mul(0.8).oneMinus())); // (no paint is as dark as the pages have it: at dusk such a hull was a black hole in the picture)
    c0 = mix(c0, mix(vec3(0.17, 0.132, 0.105), c0, 0.3), under.mul(0.85)).mul(B.y).mul(B.w.mul(0.45).oneMinus()); // (its underside: undercoat, plates and ribs, oil along the shaft)
    c0 = mix(c0, mix(c0.mul(vec3(0.3, 0.27, 0.26)), vec3(0.17, 0.078, 0.034), smoothstep(0.42, 0.58, broad.r).mul(0.75)), runs.mul(0.62).mul(calm.mul(0.55).oneMinus())).mul(gap.mul(0.72).oneMinus()).mul(lip.mul(0.55).oneMinus()).mul(fine.r.sub(0.5).mul(0.12).mul(own2).add(1)); // (rust, oil, and the dark between plates)
    c0 = mix(c0, mix(vec3(0.2, 0.145, 0.105), vec3(0.085, 0.05, 0.036), driven), max(smoothstep(0.24, 0.4, speck).mul(0.35), max(smoothstep(0.51, 0.56, fine.b).mul(hit), smoothstep(0.51, 0.54, broad.b).mul(gate).mul(dull)).mul(0.85).mul(calm.mul(0.9).oneMinus())).mul(max(ridge, edge).oneMinus()).mul(own2).mul(max(paint, team).mul(driven).mul(champ.mul(0.1).add(0.82)).oneMinus())); // (undercoat round the chips; on a side's fresh paint only at its edges: spots all over were confetti)
    const worn = max(edge, ridge.mul(0.75)).toVar(), kept2 = max(paint, team).mul(driven).mul(champ.mul(0.1).add(0.86)).oneMinus().toVar(), chips = max(max(max(smoothstep(0.36, 0.5, speck).mul(n.mul(0.011).add(0.25)), worn.mul(0.95)).mul(team.mul(0.35).oneMinus()), max(flake.mul(smoothstep(0.35, 0.6, broad.r).mul(0.8).add(0.2)).mul(kept2), max(scratch.mul(0.22), B.z.mul(0.7)))), links.mul(smoothstep(0.18, 0.4, sharp)));
    G = grime({ enamel: max(paint, team).mul(driven), c: mix(c0, mix(vec3(0.5, 0.51, 0.54), vec3(0.2, 0.205, 0.217), driven).mul(l1(c0)), max(max(worn.mul(0.8), flake.mul(0.7).mul(kept2)), max(links.mul(0.6), scratch.mul(0.2))).mul(team.mul(driven).mul(0.55).oneMinus())), team, q: P.div(7.2), seed: n.div(32), mud: land.lessThan(0.5).select(v(0), land.lessThan(1.5).select(v(1), land.lessThan(2.5).select(v(2), land.lessThan(3.5).select(v(3), vec3(0))))), hurt: floor(w.div(160)).div(8), hull: true, calm, champ, bare: clamp(metal.mul(0.85).add(chips).add(gild ? gild.w.mul(0.92) : 0), 0, 1) });
    const blaze = o.furnace ? furnace(P.div(7.2), N0, far1.div(7.2), time).toVar() : null; // (what glows on the machines of the last Age is a fire behind a grate)
    let worked = mix(G.c, vec3(grey(G.c)).mul(vec3(1.04, 1, 0.94)), team.mul(broad.g.mul(0.24).add(0.04)).mul(own2).mul(champ.mul(0.6).oneMinus())).mul(broad.r.sub(0.5).mul(0.42).mul(own2).add(1)); worked = max(mix(vec3(grey(worked)), worked, own2.mul(champ.mul(0.1).add(0.14)).add(1)), 0); // (a side's paint has seen sun and rain: no toy's red)
    worked = worked.mul(mix(float(1), mix(float(0.6), float(1.1), smoothstep(0, 1.9, P.y.div(7.2))).mul(mix(float(0.55), float(1), smoothstep(-0.75, 0.05, normalWorldGeometry.y))).mul(mix(float(0.86), float(1.16), smoothstep(0.1, 0.8, normalWorldGeometry.y))), own2)); // (its foot stands in its own shade, and what hangs over is dark below)
    // snow lies on its deck in the snow, dust everywhere else: seen from above a hull is paler than the churned ground round it (2026-12-27: "tan tanks vanish on brown mush"). Not on its side's colours, nor on what glows
    { const lie = smoothstep(0.42, 0.9, normalWorldGeometry.y).mul(own2).mul(champ.mul(0.55).oneMinus()).mul(step(land, 3.5)).toVar(), cold = step(1.5, land).mul(step(land, 2.5)).toVar(), heap = smoothstep(0.42, 0.63, broad.g.mul(0.6).add(fine.r.mul(0.25)).add(gap.mul(0.16)).add(cold.mul(0.06)).add(n.mul(0.003))).toVar(); worked = mix(worked, mix(vec3(0.3, 0.262, 0.205), vec3(0.6, 0.645, 0.72), cold).mul(fine.g.mul(0.5).add(0.75)), lie.mul(heap).mul(mix(float(0.42), float(0.6), cold)).mul(team.mul(0.85).oneMinus()).mul(mix(float(1), smoothstep(0.5, 0.66, broad.g.mul(0.55).add(fine.g.mul(0.25)).add(gap.mul(0.4))).mul(0.62), paint.mul(driven)))); } // (on its paint only a thin, broken layer, in the corners first)
    if (rg2) worked = worked.mul(smoothstep(0.7, 0.96, face.w.negate()).mul(broad.r.mul(0.5).add(0.5)).mul(0.78).mul(own2).oneMinus()); // (powder has blackened the mouth of its gun)
    if (link) worked = worked.mul(mix(float(1), link.mul(0.8).add(0.2), tread.w.mul(own2))); // (the gaps between a track's links stay open under the mud)
    const landMud = land.lessThan(0.5).select(v(0), land.lessThan(1.5).select(v(1), land.lessThan(2.5).select(v(2), land.lessThan(3.5).select(v(3), vec3(0)))));
    const mire = mired({ c: worked, y: P.y.div(max(face.w.sub(3).mul(80), 1)), mud: landMud, broad, fine, sky: sky || float(1), proud: bent || float(0) }).toVar(), deepIn = mire.w.mul(legged).mul(own2).toVar(), clods = Fn(() => { const h = float(0).toVar(); If(deepIn.greaterThan(0.01), () => { h.assign(mx_noise_float(P.mul(0.6).add(n)).mul(0.34).add(mx_noise_float(P.mul(1.9).add(n.mul(1.7))).mul(0.1)).mul(deepIn)); // (a smooth noise: the small page, read this large, was a camouflage of squares)
      }); return h; })(); worked = mix(worked, mire.xyz, legged.mul(own2)); // (near.js: a giant is muddy to the knee)
    const hurt0 = floor(w.div(160)).div(8).toVar(), shot = riddled(P, hurt0, n, champ).mul(step(hurt0, 0.95)).mul(own2).mul(step(ch, 0.02)).toVar(); worked = mix(worked.mul(shot.y.mul(0.72).oneMinus()), vec3(0.008, 0.007, 0.006), shot.x);
    c0 = mix(c0, worked, clamp(glow.add(heat), 0, 1).oneMinus()).toVar();
    const grown = o.glass === 1 ? living({ page: mix(raw, vc.xyz, flat0), team, side: iC.xyz, q: P.div(7.2), n: n.div(32), up: P.y.div(14.4), px: far1.div(7.2), s: fine, wide: broad, line, edge: sharp.sub(sqrt(grey(texture(o.map, uv()).bias(float(1)).rgb))), now: time, whole: float(1), rooted: driven, crown: float(0) }) : null; if (grown) c0 = mix(c0, mix(grown.c, landMud, G.dirty.mul(0.8)), own2).toVar(); // (the elves' last machines are grown of crystal, like their champions: living.js)
    if (blaze) c0 = mix(c0, vec3(0.03, 0.022, 0.018), glow.mul(own2)).toVar();
    near = { grown, mire: deepIn, shot, brass: gild ? gild.w.mul(own2).mul(gilt0) : float(0), paint: max(paint, team).mul(driven).toVar(), roped: roped || float(0), blaze, aloft: step(3.5, land).mul(own2), own2, fine, sheen: smoothstep(0.75, 0.35, broad.g).mul(0.7).add(0.3), high: fine.r.mul(0.009).mul(smoothstep(0.1, 0.03, far1).mul(0.75).add(0.25)).sub(flake.mul(0.13).add(lip.mul(0.05)).mul(smoothstep(0.075, 0.03, far1))).mul(own2).add(sheet ? sheet.z.mul(0.2).sub(sheet.x.mul(0.16)) : 0).add(B.x.mul(7.2)).add(gild ? gild.w.mul(own2).mul(0.16).add(fine.r.mul(gild.w).mul(0.03)) : 0).add(clods.mul(0.9)).sub(shot.x.mul(0.3)).add(link ? link.mul(0.3).mul(tread.w).mul(own2) : 0), lit: worn, champ, out: null };
    const open = smoothstep(0.3, 0.62, ch).mul(own2).toVar(); // (its side torn open: near.js)
    near.out = burntHull({ on: ch, c: c0, side: iC.xyz, fine, broad, gap, worn, up: normalWorldGeometry.y, runs, heat: iC.w, q: P.div(7.2), N: N0, seed: n.div(32), big: champ, calm, px: far1.div(7.2), soil: landMud, cold: step(1.5, land).mul(step(land, 2.5)), keep: max(step(face.w, -0.0005), max(link ? tread.w.mul(0.8) : float(0), legged.mul(0.7))), cloth: gas || float(0), dead: open });
    const cut = near.out.cut.mul(step(0.02, open)).toVar(); near.high = near.high.mul(open.mul(0.6).oneMinus()); m.opacityNode = m.opacityNode.mul(cut.oneMinus()); // (holes one looks through, into the dark of its hold: the shell has an inner side)
    burnt = near.out.c.mul(mix(float(1), B.y.mul(1.25), under));
  }
  let c0s = c0;
  if (o.land) { // the face's own normal (from the screen-space slope, turned to face the camera), nudged by a noise so the snow's edge is ragged
    const pw = positionWorld, n0 = firm(normalize(cross(dFdx(pw), dFdy(pw))), vec3(0, 1, 0)), n = n0.mul(sign(dot(n0, cameraPosition.sub(pw))));
    const drift = mx_noise_float(pw.mul(0.33)).toVar(), up = n.y.add(drift.mul(0.24)), small = smoothstep(0.02, 0.06, iB.w.sub(0.8).abs()).oneMinus(); // (small: a cart, a trough, a carcass, world.js snowy: it wears its snow in patches. Whole under it they lay there like white slugs, 2026-12-27)
    c0s = mix(c0, mix(vec3(0.8, 0.835, 0.87), vec3(0.6, 0.64, 0.69), small), iB.w.mul(smoothstep(0.34, 0.7, up)).mul(mix(float(1), smoothstep(-0.02, 0.3, drift.add(n.y.mul(0.1))), small)));
  }
  if (o.unit) c0s = unitPaint(c0s, iC.xyz, ch, near && !o.glass ? mix(warPaint(), paint.mul(smoothstep(0.1, 0.8, normalWorld.y)).mul(0.3), near.own2.mul(near.aloft.oneMinus())) : warPaint()); // (a hull in its side's own steel needs no bands of it: only a little purer from afar)
  const aged = o.wear ? wear({ c: c0s, team, ch, iA, roof: iB.z, map: o.skin ? null : o.map, o: o.wear === true ? {} : o.wear }) : null; // (o.wear: buildings, patina.js; a house's scans are no page: walls.js)
  const gone = burnt ? smoothstep(0.1, 0.7, ch).toVar() : ch, c1 = aged ? aged.burnt : mix(c0s, burnt || c0s.mul(0.16).add(vec3(0.012, 0.01, 0.008)), gone); // (a wreck keeps none of the paint it lived in)
  const seen = seenAt(positionWorld);
  // o.gem: what glows is cut crystal, and shines deep in its own colour or its owner's (gemLight); else it glares, as embers and lamps do
  const own = o.solid && o.gem ? c1.mul(float(1).sub(glow.mul(0.5))) : c1;
  m.colorNode = fogged(o.solid && !o.thin ? select(frontFacing, own, c1.mul(0.2)) : own, seen);
  m.emissiveNode = (o.gem ? gemLight(c0, dot(c0, vec3(0.299, 0.587, 0.114))).mul(glow.mul(1.5)).mul(gemDeep()).add(base.mul(heat.mul(1.6))) : near && near.blaze ? mix(base.mul(glow.mul(2.6)), near.blaze.mul(glow), near.own2).add(base.mul(heat.mul(1.6))) : base.mul(glow.mul(2.6).add(heat.mul(1.6)))).mul(float(1).sub(ch)).mul(seen.mul(0.7).add(0.3)).add(near ? mix(c0.mul(2).add(vec3(0.1, 0.085, 0.07)), c0.mul(0.9).add(vec3(0.014, 0.012, 0.01)), near.own2.mul(near.aloft.oneMinus())).mul(iC.w.mul(step(0.1, ch).oneMinus())) : c0.mul(2).add(vec3(0.1, 0.085, 0.07)).mul(iC.w)).add(near ? select(frontFacing, near.out.glow, near.out.inside).mul(smoothstep(0.3, 0.7, ch)).mul(AIR.lit.mul(0.6).add(0.4)) : vec3(0, 0, 0)).add(o.unit ? unitEdge(iC.xyz, ch).mul(seen) : vec3(0, 0, 0)); // a blow taken: it flashes brighter in its own colours (never a white ghost; a tank or a giant, which is hit all the time, stood there cream white, so it flashes little)
  if (o.glass) m.emissiveNode = m.emissiveNode.add((near && near.grown ? near.grown.glow : glassLight(o.glass * 0.4, c0, lum, up, team, iC.xyz, o.unit && o.map ? iC.xyz : null)).mul(float(1).sub(ch)).mul(seen.mul(0.7).add(0.3)));
  if (near && GLOW.at) { // (metal mirrors a fire, paint takes its light, an edge that is turned to it burns)
    const nW = normalWorld, eye = normalize(cameraPosition.sub(positionWorld)), turned = float(1).sub(clamp(dot(nW, eye), 0, 1)).toVar(), day = lumOf(SUN.col.add(skyLight(vec3(0, 1, 0)).mul(0.35)));
    const by0 = fireBeside(nW, near.champ, near.aloft).toVar(), by = mix(by0, vec3(0.86, 1, 1.18).mul(lumOf(by0)), max(smoothstep(0.015, 0.16, c0s.b.sub(c0s.r)).mul(0.85), step(iC.x, iC.z).mul(near.own2).mul(near.aloft.oneMinus()).mul(0.62))).toVar(); // (orange light on a blue airship added up to pink, no side's colour: blue paint takes a fire's brightness, not its hue; and the steel rims of a blue giant shone like gold)
    m.emissiveNode = m.emissiveNode.add(by.mul(c0s.mul(1.15).add(vec3(0.05, 0.042, 0.034).mul(near.brass.mul(1.6).add(0.5)).mul(near.paint.mul(-0.75).add(1))).add(vec3(0.16, 0.13, 0.1).mul(turned.mul(turned)))).mul(day).mul(gone.oneMinus()).mul(near.own2).mul(sky ? sky.mul(0.8).add(0.3) : 1))
      .add(vec3(1.5, 0.3, 0.03).mul(near.shot.z).mul(sin(time.mul(5.3).add(positionWorld.x)).mul(0.25).add(0.75)));
  }
  if (aged) m.emissiveNode = m.emissiveNode.add(aged.ember.mul(seen));
  if (near) { // what flies farther off than the fight pales in the air between (2026-12-27: "aircraft overlap into one heap")
    const air = max(smoothstep(1.02, 1.75, length(cameraPosition.sub(positionWorld)).div(max(U.eye, 1))).mul(step(1, U.eye)).mul(0.4), stepBack(positionWorld, cameraPosition).mul(smoothstep(28, 44, positionWorld.y)).mul(0.52)).mul(near.aloft).mul(gone.oneMinus()).toVar(); // (... and so does what is not the one that leads: aloft.js)
    m.colorNode = m.colorNode.mul(air.oneMinus()); m.emissiveNode = m.emissiveNode.mul(air.oneMinus()).add(skyLight(vec3(0, 1, 0)).mul(air).mul(0.42));
  }
  m.roughnessNode = float(0.9).sub(metal.mul(0.42)).add(aged ? aged.rough : 0).mul(1 - 0.7 * (o.glass || 0));
  m.metalnessNode = metal.mul(0.55);
  if (o.relief || (broken && o.normals)) m.normalNode = reliefNormal(o.relief ? texture(o.relief) : null, float(o.plates ? 0.08 : 0.04), float(o.plates ? 0.36 : 0.2), broken && broken.yz);
  if (aged) m.normalNode = normalize(mix(m.normalNode || normalView, normalView, aged.even).add(aged.bend)); // (its own stones, tiles and planks: patina.js)
  if (G) {
    m.sober = !o.glass; m.steel = mix(G.steel.mul(near.mire.oneMinus()).mul(near.aloft.mul(0.32).add(0.68)), near.out.steel, gone); /* (dull: polished plate under a noon sky was cream) */ m.side = iC.xyz; m.hero = max(near.champ, leads(positionWorld).mul(near.aloft)); m.lip = near.lit.mul(gone.mul(0.25).oneMinus()); m.roughnessNode = mix(mix(mix(m.roughnessNode, float(0.92), near.mire.mul(0.8)), min(G.rough, 0.58).add(near.fine.r.sub(0.5).mul(0.24)), o.glass ? 0 : 0.85), near.out.steel.mul(-0.4).add(0.94), gone); m.edge = mix(float(0.95), float(0.24), gone); m.drinks = 0.6; m.sheen = 0.55; m.coat = gone.oneMinus().mul(G.dirty.mul(0.85).oneMinus()).mul(near.sheen);
    if (near.grown) m.roughnessNode = mix(near.grown.rough, m.roughnessNode, gone);
    const flatly = near.roped.mul(0.9).oneMinus(); m.normalNode = normalize(bumped(near.high, normalize(paintRelief(texture(o.map), o.uv || uv(), m.normalNode ? normalize(mix(normalView, m.normalNode, flatly)) : normalView, flatly.mul(0.4))), iB.x).add(G.bend));
  }
  return m;
}

// ---------------------------------------------------------------- pools
export const STRIDE = 20; // numbers a copy (Pool.put)
export const SQUASH = 1e7; // a copy squashed to q of its height: SQUASH * q in the place of its build cut (a building's never gets near it)
export class Pool {
  // geo from Kit.geometry(); mat from rigMaterial(); o.cap first size, o.shadow casts shadows
  constructor(scene, geo, mat, o = {}) {
    this.scene = scene; this.src = geo; this.mat = mat; this.o = o; this.n = 0; this.cap = 0; this.dirty = true;
    this.a = null; this.sorted = false; this.fresh = true; this.view = -1; this.eye = this.sun = this.was = 0; // (see sortPools below)
    if (!geo.boundingSphere) geo.computeBoundingSphere(); this.R = (geo.boundingSphere.center.length() + geo.boundingSphere.radius) * 1.15 + 2; LIVE.add(this);
    this.top = geo.userData.top || 10; this.tris = geo.userData.tris || 0;
    this._alloc(o.cap || 16);
  }
  _alloc(cap) {
    const arr = new Float32Array(cap * STRIDE);
    if (this.a) arr.set(this.a.subarray(0, Math.min(this.a.length, arr.length)));
    const buf = new THREE.InstancedInterleavedBuffer(this.sorted ? new Float32Array(cap * STRIDE) : arr, STRIDE); buf.setUsage(THREE.StreamDrawUsage);
    const g = new THREE.InstancedBufferGeometry();
    for (const k of this.src.userData.attrs || ['position', 'vcol', 'rig']) g.setAttribute(k, this.src.attributes[k]);
    if (this.src.index) g.setIndex(this.src.index);
    g.setAttribute('iA', new THREE.InterleavedBufferAttribute(buf, 4, 0));
    g.setAttribute('iB', new THREE.InterleavedBufferAttribute(buf, 4, 4));
    g.setAttribute('iC', new THREE.InterleavedBufferAttribute(buf, 4, 8));
    g.setAttribute('iD', new THREE.InterleavedBufferAttribute(buf, 4, 12));
    g.setAttribute('iE', new THREE.InterleavedBufferAttribute(buf, 4, 16));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    g.instanceCount = 0;
    if (this.mesh) { const old = this.mesh.geometry; this.mesh.geometry = g; old.dispose(); }
    else {
      this.mesh = new THREE.Mesh(g, this.mat);
      this.mesh.frustumCulled = this.mesh.matrixAutoUpdate = false; this.mesh.steady = true; // (steady: it stands at the origin for good, again.js)
      this.mesh.castShadow = this.o.shadow !== false; this.mesh.receiveShadow = this.o.receive !== false;
      if (this.o.order != null) this.mesh.renderOrder = this.o.order;
      this.scene.add(this.mesh);
    }
    this.buf = buf; this.a = arr; this.cap = cap; this.fresh = true; this.pick = new Uint32Array(cap);
  }
  begin() { this.n = 0; }
  // x y z yaw | scale phase move act | r g b flash | aux fall char cut (or 1e5 times its stretch) | pitch, a blown-off turret's lift, tumble, aside
  // also: more pools drawn with every copy of this one, in its frame (a shore building's quay, pier and moored ship: view.js)
  put(x, y, z, yaw, s, ph, mv, act, r, g, b, fl, aux, fall, char, cut, pitch = 0, tLift = 0, tTurn = 0, tSide = 0) {
    if (this.also) for (const p of this.also) p.put(x, y, z, yaw, s, ph, mv, act, r, g, b, fl, aux, fall, char, cut, pitch, tLift, tTurn, tSide);
    if (this.n >= this.cap) this._alloc(Math.ceil(this.cap * 1.6) + 8);
    const a = this.a, i = this.n++ * STRIDE;
    a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = yaw;
    a[i + 4] = s; a[i + 5] = ph; a[i + 6] = mv; a[i + 7] = act;
    a[i + 8] = r; a[i + 9] = g; a[i + 10] = b; a[i + 11] = fl;
    a[i + 12] = aux; a[i + 13] = fall; a[i + 14] = char; a[i + 15] = cut;
    a[i + 16] = pitch; a[i + 17] = tLift; a[i + 18] = tTurn; a[i + 19] = tSide;
    this.dirty = true;
    return i;
  }
  // a still copy: position, yaw, scale, tint (for scenery)
  still(x, y, z, yaw, s = 1, fall = 0, char = 0) { return this.put(x, y, z, yaw, s, 0, 0, 0, 1, 1, 1, 0, 0, fall, char, 1e5); }
  end() {
    if (this.sorted) { if (this.dirty || this.n !== this.was) { this.fresh = true; this.was = this.n; this.dirty = false; } return; }
    const g = this.mesh.geometry;
    g.instanceCount = this.n; this.mesh.visible = this.n > 0;
    if (this.n && this.dirty) { this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, this.n * STRIDE); this.buf.needsUpdate = true; }
    this.dirty = false;
  }
  // copy i was changed in place (wreckables.js: scenery a blast broke): only its numbers go to the card, not the whole pool
  touch(i) { if (this.sorted) this.fresh = true; else if (i < this.n) { this.buf.addUpdateRange(i * STRIDE, STRIDE); this.buf.needsUpdate = true; } }
  // which copies this frame's picture needs (`view`: the number of the view). They are handed to the card only if they are others, or
  // have changed, since the last time
  sort(view) {
    if (!this.sorted) { this.sorted = true; this.a = this.a.slice(); this.fresh = true; }
    if (!this.fresh && this.view === view) return;
    const a = this.a, n = this.n, pick = this.pick, cast = this.mesh.castShadow, X = SHADE.x.value, Y = SHADE.y.value, S = SHADE.size.value, lx = VIEW.sun.x, ly = VIEW.sun.y, lz = VIEW.sun.z; let m = 0, late = 0, same = !this.fresh;
    for (let i = 0, o = 0; i < n; i++, o += STRIDE) {
      const x = a[o], y = a[o + 1], z = a[o + 2], r = this.R * a[o + 4]; let k = 0, t = 0;
      while (k < 20 && P[k] * x + P[k + 1] * y + P[k + 2] * z + P[k + 3] >= -r) k += 4;
      if (k < 20) { // outside. Does its shadow fall into the picture? (the way from it along the light down to the lowest ground)
        if (!cast) continue;
        if (Math.abs(X.x * x + X.y * y + X.z * z + X.w - 0.5) > 0.5 + r / S.x || Math.abs(Y.x * x + Y.y * y + Y.z * z + Y.w - 0.5) > 0.5 + r / S.y) continue;
        t = Math.max(0, y + r - VIEW.low) / ly; const ex = x - lx * t, ey = y - ly * t, ez = z - lz * t;
        for (k = 0; k < 20; k += 4) if (P[k] * x + P[k + 1] * y + P[k + 2] * z + P[k + 3] < -r && P[k] * ex + P[k + 1] * ey + P[k + 2] * ez + P[k + 3] < -r) break;
        if (k === 20) { if (late === LATE.length) { const b = new Uint32Array(late * 2); b.set(LATE); LATE = b; } LATE[late++] = i; }
        continue;
      }
      if (pick[m] !== i) { same = false; pick[m] = i; } m++;
    }
    if (m !== this.eye || m + late !== this.sun) same = false;
    for (let i = 0; i < late; i++) if (pick[m + i] !== LATE[i]) { same = false; pick[m + i] = LATE[i]; }
    this.eye = m; this.sun = m + late; this.view = view; this.fresh = false; if (same || !this.sun) return;
    const b = this.buf.array; for (let i = 0, w = 0; i < this.sun; i++) for (let o = pick[i] * STRIDE, e = o + STRIDE; o < e;) b[w++] = a[o++];
    this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, this.sun * STRIDE); this.buf.needsUpdate = true;
  }
  dispose() { LIVE.delete(this); this.scene.remove(this.mesh); this.mesh.geometry.dispose(); }
}

// ---- what is in the picture. A battle fills a tenth of the field, yet every tree on it was drawn, once for the picture and once for
// the sun's shadows: 3.5 million triangles, most of them out of view. So the battle's stage has every pool sort its copies each
// frame: first those in the picture, after them those outside it whose shadow falls into it, and nothing else goes to the card.
// (The model boards don't ask for it: there a pool draws all it has.)
export const LIVE = new Set(); // (every pool there is)
const P = new Float64Array(20), VIEW = { no: 0, low: 0, sun: new THREE.Vector3(0, 1, 0), was: new THREE.Matrix4(), M: new THREE.Matrix4() }; let LATE = new Uint32Array(1024);
// low: the lowest ground in view (px), L: toward the sun
export function sortPools(camera, L, low) {
  const M = VIEW.M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), e = M.elements;
  if (!M.equals(VIEW.was) || VIEW.sun.distanceToSquared(L) > 1e-5 || VIEW.low !== low) {
    VIEW.no++; VIEW.was.copy(M); VIEW.sun.copy(L); VIEW.sun.y = Math.max(0.12, L.y); VIEW.low = low;
    // the picture's four sides and the eye's own plane, as (normal, distance)
    for (let k = 0; k < 5; k++) { const c = k >> 1, s = k & 1 ? -1 : 1, q = k < 4 ? s : 0, x = e[3] + q * e[c], y = e[7] + q * e[4 + c], z = e[11] + q * e[8 + c], w = e[15] + q * e[12 + c], l = Math.hypot(x, y, z) || 1; P[k * 4] = x / l; P[k * 4 + 1] = y / l; P[k * 4 + 2] = z / l; P[k * 4 + 3] = w / l; }
  }
  for (const p of LIVE) p.sort(VIEW.no);
}
// before a pass: how many copies it draws, for the picture or for the sun's shadow map (stage.js holds a mesh in view while it gets
// its shaders ready, with no copies)
export function showPools(sun) { for (const p of LIVE) if (p.sorted) { const n = sun ? p.sun : p.eye; p.mesh.geometry.instanceCount = n; p.mesh.visible = n > 0 || !!p.mesh.held; } }

// A model that has just arrived takes the place of its simple stand-in only when the card can draw it: its shaders are made ready
// first, on a pool with nothing in it (stage.js quietStarts sets WARM.mesh). Before, everything of its kind on the field was gone
// for as long as that took. `mats`: [geometry, material] each. It never waits long: a page in the background draws no frames.
export const WARM = { mesh: null };
export function warmUp(mats) {
  if (!WARM.mesh || !mats.length) return Promise.resolve();
  return Promise.race([Promise.all(mats.map(([geo, mat]) => WARM.mesh(sc => new Pool(sc, geo, mat, { cap: 1 }).mesh))), new Promise(ok => setTimeout(ok, 3000))]);
}

// A family of pools: one per model key, made on first use. get(key, build) -> Pool (build() returns {geo, mat?, o?}).
export class Pools {
  constructor(scene, mat, o = {}) { this.scene = scene; this.mat = mat; this.o = o; this.map = new Map(); this.list = []; this.of = new Map(); }
  get(key, build) {
    let p = this.map.get(key);
    if (!p) { const r = build(); p = new Pool(this.scene, r.geo || r, r.mat || this.mat, Object.assign({}, this.o, r.o)); p.key = p.mesh.name = key; this.map.set(key, p); this.list.push(p); }
    return p;
  }
  // the same by the thing there is one of (a model, a size), for what is asked for with every copy of every picture: putting a key together and
  // looking that up took longer than all the rest. had(it) || keep(it, key, build)
  had(it) { return this.of.get(it); }
  keep(it, key, build) { const p = this.get(key, build); this.of.set(it, p); return p; }
  begin() { for (const p of this.list) p.begin(); }
  end() { for (const p of this.list) p.end(); }
  stats() { let draws = 0, inst = 0, tris = 0; for (const p of this.list) if (p.n) { draws++; inst += p.n; tris += p.n * p.tris; } return { draws, inst, tris }; }
  clear() { for (const p of this.list) p.dispose(); this.map.clear(); this.of.clear(); this.list = []; }
}
