// Lanefront "next" renderer: engine exhaust, for all that flies on a flame: the ICBM, rockets and missiles, interceptors, jets
// (GEP 2026-12-26: "layered exhaust with a bright core, softer outer flame, and drifting smoke particles. Smoke should expand,
// fade, and respond to wind. Exhaust must remain attached to the correct engine through staging").
//
// The flame: a bright core in a softer, wider outer flame, and the light both throw into the air round them, one card an engine.
// It is no particle. Every frame it is drawn anew from where that engine's nozzle is in that very frame, the roll and the climb of
// its aircraft included, so it cannot come off its engine at any speed, and it stays on it while the game is paused.
// The smoke: what the engine leaves behind in the air. Behind all that flies fast it is one ribbon along the way the nozzle has come (Trails):
// thin and still burning at the engine, then it swells, wavers, tears into uneven shreds and drifts off with the wind, lit on the sun's side.
// The great columns (the ICBM's) are puffs (toon.js) laid evenly along that way. All of it drifts faster the higher it hangs.
// Where an engine is comes from the model itself (enginesOf): its baked flames and its 'jet' points. A new aircraft needs nothing
// here. (And the discs of all that spins: Discs, bladesOf.) The ICBM's two stages and what becomes of the first are worked out from how far it has flown, so a view that comes to it in
// the middle of its flight sees the right engine burn.
// Look only: nothing here is known to the sim. Check: tools/browser-tests/exhaust.js.
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, abs, atan, clamp, cos, cross, dot, exp, float, floor, Fn, fract, length, max, min, mix, normalize, positionGeometry, pow, select, sin, smoothstep, sqrt, texture, uniform, varying, varyingProperty, vec2, vec3, vec4 } from 'three/tsl';
import { AIR, mistPlain, streaks } from './air.js';
import { V, behind } from './frame.js';
import { dayAt, sunAt } from './light.js';
import { SUN } from './sky.js';
import { Kit, F, P, col } from './kit.js';
import { onModel } from './mouths.js';
import { RAMP } from './toon.js';

const TAU = Math.PI * 2, HALF = Math.PI / 2, rnd = (a, b) => a + Math.random() * (b - a), lim = (v, a, b) => (v < a ? a : v > b ? b : v);

// ---------------------------------------------------------------- the looks
// a flame's colours (linear): core, hot (the outer flame at the nozzle), cool (at its end); beads: how clearly the core is beaded, as
// a fast jet's is. tinted(): the same for a flame of any colour (a race's own fire: its light, its paler light, its heart)
const look = (core, hot, cool, beads = 0) => ({ core: col(core), hot: col(hot), cool: col(cool), beads });
export const BURN = {
  motor: look('#fff0cc', '#ffa23a', '#f8480e'),          // a rocket's motor: yellow-white in orange
  boost: look('#fff4dc', '#ffab42', '#ff5012', 0.25),    // the ICBM's first stage
  upper: look('#f4faff', '#ffc27a', '#ff7a30', 0.55),    // its second: paler and tighter
  jet: look('#fff2dc', '#ffa048', '#ff5220', 0.5),       // a jet's afterburner
  aether: look('#f2fcff', '#6ed2ff', '#2a7cff', 0.4),    // the elves': their crystals' cold light
  forge: look('#ffecbe', '#ff8c26', '#ee3806', 0.2),     // the dwarves': a furnace's mouth
  scrap: look('#ffe6b0', '#ff7e20', '#be2a06'),          // the orcs': whatever burns
  serum: look('#f6ffc0', '#8fe822', '#2a9a10', 0.2),     // their serum
  blood: look('#ffe2b4', '#ff5a1e', '#b01404', 0.2)      // their furnaces' slag
};
const tints = new Map();
export function tinted(c, c2 = c, core = '#ffffff', beads = 0.35) { const k = c + c2 + core; let L = tints.get(k); if (!L) tints.set(k, L = look(core, c2, c, beads)); return L; }

// what an engine leaves: gap: how far apart the puffs lie, s0, s1: their size from and to, a: how thick, life (s), v: how fast the gas
// still goes when it has become smoke, drag, mess: how far each strays, c0, c1: the colour of its lit side, fresh and old, wind: its
// share of it, heat: still burning when it comes out; band: it is one ribbon, whose stretches are so long (px), hot: how much it burns at
// its beginning (then s0, s1: half its width from and to; gap, v, drag, mess, jit are for the puffs of what hangs on the spot)
const SMOKE = {
  motor: { band: 13, hot: 1, b0: 0.75, b1: 4.6, ba: 0.62, bl: 1.7, gap: 4.4, s0: 2.1, s1: 7.4, a: 0.72, life: [1.3, 2.2], v: 24, drag: 2.2, mess: 1.6, jit: 0.25, c0: col('#d9d2c6'), c1: col('#c2c1bf'), wind: 1.5, long: 1.7, hold: 0.12 },
  jet: { band: 18, hot: 0.25, b0: 0.6, b1: 3, ba: 0.3, bl: 1.2, gap: 6.5, s0: 1.5, s1: 5.4, a: 0.34, life: [0.9, 1.7], v: 34, drag: 2.4, mess: 1.2, jit: 0.2, c0: col('#d6d3cf'), c1: col('#cfd3d6'), wind: 1.5, long: 2.5, hold: 0.05 },
  soot: { band: 14, hot: 0.6, b0: 0.9, b1: 4.4, ba: 0.55, bl: 1.8, gap: 5, s0: 1.8, s1: 7.5, a: 0.62, life: [1.4, 2.4], v: 26, drag: 2.2, mess: 1.8, jit: 0.3, c0: [0.13, 0.122, 0.115], c1: [0.33, 0.32, 0.31], wind: 1.5, long: 2.5, hold: 0.12 }, // the orcs' engines
  boost: { gap: 4.6, s0: 11, s1: 37, a: 0.92, life: [5.5, 8.5], v: 34, drag: 1.5, mess: 3.4, jit: 1.8, c0: col('#ebe4d8'), c1: col('#cfcfce'), wind: 1.5, hold: 0.3, heat: [0.52, -5], ramp: RAMP.powder },
  upper: { gap: 5, s0: 6, s1: 20, a: 0.8, life: [3, 5], v: 30, drag: 1.6, mess: 2.2, jit: 0.9, c0: col('#e9e5de'), c1: col('#d3d5d7'), wind: 1.5, hold: 0.2, heat: [0.48, -4], ramp: RAMP.powder },
  shell: { band: 15, hot: 0.35, b0: 0.45, b1: 2.6, ba: 0.4, bl: 1.1, gap: 6, s0: 1, s1: 4, a: 0.4, life: [0.7, 1.2], v: 1, drag: 2, mess: 0.6, jit: 0.2, c0: col('#d6d0c6'), c1: col('#c4c4c4'), wind: 1.3, long: 2, hold: 0.05 }, // what a howitzer's shell draws over the sky
  light: { band: 12, hot: 0, light: true, b0: 0.5, b1: 0.75, ba: -1, bl: 1, v: 1, wind: 0.3 }, // the ribbon of light behind a race's own shot
  thread: { band: 8, hot: 0, light: true, b0: 0.32, b1: 0.42, ba: -0.8, bl: 1, v: 1, wind: 0.3 }, // the thin ones that wind round it
  tip: { band: 15, hot: 0, b0: 0.2, b1: 0.72, ba: 0.24, bl: 0.6, gap: 5.5, s0: 0.6, s1: 2.1, a: 0.55, life: [0.6, 1.2], v: 2, drag: 1, mess: 0.3, jit: 0.03, c0: [0.92, 0.94, 0.97], c1: [0.86, 0.9, 0.95], wind: 1.2, long: 2.3, hold: 0 }, // vapour off a wing's tip
  wing: { band: 8, hot: 0, b0: 0.45, b1: 1.8, ba: 0.2, bl: 0.34, gap: 5.5, s0: 0.6, s1: 2.1, a: 0.4, life: [0.25, 0.4], v: 2, drag: 1, mess: 0.3, jit: 0.03, c0: [0.92, 0.94, 0.97], c1: [0.86, 0.9, 0.95], wind: 1.2, long: 2.3, hold: 0 }, // ... in a hard turn: short and soft, it stays with its wing (long and thin it lay in the picture like a scratch)
  wisp: { gap: 5, s0: 2.6, s1: 10, a: 0.6, life: [1.2, 2.2], v: 4, drag: 1, mess: 2, jit: 0.8, c0: [0.1, 0.092, 0.085], c1: [0.27, 0.26, 0.25], wind: 1.3, hold: 0.1 } // a dead engine still smoking
};

