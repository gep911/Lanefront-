// Lanefront "next" renderer: the solid shapes of blows, shots and spells (GEP 2026-12-26: "distinct 3D silhouettes, anticipation,
// impact, aftermath"). The cartoon cards (toon.js) are the body of an effect, fire and smoke; these are its bones, real
// geometry that holds its shape from every side:
//   band    a blade's trail, along the way it really went       spike   needles bursting off struck steel
//   ring    a shock running out, round any axis                 crown   earth thrown up in jets of clods, falling back
//   shard   splinters of metal, wood, stone or glass            ray     light without an edge: a beam, the glow of a lightning, a
//   bolt    lightning with branches                                     tracer, a tongue of muzzle fire, a spot of heat
//   cage    the ribs of a dome of force (EMP)
//   root    roots that break out of the ground and curl in      plus    healing, small crosses rising
//   charge  slivers drawn into a growing heat (the wind-up)
//   flower  a blossom of real petals, veined, lit by the sun and by the light in its heart; it opens, withers and is gone (the elves' Ages 1 and 2)
//   gem     spears of dark crystal thrust up out of the earth, light in their feet and along their edges; they break off and fall (their later Ages)
//   turf    slabs of torn ground, grass still on them, heaved up and outward round a spot    sprout  ferns and blades of grass that shoot up out of it, and wither
//   scar    what is left on the ground there: cracks with light in them that goes out, and a ring of moss. Laid over whatever ground is there
//   lume    the light that a spell, a beam or a lightning throws on all that is near it
//   silk    ribbons that wind up out of the ground     flare   the fire at a gun's mouth: a star of tongues round a dark heart
// One draw call a shape, however many are alive. A shape is written to the card once, when it is born; the vertex shader moves
// it from its birth time and a clock, so a hundred of them cost the processor nothing a frame (the band alone follows its blade
// from picture to picture). They are opaque (nothing to sort) and eaten away in lumps at the end like the cards, not faded (the
// band and the ray apart: those are light, soft at every edge). The hottest parts are brighter than white: those are what blooms.
import * as THREE from 'three/webgpu';
import { Fn, abs, atan, attribute, clamp, cos, cross, dFdx, dFdy, dot, exp, float, floor, fract, frontFacing, length, max, min, mix, normalFlat, normalize, positionGeometry, positionViewDirection, pow, screenUV, select, sin, smoothstep, sqrt, step, texture, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { AIR, mistPlain, streaks } from './air.js';
import { LARGE } from './toon.js';
import { V, behind, inBattle, pic, spotAt } from './frame.js';
import { LitMaterial, skyLight } from './light.js';
import { SUN } from './sky.js';

const CLOCK = uniform(0), LIFT = uniform(0), TAU = Math.PI * 2, OUT = 20; // (LIFT: px that light is drawn nearer to the eye than it is, from where a battle is watched, or the men round it would hide it)
// a thing of light. A solid thing says in alpha what share of its light is the sun's, and the shadows are laid over that share when
// the picture is put together (light.js, finish.js): this has none, so it burns as bright in the shade of a tree and at night
class Glow extends THREE.MeshBasicNodeMaterial { static get type() { return 'FxGlow'; } setupOutput(builder, out) { return inBattle(builder) ? vec4(out.rgb, 0) : super.setupOutput(builder, out); } }

// ---------------------------------------------------------------- what every shape has
// A: place, birth · B: the way it points (one long), life · C: size and three numbers of its own · D: its colour at birth, how
// bright (over 1 blooms) · E: the colour it cools to, one more number (a seed, the ground's height ...)
const A = attribute('sA', 'vec4'), B = attribute('sB', 'vec4'), C = attribute('sC', 'vec4'), D = attribute('sD', 'vec4'), E = attribute('sE', 'vec4'), Pt = attribute('part', 'vec4');
const q3 = positionGeometry, age = CLOCK.sub(A.w), t = clamp(age.div(B.w), 0, 1), seed = E.w;
const hash = n => fract(sin(n.mul(127.1).add(seed.mul(311.7))).mul(43758.5453));
const hashAt = (n, s) => fract(sin(n.mul(127.1).add(s.mul(311.7))).mul(43758.5453));
const inv = float(1).sub(t), out3 = float(1).sub(inv.mul(inv).mul(inv));
// two ways across a direction (right-handed: across x over = d)
const across = d => normalize(cross(select(abs(d.y).greaterThan(0.94), vec3(1, 0, 0), vec3(0, 1, 0)), d));
const Sx = across(B.xyz), Sy = cross(B.xyz, Sx);
// the i-th of many ways within a cone round B (c: the cosine of its half angle), spread like a sunflower's seeds
const fan = (i, c) => { const h = hash(i.add(3.1)), a = i.mul(2.39996).add(seed.mul(TAU)), ct = mix(float(1), c, h), st = sqrt(max(float(1).sub(ct.mul(ct)), 0)); return Sx.mul(cos(a).mul(st)).add(Sy.mul(sin(a).mul(st))).add(B.xyz.mul(ct)); };

// how many world px one pixel of the picture is at the place p. From far up a ray, a rib or a lightning is thinner than that, and a line
// thinner than a pixel is drawn as a row of dots that crawls: so the ones that carry a shape get no thinner (line)
const pixel = p => max(dot(p.sub(V.eye), V.fwd), 1).div(max(V.lens.w, 0.001).mul(2)), line = (r, p, least = 0.65) => max(r, pixel(p).mul(least)), step1 = r => select(r.lessThan(0.999), float(1), float(0)); // (step1: a spark that has burnt out is gone)

// ---------------------------------------------------------------- building the meshes
// position: a point of the cross-section and how far along (z); part: which piece, and what the shape's own shader wants
class Mesh3 {
  constructor() { this.p = []; this.a = []; }
  v(p, a) { this.p.push(...p); this.a.push(...a); }
  tri(a, b, c) { for (const q of [a, b, c]) this.v(q[0], q[1]); }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }
  // a tube of n rings and m sides, closed at a point where its radius is 0: at(ring, side) -> [position, part]; back: inside out
  tube(n, m, at) { for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) this.quad(at(i, j), at(i, (j + 1) % m), at(i + 1, (j + 1) % m), at(i + 1, j)); }
  attrs() { return { position: new THREE.Float32BufferAttribute(this.p, 3), part: new THREE.Float32BufferAttribute(this.a, 4) }; }
}
const mesh = f => { const m = new Mesh3(); f(m); return m.attrs(); };
const cs = (j, m, r = 1) => [Math.cos(j / m * TAU) * r, Math.sin(j / m * TAU) * r];

// ---------------------------------------------------------------- one kind of shape
class Shape {
  // at: the vertex's place in the world; tint: its colour (o.shell: a vertex flag for the outline, drawn inside out, which makes a
  // coloured rim round a white-hot core); o.cut: what is left of it at the end (0 gone .. 1); o.lit: it is earth, wood or metal, lit
  // and shaded like all solid things, and tint gives [its colour, the glow it comes off with] (o.fine: for every pixel, not from corner to corner; o.rough: how dull it is); o.soft: light with no edge to it, that
  // covers a little of what is behind it and adds its own on top (tint: rgb times how solid it is, how solid it is); o.over: it is painted on whatever stands behind it
  // (at: a box round it), o.light: so much more light falls there (tint: how many times what is there already); o.leaf, o.thru: the sun comes through it, in which colour
  constructor(scene, name, cap, geo, at, tint, o = {}) {
    this.cap = cap; this.i = 0; this.n = 0; this.until = -1; this.a = new Float32Array(cap * OUT);
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', geo.position); g.setAttribute('part', geo.part);
    this.buf = new THREE.InstancedInterleavedBuffer(this.a, OUT); this.buf.setUsage(THREE.DynamicDrawUsage);
    ['sA', 'sB', 'sC', 'sD', 'sE'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const over = o.over || o.light, m = o.lit ? new LitMaterial({ side: THREE.DoubleSide, roughness: o.rough || 0.95, metalness: 0 }) : o.soft || over ? new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: over ? THREE.BackSide : THREE.DoubleSide, blending: THREE.CustomBlending }) : new Glow({ side: THREE.DoubleSide }), alive = age.greaterThanEqual(0).and(age.lessThan(B.w));
    if (o.soft || over) { m.forceSinglePass = true; m.fog = false; m.blendSrc = o.light ? THREE.DstColorFactor : THREE.OneFactor; m.blendDst = o.light ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor; m.blendEquation = THREE.AddEquation; }
    if (over) { m.depthTest = false; m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor; } // (its far sides are drawn, whatever stands before them: each pixel behind them finds its own place in the world)
    if (o.leaf) { m.leaf = float(o.leaf); m.thru = vec3(...(o.thru || [1.2, 1.25, 0.45])); }
    else { m.flatShading = true; m.setupNormal = () => normalFlat; } // (its corners carry no normals: each facet faces its own way)
    m.positionNode = Fn(() => select(alive, at(), vec3(0, -9999, 0)))();
    if (o.lit) { const [c, hot] = tint(); m.colorNode = vec4(o.fine ? c : varying(c), 1); m.emissiveNode = o.fine ? hot : varying(hot); } else m.colorNode = o.soft || over ? tint() : vec4(tint(), 1);
    const shell = o.shell ? varying(o.shell) : null, left = o.cut ? o.cut() : float(1);
    if (shell || o.cut) { m.opacityNode = shell ? select(shell.greaterThan(0.5), select(frontFacing, float(0), left), select(frontFacing, left, float(0))) : left; m.alphaTest = 0.5; }
    this.mesh = new THREE.Mesh(g, m); this.mesh.name = 'fx:' + name; this.mesh.frustumCulled = false; this.mesh.visible = false; if (o.soft || over) this.mesh.renderOrder = over ? (o.light ? 2.6 : 2.8) : 5.6; scene.add(this.mesh); // (after the smoke and the engines' flames, before the glows; what lies on the ground and lights it before them)
  }
  // o: x, y, z; d [x, y, z] (up if left out); life, delay; s, p, q, r (the size and its own numbers); hot, glow, cool (linear rgb);
  // seed (any number, or by chance)
  add(o) {
    if (!(Math.abs(o.x + o.y + o.z) + o.life + o.s < 1e6)) return; // (a spot that is no number)
    const i = this.i, a = this.a, k = i * OUT, d = o.d; this.i = (i + 1) % this.cap; if (this.n < this.cap) this.n = Math.max(this.n, i + 1);
    let dx = 0, dy = 1, dz = 0; if (d) { const L = Math.hypot(d[0], d[1], d[2]); if (L > 1e-5) { dx = d[0] / L; dy = d[1] / L; dz = d[2] / L; } }
    const b = Shape.now + (o.delay || 0), h = o.hot, c = o.cool || h;
    a[k] = o.x; a[k + 1] = o.y; a[k + 2] = o.z; a[k + 3] = b; a[k + 4] = dx; a[k + 5] = dy; a[k + 6] = dz; a[k + 7] = o.life;
    a[k + 8] = o.s; a[k + 9] = o.p || 0; a[k + 10] = o.q || 0; a[k + 11] = o.r || 0; a[k + 12] = h[0]; a[k + 13] = h[1]; a[k + 14] = h[2]; a[k + 15] = o.glow != null ? o.glow : 1;
    a[k + 16] = c[0]; a[k + 17] = c[1]; a[k + 18] = c[2]; a[k + 19] = o.seed != null ? o.seed : Math.random();
    this.until = Math.max(this.until, b + o.life);
    this.buf.addUpdateRange(k, OUT); this.buf.needsUpdate = true; this.mesh.visible = true; this.mesh.geometry.instanceCount = this.n;
  }
  step() { if (this.n && Shape.now > this.until) this.clear(); }
  clear() { this.i = this.n = 0; this.until = -1; this.mesh.geometry.instanceCount = 0; this.mesh.visible = false; }
}
Shape.now = 0;

// ---------------------------------------------------------------- light and matter
// a thing of light: white hot at its core, then its own colour; the outline is that colour from the start
const lightOf = (shell, cool = smoothstep(0.1, 0.75, t)) => () => { const c = varying(mix(D.xyz.mul(D.w), E.xyz, cool)), r = varying(E.xyz.mul(1.05)); return shell ? mix(c, r, varying(shell)) : c; };
// a thing of earth, wood or metal; hot (rgb, how much of it): it comes off glowing and cools
const matter = (c, hot) => [c, hot.xyz.mul(hot.w)];

