// Lanefront "next" renderer: the low-poly model kit.
// Every unit, building and piece of scenery is built here from simple solids (boxes, tapered boxes, prisms, cylinders, balls)
// into ONE geometry with three attributes the rig material reads (rig.js):
//   position  model space, metres-ish (1 = one sim pixel), +X is the model's front, +Y up
//   vcol      rgb albedo (linear) + flags in .w (F.TEAM takes the team colour, F.GLOW glows, F.METAL is metal)
//   rig       pivot xyz + motion code in .w (M.* + 16 * sub): which part of the model moves and how (legs, turret, rotor...)
// Faces get a small random shade each (a hand-painted look) and models can bake a little contact shade near the ground.
import * as THREE from 'three/webgpu';

export const F = { TEAM: 1, GLOW: 2, METAL: 4, FEET: 16 }; // (8: a texture's team cloth, blds.js; FEET: the team disc round a unit's feet, gone once it dies)
export const M = { STATIC: 0, LEG: 1, ARM: 2, WEAPON: 3, TURRET: 4, BARREL: 5, ROTOR: 6, PROP: 7, SWAY: 8, HLEG: 9, CLOTH: 10, WLEG: 11, SPIN: 12 };

const _c = new THREE.Color(), colCache = new Map();
// colour as linear rgb from '#rrggbb' (sRGB) or [r, g, b] (already linear)
export function col(v) {
  if (Array.isArray(v)) return v;
  let c = colCache.get(v);
  if (!c) { _c.set(v); c = [_c.r, _c.g, _c.b]; colCache.set(v, c); }
  return c;
}
export const mixc = (a, b, t) => { const A = col(a), B = col(b); return [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]; };
export const shade = (a, k) => { const A = col(a); return [A[0] * k, A[1] * k, A[2] * k]; };
export function rng(seed) { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return (s % 1000003) / 1000003; }; }
export function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

const _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _e = new THREE.Euler();
const sstep = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);

// a frustum: bottom w0 x d0, top w1 x d1 (centred, or shifted by sx/sz), height h, bottom at y = 0
function frustum(w0, d0, w1, d1, h, sx = 0, sz = 0) {
  const a = w0 / 2, b = d0 / 2, c = w1 / 2, d = d1 / 2;
  const B = [[-a, 0, -b], [a, 0, -b], [a, 0, b], [-a, 0, b]], T = [[-c + sx, h, -d + sz], [c + sx, h, -d + sz], [c + sx, h, d + sz], [-c + sx, h, d + sz]];
  const P = [];
  const quad = (p, q, r, s) => { P.push(...p, ...q, ...r, ...p, ...r, ...s); };
  quad(B[0], B[1], B[2], B[3]); // bottom (faces down)
  quad(T[3], T[2], T[1], T[0]); // top
  quad(B[0], T[0], T[1], B[1]); // -z side
  quad(B[1], T[1], T[2], B[2]); // +x
  quad(B[2], T[2], T[3], B[3]); // +z
  quad(B[3], T[3], T[0], B[0]); // -x
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); return g;
}
// a triangular prism lying along x (a gable roof): base d deep, h high, w long; bottom at y = 0
function prism(w, h, d, over = 0) {
  const a = w / 2, b = d / 2, o = over;
  const P = [];
  const tri = (p, q, r) => P.push(...p, ...q, ...r), quad = (p, q, r, s) => { tri(p, q, r); tri(p, r, s); };
  quad([-a, 0, b], [a, 0, b], [a + o, h, 0], [-a - o, h, 0]); // +z slope
  quad([a, 0, -b], [-a, 0, -b], [-a - o, h, 0], [a + o, h, 0]); // -z slope
  tri([a, 0, b], [a, 0, -b], [a + o, h, 0]); // gable ends
  tri([-a, 0, -b], [-a, 0, b], [-a - o, h, 0]);
  quad([-a, 0, -b], [a, 0, -b], [a, 0, b], [-a, 0, b]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); return g;
}

