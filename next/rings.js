// Empires Front 3D view: what lies on the ground under a unit: the painted ring that tells whose it is, and the dark of its own contact
// with the ground (GEP 2026-12-26, against pictures of the great games: the rings read as neon drawn over the picture, and "floated").
// Paint on the ground: thin, worn through in places, half hidden by the grass, lit and shaded like the ground it lies on, bent to its slope.
// Close up it is only a hint; from where a battle is watched it is broader, whole and clearer. Where many stand together the circles knotted the
// melee up (2026-12-26): there the lines fade almost out and only a soft breath of the colour is left on the ground, which runs together under a
// troop (throng), and the dark of their feet grows wide: the ground steps back, the men stand out.
//
// One draw call for all of them, in the solid things' own picture (light.js laid()): so shadows, corners and fog lie on it. No shadow of its own.
//   rings.begin()   rings.put(r, x, z, R, c, k, glow, feet, throng)   rings.end()
// r: the unit's record (what it keeps: the ground's heights round it, asked again only when it has moved), R: the ring's radius (px),
// c: its colour, k: how strong (0 .. 1), glow: how much it shines by itself (a unit that fights for its home; below 0: the burnt ground of a
// dead machine, and how much ash lies about it), feet: how dark it is under it (1: a soldier), throng: 0 it stands alone .. 1 in the thick of others
import * as THREE from 'three/webgpu';
import { Fn, abs, attribute, cameraPosition, clamp, float, fwidth, length, max, mix, mx_noise_float, normalLocal, normalize, positionGeometry, positionWorld, smoothstep, varying, vec3, vec4 } from 'three/tsl';
import { LitMaterial, laid } from './light.js';
import { U } from './rig.js';

const N = 20, REACH = 1.75, WIDER = 0.45; // (floats a copy; how far past the ring its sheet goes: the dark under a beast's feet ends softly; and how much further in a throng)

