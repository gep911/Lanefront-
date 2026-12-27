// Lanefront "next" renderer: the Aegis veil, drawn as a dome of glowing glass tiles.
// The dome is an icosphere cut at the ground whose triangles know the three tiles they lie between, so the fragment finds its
// tile (a hexagon; twelve on a whole sphere are pentagons), how far it is from the tile's edge and where the tile's middle is.
// What the player reads off it: how charged the veil is (a drained veil has gaps: tiles go out one by one and come back as it
// recharges), where it was just hit (a knot of light, a few cracks out of it, sparks that slide down the skin, and a wave of lit tiles that runs out; all gone
// after half a second), whose it is (blue: yours, ember: the enemy's) and that it broke (a front of red outlines runs from that spot over the whole dome, and the tiles drop out behind it).
// At rest there is nothing but a rim where the ball turns away, lit from the sun's side, that bends a little what stands behind it, and a slow shimmer along it: where one looks straight
// through it there is clear air ("hard blue bubble: thin the dome to a rim-lit shell", "cells at 15%, only rim and impacts bright", round 9).
// However many hits land at once, they never add up (the strongest counts), and all that fills the tiles has one ceiling, FILM: under heavy
// fire the whole dome was a salmon film and the giant inside drowned in it (GEP 2026-12-27).
import * as THREE from 'three/webgpu';
import { attribute, atan, cross, exp, uniform, vec2, vec3, vec4, float, int, ivec2, positionGeometry, normalWorld, positionWorld, cameraPosition, cameraViewMatrix, cameraProjectionMatrix, normalize, dot, abs, pow, max, min, sin, mix, screenUV, smoothstep, step, clamp, length, select, fract, fwidth, textureLoad, time, varying, Fn, If, Loop } from 'three/tsl';
import { behind, fogHere, inBattle, pic } from './frame.js';
import { SUN } from './sky.js';

