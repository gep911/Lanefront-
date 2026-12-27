// Empires Front 3D view: what one sees of a machine or a soldier from right in front of them (2026-12-26, against pictures of the great games: "worn materials that
// hold up at any size"; "a hull on its back is a bare dark slab"). The models' own pages end at a finger's breadth; below that this goes on:
//   laidOn    the small page of patina.js (grain and pits, blotches, chips, runs) laid on a model by the way its faces look: nothing stretches or swims
//   belly     the underside, that only a wreck shows: ribs, the shaft's tunnel, covers and bolts
//   stuff     what men, beasts and flags are made of, from scans of the real things: steel, leather, cloth, and how crumpled cloth lies
//   bumped    a normal bent by any height (metres on the model)
//   livery    whose it is: the plates of whatever drives or walks in its own side's steel, steel blue or oxblood; coat: the paint of a plane, by its land and its own number; sewn, envelope: an airship's; brass: old gilding; mired: mud to a giant's knees; riddled: holes shot in a hull; furnace: the fire behind a grate
//   burntHull a hull after the fire: soot, ash on its upper sides, then rust and dust; its plates (sheets) fall off one by one, and what still burns inside shows through joints and holes
import * as THREE from 'three/webgpu';
import { Fn, If, abs, atan, clamp, cross, dFdx, dFdy, dot, float, floor, fract, mat4, max, min, mix, mod, positionView, pow, select, sign, sin, smoothstep, step, texture, vec2, vec3, vec4 } from 'three/tsl';
import { detail } from './patina.js';

