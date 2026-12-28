// Empires Front 3D view: how things are lit in the battle (GEP 2026-12-26: "soft shadows ... as realistic as possible").
//   - LitMaterial: the material of everything solid. It works out the light of the sun (sky.js), of the whole sky and of the ground
//     round about, a soft shine, light coming through leaves, and the flash of explosions. It writes how bright a spot is when the sun
//     reaches it and, beside that, what share of it is sunlight: the shadows, the shade in corners and the fog are laid over the
//     finished picture afterwards (finish.js), once for every pixel you see instead of once for every triangle under it.
//   - the sun's shadow map: a box drawn close round what the camera sees, so every one of its texels is used, whatever the zoom.
// On the model boards (gallery.js, review.js) LitMaterial is three.js's ordinary standard material.
import * as THREE from 'three/webgpu';
import { Fn, If, Loop, abs, cameraPosition, clamp, diffuseColor, dot, emissive, exp, float, fwidth, int, ivec2, length, max, min, mix, normalWorld, normalWorldGeometry, normalize, positionWorld, pow, renderGroup, select, smoothstep, step, texture, uniform, uniformArray, vec3, vec4, vogelDiskSample, varying } from 'three/tsl';
import { V, inBattle } from './frame.js';
import { SUN, skyNode } from './sky.js';
import { HITS, burstsAt, ringsAt } from './drops.js';
import { fightAt, throughClouds } from './front.js';
import { AIR } from './air.js';

const all = (v, t) => uniform(v, t).setGroup(renderGroup);
export const lumOf = c => dot(c, vec3(0.2126, 0.7152, 0.0722));

// ---------------------------------------------------------------- light
// from the whole sky and the ground, on a white surface that faces n
export const skyLight = n => {
  const h = SUN.sh, x = n.x, y = n.y, z = n.z;
  return max(h[0].add(h[1].mul(y)).add(h[2].mul(z)).add(h[3].mul(x)).add(h[4].mul(x.mul(y))).add(h[5].mul(y.mul(z))).add(h[6].mul(z.mul(z).mul(3).sub(1))).add(h[7].mul(x.mul(z))).add(h[8].mul(x.mul(x).sub(y.mul(y)))), vec3(0));
};
// explosions: lamps that burn for a moment (fx.js). Everything near one is lit by it, with no shadows
const LAMPS = 8;
export const LAMP = { n: all(0, 'int'), at: Array.from({ length: LAMPS }, () => new THREE.Vector4(0, -1e5, 0, 1)), hue: Array.from({ length: LAMPS }, () => new THREE.Vector4()), max: LAMPS };
const lampAt = uniformArray(LAMP.at, 'vec4').setGroup(renderGroup), lampHue = uniformArray(LAMP.hue, 'vec4').setGroup(renderGroup);
export const lampLight = Fn(([p, n]) => {
  const out = vec3(0).toVar();
  If(LAMP.n.greaterThan(int(0)), () => {
    Loop({ start: int(0), end: LAMP.n, type: 'int', condition: '<' }, ({ i }) => {
      const a = lampAt.element(i), d = a.xyz.sub(p), q = dot(d, d), k = clamp(float(1).sub(q.div(a.w.mul(a.w))), 0, 1); // (nothing past its reach)
      out.addAssign(lampHue.element(i).xyz.mul(k.mul(k)).mul(dot(n, d).div(q.add(60).sqrt()).mul(0.9).add(0.1).max(0)).div(q.mul(0.004).add(1)));
    });
  });
  return out;
});
// ... and on whoever stands there: a fire lights him from where it burns, low and from the side, so it draws his edge and leaves his front its own colour; and it closes in, or right beside a fire a blue hull was cream from bow to stern
const lampOn = Fn(([p, n]) => {
  const out = vec3(0).toVar();
  If(LAMP.n.greaterThan(int(0)), () => {
    Loop({ start: int(0), end: LAMP.n, type: 'int', condition: '<' }, ({ i }) => {
      const a = lampAt.element(i), d = a.xyz.sub(p).mul(vec3(1, 0.36, 1)), q = dot(d, d), k = clamp(float(1).sub(q.div(a.w.mul(a.w))), 0, 1);
      out.addAssign(lampHue.element(i).xyz.mul(k.mul(k)).mul(dot(n, d).div(q.add(60).sqrt()).mul(0.95).add(0.05).max(0)).div(q.mul(0.004).add(1)));
    });
  });
  return out.div(lumOf(out).mul(1.5).add(1));
});

// A flat face's normal comes from how the place changes from pixel to pixel. On a sliver seen edge on (a splinter, a blade of grass) that is
// no number at all (NaN), and one such pixel, spread by the glow, stood in the battle as a black square. There it is `other` instead
export const firm = (n, other) => Fn(() => { const v = vec3(n).toVar(); return select(dot(v, v).greaterThan(0.5), v, other); })();

