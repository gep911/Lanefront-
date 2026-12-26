// Lanefront "next" renderer: the Aegis veil, drawn as a dome of glowing glass tiles.
// The dome is an icosphere cut at the ground whose triangles know the three tiles they lie between, so the fragment finds its
// tile (a hexagon; twelve on a whole sphere are pentagons), how far it is from the tile's edge and where the tile's middle is.
// What the player reads off it: how charged the veil is (a drained veil has gaps: tiles go out one by one and come back as it
// recharges), where it was just hit (the tiles there flare white and a wave of lit tiles runs out from the spot) and that it
// broke (every tile flares red and drops out). Clear in the middle, brighter at its rim, a bright line where it meets the ground.
import * as THREE from 'three/webgpu';
import { attribute, uniform, vec3, vec4, float, int, ivec2, positionGeometry, normalWorld, positionWorld, cameraPosition, cameraViewMatrix, cameraProjectionMatrix, normalize, dot, abs, pow, max, min, sin, mix, smoothstep, step, clamp, length, select, fract, fwidth, textureLoad, varying, Fn, If, Loop } from 'three/tsl';
import { behind } from './frame.js';

const HITS = 8, LIFE = 1.1; // hits a dome shows at once; seconds each is seen
const COL = { line: '#7cc8ff', tile: '#3f9dff', hot: '#d2efff', broke: '#ff5a34', brokeHot: '#ffd9a8' };
const NEAR = [120, 380]; // how far from the eye the glass is gone, and whole (a wide dome: half its radius, and twice it; a small one that a unit carries: no further than its own size)
const rnd = (a, b) => a + Math.random() * (b - a);

// the dome (radius 1): detail = tiles along an edge of the icosahedron, low: how far under its middle it is cut (0: at the middle, a
// half sphere). Every triangle's corner carries which corner it is (tB) and, on all three corners alike, the middles of its three
// tiles (tP, tQ, tR; w: the tile's own random number)
const geos = new Map();
function domeGeometry(detail, low = 0) {
  const key = detail + ':' + low.toFixed(3); let g = geos.get(key); if (g) return g;
  const src = new THREE.IcosahedronGeometry(1, detail - 1), p = src.attributes.position, out = [], n = p.count / 3, seed = new Map();
  src.rotateZ(0.553574); // a tile's middle at the very top
  const own = v => { const k = v.map(c => Math.round(c * 500)).join(); if (!seed.has(k)) seed.set(k, Math.random()); return seed.get(k); };
  for (let t = 0; t < n; t++) {
    const c = [0, 1, 2].map(i => [p.getX(t * 3 + i), p.getY(t * 3 + i), p.getZ(t * 3 + i)]);
    if (Math.max(c[0][1], c[1][1], c[2][1]) < -low - 0.06) continue; // under the ground (a little of it stays, for ground that falls away)
    out.push(c);
  }
  const m = out.length * 3, pos = new Float32Array(m * 3), B = new Float32Array(m * 3), T = [0, 1, 2].map(() => new Float32Array(m * 4));
  out.forEach((c, t) => {
    for (let i = 0; i < 3; i++) {
      const j = t * 3 + i; pos.set(c[i], j * 3); B[j * 3 + i] = 1;
      for (let q = 0; q < 3; q++) { T[q].set(c[q], j * 4); T[q][j * 4 + 3] = own(c[q]); }
    }
  });
  g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('tB', new THREE.BufferAttribute(B, 3)); ['tP', 'tQ', 'tR'].forEach((k, i) => g.setAttribute(k, new THREE.BufferAttribute(T[i], 4)));
  src.dispose(); geos.set(key, g); return g;
}