// The page of stuffs (assets/next/stuff.json, tools/bake-stuff.py; CC0 scans of Poly Haven): R hammered steel, scratched and dull in patches, G leather with its scuffs and creases, B a coarse weave,
// A how high crumpled cloth lies. All about 0.5 in the middle. A plain grey one stands in for it until it is there
const SIDE = 512; let sheet = null;
export function stuff() {
  if (sheet) return sheet;
  const t = sheet = new THREE.DataTexture(new Uint8Array(SIDE * SIDE * 4).fill(128), SIDE, SIDE, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  readStuff(t).catch(e => console.warn('stuff', e && e.message || e)); return t;
}
async function readStuff(t) {
  const doc = await (await fetch(new URL('../assets/next/stuff.json', import.meta.url).href)).json(), n = doc.size, o = t.image.data; if (n !== SIDE) throw new Error('size ' + n);
  for (const [c, k] of ['steel', 'leather', 'cloth', 'folds'].entries()) {
    const b = atob(doc[k]), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    const im = await createImageBitmap(new Blob([u], { type: 'image/webp' }), { colorSpaceConversion: 'none' }), cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(n, n) : Object.assign(document.createElement('canvas'), { width: n, height: n }), x = cv.getContext('2d', { willReadFrequently: true });
    x.drawImage(im, 0, 0); if (im.close) im.close(); const d = x.getImageData(0, 0, n, n).data; for (let i = 0; i < d.length; i += 4) o[i + c] = d[i];
    await new Promise(go => setTimeout(go)); // (one at a time, so that no picture waits for it)
  }
  t.needsUpdate = true;
}

// P: where on the model, N: which way its face looks there (both the model's own) -> (u, v, e, soft): the page, one tile u wide and v high (in P's measure), moved by e, soft: how much coarser it is read
// (heights that are bent into light want about 2.5, or every pixel pair glitters)
export const laidOn = (P, N, from = null) => {
  const a = abs(N), up = a.y.greaterThan(max(a.x, a.z)), side = a.x.greaterThan(a.z), flat = v => select(up, v.xz, select(side, v.zy, v.xy)), q = flat(P).toVar(), qx = flat(dFdx(P)).toVar(), qy = flat(dFdy(P)).toVar(), T = texture(from || detail());
  return (u, v, e = 0, soft = 1) => { const k = vec2(1 / u, 1 / v); return T.sample(q.mul(k).add(e)).grad(qx.mul(k).mul(soft), qy.mul(k).mul(soft)); };
};

const bar = (d, w, e) => smoothstep(float(w).sub(e), float(w).add(e), d).oneMinus(), any = (a, b) => fract(sin(a.mul(12.9898).add(b.mul(78.233))).mul(43758.5453));
// q: metres on the model (x ahead, y up, z across), px: metres a pixel covers. -> x: how high it stands out (m), y: how light it is, z: a bolt or an edge rubbed bare, w: oil
export const belly = Fn(([q, px]) => {
  const e = max(px.mul(0.8), 0.008).toVar(), W = 0.84, bx = q.x.div(W).toVar(), dx = abs(fract(bx).sub(0.5)).mul(W).toVar(), az = abs(q.z).toVar(), s = sign(q.z);
  const rib = bar(dx, 0.055, e).toVar(), shaft = bar(az, 0.17, e.add(0.03)).toVar(), rail = bar(abs(az.sub(0.66)), 0.05, e).toVar(), frame = max(max(rib, rail), shaft).toVar();
  const k = any(floor(bx.add(0.5)).add(0.37), s.add(2.1)).toVar(), ox = abs(fract(bx.add(0.5)).sub(0.5)).mul(W).toVar(), cover = bar(max(ox, abs(az.sub(0.41))), 0.15, e).mul(k.greaterThan(0.45).select(float(1), float(0))).toVar(); // (a cover between two ribs, on some plates)
  const bz = abs(fract(q.z.div(0.13)).sub(0.5)).mul(0.13), bolt = max(bar(vec2(dx.sub(0.1), bz).length(), 0.02, e.mul(0.7)), bar(vec2(ox.sub(0.12), abs(az.sub(0.41)).sub(0.12)).length(), 0.018, e.mul(0.7)).mul(cover)).mul(smoothstep(0.012, 0.03, px).oneMinus()).toVar();
  const shade = max(max(bar(dx, 0.13, 0.06), bar(abs(az.sub(0.66)), 0.12, 0.06)), max(bar(az, 0.27, 0.09), bar(max(ox, abs(az.sub(0.41))), 0.19, 0.03).mul(cover.oneMinus()).mul(k.greaterThan(0.45).select(float(1), float(0))))).mul(frame.oneMinus());
  return vec4(max(rib.mul(0.05), max(rail.mul(0.055), shaft.mul(0.09))).add(cover.mul(0.018)).add(bolt.mul(0.022)), k.mul(0.34).add(0.8).mul(shade.mul(0.6).oneMinus()).mul(frame.mul(0.28).add(1)), max(bolt, max(abs(rib.sub(0.5)).mul(-2).add(1), abs(rail.sub(0.5)).mul(-2).add(1)).mul(0.5)), bar(abs(az.sub(0.2)), 0.12, 0.1));
});

// A giant's armour, where one plate of its page covers a third of the picture (2026-12-27): sheets in courses, a seam between them and rivets along it. q: metres on the model, N: which way it faces
// there, px: metres a pixel covers, k: how much of it -> x: the seam, y: its lit lip, z: a rivet, w: the sheet's own shade (0 .. 1)
export const plated = Fn(([q, N, px, k]) => {
  const out = vec4(0, 0, 0, 0.5).toVar();
  If(k.greaterThan(0.01), () => {
    const a = abs(N), p = select(a.y.greaterThan(max(a.x, a.z)), q.xz, select(a.x.greaterThan(a.z), q.zy, q.xy)).toVar(), e = max(px, 0.005).toVar(), H = 1.3, W = 2.1;
    const v = p.y.div(H).add(0.31).toVar(), row = floor(v).toVar(), u = p.x.div(W).add(any(row, float(3.7))).toVar(), dv = float(0.5).sub(abs(fract(v).sub(0.5))).mul(H).toVar(), du = float(0.5).sub(abs(fract(u).sub(0.5))).mul(W).toVar(), d = min(du, dv).toVar();
    const t = abs(fract(select(du.lessThan(dv), p.y, p.x).div(0.2)).sub(0.5)).mul(0.2), r = vec2(t, d.sub(0.085)).length();
    out.assign(vec4(bar(d, 0.014, e), bar(abs(d.sub(0.034)), 0.008, e), bar(r, 0.021, e.mul(0.7)).mul(smoothstep(0.03, 0.014, px)), any(row.add(3.1), floor(u))));
    out.xyz.mulAssign(k);
  });
  return out;
});

// the normal N (of the view) bent by a height h (in the model's own measure times k: px of the view), as it changes from pixel to pixel
export const bumped = (h, N, k = 1) => Fn(() => {
  const H = float(h).toVar(), hx = dFdx(H), hy = dFdy(H), px = dFdx(positionView).toVar(), py = dFdy(positionView).toVar(), n = vec3(N).toVar(), r1 = cross(py, n).toVar(), r2 = cross(n, px).toVar(), det = dot(px, r1).toVar(), g = sign(det).mul(r1.mul(hx).add(r2.mul(hy))).mul(k).toVar(), a = max(abs(det), 1e-6).toVar();
  return n.sub(g.mul(min(a.div(max(g.length(), 1e-6)).mul(0.9), 1)).div(a));
})();

// The coat of paint a hull wears to war (2026-12-27, the critics: "tanks one flat tan", "walkers padded toys", "a camouflage of square pixels"). Three coats for each land, by the machine's own
// number, laid on in broad patches with a brush: olive, field grey and earth where it is green; whitewash worn off over olive in the snow; sand, ochre and dusty olive in the red dust; what flies is
// dark above and pale below. Only what the page paints as hull (green, khaki, tan) takes it: steel, brass, wood, cloth and its side's colours stay. The page's own light and dark lies in it.
// c: as painted till now, kept: what must stay, page: how light the page is there against its surroundings (1: as they are), q: metres on the model, N: which way it faces there, n: its number (0 .. 31),
// land: 0 .. 4, broad: a look at the page of patina.js, px: metres a pixel covers, gap: where plates meet, worn: rubbed edges, pale: whether its cream plates are painted over too -> xyz: the colour, w: how much of it is such paint
const LUM = vec3(0.299, 0.587, 0.114), of3 = (k, a, b, c) => select(k.lessThan(0.5), vec3(...a), select(k.lessThan(1.5), vec3(...b), vec3(...c)));
export const coat = ({ c, kept, page, q, N, n, land, broad, px, gap, worn, pale }) => Fn(() => {
  const l = max(dot(c, LUM), 0.002).toVar(), hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b)), rg = c.r.div(c.g.add(0.003)).toVar(), hull = smoothstep(0.15, 0.27, hi.sub(lo).div(hi.add(0.004))).mul(smoothstep(1.7, 1.5, rg)).mul(smoothstep(0.7, 0.86, rg)).mul(smoothstep(1.02, 0.88, c.b.div(c.g.add(0.003)))).mul(kept.oneMinus()).toVar();
  if (pale) hull.assign(max(hull, smoothstep(0.13, 0.24, l).mul(smoothstep(0.42, 0.3, hi.sub(lo).div(hi.add(0.004)))).mul(smoothstep(0.95, 1, rg)).mul(kept.oneMinus()).mul(0.9))); // (cream and white plates too: two pale walkers in the middle of a night battle looked like padded toys)
  const k = mod(n, 3).toVar(), s = n.mul(1.618), air = step(3.5, land).toVar(), snow = step(1.5, land).mul(step(land, 2.5)).toVar(), dust = step(2.5, land).mul(step(land, 3.5)).toVar();
  // two hues a coat: what lies all over, and the patches
  const all = mix(mix(mix(of3(k, [0.104, 0.098, 0.046], [0.112, 0.114, 0.084], [0.15, 0.115, 0.064]), of3(k, [0.1, 0.1, 0.066], [0.125, 0.128, 0.12], [0.082, 0.08, 0.05]), snow), of3(k, [0.255, 0.18, 0.1], [0.19, 0.122, 0.062], [0.13, 0.112, 0.062]), dust), of3(k, [0.094, 0.092, 0.054], [0.125, 0.14, 0.15], [0.2, 0.152, 0.09]), air).toVar();
  const over = mix(mix(mix(of3(k, [0.036, 0.042, 0.022], [0.05, 0.043, 0.03], [0.05, 0.053, 0.028]), of3(k, [0.05, 0.052, 0.034], [0.062, 0.064, 0.058], [0.044, 0.044, 0.03]), snow), of3(k, [0.115, 0.062, 0.034], [0.066, 0.058, 0.036], [0.07, 0.043, 0.027]), dust), of3(k, [0.04, 0.045, 0.028], [0.056, 0.068, 0.078], [0.09, 0.066, 0.04]), air);
  const u = q.x.mul(1.75).add(sin(q.z.mul(2.1).add(s.mul(1.7))).mul(1.1)).add(q.y.mul(1.2)).add(s.mul(2.3)), v = q.z.mul(2.3).add(sin(q.x.mul(1.5).add(s)).mul(1.2)).sub(q.y.mul(0.9)).add(s.mul(3.1)), e = max(px.mul(1.6), 0.05);
  const patch = smoothstep(e.negate(), e, sin(u).add(sin(v).mul(0.85)).add(broad.r.sub(0.5).mul(0.9)).sub(0.28)).toVar();
  let o = mix(all, over, patch.mul(0.9));
  o = mix(o, vec3(0.2, 0.225, 0.24), smoothstep(-0.05, -0.45, N.y).mul(air)); // (the belly of what flies: the sky's colour)
  // whitewash, slapped on by hand and worn off again: thin low down and at the edges, whole on what looks up
  const lime = smoothstep(0.36, 0.6, broad.g.mul(0.55).add(broad.r.mul(0.35)).add(N.y.mul(0.1)).add(q.y.mul(0.035)).add(sin(u.mul(0.7).add(v.mul(0.5))).mul(0.1))).mul(worn.mul(0.85).oneMinus()).mul(gap.mul(0.7).oneMinus()).mul(smoothstep(0.35, 1.1, q.y)).mul(snow).mul(select(k.lessThan(0.5), float(0.9), select(k.lessThan(1.5), patch.mul(0.9), float(0.3)))).toVar();
  o = mix(o, vec3(0.6, 0.61, 0.6), lime);
  o = o.mul(clamp(pow(page, 1.5), 0.45, 1.55)).mul(mix(float(1), clamp(pow(l.div(0.14), 0.4), 0.6, 1.35), 0.45)).mul(broad.g.mul(0.3).add(0.85)); // (the page's own painting: joints dark, rims light; and sun and rain have faded it in broad places)
  return vec4(mix(c, o, hull.mul(0.94)), hull);
})();

