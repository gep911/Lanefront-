// Empires Front 3D view: no two of them alike (GEP 2026-12-26, against pictures of the great games: "every soldier of a kind is the same man").
// Every unit carries a number of its own, the mud of the land it walks on and how battered it is; from these three the shader makes its
// own height and build, its own shade of steel, leather, cloth, skin and hide, the mud up its legs, rust, dust, soot and dents. No texture, no
// draw call more. What a spot is made of is read off its own paint: grey is steel, a full yellow is brass, the rest cloth, leather and skin.
//
//   newLook(id, hero)         what a unit keeps: { n: its number (over 1: a hero or an officer, in the freshest colours of his side), tall, wide, turn, tilt (how far he stands turned and leaning, rad), mud, hurt } (view.js lookOf)
//   grime({ ... })            the shader's part (calm: 1 where a pixel covers more than its fine dirt, champ: 1 a giant or a hero's machine), for soldiers and beasts (skins.js) and for machines (rig.js)
import { Fn, abs, atan, cameraPosition, clamp, cos, cross, dFdx, dFdy, dot, float, floor, fract, length, max, min, mix, mod, mx_noise_float, normalWorldGeometry, positionView, positionWorld, sign, sin, smoothstep, step, vec2, vec3, vec4 } from 'three/tsl';

const dice = (id, k) => { const v = Math.sin(id * k + 0.7) * 43758.5453; return v - Math.floor(v); };
// (a few per cent either way: a head taller or shorter, slim or stout; the clips and the feet on the ground go with it)
export const newLook = (id, hero = false, orc = false) => ({ n: 0.02 + 0.96 * dice(id, 12.9898) + (hero ? 1 : 0), tall: hero ? 1.08 + 0.05 * dice(id, 78.233) : orc ? 0.86 + 0.25 * dice(id, 78.233) : 0.925 + 0.14 * dice(id, 78.233), wide: hero ? 1.02 : orc ? 0.88 + 0.27 * dice(id, 39.425) : 0.94 + 0.14 * dice(id, 39.425), turn: (dice(id, 53.17) - 0.5) * (hero ? 0.2 : 0.6), tilt: (dice(id, 91.3) - 0.5) * (hero ? 0.05 : 0.2), mud: 0, land: 0, hurt: 0, t: -9 });
// what clings to boots and hulls in each race's land (linear): brown mud, black forest earth, grey slush, red dust
export const LANDS = ['human', 'elf', 'dwarf', 'orc'], MUD = [[0.105, 0.066, 0.036], [0.062, 0.05, 0.03], [0.15, 0.13, 0.115], [0.25, 0.105, 0.045]]; // (snow land: churned earth and slush. The pale slush of old made a hull's tracks and skirts as white as the snow behind them)
const PACK = MUD.map(c => c.reduce((a, v) => a * 64 + Math.round(Math.sqrt(v) * 63), 0)); // (three numbers of six bits in one)
export const mudOf = land => PACK[Math.max(0, LANDS.indexOf(land))];
export const mudColor = v => { const q = vec3(floor(v.div(4096)), mod(floor(v.div(64)), 64), mod(v, 64)).div(63); return q.mul(q); };
// What is painted light stands out, what is painted dark lies deep: the normal N bent by the painting itself (Mikkelsen's bump mapping).
// tex: the page (a texture node), st: where on it, deep: how deep the painting is taken to be, from black to white (px)
export const paintRelief = (tex, st, N, deep) => Fn(() => {
  const at = d => dot(tex.sample(st.add(d)).rgb, vec3(0.299, 0.587, 0.114)).sqrt(), l0 = at(vec2(0)).toVar(), hx = at(dFdx(st)).sub(l0), hy = at(dFdy(st)).sub(l0), px = dFdx(positionView).toVar(), py = dFdy(positionView).toVar(), n = vec3(N).toVar();
  const r1 = cross(py, n).toVar(), r2 = cross(n, px).toVar(), det = dot(px, r1).toVar(), g = sign(det).mul(r1.mul(hx).add(r2.mul(hy))).mul(deep).toVar(), a = max(abs(det), 1e-6).toVar();
  return n.sub(g.mul(min(a.div(max(g.length(), 1e-6)).mul(0.8), 1)).div(a)); // (no steeper than that, or a seam in the page would glitter)
})();
const lumOf = c => dot(c, vec3(0.299, 0.587, 0.114));
// The cloth of a side. An army in one and the same blue is one blue lump from afar, and the orcs' red was one loud flat colour (2026-12-26): so
// each man's comes out of another dyer's vat: its colour, and in w how light it is against the side's own. Every one is still that side's at a glance
const vat = list => list.map(([r, g, b, w]) => { const l = 0.299 * r + 0.587 * g + 0.114 * b; return vec4(r / l, g / l, b / l, w); });
const BLUES = [[0.05, 0.17, 0.86, 1.05], [0.04, 0.11, 0.6, 0.62], [0.08, 0.22, 0.74, 0.9], [0.13, 0.32, 0.9, 1.25], [0.05, 0.12, 0.72, 0.75], [0.07, 0.21, 0.8, 1]]; // fresh, navy, slate, bleached by the sun, indigo, washed
const REDS = [[0.86, 0.035, 0.045, 1.0], [0.8, 0.05, 0.06, 1.15], [0.66, 0.018, 0.035, 0.78], [0.9, 0.075, 0.085, 1.3], [0.6, 0.02, 0.05, 0.66], [0.9, 0.04, 0.035, 1.1]]; // scarlet, madder, ox blood, faded, crimson, red. (Never rust or brick, 2026-12-27: under a low sun they went orange, and an army of them olive like the grass)
const drawn = (list, k) => vat(list).reduce((a, c, i) => (i ? mix(a, c, step(i / list.length, k)) : c), null);

