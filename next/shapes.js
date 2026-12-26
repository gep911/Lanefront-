// Lanefront "next" renderer: the solid shapes of blows, shots and spells (GEP 2026-12-26: "distinct 3D silhouettes, anticipation,
// impact, aftermath"). The cartoon cards (toon.js) are the body of an effect, fire and smoke; these are its bones, real
// geometry that holds its shape from every side:
//   band    a blade's trail, along the way it really went       spike   needles bursting off struck steel
//   ring    a shock running out, round any axis                 crown   earth thrown up in jets of clods, falling back
//   shard   splinters of metal, wood, stone or glass            beam    a ray with two threads wound round it
//   bolt    stepped lightning with branches                     cage    the ribs of a dome of force (EMP)
//   root    roots that break out of the ground and curl in      plus    healing, small crosses rising
//   charge  slivers drawn into a growing core (the wind-up)     jet     fire out of a heavy muzzle, ahead and to the sides
// One draw call a shape, however many are alive. A shape is written to the card once, when it is born; the vertex shader moves
// it from its birth time and a clock, so a hundred of them cost the processor nothing a frame (the band alone follows its blade
// from picture to picture). They are opaque (nothing to sort) and eaten away in lumps at the end like the cards, not faded (the
// band again apart). The hottest parts are brighter than white: those are what blooms.
import * as THREE from 'three/webgpu';
import { Fn, abs, attribute, clamp, cos, cross, dot, exp, float, floor, fract, frontFacing, max, min, mix, normalFlat, normalize, positionGeometry, pow, select, sin, smoothstep, sqrt, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { AIR } from './air.js';
import { LARGE } from './toon.js';
import { V, inBattle } from './frame.js';
import { LitMaterial } from './light.js';

const CLOCK = uniform(0), TAU = Math.PI * 2, OUT = 20;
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
const inv = float(1).sub(t), out3 = float(1).sub(inv.mul(inv).mul(inv)), out2 = float(1).sub(inv.mul(inv));
// two ways across a direction (right-handed: across x over = d)
const across = d => normalize(cross(select(abs(d.y).greaterThan(0.94), vec3(1, 0, 0), vec3(0, 1, 0)), d));
const Sx = across(B.xyz), Sy = cross(B.xyz, Sx);
// the i-th of many ways within a cone round B (c: the cosine of its half angle), spread like a sunflower's seeds
const fan = (i, c) => { const h = hash(i.add(3.1)), a = i.mul(2.39996).add(seed.mul(TAU)), ct = mix(float(1), c, h), st = sqrt(max(float(1).sub(ct.mul(ct)), 0)); return Sx.mul(cos(a).mul(st)).add(Sy.mul(sin(a).mul(st))).add(B.xyz.mul(ct)); };

// how many world px one pixel of the picture is at the place p. From far up a ray, a rib or a lightning is thinner than that, and a line
// thinner than a pixel is drawn as a row of dots that crawls: so the ones that carry a shape get no thinner (line), the fine ones that go
// with them are left out there (fine)
const pixel = p => max(dot(p.sub(V.eye), V.fwd), 1).div(max(V.lens.w, 0.001).mul(2)), line = (r, p, least = 0.65) => max(r, pixel(p).mul(least)), fine = (r, p) => select(r.lessThan(pixel(p).mul(0.5)), float(0), r);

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
  // and shaded like all solid things, and tint gives [its colour, the glow it comes off with]
  constructor(scene, name, cap, geo, at, tint, o = {}) {
    this.cap = cap; this.i = 0; this.n = 0; this.until = -1; this.a = new Float32Array(cap * OUT);
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', geo.position); g.setAttribute('part', geo.part);
    this.buf = new THREE.InstancedInterleavedBuffer(this.a, OUT); this.buf.setUsage(THREE.DynamicDrawUsage);
    ['sA', 'sB', 'sC', 'sD', 'sE'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const m = o.lit ? new LitMaterial({ side: THREE.DoubleSide, roughness: 0.95, metalness: 0 }) : new Glow({ side: THREE.DoubleSide }), alive = age.greaterThanEqual(0).and(age.lessThan(B.w));
    m.flatShading = true; m.setupNormal = () => normalFlat; // (its corners carry no normals: each facet faces its own way)
    m.positionNode = Fn(() => select(alive, at(), vec3(0, -9999, 0)))();
    if (o.lit) { const [c, hot] = tint(); m.colorNode = vec4(varying(c), 1); m.emissiveNode = varying(hot); } else m.colorNode = vec4(tint(), 1);
    const shell = o.shell ? varying(o.shell) : null, left = o.cut ? o.cut() : float(1);
    if (shell || o.cut) { m.opacityNode = shell ? select(shell.greaterThan(0.5), select(frontFacing, float(0), left), select(frontFacing, left, float(0))) : left; m.alphaTest = 0.5; }
    this.mesh = new THREE.Mesh(g, m); this.mesh.name = 'fx:' + name; this.mesh.frustumCulled = false; this.mesh.visible = false; scene.add(this.mesh);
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
// lumps eaten out of it from `from` of its life on (a: where on the shape, any two numbers)
const eaten = (a, from, size = 1) => () => { const u = varying(a), n = sin(u.x.mul(9.7 * size).add(seedV)).mul(sin(u.y.mul(7.3 * size).add(seedV.mul(1.7)))).mul(0.5).add(0.5), n2 = sin(u.x.mul(23 * size).sub(u.y.mul(17 * size)).add(seedV.mul(3))).mul(0.18); return smoothstep(0, 0.06, n.add(n2).add(0.2).sub(varying(smoothstep(from, 1, t)).mul(1.42))); };
const seedV = varying(seed.mul(40));

// ---------------------------------------------------------------- the trail of a blade
// a band through the places a blade was drawn at (impact.js hands them over, picture by picture), so it lies on the blade's own way
// whatever the clip does. Its outer edge is the way of the point, sharp and bright; inward it thins out to nothing, and so does its tail
const LONG = 20, EDGES = { slash: [[0, 0.34, 1], [0.95, 0.6, 0]], stab: [[-1, 0, 1], [0.95, 0, 0.95]] }; // places along it; how far in its three edges lie, and how solid they are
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
    if (this.n >= this.cap) return; const lift = 16 * LARGE.k, broad = stab ? 1 : 1 + 0.9 * LARGE.k, [WIDE, CLEAR] = stab ? EDGES.stab : EDGES.slash, P = this.P.array, K = this.K.array, far = this.far; let v = this.n++ * LONG * 3;
    for (let i = 1; i < LONG; i++) far[i] = far[i - 1] + Math.hypot(way[i][0] - way[i - 1][0], way[i][1] - way[i - 1][1], way[i][2] - way[i - 1][2]); // (by the way it went, not by the time it took: a blade may have stood still)
    for (let i = 0; i < LONG; i++) {
      const p = way[i], a = way[Math.max(0, i - 1)], b = way[Math.min(LONG - 1, i + 1)], u = far[i] / (far[LONG - 1] || 1); let wx = b[0] - a[0], wy = b[1] - a[1], wz = b[2] - a[2]; const L = Math.hypot(wx, wy, wz) || 1; wx /= L; wy /= L; wz /= L;
      let ix = p[3] - p[0], iy = p[4] - p[1], iz = p[5] - p[2]; const f = ix * wx + iy * wy + iz * wz; ix -= f * wx; iy -= f * wy; iz -= f * wz; if (stab) ix = iy = iz = 0; // (inward: across the way it goes)
      let ex = eye.x - p[0], ey = eye.y - p[1], ez = eye.z - p[2], sx = wy * ez - wz * ey, sy = wz * ex - wx * ez, sz = wx * ey - wy * ex; const S = Math.hypot(sx, sy, sz) || 1, q = (sx * ix + sy * iy + sz * iz < 0 ? -1 : 1) * Math.max(0, thin - Math.hypot(ix, iy, iz)) / S; ix = (ix + sx * q) * broad; iy = (iy + sy * q) * broad; iz = (iz + sz * q) * broad; const near = lift / (Math.hypot(ex, ey, ez) || 1); ex *= near; ey *= near; ez *= near;
      const w = stab ? Math.pow(1 - u, 0.75) : Math.pow(u, 0.7), k = Math.min(1, u * 1.25), h = k * k; // (a wake opens backwards, a crescent narrows)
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
  const N = (name, cap, geo, at, tint, o) => { S[name] = new Shape(scene, name, cap, mesh(geo), at, tint, o); };

  // needles off struck steel: they shoot out of the spot within a cone round the way they glance off, thin out and drop a little.
  // p: the cone's cosine, q: how fat (a share of s)
  N('spike', 320, m => { for (let i = 0; i < 13; i++) for (const sh of [0, 1]) m.tube(2, 3, (u, j) => { const [x, y] = u === 1 ? cs(j, 3) : [0, 0]; return [[x, y, [0, 0.2, 1][u]], [i, 0, 0, sh]]; }); },
    () => {
      const w = fan(Pt.x, C.y).toVar(), ax = across(w).toVar(), ay = cross(w, ax), h = hash(Pt.x.mul(1.7).add(9)), k = mix(float(0.5), float(1.2), h);
      const l = C.x.mul(k).mul(smoothstep(0, 0.14, t)).mul(pow(max(inv, 0.0001), 1.15)), r = C.x.mul(k).mul(out3.mul(0.8).add(0.04)), f = C.x.mul(C.z).mul(k).mul(pow(max(inv, 0.0001), 0.7)).mul(Pt.w.mul(0.75).add(1));
      return A.xyz.add(w.mul(r.add(q3.z.mul(l.add(Pt.w.mul(f)))).sub(Pt.w.mul(f).mul(0.5)))).add(ax.mul(q3.x).add(ay.mul(q3.y)).mul(f)).sub(vec3(0, t.mul(t).mul(C.x).mul(0.35), 0));
    }, lightOf(Pt.w), { shell: Pt.w });

  // a shock: a ragged lip racing outward round B, low and sharp. s: how far it runs, p: how thick (a share of s), q: how high its
  // lip stands (a share of its thickness)
  const ringAt = varying(vec2(Pt.x, Pt.y).mul(1.6));
  N('ring', 160, m => m.tube(40, 3, (i, j) => { const a = i / 40 * TAU; return [[Math.cos(a), Math.sin(a), 0], [Math.cos(a), Math.sin(a), j, 0]]; }),
    () => {
      const a = Pt.xy, wob = sin(a.x.mul(4).add(a.y.mul(3)).add(seed.mul(20))).mul(0.03).add(1), fat = sin(a.y.mul(7).sub(a.x.mul(5)).add(seed.mul(33))).mul(0.4).add(1);
      const R = C.x.mul(out3.mul(0.88).add(0.12)).mul(wob), w = line(C.x.mul(C.y).mul(fat).mul(pow(max(inv, 0.0001), 1.15)), A.xyz, 0.5), j = Pt.z, r = select(j.lessThan(0.5), R, select(j.lessThan(1.5), R.sub(w.mul(0.55)), R.sub(w.mul(2.4)))), h = select(j.greaterThan(0.5).and(j.lessThan(1.5)), w.mul(C.z), float(0));
      return A.xyz.add(Sx.mul(a.x.mul(max(r, 0))).add(Sy.mul(a.y.mul(max(r, 0)))).add(B.xyz.mul(h)));
    }, () => { const c = varying(mix(D.xyz.mul(D.w), E.xyz, smoothstep(0, 0.55, t))); return c.mul(mix(vec3(AIR.lit), vec3(1), varying(smoothstep(1, 1.3, D.w)))); },
    { cut: () => { const n = sin(ringAt.x.mul(3.1).add(ringAt.y.mul(2.3)).add(seedV)).mul(0.2).add(sin(ringAt.y.mul(6.1).sub(ringAt.x.mul(4.7)).add(seedV.mul(2))).mul(0.14)).add(varying(select(Pt.z.lessThan(0.5), float(0.95), select(Pt.z.lessThan(1.5), float(0.72), float(0.1))))); return smoothstep(0, 0.05, n.sub(varying(smoothstep(0.08, 0.9, t)).mul(1.35))); } }); // (from the inside out, into long wisps)

  // earth thrown up: fourteen jets of clods. The clods of a jet leave together, each a little slower than the one before it: at first
  // they stand in line, a tongue of earth, then they come apart, fall in arcs and lie where they land. s: how high, p: how far out
  // (a share of s), q: how big a clod is (a share of s), B: which way the whole leans (straight up: evenly round)
  // (each clod is a crumb of its own: a block with its corners knocked about, or a sky full of them would be a sky full of diamonds)
  N('crown', 128, m => {
    const rnd = (n => () => { n = (n * 16807) % 2147483647; return n / 2147483647; })(41), F = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
    for (let i = 0; i < 14; i++) for (let k = 0; k < 8; k++) {
      const b = [0, 1, 2].map(() => 0.44 + rnd() * 0.3), P = [...Array(8)].map((_, v) => { const q = 0.62 + rnd() * 0.62; return [0, 1, 2].map(c => ((v >> c & 1) * 2 - 1) * b[c] * q + (rnd() - 0.5) * 0.3); });
      for (const f of F) m.quad(...f.map(v => [P[v], [i, k / 7, i * 8 + k, 0]]));
    }
  },
    () => {
      const i = Pt.x, u = Pt.y, h = hash(i.add(1)), h2 = hash(i.mul(2.3).add(5)), h3 = hash(Pt.z.mul(1.37).add(9)), a = i.div(14).mul(TAU).add(h.mul(0.7)).add(seed.mul(TAU)), H = C.x.mul(mix(float(0.4), float(1.1), h2)), s = mix(float(0.26), float(1), u).mul(mix(float(0.86), float(1.1), h3)).toVar();
      const tp = B.w.mul(0.4).toVar(), v0 = H.mul(2).div(tp).mul(s), g = H.mul(2).div(tp.mul(tp)), ta = min(age, tp.mul(s).mul(2)).toVar(), y = v0.mul(ta).sub(g.mul(ta).mul(ta).mul(0.5)), run = C.x.mul(C.y).mul(mix(float(0.55), float(1.25), h)).div(tp.mul(2)).mul(s);
      const way = vec3(cos(a), 0, sin(a)).mul(run).add(vec3(B.x, 0, B.z).mul(C.x).mul(s).mul(0.6).div(tp)).toVar(), w = normalize(way.add(vec3(0, v0.sub(g.mul(ta)).add(0.001), 0))).toVar(), ax = across(w).toVar(), ay = cross(w, ax), spin = age.mul(mix(float(-7), float(7), h3)).add(h3.mul(9)), c = cos(spin), sn = sin(spin);
      const sz = C.x.mul(C.z).mul(mix(float(0.5), float(1.15), hash(Pt.z.mul(2.9).add(3)))).mul(u.mul(-0.5).add(1.15)).mul(smoothstep(0, 0.05, t).mul(0.6).add(0.4)).mul(float(1).sub(smoothstep(0.86, 1, t))), long = exp(age.mul(-9)).mul(s).mul(5).add(1);
      return A.xyz.add(way.mul(ta.add(0.03))).add(vec3(0, max(y, 0), 0)).add(ax.mul(q3.x.mul(c).sub(q3.z.mul(sn))).add(ay.mul(q3.x.mul(sn).add(q3.z.mul(c)))).mul(sz)).add(w.mul(q3.y).mul(sz).mul(long));
    }, () => { const n = hash(Pt.z.mul(3.7).add(2)); return matter(mix(D.xyz, E.xyz, n), vec4(vec3(2.1, 0.85, 0.22), D.w.sub(1).max(0).mul(exp(age.mul(-11))).mul(Pt.y).clamp(0, 1))); }, { lit: true });

  // splinters: real throws, one hop where they land, then they lie and sink. s: how big, p: the cone's cosine, q: how fast, r: the
  // ground's height; seed as ever. Three kinds take turns: a long one, a flat flake and a lump
  const CHIPS = [[[0.05, 1.7, 0], [0.32, -0.95, 0.12], [-0.3, -0.8, 0.2], [-0.02, -1.05, -0.27]], [[0.15, 1.05, 0.1], [0.95, -0.4, 0.16], [-0.8, -0.6, 0.12], [0.08, -0.1, -0.24]], [[0.1, 0.9, 0.05], [0.78, -0.45, 0.25], [-0.6, -0.4, 0.6], [-0.15, -0.62, -0.72]]];
  N('shard', 224, m => { for (let i = 0; i < 9; i++) { const v = CHIPS[i % 3].map(p => [p, [i, 0, 0, 0]]); m.tri(v[0], v[2], v[1]); m.tri(v[0], v[3], v[2]); m.tri(v[0], v[1], v[3]); m.tri(v[1], v[2], v[3]); } },
    () => {
      const i = Pt.x, G = 78, h = hash(i.mul(1.9).add(4)), h2 = hash(i.mul(5.3).add(8)), way = fan(i, C.y).toVar(), v = way.mul(C.z).mul(mix(float(0.35), float(1), h)).toVar(), from = way.mul(C.x).mul(h2.mul(2.6).add(0.9)), h0 = max(A.y.add(from.y).sub(C.w), 0);
      const t1 = v.y.add(sqrt(v.y.mul(v.y).add(h0.mul(2 * G)))).div(G).toVar(), v2 = abs(v.y).mul(0.32), t2 = v2.mul(2 / G), ta = min(age, t1), tb = clamp(age.sub(t1), 0, t2).toVar(), flat = ta.add(tb.mul(0.45));
      const y = select(age.lessThan(t1), h0.add(v.y.mul(ta)).sub(ta.mul(ta).mul(G / 2)), v2.mul(tb).sub(tb.mul(tb).mul(G / 2)));
      const turn = flat.mul(mix(float(9), float(26), h2)).add(h.mul(TAU)), ax = normalize(vec3(h.sub(0.5), h2.sub(0.3), hash(i.add(11)).sub(0.5))), c = cos(turn), s = sin(turn), p = q3, sz = C.x.mul(mix(float(0.45), float(1.15), h2)).mul(float(1).sub(smoothstep(0.82, 1, t)));
      const r = p.mul(c).add(cross(ax, p).mul(s)).add(ax.mul(dot(ax, p).mul(float(1).sub(c))));
      return vec3(A.x.add(from.x).add(v.x.mul(flat)), C.w.add(max(y, 0)), A.z.add(from.z).add(v.z.mul(flat))).add(r.mul(sz));
    }, () => { const g = hash(Pt.x.mul(2.9).add(6)); return matter(mix(D.xyz, E.xyz, g), vec4(vec3(2.4, 1.15, 0.35), D.w.sub(1).max(0).mul(exp(age.mul(-5))).clamp(0, 1))); }, { lit: true });

  // a ray: a white core in a coloured rim, two threads wound round it that open as it dies. s: its half width, p: how long,
  // q: turns of the thread a px
  N('beam', 96, m => {
    for (const sh of [0, 1]) m.tube(1, 6, (u, j) => { const [x, y] = cs(j, 6); return [[x, y, u], [0, 0, 0, sh]]; });
    for (const k of [1, 2]) m.tube(44, 3, (u, j) => { const [x, y] = cs(j, 3); return [[x, y, u / 44], [k, 0, 0, 0]]; });
  }, () => {
    const L = C.y, u = q3.z, on = smoothstep(0, 0.05, t), P = A.xyz.add(B.xyz.mul(u.mul(L))).toVar(), body = line(C.x.mul(on).mul(pow(max(inv, 0.0001), 1.5)).mul(sin(u.mul(L).mul(0.35).sub(age.mul(70))).mul(0.12).add(1)), P).mul(Pt.w.mul(0.85).add(1));
    const a = u.mul(L).mul(C.z).mul(TAU).add(Pt.x.mul(Math.PI)).add(age.mul(22)), R = C.x.mul(t.mul(3.4).add(1.7)).mul(smoothstep(0, 0.06, u)).mul(on), thr = fine(C.x.mul(0.34).mul(on).mul(pow(max(inv, 0.0001), 0.8)), P), up = Sx.mul(cos(a)).add(Sy.mul(sin(a)));
    const core = Sx.mul(q3.x).add(Sy.mul(q3.y)).mul(body), wound = up.mul(R.add(q3.x.mul(thr))).add(B.xyz.mul(q3.y).mul(thr).mul(1.6));
    return P.add(select(Pt.x.lessThan(0.5), core, wound));
  }, () => { const c = varying(mix(D.xyz.mul(D.w), E.xyz, smoothstep(0.2, 0.9, t))), r = varying(E.xyz.mul(1.15)); return mix(c, r, varying(max(Pt.w, min(Pt.x, 1)))); }, { shell: Pt.w });

  // lightning, stepping from joint to joint, with three branches; it strikes again twice, each time by another way. s: its half
  // width, p: how long, q: how far it strays (px)
  N('bolt', 72, m => { for (const sh of [0, 1]) { m.tube(30, 3, (u, j) => { const [x, y] = cs(j, 3); return [[x, y, u], [0, u / 30, 0, sh]]; }); for (const b of [1, 2, 3]) m.tube(5, 3, (u, j) => { const [x, y] = cs(j, 3); return [[x, y, u], [b, u / 5, 0, sh]]; }); } },
    () => {
      const go = floor(t.mul(2.999)), sd = seed.add(go.mul(0.37)).toVar(), L = C.y, b = Pt.x, main = b.lessThan(0.5), knot = b.mul(9).sub(3);
      const stray = (j, s2) => vec2(hashAt(j.add(1.3), s2), hashAt(j.add(7.7), s2)).sub(0.5).mul(2);
      const on = j => { const f = j.div(30), w = sqrt(max(sin(f.mul(Math.PI)), 0)), k = j.div(4), k0 = floor(k), o = mix(stray(k0, sd), stray(k0.add(1), sd), k.sub(k0)).mul(C.z).mul(w).add(stray(j.add(50), sd).mul(min(C.z.mul(0.3), 3.2)).mul(min(float(1).sub(f).mul(12), 1)).mul(min(f.mul(12), 1))); return B.xyz.mul(f.mul(L)).add(Sx.mul(o.x)).add(Sy.mul(o.y)); };
      const way = normalize(B.xyz.add(Sx.mul(hashAt(b.add(21), sd).sub(0.5).mul(2.6))).add(Sy.mul(hashAt(b.add(33), sd).sub(0.5).mul(2.6)))), o2 = stray(q3.z.add(b.mul(9)), sd).mul(C.z).mul(0.5).mul(min(q3.z, 1));
      const at = select(main, on(q3.z), on(knot).add(way.mul(q3.z.mul(L).mul(0.055))).add(Sx.mul(o2.x)).add(Sy.mul(o2.y)));
      const beat = fract(t.mul(2.999)), thin = select(main, float(1).sub(smoothstep(0.7, 1, abs(Pt.y.sub(0.5).mul(2))).mul(0.6)), float(1).sub(Pt.y).mul(0.6)), r0 = C.x.mul(thin).mul(float(1).sub(beat.mul(0.75))).mul(float(1).sub(go.mul(0.22))), P = A.xyz.add(at), r = select(main, line(r0, P, 0.75), fine(r0, P)).mul(Pt.w.mul(1.1).add(1));
      return P.add(Sx.mul(q3.x).add(Sy.mul(q3.y)).mul(r));
    }, () => mix(varying(D.xyz.mul(D.w)), varying(E.xyz.mul(1.1)), varying(Pt.w)), { shell: Pt.w });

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

  // the wind-up: slivers drawn in from all round, faster and faster, into a core that swells until the shot goes. s: how wide they
  // come from, p: how big the core gets
  N('charge', 96, m => {
    for (let i = 0; i < 14; i++) m.tube(1, 3, (u, j) => { const [x, y] = u ? [0, 0] : cs(j, 3); return [[x, y, u], [i, 0, 0, 0]]; });
    const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position; for (const sh of [0, 1]) for (let f = 0; f < p.count; f += 3) m.tri(...[0, 1, 2].map(k => [[p.getX(f + k), p.getY(f + k), p.getZ(f + k)], [-1, 0, 0, sh]]));
  }, () => {
    const i = Pt.x, h = hash(i.add(1)), z = hash(i.mul(2.7).add(4)).mul(2).sub(1), a = i.mul(2.39996).add(seed.mul(TAU)), q = sqrt(max(float(1).sub(z.mul(z)), 0)), late = h.mul(0.45), k = clamp(t.sub(late).div(float(1).sub(late).mul(0.92)), 0, 1).toVar();
    const w = vec3(cos(a.add(k.mul(1.5))).mul(q), z, sin(a.add(k.mul(1.5))).mul(q)), ax = across(w), ay = cross(w, ax), r = C.x.mul(float(1).sub(k.mul(k))), sl = C.x.mul(k.mul(0.42).add(0.08)).mul(smoothstep(0, 0.15, k)), f = C.x.mul(0.05).mul(smoothstep(0, 0.2, k)).mul(float(1).sub(smoothstep(0.92, 1, k)));
    const core = q3.mul(C.y).mul(t.mul(t).mul(0.85).add(0.15)).mul(sin(age.mul(60)).mul(0.08).add(1)).mul(Pt.w.mul(0.4).add(1));
    return A.xyz.add(select(i.lessThan(-0.5), core, w.mul(r.add(q3.z.mul(sl))).add(ax.mul(q3.x).add(ay.mul(q3.y)).mul(f))));
  }, () => { const c = varying(mix(E.xyz, D.xyz.mul(D.w), smoothstep(0, 0.8, t))), r = varying(E.xyz); return mix(c, r, varying(Pt.w)); }, { shell: Pt.w });

  // fire out of a heavy muzzle: one long tongue ahead, four short ones thrown back to the sides by the muzzle brake. s: how long,
  // p: how fat, q: how long the side ones are (a share; 0 none)
  N('jet', 128, m => { for (let i = 0; i < 5; i++) for (const sh of [0, 1]) m.tube(3, 5, (u, j) => { const r = [0.34, 1, 0.62, 0][u], [x, y] = cs(j, 5, r); return [[x, y, [0, 0.24, 0.6, 1][u]], [i, 0, 0, sh]]; }); },
    () => {
      const i = Pt.x, main = i.lessThan(0.5), a = i.mul(Math.PI / 2).add(seed.mul(0.6)), w = select(main, B.xyz, normalize(Sx.mul(cos(a)).add(Sy.mul(sin(a).mul(0.45))).add(B.xyz.mul(-0.18)))).toVar(), ax = across(w).toVar(), ay = cross(w, ax);
      const len = C.x.mul(select(main, float(1), C.z.mul(mix(float(0.75), float(1.15), hash(i.add(5)))))), g = smoothstep(0, 0.18, t), l = len.mul(g), from = len.mul(smoothstep(0.35, 1, t)).mul(0.9), f = C.x.mul(C.y).mul(select(main, float(1), C.z.mul(1.25))).mul(pow(max(inv, 0.0001), 0.8)).mul(g);
      const wob = sin(q3.z.mul(9).add(seed.mul(30)).sub(age.mul(90))).mul(0.12).add(1), r = f.mul(wob).add(Pt.w.mul(f).mul(0.42));
      return A.xyz.add(w.mul(from.add(q3.z.mul(max(l.sub(from), 0).add(Pt.w.mul(f)))).sub(Pt.w.mul(f).mul(0.3)))).add(ax.mul(q3.x).add(ay.mul(q3.y)).mul(r));
    }, () => { const c = varying(mix(D.xyz.mul(D.w), E.xyz, max(smoothstep(0.25, 0.9, t), smoothstep(0.35, 1.1, q3.z)))), r = varying(E.xyz); return mix(c, r, varying(Pt.w)); }, { shell: Pt.w });

  const all = Object.values(S), band = new Bands(scene, 32);
  return Object.assign(S, {
    band, LONG,
    step(dt) { Shape.now += dt; CLOCK.value = Shape.now; for (const s of all) s.step(); },
    clear() { for (const s of all) s.clear(); band.begin(); band.end(); },
    get now() { return Shape.now; },
    stats() { const o = {}; for (const k in S) if ((S[k] instanceof Shape || k === 'band') && S[k].n) o[k] = S[k].n; return o; }
  });
}
