// Lanefront "next" renderer: the wind you can see: fine, pale lines that swoop along with it, as an artist draws wind (GEP
// 2026-12-23, with two pictures: "thinner and more spread out"). A line runs a gently bending course over the ground and never closes a
// loop (a curl stood in the picture like a piece of wire); only a stretch of it shows at a time, tapering to nothing at both ends, and
// one to three hairlines part from it and come back. storm.js says where the wind blows; this file only draws.
// In fair weather they are a hint: half as many, half as bright, soft, running out to nothing at both ends
// (`rage`: 0 calm .. 1 a storm overhead, when they are what they were).
// A course is worked out once, when its line is born, and written to its own place in the buffers; the shader does the moving,
// so a line costs nothing on the processor while it flies. Mountains part the wind (`rocksOf`, `past`): a line bends round one, as
// a stream round a stone; it glides over anything lower.
import * as THREE from 'three/webgpu';
import { Fn, attribute, cameraProjectionMatrix, cameraViewMatrix, clamp, exp, max, mix, normalize, pow, sin, smoothstep, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { AIR, mistPlain } from './air.js';
import { frontAt } from './front.js';
import { sightAt } from './rig.js';
import { SUN } from './sky.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const LINES = 160, SEG = 56, ROW = (SEG + 1) * 2;  // strands at a time, pieces in each, vertices in each
const SHOWS = 0.62;                               // how much of a course its line covers, head to tail
const wild = () => Math.min(1, Math.max(0, (SUN.storm.value - 0.25) / 0.35)); // how much of a storm it is
const PALE = vec3(0.74, 0.82, 0.9), DARK = vec3(0.1, 0.13, 0.19); // over dark ground, and round the line over snow

// ---------------------------------------------------------------- mountains in the wind's way (GEP 2026-12-23: "make sure the wind goes around mountains")
// each mountain as an oval or a few (terrain.js: wobbly ellipses in a ridge). Parts that lie close together become one oval round
// them all, so that nothing blows into the notch between two of them; ox, oz: from the map's coordinates to the scene's
const oval = pts => { // the oval that holds these points
  let x = 0, z = 0, a = 0, b = 0, d = 0, u = 1, v = 1, r = 0; const n = pts.length;
  for (const q of pts) { x += q[0] / n; z += q[1] / n; }
  for (const q of pts) { const e = q[0] - x, f = q[1] - z; a += e * e; b += f * f; d += e * f; }
  const rot = 0.5 * Math.atan2(2 * d, a - b), c = Math.cos(rot), s = Math.sin(rot);
  for (const q of pts) { const e = q[0] - x, f = q[1] - z; u += (e * c + f * s) ** 2; v += (f * c - e * s) ** 2; }
  u = Math.sqrt(u / n); v = Math.sqrt(v / n); // (its proportions, then as big as it takes)
  for (const q of pts) { const e = q[0] - x, f = q[1] - z; r = Math.max(r, Math.hypot((e * c + f * s) / u, (f * c - e * s) / v)); }
  return { x, z, c, s, rx: u * r, ry: v * r, far: Math.max(u, v) * r * 3, pts };
};
export function rocksOf(map, ox, oz) {
  const out = [];
  for (const m of (map && map.mtns) || []) {
    const os = (m.parts || []).map(p => {
      const pts = []; for (let i = 0; i < 16; i++) { const t = i / 16 * 6.283, w = 1.08 + (p.a2 || 0) * 0.5, u = Math.cos(t) * p.rx * w, v = Math.sin(t) * p.ry * w, c = Math.cos(p.rot), s = Math.sin(p.rot); pts.push([p.x + u * c - v * s + ox, p.y + u * s + v * c + oz]); }
      return oval(pts);
    });
    for (let again = true; again;) { again = false;
      for (let i = 0; i < os.length && !again; i++) for (let j = i + 1; j < os.length; j++) {
        const o = oval(os[i].pts.concat(os[j].pts)); if (o.rx * o.ry > (os[i].rx * os[i].ry + os[j].rx * os[j].ry) * 1.25) continue;
        os[i] = o; os.splice(j, 1); again = true; break;
      }
    }
    out.push(...os);
  }
  return out;
}
// how the air that would run along (c, s) runs at a spot: past each mountain like a stream past a round stone (the flow round a
// cylinder, squeezed to the mountain's oval), pushed out if it is inside. OUT: the way there, and how far off the nearest
// mountain is (1 at its foot, 3 or more: nothing near)
const OUT = { c: 1, s: 0, q: 9 }, SKIN = 1.06;
export function past(rocks, x, z, c, s) {
  let q = 9;
  for (const m of rocks) {
    const dx = x - m.x, dz = z - m.z; if (Math.abs(dx) > m.far || Math.abs(dz) > m.far) continue;
    const ex = (dx * m.c + dz * m.s) / m.rx, ey = (dz * m.c - dx * m.s) / m.ry, r = Math.hypot(ex, ey); if (r < q) q = r; if (r >= 3) continue;
    const nx = r > 1e-4 ? ex / r : 1, ny = r > 1e-4 ? ey / r : 0; let vx = (c * m.c + s * m.s) / m.rx, vy = (s * m.c - c * m.s) / m.ry;
    const len = Math.hypot(vx, vy), k = (SKIN / Math.max(r, SKIN)) ** 2 * (r < 2 ? 1 : 3 - r), on = vx * nx + vy * ny, side = vx * ny - vy * nx > 0 ? -1 : 1;
    vx = vx * (1 + k) - 2 * k * on * nx; vy = vy * (1 + k) - 2 * k * on * ny;
    if (on < 0 && Math.hypot(vx, vy) < len * 0.3) { vx -= ny * side * len * 0.3; vy += nx * side * len * 0.3; } // (dead ahead of it: to one side)
    if (r < SKIN) { vx += nx * len * (SKIN - r) * 5; vy += ny * len * (SKIN - r) * 5; }
    vx *= m.rx; vy *= m.ry; c = vx * m.c - vy * m.s; s = vx * m.s + vy * m.c; const l = Math.hypot(c, s) || 1; c /= l; s /= l;
  }
  OUT.c = c; OUT.s = s; OUT.q = q; return OUT;
}

// ground(x, z): how high the ground is there; snow(x, z): 1 where it is white; rocks(): the mountains (rocksOf)
export function createWindLines(scene, ground, snow, rocks) {
  const g = new THREE.BufferGeometry(), A = n => { const a = new THREE.BufferAttribute(new Float32Array(LINES * ROW * n), n); a.setUsage(THREE.StreamDrawUsage); return a; };
  const pos = A(3), dir = A(4), run = A(4), look = A(4); // where; which way the course goes there, which edge; how far along, born, lives, strength; half width, snow, first and last bit of the course it uses
  const idx = new Uint16Array(LINES * SEG * 6);
  for (let l = 0, i = 0; l < LINES; l++) for (let s = 0; s < SEG; s++, i += 6) { const v = l * ROW + s * 2; idx.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], i); }
  g.setAttribute('position', pos); g.setAttribute('wDir', dir); g.setAttribute('wRun', run); g.setAttribute('wLook', look); g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  for (let i = 0; i < LINES * ROW; i++) run.setY(i, -1e6); // (none alive yet)
  const now = uniform(0), rage = uniform(0), D = attribute('wDir', 'vec4'), R = attribute('wRun', 'vec4'), K = attribute('wLook', 'vec4');
  // how much of the line shows here now, 0 .. 1: it runs in from the start of its course and out at the end
  const shows = Fn(() => {
    const t = now.sub(R.y).div(R.z), back = t.mul(1 + SHOWS).sub(R.x).div(SHOWS); // (0 at its head, 1 at its tail)
    const live = smoothstep(0, 0.4, back).mul(smoothstep(0.35, 1, back).oneMinus()), u = clamp(R.x.sub(K.z).div(K.w.sub(K.z)), 0, 1);
    return live.mul(pow(max(sin(u.mul(Math.PI)), 0.0001), mix(1.5, 0.55, rage)));
  })();
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }); m.fog = false; m.forceSinglePass = true; // (it thins out in the mist by itself)
  const across = varying(D.w, 'vWindEdge'), at = attribute('position', 'vec3'),
    quiet = mix(0.85, 0.12, smoothstep(0.05, 0.35, frontAt(at.xz))).mul(mix(0.35, 1, sightAt(at))), // (hardly there over a fight, where they read as scratches across it, and fainter over land out of sight)
    k = varying(shows.mul(R.w).mul(mistPlain(at).mul(0.75).oneMinus()).mul(quiet), 'vWindK'), white = varying(K.y, 'vWindSnow');
  m.vertexNode = Fn(() => {
    const p = cameraViewMatrix.mul(vec4(attribute('position', 'vec3'), 1)), t = cameraViewMatrix.mul(vec4(D.xyz, 0)).xy, n = normalize(vec2(t.y.negate(), t.x).add(vec2(1e-5, 0)));
    // its width is a share of the picture's height, whatever the zoom: a fine line close up, still a line from far off
    const w = K.x.mul(p.z.negate()).div(cameraProjectionMatrix.element(1).element(1)).mul(mix(shows.mul(0.92).add(0.06), shows.mul(0.75).add(0.25), rage));
    return cameraProjectionMatrix.mul(vec4(p.xy.add(n.mul(D.w).mul(w)), p.z, 1));
  })();
  const a2 = across.mul(across), core = exp(a2.mul(mix(-4.5, -9, rage))).mul(mix(0.62, 1, rage)).mul(across.abs().oneMinus().mul(3).clamp(0, 1)), soft = exp(a2.mul(-3.2)).sub(0.04).max(0); // a fine bright line in a faint soft one; over snow the soft one is a shadow, so the line still shows
  const halo = soft.mul(mix(0.22, 0.6, white)).mul(mix(0.6, 1, rage));
  m.colorNode = vec4(mix(mix(PALE, DARK, white), PALE, core.mul(mix(1, 0.75, white))).mul(AIR.lit), max(core, halo).mul(k));
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 7; mesh.visible = false; scene.add(mesh);
  const ends = new Float64Array(LINES).fill(-1); // when each strand's time is up
  const X = new Float32Array(SEG + 1), Y = new Float32Array(SEG + 1), Z = new Float32Array(SEG + 1), H = new Float32Array(SEG + 1), W = new Float32Array(SEG + 1), U = new Float32Array(SEG + 1), Q = new Float32Array(SEG + 1); // the course: where, heading, snow, how far along, how far its hairlines may part there
  let next = 0, clock = 0, last = -1;

  function strand(life, a, width, off, u0, u1, late) { // one strand along the course in X, Y, Z: off: how far beside it at its middle
    const l = next; next = (next + 1) % LINES; ends[l] = clock + late + life; last = Math.max(last, ends[l]);
    for (let i = 0, v = l * ROW; i <= SEG; i++, v += 2) {
      const u = U[i], q = off * Math.sin(Math.PI * u) * Q[i], nx = -Math.sin(H[i]), nz = Math.cos(H[i]), p = Math.max(0, i - 1), n = Math.min(SEG, i + 1);
      for (let s = 0; s < 2; s++) {
        pos.setXYZ(v + s, X[i] + nx * q, Y[i] + Math.abs(q) * 0.35, Z[i] + nz * q); dir.setXYZW(v + s, X[n] - X[p], Y[n] - Y[p], Z[n] - Z[p], s ? 1 : -1);
        run.setXYZW(v + s, u, clock + late, life, a); look.setXYZW(v + s, width, W[i], u0, u1);
      }
    }
    for (const b of [pos, dir, run, look]) { b.addUpdateRange(l * ROW * b.itemSize, ROW * b.itemSize); b.needsUpdate = true; }
  }

  function clear() { ends.fill(-1); for (let i = 0; i < LINES * ROW; i++) run.setY(i, -1e6); run.clearUpdateRanges(); run.needsUpdate = true; last = -1; clock = 0; mesh.visible = false; }

  return {
    mesh, clear,
    // a line with its middle at (x, z), heading a (radians), its course long world px, for life seconds; o: { k strength, high over the ground }
    add(x, z, a, long, life, o = {}) {
      const w = wild(); if (Math.random() > 0.62 + 0.38 * w) return; // (its place stays empty)
      const R = rocks(), bend = rnd(0.22, 0.5) * (Math.random() < 0.5 ? -1 : 1), waves = rnd(0.75, 1.2), at = rnd(0, 0.35), high = o.high || 14, rise = rnd(0.3, 1.3);
      for (let i = 0; i <= SEG; i++) U[i] = i / SEG;
      // the way it takes from its middle, forward and back: gently bending, round the mountains
      const mid = SEG / 2; let near = false;
      for (const d of [1, -1]) for (let i = mid, px = x, pz = z; i >= 0 && i <= SEG; i += d) {
        const u = U[i], h = a + bend * Math.sin((u * waves + at) * 6.283);
        if (i !== mid) { const step = (u - U[i - d]) * long; px += Math.cos(H[i - d]) * step; pz += Math.sin(H[i - d]) * step; }
        const v = past(R, px, pz, Math.cos(h) * d, Math.sin(h) * d); X[i] = px; Z[i] = pz; H[i] = Math.atan2(v.s * d, v.c * d); if (v.q < 1.7) near = true; // (backwards it is still pushed out, not in)
        Q[i] = Math.min(1, Math.max(0.15, (v.q - 1) * 1.4)); // (its hairlines close up past a mountain)
      }
      if (near) { // no sharp turn where it meets one: smoothed, and the odd line that still has one is left out
        for (let n = 0; n < 5; n++) for (let i = 1, wx = X[0], wz = Z[0]; i < SEG; i++) { const ax = X[i], az = Z[i]; X[i] = (wx + ax * 2 + X[i + 1]) / 4; Z[i] = (wz + az * 2 + Z[i + 1]) / 4; wx = ax; wz = az; }
        for (let i = 1; i < SEG; i++) { const ax = X[i] - X[i - 1], az = Z[i] - Z[i - 1], bx = X[i + 1] - X[i], bz = Z[i + 1] - Z[i]; if (ax * bx + az * bz < 0.8 * Math.hypot(ax, az) * Math.hypot(bx, bz)) return; }
        for (let i = 0; i <= SEG; i++) { const p = Math.max(0, i - 1), n = Math.min(SEG, i + 1); H[i] = Math.atan2(Z[n] - Z[p], X[n] - X[p]); }
      }
      let y = ground(X[0], Z[0]);
      for (let i = 0; i <= SEG; i++) {
        const g = ground(X[i], Z[i]); if (i) y += (g - y) * Math.min(1, (U[i] - U[i - 1]) * 12.3);
        Y[i] = Math.max(y, g - high * 0.6) + high * (1 + rise * Math.sin(Math.PI * U[i])); W[i] = snow(X[i], Z[i]); // (glides over bumps)
      }
      const k = (o.k || 1) * (0.56 + 0.44 * w), n = w > 0.5 || Math.random() < 0.3 ? 1 + (Math.random() * 3 | 0) : Math.random() * 2 | 0; let side = Math.random() < 0.5 ? -1 : 1;
      strand(life, 0.78 * k, 0.0075, 0, 0, 1, 0);
      for (let i = 0; i < n; i++, side = -side) { const u0 = rnd(0, 0.2); strand(life * rnd(0.95, 1.1), rnd(0.44, 0.64) * k, 0.0045, side * long * (0.02 + 0.018 * i + rnd(0, 0.016)), u0, rnd(0.75, 1), rnd(0.03, 0.2)); }
    },
    step(dt) { clock += dt; if (clock > 1800 && clock > last) clear(); now.value = clock; rage.value = wild(); mesh.visible = clock < last; }, // (starts over now and then: the shader's numbers are short)
    get live() { let n = 0; for (const e of ends) if (e > clock) n++; return n; }
  };
}
