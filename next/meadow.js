// Empires Front 3D view: the grass that stands on the land, as far as one sees it. A battle is watched from some 200 to 1200 px across, and from there single blades were thorns, all of one height,
// one beside the other (critics, 2026-12-27). So here stand clumps: cards with a drawn picture of ten to thirty blades each (tufts.js), two or three to a clump, that lean out from its root like a fan
// and away from the eye, so that each shows its face and none its edge. One patch of ground, TILE px square, is laid side by side round what the camera sees; what each clump is, whether it stands at
// all, how high and what colour, is decided in the vertex shader by the place where it stands: islands of short turf with the plain ground between them, drifts of long grass, beds of tall dry
// grass that the wind runs through, reeds by the water, drifts of one flower, dock, thistle and fern along rocks, walls and hedges, heather and a few dead tips in the snow, dead spikes in the
// orcs' land. Where armies trod (turf.js: the wear map) clump after clump is gone, whole or not at all, and what is left lies flat. Where a track, a field or a shell hole ends, sods and clods lie
// on the grass. Each clump throws its own shade: its own picture once more, dark, laid on the ground away from the sun, so no shadow map is needed. Farther off the clumps are fewer and broader, and
// those that go sink into the ground, none fades. Three draw calls: near, farther, far.
import * as THREE from 'three/webgpu';
import { Fn, attribute, clamp, cos, dot, float, floor, fract, ivec2, length, max, min, mix, normalize, positionGeometry, select, sin, smoothstep, texture, time, transformNormalToView, uniform, varyingProperty, vec2, vec3, vec4 } from 'three/tsl';
import { LitMaterial } from './light.js';
import { AIR, windAt } from './air.js';
import { V } from './frame.js';
import { SUN } from './sky.js';
import { rng } from './kit.js';
import { KIND, tuftSheet } from './tufts.js';

const WX = Math.cos(0.5), WY = Math.sin(0.5); // (the way the snow is blown: turf.js)
const TILE = 220, CAP = 96, CARD = 0, SHADE = 2, SOD = 3;
const FINE = [4.4, 3], SOME = [1.9, 1.5]; // px of a picture 1600 wide that a px of the lane covers: from here on all tufts are drawn, and more than the coarsest ones (the first where the camera looks low over the land and sees far, the second where it looks down)
const WIDE = [1500, 1900]; // the picture's width (px of the lane) at which it starts to go, and is gone

// ---------------------------------------------------------------- the patch
function patch(seed) {
  const R = rng(seed), r = (a, b) => a + (b - a) * R(), P = [], N = [], Q = [], C = [], out = [[], [], []]; let at = [0, 0, 0], own = 0, rank = 0;
  // (a corner of a card: x -1 .. 1 across it, y 0 at its foot, 1 at its tip, z how far out from the middle it stands, in its widths; n: which way it leans, seen from the eye (1, 0: straight away), and how much more or less than the others; own: which card of its clump)
  const v = (part, x, y, z, n, tone, size, h) => { P.push(x, y, z); N.push(n[0] * 127, n[1] * 127, n[2] * 127, h * 127); Q.push(at[0], at[1], part, at[2]); C.push(tone * 255, size * 255, rank * 127, own * 255); return P.length / 3 - 1; };
  function clump(turns, shade) {
    const I = out[rank], off = r(-0.42, 0.42), size = R();
    if (shade) { own = 0; const [a, b, c, d] = [[-1, 0], [1, 0], [1, 1], [-1, 1]].map(([x, y]) => v(SHADE, x, y, 0, [1, 0, 0], 0.5, size, y)); I.push(a, b, c, a, c, d); }
    turns.forEach((t, k) => { own = k / 3; const f = t + off + r(-0.2, 0.2), n = [Math.cos(f), Math.sin(f), r(-1, 1)], z = r(0.02, 0.16), tone = r(0.2, 0.8), [a, b, c, d] = [[-1, 0], [1, 0], [1, 1], [-1, 1]].map(([x, y]) => v(CARD, x, y, z, n, tone, size, y)); I.push(a, b, c, a, c, d); });
  }
  const grid = (step, f) => { const n = Math.round(TILE / step), s = TILE / n; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { at = [(i + 0.5 + r(-0.5, 0.5)) * s, (j + 0.5 + r(-0.5, 0.5)) * s, R()]; f(i, j); } };
  rank = 0; grid(9.2, () => clump([0.15, -1.15, 1.2], true));
  rank = 1; grid(6.6, () => clump([-0.55, 0.65], true));
  rank = 2; grid(5.4, () => clump([-0.6, 0.55], false));
  // sods, clods and stones: low lumps of five faces (they lie only along torn edges and on worn ground)
  const lump = (x, y, z, n, tone, h) => { const l = Math.hypot(...n) || 1; return v(SOD, x, y, z, n.map(q => q / l), tone, 0, h); }; own = 0;
  rank = 1; grid(14, () => { const n = 5, a0 = r(0, 6.28), I = out[1], T = lump(r(-0.2, 0.2), r(0.6, 1), r(-0.2, 0.2), [r(-0.3, 0.3), 1, r(-0.3, 0.3)], r(0.45, 0.7), 1), E = Array.from({ length: n }, (_, j) => { const a = a0 + (j + r(-0.3, 0.3)) / n * 6.283, d = r(0.7, 1.25); return lump(Math.cos(a) * d, -0.12, Math.sin(a) * d, [Math.cos(a), 0.5, Math.sin(a)], r(0.25, 0.5), 0); }); for (let j = 0; j < n; j++) I.push(T, E[(j + 1) % n], E[j]); });
  const g = { position: new THREE.Float32BufferAttribute(P, 3), mdN: new THREE.BufferAttribute(new Int8Array(N), 4, true), mdR: new THREE.Float32BufferAttribute(Q, 4), mdC: new THREE.BufferAttribute(new Uint8Array(C), 4, true) };
  g.normal = g.mdN; return { g, index: new THREE.BufferAttribute(new Uint32Array([...out[0], ...out[1], ...out[2]]), 1), counts: [out[0].length + out[1].length + out[2].length, out[0].length + out[1].length, out[0].length] };
}

