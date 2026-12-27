// Lanefront "next" renderer: boulders, the stones and the grit that lie round them, and the lumps at the foot of the cliffs. They are eight real ones (free scans,
// tools/bake-stones.py), each a net of few triangles with its place in two pictures for all of them:
//   skinA  which way it faces (two numbers), how far it stands out of what is round it (worn edges, hollows), how much light reaches it
//   skinB  its colour against its own middle one (the root of a quarter of it): the land gives it its hue, and what lies on it (moss, snow, sand)
// Until they are in (stone.js stoneScans), and on the lowest graphics levels, stand-ins: forms worked out in rockform.js (every way one can look from a stone's middle has its
// height), 4 x 4 of them, a row a land, a column a form; a net of n x n squares is pulled over each.
import * as THREE from 'three/webgpu';
import { Fn, ivec2, positionGeometry, texture, attribute, varying, varyingProperty, vec2, vec3, vec4, float, mix, max, min, dot, cross, normalize, length, clamp, smoothstep, select, floor, fract, fwidth, sin, cos, abs, dFdx, dFdy, positionWorld, cameraViewMatrix, step } from 'three/tsl';
import { seenAt, fogged, rigMaterial } from './rig.js';
import { rng } from './kit.js';
import { GA, GB, SOIL, TILE as LAID } from './turf.js';
import { Heap, LANDS, STONE, MODEL, TUFT, FAR, SCANS, LAID2, CH, whenScanned, ofLand, turnBy, landW, mixA, toLin } from './stone.js';
import { rockForm, skinAt, N } from './rockform.js';

