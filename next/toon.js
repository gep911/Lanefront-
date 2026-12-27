// Lanefront "next" renderer: cartoon effects drawn from the free effect packs (explosions, flames, smoke, muzzle flashes, hits,
// splashes; assets/next/fx.json, baked by tools/bake-fx.py). One instanced draw of cards, however many fly.
// The sheet holds no colours but two smooth fields for every frame: V, how hot (or, for smoke, how lit) each spot is, and D,
// how solid. The fragment looks V up in a ramp of flat colour bands (a row per kind of fire) and cuts the shape where D passes
// a threshold, so an edge is as sharp up close as from afar; raising the threshold eats a puff away in lumps instead of fading
// it, and adding heat to a smoke puff turns it into fire that cools through the bands back to smoke.
import * as THREE from 'three/webgpu';
import { attribute, vec2, vec3, vec4, float, positionGeometry, cameraViewMatrix, cameraProjectionMatrix, texture, smoothstep, sin, cos, mix, clamp, fwidth, select, Fn, uv, varyingProperty } from 'three/tsl';
import { AIR, gustOf, mistCol, mistPlain } from './air.js';
import { behind } from './frame.js';

const lin = s => { const c = new THREE.Color(s); return [c.r, c.g, c.b]; };
// ---------------------------------------------------------------- the ramps
// smoke: 0 its shadow side, 1 its lit side (the puff's own colour does the rest); fire: colours by where V passes them, a little
// brighter than white light so they still glow after tone mapping. A row per kind of fire
const SMOKE = [[0, 0], [0.12, 0.5], [0.245, 1]], FIRE_AT = 0.385;
const gleam = (a, b, c, d, e) => [[FIRE_AT, a, 0.8], [0.45, b, 1], [0.57, c, 1.08], [0.72, d, 1.12], [0.9, e, 1.2]]; // (light, not fire: it keeps its colour)
const fire = (a, b, c, d, e, top = 1.35, high = 1.35) => [[FIRE_AT, a, 0.7], [0.45, b, 1.1], [0.57, c, 1.3], [0.72, d, high], [0.9, e, top]];
export const RAMP = { fire: 0, powder: 1, plasma: 2, holy: 3, steel: 4, leaf: 5, moon: 6, sun: 7, crystal: 8, star: 9, forge: 10, molten: 11, blood: 12, serum: 13, blast: 14 };
const ROWS = [
  fire('#7a3a1c', '#dd5a1c', '#ff8a22', '#ffbe34', '#ffe791'), // fire
  fire('#ffa45e', '#f58f3c', '#ffa648', '#ffc668', '#ffd98c', 1.05, 1.1), // black powder: paler, sandier, no dark rim (it would draw lines on the white smoke)
  fire('#2b3fcc', '#2f6ef2', '#3fa4ff', '#68ccff', '#a0e4ff', 0.95, 1.2), // plasma (its heart ice-blue: any paler it would be a white hole)
  fire('#1f6a2c', '#4fae34', '#9ad848', '#dff28a', '#fcffe2'), // holy fire, acid
  fire('#6d5a44', '#c9a468', '#ffdc9a', '#fff1cf', '#ffffff'), //  steel: sparks and clashes, near white
  gleam('#2f7a1e', '#5cb82e', '#98e04a', '#d6fa84', '#f4ffcc'), // leaf light (the elves' shots, shots-elf.js: this row and the next four)
  gleam('#5a74c8', '#8ba8f0', '#bcd0ff', '#e4ecff', '#ffffff'), // moonlight
  gleam('#b8641a', '#f0982a', '#ffc24a', '#ffe28a', '#fff6d0'), // sunlight: paler and more golden than fire
  gleam('#0a6e78', '#0fb0a8', '#36e6cc', '#8ffbe6', '#e2fffa'), // crystal light
  gleam('#3c1ca6', '#7430ea', '#a64cff', '#d57af8', '#fbd2ff'), // starlight
  fire('#8a2e0e', '#ec5a16', '#ff9a26', '#ffd664', '#fff6d2'), // a forge's fire, whiter in the middle than burning powder (the dwarves' shots, shots-dwf.js: this row and the next)
  fire('#6a1406', '#d63a0a', '#ff7a14', '#ffc040', '#fffbe6'), // molten metal: deep red at the edge, white hot inside
  fire('#7a0e08', '#d4200e', '#ff4a1c', '#ff9040', '#ffe0a8'), // furnace red (the orcs' Age 5, shots-orc.js)
  fire('#1a5a10', '#349412', '#5ec418', '#9ade24', '#dcff6c'), // burning serum (their Age 4): greener than holy fire, never white
  fire('#7a3a1c', '#dd5a1c', '#ff8a22', '#ffaa26', '#ffce54', 1.15, 1.1) // an explosion's fire: so wide that its heart, any brighter, would bloom out to white
];
function rampTexture() {
  const W = 512, H = ROWS.length, d = new Uint16Array(W * H * 4), h = THREE.DataUtils.toHalfFloat, ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  ROWS.forEach((row, j) => {
    const fc = row.map(([t, c, k]) => [t, lin(c).map(v => v * k)]);
    for (let i = 0; i < W; i++) {
      const v = (i + 0.5) / W; let tone = SMOKE[0][1]; for (let q = 1; q < 3; q++) tone += (SMOKE[q][1] - SMOKE[q - 1][1]) * ss(SMOKE[q][0] - 0.035, SMOKE[q][0] + 0.035, v);
      let c = fc[0][1].slice(); for (let q = 1; q < fc.length; q++) { const m = ss(fc[q][0] - 0.012, fc[q][0] + 0.012, v); c = c.map((x, n) => x + (fc[q][1][n] - x) * m); }
      const hot = ss(FIRE_AT - 0.008, FIRE_AT + 0.008, v), o = (j * W + i) * 4; // rgb: the fire's colour, or the smoke's tone; a: which
      for (let n = 0; n < 3; n++) d[o + n] = h(hot > 0.5 ? c[n] : tone); d[o + 3] = h(hot > 0.5 ? 1 : 0);
    }
  });
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat, THREE.HalfFloatType); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

