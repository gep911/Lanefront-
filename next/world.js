// Lanefront "next" renderer: the battlefield's ground and everything neutral on it.
// Reads the sim's map (s.map, made by terrain.js) and never changes it. Draws:
//   - the ground: a heightfield over the lane (swells, hills, pond basins, the rock mountains' stony feet: mountains.js draws them, the island map's sea) painted with meadow,
//     crop fields, village yards, forest floor and each side's base plaza in the look of its Age; past the lane, rolling
//     wooded hills to the horizon,
//   - water, trees, houses, field walls, boulders, crags, ruins, crops and yard props, all low-poly and instanced,
//   - what the battle does to them: craters dented into the ground and scorched, trees blown down, crushed or burnt, houses
//     shot to pieces in stages and collapsing into rubble, burning, walls knocked down; ponds that boil away under the shelling
//     (the water sinks and shrinks, steam rises, the bed it leaves dries to cracked mud), boulders cracked into rubble; yard props,
//     hedgerows, ruins and what grows on the mountains smashed (wreckables.js).
// The sim's world x/y maps to three.js x/z (x - W/2, y - MID), 1 sim pixel = 1 unit, heights x VH.
import * as THREE from 'three/webgpu';
import { texture, attribute, vec3, vec4, mix, positionWorld, uv, step, smoothstep, uniform } from 'three/tsl';
import { Pool, Pools, rigMaterial, seenAt, fogged } from './rig.js';
import { AIR, gustAt } from './air.js';
import { LitMaterial } from './light.js';
import { waterMaterial, sheetGeometry, shoreIndex } from './water.js';
import { treeGeometry, houseGeometry, wallPieces, rockGeometry, ruinGeometry, cropGeometry, pondPlantGeometry, propGeometry, farmsteadGeometry, HOUSE, ROOFS } from './scenery.js';
import { Kit, P, F as KF, col, rng, shade } from './kit.js';
import { BLD, natModel, bldGeometry, bldMaterial, natMaterial, snowMaterial } from './blds.js';
import { BIO, loadBio, bioModel, bioGeometry, bioMaterial } from './biomes.js';
import { createMountains, MV } from './mountains.js';
import { createWreckables, KINDS, kindOf, blastK } from './wreckables.js';
import { createTurf } from './turf.js';
import FNL from '../vendor/FastNoiseLite.js'; // FastNoise Lite (MIT, Jordan Peck): the ground's patches, relief, crags and far hills

// HV: the rolling maps' land (terrain.js map.roll) is drawn a little taller, so its swells and hills read from high above
const VH = 1.3, HV = 2.3, WATER = -1.2, WADE = 3.4, MARGIN = 130, GD = 6, PX = 1;
const BURN_T = 7, HOUSE_BURN = 16;
const sstep = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
// a pond's bed, from its rim (q 1: 0) to its middle (q 0: 1): steep near the shore, then still sinking a little to the middle,
// so the water a boiling pond has left always stands in a bowl (its sheet meets the bed all round)
const bedK = q => q >= 1 ? 0 : 0.82 * sstep((1 - q) / 0.42) + 0.18 * (1 - q * q);
const LOST = new WeakSet(); // the map's trees of which nothing is left (scorchTrees)
const DRAIN_T = 2.6; // seconds the water takes to sink to its next step
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const rnd = (a, b) => a + Math.random() * (b - a);