// ---------------------------------------------------------------- the trail of a blade
// a band through the places a blade was drawn at (impact.js hands them over, picture by picture), so it lies on the blade's own way
// whatever the clip does. Its outer edge is the way of the point, sharp and bright; inward it thins out to nothing, and so does its tail
const LONG = 20, EDGES = { slash: [[0, 0.045, 0.3], [0.95, 0.15, 0]], stab: [[-1, 0, 1], [0.5, 0, 0.5]] }; // places along it; how far in its three edges lie, and how solid they are
class Bands {
  constructor(scene, cap) {
    const n = cap * LONG * 3, g = new THREE.InstancedBufferGeometry(), ix = []; this.cap = cap; this.n = 0; this.far = new Float32Array(LONG);
    this.P = new THREE.BufferAttribute(new Float32Array(n * 3), 3); this.K = new THREE.BufferAttribute(new Float32Array(n * 4), 4); this.P.setUsage(THREE.DynamicDrawUsage); this.K.setUsage(THREE.DynamicDrawUsage);
    for (let b = 0; b < cap; b++) for (let i = 0; i < LONG - 1; i++) for (let j = 0; j < 2; j++) { const v = (b * LONG + i) * 3 + j; ix.push(v, v + 1, v + 3, v + 1, v + 4, v + 3); }
    g.setAttribute('position', this.P); g.setAttribute('tint', this.K); g.setIndex(ix); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); // (one copy of it: so that it is made ready in advance like the others, stage.js quietStarts)
    const c = attribute('tint', 'vec4'), m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false }); m.fog = false; m.colorNode = vec4(c.xyz, 1); m.opacityNode = c.w;
    this.mesh = new THREE.Mesh(g, m); this.mesh.name = 'fx:band'; this.mesh.frustumCulled = false; this.mesh.visible = false; scene.add(this.mesh);
  }
  begin() { this.n = 0; }
  // way: LONG places [x, y, z of the point, x, y, z of how far in it reaches, how solid 0..1], the oldest first; hot, glow, cool as ever; eye:
  // the camera (a stab's trail has no breadth of its own: a wake, two thin lines from the point back along the shaft, `thin` px off it at their end, turned to whoever looks)
  add(way, hot, glow, cool, thin, eye, stab) {
    // (from where a battle is watched it is broader, and lies nearer to the eye than the men round him, or they would hide it: LARGE)
    if (this.n >= this.cap) return; const lift = 16 * LARGE.k, broad = stab ? 0.8 : 1 + 0.25 * LARGE.k, [WIDE, CLEAR] = stab ? EDGES.stab : EDGES.slash, P = this.P.array, K = this.K.array, far = this.far; let v = this.n++ * LONG * 3;
    for (let i = 1; i < LONG; i++) far[i] = far[i - 1] + Math.hypot(way[i][0] - way[i - 1][0], way[i][1] - way[i - 1][1], way[i][2] - way[i - 1][2]); // (by the way it went, not by the time it took: a blade may have stood still)
    for (let i = 0; i < LONG; i++) {
      const p = way[i], a = way[Math.max(0, i - 1)], b = way[Math.min(LONG - 1, i + 1)], u = far[i] / (far[LONG - 1] || 1); let wx = b[0] - a[0], wy = b[1] - a[1], wz = b[2] - a[2]; const L = Math.hypot(wx, wy, wz) || 1; wx /= L; wy /= L; wz /= L;
      let ix = p[3] - p[0], iy = p[4] - p[1], iz = p[5] - p[2]; const f = ix * wx + iy * wy + iz * wz; ix -= f * wx; iy -= f * wy; iz -= f * wz; if (stab) ix = iy = iz = 0; // (inward: across the way it goes)
      let ex = eye.x - p[0], ey = eye.y - p[1], ez = eye.z - p[2], sx = wy * ez - wz * ey, sy = wz * ex - wx * ez, sz = wx * ey - wy * ex; const S = Math.hypot(sx, sy, sz) || 1, q = (sx * ix + sy * iy + sz * iz < 0 ? -1 : 1) * Math.max(0, thin - Math.hypot(ix, iy, iz)) / S; ix = (ix + sx * q) * broad; iy = (iy + sy * q) * broad; iz = (iz + sz * q) * broad; const near = lift / (Math.hypot(ex, ey, ez) || 1); ex *= near; ey *= near; ez *= near;
      const w = stab ? Math.pow(1 - u, 0.75) : Math.pow(Math.sin(Math.min(1, u * 1.02) * Math.PI), 0.8), k = stab ? Math.min(1, u * 1.25) : Math.min(1, u * 1.35) * (1 - Math.max(0, u - 0.9) * 6), h = stab ? k * k : k * k * k; // (a wake opens backwards, a crescent comes to a point at both ends)
      for (let j = 0; j < 3; j++, v++) {
        P[v * 3] = p[0] + ix * w * WIDE[j] + ex; P[v * 3 + 1] = p[1] + iy * w * WIDE[j] + ey; P[v * 3 + 2] = p[2] + iz * w * WIDE[j] + ez; const e = h * (stab || !j ? 1 : 0.35);
        for (let c = 0; c < 3; c++) K[v * 4 + c] = cool[c] + (hot[c] * glow - cool[c]) * e; K[v * 4 + 3] = p[6] * CLEAR[j] * k;
      }
    }
  }
  end() {
    const g = this.mesh.geometry, n = this.n * LONG * 3; this.mesh.visible = this.n > 0; g.instanceCount = this.n ? 1 : 0; if (!this.n) return; g.setDrawRange(0, this.n * (LONG - 1) * 12);
    for (const [a, k] of [[this.P, 3], [this.K, 4]]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * k); a.needsUpdate = true; }
  }
}

