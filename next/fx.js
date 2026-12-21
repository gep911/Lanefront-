// Lanefront "next" renderer: particles, flying debris and the light of explosions.
// Four instanced batches, each a single draw however many particles fly: billboards that glow (additive: fire, flashes,
// sparks, tracers) and billboards that cover (blended: smoke, dust, dirt), and two lying flat on the ground (a glow pool
// under a fireball, a shock ring of dust). Chunks of debris are drawn through the rig material (one draw), and a few point
// lights flash with the biggest blasts on the higher graphics levels. The CPU moves the particles and writes one buffer per
// batch per frame. The graphics level's fx share thins out what is emitted.
import * as THREE from 'three/webgpu';
import { attribute, vec2, vec3, vec4, float, positionGeometry, cameraViewMatrix, cameraProjectionMatrix, texture, length, smoothstep, sin, cos, mix, Fn, uv, varyingProperty, viewportDepthTexture, perspectiveDepthToViewZ, cameraNear, cameraFar } from 'three/tsl';
import { Pool } from './rig.js';
import { Kit, F, col } from './kit.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const FIRE = [col('#ffd27a'), col('#ff7a2a')], SMOKE = [col('#5d5852'), col('#9b958c')], DUST = [col('#b8a88a'), col('#d6cab0')], FOAM = [col('#f4f8f8'), col('#d4e4e6')];
const sc3 = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const vary = c => { const k = rnd(0.8, 1.1), g = rnd(0.8, 1.25); return [c[0] * k, c[1] * k * g, c[2] * k * g]; }; // (no two flames quite the same)
// how each kind of blast looks: fire (young, old), the flash's core, smoke (fresh, thinned), the light it throws, dirt thrown up
// he: shells, bombs and rockets; powder: black-powder shells and grenades (Ages 1-2: more white smoke, less fire); fuel: a
// vehicle's fuel and ammunition going up (a rolling fireball, black smoke); plasma: Techgothic energy (blue-white, no soot)
// (fire colours are brighter than white light, linear: blended, not added, so a fireball glows orange and never burns out
// to white; it cools into the soot colour over its short life)
const STY = {
  he: { fire: [1.6, 0.54, 0.12], soot: [0.07, 0.06, 0.05], core: [1, 0.7, 0.4], smoke: [[0.06, 0.055, 0.05], [0.15, 0.142, 0.13]], sa: 0.62, glow: '#ff8a34', dirt: 1, fireK: 1 },
  powder: { fire: [1.45, 0.62, 0.22], soot: [0.3, 0.28, 0.26], core: [1, 0.8, 0.55], smoke: [[0.42, 0.4, 0.37], [0.62, 0.6, 0.56]], sa: 0.62, glow: '#ffa858', dirt: 1.3, fireK: 0.6 },
  fuel: { fire: [1.75, 0.5, 0.09], soot: [0.04, 0.035, 0.03], core: [1, 0.66, 0.36], smoke: [[0.03, 0.028, 0.025], [0.13, 0.12, 0.11]], sa: 0.7, glow: '#ff7424', dirt: 0.5, fireK: 1.5 },
  plasma: { fire: [0.5, 1.1, 2], soot: [0.16, 0.18, 0.26], core: [0.7, 0.88, 1], smoke: [[0.22, 0.24, 0.3], [0.42, 0.44, 0.5]], sa: 0.25, glow: '#6fd0ff', dirt: 0.6, fireK: 0.9, spark: '#bfe6ff' }
};
const DIRT = [[0.12, 0.085, 0.055], [0.24, 0.19, 0.13]]; // (linear: earth thrown up)
// chimney smoke: wood and peat smoke (pale) up to the Gunpowder Age, coal smoke (grey) after
const FLUE = [[col('#9a948c'), col('#d2cdc5')], [col('#4f4b47'), col('#938d85')]];

