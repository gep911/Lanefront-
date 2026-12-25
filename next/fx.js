// Lanefront "next" renderer: particles, flying debris and the light of explosions.
// The bodies of the effects (fire, smoke, dust, blasts, muzzle flashes, hits, splashes) are cartoon cards drawn from the free
// effect packs (toon.js); their light is two glowing batches here, each a single draw however many particles fly: billboards
// that glow (additive: flashes, sparks, embers, tracers, plasma) and pools of light lying on the ground. Chunks of debris are
// drawn through the rig material (one draw), and a few point lights flash with the biggest blasts on the higher graphics
// levels. The CPU moves the particles and writes one buffer per batch per frame. The graphics level's fx share thins out what
// is emitted.
import * as THREE from 'three/webgpu';
import { attribute, vec2, vec3, vec4, float, positionGeometry, cameraViewMatrix, cameraProjectionMatrix, length, smoothstep, sin, cos, mix, Fn, uv, varyingProperty, viewportDepthTexture, perspectiveDepthToViewZ, cameraNear, cameraFar } from 'three/tsl';
import { Pool } from './rig.js';
import { Kit, F, col } from './kit.js';
import { createToon, RAMP } from './toon.js';
import { gustOf, mistPlain } from './air.js';

export { RAMP };
const rnd = (a, b) => a + Math.random() * (b - a);
// (colours are linear; smoke's is that of its lit side)
const FIRE = [col('#ffd27a'), col('#ff7a2a')], SMOKE = [col('#8d8780'), col('#b5aea5')], SOOT = [[0.055, 0.05, 0.047], [0.17, 0.16, 0.15]], DUST = [col('#a8946f'), col('#c4b593')], FOAM = [[0.74, 0.83, 0.88], [0.62, 0.74, 0.8]];
const SHELLSMOKE = [col('#d6d4d0'), col('#bdbdbb')], GUNSMOKE = [[0.86, 0.84, 0.8], [0.74, 0.72, 0.7]], DIRT = [[0.15, 0.1, 0.062], [0.3, 0.235, 0.16]]; // (black powder's white smoke; earth thrown up)
const sc3 = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
// how each kind of blast looks: which drawn explosions, on which ramp of fire colours and how much hotter or cooler, its smoke
// (fresh, thinned), the flash's core, the light it throws, how much dirt and how much fire
// he: shells, bombs and rockets; powder: black-powder shells and grenades (Ages 1-2: more white smoke, less fire); fuel: a
// vehicle's fuel and ammunition going up (a rolling fireball, black smoke); plasma: Techgothic energy (blue-white, no soot)
const STY = {
  he: { art: ['boomA', 'boomA', 'boomB'], ramp: RAMP.fire, heat: 0, smoke: [[0.2, 0.185, 0.17], [0.36, 0.34, 0.315]], core: [1, 0.7, 0.4], glow: '#ff8a34', dirt: 1, fireK: 1, puffs: 1 },
  powder: { art: ['boomA', 'boomA', 'burstB'], ramp: RAMP.powder, heat: 0, smoke: [[0.6, 0.57, 0.53], [0.74, 0.72, 0.68]], core: [1, 0.8, 0.55], glow: '#ffa858', dirt: 1.2, fireK: 0.8, puffs: 1.6 },
  fuel: { art: ['boomC', 'boomB', 'boomC'], ramp: RAMP.fire, heat: 0.02, smoke: [[0.075, 0.068, 0.062], [0.2, 0.19, 0.18]], core: [1, 0.66, 0.36], glow: '#ff7424', dirt: 0.4, fireK: 1.25, puffs: 1.3 },
  plasma: { art: ['boomB', 'burstA', 'boomC'], ramp: RAMP.plasma, heat: 0.03, smoke: [[0.2, 0.27, 0.42], [0.42, 0.5, 0.64]], core: [0.7, 0.88, 1], glow: '#6fd0ff', dirt: 0.5, fireK: 1, puffs: 0.6, spark: '#bfe6ff' }
};
// chimney smoke: wood and peat smoke (pale) up to the Gunpowder Age, coal smoke (grey) after
const FLUE = [[col('#b5afa6'), col('#dcd8d0')], [col('#6d6863'), col('#a39d95')]];