// Whose is it? (2026-12-27, four critics: "ochre tanks on ochre mud, found only by their flags", "blue hulls bleach to cream toys".) Every plate of what drives or walks wears its side's own steel: steel blue, slate or navy
// for one side, oxblood, brick or crimson for the other, by its number: one dark, plain coat over hull, turret and shoulders, not a tint over all. What is not plate stays bare: running gear, joints, the inside of a gun's
// mouth, what looks down; there is dull steel, canvas and leather. No cream anywhere: ivory masks are forged steel, white hulls are painted over. The side's bright cloth and signs stand on it.
// c: as painted till now, page: the page's own colour (or that of a thing hung on it: plain 1), lit: how light the page is there against its surroundings, kept: what must stay (cloth, lights), side: its owner's colour,
// q, N, n, broad, fine, sky, gap: as everywhere here, body: 1 hull, turret, legs, barrel: 0 .. 1 along a gun, -1 none, leg: 1 a giant's leg, link: a track, champ: 1 a giant -> xyz: the colour, w: how much of it is such paint
const BLUED = [[0.021, 0.049, 0.108], [0.026, 0.046, 0.086], [0.012, 0.028, 0.07]], BLOODED = [[0.077, 0.0114, 0.0096], [0.088, 0.0205, 0.0142], [0.053, 0.0078, 0.0083]]; // (steel blue, slate, navy; oxblood, brick, crimson: the light on a fight makes them half as pure again)
export const livery = ({ c, page, lit, kept, plain, side, q, N, n, body, barrel, leg, link, champ, broad, fine, sky, gap, age = 3, race = null }) => Fn(() => {
  const v = vec3(page).toVar(), l = max(dot(v, LUM), 0.002).toVar(), hi = max(v.r, max(v.g, v.b)).toVar(), lo = min(v.r, min(v.g, v.b)), sat = hi.sub(lo).div(hi.add(0.004)).toVar(), rg = v.r.div(v.g.add(0.003)).toVar(), bg = v.b.div(v.g.add(0.003)).toVar(), bare = plain.oneMinus(), sandy = age === 4 && (!race || race === 'hum');
  const olive = smoothstep(1.16, 1.02, rg).mul(smoothstep(0.9, 0.7, bg)).mul(smoothstep(0.15, 0.27, sat)).toVar(), tan = smoothstep(1, 1.08, rg).mul(smoothstep(1.62, 1.45, rg)).mul(smoothstep(0.3, 0.42, sat)).mul(smoothstep(0.9, 0.7, bg)).mul(smoothstep(0.1, 0.2, l)).toVar(), grey = smoothstep(0.45, 0.33, sat).mul(smoothstep(0.012, 0.035, l)).mul(bare).toVar();
  const gold = golden(v, age === 5 && race !== 'orc').mul(sandy ? smoothstep(0.36, 0.26, v.b.div(hi.add(0.004))) : 1).mul(kept.oneMinus()).toVar(), on = max(body, select(barrel.lessThan(0), float(0), smoothstep(0.86, 0.8, barrel))).toVar();
  // (grey plate: painted where the brush got to: not in its joints, not from below)
  let hull = max(olive, grey.mul(on).mul(smoothstep(0.2, 0.42, sky.add(N.y.mul(0.12)).add(broad.r.sub(0.5).mul(0.3)))).mul(smoothstep(-0.5, 0, N.y)));
  if (sandy) hull = max(hull, tan.mul(bare)); if (race === 'orc') hull = max(hull, smoothstep(1.35, 1.6, rg).mul(smoothstep(0.4, 0.6, sat)).mul(on).mul(bare));
  const h = hull.mul(leg.mul(champ).mul(smoothstep(0.6, 0.25, N.y)).mul(0.94).oneMinus()).mul(kept.oneMinus()).mul(gold.oneMinus()).mul(link.oneMinus()).toVar(); // (a giant's shins and feet are bare: what one looks down on is painted)
  const k = mod(n, 3).toVar(), red = step(side.b, side.r).toVar(), tone = mix(of3(k, ...BLUED), of3(k, ...BLOODED), red).toVar();
  let o = tone.mul(clamp(pow(lit, 1.5), 0.45, 1.5)).mul(clamp(pow(l.div(0.14), 0.3), 0.72, 1.22)).mul(broad.g.mul(0.34).add(0.83)).mul(mix(float(0.72), float(1.14), smoothstep(-0.25, 0.8, N.y))).toVar(); // (the page's painting lies in it; the sun has faded what it falls on, in broad places)
  o = mix(o, mix(vec3(dot(o, LUM)), o, 0.72).mul(1.3), smoothstep(0.52, 0.72, broad.g.mul(0.7).add(fine.g.mul(0.3))).mul(smoothstep(0.3, 0.9, N.y)).mul(0.5)); // (chalky where rain and boots have been at it)
  let out = mix(c, o, h.mul(0.96));
  const rest = h.oneMinus().mul(kept.oneMinus()).mul(gold.oneMinus()).toVar(), roped = age === 5 ? smoothstep(0.94, 1, rg).mul(smoothstep(1.9, 1.6, rg)).mul(smoothstep(0.3, 0.42, sat)).mul(smoothstep(0.9, 0.7, bg)).mul(smoothstep(0.05, 0.1, l)).mul(bare).mul(rest) : float(0), cloth = tan.mul(sandy || age === 5 ? plain : 1).mul(rest).mul(smoothstep(0.12, 0.2, l)).toVar(), ivory = max(roped, smoothstep(0.2, 0.34, l).mul(smoothstep(0.56, 0.42, sat)).mul(rest).mul(cloth.oneMinus())).toVar(); // (roped: in the last Age what the page paints yellow is trim, not canvas: where it is no gold it is steel)
  out = mix(out, c.div(max(dot(c, LUM), 0.01)).mul(0.135).mul(fine.r.mul(0.6).add(0.7)), cloth); out = mix(out, vec3(0.1, 0.104, 0.112).mul(fine.r.mul(0.8).add(0.6)).mul(clamp(lit, 0.5, 1.4)), ivory); // (canvas has seen the war; a mask of ivory is a mask of steel)
  out = mix(out, vec3(0.066, 0.068, 0.073).mul(fine.r.mul(0.7).add(0.65)).mul(clamp(lit, 0.5, 1.5)), grey.mul(rest).mul(leg.mul(champ)).mul(ivory.oneMinus()).mul(0.7)); // (bare forged plate)
  return vec4(out, h);
})();
// Where a smith would gild (round 10: "lumpy yellow piping on every plate looks like icing"): a giant's breast and crest and the front edge of his shoulders, on a tank here and there; every other edge is worn steel
export const gilded = ({ q, N, champ, broad, bend }) => mix(smoothstep(0.35, 0.7, N.x).mul(smoothstep(0.5, 0.62, broad.g)), max(smoothstep(0.2, 0.55, N.x).mul(smoothstep(1.35, 0.8, abs(q.z))).mul(smoothstep(2.6, 3.1, q.y)), max(smoothstep(0.4, 0.2, abs(q.z)).mul(smoothstep(3.4, 4, q.y)), smoothstep(0.5, 0.8, N.x).mul(smoothstep(1.7, 2, abs(q.z))).mul(smoothstep(4.6, 5, q.y)).mul(0.85))), champ).mul(smoothstep(-0.5, 0.1, bend));

