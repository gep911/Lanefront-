// Empires Front 3D view: the shade of what flies, on the ground right below it (2026-12-27, the critics: "with ground shadows", "cast shadows on the snow", "airship looks pasted on"). Under clouds, at dusk and at
// night nothing threw a shadow there, and in the morning the sun's lay far outside the picture: nobody could tell over which place a craft flew, or how high. Now its own outline lies there, wings, tail and hull,
// turned as it is turned: dark and sharp under what flies low, wider, softer and fainter the higher it is. Seen from above, as a player does, a small worn ring in its side's colour marks the spot below it.
// One draw for all of them, laid on the ground as the rings are (rings.js). The outlines are drawn once a model, from its own triangles, into one small page: how far a spot is inside or outside its edge.
//   begin(pitch)   put(geo, x, z, up, yaw, s, col, k)   end()       pitch: the camera's, geo: the model, up: how high it flies over the ground, s: its scale, k: how strong
import * as THREE from 'three/webgpu';
import { Fn, If, abs, attribute, cameraPosition, ceil, clamp, float, floor, fwidth, ivec2, length, max, min, mix, mod, mx_noise_float, normalLocal, positionGeometry, positionWorld, smoothstep, texture, uniform, varying, varyingProperty, vec2, vec3, vec4 } from 'three/tsl';
import { LitMaterial, laid } from './light.js';
import { U } from './rig.js';

const CELL = 64, NX = 8, NY = 4, K = 16, F = 16, EDGE = 13; // (the page: 8 x 4 outlines of 64 px; the sheet's squares a side; floats a copy; px of the page from an edge to where its distance ends)