// All domes of one shape are one draw (an Age 5 battle has sixty, one round each Cathedral colossus). What a dome is and does comes with
// its copy: A: its middle, charge · B: radius, height, how far under its middle it is cut, is it on · C: its clock, how much it
// flares, broken, how many hits it shows · D: how near the glass is gone, and whole, its row in `hits`, how thin it is drawn.
// hits: a row a dome, two texels a hit: where on its unit sphere, how long ago; how far the wave runs, how bright, red (0..1)
const WIDE = HITS * 2, OUT = 16;
function domeMaterial(hits) {
  const A = attribute('vA', 'vec4'), B = attribute('vB', 'vec4'), C = attribute('vC', 'vec4'), D = attribute('vD', 'vec4');
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }); m.forceSinglePass = true; m.fog = false; m.toneMapped = false;
  const col = k => { const c = new THREE.Color(COL[k]); return vec3(c.r, c.g, c.b); };
  const size = vec3(B.x, B.y, B.x), at = positionGeometry.mul(size).add(A.xyz), eye = cameraPosition.sub(at), seen = cameraViewMatrix.mul(vec4(at, 1));
  m.vertexNode = cameraProjectionMatrix.mul(seen);
  // What a tile does is the same all over it, so it is worked out at the triangle's corners, for each of the three tiles that the
  // triangle lies between: is it lit (each goes out at its own share of the charge), its slow shimmer, how a hit lights it, how red
  const tile = (key, name) => varying(Fn(() => {
    const T = attribute(key, 'vec4'), lit = smoothstep(T.w.mul(0.92).sub(0.06), T.w.mul(0.92).add(0.04), A.w).mul(B.w);
    const wave = sin(dot(T.xyz, vec3(5.1, 3.7, 4.3)).add(T.w.mul(3)).add(C.x.mul(1.3))).mul(0.5).add(0.5), hot = float(0).toVar(), red = float(0).toVar();
    // the hits: tiles near the spot flare, and a ring of lit tiles runs out from it
    Loop({ start: int(0), end: int(C.w.add(0.5)), type: 'int', condition: '<' }, ({ i }) => {
      const row = int(D.z.add(0.5)), h = textureLoad(hits, ivec2(i.mul(2), row)), k = textureLoad(hits, ivec2(i.mul(2).add(1), row));
      const d = length(T.xyz.sub(h.xyz).mul(size)), fade = float(1).sub(h.w.div(LIFE)).max(0), r = k.x.mul(float(1).sub(pow(fade, 2.2)));
      const ring = float(1).sub(smoothstep(0, k.x.mul(0.16).add(5), abs(d.sub(r)))).mul(fade), core = float(1).sub(smoothstep(k.x.mul(0.1), k.x.mul(0.42).add(4), d)).mul(fade.mul(fade));
      const v = ring.mul(0.75).add(core.mul(1.3)).mul(k.y); hot.addAssign(v); red.addAssign(v.mul(k.z));
    });
    return vec4(lit, wave, hot.min(1.6).mul(D.w.mul(0.6).add(0.4)), red.div(hot.max(0.001)));
  })(), name);
  const P = tile('tP', 'vVeilP'), Q = tile('tQ', 'vVeilQ'), R = tile('tR', 'vVeilR'), W = vec3(attribute('tP', 'vec4').w, attribute('tQ', 'vec4').w, attribute('tR', 'vec4').w), Y = vec3(attribute('tP', 'vec4').y, attribute('tQ', 'vec4').y, attribute('tR', 'vec4').y);
  const flares = varying(W.mul(0.6).add(0.4).mul(C.y), 'vVeilF'); // (it breaks, or comes back whole)
  const climb = fract(C.x.mul(0.16)).mul(B.z.add(1.5)).sub(B.z.add(0.2)), bands = varying(vec3(1).sub(smoothstep(vec3(0), vec3(0.07), abs(Y.sub(climb)))), 'vVeilB'); // one band of light climbs the dome every few seconds
  const corner = varying(vec4(attribute('tB', 'vec3'), seen.z.negate()), 'vVeilC');
  // glass right in front of the eye clears: zoomed in on a base under a wide veil, the eye is close to the dome or under it
  const glassy = varying(vec4(dot(normalize(positionGeometry.div(size)), normalize(eye)), smoothstep(D.x, D.y, length(eye)).mul(D.w), B.w, C.z), 'vVeilG');
  m.colorNode = Fn(() => {
    const b = corner.xyz, b1 = max(b.x, max(b.y, b.z)), b3 = min(b.x, min(b.y, b.z)), b2 = float(1).sub(b1).sub(b3), edge = b1.sub(b2); // 0 on the line between two tiles, 1 in a tile's middle
    const mine = (p, q, r) => select(b.x.greaterThanEqual(b1), p, select(b.y.greaterThanEqual(b1), q, r)), T = mine(P, Q, R).toVar(), flare = mine(flares.x, flares.y, flares.z), band = mine(bands.x, bands.y, bands.z);
    const w = fwidth(edge).max(0.001), far = smoothstep(0.12, 0.5, w); // (from afar the lines are thinner than a pixel: an even haze instead)
    const line = mix(float(1).sub(smoothstep(float(0.07), float(0.07).add(w.mul(1.5)), edge)), 0.22, far), inner = smoothstep(0.02, 0.5, edge);
    const glass = pow(float(1).sub(abs(glassy.x)).max(0), 2.2); // the rim: how far the glass turns away from the eye
    const hot = T.z, isRed = clamp(T.w.add(glassy.w), 0, 1);
    const foot = float(1).sub(smoothstep(0, 5, behind().sub(corner.w))).mul(glassy.z).mul(glassy.y); // where it meets the ground, or whatever stands in it
    const a = T.x.mul(glassy.y).mul(line.mul(glass.mul(0.6).add(0.10)).add(inner.mul(T.y.mul(0.05).add(0.02).add(glass.mul(0.30)))).add(band.mul(0.10)))
      .add(hot.mul(line.mul(0.45).add(inner.mul(0.55)))).add(flare.mul(line.mul(0.5).add(0.4))).add(foot.mul(0.55));
    const base = mix(col('tile'), col('line'), line.max(glass)), c0 = mix(base, col('broke'), isRed), c1 = mix(col('hot'), col('brokeHot'), isRed);
    return vec4(mix(c0, c1, clamp(hot.mul(0.75).add(foot.mul(0.5)).add(flare.mul(0.35)), 0, 1)).mul(hot.mul(0.35).add(1)), clamp(a, 0, 0.84));
  })();
  return m;
}