const lim = (v, a, b) => v < a ? a : v > b ? b : v, SIDE = N * 4;
// ---------------------------------------------------------------- the two pictures
let skins = null; const baked = new Set();
function skinTextures() {
  if (skins) return skins;
  const make = c => { const d = new Uint8Array(SIDE * SIDE * 4); for (let i = 0; i < d.length; i++) d[i] = c[i & 3]; const t = new THREE.DataTexture(d, SIDE, SIDE, THREE.RGBAFormat); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t; };
  return skins = { A: make([128, 128, 128, 255]), B: make([128, 0, 0, 128]) };
}
// a land's stone of that form, in the pictures from now on
function formOf(li, v) {
  const F = rockForm(li, v), key = li * 4 + v; if (baked.has(key)) return F; baked.add(key);
  const S = skinTextures(), a = S.A.image.data, b = S.B.image.data; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const o = (j * N + i) * 4, q = ((li * N + j) * SIDE + v * N + i) * 4, k = Math.sqrt((0.62 + F.B[o] / 255 * 0.6 + (F.B[o + 3] > 150 ? 0.15 : 0)) / 4) * 255; for (let c = 0; c < 4; c++) a[q + c] = F.A[o + c]; b[q] = b[q + 1] = b[q + 2] = k; }
  S.A.needsUpdate = S.B.needsUpdate = true; return F;
}
let nodes = null; const pictures = () => { if (!nodes) { const S = SCANS.stones ? SCANS : skinTextures(); nodes = { A: texture(S.A), B: texture(S.B) }; whenScanned(() => () => { nodes.A.value = SCANS.A; nodes.B.value = SCANS.B; S.A.dispose(); S.B.dispose(); }); } return nodes; };
// ---------------------------------------------------------------- the material
// drawn as copies (rig.js Pool): turned and sized by the copy's own numbers, blackened by its char; its tint is the ground's colour where it lies.
// The Heap's attributes hold other things here than on a mountain. On stone: faceN how this one stone is turned (a quaternion), dist its place in the pictures and
// its size, aux: px over the ground, -, how much sky it sees. On earth, snow and grass round it (vcol.w 1): as in stone.js
export function poolStone(ctx) {
  const m = rigMaterial({ normals: true, side: THREE.DoubleSide }), iA = attribute('iA', 'vec4'), iB = attribute('iB', 'vec4'), iD = attribute('iD', 'vec4'), f = attribute('faceN', 'vec4'), a = iA.w, fall = iD.y.mul(Math.PI / 2);
  const pitch = attribute('iE', 'vec4').x, turned = v => { const y = v.y.mul(cos(fall)).sub(v.z.mul(sin(fall))), z = v.y.mul(sin(fall)).add(v.z.mul(cos(fall))), x = v.x.mul(cos(pitch)).sub(y.mul(sin(pitch))), h = v.x.mul(sin(pitch)).add(y.mul(cos(pitch))); return vec3(x.mul(cos(a)).add(z.mul(sin(a))), h, z.mul(cos(a)).sub(x.mul(sin(a)))); }; // (as rig.js turns the copy itself)
  m.shadowSide = THREE.BackSide; const sunk = ctx.high ? varyingProperty('float', 'vSunk') : float(0); // (sunk: a shell has dug the ground away there, and the earth heaped against the stone with it)
  if (ctx.high) { // (what lies round it, stones, earth and grass, follows the ground as it is dug now: aux.y; ctx.high: the ground's heights, sward.js)
    const as = m.positionNode, hug = attribute('aux', 'vec4').y.greaterThan(0.5); m.positionNode = Fn(() => {
      const q = vec3(as).toVar(), f = clamp(q.xz.add(ctx.from).div(ctx.cell), vec2(0), ctx.grid.xy.sub(1.001)).toVar(), i = floor(f).toVar(), t = f.sub(i).toVar(), H = (x, y) => texture(ctx.high).load(ivec2(i.add(vec2(x, y)))).r;
      const h00 = H(0, 0).toVar(), h10 = H(1, 0).toVar(), h01 = H(0, 1).toVar(), y = mix(mix(h00, h10, t.x), mix(h01, H(1, 1), t.x), t.y).add(positionGeometry.y.mul(iB.x)).toVar();
      const slant = length(vec2(mix(h10.sub(h00), H(1, 1).sub(h01), t.y), mix(h01.sub(h00), H(1, 1).sub(h10), t.x))).div(ctx.cell), low = q.y.sub(y).div(max(iB.x, 1)); // (where the ground is steep, or has been dug away, no collar of earth or snow lies round the stone: it stood there like a plaster tray)
      sunk.assign(select(hug, max(smoothstep(0.03, 0.12, low), smoothstep(0.17, 0.33, slant)), float(0)));
      return vec3(q.x, select(hug, y, q.y), q.z);
    })();
  }
  const q4 = vec4(f.xyz, max(float(1).sub(dot(f.xyz, f.xyz)), 0).sqrt()), about = v => v.add(cross(q4.xyz, cross(q4.xyz, v).add(v.mul(q4.w))).mul(2));
  const col = attribute('vcol', 'vec4'), dist = attribute('dist', 'vec4'), aux0 = attribute('aux', 'vec4'), stony = col.w.lessThan(0.25);
  const T = normalize(varying(select(stony, turned(about(vec3(1, 0, 0))), vec3(1, 0, 0)))), U = normalize(varying(select(stony, turned(about(vec3(0, 1, 0))), turned(attribute('normal', 'vec3'))))), scale = varying(iB.x), char = varying(iD.z), ground = varying(attribute('iC', 'vec4').xyz);
  const p = positionWorld, w = varying(f.w).mul(0.5).add(0.5).mul(255 / 64).add(1 / 64), land = floor(w), rnd = fract(w), soft = col.w, hard = soft.oneMinus(), lay = soft.greaterThan(0.25), icy = land.greaterThan(1.5).and(land.lessThan(2.5)), snowy = icy.or(ground.g.lessThan(0.95).and(min(ground.r, min(ground.g, ground.b)).greaterThan(0.36))), sandy = land.greaterThan(2.5).and(snowy.not()), S = pictures(); // (snowy: also a stone of another land where the ground round it is white: no moss there)
  const lies = f => select(snowy, ofLand(float(2), f), ofLand(land, f)), thin = snowy.and(icy.not()); // (thin: only patches of it)
  const facing = t => { const e2 = t.mul(2).sub(1).mul(1.004), ff = min(dot(e2, e2), 1), k2 = ff.oneMinus().sqrt().mul(2); return normalize(T.mul(e2.x.mul(k2)).add(U.mul(ff.mul(-2).add(1))).add(cross(T, U).mul(e2.y.mul(k2)))); };
  const A = S.A.sample(dist.xy).toVar(), B = S.B.sample(dist.xy).rgb, nS = select(lay, U, facing(A.rg)).toVar(), calm = select(lay, U, facing(S.A.sample(dist.xy).bias(3.2).rg)).toVar(); // (calm: the way it faces at large)
  const big = scale.mul(dist.z).mul(1.2), high = aux0.x.mul(255 / 4).mul(scale).div(MODEL).toVar(); // (big: how large this stone is, px; high: px over the ground)
  const flat = select(abs(calm.y).greaterThan(0.6), p.xz, select(abs(calm.x).greaterThan(abs(calm.z)), vec2(p.z, p.y), vec2(p.x, p.y)));
  const wide = texture(ctx.noise, p.xz.add(vec2(p.y.mul(0.6), p.y.mul(0.37))).mul(1 / 92)), run = texture(ctx.noise, vec2(p.x.add(p.z).mul(1 / 15), p.y.mul(1 / 190))), mott = texture(ctx.noise, p.xz.add(vec2(p.y.mul(0.8), p.y.mul(-0.7))).mul(1 / 27));
  const turf = GA().sample(flat.mul(LAID.a)).bias(0.8), turfS = GA().sample(flat.mul(LAID.a)).bias(2.3), grit = GA().sample(flat.mul(LAID.c).add(vec2(0.37, 0.11))).bias(1.4); // (S and grit: read coarser, for edges and heights: at full sharpness they broke up into a grid of single pixels)
  // (its finest grain, for a close camera: the cliff's scan, small; the pictures of a stone hold some ten dots a px)
  const px = length(fwidth(p)).mul(0.62).max(0.02), near = smoothstep(0.42, 0.14, px).mul(LAID2.scan).toVar(), fine = CH().sample(flat.mul(1 / 13).add(vec2(rnd.mul(3), rnd.mul(7)))), grain = fine.b.sub(0.55).mul(near).toVar();
  // the stone itself: its own colours round the land's hue, each stone a little darker or paler than the next; edges worn pale, hollows dark and warm
  const tint = B.mul(B).mul(4).toVar(), lum = dot(tint, vec3(0.25, 0.65, 0.1)).max(0.04).pow(0.78).toVar(), cav = A.b.sub(0.5).toVar(), up = nS.y;
  let c = mix(ofLand(land, l => l.rock[0]), ofLand(land, l => l.rock[1]), clamp(rnd.mul(0.6).add(wide.r.sub(0.5).mul(0.7)).add(0.3), 0, 1));
  c = mix(c, ofLand(land, l => l.other), smoothstep(0.45, 0.62, mott.r.mul(0.5).add(wide.g.mul(0.5))).mul(ofLand(land, l => l.bands)).mul(0.7));
  c = c.mul(mix(vec3(1, 1, 1), tint.div(dot(tint, vec3(0.25, 0.65, 0.1)).max(0.04)), select(icy, float(0.12), float(0.36)))).mul(lum).mul(select(icy, vec3(0.7, 0.62, 0.55), vec3(0.98, 0.98, 0.98))).mul(grain.mul(0.8).add(1)).mul(clamp(cav.mul(0.95).add(1), 0.5, 1.3)).mul(mix(vec3(0.62, 0.5, 0.42), vec3(1, 1, 1), smoothstep(-0.44, -0.12, cav))).mul(mix(vec3(1.06, 0.98, 0.88), vec3(0.98, 1, 1.02), smoothstep(0.6, 1.15, lum)));
  const wall = smoothstep(0.75, 0.35, up), streak = smoothstep(0.5, 0.62, run.r.mul(0.6).add(run.g.mul(0.45))).mul(wall); // (water has run down it)
  c = mix(c, c.mul(ofLand(land, l => l.damp)).mul(1.8), streak.mul(0.55));
  c = mix(c, ofLand(land, l => l.edge).mul(lum.mul(0.45).add(0.6)), smoothstep(0.1, 0.34, cav.add(grain.mul(0.2))).mul(select(snowy, float(0.25), float(0.5))));
  c = c.mul(mix(vec3(1, 1, 1), vec3(1.16, 1.08, 0.95), smoothstep(0.3, 0.85, up)));
  // lichen: pale crusts on what stands out, and gold or rust ones among them
  const crumbs = mott.g.mul(0.62).add(turf.r.sub(0.5).mul(0.2)).add(grit.r.sub(0.5).mul(0.16)).add(wide.b.mul(0.16)).add(cav.mul(0.12)), l1 = smoothstep(0.46, 0.5, crumbs), l2 = smoothstep(0.52, 0.55, crumbs);
  c = mix(c, mix(ofLand(land, l => l.crust), ofLand(land, l => l.rust), l2).mul(lum.mul(0.5).add(0.45)), l1.mul(select(snowy, float(0.15), float(0.32))));
  // its foot: damp, and earth splashed up on it
  const rag = wide.g.sub(0.5).mul(0.7).add(turf.g.sub(0.5).mul(0.3)).add(grit.g.sub(0.5).mul(0.3)), foot = high.div(max(big, 0.5)).add(rag.mul(0.5));
  c = c.mul(mix(vec3(0.46, 0.45, 0.47), vec3(1, 1, 1), smoothstep(0.02, 0.46, foot)));
  c = mix(c, ofLand(land, l => l.soil).mul(turf.g.mul(0.8).add(0.4)), smoothstep(0.17, 0.02, foot).mul(select(snowy, float(0.2), float(0.75))));
  // what lies on it: moss in its hollows, snow on all that looks up, blown sand; ragged where it ends
  const tuft = select(snowy, turf.b, select(sandy, turf.g, turf.r)).sub(0.5), fleck = mix(vec3(0.44, 0.55, 0.55), vec3(1.56, 1.45, 1.27), clamp(tuft.mul(select(snowy, float(0.6), select(sandy, float(0.5), float(1.15)))).add(0.5), 0, 1)).toVar();
  const lie = select(thin, vec3(2.4, 0.5, 2.8), lies(l => l.lie)), want = calm.y.mul(0.72).add(up.mul(0.28)).mul(lie.x).sub(cav.mul(lie.y)).add(mott.g.mul(0.5).add(wide.g.mul(0.5)).sub(0.5).mul(lie.z)).add(tuft.mul(0.3)).sub(select(thin, float(2.3), lies(l => l.need))).toVar(), over = smoothstep(-0.02, 0.05, want).mul(smoothstep(0.05, 0.3, calm.y)).mul(hard).toVar();
  c = c.mul(smoothstep(-0.16, -0.01, want).mul(over.oneMinus()).mul(0.42).oneMinus()); // (it is thick: a little shade where it ends)
  const green = mix(lies(l => l.cover), lies(l => l.cover2), smoothstep(0.35, 0.75, mott.g.mul(0.6).add(turf.r.mul(0.45)))).mul(select(thin, float(0.8), select(snowy, float(1), select(sandy, float(0.7), float(0.5))))).mul(fleck);
  const lit = mix(vec3(0.2, 0.24, 0.33), vec3(1, 1, 1), A.a); c = mix(c.mul(lit), green.mul(lit.mul(0.6).add(0.4)).mul(select(snowy, smoothstep(-0.02, 0.3, want).mul(0.22).add(0.78), float(1))), over);
  // the earth (snow) heaped against it, and the grass there: the ground's own grain; it ends in rags, where the real ground takes over
  const own = col.xyz.mul(col.xyz), lain = select(thin, mix(own, vec3(0.3, 0.27, 0.19), 0.75), own), some = aux0.w, s = mix(lain.mul(select(snowy, float(0.95), float(0.72))), mix(ground, ofLand(land, l => l.soil), select(thin, float(0.72), select(snowy, float(0), float(0.55)))).mul(select(snowy, float(0.84), float(1))), smoothstep(0, 0.4, some)).mul(select(snowy, vec3(1, 1, 1), mix(vec3(0.8, 0.85, 0.7), vec3(1.16, 1.04, 0.84), smoothstep(0.4, 0.6, wide.r.mul(0.62).add(grit.b.mul(0.24)).add(turf.r.mul(0.16)))))).mul(fleck);
  c = mix(c, s, soft).mul(mix(vec3(0.2, 0.25, 0.35), vec3(1, 1, 1), smoothstep(0, 1, aux0.z).mul(0.35).add(aux0.z.mul(0.65))));
  { const hi = max(c.sub(0.66), 0); c = min(c, vec3(0.66, 0.66, 0.66)).add(hi.mul(0.14).div(hi.add(0.14))); }
  m.colorNode = fogged(mix(c, c.mul(0.2).add(vec3(0.012, 0.01, 0.008)), char), seenAt(p));
  m.opacityNode = select(soft.greaterThan(0.5).and(some.add(sunk).greaterThan(0.02)).and(some.mul(select(snowy, float(0.85), float(1))).add(sunk.mul(1.6)).add(grit.g.sub(0.5).mul(0.9)).add(turfS.g.sub(0.5).mul(0.9)).add(wide.g.sub(0.5).mul(0.5)).greaterThan(0.56)), float(0), float(1)); m.alphaTest = 0.5;
  // the light: as its picture faces, rounded where snow or moss lies; tufts and clods as if they stood up from it
  const da = dFdx(p.xz), db = dFdy(p.xz), det = da.x.mul(db.y).sub(da.y.mul(db.x)), fa = dFdx(flat).toVar(), fb = dFdy(flat).toVar(), rise = k => { const t = GA().sample((k ? flat.add(k) : flat).mul(LAID.a)).grad(fa.mul(LAID.a).mul(2), fb.mul(LAID.a).mul(2)); return select(snowy, t.b.mul(0.36), select(sandy, t.g, t.r)); }, r0 = rise().toVar(), hx = rise(fa).sub(r0), hy = rise(fb).sub(r0); // (each pixel its own slope, from three reads)
  const lean = clamp(vec2(hx.mul(db.y).sub(hy.mul(da.y)), hy.mul(da.x).sub(hx.mul(db.x))).div(max(abs(det), 1e-6)).mul(det.sign()).mul(1.1), vec2(-0.6, -0.6), vec2(0.6, 0.6)).mul(max(soft, over)).mul(smoothstep(0.5, 0.8, calm.y));
  const n1 = normalize(mix(nS, calm, over.mul(select(snowy, float(0.8), float(0.35)))));
  const side = normalize(vec3(calm.z, 0, calm.x.negate()).add(vec3(2e-3, 0, 0))), rough = fine.rg.sub(0.5).mul(near).mul(over.oneMinus()).mul(hard).mul(1.5);
  m.normalNode = normalize(cameraViewMatrix.mul(vec4(normalize(n1.sub(vec3(lean.x, 0, lean.y)).sub(side.mul(rough.x)).sub(cross(calm, side).mul(rough.y))), 0)).xyz);
  m.roughnessNode = mix(float(0.92), float(0.6), streak.mul(0.6).mul(over.oneMinus()).mul(hard));
  return m;
}
// The same stones as lumps of earth, and sods torn out with their roots (soil.js): copies too. The copy's tint: the ground's own colour where it lies (a sod's turf); its phase: how dry and pale its earth is (0: humus), mv: its land's number,
// act: how far it has grown over (0 .. 1). A corner's vcol.w: 0 a lump as the scan has it, 0.35 bare earth, 0.6 a root, 1 turf (vcol.x 0: a blade of it)
export function poolEarth(ctx) {
  const m = rigMaterial({ normals: true, side: THREE.DoubleSide }), iA = attribute('iA', 'vec4'), iB = attribute('iB', 'vec4'), iD = attribute('iD', 'vec4'), f = attribute('faceN', 'vec4'), a = iA.w, fall = iD.y.mul(Math.PI / 2), pitch = attribute('iE', 'vec4').x; m.name = 'earth'; m.shadowSide = THREE.BackSide; m.quiet = 1;
  const turned = v => { const y = v.y.mul(cos(fall)).sub(v.z.mul(sin(fall))), z = v.y.mul(sin(fall)).add(v.z.mul(cos(fall))), x = v.x.mul(cos(pitch)).sub(y.mul(sin(pitch))), h = v.x.mul(sin(pitch)).add(y.mul(cos(pitch))); return vec3(x.mul(cos(a)).add(z.mul(sin(a))), h, z.mul(cos(a)).sub(x.mul(sin(a)))); };
  const q4 = vec4(f.xyz, max(float(1).sub(dot(f.xyz, f.xyz)), 0).sqrt()), about = v => v.add(cross(q4.xyz, cross(q4.xyz, v).add(v.mul(q4.w))).mul(2)), kindOf = attribute('vcol', 'vec4').w, lump = kindOf.lessThan(0.2);
  const T = normalize(varying(select(lump, turned(about(vec3(1, 0, 0))), vec3(1, 0, 0)))), U = normalize(varying(select(lump, turned(about(vec3(0, 1, 0))), turned(attribute('normal', 'vec3'))))), own = varying(vec4(iB.y, iB.z, iB.w, positionGeometry.y)), tint = varying(attribute('iC', 'vec4').xyz), soft = varying(kindOf), blade = varying(float(1).sub(attribute('vcol', 'vec4').x)), at = attribute('dist', 'vec4').xy;
  const p = positionWorld, S = pictures(), scan = soft.lessThan(0.2), A = S.A.sample(at).toVar(), land = own.y, snowy = select(land.greaterThan(1.5).and(land.lessThan(2.5)), float(1), float(0));
  const facing = t => { const e2 = t.mul(2).sub(1).mul(1.004), ff = min(dot(e2, e2), 1), k2 = ff.oneMinus().sqrt().mul(2); return normalize(T.mul(e2.x.mul(k2)).add(U.mul(ff.mul(-2).add(1))).add(cross(T, U).mul(e2.y.mul(k2)))); }, nS = select(scan, facing(A.rg), U).toVar(), up = nS.y;
  const flat = select(abs(nS.y).greaterThan(0.55), p.xz, select(abs(nS.x).greaterThan(abs(nS.z)), vec2(p.z, p.y), vec2(p.x, p.y))), grit = GB().sample(flat.mul(LAID.c)).bias(0.6).toVar(), fine = GB().sample(flat.yx.mul(LAID.c.mul(2.3)).add(vec2(0.3, 0.6))).bias(0.6).toVar(), turf = GA().sample(flat.mul(LAID.c.mul(1.6))).toVar(), grain = grit.r.sub(0.5).mul(0.6).add(fine.r.sub(0.5).mul(0.5)).toVar(), cav = select(scan, A.b.sub(0.5), float(0)).toVar();
  const of = i => { const v = LANDS.map(k => { const c = toLin(SOIL[k][i]); return vec3(c[0], c[1], c[2]); }); return select(land.lessThan(0.5), v[0], select(land.lessThan(1.5), v[1], select(land.lessThan(2.5), v[2], v[3]))); };
  const dry = clamp(own.x.mul(0.85).add(grain.mul(1.1)).add(cav.mul(0.5)).add(up.mul(0.14)).add(0.03), 0, 1), earth = mix(mix(of(2), of(0), smoothstep(0, 0.3, own.x)), of(1), dry).mul(clamp(cav.mul(1.2).add(1), 0.5, 1.3)).mul(mix(float(0.6), float(1), smoothstep(-0.5, 0.35, own.w))).toVar(); // (dry on top, moist underneath)
  const green = mix(tint, vec3(dot(tint, vec3(0.3, 0.6, 0.1))), snowy.mul(-0.4).add(0.4)).mul(mix(vec3(0.12, 0.13, 0.11), vec3(0.72, 0.69, 0.55), turf.r).mul(snowy.mul(0.5).add(1))), root = mix(vec3(0.026, 0.02, 0.014), vec3(0.16, 0.125, 0.085), step(0.62, fract(own.x.mul(7.3)))), isTurf = smoothstep(0.78, 0.92, soft), isRoot = step(0.48, soft).mul(step(soft, 0.75));
  const straw = vec3(0.25, 0.165, 0.065).mul(turf.r.mul(0.8).add(0.45)), top = mix(green, mix(straw.mul(0.55), green, smoothstep(0.4, 0.58, grit.r.mul(0.5).add(turf.r.mul(0.5)))), snowy), leaf = mix(green.mul(own.w.mul(0.9).add(0.72)), straw, snowy); // (in the snow: dead grass, a rag of snow still on it)
  let c = mix(mix(earth, root, isRoot), mix(top, leaf, blade), isTurf);
  c = mix(c, mix(green, vec3(0.56, 0.585, 0.63), snowy), smoothstep(0.75, 0.3, up.mul(0.45).add(0.4).add(grain.mul(0.35)).sub(own.z.mul(0.75))).oneMinus().mul(smoothstep(0.05, 0.2, own.z)).mul(isRoot.oneMinus())); // (moss and grass, or new snow, creep over it from above)
  m.colorNode = fogged(c, seenAt(p));
  const side = normalize(vec3(nS.z, 0, nS.x.negate()).add(vec3(2e-3, 0, 0))), g2 = vec2(grit.r.sub(grit.a), fine.r.sub(fine.a)).mul(isTurf.mul(0.6).oneMinus()); m.normalNode = normalize(cameraViewMatrix.mul(vec4(normalize(nS.add(side.mul(g2.x.mul(0.5))).add(cross(nS, side).mul(g2.y.mul(0.45)))), 0)).xyz);
  m.roughnessNode = float(0.94); m.drinks = float(0.7); return m;
}
// ---------------------------------------------------------------- the stones
const quat = M => { let Q; const t = M[0] + M[4] + M[8]; if (t > 0) { const s = Math.sqrt(t + 1) * 2; Q = [(M[7] - M[5]) / s, (M[2] - M[6]) / s, (M[3] - M[1]) / s, s / 4]; } else if (M[0] > M[4] && M[0] > M[8]) { const s = Math.sqrt(1 + M[0] - M[4] - M[8]) * 2; Q = [s / 4, (M[1] + M[3]) / s, (M[2] + M[6]) / s, (M[7] - M[5]) / s]; } else if (M[4] > M[8]) { const s = Math.sqrt(1 + M[4] - M[0] - M[8]) * 2; Q = [(M[1] + M[3]) / s, s / 4, (M[5] + M[7]) / s, (M[2] - M[6]) / s]; } else { const s = Math.sqrt(1 + M[8] - M[0] - M[4]) * 2; Q = [(M[2] + M[6]) / s, (M[5] + M[7]) / s, s / 4, (M[3] - M[1]) / s]; } if (Q[3] < 0) Q = Q.map(k => -k); return Q; };
// a scanned stone put down: k: which one (in the file's order), lod: 0 the finest of its four nets; o.turn, size, at, rnd, sky, deep, hug as below
function net(H, li, k, lod, o) {
  const S = SCANS.next[k], I = S.i[lod], M = o.turn, [sx, sy, sz] = o.size, [ax, ay, az] = o.at, w = landW(li, o.rnd), e = FAR / H.u, Q = quat(M), id = new Map(), c = [1, 1, 1], big = Math.max(sx, sy, sz), low = o.deep == null ? -1e9 : o.deep, Y = [];
  const at = v => { let i = id.get(v); if (i !== undefined) return i; const px = S.p[v * 3] * sx, py = S.p[v * 3 + 1] * sy, pz = S.p[v * 3 + 2] * sz, x = M[0] * px + M[1] * py + M[2] * pz + ax, y = M[3] * px + M[4] * py + M[5] * pz + ay, z = M[6] * px + M[7] * py + M[8] * pz + az, l = Math.hypot(px, py, pz) || 1, nx = (M[0] * px + M[1] * py + M[2] * pz) / l, ny = (M[3] * px + M[4] * py + M[5] * pz) / l, nz = (M[6] * px + M[7] * py + M[8] * pz) / l;
    i = H.vert(x, y, z, nx, ny, nz, Q[0], Q[1], Q[2], w, S.t[v * 2] * e, S.t[v * 2 + 1] * e, big / 1.2 * e, 0, c, 0, Math.max(0, y), o.hug ? 99 : 0, 0); H.aux[i * 4 + 2] = lim(o.sky ? o.sky(x, y, z) : 1, 0, 1) * 255; Y[i] = y; id.set(v, i); return i; };
  for (let j = 0; j < I.length; j += 3) { const p = v => M[3] * S.p[v * 3] * sx + M[4] * S.p[v * 3 + 1] * sy + M[5] * S.p[v * 3 + 2] * sz + ay; if (Math.max(p(I[j]), p(I[j + 1]), p(I[j + 2])) < low) continue; H.tri(at(I[j]), at(I[j + 1]), at(I[j + 2])); }
}
// which of them stand where: a land's three boulders, and those with a good coarse net for lumps, pieces and small stones
const MAIN = [[0, 2, 1], [3, 2, 4], [5, 0, 6], [2, 7, 6]], COARSE = [0, 1, 3, 4, 6, 7];
// a stone of that form pulled over a net of n x n squares: o.turn (a 3 x 3 matrix, rows), o.size (x, y, z), o.at, o.sky(x, y, z) how much of the sky it sees, o.deep: what
// lies lower than that is left out, o.hug: it lies on the ground wherever that is
function pull(H, li, v, n, o) {
  const F = formOf(li, v), M = o.turn, [sx, sy, sz] = o.size, [ax, ay, az] = o.at, w = landW(li, o.rnd), big = Math.max(sx, sy, sz), q = [0, 0, 0, 0, 0, 0], id = [], Y = [], c = [1, 1, 1], u = H.u, e = FAR / u;
  const Q = M ? quat(M) : [0, 0, 0, 1];
  const t = (x, y, z) => M ? [M[0] * x + M[1] * y + M[2] * z, M[3] * x + M[4] * y + M[5] * z, M[6] * x + M[7] * y + M[8] * z] : [x, y, z];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    skinAt(F, i / n, j / n, q); const P = t(q[0] * sx, q[1] * sy, q[2] * sz), D = t(q[3], q[4], q[5]), x = P[0] + ax, y = P[1] + ay, z = P[2] + az, k = 0.4 / N;
    id.push(H.vert(x, y, z, D[0], D[1], D[2], Q[0], Q[1], Q[2], w, (v + lim(i / n, k, 1 - k)) / 4 * e, (li + lim(j / n, k, 1 - k)) / 4 * e, big / 1.2 * e, 0, c, 0, Math.max(0, y), o.hug ? 99 : 0, 0)); Y.push(y);
    H.aux[(H.n - 1) * 4 + 2] = lim(o.sky ? o.sky(x, y, z, D) : 1, 0, 1) * 255;
  }
  const pos = H.pos, far = (a, b) => { a *= 3; b *= 3; return Math.hypot(pos[a] - pos[b], pos[a + 1] - pos[b + 1], pos[a + 2] - pos[b + 2]); }, low = o.deep == null ? -1e9 : o.deep;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + 1, d = a + n + 1, g = d + 1; if (Math.max(Y[a], Y[b], Y[d], Y[g]) < low) continue; const [A, B, C, D] = [id[a], id[b], id[d], id[g]]; if (far(A, D) < far(B, C)) { H.tri(A, D, B); H.tri(A, C, D); } else { H.tri(A, C, B); H.tri(B, C, D); } }
}
const YAW = turnBy(0, 0, 0);
// A boulder of a land, about 1 in radius, half sunk into the ground at y 0. v: its shape (0 a block split in two, 1 a long low one whose beds lie aslant, 2 a tall one).
// kind: '' with the stones, the grit and the grass round it, 'lump' the many at a cliff's foot, 'piece' one block broken off
export function boulderGeometry(land, v = 0, kind = '', ahead = false) { // (ahead: of the scans already, though they are not yet shown)
  const li = Math.max(0, LANDS.indexOf(land)), L = STONE[LANDS[li]], full = !kind, piece = kind === 'piece', R = rng(7001 + li * 131 + v * 17 + (piece ? 61 : 0)), H = new Heap(1200, MODEL), rr = (a, b) => a + (b - a) * R(), form = full ? v % 3 : 3;
  const real = !!(SCANS.stones || ahead && SCANS.next), way = lie => turnBy(R() * 6.283, lie, R() * 6.283); // (real: the scans are in)
  if (kind === 'clod' || kind === 'chip') { // one small one, whole all round, of few triangles: a lump of earth (poolEarth) or a stone (poolStone) that a shell has thrown out: soil.js
    const k = COARSE[(v * 2 + (kind === 'chip' ? 1 : 0)) % 6], z = 1.02 + (v % 2) * 0.08, q = [z * 1.12, z * 0.82, z];
    if (real) net(H, li, k, 2, { turn: way(rr(0.2, 0.9)), size: q, at: [0, 0, 0], rnd: R(), sky: (x, y) => 0.62 + 0.38 * lim(y + 0.5, 0, 1) }); else pull(H, li, 3, 5, { turn: turnBy(R() * 6.283, rr(0.2, 0.9), R() * 6.283), size: q, at: [0, 0, 0], rnd: R(), sky: (x, y) => 0.62 + 0.38 * lim(y + 0.5, 0, 1) });
    return H.geometry(true);
  }
  if (!full && real) { // one stone, a little turned over, and grit beside it
    const k = COARSE[(v * 2 + li + (piece ? 3 : 0)) % 6], z = [1, 0.92, 0.96][v % 3] * [0.98, 1, 0, 0.94, 1, 0, 0.84, 1][k];
    net(H, li, k, 1, { turn: way(piece ? rr(0.1, 0.5) : rr(0.02, 0.24)), size: [z, z, z], at: [0, 0, 0], rnd: R(), deep: -0.25, sky: (x, y) => 0.5 + 0.5 * lim(y / 0.5, 0, 1) });
    if (!piece) for (let i = 0; i < (v === 1 ? 2 : 1); i++) { const a = R() * 6.283, q = rr(0.16, 0.32), d = 1.0 + rr(0, 0.25); net(H, li, COARSE[(v + i * 2 + 1) % 4], 3, { turn: way(rr(0, 0.6)), size: [q * 1.1, q * 0.9, q], at: [Math.cos(a) * d, 0, Math.sin(a) * d], rnd: R(), deep: -0.12, sky: () => 0.85 }); }
    return H.geometry(true);
  }
  if (!full) {
    const s = [[1.05, 1, 1], [1.15, 0.78, 0.95], [0.9, 1.15, 0.92]][v % 3], T = turnBy(R() * 6.283, piece ? rr(0.1, 0.5) : rr(0.03, 0.22), R() * 6.283);
    pull(H, li, form, piece ? 8 : 9, { turn: T, size: s, at: [0, piece ? 0.36 : 0.3, 0], rnd: R(), deep: -0.3, sky: (x, y) => 0.45 + 0.55 * lim(y / 0.5, 0, 1) });
    if (!piece) for (let i = 0; i < 3; i++) { const a = R() * 6.283, k = rr(0.14, 0.3), d = 1.02 + rr(-0.05, 0.2); pull(H, li, 3, 3, { turn: turnBy(R() * 6.283, rr(0, 0.6), R() * 6.283), size: [k * 1.15, k * 0.85, k], at: [Math.cos(a) * d, k * 0.3, Math.sin(a) * d], rnd: R(), sky: () => 0.8 }); }
    return H.geometry(true);
  }
  const RIM = 48, rim = new Float32Array(RIM), out = new Float32Array(RIM), wide = (x, z) => { const b = ((Math.round(Math.atan2(z, x) / 6.283185 * RIM) % RIM) + RIM) % RIM, r = Math.hypot(x, z); if (r > rim[b]) rim[b] = r; }, F = real ? null : formOf(li, form), y0 = real ? 0 : F.yc, main = MAIN[li][v % 3]; // (rim: how far it reaches at the ground, all round)
  if (real) { const { p, i: [I] } = SCANS.next[main]; for (let j = 0; j < I.length; j += 3) for (const h of [0, 0.12]) { const cut = []; for (let k = 0; k < 3; k++) { const a = I[j + k] * 3, b = I[j + (k + 1) % 3] * 3; if (p[a + 1] < h !== p[b + 1] < h) { const t = (h - p[a + 1]) / (p[b + 1] - p[a + 1]); cut.push(p[a] + (p[b] - p[a]) * t, p[a + 2] + (p[b + 2] - p[a + 2]) * t); } } if (cut.length === 4) for (let t = 0; t <= 6; t++) wide(cut[0] + (cut[2] - cut[0]) * t / 6, cut[1] + (cut[3] - cut[1]) * t / 6); } }
  else for (let k = 0; k < N * N; k++) { const y = F.P[k * 3 + 1] + y0; if (y >= -0.04 && y <= 0.2) wide(F.P[k * 3], F.P[k * 3 + 2]); }
  for (let i = 0; i < RIM; i++) if (!rim[i]) rim[i] = rim[(i + RIM - 1) % RIM] || 0.9;
  const rimAt = (T, a) => { const q = ((a / 6.283185 * RIM) % RIM + RIM) % RIM, i = q | 0; return T[i] + (T[(i + 1) % RIM] - T[i]) * (q - i); }; out.set(rim);
  if (real) net(H, li, main, 0, { turn: YAW, size: [1, 1, 1], at: [0, 0, 0], rnd: R(), sky: (x, y) => 0.55 + 0.45 * lim(y / 0.45, 0, 1) });
  else pull(H, li, form, 21, { turn: YAW, size: [1, 1, 1], at: [0, y0, 0], rnd: R(), deep: -0.42, sky: (x, y) => 0.5 + 0.5 * lim(y / 0.5, 0, 1) });
  // what has come off it: a few larger stones close by, most of them on one side, small ones and grit farther out
  const lean = R() * 6.283, snow = [toLin('#dbe3ea'), toLin('#b9cad9')];
  if (real) for (let i = 0; i < 12; i++) {
    const size = i < 2 ? 1 : i < 7 ? 2 : 3, a = lean + (R() + R() - 1) * (size < 3 ? 2.1 : 3.1), q = size === 1 ? rr(0.26, 0.42) : size === 2 ? rr(0.11, 0.21) : rr(0.045, 0.09), d = rimAt(rim, a) + q * rr(0.35, 0.8) + (size < 3 ? 0 : Math.pow(R(), 1.6) * 0.55), x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (i === 1 && main === 2) continue; // (the heap has enough of its own)
    net(H, li, COARSE[(R() * 6) | 0], size, { turn: way(rr(0, size === 1 ? 0.35 : 0.8)), size: [q * rr(0.95, 1.2), q * rr(0.8, 1.05), q], at: [x, -q * 0.05, z], rnd: R(), deep: -0.07, hug: true, sky: (px, py, pz) => lim(0.55 + py / q * 0.35 + (Math.hypot(px, pz) - rimAt(rim, a)) * 0.4, 0.35, 1) });
    if (size < 3) for (let k = -2; k <= 2; k++) { const b = ((Math.round(a / 6.283185 * RIM) + k) % RIM + RIM) % RIM; out[b] = Math.max(out[b], d + q * (0.7 - Math.abs(k) * 0.2)); }
  } else for (let i = 0; i < 20; i++) {
    const near = i < 7, a = lean + (R() + R() - 1) * (near ? 2.2 : 3.1), s = near ? rr(0.13, 0.2) + (i < 3 ? rr(0.06, 0.2) : 0) : rr(0.035, 0.085), d = rimAt(rim, a) + s * rr(0.45, 0.95) + (near ? 0 : Math.pow(R(), 1.6) * 0.62), x = Math.cos(a) * d, z = Math.sin(a) * d;
    pull(H, li, 3, near ? 6 : 3, { turn: turnBy(R() * 6.283, rr(0, near ? 0.5 : 0.9), R() * 6.283), size: [s * rr(1, 1.3), s * rr(0.7, 1), s], at: [x, s * rr(0.12, 0.34), z], rnd: R(), deep: -0.08, hug: true, sky: (px, py, pz) => lim(0.5 + py / s * 0.35 + (Math.hypot(px, pz) - rimAt(rim, a)) * 0.4, 0.3, 1) });
    if (near) for (let k = -2; k <= 2; k++) { const b = ((Math.round(a / 6.283185 * RIM) + k) % RIM + RIM) % RIM; out[b] = Math.max(out[b], d + s * (0.75 - Math.abs(k) * 0.18)); }
  }
  // earth (a drift of snow) heaped against it, running out into the ground, and grass over the join, here and there a thick clump
  {
    const n = real ? 28 : 32, deep = land === 'dwarf', c0 = deep ? snow[0] : mixA(L.sand, L.soil, 0.7), c1 = deep ? snow[0] : mixA(L.soil, L.cover, 0.3), r0 = [], far = [], from = H.n, soft = { land: li, rnd: R(), ground: () => 0 };
    for (let i = 0; i < n; i++) { r0.push(rimAt(rim, i / n * 6.283185)); far.push(rimAt(out, i / n * 6.283185)); }
    const r1 = far.map((q, i) => { let s = 0; for (let k = -2; k <= 2; k++) s += far[(i + k + n) % n] / 5; const r = Math.max(q, s) * 0.7 + s * 0.3; return real ? r0[i] + 0.03 + Math.max(0, r - r0[i]) * (deep ? 0.12 : 0.34) : r; }), ri = a => r1[((Math.round(a / 6.283185 * n) % n) + n) % n];
    H.sheet(n, 6, (i, j) => { const a = i / n * 6.283185, k = 0.5 + 0.5 * Math.sin(a * 2 + v * 2 + 1) * Math.cos(a - 0.7), o = Math.sin(a * 5 + v) * 0.5 + Math.sin(a * 9 + 1) * 0.5, g = real ? 0.8 : deep ? 1.5 : 1.1, q = [r0[i] - 0.2, (r0[i] + r1[i]) / 2 + 0.02, r1[i] + (0.05 + o * 0.03) * g, r1[i] + (0.14 + o * 0.05) * g, r1[i] + (0.24 + o * 0.06) * g, r1[i] + (0.31 + o * 0.06) * g][j]; return [Math.cos(a) * q, (real && deep ? [0.2 + 0.12 * k, 0.12 + 0.08 * k, 0.07 + 0.03 * k, 0.035 + o * 0.015, 0.012 + o * 0.02, -0.12] : deep ? [0.26 + 0.24 * k, 0.18 + 0.14 * k, 0.11 + 0.05 * k, 0.065, 0.045, -0.12] : real ? [0.13 + 0.07 * k, 0.09 + 0.05 * k, 0.055 + o * 0.02, 0.04, 0.03, -0.12] : [0.2 + 0.08 * k, 0.12 + 0.07 * k, 0.08 + o * 0.02, 0.05, 0.035, -0.12])[j], Math.sin(a) * q, j < 2 ? c0 : c1, [0, 0.1, 0.45, 0.85, 1, 1][j]]; }, true, soft);
    for (let i = from + n * 3; i < H.n; i++) { H.nor[i * 3] = H.nor[i * 3 + 2] = H.fn[i * 4] = H.fn[i * 4 + 2] = 0; H.nor[i * 3 + 1] = 1; H.fn[i * 4 + 1] = 127; } // (its last rows lie in the ground's own light)
    for (let j = 0; j < 6; j++) for (let i = 0; i < n; i++) H.aux[(from + j * n + i) * 4 + 2] = [0.3, 0.55, 0.85, 1, 1, 1][j] * 255;
    const [f, t, w, l] = TUFT[LANDS[li]], C = toLin(f), T = toLin(t), W = landW(li, 0.5), T2 = mixA(C, T, 0.55), at = Array.from({ length: 4 }, () => R() * 6.283), m = { human: 40, elf: 36, dwarf: 7, orc: 14 }[LANDS[li]];
    for (let i = 0; i < m; i++) { const a = i % 3 ? i / m * 6.283 + rr(-0.12, 0.12) : at[i & 3] + rr(-0.45, 0.45), d = ri(a) + rr(-0.06, 0.24); H.tuft(R, Math.cos(a) * d, 0.04, Math.sin(a) * d, rr(0.12, 0.32), i % 3 ? 4 : 6, C, i & 1 ? T : T2, W, w * 0.75, l); }
  }
  return H.geometry(true);
}
