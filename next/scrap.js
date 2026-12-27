// Empires Front 3D view: what the orcs' beasts in plates are made of (2026-12-27, the lead and four critics: "patches of clean white, cream, red, yellow and neon green, like toy bricks, and smooth all over").
// Their pages (skins.js) are pale enamel; the hulls' own coat (near.js livery) never reaches them, for they are skins, not machines. Here every pale or grey plate of theirs becomes scrap:
//   patched   sheets of many sizes, askew, riveted over each other, no two of one tone. One pattern for colour, relief and shine
//   scrapped  black iron, rust, bare steel and the owner's old paint on them; yellow is one kind of hazard stripe or a rusty pipe; the serum in the canisters is dull green glass that glows a little.
//             On the men of the same people only the paint: their white enamel is black iron, their yellow old ochre
//   sackcloth their cloth, on a giant's loins and on every banner and cloak: coarse stuff in old madder or a dull blue gone brown, worn, patched with other cloth, stiff with dirt and soot towards the hem
import { Fn, If, abs, clamp, cos, dot, float, floor, fract, mat4, max, min, mix, normalView, positionViewDirection, select, sin, smoothstep, step, vec2, vec3, vec4 } from 'three/tsl';
import { furnace } from './near.js';

const LUM = vec3(0.299, 0.587, 0.114), any = (a, b) => fract(sin(a.mul(12.9898).add(b.mul(78.233))).mul(43758.5453));
// q: metres on the beast as it stands at rest (x across, y up, z ahead), N: which way it faces there, n: its number, jag: how ragged the edges are (m)
// -> a: x how far in from the nearest edge (m), y how far along that edge, z, w two lots of this sheet; the third lot is any(z, w)
export const patched = Fn(([q, N, n, jag]) => {
  const a = abs(N).toVar(), top = a.y.greaterThan(max(a.x, a.z)), end = a.z.greaterThan(a.x), p0 = select(top, q.zx, select(end, q.xy, q.zy)).toVar(), face = select(top, float(3.1), select(end, float(17.3), float(41.9))).add(floor(n.mul(97))).toVar();
  // first patches as large as a door, each laid its own way (one in three upright), then the sheets on them, each patch with its own size of sheet: in even courses all over they were a wall of red bricks
  const G = vec2(1.34, 1.02), g = p0.div(G).add(vec2(any(face, float(1.7)), any(face, float(5.9)))).toVar(), row0 = floor(g.y).toVar(), gx = g.x.add(any(row0, face.add(9.1))).toVar(), gi = vec2(floor(gx), row0).toVar(), lot0 = any(gi.x.add(face), gi.y.mul(1.7)).toVar(), lot1 = any(gi.y.add(3.7), gi.x.sub(face)).toVar(), f = vec2(fract(gx), fract(g.y)).sub(0.5).toVar(), in0 = vec2(0.5).sub(abs(f)).mul(G).toVar();
  const turn = select(lot0.lessThan(0.34), float(1.5), lot0.sub(0.67).mul(0.62)).toVar(), cs = cos(turn), sn = sin(turn), c = f.mul(G).toVar(), p = vec2(c.x.mul(cs).add(c.y.mul(sn)), c.y.mul(cs).sub(c.x.mul(sn))).toVar();
  const H = mix(float(0.36), float(0.74), lot1).toVar(), v = p.y.div(H).add(lot0.mul(7)).toVar(), row = floor(v).toVar(), W = mix(float(0.5), float(1.2), any(row.add(gi.x), face.add(gi.y))).toVar(), u = p.x.div(W).add(any(row.add(2.3), face.add(lot0))).toVar(), id = floor(u).toVar();
  const du = min(float(0.5).sub(abs(fract(u).sub(0.5))).mul(W), in0.x).toVar(), dv = min(float(0.5).sub(abs(fract(v).sub(0.5))).mul(H), in0.y).toVar();
  return vec4(min(du, dv).add(jag), select(du.lessThan(dv), p.y, p.x), any(row.add(1.3), id.add(face).add(lot0.mul(31))), any(row.add(8.1).add(lot1.mul(17)), id.mul(1.7).add(face)));
});

