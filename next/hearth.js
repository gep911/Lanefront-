// Lamplight. A real camp at night is not evenly blue: light falls out of windows and doors on the yard, lanterns hang at the
// corners, a burning wreck lights the ground and the smoke-filled air round it (GEP 2026-12-26: "as realistic as possible").
// None of these are lamps the way the sun is one: a hundred of them would cost a hundred times as much. They are painted into one
// coarse map of the lane (a cell every 10 px: colour, and how high up walls the light reaches), and the pass that puts the picture
// together (finish.js) reads it once for every pixel, only while it is dark. So a whole town and forty burning wrecks cost the same as
// nothing at all.
//   - house(): a building that is lit, called for each one as it is drawn; the map is painted again only when one comes or goes
//   - fire(): a flame just drawn somewhere (fx.js); its light stays for a moment, so many flames make one steady, moving glow
// The lanterns themselves are small shining cards, one draw for all of them. View only: the sim knows nothing of it.
import * as THREE from 'three/webgpu';
import { Fn, attribute, cameraProjectionMatrix, cameraViewMatrix, clamp, dot, exp, floor, fract, length, max, min, mix, mx_noise_float, normalize, positionGeometry, renderGroup, sin, smoothstep, texture, uniform, varying, varyingProperty, vec2, vec3, vec4 } from 'three/tsl';
import { V, behind } from './frame.js';
import { sightAt } from './rig.js';
import { SUN } from './sky.js';

const C = 10, M = 130, TOP = 6, EVERY = 0.1, GLOW = 0.45; // a cell (px of the lane); land past the lane's edges; the brightest the map can say; seconds between two steps; how long a flame's light stays
const all = v => uniform(v).setGroup(renderGroup), tex = new THREE.DataTexture(new Uint8Array(4 * 4), 2, 2, THREE.RGBAFormat, THREE.UnsignedByteType);
tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.needsUpdate = true;
const map = texture(tex), at = all(new THREE.Vector4());
const NOON = 0.42; // by day no lamp shows, but what burns still reddens the ground beside it: this much of its light at night ("the fires light almost nothing", every critic)
export const HEARTH = { on: all(0), t: all(0) }; // on: how strong lamplight and firelight are, NOON by day .. 1 at night
// the lamplight that falls on a white sheet at P (a number of times the light of the night itself)
export const hearthAt = P => {
  const v = map.sample(vec2(P.x.mul(at.x).add(at.y), P.z.mul(at.z).add(at.w))).level(0).toVar(), high = max(P.y, 0).div(v.a.mul(56).add(7));
  const live = sin(HEARTH.t.mul(7.3).add(P.x.mul(0.021))).mul(sin(HEARTH.t.mul(4.1).add(P.z.mul(0.027)))).mul(0.06).add(1); // (flames are never quite still)
  return v.rgb.mul(v.rgb).mul(TOP).mul(exp(high.mul(high).negate())).mul(live).mul(HEARTH.on);
};