// Each man's own arms, on his coat, his shield and his horse's cloth (2026-12-27: "one blue knight cloned"): his cloth is of one dye, or parted down the middle, quartered, with a broad pale or a
// bend, striped, barred or chevronned; the second stuff is undyed linen, now old and grey, or his own dye steeped twice as deep. -> x: how much of the second stuff, y: 1 linen, 0 the deep dye
// q: where on him (m; on a shield from its middle: skins.js), fur: a horse, n: his number, px: metres a pixel covers
const armsOf = (q, fur, n, px) => {
  const X = mix(q.x, q.z.add(0.12), fur).toVar(), Y = mix(q.y.sub(1.12), q.y.sub(1.18), fur).toVar(), k = floor(fract(n.mul(61.7)).mul(10.5)).add(1.5).floor().toVar(), m = mix(float(1), float(2.1), fur).toVar(), e = px.mul(0.75).add(0.003).toVar();
  const on = d => smoothstep(e.negate(), e, d), is = i => step(abs(k.sub(i)), 0.5), row = (v, w) => { const f = abs(fract(v).sub(0.5)); return on(f.sub(0.25).mul(w)); }; // (row: bands w wide over two of them)
  const left = on(X), top = on(Y), quarter = left.mul(top).add(left.oneMinus().mul(top.oneMinus()));
  const p = is(4).mul(left).add(is(5).mul(quarter)).add(is(6).mul(on(m.mul(0.062).sub(abs(X))))).add(is(7).mul(on(m.mul(0.065).sub(abs(X.mul(0.77).add(Y.mul(0.64))))))).add(is(8).mul(row(X.div(m.mul(0.17)), m.mul(0.17)))).add(is(9).mul(row(Y.div(m.mul(0.26)).add(0.2), m.mul(0.26)))).add(is(10).mul(row(Y.add(abs(X).mul(0.9)).div(m.mul(0.3)), m.mul(0.3)))).add(is(11).mul(on(m.mul(-0.3).sub(Y))));
  return vec3(p.clamp(0, 1), step(fract(n.mul(83.1)), 0.36), 0);
};

// ---------------------------------------------------------------- what is his side's, and what he is made of
// The colours of the pieces gear.js hangs on him: bone, black iron, his side's cloth (white: it takes the dye), fur, hide, linen, brass
export const gearColor = kit => { const l = [[0.46, 0.39, 0.25], [0.085, 0.085, 0.095], [0.36, 0.36, 0.36], [0.075, 0.05, 0.032], [0.13, 0.075, 0.038], [0.36, 0.29, 0.18], [0.42, 0.28, 0.08]]; return l.reduce((a, c, i) => (i ? mix(a, vec3(...c), step(i + 0.5, kit)) : vec3(...c)), null); };
// One solid cloth for each side (2026-12-27: "orange-green enemies drown in ochre-green scrub: give each side one solid cloth colour"): besides what is painted in his side's colour the trousers and
// kilts of orcs and dwarves are dyed in it, and one orc in two wears a jerkin of it on his bare chest. -> how much of a spot is his side's cloth, 0 .. 1
export const clothed = ({ c, q, seed, people, kit, age, beast, shield }) => {
  const hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b)), plain = smoothstep(0.2, 0.34, hi.sub(lo).div(hi.add(0.004))), hide = smoothstep(0.004, 0.05, c.g.sub(max(c.r, c.b))), is = n => step(abs(people.sub(n)), 0.5), h = k => fract(seed.mul(k)), man = beast.oneMinus().mul(shield.oneMinus()).mul(step(0.005, seed));
  const legs = smoothstep(0.26, 0.36, q.y).mul(smoothstep(1.03, 0.97, q.y)).mul(plain).mul(hide.oneMinus()), trunk = smoothstep(0.96, 1.02, q.y).mul(smoothstep(1.52, 1.46, q.y)).mul(smoothstep(0.34, 0.29, abs(q.x)));
  const jerkin = trunk.mul(hide).mul(step(h(67.3), 0.5)), coat = age >= 3 ? smoothstep(0.3, 0.42, q.y).mul(smoothstep(1.5, 1.44, q.y)).mul(plain).mul(0.62) : float(0);
  const at = vec2(q.x, q.y.sub(1.12)).length(), field = shield.mul(smoothstep(0.36, 0.31, at)).mul(smoothstep(0.055, 0.08, at)).mul(step(abs(q.z), 0.6)).mul(step(1.5, people)).mul(0.92).mul(step(0.005, seed)); // (orcs and dwarves paint their shields too)
  return max(max(field, step(abs(kit.sub(3)), 0.5)), is(3).mul(max(legs.mul(0.95).mul(step(h(41.3), 0.6)), jerkin.mul(0.95))).add(is(2).mul(legs.mul(0.9))).add(is(0).mul(coat)).mul(man).mul(step(kit, 0.5)));
};
// an orc's hide: six of them, from olive to grey brown to rust
const HIDES = vat([[0.3, 0.36, 0.14, 0.95], [0.19, 0.27, 0.14, 0.62], [0.35, 0.28, 0.2, 0.9], [0.44, 0.23, 0.12, 0.78], [0.33, 0.37, 0.32, 1.12], [0.43, 0.38, 0.18, 1.2]]), HAIRS = vat([[0.5, 0.16, 0.05, 0.95], [0.07, 0.06, 0.055, 0.28], [0.42, 0.41, 0.39, 1.25], [0.62, 0.6, 0.55, 2.0], [0.45, 0.28, 0.1, 1.1], [0.2, 0.11, 0.06, 0.6]]), LOCKS = vat([[0.72, 0.6, 0.36, 1.5], [0.58, 0.6, 0.64, 1.6], [0.08, 0.07, 0.08, 0.32], [0.5, 0.2, 0.07, 1], [0.3, 0.2, 0.1, 0.75], [0.8, 0.77, 0.7, 2]]); // (and a dwarf's beard: red, black, grey, white, straw, brown; an elf's hair)
const oneOf = (list, k) => list.reduce((a, c, i) => (i ? mix(a, c, step(i / list.length, k)) : c), null);