// ---------------------------------------------------------------- units: lit like the actors of a film
// A soldier 40 pixels tall under a true sun is a patch of cloth on a patch of grass: half of him lies in his neighbours' shadow, and where two
// stand close they melt into one lump ("the battle vanishes when you squint", 2026-12-26). So whoever fights has lights of his own that no shadow
// takes from him, all of them in the colours of the hour and the more the further off he is (far: 0 close up .. 1 from where a battle is watched):
//   key    from the sun's side, brought half round to the eye and a little to the right: one side of every figure is lit, the other is not
//   shade  the side away from it: less of the sky's light, and cooler
//   rim    light along the edge that is turned to the sun, a sharp hair line close up, a broad bright edge from afar; the sky's along the top
//   fire   the light of fires and blasts near him (LAMP, and GLOW: the map of hearth.js, that view.js hands over), from the side they burn on
//   lift   how much brighter than his paint a living man is seen from afar
//   kick   the sky's light from behind on the edge away from the sun, with a breath of his side's colour in it (LitMaterial.side): blue and red read in a brown field
// The dead have none of these: they lie in the light of the day like the ground does. hero (0 .. 1): a champion, a giant: more key, richer colours
// (view.js sets key, rim and kick by the hour: actorsAt)
export const ACTOR = { key: all(0.6), shade: all(0.5), rim: all(1.05), sky: all(0.55), kick: all(1), fire: all(1), lift: all(0.52) }, GLOW = { at: null, on: null };

// ---------------------------------------------------------------- the land under them
// "Units, wrecks, craters and bushes share size, contrast and brown; the armies vanish. Calm and darken the ground a third" (round 10). So where armies stand, whatever is not one of them steps back:
// its lights close in, its shade stays, and a little of its colour goes. The land beside the fight keeps its own look. x: how far, y: how much of its colour it gives up; a material's `quiet`, 0 .. 1: how much of that it takes
export const QUIET = all(new THREE.Vector2(0.7, 0.42));

// ---------------------------------------------------------------- the same light at a corner
// Tufts of grass lie ten deep over each other, and a card of them is a few pixels high: worked out in every pixel of every card the light cost a fast graphics card more than all the rest of the picture (GEP's card, 2026-12-27).
// So it is worked out where the card's corners stand, in the vertex shader, by the same rules as in LitMaterial below, and a pixel only looks up its picture. at: the place, n: which way it faces, leaf, drinks, quiet: as there;
// -> of a colour c: vec4(c as it looks in this light, the share of the sun in it: what LitMaterial.baked wants)
export const cornerLight = (at, n, leaf, { rough = 0.92, drinks = 0.3, quiet = 1, tint = vec3(1.25, 1.18, 0.5) } = {}) => {
  const L = SUN.dir, up = vec3(0, 1, 0), eye = normalize(V.eye.sub(at)).toVar(), facing = dot(n, L).toVar(), wet = SUN.wet.mul(clamp(n.y.mul(1.3).add(0.45), 0, 1)).mul(drinks).mul(0.52).oneMinus().toVar(), a = rough * rough, a2 = a * a, nh = max(dot(n, normalize(L.add(eye))), 0), lh = max(dot(L, normalize(L.add(eye))), 0), d = nh.mul(nh).mul(a2 - 1).add(1);
  const nl = mix(max(facing, 0), clamp(facing.add(0.7).div(1.7), 0, 1), leaf).toVar(), thru = max(facing.negate(), 0).mul(0.45).add(pow(clamp(dot(eye, L).negate(), 0, 1), 3).mul(0.5)).mul(leaf), low = skyLight(up).toVar(), lamps = lampLight(at, n).toVar(), day = SUN.col.mul(SUN.flash).toVar();
  const s1 = day.mul(tint.mul(thru).add(nl)).mul(wet).toVar(), s0 = day.mul(nl).mul(min(float(a2).div(d.mul(d).mul(max(lh.mul(lh), 0.1)).mul(a * 4 + 2)), 12)).mul(0.04).toVar(), r1 = skyLight(normalize(mix(n, up, leaf.mul(0.7)))).mul(SUN.flash).add(lamps).mul(wet).toVar(), r0 = skyLight(eye.negate().reflect(n)).mul(SUN.flash).mul((1 - 0.6 * rough) * 0.04 * 1.15).add(lamps.mul(0.02)).toVar();
  const k = fightAt(at.xz).mul(quiet).toVar(), usual = clamp(lumOf(SUN.col).mul(0.66).add(lumOf(low).mul(0.9)), 0.3, 1.05).mul(SUN.flash).mul(0.17).toVar();
  return c => { const sun = c.mul(s1).add(s0).toVar(), both = sun.add(c.mul(r1).add(r0)).toVar(), l = lumOf(both).toVar(); return vec4(mix(both, vec3(l), k.mul(QUIET.y)).div(k.mul(QUIET.x).mul(min(l.div(usual), 5)).add(1)), lumOf(sun).div(max(l, 1e-5))); };
};