// The envelope of an airship (2026-12-27: "vary bands and patches"): sewn of many sheets, no two bleached alike; some are new, some are patches of another cloth with a seam round them. One ship
// is raw canvas, one tarred brown, one doped slate grey: from any distance no two of a wing are the same. c: as painted, kept: what must stay, q, N, n, px as above -> the colour
export const sewn = ({ c, kept, q, N, n, px, broad }) => Fn(() => {
  const l = max(dot(c, LUM), 0.002).toVar(), hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b)), cloth = smoothstep(0.16, 0.34, l).mul(smoothstep(0.62, 0.44, hi.sub(lo).div(hi.add(0.004)))).mul(kept.oneMinus()).toVar(), k = mod(n, 3).toVar();
  const u = q.x.div(1.55).add(n.mul(0.37)).toVar(), v = atan(N.z, N.y).div(0.449).add(0.5).toVar(), iu = floor(u).toVar(), iv = floor(v).toVar(), a = any(iu.add(n), iv.add(3.3)).toVar(), b = any(iu.add(7.7), iv.sub(n)).toVar(), du = float(0.5).sub(abs(fract(u).sub(0.5))).mul(1.55), dv = float(0.5).sub(abs(fract(v).sub(0.5))).mul(0.9), seam = bar(min(du, dv), 0.028, max(px, 0.012)).toVar();
  const tone = of3(k, [0.9, 0.85, 0.74], [0.5, 0.4, 0.27], [0.33, 0.355, 0.385]).mul(a.mul(0.34).add(0.78)), odd = step(0.88, b), other = mix(vec3(0.5, 0.36, 0.22), vec3(0.36, 0.4, 0.36), step(0.5, a)).mul(l.mul(1.05).add(0.05)).div(0.55);
  let o = mix(c.mul(tone), other, odd.mul(0.85)); o = o.mul(mix(float(1), float(0.62), seam.mul(odd.mul(0.6).add(0.35)))).mul(broad.r.mul(0.4).add(0.8));
  o = mix(o, o.mul(vec3(0.42, 0.39, 0.37)), smoothstep(0.4, 0.75, broad.g.mul(0.7).add(smoothstep(0.4, 1, N.y).mul(0.25)).add(k.mul(0.07)))).toVar(); // (soot and rain along her back)
  return mix(c, o, cloth);
})();

