// Empires Front 3D view: water thrown into the air (GEP 2026-12-26: "big water columns ... from explosions").
// Everything is made of lumps of froth and drops: a blast under the surface throws up a jet and a crown round it, a wader's legs a few, a
// ship's bow a sheet of them. A lump is written once, when it is thrown: from where, how fast, how much the air slows it. The graphics
// card works out from the clock where it is now, how far it is torn to shreds, and which way each of its pixels faces. So the processor
// has nothing to do from frame to frame but to let go of those that are down again.
// They are solid things to the renderer: the sun lights them, they throw shadows on the water and stand mirrored in it.
import * as THREE from 'three/webgpu';
import { Fn, abs, attribute, cameraProjectionMatrix, cameraViewMatrix, clamp, cos, dot, exp, float, floor, length, max, min, mix, mod, normalize, positionGeometry, positionWorld, renderGroup, select, sin, smoothstep, sqrt, texture, uniform, uniformArray, varyingProperty, vec2, vec3, vec4 } from 'three/tsl';
import { behind, fogHere } from './frame.js';
import { LitMaterial, skyLight } from './light.js';
import { sightAt } from './rig.js';
import { SUN } from './sky.js';
import { waterTex } from './water.js';
import { rng } from './kit.js';

const all = (v, t) => uniform(v, t).setGroup(renderGroup), TAU = 6.28318;
export const G = 118; // how fast what is thrown up comes down again (px/s²)
const T = all(0);
// the froth of each land's water, and what shines through where it is thin
export const WATERS = ['sea', 'human', 'elf', 'dwarf', 'orc'], FROTH = { sea: ['#eef3f3', '#7fb9bd'], human: ['#d9d3bf', '#8c8a68'], elf: ['#e6f4ea', '#74c2a4'], dwarf: ['#e9f1f6', '#83b0c4'], orc: ['#a89f7e', '#5e5836'] };
const white = uniformArray(WATERS.map(k => new THREE.Color(FROTH[k][0]))), thinC = uniformArray(WATERS.map(k => new THREE.Color(FROTH[k][1])));

// ---------------------------------------------------------------- a lump of froth
// Four of them on one picture: a heap of bubbles and drops, big ones in the middle, small ones flung off its rim. r: how deep inside a
// drop a spot lies (1 its middle, 0 outside), g b: which way the drop faces there, a: how open it lies (dark in the clefts between two)
const CELL = 128;
function frothTexture() {
  const R = rng(3307), S = CELL * 2, d = new Uint8Array(S * S * 4), H = new Float32Array(CELL * CELL);
  for (let v = 0; v < 4; v++) {
    const balls = [], put = (far, r0, r1, z) => { const a = R() * TAU, q = far * Math.sqrt(R()), r = r0 + (r1 - r0) * R(); balls.push([Math.cos(a) * q, Math.sin(a) * q, r, z * (1 - q)]); };
    for (let i = 0; i < 9; i++) put(0.34, 0.24, 0.36, 0.3); for (let i = 0; i < 26; i++) put(0.62, 0.11, 0.2, 0.34); for (let i = 0; i < 64; i++) put(0.86, 0.035, 0.1, 0.3);
    for (let j = 0; j < CELL; j++) for (let i = 0; i < CELL; i++) {
      const x = (i + 0.5) / CELL * 2 - 1, y = (j + 0.5) / CELL * 2 - 1; let top = -1, nx = 0, ny = 0, deep = 0;
      for (const [bx, by, r, z] of balls) { const dx = x - bx, dy = y - by, q = dx * dx + dy * dy; if (q >= r * r) continue; const h = z + Math.sqrt(r * r - q); if (h > top) { top = h; nx = dx / r; ny = dy / r; } deep = Math.max(deep, 1 - Math.sqrt(q) / r); }
      const k = ((j + (v >> 1) * CELL) * S + i + (v & 1) * CELL) * 4; H[j * CELL + i] = Math.max(0, top); d[k] = 255 * deep; d[k + 1] = 127.5 + 127 * nx; d[k + 2] = 127.5 + 127 * ny;
    }
    for (let j = 0; j < CELL; j++) for (let i = 0; i < CELL; i++) { // (open: against the mean height round about)
      let m = 0, n = 0; for (let q = -9; q <= 9; q += 3) for (let p = -9; p <= 9; p += 3) { const a = i + p, b = j + q; n++; if (a >= 0 && b >= 0 && a < CELL && b < CELL) m += H[b * CELL + a]; }
      d[((j + (v >> 1) * CELL) * S + i + (v & 1) * CELL) * 4 + 3] = 255 * Math.max(0, Math.min(1, 0.62 + (H[j * CELL + i] - m / n) * 3.2));
    }
  }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}