class Batch {
  // o.additive: glows (fire, sparks) instead of covering (smoke); o.flat: lies on the ground instead of facing the camera
  constructor(scene, cap, o, noise) {
    this.cap = cap; this.n = 0; this.additive = !!o.additive; this.flat = !!o.flat;
    // per particle: position, velocity, life, age (negative: still waiting to appear), size from/to, alpha from/to, colour
    // from/to, spin, drag, gravity (negative: smoke that rises), stretch, shape (0 a soft puff, 1 a ring), wind share, ground
    this.p = new Float32Array(cap * 3); this.v = new Float32Array(cap * 3); this.life = new Float32Array(cap); this.age = new Float32Array(cap);
    this.s0 = new Float32Array(cap); this.s1 = new Float32Array(cap); this.a0 = new Float32Array(cap); this.a1 = new Float32Array(cap);
    this.c0 = new Float32Array(cap * 3); this.c1 = new Float32Array(cap * 3); this.rot = new Float32Array(cap); this.spin = new Float32Array(cap);
    this.drag = new Float32Array(cap); this.grav = new Float32Array(cap); this.str = new Float32Array(cap); this.shape = new Float32Array(cap);
    this.wind = new Float32Array(cap); this.gy = new Float32Array(cap);
    const quad = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', quad.attributes.position); g.setAttribute('uv', quad.attributes.uv); g.setIndex(quad.index);
    this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * 12), 12); this.buf.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('pA', new THREE.InterleavedBufferAttribute(this.buf, 4, 0)); // xyz, size
    g.setAttribute('pB', new THREE.InterleavedBufferAttribute(this.buf, 4, 4)); // rgb, alpha
    g.setAttribute('pC', new THREE.InterleavedBufferAttribute(this.buf, 4, 8)); // rotation, stretch (x size multiplier along the velocity), shape, -
    g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: this.additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    const A = attribute('pA', 'vec4'), B = attribute('pB', 'vec4'), Cc = attribute('pC', 'vec4');
    const flat = this.flat;
    // soft edges: the particle's distance from the camera goes to the fragment, which fades it where the ground or a wall
    // comes close behind it (no hard line where a puff or a ring cuts into a hill or a crater's bowl)
    const vDist = varyingProperty('float', 'vFxDist'), vSoft = varyingProperty('float', 'vFxSoft');
    m.vertexNode = Fn(() => {
      const q = positionGeometry.xy, r = Cc.x, c = cos(r), s = sin(r);
      const local = vec2(q.x.mul(Cc.y), q.y); // stretched along x (a streak), then turned
      const off = vec2(local.x.mul(c).sub(local.y.mul(s)), local.x.mul(s).add(local.y.mul(c))).mul(A.w);
      if (flat) {
        const vw = cameraViewMatrix.mul(vec4(A.x.add(off.x), A.y, A.z.add(off.y), 1));
        vDist.assign(vw.z.negate()); vSoft.assign(float(3));
        return cameraProjectionMatrix.mul(vw);
      }
      const vc = cameraViewMatrix.mul(vec4(A.xyz, 1));
      vDist.assign(vc.z.negate()); vSoft.assign(A.w.mul(0.35).max(1.5));
      return cameraProjectionMatrix.mul(vec4(vc.xy.add(off), vc.z, 1));
    })();
    const d = length(uv().sub(0.5)).mul(2);
    const nz = texture(noise, uv().mul(0.5).add(vec2(B.w.mul(3.1), r0(A))));
    const soft = float(1).sub(smoothstep(0.35, 1, d));
    const ring = smoothstep(0.4, 0.8, d).mul(float(1).sub(smoothstep(0.8, 1, d))); // a band at the rim (a shock ring)
    // (a covering puff falls off all the way from its middle, and the noise eats into its rim: lumpy, no hard disc)
    const puff = this.additive ? soft.mul(soft) : smoothstep(1, 0.2, d).mul(nz.r.mul(1.1).add(0.3)).min(1);
    const band = this.additive ? ring : ring.mul(nz.r.mul(0.9).add(0.3));
    const sceneD = perspectiveDepthToViewZ(viewportDepthTexture().x, cameraNear, cameraFar).negate();
    const fade = smoothstep(0, 1, sceneD.sub(vDist).div(vSoft));
    // a blended puff is shaded by the noise too (a fireball and a smoke cloud are lumpy, never one flat colour)
    const nz2 = texture(noise, uv().mul(0.9).add(vec2(r0(A).mul(1.7), B.w.mul(1.3).add(0.37))));
    const rgb = this.additive || this.flat ? B.rgb : B.rgb.mul(nz2.r.mul(0.6).add(0.55)).mul(uv().y.mul(0.4).add(0.8)); // (lit from above)
    m.colorNode = vec4(rgb, B.w.mul(mix(puff, band, Cc.z)).mul(fade));
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = flat ? 4 : this.additive ? 6 : 5;
    scene.add(this.mesh);
  }
  add(x, y, z, vx, vy, vz, life, s0, s1, a0, a1, c0, c1, o) {
    let i = this.n;
    if (i >= this.cap) { i = (Math.random() * this.cap) | 0; } else this.n++;
    this.last = i;
    const p = this.p, v = this.v, j = i * 3;
    p[j] = x; p[j + 1] = y; p[j + 2] = z; v[j] = vx; v[j + 1] = vy; v[j + 2] = vz;
    this.life[i] = life; this.age[i] = o && o.delay ? -o.delay : 0; this.s0[i] = s0; this.s1[i] = s1; this.a0[i] = a0; this.a1[i] = a1;
    this.c0[j] = c0[0]; this.c0[j + 1] = c0[1]; this.c0[j + 2] = c0[2]; const C1 = c1 || c0; this.c1[j] = C1[0]; this.c1[j + 1] = C1[1]; this.c1[j + 2] = C1[2];
    this.rot[i] = o && o.rot != null ? o.rot : Math.random() * 6.283; this.spin[i] = o && o.spin != null ? o.spin : (Math.random() - 0.5) * 1.2;
    this.drag[i] = o && o.drag != null ? o.drag : 0.6; this.grav[i] = o && o.grav != null ? o.grav : 0; this.str[i] = o && o.str ? o.str : 1;
    this.shape[i] = o && o.ring ? 1 : 0; this.wind[i] = o && o.wind != null ? o.wind : this.additive ? 0 : 1;
    this.gy[i] = this.grav[i] > 0 ? (o && o.gy != null ? o.gy : 0.5) : -1e9;
  }
  step(dt, cam, wind) {
    const a = this.buf.array; let w = 0;
    for (let i = 0; i < this.n; i++) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) { this.kill(i); i--; continue; }
      if (this.age[i] < 0) continue; // not yet
      const j = i * 3, p = this.p, v = this.v, dr = Math.max(0, 1 - this.drag[i] * dt);
      v[j] *= dr; v[j + 1] = v[j + 1] * dr - this.grav[i] * dt; v[j + 2] *= dr;
      const wk = this.wind[i] * dt;
      p[j] += v[j] * dt + wind[0] * wk; p[j + 1] += v[j + 1] * dt; p[j + 2] += v[j + 2] * dt + wind[1] * wk;
      if (p[j + 1] < this.gy[i]) { p[j + 1] = this.gy[i]; v[j + 1] *= -0.3; v[j] *= 0.6; v[j + 2] *= 0.6; }
      this.rot[i] += this.spin[i] * dt;
      const t = this.age[i] / this.life[i], k = w * 12;
      a[k] = p[j]; a[k + 1] = p[j + 1]; a[k + 2] = p[j + 2]; a[k + 3] = this.s0[i] + (this.s1[i] - this.s0[i]) * t;
      a[k + 4] = this.c0[j] + (this.c1[j] - this.c0[j]) * t; a[k + 5] = this.c0[j + 1] + (this.c1[j + 1] - this.c0[j + 1]) * t; a[k + 6] = this.c0[j + 2] + (this.c1[j + 2] - this.c0[j + 2]) * t;
      a[k + 7] = this.a0[i] + (this.a1[i] - this.a0[i]) * t;
      let rot = this.rot[i];
      if (this.str[i] > 1 && cam) { // a streak: turn it along its velocity as the camera sees it
        const e = cam.matrixWorldInverse.elements, vx = v[j], vy = v[j + 1], vz = v[j + 2];
        const sx = e[0] * vx + e[4] * vy + e[8] * vz, sy = e[1] * vx + e[5] * vy + e[9] * vz; rot = Math.atan2(sy, sx);
      }
      a[k + 8] = rot; a[k + 9] = this.str[i]; a[k + 10] = this.shape[i]; a[k + 11] = 0;
      w++;
    }
    const g = this.mesh.geometry; g.instanceCount = w; this.mesh.visible = w > 0;
    if (w) { this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, w * 12); this.buf.needsUpdate = true; }
  }
  kill(i) { // move the last one into slot i
    const L = --this.n; if (i === L) return;
    const cp3 = arr => { arr[i * 3] = arr[L * 3]; arr[i * 3 + 1] = arr[L * 3 + 1]; arr[i * 3 + 2] = arr[L * 3 + 2]; };
    cp3(this.p); cp3(this.v); cp3(this.c0); cp3(this.c1);
    for (const arr of [this.life, this.age, this.s0, this.s1, this.a0, this.a1, this.rot, this.spin, this.drag, this.grav, this.str, this.shape, this.wind, this.gy]) arr[i] = arr[L];
  }
  clear() { this.n = 0; this.mesh.geometry.instanceCount = 0; }
}
const r0 = A => A.x.mul(0.013).add(A.z.mul(0.007));

