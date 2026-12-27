// Lanefront "next" renderer: particles, flying debris and the light of explosions.
// The bodies of the effects (fire, smoke, dust, blasts, muzzle flashes, hits, splashes) are cartoon cards drawn from the free
// effect packs (toon.js); their light is two glowing batches here, each a single draw however many particles fly: billboards
// that glow (additive: flashes, sparks, embers, tracers, plasma) and pools of light lying on the ground. Chunks of debris are
// drawn through the rig material (one draw), and a few point lights flash with the biggest blasts on the higher graphics
// levels. The CPU moves the particles and writes one buffer per batch per frame. The graphics level's fx share thins out what
// is emitted.
import * as THREE from 'three/webgpu';
import { attribute, vec2, vec3, vec4, float, positionGeometry, cameraViewMatrix, cameraProjectionMatrix, length, smoothstep, sin, cos, mix, Fn, uv, varyingProperty } from 'three/tsl';
import { Pool } from './rig.js';
import { Kit, F, col } from './kit.js';
import { createToon, LARGE, RAMP } from './toon.js';
import { AIR, gustOf, mistPlain } from './air.js';
import { behind } from './frame.js';
import { LAMP } from './light.js';

export { RAMP };
const rnd = (a, b) => a + Math.random() * (b - a);
// (colours are linear; smoke's is that of its lit side)
const FIRE = [col('#ffd27a'), col('#ff7a2a')], SMOKE = [col('#8d8780'), col('#b5aea5')], SOOT = [[0.055, 0.05, 0.047], [0.17, 0.16, 0.15]], DUST = [col('#a8946f'), col('#c4b593')], FOAM = [[0.74, 0.83, 0.88], [0.62, 0.74, 0.8]];
const SHELLSMOKE = [col('#d6d4d0'), col('#bdbdbb')], GUNSMOKE = [[0.86, 0.84, 0.8], [0.74, 0.72, 0.7]], DIRT = [[0.15, 0.1, 0.062], [0.3, 0.235, 0.16]]; // (black powder's white smoke; earth thrown up)
// the halo of a shot by its ramp of fire: inner, outer (linear), and the light it throws
const HALO = { [RAMP.holy]: [[0.7, 1, 0.3], [0.35, 0.8, 0.1], '#b8f060'], [RAMP.blood]: [[1, 0.36, 0.16], [1, 0.14, 0.04], '#ff6a3a'], [RAMP.serum]: [[0.55, 1, 0.16], [0.24, 0.8, 0.05], '#a4f040'], [RAMP.plasma]: [[0.4, 0.75, 1], [0.2, 0.5, 1], '#7cc8ff'], [RAMP.leaf]: [[0.6, 1, 0.3], [0.3, 0.8, 0.15], '#a6f060'], [RAMP.moon]: [[0.75, 0.85, 1], [0.45, 0.58, 1], '#dce8ff'], [RAMP.sun]: [[1, 0.8, 0.35], [1, 0.55, 0.15], '#ffd878'], [RAMP.crystal]: [[0.3, 1, 0.82], [0.1, 0.75, 0.62], '#4df0d6'], [RAMP.star]: [[0.8, 0.45, 1], [0.45, 0.22, 1], '#c98bff'], [RAMP.fire]: [FIRE[0], FIRE[1], '#ffb060'], [RAMP.powder]: [FIRE[0], FIRE[1], '#ffb060'], [RAMP.forge]: [[1, 0.72, 0.3], [1, 0.36, 0.08], '#ffb050'], [RAMP.molten]: [[1, 0.66, 0.24], [1, 0.26, 0.04], '#ff9a3c'] };
const sc3 = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
// how each kind of blast looks: which drawn explosions, on which ramp of fire colours and how much hotter or cooler, its smoke
// (fresh, thinned), the flash's core, the light it throws, how much dirt and how much fire
// he: shells, bombs and rockets; powder: black-powder shells and grenades (Ages 1-2: more white smoke, less fire); fuel: a
// vehicle's fuel and ammunition going up (a rolling fireball, black smoke); plasma: Techgothic energy (blue-white, no soot).
// A race with shots of its own brings its own rows (shots-elf.js); hold, life: how soon it breaks up, how long it takes
const STY = {
  he: { art: ['boomA', 'boomA', 'boomB'], ramp: RAMP.blast, heat: 0, smoke: [[0.2, 0.185, 0.17], [0.36, 0.34, 0.315]], core: [1, 0.7, 0.4], glow: '#ff8a34', dirt: 1, fireK: 1, puffs: 1 },
  powder: { art: ['boomA', 'boomA', 'burstB'], ramp: RAMP.powder, heat: 0, smoke: [[0.6, 0.57, 0.53], [0.74, 0.72, 0.68]], core: [1, 0.52, 0.18], glow: '#ffa858', dirt: 1.2, fireK: 0.8, puffs: 1.6 },
  fuel: { art: ['boomC', 'boomB', 'boomC'], ramp: RAMP.blast, heat: 0.02, smoke: [[0.075, 0.068, 0.062], [0.2, 0.19, 0.18]], core: [1, 0.66, 0.36], glow: '#ff7424', dirt: 0.4, fireK: 1.25, puffs: 1.3, star: 'burstB', rim: [0.5, 0.12, 0.03] },
  plasma: { art: ['boomB', 'burstA', 'boomC'], ramp: RAMP.plasma, heat: -0.05, smoke: [[0.2, 0.27, 0.42], [0.42, 0.5, 0.64]], core: [0.2, 0.55, 1], glow: '#6fd0ff', dirt: 0.5, fireK: 1, puffs: 0.6, spark: '#8fd6ff', star: 'burstA', rim: [0.1, 0.2, 0.95] }
};
// the cloud a blast leaves over its spot (blast's o.cloud), in rows of billows: n how many, d how far out, h how high, s how wide
// (in fireballs), k how light, life how long they hang (s), hot how much they still burn as they leave the fire and cool how fast that
// goes, at when they come out of it, drag how soon they stop, wide: stretched sideways, vary: how uneven their size is, c: colours of
// their own (fresh, thinned)
const CREAM = [[0.66, 0.635, 0.6], [0.82, 0.8, 0.765]]; // (black powder's smoke once it has cooled)
const CLOUD = {
  // black powder burns to smoke: a fat white bank rolls out of the fire, dirty at its foot, bright on top
  bank: [
    { n: 9, d: 0.4, h: 0.12, s: 0.5, k: 0.78, life: 4.4, hot: 0.2, at: 0.03, c: CREAM }, { n: 1, d: 0.12, h: 0.16, s: 0.55, k: 0.85, life: 4.6, hot: 0.3, at: 0.05, c: CREAM }, { n: 4, d: 0.2, h: 0.35, s: 0.6, k: 1.1, life: 5, hot: 0.34, at: 0.08, c: CREAM },
    { n: 2, d: 0.12, h: 0.6, s: 0.5, k: 1.3, life: 5.4, hot: 0.38, at: 0.14, c: CREAM }, { n: 11, d: 0.54, h: 0.08, s: 0.25, k: 0.9, life: 3.4, hot: 0, at: 0.05, c: CREAM }
  ],
  // a bomb: earth and smoke stand up in a column; those of a stick join into one wall
  wall: [
    { n: 10, d: 0.4, h: 0.06, s: 0.27, k: 0.95, life: 2.9, hot: 0, at: 0.02, wide: 1.3, c: DIRT }, { n: 6, d: 0.28, h: 0.3, s: 0.46, k: 0.88, life: 3.2, hot: 0.3, at: 0.05 },
    { n: 4, d: 0.2, h: 0.62, s: 0.44, k: 1.1, life: 3.5, hot: 0.36, at: 0.09 }, { n: 3, d: 0.13, h: 0.92, s: 0.34, k: 1.35, life: 3.7, hot: 0.36, at: 0.13 }
  ],
  // the ICBM: a skirt of dust runs out along the ground, a stem climbs out of it, the cap rolls over on top, still burning inside
  mushroom: [
    { n: 24, d: 0.62, h: 0.04, s: 0.2, k: 0.95, life: 3.7, hot: 0, at: 0.03, drag: 1.8, wide: 1.3, vary: 0.35, c: DUST }, { n: 18, d: 0.49, h: 0.05, s: 0.17, k: 0.8, life: 3.3, hot: 0, at: 0.02, drag: 1.8, wide: 1.3, vary: 0.35, c: DUST }, { n: 7, d: 0.17, h: 0.1, s: 0.3, k: 0.95, life: 6.6, hot: 0.4, at: 0.05, drag: 1.8 }, { n: 1, d: 0, h: 0.16, s: 0.34, k: 0.95, life: 6.6, hot: 0.42, at: 0.05, drag: 1.8 },
    { n: 3, d: 0.06, h: 0.34, s: 0.24, k: 1.05, life: 7, hot: 0.46, at: 0.1, drag: 1.6, cool: 0.3 }, { n: 3, d: 0.06, h: 0.52, s: 0.23, k: 1.1, life: 7, hot: 0.48, at: 0.1, drag: 1.6, cool: 0.28 }, { n: 3, d: 0.06, h: 0.7, s: 0.24, k: 1.1, life: 7, hot: 0.5, at: 0.1, drag: 1.6, cool: 0.26 },
    { n: 10, d: 0.34, h: 0.92, s: 0.3, k: 0.85, life: 7.4, hot: 0.52, at: 0.1, drag: 1.6, cool: 0.24 }, { n: 1, d: 0, h: 0.96, s: 0.42, k: 1, life: 7.4, hot: 0.5, at: 0.1, drag: 1.6, cool: 0.25 }, { n: 7, d: 0.21, h: 1.08, s: 0.38, k: 1.35, life: 7.8, hot: 0.5, at: 0.12, drag: 1.6, cool: 0.26 }, { n: 4, d: 0.12, h: 1.2, s: 0.34, k: 1.65, life: 8, hot: 0.48, at: 0.14, drag: 1.6, cool: 0.28 }
  ]
};
// chimney smoke: wood and peat smoke (pale) up to the Gunpowder Age, coal smoke (grey) after
const FLUE = [[col('#b5afa6'), col('#dcd8d0')], [col('#6d6863'), col('#a39d95')]];

