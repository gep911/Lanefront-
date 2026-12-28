// Lanefront "next" renderer: the battlefield's ground and everything neutral on it.
// Reads the sim's map (s.map, made by terrain.js) and never changes it. Draws:
//   - the ground: a heightfield over the lane (swells, hills, pond basins, the rock mountains' stony feet: mountains.js draws them, the island map's sea) painted with meadow,
//     crop fields, village yards, forest floor (the players' bases have grounds of their own: yard.js); past the lane, rolling
//     wooded hills to the horizon,
//   - water, trees, houses, boulders, crags and yard props, all instanced; farmland.js the fields, walls, villages and ruins,
//   - what the battle does to them: craters dented into the ground and scorched, trees blown down, crushed or burnt, houses
//     shot to pieces in stages and collapsing into rubble, burning, walls knocked down; ponds that boil away under the shelling
//     (the water sinks and shrinks, steam rises, the bed it leaves dries to cracked mud), boulders cracked into rubble; yard props,
//     hedgerows, ruins and what grows on the mountains smashed (wreckables.js).
// The sim's world x/y maps to three.js x/z (x - W/2, y - MID), 1 sim pixel = 1 unit, heights x VH.
import * as THREE from 'three/webgpu';
import { texture, attribute, vec2, vec3, vec4, max, min, mix, positionWorld, uv, step, smoothstep, uniform } from 'three/tsl';
import { Pool, Pools, rigMaterial, seenAt, fogged } from './rig.js';
import { AIR, gustAt } from './air.js';
import { LitMaterial } from './light.js';
import { SUN } from './sky.js';
import { waterMaterial, sheetGeometry, shoreIndex } from './water.js';
import { shoreWet } from './ripples.js';
import { FLOES, floeGeometry, houseGeometry, rockGeometry, pondPlantGeometry, propGeometry, farmsteadGeometry, HOUSE, ROOFS } from './scenery.js';
import { Kit, P, col, rng, shade } from './kit.js';
import { BLD, natModel, decode, bldGeometry, bldMaterial, natMaterial, snowMaterial } from './blds.js';
import { BIO, loadBio, bioModel, bioGeometry, bioMaterial } from './biomes.js';
import { plantModel, plantGeometry, leafMaterial, floorMaterial, tuftGeometry, padGeometry, FIRE_T } from './foliage.js';
import { plantTrees, undergrowth, woodFloor, farTree, farScrub, TREES_OF as BIO_TREE } from './woods.js';
import { createMountains, partShape, shapeOf, seat, atStep, rockTop } from './mountains.js';
import { STONE, stoneScans, whenScanned } from './stone.js';
import { boulderGeometry, poolStone } from './boulders.js';
import { createWreckables, KINDS, kindOf, blastK } from './wreckables.js';
import { createTurf, scans } from './turf.js'; import { leafScans } from './leafpaint.js';
import { createFields } from './fields.js'; // the plan of the country: parcels, hedges, walls, tracks, a brook
import { createRidges } from './ridges.js'; // the lie of the land past the lane: crests, hollows, what stands there
import { createSward } from './sward.js'; // what stands on the ground close to the camera: blades, flowers, clods
import { createCraters, PIT_EARTH } from './craters.js';
import { createSoil } from './soil.js'; // what a shell throws out: clods, stones, sods
import { createRelics, wornMaterial } from './relics.js'; // what earlier fights left lying about, and the weathered stuff that and all rubble is made of
import { createFarmland } from './farmland.js';
import { Build } from './farmkit.js';
import { footOf, shellOf } from './shells.js';
import { houseMaterial } from './walls.js';
import { createYards } from './yard.js'; // the players' bases: their grounds, ways, plots, edges and what stands between the buildings
import FNL from '../vendor/FastNoiseLite.js'; // FastNoise Lite (MIT, Jordan Peck): the ground's patches, relief, crags and far hills

// HV: the rolling maps' land (terrain.js map.roll) is drawn a little taller, so its swells and hills read from high above
const VH = 1.3, HV = 2.3, WATER = -1.2, POND = -2.4, WADE = 3.4, MARGIN = 130, GD = 6, PX = 1;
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

// a battle with no terrain (the counter sandbox): open meadow
function emptyMap() { return { hills: [], mtns: [], ponds: [], trees: [], houses: [], rocks: [], walls: [], ruins: [], farms: [], props: [], woods: [], x0: 540, x1: 1860, seed: 1, ver: 0, empty: true }; }

