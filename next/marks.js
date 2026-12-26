// Lanefront "next" renderer: the small marks a hit leaves on the ground (GEP 2026-12-26: "mark left behind"): a bullet's pock, the
// furrow of a blade or a shoved boot, soot, cracks, a molten spot that cools. World.js digs the craters of the big blasts into the
// ground's own picture, for the whole match; that costs a picture tile each, too much for a rifle's bullet. These are little
// sheets laid on the ground, one draw call for all of them, each written to the card once; they fade by themselves after some
// seconds (the shader reads their age off the clock) and the oldest gives way when all are in use.
import * as THREE from 'three/webgpu';
import { Fn, abs, atan, attribute, clamp, cos, exp, float, fract, length, max, mix, positionGeometry, screenUV, select, sin, smoothstep, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { AIR } from './air.js';
import { fogHere, inBattle, pic } from './frame.js';
import { skyLight } from './light.js';
import { SUN } from './sky.js';

export const MARK = { pock: 0, scuff: 1, soot: 2, crack: 3, molten: 4 };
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
    const pock = vec4(mix(vec3(0.3, 0.235, 0.16).mul(light), vec3(0.035, 0.026, 0.018), hole), max(hole.mul(0.92), rim.mul(0.75)));
    // scuff: a furrow torn along x, ragged at its end, earth pushed up along its sides
    const along = p.x.mul(0.5).add(0.5), half = smoothstep(0, 0.25, along).mul(smoothstep(1, 0.6, along)).mul(0.62).mul(sin(p.x.mul(9).add(sd)).mul(0.16).add(1)), dy = abs(p.y.add(sin(p.x.mul(4).add(sd)).mul(0.12)));
    const cutIn = smoothstep(half, half.mul(0.55), dy), lip = smoothstep(half.mul(1.55).add(0.02), half.mul(1.1), dy).mul(smoothstep(0.25, 0.55, grain));
    const scuff = vec4(mix(vec3(0.27, 0.21, 0.14).mul(light), vec3(0.06, 0.045, 0.03), cutIn), max(cutIn.mul(0.8), lip.mul(0.6)));
    // soot: black in the middle, thrown out in rays
    const reach = mix(float(0.42), float(1), rays(4).mul(0.55).add(rays(9).mul(0.45))), so = smoothstep(reach, reach.mul(0.15), r), soot = vec4(vec3(0.018, 0.016, 0.015), so.mul(0.82));
    // cracks: thin dark lines running out from a struck spot, and the dust between them
    const line = smoothstep(0.16, 0.03, abs(sin(w.mul(3.5).add(sin(r.mul(7).add(sd)).mul(0.5)).add(sd))).mul(r.add(0.15)).mul(1.4)).mul(smoothstep(1, 0.55, R)), dent = smoothstep(0.42, 0.1, R);
    const crack = vec4(mix(vec3(0.05, 0.04, 0.03), vec3(0.028, 0.022, 0.016), dent), max(line.mul(0.9), dent.mul(0.75)));
    // molten: soot whose middle glows, and whose veins stay hot longest; it goes from yellow to red and out
    const hot = exp(T.mul(-0.95)), vein = smoothstep(0.34, 0.05, abs(sin(p.x.mul(6).add(sin(p.y.mul(5).add(sd)).mul(1.6)).add(sd))).add(r.mul(0.25))), pool = smoothstep(mix(float(0.12), float(0.62), hot), 0.02, R);
    const heat = clamp(max(pool.mul(hot).mul(1.5), vein.mul(smoothstep(0.92, 0.3, R)).mul(hot.mul(1.25))), 0, 1.4), lava = mix(vec3(0.42, 0.025, 0.004), mix(vec3(1.5, 0.36, 0.04), vec3(2.3, 1.45, 0.5), smoothstep(0.65, 1.15, heat)), smoothstep(0.12, 0.62, heat));
    const molten = vec4(mix(soot.rgb, lava, smoothstep(0.06, 0.3, heat)), max(soot.a, smoothstep(0.08, 0.3, heat)));
    const c = select(k.lessThan(0.5), pock, select(k.lessThan(1.5), scuff, select(k.lessThan(2.5), soot, select(k.lessThan(3.5), crack, molten))));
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