// ---------------------------------------------------------------- the missiles
// The ICBM in its two stages, along +y as every shot is built: the first from its nozzle to the joint, the second from its own nozzle,
// hidden in the joint until they part, to the nose. And the rocket of the launchers, whose fire is no longer part of its model
export const MISSILES = {
  rocket: () => { const k = new Kit(6); k.cyl(0.6, 0.6, 5, 0, -2.5, 0, P.grey, 6, F.METAL); k.cone(0.6, 1.4, 0, 2.5, 0, P.red, 6); for (const a of [0, HALF]) k.box(2, 1.2, 0.15, 0, -2.6, 0, P.iron, 0, { ry: a }); k.cyl(0.5, 0.34, 0.7, 0, -3.1, 0, P.ironD, 6, F.METAL); return k.geometry(); },
  icbm1: () => {
    const k = new Kit(9, { jit: 0.03 }); k.cyl(3, 3, 14.6, 0, -13, 0, P.panel, 12, F.METAL); k.cyl(3.08, 3.08, 1.5, 0, -10.2, 0, P.darkD, 12); k.cyl(3.06, 3.06, 0.7, 0, -1.4, 0, P.red, 12);
    k.cyl(3.02, 2.74, 1.8, 0, 1.4, 0, P.darkD, 12); k.cyl(2.3, 1.3, 2.9, 0, -15.6, 0, P.ironD, 10, F.METAL); k.box(0.5, 11, 0.5, 0, -9.6, 3, P.panelD); // (its joint, its nozzle, a cable duct down its side)
    for (let i = 0; i < 4; i++) k.push().rot(0, i * HALF, 0).tbox(3.6, 0.42, 1.6, 0.24, 6.4, 4, -13.4, 0, P.grey, 0, undefined, -1.1).pop(); return k.geometry();
  },
  icbm2: () => {
    const k = new Kit(10, { jit: 0.03 }); k.cyl(2.7, 2.7, 9.8, 0, 3.2, 0, P.panel, 12, F.METAL); k.cyl(2.77, 2.77, 1, 0, 11.4, 0, P.darkD, 12); k.cone(2.7, 7, 0, 13, 0, P.red, 12); k.cyl(1.8, 1, 2.4, 0, 0.9, 0, P.ironD, 10, F.METAL);
    for (let i = 0; i < 4; i++) k.push().rot(0, i * HALF + HALF / 2, 0).tbox(1.5, 0.3, 0.6, 0.2, 2.8, 3.1, 3.5, 0, P.grey, 0, undefined, -0.4).pop(); return k.geometry();
  }
};
// (how far behind the model's middle each nozzle is, along its own axis; how long and wide its flame)
const NOZZLE = { rocket: 3.1, icbm1: 15.6, icbm2: -0.9 };
// the ICBM's flight, as shares of it: the first stage is spent and let go, a moment later the second lights and burns to the end
export const STAGE = { part: 0.17, light: 0.2, size: 1.4 };

// ---------------------------------------------------------------- the flames
const SPREAD = 2.6, OUT = 20; // how far the light of a flame reaches past it, in half widths; numbers a flame
class Flames {
  constructor(scene, cap) {
    this.cap = cap; this.n = 0; this.time = uniform(0);
    const quad = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', quad.attributes.position); g.setIndex(quad.index);
    this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * OUT), OUT); this.buf.setUsage(THREE.StreamDrawUsage);
    ['eA', 'eB', 'eC', 'eD', 'eE'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    // A: the nozzle, how long · B: the way the gas goes, half its width · C: the outer flame's colour at the nozzle, how strong it
    // burns · D: at its end, a number of its own · E: the core's colour, its beads
    const A = attribute('eA', 'vec4'), B = attribute('eB', 'vec4'), C = attribute('eC', 'vec4'), D = attribute('eD', 'vec4'), E = attribute('eE', 'vec4');
    // it covers a little of what is behind it and adds its light on top (premultiplied), so it reads against a pale sky and a dark hill alike
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending }); m.forceSinglePass = true; m.fog = false;
    m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendEquation = THREE.AddEquation;
    const q = varyingProperty('vec4', 'vExQ'), mist = varyingProperty('float', 'vExMist');
    m.vertexNode = Fn(() => {
      mist.assign(mistPlain(A.xyz));
      // a card round the flame's own axis, turned to the eye: u its axis as the eye sees it, l how long that looks. Seen from right
      // behind it is a round light
      const O = cameraViewMatrix.mul(vec4(A.xyz, 1)).xyz, X = cameraViewMatrix.mul(vec4(B.xyz, 0)).xyz, V = normalize(O), deep = dot(X, V), across = X.sub(V.mul(deep)).add(vec3(0, 1e-4, 0));
      const u = normalize(across), side = cross(V, u), w = B.w, l = max(A.w.mul(length(across)), w.mul(1.3));
      const a = positionGeometry.x.mul(SPREAD * 2), b = mix(w.mul(-SPREAD), l.add(w.mul(SPREAD * 0.7)), positionGeometry.y.add(0.5));
      q.assign(vec4(a, b.div(l), l.div(w), smoothstep(0.72, 0.96, abs(deep)))); // (the last: how much one looks into it from right behind, 0 .. 1)
      return cameraProjectionMatrix.mul(vec4(O.add(u.mul(b)).add(side.mul(a.mul(w))).add(V.mul(deep.mul(A.w).mul(clamp(b.div(l), 0, 1)))), 1)); // (each point of it at its own depth)
    })();
    const T = this.time, s = D.w, t = q.y, tt = clamp(t, 0, 1), on = C.w;
    // it licks to and fro, the more the further from the nozzle
    const x = abs(q.x.add(sin(t.mul(9).sub(T.mul(26)).add(s)).mul(0.13).add(sin(t.mul(21).sub(T.mul(43)).add(s.mul(1.7))).mul(0.07)).mul(tt)));
    const start = smoothstep(-0.05, 0.02, t);
    // the outer flame: swells out of the nozzle, narrows to a ragged end, soft all over
    const R = mix(float(0.6), float(1), smoothstep(0, 0.26, tt)).mul(pow(float(1).sub(tt).max(0.0001), 0.5)), rag = sin(q.x.mul(5).add(t.mul(13)).sub(T.mul(37)).add(s)).mul(sin(t.mul(24).sub(T.mul(52)).sub(q.x.mul(4)).add(s.mul(2.1)))).mul(0.3).mul(tt).add(1);
    const outer = smoothstep(0, 0.8, float(1).sub(x.div(R))).mul(float(1).sub(tt.mul(tt))).mul(rag).mul(start);
    // the core: white hot, narrow, gone before the middle of the flame's end (cut off there: its radius never comes quite to nothing,
    // which drew a dotted line down the middle of a wide flame); beaded where the jet is fast
    const tc = tt.div(0.6), Rc = mix(float(0.27), float(0.32), smoothstep(0, 0.2, tc)).mul(pow(float(1).sub(tc).max(0.0001), 0.55)), bead = cos(tc.mul(21)).mul(0.5).add(0.5);
    const core = smoothstep(0, 0.5, float(1).sub(x.div(Rc))).mul(float(1).sub(smoothstep(0.9, 1, tc))).mul(start).mul(mix(float(1), bead.mul(0.75).add(0.45), E.w.mul(smoothstep(0.08, 0.3, tc))));
    // from right behind there is no length to it: a small hot heart in fire that licks out unevenly on all sides, not a round plate
    const rx = q.x, ry = t.mul(q.z), lick = sin(rx.mul(6.3).add(T.mul(31)).add(s)).mul(sin(ry.mul(5.7).sub(T.mul(27)).add(s.mul(2)))).mul(0.3).add(sin(rx.mul(3.1).sub(ry.mul(4.3)).sub(T.mul(19))).mul(0.14)).add(1), rr = sqrt(rx.mul(rx).add(ry.mul(ry))).mul(lick), into = q.w;
    const outerK = mix(outer, exp(rr.mul(rr).mul(-2.1)).mul(0.85), into), coreK = mix(core, smoothstep(0.42, 0.08, rr), into);
    // their light in the air
    const e = max(t.negate(), t.sub(1)).max(0).mul(q.z), glow = exp(q.x.mul(q.x).add(e.mul(e)).mul(-1.15)).mul(float(1).sub(tt.mul(0.7)));
    const warm = mix(C.rgb, D.rgb, clamp(mix(tt.mul(1.1).add(x.mul(0.6)).sub(0.12), rr.mul(0.9), into), 0, 1)); // (redder toward its end and its edges)
    const clear = float(1).sub(mist.mul(0.6)).mul(on);
    m.colorNode = vec4(warm.mul(outerK.mul(1.2)).add(E.rgb.mul(coreK.mul(2.4))).add(C.rgb.mul(glow.mul(0.26))).mul(clear), clamp(outerK.mul(0.75).add(coreK.mul(0.9)), 0, 1).mul(clear));
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5.5; this.mesh.visible = false; scene.add(this.mesh); // (after the smoke, whose far side it shines through; before the sparks)
  }
  add(x, y, z, ax, ay, az, len, wid, L, seed, on) {
    if (this.n >= this.cap || !(Math.abs(x + y + z + len + wid) < 1e6)) return;
    const a = this.buf.array, k = this.n++ * OUT;
    a[k] = x; a[k + 1] = y; a[k + 2] = z; a[k + 3] = len; a[k + 4] = ax; a[k + 5] = ay; a[k + 6] = az; a[k + 7] = wid;
    a[k + 8] = L.hot[0]; a[k + 9] = L.hot[1]; a[k + 10] = L.hot[2]; a[k + 11] = on; a[k + 12] = L.cool[0]; a[k + 13] = L.cool[1]; a[k + 14] = L.cool[2]; a[k + 15] = seed;
    a[k + 16] = L.core[0]; a[k + 17] = L.core[1]; a[k + 18] = L.core[2]; a[k + 19] = L.beads;
  }
  end() {
    this.mesh.geometry.instanceCount = this.n; this.mesh.visible = this.n > 0;
    if (this.n) { this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, this.n * OUT); this.buf.needsUpdate = true; }
  }
}

