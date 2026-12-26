// Lanefront "next" renderer: engine exhaust, for all that flies on a flame: the ICBM, rockets and missiles, interceptors, jets
// (GEP 2026-12-26: "layered exhaust with a bright core, softer outer flame, and drifting smoke particles. Smoke should expand,
// fade, and respond to wind. Exhaust must remain attached to the correct engine through staging").
//
// The flame: a bright core in a softer, wider outer flame, and the light both throw into the air round them, one card an engine.
// It is no particle. Every frame it is drawn anew from where that engine's nozzle is in that very frame, the roll and the climb of
// its aircraft included, so it cannot come off its engine at any speed, and it stays on it while the game is paused.
// The smoke: what the engine leaves behind in the air. Puffs (toon.js) laid evenly along the way the nozzle has come since the last
// frame, however few frames there are; they swell, thin out, break up and drift off with the wind and its gusts, faster the higher
// they hang (nearer the ground the wind is slower).
// Where an engine is comes from the model itself (enginesOf): its baked flames and its 'jet' points. A new aircraft needs nothing
// here. The ICBM's two stages and what becomes of the first are worked out from how far it has flown, so a view that comes to it in
// the middle of its flight sees the right engine burn.
// Look only: nothing here is known to the sim. Check: tools/browser-tests/exhaust.js.
import * as THREE from 'three/webgpu';
import { attribute, cameraProjectionMatrix, cameraViewMatrix, abs, clamp, cos, cross, dot, exp, float, Fn, length, max, mix, normalize, positionGeometry, pow, sin, smoothstep, uniform, varyingProperty, vec3, vec4 } from 'three/tsl';
import { mistPlain } from './air.js';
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
  scrap: look('#ffe6b0', '#ff7e20', '#be2a06')           // the orcs': whatever burns
};
const tints = new Map();
export function tinted(c, c2 = c, core = '#ffffff', beads = 0.35) { const k = c + c2 + core; let L = tints.get(k); if (!L) tints.set(k, L = look(core, c2, c, beads)); return L; }