// o: what sward.js has (the wear map, the noise, tone; plan, planAt: the picture of the country past the lane, fields.js); at: where that draws its blades
export function createMeadow(o, at) {
  const { S, MARGIN, GD } = o, X0 = 610, Y0 = MARGIN + 600, FD = 30; // (the maps hold two pieces of ground, one below the other: the lane, a point every GD px, and the land round it, X0 and Y0 px further, a point every FD px)
  const lens = uniform(new THREE.Vector4(1, 1, 1, 0)), lod = uniform(new THREE.Vector2(4, 2)), G = uniform(new THREE.Vector4(2, 2, 2, 2)), B = uniform(new THREE.Vector4(1, 1, 1, 1)), sheet = uniform(new THREE.Vector2(2, 5)); // (lens: px of the picture a px of the lane covers at distance 1; how much of it all shows; how dense; how far the blades of sward.js take over. G: the points of both pieces, B: the lane's middle and its size, sheet: the maps' size)
  const tex = (f, t) => { const x = new THREE.DataTexture(t === THREE.FloatType ? new Float32Array(10) : new Uint8Array(40), 2, 5, f, t); if (t !== THREE.FloatType) x.magFilter = x.minFilter = THREE.LinearFilter; x.needsUpdate = true; return x; };
  const high = tex(THREE.RedFormat, THREE.FloatType), land = tex(THREE.RGBAFormat, THREE.UnsignedByteType), soil = tex(THREE.RGBAFormat, THREE.UnsignedByteType), lie = tex(THREE.RGBAFormat, THREE.UnsignedByteType); // (land: the ground's colour, its root; alpha: how well anything grows there. soil: the bare earth's; alpha: how deep the snow lies. lie: r how near a rock, a wall, a field, a track is; g how near water; b how far it is the orcs' dry land; a the dwarves' highland)
  let meshes = null, key = '', full = null, ti = 0, tj = 0; const I0 = -Math.ceil(X0 / TILE), J0 = -Math.ceil((Y0 - MARGIN) / TILE), T = [0, 1, 2].map(() => new Float32Array(CAP * 4)), buf = T.map(a => { const b = new THREE.InstancedBufferAttribute(a, 4); b.setUsage(THREE.DynamicDrawUsage); return b; });

  function material(paint) {
    const sheetTex = tuftSheet(), m = new LitMaterial({ roughness: 0.92, metalness: 0, side: THREE.DoubleSide }); m.name = 'Meadow';
    const vC = varyingProperty('vec3', 'vMdC'), vS = varyingProperty('vec3', 'vMdS'), vH = varyingProperty('vec3', 'vMdH'), vN = varyingProperty('vec3', 'vMdN'), vU = varyingProperty('vec4', 'vMdU'); // (the clump's colour, that of its straw, that of its heads; vU: where in the sheet, how much of a leaf it is, 1: a lump with no picture)
    m.positionNode = Fn(() => {
      const A = attribute('mdT', 'vec4'), Q = attribute('mdR', 'vec4'), C = attribute('mdC', 'vec4'), nn = attribute('mdN', 'vec4'), q = positionGeometry, turn = p => vec2(p.x.mul(A.z).sub(p.y.mul(A.w)), p.x.mul(A.w).add(p.y.mul(A.z)));
      const w = A.xy.add(turn(Q.xy.sub(TILE / 2))).toVar(), part = Q.z, is = k => part.sub(k).abs().lessThan(0.5), seed = fract(Q.w.add(sin(A.x.mul(0.37).add(A.y.mul(0.73))).mul(3.7))).toVar(), seed2 = fract(seed.mul(17.31)).toVar(), h = nn.w, rank = C.z.mul(2);
      const p0 = w.add(B.xy).toVar(), over = p0.div(B.zw).toVar(), lane = min(min(over.x, over.x.oneMinus()), min(over.y, over.y.oneMinus())).greaterThanEqual(0), cell = select(lane, float(GD), float(FD)).toVar();
      const f = select(lane, clamp(p0.div(GD), vec2(0), G.xy.sub(1.001)), clamp(p0.add(vec2(X0, Y0 - MARGIN)).div(FD), vec2(0), G.zw.sub(1.001))).toVar(), c = floor(f).toVar(), t = f.sub(c).toVar(), row = select(lane, float(0), G.y.add(1)).toVar(), H = (a, b) => texture(high).load(ivec2(c.add(vec2(a, row.add(b))))).r;
      const h00 = H(0, 0).toVar(), h10 = H(1, 0).toVar(), h01 = H(0, 1).toVar(), h11 = H(1, 1).toVar(), y = mix(mix(h00, h10, t.x), mix(h01, h11, t.x), t.y).toVar(), sl = vec2(mix(h10.sub(h00), h11.sub(h01), t.y), mix(h01.sub(h00), h11.sub(h10), t.x)).div(cell).toVar(), gn = normalize(vec3(sl.x.negate(), 1, sl.y.negate())).toVar(); // (sl: how the ground rises along x and z)
      const uv = f.add(vec2(0.5, row.add(0.5))).div(sheet).toVar(), L = texture(land, uv).level(0).toVar(), D = texture(soil, uv).level(0).toVar(), E = texture(lie, uv).level(0).toVar();
      const pf = w.sub(o.planAt.xy).mul(o.planAt.zw).toVar(), plan0 = texture(o.plan(), vec2(pf.x, pf.y.oneMinus())).level(0).toVar(), plan = plan0.a.mul(select(lane, float(0), smoothstep(0, 0.05, min(min(pf.x, pf.x.oneMinus()), min(pf.y, pf.y.oneMinus()))))).toVar(), till = mix(float(1), smoothstep(0.76, 0.98, plan0.g.div(max(plan0.r, 0.004))), smoothstep(0.35, 0.7, plan)).toVar(); // (past the lane: the use of each parcel, its tracks and ditches. Nothing stands on ploughed land and stubble)
      const n1 = texture(o.noise, w.mul(1 / 118).add(0.41)).level(0).toVar(), n2 = texture(o.noise, w.mul(1 / 233).add(vec2(0.17, 0.63))).level(0).toVar(), n3 = texture(o.noise, w.mul(1 / 540).add(0.13)).level(0).toVar(), painted = select(lane, texture(paint, vec2(over.x, over.y.oneMinus())).level(0).a, float(0)).toVar();
      // how worn the ground is, as the ground's own shader has it (turf.js: k)
      const w0 = select(lane, texture(o.wear, over).level(0).r, float(0)).toVar(), k = clamp(w0.sub(0.06).mul(1.55).add(n1.r.sub(0.5).mul(0.9)).add(n1.g.sub(0.5).mul(0.2)).mul(smoothstep(0.03, 0.2, w0)), 0, 1).add(seed.sub(0.5).mul(0.16)).toVar();
      const inside = smoothstep(0, 5, min(min(f.x, G.z.sub(1).sub(f.x)), min(f.y, G.w.sub(1).sub(f.y)))).max(select(lane, float(1), float(0))), way = smoothstep(0.86, 0.5, painted.add(seed2.sub(0.5).mul(0.3))).toVar(), grow = smoothstep(0.12, 0.5, L.a.add(seed2.sub(0.5).mul(0.3))).mul(way).mul(inside).mul(till).toVar();
      const base = mix(L.rgb.mul(L.rgb), plan0.rgb, plan).toVar(), mud = D.rgb.mul(D.rgb).toVar(), snow = D.a.add(texture(o.noise, vec2(w.x.mul(WX).add(w.y.mul(WY)).mul(1 / 290), w.y.mul(WX).sub(w.x.mul(WY)).mul(1 / 64)).add(vec2(0.53, 0.19))).level(0).r.sub(0.5).mul(0.86).add(n1.r.sub(0.5).mul(0.2)).add(n1.g.sub(0.5).mul(0.08)).mul(smoothstep(0, 0.16, D.a))).max(0).toVar() /* (as it lies: turf.js) */, lies = smoothstep(0.12, 0.46, k).toVar(), stands = grow.mul(smoothstep(0.62, 0.4, k)).toVar();
      // what kind of place it is
      const torn = max(smoothstep(0.1, 0.35, painted).mul(smoothstep(0.95, 0.6, painted)), smoothstep(0.05, 0.4, till).mul(smoothstep(0.95, 0.6, till))).toVar(), verge = max(max(max(E.r, smoothstep(0.24, 0.4, snow).mul(smoothstep(0.66, 0.52, snow)).mul(0.8)), smoothstep(0.99, 0.7, till)), max(smoothstep(0.03, 0.16, painted).mul(way), smoothstep(0.02, 0.09, w0).mul(smoothstep(0.34, 0.16, w0)))).toVar(), orc = E.b.toVar(), cold = E.a.toVar(), damp = smoothstep(0.25, 0.8, E.g.add(n1.r.sub(0.5).mul(0.7))).mul(cold.oneMinus()).mul(orc.mul(0.6).oneMinus()).toVar();
      const kind = n3.r.sub(0.5).add(n1.r.sub(0.5).mul(0.5)).toVar(), swell = n2.r.sub(0.5).mul(1.3).add(n1.r.sub(0.5).mul(0.8)).add(n1.g.sub(0.5).mul(0.55)).toVar(), s3 = fract(seed.mul(61.7)).toVar(), s4 = fract(seed.mul(113.3)).toVar(), s5 = fract(seed.mul(197.9)), sk = fract(seed2.add(C.w.mul(1.31))).toVar(); // (swell: where the long grass is, as the ground's own shader has it: turf.js bedded. sk: another number for each card of a clump)
      const dry = smoothstep(-0.02, 0.1, kind.add(n2.g.sub(0.5).mul(0.35))).mul(damp.oneMinus()).toVar(), long = smoothstep(0.03, 0.2, swell).toVar(), bed = smoothstep(0.04, 0.2, swell.add(kind.mul(0.7)).sub(0.03)).mul(dry).mul(lies.oneMinus()).toVar(); // (bed: tall dry grass)
      const drift = smoothstep(0.53, 0.6, n2.g.mul(0.55).add(n1.b.mul(0.45))).mul(bed.oneMinus()).mul(damp.oneMinus()).mul(orc.oneMinus()).mul(cold.oneMinus()).toVar(), heath = smoothstep(0.02, 0.12, swell).mul(cold).toVar(), white = smoothstep(0.16, 0.4, snow).toVar(); // (a drift of flowers; heather; under snow)
      // whether one stands here: short turf in islands with the plain ground between them, the rest in its drifts. Whole, or not at all
      const far3 = vec3(w.x, y, w.y).sub(V.eye), spx = lens.x.div(max(length(far3), 1)).toVar(), off = smoothstep(3.4, 1.1, spx).toVar(); // (spx: how large it is seen; off: how far off, 0 .. 1)
      const isle = clamp(n1.g.sub(0.5).mul(2.8).add(n2.g.sub(0.5).mul(1.9)).add(n1.r.sub(0.5).mul(0.9)).add(off.mul(-0.22).add(0.62)), 0, 1).toVar(), many = max(isle.mul(mix(0.9, 0.55, orc)), max(max(long, bed).mul(0.94), max(damp.mul(0.85), verge.mul(0.9)))).toVar(); many.assign(mix(many, smoothstep(0.08, 0.24, swell).mul(smoothstep(0.5, 0.85, isle)).mul(0.62).add(verge.mul(0.3)).mul(off.mul(-0.6).add(1)), white)); /* (in the snow they stand in a few thick places, and from afar only the thickest are seen: scattered evenly they were a leopard's skin) */ many.mulAssign(stands.mul(lies.mul(-0.4).add(1)));
      // which clump, how wide and how high (px; a man is 11), how far it leans out from its root
      const n = floor(sk.mul(4)).toVar(), W = mix(float(7.4), float(10.4), s4).toVar(), T = mix(float(1.7), float(2.9), s3).mul(isle.mul(0.55).add(0.7)).toVar(), lean = float(0.92).toVar(), be = (c, k, w, t, l) => { const on = c.toVar(); n.assign(select(on, k, n)); W.assign(select(on, w, W)); T.assign(select(on, t, T)); lean.assign(select(on, float(l), lean)); };
      const of = (k, m) => floor(sk.mul(m)).add(k), rnd = (a, b) => mix(float(a), float(b), s3), at4 = (a, b) => mix(float(a), float(b), s4);
      be(seed2.lessThan(dry.mul(0.7)), float(KIND.dryturf), W, T, 0.92); be(s4.greaterThan(0.86).and(dry.lessThan(0.5)).and(cold.lessThan(0.5)), float(KIND.clover), at4(6, 9), rnd(1.5, 2.1), 1.1);
      be(s3.lessThan(long.mul(0.9)), of(KIND.long, 3), at4(7, 10), rnd(3.2, 5.4).mul(long.mul(0.35).add(0.72)), 0.6);
      be(s4.lessThan(drift.mul(0.75)), select(long.greaterThan(0.3), float(KIND.bloom), select(sk.lessThan(0.6), float(KIND.bloom), float(3))), at4(6.5, 9), rnd(2.7, 4.2), 0.6);
      be(s3.lessThan(bed.mul(0.92)), of(KIND.ears, 2), at4(6.4, 9), rnd(4.4, 6.6).mul(bed.mul(0.4).add(0.66)), 0.42);
      be(s3.lessThan(damp), select(seed2.lessThan(0.5), float(KIND.reed), of(KIND.long, 2)), at4(5.6, 7.6), rnd(4.6, 7.2), 0.3);
      be(s4.lessThan(verge.mul(0.34)).and(orc.max(cold).lessThan(0.5)), select(seed2.lessThan(0.16), float(KIND.dock), select(seed2.lessThan(0.36), float(KIND.thistle), select(seed2.lessThan(0.5).and(dry.lessThan(0.5)), float(KIND.fern), of(KIND.long, 3)))), rnd(5.4, 7.4), rnd(3, 4.8), 0.55);
      be(s3.lessThan(heath.mul(0.8)), float(KIND.heath), at4(6, 9), rnd(2, 3.4), 0.7);
      be(seed2.lessThan(orc.mul(0.9)), select(sk.lessThan(0.66), float(KIND.spike), select(sk.lessThan(0.84), float(KIND.dryturf), float(KIND.ears + 1))), at4(5, 8.4), rnd(1.8, 4).mul(max(long, bed).mul(0.5).add(0.72)), 0.62);
      be(s4.lessThan(white), select(sk.lessThan(0.7), float(KIND.snow), select(sk.lessThan(0.86), float(KIND.ears), float(KIND.spike))), at4(5, 8), rnd(1.7, 3.4), 0.5);
      be(seed2.mul(0.85).add(0.1).lessThan(lies), float(KIND.flat), at4(4.4, 6.6), rnd(1, 1.7), 1.2); const pressed = n.sub(KIND.flat).abs().lessThan(0.5);
      // how far off it is: the small ones sink into the ground, the others grow broader
      const keep = select(rank.greaterThan(1.5), smoothstep(lod.x, lod.x.mul(1.18), spx), select(rank.greaterThan(0.5), smoothstep(lod.y, lod.y.mul(1.2), spx), float(1))), size = select(s5.lessThan(many), float(1), float(0)).mul(keep).mul(lens.y).toVar();
      W.mulAssign(size.mul(off.mul(white.mul(-0.6).add(0.85)).add(1)).mul(C.y.mul(0.3).add(0.85))); T.mulAssign(size.mul(off.mul(0.45).add(1)).mul(n1.r.sub(0.5).mul(0.7).add(1))); lean.addAssign(nn.z.mul(0.2)); lean.addAssign(float(1.15).sub(lean).max(0).mul(smoothstep(0.62, 0.95, V.fwd.y.negate())).mul(0.6)); // (seen from high up they lie further out)
      // --- a card: it leans out from the root, away from the eye; the wind bends it and runs over the beds in waves
      const from = normalize(w.sub(V.eye.xz)).toVar(), d = from.mul(nn.x).add(vec2(from.y.negate(), from.x).mul(nn.y)).toVar(), across = vec2(d.y.negate(), d.x), tip = h.mul(T).toVar();
      const wind = windAt(vec3(w.x, 0, w.y)).toVar(), wave = sin(dot(w, AIR.dir).mul(0.055).sub(time.mul(1.7)).add(n1.r.mul(9))).toVar(), blown = AIR.dir.mul(wind.mul(0.3).add(wave.mul(wind.mul(0.12).add(bed.mul(0.12)).add(0.05))).add(bed.mul(0.2)).add(0.06)).mul(tip);
      const ground = across.mul(q.x.mul(W).mul(0.5)).add(d.mul(q.z.mul(W).add(sin(lean).mul(tip)))).toVar(), card = vec3(ground.x.add(blown.x), cos(lean).mul(tip).add(dot(sl, ground)), ground.y.add(blown.y));
      // --- its shade: the same picture laid on the ground, away from the sun
      const sunXZ = SUN.dir.xz, sunL = max(length(sunXZ), 0.05), away = sunXZ.div(sunL).negate().toVar(), cast = min(sunL.div(max(SUN.dir.y, 0.12)), 1.5), sx = q.x.mul(W).mul(0.5), sz = tip.mul(cos(lean).mul(0.6).add(0.4)).mul(cast), sp = vec2(away.y.negate().mul(sx).add(away.x.mul(sz)), away.x.mul(sx).add(away.y.mul(sz))).mul(select(pressed, float(0), white.mul(-0.35).add(1))).toVar(), shade = vec3(sp.x, dot(sl, sp).add(0.2), sp.y);
      // --- sods and clods along what is torn open and round what is worn
      const xz = turn(q.xz).toVar(), clod = max(torn, smoothstep(0.2, 0.42, k.sub(seed2.mul(0.2))).mul(0.9)).mul(inside).mul(smoothstep(0.15, 0.4, seed)).mul(smoothstep(0.8, 0.4, snow)).mul(keep).mul(lens.y).mul(mix(0.7, 1.7, seed2.mul(seed2))).toVar(), lump = vec3(xz.x, q.y.mul(0.72), xz.y).mul(clod);
      const p = select(is(CARD), card, select(is(SHADE), shade, lump)).toVar();
      // --- its colours: the ground's where it stands, in three greens; two kinds of straw; dark at the root, pale at the tip
      const tone = o.tone(base, w).toVar(), lum = dot(tone, vec3(0.3, 0.6, 0.1)).toVar(), hay = mix(vec3(1.32, 1.12, 0.6), vec3(1.22, 1.08, 0.7), s4).mul(lum).toVar(), dead = mix(vec3(0.26, 0.2, 0.11), vec3(0.3, 0.265, 0.19), seed2).mul(orc.mul(-0.34).add(1)).toVar(); // (in the badlands darker: by moonlight it outshone the machines)
      const hue = select(s3.lessThan(0.5), vec3(0.84, 0.93, 0.74), vec3(1.02, 1, 0.76)), grass = tone.mul(mix(vec3(1), hue, orc.max(cold).mul(0.7).oneMinus())).toVar(); hay.assign(mix(hay, dead, max(orc.mul(0.6), max(cold.mul(0.6), white.mul(0.9))))); hay.mulAssign(lies.mul(-0.3).add(1));
      grass.assign(mix(grass, hay, max(max(bed.mul(0.45), lies.mul(0.4)), dry.mul(0.16)))); { const earth = mix(tone.mul(0.8), mud.mul(1.5), 0.55), at = select(pressed, float(0.6), float(0)); grass.assign(mix(grass, earth, at)); hay.assign(mix(hay, earth.mul(1.25), at)); } grass.assign(mix(grass, vec3(0.6, 0.86, 0.72).mul(lum), damp.mul(0.6))); grass.assign(mix(grass, mix(vec3(0.17, 0.135, 0.08), vec3(0.24, 0.2, 0.12), seed2), orc.mul(0.55))); grass.assign(mix(grass, dead, max(cold.mul(0.62), white.mul(0.85)))); { const frost = white.mul(off.mul(0.34).add(0.06)); grass.assign(mix(grass, vec3(0.4, 0.295, 0.165).mul(seed2.mul(0.3).add(0.85)), white.mul(0.8))); hay.assign(mix(hay, vec3(0.46, 0.35, 0.2), white.mul(0.8))); grass.assign(mix(grass, vec3(0.3, 0.325, 0.36), frost)); hay.assign(mix(hay, vec3(0.33, 0.35, 0.37), frost)); } grass.assign(mix(grass, vec3(0.17, 0.135, 0.085), heath.mul(0.6)));
      const petal = select(n3.g.greaterThan(0.53), vec3(0.44, 0.31, 0.045), select(n3.g.lessThan(0.47), vec3(0.24, 0.17, 0.4), vec3(0.42, 0.41, 0.36))), of1 = k => n.sub(k).abs().lessThan(0.5), lit = mix(mix(float(0.62), float(0.84), off), mix(mix(float(1.16), float(1.32), max(long, bed)), float(1.03), off.mul(0.85)), h).mul(C.x.mul(0.3).add(0.85)).mul(seed.mul(0.2).add(0.9)).mul(wave.mul(bed).mul(0.1).mul(h).add(1)).toVar();
      const under = mix(mix(tone, mud, lies.mul(0.6)), vec3(0.42, 0.47, 0.55), smoothstep(0.42, 0.5, snow)).mul(mix(mix(vec3(0.42, 0.47, 0.55), vec3(0.76, 0.79, 0.85), h), vec3(0.86), max(off.mul(0.7), white.mul(0.7))));
      vC.assign(select(is(CARD), grass.mul(lit), select(is(SHADE), under, mud.mul(C.x.mul(1.5).add(0.35))))); vS.assign(hay.mul(lit)); vH.assign(select(of1(KIND.snow), vec3(0.34, 0.37, 0.41), select(of1(KIND.reed), vec3(0.13, 0.08, 0.045), select(of1(KIND.heath), vec3(0.19, 0.115, 0.075), select(of1(KIND.thistle), vec3(0.3, 0.1, 0.31), select(of1(KIND.clover), vec3(0.38, 0.33, 0.33), petal))))));
      const face = vec3(across.x.mul(q.x).mul(0.4).sub(d.x.mul(0.3)), 0.4, across.y.mul(q.x).mul(0.4).sub(d.y.mul(0.3))), nt = turn(nn.xz); vN.assign(normalize(select(is(SHADE), gn, select(is(SOD), vec3(nt.x, nn.y, nt.y).add(gn.mul(0.25)), gn.add(face.mul(0.6)))))); // (lit like the ground it stands on, with a little of its own roundness, so that a field does not sparkle)
      // where its picture lies in the sheet: eight low boxes in two rows, twelve high ones under them
      const flip = fract(seed.mul(37.7).add(C.w.mul(1.5))).lessThan(0.5), u = select(flip, q.x.negate(), q.x).mul(0.488).add(0.5), low = n.lessThan(7.5), m0 = select(low, n, n.sub(8)).toVar(), row0 = floor(m0.div(4)).toVar(), bx = m0.sub(row0.mul(4)).add(u).mul(0.25), hv = h.mul(0.97).add(0.012), by = select(low, row0.add(hv).mul(0.125), row0.add(hv).mul(0.25).add(0.25));
      vU.assign(vec4(bx, by, select(is(CARD), mix(float(0.35), float(0.9), h), float(0)), select(is(SOD), float(1), float(0))));
      return vec3(w.x.add(p.x), y.add(p.y).sub(select(is(SHADE), float(0), float(0.1))), w.y.add(p.z));
    })();
    const t = texture(sheetTex, vU.xy).toVar(); m.colorNode = select(vU.z.greaterThan(0.2), mix(mix(vC, vS, t.b), vH, t.g).mul(t.r.mul(2)), vC); m.opacityNode = max(t.a, vU.w); m.alphaTest = 0.5;
    m.normalNode = transformNormalToView(vN).normalize(); m.leaf = vU.z; m.drinks = float(0.4);
    return m;
  }

  return {
    // the first: nx x ny points of the lane { h, grown, gcol, gmud, wet }: the ground's heights, how well anything grows (0 .. 1), its colours (gcol's fourth: how deep the snow lies; gmud's: how far it is the orcs' land) and the water (NaN: dry) at each of them; F: { ox, oy, pos, gcol, gmud }: the mesh of the land round it; wooded(x, y): 0 .. 1
    build({ nx, ny, h, grown, gcol, gmud, wet }, F, wooded, paint) {
      key = ''; const fx = Math.ceil((S.W + 2 * X0) / FD) + 1, fy = Math.ceil((S.H + 2 * Y0) / FD) + 1, tw = Math.max(nx, fx), th = ny + 1 + fy, N = nx * ny, [a, b, d] = [0, 1, 2].map(() => new Uint8Array(tw * th * 4)), q0 = new Float32Array(tw * th), to = v => v < 0 ? 0 : v > 1 ? 255 : v * 255, root = v => to(Math.sqrt(Math.max(0, v))), dry = i => wet[i] !== wet[i], sweep = f => { // (how many cells to the nearest one where f holds: two sweeps)
        const q = new Float32Array(N).fill(99); for (let i = 0; i < N; i++) if (f(i)) q[i] = 0;
        for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const e = j * nx + i; if (i) q[e] = Math.min(q[e], q[e - 1] + 1); if (j) q[e] = Math.min(q[e], q[e - nx] + 1, i ? q[e - nx - 1] + 1.4 : 99, i < nx - 1 ? q[e - nx + 1] + 1.4 : 99); }
        for (let j = ny - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) { const e = j * nx + i; if (i < nx - 1) q[e] = Math.min(q[e], q[e + 1] + 1); if (j < ny - 1) q[e] = Math.min(q[e], q[e + nx] + 1, i ? q[e + nx - 1] + 1.4 : 99, i < nx - 1 ? q[e + nx + 1] + 1.4 : 99); }
        return q; }, edge = sweep(i => !(grown[i] > 0.08) && dry(i)), shore = sweep(i => !dry(i));
      ti = Math.ceil((S.W + X0) / TILE) - I0; tj = Math.ceil((S.H + Y0 + MARGIN) / TILE) - J0; G.value.set(nx, ny, fx, fy); B.value.set(S.W / 2, S.MID + MARGIN, S.W, S.H + 2 * MARGIN); sheet.value.set(tw, th);
      let white = false; for (let i = 0; i < N && !white; i++) white = gcol[i * 4 + 3] > 0.05;
      full = new Uint8Array(ti * tj); const mark = (x, y) => { const i = Math.floor(x / TILE) - I0, j = Math.floor((y + MARGIN) / TILE) - J0; if (i >= 0 && j >= 0 && i < ti && j < tj) full[j * ti + i] = 1; }; // (x, y: battlefield px)
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const e = j * nx + i, l = e * 4, m = j * tw + i, k = m * 4, g = grown[e]; q0[m] = h[e]; for (let q = 0; q < 3; q++) { a[k + q] = root(gcol[l + q]); b[k + q] = root(gmud[l + q]); } a[k + 3] = to(g); b[k + 3] = to(gcol[l + 3]); d[k] = to((3.4 - edge[e]) / 2.4); d[k + 1] = to((6 - shore[e]) / 5); d[k + 2] = to(gmud[l + 3]); d[k + 3] = white ? to(gcol[l + 3] * 6) : 0; if (g > 0.12) mark(i * GD, j * GD - MARGIN); }
      if (F) { // the land round the lane, read off its own coarse mesh, so that the grass stands on it and not in it
        const { ox, oy, pos, gcol: C, gmud: M } = F, W = ox.length, find = (L, v) => { let i = 0, k = L.length - 2; while (i < k) { const m = (i + k + 1) >> 1; if (L[m] <= v) i = m; else k = m - 1; } return i; };
        for (let j = 0; j < fy; j++) for (let i = 0; i < fx; i++) {
          const x = i * FD - X0, y = j * FD - Y0, u = find(ox, x), v = find(oy, y), s = (x - ox[u]) / (ox[u + 1] - ox[u]), t = (y - oy[v]) / (oy[v + 1] - oy[v]), A = v * W + u, D = A + W + 1, [n0, n1, n2, w1, w2] = s + t <= 1 ? [A, A + 1, A + W, s, t] : [D, A + W, A + 1, 1 - s, 1 - t], at = (L, z, q) => L[n0 * z + q] * (1 - w1 - w2) + L[n1 * z + q] * w1 + L[n2 * z + q] * w2;
          const e = (j + ny + 1) * tw + i, k = e * 4, snow = at(C, 4, 3), g = snow < -0.02 ? 0 : 1 - 0.75 * wooded(x, y); q0[e] = at(pos, 3, 1); for (let q = 0; q < 3; q++) { a[k + q] = root(at(C, 4, q)); b[k + q] = root(at(M, 4, q)); } a[k + 3] = to(g); b[k + 3] = to(snow); d[k] = d[k + 1] = 0; d[k + 2] = to(at(M, 4, 3)); d[k + 3] = white ? to(snow * 6) : 0; if (g > 0.12) mark(x, y);
        }
      }
      for (const [t, data] of [[high, q0], [land, a], [soil, b], [lie, d]]) { t.dispose(); t.image = { data, width: tw, height: th }; t.needsUpdate = true; }
      if (meshes) return; const P = patch(20261227), mt = material(paint);
      meshes = P.counts.map((count, i) => { const g = new THREE.InstancedBufferGeometry(); for (const k in P.g) g.setAttribute(k, P.g[k]); g.setIndex(P.index); g.setDrawRange(0, count); g.setAttribute('mdT', buf[i]); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); const q = new THREE.Mesh(g, mt); q.name = 'meadow' + i; q.frustumCulled = false; q.visible = false; q.receiveShadow = true; o.grp.add(q); return q; });
    },
    dug(h) { const nx = G.value.x, ny = G.value.y, tw = sheet.value.x, q = high.image.data; if (tw === nx) q.set(h); else for (let j = 0; j < ny; j++) q.set(h.subarray(j * nx, (j + 1) * nx), j * tw); high.needsUpdate = true; }, // (a shell hole)
    // each frame: the patches the camera sees. dense: 1 the whole of it, 0.5 the coarser tufts only, 0 none
    frame(dense) {
      if (!meshes) return; const e = V.eye.value, F = V.fwd.value, r = V.right.value, u = V.up.value, hw = r.length(), hh = u.length(), A = AIR.focus.value, away = Math.hypot(e.x - A.x, e.y, e.z - A.y), wide = 2 * away * hw, show = Math.max(0, Math.min(1, (WIDE[1] - wide) / (WIDE[1] - WIDE[0])));
      if (!(dense > 0) || !(show > 0.02) || !(away > 1)) { if (key !== '-') { key = '-'; for (const m of meshes) { m.visible = false; m.geometry.instanceCount = 0; } } return; }
      const px = 1600 / (2 * hw), L = [[], [], []], sw = Math.sqrt(1 + hw * hw), sh = Math.sqrt(1 + hh * hh), half = TILE * 0.708 + 2, x0 = I0 * TILE - S.W / 2, z0 = J0 * TILE - S.MID - MARGIN; const down = Math.max(0, Math.min(1, (-F.y - 0.48) / 0.24)), some = SOME[0] + (SOME[1] - SOME[0]) * down, fine = FINE[0] + (FINE[1] - FINE[0]) * down, half2 = dense < 0.8, a1 = half2 ? 1e9 : fine, a2 = half2 ? fine * 0.8 : some; lod.value.set(a1, a2); lens.value.set(px, show, dense, Math.max(0, Math.min(0.8, (200 - wide) / 60)));
      for (let j = 0; j < tj; j++) for (let i = 0; i < ti; i++) {
        if (!full[j * ti + i]) continue; const x = x0 + (i + 0.5) * TILE, z = z0 + (j + 0.5) * TILE, a = x - e.x, b = 6 - e.y, c = z - e.z, d = a * F.x + b * F.y + c * F.z;
        if (d < -half || Math.abs(a * r.x + b * r.y + c * r.z) / hw > d * hw + half * sw || Math.abs(a * u.x + b * u.y + c * u.z) / hh > d * hh + (half + 8) * sh) continue;
        const nx0 = Math.max(0, Math.abs(a) - TILE / 2), nz0 = Math.max(0, Math.abs(c) - TILE / 2), s = px / Math.max(1, Math.hypot(nx0, b, nz0)); // (as large as it is seen at its nearest corner)
        L[s > a1 ? 0 : s > a2 ? 1 : 2].push([d, x, z, (Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 3 & 3]);
      }
      const now = L.map(q => q.map(t => t[1] + ',' + t[2]).sort().join(';')).join('|');
      if (now !== key) { key = now; L.forEach((q, n) => { q.sort((a, b) => a[0] - b[0]); const c = Math.min(CAP, q.length); for (let i = 0; i < c; i++) { const t = q[i][3], k = i * 4; T[n][k] = q[i][1]; T[n][k + 1] = q[i][2]; T[n][k + 2] = [1, 0, -1, 0][t]; T[n][k + 3] = [0, 1, 0, -1][t]; } buf[n].needsUpdate = true; meshes[n].geometry.instanceCount = c; }); }
      for (const m of meshes) m.visible = m.geometry.instanceCount > 0;
    },
    get tris() { return meshes ? meshes.map(m => [m.geometry.drawRange.count / 3, m.geometry.instanceCount]) : null; }
  };
}