// ---------------------------------------------------------------- the smoke of all that flies fast
// One ribbon an engine, in stretches. A stretch is written to the card when it is laid (only the one that still grows is written every frame);
// what becomes of it the shaders work out from its age. Both of its ends know when they were laid, which way it went there and how far
// it had come, and the next stretch begins with the same numbers, so the whole is one streak without a joint. All stretches are one draw.
// The ribbon is only the paper: the smoke on it is a row of puffs, each with its own size and place, round and lit like a ball. Young and thin they
// run together into one streak; as they swell they come apart, and each is gone at its own time. So no trail has an edge or an end cut off:
// it begins and it ends in small puffs (how far a place is from its trail's beginning is in the number of its way, from its end in its thickness)
const STEP = 24, SPAN = 8192;
class Trails {
  constructor(scene, cap) {
    this.cap = cap; this.i = this.n = 0; this.until = -1; this.now = 0; this.time = uniform(0); this.blow = uniform(new THREE.Vector2());
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 2, 3, 4].flatMap(i => [i / 4, -1, 0, i / 4, 1, 0]), 3)); g.setIndex([0, 2, 4, 6].flatMap(i => [i, i + 1, i + 3, i, i + 3, i + 2]));
    this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * STEP), STEP); this.buf.setUsage(THREE.DynamicDrawUsage);
    ['tA', 'tB', 'tC', 'tD', 'tE', 'tF'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    // A, B: its two ends and when each was laid · C, D: which way it went there (one long) and how far it had come (px, and SPAN times a number of the trail's own) · E: its colour, how
    // thick (below 0: it is no smoke but light, that shines by itself; and 4 and 40 times how near its two ends are to where the trail breaks off, 0 .. 9) · F: half its width when laid and at last, how long it lasts, its share of the wind (and 10 for all of its first fire)
    const A = attribute('tA', 'vec4'), B = attribute('tB', 'vec4'), C = attribute('tC', 'vec4'), D = attribute('tD', 'vec4'), E = attribute('tE', 'vec4'), W = attribute('tF', 'vec4');
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending }); m.forceSinglePass = true; m.fog = false;
    m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendEquation = THREE.AddEquation;
    const q = varyingProperty('vec4', 'vTrQ'), r = varyingProperty('vec4', 'vTrR'), l = varyingProperty('vec4', 'vTrS'), o = varyingProperty('vec3', 'vTrO'), nz = (x, y) => texture(streaks(), vec2(x, y)).level(0);
    const thick0 = abs(E.w), endB = thick0.div(40).floor(), endA = thick0.sub(endB.mul(40)).div(4).floor(), thickV = thick0.sub(endB.mul(40)).sub(endA.mul(4)), WIDE = 1.75; // (WIDE: how much broader the ribbon is than a puff of middling size)
    m.positionNode = Fn(() => {
      const u = positionGeometry.x, v = positionGeometry.y, age = max(this.time.sub(mix(A.w, B.w, u)), 0).toVar(), far = mix(C.w, D.w, u).toVar(), own = far.div(SPAN).floor().toVar(), run = far.sub(own.mul(SPAN)).toVar(), key = run.add(own.mul(131.7)).toVar(), way = normalize(mix(C.xyz, D.xyz, u).add(vec3(0, 1e-4, 0))).toVar(), old = clamp(age.div(W.z), 0, 1).toVar(), fire = W.w.div(10).floor().div(10), share = W.w.sub(W.w.div(10).floor().mul(10)), light = E.w.lessThan(0);
      // it lies on the curve that its two ends' ways draw, so no bend shows where one stretch meets the next (straight ones made it a zigzag of white Vs); with time it wavers in long slow bends, never in short ones
      const loose = W.y.mul(float(1).sub(exp(age.mul(-0.9)))).toVar(), n0 = nz(key.mul(0.0011), 0.13), n1 = nz(key.mul(0.0024).add(age.mul(0.006)), 0.37), n2 = nz(key.mul(0.0013), 0.61), n3 = nz(key.mul(0.0027), 0.83), u2 = u.mul(u), u3 = u2.mul(u), long = min(length(B.xyz.sub(A.xyz)), 60);
      const wob = vec3(n0.r.sub(0.5).mul(2.6).add(n1.r.sub(0.5).mul(1.1)), n2.r.sub(0.5).mul(1.9).add(n3.r.sub(0.5).mul(0.8)), n0.g.sub(0.5).mul(2.6).add(n3.g.sub(0.5).mul(1.1))).mul(loose), curve = A.xyz.mul(u3.mul(2).sub(u2.mul(3)).add(1)).add(C.xyz.mul(u3.sub(u2.mul(2)).add(u)).mul(long)).add(B.xyz.mul(u3.mul(-2).add(u2.mul(3)))).add(D.xyz.mul(u3.sub(u2)).mul(long));
      const push = age.mul(share), P = curve.add(wob).add(vec3(this.blow.x.mul(push), age.mul(1.3).sub(age.mul(age).mul(0.9)), this.blow.y.mul(push))).toVar();
      // how much of it there is here: little puffs where it begins and where it breaks off
      const whole = smoothstep(0, W.y.mul(5).add(4), run.add(n1.g.sub(0.4).mul(W.y).mul(4))).mul(float(1).sub(mix(endA, endB, u).div(9))).toVar();
      const to = V.eye.sub(P).toVar(), side = cross(way, normalize(to)).toVar(); side.assign(side.div(max(length(side), 0.08)));
      const size = select(light, W.y.mul(pow(max(float(1).sub(old), 0.0001), 0.8)).mul(whole.mul(0.8).add(0.2)), mix(W.x.mul(0.3), W.y.mul(0.92), float(1).sub(exp(age.mul(-1.7)))).mul(n1.g.mul(1.1).add(0.45).clamp(0.7, 1.3)).mul(whole.mul(0.72).add(0.28))).toVar();
      q.assign(vec4(key, v, age, old)); r.assign(vec4(size, dot(P.sub(V.eye), V.fwd), float(1).sub(mistPlain(P).mul(0.55)), fire)); l.assign(vec4(dot(side, SUN.dir), dot(way, SUN.dir), whole, thickV)); o.assign(vec3(W.y.mul(1.15).add(0.2), select(light, float(1), float(0)), sunAt(P)));
      return select(this.time.lessThan(B.w.add(W.z)), P.add(side.mul(v).mul(size.mul(select(light, float(1), float(WIDE))))), vec3(0, -9999, 0));
    })();
    const c = varying(E.xyz);
    m.colorNode = Fn(() => {
      const key = q.x, v = q.y, age = q.z, old = q.w, size = max(r.x, 0.02), gap = o.x, n = nz(key.mul(0.0155), v.mul(max(size.mul(0.062), 0.13)).add(key.mul(0.0017)).sub(age.mul(0.06))), n2 = nz(key.mul(0.04).add(age.mul(0.03)), v.mul(max(size.mul(0.16), 0.31)).add(key.mul(0.003)).sub(age.mul(0.11))); // (it rolls about its own way; its wisps are drawn out along it, twice as long as they are high: the other way round a broad old trail was a strip of fur)
      const lot = (i, c) => fract(sin(i.mul(12.9898).add(c)).mul(43758.5453)), s = key.div(gap), i0 = floor(s), y = v.mul(WIDE);
      // the puff j places on: x, y: where in it this spot is (-1 .. 1), z: how much of a ball there is over it (0 at its rim)
      const puff = j => {
        const i = i0.add(j), k = i.sub(floor(i.div(331)).mul(331)), a = lot(k, 1.3), b = lot(k, 4.7), c = lot(k, 9.1), R = c.mul(0.62).add(0.6), long = max(R, gap.div(size).mul(0.92)); // (small ones are drawn out along the way until each reaches the next: a streak)
        const x = s.sub(i).sub(0.5).sub(a.sub(0.5).mul(0.6)).mul(gap).div(size).add(n.r.sub(0.5).mul(1.2)).add(n2.r.sub(0.5).mul(0.7)).div(long), w = y.sub(b.sub(0.5).mul(1.15)).add(n.g.sub(0.5).mul(1.1)).add(n2.g.sub(0.5).mul(0.9)).div(R);
        return vec3(x, w, float(1).sub(x.mul(x)).sub(w.mul(w)).sub(smoothstep(a.mul(0.45), a.mul(0.25).add(0.75), old).mul(1.05)));
      };
      const P1 = puff(-1).toVar(), P2 = puff(0).toVar(), P3 = puff(1).toVar(), solid = p => smoothstep(0, 0.62, p.z), a1 = solid(P1), a2 = solid(P2), a3 = solid(P3), body = float(1).sub(float(1).sub(a1.mul(0.86)).mul(float(1).sub(a2.mul(0.86))).mul(float(1).sub(a3.mul(0.86)))).mul(smoothstep(1, 0.8, abs(v)));
      // the light on it: each puff is a ball, the nearest to the eye counts most
      const w1 = max(P1.z, 0).mul(max(P1.z, 0)).add(1e-4), w2 = max(P2.z, 0).mul(max(P2.z, 0)).add(1e-4), w3 = max(P3.z, 0).mul(max(P3.z, 0)).add(1e-4), N = P1.mul(w1).add(P2.mul(w2)).add(P3.mul(w3)).div(w1.add(w2).add(w3));
      const lit = N.y.mul(l.x).add(N.x.mul(l.y)).mul(0.85).add(sqrt(max(N.z, 0)).mul(0.3)).add(0.24).add(n2.g.sub(0.5).mul(0.75)).add(n.g.sub(0.5).mul(0.4));
      const thick = l.w, near = r.z.mul(smoothstep(0, 1, behind().sub(r.y).div(mix(size.add(0.5), size.mul(2.5).add(5), smoothstep(0.15, 0.7, old))))) /* (an old one lies soft on the ground: cut by every blade of grass it was hair) */, a = clamp(body.mul(thick).mul(float(1).sub(old).mul(float(1).sub(old.mul(0.55)))).mul(mix(float(1.35), float(1), smoothstep(0, 0.3, age))).mul(l.z.mul(0.7).add(0.3)), 0, 0.93).mul(near);
      const glow = exp(age.mul(-10)).mul(exp(y.mul(y).mul(-1.3))).mul(r.w), smoke = vec4(c.mul(dayAt(o.z)).mul(mix(float(0.22), float(1.3), clamp(lit, 0, 1))).mul(a).add(mix(vec3(1.5, 0.34, 0.05), vec3(3.4, 1.9, 0.8), glow).mul(glow).mul(body).mul(near)), a);
      // a shot's own light: a thread that thins to a point and frays, no band
      const left = smoothstep(old.mul(1.15).sub(0.3), old.mul(1.15).add(0.12), n.r.mul(0.62).add(n2.g.mul(0.5))).mul(float(1).sub(old)), sheen = exp(v.mul(v).mul(-4.2)).mul(n.r.mul(1.5).add(0.25)), ray = exp(v.mul(v).mul(-26)).mul(exp(age.mul(-9)).mul(1.7).add(0.3));
      return select(o.y.greaterThan(0.5), vec4(c.mul(sheen).add(mix(vec3(1), c, 0.45).mul(ray)).mul(left).mul(near).mul(l.z).mul(thick), sheen.mul(left).mul(near).mul(l.z).mul(0.16)), smoke);
    })();
    this.mesh = new THREE.Mesh(g, m); this.mesh.name = 'fx:trail'; this.mesh.frustumCulled = false; this.mesh.renderOrder = 5.2; this.mesh.visible = false; scene.add(this.mesh);
  }
  // the trail breaks off here (what drew it is gone): its last stretches thin out to nothing. last: [slot, how far it had come at its far end] of each, the newest first
  fray(last) {
    const o = this.buf.array; let d = 0; const all = last.filter(([i, far]) => o[i * STEP + 15] === Math.fround(far)); if (!all.length) return; // (a slot that another trail has taken since is not ours any more)
    const long = Math.min(34, all.reduce((s, [i]) => s + o[i * STEP + 15] - o[i * STEP + 11], 0)) || 1, at = d => Math.round(9 * lim(1 - d / long, 0, 1));
    for (const [i] of all) { const k = i * STEP, L = o[k + 15] - o[k + 11], b = at(d), a = at(d += L), t = o[k + 19]; if (Math.abs(t) < 4) { o[k + 19] = (t < 0 ? -1 : 1) * (Math.abs(t) + 4 * a + 40 * b); this.buf.addUpdateRange(k, STEP); } if (d > long) break; }
    this.buf.needsUpdate = true;
  }
  get slot() { const i = this.i; this.i = (i + 1) % this.cap; this.n = Math.max(this.n, i + 1); return i; }
  // a stretch: a, b: [x, y, z, when, the way it went (3), how far it had come]
  lay(i, a, b, c, al, s0, s1, life, wind, hot) {
    const o = this.buf.array, k = i * STEP; o[k] = a[0]; o[k + 1] = a[1]; o[k + 2] = a[2]; o[k + 3] = a[3]; o[k + 4] = b[0]; o[k + 5] = b[1]; o[k + 6] = b[2]; o[k + 7] = b[3];
    o[k + 8] = a[4]; o[k + 9] = a[5]; o[k + 10] = a[6]; o[k + 11] = a[7]; o[k + 12] = b[4]; o[k + 13] = b[5]; o[k + 14] = b[6]; o[k + 15] = b[7]; o[k + 16] = c[0]; o[k + 17] = c[1]; o[k + 18] = c[2]; o[k + 19] = al;
    o[k + 20] = s0; o[k + 21] = s1; o[k + 22] = life; o[k + 23] = Math.min(9.9, wind) + 10 * Math.round(hot * 10); this.until = Math.max(this.until, b[3] + life); this.buf.addUpdateRange(k, STEP); this.buf.needsUpdate = true;
  }
  step(d, wind) { this.now += d; this.time.value = this.now; this.blow.value.set(wind[0], wind[1]); if (this.n && this.now > this.until) this.i = this.n = 0; this.mesh.geometry.instanceCount = this.n; this.mesh.visible = this.n > 0; }
  clear() { this.i = this.n = 0; this.until = -1; this.mesh.visible = false; this.mesh.geometry.instanceCount = 0; }
  // tests: what the shaders make of every stretch now: where its middle is, how wide it is, how much of it is left
  probe() {
    const o = [], a = this.buf.array; for (let i = 0; i < this.n; i++) { const k = i * STEP, age = this.now - a[k + 7], life = a[k + 22]; if (!(age < life)) continue; const push = age * (a[k + 23] % 10); o.push([(a[k] + a[k + 4]) / 2 + this.blow.value.x * push, (a[k + 1] + a[k + 5]) / 2 + age * 1.3 - age * age * 0.9, (a[k + 2] + a[k + 6]) / 2 + this.blow.value.y * push, 2 * (a[k + 20] + (a[k + 21] - a[k + 20]) * (1 - Math.exp(-1.9 * age))), (Math.abs(a[k + 19]) % 4) * (1 - age / life)]); } return o;
  }
}