// ---------------------------------------------------------------- the sheet
// until fx.json is in (or if it never comes) every sheet is one round puff drawn here, so nothing waits and nothing breaks
function standIn() {
  const n = 64, d = new Uint8Array(n * n * 2);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i + 0.5) / n * 2 - 1, y = (j + 0.5) / n * 2 - 1, r = Math.hypot(x, y), a = Math.atan2(y, x), R = 0.8 + 0.09 * Math.sin(a * 5 + 1) + 0.05 * Math.sin(a * 9), q = Math.max(0, 1 - (r / R) ** 2);
    d[(j * n + i) * 2] = 255 * 0.35 * Math.min(1, Math.max(0, 0.55 - 0.35 * x - 0.5 * y)); d[(j * n + i) * 2 + 1] = 255 * Math.pow(q, 0.6);
  }
  const t = new THREE.DataTexture(d, n, n, THREE.RGFormat, THREE.UnsignedByteType); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
const bytes = s => { const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
async function grey(b64, w, h) { // a grey picture's bytes (createImageBitmap from a Blob: the claude.ai viewer refuses fetches of data: URLs)
  const im = await createImageBitmap(new Blob([bytes(b64)], { type: 'image/webp' }), { colorSpaceConversion: 'none' });
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0, w, h); if (im.close) im.close();
  return x.getImageData(0, 0, w, h).data;
}
let kept = null; // the sheet stays: a view that takes over from one whose graphics device was lost has it from its first frame
export async function loadSheet(url) {
  if (kept && kept.url === url) return kept;
  const doc = await (await fetch(url)).json(), [w, h] = doc.size, v = await grey(doc.v, w, h), d = await grey(doc.d, w, h), o = new Uint8Array(w * h * 2);
  for (let i = 0, n = w * h; i < n; i++) { o[i * 2] = v[i * 4]; o[i * 2 + 1] = d[i * 4]; }
  const t = new THREE.DataTexture(o, w, h, THREE.RGFormat, THREE.UnsignedByteType); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return (kept = { url, tex: t, w, h, sheets: doc.sheets });
}