// ---------------------------------------------------------------- the material
export class LitMaterial extends THREE.MeshStandardNodeMaterial {
  static get type() { return 'LitMaterial'; }
  constructor(o) { super(o); this.leaf = this.thru = this.relief = this.film = this.soaked = this.steel = this.coat = this.flesh = this.side = this.hero = this.lip = this.baked = null; this.sober = false; this.quiet = 1; this.edge = 0; this.drinks = 0.3; this.sheen = 0.22; } // (baked: its colours are lit already, at the corners: the sun's share of them, a node (cornerLight); sober: its greys never turn violet; side: a unit's owner's colour, hero: 0 .. 1, how much of a champion it is, lip: 0 .. 1, an edge of a hull that catches the light, nodes; steel: how much of it is bare metal, a node, 0 .. 1; flesh: how far the light creeps round into its shaded side, each colour by itself, a vec3: skin, whose red goes furthest; coat: how much of it wears a coat of paint that mirrors the sky where it is seen aslant, 0 .. 1, a node; edge: how much a unit stands out: light along its sunny edge, its shaded side darker and cooler; soaked: how wet it is by itself, 0 .. 1, a node: a shore; drinks, sheen: how much darker and how much smoother rain makes it, 0 .. 1; film: how much water stands on it, 0 .. 1, a node; leaf: a number or a node, 0 .. 1: how much sunlight shines through: leaves, grass, cloth; thru: what colour that light takes on (leaves: a yellow green); relief: how steep the ground is besides, along x and z)
  setupVariants(builder) { if (!inBattle(builder)) super.setupVariants(builder); }
  setupNormal(builder) { const n = super.setupNormal(builder); return inBattle(builder) ? firm(n, vec3(0, 0, 1)) : n; }
  setupLighting(builder) {
    if (!inBattle(builder)) return super.setupLighting(builder);
    if (this.baked != null) { this._share = float(this.baked); return diffuseColor.rgb; } // (its colours come lit already: cornerLight)
    const lit = Fn(() => {
      const film = this.film != null ? float(this.film).toVar() : null, bumps = this.relief && film ? this.relief.mul(film.oneMinus()) : this.relief;
      const n = firm(this.relief ? normalize(normalWorld.sub(vec3(bumps.x, 0, bumps.y))) : normalWorld, vec3(0, 1, 0)).toVar(), pw = positionWorld, eye = normalize(cameraPosition.sub(pw)).toVar(), L = SUN.dir;
      const unit = !!this.edge, big = unit && this.hero != null ? float(this.hero).toVar() : null, far = unit ? smoothstep(100, 380, length(cameraPosition.sub(pw))).mul(big ? big.mul(0.65).oneMinus() : 1).toVar() : null, form = unit ? firm(normalWorldGeometry, vec3(0, 1, 0)).toVar() : null; if (unit) n.assign(normalize(mix(n, form, far.mul(0.68)))); // (form: his broad shape, without buckles and folds; big: a giant or a champion is large enough to keep his own from afar, and needs no lift)
      if (film) If(film.mul(HITS).greaterThan(0.01), () => { const r = ringsAt(pw.xz).mul(film).mul(0.5).toVar(); n.assign(normalize(n.sub(vec3(r.x, 0, r.y)))); }); // (drops ring on a puddle)
      // rain: what is wet is darker and smoother. What faces down stays dry
      const wet = (this.soaked != null ? max(SUN.wet, this.soaked) : SUN.wet).mul(clamp(n.y.mul(1.3).add(0.45), 0, 1)).toVar(), dry = diffuseColor.rgb.mul(wet.mul(float(this.drinks)).mul(0.52).oneMinus()), base = (film ? dry.mul(film.mul(0.5).oneMinus()) : dry).toVar(), fine = this.edge ? smoothstep(0.4, 1.3, length(fwidth(normalWorldGeometry))).toVar() : null, steel = this.steel != null ? float(this.steel).mul(fine ? fine.mul(0.25).oneMinus() : 1).toVar() : null, metal = steel ? steel.mul(0.8) : this.metalnessNode ? float(this.metalnessNode) : float(this.metalness), rough = clamp(this.roughnessNode ? float(this.roughnessNode) : float(this.roughness), 0.2, 1).toVar(); rough.mulAssign(wet.mul(float(this.sheen)).oneMinus()); if (fine) rough.assign(min(rough.add(fine.mul(0.35)), 1)); if (unit) rough.assign(mix(rough, max(rough, 0.55), far.mul(0.75))); /* (from afar steel has one broad sheen, not a sparkle on every rivet) */ if (film) rough.assign(mix(rough, float(0.1), film));
      if (unit) { const up = smoothstep(0.25, 0.7, float(this.edge)).mul(far.mul(0.8).add(0.2)).mul(ACTOR.lift).mul(smoothstep(0.2, 0.6, lumOf(base)).mul(0.8).oneMinus()).toVar(); base.assign(max(mix(vec3(lumOf(base)), base, up.mul(0.25).add(1)), vec3(0)).mul(up.add(1)).min(0.92)); } // (from where a battle is watched he wears his colours a little brighter and fuller than the land: a hundred men on rich ground were lost in it; what is pale already stays as it is, or a cream hull turns to chalk)
      const flat = base.mul(metal.oneMinus()).toVar(), f0 = mix(vec3(0.04), steel ? base.mul(1.3).add(0.05).mul(unit ? vec3(0.9, 0.98, 1.1) : 1) : base, metal).toVar();
      const leaf = this.leaf != null ? float(this.leaf).toVar() : null, facing = dot(n, L).toVar();
      // (a leaf, a blade of grass is soft: light runs round it, and it takes the sky's light like the crown or the turf it belongs to)
      const nl = (leaf ? mix(max(facing, 0), clamp(facing.add(0.7).div(1.7), 0, 1), leaf) : max(facing, 0)).toVar(), around = leaf ? normalize(mix(n, vec3(0, 1, 0), leaf.mul(0.7))).toVar() : n, h = normalize(L.add(eye)), nh = max(dot(n, h), 0), lh = max(dot(L, h), 0), nv = clamp(dot(n, eye), 0, 1), a = rough.mul(rough).toVar(), a2 = a.mul(a);
      // the sun's shine (the usual GGX in the short form that phones use), and its light through leaves seen from their shaded side
      const d = nh.mul(nh).mul(a2.sub(1)).add(1.00001), gloss = min(a2.div(d.mul(d).mul(max(lh.mul(lh), 0.1)).mul(a.mul(4).add(2))), film ? film.mul(60).add(12) : 12).mul(wet.mul(SUN.storm).mul(0.88).oneMinus()); // (no sun mirrored in puddles while it pours: it stands behind the clouds. After the storm they flash)
      let sun = this.flesh != null ? Fn(() => { const w = vec3(this.flesh).toVar(); return flat.mul(clamp(vec3(facing).add(w).div(w.add(1)), 0, 1)).add(f0.mul(gloss).mul(nl)); })() : flat.add(f0.mul(gloss)).mul(nl);
      if (leaf) { const thru = max(facing.negate(), 0).mul(0.45).add(pow(clamp(dot(eye, L).negate(), 0, 1), 3).mul(0.5)).mul(leaf); sun = sun.add(flat.mul(this.thru || vec3(1.25, 1.18, 0.5)).mul(thru)); }
      const turned = unit ? clamp(dot(form, eye), 0, 1).oneMinus().toVar() : null, round = unit ? smoothstep(0.03, 0.26, length(fwidth(normalWorldGeometry))) : null, rim = unit ? mix(pow(nv.oneMinus(), 3), smoothstep(0.36, 0.86, turned).mul(round), far.mul(0.85)).mul(float(this.edge)).mul(fine.mul(0.45).oneMinus()).toVar() : null; if (rim && this.lip != null) rim.assign(max(rim, float(this.lip).mul(turned.mul(0.5).add(0.5)).mul(far.mul(0.4).add(0.3)).mul(float(this.edge)))); // (round: only where a form turns away. A shield seen aslant is all edge, and went white from rim to rim.)
       // (fine: a limb only a pixel or two wide. Its shine and its bright edge would sparkle from pixel to pixel)
      const Lk = unit ? normalize(L.add(eye.mul(0.5)).add(normalize(V.right).mul(0.2))).toVar() : null, kd = unit ? dot(mix(n, form, 0.35), Lk).toVar() : null, sunny = unit ? smoothstep(-0.3, 0.45, dot(form, L)).toVar() : null;
      const live = unit ? smoothstep(0.25, 0.7, float(this.edge)).toVar() : null, hero = big; // (live, 1: he lives; the dead and the burnt out have no lights of their own: they step back)
      if (unit) sun = sun.mul(far.mul(live).mul(0.3).add(1));
      sun = sun.mul(unit ? mix(SUN.col, vec3(lumOf(SUN.col)), live.mul(0.3)) : SUN.col).mul(SUN.flash).toVar(); // (a living man a little paler than the ground he stands on: under a low sun olive, hide and wood were all one orange)
      // (the sun catches cloth, hair and steel along the edge that is turned to it. Held in, as film holds in a highlight: a hair line of pure white
      // one pixel wide breaks up into dashes, and a soldier 40 pixels tall looked cut out with scissors)
      const held = c => { const v = vec3(c).toVar(); return v.div(lumOf(v).mul(1.15).add(1)); };
      if (unit) sun.addAssign(held(base.mul(1.4).add(0.06).mul(rim).mul(sunny).mul(SUN.col)).mul(live).mul(SUN.flash));
      // the sky's light, and a blurred likeness of the sky in what shines
      const r = eye.negate().reflect(n), env = f0.mul(rough.mul(-0.6).add(1)).add(pow(nv.oneMinus(), 5).mul(0.35).mul(rough.oneMinus().max(0.06))).add(this.coat != null ? pow(nv.oneMinus(), 3).mul(0.42).add(0.03).mul(rough.oneMinus()).mul(float(this.coat)) : 0);
      // (bare metal mirrors what is round it: a bright sky down to the skyline, dark ground below, the sharper the smoother it is)
      const mirror = steel ? Fn(() => { const y = r.y, sky = skyLight(vec3(0, 1, 0)), low = skyLight(vec3(0, -1, 0)), b = y.sub(0.14).div(0.2), w = rough.mul(0.55).add(0.03); return mix(skyLight(r), mix(low.mul(0.42), sky.mul(b.mul(b).negate().exp().mul(0.75).add(0.82)), smoothstep(w.negate(), w, y)).add(SUN.col.mul(pow(max(dot(r, L), 0), 5)).mul(0.22)), steel); })() : skyLight(r);
      const blue = unit ? smoothstep(0.02, 0.22, base.b.sub(base.r)).mul(0.78).toVar() : null, tame = c => unit ? mix(c, vec3(0.88, 1, 1.14).mul(lumOf(c)), blue) : c; // (an orange blast beside a blue airship turned it pink, and pink is no side's colour: on blue the fire's light is brighter, not redder)
      const rest = skyLight(around).mul(flat).mul(unit ? mix(vec3(1), mix(vec3(0.72, 0.86, 1.1).mul(mix(float(1), ACTOR.shade, far.mul(0.2).add(0.8))), vec3(1.06), smoothstep(-0.45, 0.4, kd)), live) : 1).add(mirror.mul(env).mul(1.15)).mul(SUN.flash).add(tame(unit ? lampOn(pw, n) : lampLight(pw, n)).mul(unit ? mix(flat.mul(1.15).add(0.004), flat.mul(1.2).add(0.013).add(rim.mul(0.26)), live) : flat.add(0.02))).toVar();
      if (unit) {
        const low = skyLight(vec3(0, 1, 0)).toVar(), day = SUN.col.add(low.mul(0.35)).toVar(), seen = clamp(dot(eye.negate().reflect(n), Lk), 0, 1).toVar(), hot = pow(seen, rough.mul(-34).add(42)).mul(metal.mul(1.5).add(0.12)).mul(fine.mul(0.5).oneMinus()).add(pow(seen, 5).mul(metal).mul(0.17)); // (hot: the key's own glint: steel, wet leather, eyes; and the broad soft sheen of plate)
        rest.addAssign(day.mul(ACTOR.key).mul(far.mul(0.68).add(0.5)).mul(hero ? hero.mul(0.45).add(1) : 1).mul(flat.mul(mix(max(kd, 0), smoothstep(0, 0.6, kd), far.mul(0.75))).mul(smoothstep(0.05, 0.75, facing).mul(0.62).oneMinus()).add(f0.mul(vec3(0.9, 0.98, 1.08)).mul(hot))).mul(live).mul(SUN.flash)); // (where the sun itself falls on him it lights less: the two together made every side of him as light as the next)
        rest.addAssign(held(base.mul(1.15).add(steel ? steel.mul(0.15).add(0.02) : 0.02).mul(rim).mul(day.mul(sunny).mul(ACTOR.rim).mul(0.45).add(low.mul(clamp(n.y.mul(0.7).add(0.4), 0, 1)).mul(ACTOR.sky).mul(0.55)))).mul(live).mul(SUN.flash)); // (at the sun's side its colour, along head and shoulders the sky's)
        if (this.side != null) { // the kicker: from behind him, on the edge away from the key, cool, with his side's colour in it. Soft and broad on round forms: no line drawn round him
          const back = normalize(vec3(Lk.x.negate().sub(eye.x.mul(0.55)), 0.42, Lk.z.negate().sub(eye.z.mul(0.55)))), away = clamp(dot(form, back).mul(0.75).add(0.4), 0, 1).mul(sunny.mul(0.45).oneMinus()), own = vec3(this.side), hue = own.div(lumOf(own).mul(0.75).add(0.05)), glim = lumOf(low).add(lumOf(SUN.col).mul(0.16)).toVar();
          rest.addAssign(held(base.mul(0.8).add(0.085).mul(rim.add(pow(turned, 2.2).mul(0.16).mul(live))).mul(away).mul(mix(low.div(max(lumOf(low), 1e-4)).mul(0.5).add(0.5), hue, base.b.sub(base.r).abs().add(base.g.sub(base.r).abs()).mul(3).clamp(0, 1).mul(0.3).add(0.24))).mul(glim).mul(ACTOR.kick).mul(far.mul(1.1).add(0.4)).mul(hero ? hero.mul(0.8).add(1) : 1)).mul(live).mul(SUN.flash));
        }
        if (GLOW.at) If(GLOW.on.greaterThan(0.01), () => { // (fires in the dark: the map says how much light there is; from which side it comes, its two neighbours)
          const a = GLOW.at(pw).toVar(), l = lumOf(a).toVar(), gx = lumOf(GLOW.at(pw.add(vec3(16, 0, 0)))).sub(l), gz = lumOf(GLOW.at(pw.add(vec3(0, 0, 16)))).sub(l), to = normalize(vec3(gx, max(abs(gx), abs(gz)).mul(0.35).add(0.02), gz)), lit = max(dot(n, to), 0).mul(1.7).add(0.12).add(rim.mul(clamp(dot(form, to).add(0.4), 0, 1)).mul(1.6));
          rest.addAssign(tame(a).mul(lumOf(day)).mul(lit).mul(flat.mul(1.3).add(live.mul(0.026).add(0.004)).add(f0.mul(metal).mul(0.5))).mul(live.mul(0.5).add(0.5)).mul(ACTOR.fire));
        });
      }
      if (unit) { // (one ceiling for all of his light together: never brighter than the same paint lies in the light of this hour (sheet: a white sheet turned half to the sun), but for a glint. Sun, key, fires and the
        // light on a fight add up: olive tanks were lime, blue coats pale cream. It closes in slowly from half way there on, so that round forms stay round under it: what ran flat against it looked like clay)
        const all_ = lumOf(sun.add(rest)).toVar(), sheet = clamp(lumOf(SUN.col).mul(0.66).add(lumOf(skyLight(vec3(0, 1, 0))).mul(0.9)), 0.3, 1.05).mul(SUN.flash).toVar(), own = lumOf(base).toVar(), most = own.mul(live.mul(far).mul(0.07).add(0.6)).add(0.012).mul(sheet).toVar(), room = own.mul(hero ? hero.mul(0.34).add(0.78) : 0.78).mul(live.mul(far).mul(0.06).add(1)).add(0.012).add(steel ? steel.mul(0.26) : 0).mul(sheet).toVar(), k = select(all_.greaterThan(most), most.add(exp(all_.sub(most).div(room).negate()).oneMinus().mul(room)).div(max(all_, 1e-4)), float(1)).toVar();
        sun.mulAssign(k); rest.mulAssign(k);
        { // (and no paint runs over the top of its own strongest colour: a red in full light came out coral, a blue pastel. The strongest of the three closes in below white, the more the purer the colour is; a white glint stays white)
          const c = sun.add(rest).toVar(), hi = max(c.r, max(c.g, c.b)).toVar(), pure = smoothstep(0.35, 0.8, hi.sub(min(c.r, min(c.g, c.b))).div(max(hi, 1e-4))), lid = max(sheet, 0.6).mul(0.42).toVar(), held_ = lid.add(exp(max(hi.sub(lid), 0).div(lid).negate()).oneMinus().mul(lid.mul(0.62))), q = select(hi.greaterThan(lid), mix(float(1), held_.div(max(hi, 1e-4)), pure), float(1)).toVar();
          sun.mulAssign(q); rest.mulAssign(q);
        }
        if (this.sober) { sun.g.assign(max(sun.g, min(sun.r, sun.b).mul(0.95))); rest.g.assign(max(rest.g, min(rest.r, rest.b).mul(0.95))); } // (a red sun and a blue sky make violet of whatever is grey: iron and cloth stay what they are)
      }
      if (film) { const f = pow(nv.oneMinus(), 4).mul(0.72).add(0.07).mul(film).toVar(), up = vec3(r.x, max(r.y, 0.05), r.z); rest.assign(rest.mul(f.oneMinus()).add(skyNode.sample(up.xz.div(up.y.add(1)).mul(0.5).add(0.5)).level(float(0)).rgb.mul(SUN.flash).mul(f))); } // (a puddle mirrors the sky)
      if (!leaf) If(HITS.greaterThan(0.01).and(n.y.greaterThan(0.35)), () => { const far = dot(cameraPosition.sub(pw), cameraPosition.sub(pw)); rest.addAssign(skyLight(vec3(0, 1, 0)).mul(SUN.flash).mul(burstsAt(pw.xz)).mul(smoothstep(1000 * 1000, 350 * 350, far)).mul(film ? film.oneMinus().mul(0.5) : 0.5)); }); // (drops burst on it)
      if (!unit && this.quiet > 0) { // (worked out at the corners: the map of the fights is far coarser than any mesh)
        const k = varying(fightAt(positionWorld.xz)).mul(this.quiet).toVar(), usual = clamp(lumOf(SUN.col).mul(0.66).add(lumOf(skyLight(vec3(0, 1, 0))).mul(0.9)), 0.3, 1.05).mul(SUN.flash).mul(0.17).toVar(), q = k.mul(QUIET.x).mul(min(lumOf(sun.add(rest)).div(usual), 5)).add(1).toVar(), grey = k.mul(QUIET.y).toVar();
        sun.assign(mix(sun, vec3(lumOf(sun)), grey).div(q)); rest.assign(mix(rest, vec3(lumOf(rest)), grey).div(q));
      }
      if (this.emissiveNode) { emissive.assign(vec3(this.emissiveNode)); rest.addAssign(emissive); }
      const both = sun.add(rest);
      return vec4(both, lumOf(sun).div(max(lumOf(both), 1e-5)));
    })().toVar();
    this._share = lit.a;
    return lit.rgb;
  }
  // solid things say in alpha what share of their light is the sun's (finish.js lays the shadows over them); a see-through one (a
  // building being placed) keeps its own alpha and stands in the sun
  setupOutput(builder, out) { return !inBattle(builder) ? super.setupOutput(builder, out) : this.transparent ? vec4(out.rgb, diffuseColor.a) : vec4(out.rgb, this._share); }
}