// o: { high: the ground's heights (sward.js), from: where their first point lies [x, z], cell: px from one to the next, y(x, z): the ground's height at a place }
export function createUnderwing(scene, o) {
  let cap = 48, n = 0, a = new Float32Array(cap * F), buf = null, used = 1;
  const page = new Uint8Array(CELL * NX * CELL * NY), tex = new THREE.DataTexture(page, CELL * NX, CELL * NY, THREE.RedFormat); tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
  // an outline (1 inside) -> how far each spot of its cell is from the edge, 128 on it
  function store(i, on) {
    const N = CELL, far = v => { const d = new Float32Array(N * N), q = 1e6, row = new Float32Array(N); for (let k = 0; k < N * N; k++) d[k] = on[k] === v ? 0 : q; // (Felzenszwalb's two passes, the plain way: 64 px a row)
      for (const [s, t] of [[1, N], [N, 1]]) for (let r = 0; r < N; r++) { for (let x = 0; x < N; x++) { let m = q; for (let y = Math.max(0, x - 20); y <= Math.min(N - 1, x + 20); y++) m = Math.min(m, d[r * t + y * s] + (x - y) * (x - y)); row[x] = m; } for (let x = 0; x < N; x++) d[r * t + x * s] = row[x]; }
      return d; }, out = far(1), inn = far(0), ox = (i % NX) * N, oy = Math.floor(i / NX) * N;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const k = y * N + x, v = Math.sqrt(inn[k]) - Math.sqrt(out[k]); page[(oy + y) * N * NX + ox + x] = Math.max(0, Math.min(255, Math.round(128 + v / EDGE * 127))); } tex.needsUpdate = true;
  }
  const inside = (on, px, py) => { const x = Math.floor(px), y = Math.floor(py); if (x >= 0 && y >= 0 && x < CELL && y < CELL) on[y * CELL + x] = 1; };
  { const on = new Uint8Array(CELL * CELL); for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) { const u = (x + 0.5) / CELL * 2 - 1, v = Math.abs((y + 0.5) / CELL * 2 - 1), w = 0.02 + 0.13 * (1 - v / 0.66); if (Math.hypot(u / 0.42, v / 0.085) < 1 || (v < 0.66 && Math.abs(u - 0.08 + v * 0.2) < w)) on[y * CELL + x] = 1; } store(0, on); } // (a beast on the wing)
  // its own: x ahead across the cell, z up it; half: how many px of the model a cell reaches from its middle
  const known = new WeakMap(), BEAST = { i: 0, half: 0 };
  function outline(geo) {
    let o = known.get(geo); if (o) return o; if (used >= NX * NY || !geo.attributes.position || !geo.index) return BEAST;
    const P = geo.attributes.position.array, I = geo.index.array; let R = 1; for (let i = 0; i < P.length; i += 3) R = Math.max(R, Math.abs(P[i]), Math.abs(P[i + 2])); const half = R * 1.5, on = new Uint8Array(CELL * CELL), q = CELL / 2 / half;
    for (let t = 0; t < I.length; t += 3) { // (every triangle, seen from above)
      const [i, j, k] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3], ax = P[i] * q + CELL / 2, ay = P[i + 2] * q + CELL / 2, bx = P[j] * q + CELL / 2, by = P[j + 2] * q + CELL / 2, cx = P[k] * q + CELL / 2, cy = P[k + 2] * q + CELL / 2;
      inside(on, ax, ay); inside(on, (ax + bx) / 2, (ay + by) / 2); inside(on, (ax + bx + cx) / 3, (ay + by + cy) / 3); const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy); if (Math.abs(den) < 1e-3) continue;
      for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); y <= Math.min(CELL - 1, Math.max(ay, by, cy)); y++) for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx))); x <= Math.min(CELL - 1, Math.max(ax, bx, cx)); x++) {
        const u = ((by - cy) * (x + 0.5 - cx) + (cx - bx) * (y + 0.5 - cy)) / den, v = ((cy - ay) * (x + 0.5 - cx) + (ax - cx) * (y + 0.5 - cy)) / den; if (u >= 0 && v >= 0 && u + v <= 1) on[y * CELL + x] = 1;
      }
    }
    known.set(geo, o = { i: used++, half }); store(o.i, on); return o;
  }

  // the sheet's corners lie on the ground's own, so that no fold of it hides a piece of the shade
  const g = new THREE.InstancedBufferGeometry(), P = [], N = [], I = [], W = K + 1;
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) { P.push(i, 0, j); N.push(0, 1, 0); }
  for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) { const c = j * W + i; I.push(c, c + W, c + 1, c + 1, c + W, c + W + 1); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setIndex(I);
  const KEYS = ['uA', 'uB', 'uC', 'uD'];
  const room = () => { buf = new THREE.InstancedInterleavedBuffer(a, F); buf.setUsage(THREE.StreamDrawUsage); KEYS.forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(buf, 4, i * 4))); };
  room(); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);

  // A: its middle, half the sheet · B: which way it looks (cos, sin), which outline, how soft · C: its side's colour, how dark · D: the ring's strength, its radius and half its width (1: the sheet's half)
  const [A, B, C, D] = KEYS.map(k => attribute(k, 'vec4')), size = uniform(new THREE.Vector2(2, 2)), from1 = uniform(0) /* seen from above: 1 */, from = vec2(...o.from), cell = o.cell, q = varyingProperty('vec2', 'vUnP'), m = laid(new LitMaterial({ roughness: 0.95, metalness: 0 })); m.name = 'underwing'; m.quiet = 0; m.drinks = 0.5; m.polygonOffsetFactor = -4; m.polygonOffsetUnits = -28;
  m.positionNode = Fn(() => {
    const step = ceil(A.w.mul(2).add(cell).div(cell * K)).max(1).toVar(), mid = A.xz.sub(from).toVar(), lo = floor(mid.sub(A.w).div(cell)).toVar(), hi = ceil(mid.add(A.w).div(cell)).toVar(), last = size.sub(1).toVar();
    const c = clamp(min(lo.add(positionGeometry.xz.mul(step)), hi), vec2(0), last).toVar(), H = (x, y) => texture(o.high).load(ivec2(clamp(c.add(vec2(x, y)), vec2(0), last))).r, h = H(0, 0).toVar();
    If(step.greaterThan(1.5), () => { h.assign(max(max(max(h, H(1, 0)), max(H(-1, 0), H(0, 1))), max(max(H(0, -1), H(1, 1)), max(H(-1, 1), max(H(1, -1), H(-1, -1)))))); }); // (a great one's corners lie two points apart: over the highest of those between)
    const w = c.mul(cell).add(from).toVar(); q.assign(w.sub(A.xz).div(A.w)); normalLocal.assign(vec3(0, 1, 0)); return vec3(w.x, h.add(0.25), w.y);
  })();
  // (the sheet's own place, turned as the craft is: x ahead, z across)
  const lies = varying(B, 'vUnA'), col = varying(C, 'vUnC'), eye = cameraPosition.sub(A.xyz), rim = varying(vec4(D.xyz, from1.mul(max(smoothstep(170, 330, length(eye)), U.read))), 'vUnR'); // (the ring is for whoever commands from above: a low camera sees none)
  const seen = Fn(() => {
    const p = vec2(q.x.mul(lies.x).sub(q.y.mul(lies.y)), q.x.mul(lies.y).add(q.y.mul(lies.x))).toVar(), r = length(p).toVar(), aa = fwidth(r).toVar(), n1 = mx_noise_float(positionWorld.xz.mul(0.42)).toVar(), n2 = mx_noise_float(positionWorld.xz.mul(1.2)).toVar(), i = lies.z.add(0.5).floor().toVar(), inn = float(0.5 / CELL);
    const u = clamp(p.mul(0.71).add(0.5), inn, float(1).sub(inn)), cell = vec2(mod(i, NX), i.div(NX).floor()), d = texture(tex, cell.add(u).div(vec2(NX, NY))).r.toVar(), soft = lies.w; // (the sheet reaches as far as the cell's circle, turned any way)
    const dark = smoothstep(float(0.5).sub(soft), float(0.5).add(soft.mul(0.8)), d.add(n1.mul(0.03)).add(n2.mul(0.015))).mul(smoothstep(1, 0.86, r)).mul(col.w).toVar();
    const half = rim.z, off = abs(r.sub(rim.y)), line = smoothstep(half.add(aa.mul(0.9)), max(half.sub(aa.mul(0.6)), 0), off).mul(clamp(half.div(aa).mul(1.7), 0.4, 1)), worn = smoothstep(-0.5, 0.25, n2.add(n1.mul(0.6))).mul(0.55).add(0.45);
    const ring = line.mul(worn).mul(rim.x).mul(rim.w).mul(0.5).toVar(), al = ring.add(dark.mul(ring.oneMinus())).toVar(); return vec3(ring.div(max(al, 1e-4)), al, ring);
  })().toVar();
  m.colorNode = mix(vec3(0.006, 0.006, 0.007), col.xyz.mul(1.25).add(0.02), seen.x); m.opacityNode = seen.y; m.emissiveNode = col.xyz.mul(seen.x).mul(0.3); // (the ring has to be found in the shade and at night)
  const mesh = new THREE.Mesh(g, m); mesh.name = 'underwing'; mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true; mesh.renderOrder = 3.1; mesh.visible = false; scene.add(mesh);

  return {
    mesh, outline,
    begin(pitch = 1) { n = 0; const v = Math.max(0, Math.min(1, (pitch - 0.62) / 0.14)); from1.value = v * v * (3 - 2 * v); size.value.set(o.high.image.width, o.high.image.height); },
    // geo: the model's own (its outline), or null: a beast on the wing, size: its half width
    put(geo, x, z, up, yaw, s, col, k, ring = 1, size0 = 12) {
      const f = geo ? outline(geo) : BEAST, reach = (f.half || size0 * 1.5) * s, high = Math.max(0, Math.min(1, up / 130)), L = reach * 1.42 * (1 + 0.16 * high);
      if (n >= cap) { cap = Math.ceil(cap * 1.7); const b = new Float32Array(cap * F); b.set(a); a = b; room(); }
      const e = n++ * F; a[e] = x; a[e + 1] = o.y(x, z); a[e + 2] = z; a[e + 3] = L; a[e + 4] = Math.cos(yaw); a[e + 5] = Math.sin(yaw); a[e + 6] = f.i; a[e + 7] = 0.055 + 0.1 * high; a[e + 8] = col[0]; a[e + 9] = col[1]; a[e + 10] = col[2]; a[e + 11] = k * (0.97 - 0.15 * high);
      a[e + 12] = ring; a[e + 13] = Math.min(0.5, (6 + reach * 0.11) / L); a[e + 14] = 0.5 / L;
    },
    end() { g.instanceCount = n; mesh.visible = n > 0; if (n) { buf.clearUpdateRanges(); buf.addUpdateRange(0, n * F); buf.needsUpdate = true; } }
  };
}