// q: metres on him at rest, N: which way it faces, side: his side's colour, n: his number, s, wide: two looks at the page of stuffs, px: metres a pixel covers, low: 0 where it hangs from .. 1 at its hem -> the colour, w: how high it stands out (m)
export const sackcloth = Fn(([q, N, side, n, s, wide, px, low]) => {
  const p = select(abs(N.x).greaterThan(abs(N.z).mul(1.4)), q.zy, q.xy).toVar(), red = step(side.b, side.r).toVar(), near = smoothstep(0.02, 0.006, px).toVar(), blot = wide.r.mul(0.35).add(wide.a.mul(0.65)).toVar();
  const dye = mix(mix(vec3(0.021, 0.056, 0.2), vec3(0.028, 0.045, 0.1), blot), mix(vec3(0.2, 0.0155, 0.0115), vec3(0.108, 0.0185, 0.0105), blot), red).toVar(); // (old madder, not coral: in a low sun anything lighter goes orange)
  // patches sewn on, askew: sacking, hide, an older piece of the same
  const G = float(0.19), g = p.add(vec2(sin(p.y.mul(7).add(n.mul(20))).mul(0.02), sin(p.x.mul(9)).mul(0.015))).div(G).toVar(), id = floor(g).toVar(), lot = any(id.x.add(n.mul(31)), id.y).toVar(), f = abs(fract(g).sub(0.5)).toVar(), wideP = mix(float(0.3), float(0.44), any(id.y, id.x.add(3.3))).toVar(), rim = max(f.x, f.y).toVar(), on = step(0.76, lot).mul(smoothstep(wideP.add(0.03), wideP, rim)).toVar();
  const stitch = step(0.76, lot).mul(smoothstep(0.045, 0.02, abs(rim.sub(wideP.sub(0.05))))).mul(step(0.45, fract(select(f.x.greaterThan(f.y), g.y, g.x).mul(7)))).mul(near).toVar(), other = mix(vec3(0.13, 0.088, 0.05), mix(vec3(0.07, 0.04, 0.024), dye.mul(0.55), step(0.93, lot)), step(0.86, lot));
  const c = mix(dye, other, on).toVar();
  c.mulAssign(s.b.sub(0.5).mul(near.mul(1.25)).add(1)); c.mulAssign(wide.a.sub(0.5).mul(1.5).add(1)); // (the weave; how it lies in crumples)
  c.assign(mix(c, vec3(dot(c, LUM)).mul(vec3(1.35, 1.12, 0.9)).mul(1.25), smoothstep(0.62, 0.8, wide.b.mul(0.5).add(s.g.mul(0.5))).mul(0.5))); // (threadbare: the undyed yarn shows)
  c.assign(mix(c, vec3(0.05, 0.034, 0.022).mul(s.g.add(0.5)), smoothstep(0.42, 0.78, blot.mul(0.55).add(s.g.mul(0.2)).add(low.mul(0.42))).mul(0.8))); // (dirt, more of it the nearer to the hem)
  c.assign(mix(c, vec3(0.2, 0.17, 0.12), stitch.mul(0.8)));
  return vec4(max(c, 0), s.b.sub(0.5).mul(0.012).mul(near).add(wide.a.mul(0.04)).add(on.mul(0.006)).add(stitch.mul(0.004)));
});
const PAINTS = { red: [[0.26, 0.015, 0.0125], [0.165, 0.011, 0.0095], [0.3, 0.028, 0.019]], blue: [[0.019, 0.06, 0.205], [0.014, 0.036, 0.125], [0.034, 0.088, 0.225]] }; // (fresh, old, faded)
const of3 = (k, l) => select(k.lessThan(0.45), vec3(...l[0]), select(k.lessThan(0.75), vec3(...l[1]), vec3(...l[2])));
// page: the colour of the page there, team: how much of it is its side's, side: that side's colour, q, N, n as above, px: metres a pixel covers, s, wide: two looks at the page of stuffs (near.js), line: what the page draws
// light or dark there, beast: 1 in plates, 0 a man, tall: metres of him to one of q (0: no giant), hurt: 0 .. 1, gl: how much it glows, now: seconds (all of them nodes) -> { c, team, steel, rough, high (m), serum: 1 where it stands behind glass, k: how much of it is scrap, glow: the light of serum and slag }
export const scrapped = o => { const M = scrap4(o).toVar(); return { c: M[0].xyz, team: M[0].w, steel: M[1].x, rough: M[1].y, high: M[1].z, k: M[1].w, serum: M[2].x, glow: M[3].xyz }; };
const scrap4 = o => Fn(() => {
  const { page, team, side, q, N, n, px, s, wide, line, beast, tall, hurt, gl, now } = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.toVar()])); // (all that comes in is there before the branch)
  const l = dot(page, LUM).toVar(), hi = max(page.r, max(page.g, page.b)).toVar(), lo = min(page.r, min(page.g, page.b)), sat = hi.sub(lo).div(hi.add(0.004)).toVar(), gr = page.g.div(page.r.add(0.004)).toVar(), red = step(side.b, side.r).toVar();
  const serum = smoothstep(1.7, 2.6, gr).mul(smoothstep(0.1, 0.2, page.g)).mul(smoothstep(1.02, 0.9, page.b.div(page.g.add(0.004)))).toVar(), amber = smoothstep(0.5, 0.7, sat).mul(smoothstep(0.44, 0.54, gr)).mul(smoothstep(1.05, 0.95, gr)).mul(smoothstep(0.06, 0.14, l)).toVar(), copper = smoothstep(0.5, 0.7, sat).mul(smoothstep(0.52, 0.42, gr)).mul(smoothstep(0.03, 0.08, l)).toVar();
  const ivory = smoothstep(0.1, 0.18, sat).mul(smoothstep(0.5, 0.4, sat)).mul(smoothstep(0.3, 0.42, l)).mul(smoothstep(0.86, 0.92, gr)).toVar(), plate = smoothstep(0.42, 0.28, sat).mul(smoothstep(0.035, 0.075, l)).mul(ivory.oneMinus()).toVar(), paint = clamp(team.mul(1.25), 0, 1).toVar();
  const lit = clamp(line.mul(3.2).add(1), 0.42, 1.55).toVar(), blot = wide.r.mul(0.4).add(wide.a.mul(0.6)).toVar(); // (the page's own drawing: joints dark, rims light)
  // ---- a man of theirs: white enamel is black iron, yellow is old ochre
  const man = mix(mix(page, page.mul(0.17).add(vec3(0.013, 0.012, 0.012)).mul(s.r.mul(0.8).add(0.6)), smoothstep(0.24, 0.5, l).mul(smoothstep(0.3, 0.16, sat)).mul(ivory.oneMinus())), page.mul(vec3(0.3, 0.215, 0.5)).mul(s.g.mul(0.9).add(0.55)), amber.mul(0.9)).toVar();
  const out = vec3(man).toVar(), look = vec4(0, 0.82, 0, 0).toVar(); // (look: steel, rough, high, how much of it is scrap)
  If(beast.greaterThan(0.5), () => {
    const P = patched(q, N, n, wide.g.sub(0.5).mul(0.035)).toVar(), lot = any(P.z.mul(37), P.w.mul(53)).toVar(), e = max(px.mul(0.8), 0.004).toVar(), near = smoothstep(0.03, 0.012, px).toVar(), up = clamp(N.y, 0, 1);
    const seam = smoothstep(e.add(0.012), 0.004, P.x).toVar(), lip = smoothstep(0.012, 0.022, P.x).mul(smoothstep(e.add(0.05), 0.03, P.x)).toVar(), t = abs(fract(P.y.div(0.17)).sub(0.5)).mul(0.17), rivet = smoothstep(0.026, 0.013, vec2(t, P.x.sub(0.075)).length()).mul(near).toVar(), ring = smoothstep(0.05, 0.028, vec2(t, P.x.sub(0.075)).length()).mul(near).mul(rivet.oneMinus()).toVar();
    // whose it is: more than half of what one looks down on wears his paint, some of the flanks (of a giant more: he is a dark tower against the snow, and one must see at a glance whose); all that the page has in his colour does
    const own = max(step(P.z, mix(float(0.36), float(0.6), up).add(step(0.01, tall).mul(0.17))), paint.mul(step(P.w, 0.76))).toVar(), rusty = step(0.68, P.w).mul(step(P.w, 0.85)).mul(own.oneMinus()).toVar(), bare = step(P.w, 0.24).mul(own.oneMinus()).toVar(), hide = step(0.85, P.w).mul(own.oneMinus()).mul(step(P.x, 0.2)).toVar(), marked = step(0.9, lot).mul(own.oneMinus()).mul(hide.oneMinus()).toVar(); // (hide: a skin stitched on in place of a sheet; marked: striped as a warning)
    const iron = mix(vec3(0.036, 0.033, 0.032), vec3(0.021, 0.022, 0.026), lot).mul(s.r.mul(1.5).add(0.25)).toVar(), steel = vec3(0.135, 0.133, 0.132).mul(s.r.mul(1.7).add(0.12)).toVar(), rust = mix(vec3(0.17, 0.06, 0.021), vec3(0.058, 0.025, 0.015), smoothstep(0.36, 0.66, blot.add(s.g.sub(0.5).mul(0.5)))).mul(s.r.mul(0.7).add(0.62)).toVar();
    // one kind of hazard stripe on what was yellow, on some of it: the rest is a rusty pipe
    const band = fract(q.x.add(q.y).add(q.z).div(0.36)), stripe = smoothstep(0, 0.06, abs(band.sub(0.5)).sub(0.25)), warn = mix(vec3(0.017, 0.016, 0.016), mix(vec3(0.3, 0.15, 0.021), vec3(0.17, 0.085, 0.02), lot), stripe).mul(s.r.mul(0.7).add(0.65)), worn2 = smoothstep(0.5, 0.62, blot.mul(0.7).add(s.g.mul(0.35))), trim = mix(mix(warn, rust.mul(0.6), worn2.mul(0.8)), rust.mul(0.75).add(iron.mul(0.4)), step(0.5, any(floor(q.z.mul(1.6).add(n.mul(31))), floor(q.y.mul(2).add(7)))));
    const coat = mix(of3(lot, PAINTS.blue), of3(lot, PAINTS.red), red).mul(s.r.mul(0.5).add(0.76)).mul(mix(float(0.78), float(1.15), up)).mul(step(0.01, tall).mul(0.3).add(1)).toVar();
    // paint goes first at the rims and round the rivets, then in patches, and rust runs down from there
    const edge = smoothstep(0.1, 0.0, P.x), gone = smoothstep(0.52, 0.64, edge.mul(0.36).add(blot.mul(0.62)).add(s.g.sub(0.5).mul(0.55)).add(lot.mul(0.09)).add(hurt.mul(0.16))).toVar(), bleed = smoothstep(0.42, 0.72, blot.add(edge.mul(0.2)).add(P.w.mul(0.22)).sub(0.06)).toVar();
    const under = mix(mix(iron, steel, bare), rust, max(rusty, bleed.mul(bare.oneMinus()).mul(0.72))).toVar(), all = mix(under, coat, own.mul(gone.oneMinus())).toVar(), clean = own.mul(gone.oneMinus()).toVar();
    all.assign(mix(all, vec3(0.19, 0.185, 0.18).mul(s.r.add(0.45)), max(lip.mul(smoothstep(0.46, 0.66, s.r.mul(0.7).add(blot.mul(0.3)).add(up.mul(0.1)))).mul(0.5), rivet.mul(0.36)))); // (the rim rubbed to bright steel here and there)
    all.assign(mix(all, warn, marked.mul(worn2.mul(0.6).oneMinus())));
    const pelt = mix(vec3(0.105, 0.06, 0.031), vec3(0.03, 0.019, 0.013), smoothstep(0.3, 0.7, s.g.mul(0.5).add(blot.mul(0.5)))).mul(s.g.add(0.5)).toVar(), stitch = rivet.mul(0.6); all.assign(mix(all, mix(pelt, vec3(0.2, 0.16, 0.11), stitch), hide));
    all.assign(all.mul(max(seam.mul(mix(float(0.86), float(0.34), smoothstep(0.014, 0.05, px))), ring.mul(0.55)).oneMinus()).mul(lit).mul(lot.mul(0.5).add(0.76))); all.assign(mix(all, vec3(0.012, 0.01, 0.009), smoothstep(0.6, 0.85, wide.a.mul(0.7).add(P.w.mul(0.3)).add(up.mul(-0.1))).mul(0.55))); // (oil and soot in broad smears)
    const hull = max(max(plate, paint), copper.mul(0.85)).mul(amber.oneMinus()).toVar(); // (what the page has in orange is sheet iron too, a little redder)
    out.assign(mix(page.mul(0.55).mul(s.g.mul(0.9).add(0.55)), all, hull)); out.assign(mix(out, trim.mul(lit), amber)); out.assign(mix(out, vec3(0.105, 0.036, 0.017).mul(s.r.add(0.45)).mul(lit), copper.mul(paint.oneMinus()).mul(0.45)));
    // a giant's chimneys: iron pipe, scaled with rust, black with soot from the mouth down; and the cloth at his loins
    const Q = q.mul(tall).toVar(), pipe = step(0.01, tall).mul(copper).mul(smoothstep(1.7, 1.76, Q.y)).toVar(), sooty = smoothstep(1.84, 2.16, Q.y.add(blot.sub(0.5).mul(0.3)).add(s.g.sub(0.5).mul(0.12))).toVar(); out.assign(mix(out, mix(mix(rust.mul(0.62), iron.mul(1.1), smoothstep(0.46, 0.6, s.g.mul(0.5).add(blot.mul(0.5)))), vec3(0.011, 0.0095, 0.0085), sooty.mul(0.94)).mul(lit), pipe));
    const loin = step(0.01, tall).mul(smoothstep(0.4, 0.6, paint)).mul(smoothstep(0.18, 0.165, abs(Q.x))).mul(smoothstep(0.98, 0.95, Q.y)).mul(smoothstep(0.46, 0.5, Q.y)).toVar(), stuffy = sackcloth(q, N, side, n, s, wide, px, smoothstep(0.95, 0.52, Q.y)).toVar(); out.assign(mix(out, stuffy.xyz.mul(lit), loin));
    out.assign(mix(out, mix(vec3(0.3, 0.235, 0.145), vec3(0.11, 0.068, 0.034), smoothstep(0.4, 0.66, blot.add(s.g.sub(0.5).mul(0.3)))).mul(lit), ivory)); // (tusks, teeth and claws: old bone, brown at the root)
    const met = mix(mix(float(0.62), float(0.85), bare), float(0.06), max(max(clean, hide), max(rusty, bleed.mul(0.8)))).toVar(), high = min(P.x, 0.03).mul(0.5).add(P.z.mul(0.016)).add(rivet.mul(0.016)).add(s.r.sub(0.5).mul(0.006)).mul(smoothstep(0.045, 0.015, px));
    look.assign(vec4(max(met.mul(hull), amber.mul(0.25)).mul(seam.oneMinus()).mul(max(loin, pipe.mul(0.6)).oneMinus()), mix(mix(float(0.52), float(0.36), bare), float(0.66), max(max(clean.mul(0.6), hide), max(rusty, bleed))).add(s.r.sub(0.5).mul(-0.2)), mix(high.mul(hull), stuffy.w, loin), max(hull, amber))); look.y.assign(mix(look.y, float(0.92), loin));
  });
  // ---- serum behind glass: dark at its rims, a slow light deep in it, bubbles; and slag in a furnace's mouth: coals behind bars
  const nv = clamp(dot(normalView, positionViewDirection), 0, 1), slow = sin(q.y.mul(9).add(sin(q.x.mul(14).add(now.mul(0.7))).mul(1.3)).sub(now.mul(0.9))).mul(0.5).add(0.5).toVar(), foam = smoothstep(0.6, 0.74, wide.g.mul(0.5).add(s.a.mul(0.5))).toVar(), slag = smoothstep(0.24, 0.3, gl).mul(step(gl, 0.47)).mul(serum.oneMinus()).mul(smoothstep(0.5, 0.3, gr)).toVar();
  const vial = vec3(0.007, 0.024, 0.007).add(vec3(0.04, 0.085, 0.02).mul(foam.mul(0.45))), glow = vec3(0.05, 0.29, 0.024).mul(nv.mul(nv)).mul(slow.mul(0.75).add(wide.a.mul(0.6)).add(0.15)).add(vec3(0.06, 0.2, 0.035).mul(foam.mul(nv).mul(0.5))).mul(serum).add(furnace(q, N, px, now).mul(0.42).mul(slag));
  return mat4(vec4(mix(mix(out, vial, serum), vec3(0.02, 0.012, 0.01), slag), team.mul(beast.oneMinus()).mul(max(serum, slag).oneMinus())), vec4(look.x.mul(serum.oneMinus()), mix(look.y, float(0.16), serum), look.z.mul(serum.oneMinus()), max(look.w, serum)), vec4(serum, slag, 0, 0), vec4(glow, 0));
})();
