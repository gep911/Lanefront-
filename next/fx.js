// Lanefront "next" renderer: particles, flying debris and the light of explosions.
// The bodies of the effects (fire, smoke, dust, blasts, muzzle flashes, hits, splashes) are cartoon cards drawn from the free
// effect packs (toon.js); their light is two glowing batches here, each a single draw however many particles fly: billboards
// that glow (additive: flashes, sparks, embers, tracers, plasma) and pools of light lying on the ground. Chunks of debris are
// drawn through the rig material (one draw), and a few point lights flash with the biggest blasts on the higher graphics
// levels. The CPU moves the particles and writes one buffer per batch per frame. The graphics level's fx share thins out what
// is emitted.
import * as THREE from 'three/webgpu';
import { attribute, vec2, vec3, vec4, float, positionGeometry, cameraViewMatrix, cameraProjectionMatrix, length, smoothstep, sin, cos, mix, Fn, uv, varyingProperty, min } from 'three/tsl';
import { Pool } from './rig.js';
import { Kit, F, col } from './kit.js';
import { createToon, LARGE, large, RAMP, RANKS } from './toon.js';
import { AIR, gustOf, mistPlain } from './air.js';
import { behind } from './frame.js';
import { LAMP } from './light.js';

export { RAMP };
const rnd = (a, b) => a + Math.random() * (b - a);
// (colours are linear; smoke's is that of its lit side)
const FIRE = [col('#ffd27a'), col('#ff7a2a')], SMOKE = [col('#8d8780'), col('#b5aea5')], SOOT = [[0.043, 0.039, 0.037], [0.146, 0.137, 0.129]], DUST = [col('#a8946f'), col('#c4b593')], FOAM = [[0.74, 0.83, 0.88], [0.62, 0.74, 0.8]];
const SHELLSMOKE = [col('#d6d4d0'), col('#bdbdbb')], GUNSMOKE = [[0.86, 0.84, 0.8], [0.74, 0.72, 0.7]], DIRT = [[0.15, 0.1, 0.062], [0.3, 0.235, 0.16]]; // (black powder's white smoke; earth thrown up)
// the halo of a shot by its ramp of fire: inner, outer (linear), and the light it throws
const HALO = { [RAMP.holy]: [[0.7, 1, 0.3], [0.35, 0.8, 0.1], '#b8f060'], [RAMP.blood]: [[1, 0.36, 0.16], [1, 0.14, 0.04], '#ff6a3a'], [RAMP.serum]: [[1, 0.74, 0.24], [0.72, 0.46, 0.07], '#e6c04a'], [RAMP.plasma]: [[0.4, 0.75, 1], [0.2, 0.5, 1], '#7cc8ff'], [RAMP.leaf]: [[0.6, 1, 0.3], [0.3, 0.8, 0.15], '#a6f060'], [RAMP.moon]: [[0.75, 0.85, 1], [0.45, 0.58, 1], '#dce8ff'], [RAMP.sun]: [[1, 0.8, 0.35], [1, 0.55, 0.15], '#ffd878'], [RAMP.crystal]: [[0.3, 1, 0.82], [0.1, 0.75, 0.62], '#4df0d6'], [RAMP.star]: [[0.8, 0.45, 1], [0.45, 0.22, 1], '#c98bff'], [RAMP.fire]: [FIRE[0], FIRE[1], '#ffb060'], [RAMP.powder]: [FIRE[0], FIRE[1], '#ffb060'], [RAMP.forge]: [[1, 0.72, 0.3], [1, 0.36, 0.08], '#ffb050'], [RAMP.molten]: [[1, 0.66, 0.24], [1, 0.26, 0.04], '#ff9a3c'] };
const sc3 = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
// how each kind of blast looks: which drawn explosions, on which ramp of fire colours and how much hotter or cooler, its smoke
// (fresh, thinned), the flash's core, the light it throws, how much dirt and how much fire
// he: shells, bombs and rockets; powder: black-powder shells and grenades (Ages 1-2: more white smoke, less fire); fuel: a
// vehicle's fuel and ammunition going up (a rolling fireball, black smoke); plasma: Techgothic energy (blue-white, hardly any soot: clear, how much of it is light alone).
// A race with shots of its own brings its own rows (shots-elf.js); hold, life: how soon it breaks up, how long it takes
const STY = {
  he: { art: ['boomA', 'boomA', 'boomB'], ramp: RAMP.blast, heat: 0, smoke: [[0.058, 0.05, 0.043], [0.13, 0.118, 0.106]], core: [1, 0.7, 0.4], glow: '#ff9c4c', dirt: 1, fireK: 1, puffs: 1 },
  powder: { art: ['boomA', 'boomA', 'burstB'], ramp: RAMP.powder, heat: 0, smoke: [[0.3, 0.272, 0.238], [0.46, 0.435, 0.4]], core: [1, 0.52, 0.18], glow: '#ffa858', dirt: 1.2, fireK: 0.8, puffs: 1.6 },
  fuel: { art: ['boomC', 'boomB', 'boomC'], ramp: RAMP.blast, heat: 0.02, smoke: [[0.032, 0.028, 0.025], [0.08, 0.073, 0.067]], core: [1, 0.66, 0.36], glow: '#ff9040', dirt: 0.4, fireK: 1.25, puffs: 1.3, star: 'burstB', rim: [0.5, 0.12, 0.03] },
  plasma: { art: ['boomB', 'burstA', 'boomC'], ramp: RAMP.plasma, heat: -0.05, clear: 0.94, life: 0.5, smoke: [[0.022, 0.034, 0.06], [0.07, 0.105, 0.17]], core: [0.3, 0.5, 1], glow: '#6fa8f0', dirt: 0, fireK: 0.62, puffs: 0.2, spark: '#c4dcff', star: 'burstA', rim: [0.07, 0.24, 0.8] }
};
// the cloud a blast leaves over its spot (blast's o.cloud), in rows of billows: n how many, d how far out, h how high, s how wide
// (in fireballs), k how light, life how long they hang (s), hot how much they still burn as they leave the fire and cool how fast that
// goes, at when they come out of it, drag how soon they stop, wide: stretched sideways, vary: how uneven their size is, c: colours of
// their own (fresh, thinned)
const THROWN = [[0.23, 0.18, 0.13], [0.41, 0.35, 0.265]]; // (earth in the air: drier and greyer than the clods in it)
// what a shell digs into, by the land it falls on (view.js tells: fx.landAt): fresh and damp, then dust; and what lies on top of it
const SOIL = { human: [[0.07, 0.054, 0.042], [0.15, 0.126, 0.102]], elf: [[0.06, 0.05, 0.038], [0.14, 0.12, 0.094]], dwarf: [[0.07, 0.061, 0.055], [0.17, 0.155, 0.145], [[0.34, 0.36, 0.4], [0.5, 0.53, 0.57]]], orc: [[0.12, 0.066, 0.042], [0.24, 0.155, 0.105]] };
const CREAM = [[0.36, 0.335, 0.3], [0.5, 0.48, 0.45]]; // (black powder's smoke once it has cooled)
// black powder burns to smoke: a fat white bank rolls out of the fire; a bomb leaves earth and smoke standing in a column, those of a stick join into one wall. A few rolls of
// smoke each: how many, how far out, how high, how wide (in fireballs)
const BANKS = { bank: [[3, 0.46, 0.15, 0.6], [2, 0.24, 0.38, 0.7]], wall: [[2, 0.42, 0.2, 0.7], [2, 0.2, 0.56, 0.8], [1, 0.05, 0.95, 0.72]] };
const CLOUD = {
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
      // (a spark that flies past the lens stays a thin streak: as wide as in life it was a grain of rice)
      const off = vec2(local.x.mul(c).sub(local.y.mul(s)), local.x.mul(s).add(local.y.mul(c))).mul(flat ? A.w : mix(A.w, min(A.w, cameraViewMatrix.mul(vec4(A.xyz, 1)).z.negate().mul(0.0045)), smoothstep(1.3, 2, Cc.y)));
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
    const p2 = uv().sub(0.5).toVar(), turn = p2.x.mul(p2.y).mul(14).add(Cc.x.mul(3)), torn = sin(p2.x.mul(15).add(Cc.x.mul(7)).add(sin(p2.y.mul(11)).mul(1.6))).mul(sin(p2.y.mul(17).sub(Cc.x.mul(5)).add(sin(p2.x.mul(9)).mul(1.8)))).add(sin(turn).mul(0.5));
    const wave = smoothstep(0.05, 0.7, d).pow(1.5).mul(float(1).sub(smoothstep(0.52, 1, d))).mul(smoothstep(-0.35, 0.95, torn).mul(0.85).add(0.15)); // (3: a low swell of dust, wide, soft on both sides and broken: a clean line was a ring of chalk)
    const ring = mix(mix(band, front, Cc.z.sub(1).clamp(0, 1)), wave, Cc.z.sub(2).clamp(0, 1));
    const fade = smoothstep(0, 1, behind().sub(vDist).div(vSoft));
    // (a streak: a white-hot thread in a faint glow of its colour, not an even oval)
    const streak = smoothstep(1.3, 2, Cc.y), thread = d.mul(d).mul(-9).exp().mul(3.2).add(d.mul(d).mul(-3).exp().mul(0.3)).mul(float(1).sub(smoothstep(0.8, 1, d)));
    m.colorNode = vec4(B.rgb, B.w.mul(mix(mix(soft.mul(soft), thread, streak), ring, Cc.z.min(1))).mul(fade).mul(float(1).sub(vMist.mul(0.55))));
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
  // (a lump, knocked about, not a box: they looked like boxes in the sky)
  // (its flag is a share: in the hollows and on every third face less of the piece's own colour and more of a dark brown. With twenty plain faces it lay on the mud as a cut gem)
  const ck = new Kit(5); { const lump = new THREE.IcosahedronGeometry(1, 1), p = lump.attributes.position, deep = []; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), b = Math.sin(x * 11.3 - y * 9.1 + z * 4.2 + 1.7) * 0.6 + Math.sin(x * 17 + y * 13 - z * 19) * 0.4, r = 0.56 + 0.15 * Math.sin(x * 5.1 + y * 3.7 + z * 7.3) + 0.11 * b; deep.push(b); p.setXYZ(i, x * r * 1.15, y * r * 0.85, z * r); } ck.add(lump, '#1a130d', F.TEAM); for (let i = 0; i < deep.length; i++) ck.C[i * 4 + 3] = 0.76 + 0.16 * deep[i] - 0.2 * ck.rand() * (((i / 3) | 0) % 3 === 0); }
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
  const clouds = [], heats = [], stacks = []; // (heats: the craters that still burn; stacks: the columns of smoke that stand)
  const room = (x, z, S) => {
    let q = 0; for (const c of clouds) if (Math.abs(c.x - x) < 220 && Math.abs(c.z - z) < 160) q += c.s * c.s;
    clouds.push({ x, z, s: S, t: 3 }); if (clouds.length > 60) clouds.shift();
    return Math.min(1, Math.max(0.3, 1.15 - q / 2.2e4)); // (the third one near by is thinner already, from the sixth on they are at their thinnest: whoever fights there stays in sight)
  };
  // ---- An order of fires (2026-12-27: "nine fires of one size and one yellow, four that compete": the eye had nowhere to go). Of all that burns in the picture one leads: the widest, the
  // freshest, the nearest to the middle. It has its full size, the hottest heart and the tall column; the others are smaller, duller and sooner over, more smoke than flame (toon.js rank). When it is
  // over the next one rises. A fire of a wreck holds on longer than a blast, so there is one great one of them too (great). All of it eases within a quarter of a second
  const order = [], used = new Uint8Array(RANKS), CHORUS = RANKS - 1; let lead = null, great = null; up.rank[CHORUS] = 0.6; // (CHORUS: burning trees, houses, spots of fire: they never lead)
  const strength = q => {
    const e = seen.elements, w = e[3] * q.x + e[7] * q.y + e[11] * q.z + e[15], fresh = q.life ? Math.pow(Math.max(0, 1 - q.t / q.life), 0.6) : q.k; if (!(w > 1) || !(q.on > 0)) return 0;
    const X = Math.abs(e[0] * q.x + e[4] * q.y + e[8] * q.z + e[12]) / w, Y = Math.abs(e[1] * q.x + e[5] * q.y + e[9] * q.z + e[13]) / w;
    return q.s / w * fresh * (1 - 0.45 * Math.min(1, X * X + Y * Y)) * Math.min(1, Math.max(0.001, (1.25 - Math.max(X, Y)) / 0.33));
  };
  const enter = (x, y, z, s, life, k = 1) => {
    let i = 1; while (i < CHORUS && used[i]) i++; if (i === CHORUS) return { i, w: 0.3, x, y, z, s, t: 0, life, k, on: 0 };
    const q = { i, x, y, z, s, t: 0, life, k, on: 1, w: 0.3 }, v = strength(q), l = lead ? strength(lead) : 0; used[i] = 1; order.push(q);
    if (v >= l * (lead && !lead.life ? 1.1 : 1.35)) { lead = q; q.w = 1; } else q.w = 0.42 * Math.min(1, v / (l + 1e-9)); up.rank[i] = q.w; return q;
  };
  const rankAll = dt => {
    let best = null, most = 0, top = null, high = 0; const was = lead ? strength(lead) : 0, held = great ? strength(great) : 0;
    for (let n = order.length - 1; n >= 0; n--) { const q = order[n]; q.t += dt; if (!q.life) q.on -= dt * 2; if (q.life ? q.t > q.life + 4.5 : q.on < -5) { used[q.i] = 0; up.rank[q.i] = 0.3; order.splice(n, 1); if (lead === q) lead = null; if (great === q) great = null; continue; } const v = q.v = strength(q); if (v > most) { most = v; best = q; } if (!q.life && v > high) { high = v; top = q; } }
    if (best && (!lead || best !== lead && most > was * 1.35)) lead = best; if (top && (!great || held <= 0 || top !== great && high > held * 1.6)) great = top;
    const l = lead ? lead.v || 0 : 0, k = 1 - Math.exp(-dt * 9); for (const q of order) { q.w += ((q === lead ? 1 : q === great ? 0.74 : 0.42 * Math.min(1, (q.v || 0) / (l + 1e-9))) - q.w) * k; up.rank[q.i] = q.w; }
    up.rank[CHORUS] += ((l > 0 ? 0.42 : 0.8) - up.rank[CHORUS]) * k;
  };
  const warm = c => c[0] > c[1] && c[1] > c[2] && c[2] < 0.35 * c[0] ? [c[0], Math.max(c[1], 0.44 * c[0]), Math.max(c[2], 0.14 * c[0])] : c; // (the light a fire throws is yellower than the fire: with its own deep orange brown soil came out blood red)
  const daylight = () => { const c = AIR.lit.value, v = Math.min(1, Math.max(0, (c.r - 0.42) / 0.5)); return v * v * (3 - 2 * v); }; // (0 at night .. 1 by day: the moon's light is blue)
  const thin = () => 0.35 + 0.65 * K; // (and less on the lower graphics levels)
  // one roll of burning gas, a film of it (toon.js film_), s px across at its widest. No two alike: three films, mirrored, turned a little, squeezed, some quicker than others.
  // o: film, of its smoke c0, c1, cold (only smoke), a, delay, frame, vx, vy, vz, wind, pull, room (0.3 .. 1: among many others it thins out sooner)
  const gas = (x, y, z, s, l, st, o = {}) => up.add({ sheet: o.film || (Math.random() < 0.5 ? 'filmB' : 'filmC'), frame: o.frame || 0, x, y, z, vx: o.vx || 0, vy: o.vy != null ? o.vy : 5, vz: o.vz || 0, drag: o.drag != null ? o.drag : 1.1, grav: -1.6, wind: o.wind != null ? o.wind : 1.1, life: l * rnd(0.88, 1.14), s0: s * (o.cold ? 0.8 : 1.3), s1: s * 1.75, ease: o.cold ? 5 : 2.8,
    rot: rnd(-0.42, 0.42) + (o.rot || 0), spin: rnd(-0.05, 0.05), asp: (o.asp || rnd(0.92, 1.12)) * (Math.random() < 0.5 ? -1 : 1), a: o.a != null ? o.a : 1, c0: o.c0 || st.smoke[0], c1: o.c1 || st.smoke[1], ramp: st.ramp, heat: o.cold ? [-0.62, -2.4] : [st.heat + 0.05, st.heat - 0.12], cut: [0, 0.6], hold: o.room ? 0.2 + 0.26 * o.room : 0.46, fade: o.room ? 1 - 0.5 * o.room : 0.5, shade: st.clear ? -st.clear : 0.27, pull: o.pull != null ? o.pull : 0.3, delay: o.delay || 0, crew: o.crew || 0, keep: o.keep || 0, of: [o.form || 0, o.under || 0, 0] }); // (under: how much what burns below lights it as it leaves the fire; form: 1 the cap of a mushroom)
  // a column of smoke h px tall that stands on what burns for l seconds: a film that runs on and on (it comes up and thins out by itself, so the next one can take over from it)
  const column = (x, y, z, h, l, o = {}) => up.add({ sheet: 'filmP', fps: rnd(9, 12), x, y: y - h * 0.03, z, vy: 1.5, life: l, s0: h * 0.86, s1: h * 1.14, ease: 1, ay: 0.48, asp: rnd(0.95, 1.35) * (Math.random() < 0.5 ? -1 : 1), a: 0.95, c0: SOOT[0], c1: SOOT[0], cut: [0, 0.5], hold: 0.45, fade: 1, shade: 0.16, pull: 0.12, ...o });
  // the smoke of the fire that leads: rolls that climb out of it one after the other, each wider, later and further down the wind than the one under it, still lit by the fire below; tall h px, l how long
  const tower = (x, y, z, s, h, l, st, o = {}) => { for (let i = 0, n = K > 0.5 ? 5 : 3; i < n; i++) { const u = i / (n - 1), v = rnd(0.92, 1.08); gas(x + wind[0] * h * 0.045 * u * u + rnd(-0.05, 0.05) * s, y + h * (0.14 + 0.46 * u), z + wind[1] * h * 0.045 * u * u, s * (0.7 + 0.42 * u) * v, l * (0.82 + 0.28 * u), st, { cold: true, frame: 6, under: 0.5 - 0.4 * u, vy: h * (0.1 + 0.05 * u), wind: 1 + 0.8 * u, delay: 0.18 + 0.16 * i, a: 0.96 - 0.08 * u, pull: 0.16 - 0.1 * u, rot: rnd(-0.4, 0.4), ...o }); } }; // (they lie well into one another: further apart it was a string of black balls)
  const slush = (c, k) => c[1].map((v, i) => v * (1 - k) + c[2][0][i] * k); // (what a blast or a wheel throws up from under snow is earth with some snow in it: white puffs on brown ground were popcorn)
  const soilAt = (x, z) => SOIL[(fx.landAt && fx.landAt(x, z)) || 'human'] || SOIL.human;
  // earth thrown up in a fan, w px wide, that falls back into its own dust (a film as well); snow lies on top of it in the highlands
  const fan = (x, y, z, w, l, c, o = {}) => up.add({ sheet: 'filmE', x, y: y - w * 0.035, z, life: l * rnd(0.9, 1.12), s0: w * 0.94, s1: w * 1.06, ease: 1.5, ay: 0.46, asp: rnd(0.88, 1.2) * (Math.random() < 0.5 ? -1 : 1), rot: rnd(-0.06, 0.06), wind: 0.25, c0: c[0], c1: c[1], ramp: RAMP.blast, cut: [0, 0.22], hold: 0.36, fade: 1, shade: 0.3, pull: 0.02, ...o });
  // a flame standing on its spot (h tall), licking for its life (toon.js flame_: its shape is worked out there)
  // (once the films are in: films of real flames, toon.js burn_; they fill four fifths of their card)
  const flame = (x, y, z, h, life, o = {}) => {
    const real = T.films, c = { sheet: real ? Math.random() < 0.72 ? 'fireL' : 'fireB' : 'flameA', fps: real ? rnd(13, 18) : 24, x, y, z, vy: h * 0.05, life, s0: h * 0.85, s1: h * 1.1, ay: 0.47, asp: rnd(0.9, 1.4) * (Math.random() < 0.5 ? -1 : 1), rot: rnd(-0.08, 0.08), cut: real ? [0, 0.85] : [0.24, 0.75], hold: 0.5, heat: [0.06, -0.16], fade: 0.5, wind: 0.06, pull: 0.6, crew: CHORUS, ...o }; // (pull: it stands before its own smoke; it stays on what burns: it leans with the wind, it does not sail off with it)
    if (real) { c.s0 *= 1.24; c.s1 *= 1.24; c.asp /= 1.12; } return up.add(c);
  };
  // a spark that climbs out of a fire and drifts off
  const cinder = (x, y, z, sz) => glow.add(x, y, z, rnd(-5, 5), rnd(14, 28) * Math.sqrt(sz), rnd(-5, 5), rnd(0.6, 1.3), rnd(0.6, 1) * Math.sqrt(sz), 0.22, 1, 0.1, FIRE[0], [1, 0.2, 0.03], { grav: -4, drag: 0.5, str: 2.6, wind: 1.6 });
  // no two fires burn alike: the place decides. One stands up in a few tall licks with smoke coming off their tips, one is a broad low bed, one now this, now that
  const burning = (x, y, z, h, life, sz) => {
    const d = Math.random() < 0.5 ? -1 : 1, own = Math.abs(Math.sin(Math.round(x / 26) * 12.9898 + Math.round(z / 26) * 78.233)) * 7.31 % 1, tall = own < 0.35 || own > 0.75 && Math.random() < 0.35;
    if (tall) {
      const H = h * rnd(0.9, 1.25); flame(x, y, z, H, life * rnd(0.9, 1.2), { asp: rnd(0.75, 1.15) * d });
      if (Math.random() < 0.4) up.add({ sheet: 'puff', fps: 0, x, y: y + H * 0.72, z, vx: rnd(-1, 1), vy: rnd(12, 18) * Math.sqrt(sz), vz: rnd(-1, 1), life: rnd(1.1, 1.8), s0: H * 0.24, s1: H * 0.75, a: 0.85, c0: SOOT[0], c1: SOOT[1], heat: [0.16, -1.2], rot: rnd(-0.6, 0.6), spin: rnd(-0.3, 0.3), asp: d, drag: 0.3, grav: -3, wind: 1.4, hold: 0.1, fade: 0.6, delay: life * 0.25 });
    } else flame(x + rnd(-1.4, 1.4) * sz, y - 0.3 * sz, z + rnd(-0.6, 1.2) * sz, h * rnd(0.5, 0.8), life * rnd(0.8, 1.2), { asp: rnd(1.4, 2.4) * d });
    if (Math.random() < 0.4) cinder(x + rnd(-1.5, 1.5) * sz, y + h * 0.3, z, sz);
  };
  const fx = {
    toon: T,
    leads: 1, // (how much the last blast leads the picture, 0 .. 1: impact.js)
    // one roll of burning gas of its own (a film, see gas above); nothing before the films are in
    gas(...a) { return T.films ? gas(...a) : -1; },
    level(k, n = 0) {
      K = k; T.reel(k < 0.5);
      if (n !== nLights) { // (changes with the graphics level only)
        while (!opt.lamps && lights.length < n) { const l = new THREE.PointLight('#ff9a4a', 0, 120, 2); l.castShadow = false; scene.add(l); lights.push(l); }
        for (let i = 0; i < Math.max(n, lit.length); i++) { if (lights[i]) { lights[i].visible = i < n; lights[i].intensity = 0; } lit[i] = null; }
        nLights = n;
      }
    },
    get wind() { return wind; },
    // somebody who fights at (x, y, z), r wide: in this picture smoke before him opens (toon.js Veil; told anew for every picture, before step)
    sight(x, y, z, r) { up.veil.men.push(x, y, z, r); },
    get veiled() { return up.veil.dense; }, // (how much of the picture lay under dense smoke before it was thinned, 0 .. 1)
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
      let n = rate * K * 0.13; while (n > 0) { if (n < 1 && Math.random() > n) break; n--; burning(x + rnd(-2, 2) * sz, y - 1.5 * sz, z + rnd(-2, 2) * sz, rnd(12, 20) * sz, rnd(0.8, 1.25), sz); }
    },
    smoke(x, y, z, sz = 1, a = 0.5, dark = 0) {
      if (Math.random() > K) return;
      puff(x + rnd(-2, 2), y, z + rnd(-2, 2), rnd(2, 7), rnd(8, 16), rnd(-2, 3), rnd(2, 3.6), 4 * sz, 15 * sz, a, dark ? SOOT[0] : SMOKE[0], dark ? SOOT[1] : SMOKE[1], { drag: 0.35, ease: 3.5, hold: 0.08, fade: 0.35 });
    },
    // a soft puff from a chimney: small at the mouth, drifting and spreading as it rises (coal: Ages 3 and up)
    chimney(x, y, z, sz = 1, coal = 0) {
      if (Math.random() > K) return;
      const c = FLUE[coal ? 1 : 0];
      puff(x + rnd(-0.5, 0.5) * sz, y, z + rnd(-0.5, 0.5) * sz, rnd(1.5, 4.5), rnd(6, 10) * sz, rnd(-1, 2), rnd(2.6, 4.2), 2 * sz, 9 * sz, coal ? 0.6 : 0.5, c[0], c[1], { drag: 0.25 });
    },
    dust(x, y, z, sz = 1, a = 0.5) {
      if (Math.random() > K) return;
      const c = soilAt(x, z), hi = c[2] ? slush(c, 0.3) : sc3(c[1], 1.45); puff(x, y, z, rnd(-9, 9), rnd(1, 4), rnd(-9, 9), rnd(0.8, 1.6), sz * 0.7, sz * 1.8, a * 0.8, hi, sc3(hi, 1.25), { drag: 1.4, shade: 0.5, asp: rnd(1.3, 2.1) * (Math.random() < 0.5 ? -1 : 1), rot: rnd(-0.2, 0.2), hold: 0.12, fade: 0.7 }); // (the colour of the soil it is made of, low and wide: pale round puffs were popcorn)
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
        const a = Math.random() * 6.283, sp = rnd(0.3, 1) * speed, c0 = col(cols[(Math.random() * cols.length) | 0]), dull = o.bright ? 1 : Math.min(1, rnd(0.1, 0.2) / (c0[0] * 0.3 + c0[1] * 0.59 + c0[2] * 0.11)), c = sc3(c0, dull); // (clods and rubble are darker than what they broke off: pale ones looked like scraps of paper)
        chunks.push({ x, y, z, vx: Math.cos(a) * sp, vy: rnd(0.6, 1.4) * speed, vz: Math.sin(a) * sp, yaw: Math.random() * 6, rot: Math.random() * 4, sy: rnd(-6, 6), sr: rnd(-6, 6), s: (0.55 + 1.75 * Math.pow(Math.random(), 2.6)) * (o.size || 1), c, t: 0, wet: false, life: rnd(2.5, 4) * (o.life || 1), smoke: o.smoke ? rnd(0.6, 1.6) : 0, thin: o.thin || 1 }); // (thin: leaves are flakes, no blocks)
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
      flat.add({ sheet: 'ring', fps: 0, x, y: y + 0.5, z, life: life * 1.4, s0: r0, s1: r1, a: Math.min(1, a * 1.1), fade: 0.6, c0: c ? col(c) : DUST[0], c1: c ? col(c) : DUST[1], rot: rnd(0, 6.28), spin: rnd(-0.3, 0.3), cut: [0.42, 1.02], hold: 0.1, shade: 0.75 });
    },
    // glowing bits that arc out and fall, cooling from yellow to red
    embers(x, y, z, n = 8, speed = 30, c = '#ffcf6a', sz = 1) {
      const gy = gyAt(x, z), c0 = col(c);
      for (let i = 0; i < n * K; i++) { const a = Math.random() * 6.283, e = rnd(0.5, 1.4), sp = rnd(0.3, 1) * speed; glow.add(x, y, z, Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp, Math.sin(a) * Math.cos(e) * sp, rnd(0.7, 1.9), (0.55 + 1.1 * Math.pow(Math.random(), 2)) * sz, 0.3 * sz, 1, 0.25, c0, [1, 0.16, 0.02], { grav: 34, drag: 0.8, str: rnd(2.4, 4.6), gy }); }
    },
    // one puff of a smoke column (a burning wreck, a fire): dense and dark where it leaves the fire, still glowing for a moment; it rises, swells, leans with
    // the wind and is torn thin above. Three thick columns in the picture are enough: those of further fires are thin, or the smoke hides the fight
    plume(x, y, z, sz = 1, a = 0.55, dark = 1, life = 5, crew = CHORUS) {
      const stands = T.films && life >= 4; if (!stands && Math.random() > Math.max(0.35, K) * 0.6) return;
      let s = stacks.find(s => Math.abs(s.x - x) < 34 && Math.abs(s.z - z) < 34); if (!s) stacks.push(s = { x, z, t: 0, next: 0 }); s.t = 1.6;
      if (stands) { // (a wreck: its column is a film, a new one every two seconds in the old one's place)
        if (s.next > 0) return; let n = 0; for (const q of stacks) { if (q === s) break; if (inPicture(q.x, y, q.z, 0)) n++; } if (n >= 5) return;
        const l = rnd(3.4, 4.2), v = rnd(0.85, 1.25), few = n >= 2 ? 0.7 : 1; s.next = l * 0.4;
        column(x, y, z, 50 * Math.pow(sz, 0.8) * (0.7 + 0.4 * a) * rnd(0.9, 1.12) * (few < 1 ? 0.8 : 1), l, { a: Math.min(0.96, 0.6 + 0.5 * a) * few, c0: dark ? sc3(SOOT[0], 0.8 * v) : SMOKE[0], c1: dark ? sc3(SOOT[0], 0.8 * v) : SMOKE[0], keep: n < 2 && sz > 1.1 ? 0.95 : 0.25, crew, of: dark ? [0, Math.min(1, 0.35 + 0.5 * a), 0] : null }); return;
      } if (inPicture(x, y, z, 40)) { let n = 0; for (const q of stacks) { if (q === s) break; if (inPicture(q.x, y, q.z, 0)) n++; } if (n >= 3) { if (Math.random() < 0.55) return; a *= 0.6; life *= 0.7; } }
      const v = rnd(0.85, 1.2), c0 = dark ? sc3(SOOT[0], v) : SMOKE[0], c1 = dark ? sc3(SOOT[1], v) : SMOKE[1], side = rnd(-1, 1);
      puff(x + rnd(-1.5, 1.5) * sz, y, z + rnd(-1.5, 1.5) * sz, rnd(-1.5, 1.5), rnd(10, 16) * Math.sqrt(sz), rnd(-1.5, 1.5), life * rnd(0.6, 0.95), 5 * sz, rnd(15, 24) * sz, Math.min(0.94, a * 1.35), c0, c1, { drag: 0.25, grav: -1.5, wind: 1.5, ease: 3, hold: 0.12, fade: 0.45, heat: dark ? [0.1, -1.6] : [0, 0], asp: rnd(0.85, 1.15) * (Math.random() < 0.5 ? -1 : 1), of: [side * 0.45, 0.2, 0.2], spin: -0.3 * side }); // (they swell at once, so they join into a column; they roll outward)
    },
    // one seat of the fire on a wreck (view.js wreckFire): flames w wide and at most h tall that stay where they burn for `life` seconds; k: how hard it burns; jet: how far they are blown to one side
    seat(x, y, z, w, h, life, k = 1, axis = null, jet = 0, crew = CHORUS) {
      const bed = w / h > 1.5; flame(x, y, z, h, life * 1.25, { vy: 0, s0: h * 0.92, s1: h, asp: Math.max(0.5, w / h) * (Math.random() < 0.5 ? -1 : 1), rot: jet + rnd(-0.05, 0.05), hold: 0.55, heat: [0.03 + 0.05 * k, -0.12], wind: 0, axis, crew, ...(T.films ? { sheet: bed || Math.random() < 0.6 ? 'fireL' : 'fireB', cut: [0, 0.9] } : { cut: [0.24, 0.85] }) });
      if (T.films && k > 0.62 && Math.random() < 0.55) { // (oil: a roll of burning gas breaks out of it and is black smoke before it is over the hull)
        const s = Math.min(h * 0.95, 26) * rnd(0.7, 1.1); gas(x + rnd(-0.3, 0.3) * w, y + h * rnd(0.35, 0.6), z - 1, s, rnd(1.1, 1.7), STY.fuel, { film: Math.random() < 0.5 ? 'filmB' : 'filmC', frame: 3, vy: rnd(13, 20), wind: 1.5, a: 0.92, delay: rnd(0, 0.4), pull: 0.25, crew });
      }
      if (Math.random() < k * 0.8) cinder(x + rnd(-0.4, 0.4) * w, y + h * 0.35, z, h / 14);
    },
    // a wreck asks for its place in the order of fires, anew for every picture: l is what it got the last time (or null), s how wide its fire is, k how hard it burns now (0 .. 1). w in what it gets: how
    // much it leads, i its number for the cards; great(l): it is the one great fire of a wreck in this picture
    hold(l, x, y, z, s, k) { if (!l || !used[l.i] || !order.includes(l)) l = enter(x, y, z, s, 0, k); l.x = x; l.y = y; l.z = z; l.s = s; l.k = k; l.on = l.i === CHORUS ? 0 : 1; return l; },
    great(l) { return !!l && l === great; },
    // the great fire: fuel has run out of the hull and burns round it in a lake, rolls of burning gas break out of it and climb as one black column, the ground under it is charred and glows in its cracks,
    // and all round lies its light. m: what it keeps between two pictures ({} at first); L, W: half as long and wide as the hull; cs, sn: the way that lies; k: how hard it burns
    lake(m, dt, x, y, z, L, W, cs, sn, k, crew) {
      if (!T.films || !inPicture(x, y, z, 60)) return; const at = (u, v) => [x + cs * u + sn * v, z + cs * v - sn * u]; m.t = m.t || [0, 0, 0, 0, 0, 0, 0];
      for (let i = 0; i < 7; i++) { // (0: the great flame out of the middle of the hull, 1, 2: its shoulders, 3 .. 6: low fire on the fuel round it. Seven beds of one height were a ring of candles)
        if ((m.t[i] -= dt) > 0) continue; const [u, v, tall, wide] = [[-0.08, -0.35, 1.95, 0.95], [-0.5, -0.1, 1.2, 1.15], [0.46, -0.15, 0.95, 1.25], [-0.95, 0.75, 0.42, 2.3], [0.1, 1.25, 0.5, 2.7], [0.98, 0.7, 0.3, 2.2], [0.75, -1.1, 0.46, 2.2]][i], life = rnd(1.5, 2.1), [X, Z] = at(u * L + rnd(-1.5, 1.5), v * (W + 3) + rnd(-1, 1)), on = i < 3 ? y + 3 : gyAt(X, Z) - 1, h = tall * rnd(0.88, 1.12) * (12 + L) * (0.5 + 0.5 * k);
        m.t[i] = life * rnd(0.46, 0.56); flame(X, on, Z, h, life * 1.2, { vy: 0, s0: h * 0.94, s1: h * 1.05, asp: wide * rnd(0.9, 1.1) * (Math.random() < 0.5 ? -1 : 1), hold: 0.5, heat: [i < 3 ? 0.04 : 0, -0.12], wind: 0, crew, pull: i < 3 ? 0.08 : 0.14, sheet: i < 3 || Math.random() < 0.4 ? 'fireB' : 'fireL' }); if (Math.random() < 0.4) cinder(X, y + h * 0.5, Z, 1.6);
      }
      // rolls of burning gas break out of the hull one after the other, as wide as it is long. Each climbs, burns for its first second and is a roll of the black column from then on, with a glow in its folds:
      // fire and smoke are one body (the smoke used to begin a long way over the flames)
      if ((m.g = (m.g || 0) - dt) <= 0) { m.g = rnd(0.3, 0.4); const s = (15 + L) * rnd(0.78, 1.14) * (0.65 + 0.35 * k), [X, Z] = at(rnd(-0.3, 0.3) * L, rnd(-0.3, 0.3) * W); gas(X, y + s * 0.3, Z - 6, s, rnd(4.6, 5.4), STY.fuel, { vy: rnd(23, 28), drag: 0.16, wind: 1.6, a: 0.96, pull: 0.04, crew, keep: 0.85, rot: rnd(-0.4, 0.4), under: 0.8 * k }); }
      if ((m.f = (m.f || 0) - dt) <= 0) { m.f = 3.4; const s = (L + W) * 2.1 + 14; flat.add({ sheet: 'boomC', fps: 0, frame: 7, x, y: gyAt(x, z) + 1.6, z, life: 6, s0: s, s1: s * 1.02, rot: rnd(0, 6.28), a: 0.85, c0: [0.034, 0.024, 0.017], c1: [0.05, 0.038, 0.029], shade: 0.7, heat: [-0.12, -0.3], cut: [0.4, 1], hold: 0.55 }); }
      if ((m.s = (m.s || 0) - dt) <= 0) { m.s = 0.3; const s = (L + W) * 3.1 + 40; sheen.add(x, y + 3, z + 2, 0, 0, 0, 0.9, s, s * rnd(1, 1.1), rnd(0.085, 0.12) * k, 0, [1, 0.5, 0.16], [1, 0.42, 0.11], { spin: 0, drag: 0 }); }
    },
    // a house on fire (world.js): it burns along its ridge, from one end on, in tongues of three heights, one of them the great one, and a low one licks out at the eave; sparks fly off it and one black column stands
    // over it (it was a single flat flame that lay on the slope). m: what it keeps between two pictures ({} at first), model: its roof's height and where on it things burn, u: how far it has burnt (0 .. 1)
    roof(m, dt, x, y, z, yaw, model, u) {
      const p = model.fire[1], top = model.top || 18; if (!T.films || !p) { const q = model.fire[0]; fx.fire(x + rnd(-4, 4), y + q[1] * 1.5, z + rnd(-3, 3), dt * 22, 1.8); return; }
      if (!m.t) { m.t = [0, 0, 0, 0, 0, 0]; m.end = Math.random() < 0.5 ? -1 : 1; } if (fx.onFire) fx.onFire(x, z, dt * 26 * Math.min(1, 0.4 + u * 2)); if (!inPicture(x, y, z, 60)) return;
      const W = Math.abs(p[0]) / 0.5, D = Math.abs(p[2]) / 0.3, long = W >= D, L = Math.max(W, D), B = Math.min(W, D), cs = Math.cos(yaw), sn = Math.sin(yaw), at = (a, b) => { const i = long ? a : b, j = long ? b : a; return [x + i * cs + j * sn, z + j * cs - i * sn]; }, axis = long ? [cs, 0, -sn] : [sn, 0, cs], hot = Math.min(1, 0.5 + u * 2.4) * (u > 0.85 ? 1 - (u - 0.85) * 3 : 1);
      for (let i = 0; i < 6; i++) { // (how far along the ridge, how far down the slope, how high up, how tall, how wide for that; when it catches)
        const [a, b, h, tall, wide, on] = [[0.62, 0, 0.8, 0.72, 0.95, 0], [0.26, 0, 0.84, 1.3, 0.8, 0.02], [-0.1, 0.1, 0.8, 0.5, 1.5, 0.08], [-0.44, 0, 0.82, 0.92, 0.85, 0.14], [0.1, 0.62, 0.5, 0.42, 1.9, 0.2], [-0.8, 0, 0.8, 0.4, 1.4, 0.26]][i]; if (u < on || (m.t[i] -= dt) > 0) continue;
        const life = rnd(1.2, 1.8), H = (9 + L * 0.62) * tall * hot * rnd(0.88, 1.14), [X, Z] = at((a + rnd(-0.05, 0.05)) * L * m.end, b * B); m.t[i] = life * rnd(0.5, 0.62); fx.seat(X, y + top * h, Z, H * wide, H, life, 0.6, axis, 0);
        if (i < 4) for (let j = 0; j < 2; j++) glow.add(X + rnd(-2, 2), y + top * h + H * rnd(0.3, 0.7), Z, rnd(-7, 7), rnd(16, 34), rnd(-5, 5), rnd(0.8, 1.7), rnd(0.7, 1.15), 0.25, 1, 0.1, FIRE[0], [1, 0.2, 0.03], { grav: -4, drag: 0.5, str: 2.4, wind: 2 });
      }
      if (Math.random() < dt * 7) { const [X, Z] = at(0.15 * L * m.end, 0); fx.plume(X, y + top * 0.9, Z, 0.9 + L * 0.035, 0.55 + 0.4 * hot, 1, 4.4); }
    },
    // the thin smoke of what has burnt out: a thread that climbs, sways and is gone
    wisp(x, y, z, sz = 1, a = 0.42) {
      if (Math.random() > Math.max(0.4, K)) return; const v = rnd(0.85, 1.2), side = Math.random() < 0.5 ? -1 : 1;
      puff(x + rnd(-0.7, 0.7) * sz, y, z + rnd(-0.7, 0.7) * sz, rnd(-1, 1), rnd(7, 11), rnd(-1, 1), rnd(2.4, 3.8), 2.4 * sz, rnd(7, 10) * sz, a, [0.05 * v, 0.047 * v, 0.045 * v], [0.2 * v, 0.195 * v, 0.19 * v], { drag: 0.1, grav: -1.4, wind: 1.4, asp: rnd(0.7, 0.95) * side, hold: 0.3, fade: 0.3, cut: [0.3, 0.95], spin: -0.2 * side });
    },
    // flames licking up from a spot (a burning hull, a downed plane): rate as for fire()
    flames(x, y, z, rate, sz = 1) {
      if (rate > 0 && fx.onFire) fx.onFire(x, z, rate * sz);
      let n = rate * K * 0.125; while (n > 0) { if (n < 1 && Math.random() > n) break; n--; burning(x + rnd(-1.5, 1.5) * sz, y - 1.5 * sz, z + rnd(-1.5, 1.5) * sz, rnd(15, 25) * sz, rnd(0.8, 1.3), sz); }
    },
    // a blast: a flash, a drawn explosion that burns out into smoke, light on the ground, a ring of dust, dirt thrown up, sparks,
    // smoke, debris; k ~ 1 for a shell, 3+ for a heavy bomb. o.style: 'he' (default), 'powder' (Ages 1-2), 'fuel' (a vehicle
    // going up), 'plasma' (Techgothic); o.burn: incendiary (more fire, black smoke, embers); o.air: an air burst (no ground); o.wet: on
    // the water (no earth or dust); o.brief: its own smoke is soon gone (another cloud stands there); o.earth: how much earth it throws (1); o.flash, o.cols, o.chunks false; o.cloud: the cloud of smoke it leaves (CLOUD); o.coals: its
    // crater burns on
    blast(x, y, z, k = 1, o = {}) {
      const st = (o.style && o.style.art ? o.style : STY[o.style]) || (o.burn ? STY.fuel : STY.he), q = Math.sqrt(k), cnt = n => Math.max(1, Math.round(n * K));
      const sour = st.ramp === RAMP.serum, plasma = st.ramp === RAMP.plasma; // (burning serum: a small, dense fire under olive smoke)
      const air = !!o.air, S0 = 28 * Math.pow(k, 0.74) * (0.7 + 0.3 * st.fireK) * (sour ? 0.8 : 1), S1 = S0 < 58 || o.cloud === 'mushroom' ? S0 : 58 + (S0 - 58) * 0.5, kl = Math.min(k, 6.4), film = T.films, r = room(x, z, S1); // (r: less smoke where others hang already)
      const me = plasma ? null : o.brief && lead ? lead : enter(x, y, z, S1, 1 + 0.55 * q), w = fx.leads = me ? me.w : 1, crew = me ? me.i : 0, first = w > 0.7, S = S1 * (0.78 + 0.22 * w); // (its place in the order: one that does not lead starts smaller, and leaves less behind)
      if (!air && fx.onBlast) fx.onBlast(x, z, S); // (it blows the low fog aside: mist.js)
      // the first instant: a hard flash, gone after a tenth of a second, and the glow of the fire in the air round it (no brighter over the widest fires, or they burn out to white)
      const gl = Math.min(1, 80 / S), flash = o.flash ? col(o.flash) : st.core;
      glow.add(x, y + 4 * q, z, 0, 0, 0, 0.09, S * 0.9, S * 1.5, 0.3 * gl * (0.4 + 0.6 * w), 0, flash, st.core, { spin: 0 });
      glow.add(x, y + 5 * q, z, 0, 0, 0, 0.42 + 0.08 * q, S * 1.7, S * 2.3, 0.13 * gl * (0.4 + 0.6 * w), 0, col(st.glow), col(st.glow), { spin: 0 });
      if (st.star && (plasma || first)) fx.star(x, y + (air ? 0 : S * 0.24), z, S, st, air, crew);
      // the explosion itself, a film of burning gas from its white heart to the last rags of its smoke; the bigger ones roll in several, one after the other, out of its sides and its top
      const L = Math.min(3.6, 1.85 + 0.85 * q) * (st.life || 1) * (0.55 + 0.45 * r) * (o.brief ? 0.6 : 1), a0 = 0.48 + 0.52 * r, F = S * (o.earth ? 1.1 - 0.2 * o.earth : 1); // (F: how wide the fire is; a shell in the ground is mostly earth)
      // Three kinds, told apart at a glance (2026-12-27: "now all look like the second one"). A shell in the ground: a short, low flash, then only earth and grey dust. A machine that blows up: one big ball,
      // a black column after it. A bomb or a strike: two or three balls one after the other, each higher than the last, and the swell of dust that runs out under them
      const sort = air || plasma || sour ? '' : o.style === 'fuel' || o.burn ? 'fuel' : (o.earth || 1) >= 1.4 ? 'shell' : k >= 2.2 ? 'strike' : o.cloud === 'wall' ? 'bomb' : '', dug = sort === 'shell' ? 1 : 0;
      if (film) {
        const roll = (u, h, w, s, l, delay, more) => gas(x + u * F, y + h * F, z + w * F, s * F, l * L, st, { vy: (air ? 2 : 6) * q, a: a0, room: r, crew, keep: first ? 1.6 : 0, delay, ...more }), side = Math.random() < 0.5 ? -1 : 1;
        if (dug) roll(0, 0.26, 0, 0.82, 0.62, 0, { vy: 6 * q }); else roll(0, air ? 0 : 0.44, 0, sort === 'fuel' ? 1.24 : 1.06, 1, 0);
        if (sort === 'strike') { roll(0.46 * side, 0.34, 0.12, 0.66, 0.85, 0.11, { vx: 9 * q * side }); if (first && r > 0.5) roll(-0.16 * side, 1, -0.1, 0.86, 1, 0.24, { vy: 15 * q }); }
        else if (sort === 'bomb' && first) roll(0.1 * side, 0.86, -0.06, 0.62, 0.85, 0.12, { vy: 13 * q });
        if (first && !air && !plasma && !o.cloud && !sour && !dug && k >= 1.3) tower(x, y, z, S, S * (sort === 'strike' ? 2.3 : 1.95), sort === 'strike' ? 4.2 : 3.6, st, { crew, keep: 0.8 });
      } else up.add({ sheet: pick(st.art), x, y: y + (air ? 0 : S * 0.2), z, vy: 3 * q, life: 1.1, s0: S * 0.78, s1: S * 1.2, ease: 3.4, rot: rnd(-0.35, 0.35), c0: st.smoke[0], c1: st.smoke[1], ramp: st.ramp, heat: [st.heat + 0.27, st.heat - 1.1], cut: [0.3, 0.98], hold: 0.4, fade: 0.5, wind: 0.3, pull: 0.32 }); // (the films are not in yet: a drawn one)
      // streaks of fire thrown out of it in the first instant
      if (k >= 0.6) up.add({ sheet: 'hit', x, y: y + S * 0.24, z, life: 0.12 + 0.03 * q, s0: S * 0.9, s1: S * 1.7, rot: rnd(0, 6.28), a: 0.7 * (0.3 + 0.7 * w), cut: [0.4, 0.8], heat: [-0.04, -0.2], ramp: st.ramp, pull: 0.5 });
      // light: hard and pale for a quarter of a second, on the ground, the smoke and whoever stands there, then warm, dying with the fire (on the higher levels a real one)
      const shine = st === o.style ? st.glow : o.flash || st.glow; // (a race's own flash is the white-hot heart of its fire: the ground gets the colour of the fire)
      if (!air) { const c = col(shine); sheen.add(x, y + 2.5, z, 0, 0, 0, 0.4 + 0.07 * kl, S * 1.7, S * 2.3, opt.lamps && nLights ? 0.05 : 0.3, 0, c, sc3(c, 0.4), { spin: 0, drag: 0 }); } // (where a real light falls on the ground this is only the glow in the dust over it: any more hides the ground like paint)
      if (k >= (opt.lamps ? 0.6 : 1.2) || o.light) { const l = fx.light(x, y + (opt.lamps ? 27 - 9 * daylight() : 14) * q, z, shine, (opt.lamps ? sour ? 5 : dug ? 8.5 : 10.5 : 9) * (1 + kl) * (0.45 + 0.65 * w) * (1 - 0.5 * daylight()), (opt.lamps ? 175 - 95 * daylight() : 100) * q * (0.8 + 0.3 * w), opt.lamps ? 1.35 + 0.2 * kl : 0.28 + 0.06 * kl); if (l && opt.lamps) { l.hard = st.core; l.white = !air && fx.landAt && fx.landAt(x, z) === 'dwarf' ? 0.4 : 0.8; } } // (white: how much harder it is at first. Snow throws all of it back: any more and it burns out)
      if (!air && !o.wet) {
        const c = soilAt(x, z), dirt = o.style === 'fuel' ? 0 : st.dirt * (o.earth || 1) * (dug ? 1.25 : 1), snow = c[2]; // (a vehicle's fuel burns over the hull: no earth)
        // the shock: a low, wide, broken swell of dust and light that runs out over the ground, strongest in the first instant, gone in a third of a second; the fire lights it, and the hour (at
        // night a line of light in it was a ring of chalk)
        const hour = AIR.lit.value, day = Math.min(1, hour.r * 0.3 + hour.g * 0.6 + hour.b * 0.1); sheen.add(x, y + 2.2, z, 0, 0, 0, 0.24 + 0.05 * q, S * 0.9, S * 3.1, (0.045 + 0.13 * day) * (0.5 + 0.5 * w), 0, snow ? [0.9, 0.82, 0.76] : [0.8, 0.5, 0.26], snow ? [0.7, 0.72, 0.78] : [0.42, 0.33, 0.22], { ring: 3, spin: 0, drag: 0 });
        // the earth: a dark fan of it behind the fire, a low one before its foot; snow is thrown wider than what lies under it
        if (dirt && film) {
          const u = S * (1.02 + 0.5 * Math.min(1.5, dirt)) * (0.8 + 0.2 * w) * (1 + 0.2 * dug), l = (1.2 + 0.3 * q) * (0.55 + 0.45 * r) * (1 + 0.25 * dug), a = 0.5 + 0.5 * r;
          fan(x, y, z - S * 0.12, u, l, c, { a, crew, ...(dug ? { asp: rnd(0.74, 0.92) * (Math.random() < 0.5 ? -1 : 1) } : null) }); if (snow && r > 0.6) fan(x + rnd(-0.1, 0.1) * u, y, z + S * 0.1, u * 1.06, l * 0.7, [slush(c, 0.45), slush(c, 0.8)], { a: 0.6 * a, delay: 0.01, pull: 0.12, hold: 0.1, crew });
          if (first && k >= 0.8 && r > 0.5) fan(x + rnd(-0.2, 0.2) * u, y, z + S * 0.2, u * rnd(0.5, 0.62), l * 0.7, c, { a, delay: 0.03, pull: 0.5, crew });
        }
        const c0 = snow ? slush(c, 0.2) : sc3(c[1], 0.95), c1 = snow ? slush(c, 0.4) : sc3(c[1], 1.25), low = k >= 0.8 ? cnt(first && !dug ? 4 : 2) : 1;
        // what a shell leaves over its hole: soot and earth in one dark, leaning cloud, half as tall again as it is wide, that bursts out of the middle of the fan and is lit from below for a moment; at its foot two
        // low rolls of pale dust, the skirt. (It was pale dust all over, nearly the colour of the ground: no weight. A blast is dark against light ground)
        if (film && dug && k >= 0.8) {
          const lean = Math.random() < 0.5 ? -1 : 1, dark = [0, 1, 2].map(i => (c[0][i] * 0.7 + st.smoke[0][i] * 0.5) * 0.8), grey = snow ? slush(c, 0.12) : sc3(c[1], 0.62);
          for (let i = 0, n = first && r > 0.5 ? 3 : 1; i < n; i++) gas(x + [0, 0.24, -0.16][i] * lean * S, y + S * [0.5, 0.74, 0.92][i], z - S * [0.14, 0.18, 0.1][i], S * [1.12, 0.96, 0.74][i], L * [0.95, 0.88, 0.76][i], st, { cold: true, frame: 5, c0: dark, c1: grey, vx: [0, 0.35, -0.25][i] * lean * S, vy: [14, 21, 27][i] * q, drag: 1.5, delay: [0.05, 0.07, 0.1][i], a: [0.96, 0.94, 0.9][i] * a0, room: r, pull: 0.06, under: [0.9, 0.35, 0][i], crew, keep: first ? 2.4 : 0 }); // (a heap, not a stack: the second leans one way, the third the other. keep: the leading one stands for two seconds, thinned like any other smoke it was gone after one)
          for (let i = 0, n = first && r > 0.5 ? 2 : 1; i < n; i++) { const e = i ? 1 : -1; gas(x + e * S * 0.34, y + S * 0.1, z + S * 0.06, S * rnd(0.36, 0.48), L * rnd(0.6, 0.75), st, { cold: true, asp: rnd(1.3, 1.6), c0: snow ? slush(c, 0.3) : sc3(c[1], 0.9), c1: snow ? slush(c, 0.6) : sc3(c[1], 1.25), vx: e * S * rnd(0.6, 0.85), vy: 2 * q, drag: 1.8, delay: 0.06 + 0.04 * i, a: 0.6 * a0, room: r * 0.8, pull: 0.1, crew }); }
        }
        if (film && sort === 'strike') for (let i = 0, n = Math.round((first ? 9 : 5) * r * thin()), a0 = rnd(0, 6.283); i < n; i++) { const a = a0 + (i + rnd(-0.25, 0.25)) / n * 6.283, e = Math.cos(a), f = Math.sin(a); gas(x + e * S * 0.3, y + S * 0.05, z + f * S * 0.3, S * rnd(0.26, 0.4), rnd(1.5, 2.2), st, { cold: true, asp: rnd(1.3, 1.7), c0: sc3(c[1], 0.95), c1: snow ? slush(c, 0.6) : sc3(c[1], 1.5), vx: e * S * 1.5, vz: f * S * 1.3, vy: 2, drag: 2.2, delay: 0.03 + rnd(0, 0.06), a: 0.6, room: r, under: 0.35, pull: 0.1, crew }); }
        // (what is left of the dust: a few long, low, brown banks along the ground)
        for (let i = 0; i < low; i++) { const a = i / low * 6.283 + rnd(-0.4, 0.4), sp = S * rnd(1.2, 2.2); puff(x + Math.cos(a) * 3 * q, y + 0.8 * q, z + Math.sin(a) * 3 * q, Math.cos(a) * sp, rnd(0.5, 1.5), Math.sin(a) * sp, rnd(0.9, 1.6), 2.4 * q, rnd(4, 7) * q, 0.34, c0, c1, { drag: 2.8, shade: 0.4, hold: 0.05, fade: 0.8, asp: rnd(2.4, 3.6) * (Math.random() < 0.5 ? -1 : 1), rot: rnd(-0.08, 0.08), of: [Math.cos(a) * 0.5, -0.2, Math.sin(a) * 0.5] }); }
      }
      // sparks and glowing bits
      for (let i = 0, n = 8 * q * K * (0.35 + 0.65 * w), c = col(st.spark || '#ffd27a'), gy = gyAt(x, z); i < n; i++) { const a = Math.random() * 6.283, e = rnd(0.1, 1.25), u = Math.cos(a) * Math.cos(e), v = Math.sin(e), w = Math.sin(a) * Math.cos(e), d = S * 0.3, sp = S * rnd(1.8, 4.2); glow.add(x + u * d, y + S * 0.15 + v * d, z + w * d, u * sp, v * sp, w * sp, rnd(0.35, 1), (0.5 + 0.2 * q) * rnd(0.6, 1.4), 0.25, 1, 0.1, c, plasma ? [0.2, 0.5, 1] : FIRE[1], { grav: 60, drag: 1.6, str: rnd(6, 9), gy }); } // (from the fire's edge on, fast enough to leave it behind)
      if (o.burn || o.style === 'fuel') fx.embers(x, y + 3 * q, z, 8 * q * (0.3 + 0.7 * w), S * 1.5, '#ffcf6a', 1.7);
      if (o.cloud === 'mushroom' || o.cloud === 'bank' && (first || r > 0.7)) fx.cloud(o.cloud, x, y, z, S, st, o.wet, first ? r : r * 0.6); else if (o.cloud && film) { if (first) tower(x, y, z, S, S * 2.1, 4, o.wet ? { ...st, smoke: FOAM } : st, { crew, keep: 0.8 }); else gas(x, y + S * 0.5, z, S * 0.6, 2.2 * (0.5 + 0.5 * r), o.wet ? { ...st, smoke: FOAM } : st, { cold: true, frame: 8, vy: 7, delay: 0.16, a: 0.4 + 0.4 * r, room: r, crew }); }
      if (sour) for (let i = 0, n = cnt(2); i < n; i++) puff(x + rnd(-0.2, 0.2) * S, y + S * 0.2, z + rnd(-0.2, 0.2) * S, rnd(-3, 3), rnd(9, 15), rnd(-3, 3), rnd(1.6, 2.6), S * 0.2, S * rnd(0.6, 0.85), 0.2, [0.2, 0.26, 0.09], [0.36, 0.42, 0.22], { drag: 0.5, grav: -4, wind: 1.4, delay: 0.35 + i * 0.2, hold: 0.05, fade: 0.8, shade: 0.7 }); // (thin sour vapour off burning serum)
      if (o.coals && !air && first) fx.coals(x, y, z, S, crew); if (!air && !o.wet && k >= 0.8 && !plasma && !sour) fx.crumbs(x, y, z, S, q, w, crew, o.style === 'fuel' ? null : soilAt(x, z));
      if (o.chunks !== false && film && first && k >= 0.9) fx.chunks(x, y + 3, z, 3, Math.max(30 * q, S * 1.15), sort === 'fuel' ? ['#2a2927', '#3c3a35'] : o.cols || ['#372c22', '#2c241d'], { size: 0.85 * Math.max(1, 0.45 * q), smoke: true, life: 1.7 }); // (a few dark pieces on a thread of smoke, that land and stay)
      if (o.chunks !== false) fx.chunks(x, y + 2, z, Math.round(2.5 * q), Math.max(24 * q, S * 1.05), o.cols || ['#4a3a26', '#57462f', '#372c22'], { size: 0.62 * Math.max(1, 0.5 * q) });
      if (k >= 2) fx.addShake(0.25 * (kl - 1), x, y, z);
    },
    // The great strike (an ICBM), r the radius it levels: the biggest thing in the game is the biggest picture in it (it was "a mushroom of amber popcorn no higher than a house"). A dome of fire over the spot;
    // a wall of dust that runs out over the land, half as wide again as what it hit; out of the dome a ball climbs on a stem of burning smoke, rolls over at the top and closes into a cap, black above, glowing
    // below; and then the cloud stands over the battle for seconds, one side of it in the sun, and leans with the wind
    nuke(x, y, z, r, wet = false) {
      if (!T.films) return false; const st = STY.he, me = enter(x, y, z, r * 3, 6.5), crew = me.i, c = soilAt(x, z), dust = wet ? FOAM : c[2] ? [slush(c, 0.4), slush(c, 0.75)] : [sc3(c[1], 0.8), sc3(c[1], 1.3)], on = { crew, keep: 0.97, wind: 1.5 }, H = r * 2.4; fx.leads = 1; room(x, z, r); if (fx.onBlast) fx.onBlast(x, z, r * 2);
      for (const [s0, s1, a, l] of [[1.2, 2.4, 0.42, 0.13], [3, 4, 0.16, 0.9]]) glow.add(x, y + r * 0.35, z, 0, 0, 0, l, r * s0, r * s1, a, 0, [1, 0.62, 0.3], [1, 0.36, 0.1], { spin: 0 });
      gas(x, y + r * 0.46, z, r * 1.75, 3.1, st, { ...on, vy: r * 0.12, pull: 0.2 }); gas(x + r * 0.5, y + r * 0.3, z + r * 0.1, r * 0.95, 2.5, st, { ...on, vx: r * 0.2, delay: 0.1 }); gas(x - r * 0.56, y + r * 0.26, z + r * 0.05, r * 0.8, 2.3, st, { ...on, vx: -r * 0.2, delay: 0.16 });
      for (let i = 0, n = Math.round(16 * Math.max(0.5, K)); i < n; i++) { const a = (i + rnd(-0.3, 0.3)) / n * 6.283, e = Math.cos(a), f = Math.sin(a), v = rnd(0.85, 1.1); gas(x + e * r * 0.55, y + r * 0.12, z + f * r * 0.5, r * rnd(0.62, 0.95), rnd(4.4, 5.6), st, { ...on, cold: true, asp: rnd(1.3, 1.7), c0: dust[0], c1: dust[1], vx: e * r * 2.5 * v, vz: f * r * 2.1 * v, vy: 4, drag: 1.7, delay: 0.05 + rnd(0, 0.08), a: 0.8, under: 0.55, pull: 0.12, keep: 0.6, hold: 0.3 }); } // (the wall of dust)
      for (let i = 0; i < 5; i++) { const u = i / 4; gas(x + rnd(-0.05, 0.05) * r, y + r * 0.2 + H * 0.17 * i, z - r * 0.05, r * [1.05, 0.8, 0.64, 0.62, 0.72][i], 6.6 + u, i ? st : { ...st, smoke: dust }, { ...on, keep: 3, vy: r * (0.1 + 0.16 * u), drag: 0.8, delay: 0.22 + 0.13 * i, under: 0.7, pull: 0.1, rot: rnd(-0.3, 0.3) }); } // (the stem: its foot is dust)
      // the cap: one great roll that burns in its folds for seconds, round its foot the rim that rolls over, and the crown that swells out of it
      gas(x, y + r * 0.95, z, r * 1.95, 8.8, st, { ...on, keep: 3, asp: 1.2, vy: r * 1.62, drag: 1, delay: 0.24, pull: 0.24, rot: 0 }); gas(x + r * 0.1, y + r * 1.3, z - r * 0.2, r * 1.3, 8.4, st, { ...on, keep: 3, vy: r * 1.78, drag: 1, delay: 0.38, pull: 0.1, rot: 0 });
      for (let i = 0; i < 6; i++) { const a = (i + 0.25) / 6 * 6.283, e = Math.cos(a), f = Math.sin(a); gas(x + e * r * 0.42, y + r * 0.72, z + f * r * 0.34, r * rnd(0.98, 1.16), rnd(7.8, 8.6), st, { ...on, keep: 3, vx: e * r * 0.72, vz: f * r * 0.52, vy: r * 1.46, drag: 1, delay: 0.3, pull: f > 0 ? 0.3 : 0.05, under: 0.9, rot: -0.35 * e }); }
      up.add({ sheet: 'hit', x, y: y + r * 0.4, z, life: 0.22, s0: r * 1.6, s1: r * 3.4, rot: rnd(0, 6.28), a: 0.7, cut: [0.4, 0.8], heat: [0, -0.2], ramp: st.ramp, pull: 0.5 });
      sheen.add(x, y + 2.4, z, 0, 0, 0, 0.7, r * 1.2, r * 5.4, 0.16, 0, [0.95, 0.66, 0.38], [0.5, 0.42, 0.32], { ring: 3, spin: 0, drag: 0 }); const l = fx.light(x, y + r * 0.9, z, st.glow, 74, r * 4.2, 3.4); if (l && opt.lamps) { l.hard = st.core; l.white = 1.2; }
      for (let i = 0; i < 2; i++) fx.embers(x, y + r * 0.4, z, 20, r * 1.7, '#ffcf6a', 2.2); fx.chunks(x, y + 6, z, 12, r * 0.95, ['#372c22', '#2c241d', '#3c3a35'], { size: 1.9, smoke: true, life: 2 });
      if (!wet) fx.coals(x, y, z, r * 1.1, crew); return true;
    },
    // the cloud over a blast (CLOUD) whose fire is S wide: billows shoot out of it to their places, swelling at once, slow down there
    // and hang, rising a little, rolling over and leaning with the wind, until they are eaten away
    cloud(kind, x, y, z, S, st, wet = false, r = room(x, z, S)) {
      if (BANKS[kind]) { if (!T.films) return; // (a few rolls of smoke, each a film that has burnt out: they shoot to their places, swelling at once)
        const pale = kind === 'bank', c = pale ? CREAM : wet ? FOAM : st.smoke, last = (0.45 + 0.55 * r * thin()) * (0.8 + 0.2 * Math.min(1, S / 60)), tall = rnd(0.88, 1.14);
        BANKS[kind].forEach(([n, d, h, w], row) => { for (let i = 0, m = Math.max(1, Math.round(n * (0.4 + 0.6 * r))), a0 = rnd(0, 6.283); i < m; i++) { const a = a0 + (i + rnd(-0.2, 0.2)) / m * 6.283, e = S * d * rnd(0.85, 1.15), k = pale ? 0.8 + 0.12 * row : 1, v = pale ? 0.85 : 1; gas(x + Math.cos(a) * e * 0.55, y + S * h * tall, z + Math.sin(a) * e * 0.45, S * w * rnd(0.86, 1.14), (pale ? 3.1 : 3.9) * last, st, { cold: true, frame: pale ? 6 : 8, c0: sc3(c[0], k * v), c1: sc3(c[1], k * v), vx: Math.cos(a) * e * 0.55, vz: Math.sin(a) * e * 0.4, vy: 3 + 5 * h, delay: 0.09 + 0.05 * row + rnd(0, 0.06), a: 0.46 + 0.5 * r, room: r, rot: rnd(-0.5, 0.5), pull: 0.2 + 0.1 * row }); } });
        return;
      }
      const few = Math.min(1, 0.45 + S / 120) * thin(), last = (kind === 'mushroom' ? 1 : 0.84) * (0.4 + 0.6 * r * thin()) * (0.7 + 0.3 * Math.min(1, S / 60)), tall = rnd(0.88, 1.14), fat = Math.pow(few, -0.3); // (few billows are bigger ones: the shape stays; not so among other clouds)
      CLOUD[kind].forEach((w, row) => {
        const n = Math.max(1, Math.round(w.n * r * few)), c = wet && (w.c === DUST || w.c === DIRT || w.c === THROWN) ? FOAM : w.c || st.smoke, drag = w.drag || 2.8, v = w.vary || 0.13, a0 = 1.57 + (row % 2 && n > 1 ? 3.1416 / n : 0) + rnd(-0.2, 0.2); // (one stands in front, those of the next row in the gaps)
        for (let i = 0; i < n; i++) {
          const a = a0 + (i + rnd(-0.15, 0.15)) / n * 6.283, d = S * w.d * rnd(0.88, 1.12) * drag, k = w.k * rnd(0.94, 1.06), s = S * w.s * fat * rnd(1 - v * 1.6, 1 + v * 2), side = Math.cos(a), life = w.life * last * rnd(0.86, 1.14), hot = rnd(0.7, 1.7); // (hot: one billow still burns while the next is soot already)
          up.add({ sheet: 'puff', fps: 0, x, y: y + S * 0.14, z, vx: side * d, vy: S * (w.h * tall - 0.14) * rnd(0.9, 1.1) * drag, vz: Math.sin(a) * d * 0.8, drag, grav: -2.2 * drag, wind: 0.8, life, s0: s * 0.35, s1: s, ease: 5, hold: 0.24, fade: 0.2, of: [side * 0.62, Math.max(-0.5, Math.min(0.72, w.h * 1.15 - 0.35)), Math.sin(a) * 0.5], c0: sc3(c[0], 0.6 * k + 0.4), c1: sc3(c[1], 0.6 * k + 0.4), shade: 0.4, ramp: st.ramp, heat: [w.hot * hot, w.hot * hot - (w.cool || 0.75) * 1.25 * life], rot: rnd(-0.5, 0.5), spin: -0.25 * side, asp: (w.wide || 1) * (Math.random() < 0.5 ? -1 : 1), pull: 0.32, keep: 0.95, delay: w.at + (w.hot ? 0.07 : 0) + rnd(0, 0.08) }); // (keep: the one cloud that may fill the picture; pull: a billow is a ball, its front stands before what lies in it)
        }
      });
    },
    // the first instant of a fire that is drawn, not only bright (STY star): a pale heart, a ring of colour, a dark rim, spikes
    star(x, y, z, S, st, air, crew = 0) {
      const plasma = st.ramp === RAMP.plasma, card = (k, frame, heat, pull) => up.add({ sheet: st.star, fps: 0, frame, x, y, z, life: 0.16, s0: S * 0.8 * k, s1: S * 1.6 * k, ease: 3, rot: rnd(0, 6.28), cut: [0.3, 0.9], hold: 0.45, ramp: st.ramp, heat: [heat, heat - 0.1], c0: st.rim, pull });
      if (plasma) { // (lightning leaping from it to the ground all round; before the films are in, a blue star with a pale one in its heart)
        if (!T.films) { card(1, 3, 0.06, 0.6); card(0.5, 1, 0.32, 0.8); }
        for (let i = 0, n = S > 62 ? 5 : S > 40 ? 3 : 0, a0 = rnd(0, 6.283); i < n; i++) { const a = a0 + i / n * 6.283 + rnd(-0.3, 0.3), q = S * rnd(0.62, 0.88), b = [x + Math.cos(a) * q, y - (air ? 0 : S * 0.18), z + Math.sin(a) * q * 0.9]; fx.bolt([x, y, z], b, S * 0.17); fx.crackle(b[0], b[1] + 3, b[2], S * 0.13, 2, RAMP.plasma, 0.03); }
        return;
      }
      if (!T.films) card(1, 1, 0.26, 0.7);
      // fuel under pressure: jets of flame out of the hull, one up and one to either side (before the films are in; with them the ball has lobes of its own, and three loose tongues round it were a flower of orange paper)
      if (!T.films) for (const [dx, dy] of [[rnd(-0.3, 0.3), 1], [1, rnd(0, 0.4)], [-1, rnd(0, 0.4)]]) up.add({ sheet: 'burstB', frame: 2, x, y, z, dir: [dx, dy, rnd(-0.2, 0.2)], life: rnd(0.26, 0.4), s0: S * 0.26, s1: S * 0.46, ax: 0.26, asp: rnd(1.7, 2.3), cut: [0.3, 0.95], hold: 0.3, heat: [0.3, -0.55], c0: st.smoke[0], c1: st.smoke[1], ramp: st.ramp, fade: 0.4, pull: 0.5 });
    },
    // a Vesper bolt striking (view.js vesperBurst), r the radius it hits: a pillar of light standing up out of the burst, narrowing
    // to nothing, and a ring of light racing out
    nova(x, y, z, r) {
      up.add({ sheet: 'trace', fps: 0, frame: 0, x, y: y + r * 0.1, z, dir: [0, -1, 0], life: 0.6, s0: r * 1.5, asp: 1.35, ax: -0.4, cut: [0.25, 1.02], hold: 0.12, heat: [-0.08, -0.25], c0: STY.plasma.rim, ramp: RAMP.plasma, pull: 0.05 });
      glow.add(x, y + 130, z, 0, 1e-3, 0, 0.5, r * 0.9, r * 0.5, 0.35, 0, [0.12, 0.4, 1], [0.2, 0.2, 1], { spin: 0, drag: 0, str: 1.01 + 300 / r });
      const c = col('#4aa8ff'); sheen.add(x, y + 2.8, z, 0, 0, 0, 0.55, r * 1.2, r * 5.4, 0.8, 0, c, sc3(c, 0.6), { ring: true, spin: 0, drag: 0 });
    },
    // what any blast leaves for some seconds: glowing crumbs that lie about its crater, smoke that crawls out of the torn earth, small flames that creep outward through the grass
    // and go out one by one, a front of glowing blades before them, embers and ash that drift off with the wind
    // (w: how much this fire leads. Every blast used to leave a ring of a dozen candles; now the burnt ground glows in its cracks, a bed or two of fire lie at its edge, and only behind the lead does smoke stand)
    crumbs(x, y, z, S, q = 1, w = 1, crew = 0, soil = null) {
      const gy = gyAt(x, z), snow = fx.landAt && fx.landAt(x, z) === 'dwarf', many = n => Math.round(n * K * Math.min(1.5, 0.45 + S / 60) * (0.35 + 0.65 * w)); let hang = 0; for (const c of clouds) if (Math.abs(c.x - x) < 120 && Math.abs(c.z - z) < 90) hang++;
      const lots = hang > 5 ? 0.25 : hang > 3 ? 0.45 : hang > 1 ? 0.7 : 1; // (where blast upon blast falls, the place of each burns less)
      for (let i = 0, n = 3 * q * K * (0.15 + 0.85 * w); i < n; i++) { const a = Math.random() * 6.283, sp = S * rnd(0.25, 0.95); glow.add(x, y + 2, z, Math.cos(a) * sp, rnd(14, 34) * q, Math.sin(a) * sp, rnd(1.4, 3.4), rnd(0.6, 1) * Math.sqrt(q), 0.35, 1, 0.15, [1, 0.5, 0.12], [0.8, 0.1, 0.01], { grav: 70, drag: 1.1, gy, spin: 0 }); }
      if (!T.films) return;
      const w0 = rnd(0, 6.283), first = w > 0.7, last = first ? 4.6 : 2.8;
      flat.add({ sheet: 'boomC', fps: 0, frame: 7, x, y: y + 2.2, z, life: 6.5, s0: S * (soil ? 0.9 : 0.7), s1: S * (soil ? 1.7 : 1.15), ease: 14, rot: rnd(0, 6.28), a: soil ? 0.95 : 0.8, c0: soil ? sc3(soil[1], 0.62) : [0.024, 0.022, 0.02], c1: soil ? sc3(soil[1], 0.8) : [0.04, 0.037, 0.034], shade: 0.7, heat: [first ? -0.1 : -0.3, -0.95], cut: [0.4, 1], hold: 0.5, delay: soil ? 0.06 : 0.2 }); // (soil: the earth it threw out; none: the soot of a hull)
      sheen.add(x, y + 3, z, 0, 0, 0, last * 0.5, S * 1.1, S * 1.6, (snow ? 0.03 : 0.08) * (0.35 + 0.65 * w), 0, [1, 0.5, 0.17], [0.7, 0.26, 0.07], { spin: 0, drag: 0, delay: 0.1 });
      for (let i = 0, n = first && lots > 0.4 ? 1 : 0; i < n; i++) { const a = w0 + (i + rnd(-0.3, 0.3)) / n * 6.283, d = S * rnd(0.06, 0.2), c = Math.cos(a), e = Math.sin(a), X = x + c * d, Z = z + e * d * 0.92, h = rnd(6, 8) * Math.sqrt(q); flame(X, gyAt(X, Z) - 0.8, Z, h, rnd(2.2, 3.6) * (first ? 1.2 : 0.7), { delay: 0.35 + rnd(0, 0.4), vx: c * S * 0.02, vy: 0, vz: e * S * 0.02, asp: rnd(2.2, 3) * (Math.random() < 0.5 ? -1 : 1), hold: 0.4, heat: [0, -0.26], crew }); }
      for (let i = 0, n = Math.round(many(snow ? 2 : 4) * lots); i < n; i++) { const a = rnd(0, 6.283), d = S * (0.4 + 0.1 * Math.sin(a * 3 + w0) + rnd(-0.02, 0.05)), c = Math.cos(a), e = Math.sin(a), v = S * rnd(0.03, 0.06), X = x + c * d, Z = z + e * d * 0.92; glow.add(X, gyAt(X, Z) + 0.5, Z, c * v, 0, e * v, rnd(1.4, 3.6), rnd(0.7, 1.35), 0.4, 0.95, 0, [1, 0.42, 0.08], [0.75, 0.07, 0.01], { spin: 0, drag: 0.2, delay: 0.3 + rnd(0, 0.9) }); }
      for (let i = 0, n = Math.round(many(first ? 5 : 1.5) * lots); i < n; i++) glow.add(x + rnd(-0.4, 0.4) * S, y + rnd(0.05, 0.4) * S, z + rnd(-0.3, 0.3) * S, rnd(-5, 5), rnd(5, 15), rnd(-5, 5), rnd(2, 4.2), rnd(0.45, 0.8), 0.25, 0.95, 0.1, [1, 0.45, 0.1], [0.8, 0.09, 0.01], { grav: -1.5, drag: 0.5, wind: rnd(1.2, 2.4), delay: rnd(0.4, 2) });
      if (first || w > 0.3 && lots > 0.6) column(x + rnd(-0.1, 0.1) * S, y, z, S * (first ? rnd(1, 1.25) : rnd(0.5, 0.65)), first ? rnd(4, 5) : 2.4, { delay: 0.9, a: first ? 0.7 : 0.4, c0: [0.05, 0.044, 0.039], c1: [0.09, 0.083, 0.076], crew });
    },
    // what a shell leaves in its crater, S the width of its fire: a crust that glows in its cracks and cools, small flames, a thin
    // dark smoke climbing off it; the low fog keeps clear of it as long as it burns (heats)
    coals(x, y, z, S, crew = 0) {
      const r = room(x, z, S * 0.5) * thin(), T1 = 6.5 * (0.4 + 0.6 * r), many = n => Math.max(1, Math.round(n * r));
      heats.push({ x, z, s: S * 0.75, t: 0, end: T1, next: 1.2 });
      flat.add({ sheet: 'boomC', fps: 0, frame: 7, x, y: y + 2.5, z, life: T1 * 1.1, s0: S * 0.8, s1: S * 0.84, rot: rnd(0, 6.28), a: 0.85, c0: [0.03, 0.025, 0.021], c1: [0.07, 0.063, 0.056], shade: 0.7, heat: [-0.12, -0.9], cut: [0.42, 1], hold: 0.6, delay: 0.3 });
      sheen.add(x, y + 3, z, 0, 0, 0, T1 * 0.9, S * 1.25, S * 1, 0.12, 0, [1, 0.38, 0.09], [0.8, 0.2, 0.04], { spin: 0, drag: 0, delay: 0.3 });
      for (let i = 0, n = many(6); i < n; i++) { const a = rnd(0, 6.283), q = S * 0.14 * Math.sqrt(Math.random()), u = i / n; flame(x + Math.cos(a) * q, y + 1, z + Math.sin(a) * q * 0.8, S * rnd(0.24, 0.34) * (1 - 0.45 * u), rnd(1.2, 1.7), { delay: 0.4 + u * T1 * 0.72 + rnd(0, 0.3), asp: rnd(1.4, 2.4) * (Math.random() < 0.5 ? -1 : 1), crew }); } // (one bed of fire that goes on, not a dozen licks)
      if (T.films) for (let i = 0; i < 3; i++) column(x + rnd(-0.08, 0.08) * S, y + 1, z + rnd(-0.05, 0.05) * S, S * rnd(0.85, 1.1) * (1 - 0.14 * i), T1 * 0.5, { delay: 0.5 + i * T1 * 0.26, a: 0.85 - 0.14 * i });
      else for (let i = 0, n = many(18); i < n; i++) { const u = i / n, v = rnd(0.85, 1.2); up.add({ sheet: 'puff', fps: 0, x: x + rnd(-0.05, 0.05) * S, y: y + S * 0.12, z: z + rnd(-0.05, 0.05) * S, vx: rnd(-1.5, 1.5), vy: rnd(15, 20), vz: rnd(-1.5, 1.5), life: rnd(2.8, 3.8), s0: S * 0.1, s1: S * (0.4 - 0.12 * u), a: 0.8, c0: sc3(SOOT[0], 1.5 * v), c1: sc3(SOOT[1], 1.3 * v), rot: rnd(-0.6, 0.6), spin: rnd(-0.25, 0.25), drag: 0.25, grav: -1.5, wind: 1.3, hold: 0.1, of: [0, 0.3, 0.2], delay: 0.6 + u * T1 * 0.85 }); }
    },
    // a short burst of light that lights the models round it (a blast's fireball); only on the levels that have lights
    light(x, y, z, c, power = 2, range = 80, life = 0.3) {
      if (!nLights || !(Math.abs(x + y + z) + power < 1e6) || opt.lamps && !inPicture(x, y, z, range * 1.5)) return null; // (a light that is no number would black out all it falls on)
      let i = lit.findIndex(l => !l); if (i < 0 || i >= nLights) { let lo = 1e9; for (let j = 0; j < nLights; j++) { const l = lit[j]; const v = l ? l.p * (1 - l.t / l.life) : 0; if (v < lo) { lo = v; i = j; } } }
      if (i < 0 || i >= nLights) return null;
      if (!opt.lamps) { const L = lights[i]; L.position.set(x, y, z); L.color.set(c); L.distance = range; }
      return (lit[i] = { t: 0, life, p: power * 70, x, y, z, range, c: warm(col(c)) });
    },
    // a light that goes with something and burns on (an engine's): l is what this gave back in the last frame, or null. It goes out by
    // itself a moment after it was last asked for
    lamp(l, x, y, z, c, power, range) {
      const i = l ? lit.indexOf(l) : -1; if (i < 0) { let n = 0; for (let j = 0; j < nLights; j++) if (lit[j]) n++; return n >= nLights && nLights && power < 6 ? null : fx.light(x, y, z, c, power, range, 0.22); } // (all in use: a small one waits)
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
    // a big gun goes off, along (dx, dy, dz); k ~ 1 a tank's gun, 2 a siege gun; ground: how high the ground under it is. On top of the hard white flash (shots.js gunfire): real fire that
    // bursts out of the barrel in a tongue, a short one out of either side of its brake, smoke that rolls forward and stops in the air, dust pressed out in a ring under it
    report(x, y, z, dx, dy, dz, k = 1, ground = null, ramp = RAMP.blast) {
      if (!T.films || !inPicture(x, y, z, 30)) return; const L = Math.hypot(dx, dy, dz) || 1, a = dx / L, b = dy / L, c = dz / L, q = Math.sqrt(k), s = 9.5 * Math.pow(k, 0.7) * (1 + 0.35 * large(0) - 0.35);
      const tongue = (u, v, w, s, life) => up.add({ sheet: 'filmC', frame: 0, x: x + u * s * 0.1, y: y + v * s * 0.1, z: z + w * s * 0.1, dir: [u, v, w], life, s0: s * 0.66, s1: s * 1.12, ease: 3, ax: 0.3, asp: rnd(2.6, 3.4) * (Math.random() < 0.5 ? -1 : 1), cut: [0, 0.9], hold: 0.1, heat: [0.4, -0.5], c0: [0.2, 0.185, 0.17], c1: [0.32, 0.31, 0.29], ramp, fade: 0.6, shade: 0.3, pull: 0.8 });
      tongue(a, b, c, s, rnd(0.2, 0.27)); for (const d of [-1, 1]) tongue(-c * d * 0.9 + a * 0.35, 0.12, a * d * 0.9 + c * 0.35, s * 0.42, rnd(0.11, 0.16)); // (a flash and gone: hot at the muzzle, a tongue that hangs there is a paper leaf)
      glow.add(x + a * s * 0.3, y + b * s * 0.3, z + c * s * 0.3, 0, 0, 0, 0.07, s * 0.55, s * 0.85, 0.9, 0, [1, 0.86, 0.62], [1, 0.4, 0.1], { spin: 0 });
      for (let i = 0, n = K > 0.6 ? 3 : 1; i < n; i++) { const u = (i + 0.6) / n, v = 58 * q * (1 - 0.5 * u); gas(x + a * s * 0.4 * u, y + b * s * 0.4 * u, z + c * s * 0.4 * u, s * rnd(0.62, 0.9), rnd(0.9, 1.5), STY.he, { cold: true, frame: 7, c0: [0.27, 0.255, 0.235], c1: [0.4, 0.385, 0.365], vx: a * v, vy: b * v + 2, vz: c * v, wind: 1.3, a: 0.55, delay: 0.03 + 0.03 * i, rot: rnd(-0.6, 0.6) }); }
      if (ground == null || y - ground > 24) return; const gx = x + a * 4, gz = z + c * 4, l = soilAt(x, z), c0 = l[2] ? l[2][1] : sc3(l[1], 1.2);
      fx.ring(gx, ground + 1.4, gz, s * 0.4, s * 2.6, 0.32, 0.32, l[2] ? '#d9dde2' : '#8a7656');
      for (let i = 0, n = Math.round(6 * q * K); i < n; i++) { const w = i / n * 6.283 + rnd(-0.3, 0.3), v = rnd(18, 30) * q; puff(gx + Math.cos(w) * 3, ground + 1.2, gz + Math.sin(w) * 3, Math.cos(w) * v + a * 8, rnd(1, 3), Math.sin(w) * v + c * 8, rnd(0.7, 1.2), 2.4 * q, rnd(5, 8) * q, 0.42, c0, sc3(c0, 1.3), { drag: 2.6, shade: 0.5, hold: 0.05, fade: 0.85, asp: rnd(1.4, 2) * (Math.random() < 0.5 ? -1 : 1), rot: rnd(-0.15, 0.15) }); }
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
      if (T.films) { // (one roll of it: a spark of fire that is black smoke at once, and hangs there)
        gas(x, y, z, 17 * s, 2.5, STY.fuel, { vy: 1, wind: 0.8 }); glow.add(x, y, z, 0, 0, 0, 0.09, 9 * s, 15 * s, 0.7, 0, FIRE[0], FIRE[1], { spin: 0 }); fx.spark(x, y, z, 6, 50); return;
      }
      up.add({ sheet: 'burstB', x, y, z, life: 0.55, s0: 15 * s, s1: 24 * s, rot: rnd(0, 6.28), cut: [0.3, 0.95], hold: 0.4, heat: [0.32, -0.9], c0: SOOT[0], c1: SOOT[1], fade: 0.4, pull: 0.4 });
      glow.add(x, y, z, 0, 0, 0, 0.09, 7 * s, 11 * s, 0.7, 0, FIRE[0], FIRE[1], { spin: 0 });
      for (let i = 0; i < 3; i++) puff(x + rnd(-2.5, 2.5) * s, y + rnd(-2, 2) * s, z + rnd(-2.5, 2.5) * s, rnd(-3, 3), rnd(0, 3), rnd(-3, 3), rnd(1.1, 2), 4 * s, 11 * s, 0.9, SOOT[0], SOOT[1], { drag: 1.5, delay: 0.05 + i * 0.04, heat: [0.5, -2.4], hold: 0.35 });
      fx.spark(x, y, z, 5, 46);
    },
    step(dt, cam) {
      if (!T.asked) { T.asked = true; T.reel(K < 0.5); }
      if (fx.onStep) fx.onStep(dt); // (what else lives by the effects' time: firecast.js)
      if (!up.n) { clouds.length = heats.length = stacks.length = order.length = 0; used.fill(0); lead = great = null; } // (all cleared away: a new match)
      for (let i = clouds.length - 1; i >= 0; i--) if ((clouds[i].t -= dt) <= 0) clouds.splice(i, 1);
      for (let i = heats.length - 1; i >= 0; i--) { const h = heats[i]; if ((h.t += dt) >= h.end) { heats.splice(i, 1); continue; } if (h.t >= h.next) { h.next += 0.9; if (fx.onBlast) fx.onBlast(h.x + rnd(-0.1, 0.1) * h.s, h.z + rnd(-0.1, 0.1) * h.s, h.s); } }
      for (let i = stacks.length - 1; i >= 0; i--) { stacks[i].next -= dt; if ((stacks[i].t -= dt) <= 0) stacks.splice(i, 1); }
      for (let i = shakes.length - 1; i >= 0; i--) if ((shakes[i].t += dt) >= shakes[i].life) shakes.splice(i, 1);
      if (cam) { seen.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); lens[0] = cam.projectionMatrix.elements[0]; lens[1] = cam.projectionMatrix.elements[5]; }
      rankAll(dt);
      glow.step(dt, cam, wind); pool.step(dt, cam, wind); sheen.step(dt, cam, wind); up.step(dt, cam, wind); flat.step(dt, cam, wind);
      let burning = 0;
      for (let i = 0; i < nLights; i++) {
        const l = lit[i], L = lights[i]; if (!l) continue;
        l.t += dt; const u = l.t / l.life;
        if (u >= 1) { lit[i] = null; if (L) L.intensity = 0; continue; }
        const v = l.hard ? l.p * ((1 - u * u) * (1 - u) * (1 + 0.16 * Math.sin(l.t * 29 + l.x) + 0.1 * Math.sin(l.t * 51 + l.z)) + l.white * Math.exp(-l.t / 0.1)) : l.p * (u < 0.15 ? u / 0.15 : (1 - u) * (1 - u) / 0.7225); if (L) { L.intensity = v; continue; }
        const w = l.hard ? 0.35 * Math.exp(-l.t / 0.09) : 0, hue = i => l.c[i] + ((l.hard ? l.hard[i] : 0) - l.c[i]) * w; // (a blast: pale and hard at first)
        LAMP.at[burning].set(l.x, l.y, l.z, l.range * 1.7); LAMP.hue[burning++].set(hue(0), hue(1), hue(2), 0).multiplyScalar(v * 0.0105); // (they carry: a blast lights the men and the ground round it, not only itself)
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
          if (c.smoke && Math.random() < dt * 26 * c.smoke * K) puff(c.x, c.y, c.z, 0, 1.5, 0, rnd(0.7, 1.2), 1.3 * c.s, 3 * c.s, 0.78, SOOT[0], SOOT[1], { drag: 1, heat: [c.t < 0.4 ? 0.5 : -0.2, -1.8] }); // a burning piece draws a thread of smoke, that burns at first
          else if (c.s > 1.5 && !c.wet && c.t < 0.9 && Math.random() < dt * 9 * K) puff(c.x, c.y, c.z, 0, -3, 0, rnd(0.4, 0.7), c.s, 2.6 * c.s, 0.5, DUST[0], DUST[1], { drag: 1, hold: 0.05, fade: 0.6 }); // a big clod trails dust
          if (c.y < gy) { c.y = gy; c.vy *= -0.25; c.vx *= 0.5; c.vz *= 0.5; c.sy *= 0.5; c.sr *= 0.5; if (Math.abs(c.vy) < 3) c.vy = 0; }
        }
        const fade = c.t > c.life - 0.6 ? (c.life - c.t) / 0.6 : 1;
        chunkPool.put(c.x, c.y - (1 - fade) * 1.5, c.z, c.yaw, c.s, 0, 0, 0, c.c[0], c.c[1], c.c[2], 0, 0, c.rot, 0, 1e5 * c.thin);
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