// A sheet that lies on the ground (a path, a ploughed bed) belongs to the solid things' picture: only so do shadows, corners and fog lie on
// it like on the ground round about. It is drawn after the ground (renderOrder over the ground's 1 and 2), over it by its own alpha, and
// leaves the share of sunlight that the ground wrote there. m: a LitMaterial with an opacityNode
export function laid(m) {
  const out = m.setupOutput; m.transparent = false; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -1.5; m.polygonOffsetUnits = -6;
  m.blending = THREE.CustomBlending; m.blendSrc = THREE.SrcAlphaFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor;
  m.setupOutput = function (builder, o) { return vec4(out.call(this, builder, o).rgb, diffuseColor.a); };
  return m;
}

// ---------------------------------------------------------------- the sun's shadows
// one map, as seen from the sun. Where a spot of the world lies in it: SHADE.x, y, z (each a dot product with (position, 1))
export const SHADE = {
  x: all(new THREE.Vector4()), y: all(new THREE.Vector4()), z: all(new THREE.Vector4()), // u, v, depth (0 .. 1)
  size: all(new THREE.Vector4(1, 1, 1, 1)), // the box: width, height, depth in world px, and one texel in world px
  soft: all(0.04), wide: all(14),           // how fast an edge blurs with the distance from what throws it; at most this wide (world px)
  k: all(1), texels: all(2048)
};
export const inShade = p => { const q = vec4(p, 1); return vec3(dot(SHADE.x, q), dot(SHADE.y, q), dot(SHADE.z, q)); };
// For what is not in the solid things' picture and looks itself up (water.js: its surface, not the bed that is seen through it): how
// much of the sun they let through to p. wide: how soft the edge is (world px), turn: the pixel's own noise, 0 .. 1
const map = texture(new THREE.DepthTexture(1, 1, THREE.UnsignedIntType)), LOOKS = 8;
export const sunTo = (p, wide, turn) => {
  const s = inShade(p).toVar(), out = float(1).toVar();
  If(max(abs(s.x.sub(0.5)), abs(s.y.sub(0.5))).lessThan(0.499).and(s.z.lessThan(1)), () => {
    const r = max(float(wide), SHADE.size.w.mul(1.35)).toVar(), hit = float(0).toVar();
    Loop({ start: int(0), end: int(LOOKS), type: 'int', condition: '<' }, ({ i }) => { hit.addAssign(step(s.z, map.load(ivec2(s.xy.add(vogelDiskSample(i, int(LOOKS), turn.mul(6.28318)).mul(r).div(SHADE.size.xy)).mul(SHADE.texels))).x)); });
    out.assign(hit.div(LOOKS));
  });
  return out;
};