// what an engine leaves: gap: how far apart the puffs lie, s0, s1: their size from and to, a: how thick, life (s), v: how fast the gas
// still goes when it has become smoke, drag, mess: how far each strays, c0, c1: the colour of its lit side, fresh and old, wind: its
// share of it, long: drawn out along the way it was laid (a thin line has no beads then), heat: still burning when it comes out
const SMOKE = {
  motor: { gap: 4.4, s0: 2.1, s1: 7.4, a: 0.72, life: [1.3, 2.2], v: 24, drag: 2.2, mess: 1.6, jit: 0.25, c0: col('#d9d2c6'), c1: col('#c2c1bf'), wind: 1.5, long: 1.7, hold: 0.12 },
  jet: { gap: 6.5, s0: 1.5, s1: 5.4, a: 0.34, life: [0.9, 1.7], v: 34, drag: 2.4, mess: 1.2, jit: 0.2, c0: col('#d6d3cf'), c1: col('#cfd3d6'), wind: 1.5, long: 2.5, hold: 0.05 },
  soot: { gap: 5, s0: 1.8, s1: 7.5, a: 0.62, life: [1.4, 2.4], v: 26, drag: 2.2, mess: 1.8, jit: 0.3, c0: [0.13, 0.122, 0.115], c1: [0.33, 0.32, 0.31], wind: 1.5, long: 2.5, hold: 0.12 }, // the orcs' engines
  boost: { gap: 4.6, s0: 11, s1: 37, a: 0.92, life: [5.5, 8.5], v: 34, drag: 1.5, mess: 3.4, jit: 1.8, c0: col('#ebe4d8'), c1: col('#cfcfce'), wind: 1.5, hold: 0.3, heat: [0.52, -5], ramp: RAMP.powder },
  upper: { gap: 5, s0: 6, s1: 20, a: 0.8, life: [3, 5], v: 30, drag: 1.6, mess: 2.2, jit: 0.9, c0: col('#e9e5de'), c1: col('#d3d5d7'), wind: 1.5, hold: 0.2, heat: [0.48, -4], ramp: RAMP.powder },
  tip: { gap: 5.5, s0: 0.6, s1: 2.1, a: 0.55, life: [0.6, 1.2], v: 2, drag: 1, mess: 0.3, jit: 0.03, c0: [0.92, 0.94, 0.97], c1: [0.86, 0.9, 0.95], wind: 1.2, long: 2.3, hold: 0 }, // vapour off a wing's tip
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
      q.assign(vec4(a, b.div(l), l.div(w), 0));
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
    // their light in the air
    const e = max(t.negate(), t.sub(1)).max(0).mul(q.z), glow = exp(q.x.mul(q.x).add(e.mul(e)).mul(-1.15)).mul(float(1).sub(tt.mul(0.7)));
    const warm = mix(C.rgb, D.rgb, clamp(tt.mul(1.1).add(x.mul(0.6)).sub(0.12), 0, 1)); // (redder toward its end and its edges)
    const clear = float(1).sub(mist.mul(0.6)).mul(on);
    m.colorNode = vec4(warm.mul(outer.mul(1.2)).add(E.rgb.mul(core.mul(2.4))).add(C.rgb.mul(glow.mul(0.26))).mul(clear), clamp(outer.mul(0.75).add(core.mul(0.9)), 0, 1).mul(clear));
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
      l.push({ p: p.piv, r, len, L: cold ? tinted('#' + new THREE.Color(q[0] * 0.55, q[1] * 0.62, q[2]).getHexString(), '#' + new THREE.Color(...q).getHexString()) : own, c: cold ? AETHER : null });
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
  const flames = new Flames(scene, 800), lines = new WeakMap(), flights = new Map(), spent = [], climbs = [];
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
    const last = st.f; st.f = frame;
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
      flame(x, y, z, ax, ay, az, len, e.r * 1.65 * T.s, e.L, st.seed, on);
      if (e.twin) return; let sx = x, sy = y, sz = z; if (e.and) { const q = onModel(e.and.p, null, T); sx = (x + q[0]) / 2; sy = (y + q[1]) / 2; sz = (z + q[2]) / 2; }
      smoke(st, sx + ax * b, sy + ay * b, sz + az * b, ax, ay, az, e.sooty ? SMOKE.soot : SMOKE.jet, lim(e.r / 0.8, 0.7, 1.5) * (e.and ? 1.25 : 1) * T.s, e.c, share > 0 ? 1 / crowd : 0);
    });
  }
  // the vapour a wing's tip draws in a tight turn (nth of its points, at (x, y, z)); one with a colour of its own (c) leaves it all the time
  function tip(r, T, n, x, y, z, c = null) { smoke(stOf(r, 'tip' + n), x, y, z, 0, 0, 0, SMOKE.tip, T.s, c, 1 / crowd, c ? 0.8 : lim((Math.abs(T.roll || 0) - 0.16) / 0.3, 0, 1)); }

  // ---------------------------------------------------------------- rockets and missiles
  // q: the shot, (x, y, z): where its middle is drawn, u: the way it flies (one long), sz: how big its motor is, L: how it burns, back: how
  // far behind its middle the nozzle is. It leaves the tube with a kick
  function rocket(q, x, y, z, ux, uy, uz, sz = 1, L = BURN.motor, back = NOZZLE.rocket * sz, c = null) {
    const st = stOf(q), on = 1 + 0.45 * Math.exp((st.t0 - clock) * 9), nx = x - ux * back, ny = y - uy * back, nz = z - uz * back, len = 10.5 * sz;
    flame(nx, ny, nz, -ux, -uy, -uz, len, 1.25 * sz, L, st.seed, on);
    const b = len * 0.5; smoke(st, nx - ux * b, ny - uy * b, nz - uz * b, -ux, -uy, -uz, SMOKE.motor, sz, c);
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
    flame, smoke, jets, tip, rocket, icbm, where, intercept, tinted,
    // a frame: begin(seconds of the battle), then all that flies is drawn, then end()
    begin(d) { dt = d; clock += d; frame++; crowd = Math.max(1, flames.n / 30); flames.n = 0; flames.time.value = clock % (TAU * 64); }, // (a whole number of turns of every flicker)
    end() { drawSpent(); drawClimbs(); flames.end(); },
    clear() { spent.length = climbs.length = 0; flights.clear(); flames.n = 0; flames.end(); },
    stats() { return { flames: flames.n, spent: spent.length, climbs: climbs.length, flights: flights.size }; },
    // tests: every flame of this frame: its nozzle, the way it blows, how long, how wide, how strong
    probe() { const a = flames.buf.array, o = []; for (let i = 0; i < flames.n; i++) { const k = i * OUT; o.push({ at: [a[k], a[k + 1], a[k + 2]], way: [a[k + 4], a[k + 5], a[k + 6]], len: a[k + 3], wid: a[k + 7], on: a[k + 11] }); } return o; }
  };
}
