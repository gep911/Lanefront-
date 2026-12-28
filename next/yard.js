// Lanefront "next" renderer: the yards, the ground and the life between a player's own buildings. View only: it reads where the
// buildings stand and works everything else out from that, so it fits however a base is built.
//
//   plan     from the standing buildings: a plot under each, a street from the HQ to the gate in the wall ground, a path from every
//            door to the nearest way (one tree of shortest ways, so they run together like trodden ways do)
//   control  the plan as a small picture a base (2 px of the battlefield a texel): how far a spot lies inside the street, a path, a
//            plot, and how much it lies in the shade of a wall's foot
//   look     the ground's own shader reads it (world.js groundMaterial) and lays the Age's grounds there: tools/next-yard/bake-yard.py
//            paints them (assets/next/yard-a1.json ...). An Age change only swaps pictures and numbers, never a shader
//   pieces   what stands on it: kerbs, the base's edge, what the street is laid with, stores and tents and trees on free ground
//            (yard-parts.js), all of it melted into a few meshes a base
// Work is cut into slices: a new building costs a millisecond or two a frame for a few frames.
import * as THREE from 'three/webgpu';
import { abs, atan, exp, float, floor, fract, int, length, max, min, mix, pow, select, sin, smoothstep, texture, uniform, vec2, vec3 } from 'three/tsl';
import { pictureOf } from './unpack.js';
import { createParts, fetchYard } from './yard-parts.js';
import { GA, GB, TILE } from './turf.js';

const TEX = 2, PAD = 72, SIDE = 26, RANGE = 24, OUT = 148; // control: px a texel; how far it reaches past the front and past the other edges; px it can tell from an edge; how far past a long side with land beside it (lanes and fields run on there)
// Where water lies behind a base and along one of its long sides (the coast, the island) the yard runs down to the shore, past the last row
// of buildings: how far it is laid out behind the land's first line, and beyond the rows
const BEACH = 50, STRAND = 34;
const sstep = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t), clampN = (v, a, b) => v < a ? a : v > b ? b : v;
export const hash2 = (a, b, c = 0) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647 - 5712); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };

// How each Age's yard is laid out and worn. street: half its width, side: a side street's (a path many doors share); path: a path's at
// least; wander: how far a way strays from the straight; rut: [how deep, how far from the middle]; wet: puddles; bare: open ground worn
// bare [everywhere, near ways and walls, in patches]; paved: that ground is laid with slabs, and the grass beyond them is not
// trodden brown at the yard's edge: they are an apron of APRON px along every way and round every plot, with a kerb, painted lines and mown grass beyond; lane: its paths are laid like the street;
// crisp: the street's edge (px it fades over); warp: loose ground is bent a little so its tile does not show; light: how light path,
// street, apron and open ground are drawn; soil: grass on the crown of the lanes, mud, how deep the lanes are rutted, how ragged a plot's edge is; calm: how much of the open ground's paint is seen (the rest is its mean)
const LOOKS = {
  1: { street: 9, side: 5.6, path: 4.7, wander: 3, rut: [0.75, 4], wet: 0.8, bare: [0.2, 0.74, 1.05], paved: 0, crisp: 1.6, warp: 1, light: [2.3, 2.15, 2.6, 1.34], soil: [0.8, 0.3, 0.85, 2.6] },
  2: { street: 9.5, side: 5.8, path: 4.6, wander: 2.4, rut: [0.45, 4.2], wet: 0.6, bare: [0.2, 0.72, 1.05], paved: 0, crisp: 1, warp: 1, light: [1.8, 2.5, 2.8, 1.28], soil: [0.65, 0.26, 0.8, 1.8] },
  3: { street: 10, side: 6, path: 4.9, wander: 1.8, rut: [0.95, 4.8], wet: 1, bare: [0.4, 0.62, 0.8], paved: 0, crisp: 2.2, warp: 1, light: [1.5, 1.5, 1.6, 1.6], soil: [0.2, 0.5, 0.85, 2] },
  4: { street: 11, side: 6.2, path: 4.2, wander: 0.5, rut: [0.3, 5], wet: 0.55, bare: [0.1, 0.78, 0.6], paved: 1, lane: 1, crisp: 0.5, warp: 0, light: [1.3, 1.3, 1.3, 1.36], soil: [0, 0.26, 0.4, 0.9], calm: 0.8 },
  5: { street: 11.5, side: 6.4, path: 4.2, wander: 0.8, rut: [0.2, 5.2], wet: 0.6, bare: [0.1, 0.8, 0.8], paved: 1, crisp: 0.9, warp: 0, light: [2.7, 3, 3, 2.3], soil: [0, 0.24, 0.4, 0.9], calm: 0.8 }
};
const APRON = 14.6;
const TRUNK = 4; // as many doors share a stretch of path: it is laid as a side street
// The HQ's square. most: how far it reaches at most before the HQ, behind it and to either side (what stands there keeps its place: the square
// takes what is left). Its stone, Age by Age: field: which of the painted grounds lies in it; fine: how much smaller it is drawn than on the page;
// tone: how light it is; warm: how far its paint is drawn to one warm stone; seam: how dark the lines between its panels are, and how far apart;
// band: the dressed stone of its rim, its rings and the way from the HQ's gate; street: how much smaller the streets' own stone is drawn
const SQUARE = { most: [96, 16, 54], cut: 24 };
const PLAZA = {
  1: { field: 1, fine: 1, tone: 2.2, warm: 0.4, seam: [0, 26], band: [0.235, 0.175, 0.125], street: 1 },
  2: { field: 1, fine: 1, tone: 2.6, warm: 0.4, seam: [0.1, 26], band: [0.25, 0.155, 0.11], street: 1 },
  3: { field: 1, fine: 1, tone: 1.6, warm: 0.4, seam: [0.16, 32], band: [0.21, 0.145, 0.11], street: 1 },
  4: { field: 2, fine: 1, tone: 1.5, warm: 0.4, seam: [0.3, 32], band: [0.13, 0.17, 0.25], street: 1 },
  5: { field: 1, fine: 1, tone: 3.6, warm: 0.4, seam: [0, 32], band: [0.3, 0.205, 0.095], street: 1 }
};

// ---------------------------------------------------------------- the painted grounds: a pack -> two texture arrays, colour (height in its alpha) and relief
const packs = new Map();
function arrayTex(data, n, d, format, srgb) {
  const t = new THREE.DataArrayTexture(data, n, n, d); t.format = format; t.type = THREE.UnsignedByteType; if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
const plain = (d, rgb) => { const a = new Uint8Array(4 * 4 * d * 4), r = new Uint8Array(4 * 4 * d * 2).fill(128); for (let i = 0; i < a.length; i += 4) { a[i] = rgb[0]; a[i + 1] = rgb[1]; a[i + 2] = rgb[2]; a[i + 3] = 128; } return { look: arrayTex(a, 4, d, THREE.RGBAFormat, true), rel: arrayTex(r, 4, d, THREE.RGFormat) }; };
let EMPTY = null;
const breathe = () => new Promise(ok => setTimeout(ok));
async function loadGround(name) {
  if (packs.has(name)) return packs.get(name);
  const job = (async () => {
    const P = await fetchYard(name), n = P.size, d = P.tiles, across = d > 1 ? 2 : 1;
    const read = async v => { const q = pictureOf(v), b = await createImageBitmap(new Blob([q.u8], { type: q.type }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), c = document.createElement('canvas'); c.width = c.height = n * across; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(b, 0, 0); if (b.close) b.close(); return x; };
    const L = await read(P.look); await breathe(); const H = await read(P.high), A = new Uint8Array(n * n * 4 * d), R = new Uint8Array(n * n * 2 * d);
    for (let t = 0; t < d; t++) {
      await breathe(); const ox = (t % across) * n, oy = ((t / across) | 0) * n, a = L.getImageData(ox, oy, n, n).data, h = H.getImageData(ox, oy, n, n).data, k = P.deep[t] * 4 / 255, m = n - 1, o = t * n * n;
      for (let j = 0; j < n; j++) {
        if (j % 128 === 127) await breathe();
        const u = ((j - 1) & m) * n, v = ((j + 1) & m) * n, r = j * n;
        for (let i = 0; i < n; i++) {
          const p = r + i, q = p * 4, w = (o + p) * 4, sx = (h[(r + ((i + 1) & m)) * 4] - h[(r + ((i - 1) & m)) * 4]) * k, sy = (h[(v + i) * 4] - h[(u + i) * 4]) * k, l = 127 / Math.sqrt(1 + sx * sx + sy * sy);
          A[w] = a[q]; A[w + 1] = a[q + 1]; A[w + 2] = a[q + 2]; A[w + 3] = h[q]; R[(o + p) * 2] = 128 + sx * l; R[(o + p) * 2 + 1] = 128 + sy * l;
        }
      }
    }
    const mean = [0, 0, 0], o3 = (d - 1) * n * n * 4; let m = 0; for (let k = o3; k < o3 + n * n * 4; k += 4 * 37, m++) for (let c = 0; c < 3; c++) mean[c] += Math.pow(A[k + c] / 255, 2.2); // (the open ground's own colour: its paint is drawn a little calmer than it is)
    return { look: arrayTex(A, n, d, THREE.RGBAFormat, true), rel: arrayTex(R, n, d, THREE.RGFormat), mean: mean.map(v => v / m) };
  })();
  packs.set(name, job); job.catch(e => { packs.delete(name); console.warn('next view: the yards keep a plain ground', e); });
  return job;
}

// ---------------------------------------------------------------- shortest ways over a grid (a small heap of its own)
function ways(n, from, next) { // next(k, go): calls go(neighbour, cost)
  const D = new Float64Array(n).fill(1e9), /* (not Float32: a rounded sum looks shorter than itself and the search never ends) */ by = new Int32Array(n).fill(-1), H = [], K = [];
  const up = (k, d) => { let i = H.length; H.push(k); K.push(d); while (i) { const p = (i - 1) >> 1; if (K[p] <= d) break; H[i] = H[p]; K[i] = K[p]; i = p; } H[i] = k; K[i] = d; };
  const pop = () => { const k = H[0], d = K[0], a = H.pop(), b = K.pop(), m = H.length; if (m) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= m) break; if (c + 1 < m && K[c + 1] < K[c]) c++; if (K[c] >= b) break; H[i] = H[c]; K[i] = K[c]; i = c; } H[i] = a; K[i] = b; } return [k, d]; };
  for (const k of from) { D[k] = 0; up(k, 0); }
  while (H.length) { const [k, d] = pop(); if (d > D[k]) continue; next(k, (q, c) => { const e = d + c; if (e < D[q]) { D[q] = e; by[q] = k; up(q, e); } }); }
  return { D, by };
}
const round = (P, times) => { for (let t = 0; t < times; t++) { const Q = [P[0]]; for (let i = 0; i + 1 < P.length; i++) { const a = P[i], b = P[i + 1], m = f => a.map((v, k) => v + (b[k] - v) * f); if (i) Q.push(m(0.25)); if (i + 2 < P.length) Q.push(m(0.75)); } Q.push(P[P.length - 1]); P = Q; } return P; };