// Old brass (2026-12-27, three critics: "a fat, wobbly mustard rope round every plate, like icing"). What the page paints gold is a rope with painted lights; of it only the middle is left, a flat band,
// whose edge comes from the page read coarser, so it runs straight; both its sides are a black joint. It is metal: brown and dull in the hollows, green where water stands, a bright line only where it is rubbed.
// page: the page's colour there, soft: the same read coarser, own: 1 where no owner's colour and no light lies, sky: how much sky it sees, bend: how the hull bends there (-1 .. 1), calm: 1 from where a
// battle is watched -> xyz: the colour, w: how much of it is such a band
// (deep: the giants' rims of the last Age are painted from lemon down to rust: where the rust was missed, every rim stayed a mustard cord with grey patches)
export const golden = (v, deep = false) => { const hi = max(v.r, max(v.g, v.b)), gr = v.g.div(v.r.add(0.004)); return smoothstep(0.06, deep ? 0.1 : 0.15, dot(v, LUM)).mul(smoothstep(0.52, 0.34, v.b.div(hi.add(0.004)))).mul(deep ? smoothstep(0.25, 0.34, gr) : smoothstep(0.42, 0.54, gr)).mul(smoothstep(0.995, 0.9, gr)); };
export const brass = ({ c, page, soft, own, N, broad, fine, gap, worn, sky, bend, calm, gilt = float(1), deep = false }) => Fn(() => {
  const all = golden(page, deep).mul(own).toVar(), blue = soft.b.div(max(soft.r, max(soft.g, soft.b)).add(0.004)), in0 = smoothstep(0.6, 0.38, blue.add(broad.g.sub(0.5).mul(0.22))).toVar(), band = mix(in0, float(0.72), calm.mul(0.8)).toVar();
  const dull = smoothstep(0.3, 0.62, broad.g.mul(0.62).add(broad.r.mul(0.4)).sub(N.y.mul(0.14)).sub(sky.sub(0.55).mul(0.5))).toVar(), rub = clamp(worn.mul(worn).mul(0.5).add(smoothstep(0.42, 0.62, bend.mul(0.55).add(fine.g.mul(0.42)))), 0, 1).mul(smoothstep(0.25, 0.6, sky)).toVar();
  let o = mix(vec3(0.27, 0.15, 0.05), vec3(0.07, 0.042, 0.024), dull.mul(0.92)); o = mix(o, vec3(0.07, 0.115, 0.088), smoothstep(0.55, 0.7, broad.r.mul(0.6).add(fine.g.mul(0.4))).mul(smoothstep(0.75, 0.4, sky)).mul(0.55));
  o = mix(o, vec3(0.62, 0.42, 0.18), rub.mul(0.7)); o = mix(mix(vec3(0.03, 0.029, 0.03), vec3(0.115, 0.119, 0.127), smoothstep(0.34, 0.78, fine.r.mul(0.35).add(rub.mul(0.6)).add(broad.r.mul(0.2)))), o, gilt).mul(fine.r.sub(0.5).mul(0.45).add(1)).mul(gap.mul(0.7).oneMinus()); // (gilt: 1 gold, 0 a bevel of dull steel, bright only where it is rubbed)
  return vec4(mix(c, mix(vec3(0.017, 0.0135, 0.011), o, band), all.mul(0.97)), all.mul(band));
})();

// The mud a giant wades in, to its knees and splashed over them: dried pale at its upper edge, wet and dark at the sole, thick in every joint. y: 0 at the sole .. 1 at the hip, mud: that land's -> xyz, w: how much
export const mired = ({ c, y, mud, broad, fine, sky, proud = float(0) }) => Fn(() => {
  const line = y.add(broad.g.sub(0.5).mul(0.46)).add(fine.g.sub(0.5).mul(0.2)).add(sky.sub(0.6).mul(0.16)).toVar(), cake = smoothstep(0.4, 0.25, line).toVar(), fleck = smoothstep(0.86, 0.3, line).mul(smoothstep(0.55, 0.62, fine.g.mul(0.62).add(broad.r.mul(0.38)))).toVar();
  const wet = smoothstep(0.24, 0.02, line).toVar(), soil = mix(vec3(dot(mud, LUM)), mud, 0.72).toVar(), o = mix(soil.mul(0.44).add(0.004), soil.mul(0.17), wet).mul(fine.r.mul(0.8).add(fine.g.mul(0.7)).add(0.25)).toVar(), k = max(cake.mul(0.95), fleck.mul(0.8)).mul(step(0.004, dot(mud, LUM))).mul(smoothstep(0.05, 0.5, proud).mul(0.8).oneMinus()).toVar(); // (proud: what stands out is scraped clean: toes and plate rims stay steel, round 10: "feet melt into mud")
  return vec4(mix(c.mul(mix(float(1), float(0.62), smoothstep(1, 0.5, line))), o, k), k);
})();

// Shot through: below half its life holes stand in the hull, each black in the middle with a hot rim and soot blown round it, the more the worse it has fared. q: px on the model, hurt: 0 .. 1, n: its number, big: 1 a giant
// -> x: the hole, y: the soot round it, z: what glows in it
export const riddled = Fn(([q, hurt, n, big]) => {
  const out = vec3(0).toVar();
  If(hurt.greaterThan(0.4), () => {
    const S = mix(float(5.2), float(8.5), big).toVar(), p = q.div(S).toVar(), id = floor(p).toVar(), any3 = k => fract(sin(id.x.mul(12.9898).add(id.y.mul(78.233)).add(id.z.mul(37.719)).add(n.mul(3.71)).add(k)).mul(43758.5453));
    const d = p.sub(id).sub(vec3(any3(0.0), any3(1.7), any3(3.1)).mul(0.44).add(0.28)).length().mul(S).toVar(), r = any3(5.3).mul(0.55).add(0.45).mul(S).mul(0.15).toVar(), on = step(any3(7.9), hurt.sub(0.38).mul(1.25)).toVar();
    out.assign(vec3(smoothstep(r, r.mul(0.82), d), smoothstep(r.mul(4.2), r.mul(0.9), d), smoothstep(r.mul(1.25), r.mul(0.9), d).mul(any3(9.1).mul(0.7).add(0.3)).mul(smoothstep(0.5, 0.85, hurt))).mul(on));
  });
  return out;
});