// ---------------------------------------------------------------- what light each people keeps, by Age
// (linear, before the blue of the night is taken off it again: what it falls on is lit by the moon as far as the picture knows)
const lin = s => { const c = new THREE.Color(s), l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; return [c.r / l, c.g / l, c.b / l]; };
const FIRE = '#ff9a45', TALLOW = '#ffb56a', BULB = '#ffc27a', WHITE = '#ffe2b8';
const LIGHTS = {
  hum: [TALLOW, TALLOW, BULB, WHITE, '#ffb765'], elf: ['#d8ff9a', '#b8ffb0', '#8dfbd0', '#7df0ea', '#86e6ff'],
  dwf: [FIRE, '#ff8f3a', '#ff9a45', '#ffae5c', '#ffa24a'], orc: ['#ff8436', '#ff7a30', '#ff8a3c', '#c8ff5e', '#ff6a36']
};
const KNOWN = new Map(), hue = (race, age) => { const k = (LIGHTS[race] || LIGHTS.hum)[Math.max(0, Math.min(4, age - 1))]; let c = KNOWN.get(k); if (!c) { c = lin(k); KNOWN.set(k, c = [c[0] / 0.86, c[1], c[2] / 1.2]); } return c; };
const BURN = (() => { const c = lin('#ffb869'); /* (the light of a fire is yellower than its flames: any redder and the soil round a wreck was raw meat) */ return [c[0] / 0.86, c[1], c[2] / 1.2]; })();
const clampTo = v => v < 0 ? 0 : v > 1 ? 1 : v, hash = (n, k) => { const v = Math.sin(n * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };

export function createHearth(scene, S) {
  let w = 2, h = 2, base = null, back = null, heat = null, bytes = null, wait = 0, key = 0, was = -1, count = false, dirty = false, warmth = 0, lamps = 0, part = 0; // (lamps: how brightly the houses are lit, 0 by day; part: that beside HEARTH.on, as the map was last painted)
  const list = [], job = []; let at0 = 0;
  // ---- the lanterns
  const CAP = 600, quad = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', quad.attributes.position); g.setIndex(quad.index);
  const cards = new THREE.InstancedInterleavedBuffer(new Float32Array(CAP * 8), 8); cards.setUsage(THREE.StreamDrawUsage);
  g.setAttribute('lA', new THREE.InterleavedBufferAttribute(cards, 4, 0)); g.setAttribute('lB', new THREE.InterleavedBufferAttribute(cards, 4, 4)); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }); m.name = 'Lanterns'; m.fog = false;
  const A = attribute('lA', 'vec4'), B = attribute('lB', 'vec4'), deep = varyingProperty('float', 'vLnZ'), sight = varyingProperty('float', 'vLnS');
  m.vertexNode = Fn(() => { const q = cameraViewMatrix.mul(vec4(A.xyz, 1)), z = q.z.add(4); deep.assign(z.negate()); sight.assign(sightAt(A.xyz)); const P = cameraProjectionMatrix.mul(vec4(q.xy.add(positionGeometry.xy.mul(A.w)), q.z, 1)), Q = cameraProjectionMatrix.mul(vec4(q.xy, z, 1)); return vec4(P.xy, Q.z.div(Q.w).mul(P.w), P.w); })();
  m.colorNode = Fn(() => {
    const d = length(varying(positionGeometry.xy, 'vLnP')).mul(2), halo = max(d.oneMinus(), 0), core = smoothstep(0.24, 0.1, d), own = fract(B.w), live = sin(HEARTH.t.mul(own.mul(3).add(8)).add(own.mul(40))).mul(0.1).add(1);
    return vec4(B.rgb.mul(halo.mul(halo).mul(halo).mul(SUN.rain.mul(0.45).add(0.4)).add(core.mul(2.4))).mul(live), clamp(HEARTH.on, 0, 1).mul(sight).mul(clamp(behind().sub(deep).mul(0.4).add(1), 0, 1)));
  })();
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 6; mesh.visible = false; scene.add(mesh);
  // ---- their likeness in wet ground: a lantern seen in it hangs as far under the ground as over it, drawn out toward the eye and broken
  // up by the ground's roughness. (Each corner of its card lies where the look at it meets the ground, so what stands there hides it)
  const wm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }); wm.name = 'LanternsWet'; wm.fog = false; wm.forceSinglePass = true;
  const mk = varyingProperty('float', 'vLmK'), mp = varyingProperty('vec2', 'vLmP');
  wm.vertexNode = Fn(() => {
    const high = floor(B.w), y = A.y.sub(high).add(0.25).toVar(), R = normalize(V.right), U = normalize(V.up), q = vec3(A.x, y.sub(high), A.z).add(R.mul(positionGeometry.x.mul(A.w).mul(0.85))).add(U.mul(positionGeometry.y.mul(A.w).mul(2.4))).toVar();
    q.y.assign(min(q.y, y.sub(0.5))); const P = mix(V.eye, q, V.eye.y.sub(y).div(V.eye.y.sub(q.y))).toVar(); mk.assign(sightAt(A.xyz).mul(clamp(HEARTH.on, 0, 1)).mul(SUN.wet)); mp.assign(P.xz); return cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(P, 1));
  })();
  wm.colorNode = Fn(() => {
    const d = varying(positionGeometry.xy, 'vLmQ').mul(2).toVar(), long = max(d.y.mul(d.y).oneMinus(), 0), across = max(d.x.mul(d.x).oneMinus(), 0), u = dot(mp, normalize(V.right.xz)), v = dot(mp, normalize(V.fwd.xz));
    const torn = smoothstep(-0.32, 0.5, mx_noise_float(vec3(u.mul(0.34), v.mul(1.15), HEARTH.t.mul(SUN.rain.mul(1.6))))); // (glints lie across the look; rain keeps them moving)
    return vec4(B.rgb.mul(long.mul(long).mul(across.mul(across).mul(across)).mul(torn).mul(0.62)), mk);
  })();
  const wet = new THREE.Mesh(g, wm); wet.frustumCulled = false; wet.renderOrder = 5; wet.visible = false; scene.add(wet);

  // light falling out of a house at (x, z), r px round: brightest at its walls, further where a door or a window is
  function pool(q, base) {
    const { x, z, r, c, k, id, up } = q, far = r + 62 + r * 0.5, i0 = Math.max(0, Math.floor((x - far + S.W / 2) / C)), i1 = Math.min(w - 1, Math.ceil((x + far + S.W / 2) / C)), j0 = Math.max(0, Math.floor((z - far + S.MID + M) / C)), j1 = Math.min(h - 1, Math.ceil((z + far + S.MID + M) / C));
    const doors = [0, 1, 2].map(n => (n + hash(id, n) * 0.8) * 2.0944 + 0.6), ox = doors.map(Math.cos), oz = doors.map(Math.sin);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = i * C - S.W / 2 - x, dz = j * C - S.MID - M - z, d = Math.sqrt(dx * dx + dz * dz); if (d > far) continue;
      const e = Math.max(0, d - r * 0.85), t = 1 - e / (far - r * 0.85); let a = 0; if (d > 1) for (let o = 0; o < 3; o++) { const n = (dx * ox[o] + dz * oz[o]) / d; if (n > a) a = n; } a = a * a * a * a * a;
      const v = k * t * t * (0.5 + 0.75 * a) / (1 + (e / 13) ** 2), n = (j * w + i) * 4;
      base[n] += c[0] * v; base[n + 1] += c[1] * v; base[n + 2] += c[2] * v; base[n + 3] = Math.max(base[n + 3], up * Math.min(1, t * 1.6));
    }
  }
  // the town is painted again when a house comes or goes, a few houses a picture (all at once took 4 ms), on a sheet of its own
  function paint() {
    for (let n = 0; n < 8 && at0 < job.length; n++) pool(job[at0++], back);
    if (at0 < job.length) return; [base, back] = [back, base]; dirty = true; hang(); job.length = at0 = 0;
    for (let n = 0; n < base.length; n += 4) { const v = base[n + 1]; if (v > 0.05) { const s = 1.4 * (1 - Math.exp(-v / 1.4)) / v; base[n] *= s; base[n + 1] *= s; base[n + 2] *= s; } } // (where houses stand close their light does not simply add up: the ground would be one sheet of orange)
  }
  function hang() {
    const a = cards.array; let n = 0;
    for (const { x, z, r, y, c, k, id, lamps, at, turn } of job) {
      for (let i = 0; i < lamps && n < CAP; i++) { // (on the side the player sees them from, and round to the corners)
        const o = lamps === 1 ? 1.2 + hash(id, 9) * 0.8 : 0.35 + (i + 0.3 * hash(id, i + 11)) / (lamps - 1) * 2.4, X = x + Math.cos(o) * r * 0.95, Z = z + Math.sin(o) * r * 0.95 * turn, b = n++ * 8, s = 0.8 + 0.35 * Math.min(k, 1.6);
        a[b] = X; a[b + 1] = y + at; a[b + 2] = Z; a[b + 3] = (10 + 5 * hash(id, i + 21)) * s; a[b + 4] = c[0]; a[b + 5] = c[1]; a[b + 6] = c[2]; a[b + 7] = Math.round(at) + hash(id, i + 5) * 0.98; // (how high it hangs, and a number of its own)
      }
    }
    cards.clearUpdateRanges(); cards.addUpdateRange(0, n * 8); cards.needsUpdate = true; g.instanceCount = n;
  }
  const api = {
    build() {
      w = Math.ceil(S.W / C) + 1; h = Math.ceil((S.H + 2 * M) / C) + 1; base = new Float32Array(w * h * 4); back = new Float32Array(w * h * 4); heat = new Float32Array(w * h); bytes = new Uint8Array(w * h * 4);
      tex.dispose(); tex.image = { data: bytes, width: w, height: h }; tex.needsUpdate = true; at.value.set(1 / (C * w), (S.W / 2 + C / 2) / (C * w), 1 / (C * h), (S.MID + M + C / 2) / (C * h)); api.clear();
    },
    clear() { list.length = job.length = at0 = 0; was = -1; part = 0; key = 0; count = false; warmth = 0; if (!base) return; base.fill(0); heat.fill(0); bytes.fill(0); tex.needsUpdate = true; g.instanceCount = 0; },
    get lit() { return lamps > 0.004; },
    // o: x, z (where), r (its size), y (the ground there), race, age, k (how bright), lamps (how many lanterns), at (how high they hang), up (0 .. 1: how high its walls are lit), turn (1 / -1: which side the player looks from)
    house(id, x, z, r, y, race, age, k = 1, lampsN = 1, high = 8, up = 0.2, turn = 1) { key = (key * 31 + id * 7 + age * 3 + ((x * 2) | 0)) | 0; if (count) list.push({ id, x, z, r, y, c: hue(race, age), k, lamps: lampsN, at: high, up, turn }); },
    // a flame at (x, z), so big
    fire(x, z, big = 1) {
      if (!heat || !(HEARTH.on.value > 0.004)) return; const fx = (x + S.W / 2) / C, fz = (z + S.MID + M) / C, i = Math.round(fx), j = Math.round(fz), R = 7; warmth = 1;
      for (let b = Math.max(0, j - R); b <= Math.min(h - 1, j + R); b++) for (let a = Math.max(0, i - R); a <= Math.min(w - 1, i + R); a++) { const d2 = (a - fx) ** 2 + (b - fz) ** 2, t = 1 - d2 / (R * R); if (t > 0) heat[b * w + a] += 0.5 * big * t * t / (1 + d2 * 0.27); }
    },
    // once a picture, after the houses; dark: how dark it is (0 .. 1), clock: the battle's
    end(dt, dark, clock) {
      dark = Math.max(dark, 0.7 * clampTo((SUN.storm.value - 0.35) / 0.4)); // (under a storm's lid the lamps are lit by day too, and fires redden the wet ground)
      lamps = dark; HEARTH.on.value = Math.max(dark, NOON); HEARTH.t.value = clock % 4096; { const v = dark / HEARTH.on.value; if (Math.abs(v - part) > 0.02 || (v !== part && (v === 0 || v === 1))) { part = v; dirty = true; } } mesh.visible = dark > 0.004 && g.instanceCount > 0; wet.visible = mesh.visible && SUN.wet.value > 0.02; if (!base) { key = 0; return; }
      if (dark <= 0.004) { list.length = 0; count = false; was = -1; } // (by day: only fires)
      else if (count) { was = key; count = false; job.push(...list); list.length = 0; back.fill(0); if (!job.length) { base.fill(0); dirty = true; g.instanceCount = 0; } } // (this picture's houses were written down)
      else if (key !== was && !job.length) count = true; // one came or went: write them down in the next picture
      if (job.length) paint();
      wait += dt; if (dirty || (warmth && wait >= EVERY)) {
        const cool = Math.exp(-wait / GLOW); wait = 0; dirty = false; let top = 0;
        for (let n = 0, q = 0; n < heat.length; n++, q += 4) {
          const f = heat[n]; if (f > top) top = f; heat[n] = f < 1e-3 ? 0 : f * cool; const e = f > 0 ? 2.1 * f / (f + 3.4) : 0, near = 0.84 + 0.28 * e, r = base[q] * part + BURN[0] * e, gg = base[q + 1] * part + BURN[1] * e * near, b = base[q + 2] * part + BURN[2] * e * near, u = base[q + 3] * part; // (golden at the fire, deep red where it only just reaches; it never fills up to one flat sheet)
          bytes[q] = r > 0 ? Math.min(255, Math.sqrt(r / TOP) * 255) : 0; bytes[q + 1] = gg > 0 ? Math.min(255, Math.sqrt(gg / TOP) * 255) : 0; bytes[q + 2] = b > 0 ? Math.min(255, Math.sqrt(b / TOP) * 255) : 0; bytes[q + 3] = Math.max(u, Math.min(0.35, f * 0.3)) * 255;
        }
        if (top < 1e-3) warmth = 0; tex.needsUpdate = true;
      }
      key = 0;
    },
    get map() { return { w, h, C, bytes, lamps: g.instanceCount }; }
  };
  return api;
}