// ---------------------------------------------------------------- the cards
// what a card carries (one Float32Array, STRIDE numbers each)
const N = { x: 0, y: 1, z: 2, vx: 3, vy: 4, vz: 5, life: 6, age: 7, s0: 8, s1: 9, a: 10, cut0: 11, cut1: 12, hold: 13, h0: 14, h1: 15, r0: 16, g0: 17, b0: 18, r1: 19, g1: 20, b1: 21, rot: 22, spin: 23, drag: 24, grav: 25, wind: 26, gy: 27, asp: 28, ax: 29, ay: 30, pull: 31, ramp: 32, shade: 33, sheet: 34, f0: 35, fps: 36, dir: 37, ease: 38, fade: 39, lx: 40, ly: 41, lz: 42 };
const STRIDE = 43, OUT = 24, LOWER = new Int32Array(2048), UPPER = new Int32Array(2048);
// how far a sheet that plays once has come at a share t of its life: quick at first, 1 - (1 - t)^1.6, from a table
const ONCE = Float32Array.from({ length: 258 }, (_, i) => 1 - Math.pow(Math.max(0, 1 - i / 256), 1.6)), once = t => { const q = t * 256, b = q | 0; return ONCE[b] + (ONCE[b + 1] - ONCE[b]) * (q - b); };
const rnd = (a, b) => a + Math.random() * (b - a);