export function createRings(scene, groundY) {
  let cap = 256, n = 0, a = new Float32Array(cap * N), buf = null;
  const g = new THREE.InstancedBufferGeometry(), P = [], Q = [], I = [], w = 3; // a sheet of 2 x 2 squares: four corners and a middle that follow the ground
  for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) { P.push(i - 1, 0, j - 1); Q.push(0, 1, 0); }
  for (let j = 0; j < w - 1; j++) for (let i = 0; i < w - 1; i++) { const o = j * w + i; if ((i + j) % 2) I.push(o, o + w, o + 1, o + 1, o + w, o + w + 1); else I.push(o, o + w, o + w + 1, o, o + w + 1, o + 1); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(Q, 3)); g.setIndex(I);
  const room = () => { buf = new THREE.InstancedInterleavedBuffer(a, N); buf.setUsage(THREE.StreamDrawUsage); ['gA', 'gB', 'gC', 'gD', 'gE'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(buf, 4, i * 4))); };
  room(); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);

  // A: x, y (its middle), z, half its sheet · B: the ground at its corners, against the middle, E: at the middles of its sides · C: colour, strength ·
  // D: a seed, glow, how dark its feet, throng
  const A = attribute('gA', 'vec4'), B = attribute('gB', 'vec4'), C = attribute('gC', 'vec4'), D = attribute('gD', 'vec4'), E = attribute('gE', 'vec4'), q = positionGeometry;
  const m = laid(new LitMaterial({ roughness: 0.95, metalness: 0 })); m.name = 'rings'; m.quiet = 0; m.drinks = 0.5; m.polygonOffsetFactor = -4; m.polygonOffsetUnits = -24;
  m.positionNode = Fn(() => {
    const u = q.x.mul(0.5).add(0.5), v = q.z.mul(0.5).add(0.5), X = abs(q.x), Z = abs(q.z), s = A.w.mul(2);
    const side = max(q.x.negate(), 0).mul(E.x).add(max(q.x, 0).mul(E.y)).mul(Z.oneMinus()).add(max(q.z.negate(), 0).mul(E.z).add(max(q.z, 0).mul(E.w)).mul(X.oneMinus())), h = mix(mix(B.x, B.y, u), mix(B.z, B.w, u), v).mul(X.mul(Z)).add(side);
    normalLocal.assign(normalize(vec3(E.x.sub(E.y).div(s), 1, E.z.sub(E.w).div(s))));
    return vec3(A.x.add(q.x.mul(A.w)), A.y.add(h).add(0.16), A.z.add(q.z.mul(A.w)));
  })();
  const p = varying(q.xz.mul(D.w.mul(WIDER).add(REACH)), 'vRing'), c = varying(C, 'vRingC'), d = varying(D, 'vRingD');
  const far = varying(max(smoothstep(230, 620, length(cameraPosition.sub(vec3(A.x, A.y, A.z)))), U.read), 'vRingFar'); // (0: close up, 1: from where a battle is watched)
  const paint = Fn(() => {
    const r = length(p).toVar(), aa = fwidth(r).toVar(), wp = positionWorld.xz;
    // the brush: broad streaks along the way, and the ground's own grain that shows through where it has worn off
    const n1 = mx_noise_float(vec3(p.mul(2.1), d.x.mul(37))).toVar(), n2 = mx_noise_float(vec3(wp.mul(1.15), 3)).toVar();
    const half = mix(float(0.05), float(0.1), far).mul(n1.mul(0.35).add(1)), off = abs(r.sub(0.92).add(n1.mul(0.022)));
    const line = smoothstep(half.add(aa.mul(0.8)), max(half.sub(aa.mul(0.8)), 0), off).mul(clamp(half.div(aa).mul(1.6), 0.45, 1));
    const worn = mix(smoothstep(-0.55, 0.3, n2.add(n1.mul(0.8)).add(0.06)).mul(0.88).add(0.12), float(1), far.mul(0.6)); // (worn: never whole, or it reads as drawn over the picture)
    const ring = line.mul(worn).mul(c.w).mul(mix(float(0.26), float(0.96), far)).toVar(); // (right in front of him his cloth says whose man he is, and the paint is a trace in the grass)
    // under its feet it is dark: no sky gets there. Close in as dark as the foot's own shadow, and a wide soft pool about it, ragged at its edge
    const rag = n1.mul(0.09).add(n2.mul(0.05)), core = smoothstep(0.72, 0.1, r), pool = smoothstep(d.w.mul(WIDER).add(1.72), 0.3, r.add(rag)).toVar(); // (where they fight the pools run into one: the ground steps back, the fight stands out)
    const dark = clamp(core.mul(0.42).add(pool.mul(pool).mul(mix(float(0.2), float(0.62), far).sub(d.w.mul(mix(float(0.1), float(0.3), far))))).mul(d.z), 0, 0.84).toVar(); // (2026-12-27, "capes knot over black shadow puddles": in a melee the pools of a dozen men ran into one black hole; now each has his own, and lit ground shows between them)
    // from afar a breath of the colour lies inside the ring; in a throng it is all there is
    const wash = max(smoothstep(0.98, 0.7, r).mul(c.w).mul(far).mul(0.06), smoothstep(1.45, 0.55, r.add(rag)).mul(d.w).mul(mix(float(0.015), float(0.11), far))), over = max(ring, wash).toVar();
    const al = over.add(dark.mul(over.oneMinus())).toVar();
    // under a dead machine (glow below 0) it is burnt ground instead: black in the middle, thrown out in ragged tongues, with pale ash caught along their ends
    const n3 = mx_noise_float(vec3(wp.mul(0.27), 9)).toVar(), rr = r.add(n1.mul(0.34)).add(n3.mul(0.46)).add(n2.mul(0.16)).toVar(), char = smoothstep(1.62, 0.5, rr).mul(smoothstep(2.15, 1.6, r)).toVar(), hoar = smoothstep(0.62, 1.02, rr).mul(smoothstep(1.62, 1.2, rr)).mul(smoothstep(-0.12, 0.3, n2.add(n3.mul(0.4)))).mul(clamp(d.y.negate().sub(0.02), 0, 1)).toVar(), dead = smoothstep(-0.004, -0.015, d.y).toVar();
    return vec4(over.div(max(al, 1e-4)), mix(al, max(char.mul(char.mul(0.34).add(0.44)).mul(d.z.mul(0.69)), hoar.mul(0.6)).min(0.8), dead), over, hoar.mul(dead));
  })().toVar();
  const team = c.xyz.mul(mix(float(0.62), float(1.3), far)).add(far.mul(0.02));
  m.colorNode = mix(mix(vec3(0.018, 0.015, 0.012), vec3(0.052, 0.04, 0.028), d.w.mul(far.mul(0.5).add(0.5)).mul(smoothstep(0.35, 0.95, length(p)))), team, paint.x).add(vec3(0.2, 0.193, 0.182).mul(paint.w)); // (black where his feet are; round them, in a throng, trodden earth: the men stand on calm, dull ground, not in a hole)
  m.opacityNode = paint.y;
  m.emissiveNode = c.xyz.mul(paint.x).mul(mix(float(0.05), float(0.24), far).add(max(d.y, 0))); // (it has to be found in the shade and at night)
  const mesh = new THREE.Mesh(g, m); mesh.name = 'rings'; mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true; mesh.renderOrder = 3; mesh.visible = false; scene.add(mesh);

  return {
    mesh,
    begin() { n = 0; },
    put(r, x, z, R, col, k, glow = 0, feet = 1, throng = 0) {
      if (k > 0) k = Math.max(k, 1 - 0.62 * throng); // (in the thick of others the ring is a third as strong, but there: whose man he is shows at his feet too)
      const L = R * (REACH + WIDER * throng); let H = r.gh;
      if (!H) H = r.gh = { x: 1e9, z: 0, L: 0, y: 0, a: 0, b: 0, c: 0, d: 0, e: 0, f: 0, g: 0, h: 0, seed: ((r.o && r.o.id || 1) * 0.61803) % 1 };
      if (Math.abs(H.x - x) + Math.abs(H.z - z) > 0.6 || Math.abs(H.L - L) > 0.4) { // (one that stands does not ask again, one that walks every other picture)
        const y = H.y = groundY(x, z), lim = L * 1.4, at = (u, v) => Math.max(-lim, Math.min(lim, groundY(x + u * L, z + v * L) - y));
        H.x = x; H.z = z; H.L = L; H.a = at(-1, -1); H.b = at(1, -1); H.c = at(-1, 1); H.d = at(1, 1); H.e = at(-1, 0); H.f = at(1, 0); H.g = at(0, -1); H.h = at(0, 1);
      }
      if (n >= cap) { cap = Math.ceil(cap * 1.7); const b = new Float32Array(cap * N); b.set(a); a = b; room(); }
      const o = n++ * N;
      a[o] = x; a[o + 1] = H.y; a[o + 2] = z; a[o + 3] = L; a[o + 4] = H.a; a[o + 5] = H.b; a[o + 6] = H.c; a[o + 7] = H.d;
      a[o + 8] = col[0]; a[o + 9] = col[1]; a[o + 10] = col[2]; a[o + 11] = k; a[o + 12] = H.seed; a[o + 13] = glow; a[o + 14] = feet; a[o + 15] = throng; a[o + 16] = H.e; a[o + 17] = H.f; a[o + 18] = H.g; a[o + 19] = H.h;
    },
    end() { g.instanceCount = n; mesh.visible = n > 0; if (n) { buf.clearUpdateRanges(); buf.addUpdateRange(0, n * N); buf.needsUpdate = true; } }
  };
}