const HITS = 8, LIFE = 0.5, FILM = 0.07, TAU = 6.2832; // hits a dome shows at once; seconds each of them is seen; how much of what is behind it the glass may cover away from its rim
const COL = { line: '#7cc0f2', tile: '#3f8fe0', foeLine: '#f0a878', foeTile: '#d2603c', hot: '#d8ecfa', foeHot: '#ffe2bc', broke: '#ff5a34', brokeHot: '#ffd9a8' };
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
// its copy: A: its middle, charge · B: radius, height, how far under its middle it is cut, is it on (2: it is, and the enemy's) · C: its clock, how much it
// flares, broken, how many hits it shows · D: how near the glass is gone, and whole, its row in `hits`, how thin it is drawn ·
// E, F: the two others that reach into it the furthest, their middles as seen from its own, their radius (0: none). What of its skin lies
// inside one of them is not drawn: where domes meet they are one shape with one outer skin, not two nets that cross.
// hits: a row a dome, two texels a hit: where on its unit sphere, how long ago; how far the wave runs, how bright, red (0..1)
const WIDE = HITS * 2, OUT = 24, BENT = uniform(0); // (BENT, 0 or 1: is there a picture to bend: finish.js draws it for the water, and for a dome that is near)
function domeMaterial(hits) {
  const A = attribute('vA', 'vec4'), B = attribute('vB', 'vec4'), C = attribute('vC', 'vec4'), D = attribute('vD', 'vec4'), E = attribute('vE', 'vec4'), F = attribute('vF', 'vec4');
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }); m.forceSinglePass = true; m.fog = false; m.toneMapped = false;
  const col = k => { const c = new THREE.Color(COL[k]); return vec3(c.r, c.g, c.b); };
  const size = vec3(B.x, B.y, B.x), at = positionGeometry.mul(size).add(A.xyz), eye = cameraPosition.sub(at), seen = cameraViewMatrix.mul(vec4(at, 1));
  m.vertexNode = cameraProjectionMatrix.mul(seen);
  // What a tile does is the same all over it, so it is worked out at the triangle's corners, for each of the three tiles that the
  // triangle lies between: is it lit (each goes out at its own share of the charge), its slow shimmer, how a hit lights it, how red
  const row = int(D.z.add(0.5)), some = C.w.greaterThan(0.5), at0 = j => textureLoad(hits, ivec2(j * 2, row)), at1 = j => textureLoad(hits, ivec2(j * 2 + 1, row));
  const tile = (key, name) => varying(Fn(() => {
    const T = attribute(key, 'vec4'), lit = smoothstep(T.w.mul(0.92).sub(0.06), T.w.mul(0.92).add(0.04), A.w).mul(B.w.min(1));
    const wave = sin(dot(T.xyz, vec3(5.1, 3.7, 4.3)).add(T.w.mul(3)).add(C.x.mul(1.3))).mul(0.5).add(0.5), hot = float(0).toVar(), red = float(0).toVar();
    // the hits: a wave of lit tiles runs out from the spot, each tile a little sooner or later than the next, and is gone. The strongest counts, they never add up
    Loop({ start: int(0), end: int(C.w.add(0.5)), type: 'int', condition: '<' }, ({ i }) => {
      const h = textureLoad(hits, ivec2(i.mul(2), row)), k = textureLoad(hits, ivec2(i.mul(2).add(1), row));
      const d = length(T.xyz.sub(h.xyz).mul(size)), left = float(1).sub(h.w.div(LIFE)).max(0).toVar(), run = k.x.mul(float(1).sub(left.mul(left))), front = d.add(T.w.sub(0.5).mul(k.x).mul(0.24)).sub(run).div(k.x.mul(0.15).add(3)), core = d.div(k.x.mul(0.2).add(4));
      const v = max(exp(front.mul(front).negate()).mul(left).mul(left.mul(0.5).add(0.5)), exp(core.mul(core).negate()).mul(exp(h.w.mul(-9)))).mul(k.y).toVar(); red.assign(select(v.greaterThan(hot), k.z, red)); hot.assign(max(hot, v));
    });
    return vec4(lit, wave, hot.min(1).mul(D.w.mul(0.6).add(0.4)), red);
  })(), name);
  const P = tile('tP', 'vVeilP'), Q = tile('tQ', 'vVeilQ'), R = tile('tR', 'vVeilR'), Y = vec3(attribute('tP', 'vec4').y, attribute('tQ', 'vec4').y, attribute('tR', 'vec4').y);
  // it breaks, or comes back whole: a front that runs from where it was hit last over the whole dome (C.y: 1 .. 0), a tile at a time
  const flares = varying(Fn(() => {
    const from = select(some, at0(0).xyz, vec3(0, 1, 0)).toVar(), run = float(1).sub(C.y).mul(2.9).toVar(), one = key => { const T = attribute(key, 'vec4'), past = run.sub(length(T.xyz.sub(from))).sub(T.w.mul(0.3)); return smoothstep(-0.06, 0.02, past).mul(float(1).sub(smoothstep(0.04, 0.62, past))).mul(T.w.mul(0.75).add(0.25)); };
    return vec3(one('tP'), one('tQ'), one('tR')).mul(step(0.001, C.y));
  })(), 'vVeilF');
  // the two newest hits: where this spot lies from each along the skin (px: sideways, and up), how long ago it was, how hard it struck. Knot, cracks and sparks are worked out from that for every pixel
  const struck = (j, name) => varying(Fn(() => {
    const h = at0(j).toVar(), k = at1(j).toVar(), n = h.xyz, up = normalize(vec3(0, 1, 0).sub(n.mul(n.y)).add(vec3(0.0003, 0, 0))).toVar(), rel = positionGeometry.sub(n).mul(size).toVar();
    return vec4(dot(rel, cross(up, n)), dot(rel, up), h.w, select(C.w.greaterThan(j + 0.5), k.y, float(0)).mul(smoothstep(0.1, 0.4, dot(positionGeometry, n))));
  })(), name), hitA = struck(0, 'vVeilK'), hitB = struck(1, 'vVeilL');
  const climb = fract(C.x.mul(0.16)).mul(B.z.add(1.5)).sub(B.z.add(0.2)), bands = varying(vec3(1).sub(smoothstep(vec3(0), vec3(0.07), abs(Y.sub(climb)))), 'vVeilB'); // one band of light climbs the dome every few seconds
  const corner = varying(vec4(attribute('tB', 'vec3'), seen.z.negate()), 'vVeilC');
  // glass right in front of the eye clears: zoomed in on a base under a wide veil, the eye is close to the dome or under it
  const glassy = varying(vec4(dot(normalize(positionGeometry.div(size)), normalize(eye)), smoothstep(D.x, D.y, length(eye)).mul(D.w), B.w, C.z), 'vVeilG');
  // how the rim is lit: by the sun's side of the ball, and a slow shimmer that wanders along it; and which way the skin faces on the screen
  const face = normalize(positionGeometry.div(size)), look = varying(vec4(dot(face, SUN.dir), sin(face.y.mul(7).add(C.x.mul(0.45)).add(sin(face.x.mul(6).add(face.z.mul(5)).add(C.x.mul(0.31))).mul(1.7))).mul(0.5).add(0.5), cameraViewMatrix.mul(vec4(face, 0)).xy), 'vVeilS');
  // how deep a spot of the skin lies in another dome, in its radii: over 1 outside it (all of them are as tall for their radius as this one)
  const into = (o, name) => varying(vec4(positionGeometry.mul(size).sub(o.xyz).div(vec3(o.w, o.w.mul(B.y.div(B.x)), o.w).max(1)), o.w), name), inE = into(E, 'vVeilE'), inF = into(F, 'vVeilH');
  const free = q => max(smoothstep(0.985, 1.005, length(q.xyz)), step(q.w, 0.5));
  m.colorNode = Fn(() => {
    const outer = free(inE).mul(free(inF)).toVar();
    const b = corner.xyz, b1 = max(b.x, max(b.y, b.z)), b3 = min(b.x, min(b.y, b.z)), b2 = float(1).sub(b1).sub(b3), edge = b1.sub(b2); // 0 on the line between two tiles, 1 in a tile's middle
    const mine = (p, q, r) => select(b.x.greaterThanEqual(b1), p, select(b.y.greaterThanEqual(b1), q, r)), T = mine(P, Q, R).toVar(), flare = mine(flares.x, flares.y, flares.z), band = mine(bands.x, bands.y, bands.z);
    const w = fwidth(edge).max(0.001), far = smoothstep(0.1, 0.4, w), foe = glassy.z.sub(1).max(0), on = glassy.z.min(1); // (from afar the lines are thinner than a pixel: none are drawn)
    const line = mix(float(1).sub(smoothstep(float(0.014), float(0.014).add(w.mul(1.25)), edge)), 0.05, far), inner = smoothstep(0.02, 0.4, edge);
    const away = float(1).sub(abs(glassy.x)).max(0).toVar(), lip = smoothstep(0.72, 1, away).pow(2.2), glass = pow(away, 3.4), net = smoothstep(0.55, 0.95, away), sunny = look.x.mul(0.5).add(0.5).pow(1.5).mul(1.05).add(0.35), stir = look.y.mul(0.75).add(0.4); // (lip: the very edge, where one looks along the glass; net: where its tiles show at all)
    const hot = T.z, isRed = clamp(max(T.w.mul(step(0.01, hot)), glassy.w), 0, 1), clear = T.x.mul(glassy.y).toVar();
    // a hit: a knot of light where it struck, five jagged cracks out of it, sparks that slide down the skin and leave a thread behind
    const px = max(fwidth(hitA.x).add(fwidth(hitA.y)).max(fwidth(hitB.x).add(fwidth(hitB.y))).mul(0.5), 0.05).toVar(), knot = float(0).toVar(), crack = float(0).toVar();
    If(hitA.w.max(hitB.w).greaterThan(0.02), () => {
      for (const K of [hitA, hitB]) {
        const r = length(K.xy).toVar(), k = K.w, left = float(1).sub(K.z.div(LIFE)).max(0).toVar(), long = k.mul(15).mul(smoothstep(0, 0.06, K.z)).add(0.01), sd = fract(k.mul(37.7).add(0.13)), w1 = max(px.mul(0.8), 0.1).toVar();
        const spoke = abs(fract(atan(K.y, K.x).div(TAU).mul(5).add(sd).add(sin(r.mul(0.8).add(sd.mul(30))).mul(0.17)).add(sin(r.mul(2.1).add(sd.mul(9))).mul(0.06))).sub(0.5)).div(5).mul(TAU).mul(r);
        knot.addAssign(exp(r.div(k.mul(2.7).add(px)).pow2().negate()).mul(exp(K.z.mul(-8))).mul(k.mul(0.6).add(0.4)).mul(step(0.02, k)));
        crack.addAssign(smoothstep(w1.mul(1.7), w1.mul(0.4), spoke).mul(float(1).sub(r.div(long)).max(0)).mul(left).mul(step(0.45, k)));
        for (let i = 0; i < 4; i++) { const h = fract(sin(sd.mul(91.7).add(i * 12.99)).mul(4375.85)), x0 = h.sub(0.5).mul(k).mul(17).add(sin(K.z.mul(9).add(i)).mul(0.5)), y0 = K.z.mul(h.mul(34).add(12)).add(K.z.mul(K.z).mul(110)).negate(), dy = K.y.sub(y0); knot.addAssign(exp(K.x.sub(x0).div(max(px, 0.22)).pow2().negate()).mul(smoothstep(px.mul(-1.5), 0, dy)).mul(exp(dy.max(0).div(K.z.mul(12).add(0.8)).negate())).mul(left).mul(0.8).mul(step(i * 0.22 + 0.2, k))); }
      }
    });
    const deep = behind().sub(corner.w).toVar(), foot = pow(float(1).sub(smoothstep(0, 9, deep)), 3).mul(smoothstep(0, 1.4, deep)).mul(on).mul(glassy.y); // where it meets the ground, or whatever stands in it: a glow that runs out, no drawn line
    const film = inner.mul(clear.mul(band.mul(0.02)).add(hot.mul(0.15)).add(flare.mul(0.07))).min(FILM);
    const a = film.add(clear.mul(lip.mul(0.62).mul(sunny).mul(stir.mul(0.45).add(0.55)).add(glass.mul(0.075).mul(stir)).add(line.mul(net).mul(0.1).mul(stir)))).add(hot.mul(line).mul(0.42)).add(flare.mul(line.mul(0.6))).add(crack.mul(0.8)).add(knot.min(1).mul(0.95)).add(foot.mul(0.17));
    const mine2 = mix(col('tile'), col('line'), line.mul(0.5).max(lip)), theirs = mix(col('foeTile'), col('foeLine'), line.mul(0.5).max(lip)), c0 = mix(mix(mine2, theirs, foe), col('broke'), isRed), c1 = mix(mix(col('hot'), col('foeHot'), foe), col('brokeHot'), isRed), core = knot.add(crack.mul(0.6));
    const cA = clamp(a, 0, 0.92).toVar(), cC = mix(c0, c1, clamp(hot.mul(0.5).add(core).add(lip.mul(sunny).mul(0.35)).add(foot.mul(0.2)).add(flare.mul(flare).mul(0.6)), 0, 1)).mul(core.min(1.4).mul(1.5).add(hot.max(flare.mul(0.7)).mul(0.35)).add(1));
    // the glass at the rim bends what stands behind it a little inward (the picture without water and smoke that the water mirrors: no pass of its own)
    const bend = smoothstep(0.76, 0.93, away).mul(clear).mul(outer).mul(0.85).toVar(), bent = Fn(builder => inBattle(builder) ? fogHere(vec4(min(pic('under').sample(screenUV.add(look.zw.mul(vec2(-0.016, 0.026)).mul(lip.add(0.25))).clamp(0.002, 0.998)).level(float(0)).rgb, vec3(4)), 1)).rgb : vec3(0))(), all = cA.mul(outer).toVar(), sum = float(1).sub(float(1).sub(all).mul(float(1).sub(bend.mul(BENT)))).toVar();
    return vec4(cC.mul(all).add(bent.mul(bend.mul(BENT)).mul(float(1).sub(all))).div(max(sum, 0.001)), sum);
  })();
  return m;
}

