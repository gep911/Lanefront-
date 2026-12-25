// Lanefront "next" renderer: the Aegis veil, drawn as a dome of glowing glass tiles.
// The dome is an icosphere cut at the ground whose triangles know the three tiles they lie between, so the fragment finds its
// tile (a hexagon; twelve on a whole sphere are pentagons), how far it is from the tile's edge and where the tile's middle is.
// What the player reads off it: how charged the veil is (a drained veil has gaps: tiles go out one by one and come back as it
// recharges), where it was just hit (the tiles there flare white and a wave of lit tiles runs out from the spot) and that it
// broke (every tile flares red and drops out). Clear in the middle, brighter at its rim, a bright line where it meets the ground.
import * as THREE from 'three/webgpu';
import { attribute, vec3, vec4, float, uniform, uniformArray, positionLocal, positionWorld, normalWorld, cameraPosition, positionView, normalize, dot, abs, pow, max, min, sin, mix, smoothstep, step, clamp, length, select, fract, fwidth, Fn, viewportDepthTexture, perspectiveDepthToViewZ, cameraNear, cameraFar } from 'three/tsl';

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
  g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(pos.slice(), 3));
  g.setAttribute('tB', new THREE.BufferAttribute(B, 3)); ['tP', 'tQ', 'tR'].forEach((k, i) => g.setAttribute(k, new THREE.BufferAttribute(T[i], 4)));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.01); src.dispose(); geos.set(key, g); return g;
}

function domeMaterial() {
  const u = {
    charge: uniform(1), on: uniform(1), time: uniform(0), flare: uniform(0), broke: uniform(0), size: uniform(new THREE.Vector3(1, 1, 1)), low: uniform(0), near: uniform(new THREE.Vector2(...NEAR)),
    hit: uniformArray(Array.from({ length: HITS }, () => new THREE.Vector4(0, 1, 0, 9)), 'vec4'), // where on the dome (its unit sphere), how long ago
    kick: uniformArray(Array.from({ length: HITS }, () => new THREE.Vector4(0, 0, 0, 0)), 'vec4') // how far its wave runs, how bright, red (0..1), -
  };
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }); m.fog = false; m.toneMapped = false;
  const col = k => { const c = new THREE.Color(COL[k]); return vec3(c.r, c.g, c.b); };
  m.colorNode = Fn(() => {
    const b = attribute('tB', 'vec3'), P = attribute('tP', 'vec4'), Q = attribute('tQ', 'vec4'), R = attribute('tR', 'vec4');
    const b1 = max(b.x, max(b.y, b.z)), b3 = min(b.x, min(b.y, b.z)), b2 = float(1).sub(b1).sub(b3), edge = b1.sub(b2); // 0 on the line between two tiles, 1 in a tile's middle
    const tile = select(b.x.greaterThanEqual(b1), P, select(b.y.greaterThanEqual(b1), Q, R)).toVar();
    const w = fwidth(edge).max(0.001), far = smoothstep(0.12, 0.5, w); // (from afar the lines are thinner than a pixel: an even haze instead)
    const line = mix(float(1).sub(smoothstep(float(0.07), float(0.07).add(w.mul(1.5)), edge)), 0.22, far), inner = smoothstep(0.02, 0.5, edge);
    // is this tile lit: each goes out at its own share of the charge
    const lit = smoothstep(tile.w.mul(0.92).sub(0.06), tile.w.mul(0.92).add(0.04), u.charge).mul(u.on);
    // the rim: how far the glass turns away from the eye
    const rim = float(1).sub(abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))))), glass = pow(rim, 2.2);
    // a slow shimmer over the tiles, and one band of light that climbs the dome every few seconds
    const wave = sin(dot(tile.xyz, vec3(5.1, 3.7, 4.3)).add(tile.w.mul(3)).add(u.time.mul(1.3))).mul(0.5).add(0.5);
    const climb = fract(u.time.mul(0.16)).mul(u.low.add(1.5)).sub(u.low.add(0.2)), band = float(1).sub(smoothstep(0, 0.07, abs(tile.y.sub(climb))));
    // the hits: tiles near the spot flare, and a ring of lit tiles runs out from it
    let hot = float(0), red = float(0);
    for (let i = 0; i < HITS; i++) {
      const h = u.hit.element(i), k = u.kick.element(i), d = length(tile.xyz.sub(h.xyz).mul(u.size)), t = h.w.div(LIFE), reach = k.x;
      const r = reach.mul(float(1).sub(pow(float(1).sub(t.min(1)), 2.2))), fade = float(1).sub(t).max(0);
      const ring = float(1).sub(smoothstep(0, reach.mul(0.16).add(5), abs(d.sub(r)))).mul(fade), core = float(1).sub(smoothstep(reach.mul(0.1), reach.mul(0.42).add(4), d)).mul(fade.mul(fade));
      const v = ring.mul(0.75).add(core.mul(1.3)).mul(k.y).mul(step(h.w, LIFE)); hot = hot.add(v); red = red.add(v.mul(k.z));
    }
    hot = hot.min(1.6).toVar(); const isRed = clamp(red.div(hot.max(0.001)).add(u.broke), 0, 1);
    // where it meets the ground, or whatever stands in it
    const gap = perspectiveDepthToViewZ(viewportDepthTexture().x, cameraNear, cameraFar).negate().sub(positionView.z.negate());
    const foot = float(1).sub(smoothstep(0, 5, gap)).mul(u.on);
    const flare = u.flare.mul(tile.w.mul(0.6).add(0.4));
    // glass right in front of the eye clears: zoomed in on a base under a wide veil, the eye is close to the dome or under it
    const clear = smoothstep(u.near.x, u.near.y, length(cameraPosition.sub(positionWorld)));
    const a = lit.mul(clear).mul(line.mul(glass.mul(0.6).add(0.10)).add(inner.mul(wave.mul(0.05).add(0.02).add(glass.mul(0.30)))).add(band.mul(0.10)))
      .add(hot.mul(line.mul(0.45).add(inner.mul(0.55)))).add(flare.mul(line.mul(0.5).add(0.4))).add(foot.mul(0.55));
    const base = mix(col('tile'), col('line'), line.max(glass)), c0 = mix(base, col('broke'), isRed), c1 = mix(col('hot'), col('brokeHot'), isRed);
    return vec4(mix(c0, c1, clamp(hot.mul(0.75).add(foot.mul(0.5)).add(flare.mul(0.35)), 0, 1)).mul(hot.mul(0.35).add(1)), clamp(a, 0, 0.84));
  })();
  m.userData = u; return m;
}