// The envelope of an airship is never twice the same (2026-12-27: "three identical airships overlap into one striped lump"): by its number some of its rings are raw canvas, silver dope or patched, its back is sooty,
// rain has run down its flanks. At least every other ring keeps its side's colour. team: how much of that lies there, q: metres on the model
export const envelope = ({ c, team, q, N, n, broad, fine, runs }) => Fn(() => {
  const l = max(dot(c, LUM), 0.004).toVar(), k = mod(n, 4).toVar(), ring = floor(q.x.div(1.9).add(n.mul(0.31))).toVar(), a = any(ring, n.add(1.7)).toVar(), b = any(ring.add(5.1), n).toVar(), cloth = select(k.lessThan(1.5), vec3(0.075, 0.066, 0.05), select(k.lessThan(2.5), vec3(0.05, 0.062, 0.078), vec3(0.06, 0.048, 0.036))).toVar();
  const seam = smoothstep(0.42, 0.5, abs(fract(q.x.div(1.9).add(n.mul(0.31))).sub(0.5))).toVar(), swap = step(0.62, a).mul(step(0.5, k)).mul(step(0.5, mod(ring, 2))).mul(team).toVar(); // (one ship in four is as her yard painted her; every other ring always is, and the new cloth is dark: pale cloth between a fire and a blue sky is pink, and pink is nobody's colour)
  let o = mix(c.mul(mix(float(0.72), float(1.12), b)), cloth.mul(clamp(l.div(0.16), 0.45, 1.4)), swap.mul(0.9)); o = o.mul(seam.mul(0.45).oneMinus());
  o = mix(o, vec3(0.03, 0.026, 0.023), smoothstep(0.42, 0.78, broad.g.mul(0.7).add(smoothstep(0.2, 1, N.y).mul(0.22)).add(runs.mul(0.35)).add(k.mul(0.05))).mul(0.72)); // (soot along her back and down her sides)
  return o.mul(fine.r.sub(0.5).mul(0.18).add(1));
})();

// Behind a glowing plate of a giant burns a furnace (2026-12-27: "windows and vents are one flat pale-yellow hexagon"): bars before it, coals low down, tongues that lick up between them. q, N, px as in
// plated(), now: seconds -> what shines there (linear), by itself
export const furnace = Fn(([q, N, px, now]) => {
  const a = abs(N), p = select(a.y.greaterThan(max(a.x, a.z)), q.xz, select(a.x.greaterThan(a.z), q.zy, q.xy)).toVar(), e = max(px, 0.004).toVar(), W = 0.105, fine = smoothstep(0.045, 0.018, px).toVar();
  const x = abs(fract(p.x.div(W)).sub(0.5)).mul(W), y = abs(fract(p.y.div(W * 2.6).add(0.2)).sub(0.5)).mul(W * 2.6), bars = max(bar(float(W / 2).sub(x), 0.017, e), bar(float(W * 1.3).sub(y), 0.015, e)).mul(fine).toVar();
  const lick = sin(p.x.mul(31).add(sin(p.y.mul(17).sub(now.mul(5.1))).mul(1.6))).mul(sin(p.y.mul(23).sub(now.mul(8.3)).add(p.x.mul(9)))).mul(0.5).add(0.5), coal = sin(p.x.mul(47).add(p.y.mul(29))).mul(sin(p.y.mul(53).sub(p.x.mul(19)))).mul(0.5).add(0.5), h = lick.mul(0.6).add(coal.mul(0.4)).mul(sin(now.mul(3.7).add(p.x)).mul(0.08).add(0.96)).toVar();
  const fire = mix(mix(vec3(0.34, 0.03, 0.004), vec3(1.5, 0.3, 0.03), smoothstep(0.12, 0.5, h)), vec3(2.6, 1.05, 0.22), smoothstep(0.55, 0.92, h));
  return mix(mix(vec3(1.15, 0.27, 0.035), fire, fine), vec3(0.05, 0.008, 0.002), bars.mul(0.95));
});

// Where the shot that killed it tore its side open: how far a spot is from the edge of the hole, metres (below 0: gone; one looks into a black hull). q: metres on the model, seed: its own number, big: 1 a giant
export const torn = ({ q, seed, broad, fine, big }) => {
  const any = k => fract(sin(seed.mul(91.7).add(k)).mul(4375.85)), side = mod(floor(seed.mul(32).add(0.5)), 2).mul(2).sub(1), k = big.mul(1.1).add(1);
  const at = vec3(any(1.3).sub(0.55).mul(2.6), any(2.9).mul(0.5).add(0.95), side.mul(1.32)).mul(k);
  return q.sub(at).mul(vec3(0.72, 1.1, 0.9)).length().div(k).sub(0.4).sub(broad.r.sub(0.45).mul(0.8)).sub(fine.g.sub(0.5).mul(0.07)).mul(k);
};

// The sheets a dead hull comes apart into (2026-12-27: "wrecks are plain black lumps or boxes"): courses of plates, no two rows alike. One pattern for all that happens to them: fire shows in the joints, one
// keeps a rest of its paint, and one after the other is gone and leaves its frame. q: metres on the model, N: which way it faces there, k: how large a sheet is (1: a tank's), own: the hull's number, rag: how
// ragged the edge is there (m) -> x: how far in from the nearest joint (m), y, z: two lots of this sheet (0 .. 1)
export const sheets = Fn(([q, N, k, own, rag]) => {
  const a = abs(N).toVar(), top = a.y.greaterThan(max(a.x, a.z)), end = a.x.greaterThan(a.z), p = select(top, q.xz, select(end, q.zy, q.xy)).toVar(), face = select(top, float(3.1), select(end, float(17.3), float(41.9))).add(own.mul(0.77)).toVar();
  const H = k.mul(0.74).toVar(), W = k.mul(1.02).toVar(), v = p.y.div(H).add(0.37).toVar(), row = floor(v).toVar(), u = p.x.div(W).add(any(row, face)).toVar(), id = floor(u).toVar();
  return vec3(min(float(0.5).sub(abs(fract(u).sub(0.5))).mul(W), float(0.5).sub(abs(fract(v).sub(0.5))).mul(H)).add(rag), any(row.add(1.3), id.add(face)), any(row.add(8.1), id.mul(1.7).add(face)));
});

