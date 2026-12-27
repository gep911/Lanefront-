// Lanefront "next" renderer: the small marks a hit leaves on the ground (GEP 2026-12-26: "mark left behind"): a bullet's pock, the
// furrow of a blade or a shoved boot, soot, cracks, a molten spot that cools. World.js digs the craters of the big blasts into the
// ground's own picture, for the whole match; that costs a picture tile each, too much for a rifle's bullet. These are little
// sheets laid on the ground, one draw call for all of them, each written to the card once; they fade by themselves after some
// seconds (the shader reads their age off the clock) and the oldest gives way when all are in use.
import * as THREE from 'three/webgpu';
import { Fn, abs, atan, attribute, clamp, cos, exp, float, floor, fract, length, max, min, mix, positionGeometry, screenUV, select, sin, smoothstep, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { AIR } from './air.js';
import { fogHere, inBattle, pic } from './frame.js';
import { skyLight } from './light.js';
import { SUN } from './sky.js';

export const MARK = { pock: 0, scuff: 1, soot: 2, crack: 3, molten: 4, rut: 5, print: 6 };
const CLOCK = uniform(0), OUT = 16;

export function createMarks(scene, { groundY, cap = 512 }) {
  const a = new Float32Array(cap * OUT), buf = new THREE.InstancedInterleavedBuffer(a, OUT); buf.setUsage(THREE.DynamicDrawUsage);
  const g = new THREE.InstancedBufferGeometry(), n = 3, P = [], I = []; // (a sheet of 2 x 2 squares: its middle follows the ground too)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) P.push(i - 1, j - 1, i === 1 && j === 1 ? 4 : 0);
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const o = j * n + i; if ((i + j) % 2) I.push(o, o + n, o + 1, o + 1, o + n, o + n + 1); else I.push(o, o + n, o + n + 1, o, o + n + 1, o + 1); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I);
  // A: x, z, half its length, how wide (a share of that) · B: the ground's height at its four corners · C: birth, life, kind, a seed ·
  // D: the way it lies (cos, sin), the height of its middle, how strong
  ['mA', 'mB', 'mC', 'mD'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(buf, 4, i * 4)));
  g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const A = attribute('mA', 'vec4'), B = attribute('mB', 'vec4'), C = attribute('mC', 'vec4'), D = attribute('mD', 'vec4'), q = positionGeometry;
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }); m.fog = false; // (they lie on the ground, under its fog: fogHere below)
  const age = CLOCK.sub(C.x), t = clamp(age.div(C.y), 0, 1);
  m.positionNode = Fn(() => {
    const u = q.x.mul(0.5).add(0.5), v = q.y.mul(0.5).add(0.5), h = mix(mix(B.x, B.y, u), mix(B.z, B.w, u), v), x = q.x.mul(A.z), z = q.y.mul(A.z).mul(A.w);
    return select(age.greaterThanEqual(0).and(age.lessThan(C.y)), vec3(A.x.add(x.mul(D.x)).sub(z.mul(D.y)), mix(h, D.z, q.z.mul(0.25)).add(0.16), A.y.add(x.mul(D.y)).add(z.mul(D.x))), vec3(0, -9999, 0));
  })();
  // what it looks like: p runs from -1 to 1 across it, r from its middle, w round it
  const p = varying(q.xy), k = varying(C.z), sd = varying(C.w.mul(50)), w = atan(p.y, p.x), r = length(p), T = varying(age), TT = varying(t);
  const wob = sin(w.mul(3).add(sd)).mul(0.1).add(sin(w.mul(7).add(sd.mul(2.3))).mul(0.07)).add(sin(w.mul(13).add(sd.mul(0.7))).mul(0.05)), R = r.mul(wob.add(1));
  const grain = sin(p.x.mul(19).add(sd)).mul(sin(p.y.mul(23).add(sd.mul(1.9)))).mul(0.5).add(0.5);
  const rays = s => abs(sin(w.mul(s).add(sin(w.mul(2).add(sd)).mul(1.4)).add(sd))); // a star of rays, unevenly spaced
  // the light on the ground here, its shadows too: they are laid over solid things only (finish.js), and this is drawn after that
  const ground = Fn(b => inBattle(b) ? skyLight(vec3(0, 1, 0)).add(SUN.col.mul(pic('veil').sample(screenUV).r).mul(max(SUN.dir.y, 0))).mul(SUN.flash) : vec3(AIR.lit));
  m.colorNode = Fn(() => {
    const light = ground().toVar();
    // pock: a dark little hole with crumbs of lighter earth round it
    const hole = smoothstep(0.5, 0.34, R), rim = smoothstep(0.98, 0.72, R).mul(smoothstep(0.4, 0.62, R)).mul(smoothstep(0.3, 0.6, grain));
    const pock = vec4(mix(vec3(0.235, 0.21, 0.175).mul(light), vec3(0.03, 0.026, 0.022), hole), max(hole.mul(0.92), rim.mul(0.75)));
    // scuff: what a hoof, a shoved boot or a blade tears out of the turf: a few gouges side by side, each with its own start and end, their edges ragged, crumbs thrown out ahead of them
    const along = p.x.mul(0.5).add(0.5), ln = p.y.mul(1.7).add(sin(p.x.mul(4.3).add(sd)).mul(0.2)).add(sin(p.x.mul(13).add(sd)).mul(0.07)).add(sd.mul(0.37)), h1 = fract(sin(floor(ln).mul(12.99).add(sd)).mul(437.5)), h2 = fract(h1.mul(7.13).add(0.31)), lf = abs(fract(ln).sub(0.5)), side = smoothstep(1, 0.8, abs(p.y).add(wob.mul(0.5)));
    const run = smoothstep(h1.mul(0.4), h1.mul(0.4).add(0.14), along).mul(smoothstep(h2.mul(-0.46).add(1), h2.mul(-0.46).add(0.7), along)).mul(side), cutIn = run.mul(smoothstep(0.37, 0.18, lf.add(grain.sub(0.5).mul(0.24)))), lip = run.mul(smoothstep(0.26, 0.42, lf)).mul(smoothstep(0.35, 0.65, grain)), thrown = smoothstep(0.72, 0.9, grain).mul(smoothstep(0.5, 0.75, along)).mul(smoothstep(1, 0.9, along)).mul(side);
    const scuff = vec4(mix(vec3(0.17, 0.148, 0.118).mul(light), vec3(0.05, 0.043, 0.035), cutIn), max(max(cutIn.mul(0.78), lip.mul(0.5)), thrown.mul(0.7)));
    // soot: black in the middle, thrown out in rays
    const reach = mix(float(0.42), float(1), rays(4).mul(0.55).add(rays(9).mul(0.45))), so = smoothstep(reach, reach.mul(0.15), r), soot = vec4(vec3(0.018, 0.016, 0.015), so.mul(0.82));
    // cracks: thin dark lines running out from a struck spot, and the dust between them
    const line = smoothstep(0.16, 0.03, abs(sin(w.mul(3.5).add(sin(r.mul(7).add(sd)).mul(0.5)).add(sd))).mul(r.add(0.15)).mul(1.4)).mul(smoothstep(1, 0.55, R)), dent = smoothstep(0.42, 0.1, R);
    const crack = vec4(mix(vec3(0.05, 0.04, 0.03), vec3(0.028, 0.022, 0.016), dent), max(line.mul(0.9), dent.mul(0.75)));
    // molten: soot whose middle glows, and whose veins stay hot longest; it goes from yellow to red and out
    const hot = exp(T.mul(-0.95)), vein = smoothstep(0.34, 0.05, abs(sin(p.x.mul(6).add(sin(p.y.mul(5).add(sd)).mul(1.6)).add(sd))).add(r.mul(0.25))), pool = smoothstep(mix(float(0.12), float(0.62), hot), 0.02, R);
    const heat = clamp(max(pool.mul(hot).mul(1.5), vein.mul(smoothstep(0.92, 0.3, R)).mul(hot.mul(1.25))), 0, 1.4), lava = mix(vec3(0.42, 0.025, 0.004), mix(vec3(1.5, 0.36, 0.04), vec3(2.3, 1.45, 0.5), smoothstep(0.65, 1.15, heat)), smoothstep(0.12, 0.62, heat));
    const molten = vec4(mix(soot.rgb, lava, smoothstep(0.06, 0.3, heat)), max(soot.a, smoothstep(0.08, 0.3, heat)));
    // ruts: what two tracks press into soft ground as they roll over it: dark, the links' own steps across them, the soil squeezed up beside them (2026-12-27: "a tank sits in its ruts")
    const ay = abs(p.y).add(sin(p.x.mul(5.3).add(sd)).mul(0.012)), band = smoothstep(0.21, 0.15, abs(ay.sub(0.7))), lipR = smoothstep(0.17, 0.23, abs(ay.sub(0.7))).mul(smoothstep(0.35, 0.25, abs(ay.sub(0.7)))).mul(smoothstep(0.25, 0.7, grain.add(sin(p.x.mul(31).add(sd)).mul(0.25)))), stepR = smoothstep(0.1, 0.34, abs(fract(p.x.mul(9)).sub(0.5)));
    const rut = vec4(mix(vec3(0.2, 0.178, 0.145).mul(light), mix(vec3(0.03, 0.027, 0.023), vec3(0.068, 0.059, 0.049), stepR).mul(light.mul(0.7).add(0.3)), band), max(band.mul(0.58), lipR.mul(0.42)).mul(smoothstep(1, 0.62, abs(p.x))).mul(smoothstep(-0.9, 0.5, sin(p.x.mul(3.7).add(sd)).add(sin(p.x.mul(9.1).add(p.y.mul(4)).add(sd.mul(1.7))).mul(0.6))).mul(0.82).add(0.18)));
    // print: where a giant has trodden: heel and three toes pressed deep, wet and dark at the bottom, the soil squeezed up round them in clods, the ground cracked beyond (2026-12-27: "feet melt into mud: press them into dark prints")
    const toe = t => { const c = Math.cos(t), s = Math.sin(t), u = clamp(p.x.mul(c).add(p.y.mul(s)), 0, 0.6); return length(p.sub(vec2(u.mul(c), u.mul(s)))).sub(mix(float(0.17), float(0.1), u.div(0.6))); }, foot = min(length(p.add(vec2(0.08, 0))).sub(0.27), min(toe(0), min(toe(0.62), toe(-0.62)))).add(wob.mul(0.12)).add(grain.sub(0.5).mul(0.035)).toVar();
    const inP = smoothstep(0.02, -0.03, foot), lipP = smoothstep(0.17, 0.05, foot).mul(inP.oneMinus()).mul(smoothstep(0.22, 0.62, grain.add(sin(w.mul(17).add(sd)).mul(0.22)))), far = smoothstep(0.05, 0.6, foot), rayP = smoothstep(0.13, 0.03, abs(sin(w.mul(4.5).add(sin(r.mul(8).add(sd)).mul(0.6)).add(sd))).mul(r.add(0.1)).mul(1.5)).mul(far.oneMinus()).mul(inP.oneMinus());
    const print = vec4(mix(mix(vec3(0.027, 0.0235, 0.0195), vec3(0.2, 0.175, 0.142).mul(light), lipP.mul(rayP.oneMinus())), vec3(0.012, 0.0105, 0.009).add(light.mul(0.012)), inP), max(inP.mul(0.93), max(lipP.mul(0.72), max(rayP.mul(0.85), smoothstep(0.3, 0, foot).mul(0.34)))));
    const c = select(k.greaterThan(5.5), print, select(k.greaterThan(4.5), rut, select(k.lessThan(0.5), pock, select(k.lessThan(1.5), scuff, select(k.lessThan(2.5), soot, select(k.lessThan(3.5), crack, molten))))));
    return vec4(fogHere(c.rgb).rgb, c.a.mul(varying(D.w)).mul(float(1).sub(smoothstep(0.72, 1, TT))).mul(smoothstep(0, 0.03, T)));
  })();
  const mesh = new THREE.Mesh(g, m); mesh.name = 'fx:marks'; mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 1; scene.add(mesh);
  let i = 0, count = 0, now = 0, until = -1;
  return {
    mesh,
    // o: x, z (world), s (half its length, px), kind (MARK), way (the angle it lies at), wide (its breadth, a share of its length), life (s), k (0..1 how strong), delay
    add(o) {
      if (!(Math.abs(o.x + o.z) + o.s < 1e6)) return;
      const e = i * OUT, way = o.way != null ? o.way : Math.random() * 6.283, c = Math.cos(way), s = Math.sin(way), L = o.s, W = L * (o.wide || 1), at = (u, v) => groundY(o.x + u * L * c - v * W * s, o.z + u * L * s + v * W * c), born = now + (o.delay || 0), life = o.life || 9;
      i = (i + 1) % cap; count = Math.min(cap, Math.max(count, e / OUT + 1));
      a[e] = o.x; a[e + 1] = o.z; a[e + 2] = L; a[e + 3] = o.wide || 1;
      a[e + 4] = at(-1, -1); a[e + 5] = at(1, -1); a[e + 6] = at(-1, 1); a[e + 7] = at(1, 1);
      a[e + 8] = born; a[e + 9] = life; a[e + 10] = o.kind || 0; a[e + 11] = Math.random();
      a[e + 12] = c; a[e + 13] = s; a[e + 14] = groundY(o.x, o.z); a[e + 15] = o.k != null ? o.k : 1;
      until = Math.max(until, born + life); buf.addUpdateRange(e, OUT); buf.needsUpdate = true; g.instanceCount = count; mesh.visible = true;
    },
    step(dt) { now += dt; CLOCK.value = now; if (count && now > until) this.clear(); },
    clear() { i = count = 0; until = -1; g.instanceCount = 0; mesh.visible = false; },
    get n() { return count; }
  };
}