// parent: where the domes hang; height: how tall a dome is for its radius (one that a unit carries is a globe round its middle)
export function createVeils(parent, height = 0.75) {
  const domes = new Map(), spare = [];
  const make = (id, x, z, R, H, mid) => {
    const mat = spare.pop() || domeMaterial(), m = new THREE.Mesh(domeGeometry(R > 300 ? 20 : R > 140 ? 12 : 8, mid / H), mat); m.renderOrder = 8; m.frustumCulled = true;
    m.position.set(x, mid, z); m.scale.set(R, H, R); m.rotation.y = 0; parent.add(m);
    const u = mat.userData; u.size.value.set(R, H, R); u.low.value = mid / H; u.near.value.set(...(mid ? [Math.min(NEAR[0], R), Math.min(NEAR[1], R * 2)] : [Math.max(NEAR[0], R / 2), Math.max(NEAR[1], R * 2)])); for (const h of u.hit.array) h.w = 9; for (const k of u.kick.array) k.set(0, 0, 0, 0);
    const d = { m, u, x, z, R, H, mid, n: 0, down: 0, flare: 0, broke: 0, charge: -1, t: Math.random() * 20, seen: 0 }; domes.set(id, d); return d;
  };
  // the barriers round units: small bubbles of light, one draw for all of them
  const CAP = 240, bm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false }); bm.fog = false; bm.toneMapped = false;
  const bubbles = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 3), bm, CAP); bubbles.instanceMatrix.setUsage(THREE.DynamicDrawUsage); bubbles.setColorAt(0, new THREE.Color(1, 1, 1));
  bubbles.count = 0; bubbles.visible = false; bubbles.frustumCulled = false; bubbles.renderOrder = 8; parent.add(bubbles);
  bm.colorNode = Fn(() => {
    const n = normalize(normalWorld), rim = float(1).sub(abs(dot(n, normalize(cameraPosition.sub(positionWorld)))));
    const shine = smoothstep(0.972, 0.984, dot(n, normalize(vec3(-0.45, 0.8, 0.4)))); // (a cartoon's glint on glass)
    return vec4(vec3(1).add(shine.mul(0.8)), smoothstep(0.35, 0.95, rim).mul(0.5).add(smoothstep(0.72, 0.8, rim).mul(0.2)).add(0.06).add(shine.mul(0.5)));
  })();
  const M4 = new THREE.Matrix4(), CC = new THREE.Color(), GOLD = new THREE.Color('#ffd873'), BLUE = new THREE.Color('#6fc2ff');
  let frame = 0, nb = 0;
  const api = {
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
      d.to = charge; y += mid; const p = d.m.position; if (p.x !== x || p.y !== y || p.z !== z) p.set(x, y, z);
    },
    end(dt) {
      for (const [id, d] of domes) {
        if (d.seen !== frame) { parent.remove(d.m); spare.push(d.m.material); domes.delete(id); continue; }
        const u = d.u; d.t += dt; d.flare = Math.max(0, d.flare - dt * 1.7);
        d.charge += (d.to - d.charge) * Math.min(1, dt * 6); if (d.to <= 0 && d.charge < 0.02) d.charge = 0;
        d.broke = d.to > 0 ? Math.max(0, d.broke - dt * 2) : d.broke; // (red until it comes back)
        let busy = d.flare > 0; for (const h of u.hit.array) { h.w += dt; busy = busy || h.w < LIFE; }
        u.time.value = d.t; u.flare.value = d.flare * d.flare; u.broke.value = d.broke; u.charge.value = d.charge * 1.04; u.on.value = d.charge > 0 ? 1 : 0;
        d.m.visible = d.charge > 0 || busy;
      }
      bubbles.count = nb; bubbles.visible = nb > 0;
      if (nb) { bubbles.instanceMatrix.needsUpdate = true; bubbles.instanceColor.needsUpdate = true; }
    },
    // something ended on the dome at (x, y, z) in the world: power 0.2 (a bullet) .. 1 (a shell) .. 3 (a missile)
    hit(id, x, y, z, power = 1, red = false) {
      const d = domes.get(id); if (!d) return null;
      const n = _v.set((x - d.m.position.x) / d.R, Math.max(-d.mid, y - d.m.position.y) / d.H, (z - d.m.position.z) / d.R).normalize(), u = d.u;
      // bullets give way to shells: a small hit takes the oldest place only when no old one is free
      let i = 0, best = -1; for (let j = 0; j < HITS; j++) { const h = u.hit.array[j], k = u.kick.array[j], v = h.w >= LIFE ? 9 : h.w / (0.2 + k.y); if (v > best) { best = v; i = j; } }
      if (best < 0.35 && power < 0.5) return n;
      u.hit.array[i].set(n.x, n.y, n.z, 0); u.kick.array[i].set(Math.min(d.R * 1.5, 16 + 46 * Math.sqrt(power)), Math.min(1.5, 0.45 + 0.55 * power), red ? 1 : 0, 0);
      return n;
    },
    // the whole dome lights up (red: it broke)
    flare(id, k = 1, red = false) { const d = domes.get(id); if (!d) return; d.flare = Math.max(d.flare, k); if (red) d.broke = 1; },
    // a spot on the dome (world), for shards and sparks: random, or over (x, z)
    spot(id, x = null, z = null) {
      const d = domes.get(id); if (!d) return null;
      if (x != null) { const q = ((x - d.m.position.x) ** 2 + (z - d.m.position.z) ** 2) / (d.R * d.R); return [x, d.m.position.y + d.H * Math.sqrt(Math.max(0, 1 - q)), z]; }
      const a = rnd(0, 6.283), s = rnd(-d.mid / d.H, 1), r = Math.sqrt(1 - s * s); return [d.m.position.x + Math.cos(a) * r * d.R, d.m.position.y + s * d.H, d.m.position.z + Math.sin(a) * r * d.R];
    },
    clear() { for (const [, d] of domes) { parent.remove(d.m); spare.push(d.m.material); } domes.clear(); bubbles.count = 0; bubbles.visible = false; }
  };
  const _v = new THREE.Vector3();
  return api;
}