// w: { grp, S, X, Z, noise, detail, hS, natural (world.js) ... }
export function createYards(w) {
  const { grp, S, noise, detail } = w;
  if (!EMPTY) EMPTY = plain(4, [128, 116, 98]);
  let bases = [], real = null;
  const parts = createParts(w);

  // ---------------------------------------------------------------- the look: what the ground's shader does inside a base
  function base(side, k) {
    const oy = k * (S.BASE_DY || 0), front = S.FRONT_X || S.BUILD_X, land = (S.LAND_X || 0) - (S.LAND_X ? BEACH : 0), band = S.LAND_X && S.landBand ? S.landBand({ base: k }) : null;
    const shut = !S.LAND_X && S.BASES > 1 && { north: k > 0, south: k < S.BASES - 1 }, half = ((S.BASE_DY || 0) - (S.LANE_H || 736)) / 2; // (the valleys: a ridge stands on the sides that face another base; the yard runs up to its middle line)
    const sea = band && { north: band[0] < oy, south: band[1] > oy + 720 }, v0 = sea && sea.north ? 32 - STRAND : 32, v1 = sea && sea.south ? 704 + STRAND : 704; // (the rows of the yard)
    const x0 = side ? S.W - front - PAD : Math.max(0, land - SIDE), x1 = side ? Math.min(S.W, S.W - land + SIDE) : front + PAD, y0 = shut && shut.north ? oy - half : oy + v0 - 4 - (sea && sea.north ? SIDE : OUT), y1 = shut && shut.south ? oy + (S.LANE_H || 736) + half : oy + v1 + 4 + (sea && sea.south ? SIDE : OUT);
    const nx = Math.ceil((x1 - x0) / TEX), ny = Math.ceil((y1 - y0) / TEX), data = new Uint8Array(nx * ny * 4), ctl = new THREE.DataTexture(data, nx, ny, THREE.RGBAFormat, THREE.UnsignedByteType);
    ctl.magFilter = ctl.minFilter = THREE.LinearFilter; ctl.wrapS = ctl.wrapT = THREE.ClampToEdgeWrapping; ctl.needsUpdate = true;
    const B = { side, k, oy, x0, y0, nx, ny, data, ctl, sea, shut, v0, v1, age: 0, look: LOOKS[1], sig: null, job: null, mesh: null, plan: null, dir: side ? -1 : 1 };
    const u = B.u = {
      at: uniform(new THREE.Vector4(x0 - S.W / 2, y0 - S.MID, 1 / (nx * TEX), 1 / (ny * TEX))),
      box: uniform(new THREE.Vector4((side ? S.W - front : land) - S.W / 2, oy + v0 - (sea && sea.north ? 32 : 0) - S.MID, (side ? S.W - land : front) - S.W / 2, oy + v1 + (sea && sea.south ? 32 : 0) - S.MID)), // the yard with its wall ground
      wall: uniform(new THREE.Vector4((side ? S.W - S.BUILD_X : S.BUILD_X) - S.W / 2, B.dir, front - S.BUILD_X, 0)),
      way: uniform(new THREE.Vector4(7, 0.5, 3.4, 0.8)), bare: uniform(new THREE.Vector4(0.1, 0.6, 1.5, 0)), edge: uniform(new THREE.Vector4(1.6, 1, 0, 0)), soil: uniform(new THREE.Vector4(0.5, 0.3, 1, 1)), light: uniform(new THREE.Vector4(1, 1, 1, 1)), mean: uniform(new THREE.Vector4(0.2, 0.17, 0.12, 0.6)), sea: uniform(S.LAND_X ? 1 : 0), on: uniform(0),
      sq: uniform(new THREE.Vector4(0, 0, -1e4, -1e4)), sm: uniform(new THREE.Vector4(0, 0, 16, 0)), sqp: uniform(new THREE.Vector4(1, 1, 1, 1)), sqs: uniform(new THREE.Vector4(0, 26, 0.4, 1)), sqc: uniform(new THREE.Vector4(0.4, 0.35, 0.3, 0)) // (the HQ's square: its middle and half its size; its monument, the ring round it, is there one; its stone)
    };
    B.lookT = texture(EMPTY.look); B.relT = texture(EMPTY.rel);
    B.shade = ({ turf, wp }) => { // turf: the land's own ground there (turf.js), which the yard's lies on
      const q = wp.xz, C = texture(ctl, q.sub(u.at.xy).mul(u.at.zw)), sd = C.rgb.sub(128 / 255).mul(255 / 127 * RANGE);
      const n0 = texture(noise, q.mul(1 / 170).add(0.13)), n1 = texture(noise, q.mul(1 / 62).add(0.47)), d0 = texture(detail, q.mul(1 / 46)), d1 = texture(detail, q.mul(1 / 103).add(0.61)), rag = d0.r.sub(0.5).add(d1.r.sub(0.5)); // (about -0.6 .. 0.6)
      // how far inside the yard, and where across the wall ground: a drove the armies have worn along the front, never straight, frayed out
      // at both ends, with the ruts of two carts in it
      // (the scans of the land's own ground, turf.js: crumb: how light the earth is, clod: its height, sod: how long the turf holds out there. The yard's grass goes sod by sod, its mud has the land's clods)
      const qr = vec2(q.x.mul(0.9).sub(q.y.mul(0.436)), q.x.mul(0.436).add(q.y.mul(0.9))), two = smoothstep(0.465, 0.535, n1.r.add(n1.g.sub(0.5).mul(0.1))).toVar(), g1 = mix(GA().sample(q.mul(TILE.a)), GA().sample(qr.mul(TILE.b).add(vec2(0.37, 0.11))), two).toVar(), g2 = mix(GB().sample(q.mul(TILE.a)), GB().sample(qr.mul(TILE.b).add(vec2(0.37, 0.11))), two).toVar(), crumb = g1.g.sub(0.5), sod = g2.b.sub(0.5);
      const e4 = min(min(q.x.sub(u.box.x), u.box.z.sub(q.x)), min(q.y.sub(u.box.y), u.box.w.sub(q.y))), deep = q.x.sub(u.wall.x).mul(u.wall.y), paved = u.bare.w;
      const ends = smoothstep(-6, 90, min(q.y.sub(u.box.y), u.box.w.sub(q.y)).add(rag.mul(60))), drove = deep.sub(u.wall.z.mul(0.52)).add(sin(q.y.div(47)).mul(9)).add(sin(q.y.div(19).add(1.7)).mul(3));
      const wallK = smoothstep(-5, 7, n0.r.mul(30).add(8).mul(ends).sub(abs(drove)).add(rag.mul(16)).add(n1.r.sub(0.5).mul(14))), track = z => abs(abs(z).sub(3.2));
      const cart = smoothstep(1.5, 0.3, min(track(drove), track(drove.add(sin(q.y.div(33).add(0.6)).mul(7)).sub(13))).add(rag.mul(1.6))).mul(smoothstep(0.34, 0.46, n1.g)).mul(smoothstep(0.2, 0.9, wallK));
      // which ground lies on top: plots over the street over the paths; between two of them a seam of the open ground is left
      const plot = sd.z.add(rag.mul(u.soil.w)), st = min(sd.x.add(rag.mul(u.edge.x)), plot.negate().sub(0.6)), pa = min(min(sd.y.add(rag.mul(u.edge.x.mul(2.6))), plot.negate().sub(0.4)), st.negate().add(1.4));
      const top = max(max(plot, st), pa), sq = q.sub(u.sq.xy), inSq = smoothstep(2, -2, max(abs(sq.x).sub(u.sq.z), abs(sq.y).sub(u.sq.w))).mul(smoothstep(-0.6, 0.6, sd.x)).toVar(), onSq = inSq.greaterThan(0.5), isPlot = plot.greaterThan(max(st, pa)).and(inSq.lessThanEqual(0.5)), isSt = st.greaterThan(pa).or(onSq), onPath = select(isPlot.or(isSt), float(0), float(1));
      // the HQ's square: a band of other stone along its rim, rings and eight spokes round the monument, large panels a tone apart
      const mo = q.sub(u.sm.xy), ro = length(mo).toVar(), away = min(min(abs(mo.x), abs(mo.y)), min(abs(mo.x.sub(mo.y)), abs(mo.x.add(mo.y))).mul(0.7071)), hoop = (r, w) => smoothstep(w.add(0.5), w.sub(0.3), abs(ro.sub(r)));
      const R2 = u.sm.z.mul(1.85), hoops = max(hoop(u.sm.z, float(2.6)), hoop(R2, float(1.5))), rays = smoothstep(1.9, 1.1, away).mul(smoothstep(u.sm.z, u.sm.z.add(1), ro)).mul(smoothstep(R2, R2.sub(1), ro)), aisle = smoothstep(7.6, 6.8, abs(mo.y)).mul(smoothstep(R2, R2.add(1), ro)), rimK = smoothstep(2.6, 3.4, sd.x).mul(smoothstep(8, 7.2, sd.x));
      const bandK = max(max(hoops, max(rays, aisle)).mul(u.sm.w), rimK).mul(inSq).mul(plot.lessThan(-0.5).select(float(1), float(0))).toVar();
      // (its stones: how far a spot is from the next joint, and which stone it lies in)
      const inHoop = hoops.mul(u.sm.w).greaterThan(0.4), turnN = floor(select(ro.lessThan(u.sm.z.mul(1.4)), u.sm.z, R2).mul(0.9)), t1 = select(inHoop, atan(mo.y, mo.x.add(1e-4)).mul(0.15915).mul(turnN), select(rays.greaterThan(max(aisle, rimK)), ro.div(6), q.x.add(select(aisle.greaterThan(rimK), floor(mo.y.div(4.6)).mul(3), q.y)).div(6.5))), joint1 = float(0.5).sub(abs(fract(t1).sub(0.5))).mul(6.5), stone1 = fract(sin(floor(t1).mul(12.989).add(select(aisle.greaterThan(rimK), floor(mo.y.div(4.6)).mul(7.7), float(0)))).mul(4375.85)), joint2 = select(aisle.greaterThan(max(rimK, hoops)), float(0.5).sub(abs(fract(mo.y.div(4.6)).sub(0.5))).mul(4.6), float(3));
      const layer = select(isPlot, int(2), select(isSt, select(onSq, int(u.sqp.x), int(1)), int(u.edge.w)));
      const tu = q.div(96), lo = tu.add(vec2(sin(q.y.div(41).add(sin(q.x.div(67)).mul(1.4))), sin(q.x.div(47).add(sin(q.y.div(59)).mul(1.4)))).mul(u.edge.y).mul(0.055)); // (long slow bends: anything finer smears the blades)
      const tk = tu.mul(select(isPlot, float(1), select(isSt, select(onSq, u.sqp.y, u.sqs.w), float(1)))), T = B.lookT.sample(tk).depth(layer), Tr = B.relT.sample(tk).depth(layer), F = B.lookT.sample(lo.add(0.31)).depth(int(3)), Fr = B.relT.sample(lo.add(0.31)).depth(int(3));
      // the open ground: the land's own grass, a little trodden, worn bare near ways and walls and in patches. Slabs end under earth, not at their joints
      const near = max(max(sd.x, sd.y), sd.z), worn = u.bare.x.add(smoothstep(-23, -1, near.add(rag.mul(12))).mul(u.bare.y)).add(n0.r.sub(0.5).mul(0.62).add(n1.r.sub(0.5).mul(0.5)).add(rag.mul(0.24)).mul(u.bare.z)).add(wallK.mul(0.9)).sub(smoothstep(26, 3, e4).mul(wallK.oneMinus()).mul(0.4));
      const inside = smoothstep(-12, 9, e4.add(rag.mul(30)).add(n1.r.sub(0.5).mul(26))), bared = worn.add(F.a.sub(0.5).mul(mix(float(0.5), float(0.06), paved))).sub(d0.r.sub(0.5).mul(0.3)), rim0 = near.add(n1.r.sub(0.5).mul(0.9)).sub(smoothstep(0.5, 0.74, n0.g).mul(2.6)).add(APRON).toVar(), kF = mix(smoothstep(0.455, 0.545, bared.sub(sod.mul(0.62))), max(smoothstep(-0.35, 0.35, rim0), smoothstep(0.42, 0.56, wallK.add(rag.mul(0.12)))), paved).mul(max(inside, smoothstep(-8, 1, near.add(rag.mul(6))))).toVar(); // (rim0: how far inside the apron's edge)
      const grey0 = turf.dot(vec3(0.3, 0.58, 0.12)), snow = smoothstep(0.3, 0.5, grey0), hush = mix(float(1), mix(pow(max(grey0, 0.02).div(0.12), -0.16).mul(0.94).clamp(0.8, 1.2), float(0.94), snow), inside), grey = grey0.mul(hush), leas = mix(vec3(0.86, 0.98, 0.84), vec3(1.2, 1.09, 0.84), smoothstep(0.34, 0.68, n0.g.mul(0.6).add(n1.r.mul(0.4)))), stripe = smoothstep(-0.3, 0.3, sin(q.x.mul(0.83).add(q.y.mul(0.56)).mul(0.36))).mul(0.05).add(0.74), kept = mix(turf, vec3(grey0), snow.oneMinus().mul(0.1).mul(inside)).mul(hush).mul(mix(vec3(1), leas.mul(mix(float(1), stripe, paved)), inside.mul(snow.oneMinus()))), lawn = mix(kept.mul(exp(g1.r.sub(0.5).mul(snow.oneMinus()).mul(inside).mul(0.9))), mix(vec3(1.1, 1, 0.76), vec3(1), snow).mul(grey), smoothstep(-24, -4, near.add(rag.mul(8))).mul(0.3).add(smoothstep(1.5, 3, u.edge.z).mul(paved.mul(-0.26).add(0.34))).add(0.05).mul(inside)), bed = mix(u.mean.xyz, F.rgb, u.mean.w).mul(u.light.w), seam = kF.mul(kF.oneMinus()).mul(4);
      // mud: where slabs or gravel give way to grass, and in patches near the ways; soft edges, nothing of the ground under it shows through; tyres have cut it up
      const bald = smoothstep(0, -0.04, turf.g.sub(turf.r)).mul(snow.oneMinus()).mul(smoothstep(2.4, 2.9, u.edge.z)); // (a land of dry cracked earth, the orcs': from Age 3 on it is mud between the slabs, or its cracks look like slabs too)
      const mudK = max(max(seam.mul(paved.mul(0.75).add(0.12)), kF.oneMinus().mul(bald)), smoothstep(0.545, 0.635, n0.g.mul(0.46).add(n1.g.mul(0.44)).add(smoothstep(-20, 1, near).mul(0.12)).add(rag.mul(0.14)).add(d1.r.sub(0.5).mul(0.07)))).mul(u.soil.y).mul(inside).max(kF.mul(paved).mul(inside.oneMinus())); // (no slabs past the border)
      const tyre = smoothstep(1.35, 0.3, min(track(fract(q.x.mul(0.8).add(q.y.mul(0.6)).add(sin(q.y.div(31)).mul(7)).div(67)).sub(0.5).mul(67)), track(fract(q.x.mul(0.3).sub(q.y.mul(0.95)).add(sin(q.x.div(37)).mul(8)).div(83)).sub(0.5).mul(83))).add(rag.mul(1.2))).mul(smoothstep(0.25, 0.8, mudK)).mul(smoothstep(1.5, 2.5, u.edge.z));
      const mud = mix(vec3(0.135, 0.099, 0.059), u.mean.xyz.mul(u.light.w).mul(0.7), paved.mul(0.4).add(0.25)).mul(exp(crumb.mul(1.7))).mul(d1.r.sub(0.5).mul(0.7).add(1)), open = mix(mix(lawn, bed, kF), mud, mudK).mul(mix(vec3(1), vec3(0.74, 0.79, 0.86), seam.mul(0.42).mul(mudK.oneMinus()))).mul(mix(vec3(1), vec3(0.7, 0.77, 0.9), snow.mul(smoothstep(0.42, 0.5, bared)).mul(smoothstep(0.66, 0.54, bared)).mul(inside))); // (grass and snow lie higher than the bare ground: a dark lip, blue under the snow)
      const soft = select(isPlot, float(0.55), select(isSt, u.edge.x.mul(0.6).add(0.2), u.edge.x.mul(1.05))), kT = smoothstep(soft.negate(), soft, top.add(T.a.sub(0.45).mul(select(isPlot, float(0.8), u.edge.x.mul(1.4))))).mul(u.on);
      // two ruts in every way: in the street either side of its middle, in a lane inside its edges, so that they part and meet where lanes do;
      // between them a paler crown that grass has come up on; water stands in the ruts and hollows
      const rutS = smoothstep(1.7, 0.3, abs(abs(u.way.x.sub(sd.x)).sub(u.way.z).add(rag.mul(1.6)))).mul(smoothstep(-1, 3, sd.x)).mul(u.way.y).mul(inSq.oneMinus()), rutP = smoothstep(1.5, 0.35, abs(sd.y.sub(1.9).add(rag.mul(1.3)))).mul(u.soil.z), crown = smoothstep(2.7, 4, sd.y.add(rag.mul(1.6)));
      const rut = max(mix(rutS, rutP, onPath).mul(select(isPlot, float(0), kT)), max(cart.mul(0.9), tyre.mul(0.9))), onWay = max(kT.mul(select(isPlot, float(0), float(1))), kF.mul(0.6));
      const wet = smoothstep(0.68, 0.76, d1.g.mul(0.12).add(n0.g.mul(0.5)).add(d1.r.mul(0.5)).add(rut.mul(0.2))).mul(smoothstep(0.75, 0.35, T.a)).mul(onWay).mul(u.way.w).mul(wallK.mul(0.6).oneMinus()).mul(inSq.mul(0.75).oneMinus());
      const line = smoothstep(0.6, 0.3, abs(top.sub(0.8))).mul(select(isPlot.or(isSt), float(0), u.edge.w)).mul(smoothstep(0.36, 0.5, d0.g)).mul(0.55); // (laid lanes have a worn line along their edges)
      const pane = sq.div(u.sqs.y), cell = pane.floor(), joint = min(abs(fract(pane.x).sub(0.5)).oneMinus().sub(0.5), abs(fract(pane.y).sub(0.5)).oneMinus().sub(0.5)).mul(u.sqs.y), check = fract(cell.x.add(cell.y).mul(0.5)).mul(2); // (joint: how far from the next line between two panels)
      const stone = mix(T.rgb, vec3(1.08, 1, 0.86).mul(T.rgb.dot(vec3(0.3, 0.58, 0.12))), u.sqs.z).mul(u.sqp.z).mul(check.mul(0.1).add(0.95)).mul(smoothstep(0.9, 0.3, joint).mul(u.sqs.x).oneMinus()).mul(n1.r.sub(0.5).mul(0.34).add(1));
      const dressed = u.sqc.xyz.mul(stone1.mul(0.34).add(0.84)).mul(smoothstep(0.1, 0.5, min(joint1, joint2)).mul(0.5).add(0.5)).mul(d0.r.sub(0.5).mul(0.5).add(1)).mul(n1.r.sub(0.5).mul(0.3).add(1)), paved2 = mix(stone.mul(smoothstep(0.0, 0.5, bandK).mul(0.45).oneMinus()), dressed, smoothstep(0.45, 0.6, bandK)).mul(select(plot.greaterThan(-0.5), float(0.8), float(1)));
      const laid = mix(select(onSq, paved2, T.rgb.mul(select(isPlot, u.light.z, select(isSt, u.light.y, u.light.x.mul(crown.mul(0.26).add(0.88)))))), lawn.mul(0.92), crown.mul(smoothstep(0.45, 0.58, n1.r.add(rag.mul(0.34)))).mul(u.soil.x).mul(onPath));
      const pq = q.div(vec2(37, 29)).add(vec2(0, fract(sin(floor(q.x.div(37)).mul(7.3)).mul(91.7)))), ph = fract(sin(floor(pq.x).mul(12.989).add(floor(pq.y).mul(78.233))).mul(4375.85)).toVar(), pf = abs(fract(pq).sub(0.5)).mul(vec2(37, 29)), pd = max(pf.x.sub(ph.mul(37).fract().mul(6).add(6)), pf.y.sub(ph.mul(53).fract().mul(4).add(5))), mend = smoothstep(0.8, 1, u.bare.w).mul(ph.lessThan(0.34).select(float(1), float(0))).mul(inSq.oneMinus()).mul(max(kT, smoothstep(0.7, 0.95, kF).mul(mudK.oneMinus())));
      const mended = mix(mix(float(0.62), float(1.3), ph.mul(3)), float(0.36), smoothstep(0.75, 0.35, abs(pd))), ground = mix(mix(open, laid, kT), vec3(0.44, 0.42, 0.36), line).mul(mix(float(1), mended, smoothstep(0.5, 0.1, pd).mul(mend))), shade = C.a.mul(0.38).oneMinus(), lip = smoothstep(1.9, 0, abs(top.add(0.2))).mul(0.26).mul(kF.mul(0.5).add(0.5));
      // an army paints its ground: a line round every plot, bars before its door, a pale kerb where the apron ends (Age 5: brass let into the stone)
      const gothic = smoothstep(4.2, 4.8, u.edge.z), used = smoothstep(0.24, 0.52, d0.g.mul(0.6).add(d1.r.mul(0.4))), offWay = smoothstep(-1.2, -2.2, max(sd.x, sd.y)), ringK = smoothstep(0.66, 0.36, abs(sd.z.add(3.6))).mul(offWay), door = smoothstep(-9.6, -9, sd.z).mul(smoothstep(-1, -1.6, sd.z)).mul(smoothstep(-0.2, 0.4, sd.y)).mul(smoothstep(-0.5, -1, sd.x)), bars = smoothstep(0.4, 0.56, abs(fract(q.x.add(q.y).div(5.4)).sub(0.5)).mul(2)).mul(door).mul(gothic.oneMinus());
      const kerbK = smoothstep(1.15, 0.75, abs(rim0.sub(1.2))).mul(smoothstep(-0.5, -1.5, sd.z)).mul(smoothstep(-0.2, -1.2, max(sd.x, sd.y))), ditch = smoothstep(1.1, 0.2, abs(rim0.add(0.5))), drawn = max(ringK, bars).mul(used).mul(0.86).mul(paved).mul(inside).mul(inSq.oneMinus()), ends4 = kerbK.mul(paved).mul(inside).mul(inSq.oneMinus()).mul(kF);
      const marked = mix(mix(ground, mix(vec3(0.34, 0.32, 0.28), vec3(0.25, 0.18, 0.095), gothic).mul(d0.r.mul(0.5).add(0.7)), ends4.mul(0.85)), mix(vec3(0.62, 0.42, 0.06), vec3(0.5, 0.31, 0.1), gothic), drawn).mul(ditch.mul(0.45).mul(paved).mul(inside).mul(inSq.oneMinus()).oneMinus());
      // what work leaves on the ground: straw and shavings round the doors of the first two Ages, cinders in the third, oil from the third on (it shines a little)
      const early = smoothstep(2.6, 2.4, u.edge.z), late = smoothstep(2.4, 2.6, u.edge.z), close = smoothstep(-13, -2, sd.z.add(rag.mul(9))).mul(smoothstep(4, 1, sd.x)), strewn = smoothstep(0.52, 0.76, g2.a.add(n1.g.sub(0.5).mul(0.5))).mul(close).mul(smoothstep(3.6, 3.4, u.edge.z)).mul(snow.oneMinus()).mul(0.72), oil = smoothstep(0.585, 0.66, n1.g.mul(0.5).add(d1.r.mul(0.32)).add(g2.b.mul(0.18))).mul(close).mul(late).mul(0.7).toVar();
      const worked = mix(marked, mix(vec3(0.055, 0.05, 0.047), vec3(0.4, 0.31, 0.165), early).mul(exp(g1.a.sub(0.5))), strewn), stained = worked.mul(mix(vec3(1), vec3(0.34, 0.33, 0.35), oil));
      const dry = stained.mul(shade).mul(lip.oneMinus()).mul(rut.mul(0.58).oneMinus());
      // (the shore: no yard under water)
      const land = mix(float(1), smoothstep(-0.95, -0.25, wp.y.add(rag.mul(0.5))), u.sea);
      const film = max(wet, oil.mul(0.45)).mul(land), own = max(max(kF, mudK), kT).mul(land), col = mix(turf, dry.mul(film.mul(0.3).oneMinus()), land); // (own: how far the yard's ground hides the land's)
      return { col, own, film, slope: mix(Fr.rg.sub(128 / 255).mul(mudK.mul(0.98).oneMinus()).mul(0.42), Tr.rg.sub(128 / 255).mul(smoothstep(0.4, 0.6, bandK).mul(0.75).oneMinus()), kT).mul(255 / 127).mul(film.oneMinus()) }; // (slope: how steep it is besides, along x and z: light.js relief)
    };
    return B;
  }

  // the ground mesh gives the quads of each base to a mesh of its own, on the same points: craters dent both alike
  function ground(mesh, nx, step, margin, material) {
    for (const B of bases) if (B.mesh) { grp.remove(B.mesh); B.mesh.geometry.dispose(); }
    bases = []; const g = mesh.geometry, I = g.index.array, ny = g.attributes.position.count / nx;
    for (const sd of [0, 1]) for (let k = 0; k < (S.BASES || 1); k++) { const B = base(sd, k); B.i0 = Math.max(0, Math.ceil(B.x0 / step)); B.i1 = Math.min(nx - 1, Math.floor((B.x0 + B.nx * TEX) / step)); B.j0 = Math.max(0, Math.ceil((B.y0 + margin) / step)); B.j1 = Math.min(ny - 1, Math.floor((B.y0 + B.ny * TEX + margin) / step)); B.idx = []; bases.push(B); }
    const rest = new Uint32Array(I.length); let n = 0;
    for (let j = 0, t = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++, t += 6) {
      let B = null; for (const b of bases) if (i >= b.i0 && i < b.i1 && j >= b.j0 && j < b.j1) { B = b; break; }
      if (B) for (let c = 0; c < 6; c++) B.idx.push(I[t + c]); else for (let c = 0; c < 6; c++) rest[n++] = I[t + c];
    }
    g.setIndex(new THREE.BufferAttribute(rest.slice(0, n), 1));
    for (const B of bases) {
      const q = new THREE.BufferGeometry(); for (const k in g.attributes) q.setAttribute(k, g.attributes[k]);
      q.setIndex(new THREE.BufferAttribute(new Uint32Array(B.idx), 1)); B.idx = null; q.boundingSphere = new THREE.Sphere(new THREE.Vector3(B.x0 + B.nx - S.W / 2, 0, B.y0 + B.ny - S.MID), Math.hypot(B.nx, B.ny) + 40);
      B.mesh = new THREE.Mesh(q, material(B)); B.mesh.receiveShadow = true; B.mesh.renderOrder = 1; B.mesh.name = 'yard:' + B.side + B.k; grp.add(B.mesh);
    }
    parts.bases(bases);
  }

  // ---------------------------------------------------------------- the plan. All in the base's own measure: u from the player's end of the map to the front, v down its rows
  const U1 = 11, V1 = 10;
  const gateU = (B, i) => S.HQ_X + 68 + hash2(B.side * 2 + i, B.k, 31) * 26; // (the side gates lie before the HQ, so that the street between them crosses the square)
  // the HQ's square: out from its walls on every side as far as nothing stands there. mark: where its monument stands [u, v, how wide the ring round it]
  function square(B, all, hu, hv) {
    const [F0, B0, S0] = SQUARE.most, q = { u0: hu - 88 - 10, u1: hu + 16, v0: hv - 40 - 12, v1: hv + 40 + 12 }, m = 11, top = { u0: hu - 88 - B0, u1: hu + F0, v0: Math.max(B.v0 + 20, hv - 40 - S0), v1: Math.min(B.v1 - 20, hv + 40 + S0) };
    const free = p => !all.some(r => !r.hq && r.u0 - m < p.u1 && r.u1 + m > p.u0 && r.v0 - m < p.v1 && r.v1 + m > p.v0), more = { u0: true, u1: true, v0: true, v1: true }, step = { u0: -4, u1: 6, v0: -4, v1: 4 };
    for (let t = 0; t < 40 && (more.u0 || more.u1 || more.v0 || more.v1); t++) for (const k of ['u1', 'v0', 'v1', 'u0']) if (more[k]) { const p = { ...q, [k]: q[k] + step[k] }; if (Math.abs(p[k] - (k[0] === 'u' ? hu : hv)) > Math.abs(top[k] - (k[0] === 'u' ? hu : hv)) || !free({ u0: k === 'u1' ? q.u1 : p.u0, u1: k === 'u0' ? q.u0 : p.u1, v0: k === 'v1' ? q.v1 : p.v0, v1: k === 'v0' ? q.v0 : p.v1 })) more[k] = false; else q[k] = p[k]; }
    const front = q.u1 - hu, c = Math.min(SQUARE.cut, front * 0.42, (q.v1 - q.v0) * 0.2), e = Math.min(8, c); q.hu = hu; q.hv = hv; q.front = front; q.cut = c;
    q.pts = [[q.u0, q.v0 + e], [q.u0 + e, q.v0], [q.u1 - c, q.v0], [q.u1, q.v0 + c], [q.u1, q.v1 - c], [q.u1 - c, q.v1], [q.u0 + e, q.v1], [q.u0, q.v1 - e]];
    q.mark = front >= 58 ? [hu + 10 + (front - 10) * 0.52, hv, clampN(front * 0.23, 15, 21)] : null; return q;
  }
  // streets for all to share, cheaper to walk than open ground: straight back from the HQ, one before the rows behind it, and one from side gate to side gate
  function avenues(B, all, sq, { cost, NI, NJ, uu, vv }) {
    const back = (S.LAND_X || 0) + 30, k = 0.5, W = all.filter(r => !r.hq && r.u1 < sq.u0 - 6), run = (i0, i1, j0, j1) => { for (let j = Math.max(1, j0); j <= Math.min(NJ - 2, j1); j++) for (let i = Math.max(1, i0); i <= Math.min(NI - 1, i1); i++) if (cost[j * NI + i] < 2) cost[j * NI + i] *= k; };
    const i = u => Math.round((u - uu(0)) / U1), j = v => Math.round((v - vv(0)) / V1); run(i(back), i(sq.u0 + 6), j(sq.hv), j(sq.hv));
    let best = null; for (let c = i(back + 40); c <= i(sq.u0 - 16); c++) { const u = uu(c); let doors = 0, shut = 0; for (const r of W) { if (u > r.u1 + 3 && u < r.u1 + 58) doors += 1 - Math.abs(u - r.u1 - 16) / 90; if (u > r.u0 - 8 && u < r.u1 + 8) shut += 1.4; } const s = doors - shut; if (s > 1.4 && (!best || s > best[0])) best = [s, c, u]; }
    if (best) { const L = W.filter(r => best[2] > r.u1 && best[2] < r.u1 + 60); if (L.length) run(best[1], best[1], j(Math.min(sq.hv, ...L.map(r => r.v0 + 16))), j(Math.max(sq.hv, ...L.map(r => r.v1 - 16)))); }
    run(i(gateU(B, 0)), i(gateU(B, 0)), 1, j(sq.v0)); run(i(gateU(B, 1)), i(gateU(B, 1)), j(sq.v1), NJ - 2);
  }
  function* layout(B, all) {
    const list = all.filter(r => !r.quay), quays = all.filter(r => r.quay);
    const L = B.look, U0 = S.GRID_X0 - U1, V0 = B.v0 === 32 ? 38 : B.v0 + 10, NI = Math.ceil((S.FRONT_X + PAD - 4 - U0) / U1) + 1, NJ = Math.floor((B.v1 - 6 - V0) / V1) + 1, n = NI * NJ, uu = i => U0 + i * U1, vv = j => V0 + j * V1, HU = S.HQ_X, MV = S.LANE_MID;
    const cost = new Float32Array(n).fill(1), wide = new Float32Array(n).fill(1), tight = new Uint8Array(n);
    for (let j = 0; j < NJ; j++) for (let i = 0; i < NI; i++) { const k = j * NI + i; if ((((vv(j) - MV + 20) % 40) + 40) % 40 === 0) cost[k] = 0.8; if (j < 1 || j > NJ - 2 || i < 2) cost[k] += 1.4; wide[k] = 1 + Math.abs(vv(j) - MV) / 380; }
    for (const r of all) {
      const i0 = Math.max(0, Math.floor((r.u0 - 14 - U0) / U1)), i1 = Math.min(NI - 1, Math.ceil((r.u1 + 14 - U0) / U1)), j0 = Math.max(0, Math.floor((r.v0 - 14 - V0) / V1)), j1 = Math.min(NJ - 1, Math.ceil((r.v1 + 14 - V0) / V1));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const k = j * NI + i, d = Math.max(r.u0 - uu(i), uu(i) - r.u1, r.v0 - vv(j), vv(j) - r.v1);
        if (d < -2) { cost[k] += 45; wide[k] += 60; } else if (d < 3) { cost[k] += 0.35; wide[k] += 2.6; tight[k] = 1; } else if (d < 9.5) wide[k] += 1.1;
      }
    }
    const nb = c => (k, go) => { const i = k % NI, j = (k / NI) | 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { if (!a && !b) continue; const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= NI || y >= NJ) continue; const q = y * NI + x; go(q, Math.hypot(a * U1, b * V1) * (c[k] + c[q]) / 2 * (a && b ? 1.22 : 1)); } };
    const at = (u, v) => clampN(Math.round((v - V0) / V1), 0, NJ - 1) * NI + clampN(Math.round((u - U0) / U1), 0, NI - 1);
    // the street: from the HQ's front to the wall ground, where it is nearest to the middle row, and straight out of the gate
    const hq = list.find(r => r.hq), hu = hq ? hq.u1 : HU + 44, hv = hq ? (hq.v0 + hq.v1) / 2 : MV, sq = square(B, all, hu, hv); avenues(B, all, sq, { cost, NI, NJ, uu, vv }); const W1 = ways(n, [at(hu, hv)], nb(wide)); yield;
    let gate = -1; const gi = Math.round((S.BUILD_X - U0) / U1); for (let j = 4; j < NJ - 4; j++) { const k = j * NI + gi; if (gate < 0 || W1.D[k] < W1.D[gate]) gate = k; }
    const onSt = [], gv = vv((gate / NI) | 0); for (let k = gate; k >= 0; k = W1.by[k]) onSt.push(k); onSt.reverse();
    let St = onSt.map(k => [uu(k % NI), vv((k / NI) | 0)]); St.unshift([hu - 6, hv]);
    for (let t = 0; t < 2; t++) St = St.map((p, i) => i < 2 || i > St.length - 2 ? p : [(St[i - 1][0] + p[0] * 2 + St[i + 1][0]) / 4, (St[i - 1][1] + p[1] * 2 + St[i + 1][1]) / 4]);
    St.push([S.FRONT_X, gv], [S.FRONT_X + PAD - 14, gv + (hash2(B.side, 7) - 0.5) * 18]); St = round(St, 2);
    for (let i = gi; i < NI; i++) onSt.push(((gate / NI) | 0) * NI + i);
    // the paths: from every door (d: where it is, and the way out of it) to the street. Walked twice: the second time a way that is there is
    // sooner taken than a new one beside it
    const been = new Uint8Array(n), P = []; let W2 = null, use = null; for (const k of onSt) been[k] = 2;
    for (let j = 0; j < NJ; j++) for (let i = 0; i < NI; i++) { const k = j * NI + i, u = uu(i), v = vv(j); if (u > sq.u0 + 5 && u < sq.u1 - 5 && v > sq.v0 + 5 && v < sq.v1 - 5 && been[k] !== 2 && cost[k] < 40) { been[k] = 2; onSt.push(k); } } // (every way ends at the square's rim)
    const doors = all.filter(r => !r.hq).map(r => { const uc = (r.u0 + r.u1) / 2, vc = (r.v0 + r.v1) / 2, [u, v, du, dv] = r.quay === 'south' ? [uc, r.v0, 0, -1] : r.quay === 'north' ? [uc, r.v1, 0, 1] : [r.u1, vc, 1, 0]; return { r, u, v, du, dv, k: at(u + du, v + dv) }; });
    // a gate in each long side that has open land beside it (no sea, no ridge), always at the same place, and the lanes that run on from it outside: one straight
    // out into the fields, one along the base either way. [u, v, half its width, 1]
    const gates = [], outs = []; for (const [i, v, no] of [[0, 21, (B.sea || B.shut || {}).north], [1, 715, (B.sea || B.shut || {}).south]]) {
      if (no) continue; const o = i ? 1 : -1, h = k => hash2(B.side * 2 + i, B.k, k), u = gateU(B, i), bend = (h(32) - 0.5) * 70; gates.push({ u, v, out: o }); doors.push({ u, v: v - o * 9, du: 0, dv: -o, k: at(u, v - o * 24) });
      outs.push(round([[u, v - o * 10, 5.6, 1], [u, v + o * 16, 5.6, 1], [u + bend * 0.4, v + o * 52, 5, 1], [u + bend, v + o * 92, 4.4, 1], [u + bend * 1.3, v + o * 128, 3, 1], [u + bend * 1.4, v + o * 158, 0.4, 1]], 2));
      for (const e of [-1, 1]) { const to = e < 0 ? S.LAND_X || 0 : S.BUILD_X + 40, L_ = [[u + e * 1, v + o * 26, 5, 1]]; for (let k = 1; k <= 5; k++) L_.push([u + e * 16 + (to - u - e * 16) * k / 5, v + o * (42 + (h(33 + k * 3 + e) - 0.45) * 24), 5 - k * 0.55, 1]); L_[5][2] = 0.6; outs.push(round(L_, 2)); }
    }
    for (let t = 0; t < 3; t++) { W2 = ways(n, onSt, nb(cost)); yield; use = new Uint16Array(n); for (const d of doors) for (let k = d.k; k >= 0; k = W2.by[k]) use[k]++; if (t < 2) for (let k = 0; k < n; k++) if (use[k]) cost[k] *= use[k] > 1 ? 0.5 : 0.75; else if (use[k - 1] || use[k + 1] || use[k - NI] || use[k + NI]) cost[k] += 0.3; }
    for (const d of doors) if (!d.r) for (let k = d.k; k >= 0; k = W2.by[k]) use[k] = Math.max(use[k], TRUNK); // (from a gate a street comes in, not a path)
    doors.sort((a, b) => W2.D[a.k] - W2.D[b.k]);
    // where a way crosses each square: strayed a little from its middle, then drawn towards the squares before and after it, so that carts could take the bend
    const PU = new Float32Array(n), PV = new Float32Array(n), on = [], main = new Int32Array(n).fill(-1), clear = (u, v) => !all.some(r => u > r.u0 - 5 && u < r.u1 + 5 && v > r.v0 - 5 && v < r.v1 + 5);
    for (let k = 0; k < n; k++) if (use[k] || been[k]) { const i = k % NI, j = (k / NI) | 0, f = tight[k] || been[k] === 2 ? 0 : L.wander; PU[k] = uu(i) + (hash2(i, j, 1) - 0.5) * 2 * f; PV[k] = vv(j) + (hash2(i, j, 2) - 0.5) * 2 * f; if (use[k]) on.push(k); const q = W2.by[k]; if (use[k] && q >= 0 && (main[q] < 0 || use[main[q]] < use[k])) main[q] = k; } yield;
    for (let t = 0; t < 5; t++) for (const k of on) { const p = W2.by[k], c = main[k]; if (tight[k] || been[k] === 2 || p < 0 || c < 0) continue; const u = PU[k] * 0.4 + (PU[p] + PU[c]) * 0.3, v = PV[k] * 0.4 + (PV[p] + PV[c]) * 0.3; if (clear(u, v)) { PU[k] = u; PV[k] = v; } } yield;
    const seat = k => [PU[k], PV[k], L.path + Math.min(1.5, 0.4 * Math.sqrt(use[k])) * (tight[k] ? 0.35 : 1), tight[k] ? 0 : use[k]], joins = []; // (joins: where ways meet)
    for (const d of doors) {
      const line = [[d.u - d.du * 5, d.v - d.dv * 5, L.path + 0.6, 0]]; let k = d.k; if (been[k] === 2) continue;
      for (; k >= 0; k = W2.by[k]) { line.push(seat(k)); if (been[k]) { const q = W2.by[k]; joins.push([PU[k], PV[k], line[line.length - 1][2]]); if (q >= 0 && been[k] !== 2) line.push(seat(q)); break; } been[k] = 1; }
      if (line.length > 1) P.push(round(line, 2));
    }
    // the plots: no two of one outline. Each reaches out past its building on the sides where there is room, as far as it likes, its
    // corners a little off the square and some of them cut. pts: its corners, clockwise; edges: [from, to], out: which way it looks,
    // side: 1 the door's, 3 the back, 0 and 2 the other two, 4 a cut corner; open: nothing stands on it; k: 0 .. 1, what does
    const plots = list.map(r => {
      const h = k => hash2(Math.round(r.u0) * 7 + B.side * 3 + B.k, Math.round(r.v0) * 5 + Math.round(r.u1), k), vc = (r.v0 + r.v1) / 2, hq = r.hq;
      const far = (k, a, b, c, d, m) => list.some(q => q !== r && q.u0 < b && q.u1 > a && q.v0 < d && q.v1 > c) ? (hq ? 1.5 : -1.1) : hq ? 9 : 1.6 + h(k) * m;
      const w = Math.min(far(1, r.u0 - 20, r.u0, r.v0 - 2, r.v1 + 2, 7.5), Math.max(-1.1, r.u0 - 13)), e = far(2, r.u1, r.u1 + 22, r.v0 - 2, r.v1 + 2, 6.5), nn = Math.min(far(3, r.u0 - 2, r.u1 + 2, r.v0 - 20, r.v0, 7.5), Math.max(-1.1, r.v0 - 27)), so = Math.min(far(4, r.u0 - 2, r.u1 + 2, r.v1, r.v1 + 20, 7.5), Math.max(-1.1, 709 - r.v1));
      const pts = [], edges = [], at4 = [[r.u0, r.v0, -1, -1, w, nn], [r.u1, r.v0, 1, -1, e, nn], [r.u1, r.v1, 1, 1, e, so], [r.u0, r.v1, -1, 1, w, so]].map(([u, v, a, b, eu, ev], i) => { const ju = eu > 1 && !hq ? eu * (0.4 + 0.9 * h(10 + i)) : eu, jv = ev > 1 && !hq ? ev * (0.4 + 0.9 * h(14 + i)) : ev; return [u + a * ju, v + b * jv, a, b, ju + jv > 4 && h(18 + i) < (hq ? 0.8 : 0.4) ? Math.min(ju + jv + 3, 5 + h(22 + i) * 9) : 0]; });
      at4.forEach(([u, v, a, b, c], i) => { if (!c) pts.push([u, v, i]); else if (i % 2) pts.push([u - a * c, v, 4], [u, v - b * c, i]); else pts.push([u, v - b * c, 4], [u - a * c, v, i]); });
      const free = 1 + (h(30) * 3 | 0); pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, side = p[2]; edges.push({ a: p, b: q, l, side, out: [(q[1] - p[1]) / l, -(q[0] - p[0]) / l], open: !hq && (side === 1 ? h(31) < 0.55 : side === 4 ? h(32 + i) < 0.5 : side === (free === 1 ? 0 : free) || h(36 + side) < 0.1), k: side === 4 ? h(40 + ((i + 1) % 4)) : h(40 + side) }); });
      const U = pts.map(p => p[0]), V = pts.map(p => p[1]); return { u0: Math.min(...U), u1: Math.max(...U), v0: Math.min(...V), v1: Math.max(...V), r, hq, door: vc, pts, edges, h };
    });
    const ru = (S.LAND_X || 0) + (B.sea ? 14 : 21), rf = S.BUILD_X - 2, a = B.sea && B.sea.north ? [[ru, 20]] : [[rf, 43], [ru, 43]], z = B.sea && B.sea.south ? 732 : 693, rim = [...a, [ru, z], [rf, z]]; // (the walk along the inside of the edge)
    return { street: St, paths: P, plots, quays, list, gate: gv, sq, doors, rim, gates, outs, joins, spots: [] };
  }

  // ---------------------------------------------------------------- the plan drawn into the control picture
  function* draw(B, plan) {
    const { nx, ny } = B, n = nx * ny, L = B.look, F = [0, 1, 2].map(() => new Float32Array(n).fill(-RANGE)), A = new Float32Array(n);
    const X0 = B.side ? S.W - B.x0 : -B.x0, tu = u => (X0 + (B.side ? -u : u)) / TEX - 0.5, tv = v => (v + B.oy - B.y0) / TEX - 0.5; // (to texels; a base on the right is mirrored)
    const seg = (f, a, b, wa, wb) => {
      const ax = tu(a[0]), ay = tv(a[1]), bx = tu(b[0]), by = tv(b[1]), R = (Math.max(wa, wb) + RANGE) / TEX, dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-6;
      const i0 = Math.max(0, Math.ceil(Math.min(ax, bx) - R)), i1 = Math.min(nx - 1, Math.floor(Math.max(ax, bx) + R)), j0 = Math.max(0, Math.ceil(Math.min(ay, by) - R)), j1 = Math.min(ny - 1, Math.floor(Math.max(ay, by) + R));
      for (let j = j0; j <= j1; j++) for (let i = i0, k = j * nx + i0; i <= i1; i++, k++) { const px = i - ax, py = j - ay, t = clampN((px * dx + py * dy) / l2, 0, 1), ex = px - dx * t, ey = py - dy * t, s = wa + (wb - wa) * t - Math.sqrt(ex * ex + ey * ey) * TEX; if (s > f[k]) f[k] = s; }
    };
    const box = (f, u0, u1, v0, v1, r, reach, put) => {
      const a = tu(u0), b = tu(u1), cx = (a + b) / 2, hx = Math.abs(b - a) / 2, y0 = tv(v0), y1 = tv(v1), cy = (y0 + y1) / 2, hy = (y1 - y0) / 2, R = reach / TEX, q = r / TEX;
      for (let j = Math.max(0, Math.ceil(cy - hy - R)); j <= Math.min(ny - 1, Math.floor(cy + hy + R)); j++) for (let i = Math.max(0, Math.ceil(cx - hx - R)), k = j * nx + i; i <= Math.min(nx - 1, Math.floor(cx + hx + R)); i++, k++) {
        const dx = Math.abs(i - cx) - hx + q, dy = Math.abs(j - cy) - hy + q, s = (q - Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - Math.min(Math.max(dx, dy), 0)) * TEX; if (put) put(k, s); else if (s > f[k]) f[k] = s;
      }
    };
    // a plot's ground: how far inside its outline a spot lies
    const poly = (f, P, reach) => {
      const X = P.map(p => tu(p[0])), Y = P.map(p => tv(p[1])), R = reach / TEX, sg = B.side ? -1 : 1, E = P.map((p, i) => { const q = P[(i + 1) % P.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [-(q[1] - p[1]) / l, (q[0] - p[0]) / l, p[0], p[1]]; });
      const i0 = Math.max(0, Math.ceil(Math.min(...X) - R)), i1 = Math.min(nx - 1, Math.floor(Math.max(...X) + R)), j0 = Math.max(0, Math.ceil(Math.min(...Y) - R)), j1 = Math.min(ny - 1, Math.floor(Math.max(...Y) + R));
      for (let j = j0; j <= j1; j++) { const v = (j + 0.5) * TEX + B.y0 - B.oy; for (let i = i0, k = j * nx + i0; i <= i1; i++, k++) { const u = sg * ((i + 0.5) * TEX - X0); let s = 1e9; for (const e of E) { const d = (u - e[2]) * e[0] + (v - e[3]) * e[1]; if (d < s) s = d; } if (s > f[k]) f[k] = s; } }
    };
    const bite = (f, u, v, r) => { const x = tu(u), y = tv(v), R = (r + 12) / TEX; for (let j = Math.max(0, Math.ceil(y - R)); j <= Math.min(ny - 1, y + R); j++) for (let i = Math.max(0, Math.ceil(x - R)); i <= Math.min(nx - 1, x + R); i++) { const s = Math.hypot(i - x, j - y) * TEX - r, k = j * nx + i; if (s < f[k]) f[k] = s; } }; // (a round piece out of it)
    const St = plan.street, last = St.length - 1; for (let i = 0; i < last; i++) { const k0 = clampN((S.FRONT_X + PAD - St[i][0]) / PAD, 0, 1), k1 = clampN((S.FRONT_X + PAD - St[i + 1][0]) / PAD, 0, 1); seg(F[0], St[i], St[i + 1], L.street * (k0 >= 1 ? 1 : k0 * 1.4 - 0.4), L.street * (k1 >= 1 ? 1 : k1 * 1.4 - 0.4)); }
    poly(F[0], plan.sq.pts, RANGE + 1); yield;
    let c = 0; for (const p of plan.paths) { for (let i = 0; i + 1 < p.length; i++) { const a = p[i], b = p[i + 1]; seg(F[1], a, b, a[2], b[2]); if (a[3] >= TRUNK && b[3] >= TRUNK) seg(F[0], a, b, L.side, L.side); } if (++c % 2 === 0) yield; }
    for (const p of plan.outs) { for (let i = 0; i + 1 < p.length; i++) seg(F[1], p[i], p[i + 1], p[i][2], p[i + 1][2]); yield; }
    for (const [u, v, w] of plan.joins) seg(F[1], [u, v], [u + 0.1, v], w + 2.8, w + 2.8); // (wider where they meet)
    for (const d of plan.doors) { const u = d.u + d.du * 2, v = d.v + d.dv * 2; seg(F[1], [u - d.dv * 3, v - d.du * 3], [u + d.dv * 3, v + d.du * 3], 5.2, 5.2); } yield;
    for (const q of plan.plots) { poly(F[2], q.pts, RANGE + 1); if (++c % 6 === 0) yield; } yield;
    // the earth trodden in at the gates spills out into the lane, and open sides have no edge
    for (const q of plan.plots) {
      if (!q.hq) { bite(F[2], q.u1 + 1, q.door, 7.4); seg(F[1], [q.u1 - 5, q.door], [q.u1 + 12, q.door], 8.6, 5.6); }
      for (const e of q.edges) if (e.open) { const n = Math.max(1, Math.round(e.l / 13)); for (let i = 0; i < n; i++) { const t = (i + 0.2 + 0.6 * q.h(60 + i + e.side * 5)) / n; bite(F[2], e.a[0] + (e.b[0] - e.a[0]) * t + e.out[0] * 1.6, e.a[1] + (e.b[1] - e.a[1]) * t + e.out[1] * 1.6, 2.2 + 3.6 * q.h(80 + i + e.side * 5)); } }
      if (++c % 6 === 0) yield;
    } yield;
    // the shade at the foot of the walls
    for (const { r } of plan.plots) { const m = r.hq ? 4 : 6.5, soft = r.hq ? 13 : 8; box(null, r.u0 + m - 1, r.u1 - m - 1, r.v0 + m, r.v1 - m, 5, soft, (k, s) => { const a = 0.85 * sstep(1 + s / soft); if (a > A[k]) A[k] = a; }); } yield;
    // what the small things ask of it (yard-sets.js): how far a spot is from a way or a plot, and the ground darkened or bared round them
    const at = (u, v) => clampN(Math.round(tv(v)), 0, ny - 1) * nx + clampN(Math.round(tu(u)), 0, nx - 1);
    return {
      F, A, pave: (layer, u, v, hu, hv, r = 3) => box(F[layer], u - hu, u + hu, v - hv, v + hv, r, RANGE + 1), slab: (layer, P) => poly(F[layer], P, RANGE + 1), lane: (a, b, w) => seg(F[1], a, b, w, w), // a square (0 as the street, 1 trodden, 2 as a plot), a lane
      street: (u, v) => F[0][at(u, v)], plot: (u, v) => F[2][at(u, v)], way: (u, v) => { const k = at(u, v); return -Math.max(F[0][k], F[1][k]); }, room: (u, v) => { const k = at(u, v); return -Math.max(F[0][k], F[1][k], F[2][k]); },
      shade(u, v, r, a) { const cx = tu(u), cy = tv(v), R = r * 1.7 / TEX; for (let j = Math.max(0, Math.ceil(cy - R)); j <= Math.min(ny - 1, cy + R); j++) for (let i = Math.max(0, Math.ceil(cx - R)); i <= Math.min(nx - 1, cx + R); i++) { const q = a * sstep(1.25 - Math.hypot(i - cx, j - cy) / R * 1.25), k = j * nx + i; if (q > A[k]) A[k] = q; } },
      wear(u, v, r) { const cx = tu(u), cy = tv(v), R = (r + 7) / TEX; for (let j = Math.max(0, Math.ceil(cy - R)); j <= Math.min(ny - 1, cy + R); j++) for (let i = Math.max(0, Math.ceil(cx - R)); i <= Math.min(nx - 1, cx + R); i++) { const s = Math.min(1.2, r * 0.62 - Math.hypot(i - cx, j - cy) * TEX), k = j * nx + i; if (s > F[1][k] && F[2][k] < -1) F[1][k] = s; } }
    };
  }
  function paveSquare(B, q) {
    const u = B.u, x = a => (B.side ? S.W - a : a) - S.W / 2, z = b => b + B.oy - S.MID; u.sq.value.set((x(q.u0) + x(q.u1)) / 2, z((q.v0 + q.v1) / 2), (q.u1 - q.u0) / 2, (q.v1 - q.v0) / 2);
    if (q.mark) u.sm.value.set(x(q.mark[0]), z(q.mark[1]), q.mark[2], 1); else u.sm.value.set(0, 0, 16, 0);
  }
  function* finish(B, { F, A }) { const D = new Uint8Array(B.data.length); for (let k = 0, n = A.length; k < n; k++) { const o = k * 4; for (let c = 0; c < 3; c++) D[o + c] = clampN(128 + F[c][k] / RANGE * 127, 0, 255); D[o + 3] = A[k] * 255; if (k % 60000 === 59999) yield; } yield; B.data.set(D); B.u.on.value = 1; B.ctl.needsUpdate = true; parts.show(B); }
  function clear(B, plan) { // the squares of the yard where something stands: there the fog lies thinner
    const Q = new Map(), C = 62, mark = (u, v) => { const i = Math.floor(u / C), j = Math.floor(v / C); Q.set(i * 99 + j, [(i + 0.5) * C, (j + 0.5) * C]); };
    for (const [u, v] of plan.street) mark(u, v); for (const p of plan.paths) for (const q of p) mark(q[0], q[1]); for (const q of plan.plots) { mark(q.u0, q.v0); mark(q.u1, q.v1); mark(q.u0, q.v1); mark(q.u1, q.v0); } for (const [u, v] of plan.spots) mark(u, v); for (let i = 0; i + 1 < plan.rim.length; i++) for (let t = 0; t <= 12; t++) mark(plan.rim[i][0] + (plan.rim[i + 1][0] - plan.rim[i][0]) * t / 12, plan.rim[i][1] + (plan.rim[i + 1][1] - plan.rim[i][1]) * t / 12);
    B.open = [...Q.values()].map(([u, v]) => [(B.side ? S.W - u : u) - S.W / 2, v + B.oy - S.MID, 84]);
  }

  function dressIn(B) { // the Age's numbers and pictures
    const L = B.look = LOOKS[B.age] || LOOKS[1], u = B.u, age = B.age;
    const set = P => { if (B.age !== age) return; B.lookT.value = P.look; B.relT.value = P.rel; u.way.value.set(L.street, L.rut[0], L.rut[1], L.wet); u.bare.value.set(L.bare[0], L.bare[1], L.bare[2], L.paved); u.edge.value.set(L.crisp, L.warp, age, L.lane ? 1 : 0); u.light.value.set(...L.light); u.soil.value.set(...L.soil); u.mean.value.set(P.mean[0], P.mean[1], P.mean[2], L.calm || (L.paved ? 0.55 : 0.62)); const Q = PLAZA[age]; u.sqp.value.set(Q.field, Q.fine, Q.tone, 0); u.sqs.value.set(Q.seam[0], Q.seam[1], Q.warm, Q.street); u.sqc.value.set(...Q.band, 0); };
    loadGround('a' + age).then(set, () => {}); if (age < 5 && B.side === 0) setTimeout(() => loadGround('a' + (age + 1)).catch(() => {}), 20000); // (the next Age's comes in ahead of it)
  }

  // the buildings this player may know of, in the base's own measure
  function known(s, o, B) {
    const L = []; L.walls = []; const me = o.me != null ? o.me : 0, D = b => b.def || S.BUILDINGS[b.key] || { cat: 'hq' };
    const add = (b, hq, def) => {
      const c = hq ? 'hq' : def.cat; if (c === 'wall' && !def.line && !(S.BASE_DY > 0 && (b.y < B.oy || b.y > B.oy + (S.LANE_H || 736)))) L.walls.push({ id: b.id, key: b.key, def, x: b.x, y: b.y, oy: B.oy }); if (c === 'wall' || c === 'mine') return; const y = b.y - B.oy; if (S.BASE_DY > 0 && (y < 0 || y > (S.LANE_H || 736))) return;
      const f = hq ? { x0: b.x - 44, x1: b.x + 44, y0: b.y - 40, y1: b.y + 40 } : S.footRect(s, def, b.x, b.y), quay = !hq && S.footKind && S.footKind(def) === 'sea' ? (f.x1 - b.x) !== (b.x - f.x0) ? 'back' : f.y1 - b.y > b.y - f.y0 ? 'south' : 'north' : null; // (a quay: which way its water lies)
      L.push({ id: b.id, hq, quay, u0: B.side ? S.W - f.x1 : f.x0, u1: B.side ? S.W - f.x0 : f.x1, v0: f.y0 - B.oy, v1: f.y1 - B.oy, key: b.key, cat: c, def, x: b.x, y: b.y });
    };
    const got = new Set();
    for (const b of s.buildings) if (b.alive && b.side === B.side && (b.side === me || !o.seeable || o.seeable(b))) { got.add(b.id); add(b, !!b.hq, D(b)); }
    if (B.side !== me && s.fog && s.seen && s.seen[me]) for (const [id, m] of s.seen[me]) if (!got.has(id)) add({ id, x: m.x, y: m.y, key: m.key }, !!m.hq, D(m));
    return L.sort((a, b) => a.u0 - b.u0 || a.v0 - b.v0);
  }
  function* work(B, list) {
    const plan = yield* layout(B, list); plan.walls = list.walls; yield; const field = yield* draw(B, plan); yield; yield* parts.lay(B, plan, LOOKS[B.age], field); yield; yield* finish(B, field); clear(B, plan); paveSquare(B, plan.sq);
  }

  let wait = 0, turn = 0;
  return {
    ground, get list() { return bases; },
    shade: (B, q) => B.shade(q),
    update(s, o, dt, ages) {
      if (!bases.length) return;
      if (s !== real) { real = s; for (const B of bases) { B.sig = null; B.age = 0; B.job = null; } wait = 0; }
      if ((wait -= dt) <= 0) {
        wait = 0.3; if (parts.stale()) for (const B of bases) if (B.sig) B.sig += '*'; // (a pack came in: laid out again with what it brought)
        for (const B of bases) {
          const own = (s.players || []).find(p => p && p.side === B.side && (p.base || 0) === B.k), age = clampN((own && own.age) || ages[B.side] || 1, 1, 5), list = known(s, o, B), W = list.walls, wk = B.wids && W.every(q => B.wids.has(q.id)) ? B.wkey : W.map(q => q.id).join(), sig = age + '|' + list.map(r => r.id + ':' + r.u0 + ',' + r.v0 + ',' + r.u1).join() + '|' + wk; if (sig === B.sig) continue; // (a wall that falls does not lay the base anew: what stood by it stands on among its rubble)
          const first = B.sig == null; if (age !== B.age) { B.age = age; dressIn(B); }
          B.race = (own && own.race) || 'human';
          B.sig = sig; B.wkey = wk; B.wids = new Set(W.map(q => q.id)); B.job = work(B, list); if (first) { while (!B.job.next().done); B.job = null; }
        }
      }
      for (const B of bases) if (B.job) { const t0 = performance.now(); while (performance.now() - t0 < 2) if (B.job.next().done) { B.job = null; break; } break; }
      parts.update(s, o, dt);
    },
    // where the low fog should lie thinner: over the ways and the places where people are about. Called every frame (view.js), it names
    // a quarter of them each time: go(x, z, r, how many frames' worth)
    clearings(go) { turn = (turn + 1) % 4; for (const B of bases) if (B.open) for (let i = turn; i < B.open.length; i += 4) { const [x, z, r] = B.open[i]; go(x, z, r, 4); } },
    blast(x, y, r, dmg, fire, vis) { parts.blast(x, y, r, dmg, fire, vis); },
    stats: () => parts.stats()
  };
}
