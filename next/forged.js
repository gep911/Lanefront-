// Empires Front 3D view: what the dwarves of the last Age are made of (2026-12-27): stone, iron and fire.
//   dressed   a face of stone as the mason leaves it: broad flat cuts, each leaning its own way, so every one takes the light otherwise
//   forged    their giant: three values and no more, or he falls apart into patches ("one no longer sees the form"): his plates are blocks of mid grey stone, large and calm; every rim that holds them is black iron, rubbed
//             bright here and there; one shoulder, the top of the other and the plates at his belt wear his side's old enamel, the other blocks only a painted line along their rim; and fire burns in his breast, behind his visor and in his
//             chimneys, all other joints hold cold slag. On his men what the page has in flat orange is a crust that breaks up over a slow glow, and what it has in clean yellow is old bronze
//   leant     a normal that leans by a slope one already knows (no heights read from pixel to pixel: no line of false light where two cuts meet)
import { Fn, If, abs, clamp, cos, cross, dFdx, dFdy, dot, exp, float, floor, fract, mat4, max, min, mix, positionView, select, sign, sin, smoothstep, vec2, vec3, vec4 } from 'three/tsl';

const LUM = vec3(0.299, 0.587, 0.114), any = (a, b) => fract(sin(a.mul(12.9898).add(b.mul(78.233))).mul(43758.5453));
// p: where on a flat face (in cuts: one is one long), n: a lot -> x, y: how this cut leans (-0.5 .. 0.5), z: a lot of its own, w: how far in from its edge
export const dressed = Fn(([p, n]) => {
  const at = floor(p).toVar(), f = fract(p).toVar(), best = vec4(9, 0, 0, 0).toVar(), next = float(9).toVar();
  for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
    const c = at.add(vec2(x, y)).toVar(), a = any(c.x.add(n), c.y.add(1.7)).toVar(), b = any(c.y.add(3.7), c.x.sub(n)).toVar(), d = vec2(x, y).add(vec2(a, b).mul(0.84).add(0.08)).sub(f).toVar(), l = dot(d, d).toVar(), was = best.x.toVar();
    next.assign(select(l.lessThan(was), was, min(next, l))); best.assign(select(l.lessThan(was), vec4(l, a, b, any(a.mul(7), b.mul(13))), best));
  }
  return vec4(best.y.sub(0.5), best.z.sub(0.5), best.w, next.sqrt().sub(best.x.sqrt()));
});
// N: the normal (of the view), hx, hy: how much the surface rises from this pixel to the next and to the one below (in the model's own measure), k: px of the view to one of these
export const leant = (N, hx, hy, k = 1) => Fn(() => {
  const px = dFdx(positionView).toVar(), py = dFdy(positionView).toVar(), n = vec3(N).toVar(), r1 = cross(py, n).toVar(), r2 = cross(n, px).toVar(), det = dot(px, r1).toVar(), g = sign(det).mul(r1.mul(hx).add(r2.mul(hy))).mul(k).toVar(), a = max(abs(det), 1e-6).toVar();
  return n.sub(g.mul(min(a.div(max(g.length(), 1e-6)).mul(0.9), 1)).div(a));
})();
// page: the colour of the page there, team: how much of it is his side's, side: that side's colour, q, N, n as above, px: metres a pixel covers, s, wide: two looks at the page of stuffs (near.js), line: what the page draws light or
// dark there, soft: the page's colour read so coarse that a rim shows a hand's breadth beside it, giant: 1 the giant, 0 a man, now: seconds (all of them nodes) -> { c, steel, rough, high (m), k: how much of it is this, fire: 1 where it is a crust over fire,
// glow: the light of it, hx, hy: how the cuts of his stone lean (leant) }
export const forged = o => { const M = forge4(o).toVar(); return { c: M[0].xyz, steel: M[1].x, rough: M[1].y, high: M[1].z, k: M[1].w, fire: M[2].x, hx: M[2].y, hy: M[2].z, glow: M[3].xyz }; };
const forge4 = o => Fn(() => {
  const { page, team, side, q, N, n, px, s, wide, line, soft, giant, now } = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.toVar()])); // (all that comes in is there before the branch)
  const l = dot(page, LUM).toVar(), hi = max(page.r, max(page.g, page.b)).toVar(), lo = min(page.r, min(page.g, page.b)), sat = hi.sub(lo).div(hi.add(0.004)).toVar(), gr = page.g.div(page.r.add(0.004)).toVar();
  const lava = smoothstep(0.76, 0.9, sat).mul(max(smoothstep(0.4, 0.32, gr).mul(smoothstep(0.3, 0.5, hi)), smoothstep(0.14, 0.07, gr).mul(smoothstep(0.04, 0.1, hi)))).mul(team.oneMinus()).toVar(), copper = smoothstep(0.62, 0.8, sat).mul(smoothstep(0.43, 0.34, gr)).mul(smoothstep(0.15, 0.22, gr)).mul(smoothstep(0.05, 0.1, hi)).mul(team.oneMinus()).toVar();
  const gold = max(smoothstep(0.42, 0.6, sat).mul(smoothstep(0.4, 0.47, gr)).mul(smoothstep(0.06, 0.14, l)), copper).mul(lava.oneMinus()).toVar(); // (copper: a dull orange between the two, their hammers' heads: it stood there like clay)
  const blot = wide.r.mul(0.45).add(wide.a.mul(0.55)).toVar();
  // old bronze: brown in its hollows, rubbed to gold where hands and weather get at it
  const rub = smoothstep(0.46, 0.68, s.r.mul(0.45).add(line.mul(1.7)).add(blot.mul(0.42))).toVar(), bronze = mix(vec3(0.105, 0.056, 0.022), vec3(0.4, 0.22, 0.07), rub).mul(s.r.mul(0.5).add(0.72)).toVar();
  const out = vec3(mix(page, bronze, gold.mul(mix(float(0.7), float(1), giant)))).toVar(), look = vec4(gold.mul(rub.mul(0.35).add(0.4)), mix(float(0.62), float(0.38), rub), 0, gold).toVar(), glow = vec3(0).toVar(); // (look: steel, rough, high, how much of it is this)
  // ---- the crust: plates of black slag that drift apart over the fire
  const flow = wide.g.mul(0.62).add(s.g.mul(0.38)).add(sin(q.y.mul(7).sub(now.mul(0.45)).add(q.x.mul(5))).mul(0.045)).toVar(), crack = smoothstep(0.085, 0.012, abs(flow.sub(0.5))).toVar(), hot = smoothstep(0.35, 0.95, crack.mul(0.8).add(sin(now.mul(0.9).add(q.x.mul(6)).add(q.y.mul(4))).mul(0.14).add(0.14))).toVar();
  const melt = mix(vec3(0.42, 0.03, 0.003), mix(vec3(1.15, 0.17, 0.014), vec3(1.7, 0.6, 0.1), hot), crack).mul(mix(float(0.24), float(1), max(crack, smoothstep(0.42, 0.62, flow).mul(0.55)))).toVar();
  const slope = vec2(0).toVar(), qx = dFdx(q).toVar(), qy = dFdy(q).toVar(), heat = float(1).toVar(); // (heat: how much of the crust still burns)
  If(giant.greaterThan(0.5), () => {
    const a = abs(N).toVar(), top = a.y.greaterThan(max(a.x, a.z)), end = a.z.greaterThan(a.x), flat = v => select(top, v.xz, select(end, v.xy, v.zy)), p = flat(q).toVar(), face = select(top, float(5.3), select(end, float(13.1), float(29.7))).add(floor(n.mul(89))).toVar(), up = clamp(N.y, 0, 1).toVar();
    // where one is on him: his heart, his eyes, the shoulder and the plates that wear his side's enamel
    const breast = q.sub(vec3(-0.055, 1.275, 0.33)).toVar(), dh = vec2(breast.x, breast.y).length().toVar(), front = smoothstep(-0.02, 0.12, q.z).toVar(), eyes = q.sub(vec3(-0.03, 1.635, 0.3)).mul(vec3(0.5, 1.5, 0.7)).length().toVar(), flue = smoothstep(1.8, 1.9, q.y).toVar();
    const his = side.mul(1.15).toVar(), proud = max(smoothstep(0.13, 0.2, q.x).mul(smoothstep(1.0, 1.06, q.y)), smoothstep(0.24, 0.3, q.x.negate()).mul(smoothstep(1.32, 1.36, q.y))).mul(smoothstep(1.66, 1.6, q.y)).toVar(), apron = smoothstep(1.0, 0.96, q.y).mul(smoothstep(0.44, 0.5, q.y)).toVar(), own = team.mul(max(proud, apron)).toVar();
    // how near a rim is: the page read coarse has the gold of the rims in it
    const sh = max(soft.r, max(soft.g, soft.b)).toVar(), trim = smoothstep(0.2, 0.52, sh.sub(min(soft.r, min(soft.g, soft.b))).div(sh.add(0.004))).mul(gold.oneMinus()).toVar(), crest = max(smoothstep(1.69, 1.73, q.y).mul(smoothstep(0.3, 0.24, abs(q.x))).mul(flue.oneMinus()), max(smoothstep(0.26, 0.22, dh).mul(front), smoothstep(0.1, 0.08, abs(q.x.add(0.05))).mul(smoothstep(0.84, 0.87, q.y)).mul(smoothstep(1.02, 0.99, q.y)))).toVar();
    // ---- stone: broad cuts of the chisel, each leaning its own way; fine strokes along them close by; a crack here and there; the arris knocked pale; soot under every rim and round fire
    const CUT = 0.115, F = dressed(p.div(CUT).add(wide.g.sub(0.5).mul(0.5)), face).toVar(), far = smoothstep(0.05, 0.02, px).toVar(), near = smoothstep(0.012, 0.004, px).toVar(), turn = F.z.mul(3.1).toVar(), along = p.x.mul(cos(turn)).add(p.y.mul(sin(turn))).toVar(), stroke = sin(along.mul(210).add(wide.r.mul(14))).mul(0.5).add(0.5).toVar();
    const crack = smoothstep(0.014, 0.003, abs(wide.g.mul(0.55).add(wide.a.mul(0.45)).sub(0.5))).mul(smoothstep(0.4, 0.6, wide.b.add(s.a.sub(0.5).mul(0.4)))).mul(near.mul(0.6).add(0.4)).toVar(), arris = smoothstep(0.1, 0.02, F.w).mul(smoothstep(0.35, 0.65, s.r)).mul(near).toVar();
    const stone = mix(vec3(0.112, 0.106, 0.096), vec3(0.07, 0.07, 0.074), smoothstep(0.3, 0.72, blot)).mul(F.z.sub(0.5).mul(mix(float(0.16), float(0.34), far)).add(1)).mul(s.r.mul(0.5).add(s.g.mul(0.3)).add(0.6)).mul(mix(float(1), stroke.mul(0.2).add(0.9), near)).mul(up.mul(0.12).add(0.94)).toVar();
    stone.addAssign(vec3(0.07, 0.067, 0.06).mul(arris)); stone.mulAssign(crack.mul(0.72).oneMinus());
    stone.assign(mix(stone, his.mul(0.3).mul(s.r.mul(0.6).add(0.6)), team.mul(own.oneMinus()).mul(smoothstep(0.24, 0.5, trim)).mul(smoothstep(0.62, 0.5, blot.add(s.g.sub(0.5).mul(0.4)))).mul(0.85))); // (a block that the page has in white: stone like the rest, with a painted line along its rim)
    stone.mulAssign(trim.mul(0.5).oneMinus()); stone.mulAssign(clamp(line.mul(2.2).add(1), 0.5, 1.3));
    // ---- his side's enamel, fired on iron: chipped at the rims, down to the metal in places, dull with smoke
    const chip = smoothstep(0.55, 0.63, blot.mul(0.62).add(s.g.mul(0.3)).add(trim.mul(0.24))).toVar(), u = p.x.mul(52).add(wide.g.mul(2.4)).toVar(), i = floor(u).toVar(), run = smoothstep(0.4, 0.95, mix(any(i, face), any(i.add(1), face), smoothstep(0, 1, fract(u)))).mul(wide.b.mul(0.7).add(0.35)).toVar(); // (run: what the rain washed down over it)
    const enamel = mix(mix(his, vec3(dot(his, LUM)), 0.16).mul(0.27).mul(s.r.mul(0.35).add(wide.a.mul(0.75)).add(0.3)).mul(up.mul(0.3).add(0.88)), vec3(0.052, 0.034, 0.024).mul(s.r.add(0.5)), max(chip.mul(0.92), run.mul(0.62))).toVar();
    enamel.assign(mix(enamel, vec3(0.3, 0.27, 0.21).mul(s.r.mul(0.6).add(0.5)), smoothstep(0.2, 0.27, trim).mul(smoothstep(0.42, 0.35, trim)).mul(max(chip, run.mul(0.7)).oneMinus()).mul(0.55)).mul(smoothstep(0.4, 0.75, trim).mul(0.6).oneMinus()));
    // ---- iron: what holds the blocks. Black, brown where it rusts, bright where it is rubbed; bronze only on his crown, round his heart and on his buckle
    const wear = smoothstep(0.02, 0.09, line).mul(smoothstep(0.42, 0.62, s.r.mul(0.6).add(wide.r.mul(0.4)))).toVar(), rust = smoothstep(0.54, 0.7, blot.add(s.g.sub(0.5).mul(0.5))).toVar(), iron = mix(mix(vec3(0.034, 0.032, 0.032), vec3(0.085, 0.036, 0.016), rust.mul(0.6)).mul(s.r.mul(1.1).add(0.45)), vec3(0.24, 0.235, 0.225), wear.mul(0.75)).toVar();
    const brass = max(gold, trim.mul(0.9)).mul(crest).mul(lava.oneMinus()).toVar(), old = smoothstep(0.25, 0.95, s.r.mul(0.35).add(line.mul(1.2)).add(blot.mul(0.6))).toVar(), metal = mix(vec3(0.1, 0.058, 0.026), vec3(0.29, 0.168, 0.064), old).mul(s.r.mul(0.3).add(0.85)).toVar(), band = gold.mul(crest.oneMinus()).toVar(), dark = smoothstep(0.03, 0.012, l).mul(gold.oneMinus()).toVar(); // (dark: what the page has nearly black: the barrels, the grate)
    const pipe = max(smoothstep(1.66, 1.72, q.y).mul(smoothstep(0.14, 0.06, q.z)), smoothstep(0.92, 0.88, q.y).mul(smoothstep(0.36, 0.41, abs(q.x)))).mul(gold.oneMinus()).toVar(); // (chimneys and forearms are iron through and through)
    const body = mix(stone, enamel, own).toVar(); body.assign(mix(body, iron.mul(1.15), max(pipe, dark)));
    body.assign(mix(body, vec3(0.018, 0.016, 0.015), smoothstep(1.78, 1.95, q.y.add(blot.sub(0.5).mul(0.2))).mul(pipe).mul(0.85))); // (soot up to the mouths of his chimneys)
    body.assign(mix(body, vec3(0.02, 0.018, 0.017), smoothstep(0.36, 0.2, dh.add(blot.sub(0.5).mul(0.24))).mul(front).mul(0.6))); // (and round his heart)
    out.assign(mix(mix(body, iron, band), metal, brass));
    const met = max(band, max(pipe, dark)).toVar(); look.assign(vec4(max(met.mul(mix(float(0.75), float(0.35), rust)), brass.mul(old.mul(0.35).add(0.45))).add(own.mul(chip).mul(met.oneMinus()).mul(0.5)), mix(mix(mix(float(0.9), float(0.5), own.mul(chip.oneMinus())), float(0.44), met), mix(float(0.6), float(0.4), old), brass).add(s.r.sub(0.5).mul(-0.14)), gold.mul(0.012).add(s.r.sub(0.5).mul(0.005)).add(stroke.mul(0.003).mul(near).mul(met.oneMinus()).mul(own.oneMinus())).sub(crack.mul(0.008)).sub(chip.mul(own).mul(0.004)).mul(smoothstep(0.03, 0.01, px)), 1));
    const lean = F.xy.mul(0.62).mul(far.mul(0.55).add(0.45)).mul(met.oneMinus()).mul(gold.oneMinus()).mul(own.mul(0.8).oneMinus()).mul(lava.oneMinus()).toVar(); slope.assign(vec2(dot(lean, flat(qx)), dot(lean, flat(qy))));
    // ---- fire: his heart, his eyes, the mouths of his chimneys and of his gun; a breath of it in the crust about his heart; every other joint is cold slag
    const beat = sin(now.mul(1.9)).mul(0.5).add(0.5).toVar(), core = smoothstep(0.17, 0.02, dh).mul(front).toVar(), eye = smoothstep(0.15, 0.05, eyes).toVar(), muzzle = smoothstep(0.62, 0.52, q.y).mul(smoothstep(0.36, 0.42, abs(q.x))).toVar();
    heat.assign(max(max(core.mul(beat.mul(0.25).add(0.95)), eye.mul(1.25)), max(flue.mul(0.8), muzzle.mul(0.5))).add(exp(dh.mul(dh).mul(-16)).mul(front).mul(beat.mul(0.3).add(0.3))).add(0.012));
    melt.assign(mix(melt, vec3(1.9, 0.62, 0.1).mul(mix(float(0.55), float(1.25), smoothstep(0.35, 0.65, flow))), max(core.mul(0.8), eye)));
    glow.assign(out.mul(vec3(2.6, 0.62, 0.1)).mul(exp(dh.mul(dh).mul(-11)).mul(front).mul(beat.mul(0.4).add(0.8)).mul(0.75).mul(clamp(N.z.mul(0.7).add(0.45), 0, 1)).add(smoothstep(0.2, 0.05, eyes).mul(0.3))).mul(lava.oneMinus())); // (what stands about the fire is lit by it)
  });
  melt.mulAssign(heat);
  return mat4(vec4(mix(out, vec3(0.022, 0.014, 0.011).mul(s.r.add(0.5)), lava), 1), vec4(look.x.mul(lava.oneMinus()), mix(look.y, float(0.8), lava), look.z.add(crack.mul(-0.01).mul(lava)), max(look.w, lava)), vec4(lava, slope.x, slope.y, 0), vec4(glow.mul(lava.oneMinus()).add(melt.mul(lava)), 0));
})();