// ---------------------------------------------------------------- blades that spin
// A rotor or a propeller at full speed is no cross of blades but a disc one sees through (2026-12-27, "rotors frozen"): thin near its rim, thicker at the hub, two to five soft smears that lead
// with an edge and trail off, a ring where the painted tips go round, and the sun's glint in two sheaves across it. One card a rotor, all of them one draw; the blades of the model shrink to
// their hub meanwhile (rig.js U.blur) and are there again on a wreck
const TURN = 16;
class Discs {
  constructor(scene, cap) {
    this.cap = cap; this.n = 0; this.time = uniform(0);
    const quad = new THREE.PlaneGeometry(2, 2), g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', quad.attributes.position); g.setIndex(quad.index);
    this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * TURN), TURN); this.buf.setUsage(THREE.StreamDrawUsage);
    ['dA', 'dB', 'dC', 'dD'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4))); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    // A: its middle, how far its blades reach · B: its axle, how many blades · C: the blades' colour, how much of it there is · D: a number of its own, how fast the smears go round, the tips' colour (0 none, 1 yellow)
    const A = attribute('dA', 'vec4'), B = attribute('dB', 'vec4'), C = attribute('dC', 'vec4'), D = attribute('dD', 'vec4'), q = varyingProperty('vec4', 'vDiQ'), l = varyingProperty('vec4', 'vDiL');
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending }); m.forceSinglePass = true; m.fog = false; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendEquation = THREE.AddEquation;
    m.positionNode = Fn(() => {
      const N = normalize(B.xyz).toVar(), h = select(abs(N.y).lessThan(0.9), vec3(0, 1, 0), vec3(1, 0, 0)), u = normalize(cross(h, N)).toVar(), v = cross(N, u).toVar(), eye = normalize(cameraPosition.sub(A.xyz)), H = normalize(SUN.dir.add(eye));
      q.assign(vec4(positionGeometry.xy, abs(dot(N, eye)), mistPlain(A.xyz))); l.assign(vec4(dot(H, u), dot(H, v), abs(dot(N, H)), abs(dot(N, SUN.dir))));
      return A.xyz.add(u.mul(positionGeometry.x).add(v.mul(positionGeometry.y)).mul(A.w));
    })();
    m.colorNode = Fn(() => {
      const r = length(q.xy).toVar(), th = atan(q.y, q.x).toVar(), at = fract(th.sub(this.time.mul(D.y)).add(D.x).div(TAU).mul(B.w)).toVar(); // (at: how far behind the leading edge of its blade a spot is, 0 .. 1)
      const rim = smoothstep(1, 0.965, r).mul(smoothstep(0.1, 0.2, r)), smear = smoothstep(0, 0.16, at).mul(exp(at.mul(-2.5))).toVar(), veil = clamp(float(0.1).div(r.add(0.06)), 0, 0.4), thin = q.z.oneMinus().mul(0.55).add(0.75); // (seen from its side it is denser)
      const tips = smoothstep(0.9, 0.925, r).mul(smoothstep(0.99, 0.965, r)).mul(D.z).mul(smear.mul(0.8).add(0.16)).toVar(), a = clamp(veil.add(smear.mul(float(0.62).sub(r.mul(0.22)))).add(tips.mul(0.1)).mul(thin), 0, 0.82).mul(rim).mul(C.w).mul(float(1).sub(q.w.mul(0.6))).toVar();
      const light = vec3(AIR.lit).mul(0.5).add(SUN.col.mul(l.w.mul(0.45).add(0.12))), c = mix(mix(vec3(C.x.add(C.y).add(C.z).div(3)), C.xyz, 0.4), vec3(0.3, 0.25, 0.14), tips.mul(0.35)); // (2026-12-27, "golden coins": a grey blur, whatever the wood)
      // (a blade shines where it lies across the way the light is mirrored: one thin flash; as wide and bright as it was, a cone of white light hung on every airship's engine)
      const hl = max(length(l.xy), 0.001), across = q.x.mul(l.y).sub(q.y.mul(l.x)).div(max(r, 0.01)).div(hl), sheaf = pow(max(across, 0), 110).mul(smoothstep(0.05, 0.4, hl)).mul(smoothstep(0.16, 0.5, r)).mul(rim).mul(smear.mul(0.9).add(0.35));
      return vec4(c.mul(light).mul(a).add(SUN.col.mul(sheaf).mul(0.13).mul(C.w)), a);
    })();
    this.mesh = new THREE.Mesh(g, m); this.mesh.name = 'fx:discs'; this.mesh.frustumCulled = false; this.mesh.renderOrder = 5.1; this.mesh.visible = false; scene.add(this.mesh);
  }
  add(p, w, r, k, c, on, seed, speed, tips) {
    if (this.n >= this.cap || !(Math.abs(p[0] + p[1] + p[2] + r) < 1e6)) return; const a = this.buf.array, o = this.n++ * TURN;
    a[o] = p[0]; a[o + 1] = p[1]; a[o + 2] = p[2]; a[o + 3] = r; a[o + 4] = w[0]; a[o + 5] = w[1]; a[o + 6] = w[2]; a[o + 7] = k; a[o + 8] = c[0]; a[o + 9] = c[1]; a[o + 10] = c[2]; a[o + 11] = on; a[o + 12] = seed; a[o + 13] = speed; a[o + 14] = tips; a[o + 15] = 0;
  }
  end() { this.mesh.geometry.instanceCount = this.n; this.mesh.visible = this.n > 0; if (this.n) { this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, this.n * TURN); this.buf.needsUpdate = true; } }
}
// the rotors and propellers of a model: { p: the hub, w: its axle (0 along the hull, 1 upright, 2 across), r: how far the blades reach, k: how many, c: their colour, slow: a big airscrew of wood, tips }. (rig.js: part
// codes 6, 7 and the tail rotor; a drill, a gun's barrels turn too and are none)
export function bladesOf(mdl, geo) {
  if (mdl.blades || !geo) return mdl.blades || []; const l = [], D = mdl.d; if (!/^(air|heli|balloon)$/.test(D.kind)) return (mdl.blades = l);
  const own = D.parts.map((p, j) => { const t = p.code % 16, s = Math.floor(p.code / 16); return t === 6 ? 1 : t === 7 && (s === 0 || s === 10) ? 0 : t === 14 && s === 3 ? 2 : -1; }); if (!own.some(w => w >= 0)) return (mdl.blades = l);
  const g = geo(), pos = g.attributes.position.array, rig = g.attributes.rig.array;
  D.parts.forEach((p, j) => {
    const w = own[j]; if (w < 0) return; const a = (w + 1) % 3, b = (w + 2) % 3, n = pos.length / 3; let r = 0; const mine = i => rig[i * 4 + 3] === p.code && Math.abs(rig[i * 4] - p.piv[0]) + Math.abs(rig[i * 4 + 1] - p.piv[1]) + Math.abs(rig[i * 4 + 2] - p.piv[2]) < 0.01;
    for (let i = 0; i < n; i++) if (mine(i)) r = Math.max(r, Math.hypot(pos[i * 3 + a] - p.piv[a], pos[i * 3 + b] - p.piv[b])); if (r < 0.6) return;
    const bins = new Uint8Array(36); for (let i = 0; i < n; i++) if (mine(i)) { const x = pos[i * 3 + a] - p.piv[a], y = pos[i * 3 + b] - p.piv[b]; if (Math.hypot(x, y) > r * 0.68) bins[Math.floor((Math.atan2(y, x) / TAU + 1) % 1 * 36) % 36] = 1; }
    let k = 0; for (let i = 0; i < 36; i++) if (bins[i] && !bins[(i + 35) % 36]) k++; const slow = Math.floor(p.code / 16) === 10;
    l.push({ p: p.piv, w, r, k: lim(k || 3, 2, 5), slow, tips: slow || w === 2 ? 0 : 1, c: slow ? [0.13, 0.08, 0.045] : [0.05, 0.048, 0.046] });
  });
  return (mdl.blades = l);
}