// For smoke, by the middle of a puff, in the vertex shader. sunAt: how much of the sun comes down to a spot, 0 .. 1: through the clouds, past what stands before it (its shadow, blurred as wide as a puff). dayAt: the weather's light (AIR.lit) where
// that much of it arrives: in the shade the sky's alone, and not all of it (2026-12-27: a puff of steam in the shade of a cliff was white popcorn)
export const sunAt = p => throughClouds(p).mul(sunTo(p, 15, float(0.3)).add(sunTo(p, 7, float(0.8))).mul(0.5));
export const skyAt = s => s.mul(0.3).add(0.7);
export const dayAt = s => { const sky = vec3(SUN.air).mul(1.1); return sky.mul(skyAt(s)).add(max(vec3(AIR.lit).sub(sky), vec3(0)).mul(s)); };

// put: draws one thing (again.js)
export function createShadow(renderer, scene, put) {
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), X = new THREE.Vector3(), Y = new THREE.Vector3(), M = new THREE.Matrix4(), ray = new THREE.Vector3(), pts = Array.from({ length: 8 }, () => new THREE.Vector3());
  const depth = new THREE.DepthTexture(1024, 1024, THREE.UnsignedIntType); depth.name = 'SunDepth'; depth.minFilter = depth.magFilter = THREE.NearestFilter; depth.compareFunction = null;
  const rt = new THREE.RenderTarget(1024, 1024, { count: 0, depthBuffer: true, depthTexture: depth }); let size = 1024; map.value = depth;
  // what is drawn into it: only where things are, no colours; leaves and hair with their holes
  const mat = new THREE.NodeMaterial(); mat.colorNode = vec4(0, 0, 0, 1); mat.isShadowPassMaterial = true; mat.name = 'SunShadow'; mat.blending = THREE.NoBlending; mat.fog = false; mat.lights = false;
  const known = new WeakMap();
  renderer._getShadowNodes = m => { let c = known.get(m); if (!c || c.version !== m.version) known.set(m, c = { version: m.version, colorNode: m.holes && m.opacityNode ? vec4(0, 0, 0, m.opacityNode) : null, depthNode: null, positionNode: m.castShadowPositionNode || m.positionNode || null }); return c; };
  const draw = (o, sc, c, g, m, group, ln, clip, pass) => { if (o.castShadow) put(o, sc, c, g, m, group, ln, clip, pass); };
  return {
    cam, rt, depth, get size() { return size; },
    setSize(n) { if (n !== size) { size = n; depth.image.width = depth.image.height = n; depth.needsUpdate = true; rt.setSize(n, n); } SHADE.texels.value = n; }, // (a target of depth alone takes its size from the texture)
    // eye: where the camera is; cx, cy, cz: its view rays (finish.js); L: toward the light; low, high: the heights between which what
    // is seen lies; tall: the highest thing that may throw a shadow into it
    fit(eye, cx, cy, cz, L, low, high, tall, reach) {
      Y.copy(cz).setY(0); if (Y.lengthSq() < 1e-6) Y.set(0, 0, -1); Y.normalize(); Y.addScaledVector(L, -Y.dot(L)); if (Y.lengthSq() < 1e-4) Y.set(0, 1, 0).addScaledVector(L, -L.y); Y.normalize(); X.crossVectors(Y, L).normalize();
      let n = 0; for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const h of [low, high]) { ray.copy(cz).addScaledVector(cx, sx).addScaledVector(cy, sy); let t = ray.y < -1e-3 ? (h - eye.y) / ray.y : reach; t = Math.max(0, Math.min(reach, t)); pts[n++].copy(eye).addScaledVector(ray, t); }
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of pts) { const a = p.dot(X), b = p.dot(Y), c = p.dot(L); x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); z0 = Math.min(z0, c); z1 = Math.max(z1, c); }
      // (its size goes in steps and its place in whole texels, so the edges don't crawl as the camera moves)
      const step = w => { const q = 2 ** (Math.floor(Math.log2(Math.max(w, 1))) - 3); return Math.ceil(w / q) * q; }, w = step((x1 - x0) * 1.03 + 24), h = step((y1 - y0) * 1.03 + 24), tx = w / size, ty = h / size;
      const mx = Math.round((x0 + x1) / 2 / tx) * tx, my = Math.round((y0 + y1) / 2 / ty) * ty, near = z1 + Math.min(1800, (tall - low) / Math.max(0.12, L.y)), far = z0 - 30, deep = near - far;
      cam.left = -w / 2; cam.right = w / 2; cam.top = h / 2; cam.bottom = -h / 2; cam.near = 0; cam.far = deep; cam.updateProjectionMatrix();
      cam.position.set(0, 0, 0).addScaledVector(X, mx).addScaledVector(Y, my).addScaledVector(L, near); cam.quaternion.setFromRotationMatrix(M.makeBasis(X, Y, L)); cam.updateMatrixWorld();
      SHADE.x.value.set(X.x / w, X.y / w, X.z / w, 0.5 - mx / w); SHADE.y.value.set(-Y.x / h, -Y.y / h, -Y.z / h, 0.5 + my / h); SHADE.z.value.set(-L.x / deep, -L.y / deep, -L.z / deep, near / deep);
      SHADE.size.value.set(w, h, deep, Math.max(tx, ty));
    },
    render() {
      const bg = scene.background, over = scene.overrideMaterial, fn = renderer.getRenderObjectFunction(), clear = renderer.autoClear, thin = renderer.transparent;
      scene.background = null; scene.overrideMaterial = mat; renderer.autoClear = true; renderer.transparent = false; renderer.setRenderObjectFunction(draw); renderer.setRenderTarget(rt);
      try { renderer.render(scene, cam); } finally { scene.background = bg; scene.overrideMaterial = over; renderer.setRenderObjectFunction(fn); renderer.autoClear = clear; renderer.transparent = thin; renderer.setRenderTarget(null); }
    },
    dispose() { rt.dispose(); depth.dispose(); mat.dispose(); }
  };
}
