// Lanefront "next" renderer: a fireball, from the caster's hand to the burnt ground (GEP 2026-12-26: "Build a fireball impact
// VFX ... fully procedural, no textures or sprite sheets"). Every shape is a mesh made here, every pattern is worked out in the
// shader.
//   beats   wind-up 0.4 s, travel 0.5 s, impact 0.25 s, linger 1.1 s; every beat has bodies, sparks, smoke, glow of its own
//   core    the ball and its flame tail, the flash and its spikes, small flames left on the ground
//   glow    a ball of shining air: how much of it lies between the eye and what is behind it, worked out per pixel
//   sparks  ribbons along the way each spark has come: drawn in to the hand, shed in flight, thrown out by the hit (they fall,
//           bounce and come to rest), carried up by the heat
//   smoke   solid lumpy puffs that hide what is behind them, burn, cool to smoke and are eaten away; and the ring of dust
//   scorch  soot, cracks that glow and cool, a rim of ash, the ring of fire that runs out over the ground
//   heat    bends the picture behind it: a shell of pressed air at the hit, hot air over the burnt spot after it
//   light   one light from the view's pool: in the hand, on its way, a pulse at the hit; shake: a short one, by the view
// Nothing is stepped: every shape, spark and puff is a function of how old its fireball is, so it can be held still, played
// slowly or run back, and a fireball costs the processor a few numbers a frame. The colours stay below white by themselves:
// fire's hottest is a pale yellow, and glow and sparks cover what is behind them more than they add to it (a glow that only
// adds is gone on a bright floor, or burns it white).
import * as THREE from 'three/webgpu';
import {
  Fn, If, abs, attribute, cameraFar, cameraNear, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, clamp, cos, cross, dot, exp, float, fwidth, int, length, max, min, mix, mx_noise_float, mx_noise_vec3,
  mx_worley_noise_vec2, normalize, perspectiveDepthToViewZ, positionGeometry, positionView, positionWorld, pow, screenSize, screenUV, select, sin, smoothstep, sqrt, uniformArray, varyingProperty, vec2, vec3, vec4, viewportDepthTexture,
  viewportSharedTexture
} from 'three/tsl';

// ---------------------------------------------------------------- the beats
export const BEATS = [['windup', 0.4], ['travel', 0.5], ['impact', 0.25], ['linger', 1.1]]; // seconds
const T1 = 0.4, T2 = 0.9, T4 = 2.25;
export const HIT = T2, TOTAL = T4;
export const LAYERS = ['core', 'glow', 'sparks', 'smoke', 'scorch', 'light', 'shake', 'heat'];
const FLY = T2 - T1, AFTER = T4 - T2, G = 72; // (AFTER: from the hit to the end; G: gravity, world px a second squared; a soldier is 13 px tall)

// ---------------------------------------------------------------- colours
const lin = (s, k = 1) => { const c = new THREE.Color(s); return [c.r * k, c.g * k, c.b * k]; };
const c3 = c => vec3(c[0], c[1], c[2]);
// the bands of fire, from cooling to hottest (as the game's other fires: toon.js)
const FIRE = [lin('#7a2410', 0.8), lin('#dc4512', 1.05), lin('#ff7a1c', 1.2), lin('#ffae2a', 1.22), lin('#ffdf7e', 1.04)];
const AT = [0.2, 0.4, 0.62, 0.84];
const HAZE = [lin('#d8360c', 0.95), lin('#ff7a1e', 1.15), lin('#ffc255', 1.2)]; // the glow, from its thin outside to its middle
const EMBER = lin('#ff6a1c'); // the firelight on the smoke
// the same fire where the stage lights the battle itself, in HDR with AgX tone mapping (inLight): AgX turns the colours above pale and pink.
// These are the lights that look like them through it; the hottest shine brighter than white, for the bloom
const HDR = { fire: [[0.115, 0.024, 0.016], [0.5, 0.06, 0.008], [1.1, 0.22, 0.001], [2.2, 0.8, 0.004], [5, 1.9, 0.12]], glow: [[0.5, 0.045, 0.008], [1.2, 0.2, 0.001], [2.4, 0.7, 0.004]], ember: [0.9, 0.12, 0.001] };
const LAMP = { warm: new THREE.Color('#ff9a45'), deep: new THREE.Color('#ff5a1e') };
const SMOKE = { dark: lin('#51463f'), pale: lin('#c4b9ad'), dust: lin('#b09d82') };

// h (0 .. 1) in flat bands with thin soft steps between them, as wide as a pixel at least
const bands = fire => Fn(([h, soft]) => {
  const c = c3(fire[0]).toVar();
  for (let i = 0; i < 4; i++) c.assign(mix(c, c3(fire[i + 1]), smoothstep(float(AT[i]).sub(soft), float(AT[i]).add(soft), h)));
  return c;
});
const noise = p => mx_noise_float(p); // about -1 .. 1
// torn and soft edges without sorting: a share of each pixel's samples is drawn (the view draws with four a pixel) and nothing is written to
// the picture's own alpha, which would let the page show through
const covers = m => { m.alphaToCoverage = true; m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.ZeroFactor; m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor; return m; };

// ---------------------------------------------------------------- random numbers that come out the same for the same seed
const dice = seed => { let s = (seed * 7919 + 13) >>> 0 || 1; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

// ---------------------------------------------------------------- shapes
// a ball of triangles that share their corners
function ball(detail) {
  const src = new THREE.IcosahedronGeometry(1, detail), p = src.attributes.position, at = new Map(), pos = [], idx = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), l = Math.hypot(x, y, z), k = Math.round(x / l * 4096) + ',' + Math.round(y / l * 4096) + ',' + Math.round(z / l * 4096);
    let j = at.get(k); if (j === undefined) { j = pos.length / 3; at.set(k, j); pos.push(x / l, y / l, z / l); } idx.push(j);
  }
  src.dispose(); return { pos: new Float32Array(pos), idx };
}
// a puff of smoke: a heap of balls grown into one skin, with a normal per corner and how deep in a fold it lies (0 on a lump, 1
// in the crease between two)
function puffShape(detail, seed = 5) {
  const { pos, idx } = ball(detail), n = pos.length / 3, nor = new Float32Array(n * 3), fold = new Float32Array(n), R = dice(seed), balls = [[0, 0, 0, 0.62]];
  const heap = (count, d0, d1, r0, r1) => { for (let i = 0; i < count; i++) { // spread evenly over a ball, each a little off its place
    const y = 1 - 2 * (i + 0.5) / count, a = i * 2.39996 + R() * 0.8, q = Math.sqrt(1 - y * y), d = d0 + R() * (d1 - d0); balls.push([Math.cos(a) * q * d, y * d, Math.sin(a) * q * d, r0 + R() * (r1 - r0)]);
  } };
  heap(13, 0.4, 0.52, 0.34, 0.48); heap(34, 0.7, 0.8, 0.15, 0.25);
  let top = 0;
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]; let best = 0, next = 0, b = balls[0];
    for (const c of balls) { // how far out along this corner's direction each ball reaches
      const m = x * c[0] + y * c[1] + z * c[2], h = m * m - (c[0] ** 2 + c[1] ** 2 + c[2] ** 2) + c[3] ** 2; if (h < 0) continue;
      const t = m + Math.sqrt(h); if (t > best) { next = best; best = t; b = c; } else if (t > next) next = t;
    }
    const nx = x * best - b[0], ny = y * best - b[1], nz = z * best - b[2], l = Math.hypot(nx, ny, nz) || 1, v = [nx / l * 0.68 + x * 0.32, ny / l * 0.68 + y * 0.32, nz / l * 0.68 + z * 0.32], w = Math.hypot(...v);
    for (let k = 0; k < 3; k++) nor[i * 3 + k] = v[k] / w; pos[i * 3] = x * best; pos[i * 3 + 1] = y * best; pos[i * 3 + 2] = z * best;
    const e = Math.min(1, Math.max(0, (best - next) / 0.1)); fold[i] = 1 - e * e * (3 - 2 * e); top = Math.max(top, best);
  }
  for (let i = 0; i < n * 3; i++) pos[i] /= top;
  return { pos, idx, nor, fold };
}
// the flash's spikes: thin pyramids standing out of the hit on all sides but down; w: 0 at the foot, 1 at the tip
function spikeShape(count = 19, seed = 9) {
  const R = dice(seed), dir = [], foot = [], idx = []; // dir: the spike's own way (xyz) and its length; foot: how far this corner stands off the axis, and w
  const up = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const y = Math.min(0.97, 0.05 + 0.92 * Math.pow((i + 0.5) / count, 1.3)), t = i * 2.39996 + R() * 0.5, q = Math.sqrt(1 - y * y), len = 0.58 + 0.36 * R() + (i % 3 === 0 ? 0.34 : 0), w = 0.07 + 0.05 * R(), at = dir.length / 4;
    up.set(Math.cos(t) * q, y, Math.sin(t) * q); a.set(0, 1, 0).cross(up).normalize(); b.crossVectors(up, a);
    dir.push(up.x, up.y, up.z, len); foot.push(0, 0, 0, 0);
    for (let k = 0; k < 4; k++) { const c = Math.cos(k * Math.PI / 2 + 0.6), s = Math.sin(k * Math.PI / 2 + 0.6); dir.push(up.x, up.y, up.z, len); foot.push((a.x * c + b.x * s) * w, (a.y * c + b.y * s) * w, (a.z * c + b.z * s) * w, 0.24); }
    dir.push(up.x, up.y, up.z, len); foot.push(0, 0, 0, 1);
    for (let k = 0; k < 4; k++) idx.push(at + 1 + k, at + 1 + (k + 1) % 4, at + 5, at + 1 + (k + 1) % 4, at + 1 + k, at);
  }
  return { dir: new Float32Array(dir), foot: new Float32Array(foot), idx };
}