// c: the hull as it was, side: its owner's colour, fine and broad: two looks at the page, gap: where plates meet, worn: its edges, up: how far a spot faces the sky, runs: what ran down it,
// heat: where it burns, how hot, how long since and how much of it is gone (seat + 4 x its age, 0 .. 31, + 128 x its decay, 0 .. 31, + 0.01 + 0.97 x how hot: view.js heatOf), q: where on the model (m), N: which way
// it faces there, seed: its own number (0 .. 1), big: 1 a giant, calm: 1 from where a battle is watched, px: metres a pixel covers, soil: that land's earth, cold: 1 in the snow, rip: how far it is from the hole that
// killed it (torn), keep: 1 where nothing falls off (a gun), cloth: 1 an airship's envelope,
// dead: 0 .. 1, as it opens in the first moment -> { c, steel, glow: what shines there outside, inside: and on the inner side of its skin, cut: 1 where nothing is left }
export function burntOut({ c, side, fine, broad, gap, worn, up, runs, heat, q, N, seed, big, calm, px, soil, cold, rip, keep, cloth, dead }) {
  // How long ago it died is told by three coats (2026-12-27). It burns: soot, bare steel run blue, violet and straw round the fire, orange in the joints. It has burned down: pale ash on every upper face and edge,
  // matt black below, so its form reads from any distance. It is old: rust from its edges down, the land's own dust or snow on top, and most of its plates gone. One or two sheets keep a scorched rest of its side's colour
  const code = floor(heat).toVar(), seat = mod(code, 4).toVar(), old = floor(mod(code, 128).div(4)).div(31).toVar(), rot = floor(code.div(128)).div(31).toVar(), ashen = smoothstep(0.05, 0.44, old).toVar(), rusty = smoothstep(0.7, 0.96, old).toVar(), laid = mix(smoothstep(0.76, 0.98, old), smoothstep(0.38, 0.76, old), cold).toVar(); // (snow lies on it as soon as it has gone cold)
  const g = mix(fine.r, float(0.5), calm.mul(0.55)).toVar(), sheet = sheets(q, N, big.mul(1.1).add(1), seed.mul(32), broad.r.sub(0.5).mul(0.2).add(fine.g.sub(0.5).mul(0.09))).toVar(), high = up.add(broad.g.sub(0.5).mul(0.5)).add(g.sub(0.5).mul(0.3)).toVar();
  let o = mix(vec3(0.033, 0.028, 0.0235).mul(g.mul(0.8).add(0.6)).mul(broad.r.mul(1.1).add(0.5)), vec3(0.1, 0.087, 0.072).mul(g.mul(0.7).add(0.65)), smoothstep(0.42, 0.68, broad.r.mul(0.7).add(sheet.y.mul(0.3))).mul(0.85));
  o = mix(o, mix(vec3(dot(c, LUM)), side, 0.62).mul(0.3).add(0.006).mul(g.mul(0.6).add(0.7)), step(0.83, sheet.z).mul(smoothstep(0.05, 0.16, sheet.x)).mul(smoothstep(0.34, 0.5, broad.g.mul(0.7).add(fine.r.mul(0.3)))).mul(0.85)); // (the sheet that kept its paint, blistered)
  // where it burned: its engine deck, the ring under its turret, the running gear of one side, a hatch in front
  const hot = clamp(fract(heat).sub(0.01).div(0.97), 0, 1).toVar(), flank = mod(floor(seed.mul(32).add(0.5)), 2).mul(2).sub(1), is = k => abs(seat.sub(k)).lessThan(0.5), s = big.mul(1.1).add(1);
  const far = select(is(0), vec3(q.x.div(s).add(1.35).mul(0.75), q.y.div(s).sub(1.1).mul(0.55), q.z.div(s).mul(0.7)).length(), select(is(1), vec2(q.xz.div(s).length().sub(0.62), q.y.div(s).sub(1.25).mul(0.8)).length(), select(is(2), vec3(q.x.div(s).add(0.15).mul(0.42), q.y.div(s).sub(0.4).mul(1.15), q.z.div(s).sub(flank.mul(1.15))).length(), vec3(q.x.div(s).sub(1.25), q.y.div(s).sub(1.05).mul(0.7), q.z.div(s).sub(flank.mul(0.42))).length()))).add(broad.r.sub(0.5).mul(0.5)).toVar();
  const reach = hot.mul(1.05).add(0.35).toVar(), T = smoothstep(reach.mul(0.15), reach.mul(1.35), far).oneMinus().mul(hot).toVar();
  // bare steel remembers how hot it was: straw next to the fire, then violet, then blue, then nothing
  const ring = clamp(far.sub(reach.mul(0.55)).div(1.05), 0, 1).toVar(), run = mix(mix(vec3(0.3, 0.185, 0.07), vec3(0.15, 0.066, 0.13), smoothstep(0.14, 0.42, ring)), vec3(0.06, 0.085, 0.165), smoothstep(0.42, 0.74, ring));
  o = mix(o, run.mul(g.mul(0.6).add(0.7)), smoothstep(0.02, 0.14, ring).mul(smoothstep(1, 0.72, ring)).mul(smoothstep(0.4, 0.58, broad.b.mul(0.45).add(sheet.y.mul(0.3)).add(worn.mul(0.35)).add(fine.b.mul(0.2)))).mul(ashen.mul(0.75).oneMinus()).mul(0.72));
  // rust: from edges and joints down the flanks, then all over
  o = mix(o, mix(vec3(0.066, 0.031, 0.0165), vec3(0.205, 0.08, 0.026), smoothstep(0.4, 0.66, runs.mul(0.5).add(fine.g.mul(0.3)).add(worn.mul(0.35)).add(broad.b.mul(0.2)))).mul(g.mul(0.8).add(0.6)), rusty.mul(smoothstep(0.2, 0.5, broad.g.mul(0.6).add(runs.mul(0.4)).add(worn.mul(0.25)))).mul(0.92));
  o = o.mul(gap.mul(0.72).oneMinus()).mul(smoothstep(0.045, 0.015, abs(sheet.x)).mul(calm.mul(0.4).oneMinus()).mul(0.6).oneMinus()).mul(mix(float(0.5), float(1), smoothstep(-0.7, 0.15, up))).mul(cold.mul(0.6).add(1)); // (the snow throws its light up at it: in white land soot is charcoal, not a hole)
  // ash on what looks up, thick on the edges, in flakes between them; then dust, or snow
  const ash = vec3(0.285, 0.254, 0.21).mul(g.mul(0.6).add(broad.b.mul(0.7)).add(0.35)), lie = smoothstep(0.3, 0.78, high).mul(smoothstep(0.3, 0.56, broad.g.oneMinus().mul(0.5).add(fine.r.mul(0.3)).add(sheet.y.mul(0.25))).mul(0.62).add(0.38)).mul(ashen).toVar(), crest = worn.mul(smoothstep(-0.4, 0.3, up)).toVar();
  o = mix(o, ash.mul(0.42), lie.mul(0.78).mul(laid.mul(0.72).oneMinus())); // (a dark grey bloom on what looks up: a pale one made plaster slabs of every hull, and pink ones in the light of a fire. Rain and wind take it again)
  o = mix(o, ash, crest.mul(ashen.mul(0.4).add(0.4)).mul(laid.mul(0.72).oneMinus())); // (only along the edges is it pale, so its form reads)
  o = mix(o, mix(max(soil, vec3(0.07, 0.05, 0.03)).mul(1.15).add(vec3(0.012, 0.008, 0.004)), vec3(0.5, 0.53, 0.58), cold).mul(g.mul(0.7).add(broad.b.mul(0.7)).add(0.3)), smoothstep(0.42, 0.82, high.add(cold.mul(0.1))).mul(smoothstep(0.34, 0.56, broad.g.mul(0.5).add(fine.g.mul(0.3)).add(broad.r.mul(0.2)))).mul(laid).mul(0.8));
  // what is gone of it: the skin round the hole that killed it at once, then sheet by sheet, each from its middle to its frame; of an airship's cloth only rags are left between the ribs
  const share = rot.mul(0.74).add(0.09).add(smoothstep(1.5, 0.1, rip.div(s)).mul(0.3)).add(cloth.mul(0.4)).mul(dead).toVar(), open = clamp(share.sub(sheet.y).mul(5), 0, 1).mul(keep.oneMinus()).toVar(), rim = mix(s.mul(0.5), s.mul(0.075), open).toVar(), away = smoothstep(rim.sub(max(px, 0.012)), rim.add(max(px, 0.012)), sheet.x).mul(step(0.004, open)).toVar(), lip = smoothstep(rim.sub(0.13), rim.sub(0.02), sheet.x).mul(step(0.004, open)).toVar();
  const cut = max(away, smoothstep(0.02, -0.02, rip.add(dead.oneMinus().mul(0.9))).mul(keep.oneMinus())).toVar();
  o = mix(o, vec3(0.15, 0.147, 0.142).mul(g.add(0.5)), max(lip, smoothstep(0.2, 0.03, rip)).mul(0.62).mul(rusty.mul(0.5).oneMinus())); // (bent, scoured metal round every hole: its edge reads)
  // embers: two or three beds of coals where a sheet has burned through, about its seat; a joint beside them glows a little, never the whole frame (it was a net of thin orange lines); and the whole hold glows behind the holes
  const w = max(px.mul(1.1), 0.02).toVar(), thread = smoothstep(w.mul(0.35), w.mul(1.9), abs(sheet.x.sub(0.012))).oneMinus().mul(smoothstep(0.46, 0.66, broad.b.mul(0.5).add(fine.r.mul(0.2)).add(sheet.z.mul(0.3)))).mul(smoothstep(0.55, 0.95, T)).toVar(), coal = smoothstep(0.6, 0.86, broad.r.mul(0.66).add(broad.g.mul(0.2)).add(g.mul(0.14))).mul(smoothstep(0.2, 0.9, T)).toVar();
  const glow = vec3(0.9, 0.16, 0.014).mul(thread).add(vec3(0.62, 0.075, 0.007).mul(smoothstep(0.04, 0.5, coal))).add(vec3(1.35, 0.36, 0.035).mul(smoothstep(0.5, 0.98, coal))).add(vec3(0.75, 0.13, 0.014).mul(lip).mul(smoothstep(0.35, 0.95, T)).mul(0.35));
  const hold = smoothstep(reach.mul(0.2), reach.mul(3.2), far).oneMinus().mul(smoothstep(0, 0.5, hot)).toVar(), inside = mix(vec3(0.34, 0.034, 0.004), vec3(1.7, 0.5, 0.07), hold.mul(hold)).mul(hold).mul(broad.r.mul(1.1).add(0.25)).mul(smoothstep(0.9, 0.1, up).mul(0.5).add(0.5));
  return { steel: worn.mul(0.3).mul(ashen.mul(0.8).oneMinus()), c: o.mul(T.mul(0.4).oneMinus()), glow, inside, cut };
}

// The same, worked out only where something is dead: no pixel of a living machine pays for it. o: as burntOut takes it (without rip), on: how burnt it is
export function burntHull(o) {
  const W = Fn(() => {
    const v = {}, out = mat4(vec4(0), vec4(0), vec4(0), vec4(0)).toVar(); for (const k in o) v[k] = o[k].toVar(); // (all that comes in is there before the branch)
    If(v.on.greaterThan(0.02), () => { const r = burntOut({ ...v, rip: torn(v).toVar() }); out.assign(mat4(vec4(r.c, r.steel), vec4(r.glow, r.cut), vec4(r.inside, 0), vec4(0))); });
    return out;
  })().toVar(), a = W.element(0), b = W.element(1);
  return { c: a.xyz, steel: a.w, glow: b.xyz, cut: b.w, inside: W.element(2).xyz };
}