export function createFx(scene, noise, mat) {
  const glow = new Batch(scene, 3000, { additive: true }, noise), puff = new Batch(scene, 2600, {}, noise);
  const pool = new Batch(scene, 400, { additive: true, flat: true }, noise), shock = new Batch(scene, 300, { flat: true }, noise);
  // debris: small chunks that tumble and bounce (one rig draw); colour comes from the instance (a TEAM-flagged box)
  const ck = new Kit(5); ck.box(1, 1, 1, 0, -0.5, 0, '#ffffff', F.TEAM);
  const chunkPool = new Pool(scene, ck.geometry(), mat, { cap: 256 });
  const chunks = [];
  // the light of the biggest blasts: a few point lights, always in the scene (dark when unused) so materials never recompile
  // for them; none on the lower levels
  const lights = [], lit = [];
  let K = 1, shake = 0, nLights = 0;
  const wind = [5, -2.5]; // sim px per second: every column of smoke leans the same way
  const gyAt = (x, z) => fx.groundY ? fx.groundY(x, z) + 0.4 : 0.5;
  const fx = {
    level(k, n = 0) {
      K = k;
      if (n !== nLights) { // (changes with the graphics level only)
        while (lights.length < n) { const l = new THREE.PointLight('#ff9a4a', 0, 120, 2); l.castShadow = false; scene.add(l); lights.push(l); lit.push(null); }
        for (let i = 0; i < lights.length; i++) { lights[i].visible = i < n; lights[i].intensity = 0; lit[i] = null; }
        nLights = n;
      }
    },
    get shake() { return shake; },
    get wind() { return wind; },
    addShake(v) { shake = Math.min(3, shake + v); },
    // rate: expected particles this frame; sz: size scale
    fire(x, y, z, rate, sz = 1) {
      let n = rate * K; while (n > 0) { if (n < 1 && Math.random() > n) break; n--; glow.add(x + rnd(-1.5, 1.5) * sz, y, z + rnd(-1.5, 1.5) * sz, rnd(-3, 3), rnd(10, 24) * sz, rnd(-3, 3), rnd(0.35, 0.75), rnd(3, 6) * sz, 0.6, 0.95, 0, FIRE[0], FIRE[1]); }
    },
    smoke(x, y, z, sz = 1, a = 0.5, dark = 0) {
      if (Math.random() > K) return;
      puff.add(x + rnd(-2, 2), y, z + rnd(-2, 2), rnd(2, 7), rnd(8, 16), rnd(-2, 3), rnd(2.5, 4.5), 4 * sz, 16 * sz, a, 0, dark ? [0.05, 0.045, 0.04] : SMOKE[0], SMOKE[1], { drag: 0.35 });
    },
    // a soft puff from a chimney: small at the mouth, drifting and spreading as it rises (coal: Ages 3 and up)
    chimney(x, y, z, sz = 1, coal = 0) {
      if (Math.random() > K) return;
      const c = FLUE[coal ? 1 : 0];
      puff.add(x + rnd(-0.5, 0.5) * sz, y, z + rnd(-0.5, 0.5) * sz, rnd(1.5, 4.5), rnd(6, 10) * sz, rnd(-1, 2), rnd(3, 5), 1.6 * sz, 10 * sz, coal ? 0.42 : 0.34, 0, c[0], c[1], { drag: 0.25 });
    },
    dust(x, y, z, sz = 1, a = 0.5) {
      if (Math.random() > K) return;
      puff.add(x, y, z, rnd(-8, 8), rnd(2, 8), rnd(-8, 8), rnd(1, 2.2), sz * 0.6, sz * 1.8, a, 0, DUST[0], DUST[1], { drag: 1.4 });
    },
    // foam on the water: a low white puff that spreads and fades (a ship's wake, a torpedo's run, a hull going down)
    foam(x, y, z, sz = 1, a = 0.55) {
      if (Math.random() > K) return;
      puff.add(x + rnd(-0.6, 0.6) * sz, y, z + rnd(-0.6, 0.6) * sz, rnd(-1.5, 1.5), rnd(0, 0.5), rnd(-1.5, 1.5), rnd(1.4, 2.6), sz * 0.9, sz * 2.8, a, 0, FOAM[0], FOAM[1], { drag: 1.2 });
    },
    // a splash: a white column thrown up where a shell or a bomb lands in the water, falling back as spray, a ring of foam
    splash(x, y, z, k = 1) {
      fx.flash(x, y + 2 * k, z, '#e8f6ff', 6 * k, 0.08);
      for (let i = 0; i < 12 * k * K; i++) { const a = Math.random() * 6.283, sp = rnd(0.5, 5) * Math.sqrt(k); puff.add(x + rnd(-1, 1) * k, y, z + rnd(-1, 1) * k, Math.cos(a) * sp, rnd(16, 40) * Math.sqrt(k), Math.sin(a) * sp, rnd(0.9, 1.6), rnd(1.6, 3) * k, rnd(3.5, 6.5) * k, 0.9, 0, FOAM[0], FOAM[1], { drag: 0.7, grav: 55 }); }
      for (let i = 0; i < 8 * k * K; i++) { const a = i / (8 * k) * 6.283; puff.add(x, y + 0.3, z, Math.cos(a) * 14 * Math.sqrt(k), 0.5, Math.sin(a) * 14 * Math.sqrt(k), rnd(1.2, 2), 2 * k, 6 * k, 0.6, 0, FOAM[0], FOAM[1], { drag: 2.2 }); }
    },
    flash(x, y, z, c, size, life = 0.12) { glow.add(x, y, z, 0, 0, 0, life, size, size * 1.3, 0.9, 0, col(c), col(c), { spin: 0 }); },
    spark(x, y, z, n = 6, speed = 40, c = '#ffd27a') {
      const gy = gyAt(x, z);
      for (let i = 0; i < n * K; i++) { const a = Math.random() * 6.283, e = rnd(0.2, 1.2), sp = rnd(0.4, 1) * speed; glow.add(x, y, z, Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp, Math.sin(a) * Math.cos(e) * sp, rnd(0.2, 0.5), 0.9, 0.3, 1, 0, col(c), FIRE[1], { grav: 60, drag: 0.5, str: 4, gy }); }
    },
    // motes: small glints that drift up and fade (a heal, a blessing), round a spot r across
    motes(x, y, z, n = 6, c = '#c8ffa8', r = 6) {
      const c0 = col(c), c1 = [c0[0] * 0.6, c0[1] * 0.8, c0[2] * 0.5];
      for (let i = 0; i < n * K; i++) glow.add(x + rnd(-r, r), y + rnd(0, 6), z + rnd(-r, r), rnd(-1.5, 1.5), rnd(5, 11), rnd(-1.5, 1.5), rnd(0.7, 1.3), rnd(0.9, 1.5), 0.2, 0.95, 0, c0, c1, { drag: 0.3, str: 1.8, spin: 0 });
      glow.add(x, y + 1, z, 0, 0, 0, 0.35, r * 0.9, r * 1.4, 0.35, 0, c0, c1, { spin: 0 });
    },
    // a puff with its own motion and colour (machines.js: engine exhaust, stack smoke, smoke trails, contrails)
    exhaust(x, y, z, vx, vy, vz, life, s0, s1, a, c) { if (Math.random() > K) return; puff.add(x, y, z, vx, vy, vz, life, s0, s1, a, 0, c, c, { drag: 0.5 }); },
    stretchLast(k) { if (glow.last != null) glow.str[glow.last] = Math.max(1.01, k); },
    // one glow of its own (the Vesper cannon's charge, bolts and bursts, view.js): o = { x, y, z, vx, vy, vz, life, s0, s1, a0,
    // a1, c0, c1 (linear rgb), drag, grav, gy, str, spin, delay }; thin: thinned out on the lower levels like the rest
    emit(o, thin = true) {
      if (thin && Math.random() > K) return;
      glow.add(o.x, o.y, o.z, o.vx || 0, o.vy || 0, o.vz || 0, o.life, o.s0, o.s1 != null ? o.s1 : o.s0, o.a0 != null ? o.a0 : 1, o.a1 || 0, o.c0, o.c1, o);
    },
    tracer(x, y, z, vx, vy, vz, life, c = '#ffe09a', size = 1.1) { glow.add(x, y, z, vx, vy, vz, life, size, size, 0.95, 0.8, col(c), col(c), { drag: 0, str: 7, spin: 0 }); },
    // debris: n chunks thrown at speed, colours from cols; o.size scales them, o.life how long they lie
    chunks(x, y, z, n, speed, cols, o = {}) {
      for (let i = 0; i < n * Math.max(0.4, K); i++) {
        if (chunks.length > 220) chunks.shift();
        const a = Math.random() * 6.283, sp = rnd(0.3, 1) * speed, c = col(cols[(Math.random() * cols.length) | 0]);
        chunks.push({ x, y, z, vx: Math.cos(a) * sp, vy: rnd(0.6, 1.4) * speed, vz: Math.sin(a) * sp, yaw: Math.random() * 6, rot: Math.random() * 4, sy: rnd(-6, 6), sr: rnd(-6, 6), s: rnd(0.8, 2.2) * (o.size || 1), c, t: 0, life: rnd(2.5, 4) * (o.life || 1), smoke: o.smoke ? rnd(0.6, 1.6) : 0 });
      }
    },
    // ---- the parts of a blast (also used alone)
    // a pool of light on the ground under a fireball (lies flat, glows), r across
    // (it floats a little over the ground, so it never cuts a hard edge into a crater's bowl)
  groundGlow(x, y, z, r, c = '#ff9a3c', life = 0.35, a = 0.4) { const c0 = col(c); pool.add(x, y + 2.5, z, 0, 0, 0, life, r * 0.75, r, a, 0, c0, sc3(c0, 0.5), { spin: 0, drag: 0 }); },
    // a ring of dust (or light: glow) racing out along the ground from r0 to r1
    ring(x, y, z, r0, r1, life = 0.5, a = 0.45, c = null, glowing = false) {
      if (glowing) { const c0 = col(c || '#ffd8a0'); pool.add(x, y + 0.8, z, 0, 0, 0, life, r0, r1, a, 0, c0, sc3(c0, 0.6), { ring: true, spin: 0, drag: 0 }); return; }
      shock.add(x, y + 0.5, z, 0, 0, 0, life, r0, r1, a, 0, c ? col(c) : DUST[0], c ? col(c) : DUST[1], { ring: true, spin: rnd(-0.3, 0.3), drag: 0 });
    },
    // glowing bits that arc out and fall, cooling from yellow to red
    embers(x, y, z, n = 8, speed = 30, c = '#ffcf6a') {
      const gy = gyAt(x, z), c0 = col(c);
      for (let i = 0; i < n * K; i++) { const a = Math.random() * 6.283, e = rnd(0.5, 1.4), sp = rnd(0.3, 1) * speed; glow.add(x, y, z, Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp, Math.sin(a) * Math.cos(e) * sp, rnd(0.8, 1.8), rnd(0.9, 1.5), 0.4, 1, 0.2, c0, [0.9, 0.18, 0.04], { grav: 30, drag: 0.9, str: 1.6, gy }); }
    },
    // one puff of a smoke column (a burning wreck, a fire): rises, swells, leans with the wind and thins out
    plume(x, y, z, sz = 1, a = 0.55, dark = 1, life = 5) {
      if (Math.random() > Math.max(0.35, K)) return;
      const c0 = dark ? [0.035 + rnd(0, 0.02), 0.032 + rnd(0, 0.015), 0.03] : SMOKE[0], c1 = dark ? [0.13, 0.12, 0.11] : SMOKE[1];
      puff.add(x + rnd(-1.5, 1.5) * sz, y, z + rnd(-1.5, 1.5) * sz, rnd(-1.5, 1.5), rnd(9, 15) * Math.sqrt(sz), rnd(-1.5, 1.5), life * rnd(0.75, 1.15), 3.5 * sz, 15 * sz, a, 0, c0, c1, { drag: 0.25, grav: -1.5, wind: 1.3 });
    },
    // flames licking up from a spot (a burning hull, a downed plane): taller and quicker than fire()
    flames(x, y, z, rate, sz = 1) {
      let n = rate * K; while (n > 0) { if (n < 1 && Math.random() > n) break; n--; glow.add(x + rnd(-1.2, 1.2) * sz, y + rnd(0, 1.5) * sz, z + rnd(-1.2, 1.2) * sz, rnd(-2, 2), rnd(14, 26) * sz, rnd(-2, 2), rnd(0.3, 0.55), rnd(2.6, 4.2) * sz, 0.8 * sz, 0.85, 0, FIRE[0], [0.85, 0.2, 0.04], { drag: 1.2, str: 1.5, wind: 0.6 }); }
    },
    // a blast in water: a white column and spray falling back, a ring of foam
    splash(x, y, z, k = 1) {
      const gy = y + 0.3, white = [0.86, 0.9, 0.92], foam = [0.7, 0.78, 0.8];
      for (let i = 0; i < 14 * k * K; i++) { const a = Math.random() * 6.283, sp = rnd(2, 9) * Math.sqrt(k), up = rnd(26, 48) * Math.sqrt(k); puff.add(x + rnd(-1.5, 1.5) * k, y + 1, z + rnd(-1.5, 1.5) * k, Math.cos(a) * sp, up, Math.sin(a) * sp, rnd(0.9, 1.6), rnd(2, 3.5) * k, rnd(5, 8) * k, 0.8, 0, white, foam, { grav: 46, drag: 0.4, gy, wind: 0.3 }); }
      for (let i = 0; i < 10 * k * K; i++) { const a = Math.random() * 6.283, sp = rnd(14, 30) * Math.sqrt(k); glow.add(x, y + 2, z, Math.cos(a) * sp, rnd(18, 36) * Math.sqrt(k), Math.sin(a) * sp, rnd(0.5, 0.9), 0.8, 0.5, 0.5, 0, [0.7, 0.78, 0.82], [0.3, 0.36, 0.4], { grav: 70, drag: 0.4, str: 2.5, gy }); }
      fx.ring(x, y, z, 2 * k, 18 * k, 1.1, 0.6, '#e8f2f4');
      fx.flash(x, y + 2, z, '#dff4ff', 6 * k, 0.08);
    },
    // a blast: flash, fireball, light on the ground, shock ring, dirt thrown up, sparks, smoke, debris; k ~ 1 for a shell,
    // 3+ for a heavy bomb. o.style: 'he' (default), 'powder' (Ages 1-2), 'fuel' (a vehicle going up), 'plasma' (Techgothic);
    // o.burn: incendiary (more fire, black smoke, embers); o.air: an air burst (no ground); o.flash, o.cols, o.chunks false
    blast(x, y, z, k = 1, o = {}) {
      const st = STY[o.style] || (o.burn ? STY.fuel : STY.he), q = Math.sqrt(k), cnt = n => Math.max(1, Math.round(n * K));
      const air = !!o.air, fk = st.fireK * (o.burn ? 1.4 : 1);
      // the flash: a hot core for an instant
      glow.add(x, y + 3 * q, z, 0, 0, 0, 0.055, 4 * k, 6.5 * k, 0.5, 0, o.flash ? col(o.flash) : st.core, st.core, { spin: 0 });
      // the fireball: rolling puffs that burst out and rise, glowing orange and cooling into soot
      for (let i = 0, n = cnt(8 * q * fk); i < n; i++) {
        const a = Math.random() * 6.283, e = rnd(0.15, 1.2), sp = rnd(6, 15) * q;
        puff.add(x + rnd(-1.5, 1.5) * q, y + rnd(1, 3.5) * q, z + rnd(-1.5, 1.5) * q, Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + rnd(4, 10) * q, Math.sin(a) * Math.cos(e) * sp,
          rnd(0.45, 0.8) * (0.85 + 0.15 * q), rnd(3, 4.5) * k, rnd(7.5, 11) * k, 0.95, 0, vary(st.fire), st.soot, { drag: 3.4, grav: -9 * q, wind: 0.3, delay: i > 2 ? rnd(0, 0.07) : 0 });
      }
      // and a little glow in its heart
      for (let i = 0, n = cnt(2 * q); i < n; i++) glow.add(x + rnd(-2, 2) * q, y + rnd(2, 4) * q, z + rnd(-2, 2) * q, 0, rnd(4, 8) * q, 0, rnd(0.15, 0.3), 4 * k, 7 * k, 0.1, 0, [1, 0.55, 0.2], [0.8, 0.22, 0.04], { drag: 2 });
      // light: a glowing pool on the ground, and a real light for the bigger ones (on the higher levels)
      if (!air) fx.groundGlow(x, y, z, 14 * k, o.flash || st.glow, 0.2 + 0.05 * k, 0.26);
      if (k >= 1.2 || o.light) fx.light(x, y + 14 * q, z, o.flash || st.glow, 1 + k, 90 * q, 0.28 + 0.06 * k); // (high over it: whoever stands next to it is lit, not burnt white)
      if (!air) {
        // the shock: a ring of dust racing out along the ground, and a fainter, wider one for big blasts
        fx.ring(x, y - 2.5 * q, z, 4 * k, 34 * k, 0.32 + 0.04 * k, 0.42, '#7d6c52');
        if (k >= 2) fx.ring(x, y - 2.5 * q, z, 10 * k, 70 * k, 0.6 + 0.05 * k, 0.22, '#e6d8bc');
        // dirt and dust thrown up in a cone, falling back
        const gy = gyAt(x, z);
        for (let i = 0, n = cnt(9 * q * st.dirt); i < n; i++) {
          const a = Math.random() * 6.283, sp = rnd(4, 14) * q, up = rnd(26, 46) * q, c0 = Math.random() < 0.5 ? DIRT[0] : DIRT[1];
          puff.add(x + rnd(-2, 2) * q, y + rnd(0, 2) * q, z + rnd(-2, 2) * q, Math.cos(a) * sp, up, Math.sin(a) * sp, rnd(0.9, 1.4), rnd(1.6, 2.4) * q, rnd(4, 6) * q, 0.95, 0.2, c0, DIRT[1], { grav: 62, drag: 0.5, gy, wind: 0.4 });
        }
        for (let i = 0, n = cnt(6 * q); i < n; i++) { const a = i / Math.max(1, n) * 6.283 + rnd(-0.3, 0.3), sp = rnd(16, 26) * q; puff.add(x, y + 1, z, Math.cos(a) * sp, rnd(1, 3), Math.sin(a) * sp, rnd(0.9, 1.6), 3 * q, 10 * q, 0.38, 0, DIRT[0], DIRT[1], { drag: 2.4 }); }
      }
      // sparks and glowing bits
      fx.spark(x, y + 2 * q, z, 4 * q, 46 * q, st.spark);
      if (o.burn || o.style === 'fuel') fx.embers(x, y + 3 * q, z, 6 * q, 26 * q);
      // smoke: as the fire dies, a column of it rolls up and drifts off
      for (let i = 0, n = cnt(7 * q * (o.burn ? 1.4 : 1)); i < n; i++) {
        const a = Math.random() * 6.283, sp = rnd(1, 5) * q;
        puff.add(x + rnd(-2.5, 2.5) * q, y + rnd(3, 8) * q, z + rnd(-2.5, 2.5) * q, Math.cos(a) * sp, rnd(7, 15) * q, Math.sin(a) * sp, rnd(2, 3.4) * (0.8 + 0.2 * q),
          rnd(3, 4.5) * k, rnd(8, 12) * k, st.sa, 0, st.smoke[0], st.smoke[1], { drag: 1.1, grav: -3, delay: rnd(0.12, 0.35) });
      }
      if (o.chunks !== false) fx.chunks(x, y + 2, z, Math.round(3 * q), 22 * q, o.cols || ['#6b5636', '#7d6a4f', '#4d4036']);
      if (k >= 1.5) fx.addShake(0.25 * k);
    },
    // a short burst of light that lights the models round it (a blast's fireball); only on the levels that have lights
    light(x, y, z, c, power = 2, range = 80, life = 0.3) {
      if (!nLights) return;
      let i = lit.findIndex(l => !l); if (i < 0 || i >= nLights) { let lo = 1e9; for (let j = 0; j < nLights; j++) { const l = lit[j]; const v = l ? l.p * (1 - l.t / l.life) : 0; if (v < lo) { lo = v; i = j; } } }
      if (i < 0 || i >= nLights) return;
      const L = lights[i]; L.position.set(x, y, z); L.color.set(c); L.distance = range;
      lit[i] = { t: 0, life, p: power * 70 };
    },
    // a muzzle flash and a puff of gun smoke (Age 1-2 black powder smokes a lot more)
    muzzle(x, y, z, dx, dz, big = 1, powder = false) {
      fx.flash(x, y, z, '#ffd890', 4 * big, 0.06);
      if (powder || Math.random() < 0.35 * K) puff.add(x + dx * 2, y, z + dz * 2, dx * 10 + rnd(-2, 2), rnd(2, 5), dz * 10 + rnd(-2, 2), powder ? rnd(1.5, 2.6) : rnd(0.6, 1.1), 2 * big, (powder ? 12 : 6) * big, powder ? 0.6 : 0.35, 0, [0.85, 0.83, 0.8], [0.7, 0.68, 0.66], { drag: 1.6 });
    },
    step(dt, cam) {
      shake = Math.max(0, shake - dt * 3);
      glow.step(dt, cam, wind); puff.step(dt, cam, wind); pool.step(dt, cam, wind); shock.step(dt, cam, wind);
      for (let i = 0; i < nLights; i++) {
        const l = lit[i], L = lights[i]; if (!l) continue;
        l.t += dt; const u = l.t / l.life;
        if (u >= 1) { lit[i] = null; L.intensity = 0; continue; }
        L.intensity = l.p * (u < 0.15 ? u / 0.15 : (1 - u) * (1 - u) / 0.7225);
      }
      chunkPool.begin();
      for (let i = chunks.length - 1; i >= 0; i--) {
        const c = chunks[i]; c.t += dt;
        if (c.t > c.life) { chunks.splice(i, 1); continue; }
        const gy = fx.groundY ? fx.groundY(c.x, c.z) + 0.3 : 0.3;
        if (c.y > gy || c.vy > 0) {
          c.vy -= 70 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; c.yaw += c.sy * dt; c.rot += c.sr * dt;
          if (c.smoke && Math.random() < dt * 30 * c.smoke * K) puff.add(c.x, c.y, c.z, 0, 2, 0, rnd(0.6, 1.1), 1.2 * c.s, 4 * c.s, 0.5, 0, [0.06, 0.055, 0.05], [0.3, 0.28, 0.26], { drag: 1 }); // a burning piece trails smoke
          if (c.y < gy) { c.y = gy; c.vy *= -0.25; c.vx *= 0.5; c.vz *= 0.5; c.sy *= 0.5; c.sr *= 0.5; if (Math.abs(c.vy) < 3) c.vy = 0; }
        }
        const fade = c.t > c.life - 0.6 ? (c.life - c.t) / 0.6 : 1;
        chunkPool.put(c.x, c.y - (1 - fade) * 1.5, c.z, c.yaw, c.s, 0, 0, 0, c.c[0], c.c[1], c.c[2], 0, 0, c.rot, 0, 1e5);
      }
      chunkPool.end();
    },
    groundY: null, // the ground's height at world (x, z), set by the view (debris lands on hills)
    clear() { glow.clear(); puff.clear(); pool.clear(); shock.clear(); chunks.length = 0; for (let i = 0; i < lights.length; i++) { lit[i] = null; lights[i].intensity = 0; } },
    stats() { return { glow: glow.n, puff: puff.n, ground: pool.n + shock.n, chunks: chunks.length, lights: lit.filter(Boolean).length }; }
  };
  // steam: pale puffs that rise slowly, swell and thin out (a blast boiling a pond, a pond bed still hot after it dried; world.js)
  const STEAM = [col('#f2f4f5'), col('#d7dde0')];
  fx.steam = (x, y, z, sz = 1, a = 0.5, up = 1) => {
    if (Math.random() > K) return;
    puff.add(x + rnd(-2, 2) * sz, y + 3 * sz, z + rnd(-2, 2) * sz, rnd(-2.5, 2.5), rnd(7, 15) * Math.sqrt(sz) * up, rnd(-2.5, 2.5), rnd(2.8, 5), 5 * sz, 24 * sz, a, 0, STEAM[0], STEAM[1], { drag: 0.8 }); // (born a puff's half-width up, so the ground doesn't cut it)
  };
  return fx;
}