export class Kit {
  constructor(seed = 1, opt = {}) {
    this.P = []; this.C = []; this.R = [];
    this.m = new THREE.Matrix4(); this.stack = [];
    this.rig = [0, 0, 0, 0];
    this.rand = rng(seed);
    this.jit = opt.jit != null ? opt.jit : 0.06;
  }
  r(a = 0, b = 1) { return a + (b - a) * this.rand(); }
  push() { this.stack.push([this.m.clone(), this.rig.slice()]); return this; }
  pop() { const [m, r] = this.stack.pop(); this.m.copy(m); this.rig = r; return this; }
  at(x, y = 0, z = 0) { this.m.multiply(_m.makeTranslation(x, y, z)); return this; }
  rot(x = 0, y = 0, z = 0) { this.m.multiply(_m.makeRotationFromEuler(_e.set(x, y, z, 'YXZ'))); return this; }
  sc(x, y = x, z = x) { this.m.multiply(_m.makeScale(x, y, z)); return this; }
  // following solids move as one part about the pivot (x, y, z) in the current frame
  part(type, x = 0, y = 0, z = 0, sub = 0) { _v.set(x, y, z).applyMatrix4(this.m); this.rig = [_v.x, _v.y, _v.z, type + 16 * sub]; return this; }
  still() { this.rig = [0, 0, 0, 0]; return this; }
  // append a three geometry, transformed by the current frame (and o: {rx, ry, rz} about its own anchor first)
  add(geo, color, flags = 0, o = null, jit = this.jit) {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (o && (o.rx || o.ry || o.rz)) g.applyMatrix4(_m.makeRotationFromEuler(_e.set(o.rx || 0, o.ry || 0, o.rz || 0, 'YXZ')));
    if (o && o.at) g.translate(o.at[0], o.at[1], o.at[2]);
    const p = g.attributes.position, n = p.count, c = col(color), m = this.m, start = this.P.length;
    let k = 1;
    for (let i = 0; i < n; i++) {
      if (i % 6 === 0) k = 1 + (this.rand() - 0.5) * 2 * jit;
      _v.fromBufferAttribute(p, i).applyMatrix4(m);
      this.P.push(_v.x, _v.y, _v.z);
      this.C.push(c[0] * k, c[1] * k, c[2] * k, flags);
      this.R.push(this.rig[0], this.rig[1], this.rig[2], this.rig[3]);
    }
    if (m.determinant() < 0) { // a mirrored frame turns the faces inside out: swap two corners of each triangle back
      const P = this.P;
      for (let t = start; t < P.length; t += 9) for (let j = 0; j < 3; j++) { const a = P[t + 3 + j]; P[t + 3 + j] = P[t + 6 + j]; P[t + 6 + j] = a; }
    }
    return this;
  }
  // ---- solids (bottom-centre at x, y, z unless said otherwise)
  box(w, h, d, x = 0, y = 0, z = 0, c = '#888', f = 0, o) { const g = new THREE.BoxGeometry(w, h, d); g.translate(0, h / 2, 0); return this._put(g, x, y, z, c, f, o); }
  // tapered box: bottom w0 x d0, top w1 x d1 (sx/sz shift the top)
  tbox(w0, d0, w1, d1, h, x = 0, y = 0, z = 0, c = '#888', f = 0, o, sx = 0, sz = 0) { return this._put(frustum(w0, d0, w1, d1, h, sx, sz), x, y, z, c, f, o); }
  cyl(r0, r1, h, x = 0, y = 0, z = 0, c = '#888', seg = 8, f = 0, o) { const g = new THREE.CylinderGeometry(r1, r0, h, seg, 1); g.translate(0, h / 2, 0); return this._put(g, x, y, z, c, f, o); }
  cone(r, h, x = 0, y = 0, z = 0, c = '#888', seg = 8, f = 0, o) { const g = new THREE.ConeGeometry(r, h, seg, 1); g.translate(0, h / 2, 0); return this._put(g, x, y, z, c, f, o); }
  // ball centred at (x, y, z); sy squashes it
  ball(r, x = 0, y = 0, z = 0, c = '#888', detail = 0, f = 0, o, sy = 1) { const g = new THREE.IcosahedronGeometry(r, detail); if (sy !== 1) g.scale(1, sy, 1); return this._put(g, x, y, z, c, f, o); }
  // low dome (half ball) on y
  dome(r, h, x = 0, y = 0, z = 0, c = '#888', seg = 8, f = 0, o) { const g = new THREE.SphereGeometry(r, seg, 3, 0, Math.PI * 2, 0, Math.PI / 2); g.scale(1, h / r, 1); return this._put(g, x, y, z, c, f, o); }
  gable(w, h, d, x = 0, y = 0, z = 0, c = '#888', f = 0, o, over = 0) { return this._put(prism(w, h, d, over), x, y, z, c, f, o); }
  // hip roof: a frustum to a ridge of length w - d (or a point)
  hip(w, h, d, x = 0, y = 0, z = 0, c = '#888', f = 0, o) { const r = Math.max(0.01, w - d); return this._put(frustum(w, d, r, 0.01, h), x, y, z, c, f, o); }
  pyr(w, h, d, x = 0, y = 0, z = 0, c = '#888', f = 0, o) { return this._put(frustum(w, d, 0.01, 0.01, h), x, y, z, c, f, o); }
  torus(R, r, x = 0, y = 0, z = 0, c = '#888', seg = 10, f = 0, o) { const g = new THREE.TorusGeometry(R, r, 4, seg); g.rotateX(Math.PI / 2); return this._put(g, x, y, z, c, f, o); }
  // a flat plate on the ground (w along x, d along z), t thick
  plate(w, d, t, x = 0, y = 0, z = 0, c = '#888', f = 0, o) { return this.box(w, t, d, x, y, z, c, f, o); }
  // a beam between two points with a square section s (a pole, a pipe, a strut)
  beam(a, b, s, c = '#888', f = 0, round = 0) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1e-3;
    const g = round ? new THREE.CylinderGeometry(s / 2, s / 2, L, round, 1) : new THREE.BoxGeometry(s, L, s);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / L, dy / L, dz / L));
    g.applyQuaternion(q); g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    return this.add(g, c, f);
  }
  _put(g, x, y, z, c, f, o) { if (o && (o.rx || o.ry || o.rz)) g.applyMatrix4(_m.makeRotationFromEuler(_e.set(o.rx || 0, o.ry || 0, o.rz || 0, 'YXZ'))); g.translate(x, y, z); return this.add(g, c, f); }
  // ---- finish: one geometry. ao > 0 shades the faces near the ground (up to ao high) a little darker
  geometry(ao = 0, aoK = 0.38) {
    const n = this.P.length / 3, pos = new Float32Array(this.P), C = new Float32Array(this.C), R = new Float32Array(this.R);
    let top = 0;
    for (let i = 0; i < n; i++) { const y = pos[i * 3 + 1]; if (y > top) top = y; if (ao > 0) { const k = 1 - aoK + aoK * sstep(y / ao); C[i * 4] *= k; C[i * 4 + 1] *= k; C[i * 4 + 2] *= k; } }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('vcol', new THREE.BufferAttribute(C, 4));
    g.setAttribute('rig', new THREE.BufferAttribute(R, 4));
    g.computeBoundingSphere(); g.userData.top = top; g.userData.tris = n / 3;
    return g;
  }
}

