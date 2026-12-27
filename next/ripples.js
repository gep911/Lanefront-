// Empires Front 3D view: the water moves (GEP 2026-12-26: blasts, soldiers and ships should disturb it). The height of the water all over
// the map lies in a picture on the graphics card, one texel for every 2 px of the map, and a small pass a frame lets it swing:
//   - r how high the water stands over its rest, g how fast it rises, b how much foam floats on it, a how stirred up it is (air driven
//     under by a blast, or the mud of the bed); on land a is how wet the ground is,
//   - every spot is drawn toward the mean of the water round it. Long waves run ahead and short ones trail behind them, so one blow makes
//     a whole train of rings; they slow down and turn in over the shallows, wash up on the shore, break there and run back. The ground they
//     reach is dark for a while,
//   - what disturbs it (blast, legs, hull, falling water: put()) is a few more rectangles drawn into the same picture,
//   - only the tiles where something moves or dries are worked out: with still water nothing is drawn at all.
// water.js reads it: the sheet rises and falls with it, the light, the mirror and the bed bend in its slopes, its foam floats with the rest.
import * as THREE from 'three/webgpu';
import { Fn, If, abs, atan, attribute, clamp, cos, dot, exp, float, floor, ivec2, length, max, mix, min, normalize, positionGeometry, renderGroup, screenCoordinate, screenUV, select, sin, smoothstep, texture, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { load, pic, spotAt, target, V, FOGGY } from './frame.js';
import { skyLight } from './light.js';
import { sightAt } from './rig.js';
import { waterTex } from './water.js';

const all = (v, t) => uniform(v, t).setGroup(renderGroup);
const CELL = 2, TILE = 32, LOOK = 3, DRY = 16, REACH = 26; // px a texel; texels along a tile; how far round it a spot looks (px); seconds until wet ground is dry; how far up the shore a wave can come (px)
export const SPEED = 31;                       // px/s the longest waves run
const A = target('ripples'), B = target('ripples2'), now = texture(A.texture);
// the bed: r how deep the water is there (negative on land), g how high the ground lies
const bedTex = new THREE.DataTexture(new Uint16Array(8), 2, 2, THREE.RGFormat, THREE.HalfFloatType); bedTex.magFilter = bedTex.minFilter = THREE.LinearFilter; bedTex.needsUpdate = true;
export const RIPPLE = {
  on: all(0),                             // 1 while anything moves
  at: all(new THREE.Vector4(0, 0, 1, 1)), // the picture's corner on the map (world x, z) and 1 / its size
  gain: all(1)                            // how steep the waves look
};
const bedK = all(new THREE.Vector2(1, 1)); // (its size against the other picture's)
const bedAt = uv => texture(bedTex, uv.mul(bedK)).level(float(0)), uvOf = xz => xz.sub(RIPPLE.at.xy).mul(RIPPLE.at.zw), look = uv => now.sample(uv).level(float(0));
// a number that is none (NaN) counts as still water: it would go from spot to spot until the whole sea is broken, and make black squares in the
// finished picture. Only a comparison finds it on every graphics card
const sound = (v, kind = vec4) => select(dot(abs(v), kind(1)).lessThan(1000), v, kind(0));

// the water at a spot of the map (world x, z), for the vertices of its sheets: how high it stands, the short waves smoothed away (they are
// finer than the sheet's mesh)
export const liftAt = xz => { const d = 5; return [[0, 0, 0.36], [d, 0, 0.16], [-d, 0, 0.16], [0, d, 0.16], [0, -d, 0.16]].reduce((n, [x, z, k]) => n.add(sound(look(uvOf(xz.add(vec2(x, z))))).r.mul(k)), float(0)).mul(RIPPLE.on); };
// ... and for its pixels: -> { all: the four numbers there, slope: how steep the water is along x and z }. (e: toward the eye. A wave that
// stands up is seen where the eye's ray meets its side, not over the spot below it)
export const waterAt = (xz, e) => {
  const h0 = sound(look(uvOf(xz)).toVar()).r, q = xz.add(e.xz.div(max(e.y, 0.3)).mul(clamp(h0, -4, 6))).toVar(), d = 1.7, x = vec2(d, 0), z = vec2(0, d), here = look(uvOf(q)).toVar();
  const slope = vec2(look(uvOf(q.add(x))).r.sub(look(uvOf(q.sub(x))).r), look(uvOf(q.add(z))).r.sub(look(uvOf(q.sub(z))).r)).div(2 * d).toVar();
  return { all: sound(here), slope: sound(slope, vec2).mul(RIPPLE.gain) };
};

// how much of its far bank a spot of still water mirrors as the camera looks over it, 0 .. 1: is there land a few steps further on that way (for the corners of a pond's sheet, water.js)
export const bankAhead = xz => { const f = V.fwd.xz.div(max(length(V.fwd.xz), 0.05)).toVar(); return [[3, 0.32], [8, 0.27], [15, 0.23], [25, 0.18]].reduce((n, [t, k]) => n.add(smoothstep(0.3, -0.5, bedAt(uvOf(xz.add(f.mul(t)))).r).mul(k)), float(0)).mul(select(RIPPLE.at.z.lessThan(0.5), float(1), float(0))); };

// is a spot of what the picture shows water, 0 .. 1 (its bed, seen through it: under the water's level)
export const isWater = p => { const bed = bedAt(uvOf(p.xz)).toVar(); return smoothstep(0.7, 0.1, p.y.sub(bed.r.add(bed.g))).mul(smoothstep(-0.4, 0.4, bed.r)); };
// The bank by still water, for the ground's own shader (world.js): x how wet the earth is there, 0 .. 1: a dark band above the line, broad here and narrow
// there, for the bank drinks the water up; y the film that stands on the lowest of it and mirrors the sky. The bed is wet as well: so the ground runs on under
// the water without a seam. p: the spot (world)
export const shoreWet = p => Fn(() => {
  const uv = uvOf(p.xz).toVar(), bed = bedAt(uv).toVar(), out = vec2(0).toVar();
  If(bed.r.greaterThan(-3).and(RIPPLE.at.z.lessThan(0.5)), () => {
    const web = waterTex().webs, up = p.y.sub(bed.r.add(bed.g)).toVar(), rough = texture(web, p.xz.mul(1 / 71)).level(float(0)).b.mul(0.6).add(texture(web, vec2(p.z, p.x).mul(1 / 21)).level(float(0)).b.mul(0.4)).sub(0.5).mul(1.7).add(0.5).toVar(), tide = smoothstep(0.12, 0.05, abs(bed.r.add(bed.g).add(1.2))).toVar() /* (the sea, by its level: its waves run up a sand beach and leave a wet band) */, top = clamp(rough, 0, 1).mul(0.95).add(0.16).add(tide.mul(0.1));
    out.assign(vec2(smoothstep(top, top.mul(0.45), up), smoothstep(rough.mul(0.2).add(0.05), 0, up).mul(smoothstep(-0.5, 0, up)).mul(0.08).add(tide.mul(smoothstep(0.75, 0.3, up)).mul(smoothstep(-0.3, 0.1, up)).mul(0.3)))); // (only a hand's breadth of it shines: all the way up and under the water it was a mauve ring round every pond)
  });
  return out;
})();

export function createRipples(renderer, scene) {
  // a rectangle or a box drawn many times: `cap` copies of `names`, four numbers each
  const copies = (geo, names, cap) => {
    const g = new THREE.InstancedBufferGeometry(), n = names.length * 4, b = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * n), n); b.setUsage(THREE.StreamDrawUsage); g.setAttribute('position', geo.attributes.position); g.setIndex(geo.index);
    names.forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(b, 4, i * 4))); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    return { g, n, cap, a: b.array, count: 0, send() { g.instanceCount = this.count; if (this.count) { b.clearUpdateRanges(); b.addUpdateRange(0, this.count * n); b.needsUpdate = true; } } };
  };
  const square = new THREE.BufferGeometry(); square.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 3)); square.setIndex([0, 2, 1, 1, 2, 3]);
  const material = (vertex, fragment) => { const m = new THREE.NodeMaterial(); m.vertexNode = vertex; m.fragmentNode = fragment; m.depthTest = m.depthWrite = false; m.fog = false; m.lights = false; m.side = THREE.DoubleSide; m.blending = THREE.NoBlending; return m; };
  const clip = uv => vec4(uv.x.mul(2).sub(1), uv.y.mul(-2).add(1), 0.5, 1), dt = uniform(0), dry = uniform(0), size = uniform(new THREE.Vector2(1, 1)); // (size: 1 / tiles across and down)

  // ---------------------------------------------------------------- a step of the water, on the tiles that move
  // tA: which tile, how soon it is let go (0 .. 1) · tB: 1 where the next tile to the left, right, above, below lies still: toward that side the
  // waves die away, or they would end at a line
  const tiles = copies(square, ['tA', 'tB'], 2048), tA = attribute('tA', 'vec4'), tB = attribute('tB', 'vec4'), tileUV = varying(positionGeometry.xy.add(tA.xy).mul(size)), let0 = varying(tA.z), side = varying(vec4(positionGeometry.xy.oneMinus(), positionGeometry.xy)), still = varying(tB);
  const swing = Fn(() => {
    const uv = tileUV, c = sound(look(uv).toVar()).toVar(), deep = bedAt(uv).r.toVar(), out = vec4(0, 0, 0, max(c.a.sub(dry), 0)).toVar(), wet = d => smoothstep(-0.3, 0.5, d); // (dry land)
    If(deep.greaterThan(-3.6), () => {
      // the mean of the water round this spot. Land it has not climbed gives it back: there it counts as high as it is here
      const sum = vec4(0).toVar(), near = float(0).toVar(), g = vec2(0).toVar(), in0 = wet(deep).toVar();
      for (const [x, z, w] of [[1, 0, 4], [-1, 0, 4], [0, 1, 4], [0, -1, 4], [1, 1, 1], [-1, 1, 1], [1, -1, 1], [-1, -1, 1]]) {
        const o = vec2(x, z).mul(LOOK).mul(RIPPLE.at.zw), v = sound(look(uv.add(o)).toVar()).toVar(), k = wet(bedAt(uv.add(o)).r.add(max(v.r, 0))).mul(w).toVar();
        sum.addAssign(v.mul(k)); near.addAssign(k); if (w === 4) g.addAssign(vec2(x, z).mul(mix(c.r, v.r, k.div(w))));
      }
      const e4 = side.xzyw.mul(still).toVar(), brim = max(max(e4.x, e4.y), max(e4.z, e4.w)), rest = let0.add(brim.mul(brim).mul(0.8)).toVar();
      const mean = mix(c, sum.div(max(near, 0.001)), smoothstep(0, 1, near)).toVar(), part = near.div(20); // (part: how much of what lies round it is water)
      const pull = float(SPEED * SPEED * 20 / (6 * LOOK * LOOK)).mul(mix(float(0.22), float(1), smoothstep(0, 5, deep)));
      const rise = c.g.add(mean.r.sub(c.r).mul(part).mul(pull).mul(dt)).toVar();
      rise.assign(mix(rise, mean.g, clamp(dt.mul(0.6), 0, 1)).mul(exp(dt.mul(-1).mul(smoothstep(3.2, 0.2, deep).mul(1.5).add(0.3).add(rest.mul(7))))));
      const low = max(deep, 0).mul(-0.94).add(smoothstep(3, 9, deep).mul(4)); // (a blast lays the shallows bare, but where it was deep some water stays: the bed showed as a black hole in the foam)
      const h = max(c.r.add(rise.mul(dt)).mul(exp(dt.mul(-1).mul(rest.mul(7).add(0.12)))), low).toVar(), top = max(deep, 0).mul(0.8).add(2.2), steep = length(g).div(2 * LOOK);
      If(h.greaterThan(top), () => { h.assign(top); rise.assign(min(rise, 0)); }); // (a pond holds only so much: a whole bomb line in it does not stand up as a hill)
      // foam: on crests that grow too steep, and where a wave runs aground; it spreads a little and goes in a few seconds
      const breaks = smoothstep(0.4, 0.9, steep).mul(smoothstep(0.4, 1.5, h)).mul(0.5).add(smoothstep(0.12, 0.5, h.sub(max(deep, 0).mul(0.22))).mul(smoothstep(3.4, 1.2, deep)).mul(0.42));
      const foam = mix(c.b, mean.b, clamp(dt.mul(1.1), 0, 1)).mul(exp(dt.mul(-1).mul(rest.mul(3).add(0.3).add(smoothstep(0.6, 0.12, c.b).mul(0.32))))).add(breaks.mul(dt).mul(3)); // (thin foam goes sooner than thick: clear water opens between)
      const mud = mix(c.a, mean.a, clamp(dt.mul(0.9), 0, 1)).mul(exp(dt.mul(-1).mul(rest.mul(3).add(0.2))));
      // on land the water stands as high as what lies round it, as far as that is higher than the ground: so a wave climbs the beach, from
      // spot to spot, with a line of foam at its front, and sinks back with the water behind it. What it has covered is wet
      const over = max(mean.r, 0).mul(smoothstep(0, 3, near)).mul(exp(dt.mul(-1.2))).toVar(), on = over.add(deep).toVar(), front = smoothstep(0.02, 0.25, on).mul(smoothstep(1.3, 0.4, on)).mul(0.75);
      const wets = smoothstep(0, 0.15, on).mul(smoothstep(0.1, 0.5, max(over, h.mul(in0)))); // (a wave has to stand there: the still water's own rim stays as it is)
      out.assign(vec4(mix(over, h, in0), rise.mul(in0), mix(max(mean.b.mul(smoothstep(0, 0.2, on)), front), min(foam, 1.15), in0), mix(max(out.a, wets), min(mud, 1), smoothstep(0.7, 1.3, deep))));
    });
    return out;
  })();
  const step = new THREE.Mesh(tiles.g, material(clip(tileUV), swing)); step.frustumCulled = false; step.renderOrder = 0;

  // ---------------------------------------------------------------- what disturbs it
  // pA: the middle (world x, z), half its length and width · pB: how much it lifts the water, how much faster it makes it rise, foam,
  // stir (on land: wet) · pC: which way it lies, how wide a hole is in its foam (0 .. 1), a number of its own, 0 a blow (the middle against
  // its rim), 1 a shove (one end against the other)
  const marks = copies(square, ['pA', 'pB', 'pC'], 640), pA = attribute('pA', 'vec4'), pB = attribute('pB', 'vec4'), pC = attribute('pC', 'vec4'), p = positionGeometry.xy.mul(2).sub(1);
  const vQ = varying(p), vB = varying(pB), vC = varying(pC);
  const lie = Fn(() => { const q = p.mul(pA.zw), c = cos(pC.x), s = sin(pC.x); return clip(uvOf(pA.xy.add(vec2(q.x.mul(c).add(q.y.mul(s)), q.y.mul(c).sub(q.x.mul(s)))))); })();
  const blow = Fn(() => {
    const r = length(vQ).toVar(), r2 = r.mul(r).mul(5.7), edge = smoothstep(1, 0.82, r), form = mix(r2.oneMinus().mul(exp(r2.negate())), vQ.x.mul(exp(r.mul(r).mul(-4))).mul(2.4), vC.w).mul(edge);
    const a = atan(vQ.y, vQ.x.add(1e-5)), e = r.mul(sin(a.mul(3).add(vC.z)).mul(0.07).add(sin(a.mul(7).sub(vC.z.mul(1.7))).mul(0.06)).add(sin(a.mul(13).add(vC.z.mul(3.1))).mul(0.045)).add(1.1)).toVar(); // (a ragged rim; the very middle has no angle)
    const spot = smoothstep(1, 0.66, e), open = clamp(vC.y.mul(20), 0, 1), hole = smoothstep(vC.y.sub(0.28), vC.y, e).mul(open).add(open.oneMinus());
    return vec4(form.mul(vB.x), form.mul(vB.y), spot.mul(hole).mul(vB.z), spot.mul(vB.w));
  })();
  const add = material(lie, blow); add.transparent = true; add.blending = THREE.CustomBlending; add.blendSrc = add.blendDst = add.blendSrcAlpha = add.blendDstAlpha = THREE.OneFactor; add.blendEquation = THREE.AddEquation;
  const hits = new THREE.Mesh(marks.g, add); hits.frustumCulled = false; hits.renderOrder = 1;
  const both = new THREE.Group(); both.name = 'waves'; both.add(step, hits); const cam = new THREE.OrthographicCamera(); // (WebGPU asks it for its projection, though the shapes above place themselves)

  // ---------------------------------------------------------------- wet ground
  // A box round each tile with wet ground in it. Every pixel looks up what solid thing lies behind it, and where that is the ground of this
  // very tile (not a soldier standing there) it is darkened, and shines a little of the sky
  const box = new THREE.BoxGeometry(1, 1, 1); box.translate(0.5, 0.5, 0.5);
  const damps = copies(box, ['dA'], 512), dA = attribute('dA', 'vec4'), T = CELL * TILE; // dA: the tile's corner (world x, z), the lowest and the highest ground in it
  const damp = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false }); damp.fog = false; damp.blending = THREE.CustomBlending; damp.blendEquation = THREE.AddEquation; damp.blendSrc = THREE.OneFactor; damp.blendDst = THREE.SrcAlphaFactor;
  {
    const vD = varying(dA); damp.positionNode = vec3(positionGeometry.x.mul(T).add(dA.x), mix(dA.z.sub(1), dA.w.add(1.5), positionGeometry.y), positionGeometry.z.mul(T).add(dA.y));
    const o = Fn(() => {
      const at = spotAt(screenUV, load('far', ivec2(screenCoordinate.xy)).r).toVar(), q = at.xz.sub(vD.xy).div(T), uv = uvOf(at.xz).toVar(), bed = bedAt(uv).toVar();
      const here = q.x.greaterThanEqual(0).and(q.x.lessThan(1)).and(q.y.greaterThanEqual(0)).and(q.y.lessThan(1));
      const patchy = texture(waterTex().webs, at.xz.mul(1 / 43)).level(float(0)).b.mul(0.45); // (it dries in patches)
      const w = smoothstep(patchy.mul(0.5), patchy.mul(0.5).add(0.5), look(uv).a).mul(smoothstep(0.9, 0.4, bed.r)).mul(smoothstep(2.4, 1, abs(at.y.sub(bed.g)))).mul(select(here, float(1), float(0))).mul(mix(float(1), pic('air').sample(screenUV).a, FOGGY)).toVar();
      w.assign(select(w.greaterThan(0), w, float(0)));
      return vec4(skyLight(vec3(0, 1, 0)).mul(w).mul(0.04).mul(sightAt(at)), w.mul(-0.5).add(1));
    })();
    damp.colorNode = o.rgb; damp.opacityNode = o.a;
  }
  const dark = new THREE.Mesh(damps.g, damp); dark.frustumCulled = false; dark.renderOrder = 1; dark.visible = false; if (scene) scene.add(dark); // (before the water, which covers the rest)

  // ---------------------------------------------------------------- the map
  let x0 = 0, z0 = 0, nx = 0, nz = 0, kind = new Uint8Array(0), oldest = 0, till = new Float32Array(0), damped = new Float32Array(0), range = new Float32Array(0), clock = 0, moving = 0, from = A, to = B, warm = 0, thirst = 0, bed = null;
  const live = [], half = THREE.DataUtils.toHalfFloat; // live: what goes on for a while: { t, end, run }
  const R = {
    target: () => from, // (the picture as it stands, for a test)
    get moving() { return moving; }, get size() { return [nx * TILE, nz * TILE]; },
    // map: { x, z: its corner (world), w, h: its size, nx, ny, cell: a grid of points `cell` px apart; ground: how high it is at each; level:
    // how high the water stands there, NaN where there is none }
    build(map) {
      x0 = map.x; z0 = map.z; nx = Math.ceil(map.w / T); nz = Math.ceil(map.h / T); size.value.set(1 / nx, 1 / nz);
      A.setSize(nx * TILE, nz * TILE); B.setSize(nx * TILE, nz * TILE); RIPPLE.at.value.set(x0, z0, 1 / (nx * T), 1 / (nz * T));
      till = new Float32Array(nx * nz); damped = new Float32Array(nx * nz); kind = new Uint8Array(0); live.length = 0; moving = 0; RIPPLE.on.value = 0; bed = null; R.bed(map); warm = 2;
    },
    // the bed, whole or between these points of the grid (a pond's water has sunk)
    bed(map, i0 = 0, j0 = 0, i1 = 1e9, j1 = 1e9) {
      const w = Math.ceil(nx * T / map.cell), h = Math.ceil(nz * T / map.cell), L = map.level, Y = map.ground, X = map.nx, d = bed || new Uint16Array(w * h * 2); bed = d;
      i0 = Math.max(0, i0 - 2); j0 = Math.max(0, j0 - 2); i1 = Math.min(w - 1, i1 + 2); j1 = Math.min(h - 1, j1 + 2);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        // (a texel's middle lies half a cell past the grid's point, between four of them)
        const a = Math.min(X - 2, i), b = Math.min(map.ny - 2, j), k = b * X + a, y = (Y[k] + Y[k + 1] + Y[k + X] + Y[k + X + 1]) / 4;
        let l = NaN; for (let r = 0; r < 3 && l !== l; r++) for (let v = Math.max(0, b - r); v <= Math.min(map.ny - 1, b + 1 + r) && l !== l; v++) for (let u = Math.max(0, a - r); u <= Math.min(X - 1, a + 1 + r); u++) { const q = L[v * X + u]; if (q === q) { l = q; break; } } // (the nearest water's level)
        const o = (j * w + i) * 2, deep = l === l ? Math.max(-4, Math.min(20, l - y)) : -4; d[o] = half(deep); d[o + 1] = half(y);
      }
      // the tiles: is there water in one (1), is there land (2), and so near the water that a wave can reach it (4); between which heights its ground lies
      if (kind.length !== nx * nz) { kind = new Uint8Array(nx * nz); range = new Float32Array(nx * nz * 2); } const n = T / map.cell, by = Math.ceil(REACH / map.cell);
      for (let q = Math.max(0, Math.floor((j0 - by) / n) - 1); q <= Math.min(nz - 1, Math.floor((j1 + by) / n)); q++) for (let p = Math.max(0, Math.floor((i0 - by) / n) - 1); p <= Math.min(nx - 1, Math.floor((i1 + by) / n)); p++) {
        let lo = 1e9, hi = -1e9, is = 0; const t = q * nx + p, a0 = Math.floor(p * n), b0 = Math.floor(q * n), a1 = a0 + Math.ceil(n) + 1, b1 = b0 + Math.ceil(n) + 1;
        for (let v = Math.max(0, b0 - by); v <= Math.min(map.ny - 1, b1 + by); v++) for (let u = Math.max(0, a0 - by); u <= Math.min(X - 1, a1 + by); u++) {
          const k = v * X + u, sea = L[k] === L[k]; if (sea) is |= 4; if (u < a0 || u > a1 || v < b0 || v > b1) continue; const y = Y[k]; if (y < lo) lo = y; if (y > hi) hi = y; is |= sea ? 1 : 2;
        }
        kind[t] = is; range[t * 2] = lo; range[t * 2 + 1] = hi;
      }
      if (bedTex.image.width !== w || bedTex.image.height !== h) { bedTex.dispose(); bedTex.image = { data: d, width: w, height: h }; bedK.value.set(nx * T / (w * map.cell), nz * T / (h * map.cell)); } bedTex.needsUpdate = true;
    },
    // the tiles with water within r of a spot move for the next s seconds; wet: the ground there may get wet, 1 where a wave can reach it, 2 anywhere
    wake(x, z, r, s, wet = 0) {
      const i0 = Math.max(0, Math.floor((x - r - x0) / T)), i1 = Math.min(nx - 1, Math.floor((x + r - x0) / T)), j0 = Math.max(0, Math.floor((z - r - z0) / T)), j1 = Math.min(nz - 1, Math.floor((z + r - z0) / T));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * nx + i; if (kind[k] & 1 && till[k] < clock + s) till[k] = clock + s; if (wet && kind[k] & 2 && (wet > 1 || kind[k] & 4) && damped[k] < clock + s + DRY) damped[k] = clock + s + DRY; }
    },
    // one touch of the water in this frame (see marks)
    put(x, z, a, b, dh, dv, foam, stir, turn = 0, hole = 0, seed = 0, shove = 0) {
      if (!(Math.abs(x + z + a + b + dh + dv) < 1e6)) return; const d = marks.a, k = (marks.count < marks.cap ? marks.count++ : oldest++ % marks.cap) * marks.n; // (no room: the oldest goes. When nothing was drawn for a while the last ones are what counts)
      d[k] = x; d[k + 1] = z; d[k + 2] = a; d[k + 3] = b; d[k + 4] = dh; d[k + 5] = dv; d[k + 6] = foam; d[k + 7] = stir; d[k + 8] = turn; d[k + 9] = hole; d[k + 10] = seed; d[k + 11] = shove;
    },
    // something that goes on for `end` seconds: run(t 0 .. end, dt) puts its touches; wait: seconds until it starts
    add(end, run, wait = 0) { if (live.length < 400) live.push({ t: -wait, end, run }); },
    // time goes on: what goes on makes its touches
    tick(d) {
      clock += d; if (d <= 0) return;
      for (let i = live.length - 1; i >= 0; i--) { const e = live[i]; e.t += d; if (e.t < 0) continue; e.run(Math.min(e.t, e.end), d); if (e.t >= e.end) { live[i] = live[live.length - 1]; live.pop(); } }
      dt.value += d; thirst += d / DRY;
    },
    clear() { live.length = 0; till.fill(0); damped.fill(0); marks.count = damps.count = 0; moving = 0; RIPPLE.on.value = 0; dark.visible = false; },
    // which ground is wet is known before the picture is drawn; the pass itself comes first in it (finish.js); seen: is any water in the picture
    draw(seen) {
      const idle = () => { marks.count = 0; dt.value = 0; }; if (!nx || (!seen && !warm)) return idle();
      const a = tiles.a, asleep = k => till[k] > clock || !(kind[k] & 1) ? 0 : 1; let n = 0; // (a tile without water is no brim: there the shore ends the waves)
      for (let k = 0; k < till.length && n < tiles.cap; k++) {
        if (till[k] <= clock && damped[k] <= clock) continue; const o = n++ * 8, i = k % nx, j = (k / nx) | 0; a[o] = i; a[o + 1] = j; a[o + 2] = Math.max(0, Math.min(1, 1 - (till[k] - clock))); a[o + 3] = 0;
        a[o + 4] = i ? asleep(k - 1) : 0; a[o + 5] = i + 1 < nx ? asleep(k + 1) : 0; a[o + 6] = j ? asleep(k - nx) : 0; a[o + 7] = j + 1 < nz ? asleep(k + nx) : 0;
      }
      if (warm && !n) { a.fill(0, 0, 8); n = 1; } // (its shaders are made ready while the game loads)
      moving = n; RIPPLE.on.value = n && !warm ? 1 : 0; if (warm) warm--; if (!n) return idle();
      tiles.count = n; tiles.send(); if (!marks.count) marks.a.fill(0, 0, marks.n); marks.count = Math.max(1, marks.count); marks.send(); marks.count = oldest = 0;
      dry.value = thirst > 0.0015 ? thirst : 0; if (dry.value) thirst = 0;
      const time = Math.min(dt.value, 0.4), parts = Math.max(1, Math.ceil(time / 0.036)); dt.value = time / parts; // (a slow picture: several steps)
      for (let i = 0; i < parts; i++) {
        hits.visible = i === 0; now.value = from.texture; renderer.setRenderTarget(to); renderer.render(both, cam); renderer.setRenderTarget(null);
        now.value = to.texture; const t = from; from = to; to = t; dry.value = 0;
      }
      dt.value = 0;
    },
    damp() {
      let n = 0; const d = damps.a; for (let k = 0; k < damped.length && n < damps.cap; k++) if (damped[k] > clock) { const o = n++ * 4; d[o] = x0 + (k % nx) * T; d[o + 1] = z0 + ((k / nx) | 0) * T; d[o + 2] = range[k * 2]; d[o + 3] = range[k * 2 + 1]; }
      damps.count = n; damps.send(); dark.visible = n > 0;
    }
  };
  return R;
}