// lA: where from, when · lB: how fast (vx, vy, vz), how big · lC: which water, a number of its own, how long it flies, how much it swells ·
// lD: how much the air slows it (1/s), how fast it is torn, how long it is drawn out along its way, which way out of the heap it lies
const NAMES = ['lA', 'lB', 'lC', 'lD'], N = 16;
function lumpMaterial() {
  const m = new LitMaterial({ roughness: 0.6, side: THREE.DoubleSide }), [A, B, C, D] = NAMES.map(k => attribute(k, 'vec4')), q = positionGeometry, vQ = varyingProperty('vec4', 'vLpQ'), vK = varyingProperty('vec4', 'vLpK'), vX = varyingProperty('vec4', 'vLpX'), vO = varyingProperty('vec3', 'vLpO');
  const E = cameraViewMatrix, right = vec3(E.element(0).x, E.element(1).x, E.element(2).x), up = vec3(E.element(0).y, E.element(1).y, E.element(2).y), back = vec3(E.element(0).z, E.element(1).z, E.element(2).z);
  m.positionNode = Fn(() => {
    const t = max(T.sub(A.w), 0).toVar(), n = clamp(t.div(C.z), 0, 1).toVar(), c = D.x, e = exp(c.mul(t).negate()).toVar(), gc = float(G).div(c);
    const p = A.xyz.add(vec3(B.x, B.y.add(gc), B.z).mul(e.oneMinus().div(c))).sub(vec3(0, gc.mul(t), 0)).toVar(), v = vec3(B.x, B.y.add(gc), B.z).mul(e).sub(vec3(0, gc, 0)).toVar();
    // a card turned to the eye, its long side along the way it flies as the eye sees it
    const w = vec2(dot(v, right), dot(v, up)), sp = max(length(w), 0.01), a0 = C.y.mul(1.7), y = normalize(mix(vec2(sin(a0), cos(a0)), w.div(sp), smoothstep(10, 45, sp))).toVar(), x = vec2(y.y, y.x.negate()), long = clamp(sp.mul(0.012), 0, 1).mul(D.z).add(1);
    const size = B.w.mul(mix(float(0.5), C.w, smoothstep(0, 0.4, n))).mul(smoothstep(-0.02, 0.05, t)).mul(smoothstep(1, 0.9, n)).mul(select(T.greaterThan(A.w), float(1), float(0))).toVar();
    vQ.assign(vec4(q.xy.mul(2), C.y, n)); vK.assign(vec4(D.y, C.x, size, 0)); vX.assign(vec4(x, y)); vO.assign(vec3(cos(D.w), 0.45, sin(D.w)));
    const o = x.mul(q.x.mul(2)).mul(size).div(sqrt(long)).add(y.mul(q.y.mul(2)).mul(size).mul(long));
    return p.add(right.mul(o.x)).add(up.mul(o.y));
  })();
  const froth = texture(frothTexture()), p = vQ.xy, cell = vec2(mod(floor(vQ.z), 2), mod(floor(vQ.z.mul(0.5)), 2)), f = froth.sample(p.mul(0.25).add(0.25).add(cell.mul(0.5))).toVar();
  // it goes to shreds: every drop shrinks to its middle
  const torn = clamp(vQ.w.mul(vK.x), 0, 0.92).toVar(), left = f.r.sub(torn).toVar();
  m.opacityNode = left.mul(6); m.alphaTest = 0.3; m.holes = true;
  // which way it faces: the drop, the lump it is on, and the side of the whole heap that one lies on; light goes some way round froth
  m.normalNode = Fn(() => {
    const d = f.gb.sub(0.5).mul(2).div(torn.oneMinus()), b = d.mul(0.62).add(p.mul(0.45)), z = sqrt(max(dot(d, d).oneMinus(), 0.04)).mul(0.62).add(0.3), s = vX.xy.mul(b.x).add(vX.zw.mul(b.y));
    const w = normalize(right.mul(s.x).add(up.mul(s.y)).add(back.mul(z))).add(vO.mul(0.6)).add(SUN.dir.mul(0.25)); return normalize(cameraViewMatrix.mul(vec4(w, 0)).xyz);
  })();
  const k = vK.y.add(0.5).toInt(), c = mix(thinC.element(k), white.element(k), smoothstep(0.02, 0.4, left.add(f.a.sub(0.5).mul(0.6)))).mul(f.a.mul(0.4).add(0.68)).toVar();
  // (sunlight wanders about in froth and comes out all over it, also where another lump stands in the sun's way)
  m.colorNode = c.mul(0.8); m.emissiveNode = c.mul(SUN.col).mul(SUN.flash).mul(max(SUN.dir.y, 0.2)).mul(0.3);
  return m;
}