// parent: where the domes hang; height: how tall a dome is for its radius (one that a unit carries is a globe round its middle)
export function createVeils(parent, height = 0.75) {
  const domes = new Map(), shapes = new Map(), FR = new THREE.Frustum(), BALL = new THREE.Sphere();
  const table = n => { const t = new THREE.DataTexture(new Float32Array(WIDE * n * 4), WIDE, n, THREE.RGBAFormat, THREE.FloatType); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; };
  let hits = table(32), mat = null;
  // a shape's one mesh, with room for `cap` domes
  function room(s, cap) {
    const g = new THREE.InstancedBufferGeometry(), buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * OUT), OUT); buf.setUsage(THREE.StreamDrawUsage);
    for (const k of ['position', 'tB', 'tP', 'tQ', 'tR']) g.setAttribute(k, s.src.attributes[k]);
    ['vA', 'vB', 'vC', 'vD'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(buf, 4, i * 4)));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); g.instanceCount = 0; s.buf = buf; s.cap = cap;
    if (s.mesh) { const old = s.mesh.geometry; s.mesh.geometry = g; old.dispose(); return; }
    s.mesh = new THREE.Mesh(g, mat || (mat = domeMaterial(hits))); s.mesh.name = 'veils'; s.mesh.frustumCulled = false; s.mesh.renderOrder = 8; s.mesh.visible = false; parent.add(s.mesh);
  }
  const shape = (detail, low) => { const src = domeGeometry(detail, low); let s = shapes.get(src); if (!s) { s = { src, list: [] }; room(s, 16); shapes.set(src, s); } return s; };
  const make = (id, x, z, R, H, mid) => {
    const near = mid ? [Math.min(NEAR[0], R), Math.min(NEAR[1], R * 2)] : [Math.max(NEAR[0], R / 2), Math.max(NEAR[1], R * 2)], hit = new Float32Array(HITS * 8); for (let j = 3; j < hit.length; j += 8) hit[j] = 9;
    const d = { shape: shape(R > 300 ? 20 : R > 140 ? 12 : 8, mid / H), x, y: mid, z, R, H, mid, near, hit, live: 0, flare: 0, broke: 0, charge: -1, to: 0, t: Math.random() * 20, seen: 0, far: 0 }; domes.set(id, d); return d;
  };
  // the barriers round units: small bubbles of light, one draw for all of them
  const CAP = 240, crowd = uniform(1), bm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false }); bm.fog = false; bm.toneMapped = false;
  const bubbles = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 3), bm, CAP); bubbles.instanceMatrix.setUsage(THREE.StreamDrawUsage); bubbles.setColorAt(0, new THREE.Color(1, 1, 1));
  bubbles.count = 0; bubbles.visible = false; bubbles.frustumCulled = false; bubbles.renderOrder = 8; parent.add(bubbles);
  bm.colorNode = Fn(() => {
    const n = normalize(normalWorld), rim = float(1).sub(abs(dot(n, normalize(cameraPosition.sub(positionWorld)))));
    const shine = smoothstep(0.972, 0.984, dot(n, normalize(vec3(-0.45, 0.8, 0.4)))); // (a cartoon's glint on glass)
    return vec4(vec3(1).add(shine.mul(0.8)), smoothstep(0.35, 0.95, rim).mul(0.5).add(smoothstep(0.72, 0.8, rim).mul(0.2)).add(0.06).add(shine.mul(0.5)).mul(crowd));
  })();
  const M4 = new THREE.Matrix4(), CC = new THREE.Color(), GOLD = new THREE.Color('#ffd873'), BLUE = new THREE.Color('#6fc2ff');
  let frame = 0, nb = 0;
  const _v = new THREE.Vector3();
  return {
    get: id => domes.get(id),
    begin() { frame++; nb = 0; },
    // a barrier round a unit: its middle, radius, how much of it is left (0..1), gold or blue
    bubble(x, y, z, r, k, gold = false) {
      if (nb >= CAP || !(k > 0)) return;
      const s = r * (0.8 + 0.2 * k); M4.makeScale(s, s, s).setPosition(x, y, z); bubbles.setMatrixAt(nb, M4); bubbles.setColorAt(nb++, CC.copy(gold ? GOLD : BLUE).multiplyScalar(0.45 + 0.55 * k));
    },
    // a veil this frame: its middle on the map, radius, charge 0..1; one that a unit carries: how high its middle is over the ground it
    // walks on, and that ground
    put(id, x, z, R, charge, mid = 0, y = 0) {
      const d = domes.get(id) || make(id, x, z, R, mid ? R : R * height, mid); d.seen = frame;
      if (d.charge < 0) d.charge = charge; else if (mid && charge - d.to > 0.2) { d.flare = Math.max(d.flare, 0.5); d.broke = 0; } // (whole again at once: it lights up, blue)
      d.to = charge; d.x = x; d.y = y + mid; d.z = z;
    },
    // camera: only the domes in its picture are drawn, the far ones first
    end(dt, camera) {
      let rows = 0; for (const s of shapes.values()) s.list.length = 0;
      if (camera) FR.setFromProjectionMatrix(M4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
      for (const [id, d] of domes) {
        if (d.seen !== frame) { domes.delete(id); continue; }
        d.t += dt; d.flare = Math.max(0, d.flare - dt * 1.7);
        d.charge += (d.to - d.charge) * Math.min(1, dt * 6); if (d.to <= 0 && d.charge < 0.02) d.charge = 0;
        d.broke = d.to > 0 ? Math.max(0, d.broke - dt * 2) : d.broke; // (red until it comes back)
        d.live = 0; for (let j = 3; j < HITS * 8; j += 8) if ((d.hit[j] += dt) < LIFE) d.live++;
        if (!(d.charge > 0 || d.flare > 0 || d.live)) continue;
        if (camera) { BALL.center.set(d.x, d.y, d.z); BALL.radius = Math.max(d.R, d.H) * 1.05 + 10; if (!FR.intersectsSphere(BALL)) continue; d.far = BALL.center.distanceToSquared(camera.position); }
        d.shape.list.push(d); if (d.live) rows++;
      }
      if (rows > hits.image.height) { hits.image = { data: new Float32Array(WIDE * 4 * rows * 2), width: WIDE, height: rows * 2 }; hits.dispose(); }
      const T = hits.image.data; let row = 0;
      for (const s of shapes.values()) {
        const L = s.list, n = L.length; if (n > s.cap) room(s, n * 2);
        s.mesh.visible = n > 0; s.mesh.geometry.instanceCount = n; if (!n) continue;
        if (n > 1) L.sort((p, q) => q.far - p.far);
        const a = s.buf.array, thin = 1 / (1 + 0.07 * Math.max(0, n - 2)); // (the more of them are in the picture, the fainter each: a crowd of globes would hide the battle)
        for (let i = 0, o = 0; i < n; i++, o += OUT) {
          const d = L[i];
          a[o] = d.x; a[o + 1] = d.y; a[o + 2] = d.z; a[o + 3] = d.charge * 1.04; a[o + 4] = d.R; a[o + 5] = d.H; a[o + 6] = d.mid / d.H; a[o + 7] = d.charge > 0 ? 1 : 0;
          a[o + 8] = d.t; a[o + 9] = d.flare * d.flare; a[o + 10] = d.broke; a[o + 11] = d.live; a[o + 12] = d.near[0]; a[o + 13] = d.near[1]; a[o + 14] = row; a[o + 15] = d.mid ? thin : 1;
          if (d.live) { let w = row++ * WIDE * 4; for (let j = 0; j < HITS * 8; j += 8) if (d.hit[j + 3] < LIFE) { for (let e = 0; e < 8; e++) T[w + e] = d.hit[j + e]; w += 8; } }
        }
        s.buf.clearUpdateRanges(); s.buf.addUpdateRange(0, n * OUT); s.buf.needsUpdate = true;
      }
      if (row) hits.needsUpdate = true;
      bubbles.count = nb; bubbles.visible = nb > 0; crowd.value = 1 / (1 + 0.03 * Math.max(0, nb - 5));
      if (nb) for (const [b, k] of [[bubbles.instanceMatrix, 16], [bubbles.instanceColor, 3]]) { b.clearUpdateRanges(); b.addUpdateRange(0, nb * k); b.needsUpdate = true; }
    },
    // something ended on the dome at (x, y, z) in the world: power 0.2 (a bullet) .. 1 (a shell) .. 3 (a missile)
    hit(id, x, y, z, power = 1, red = false) {
      const d = domes.get(id); if (!d) return null;
      const n = _v.set((x - d.x) / d.R, Math.max(-d.mid, y - d.y) / d.H, (z - d.z) / d.R).normalize(), h = d.hit;
      // bullets give way to shells: a small hit takes the oldest place only when no old one is free
      let i = 0, best = -1; for (let j = 0; j < HITS * 8; j += 8) { const v = h[j + 3] >= LIFE ? 9 : h[j + 3] / (0.2 + h[j + 5]); if (v > best) { best = v; i = j; } }
      if (best < 0.35 && power < 0.5) return n;
      h[i] = n.x; h[i + 1] = n.y; h[i + 2] = n.z; h[i + 3] = 0; h[i + 4] = Math.min(d.R * 1.5, 16 + 46 * Math.sqrt(power)); h[i + 5] = Math.min(1.5, 0.45 + 0.55 * power); h[i + 6] = red ? 1 : 0;
      return n;
    },
    // the whole dome lights up (red: it broke)
    flare(id, k = 1, red = false) { const d = domes.get(id); if (!d) return; d.flare = Math.max(d.flare, k); if (red) d.broke = 1; },
    // a spot on the dome (world), for shards and sparks: random, or over (x, z)
    spot(id, x = null, z = null) {
      const d = domes.get(id); if (!d) return null;
      if (x != null) { const q = ((x - d.x) ** 2 + (z - d.z) ** 2) / (d.R * d.R); return [x, d.y + d.H * Math.sqrt(Math.max(0, 1 - q)), z]; }
      const a = rnd(0, 6.283), s = rnd(-d.mid / d.H, 1), r = Math.sqrt(1 - s * s); return [d.x + Math.cos(a) * r * d.R, d.y + s * d.H, d.z + Math.sin(a) * r * d.R];
    },
    clear() { domes.clear(); for (const s of shapes.values()) { s.list.length = 0; s.mesh.visible = false; s.mesh.geometry.instanceCount = 0; } bubbles.count = 0; bubbles.visible = false; }
  };
}