// what a stage with a light of its own (stage.js: solid(o) -> its material for solid things, behind() as below) asks of the fireballs
export const inLight = st => st && st.solid ? { solid: () => st.solid({ roughness: 1 }), behind: st.behind, hues: HDR } : {};

// ---------------------------------------------------------------- the fireballs
// opt: cap (how many at once), groundY(x, z), lamp(now) -> a light to hold ({ set(x, y, z, colour, power, range) -> still held, free() })
// or null (now: the hit, which needs one most), lampUp: how much higher the light of its flash hangs (px), shake(strength, x, y, z) at
// the hit, haze(p) -> how much mist lies before a spot (a shader node, 0 .. 1), coreDetail and puffDetail: how finely the flames and the
// smoke are cut (9 and 7: for close up). For a view that draws in its own way: behind() -> how far away the solid thing behind a pixel is,
// under(uv) -> the picture there before the heat bends it (nodes; else three.js's own copies), solid(lit) -> a material for what hides
// what is behind it (lit: smoke, that takes the light; else fire, that is its own), hues: { fire, glow, ember } in place of FIRE, HAZE and EMBER
export function createFireballs(scene, opt = {}) {
  const CAP = opt.cap || 8, haze = opt.haze || (() => float(0)), groundY = opt.groundY || (() => 0);
  const behind = opt.behind || (() => perspectiveDepthToViewZ(viewportDepthTexture().x, cameraNear, cameraFar).negate()), under = opt.under || (uv => viewportSharedTexture(uv).rgb);
  const solid = opt.solid || (lit => covers(lit ? new THREE.MeshLambertNodeMaterial() : new THREE.MeshBasicNodeMaterial())), hues = { fire: FIRE, glow: HAZE, ember: EMBER, ...opt.hues }, fireBands = bands(hues.fire);
  const burns = (m, c) => { if (m.isMeshBasicNodeMaterial) m.colorNode = c; else { const q = c.toVar(); m.colorNode = vec4(0, 0, 0, q.a); m.emissiveNode = q.rgb; } }; // (a material that takes the light burns by itself)
  const v4s = n => Array.from({ length: n }, () => new THREE.Vector4());
  // per fireball: where from and how old | where to and how big | turned how, a number of its own, how high its arc, on the ground (1) or in the air (0) |
  // the ground's slope at the hit (x, z), -, -
  const uA = uniformArray(v4s(CAP), 'vec4'), uB = uniformArray(v4s(CAP), 'vec4'), uC = uniformArray(v4s(CAP), 'vec4'), uD = uniformArray(v4s(CAP), 'vec4');
  const on = {}; for (const k of LAYERS) on[k] = true;
  const live = new Array(CAP).fill(null);
  let share = 1, bends = true, coarse = false, born = 0;

  // a layer: one mesh, drawn once for every piece of every fireball that is to be seen at this moment. geo.far: a coarser cut of the
  // same shape, for a view from far off. rows(R, share) -> the pieces of one fireball, each `size` numbers (4 to a shader attribute i0,
  // i1, ...; the first is the fireball's slot, filled in here); span(piece) -> from when to when of its fireball's time it is seen
  const layers = [], shown = new Float32Array(CAP).fill(-1); // (shown: how old the fireball in each slot is drawn, -1: none there)
  function layer(name, geo, mat, size, rows, order, span) {
    const cut = q => { const g = new THREE.InstancedBufferGeometry(); for (const k in q.at) g.setAttribute(k, q.at[k]); g.setIndex(q.idx); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); g.instanceCount = 0; return g; };
    const near = cut(geo), far = geo.far ? cut(geo.far) : near;
    const m = new THREE.Mesh(near, mat); m.frustumCulled = false; m.visible = false; m.renderOrder = order; m.name = 'fireball ' + name; scene.add(m);
    const L = {
      name, mesh: m, per: 0, all: null, when: null, buf: null,
      fill() { // the pieces, thinned out by the graphics level; every slot has its own
        const all = [], when = []; for (let s = 0; s < CAP; s++) { const r = rows(dice(s * 31 + 7), share); L.per = r.length; for (const o of r) { o[0] = s; all.push(...o); when.push(...span(o)); } }
        L.all = new Float32Array(all); L.when = new Float32Array(when);
        if (!L.buf || L.buf.array.length !== all.length) { L.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(all.length), size); for (let i = 0; i * 4 < size; i++) { const a = new THREE.InterleavedBufferAttribute(L.buf, 4, i * 4); near.setAttribute('i' + i, a); far.setAttribute('i' + i, a); } }
      },
      draw(show) { // only what is to be seen now goes to the graphics card
        const { all, when, per, buf } = L, a = buf.array; let n = 0;
        if (show) for (let s = 0; s < CAP; s++) { const t = shown[s]; if (t >= 0) for (let i = s * per, e = i + per; i < e; i++) if (t >= when[i * 2] && t <= when[i * 2 + 1]) { for (let k = 0, q = i * size, w = n * size; k < size; k++) a[w + k] = all[q + k]; n++; } }
        if (n) { buf.clearUpdateRanges(); buf.addUpdateRange(0, n * size); buf.needsUpdate = true; }
        m.geometry = coarse ? far : near; m.geometry.instanceCount = n; m.visible = n > 0;
      }
    };
    layers.push(L); return L;
  }
  const at3 = (a, n = 3) => new THREE.BufferAttribute(a, n);
  const I = i => attribute('i' + i, 'vec4');
  // the fireball a piece belongs to
  const own = () => { const s = int(I(0).x); return { A: uA.element(s).toVar(), B: uB.element(s).toVar(), C: uC.element(s).toVar(), D: uD.element(s).toVar() }; };

  // ---- its way
  // where the ball is at time t: held in the hand and drawn back a little before it is thrown, then along its arc
  const flight = (o, t) => {
    const way = o.B.xyz.sub(o.A.xyz), q = clamp(t.sub(T1).div(FLY), 0, 1), u = q.mul(q.mul(0.4).add(0.6)).toVar(), v = u.oneMinus();
    const back = smoothstep(0.14, T1, t).mul(v.mul(v).mul(v)).mul(o.B.w).mul(-2.6);
    return o.A.xyz.add(way.mul(u)).add(normalize(way).mul(back)).add(vec3(0, o.C.z.mul(4).mul(u).mul(v), 0));
  };
  const heading = (o, t) => { const q = clamp(t.sub(T1).div(FLY), 0, 1), u = q.mul(q.mul(0.4).add(0.6)); return normalize(o.B.xyz.sub(o.A.xyz).add(vec3(0, o.C.z.mul(4).mul(u.mul(-2).add(1)), 0))); };
  // the ground under a spot near the hit
  const floorAt = (o, p) => o.B.y.add(dot(p.xz.sub(o.B.xz), o.D.xy));
  const turned = (v, a) => { const c = cos(a), s = sin(a); return vec3(v.x.mul(c).sub(v.z.mul(s)), v.y, v.x.mul(s).add(v.z.mul(c))); };
  const spin = (v, axis, a) => { const c = cos(a), s = sin(a); return v.mul(c).add(cross(axis, v).mul(s)).add(axis.mul(dot(axis, v).mul(c.oneMinus()))); };
  // two directions across an axis (first, axis, second: turning the way x, y, z do)
  const across = a => { const q = select(a.z.greaterThanEqual(0), float(1), float(-1)).toVar(), k = float(-1).div(q.add(a.z)).toVar(), b = a.x.mul(a.y).mul(k); return [vec3(b, a.y.mul(a.y).mul(k).add(q), a.y.negate()).toVar(), vec3(q.mul(a.x).mul(a.x).mul(k).add(1), q.mul(b), q.negate().mul(a.x)).toVar()]; };
  const eye = p => normalize(cameraPosition.sub(p));
  const late = (a, b, t) => smoothstep(a, b, t), gone = (a, b, t) => smoothstep(a, b, t).oneMinus();
  const burst = (t, k) => exp(t.mul(k).negate()).oneMinus(); // quick at first, then slower and slower

  // ---------------------------------------------------------------- core: the ball, the flash, the flames on the ground
  {
    const s = ball(opt.coreDetail || 9), far = ball(3), m = solid(false);
    const vL = varyingProperty('vec3', 'vFbL'), vN = varyingProperty('vec3', 'vFbN'), vK = varyingProperty('vec4', 'vFbK'); // where on the flame, its normal, (how far down the tail, seed, time, heat)
    m.positionNode = Fn(() => {
      const o = own(), i0 = I(0), i1 = I(1), t = o.A.w, S = o.B.w, d = positionGeometry, kind = i0.y, seed = i0.z.add(o.C.y).toVar();
      const C = vec3(0).toVar(), ax = vec3(0, 1, 0).toVar(), R = float(0).toVar(), L = float(0).toVar(), heat = float(0).toVar(), wild = float(1).toVar();
      If(kind.lessThan(0.5), () => { // the ball: it grows in the hand, its flames licking up, then streams out behind
        const g = clamp(t.div(0.36), 0, 1).toVar(), b = g.sub(1), fly = late(T1 - 0.03, T1 + 0.12, t).toVar();
        C.assign(flight(o, t)); ax.assign(normalize(mix(vec3(0, 1, 0), heading(o, t).negate(), fly.mul(0.97))));
        R.assign(b.mul(b).mul(b.mul(2.9).add(1.9)).add(1).mul(g.mul(0.45).add(0.55)).mul(3.1).mul(t.lessThan(T2).select(1, 0))); L.assign(mix(g.mul(1.05), 2.9, fly)); heat.assign(0.04); wild.assign(1);
      }).ElseIf(kind.lessThan(1.5), () => { // the flash: a burning ball blown up and gone
        const q = t.sub(T2).toVar(); C.assign(o.B.xyz.add(vec3(0, 3.2, 0).mul(S))); R.assign(burst(q, 40).mul(9).mul(gone(0.05, 0.14, q)).mul(late(0, 0.004, q))); L.assign(0.25); heat.assign(gone(0.01, 0.14, q).mul(0.12).sub(0.06)); wild.assign(2);
      }).Else(() => { // small flames on the burnt spot
        const q = t.sub(T2 + 0.06).sub(i1.w).toVar(), life = i1.z, k = late(0, 0.12, q).mul(gone(life.mul(0.45), life, q)).mul(o.C.w).toVar(), p = turned(vec3(i1.x, 0, i1.y), o.C.x).mul(S).toVar();
        C.assign(vec3(o.B.x.add(p.x), 0, o.B.z.add(p.z))); C.y.assign(floorAt(o, C).add(k.mul(S).mul(0.7))); R.assign(i0.w.mul(k)); L.assign(k.mul(1.7).add(0.3)); heat.assign(gone(life.mul(0.3), life, q).mul(0.2).sub(0.14)); ax.assign(normalize(vec3(sin(t.mul(9).add(seed.mul(40))).mul(0.16), 1, cos(t.mul(7).add(seed.mul(70))).mul(0.16))));
      });
      // the tail: k runs from 0 (the ball's nose and middle) to 1 (its tip), drawn out into tongues that change length by themselves
      const k = smoothstep(-0.35, 1, d.y).toVar(), run = t.mul(6.5);
      const tongue = noise(vec3(d.x.mul(2.3), d.z.mul(2.3), run.mul(0.85).add(seed.mul(37)))).toVar(), Y = d.y.add(L.mul(pow(k, 1.7)).mul(tongue.mul(0.75).mul(wild).add(1))).toVar();
      const thin = mix(float(1), float(0.34), pow(k, 1.25).mul(clamp(L, 0, 1))), sway = k.mul(k).mul(L).mul(0.2).mul(wild);
      const lump = noise(vec3(d.x.mul(2.1), Y.mul(1.2).sub(run), d.z.mul(2.1).add(seed.mul(19)))).mul(0.17).mul(wild).add(1);
      const lx = d.x.mul(thin).mul(lump).add(noise(vec3(Y.mul(0.55).sub(run.mul(0.9)), seed.mul(11), 0.3)).mul(sway)), lz = d.z.mul(thin).mul(lump).add(noise(vec3(Y.mul(0.55).sub(run.mul(0.9)), 0.7, seed.mul(23))).mul(sway));
      const [a, b] = across(ax), P = vec3(lx, Y, lz).toVar(), g = L.mul(1.3).mul(pow(k, 0.7)).add(1), n = normalize(vec3(d.x, d.y.add(k.mul(0.5).mul(clamp(L, 0, 1))).div(g), d.z));
      vL.assign(P); vK.assign(vec4(k.mul(clamp(L, 0, 1)), seed, run, heat)); vN.assign(a.mul(n.x).add(ax.mul(n.y)).add(b.mul(n.z)));
      return C.add(a.mul(P.x).add(ax.mul(P.y)).add(b.mul(P.z)).mul(R.mul(S)));
    })();
    const f = Fn(() => {
      const face = clamp(dot(normalize(vN), eye(positionWorld)), 0, 1), k = vK.x, run = vK.z, q = vec3(vL.x.mul(1.25), vL.y.mul(0.72).sub(run), vL.z.mul(1.25).add(vK.y.mul(31))).toVar();
      const n = noise(q).add(noise(q.mul(2.2)).mul(0.45)).toVar(); // the fire's own pattern, streaming down the tail
      const h = pow(face, 1.25).mul(0.93).add(0.11).add(n.mul(0.33)).sub(k.mul(k).mul(0.62)).add(vK.w).toVar();
      const cut = h.sub(k.mul(0.16)).add(0.12); // the tail's end is torn into flakes
      return vec4(fireBands(h, fwidth(h).mul(0.6).add(0.018)), cut.add(0.5));
    })();
    burns(m, f); m.alphaTest = 0.5; // (alpha: 0.5 on the torn edge; the smooth step over it is the material's)
    layer('core', { at: { position: at3(s.pos) }, idx: s.idx, far: { at: { position: at3(far.pos) }, idx: far.idx } }, m, 8, (R, q) => { // i0: slot, kind, seed, size | i1: x, z, life, delay
      const out = [[0, 0, R(), 0, 0, 0, 0, 0], [0, 1, R(), 0, 0, 0, 0, 0]], n = q < 0.4 ? 3 : q < 0.8 ? 5 : 7;
      for (let i = 0; i < n; i++) { const a = i / n * 6.283 + R() * 0.8, r = i ? 2.5 + R() * 5 : 0.6; out.push([0, 2, R(), i ? 0.75 + R() * 0.65 : 1.5, Math.cos(a) * r, Math.sin(a) * r, 0.55 + R() * 0.5, 0.05 + R() * 0.16]); }
      return out;
    }, 0, r => r[1] === 0 ? [0, T2] : r[1] === 1 ? [T2, T2 + 0.145] : [T2 + 0.06 + r[7], T2 + 0.06 + r[7] + r[6]]);
  }
  // the flash's spikes: they shoot out and their feet follow them, until nothing is left between foot and tip
  {
    const s = spikeShape(), m = solid(false), vW = varyingProperty('vec2', 'vFbW');
    m.positionNode = Fn(() => {
      const o = own(), t = o.A.w.sub(T2).toVar(), S = o.B.w, dir = attribute('dir', 'vec4'), foot = attribute('foot', 'vec4');
      const tip = burst(t, 24).mul(27).mul(dir.w), base = burst(max(t.sub(0.02), 0), 15).mul(26).mul(dir.w), q = mix(min(base, tip), tip, foot.w), w = gone(0.05, 0.2, t).mul(14).mul(late(0, 0.02, t)).mul(gone(0.7, 0.9, dot(turned(dir.xyz, o.C.x), eye(o.B.xyz)))); // (one that points at the eye would be a square)
      vW.assign(vec2(foot.w, t)); const p = turned(dir.xyz.mul(q).add(foot.xyz.mul(w)), o.C.x).mul(S).mul(t.greaterThan(0).and(t.lessThan(0.2)).select(1, 0));
      return o.B.xyz.add(vec3(0, S.mul(2.4).add(dot(p.xz, o.D.xy)), 0)).add(p);
    })();
    m.side = THREE.DoubleSide; burns(m, vec4(fireBands(float(1).sub(vW.x.mul(0.5)).sub(vW.y.mul(1.9)), float(0.03)), 1));
    layer('spikes', { at: { position: at3(new Float32Array(s.dir.length / 4 * 3)), dir: at3(s.dir, 4), foot: at3(s.foot, 4) }, idx: s.idx }, m, 4, () => [[0, 0, 0, 0]], 0, () => [T2, T2 + 0.2]).of = 'core';
  }

  // ---------------------------------------------------------------- smoke: puffs that burn and cool, the trail, the ring of dust
  {
    const s = puffShape(opt.puffDetail || 7), far = puffShape(2), cut = q => ({ at: { position: at3(q.pos), nor: at3(q.nor), fold: at3(q.fold, 1) }, idx: q.idx }), m = solid(true); if (!m.alphaToCoverage) m.alphaTest = 0.5;
    const vL = varyingProperty('vec3', 'vFsL'), vN = varyingProperty('vec3', 'vFsN'), vK = varyingProperty('vec4', 'vFsK'), vH = varyingProperty('vec4', 'vFsH'), vE = varyingProperty('float', 'vFsE'); // place on the puff, normal, (fold, seed, how soft its light is, how pale), (heat, dust, firelight on it, time), how far it has thinned out
    m.positionNode = Fn(() => {
      const o = own(), i0 = I(0), i1 = I(1), i2 = I(2), t = o.A.w, S = o.B.w, seed = i0.z.add(o.C.y).toVar(), kind = i0.y;
      const C = vec3(0).toVar(), R = float(0).toVar(), heat = float(0).toVar(), eat = float(0).toVar(), tall = float(1).toVar(), long = float(1).toVar(), roll = float(0).toVar(), ax = vec3(1, 0, 0).toVar(), dust = float(0).toVar(), soft = float(0.25).toVar();
      If(kind.lessThan(0.5), () => { // thrown out by the hit: they billow, burn, cool from the outside in, rise and break up. i1: way (xyz), how far | i2: size, how fast it rises, cools, delay | i0.w: how long it stays whole
        const q = t.sub(T2).sub(i2.w).toVar(), d = turned(i1.xyz, o.C.x).toVar(), out = burst(q, 12).add(q.max(0).mul(0.1));
        C.assign(o.B.xyz.add(d.mul(out.mul(i1.w).mul(S))).add(vec3(0, q.max(0).mul(i2.y).mul(burst(q, 3).mul(0.7).add(0.5)).mul(S).add(S.mul(2)), 0)));
        C.y.addAssign(dot(d.xz.mul(out).mul(i1.w).mul(S), o.D.xy));
        R.assign(burst(q, 16).mul(q.max(0).mul(0.36).add(1)).mul(i2.x).mul(late(0, 0.01, q))); heat.assign(exp(q.mul(i2.z).negate()).mul(1.3).sub(0.1)); eat.assign(late(i0.w, i0.w.add(0.7).min(AFTER - 0.03), q.add(i2.w))); roll.assign(burst(q, 3).mul(1.5)); ax.assign(normalize(vec3(d.z, 0.001, d.x.negate())));
      }).ElseIf(kind.lessThan(1.5), () => { // left behind by the ball in flight. i1: drift (xyz), when | i2: size, life, -, -
        const q = t.sub(i1.w).toVar(), life = i2.y; C.assign(flight(o, i1.w).sub(heading(o, i1.w).mul(S).mul(3.4)).add(i1.xyz.mul(S).mul(burst(q, 4)))); R.assign(burst(q, 9).mul(i2.x).mul(q.max(0).mul(0.8).add(1)).mul(late(0, 0.01, q)));
        heat.assign(exp(q.mul(-13)).mul(0.95).sub(0.08)); eat.assign(late(life.mul(0.1), life, q)); roll.assign(q.mul(2.5)); ax.assign(heading(o, i1.w)); long.assign(1.55); soft.assign(0.7);
      }).Else(() => { // dust the hit drives out over the ground. i1: way (x, z), how far, how it lags | i2: size, life, height, -
        const q = t.sub(T2 + 0.012).toVar(), d = turned(vec3(i1.x, 0, i1.y), o.C.x).toVar(), out = burst(q, i1.w).mul(i1.z).add(4).mul(S), life = i2.y;
        C.assign(o.B.xyz.add(d.mul(out))); C.y.assign(floorAt(o, C).add(S.mul(q.max(0).mul(3).add(i2.z)))); R.assign(burst(q, 13).mul(i2.x).mul(q.max(0).mul(0.8).add(1)).mul(late(0, 0.01, q)).mul(o.C.w)); tall.assign(0.7); eat.assign(late(life.mul(0.2), life, q)); roll.assign(burst(q, 4).mul(2.6)); ax.assign(normalize(vec3(d.z, 0.001, d.x.negate()))); long.assign(1.7); dust.assign(1); soft.assign(0.9);
      });
      // each stands its own way, then rolls outward as it goes; its lumps swell and sink. As it breaks up, parts of it draw in, each in its own time, its lumps melt together and what is left thins to a wisp
      const a0 = normalize(vec3(sin(seed.mul(71)), cos(seed.mul(53)), sin(seed.mul(31).add(1.7)))), tn = v => spin(spin(v, a0, seed.mul(97)), ax, roll);
      const g = positionGeometry, up = normalize(g).toVar(), melt = clamp(eat.mul(1.25), 0, 0.85).toVar(), n0 = normalize(mix(attribute('nor', 'vec3'), up, melt)).toVar(), size = float(1).toVar();
      If(eat.greaterThan(0), () => {
        const off = vec3(seed.mul(41), t.mul(0.5), seed.mul(17)), e = eat.mul(1.5).sub(0.2).toVar(), part = v => smoothstep(-0.3, 0.3, e.sub(noise(v.mul(1.45).add(off)).mul(0.95).add(0.5))).oneMinus(), [u, v] = across(up), D = 0.14, low = float(0.6);
        size.assign(mix(low, float(1), part(g))); const ru = mix(low, float(1), part(g.add(u.mul(D)))), rv = mix(low, float(1), part(g.add(v.mul(D))));
        n0.assign(normalize(n0.mul(size).sub(u.mul(ru.sub(size)).add(v.mul(rv.sub(size))).mul(0.8 / D)))); size.mulAssign(pow(eat.oneMinus().max(0), 0.62));
      });
      const sw = noise(g.mul(1.5).add(vec3(seed.mul(41), t.mul(1.5), 0))).mul(0.15).add(1), high = tall.mul(eat.mul(select(dust.greaterThan(0), float(-0.6), float(0.55))).add(1)), p0 = tn(mix(g, up.mul(0.84), melt)).toVar(), p1 = p0.add(ax.mul(dot(p0, ax).mul(long.sub(1)))), p = p1.mul(vec3(1, high, 1)).mul(R.mul(S).mul(sw).mul(size)).toVar();
      const n1 = tn(n0).toVar(), n = normalize(n1.sub(ax.mul(dot(n1, ax).mul(long.sub(1).div(long)))).div(vec3(1, high, 1))).toVar(), P = C.add(p).toVar();
      // the fire's light on it, whether or not the view has lamps to spare
      const fire = select(t.lessThan(T2), flight(o, t), o.B.xyz.add(vec3(0, 3.5, 0).mul(S))), to = fire.sub(P).div(S).toVar(), q = t.sub(T2), power = select(t.lessThan(T2), float(0.55), exp(q.mul(-6)).mul(1.5).add(gone(0.15, 1.15, q).mul(0.42)));
      vE.assign(eat); vL.assign(g); vN.assign(n); vK.assign(vec4(attribute('fold', 'float').mul(melt.oneMinus()), seed, max(soft, eat.mul(0.95)), clamp(eat.mul(0.95).add(q.max(0).mul(0.16)), 0, 1))); vH.assign(vec4(heat, dust, max(dot(n, normalize(to)).mul(0.62).add(0.38), 0).mul(power).div(dot(to, to).div(150).add(1)), t));
      return select(eat.lessThan(0.995), P, C);
    })();
    // the skin between the corners is not smooth either
    const skin = normalize(normalize(vN).add(mx_noise_vec3(vL.mul(3.3).add(vK.y.mul(19))).mul(vK.z.mul(-0.26).add(0.4))).add(vec3(0, vK.z, 0))).toVar(); // (light gets into thin smoke from above and evens out its shadow side)
    m.normalNode = normalize(cameraViewMatrix.mul(vec4(skin, 0)).xyz);
    const heatAt = Fn(() => { // how hot the skin is here: folds stay hot longest, edges look coolest
      const n = noise(vL.mul(2.3).add(vec3(vK.y.mul(17), vH.w.mul(-1.6), 0))), k = clamp(vH.x.mul(3), 0, 1), face = clamp(dot(normalize(vN), eye(positionWorld)), 0, 1);
      return vH.x.add(vK.x.sub(0.45).mul(0.3).mul(k)).add(n.mul(0.2)).add(face.sub(0.72).mul(0.42).mul(k));
    })().toVar();
    const lit = smoothstep(0.1, 0.17, heatAt);
    m.colorNode = Fn(() => {
      const n = noise(vL.mul(1.3).add(vK.y.mul(9))).mul(0.5).add(0.5), c = mix(mix(c3(SMOKE.dark), c3(SMOKE.pale), clamp(n.mul(0.4).add(vK.w.mul(0.8)).add(0.08), 0, 1)), c3(SMOKE.dust).mul(n.mul(0.4).add(0.8)), vH.y);
      return c.mul(vK.x.mul(vK.z.mul(0.3).sub(0.45)).add(1)).mul(lit.oneMinus());
    })();
    m.emissiveNode = fireBands(heatAt.mul(0.95), fwidth(heatAt).mul(0.6).add(0.02)).mul(lit).add(c3(hues.ember).mul(vH.z.mul(vK.x.mul(-0.5).add(1))).mul(lit.oneMinus()).mul(mix(float(0.42), float(0.5), vH.y)));
    // its edges are soft where it is thin, and it goes by letting more and more through
    m.opacityNode = Fn(() => { const face = clamp(dot(normalize(vN), eye(positionWorld)), 0, 1); return smoothstep(0, vK.z.mul(vK.z).mul(0.5).add(0.03), face).mul(late(0.5, 1, vE).oneMinus()); })();
    const L = layer('smoke', { ...cut(s), far: cut(far) }, m, 12, (R, q) => { // i0: slot, kind, seed, (how long whole)
      const out = [], many = n => Math.max(3, Math.round(n * Math.min(1, 0.3 + 0.7 * q)));
      const add = (el, n, far, size, up, cool, turn, whole) => { for (let i = 0; i < n; i++) { const a = (i + turn) / n * 6.283 + (R() - 0.5) * 0.4, e = el + (R() - 0.5) * 0.22, c = Math.cos(e); out.push([0, 0, R(), whole * (0.85 + R() * 0.35), Math.cos(a) * c, Math.sin(e), Math.sin(a) * c, far * (0.85 + R() * 0.3), size * (0.82 + R() * 0.4), up * (0.8 + R() * 0.45), cool * (0.85 + R() * 0.3), R() * 0.03]); } };
      add(0.1, many(9), 12.5, 4.5, 2, 5.4, 0, 0.12); add(0.62, many(8), 9.5, 5.7, 9, 3.4, 0.5, 0.4); add(1.1, many(6), 9.5, 5.6, 12, 2.8, 0.2, 0.56); add(1.5, 1, 6, 6.4, 11, 2.3, 0.2, 0.62);
      const tr = many(17); for (let i = 0; i < tr; i++) out.push([0, 1, R(), 0, (R() - 0.5) * 3.4, 0.6 + R() * 3.4, (R() - 0.5) * 3.4, T1 + 0.035 + (i + R() * 0.7) / tr * (FLY - 0.05), 1.35 + R() * 1.15, 0.4 + R() * 0.28, 0, 0]);
      const du = many(24); for (let i = 0; i < du; i++) { const a = (i + R() * 0.8) / du * 6.283; out.push([0, 2, R(), 0, Math.cos(a), Math.sin(a), 14 + R() * 6, 5.5 + R() * 2, 2.1 + R() * 1.7, 0.42 + R() * 0.3, 0.5 + R() * 0.8, 0]); }
      return out;
    }, 0, r => r[1] === 0 ? [T2 + r[11], T2 + Math.min(r[3] + 0.7, AFTER - 0.03)] : r[1] === 1 ? [r[7], r[7] + r[9]] : [T2 + 0.012, T2 + 0.012 + r[9]]);
    L.mesh.castShadow = true; L.mesh.receiveShadow = true;
  }

  // ---------------------------------------------------------------- glow: a ball of shining air
  // Real geometry: a ball (or an egg) round the fire, drawn from its far side. Per pixel: how long the look through it is, thick in
  // the middle and thin outside, and only as far as the first solid thing, so it wraps round smoke and lies on the ground without
  // an edge. It covers what is behind it as much as it shines.
  {
    const s = ball(3), m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, side: THREE.BackSide }); m.premultipliedAlpha = true; m.fog = false;
    const vR = varyingProperty('vec3', 'vFgR'), vP = varyingProperty('vec3', 'vFgP'), vK = varyingProperty('vec4', 'vFgK'); // the eye and this corner, both in the ball's own measure; (strength, heat, mist, -)
    m.positionNode = Fn(() => {
      const o = own(), i0 = I(0), t = o.A.w, S = o.B.w, kind = i0.y, C = vec3(0).toVar(), ax = vec3(0, 1, 0).toVar(), r = vec2(1, 1).toVar(), k = float(0).toVar(), hot = float(0.5).toVar();
      If(kind.lessThan(0.5), () => { // round the ball, drawn out along its way
        const fly = late(T1 - 0.02, T1 + 0.12, t).toVar(), g = late(0.02, 0.34, t).toVar(), h = heading(o, t), beat = sin(t.mul(41)).mul(0.05).add(1); ax.assign(normalize(mix(vec3(0, 1, 0), h, fly)));
        C.assign(flight(o, t).sub(h.mul(fly).mul(S).mul(4))); r.assign(vec2(mix(7.5, 8, fly), mix(7.5, 14.5, fly)).mul(g.mul(0.75).add(0.25)).mul(beat)); k.assign(g.mul(0.92).mul(gone(T2 - 0.005, T2 + 0.01, t))); hot.assign(0.45);
      }).ElseIf(kind.lessThan(1.5), () => { // the hit
        const q = t.sub(T2).toVar(); C.assign(o.B.xyz.add(vec3(0, 4.5, 0).mul(S))); r.assign(vec2(burst(q, 21).mul(29).add(7))); k.assign(late(0, 0.02, q).mul(exp(q.max(0).mul(-4.4))).mul(0.95).sub(0.03).max(0)); hot.assign(gone(0, 0.35, q).mul(0.5).add(0.12));
      }).Else(() => { // the glow of the burnt spot
        const q = t.sub(T2).toVar(); C.assign(o.B.xyz.add(vec3(0, 1.2, 0).mul(S))); r.assign(vec2(19, 9)); k.assign(late(0.05, 0.25, q).mul(gone(0.35, AFTER - 0.1, q)).mul(o.C.w.mul(0.95)).mul(sin(t.mul(23)).mul(0.06).add(1))); hot.assign(0.08);
      });
      r.mulAssign(S); const [a, b] = across(ax), g = positionGeometry.mul(1.06), e = cameraPosition.sub(C).toVar(), P = C.add(a.mul(g.x.mul(r.x))).add(ax.mul(g.y.mul(r.y))).add(b.mul(g.z.mul(r.x))).toVar();
      vR.assign(vec3(dot(e, a).div(r.x), dot(e, ax).div(r.y), dot(e, b).div(r.x))); vP.assign(g); vK.assign(vec4(k, hot, haze(C), 0));
      return k.greaterThan(0.004).select(P, C);
    })();
    const f = Fn(() => {
      const ro = vR, rd = vP.sub(vR).toVar(), solid = behind().div(positionView.z.negate()).toVar(); // (along the look: 0 the eye, 1 this corner, `solid` the first solid thing)
      const a = dot(rd, rd).toVar(), b = dot(ro, rd).toVar(), c = dot(ro, ro).sub(1).toVar(), h = sqrt(max(b.mul(b).sub(a.mul(c)), 0)).toVar(), s1 = b.negate().sub(h).div(a).max(0), s2 = min(b.negate().add(h).div(a), solid).toVar();
      const upTo = x => c.mul(x).add(b.mul(x).mul(x)).add(a.mul(x).mul(x).mul(x).div(3)).negate(), thick = max(upTo(s2).sub(upTo(s1)), 0).mul(sqrt(a)).mul(0.75).mul(s2.greaterThan(s1).select(1, 0)).toVar();
      const soft = thick.mul(thick).mul(0.7).add(thick.mul(0.3)), k = clamp(soft.mul(vK.x), 0, 1).mul(vK.z.oneMinus()).toVar(), w = clamp(thick.mul(0.85).mul(vK.y.add(0.35)).add(vK.y.mul(0.2)), 0, 1);
      const col = mix(c3(hues.glow[0]), mix(c3(hues.glow[1]), c3(hues.glow[2]), smoothstep(0.45, 1, w)), smoothstep(0, 0.5, w));
      return vec4(col.mul(k), k.mul(0.8));
    })();
    m.colorNode = f;
    layer('glow', { at: { position: at3(s.pos) }, idx: s.idx }, m, 4, R => [[0, 0, R(), 0], [0, 1, R(), 0], [0, 2, R(), 0]], 6, r => [[0, T2 + 0.01], [T2, T2 + 0.78], [T2 + 0.05, T2 + AFTER - 0.1]][r[1]]);
  }

  // ---------------------------------------------------------------- sparks
  // Each is a ribbon lying along the way it has just come (so a fast one is long, one that falls bends, one at rest is a dot): it is
  // worked out at nine moments, the head now and the tail a little earlier.
  {
    const SEG = 8, pos = [], idx = []; for (let i = 0; i <= SEG; i++) { const s = Math.pow(i / SEG, 1.5); pos.push(-1, s, 0, 1, s, 0); if (i < SEG) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }); m.premultipliedAlpha = true; m.fog = false;
    const vU = varyingProperty('vec2', 'vFpU'), vK = varyingProperty('vec3', 'vFpK'), DRAG = 4.2; // (across, along); (heat, how solid, -)
    // i0: slot, kind, when it starts, how long it lasts | i1: its own numbers | i2: width, tail (s), heat, seed
    const where = (o, t, S) => { // where it is at time t of its fireball
      const i0 = I(0), i1 = I(1), i2 = I(2), kind = i0.y, q = max(t.sub(i0.z), 0).toVar(), P = vec3(0).toVar();
      If(kind.lessThan(0.5), () => { // thrown out by the hit. i1: speed (xyz), when it lands
        const land = i1.w.add(o.C.w.oneMinus().mul(9)), a = min(q, land).toVar(), e = exp(a.mul(-DRAG)).toVar(), run = e.oneMinus().div(DRAG).toVar(), v = turned(i1.xyz, o.C.x).toVar(), p = vec3(v.x.mul(run), v.y.add(G / DRAG).mul(run).sub(a.mul(G / DRAG)).add(1.6), v.z.mul(run)).toVar();
        const l = max(q.sub(land), 0).toVar(), vy = v.y.add(G / DRAG).mul(e).sub(G / DRAG), r2 = exp(l.mul(-5)).oneMinus().div(5).mul(e).mul(0.55); // (after it: one low hop, then it slides to a stop)
        p.x.addAssign(v.x.mul(r2)); p.z.addAssign(v.z.mul(r2)); p.y.assign(max(select(l.greaterThan(0), vy.mul(-0.34).mul(l).sub(l.mul(l).mul(G / 2)).add(0.25), p.y), select(o.C.w.greaterThan(0.5), float(0.25), float(-999))));
        p.mulAssign(S); P.assign(o.B.xyz.add(p)); P.y.addAssign(dot(p.xz, o.D.xy));
      }).ElseIf(kind.lessThan(1.5), () => { // shed by the ball in flight. i1: speed (xyz), -
        const v = i1.xyz.add(heading(o, i0.z).mul(16)); P.assign(flight(o, i0.z).add(v.mul(burst(q, 1.6).div(1.6)).mul(S))); P.y.subAssign(q.mul(q).mul(G * 0.42).mul(S)); P.y.assign(max(P.y, select(o.C.w.greaterThan(0.5), floorAt(o, P).add(0.3), float(-999))));
      }).ElseIf(kind.lessThan(2.5), () => { // drawn into the hand, round and round. i1: the axis it circles (xyz), how far out it starts
        const u = clamp(q.div(i0.w), 0, 1).toVar(), v = u.oneMinus().toVar(), [a, b] = across(normalize(i1.xyz)), w = i2.w.mul(6.283).add(u.mul(u.mul(0.6).add(0.4)).mul(i2.z.greaterThan(0.95).select(5.4, 3.1))), r = pow(v, 1.25).mul(i1.w).add(v.mul(0.8)).add(1.2).mul(S);
        P.assign(flight(o, t).add(a.mul(cos(w)).add(b.mul(sin(w))).mul(r)));
      }).Else(() => { // carried up from the burnt spot. i1: x, z, how fast up, how far it sways
        const p = turned(vec3(i1.x, 0, i1.y), o.C.x).mul(S).toVar(), w = q.mul(6.5).add(i2.w.mul(6.283)); p.x.addAssign(sin(w).mul(i1.w).mul(q).mul(S)); p.z.addAssign(cos(w.mul(0.8)).mul(i1.w).mul(q).mul(S));
        P.assign(o.B.xyz.add(p)); P.y.assign(floorAt(o, P).add(burst(q, 1.1).div(1.1).mul(i1.z).add(1).mul(S)));
      });
      return P;
    };
    m.positionNode = Fn(() => {
      const o = own(), i0 = I(0), i2 = I(2), t = o.A.w, S = o.B.w, s = positionGeometry.y, q = t.sub(i0.z).toVar(), n = q.div(i0.w).toVar();
      const te = t.sub(min(i2.y, max(q, 0)).mul(s)).toVar(), P = where(o, te, S).toVar(), N = where(o, te.add(0.006), S), dir = N.sub(P).add(vec3(0, 1e-4, 0)).toVar(), look = cameraPosition.sub(P).toVar();
      const over = cross(normalize(dir), normalize(look)).toVar(), wide = normalize(over), px = length(look).mul(2).div(cameraProjectionMatrix.element(1).y).div(screenSize.y); // (px: how much a pixel is out there)
      // (over: one that flies at the eye is seen end on, and thinner, or it would be a square)
      const inwards = i0.y.greaterThan(1.5).and(i0.y.lessThan(2.5)), shape = sin(pow(s, 0.42).mul(Math.PI)), age = select(inwards, late(0, 0.25, n).mul(gone(0.86, 1, n)), late(0, 0.03, n).mul(gone(0.55, 1, n))).toVar();
      const w0 = i2.x.mul(S).mul(shape.max(0.03)).mul(age.mul(0.75).add(0.25)).mul(smoothstep(0, 0.6, length(over)).mul(0.75).add(0.25)), w = max(w0, px.mul(0.62));
      vU.assign(vec2(positionGeometry.x, s)); vK.assign(vec3(i2.z.sub(n.max(0).mul(select(inwards, float(0), float(0.42)))), age.mul(clamp(w0.div(w), 0.35, 1)).mul(haze(P).oneMinus()), 0));
      return P.add(wide.mul(positionGeometry.x).mul(w).mul(n.greaterThan(0).and(n.lessThan(1)).select(1, 0)));
    })();
    const f = Fn(() => {
      const v = abs(vU.x), s = vU.y, edge = gone(float(1).sub(fwidth(vU.x).mul(1.4)).min(0.9), 1, v), h = vK.x.sub(s.mul(0.5)).sub(v.mul(v).mul(0.44)), k = edge.mul(vK.y).mul(pow(s.oneMinus(), 0.55));
      return vec4(fireBands(h, float(0.05)).mul(k), k.mul(0.92));
    })();
    m.colorNode = f;
    // when a spark thrown up at vy comes down again on level ground
    const lands = vy => { let a = 0.02, b = 6; const y = t => (vy + G / DRAG) * (1 - Math.exp(-DRAG * t)) / DRAG - t * G / DRAG + 1.35; for (let i = 0; i < 40; i++) { const c = (a + b) / 2; if (y(c) > 0) a = c; else b = c; } return a; };
    layer('sparks', { at: { position: at3(new Float32Array(pos)) }, idx }, m, 12, (R, q) => {
      const out = [], many = (n, least) => Math.max(least, Math.round(n * q)), r = (a, b) => a + (b - a) * R();
      for (let i = 0, n = many(72, 18); i < n; i++) { const a = (i + R()) / n * 6.283, e = i % 3 === 0 ? r(0.85, 1.45) : r(0.1, 0.9), sp = r(95, 250), vy = Math.sin(e) * sp, big = R() < 0.22; out.push([0, 0, T2 + r(0, 0.025), r(0.35, 1.2), Math.cos(a) * Math.cos(e) * sp, vy, Math.sin(a) * Math.cos(e) * sp, lands(vy), big ? r(0.42, 0.6) : r(0.2, 0.36), r(0.04, 0.075), r(0.8, 1.02), R()]); }
      for (let i = 0, n = many(38, 8); i < n; i++) { const a = R() * 6.283, sp = r(6, 26); out.push([0, 1, T1 + 0.01 + (i + R()) / n * (FLY - 0.03), r(0.3, 0.6), Math.cos(a) * sp, r(-6, 24), Math.sin(a) * sp, 0, r(0.3, 0.55), r(0.05, 0.085), r(0.72, 0.98), R()]); }
      for (let i = 0, n = many(24, 8); i < n; i++) { const y = r(-1, 1), a = R() * 6.283, c = Math.sqrt(1 - y * y), st = r(0, 0.17); out.push([0, 2, st, r(0.17, 0.24), Math.cos(a) * c, y, Math.sin(a) * c, r(7, 13), r(0.17, 0.3), r(0.05, 0.075), r(0.65, 0.9), R()]); }
      for (let i = 0, n = q < 0.5 ? 2 : 4; i < n; i++) { const a = i / n * 6.283 + r(0, 0.6); out.push([0, 2, 0.03 + i * 0.035, 0.3 - i * 0.02, Math.cos(a) * 0.75, i % 2 ? 0.8 : -0.8, Math.sin(a) * 0.75, r(5.5, 7), r(0.75, 1), 0.12, 0.98, i / n + r(0, 0.1)]); } // (broad ribbons of flame round the hand)
      for (let i = 0, n = many(26, 6); i < n; i++) { const a = R() * 6.283, d = Math.sqrt(R()) * 9; out.push([0, 3, T2 + r(0.12, 0.62), r(0.45, 0.72), Math.cos(a) * d, Math.sin(a) * d, r(14, 30), r(3, 9), r(0.28, 0.5), r(0.05, 0.08), r(0.66, 0.95), R()]); }
      return out;
    }, 7, r => [r[2], r[2] + r[3]]);
  }

  // ---------------------------------------------------------------- heat: the picture behind it, bent
  let bent = null;
  {
    const s = ball(5), m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false }); m.fog = false;
    const vN = varyingProperty('vec3', 'vFhN'), vK = varyingProperty('vec4', 'vFhK'), vW = varyingProperty('vec3', 'vFhW'); // normal in the view; (how far it bends in world px, kind, time, how big a world px is on the screen)
    m.positionNode = Fn(() => {
      const o = own(), i0 = I(0), t = o.A.w.sub(T2).toVar(), S = o.B.w, C = vec3(0).toVar(), r = vec3(0).toVar(), k = float(0).toVar();
      If(i0.y.lessThan(0.5), () => { C.assign(o.B.xyz.add(vec3(0, 3, 0).mul(S))); r.assign(vec3(burst(t, 8.5).mul(33).add(5))); k.assign(late(0, 0.02, t).mul(gone(0.06, 0.32, t)).mul(2.4)); })
        .Else(() => { C.assign(o.B.xyz.add(vec3(0, t.mul(7).add(7), 0).mul(S))); r.assign(vec3(12, 15, 12)); k.assign(late(0.16, 0.4, t).mul(gone(0.5, AFTER - 0.05, t)).mul(0.8)); });
      const g = positionGeometry, P = C.add(g.mul(r).mul(S)).toVar(), n = normalize(g.div(r.max(0.001)));
      vN.assign(cameraViewMatrix.mul(vec4(n, 0)).xyz); vK.assign(vec4(k.mul(S), i0.y, t, cameraProjectionMatrix.element(1).y.div(length(cameraPosition.sub(P))).mul(0.5))); vW.assign(P.sub(o.B.xyz).div(S));
      return k.greaterThan(0.01).select(P, C);
    })();
    m.colorNode = Fn(() => {
      const n = normalize(vN).toVar(), f = clamp(n.z, 0, 1).toVar(), off = vec2(0).toVar();
      If(vK.y.lessThan(0.5), () => { const e = length(n.xy); off.assign(n.xy.mul(late(0.3, 0.76, e)).mul(gone(0.72, 1, e)).mul(late(0, 7, vW.y))); }) // a shell: strongest a little inside its rim, nothing on the rim itself
        .Else(() => { const q = vec3(vW.x.mul(0.55), vW.y.mul(0.36).sub(vK.z.mul(6.5)), vW.z.mul(0.55)); off.assign(vec2(noise(q), noise(q.add(17.3))).mul(late(0.1, 0.85, f)).mul(late(0, 5, vW.y))); });
      off.mulAssign(vK.x); const d = off.mul(vK.w).mul(vec2(screenSize.y.div(screenSize.x), 1)); // (in shares of the picture; its y runs down)
      return vec4(under(clamp(screenUV.sub(vec2(d.x, d.y.negate())), 0.001, 0.999)), smoothstep(0, 0.16, length(off))); // (where nothing bends nothing is drawn, so two of them may overlap)
    })();
    bent = layer('heat', { at: { position: at3(s.pos) }, idx: s.idx }, m, 4, () => [[0, 0, 0, 0], [0, 1, 0, 0]], 12, r => r[1] === 0 ? [T2, T2 + 0.32] : [T2 + 0.16, T2 + AFTER - 0.05]);
  }

  // ---------------------------------------------------------------- scorch: one mesh a slot, laid over the ground as it is there
  const RINGS = 11, ROUND = 30, WIDE = 25, marks = [];
  {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }); m.premultipliedAlpha = true; m.fog = false;
    const vQ = varyingProperty('vec2', 'vFmQ'), vK = varyingProperty('vec4', 'vFmK'); // place from the middle at size 1; (time since the hit, seed, mist, -)
    m.positionNode = Fn(() => { const o = own(), p = positionGeometry; vQ.assign(p.xz.sub(o.B.xz).div(o.B.w)); vK.assign(vec4(o.A.w.sub(T2), o.C.y, haze(o.B.xyz), 0)); return p; })();
    const f = Fn(() => {
      const q = vQ, t = vK.x, seed = vK.y.mul(43), r = length(q).toVar(), d = q.div(max(r, 0.01)).toVar();
      // the burnt spot's edge: uneven, with rays where the fire was thrown out
      const ray = noise(vec3(d.mul(4.6), seed)), wave = noise(vec3(d.mul(1.6), seed.add(5))), grain = noise(vec3(q.mul(0.33), seed.add(9))).toVar(), out = burst(t, 30), rim = wave.mul(1.6).add(max(ray, 0).mul(5.4)).add(10.6).mul(out.mul(0.6).add(0.4)).toVar(), n = r.add(grain.mul(1.7)).div(rim).toVar();
      const soot = gone(0.62, 1, n).toVar(), fade = gone(0.72, AFTER, t).toVar();
      // cracks: the lines between the cells of a cracked crust, bent a little
      const w = mx_worley_noise_vec2(q.mul(0.3).add(vec2(grain, wave).mul(0.35)).add(seed)), line = gone(0.02, 0.17, w.y.sub(w.x)).toVar();
      const heat = n.oneMinus().max(0).mul(0.8).add(0.42).mul(exp(t.max(0).mul(-1.35))).mul(gone(0.55, 1.18, t)).toVar(), melt = exp(t.max(0).mul(-7)).mul(gone(0.25, 0.85, n)).toVar();
      const h = max(line.mul(heat).mul(1.15).mul(gone(0.8, 1, n)), melt.mul(1.1).add(grain.mul(0.16).mul(melt))).toVar(), hot = smoothstep(0.13, 0.24, h).toVar();
      // ash: pale flakes round the rim (they are what shows of it on a dark floor)
      const flake = noise(vec3(q.mul(1.15), seed.add(21))).add(noise(vec3(q.mul(2.6), seed)).mul(0.5)), ash = smoothstep(0.2, 0.34, flake).mul(late(0.5, 0.72, n)).mul(gone(0.92, 1.12, n)).mul(late(0.03, 0.2, t)).toVar();
      // the ring of fire that runs out over the ground
      const at = burst(t, 11).mul(21).add(3), k = gone(0.05, 0.27, t).mul(late(0, 0.01, t)).toVar(), x = r.add(grain.mul(1.3)).add(ray.mul(0.9)).sub(at).div(k.mul(4.6).add(1)).toVar(), ring = gone(0, 0.16, x).mul(late(-1, -0.05, x).pow(1.7)).mul(k).mul(clamp(wave.mul(1.2).add(ray.mul(0.8)).add(0.85), 0.15, 1)).toVar();
      const c = mix(c3([0.02, 0.015, 0.012]), c3([0.4, 0.365, 0.33]), ash.mul(0.8)).toVar(), a = max(soot.mul(0.93), ash.mul(0.75)).toVar();
      c.assign(mix(c, fireBands(h.mul(0.92), float(0.045)), hot)); a.assign(max(a, hot)); c.assign(mix(c, fireBands(x.mul(0.35).add(0.72).mul(k.mul(0.4).add(0.6)), float(0.07)), ring)); a.assign(max(a, ring));
      a.mulAssign(fade.mul(t.greaterThan(0).select(1, 0)).mul(vK.z.oneMinus())); return vec4(c.mul(a), a);
    })();
    m.colorNode = f;
    const idx = []; for (let j = 0; j < ROUND; j++) idx.push(0, 1 + (j + 1) % ROUND, 1 + j);
    for (let i = 0; i < RINGS - 1; i++) for (let j = 0; j < ROUND; j++) { const a = 1 + i * ROUND + j, b = 1 + i * ROUND + (j + 1) % ROUND, c = a + ROUND, d = b + ROUND; idx.push(a, b, c, b, d, c); }
    const ix = new THREE.BufferAttribute(new Uint16Array(idx), 1);
    for (let s = 0; s < CAP; s++) {
      const g = new THREE.InstancedBufferGeometry(), p = new THREE.BufferAttribute(new Float32Array((1 + RINGS * ROUND) * 3), 3); g.setAttribute('position', p); g.setAttribute('i0', new THREE.InstancedBufferAttribute(new Float32Array([s, 0, 0, 0]), 4)); g.setIndex(ix); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
      const me = new THREE.Mesh(g, m); me.frustumCulled = false; me.visible = false; me.renderOrder = 3; me.name = 'fireball scorch'; scene.add(me); marks.push(me);
    }
  }
  const lay = (s, x, z, S) => {
    const p = marks[s].geometry.attributes.position, a = p.array; let k = 0; const put = (px, pz) => { a[k++] = px; a[k++] = groundY(px, pz) + 0.12; a[k++] = pz; };
    put(x, z); for (let i = 1; i <= RINGS; i++) for (let j = 0; j < ROUND; j++) { const r = WIDE * S * Math.pow(i / RINGS, 1.15), q = (j + (i % 2) * 0.5) / ROUND * Math.PI * 2; put(x + Math.cos(q) * r, z + Math.sin(q) * r); }
    p.needsUpdate = true;
  };
  for (const L of layers) L.fill();

  // ---------------------------------------------------------------- light and shake, on the processor
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  // where the ball is (as `flight` above)
  const place = (f, t, out) => {
    const q = Math.min(1, Math.max(0, (t - T1) / FLY)), u = q * (q * 0.4 + 0.6), v = 1 - u, a = f.from, b = f.to, dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, l = Math.hypot(dx, dy, dz) || 1, k = u - ss(0.14, T1, t) * v * v * v * f.size * 2.6 / l;
    out.x = a.x + dx * k; out.y = a.y + dy * k + f.arc * 4 * u * v; out.z = a.z + dz * k; return out;
  };
  const spot = { x: 0, y: 0, z: 0 }, tint = new THREE.Color();
  function shine(f) {
    const t = f.t; let p = 0, range = 60, deep = 0;
    if (t < T2) { place(f, t, spot); const g = ss(0.04, T1, t); p = g * (0.6 + 0.07 * Math.sin(t * 47) + 0.05 * Math.sin(t * 83)); range = 60 + 20 * g; spot.y += 2.5 * f.size; } // (over the ball: what is right under it is lit, not burnt white)
    else { const q = t - T2; spot.x = f.to.x; spot.z = f.to.z; spot.y = f.to.y + (13 + 5 * ss(0, 0.3, q)) * f.size + (opt.lampUp || 0) * (1 - ss(0.06, 0.24, q)); p = ss(0, 0.03, q) * (1.9 * Math.exp(-q * 6.5) + 0.34 * (1 - ss(0.15, AFTER - 0.1, q)) * (1 + 0.14 * Math.sin(t * 31) + 0.1 * Math.sin(t * 57 + 1))); range = 95; deep = ss(0.05, 0.6, q); }
    if (!on.light) p = 0; p *= f.size * f.size * f.ebb; // (half as big and half as far away: a quarter of the light looks the same)
    if (!f.lamp && p > 0.01 && opt.lamp) f.lamp = opt.lamp(t > T2 && t < T2 + 0.1);
    if (f.lamp && f.lamp.set(spot.x, spot.y, spot.z, tint.copy(LAMP.warm).lerp(LAMP.deep, deep), p, range * Math.sqrt(f.size)) === false) f.lamp = null; // (a stronger flash took it)
  }

  const drop = f => { live[f.slot] = null; if (f.lamp) { f.lamp.free(); f.lamp = null; } f.done = true; };
  // the ground at the hit: its slope, and the burnt spot laid over it
  const settle = f => {
    const { x, z } = f.to, e = 5 * f.size; f.slope = f.air ? [0, 0] : [(groundY(x + e, z) - groundY(x - e, z)) / (2 * e), (groundY(x, z + e) - groundY(x, z - e)) / (2 * e)];
  };
  const api = {
    on, LAYERS,
    // how much of it to draw (0 .. 1: the graphics level's share of particles), and whether the picture is bent (it costs a copy of it)
    level(k, bend = true) { bends = bend; if (k !== share) { share = k; for (const L of layers) L.fill(); } },
    // seen from far off (or on a slow graphics card): flames and smoke in the coarser cut
    far(v) { coarse = v; },
    // a fireball from `from` (the hand) to `to` (a spot on the ground, or on whatever it hits), both { x, y, z }, or null when there are as
    // many as can be and none of them is nearly over. size: 1 blows out about 28 px wide. begin: at what moment of its own time it
    // starts (0; 0.4: as it leaves the hand). lead: how long until it hits (0.9 s: at its own pace). arc: how high it flies over
    // the straight line. air: it hits nothing on the ground (an aircraft, a ship): no scorch, no dust, no flames left there.
    // onImpact({ x, y, z, ...tag }) is called at the hit. What it returns may be steered until then: move `from` while it is in the
    // hand and `to` all the way; rate: how fast its time runs up to the hit; wait: a moment it does not pass (it hangs there,
    // flickering); out = true: it dies down (in the hand, when there is nobody to throw it at)
    cast({ from, to, size = 1, begin = 0, lead = HIT - begin, arc = null, air = false, onImpact = null, tag = null, seed = null }) {
      let s = live.indexOf(null); if (s < 0) { for (let i = 0; i < CAP; i++) if (live[i].t > T2 + 0.55 && (s < 0 || live[i].t > live[s].t)) s = i; if (s < 0) return null; drop(live[s]); }
      const n = seed == null ? Math.random() : seed, d = Math.hypot(to.x - from.x, to.z - from.z);
      const f = { slot: s, t: begin, rate: lead > 0 ? (HIT - begin) / lead : 1, wait: Infinity, hung: 0, out: false, ebb: 1, from: { ...from }, to: { ...to }, size, air, arc: arc == null ? d * 0.12 : arc, turn: n * 6.283, seed: n, onImpact, tag, lamp: null, done: false, laid: false, id: ++born, slope: [0, 0] };
      live[s] = f; settle(f); return f;
    },
    // the hit alone (its flash, smoke, sparks, scorch), now
    burst(o) { return api.cast({ ...o, from: o.from || { x: o.to.x - 20, y: o.to.y + 10, z: o.to.z }, begin: HIT }); },
    get free() { let n = 0; for (const f of live) if (!f || f.t > T2 + 0.55) n++; return n; }, // how many more there may be
    // to time t of a fireball (nothing is played on the way: no shake, no onImpact)
    seek(f, t) { f.t = Math.min(TOTAL - 1e-4, Math.max(0, t)); if (f.done && !live[f.slot]) { f.done = f.laid = false; live[f.slot] = f; } },
    step(dt) {
      shown.fill(-1);
      for (const f of live) {
        if (!f) continue; const was = f.t; let t = was;
        if (was > HIT) t += dt; else { t += dt * f.rate; if (t > f.wait) { t = Math.max(was, f.wait); f.hung += dt; } else if (t > HIT) t = HIT + (t - HIT) / f.rate; }
        f.t = t; if (f.out && (f.ebb -= dt / 0.18) <= 0) { drop(f); continue; }
        if (dt > 0 && was <= HIT && t > HIT) { settle(f); f.laid = false; if (on.shake && opt.shake) opt.shake(0.28 * f.size, f.to.x, f.to.y, f.to.z); if (f.onImpact) f.onImpact({ ...f.to, ...f.tag }); }
        if (t >= TOTAL) { drop(f); continue; }
        if (t > T2 && !f.laid && !f.air) { f.laid = true; lay(f.slot, f.to.x, f.to.z, f.size); }
        const s = f.slot; shown[s] = f.hung && t >= f.wait ? t - 0.05 * (0.5 - 0.5 * Math.cos(f.hung * 11)) : t; shine(f); // (waiting, it flickers)
        uA.array[s].set(f.from.x, f.from.y, f.from.z, shown[s]); uB.array[s].set(f.to.x, f.to.y, f.to.z, f.size * f.ebb); uC.array[s].set(f.turn, f.seed, f.arc, f.air ? 0 : 1); uD.array[s].set(f.slope[0], f.slope[1], 0, 0);
      }
      for (let s = 0; s < CAP; s++) { const f = live[s], m = marks[s], v = !!f && f.t > T2 && !f.air && on.scorch; m.visible = v; m.geometry.instanceCount = v ? 1 : 0; }
      for (const L of layers) L.draw(on[L.of || L.name] && (L !== bent || bends));
    },
    // where it is now
    at(f, out = {}) { return place(f, Math.min(f.t, HIT), out); },
    // how far the view is shaken at time t of a fireball, -1 .. 1 each way (for a page that has no shake of its own)
    jolt(f, k = 1) { const q = f.t - T2; if (q <= 0 || q > 0.32 || !on.shake) return [0, 0]; const a = (1 - q / 0.32) ** 2 * k; return [Math.sin(q * 96 + 0.6) * a, Math.cos(q * 78) * a]; },
    clear() { for (const f of live) if (f) drop(f); api.step(0); },
    get live() { return live.filter(Boolean); },
    stats() { return { live: api.live.length, tris: layers.reduce((n, L) => n + (L.mesh.visible ? L.mesh.geometry.index.count / 3 * L.mesh.geometry.instanceCount : 0), 0), draws: layers.filter(L => L.mesh.visible).length + marks.filter(m => m.visible).length }; },
    meshes: () => layers.map(L => L.mesh).concat(marks)
  };
  api.step(0);
  return api;
}