// ---------------------------------------------------------------- a model's engines
// { p: the nozzle (model units), r, len: the baked flame's, L: how it burns, c: the colour of its smoke, or null, sooty: it smokes
// thickly, and: its twin close beside it, whose smoke is one with its own } for every engine of a war machine: its flame parts (rig.js:
// part code 14, sub 2), and the 'jet' points of its pack that have none. geo(): its geometry
const FLAME = 14 + 16 * 2, AETHER = [0.62, 0.7, 0.78];
export function enginesOf(mdl, geo) {
  if (mdl.engines || !geo) return mdl.engines || [];
  const D = mdl.d, l = [], race = (/^(orc|dwf|elf)_/.exec(mdl.key || '') || [])[1], own = race === 'orc' ? BURN.scrap : race === 'dwf' ? BURN.forge : race === 'elf' ? BURN.aether : BURN.jet;
  if (D.parts.some(p => p.code === FLAME)) {
    const g = geo(), pos = g.attributes.position.array, rig = g.attributes.rig.array, vc = g.attributes.vcol.array;
    for (const p of D.parts) {
      if (p.code !== FLAME) continue;
      let r = 0, len = 0, n = 0; const c = [0, 0, 0];
      for (let i = 0; i < pos.length / 3; i++) {
        if (rig[i * 4 + 3] !== FLAME || Math.abs(rig[i * 4] - p.piv[0]) + Math.abs(rig[i * 4 + 1] - p.piv[1]) + Math.abs(rig[i * 4 + 2] - p.piv[2]) > 0.01) continue;
        n++; r = Math.max(r, Math.abs(pos[i * 3 + 1] - p.piv[1]), Math.abs(pos[i * 3 + 2] - p.piv[2])); len = Math.max(len, p.piv[0] - pos[i * 3]); for (let j = 0; j < 3; j++) c[j] += vc[i * 4 + j];
      }
      if (!n) continue;
      const q = c.map(v => v / n), cold = q[2] > q[0]; // (a flame that is no fire: the elves')
      l.push({ p: p.piv, r, len, L: cold ? BURN.aether : own, c: cold ? AETHER : null });
    }
  }
  const near = (a, b) => Math.hypot(a[1] - b[1], a[2] - b[2]) < 2.5 && Math.abs(a[0] - b[0]) < 6;
  for (const e of D.fx || []) if (e.t === 'jet' && !l.some(q => near(q.p, e.at))) l.push({ p: e.at, r: 0.8, len: 3.2, L: l.length ? l[0].L : own, c: l.length ? l[0].c : race === 'elf' ? AETHER : null }); // (it burns as the ones beside it)
  for (const e of D.fx || []) if (e.t === 'trail') for (const q of l) if (near(q.p, e.at)) q.sooty = e.own = true; // (a trail that comes out of the engine itself is its own smoke, and thick)
  l.forEach((a, i) => { const b = a.twin ? null : l.slice(i + 1).find(q => !q.and && !q.twin && Math.hypot(a.p[1] - q.p[1], a.p[2] - q.p[2]) < 3.5); if (b) { a.and = b; b.twin = true; } });
  return (mdl.engines = l);
}