// From where a battle is watched soldiers are drawn larger than life (view.js drawnScale), and so are the small things they do to each other:
// a muzzle flash, a tracer, a glint on armour. At their true size they were a pixel or two ("you do not see the blows", a blind comparison
// with Legion TD 2, 2026-12-26). What is big already, a blast, a column of smoke, hardly grows. LARGE.k: 0 close up .. about 1 from there
// (a card of the size s is drawn 1 + LARGE.k / (1 + s * s / 484) times as large: Toon.step here, Batch.step in fx.js)
export const LARGE = { k: 0 };
export class Toon {
  // o.flat: the cards lie on the ground instead of facing the camera
  constructor(scene, cap, o = {}) {
    this.cap = cap; this.n = 0; this.flat = !!o.flat; this.p = new Float32Array(cap * STRIDE); this.key = new Float64Array(cap); [this.who, this.half, this.order] = [0, 0, 0].map(() => new Uint16Array(cap)); // (of the cards to be drawn: how deep each lies, which card it is, half sorted, sorted)
    this.names = []; this.small = []; this.cells = []; this.art = { w: 64, h: 64 };
    const quad = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', quad.attributes.position); g.setAttribute('uv', quad.attributes.uv); g.setIndex(quad.index);
    this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * OUT), OUT); this.buf.setUsage(THREE.StreamDrawUsage);
    ['tA', 'tB', 'tC', 'tD', 'tE', 'tF'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    // A: xyz, height · B: the lit colour of smoke, alpha · C: turn, width / height, heat added, threshold · D: this frame's
    // corner on the sheet, the next one's · E: a cell's size on the sheet, how far to the next frame, ramp row · F: where the
    // card hangs on its point (x, y), how far it is drawn in front of it, how dark smoke's shadow side is
    const A = attribute('tA', 'vec4'), B = attribute('tB', 'vec4'), C = attribute('tC', 'vec4'), D = attribute('tD', 'vec4'), E = attribute('tE', 'vec4'), G = attribute('tF', 'vec4');
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }); m.forceSinglePass = true; m.fog = false; // (both sides: a mirrored card, asp < 0, shows its back)
    const vDist = varyingProperty('float', 'vTnDist'), vMist = varyingProperty('float', 'vTnMist'), vMistC = varyingProperty('vec3', 'vTnMistC'), flat = this.flat;
    m.vertexNode = Fn(() => {
      vMist.assign(mistPlain(A.xyz)); vMistC.assign(mistCol(A.xyz)); // (the mist between it and the eye, by its middle: air.js)
      const l = vec2(positionGeometry.x.add(G.x).mul(C.y), positionGeometry.y.add(G.y)), c = cos(C.x), s = sin(C.x);
      const off = vec2(l.x.mul(c).sub(l.y.mul(s)), l.x.mul(s).add(l.y.mul(c))).mul(A.w);
      if (flat) { const q = cameraViewMatrix.mul(vec4(A.x.add(off.x), A.y, A.z.sub(off.y), 1)); vDist.assign(q.z.negate()); return cameraProjectionMatrix.mul(q); }
      // its depth is that of a point a little nearer (G.z), so a blast on the ground is not cut in half by the ground
      const q = cameraViewMatrix.mul(vec4(A.xyz, 1)), z = q.z.add(G.z).min(-5), P = cameraProjectionMatrix.mul(vec4(q.xy.add(off), q.z, 1)), Q = cameraProjectionMatrix.mul(vec4(q.xy, z, 1));
      vDist.assign(z.negate());
      return vec4(P.xy, Q.z.div(Q.w).mul(P.w), P.w);
    })();
    this.tex = texture(o.standIn); this.ramp = texture(o.ramp);
    const at = vec2(uv().x, float(1).sub(uv().y)).mul(E.xy), f = mix(this.tex.sample(D.xy.add(at)), this.tex.sample(D.zw.add(at)), E.z);
    const near = smoothstep(0, 1, behind().sub(vDist).div(flat ? 3 : A.w.mul(0.12).max(0.8))); // (eaten away where it meets the ground)
    const cut = C.w.add(float(1).sub(near).mul(0.5)), w = fwidth(f.g).mul(0.8).max(0.03);
    const body = smoothstep(cut.sub(w), cut.add(w), f.g), heat = select(f.r.lessThan(0.37), C.z.max(0).mul(f.g.mul(1.35).add(0.1)), C.z), r = this.ramp.sample(vec2(clamp(f.r.add(heat), 0.002, 0.998), E.w)); // (smoke burns longest in the thick of it, and keeps its light and shade once it is out)
    const smoke = mix(B.rgb.mul(G.w).mul(vec3(0.93, 0.98, 1.1)), B.rgb, r.r).mul(AIR.lit); // (cards take no light of their own: the weather's)
    m.colorNode = vec4(mix(mix(smoke, r.rgb, r.a), vMistC, vMist.mul(float(1).sub(r.a.mul(0.6)))), body.mul(B.w));
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = flat ? 4 : 5; this.mesh.visible = false; scene.add(this.mesh);
    this.use({ tex: o.standIn, w: 64, h: 64, sheets: {} });
  }
  use(art) { this.art = art; this.tex.value = art.tex; this.cells = this.names.map(k => this.cellOf(k)); }
  cellOf(k) { const a = this.art, q = a.sheets[k]; return q ? { u: q.x / a.w, v: q.y / a.h, du: q.dx / a.w, dv: q.dy / a.h, w: q.w / a.w, h: q.h / a.h, cols: q.cols, n: q.n, asp: q.w / q.h } : { u: 0, v: 0, du: 0, dv: 0, w: 1, h: 1, cols: 1, n: 1, asp: 1 }; }
  id(k) { let i = this.names.indexOf(k); if (i < 0) { i = this.names.length; this.names.push(k); this.cells.push(this.cellOf(k)); this.small.push(!/puff|smoke|ring/.test(k)); } return i; } // (small: a flash, a spark, a trace; smoke grows less, it would hide who fights)
  // o: sheet; x, y, z; vx, vy, vz; life; s0, s1 (its height, from and to; grows fast, then slows); a (alpha); cut [from, to]
  // (0.32 whole .. 1.05 gone) once `hold` of its life is over; heat [from, to] added to the sheet's; c0, c1 the lit colour of its
  // smoke (linear); rot, spin, drag, grav (negative: rises), wind, gy (the ground it bounces on), asp (stretches it sideways),
  // ax, ay (0.5: hangs on its left edge / stands on its foot), pull (how far in front of its point it is drawn, in heights),
  // ramp (RAMP), shade (the shadow side's share of the lit colour); fps: loops at that rate, 0: one frame picked for good
  // (frame, or any), left out: plays once over its life (from `frame` on); dir [x, y, z]: points that way on the screen; delay; fade (0: whole to the
  // last shred .. 1: thinner and thinner from `hold` on, until it is clear); lie [x, y, z]: a stretch of a trail, lying that way however
  // it drifts, and as long as it was laid (asp x s0) while it swells
  add(o) {
    if (!(Math.abs(o.x + o.y + o.z) + o.life + o.s0 < 1e6)) return -1; // (a spot that is no number would upset the sort)
    const p = this.p; let i = this.n;
    if (i < this.cap) this.n++;
    else for (let q = 0, most = -1e9; q < 8; q++) { // (full, as in every big battle: of a few picked by chance the one nearest its end makes room, a small one before a big one)
      const c = (Math.random() * this.cap) | 0, k = c * STRIDE, over = p[k + N.age] / p[k + N.life] - p[k + N.s1] * 0.015; if (over > most) { most = over; i = c; }
    }
    const j = i * STRIDE, id = this.id(o.sheet || 'puff'), cl = this.cells[id], c0 = o.c0 || WHITE, c1 = o.c1 || c0, once = o.fps == null;
    p[j] = o.x; p[j + 1] = o.y; p[j + 2] = o.z; p[j + N.life] = o.life; p[j + N.age] = o.delay ? -o.delay : 0;
    p[j + N.vx] = o.vx || 0; p[j + N.vy] = o.vy || 0; p[j + N.vz] = o.vz || 0; p[j + N.dir] = 0;
    if (o.dir) { p[j + N.dir] = 1; p[j + N.vx] = o.dir[0]; p[j + N.vy] = o.dir[1]; p[j + N.vz] = o.dir[2]; } // (a card with a direction keeps it in place of its speed: it stays put)
    if (o.along) p[j + N.dir] = 2; // (points along its flight)
    if (o.lie) { p[j + N.dir] = 3; p[j + N.lx] = o.lie[0]; p[j + N.ly] = o.lie[1]; p[j + N.lz] = o.lie[2]; }
    p[j + N.s0] = o.s0; p[j + N.s1] = o.s1 != null ? o.s1 : o.s0; p[j + N.a] = o.a != null ? o.a : 1;
    p[j + N.cut0] = o.cut ? o.cut[0] : 0.32; p[j + N.cut1] = o.cut ? o.cut[1] : 1.05; p[j + N.hold] = o.hold != null ? o.hold : 0.4;
    p[j + N.h0] = o.heat ? o.heat[0] : 0; p[j + N.h1] = o.heat ? o.heat[1] : 0;
    p[j + N.r0] = c0[0]; p[j + N.g0] = c0[1]; p[j + N.b0] = c0[2]; p[j + N.r1] = c1[0]; p[j + N.g1] = c1[1]; p[j + N.b1] = c1[2];
    p[j + N.rot] = o.rot != null ? o.rot : 0; p[j + N.spin] = o.spin || 0; p[j + N.drag] = o.drag || 0; p[j + N.grav] = o.grav || 0; p[j + N.wind] = o.wind || 0; p[j + N.gy] = o.gy != null ? o.gy : -1e9;
    p[j + N.asp] = o.asp != null ? o.asp : 1; p[j + N.ax] = o.ax || 0; p[j + N.ay] = o.ay || 0; p[j + N.pull] = o.pull != null ? o.pull : 0.15; p[j + N.ramp] = o.ramp || 0; p[j + N.shade] = o.shade != null ? o.shade : 0.42;
    p[j + N.sheet] = id; p[j + N.f0] = o.frame != null ? o.frame : once ? 0 : (Math.random() * 1e4) | 0; p[j + N.fps] = once ? -1 : o.fps; p[j + N.ease] = o.ease != null ? o.ease : 2; p[j + N.fade] = o.fade || 0;
    if (cl.n > 1 && o.frame == null && !once) p[j + N.f0] %= cl.n;
    return i;
  }
  step(dt, cam, wind) {
    const p = this.p, e = cam.matrixWorldInverse.elements, e0 = e[0], e1 = e[1], e2 = e[2], e4 = e[4], e5 = e[5], e6 = e[6], e8 = e[8], e9 = e[9], e10 = e[10], e12 = e[12], e13 = e[13], e14 = e[14], key = this.key, who = this.who, half = this.half, order = this.order, calm = !AIR.blows.value;
    const reach = cam.matrixWorld.elements[13] / Math.max(0.35, e6); // how far the camera is from the ground it looks at
    let live = 0, low = Infinity;
    for (let i = 0; i < this.n; i++) {
      const j = i * STRIDE; p[j + N.age] += dt; const age = p[j + N.age];
      if (age >= p[j + N.life]) { const L = --this.n; if (i !== L) p.copyWithin(j, L * STRIDE, (L + 1) * STRIDE); i--; continue; }
      if (age < 0) continue; // not yet
      if (p[j + N.dir] !== 1) {
        const dr = Math.max(0, 1 - p[j + N.drag] * dt), wd = p[j + N.wind], wk = wd && wd * dt * (calm ? 1 : 1 + gustOf(p[j], p[j + 2]) * 2.2); // (a gust sweeps along only what it passes over)
        p[j + 3] *= dr; p[j + 4] = p[j + 4] * dr - p[j + N.grav] * dt; p[j + 5] *= dr;
        p[j] += p[j + 3] * dt + wind[0] * wk; p[j + 1] += p[j + 4] * dt; p[j + 2] += p[j + 5] * dt + wind[1] * wk;
        if (p[j + 1] < p[j + N.gy]) { p[j + 1] = p[j + N.gy]; p[j + 4] *= -0.25; p[j + 3] *= 0.6; p[j + 5] *= 0.6; }
      }
      p[j + N.rot] += p[j + N.spin] * dt;
      const d = Math.round((e2 * p[j] + e6 * p[j + 1] + e10 * p[j + 2] + e14 + p[j + N.pull] * p[j + N.s0]) * 16); if (d < low) low = d; key[live] = d; who[live++] = i;
    }
    // far ones first (they cover each other): sorted by their depth digit by digit, twice eleven bits, a tenth of the time of comparing them
    // all. Two at the same depth stay in the order they lie in, so they never change places from picture to picture
    LOWER.fill(0); UPPER.fill(0); for (let w = 0; w < live; w++) { const v = key[w] = Math.min(key[w] - low, 4194303); LOWER[v & 2047]++; UPPER[v >> 11]++; }
    for (let b = 0, l = 0, u = 0; b < 2048; b++) { const m = LOWER[b], q = UPPER[b]; LOWER[b] = l; UPPER[b] = u; l += m; u += q; }
    for (let w = 0; w < live; w++) half[LOWER[key[w] & 2047]++] = w;
    for (let w = 0; w < live; w++) { const q = half[w]; order[UPPER[key[q] >> 11]++] = who[q]; }
    const a = this.buf.array, cells = this.cells, small = this.small, k0 = LARGE.k, flat = this.flat;
    for (let w = 0; w < live; w++) {
      const j = order[w] * STRIDE, k = w * OUT, age = p[j + N.age], t = age / p[j + N.life], sh = p[j + N.sheet], cl = cells[sh], X = p[j], Y = p[j + 1], Z = p[j + 2], b0 = p[j + N.s0], ease = p[j + N.ease];
      const g = ease === 1 ? t : ease === 2 ? 1 - (1 - t) * (1 - t) : 1 - Math.pow(1 - t, ease), s0 = b0 + (p[j + N.s1] - b0) * g, more = k0 / (1 + s0 * s0 / 484), sz = s0 * (1 + (small[sh] ? more : more * 0.3)); // (more: large())
      const r0 = p[j + N.r0], g0 = p[j + N.g0], c0 = p[j + N.b0]; let al = p[j + N.a], high = sz;
      // a trail that hangs right before the eye would cover half the battle: a card goes clear from two fifths of the way to the ground on
      const eye = -(e2 * X + e6 * Y + e10 * Z + e14), far = flat ? 1 : Math.max(0, (eye / reach - 0.15) * 4);
      if (far < 1) { al *= far * far * (3 - 2 * far); if (!far) high = 0; }
      const dir = p[j + N.dir], lies = dir === 3; let rot = p[j + N.rot], asp = p[j + N.asp] * cl.asp;
      if (dir) { // turned to where it points as the camera sees it, and foreshortened
        // (what flies toward the eye or away from it also slides out from or in to the middle of the picture: m)
        const v = j + (lies ? N.lx : N.vx), x = p[v], y = p[v + 1], z = p[v + 2], L = Math.sqrt(x * x + y * y + z * z) || 1, m = (e2 * x + e6 * y + e10 * z) / Math.max(5, eye);
        const sx = e0 * x + e4 * y + e8 * z + (e0 * X + e4 * Y + e8 * Z + e12) * m, sy = e1 * x + e5 * y + e9 * z + (e1 * X + e5 * Y + e9 * Z + e13) * m;
        // (2.5: more than anything inside the picture needs. Without it a piece of a trail beside the camera, outside the picture, came out
        // a hundred times too long and lay across the whole screen as a flat pale band)
        rot += Math.atan2(sy, sx); asp *= Math.min(2.5, Math.max(0.35, Math.sqrt(sx * sx + sy * sy) / L));
        if (lies) asp = Math.sign(asp) * Math.max(1, Math.abs(asp) * b0 / sz);
      }
      const h = p[j + N.hold], q = t <= h ? 0 : (t - h) / (1 - h), fade = p[j + N.fade]; if (fade) al *= 1 - fade * q * (2 - q);
      // right before the eye a puff would fill the whole picture (the smoke of a shell whose arc passes the camera): it thins out there
      const clear = Math.max(55, sz * 0.9); if (eye < clear) al *= Math.max(0, (eye / clear - 0.3) / 0.7);
      const cut0 = p[j + N.cut0], h0 = p[j + N.h0]; a[k] = X; a[k + 1] = Y; a[k + 2] = Z; a[k + 3] = high; a[k + 4] = r0 + (p[j + N.r1] - r0) * t; a[k + 5] = g0 + (p[j + N.g1] - g0) * t; a[k + 6] = c0 + (p[j + N.b1] - c0) * t; a[k + 7] = al;
      a[k + 8] = rot; a[k + 9] = asp; a[k + 10] = h0 + (p[j + N.h1] - h0) * t; a[k + 11] = cut0 + (p[j + N.cut1] - cut0) * q;
      const fps = p[j + N.fps], first = p[j + N.f0], n = cl.n; let f0 = 0, f1 = 0, fr = 0; if (n > 1) { fr = fps < 0 ? first + (n - 1 - first) * once(t) : fps > 0 ? (first + age * fps) % n : first % n; f0 = Math.floor(fr); f1 = fps < 0 ? Math.min(n - 1, f0 + 1) : fps > 0 ? (f0 + 1) % n : f0; }
      a[k + 12] = cl.u + (f0 % cl.cols) * cl.du; a[k + 13] = cl.v + Math.floor(f0 / cl.cols) * cl.dv; a[k + 14] = cl.u + (f1 % cl.cols) * cl.du; a[k + 15] = cl.v + Math.floor(f1 / cl.cols) * cl.dv;
      a[k + 16] = cl.w; a[k + 17] = cl.h; a[k + 18] = fr - f0; a[k + 19] = (p[j + N.ramp] + 0.5) / ROWS.length;
      a[k + 20] = p[j + N.ax]; a[k + 21] = p[j + N.ay]; a[k + 22] = p[j + N.pull] * sz; a[k + 23] = p[j + N.shade];
    }
    this.mesh.geometry.instanceCount = live; this.mesh.visible = live > 0;
    if (live) { this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, live * OUT); this.buf.needsUpdate = true; }
  }
  clear() { this.n = 0; this.mesh.geometry.instanceCount = 0; this.mesh.visible = false; }
}
const WHITE = [1, 1, 1];
let shared = null;
// the standing and the lying cards, sharing one sheet (loaded in the background from url)
export function createToon(scene, url) {
  if (!shared) shared = { standIn: standIn(), ramp: rampTexture() };
  const up = new Toon(scene, 2600, shared), flat = new Toon(scene, 300, { ...shared, flat: true }), T = { up, flat, ready: false };
  T.loading = url ? loadSheet(url).then(art => { up.use(art); flat.use(art); T.ready = true; }).catch(e => { console.warn('effects sheet', e && e.message || e); }) : Promise.resolve();
  return T;
}