export function createShapes(scene) {
  const S = {};
  const nz = (x, y) => texture(streaks(), vec2(x, y)).level(0);
  const N = (name, cap, geo, at, tint, o) => { S[name] = new Shape(scene, name, cap, mesh(geo), at, tint, o); };

  // sparks off a hard blow: thirteen of them, thrown out of the spot within a cone, each at a speed of its own (most of them slow, a few
  // fast), braked by the air, falling, and hopping once where they hit the ground; each is a thin streak along its own way, as long as it is
  // fast, hot at its head and the colour of its fire behind, and burns out at its own time. s: how far the fast ones get, p: the cone's
  // cosine, q: how fat (a share of s; the far-flying ones grow longer, hardly fatter, or a big blast throws white wedges), r: the ground's
  // height (left out: they fall through)
  const DRAG = 4.6, FALL = 84;
  N('spike', 320, m => { const R = [0, 0.6, 1, 0]; for (let i = 0; i < 13; i++) m.tube(3, 3, (u, j) => { const [x, y] = cs(j, 3, R[u]); return [[x, y, [0, 0.55, 0.9, 1][u]], [i, 0, 0, 0]]; }); },
    () => {
      const i = Pt.x, w = fan(i, C.y).toVar(), h = hash(i.mul(1.7).add(9)), h2 = hash(i.mul(3.3).add(2)), h3 = hash(i.mul(5.1).add(4)), burn = B.w.mul(mix(float(0.42), float(1), h2)).toVar(), run = clamp(age.div(burn), 0, 1).toVar();
      const v = w.mul(C.x.add(2.2).mul(pow(h, 2).mul(9).add(1.9))).toVar(), h0 = select(C.w.equal(0), float(1e4), max(A.y.sub(C.w), 0.2)).toVar();
      const at = s => { const p = v.mul(float(1).sub(exp(s.mul(-DRAG))).div(DRAG)), y = h0.add(p.y).sub(s.mul(s).mul(FALL / 2)); return vec3(p.x, select(y.lessThan(0), y.mul(-0.4), y).sub(h0), p.z); };
      const now = min(age, burn), s1 = mix(max(now.sub(mix(float(0.042), float(0.095), h3)), 0), now, q3.z).toVar(), p = at(s1).toVar();
      const go = normalize(at(s1.add(0.004)).sub(p).add(w.mul(0.0001))).toVar(), ax = across(go).toVar(), ay = cross(go, ax), f = max(C.x.mul(C.z).mul(1.15).div(C.x.mul(C.z).mul(1.2).add(1)).mul(mix(float(0.5), float(1.3), h3)), pixel(A.xyz).mul(mix(float(0.8), float(1.5), h3))).min(length(V.eye.sub(A.xyz)).mul(mix(float(0.0007), float(0.0015), h3))).mul(pow(max(float(1).sub(run), 0.0001), 0.4)).mul(step1(run)); // (never thinner than the picture can show: they say who was hit. And close up a thread still, not a wedge)
      return A.xyz.add(p).add(ax.mul(q3.x).add(ay.mul(q3.y)).mul(f));
    }, () => { const run = clamp(age.div(B.w.mul(mix(float(0.42), float(1), hash(Pt.x.mul(3.3).add(2))))), 0, 1); return varying(mix(E.xyz.mul(1.15), D.xyz.mul(D.w), smoothstep(0.35, 0.95, q3.z).mul(float(1).sub(smoothstep(0.2, 0.8, run)))).mul(float(1).sub(run.mul(0.55)))); });

  // a shock: a thin line of light that races outward round B, and a breath of dust it stirs up behind it. It breaks up into pieces as it runs and is
  // never a band ("a paper hoop"). A ribbon turned to the eye. s: how far it runs, p: how thick the line is (a share of s), q: how much dust
  const NOSE = 0.7, hoop = Sx.mul(Pt.x).add(Sy.mul(Pt.y)), hoopR = C.x.mul(out3.mul(0.9).add(0.1)).mul(sin(Pt.x.mul(4).add(Pt.y.mul(3)).add(seed.mul(20))).mul(0.035).add(sin(Pt.x.mul(9).sub(Pt.y.mul(7)).add(seed.mul(50))).mul(0.022)).add(sin(Pt.x.mul(17).add(Pt.y.mul(13)).add(seed.mul(90))).mul(0.012)).add(1)), hoopAt = A.xyz.add(hoop.mul(hoopR)), hoopW = max(C.x.mul(out3.mul(0.12).add(0.03)), pixel(A.xyz).mul(5)); // (NOSE: where on the ribbon the line runs)
  N('ring', 160, m => { const n = 60, P = (k, v) => [[k / n, v, 0], [Math.cos(k / n * TAU), Math.sin(k / n * TAU), 0, 0]]; for (let i = 0; i < n; i++) m.quad(P(i, -1), P(i, 1), P(i + 1, 1), P(i + 1, -1)); },
    () => {
      const P = hoopAt.toVar(), e = normalize(V.eye.sub(P)).toVar(), side = cross(Sy.mul(Pt.x).sub(Sx.mul(Pt.y)), e).mul(select(dot(e, B.xyz).greaterThan(0), float(1), float(-1))).toVar();
      return P.add(side.div(max(length(side), 0.35)).mul(q3.y.sub(NOSE)).mul(hoopW)).add(e.mul(hoopW.mul(1.1).add(1)));
    }, () => {
      const bright = smoothstep(1, 1.3, D.w), sunlit = mix(vec3(AIR.lit), vec3(1), bright), a = varying(vec4(q3.x, q3.y.sub(NOSE).mul(hoopW), hoopW, t)), b = varying(vec4(seed.mul(9.1), dot(hoopAt.sub(V.eye), V.fwd).sub(hoopW.mul(1.1)).sub(1), float(1).sub(mistPlain(A.xyz).mul(0.55)), max(C.x.mul(C.y).mul(0.16), pixel(A.xyz).mul(0.75)))), c = varying(vec4(C.z.min(1.4), bright, 0, 0));
      const lineC = varying(mix(D.xyz.mul(min(D.w, 1.6)), E.xyz, smoothstep(0.05, 0.6, t)).mul(sunlit)), dustC = varying(mix(E.xyz, D.xyz, 0.25).mul(sunlit)), u = a.x, x = a.y, tt = a.w, n = nz(u.mul(2).add(b.x), tt.mul(0.05).add(0.3)), n2 = nz(u.mul(7).add(b.x), x.div(a.z).mul(0.11).add(tt.mul(0.12))), n3 = nz(u.mul(3).add(b.x.mul(1.7)), x.div(a.z).mul(0.2).sub(tt.mul(0.2)));
      const die = smoothstep(-0.18, 1.1, tt), left = smoothstep(die.sub(0.2), die.add(0.12), n.g.mul(0.6).add(n2.r.mul(0.55))), w = b.w.mul(n2.g.mul(0.9).add(0.5)), at = x.add(n3.r.sub(0.5).mul(a.z).mul(0.1)), front = exp(at.div(w).mul(at.div(w)).negate()).mul(left);
      const dust = smoothstep(a.z.mul(-1.6), a.z.mul(-0.1), x).mul(smoothstep(a.z.mul(0.24), 0, x)).mul(smoothstep(0.36, 0.72, n3.g.mul(0.6).add(n2.r.mul(0.5)))).mul(float(1).sub(tt)).mul(left).mul(c.x), near = b.z.mul(clamp(behind().sub(b.y).div(a.z.mul(0.5).add(0.3)), 0, 1));
      return vec4(lineC.mul(front).mul(0.55).add(dustC.mul(dust).mul(mix(float(0.4), float(0.14), c.y))).mul(near), clamp(front.mul(0.3).add(dust.mul(mix(float(0.4), float(0.04), c.y))), 0, 0.8).mul(near));
    }, { soft: true });

  // earth thrown up: fourteen jets of clods. The clods of a jet leave together, each a little slower than the one before it: at first
  // they stand in line, a tongue of earth, then they come apart, fall in arcs and lie where they land. s: how high, p: how far out
  // (a share of s), q: how big a clod is (a share of s), B: which way the whole leans (straight up: evenly round)
  // (each clod is a crumb of its own, an uneven lump, and most are small: blocks looked like boxes in the sky)
  N('crown', 128, m => {
    const rnd = (n => () => { n = (n * 16807) % 2147483647; return n / 2147483647; })(41);
    for (let i = 0; i < 14; i++) for (let k = 0; k < 8; k++) {
      const T = [i, k / 7, i * 8 + k, 0], a0 = rnd() * 6, ring = (n, y, r0, turn) => [...Array(n)].map((_, j) => { const a = a0 + turn + (j + (rnd() - 0.5) * 0.5) / n * TAU, r = r0 * (0.75 + rnd() * 0.5); return [[Math.cos(a) * r, y + (rnd() - 0.5) * 0.2, Math.sin(a) * r], T]; }), up = ring(4, 0.24, 0.5, 0), low = ring(4, -0.24, 0.54, 0.8), top = [[(rnd() - 0.5) * 0.3, 0.5, (rnd() - 0.5) * 0.3], T], foot = [[(rnd() - 0.5) * 0.3, -0.5, (rnd() - 0.5) * 0.3], T];
      for (let j = 0; j < 4; j++) { const n = (j + 1) % 4; m.tri(top, up[n], up[j]); m.tri(foot, low[j], low[n]); m.tri(up[j], up[n], low[j]); m.tri(low[j], up[n], low[n]); }
    }
  },
    () => {
      const i = Pt.x, u = Pt.y, h = hash(i.add(1)), h2 = hash(i.mul(2.3).add(5)), h3 = hash(Pt.z.mul(1.37).add(9)), a = i.div(14).mul(TAU).add(h.mul(0.7)).add(seed.mul(TAU)), H = C.x.mul(mix(float(0.4), float(1.1), h2)), s = mix(float(0.26), float(1), u).mul(mix(float(0.86), float(1.1), h3)).toVar();
      const tp = B.w.mul(0.4).toVar(), v0 = H.mul(2).div(tp).mul(s), g = H.mul(2).div(tp.mul(tp)), ta = min(age, tp.mul(s).mul(2)).toVar(), y = v0.mul(ta).sub(g.mul(ta).mul(ta).mul(0.5)), run = C.x.mul(C.y).mul(mix(float(0.55), float(1.25), h)).div(tp.mul(2)).mul(s);
      const way = vec3(cos(a), 0, sin(a)).mul(run).add(vec3(B.x, 0, B.z).mul(C.x).mul(s).mul(0.6).div(tp)).toVar(), w = normalize(way.add(vec3(0, v0.sub(g.mul(ta)).add(0.001), 0))).toVar(), ax = across(w).toVar(), ay = cross(w, ax), spin = age.mul(mix(float(-7), float(7), h3)).add(h3.mul(9)), c = cos(spin), sn = sin(spin);
      const sz = C.x.mul(C.z).mul(pow(hash(Pt.z.mul(2.9).add(3)), 2.6).mul(1.25).add(0.36)).mul(u.mul(-0.5).add(1.15)).mul(smoothstep(0, 0.05, t).mul(0.6).add(0.4)).mul(float(1).sub(smoothstep(0.86, 1, t))), long = exp(age.mul(-9)).mul(s).mul(5).add(1);
      return A.xyz.add(way.mul(ta.add(0.03))).add(vec3(0, max(y, 0), 0)).add(ax.mul(q3.x.mul(c).sub(q3.z.mul(sn))).add(ay.mul(q3.x.mul(sn).add(q3.z.mul(c)))).mul(sz)).add(w.mul(q3.y).mul(sz).mul(long));
    }, () => { const n = hash(Pt.z.mul(3.7).add(2)); return matter(mix(D.xyz, E.xyz, n), vec4(vec3(2.1, 0.85, 0.22), D.w.sub(1).max(0).mul(exp(age.mul(-11))).mul(Pt.y).clamp(0, 1))); }, { lit: true });

  // splinters: real throws, one hop where they land, then they lie and sink. s: how big, p: the cone's cosine, q: how fast, r: the
  // ground's height; seed as ever. Three kinds take turns: a long one, a flat flake and a lump
  const CHIPS = [[[0.04, 1.3, 0], [0.19, -0.78, 0.09], [-0.18, -0.66, 0.13], [-0.02, -0.85, -0.17]], [[0.12, 0.95, 0.1], [0.5, -0.36, 0.14], [-0.4, -0.55, 0.1], [0.06, -0.1, -0.22]], [[0.08, 0.6, 0.04], [0.5, -0.32, 0.18], [-0.4, -0.28, 0.42], [-0.1, -0.44, -0.5]]];
  N('shard', 224, m => { for (let i = 0; i < 9; i++) { const v = CHIPS[i % 3].map(p => [p, [i, 0, 0, 0]]); m.tri(v[0], v[2], v[1]); m.tri(v[0], v[3], v[2]); m.tri(v[0], v[1], v[3]); m.tri(v[1], v[2], v[3]); } },
    () => {
      const i = Pt.x, G = 78, h = hash(i.mul(1.9).add(4)), h2 = hash(i.mul(5.3).add(8)), way = fan(i, C.y).toVar(), v = way.mul(C.z).mul(mix(float(0.35), float(1), h)).toVar(), from = way.mul(C.x).mul(h2.mul(2.6).add(0.9)), h0 = max(A.y.add(from.y).sub(C.w), 0);
      const t1 = v.y.add(sqrt(v.y.mul(v.y).add(h0.mul(2 * G)))).div(G).toVar(), v2 = abs(v.y).mul(0.32), t2 = v2.mul(2 / G), ta = min(age, t1), tb = clamp(age.sub(t1), 0, t2).toVar(), flat = ta.add(tb.mul(0.45));
      const y = select(age.lessThan(t1), h0.add(v.y.mul(ta)).sub(ta.mul(ta).mul(G / 2)), v2.mul(tb).sub(tb.mul(tb).mul(G / 2)));
      const turn = flat.mul(mix(float(9), float(26), h2)).add(h.mul(TAU)), ax = normalize(vec3(h.sub(0.5), h2.sub(0.3), hash(i.add(11)).sub(0.5))), c = cos(turn), s = sin(turn), p = q3, sz = C.x.mul(mix(float(0.3), float(1.1), h2.mul(h2))).min(length(V.eye.sub(A.xyz)).mul(0.011)).mul(float(1).sub(smoothstep(0.82, 1, t))); // (close to the eye they are splinters still, no planks)
      const r = p.mul(c).add(cross(ax, p).mul(s)).add(ax.mul(dot(ax, p).mul(float(1).sub(c))));
      return vec3(A.x.add(from.x).add(v.x.mul(flat)), C.w.add(max(y, 0)), A.z.add(from.z).add(v.z.mul(flat))).add(r.mul(sz));
    }, () => { const g = hash(Pt.x.mul(2.9).add(6)); return matter(mix(D.xyz, E.xyz, g), vec4(vec3(2.4, 1.15, 0.35), D.w.sub(1).max(0).mul(exp(age.mul(-5))).clamp(0, 1))); }, { lit: true });

  // the way a lightning goes, of f (0..1) of its length: broad bends, smaller ones on them, and (all) a fine crackle on those. Three times
  // in its life it strikes, each time by another way (go). q: how far it strays (px)
  const STROKES = 2.999, go = floor(t.mul(STROKES)), sd = seed.add(go.mul(0.37)), beat = fract(t.mul(STROKES));
  const stray = (j, s2) => vec2(hashAt(j.add(1.3), s2), hashAt(j.add(7.7), s2)).sub(0.5).mul(2), bend = (k, n, s2) => { const k0 = floor(k); return mix(stray(k0.add(n), s2), stray(k0.add(n + 1), s2), k.sub(k0)); };
  const path = (f, s2, all) => {
    const w = sqrt(max(sin(f.mul(Math.PI)), 0)), e = min(min(float(1).sub(f), f).mul(14), 1), k = f.add(sin(f.mul(23).add(s2.mul(60))).mul(0.005).mul(e)); let o = bend(k.mul(5), 0, s2).mul(w).add(bend(k.mul(12.6), 40, s2).mul(0.48).mul(e));
    if (all) o = o.add(bend(k.mul(30), 90, s2).mul(0.32).mul(e)).add(bend(k.mul(71), 170, s2).mul(0.14).mul(e)); return B.xyz.mul(f.mul(C.y)).add(Sx.mul(o.x).add(Sy.mul(o.y)).mul(C.z));
  };

  // a lightning's thread at this corner: [half its width, a pixel there, how strong it is]. What is finer than a pixel grows fainter, not dotted;
  // dying it thins here and there first, and parts
  const MAIN = 110, BRANCH = 12, ofMain = Pt.x.lessThan(0.5); // (the pieces of a lightning, and of a branch of it)
  const thread = () => {
    const b = Pt.x, f = Pt.y, k = f.mul(select(ofMain, float(42), float(5))).add(b.mul(13)).add(0.001), k0 = floor(k), worn = mix(hashAt(k0, sd), hashAt(k0.add(1), sd), smoothstep(0, 1, k.sub(k0))), old = smoothstep(0.66, 1, t).mul(1.35), left = smoothstep(old.sub(0.35), old, worn);
    const thin = select(ofMain, worn.mul(0.6).add(0.65).mul(float(1).sub(f.mul(0.5))), pow(max(float(1).sub(f), 0.0001), 0.7).mul(hashAt(b.add(71), sd).mul(0.3).add(0.32))), r0 = C.x.mul(thin).mul(left).mul(float(1).sub(beat.mul(0.55))).mul(float(1).sub(go.mul(0.2)));
    const px = pixel(A.xyz.add(B.xyz.mul(C.y.mul(select(ofMain, f, b.mul(0.115)))))), least = px.mul(0.55); return [max(r0, least), px, min(r0.div(least), 1).mul(float(1).sub(beat.mul(0.35)))];
  };

  // light without an edge: one ribbon turned to the eye, soft on both sides and round at its ends, that is five things (r):
  //   0 a beam: a thin thread of white heat in a core of its own colour, never even; round it a wide soft haze that thins and thickens as it drifts, motes that glow up in it and hang there,
  //     a strand of light that winds about it now and then; it thins and breaks up as it dies. s: half as wide as its core, p: how long
  //   1 the light a lightning throws into the haze along its way. s: half its width, p, q: as the lightning's own
  //   2 a tracer: a short bright dart that flies all of its way in q seconds, and a breath of stirred air behind it, broken and grey. s: half as thick, p: how far
  //   3 a tongue of fire out of a muzzle, which lets go of it and burns out. s: half as fat, p: how long
  //   4 a spot of heat, that swells until the shot goes (q 1) or dies away (q 0). s: half as wide as its core
  const RAY = 36, is = (k, n) => k.greaterThan(n - 0.5).and(k.lessThan(n + 0.5));
  N('ray', 288, m => {
    const P = (u, v, c) => [[u, v, c], [0, 0, 0, 0]], Q = (a, b, c, d) => m.quad(P(a, -1, b), P(a, 1, b), P(c, 1, d), P(c, -1, d));
    Q(0, -1, 0, 0); for (let i = 0; i < RAY; i++) Q(i / RAY, 0, (i + 1) / RAY, 0); Q(1, 0, 1, 1);
  }, () => {
    const u = q3.x, k = C.w, bolt = is(k, 1), spot = is(k, 4), P = A.xyz.add(select(bolt, path(u, sd, false), B.xyz.mul(u.mul(C.y)))).toVar(), w = normalize(select(bolt, path(min(u.add(0.03), 1), sd, false).sub(path(max(u.sub(0.03), 0), sd, false)), B.xyz)).toVar();
    const to = V.eye.sub(P).toVar(), far = max(length(to), 1), e = to.div(far), side = cross(select(bolt, B.xyz, w), e).toVar(), S = line(C.x, P, 0.55).mul(select(spot, mix(float(1).sub(t.mul(0.4)), t.mul(t).mul(0.8).add(0.2), C.z), float(1))).toVar(), W = S.mul(select(bolt, float(1), select(is(k, 3), float(1.8), select(is(k, 2), float(4), float(9))))).toVar();
    const w2 = select(spot, cross(e, across(e)), w), s2 = select(spot, across(e), side.div(max(length(side), 0.05)));
    return P.add(s2.mul(q3.y).add(w2.mul(q3.z)).mul(W)).add(e.mul(min(LIFT.add(select(spot, S.mul(2.5).add(1.2), float(0))), far.mul(0.2)))); // (a spot of heat lies before what it is on, not half in it)
  }, () => {
    const k = varying(C.w), P0 = A.xyz.add(B.xyz.mul(q3.x.mul(C.y))), S0 = line(C.x, P0, 0.55).mul(select(is(C.w, 4), mix(float(1).sub(t.mul(0.4)), t.mul(t).mul(0.8).add(0.2), C.z), float(1))), wide = select(is(C.w, 1), float(1), select(is(C.w, 3), float(1.8), select(is(C.w, 2), float(4), float(9))));
    const a = varying(vec4(q3.x, q3.y, q3.z, S0)), b = varying(vec4(C.y, C.z, age, t)), c = varying(vec4(seed.mul(7.31), wide, dot(P0.sub(V.eye), V.fwd).sub(LIFT).sub(select(is(C.w, 4), S0.mul(2.5).add(1.2), float(0))), float(1).sub(mistPlain(A.xyz).mul(0.55)))), hot = varying(D.xyz.mul(D.w)), cool = varying(E.xyz), glow = varying(D.w), size0 = varying(C.x);
    const u = a.x, px = u.mul(b.x), y = a.y.mul(c.y), cap = a.z.mul(c.y), T = b.z, tt = b.w, sd = c.x, rr = sqrt(y.mul(y).add(cap.mul(cap)));
    // 0 and 4: the beam and the spot of heat
    const spot = is(k, 4), die = smoothstep(0.3, 1, tt).mul(select(spot, float(1).sub(b.y), float(1))), n = nz(px.mul(0.0082).sub(T.mul(1.7)).add(sd), y.mul(0.03).add(sd.mul(1.7))), n2 = nz(px.mul(0.029).add(cap.mul(0.05)).sub(T.mul(3.4)).add(sd.mul(2.3)), y.mul(0.055).add(T.mul(0.7)));
    const off = select(spot, float(0), n.r.sub(0.5).mul(0.7)), yc = y.add(off), trip = select(spot, float(0.5), fract(px.div(size0.mul(24).add(9)).sub(T.mul(2.3)).add(sd))).sub(0.5).mul(size0.mul(24).add(9)).div(a.w), swell = exp(trip.mul(trip).mul(-0.06)).mul(select(spot, float(0), float(1))), rc = n2.r.mul(select(spot, float(1.2), float(0.62))).add(0.2).add(swell.mul(0.22)).mul(float(1).sub(die.mul(0.8))), left = smoothstep(die.mul(1.1).sub(0.3), die.mul(1.1).add(0.02), n.r.mul(0.6).add(n2.g.mul(0.5)));
    const mid = sqrt(yc.mul(yc).add(cap.mul(cap))), core = smoothstep(rc, rc.mul(0.3), mid).mul(left), heart = smoothstep(rc.mul(select(spot, float(0.6), float(0.4))), rc.mul(0.06), mid).mul(left), sheath = exp(pow(max(rr.div(select(spot, float(1.75), float(1.35))), 0.0001), 1.3).negate()).mul(n2.r.mul(1.5).add(0.3)).mul(float(1).sub(die)),
      turn = px.div(size0.mul(5).add(1.6)).sub(T.mul(15)).add(sd), strand = o => exp(y.sub(sin(turn.add(o)).mul(n.g.mul(0.9).add(1.35))).div(0.24).pow2().negate()).mul(cos(turn.add(o)).mul(0.42).add(0.58)), coil = strand(0).mul(smoothstep(0.52, 0.74, n.r.mul(0.6).add(n2.g.mul(0.5)))).mul(float(1).sub(die)).mul(select(spot, float(0), float(1))), eye = sqrt(trip.div(0.75).pow2().add(y.div(2.5).pow2())), nth = fract(sin(floor(px.div(size0.mul(24).add(9)).sub(T.mul(2.3)).add(sd)).mul(78.23).add(sd)).mul(437.58)), hoopB = exp(eye.sub(nth.mul(0.5).add(0.6)).div(0.3).pow2().negate()).mul(smoothstep(0.35, 0.95, nth)).mul(n2.r.add(0.35)).mul(float(1).sub(die)).mul(select(spot, float(0), float(1))), wisp = smoothstep(0.5, 0.78, nz(px.mul(0.0135).sub(T.mul(0.9)).add(sd.mul(3.1)), y.mul(0.1).sub(T.mul(0.35))).g).mul(exp(rr.div(2.7).mul(rr.div(2.7)).negate())).mul(die.add(0.55)).mul(float(1).sub(tt)), air = exp(rr.div(select(spot, float(2.5), float(4.2))).pow2().negate()).mul(select(spot, float(0.2), smoothstep(0.25, 0.75, nz(px.mul(0.011).sub(T.mul(0.55)).add(sd), y.mul(0.045).add(T.mul(0.13))).r).mul(0.4).add(0.12))).mul(float(1).sub(die)),
      mx = px.div(a.w.mul(2.6).add(0.7)).sub(T.mul(1.1)).add(sd), mi = floor(mx), mh = fract(sin(mi.mul(91.17).add(sd)).mul(4375.3)), mh2 = fract(mh.mul(57.31)), mote = exp(vec2(fract(mx).sub(mh.mul(0.6).add(0.2)).mul(a.w.mul(2.6).add(0.7)).div(a.w), y.sub(mh2.sub(0.5).mul(9)).add(sin(T.mul(7).add(mh.mul(40))).mul(0.4))).length().div(mh2.mul(0.22).add(0.16)).pow2().negate()).mul(step(0.35, mh)).mul(sin(T.mul(23).add(mh.mul(60))).mul(0.4).add(0.6)).mul(float(1).sub(tt)).mul(select(spot, float(0), float(1)));
    const beam = vec4(hot.mul(heart).add(mix(cool, hot, 0.16).mul(core.sub(heart).max(0)).mul(1.15)).add(mix(cool, hot, 0.3).mul(coil.mul(0.5).add(hoopB.mul(select(spot, float(0.6), float(0.12)))).add(mote.mul(1.5)))).add(cool.mul(sheath.mul(select(spot, float(1.6), float(0.7))).add(wisp.mul(0.5)).add(air.mul(select(spot, float(0.7), float(0.58)))))), clamp(core.mul(0.92).add(sheath.mul(0.3)).add(wisp.mul(0.1)).add(coil.mul(0.2)).add(mote.mul(0.6)), 0, 0.95));
    // 1: the light round a lightning
    const beatV = fract(tt.mul(STROKES)), halo = exp(a.y.mul(2.15).mul(a.y.mul(2.15)).negate()).add(exp(a.y.mul(8.5).mul(a.y.mul(8.5)).negate()).mul(0.9)).mul(exp(beatV.mul(-2.1))).mul(float(1).sub(floor(tt.mul(STROKES)).mul(0.22))).mul(smoothstep(0, 0.1, u)).mul(float(1).sub(abs(a.z))).mul(n.r.mul(0.5).add(0.75)), haze = vec4(cool.mul(halo).mul(glow), 0);
    // 2: the tracer. d: how far behind its head
    const speed = b.x.div(max(b.y, 0.01)), d = min(T.mul(speed), b.x).sub(px).sub(cap.mul(a.w)), tail = min(min(speed.mul(0.011), a.w.mul(20)), T.mul(speed)).add(a.w.mul(1.5)), gone = float(1).sub(smoothstep(b.y, b.y.add(0.03), T)), head = select(d.greaterThan(0), exp(d.div(tail).mul(-2.3)), exp(d.div(a.w.mul(1.5)).mul(d.div(a.w.mul(1.5))).negate())).mul(gone), slim = mix(float(1), float(0.3), clamp(d.div(tail), 0, 1));
    const dartC = smoothstep(slim, slim.mul(0.25), abs(y)).mul(head), dartS = exp(y.div(1.5).mul(y.div(1.5)).negate()).mul(head), lane = select(d.greaterThan(0), exp(d.div(a.w.mul(42)).negate()), float(0)).mul(gone).mul(exp(y.div(0.8).mul(y.div(0.8)).negate())).mul(smoothstep(0.42, 0.75, n.g)).mul(smoothstep(0, 0.06, u)), dart = vec4(hot.mul(dartC).add(cool.mul(dartS.mul(0.9)).add(vec3(AIR.lit).mul(lane.mul(0.13)))), clamp(dartC.mul(0.85).add(dartS.mul(0.2)).add(lane.mul(0.12)), 0, 0.9));
    // 3: the tongue of fire
    const reach = u.div(max(smoothstep(0, 0.14, tt), 0.05)), from = smoothstep(0.3, 1, tt).mul(0.92), f = clamp(reach.sub(from).div(max(float(1).sub(from), 0.02)), 0, 1), nf = nz(u.mul(0.22).sub(T.mul(2.6)).add(sd), y.mul(0.16).add(sd.mul(1.3))), nf2 = nz(u.mul(0.6).sub(T.mul(4.4)).add(sd.mul(1.9)), y.mul(0.31).add(sd));
    const half = smoothstep(0, 0.3, f).mul(0.85).add(0.28).mul(pow(max(float(1).sub(f), 0.0001), 0.6)).mul(nf.r.mul(0.9).add(nf2.r.mul(0.5)).add(0.25)), x = abs(y).div(max(half, 0.01)), lit = smoothstep(1, 0.25, x).mul(step(from, reach)).mul(step(reach, float(1))).mul(float(1).sub(abs(a.z))), hotF = smoothstep(0.62, 0.1, x).mul(float(1).sub(smoothstep(0.25, 0.7, f.add(tt.mul(0.5))))), fade = float(1).sub(tt.mul(tt));
    const fire = vec4(hot.mul(hotF).add(mix(hot.mul(0.45).add(cool.mul(0.6)), cool.mul(1.1), clamp(f.mul(1.1).add(x.mul(0.45)).add(tt.mul(0.5)), 0, 1)).mul(lit)).mul(fade), clamp(lit.mul(0.6).add(hotF.mul(0.4)), 0, 0.95).mul(fade));
    const all = select(is(k, 1), haze, select(is(k, 2), dart, select(is(k, 3), fire, beam))), edge = smoothstep(1, 0.72, abs(a.y)).mul(smoothstep(1, 0.72, abs(a.z)));
    return all.mul(select(is(k, 3), float(1), edge)).mul(c.w).mul(clamp(behind().sub(c.z).div(a.w.mul(2).add(0.5)), 0, 1));
  }, { soft: true });

  // lightning: a thin white-hot thread along that way, its rims its own colour, uneven, thinner toward the end it strikes with, seven branches
  // that run on ahead of it and thin out to nothing; for a moment it is as bright as anything can be, and then it thins and breaks up. A ribbon turned
  // to the eye, soft at its rims: what is finer than a pixel grows fainter there, not dotted. s: its half width, p: how long, q: how far it
  // strays (px). Its light in the haze is a ray of its own (add below)
  N('bolt', 96, m => { const strip = (b, n) => { const P = (i, v) => [[0, v, i], [b, i / n, 0, 0]]; for (let i = 0; i < n; i++) m.quad(P(i, -1), P(i, 1), P(i + 1, 1), P(i + 1, -1)); }; strip(0, MAIN); for (let b = 1; b < 8; b++) strip(b, BRANCH); },
    () => {
      const s2 = sd.toVar(), b = Pt.x, f = Pt.y, knot = b.mul(0.115).sub(0.06).add(hashAt(b.add(5), s2).mul(0.1)).toVar(), h = hashAt(b.add(61), s2), [half, px] = thread();
      const way = normalize(B.xyz.mul(1.1).add(Sx.mul(hashAt(b.add(21), s2).sub(0.5).mul(3.2))).add(Sy.mul(hashAt(b.add(33), s2).sub(0.5).mul(3.2)))).toVar(), long = min(C.y.mul(h.mul(h).mul(0.3).add(0.07)), C.z.mul(h.mul(5).add(1.6))).toVar();
      const off = g => { const o = bend(g.mul(3.3).add(b.mul(9)), 120, s2).mul(0.5).add(bend(g.mul(9).add(b.mul(17)), 260, s2).mul(0.24)).mul(long.mul(0.3)).mul(min(g.mul(5), 1)); return way.mul(g.mul(long)).add(Sx.mul(o.x)).add(Sy.mul(o.y)); };
      const at = g => path(select(ofMain, g, knot), s2, true).add(select(ofMain, vec3(0), off(g))), P = A.xyz.add(at(f)).toVar(), step = select(ofMain, float(0.6 / MAIN), float(0.6 / BRANCH));
      const e = normalize(V.eye.sub(P)).toVar(), side = cross(at(min(f.add(step), 1)).sub(at(max(f.sub(step), 0))), e).toVar(); return P.add(side.div(max(length(side), 0.0001)).mul(q3.y).mul(half.add(px))).add(e.mul(LIFT));
    }, () => {
      const [half, px, strong] = thread(), v = varying(vec4(q3.y.mul(half.add(px)).div(px), half.div(px), strong.mul(float(1).sub(mistPlain(A.xyz).mul(0.45))), 0)), rim = varying(E.xyz.mul(1.9));
      const c = varying(mix(D.xyz.mul(D.w), E.xyz.mul(1.7), clamp(select(ofMain, Pt.y.mul(0.12), Pt.y.mul(0.45).add(0.4)).add(beat.mul(0.3)).add(go.mul(0.12)), 0, 1)));
      const y = abs(v.x), a = smoothstep(v.y.sub(0.35), v.y.add(0.95), y).oneMinus().mul(v.z); return vec4(mix(c, rim, smoothstep(0.35, 1.15, y.div(max(v.y, 0.75))).mul(0.8)).mul(a), a.mul(0.92));
    }, { soft: true });

  // the ribs of a dome of force, racing out; one rib after the other goes dark. s: its radius, p: how thick a rib is (px)
  N('cage', 12, m => {
    const g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position, seen = new Set(); let id = 0;
    const V = i => new THREE.Vector3().fromBufferAttribute(p, i), key = v => v.toArray().map(q => Math.round(q * 1e3)).join();
    for (let f = 0; f < p.count; f += 3) for (const [i, j] of [[f, f + 1], [f + 1, f + 2], [f + 2, f]]) {
      const a = V(i), b = V(j), k = [key(a), key(b)].sort().join('|'); if (seen.has(k) || a.y < -0.02 || b.y < -0.02) continue; seen.add(k); id++;
      const d = b.clone().sub(a).normalize(), n = a.clone().add(b).normalize(), s = d.clone().cross(n).normalize();
      m.tube(1, 3, (u, q) => { const [x, y] = cs(q, 3), o = s.clone().multiplyScalar(x).addScaledVector(n, y); return [(u ? b : a).toArray(), [...o.toArray(), id]]; });
    }
  }, () => { const R = C.x.mul(out3), gone = hash(Pt.w.add(floor(age.mul(22)).mul(0.13))).lessThan(smoothstep(0.15, 0.95, t)); const P = A.xyz.add(q3.mul(R).mul(vec3(1, 0.72, 1))).toVar(); return P.add(Pt.xyz.mul(select(gone, float(0), line(C.y.mul(inv.mul(0.7).add(0.3)), P, 0.75)))); }, lightOf(null, smoothstep(0, 0.6, t)));

  // roots: they break out of the ground, climb and curl in over whoever stands there, hold, and draw back. Gnarled and thin at the end;
  // every other one is the side shoot of the one before it. s: how wide round, p: how high
  N('root', 24, m => { for (let i = 0; i < 12; i++) m.tube(11, 4, (u, j) => { const [x, y] = cs(j, 4); return [[x, y, u / 11], [i, 0, 0, 0]]; }); },
    () => {
      const i = Pt.x, of = floor(i.mul(0.5)).toVar(), shoot = i.sub(of.mul(2)), h = hash(of.add(2)), h2 = hash(of.mul(3.1).add(7)), h3 = hash(i.mul(1.9).add(4)), up = smoothstep(h2.mul(0.05), h2.mul(0.05).add(0.1), t), back = float(1).sub(smoothstep(0.86, 1, t)), g = up.mul(back).toVar();
      const a0 = of.div(6).mul(TAU).add(h).add(seed.mul(TAU)), turn = select(h2.greaterThan(0.5), float(1.3), float(-1.3)), H = C.y.mul(mix(float(0.6), float(1.15), h2)), R = C.x.mul(mix(float(0.6), float(1), h));
      // where the root is at u of its length (a shoot leaves its root at 0.42 and goes its own way)
      const on = (u, off) => { const a = a0.add(u.mul(turn)).add(sin(u.mul(11).add(h.mul(40))).mul(0.16)).add(off.mul(shoot).mul(turn.negate())), r = R.mul(float(1).sub(pow(max(u, 0.0001), 1.5).mul(0.78))).add(sin(u.mul(17).add(h2.mul(30))).mul(R).mul(0.05)); return vec3(cos(a).mul(r), sin(u.mul(2.2)).mul(H).sub(H.mul(0.1)).add(sin(u.mul(14).add(h.mul(20))).mul(H).mul(0.03)).sub(off.mul(shoot).mul(H).mul(0.3)), sin(a).mul(r)); };
      const v = q3.z, u = mix(v, mix(float(0.42), float(1), v), shoot).mul(g).toVar(), off = max(u.sub(0.42), 0).mul(1.5), p = on(u, off).toVar(), w = normalize(on(u.add(0.04), off.add(shoot.mul(0.06))).sub(p).add(vec3(0, 0.001, 0))).toVar(), ax = across(w).toVar(), ay = cross(w, ax);
      const f = H.mul(0.062).add(0.22).mul(mix(float(1), float(0.6), shoot)).mul(pow(max(float(1.03).sub(v), 0.0001), 0.7)).mul(sin(v.mul(23).add(h3.mul(30))).mul(0.16).add(1)).mul(min(g.mul(3), 1)), wag = vec3(sin(age.mul(4).add(i)), 0, cos(age.mul(4.6).add(i))).mul(u).mul(H).mul(0.03);
      return A.xyz.add(p).add(wag).add(ax.mul(q3.x).add(ay.mul(q3.y)).mul(f));
    }, () => matter(mix(D.xyz, E.xyz, smoothstep(0.55, 1, q3.z)), vec4(E.xyz.mul(1.6), smoothstep(0.93, 1, q3.z).mul(0.6))), { lit: true });

  // small crosses that rise and turn (healing). s: how wide they stand, p: how big one is, q: how high they rise
  N('plus', 72, m => { for (let i = 0; i < 7; i++) { const box = (w, h, d) => { const P = (x, y, z) => [[x * w, y * h, z * d], [i, 0, 0, 0]], f = [[[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]], [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]], [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]], [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]], [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]]]; for (const q of f) m.quad(...q.map(v => P(...v))); }; box(1, 0.34, 0.34); box(0.34, 1, 0.34); } },
    () => {
      const i = Pt.x, h = hash(i.add(3)), late = h.mul(0.3), k = clamp(t.sub(late).div(0.7), 0, 1).toVar(), a = i.div(7).mul(TAU).add(seed.mul(TAU)).add(k.mul(1.4)), r = C.x.mul(mix(float(0.45), float(1), h)), sz = C.y.mul(mix(float(0.65), float(1.1), hash(i.add(8)))).mul(smoothstep(0, 0.16, k)).mul(float(1).sub(smoothstep(0.6, 1, k)));
      const w = age.mul(3).add(i.mul(2)), c = cos(w), s = sin(w); return A.xyz.add(vec3(cos(a).mul(r), C.z.mul(float(1).sub(float(1).sub(k).mul(float(1).sub(k)))), sin(a).mul(r))).add(vec3(q3.x.mul(c).add(q3.z.mul(s)), q3.y, q3.z.mul(c).sub(q3.x.mul(s))).mul(sz));
    }, lightOf(null));

  // the wind-up: fine slivers drawn in from all round, faster and faster, until the shot goes; the heat they gather to is a ray's (add below).
  // s: how wide they come from, p: how big the heat gets
  N('charge', 96, m => { for (let i = 0; i < 16; i++) m.tube(1, 3, (u, j) => { const [x, y] = u ? [0, 0] : cs(j, 3); return [[x, y, u], [i, 0, 0, 0]]; }); }, () => {
    const i = Pt.x, h = hash(i.add(1)), z = hash(i.mul(2.7).add(4)).mul(2).sub(1), a = i.mul(2.39996).add(seed.mul(TAU)), q = sqrt(max(float(1).sub(z.mul(z)), 0)), late = h.mul(0.6), k = clamp(t.sub(late).div(float(1).sub(late).mul(0.92)), 0, 1).toVar();
    const w = vec3(cos(a.add(k.mul(1.5))).mul(q), z, sin(a.add(k.mul(1.5))).mul(q)), ax = across(w), ay = cross(w, ax), r = C.x.mul(mix(float(0.6), float(1.15), h)).mul(float(1).sub(k.mul(k))), sl = C.x.mul(k.mul(0.42).add(0.08)).mul(smoothstep(0, 0.15, k)), f = line(C.x.mul(0.024), A.xyz, 0.35).mul(smoothstep(0, 0.2, k)).mul(float(1).sub(smoothstep(0.92, 1, k)));
    return A.xyz.add(w.mul(r.add(q3.z.mul(sl))).add(ax.mul(q3.x).add(ay.mul(q3.y)).mul(f)));
  }, () => varying(mix(E.xyz, mix(E.xyz, D.xyz, 0.7).mul(min(D.w, 1.5)), smoothstep(0, 0.8, t))));

  // how a flower opens. Its seed says it: a whole number and what is after the point, its own number by which everything else about it differs. 0: wide open, 1: half open,
  // 2: a bud that bursts at last; 4 more: in the air (no ground under it to fall on). kind: that number, many: how many petals (n0 .. n0 + more)
  const kind = floor(seed.sub(floor(seed.div(4)).mul(4))), many = (k, n0, more) => floor(hash(float(k)).mul(more + 0.99)).add(n0), wideO = select(kind.lessThan(0.5), float(1), select(kind.lessThan(1.5), float(0.52), float(0.13)));

  // a blossom: five to eight broad petals and some smaller ones inside them burst out of a bud, open into a cup whose tips bend over, turn a little, wither from their tips
  // inward and are gone. A petal is a leaf with light behind it: solid, veined, darker than one thinks, bright only where the sun comes through it and in its heart ("white
  // see-through petals are the brightest thing in the picture and mean nothing"). s: how far the petals reach, p, q, r: the colour of their tips; B: the way it opens
  // (the mesh is only a strip that widens: the petal's round outline is cut out of it, or its few corners show)
  const foil = u => min(u.mul(3.2).add(0.16), 1), round = u => pow(max(sin(pow(max(u, 0.0001), 1.15).mul(Math.PI)), 0.0001), 0.62);
  const petal = (u, x) => {
    const w = Pt.y, all = select(w.lessThan(0.5), many(41, 5, 3), many(43, 3, 2)), h = hash(Pt.z.add(2)), h2 = hash(Pt.z.mul(1.7).add(5)), a = Pt.x.add(w.mul(0.5)).add(h2.sub(0.5).mul(0.5)).div(all).mul(TAU).add(seed.mul(TAU)).add(out3.mul(0.4)), c = cos(a), sn = sin(a), burst = select(kind.greaterThan(1.5), smoothstep(0.4, 0.6, t), float(0));
    const open = smoothstep(h.mul(0.06), h.mul(0.06).add(0.2), t).mul(wideO.add(burst)), o = open.mul(sin(t.mul(9).add(h2.mul(6))).mul(0.05).add(1)).add(smoothstep(0.5, 1, t).mul(h.mul(0.5).add(0.15))).mul(mix(float(1), float(0.7), w)), L = C.x.mul(mix(float(1), float(0.62), w)).mul(h.mul(0.5).add(0.66)).mul(smoothstep(-0.02, 0.15, t)).mul(select(Pt.x.lessThan(all.sub(0.5)), float(1), float(0))).mul(float(1).sub(smoothstep(0.8, 1, t).mul(0.6)));
    const r = mix(sin(u.mul(Math.PI)).mul(0.17), u.mul(u.mul(0.22).add(0.8)), o), y = mix(u.mul(0.92), sin(u.mul(2.5)).mul(0.4), o), wide = L.mul(h2.mul(0.1).add(0.27)).mul(foil(u)).mul(o.mul(0.4).add(0.6)), lift = x.mul(x).mul(wide).mul(0.5).add(sin(u.mul(9).add(h2.mul(20)).add(age.mul(5))).mul(L).mul(0.02).mul(u));
    return Sx.mul(c.mul(r).mul(L).sub(sn.mul(x).mul(wide))).add(Sy.mul(sn.mul(r).mul(L).add(c.mul(x).mul(wide)))).add(B.xyz.mul(y.mul(L).add(lift)));
  };
  let seen = null; const petalAt = () => { if (seen) return seen; const a = varying(vec4(q3.x, q3.y, t, hash(Pt.z.add(2)).mul(9).add(seed.mul(20)))); return seen = { a, x: abs(a.x).mul(foil(a.y)).div(max(round(a.y), 0.02)), n: nz(a.y.mul(0.35).add(a.w), a.x.mul(0.12).add(a.w.mul(0.37))) }; };
  N('flower', 56, m => { for (let i = 0; i < 13; i++) { const n = i > 7 ? 1 : 0, P = (a, b) => [[a, b, 0], [i - n * 8, n, i, 0]]; for (let j = 0; j < 7; j++) for (const a of [-1, 0]) m.quad(P(a, j / 7), P(a + 1, j / 7), P(a + 1, (j + 1) / 7), P(a, (j + 1) / 7)); } },
    () => A.xyz.add(petal(q3.y, q3.x)), () => {
      const { a, x, n } = petalAt(), hot = varying(D.xyz.mul(D.w)), cool = varying(E.xyz), tip = varying(C.yzw), u = a.y, tt = a.z, rib = exp(x.mul(-15)), vein = pow(sin(x.mul(15).sub(u.mul(15)).add(n.r.mul(2))).mul(0.5).add(0.501), 5).mul(smoothstep(0.02, 0.2, x)), dry = smoothstep(0.62, 1.05, tt.add(u.mul(0.22)).add(n.g.sub(0.5).mul(0.2)));
      const c0 = mix(cool.mul(0.42), tip, smoothstep(0.08, 0.62, u.add(n.g.sub(0.5).mul(0.3)))).mul(n.r.mul(0.55).add(0.6)), c = mix(c0, vec3(0.2, 0.115, 0.045), dry.mul(0.88)).mul(float(1).sub(vein.mul(0.38))).mul(float(1).sub(rib.mul(0.3))).mul(float(1).sub(smoothstep(0.8, 1, x).mul(0.25)));
      return [c.mul(c.add(0.35)).mul(0.78).min(0.42), c0.mul(0.03).add(mix(cool, hot, 0.25).mul(exp(u.mul(-4.5)).mul(0.4).mul(exp(tt.mul(-2.2))).add(exp(tt.mul(-20)).mul(0.08)))).add(c0.mul(vein).mul(exp(tt.mul(-3))).mul(0.3)).mul(float(1).sub(dry))];
    }, { lit: true, fine: true, rough: 0.6, leaf: 0.9, thru: [1.35, 1.2, 0.5], cut: () => { const { a, x, n } = petalAt(), die = smoothstep(0.55, 1, a.z); return smoothstep(1, 0.95, x).mul(step(die.mul(1.35).sub(0.3), n.r.mul(0.55).add(float(1).sub(a.y).mul(0.55)))); } });

  // spears of crystal: they are thrust up out of the torn earth one after the other, steep and long in the middle, short and leaning outward round it, all a little to one side: no
  // two alike and no flower. Dark stone inside; light stands in their feet, climbs once along the edges to the tips and sinks back. At last they break off one after the other,
  // tumble down and lie there while they go out. Solid and lit by the sun like a stone. s: how long the longest is, p, q, r: the colour of their tips; seed: 4 and more: in the air
  N('gem', 48, m => { for (let i = 0; i < 13; i++) { const n = i > 7 ? 1 : 0; m.tube(3, 6, (u, j) => { const [x, y] = cs(j, 6); return [[x, y * 0.86, [0, 0.45, 0.8, 1][u]], [i - n * 8, n, i, j % 2]]; }); } },
    () => {
      const w = Pt.y, all = select(w.lessThan(0.5), many(41, 5, 3), many(43, 3, 2)).toVar(), h = hash(Pt.z.add(2)).toVar(), h2 = hash(Pt.z.mul(1.7).add(5)).toVar(), h3 = hash(Pt.z.mul(2.9).add(8)).toVar(), a = Pt.x.add(w.mul(0.5)).add(h3.sub(0.5).mul(0.9)).div(all).mul(TAU).add(seed.mul(TAU)).toVar(), way = Sx.mul(cos(a)).add(Sy.mul(sin(a))).toVar(), air = step(3.99, seed);
      const th = mix(mix(float(0.5), float(1.08), h2), mix(float(0.03), float(0.4), h2), w).add(air.mul(0.5)), g = smoothstep(h3.mul(0.09), h3.mul(0.09).add(0.075), t), grow = g.mul(sin(g.mul(Math.PI)).mul(0.14).add(1)).mul(select(Pt.x.lessThan(all.sub(0.5)), float(1), float(0))), L = C.x.mul(mix(mix(float(0.24), float(0.62), h), mix(float(0.62), float(1.12), h), w)).mul(grow).toVar();
      const go = normalize(way.mul(sin(th)).add(B.xyz.mul(cos(th))).add(Sx.mul(cos(seed.mul(39))).add(Sy.mul(sin(seed.mul(39)))).mul(0.24))).toVar(), side = normalize(cross(go, way.add(B.xyz.mul(0.013)))).toVar(), up = cross(side, go), foot = way.mul(C.x.mul(mix(float(0.3), float(0.1), w)).mul(h2.mul(0.7).add(0.3))).sub(go.mul(L.mul(0.14)));
      const on = u => foot.add(go.mul(L.mul(u))), u = q3.z, P = on(u).toVar(), wide = L.mul(mix(mix(float(0.13), float(0.26), h3), mix(float(0.085), float(0.165), h3), w)).mul(min(u.mul(0.3).add(0.76), float(1.012).sub(u).div(0.21)).clamp(0, 1)).toVar(), tipped = side.mul(smoothstep(0.8, 1, u).mul(h2.sub(0.5)).mul(L).mul(0.13));
      const mid = on(float(0.45)).toVar(), rel = P.add(side.mul(q3.x).add(up.mul(q3.y)).mul(wide)).add(tipped).sub(mid).toVar();
      // it breaks off, and falls until it lies
      const from = h2.mul(0.26).add(0.5), s = max(t.sub(from), 0).mul(B.w), v = way.mul(C.x.mul(0.45).add(4)).mul(h3.mul(0.7).add(0.6)).add(vec3(0, 6, 0)).toVar(), G = 88, high = select(seed.greaterThanEqual(4), float(1e4), max(mid.y.sub(wide.mul(0.5)), 0.2)), land = v.y.add(sqrt(v.y.mul(v.y).add(high.mul(2 * G)))).div(G), f = min(s, land).toVar();
      const ax = normalize(vec3(h.sub(0.5), h2.sub(0.4), h3.sub(0.5)).add(side.mul(0.6))).toVar(), w2 = f.mul(mix(float(3), float(8), h3)), c = cos(w2), sn = sin(w2), turned = rel.mul(c).add(cross(ax, rel).mul(sn)).add(ax.mul(dot(ax, rel).mul(float(1).sub(c))));
      return A.xyz.add(mid).add(v.mul(f)).sub(vec3(0, f.mul(f).mul(G / 2), 0)).add(turned.mul(float(1).sub(smoothstep(0.86, 1, t))));
    }, () => {
      const a = varying(vec4(Pt.w, q3.x.add(q3.y), q3.z, t)), h2 = hash(Pt.z.mul(1.7).add(5)), h3 = hash(Pt.z.mul(2.9).add(8)), from = h2.mul(0.26).add(0.5), b = varying(vec4(age, h3.mul(0.12), smoothstep(from, from.add(0.24), t), h3.mul(9))), hot = varying(D.xyz.mul(D.w)), cool = varying(E.xyz), tip = varying(C.yzw);
      const u = a.z, off = b.z, e = min(a.x, float(1).sub(a.x)), graze = pow(float(1).sub(abs(dot(normalFlat, positionViewDirection))), 3), n = nz(u.mul(0.42).add(b.w), a.y.mul(0.11).add(b.w.mul(0.4))), n2 = nz(u.mul(1.7).add(b.w), a.y.mul(0.5).add(b.w));
      const edge = smoothstep(0.1, 0.015, e), side = smoothstep(-0.55, 0.85, dot(normalFlat, normalize(vec3(-0.9, 0.35, 0.12)))), climb = u.sub(b.x.sub(b.y).mul(3.4)), pulse = exp(climb.mul(4).pow2().negate()), low = exp(u.mul(-3.9)).mul(exp(b.x.mul(-1.5)).mul(0.88).add(0.12)), flaw = smoothstep(0.62, 0.7, n2.r).mul(smoothstep(0.86, 0.72, n2.r)), c = mix(cool, tip, smoothstep(0.5, 1.05, u.add(n.g.sub(0.5).mul(0.5)))), dim = float(1).sub(off.mul(0.85)).mul(exp(b.x.mul(-0.7)));
      const body = mix(c.mul(0.42), c.mul(0.09), smoothstep(0.35, 0.65, n.r)).mul(side.mul(1.7).add(0.16)).add(c.mul(edge.mul(0.26).add(flaw.mul(0.12)))).add(0.01); // (dark stone with paler clouds in it; no two faces alike)
      return [body, mix(c, hot, 0.12).mul(low.mul(0.72).mul(side.mul(0.75).add(0.35)).add(edge.mul(pulse.mul(0.9).add(low.mul(0.8)).add(0.08))).add(pulse.mul(0.12)).add(graze.mul(0.08)).add(flaw.mul(low).mul(0.5))).mul(dim)];
    }, { lit: true, fine: true, rough: 0.3 });

  // torn ground: ten sods of it and six smaller ones, tufts of grass on them and earth below, heaved up from under: their inner edge stands up, their outer one still holds. For a
  // while they lean there, then they sink back. s: how far from the middle, p: how big a slab is (a share of s), q: the light that comes out from under them, r: how violet that is (0 .. 1);
  // hot: what grows on it, cool: the earth. B: the way the ground faces
  N('turf', 28, m => {
    const rnd = (n => () => { n = (n * 16807) % 2147483647; return n / 2147483647; })(77);
    for (let i = 0; i < 16; i++) {
      const n = 7, a0 = rnd() * 6, R = [...Array(n)].map((_, j) => { const a = a0 + (j + (rnd() - 0.5) * 0.6) / n * TAU, r = 0.4 + rnd() * 0.22; return [Math.cos(a) * r * 1.15, Math.sin(a) * r]; }), top = R.map(([x, z]) => [[x * 0.86, 0.14 + (rnd() - 0.5) * 0.16, z * 0.86], [i, 1, 0, 0]]), rim = top.map(p => [p[0], [i, 0, 0, 0]]), belly = R.map(([x, z]) => [[x * 1.08 + (rnd() - 0.5) * 0.12, -0.12 - rnd() * 0.12, z * 1.08 + (rnd() - 0.5) * 0.12], [i, 0, 0.35, 0]]), low = R.map(([x, z]) => [[x * 0.6 + (rnd() - 0.5) * 0.16, -0.42 - rnd() * 0.3, z * 0.6 + (rnd() - 0.5) * 0.16], [i, 0, 1, 0]]), mid = [[0, 0.24, 0], [i, 1, 0, 0]], foot = [[0, -0.72, 0], [i, 0, 1, 0]];
      for (let j = 0; j < n; j++) { const k = (j + 1) % n; m.tri(mid, top[k], top[j]); m.quad(rim[j], rim[k], belly[k], belly[j]); m.quad(belly[j], belly[k], low[k], low[j]); m.tri(foot, low[j], low[k]); }
      for (let g = 0; g < 14; g++) { const a = rnd() * TAU, r = Math.sqrt(rnd()) * 0.46, x = Math.cos(a) * r * 1.1, z = Math.sin(a) * r, w = 0.028 + rnd() * 0.026, h = 0.26 + rnd() * 0.44, q = rnd() * TAU, c = Math.cos(q) * w, s = Math.sin(q) * w; m.tri([[x - c, 0.08, z - s], [i, 2, 0, 0]], [[x + c, 0.08, z + s], [i, 2, 0, 0]], [[x + (rnd() - 0.5) * 0.34, 0.08 + h, z + (rnd() - 0.5) * 0.34], [i, 2, 1, 0]]); }
    }
  }, () => {
    const i = Pt.x, big = i.lessThan(9.5), h = hash(i.add(1)), h2 = hash(i.mul(2.3).add(5)), h3 = hash(i.mul(4.1).add(2)), a = i.add(h.mul(0.8)).div(select(big, float(10), float(6))).mul(TAU).add(seed.mul(TAU)).toVar(), way = Sx.mul(cos(a)).add(Sy.mul(sin(a))).toVar(), side = cross(B.xyz, way);
    const up = smoothstep(h.mul(0.02), h.mul(0.02).add(0.05), t), over = up.mul(sin(up.mul(Math.PI)).mul(0.4).add(1)).toVar(), down = smoothstep(0.72, 1, t), tilt = over.mul(mix(float(0.3), float(1), h3)).mul(float(1).sub(down.mul(0.7))).toVar(), sz = C.x.mul(C.y).mul(select(big, mix(float(0.75), float(1.3), h2), mix(float(0.35), float(0.6), h2))).toVar(), r = C.x.mul(select(big, mix(float(0.36), float(0.5), h), mix(float(0.8), float(1.1), h)));
    const c = cos(tilt), s = sin(tilt), z0 = q3.z.sub(0.5), y1 = q3.y.mul(c).sub(z0.mul(s)), z1 = z0.mul(c).add(q3.y.mul(s)).add(0.5);
    return A.xyz.add(way.mul(r.add(z1.mul(sz)))).add(side.mul(q3.x.mul(sz))).add(B.xyz.mul(y1.mul(sz).sub(sz.mul(float(1).sub(up).mul(0.6).add(down.mul(0.95))))));
  }, () => {
    const h = hash(Pt.x.mul(3.7).add(4)), a = varying(vec4(Pt.y, Pt.z, q3.x.add(h.mul(9)), q3.z.add(h.mul(5)))), grass = varying(D.xyz), earth = varying(E.xyz), light = varying(mix(vec3(0.72, 1, 0.3), vec3(0.62, 0.46, 1), C.w.mul(0.4)).mul(C.z).mul(exp(age.mul(-2.4)))), n = nz(a.z.mul(0.31), a.w.mul(0.31)), n2 = nz(a.z.mul(1.1), a.w.mul(1.1).add(a.y.mul(0.4)));
    const n3 = nz(a.z.mul(2.7), a.w.mul(2.7).add(a.y)), soil = earth.mul(n2.r.mul(2).add(n3.r.mul(1.7)).sub(0.75).max(0.2)).mul(float(1.15).sub(a.y.mul(0.4))), top = mix(grass.mul(n3.r.mul(1.1).add(0.35)), soil, smoothstep(0.44, 0.56, n2.g.mul(0.6).add(n.r.mul(0.4)))), blade = grass.mul(a.y.mul(1.5).add(0.6));
    return [select(a.x.greaterThan(1.5), blade, select(a.x.greaterThan(0.5), top, soil)), light.mul(select(a.x.lessThan(0.5), a.y.mul(a.y).mul(n2.r.mul(0.8).add(0.3)), float(0)))];
  }, { lit: true, fine: true });

  // what grows in a breath: ferns and blades of grass shoot up out of a spot, arch over, dry out from their tips to straw and sink. s: how long the longest is, p: how broad (1), q: the
  // light at their feet; hot: their green, cool: the colour of their young tips; B: the way the ground faces
  N('sprout', 40, m => { for (let i = 0; i < 22; i++) { const P = (x, j) => [[x, j / 6, 0], [i, 0, 0, 0]]; for (let j = 0; j < 6; j++) for (const x of [-1, 0]) m.quad(P(x, j), P(x + 1, j), P(x + 1, j + 1), P(x, j + 1)); } }, () => {
    const i = Pt.x, h = hash(i.add(2)), h2 = hash(i.mul(1.7).add(5)), h3 = hash(i.mul(2.9).add(8)), a = i.mul(2.39996).add(seed.mul(TAU)).add(h.mul(0.8)).toVar(), way = Sx.mul(cos(a)).add(Sy.mul(sin(a))).toVar(), side = cross(B.xyz, way), fern = step(0.42, h3), dry = smoothstep(h.mul(0.16).add(0.42), h.mul(0.16).add(0.84), t), gone = smoothstep(0.86, 1, t);
    const g = smoothstep(h2.mul(0.07), h2.mul(0.07).add(0.12), t), L = C.x.mul(mix(float(0.42), float(1.1), h)).mul(g.mul(sin(g.mul(Math.PI)).mul(0.18).add(1))).mul(float(1).sub(gone.mul(0.75))).toVar(), lean = mix(float(0.1), float(0.85), h2).add(dry.mul(0.45)), arch = mix(float(0.4), float(1.25), h3).add(dry.mul(0.8)).add(sin(age.mul(5).add(i)).mul(0.05)).toVar(), u = q3.y, q = lean.add(arch.mul(u)).toVar();
    const wide = L.mul(C.y).mul(mix(float(0.05), float(0.23), fern)).mul(min(u.mul(5).add(0.3), 1)).mul(pow(max(float(1).sub(u), 0.0001), mix(float(0.7), float(0.85), fern))).mul(float(1).sub(dry.mul(0.35)));
    return A.xyz.add(way.mul(C.x.mul(0.26).mul(h2).add(L.div(arch).mul(cos(lean).sub(cos(q)))))).add(B.xyz.mul(L.div(arch).mul(sin(q).sub(sin(lean))).sub(gone.mul(C.x).mul(0.1)).sub(0.3))).add(side.mul(q3.x.mul(wide))).sub(way.mul(cos(q)).sub(B.xyz.mul(sin(q))).mul(abs(q3.x).mul(wide).mul(0.4)));
  }, () => {
    const h = hash(Pt.x.add(2)), a = varying(vec4(q3.x, q3.y, smoothstep(h.mul(0.16).add(0.42), h.mul(0.16).add(0.84), t), h)), green = varying(D.xyz.mul(hash(Pt.x.mul(5.3).add(1)).mul(0.6).add(0.6))), young = varying(E.xyz), light = varying(D.xyz.mul(1.3).add(vec3(0.1, 0.12, 0.02)).mul(C.z).mul(exp(age.mul(-2.6)))), u = a.y, x = abs(a.x), dry = smoothstep(0, 0.7, a.z.mul(1.7).sub(float(1).sub(u).mul(0.7)));
    const c = mix(mix(green.mul(0.5), green, smoothstep(0, 0.6, u)), young, smoothstep(0.62, 1, u).mul(0.55)), rib = exp(x.mul(-10));
    return [mix(c, vec3(0.3, 0.195, 0.075).mul(a.w.mul(0.5).add(0.7)), dry.mul(0.9)).mul(rib.mul(0.35).add(0.82)), light.mul(float(1).sub(u).pow2())];
  }, { lit: true, fine: true, rough: 0.75, leaf: 1, cut: () => { const h3 = hash(Pt.x.mul(2.9).add(8)), a = varying(vec4(q3.x, q3.y, step(0.42, h3), h3)), x = abs(a.x), f = fract(a.y.mul(9).sub(x.mul(0.8)).add(a.w.mul(3))); return select(a.z.greaterThan(0.5), max(step(x, 0.12), step(abs(f.sub(0.5)), float(0.4).sub(x.mul(0.2)))), float(1)); } });

  // what lies over whatever stands behind a box round it: each pixel's own place in the world (null on the model boards)
  const box = m => { const c = [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1], [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1]]; for (const f of [[0, 1, 2, 3], [5, 4, 7, 6], [1, 5, 6, 2], [4, 0, 3, 7], [3, 2, 6, 7], [4, 5, 1, 0]]) m.quad(...f.map(i => [c[i], [0, 0, 0, 0]])); };
  const laidOver = f => Fn(builder => { if (!inBattle(builder)) return vec4(0); return f(spotAt(screenUV, behind()).toVar()); })();

  // the scar of a spell: seven jagged cracks that run out from the spot, light in them that dies away, their lips burnt; and round it a ring of moss that spreads and stays a while. s: how
  // far the moss reaches, p: how much moss (0 .. 1), q: how bright the cracks are, hot, cool: their light. B: the way the ground faces
  N('scar', 32, box, () => A.xyz.add(Sx.mul(q3.x.mul(C.x))).add(Sy.mul(q3.y.mul(C.x))).add(B.xyz.mul(q3.z.mul(C.x.mul(0.25).add(7)))), () => {
    const at = varying(A.xyz), ax = varying(Sx), ay = varying(Sy), up = varying(B.xyz), k = varying(vec4(C.x, age, t, seed.mul(7.3))), c = varying(vec4(C.y, C.z, float(1).sub(mistPlain(A.xyz).mul(0.55)), C.x.mul(0.25).add(7))), hot = varying(D.xyz.mul(D.w)), cool = varying(E.xyz);
    return laidOver(P => {
      const rel = P.sub(at), x = dot(rel, ax), y = dot(rel, ay), r0 = sqrt(x.mul(x).add(y.mul(y))).toVar(), r = r0.div(k.x), sd = k.w, n = nz(x.mul(0.017).add(sd), y.mul(0.017).add(sd.mul(1.7))).toVar(), n2 = nz(x.mul(0.071).add(sd.mul(2.3)), y.mul(0.071)).toVar(), n3 = nz(x.mul(0.21), y.mul(0.21).add(sd)).toVar();
      const w = atan(y, x).div(TAU).mul(7).add(sd.mul(3)).add(n.r.sub(0.5).mul(1.7)).add(n2.r.sub(0.5).mul(0.55)).toVar(), i0 = floor(w), id = i0.sub(floor(i0.div(7)).mul(7)), reach = hashAt(id, sd).mul(0.42).add(0.36).toVar(), off = abs(fract(w).sub(0.5)).div(7).mul(TAU).mul(r0).toVar(), wide = max(float(1).sub(r.div(reach)), 0).mul(k.x).mul(0.026).mul(n2.g.mul(1.7).add(0.15)).toVar();
      const crack = smoothstep(wide, wide.mul(0.3), off).mul(step(r, reach)), lips = smoothstep(wide.mul(2.6).add(0.9), wide.mul(0.8), off).mul(step(r, reach)).mul(0.75), heart = exp(r.mul(-13)), live = exp(k.y.mul(-0.85)).mul(sin(k.y.mul(9).sub(r.mul(11))).mul(0.18).add(0.82)), halo = exp(off.div(wide.mul(1.6).add(1.2)).negate()).mul(smoothstep(reach, reach.mul(0.3), r)).mul(0.16);
      const grown = smoothstep(r.mul(0.2).add(0.02), r.mul(0.2).add(0.16), k.z), ringed = smoothstep(0.42, 0.62, r.add(n.g.sub(0.5).mul(0.3))).mul(smoothstep(1, 0.7, r.add(n.r.sub(0.5).mul(0.35)))), moss = smoothstep(0.4, 0.56, n2.g.mul(0.6).add(n3.r.mul(0.35)).add(ringed.mul(0.18))).mul(ringed).mul(grown).mul(c.x).mul(0.45), end = float(1).sub(smoothstep(0.7, 1, k.z)).mul(smoothstep(k.x.mul(0.17).add(3), k.x.mul(0.08).add(1.5), dot(rel, up))).mul(smoothstep(c.w.negate(), c.w.mul(-0.6), dot(rel, up))).mul(c.z);
      const day = SUN.col.mul(pic('veil').sample(screenUV).level(float(0)).r).mul(SUN.flash).toVar(), air = skyLight(vec3(0, 1, 0)).add(day.mul(max(SUN.dir.y, 0))).toVar(), mossC = mix(vec3(0.045, 0.07, 0.016), vec3(0.15, 0.175, 0.05), n3.r.mul(1.5).add(n2.r.mul(0.6)).sub(0.45).clamp(0, 1)).mul(air), dark = lips.max(smoothstep(0.34, 0.1, r).mul(0.34)), a = max(moss.mul(float(1).sub(lips)), dark), glow = mix(cool, hot, crack.mul(live).mul(0.35)).mul(crack.mul(n3.g.mul(1.1).add(0.2)).add(halo.mul(1.3)).add(heart.mul(0.35))).mul(live).mul(c.y);
      // the sap that wells up out of the cracks and stands in the hollow: dark where it is deep, green at its shore, light moves in it from below, blisters rise and burst, the sky and the sun lie on its skin
      const s = r.mul(0.6).add(dot(rel, up).div(k.x).mul(1.5)).add(n.g.sub(0.5).mul(0.2)).add(n2.r.sub(0.5).mul(0.05)).add(smoothstep(0.45, 1, k.z).mul(0.3)).toVar(), sap = smoothstep(0.205, 0.185, s).mul(smoothstep(0.015, 0.09, k.z)).mul(c.x).toVar(), deep = smoothstep(0.2, 0.02, s).toVar();
      const w1 = nz(x.mul(0.05).add(k.y.mul(0.05)), y.mul(0.05).sub(k.y.mul(0.03))), w2 = nz(x.mul(0.13).sub(k.y.mul(0.07)), y.mul(0.13).add(sd)), eye = normalize(V.eye.sub(P)).toVar(), cell = vec2(x, y).div(4.6).add(w1.rg.sub(0.5).mul(0.5)).toVar(), i1 = floor(cell), h1 = hashAt(i1.x.add(i1.y.mul(57)), sd).toVar(), old = fract(k.y.mul(h1.mul(0.5).add(0.45)).add(h1.mul(9))).toVar(), q = fract(cell).sub(0.5).sub(vec2(h1.sub(0.5), fract(h1.mul(17)).sub(0.5)).mul(0.3)).toVar(), size = sqrt(old).mul(fract(h1.mul(7)).mul(0.17).add(0.12)).toVar(), l = length(q).div(size).toVar(), blob = step(0.45, fract(h1.mul(31))).mul(step(l, 1)).toVar();
      const nrm = normalize(vec3(w1.r.sub(0.5).add(w2.r.sub(0.5).mul(0.6)).mul(0.34), 1, w1.g.sub(0.5).add(w2.g.sub(0.5).mul(0.6)).mul(0.34)).add(ax.mul(q.x).add(ay.mul(q.y)).div(size).mul(blob).mul(1.5))).toVar(), shy = float(1).sub(max(dot(nrm, eye), 0)).toVar(), wet = pow(max(dot(nrm, normalize(eye.add(SUN.dir))), 0), float(120)).mul(1.6), veins = pow(float(1).sub(abs(w1.g.sub(w2.r).mul(2.6))).max(0.001), float(5));
      const sapC = mix(cool.mul(0.34).add(vec3(0.03, 0.022, 0.006)), cool.mul(cool).mul(0.1).add(vec3(0.004, 0.006, 0.002)), deep.mul(0.9)).mul(air).add(cool.mul(live).mul(c.y).mul(veins.mul(0.16).add(0.05)).mul(float(1.25).sub(deep))).add(cool.mul(air).mul(blob).mul(smoothstep(0.55, 1, l).mul(0.5).add(0.12))).add(skyLight(vec3(0, 1, 0)).mul(shy.mul(shy).mul(0.34).add(0.03))).add(day.mul(wet)).add(air.mul(cool.add(0.12)).mul(exp(s.sub(0.19).div(0.008).pow2().negate())).mul(0.28));
      return mix(vec4(mossC.mul(moss).mul(float(1).sub(dark)).add(vec3(0.014, 0.01, 0.007).mul(dark)).add(glow), a), vec4(sapC, 0.95), sap).mul(end);
    });
  }, { over: true });

  // the light a spell, a beam or a lightning throws on all that is near it: soil, grass, crater rims, hulls and men, each by how far off it is and which way it faces. It is so many
  // times what is there already: soil stays soil, a red coat red. One box of twelve triangles each, no lamp of the scene. s: how far it reaches (px), p: how long the line
  // of light is, along B (a beam; near 0: a spot), q: 0 a flash that dies away .. 1 it holds until shortly before its end; hot, glow: its colour, how many times
  N('lume', 48, box, () => A.xyz.add(Sx.mul(q3.x).add(Sy.mul(q3.y)).mul(C.x)).add(B.xyz.mul(q3.z.mul(C.y.mul(0.5).add(C.x)).add(C.y.mul(0.5)))), () => {
    const at = varying(A.xyz), way = varying(B.xyz), k = varying(vec2(C.x, C.y)), hue = varying(mix(D.xyz, E.xyz, t).mul(D.w).mul(mix(pow(inv, 1.7), float(1).sub(smoothstep(0.62, 1, t)), C.z)).mul(smoothstep(0, 0.02, age)).mul(sin(age.mul(67).add(seed.mul(50))).mul(0.09).add(0.91)));
    return laidOver(P => {
      const rel = P.sub(at).toVar(), d = way.mul(clamp(dot(rel, way), 0, k.y)).sub(rel).toVar(), q = dot(d, d).div(k.x.mul(k.x)).toVar(), n0 = cross(dFdx(P), dFdy(P)).toVar(), n = n0.div(max(length(n0), 1e-6)).mul(select(dot(n0, V.eye.sub(P)).greaterThan(0), float(1), float(-1))), full = clamp(float(1).sub(q), 0, 1).toVar();
      return vec4(hue.mul(full.mul(full).div(q.mul(7).add(1))).mul(smoothstep(-0.02, 0.07, q).mul(0.75).add(0.25)).mul(max(dot(n, d.div(max(length(d), 0.01))), 0).mul(0.8).add(0.2)), 0);
    });
  }, { light: true });

  // three ribbons of light that wind up out of the ground round B, thin as silk, turning their edge and their side to the eye by turns; the end
  // of each follows its head up and is gone. s: how wide they go round, p: how high, q: how broad a ribbon is
  const wind = f => { const i = Pt.x, h = hash(i.add(2)), a = i.div(3).mul(TAU).add(seed.mul(TAU)).add(f.mul(h.mul(1.6).add(4.4))), r = C.x.mul(sin(f.mul(2.5).add(0.32))).mul(h.mul(0.3).add(0.8)); return Sx.mul(cos(a).mul(r)).add(Sy.mul(sin(a).mul(r))).add(B.xyz.mul(C.y.mul(pow(max(f, 0.0001), 1.2)).mul(h.mul(0.5).add(0.7)))); };
  N('silk', 56, m => { for (let i = 0; i < 3; i++) { const P = (a, b) => [[a, b, 0], [i, 0, 0, 0]]; for (let j = 0; j < 36; j++) m.quad(P(-1, j / 36), P(1, j / 36), P(1, (j + 1) / 36), P(-1, (j + 1) / 36)); } },
    () => {
      const i = Pt.x, h = hash(i.mul(3.1).add(7)), u = q3.y, late = h.mul(0.1), k = clamp(t.sub(late).div(float(1).sub(late)), 0, 1), f = clamp(pow(max(k, 0.0001), 0.62).mul(1.85).sub(float(1).sub(u).mul(0.85)), 0, 1).toVar(), P = wind(f).toVar(), way = normalize(wind(f.add(0.02)).sub(P).add(B.xyz.mul(1e-4))).toVar();
      const ax = across(way).toVar(), ay = cross(way, ax), tw = f.mul(7).add(h.mul(9)).add(age.mul(1.6)), W = line(C.z.mul(pow(max(sin(u.mul(Math.PI)), 0.0001), 0.65)).mul(float(1).sub(k.mul(k).mul(0.6))), A.xyz, 0.45);
      return A.xyz.add(P).add(ax.mul(cos(tw)).add(ay.mul(sin(tw))).mul(q3.x.mul(W)));
    }, () => {
      const a = varying(vec4(q3.x, q3.y, t, hash(Pt.x.mul(3.1).add(7)).mul(9).add(seed.mul(20)))), b = varying(vec2(age, float(1).sub(mistPlain(A.xyz).mul(0.55)))), hot = varying(D.xyz.mul(D.w)), cool = varying(E.xyz), x = a.x, u = a.y, n = nz(u.mul(0.9).sub(b.x.mul(0.5)).add(a.w), x.mul(0.16).add(a.w));
      const ends = smoothstep(0, 0.3, u).mul(smoothstep(1, 0.86, u)), soft = smoothstep(1, 0.7, abs(x)), hem = exp(x.sub(0.72).mul(x.sub(0.72)).mul(-49)), fold = pow(sin(x.mul(4).add(n.r.mul(7)).add(u.mul(9))).mul(0.5).add(0.501), 3), k = ends.mul(soft).mul(float(1).sub(smoothstep(0.55, 1, a.z))).mul(b.y), c = mix(cool, hot, smoothstep(0.35, 1, u));
      return vec4(c.mul(hem.mul(0.95).add(fold.mul(0.5)).add(0.16)).mul(k), clamp(hem.mul(0.4).add(fold.mul(0.22)).add(0.08), 0, 0.7).mul(k));
    }, { soft: true });

  // the fire at a gun's mouth: a long tongue ahead and five short ones round it, that start apart from the muzzle: the gas right before it does not burn yet, so
  // the heart of the star is dark. Each is a ribbon turned to the eye with a flame drawn on it: ragged, red at its rim, white hot only along its middle; it lets go of the gun
  // and is gone in five pictures. s: how long the tongue is, p: how fat (a share of s), q: how far the others stand out (a share of s), r: how big the dark heart is (px)
  N('flare', 72, m => { for (let i = 0; i < 6; i++) { const P = (a, b) => [[a, b, 0], [i, 0, 0, 0]]; for (let j = 0; j < 7; j++) m.quad(P(-1, j / 7), P(1, j / 7), P(1, (j + 1) / 7), P(-1, (j + 1) / 7)); } },
    () => {
      const i = Pt.x, ahead = i.lessThan(0.5), h = hash(i.add(3)), h2 = hash(i.mul(2.3).add(8)), a = i.div(5).mul(TAU).add(seed.mul(TAU)).add(h.mul(0.6)), way = normalize(select(ahead, B.xyz, Sx.mul(cos(a)).add(Sy.mul(sin(a))).add(B.xyz.mul(h2.mul(0.6).add(0.2))))).toVar();
      const L = C.x.mul(select(ahead, float(1), C.z.mul(h.mul(0.8).add(0.55)))).mul(smoothstep(-0.1, 0.2, t).mul(0.75).add(0.25)).toVar(), f = q3.y.add(smoothstep(0.35, 1, t).mul(0.35)), bend = Sx.mul(sin(f.mul(6).add(h.mul(9)).sub(age.mul(40)))).add(Sy.mul(cos(f.mul(5).add(h2.mul(9)).sub(age.mul(46))))).mul(f).mul(L).mul(0.06);
      const P = A.xyz.add(B.xyz.mul(C.w)).add(way.mul(C.w.mul(0.5).add(L.mul(f)))).add(bend).toVar(), e = normalize(V.eye.sub(P)).toVar(), side = cross(way, e).toVar(), W = line(C.x.mul(C.y).mul(select(ahead, float(1), C.z.mul(0.55).add(0.42))), P, 0.8);
      return P.add(side.div(max(length(side), 0.3)).mul(q3.x).mul(W)).add(e.mul(min(LIFT, 14)));
    }, () => {
      const a = varying(vec4(q3.x, q3.y, t, hash(Pt.x.add(3)).mul(9).add(seed.mul(17)))), b = varying(vec4(age, dot(A.xyz.sub(V.eye), V.fwd).sub(min(LIFT, 14)), float(1).sub(mistPlain(A.xyz).mul(0.5)), C.x.mul(C.y))), hot = varying(D.xyz.mul(D.w)), cool = varying(E.xyz), u = a.y, x = abs(a.x), n = nz(u.mul(0.42).sub(b.x.mul(3.1)).add(a.w), a.x.mul(0.17).add(a.w.mul(1.3))), n2 = nz(u.mul(1.1).sub(b.x.mul(5)).add(a.w.mul(1.9)), a.x.mul(0.42).add(a.w));
      const shape = pow(max(sin(pow(max(u, 0.0001), 0.55).mul(Math.PI)), 0.0001), 0.75).mul(n.r.mul(1.15).add(n2.g.mul(0.5)).add(0.12)), d = shape.sub(x).sub(smoothstep(0.4, 1, a.z).mul(0.55)), k = smoothstep(0, 0.3, d).mul(smoothstep(0, 0.2, u)), heat = clamp(d.mul(0.82).add(n2.r.sub(0.5).mul(1.15)).sub(u.mul(0.3)).sub(a.z.mul(0.4)).add(smoothstep(0.02, 0.24, u).mul(0.22)), 0, 1), near = b.z.mul(clamp(behind().sub(b.y).div(b.w.add(0.5)), 0, 1));
      return vec4(mix(mix(mix(cool.mul(0.26), cool.mul(1.25), smoothstep(0, 0.3, heat)), mix(cool, hot, 0.5).mul(vec3(1, 0.86, 0.4)), smoothstep(0.28, 0.58, heat)), hot, smoothstep(0.62, 1, heat)).mul(k).mul(near), k.mul(0.84).mul(near)); // (deep red, orange, gold, and white only in its hottest spots)
    }, { soft: true });

  // ---- those made of two: what is handed to them goes on to the ray as well
  const ray = S.ray, bolt = S.bolt, charge = S.charge, lume = S.lume, plain = Shape.prototype.add;
  // a lightning, and its light in the haze. o.halo: half as wide as that is (left out: by its thickness)
  // (a violet one is cold blue: the arcs of plasma stood in a purple fog that nobody could read)
  bolt.add = p0 => { const s = p0.seed != null ? p0.seed : Math.random(), C0 = p0.cool, o = C0[2] > 0.9 && C0[0] > C0[1] ? { ...p0, cool: [C0[1] * 0.7, C0[0] * 0.9, C0[2]] } : p0; plain.call(bolt, { ...o, seed: s }); if (o.p > 9) lume.add({ x: o.x, y: o.y, z: o.z, d: o.d, s: Math.min(70, 16 + o.p * 0.35), p: o.p, q: 0, life: o.life * 0.9, delay: o.delay, hot: [0.55 + o.cool[0] * 0.45, 0.6 + o.cool[1] * 0.4, 0.6 + o.cool[2] * 0.4], glow: 1.1, cool: o.cool }); // (for an instant all that is near stands in its light)
    ray.add({ ...o, seed: s, s: o.halo || 7 + o.s * 9, r: 1, glow: 0.5, cool: [o.cool[0] * 0.6 + 0.16, o.cool[1] * 0.7, o.cool[2]] }); };
  charge.add = o => { plain.call(charge, o); ray.add({ ...o, d: null, s: o.p * 0.5, p: 0.01, q: 1, r: 4 }); };
  // a beam from its muzzle: s: half as wide as its core, p: how long
  // (and its light goes along with it over grass, crater rims and hulls, most of it where it ends)
  S.beam = { add: o => { ray.add({ ...o, q: 0, r: 0 }); if (o.s < 0.34) return; const L = Math.hypot(o.d[0], o.d[1], o.d[2]) || 1, u = o.d.map(v => v / L), g = Math.min(1.5, o.s * 1.3 + 0.35), c = o.cool.map((v, i) => v * 0.85 + o.hot[i] * 0.15); lume.add({ x: o.x, y: o.y, z: o.z, d: o.d, s: 20 + 17 * o.s, p: o.p, q: 1, life: o.life + 0.06, hot: c, glow: 2.3 * g, cool: o.cool }); lume.add({ x: o.x + u[0] * (o.p - 3), y: o.y + u[1] * (o.p - 3) + 3, z: o.z + u[2] * (o.p - 3), s: 26 + 30 * o.s, p: 0.01, q: 0.6, life: o.life + 0.3, hot: c, glow: 5 * g, cool: o.cool }); } };
  // a spot of heat that dies away. s: half as wide as its core
  S.spot = { add: o => ray.add({ ...o, d: null, p: 0.01, q: 0, r: 4 }) };
  // a tracer: s: half as thick, p: how far, fly: how long it flies
  S.dart = { add: o => ray.add({ ...o, q: o.fly, r: 2, life: o.fly + 0.22 }) };
  // fire out of a heavy muzzle: a tongue ahead, and two short ones thrown to the sides by the muzzle brake. s: how long, p: how fat, q: how
  // long the side ones are (a share; 0 none)
  S.jet = { add: o => {
    const [dx, , dz] = o.d, L = Math.hypot(dx, dz) || 1, one = (d, s, p, k) => ray.add({ ...o, d, s: p, p: s, q: 0, r: 3, life: o.life * k }); one(o.d, o.s * 1.15, o.s * o.p * 1.25, 1);
    if (o.q) for (const m of [-1, 1]) one([dx * 0.1 - dz / L * m, 0.12, dz * 0.1 + dx / L * m], o.s * o.q * (0.75 + Math.random() * 0.4), o.s * o.p * 0.8, 0.8);
  } };

  // the order of light: one thing at a time is the brightest, and only a heavier one takes that from it before it has burnt down; all others are second to it, half as bright; and where more
  // than three bursts are open within CLOSE px, the next are smaller, dimmer and shorter ("beam, five glowing flowers, dome and fires shout equally"). Only what is in sight can lead: a blast at the far end of the map took it from the one before one's eyes. k: how heavy it is,
  // life: how long it burns. Gives [how bright 0.45 .. 1, how big 0.6 .. 1]
  const CLOSE = 200, open = []; let lead = 0, leads = -1;
  S.rank = (k, x, z, life) => {
    const now = Shape.now; let n = 0; for (let i = open.length - 1; i >= 0; i--) { const o = open[i]; if (o[2] < now) { open[i] = open[open.length - 1]; open.pop(); } else if (Math.abs(o[0] - x) < CLOSE && Math.abs(o[1] - z) < CLOSE) n++; }
    if (open.length < 64) open.push([x, z, now + life]); const f = AIR.focus.value, first = Math.hypot(x - f.x, z - f.y) < AIR.reach.value * 0.9 && (k > lead * 1.25 || now > leads); if (first) { lead = k; leads = now + life * 0.7; }
    const full = Math.max(0.5, 1 - 0.17 * Math.max(0, n - 2)); return [(first ? 1 : 0.55) * full, (first ? 1 : 0.85) * (0.4 + 0.6 * full)];
  };
  const all = Object.values(S).filter(s => s instanceof Shape), band = new Bands(scene, 32);
  return Object.assign(S, {
    band, LONG,
    step(dt) { Shape.now += dt; CLOCK.value = Shape.now; LIFT.value = 14 * LARGE.k; for (const s of all) s.step(); },
    clear() { for (const s of all) s.clear(); band.begin(); band.end(); open.length = 0; lead = 0; leads = -1; },
    get now() { return Shape.now; },
    stats() { const o = {}; for (const k in S) if ((S[k] instanceof Shape || k === 'band') && S[k].n) o[k] = S[k].n; return o; }
  });
}