export function createWorld(st, ctx) {
  const { scene } = st, S = ctx.S, TR = ctx.TR;
  const grp = new THREE.Group(); scene.add(grp);
  const noise = noiseTexture(), detail = detailTexture(), turf = createTurf(S, TR, noise, MARGIN); // (turf: the ground's painted patterns and where the armies have worn it)
  const lie = createRidges(S, MARGIN); // (the crests past the lane's edge, and where the few large things out there stand)
  const fields = createFields({ S, MARGIN, lie, landOf: (m, x, y) => wild(m, x, y), forest: (x, y) => decorForest(x, y), h: (x, y) => x >= 0 && x <= S.W && y >= -MARGIN && y <= S.H + MARGIN ? hS(x, y) : farH(W.map, x, y),
    rock: (x, y) => x > 0 && x < S.W && y > -MARGIN && y < S.H + MARGIN && hS(x, y) - hG(x, y) > 1.5,
    wet: (x, y) => { const sea = W.map && W.map.sea; return !!sea && (x > 0 && x < S.W && y > -MARGIN && y < S.H + MARGIN ? bySea(sea, x, y) && TR.seaDepth(sea, x, y) > 0.01 : farSea(W.map, x, y) > 0.01); } }), planAt = uniform(new THREE.Vector4());
  const sward = createSward({ grp, S, MARGIN, GD, noise, wear: turf.map, tone: turf.tone, plan: () => fields.tex, planAt }), pits = createCraters({ grp, S, MARGIN, GD, noise, high: sward.high, heal: (...a) => heal(...a) });
  // The prints a giant's feet leave (2026-12-27: "plant the foot in cracked earth"): a second set of such sheets, as small as its sole and without soot or embers, the last PRINTS of them. x, y: field px, r: half its sole
  const prints = createCraters({ grp, S, MARGIN, GD, noise, high: sward.high }), PRINTS = 48, trodden = []; let troddenOn = null;
  const tread = (x, y, r) => {
    if (!W.map || !W.gnx) return; if (troddenOn !== W.map) { troddenOn = W.map; trodden.length = 0; prints.clear(); } prints.size(W.gnx + 1, W.gny + 1);
    const q = [x, y, r, landOf(W.map, x, y), -1.22, false]; trodden.push(q); if (trodden.length <= PRINTS) { prints.add(...q); return; } trodden.shift(); prints.clear(); for (const p of trodden) prints.add(...p);
  };
  const still = rigMaterial({}), rough = wornMaterial({ noise, detail }); // (one material for all that is built in code, one for what lies broken on the ground)
  const pools = new Pools(grp, still);
  const W = { map: null, game: null, HG: null, UG: null, WL: null, MG: null, CG: null, gnx: 0, gny: 0, ver: -1, decorK: -1, dense: 1, marks: [], ages: [0, 0], paintAt: 0, paintDirty: false };
  let GHt = 836, ground = null, outer = null, water = [], paintCv = null, paintTex = null, groundMat = null, dentBox = null, dentAt = 0, clock = 0, simT = 0, craters = 0;
  let ponds = [], snags = [], snagAt = 0, rockP = null, cover = [], coverPools = {}, coverTodo = [], trees = [], treeActive = true, houses = [], staticPool = null, decorPools = null, cragN = 0;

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
  // A pond's shore is no even ring to the eye (its outline is the sim's and stays): on one side the bed runs out flat under a hand's breadth of
  // water and the sand lies broad, on the other it drops off at once and the turf comes down to the water. shoreN: -1 (steep) .. 1 (flat) by the way out of the middle
  const shoreN = (p, a) => clamp(Math.sin(2 * a + p.n1 * 3.1) * 0.5 + Math.sin(3 * a - p.n2 * 1.7) * 0.34 + Math.sin(7 * a + p.n1 * 5.3) * 0.2 + Math.sin(13 * a + p.n2 * 2.3) * 0.12, -1, 1);
  const shelfQ = (p, x, y, q) => { if (q <= 0.35 || q >= 1) return q; const c = Math.cos(p.rot), s = Math.sin(p.rot), dx = x - p.x, dy = y - p.y; return q + (1 - q) * 0.7 * sstep((shoreN(p, Math.atan2((-dx * s + dy * c) / p.ry, (dx * c + dy * s) / p.rx)) + 0.1) / 0.8) * sstep((q - 0.35) / 0.35); };
  const shoreAtXY = (p, x, y) => { const c = Math.cos(p.rot), s = Math.sin(p.rot), dx = x - p.x, dy = y - p.y; return shoreN(p, Math.atan2((-dx * s + dy * c) / p.ry, (dx * c + dy * s) / p.rx)); };
  const bankH = (p, x, y, q) => { const k = sstep((0.1 - shoreAtXY(p, x, y)) / 0.4), b = 0.29 - Math.max(0.09, 0.29 - 7 / Math.sqrt(p.rx * p.ry)) * k, u = Math.max(0, 1 - (q - 1) / b); return POND * (sstep(u) * (1 - k) + u * u * u * k); }; // (how the bank rises to the meadow: slowly over a stretch where the shore is flat, at once, as a cut bank, where it is steep)
  const shorePoly = (p, qk, amp, n = 96, rag = 0) => { const c = Math.cos(p.rot), s = Math.sin(p.rot), out = []; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, k = wobV(p, a) * (qk + amp * shoreN(p, a) + rag * (Math.sin(17 * a + p.n1 * 9) * 0.4 + Math.sin(29 * a - p.n2 * 7) * 0.35 + Math.sin(47 * a + p.n1 * 13) * 0.3 + Math.sin(83 * a + qk * 40) * 0.25)), lx = Math.cos(a) * k * p.rx, ly = Math.sin(a) * k * p.ry; out.push([p.x + lx * c - ly * s, p.y + lx * s + ly * c]); } return out; };
  function pondPoly(p, qk, n) { const c = Math.cos(p.rot), s = Math.sin(p.rot), out = []; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, k = wobV(p, a) * qk, lx = Math.cos(a) * k * p.rx, ly = Math.sin(a) * k * p.ry; out.push([p.x + lx * c - ly * s, p.y + lx * s + ly * c]); } return out; }
  function pondLevel(map, p) { if (p._lvl != null) return p._lvl; let lo = Infinity; for (const [x, y] of pondPoly(p, 1.3, 32)) lo = Math.min(lo, hillH(map, x, y)); return (p._lvl = lo); }
  // how far out the water still reaches (the sim's step: terrain.js POND_Q) and where its sheet lies for a reach q
  const waterQ = p => TR.POND_Q ? TR.POND_Q[p.stage ?? 4] : 1;
  const waterY = (p, q, lv) => (lv ?? pondLevel(W.map, p)) + (q >= 1 ? POND : POND + (-p.depth * VH - POND) * bedK(q) + 0.12); // (a pond lies a man's knee below the meadow, in a bank of its own: POND)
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
    lie.build(map, (x, y) => !(map.mtns || []).some(m => TR.mtnQ(m, x, y) < 1.15) && !(sea && (bySea(sea, clamp(x, 1, S.W - 1), y, 30) || farSea(map, x, y) > 0)) && !map.ponds.some(p => pondQ(p, x, y) < 1.5), (x, y) => wild(map, clamp(x, 0, S.W), clamp(y, 0, S.H)));
    for (let j = 0; j <= gny; j++) for (let i = 0; i <= gnx; i++) {
      const x = i * GD, y = j * GD - MARGIN, k = j * (gnx + 1) + i;
      let h = hillH(map, x, y) + relief(map, x, y);
      for (let pi = 0; pi < map.ponds.length; pi++) {
        const p = map.ponds[pi], R = Math.max(p.rx, p.ry) * 1.9;
        if (Math.abs(x - p.x) > R || Math.abs(y - p.y) > R) continue;
        const q = pondQ(p, x, y); if (q >= 1.7) continue;
        h += (lv[pi] - h) * (q <= 1.05 ? 1 : sstep((1.7 - q) / 0.65));
        if (q < 1.29) h += q >= 1 ? bankH(p, x, y, q) : POND + (-p.depth * VH - POND) * bedK(waterQ(p) >= 1 ? shelfQ(p, x, y, q) : q);
        const qw = waterQ(p); if (q < (qw >= 1 ? 1.02 : qw)) WL[k] = waterY(p, qw, lv[pi]);
      }
      if (sea && bySea(sea, x, y)) { const d = TR.seaDepth(sea, x, y); if (d !== 0) { h -= d * VH; if (h < WATER - 0.02) WL[k] = WATER; } }
      if (y < 0 || y > S.H) h += lie.h(x, y); // (past the field's edge, where nobody walks, the land begins to rise)
      HG[k] = h; UG[k] = WL[k] === WL[k] ? Math.max(h, WL[k] - WADE) : h;
    }
    buildTops(map);
  }
  // how far the steep mountains' rock stands above the ground (MG, 0 off them), and the ceiling aircraft keep above (CG, a
  // coarse grid: the highest land and rock within a few strides, smoothed, so they rise and sink gently over a mountain)
  const CD = 24, shapes = new WeakMap(), shapeAt = (m, p) => { let s = shapes.get(p); if (!s) shapes.set(p, s = partShape(m, p)); return s; }; // (how high each part of a mountain is drawn: mountains.js)
  function buildTops(map) {
    const n = W.gnx + 1, MG = W.MG = new Float32Array(W.HG.length), HG = W.HG;
    for (const m of map.mtns || []) if (m.steep) for (const p of m.parts) {
      const R = Math.max(p.rx, p.ry) * 1.21, sh = shapeAt(m, p), gc = sampleG(HG, p.x, p.y);
      for (let j = Math.max(0, Math.floor((p.y - R + MARGIN) / GD)); j <= Math.min(W.gny, (p.y + R + MARGIN) / GD); j++) for (let i = Math.max(0, Math.floor((p.x - R) / GD)); i <= Math.min(W.gnx, (p.x + R) / GD); i++) {
        const q = TR.blobQ(p, i * GD, j * GD - MARGIN); if (q >= 0.97) continue;
        const k = j * n + i; MG[k] = Math.max(MG[k], gc + rockTop(p, sh, i * GD, j * GD - MARGIN, q) - HG[k]);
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
    if (NZ && lie.on) h = lie.h(x, y) + k * NZ.far.GetNoise(x, y) * 13; // long crests one behind the other, each higher than the one before it (ridges.js), and a breath of roll on them
    else if (NZ) { const n = NZ.far.GetNoise(x, y), r = 0.5 + 0.5 * NZ.farR.GetNoise(x, y); h = k * (16 + n * 26 + r * r * 34 * sstep((d - 250) / 700) + Math.min(70, d * 0.05)); }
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
  // Each half of the map (with several bases a side: each base's share of it) is its player's race's land (terrain.js lays it out: map.lands, TR.landAt):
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
  // one season a map (2026-12-27, critics: "summer-green bushes and a green-ringed boulder beside snowy firs"): where one of its lands lies in snow it is winter in all of them. The dwarves' own ground is deep in it;
  // in the others it thins out from the border over some hundred px, in tongues that the wind has drawn, and further off only the lee of things and the hollows keep any. The grass there is straw, the leaves are down
  const COLD_PAL = {
    human: pal({ meadow: '#738058', meadowL: '#8a9668', meadowD: '#5e6a49', dry: '#929a70', floor: '#8d8873', lush: '#566446', straw: '#9ba072', clover: '#667250', bloom: '#8b9368', farField: '#a7a793', snow: '#eceff1', snowS: '#cdd6dc', moss: '#5f624a' }),
    elf: pal({ meadow: '#6d805e', meadowL: '#859672', meadowD: '#586b4e', dry: '#8b9874', floor: '#848b76', rock: '#76786f', rockL: '#a2a397', scree: '#86857a', lush: '#526a4c', straw: '#94a078', clover: '#5e7352', bloom: '#85946e', earth: '#786a4c', crevice: '#525852', moss: '#566a50', bed: '#4c6650', farField: '#9ea893', snow: '#eceff1', snowS: '#cdd6dc' }),
    orc: pal({ meadow: '#7b7256', meadowL: '#928666', meadowD: '#625c47', dry: '#9b8a68', floor: '#7d7362', rock: '#7c5c4c', rockL: '#a67e64', scree: '#8c705a', snow: '#e6e4e0', snowS: '#c9ccce', lush: '#68664a', straw: '#a5946c', clover: '#766c4c', bloom: '#90785a', earth: '#6f503a', crevice: '#4a3832', moss: '#5c5838', bed: '#4c4636', farField: '#9b9484' }) };
  const COLD_LOOK = { human: { snowGround: 1, thin: 1, snowLine: 0.5, earth: -0.95, scorch: 2, flowers: 0, cover: 0.6 }, elf: { snowGround: 1, thin: 1, snowLine: 0.5, earth: -0.97, scorch: 2, flowers: 0, cover: 0.7 }, orc: { snowGround: 1, thin: 1, snowLine: 0.7, earth: -0.7, scorch: 0.8, flowers: 0, cover: 0.4 } };
  const wintry = map => !!(map && map.lands && map.lands.includes('dwarf')), palOf = (map, r) => (wintry(map) && COLD_PAL[r]) || PAL[r], lookOf = (map, r) => (wintry(map) && COLD_LOOK[r]) || LOOK[r];
  const wild = (map, x, y) => { const l = landOf(map, x, y); return wintry(map) && l !== 'orc' ? 'dwarf' : l; }; // (whose land it is for what lies and stands there wild: rocks, far woods, the country past the lane)
  // how much of the snow is missing here: 0 at the border and beyond it .. some 0.62 far off, less in tongues along the wind
  function bareOf(map, x, y) { const w = landW(map, x, y, 620); let k = 0; for (const [r, v] of w) if (r === 'dwarf') k += v; const a = x * WIND[0] + y * WIND[1], b = y * WIND[0] - x * WIND[1], n = NZ.mottle.GetNoise(a * 0.2 + 40, b * 0.92) * 0.6 + NZ.mottle.GetNoise(a * 0.5, b * 2.1 + 90) * 0.25; return clamp(0.66 - 0.95 * k - n * (0.5 + 0.5 * Math.min(1, k * 4)), 0, 0.9); }
  const LAND_BAND = 170;
  function landW(map, x, y, band = LAND_BAND) { // [[race, weight], ...] summing to 1 (null: a race-blind map)
    const L = map && map.lands; if (!L) return null;
    const t = sstep((x - S.W / 2) / band + 0.5);
    const raw = [], n = TR.bandsOf(map); for (let k = 0, on = 1; k < n; k++) { const next = k + 1 < n ? sstep((y - TR.borderAt(map, k)) / band + 0.5) : 0, w = on * (1 - next); on = next; raw.push([L[2 * k], (1 - t) * w], [L[2 * k + 1], t * w]); } // (n bases a side, one below the other: the island 2, the valleys 3)
    const out = []; for (const [r, w] of raw) { if (w <= 0.002) continue; const e = out.find(o => o[0] === r); if (e) e[1] += w; else out.push([r, w]); }
    return out;
  }
  const landOf = (map, x, y) => (map && map.lands && TR.landAt(map, x, y)) || 'human';
  function landPick(map, x, y, r) { const w = landW(map, x, y); if (!w) return 'human'; for (const [k, v] of w) if ((r -= v) <= 0) return k; return w[w.length - 1][0]; } // by the blend's weights (r: 0..1)
  function landMix(map, x, y, key) { const w = landW(map, x, y); if (!w) return C[key]; let c = [0, 0, 0]; for (const [r, k] of w) { const d = palOf(map, r)[key]; c[0] += d[0] * k; c[1] += d[1] * k; c[2] += d[2] * k; } return c; }
  // each land's own TRELLIS props (biomes.js; 'orc:tree-withered' ...), once their pack is in: what stands in for the nature kit
  // (names missing from the pack are skipped, so a land keeps its tinted kit models until its own come)
  const R3 = { human: 'hum', elf: 'elf', dwarf: 'dwf', orc: 'orc' };
  const BIO_HOUSE = { cottage: 'house-cottage', farmhouse: 'house-hall', barn: 'house-barn', townhouse: 'house-tower' };
  const BIO_YARD = { orc: ['totem', 'all:crates', 'totem', 'all:barrels'], elf: ['log-mossy', 'all:beehives', 'all:barrow', 'all:table'], dwarf: ['sledge', 'brazier', 'all:woodshed', 'all:barrels'], human: ['haycart', 'stook', 'vines', 'all:woodshed', 'all:barrow', 'all:table', 'all:trough', 'all:sacks', 'all:beehives', 'all:handcart'] };
  // the map's own yard props (terrain.js: hay, barrels, a well, a cart, a stall) as real models, what suits the land
  const YARD_AS = { hay: ['all:hay'], barrels: ['all:barrels', 'all:crates', 'all:barrels', 'all:sacks'], well: ['all:well'], cart: ['all:cart', 'all:handcart'], stall: ['all:stall', 'all:stall-2'] };
  const YARD_LAND = { orc: { hay: ['all:crates'], stall: ['totem'], cart: ['all:handcart'] }, dwarf: { hay: ['all:woodshed', 'all:barrels'], cart: ['all:handcart', 'sledge'], stall: ['brazier'] }, elf: { hay: ['all:barrow', 'all:beehives'] } };
  const bioOf = (land, names, h) => { if (!names) return null; const ok = names.map(n => n.includes(':') ? n : R3[land] + ':' + n).filter(k => bioModel(k)); return ok.length ? ok[Math.floor(h * ok.length) % ok.length] : null; };
  const hash01 = (n) => ((Math.imul(n | 0, 2654435761) >>> 0) / 4294967296);
  const FAR_FARM = { human: ['windmill', 'windmill-2', 'granary', 'windmill'], orc: ['house-cottage', 'house-barn', 'house-cottage'], elf: ['house-cottage', 'house-tower', 'house-hall'], dwarf: ['house-cottage', 'house-hall', 'house-barn'] }; // far farmsteads
  const farBio = {};
  const bioPool = (k, o) => { const m = bioModel(k); return m ? pools.get('b:' + k, () => ({ geo: bioGeometry(m), mat: bioMaterial(m), o })) : null; };
  // far: a point on the far hills past the lane (their height says less about how dry they are)
  // bare: the ground without its snow, and in a fourth number how deep that lies there (0..1): the ground's shader lays it (turf.js)
  function groundColor(map, x, y, h, wet, far, bare) {
    const w = landW(map, x, y);
    if (!w) return groundColorL(C, LOOK.human, map, x, y, h, wet, far, bare);
    if (w.length === 1) return groundColorL(palOf(map, w[0][0]), lookOf(map, w[0][0]), map, x, y, h, wet, far, bare);
    const c = bare ? [0, 0, 0, 0] : [0, 0, 0]; for (const [r, k] of w) { const d = groundColorL(palOf(map, r), lookOf(map, r), map, x, y, h, wet, far, bare); for (let i = 0; i < c.length; i++) c[i] += d[i] * k; }
    return c;
  }
  function groundColorL(C, lk, map, x, y, h, wet, far, bare) { // (C: the land's palette, lk: its LOOK)
    let c, deep = 0;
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
        const sc = 0.92 + 0.5 * L + 0.26 * M + 0.06 * F + Math.max(0, h - 4) * 0.03 - (lk.thin ? bareOf(map, x, y) : 0);
        if (bare) deep = clamp((sc - 0.02) / 0.8, 0.12, 1); else c = mixA(c, mixA(C.snowS, C.snow, clamp(0.55 + M * 1.4 + F * 0.6, 0, 1)), sstep((sc - 0.38) / 0.28) * 0.94);
      }
    } else {
      const n1 = Math.sin(x * 0.011 + Math.cos(y * 0.009) * 2.1) * 0.5 + 0.5, n2 = Math.sin(x * 0.031 - y * 0.027 + 1.7) * 0.5 + 0.5;
      c = mixA(C.meadowD, C.meadowL, n1 * 0.7 + n2 * 0.3);
      if (h > 8) c = mixA(c, C.dry, clamp((h - 8) / 30, 0, 0.45)); // hilltops are drier
      if (lk.snowGround) { if (bare) deep = n1; else c = mixA(c, C.snow, 0.8 * sstep(n1 * 1.6)); }
    }
    for (const m of map.mtns || []) {
      if (x < m.bx0 || x > m.bx1 || y < m.by0 || y > m.by1) continue;
      const q = TR.mtnQ(m, x, y); if (q >= TR.MTN_SKIRT) continue;
      const r = q < 1 ? 1 : 0.85 * sstep((TR.MTN_SKIRT - q) / (TR.MTN_SKIRT - 1) * 1.15 - 0.15);
      if (m.steep) { const v = NZ ? NZ.mottle.GetNoise(x * 1.7, y * 1.7) : 0; const k = sstep((TR.MTN_SKIRT + v * 0.22 - q) / 0.3) * 0.9; c = mixA(c, mixA(C.foot || C.scree, C.scree, clamp(0.35 + v, 0, 1)), k); deep *= 1 - k * 0.45; continue; } // sand and scree at the rock's foot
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
    if (wet) { c = mixA(c, C.bed, 0.8); deep = 0; }
    if (bare) c = [c[0], c[1], c[2], deep];
    return c;
  }
  function groundMaterial(yard) { // yard: a base's own ground (yard.js), laid over the land's colour and under the battle's marks
    const m = new LitMaterial({ roughness: 0.96, metalness: 0 });
    const own = attribute('gcol', 'vec4'), wp = positionWorld;
    const inside = step(0, uv().x).mul(step(uv().x, 1)).mul(step(0, uv().y)).mul(step(uv().y, 1));
    // (past the lane's edge the plan of the country lies on it: fields.js)
    const far = vec2(wp.x.sub(planAt.x).mul(planAt.z), wp.z.sub(planAt.y).mul(planAt.w)), rim = min(min(far.x, far.x.oneMinus()), min(far.y, far.y.oneMinus())), there = texture(fields.tex, vec2(far.x, far.y.oneMinus())), p = mix(vec4(there.rgb, there.a.mul(smoothstep(0, 0.05, rim))), texture(paintTex, uv()), inside);
    // (the sea's far shores, which nobody paints: a strip of sand, damp by the water, torn along its upper edge, as high as the waves throw it)
    const up = wp.y.sub(WATER).add(texture(noise, wp.xz.mul(1 / 73)).r.sub(0.5).mul(5)), strand = smoothstep(0.1, 0.5, own.w.negate()).mul(smoothstep(-5, -1, up)).mul(smoothstep(7.5, 5, up));
    const gc = mix(own.xyz, mix(vec3(...col('#6f6347')), vec3(...col('#b8a676')), smoothstep(0.6, 2.4, up)), strand.mul(0.9));
    // broad patches of warmer, drier and of cooler, lusher ground (a slight hue shift, not only lighter and darker)
    const hue = mix(vec3(1.05, 1.0, 0.88), vec3(0.95, 1.02, 1.05), smoothstep(0.3, 0.7, texture(noise, wp.xz.mul(1 / 410).add(0.21)).r));
    const lay = turf.lay(gc.mul(hue), vec4(p.rgb.mul(hue), p.a), wp, uv(), inside, max(own.w, 0)); // (its tufts, clods and drifts, and what the armies trod bare)
    const Y = yard ? yard({ turf: lay.color, wp }) : null, marks = Y ? smoothstep(0.14, 0.86, p.a.mul(inside)) : null, base = Y ? mix(Y.col, lay.color, marks) : lay.color;
    // a gust running over the grass: the bent blades are a shade paler (green ground only)
    const grass = smoothstep(0.004, 0.05, base.g.sub(base.r.max(base.b).mul(0.92)));
    const c = base.mul(gustAt(wp).mul(AIR.on).mul(grass).mul(0.1).add(1));
    m.colorNode = fogged(c, seenAt(wp));
    // the fine relief of turf and earth, so a low sun picks out every tuft and clod; grey paving and snow lie smoother
    const top = base.r.max(base.g).max(base.b), soil = smoothstep(0.12, 0.4, top.sub(base.r.min(base.g).min(base.b)).div(top.add(0.01))).mul(0.7).add(0.3);
    const bumps = lay.relief.xy.mul(RELIEF.x).add(lay.relief.zw.mul(RELIEF.y)).mul(soil.max(lay.white.mul(0.75)));
    const bank = shoreWet(wp).toVar(); m.soaked = max(bank.x.mul(0.16), lay.soak); lay.film = max(lay.film, bank.y); // (the bank of a pond, a lake, the sea: ripples.js. Mud drinks the water up: it is dark, not polished)
    if (!Y) { m.relief = bumps.add(lay.drift); m.film = lay.film; m.drinks = max(lay.drinks, bank.x.mul(0.85).div(max(max(SUN.wet, m.soaked), 0.16))); m.sheen = lay.sheen; } // (as dark in the sun as in the rain, never darker than wet mud is)
    else { const own = Y.own.mul(marks.oneMinus()); m.relief = mix(bumps.add(lay.drift), Y.slope, own); m.film = max(lay.film, max(Y.film, lay.pools.mul(0.8)).mul(own)); m.drinks = mix(lay.drinks, 0.8, own); m.sheen = mix(lay.sheen, 0.42, own); }
    return m;
  }
  // the earth under each land's turf, bare where armies walk (next/turf.js), and how far it is a badland (cracked)
  const MUD = { human: col('#554d43'), elf: col('#4d473c'), dwarf: col('#56524d'), orc: col('#57483e') }; // (greyer and darker than the land, never orange: the fires and a low sun warm it enough)
  function mudAt(map, x, y) { const w = landW(map, x, y), c = [0, 0, 0, 0]; for (const [r, k] of w || [['human', 1]]) { const m = MUD[r]; c[0] += m[0] * k; c[1] += m[1] * k; c[2] += m[2] * k; if (r === 'orc') c[3] += k; } return c; }
  function makeGrid(xs, ys, hf, cf, mf) { // a grid mesh over sim x samples xs and y samples ys
    const nx = xs.length, ny = ys.length, N = nx * ny, pos = new Float32Array(N * 3), uvA = new Float32Array(N * 2), gc = new Float32Array(N * 4), gm = new Float32Array(N * 4);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, x = xs[i], y = ys[j], h = hf(x, y, i, j);
      pos[k * 3] = X(x); pos[k * 3 + 1] = h; pos[k * 3 + 2] = Z(y);
      uvA[k * 2] = x / S.W; uvA[k * 2 + 1] = 1 - (y + MARGIN) / GHt;
      const c = cf(x, y, h, i, j); gc[k * 4] = c[0]; gc[k * 4 + 1] = c[1]; gc[k * 4 + 2] = c[2]; gc[k * 4 + 3] = c[3] || 0; gm.set(mf(x, y), k * 4); // (the fourth: how deep the snow lies)
    }
    const idx = new Uint32Array((nx - 1) * (ny - 1) * 6); let t = 0;
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i, b = a + nx, c = a + 1, d = b + 1; idx[t++] = a; idx[t++] = b; idx[t++] = c; idx[t++] = c; idx[t++] = b; idx[t++] = d; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uvA, 2)); g.setAttribute('gcol', new THREE.BufferAttribute(gc, 4)); g.setAttribute('gmud', new THREE.BufferAttribute(gm, 4));
    g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeVertexNormals(); g.computeBoundingSphere();
    return g;
  }
  // The lie of the land in its colour, so swells and hills read from high above: hollows damp and green, a little darker, brows dry,
  // bare earth where a slope is steep. (Which side is lit is the sun's business: light.js)
  const WIND = [Math.cos(0.5), Math.sin(0.5)]; // the way the wind drives the snow (turf.js draws its drifts so)
  function lieShade(map, c, x, y, h) {
    const s = 24, a = hG(x - s, y), b = hG(x + s, y), d = hG(x, y - s), e = hG(x, y + s), gx = (b - a) / (2 * s), gy = (e - d) / (2 * s), dip = (a + b + d + e) / 4 - h, sl = Math.hypot(gx, gy), deep = c[3];
    const w = landW(map, x, y), P = w ? palOf(map, w[0][0]) : C;
    if (dip > 0.4) c = mixA(c, landMix(map, x, y, 'lush'), clamp((dip - 0.4) * 0.16, 0, 0.42)); else if (dip < -0.4) c = mixA(c, landMix(map, x, y, 'straw'), clamp((-dip - 0.4) * 0.13, 0, 0.36));
    if (sl > 0.36) c = mixA(c, P.earth, sstep((sl - 0.36) / 0.32) * 0.5);
    const k = 1 + clamp(-dip * 0.055, -0.24, 0.17), snow = deep > 0 ? clamp(deep + clamp(dip * 0.07, -0.22, 0.2) - clamp((gx * WIND[0] + gy * WIND[1]) * 0.9, -0.2, 0.26), 0.1, 1) : 0; // (the wind sweeps the brows bare and piles its snow up in the lee)
    return [c[0] * k, c[1] * k, c[2] * k, snow];
  }
  function buildGround(map) {
    for (const m of [ground, outer]) if (m) { grp.remove(m); m.geometry.dispose(); }
    const xs = [], ys = [];
    for (let i = 0; i <= W.gnx; i++) xs.push(i * GD);
    for (let j = 0; j <= W.gny; j++) ys.push(j * GD - MARGIN);
    const n = W.gnx + 1;
    ground = new THREE.Mesh(makeGrid(xs, ys, (x, y, i, j) => W.HG[j * n + i], (x, y, h, i, j) => { const wet = W.WL[j * n + i] === W.WL[j * n + i], c = groundColor(map, x, y, h, wet, false, true); return wet || !map.roll ? c : lieShade(map, c, x, y, h); }, (x, y) => mudAt(map, x, y)), groundMat);
    ground.receiveShadow = true; ground.renderOrder = 1; grp.add(ground); // (after all that stands on it: what a tree or a tank hides of it is not worked out)
    yards.ground(ground, n, GD, MARGIN, B => groundMaterial(q => yards.shade(B, q)));
    // the far ground: coarse, from 2200 past each end and 1500 past each side; inside the lane it tucks under the near ground,
    // deep under it away from the lane's edge (its 60 px triangles would poke up through a pond's bed or a deep crater)
    const ox = [], oy = [], step = 60, fine = lie.on || map.roll, rows = d => !lie.on ? (fine && d < 240 ? 30 : 60) : d < 230 ? 15 : d < 430 ? 21 : d < 980 ? 40 : 90; // (d: how far past the lane's edge: rows close enough together for the crests' steep backs, far off fewer)
    if (lie.on) { for (let i = 0, n = Math.round(S.W / 42); i <= n; i++) ox.push(i === n ? S.W : i * S.W / n); for (let d = 0; d <= 2200; d += d < 480 ? 30 : d < 1100 ? 60 : 140) if (d) ox.push(-d, S.W + d); } else for (let x = -2200; x <= S.W + 2200; x += map.roll && x >= -240 && x < S.W + 240 ? step / 2 : step) ox.push(x);
    for (let y = -MARGIN + step; y < S.H + MARGIN - step / 2; y += step) oy.push(y); for (let d = 0; d <= 1500; d += rows(d)) oy.push(-MARGIN - d, S.H + MARGIN + d);
    for (const v of [0, S.W]) if (!ox.includes(v)) ox.push(v);
    for (const v of [-MARGIN, S.H + MARGIN]) if (!oy.includes(v)) oy.push(v);
    ox.sort((a, b) => a - b); oy.sort((a, b) => a - b);
    const inLane = (x, y) => x >= 0 && x <= S.W && y >= -MARGIN && y <= S.H + MARGIN;
    const deepIn = (x, y) => x > step && x < S.W - step && y > -MARGIN + step && y < S.H + MARGIN - step;
    const byFarSea = (x, y, h) => map.sea && !inLane(x, y) && h < WATER + 60 && (h < WATER || farH(map, x - step, y) < WATER || farH(map, x + step, y) < WATER || farH(map, x, y - step) < WATER || farH(map, x, y + step) < WATER); // (-1 in place of the snow's depth: the ground's shader lays sand there)
    outer = new THREE.Mesh(makeGrid(ox, oy, (x, y) => inLane(x, y) ? (deepIn(x, y) ? -80 : x > 0 && x < S.W && y > -MARGIN && y < S.H + MARGIN ? hS(x, y) - 3 : hS(x, y)) : farH(map, x, y),
      (x, y, h) => { if (map.sea && h < WATER - 0.05 && !inLane(x, y)) return [...mixA(C.bed, C.deep, sstep((WATER - h) / 9)), -1]; // the far sea bed (the near one is painted)
        const c = NZ ? groundColor(map, x, y, h, false, !inLane(x, y), true) : groundColor(map, clamp(x, 0, S.W), clamp(y, -MARGIN, S.H + MARGIN), h, false, false, true); const f = decorForest(x, y), deep = byFarSea(x, y, h) ? -1 : c[3]; return f > 0 ? [...mixA(c, landMix(map, x, y, 'floor'), f * 0.75), deep] : [c[0], c[1], c[2], deep]; }, (x, y) => mudAt(map, x, y)), groundMat);
    outer.receiveShadow = true; outer.renderOrder = 2; grp.add(outer); { const A = outer.geometry.attributes; W.far = { ox, oy, pos: A.position.array, gcol: A.gcol.array, gmud: A.gmud.array }; }
  }
  // where the far hills are wooded (0..1)
  function decorForest(x, y) {
    const dx = x < 0 ? -x : x > S.W ? x - S.W : 0, dy = y < -MARGIN ? -MARGIN - y : y > S.H + MARGIN ? y - S.H - MARGIN : 0, d = Math.hypot(dx, dy);
    if (d <= 0) return 0;
    if (NZ && lie.on) return lie.onPad(x, y, 12) ? 0 : Math.max(lie.wood(x, y), 0.8 * sstep((NZ.woods.GetNoise(x, y) - 0.06) / 0.3) * sstep(d / 160)); // (along the crests, and in patches between)
    if (NZ) return sstep((NZ.woods.GetNoise(x, y) + 0.02) / 0.3) * sstep(d / 160);
    const v = Math.sin(x * 0.0067 + 0.4) * Math.cos(y * 0.0081 + 1.1) + 0.5 * Math.sin(x * 0.017 + y * 0.013);
    return sstep((v - 0.1) / 0.5) * sstep(d / 160); // woods start a little way out, so the lane's edge is open meadow
  }
  function normalsIn(i0, i1, j0, j1) {
    const nx = W.gnx + 1, g = ground.geometry, nor = g.attributes.normal.array, pos = g.attributes.position.array, HG = W.HG, DG = W.DG, DUG = -0.5; // (DUG: how much deeper a crater catches the light than it is dug: by half less, for in squares of 6 px it is a lump; its form is craters.js's)
    for (let j = Math.max(0, j0); j <= Math.min(W.gny, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(W.gnx, i1); i++) {
      const k = j * nx + i, l0 = i > 0 ? k - 1 : k, r0 = i < W.gnx ? k + 1 : k, u0 = j > 0 ? k - nx : k, d0 = j < W.gny ? k + nx : k, hl = HG[l0] - DG[l0] * DUG, hr = HG[r0] - DG[r0] * DUG, hu = HG[u0] - DG[u0] * DUG, hd = HG[d0] - DG[d0] * DUG;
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
    craters++; if (W.H0of !== W.HG) { W.H0of = W.HG; W.H0 = W.HG.slice(); } // (the ground as it was before the first shell: heal)
    const long = pits.side(x, y, r * 1.6 * PIT / 1.05), way = pits.turn(x, y); // (the earth goes up higher on one side, as the crater's own picture has it: craters.js)
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * n + i; if (W.WL[k] === W.WL[k] && wetAt(i * GD, j * GD - MARGIN)) continue;
      const d = Math.hypot(i * GD - x, j * GD - MARGIN - y) / r; if (d >= 1.45) continue;
      const bowl = d < 1 ? -depth * (1 - d * d) * (1 - d * d * 0.3) : 0, rim = d > 0.7 ? depth * 0.3 * Math.max(0, 1 - Math.pow((d - 1.08) / 0.36, 2)) * Math.max(0, long(Math.atan2(j * GD - MARGIN - y, i * GD - x) - way) * 1.25 - 0.35) : 0;
      const dug = W.DG[k], kb = clamp(1 - dug / (depth * 1.6 + 0.2), 0.08, 1); // (a crater dug again sinks a little deeper, then hardly at all)
      W.HG[k] += bowl * kb + rim * Math.max(0, 1 - dug / 0.8); W.DG[k] = dug - bowl * kb; W.UG[k] = W.HG[k];
    }
    dentBox = dentBox ? [Math.min(dentBox[0], i0), Math.max(dentBox[1], i1), Math.min(dentBox[2], j0), Math.max(dentBox[3], j1)] : [i0, i1, j0, j1];
    hitCover(x, y, r * 1.6, c => { if (Math.hypot(c.x - x, c.y - y) < r * 1.2) c.gone = true; }); // (those on its rim are lifted with it)
  }
  // the bared mud of a pond that still holds water (a crater there slumps back: no dent, or its rim would stand out of the water)
  function soggy(x, y) { for (const pv of ponds) if (!pv.p.dry && (pv.p.stage ?? 4) < 4 && pondQ(pv.p, x, y) < 1.1) return true; return false; }
  // still under water in the sim (a pond boiled dry by a strike takes its crater before its water has drained away here)
  function wetAt(x, y) { if (!W.real) return true; const t = TR.typeAt(W.map, x, y); return t === TR.WATER || t === TR.DEEP || t === TR.SEA || t === TR.FORD; }
  // An old crater grows over (craters.js says when, in five steps; x, y: field px, r: its radius, at: 0.2 .. 1): the paint goes back to what lay there before the battle, the ground rises again, the turf comes back. A shallow, thinner patch
  // stays for good: the sim keeps its craters for the whole match, and a driver should see where the ground is rough
  function heal(x, y, r, at, q) {
    const m = q.m, R = r / PIT * 1.5, near = W.marks.filter(k => k !== m && k.k === 'crater' && k.s != null && !(k.g > 0.3) && Math.hypot(k.x - x, k.y - y) < R + k.r * 1.3); if (m) m.g = at; // (near: younger craters beside it lose nothing)
    if (paintCv && W.F && basePaint) {
      const t = paintCv.getContext('2d'), D = Math.ceil(R * 2 * PX), cx = W.F.x(x), cy = W.F.y(y), n = Math.max(8, D), a = 0.25; if (!healCv) healCv = document.createElement('canvas'); if (healCv.width < n) healCv.width = healCv.height = n; const h = healCv.getContext('2d'), g = (c, u, v) => { const k = c.createRadialGradient(u, v, 0, u, v, R * PX); k.addColorStop(0, `rgba(0,0,0,${a})`); k.addColorStop(0.72, `rgba(0,0,0,${a})`); k.addColorStop(1, 'rgba(0,0,0,0)'); return k; };
      h.globalCompositeOperation = 'source-over'; h.clearRect(0, 0, n, n); h.drawImage(basePaint, (cx - n / 2) / 2, (cy - n / 2) / 2, n / 2, n / 2, 0, 0, n, n); h.globalCompositeOperation = 'destination-in'; h.fillStyle = g(h, n / 2, n / 2); h.fillRect(0, 0, n, n);
      t.save(); t.globalCompositeOperation = 'destination-out'; t.fillStyle = g(t, cx, cy); t.fillRect(cx - n / 2, cy - n / 2, n, n); t.globalCompositeOperation = 'lighter'; t.drawImage(healCv, 0, 0, n, n, cx - n / 2, cy - n / 2, n, n); t.restore();
      if (near.length) { t.save(); t.beginPath(); t.arc(cx, cy, R * PX, 0, 7); t.clip(); for (const k of near) drawMark(t, W.F, k); t.restore(); } touched(x, y, R);
    }
    turf.heal(x, y, r * 2.3, 0.3);
    if (W.H0of === W.HG) {
      const e = r * 1.45, n = W.gnx + 1, i0 = Math.max(0, Math.floor((x - e) / GD)), i1 = Math.min(W.gnx, Math.ceil((x + e) / GD)), j0 = Math.max(0, Math.floor((y - e + MARGIN) / GD)), j1 = Math.min(W.gny, Math.ceil((y + e + MARGIN) / GD)); if (i1 < i0 || j1 < j0) return;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * n + i, u = i * GD, v = j * GD - MARGIN, d = Math.hypot(u - x, v - y) / e; if (d >= 1 || !(W.DG[k] !== 0 || W.HG[k] !== W.H0[k]) || W.WL[k] === W.WL[k] && wetAt(u, v) || near.some(c => Math.hypot(c.x - u, c.y - v) < c.r * PIT * 1.2)) continue; const f = 0.2 * (1 - sstep((d - 0.8) / 0.2)); W.HG[k] += (W.H0[k] - W.HG[k]) * f; W.DG[k] *= 1 - f; W.UG[k] = W.HG[k]; }
      dentBox = dentBox ? [Math.min(dentBox[0], i0), Math.max(dentBox[1], i1), Math.min(dentBox[2], j0), Math.max(dentBox[3], j1)] : [i0, i1, j0, j1];
    }
    if (at >= 1) for (const c of cover) if (c.gone && Math.abs(c.x - x) < r && Math.abs(c.y - y) < r && hash01((c.x * 13 | 0) + (c.y | 0)) < 0.6) { c.gone = false; c.ch = 0; if (!c.todo) { c.todo = true; coverTodo.push(c); } } // (tufts stand there again)
  }
  let basePaint = null, healCv = null; // (the paint before the battle, at half its size)
  function flushDents() {
    if (!dentBox || clock - dentAt < 0.15) return;
    normalsIn(dentBox[0] - 1, dentBox[1] + 1, dentBox[2] - 1, dentBox[3] + 1);
    const r0 = Math.max(0, dentBox[2] - 1), r1 = Math.min(W.gny, dentBox[3] + 1), w = (W.gnx + 1) * 3, g = ground.geometry;
    for (const a of [g.attributes.position, g.attributes.normal]) { a.clearUpdateRanges(); a.addUpdateRange(r0 * w, (r1 - r0 + 1) * w); a.needsUpdate = true; }
    if (rockP && W.map.rocks.some(k => { const e = k.r * 1.5 / GD, i = k.x / GD, j = (k.y + MARGIN) / GD; return i > dentBox[0] - e && i < dentBox[1] + e && j > dentBox[2] - e && j < dentBox[3] + e; })) drawRocks(W.map); // (a boulder beside a new crater settles into it)
    dentBox = null; dentAt = clock; treeActive = true;
    if (coverTodo.length) touchCover();
    soil.touch(); // (they sit on the ground as dug now)
    return true;
  }

  // ---------------------------------------------------------------- the paint: fields, yards, plazas, scorch
  // the painted ground's colours per land: trodden ground (rgb), forest floor [lone wood, wood, litter a, litter b], pond shore
  // rings [outer .. inner]
  const TRODDEN = { human: '110,100,83', elf: '100,95,78', dwarf: '178,176,168', orc: '118,95,73' };
  const FLOOR = { human: ['rgba(52,70,30,0.35)', 'rgba(86,92,46,0.52)', 'rgba(130,88,40,0.45)', 'rgba(40,52,24,0.45)'],
    elf: ['rgba(44,78,34,0.4)', 'rgba(62,96,46,0.56)', 'rgba(150,120,50,0.45)', 'rgba(34,60,28,0.45)'],
    dwarf: ['rgba(228,234,238,0.4)', 'rgba(216,224,230,0.6)', 'rgba(64,74,58,0.5)', 'rgba(244,246,248,0.55)'],
    orc: ['rgba(72,62,46,0.3)', 'rgba(92,76,54,0.42)', 'rgba(38,32,26,0.5)', 'rgba(126,100,72,0.45)'] };
  const SHORE = { human: ['rgba(92,82,52,0.4)', 'rgba(98,80,54,0.86)', 'rgba(66,53,36,0.95)', 'rgba(84,74,48,0.95)', 'rgba(140,126,98,0.8)', 'rgba(124,108,78,0.9)'],
    elf: ['rgba(82,92,56,0.4)', 'rgba(92,86,56,0.84)', 'rgba(62,60,38,0.95)', 'rgba(78,82,52,0.95)', 'rgba(146,140,112,0.8)', 'rgba(128,122,90,0.9)'],
    dwarf: ['rgba(222,230,236,0.5)', 'rgba(226,233,238,0.9)', 'rgba(150,170,184,0.9)', 'rgba(58,80,96,0.92)'],
    orc: ['rgba(100,82,56,0.45)', 'rgba(98,80,54,0.88)', 'rgba(56,46,33,0.94)', 'rgba(44,46,30,0.94)'] };
  function paint(map) {
    const w = Math.round(S.W * PX), h = Math.round(GHt * PX);
    const c = paintCv || (paintCv = document.createElement('canvas'));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const t = c.getContext('2d'), F = { x: x => x * PX, y: y => (y + MARGIN) * PX }, R = rng(map.seed * 31 + 7);
    const path = pts => { t.beginPath(); pts.forEach(([x, y], i) => (i ? t.lineTo(F.x(x), F.y(y)) : t.moveTo(F.x(x), F.y(y)))); };
    t.clearRect(0, 0, w, h); t.filter = 'none';
    fields.build(map); { const [x, y, a, b] = fields.size(); planAt.value.set(X(x), Z(y), 1 / a, 1 / b); } fields.paint(t, F, PX); // (what the land is used for)
    // the lane: trodden in front of each base, fading into the meadow towards the middle
    const LH = S.LANE_H || S.H, bands = Array.from({ length: S.BASES || 1 }, (_, k) => k * S.BASE_DY); // (the coast is taller than its one base: the sea)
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
    // forest floor
    t.filter = 'blur(6px)';
    woodFloor(t, map, (x, y) => wild(map, x, y), FLOOR, F, PX);
    t.filter = 'none';
    // pond shores
    for (const p of map.ponds) {
      const sh = SHORE[wild(map, p.x, p.y)]; // (an icy rim in the snow, black mud in the badlands)
      const bay = (q, amp, cs, blur, rag = 0.05) => { t.filter = `blur(${blur}px)`; path(shorePoly(p, q, amp, 260, rag)); t.closePath(); t.fillStyle = cs; t.fill(); }, RP = rng((p.x * 7 + p.y * 3) | 0);
      bay(1.17, 0.26, sh[0], 7, 0.09); bay(1.05, 0.25, sh[1], 4, 0.07); if (sh[4]) bay(0.98, 0.24, sh[4], 5, 0.08); bay(1, 0.05, sh[2], 2.5, 0.05); if (sh[5]) bay(0.95, 0, sh[5], 3, 0.03); bay(0.84, -0.2, sh[3], 5); // (damp turf, bare earth, on it gravel, wet mud, the pale shelf under the water, the dark bed. No even ring: where the shore is steep the turf comes right down to the water, where it is flat a spit of gravel lies)
      t.filter = 'blur(1px)'; // where beasts and men have come down to the water: the bank is trodden to mud there, far up
      for (let i = 0, n = 3 + Math.round((p.rx + p.ry) / 26); i < n; i++) { const a = RP() * 6.283, k0 = wobV(p, a), c = Math.cos(p.rot), sn = Math.sin(p.rot); for (let j = 0; j < 16; j++) { const q = k0 * (0.98 + RP() * RP() * 0.34), b = a + (RP() + RP() - 1) * 7 / (p.rx + p.ry), lx = Math.cos(b) * q * p.rx, ly = Math.sin(b) * q * p.ry; t.fillStyle = sh[RP() < 0.6 ? 2 : 1].replace(/[\d.]+\)$/, (0.3 + RP() * 0.4).toFixed(2) + ')'); t.beginPath(); t.ellipse(F.x(p.x + lx * c - ly * sn), F.y(p.y + lx * sn + ly * c), (1 + RP() * 2.6) * PX, (0.8 + RP() * 1.6) * PX, RP() * 3, 0, 6.283); t.fill(); } }
      t.filter = 'none';
      for (let i = 0, n = Math.round((p.rx + p.ry) * 3.2); i < n; i++) { // pebbles, thick where the shore is flat, and the drift line of dead weed the water has left
        const a = RP() * 6.283, f = shoreN(p, a), weed = RP() < 0.3; if (RP() > 0.45 + f * 0.55) continue; const q = weed ? 1.07 + f * 0.09 + RP() * 0.015 : 0.9 + RP() * (0.24 + 0.12 * f), k = wobV(p, a) * q, c = Math.cos(p.rot), sn = Math.sin(p.rot), lx = Math.cos(a) * k * p.rx, ly = Math.sin(a) * k * p.ry, g = 70 + RP() * 74;
        t.fillStyle = weed ? `rgba(58,50,32,${0.35 + RP() * 0.3})` : `rgba(${g},${g * 0.96},${g * 0.88},${0.5 + RP() * 0.35})`; t.beginPath(); t.ellipse(F.x(p.x + lx * c - ly * sn), F.y(p.y + lx * sn + ly * c), (0.5 + RP() * (weed ? 1.6 : 0.9)) * PX, (0.4 + RP() * 0.5) * PX, a + 1.57, 0, 6.283); t.fill();
      }
      if ((p.stage ?? 4) < 4) paintBed(t, F, p, waterQ(p), false); // the bed a boiling pond has given up
    }
    if (map.sea) paintSea(map, t, F, R);
    // crop fields: a soft bed of dark earth (ridges, furrows and lanes lie on it as a sheet of their own: farmland.js)
    t.filter = 'blur(4px)';
    for (const f of map.farms) { t.save(); t.translate(F.x(f.x), F.y(f.y)); t.rotate(f.rot); t.fillStyle = { dwarf: '#6e6a62', orc: '#5e4129' }[landOf(map, f.x, f.y)] || '#5f4a2f'; t.beginPath();
      for (let u = 0, a = f.w - 2, b = f.d - 2, s = f.x * 1.3 + f.y; u < 2 * (a + b); u += 3) { // round it in steps: sods have fallen in, earth was carried out; never a ruled line
        const w = 0.6 + 2.1 * Math.sin(u * 0.11 + s) + 1.6 * Math.sin(u * 0.27 + s * 2.1) + 1.3 * Math.sin(u * 0.63 + s * 0.7), [x, y] = u < a ? [u - a / 2, -b / 2 - w] : u < a + b ? [a / 2 + w, u - a - b / 2] : u < 2 * a + b ? [a / 2 - (u - a - b), b / 2 + w] : [-a / 2 - w, b / 2 - (u - 2 * a - b)]; t.lineTo(x * PX, y * PX);
      } t.closePath(); t.fill(); t.restore(); }
    t.filter = 'none';
    // village yards
    t.filter = 'blur(6px)';
    for (const hh of map.houses) { t.fillStyle = `rgba(${TRODDEN[landOf(map, hh.x, hh.y)]},0.45)`; t.save(); t.translate(F.x(hh.x), F.y(hh.y)); t.rotate(hh.rot); // (trodden thick round the walls and the door, thinner further out, along the ways people take)
      for (const [far, n] of [[7, 0.2], [13, 0.62]]) { t.beginPath(); for (let i = 0; i < 48; i++) { const a = i / 48 * Math.PI * 2, k = Math.pow(Math.cos(a) ** 4 + Math.sin(a) ** 4, -0.25), w = far * (1 + n * (0.55 * Math.sin(a * 3 + hh.x) + 0.35 * Math.sin(a * 7 + hh.y) + 0.3 * Math.sin(a * 12 + hh.x * 1.7))); t.lineTo(Math.cos(a) * k * (hh.w / 2 + w) * PX, Math.sin(a) * k * (hh.d / 2 + w) * PX); } t.closePath(); t.fill(); } t.restore(); }
    t.filter = 'none';
    // ruins: worn, stony ground that runs out raggedly into the grass (the slabs lie on it: ruins.js)
    for (const r of map.ruins) {
      const land = landOf(map, r.x, r.y); t.save(); t.translate(F.x(r.x), F.y(r.y)); t.rotate(r.rot); t.filter = 'blur(6px)'; t.fillStyle = `rgba(${TRODDEN[land]},0.5)`; t.beginPath();
      for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2, k = (1.02 + 0.07 * Math.sin(a * 3 + r.x) + 0.05 * Math.sin(a * 5 + r.y)) * Math.pow(Math.cos(a) ** 4 + Math.sin(a) ** 4, -0.25) * PX; t.lineTo(Math.cos(a) * k * r.w / 2, Math.sin(a) * k * r.d / 2); } t.fill(); t.filter = 'none';
      t.fillStyle = 'rgba(120,112,98,0.5)'; for (let x = -r.w / 2; x < r.w / 2; x += 5) for (let y = -r.d / 2; y < r.d / 2; y += 4) if (R() < 0.85) { const a = R(), b = R(); if (a < 0.4) t.fillRect((x + a * 9) * PX, (y + b * 3) * PX, (0.6 + b) * PX, (0.5 + a * 2) * PX); }
      t.restore();
    }
    // the bases: kept clear, their grounds are yard.js's
    for (const oy of bands) for (const side of [0, 1]) plaza(t, F, side, oy, LH);
    // the middle line, and where each side's home quarter ends (units inside fight for their home, sim homeEdge): a chalk line in its colour, long walked over: crumbs of it, now thicker, now
    // gone (dashes read as the marks of a road or a pitch close up, wide ones lay in the grass like puddles)
    const chalk = (x, c, wide, k) => { for (let y = S.TOP - 20; y < S.BOT + 20; y += 1.1) { const gap = 0.5 + 0.5 * Math.sin(y * 0.27 + x) * Math.cos(y * 0.061 + x * 0.3); if (R() > k * (0.12 + 0.88 * gap * gap)) continue; const r = (0.35 + R() * R() * 0.9) * PX; t.fillStyle = `rgba(${c},${(0.3 + R() * 0.4).toFixed(2)})`; t.beginPath(); t.ellipse(F.x(x + (R() + R() - 1) * wide), F.y(y), r * (1 + R()), r, R() * 3, 0, 7); t.fill(); } };
    chalk(S.W / 2, '232,220,186', 1.6, 0.4); if (S.homeEdge) for (const side of [0, 1]) chalk(S.homeEdge(side), side ? '214,128,112' : '140,166,210', 1.8, 0.85);
    for (const l of new Set(map.lands || ['human'])) for (let i = 0; i < 5; i++) craterStamp(l, i); for (const k of ['scorch', 'ash', 'rubble']) for (let i = 0; i < 3; i++) burnStamp(k, i); // (drawn now, not in the middle of a battle)
    if (!basePaint) basePaint = document.createElement('canvas'); basePaint.width = Math.ceil(w / 2); basePaint.height = Math.ceil(h / 2); basePaint.getContext('2d').drawImage(c, 0, 0, w / 2, h / 2);
    // what the battle left so far
    pits.clear(); for (const m of W.marks) { drawMark(t, F, m); if (m.k === 'crater' && m.s != null && !(m.g >= 1)) pits.add(m.x, m.y, m.r * PIT, landOf(map, m.x, m.y), m.s, false, m.g || 0).m = m; }
    if (paintTex && (paintTex._w !== w || paintTex._h !== h)) paintTex.dispose(); // a new map size: the texture is made again at the new size
    if (!paintTex) { paintTex = new THREE.CanvasTexture(c); paintTex.colorSpace = THREE.SRGBColorSpace; paintTex.anisotropy = 4; }
    paintTex._w = w; paintTex._h = h;
    paintTex.needsUpdate = true;
    W.F = F;
  }
  // the yard covers the building land, from where a base's land begins (behind it the sea, or the map's end) out to the build line;
  // in front of it lies the wall ground, out to frontX (read from the sim each time: they go by the map)
  const frontX = () => S.FRONT_X || S.BUILD_X || S.BASE_W;
  // Nothing is painted in the yards: yard.js lays their grounds in the ground's own shader, and the paint above holds only what the
  // battle leaves there (craters, scorch), so an Age change needs no new paint
  function plaza(t, F, side, oy, LH) {
    const f = frontX(), y = F.y(oy + 8), h = (LH - 16) * PX; t.clearRect(F.x(side ? S.W - f : 0), y, f * PX, h);
    const a = F.x(side ? S.W - f : f), b = F.x(side ? S.W - f - 80 : f + 80), g = t.createLinearGradient(a, 0, b, 0); g.addColorStop(0, '#000'); g.addColorStop(1, 'rgba(0,0,0,0)'); // (what is painted before it thins out towards it: no ruled line)
    t.save(); t.globalCompositeOperation = 'destination-out'; t.fillStyle = g; t.fillRect(Math.min(a, b), y, Math.abs(b - a), h); t.restore();
  }
  function paintSea(map, t, F, R) {
    const sea = map.sea, span = seaReach(sea), y0 = sea.back ? -MARGIN : sea.y - span, stp = 4, w = Math.ceil(S.W / stp), h = Math.ceil((sea.back ? GHt : 2 * span) / stp);
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const cx = cv.getContext('2d'), img = cx.createImageData(w, h), d = img.data;
    const SAND = [182, 165, 126], WET = [138, 122, 88], BED = [160, 154, 114], SILT = [96, 112, 94], DEEP = [30, 46, 52]; // (pale sand far out under the water: it is green there, not black)
    const mx = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const x = (i + 0.5) * stp, y = y0 + (j + 0.5) * stp; if (!bySea(sea, x, y)) continue; const dep = TR.seaDepth(sea, x, y);
      if (dep <= 0.05) { // (the sand runs up over the plain's edge in tongues, the grass comes down between them)
        const up = -TR.seaInn(sea, x, y) + 4.5 * Math.sin(x * 0.043 + y * 0.021 + 1.1) + 3 * Math.sin(x * 0.117 - y * 0.08 + 0.4) + 2 * Math.sin(x * 0.31 + y * 0.27); if (!(up < 19)) continue;
        const k = (j * w + i) * 4, v = 1 + 0.05 * Math.sin(x * 0.9 + y * 1.7); d[k] = 184 * v; d[k + 1] = 167 * v; d[k + 2] = 129 * v; d[k + 3] = 235 * sstep((19 - up) / 9); continue;
      }
      const c = dep < 0.9 ? mx(SAND, WET, dep / 0.9) : dep < 2.8 ? mx(WET, BED, (dep - 0.9) / 1.9) : dep < 5 ? mx(BED, SILT, sstep((dep - 2.8) / 2.2)) : mx(SILT, DEEP, sstep((dep - 5) / 4));
      const k = (j * w + i) * 4; d[k] = c[0]; d[k + 1] = c[1]; d[k + 2] = c[2]; d[k + 3] = 255;
    }
    cx.putImageData(img, 0, 0);
    t.save(); t.filter = 'blur(2px)'; t.drawImage(cv, F.x(0), F.y(y0), w * stp * PX, h * stp * PX); t.restore();
  }
  // What lies under and round a crater's own sheet (craters.js: its rim, its clods and its bowl), as the paint layer shows it: the grass dusted over with thrown earth, thick by the rim and on one side,
  // thinning out in long, uneven streaks; soot blown out over it; the bowl dark. Nothing with an edge of its own: where the paint is thin the ground's shader breaks it up between the sods (turf.js: on).
  // Five pictures a land, drawn once and laid down turned and scaled: cheaper than drawing each crater anew
  const PIT = 0.72, STAMP = 208, STAMP_R = 62, stamps = new Map(); // (px: the picture's side, and the mark's radius in it)
  const RAW = { human: [78, 73, 65], elf: [74, 71, 62], dwarf: [80, 79, 78], orc: [88, 74, 65] };
  function craterStamp(land, v) {
    const key = land + v; if (stamps.has(key)) return stamps.get(key);
    const R = rng(v * 7919 + land.length * 131 + 5), c = document.createElement('canvas'); c.width = c.height = STAMP; const t = c.getContext('2d'), E = RAW[land] || RAW.human, u = STAMP_R, TAU = Math.PI * 2; t.translate(STAMP / 2, STAMP / 2);
    const rgb = (k, a) => `rgba(${E.map(q => Math.min(255, q * k) | 0).join()},${a})`, side = R() * TAU, more = a => 0.7 + 0.42 * (0.5 + 0.5 * Math.cos(a - side)) + 0.12 * Math.sin(a * 3 + side);
    const puff = (x, y, r, k, a) => { const g = t.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, rgb(k, a)); g.addColorStop(0.5, rgb(k, a * 0.62)); g.addColorStop(1, rgb(k, 0)); t.fillStyle = g; t.fillRect(x - r, y - r, r * 2, r * 2); };
    for (let i = 0; i < 22; i++) { const a = side + (R() + R() - 1) * 3.2, d = u * (0.42 + R() * 0.32 * more(a)); puff(Math.cos(a) * d, Math.sin(a) * d, u * (0.2 + R() * 0.2), 0.8 + R() * 0.3, 0.3); } // (it ends soon past the lip: whole turf between two craters, not one brown skin over all of them)
    for (let i = 0; i < 17; i++) { const a = side + (R() + R() - 1) * 2.4, L = u * (0.94 + R() * 0.46 * more(a)), n = 9; for (let j = 0; j < n; j++) { const q = j / n, d = u * 0.66 + (L - u * 0.66) * q, w = a + (R() - 0.5) * 0.05; puff(Math.cos(w) * d, Math.sin(w) * d, u * (0.055 + 0.06 * q + R() * 0.04), 0.74 + R() * 0.4, 0.5 * (1 - q * 0.62)); } }
    puff(0, 0, u * 0.86, 0.8, 0.95); puff(0, 0, u * 0.8, 0.62, 0.9);
    const g = t.createRadialGradient(0, 0, 0, 0, 0, u * 0.62); g.addColorStop(0, 'rgba(28,27,27,0.8)'); g.addColorStop(0.5, 'rgba(30,28,27,0.55)'); g.addColorStop(1, 'rgba(38,34,30,0)'); t.fillStyle = g; t.beginPath(); t.arc(0, 0, u * 0.62, 0, TAU); t.fill();
    for (let i = 0; i < 9; i++) { const a = side + (R() - 0.5) * 4, L = u * (0.9 + R() * 0.45), w = 0.05 + R() * 0.09, s = t.createLinearGradient(0, 0, Math.cos(a) * L, Math.sin(a) * L); s.addColorStop(0.4, 'rgba(24,23,23,0.36)'); s.addColorStop(1, 'rgba(24,23,23,0)'); t.beginPath(); t.moveTo(0, 0); t.lineTo(Math.cos(a - w) * L, Math.sin(a - w) * L); t.lineTo(Math.cos(a + w) * L, Math.sin(a + w) * L); t.closePath(); t.fillStyle = s; t.fill(); } // (soot blown out over the rim)
    stamps.set(key, c); return c;
  }
  function drawCrater(t, F, m) {
    const R = rng(((m.x * 31) | 0) * 7 + ((m.y * 17) | 0)), k = m.r * PX / STAMP_R, s = m.s || 0.7;
    t.save(); t.translate(F.x(m.x), F.y(m.y)); t.rotate(R() * 6.283); t.scale(k * (0.94 + R() * 0.14), k * (0.9 + R() * 0.12)); t.globalAlpha = Math.min(1, 0.78 + s * 0.3) * (1 - 0.75 * (m.g || 0)); t.drawImage(craterStamp(landOf(W.map, m.x, m.y), R() * 5 | 0), -STAMP / 2, -STAMP / 2); t.restore();
  }
  // where something burnt: soot in uneven clouds and streaks, grey ash lying in it; where a wall came down: dust. Three pictures each, drawn once
  function burnStamp(kind, v) {
    const key = kind + v; if (stamps.has(key)) return stamps.get(key);
    const R = rng(v * 3571 + kind.length * 977 + 11), n = 160, c = document.createElement('canvas'); c.width = c.height = n; const t = c.getContext('2d'), u = n / 2; t.translate(u, u);
    const puff = (d, r, rgb, a, w = R() * 6.283) => { const x = Math.cos(w) * d * u, y = Math.sin(w) * d * u; r *= u; const g = t.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(0.55, `rgba(${rgb},${a * 0.6})`); g.addColorStop(1, `rgba(${rgb},0)`); t.fillStyle = g; t.fillRect(x - r, y - r, r * 2, r * 2); };
    if (kind === 'rubble') { for (let i = 0; i < 22; i++) puff(Math.sqrt(R()) * 0.62, 0.16 + R() * 0.22, i & 1 ? '124,112,96' : '104,95,84', 0.3); }
    else {
      const soot = kind === 'scorch' ? '24,20,16' : '46,42,38', way = R() * 6.283; for (let i = 0; i < 18; i++) puff(Math.sqrt(R()) * 0.52, 0.2 + R() * 0.26, soot, kind === 'scorch' ? 0.4 : 0.24);
      for (let i = 0; i < 9; i++) { const w = way + (R() + R() - 1) * 3.1, l = 0.6 + R() * 0.3; for (let j = 0; j < 7; j++) puff(0.3 + (l - 0.3) * j / 6, 0.1 - j * 0.008, soot, 0.34 - j * 0.035, w + (R() - 0.5) * 0.06); }
      for (let i = 0; i < 12; i++) puff(Math.sqrt(R()) * 0.42, 0.05 + R() * 0.1, i % 3 ? '112,106,99' : '70,58,46', kind === 'scorch' ? 0.32 : 0.55); // (ash, and earth burnt brown)
    }
    stamps.set(key, c); return c;
  }
  function drawMark(t, F, m) {
    if (m.k === 'crater' && m.s != null) return drawCrater(t, F, m);
    if (m.k === 'scorch' || m.k === 'ash' || m.k === 'rubble') { const h = Math.abs(Math.sin(m.x * 12.99 + m.y * 78.23) * 43758.5) % 1, r = m.r * PX * 1.12; t.save(); t.translate(F.x(m.x), F.y(m.y)); t.rotate(h * 6.283); t.drawImage(burnStamp(m.k, (h * 977 | 0) % 3), -r, -r, r * 2, r * 2); t.restore(); return; }
    const r = m.r * PX, g = t.createRadialGradient(F.x(m.x), F.y(m.y), 0, F.x(m.x), F.y(m.y), r);
    if (m.k === 'crater') { g.addColorStop(0, 'rgba(46,36,26,0.85)'); g.addColorStop(0.55, 'rgba(84,66,46,0.7)'); g.addColorStop(0.8, 'rgba(120,98,70,0.35)'); g.addColorStop(1, 'rgba(0,0,0,0)'); }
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

  // s (craters): how strong the blast was, 0.35..1 (the crater's rays, clods and soot). PIT: how much of the mark's radius is the crater's own (craters.js)
  function mark(x, y, r, k, s) {
    if (W.marks.length > 1400) W.marks.splice(0, 100);
    const m = { x, y, r, k }; if (s != null) m.s = s;
    if (k === 'crater') for (let i = W.marks.length - 1, n = Math.max(0, i - 160); i >= n; i--) { const q = W.marks[i]; if (q.k === k && q.r > r * 0.8 && !(q.g > 0.35) && Math.hypot(q.x - x, q.y - y) < q.r * 0.6) return; } // (ploughed up already: painted again and again a shelled field turned into black stains)
    let pit = null; W.marks.push(m); if (k === 'crater' && s != null && W.F) { pit = pits.add(x, y, r * PIT, landOf(W.map, x, y), s); pit.m = m; }
    if (paintCv && W.F) { drawMark(paintCv.getContext('2d'), W.F, m); touched(x, y, r * 1.5); } // (1.5: a crater's rays reach past its rim)
    return pit;
  }

  // ---------------------------------------------------------------- water
  // (how it looks: water.js)
  function buildWater(map) {
    for (const m of water) { grp.remove(m); m.geometry.dispose(); } water = [];
    ponds = map.ponds.map((p, i) => { const q = waterQ(p); return { p, i, q, from: q, to: q, t: 1, mesh: null, hot: 0, stage: p.stage ?? 4, mat: waterMaterial(wild(map, p.x, p.y)) }; });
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
    const lay = (k, make, x, y, h, yaw, sc, [r, g, b, burnt] = [1, 1, 1, 0]) => { if (hits.length && hit(x, y)) return; let p = pondDeco[k]; if (!p) { p = make(); if (!p) return; pondDeco[k] = p; p.on = 0; } if (!p.on) { p.begin(); p.on = 1; } p.put(X(x), h, Z(y), yaw, sc, 0, 0, 0, r, g, b, 0, 0, 0, burnt, 1e5); };
    const put = (k, x, y, h, yaw, sc) => lay(k, () => { const m = bioModel(k); return m && new Pool(grp, bioGeometry(m), bioMaterial(m), { cap: 64, shadow: false }); }, x, y, h, yaw, sc);
    const grow = (kind, v, x, y, h, yaw, sc, hue) => lay(kind + v, () => new Pool(grp, pondPlantGeometry(kind, v), still, { cap: { pebbles: 384, sedge: 256, reeds: 128, sod: 128, deadwood: 24 }[kind] || 96, shadow: kind === 'reeds' || kind === 'deadwood' }), x, y, h, yaw, sc, hue);
    const drifts = [], drift = (x, y, h, yaw, sc, [r, g, b, burnt]) => { let p = pondDeco.drift; if (!p) { p = pondDeco.drift = new Pool(grp, pondPlantGeometry('deadwood', 2), still, { cap: 24, shadow: false }); p.begin(); } p.put(X(x), h, Z(y), yaw, sc, 0, 0, 0, r, g, b, 0, 0, 0, burnt, 1e5); }; // (no blast clears it away: it brought it)
    for (const p of Object.values(pondDeco)) { p.begin(); p.on = 1; }
    if (map.sea) { // the sea's beach: stones and gravel in drifts along the last waves' line, none in between
      const sea = map.sea, RB = rng(map.seed * 5 + 3), span = seaReach(sea); for (let x = 20; x < S.W - 20; x += 5 + RB() * 11) {
        if (Math.sin(x * 0.021 + 1.3) + Math.sin(x * 0.053) * 0.7 < RB() * 1.6 - 0.9) continue; let lo = sea.y - span, hi = sea.y; if (TR.seaDepth(sea, x, lo) > 0 || !(TR.seaDepth(sea, x, hi) > 0)) continue;
        for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; if (hS(x, m) > WATER) lo = m; else hi = m; } const y = lo - (RB() + RB() - 0.7) * 7; if (y > S.TOP) grow('pebbles', 0, x, y, hS(x, y) - 0.1, RB() * 6.283, 0.55 + RB() * RB() * 1.1);
      }
    }
    for (const pv of ponds) {
      const p = pv.p, land = wild(map, p.x, p.y), R = rng(pv.i * 131 + 17), c = Math.cos(p.rot), sn = Math.sin(p.rot);
      const at = (a, q) => { const lx = Math.cos(a) * q * p.rx, ly = Math.sin(a) * q * p.ry; return [p.x + lx * c - ly * sn, p.y + lx * sn + ly * c]; };
      const flat = (R, tries, want) => { let best = R() * 6.283, k = -9; for (let i = 0; i < tries; i++) { const a = R() * 6.283, f = want * shoreN(p, a); if (f > k) { k = f; best = a; } } return best; }; // (a stretch of flat, 1, or steep, -1, shore)
      const RS = rng(pv.i * 57 + 5), wide = Math.sqrt(p.rx * p.ry), rimAt = (a, q) => at(a, q * wobV(p, a));
      for (let i = 0, n = 2 + Math.round(wide / 26); i < n; i++) { // boulders half in the water, a big one with a small one or two beside it (they stay when it boils away), and tussocks where the turf comes down to it
        const a0 = flat(RS, 2, -1), s0 = 1.7 + RS() * 2.3; for (let j = 0, m = 1 + ((RS() * 3) | 0); j < m; j++) { const s = j ? s0 * (0.3 + RS() * 0.3) : s0, [x, yy] = rimAt(a0 + (j ? (RS() - 0.5) * 9 / wide : 0), 0.97 + (RS() - 0.4) * 0.1); lay('stone' + land, () => stonePool(land, 1, 'lump', { cap: 48, shadow: false }), x, yy, hS(x, yy) - s * 0.12, RS() * 6.283, s); }
        if (land !== 'dwarf') for (let j = 0; j < 2; j++) { const [x, yy] = rimAt(a0 + (RS() - 0.5) * 34 / wide, 0.985 + RS() * 0.07); grow('pebbles', 0, x, yy, hS(x, yy) - 0.05, RS() * 6.283, 0.7 + RS() * 0.6); }
        if (land === 'human' || land === 'elf') for (let j = 0; j < 3; j++) { const [x, yy] = rimAt(a0 + (RS() - 0.5) * 26 / wide, 1.03 + RS() * 0.1); put((land === 'elf' ? 'elf' : 'hum') + ':fern-0', x, yy, hS(x, yy) - 0.1, RS() * 6.283, 0.55 + RS() * 0.4); }
      }
      if (land !== 'dwarf') for (let i = 0, n = Math.round(wide / 4.5); i < n; i++) { const a0 = flat(RS, 2, 1); for (let j = 0; j < 2; j++) { const [x, yy] = rimAt(a0 + (RS() - 0.5) * 9 / wide, 0.8 + RS() * 0.25); grow('pebbles', 0, x, yy, hS(x, yy) - 0.06, RS() * 6.283, 0.5 + RS() * RS() * 0.9); } } // gravel in drifts where the shore is flat, most of it under the water
      if (!p.dry && Math.min(p.rx, p.ry) > 16) { // dead wood: a tree the bank has let go lies out into the water, on a wide pond a broken trunk still stands in it
        const top = waterY(p, pv.q), hue = land === 'elf' ? [0.86, 1, 0.78, 0] : land === 'dwarf' ? [1.05, 1.08, 1.14, 0] : land === 'orc' ? [0.78, 0.68, 0.6, 0.25] : [1, 1, 1, 0], logs = 1 + (wide > 46 ? 1 : 0);
        for (let i = 0; i < logs; i++) { const a = flat(RS, 3, -1), [x, yy] = rimAt(a, 0.99), [x1, y1] = rimAt(a + (RS() - 0.5) * 0.7, 0.4); grow('deadwood', 0, x, yy, Math.max(top, hS(x, yy) - 1.2), Math.atan2(yy - y1, x1 - x), 0.8 + RS() * 0.35, hue); }
        if (wide > 27) { const a = RS() * 6.283, [x, yy] = rimAt(a, 0.62 + RS() * 0.12); grow('deadwood', 1, x, yy, top, RS() * 6.283, 0.8 + RS() * 0.4, hue); }
        hits.forEach((h, i) => { if (i < 24 && h[2] > 9 && pondQ(p, h[0], h[1]) < 1.15) { const [x, yy] = rimAt(Math.atan2(h[1] - p.y, h[0] - p.x) - p.rot, 0.35 + (i % 4) * 0.13); if (!drifts.some(q => Math.hypot(q[0] - x, q[1] - yy) < 13)) { drifts.push([x, yy]); drift(x, yy, top - 0.05, i * 2.4, 0.75 + (i % 3) * 0.12, hue); } } }); // (what the shells have thrown into it floats there: planks, a beam, a keg)
      }
      if (land === 'human' || land === 'elf') for (let a = 0, i = 0; a < 6.28; i++) { // where the shore drops off it is a cut bank, and the turf hangs over the water
        const [x, yy] = rimAt(a, 1.004), [x1, y1] = rimAt(a + 0.02, 1.004), l = Math.hypot(x1 - x, y1 - yy) || 1, k = shoreN(p, a), h = Math.abs(Math.sin(i * 12.9898 + pv.i * 7.1) * 43758.5453) % 1; a += 0.02 / l * 8.4;
        if (k < -0.12 && h > 0.84) { // here and there bushes lean over it and stand in the water upside down
          const name = land === 'elf' ? 'elf:bush-' : 'hum:bush-'; for (let j = 0; j < 2; j++) { const q = (h * 97 + j * 0.381) % 1, [bx, by] = rimAt(a + (j - 0.5) * 8 / wide, 1.03 + q * 0.03), b = 0.74 + q * 0.2; lay(name + j % 2, () => { const m = bioModel(name + j % 2); return m && new Pool(grp, bioGeometry(m), bioMaterial(m), { cap: 64 }); }, bx, by, hS(bx, by) - 0.3, q * 6.283, j ? 1.45 + q * 0.4 : 1 + q * 0.4, [b, b * 1.02, b * 0.94, 0]); }
        }
        if (k < -0.24 && h > 0.2) grow('sod', i % 2, x, yy, waterY(p, 1), Math.atan2(x - x1, yy - y1) + (h - 0.5) * 0.3, 0.8 + h * 0.35, land === 'elf' ? [0.66, 0.86, 0.68, 0] : [0.78, 0.8, 0.78, 0]);
      }
      if (land === 'human' || land === 'elf') for (let a = RS() * 0.2; a < 6.28; a += (2.2 + RS() * 4.5) / wide) { // where the shore drops off the turf comes right down to the water: tussocks lean over it, close together
        if (RS() < 0.4 + shoreN(p, a) * 0.8) continue; const [x, yy] = rimAt(a, 1.045 + RS() * 0.09); grow('sedge', 0, x, yy, hS(x, yy) - 0.1, RS() * 6.283, 0.55 + RS() * 0.55, RS() < 0.3 ? [1.25, 1.05, 0.8, 0] : [0.9, 0.95, 0.85, 0]);
      }
      for (let i = 0, n = Math.round(wide / 7); i < n; i++) { // stones washed out of the bank, and sedge: tufts of it stand along the top of the bank and lean over the water, thick in one place, none in the next (they stay as well)
        const a0 = flat(RS, 2, RS() < 0.5 ? 1 : -1), here = 0.5 + 0.5 * Math.sin(a0 * 3 + p.n1 * 4); if (land !== 'dwarf' && i % 2) { const [x, yy] = rimAt(a0, 0.97 + RS() * 0.1); grow('pebbles', 0, x, yy, hS(x, yy) - 0.08, RS() * 6.283, 0.55 + RS() * 0.75); }
        if (land !== 'dwarf' && RS() < 0.35 + here * 0.65) for (let j = 0, m = 1 + ((RS() * 3) | 0); j < m; j++) { const [x, yy] = rimAt(a0 + (RS() - 0.5) * 12 / wide, 1.02 + RS() * 0.13); grow(land === 'orc' ? 'straw' : 'sedge', 0, x, yy, hS(x, yy) - 0.15, RS() * 6.283, 0.65 + RS() * 0.6); }
      }
      if ((land === 'human' || land === 'elf') && !p.dry && (p.stage ?? 4) >= 4 && pv.t >= 1) {
        const elf = land === 'elf', y = waterY(p, 1), size = Math.sqrt(p.rx * p.ry), shoreAt = (a, q) => at(a, q * wobV(p, a));
        for (let i = 0, n = Math.max(2, Math.round(size / (elf ? 24 : 16))); i < n; i++) { // reeds in thick stands where the bed is flat, tall in the middle, a few strays beside them, their feet in the water
          const a0 = flat(R, 3, 1), m = 5 + ((R() * 5) | 0);
          for (let j = 0; j < m; j++) { const u = (R() + R() - 1) * (j ? 1 : 0), [x, yy] = shoreAt(a0 + u * 11 / size, 0.89 + R() * 0.15); grow('reeds', (R() * 3) | 0, x, yy, Math.max(hS(x, yy), y - 1.4), R() * 6.283, (1.18 - Math.abs(u) * 0.6) * (0.85 + R() * 0.25)); }
        }
        for (let i = 0, n = Math.round(size / (elf ? 13 : 24)); i < n; i++) { // rafts of lilies in the still water near it
          const a0 = R() * 6.283, q0 = 0.62 + R() * 0.2, m = 2 + ((R() * 3) | 0);
          for (let j = 0; j < m; j++) { const [x, yy] = shoreAt(a0 + (R() - 0.5) * 22 / size, q0 + (R() - 0.5) * 0.16); const v = (R() * 4) | 0; grow(R() < (elf ? 0.6 : 0.3) ? 'bloom' : 'lily', v, x, yy, y + 0.08, R() * 6.283, 0.8 + R() * 0.5); }
        }
      }
      else if (land === 'human' || land === 'elf') for (let i = 0, n = Math.max(2, Math.round(wide / 13)); i < n; i++) { // (the heat has left scorched stubble of them along the old shore)
        const a0 = flat(R, 3, 1), m = 3 + ((R() * 4) | 0); for (let j = 0; j < m; j++) { const [x, yy] = rimAt(a0 + (R() + R() - 1) * 12 / wide, 0.9 + R() * 0.15); grow('reeds', (R() * 3) | 0, x, yy, hS(x, yy) + 0.2, R() * 6.283, 0.34 + R() * 0.34, [0.8, 0.62, 0.42, 0.25 + R() * 0.4]); }
      }
      if (land === 'dwarf' && !p.dry && (p.stage ?? 4) >= 4 && pv.t >= 1) {
        const n = clamp(Math.round(p.rx * p.ry / 420), 2, 8), y = waterY(p, pv.q) + 0.04;
        const a0 = R() * 6.283; for (let i = 0; i < n; i++) { const [x, yy] = at(i % 3 ? a0 + (R() - 0.5) * 1.1 : R() * 6.283, 0.42 + R() * 0.45), v = (R() * FLOES) | 0; lay('floe' + v, () => new Pool(grp, floeGeometry(v), still, { cap: 48, shadow: false }), x, yy, y, R() * 6.283, 2 + R() * R() * 5.5); } // (the wind drives most of them together)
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
  // foliage.js builds them, woods.js says which stands where; the sim's own places, sizes and turns (t.x, t.y, t.s, t.rot) stay
  let treeP = new Map(); // the pools the trees of this map are drawn from
  // the trees and plants: a pool of which no copy is in the picture is not drawn. Each has a box round all of its copies, with room
  // for their crowns and shadows
  const farWoods = new Map();
  const treePool = (k) => { let p = treeP.get(k); if (!p) { treeP.set(k, p = bioPool(k)); p.begin(); } return p; };
  const sameField = () => W.map && W.size === S.W + '/' + S.H; // (a match on a map of another size may have begun since the last picture: build() will do all of this for it)
  BIO.onReady.push(() => { if (sameField() && W.map.lands) { buildHouses(W.map); buildStatic(W.map); pondDecoSig = ''; if (W.decorK >= 0) buildDecor(W.map, W.decorK); } });
  BLD.onReady.push(() => { if (sameField()) { buildHouses(W.map); buildStatic(W.map); if (W.decorK >= 0) buildDecor(W.map, W.decorK); } });
  function buildTrees(map) {
    pools.begin(); pools.end(); // (the last match's lands: their trees are not among this one's, so nothing else would empty them)
    treeP = new Map(); trees = plantTrees(map.trees, t => landOf(map, t.x, t.y), wintry(map)); treeActive = true;
  }
  // how a tree leans by the small angles (tx, ty) on the field, as Pool.put's fall and pitch, turned by yaw as it is
  const lean = (yaw, [tx, ty]) => { const c = Math.cos(yaw), s = Math.sin(yaw); return [(tx * s + ty * c) / (Math.PI / 2), -(tx * c - ty * s)]; };
  function drawTrees(s) {
    const now = s ? s.t : 0; let active = false;
    for (const p of treeP.values()) p.begin();
    snags = [];
    for (const tv of trees) {
      if (LOST.has(tv.t)) continue;
      const t = tv.t, x = X(t.x), z = Z(t.y), y = hS(t.x, t.y) - 0.4, tn = tv.tint, sz = t.s * tv.size, rot = t.rot || 0, [lf, lp] = lean(rot, tv.lean);
      if (t.alive) {
        let ch = tv.sc || 0; if (t.fire != null) { ch = Math.max(ch, Math.min(0.8, (now - t.fire) / BURN_T)); active = true; }
        if (tv.hit > 1.5 && t.fire == null) { treePool(tv.snag).put(x, y, z, rot, sz, 0, 0, 0, 1, 1, 1, 0, 0, lf, 0.55, 1e5 * tv.tall, lp); continue; } // (stripped by blast after blast: a bare pole stands where the sim still has its tree)
        treePool(tv.key).put(x, y, z, rot, sz, t.fire || 0, 1, tv.snow, tn[0], tn[1], tn[2], 0, 7, lf, ch, 1e5 * tv.tall, lp); // (7: lower while they fight round it, rig.js)
      } else if (t.how === 'burn' && !tv.top) { // burnt out: the bare black tree left standing (until a blast or a vehicle knocks it down)
        treePool(tv.snag).put(x, y, z, rot, sz, t.downT || 0, 0, 0, 1, 1, 1, 0, 0, lf, 0.78, 1e5 * tv.tall, lp);
        snags.push(tv);
      } else {
        const t0 = tv.top ? tv.top.t : (t.downT || 0), fa = tv.top ? tv.top.a : (t.fallA || 0), u = clamp((now - t0) / (tv.top ? 1.4 : 1.1), 0, 1); if (u < 1) active = true;
        // it falls towards fa over its own front or back, whichever is nearer, turning that way while it still stands almost upright
        let d = Math.PI / 2 - fa - rot; d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2; const back = Math.abs(d) > Math.PI / 2 ? -1 : 1; if (back < 0) d -= Math.sign(d) * Math.PI;
        const burnt = t.how === 'burn', crush = t.how === 'crush', k = burnt || tv.hit > 1.5 ? tv.snag : tv.key, D = plantModel(k).d, reach = 0.6 * D.top * sz, up = Math.atan2(hS(t.x + Math.cos(fa) * reach, t.y + Math.sin(fa) * reach) - y - 0.4, reach) / (Math.PI / 2);
        // (it comes to rest on its crown and along the slope; one that a tank drove over is pressed into the ground)
        const over = clamp((crush ? 0.5 + D.rest / 2 : D.rest) - up, 0.6, 1.25), fall = u * u * over * back + lf * (1 - u), yaw = rot + d * sstep(u / 0.5);
        treePool(k).put(x, y + (crush ? -0.4 : 1.5 * t.s) * u, z, yaw, sz * (crush ? 0.9 : 1), burnt ? t.downT || 0 : 0, burnt ? 0 : 1, burnt ? 0 : tv.snow, burnt ? 1 : tn[0], burnt ? 1 : tn[1], burnt ? 1 : tn[2], 0, 0, fall, burnt ? 0.78 : t.how === 'blast' ? Math.max(0.35, tv.sc || 0) : Math.max(0.1, tv.sc || 0), 1e5, lp * (1 - u));
        if (!crush) treePool(tv.stump).put(x, y, z, rot, t.s, burnt ? t.downT || 0 : 0, 0, 0, 1, 1, 1, 0, 0, 0, burnt ? 0.8 : 0, 1e5);
      }
    }
    for (const p of treeP.values()) p.end();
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
        if (t.alive) {
          tv.sc = Math.min(0.62, Math.max(tv.sc || 0, (e.burn ? 0.4 : 0.18) + 0.4 * k * f)); treeActive = true; const had = tv.hit || 0; tv.hit = had + k * f; // (what is left of its crown flies off at once)
          if (had <= 1.5 && tv.hit > 1.5 && ctx.fx && seen(t.x, t.y)) ctx.fx.chunks(X(t.x), hS(t.x, t.y) + 14 * t.s, Z(t.y), 10, 26, ['#4c4a2c', '#3c4326', '#5c4231'], { size: 0.5, thin: 0.3, life: 0.9 });
        }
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
      // (it runs from bough to bough, and what it tears off drifts away on the wind)
      const y = hS(t.x, t.y) + 12 * t.s, a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * 8 * t.s, k = 1 - d / (12 * t.s); ctx.fx.fire(X(t.x) + Math.cos(a) * d, y + rnd(-3, 8 * k) * t.s, Z(t.y) + Math.sin(a) * d, dt * 11, 1.15); if (Math.random() < dt * 3) ctx.fx.smoke(X(t.x) + rnd(-3, 3), y + 10 * t.s, Z(t.y) + rnd(-3, 3), 1.3, 0.55); if (Math.random() < dt * 0.9) ctx.fx.embers(X(t.x), y + 6 * t.s, Z(t.y), 3, 16, '#ff9a4a', 0.9);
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
  // how much a house's model is stretched to its footprint and height
  function houseScale(h, hm) { const d = hm.mdl.d, s = Math.min(h.w / d.size[0], h.d / d.size[1]) * 1.04; return [Math.min(h.w / d.size[0] * 1.04, s * 1.22), Math.max(s, Math.min(hm.tgt / d.top, s * 1.3)), Math.min(h.d / d.size[1] * 1.04, s * 1.22)]; }
  function rtsHouse(hv, hm, k) {
    const h = hv.h, d = hm.mdl.d, sc = houseScale(h, hm), [sx, sy, sz] = sc;
    const W2 = d.size[0] * sx / 2, D2 = d.size[1] * sz / 2, kp = new Kit(h.id * 7 + 3);
    if (hv.land === 'human' && !hm.bio && !hv.snow) { // (people's houses are laid with scans of real roofs and walls: shells.js, walls.js)
      const raw = decode(hm.mdl), kind = h.roof % 3, look = { id: h.id, key: hm.mdl.key, roof: kind ? (kind === 1 && h.id % 2 ? 4 : kind) : /house0|barn0/.test(hm.mdl.key) ? 3 : 0 }, make = (part, more) => { const b = new Build(h.id * 7 + 3); if (more) more(b); shellOf(b, part, raw, d.split, sc, look); const g = b.geometry(); g.userData.stuff = d.stuff; g.userData.core = d.core; return g; };
      return { geo: make('b', b => footOf(b, W2 * 1.8 + 0.6, D2 * 1.8 + 0.6, hv.fd, h.id)), roof: k < 2 ? make('r') : null, top: d.top * sy, rts: true, scan: true, fire: [[0, d.top * sy * 0.55, 0], [W2 * 0.5, d.top * sy * 0.45, D2 * 0.3], [-W2 * 0.45, d.top * sy * 0.5, -D2 * 0.25]] };
    }
    stonePlinth(kp, W2 * 1.8, hv.fd + 0.6, D2 * 1.8, -hv.fd, HOUSE[h.style] ? HOUSE[h.style].sill : '#9c927f');
    const G = hm.bio ? bioGeometry : bldGeometry, geo = G(hm.mdl, kp.geometry(), { part: 'b', scale: sc }), roof = k < 2 ? G(hm.mdl, null, { part: 'r', scale: sc }) : null, top = d.top * sy;
    return { geo, roof, top, rts: true, bio: !!hm.bio, fire: [[0, top * 0.55, 0], [W2 * 0.5, top * 0.45, D2 * 0.3], [-W2 * 0.45, top * 0.5, -D2 * 0.25]] };
  }
  function housePool(hv, k, part) {
    const key = k + part;
    if (!hv.pools[key]) {
      const hm = k < 3 && houseModel(hv);
      if (hm) {
        if (!hv.models[k]) hv.models[k] = rtsHouse(hv, hm, k);
        const geo = part === 'r' ? hv.models[k].roof : hv.models[k].geo; if (!geo) return null;
        hv.pools[key] = new Pool(grp, geo, hm.bio ? bioMaterial(hm.mdl) : hv.snow ? snowMaterial(hm.mdl) : hv.models[k].scan ? houseMaterial() : bldMaterial(hm.mdl), { cap: 1 }); // (snow on the roofs in the dwarves' highlands)
        return hv.pools[key];
      }
      if (!hv.models[k]) hv.models[k] = houseGeometry(hv.h, k, hv.fd, k === 3 && bioOf(hv.land, [BIO_HOUSE[hv.h.style] || 'house-cottage'], 0) ? hv.land : null);
      const geo = part === 'r' ? hv.models[k].roof : hv.models[k].geo; if (!geo) return null;
      hv.pools[key] = new Pool(grp, geo, k === 3 ? rough : still, { cap: 1 });
    }
    return hv.pools[key];
  }
  const stageOf = h => !h.alive ? 3 : h.hp > h.maxHp * 0.66 ? 0 : h.hp > h.maxHp * 0.33 ? 1 : 2;
  function drawHouses(s, o, dt) {
    const occ = new Set(), WORN = [[1, 1, 1], [1.5, 1.02, 0.74], [0.74, 0.8, 0.76], [1.22, 1.14, 0.8]], LIME = [[1, 1, 1], [1, 0.9, 0.72], [0.94, 0.86, 0.79], [0.95, 0.96, 0.84]]; // (WORN, LIME: the shades of the other lands' roofs and walls, no two neighbours alike; snow on a roof stays white)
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
      bp.put(x, hv.y, z, yaw, 1, 0, M0.bio ? 1 : 0, hv.snow, ...(M0.bio ? LIME[h.id % 4] : rc), 0, 0, 0, M0.rts && k === 2 ? Math.max(ch, 0.35) : ch, M0.rts && k === 2 ? M0.top * 0.5 : 1e5);
      if (k === 0 || (k === 1 && M0.rts)) {
        const want = h.alive && occ.has(h.id) ? 1 : 0; hv.roofOff += (want - hv.roofOff) * Math.min(1, dt * 6);
        const rp = housePool(hv, k, 'r'); if (rp && hv.roofOff < 0.98) rp.put(x, hv.y + hv.roofOff * 26, z, yaw, 1, 0, M0.bio ? 1 : 0, hv.snow, ...(M0.bio ? WORN[hv.land === 'dwarf' ? 0 : h.id % 4] : rc), 0, 0, 0, k === 1 ? Math.max(ch, 0.4) : ch, 1e5);
      }
      if (hv.fall) { // the old shell sinks into the rubble
        const f = hv.fall; f.t += dt; const u = Math.min(1, f.t / 0.95), M_ = hv.models[f.k] || {};
        housePool(hv, f.k, 'b').put(x, hv.y - u * u * 12, z, yaw, 1, 0, 0, hv.snow, rc[0], rc[1], rc[2], 0, 0, f.tilt * u, ch, (M_.top || 20) * (M_.rts && f.k === 2 ? 0.5 : 1) * (1 - u * u * 0.9));
        if (u >= 1) hv.fall = null; else farmland.house(h.id, hv.y - u * u * 12, 0, false, ch, (M_.top || 20) * (M_.rts && f.k === 2 ? 0.5 : 1) * (1 - u * u * 0.9));
      } else farmland.house(h.id, hv.y, hv.roofOff * 26, k < 2 && hv.roofOff < 0.98, k === 1 || k === 2 ? Math.max(ch, 0.35) : ch, k === 3 || !M0.rts ? 0 : k === 2 ? M0.top * 0.5 : 1e5);
      for (const p of Object.values(hv.pools)) p.end();
      // fire and smoke
      if (ctx.fx && dt && seen(h.x, h.y)) {
        const M_ = hv.models[k] || { fire: [[0, 10, 0]] }, spot = () => { const p = M_.fire[(Math.random() * M_.fire.length) | 0], c = Math.cos(yaw), sn = Math.sin(yaw); return [x + p[0] * c + p[2] * sn, hv.y + p[1], z + p[2] * c - p[0] * sn]; };
        if (h.alive && h.fire != null) ctx.fx.roof(hv.burns || (hv.burns = {}), dt, x, hv.y, z, yaw, M_, (simT - h.fire) / HOUSE_BURN);
        else if (burnt && Math.random() < dt * 1.2) { const p = spot(); ctx.fx.smoke(p[0], p[1] + 2, p[2], 1.4, 0.35); }
        else if (k === 0 && hv.roofOff < 0.1) for (const f of farmland.flues(h.id)) if (Math.random() < (o.fxDt || 0) * 0.9) ctx.fx.chimney(f[0], hv.y + f[1], f[2], 0.62); // (someone is at home: thin smoke from the chimney)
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

  // ---------------------------------------------------------------- boulders: whole, or cracked into a heap of rubble (terrain.js breakRock)
  // (each land's own, cut from the same stone as its mountains: stone.js)
  let stoneMat = null;
  const stones = []; // (every pool of them: when the real ones are in, stone.js stoneScans, each gets its new form)
  const stonePool = (land, v, kind, o = { cap: 32 }, mat = null) => { const p = new Pool(grp, boulderGeometry(land, v, kind), mat || stoneMat || (stoneMat = poolStone({ noise, detail, high: sward.high, grid: pits.grid, from: new THREE.Vector2(S.W / 2, S.MID + MARGIN), cell: GD })), o); p.stone = [land, v, kind]; stones.push(p); return p; };
  whenScanned(async pause => {
    const made = new Map(); for (let i = 0; i < stones.length; i++) { const p = stones[i]; if (p.mesh.parent) { const g = boulderGeometry(...p.stone, true); g.computeBoundingSphere(); made.set(p, g); await pause(); } }
    return () => { for (const p of stones) if (p.mesh.parent) { const g = made.get(p) || boulderGeometry(...p.stone, true); if (!g.boundingSphere) g.computeBoundingSphere(); p.src = g; p.top = g.userData.top; p.tris = g.userData.tris; p.R = (g.boundingSphere.center.length() + g.boundingSphere.radius) * 1.15 + 2; p._alloc(p.cap); p.dirty = true; p.end(); } };
  });
  const soil = createSoil({ grp, X, Z, hG, lift: pits.lift, stones: stonePool, ctx: { noise, detail }, ground: (x, y) => groundColor(W.map, x, y, hG(x, y), false) }); // (clods, stones and sods round the craters)
  // puts one down as the ground lies under all of it (its up is the ground's), a little sunk into it; its tint is the ground's colour, for the earth round it
  function layRock(map, p, x, y, sink, yaw, s, turn = 0, char = 0) {
    const d = s * 1.15, x0 = hG(x - d, y), x1 = hG(x + d, y), y0 = hG(x, y - d), y1 = hG(x, y + d), h = Math.min(hG(x, y), (x0 + x1 + y0 + y1) / 4, Math.min(x0, x1, y0, y1) + s * 0.3), gx = (x1 - x0) / (2 * d), gy = (y1 - y0) / (2 * d);
    const l = Math.hypot(gx, 1, gy), c = Math.cos(yaw), n = Math.sin(yaw), nx = (-gx * c + gy * n) / l, nz = (-gx * n - gy * c) / l; // (the ground's normal, seen in the copy's own frame)
    const pit = W.marks.some(m => m.k === 'crater' && m.s != null && !(m.g > 0.6) && Math.hypot(m.x - x, m.y - y) < m.r * 0.9 + s * 1.2); // (a shell has thrown up the earth round it)
    return p.put(X(x), h - sink, Z(y), yaw, s, 0, 0, 0, ...(pit ? PIT_EARTH[landOf(map, x, y)] : groundColor(map, x, y, h, false)), 0, 0, clamp(nz, -0.6, 0.6) / 1.5708 + turn, char, 1e5, clamp(-nx, -0.6, 0.6));
  }
  function drawRocks(map) {
    if (!rockP) rockP = {};
    const rp = (land, v, kind) => { const k = land + v + (kind || ''); if (!rockP[k]) { rockP[k] = stonePool(land, v, kind); rockP[k].begin(); } return rockP[k]; };
    for (const p of Object.values(rockP)) p.begin();
    map.rocks.forEach((r, i) => {
      const land = wild(map, r.x, r.y);
      if (!r.broken) { layRock(map, rp(land, (hash01(i * 31 + 7) * 3) | 0), r.x, r.y, r.r * 0.04, r.rot % 6.283, r.r * 1.05); return; }
      const RB = rng(i * 977 + 13);
      for (let j = 0; j < 6; j++) { // the pieces, slumped round where it stood
        const a = j / 5 * 6.283 + RB() * 0.9, d = j ? r.r * (0.35 + RB() * 0.45) : 0, px = r.x + Math.cos(a) * d, py = r.y + Math.sin(a) * d;
        layRock(map, rp(land, j % 3, 'piece'), px, py, r.r * 0.04, RB() * 6.283, r.r * (j ? 0.26 + RB() * 0.18 : 0.44), j ? (RB() - 0.5) * 0.3 : 0, 0.12);
      }
    });
    for (const p of Object.values(rockP)) p.end();
  }

  // ---------------------------------------------------------------- the steep mountains (mountains.js) and what grows and lies on them
  const mountains = createMountains(grp, { noise, detail, X, Z });
  // whose rock a mountain is of: its land's, every part by where it stands. The ridges between two bases of a side lie on the border: each is of one kind from end to end, one neighbour's or the other's
  const rockOf = (map, m, x, y) => {
    if (S.BASES > 2 && !m.center) for (let k = 0; k + 1 < S.BASES; k++) { const b = TR.borderAt(map, k); if (Math.abs(m.y - b) < 12) return wild(map, m.x, b + (hash01((map.seed | 0) * 7 + k) < 0.5 ? -60 : 60)); }
    return wild(map, x, y);
  };
  let farStacks = [];
  function buildMountains(map) {
    const list = []; farStacks = [];
    for (const m of map.mtns || []) if (m.steep) m.parts.forEach((p, i) => list.push({ p, sh: shapeAt(m, p), hG, seed: (map.seed || 1) * 977 + m.id * 131 + i * 17 + 3, land: rockOf(map, m, p.x, p.y), root: m.parts[0], sibs: m.parts.filter(o => o !== p).map(o => ({ p: o, sh: shapeAt(m, o) })) }));
    if (map.roll) { // more of them past the edge of the map (only to look at), lower the closer, so none stands in the camera's way
      const R = rng(map.seed * 401 + 9), fH = (x, y) => farH(map, x, y);
      for (let i = 0, n = 0; i < 260 && n < 30; i++) {
        const x = -900 + R() * (S.W + 1800), y = R() < 0.6 ? -MARGIN - 90 - R() * 900 : S.H + MARGIN + 90 + R() * 700, r = 26 + 62 * R() * R() + R() * 14;
        const d = Math.hypot(Math.max(0, -x, x - S.W), Math.max(0, -MARGIN - y, y - S.H - MARGIN)) - r; if (d < 70 || (map.sea && [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([a, b]) => farSea(map, x + a, y + b) > 0)) || farStacks.some(o => Math.hypot(o.x - x, o.y - y) < (o.rx + r) * 1.15 + 20)) continue;
        const H = Math.min(34 + r * 0.7, d * 0.42), land = map.lands ? wild(map, clamp(x, 1, S.W - 1), clamp(y, 1, S.H - 1)) : 'human'; if (H < 24) continue;
        const main = { x, y, rx: r, ry: r * (0.7 + R() * 0.3), rot: R() * 3.14, n1: R() * 6.28, n2: R() * 6.28 }, parts = [[main, H]];
        for (let c = R() < 0.6 ? 1 + (R() * 2 | 0) : 0; c > 0; c--) { const a = R() * 6.28, q = r * (0.42 + R() * 0.3), e = r * 0.75 + q * 0.4; parts.push([{ x: x + Math.cos(a) * e, y: y + Math.sin(a) * e, rx: q, ry: q * (0.75 + R() * 0.25), rot: R() * 3.14, n1: R() * 6.28, n2: R() * 6.28 }, H * (0.45 + R() * 0.35)]); }
        farStacks.push(main); n++;
        const all = parts.map(([p, h]) => ({ p, sh: shapeOf(p, h, p === main && r > 44) }));
        for (const o of all) list.push({ ...o, hG: fH, seed: (R() * 1e6) | 0, land, root: main, sibs: all.filter(q => q !== o), far: true });
      }
    }
    const inLane = (x, y) => x >= 0 && x <= S.W && y >= -MARGIN && y <= S.H + MARGIN;
    mountains.build(list, NZ ? (a, b) => NZ.mottle.GetNoise(a * 64, b * 64) : () => 0, (x, y) => inLane(x, y) ? groundColor(map, x, y, hG(x, y), false) : groundColor(map, x, y, farH(map, x, y), false, true));
  }
  let dressPools = {};
  const TOPS = { human: [0.55, 'pine', 'leaf'], elf: [0.8, 'leaf', 'old'], dwarf: [0.4, 'pine', 'pine'], orc: [0.22, 'leaf', 'old'] }; // [how many, kinds]
  function dress(map, m) { // small trees on the flat tops, boulders broken off the cliffs at their feet
    const R = rng(m.id * 131 + 7), land = rockOf(map, m, m.x, m.y), tops = TOPS[land];
    let no = 0; // (each one's number on its mountain: wreckables.js knows it by that)
    const put = (key, make, a, wreck) => {
      const p = dressPools[key] || (dressPools[key] = make()); if (!p.n && !p.open) { p.begin(); p.open = true; } p.put(...a);
      const [x, y, s] = wreck, tree = key[0] === 't' || key.includes('tree'), r = tree ? 3 * s : 1.1 * s;
      wrecks.add('mtn' + m.id + ':' + no, tree ? KINDS.tree : KINDS.rock, p, p.n - 1, x, y, 0, r, r, p.top, { scale: s, hp: tree ? KINDS.tree.hp : clamp(70 * s * s, 90, 1200), tint: tree ? STONE_TINT[land] : mixA(STONE[land].rock[0], STONE[land].rock[1], 0.75) }); // (its rubble in its own stone)
    };
    for (const p of m.parts) {
      const at = (q, a) => { const k = q * wobV(p, a), lx = Math.cos(a) * k * p.rx, ly = Math.sin(a) * k * p.ry, c = Math.cos(p.rot), s = Math.sin(p.rot); return [p.x + lx * c - ly * s, p.y + lx * s + ly * c]; };
      const sh = shapeAt(m, p), gc = hG(p.x, p.y), area = p.rx * p.ry * 3.14, covered = (x, y) => m.parts.some(o => o !== p && TR.blobQ(o, x, y) < 0.95 && hG(o.x, o.y) + seat(o, shapeAt(m, o), x, y) > gc + seat(p, sh, x, y));
      for (let i = 0, n = Math.round(area / 330 * tops[0]); i < n; i++) {
        const [x, y] = at(Math.sqrt(R()) * 0.62, R() * 6.283), kind = tops[1 + (R() < 0.4 ? 1 : 0)], _v = R(), h = R(), s = 0.44 + R() * 0.32, top = gc + seat(p, sh, x, y) + 0.8; if (covered(x, y) || atStep(p, sh, x, y)) continue;
        const bk = bioOf(land, BIO_TREE[land][kind], h), mdl = bioModel(bk); no++; // (its land's own trees)
        put('b:' + bk, () => new Pool(grp, bioGeometry(mdl), bioMaterial(mdl), { cap: 32 }), [X(x), top - 0.3, Z(y), R() * 6.283, s, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1e5], [x, y, s]);
      }
      for (let i = 0, n = Math.round((p.rx + p.ry) / 5); i < n; i++) {
        const huge = i % 4 === 1 && Math.min(p.rx, p.ry) > 18, s = huge ? 5 + R() * 4.5 : 1.5 + R() * R() * 4.6, [x, y] = at(huge ? 1 - s * 0.6 / Math.min(p.rx, p.ry) : 0.97 + R() * 0.1, R() * 6.283), v = (R() * 3) | 0; if (covered(x, y) || m.parts.some(o => o !== p && TR.blobQ(o, x, y) < 0.96)) continue; no++; // (huge: blocks that came down and lean on the wall, inside its outline)
        put('r:' + land + v, () => stonePool(land, v, 'lump', { cap: 32, shadow: false }), [X(x), hG(x, y) - s * 0.05, Z(y), R() * 6.283, s, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1e5], [x, y, s]);
        cragN++;
      }
    }
  }

  // ---------------------------------------------------------------- what stands still: boulders, crags, ruins, crops, props
  // what the explosions break that the sim does not know of (wreckables.js); stone debris in each land's own stone
  const wrecks = createWreckables({ grp, mat: rough, X, Z, hS: (x, y) => hS(x, y), cell: TR.CELL, seen: (x, y) => seen(x, y), fx: () => ctx.fx });
  const relics = createRelics({ grp, mat: rough, X, Z, S, wrecks: () => wrecks, tread: (x, y, r, a) => turf.tread(x, y, r, a) });
  const YARD_TREES = { human: ['hum:tree-linden-0', 'hum:tree-birch-0', 'hum:tree-poplar-0', 'hum:tree-oak-0'], elf: ['elf:tree-moonoak-0', 'elf:tree-spire-0', 'elf:tree-blossom-0'], dwarf: ['dwf:tree-snowfir-0', 'dwf:tree-frostbirch-0', 'dwf:tree-snowfir-1'], orc: ['orc:tree-withered-0', 'orc:tree-rustoak-1', 'orc:tree-claw-0'] };
  const yards = createYards({ grp, S, X, Z, noise, detail, hS: (x, y) => x < 0 || x > S.W || y < -MARGIN || y > S.H + MARGIN ? farH(W.map, x, y) : hS(x, y), seen: (x, y) => seen(x, y), fx: () => ctx.fx, map: () => W.real || W.map,
    leafy: B => YARD_TREES[wild(W.map, B.side ? S.W - S.HQ_X : S.HQ_X, S.LANE_MID + B.oy)] });
  const wreckRuin = (i, r, p, land) => wrecks.add('ruin' + i, KINDS.ruin, p, p.n - 1, r.x, r.y, r.rot, r.w * 0.42, r.d * 0.42, p.top, { tint: STONE_TINT[land] });
  const wreckProp = (id, key, p, m, x, y, yaw, sc, land) => wrecks.add(id, kindOf(key), p, p.n - 1, x, y, -yaw, m ? m.d.size[0] * sc * 0.45 : 4.5, m ? m.d.size[1] * sc * 0.45 : 3.5, m ? m.d.top : p.top, { scale: sc, tint: STONE_TINT[land] });
  const STONE_TINT = { human: col('#a89e88'), elf: col('#b9b7a6'), dwarf: col('#8b9096'), orc: col('#8a5f45') };
  // fields with their crops, hedges, walls and fences, what stands about in the villages, the ways between the houses
  const farmland = createFarmland({ grp, S, TR, X, Z, hG, hS: (x, y) => hS(x, y), landOf: (m, x, y) => landOf(m, x, y), cold: m => wintry(m), wrecks, tint: STONE_TINT, noise, detail, GD, MARGIN, fx: () => ctx.fx,
    house(h) { const hv = houses.find(q => q.h === h), hm = hv && houseModel(hv), sc = hm && houseScale(h, hm); return hm ? { key: hm.mdl.key, raw: decode(hm.mdl), split: hm.mdl.d.split, size: hm.mdl.d.size, sc, y: hv.y } : null; },
    prop(land, key) { const k = bioOf(land, [key], 0), m = k && bioModel(k); return m ? { key: k, w: m.d.size[0], d: m.d.size[1] } : null; }, yardKeys: land => BIO_YARD[land] || [], hasRuin: land => !!bioOf(land, ['ruin'], 0) });
  function buildStatic(map) {
    if (staticPool) { for (const p of staticPool) p.dispose(); }
    staticPool = []; wrecks.begin(map);
    const one = (geo, x = 0, y = 0, z = 0, yaw = 0) => { const p = new Pool(grp, geo, still, { cap: 1 }); p.begin(); p.still(x, y, z, yaw); p.end(); staticPool.push(p); return p; };
    // boulders (their own pools: drawRocks redraws them when one cracks)
    if (rockP) for (const p of Object.values(rockP)) p.dispose(); rockP = null;
    drawRocks(map);
    // crags on the mountains' cliffs: big lumps of the same rock, so mountains read low-poly
    const crags = {};
    cragN = 0; dressPools = {};
    for (const m of map.mtns || []) {
      if (m.steep) { dress(map, m); continue; }
      const R = rng(m.id * 131 + 7), n = Math.round((m.bx1 - m.bx0) * (m.by1 - m.by0) / 900), mland = landOf(map, m.x, m.y);
      for (let i = 0; i < n; i++) {
        const x = m.bx0 + R() * (m.bx1 - m.bx0), y = m.by0 + R() * (m.by1 - m.by0), q = TR.mtnQ(m, x, y); if (q > 1.05 || q < 0.15) continue;
        const s = (q > 0.8 ? 5 + R() * 6 : 8 + R() * 10) * (0.7 + 0.5 * (1 - q));
        const k = mland + i % 3, p = crags[k] || (crags[k] = stonePool(mland, i % 3, 'lump', { cap: 64 })); if (!p.n) p.begin(); p.still(X(x), hS(x, y) - s * 0.15, Z(y), R() * 6.283, s); cragN++; // (big lumps of its land's stone)
      }
    }
    for (const p of Object.values(crags)) { p.end(); staticPool.push(p); }
    for (const p of Object.values(dressPools)) { p.end(); staticPool.push(p); }
    // ruins: farmland.js builds Humanity's (and any whose model is not in yet); the other lands have models of their own, sized to the ruin
    const bioR = {}; for (const [i, r] of map.ruins.entries()) {
      const land = landOf(map, r.x, r.y), bk = land !== 'human' && bioOf(land, ['ruin'], 0); if (!bk) continue;
      const m = bioModel(bk), bp = bioR[bk] || (bioR[bk] = new Pool(grp, bioGeometry(m), bioMaterial(m), { cap: 16 })); if (!bp.n) bp.begin();
      bp.put(X(r.x), hS(r.x, r.y), Z(r.y), -r.rot, Math.min(r.w / m.d.size[0], r.d / m.d.size[1]) * 1.1, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1e5); wreckRuin(i, r, bp, land);
    }
    for (const p of Object.values(bioR)) { p.end(); staticPool.push(p); }
    farmland.build(map); // crops, field walls, lanes and yards
    // yard props: each land's own beside its houses (a totem, a sledge and a brazier, a hay cart), where farmland.js found room for them,
    // and the map's own (terrain.js)
    const propP = {}, snowy = (land, bk) => land === 'dwarf' && bk.startsWith('all:') ? 0.8 : 0, pool = (bk, bm) => propP[bk] || (propP[bk] = new Pool(grp, bioGeometry(bm), bioMaterial(bm), { cap: 32 })); // (snowed on in the highlands)
    for (const q of farmland.yard) { const bm = bioModel(q.key), p = pool(q.key, bm); if (!p.n) p.begin(); p.put(X(q.x), hS(q.x, q.y) - 0.1, Z(q.y), q.yaw, 1, 0, 0, snowy(q.land, q.key), 1, 1, 1, 0, 0, 0, 0, 1e5); wreckProp(q.id, q.key, p, bm, q.x, q.y, q.yaw, 1, q.land); }
    for (const [i, pr] of map.props.entries()) {
      if (farmland.drew(i)) continue;
      const land = map.lands ? landOf(map, pr.x, pr.y) : 'human', bk = map.lands && bioOf(land, (YARD_LAND[land] || {})[pr.kind] || YARD_AS[pr.kind], hash01(i * 53 + map.seed));
      if (bk) { const bm = bioModel(bk), p = pool(bk, bm); p.put(X(pr.x), hS(pr.x, pr.y) - 0.1, Z(pr.y), -pr.rot, 1, 0, 0, snowy(land, bk), 1, 1, 1, 0, 0, 0, 0, 1e5); wreckProp('prop' + i, bk, p, bm, pr.x, pr.y, -pr.rot, 1, land); continue; }
      const p = propP[pr.kind] || (propP[pr.kind] = new Pool(grp, propGeometry(pr.kind), still, { cap: 16 })); p.put(X(pr.x), hS(pr.x, pr.y), Z(pr.y), -pr.rot, 1, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1e5); wreckProp('prop' + i, pr.kind, p, null, pr.x, pr.y, -pr.rot, 1, land);
    }
    for (const p of Object.values(propP)) { p.end(); staticPool.push(p); }
    // old battles' leavings: on open ground, off the ways, the fields and the yards
    relics.build(map, (x, y) => hS(x, y), (x, y) => TR.typeAt(map, x, y) === TR.OPEN && !farmland.bare(x, y) && Math.hypot(...grad(x, y)) < 0.4 && !map.props.some(q => Math.hypot(q.x - x, q.y - y) < 16));
  }

  // ---------------------------------------------------------------- ground cover: what grows and lies under the trees and round the
  // woods, and the meadow's tufts and flowers (woods.js undergrowth), off the fields; thinned by the graphics level. One tuft and one
  // flat pad draw every grass, flower, litter and moss (foliage.js floorMaterial). A crater takes what grew in it; fire chars it.
  const inFarm = (map, x, y) => { for (const f of map.farms) { const c = Math.cos(f.rot), s = Math.sin(f.rot), dx = x - f.x, dy = y - f.y; if (Math.abs(dx * c + dy * s) < f.w / 2 + 3 && Math.abs(-dx * s + dy * c) < f.d / 2 + 3) return true; } return false; };
  function buildCover(map, k) {
    for (const p of Object.values(coverPools)) p.dispose();
    coverPools = {}; cover = []; coverTodo = [];
    if (map.empty || !(k > 0)) return;
    const inField = (x, y) => inFarm(map, x, y);
    // (with the noise: thick in the lush swathes, sparse on the dry ones, flowers in the flower patches, clover in the clover,
    // thinning out over the lane's edge towards the bare far ground)
    const meadow = (x, y) => { if (!NZ) return null; const [wx, wy] = NZ.warp(x, y), cv = NZ.cell.GetNoise(wx, wy), rim = sstep((NZ.edge.GetNoise(wx, wy) + 1) * 4); return { L: NZ.lush.GetNoise(wx, wy), M: NZ.mottle.GetNoise(x, y), cv: rim > 0.4 ? cv : 0, edge: sstep(Math.min(y + MARGIN, S.H + MARGIN - y) / 70) }; };
    cover = undergrowth(map, trees, { W: S.W, H: S.H, M: MARGIN, x0: frontX() + 10, x1: S.W - frontX() - 10, cold: wintry(map), meadow, land: (x, y, r) => map.lands ? landPick(map, x, y, r) : 'human',
      open: (x, y) => { if (inField(x, y)) return 0; if (y < 0 || y > S.H) return 1; const t = TR.typeAt(map, x, y); return t === TR.OPEN ? 1 : t === TR.WOODS ? 2 : 0; }, ground: (x, y) => groundColor(map, x, y, hG(x, y), false, false),
      dryLand: (x, y) => { const t = TR.typeAt(map, x, y); return (t === TR.OPEN || t === TR.ROCK || t === TR.WALL || t === TR.WOODS) && !inField(x, y); }, feet: [...map.rocks.filter(r => !r.foot).map(r => [r.x, r.y, r.r * 1.04, r.r * 1.04, 0]), ...map.walls.map(w => [(w.x0 + w.x1) / 2, (w.y0 + w.y1) / 2, Math.hypot(w.x1 - w.x0, w.y1 - w.y0) / 2, 1.7, Math.atan2(w.y1 - w.y0, w.x1 - w.x0)]), ...relics.list().map(q => [q.x, q.y, 7.5, 6, -q.yaw])] }, k);
    cover = cover.filter(c => !farmland.bare(c.x, c.y)); // (nothing grows on a trodden way or a ploughed bed)
    drawCover();
  }
  const FLOOR_GEO = { tuft: () => tuftGeometry(), pad: () => padGeometry() }, NO_SHADE = /fern|branch|drift/;
  function putCover(c, p) {
    const x = X(c.x), y = hS(c.x, c.y), z = Z(c.y); let f = 0, q = 0;
    if (c.flat) { const gx = (hS(c.x + 4, c.y) - hS(c.x - 4, c.y)) / 8, gz = (hS(c.x, c.y + 4) - hS(c.x, c.y - 4)) / 8; [f, q] = lean(c.rot, [-gx / (1 + Math.abs(gx) * 0.3), -gz / (1 + Math.abs(gz) * 0.3)]); } // (a pad lies along the slope)
    const d = c.press || 0, m = 1 - 0.45 * d; // (d: how far it is trodden down)
    p.put(x, y + (c.flat ? 0.3 : -0.1), z, c.rot, c.gone ? 0 : c.s * (1 - 0.12 * d), 0, 1, c.snow * (1 - d), c.tint[0] * m, c.tint[1] * m * (1 - 0.08 * d), c.tint[2] * m * (1 - 0.1 * d), 0, c.cell, f, Math.max(c.ch, 0.22 * d), 1e5 * (1 - 0.84 * d), q);
  }
  // where men fight, and where they march in numbers, the scrub goes under their feet: it lies flat, broken and brown with mud, and does not rise again. The whole list once in half a second, a part of it each frame
  let trampAt = 0;
  function tramp(dt) {
    const M = turf.wear(), n = cover.length; if (!n || M.A.length < 8) return; const worn = (x, y) => { const i = Math.floor(x / 4), j = Math.floor((y + MARGIN) / 4); return i >= 0 && j >= 0 && i < M.w && j < M.h ? M.A[j * M.w + i] : 0; };
    for (let e = Math.min(n, Math.ceil(n * dt * 2) + 8); e > 0; e--) {
      const c = cover[trampAt = (trampAt + 1) % n]; if (c.gone || c.flat || c.press >= 1 || /drift|log/.test(c.k)) continue;
      const v = c.k === 'tuft' ? worn(c.x, c.y) : Math.max(worn(c.x, c.y), worn(c.x + 7, c.y - 2), worn(c.x - 7, c.y - 2), worn(c.x, c.y - 9), worn(c.x, c.y + 6)), q = clamp((v - 0.15) / 0.17, 0, 1); if (q > (c.press || 0) + 0.12 || (q >= 1 && !(c.press >= 1))) { c.press = q; if (!c.todo) { c.todo = true; coverTodo.push(c); } }
    }
  }
  function drawCover() {
    for (const p of Object.values(coverPools)) p.begin();
    for (const c of cover) {
      let p = coverPools[c.k];
      if (!p) { const g = FLOOR_GEO[c.k], m = g ? null : plantModel(c.k); if (!g && !m) continue; p = coverPools[c.k] = new Pool(grp, g ? g() : plantGeometry(m), g ? floorMaterial() : leafMaterial(), { cap: g ? 4096 : 128, shadow: !g && !NO_SHADE.test(c.k) }); p.begin(); }
      c.p = p; c.i = p.n; putCover(c, p);
    }
    for (const p of Object.values(coverPools)) p.end();
  }
  // what a blast did to the plants within r of a spot: only theirs go to the graphics card again (flushDents)
  function hitCover(x, y, r, f) { for (const c of cover) { if (c.gone || Math.abs(c.x - x) > r || Math.abs(c.y - y) > r || Math.hypot(c.x - x, c.y - y) > r) continue; if (f(c) !== false && !c.todo) { c.todo = true; coverTodo.push(c); } } }
  function touchCover() { for (const c of coverTodo) { const p = c.p, n = p.n; c.todo = false; p.n = c.i; putCover(c, p); p.n = n; p.touch(c.i); } coverTodo = []; }

  // ---------------------------------------------------------------- the far hills: woods, farmsteads, rocks (thinned by the graphics level)
  function buildDecor(map, k) {
    if (!decorPools) decorPools = [...[0, 1, 2].map(v => new Pool(grp, farmsteadGeometry(v), still, { cap: 16 })), new Pool(grp, rockGeometry(1), still, { cap: 64 })];
    for (const p of decorPools) p.begin();
    for (const p of Object.values(farBio)) p.begin();
    for (const p of farWoods.values()) p.begin();
    // the woods: light copies of each land's trees (foliage.js), in eight stretches round the lane (three above it, three below, one at each end), so that those out of sight are not drawn
    const R = rng(map.seed * 71 + 5), N = Math.round(5200 * k), PINE = { human: map.theme === 'Highlands' ? 0.7 : 0.36, elf: 0, dwarf: 1, orc: 0 };
    const x0 = -1300, x1 = S.W + 1300, y0 = -MARGIN - 900, y1 = S.H + MARGIN + 900;
    const Q = rng(map.seed * 73 + 9), snowy = wintry(map), put = (t, x, y, i, s) => {
      const h = x >= 0 && x <= S.W && y >= -MARGIN && y <= S.H + MARGIN ? hS(x, y) : farH(map, x, y); if (map.sea && h < WATER + 1.5) return false; // no trees in the sea or on its beach
      const at = t.key + '/' + (y < 0 || y > S.H ? (y < 0 ? 0 : 3) + clamp(Math.floor((x - x0) / (x1 - x0) * 3), 0, 2) : x < S.W / 2 ? 6 : 7); let p = farWoods.get(at);
      if (!p) { farWoods.set(at, p = new Pool(grp, plantGeometry(plantModel(t.key)), leafMaterial(), { cap: 256 })); p.begin(); }
      const dim = /dead/.test(t.key) ? 0.42 : 1; // (a bare grey tree on a crest is dark before the pale air behind it, never white)
      p.put(X(x), h - 0.5, Z(y), Q() * 6.283, t.s * s, 0, 1, snowy ? (/spike|sprig|brush/.test(t.key) ? 0.1 + 0.16 * ((i * 0.618) % 1) : 0.4 + 0.25 * ((i * 0.618) % 1)) : 0, t.tint[0] * dim, t.tint[1] * dim, t.tint[2] * dim, 0, 0, 0, 0, 1e5 * t.tall); return true;
    };
    const past = (x, y) => Math.max(-MARGIN - y, y - S.H - MARGIN, -x, x - S.W), thicket = (lr, x, y, i, s) => put(farScrub(lr, x, y, i, snowy), x, y, i, s);
    const grow = (lr, x, y, i, s, one = false) => { // (one: it stands by itself, along a hedge or a way. By itself, but not like a toy on a table: a smaller one or two lean on it, and all of them stand in a thicket)
      if (!put(farTree(lr, x, y, i, one ? 0 : PINE[lr], past(x, y), one, snowy), x, y, i, s) || one !== true) return; const n = Math.floor(Q() * 2.7), a0 = Q() * 6.283;
      for (let k = 0; k < n; k++) { const a = a0 + k * 2.3, d = 9 + 6 * Q(), px = x + Math.cos(a) * d, py = y + Math.sin(a) * d * 0.8; put(farTree(lr, px, py, i + 7919 * (k + 1), 0, past(px, py), true, snowy), px, py, i, s * (0.5 + 0.34 * Q())); }
      for (let k = 0; k < 2 + n; k++) { const a = a0 + 1.1 + k * 2, d = 5 + 8 * Q(); thicket(lr, x + Math.cos(a) * d, y + Math.sin(a) * d * 0.8, i * 7 + k, 0.8 + 0.3 * Q()); }
    };
    for (let i = 0; i < N * 3 && i < 40000; i++) {
      const x = x0 + R() * (x1 - x0), y = y0 + R() * (y1 - y0), f = decorForest(x, y);
      if (f <= 0 || R() > f) continue;
      if (map.sea && farSea(map, x, y) > 0.2) continue;
      const lr = map.lands ? landPick(map, x, y, R()) : 'human'; if (lr === 'orc' && R() < 0.4) continue;
      if (farStacks.some(o => Math.hypot(o.x - x, o.y - y) < o.rx * 1.25)) continue; // (no trees sticking out of the far mountains)
      if (f < 0.46) for (let k = 0; k < 2; k++) thicket(lr, x + (Q() - 0.5) * 16, y + (Q() - 0.5) * 12, i * 3 + k, 1.05 + 0.3 * Q()); /* (a wood ends in a low dense rim of shrubs, not in trees that stand farther and farther apart) */ else grow(lr, x, y, i, 1);
    }
    // a wood on a hill is seen by its edge against what lies behind: along the brows of the crests the trees stand closer
    if (lie.on) for (const side of [-1, 1]) for (const c of [1, 2, 3]) for (let x = -400, i = 60000; x < S.W + 400; x += (11 + R() * 11) / Math.min(1, k)) {
      const y = lie.crest(x, side, c, (R() - 0.7) * (22 + c * 6)), lr = map.lands ? landPick(map, x, y, R()) : 'human'; if (lie.wood(x, y) < 0.32 || lie.onPad(x, y, 10) || (lr === 'orc' && R() < 0.5) || farStacks.some(o => Math.hypot(o.x - x, o.y - y) < o.rx * 1.25)) continue;
      grow(lr, x, y, i++, 0.86 + R() * 0.4);
    }
    // hedges and walls between the parcels, trees along them, copses in their corners (fields.js)
    { let i = 50000; fields.stand({ grp, stone: rough, k, X, Z, stacks: farStacks }, (x, y, s, how = true) => { if (!farStacks.some(o => Math.hypot(o.x - x, o.y - y) < o.rx * 1.25)) grow(map.lands ? landPick(map, x, y, R()) : 'human', x, y, i++, s, how); }); }
    for (const p of farWoods.values()) p.end();
    // farmsteads and boulders in the open fields
    for (let i = 0; i < 120 * k; i++) {
      const x = x0 + R() * (x1 - x0), y = y0 + R() * (y1 - y0); if (decorForest(x, y) > 0.05 || (map.sea && farSea(map, x, y) > 0.05) || (x > -80 && x < S.W + 80 && y > -MARGIN - 60 && y < S.H + MARGIN + 60)) continue;
      const h = farH(map, x, y), lr = map.lands ? landOf(map, x, y) : 'human';
      const fk = BIO.ready && map.lands && R() < (lr === 'human' ? 0.12 : lr === 'elf' ? 0.12 : 0.1) ? bioOf(lr, FAR_FARM[lr], R()) : null; // (its land's own: a windmill or granary, an orc hut, a dwarf hall)
      if (fk) { const m = bioModel(fk), p = farBio[fk] || (farBio[fk] = new Pool(grp, bioGeometry(m), bioMaterial(m), { cap: 96 })); if (!p.n) p.begin(); p.put(X(x), h - 1, Z(y), R() * 6.283, 1, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1e5); }
      else if (R() < 0.35 && (lr === 'human' || lr === 'elf')) decorPools[(R() * 3) | 0].put(X(x), h - 1, Z(y), R() * 6.283, 1, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1e5);
      else decorPools[3].put(X(x), h - 2, Z(y), R() * 6.283, 6 + R() * 10, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1e5);
    }
    for (const p of decorPools) p.end();
    for (const p of Object.values(farBio)) p.end();
  }

  // ---------------------------------------------------------------- fog of war helper (fx only show in what this side sees)
  let seenFn = null;
  const seen = (x, y) => !seenFn || seenFn({ x, y });

  // an explosion at (x, y), r wide: what it does to the things only the view knows. Also for those the sim has no blast for: an
  // aircraft crashing, a tank or a building going up (view.js)
  function wreck(x, y, r, dmg, fire = false, vis = true) { wrecks.blast(x, y, r, dmg, fire, vis); yards.blast(x, y, r, dmg, fire, vis); hitPondDeco(x, y, r, dmg); }

  // ---------------------------------------------------------------- api
  return {
    wreck, wrecks, relics, sward, turf, hS, hG, hU, ceil, grad, mark, ground: (x, y) => W.map && (x < 0 || x > S.W || y < -MARGIN || y > S.H + MARGIN) ? farH(W.map, x, y) : hS(x, y), // (ground: past the map's edge too)
    dent, fallen: (x, y, w, yaw) => { if (W.map && !(wetAt(x, y) || soggy(x, y))) pits.fallen(x, y, w, yaw, landOf(W.map, x, y)); }, X, Z, water: WATER, woodsAt: decorForest, // (woodsAt: how wooded the far land is at (x, y), 0 .. 1)
    waterIn: f => water.some(m => f.intersectsObject(m)), // is any water in the picture (f: its frustum)? Only then its mirror picture is made (finish.js)
    // the water's surface over a spot of the lane, or null where it is dry
    tread, // (x, y, r: a giant's foot was put down here)
    surface(x, y) { if (!W.WL || !(x >= 0 && x <= S.W && y >= -MARGIN && y <= S.H + MARGIN)) return null; const k = Math.round((y + MARGIN) / GD) * (W.gnx + 1) + Math.round(x / GD), v = W.WL[k]; return v === v ? v : null; },
    // all of it as one grid, for the waves (ripples.js), and whose water a spot is: 'sea' or the land of the race there
    waterMap: () => ({ x: X(0), z: Z(-MARGIN), w: S.W, h: GHt, nx: W.gnx + 1, ny: W.gny + 1, cell: GD, ground: W.HG, level: W.WL }),
    waterOf(x, y) { const sea = W.map && W.map.sea; return sea && bySea(sea, x, y) && TR.seaDepth(sea, x, y) > 0 ? 'sea' : landOf(W.map, x, y); },
    get map() { return W.real || null; },
    setSeen(f) { seenFn = f; }, climb(f) { over = f; }, floor: (x, y) => sampleG(W.UG, x, y),
    build(s) {
      const map = s.map || emptyMap(); W.map = map; W.size = S.W + '/' + S.H; W.real = s.map; W.game = s; W.marks = []; craters = 0; soil.clear();
      if (map.lands) loadBio(new URL('../assets/next/', import.meta.url).href, map.lands.map(l => R3[l]).filter(Boolean)); // (the race lands' props)
      for (const p of map.ponds) delete p._lvl;
      W.ages = [1, 1];
      buildHeights(map);
      paint(map); turf.cold.value = wintry(map) ? 1 : 0; turf.build(s, s.map ? map : null);
      if (!groundMat) groundMat = groundMaterial();
      buildGround(map); buildMountains(map); buildWater(map); buildTrees(map); buildHouses(map); buildStatic(map); soil.ready(map.lands || ['human']);
      { const A = ground.geometry.attributes, f = frontX() + 4, T = TR, thin = { [T.OPEN]: 1, [T.WOODS]: 0.55, [T.STUMPS]: 0.7, [T.RUIN]: 0.35 }; // (where grass can stand: not in the yards, on ways and fields, in water, on steep earth)
        sward.build(W.HG, W.gnx, W.gny, A.gcol.array, A.gmud.array, (x, y) => { if (x < f || x > S.W - f || inFarm(map, x, y)) return 0; const t = y < 0 || y >= S.H || !W.real ? T.OPEN : TR.typeAt(map, x, y); if (!thin[t] || farmland.bare(x, y)) return 0; return thin[t] * (1 - sstep((Math.hypot(...grad(x, y)) - 0.5) / 0.3)); }, paintTex, W.WL, W.far, decorForest); pits.size(W.gnx + 1, W.gny + 1); }
      W.decorK = -1; W.ver = map.ver;
      pondDecoSig = ''; for (const p of Object.values(pondDeco)) { p.begin(); p.end(); } drawPondDeco();
      drawTrees(s);
    },
    clearings(go) { yards.clearings(go); },
    decor(k, level = 3) { if (level >= 2) { scans(); leafScans(); stoneScans(); } /* (the scans of the ground, the leaves and the stones: turf.js, leafpaint.js, stone.js) */ W.dense = level >= 3 ? 1 : level >= 2 ? 0.5 : 0; turf.T.stand.value = W.dense ? 1 : 0; /* (with grass standing on it the painted turf lies calm: meadow.js) */ if (W.map && Math.abs(k - W.decorK) > 0.01) { W.decorK = k; buildDecor(W.map, k); buildCover(W.map, k); } },
    update(s, o, dt, cam) {
      if (!W.map || (s.map || null) !== (W.real || null)) return;
      clock += dt; fields.look(cam); simT = FIRE_T.value = s.t;
      // each side's plaza follows its Age
      const ages = [0, 0]; for (const p of s.players) if (p && p.side != null) ages[p.side] = Math.max(ages[p.side], p.age || 1);
      W.ages = ages; yards.update(s, o, dt, ages); relics.age(Math.max(...ages)); farmland.age(Math.max(...ages));
      if (W.paintDirty && clock - W.paintAt > 0.4) { W.paintDirty = false; W.paintAt = clock; sendPaint(); }
      if (s.map && s.map.ver !== W.ver) { W.ver = s.map.ver; farmland.knock(s.map); treeActive = true; }
      snagHits(s); turf.walk(s, dt, seen); tramp(dt);
      if (treeActive) drawTrees(s);
      treeFire(s, o.fxDt || 0);
      drawHouses(s, o, dt);
      drainPonds(dt); pondSteam(o.fxDt || 0); drawPondDeco();
      const dug = flushDents(); if (dug) { farmland.dug(); sward.dug(); } sward.frame(W.decorK > 0.3 && W.real, W.dense); pits.step(dt, Math.max(...ages));
      wrecks.update(dt, o.fxDt || 0, dug, !dentBox);
      if (soil.dirty && !dentBox) soil.draw();
      farmland.crush(s, o.fxDt || 0); farmland.update(dt, (x, y, r) => Math.hypot(X(x) - cam.tx, Z(y) - cam.tz) < cam.dist * 0.9 + r);
    },
    onEvent(e, vis) {
      if (!W.map) return;
      if (e.k === 'boom' && e.x != null) { const k = blastK(e); if (k) wreck(e.x, e.y, e.r || 14, e.dmg * k, e.burn, vis); }
      if (e.k === 'boom' && e.dmg >= 120 && e.type !== 'pierce' && e.type !== 'aa' && e.x != null) {
        const big = e.dmg >= 3000, sp = e.r || 20, r = big ? sp * 0.5 : clamp(sp * 0.5, 5, 26), k = big ? 1 : clamp(e.dmg / 600, 0.35, 1);
        const tw = W.real ? TR.typeAt(W.map, e.x, e.y) : TR.OPEN; if (tw === TR.WATER || tw === TR.DEEP || tw === TR.SEA || tw === TR.FORD) return;
        const sg = soggy(e.x, e.y); // (the soft mud round a pond that still holds water slumps back: no dent, a wet splash)
        if (!sg) dent(e.x, e.y, r * 1.05, r * 0.22 * k);
        const pit = sg ? mark(e.x, e.y, r * 1.3, 'mud') : mark(e.x, e.y, r * 1.6, 'crater', k);
        if (pit) soil.burst(e.x, e.y, r * 1.6 * PIT, k, landOf(W.map, e.x, e.y), pit); turf.tread(e.x, e.y, r * 2.1, 0.3 * k); // (the turf round it is torn: single sods, tongues of earth between)
        scorchTrees(e, r, k);
        farmland.hitCrops(e, r); if (!sg) farmland.scar(e.x, e.y, r * 1.35);
        if (e.burn) { mark(e.x, e.y, r * 2.4, 'scorch'); hitCover(e.x, e.y, r * 2.2, c => { c.ch = 0.75; }); }
        else if (k > 0.6) hitCover(e.x, e.y, r * 1.7, c => { if (c.ch >= 0.4) return false; c.ch = 0.4; }); // singed round the crater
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
    stats() { return { trees: trees.length, houses: houses.length, crags: cragN, marks: W.marks.length, rock: mountains.tris(), farmland: farmland.stats(), yards: yards.stats() }; },
    group: grp
  };
}