// parent: where the domes hang; height: how tall a dome is for its radius (one that a unit carries is a globe round its middle)
export function createVeils(parent, height = 0.75) {
  const domes = new Map(), shapes = new Map(), FR = new THREE.Frustum(), BALL = new THREE.Sphere();
  const table = n => { const t = new THREE.DataTexture(new Float32Array(WIDE * n * 4), WIDE, n, THREE.RGBAFormat, THREE.FloatType); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; };
  let hits = table(32), mat = null; const NEW = new Int32Array(HITS);
  // a shape's one mesh, with room for `cap` domes
  function room(s, cap) {
    const g = new THREE.InstancedBufferGeometry(), buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * OUT), OUT); buf.setUsage(THREE.StreamDrawUsage);
    for (const k of ['position', 'tB', 'tP', 'tQ', 'tR']) g.setAttribute(k, s.src.attributes[k]);
    ['vA', 'vB', 'vC', 'vD', 'vE', 'vF'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(buf, 4, i * 4)));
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
    const n = normalize(normalWorld), to = normalize(cameraPosition.sub(positionWorld)), rim = float(1).sub(abs(dot(n, to)));
    // the sun on it, small and soft, where the skin would mirror it. Otherwise a film as thin as a soap bubble's: it shows only here and there where the ball turns away, in shreds that drift over it (2026-12-27: "a hard gold circle over the ship"), and flares up as a blow lands on it (its colour: bubble)
    const hit = max(dot(n, normalize(SUN.dir.add(to))), 0), shine = pow(hit, 240).mul(0.3).add(pow(hit, 26).mul(0.05)), lit = dot(n, SUN.dir).mul(0.5).add(0.5), t = time;
    const drift = smoothstep(-0.1, 0.95, sin(n.x.mul(4.3).add(sin(n.y.mul(5.1).add(t.mul(0.55))).mul(1.7)).add(positionWorld.x.mul(0.02))).mul(sin(n.z.mul(4.9).sub(sin(n.x.mul(3.7).sub(t.mul(0.4))).mul(1.5))))).toVar();
    return vec4(vec3(1).add(shine.mul(0.8)), smoothstep(0.35, 1, rim).pow(2.2).mul(0.24).mul(lit.mul(0.75).add(0.4)).mul(drift.mul(0.92).add(0.08)).add(drift.mul(0.014)).add(shine.mul(0.4)).mul(crowd));
  })();
  const M4 = new THREE.Matrix4(), CC = new THREE.Color(), GOLD = new THREE.Color('#ffd873'), BLUE = new THREE.Color('#6fc2ff');
  let frame = 0, nb = 0, shown = 0;
  const _v = new THREE.Vector3();
  return {
    get: id => domes.get(id),
    get shown() { return shown; }, // (how many of them are in the picture)
    bends(on) { BENT.value = on ? 1 : 0; },
    begin() { frame++; nb = 0; },
    // a barrier round a unit: its middle, radius, how much of it is left (0..1), gold or blue, struck: 1 as a blow lands on it .. 0
    bubble(x, y, z, r, k, gold = false, struck = 0) {
      if (nb >= CAP || !(k > 0)) return;
      const s = r * (0.8 + 0.2 * k); M4.makeScale(s, s, s).setPosition(x, y, z); bubbles.setMatrixAt(nb, M4); bubbles.setColorAt(nb++, CC.copy(gold ? GOLD : BLUE).multiplyScalar((0.45 + 0.55 * k) * (1 + 4 * struck)));
    },
    // a veil this frame: its middle on the map, radius, charge 0..1; one that a unit carries: how high its middle is over the ground it
    // walks on, and that ground
    put(id, x, z, R, charge, mid = 0, y = 0, foe = false) {
      const d = domes.get(id) || make(id, x, z, R, mid ? R : R * height, mid); d.seen = frame;
      if (d.charge < 0) d.charge = charge; else if (mid && charge - d.to > 0.2) { d.flare = 1; d.broke = 0; } // (whole again at once: a front of blue light runs over it)
      d.to = charge; d.foe = foe; d.x = x; d.y = y + mid; d.z = z;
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
      const T = hits.image.data; let row = 0; shown = 0;
      for (const s of shapes.values()) {
        const L = s.list, n = L.length; if (n > s.cap) room(s, n * 2);
        s.mesh.visible = n > 0; s.mesh.geometry.instanceCount = n; shown += n; if (!n) continue;
        if (n > 1) L.sort((p, q) => q.far - p.far);
        const a = s.buf.array, thin = 1 / (1 + 0.07 * Math.max(0, n - 2)); // (the more of them are in the picture, the fainter each: a crowd of globes would hide the battle)
        for (let i = 0, o = 0; i < n; i++, o += OUT) {
          const d = L[i]; let e1 = null, e2 = null, k1 = 0, k2 = 0; // (the two that cover the most of it, of its own kind)
          for (let j = 0; j < n; j++) { const q = L[j]; if (q === d || !(q.charge > 0.02) || !q.mid !== !d.mid) continue; const k = d.R + q.R - Math.hypot(q.x - d.x, q.y - d.y, q.z - d.z); if (k > k1) { e2 = e1; k2 = k1; e1 = q; k1 = k; } else if (k > k2) { e2 = q; k2 = k; } }
          for (const [p, q] of [[16, e1], [20, e2]]) { a[o + p] = q ? q.x - d.x : 0; a[o + p + 1] = q ? q.y - d.y : 0; a[o + p + 2] = q ? q.z - d.z : 0; a[o + p + 3] = q ? q.R : 0; }
          a[o] = d.x; a[o + 1] = d.y; a[o + 2] = d.z; a[o + 3] = d.charge * 1.04; a[o + 4] = d.R; a[o + 5] = d.H; a[o + 6] = d.mid / d.H; a[o + 7] = d.charge > 0 ? (d.foe ? 2 : 1) : 0;
          a[o + 8] = d.t; a[o + 9] = d.flare; a[o + 10] = d.broke; a[o + 11] = d.live; a[o + 12] = d.near[0]; a[o + 13] = d.near[1]; a[o + 14] = row; a[o + 15] = d.mid ? thin : 1;
          if (d.live) { let w = row++ * WIDE * 4, m = 0; for (let j = 0; j < HITS * 8; j += 8) if (d.hit[j + 3] < LIFE) { let q = m++; for (; q > 0 && d.hit[NEW[q - 1] + 3] > d.hit[j + 3]; q--) NEW[q] = NEW[q - 1]; NEW[q] = j; } for (let q = 0; q < m; q++, w += 8) for (let e = 0; e < 8; e++) T[w + e] = d.hit[NEW[q] + e]; } // (the newest first)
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
      h[i] = n.x; h[i + 1] = n.y; h[i + 2] = n.z; h[i + 3] = 0; h[i + 4] = Math.min(d.R * 1.5, 16 + 46 * Math.sqrt(power)); h[i + 5] = Math.min(1, 0.4 + 0.6 * power); h[i + 6] = red ? 1 : 0;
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