// c: its colour as painted, with its side's colour on it; team: how much of that is the side's; q: where on the model (metres, 0 at its soles);
// seed: its number (0: as painted, for the portraits); mud: that land's colour; hurt: 0 whole .. 1 nearly dead, past 1 a dead one, on whom the
// dust settles up to 2; fur: 1 for a beast; hang: how far below his hips a spot hangs as cloth, 0 .. 1 (it lies in folds there); hull: a machine. -> { c, steel: how much of it is bare metal, rough, bend: what dents and folds do
// to the normal }
export function grime({ c, team, q, seed, mud, hurt = float(0), fur = float(0), hang = null, hull = false, bare = null, up = normalWorldGeometry.y, near = null, calm = float(0), champ = float(0), people = float(0), kit = float(0), side = null, enamel = null }) {
  const on = step(0.005, seed), hero = step(1, seed).toVar(), far = smoothstep(100, 380, length(cameraPosition.sub(positionWorld))).toVar(), h = k => fract(seed.mul(k)), l = lumOf(c).toVar(), hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b)), own = float(1).sub(team).toVar();
  const at = q.add(vec3(seed.mul(91), seed.mul(53), 0)).toVar(), patch = mx_noise_float(at.mul(hull ? 1.25 : 4.6)).toVar(), speck = mx_noise_float(at.mul(hull ? 11 : 23)).mul(hull ? calm.oneMinus() : far.mul(0.75).oneMinus()).toVar(), blot = patch.mul(0.5).add(0.5);
  // what it is made of
  const pale = hi.sub(lo).div(hi.add(0.004)), grey = smoothstep(0.17, 0.36, pale).oneMinus().mul(smoothstep(0.02, 0.07, l)).mul(smoothstep(0.66, 0.9, l).oneMinus());
  const gold = smoothstep(0.17, 0.32, l).mul(smoothstep(0.42, 0.26, c.b.div(hi.add(0.004)))).mul(smoothstep(0.5, 0.62, c.g.div(c.r.add(0.004)))).mul(smoothstep(0.98, 0.88, c.g.div(c.r.add(0.004))));
  const steel = (bare ? max(bare, max(gold.mul(0.9), grey.mul(0.72)).mul(own)) : max(grey, gold.mul(0.85)).mul(own).mul(fur.oneMinus())).toVar(); // (a machine's grey is plate, worn and greased, more than it is paint)
  const green = smoothstep(0.004, 0.05, c.g.sub(max(c.r, c.b))).mul(own); // (an orc's hide)
  // its own shade of everything
  const warm = h(17.13).sub(0.5).mul(hull ? 0.45 : 1), tint = vec3(warm.mul(0.4).add(1), h(41.7).sub(0.5).mul(0.14).add(1), warm.mul(-0.42).add(1));
  const hide = vec3(h(5.71).mul(0.95).add(0.62), h(5.71).mul(-0.16).add(1.02), h(9.31).mul(1.5).add(0.6)).mul(mix(float(0.62), float(1.12), h(23.3)));
  const other = c.mul(mix(vec3(1), mix(tint.mul(mix(float(hull ? 0.8 : 0.5), float(hull ? 1.14 : 1.32), h(23.3))), hide, green.mul(hull ? 0 : 1)), on)).mul(patch.mul(0.2).add(1));
  // (his helmet came from another smith than his plates: blued, bright, russet or blackened, each by its own number)
  const smith = hull ? float(0) : step(1.47, q.y).mul(fur.oneMinus()).mul(0.391), hue = fract(seed.mul(13.7).add(smith)).toVar(), lustre = fract(seed.mul(7.13).add(smith.mul(1.7)));
  const plate = c.mul(mix(vec3(1), (hull ? mix(vec3(1, 1, 0.97), vec3(0.84, 0.99, 1.2), hue) : mix(mix(vec3(1.2, 0.92, 0.68), vec3(1, 1, 0.97), smoothstep(0.12, 0.3, hue)), vec3(0.84, 0.99, 1.2), smoothstep(0.55, 0.85, hue))).mul(mix(float(hull ? 0.6 : 0.2), float(hull ? 1.05 : 0.68), max(lustre, hero.mul(hull ? 1 : 0.8)))), on)).mul(patch.mul(0.26).add(1)); // (dark steel: its light is what it mirrors)
  const rust = smoothstep(0.55, 0.95, blot.add(h(29.3).mul(0.5)).sub(0.17)).mul(steel).mul(on).toVar();
  const bolt = mix(drawn(BLUES, h(31.1)), drawn(REDS, h(31.1)), step(c.b, c.r)).toVar(), dye0 = mix(c.mul(mix(vec3(1), vec3(mix(float(0.8), float(1.12), h(71.9))), on)), bolt.xyz.mul(l).mul(bolt.w), hero.oneMinus().mul(on).mul(hull ? 0.4 : 0.85)).mul(hero.mul(0.3).add(1)).toVar(), arms = near ? armsOf(q, fur, fract(seed), near.px).toVar() : null;
  const dye = near ? mix(dye0, mix(dye0.mul(0.46), mix(vec3(0.36, 0.335, 0.28), vec3(0.31, 0.235, 0.15), step(c.b, c.r)).mul(l.mul(1.6).add(0.45)), arms.y), arms.x.mul(hero.oneMinus()).mul(on).mul(far.mul(0.8).oneMinus())).toVar() : dye0;
  const cloth = mix(dye, vec3(lumOf(dye)).mul(vec3(1.2, 1, 0.8)), h(11.9).mul(0.2).add(0.03).add(blot.mul(0.1)).mul(on)).mul(patch.mul(0.26).add(speck.mul(0.2)).mul(mix(float(0.75), float(1), on)).add(1)); // (its side's colour: fresh or bleached, never another)
  let out = mix(mix(other, plate, steel), cloth, team);
  const rg = c.r.div(c.g.add(0.004)), skin = hull ? float(0) : smoothstep(0.14, 0.3, l).mul(smoothstep(1.12, 1.3, rg)).mul(smoothstep(2.3, 1.8, rg)).mul(smoothstep(0.4, 0.58, c.b.div(c.g.add(0.004)))).mul(own).toVar(); // (faces and hands: what the eye looks for)
  if (!hull) { const g = lumOf(out).toVar(), held = g.div(g.mul(1.5).add(1)).toVar(), own6 = oneOf(HIDES, h(5.71)), orc = step(2.5, people); out = mix(out, mix(vec3(1.02, 1.16, 0.55).mul(mix(vec3(1), vec3(1.16, 0.95, 0.9), h(5.71).mul(0.6).add(blot.mul(0.4)))), own6.xyz.mul(own6.w).mul(mix(vec3(1.08, 1, 0.9), vec3(0.88, 0.97, 1.02), blot)), orc).mul(held), green.mul(mix(float(0.8), float(0.94), orc)).mul(on));
    if (side) { // war paint on an orc's hide: a bar across his eyes, three claws over chest and back, in his side's colour or in chalk. And a dwarf's beard has the colour it was born with
      const slant = q.x.mul(0.85).add(q.y.mul(0.5)), claws = smoothstep(0.17, 0.12, abs(fract(slant.mul(7.5)).sub(0.5))).mul(smoothstep(1.06, 1.12, q.y)).mul(smoothstep(1.46, 1.4, q.y)).mul(step(h(67.3), 0.5).oneMinus()), bar = smoothstep(0.052, 0.035, abs(q.y.sub(1.66).add(patch.mul(0.02)))), arm = smoothstep(0.05, 0.035, abs(q.y.sub(1.24))).mul(step(0.3, abs(q.x)));
      const chalk = step(h(29.9), 0.4), wears = step(h(83.7), 0.72), tone = mix(side.div(lumOf(side).add(0.02)).mul(0.13), vec3(0.44, 0.42, 0.36), chalk); out = mix(out, tone, max(claws, max(bar, arm)).mul(green).mul(orc).mul(wears).mul(smoothstep(-0.75, -0.1, speck.add(patch.mul(0.5)))).mul(hero.oneMinus()).mul(on).mul(0.85));
      const beard = step(abs(people.sub(2)), 0.5).mul(step(kit, 0.5)).mul(smoothstep(1.02, 1.12, q.y)).mul(smoothstep(0.08, 0.14, q.z)).mul(smoothstep(0.26, 0.2, abs(q.x))).mul(smoothstep(0.36, 0.52, pale)).mul(steel.oneMinus()).mul(own).toVar(), hair = oneOf(HAIRS, h(5.71)), g2 = l.mul(0.75).add(0.07); out = mix(out, hair.xyz.mul(g2).mul(hair.w), beard.mul(0.92).mul(on));
      // an elf's hair: gold, silver, raven, copper, brown, white; and two in five wear plates of silver where the others have bark and hide
      const elf = step(abs(people.sub(1)), 0.5).mul(step(kit, 0.5)).mul(own).mul(steel.oneMinus()).mul(skin.oneMinus()).mul(green.oneMinus()).mul(on).toVar(), locks = elf.mul(smoothstep(1.5, 1.57, q.y)).mul(smoothstep(0.16, 0.3, pale)), mane = oneOf(LOCKS, h(5.71)); out = mix(out, mane.xyz.mul(g2).mul(mane.w), locks.mul(0.9));
      out = mix(out, vec3(0.92, 1, 1.12).mul(l.mul(1.5).add(0.07)), elf.mul(smoothstep(0.96, 1.04, q.y)).mul(smoothstep(1.53, 1.48, q.y)).mul(smoothstep(0.3, 0.5, pale)).mul(step(h(33.7), 0.4)).mul(0.85));
      // who has been hit hard and fights on: linen round his arm, his thigh, his brow, and what has come through it
      const sore = smoothstep(0.32, 0.42, hurt).mul(fur.oneMinus()).mul(step(kit, 0.5)).mul(near ? near.shield.oneMinus() : 1), left = step(0.5, h(13.3)).mul(2).sub(1), wrap = max(max(smoothstep(0.085, 0.07, abs(q.y.sub(1.27))).mul(step(0.24, q.x.mul(left))), smoothstep(0.075, 0.06, abs(q.y.sub(0.66))).mul(step(0, q.x.mul(left.negate()))).mul(step(h(51.9), 0.6))), smoothstep(0.045, 0.034, abs(q.y.sub(1.735))).mul(step(h(97.1), 0.4)).mul(steel.oneMinus())).mul(sore).mul(on).toVar();
      out = mix(out, mix(vec3(0.4, 0.36, 0.27).mul(sin(q.y.mul(210).add(q.x.mul(60))).mul(0.12).add(0.9)), vec3(0.13, 0.016, 0.012), smoothstep(0.52, 0.7, blot.add(speck.mul(0.15)))), wrap); } }
  out = mix(out, vec3(0.13, 0.06, 0.028), rust.mul(0.5));
  if (hull) out = mix(out, out.mul(vec3(0.5, 0.43, 0.4)), gold.mul(own).mul(smoothstep(0.42, 0.74, blot.add(speck.mul(0.15)))).mul(on).mul(0.62)); // (old gilding: tarnished in broad patches, bright between them)
  // gilt and painted badges: fresh, tarnished nearly black, or bleached to cream, each man his own (an army of one and the same bright badge gives the copies away)
  if (!hull) { const g = h(47.3), gilt = max(gold, smoothstep(0.17, 0.07, c.b.div(c.r.add(0.004))).mul(smoothstep(0.18, 0.42, c.r)).mul(own)); out = mix(out, mix(out.mul(vec3(0.42, 0.46, 0.56)), vec3(l.mul(1.3).add(0.04)).mul(vec3(1.06, 1, 0.84)), step(0.5, g)), gilt.mul(smoothstep(0.14, 0.26, abs(g.sub(0.46)))).mul(on).mul(0.85)); }
  // blows have knocked the paint off in places: bare wood and scratches show
  const chip = smoothstep(0.33, 0.45, speck.add(patch.mul(0.22))).mul(h(27.7)).mul(steel.oneMinus()).mul(on); out = mix(out, mix(vec3(0.24, 0.19, 0.13), out.mul(0.55), step(0.5, fract(seed.mul(53.3)))), chip.mul(near ? team.mul(0.7).oneMinus().mul(0.6) : 0.6)); // (on his side's colours only a few: a cloak does not chip)
  // from right in front of him (near.js): cloth is woven, leather and hide have a grain and fine cracks, steel is scratched and dented. What the page draws dark lies
  // deep and holds the dirt; what it draws light stands out and is rubbed: folds, seams and the edges of plates read, not one even felt
  let high = float(0), sheen = float(0);
  if (near) {
    // (near.s, near.wide: the scanned stuffs, a hand's breadth and an arm's length of them; near.soft: the same read coarser, for heights)
    const { s, wide, soft: h1, line, crisp, shield } = near, body = max(green, skin).toVar(), soft = steel.oneMinus().toVar(), leather = smoothstep(0.34, 0.6, pale).mul(own).mul(soft).mul(body.oneMinus()).toVar(), woven = soft.mul(leather.oneMinus()).mul(body.oneMinus()).mul(fur.mul(own).oneMinus()).toVar(), crumple = wide.a.sub(0.5).toVar();
    const deep2 = smoothstep(0.02, 0.13, line.negate()).toVar(), proud = smoothstep(0.03, 0.14, line).toVar(), grain = s.b.sub(0.5).mul(woven).mul(0.72).mul(crisp).add(s.g.sub(0.5).mul(leather.add(fur.mul(own).mul(soft).mul(0.4)).min(1)).mul(1.7)).add(s.g.sub(0.5).mul(body).mul(0.8)).toVar();
    out = out.mul(grain.add(1)).mul(deep2.mul(mix(float(0.42), float(0.5), steel)).oneMinus());
    out = mix(out, out.mul(1.35).add(vec3(0.05, 0.047, 0.04)), proud.mul(mix(float(0.32), float(0.36), steel))); // (rubbed: the weave's pale side, bright steel)
    // steel: beaten by hand, so no sheet of it is one tone: dull and brown where it was never polished, scratched, bright on what stands out
    const beat = s.r.sub(0.5).toVar(), dull = smoothstep(0.08, -0.12, beat.add(crumple.mul(0.6))).toVar(); out = mix(out, out.mul(beat.mul(1.7).add(1)).mul(mix(vec3(1), vec3(0.6, 0.55, 0.5), dull.mul(0.75))), steel); sheen = dull.mul(0.24).sub(beat.mul(0.5)).mul(steel);
    // cloth has hung in sun and rain: shoulders bleached, hollows of its crumples dark, threadbare on what stands out
    out = mix(out, mix(vec3(lumOf(out)), out, 0.62).mul(1.32), woven.mul(smoothstep(0.25, 0.95, up)).mul(h(77.7).mul(0.45).add(0.1)).mul(hero.oneMinus()).mul(on)).mul(crumple.mul(woven).mul(hero.mul(-0.4).add(1.5)).mul(shield.oneMinus()).mul(on).add(1));
    out = out.mul(mix(vec3(1), mix(vec3(0.62, 0.7, 0.66), vec3(1.3, 1.02, 0.72), smoothstep(0.36, 0.64, s.g.mul(0.35).add(wide.a.mul(0.4)).add(patch.mul(0.35)).add(0.12))), green.mul(0.75).mul(on))); // (an orc's hide: blotched, dark and leathery here, sallow there)
    // a shield has been struck: long hacks down to the bare wood, each its own, the paint gone round them
    const hack = (a, k) => { const t = h(a).mul(6.28), dir = vec2(cos(t), sin(t)), at = vec2(q.x, q.y.sub(1.12)).sub(vec2(h(a + 7.3).sub(0.5).mul(0.34), h(a + 13.1).sub(0.5).mul(0.5))), along = dot(at, dir), over = abs(dot(at, vec2(dir.y.negate(), dir.x))).add(abs(along).mul(0.075)); return smoothstep(near.px.mul(0.7).add(0.019), 0.006, over).mul(step(abs(along), 0.2)).mul(step(k, h(a + 21.7))); };
    const cuts = max(max(hack(33.1, 0.25), hack(57.9, 0.45)), hack(91.3, 0.6)).mul(shield).mul(hero.oneMinus()).mul(steel.oneMinus()).mul(on).toVar(); out = mix(out, mix(vec3(0.05, 0.035, 0.022), vec3(0.42, 0.29, 0.16), smoothstep(0.35, 0.95, cuts)), smoothstep(0.02, 0.3, cuts));
    const shot = shield.mul(step(0.6, abs(q.z))).toVar(); out = mix(out, mix(vec3(0.1, 0.066, 0.038), vec3(0.2, 0.185, 0.16), step(1.3, abs(q.z))), shot); // (an arrow in it: skins.js shields)
    high = h1.b.sub(0.5).mul(woven).mul(0.011).mul(crisp).add(h1.g.sub(0.5).mul(max(leather, body.mul(0.8))).mul(0.016)).add(h1.r.sub(0.5).mul(steel).mul(0.012)).add(crumple.mul(steel.mul(0.012).add(leather.mul(0.02)).add(woven.mul(shield.oneMinus()).mul(0.055)))).sub(cuts.mul(0.03)).mul(on);
  }
  // the light of a living thing gathers at its head and shoulders; its legs stand in the shade of all that is round them
  // (and the more so the further off he is: a light head over dark legs, so each man of a throng stands out from the one behind him)
  if (!hull) {
    out = out.mul(mix(float(1), mix(mix(mix(float(0.78), float(0.9), steel), float(0.46), far), mix(float(1.16), float(1.34), far), smoothstep(0, mix(float(1.5), float(1.7), fur), q.y)).mul(max(skin, green.mul(0.5)).mul(0.35).add(1)), on));
    out = max(mix(vec3(lumOf(out)), out, far.mul(steel.oneMinus()).mul(team.mul(-0.24).add(0.3)).sub(team.mul(hero.oneMinus()).mul(0.16)).mul(on).add(1)), 0); // (small things look greyer than they are; but a common man's coat was never dyed as pure as a toy)
  }
  // the red of a side stays a deep, full red whatever wear and sun do to it (2026-12-27: red cloaks in the evening sun were salmon pink: film lets a bright red go white); a cloak that gear.js hung on him has a dark, trodden hem,
  // a leader's a broad band of linen or gilt over it
  if (!hull) { const red = team.mul(step(c.b, c.r)).toVar(), top = max(out.r, 0.001), k = min(float(1), mix(float(0.25), float(0.185), far).div(top)), blue = team.mul(step(c.r, c.b)).toVar(); out = mix(out, vec3(out.r, min(out.g, out.r.mul(0.075)), min(out.b, out.r.mul(0.1))).mul(k), red.mul(on)).toVar();
    out = mix(out, vec3(min(out.r, out.b.mul(0.13)), min(out.g, out.b.mul(0.31)), out.b).mul(min(float(1), float(0.46).div(max(out.b, 0.001)))), blue.mul(on).mul(far.mul(0.45).add(0.4))).toVar(); // (nor does blue bleach to white)
    if (hang) { const cloak = step(abs(kit.sub(3)), 0.5), band = smoothstep(0.66, 0.68, hang).mul(smoothstep(0.86, 0.84, hang)).mul(hero).mul(cloak), tongue = smoothstep(0.35, 0.5, abs(fract(q.x.mul(9)).sub(0.5)).mul(2).add(hang.sub(0.76).mul(3))); out = mix(out, mix(vec3(0.34, 0.27, 0.14), vec3(0.1, 0.075, 0.045), tongue.mul(0.7)), band.mul(0.85).mul(on)); } }
  // what hangs lies in folds, the deeper the nearer to the hem: a surcoat, a cape, a horse's cloth were even sheets of felt (2026-12-27)
  // (a man's run down from his belt all round him, a horse's down its flanks: deep, dark valleys, broad ridges in the light; above the belt they are shallow)
  const sheetd = near ? near.shield.oneMinus() : float(1), lap = hang ? max(hang.sqrt(), team.mul(mix(float(0.42), smoothstep(1.62, 1.2, q.y).mul(0.95), fur))).mul(steel.oneMinus()).mul(sheetd).mul(on).toVar() : null, fall = hang ? mix(atan(q.x, q.z.add(0.001)).mul(8), q.z.mul(15).add(q.x.mul(6)), fur).add(sin(q.y.mul(3.4).add(seed.mul(17))).mul(1.1)).add(patch.mul(2.2)).toVar() : null, crease = hang ? sin(fall).mul(0.72).add(sin(fall.mul(1.83).add(1.3)).mul(0.4)).toVar() : null;
  if (hang) { out = out.mul(mix(float(1), mix(float(0.26), float(1.28), smoothstep(-0.9, 0.5, crease)), lap)); // (and towards the hem it is dark with what it has been dragged through, paler where that has dried)
    const hem = smoothstep(0.42, 1, hang.add(patch.mul(0.35)).add(crease.mul(0.06))).mul(steel.oneMinus()).mul(step(0.004, lumOf(mud))).mul(hero.mul(-0.6).add(1)).mul(h(51.3).mul(0.5).add(0.4)).mul(on).toVar(); out = mix(out, mix(out.mul(0.4), mud.mul(1.05).add(0.006), 0.62), hem); }
  // what the war did to it: soot and dirt in blotches, more the more it has been through
  const worn = min(hurt, mix(float(1), float(0.6), step(1, hurt))), soot = clamp(blot.add(worn.mul(hull ? 0.55 : 0.6)).add(speck.mul(0.16)).sub(0.93).mul(hull ? 1.7 : 2), 0, 1).mul(on).mul(hull ? champ.mul(0.5).oneMinus() : hero.mul(0.5).oneMinus()).toVar(); // (broad and soft: who still fights is not to look like a wreck)
  out = out.mul(soot.mul(mix(mix(float(0.5), float(0.34), team), float(0.25), steel)).oneMinus()).add(mud.mul(0.05).mul(soot));
  // dust on what faces the sky, then the mud: caked to the ankles, splashed to the knees, a few specks above
  // (no mud at all: it flies or swims; slush is so pale that a hull powdered with it like with dust would lose its side's colour)
  const pale2 = lumOf(mud), walks = step(0.004, pale2).mul(on).toVar(), snowy = smoothstep(0.2, 0.33, pale2);
  const dust = smoothstep(-0.1, 0.95, up).mul(h(3.7).mul(hull ? 0.16 : 0.12).add(hull ? 0.14 : 0.03)).mul(blot.add(0.35)).mul(walks).mul(mix(float(1), float(0.3), snowy)), dry = mud.mul(1.5).add(0.03);
  out = mix(out, dry, clamp(dust.mul((enamel ? max(max(team, steel).mul(0.65), enamel.mul(0.6)) : max(team, steel).mul(0.65)).oneMinus()), 0, 0.5)); // (enamel: how much of it wears its side's paint: the dust does not hide it)
  const deep = h(19.9).mul(h(43.1)).mul(hull ? 0.6 : 0.42).add(hull ? 0.42 : 0.05), line = q.y.add(patch.mul(hull ? 0.26 : 0.2)).add(speck.mul(0.09)).sub(enamel ? deep.mul(enamel.mul(-0.6).add(1)) : deep).toVar(); // (a hull whose number had it wade in to the deck was all pale mud, and nobody's)
  const caked = smoothstep(0.1, -0.08, line).mul(mix(float(0.8), float(0.5), enamel ? max(steel, enamel.mul(0.6)) : steel)), stain = smoothstep(hull ? 1.1 : 0.34, 0, line).mul(hull ? 0.6 : 0.42), splash = smoothstep(0.17, 0.34, speck.add(patch.mul(0.25))).mul(smoothstep(enamel ? mix(float(1.6), float(0.55), enamel) : hull ? 1.6 : 0.75, 0.05, line)).mul(hull ? 0.85 : 0.72), dirty = max(caked, splash).mul(walks).mul(mix(float(1), float(0.75), snowy)).toVar();
  out = mix(out, out.mul(0.5).add(mud.mul(0.42)), stain.mul(steel.mul(0.55).oneMinus()).mul(walks).mul(mix(float(1), float(0.45), snowy))); // (what has dried in the weave, under it one still sees what he wears)
  out = mix(out, hull ? mix(mud, dry.mul(1.1), smoothstep(-0.7, 0.1, line.add(patch.mul(0.6)))).mul(speck.mul(0.55).add(1)).mul(enamel ? enamel.mul(-0.45).add(1) : 1) : mud.mul(speck.mul(0.45).add(0.95)), dirty); // (on paint it stays low and wet: pale splashes up to the deck were a camouflage)
  // the dead: the dust settles on them
  const still = clamp(hurt.sub(1), 0, 1), cover = clamp(blot.add(still.mul(0.85)).sub(0.62).mul(2), 0, 1).mul(smoothstep(-0.4, 0.7, up)).mul(min(still.mul(8), 1).mul(on)).mul(0.42);
  out = mix(out, dry, cover);
  if (!hull) out = out.mul(mix(float(0.84), float(1.08), hero).mul(on).add(on.oneMinus()));
  out = out.mul(smoothstep(0.07, 0.1, mud.b).mul(0.16).mul(on).oneMinus()); // (on snow, whose mud alone is grey, they stand out dark, elsewhere light)
  if (!hull) out = out.mul(min(float(0.52).div(max(max(out.r, max(out.g, out.b)), 0.01)), 1)); // (nothing on him is whiter than chalk: a pale shoulder plate was a white ball)
  if (!hull) out = mix(out, mix(vec3(lumOf(out)), out, 0.7).mul(0.7), clamp(still.mul(6), 0, 1).mul(on)); // (and they fall back into the ground: the eye goes to those who still fight)
  const metal = steel.mul(dirty.oneMinus()).mul(rust.mul(0.7).oneMinus()).mul(soot.mul(0.35).oneMinus()).mul(cover.oneMinus()).toVar();
  return {
    c: out, steel: metal, dirty, flesh: vec3(0.42, 0.15, 0.09).mul(skin).add(vec3(0.19, 0.23, 0.05).mul(green)).mul(on), high, // (high: how far it stands out besides, metres)
    rough: mix(float(0.86).sub(max(smoothstep(0.03, 0.12, l).oneMinus().mul(own).mul(0.24), max(skin, green).mul(0.32).mul(hull ? 0 : 1))), h(37.7).mul(0.2).add(0.3).add(patch.mul(0.1)).add(speck.mul(near ? 0.02 : 0.06)).add(sheen), metal).add(dirty.mul(0.1)), // (dark leather has a dull sheen, skin a soft one)
    bend: (hang ? vec3(0.8, 0, 0.3).mul(cos(fall).add(cos(fall.mul(1.83).add(1.3)).mul(0.8))).mul(lap).mul(0.5) : vec3(0)).add(sin(at.yzx.mul(hull ? 7 : 17).add(sin(at.zxy.mul(hull ? 5 : 12).add(patch.mul(3))).mul(1.7)).add(speck.mul(hull ? 2.2 : 1.2))).mul(mix(float(hull ? 0.028 : 0.05), float(hull ? 0.05 : 0.075), metal))) // (waves through waves: a noise of its own would cost three times as much)
  };
}