// ---------------------------------------------------------------- a small tileable noise texture (R broad, G fine) for the ground's grain
// how steep the grain is, as if it were heights, in the texture's last two channels: 0.5 level, along u and along v (the ground's fine relief)
function steep(d, n, height, k) {
  const h = new Float32Array(n * n); for (let i = 0; i < n * n; i++) h[i] = height(d[i * 4] / 255, d[i * 4 + 1] / 255);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const q = (j * n + i) * 4; d[q + 2] = clamp(0.5 + (h[j * n + (i + 1) % n] - h[j * n + (i + n - 1) % n]) * k, 0, 1) * 255; d[q + 3] = clamp(0.5 + (h[(j + 1) % n * n + i] - h[(j + n - 1) % n * n + i]) * k, 0, 1) * 255; }
}
export const RELIEF = uniform(new THREE.Vector2(0.6, 0.5)); // how high the ground's fine relief stands: swells of a few strides, tufts and clods (turf.js)
function noiseTexture() {
  const n = 256, d = new Uint8Array(n * n * 4), R = rng(99);
  const layer = cells => { const g = []; for (let i = 0; i < cells * cells; i++) g.push(R()); return (u, v) => { const fx = u * cells, fy = v * cells, i = Math.floor(fx), j = Math.floor(fy), tx = sstep(fx - i), ty = sstep(fy - j), at = (a, b) => g[((b + cells) % cells) * cells + ((a + cells) % cells)]; return (at(i, j) * (1 - tx) + at(i + 1, j) * tx) * (1 - ty) + (at(i, j + 1) * (1 - tx) + at(i + 1, j + 1) * tx) * ty; }; };
  const a = layer(4), b = layer(8), c = layer(16), e = layer(32), f = layer(64);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const u = i / n, v = j / n, k = (j * n + i) * 4; d[k] = (a(u, v) * 0.5 + b(u, v) * 0.3 + c(u, v) * 0.2) * 255; d[k + 1] = (e(u, v) * 0.55 + f(u, v) * 0.45) * 255; }
  steep(d, n, (r, g) => r + g * 0.22, 4);
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
// the close-up grain (R: tufts and clods a hand to a stride across, G: specks), mipmapped so it fades to an even grey far off
function detailTexture() {
  const n = 256, d = new Uint8Array(n * n * 4), R = rng(7);
  const layer = cells => { const g = []; for (let i = 0; i < cells * cells; i++) g.push(R()); return (u, v) => { const fx = u * cells, fy = v * cells, i = Math.floor(fx), j = Math.floor(fy), tx = sstep(fx - i), ty = sstep(fy - j), at = (a, b) => g[((b + cells) % cells) * cells + ((a + cells) % cells)]; return (at(i, j) * (1 - tx) + at(i + 1, j) * tx) * (1 - ty) + (at(i, j + 1) * (1 - tx) + at(i + 1, j + 1) * tx) * ty; }; };
  const a = layer(8), b = layer(16), c = layer(32), e = layer(64), f = layer(128);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = i / n, v = j / n, k = (j * n + i) * 4, w = a(u, v) * 0.3 + b(u, v) * 0.3 + c(u, v) * 0.25 + e(u, v) * 0.15;
    d[k] = clamp((w - 0.5) * 1.8 + 0.5, 0, 1) * 255; d[k + 1] = clamp((f(u, v) - 0.5) * 2.2 + 0.5, 0, 1) * 255;
  }
  steep(d, n, (r, g) => r * 0.8 + g * 0.2, 5);
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- plaza looks per Age (each side's base ground)
const PLAZA = {
  1: { base: '#8f7a58', stone: '#a5967a', line: 'rgba(70,55,35,.25)', size: 0, dirt: true },             // Medieval: trodden earth, cobble patches
  2: { base: '#857864', stone: '#a09280', line: 'rgba(60,50,40,.35)', size: 7, round: true },            // Gunpowder: cobbles
  3: { base: '#8a8574', stone: '#a6a291', line: 'rgba(50,50,45,.30)', size: 0, gravel: true },           // WW2: gravel, concrete slabs, tyre tracks
  4: { base: '#9d9b94', stone: '#b5b3aa', line: 'rgba(40,40,40,.35)', size: 22, paint: 'rgba(232,206,92,.55)' }, // Modern: concrete slabs, painted lines
  5: { base: '#4f4b47', stone: '#625d57', line: 'rgba(20,16,14,.55)', size: 16, inlay: 'rgba(200,150,70,.55)' } // Techgothic: dark flagstones, brass inlay
};

// a battle with no terrain (the counter sandbox): open meadow
function emptyMap() { return { hills: [], mtns: [], ponds: [], trees: [], houses: [], rocks: [], walls: [], ruins: [], farms: [], props: [], woods: [], x0: 540, x1: 1860, seed: 1, ver: 0, empty: true }; }

export function createWorld(st, ctx) {
  const { scene } = st, S = ctx.S, TR = ctx.TR;
  const grp = new THREE.Group(); scene.add(grp);
  const noise = noiseTexture(), detail = detailTexture(), turf = createTurf(S, TR, noise, MARGIN); // (turf: the ground's painted patterns and where the armies have worn it)
  const still = rigMaterial({}), sway = still; // trees sway through their rig codes; one material does all of it
  const pools = new Pools(grp, still);
  const W = { map: null, game: null, HG: null, UG: null, WL: null, MG: null, CG: null, gnx: 0, gny: 0, ver: -1, decorK: -1, marks: [], ages: [0, 0], paintAt: 0, paintDirty: false };
  let GHt = 836, ground = null, outer = null, water = [], paintCv = null, paintTex = null, groundMat = null, dentBox = null, dentAt = 0, clock = 0, simT = 0, craters = 0;
  let ponds = [], snags = [], snagAt = 0, clods = [], clodPool = null, clodDirty = false, crops = [], cropsOf = null, cropPools = {}, cropDirty = false, rockP = null, cover = [], coverPools = {}, coverDirty = false, trees = [], treeActive = true, houses = [], wallsMesh = null, wallBroken = '', staticPool = null, decorPools = null, cragN = 0;

  // ---------------------------------------------------------------- noise fields (FastNoise Lite, GEP 2026-12-19), seeded per map
  // View only: the sim keeps its own heights and cells, so none of this touches movement, sight or online play.
  let NZ = null;
  function noiseSet(seed) {
    const T = FNL.NoiseType, Fr = FNL.FractalType;
    const mk = (s, freq, oct, type = T.OpenSimplex2, frac = Fr.FBm) => { const n = new FNL(seed * 131 + s); n.SetNoiseType(type); n.SetFrequency(freq); n.SetFractalType(oct > 1 ? frac : Fr.None); n.SetFractalOctaves(oct); return n; };
    const wx = mk(1, 1 / 240, 3), wy = mk(2, 1 / 240, 3);
    const cell = mk(3, 1 / 160, 1, T.Cellular); cell.SetCellularReturnType(FNL.CellularReturnType.CellValue); cell.SetCellularJitter(1);
    const edge = mk(3, 1 / 160, 1, T.Cellular); edge.SetCellularReturnType(FNL.CellularReturnType.Distance2Sub); edge.SetCellularJitter(1);
    return {
      warp: (x, y) => [x + 48 * wx.GetNoise(x, y), y + 48 * wy.GetNoise(x, y)], // (bends the patches' outlines)
      lush: mk(4, 1 / 430, 4),   // broad swathes: lush and green (-1) .. dry and yellow (1)
      mottle: mk(5, 1 / 64, 3),  // small mottling
      fine: mk(10, 1 / 26, 2),   // tufts of greener and paler grass (near ground only: the far ground's 60 px mesh can't hold it)
      cell, edge,                // patches: clover, wild flowers, worn earth (one value per warped cell; edge: how far in from its rim)
      relief: mk(6, 1 / 120, 4), // the meadow's gentle rise and fall
      ridge: mk(7, 1 / 44, 5, T.OpenSimplex2, Fr.Ridged), // crags on the mountains
      woods: mk(11, 1 / 520, 3), // where the far hills are wooded
      far: mk(8, 1 / 950, 5), farR: mk(9, 1 / 1400, 4, T.OpenSimplex2, Fr.Ridged) // the far hills, ridgelines further out
    };
  }
  // the meadow's gentle rise and fall (+-1.8): none on the bases, the crop fields or the mountains (they have their own crags)
  function relief(map, x, y) {
    if (!NZ || map.empty) return 0;
    const bx = Math.min(x - (map.x0 - 40), map.x1 + 40 - x); if (bx <= 0) return 0;
    let k = sstep(bx / 90);
    for (const f of map.farms) { const c = Math.cos(f.rot), sn = Math.sin(f.rot), dx = x - f.x, dy = y - f.y, d = Math.max(Math.abs(dx * c + dy * sn) - f.w / 2, Math.abs(-dx * sn + dy * c) - f.d / 2); if (d < 14) k *= sstep(d / 14); }
    for (const m of map.mtns || []) { if (x < m.bx0 || x > m.bx1 || y < m.by0 || y > m.by1) continue; const q = TR.mtnQ(m, x, y); if (q < TR.MTN_SKIRT) k *= sstep((q - 1) / (TR.MTN_SKIRT - 1)); }
    return k > 0.001 ? k * (map.roll ? 0.8 + 2.2 * sstep(TR.landAtH(map, x, y) / 7) : 1.8) * NZ.relief.GetNoise(x, y) : 0; // (rolling maps: the uplands are rough, the low ground by the water lies flat)
  }

  // how thick the wild flowers grow (0..1): in the flower patches, thinning out over the lane's edge
  function flowersAt(x, y) {
    const [wx, wy] = NZ.warp(x, y), cv = NZ.cell.GetNoise(wx, wy), rim = sstep((NZ.edge.GetNoise(wx, wy) + 1) * 4);
    return (0.12 + (cv > 0.22 && cv < 0.4 ? 0.85 * rim : 0)) * sstep(Math.min(y + MARGIN, S.H + MARGIN - y) / 70);
  }

  // ---------------------------------------------------------------- heights
  const X = x => x - S.W / 2, Z = y => y - S.MID;
  const landK = map => map.roll ? HV : VH;
  function hillH(map, x, y) { // the land without its water; of the steep mountains only the stony foot (the rock stands on it: mountains.js)
    if (map.roll) return TR.landAtH(map, x, y) * HV + mtnH(map, x, y);
    let h = 0;
    for (const k of map.hills) { const dx = x - k.x, dy = y - k.y; if (Math.abs(dx) < k.r && Math.abs(dy) < k.r) { const t = Math.hypot(dx, dy) / k.r; if (t < 1) h += k.h * (0.5 + 0.5 * Math.cos(Math.PI * t)); } }
    return h * VH + mtnH(map, x, y);
  }
  let CRAG = null;
  function cragNoise(x, y) {
    if (!CRAG) { const R = rng(977), n = 64; CRAG = new Float32Array(n * n); for (let i = 0; i < n * n; i++) CRAG[i] = R(); }
    const at = (i, j) => CRAG[(j & 63) * 64 + (i & 63)];
    let v = 0, amp = 0.55, f = 1 / 34, tot = 0;
    for (let o = 0; o < 3; o++) { const fx = x * f + o * 17.3, fy = y * f - o * 9.1, i = Math.floor(fx), j = Math.floor(fy), tx = sstep(fx - i), ty = sstep(fy - j); const n = (at(i, j) * (1 - tx) + at(i + 1, j) * tx) * (1 - ty) + (at(i, j + 1) * (1 - tx) + at(i + 1, j + 1) * tx) * ty; v += amp * (1 - Math.abs(2 * n - 1)); tot += amp; amp *= 0.5; f *= 2.1; }
    return v / tot;
  }
  function crag(x, y) { // 0..1, ridged: sharp crests, broad gullies
    if (!NZ) return cragNoise(x, y);
    const [wx, wy] = NZ.warp(x, y); return clamp(0.5 + 0.55 * NZ.ridge.GetNoise(wx, wy), 0, 1);
  }
  function mtnH(map, x, y) {
    if (!map.mtns || !map.mtns.length) return 0;
    let h = 0;
    for (const m of map.mtns) {
      if (x < m.bx0 || x > m.bx1 || y < m.by0 || y > m.by1) continue;
      const q = TR.mtnQ(m, x, y); if (q >= TR.MTN_SKIRT) continue;
      if (m.steep) { h += m.h * TR.mtnProf(Math.max(1, q)) * HV / VH; continue; }
      let v = TR.mtnProf(q);
      if (q < 1) v += sstep((1 - q) / 0.3) * (crag(x + m.id * 211, y - m.id * 97) - 0.5) * 0.42;
      h += m.h * v;
    }
    return h * VH;
  }
  const wobV = (p, a) => 1 + 0.13 * Math.sin(3 * a + p.n1) + 0.07 * Math.sin(5 * a + p.n2) + (p.a2 ? p.a2 * Math.cos(2 * a + (p.n3 || 0)) : 0);
  function pondQ(p, x, y) { const c = Math.cos(p.rot), s = Math.sin(p.rot), dx = x - p.x, dy = y - p.y, lx = (dx * c + dy * s) / p.rx, ly = (-dx * s + dy * c) / p.ry; return Math.hypot(lx, ly) / wobV(p, Math.atan2(ly, lx)); }
  function pondPoly(p, qk, n) { const c = Math.cos(p.rot), s = Math.sin(p.rot), out = []; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, k = wobV(p, a) * qk, lx = Math.cos(a) * k * p.rx, ly = Math.sin(a) * k * p.ry; out.push([p.x + lx * c - ly * s, p.y + lx * s + ly * c]); } return out; }
  function pondLevel(map, p) { if (p._lvl != null) return p._lvl; let lo = Infinity; for (const [x, y] of pondPoly(p, 1.3, 32)) lo = Math.min(lo, hillH(map, x, y)); return (p._lvl = lo); }
  // how far out the water still reaches (the sim's step: terrain.js POND_Q) and where its sheet lies for a reach q
  const waterQ = p => TR.POND_Q ? TR.POND_Q[p.stage ?? 4] : 1;
  const waterY = (p, q, lv) => (lv ?? pondLevel(W.map, p)) + (q >= 1 ? WATER : WATER + (-p.depth * VH - WATER) * bedK(q) + 0.12);
  const seaReach = sea => Math.max(sea.hw1 + sea.a1 + sea.a2 + 50, sea.ford ? sea.ford.ry * 1.25 + 20 : 0); // (the coast's sea has no shallows)
  // is a point in the sea or within `pad` px of its shore: along the channel, or in the water behind the bases (terrain.js sea.back)
  const backReach = sea => sea.back ? sea.back.w + sea.back.a1 + sea.back.a2 + 50 : -1e6;
  const bySea = (sea, x, y, pad) => Math.abs(y - sea.y) < seaReach(sea) + (pad || 0) || Math.min(x, S.W - x) < backReach(sea) + (pad || 0);
  function buildHeights(map) {
    GHt = S.H + 2 * MARGIN;
    const gnx = W.gnx = Math.round(S.W / GD), gny = W.gny = Math.round(GHt / GD), N = (gnx + 1) * (gny + 1);
    const HG = W.HG = new Float32Array(N), UG = W.UG = new Float32Array(N), WL = W.WL = new Float32Array(N).fill(NaN);
    W.DG = new Float32Array(N); // how deep craters have dug the ground at each point so far
    NZ = noiseSet(map.seed || 1);
    const lv = map.ponds.map(p => pondLevel(map, p)), sea = map.sea || null;
    for (let j = 0; j <= gny; j++) for (let i = 0; i <= gnx; i++) {
      const x = i * GD, y = j * GD - MARGIN, k = j * (gnx + 1) + i;
      let h = hillH(map, x, y) + relief(map, x, y);
      for (let pi = 0; pi < map.ponds.length; pi++) {
        const p = map.ponds[pi], R = Math.max(p.rx, p.ry) * 1.9;
        if (Math.abs(x - p.x) > R || Math.abs(y - p.y) > R) continue;
        const q = pondQ(p, x, y); if (q >= 1.7) continue;
        h += (lv[pi] - h) * (q <= 1.05 ? 1 : sstep((1.7 - q) / 0.65));
        if (q < 1.25) h += q >= 1 ? WATER * sstep((1.25 - q) / 0.25) : WATER + (-p.depth * VH - WATER) * bedK(q);
        const qw = waterQ(p); if (q < (qw >= 1 ? 1.02 : qw)) WL[k] = waterY(p, qw, lv[pi]);
      }
      if (sea && bySea(sea, x, y)) { const d = TR.seaDepth(sea, x, y); if (d !== 0) { h -= d * VH; if (h < WATER - 0.02) WL[k] = WATER; } }
      HG[k] = h; UG[k] = WL[k] === WL[k] ? Math.max(h, WL[k] - WADE) : h;
    }
    buildTops(map);
  }
  // how far the steep mountains' rock stands above the ground (MG, 0 off them), and the ceiling aircraft keep above (CG, a
  // coarse grid: the highest land and rock within a few strides, smoothed, so they rise and sink gently over a mountain)
  const CD = 24, stackH = (m, p) => m.h * p.k * MV;
  function buildTops(map) {
    const n = W.gnx + 1, MG = W.MG = new Float32Array(W.HG.length), HG = W.HG;
    for (const m of map.mtns || []) if (m.steep) for (const p of m.parts) {
      const R = Math.max(p.rx, p.ry) * 1.21, H = stackH(m, p), gc = sampleG(HG, p.x, p.y);
      for (let j = Math.max(0, Math.floor((p.y - R + MARGIN) / GD)); j <= Math.min(W.gny, (p.y + R + MARGIN) / GD); j++) for (let i = Math.max(0, Math.floor((p.x - R) / GD)); i <= Math.min(W.gnx, (p.x + R) / GD); i++) {
        const q = TR.blobQ(p, i * GD, j * GD - MARGIN); if (q >= 0.97) continue;
        const k = j * n + i; MG[k] = Math.max(MG[k], gc + H * (1 - 0.9 * sstep((q - 0.76) / 0.24)) - HG[k]);
      }
    }
    const cx = W.cnx = Math.ceil(S.W / CD) + 1, cy = W.cny = Math.ceil(GHt / CD) + 1; let G = new Float32Array(cx * cy);
    for (let j = 0; j <= W.gny; j++) for (let i = 0; i <= W.gnx; i++) { const c = Math.min(cy - 1, Math.round(j * GD / CD)) * cx + Math.min(cx - 1, Math.round(i * GD / CD)), v = HG[j * n + i] + MG[j * n + i]; if (v > G[c]) G[c] = v; }
    const pass = (r, f) => { for (const [dx, dy] of [[1, 0], [0, 1]]) { const O = new Float32Array(cx * cy); for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) { let v = 0; for (let o = -r; o <= r; o++) v = f(v, G[clamp(j + o * dy, 0, cy - 1) * cx + clamp(i + o * dx, 0, cx - 1)], r); O[j * cx + i] = v; } G = O; } };
    pass(4, Math.max); for (let t = 0; t < 2; t++) pass(2, (a, b, r) => a + b / (2 * r + 1)); // (widened by as much as the two smoothings reach: never below the rock)
    W.CG = G;
  }
  function ceil(x, y) {
    const G = W.CG; if (!G) return 0;
    const fx = clamp(x / CD, 0, W.cnx - 1.001), fy = clamp((y + MARGIN) / CD, 0, W.cny - 1.001), i = fx | 0, j = fy | 0, tx = fx - i, ty = fy - j, k = j * W.cnx + i, n = W.cnx;
    return (G[k] * (1 - tx) + G[k + 1] * tx) * (1 - ty) + (G[k + n] * (1 - tx) + G[k + n + 1] * tx) * ty;
  }
  function sampleG(G, x, y) {
    if (!G) return 0;
    const fx = clamp(x / GD, 0, W.gnx - 0.001), fy = clamp((y + MARGIN) / GD, 0, W.gny - 0.001), i = fx | 0, j = fy | 0, tx = fx - i, ty = fy - j, n = W.gnx + 1, k = j * n + i;
    return (G[k] * (1 - tx) + G[k + 1] * tx) * (1 - ty) + (G[k + n] * (1 - tx) + G[k + n + 1] * tx) * ty;
  }
  // hG: the ground's surface, hS: with the rock of the mountains on it (what a shell, smoke or lightning meets), hU: where units stand
  const hG = (x, y) => sampleG(W.HG, x, y), hU = (x, y) => sampleG(W.UG, x, y) + (over ? over(x, y) : 0);
  // (sampleG of both in one go: what falls, burns and smokes asks for it ten thousand times a second, and on most of the land there is no rock)
  function hS(x, y) {
    const G = W.HG, M = W.MG; if (!G) return 0;
    const n = W.gnx + 1, fx = clamp(x / GD, 0, W.gnx - 0.001), fy = clamp((y + MARGIN) / GD, 0, W.gny - 0.001), i = fx | 0, j = fy | 0, tx = fx - i, ty = fy - j, k = j * n + i, q = k + n;
    const h = (G[k] * (1 - tx) + G[k + 1] * tx) * (1 - ty) + (G[q] * (1 - tx) + G[q + 1] * tx) * ty;
    if (!M || (M[k] === 0 && M[k + 1] === 0 && M[q] === 0 && M[q + 1] === 0)) return h;
    return h + ((M[k] * (1 - tx) + M[k + 1] * tx) * (1 - ty) + (M[q] * (1 - tx) + M[q + 1] * tx) * ty);
  }
  let over = null; // (what lies there and is climbed over: the rubble of buildings, breakup.js. floor: without it)
  const grad = (x, y) => [(hG(x + 3, y) - hG(x - 3, y)) / 6, (hG(x, y + 3) - hG(x, y - 3)) / 6];
  // the far hills past the lane: 0 at the lane's ground edge, rising and rolling outward
  function farH(map, x, y) {
    const dx = x < 0 ? -x : x > S.W ? x - S.W : 0, dy = y < -MARGIN ? -MARGIN - y : y > S.H + MARGIN ? y - S.H - MARGIN : 0, d = Math.hypot(dx, dy);
    const k = sstep(d / 260);
    let h;
    if (NZ) { const n = NZ.far.GetNoise(x, y), r = 0.5 + 0.5 * NZ.farR.GetNoise(x, y); h = k * (16 + n * 26 + r * r * 34 * sstep((d - 250) / 700) + Math.min(70, d * 0.05)); } // rolling hills, ridgelines further out
    else { const n = Math.sin(x * 0.0041 + 1.3) * Math.cos(y * 0.0053 - 0.7) + 0.6 * Math.sin(x * 0.0093 + y * 0.0071 + 2.1) + 0.35 * Math.sin(x * 0.019 - y * 0.017); h = k * (18 + n * 22 + Math.min(70, d * 0.05)); }
    if (map.roll && d < 520) h += TR.landAtH(map, clamp(x, 0, S.W), y) * HV * (1 - sstep((d - 60) / 460)); // (the lane's swells run on past its edge)
    if (map.sea) { const w = farSea(map, x, y); if (w !== 0) h = h * (1 - sstep(w / 4)) - w * VH; } // (no hills in it)
    return h;
  }
  // how deep the sea still is past the map's edge: it runs on a way (further where it lies behind the bases), then its bed rises to
  // the far shore
  function farSea(map, x, y) {
    const sea = map.sea, cx = clamp(x, 1, S.W - 1); if (!bySea(sea, cx, y)) return 0;
    const dx = x < 0 ? -x : x > S.W ? x - S.W : 0, dy = y < -MARGIN ? -MARGIN - y : y > S.H + MARGIN ? y - S.H - MARGIN : 0, on = sea.back ? 260 : 0;
    return TR.seaDepth(sea, cx, y) * (1 - sstep((Math.hypot(dx, dy) - on) / 260));
  }

  // ---------------------------------------------------------------- ground colour (per vertex: the big patches; the paint adds detail)
  const C = {
    meadow: col('#6f8f3e'), meadowL: col('#8ea24c'), meadowD: col('#577a34'), dry: col('#a89a5a'), floor: col('#4f6a2c'),
    rock: col('#6f6b64'), rockL: col('#9d988c'), scree: col('#857f70'), snow: col('#e9e7e0'), sand: col('#c2ad7c'), bed: col('#5a6650'), deep: col('#22343a'), farField: col('#7b9444'),
    lush: col('#4a7330'), straw: col('#b3a45f'), clover: col('#4f7c3c'), bloom: col('#8c9a4c'), earth: col('#8a7552'), crevice: col('#4e4a45'), moss: col('#5d6b3c'),
    snowS: col('#d3dbe0'), scorch: col('#4c4038')
  };
  const mixA = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

  // ---------------------------------------------------------------- race lands (GEP 2026-12-21)
  // Each half of the map (the island: each quarter) is its player's race's land (terrain.js lays it out: map.lands, TR.landAt):
  // the human farmland as before, a lush elven forest with golden and silver crowns, snowed-in dwarven highlands, barren orc
  // badlands with withered woods, red rock and murky water. Across the middle the ground blends over LAND_BAND.
  // A race-blind map (map.lands unset: tests, the counter sandbox) keeps the old look.
  const pal = (o) => { const p = { ...C }; for (const k in o) p[k] = col(o[k]); return p; };
  const PAL = { human: C,
    elf: pal({ meadow: '#5f9446', meadowL: '#82ab58', meadowD: '#3d7032', dry: '#98a45c', floor: '#3f6a2c', rock: '#76786f', rockL: '#a2a397', scree: '#86857a', lush: '#3a7536',
      straw: '#a4ab60', clover: '#47823f', bloom: '#9cb466', earth: '#786a4c', crevice: '#525852', moss: '#4d7340', bed: '#4c6650', farField: '#6d9a48' }),
    dwarf: pal({ meadow: '#6d7b5a', meadowL: '#879470', meadowD: '#55634a', dry: '#97927a', floor: '#c9d2d6', rock: '#6a6c6e', rockL: '#9b9ea0', scree: '#85878a', snow: '#eceff1',
      snowS: '#cdd6dc', lush: '#4e6046', straw: '#a49f84', clover: '#5c6c50', bloom: '#949c84', earth: '#6c6152', crevice: '#44474a', moss: '#59644e', bed: '#56606a', farField: '#c6cfd3' }),
    orc: pal({ meadow: '#7f7656', meadowL: '#998b67', meadowD: '#645e47', dry: '#a48f68', floor: '#4e4636', rock: '#7c5c4c', rockL: '#a67e64', scree: '#8c705a', snow: '#a67e64',
      lush: '#68664a', straw: '#ab976c', clover: '#766c4c', bloom: '#957a58', earth: '#6f503a', crevice: '#4a3832', moss: '#5c5838', bed: '#4c4636', farField: '#857c5c' }) };
  // snowGround: snow over the meadow; snowLine: how high up a mountain the snow starts (0..1; 2: none); earth: worn/cracked
  // earth patches (lower = fewer); scorch: dark burnt patches; flowers: how many wild flowers; cover: how thick the grass tufts
  const LOOK = { human: { snowGround: 0, snowLine: 0.84, earth: -0.86, scorch: 2, flowers: 1, cover: 1 },
    elf: { snowGround: 0, snowLine: 0.9, earth: -0.95, scorch: 2, flowers: 2.1, cover: 1.25 },
    dwarf: { snowGround: 1, snowLine: 0.4, earth: -0.95, scorch: 2, flowers: 0, cover: 0.35 },
    orc: { snowGround: 0, snowLine: 2, earth: -0.42, scorch: 0.8, flowers: 0, cover: 0.45 } };
  const LAND_BAND = 170;
  function landW(map, x, y) { // [[race, weight], ...] summing to 1 (null: a race-blind map)
    const L = map && map.lands; if (!L) return null;
    const t = sstep((x - S.W / 2) / LAND_BAND + 0.5);
    const raw = map.kind !== 'island' ? [[L[0], 1 - t], [L[1], t]] : (() => { const u = sstep((y - map.midY) / LAND_BAND + 0.5); return [[L[0], (1 - t) * (1 - u)], [L[1], t * (1 - u)], [L[2], (1 - t) * u], [L[3], t * u]]; })();
    const out = []; for (const [r, w] of raw) { if (w <= 0.002) continue; const e = out.find(o => o[0] === r); if (e) e[1] += w; else out.push([r, w]); }
    return out;
  }
  const landOf = (map, x, y) => (map && map.lands && TR.landAt(map, x, y)) || 'human';
  function landPick(map, x, y, r) { const w = landW(map, x, y); if (!w) return 'human'; for (const [k, v] of w) if ((r -= v) <= 0) return k; return w[w.length - 1][0]; } // by the blend's weights (r: 0..1)
  function landMix(map, x, y, key) { const w = landW(map, x, y); if (!w) return C[key]; let c = [0, 0, 0]; for (const [r, k] of w) { const d = PAL[r][key]; c[0] += d[0] * k; c[1] += d[1] * k; c[2] += d[2] * k; } return c; }
  // how scenery in each land looks: rig.js o.land tint (instance colour) and snow (act). Trees: per tree, h 0..1 stable
  // (mode: rig.js o.land: 0 as painted, 1 times the tint, 2 the leaves take the tint's hue)
  const TINT1 = [1, 1, 1], AS_IS = { tint: TINT1, mode: 0, snow: 0 };
  function treeLook(land, h, id) {
    if (land === 'orc') return h < 0.4 ? { m: 'dead' + (id % 2), tint: TINT1, mode: 0, snow: 0 } // withered (dry brown, rust, dusty olive) and dead
      : { tint: h < 0.6 ? [0.56, 0.42, 0.22] : h < 0.8 ? [0.62, 0.36, 0.17] : [0.5, 0.46, 0.26], mode: 2, snow: 0 };
    if (land === 'dwarf') return { tint: TINT1, mode: 0, snow: 0.95 }; // snowed in
    if (land === 'elf') return h < 0.22 ? { tint: [0.78, 0.62, 0.2], mode: 2, snow: 0 } : h < 0.42 ? { tint: [0.58, 0.66, 0.5], mode: 2, snow: 0 } : AS_IS; // golden, silver-sage, fresh green
    return AS_IS;
  }
  const ROCK_LOOK = { human: AS_IS, elf: AS_IS, dwarf: { tint: TINT1, mode: 0, snow: 0.85 }, orc: { tint: [1.32, 0.86, 0.62], mode: 1, snow: 0 } };
  const COVER_LOOK = { human: AS_IS, elf: AS_IS, dwarf: { tint: TINT1, mode: 0, snow: 0.7 }, orc: { tint: [0.64, 0.52, 0.27], mode: 2, snow: 0 } };
  // each land's own TRELLIS props (biomes.js; 'orc:tree-withered' ...), once their pack is in: what stands in for the nature kit
  // (names missing from the pack are skipped, so a land keeps its tinted kit models until its own come)
  const R3 = { human: 'hum', elf: 'elf', dwarf: 'dwf', orc: 'orc' };
  const BIO_TREE = { human: { pine: ['tree-fir', 'tree-pine'], leaf: ['tree-linden', 'tree-elm', 'tree-maple', 'tree-birch', 'tree-poplar'], old: ['tree-beech', 'tree-linden-2', 'tree-elm'] },
    orc: { pine: ['tree-deadpine'], leaf: ['tree-withered', 'tree-rustleaf', 'tree-leaning', 'tree-bog', 'tree-thorn'], old: ['tree-skeleton', 'tree-leaning', 'tree-withered'] },
    elf: { pine: ['tree-spire'], leaf: ['tree-moonoak', 'tree-goldleaf', 'tree-twin', 'tree-weeping', 'tree-violet', 'tree-young'], old: ['tree-ancient', 'tree-moonoak', 'tree-twin'] },
    dwarf: { pine: ['tree-snowpine', 'tree-snowfirs', 'tree-snowspruce'], leaf: ['tree-snowbirch', 'tree-snowyoung', 'tree-snowpine'], old: ['tree-snowspruce', 'tree-snowbirch'] } };
  const BIO_ROCK = { orc: ['rock-cracked', 'rock-fangs'], elf: ['rock-mossy', 'rock-mossy', 'all:rock-ledge'], dwarf: ['rock-snowboulder', 'rock-ice', 'rock-snowboulder'], human: ['all:rock-boulder', 'all:rock-boulders', 'all:rock-ledge'] }; // ('all:' the models every land shares)
  const BIO_CRAG = { orc: ['rock-spire', 'rock-fangs', 'rock-cracked'], dwarf: ['rock-snowcrag', 'rock-snowboulder', 'rock-snowcrag'], elf: ['all:rock-cliff', 'all:rock-ledge', 'all:rock-peak'], human: ['all:rock-cliff', 'all:rock-peak', 'all:rock-ledge'] };
  const BIO_FOOT = { ...BIO_ROCK, orc: ['rock-cracked'] }; // (lying at a mountain's foot)
  const BIO_HOUSE = { cottage: 'house-cottage', farmhouse: 'house-hall', barn: 'house-barn', townhouse: 'house-tower' };
  const BIO_COVER = { orc: [0.55, ['grass-dry', 'bush-thorn', 'grass-dry']], elf: [0.3, ['fern', 'bush-flower']] }; // [share of patches, plants]
  const BIO_YARD = { orc: ['totem', 'all:crates', 'totem', 'all:barrels'], elf: ['log-mossy', 'all:beehives', 'all:barrow', 'all:table'], dwarf: ['sledge', 'brazier', 'all:woodshed', 'all:barrels'], human: ['haycart', 'stook', 'vines', 'all:woodshed', 'all:barrow', 'all:table', 'all:trough', 'all:sacks', 'all:beehives', 'all:handcart'] };
  // the map's own yard props (terrain.js: hay, barrels, a well, a cart, a stall) as real models, what suits the land
  const YARD_AS = { hay: ['all:hay'], barrels: ['all:barrels', 'all:crates', 'all:barrels', 'all:sacks'], well: ['all:well'], cart: ['all:cart', 'all:handcart'], stall: ['all:stall', 'all:stall-2'] };
  const YARD_LAND = { orc: { hay: ['all:crates'], stall: ['totem'], cart: ['all:handcart'] }, dwarf: { hay: ['all:woodshed', 'all:barrels'], cart: ['all:handcart', 'sledge'], stall: ['brazier'] }, elf: { hay: ['all:barrow', 'all:beehives'] } };
  const bioOf = (land, names, h) => { if (!BIO.ready || !names) return null; const ok = names.map(n => n.includes(':') ? n : R3[land] + ':' + n).filter(k => bioModel(k)); return ok.length ? ok[Math.floor(h * ok.length) % ok.length] : null; };
  const hash01 = (n) => ((Math.imul(n | 0, 2654435761) >>> 0) / 4294967296);
  const FAR_FARM = { human: ['windmill', 'windmill-2', 'granary', 'windmill'], orc: ['house-cottage', 'house-barn', 'house-cottage'], elf: ['house-cottage', 'house-tower', 'house-hall'], dwarf: ['house-cottage', 'house-hall', 'house-barn'] }; // far farmsteads
  const farBio = {};
  const bioPool = (k, o) => { const m = bioModel(k); return m ? pools.get('b:' + k, () => ({ geo: bioGeometry(m), mat: bioMaterial(m), o })) : null; };
  // far: a point on the far hills past the lane (their height says less about how dry they are)
  function groundColor(map, x, y, h, wet, far) {
    const w = landW(map, x, y);
    if (!w) return groundColorL(C, LOOK.human, map, x, y, h, wet, far);
    if (w.length === 1) return groundColorL(PAL[w[0][0]], LOOK[w[0][0]], map, x, y, h, wet, far);
    const c = [0, 0, 0]; for (const [r, k] of w) { const d = groundColorL(PAL[r], LOOK[r], map, x, y, h, wet, far); c[0] += d[0] * k; c[1] += d[1] * k; c[2] += d[2] * k; }
    return c;
  }
  function groundColorL(C, lk, map, x, y, h, wet, far) { // (C: the land's palette, lk: its LOOK)
    let c;
    if (NZ) { // swathes of lusher and drier grass, mottled; patches of clover, wild flowers and worn earth with soft rims
      // (the small detail fades out over the lane's last 90 px, so the lane's edge meets the plainer far ground without a seam)
      const [wx, wy] = NZ.warp(x, y), dk = far ? 0 : sstep(Math.min(y + MARGIN, S.H + MARGIN - y) / 90);
      const L = NZ.lush.GetNoise(wx, wy), M = NZ.mottle.GetNoise(x, y) * dk, F = NZ.fine.GetNoise(x, y) * dk, cv = NZ.cell.GetNoise(wx, wy), rim = sstep((NZ.edge.GetNoise(wx, wy) + 1) * 4);
      c = mixA(C.meadowD, C.meadowL, clamp(0.5 + 0.42 * L + 0.22 * M + 0.08 * F, 0, 1));
      if (L < -0.2) c = mixA(c, C.lush, clamp((-0.2 - L) * 1.7, 0, 0.65));
      if (L > 0.28) c = mixA(c, C.straw, clamp((L - 0.28) * 1.6, 0, 0.55));
      if (F < -0.3) c = mixA(c, C.lush, (-0.3 - F) * 0.45); else if (F > 0.45) c = mixA(c, C.bloom, (F - 0.45) * 0.45); // tufts
      if (cv > lk.scorch) c = mixA(c, C.scorch, 0.5 * rim * dk); else if (cv > 0.66) c = mixA(c, C.clover, 0.5 * rim); else if (cv < lk.earth) c = mixA(c, C.earth, (lk.earth > -0.8 ? 0.6 : 0.45) * rim * dk * clamp(0.6 + M, 0, 1)); else if (cv > 0.22 && cv < 0.4) c = mixA(c, C.bloom, 0.4 * rim);
      if (h > 8) c = mixA(c, C.dry, clamp((h - 8) / (far ? 90 : map.roll ? 60 : 30), 0, far ? 0.25 : 0.4) * (0.7 + 0.3 * M)); // hilltops are drier
      if (lk.snowGround) { // snowed in: drifts over most of it, the grass showing through in the hollows and on the windswept patches
        const sc = 0.72 + 0.62 * L + 0.34 * M + 0.12 * F + Math.max(0, h - 4) * 0.03;
        c = mixA(c, mixA(C.snowS, C.snow, clamp(0.55 + M * 1.4 + F * 0.6, 0, 1)), sstep((sc - 0.38) / 0.28) * 0.94);
      }
    } else {
      const n1 = Math.sin(x * 0.011 + Math.cos(y * 0.009) * 2.1) * 0.5 + 0.5, n2 = Math.sin(x * 0.031 - y * 0.027 + 1.7) * 0.5 + 0.5;
      c = mixA(C.meadowD, C.meadowL, n1 * 0.7 + n2 * 0.3);
      if (h > 8) c = mixA(c, C.dry, clamp((h - 8) / 30, 0, 0.45)); // hilltops are drier
      if (lk.snowGround) c = mixA(c, C.snow, 0.8 * sstep(n1 * 1.6));
    }
    for (const m of map.mtns || []) {
      if (x < m.bx0 || x > m.bx1 || y < m.by0 || y > m.by1) continue;
      const q = TR.mtnQ(m, x, y); if (q >= TR.MTN_SKIRT) continue;
      const r = q < 1 ? 1 : 0.85 * sstep((TR.MTN_SKIRT - q) / (TR.MTN_SKIRT - 1) * 1.15 - 0.15);
      if (m.steep) { const v = NZ ? NZ.mottle.GetNoise(x * 1.7, y * 1.7) : 0; c = mixA(c, mixA(C.foot || C.scree, C.scree, clamp(0.35 + v, 0, 1)), sstep((TR.MTN_SKIRT + v * 0.22 - q) / 0.3) * 0.9); continue; } // sand and scree at the rock's foot
      // up: how high on this mountain itself (the ground's height counts the hill it may stand on, which made whole mountains snowy)
      const cr = NZ ? crag(x + m.id * 211, y - m.id * 97) : 0.5, sn = NZ ? NZ.mottle.GetNoise(x * 1.7, y * 1.7) : 0;
      const up = NZ ? clamp(TR.mtnProf(q) + (q < 1 ? sstep((1 - q) / 0.3) * (cr - 0.5) * 0.42 : 0), 0, 1) : clamp(h / (m.h * VH), 0, 1);
      let rock = mixA(C.rock, C.rockL, up * 0.75);
      if (NZ) {
        rock = mixA(rock, C.rockL, 0.22 * sstep(Math.sin(h * 0.8 + sn * 2.4) * 1.5)); // layered rock
        rock = mixA(rock, C.crevice, clamp((0.46 - cr) * 1.6, 0, 0.62)); // darker in the gullies
        if (up < 0.55 && sn > 0.1) rock = mixA(rock, C.moss, clamp((sn - 0.1) * 1.4, 0, 0.45) * (1 - up / 0.55)); // moss low down
        rock = mixA(rock, C.snow, sstep((up - lk.snowLine + sn * 0.1 + (cr - 0.5) * 0.14) / (lk.snowLine < 0.6 ? 0.2 : 0.08)) * (lk.snowLine < 0.6 ? 0.92 : 0.85)); // snow on the crests of the tops (dwarf land: from low down)
      } else rock = mixA(rock, C.snow, sstep((up - lk.snowLine + 0.08) / 0.12) * 0.85);
      c = mixA(c, mixA(C.scree, rock, q < 1 ? 1 : 0.4), r); // grey rock, paler up high
    }
    if (wet) c = mixA(c, C.bed, 0.8);
    return c;
  }
  function groundMaterial() {
    const m = new LitMaterial({ roughness: 0.96, metalness: 0 });
    const gc = attribute('gcol', 'vec3'), p = texture(paintTex, uv()), wp = positionWorld;
    const inside = step(0, uv().x).mul(step(uv().x, 1)).mul(step(0, uv().y)).mul(step(uv().y, 1));
    // broad patches of warmer, drier and of cooler, lusher ground (a slight hue shift, not only lighter and darker)
    const hue = mix(vec3(1.05, 1.0, 0.88), vec3(0.95, 1.02, 1.05), smoothstep(0.3, 0.7, texture(noise, wp.xz.mul(1 / 410).add(0.21)).r));
    const { color: base, relief, film, drinks, sheen } = turf.lay(gc.mul(hue), vec4(p.rgb.mul(hue), p.a), wp, uv(), inside); // (its tufts, clods and drifts, and what the armies trod bare)
    // a gust running over the grass: the bent blades are a shade paler (green ground only)
    const grass = smoothstep(0.004, 0.05, base.g.sub(base.r.max(base.b).mul(0.92)));
    const c = base.mul(gustAt(wp).mul(AIR.on).mul(grass).mul(0.1).add(1));
    m.colorNode = fogged(c, seenAt(wp));
    // the fine relief of turf and earth, so a low sun picks out every tuft and clod; grey paving and snow lie smoother
    const top = base.r.max(base.g).max(base.b), soil = smoothstep(0.12, 0.4, top.sub(base.r.min(base.g).min(base.b)).div(top.add(0.01))).mul(0.7).add(0.3);
    m.relief = relief.xy.mul(RELIEF.x).add(relief.zw.mul(RELIEF.y)).mul(soil); m.film = film; m.drinks = drinks; m.sheen = sheen;
    return m;
  }
  // the earth under each land's turf, bare where armies walk (next/turf.js), and how far it is a badland (cracked)
  const MUD = { human: col('#6e5434'), elf: col('#5e4b32'), dwarf: col('#6b5f54'), orc: col('#70482f') };
  function mudAt(map, x, y) { const w = landW(map, x, y), c = [0, 0, 0, 0]; for (const [r, k] of w || [['human', 1]]) { const m = MUD[r]; c[0] += m[0] * k; c[1] += m[1] * k; c[2] += m[2] * k; if (r === 'orc') c[3] += k; } return c; }
  function makeGrid(xs, ys, hf, cf, mf) { // a grid mesh over sim x samples xs and y samples ys
    const nx = xs.length, ny = ys.length, N = nx * ny, pos = new Float32Array(N * 3), uvA = new Float32Array(N * 2), gc = new Float32Array(N * 3), gm = new Float32Array(N * 4);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, x = xs[i], y = ys[j], h = hf(x, y, i, j);
      pos[k * 3] = X(x); pos[k * 3 + 1] = h; pos[k * 3 + 2] = Z(y);
      uvA[k * 2] = x / S.W; uvA[k * 2 + 1] = 1 - (y + MARGIN) / GHt;
      const c = cf(x, y, h, i, j); gc[k * 3] = c[0]; gc[k * 3 + 1] = c[1]; gc[k * 3 + 2] = c[2]; gm.set(mf(x, y), k * 4);
    }
    const idx = new Uint32Array((nx - 1) * (ny - 1) * 6); let t = 0;
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i, b = a + nx, c = a + 1, d = b + 1; idx[t++] = a; idx[t++] = b; idx[t++] = c; idx[t++] = c; idx[t++] = b; idx[t++] = d; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uvA, 2)); g.setAttribute('gcol', new THREE.BufferAttribute(gc, 3)); g.setAttribute('gmud', new THREE.BufferAttribute(gm, 4));
    g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeVertexNormals(); g.computeBoundingSphere();
    return g;
  }
  // The lie of the land in its colour, so swells and hills read from high above: hollows damp and green, a little darker, brows dry,
  // bare earth where a slope is steep. (Which side is lit is the sun's business: light.js)
  function lieShade(map, c, x, y, h) {
    const s = 24, a = hG(x - s, y), b = hG(x + s, y), d = hG(x, y - s), e = hG(x, y + s), gx = (b - a) / (2 * s), gy = (e - d) / (2 * s), dip = (a + b + d + e) / 4 - h, sl = Math.hypot(gx, gy);
    const w = landW(map, x, y), P = w ? PAL[w[0][0]] : C;
    if (dip > 0.4) c = mixA(c, landMix(map, x, y, 'lush'), clamp((dip - 0.4) * 0.12, 0, 0.3)); else if (dip < -0.4) c = mixA(c, landMix(map, x, y, 'straw'), clamp((-dip - 0.4) * 0.1, 0, 0.3));
    if (sl > 0.36) c = mixA(c, P.earth, sstep((sl - 0.36) / 0.32) * 0.5);
    const k = 1 + clamp(-dip * 0.03, -0.13, 0.1);
    return [c[0] * k, c[1] * k, c[2] * k];
  }
  function buildGround(map) {
    for (const m of [ground, outer]) if (m) { grp.remove(m); m.geometry.dispose(); }
    const xs = [], ys = [];
    for (let i = 0; i <= W.gnx; i++) xs.push(i * GD);
    for (let j = 0; j <= W.gny; j++) ys.push(j * GD - MARGIN);
    const n = W.gnx + 1;
    ground = new THREE.Mesh(makeGrid(xs, ys, (x, y, i, j) => W.HG[j * n + i], (x, y, h, i, j) => { const wet = W.WL[j * n + i] === W.WL[j * n + i], c = groundColor(map, x, y, h, wet); return wet || !map.roll ? c : lieShade(map, c, x, y, h); }, (x, y) => mudAt(map, x, y)), groundMat);
    ground.receiveShadow = true; ground.renderOrder = 1; grp.add(ground); // (after all that stands on it: what a tree or a tank hides of it is not worked out)
    // the far ground: coarse, from 2200 past each end and 1500 past each side; inside the lane it tucks under the near ground,
    // deep under it away from the lane's edge (its 60 px triangles would poke up through a pond's bed or a deep crater)
    const ox = [], oy = [], step = 60;
    for (let x = -2200; x <= S.W + 2200; x += map.roll && x >= -240 && x < S.W + 240 ? step / 2 : step) ox.push(x);
    for (let y = -MARGIN - 1500; y <= S.H + MARGIN + 1500; y += map.roll && ((y >= -MARGIN - 240 && y < -MARGIN) || (y >= S.H + MARGIN && y < S.H + MARGIN + 240)) ? step / 2 : step) oy.push(y); // (finer beside the lane, where its swells run on)
    for (const v of [0, S.W]) if (!ox.includes(v)) ox.push(v);
    for (const v of [-MARGIN, S.H + MARGIN]) if (!oy.includes(v)) oy.push(v);
    ox.sort((a, b) => a - b); oy.sort((a, b) => a - b);
    const inLane = (x, y) => x >= 0 && x <= S.W && y >= -MARGIN && y <= S.H + MARGIN;
    const deepIn = (x, y) => x > step && x < S.W - step && y > -MARGIN + step && y < S.H + MARGIN - step;
    outer = new THREE.Mesh(makeGrid(ox, oy, (x, y) => inLane(x, y) ? (deepIn(x, y) ? -80 : x > 0 && x < S.W && y > -MARGIN && y < S.H + MARGIN ? hS(x, y) - 3 : hS(x, y)) : farH(map, x, y),
      (x, y, h) => { if (map.sea && h < WATER - 0.05 && !inLane(x, y)) return mixA(C.bed, C.deep, sstep((WATER - h) / 9)); // the far sea bed (the near one is painted)
        const c = NZ ? groundColor(map, x, y, h, false, !inLane(x, y)) : groundColor(map, clamp(x, 0, S.W), clamp(y, -MARGIN, S.H + MARGIN), h, false); const f = decorForest(x, y); return f > 0 ? mixA(c, landMix(map, x, y, 'floor'), f * 0.75) : c; }, (x, y) => mudAt(map, x, y)), groundMat);
    outer.receiveShadow = true; outer.renderOrder = 2; grp.add(outer);
  }
  // where the far hills are wooded (0..1)
  function decorForest(x, y) {
    const dx = x < 0 ? -x : x > S.W ? x - S.W : 0, dy = y < -MARGIN ? -MARGIN - y : y > S.H + MARGIN ? y - S.H - MARGIN : 0, d = Math.hypot(dx, dy);
    if (d <= 0) return 0;
    if (NZ) return sstep((NZ.woods.GetNoise(x, y) + 0.02) / 0.3) * sstep(d / 160);
    const v = Math.sin(x * 0.0067 + 0.4) * Math.cos(y * 0.0081 + 1.1) + 0.5 * Math.sin(x * 0.017 + y * 0.013);
    return sstep((v - 0.1) / 0.5) * sstep(d / 160); // woods start a little way out, so the lane's edge is open meadow
  }
  function normalsIn(i0, i1, j0, j1) {
    const nx = W.gnx + 1, g = ground.geometry, nor = g.attributes.normal.array, pos = g.attributes.position.array, HG = W.HG;
    for (let j = Math.max(0, j0); j <= Math.min(W.gny, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(W.gnx, i1); i++) {
      const k = j * nx + i, hl = HG[i > 0 ? k - 1 : k], hr = HG[i < W.gnx ? k + 1 : k], hu = HG[j > 0 ? k - nx : k], hd = HG[j < W.gny ? k + nx : k];
      const gx = (hr - hl) / (GD * ((i > 0) + (i < W.gnx))), gz = (hd - hu) / (GD * ((j > 0) + (j < W.gny))), l = Math.hypot(gx, 1, gz);
      nor[k * 3] = -gx / l; nor[k * 3 + 1] = 1 / l; nor[k * 3 + 2] = -gz / l; pos[k * 3 + 1] = HG[k];
    }
  }
  // a crater: a bowl with a low rim (view only; the sim keeps its own crater map for movement). Ground already dug gives way less
  // to each new crater (DG: how deep it is dug), so a shelled field turns into overlapping, churned craters rather than a pit,
  // and rims are only thrown up on ground that is still whole.
  function dent(x, y, r, depth) {
    if (!W.HG || craters > 1500) return;
    const n = W.gnx + 1, i0 = Math.max(0, Math.floor((x - r * 1.45) / GD)), i1 = Math.min(W.gnx, Math.ceil((x + r * 1.45) / GD));
    const j0 = Math.max(0, Math.floor((y - r * 1.45 + MARGIN) / GD)), j1 = Math.min(W.gny, Math.ceil((y + r * 1.45 + MARGIN) / GD));
    // (a plane shot down past the edge of the ground: nothing to dig. Its rows would come out negative in flushDents, and WebGPU
    // throws on that in the middle of the frame: the picture went black and the view had to start again)
    if (!(i1 >= i0 && j1 >= j0)) return;
    craters++;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * n + i; if (W.WL[k] === W.WL[k] && wetAt(i * GD, j * GD - MARGIN)) continue;
      const d = Math.hypot(i * GD - x, j * GD - MARGIN - y) / r; if (d >= 1.45) continue;
      const bowl = d < 1 ? -depth * (1 - d * d) * (1 - d * d * 0.3) : 0, rim = depth * 0.32 * Math.max(0, 1 - Math.pow((d - 1.08) / 0.36, 2));
      const dug = W.DG[k], kb = clamp(1 - dug / (depth * 1.6 + 0.2), 0.08, 1); // (a crater dug again sinks a little deeper, then hardly at all)
      W.HG[k] += bowl * kb + rim * Math.max(0, 1 - dug / 0.8); W.DG[k] = dug - bowl * kb; W.UG[k] = W.HG[k];
    }
    dentBox = dentBox ? [Math.min(dentBox[0], i0), Math.max(dentBox[1], i1), Math.min(dentBox[2], j0), Math.max(dentBox[3], j1)] : [i0, i1, j0, j1];
    for (const c of cover) if (!c.gone && Math.abs(c.x - x) < r * 1.2 && Math.hypot(c.x - x, c.y - y) < r * 1.2) { c.gone = true; coverDirty = true; }
  }
  // the bared mud of a pond that still holds water (a crater there slumps back: no dent, or its rim would stand out of the water)
  function soggy(x, y) { for (const pv of ponds) if (!pv.p.dry && (pv.p.stage ?? 4) < 4 && pondQ(pv.p, x, y) < 1.1) return true; return false; }
  // still under water in the sim (a pond boiled dry by a strike takes its crater before its water has drained away here)
  function wetAt(x, y) { if (!W.real) return true; const t = TR.typeAt(W.map, x, y); return t === TR.WATER || t === TR.DEEP || t === TR.SEA || t === TR.FORD; }
  function flushDents() {
    if (!dentBox || clock - dentAt < 0.15) return;
    normalsIn(dentBox[0] - 1, dentBox[1] + 1, dentBox[2] - 1, dentBox[3] + 1);
    const r0 = Math.max(0, dentBox[2] - 1), r1 = Math.min(W.gny, dentBox[3] + 1), w = (W.gnx + 1) * 3, g = ground.geometry;
    for (const a of [g.attributes.position, g.attributes.normal]) { a.clearUpdateRanges(); a.addUpdateRange(r0 * w, (r1 - r0 + 1) * w); a.needsUpdate = true; }
    dentBox = null; dentAt = clock; treeActive = true;
    if (coverDirty) drawCover();
    if (clods.length) drawClods(); // (they sit on the ground as dug now)
    return true;
  }

  // ---------------------------------------------------------------- the paint: fields, yards, plazas, scorch
  // the painted ground's colours per land: trodden ground (rgb), forest floor [lone wood, wood, litter a, litter b], pond shore
  // rings [outer .. inner]
  const TRODDEN = { human: '146,124,86', elf: '128,120,82', dwarf: '178,176,168', orc: '150,112,74' };
  const FLOOR = { human: ['rgba(52,70,30,0.35)', 'rgba(64,74,34,0.55)', 'rgba(130,88,40,0.45)', 'rgba(40,52,24,0.45)'],
    elf: ['rgba(44,78,34,0.4)', 'rgba(46,82,36,0.6)', 'rgba(150,120,50,0.45)', 'rgba(34,60,28,0.45)'],
    dwarf: ['rgba(228,234,238,0.4)', 'rgba(216,224,230,0.6)', 'rgba(64,74,58,0.5)', 'rgba(244,246,248,0.55)'],
    orc: ['rgba(72,62,46,0.3)', 'rgba(66,56,42,0.42)', 'rgba(38,32,26,0.5)', 'rgba(126,100,72,0.45)'] };
  const SHORE = { human: ['rgba(140,124,80,0.4)', 'rgba(176,156,108,0.85)', 'rgba(110,96,64,0.9)', 'rgba(62,72,54,0.9)'],
    elf: ['rgba(120,134,84,0.4)', 'rgba(172,164,116,0.85)', 'rgba(96,106,66,0.9)', 'rgba(46,78,60,0.9)'],
    dwarf: ['rgba(222,230,236,0.5)', 'rgba(238,243,246,0.92)', 'rgba(178,198,210,0.9)', 'rgba(66,88,104,0.9)'],
    orc: ['rgba(112,96,66,0.45)', 'rgba(118,102,72,0.88)', 'rgba(66,56,40,0.92)', 'rgba(52,54,34,0.9)'] };
  function paint(map) {
    const w = Math.round(S.W * PX), h = Math.round(GHt * PX);
    const c = paintCv || (paintCv = document.createElement('canvas'));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const t = c.getContext('2d'), F = { x: x => x * PX, y: y => (y + MARGIN) * PX }, R = rng(map.seed * 31 + 7);
    const path = pts => { t.beginPath(); pts.forEach(([x, y], i) => (i ? t.lineTo(F.x(x), F.y(y)) : t.moveTo(F.x(x), F.y(y)))); };
    t.clearRect(0, 0, w, h); t.filter = 'none';
    // the lane: trodden in front of each base, fading into the meadow towards the middle
    const LH = S.LANE_H || S.H, bands = S.BASE_DY > 0 ? [0, S.BASE_DY] : [0]; // (the coast is taller than its one base: the sea)
    for (const oy of bands) {
      const top = oy + 36, bot = oy + LH - 36;
      for (const side of [0, 1]) { // trodden dirt in front of each base, fading out towards the middle (packed snow, dust: its land's)
        const xa = side ? S.W - (map.x0 - 70) : map.x0 - 70, xb = side ? xa - 140 : xa + 140, td = TRODDEN[landOf(map, xa, oy + LH / 2)];
        const g = t.createLinearGradient(F.x(xa), 0, F.x(xb), 0); g.addColorStop(0, `rgba(${td},0.85)`); g.addColorStop(1, `rgba(${td},0)`);
        t.fillStyle = g;
        if (side) t.fillRect(F.x(xb), F.y(top - 20), (S.W - xb) * PX, (bot - top + 40) * PX); else t.fillRect(0, F.y(top - 20), F.x(xb), (bot - top + 40) * PX);
      }
      for (let i = 0; i < 1600; i++) { const x = R() * S.W, y = top + R() * (bot - top); const k = Math.min(x, S.W - x) < map.x0 ? 1 : 0; if (!k) continue; t.fillStyle = `rgba(${70 + R() * 40},${55 + R() * 30},30,${0.08 + R() * 0.1})`; t.fillRect(F.x(x), F.y(y), 2 + R() * 4, 1 + R() * 2); }
    }
    // wild flowers: a few everywhere, thick in the flower patches (the meadow's swathes and patches are the ground colour's noise)
    // (none in the snow or the badlands, twice as many in an elven forest, in its pale gold, violet and pink)
    for (let i = 0; i < 5200; i++) {
      const x = R() * S.W, y = -MARGIN + R() * GHt, f = R(), a = R(), lr = map.lands ? landPick(map, x, y, R()) : 'human', fl = LOOK[lr].flowers;
      if (a > (NZ ? flowersAt(x, y) : 0.4) * fl) continue;
      t.fillStyle = lr === 'elf' ? (f < 0.35 ? 'rgba(246,242,226,0.75)' : f < 0.6 ? 'rgba(240,214,120,0.75)' : f < 0.82 ? 'rgba(190,150,226,0.7)' : 'rgba(236,170,200,0.7)')
        : f < 0.5 ? 'rgba(240,236,220,0.7)' : f < 0.8 ? 'rgba(236,206,74,0.7)' : 'rgba(176,140,210,0.65)'; t.fillRect(F.x(x), F.y(y), 1.6, 1.6);
    }
    // forest floor
    t.filter = 'blur(6px)';
    for (const wd of map.woods) for (const cc of wd.blob) { const fl = FLOOR[landOf(map, cc.x, cc.y)]; t.fillStyle = wd.lone ? fl[0] : fl[1]; t.beginPath(); t.arc(F.x(cc.x), F.y(cc.y), (cc.r + (wd.lone ? 4 : 7)) * PX, 0, 7); t.fill(); }
    t.filter = 'none';
    for (const wd of map.woods) for (const cc of wd.blob) { const fl = FLOOR[landOf(map, cc.x, cc.y)]; for (let i = 0; i < cc.r; i++) { const a = R() * 6.283, d = Math.sqrt(R()) * cc.r; t.fillStyle = R() < 0.5 ? fl[2] : fl[3]; t.fillRect(F.x(cc.x + Math.cos(a) * d), F.y(cc.y + Math.sin(a) * d), 2 + R() * 2.5, 1.5 + R() * 2); } }
    // pond shores
    for (const p of map.ponds) {
      const ring = (q, cs, blur) => { t.filter = blur ? `blur(${blur}px)` : 'none'; path(pondPoly(p, q, 72)); t.closePath(); t.fillStyle = cs; t.fill(); };
      const sh = SHORE[landOf(map, p.x, p.y)]; // (an icy rim in the snow, black mud in the badlands)
      ring(1.4, sh[0], 6); ring(1.14, sh[1], 3); ring(1.03, sh[2], 2); ring(0.8, sh[3], 8);
      t.filter = 'none';
      if ((p.stage ?? 4) < 4) paintBed(t, F, p, waterQ(p), false); // the bed a boiling pond has given up
    }
    if (map.sea) paintSea(map, t, F, R);
    // crop fields
    const CROP = { wheat: ['#9b8346', '#d2b25c', 3.2], corn: ['#6b5434', '#5c7d2f', 2.6], pumpkin: ['#5e4a2e', '#4a6a2c', 2.4], cabbage: ['#6a5134', '#7aa18a', 2.8] };
    for (const f of map.farms) {
      const cr = CROP[f.crop] || CROP.wheat;
      t.save(); t.translate(F.x(f.x), F.y(f.y)); t.rotate(f.rot);
      t.fillStyle = cr[0]; t.fillRect(-f.w / 2 * PX, -f.d / 2 * PX, f.w * PX, f.d * PX);
      t.fillStyle = cr[1]; for (let y = -f.d / 2 + 3; y < f.d / 2 - 2; y += 5) t.fillRect((-f.w / 2 + 2) * PX, y * PX, (f.w - 4) * PX, cr[2] * PX);
      t.restore();
    }
    // village yards
    t.filter = 'blur(6px)';
    for (const hh of map.houses) { t.fillStyle = `rgba(${TRODDEN[landOf(map, hh.x, hh.y)]},0.45)`; t.save(); t.translate(F.x(hh.x), F.y(hh.y)); t.rotate(hh.rot); t.fillRect((-hh.w / 2 - 8) * PX, (-hh.d / 2 - 8) * PX, (hh.w + 16) * PX, (hh.d + 16) * PX); t.restore(); }
    t.filter = 'none';
    // ruins: old flagstones
    for (const r of map.ruins) {
      t.save(); t.translate(F.x(r.x), F.y(r.y)); t.rotate(r.rot);
      t.fillStyle = 'rgba(138,130,114,0.9)'; t.fillRect((-r.w / 2 - 3) * PX, (-r.d / 2 - 3) * PX, (r.w + 6) * PX, (r.d + 6) * PX);
      t.strokeStyle = 'rgba(70,64,54,0.45)'; t.lineWidth = 1;
      for (let x = -r.w / 2; x < r.w / 2; x += 5) for (let y = -r.d / 2; y < r.d / 2; y += 4) if (R() < 0.85) t.strokeRect(x * PX, y * PX, (4 + R()) * PX, (3 + R()) * PX);
      t.restore();
    }
    // the bases: each side's plaza in the look of its Age, edged in its colour
    for (const oy of bands) for (const side of [0, 1]) plaza(t, F, side, oy, LH, W.ages[side] || 1);
    // the middle line: short, faint dashes (bolder ones read as a sports pitch's markings close up)
    t.setLineDash([9, 24]); t.strokeStyle = 'rgba(255,240,200,.13)'; t.lineWidth = 2;
    t.beginPath(); t.moveTo(F.x(S.W / 2), F.y(S.TOP - 20)); t.lineTo(F.x(S.W / 2), F.y(S.BOT + 20)); t.stroke(); t.setLineDash([]);
    // where each side's home quarter ends (units inside fight for their home, sim homeEdge): longer faint dashes in its colour
    if (S.homeEdge) for (const side of [0, 1]) {
      const x = S.homeEdge(side); t.filter = 'blur(1.5px)'; t.setLineDash([26, 18]); t.strokeStyle = side ? 'rgba(236,104,84,.3)' : 'rgba(104,156,240,.3)'; t.lineWidth = 5;
      t.beginPath(); t.moveTo(F.x(x), F.y(S.TOP - 20)); t.lineTo(F.x(x), F.y(S.BOT + 20)); t.stroke(); t.setLineDash([]); t.filter = 'none';
    }
    // what the battle left so far
    for (const m of W.marks) drawMark(t, F, m);
    if (paintTex && (paintTex._w !== w || paintTex._h !== h)) paintTex.dispose(); // a new map size: the texture is made again at the new size
    if (!paintTex) { paintTex = new THREE.CanvasTexture(c); paintTex.colorSpace = THREE.SRGBColorSpace; paintTex.anisotropy = 4; }
    paintTex._w = w; paintTex._h = h;
    paintTex.needsUpdate = true;
    W.F = F;
  }
  // the yard covers the building land, from where a base's land begins (behind it the sea, or the map's end) out to the build line;
  // in front of it lies the wall ground (wallGround), out to frontX (read from the sim each time: they go by the map)
  const landX = () => S.LAND_X || 0, yardW = () => (S.BUILD_X || S.BASE_W) - landX(), yardX = side => side ? S.W - landX() - yardW() : landX(), frontX = () => S.FRONT_X || S.BUILD_X || S.BASE_W;
  // The two columns of the grid in front of the build line that take only walls (sim FRONT): a strip of bare packed earth and
  // rubble with the footing of a wall marked out on it, a row of battlements in the side's colour along its front edge
  const WALL_BED = { 1: ['#6d5a41', '#8d7a5c'], 2: ['#685c4c', '#8f8371'], 3: ['#6b665a', '#918c7e'], 4: ['#75736d', '#99978f'], 5: ['#383431', '#575049'] };
  function wallGround(t, F, side, oy, LH, age) {
    const bx = S.BUILD_X, w = frontX() - bx; if (!(w > 0)) return;
    const [bed, stone] = WALL_BED[age] || WALL_BED[1], X0 = side ? S.W - bx - w : bx, y0 = oy + 28, hh = LH - 56, R = rng(age * 53 + side * 29 + oy + 5);
    const front = side ? X0 : X0 + w, back = side ? X0 + w : X0, d = side ? 1 : -1, hue = side ? '214,72,56' : '62,122,214';
    t.save(); t.beginPath(); t.rect(F.x(X0), F.y(y0), w * PX, hh * PX); t.clip();
    t.fillStyle = bed; t.globalAlpha = 0.86; t.fillRect(F.x(X0), F.y(y0), w * PX, hh * PX); t.globalAlpha = 1;
    t.filter = 'blur(3px)'; for (let i = 0; i < 60; i++) { t.fillStyle = R() < 0.5 ? 'rgba(20,14,8,0.16)' : 'rgba(255,240,210,0.09)'; t.beginPath(); t.ellipse(F.x(X0 + R() * w), F.y(y0 + R() * hh), (6 + R() * 16) * PX, (5 + R() * 9) * PX, R() * 3, 0, 7); t.fill(); }
    t.filter = 'none';
    for (let i = 0; i < 900; i++) { t.fillStyle = R() < 0.6 ? stone : 'rgba(30,24,18,0.5)'; t.globalAlpha = 0.35 + R() * 0.4; t.fillRect(F.x(X0 + R() * w), F.y(y0 + R() * hh), (0.8 + R() * 2) * PX, (0.7 + R() * 1.4) * PX); }
    t.globalAlpha = 1;
    // the footings of the two wall lines: a course of set stones along each column
    for (const c of [w / 4, w * 3 / 4]) for (let y = y0 + 2; y < y0 + hh - 3; y += 6.4) for (const e of [-5.6, 0.4]) { const v = (R() - 0.5) * 26; t.fillStyle = shadeHex(stone, v); t.fillRect(F.x(X0 + c + e + (R() - 0.5)), F.y(y + (R() - 0.5)), (4.6 + R()) * PX, (4.9 + R()) * PX); }
    // the battlements
    t.fillStyle = `rgba(${hue},.8)`; t.fillRect(F.x(Math.min(front, front + d * 3)), F.y(y0), 3 * PX, hh * PX);
    for (let y = y0 + 6; y < y0 + hh - 8; y += 18) t.fillRect(F.x(Math.min(front + d * 2, front + d * 9)), F.y(y), 7 * PX, 9 * PX);
    t.restore();
    t.strokeStyle = `rgba(${hue},.45)`; t.lineWidth = 2; for (const y of [y0 + 1, y0 + hh - 1]) { t.beginPath(); t.moveTo(F.x(back), F.y(y)); t.lineTo(F.x(front), F.y(y)); t.stroke(); }
  }
  function plaza(t, F, side, oy, LH, age) {
    wallGround(t, F, side, oy, LH, age);
    const YW = yardW(), L = PLAZA[age] || PLAZA[1], x0 = yardX(side), y0 = oy + 28, hh = LH - 56, x1 = x0 + YW, R = rng(age * 97 + side * 13 + oy);
    t.save(); t.beginPath(); t.rect(F.x(x0 + 6), F.y(y0), (YW - 12) * PX, hh * PX); t.clip();
    t.fillStyle = L.base; t.fillRect(F.x(x0), F.y(y0), YW * PX, hh * PX);
    if (L.dirt) plazaDirt(t, F, side, oy, x0, y0, hh, R);
    if (L.gravel) { for (let i = 0; i < 4000; i++) { t.fillStyle = `rgba(${90 + R() * 60},${88 + R() * 55},${80 + R() * 45},0.5)`; t.fillRect(F.x(x0 + R() * YW), F.y(y0 + R() * hh), 1.5, 1.5); } for (let i = 0; i < 14; i++) { t.fillStyle = 'rgba(170,166,152,0.8)'; t.fillRect(F.x(x0 + R() * YW), F.y(y0 + R() * hh), 30 + R() * 30, 24 + R() * 20); } }
    if (L.size) {
      const s = L.size;
      for (let gy = y0, row = 0; gy < y0 + hh; gy += s * (L.round ? 0.8 : 1), row++) for (let gx = x0 + (row % 2 ? s / 2 : 0) - s; gx < x1; gx += s) {
        const v = (R() - 0.5) * 18; t.fillStyle = shadeHex(L.stone, v);
        if (L.round) { t.beginPath(); t.ellipse(F.x(gx + s / 2), F.y(gy + s * 0.4), s * 0.45, s * 0.36, 0, 0, 7); t.fill(); }
        else { t.fillRect(F.x(gx + 0.6), F.y(gy + 0.6), (s - 1.2) * PX, (s - 1.2) * PX); }
      }
      t.strokeStyle = L.line; t.lineWidth = 1; if (!L.round) for (let gy = y0; gy < y0 + hh; gy += s) { t.beginPath(); t.moveTo(F.x(x0), F.y(gy)); t.lineTo(F.x(x1), F.y(gy)); t.stroke(); }
    }
    if (L.paint) { t.strokeStyle = L.paint; t.lineWidth = 2; t.setLineDash([12, 8]); for (const y of [y0 + hh * 0.33, y0 + hh * 0.67]) { t.beginPath(); t.moveTo(F.x(x0 + 10), F.y(y)); t.lineTo(F.x(x1 - 10), F.y(y)); t.stroke(); } t.setLineDash([]); }
    if (L.inlay) { t.strokeStyle = L.inlay; t.lineWidth = 2; const cx = side ? S.W - S.HQ_X : S.HQ_X, cy = oy + LH / 2; for (const r of [60, 110, 170]) { t.beginPath(); t.arc(F.x(cx), F.y(cy), r * PX, 0, 7); t.stroke(); } for (let a = 0; a < 8; a++) { t.beginPath(); t.moveTo(F.x(cx + Math.cos(a * 0.785) * 60), F.y(cy + Math.sin(a * 0.785) * 60)); t.lineTo(F.x(cx + Math.cos(a * 0.785) * 220), F.y(cy + Math.sin(a * 0.785) * 220)); t.stroke(); } }
    t.restore();
    t.strokeStyle = side ? 'rgba(214,72,56,.7)' : 'rgba(62,122,214,.7)'; t.lineWidth = 3; t.strokeRect(F.x(x0 + 6), F.y(y0), (YW - 12) * PX, hh * PX);
  }
  // a side reached its next Age: only its yards are painted again (and the marks of the battle in them), not the whole map
  function newPlaza(side) {
    if (!paintCv || !W.F) return;
    const t = paintCv.getContext('2d'), F = W.F, LH = S.LANE_H || S.H, x0 = side ? S.W - frontX() : landX(), YW = frontX() - landX(); // (with the wall ground)
    for (const oy of S.BASE_DY > 0 ? [0, S.BASE_DY] : [0]) {
      plaza(t, F, side, oy, LH, W.ages[side] || 1);
      const y0 = oy + 28, hh = LH - 56;
      t.save(); t.beginPath(); t.rect(F.x(x0 + 6), F.y(y0), (YW - 12) * PX, hh * PX); t.clip();
      for (const m of W.marks) if (m.x + m.r * 1.5 > x0 && m.x - m.r * 1.5 < x0 + YW && m.y + m.r * 1.5 > y0 && m.y - m.r * 1.5 < y0 + hh) drawMark(t, F, m);
      t.restore();
      for (let y = y0; y <= y0 + hh + TILE; y += TILE) for (let x = x0; x <= x0 + YW + TILE; x += TILE) touched(Math.min(x, x0 + YW), Math.min(y, y0 + hh), 2);
    }
  }
  // Medieval: a village yard of trodden earth: soft darker and lighter swathes, grass creeping in at the edges, a cobbled road
  // from the HQ out to the wall line, worn cart tracks between the build rows, pebbles
  function plazaDirt(t, F, side, oy, x0, y0, hh, R) {
    const YW = yardW(), B0 = landX(), XS = v => side ? S.W - v : v, ell = (x, y, rx, ry, a) => { t.beginPath(); t.ellipse(F.x(x), F.y(y), rx * PX, ry * PX, a, 0, 7); t.fill(); };
    t.filter = 'blur(5px)';
    for (let i = 0; i < 170; i++) { const r = 8 + R() * 28, f = R(); t.fillStyle = f < 0.4 ? 'rgba(118,96,64,0.32)' : f < 0.8 ? 'rgba(170,150,112,0.3)' : 'rgba(132,112,70,0.3)'; ell(x0 + R() * YW, y0 + R() * hh, r, r * (0.5 + R() * 0.4), R() * 3); }
    for (let i = 0; i < 110; i++) { // grass at the edges (most near the rim, a few tufts inside)
      const e = R(), x = e < 0.35 ? x0 + R() * YW : XS(B0 + (R() < 0.5 ? 10 + R() * 30 : YW - 20 - R() * 40)), y = e < 0.35 ? (R() < 0.5 ? y0 + R() * 26 : y0 + hh - R() * 26) : y0 + R() * hh, r = 5 + R() * 16;
      t.fillStyle = R() < 0.6 ? 'rgba(98,122,56,0.5)' : 'rgba(122,138,70,0.4)'; ell(x, y, r, r * 0.7, R() * 3);
    }
    t.filter = 'blur(2px)'; // cart tracks along a few of the gaps between build rows
    for (const r of [1, 7]) { const y = oy + S.LANE_MID - 207 + r * 46; t.fillStyle = 'rgba(176,156,118,0.42)'; t.fillRect(F.x(x0 + 8), F.y(y - 3.2), (YW - 16) * PX, 6.4 * PX); t.fillStyle = 'rgba(96,78,52,0.35)'; for (const d of [-2.2, 2.2]) t.fillRect(F.x(x0 + 8), F.y(y + d - 0.6), (YW - 16) * PX, 1.2 * PX); }
    t.filter = 'none';
    // the cobbled road: from in front of the HQ out to the wall line, in the gap above the middle row
    const ry = oy + S.LANE_MID - 23, xa = XS(S.HQ_X + 30), xb = XS(B0 + YW - 4), lo = Math.min(xa, xb), w = 9;
    t.fillStyle = 'rgba(120,104,80,0.9)'; t.fillRect(F.x(lo), F.y(ry - w / 2 - 1), Math.abs(xb - xa) * PX, (w + 2) * PX);
    for (let x = lo; x < lo + Math.abs(xb - xa); x += 2.6) for (let y = ry - w / 2 + 1.2, row = 0; y < ry + w / 2 - 0.6; y += 2.3, row++) { const v = (R() - 0.5) * 34; t.fillStyle = `rgb(${158 + v | 0},${146 + v | 0},${124 + v | 0})`; ell(x + (row % 2) * 1.3 + (R() - 0.5) * 0.5, y, 1.05 + R() * 0.25, 0.9, R()); }
    for (const d of [-1, 1]) { t.fillStyle = 'rgba(92,80,62,0.9)'; for (let x = lo; x < lo + Math.abs(xb - xa); x += 3.4) ell(x, ry + d * (w / 2 + 0.6), 1.6, 1.1, R()); } // kerb stones
    for (let i = 0; i < 1400; i++) { const v = R(); t.fillStyle = v < 0.5 ? 'rgba(150,138,112,0.65)' : v < 0.8 ? 'rgba(96,82,60,0.5)' : 'rgba(184,170,140,0.6)'; t.fillRect(F.x(x0 + R() * YW), F.y(y0 + R() * hh), (0.8 + R() * 1.4) * PX, (0.7 + R() * 1.1) * PX); }
  }
  function shadeHex(hex, v) { const n = parseInt(hex.slice(1), 16), r = clamp(((n >> 16) & 255) + v, 0, 255) | 0, g = clamp(((n >> 8) & 255) + v, 0, 255) | 0, b = clamp((n & 255) + v, 0, 255) | 0; return `rgb(${r},${g},${b})`; }
  function paintSea(map, t, F, R) {
    const sea = map.sea, span = seaReach(sea), y0 = sea.back ? -MARGIN : sea.y - span, stp = 4, w = Math.ceil(S.W / stp), h = Math.ceil((sea.back ? GHt : 2 * span) / stp);
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const cx = cv.getContext('2d'), img = cx.createImageData(w, h), d = img.data;
    const SAND = [200, 184, 136], WET = [150, 132, 92], BED = [118, 124, 92], SILT = [60, 78, 72], DEEP = [30, 46, 52];
    const mx = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const x = (i + 0.5) * stp, y = y0 + (j + 0.5) * stp; if (!bySea(sea, x, y)) continue; const dep = TR.seaDepth(sea, x, y); if (dep <= 0.05) continue;
      const c = dep < 0.9 ? mx(SAND, WET, dep / 0.9) : dep < 2.8 ? mx(WET, BED, (dep - 0.9) / 1.9) : dep < 5 ? mx(BED, SILT, sstep((dep - 2.8) / 2.2)) : mx(SILT, DEEP, sstep((dep - 5) / 4));
      const k = (j * w + i) * 4; d[k] = c[0]; d[k + 1] = c[1]; d[k + 2] = c[2]; d[k + 3] = 255 * sstep(dep / 0.3);
    }
    cx.putImageData(img, 0, 0);
    t.save(); t.filter = 'blur(2px)'; t.drawImage(cv, F.x(0), F.y(y0), w * stp * PX, h * stp * PX); t.restore();
  }
  // a crater as the paint layer shows it: a dark bowl, a ring of turned-up lighter earth at its rim (the dent's rim sits at 0.7
  // of the mark), rays of thrown soil, clods and stones strewn round it, soot in the bowl of a strong blast (m.s: 0.35..1)
  function drawCrater(t, F, m) {
    const R = rng(((m.x * 31) | 0) * 7 + ((m.y * 17) | 0)), cx = F.x(m.x), cy = F.y(m.y), r = m.r * PX, s = m.s || 0.7;
    const ring = (k, rag, c) => { const n = 22, a0 = R() * 6.283; t.beginPath(); for (let i = 0; i < n; i++) { const a = a0 + i / n * 6.283, q = r * k * (1 + (R() - 0.5) * rag); t.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); } t.closePath(); t.fillStyle = c; t.fill(); };
    for (let i = 0, n = 6 + ((R() * 6) | 0); i < n; i++) {
      const a = R() * 6.283, w = 0.08 + R() * 0.12, L = r * (0.9 + R() * 0.6 * s), r0 = r * 0.5;
      t.beginPath(); t.moveTo(cx + Math.cos(a - w) * r0, cy + Math.sin(a - w) * r0); t.lineTo(cx + Math.cos(a) * L, cy + Math.sin(a) * L); t.lineTo(cx + Math.cos(a + w) * r0, cy + Math.sin(a + w) * r0); t.closePath();
      const g = t.createRadialGradient(cx, cy, r0, cx, cy, L); g.addColorStop(0, 'rgba(92,72,48,0.5)'); g.addColorStop(1, 'rgba(92,72,48,0)'); t.fillStyle = g; t.fill();
    }
    // (torn turf, fresh earth turned up at the rim, damp earth in the bowl. How deep it is the sun shows: the dent is real)
    ring(0.8, 0.42, 'rgba(112,90,62,0.5)'); ring(0.62, 0.24, 'rgba(126,104,74,0.62)'); ring(0.5, 0.2, 'rgba(92,72,50,0.72)'); ring(0.27, 0.3, 'rgba(66,52,38,0.55)');
    for (let i = 0, n = 8 + s * 16; i < n; i++) { const a = R() * 6.283, d = r * (0.6 + R() * 0.7); t.fillStyle = R() < 0.72 ? `rgba(${58 + R() * 30 | 0},${44 + R() * 20 | 0},${28 + R() * 12 | 0},0.75)` : 'rgba(142,134,120,0.7)'; t.fillRect(cx + Math.cos(a) * d, cy + Math.sin(a) * d, (0.8 + R() * 1.6) * PX, (0.8 + R() * 1.3) * PX); }
    if (s > 0.8) { const g2 = t.createRadialGradient(cx, cy, 0, cx, cy, r * 0.6); g2.addColorStop(0, `rgba(16,13,10,${(0.24 * s).toFixed(2)})`); g2.addColorStop(1, 'rgba(0,0,0,0)'); t.fillStyle = g2; t.fillRect(cx - r, cy - r, r * 2, r * 2); }
  }
  function drawMark(t, F, m) {
    if (m.k === 'crater' && m.s != null) return drawCrater(t, F, m);
    const r = m.r * PX, g = t.createRadialGradient(F.x(m.x), F.y(m.y), 0, F.x(m.x), F.y(m.y), r);
    if (m.k === 'crater') { g.addColorStop(0, 'rgba(46,36,26,0.85)'); g.addColorStop(0.55, 'rgba(84,66,46,0.7)'); g.addColorStop(0.8, 'rgba(120,98,70,0.35)'); g.addColorStop(1, 'rgba(0,0,0,0)'); }
    else if (m.k === 'scorch') { g.addColorStop(0, 'rgba(22,18,14,0.75)'); g.addColorStop(0.7, 'rgba(40,32,24,0.35)'); g.addColorStop(1, 'rgba(0,0,0,0)'); }
    else if (m.k === 'ash') { g.addColorStop(0, 'rgba(60,56,52,0.6)'); g.addColorStop(1, 'rgba(0,0,0,0)'); }
    else if (m.k === 'mud') { g.addColorStop(0, 'rgba(40,32,24,0.45)'); g.addColorStop(0.7, 'rgba(48,38,28,0.2)'); g.addColorStop(1, 'rgba(0,0,0,0)'); } // a blast in a pond's wet mud
    else if (m.k === 'moss') { g.addColorStop(0, 'rgba(56,84,32,0.5)'); g.addColorStop(0.65, 'rgba(70,98,40,0.22)'); g.addColorStop(1, 'rgba(0,0,0,0)'); } // where Elf roots broke the ground
    else { g.addColorStop(0, 'rgba(124,112,96,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0)'); }
    t.fillStyle = g; t.fillRect(F.x(m.x) - r, F.y(m.y) - r, r * 2, r * 2);
  }
  // The paint is one big picture (3104 px wide and more): after a mark only the 256 px tiles it touches go to the graphics card again, copied
  // into the texture there. Sending the whole picture (9 MB and up) two or three times a second made every fight stutter.
  const TILE = 256, dirty = new Set();
  let tileTex = null;
  function touched(x, y, r) { // battlefield px, a circle
    if (!paintCv || !W.F) return;
    const nx = Math.ceil(paintCv.width / TILE), ny = Math.ceil(paintCv.height / TILE), t = v => Math.floor(v / TILE), px = W.F.x(x), py = W.F.y(y), pr = r * PX + 2;
    for (let j = Math.max(0, t(py - pr)); j <= Math.min(ny - 1, t(py + pr)); j++) for (let i = Math.max(0, t(px - pr)); i <= Math.min(nx - 1, t(px + pr)); i++) { dirty.add(j * nx + i); W.paintDirty = true; } // (a mark past the edge of the ground touches none)
  }
  const touchedPond = p => touched(p.x, p.y, Math.max(p.rx, p.ry) * 1.4 + 60); // (its bed and the marks round it)
  function sendPaint() {
    const n = dirty.size, w = paintCv.width, h = paintCv.height, nx = Math.ceil(w / TILE), R = st.renderer;
    if (n * TILE * TILE > w * h / 2 || w < TILE || h < TILE) { dirty.clear(); paintTex.needsUpdate = true; return; }
    if (!tileTex) {
      const c = document.createElement('canvas'); c.width = c.height = TILE;
      tileTex = new THREE.CanvasTexture(c); tileTex.colorSpace = THREE.SRGBColorSpace; tileTex.generateMipmaps = false; tileTex.minFilter = THREE.LinearFilter;
    }
    const cx = tileTex.image.getContext('2d'), at = new THREE.Vector3(); let left = n;
    R.initTexture(paintTex);
    for (const k of dirty) {
      const x = Math.min((k % nx) * TILE, w - TILE), y = Math.min(((k / nx) | 0) * TILE, h - TILE);
      cx.clearRect(0, 0, TILE, TILE); cx.drawImage(paintCv, x, y, TILE, TILE, 0, 0, TILE, TILE); tileTex.needsUpdate = true;
      paintTex.generateMipmaps = --left === 0; // (the smaller sizes are made once, after the last tile)
      R.copyTextureToTexture(tileTex, paintTex, null, at.set(x, h - y - TILE, 0)); // (canvas pictures lie upside down in a texture)
    }
    paintTex.generateMipmaps = true; dirty.clear();
  }

  // s (craters): how strong the blast was, 0.35..1 (the crater's rays, clods and soot)
  function mark(x, y, r, k, s) {
    if (W.marks.length > 1400) W.marks.splice(0, 100);
    const m = { x, y, r, k }; if (s != null) m.s = s;
    if (k === 'crater') for (let i = W.marks.length - 1, n = Math.max(0, i - 160); i >= n; i--) { const q = W.marks[i]; if (q.k === k && q.r > r * 0.8 && Math.hypot(q.x - x, q.y - y) < q.r * 0.6) return; } // (ploughed up already: painted again and again a shelled field turned into black stains)
    W.marks.push(m);
    if (paintCv && W.F) { drawMark(paintCv.getContext('2d'), W.F, m); touched(x, y, r * 1.5); } // (1.5: a crater's rays reach past its rim)
  }

  // ---------------------------------------------------------------- water
  // (how it looks: water.js)
  function buildWater(map) {
    for (const m of water) { grp.remove(m); m.geometry.dispose(); } water = [];
    ponds = map.ponds.map((p, i) => { const q = waterQ(p); return { p, i, q, from: q, to: q, t: 1, mesh: null, hot: 0, stage: p.stage ?? 4, mat: waterMaterial(landOf(map, p.x, p.y)) }; });
    for (const pv of ponds) pondSheet(pv);
    if (map.sea) addWater(new THREE.Mesh(seaGeometry(map), waterMaterial('sea')), WATER);
  }
  function addWater(m, y) { m.position.y = y; m.renderOrder = 2; m.receiveShadow = true; grp.add(m); water.push(m); return m; }
  // the sea's sheet: only where the sea is (one flat plane from side to side also showed as blue puddles wherever the meadow dips
  // below the sea's level), its points 12 px by 6 px over the lane and 6 by 12 along the shores behind the bases, coarser past the map's edge
  function seaGeometry(map) {
    const sea = map.sea, span = seaReach(sea), xs = [], ys = [], far = 72, B = sea.back ? Math.ceil(backReach(sea) / 12) * 12 : 0;
    for (let x = -2200; x < 0; x += 40) xs.push(x); for (let x = 0; x < S.W; x += x < B || x >= S.W - B ? 6 : 12) xs.push(x); for (let x = S.W; x <= S.W + 2200; x += 40) xs.push(x);
    const c0 = Math.floor((sea.y - span) / 12) * 12, c1 = sea.y + span, y0 = -MARGIN - 10, y1 = S.H + MARGIN;
    if (B) for (let y = y0 - 640; y < y0; y += 40) ys.push(y); if (B) for (let y = y0; y < c0; y += 12) ys.push(y);
    for (let y = c0; y <= c1; y += GD) ys.push(y);
    if (B) for (let y = ys[ys.length - 1] + 12; y < y1; y += 12) ys.push(y); if (B) for (let y = Math.max(ys[ys.length - 1], y1) + 40; y < y1 + 640; y += 40) ys.push(y);
    const nx = xs.length, ny = ys.length, D = new Float32Array(nx * ny), wet = new Uint8Array(nx * ny), near = new Uint8Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = xs[i], y = ys[j], k = j * nx + i, on = x >= 0 && x <= S.W && y >= -MARGIN && y <= S.H + MARGIN;
      if (!bySea(sea, clamp(x, 1, S.W - 1), y)) { D[k] = -9; continue; }
      const d = on ? TR.seaDepth(sea, clamp(x, 1, S.W - 1), y) : farSea(map, x, y), h = on ? hS(x, y) : farH(map, x, y);
      wet[k] = d > 0.02 ? 1 : 0; D[k] = Math.min(WATER - h, d * VH);
    }
    // the waterline, as points a few px apart: where the depth changes sign between two neighbours
    const line = [], cut = (a, b, xa, ya, xb, yb) => { if ((D[a] > 0) === (D[b] > 0)) return; const t = D[a] / (D[a] - D[b]); line.push([xa + (xb - xa) * t, ya + (yb - ya) * t]); };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; if (i + 1 < nx) cut(k, k + 1, xs[i], ys[j], xs[i + 1], ys[j]); if (j + 1 < ny) cut(k, k + nx, xs[i], ys[j], xs[i], ys[j + 1]); }
    // (the sheet goes on under the beach for some 14 px: a blast's waves run up on it, ripples.js)
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (wet[j * nx + i]) for (let v = Math.max(0, j - 2); v <= Math.min(ny - 1, j + 2); v++) for (let u = Math.max(0, i - 2); u <= Math.min(nx - 1, i + 2); u++) if (Math.abs(xs[u] - xs[i]) < 15 && Math.abs(ys[v] - ys[j]) < 15) near[v * nx + u] = 1;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; if (!near[k] || wet[k]) continue; let by = false; for (let v = Math.max(0, j - 1); v <= Math.min(ny - 1, j + 1); v++) for (let u = Math.max(0, i - 1); u <= Math.min(nx - 1, i + 1); u++) if (wet[v * nx + u]) by = true; if (!by) D[k] = Math.min(WATER - (xs[i] >= 0 && xs[i] <= S.W && ys[j] >= -MARGIN && ys[j] <= S.H + MARGIN ? hS(xs[i], ys[j]) : farH(map, xs[i], ys[j])), -0.6); } // (dry until then, also where the meadow dips)
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; if (!near[k] || wet[k]) continue; let rim = false; for (let v = Math.max(0, j - 1); v <= Math.min(ny - 1, j + 1); v++) for (let u = Math.max(0, i - 1); u <= Math.min(nx - 1, i + 1); u++) if (!near[v * nx + u]) rim = true; if (rim) D[k] = Math.min(D[k], -5); } // (and at its rim it runs out to nothing, however high a wave comes)
    const off = shoreIndex(line, far), at = new Int32Array(nx * ny).fill(-1), idx = [], pts = [];
    const pt = k => { if (at[k] < 0) { at[k] = pts.length; pts.push(k); } return at[k]; };
    for (let j = 0; j + 1 < ny; j++) for (let i = 0; i + 1 < nx; i++) { const a = j * nx + i, b = a + nx; if (!(near[a] && near[a + 1] && near[b] && near[b + 1]) && !(wet[a] || wet[a + 1] || wet[b] || wet[b + 1])) continue; idx.push(pt(a), pt(b), pt(a + 1), pt(a + 1), pt(b), pt(b + 1)); }
    const g = sheetGeometry(pts.length, idx), P = g.attributes.position.array, A = g.attributes.wat.array;
    pts.forEach((k, n) => {
      const x = xs[k % nx], y = ys[(k / nx) | 0], e = off(x, y); P[n * 3] = X(x); P[n * 3 + 2] = Z(y);
      A[n * 3] = D[k]; A[n * 3 + 1] = D[k] > 0 ? e : -e; A[n * 3 + 2] = D[k] > 0 ? sstep((e - 6) / 60) * sstep(D[k] / 5) : 0; // (the swell dies away in the shallows)
    });
    return g;
  }

  // ---------------------------------------------------------------- what grows and floats in a pond: reeds and water lilies in the
  // Humans' farm ponds and the Elves' pools (boiled away once the water has sunk a step), ice floes on the dwarves' lakes (gone once
  // a blast heats the water), dead reeds round the orcs' bogs
  let pondDecoSig = '', pondHitN = 0, pondHitAt = 0;
  const pondDeco = {}, POND_HITS = new WeakMap(); // (the blasts a map's reeds, lilies and floes have taken; kept if the view starts again)
  // a blast tears up the reeds and lilies it reaches and breaks the ice floes (the pond itself boils away with the shelling: below)
  function hitPondDeco(x, y, r, dmg) {
    const map = W.map; if (dmg < 60 || !map.ponds.some(p => Math.abs(p.x - x) < p.rx * 1.6 + r && Math.abs(p.y - y) < Math.max(p.rx, p.ry) * 1.6 + r)) return;
    let h = POND_HITS.get(map); if (!h) POND_HITS.set(map, h = []);
    if (!h.some(q => Math.hypot(q[0] - x, q[1] - y) + r * 0.8 <= q[2])) { h.push([x, y, r * 0.8]); pondHitN++; } // (not one inside an earlier, wider one)
  }
  function drawPondDeco() {
    const map = W.map; if (!map) return;
    const sig = (BIO.ready ? 'b' : '-') + ponds.map(pv => (pv.p.dry ? 'd' : (pv.p.stage ?? 4)) + (pv.t < 1 ? 'm' : '')).join('') + pondHitN;
    if (sig === pondDecoSig || (pondDecoSig && clock < pondHitAt)) return; pondDecoSig = sig; pondHitAt = clock + 0.2;
    const hits = POND_HITS.get(map) || [], hit = (x, y) => hits.some(q => Math.hypot(q[0] - x, q[1] - y) < q[2]);
    const lay = (k, make, x, y, h, yaw, sc) => { if (hits.length && hit(x, y)) return; let p = pondDeco[k]; if (!p) { p = make(); if (!p) return; pondDeco[k] = p; p.on = 0; } if (!p.on) { p.begin(); p.on = 1; } p.put(X(x), h, Z(y), yaw, sc, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1e5); };
    const put = (k, x, y, h, yaw, sc) => lay(k, () => { const m = bioModel(k); return m && new Pool(grp, bioGeometry(m), bioMaterial(m), { cap: 64, shadow: false }); }, x, y, h, yaw, sc);
    const grow = (kind, v, x, y, h, yaw, sc) => lay(kind + v, () => new Pool(grp, pondPlantGeometry(kind, v), still, { cap: 48, shadow: kind === 'reeds' }), x, y, h, yaw, sc);
    for (const p of Object.values(pondDeco)) { p.begin(); p.on = 1; }
    for (const pv of ponds) {
      const p = pv.p, land = landOf(map, p.x, p.y), R = rng(pv.i * 131 + 17), c = Math.cos(p.rot), sn = Math.sin(p.rot);
      const at = (a, q) => { const lx = Math.cos(a) * q * p.rx, ly = Math.sin(a) * q * p.ry; return [p.x + lx * c - ly * sn, p.y + lx * sn + ly * c]; };
      if ((land === 'human' || land === 'elf') && !p.dry && (p.stage ?? 4) >= 4 && pv.t >= 1) {
        const elf = land === 'elf', y = waterY(p, 1), size = Math.sqrt(p.rx * p.ry), shoreAt = (a, q) => at(a, q * wobV(p, a));
        for (let i = 0, n = Math.round(size / (elf ? 26 : 17)); i < n; i++) { // stands of reeds along the shore, their feet in the water
          const a0 = R() * 6.283, m = 3 + ((R() * 4) | 0);
          for (let j = 0; j < m; j++) { const [x, yy] = shoreAt(a0 + (j - m / 2) * 6 / size + R() * 0.03, 0.93 + R() * 0.1); grow('reeds', (R() * 3) | 0, x, yy, Math.max(hS(x, yy), y - 1.4), R() * 6.283, 0.75 + R() * 0.4); }
        }
        for (let i = 0, n = Math.round(size / (elf ? 13 : 24)); i < n; i++) { // rafts of lilies in the still water near it
          const a0 = R() * 6.283, q0 = 0.62 + R() * 0.2, m = 2 + ((R() * 3) | 0);
          for (let j = 0; j < m; j++) { const [x, yy] = shoreAt(a0 + (R() - 0.5) * 22 / size, q0 + (R() - 0.5) * 0.16); const v = (R() * 4) | 0; grow(R() < (elf ? 0.6 : 0.3) ? 'bloom' : 'lily', v, x, yy, y + 0.08, R() * 6.283, 0.8 + R() * 0.5); }
        }
      }
      if (BIO.ready && land === 'dwarf' && !p.dry && (p.stage ?? 4) >= 4 && pv.t >= 1) {
        const n = clamp(Math.round(p.rx * p.ry / 420), 2, 8), y = waterY(p, pv.q) + 0.04;
        for (let i = 0; i < n; i++) { const [x, yy] = at(R() * 6.283, 0.45 + R() * 0.42); put('dwf:ice-floe', x, yy, y, R() * 6.283, 0.45 + R() * 0.55); }
      }
      if (BIO.ready && land === 'orc') {
        const n = Math.round((p.rx + p.ry) * 0.18);
        for (let i = 0; i < n; i++) { const [x, yy] = at(R() * 6.283, 1.0 + R() * 0.14); if (TR.typeAt(map, x, yy) === TR.OPEN || TR.typeAt(map, x, yy) === TR.MUD) put('orc:reeds-dead', x, yy, hS(x, yy) - 0.2, R() * 6.283, 0.8 + R() * 0.5); }
      }
    }
    for (const p of Object.values(pondDeco)) { p.end(); p.on = 0; }
  }

  // ---------------------------------------------------------------- ponds that boil away (GEP 2026-12-19)
  // The sim (terrain.js boil) heats a pond with every blast that lands in it and lowers its water in four steps (p.stage 4 full
  // .. 0 dry), shrinking it to POND_Q[stage] of its outline; the shore it gives up is baked mud everything crosses. Here the
  // water sheet sinks and shrinks to match (over DRAIN_T s; a strike's flash boils it off in under a second), the bed it leaves
  // is painted wet mud that dries and cracks a few seconds later, steam rises where blasts hit the water and keeps rising off a
  // hot pond, and a pond that boils dry goes up in a cloud of steam.
  // one pond's water sheet at reach q (1: the whole pond, tucked a little under its bank; less: sunk into its bed)
  // (its points lie in rings from the middle out, closer together near the shore; each knows its depth over the bed there)
  const RINGS = [0.18, 0.36, 0.52, 0.65, 0.76, 0.84, 0.9, 0.95, 1, 1.05, 1.1, 1.18, 1.26], SPOKES = 72, pondIdx = [];
  for (let i = 0; i < SPOKES; i++) { const j = (i + 1) % SPOKES; pondIdx.push(0, 1 + j, 1 + i); for (let r = 0; r + 1 < RINGS.length; r++) { const a = 1 + r * SPOKES, b = a + SPOKES; pondIdx.push(a + i, a + j, b + i, b + i, a + j, b + j); } }
  function pondGeometry(pv, q) {
    const p = pv.p, y = waterY(p, q), g = sheetGeometry(1 + RINGS.length * SPOKES, pondIdx), P = g.attributes.position.array, A = g.attributes.wat.array, full = q >= 1;
    const ring = pondPoly(p, 1, SPOKES), edge = full ? 1.02 : q, off = shoreIndex(pondPoly(p, edge, SPOKES * 3), 64), skin = p.dry || (p.stage ?? 4) < 4 || pv.t < 1 ? 0 : 1;
    const put = (n, x, yy, k) => { const e = off(x, yy); P[n * 3] = X(x); P[n * 3 + 2] = Z(yy); A[n * 3] = k > edge * 1.2 ? Math.min(y - hS(x, yy), -5) : k > edge * 1.09 ? Math.min(y - hS(x, yy), -0.3) : y - hS(x, yy); /* (at its rim it always runs out to nothing, however high a wave comes) */ A[n * 3 + 1] = k < edge ? e : -e; A[n * 3 + 2] = skin; };
    put(0, p.x, p.y, 0);
    RINGS.forEach((r, j) => { const k = full ? r * 1.02 : r * q; for (let i = 0; i < SPOKES; i++) put(1 + j * SPOKES + i, p.x + (ring[i][0] - p.x) * k, p.y + (ring[i][1] - p.y) * k, k); });
    return g;
  }
  function pondSheet(pv) {
    if (pv.mesh) { grp.remove(pv.mesh); pv.mesh.geometry.dispose(); const j = water.indexOf(pv.mesh); if (j >= 0) water.splice(j, 1); pv.mesh = null; }
    const p = pv.p, q = pv.q; if (q <= 0.03) return;
    pv.mesh = addWater(new THREE.Mesh(pondGeometry(pv, q), pv.mat), waterY(p, q));
  }
  // where units wade: the water's new edge and level (units on the bed it left walk on the mud)
  function pondWL(pv) {
    const p = pv.p, n = W.gnx + 1, R = Math.max(p.rx, p.ry) * 1.6, qw = waterQ(p), y = waterY(p, qw), qe = qw >= 1 ? 1.02 : qw;
    const i0 = Math.max(0, Math.floor((p.x - R) / GD)), i1 = Math.min(W.gnx, Math.ceil((p.x + R) / GD)), j0 = Math.max(0, Math.floor((p.y - R + MARGIN) / GD)), j1 = Math.min(W.gny, Math.ceil((p.y + R + MARGIN) / GD));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * n + i, q = pondQ(p, i * GD, j * GD - MARGIN); if (q >= 1.02) continue;
      W.WL[k] = q < qe ? y : NaN; W.UG[k] = q < qe ? Math.max(W.HG[k], y - WADE) : W.HG[k];
    }
    if (ctx.onWater) ctx.onWater(i0, j0, i1, j1);
  }
  function drainPonds(dt) {
    for (const pv of ponds) {
      if (pv.t < 1) {
        pv.t = Math.min(1, pv.t + dt / (pv.fast ? 0.8 : DRAIN_T));
        const q = pv.from + (pv.to - pv.from) * sstep(pv.t);
        if (Math.abs(q - pv.q) > 0.012 || pv.t >= 1) { pv.q = pv.t >= 1 ? pv.to : q; pondSheet(pv); }
        if (pv.t >= 1) pondWL(pv);
      }
      if (pv.dryPaint && clock >= pv.dryPaint) { pv.dryPaint = 0; if (paintCv && W.F) { const t = paintCv.getContext('2d'); W.marks = W.marks.filter(m => m.k !== 'mud' || pondQ(pv.p, m.x, m.y) >= 1.04); paintBed(t, W.F, pv.p, waterQ(pv.p), false); for (const m of W.marks) if (pondQ(pv.p, m.x, m.y) < 1.4) drawMark(t, W.F, m); touchedPond(pv.p); } } // (splashes in the wet mud dry over)
    }
  }
  function pondSteam(dt) {
    if (!ctx.fx || !dt) return;
    for (const pv of ponds) {
      if (pv.hot <= 0.01) continue;
      const p = pv.p; pv.hot = Math.max(0, pv.hot - dt / (p.dry ? 45 : 24));
      if (!seen(p.x, p.y)) continue;
      let n = dt * pv.hot * (4 + p.rx * 0.07); // wisps a second, more off a big pond
      while (n > 0) {
        if (n < 1 && Math.random() > n) break; n--;
        const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * Math.max(0.2, p.dry ? 0.9 : pv.q * 0.92), c = Math.cos(p.rot), sn = Math.sin(p.rot);
        const lx = Math.cos(a) * r * p.rx, ly = Math.sin(a) * r * p.ry, x = p.x + lx * c - ly * sn, y = p.y + lx * sn + ly * c;
        ctx.fx.steam(X(x), (pv.mesh && !p.dry ? pv.mesh.position.y : hS(x, y)) + 0.4, Z(y), 0.9 + pv.hot * 0.9, 0.06 + pv.hot * 0.12);
      }
    }
  }
  // the bed a pond has given up, from its old shore in to the water's edge now (qw): wet, dark mud when just bared, later pale
  // mud baked into cracked plates, darker towards the water
  function paintBed(t, F, p, qw, fresh) {
    const R = rng(((p.x * 13 + p.y * 7) | 0) + (fresh ? 1 : 0)), poly = (q, rev) => { const pts = pondPoly(p, q, 72); if (rev) pts.reverse(); pts.forEach(([x, y], i) => i ? t.lineTo(F.x(x), F.y(y)) : t.moveTo(F.x(x), F.y(y))); t.closePath(); };
    t.save();
    t.beginPath(); poly(1.05); if (qw > 0.03) poly(Math.max(0.03, qw - 0.03), true); // (the ring between: the water keeps its own bed)
    t.clip('evenodd');
    const ring = (q, c, blur) => { t.filter = blur ? `blur(${blur}px)` : 'none'; t.beginPath(); poly(q); t.fillStyle = c; t.fill(); };
    if (fresh) { ring(1.08, 'rgba(84,72,52,0.96)', 2); ring(qw + (1 - qw) * 0.45, 'rgba(66,58,44,0.9)', 5); }
    else {
      ring(1.08, 'rgba(162,146,112,0.97)', 2); ring(qw + (1 - qw) * 0.6, 'rgba(146,128,96,0.9)', 7); ring(qw + (1 - qw) * 0.25, 'rgba(118,102,76,0.85)', 6);
      t.filter = 'none';
      // cracks: baked plates of mud with dark seams between (a Voronoi pattern, drawn per pixel into a small canvas)
      const bx = pondPoly(p, 1.07, 48); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const [x, y] of bx) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      x0 = Math.floor(x0); y0 = Math.floor(y0);
      const w = Math.ceil((x1 - x0) * PX) + 1, h = Math.ceil((y1 - y0) * PX) + 1, cs = 8.5 * PX, gw = Math.ceil(w / cs) + 2, gh = Math.ceil(h / cs) + 2;
      const pts = new Float32Array(gw * gh * 3), own = new Int32Array(gw * gh);
      for (let i = 0; i < gw * gh; i++) { pts[i * 3] = (i % gw - 1 + 0.05 + R() * 0.9) * cs; pts[i * 3 + 1] = (((i / gw) | 0) - 1 + 0.05 + R() * 0.9) * cs; pts[i * 3 + 2] = R(); own[i] = i; }
      for (let i = gw * gh - 1; i >= 0; i--) if (R() < 0.3) { const n = R() < 0.5 ? i + 1 : i + gw; if (n < gw * gh) own[i] = own[n]; } // (some plates never split: bigger, odd-shaped ones)
      const oc = document.createElement('canvas'); oc.width = w; oc.height = h; const oct = oc.getContext('2d'), id = oct.createImageData(w, h), D = id.data, dd = new Float32Array(9), dn = new Int32Array(9);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const q = pondQ(p, x0 + i / PX, y0 + j / PX); if (q > 1.07 || q < qw - 0.03) continue;
        const gx = ((i / cs) | 0) + 1, gy = ((j / cs) | 0) + 1; let d1 = 1e9, n1 = 0, m = 0;
        for (let v = gy - 1; v <= gy + 1; v++) for (let u = gx - 1; u <= gx + 1; u++) { const n = v * gw + u, dx = pts[n * 3] - i, dy = pts[n * 3 + 1] - j, d = dx * dx + dy * dy; dd[m] = d; dn[m++] = n; if (d < d1) { d1 = d; n1 = n; } }
        const o1 = own[n1]; let d2 = 1e9; for (let k = 0; k < 9; k++) if (own[dn[k]] !== o1 && dd[k] < d2) d2 = dd[k];
        const e = Math.sqrt(d2) - Math.sqrt(d1), o = (j * w + i) * 4, fade = q > 1.0 ? (1.07 - q) / 0.07 : 1, tn = pts[o1 * 3 + 2], sw = 0.75 + tn * 0.55; // (e: how far into its plate; sw: how wide its seam has opened)
        if (e < sw) { D[o] = 50; D[o + 1] = 38; D[o + 2] = 26; D[o + 3] = 200 * (1 - e / sw * 0.6) * fade; continue; } // a seam
        const lit = e < sw + 1.3 ? 20 : 0;
        D[o] = 150 + tn * 16 + lit; D[o + 1] = 134 + tn * 14 + lit; D[o + 2] = 102 + tn * 10 + lit; D[o + 3] = (60 + tn * 30 + lit * 2) * fade; // the plate (its curled edge catches the light)
      }
      oct.putImageData(id, 0, 0); t.drawImage(oc, F.x(x0), F.y(y0));
      // stones and dead weed left on the bottom
      for (let i = 0; i < p.rx * p.ry * 0.012; i++) { const a = R() * 6.283, r = Math.sqrt(R()) * 0.95, c = Math.cos(p.rot), sn = Math.sin(p.rot), lx = Math.cos(a) * r * p.rx, ly = Math.sin(a) * r * p.ry; t.fillStyle = R() < 0.6 ? 'rgba(92,88,80,0.8)' : 'rgba(70,74,48,0.6)'; t.fillRect(F.x(p.x + lx * c - ly * sn), F.y(p.y + lx * sn + ly * c), 1 + R() * 2, 1 + R() * 1.6); }
    }
    t.filter = 'none';
    t.restore();
  }

  // ---------------------------------------------------------------- trees
  const TREE_V = { pine: 3, leaf: 3, old: 2 };
  const treePool = (key, fn) => pools.get('t:' + key, fn);
  // once the model pack (blds.js) is in, the lane's trees are the nature kit's painted ones (nat:pine0 ...; a burnt tree that
  // falls is one of its dead trees); until then, or without it, the low-poly ones. The stump stays low-poly.
  let treeNat = false, treeStump = null;
  const natPool = (k) => { const m = natModel(k); return m ? pools.get('n:' + k, () => ({ geo: bldGeometry(m), mat: natMaterial(m) })) : null; }; // (tint + snow per tree: its land)
  BIO.onReady.push(() => { if (W.map && W.map.lands) { buildTrees(W.map); treeActive = true; buildHouses(W.map); buildStatic(W.map); pondDecoSig = ''; if (W.decorK >= 0) { buildDecor(W.map, W.decorK); buildCover(W.map, W.decorK); } } });
  BLD.onReady.push(() => { treeActive = true; if (W.map) { buildHouses(W.map); buildStatic(W.map); if (W.decorK >= 0) { buildDecor(W.map, W.decorK); buildCover(W.map, W.decorK); } } });
  function buildTrees(map) {
    pools.begin(); pools.end(); // (the last match's lands: their trees are not among this one's, so nothing else would empty them)
    trees = map.trees.map(t => {
      const land = landOf(map, t.x, t.y), h = hash01(t.id), lk = treeLook(land, h, t.id);
      const bio = BIO_TREE[land] ? bioOf(land, BIO_TREE[land][t.kind], hash01(t.id * 13 + 5)) : null; // (its land's own tree)
      return bio ? { t, v: (t.id * 7 + 3) % TREE_V[t.kind] || 0, fall: 0, bio: 'bio:' + bio, tint: TINT1, mode: 0, snow: 0 } : { t, v: (t.id * 7 + 3) % TREE_V[t.kind] || 0, fall: 0, m: lk.m, tint: lk.tint, mode: lk.mode, snow: lk.snow };
    });
    treeActive = true;
  }
  function drawTrees(s) {
    const now = s ? s.t : 0;
    let active = false;
    const list = ['pine', 'leaf', 'old'], nat = !!natModel('pine0');
    if (nat !== treeNat) { pools.begin(); pools.end(); treeNat = nat; } // switching sets: empty the other one
    const P_ = {};
    for (const k of list) for (let v = 0; v < TREE_V[k]; v++) {
      if (nat) { P_[k + v] = natPool(k + v); P_[k + v + 'b'] = natPool('dead' + ((v + k.length) % 2)); P_['dead0'] = natPool('dead0'); P_['dead1'] = natPool('dead1'); continue; }
      P_[k + v] = treePool(k + v, () => treeGeometry(k, v)); P_[k + v + 'b'] = treePool(k + v + 'b', () => treeGeometry(k, v, { burnt: true }));
    }
    if (nat) for (const tv of trees) if (tv.bio && !P_[tv.bio]) { const bp = bioPool(tv.bio.slice(4)); if (bp) P_[tv.bio] = bp; }
    // burnt trees left standing, and stumps: the props' own once they are in (b: 'burnt' already comes charred, so less soot on it)
    const bs = nat && BIO.ready ? ['all:tree-burnt', 'all:tree-dead'].map(k => bioPool(k)).filter(Boolean) : []; bs.forEach((p, i) => { P_['snag' + i] = p; });
    const snag = (t, v) => bs.length ? 'snag' + (t.id % bs.length) : t.kind + v + 'b', soot = (t) => bs.length ? (t.id % bs.length ? 0.7 : 0.3) : nat ? 0.62 : 0.9;
    const stump = (nat && BIO.ready && bioPool('all:stump')) || treePool('stump', () => treeGeometry('stump', 0));
    if (stump !== treeStump) { if (treeStump) { treeStump.begin(); treeStump.end(); } treeStump = stump; }
    for (const k in P_) P_[k].begin(); stump.begin();
    snags = [];
    for (const tv of trees) {
      if (LOST.has(tv.t)) continue;
      const t = tv.t, x = X(t.x), z = Z(t.y), y = hS(t.x, t.y) - 0.4, pk = (nat && tv.bio && P_[tv.bio]) ? tv.bio : (nat && tv.m && P_[tv.m]) ? tv.m : t.kind + tv.v, tn = nat ? tv.tint : TINT1, sn = nat ? tv.snow : 0, md = nat ? tv.mode : 0;
      if (t.alive) {
        let ch = tv.sc || 0; if (t.fire != null) { ch = Math.max(ch, Math.min(0.8, (now - t.fire) / BURN_T)); active = true; }
        P_[pk].put(x, y, z, t.rot || 0, t.s, 0, md, sn, tn[0], tn[1], tn[2], 0, 7, 0, ch, 1e5); // (7: lower while they fight round it, rig.js)
      } else if (t.how === 'burn' && !tv.top) { // burnt out: a charred dead tree left standing (until a blast or a vehicle knocks it down)
        P_[snag(t, tv.v)].put(x, y, z, t.rot || 0, t.s * (nat ? 0.92 : 1), 0, 0, 0, 1, 1, 1, 0, 0, 0, soot(t), 1e5);
        snags.push(tv);
      } else {
        const t0 = tv.top ? tv.top.t : (t.downT || 0), fa = tv.top ? tv.top.a : (t.fallA || 0), u = clamp((now - t0) / (tv.top ? 1.4 : 1.1), 0, 1); if (u < 1) active = true;
        const burnt = t.how === 'burn', fall = u * u;
        (burnt ? P_[snag(t, tv.v)] : P_[pk]).put(x, y + (t.how === 'crush' ? -0.6 : 0), z, Math.PI / 2 - fa, t.s * (t.how === 'crush' ? 0.9 : burnt && nat ? 0.92 : 1), 0, burnt ? 0 : md, burnt ? 0 : sn, burnt ? 1 : tn[0], burnt ? 1 : tn[1], burnt ? 1 : tn[2], 0, 0, fall, burnt ? soot(t) : t.how === 'blast' ? Math.max(0.35, tv.sc || 0) : Math.max(0.1, tv.sc || 0), 1e5);
        if (t.how !== 'crush') stump.put(x, y, z, t.rot || 0, t.s, 0, 0, 0, 1, 1, 1, 0, 0, 0, burnt ? 0.8 : 0, 1e5);
      }
    }
    for (const k in P_) P_[k].end(); stump.end();
    treeActive = active;
  }
  // a standing snag goes over: away from what hit it (view only: the sim counts a burnt tree as gone already)
  function topple(tv, a) { if (tv.top) return; tv.top = { t: simT, a }; treeActive = true; if (ctx.fx) { const t = tv.t; ctx.fx.dust(X(t.x), hS(t.x, t.y) + 2, Z(t.y), 5, 0.45); ctx.fx.chunks(X(t.x), hS(t.x, t.y) + 6, Z(t.y), 2, 8, ['#2a2420', '#3a302a']); } }
  function snagHits(s) { // tanks, cars and walkers driving into a snag knock it down
    if (!snags.length || !s || clock < snagAt) return; snagAt = clock + 0.2;
    for (const u of s.units) {
      if (!u.alive || u.fly || !(u.mob >= 2)) continue;
      for (const tv of snags) { const t = tv.t; if (tv.top || Math.abs(t.x - u.x) > u.r + 6) continue; const d = Math.hypot(t.x - u.x, t.y - u.y); if (d < u.r * 0.9 + 4 * t.s) topple(tv, Math.atan2(t.y - u.y, t.x - u.x)); }
    }
  }
  // a blast scorches the trees round it (the more, the closer and stronger) and knocks down snags
  function scorchTrees(e, r, k) {
    const map = W.map; if (!map.tb) return;
    const R = r * 1.6 + 6;
    for (let by = ((e.y - R) / 16) | 0; by <= ((e.y + R) / 16 | 0); by++) for (let bx = ((e.x - R) / 16) | 0; bx <= ((e.x + R) / 16 | 0); bx++) {
      const ids = map.tb.get(by * 1000 + bx); if (!ids) continue;
      for (const id of ids) {
        const tv = trees[id]; if (!tv) continue; const t = tv.t, d = Math.hypot(t.x - e.x, t.y - e.y); if (d > R) continue;
        const f = 1 - d / R;
        if (t.alive) { tv.sc = Math.min(0.62, Math.max(tv.sc || 0, (e.burn ? 0.4 : 0.18) + 0.4 * k * f)); treeActive = true; }
        else if (t.how === 'burn' && !tv.top) { if (d < r * 1.1 + 2 || (d < r * 1.6 + 4 && Math.random() < 0.75)) topple(tv, Math.atan2(t.y - e.y, t.x - e.x)); }
        else if (e.dmg >= 250 && d < r + 3 && !LOST.has(t)) { // a fallen trunk (and its stump) where a crater opens is blown to splinters
          LOST.add(t); treeActive = true; if (ctx.fx && seen(t.x, t.y)) ctx.fx.chunks(X(t.x), hS(t.x, t.y) + 3, Z(t.y), 5, 24, t.how === 'burn' ? ['#2a2420', '#3a302a'] : ['#5c4231', '#7a5b42', '#c9a46e'], { size: 0.9, life: 1.5 });
        }
      }
    }
  }
  function treeFire(s, dt) { // flames and smoke from burning trees; burnt-out snags smoulder a while
    if (!ctx.fx || !dt) return;
    for (const tv of trees) {
      const t = tv.t;
      if (!t.alive) { if (t.how === 'burn' && !LOST.has(t) && simT - (t.downT || 0) < 25 && Math.random() < dt * 0.8 && seen(t.x, t.y)) ctx.fx.smoke(X(t.x) + rnd(-1, 1), hS(t.x, t.y) + (tv.top ? 2 : 9 * t.s), Z(t.y) + rnd(-1, 1), 0.7, 0.3); continue; }
      if (t.fire == null || !seen(t.x, t.y)) continue;
      const y = hS(t.x, t.y) + 12 * t.s; ctx.fx.fire(X(t.x) + rnd(-3, 3), y + rnd(-3, 4), Z(t.y) + rnd(-3, 3), dt * 10, 1.1); if (Math.random() < dt * 3) ctx.fx.smoke(X(t.x), y + 8, Z(t.y), 1.2, 0.5);
    }
  }

  // ---------------------------------------------------------------- houses
  // where a house's rubble lies: on the ground as it is dug now (its corners and its middle)
  const heapY = h => { const c = Math.cos(h.rot) * 0.42, s = Math.sin(h.rot) * 0.42; let y = hS(h.x, h.y); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) y += hS(h.x + a * h.w * c - b * h.d * s, h.y + a * h.w * s + b * h.d * c); return y / 5; };
  function buildHouses(map) {
    for (const hv of houses) for (const p of Object.values(hv.pools)) p.dispose();
    houses = map.houses.map(h => {
      const c = Math.cos(h.rot), s = Math.sin(h.rot); let lo = Infinity, hi = -Infinity;
      for (const [lx, ly] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) { const y = hS(h.x + lx * h.w / 2 * c - ly * h.d / 2 * s, h.y + lx * h.w / 2 * s + ly * h.d / 2 * c); lo = Math.min(lo, y); hi = Math.max(hi, y); }
      const land = landOf(map, h.x, h.y), bio = land !== 'human' && bioOf(land, [BIO_HOUSE[h.style] || 'house-cottage'], 0); // (a race's own house carries its own snow)
      return { h, y: h.alive ? hi : heapY(h), fd: hi - lo + 1.5, pools: {}, models: {}, stage: -1, roofOff: 0, fall: null, hp: h.hp, hitT: 0, land, snow: land === 'dwarf' && !bio ? 0.9 : 0 };
    });
  }
  // a village house as the RTS pack's house of its style (blds.js nat:house0..), stretched a little to the house's footprint,
  // on a plinth into the slope; whole (0) or with a charred roof (1) it has its roof apart, so the roof lifts off; badly broken
  // (2) the walls stand cut down; a ruin (3) is the low-poly heap. The tile roofs take the house's roof colour (thatch-brown,
  // red or slate tiles, in the instance colour). Until the pack has loaded, the low-poly houses stand in.
  const HSTYLE = { cottage: ['house0', 22], farmhouse: ['house1', 27], barn: ['barn0', 26], townhouse: ['house2', 32] };
  const ROOF_RGB = [[0.36, 0.17, 0.06], [0.45, 0.09, 0.042], [0.12, 0.14, 0.165]];
  function houseModel(hv) {
    const st = HSTYLE[hv.h.style] || HSTYLE.cottage;
    if (hv.land !== 'human') { const bk = bioOf(hv.land, [BIO_HOUSE[hv.h.style] || 'house-cottage'], 0), bm = bk && bioModel(bk); if (bm && bm.d.split != null) return { mdl: bm, tgt: st[1], bio: true }; } // (its race's own house)
    const mdl = natModel(st[0]); return mdl && mdl.d.split != null ? { mdl, tgt: st[1] } : null;
  }
  // the plinth: courses of cut stone round a mortar core, the top course wide enough to show as flagstones round the walls
  // (the core goes on down: a crater beside the house bares its footing, not the air under it)
  function stonePlinth(kp, w, h, d, y, c) {
    const n = Math.max(1, Math.round(h / 2.1)), rh = h / n, out = 0.3, deep = 9; kp.box(w, h - 0.12 + deep, d, 0, y - deep, 0, shade(c, 0.6));
    for (let r = 0; r < n; r++) for (const [L, D, ry] of [[w, d, 0], [w, d, Math.PI], [d, w, Math.PI / 2], [d, w, -Math.PI / 2]]) {
      const m = Math.max(2, Math.round(L / 4)), bw = L / m, deep = r === n - 1 ? 2.6 : 0.8, off = r % 2 ? 0.5 : 0;
      for (let i = -off; i < m; i++) {
        const a = Math.max(i, 0) * bw, b = Math.min(i + 1, m) * bw; if (b - a < 0.6) continue;
        kp.push().rot(0, ry, 0).box(b - a - 0.22, rh - 0.18, deep, (a + b) / 2 - L / 2, y + r * rh + 0.09, D / 2 + out - deep / 2, shade(c, kp.r(0.84, 1.12))).pop();
      }
    }
  }
  function rtsHouse(hv, hm, k) {
    const h = hv.h, d = hm.mdl.d, s = Math.min(h.w / d.size[0], h.d / d.size[1]) * 1.04;
    const sx = Math.min(h.w / d.size[0] * 1.04, s * 1.22), sz = Math.min(h.d / d.size[1] * 1.04, s * 1.22), sy = Math.max(s, Math.min(hm.tgt / d.top, s * 1.3)), sc = [sx, sy, sz];
    const W2 = d.size[0] * sx / 2, D2 = d.size[1] * sz / 2, kp = new Kit(h.id * 7 + 3);
    stonePlinth(kp, W2 * 1.8, hv.fd + 0.6, D2 * 1.8, -hv.fd, HOUSE[h.style] ? HOUSE[h.style].sill : '#9c927f');
    const G = hm.bio ? bioGeometry : bldGeometry, geo = G(hm.mdl, kp.geometry(), { part: 'b', scale: sc }), roof = k < 2 ? G(hm.mdl, null, { part: 'r', scale: sc }) : null, top = d.top * sy;
    return { geo, roof, top, rts: true, fire: [[0, top * 0.55, 0], [W2 * 0.5, top * 0.45, D2 * 0.3], [-W2 * 0.45, top * 0.5, -D2 * 0.25]] };
  }
  function housePool(hv, k, part) {
    const key = k + part;
    if (!hv.pools[key]) {
      const hm = k < 3 && houseModel(hv);
      if (hm) {
        if (!hv.models[k]) hv.models[k] = rtsHouse(hv, hm, k);
        const geo = part === 'r' ? hv.models[k].roof : hv.models[k].geo; if (!geo) return null;
        hv.pools[key] = new Pool(grp, geo, hm.bio ? bioMaterial(hm.mdl) : hv.snow ? snowMaterial(hm.mdl) : bldMaterial(hm.mdl), { cap: 1 }); // (snow on the roofs in the dwarves' highlands)
        return hv.pools[key];
      }
      if (!hv.models[k]) hv.models[k] = houseGeometry(hv.h, k, hv.fd, k === 3 && bioOf(hv.land, [BIO_HOUSE[hv.h.style] || 'house-cottage'], 0) ? hv.land : null);
      const geo = part === 'r' ? hv.models[k].roof : hv.models[k].geo; if (!geo) return null;
      hv.pools[key] = new Pool(grp, geo, still, { cap: 1 });
    }
    return hv.pools[key];
  }
  const stageOf = h => !h.alive ? 3 : h.hp > h.maxHp * 0.66 ? 0 : h.hp > h.maxHp * 0.33 ? 1 : 2;
  function drawHouses(s, o, dt) {
    const occ = new Set();
    if (s && houses.length) for (const u of s.units) if (u.alive && !u.fly && u.terr === TR.HOUSE && (!o || !o.seeable || o.seeable(u))) { const ow = W.map.owner[TR.cellOf(W.map, u.x, u.y)]; if (ow >= 0) occ.add(ow); }
    for (const hv of houses) {
      const h = hv.h, k = stageOf(h);
      if (k !== hv.stage) {
        if (hv.stage >= 0 && k > hv.stage) { if (k === 3) { hv.fall = { k: hv.stage, t: 0, tilt: rnd(-0.1, 0.1) }; wreck(h.x, h.y, Math.hypot(h.w, h.d) / 2 + 12, 280, !!h.burnt, seen(h.x, h.y)); } burst(hv, k === 3 ? 1.6 : 0.6); } // (its walls come down on what stands beside it)
        hv.stage = k;
      }
      for (const p of Object.values(hv.pools)) p.begin();
      const burnt = !!h.burnt || (!h.alive && hv.burnt), ch = burnt ? 0.82 : h.fire != null ? Math.min(0.6, (simT - h.fire) / HOUSE_BURN * 0.8) : 0;
      if (h.burnt) hv.burnt = true;
      if (k === 3 && dt) hv.y += (heapY(h) - hv.y) * Math.min(1, dt * 3); // the rubble settles into the craters round it
      const x = X(h.x), z = Z(h.y), yaw = -h.rot, rc = ROOF_RGB[h.roof % 3] || ROOF_RGB[1], bp = housePool(hv, k, 'b'), M0 = hv.models[k] || {};
      bp.put(x, hv.y, z, yaw, 1, 0, 0, hv.snow, rc[0], rc[1], rc[2], 0, 0, 0, M0.rts && k === 2 ? Math.max(ch, 0.35) : ch, M0.rts && k === 2 ? M0.top * 0.5 : 1e5);
      if (k === 0 || (k === 1 && M0.rts)) {
        const want = h.alive && occ.has(h.id) ? 1 : 0; hv.roofOff += (want - hv.roofOff) * Math.min(1, dt * 6);
        const rp = housePool(hv, k, 'r'); if (rp && hv.roofOff < 0.98) rp.put(x, hv.y + hv.roofOff * 26, z, yaw, 1, 0, 0, hv.snow, rc[0], rc[1], rc[2], 0, 0, 0, k === 1 ? Math.max(ch, 0.4) : ch, 1e5);
      }
      if (hv.fall) { // the old shell sinks into the rubble
        const f = hv.fall; f.t += dt; const u = Math.min(1, f.t / 0.95), M_ = hv.models[f.k] || {};
        housePool(hv, f.k, 'b').put(x, hv.y - u * u * 12, z, yaw, 1, 0, 0, hv.snow, rc[0], rc[1], rc[2], 0, 0, f.tilt * u, ch, (M_.top || 20) * (M_.rts && f.k === 2 ? 0.5 : 1) * (1 - u * u * 0.9));
        if (u >= 1) hv.fall = null;
      }
      for (const p of Object.values(hv.pools)) p.end();
      // fire and smoke
      if (ctx.fx && dt && seen(h.x, h.y)) {
        const M_ = hv.models[k] || { fire: [[0, 10, 0]] }, spot = () => { const p = M_.fire[(Math.random() * M_.fire.length) | 0], c = Math.cos(yaw), sn = Math.sin(yaw); return [x + p[0] * c + p[2] * sn, hv.y + p[1], z + p[2] * c - p[0] * sn]; };
        if (h.alive && h.fire != null) { const p = spot(); ctx.fx.fire(p[0], p[1], p[2], dt * 22, 1.8); if (Math.random() < dt * 5) ctx.fx.smoke(p[0], p[1] + 8, p[2], 2.6, 0.62); }
        else if (burnt && Math.random() < dt * 1.2) { const p = spot(); ctx.fx.smoke(p[0], p[1] + 2, p[2], 1.4, 0.35); }
        if (h.alive && h.hp < hv.hp - 20 && clock - hv.hitT > 0.12) { hv.hitT = clock; const p = spot(); ctx.fx.dust(p[0], p[1] - 4, p[2], 3, 0.5); if (Math.random() < 0.3) ctx.fx.chunks(p[0], p[1] - 4, p[2], 2, 5, [HOUSE[h.style].wall, P.stone]); }
      }
      hv.hp = h.hp;
    }
  }
  function burst(hv, k) {
    if (!ctx.fx) return;
    const h = hv.h, x = X(h.x), z = Z(h.y), sty = HOUSE[h.style] || HOUSE.cottage;
    for (let i = 0; i < 12 * k; i++) ctx.fx.dust(x + rnd(-h.w, h.w) * 0.5, hv.y + rnd(2, sty.h), z + rnd(-h.d, h.d) * 0.5, 6 + 6 * k, 0.6);
    ctx.fx.chunks(x, hv.y + sty.h * 0.6, z, Math.round(8 * k), 16, [sty.wall, P.stone, ROOFS[h.roof % 3][0], sty.beam]);
    if (k > 1) mark(h.x, h.y, Math.max(h.w, h.d) * 0.85, 'rubble');
  }

  // ---------------------------------------------------------------- clods: lumps of earth a blast throws round its crater (they stay)
  const CLOD_C = [col('#4a3a2a'), col('#5c4834'), col('#3d3226'), col('#6b5a44'), col('#7a746a')], CLOD_MAX = 1600;
  function addClods(x, y, r, k) {
    for (let i = 0, n = Math.round(2 + 6 * k); i < n; i++) {
      if (clods.length >= CLOD_MAX) clods.shift();
      const a = Math.random() * 6.283, d = r * (1.05 + Math.random() * 0.75);
      clods.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, s: (0.45 + Math.random() * 0.8) * (0.55 + 0.6 * k), rot: Math.random() * 6.283, c: CLOD_C[(Math.random() * CLOD_C.length) | 0] });
    }
    clodDirty = true;
  }
  function drawClods() {
    clodDirty = false;
    if (!clodPool) { const k = new Kit(23, { jit: 0.22 }); k.ball(1, 0, 0.2, 0, '#ffffff', 0, KF.TEAM, null, 0.55); clodPool = new Pool(grp, k.geometry(), still, { cap: 256, shadow: false }); }
    clodPool.begin();
    for (const c of clods) clodPool.put(X(c.x), hS(c.x, c.y) - 0.12 * c.s, Z(c.y), c.rot, c.s, 0, 0, 0, c.c[0] * 0.9, c.c[1] * 0.9, c.c[2] * 0.9, 0, 0, 0, 0, 1e5);
    clodPool.end();
  }

  // ---------------------------------------------------------------- crops (their own pools: a crater takes the plants in it, fire chars them)
  function drawCrops() {
    cropDirty = false;
    for (const p of Object.values(cropPools)) p.begin();
    for (const c of crops) {
      if (c.gone) continue;
      const p = cropPools[c.kind] || (cropPools[c.kind] = new Pool(grp, cropGeometry(c.kind), still, { cap: 256, shadow: c.kind !== 'wheat' }));
      p.put(X(c.x), hS(c.x, c.y), Z(c.y), c.rot, c.s, 0, 0, 0, 1, 1, 1, 0, 0, c.fall || 0, c.ch, 1e5);
    }
    for (const p of Object.values(cropPools)) p.end();
  }
  function hitCrops(e, r) {
    const R = r * (e.burn ? 2.3 : 1.7);
    for (const c of crops) {
      if (c.gone || Math.abs(c.x - e.x) > R || Math.abs(c.y - e.y) > R) continue;
      const d = Math.hypot(c.x - e.x, c.y - e.y); if (d > R) continue;
      if (d < r * 1.15) c.gone = true;
      else { c.ch = Math.max(c.ch, e.burn ? 0.85 : 0.35 * (1 - d / R) + 0.15); if (!e.burn && d < r * 1.5) c.fall = 0.55 + Math.random() * 0.4; } // blown flat at the edge
      cropDirty = true;
    }
  }

  // ---------------------------------------------------------------- boulders: whole, or cracked into a heap of rubble (terrain.js breakRock)
  function drawRocks(map) {
    if (!rockP) { rockP = []; for (let v = 0; v < 4; v++) { const m = natModel('rock' + v); rockP.push(m ? new Pool(grp, bldGeometry(m), natMaterial(m), { cap: 32 }) : new Pool(grp, rockGeometry(v), still, { cap: 32 })); } rockP.bio = {}; }
    for (const p of rockP) p.begin(); for (const p of Object.values(rockP.bio)) p.begin();
    map.rocks.forEach((r, i) => {
      const land = landOf(map, r.x, r.y), foot = (map.mtns || []).some(m => m.steep && TR.mtnQ(m, r.x, r.y) < 1.5), bk = bioOf(land, (foot ? BIO_FOOT : BIO_ROCK)[land], hash01(i * 31 + 7)); // (its land's own boulders: red and cracked, mossy, snowed on)
      if (bk && !rockP.bio[bk]) { const m = bioModel(bk); rockP.bio[bk] = new Pool(grp, bioGeometry(m), bioMaterial(m), { cap: 32 }); rockP.bio[bk].begin(); }
      const rl = bk ? AS_IS : ROCK_LOOK[land], tn = rl.tint, rp = (v) => bk ? rockP.bio[bk] : rockP[v % 4]; // (red in the badlands, snowed on in the highlands)
      if (!r.broken) { rp(r.kind | 0).put(X(r.x), hS(r.x, r.y) - r.r * 0.15, Z(r.y), r.rot % 6.283, r.r * 1.05, 0, rl.mode, rl.snow, tn[0], tn[1], tn[2], 0, 0, 0, 0, 1e5); return; }
      const RB = rng(i * 977 + 13);
      for (let j = 0; j < 5; j++) { // the pieces, slumped round where it stood
        const a = j / 5 * 6.283 + RB() * 0.9, d = j ? r.r * (0.35 + RB() * 0.45) : 0, px = r.x + Math.cos(a) * d, py = r.y + Math.sin(a) * d;
        rp((r.kind | 0) + j).put(X(px), hS(px, py) - r.r * 0.14, Z(py), RB() * 6.283, r.r * (j ? 0.3 + RB() * 0.16 : 0.48), 0, rl.mode, rl.snow * 0.5, tn[0], tn[1], tn[2], 0, 0, j ? (RB() - 0.5) * 0.4 : 0, 0.12, 1e5);
      }
    });
    for (const p of rockP) p.end(); for (const p of Object.values(rockP.bio)) p.end();
  }

  // ---------------------------------------------------------------- field walls (one mesh, rebuilt when a stretch is knocked down)
  function buildWalls(map) {
    const sig = map.walls.map(wl => wl.cells.map(c => map.type[c] === TR.WALL ? 1 : 0).join('')).join('|');
    if (sig === wallBroken && wallsMesh) return;
    wallBroken = sig;
    if (wallsMesh) wallsMesh.dispose(); wallsMesh = null;
    if (!map.walls.length) return;
    const k = new Kit(17, { jit: 0.06 });
    for (const wl of map.walls) {
      const L = Math.hypot(wl.x1 - wl.x0, wl.y1 - wl.y0), ux = (wl.x1 - wl.x0) / L, uy = (wl.y1 - wl.y0) / L, y0 = hS(wl.x0, wl.y0), R = rng(wl.id * 4241 + 3);
      const gy = t => hS(wl.x0 + ux * t, wl.y0 + uy * t) - y0;
      const broken = t => map.type[TR.cellOf(map, wl.x0 + ux * t, wl.y0 + uy * t)] !== TR.WALL;
      k.push().at(X(wl.x0), y0, Z(wl.y0)).rot(0, -Math.atan2(uy, ux), 0);
      wallPieces(k, wl, L, gy, broken, R);
      k.pop();
    }
    wallsMesh = new Pool(grp, k.geometry(), still, { cap: 1 });
    wallsMesh.begin(); wallsMesh.still(0, 0, 0, 0); wallsMesh.end();
  }

  // ---------------------------------------------------------------- the steep mountains (mountains.js) and what grows and lies on them
  const mountains = createMountains(grp, { noise, detail, X, Z });
  let farStacks = [];
  function buildMountains(map) {
    const list = []; farStacks = [];
    for (const m of map.mtns || []) if (m.steep) m.parts.forEach((p, i) => list.push({ p, H: stackH(m, p), hG, seed: (map.seed || 1) * 977 + m.id * 131 + i * 17 + 3, land: landOf(map, p.x, p.y), ds: 2.6 }));
    if (map.roll) { // more of them past the edge of the map (only to look at), lower the closer, so none stands in the camera's way
      const R = rng(map.seed * 401 + 9), fH = (x, y) => farH(map, x, y);
      for (let i = 0, n = 0; i < 260 && n < 30; i++) {
        const x = -900 + R() * (S.W + 1800), y = R() < 0.6 ? -MARGIN - 90 - R() * 900 : S.H + MARGIN + 90 + R() * 700, r = 26 + 62 * R() * R() + R() * 14;
        const d = Math.hypot(Math.max(0, -x, x - S.W), Math.max(0, -MARGIN - y, y - S.H - MARGIN)) - r; if (d < 70 || (map.sea && [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([a, b]) => farSea(map, x + a, y + b) > 0)) || farStacks.some(o => Math.hypot(o.x - x, o.y - y) < (o.rx + r) * 1.15 + 20)) continue;
        const H = Math.min(34 + r * 0.7, d * 0.42), land = map.lands ? landOf(map, clamp(x, 1, S.W - 1), clamp(y, 1, S.H - 1)) : 'human'; if (H < 24) continue;
        const main = { x, y, rx: r, ry: r * (0.7 + R() * 0.3), rot: R() * 3.14, n1: R() * 6.28, n2: R() * 6.28 }, parts = [[main, H]];
        for (let c = R() < 0.6 ? 1 + (R() * 2 | 0) : 0; c > 0; c--) { const a = R() * 6.28, q = r * (0.42 + R() * 0.3), e = r * 0.75 + q * 0.4; parts.push([{ x: x + Math.cos(a) * e, y: y + Math.sin(a) * e, rx: q, ry: q * (0.75 + R() * 0.25), rot: R() * 3.14, n1: R() * 6.28, n2: R() * 6.28 }, H * (0.45 + R() * 0.35)]); }
        farStacks.push(main); n++;
        for (const [p, h] of parts) list.push({ p, H: h, hG: fH, seed: (R() * 1e6) | 0, land, ds: 4.5, far: true });
      }
    }
    mountains.build(list, NZ ? (a, b) => NZ.mottle.GetNoise(a * 64, b * 64) : () => 0);
  }
  let dressPools = {};
  const TOPS = { human: [0.55, 'pine', 'leaf'], elf: [0.8, 'leaf', 'old'], dwarf: [0.4, 'pine', 'pine'], orc: [0.22, 'leaf', 'old'] }; // [how many, kinds]
  function dress(map, m) { // small trees on the flat tops, boulders broken off the cliffs at their feet
    const R = rng(m.id * 131 + 7), land = landOf(map, m.x, m.y), tops = TOPS[land], rl = ROCK_LOOK[land];
    let no = 0; // (each one's number on its mountain: wreckables.js knows it by that)
    const put = (key, make, a, wreck) => {
      const p = dressPools[key] || (dressPools[key] = make()); if (!p.n && !p.open) { p.begin(); p.open = true; } p.put(...a);
      const [x, y, s] = wreck, tree = key[0] === 't' || key.includes('tree'), r = tree ? 3 * s : 1.1 * s;
      wrecks.add('mtn' + m.id + ':' + no, tree ? KINDS.tree : KINDS.rock, p, p.n - 1, x, y, 0, r, r, p.top, { scale: s, hp: tree ? KINDS.tree.hp : clamp(70 * s * s, 90, 1200), tint: STONE_TINT[land] });
    };
    for (const p of m.parts) {
      const at = (q, a) => { const k = q * wobV(p, a), lx = Math.cos(a) * k * p.rx, ly = Math.sin(a) * k * p.ry, c = Math.cos(p.rot), s = Math.sin(p.rot); return [p.x + lx * c - ly * s, p.y + lx * s + ly * c]; };
      const top = hG(p.x, p.y) + stackH(m, p), area = p.rx * p.ry * 3.14, covered = (x, y) => m.parts.some(o => o !== p && o.k > p.k && TR.blobQ(o, x, y) < 0.95);
      for (let i = 0, n = Math.round(area / 330 * tops[0]); i < n; i++) {
        const [x, y] = at(Math.sqrt(R()) * 0.52, R() * 6.283), kind = tops[1 + (R() < 0.4 ? 1 : 0)], v = (R() * (kind === 'old' ? 2 : 3)) | 0, h = R(), s = 0.44 + R() * 0.32; if (covered(x, y)) continue;
        const bk = bioOf(land, BIO_TREE[land][kind], h); no++; // (its land's own trees)
        if (bk) { put('b:' + bk, () => new Pool(grp, bioGeometry(bioModel(bk)), bioMaterial(bioModel(bk)), { cap: 32 }), [X(x), top - 0.3, Z(y), R() * 6.283, s, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1e5], [x, y, s]); continue; }
        const nm = natModel(kind + v + 'f') || natModel(kind + v), tl = treeLook(land, h, i), tn = nm ? tl.tint : TINT1;
        put('t:' + kind + v, () => nm ? new Pool(grp, bldGeometry(nm), natMaterial(nm), { cap: 32 }) : new Pool(grp, treeGeometry(kind, v), still, { cap: 32 }), [X(x), top - 0.3, Z(y), R() * 6.283, s, 0, nm ? tl.mode : 0, nm ? tl.snow : 0, tn[0], tn[1], tn[2], 0, 0, 0, 0, 1e5], [x, y, s]);
      }
      for (let i = 0, n = Math.round((p.rx + p.ry) / 7); i < n; i++) {
        const [x, y] = at(0.9 + R() * 0.12, R() * 6.283), s = 1.2 + R() * R() * 3, v = i % 3, nm = natModel('rock' + v), bk = R() < 0.6 && bioOf(land, BIO_FOOT[land], R()); if (covered(x, y)) continue; no++;
        if (bk) put('b:' + bk, () => new Pool(grp, bioGeometry(bioModel(bk)), bioMaterial(bioModel(bk)), { cap: 32 }), [X(x), hG(x, y) - s * 0.25, Z(y), R() * 6.283, s, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1e5], [x, y, s]);
        else put('r:' + v, () => nm ? new Pool(grp, bldGeometry(nm), natMaterial(nm), { cap: 32 }) : new Pool(grp, rockGeometry(v + 4, { cluster: false, col: ['#7c776e', '#8d887d', '#6a665e'][v] }), still, { cap: 32 }), [X(x), hG(x, y) - s * 0.25, Z(y), R() * 6.283, s * 0.9, 0, rl.mode, rl.snow, rl.tint[0], rl.tint[1], rl.tint[2], 0, 0, 0, 0, 1e5], [x, y, s]);
        cragN++;
      }
    }
  }

  // ---------------------------------------------------------------- what stands still: boulders, crags, ruins, crops, props
  // what the explosions break that the sim does not know of (wreckables.js); stone debris in each land's own stone
  const wrecks = createWreckables({ grp, mat: still, X, Z, hS: (x, y) => hS(x, y), cell: TR.CELL, seen: (x, y) => seen(x, y), fx: () => ctx.fx });
  const wreckRuin = (i, r, p, land) => wrecks.add('ruin' + i, KINDS.ruin, p, p.n - 1, r.x, r.y, r.rot, r.w * 0.42, r.d * 0.42, p.top, { tint: STONE_TINT[land] });
  const wreckProp = (id, key, p, m, x, y, yaw, sc, land) => wrecks.add(id, kindOf(key), p, p.n - 1, x, y, -yaw, m ? m.d.size[0] * sc * 0.45 : 4.5, m ? m.d.size[1] * sc * 0.45 : 3.5, m ? m.d.top : p.top, { scale: sc, tint: STONE_TINT[land] });
  const STONE_TINT = { human: col('#a89e88'), elf: col('#b9b7a6'), dwarf: col('#8b9096'), orc: col('#8a5f45') };
  function buildStatic(map) {
    if (staticPool) { for (const p of staticPool) p.dispose(); }
    staticPool = []; wrecks.begin(map);
    const one = (geo, x = 0, y = 0, z = 0, yaw = 0) => { const p = new Pool(grp, geo, still, { cap: 1 }); p.begin(); p.still(x, y, z, yaw); p.end(); staticPool.push(p); return p; };
    // boulders (their own pools: drawRocks redraws them when one cracks)
    if (rockP) { for (const p of rockP) p.dispose(); for (const p of Object.values(rockP.bio || {})) p.dispose(); } rockP = null;
    drawRocks(map);
    // crags on the mountains' cliffs: big lumps of the same rock, so mountains read low-poly
    const crags = []; for (let v = 0; v < 3; v++) { const m = natModel('rock' + v); crags.push(m ? new Pool(grp, bldGeometry(m), natMaterial(m), { cap: 64 }) : new Pool(grp, rockGeometry(v + 4, { cluster: false, col: ['#7c776e', '#8d887d', '#6a665e'][v] }), still, { cap: 64 })); }
    const cragK = natModel('rock0') ? 0.95 : 1; // the kit's boulders are 2.4 across, the low-poly lumps about 2
    cragN = 0; const bioCrags = {}; dressPools = {};
    for (const m of map.mtns || []) {
      if (m.steep) { dress(map, m); continue; }
      const R = rng(m.id * 131 + 7), n = Math.round((m.bx1 - m.bx0) * (m.by1 - m.by0) / 900), mland = landOf(map, m.x, m.y), ml = ROCK_LOOK[mland], mt = ml.tint;
      for (let i = 0; i < n; i++) {
        const x = m.bx0 + R() * (m.bx1 - m.bx0), y = m.by0 + R() * (m.by1 - m.by0), q = TR.mtnQ(m, x, y); if (q > 1.05 || q < 0.15) continue;
        const s = (q > 0.8 ? 5 + R() * 6 : 8 + R() * 10) * (0.7 + 0.5 * (1 - q));
        const bk = bioOf(mland, BIO_CRAG[mland], hash01(m.id * 977 + i)); // (its land's own crags: red spires and fangs, snowed-in tors)
        if (bk) { const bp = bioCrags[bk] || (bioCrags[bk] = new Pool(grp, bioGeometry(bioModel(bk)), bioMaterial(bioModel(bk)), { cap: 64 })); if (!bp.n) bp.begin(); bp.put(X(x), hS(x, y) - s * 0.3, Z(y), R() * 6.283, s * 0.95, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1e5); cragN++; continue; }
        crags[i % 3].put(X(x), hS(x, y) - s * 0.35, Z(y), R() * 6.283, s * cragK, 0, ml.mode, ml.snow, mt[0], mt[1], mt[2], 0, 0, 0, 0, 1e5); cragN++;
      }
    }
    for (const p of crags) { p.end(); staticPool.push(p); }
    for (const p of Object.values(bioCrags)) { p.end(); staticPool.push(p); }
    for (const p of Object.values(dressPools)) { p.end(); staticPool.push(p); }
    // ruins: once the model pack is in, BitGem's painted arch, pillars and tomb (nat:ruin0 a chapel, nat:ruin1 a tower ring,
    // about 48 x 32, sized to the ruin); before, the low-poly walls
    const ruinM = [natModel('ruin0'), natModel('ruin1')];
    if (ruinM[0] && ruinM[1]) {
      const rp = ruinM.map(m => new Pool(grp, bldGeometry(m), bldMaterial(m), { cap: 16 }));
      for (const p of rp) p.begin();
      const bioR = {};
      for (const [i, r] of map.ruins.entries()) {
        const land = landOf(map, r.x, r.y), bk = land !== 'human' && bioOf(land, ['ruin'], 0); // (an orc, elf or dwarf ruin in its land)
        if (bk) { const m = bioModel(bk), bp = bioR[bk] || (bioR[bk] = new Pool(grp, bioGeometry(m), bioMaterial(m), { cap: 16 })); if (!bp.n) bp.begin(); bp.put(X(r.x), hS(r.x, r.y), Z(r.y), -r.rot, Math.min(r.w / m.d.size[0], r.d / m.d.size[1]) * 1.1, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1e5); wreckRuin(i, r, bp, land); continue; }
        const p = rp[r.style === 'tower' ? 1 : 0]; p.put(X(r.x), hS(r.x, r.y), Z(r.y), -r.rot, Math.min(r.w / 48, r.d / 32), 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1e5); wreckRuin(i, r, p, land);
      }
      for (const p of rp) { p.end(); staticPool.push(p); }
      for (const p of Object.values(bioR)) { p.end(); staticPool.push(p); }
    } else for (const [i, r] of map.ruins.entries()) wreckRuin(i, r, one(ruinGeometry(r), X(r.x), hS(r.x, r.y), Z(r.y), -r.rot), landOf(map, r.x, r.y));
    // crops in rows across each field
    if (cropsOf !== map) { cropsOf = map; crops = []; for (const f of map.farms) {
      const c = Math.cos(f.rot), s = Math.sin(f.rot), R = rng((f.x * 7 + f.y) | 0);
      for (let ly = -f.d / 2 + 4.5; ly < f.d / 2 - 2; ly += 5) for (let lx = -f.w / 2 + 3; lx < f.w / 2 - 2; lx += f.crop === 'wheat' ? 3.2 : 4.6) {
        const x = f.x + lx * c - ly * s + (R() - 0.5), y = f.y + lx * s + ly * c + (R() - 0.5);
        crops.push({ x, y, kind: f.crop, rot: R() * 6.283, s: 0.8 + R() * 0.4, ch: 0 });
      }
    } }
    drawCrops();
    // each land's own yard props beside its houses (a totem, a sledge and a brazier, a flowering bush, a hay cart): view only
    if (BIO.ready && map.lands) {
      const yp = {}, inFarm = (x, y) => map.farms.some(f => { const c = Math.cos(f.rot), s = Math.sin(f.rot), dx = x - f.x, dy = y - f.y; return Math.abs(dx * c + dy * s) < f.w / 2 + 3 && Math.abs(-dx * s + dy * c) < f.d / 2 + 3; });
      for (const hh of map.houses) {
        const land = landOf(map, hh.x, hh.y), R = rng(hh.id * 7919 + 3), n = 1 + (R() < 0.5 ? 1 : 0);
        for (let j = 0; j < n; j++) {
          const bk = bioOf(land, BIO_YARD[land], R()); if (!bk) continue;
          const bm = bioModel(bk), sc = 0.9 + R() * 0.25, r = Math.hypot(bm.d.size[0], bm.d.size[1]) / 2 * sc; // (props are at human scale: a hay cart is 20 long)
          const a = R() * 6.283, d = Math.max(hh.w, hh.d) / 2 + r + 2 + R() * 5, x = hh.x + Math.cos(a) * d, y = hh.y + Math.sin(a) * d, rot = R() * 6.283;
          let clear = TR.typeAt(map, x, y) === TR.OPEN; // (its whole footprint on open ground, not across a pond's edge, a field or the next house)
          for (let q = 0; q < 4 && clear; q++) clear = TR.typeAt(map, x + Math.cos(a + q * 1.571) * r * 0.85, y + Math.sin(a + q * 1.571) * r * 0.85) === TR.OPEN && !inFarm(x + Math.cos(a + q * 1.571) * r * 0.85, y + Math.sin(a + q * 1.571) * r * 0.85);
          if (!clear) continue;
          const p = yp[bk] || (yp[bk] = new Pool(grp, bioGeometry(bm), bioMaterial(bm), { cap: 32 })); if (!p.n) p.begin();
          p.put(X(x), hS(x, y) - 0.1, Z(y), rot, sc, 0, 0, land === 'dwarf' && bk.startsWith('all:') ? 0.8 : 0, 1, 1, 1, 0, 0, 0, 0, 1e5); // (snowed on in the highlands)
          wreckProp('yard' + hh.id + ':' + j, bk, p, bm, x, y, rot, sc, land);
        }
      }
      // hedgerows along one or both long sides of the crop fields in Humanity's farmland
      const hm = bioModel('hum:hedge');
      if (hm) for (const [i, f] of map.farms.entries()) {
        if (landOf(map, f.x, f.y) !== 'human') continue;
        // segments 0.85-1.1 of the model's length (at human scale a segment is ~43 long, as long as a small field), overlapping
        // where the field is not a whole number of them, the row exactly as long as the field; a field shorter than a segment gets one smaller one
        const R = rng(((f.x * 13 + f.y * 7) | 0) + 11), c = Math.cos(f.rot), sn = Math.sin(f.rot), L = hm.d.size[0];
        const n = Math.max(1, Math.ceil(f.w / (1.1 * L))), sc = f.w / n / L < 0.85 ? Math.min(0.85, f.w / L) : f.w / n / L, seg = L * sc;
        for (const side of [-1, 1]) {
          if (R() < 0.45) continue;
          const ly = side * (f.d / 2 + 1.5 + hm.d.size[1] * sc / 2); // (clear of the field's own fence or wall)
          for (let j = 0; j < n; j++) {
            const lx = n === 1 ? 0 : -f.w / 2 + seg / 2 + j * (f.w - seg) / (n - 1), x = f.x + lx * c - ly * sn, y = f.y + lx * sn + ly * c;
            if (TR.typeAt(map, x, y) !== TR.OPEN) continue;
            const p = yp['hum:hedge'] || (yp['hum:hedge'] = new Pool(grp, bioGeometry(hm), bioMaterial(hm), { cap: 64 })); if (!p.n) p.begin();
            p.put(X(x), hS(x, y) - 0.2, Z(y), -f.rot, sc, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1e5); wreckProp('hedge' + i + ':' + side + ':' + j, 'hum:hedge', p, hm, x, y, -f.rot, sc, 'human');
          }
        }
      }
      for (const p of Object.values(yp)) { p.end(); staticPool.push(p); }
    }
    // yard props
    const propP = {};
    for (const [i, pr] of map.props.entries()) {
      const land = map.lands ? landOf(map, pr.x, pr.y) : 'human', bk = map.lands && bioOf(land, (YARD_LAND[land] || {})[pr.kind] || YARD_AS[pr.kind], hash01(i * 53 + map.seed));
      if (bk) { const bm = bioModel(bk), p = propP[bk] || (propP[bk] = new Pool(grp, bioGeometry(bm), bioMaterial(bm), { cap: 32 })); p.put(X(pr.x), hS(pr.x, pr.y) - 0.1, Z(pr.y), -pr.rot, 1, 0, 0, land === 'dwarf' && bk.startsWith('all:') ? 0.8 : 0, 1, 1, 1, 0, 0, 0, 0, 1e5); wreckProp('prop' + i, bk, p, bm, pr.x, pr.y, -pr.rot, 1, land); continue; }
      const p = propP[pr.kind] || (propP[pr.kind] = new Pool(grp, propGeometry(pr.kind), still, { cap: 16 })); p.put(X(pr.x), hS(pr.x, pr.y), Z(pr.y), -pr.rot, 1, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1e5); wreckProp('prop' + i, pr.kind, p, null, pr.x, pr.y, -pr.rot, 1, land);
    }
    for (const p of Object.values(propP)) { p.end(); staticPool.push(p); }
  }

  // ---------------------------------------------------------------- ground cover: grass tufts, flowers and clover in the open, ferns
  // and bushes on the forest floor, in small patches between the bases (off the fields; thinned by the graphics level).
  // A crater takes the tufts in it; fire chars them. Nature kit models (blds.js), so only once the pack is in.
  const COVER = { open: [['grass0', 5], ['grass1', 4], ['grass2', 2], ['flower0', 1.1], ['flower1', 0.9], ['clover0', 2]], woods: [['fern0', 4], ['grass2', 2], ['bush0', 1.4], ['grass1', 2]],
    bloom: [['flower0', 4], ['flower1', 3.5], ['grass0', 2], ['clover0', 1]], clover: [['clover0', 5], ['grass0', 2], ['flower1', 0.6]], dry: [['grass2', 4], ['grass1', 3], ['grass0', 1]],
    bare: [['grass2', 3], ['bush0', 1.2], ['fern0', 0.8]] };
  // a tuft's colour: its turf's, a shade lusher or drier; straw in the badlands, green where it stands out of the snow
  function tuftTint(map, x, y, land) {
    const v = Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1, g = land === 'dwarf' ? landMix(map, x, y, 'lush') : groundColor(map, x, y, hG(x, y), false), c = land === 'orc' ? mixA(g, landMix(map, x, y, 'straw'), 0.6) : mixA(g, landMix(map, x, y, v < 0.5 ? 'lush' : 'straw'), Math.abs(v - 0.5) * 0.5), k = 0.95 + 0.25 * v;
    return [c[0] * k, c[1] * k, c[2] * k];
  }
  function buildCover(map, k) {
    for (const p of Object.values(coverPools)) p.dispose();
    coverPools = {}; cover = [];
    if (!natModel('grass0') || map.empty || !(k > 0)) return;
    const R = rng(map.seed * 53 + 11), N = Math.round((NZ ? 2600 : 1500) * clamp((k - 0.35) / 0.65, 0, 1)); // none on the lowest graphics level
    const pick = (list) => { let t = 0; for (const e of list) t += e[1]; let r = R() * t; for (const e of list) if ((r -= e[1]) <= 0) return e[0]; return list[0][0]; };
    const inField = (x, y) => { for (const f of map.farms) { const c = Math.cos(f.rot), s = Math.sin(f.rot), dx = x - f.x, dy = y - f.y; if (Math.abs(dx * c + dy * s) < f.w / 2 + 3 && Math.abs(-dx * s + dy * c) < f.d / 2 + 3) return true; } return false; };
    const kindAt = (x, y) => { if (y < 0 || y > S.H) return decorForest(x, y) > 0.3 ? TR.WOODS : TR.OPEN; return TR.typeAt(map, x, y); };
    const x0 = frontX() + 10, x1 = S.W - frontX() - 10, y0 = -MARGIN + 16, y1 = S.H + MARGIN - 16;
    // (with the noise: thick in the lush swathes, sparse on the dry ones, flowers in the flower patches, clover in the clover,
    // thinning out over the lane's edge towards the bare far ground)
    const patchAt = (x, y) => { const [wx, wy] = NZ.warp(x, y), cv = NZ.cell.GetNoise(wx, wy), rim = sstep((NZ.edge.GetNoise(wx, wy) + 1) * 4); return { L: NZ.lush.GetNoise(wx, wy), M: NZ.mottle.GetNoise(x, y), cv: rim > 0.4 ? cv : 0 }; };
    for (let i = 0; i < N; i++) {
      const cx = x0 + R() * (x1 - x0), cy = y0 + R() * (y1 - y0), t0 = kindAt(cx, cy), a = R();
      if (t0 !== TR.OPEN && t0 !== TR.WOODS) continue;
      // in a race's land: thin under the snow and in the badlands (dry tufts there), thick and flowery in an elven forest
      const lr = map.lands ? landPick(map, cx, cy, R()) : 'human', lk = LOOK[lr];
      if (lk.cover < 1 && R() > lk.cover) continue;
      let list = t0 === TR.WOODS ? COVER.woods : COVER.open;
      if (NZ) {
        const P = patchAt(cx, cy), edge = sstep(Math.min(cy + MARGIN, S.H + MARGIN - cy) / 70);
        if (a > edge * clamp(0.5 - 0.4 * P.L + 0.3 * P.M, 0.1, 1)) continue;
        if (t0 === TR.OPEN) list = P.cv > 0.22 && P.cv < 0.4 ? COVER.bloom : P.cv > 0.66 ? COVER.clover : P.L > 0.28 ? COVER.dry : list;
      }
      if (lr === 'orc' || lr === 'dwarf') list = t0 === TR.WOODS ? COVER.bare : COVER.dry; else if (lr === 'elf' && t0 === TR.OPEN && R() < 0.3) list = COVER.bloom;
      const cl = COVER_LOOK[lr];
      const bk = BIO_COVER[lr] && R() < BIO_COVER[lr][0] ? bioOf(lr, BIO_COVER[lr][1], R()) : null; // (a patch of its land's own plants)
      const kind = bk ? 'bio:' + bk : pick(list), n = 2 + ((R() * 5) | 0), ck = bk ? AS_IS : cl;
      for (let j = 0; j < n; j++) {
        const x = cx + (R() - 0.5) * 20, y = cy + (R() - 0.5) * 16;
        if (x < x0 || x > x1 || kindAt(x, y) !== t0 || inField(x, y)) continue;
        const kd = !bk && j && R() < 0.3 ? pick(list) : kind, tf = kd.startsWith('grass') ? tuftTint(map, x, y, lr) : null; // (a tuft of grass belongs to its turf)
        cover.push({ x, y, kind: kd, rot: R() * 6.283, s: 0.75 + R() * 0.5, ch: 0, tint: tf || ck.tint, mode: tf ? 3 : ck.mode, snow: ck.snow });
      }
    }
    drawCover();
  }
  function drawCover() {
    coverDirty = false;
    for (const p of Object.values(coverPools)) p.begin();
    for (const c of cover) {
      if (c.gone) continue;
      let p = coverPools[c.kind];
      if (!p) { const bio = c.kind.startsWith('bio:'), m = bio ? bioModel(c.kind.slice(4)) : natModel(c.kind); if (!m) continue; p = coverPools[c.kind] = new Pool(grp, bio ? bioGeometry(m) : bldGeometry(m), bio ? bioMaterial(m) : natMaterial(m), { cap: 256, shadow: false }); p.begin(); }
      const tn = c.tint || TINT1; p.put(X(c.x), hS(c.x, c.y) - 0.15, Z(c.y), c.rot, c.s, 0, c.mode || 0, c.snow || 0, tn[0], tn[1], tn[2], 0, 0, 0, c.ch, 1e5);
    }
    for (const p of Object.values(coverPools)) p.end();
  }

  // ---------------------------------------------------------------- the far hills: woods, farmsteads, rocks (thinned by the graphics level)
  function buildDecor(map, k) {
    // the woods are the nature kit's far trees (about 240 triangles each) once the model pack is in, low-poly ones until then
    const nat = !!natModel('pine0f') && k >= 0.5; // (the lowest graphics level keeps the lighter low-poly woods)
    if (decorPools && decorPools.nat !== nat) { for (const p of decorPools) p.dispose(); decorPools = null; }
    if (!decorPools) { decorPools = []; decorPools.nat = nat; for (const [kind, n] of [['pine', 3], ['leaf', 3], ['old', 2]]) for (let v = 0; v < n; v++) { const m = nat && natModel(kind + v + 'f'); decorPools.push(m ? new Pool(grp, bldGeometry(m), natMaterial(m), { cap: 512 }) : new Pool(grp, treeGeometry(kind, v), still, { cap: 512 })); } for (let v = 0; v < 3; v++) decorPools.push(new Pool(grp, farmsteadGeometry(v), still, { cap: 16 })); decorPools.push(new Pool(grp, rockGeometry(1), still, { cap: 64 })); }
    if (nat && decorPools.length === 12) for (let v = 0; v < 2; v++) { const m = natModel('dead' + v); decorPools.push(m ? new Pool(grp, bldGeometry(m), natMaterial(m), { cap: 256 }) : new Pool(grp, treeGeometry('old', v), still, { cap: 256 })); } // (the badlands' dead trees)
    for (const p of decorPools) p.begin();
    for (const p of Object.values(farBio)) p.begin();
    const R = rng(map.seed * 71 + 5), N = Math.round(5200 * k), pine0 = map.theme === 'Highlands' ? 0.7 : 0.4;
    // in a race's land, its own woods: firs under snow in the highlands, withered and dead trees (thinner) in the badlands, more
    // broadleaf and golden or silver crowns in an elven forest; no farmsteads in the snow or the badlands
    const PINE = { human: pine0, elf: 0.25, dwarf: 0.9, orc: 0.32 };
    const x0 = -1300, x1 = S.W + 1300, y0 = -MARGIN - 900, y1 = S.H + MARGIN + 900;
    for (let i = 0; i < N * 3 && i < 40000; i++) {
      const x = x0 + R() * (x1 - x0), y = y0 + R() * (y1 - y0), f = decorForest(x, y);
      if (f <= 0 || R() > f) continue;
      if (map.sea && farSea(map, x, y) > 0.2) continue;
      const lr = map.lands ? landPick(map, x, y, R()) : 'human'; if (lr === 'orc' && R() < 0.4) continue;
      const kind = R() < PINE[lr] ? 0 : R() < 0.85 ? 1 : 2; let v = kind === 0 ? (R() * 3) | 0 : kind === 1 ? 3 + ((R() * 3) | 0) : 6 + ((R() * 2) | 0);
      if (farStacks.some(o => Math.hypot(o.x - x, o.y - y) < o.rx * 1.25)) continue; // (no trees sticking out of the far mountains)
      const h = x >= 0 && x <= S.W && y >= -MARGIN && y <= S.H + MARGIN ? hS(x, y) : farH(map, x, y);
      if (map.sea && h < WATER + 1.5) continue; // no trees in the sea or on its beach
      const tl = treeLook(lr, R(), i), tn = nat ? tl.tint : TINT1; if (tl.m && decorPools.length > 12) v = 12 + (i % 2);
      decorPools[v].put(X(x), h - 0.5, Z(y), R() * 6.283, 0.9 + R() * 0.5, 0, nat ? tl.mode : 0, nat ? tl.snow : 0, tn[0], tn[1], tn[2], 0, 0, 0, 0, 1e5);
      if (decorPools[v].n > 512 * 3) break;
    }
    // farmsteads and boulders in the open fields
    for (let i = 0; i < 120 * k; i++) {
      const x = x0 + R() * (x1 - x0), y = y0 + R() * (y1 - y0); if (decorForest(x, y) > 0.05 || (map.sea && farSea(map, x, y) > 0.05) || (x > -80 && x < S.W + 80 && y > -MARGIN - 60 && y < S.H + MARGIN + 60)) continue;
      const h = farH(map, x, y), lr = map.lands ? landOf(map, x, y) : 'human';
      const fk = BIO.ready && map.lands && R() < (lr === 'human' ? 0.12 : lr === 'elf' ? 0.12 : 0.1) ? bioOf(lr, FAR_FARM[lr], R()) : null; // (its land's own: a windmill or granary, an orc hut, a dwarf hall)
      if (fk) { const m = bioModel(fk), p = farBio[fk] || (farBio[fk] = new Pool(grp, bioGeometry(m), bioMaterial(m), { cap: 96 })); if (!p.n) p.begin(); p.put(X(x), h - 1, Z(y), R() * 6.283, 1, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1e5); }
      else if (R() < 0.35 && (lr === 'human' || lr === 'elf')) decorPools[8 + ((R() * 3) | 0)].put(X(x), h - 1, Z(y), R() * 6.283, 1, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1e5);
      else decorPools[11].put(X(x), h - 2, Z(y), R() * 6.283, 6 + R() * 10, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1e5);
    }
    for (const p of decorPools) p.end();
    for (const p of Object.values(farBio)) p.end();
  }

  // ---------------------------------------------------------------- fog of war helper (fx only show in what this side sees)
  let seenFn = null;
  const seen = (x, y) => !seenFn || seenFn({ x, y });

  // an explosion at (x, y), r wide: what it does to the things only the view knows. Also for those the sim has no blast for: an
  // aircraft crashing, a tank or a building going up (view.js)
  function wreck(x, y, r, dmg, fire = false, vis = true) { wrecks.blast(x, y, r, dmg, fire, vis); hitPondDeco(x, y, r, dmg); }

  // ---------------------------------------------------------------- api
  return {
    wreck, wrecks, hS, hG, hU, ceil, grad, mark, ground: (x, y) => W.map && (x < 0 || x > S.W || y < -MARGIN || y > S.H + MARGIN) ? farH(W.map, x, y) : hS(x, y), // (ground: past the map's edge too)
    dent, X, Z, water: WATER, woodsAt: decorForest, // (woodsAt: how wooded the far land is at (x, y), 0 .. 1)
    waterIn: f => water.some(m => f.intersectsObject(m)), // is any water in the picture (f: its frustum)? Only then its mirror picture is made (finish.js)
    // the water's surface over a spot of the lane, or null where it is dry
    surface(x, y) { if (!W.WL || !(x >= 0 && x <= S.W && y >= -MARGIN && y <= S.H + MARGIN)) return null; const k = Math.round((y + MARGIN) / GD) * (W.gnx + 1) + Math.round(x / GD), v = W.WL[k]; return v === v ? v : null; },
    // all of it as one grid, for the waves (ripples.js), and whose water a spot is: 'sea' or the land of the race there
    waterMap: () => ({ x: X(0), z: Z(-MARGIN), w: S.W, h: GHt, nx: W.gnx + 1, ny: W.gny + 1, cell: GD, ground: W.HG, level: W.WL }),
    waterOf(x, y) { const sea = W.map && W.map.sea; return sea && bySea(sea, x, y) && TR.seaDepth(sea, x, y) > 0 ? 'sea' : landOf(W.map, x, y); },
    get map() { return W.real || null; },
    setSeen(f) { seenFn = f; }, climb(f) { over = f; }, floor: (x, y) => sampleG(W.UG, x, y),
    build(s) {
      const map = s.map || emptyMap(); W.map = map; W.real = s.map; W.game = s; W.marks = []; craters = 0; clods = []; clodDirty = true;
      if (map.lands) loadBio(new URL('../assets/next/', import.meta.url).href, map.lands.map(l => R3[l]).filter(Boolean)); // (the race lands' props)
      for (const p of map.ponds) delete p._lvl;
      W.ages = [1, 1];
      buildHeights(map);
      paint(map); turf.build(s, s.map ? map : null);
      if (!groundMat) groundMat = groundMaterial();
      buildGround(map); buildMountains(map); buildWater(map); buildTrees(map); buildHouses(map); wallBroken = null; buildWalls(map); buildStatic(map); // (wallBroken null: a map without field walls still clears the last map's)
      W.decorK = -1; W.ver = map.ver;
      pondDecoSig = ''; for (const p of Object.values(pondDeco)) { p.begin(); p.end(); } drawPondDeco();
      drawTrees(s);
    },
    decor(k) { if (W.map && Math.abs(k - W.decorK) > 0.01) { W.decorK = k; buildDecor(W.map, k); buildCover(W.map, k); } },
    update(s, o, dt) {
      if (!W.map || (s.map || null) !== (W.real || null)) return;
      clock += dt; simT = s.t;
      // each side's plaza follows its Age
      const ages = [0, 0]; for (const p of s.players) if (p && p.side != null) ages[p.side] = Math.max(ages[p.side], p.age || 1);
      if (ages[0] !== W.ages[0] || ages[1] !== W.ages[1]) { const was = W.ages; W.ages = ages; for (const side of [0, 1]) if (ages[side] !== was[side]) newPlaza(side); }
      if (W.paintDirty && clock - W.paintAt > 0.4) { W.paintDirty = false; W.paintAt = clock; sendPaint(); }
      if (s.map && s.map.ver !== W.ver) { W.ver = s.map.ver; buildWalls(s.map); treeActive = true; }
      snagHits(s); turf.walk(s, dt, seen);
      if (treeActive) drawTrees(s);
      treeFire(s, o.fxDt || 0);
      drawHouses(s, o, dt);
      drainPonds(dt); pondSteam(o.fxDt || 0); drawPondDeco();
      const dug = flushDents();
      wrecks.update(dt, o.fxDt || 0, dug, !dentBox);
      if (clodDirty && !dentBox) drawClods();
      if (cropDirty) drawCrops();
    },
    onEvent(e, vis) {
      if (!W.map) return;
      if (e.k === 'boom' && e.x != null) { const k = blastK(e); if (k) wreck(e.x, e.y, e.r || 14, e.dmg * k, e.burn, vis); }
      if (e.k === 'boom' && e.dmg >= 120 && e.type !== 'pierce' && e.type !== 'aa' && e.x != null) {
        const big = e.dmg >= 3000, sp = e.r || 20, r = big ? sp * 0.5 : clamp(sp * 0.5, 5, 26), k = big ? 1 : clamp(e.dmg / 600, 0.35, 1);
        const tw = W.real ? TR.typeAt(W.map, e.x, e.y) : TR.OPEN; if (tw === TR.WATER || tw === TR.DEEP || tw === TR.SEA || tw === TR.FORD) return;
        const sg = soggy(e.x, e.y); // (the soft mud round a pond that still holds water slumps back: no dent, a wet splash)
        if (!sg) dent(e.x, e.y, r * 1.05, r * 0.22 * k);
        if (sg) mark(e.x, e.y, r * 1.3, 'mud'); else mark(e.x, e.y, r * 1.6, 'crater', k);
        if (e.dmg >= 300) addClods(e.x, e.y, r, k);
        scorchTrees(e, r, k);
        if (crops.length) hitCrops(e, r);
        if (e.burn) { mark(e.x, e.y, r * 2.4, 'scorch'); for (const c of cover) if (!c.gone && Math.hypot(c.x - e.x, c.y - e.y) < r * 2.2) { c.ch = 0.75; coverDirty = true; } }
        else if (k > 0.6) for (const c of cover) if (!c.gone && c.ch < 0.4 && Math.hypot(c.x - e.x, c.y - e.y) < r * 1.7) { c.ch = 0.4; coverDirty = true; } // singed round the crater
      } else if (e.k === 'boil') { // a blast in a pond: a burst of steam where it hit; the pond keeps steaming for a while
        const pv = ponds[e.pond]; if (!pv) return;
        pv.hot = Math.min(1, pv.hot + (e.flash ? 1 : 0.1 + 0.25 * (1 - e.L)));
        if (vis && ctx.fx && !e.flash) { const y = (pv.mesh ? pv.mesh.position.y : hS(e.x, e.y)) + 0.6; for (let i = 0; i < 7; i++) ctx.fx.steam(X(e.x) + rnd(-5, 5), y + rnd(0, 4), Z(e.y) + rnd(-5, 5), 1.5, 0.26, 1.5); }
      } else if (e.k === 'pond' || e.k === 'dry') { // a step down: the water sinks to its new edge; gone: a cloud of steam over the bed
        const pv = ponds[e.pond]; if (!pv) return;
        pv.from = pv.q; pv.to = waterQ(pv.p); pv.t = 0; pv.fast = !!e.flash;
        if (paintCv && W.F) { paintBed(paintCv.getContext('2d'), W.F, pv.p, pv.to, true); touchedPond(pv.p); }
        pv.dryPaint = clock + (e.flash ? 2.5 : 9); // the bared mud bakes and cracks
        if (e.k === 'dry' && vis && ctx.fx) {
          const p = pv.p, n = e.flash ? 90 : 40;
          for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * 0.9, c = Math.cos(p.rot), sn = Math.sin(p.rot), lx = Math.cos(a) * r * p.rx, ly = Math.sin(a) * r * p.ry, x = p.x + lx * c - ly * sn, y = p.y + lx * sn + ly * c; ctx.fx.steam(X(x), hS(x, y) + rnd(0, 6), Z(y), rnd(2.2, 3.6), 0.26, e.flash ? 2 : 1.2); }
        }
      } else if (e.k === 'treefall') {
        treeActive = true;
        if (e.how === 'burn') { const t = W.map.trees[e.id]; mark(e.x, e.y, 7 + 5 * (t ? t.s : 1), 'ash'); if (vis && ctx.fx) { ctx.fx.smoke(X(e.x), hS(e.x, e.y) + 10, Z(e.y), 1.4, 0.5, 1); ctx.fx.spark(X(e.x), hS(e.x, e.y) + 8, Z(e.y), 4, 18, '#ffb060'); } }
      } else if (e.k === 'ignite') treeActive = true;
      else if (e.k === 'rockbreak') { // a boulder cracked into rubble
        drawRocks(W.map); mark(e.x, e.y, e.r * 1.7, 'rubble');
        if (vis && ctx.fx) { const y = hS(e.x, e.y); for (let i = 0; i < 10; i++) ctx.fx.dust(X(e.x) + rnd(-e.r, e.r), y + rnd(1, e.r), Z(e.y) + rnd(-e.r, e.r), 5 + e.r * 0.4, 0.55); ctx.fx.chunks(X(e.x), y + e.r * 0.6, Z(e.y), Math.round(6 + e.r * 0.5), 14, ['#8d887d', '#7c776e', '#6a665e', '#9d988c']); }
      }
      else if (e.k === 'collapse') { const h = W.map.houses[e.id]; if (h && e.how === 'burn') mark(h.x, h.y, Math.max(h.w, h.d), 'ash'); }
    },
    stats() { return { trees: trees.length, houses: houses.length, crags: cragN, marks: W.marks.length, rock: mountains.tris() }; },
    group: grp
  };
}