// ---------------------------------------------------------------- mist
// The finest of it hangs in the air where the column stood, sinks and drifts off with the wind: soft patches, drawn over the picture like smoke.
// mA: where from, when · mB: how fast it moves, how big at its end · mC: which water, a number of its own, how long it lasts, how thick
function mistMaterial() {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false }), A = attribute('mA', 'vec4'), B = attribute('mB', 'vec4'), C = attribute('mC', 'vec4'), q = positionGeometry, vQ = varyingProperty('vec4', 'vMsQ'), vK = varyingProperty('vec3', 'vMsK'); m.fog = false;
  m.vertexNode = Fn(() => {
    const t = max(T.sub(A.w), 0).toVar(), n = clamp(t.div(C.z), 0, 1).toVar(), e = exp(t.mul(-0.9)).oneMinus().div(0.9), size = B.w.mul(mix(float(0.35), float(1), sqrt(n))), on = select(T.greaterThan(A.w), float(1), float(0));
    const O = cameraViewMatrix.mul(vec4(A.xyz.add(vec3(B.x, B.y, B.z).mul(e)).add(vec3(2.4, -4, -1.2).mul(t).mul(smoothstep(0, 1.2, t))), 1)).toVar();
    vQ.assign(vec4(q.xy.mul(2), C.y, O.z.negate())); vK.assign(vec3(C.x, C.w.mul(on).mul(smoothstep(0, 0.12, n)).mul(smoothstep(1, 0.25, n)), n)); O.xy.addAssign(q.xy.mul(2).mul(size)); return cameraProjectionMatrix.mul(O);
  })();
  const { webs } = waterTex(), p = vQ.xy, a = vQ.z, c = cos(a), s = sin(a), r = vec2(p.x.mul(c).add(p.y.mul(s)), p.y.mul(c).sub(p.x.mul(s))), lumps = texture(webs, r.mul(0.11).add(vec2(a.mul(0.7), a.mul(0.43)))).b;
  const thick = clamp(exp(dot(p, p).mul(-2.6)).sub(0.075).mul(lumps.sub(0.5).mul(vK.z.mul(3.5).add(2.2)).add(1).sub(vK.z.mul(0.35))), 0, 1).mul(vK.y).mul(clamp(behind().sub(vQ.w).div(7), 0, 1)); // (it thins out before what stands in it)
  m.colorNode = Fn(() => fogHere(white.element(vK.x.add(0.5).toInt()).mul(skyLight(vec3(0, 1, 0)).add(SUN.col.mul(max(SUN.dir.y, 0.2)).mul(0.75))).mul(SUN.flash)))(); m.opacityNode = thick.mul(sightAt(positionWorld)); return m;
}