// glows: soft round lights that add to the picture
class Batch {
  // flat: lies on the ground instead of facing the camera. both: to be seen from above too. (A flat one faces down, so the light on the
  // ground of blasts, lightning and spells has never shown, and they are tuned without it)
  constructor(scene, cap, flat = false, both = false) {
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
    this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * 12), 12); this.buf.setUsage(THREE.StreamDrawUsage);
    g.setAttribute('pA', new THREE.InterleavedBufferAttribute(this.buf, 4, 0)); // xyz, size
    g.setAttribute('pB', new THREE.InterleavedBufferAttribute(this.buf, 4, 4)); // rgb, alpha
    g.setAttribute('pC', new THREE.InterleavedBufferAttribute(this.buf, 4, 8)); // rotation, stretch (x size multiplier along the velocity), shape, -
    g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: both ? THREE.DoubleSide : THREE.FrontSide, forceSinglePass: true });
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
    const band = smoothstep(0.4, 0.8, d).mul(float(1).sub(smoothstep(0.8, 1, d))); // a band at the rim (a shock ring)
    const front = smoothstep(0.42, 0.93, d).pow(3).mul(float(1).sub(smoothstep(0.93, 1, d))); // or a wave: a crisp front, its light trailing off behind it
    const ring = mix(band, front, Cc.z.sub(1).clamp(0, 1));
    const fade = smoothstep(0, 1, behind().sub(vDist).div(vSoft));
    m.colorNode = vec4(B.rgb, B.w.mul(mix(soft.mul(soft), ring, Cc.z.min(1))).mul(fade).mul(float(1).sub(vMist.mul(0.55))));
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
    this.shape[i] = o && o.ring ? +o.ring : 0; this.wind[i] = o && o.wind != null ? o.wind : 0;
    this.gy[i] = this.grav[i] > 0 ? (o && o.gy != null ? o.gy : 0.5) : -1e9;
  }
  step(dt, cam, wind) {
    if (!this.n) { this.mesh.geometry.instanceCount = 0; this.mesh.visible = false; return; }
    const a = this.buf.array, { p, v, life, age, s0, s1, a0, a1, c0, c1, rot, spin, drag, grav, str, shape, gy } = this, share = this.wind, calm = !AIR.blows.value, K = LARGE.k; let w = 0;
    const e = cam && cam.matrixWorldInverse.elements;
    for (let i = 0; i < this.n; i++) {
      const old = age[i] += dt, all = life[i];
      if (old >= all) { this.kill(i); i--; continue; }
      if (old < 0) continue; // not yet
      const j = i * 3, dr = Math.max(0, 1 - drag[i] * dt), u = share[i] * dt;
      v[j] *= dr; v[j + 1] = v[j + 1] * dr - grav[i] * dt; v[j + 2] *= dr;
      const wk = u && !calm ? u * (1 + gustOf(p[j], p[j + 2]) * 2.2) : u; // (a gust sweeps along only what it passes over)
      p[j] += v[j] * dt + wind[0] * wk; p[j + 1] += v[j + 1] * dt; p[j + 2] += v[j + 2] * dt + wind[1] * wk;
      if (p[j + 1] < gy[i]) { p[j + 1] = gy[i]; v[j + 1] *= -0.3; v[j] *= 0.6; v[j + 2] *= 0.6; }
      rot[i] += spin[i] * dt;
      const t = old / all, k = w++ * 12, b0 = s0[i], q0 = c0[j], q1 = c0[j + 1], q2 = c0[j + 2], q3 = a0[i], s = str[i], sz = b0 + (s1[i] - b0) * t, more = 1 + K / (1 + sz * sz / 484); // (more: large())
      let turn = rot[i];
      if (s > 1 && e) { const x = v[j], y = v[j + 1], z = v[j + 2]; turn = Math.atan2(e[1] * x + e[5] * y + e[9] * z, e[0] * x + e[4] * y + e[8] * z); } // a streak: turn it along its velocity as the camera sees it
      a[k] = p[j]; a[k + 1] = p[j + 1]; a[k + 2] = p[j + 2]; a[k + 3] = sz * more;
      a[k + 4] = q0 + (c1[j] - q0) * t; a[k + 5] = q1 + (c1[j + 1] - q1) * t; a[k + 6] = q2 + (c1[j + 2] - q2) * t; a[k + 7] = q3 + (a1[i] - q3) * t;
      a[k + 8] = turn; a[k + 9] = s > 10 ? s / more : s; a[k + 10] = shape[i]; a[k + 11] = 0;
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
  const glow = new Batch(scene, 3000), pool = new Batch(scene, 400, true), sheen = new Batch(scene, 200, true, true);
  // the cartoon cards: standing (T.up) and lying on the ground (T.flat)
  const T = createToon(scene, opt.sheet === undefined ? new URL('../assets/next/fx.json', import.meta.url).href : opt.sheet), up = T.up, flat = T.flat;
  // Every engine, trail and burning wreck of the whole lane puffs: twelve thousand cards a second in a big Age 3 battle, nine in ten of them
  // where nobody looks. They pushed each other out of a full pool five times too early, and a blast's smoke was gone before it rose. So
  // once the air is half full, what would be born outside the picture (and a margin round it) is left out
  const seen = new THREE.Matrix4(), lens = [1, 1], inPicture = (x, y, z, r) => {
    const e = seen.elements, w = e[3] * x + e[7] * y + e[11] * z + e[15];
    return w > 0 && Math.abs(e[0] * x + e[4] * y + e[8] * z + e[12]) < w * 1.35 + r * lens[0] && Math.abs(e[1] * x + e[5] * y + e[9] * z + e[13]) < w * 1.35 + r * lens[1];
  };
  const card = up.add, light = glow.add;
  up.add = o => {
    const r = o.s1 || o.s0; if (up.n >= up.cap * 0.5 && (!inPicture(o.x, o.y, o.z, r) || r < 5 && up.n > up.cap * 0.8 && Math.random() < 0.6)) return -1; // (nearly full: fewer wisps from wheels and engines, so the big clouds have room)
    return card.call(up, o);
  };
  glow.add = (x, y, z, vx, vy, vz, life, s0, s1, a0, a1, c0, c1, o) => { if (glow.n < glow.cap * 0.5 || inPicture(x, y, z, s0)) light.call(glow, x, y, z, vx, vy, vz, life, s0, s1, a0, a1, c0, c1, o); else glow.last = null; };
  // debris: small chunks that tumble and bounce (one rig draw); colour comes from the instance (a TEAM-flagged box)
  const ck = new Kit(5); ck.box(1, 1, 1, 0, -0.5, 0, '#ffffff', F.TEAM);
  const chunkPool = new Pool(scene, ck.geometry(), mat, { cap: 256 });
  const chunks = [];
  // the light of the biggest blasts; none on the lower levels. In the battle (opt.lamps) every material reads the few that burn from
  // one short list (light.js); on the model boards they are point lights, always in the scene (dark when unused) so materials never
  // recompile for them
  const lights = [], lit = [];
  let K = 1, nLights = 0;
  const shakes = []; // what is shaking the ground now: { v (strength), t, life, x, y, z }
  const wind = [5, -2.5]; // sim px per second: every column of smoke leans the same way
  const gyAt = (x, z) => fx.groundY ? fx.groundY(x, z) + 0.4 : 0.5;
  const pick = a => a[(Math.random() * a.length) | 0];
  // a puff of smoke or dust: size s0 to s1 across, a (0..1) how thick; whole at first, then eaten away in lumps
  const puff = (x, y, z, vx, vy, vz, life, s0, s1, a, c0, c1, o = {}) => up.add({ sheet: Math.random() < 0.3 ? 'smoke' : 'puff', fps: 0, x, y, z, vx, vy, vz, life, s0: s0 * 0.8, s1: s1 * 0.8, a: 1 - Math.pow(1 - a, 2), c0, c1, rot: rnd(-0.6, 0.6), spin: rnd(-0.25, 0.25), drag: 0.6, wind: 1, hold: 0.3, ...o });
  // how much smoke a new cloud may make at (x, z), 1: all of it; less where others hang already, so a barrage does not hide the
  // fighting (clouds: where the last ones went up, how wide their fire was, for how much longer they count)
  const clouds = [], heats = []; // (heats: the craters that still burn)
  const room = (x, z, S) => {
    let q = 0; for (const c of clouds) if (Math.abs(c.x - x) < 220 && Math.abs(c.z - z) < 160) q += c.s * c.s;
    clouds.push({ x, z, s: S, t: 3 }); if (clouds.length > 60) clouds.shift();
    return Math.min(1, Math.max(0.3, 1.3 - q / 5e4));
  };
  const thin = () => 0.35 + 0.65 * K; // (and less on the lower graphics levels)
  // a flame standing on its spot (h tall), licking for its life
  const flame = (x, y, z, h, life, o = {}) => up.add({ sheet: Math.random() < 0.5 ? 'flameA' : 'flameB', fps: 26, x, y, z, vy: h * 0.25, life, s0: h * 0.75, s1: h * 1.15, ay: 0.46, asp: rnd(0.95, 1.35) * (Math.random() < 0.5 ? -1 : 1), rot: rnd(-0.12, 0.12), cut: [0.3, 0.98], hold: 0.35, heat: [0, -0.12], wind: 0.5, pull: 0.3, ...o });
  const fx = {
    toon: T,
    level(k, n = 0) {
      K = k;
      if (n !== nLights) { // (changes with the graphics level only)
        while (!opt.lamps && lights.length < n) { const l = new THREE.PointLight('#ff9a4a', 0, 120, 2); l.castShadow = false; scene.add(l); lights.push(l); }
        for (let i = 0; i < Math.max(n, lit.length); i++) { if (lights[i]) { lights[i].visible = i < n; lights[i].intensity = 0; } lit[i] = null; }
        nLights = n;
      }
    },
    get wind() { return wind; },
    get share() { return K; }, // the graphics level's share of effects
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
      if (rate > 0 && fx.onFire) fx.onFire(x, z, rate * sz); // (at night it lights what is round it: hearth.js)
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
    // dust pressed out along the ground, as a wall comes down
    gust(x, y, z, vx, vz, sz = 1, a = 0.5) {
      if (Math.random() > K) return;
      puff(x, y, z, vx * rnd(0.7, 1.3) + rnd(-5, 5), rnd(1, 4), vz * rnd(0.7, 1.3) + rnd(-5, 5), rnd(1, 1.9), sz * 0.8, sz * 2.1, a, DUST[0], DUST[1], { drag: 1.9, shade: 0.6 });
    },
    // foam on the water: a low white puff that spreads and breaks up (a ship's wake, a torpedo's run, a hull going down)
    foam(x, y, z, sz = 1, a = 0.55) {
      if (Math.random() > K) return;
      flat.add({ sheet: 'puff', fps: 0, x: x + rnd(-0.6, 0.6) * sz, y, z: z + rnd(-0.6, 0.6) * sz, vx: rnd(-1.5, 1.5), vz: rnd(-1.5, 1.5), life: rnd(1.4, 2.6), s0: sz * 1.4, s1: sz * 4, a: Math.min(1, a * 1.3), c0: FOAM[0], c1: FOAM[1], rot: rnd(0, 6.28), spin: rnd(-0.2, 0.2), hold: 0.15, shade: 0.82, drag: 1.2 });
    },
    // a blast in water: a jet and a crown of spray thrown up and falling back, rings of foam running out, drops
    splash(x, y, z, k = 1) {
      if (fx.onSplash) return fx.onSplash(x, y, z, k); // (in the battle: splash.js)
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
    exhaust(x, y, z, vx, vy, vz, life, s0, s1, a, c) { if (Math.random() > K) return; puff(x, y, z, vx, vy, vz, life, s0 * 1.1, s1, a, c, c, { drag: 0.5, shade: 0.6, wind: 1.3, hold: 0.15, fade: 0.85 }); },
    // the trail of a rocket or a missile: fire at its tail that cools into a line of smoke
    trail(x, y, z, vx, vy, vz, sz = 1, c = null, ramp = RAMP.fire, last = 1, tint = null) {
      if (Math.random() > Math.max(0.5, K)) return;
      puff(x, y, z, vx + rnd(-1.5, 1.5), vy + rnd(-1.5, 1.5), vz + rnd(-1.5, 1.5), rnd(0.9, 1.5) * last, 2.4 * sz, 6.5 * sz, 0.8, c || (tint || SMOKE)[0], c || (tint || SMOKE)[1], { heat: [0.62, 0.62 - 2 * last], ramp, drag: 1.2, hold: 0.25, shade: 0.55 });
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
    dart(x, y, z, vx, vy, vz, life, len = 8, ramp = RAMP.fire, c = FIRE[0]) {
      up.add({ sheet: 'trace', fps: 0, along: true, x, y, z, vx, vy, vz, life, s0: len * 0.25, s1: len * 0.25, heat: [0.08, 0], cut: [0.25, 0.3], ramp, pull: 0 });
      glow.add(x, y, z, vx, vy, vz, life, len * 0.16, len * 0.16, 0.5, 0.4, c, c, { drag: 0, str: 6, spin: 0 });
    },
    // debris: n chunks thrown at speed, colours from cols; o.size scales them, o.life how long they lie
    chunks(x, y, z, n, speed, cols, o = {}) {
      for (let i = 0; i < n * Math.max(0.4, K); i++) {
        if (chunks.length > 220) chunks.shift();
        const a = Math.random() * 6.283, sp = rnd(0.3, 1) * speed, c = col(cols[(Math.random() * cols.length) | 0]);
        chunks.push({ x, y, z, vx: Math.cos(a) * sp, vy: rnd(0.6, 1.4) * speed, vz: Math.sin(a) * sp, yaw: Math.random() * 6, rot: Math.random() * 4, sy: rnd(-6, 6), sr: rnd(-6, 6), s: rnd(0.8, 2.2) * (o.size || 1), c, t: 0, wet: false, life: rnd(2.5, 4) * (o.life || 1), smoke: o.smoke ? rnd(0.6, 1.6) : 0 });
      }
    },
    // ---- the parts of a blast (also used alone)
    // a pool of light on the ground under a fireball (lies flat, glows), r across
    // (it floats a little over the ground, so it never cuts a hard edge into a crater's bowl)
    groundGlow(x, y, z, r, c = '#ff9a3c', life = 0.35, a = 0.4) { const c0 = col(c); pool.add(x, y + 2.5, z, 0, 0, 0, life, r * 0.75, r, a, 0, c0, sc3(c0, 0.5), { spin: 0, drag: 0 }); },
    // the same to be seen from above: a new Age, a building finished or levelled (lively.js)
    sheen(x, y, z, r, c, life, a) { const c0 = col(c); sheen.add(x, y + 2.5, z, 0, 0, 0, life, r * 0.75, r, a, 0, c0, sc3(c0, 0.5), { spin: 0, drag: 0 }); },
    // a ring of dust (or light: glowing, 2 for a crisp wave front) racing out along the ground from r0 to r1
    ring(x, y, z, r0, r1, life = 0.5, a = 0.45, c = null, glowing = false) {
      if (glowing) { const c0 = col(c || '#ffd8a0'); (glowing === 2 ? sheen : pool).add(x, y + 0.8, z, 0, 0, 0, life, r0, r1, glowing === 2 ? a * 0.72 : a, 0, c0, sc3(c0, 0.6), { ring: glowing, spin: 0, drag: 0 }); return; } // (0.72: under the bloom a full one was more white than gold)
      flat.add({ sheet: 'ring', fps: 0, x, y: y + 0.5, z, life: life * 1.4, s0: r0, s1: r1, a: Math.min(1, a * 1.6), c0: c ? col(c) : DUST[0], c1: c ? col(c) : DUST[1], rot: rnd(0, 6.28), spin: rnd(-0.3, 0.3), cut: [0.42, 1.02], hold: 0.1, shade: 0.75 });
    },
    // glowing bits that arc out and fall, cooling from yellow to red
    embers(x, y, z, n = 8, speed = 30, c = '#ffcf6a', sz = 1) {
      const gy = gyAt(x, z), c0 = col(c);
      for (let i = 0; i < n * K; i++) { const a = Math.random() * 6.283, e = rnd(0.5, 1.4), sp = rnd(0.3, 1) * speed; glow.add(x, y, z, Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp, Math.sin(a) * Math.cos(e) * sp, rnd(0.8, 1.8), rnd(0.9, 1.5) * sz, 0.4 * sz, 1, 0.2, c0, [0.9, 0.18, 0.04], { grav: 30, drag: 0.9, str: 1.6, gy }); }
    },
    // one puff of a smoke column (a burning wreck, a fire): rises, swells, leans with the wind and breaks up
    plume(x, y, z, sz = 1, a = 0.55, dark = 1, life = 5) {
      if (Math.random() > Math.max(0.35, K) * 0.6) return;
      const v = rnd(0.85, 1.2), c0 = dark ? sc3(SOOT[0], v) : SMOKE[0], c1 = dark ? sc3(SOOT[1], v) : SMOKE[1];
      puff(x + rnd(-1.5, 1.5) * sz, y, z + rnd(-1.5, 1.5) * sz, rnd(-1.5, 1.5), rnd(9, 15) * Math.sqrt(sz), rnd(-1.5, 1.5), life * rnd(0.6, 0.9), 5 * sz, 17 * sz, Math.min(0.95, a * 1.3), c0, c1, { drag: 0.25, grav: -1.5, wind: 1.3, hold: 0.25 });
    },
    // flames licking up from a spot (a burning hull, a downed plane): rate as for fire()
    flames(x, y, z, rate, sz = 1) {
      if (rate > 0 && fx.onFire) fx.onFire(x, z, rate * sz);
      let n = rate * K * 0.34; while (n > 0) { if (n < 1 && Math.random() > n) break; n--; flame(x + rnd(-1.5, 1.5) * sz, y - 1.5 * sz, z + rnd(-1.5, 1.5) * sz, rnd(14, 23) * sz, rnd(0.55, 0.95)); }
    },
    // a blast: a flash, a drawn explosion that burns out into smoke, light on the ground, a ring of dust, dirt thrown up, sparks,
    // smoke, debris; k ~ 1 for a shell, 3+ for a heavy bomb. o.style: 'he' (default), 'powder' (Ages 1-2), 'fuel' (a vehicle
    // going up), 'plasma' (Techgothic); o.burn: incendiary (more fire, black smoke, embers); o.air: an air burst (no ground); o.wet: on
    // the water (no earth or dust); o.flash, o.cols, o.chunks false; o.cloud: the cloud of smoke it leaves (CLOUD); o.coals: its
    // crater burns on
    blast(x, y, z, k = 1, o = {}) {
      const st = (o.style && o.style.art ? o.style : STY[o.style]) || (o.burn ? STY.fuel : STY.he), q = Math.sqrt(k), cnt = n => Math.max(1, Math.round(n * K));
      const air = !!o.air, S = 28 * Math.pow(k, 0.74) * (0.7 + 0.3 * st.fireK), life = rnd(0.72, 0.86) * (0.78 + 0.22 * q) * (st.life || 1);
      if (!air && fx.onBlast) fx.onBlast(x, z, S); // (it blows the low fog aside: mist.js)
      // the flash: a hot core for an instant, and its halo (no brighter over the widest fires, or they burn out to white)
      const gl = Math.min(1, 80 / S);
      glow.add(x, y + 4 * q, z, 0, 0, 0, 0.06, S * 0.3, S * 0.5, 0.45 * gl, 0, o.flash ? col(o.flash) : st.core, st.core, { spin: 0 });
      glow.add(x, y + 5 * q, z, 0, 0, 0, 0.26 + 0.05 * q, S * 0.9, S * 1.25, 0.2 * gl, 0, o.flash ? col(o.flash) : col(st.glow), col(st.glow), { spin: 0 });
      if (st.star) fx.star(x, y + (air ? 0 : S * 0.2), z, S, st, air);
      // the explosion itself (and for the biggest ones more of them, budding off its sides)
      const boom = (bx, by, bz, s, l, delay, art) => up.add({ sheet: art, x: bx, y: by, z: bz, vy: 3 * q, life: l, s0: s * 0.8, s1: s * 1.12, ease: 3, rot: rnd(-0.35, 0.35) + (Math.random() < 0.25 ? Math.PI : 0), asp: Math.random() < 0.5 ? -1 : 1, c0: st.smoke[0], c1: st.smoke[1], ramp: st.ramp, heat: [st.heat, st.heat - 0.04], cut: [0.3, 1.02], hold: st.hold != null ? st.hold : 0.34, wind: 0.3, pull: 0.32, delay, frame: st.star ? 2 : 0 });
      boom(x, y + (air ? 0 : S * 0.2), z, S, life, 0, pick(st.art));
      for (let i = 0, n = k >= 1.8 ? cnt(Math.min(5, 1.6 * q)) : 0; i < n; i++) { const a = i / n * 6.283 + rnd(-0.5, 0.5), r = S * rnd(0.2, 0.32); boom(x + Math.cos(a) * r, y + S * rnd(0.06, 0.3), z + Math.sin(a) * r * 0.8, S * rnd(0.45, 0.65), life * rnd(0.7, 0.95), rnd(0.04, 0.2), pick(st.art)); }
      // streaks of fire thrown out of it in the first instant
      if (k >= 0.8) up.add({ sheet: 'hit', x, y: y + S * 0.18, z, life: 0.17 + 0.04 * q, s0: S * 0.9, s1: S * (st.star ? 2.1 : 1.6), rot: rnd(0, 6.28), cut: [0.4, 0.6], ramp: st.ramp, pull: 0.3 });
      // light: a glowing pool on the ground, and a real light for the bigger ones (on the higher levels)
      const kl = Math.min(k, 6.4), shine = st === o.style ? st.glow : o.flash || st.glow; // (the widest blasts are wider, not brighter; a race's own flash is the white-hot heart of its fire: the ground gets the colour of the fire)
      if (!air) { const c = col(shine); sheen.add(x, y + 2.5, z, 0, 0, 0, 0.24 + 0.05 * kl, S * 1.575, S * 2.1, 0.32, 0, c, sc3(c, 0.5), { spin: 0, drag: 0 }); }
      if (k >= 1.2 || o.light) fx.light(x, y + 14 * q, z, shine, (opt.lamps ? 1 : 9) * (1 + kl), 100 * q, 0.28 + 0.06 * kl); // (high over it: whoever stands next to it is lit, not burnt white; three's own lights fade so soon that it takes nine times as much, a stage with lamps of its own carries it)
      if (!air && !o.wet) {
        // the shock: a ring of dust racing out along the ground, and a fainter, wider one for big blasts
        fx.ring(x, y + 2.5, z, S * 0.4, S * 1.7, 0.36 + 0.05 * q, 0.5, '#8f7a58'); // (3 px over the ground: any lower, its soft edge eats the ring away)
        if (k >= 2) fx.ring(x, y + 2.7, z, S * 0.6, S * 2.4, 0.5 + 0.08 * q, 0.28, '#a89472');
        // clods and dust thrown up in a cone, falling back
        const gy = gyAt(x, z), dirt = o.style === 'fuel' ? 0 : q * st.dirt; // (a vehicle's fuel burns over the hull: no earth)
        for (let i = 0, n = dirt && cnt(2.2 * dirt); i < n; i++) up.add({ sheet: 'dirt', fps: 0, x: x + rnd(-2, 2) * q, y: y + 3 * q, z: z + rnd(-2, 2) * q, vx: rnd(-6, 6) * q, vy: rnd(18, 32) * q, vz: rnd(-6, 6) * q, life: rnd(0.7, 1), s0: 8 * q, s1: 20 * q, rot: rnd(0, 6.28), c0: DIRT[0], c1: DIRT[1], cut: [0.35, 0.95], hold: 0.5, grav: 62, shade: 0.6, pull: 0.3 });
        for (let i = 0, n = dirt && cnt(5 * dirt); i < n; i++) {
          const a = Math.random() * 6.283, sp = rnd(5, 16) * q, c0 = Math.random() < 0.5 ? DIRT[0] : DIRT[1];
          puff(x + rnd(-2, 2) * q, y + rnd(0, 2) * q, z + rnd(-2, 2) * q, Math.cos(a) * sp, rnd(26, 46) * q, Math.sin(a) * sp, rnd(0.8, 1.2), rnd(2, 3.4) * q, rnd(4, 6) * q, 0.95, c0, DIRT[1], { grav: 62, drag: 0.5, gy, wind: 0.4, hold: 0.55 });
        }
        for (let i = 0, n = cnt(6 * q); i < n; i++) { const a = i / Math.max(1, n) * 6.283 + rnd(-0.3, 0.3), sp = S * rnd(1.05, 1.6); puff(x + Math.cos(a) * 3 * q, y + 1.2 * q, z + Math.sin(a) * 3 * q, Math.cos(a) * sp, rnd(1, 4), Math.sin(a) * sp, rnd(0.8, 1.4), 4 * q, 10 * q, 0.6, DUST[0], DUST[1], { drag: 2.4, shade: 0.6, hold: 0.15 }); }
      }
      // sparks and glowing bits
      for (let i = 0, n = 5 * q * K, c = col(st.spark || '#ffd27a'), gy = gyAt(x, z); i < n; i++) { const a = Math.random() * 6.283, e = rnd(0.1, 1.1), u = Math.cos(a) * Math.cos(e), v = Math.sin(e), w = Math.sin(a) * Math.cos(e), r = S * 0.3, sp = S * rnd(1.8, 3.8); glow.add(x + u * r, y + S * 0.15 + v * r, z + w * r, u * sp, v * sp, w * sp, rnd(0.35, 0.7), 1.2 + 0.4 * q, 0.6, 1, 0.1, c, st.ramp === RAMP.plasma ? [0.2, 0.5, 1] : FIRE[1], { grav: 60, drag: 1.6, str: 4.5, gy }); } // (from the fire's edge on, fast enough to leave it behind)
      if (o.burn || o.style === 'fuel') fx.embers(x, y + 3 * q, z, 8 * q, S * 1.5, '#ffcf6a', 1.7);
      // smoke: the cloud it leaves, or puffs that leave the fireball still burning, cool as they rise and drift off
      if (o.cloud) fx.cloud(o.cloud, x, y, z, S, st, o.wet);
      else for (let i = 0, n = cnt(4.5 * q * st.puffs * (o.burn ? 1.4 : 1)); i < n; i++) {
        const a = Math.random() * 6.283, sp = rnd(3, 9) * q;
        puff(x + Math.cos(a) * 3 * q, y + rnd(4, 9) * q, z + Math.sin(a) * 3 * q, Math.cos(a) * sp, rnd(9, 18) * q, Math.sin(a) * sp, rnd(1.5, 2.6) * (0.8 + 0.2 * q),
          rnd(4.5, 6.5) * q, rnd(10, 14) * q, 0.85, st.smoke[0], st.smoke[1], { drag: 1.2, grav: -3, delay: rnd(0.15, 0.4), ramp: st.ramp, heat: [0.42 * st.fireK, -1.6], hold: 0.25 });
      }
      if (o.coals && !air) fx.coals(x, y, z, S);
      if (o.chunks !== false) fx.chunks(x, y + 2, z, Math.round(3 * q), Math.max(22 * q, S * 0.9), o.cols || ['#6b5636', '#7d6a4f', '#4d4036'], { size: Math.max(1, 0.55 * q) });
      if (k >= 2) fx.addShake(0.25 * (kl - 1), x, y, z);
    },
    // the cloud over a blast (CLOUD) whose fire is S wide: billows shoot out of it to their places, swelling at once, slow down there
    // and hang, rising a little, rolling over and leaning with the wind, until they are eaten away
    cloud(kind, x, y, z, S, st, wet = false) {
      const r = room(x, z, S), few = Math.min(1, 0.45 + S / 120) * thin(), last = (0.4 + 0.6 * r * thin()) * (0.7 + 0.3 * Math.min(1, S / 60)), tall = rnd(0.88, 1.14), fat = Math.pow(few, -0.3); // (few billows are bigger ones: the shape stays; not so among other clouds)
      CLOUD[kind].forEach((w, row) => {
        const n = Math.max(1, Math.round(w.n * r * few)), c = wet && (w.c === DUST || w.c === DIRT) ? FOAM : w.c || st.smoke, drag = w.drag || 2.8, v = w.vary || 0.13, a0 = 1.57 + (row % 2 && n > 1 ? 3.1416 / n : 0) + rnd(-0.2, 0.2); // (one stands in front, those of the next row in the gaps)
        for (let i = 0; i < n; i++) {
          const a = a0 + (i + rnd(-0.15, 0.15)) / n * 6.283, d = S * w.d * rnd(0.88, 1.12) * drag, k = w.k * rnd(0.94, 1.06), s = S * w.s * fat * rnd(1 - v, 1 + v), side = Math.cos(a), life = w.life * last * rnd(0.86, 1.14);
          up.add({ sheet: 'puff', fps: 0, x, y: y + S * 0.14, z, vx: side * d, vy: S * (w.h * tall - 0.14) * rnd(0.9, 1.1) * drag, vz: Math.sin(a) * d * 0.8, drag, grav: -2.2 * drag, wind: 0.8, life, s0: s * 0.35, s1: s, ease: 5, hold: 0.42, c0: sc3(c[0], k), c1: sc3(c[1], k), shade: 0.45, ramp: st.ramp, heat: [w.hot, w.hot - (w.cool || 0.75) * life], rot: rnd(-0.5, 0.5), spin: -0.25 * side, asp: (w.wide || 1) * (Math.random() < 0.5 ? -1 : 1), pull: 0.32, delay: w.at + rnd(0, 0.08) }); // (pull: a billow is a ball, its front stands before what lies in it)
        }
      });
    },
    // the first instant of a fire that is drawn, not only bright (STY star): a pale heart, a ring of colour, a dark rim, spikes
    star(x, y, z, S, st, air) {
      const plasma = st.ramp === RAMP.plasma, card = (k, frame, heat, pull) => up.add({ sheet: st.star, fps: 0, frame, x, y, z, life: 0.16, s0: S * 0.8 * k, s1: S * 1.6 * k, ease: 3, rot: rnd(0, 6.28), cut: [0.3, 0.9], hold: 0.45, ramp: st.ramp, heat: [heat, heat - 0.1], c0: st.rim, pull });
      if (plasma) { // (a blue star with a small pale one in its heart, and lightning leaping from it to the ground all round)
        card(1, 3, -0.2, 0.6); card(0.5, 1, 0, 0.8);
        for (let i = 0, n = S > 62 ? 5 : S > 40 ? 3 : 0, a0 = rnd(0, 6.283); i < n; i++) { const a = a0 + i / n * 6.283 + rnd(-0.3, 0.3), q = S * rnd(0.62, 0.88), b = [x + Math.cos(a) * q, y - (air ? 0 : S * 0.18), z + Math.sin(a) * q * 0.9]; fx.bolt([x, y, z], b, S * 0.17); fx.crackle(b[0], b[1] + 3, b[2], S * 0.13, 2, RAMP.plasma, 0.03); }
        return;
      }
      card(1, 1, 0, 0.7);
      // fuel under pressure: jets of flame out of the hull, one up and one to either side
      for (const [dx, dy] of [[rnd(-0.3, 0.3), 1], [1, rnd(0, 0.4)], [-1, rnd(0, 0.4)]]) up.add({ sheet: 'flash', fps: 0, frame: pick([0, 1, 5, 11]), x, y, z, dir: [dx, dy, rnd(-0.2, 0.2)], life: rnd(0.15, 0.21), s0: S * 0.36, s1: S * 0.64, ax: 0.48, asp: rnd(0.95, 1.2), cut: [0.3, 0.85], hold: 0.4, heat: [0.03, -0.1], ramp: st.ramp, pull: 0.6 });
    },
    // a Vesper bolt striking (view.js vesperBurst), r the radius it hits: a pillar of light standing up out of the burst, narrowing
    // to nothing, and a ring of light racing out
    nova(x, y, z, r) {
      up.add({ sheet: 'trace', fps: 0, frame: 0, x, y: y + r * 0.1, z, dir: [0, -1, 0], life: 0.6, s0: r * 1.5, asp: 1.35, ax: -0.4, cut: [0.25, 1.02], hold: 0.12, heat: [-0.08, -0.25], c0: STY.plasma.rim, ramp: RAMP.plasma, pull: 0.05 });
      glow.add(x, y + 130, z, 0, 1e-3, 0, 0.5, r * 0.9, r * 0.5, 0.35, 0, [0.12, 0.4, 1], [0.2, 0.2, 1], { spin: 0, drag: 0, str: 1.01 + 300 / r });
      const c = col('#4aa8ff'); sheen.add(x, y + 2.8, z, 0, 0, 0, 0.55, r * 1.2, r * 5.4, 0.8, 0, c, sc3(c, 0.6), { ring: true, spin: 0, drag: 0 });
    },
    // what a shell leaves in its crater, S the width of its fire: a crust that glows in its cracks and cools, small flames, a thin
    // dark smoke climbing off it; the low fog keeps clear of it as long as it burns (heats)
    coals(x, y, z, S) {
      const r = room(x, z, S * 0.5) * thin(), T = 6.5 * (0.4 + 0.6 * r), many = n => Math.max(1, Math.round(n * r));
      heats.push({ x, z, s: S * 0.75, t: 0, end: T, next: 1.2 });
      flat.add({ sheet: 'boomC', fps: 0, frame: 7, x, y: y + 2.5, z, life: T * 1.1, s0: S * 0.58, s1: S * 0.55, rot: rnd(0, 6.28), c0: [0.06, 0.052, 0.046], c1: [0.085, 0.075, 0.066], shade: 0.7, heat: [0.05, -0.42], cut: [0.42, 1], hold: 0.7, delay: 0.3 });
      sheen.add(x, y + 3, z, 0, 0, 0, T * 0.9, S * 0.8, S * 0.6, 0.26, 0, [1, 0.2, 0.02], [0.8, 0.08, 0.01], { spin: 0, drag: 0, delay: 0.3 });
      for (let i = 0, n = many(12); i < n; i++) { const a = rnd(0, 6.283), q = S * 0.2 * Math.sqrt(Math.random()), u = i / n; flame(x + Math.cos(a) * q, y + 1, z + Math.sin(a) * q * 0.8, S * rnd(0.18, 0.28) * (1 - 0.45 * u), rnd(0.6, 0.95), { delay: 0.4 + u * T * 0.72 + rnd(0, 0.3) }); }
      for (let i = 0, n = many(18); i < n; i++) { const u = i / n, v = rnd(0.85, 1.2); up.add({ sheet: 'puff', fps: 0, x: x + rnd(-0.05, 0.05) * S, y: y + S * 0.12, z: z + rnd(-0.05, 0.05) * S, vx: rnd(-1.5, 1.5), vy: rnd(15, 20), vz: rnd(-1.5, 1.5), life: rnd(2.8, 3.8), s0: S * 0.08, s1: S * (0.3 - 0.1 * u), c0: sc3(SOOT[0], v), c1: sc3(SOOT[1], v), rot: rnd(-0.6, 0.6), spin: rnd(-0.25, 0.25), drag: 0.25, grav: -1.5, wind: 1.3, hold: 0.3, delay: 0.6 + u * T * 0.85 }); }
    },
    // a short burst of light that lights the models round it (a blast's fireball); only on the levels that have lights
    light(x, y, z, c, power = 2, range = 80, life = 0.3) {
      if (!nLights) return null;
      let i = lit.findIndex(l => !l); if (i < 0 || i >= nLights) { let lo = 1e9; for (let j = 0; j < nLights; j++) { const l = lit[j]; const v = l ? l.p * (1 - l.t / l.life) : 0; if (v < lo) { lo = v; i = j; } } }
      if (i < 0 || i >= nLights) return null;
      if (!opt.lamps) { const L = lights[i]; L.position.set(x, y, z); L.color.set(c); L.distance = range; }
      return (lit[i] = { t: 0, life, p: power * 70, x, y, z, range, c: col(c) });
    },
    // a light that goes with something and burns on (an engine's): l is what this gave back in the last frame, or null. It goes out by
    // itself a moment after it was last asked for
    lamp(l, x, y, z, c, power, range) {
      const i = l ? lit.indexOf(l) : -1; if (i < 0) return fx.light(x, y, z, c, power, range, 0.22);
      if (lights[i]) lights[i].position.set(x, y, z); l.x = x; l.y = y; l.z = z; l.p = power * 70; l.t = Math.min(l.t, l.life * 0.2); return l;
    },
    // a light of the same few to hold and to move for as long as something burns (a fireball): { set(x, y, z, colour, power, range): false
    // once a stronger flash has taken it, free() }, or null when none is to be had. colour: a THREE.Color; now: take the weakest one if
    // need be. At most half of them are held at once
    torch(now = false) {
      let i = -1, lo = 1e9, held = 0;
      for (let j = 0; j < nLights; j++) { const l = lit[j], v = l ? l.held ? 1e8 : l.p * (1 - l.t / l.life) : 0; if (l && l.held) held++; if (v < lo && (!l || now)) { lo = v; i = j; } }
      if (i < 0 || lo >= 1e8 || held * 2 >= nLights) return null;
      const me = lit[i] = { t: 15e7, life: 1e9, p: 0, x: 0, y: 0, z: 0, range: 1, c: [0, 0, 0], held: true }, L = lights[i]; // (a flash like the others, at its brightest for good: step() needs no word of it)
      return {
        set(x, y, z, c, power, range) { if (lit[i] !== me) return false; me.x = x; me.y = y; me.z = z; me.range = range; me.c[0] = c.r; me.c[1] = c.g; me.c[2] = c.b; me.p = power * 70; if (L) { L.position.set(x, y, z); L.color.copy(c); L.distance = range; } return true; },
        free() { if (lit[i] === me) { lit[i] = null; if (L) L.intensity = 0; } }
      };
    },
    // a muzzle flash: a tongue of fire along the way it shoots (dx, dy, dz), its halo, and gun smoke (Age 1-2 black powder: a
    // whole white cloud of it); big ~ 1 for a rifle, 2.2 for a tank's gun; ramp: energy weapons flash in their own colour
    muzzle(x, y, z, dx, dz, big = 1, powder = false, dy = 0, ramp = RAMP.fire, smoke = true) {
      const s = big < 1.5 ? 4.6 * big : 4.2 * big, halo = HALO[ramp];
      up.add({ sheet: 'flash', fps: 0, x, y, z, dir: [dx, dy, dz], life: big < 1.5 ? 0.08 : 0.12, s0: s * 0.75, s1: s * 1.25, ax: 0.48, asp: rnd(0.85, 1.25), cut: [0.3, 0.8], hold: 0.35, heat: [0.05, -0.08], ramp: powder ? RAMP.powder : ramp, pull: 0.6 });
      glow.add(x + dx * s * 0.6, y + dy * s * 0.6, z + dz * s * 0.6, 0, 0, 0, 0.08, s * 1.5, s * 2.2, big < 1.5 ? 0.3 : 0.45, 0, halo ? halo[0] : FIRE[0], halo ? halo[1] : FIRE[1], { spin: 0 });
      if (big >= 1.5) { fx.light(x + dx * 6, y + 10, z + dz * 6, halo ? halo[2] : '#ffb060', 0.5 * big, 46 * Math.sqrt(big), 0.12); }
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
      glow.add(b[0], b[1], b[2], 0, 0, 0, 0.16, w * 1.2, w * 1.6, 0.5, 0, ramp === RAMP.plasma ? [0.6, 0.85, 1] : (HALO[ramp] || HALO[RAMP.plasma])[0], (HALO[ramp] || HALO[RAMP.plasma])[1], { spin: 0 });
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
      if (fx.onStep) fx.onStep(dt); // (what else lives by the effects' time: firecast.js)
      if (!up.n) clouds.length = heats.length = 0; // (all cleared away: a new match)
      for (let i = clouds.length - 1; i >= 0; i--) if ((clouds[i].t -= dt) <= 0) clouds.splice(i, 1);
      for (let i = heats.length - 1; i >= 0; i--) { const h = heats[i]; if ((h.t += dt) >= h.end) { heats.splice(i, 1); continue; } if (h.t >= h.next) { h.next += 0.9; if (fx.onBlast) fx.onBlast(h.x + rnd(-0.1, 0.1) * h.s, h.z + rnd(-0.1, 0.1) * h.s, h.s); } }
      for (let i = shakes.length - 1; i >= 0; i--) if ((shakes[i].t += dt) >= shakes[i].life) shakes.splice(i, 1);
      if (cam) { seen.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); lens[0] = cam.projectionMatrix.elements[0]; lens[1] = cam.projectionMatrix.elements[5]; }
      glow.step(dt, cam, wind); pool.step(dt, cam, wind); sheen.step(dt, cam, wind); up.step(dt, cam, wind); flat.step(dt, cam, wind);
      let burning = 0;
      for (let i = 0; i < nLights; i++) {
        const l = lit[i], L = lights[i]; if (!l) continue;
        l.t += dt; const u = l.t / l.life;
        if (u >= 1) { lit[i] = null; if (L) L.intensity = 0; continue; }
        const v = l.p * (u < 0.15 ? u / 0.15 : (1 - u) * (1 - u) / 0.7225); if (L) { L.intensity = v; continue; }
        LAMP.at[burning].set(l.x, l.y, l.z, l.range * 1.7); LAMP.hue[burning++].set(l.c[0], l.c[1], l.c[2], 0).multiplyScalar(v * 0.0105); // (they carry: a blast lights the men and the ground round it, not only itself)
      }
      if (opt.lamps) LAMP.n.value = burning;
      chunkPool.begin();
      for (let i = chunks.length - 1; i >= 0; i--) {
        const c = chunks[i]; c.t += dt;
        if (c.t > c.life) { chunks.splice(i, 1); continue; }
        const gy = fx.groundY ? fx.groundY(c.x, c.z) + 0.3 : 0.3;
        if (fx.inWater && !c.wet && c.vy < 0 && c.y < gy + 24 && fx.inWater(c)) { c.wet = true; c.smoke = 0; c.vx *= 0.2; c.vz *= 0.2; c.vy = -7; } // (it falls in and sinks)
        if (c.y > gy || c.vy > 0) {
          c.vy -= (c.wet ? 4 : 70) * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; c.yaw += c.sy * dt; c.rot += c.sr * dt;
          if (c.smoke && Math.random() < dt * 26 * c.smoke * K) puff(c.x, c.y, c.z, 0, 2, 0, rnd(0.5, 0.9), 1.8 * c.s, 4 * c.s, 0.8, SOOT[0], SOOT[1], { drag: 1, heat: [0.5, -1.8] }); // a burning piece trails fire and smoke
          if (c.y < gy) { c.y = gy; c.vy *= -0.25; c.vx *= 0.5; c.vz *= 0.5; c.sy *= 0.5; c.sr *= 0.5; if (Math.abs(c.vy) < 3) c.vy = 0; }
        }
        const fade = c.t > c.life - 0.6 ? (c.life - c.t) / 0.6 : 1;
        chunkPool.put(c.x, c.y - (1 - fade) * 1.5, c.z, c.yaw, c.s, 0, 0, 0, c.c[0], c.c[1], c.c[2], 0, 0, c.rot, 0, 1e5);
      }
      chunkPool.end();
    },
    groundY: null, // the ground's height at world (x, z), set by the view (debris lands on hills)
    onSplash: null, inWater: null, // (set by the view too: splash.js; inWater(c): has this piece of debris fallen into water?)
    clear() { glow.clear(); pool.clear(); sheen.clear(); up.clear(); flat.clear(); chunks.length = shakes.length = 0; for (let i = 0; i < lit.length; i++) { lit[i] = null; if (lights[i]) lights[i].intensity = 0; } LAMP.n.value = 0; },
    cards: up.mesh, // (smoke and fire: smoke.js draws their shadow)
    stats() { return { glow: glow.n, puff: up.n, ground: pool.n + sheen.n + flat.n, chunks: chunks.length, lights: lit.filter(Boolean).length, sheet: T.ready }; }
  };
  // steam: pale puffs that rise slowly, swell and break up (a blast boiling a pond, a pond bed still hot after it dried; world.js)
  const STEAM = [col('#f6f8f8'), col('#e4e9eb')];
  fx.steam = (x, y, z, sz = 1, a = 0.5, up = 1) => {
    if (Math.random() > K) return;
    puff(x + rnd(-2, 2) * sz, y + 3 * sz, z + rnd(-2, 2) * sz, rnd(-2.5, 2.5), rnd(7, 15) * Math.sqrt(sz) * up, rnd(-2.5, 2.5), rnd(2.2, 4), 5 * sz, 20 * sz, a, STEAM[0], STEAM[1], { drag: 0.8, shade: 0.75, hold: 0.15 }); // (born a puff's half-width up, so the ground doesn't cut it)
  };
  return fx;
}