// ---------------------------------------------------------------- what the view calls
// scene, fx: the battle effects, pool(key): the shots' models (view.js projPool), ground(x, z), wet(x, z): the land under a spot (world px),
// fog(): the low fog
export function createExhaust({ scene, fx, pool, ground, wet, fog }) {
  const flames = new Flames(scene, 800), bands = new Trails(scene, 2400), wheels = new Discs(scene, 220), lines = new WeakMap(), flights = new Map(), spent = [], climbs = [];
  let dt = 0, frame = 0, clock = 0, seeds = 0, crowd = 1; // (crowd: with many engines in the air each leaves fewer puffs)

  // one engine's flame, this frame: its nozzle, the way the gas goes (one long), how long and wide (half), how it burns (BURN), a number
  // of its own, on: 0 out .. 1 .. more
  function flame(x, y, z, ax, ay, az, len, wid, L, seed, on = 1) {
    if (!(on > 0.03)) return;
    const k = 1 + 0.07 * Math.sin(clock * 41 + seed) + 0.05 * Math.sin(clock * 67 + seed * 2.3);
    flames.add(x, y, z, ax, ay, az, len * k * (0.3 + 0.7 * on), wid * (0.7 + 0.3 * Math.min(1, on)), L, seed, Math.min(1.25, on));
  }
  // the smoke of one engine since the last frame. st: where it was then (kept by whoever has the engine), sp: SMOKE, sz: its size, c: a
  // colour of its own, on: its share of the puffs, al: how thick they are
  function smoke(st, x, y, z, ax, ay, az, sp, sz = 1, c = null, on = 1, al = 1) {
    const last = st.f; st.f = frame; if (sp.band && band(st, last, x, y, z, sp, sz, c, on, al)) return;
    if (last !== frame - 1 && last !== frame || st.run == null) { st.x = x; st.y = y; st.z = z; st.run = Math.random() * sp.gap * sz; return; } // (new, or out of sight till now: from here on)
    if (!(dt > 0) || !(on > 0) || !(al > 0.03)) { st.x = x; st.y = y; st.z = z; return; }
    // (what counts is the way of the gas through the air: a craft that hangs on the spot smokes too)
    const dx = x - st.x, dy = y - st.y, dz = z - st.z, d = Math.hypot(dx, dy, dz), D = Math.max(d, sp.v * 0.6 * dt), few = 1 / (fx.thin * on), gap = sp.gap * sz * few;
    if (d < 600) {
      const wk = 1 + lim((y - ground(x, z)) / 150, 0, 1.5);
      const lie = !sp.long ? null : d > D * 0.3 ? [dx / d, dy / d, dz / d] : [ax, ay, az]; // (a stretch of it lies along the way the engine came)
      let s = gap - st.run; for (; s <= D; s += gap) puff(sp, st.x + dx * s / D, st.y + dy * s / D, st.z + dz * s / D, ax, ay, az, sp.long ? sz : sz * Math.sqrt(few), (1 - s / D) * dt, wk, c, gap, al, lie); // (fewer puffs are bigger or longer ones: no gaps)
      st.run = Math.max(0, D - (s - gap));
    }
    st.x = x; st.y = y; st.z = z;
  }
  // the same as one ribbon: it grows with the engine and is closed off every so many px. False: it hangs on the spot (puffs then)
  function band(st, last, x, y, z, sp, sz, c, on, al) {
    const p = st.p, off = last !== frame - 1 && last !== frame; if (!p || off || !(on > 0) || !(al > 0.03)) { fray(st); st.p = [x, y, z, bands.now, 0, 0, 0, SPAN * ((own = (own + 7) % 31))]; st.s = -1; st.x = x; st.y = y; st.z = z; return true; }
    if (!(dt > 0)) return true; const dx = x - st.x, dy = y - st.y, dz = z - st.z, d = Math.hypot(dx, dy, dz); if (d < 9 * dt) { fray(st); st.p = null; return false; } if (d > 600) { fray(st); st.p = null; return true; }
    const u = [dx / d, dy / d, dz / d], L = Math.hypot(x - p[0], y - p[1], z - p[2]); st.x = x; st.y = y; st.z = z; if (st.run == null) st.run = 0; if (!p[4] && !p[5] && !p[6]) { p[4] = u[0]; p[5] = u[1]; p[6] = u[2]; }
    if (st.s < 0) { st.s = bands.slot; if (!st.laid) { st.laid = []; open.add(st); } st.laid.unshift([st.s, 0]); if (st.laid.length > 4) st.laid.pop(); } const e = [x, y, z, bands.now, u[0], u[1], u[2], p[7] + L], k = Math.sqrt(sz), wk = 1 + lim((y - ground(x, z)) / 150, 0, 1.5); st.laid[0][1] = e[7];
    bands.lay(st.s, p, e, c || sp.c0, sp.ba * (sp.light ? 1 : al * Math.min(1, 0.45 + 0.55 * on)), sp.b0 * sz, sp.b1 * sz, (sp.light ? al : sp.bl * k) * (st.lf || (st.lf = rnd(0.85, 1.2))), sp.wind * wk, sp.hot);
    if (L > sp.band * k) { st.p = e; st.s = -1; } return true;
  }
  const open = new Set(); let own = 0; // the trails that something still draws; the number the last one got
  const fray = st => { if (!st.laid) return; bands.fray(st.laid); st.laid = null; open.delete(st); };
  function puff(sp, x, y, z, ax, ay, az, sz, age, wk, c, gap, al, lie) {
    const v = sp.v * rnd(0.6, 1.3), j = sp.jit * sz, m = sp.mess, s0 = sp.s0 * sz * rnd(0.85, 1.15), b = rnd(0.9, 1.08), c0 = c || sp.c0, c1 = c || sp.c1;
    fx.card({ sheet: Math.random() < 0.35 ? 'smoke' : 'puff', fps: 0, x: x + rnd(-j, j), y: y + rnd(-j, j), z: z + rnd(-j, j), vx: ax * v + rnd(-m, m), vy: ay * v + rnd(-m, m), vz: az * v + rnd(-m, m),
      lie, asp: (sp.long ? Math.max(1, gap * sp.long / s0) : rnd(0.9, 1.15)) * (Math.random() < 0.5 ? -1 : 1), rot: sp.long ? (Math.random() < 0.5 ? Math.PI : 0) : rnd(0, TAU), spin: sp.long ? 0 : rnd(-0.35, 0.35),
      life: rnd(sp.life[0], sp.life[1]), s0, s1: sp.s1 * sz * rnd(0.75, 1.25), a: sp.a * al, c0: [c0[0] * b, c0[1] * b, c0[2] * b], c1: [c1[0] * b, c1[1] * b, c1[2] * b], cut: [0.28, 0.9], hold: sp.hold, fade: 0.85,
      drag: sp.drag, grav: -1.2, wind: sp.wind * wk, shade: 0.62, heat: sp.heat, ramp: sp.ramp || 0, pull: 0, delay: -age });
  }
  const stOf = (o, n = 0) => { let l = lines.get(o); if (!l) lines.set(o, l = []); return l[n] || (l[n] = { seed: (++seeds * 2.399) % TAU, t0: clock }); };

  // ---------------------------------------------------------------- jets
  // r: the view's record of an aircraft, T: how it is drawn in this frame (mouths.js onModel), list: enginesOf(), share: below 1 they are
  // dying (it was shot down). They burn harder as it speeds up and climbs
  function jets(r, T, list, share = 1) {
    const climb = Math.max(0, T.pitch || 0), want = lim(0.55 + (r.spd || 0) / 330 + climb * 1.1, 0.5, 1.3); r.thr = r.thr == null ? want : r.thr + (want - r.thr) * Math.min(1, dt * 2.5);
    const cp = Math.cos(T.pitch || 0), ax = -cp * Math.cos(T.yaw), ay = -Math.sin(T.pitch || 0), az = cp * Math.sin(T.yaw);
    list.forEach((e, i) => {
      const [x, y, z] = onModel(e.p, null, T), st = stOf(r, i), len = e.len * 3.1 * T.s, on = r.thr * (share < 1 ? share * (0.7 + 0.3 * Math.sin(clock * 73 + i * 2)) : 1), b = len * 0.55;
      flame(x, y, z, ax, ay, az, len * (e.c ? 0.72 : 1), e.r * (e.c ? 0.55 : 1.65) * T.s, e.L, st.seed, on); // (e.c: the elves' cold light is a thin needle: as thick as the hull and mint green it led every picture, 2026-12-27)
      if (e.twin) return; let sx = x, sy = y, sz = z; if (e.and) { const q = onModel(e.and.p, null, T); sx = (x + q[0]) / 2; sy = (y + q[1]) / 2; sz = (z + q[2]) / 2; }
      smoke(st, sx + ax * b, sy + ay * b, sz + az * b, ax, ay, az, e.sooty ? SMOKE.soot : SMOKE.jet, lim(e.r / 0.8, 0.7, 1.5) * (e.and ? 1.25 : 1) * T.s, e.c, share > 0 ? 1 / crowd : 0);
    });
  }
  // what spins on it: T: how it is drawn in this frame, list: bladesOf(), seed: its own number, on: how much of a disc it still is (it sputters out as it falls)
  function spin(T, list, seed, on = 1) {
    const o = onModel([0, 0, 0], null, T); list.forEach((e, i) => { const p = onModel(e.p, null, T), v = onModel([e.w === 0 ? 1 : 0, e.w === 1 ? 1 : 0, e.w === 2 ? 1 : 0], null, T).map((q, k) => (q - o[k]) / T.s); wheels.add(p, v, e.r * T.s, e.k, e.c, on, (seed * 2.399 + i * 1.7) % TAU, (e.slow ? 5.5 : 8.5) * (i % 2 ? -1 : 1), e.tips); });
  }
  // the vapour a wing's tip draws in a tight turn (nth of its points, at (x, y, z)); one with a colour of its own (c) leaves it all the time
  function tip(r, T, n, x, y, z, c = null) { smoke(stOf(r, 'tip' + n), x, y, z, 0, 0, 0, n > 39 ? SMOKE.wing : SMOKE.tip, T.s, c, 1 / crowd, c ? 0.8 : lim((Math.abs(T.roll || 0) - 0.16) / 0.3, 0, 1)); }

  // what a plane that is shot up draws behind it: thick, dark smoke with fire at its root. k: how bad it is, 0 .. 1
  function wound(r, T, x, y, z, k) { const cp = Math.cos(T.pitch || 0); smoke(stOf(r, 'hurt'), x, y, z, -cp * Math.cos(T.yaw), -Math.sin(T.pitch || 0), cp * Math.sin(T.yaw), SMOKE.soot, T.s * (0.75 + 0.65 * k), null, 1 / crowd, 0.55 + 0.45 * k); }

  // ---------------------------------------------------------------- rockets and missiles
  // q: the shot, (x, y, z): where its middle is drawn, u: the way it flies (one long), sz: how big its motor is, L: how it burns, back: how
  // far behind its middle the nozzle is. It leaves the tube with a kick
  function rocket(q, x, y, z, ux, uy, uz, sz = 1, L = BURN.motor, back = NOZZLE.rocket * sz, c = null) {
    const st = stOf(q), on = 1 + 0.45 * Math.exp((st.t0 - clock) * 9), nx = x - ux * back, ny = y - uy * back, nz = z - uz * back, len = 7.6 * sz;
    flame(nx, ny, nz, -ux, -uy, -uz, len, 1.02 * sz, L, st.seed, on); // (small and hard)
    const b = len * 0.5; smoke(st, nx - ux * b, ny - uy * b, nz - uz * b, -ux, -uy, -uz, SMOKE.motor, sz, c);
  }

  // the thin smoke a howitzer's shell draws over the sky. (x, y, z): where it is drawn
  function shell(q, x, y, z, sz) { smoke(stOf(q, 'shell'), x, y, z, 0, 0, 0, SMOKE.shell, sz); }
  // the ribbon of light a race's own shot draws: w wide, c its colour (linear), life s
  function ribbon(q, x, y, z, w, c, life) { const st = stOf(q, 'light'), last = st.f; st.f = frame; band(st, last, x, y, z, SMOKE.light, w, c, 1, life); }
  // two threads of light that wind round a shot's way, r off it: far: how far it has come, u: the way it flies (one long)
  function braid(q, a, u, far, r, c, life) {
    const h = Math.hypot(u[0], u[2]) || 1e-3, sx = -u[2] / h, sz = u[0] / h, S = [u[1] * sz, u[2] * sx - u[0] * sz, -u[1] * sx], k = far * 0.095;
    for (let i = 0; i < 2; i++) { const w = k + i * Math.PI, m = Math.cos(w) * r, n = Math.sin(w) * r, st = stOf(q, 'braid' + i), last = st.f; st.f = frame; band(st, last, a[0] + sx * m + S[0] * n, a[1] + S[1] * n, a[2] + sz * m + S[2] * n, SMOKE.thread, 1, c, 1, life); }
  }
  // the fire a race's shot of its own drags behind it (its model says where: shots-dwf.js, shots-orc.js `fire`: r thick, h long, y along the shot)
  function tail(q, x, y, z, ux, uy, uz, sz, F) {
    const st = stOf(q); flame(x + ux * F.y * sz, y + uy * F.y * sz, z + uz * F.y * sz, -ux, -uy, -uz, F.h * 1.3 * sz, F.r * 1.25 * sz, BURN[F.L], st.seed);
  }

  // ---------------------------------------------------------------- the ICBM
  const lay = (key, x, y, z, yaw, th, s) => pool(key).put(x, y, z, yaw, s, 0, 0, 0, 1, 1, 1, 0, 0, th / HALF, 0, 1e5), put = (key, x, y, z, ux, uy, uz, s) => lay(key, x, y, z, Math.atan2(ux, uz), Math.acos(lim(uy, -1, 1)), s);
  const wayOf = (at, f) => { const a = at(Math.max(0, f - 0.004)), b = at(Math.min(1, f + 0.004)), d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d) || 1; return d.map(v => v / L); };
  // the missile at f (0..1) of its flight, its stages and the engine that burns; at(f): where its middle is
  function missile(st, at, f, flight) {
    const a = at(f), u = wayOf(at, f), S = STAGE.size, back = o => [a[0] - u[0] * o * S, a[1] - u[1] * o * S, a[2] - u[2] * o * S], [ux, uy, uz] = u;
    put('icbm2', ...a, ...u, S);
    const was = st.at; st.at = f;
    if (f < STAGE.part) { // the first stage: lights in the silo, burns out as it is let go
      put('icbm1', ...a, ...u, S);
      const n = back(NOZZLE.icbm1), on = Math.min(1, f / 0.008) * lim((STAGE.part - f) / 0.012, 0.25, 1) * (1 + 0.25 * Math.exp(-f * 60)), len = 38 * S, h = n[1] - ground(n[0], n[2]), b = len * 0.5;
      flame(...n, -ux, -uy, -uz, len, 6 * S, BURN.boost, st.seed, on);
      smoke(st.one, n[0] - ux * b, Math.max(n[1] - uy * b, ground(n[0], n[2]) + 4), n[2] - uz * b, -ux, -uy, -uz, SMOKE.boost, 1);
      st.lamp = fx.lamp(st.lamp, n[0] - ux * 14, n[1] - uy * 14 + 4, n[2] - uz * 14, '#ffb25e', 22 * on * (0.9 + 0.1 * Math.sin(clock * 47)), 230);
      if (h < 80) wash(at(0), Math.min(1, 1.2 - h / 70));
      return;
    }
    if (was != null && was < STAGE.part && f - was < 0.06) part(st, at, (f - STAGE.part) * flight, flight);
    if (f < STAGE.light) return;
    const n = back(NOZZLE.icbm2), age = (f - STAGE.light) * flight, on = Math.min(1, age * 5) * (1 + 0.5 * Math.exp(-age * 5)), len = 27 * S, b = len * 0.45;
    if (was != null && was < STAGE.light && f - was < 0.06) { fx.flash(...n, '#ffd9a0', 26, 0.16); fx.spark(...n, 6, 46, '#ffe2b0'); }
    flame(...n, -ux, -uy, -uz, len, 4.2 * S, BURN.upper, st.seed + 2, on);
    smoke(st.two, n[0] - ux * b, n[1] - uy * b, n[2] - uz * b, -ux, -uy, -uz, SMOKE.upper, 1);
    st.lamp = fx.lamp(st.lamp, n[0] - ux * 10, n[1] - uy * 10, n[2] - uz * 10, '#ffc98a', 10 * on, 190);
  }
  // k: the strike, f: how far it has flown, at(f): where that is (world)
  function icbm(k, f, at) {
    let st = flights.get(k.id); if (!st) flights.set(k.id, st = { seed: (++seeds * 2.399) % TAU, one: {}, two: {}, flight: k.flight });
    st.seen = frame; st.f = f; st.path = at; if (st.gone) return; missile(st, at, f, k.flight);
  }
  // the jet of a launch beats on the ground: smoke rolls out on all sides, the thinner the higher the engine is
  function wash(p, k) {
    if (fog() && dt > 0) fog().shove(p[0], p[2], 46 * k, 1);
    for (let n = dt * 54 * k * fx.thin; n > 0; n--) {
      if (n < 1 && Math.random() > n) break; const a = rnd(0, TAU), v = rnd(24, 62), gy = ground(p[0], p[2]), b = rnd(0.85, 1.05), lit = Math.random() < 0.3;
      fx.card({ sheet: Math.random() < 0.35 ? 'smoke' : 'puff', fps: 0, x: p[0] + Math.cos(a) * 7, y: gy + rnd(3, 7), z: p[2] + Math.sin(a) * 7, vx: Math.cos(a) * v, vy: rnd(2, 9), vz: Math.sin(a) * v, life: rnd(3, 5.5), s0: rnd(8, 12), s1: rnd(26, 42), a: 0.85, c0: [0.8 * b, 0.74 * b, 0.65 * b], c1: [0.62 * b, 0.61 * b, 0.6 * b],
        cut: [0.28, 0.9], hold: 0.2, fade: 0.8, drag: 1.6, grav: -1.5, wind: 1.2, shade: 0.6, rot: rnd(0, TAU), spin: rnd(-0.4, 0.4), heat: lit ? [0.4, -4] : undefined, ramp: RAMP.powder, gy: gy + 2, pull: 0.1 });
    }
  }
  // the first stage is let go: a ring of gas out of the joint, sparks; the empty stage falls behind, turning over, its last fire
  // going out in its own nozzle. ago: how long since, in seconds (a frame seldom falls on that very moment)
  function part(st, at, ago, flight) {
    const a = at(STAGE.part), u = wayOf(at, STAGE.part), S = STAGE.size, j = [a[0] + u[0] * 2 * S, a[1] + u[1] * 2 * S, a[2] + u[2] * 2 * S], b = at(Math.min(1, STAGE.part + 0.01)), v = [0, 1, 2].map(i => (b[i] - a[i]) / (0.01 * flight));
    const side = [u[2], 0, -u[0]], q = Math.hypot(side[0], side[2]) || 1; side[0] /= q; side[2] /= q; const up = [side[1] * u[2] - side[2] * u[1], side[2] * u[0] - side[0] * u[2], side[0] * u[1] - side[1] * u[0]];
    fx.flash(...j, '#fff0d0', 20, 0.12); fx.spark(...j, 9, 60, '#ffdf9a');
    for (let i = 0, n = Math.round(14 * fx.thin) + 4; i < n; i++) {
      const w = i / n * TAU + rnd(-0.15, 0.15), c = Math.cos(w), s = Math.sin(w), r = rnd(30, 46), d = [0, 1, 2].map(k => side[k] * c + up[k] * s);
      fx.card({ sheet: 'puff', fps: 0, x: j[0] + d[0] * 4, y: j[1] + d[1] * 4, z: j[2] + d[2] * 4, vx: d[0] * r + v[0] * 0.5, vy: d[1] * r + v[1] * 0.5, vz: d[2] * r + v[2] * 0.5, life: rnd(0.8, 1.4), s0: 3.4, s1: rnd(11, 16), a: 0.75, c0: [0.86, 0.85, 0.82], c1: [0.7, 0.71, 0.72], cut: [0.28, 0.9], hold: 0.08, fade: 0.9, drag: 2.1, wind: 1.6, shade: 0.7, rot: rnd(0, TAU), delay: -ago });
    }
    spent.push({ x: a[0], y: a[1], z: a[2], vx: v[0] * 0.8, vy: v[1] * 0.75, vz: v[2] * 0.8, yaw: Math.atan2(u[0], u[2]), th: Math.acos(lim(u[1], -1, 1)), w: 0, t: 0, seed: st.seed, line: {} });
    if (ago > 0) fall(spent[spent.length - 1], ago);
  }
  function fall(b, d) {
    const k = Math.max(0, 1 - 0.3 * d); b.t += d; b.vx *= k; b.vz *= k; b.vy -= 64 * d; b.x += b.vx * d; b.y += b.vy * d; b.z += b.vz * d; b.w = Math.min(2.6, b.w + 1.5 * d); b.th += b.w * d;
  }
  function drawSpent() {
    const S = STAGE.size;
    for (let i = spent.length - 1; i >= 0; i--) {
      const b = spent[i]; if (dt > 0) fall(b, dt);
      const s = Math.sin(b.th), u = [Math.sin(b.yaw) * s, Math.cos(b.th), Math.cos(b.yaw) * s], gy = ground(b.x, b.z);
      const m = [b.x - u[0] * 6 * S, b.y - u[1] * 6 * S, b.z - u[2] * 6 * S]; // (its own middle: half way down the missile)
      if (m[1] < gy + 3 || b.t > 12) { // it comes down: empty, so it only crumples in a cloud of dust
        spent.splice(i, 1);
        if (wet(m[0], m[2])) { fx.splash(m[0], gy, m[2], 1.3); continue; }
        for (let n = 0; n < 9; n++) fx.dust(m[0] + rnd(-9, 9), gy + 2, m[2] + rnd(-9, 9), 6, 0.5); for (let n = 0; n < 3; n++) fx.smoke(m[0] + rnd(-4, 4), gy + 3, m[2] + rnd(-4, 4), 0.8, 0.5, 1);
        fx.chunks(m[0], gy + 3, m[2], 7, 24, [P.panel, P.panelD, P.darkD, P.grey], { size: 1.5 }); fx.spark(m[0], gy + 3, m[2], 6, 34); if (fog()) fog().blast(m[0], m[2], 16);
        continue;
      }
      lay('icbm1', b.x, b.y, b.z, b.yaw, b.th, S);
      const n = [b.x - u[0] * NOZZLE.icbm1 * S, b.y - u[1] * NOZZLE.icbm1 * S, b.z - u[2] * NOZZLE.icbm1 * S], on = 0.55 * (1 - b.t / 0.7) * (0.75 + 0.25 * Math.sin(clock * 90)); // (sputters out)
      flame(...n, -u[0], -u[1], -u[2], 30 * S, 3 * S, BURN.boost, b.seed, on);
      smoke(b.line, ...n, -u[0], -u[1], -u[2], SMOKE.wisp, 1, null, lim(1.3 - b.t / 2.4, 0.25, 1));
    }
  }

  // ---------------------------------------------------------------- interceptors
  // where the ICBM with that id was drawn last, or null
  const where = id => { const st = flights.get(id); return st ? st.path(st.f) : null; };
  // One goes up at the ICBM with that id from `from` and gets there in T seconds, or goes by it (hit false) and blows itself up further on.
  // The sim has settled it already; what is seen of the ICBM flies on until then. seen: whether the battery is, met(x, y, z), missed(x, y, z):
  // what is seen of the end. Returns false where there is no such ICBM in the view
  function intercept(id, from, hit, seen, met, missed, T = 0.9) {
    const st = flights.get(id); if (!st) return false;
    T = Math.min(T, Math.max(0.12, (1 - st.f) * st.flight * 0.8)); const f1 = Math.min(1, st.f + T / st.flight), to = st.path(f1);
    if (hit) st.gone = { t: 0, T, f0: st.f, met };
    const d = [0, 1, 2].map(i => to[i] - from[i]), L = Math.hypot(...d) || 1, u = d.map(v => v / L), end = hit ? 1 : 1.25;
    if (seen) climbs.push({ from, d, u, L, T, t: 0, end, hit, missed, line: { seed: rnd(0, TAU), f: frame, x: from[0], y: from[1], z: from[2], run: 0 } });
    else if (!hit) missed(from[0] + d[0] * end, from[1] + d[1] * end, from[2] + d[2] * end);
    return true;
  }
  function drawClimbs() {
    for (let i = climbs.length - 1; i >= 0; i--) {
      const c = climbs[i]; c.t += dt; const q = Math.min(c.end, c.t / c.T), e = q * (0.55 + 0.45 * Math.min(1, q)), x = c.from[0] + c.d[0] * e, y = c.from[1] + c.d[1] * e, z = c.from[2] + c.d[2] * e, [ux, uy, uz] = c.u; // (slow out of its tube, then faster and faster)
      const S = 2, n = [x - ux * NOZZLE.rocket * S, y - uy * NOZZLE.rocket * S, z - uz * NOZZLE.rocket * S];
      smoke(c.line, n[0] - ux * 9, n[1] - uy * 9, n[2] - uz * 9, -ux, -uy, -uz, SMOKE.motor, 1.7);
      if (q >= c.end) { climbs.splice(i, 1); if (!c.hit) c.missed(x, y, z); continue; }
      put('rocket', x, y, z, ux, uy, uz, S); flame(...n, -ux, -uy, -uz, 24, 2.7, BURN.motor, c.line.seed, 1.15);
    }
    for (const [id, st] of flights) {
      if (st.gone) { // an ICBM that is as good as hit
        const g = st.gone; g.t += dt; const f = Math.min(1, g.f0 + g.t / st.flight), a = st.path(f);
        if (g.t >= g.T) { flights.delete(id); g.met(a[0], a[1], a[2]); } else missile(st, st.path, f, st.flight);
      } else if (st.seen !== frame) flights.delete(id); // (landed, or caught on a veil)
    }
  }

  return {
    flame, smoke, jets, spin, tip, wound, rocket, tail, shell, ribbon, braid, icbm, where, intercept, tinted,
    // a frame: begin(seconds of the battle), then all that flies is drawn, then end()
    begin(d) { dt = d; clock += d; frame++; crowd = Math.max(1, flames.n / 30); flames.n = wheels.n = 0; flames.time.value = wheels.time.value = clock % (TAU * 64); }, // (a whole number of turns of every flicker)
    end() { drawSpent(); drawClimbs(); for (const st of open) if (st.f !== frame) fray(st); flames.end(); wheels.end(); bands.step(dt, fx.wind); },
    clear() { spent.length = climbs.length = 0; flights.clear(); open.clear(); flames.n = wheels.n = 0; flames.end(); wheels.end(); bands.clear(); },
    stats() { return { flames: flames.n, trails: bands.n, spent: spent.length, climbs: climbs.length, flights: flights.size }; },
    // tests: every flame of this frame: its nozzle, the way it blows, how long, how wide, how strong
    smokes: () => bands.probe(), // (and every stretch of smoke behind them: where it is, how wide, how thick)
    probe() { const a = flames.buf.array, o = []; for (let i = 0; i < flames.n; i++) { const k = i * OUT; o.push({ at: [a[k], a[k + 1], a[k + 2]], way: [a[k + 4], a[k + 5], a[k + 6]], len: a[k + 3], wid: a[k + 7], on: a[k + 11] }); } return o; }
  };
}