export function createSpray(scene, o = {}) {
  const cap = 3000, buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * N), N), a = buf.array, end = new Float32Array(cap), floorAt = new Float32Array(cap), rip = o.rip, rnd = (x, y) => x + Math.random() * (y - x); buf.setUsage(THREE.StreamDrawUsage);
  const g = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(1, 1); g.setAttribute('position', quad.attributes.position); g.setAttribute('normal', quad.attributes.normal); g.setIndex(quad.index); NAMES.forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(buf, 4, i * 4)));
  g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const mesh = new THREE.Mesh(g, lumpMaterial()); mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; mesh.visible = false; scene.add(mesh);
  const mcap = 160, mb = new THREE.InstancedInterleavedBuffer(new Float32Array(mcap * 12), 12), ma = mb.array, mend = new Float32Array(mcap), mg = new THREE.InstancedBufferGeometry(); mb.setUsage(THREE.StreamDrawUsage); mg.setAttribute('position', quad.attributes.position); mg.setIndex(quad.index); ['mA', 'mB', 'mC'].forEach((k, i) => mg.setAttribute(k, new THREE.InterleavedBufferAttribute(mb, 4, i * 4)));
  mg.instanceCount = 0; mg.boundingSphere = g.boundingSphere; const mist = new THREE.Mesh(mg, mistMaterial()); mist.frustumCulled = false; mist.visible = false; mist.renderOrder = 4.5; scene.add(mist);
  let n = 0, clock = 0, dirty = false, mn = 0, mdirty = false;
  // when something thrown up at vy from h over the water is down again, the air slowing it (c)
  const down = (vy, h, c) => { const gc = G / c, y = t => h + (vy + gc) * (1 - Math.exp(-c * t)) / c - gc * t; let lo = Math.max(0, vy / G * 0.5), hi = 0.2; while (y(hi) > 0 && hi < 30) hi *= 1.6; for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (y(m) > 0) lo = m; else hi = m; } return hi; };
  const S = {
    get clock() { return clock; }, get count() { return n; }, share: 1, // (share: how much of it the graphics level wants)
    // one lump, thrown from (x, y, z) at (vx, vy, vz); w: which water (WATERS); floor: how high the water stands there. e: { c: how much the air
    // slows it, tear: how fast it goes to shreds, long: drawn out along its way, grow, wait, life: at most so long }
    lump(x, y, z, vx, vy, vz, size, w, floor, e = {}) {
      if (n >= cap) return; const c = e.c || 0.35, wait = e.wait || 0, t = Math.min(e.life || 99, down(vy, Math.max(0, y - floor) + size * 0.25, c)), k = n * N;
      a[k] = x; a[k + 1] = y; a[k + 2] = z; a[k + 3] = clock + wait; a[k + 4] = vx; a[k + 5] = vy; a[k + 6] = vz; a[k + 7] = size; a[k + 8] = w; a[k + 9] = Math.random() * 20; a[k + 10] = t; a[k + 11] = e.grow || 1.2; a[k + 12] = c; a[k + 13] = e.tear ?? 0.9; a[k + 14] = e.long ?? 0.8; a[k + 15] = e.side ?? Math.atan2(vz, vx);
      end[n] = clock + wait + t; floorAt[n++] = floor; dirty = true;
    },
    // a patch of mist, size across at its end, thick: 0 .. 1
    mist(x, y, z, vx, vy, vz, size, life, thick, w, wait = 0) {
      if (mn >= mcap) return; const k = mn * 12; ma[k] = x; ma[k + 1] = y; ma[k + 2] = z; ma[k + 3] = clock + wait; ma[k + 4] = vx; ma[k + 5] = vy; ma[k + 6] = vz; ma[k + 7] = size; ma[k + 8] = w; ma[k + 9] = Math.random() * 6.28; ma[k + 10] = life; ma[k + 11] = thick; mend[mn++] = clock + wait + life; mdirty = true;
    },
    // a blast of size k (1: a shell) in the water at (x, y, z), y the water's surface
    column(x, y, z, k, w = 0) {
      const H = 66 * Math.pow(k, 0.72), V = Math.sqrt(2 * G * H) * 1.12, s = Math.pow(k, 0.6), lx = rnd(-0.06, 0.06), lz = rnd(-0.06, 0.06), room = Math.max(0.25, Math.min(1, (cap - n) / (cap * 0.6))) * (0.4 + 0.6 * S.share), more = Math.pow(k, 0.35) * room, wide = Math.pow(room, -0.3); // (room: where many stand already, or on a slow card, one has fewer lumps, and bigger ones)
      const L = (dir, up, out, r, size, e) => S.lump(x + Math.cos(dir) * r, y + 0.4, z + Math.sin(dir) * r, Math.cos(dir) * out + lx * up, up, Math.sin(dir) * out + lz * up, size * wide, w, y, e);
      // the jet: thick and slow at its foot, thin and fast at its head
      for (let i = 0, m = Math.round(42 * more); i < m; i++) { const f = (i + Math.random()) / m, up = V * (0.16 + 0.84 * Math.pow(f, 0.85)) * rnd(0.93, 1.04); L(Math.random() * TAU, up, V * rnd(0, 0.06) * (1.2 - f * 0.6), s * rnd(0, 2.8) * (1 - f * 0.7), s * (6.2 - 3.6 * f) * rnd(0.8, 1.2), { c: 0.22 + 0.25 * f, tear: 0.7 + f * 0.35, wait: rnd(0, 0.07), grow: 1.2, long: 0.9 }); }
      // the crown: tongues leaning out, each a few lumps on one way, the small ones ahead
      for (let i = 0, m = Math.round(rnd(9, 11) * more); i < m; i++) { const dir = (i + rnd(-0.3, 0.3)) / m * TAU, hi = rnd(0.7, 1.15); for (let j = 0; j < 5; j++) { const f = j / 4; L(dir + rnd(-0.08, 0.08), V * (0.24 + 0.38 * f) * hi, V * (0.13 + 0.15 * f) * hi, s * 3.6, s * (4.3 - 2.9 * f) * rnd(0.85, 1.15), { c: 0.5, tear: 0.85, wait: rnd(0, 0.03), grow: 1.25, long: 1.1 }); } }
      // what surges out along the water
      for (let i = 0, m = Math.round(20 * more); i < m; i++) { const dir = (i + Math.random()) / m * TAU; L(dir, V * rnd(0.1, 0.24), V * rnd(0.2, 0.42), s * 4, s * rnd(2.6, 4.6), { c: 1.6, tear: 0.8, wait: rnd(0, 0.1), grow: 1.5, long: 0.4 }); }
      // and a mist that hangs where it stood
      for (let i = 0, m = Math.round(8 * more); i < m; i++) { const f = (i + Math.random()) / m, h = H * (0.05 + 0.75 * f); S.mist(x + lx * h * 1.6 + rnd(-2, 2) * s, y + h, z + lz * h * 1.6 + rnd(-2, 2) * s, rnd(-3, 3), rnd(6, 18) * (1 - f), rnd(-3, 3), s * rnd(13, 19) * (1.15 - 0.5 * f), rnd(1.4, 2.6), 0.3, w, 0.1 + 0.4 * f); }
      // drops
      for (let i = 0, m = Math.round(54 * more); i < m; i++) { const f = Math.pow(Math.random(), 0.8); L(Math.random() * TAU, V * (0.35 + 0.75 * f), V * rnd(0.03, 0.36) * (1.1 - f * 0.65), s * 2, s ** 0.5 * rnd(0.45, 1.3), { c: rnd(0.3, 0.9), tear: 0.2, wait: rnd(0, 0.1), grow: 1, long: 1.4 }); }
    },
    update(dt) {
      clock += dt; T.value = clock;
      for (let i = n - 1; i >= 0; i--) if (end[i] <= clock) {
        const k = i * N; if (rip && a[k + 7] > 0.7) { // (where it comes down it makes a ring, or on land a wet spot)
          const c = a[k + 12], t = a[k + 10], f = (1 - Math.exp(-c * t)) / c, s = Math.min(4, a[k + 7]), x = a[k] + a[k + 4] * f, z = a[k + 2] + a[k + 6] * f, b = 2 + s * 1.9;
          if (o.dry && o.dry(x, z)) { rip.wake(x, z, b, 0, 2); rip.put(x, z, b, b, 0, 0, 0, 0.4, 0, 0, a[k + 9]); } else rip.put(x, z, b, b, 0, -8 * s, 0.13, 0.02);
        }
        n--; if (i !== n) { a.copyWithin(k, n * N, (n + 1) * N); end[i] = end[n]; floorAt[i] = floorAt[n]; } dirty = true;
      }
      for (let i = mn - 1; i >= 0; i--) if (mend[i] <= clock) { if (i !== --mn) { ma.copyWithin(i * 12, mn * 12, (mn + 1) * 12); mend[i] = mend[mn]; } mdirty = true; }
      mg.instanceCount = mn; mist.visible = mn > 0; if (mdirty && mn) { mb.clearUpdateRanges(); mb.addUpdateRange(0, mn * 12); mb.needsUpdate = true; } mdirty = false;
      g.instanceCount = n; mesh.visible = n > 0; if (dirty && n) { buf.clearUpdateRanges(); buf.addUpdateRange(0, n * N); buf.needsUpdate = true; } dirty = false;
    },
    clear() { n = mn = 0; g.instanceCount = mg.instanceCount = 0; mesh.visible = mist.visible = false; }
  };
  return S;
}