// glows: soft round lights that add to the picture
class Batch {
  // flat: lies on the ground instead of facing the camera
  constructor(scene, cap, flat = false) {
    this.cap = cap; this.n = 0; this.flat = flat;
    // per particle: position, velocity, life, age (negative: still waiting to appear), size from/to, alpha from/to, colour
    // from/to, spin, drag, gravity (negative: rises), stretch, shape (0 a soft glow, 1 a ring), wind share, ground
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
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const A = attribute('pA', 'vec4'), B = attribute('pB', 'vec4'), Cc = attribute('pC', 'vec4');
    // soft edges: the particle's distance from the camera goes to the fragment, which fades it where the ground or a wall
    // comes close behind it (no hard line where a glow cuts into a hill or a crater's bowl)
    const vDist = varyingProperty('float', 'vFxDist'), vSoft = varyingProperty('float', 'vFxSoft'), vMist = varyingProperty('float', 'vFxMist');
    m.fog = false; // (it would haze by the quad's own place, not the particle's)
    m.vertexNode = Fn(() => {
      const q = positionGeometry.xy, r = Cc.x, c = cos(r), s = sin(r);
      vMist.assign(mistPlain(A.xyz)); // (the mist between, by its middle)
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
    const soft = float(1).sub(smoothstep(0.35, 1, d));
    const ring = smoothstep(0.4, 0.8, d).mul(float(1).sub(smoothstep(0.8, 1, d))); // a band at the rim (a shock ring)
    const sceneD = perspectiveDepthToViewZ(viewportDepthTexture().x, cameraNear, cameraFar).negate();
    const fade = smoothstep(0, 1, sceneD.sub(vDist).div(vSoft));
    m.colorNode = vec4(B.rgb, B.w.mul(mix(soft.mul(soft), ring, Cc.z)).mul(fade).mul(float(1).sub(vMist.mul(0.55))));
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = flat ? 4 : 6;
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
    this.shape[i] = o && o.ring ? 1 : 0; this.wind[i] = o && o.wind != null ? o.wind : 0;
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
      const wk = this.wind[i] * dt && this.wind[i] * dt * (1 + gustOf(p[j], p[j + 2]) * 2.2); // (a gust sweeps along only what it passes over)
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

export function createFx(scene, mat, opt = {}) {
  const glow = new Batch(scene, 3000), pool = new Batch(scene, 400, true);
  // the cartoon cards: standing (T.up) and lying on the ground (T.flat)
  const T = createToon(scene, opt.sheet === undefined ? new URL('../assets/next/fx.json', import.meta.url).href : opt.sheet), up = T.up, flat = T.flat;
  // debris: small chunks that tumble and bounce (one rig draw); colour comes from the instance (a TEAM-flagged box)
  const ck = new Kit(5); ck.box(1, 1, 1, 0, -0.5, 0, '#ffffff', F.TEAM);
  const chunkPool = new Pool(scene, ck.geometry(), mat, { cap: 256 });
  const chunks = [];
  // the light of the biggest blasts: a few point lights, always in the scene (dark when unused) so materials never recompile
  // for them; none on the lower levels
  const lights = [], lit = [];
  let K = 1, nLights = 0;
  const shakes = []; // what is shaking the ground now: { v (strength), t, life, x, y, z }
  const wind = [5, -2.5]; // sim px per second: every column of smoke leans the same way
  const gyAt = (x, z) => fx.groundY ? fx.groundY(x, z) + 0.4 : 0.5;
  const pick = a => a[(Math.random() * a.length) | 0];
  // a puff of smoke or dust: size s0 to s1 across, a (0..1) how thick; whole at first, then eaten away in lumps
  const puff = (x, y, z, vx, vy, vz, life, s0, s1, a, c0, c1, o = {}) => up.add({ sheet: Math.random() < 0.3 ? 'smoke' : 'puff', fps: 0, x, y, z, vx, vy, vz, life, s0: s0 * 0.8, s1: s1 * 0.8, a: 1 - Math.pow(1 - a, 2), c0, c1, rot: rnd(-0.6, 0.6), spin: rnd(-0.25, 0.25), drag: 0.6, wind: 1, hold: 0.3, ...o });
  // a flame standing on its spot (h tall), licking for its life
  const flame = (x, y, z, h, life, o = {}) => up.add({ sheet: Math.random() < 0.5 ? 'flameA' : 'flameB', fps: 26, x, y, z, vy: h * 0.25, life, s0: h * 0.75, s1: h * 1.15, ay: 0.46, asp: rnd(0.95, 1.35) * (Math.random() < 0.5 ? -1 : 1), rot: rnd(-0.12, 0.12), cut: [0.3, 0.98], hold: 0.35, heat: [0, -0.12], wind: 0.5, pull: 0.3, ...o });
  const fx = {
    toon: T,
    level(k, n = 0) {
      K = k;
      if (n !== nLights) { // (changes with the graphics level only)
        while (lights.length < n) { const l = new THREE.PointLight('#ff9a4a', 0, 120, 2); l.castShadow = false; scene.add(l); lights.push(l); lit.push(null); }
        for (let i = 0; i < lights.length; i++) { lights[i].visible = i < n; lights[i].intensity = 0; lit[i] = null; }
        nLights = n;
      }
    },
    get wind() { return wind; },
    // the ground shakes at (x, y, z): v ~ 0.3 a bomb, 1 a howitzer's shell, 2+ a base strike. shake(felt): how hard it shakes for
    // whoever looks on, felt(x, y, z) = 0..1 how much of a shake there reaches the view (view.js shakeCam). Many at once do not
    // add up to one long earthquake: the hardest is what counts.
    addShake(v, x, y, z) { if (shakes.length > 40) shakes.shift(); shakes.push({ v, t: 0, life: 0.3 + 0.2 * v, x, y, z }); },
    shake(felt) { let q = 0; for (const s of shakes) { const v = s.v * (1 - s.t / s.life) ** 2 * felt(s.x, s.y, s.z); q += v * v; } return Math.min(3, Math.sqrt(q)); },
    // one cartoon card of its own (toon.js Toon.add), standing or lying; thin: thinned out on the lower levels like the rest
    card(o, thin = false) { if (!thin || Math.random() < K) up.add(o); },
    groundCard(o) { flat.add(o); },
    // rate: expected flames this frame (as many small licks as before, drawn as fewer, taller tongues); sz: size scale
    fire(x, y, z, rate, sz = 1) {
      let n = rate * K * 0.36; while (n > 0) { if (n < 1 && Math.random() > n) break; n--; flame(x + rnd(-2, 2) * sz, y - 1.5 * sz, z + rnd(-2, 2) * sz, rnd(11, 18) * sz, rnd(0.5, 0.9)); }
    },
    smoke(x, y, z, sz = 1, a = 0.5, dark = 0) {
      if (Math.random() > K) return;
      puff(x + rnd(-2, 2), y, z + rnd(-2, 2), rnd(2, 7), rnd(8, 16), rnd(-2, 3), rnd(2, 3.6), 4 * sz, 15 * sz, a, dark ? SOOT[0] : SMOKE[0], dark ? SOOT[1] : SMOKE[1], { drag: 0.35 });
    },
    // a soft puff from a chimney: small at the mouth, drifting and spreading as it rises (coal: Ages 3 and up)
    chimney(x, y, z, sz = 1, coal = 0) {
      if (Math.random() > K) return;
      const c = FLUE[coal ? 1 : 0];
      puff(x + rnd(-0.5, 0.5) * sz, y, z + rnd(-0.5, 0.5) * sz, rnd(1.5, 4.5), rnd(6, 10) * sz, rnd(-1, 2), rnd(2.6, 4.2), 2 * sz, 9 * sz, coal ? 0.6 : 0.5, c[0], c[1], { drag: 0.25 });
    },
    dust(x, y, z, sz = 1, a = 0.5) {
      if (Math.random() > K) return;
      puff(x, y, z, rnd(-8, 8), rnd(2, 8), rnd(-8, 8), rnd(0.8, 1.7), sz * 0.8, sz * 2, a, DUST[0], DUST[1], { drag: 1.4, shade: 0.6 });
    },
    // foam on the water: a low white puff that spreads and breaks up (a ship's wake, a torpedo's run, a hull going down)
    foam(x, y, z, sz = 1, a = 0.55) {
      if (Math.random() > K) return;
      flat.add({ sheet: 'puff', fps: 0, x: x + rnd(-0.6, 0.6) * sz, y, z: z + rnd(-0.6, 0.6) * sz, vx: rnd(-1.5, 1.5), vz: rnd(-1.5, 1.5), life: rnd(1.4, 2.6), s0: sz * 1.4, s1: sz * 4, a: Math.min(1, a * 1.3), c0: FOAM[0], c1: FOAM[1], rot: rnd(0, 6.28), spin: rnd(-0.2, 0.2), hold: 0.15, shade: 0.82, drag: 1.2 });
    },
    // a blast in water: a jet and a crown of spray thrown up and falling back, rings of foam running out, drops
    splash(x, y, z, k = 1) {
      const q = Math.sqrt(k), gy = y + 0.3;
      up.add({ sheet: 'splash', x, y: y - 1.2 * k, z, life: rnd(0.95, 1.15) * (0.8 + 0.2 * q), s0: 36 * k, s1: 42 * k, asp: rnd(0.9, 1.15) * (Math.random() < 0.5 ? -1 : 1), ay: 0.37, c0: FOAM[0], c1: FOAM[1], shade: 0.5, cut: [0.3, 0.7], hold: 0.6, pull: 0.12 });
      for (let i = 0; i < 2; i++) flat.add({ sheet: 'ring', fps: 0, x, y: y + 0.35 + i * 0.1, z, life: 1.1 + i * 0.7, s0: 6 * k, s1: (30 + i * 20) * k, a: 0.95 - i * 0.25, c0: FOAM[0], c1: FOAM[1], rot: rnd(0, 6.28), shade: 0.85, cut: [0.3, 1], hold: 0.2, delay: 0.08 + i * 0.16 });
      for (let i = 0; i < 7 * k * K; i++) { const a = Math.random() * 6.283, sp = rnd(10, 26) * q; puff(x, y + 2, z, Math.cos(a) * sp, rnd(24, 46) * q, Math.sin(a) * sp, rnd(0.7, 1.2), rnd(1.2, 2.4) * q, rnd(0.8, 1.6) * q, 0.95, FOAM[0], FOAM[1], { grav: 72, drag: 0.3, gy, wind: 0.2, shade: 0.7, sheet: 'puff', hold: 0.7 }); }
      fx.flash(x, y + 2, z, '#dff4ff', 6 * k, 0.08);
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
    exhaust(x, y, z, vx, vy, vz, life, s0, s1, a, c) { if (Math.random() > K) return; puff(x, y, z, vx, vy, vz, life, s0 * 1.1, s1, a, c, c, { drag: 0.5, shade: 0.6 }); },
    // the trail of a rocket or a missile: fire at its tail that cools into a line of smoke
    trail(x, y, z, vx, vy, vz, sz = 1, c = null, ramp = RAMP.fire, last = 1) {
      if (Math.random() > Math.max(0.5, K)) return;
      puff(x, y, z, vx + rnd(-1.5, 1.5), vy + rnd(-1.5, 1.5), vz + rnd(-1.5, 1.5), rnd(0.9, 1.5) * last, 2.4 * sz, 6.5 * sz, 0.8, c || SMOKE[0], c || SMOKE[1], { heat: [0.62, 0.62 - 2 * last], ramp, drag: 1.2, hold: 0.25, shade: 0.55 });
    },
    // one stretch of the smoke an artillery shell leaves along its arc (view.js shellTrail): a thin streak, len long, lying along
    // (ux, uy, uz), that hangs in the air, swells a little and breaks up. Never thinned out by chance (that would
    // tear holes in the line): the view lays fewer, longer ones instead (thin)
    streak(x, y, z, ux, uy, uz, len, sz = 1) {
      const s0 = rnd(1.7, 2.4) * sz, c = SHELLSMOKE, q = 0.6; // (turned over and mirrored by chance: the same lump again and again looks like a rope)
      up.add({ sheet: Math.random() < 0.4 ? 'smoke' : 'puff', fps: 0, along: true, x: x + rnd(-0.3, 0.3) * sz, y: y + rnd(-0.3, 0.3) * sz, z: z + rnd(-0.3, 0.3) * sz, vx: ux * 6 + rnd(-q, q), vy: uy * 6 + rnd(-q, q), vz: uz * 6 + rnd(-q, q), life: rnd(0.7, 1.25), s0, s1: rnd(4.2, 6.2) * sz, asp: len * rnd(1.6, 2) / s0 * (Math.random() < 0.5 ? -1 : 1), rot: Math.random() < 0.5 ? Math.PI : 0, a: 0.85, c0: c[0], c1: c[1], cut: [0.26, 1.05], hold: 0.12, wind: 0.8, shade: 0.76, pull: 0 });
    },
    get thin() { return Math.max(0.5, K) * (up.n > up.cap * 0.55 ? 0.5 : 1); }, // the share of streaks to lay: fewer on the lower levels, and with the air full of smoke already
    stretchLast(k) { if (glow.last != null) glow.str[glow.last] = Math.max(1.01, k); },
    // one glow of its own (the Vesper cannon's charge, bolts and bursts, view.js): o = { x, y, z, vx, vy, vz, life, s0, s1, a0,
    // a1, c0, c1 (linear rgb), drag, grav, gy, str, spin, delay }; thin: thinned out on the lower levels like the rest
    emit(o, thin = true) {
      if (thin && Math.random() > K) return;
      glow.add(o.x, o.y, o.z, o.vx || 0, o.vy || 0, o.vz || 0, o.life, o.s0, o.s1 != null ? o.s1 : o.s0, o.a0 != null ? o.a0 : 1, o.a1 || 0, o.c0, o.c1, o);
    },
    tracer(x, y, z, vx, vy, vz, life, c = '#ffe09a', size = 1.1) { glow.add(x, y, z, vx, vy, vz, life, size, size, 0.95, 0.8, col(c), col(c), { drag: 0, str: 7, spin: 0 }); },
    // a bullet's tracer: a bright dart with a tail, flying from its muzzle (len long, on the ramp of its kind of shot)
    dart(x, y, z, vx, vy, vz, life, len = 8, ramp = RAMP.fire) {
      up.add({ sheet: 'trace', fps: 0, along: true, x, y, z, vx, vy, vz, life, s0: len * 0.25, s1: len * 0.25, heat: [0.08, 0], cut: [0.25, 0.3], ramp, pull: 0 });
      glow.add(x, y, z, vx, vy, vz, life, len * 0.16, len * 0.16, 0.5, 0.4, FIRE[0], FIRE[0], { drag: 0, str: 6, spin: 0 });
    },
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
      flat.add({ sheet: 'ring', fps: 0, x, y: y + 0.5, z, life: life * 1.4, s0: r0, s1: r1, a: Math.min(1, a * 1.6), c0: c ? col(c) : DUST[0], c1: c ? col(c) : DUST[1], rot: rnd(0, 6.28), spin: rnd(-0.3, 0.3), cut: [0.42, 1.02], hold: 0.1, shade: 0.75 });
    },
    // glowing bits that arc out and fall, cooling from yellow to red
    embers(x, y, z, n = 8, speed = 30, c = '#ffcf6a') {
      const gy = gyAt(x, z), c0 = col(c);
      for (let i = 0; i < n * K; i++) { const a = Math.random() * 6.283, e = rnd(0.5, 1.4), sp = rnd(0.3, 1) * speed; glow.add(x, y, z, Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp, Math.sin(a) * Math.cos(e) * sp, rnd(0.8, 1.8), rnd(0.9, 1.5), 0.4, 1, 0.2, c0, [0.9, 0.18, 0.04], { grav: 30, drag: 0.9, str: 1.6, gy }); }
    },
    // one puff of a smoke column (a burning wreck, a fire): rises, swells, leans with the wind and breaks up
    plume(x, y, z, sz = 1, a = 0.55, dark = 1, life = 5) {
      if (Math.random() > Math.max(0.35, K) * 0.6) return;
      const v = rnd(0.85, 1.2), c0 = dark ? sc3(SOOT[0], v) : SMOKE[0], c1 = dark ? sc3(SOOT[1], v) : SMOKE[1];
      puff(x + rnd(-1.5, 1.5) * sz, y, z + rnd(-1.5, 1.5) * sz, rnd(-1.5, 1.5), rnd(9, 15) * Math.sqrt(sz), rnd(-1.5, 1.5), life * rnd(0.6, 0.9), 5 * sz, 17 * sz, Math.min(0.95, a * 1.3), c0, c1, { drag: 0.25, grav: -1.5, wind: 1.3, hold: 0.25 });
    },
    // flames licking up from a spot (a burning hull, a downed plane): rate as for fire()
    flames(x, y, z, rate, sz = 1) {
      let n = rate * K * 0.34; while (n > 0) { if (n < 1 && Math.random() > n) break; n--; flame(x + rnd(-1.5, 1.5) * sz, y - 1.5 * sz, z + rnd(-1.5, 1.5) * sz, rnd(14, 23) * sz, rnd(0.55, 0.95)); }
    },
    // a blast: a flash, a drawn explosion that burns out into smoke, light on the ground, a ring of dust, dirt thrown up, sparks,
    // smoke, debris; k ~ 1 for a shell, 3+ for a heavy bomb. o.style: 'he' (default), 'powder' (Ages 1-2), 'fuel' (a vehicle
    // going up), 'plasma' (Techgothic); o.burn: incendiary (more fire, black smoke, embers); o.air: an air burst (no ground);
    // o.flash, o.cols, o.chunks false
    blast(x, y, z, k = 1, o = {}) {
      const st = STY[o.style] || (o.burn ? STY.fuel : STY.he), q = Math.sqrt(k), cnt = n => Math.max(1, Math.round(n * K));
      const air = !!o.air, S = 28 * Math.pow(k, 0.74) * (0.7 + 0.3 * st.fireK), life = rnd(0.72, 0.86) * (0.78 + 0.22 * q);
      if (!air && fx.onBlast) fx.onBlast(x, z, S); // (it blows the low fog aside: mist.js)
      // the flash: a hot core for an instant, and its halo
      glow.add(x, y + 4 * q, z, 0, 0, 0, 0.06, S * 0.3, S * 0.5, 0.45, 0, o.flash ? col(o.flash) : st.core, st.core, { spin: 0 });
      glow.add(x, y + 5 * q, z, 0, 0, 0, 0.26 + 0.05 * q, S * 0.9, S * 1.25, 0.2, 0, o.flash ? col(o.flash) : col(st.glow), col(st.glow), { spin: 0 });
      // the explosion itself (and for the biggest ones more of them, budding off its sides)
      const boom = (bx, by, bz, s, l, delay, art) => up.add({ sheet: art, x: bx, y: by, z: bz, vy: 3 * q, life: l, s0: s * 0.8, s1: s * 1.12, ease: 3, rot: rnd(-0.35, 0.35) + (Math.random() < 0.25 ? Math.PI : 0), asp: Math.random() < 0.5 ? -1 : 1, c0: st.smoke[0], c1: st.smoke[1], ramp: st.ramp, heat: [st.heat, st.heat - 0.04], cut: [0.3, 1.02], hold: 0.34, wind: 0.3, pull: 0.32, delay });
      boom(x, y + (air ? 0 : S * 0.2), z, S, life, 0, pick(st.art));
      for (let i = 0, n = k >= 1.8 ? cnt(Math.min(5, 1.6 * q)) : 0; i < n; i++) { const a = i / n * 6.283 + rnd(-0.5, 0.5), r = S * rnd(0.2, 0.32); boom(x + Math.cos(a) * r, y + S * rnd(0.06, 0.3), z + Math.sin(a) * r * 0.8, S * rnd(0.45, 0.65), life * rnd(0.7, 0.95), rnd(0.04, 0.2), pick(st.art)); }
      // streaks of fire thrown out of it in the first instant
      if (k >= 0.8) up.add({ sheet: 'hit', x, y: y + S * 0.18, z, life: 0.17 + 0.04 * q, s0: S * 0.45, s1: S * 0.95, rot: rnd(0, 6.28), cut: [0.4, 0.6], ramp: st.ramp, pull: 0.3 });
      // light: a glowing pool on the ground, and a real light for the bigger ones (on the higher levels)
      const kl = Math.min(k, 6.4); // (the widest blasts are wider, not brighter)
      if (!air) fx.groundGlow(x, y, z, 17 * kl, o.flash || st.glow, 0.24 + 0.05 * kl, 0.32);
      if (k >= 1.2 || o.light) fx.light(x, y + 14 * q, z, o.flash || st.glow, 1 + kl, 90 * q, 0.28 + 0.06 * kl); // (high over it: whoever stands next to it is lit, not burnt white)
      if (!air) {
        // the shock: a ring of dust racing out along the ground, and a fainter, wider one for big blasts
        fx.ring(x, y, z, S * 0.25, S * 1.15, 0.34 + 0.05 * q, 0.34, '#8f7a58');
        if (k >= 2) fx.ring(x, y + 0.2, z, S * 0.5, S * 2, 0.5 + 0.08 * q, 0.16, '#a89472');
        // clods and dust thrown up in a cone, falling back
        const gy = gyAt(x, z);
        for (let i = 0, n = cnt(2.2 * q * st.dirt); i < n; i++) up.add({ sheet: 'dirt', fps: 0, x: x + rnd(-2, 2) * q, y: y + 3 * q, z: z + rnd(-2, 2) * q, vx: rnd(-6, 6) * q, vy: rnd(18, 32) * q, vz: rnd(-6, 6) * q, life: rnd(0.7, 1), s0: 8 * q, s1: 20 * q, rot: rnd(0, 6.28), c0: DIRT[0], c1: DIRT[1], cut: [0.35, 0.95], hold: 0.5, grav: 62, shade: 0.6, pull: 0.3 });
        for (let i = 0, n = cnt(5 * q * st.dirt); i < n; i++) {
          const a = Math.random() * 6.283, sp = rnd(5, 16) * q, c0 = Math.random() < 0.5 ? DIRT[0] : DIRT[1];
          puff(x + rnd(-2, 2) * q, y + rnd(0, 2) * q, z + rnd(-2, 2) * q, Math.cos(a) * sp, rnd(26, 46) * q, Math.sin(a) * sp, rnd(0.8, 1.2), rnd(2, 3.4) * q, rnd(4, 6) * q, 0.95, c0, DIRT[1], { grav: 62, drag: 0.5, gy, wind: 0.4, hold: 0.55 });
        }
        for (let i = 0, n = cnt(6 * q); i < n; i++) { const a = i / Math.max(1, n) * 6.283 + rnd(-0.3, 0.3), sp = rnd(16, 28) * q; puff(x + Math.cos(a) * 3 * q, y + 1.2 * q, z + Math.sin(a) * 3 * q, Math.cos(a) * sp, rnd(1, 4), Math.sin(a) * sp, rnd(0.8, 1.4), 4 * q, 10 * q, 0.6, DUST[0], DUST[1], { drag: 2.4, shade: 0.6, hold: 0.15 }); }
      }
      // sparks and glowing bits
      fx.spark(x, y + 2 * q, z, 5 * q, 50 * q, st.spark);
      if (o.burn || o.style === 'fuel') fx.embers(x, y + 3 * q, z, 7 * q, 28 * q);
      // smoke: puffs that leave the fireball still burning, cool as they rise and drift off
      for (let i = 0, n = cnt(4.5 * q * st.puffs * (o.burn ? 1.4 : 1)); i < n; i++) {
        const a = Math.random() * 6.283, sp = rnd(3, 9) * q;
        puff(x + Math.cos(a) * 3 * q, y + rnd(4, 9) * q, z + Math.sin(a) * 3 * q, Math.cos(a) * sp, rnd(9, 18) * q, Math.sin(a) * sp, rnd(1.5, 2.6) * (0.8 + 0.2 * q),
          rnd(4.5, 6.5) * q, rnd(10, 14) * q, 0.85, st.smoke[0], st.smoke[1], { drag: 1.2, grav: -3, delay: rnd(0.15, 0.4), ramp: st.ramp, heat: [0.42 * st.fireK, -1.6], hold: 0.25 });
      }
      if (o.chunks !== false) fx.chunks(x, y + 2, z, Math.round(3 * q), 22 * q, o.cols || ['#6b5636', '#7d6a4f', '#4d4036']);
      if (k >= 2) fx.addShake(0.25 * (kl - 1), x, y, z);
    },
    // a short burst of light that lights the models round it (a blast's fireball); only on the levels that have lights
    light(x, y, z, c, power = 2, range = 80, life = 0.3) {
      if (!nLights) return;
      let i = lit.findIndex(l => !l); if (i < 0 || i >= nLights) { let lo = 1e9; for (let j = 0; j < nLights; j++) { const l = lit[j]; const v = l ? l.p * (1 - l.t / l.life) : 0; if (v < lo) { lo = v; i = j; } } }
      if (i < 0 || i >= nLights) return;
      const L = lights[i]; L.position.set(x, y, z); L.color.set(c); L.distance = range;
      lit[i] = { t: 0, life, p: power * 70 };
    },
    // a muzzle flash: a tongue of fire along the way it shoots (dx, dy, dz), its halo, and gun smoke (Age 1-2 black powder: a
    // whole white cloud of it); big ~ 1 for a rifle, 2.2 for a tank's gun; ramp: energy weapons flash in their own colour
    muzzle(x, y, z, dx, dz, big = 1, powder = false, dy = 0, ramp = RAMP.fire, smoke = true) {
      const s = big < 1.5 ? 4.6 * big : 4.2 * big, plasma = ramp === RAMP.plasma;
      up.add({ sheet: 'flash', fps: 0, x, y, z, dir: [dx, dy, dz], life: big < 1.5 ? 0.08 : 0.12, s0: s * 0.75, s1: s * 1.25, ax: 0.48, asp: rnd(0.85, 1.25), cut: [0.3, 0.8], hold: 0.35, heat: [0.05, -0.08], ramp: powder ? RAMP.powder : ramp, pull: 0.6 });
      glow.add(x + dx * s * 0.6, y + dy * s * 0.6, z + dz * s * 0.6, 0, 0, 0, 0.08, s * 1.5, s * 2.2, big < 1.5 ? 0.3 : 0.45, 0, plasma ? [0.4, 0.75, 1] : FIRE[0], plasma ? [0.2, 0.5, 1] : FIRE[1], { spin: 0 });
      if (big >= 1.5) { fx.light(x + dx * 6, y + 10, z + dz * 6, plasma ? '#7cc8ff' : '#ffb060', 0.5 * big, 46 * Math.sqrt(big), 0.12); }
      const n = !smoke ? 0 : powder ? (big > 1.5 ? 5 : 2) : big > 1.5 ? 2 : Math.random() < 0.3 ? 1 : 0;
      for (let i = 0; i < n; i++) {
        if (Math.random() > K && i) continue;
        const v = rnd(5, 18) * (powder ? 1.2 : 1) * Math.sqrt(big);
        puff(x + dx * (1 + i * 1.4) * big, y + dy * i, z + dz * (1 + i * 1.4) * big, dx * v + rnd(-3, 3), rnd(1.5, 5), dz * v + rnd(-3, 3), powder ? rnd(1.3, 2.3) : rnd(0.5, 0.9), 2.4 * big, (powder ? 8.5 : 5) * big, powder ? 0.75 : 0.5, GUNSMOKE[0], GUNSMOKE[1], { drag: 1.8, shade: 0.62 });
      }
    },
    // a shot striking home: 'metal' (a penetrator on armour: a star of streaks, a glint), 'ping' (a bullet or a blade off steel)
    // or 'flesh' (a puff of dust); s its size, ramp the colour of its fire
    strike(x, y, z, kind = 'metal', s = 8, ramp = RAMP.steel) {
      if (kind === 'metal') up.add({ sheet: 'hit', x, y, z, life: 0.26, s0: s, s1: s * 1.5, rot: rnd(0, 6.28), cut: [0.2, 0.45], ramp, pull: 0.8 });
      else if (kind === 'ping') { up.add({ sheet: 'impact', x, y, z, life: 0.2, s0: s, s1: s * 1.35, rot: rnd(0, 6.28), cut: [0.2, 0.45], ramp, pull: 0.8 }); if (Math.random() < 0.6) up.add({ sheet: 'glint', fps: 0, x, y, z, life: 0.12, s0: s * 0.7, s1: s * 0.4, rot: rnd(0, 6.28), cut: [0.25, 0.8], ramp, pull: 0.9 }); }
      else puff(x, y, z, rnd(-4, 4), rnd(3, 8), rnd(-4, 4), rnd(0.35, 0.6), s * 0.35, s, 0.6, DUST[0], DUST[1], { drag: 2, shade: 0.6 });
    },
    // a crackle of electricity round a spot (EMP, a storm's strike, a struck machine)
    crackle(x, y, z, s = 10, n = 3, ramp = RAMP.plasma, wait = 0) {
      for (let i = 0; i < n; i++) up.add({ sheet: 'arc', fps: 0, x: x + rnd(-0.3, 0.3) * s, y: y + rnd(-0.1, 0.4) * s, z: z + rnd(-0.3, 0.3) * s, life: rnd(0.08, 0.16), s0: s, s1: s * 1.15, rot: rnd(0, 6.28), cut: [0.22, 0.6], heat: [0.1, 0], ramp, pull: 0.6, delay: wait + i * rnd(0.03, 0.09) });
    },
    // a stroke of lightning from a to b ([x, y, z]), w high: two forks flickering one after the other, in a glow
    bolt(a, b, w = 12, ramp = RAMP.plasma) {
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d) || 1, m = { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, z: (a[2] + b[2]) / 2 };
      for (let i = 0; i < 3; i++) up.add({ sheet: 'bolt', fps: 0, ...m, dir: d, life: 0.09 + 0.03 * i, delay: i * 0.05, s0: w * (1 - i * 0.18), s1: w * (0.9 - i * 0.18), asp: L / (w * (1 - i * 0.18) * 4), cut: [0.16, 0.5], heat: [0.14, 0], ramp, pull: 0.3 });
      glow.add(b[0], b[1], b[2], 0, 0, 0, 0.16, w * 1.2, w * 1.6, 0.5, 0, [0.6, 0.85, 1], [0.3, 0.55, 1], { spin: 0 });
    },
    // a wave of energy running out over the ground from r0 to r1 (an EMP)
    wave(x, y, z, r0, r1, life = 0.5, ramp = RAMP.plasma) { flat.add({ sheet: 'ring', fps: 0, x, y: y + 1.2, z, life, s0: r0, s1: r1, rot: rnd(0, 6.28), spin: 1.5, heat: [0.62, 0.1], cut: [0.34, 1.02], hold: 0.25, ramp, c0: [0.3, 0.55, 0.9] }); },
    // a flak shell bursting in the air: a small fireball, black smoke that hangs there, splinters
    airburst(x, y, z, s = 1) {
      up.add({ sheet: 'burstB', x, y, z, life: 0.34, s0: 15 * s, s1: 22 * s, rot: rnd(0, 6.28), cut: [0.3, 0.8], hold: 0.5, c0: SOOT[1], pull: 0.4 });
      glow.add(x, y, z, 0, 0, 0, 0.09, 7 * s, 11 * s, 0.7, 0, FIRE[0], FIRE[1], { spin: 0 });
      for (let i = 0; i < 3; i++) puff(x + rnd(-2.5, 2.5) * s, y + rnd(-2, 2) * s, z + rnd(-2.5, 2.5) * s, rnd(-3, 3), rnd(0, 3), rnd(-3, 3), rnd(1.1, 2), 4 * s, 11 * s, 0.9, SOOT[0], SOOT[1], { drag: 1.5, delay: 0.05 + i * 0.04, heat: [0.5, -2.4], hold: 0.35 });
      fx.spark(x, y, z, 5, 46);
    },
    step(dt, cam) {
      for (let i = shakes.length - 1; i >= 0; i--) if ((shakes[i].t += dt) >= shakes[i].life) shakes.splice(i, 1);
      glow.step(dt, cam, wind); pool.step(dt, cam, wind); up.step(dt, cam, wind); flat.step(dt, cam, wind);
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
          if (c.smoke && Math.random() < dt * 26 * c.smoke * K) puff(c.x, c.y, c.z, 0, 2, 0, rnd(0.5, 0.9), 1.8 * c.s, 4 * c.s, 0.8, SOOT[0], SOOT[1], { drag: 1, heat: [0.5, -1.8] }); // a burning piece trails fire and smoke
          if (c.y < gy) { c.y = gy; c.vy *= -0.25; c.vx *= 0.5; c.vz *= 0.5; c.sy *= 0.5; c.sr *= 0.5; if (Math.abs(c.vy) < 3) c.vy = 0; }
        }
        const fade = c.t > c.life - 0.6 ? (c.life - c.t) / 0.6 : 1;
        chunkPool.put(c.x, c.y - (1 - fade) * 1.5, c.z, c.yaw, c.s, 0, 0, 0, c.c[0], c.c[1], c.c[2], 0, 0, c.rot, 0, 1e5);
      }
      chunkPool.end();
    },
    groundY: null, // the ground's height at world (x, z), set by the view (debris lands on hills)
    clear() { glow.clear(); pool.clear(); up.clear(); flat.clear(); chunks.length = shakes.length = 0; for (let i = 0; i < lights.length; i++) { lit[i] = null; lights[i].intensity = 0; } },
    stats() { return { glow: glow.n, puff: up.n, ground: pool.n + flat.n, chunks: chunks.length, lights: lit.filter(Boolean).length, sheet: T.ready }; }
  };
  // steam: pale puffs that rise slowly, swell and break up (a blast boiling a pond, a pond bed still hot after it dried; world.js)
  const STEAM = [col('#f6f8f8'), col('#e4e9eb')];
  fx.steam = (x, y, z, sz = 1, a = 0.5, up = 1) => {
    if (Math.random() > K) return;
    puff(x + rnd(-2, 2) * sz, y + 3 * sz, z + rnd(-2, 2) * sz, rnd(-2.5, 2.5), rnd(7, 15) * Math.sqrt(sz) * up, rnd(-2.5, 2.5), rnd(2.2, 4), 5 * sz, 20 * sz, a, STEAM[0], STEAM[1], { drag: 0.8, shade: 0.75, hold: 0.15 }); // (born a puff's half-width up, so the ground doesn't cut it)
  };
  return fx;
}