// ---------------------------------------------------------------- the world's shared swatches (sRGB)
// Every Age and every race draws from the same stone, timber, iron and cloth, so the whole world reads as one place (GEP
// 2026-12-18: the races "live in the same world, and use the same resources"); what changes is the cut, the build and the accents.
export const P = {
  stone: '#b3a993', stoneD: '#857b69', stoneL: '#d2c8b1', cobble: '#9a917f',
  dark: '#4f5250', darkL: '#676a66', darkD: '#353836', slab: '#5d625c',
  timber: '#6b4a30', timberD: '#4f3522', plank: '#9a7652', plankL: '#b89466',
  plaster: '#e8dcc2', plasterD: '#d2c4a5', thatch: '#c8a659', thatchD: '#a88a45',
  roof: '#b4553a', roofO: '#c86f3e', roofD: '#8e3e2b', slate: '#5c6672', slateD: '#434b55',
  brick: '#a85a3d', brickD: '#80412d', whitewash: '#efe7d6',
  earth: '#7d6448', earthD: '#5e4a35', sod: '#6f8a3c', sand: '#cdb78a',
  iron: '#4d5157', ironD: '#33363b', steel: '#868d94', steelL: '#a9b0b6', rust: '#8a4f30',
  brass: '#b88d3f', gold: '#ddb04a', bronze: '#9c6b3a',
  leather: '#7c5435', leatherD: '#5a3c26', linen: '#dccfb2', cloth: '#a33a2e', clothD: '#6e2a22', rope: '#b39a6c',
  concrete: '#aaa79e', concreteD: '#8b8981', concreteL: '#c4c1b6',
  olive: '#626a3e', oliveD: '#4a5130', khaki: '#ad9f72', sandbag: '#bba981', canvas: '#b9ab83',
  grey: '#949a9e', panel: '#cfd2d1', panelD: '#a4a9aa', tan: '#c6b189', tanD: '#a38f6a', glass: '#27323d',
  bone: '#e3d8be', boneD: '#bdb090', skin: '#d8a47c', skinD: '#a8714f', hair: '#4a3324',
  leaf: '#5f8b3b', leafL: '#7aa648', leafD: '#41702f', pine: '#3d6c3c', pineD: '#2c5432', bark: '#5c4231', barkL: '#7a5b42',
  ember: '#ff6a2a', amber: '#ffb54a', cyan: '#71e2ff', violet: '#b98cff', green: '#9cff6a', red: '#ff3b2a', holy: '#ffd98a'
};
