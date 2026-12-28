/* Lanefront terrain: the neutral ground between the two bases (GEP: map obstacles).
   Woods and forests, villages, walled fields, hills, mountains, rock outcrops, ponds, lakes and ruins, generated from the
   match seed and mirror-symmetric (x -> W - x) so neither side is favoured. Since 2026-12-21 (GEP: "each side of the map will
   have the biome of the player") each half is its own race's land when the races differ: Humanity farmland, Elven forest,
   Dwarven snowy highlands, Orc badlands, each with its own water, woods and mountains (race lands below). Both armies still
   cross the whole map, so neither half favours its attacker. Mountains and the deep middle of a lake stop
   every ground unit (GEP 2026-12-17: a more complex map), so the lane splits into routes round them; a map is only used if
   every movement type still has a fair way across and no stretch of the lane is squeezed shut (validate).
   The ground itself rises and falls (GEP 2026-12-23, with pictures of another RTS: "small hills that you can walk over, larger
   mountains that you can not"): long gentle swells from end to end, knolls, hills and whalebacks on top of them, all of it easy
   to walk over, falling away into low basins round the water; and steep rock stacks and massifs of every size to go round.
   How a unit deals with each obstacle depends on how it moves:
     foot     soldiers slip through woods and houses, climb field walls, wade ponds and lake shallows; rocks and mountains stop them
     horse    rides through woods slowly, jumps walls, fords the shallows, goes round houses, rocks and mountains
     wheeled  keeps to open ground and rubble: goes round woods, houses, walls, rocks, water and mountains
     tracked  flattens woods, walls and houses it drives into (slowly), goes round rocks, water and mountains
     walker   strides through woods and houses, wades ponds and even deep lakes, goes round rocks and mountains
   Paths come from a cost grid (8 px cells): one distance field per movement type and side for marching, A* for chasing
   a target, both smoothed by string-pulling so units walk straight lines between corners instead of zig-zagging.
   A signed distance field keeps every unit out of what it cannot enter, sliding along edges instead of bumping.
   Infantry in woods, houses and ruins take less damage from gunfire and are harder to spot; hills give range.
   Hills, houses, boulders and deep woods block the line of fire (sightLine; sim.js decides who looks from how high), and the
   craters that big blasts dig slow down the vehicles that drive through them.
   Deterministic and DOM-free like sim.js (it runs in Node too). */
(function lanefrontTerrain(root) {
'use strict';

const CELL = 8;
// terrain types (one per cell)
const OPEN = 0, WOODS = 1, HOUSE = 2, RUIN = 3, ROCK = 4, WATER = 5, WALL = 6, STUMPS = 7, MOUNT = 8, DEEP = 9, FORD = 10, SEA = 11, MUD = 12;
const TYPES = ['Open ground', 'Woods', 'House', 'Ruins', 'Rocks', 'Pond', 'Field wall', 'Felled woods', 'Mountain', 'Deep water', 'Shallows', 'Sea', 'Dry pond bed'];
// movement types
const FOOT = 0, HORSE = 1, WHEEL = 2, TRACK = 3, WALKER = 4, NMOB = 5;
const MOBS = ['Foot', 'Horse', 'Wheeled', 'Tracked', 'Walker'];
// speed factor per movement type and terrain type (0: cannot enter)
// The island map (GEP 2026-12-17, 2v2) adds the shallows round the middle island, which everything on the ground wades across,
// and the sea, which nothing on the ground crosses (not even the walkers that wade a deep lake). A pond that the battle boils
// dry (GEP 2026-12-19) leaves a bed of baked mud that everything on the ground crosses.
//                OPEN WOODS HOUSE RUIN ROCK WATER WALL STUMPS MOUNT DEEP FORD SEA MUD
const SPEED = [[1, 0.8, 0.6, 0.75, 0, 0.45, 0.7, 0.9, 0, 0, 0.6, 0, 0.85],    // foot
               [1, 0.65, 0, 0.65, 0, 0.5, 0.8, 0.8, 0, 0, 0.65, 0, 0.8],       // horse
               [1, 0, 0, 0.55, 0, 0, 0, 0.6, 0, 0, 0.45, 0, 0.6],              // wheeled
               [1, 0.5, 0.3, 0.8, 0, 0, 0.75, 0.85, 0, 0, 0.55, 0, 0.8],       // tracked (crushing)
               [1, 0.8, 0.5, 0.9, 0, 0.65, 0.9, 0.95, 0, 0.4, 0.75, 0, 0.9]];  // walker (crushing; the giants wade even a deep lake)
// Ships (GEP 2026-12-19: sea buildings and naval units) are a sixth movement type, SHIP, kept outside NMOB so the ground's
// cost grids, march fields and checks never see it: they sail the open sea and the island's shallows, nothing else (deriveSea).
const SHIP = 5;
SPEED.push([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.7, 1, 0]);
// Submarines are a seventh, SUBM (GEP 2026-12-19: "submarine units (other than swimmers) and torpedoes cannot pass through the
// shallow waters near the island"): the open sea alone. Swimmers sail as SHIP, through the shallows too.
const SUBM = 6;
SPEED.push([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0]);
const CRUSHER = [false, false, false, true, true, false, false];
const CLEAR = [7, 9, 13, 18, 19, 14, 14];        // path clearance: the largest unit of each movement type fits
const GROUND_R = 20; // ... and a bigger one (the Cathedral colossus, r 40) takes the same gaps: he steps past the edges, his feet stand no wider than this
const SLOPE_K = [0.8, 0.6, 1.4, 1.0, 0.5, 0, 0]; // how much slopes slow each movement type
const COVER = [1, 0.75, 0.6, 0.7, 1, 1, 0.8, 0.9, 1, 1, 1, 1, 1]; // share of ranged damage a soldier takes on this ground
const HIDE = [[1, 0.6, 0.7, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], [1, 0.7, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]]; // spotting range against foot / horse here
const HILL_H = 18, HIGH_RANGE = 0.12, HIGH_SIGHT = 0.15; // a hilltop adds up to +12% range and +15% sight
const HOUSE_HP = 7200, TREE_R = 14;
const CRUSH_T = [0, 0, 0, 3.5, 2]; // seconds a tank / walker needs to bring a house down by driving into it
// Line of sight, in the map's height units (a hilltop stands 11-18 above the plain). A house stands this high (eaves to ridge,
// by style), a boulder 0.75 of its radius at its crown, rubble a little; field walls are breast-high, so soldiers fire over
// them. Below the treetops sight carries WOODS_SEE px through woods: a soldier at the edge of a wood sees out and is seen,
// one deeper in is hidden, and nobody shoots through a whole wood.
const HOUSE_TOP = { cottage: 13, farmhouse: 14, barn: 16, townhouse: 20 }, WALL_TOP = { stone: 1.8, hedge: 2.8, fence: 0.6 };
const RUIN_TOP = 1.2, ROCK_K = 0.75, CANOPY = 15, WOODS_SEE = 30, LOS_STEP = 4;
// Craters (GEP 2026-12-16: vehicles slow down crossing them): the share of speed lost in a full crater, per movement type.
// Soldiers and riders pick their way through at their pace; walkers step over most of it.
const CRATER_SLOW = [0, 0, 0.45, 0.3, 0.12, 0, 0];

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hash3(a, b, c) { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
// Lockstep-safe math: online games run this on every browser and the results must match bit for bit, so no Math.sin/cos/
// atan2/hypot (engines round them differently); only + - * /, sqrt, floor and round, which IEEE fixes exactly.
const PI = 3.141592653589793, TAU = 6.283185307179586, HALF_PI = 1.5707963267948966;
const hyp = (x, y) => Math.sqrt(x * x + y * y);
function dsin(x) {
  x -= TAU * Math.round(x / TAU);
  if (x > HALF_PI) x = PI - x; else if (x < -HALF_PI) x = -PI - x;
  const q = x * x; // Taylor series to x^13 (error < 1e-9 on [-pi/2, pi/2])
  return x * (1 - q / 6 * (1 - q / 20 * (1 - q / 42 * (1 - q / 72 * (1 - q / 110 * (1 - q / 156))))));
}
const dcos = x => dsin(x + HALF_PI);
function datan(z) { // |z| <= 1: two half-angle steps, then the series (error < 1e-13)
  z = z / (1 + Math.sqrt(1 + z * z)); z = z / (1 + Math.sqrt(1 + z * z));
  const q = z * z; let p = 1 / 15;
  for (let n = 13; n >= 1; n -= 2) p = 1 / n - q * p;
  return 4 * z * p;
}
function datan2(y, x) {
  const ax = Math.abs(x), ay = Math.abs(y); if (ax === 0 && ay === 0) return 0;
  let a = ax >= ay ? datan(ay / ax) : HALF_PI - datan(ax / ay);
  if (x < 0) a = PI - a;
  return y < 0 ? -a : a;
}

// movement type of a unit definition (walkers by look, so sim.js needs no new flag)
function mobOf(d) {
  if (!d || d.fly) return -1;
  if (d.sea) return d.sub && !d.swim ? SUBM : SHIP; // ships and swimmers; submarines
  if (d.look === 'sepulchre' || d.look === 'colossus' || d.look === 'choir') return WALKER; // the Choir cannon walks on four legs
  if (d.look === 'cmdtrack' || d.look === 'mlrs') return TRACK; // the command track and the self-propelled howitzer run on tracks
  if (d.cls === 'cav') return HORSE;
  if (d.cls === 'veh') return WHEEL;
  if (d.cls === 'arm') return TRACK;
  return FOOT;
}

// ---------------------------------------------------------------- shapes
function inRect(r, x, y, pad) { // rotated rectangle {x, y, w, d, rot}
  const c = dcos(r.rot), s = dsin(r.rot), dx = x - r.x, dy = y - r.y;
  const lx = dx * c + dy * s, ly = -dx * s + dy * c;
  return Math.abs(lx) <= r.w / 2 + (pad || 0) && Math.abs(ly) <= r.d / 2 + (pad || 0);
}
function segDist(x, y, x0, y0, x1, y1) {
  const dx = x1 - x0, dy = y1 - y0, L = dx * dx + dy * dy || 1, k = clamp(((x - x0) * dx + (y - y0) * dy) / L, 0, 1);
  return hyp(x - x0 - dx * k, y - y0 - dy * k);
}
// A wobbly ellipse {x, y, rx, ry, rot, n1, n2, a2, n3}: ponds, lakes and the parts of a mountain. Its outline at angle a is
// k(a) times the ellipse's; a2 (lakes only) bends it into a kidney or a figure of eight. Mirroring the map keeps the shape
// exact with rot, n1, n2, n3 negated (sin terms of odd order, a cos term of even order).
const wob = (p, a) => 1 + 0.13 * dsin(3 * a + p.n1) + 0.07 * dsin(5 * a + p.n2) + (p.a2 ? p.a2 * dcos(2 * a + (p.n3 || 0)) : 0);
function inPond(p, x, y, pad) {
  const c = dcos(p.rot), s = dsin(p.rot), dx = x - p.x, dy = y - p.y;
  const lx = (dx * c + dy * s) / (p.rx + (pad || 0)), ly = (-dx * s + dy * c) / (p.ry + (pad || 0));
  const k = wob(p, datan2(ly, lx));
  return lx * lx + ly * ly <= k * k;
}
function blobQ(p, x, y) { // < 1 inside the outline, 1 on it, growing outward
  const c = dcos(p.rot), s = dsin(p.rot), dx = x - p.x, dy = y - p.y;
  const lx = (dx * c + dy * s) / p.rx, ly = (-dx * s + dy * c) / p.ry;
  return hyp(lx, ly) / wob(p, datan2(ly, lx));
}
// Mountains (GEP 2026-12-17): a ridge of a few overlapping wobbly ellipses. Inside the outline (q < 1) nothing on the ground
// passes; the rock rises in a cliff from MTN_FOOT of its height at the outline to the full height in the middle, and a scree
// skirt out to q = MTN_SKIRT eases into the plain (walkable, a gentle slope). The view (terrain3d.js) adds crags inside the
// outline only, so where units walk the two agree.
const MTN_FOOT = 0.1, MTN_SKIRT = 1.35;
function mtnQ(m, x, y) {
  if (x < m.bx0 || x > m.bx1 || y < m.by0 || y > m.by1) return 9;
  let q = 9;
  for (const p of m.parts) { const R = p.R; if (Math.abs(x - p.x) > R || Math.abs(y - p.y) > R) continue; const v = blobQ(p, x, y); if (v < q) q = v; }
  return q;
}
// share of the mountain's height at q; walk: what the walkable ground sees (the cliff is cut off at its foot)
function mtnProf(q, walk) {
  if (q >= MTN_SKIRT) return 0;
  if (q >= 1) return MTN_FOOT * bump((q - 1) / (MTN_SKIRT - 1));
  return walk ? MTN_FOOT : MTN_FOOT + (1 - MTN_FOOT) * Math.sqrt(1 - q * q);
}
// The rock stacks of the rolling maps (m.steep, GEP 2026-12-23): every part is a stack of its own height (p.k: its share of the
// mountain's), with a sheer cliff to a nearly flat top. How far the mountain stands above the ground round it at (x, y); walk as above.
const steepProf = q => 1 - 0.9 * sstep((q - 0.76) / 0.24);
function mtnAt(m, x, y, walk) {
  const q = mtnQ(m, x, y); if (q >= MTN_SKIRT) return 0;
  if (!m.steep || walk || q >= 1) return m.h * mtnProf(q, walk);
  let h = MTN_FOOT;
  for (const p of m.parts) { if (Math.abs(x - p.x) > p.R || Math.abs(y - p.y) > p.R) continue; const v = blobQ(p, x, y); if (v < 1) h = Math.max(h, p.k * steepProf(v)); }
  return m.h * h;
}
function mtnBox(m) { // bounds (outline wobble up to 1.4x, then the skirt), for quick rejects
  m.bx0 = m.by0 = Infinity; m.bx1 = m.by1 = -Infinity;
  for (const p of m.parts) {
    p.R = Math.max(p.rx, p.ry) * (1.21 + (p.a2 || 0)) * MTN_SKIRT + 2;
    m.bx0 = Math.min(m.bx0, p.x - p.R); m.bx1 = Math.max(m.bx1, p.x + p.R); m.by0 = Math.min(m.by0, p.y - p.R); m.by1 = Math.max(m.by1, p.y + p.R);
  }
}
function inBlob(b, x, y, pad) { for (const c of b) if (hyp(x - c.x, y - c.y) <= c.r + (pad || 0)) return true; return false; }
// smooth bump: 1 at the centre, 0 from r outward (cosine profile, no crease at the rim)
const bump = t => t >= 1 ? 0 : 0.5 + 0.5 * dcos(PI * t);
const sstep = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
// ---------------------------------------------------------------- the rolling ground (GEP 2026-12-23)
// Two octaves of value noise, stretched so that broad uplands and valley floors lie flat with a clear slope between them. It is the
// same seen from both ends of the map (on the island from all four corners), whatever the lands, so nobody holds the high ground by
// luck; the bases stay flat, and it dies away towards the sea and round every pond and lake (basin): water lies in low ground.
// map.roll: { h: the uplands' height, L: how far apart the swells are, s: its random numbers, x0, x1: where the bases begin }
const ROLL_EDGE = 170, BASIN = 105, HIGH_CAP = 19;
function vnoise(x, y, s) { // 0..1, smooth to the second derivative (no creases on a hillside)
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * u * (u * (u * 6 - 15) + 10), b = v * v * v * (v * (v * 6 - 15) + 10);
  return (hash3(i, j, s) * (1 - a) + hash3(i + 1, j, s) * a) * (1 - b) + (hash3(i, j + 1, s) * (1 - a) + hash3(i + 1, j + 1, s) * a) * b;
}
// The maps with more than one base a side lie in bands from top to bottom, one to a base (the island's two, the valleys' three): how
// many, where one ends and the next begins, and which one a row lies in.
const bandsOf = map => map.bands || (map.kind === 'island' ? 2 : 1);
const borderAt = (map, k) => map.TOP + map.band / 2 + (k + 0.5) * map.bdy;
function bandOf(map, y) { let k = 0; for (const n = bandsOf(map) - 1; k < n && y >= borderAt(map, k);) k++; return k; }
function rollAt(map, x, y) {
  const r = map.roll, e = Math.min(x - r.x0, r.x1 - x); if (e <= 0) return 0;
  const dx = x - map.W / 2, dy = y - map.midY, u = Math.sqrt(dx * dx + 3600), v = map.kind === 'island' ? Math.sqrt(dy * dy + 3600) : y;
  const n = 0.7 * vnoise(u / r.L, v / r.L, r.s) + 0.3 * vnoise(u / (r.L * 0.46) + 7.3, v / (r.L * 0.46) + 3.1, r.s + 1);
  return r.h * sstep((n - 0.29) / 0.42) * sstep(e / ROLL_EDGE);
}
// 0 at the water, 1 out on the open ground: what pulls the land down into a basin round every pond and lake and along the sea
function basin(map, x, y) {
  let k = 1;
  for (const p of map.ponds) {
    // (d: how far it is from just outside the shore, the way it lies from the pond's middle; the box holds all that is nearer than BASIN)
    const R = Math.max(p.rx, p.ry) * 1.12 * (1.21 + (p.a2 || 0)) + BASIN; if (Math.abs(x - p.x) > R || Math.abs(y - p.y) > R) continue;
    const q = blobQ(p, x, y); if (q <= 1.12) return 0;
    k *= sstep(hyp(x - p.x, y - p.y) * (1 - 1.12 / q) / BASIN);
  }
  const sea = map.sea;
  if (sea) {
    k *= sstep((-seaInn(sea, x, y) - 4) / BASIN);
    if (k > 0 && sea.ford) k *= sstep((ellQ(sea.ford, x, y) - 1.03) / 0.5);
  }
  return k;
}
// A small hill: a wobbly ellipse with a rounded brow (f: how much of it is a flat top); the maps without races keep plain round ones.
function hillAt(k, x, y) {
  const dx = x - k.x, dy = y - k.y; if (Math.abs(dx) >= k.r || Math.abs(dy) >= k.r) return 0;
  if (!k.rx) return k.h * bump(hyp(dx, dy) / k.r);
  const q = blobQ(k, x, y); return q >= 1 ? 0 : k.h * bump(q <= k.f ? 0 : (q - k.f) / (1 - k.f));
}
// The land everything stands on, above the plain: swells and hills, without mountains, ponds or the sea bed. Houses and ruins stand
// level: the ground is evened out round each (map.pads).
function rawLand(map, x, y) {
  let h = map.roll ? rollAt(map, x, y) : 0;
  for (const k of map.hills) h += hillAt(k, x, y);
  if (!map.roll) return h;
  if (h > HIGH_CAP) h = HIGH_CAP + (h - HIGH_CAP) * 0.35; // (a hill on a swell: no towering summits, aircraft fly over them)
  return h > 0 ? h * basin(map, x, y) : 0;
}
function landAtH(map, x, y) {
  const h = rawLand(map, x, y); if (!map.pads) return h;
  let free = 1, sw = 0, sh = 0;
  for (const p of map.pads) { const dx = x - p.x, dy = y - p.y, R = p.r + p.e; if (Math.abs(dx) >= R || Math.abs(dy) >= R) continue; const w = 1 - sstep((hyp(dx, dy) - p.r) / p.e); if (w > 0) { free *= 1 - w; sw += w; sh += w * p.h; } }
  return sw > 0 ? h * free + sh / sw * (1 - free) : h;
}
function levelPads(map) { // (after the lists are final, before rasterize)
  if (!map.roll) return; map.pads = null; const pads = [];
  for (const h of map.houses) pads.push({ x: h.x, y: h.y, r: hyp(h.w, h.d) / 2 + 2, e: 24, h: rawLand(map, h.x, h.y) });
  for (const r of map.ruins) pads.push({ x: r.x, y: r.y, r: hyp(r.w, r.d) / 2, e: 26, h: rawLand(map, r.x, r.y) });
  map.pads = pads;
}
// ---------------------------------------------------------------- the island map (GEP 2026-12-17: 2v2)
// The sea runs across the middle of the map, between each side's two bases; in the middle a ring of shallows (the ford) round an
// island is the one way across it for everything on the ground. Every shape here is symmetric under both mirrors of the map
// (x -> W - x: blue and red; y -> H - y: the top and bottom bases), so no base is favoured.
// sea: { y, cx, hw0, hw1, d0, d1, a1, f1, p1, a2, f2, p2, ford, isle }: the channel is hw0 either side of the middle row near the
// middle and hw1 out past d1 (the sea between teammates), with a wavy shore; ford and isle are wobbly ellipses round the middle.
const SHORE = 16, SEA_D = 9, FORD_D = 2.4, ISLE_H = 2.6; // wadeable shore band (px); sea bed, shallows bed, island crown (height units)
function seaHW(sea, x) { // the channel's half-width at x
  const d = Math.abs(x - sea.cx), t = sstep((d - sea.d0) / (sea.d1 - sea.d0));
  return sea.hw0 + (sea.hw1 - sea.hw0) * t + t * (sea.a1 * dsin(d * sea.f1 + sea.p1) + sea.a2 * dsin(d * sea.f2 + sea.p2));
}
// The water behind the bases (GEP 2026-12-23: "expand the water to also reach the back of the base"): sea.back = { w, a1, f1, p1, a2,
// f2, p2 }: at both ends of the map the sea runs in w from the edge, with a wavy shore of its own, all the way across, and joins
// the channel; the corner of land between the two is rounded off (SEA_ROUND). Past the ends of the map it is all open sea.
const SEA_ROUND = 60;
const chanInn = (sea, x, y) => seaHW(sea, x) - Math.abs(y - sea.y); // how far out in the channel a point lies (< 0: on land, so far from its shore)
function backInn(sea, x, y) { // the same for the water behind the bases
  const b = sea.back; if (!b) return -1e6;
  const d = Math.abs(y - sea.y); return b.w + b.a1 * dsin(d * b.f1 + b.p1) + b.a2 * dsin(d * b.f2 + b.p2) - (sea.cx - Math.abs(x - sea.cx));
}
function seaInn(sea, x, y) { // and for the sea as a whole
  const a = chanInn(sea, x, y); if (!sea.back) return a;
  const b = backInn(sea, x, y), h = 1 - Math.abs(a - b) / SEA_ROUND, m = a > b ? a : b;
  return h > 0 ? m + h * h * SEA_ROUND / 4 : m;
}
const seaFace = (sea, x, y) => backInn(sea, x, y) > chanInn(sea, x, y); // is the water behind the base the nearer one?
function backSea(R, w) { return { w: w - 48, a1: 3 + R() * 2.5, f1: 0.008 + R() * 0.005, p1: R() * TAU, a2: 1 + R() * 1.5, f2: 0.02 + R() * 0.01, p2: R() * TAU }; } // (48: the beach between it and the land's first column)
function ellQ(e, x, y) { // a wobbly ellipse that only wobbles in cos 4a and cos 6a, so it keeps both mirror symmetries: < 1 inside
  const lx = (x - e.x) / e.rx, ly = (y - e.y) / e.ry, r = hyp(lx, ly); if (r === 0) return 0;
  const c = lx / r, s = ly / r, c2 = c * c - s * s, s2 = 2 * c * s, c4 = c2 * c2 - s2 * s2, c6 = c4 * c2 - 2 * c2 * s2 * s2;
  return r / (1 + e.k4 * c4 + e.k6 * c6);
}
function seaType(sea, x, y) { // what the sea makes of a point: -1 dry land (the island too), else FORD, WATER (the shore) or SEA
  if (sea.isle && ellQ(sea.isle, x, y) < 1) return -1;
  if (sea.ford && ellQ(sea.ford, x, y) < 1) return FORD;
  const inn = seaInn(sea, x, y);
  return inn < 0 ? -1 : inn < SHORE ? WATER : SEA;
}
function seaDepth(sea, x, y) { // how far the bed lies below the plain (the island's crown stands a little above it: negative)
  const inn = seaInn(sea, x, y), fq = sea.ford ? ellQ(sea.ford, x, y) : 9, iq = sea.isle ? ellQ(sea.isle, x, y) : 9; // (the coast has neither)
  const open = inn > 0 ? SEA_D * sstep(inn / 44) : 0;                  // the channel: a shelving beach down to the sea bed
  const ford = FORD_D * (1 - sstep((fq - 0.88) / 0.14));               // the flat shallows, with a beach where their rim meets land
  // where a sea arm meets the shallows the bed only drops, from the shallows' depth down to the sea's: no sandbar across the way
  // in (GEP 2026-12-18: ships will sail in later)
  let d = Math.max(ford, Math.min(open, FORD_D + (open - FORD_D) * sstep((fq - 0.95) / 0.45)));
  if (iq < 1.2) d = d * sstep((iq - 0.9) / 0.28) - ISLE_H * bump(iq);  // the island's beach and crown
  return d;
}
function heightAt(map, x, y, walk) {
  if (!map) return 0;
  let h = landAtH(map, x, y) - (map.sea ? seaDepth(map.sea, x, y) : 0);
  if (map.mtns) for (const m of map.mtns) h += mtnAt(m, x, y, walk);
  for (const p of map.ponds) { const dx = x - p.x, dy = y - p.y, R = Math.max(p.rx, p.ry) * 1.35; if (Math.abs(dx) < R && Math.abs(dy) < R) { const c = dcos(p.rot), s = dsin(p.rot); const lx = (dx * c + dy * s) / (p.rx * 1.3), ly = (-dx * s + dy * c) / (p.ry * 1.3); h -= p.depth * bump(Math.min(1, hyp(lx, ly))); } }
  return h;
}

// ---------------------------------------------------------------- map generation
// Themes weight which features appear; every map is a mix.
const THEMES = {
  Farmland:  { village: 3, field: 3, woods: 2, hill: 1.2, pond: 0.9, rocks: 0.6, ruin: 0.8 },
  Woodland:  { woods: 4.5, hill: 1.4, rocks: 1, pond: 1, village: 1, ruin: 0.8, field: 0.5 },
  Highlands: { hill: 3, rocks: 2.6, woods: 2.2, ruin: 1, pond: 0.6, village: 0.8, field: 0.4 },
  Lakeside:  { pond: 2.2, woods: 2.4, village: 1.5, field: 1.2, hill: 1, rocks: 0.6, ruin: 0.6 },
  Valley:    { woods: 2.6, rocks: 1.4, hill: 1.4, ruin: 1, village: 1.2, pond: 0.8, field: 0.6 },
  Badlands:  { rocks: 2.6, hill: 1.8, woods: 1.5, pond: 1.1, ruin: 1.2, village: 1 } // the Orcs' barren land (no crop fields)
};
// The big features (GEP 2026-12-17: "add more obstacles, lakes, mountains and forests"), per half: [fewest, most] mountains,
// lakes and forests; walls: a ridge along each edge of the lane (a valley between mountains); mid: what may sit in the middle.
const BIG = {
  Farmland:  { mtn: [1, 2], lake: [0, 1], forest: [1, 2], mid: { village: 1, woods: 1, lake: 0.7, mtn: 0.6, ruin: 0.5 } },
  Woodland:  { mtn: [1, 2], lake: [0, 1], forest: [2, 3], mid: { woods: 2, mtn: 0.8, lake: 0.6, ruin: 0.6 } },
  Highlands: { mtn: [2, 3], lake: [0, 1], forest: [1, 2], mid: { mtn: 2, rocks: 0.8, ruin: 0.6, woods: 0.6 } },
  Lakeside:  { mtn: [0, 1], lake: [1, 2], forest: [1, 2], mid: { lake: 2, woods: 0.8, village: 0.6, mtn: 0.4 } },
  Valley:    { mtn: [0, 1], lake: [0, 1], forest: [1, 2], mid: { mtn: 1, woods: 1, lake: 0.8, ruin: 0.5 }, walls: true },
  Badlands:  { mtn: [1, 2], lake: [1, 1], forest: [1, 2], mid: { rocks: 1, mtn: 1, lake: 0.6, ruin: 0.8 } }
};
// The lands of the rolling maps (GEP 2026-12-23), per half: roll: how high the swells stand; knoll, hill, back: [fewest, most] small
// knolls, hills and long whalebacks (all easy to walk over); butte: [fewest, most] lone rock stacks (nothing on the ground crosses)
const LIE = {
  Farmland:  { roll: 10, knoll: [2, 4], hill: [1, 2], back: [0, 1], butte: [2, 3] },
  Woodland:  { roll: 12, knoll: [2, 4], hill: [1, 3], back: [0, 1], butte: [2, 4] },
  Highlands: { roll: 14, knoll: [3, 5], hill: [2, 3], back: [1, 1], butte: [3, 5] },
  Lakeside:  { roll: 10, knoll: [2, 4], hill: [1, 2], back: [0, 1], butte: [2, 4] },
  Valley:    { roll: 13, knoll: [2, 4], hill: [2, 3], back: [0, 1], butte: [2, 3] },
  Badlands:  { roll: 12, knoll: [2, 4], hill: [1, 3], back: [0, 1], butte: [4, 6] }
};
// Race lands (GEP 2026-12-21): each half of the lane (each quarter of the island) is its own player's race's land. The race
// picks the half's theme (mostly its home one: Humanity's farmland, the Elves' forest, the Dwarves' highlands, the Orcs'
// badlands), and every land gets at least one mountain, one water (a lake or a pond) and one forest (place()'s guarantees).
// The view draws each land in its race's look (snow over the Dwarves' side, withered woods on the Orcs', ...).
const RACE_LAND = {
  human: { Farmland: 3, Lakeside: 1, Valley: 0.7 },
  elf:   { Woodland: 3, Lakeside: 1 },
  dwarf: { Highlands: 3, Valley: 1 },
  orc:   { Badlands: 3, Valley: 0.6 }
};
const LAND_NAME = { human: { Farmland: 'Human farmland', Lakeside: 'Human lakeland', Valley: 'Human vale' },
  elf: { Woodland: 'Elven forest', Lakeside: 'Elven lakes' }, dwarf: { Highlands: 'Dwarven highlands', Valley: 'Dwarven pass' },
  orc: { Badlands: 'Orc badlands', Valley: 'Orc gorge' } };
const landRace = r => RACE_LAND[r] ? r : 'human';
const SIZE = { woods: [60, 92], forest: [96, 128], village: [60, 80], field: [46, 62], hill: [80, 125], rocks: [26, 44], pond: [38, 58], ruin: [30, 36] };
const PAD_ROCKS = 44; // (a boulder field's circle is drawn wide round its stones, so it may sit closer)
const PAD_BUTTE = 58; // (a lone rock stack is short: a column parts round it, so it needs less room than a massif)
const PAD_IMP = 76; // the least gap between two things no ground unit passes (mountains, deep lakes, ponds, boulders): a tank column fits
function pickW(R, w) { let t = 0; for (const k in w) t += w[k]; let r = R() * t; for (const k in w) { r -= w[k]; if (r <= 0) return k; } return Object.keys(w)[0]; }

const OLD_THEMES = ['Farmland', 'Woodland', 'Highlands', 'Lakeside', 'Valley']; // a map with no races given (tests): as before race lands
function generate(seed, D) {
  if (D.kind === 'island') return generateIsland(seed, D);
  if (D.kind === 'valleys') return generateValleys(seed, D);
  const W = D.W, H = D.land || D.H, TOP = D.TOP, BOT = D.BOT, CXM = W / 2; // H: the land (the coast map's sea lies below it)
  const x0 = D.BASE_W + 100, x1 = W - D.BASE_W - 100; // obstacles stay clear of both bases and their wall lines
  const coast = D.kind === 'coast' ? coastSea(seed, D) : null;
  const lands = D.races ? [landRace(D.races[0]), landRace(D.races[1])] : null; // the left (blue) and right (red) players' races
  for (let attempt = 0; attempt < 14; attempt++) {
    const R = rng((Math.imul(seed | 0, 2654435761) ^ 0x5bd1e995) + attempt * 7919);
    // a map that fails the fairness checks is drawn again; after a few tries with fewer big features, and at last without them
    const lvl = attempt < 8 ? 0 : attempt < 11 ? 1 : 2, G = { W, H, TOP, BOT, CXM, x0, x1, open: D.open, seed: (seed | 0) * 16 + attempt, coast, rel: D.relief && !D.open };
    let map, theme;
    if (!lands) { theme = OLD_THEMES[Math.floor(R() * OLD_THEMES.length)]; map = layout(R, theme, G, lvl); map.name = map.name || theme; }
    else { // race lands: one theme per half (the same race on both sides: the old mirrored map in that race's land)
      const th = [pickW(R, RACE_LAND[lands[0]])]; th.push(lands[1] === lands[0] ? th[0] : pickW(R, RACE_LAND[lands[1]]));
      theme = th[0]; G.lands = true;
      map = lands[0] === lands[1] ? layout(R, theme, G, lvl) : joinLands(R, th, G, lvl);
      Object.assign(map, { lands, themes: th, asym: lands[0] !== lands[1] && !D.open });
      map.name = D.open ? 'Open field' : lands[0] === lands[1] ? LAND_NAME[lands[0]][th[0]] : LAND_NAME[lands[0]][th[0]] + ' v ' + LAND_NAME[lands[1]][th[1]];
    }
    map.seed = seed; map.theme = theme;
    if (lands && lvl === 0 && !landsOk(map)) continue; // (race lands: a land that found no room for its water or woods is drawn again)
    if (coast) { Object.assign(map, { H: D.H, land: H, kind: 'coast', sea: coast }); map.name += ' coast'; }
    if (G.rel) rolling(map, map.themes || [theme], G, lvl);
    rasterize(map);
    if (validate(map) || attempt === 13) { if (lands) map.attempt = attempt; return map; }
  }
}

// The coast map (GEP 2026-12-19: sea buildings and a navy, 1v1): the lane as it is, and a strait of open sea along its south
// side (sim.js COAST_H), and round behind both bases (backSea), off a gently wavy shore that keeps clear of the sea build tiles on the quay. It is drawn from its own
// random numbers, so the lane itself comes out as the inland map of the same seed (bar the odd tree or house on the beach).
// The strait is the island map's sea channel with no ford or island in it and its middle line just off the bottom edge.
function coastSea(seed, D) {
  const R = rng((Math.imul(seed | 0, 2246822519) ^ 0x3c6ef372) >>> 0), y = D.H + 24;
  const hw = y - D.land - 28 - R() * 6; // the shoreline (before its waves) runs 28-34 px below the land's edge
  return { coast: true, y, cx: D.W / 2, hw0: hw, hw1: hw, d0: 0, d1: 1, a1: 3 + R() * 3, f1: 0.006 + R() * 0.004, p1: R() * TAU,
    a2: 1 + R() * 2, f2: 0.017 + R() * 0.008, p2: R() * TAU, ford: null, isle: null, back: D.back ? backSea(R, D.back) : null };
}
// The island map (2v2): the sea, the ford and the island are drawn first, then a big mountain over the middle of the top half
// and the usual features in the top-left quarter; the quarter is mirrored to the right, then the top half to the bottom.
const ISLE_BIG = {
  Farmland:  { mtn: [0, 1], lake: [0, 1], forest: [1, 2] },
  Woodland:  { mtn: [0, 1], lake: [0, 1], forest: [2, 3] },
  Highlands: { mtn: [1, 2], lake: [0, 0], forest: [1, 2] },
  Lakeside:  { mtn: [0, 1], lake: [1, 1], forest: [1, 2] },
  Badlands:  { mtn: [0, 1], lake: [0, 1], forest: [1, 2] }
};
const ISLE_LAND = { human: { Farmland: 3, Lakeside: 1 }, elf: { Woodland: 3, Lakeside: 1 }, dwarf: { Highlands: 1 }, orc: { Badlands: 1 } };
function generateIsland(seed, D) {
  const W = D.W, H = D.H, TOP = D.TOP, BOT = D.BOT, CXM = W / 2, MIDY = H / 2;
  const x0 = D.BASE_W + 100, x1 = W - D.BASE_W - 100;
  // race lands: players 0 and 1 hold the top bases (blue left, red right), 2 and 3 the bottom ones; each quarter is its player's land
  const lands = D.races ? [0, 1, 2, 3].map(k => landRace(D.races[k] || D.races[k & 1])) : null, one = lands && lands.every(l => l === lands[0]);
  for (let attempt = 0; attempt < 14; attempt++) {
    const R = rng((Math.imul(seed | 0, 2654435761) ^ 0x2c1b3c6d) + attempt * 7919);
    const names = ['Farmland', 'Woodland', 'Highlands', 'Lakeside']; let th = lands ? null : [names[Math.floor(R() * names.length)]]; // (no races: as before)
    const lvl = attempt < 8 ? 0 : attempt < 11 ? 1 : 2;
    const sea = { y: MIDY, cx: CXM, hw0: 70 + R() * 10, hw1: 92 + R() * 6, d0: 250, d1: 640,
      a1: 5 + R() * 4, f1: 0.009 + R() * 0.006, p1: R() * TAU, a2: 2 + R() * 3, f2: 0.023 + R() * 0.01, p2: R() * TAU,
      ford: { x: CXM, y: MIDY, rx: 235 + R() * 35, ry: 150 + R() * 22, k4: 0.01 + R() * 0.03, k6: (R() - 0.5) * 0.06 },
      isle: { x: CXM, y: MIDY, rx: 118 + R() * 24, ry: 56 + R() * 12, k4: 0.05 + R() * 0.06, k6: (R() - 0.5) * 0.08 }, back: D.back ? backSea(R, D.back) : null };
    const top = Math.round(MIDY - sea.hw1 - 14); // the top half's plain ends at the sea
    const G = { W, H: top + 36, TOP, BOT: top, CXM, x0, x1, open: D.open, seed: (seed | 0) * 16 + attempt, isle: sea, R, lands: !!lands, rel: D.relief && !D.open };
    let map;
    if (lands) { let t = lands.map(l => pickW(R, ISLE_LAND[l])); if (one) t = t.map(() => t[0]); map = one ? layout(R, t[0], G, lvl) : joinIsle(R, t, G, lvl, H); Object.assign(map, { lands, themes: t, asym: !one && !D.open }); th = t; }
    else map = layout(R, th[0], G, lvl);
    const theme = th[0];
    Object.assign(map, { H, BOT, kind: 'island', sea, midY: MIDY, bdy: D.BASE_DY, band: H - D.BASE_DY - 2 * TOP });
    map.seed = seed; map.theme = theme; map.name = 'Island crossing (' + (lands && !one ? 'four lands' : lands ? LAND_NAME[lands[0]][theme] || theme : theme).toLowerCase() + ')';
    if (G.rel) rolling(map, map.themes || [theme], G, lvl);
    rasterize(map);
    if (validateIsle(map) || attempt === 13) { map.attempt = attempt; return map; }
  }
}

// The valleys (GEP 2026-12-28: "Make a 3v3 map with no water"): three bases a side, one below the other, and no water anywhere: no
// sea, no lakes, no ponds. A mountain ridge runs from the end of the map between every two neighbouring bases and on past their
// walls, so every player comes out of a valley of their own. Between the ridges' ends the middle lies open from top to bottom: there
// all the armies meet, and part again for the three enemy bases. A massif stands over the middle at the top and another at the
// bottom (as GEP drew it for the 2v2 map), so nobody marches straight along the edge of the map.
const VALE_BIG = {
  Farmland:  { mtn: [0, 1], lake: [0, 0], forest: [1, 2], mid: { village: 1.4, woods: 0.8, ruin: 0.8 } },
  Woodland:  { mtn: [0, 1], lake: [0, 0], forest: [2, 3], mid: { woods: 1.4, mtn: 0.6, ruin: 1 } },
  Highlands: { mtn: [1, 1], lake: [0, 0], forest: [1, 2], mid: { mtn: 1.2, rocks: 0.8, ruin: 1, village: 0.5 } },
  Badlands:  { mtn: [0, 1], lake: [0, 0], forest: [1, 2], mid: { rocks: 1, mtn: 0.8, ruin: 1.2 } }
};
const VALE_K = 0.72; // how thickly a valley is covered, against the lane: three armies a side cross the middle
const VALE_LAND = { human: 'Farmland', elf: 'Woodland', dwarf: 'Highlands', orc: 'Badlands' };
const VALE_NAME = { human: 'human farmland', elf: 'elven forest', dwarf: 'dwarven highlands', orc: 'orc badlands' };
const dryland = wts => { const w = Object.assign({}, wts); delete w.pond; return w; };
const VALE_WALL = 8, VALE_YARD = 90; // px past the wall ground that a base's side is shut off; the most a ridge may reach out from its middle line between two bases (their yards begin there)
// Between two bases, from the end of the map to just past their wall ground, a unit has no way through, however ragged the foot of
// the ridge is there: a base's rows end where the lane's do, so its walls close it from edge to edge.
function shutOff(map, x, y) {
  if (x >= map.x0 - VALE_WALL && x <= map.x1 + VALE_WALL) return false;
  const k = bandOf(map, y), top = map.TOP + k * map.bdy; return (k > 0 && y < top) || (k < map.bands - 1 && y > top + map.band);
}
function generateValleys(seed, D) {
  const W = D.W, H = D.H, TOP = D.TOP, BOT = D.BOT, CXM = W / 2, n = D.bases, dy = D.BASE_DY, band = H - (n - 1) * dy - 2 * TOP;
  const x0 = D.BASE_W + 100, x1 = W - D.BASE_W - 100, border = k => TOP + band / 2 + (k + 0.5) * dy;
  const lands = D.races ? Array.from({ length: 2 * n }, (_, k) => landRace(D.races[k] || D.races[k & 1])) : null, one = lands && lands.every(l => l === lands[0]); // by player: side + 2 * base
  for (let attempt = 0; attempt < 14; attempt++) {
    const R = rng((Math.imul(seed | 0, 2654435761) ^ 0x4d3a91f7) + attempt * 7919), lvl = attempt < 8 ? 0 : attempt < 11 ? 1 : 2;
    const names = Object.keys(VALE_BIG), any = names[Math.floor(R() * names.length)], th = Array.from({ length: 2 * n }, (_, k) => lands ? VALE_LAND[lands[k]] : any); // (no races, tests: one land for all)
    const G = { W, H, TOP, BOT, CXM, x0, x1, open: D.open, seed: (seed | 0) * 16 + attempt, lands: !!lands, rel: D.relief && !D.open };
    const map = valleyFrame(R, G, n, border), feats = [map.feats, map.feats.slice()]; delete map.feats; // (feats: what stands on the left and, turned over, on the right half)
    let asym = false, mid = null;
    // the valleys from the middle one outwards: the middle feature comes with the first (null: not laid out yet)
    const order = Array.from({ length: n }, (_, k) => k).sort((a, b) => Math.abs(a - (n - 1) / 2) - Math.abs(b - (n - 1) / 2) || a - b);
    if (!D.open) for (const k of order) {
      const y0 = k ? border(k - 1) : TOP, y1 = k < n - 1 ? border(k) : BOT, rim = [k ? -Infinity : TOP, k < n - 1 ? Infinity : BOT], same = th[2 * k] === th[2 * k + 1];
      const land = (side, r, centre) => layout(r, th[2 * k + side], Object.assign({}, G, { TOP: y0, BOT: y1, seed: G.seed + k * 101 + side * 57, vale: { feats: feats[side], rim }, keep: true }, centre ? { centre } : null), lvl);
      const done = (side, m) => { for (const f of m.feats) feats[side].push({ kind: f.kind === 'mtn' || f.kind === 'butte' ? f.kind : 'keep', x: f.x, y: f.y, r: f.r, imp: f.imp, center: true }); };
      const A = land(0, R, k === order[0] ? null : []); if (k === order[0]) mid = A.cfeats;
      const B = same ? A : land(1, rng(Math.imul(G.seed | 0, 2246822519) ^ (0x7f4a7c15 + k * 7919)), k === order[0] ? mid : []);
      if (!same) asym = true; done(0, A); done(1, B);
      placeInto(map, pickLists(A, () => true), W, false, false); // the left half with the middle, then the middle's own left pieces and the right land turned over
      const side = pickLists(A, o => o._c && (o.x == null || midX(W)(o))); side.walls = A.walls.filter(w => w._c); placeInto(map, side, W, true, false);
      placeInto(map, pickLists(B, o => !o._c && (o.x == null || midX(W)(o))), W, true, false);
    }
    finishLands(map);
    Object.assign(map, { kind: 'valleys', bands: n, bdy: dy, band }, lands ? { lands, themes: th, asym } : null);
    map.seed = seed; map.theme = th[0]; map.name = 'Three valleys' + (one ? ' (' + VALE_NAME[lands[0]] + ')' : '');
    if (G.rel) rolling(map, th, G, lvl);
    rasterize(map);
    if (validateValleys(map) || attempt === 13) { map.attempt = attempt; return map; }
  }
}
// The ridges and the two massifs: the same seen from both sides. map.feats: the room they take on the left half (layout keeps clear of it).
function valleyFrame(R, G, n, border) {
  const { W, H, TOP, BOT, CXM, x0 } = G, map = { W, H, TOP, BOT, x0, x1: G.x1, hills: [], mtns: [], ponds: [], trees: [], houses: [], rocks: [], walls: [], ruins: [], farms: [], props: [], woods: [], ver: 1 }, feats = map.feats = [];
  const part = (x, y, rx, ry, rot, k) => ({ x, y, rx, ry, rot, n1: R() * TAU, n2: R() * TAU, k: k || 0.6 + R() * 0.4 });
  const add = (parts, center) => { // (heights as in layout: every part a stack of its own height)
    for (const p of parts) if (p.x <= CXM) for (const c of [-1, -0.5, 0, 0.5, 1]) { const L = Math.abs(p.rx - p.ry), a = p.rot + (p.rx >= p.ry ? 0 : HALF_PI); feats.push({ kind: 'mtn', x: p.x + dcos(a) * L * c, y: p.y + dsin(a) * L * c, r: Math.min(p.rx, p.ry) * 1.26, imp: true, center: true }); }
    let top = 0; for (const p of parts) top = Math.max(top, p.k); if (G.rel) for (const p of parts) p.k /= top; else for (const p of parts) delete p.k;
    const m = { x: parts[0].x, y: parts[0].y, h: 25 + R() * 5, parts, center: !!center, steep: !!G.rel }; mtnBox(m); map.mtns.push(m); if (center) m._c = 1; return m;
  };
  const cliff = (m, x) => { // boulders fallen at the foot of its cliffs
    for (const p of m.parts) for (let t = 0; t < 2; t++) {
      if (R() < 0.45) continue; const a = R() * TAU, k = wob(p, a), lx = dcos(a) * k * p.rx, ly = dsin(a) * k * p.ry, c = dcos(p.rot), s = dsin(p.rot), q = { x: p.x + lx * c - ly * s, y: p.y + lx * s + ly * c, r: 6 + R() * 6 };
      if (q.x < x || q.x > CXM - q.r - 6 || q.y < TOP - 6 || q.y > BOT + 6 || map.mtns.some(o => mtnQ(o, q.x, q.y) < 0.97)) continue;
      map.rocks.push({ x: q.x, y: q.y, r: q.r, kind: Math.floor(R() * 3), rot: R() * TAU, foot: true });
    }
  };
  for (let b = 0; b < n - 1; b++) {
    const y = border(b), back = [], out = [];
    // between the yards: long stacks in a row, no wider than the room there
    for (let x = -70; x < x0 - 30;) { const rx = 98 + R() * 44, ry = 54 + R() * 12; back.push(part(x, y + (R() - 0.5) * 8, rx, ry, (R() - 0.5) * 0.1)); x += rx * (0.9 + R() * 0.22); }
    // past the walls: wider and wilder, first a shoulder right before them, and it ends in a few stacks that stand lower and lower
    const xe = x0 + 330 + R() * 100; let x = x0 + 34, yy = y;
    out.push(part(x, y, 92 + R() * 14, 94 + R() * 12, (R() - 0.5) * 0.3, 0.82 + R() * 0.18));
    while (x < xe) { const f = (x - x0) / (xe - x0), rx = 74 + R() * 42, ry = (64 + R() * 36) * (1 - 0.32 * f); x += rx * (0.78 + R() * 0.24); yy = y + (R() - 0.5) * 46; out.push(part(x, yy, rx, ry, (R() - 0.5) * 0.7, (1 - 0.35 * f) * (0.7 + R() * 0.3))); }
    const a = (R() - 0.5) * 1.5, r = 30 + R() * 14, last = out[out.length - 1]; out.push(part(last.x + (last.rx * 0.86 + r * 0.6) * dcos(a), last.y + (last.ry * 0.86 + r * 0.6) * dsin(a), r, r * (0.8 + R() * 0.2), R() * PI, 0.34 + R() * 0.16));
    add(back); const m = add(out); cliff(m, x0 + 24);
    // a heap of boulders between the wall ground's corners and the shoulder: nobody slips in beside a base's walls
    for (const s of [-1, 1]) for (let q = y + s * (VALE_YARD - 22); s * (y + s * 108 - q) > 6; ) { const r = 11 + R() * 5; q += s * r * 0.8; if (s * (q - y) + r > 110) break; map.rocks.push({ x: x0 - 20 + (R() - 0.5) * 12, y: q, r, kind: Math.floor(R() * 3), rot: R() * TAU, foot: true }); q += s * r * 0.7; }
  }
  for (const s of [1, -1]) { // the massifs over the middle: from the edge of the battlefield a good way in
    const Y = d => s > 0 ? TOP + d : BOT - d, twin = q => ({ x: 2 * CXM - q.x, y: q.y, rx: q.rx, ry: q.ry, rot: -q.rot, n1: -q.n1, n2: -q.n2, k: q.k }), flip = s > 0 ? 0 : PI;
    const parts = [{ x: CXM, y: Y(50 + R() * 34), rx: 130 + R() * 46, ry: 104 + R() * 28, rot: 0, n1: R() < 0.5 ? 0 : PI, n2: R() < 0.5 ? 0 : PI, k: 1 }], d = 140 + R() * 56;
    const q = part(CXM - d, Y(34 + R() * 44), 86 + R() * 36, 66 + R() * 28, (R() - 0.5) * 0.8 + flip * 0); parts.push(q, twin(q));
    if (R() < 0.75) { const o = part(q.x - 96 - R() * 44, Y(8 + R() * 28), 62 + R() * 28, 50 + R() * 22, (R() - 0.5) * 0.8); parts.push(o, twin(o)); }
    cliff(add(parts, true), x0);
  }
  // the ridges' twins on the right (the massifs are their own mirror image, but for the boulders at their foot)
  placeInto(map, pickLists(map, o => !o._c), W, true, false);
  return map;
}
// The valleys: each must stay wide enough between its ridges all the way across, and from every base of a side (both sides, where
// the lands differ) every movement type needs a fair route to all three enemy bases.
function validateValleys(map) {
  map.flow = []; map.flowVer = []; map.costVer = map.ver;
  const tc = map.cost[TRACK], n = map.bands, row = y => Math.floor(y / CELL);
  for (let b = 0; b < n; b++) {
    const ya = b ? row(borderAt(map, b - 1)) : map.cy0, yb = b < n - 1 ? row(borderAt(map, b)) - 1 : map.cy1, rows = yb - ya + 1;
    for (let cx = map.gx0; cx <= map.gx1; cx++) {
      let open = 0, run = 0, best = 0;
      for (let cy = ya; cy <= yb; cy++) if (tc[cy * map.nx + cx] < Infinity) { open++; run++; if (run > best) best = run; } else run = 0;
      if (open < rows * 0.34 || best < GAP_MIN) return false;
    }
  }
  for (let m = 0; m < NMOB; m++) {
    const limit = m === FOOT ? 1.5 : m === WHEEL ? 1.85 : 1.7;
    for (let side = 0; side < (map.asym ? 2 : 1); side++) for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) {
      const sx = side ? map.W - (map.x0 - 80) : map.x0 - 80, cxs = (sx / CELL) | 0, gxg = side ? (map.gx0 + 0.5) * CELL : (map.gx1 + 0.5) * CELL;
      const F = field(map, m, side, g).F, gy = map.TOP + g * map.bdy + map.band / 2, ya = map.TOP + b * map.bdy;
      let worst = 0, open = 0, k = 0;
      for (let y = ya + 30; y <= ya + map.band - 30; y += CELL) {
        const i = ((y / CELL) | 0) * map.nx + cxs; k++;
        if (F[i] < Infinity && map.cost[m][i] < Infinity) { open++; worst = Math.max(worst, F[i] / hyp(gxg - sx, gy - y)); }
      }
      if (open < k * 0.7 || worst > limit) return false;
    }
  }
  for (let m = 0; m < NMOB; m++) for (let side = 0; side < 2; side++) for (let g = 0; g < n; g++) field(map, m, side, g); // the rest, up front
  return true;
}

// The swells under the whole map: as high on both sides (the mean of the lands' own), whatever the lands.
function rolling(map, themes, G, lvl) {
  let h = 0; for (const t of themes) h += LIE[t].roll / themes.length;
  map.roll = { h, L: 330 + hash3(G.seed, 5, 1) * 90, s: Math.imul(G.seed, 7919) + 77, x0: map.x0 - 50, x1: map.x1 + 50 };
  levelPads(map);
}

// Features are placed in the left half (and one optional centre feature straddling the middle), then mirrored.
function layout(R, theme, G, lvl) {
  const { W, H, TOP, BOT, CXM, x0 } = G, MIDY = (TOP + BOT) / 2;
  const map = { W, H, TOP, BOT, x0: G.x0, x1: G.x1, hills: [], mtns: [], ponds: [], trees: [], houses: [], rocks: [], walls: [], ruins: [], farms: [], props: [], woods: [], ver: 1, theme };
  if (G.open) { map.name = 'Open field'; return map; } // no features at all (tests, or a plain match)
  const wts = G.vale ? dryland(THEMES[theme]) : THEMES[theme], big = G.vale ? VALE_BIG[theme] : G.isle ? ISLE_BIG[theme] : BIG[theme], feats = [], K = (BOT - TOP) / 320 * (G.vale ? VALE_K : G.isle ? 0.8 : 1); // K: lane depth against the old 7-row lane (320), so a wider lane gets as much cover per acre (an island quarter shares its room with the ford and the big mountain)
  const cnt = ([a, b]) => { const n = a + Math.floor(R() * (b - a + 1)); return lvl >= 2 ? 0 : lvl ? Math.max(0, n - 1) : n; };
  // clear of what is already placed: pad between outlines, PAD_IMP between two impassable ones, woods may run into woods;
  // mirrored twins keep apart too
  const clearOf = (x, y, r, pad, imp, kind) => feats.every(f => hyp(f.x - x, f.y - y) >= f.r + r + (imp && f.imp ? Math.max(pad, kind === 'rocks' || f.kind === 'rocks' ? PAD_ROCKS : kind === 'butte' || f.kind === 'butte' ? PAD_BUTTE : PAD_IMP) : kind === 'woods' && (f.kind === 'woods' || f.kind === 'mtn' || f.kind === 'butte') ? -10 : pad)) && (x >= CXM - 1 || Math.abs(CXM - x) >= r + (imp ? PAD_IMP / 2 : 26));
  // an impassable feature either runs off the edge of the lane or leaves a full gap to it (no slit that traps a column); it
  // may reach a little past the lane, not into the woods round the battlefield
  const [eT, eB] = G.vale ? G.vale.rim : [TOP, BOT]; // (a valley is bounded by the battlefield's edge or by nothing at all: its ridges are in feats)
  const edgeOk = (y, r) => (y - r <= eT + 6 || y - r >= eT + PAD_IMP) && ((!G.isle && y + r >= eB - 6) || y + r <= eB - PAD_IMP) && y - r >= -36 && y + r <= H + 36; // (on the island nothing impassable runs into the sea)
  // a wobbly ellipse as a row of circles along its long axis (spacing checks), and its half height (edge checks)
  const caps = (p, w) => {
    const long = p.rx >= p.ry, a = p.rot + (long ? 0 : HALF_PI), L = Math.abs(p.rx - p.ry), r = Math.min(p.rx, p.ry) * w * 1.05, out = [];
    for (const t of [-1, -0.5, 0, 0.5, 1]) out.push({ x: p.x + dcos(a) * L * t, y: p.y + dsin(a) * L * t, r });
    return out;
  };
  const halfH = (p, w) => Math.sqrt((p.rx * dsin(p.rot)) ** 2 + (p.ry * dcos(p.rot)) ** 2) * w;
  // hills first: they shape the ground under everything else (and never block)
  const lie = G.rel ? LIE[theme] : null, some = ([a, b]) => a + Math.floor(R() * (b - a + 1));
  if (lie) {
    // the rolling maps: a whaleback or two, hills, then knolls in the room that is left (they may lap over each other's feet)
    const put = (n, rx, ry, hh, flat, gap) => {
      for (let k = 0, tries = 0; k < n && tries < 30; tries++) {
        const a = rx[0] + R() * (rx[1] - rx[0]), b = a * (ry[0] + R() * (ry[1] - ry[0])), r = a * 1.21, x = x0 + r * 0.7 + R() * Math.max(0, CXM - x0 - r * 1.5), y = TOP + 10 + R() * (BOT - TOP - 20);
        if (map.hills.some(h => hyp(h.x - x, h.y - y) < (h.r + r) * gap)) continue;
        map.hills.push({ x, y, r, rx: a, ry: b, rot: (R() - 0.5) * 2.4, n1: R() * TAU, n2: R() * TAU, f: R() * flat, h: hh[0] + R() * (hh[1] - hh[0]) }); k++;
      }
    };
    put(some(lie.back), [130, 185], [0.32, 0.42], [7, 11], 0.2, 0.55);
    put(some(lie.hill), [82, 128], [0.68, 1], [9, 15], 0.32, 0.6);
    put(some(lie.knoll), [36, 62], [0.7, 1], [5, 8.5], 0.25, 0.75);
  }
  const nh = lie ? 0 : Math.round((wts.hill || 1) * (0.6 + R() * 0.8) * K);
  for (let k = 0, tries = 0; k < nh && tries < 40; tries++) {
    const r = SIZE.hill[0] + R() * (SIZE.hill[1] - SIZE.hill[0]), center = k === 0 && R() < 0.3 && !G.isle && !G.centre;
    const x = center ? CXM : x0 + r * 0.8 + R() * Math.max(0, CXM - x0 - r * 1.8), y = TOP + 40 + R() * (BOT - TOP - 80);
    if (map.hills.some(h => hyp(h.x - x, h.y - y) < (h.r + r) * 0.8)) continue;
    map.hills.push({ x, y, r, h: 11 + R() * (HILL_H - 11) }); k++;
  }
  // mountains: a ridge of 2-4 wobbly ellipses along a line
  const ridge = (x, y, len, wid, ang) => {
    const n = 2 + Math.floor(len / 85), parts = [];
    for (let k = 0; k < n; k++) {
      const t = k / (n - 1) - 0.5, j = (R() - 0.5) * wid * 0.6, rx = wid * (1 + R() * 0.5), ry = wid * (0.72 + R() * 0.3);
      parts.push({ x: x + dcos(ang) * len * t - dsin(ang) * j, y: y + dsin(ang) * len * t + dcos(ang) * j, rx, ry, rot: ang + (R() - 0.5) * 0.7, n1: R() * TAU, n2: R() * TAU });
    }
    if (G.rel) for (const p of parts) p.k = 0.62 + R() * 0.38; // (a massif: stacks of different heights grown together)
    return parts;
  };
  const partsOk = (parts, half, w) => parts.every(p => edgeOk(p.y, halfH(p, w)) && caps(p, w).every(c => (!half || (c.x - c.r >= x0 + 10 && c.x <= CXM - c.r - PAD_IMP / 2)) && clearOf(c.x, c.y, c.r, 40, true)));
  const addMtn = (parts, x, y, center) => {
    for (const p of parts) for (const c of caps(p, 1.2)) feats.push({ kind: 'mtn', x: c.x, y: c.y, r: c.r, imp: true });
    const m = { x, y, h: 20 + R() * 8, parts, center: !!center };
    if (G.rel) { m.steep = true; m.h = 24 + R() * 6; let top = 0; for (const p of parts) top = Math.max(top, p.k = p.k || 0.7 + hash3(p.y | 0, Math.abs(p.x - CXM) | 0, G.seed) * 0.3); for (const p of parts) p.k /= top; }
    mtnBox(m); map.mtns.push(m); // (the view's crags top out under the fog layer)
    if (center) m._c = 1;
  };
  if (G.vale) feats.push(...G.vale.feats); // the ridges, the massifs and the lands laid out before this one
  const nf0 = feats.length;
  if (G.centre) for (const f of G.centre) feats.push(f); // race lands: the shared middle (centre feature, the island's ford and big mountain) came with the first land
  else if (G.isle) {
    // the island map: the shallows and the way up to them stay clear; a big mountain stands over the middle of the top half, so
    // everything heading across funnels past the middle (GEP's sketch)
    const fd = G.isle.ford;
    for (const c of caps({ x: fd.x, y: fd.y, rx: fd.rx, ry: fd.ry, rot: 0 }, 1.1)) feats.push({ kind: 'ford', x: c.x, y: c.y, r: c.r });
    for (let tries = 0; tries < 12; tries++) {
      const yc = TOP + 60 + R() * 40, parts = [{ x: CXM, y: yc, rx: 150 + R() * 50, ry: 118 + R() * 32, rot: 0, n1: R() < 0.5 ? 0 : PI, n2: R() < 0.5 ? 0 : PI }];
      const d = 150 + R() * 60, q = { x: CXM - d, y: TOP + 40 + R() * 50, rx: 90 + R() * 40, ry: 70 + R() * 30, rot: (R() - 0.5) * 0.8, n1: R() * TAU, n2: R() * TAU };
      parts.push(q, { x: CXM + d, y: q.y, rx: q.rx, ry: q.ry, rot: -q.rot, n1: -q.n1, n2: -q.n2 });
      if (R() < 0.7) { const o = { x: q.x - 110 - R() * 50, y: TOP + 10 + R() * 30, rx: 70 + R() * 30, ry: 55 + R() * 25, rot: (R() - 0.5) * 0.8, n1: R() * TAU, n2: R() * TAU }; parts.push(o, { x: 2 * CXM - o.x, y: o.y, rx: o.rx, ry: o.ry, rot: -o.rot, n1: -o.n1, n2: -o.n2 }); }
      const foot = Math.max(...parts.map(p => p.y + halfH(p, 1.2)));
      if (foot > fd.y - fd.ry * 1.12 - 150 || !parts.every(p => edgeOk(p.y, halfH(p, 1.2)))) continue; // (it straddles the middle by design: no partsOk)
      addMtn(parts, CXM, yc, true);
      const yb = fd.y - fd.ry; feats.push({ kind: 'keep', x: CXM - 40, y: (foot + yb) / 2, r: Math.max(40, (yb - foot) / 2) }); // the pass below it
      break;
    }
  } else if (R() < 0.75) { // an optional centre feature, symmetric by construction (a centre part has no turn and no wobble phase; side parts are mirrored)
    let kind = pickW(R, lvl >= 2 ? wts : big.mid); if (kind === 'field') kind = 'woods';
    const y = MIDY + (R() - 0.5) * 140;
    if (kind === 'mtn' && lvl < 2) {
      const wid = 34 + R() * 14, tall = R() < 0.5, d = 40 + R() * 50, j = (R() - 0.5) * 40, side = R() < 0.6;
      const parts = [{ x: CXM, y, rx: wid * (tall ? 0.85 : 1.35), ry: wid * (tall ? 1.35 : 0.8), rot: 0, n1: 0, n2: 0 }];
      if (side) { const q = { x: CXM - d, y: y + j, rx: wid * (0.9 + R() * 0.3), ry: wid * (0.6 + R() * 0.25), rot: (R() - 0.5) * 0.8, n1: R() * TAU, n2: R() * TAU }; parts.push(q, { x: CXM + d, y: q.y, rx: q.rx, ry: q.ry, rot: -q.rot, n1: -q.n1, n2: -q.n2 }); }
      if (partsOk(parts, false, 1.2)) addMtn(parts, CXM, y, true);
    } else if (kind === 'lake' && lvl < 2) {
      const p = { x: CXM, y, rx: 70 + R() * 40, ry: 0, rot: 0, n1: 0, n2: 0, a2: 0.06 + R() * 0.1, n3: 0, depth: 8, deep: 0.6, lake: true }; p.ry = p.rx * (0.55 + R() * 0.25);
      if (partsOk([p], false, 1.2 + p.a2)) { p._c = 1; map.ponds.push(p); for (const c of caps(p, 1.2 + p.a2)) feats.push({ kind: 'lake', x: c.x, y: c.y, r: c.r, imp: true, center: true }); }
    } else if (kind !== 'hill' && SIZE[kind]) { const r = SIZE[kind][0] + R() * (SIZE[kind][1] - SIZE[kind][0]); feats.push({ kind, x: CXM, y, r, center: true, imp: kind === 'rocks' || kind === 'pond' }); }
  }
  const cfeats = feats.slice(nf0); // what the middle holds (the other land is laid out round the same)
  // race lands: every land has a mountain, a forest and some water (GEP 2026-12-21), unless the middle already gives it one
  const must = G.lands && lvl < 2 && !G.open, midHas = k => cfeats.some(f => f.kind === k);
  // ridges along both edges of the lane (a valley), then the other mountains: some lean on an edge, most stand in the lane
  const nWall = big.walls && lvl < 2 ? 2 : 0, nM = Math.max(cnt(big.mtn), must && !midHas('mtn') && !nWall && !G.vale ? 1 : 0);
  for (let k = 0, tries = 0; k < nWall + nM && tries < 80; tries++) {
    const edge = k < nWall ? (k ? 1 : -1) : R() < 0.35 ? (R() < 0.5 || G.isle ? -1 : 1) : 0;
    const len = edge ? 150 + R() * 150 : 80 + R() * 130, wid = edge ? 36 + R() * 16 : 34 + R() * 18, ang = edge ? (R() - 0.5) * 0.5 : (R() - 0.5) * 1.9;
    const x = x0 + 20 + len / 2 + wid + R() * Math.max(0, CXM - x0 - len - 2 * wid - 90);
    const y = edge < 0 ? TOP + wid * (R() * 0.55 - 0.2) : edge > 0 ? BOT - wid * (R() * 0.55 - 0.2) : TOP + 120 + R() * (BOT - TOP - 240);
    const parts = ridge(x, y, len, wid, ang);
    if (!partsOk(parts, true, 1.2)) continue;
    addMtn(parts, x, y); k++;
  }
  // lakes: big wobbly water with a deep middle that only walkers wade
  const nL = cnt(big.lake);
  for (let k = 0, tries = 0; k < nL && tries < 80; tries++) {
    const rx = 84 + R() * 48, ry = rx * (0.5 + R() * 0.25), edge = R() < 0.3 ? (R() < 0.5 || G.isle ? -1 : 1) : 0, rot = (R() - 0.5) * 0.7;
    const x = x0 + 20 + rx * 1.3 + R() * Math.max(0, CXM - x0 - 2.6 * rx - 70), y = edge < 0 ? TOP + ry * (0.1 + R() * 0.3) : edge > 0 ? BOT - ry * (0.1 + R() * 0.3) : TOP + 60 + ry + R() * Math.max(0, BOT - TOP - 120 - 2 * ry);
    const p = { x, y, rx, ry, rot, n1: R() * TAU, n2: R() * TAU, a2: 0.06 + R() * 0.12, n3: R() * TAU, depth: 8, deep: 0.6, lake: true };
    if (!partsOk([p], true, 1.2 + p.a2)) continue;
    map.ponds.push(p); for (const c of caps(p, 1.2 + p.a2)) feats.push({ kind: 'lake', x: c.x, y: c.y, r: c.r, imp: true }); k++;
  }
  // every map has a village on each side (houses are the most fun thing to fight over and knock down), placed before the
  // forests take the room
  for (let tries = 0; tries < 70 && !feats.some(f => f.kind === 'village' && !f.center); tries++) {
    const r = (SIZE.village[0] + R() * (SIZE.village[1] - SIZE.village[0])) * (tries > 35 ? 0.8 : 1), x = x0 + r + R() * (CXM - 30 - 2 * r - x0), y = TOP + r * 0.45 + R() * (BOT - TOP - r * 0.9);
    if (x <= CXM - r - 26 && clearOf(x, y, r, 28)) feats.push({ kind: 'village', x, y, r });
  }
  // race lands: a pond if this land has no water yet (before the forests and the small features take the room)
  if (must && !G.vale && !feats.some(f => f.kind === 'pond' || f.kind === 'lake')) for (let tries = 0; tries < 120; tries++) {
    const r = (SIZE.pond[0] + R() * (SIZE.pond[1] - SIZE.pond[0])) * (tries > 60 ? 0.75 : 1), x = x0 + r + R() * (CXM - 30 - r - x0 - r), y = TOP + r * 0.45 + R() * (BOT - TOP - r * 0.9);
    if (x > CXM - r - 26 || !clearOf(x, y, r, 28, true, 'pond') || !edgeOk(y, r * 0.75)) continue;
    feats.push({ kind: 'pond', x, y, r, imp: true }); break;
  }
  // forests: a few big woods
  const nF = Math.max(cnt(big.forest), must ? 1 : 0);
  for (let k = 0, tries = 0; k < nF && tries < 60; tries++) {
    const r = (SIZE.forest[0] + R() * (SIZE.forest[1] - SIZE.forest[0])) * (must && tries > 30 ? 0.7 : 1), x = x0 + r * 0.8 + R() * Math.max(0, CXM - 30 - 1.8 * r - x0), y = TOP + r * 0.2 + R() * (BOT - TOP - r * 0.4);
    if (x > CXM - r - 26 || !clearOf(x, y, r, 26, false, 'woods')) continue;
    feats.push({ kind: 'woods', x, y, r, big: true }); k++;
  }
  // lone rock stacks of every size, some with a smaller one grown to their side (GEP 2026-12-23)
  const nB = lie && lvl < 2 ? Math.max(1, some(lie.butte) - lvl - (G.isle ? 1 : 0)) : 0;
  for (let k = 0, tries = 0; k < nB && tries < 90; tries++) {
    const r = 15 + 21 * R() * R() + (R() < 0.3 ? 8 : 0), x = x0 + 10 + r + R() * (CXM - x0 - 60 - 2 * r), y = TOP + r * 0.2 + R() * (BOT - TOP - r * 0.4), parts = [{ x, y, rx: r, ry: r * (0.74 + R() * 0.26), rot: R() * PI, n1: R() * TAU, n2: R() * TAU, k: 1 }];
    if (r > 18 && R() < 0.55) { const a = R() * TAU, r2 = r * (0.5 + R() * 0.25), d = r * 0.72 + r2 * 0.3; parts.push({ x: x + dcos(a) * d, y: y + dsin(a) * d, rx: r2, ry: r2 * (0.75 + R() * 0.25), rot: R() * PI, n1: R() * TAU, n2: R() * TAU, k: 0.5 + R() * 0.25 }); }
    if (!parts.every(p => p.x > x0 + p.rx && p.x < CXM - p.rx - PAD_IMP / 2 && edgeOk(p.y, p.rx * 1.2) && clearOf(p.x, p.y, p.rx * 1.15, 24, true, 'butte'))) continue;
    for (const p of parts) feats.push({ kind: 'butte', x: p.x, y: p.y, r: p.rx * 1.15, imp: true });
    const m = { x, y, h: Math.min(28, 13 + r * (0.36 + R() * 0.12)), parts, center: false, steep: true, butte: true }; mtnBox(m); map.mtns.push(m); k++;
  }
  const want = Math.round((7 + Math.floor(R() * 4)) * K), kinds = Object.assign({}, wts); delete kinds.hill;
  for (let tries = 0; feats.filter(f => !f.center && f.kind !== 'mtn' && f.kind !== 'butte' && f.kind !== 'lake' && !f.big).length < want && tries < 220; tries++) { // (the village counts)
    const kind = pickW(R, kinds);
    const r = (SIZE[kind][0] + R() * (SIZE[kind][1] - SIZE[kind][0])) * (tries > 130 ? 0.75 : 1), imp = kind === 'rocks' || kind === 'pond'; // smaller ones fill the last gaps
    const x = x0 + r + R() * (CXM - 30 - r - x0 - r), edge = kind === 'woods' || kind === 'rocks' ? 0.25 : 0.45;
    const y = TOP + r * edge + R() * (BOT - TOP - 2 * r * edge);
    if (x > CXM - r - 26 || !clearOf(x, y, r, 28, imp, kind) || (imp && !edgeOk(y, r * 0.75))) continue;
    feats.push({ kind, x, y, r, imp });
  }
  // lone trees and small copses dotted over the open ground
  const lone = Math.round((6 + Math.floor(R() * 7)) * K);
  for (let k = 0, tries = 0; k < lone && tries < 90; tries++) {
    const x = x0 + 10 + R() * (CXM - x0 - 30), y = TOP + 14 + R() * (BOT - TOP - 28);
    if (!clearOf(x, y, 12, 18)) continue;
    feats.push({ kind: 'lone', x, y, r: 12 }); k++;
  }
  // single boulders strewn over the open ground (own random stream, so the rest of the map is the same with or without them)
  const RB = rng(Math.imul(G.seed, 40503) + 13), nb = Math.round((5 + Math.floor(RB() * 5)) * K);
  for (let k = 0, tries = 0; k < nb && tries < 140; tries++) {
    const r = 8 + RB() * 6, x = x0 + 10 + r + RB() * (CXM - x0 - 50 - 2 * r), y = TOP + 16 + r + RB() * (BOT - TOP - 32 - 2 * r);
    if (!clearOf(x, y, r, 22, true, 'rocks')) continue;
    feats.push({ kind: 'boulder', x, y, r, imp: true }); k++;
  }
  const LISTS = ['trees', 'houses', 'rocks', 'walls', 'ruins', 'farms', 'props', 'woods', 'ponds'];
  for (const f of feats) {
    if (G.centre && G.centre.includes(f)) continue; // (built by the first land)
    const n0 = f.center && LISTS.map(k => map[k].length);
    BUILD[f.kind](R, map, f, G);
    if (n0) LISTS.forEach((k, i) => { for (let j = n0[i]; j < map[k].length; j++) map[k][j]._c = 1; });
  }
  // boulders fallen at the foot of the cliffs
  for (const m of map.mtns) for (const p of m.parts) {
    if (R() < 0.35) continue;
    const a = R() * TAU, k = wob(p, a), lx = dcos(a) * k * p.rx, ly = dsin(a) * k * p.ry, c = dcos(p.rot), s = dsin(p.rot);
    const x = p.x + lx * c - ly * s, y = p.y + lx * s + ly * c, r = 6 + R() * 5;
    if (y < TOP - 6 || y > BOT + 6 || (m.center && x > CXM - r - 6) || mtnQ(m, x, y) < 0.97) continue;
    const rk = { x, y, r, kind: Math.floor(R() * 3), rot: R() * TAU, foot: true }; if (m.center) rk._c = 1; map.rocks.push(rk);
  }
  if (G.vale) map.feats = feats.slice(G.vale.feats.length);
  if (G.keep) { map.cfeats = cfeats; return map; } // race lands: joined with the other lands (joinLands, joinIsle) instead of mirrored
  mirror(map, G, R);
  return map;
}

const treeKind = (R, theme) => { const pine = theme === 'Highlands' ? 0.75 : theme === 'Woodland' ? 0.45 : theme === 'Lakeside' ? 0.35 : theme === 'Badlands' ? 0.3 : 0.2; return R() < pine ? 'pine' : R() < 0.12 ? 'old' : 'leaf'; };
function plantTrees(R, map, f, blob, spacing, half) {
  const minX = Math.min(...blob.map(c => c.x - c.r)), maxX = Math.max(...blob.map(c => c.x + c.r));
  const minY = Math.min(...blob.map(c => c.y - c.r)), maxY = Math.max(...blob.map(c => c.y + c.r));
  const got = [];
  for (let y = minY; y <= maxY; y += spacing * 0.87) for (let x = minX; x <= maxX; x += spacing) {
    const px = x + (R() - 0.5) * spacing * 0.7 + ((Math.round((y - minY) / (spacing * 0.87)) % 2) ? spacing / 2 : 0), py = y + (R() - 0.5) * spacing * 0.6;
    if (half && px > map.W / 2 - 3) continue;
    if (!inBlob(blob, px, py, -5) || py < map.TOP - 20 || py > map.BOT + 20) continue;
    if (map.mtns.some(m => mtnQ(m, px, py) < 1.04)) continue; // a wood running up to a mountain stops at the foot of the cliff
    if (got.some(t => hyp(t.x - px, t.y - py) < spacing * 0.72)) continue;
    const edge = !inBlob(blob, px, py, -16);
    got.push({ x: px, y: py, kind: treeKind(R, map.theme), s: (edge ? 0.78 : 0.92) + R() * 0.3, rot: R() * 6.283 });
  }
  return got;
}
const BUILD = {
  mtn() {}, butte() {}, lake() {}, ford() {}, keep() {}, // placed in layout() (ford, keep: the island map's clear ground)
  woods(R, map, f) {
    // a forest (f.big) is a wider spread of more clumps, its trees a little further apart
    const blob = [], n = f.big ? 4 + Math.floor(R() * 3) : 2 + Math.floor(R() * 3), spread = f.big ? 0.55 : 0.42;
    for (let k = 0; k < n; k++) { const a = R() * 6.283, d = f.r * spread * R(); blob.push({ x: f.x + dcos(a) * d * (f.center ? 0 : 1.3), y: f.y + dsin(a) * d, r: f.r * (f.big ? 0.4 + R() * 0.2 : 0.48 + R() * 0.24) }); }
    if (f.center) for (const c of blob.slice()) if (Math.abs(c.x - map.W / 2) > 1) blob.push({ x: map.W - c.x, y: c.y, r: c.r });
    const trees = plantTrees(R, map, f, blob, (f.big ? 21 : 19) * (map.theme === 'Badlands' ? 1.3 : 1), f.center); // (the Orcs' withered woods stand thinner)
    map.woods.push({ blob, x: f.x, y: f.y, r: f.r, center: !!f.center, big: !!f.big });
    for (const t of trees) map.trees.push(t);
    // undergrowth: a few boulders in big woods
    if (f.r > 70 && R() < 0.4) { const a = R() * 6.283, x = f.x + dcos(a) * f.r * 0.3, y = f.y + dsin(a) * f.r * 0.3; if (!f.center || x < map.W / 2 - 14) map.rocks.push({ x, y, r: 9 + R() * 4, kind: Math.floor(R() * 3), rot: R() * 6.283 }); }
  },
  lone(R, map, f) {
    if (R() < 0.35) { // a small copse of 2-4 trees
      const n = 2 + Math.floor(R() * 3), blob = [{ x: f.x, y: f.y, r: 22 }];
      map.woods.push({ blob, x: f.x, y: f.y, r: 22 });
      for (let k = 0; k < n; k++) { const a = k * 6.283 / n + R(), d = 8 + R() * 6; map.trees.push({ x: f.x + dcos(a) * d, y: f.y + dsin(a) * d, kind: treeKind(R, map.theme), s: 0.85 + R() * 0.3, rot: R() * 6.283 }); }
    } else {
      map.woods.push({ blob: [{ x: f.x, y: f.y, r: 9 }], x: f.x, y: f.y, r: 9, lone: true });
      map.trees.push({ x: f.x, y: f.y, kind: R() < 0.3 ? 'old' : treeKind(R, map.theme), s: 1 + R() * 0.25, rot: R() * 6.283, lone: true });
    }
  },
  village(R, map, f) {
    const n = f.center ? 2 : 3 + Math.floor(R() * 3), a0 = R() * 6.283, placed = [];
    const styles = ['cottage', 'farmhouse', 'barn', 'townhouse'];
    for (let k = 0, tries = 0; k < n && tries < 30; tries++) {
      const a = f.center ? (k === 0 ? PI : PI) + (R() - 0.5) * 1.2 + k * 1.5 : a0 + k * 6.283 / n + (R() - 0.5) * 0.5;
      const rho = f.r * (0.45 + R() * 0.2), x = f.x + dcos(a) * rho * 1.15, y = clamp(f.y + dsin(a) * rho, map.TOP + 18, map.BOT - 18);
      if (f.center && x > map.W / 2 - 26) continue;
      const style = styles[Math.floor(R() * styles.length)], big = style === 'barn' || style === 'farmhouse';
      const w = big ? 40 + R() * 6 : 32 + R() * 6, d = big ? 26 + R() * 4 : 22 + R() * 4;
      const rot = (Math.abs(dcos(a)) > 0.7 ? PI / 2 : 0) + (R() - 0.5) * 0.24;
      const h = { x, y, w, d, rot, style, roof: Math.floor(R() * 3) };
      if (placed.some(o => hyp(o.x - x, o.y - y) < (o.w + w) / 2 + 22)) continue;
      placed.push(h); k++;
    }
    for (const h of placed) map.houses.push(h);
    // yard clutter (cosmetic): a well or cart in the middle, hay, barrels
    const centerProps = ['well', 'cart', 'hay', 'stall'];
    if (!f.center) map.props.push({ kind: centerProps[Math.floor(R() * centerProps.length)], x: f.x, y: f.y, rot: R() * 6.283 });
    for (const h of placed) if (R() < 0.6) { const a = R() * 6.283; map.props.push({ kind: R() < 0.5 ? 'hay' : 'barrels', x: h.x + dcos(a) * (h.w / 2 + 9), y: h.y + dsin(a) * (h.d / 2 + 9), rot: R() * 6.283 }); }
    // a garden wall off one or two houses
    for (const h of placed) if (R() < 0.45) {
      const c = dcos(h.rot), s = dsin(h.rot), side = R() < 0.5 ? -1 : 1, L = 26 + R() * 18;
      const ax = h.x + c * h.w / 2 * side - s * h.d / 2, ay = h.y + s * h.w / 2 * side + c * h.d / 2;
      const bx = ax + c * L * side, by = ay + s * L * side;
      if (!f.center || Math.max(ax, bx) < map.W / 2 - 8) map.walls.push({ x0: ax, y0: ay, x1: bx, y1: by, kind: R() < 0.5 ? 'stone' : 'fence' });
    }
  },
  field(R, map, f) { // a walled crop field: walls on three sides, a gate in one of them
    const w = f.r * (1.4 + R() * 0.3), d = f.r * (1.0 + R() * 0.25), rot = (R() - 0.5) * 0.35, kind = R() < 0.5 ? 'stone' : R() < 0.5 ? 'hedge' : 'fence';
    const crop = ['wheat', 'corn', 'pumpkin', 'cabbage'][Math.floor(R() * 4)];
    map.farms.push({ x: f.x, y: f.y, w, d, rot, crop });
    const c = dcos(rot), s = dsin(rot), P = (lx, ly) => [f.x + lx * c - ly * s, f.y + lx * s + ly * c];
    const corners = [P(-w / 2, -d / 2), P(w / 2, -d / 2), P(w / 2, d / 2), P(-w / 2, d / 2)];
    const open = Math.floor(R() * 4), gateSide = (open + 1 + Math.floor(R() * 3)) % 4;
    for (let k = 0; k < 4; k++) {
      if (k === open) continue;
      const [ax, ay] = corners[k], [bx, by] = corners[(k + 1) % 4];
      if (k === gateSide) { // two pieces with a gap for a gate
        const g0 = 0.38 + R() * 0.1, g1 = g0 + 0.22;
        map.walls.push({ x0: ax, y0: ay, x1: ax + (bx - ax) * g0, y1: ay + (by - ay) * g0, kind });
        map.walls.push({ x0: ax + (bx - ax) * g1, y0: ay + (by - ay) * g1, x1: bx, y1: by, kind });
      } else map.walls.push({ x0: ax, y0: ay, x1: bx, y1: by, kind });
    }
  },
  boulder(R, map, f) { map.rocks.push({ x: f.x, y: f.y, r: f.r, kind: (f.x * 7 + f.y * 3 | 0) % 3, rot: f.x * 0.37 + f.y * 0.11 }); }, // (no draws from R: see layout)
  rocks(R, map, f) {
    const n = 2 + Math.floor(R() * 3);
    for (let k = 0; k < n; k++) {
      const a = R() * 6.283, d = k ? f.r * (0.3 + R() * 0.45) : 0, r = k ? 9 + R() * 9 : 15 + R() * 8;
      const x = f.x + dcos(a) * d * (f.center ? 0.6 : 1), y = f.y + dsin(a) * d;
      if (f.center && k && x > map.W / 2 - r) continue;
      map.rocks.push({ x, y, r, kind: Math.floor(R() * 3), rot: R() * 6.283 });
    }
  },
  pond(R, map, f) {
    // a centre pond keeps the wobble phases at 0, which makes its outline mirror-symmetric
    map.ponds.push({ x: f.x, y: f.y, rx: f.r, ry: f.r * (0.55 + R() * 0.2), rot: f.center ? 0 : (R() - 0.5) * 0.6, n1: f.center ? 0 : R() * 6.283, n2: f.center ? 0 : R() * 6.283, depth: 5 });
  },
  ruin(R, map, f) { map.ruins.push({ x: f.x, y: f.y, w: 46 + R() * 8, d: 30 + R() * 6, rot: f.center ? 0 : (R() - 0.5) * 0.5, style: R() < 0.5 ? 'chapel' : 'tower' }); }
};
// mirror everything left of the middle to the right half
function mirror(map, G, R) {
  if (G.isle || G.coast) dryOut(map, G.isle || G.coast);
  const W = G.W, M = x => W - x, edge = x => Math.abs(x - W / 2) < 0.5;
  const twin = (list, f) => { const n = list.length; for (let i = 0; i < n; i++) { const o = list[i]; if (!edge(o.x)) list.push(f(o)); } };
  twin(map.hills, h => Object.assign({}, h, { x: M(h.x) }, h.rx ? { rot: -h.rot, n1: -h.n1, n2: -h.n2 } : null));
  twin(map.ponds, p => Object.assign({}, p, { x: M(p.x), rot: -p.rot, n1: -p.n1, n2: -p.n2, n3: -(p.n3 || 0) }));
  twin(map.mtns, m => { const t = Object.assign({}, m, { x: M(m.x), parts: m.parts.map(p => Object.assign({}, p, { x: M(p.x), rot: -p.rot, n1: -p.n1, n2: -p.n2 })) }); mtnBox(t); return t; });
  map.mtns.forEach((m, i) => { m.id = i; });
  twin(map.trees, t => Object.assign({}, t, { x: M(t.x), rot: PI - t.rot }));
  twin(map.houses, h => Object.assign({}, h, { x: M(h.x), rot: -h.rot, flip: true }));
  twin(map.rocks, r => Object.assign({}, r, { x: M(r.x), rot: PI - r.rot }));
  twin(map.ruins, r => Object.assign({}, r, { x: M(r.x), rot: -r.rot }));
  twin(map.farms, f => Object.assign({}, f, { x: M(f.x), rot: -f.rot }));
  twin(map.props, p => Object.assign({}, p, { x: M(p.x), rot: PI - p.rot }));
  twin(map.woods, w => Object.assign({}, w, { x: M(w.x), blob: w.blob.map(c => ({ x: M(c.x), y: c.y, r: c.r })) }));
  const nw = map.walls.length; for (let i = 0; i < nw; i++) { const w = map.walls[i]; map.walls.push(Object.assign({}, w, { x0: M(w.x0), x1: M(w.x1) })); }
  if (G.isle) { mirrorY(map, G.isle.y); isleDress(R, map, G.isle); }
  map.mtns.forEach((m, i) => { m.id = i; });
  map.trees.forEach((t, i) => { t.id = i; t.alive = true; });
  map.houses.forEach((h, i) => { h.id = i; h.alive = true; h.hp = h.maxHp = HOUSE_HP; });
  map.walls.forEach((w, i) => { w.id = i; w.alive = true; });
  untag(map);
}
const LAND_LISTS = ['hills', 'ponds', 'mtns', 'trees', 'houses', 'rocks', 'ruins', 'farms', 'props', 'woods', 'walls'];
function untag(map) { for (const k of LAND_LISTS) for (const o of map[k]) if (o._c) delete o._c; }
// Race lands (GEP 2026-12-21): two (lane) or four (island) lands, each laid out on the left half (the top-left quarter) round
// the same middle and turned into place, instead of one land mirrored. src: lists to copy; fx/fy: mirror in x / y
function placeInto(dst, src, W, fx, fy, y0) {
  const MX = x => fx ? W - x : x, MY = y => fy ? 2 * y0 - y : y, sr = (fx ? -1 : 1) * (fy ? -1 : 1);
  const turn = a => fx && fy ? a + PI : fx ? PI - a : fy ? -a : a; // a facing angle (trees, rocks, props) under the mirrors
  const ell = p => Object.assign({}, p, { x: MX(p.x), y: MY(p.y), rot: sr * p.rot, n1: fx && !fy ? -p.n1 : fy && !fx ? PI - p.n1 : fx && fy ? p.n1 - PI : p.n1, n2: fx && !fy ? -p.n2 : fy && !fx ? PI - p.n2 : fx && fy ? p.n2 - PI : p.n2 });
  for (const h of src.hills) dst.hills.push(h.rx ? ell(h) : Object.assign({}, h, { x: MX(h.x), y: MY(h.y) }));
  for (const p of src.ponds) { const q = ell(p); q.n3 = (fx !== fy ? -1 : 1) * (p.n3 || 0); dst.ponds.push(q); }
  for (const m of src.mtns) { const t = Object.assign({}, m, { x: MX(m.x), y: MY(m.y), parts: m.parts.map(ell) }); mtnBox(t); dst.mtns.push(t); }
  for (const t of src.trees) dst.trees.push(Object.assign({}, t, { x: MX(t.x), y: MY(t.y), rot: turn(t.rot) }));
  for (const h of src.houses) dst.houses.push(Object.assign({}, h, { x: MX(h.x), y: MY(h.y), rot: sr * h.rot, flip: (fx !== fy) !== !!h.flip }));
  for (const r of src.rocks) dst.rocks.push(Object.assign({}, r, { x: MX(r.x), y: MY(r.y), rot: turn(r.rot) }));
  for (const r of src.ruins) dst.ruins.push(Object.assign({}, r, { x: MX(r.x), y: MY(r.y), rot: sr * r.rot }));
  for (const f of src.farms) dst.farms.push(Object.assign({}, f, { x: MX(f.x), y: MY(f.y), rot: sr * f.rot }));
  for (const p of src.props) dst.props.push(Object.assign({}, p, { x: MX(p.x), y: MY(p.y), rot: turn(p.rot) }));
  for (const w of src.woods) dst.woods.push(Object.assign({}, w, { x: MX(w.x), y: MY(w.y), blob: w.blob.map(c => ({ x: MX(c.x), y: MY(c.y), r: c.r })) }));
  for (const w of src.walls) dst.walls.push(Object.assign({}, w, { x0: MX(w.x0), x1: MX(w.x1), y0: MY(w.y0), y1: MY(w.y1) }));
}
const pickLists = (map, f) => { const o = {}; for (const k of LAND_LISTS) o[k] = map[k].filter(f); return o; };
const midX = W => o => Math.abs(o.x - W / 2) >= 0.5; // (a piece standing on the middle line is its own mirror image)
// the lane: the left land as built (with the middle), the middle's left pieces turned to the right, the right land turned over
function joinLands(R, th, G, lvl) {
  const A = layout(R, th[0], Object.assign({}, G, { keep: true }), lvl);
  if (!A.cfeats) return A; // (an open field: nothing to join)
  const B = layout(rng(Math.imul(G.seed | 0, 2246822519) ^ 0x7f4a7c15), th[1], Object.assign({}, G, { keep: true, centre: A.cfeats }), lvl);
  return joinX(A, [B], G, R);
}
function joinX(A, others, G, R) {
  const sea = G.isle || G.coast, W = G.W; if (sea) for (const m of [A].concat(others)) dryOut(m, sea);
  const mid = pickLists(A, o => o._c && (o.x == null || midX(W)(o))); mid.walls = A.walls.filter(w => w._c);
  placeInto(A, mid, W, true, false);
  placeInto(A, pickLists(others[0], o => o.x == null || midX(W)(o)), W, true, false); // (walls have no x: all of them)
  delete A.cfeats; finishLands(A);
  return A;
}
// the island: top-left land A (with the middle: the ford's clear ground and the big mountain), top-right B, bottom-left C and
// bottom-right D, each laid out as a top-left quarter round A's middle; the bottom quarters are turned upside down
function joinIsle(R, th, G, lvl, H) {
  const A = layout(R, th[0], Object.assign({}, G, { keep: true }), lvl);
  if (!A.cfeats) return A; // (an open field)
  const Q = [1, 2, 3].map(k => layout(rng(Math.imul(G.seed | 0, 2246822519) ^ (0x7f4a7c15 + k * 7919)), th[k], Object.assign({}, G, { keep: true, centre: A.cfeats }), lvl));
  const sea = G.isle, W = G.W, y0 = sea.y; for (const m of [A].concat(Q)) dryOut(m, sea);
  const midAll = pickLists(A, o => o._c), midSide = pickLists(A, o => o._c && midX(W)(o));
  const all = m => pickLists(m, o => o.x == null || midX(W)(o));
  placeInto(A, midSide, W, true, false);                                  // the middle's top-right pieces
  placeInto(A, all(Q[0]), W, true, false);                                 // B: top right
  placeInto(A, all(Q[1]), W, false, true, y0); placeInto(A, midAll, W, false, true, y0); placeInto(A, midSide, W, true, true, y0); // C: bottom left, and the middle's bottom
  placeInto(A, all(Q[2]), W, true, true, y0);                              // D: bottom right
  isleDress(R, A, sea);
  delete A.cfeats; finishLands(A);
  return A;
}
function finishLands(map) {
  map.mtns.forEach((m, i) => { m.id = i; });
  map.trees.forEach((t, i) => { t.id = i; t.alive = true; });
  map.houses.forEach((h, i) => { h.id = i; h.alive = true; h.hp = h.maxHp = HOUSE_HP; });
  map.walls.forEach((w, i) => { w.id = i; w.alive = true; });
  untag(map);
}
// every land has water, woods and a mountain (the middle's count for both halves)
function landsOk(map) {
  if (!map.lands || map.name === 'Open field') return true;
  for (const side of [0, 1]) {
    const inH = x => side ? x > map.W / 2 - 0.5 : x < map.W / 2 + 0.5;
    if (!map.ponds.some(p => inH(p.x)) || !map.mtns.some(m => inH(m.x)) || !map.woods.some(w => !w.lone && w.r > 40 && inH(w.x))) return false;
  }
  return true;
}
// which race's land a point lies in (the view's looks): the lane's halves, the island's quarters, each player's half of a valley
function landAt(map, x, y) {
  if (!map || !map.lands) return null;
  return map.lands[(x >= map.W / 2 ? 1 : 0) + 2 * (bandsOf(map) > 1 ? bandOf(map, y) : 0)];
}
// The island and coast maps: nothing stands in the sea or the shallows (woods that run down to the shore stop at it: the sea wins in rasterize)
function dryOut(map, sea) {
  const wet = (x, y, r) => seaType(sea, x, y) >= 0 || seaType(sea, x, y + r) >= 0 || seaType(sea, x + r, y) >= 0 || seaType(sea, x - r, y) >= 0 || seaType(sea, x, y - r) >= 0;
  map.trees = map.trees.filter(t => !wet(t.x, t.y, 4));
  map.houses = map.houses.filter(h => !wet(h.x, h.y, Math.max(h.w, h.d) / 2 + 4));
  map.rocks = map.rocks.filter(r => !wet(r.x, r.y, r.r));
  map.props = map.props.filter(p => !wet(p.x, p.y, 6));
  map.farms = map.farms.filter(f => !wet(f.x, f.y, Math.max(f.w, f.d) / 2));
  map.ruins = map.ruins.filter(r => !wet(r.x, r.y, Math.max(r.w, r.d) / 2));
  map.walls = map.walls.filter(w => !wet(w.x0, w.y0, 4) && !wet(w.x1, w.y1, 4));
}
// mirror the top half to the bottom (y -> 2 y0 - y): each side's bottom base faces the same ground as its top base
function mirrorY(map, y0) {
  const M = y => 2 * y0 - y, twin = (list, f) => { const n = list.length; for (let i = 0; i < n; i++) list.push(f(list[i])); };
  twin(map.hills, h => Object.assign({}, h, { y: M(h.y) }, h.rx ? { rot: -h.rot, n1: PI - h.n1, n2: PI - h.n2 } : null));
  // a wobbly ellipse turned upside down: angle a -> -a, so rot and the cos phase flip sign and the sin phases become PI - n
  twin(map.ponds, p => Object.assign({}, p, { y: M(p.y), rot: -p.rot, n1: PI - p.n1, n2: PI - p.n2, n3: -(p.n3 || 0) }));
  twin(map.mtns, m => { const t = Object.assign({}, m, { y: M(m.y), parts: m.parts.map(p => Object.assign({}, p, { y: M(p.y), rot: -p.rot, n1: PI - p.n1, n2: PI - p.n2 })) }); mtnBox(t); return t; });
  twin(map.trees, t => Object.assign({}, t, { y: M(t.y), rot: -t.rot }));
  twin(map.houses, h => Object.assign({}, h, { y: M(h.y), rot: -h.rot, flip: !h.flip }));
  twin(map.rocks, r => Object.assign({}, r, { y: M(r.y), rot: -r.rot }));
  twin(map.ruins, r => Object.assign({}, r, { y: M(r.y), rot: -r.rot }));
  twin(map.farms, f => Object.assign({}, f, { y: M(f.y), rot: -f.rot }));
  twin(map.props, p => Object.assign({}, p, { y: M(p.y), rot: -p.rot }));
  twin(map.woods, w => Object.assign({}, w, { y: M(w.y), blob: w.blob.map(c => ({ x: c.x, y: M(c.y), r: c.r })) }));
  twin(map.walls, w => Object.assign({}, w, { y0: M(w.y0), y1: M(w.y1) }));
}
// The island itself: an old ruin in the middle and a few trees round it, the same in all four quarters
function isleDress(R, map, sea) {
  const e = sea.isle;
  map.ruins.push({ x: e.x, y: e.y, w: 46 + R() * 8, d: 30 + R() * 6, rot: 0, style: R() < 0.5 ? 'chapel' : 'tower' });
  for (let k = 0, tries = 0; k < 2 && tries < 30; tries++) {
    const dx = 36 + R() * (e.rx - 40), dy = 10 + R() * (e.ry - 14);
    if (ellQ(e, e.x - dx, e.y - dy) > 0.72 || (dx < 44 && dy < 30)) continue;
    const kind = R() < 0.5 ? 'leaf' : 'pine', s = 0.9 + R() * 0.25, rot = R() * TAU;
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const x = e.x + sx * dx, y = e.y + sy * dy;
      map.woods.push({ blob: [{ x, y, r: 9 }], x, y, r: 9, lone: true });
      map.trees.push({ x, y, kind, s, rot: sx * sy > 0 ? rot : -rot, lone: true });
    }
    k++;
  }
}

// ---------------------------------------------------------------- grid
function rasterize(map) {
  LAND.delete(map); // (new ground: its grids are worked out from nothing)
  const nx = Math.ceil(map.W / CELL), ny = Math.ceil(map.H / CELL), N = nx * ny;
  Object.assign(map, { nx, ny, N, type: new Uint8Array(N), owner: new Int16Array(N).fill(-1), hgt: new Float32Array(N), slope: new Float32Array(N), crater: new Uint8Array(N) });
  map.cy0 = Math.ceil(map.TOP / CELL - 0.5); map.cy1 = Math.floor(map.BOT / CELL - 0.5); // rows whose centre is inside the lane
  map.flow = []; map.flowVer = [];
  map.cx0 = Math.max(1, Math.floor((map.x0 - 90) / CELL)); map.cx1 = Math.min(nx - 2, Math.ceil((map.x1 + 90) / CELL)); // field domain
  const sea = map.sea || null;
  if (bandsOf(map) > 1) { map.gx0 = map.cx0; map.gx1 = map.cx1; map.cx0 = 1; map.cx1 = nx - 2; } // island, valleys: the fields cover the bases too (the sea or a ridge runs between them); gx0/gx1: where each base begins
  // the slope a unit feels is the walkable ground's (the cliff of a mountain beside it is not under its feet). On the rolling maps
  // it is taken from cell to cell (their ground is dearer to work out, and has no small bumps to miss).
  const walk = map.roll ? new Float32Array(N) : null;
  if (walk) for (let cy = 0, i = 0; cy < ny; cy++) for (let cx = 0; cx < nx; cx++, i++) walk[i] = heightAt(map, (cx + 0.5) * CELL, (cy + 0.5) * CELL, true);
  for (let cy = 0; cy < ny; cy++) for (let cx = 0; cx < nx; cx++) {
    const i = cy * nx + cx, x = (cx + 0.5) * CELL, y = (cy + 0.5) * CELL;
    if (walk) {
      let h = walk[i]; for (const m of map.mtns) if (mtnQ(m, x, y) < 1) h += mtnAt(m, x, y) - mtnAt(m, x, y, true);
      map.hgt[i] = h;
      const l = cx ? i - 1 : i, r = cx < nx - 1 ? i + 1 : i, a = cy ? i - nx : i, b = cy < ny - 1 ? i + nx : i;
      map.slope[i] = hyp((walk[r] - walk[l]) / ((r - l) * CELL), (walk[b] - walk[a]) / ((b - a) / nx * CELL));
    } else {
      map.hgt[i] = heightAt(map, x, y);
      const gx = heightAt(map, x + 2, y, true) - heightAt(map, x - 2, y, true), gy = heightAt(map, x, y + 2, true) - heightAt(map, x, y - 2, true);
      map.slope[i] = hyp(gx, gy) / 4;
    }
    let t = OPEN, own = -1;
    if (sea) { const w = seaType(sea, x, y); if (w >= 0) t = w; }
    if (map.kind === 'valleys' && shutOff(map, x, y)) t = MOUNT;
    if (x < map.x0 - 60 || x > map.x1 + 60) { map.type[i] = t; continue; }
    if (t === OPEN) for (const m of map.mtns) if (mtnQ(m, x, y) < 1) { t = MOUNT; break; }
    if (t === OPEN) for (let k = 0; k < map.rocks.length; k++) { const r = map.rocks[k]; if (Math.abs(x - r.x) < r.r + 1 && hyp(x - r.x, y - r.y) <= r.r) { t = ROCK; own = k; break; } } // (a rock cell remembers its boulder: sight lines need its height)
    if (t === OPEN) for (const p of map.ponds) if (inPond(p, x, y)) { t = p.deep && blobQ(p, x, y) < p.deep ? DEEP : WATER; break; }
    if (t === OPEN) for (const h of map.houses) if (inRect(h, x, y, 1)) { t = h.alive ? HOUSE : RUIN; own = h.id; break; }
    if (t === OPEN) for (const w of map.walls) if (segDist(x, y, w.x0, w.y0, w.x1, w.y1) <= 4.5) { t = w.alive ? WALL : RUIN; own = w.id; break; }
    if (t === OPEN) for (const r of map.ruins) if (inRect(r, x, y)) { t = RUIN; break; }
    if (t === OPEN) for (const w of map.woods) if (inBlob(w.blob, x, y, w.lone ? 0 : -2)) { t = WOODS; break; }
    map.type[i] = t; map.owner[i] = own;
  }
  // trees in a bucket grid (16 px) so crushing and blasts find them fast
  map.tb = new Map();
  for (const t of map.trees) { const k = ((t.y / 16) | 0) * 1000 + ((t.x / 16) | 0); if (!map.tb.has(k)) map.tb.set(k, []); map.tb.get(k).push(t.id); }
  // each house and wall remembers its cells
  for (const h of map.houses) h.cells = [];
  for (const w of map.walls) w.cells = [];
  for (let i = 0; i < N; i++) { const o = map.owner[i]; if (o < 0) continue; if (map.type[i] === HOUSE) map.houses[o].cells.push(i); else if (map.type[i] === WALL) map.walls[o].cells.push(i); }
  if (sea) deriveSea(map);
  derive(map);
}
// Signed distance to what each movement type cannot enter, cell costs, then the march fields.
// Late-game speed (2026-12-27): ground is destroyed all through a big battle, a few cells at a time, so the grids are not worked out
// afresh. What they were worked out from is kept beside the map (LAND: never in the state nor in a snapshot), and derive() goes on
// from the cells whose type is another one now. The numbers are those of the plain way to the last bit: whoever joins from a snapshot
// starts afresh and gets the same. Grids are replaced, never written into, wherever a number changes.
// LAND: type (the cells the grids stand for), grp (per kind of ground closed to a movement type: mask, and the three distance
// transforms), of (movement type -> its group), grid (movement type -> what buildField searches on, once it has).
const LAND = new WeakMap(), SHUT = SPEED.map(l => l.map(v => v === 0 ? 1 : 0));
const SPAN = (d, i) => Math.fround(d.d2[i] >= FAR ? 9999 : Math.min(9999, Math.sqrt(d.d2[i]) * CELL)); // px from a cell to the nearest seed of a distance transform
function sdfOf(g, i) { return g.mask[i] ? -(SPAN(g.dIn, i) - CELL / 2) : SPAN(g.dOut, i) - CELL / 2; }
function costOf(map, m, g, i, d) { // d: the cell's sdf, as stored
  const sp = SPEED[m][map.type[i]]; if (!sp || d < CLEAR[m]) return Infinity;
  const prox = d - CLEAR[m], edge = d < 60 ? SPAN(g.dE, i) - CELL / 2 - CLEAR[m] * 0.5 : 99; // the edge only matters with an obstacle near
  const pen = Math.max(prox < 14 ? 0.45 * (1 - prox / 14) : 0, edge < 14 ? 0.45 * (1 - Math.max(0, edge) / 14) : 0);
  return (1 + SLOPE_K[m] * map.slope[i]) / sp * (1 + pen);
}
function derive(map) {
  let L = LAND.get(map);
  if (L) rederive(map, L);
  else {
    const { nx, ny, N } = map; L = { type: map.type.slice(), grp: [], of: [], grid: [], mark: new Uint8Array(N), list: new Int32Array(N) };
    map.sdf = []; map.cost = [];
    for (let m = 0; m < NMOB; m++) {
      const shut = SHUT[m]; let g = L.grp.find(o => o.shut.every((v, t) => v === shut[t])); // foot and walkers are stopped by the same ground
      if (!g) {
        const mask = new Uint8Array(N); for (let i = 0; i < N; i++) mask[i] = shut[map.type[i]];
        // the lane edges count as obstacles for the proximity penalty only (a unit may still march along the edge): a gap
        // between an obstacle and the lane edge is a narrow corridor, so routes prefer the open ground in between
        const edged = mask.slice(); edged.fill(1, 0, map.cy0 * nx); edged.fill(1, (map.cy1 + 1) * nx);
        const twin = L.grp.find(o => o.mask.every((v, i) => v === mask[i])), copy = d => Object.assign({}, d, { g: d.g.slice(), d2: d.d2.slice(), top: d.top.slice() });
        g = { shut, mask, edged, dOut: twin ? copy(twin.dOut) : edt(mask, nx, ny, 1), dIn: twin ? copy(twin.dIn) : edt(mask, nx, ny, 0), dE: twin ? copy(twin.dE) : edt(edged, nx, ny, 1) };
        L.grp.push(g);
      }
      L.of.push(g);
      const sdf = new Float32Array(N), cost = new Float32Array(N).fill(Infinity);
      for (let i = 0; i < N; i++) sdf[i] = sdfOf(g, i);
      for (let cy = map.cy0, i = cy * nx; cy <= map.cy1; cy++) for (let cx = 0; cx < nx; cx++, i++) cost[i] = costOf(map, m, g, i, sdf[i]);
      map.sdf.push(sdf); map.cost.push(cost);
    }
    LAND.set(map, L);
  }
  if (map.ship) { map.sdf[SHIP] = map.ship.sdf; map.cost[SHIP] = map.ship.cost; map.sdf[SUBM] = map.subm.sdf; map.cost[SUBM] = map.subm.cost; } // the sea never changes: worked out once (deriveSea)
}
function rederive(map, L) {
  const { nx, N, cy0, cy1, type } = map, { mark, list } = L, turned = [];
  for (let i = 0; i < N; i++) if (type[i] !== L.type[i]) turned.push(i);
  if (!turned.length) return;
  for (const g of L.grp) { // the ground closed to these movement types, and the distances to it
    g.n = 0; const flip = turned.filter(i => g.shut[type[i]] !== g.mask[i]); if (!flip.length) continue;
    const inner = flip.filter(i => i >= cy0 * nx && i < (cy1 + 1) * nx);
    for (const i of flip) g.mask[i] = g.shut[type[i]]; for (const i of inner) g.edged[i] = g.mask[i];
    let n = 0; const far = i => { if (!mark[i]) { mark[i] = 1; list[n++] = i; } };
    flip.forEach(far); redistance(g.dOut, g.mask, flip, far); redistance(g.dIn, g.mask, flip, far); if (inner.length) redistance(g.dE, g.edged, inner, far);
    g.list = list.slice(0, n); g.n = n; for (let k = 0; k < n; k++) mark[list[k]] = 0;
  }
  for (let m = 0; m < NMOB; m++) {
    const g = L.of[m], old = map.cost[m]; let sdf = map.sdf[m], cost = old;
    const was = sdf, cell = i => {
      const d = Math.fround(sdfOf(g, i)); if (d !== sdf[i]) { if (sdf === was) sdf = was.slice(); sdf[i] = d; }
      if (i < cy0 * nx || i >= (cy1 + 1) * nx) return;
      const c = Math.fround(costOf(map, m, g, i, d)); if (c !== cost[i]) { if (cost === old) cost = old.slice(); cost[i] = c; }
    };
    for (let k = 0; k < g.n; k++) cell(g.list[k]);
    for (const i of turned) cell(i);
    map.sdf[m] = sdf; map.cost[m] = cost;
    if (L.grid[m]) L.grid[m] = regrid(map, m, L.grid[m], g, turned);
  }
  for (const g of L.grp) g.list = null;
  for (const i of turned) L.type[i] = type[i];
}
// 2D Euclidean distance transform (Felzenszwalb-Huttenlocher): distance from each cell to the nearest cell with mask == want (seeds).
// Down the columns it is a plain count of cells to the nearest one above and below (g, squared); along the rows the lower envelope of
// parabolas (d2, squared, in cells: whole numbers, so exact). top: the furthest cell of each row.
const FAR = 1e9;
let ET = null; // the transform's working arrays
function edt(mask, nx, ny, want) {
  const N = nx * ny, d = { nx, ny, want, g: new Int32Array(N), d2: new Int32Array(N), top: new Int32Array(ny) };
  for (let x = 0; x < nx; x++) column(d, mask, x);
  for (let y = 0; y < ny; y++) { row(d, y); d.d2.set(ET.out.subarray(0, nx), y * nx); d.top[y] = highest(d, y); }
  return d;
}
function column(d, mask, x) {
  const { nx, ny, want, g } = d; let r = 1e6;
  for (let y = 0, i = x; y < ny; y++, i += nx) g[i] = r = mask[i] === want ? 0 : r + 1;
  r = 1e6;
  for (let y = ny - 1, i = y * nx + x; y >= 0; y--, i -= nx) { r = g[i] === 0 ? 0 : r + 1; const v = r < g[i] ? r : g[i]; g[i] = v >= 1e6 ? FAR : v * v; }
}
function row(d, y) { // works out row y into ET.out
  const { nx, g } = d, o = y * nx; if (!ET || ET.nx < nx) ET = { nx, h: new Float64Array(nx), v: new Int32Array(nx), z: new Float64Array(nx + 1), out: new Int32Array(nx) };
  const { h, v, z, out } = ET; for (let x = 0; x < nx; x++) h[x] = g[o + x] + x * x;
  let k = 0; v[0] = 0; z[0] = -1e12; z[1] = 1e12;
  for (let q = 1; q < nx; q++) {
    const hq = h[q]; let p = v[k], s = (hq - h[p]) / (2 * q - 2 * p);
    while (s <= z[k]) { k--; p = v[k]; s = (hq - h[p]) / (2 * q - 2 * p); }
    k++; v[k] = q; z[k] = s; z[k + 1] = 1e12;
  }
  k = 0;
  for (let q = 0; q < nx; q++) { while (z[k + 1] < q) k++; const p = v[k], f = (q - p) * (q - p) + g[o + p]; out[q] = f < FAR ? f : FAR; }
}
function highest(d, y) { let t = 0; for (let i = y * d.nx, e = i + d.nx; i < e; i++) if (d.d2[i] > t) t = d.d2[i]; return t; }
// Goes on from cells that became seeds or stopped being seeds; far(cell) hears of every cell whose distance is another one now.
function redistance(d, mask, flip, far) {
  const { nx, ny, g, d2, top } = d, cols = [...new Set(flip.map(i => i % nx))], old = cols.map(x => { const o = new Int32Array(ny); for (let y = 0, i = x; y < ny; y++, i += nx) o[y] = g[i]; return o; });
  for (const x of cols) column(d, mask, x);
  for (let y = 0; y < ny; y++) {
    const o = y * nx, hi = top[y]; let whole = false, moved = false;
    for (let c = 0; c < cols.length && !whole; c++) { // a column that lies further off: whose cells here had it as their nearest?
      const was = old[c][y], x = cols[c]; if (g[o + x] <= was || was > hi) continue;
      const w = Math.sqrt(hi - was) | 0; for (let q = Math.max(0, x - w), e = Math.min(nx - 1, x + w); q <= e; q++) if (d2[o + q] === (q - x) * (q - x) + was) { whole = true; break; }
    }
    if (whole) { row(d, y); const { out } = ET; for (let q = 0; q < nx; q++) if (d2[o + q] !== out[q]) { d2[o + q] = out[q]; far(o + q); moved = true; } }
    else for (let c = 0; c < cols.length; c++) { // one that came nearer
      const now = g[o + cols[c]], x = cols[c]; if (now >= old[c][y] || now >= hi) continue;
      const w = Math.sqrt(hi - now) | 0; for (let q = Math.max(0, x - w), e = Math.min(nx - 1, x + w); q <= e; q++) { const f = (q - x) * (q - x) + now; if (f < d2[o + q]) { d2[o + q] = f; far(o + q); moved = true; } }
    }
    if (moved) top[y] = highest(d, y);
  }
}

// ---------------------------------------------------------------- search (binary heap on typed arrays)
function Heap(n) { this.k = new Float64Array(n + 1); this.v = new Int32Array(n + 1); this.n = 0; }
Heap.prototype.push = function (key, val) {
  if (this.n + 1 >= this.k.length) { const k = new Float64Array(this.k.length * 2), v = new Int32Array(this.v.length * 2); k.set(this.k); v.set(this.v); this.k = k; this.v = v; }
  let i = ++this.n; const K = this.k, V = this.v;
  while (i > 1) { const p = i >> 1; if (K[p] <= key) break; K[i] = K[p]; V[i] = V[p]; i = p; }
  K[i] = key; V[i] = val;
};
// Returns the value; the key is left in this.top. The last one takes the place of the first: down to the bottom along the smaller
// ones, then up again to where it belongs. That is mostly near the bottom, so it is found with half the questions, and it is the
// very place the plain way down comes to, equal keys included (routes over open ground hang on which of two equals comes first).
Heap.prototype.pop = function () {
  const K = this.k, V = this.v, top = V[1], n = --this.n, key = K[n + 1], val = V[n + 1]; let i = 1, c = 2; this.top = K[1];
  while (c < n) { c += (K[c + 1] < K[c]) | 0; K[i] = K[c]; V[i] = V[c]; i = c; c <<= 1; }
  if (c === n) { K[i] = K[c]; V[i] = V[c]; i = c; }
  while (i > 1) { const p = i >> 1; if (K[p] < key) break; K[i] = K[p]; V[i] = V[p]; i = p; }
  K[i] = key; V[i] = val; return top;
};
const NB = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
const NBX = NB.map(n => n[0]), NBY = NB.map(n => n[1]), NBL = NB.map(n => n[2]); // the same steps as flat lists (searches walk them by index: faster)
const NBH = NBL.map(l => CELL * l * 0.5); // half their length in px: a step costs that much from the middle of its cell, and as much again to the middle of the next
const NBC = [0, 0, 0, 0, 5, 9, 6, 10]; // the two sides a diagonal step passes between, as bits (1 << their place in NB): no corner cutting
// March field: travel cost from every lane cell to the far end of the battlefield, and the next cell on that route. On a map with
// several bases a side there is one per enemy base (goal 0 the top one): the goal is that base's own rows from its wall line in.
function buildField(map, m, side, goal, own) { // own: a grid to search on instead of the ground's (jams)
  // Late-game speed (2026-12-16, 2026-12-22, 2026-12-26, 2026-12-27): fields are rebuilt after every bit of destroyed ground, in the
  // middle of the battle. The search runs on a copy of the field's costs with a closed rim round it (no edge checks), on working arrays
  // kept from call to call, and by strips rather than in strict order (byStrips). The field is the plain search's to the last bit. What
  // the search found out is kept beside the field (ROUTE), so that the next rebuild only searches where the ground changed (refit).
  const L = LAND.get(map), M = fieldM(map); if (!BF || BF.F.length < M) BF = table(M);
  const clean = !own && !!L && !map.dirty && map.costVer === map.ver, E = own || (clean ? L.grid[m] || (L.grid[m] = gridOf(map, m)) : gridOf(map, m)); // (clean: the cost grid is the present ground's)
  lay(map, side, goal, E, false); strips();
  const twin = BF.any ? new Set() : doubtful();
  let R = null; if (clean) { const { F, way, ga, gb, gy0, gy1 } = BF; R = { grid: E, F: F.slice(0, M), way: way.slice(0, M), twin, ga, gb, gy0, gy1 }; }
  if (twin.size) { lay(map, side, goal, E, true); inOrder(BF.C, Infinity); beside(true); inOrder(BF.Z, Infinity); } // (only where byStrips cannot tell)
  const f = written(map); if (R) ROUTE.set(f, R); return f;
}
const fieldM = map => (map.cx1 - map.cx0 + 3) * (map.cy1 - map.cy0 + 3); // squares of a field with its rim
const table = M => ({ C: null, Z: null, F: new Float64Array(M), way: new Int8Array(M), done: new Uint8Array(M), heap: new Heap(4096), head: new Int32Array(4096).fill(-1), cell: new Int32Array(M * 9), on: new Int32Array(M * 9), n: 0, top: 0, at: 0, turn: 1, step: new Int32Array(8), even: [], band: new Int32Array(M), nb: 0, M: 0, any: false });
// Puts a search on the table (BF): the grid it runs on, and the squares it leads to.
function lay(map, side, goal, E, heap) {
  const { cx0, cx1, cy0, cy1 } = map, W = cx1 - cx0 + 3, M = fieldM(map), { C, Z } = E, { F, way, step, done, band } = BF;
  BF.C = C; BF.Z = Z; BF.M = M; BF.any = bandsOf(map) > 2; for (let q = 0; q < 8; q++) step[q] = NBY[q] * W + NBX[q];
  let nb = 0; for (let i = 0; i < M; i++) if (Z[i] > 0 && Z[i] < Infinity) band[nb++] = i; BF.nb = nb;
  let ga, gb, gy0 = cy0, gy1 = cy1; // where it leads to
  if (bandsOf(map) > 1) { const ya = map.TOP + goal * map.bdy; ga = side === 0 ? map.gx1 : cx0; gb = side === 0 ? cx1 : map.gx0; gy0 = Math.max(cy0, Math.ceil(ya / CELL - 0.5)); gy1 = Math.min(cy1, Math.floor((ya + map.band) / CELL - 0.5)); }
  else ga = gb = side === 0 ? cx1 : cx0;
  BF.ga = ga = ga - cx0 + 1; BF.gb = gb = gb - cx0 + 1; BF.gy0 = gy0 = gy0 - cy0 + 1; BF.gy1 = gy1 = gy1 - cy0 + 1;
  F.fill(Infinity, 0, M); way.fill(-1, 0, M); done.fill(0, 0, M); BF.even.length = 0; BF.turn = 1; if (BF.n) { BF.head.fill(-1); BF.n = BF.top = BF.at = 0; } // (F: float64, a float32 store can round up and re-queue forever; n: a search given up half way)
  for (let y = gy0; y <= gy1; y++) for (let x = ga; x <= gb; x++) { const i = y * W + x; if (C[i] < Infinity) { F[i] = 0; way[i] = -2; if (heap) BF.heap.push(0, i); else strip(0, i); } }
}
function beside(heap) { // the route cells beside the band: where the search goes on into it
  const { F, done, band, step, nb, M } = BF;
  for (let n = 0; n < nb; n++) for (let q = 0; q < 8; q++) { const i = band[n] + step[q]; if (F[i] < Infinity) done[i] = 3; }
  for (let i = 0; i < M; i++) if (done[i] === 3) if (heap) BF.heap.push(F[i], i); else strip(F[i], i);
}
function strips(most) { // the search on the table, by strips (most: after about so many squares it stops for now and says false)
  if (BF.turn === 1) { if (!byStrips(BF.C, 1, most)) return false; beside(false); BF.turn = 2; if (most) return false; }
  return byStrips(BF.Z, 2, most);
}
function written(map) { // what came out, in the map's own squares
  const { nx, cx0, cx1, cy0, cy1, N } = map, W = cx1 - cx0 + 3, { F, way } = BF;
  const G = new Float32Array(N).fill(Infinity), nxt = new Int32Array(N).fill(-1), back = NBX.map((x, q) => NBY[q] * nx + x); // stored at half size: only the route (next) needs exact values
  for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0, i = (cy - cy0 + 1) * W + 1, j = cy * nx + cx0; cx <= cx1; cx++, i++, j++) { G[j] = F[i]; const q = way[i]; nxt[j] = q < 0 ? q : j - back[q]; }
  return { F: G, next: nxt };
}
// What a field is searched on, with a closed rim round it. C: what each cell costs a route; Infinity: routes may not use it.
// Cells too close to an obstacle for routes to use (inside the clearance band) still get a way out, toward the goal: a unit
// shoved in there by the crowd heads out the way it was going instead of to the nearest route cell (which can be behind it).
// They are searched once the route cells are final, so the band never becomes a short cut between them.
// Z: zcost(map, m, j, -CELL / 2) of every cell routes may not use (the others, 0, count only as passable there)
function gridOf(map, m) {
  const { nx, cx0, cx1, cy0, cy1 } = map, cost = map.cost[m], W = cx1 - cx0 + 3, M = W * (cy1 - cy0 + 3), C = new Float64Array(M).fill(Infinity), Z = new Float64Array(M).fill(Infinity);
  for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0, i = (cy - cy0 + 1) * W + 1, j = cy * nx + cx0; cx <= cx1; cx++, i++, j++) { const c = cost[j]; if (c < Infinity) { C[i] = c; Z[i] = 0; } else Z[i] = zcost(map, m, j, -CELL / 2); }
  return { C, Z, was: null, turned: null }; // (was, turned: the grid before this one, and the cells that differ)
}
function regrid(map, m, E, g, turned) { // the same after the ground changed (rederive): a new one if any number is another one now
  const { nx, cx0, cx1, cy0, cy1 } = map, cost = map.cost[m], W = cx1 - cx0 + 3, list = []; let { C, Z } = E;
  const cell = j => {
    const cx = j % nx, cy = (j / nx) | 0; if (cx < cx0 || cx > cx1 || cy < cy0 || cy > cy1) return;
    const i = (cy - cy0 + 1) * W + cx - cx0 + 1, c = cost[j], z = c < Infinity ? 0 : zcost(map, m, j, -CELL / 2);
    if (c !== C[i] || z !== Z[i]) { if (C === E.C) { C = C.slice(); Z = Z.slice(); } C[i] = c; Z[i] = z; list.push(i); }
  };
  for (let k = 0; k < g.n; k++) cell(g.list[k]);
  for (const j of turned) cell(j);
  if (C === E.C) return E;
  E.was = null; return { C, Z, was: E, turned: list };
}
// ---- A field after its ground changed: searched again only where that makes a difference, which is mostly a few hundred cells of the
// 97,000. Cells whose way on got dearer or closed are cleared, with all that lead through them; those, and the changed cells, take the
// best of their neighbours, and the search goes on from there in order of distance. A field's distances are the only ones that fit its
// ground, and a cell's way on is the nearest of its equally good neighbours (see byStrips), so this ends in the numbers of a search
// from nothing, bit for bit. Only two ways on that nothing tells apart (twin) hang on the order of the plain search: then that is run.
// ROUTE: beside each field, what it was searched on (grid), the exact distances (F), the ways on (way) and the undecided cells (twin).
const ROUTE = new WeakMap();
let RF = null; // refit's working arrays
function refit(map, m, side, goal, f) {
  const L = LAND.get(map), R = ROUTE.get(f); if (!R || !L || !BF || map.dirty || map.costVer !== map.ver) return buildField(map, m, side, goal);
  const E = L.grid[m] || (L.grid[m] = gridOf(map, m)); if (E === R.grid) return f;
  const { nx, cx0, cy0 } = map, { C, Z } = E, { C: C0, Z: Z0 } = R.grid, { F, way, twin } = R, M = F.length, W = map.cx1 - cx0 + 3;
  if (!RF || RF.was.length < M) RF = { was: new Float64Array(M), on: new Uint8Array(M), list: new Int32Array(M), seen: new Uint8Array(M), heap: new Heap(4096), step: new Int32Array(8) };
  const { was, on, list, seen, heap, step } = RF, any = bandsOf(map) > 2; for (let q = 0; q < 8; q++) step[q] = NBY[q] * W + NBX[q];
  let n = 0; const set = (i, v) => { if (!on[i]) { on[i] = 1; was[i] = F[i]; list[n++] = i; } F[i] = v; }; // (list: every cell whose distance was touched, was: what it had been)
  const goalAt = i => { const x = i % W, y = (i / W) | 0; return x >= R.ga && x <= R.gb && y >= R.gy0 && y <= R.gy1; };
  // what step q from cell i to cell j makes of i's distance (Infinity: no such step). Route cells are reached from route cells only
  const over = (i, q, j) => {
    const P = C[j] < Infinity ? C : Z, cj = P[j], ci = P[i] || C[i]; if (ci === Infinity || cj === Infinity) return Infinity;
    if (q > 3 && (P[j - NBX[q]] === Infinity || P[i + NBX[q]] === Infinity)) return Infinity; // no corner cutting
    return F[i] + NBH[q] * (ci + cj);
  };
  if (E.was !== R.grid) { E.was = R.grid; E.turned = []; for (let i = 0; i < M; i++) if (C[i] !== C0[i] || Z[i] !== Z0[i]) E.turned.push(i); } // (it missed a change or more)
  const turned = E.turned, near = [];
  for (const i of turned) for (let q = -1; q < 8; q++) { const j = q < 0 ? i : i + step[q]; if (!seen[j]) { seen[j] = 1; near.push(j); } }
  for (const j of near) seen[j] = 0;
  const lost = [];
  for (const j of near) { const q = way[j]; if (q === -1) continue; if (q === -2 ? !(C[j] < Infinity) : over(j - step[q], q, j) > F[j]) lost.push(j); }
  for (const j of lost) if (F[j] < Infinity) set(j, Infinity);
  for (let k = 0; k < lost.length; k++) { const i = lost[k]; for (let q = 0; q < 8; q++) { const j = i + step[q]; if (way[j] === q && F[j] < Infinity) { set(j, Infinity); lost.push(j); } } }
  const best = j => {
    if (Z[j] === Infinity) return; let v = F[j];
    if (C[j] < Infinity && goalAt(j)) v = 0; else for (let q = 0; q < 8; q++) { const i = j - step[q]; if (F[i] < v) { const w = over(i, q, j); if (w < v) v = w; } }
    if (v < F[j]) { set(j, v); heap.push(v, j); }
  };
  lost.forEach(best); near.forEach(best);
  while (heap.n && n < M / 5) {
    const i = heap.pop(), v = heap.top; if (v > F[i]) continue;
    for (let q = 0; q < 8; q++) { const j = i + step[q]; if (F[j] <= v) continue; const w = over(i, q, j); if (w < F[j]) { set(j, w); heap.push(w, j); } }
  }
  if (n >= M / 5) { while (n) on[list[--n]] = 0; heap.n = 0; return buildField(map, m, side, goal); } // (a change that reaches this much of the map: a search from nothing is quicker, with the same outcome)
  // the ways on of every cell beside a change, and the field itself
  let k = 0; const at = i => (((i / W) | 0) - 1 + cy0) * nx + i % W - 1 + cx0, again = i => { if (!seen[i]) { seen[i] = 1; near.push(i); } };
  near.length = 0;
  for (; k < n; k++) { const i = list[k]; on[i] = 0; if (F[i] === was[i]) continue; f.F[at(i)] = F[i]; again(i); for (let q = 0; q < 8; q++) again(i + step[q]); }
  for (const i of turned) { again(i); for (let q = 0; q < 8; q++) again(i + step[q]); }
  for (const j of near) {
    seen[j] = 0; const x = j % W, y = (j / W) | 0; if (!x || x === W - 1 || !y || (y + 1) * W >= M) continue; // (the rim)
    let w = -1, g = Infinity, two = false;
    if (F[j] < Infinity) { if (F[j] === 0) w = -2; else for (let q = 0; q < 8; q++) { const i = j - step[q]; if (F[i] <= g && F[i] < F[j] && over(i, q, j) === F[j]) { two = F[i] === g; g = F[i]; w = q; } } }
    way[j] = w; if (two && !any) twin.add(j); else if (twin.size) twin.delete(j);
    const c = at(j); f.next[c] = w < 0 ? w : c - (NBY[w] * nx + NBX[w]);
  }
  R.grid = E;
  if (twin.size) { const w = undecided(R, E, step, heap); for (const j of twin) { const c = at(j), q = w[j]; f.next[c] = c - (NBY[q] * nx + NBX[q]); } }
  return f;
}
// The plain search once more, for the ways on of a field's undecided cells: it stops as soon as the last of them has its own.
function undecided(R, E, step, heap) {
  const { C, Z } = E, { F: G, twin } = R, M = G.length, W = step[2], F = BF.F.fill(Infinity, 0, M), way = BF.way.fill(-1, 0, M); let last = 0, band = false;
  for (const j of twin) if (C[j] === Infinity) band = true; else if (G[j] > last) last = G[j];
  if (band) last = Infinity; Object.assign(BF, { C, Z, heap }); BF.step.set(step);
  for (let y = R.gy0; y <= R.gy1; y++) for (let x = R.ga; x <= R.gb; x++) { const i = y * W + x; if (C[i] < Infinity) { F[i] = 0; way[i] = -2; heap.push(0, i); } }
  inOrder(C, last);
  if (band) {
    last = 0; for (const j of twin) if (C[j] === Infinity && G[j] > last) last = G[j];
    for (let i = 0; i < M; i++) if (F[i] < Infinity) for (let q = 0; q < 8; q++) if (C[i + step[q]] === Infinity && Z[i + step[q]] < Infinity) { heap.push(F[i], i); break; } // the route cells beside the band
    inOrder(Z, last);
  }
  return way;
}
// The search itself, from the cells already put in: P is what each cell costs to cross (Infinity: closed; 0: open, but settled
// before). F: how far each is from the goal, way: by which step of NB it was reached from the cell next on the route.
// In order of distance, the plain way:
function inOrder(P, last) { // (last: how far to go)
  const { C, F, way, heap, step } = BF;
  while (heap.n) {
    const i = heap.pop(), f = heap.top; if (f > F[i]) continue; if (f >= last) break;
    const ci = P[i] || C[i];
    for (let q = 0, open = 0; q < 8; q++) {
      const cut = NBC[q]; if ((open & cut) !== cut) continue; // no corner cutting
      const j = i + step[q], cj = P[j]; if (cj === Infinity) continue;
      open |= 1 << q; if (cj === 0) continue;
      const nf = f + NBH[q] * (ci + cj);
      if (nf < F[j]) { F[j] = nf; way[j] = q; heap.push(nf, j); }
    }
  }
  heap.n = 0;
}
// The same without a heap: the cells wait in strips of CELL px of travel. No step is shorter than that (nothing is crossed faster
// than open ground), so when the turn of a strip comes, all that lies in it is final, whatever the order within it. Of two ways
// on that are equally long the plain search takes the one through the nearer cell, which came out of its heap first; where the
// cells are equally far as well it hangs on the order inside the heap: those are noted (even) for doubtful(). On the valleys (any), a
// map of its own rules from the start, the later direction settles it, here and in refit, and nothing has to be asked again.
function byStrips(P, turn, most) { // most: stop after about so many squares (false: there is more to do)
  const { C, F, way, done, step, cell, on, even, any } = BF; let { head, n, top } = BF, left = most || Infinity;
  for (let b = BF.at; b <= top; b++) {
    if (left <= 0) { BF.n = n; BF.top = top; BF.at = b; return false; }
    for (let e = head[b]; e >= 0; e = head[b]) {
      head[b] = on[e]; const i = cell[e]; if (done[i] === turn) continue;
      done[i] = turn; left--; const f = F[i], ci = P[i] || C[i];
      for (let q = 0, open = 0; q < 8; q++) {
        const cut = NBC[q]; if ((open & cut) !== cut) continue;
        const j = i + step[q], cj = P[j]; if (cj === Infinity) continue;
        open |= 1 << q; if (cj === 0) continue;
        const nf = f + NBH[q] * (ci + cj), had = F[j];
        if (nf < had) {
          F[j] = nf; way[j] = q;
          const t = (nf / CELL) | 0; if (t > top) { top = t; if (t >= head.length) head = longer(t); }
          cell[n] = j; on[n] = head[t]; head[t] = n++;
        } else if (nf === had) { const g = F[j - step[way[j]]]; if (f < g) way[j] = q; else if (f === g) { if (!any) even.push(j, turn); else if (q > way[j]) way[j] = q; } }
      }
    }
  }
  BF.n = BF.top = BF.at = 0; return true;
}
function strip(f, i) { // puts a cell into its strip
  const t = (f / CELL) | 0, e = BF.n++; if (t > BF.top) { BF.top = t; if (t >= BF.head.length) longer(t); }
  BF.cell[e] = i; BF.on[e] = BF.head[t]; BF.head[t] = e;
}
function longer(t) { const h = new Int32Array(t * 2).fill(-1); h.set(BF.head); return (BF.head = h); }
function doubtful() { // the cells with two ways on that nothing tells apart (about one field in twenty has any)
  const { C, Z, F, way, step, even } = BF, twin = new Set();
  for (let n = 0; n < even.length; n += 2) {
    const j = even[n], P = even[n + 1] === 1 ? C : Z, g = F[j - step[way[j]]]; let c = 0;
    for (let q = 0; q < 8; q++) {
      const i = j - step[q], cut = NBC[q]; if (!(F[i] === g) || (cut && (P[j - NBX[q]] === Infinity || P[j - (step[q] - NBX[q])] === Infinity))) continue;
      if (g + NBH[q] * ((P[i] || C[i]) + P[j]) === F[j]) c++;
    }
    if (c > 1) twin.add(j);
  }
  return twin;
}
let BF = null; // buildField's working arrays
// Travel cost of a cell inside the clearance band (passable ground, but closer to an obstacle than routes may go); it keeps
// rising toward the obstacle. Cells nearer than minSdf, or impassable ones, are Infinity.
function zcost(map, m, j, minSdf) {
  const v = SPEED[m][map.type[j]], d = map.sdf[m][j]; if (!v || d < minSdf) return Infinity;
  const cl = CLEAR[m]; return (1 + SLOPE_K[m] * map.slope[j]) / v * (1.45 + 3 * (cl - Math.max(0, d)) / cl);
}
// march fields are stored by key: movement type, side and which enemy base (one of n)
const fieldKey = (map, m, side, goal) => (m * 2 + side) * bandsOf(map) + (goal || 0);
const keyMob = (n, k) => ((k / n) | 0) >> 1, keySide = (n, k) => ((k / n) | 0) & 1;
function rebuildField(map, k) { const n = bandsOf(map); return refit(map, keyMob(n, k), keySide(n, k), k % n, map.flow[k]); }
function field(map, m, side, goal) {
  const k = fieldKey(map, m, side, goal);
  if (!map.flow[k]) { map.flow[k] = buildField(map, m, side, goal); map.flowVer[k] = map.costVer; } // tagged with the cost grid it was built from: one built while a rebuild is pending is rebuilt after it
  return map.flow[k];
}
// ---- Jams (GEP 2026-12-28: "the units are getting stuck, even though there is space on top to go through", "or below, depending on
// their position"). The march field knows the ground alone, so a whole army took the one shortest way and queued there, with half the
// field empty beside it: the way round others (plan) only sees 200 px. So where friends stand, the ground gets dearer for those who
// march, the more the longer they stand there, and each takes the way that is shortest from where he is: over the top of the crowd,
// under it, or round the far side of a mountain. One field per march field, looked at again in turn every JAM_T steps (the island's twenty and the valleys' thirty: twice that), while
// anybody who would use it has been held up in the last JAM_HELD seconds.
// map.jam[k]: { ver, at, f }: the ground it was worked out on, the squares taken (square * 16 + how long: 1 to JAM_MAX), the field.
const JAM_T = 60, JAM_UP = 3, JAM_DOWN = 2, JAM_MAX = 15, JAM_K = 1, JAM_HELD = 4, JAM_R = [6, 10, 13, 16, 16]; // (JAM_T in steps; JAM_R: how wide such a unit is)
let JV = new Uint8Array(0), JS = JV; // working arrays: what each square was and becomes, and where somebody stands now
function jams(s, map) { // called with everybody's place taken down (bodies)
  const nb = bandsOf(map), keys = NMOB * 2 * nb, step = Math.floor(s.t * 30 + 0.5), gap = nb > 2 ? 2 * JAM_T / keys : JAM_T / 10;
  if (map.jamNext) jamOn(map, step);
  if (step % gap) return;
  const k = (step / gap) % keys, m = keyMob(nb, k), side = keySide(nb, k), old = map.jam && map.jam[k];
  let any = false, held = false; for (let i = 0; i < bN && !held; i++) if (bS[i] === side && bH[i] !== NOBODY && bU[i].mob === m) { any = true; held = s.t - bU[i].askAt < JAM_HELD; }
  if (!any || (!held && !old)) { if (old) map.jam[k] = null; return; } // (nobody is held up: the plain field will do, and an old jam fades)
  const { nx, N, cx0, cx1, cy0, cy1 } = map; if (JV.length < N) { JV = new Uint8Array(N); JS = new Uint8Array(N); }
  JS.fill(0, 0, N); JV.fill(0, 0, N);
  if (held) for (let i = 0; i < bN; i++) {
    if (bS[i] !== side || bH[i] !== STANDS) continue;
    const x = bX[i] / CELL - 0.5, y = bY[i] / CELL - 0.5, r = (bP[i] + JAM_R[m] * SLIM[m]) / CELL, a = Math.max(cx0, Math.ceil(x - r)), b = Math.min(cx1, Math.floor(x + r)), c = Math.max(cy0, Math.ceil(y - r)), d = Math.min(cy1, Math.floor(y + r));
    for (let cy = c; cy <= d; cy++) for (let cx = a; cx <= b; cx++) if ((cx - x) * (cx - x) + (cy - y) * (cy - y) <= r * r) JS[cy * nx + cx] = 1;
  }
  if (old) for (const v of old.at) JV[v >> 4] = v & 15;
  let n = 0; for (let i = cy0 * nx, e = (cy1 + 1) * nx; i < e; i++) { const v = JV[i]; if (JS[i]) JV[i] = Math.min(JAM_MAX, v + JAM_UP); else if (v) JV[i] = v > JAM_DOWN ? v - JAM_DOWN : 0; if (JV[i]) n++; }
  if (!map.jam) map.jam = []; while (map.jam.length <= k) map.jam.push(null);
  if (!n) { map.jam[k] = null; return; }
  const at = new Int32Array(n); n = 0; for (let i = cy0 * nx, e = (cy1 + 1) * nx; i < e; i++) if (JV[i]) at[n++] = i * 16 + JV[i];
  if (nb > 2) { map.jamNext = { k, ver: map.costVer, at, due: step + gap - 1 }; jamLay(map); return; }
  map.jam[k] = { ver: map.costVer, at, f: jamField(map, k, at) };
}
// The valleys' fields take three times the lane's work, so there the search goes on a piece a step (JAM_SQ squares) and its outcome counts
// from the step it is due; how the work was cut changes nothing. map.jamNext: { k, ver, at, due }, and f when a snapshot was taken after the
// ground had changed under the search: whoever joins gets the outcome then (pack), and starts the search anew if it had not (unpack).
// JOBS: the search itself by map, never part of the state.
const JAM_SQ = 15000, JOBS = new WeakMap();
function jamLay(map) {
  const J = map.jamNext, M = fieldM(map), n = bandsOf(map), own = BF; let j = JOBS.get(map);
  if (!j) JOBS.set(map, j = { of: null, table: table(M), C: new Float64Array(M), Z: new Float64Array(M) });
  j.of = J; BF = j.table; lay(map, keySide(n, J.k), J.k % n, jamGrid(map, J.k, J.at, j), false); BF = own;
}
function jamOn(map, step) {
  const J = map.jamNext, j = JOBS.get(map), end = step >= J.due, own = BF; let f = J.f || null;
  if (!f && j && j.of === J) { BF = j.table; strips(end ? 0 : JAM_SQ); if (end) f = written(map); BF = own; }
  if (!end) return;
  if (f) f.taken = takenOf(map, J.at); else f = jamField(map, J.k, J.at);
  map.jam[J.k] = { ver: J.ver, at: J.at, f }; map.jamNext = null; if (j) j.of = null;
}
// (worked out from the cost grids and the squares alone: whoever joins from a snapshot gets the same field)
function jamField(map, k, at) {
  const n = bandsOf(map), M = fieldM(map), f = buildField(map, keyMob(n, k), keySide(n, k), k % n, jamGrid(map, k, at, { C: new Float64Array(M), Z: new Float64Array(M) }));
  f.taken = takenOf(map, at); return f;
}
function takenOf(map, at) { const t = new Uint8Array(map.N); for (const v of at) t[v >> 4] = v & 15; return t; }
function jamGrid(map, k, at, E) { // the ground's costs with those squares dearer, written into E
  const { nx, cx0, cx1, cy0, cy1 } = map, nb = bandsOf(map), m = keyMob(nb, k), cost = map.cost[m], sdf = map.sdf[m], cl = CLEAR[m], W = cx1 - cx0 + 3, C = E.C.fill(Infinity), Z = E.Z.fill(Infinity);
  const xa = nb > 2 ? map.gx0 : cx0, xb = nb > 2 ? map.gx1 : cx1; // (the valleys: only the field between the bases, less than half of it all; inside a base the march field will do, see steer)
  for (let cy = cy0; cy <= cy1; cy++) for (let cx = xa, i = (cy - cy0 + 1) * W + xa - cx0 + 1, j = cy * nx + xa; cx <= xb; cx++, i++, j++) { const c = cost[j]; if (c < Infinity) { C[i] = c; Z[i] = 0; } else if (sdf[j] >= -CELL / 2) Z[i] = 1.45 + 3 * (cl - Math.max(0, sdf[j])) / cl; }
  for (const v of at) { const j = v >> 4, cx = j % nx, i = (((j / nx) | 0) - cy0 + 1) * W + cx - cx0 + 1, w = 1 + JAM_K * (v & 15); if (C[i] < Infinity) C[i] *= w; else if (Z[i] < Infinity) Z[i] *= w; }
  return E;
}
// A* toward a target cell (bounded); falls back to the reachable cell closest to the target
// Units ask for the same way again and again, four times a second (one in five times on average, and most of the dear ones, that find no
// way): the answers are kept until the ground changes. (KNOWN: per question; like all of this, never part of the battle's state)
let AS = null, KNOWN = { map: null, ver: 0, costVer: 0, at: new Map() };
// The valleys' fourteen hundred units: a step looks at WAYS squares for all of them and no more, the rest go on as they were and ask again
// in the next one. (seen: counted for the answers that were known as well, so that the count is the same on every machine)
const WAYS = 16000; let waysN = 0;
function astar(map, m, i0, i1, maxExp, rad) {
  if (KNOWN.map !== map || KNOWN.ver !== map.ver || KNOWN.costVer !== map.costVer || KNOWN.at.size > 4000) KNOWN = { map, ver: map.ver, costVer: map.costVer, at: new Map() };
  const key = i0 * map.N + i1; let l = KNOWN.at.get(key), way = null; if (l) for (const k of l) if (k.m === m && k.rad === rad && k.maxExp === maxExp) { way = k.way; break; }
  if (!way) { way = search(map, m, i0, i1, maxExp, rad); if (!l) KNOWN.at.set(key, l = []); l.push({ m, rad, maxExp, way }); }
  waysN += way.seen; return way;
}
function search(map, m, i0, i1, maxExp, rad) {
  const { nx, N } = map, cost = map.cost[m];
  if (!AS || AS.N !== N) AS = { N, g: new Float64Array(N), par: new Int32Array(N), stamp: new Uint32Array(N), shut: new Uint32Array(N), s: 0, heap: new Heap(2048) };
  const A = AS; A.s++; const st = A.s, heap = A.heap; heap.n = 0;
  const tx = i1 % nx, ty = (i1 / nx) | 0, rmin = rad ? rad * 0.9 : Infinity, ya = m >= SHIP ? 0 : map.cy0, yb = m >= SHIP ? map.ny - 1 : map.cy1; // (ships sail every row)
  const { g: G, par, stamp, shut: S } = A, DI = Math.SQRT2 - 1, step = [1, -1, nx, -nx, nx + 1, 1 - nx, nx - 1, -nx - 1]; // (step: NB in cells)
  const x0 = Math.abs(i0 % nx - tx), y0 = Math.abs(((i0 / nx) | 0) - ty); // how far a cell is from the target at least: CELL * (the longer way along x or y + DI * the shorter)
  let best = i0, bh = CELL * (Math.max(x0, y0) + DI * Math.min(x0, y0)), exp = 0;
  G[i0] = 0; par[i0] = -1; stamp[i0] = st; heap.push(bh, i0);
  while (heap.n && exp < maxExp) {
    const i = heap.pop();
    if (S[i] === st) continue;
    S[i] = st; exp++;
    const cy = (i / nx) | 0, cx = i - cy * nx, ax = cx < tx ? tx - cx : cx - tx, ay = cy < ty ? ty - cy : cy - ty, hi = CELL * (ax > ay ? ax + DI * ay : ay + DI * ax); if (hi < bh) { bh = hi; best = i; }
    if (i === i1) { best = i; break; }
    const gi = G[i], ci = cost[i] < Infinity ? cost[i] : Math.min(4, zcost(map, m, i, -Infinity)), edge = cx === 0 || cx === nx - 1 || cy <= ya || cy >= yb;
    for (let q = 0, open = 0; q < 8; q++) {
      const cut = NBC[q]; if ((open & cut) !== cut) continue; // no corner cutting
      const x = cx + NBX[q], y = cy + NBY[q], off = edge && (y < ya || y > yb);
      if (edge && (x < 0 || x >= nx || (off && q > 1))) continue; // (q 0, 1 beside a start off the land's rows: no way on, but no corner in the way either)
      const j = i + step[q]; let cj = cost[j];
      if (cj === Infinity) { if (rmin < Infinity) cj = zcost(map, m, j, rmin); if (cj === Infinity) continue; } // the band, where this unit fits
      open |= 1 << q;
      if (off || S[j] === st) continue;
      const ng = gi + CELL * NBL[q] * (ci + cj) * 0.5;
      if (stamp[j] !== st || ng < G[j]) { stamp[j] = st; G[j] = ng; par[j] = i; const dx = x < tx ? tx - x : x - tx, dy = y < ty ? ty - y : y - ty; heap.push(ng + CELL * (dx > dy ? dx + DI * dy : dy + DI * dx), j); }
    }
  }
  const path = []; for (let c = best; c !== -1 && c !== i0; c = A.par[c]) path.push(c);
  path.reverse();
  return { path, cost: A.g[best], reached: best === i1, seen: exp };
}

// ---------------------------------------------------------------- queries
const cellOf = (map, x, y) => clamp((y / CELL) | 0, 0, map.ny - 1) * map.nx + clamp((x / CELL) | 0, 0, map.nx - 1);
const cX = (map, i) => (i % map.nx + 0.5) * CELL, cY = (map, i) => (((i / map.nx) | 0) + 0.5) * CELL;
function typeAt(map, x, y) { return map ? map.type[cellOf(map, x, y)] : OPEN; }
// bilinear sample of a cell-centred grid
function sample(map, grid, x, y) {
  const fx = clamp(x / CELL - 0.5, 0, map.nx - 1.001), fy = clamp(y / CELL - 0.5, 0, map.ny - 1.001), cx = fx | 0, cy = fy | 0, tx = fx - cx, ty = fy - cy, i = cy * map.nx + cx;
  const a = grid[i], b = grid[i + 1], c = grid[i + map.nx], d = grid[i + map.nx + 1];
  return { v: (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty, gx: ((b - a) * (1 - ty) + (d - c) * ty) / CELL, gy: ((c - a) * (1 - tx) + (d - b) * tx) / CELL };
}
// A straight line is walkable for this unit if it keeps clear of everything it cannot enter and never crosses ground
// slower than `maxCost` (so string-pulling does not cut through the woods a path went round).
function clearSeg(map, m, x0, y0, x1, y1, rad, maxCost) {
  const dx = x1 - x0, dy = y1 - y0, L = hyp(dx, dy), n = Math.max(1, Math.ceil(L / 4)), sdf = map.sdf[m], cost = map.cost[m], i0 = cellOf(map, x0, y0);
  for (let k = 1; k <= n; k++) {
    const i = cellOf(map, x0 + dx * k / n, y0 + dy * k / n);
    if (i === i0) continue;
    if (sdf[i] < rad || !(cost[i] <= maxCost)) return false;
  }
  return true;
}
function nearestOpen(map, m, i0, F, rmax) { // closest cell a unit of this type may stand in (and that has a route, for fields)
  const { nx } = map, cost = map.cost[m], cx = i0 % nx, cy = (i0 / nx) | 0, ya = m >= SHIP ? 0 : map.cy0, yb = m >= SHIP ? map.ny - 1 : map.cy1;
  for (let r = 1; r < (rmax || 8); r++) {
    let best = -1, bd = 1e9;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const x = cx + dx, y = cy + dy; if (x < 0 || x >= nx || y < ya || y > yb) continue;
      const j = y * nx + x; if (cost[j] === Infinity || (F && !(F[j] < Infinity))) continue;
      const d = dx * dx + dy * dy; if (d < bd) { bd = d; best = j; }
    }
    if (best >= 0) return best;
  }
  return -1;
}
// follow a cell path from the unit, aiming at the furthest point it can walk to in a straight line
function pull(map, m, u, pts, rad, taken) { // taken: a field that goes round a crowd: no short cut through it either
  let maxc = map.cost[m][cellOf(map, u.x, u.y)]; if (!(maxc < Infinity)) maxc = 1;
  const mc = pts.map(p => (maxc = Math.max(maxc, map.cost[m][p])));
  let mt = taken ? taken[cellOf(map, u.x, u.y)] : 0; const tk = taken && pts.map(p => (mt = Math.max(mt, taken[p])));
  for (let k = pts.length - 1; k > 0; k--) if (clearSeg(map, m, u.x, u.y, cX(map, pts[k]), cY(map, pts[k]), rad, mc[k] + 1e-4) && !(taken && through(map, taken, u.x, u.y, cX(map, pts[k]), cY(map, pts[k]), tk[k]))) return k;
  return 0;
}
function through(map, taken, x0, y0, x1, y1, most) {
  const n = Math.max(1, Math.ceil(hyp(x1 - x0, y1 - y0) / 6)); for (let k = 1; k <= n; k++) if (taken[cellOf(map, x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n)] > most) return true;
  return false;
}

// ---------------------------------------------------------------- per-unit movement
// Where should this ground unit head next, on its way to (tx, ty)? Returns a waypoint, or null to go straight.
// march: heading for the enemy end of the lane (the field route), otherwise a point target (chasing, following).
function steer(s, u, tx, ty, march, tgt) {
  const map = s.map;
  const m = u.mob != null ? u.mob : (u.mob = mobOf(u.def));
  if (m < 0) return null;
  const lo = map.x0 - 70, hi = map.x1 + 70;
  if (((u.x < lo && tx < lo) || (u.x > hi && tx > hi)) && (bandsOf(map) < 2 || bandOf(map, u.y) === bandOf(map, ty))) return null; // both ends inside a base: open ground (with several bases a side, the same base: the sea or a ridge runs between them)
  const nav = u.nav;
  if (nav && s.t < nav.t && nav.march === march && Math.abs(nav.tx - tx) < 14 && Math.abs(nav.ty - ty) < 14 && Math.abs(nav.wp.x - u.x) + Math.abs(nav.wp.y - u.y) > 10 && (nav.v === map.ver || bandsOf(map) > 2)) return nav.wp; // (the valleys: a wreck or a crater somewhere does not send a whole army asking in the same step)
  const R = Math.min(u.r, GROUND_R), rad = Math.max(R * 0.95, Math.min(R + 1.5, CLEAR[m])), i0 = cellOf(map, u.x, u.y);
  let wp = null;
  if (march) {
    const side = u.side ? 1 : 0, goal = bandsOf(map) > 1 ? bandOf(map, ty) : 0, jam = map.jam && map.jam[fieldKey(map, m, side, goal)], F = jam && (bandsOf(map) < 3 || jam.f.F[i0] < Infinity) ? jam.f : field(map, m, side, goal); // (goal: the enemy base it marches on)
    if (u.x >= map.cx0 * CELL && u.x <= (map.cx1 + 1) * CELL) {
      let c = i0;
      if (!(F.F[c] < Infinity)) { const j = nearestOpen(map, m, c, F.F); if (j >= 0) wp = { x: cX(map, j), y: cY(map, j) }; }
      else {
        const pts = [];
        for (let n = 0; n < 18; n++) { const nc = F.next[c]; if (nc < 0) break; c = nc; pts.push(c); }
        if (pts.length) {
          const k = pull(map, m, u, pts, rad, F.taken), p = pts[k], row = (i0 / map.nx) | 0;
          let straight = true; for (let q = 0; q <= k; q++) if (((pts[q] / map.nx) | 0) !== row) { straight = false; break; }
          // open ground straight ahead keeps the unit on its own line instead of snapping it to cell centres
          wp = { x: k === pts.length - 1 && F.next[p] === -2 ? tx : cX(map, p), y: straight ? u.y : cY(map, p) };
        }
      }
    }
  } else if (!clearSeg(map, m, u.x, u.y, tx, ty, rad, Math.max(1.4, map.cost[m][i0] < Infinity ? map.cost[m][i0] : 1))) {
    if (waysN > WAYS && bandsOf(map) > 2) return nav ? nav.wp : null; // (its turn comes in the next step)
    let it = cellOf(map, tx, ty);
    if (map.cost[m][it] === Infinity) { const j = nearestOpen(map, m, it); if (j >= 0) it = j; }
    const r = astar(map, m, i0, it, 2600, R);
    if (r.path.length) {
      const k = pull(map, m, u, r.path.slice(0, 24), rad), p = r.path[k];
      wp = { x: cX(map, p), y: cY(map, p) };
      // a target only reachable by a long detour is not worth chasing: look for another for a few seconds
      const straight = hyp(tx - u.x, ty - u.y);
      if (tgt && (!r.reached || r.cost > straight * 2.2 + 90)) u.avoid = { id: tgt.id, until: s.t + 4 };
    } else if (tgt) u.avoid = { id: tgt.id, until: s.t + 4 };
  }
  u.nav = { t: s.t + 0.3, tx, ty, march, wp: wp || { x: tx, y: ty }, v: map.ver };
  return wp;
}

// ---------------------------------------------------------------- ships (GEP 2026-12-19: sea buildings and naval units)
// Ships and submarines sail the open sea (ships and swimmers the island's shallows too, slower); the shore band, ponds, lakes
// and the land are all out of bounds, and so is the map's edge. Their grids are worked out once per map (the sea never changes)
// and kept as map.ship and map.subm (the same grid where there are no shallows): the distance to anything they cannot enter
// (sdf), a cost per cell that keeps them off the shore, and one march field per side toward the far end of the sea, where the
// enemy's sea tiles are.
const SEA_GOAL = 298; // px short of where the field begins (map.x0) on the enemy's side: the sea in front of its harbor
function seaGrid(map, m) {
  const { nx, ny, N } = map, sp = SPEED[m], cl = CLEAR[m], blocked = new Uint8Array(N);
  for (let i = 0; i < N; i++) { const cx = i % nx, cy = (i / nx) | 0; blocked[i] = !sp[map.type[i]] || cx === 0 || cy === 0 || cx === nx - 1 || cy === ny - 1 ? 1 : 0; }
  const g = { mask: blocked, dOut: edt(blocked, nx, ny, 1), dIn: edt(blocked, nx, ny, 0) }, sdf = new Float32Array(N), cost = new Float32Array(N).fill(Infinity);
  for (let i = 0; i < N; i++) {
    sdf[i] = sdfOf(g, i);
    if (blocked[i] || sdf[i] < cl) continue;
    const prox = sdf[i] - cl; // routes keep a little off the shore
    cost[i] = 1 / sp[map.type[i]] * (1 + (prox < 24 ? 0.5 * (1 - prox / 24) : 0));
  }
  return { sdf, cost, F: [] };
}
function deriveSea(map) {
  map.ship = seaGrid(map, SHIP);
  let ford = false; for (let i = 0; i < map.N; i++) if (map.type[i] === FORD) { ford = true; break; }
  map.subm = ford ? seaGrid(map, SUBM) : map.ship; // (the coast has no shallows: the submarines' sea is the ships')
  // Where each side's artillery ships and carriers hold (GEP 2026-12-19: they "stop and patrol near the island. They never cross
  // it"): HOLD_GAP short of the shallows on that side; on the coast, with no island, short of the middle of the sea.
  let f0 = map.nx, f1 = -1;
  if (ford) for (let i = 0; i < map.N; i++) if (map.type[i] === FORD) { const cx = i % map.nx; if (cx < f0) f0 = cx; if (cx > f1) f1 = cx; }
  map.seaHold = f1 >= 0 ? [f0 * CELL - HOLD_GAP, (f1 + 1) * CELL + HOLD_GAP] : [map.W / 2 - HOLD_GAP, map.W / 2 + HOLD_GAP];
  if (map.sdf) { map.sdf[SHIP] = map.ship.sdf; map.cost[SHIP] = map.ship.cost; map.sdf[SUBM] = map.subm.sdf; map.cost[SUBM] = map.subm.cost; }
}
const HOLD_GAP = 40;
const seaOf = (map, m) => m === SUBM ? map.subm : map.ship;
// submarines keep out of the shallows, and so do the artillery ships and carriers (stayOff: they never cross the island)
const seaMob = u => (u.sub && !u.def.swim) || u.def.stayOff ? SUBM : SHIP;
// Dijkstra over the sea grid from the seed cells already in F (as buildField)
function seaRun(map, cost, F, next, heap) {
  const { nx, ny } = map;
  while (heap.n) {
    const i = heap.pop(), f = heap.top;
    if (f > F[i]) continue;
    const cx = i % nx, cy = (i / nx) | 0;
    for (let q = 0; q < 8; q++) {
      const dx = NBX[q], dy = NBY[q], x = cx + dx, y = cy + dy;
      if (x < 0 || x >= nx || y < 0 || y >= ny) continue;
      const j = y * nx + x; if (cost[j] === Infinity) continue;
      if (dx && dy && (cost[cy * nx + x] === Infinity || cost[y * nx + cx] === Infinity)) continue;
      const nf = f + CELL * NBL[q] * (cost[i] + cost[j]) * 0.5;
      if (nf < F[j]) { F[j] = nf; next[j] = i; heap.push(nf, j); }
    }
  }
}
// March field for one side's ships (or submarines): the cost from every sea cell to the enemy's end of the sea. Water cut off
// from it (the island's shallows close the way to submarines) marches to its own front instead, the few columns furthest
// toward the enemy, and the submarines lie in wait there.
const SEA_FRONT = 3; // columns
function seaField(map, side, m) {
  const sh = seaOf(map, m || SHIP); if (sh.F[side]) return sh.F[side];
  const { nx, ny, N } = map, cost = sh.cost, F = new Float64Array(N).fill(Infinity), next = new Int32Array(N).fill(-1), heap = new Heap(4096);
  const g = map.x0 - SEA_GOAL, ga = side === 0 ? Math.floor((map.W - g) / CELL) : 0, gb = side === 0 ? nx - 1 : Math.ceil(g / CELL);
  for (let cy = 0; cy < ny; cy++) for (let cx = ga; cx <= gb; cx++) { const i = cy * nx + cx; if (cost[i] < Infinity) { F[i] = 0; next[i] = -2; heap.push(0, i); } }
  seaRun(map, cost, F, next, heap);
  const seen = new Uint8Array(N), stack = [], part = [];
  for (let i0 = 0; i0 < N; i0++) {
    if (seen[i0] || !(cost[i0] < Infinity) || F[i0] < Infinity) continue;
    let front = side === 0 ? -1 : nx; part.length = 0; stack.push(i0); seen[i0] = 1;
    while (stack.length) { // one stretch of water the field did not reach (4-neighbours: a diagonal step needs both of them open)
      const i = stack.pop(), cx = i % nx, cy = (i / nx) | 0; part.push(i);
      if (side === 0 ? cx > front : cx < front) front = cx;
      if (cx > 0 && !seen[i - 1] && cost[i - 1] < Infinity) { seen[i - 1] = 1; stack.push(i - 1); }
      if (cx < nx - 1 && !seen[i + 1] && cost[i + 1] < Infinity) { seen[i + 1] = 1; stack.push(i + 1); }
      if (cy > 0 && !seen[i - nx] && cost[i - nx] < Infinity) { seen[i - nx] = 1; stack.push(i - nx); }
      if (cy < ny - 1 && !seen[i + nx] && cost[i + nx] < Infinity) { seen[i + nx] = 1; stack.push(i + nx); }
    }
    part.sort((a, b) => a - b); // (the same seed order on every machine)
    for (const i of part) if (Math.abs(i % nx - front) < SEA_FRONT) { F[i] = 0; next[i] = -2; heap.push(0, i); }
    seaRun(map, cost, F, next, heap);
  }
  return (sh.F[side] = { F: new Float32Array(F), next });
}
// Where should this ship head next on its way to (tx, ty)? As steer() for the ground: march follows the side's sea field
// (u.atGoal once it is in front of the enemy's harbor), a point target is reached straight or by A* round the land, and a
// target on land is sailed for by the nearest water to it. Returns a waypoint, or null to go straight.
function steerSea(s, u, tx, ty, march) {
  const map = s.map; if (!map || !map.ship) return null;
  const nav = u.nav;
  if (nav && s.t < nav.t && nav.march === march && Math.abs(nav.tx - tx) < 14 && Math.abs(nav.ty - ty) < 14 && Math.abs(nav.wp.x - u.x) + Math.abs(nav.wp.y - u.y) > 10) return nav.wp;
  const m = seaMob(u), sh = seaOf(map, m);
  const rad = Math.max(u.r * 0.6, Math.min(u.r + 2, CLEAR[m])), i0 = cellOf(map, u.x, u.y), cost = sh.cost;
  let wp = null; u.atGoal = false;
  if (march) {
    const F = seaField(map, u.side ? 1 : 0, m), dir = u.side ? -1 : 1, ly = u.laneY != null ? u.laneY : u.y;
    const ax = u.x + dir * 150, ay = u.y + clamp(ly - u.y, -50, 50); // open water ahead: keep to its own lane (a fleet sails abreast)
    let c = i0;
    if (!(F.F[c] < Infinity)) { const j = nearestOpen(map, m, c, F.F, 14); if (j >= 0) wp = { x: cX(map, j), y: cY(map, j) }; }
    else if (F.next[c] === -2) { u.atGoal = true; wp = { x: u.x, y: u.y }; }
    else if (clearSeg(map, m, u.x, u.y, ax, ay, rad, 1.6) && F.F[cellOf(map, ax, ay)] < F.F[c]) wp = { x: ax, y: ay };
    else {
      const pts = [];
      for (let n = 0; n < 24; n++) { const nc = F.next[c]; if (nc < 0) break; c = nc; pts.push(c); }
      if (pts.length) { const k = pull(map, m, u, pts, rad), p = pts[k]; wp = { x: cX(map, p), y: cY(map, p) }; }
    }
  } else if (!clearSeg(map, m, u.x, u.y, tx, ty, rad, 4)) {
    let it = cellOf(map, tx, ty);
    if (!(cost[it] < Infinity)) { const j = nearestOpen(map, m, it, null, 16); if (j >= 0) it = j; }
    const r = astar(map, m, i0, it, 3000, 0);
    if (r.path.length) { const k = pull(map, m, u, r.path.slice(0, 30), rad), p = r.path[k]; wp = { x: cX(map, p), y: cY(map, p) }; }
    else wp = { x: u.x, y: u.y }; // as close as the water goes
  }
  u.nav = { t: s.t + 0.3, tx, ty, march, wp: wp || { x: tx, y: ty }, v: 0 };
  return wp;
}
// Keep a ship on the water: pushed out along the sea's distance field (it slides along the shore), and inside the map
function collideSea(s, u) {
  const map = s.map; if (!map || !map.ship) return;
  const m = seaMob(u), r = Math.min(u.r * 0.7, CLEAR[m]), q = sample(map, seaOf(map, m).sdf, u.x, u.y);
  if (q.v < r) {
    const g = hyp(q.gx, q.gy);
    if (g > 0.05) { const k = (r - q.v) / g; u.x += q.gx / g * Math.min(k, 6); u.y += q.gy / g * Math.min(k, 6); }
    else { const j = nearestOpen(map, m, cellOf(map, u.x, u.y), null, 16); if (j >= 0) { u.x += (cX(map, j) - u.x) * 0.5; u.y += (cY(map, j) - u.y) * 0.5; } }
  }
  u.x = clamp(u.x, 12, map.W - 12); u.y = clamp(u.y, 12, map.H - 12);
}
// After moving: velocity for the views, speed for the next step (the island's shallows slow ships down)
function afterSea(s, u, dt) {
  const map = s.map; if (!map) return;
  const i = cellOf(map, u.x, u.y), t = map.type[i];
  if (u.ox != null && dt > 0) { u.vx = (u.vx || 0) * 0.6 + (u.x - u.ox) / dt * 0.4; u.vy = (u.vy || 0) * 0.6 + (u.y - u.oy) / dt * 0.4; }
  u.ox = u.x; u.oy = u.y; u.terr = t; u.cover = 1; u.hide = 1; u.highK = 1; u.crater = 0;
  u.terrK = SPEED[seaMob(u)][t] || 0.5;
}
// Where a sea building's ships put out: the nearest water deep and wide enough for a hull, straight out to sea from the tile
// (m: SUBM for a submarine pen, whose boats never enter the shallows; far: it stands on the shore behind the base, and they put out
// away from the field)
function seaLaunch(map, x, y, m, far) {
  if (!map || !map.ship || !map.sea) return null;
  m = m === SUBM ? SUBM : SHIP;
  const dir = far ? (x < map.W / 2 ? -1 : 1) : map.sea.y > y ? 1 : -1, sdf = seaOf(map, m).sdf, need = CLEAR[m] + 6;
  if (far) for (let d = 0; d < 360; d += 4) { const xx = x + dir * d; if (xx < 0 || xx > map.W) break; if (sdf[cellOf(map, xx, y)] >= need) return { x: xx, y }; }
  else for (let d = 0; d < 360; d += 4) { const yy = y + dir * d; if (yy < 0 || yy > map.H) break; if (sdf[cellOf(map, x, yy)] >= need) return { x, y: yy }; }
  const j = nearestOpen(map, m, cellOf(map, x, y), null, 40);
  return j >= 0 ? { x: cX(map, j), y: cY(map, j) } : null;
}
// Is a point open water a ship may sail to?
function seaOk(map, x, y) { return !!(map && map.ship && map.ship.cost[cellOf(map, x, y)] < Infinity); }
// A torpedo runs under the water, so only through the open sea: never through the island's shallows, the shore band or over
// land (GEP 2026-12-19). cut0: the first px a shore launcher sends it down to the water (until it is wet); cut1: the last px,
// the target's own hull or the shore under a sea building. null for a clear run, else the point where it runs aground.
function torpRun(map, ax, ay, bx, by, cut0, cut1) {
  if (!map || !map.sea) return null;
  const dx = bx - ax, dy = by - ay, L = hyp(dx, dy), end = L - cut1;
  let wet = !(cut0 > 0);
  for (let d = 4; d < end; d += 6) {
    const k = d / L, x = ax + dx * k, y = ay + dy * k;
    if (map.type[cellOf(map, x, y)] === SEA) { wet = true; continue; }
    if (!wet && d < cut0) continue;
    return { x, y };
  }
  return null;
}

// ---------------------------------------------------------------- bodies
// Nobody is pushed (GEP 2026-12-26: "Units should not be pushed in a crowd, the units will go around to find a path"). A unit on
// the ground moves by its own steps alone, and none of its steps ends inside somebody else. Whoever stands, fights or waits keeps
// his ground; whoever walks looks ahead (shut), finds a way round those who stand there (plan), keeps clear of friends on the
// move (avoid), slides along a body he meets all the same (stride), and stands and waits when there is no way at all.
let DBG = null; // debug hook for tools/terrain-check
// Every body on the ground, in flat arrays and in a grid of GC px squares, taken down as the step begins and kept up to date with
// every step a unit makes. Kept outside the game state: the state stays plain data. i: the unit's place in the step's list.
const GC = 24, WALKS = 0, STANDS = 1, DUG = 2, NOBODY = 3; // (dug in: a crew in its trench or on its motte, which others walk over)
let bN = 0, bNX = 1, bNY = 1, bTop = 0, bPlans = 0, bU = [], bLo = 0, bHi = 0, bEnd = 0;
let bX = new Float64Array(0), bY = bX, bR = bX, bP = bX, bF = bX, bS = new Uint8Array(0), bH = bS, bC = new Int32Array(0), bNext = bC, bPrev = bC, bHead = bC, nb = new Int32Array(256);
// how close two may pass each other on a way that leads between them, as a share of their radii (friends: SLIM, foes: a little
// more room, FOE at least): men turn a shoulder, a walker steps over, a hull is solid
const SLIM = [0.5, 0.65, 0.85, 0.85, 0.6], FOE = 0.75, FULL = 0.96;
function bodies(s, list, W, H, lo, hi) { // list: every living unit, in the order they move in; lo, hi: the rows they may walk
  const n = list.length; bLo = lo; bHi = hi; bEnd = W;
  if (bX.length < n) {
    const c = Math.max(n, bX.length * 2, 64); bX = new Float64Array(c); bY = new Float64Array(c); bR = new Float64Array(c); bP = new Float64Array(c); bF = new Float64Array(c);
    bS = new Uint8Array(c); bH = new Uint8Array(c); bC = new Int32Array(c); bNext = new Int32Array(c); bPrev = new Int32Array(c);
  }
  bNX = ((W / GC) | 0) + 1; bNY = ((H / GC) | 0) + 1; bN = n; bU = list; bTop = 0; bPlans = 0; waysN = 0;
  if (bHead.length < bNX * bNY) bHead = new Int32Array(bNX * bNY);
  bHead.fill(-1, 0, bNX * bNY);
  for (let i = 0; i < n; i++) {
    const u = list[i]; bS[i] = u.side;
    if (u.fly || u.sea) { bH[i] = NOBODY; continue; }
    const m = u.mob != null ? u.mob : (u.mob = mobOf(u.def)), v = 0.25 * u.spd * (u.terrK || 1), vx = u.vx || 0, vy = u.vy || 0;
    bX[i] = u.x; bY[i] = u.y; bR[i] = u.r; bP[i] = u.r * (SLIM[m] || 1); bF[i] = u.r * Math.max(SLIM[m] || 1, FOE); if (u.r > bTop) bTop = u.r;
    bH[i] = u.crewOf ? DUG : u.moving === false || u.stunT > s.t || (u.vx != null && vx * vx + vy * vy < v * v) ? STANDS : WALKS;
    link(i);
  }
  if (s.map) jams(s, s.map);
}
const sq = (x, y) => clamp((y / GC) | 0, 0, bNY - 1) * bNX + clamp((x / GC) | 0, 0, bNX - 1);
function link(i) { const c = sq(bX[i], bY[i]), h = bHead[c]; bC[i] = c; bNext[i] = h; bPrev[i] = -1; if (h >= 0) bPrev[h] = i; bHead[c] = i; }
function put(i, u) { // the unit has moved: its body goes with it
  bX[i] = u.x; bY[i] = u.y; if (sq(u.x, u.y) === bC[i]) return;
  const p = bPrev[i], q = bNext[i]; if (p >= 0) bNext[p] = q; else bHead[bC[i]] = q; if (q >= 0) bPrev[q] = p;
  link(i);
}
// the bodies whose middle is within reach of (x, y) along x and along y, into nb; i itself left out
function around(i, x, y, reach) {
  const c0 = Math.max(0, ((x - reach) / GC) | 0), c1 = Math.min(bNX - 1, ((x + reach) / GC) | 0), r0 = Math.max(0, ((y - reach) / GC) | 0), r1 = Math.min(bNY - 1, ((y + reach) / GC) | 0);
  let n = 0;
  for (let r = r0; r <= r1; r++) for (let c = c0, h = r * bNX + c0; c <= c1; c++, h++) for (let j = bHead[h]; j >= 0; j = bNext[j]) {
    if (j === i) continue;
    const dx = bX[j] - x, dy = bY[j] - y; if (dx > reach || dx < -reach || dy > reach || dy < -reach) continue;
    if (n === nb.length) { const g = new Int32Array(n * 2); g.set(nb); nb = g; }
    nb[n++] = j;
  }
  return n;
}
// Does somebody stand in the way, on the straight line to (tx, ty), within L px? slip: they count only where one cannot slip past
// them; give: how many px of a body may reach into the line (a way found on squares cuts a corner). The target itself (t) is
// not in the way.
function shut(i, tx, ty, L, slip, t, give) {
  const x = bX[i], y = bY[i], R = bR[i], me = bS[i]; let dx = tx - x, dy = ty - y; const d = hyp(dx, dy); if (!(d > 1e-6)) return false;
  if (L > d) L = d; dx /= d; dy /= d;
  const n = around(i, x + dx * L / 2, y + dy * L / 2, L / 2 + R + bTop);
  for (let k = 0; k < n; k++) {
    const j = nb[k]; if (bH[j] !== STANDS || bU[j] === t) continue;
    const px = bX[j] - x, py = bY[j] - y, al = px * dx + py * dy; if (al <= 0) continue;
    const w = 0.92 * (slip ? bS[j] === me ? bP[i] + bP[j] : bF[i] + bF[j] : (R + bR[j]) * FULL) - give, la = px * dy - py * dx; if (la >= w || la <= -w) continue;
    if (al - Math.sqrt(w * w - la * la) < L) return true;
  }
  return false;
}
// One step of sp px along (ex, ey), as far as the others leave room for it: straight on, else sliding round whoever is there, the
// side it took last first. slip: between those who stand, shoulder to shoulder; straight: straight on or not at all. Two that
// stand in each other walk apart.
// Returns the px made good; the unit and its body are moved.
const SLIDE = [20, 40, 60, 80], SL_C = SLIDE.map(a => dcos(a * PI / 180)), SL_S = SLIDE.map(a => dsin(a * PI / 180));
let sX = new Float64Array(64), sY = new Float64Array(64), sM = new Float64Array(64);
function free(n, vx, vy) { for (let k = 0; k < n; k++) { const dx = sX[k] - vx, dy = sY[k] - vy; if (dx * dx + dy * dy < sM[k] - 1e-9) return false; } return true; }
function stride(s, i, u, ex, ey, sp, slip, straight) {
  const x = bX[i], y = bY[i], R = bR[i], me = bS[i], map = s.map, q = around(i, x, y, (R + bTop) * FULL + sp);
  let n = 0, ax = 0, ay = 0, first = 0, fd = Infinity;
  if (sX.length < q) { sX = new Float64Array(q * 2); sY = new Float64Array(q * 2); sM = new Float64Array(q * 2); }
  for (let k = 0; k < q; k++) {
    const j = nb[k]; if (bH[j] === DUG) continue;
    const w = slip && bH[j] === STANDS ? bS[j] === me ? bP[i] + bP[j] : bF[i] + bF[j] : (R + bR[j]) * FULL, dx = bX[j] - x, dy = bY[j] - y, d2 = dx * dx + dy * dy, w2 = w * w;
    if (d2 >= (w + sp) * (w + sp)) continue;
    if (d2 < w2) { const d = Math.sqrt(d2), f = 1 - d / w; if (d > 1e-6) { ax -= dx / d * f; ay -= dy / d * f; } else ay += u.id & 1 ? 1 : -1; }
    if (d2 < fd && dx * ex + dy * ey > 0) { fd = d2; first = dx * ey - dy * ex > 0 ? 1 : -1; } // which side the nearest one ahead leaves open
    sX[n] = dx; sY[n] = dy; sM[n] = d2 < w2 ? d2 : w2; n++;
  }
  if (!n) u.turnK = 0;
  if (ax || ay) { ex += 2.4 * ax; ey += 2.4 * ay; const l = hyp(ex, ey); if (l > 1e-6) { ex /= l; ey /= l; } }
  let vx = ex * sp, vy = ey * sp, ok = !n || free(n, vx, vy);
  if (!ok && !straight) {
    const m = u.mob, sdf = map && map.sdf[m], need = Math.min(R, GROUND_R) * 0.92, here = sdf ? Math.min(need, sdf[cellOf(map, x, y)]) : 0, side = u.turnK || first || 1;
    for (let h = 0; h < 2 && !ok; h++) { const g = h ? -side : side; for (let k = 0; k < SLIDE.length; k++) {
      vx = (ex * SL_C[k] - ey * SL_S[k] * g) * sp; vy = (ex * SL_S[k] * g + ey * SL_C[k]) * sp;
      if (!free(n, vx, vy) || y + vy < bLo || y + vy > bHi || (sdf && sdf[cellOf(map, x + vx, y + vy)] < here)) continue;
      ok = true; u.turnK = g; break;
    } }
    if (!ok) { vx = ex * sp * 0.3; vy = ey * sp * 0.3; ok = free(n, vx, vy); }
  }
  if (!ok) return 0;
  u.x = x + vx; u.y = y + vy; put(i, u);
  const l = hyp(vx, vy); if (l > 1e-9) { u.hx = vx / l; u.hy = vy / l; }
  return l;
}
// Local avoidance among friends (sampled velocity obstacles): when the way ahead would run into a friend within about a
// second, the unit tries a fan of headings and speeds and takes the one closest to where it wants to go that keeps clear of
// friends (by their current velocities) and of ground it cannot enter. So fast units overtake slow ones, a whole line
// abreast included, a crowd unpicks itself instead of shoving, and a unit with no way through slows down behind the one in
// front instead of pushing into it. Choices are smoothed and the last one is favoured, so nobody wobbles between two ways.
// (ex, ey): its way (unit vector); sp: this step's travel. Returns { x, y, sp } or null to carry straight on.
const AV_T = 0.8, AV_FAST = 30, AV_ANG = [0, 0.26, -0.26, 0.52, -0.52, 0.79, -0.79, 1.13, -1.13, 1.57, -1.57], AV_SP = [1, 0.6];
const AV_C = AV_ANG.map(a => dcos(a)), AV_S = AV_ANG.map(a => dsin(a)), AV_MAX = 14;
const NB_X = new Float64Array(AV_MAX), NB_Y = new Float64Array(AV_MAX), NB_VX = new Float64Array(AV_MAX), NB_VY = new Float64Array(AV_MAX), NB_R = new Float64Array(AV_MAX), NB_D = new Float64Array(AV_MAX);
let NB_N = 0;
function ttc(vx, vy) { // seconds until the unit, moving at (vx, vy), touches the first gathered friend (Infinity: none soon)
  let t = Infinity;
  for (let k = 0; k < NB_N; k++) {
    const px = NB_X[k], py = NB_Y[k], wx = vx - NB_VX[k], wy = vy - NB_VY[k], rs = NB_R[k];
    const pw = px * wx + py * wy, pp = px * px + py * py - rs * rs;
    if (pp <= 0) { if (pw > 0) return 0; continue; } // already touching: only moving apart is fine
    if (pw <= 0) continue;
    const ww = wx * wx + wy * wy, D = pw * pw - ww * pp; if (D < 0) continue;
    const tc = (pw - Math.sqrt(D)) / ww; if (tc < t) t = tc;
  }
  return t;
}
const avPen = t => t >= AV_T ? 0 : 1.6 * (1 - t / AV_T) * (1 - t / AV_T) + (t < 0.15 ? 2.5 : 0); // a bump soon is costly
function avoid(s, i, u, ex, ey, sp, dt, slip) {
  if (DBG && DBG.noAvoid) return null;
  const map = s.map, m = u.mob;
  if (m == null || m < 0 || sp <= 0) { u.avA = 0; u.avS = 1; return null; }
  if (u.avS != null && ((Math.floor(s.t * 30 + 0.5) + u.id) & 1)) return kept(u, ex, ey, sp); // looked round every other step, his choice kept in between
  const R = u.r, v0 = sp / dt, me = bS[i], x = bX[i], y = bY[i], q = around(i, x, y, R + bTop + (v0 + AV_FAST) * AV_T);
  // the nearest friends (up to AV_MAX) whom he could touch within that second, relative to the unit; those behind him look out for themselves
  NB_N = 0;
  for (let k = 0; k < q; k++) {
    const n = nb[k]; if (bS[n] !== me) continue;
    const px = bX[n] - x, py = bY[n] - y, rs = R + bR[n]; if (px * ex + py * ey < -rs) continue;
    const o = bU[n], vx = o.vx || 0, vy = o.vy || 0, d = px * px + py * py, far = rs + 1 + (v0 + (bH[n] === WALKS ? Math.abs(vx) + Math.abs(vy) : 0)) * AV_T; if (d > far * far) continue;
    let j = NB_N < AV_MAX ? NB_N++ : -1;
    if (j < 0) { let w = 0; for (let g = 1; g < AV_MAX; g++) if (NB_D[g] > NB_D[w]) w = g; if (NB_D[w] <= d) continue; j = w; }
    NB_X[j] = px; NB_Y[j] = py; NB_VX[j] = vx; NB_VY[j] = vy; NB_D[j] = d;
    // a much slower friend may be brushed past, and on a way that leads between friends who stand there, he passes them closely
    NB_R[j] = slip && bH[n] !== WALKS ? bP[i] + bP[n] : rs + (vx * ex + vy * ey < v0 * 0.55 ? -1 : 1);
  }
  const prevA = u.avA || 0, prevS = u.avS == null ? 1 : u.avS;
  const tStraight = NB_N ? ttc(ex * v0, ey * v0) : Infinity;
  if (tStraight >= AV_T && prevA === 0 && prevS === 1) return null; // clear ahead
  // pace of the friend it would run into first, for falling in behind it
  let kLead = 0;
  for (let k = 0; k < NB_N; k++) {
    const al = NB_X[k] * ex + NB_Y[k] * ey, la = NB_Y[k] * ex - NB_X[k] * ey;
    if (al > 0 && Math.abs(la) < NB_R[k]) kLead = Math.max(kLead, clamp((NB_VX[k] * ex + NB_VY[k] * ey) / v0, 0, 0.98));
  }
  const sdf = map && map.sdf[m], need = Math.min(R + 1.5, CLEAR[m]), cx0 = clamp(prevA, -1.57, 1.57), look = Math.min(32, v0 * AV_T);
  let best = Infinity, bA = 0, bK = 0;
  const consider = (i, k, t) => {
    let c = 1 - k * AV_C[i] + 0.3 * k * Math.abs(AV_S[i]) + avPen(t); // lost progress, sideways drift, bumping into friends
    c += 0.1 * Math.abs(AV_ANG[i] - cx0) + 0.1 * Math.abs(k - prevS) + (AV_ANG[i] > 0 ? 0.02 : 0); // keep to its choice; pass on the right
    if (c < best) { best = c; bA = AV_ANG[i]; bK = k; }
  };
  // big armies (2026-12-18): a choice whose cost without any bump already loses to the best so far cannot win (the bump only adds),
  // so its ground and friends are not looked at; every choice that is looked at costs exactly what it did before
  const lb = (i, k) => 1 - k * AV_C[i] + 0.3 * k * Math.abs(AV_S[i]) + 0 + (0.1 * Math.abs(AV_ANG[i] - cx0) + 0.1 * Math.abs(k - prevS) + (AV_ANG[i] > 0 ? 0.02 : 0));
  for (let i = 0; i < AV_ANG.length; i++) {
    if (i > 0 && lb(i, AV_SP[0]) >= best && lb(i, AV_SP[1]) >= best) continue;
    const dx = ex * AV_C[i] - ey * AV_S[i], dy = ex * AV_S[i] + ey * AV_C[i];
    // ground it cannot enter along this heading (the route itself already keeps clear of it)
    let tTer = Infinity;
    if (i > 0) for (const f of [0.25, 0.6, 1]) {
      const d = look * f, qx = x + dx * d, qy = y + dy * d;
      if (qy < bLo || qy > bHi || (sdf && sdf[cellOf(map, qx, qy)] < need)) { tTer = d / v0; break; }
    }
    for (let j = 0; j < AV_SP.length; j++) { const k = AV_SP[j]; if (i > 0 && lb(i, k) >= best) continue; consider(i, k, Math.min(tTer / k, i === 0 && j === 0 ? tStraight : ttc(dx * v0 * k, dy * v0 * k))); }
  }
  if (kLead > 0.05) consider(0, kLead, ttc(ex * v0 * kLead, ey * v0 * kLead)); // fall in behind at its pace
  const tStop = ttc(0, 0), cStop = 1 + avPen(tStop) + 0.1 * prevS; // waiting is the last resort
  if (cStop < best) { bA = cx0; bK = 0; }
  // smooth: the heading swings at up to 3 rad/s, speed picks up at up to 1.5x a second (it may brake at once)
  const A = prevA + clamp(bA - prevA, -6 * dt, 6 * dt), S = bK < prevS ? bK : Math.min(bK, prevS + 3 * dt);
  u.avA = A; u.avS = S;
  if (S < 0.9 && S > 0) u.queue = s.t + 0.4; // moving slowly in a crowd is not a stall
  return kept(u, ex, ey, sp);
}
function kept(u, ex, ey, sp) {
  if (!u.avA && u.avS === 1) return null;
  const c = dcos(u.avA), sn = dsin(u.avA); return { x: ex * c - ey * sn, y: ex * sn + ey * c, sp: sp * u.avS };
}

// The way round. A small search over the ground near the unit (PD x PD squares about as wide as he is), in which everybody who
// stands there is in the way, as wide as he is, but he may slip between two of them where there is room for a shoulder, at the
// price of a longer walk (CROWD), so he goes round where he can. It ends where he can stand with his target in reach: free ground,
// and no place another friend is already on his way to. Hand to hand (hurts), any foe he can get at will do if the way to his own
// is LOYAL px longer: he goes round a line of fighters to the archers behind it, but not round a whole army. A way that starts
// against the way he faces counts as longer (TURN), so nobody wavers between left and right.
// Returns the way as plain numbers, or null: no way, or no place left.
const PW = 22, PD = PW * 2 + 1, PN = PD * PD, PLAN_WORK = 2400, CROWD = 2.5, CROWD_MARCH = 4, PLAN_STEPS = 900, LOYAL = 120, TURN = 20;
const pO = new Uint8Array(PN), pZ = new Uint8Array(PN), pF = new Int32Array(PN), pT = new Float64Array(PN), pG = new Float64Array(PN), pP = new Int16Array(PN), pC = new Uint8Array(PN), pL = new Int16Array(PN), pHeap = new Heap(4096);
let pX = 0, pY = 0, pS = 1; const pCX = new Float64Array(PD), pCY = new Float64Array(PD); // (where the columns and the rows of squares lie)
// The squares whose middle lies within r of (x, y) get at least 1, those within r2 (never more than r) 2: for pO. Below, for the other
// two. (written out for each of them: most of what finding a way costs)
const pDX = new Float64Array(PD);
function disc(x, y, r, r2) {
  const c0 = Math.max(0, Math.ceil((x - r - pX) / pS)), c1 = Math.min(PD - 1, Math.floor((x + r - pX) / pS)), r0 = Math.max(0, Math.ceil((y - r - pY) / pS)), r1 = Math.min(PD - 1, Math.floor((y + r - pY) / pS)), rr = r * r;
  if (c0 > c1) return; for (let cx = c0; cx <= c1; cx++) { const dx = pCX[cx] - x; pDX[cx] = dx * dx; }
  for (let cy = r0; cy <= r1; cy++) {
    const dy = pCY[cy] - y, dd = dy * dy, w = rr - dd, w2 = r2 < 0 ? -1 : r2 * r2 - dd, o = cy * PD;
    let a = c0, b = c1; while (a <= b && pDX[a] > w) a++; while (b > a && pDX[b] > w) b--; // (from a to b: within r)
    for (; a <= b; a++) if (pDX[a] <= w2) pO[o + a] = 2; else if (pO[o + a] === 0) pO[o + a] = 1;
  }
}
function discZ(x, y, r) {
  const c0 = Math.max(0, Math.ceil((x - r - pX) / pS)), c1 = Math.min(PD - 1, Math.floor((x + r - pX) / pS)), r0 = Math.max(0, Math.ceil((y - r - pY) / pS)), r1 = Math.min(PD - 1, Math.floor((y + r - pY) / pS)), rr = r * r;
  for (let cy = r0; cy <= r1; cy++) { const dy = pCY[cy] - y, w = rr - dy * dy; for (let cx = c0, k = cy * PD + c0; cx <= c1; cx++, k++) { const dx = pCX[cx] - x; if (dx * dx <= w) pZ[k] = 1; } }
}
function discF(x, y, r, v) {
  const c0 = Math.max(0, Math.ceil((x - r - pX) / pS)), c1 = Math.min(PD - 1, Math.floor((x + r - pX) / pS)), r0 = Math.max(0, Math.ceil((y - r - pY) / pS)), r1 = Math.min(PD - 1, Math.floor((y + r - pY) / pS)), rr = r * r;
  for (let cy = r0; cy <= r1; cy++) { const dy = pCY[cy] - y, w = rr - dy * dy; for (let cx = c0, k = cy * PD + c0; cx <= c1; cx++, k++) { const dx = pCX[cx] - x; if (dx * dx <= w && pF[k] < v) pF[k] = v; } }
}
function going(map, m, k, rad) { // what a square of the ground costs to cross; Infinity: he cannot
  if (pT[k] > 0) return pT[k];
  const x = pCX[k % PD], y = pCY[(k / PD) | 0]; let v = 1;
  if (y < bLo || y > bHi || x < 30 || x > bEnd - 30) v = Infinity;
  else if (map) { const j = cellOf(map, x, y), c = map.cost[m][j]; v = c < Infinity ? c : map.sdf[m][j] >= rad ? zcost(map, m, j, -Infinity) : Infinity; }
  return (pT[k] = v < 1 ? 1 : v);
}
function plan(s, i, u, gx, gy, need, t, march, walls, hurts) {
  const map = s.map, m = u.mob, x = bX[i], y = bY[i], R = bR[i], rad = Math.min(R, GROUND_R) * 0.92, me = bS[i];
  pS = clamp(R, 5, 9); pX = x - PW * pS; pY = y - PW * pS; for (let c = 0; c < PD; c++) { pCX[c] = pX + c * pS; pCY[c] = pY + c * pS; }
  pO.fill(0); pZ.fill(0); pF.fill(0); pT.fill(0); pC.fill(0); pG.fill(Infinity);
  const reach = hurts ? need - (t ? t.r || 0 : 0) : 0, n = around(i, x, y, PW * pS + R + bTop);
  for (let k = 0; k < n; k++) {
    const j = nb[k], o = bU[j], w = (R + bR[j]) * FULL;
    if (bS[j] !== me) {
      if (bH[j] === DUG) continue;
      if (bH[j] === STANDS) disc(bX[j], bY[j], w, bF[i] + bF[j]);
      if (hurts && o !== t && o.alive && hurts(s, u, o)) discF(bX[j], bY[j], reach + bR[j] - 1.5, j + 1);
    } else if (bH[j] !== WALKS) disc(bX[j], bY[j], w, bH[j] === STANDS ? bP[i] + bP[j] : -1);
    else if (o.detour && o.detour.end) discZ(o.detour.ex, o.detour.ey, w);
  }
  if (walls) for (const b of walls) { // enemy walls: he goes round their ends
    if (!b.alive || Math.abs(b.x - x) > PW * pS + 40 || Math.abs(b.y - y) > PW * pS + 60) continue;
    const hw = 6 + R - 1, hh = 24 + Math.max(0, Math.min(R, 12) - 2);
    for (let cy = Math.max(0, Math.ceil((b.y - hh - pY) / pS)); cy <= Math.min(PD - 1, Math.floor((b.y + hh - pY) / pS)); cy++) for (let cx = Math.max(0, Math.ceil((b.x - hw - pX) / pS)); cx <= Math.min(PD - 1, Math.floor((b.x + hw - pX) / pS)); cx++) pO[cy * PD + cx] = 2;
  }
  const flat = t && t.wall ? 21 : 0, near = Math.max(need - 1.5, 0.75 * pS), near2 = near * near;
  const at = k => { // may he stop here? 2: his target is in reach, 1: another foe is
    if (pO[k] || pZ[k]) return 0;
    const dx = pCX[k % PD] - gx; let dy = Math.abs(pCY[(k / PD) | 0] - gy) - flat; if (dy < 0) dy = 0;
    return dx * dx + dy * dy <= near2 ? 2 : pF[k] > 0 ? 1 : 0;
  };
  bPlans += 150; // (a step looks at so many squares and no more: the rest wait for the next one)
  let any = false; for (let k = 0; k < PN && !any; k++) any = at(k) > 0;
  if (!any) return null; // every place is taken
  const K = march ? CROWD_MARCH : CROWD, k0 = PW * PD + PW, far = k => { const dx = pCX[k % PD] - gx, dy = pCY[(k / PD) | 0] - gy; return Math.max(0, hyp(dx, dy) - need - flat); };
  const hx = u.hx || 0, hy = u.hy || 0, hl = u.moving === false ? 0 : hyp(hx, hy), turn = q => hl > 0.1 ? TURN * (1 - (NBX[q] * hx + NBY[q] * hy) / NBL[q] / hl) : 0;
  pHeap.n = 0; pG[k0] = 0; pP[k0] = -1; pHeap.push(far(k0), k0);
  let end = -1, out = -1, c = 0, alt = -1, altG = Infinity;
  while (pHeap.n && c < PLAN_STEPS) {
    const k = pHeap.pop(); if (pC[k]) continue; pC[k] = 1; c++;
    if (pG[k] + far(k) >= altG) break; // (from here on his own foe is too far round)
    const v = k !== k0 ? at(k) : 0; if (v === 2) { end = k; break; } if (v && pG[k] + LOYAL < altG) { alt = k; altG = pG[k] + LOYAL; }
    const cx = k % PD, cy = (k / PD) | 0;
    if (cx === 0 || cy === 0 || cx === PD - 1 || cy === PD - 1) { if (out < 0 && !pO[k]) out = k; continue; } // off the edge of what he sees: only if nothing nearer turns up
    const g = pG[k], c0 = k === k0 ? 1 : going(map, m, k, rad), in0 = pO[k];
    for (let q = 0; q < 8; q++) {
      const j = k + NBY[q] * PD + NBX[q]; if (pC[j]) continue;
      const o = pO[j]; if (o === 2 && !(in0 === 2 && c < 12)) continue; // (set down in the middle of others, he may leave)
      const cj = going(map, m, j, rad); if (cj === Infinity) continue;
      if (q > 3 && (pO[k + NBX[q]] === 2 || pO[k + NBY[q] * PD] === 2 || going(map, m, k + NBX[q], rad) === Infinity || going(map, m, k + NBY[q] * PD, rad) === Infinity)) continue;
      const v = g + pS * NBL[q] * (c0 + cj) * 0.5 * (o === 2 ? 6 : o ? K : 1) + (k === k0 ? turn(q) : 0);
      if (v < pG[j]) { pG[j] = v; pP[j] = k; pHeap.push(v + far(j), j); }
    }
  }
  bPlans += c; if (end < 0) end = alt;
  if (end < 0) { if (out < 0 || pG[out] > 4 * PW * pS) return null; end = out; }
  let L = 0, tight = 0; for (let k = end; k >= 0; k = pP[k]) pL[L++] = k; // from the end back to him
  for (let q = 0; q < L - 1; q++) if (pO[pL[q]]) tight++;
  if (tight * pS > (march ? 36 : 60)) return null; // not through the thick of them
  // pulled straight: from each corner to the furthest point that can be walked to
  const p = []; let from = L - 1;
  while (from > 0 && p.length < 10) {
    let to = from - 1, worst = pO[pL[from - 1]], hard = going(map, m, pL[from - 1], rad);
    for (let q = from - 2, w = worst, h = hard; q >= 0 && q >= from - 24; q--) { w = Math.max(w, pO[pL[q]]); h = Math.max(h, going(map, m, pL[q], rad)); if (sees(map, m, rad, pL[from], pL[q], w, h + 1e-6)) to = q; }
    p.push(pX + (pL[to] % PD) * pS, pY + ((pL[to] / PD) | 0) * pS); from = to;
  }
  const ex = pX + (end % PD) * pS, ey = pY + ((end / PD) | 0) * pS, foe = end !== out && pF[end] && !(t && (ex - gx) * (ex - gx) + (ey - gy) * (ey - gy) <= near2) ? pF[end] - 1 : -1;
  return { t: s.t + 3, m: march, n: p.length / 2, i: 0, p, gx, gy, end: end !== out && (t || foe >= 0) ? 1 : 0, ex, ey, slip: tight ? 1 : 0, foe };
}
function sees(map, m, rad, a, b, worst, hard) { // a straight walk between two squares, over nothing worse than the way itself crosses
  const ax = a % PD, ay = (a / PD) | 0, dx = b % PD - ax, dy = ((b / PD) | 0) - ay, n = 2 * Math.max(Math.abs(dx), Math.abs(dy));
  for (let q = 1; q < n; q++) { const k = Math.floor(ay + dy * q / n + 0.5) * PD + Math.floor(ax + dx * q / n + 0.5); if (pO[k] > worst || going(map, m, k, rad) > hard) return false; }
  return true;
}
// One step of a unit on its way to (gx, gy): need: how near it has to come (its reach, to the target t); (wx, wy): the next corner of
// the terrain's route there (steer); sp: how far it can walk in this step; walls: the enemy's; hurts: hand to hand, which foes will do.
// Hand to hand, whoever goes round others on his way to a foe runs (RUN times his pace, RUN_MAX with all else that speeds him up).
const LOOK_T = 0.25, WAIT_T = 0.5, RUN = 1.75, RUN_MAX = 2.45;
function walk(s, i, u, gx, gy, need, t, march, wx, wy, sp, dt, walls, hurts) {
  if (!(sp > 0)) return;
  if (u.waitT > s.t) { ask(s, i, u, gx, gy); wait(s, i, u, dt); return; }
  const x = bX[i], y = bY[i], R = bR[i];
  let way = u.detour || null, ox = gx, oy = gy, on = need;
  if (!t || hyp(gx - x, gy - y) - need > PW * 0.85 * clamp(R, 5, 9)) { ox = wx; oy = wy; on = Math.max(12 + 2.5 * R, hyp(wx - x, wy - y) - 60 - 4 * R); t = null; } // too far to see the end of it: first get past those in the way (near a corner of the route will do: somebody may stand on it)
  if (way && (s.t > way.t || way.m !== march || (!march && Math.abs(way.gx - gx) + Math.abs(way.gy - gy) > 30))) way = u.detour = null; // (old, or its goal has moved on)
  if (!(s.t < u.lookT)) { // four times a second: is the way still open?
    u.lookT = s.t + LOOK_T;
    const L = Math.min(40 + 4 * R, hyp(ox - x, oy - y) - (t ? need : 0));
    if (u.heldT > 0.5 || (way ? shut(i, way.p[way.i * 2], way.p[way.i * 2 + 1], Infinity, way.slip, null, 0.6 * clamp(R, 5, 9)) : L > 0 && shut(i, wx, wy, L, 0, t, 0))) {
      if (bPlans >= PLAN_WORK) u.lookT = s.t; // (its turn comes in the next step)
      else {
        u.heldT = 0; way = u.detour = plan(s, i, u, ox, oy, on, t, march, walls, hurts); if (way) { way.gx = gx; way.gy = gy; }
        if (!way) { u.waitT = s.t + WAIT_T + (u.id % 5) * 0.1; ask(s, i, u, gx, gy); wait(s, i, u, dt); return; }
        if (way.foe >= 0) { const o = bU[way.foe], st = u.ws[0]; if (t && t.id != null) u.avoid = { id: t.id, until: s.t + 3 }; st.target = o; st.retarget = 0.5; way.gx = o.x; way.gy = o.y; } // the one he can get at
      }
    }
  }
  if (way) for (;;) {
    wx = way.p[way.i * 2]; wy = way.p[way.i * 2 + 1];
    if (hyp(wx - x, wy - y) > Math.max(1.5, sp)) break;
    if (++way.i >= way.n) { way = u.detour = null; u.lookT = null; if (hyp(gx - x, gy - y) > 1) { wx = gx; wy = gy; } break; }
  }
  const run = way && hurts && !march ? RUN : 1, hk = u.hurry || 1; u.hurry = run > hk ? Math.min(run, hk + 5 * dt) : Math.max(run, hk - 5 * dt); // (he gets going, and slows down, within a few steps)
  if (u.hurry > 1) sp = Math.max(sp, Math.min(sp * u.hurry, u.spd * (u.terrK || 1) * RUN_MAX * dt));
  const dx = wx - x, dy = wy - y, d = hyp(dx, dy); if (!(d > 1e-6)) return;
  let ex = dx / d, ey = dy / d; if (sp > d) sp = d;
  if (u.sideT > s.t) { ey += u.side_step * 0.8; const l = hyp(ex, ey) || 1; ex /= l; ey /= l; } // (stuck on the ground itself: the stall watch)
  const slip = way ? way.slip : 0, a = avoid(s, i, u, ex, ey, sp, dt, slip), got = a ? a.sp > 0 ? stride(s, i, u, a.x, a.y, a.sp, slip) : 0 : stride(s, i, u, ex, ey, sp, slip);
  u.standT = null; u.aside = 0;
  if (got < sp * 0.25) { ask(s, i, u, gx, gy); u.heldT = (u.heldT || 0) + dt; u.queue = s.t + 0.4; if (u.heldT > 0.3) u.moving = false; } else if (u.heldT) u.heldT = Math.max(0, u.heldT - 2 * dt);
}
// Room for those behind (GEP 2026-12-28): the first to have a foe in reach used to stop right there, side by side, and nobody behind
// them ever got to fire, with open ground in front of them all. Whoever is held up asks the friends who stand between him and where he
// is going, a few times a second; one who fires at a foe from further off than he must then moves up, firing (sim.js), and asks on.
const ASK_T = 0.8, ASK_N = 4, UP_SHARE = 0.65; // (ASK_N: once he has been held up for a second; UP_SHARE: of his reach; no nearer than that)
function ask(s, i, u, gx, gy, on) { // on: he moves up himself, and hands it on
  if ((Math.floor(s.t * 30 + 0.5) + u.id) & 7) return;
  if (!on) { u.asks = s.t - u.askAt < 1 ? u.asks + 1 : 1; u.askAt = s.t; if (u.asks < ASK_N) return; }
  const x = bX[i], y = bY[i], R = bR[i], dx = gx - x, dy = gy - y, l = hyp(dx, dy); if (!(l > 1e-6)) return;
  const q = around(i, x, y, R + bTop + 8);
  for (let k = 0; k < q; k++) {
    const j = nb[k]; if (bS[j] !== bS[i] || bH[j] === DUG) continue;
    const px = bX[j] - x, py = bY[j] - y, d = hyp(px, py); if (d < R + bR[j] + 8 && px * dx + py * dy > 0.35 * d * l) bU[j].upT = s.t + ASK_T;
  }
}
// One step up to his foe t, whose edge is gap px away, for somebody behind him. False: he keeps his ground.
function moveUp(s, i, u, t, gap, reach, dt) {
  if (!(u.upT > s.t) || u.rootT > s.t || !(gap > reach * UP_SHARE)) return false;
  const dx = t.x - bX[i], dy = t.y - bY[i], d = hyp(dx, dy); if (!(d > 1e-6)) return false;
  const sp = 0.8 * u.spd * (u.terrK || 1) * dt, a = stride(s, i, u, dx / d, dy / d, sp, 0); if (a >= sp * 0.25) return true;
  ask(s, i, u, t.x, t.y, true); return false;
}
function wait(s, i, u, dt) { u.moving = false; u.queue = s.t + 0.4; u.avS = 0; stand(s, i, u, dt); }
// Whoever stands keeps his ground. Only where two have come to stand in each other (set down together, or let out of a wall) does
// the one who came last walk aside, at half his pace, until he has room.
function stand(s, i, u, dt) {
  if (u.standT == null) u.standT = s.t;
  if (u.hurry > 1) u.hurry = 1;
  if (!u.aside && ((Math.floor(s.t * 30 + 0.5) + u.id) & 7)) return;
  const x = bX[i], y = bY[i], R = bR[i], q = around(i, x, y, (R + bTop) * FULL), lim = u.aside ? 0.94 : 0.75;
  let ax = 0, ay = 0, in_ = false;
  for (let k = 0; k < q; k++) {
    const j = nb[k], o = bU[j]; if (bH[j] !== STANDS || o.standT > u.standT || (o.standT === u.standT && o.id > u.id)) continue;
    const dx = bX[j] - x, dy = bY[j] - y, w = (R + bR[j]) * FULL, d = hyp(dx, dy); if (d >= w * lim) continue;
    in_ = true; const f = 1 - d / w; if (d > 1e-6) { ax -= dx / d * f; ay -= dy / d * f; } else ay += u.id & 1 ? 1 : -1;
  }
  if (!in_) { u.aside = 0; return; }
  const l = hyp(ax, ay); if (l < 0.05) { ax += u.side ? -1 : 1; } // between two of them: on, toward the enemy
  const g = hyp(ax, ay) || 1;
  u.aside = stride(s, i, u, ax / g, ay / g, 0.5 * u.spd * (u.terrK || 1) * dt, 1) > 0 ? 1 : 0; if (u.aside) u.moving = true;
}
// Hand to hand he steps up to his foe, so near that the man behind him reaches the same foe over his shoulder: two rows fight where
// the ground has room for one. Straight on or not at all, striking all the while. gap: how far off the foe is, edge to edge.
function close(s, i, u, t, gap, reach, dt) {
  const on = gap - Math.max(1, reach - 2 * bR[i] - 1); if (!(on > 0.5) || u.rootT > s.t) return false;
  const dx = t.x - bX[i], dy = t.wall ? 0 : t.y - bY[i], d = hyp(dx, dy); if (!(d > 1e-6)) return false;
  return stride(s, i, u, dx / d, dy / d, Math.min(on, 0.7 * u.spd * (u.terrK || 1) * dt), 0, true) > 0;
}
function tight(i) { // in between friends who stand there: no place to stop
  const x = bX[i], y = bY[i], R = bR[i], q = around(i, x, y, (R + bTop) * 0.7);
  for (let k = 0; k < q; k++) { const j = nb[k], w = (R + bR[j]) * 0.7, dx = bX[j] - x, dy = bY[j] - y; if (bH[j] === STANDS && bS[j] === bS[i] && dx * dx + dy * dy < w * w) return true; }
  return false;
}

// Keep ground units out of what they cannot enter: push out along the distance field (they slide along edges).
function collide(s, u) {
  const map = s.map, m = u.mob != null ? u.mob : (u.mob = mobOf(u.def));
  if (m < 0 || (bandsOf(map) < 2 && (u.x < map.x0 - 80 || u.x > map.x1 + 80))) return; // (on the island the bases have a shore too, in the valleys the foot of a ridge)
  const r = Math.min(u.r, GROUND_R) * 0.92, q = sample(map, map.sdf[m], u.x, u.y);
  if (q.v >= r) return;
  const g = hyp(q.gx, q.gy);
  if (g > 0.05) { const k = (r - q.v) / g; u.x += q.gx / g * Math.min(k, 6); u.y += q.gy / g * Math.min(k, 6); }
  else { const j = nearestOpen(map, m, cellOf(map, u.x, u.y)); if (j >= 0) { u.x += (cX(map, j) - u.x) * 0.5; u.y += (cY(map, j) - u.y) * 0.5; } }
  u.bump = (u.bump || 0) + 1; // counted by the pathing checks
}

function pace(u, dt) { // smoothed velocity: who is on the move, and how fast
  if (u.ox != null && dt > 0) { u.vx = (u.vx || 0) * 0.6 + (u.x - u.ox) / dt * 0.4; u.vy = (u.vy || 0) * 0.6 + (u.y - u.oy) / dt * 0.4; }
  u.ox = u.x; u.oy = u.y;
}
// After moving: terrain flags for combat and the view, speed for the next step, and crushing.
function afterMove(s, u, dt) {
  const map = s.map, m = u.mob != null ? u.mob : (u.mob = mobOf(u.def));
  if (m < 0) return;
  const i = cellOf(map, u.x, u.y), t = map.type[i];
  pace(u, dt); u.terr = t;
  u.cover = m === FOOT ? COVER[t] : 1;
  u.hide = m <= HORSE ? HIDE[m][t] : 1;
  const h = map.hgt[i];
  u.highK = h > 1 ? 1 + HIGH_RANGE * clamp(h / HILL_H, 0, 1) : 1;
  u.terrK = Math.max(0.2, SPEED[m][t] || 0.3) / (1 + SLOPE_K[m] * map.slope[i] * 0.8);
  u.crater = map.crater ? map.crater[i] : 0; // 0..255: how deep a crater it is crossing
  if (u.crater && CRATER_SLOW[m]) u.terrK *= 1 - CRATER_SLOW[m] * u.crater / 255;
  if (CRUSHER[m] && u.x > map.x0 - 60 && u.x < map.x1 + 60) crush(s, u, dt);
}
// The buckets of trees (map.tb) as a flat list: every tank and walker looks into thirty of them with every step it takes.
const TREES = new WeakMap(); let treesMap = null, trees = null;
function treesOf(map) {
  if (map === treesMap) return trees;
  let T = TREES.get(map);
  if (!T) { const w = Math.ceil(map.W / 16) + 1, h = Math.ceil(map.H / 16) + 1; T = { w, h, at: new Array(w * h).fill(null) }; for (const [k, l] of map.tb) { const bx = k % 1000, by = (k / 1000) | 0; if (bx < w && by < h) T.at[by * w + bx] = l; } TREES.set(map, T); }
  treesMap = map; return (trees = T);
}
function crush(s, u, dt) {
  const map = s.map, R = u.r * 0.85, m = u.mob, { nx, ny, type } = map;
  // trees under the hull or the feet go down, falling away from it
  const bx0 = ((u.x - R - TREE_R) / 16) | 0, bx1 = ((u.x + R + TREE_R) / 16) | 0, by0 = ((u.y - R - TREE_R) / 16) | 0, by1 = ((u.y + R + TREE_R) / 16) | 0;
  let felled = false; const T = treesOf(map);
  for (let by = Math.max(0, by0); by <= by1 && by < T.h; by++) for (let bx = Math.max(0, bx0); bx <= bx1 && bx < T.w; bx++) {
    const ids = T.at[by * T.w + bx]; if (!ids) continue;
    for (const id of ids) { const t = map.trees[id]; if (t.alive && hyp(t.x - u.x, t.y - u.y) < R + 3) { fellTree(s, t, datan2(t.y - u.y, t.x - u.x) * 0.5 + datan2(u.y - (u.py ?? u.y), u.x - (u.px ?? u.x)) * 0.5, 'crush'); felled = true; } }
  }
  if (felled) settleTrees(map, u.x, u.y, R + TREE_R + 4);
  // houses and walls under it
  const r2 = Math.ceil(R / CELL), cx = (u.x / CELL) | 0, cy = (u.y / CELL) | 0, y1 = Math.min(ny - 1, cy + r2), x1 = Math.min(nx - 1, cx + r2); let hitH = null;
  for (let y = Math.max(0, cy - r2); y <= y1; y++) for (let x = Math.max(0, cx - r2), j = y * nx + x; x <= x1; x++, j++) {
    const tp = type[j]; if ((tp !== HOUSE && tp !== WALL) || hyp((x + 0.5) * CELL - u.x, (y + 0.5) * CELL - u.y) > R + 2) continue;
    if (tp === HOUSE) (hitH || (hitH = new Set())).add(map.owner[j]);
    else breakWall(s, map.walls[map.owner[j]]);
  }
  if (hitH) for (const id of hitH) { const h = map.houses[id]; if (!h.alive) continue; damageHouse(s, h, h.maxHp / CRUSH_T[m] * dt, 'crush'); if (s.t - (h.dustT || 0) > 0.5) { h.dustT = s.t; s.events.length < 600 && s.events.push({ k: 'crush', x: u.x, y: u.y, id: h.id }); } }
  u.px = u.x; u.py = u.y;
}
function fellTree(s, t, a, how) {
  t.alive = false; t.fallA = a; t.how = t.fire != null && how !== 'crush' ? 'burn' : how; t.downT = s.t; how = t.how;
  if (s.events.length < 600) s.events.push({ k: 'treefall', id: t.id, x: t.x, y: t.y, a, how });
}
// woods cells with no standing tree near them become felled woods (passable to wheels)
function settleTrees(map, x, y, r) {
  const c0 = Math.max(0, ((x - r) / CELL) | 0), c1 = Math.min(map.nx - 1, ((x + r) / CELL) | 0), r0 = Math.max(0, ((y - r) / CELL) | 0), r1 = Math.min(map.ny - 1, ((y + r) / CELL) | 0);
  let changed = false;
  for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) {
    const i = cy * map.nx + cx; if (map.type[i] !== WOODS) continue;
    const px = (cx + 0.5) * CELL, py = (cy + 0.5) * CELL;
    let stand = false;
    for (let by = ((py - TREE_R) / 16) | 0; by <= ((py + TREE_R) / 16 | 0) && !stand; by++) for (let bx = ((px - TREE_R) / 16) | 0; bx <= ((px + TREE_R) / 16 | 0) && !stand; bx++) {
      const ids = map.tb.get(by * 1000 + bx); if (ids) for (const id of ids) { const t = map.trees[id]; if (t.alive && hyp(t.x - px, t.y - py) < TREE_R) { stand = true; break; } }
    }
    if (!stand) { map.type[i] = STUMPS; changed = true; }
  }
  if (changed) dirty(map);
}
// ---------------------------------------------------------------- fire
// Flamers and incendiary blasts set trees and houses alight. A burning tree now and then sets a close neighbour alight (a
// few generations at most, so a fire burns a patch of woods, not the whole map) and falls, burnt out, after BURN_T
// seconds. A burning house loses HP until it collapses, unless it burns out first.
const BURN_T = 7, SPREAD_R = 24, SPREAD_P = 0.22, SPREAD_GEN = 3, HOUSE_BURN = 16, HOUSE_BURN_DMG = 1 / 22;
function ignite(s, t, gen) {
  if (!t.alive || t.fire != null) return;
  t.fire = s.t; t.gen = gen; t.spreadT = s.t + 1;
  (s.map.burning || (s.map.burning = [])).push(t.id);
  if (s.events.length < 600) s.events.push({ k: 'ignite', id: t.id, x: t.x, y: t.y });
}
function igniteNear(s, x, y, r, gen) {
  const map = s.map;
  for (let by = ((y - r) / 16) | 0; by <= ((y + r) / 16 | 0); by++) for (let bx = ((x - r) / 16) | 0; bx <= ((x + r) / 16 | 0); bx++) {
    const ids = map.tb.get(by * 1000 + bx); if (!ids) continue;
    for (const id of ids) { const t = map.trees[id]; if (t.alive && t.fire == null && hyp(t.x - x, t.y - y) < r) ignite(s, t, gen); }
  }
}
function igniteHouse(s, h) {
  if (!h.alive || h.fire != null) return;
  h.fire = s.t;
  if (s.events.length < 600) s.events.push({ k: 'ignite', house: h.id, x: h.x, y: h.y });
}
function burn(s, dt) {
  const map = s.map, list = map.burning;
  if (list && list.length) {
    let out = null;
    for (let k = 0; k < list.length; k++) {
      const t = map.trees[list[k]];
      if (!t.alive) { (out || (out = list.slice(0, k))); continue; }
      if (s.t >= t.spreadT) { // every second: maybe set a neighbour alight
        t.spreadT += 1;
        if (t.gen < SPREAD_GEN) for (let by = ((t.y - SPREAD_R) / 16) | 0; by <= ((t.y + SPREAD_R) / 16 | 0); by++) for (let bx = ((t.x - SPREAD_R) / 16) | 0; bx <= ((t.x + SPREAD_R) / 16 | 0); bx++) {
          const ids = map.tb.get(by * 1000 + bx); if (!ids) continue;
          for (const id of ids) { const n = map.trees[id]; if (n.alive && n.fire == null && hyp(n.x - t.x, n.y - t.y) < SPREAD_R && hash3(t.id, id, t.spreadT) < SPREAD_P) ignite(s, n, t.gen + 1); }
        }
      }
      if (s.t - t.fire >= BURN_T) { fellTree(s, t, hash3(t.id, 5, 9) * TAU, 'burn'); settleTrees(map, t.x, t.y, TREE_R * 2 + 4); if (!out) out = list.slice(0, k); continue; }
      if (out) out.push(list[k]);
    }
    if (out) map.burning = out;
  }
  for (const h of map.houses) if (h.alive && h.fire != null) {
    if (s.t - h.fire > HOUSE_BURN) { h.fire = null; h.burnt = true; } // burnt out: a blackened shell, still standing
    else damageHouse(s, h, h.maxHp * HOUSE_BURN_DMG * dt, 'burn');
  }
}
// Shots that hit a soldier in cover hit the cover too: a house under fire is slowly shot to pieces, a heavy round can bring
// a tree down, and flamers set either alight. blocked: the damage the cover took off the hit.
function coverHit(s, u, blocked, type, fire) {
  const map = s.map; if (!map || u.terr == null || blocked <= 0) return;
  if (u.terr === HOUSE) {
    const h = map.houses[map.owner[cellOf(map, u.x, u.y)]];
    if (!h || !h.alive) return;
    if (fire) igniteHouse(s, h);
    damageHouse(s, h, blocked * (type === 'blast' ? 1 : type === 'pen' || type === 'energy' ? 0.8 : 0.35), 'shot');
  } else if (u.terr === WOODS) {
    if (fire) { igniteNear(s, u.x, u.y, 16, 0); return; }
    if (blocked < 120) return;
    let best = null, bd = 18;
    for (let by = ((u.y - 18) / 16) | 0; by <= ((u.y + 18) / 16 | 0); by++) for (let bx = ((u.x - 18) / 16) | 0; bx <= ((u.x + 18) / 16 | 0); bx++) {
      const ids = map.tb.get(by * 1000 + bx); if (ids) for (const id of ids) { const t = map.trees[id], d = hyp(t.x - u.x, t.y - u.y); if (t.alive && d < bd) { bd = d; best = t; } }
    }
    if (best && hash3(best.id, (s.t * 30) | 0, 3) < blocked / 1500) { fellTree(s, best, hash3(best.id, 1, 2) * TAU, 'blast'); settleTrees(map, best.x, best.y, TREE_R * 2 + 4); }
  }
}

function damageHouse(s, h, dmg, how) {
  if (!h.alive) return;
  h.hp -= dmg; h.hitT = s.t;
  if (h.hp > 0) return;
  h.alive = false; h.hp = 0; h.ruinT = s.t; h.fire = null;
  for (const i of h.cells) map_set(s.map, i, RUIN);
  dirty(s.map);
  if (s.events.length < 600) s.events.push({ k: 'collapse', id: h.id, x: h.x, y: h.y, how });
}
function breakWall(s, w) {
  if (!w || !w.alive) return;
  w.alive = false;
  for (const i of w.cells) map_set(s.map, i, RUIN);
  dirty(s.map);
  if (s.events.length < 600) s.events.push({ k: 'wallbreak', id: w.id, x: (w.x0 + w.x1) / 2, y: (w.y0 + w.y1) / 2 });
}
function map_set(map, i, t) { if (map.type[i] === HOUSE || map.type[i] === WALL || map.type[i] === WOODS) map.type[i] = t; }
function dirty(map) { map.ver++; map.dirty = true; }

// Explosions wreck the ground they land on: houses take damage, trees go down and field walls are breached, heavy ones crack
// boulders, and blasts in a pond boil it away (GEP 2026-12-19). What a blast does not bring down at once it weakens (t.dmg, w.dmg),
// so shelling that goes on levels everything it reaches in the end, whatever the size of the shells (GEP 2026-12-23: "make sure
// that all objects that should be destroyed by explosions are actually destroyed"). The view breaks the rest: next/wreckables.js.
// strike: a base strike's warhead (ICBM, orbital lance, plasma cannon bolt; sim.js w.strike)
const FELL_MIN = 60, TREE_HP = { old: 900, pine: 550, leaf: 600 }, WALL_HP = { fence: 150, hedge: 300, stone: 500 };
function blast(s, x, y, r, dmg, type, burn, strike) {
  const map = s.map; if (!map) return;
  const near = x >= map.x0 - 60 && x <= map.x1 + 60; if (!near && (x < map.x0 - r || x > map.x1 + r)) return; // (a strike on a base reaches out of it by its whole radius)
  const flash = !!strike && dmg >= POND_FLASH;
  if (dmg >= 60 && map.ponds.length) boil(s, x, y, r, dmg, type, burn, flash); // (first: a pond boiled dry by this blast takes its crater)
  if (near) crater(map, x, y, r, dmg, type);
  if (dmg >= ROCK_MIN && map.rocks.length) chipRocks(s, x, y, r, dmg, type, flash);
  const k = type === 'blast' ? 1 : type === 'energy' ? 0.8 : type === 'pen' ? 0.5 : 0.3;
  for (const h of map.houses) if (h.alive && Math.abs(h.x - x) < r + 30 && hyp(h.x - x, h.y - y) < r + Math.max(h.w, h.d) / 2) { if (burn) igniteHouse(s, h); damageHouse(s, h, dmg * k, 'blast'); }
  if (burn) igniteNear(s, x, y, Math.max(14, r * 0.8), 0);
  const kd = k * dmg; if (k < 0.5 || kd < FELL_MIN) return; // (bullets, arrows and flak leave trees and walls standing)
  // trees: a heavy blast throws those near it down outright, by chance (the harder the likelier); any blast wears down the ones it reaches
  const p = dmg >= 250 ? Math.min(1, dmg / 1200) : 0, rr = Math.max(14, r * 0.7), R = Math.max(14, r);
  let any = false;
  for (let by = ((y - R) / 16) | 0; by <= ((y + R) / 16 | 0); by++) for (let bx = ((x - R) / 16) | 0; bx <= ((x + R) / 16 | 0); bx++) {
    const ids = map.tb.get(by * 1000 + bx); if (!ids) continue;
    for (const id of ids) {
      const t = map.trees[id]; if (!t.alive) continue;
      const d = hyp(t.x - x, t.y - y); if (d >= R) continue;
      t.dmg = (t.dmg || 0) + kd * (1 - 0.6 * d / R);
      if (t.dmg >= (TREE_HP[t.kind] || 600) || (d < rr && p > 0 && hash3(id, x * 8, y * 8) < p)) { fellTree(s, t, datan2(t.y - y, t.x - x), burn ? 'burn' : 'blast'); any = true; }
    }
  }
  if (any) settleTrees(map, x, y, R + TREE_R + 4);
  // field walls: breached at once by a heavy blast close by, else worn down
  for (const w of map.walls) {
    if (!w.alive) continue;
    const d = segDist(x, y, w.x0, w.y0, w.x1, w.y1); if (d >= r) continue;
    w.dmg = (w.dmg || 0) + kd * (1 - 0.6 * d / r);
    if (w.dmg >= (WALL_HP[w.kind] || 300) || (dmg >= 300 && d < r * 0.6)) breakWall(s, w);
  }
}
// A blast of 120 damage or more digs a crater where the view draws one (battlefield3d.js keeps to the same rules: bullets and flak
// dig none, a pond closes over it, smaller blasts only scorch the grass). The deepest crater at a spot counts (0..255 per cell)
// and every crater dug over it churns the ground a little deeper (30% of the shallower one, GEP 2026-12-19); it stays for the
// rest of the match, so a shelled field gets rougher and rougher; afterMove slows vehicles in it (CRATER_SLOW).
function crater(map, x, y, splash, dmg, type) {
  const tw = map.crater ? typeAt(map, x, y) : 0;
  if (!map.crater || !(dmg >= 120) || type === 'pierce' || type === 'aa' || tw === WATER || tw === DEEP || tw === FORD || tw === SEA) return;
  const big = dmg >= 3000, sp = splash || 20, r = big ? sp * 0.5 : clamp(sp * 0.5, 5, 26), R = r * 1.1, k = big ? 1 : clamp(dmg / 600, 0.35, 1);
  const c0 = Math.max(0, ((x - R) / CELL) | 0), c1 = Math.min(map.nx - 1, ((x + R) / CELL) | 0), r0 = Math.max(0, ((y - R) / CELL) | 0), r1 = Math.min(map.ny - 1, ((y + R) / CELL) | 0);
  for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) {
    const q = hyp((cx + 0.5) * CELL - x, (cy + 0.5) * CELL - y) / R; if (q >= 1) continue;
    const i = cy * map.nx + cx, v = Math.round(255 * k * (q < 0.6 ? 1 : (1 - q) / 0.4)), o = map.crater[i];
    if (v > 0) map.crater[i] = Math.min(255, (o > v ? o : v) + Math.round((o > v ? v : o) * 0.3));
  }
}

// ---------------------------------------------------------------- ponds boil dry (GEP 2026-12-19)
// "Too many explosions evaporate a pond, a massive one ends it instantly." Every blast that lands in a pond, or close enough
// for its splash to reach the water, heats it: high explosive fully, armour-piercing rounds a quarter, plasma and other energy
// weapons half again, incendiaries half again more; bullets and flak not at all. The water falls with the heat taken, in four
// steps, and the pond shrinks towards its middle: the shore it gives up is a bed of baked mud (MUD) that everything on the
// ground crosses, wheels and tracks too, and a lake's deep middle shrinks with it. Once it has taken its fill (POND_HEAT per
// px² of water, x its depth / 5: a small pond goes after a dozen heavy bombs, a lake after about 65) it is gone for the rest
// of the match. A base strike's warhead of POND_FLASH or more (an ICBM, an orbital lance, a plasma cannon bolt; not one a
// veil has worn down below that) boils any pond it reaches dry at once.
// Events for the views: 'boil' (each blast in a pond: L = the water left, 1..0), 'pond' (a step down), 'dry' (gone).
const POND_HEAT = 3, POND_FLASH = 5000, POND_Q = [0, 0.5, 0.71, 0.87, 1]; // POND_Q[step]: the outline (blobQ) still under water
const HEAT_K = { blast: 1, energy: 1.5, pen: 0.25 };
function pondCap(p) { return POND_HEAT * PI * p.rx * p.ry * p.depth / 5; }
function pondLevel(p) { return p.heat ? Math.max(0, 1 - p.heat / pondCap(p)) : 1; } // the water left: 1 full .. 0 dry
const pondStage = L => L > 0.75 ? 4 : L > 0.5 ? 3 : L > 0.25 ? 2 : L > 0 ? 1 : 0;
function boil(s, x, y, r, dmg, type, burn, flash) {
  const map = s.map, kt = HEAT_K[type] || 0; if (!kt) return;
  const reach = Math.max(6, (r || 0) * 0.6);
  for (let i = 0; i < map.ponds.length; i++) {
    const p = map.ponds[i]; if (p.dry) continue;
    const R = Math.max(p.rx, p.ry) * (1.25 + (p.a2 || 0)) + reach;
    if (Math.abs(x - p.x) > R || Math.abs(y - p.y) > R) continue;
    const q = blobQ(p, x, y), d = q <= 1 ? 0 : (q - 1) * Math.min(p.rx, p.ry); if (d >= reach) continue;
    const cap = pondCap(p);
    p.heat = Math.min(cap, (p.heat || 0) + (flash ? cap : dmg * kt * (burn ? 1.5 : 1) * (1 - d / reach)));
    const L = pondLevel(p), st = pondStage(L);
    if (s.events.length < 600) s.events.push({ k: 'boil', pond: i, x, y, L, flash });
    if (st !== (p.stage ?? 4)) pondStep(s, p, i, st, flash);
  }
}
// The pond's water shrinks to POND_Q[st] of its outline: the cells it leaves turn to mud (it only ever gets easier to cross).
function pondStep(s, p, i, st, flash) {
  const map = s.map, qL = POND_Q[st], R = Math.max(p.rx, p.ry) * (1.25 + (p.a2 || 0));
  p.stage = st; if (!st) p.dry = true;
  const c0 = Math.max(0, ((p.x - R) / CELL) | 0), c1 = Math.min(map.nx - 1, ((p.x + R) / CELL) | 0), r0 = Math.max(0, ((p.y - R) / CELL) | 0), r1 = Math.min(map.ny - 1, ((p.y + R) / CELL) | 0);
  for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) {
    const j = cy * map.nx + cx, t = map.type[j]; if (t !== WATER && t !== DEEP && t !== MUD) continue;
    const x = (cx + 0.5) * CELL, y = (cy + 0.5) * CELL; if (!inPond(p, x, y)) continue; // (not the island map's sea shore)
    const q = blobQ(p, x, y);
    map.type[j] = q < qL ? (p.deep && q < p.deep * qL ? DEEP : WATER) : MUD;
  }
  dirty(map);
  if (s.events.length < 600) s.events.push(st ? { k: 'pond', pond: i, stage: st, x: p.x, y: p.y } : { k: 'dry', pond: i, x: p.x, y: p.y, flash });
}

// ---------------------------------------------------------------- boulders crack (GEP 2026-12-19)
// Blasts of ROCK_MIN damage or more chip the boulders their splash reaches (armour-piercing rounds half); one that has taken
// ROCK_HP x its radius² (a 10 px boulder: 7000, about five heavy bombs) breaks into a heap of rubble (ruin cells, which every
// ground unit crosses and soldiers shelter in), and a strike that would flash-boil a pond shatters every boulder it reaches.
const ROCK_MIN = 600, ROCK_HP = 70;
function chipRocks(s, x, y, r, dmg, type, flash) {
  const map = s.map, kt = type === 'blast' || type === 'energy' ? 1 : type === 'pen' ? 0.5 : 0; if (!kt) return;
  const reach = (r || 0) * 0.6 + 2;
  for (let k = 0; k < map.rocks.length; k++) {
    const b = map.rocks[k]; if (b.broken || Math.abs(b.x - x) > reach + b.r || Math.abs(b.y - y) > reach + b.r) continue;
    const d = hyp(b.x - x, b.y - y) - b.r; if (d >= reach) continue;
    b.dmg = (b.dmg || 0) + (flash ? ROCK_HP * b.r * b.r : dmg * kt * (d <= 0 ? 1 : 1 - d / reach));
    if (b.dmg >= ROCK_HP * b.r * b.r) breakRock(s, b, k, x, y);
  }
}
function breakRock(s, b, k, x, y) {
  const map = s.map, R = b.r + CELL; b.broken = true;
  const c0 = Math.max(0, ((b.x - R) / CELL) | 0), c1 = Math.min(map.nx - 1, ((b.x + R) / CELL) | 0), r0 = Math.max(0, ((b.y - R) / CELL) | 0), r1 = Math.min(map.ny - 1, ((b.y + R) / CELL) | 0);
  for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) {
    const j = cy * map.nx + cx; if (map.type[j] !== ROCK || map.owner[j] !== k) continue;
    const px = (cx + 0.5) * CELL, py = (cy + 0.5) * CELL; let o = -1;
    for (let n = 0; n < map.rocks.length; n++) { const q = map.rocks[n]; if (!q.broken && Math.abs(px - q.x) < q.r + 1 && hyp(px - q.x, py - q.y) <= q.r) { o = n; break; } } // a boulder it leaned on still stands there
    if (o >= 0) map.owner[j] = o; else { map.type[j] = RUIN; map.owner[j] = -1; }
  }
  dirty(map);
  if (s.events.length < 600) s.events.push({ k: 'rockbreak', id: k, x: b.x, y: b.y, r: b.r, a: datan2(b.y - y, b.x - x) });
}

// ---------------------------------------------------------------- line of sight (GEP 2026-12-16)
// Height of the ground under a point: the hills (a pond counts as its water surface, 0), bilinear between cell centres.
function groundAt(map, x, y) {
  if (!map) return 0;
  const fx = clamp(x / CELL - 0.5, 0, map.nx - 1.001), fy = clamp(y / CELL - 0.5, 0, map.ny - 1.001), cx = fx | 0, cy = fy | 0, tx = fx - cx, ty = fy - cy, i = cy * map.nx + cx, G = map.hgt;
  const v = (G[i] * (1 - tx) + G[i + 1] * tx) * (1 - ty) + (G[i + map.nx] * (1 - tx) + G[i + map.nx + 1] * tx) * ty;
  return v > 0 ? v : 0;
}
// Can a unit of movement type m stand at (x, y): in the lane, on ground it may enter, clear of what it cannot?
function canStand(map, m, x, y) { if (!map) return true; if (y < map.TOP || y > map.BOT) return false; const c = map.cost && map.cost[m]; return !c || c[cellOf(map, x, y)] < Infinity; }
// The house, field wall or boulder standing at a point, as a key for sightLine (a soldier sees out of the house it holds and is
// seen in it; a gun set on a boulder fires over it), or -1.
function ownAt(map, x, y) { if (!map) return -1; const i = cellOf(map, x, y), t = map.type[i]; return t === HOUSE || t === WALL || t === ROCK ? t * 65536 + map.owner[i] : -1; }
// How high anything reaches in each cell: the ground round it and what stands there when this is first asked. Cover only ever comes
// down (houses, walls and boulders to rubble, woods to stumps), so it stays true for the whole battle, and a shot above it needs
// no closer look (sightLine). Kept beside the map, never in a snapshot.
const ROOFS = new WeakMap(); let roofMap = null, roof = null;
function roofOf(map) {
  if (map === roofMap) return roof;
  let T = ROOFS.get(map);
  if (!T) {
    const { nx, ny, N, type, hgt } = map; T = new Float32Array(N);
    let house = 14, rock = 8, wall = 1.8; for (const k in HOUSE_TOP) house = Math.max(house, HOUSE_TOP[k]); for (const k in WALL_TOP) wall = Math.max(wall, WALL_TOP[k]); for (const r of map.rocks) rock = Math.max(rock, ROCK_K * r.r);
    for (let cy = 0, i = 0; cy < ny; cy++) for (let cx = 0; cx < nx; cx++, i++) {
      let g = 0; for (let y = Math.max(0, cy - 1); y <= Math.min(ny - 1, cy + 1); y++) for (let x = Math.max(0, cx - 1); x <= Math.min(nx - 1, cx + 1); x++) g = Math.max(g, hgt[y * nx + x]); // (groundAt reads the cells round it)
      const t = type[i], up = t === WOODS ? CANOPY : t === HOUSE ? house : t === WALL ? wall : t === ROCK ? rock : t === RUIN ? RUIN_TOP : 0;
      T[i] = (g + up) * 1.00001 + 0.001;
    }
    ROOFS.set(map, T);
  }
  roofMap = map; return (roof = T);
}
// Is the way clear for a shot from (ax, ay) at height az to (bx, by) at height bz? Heights are above the plain, ground included.
// arc lifts the middle of the path: a curved shot flies arc * 4k(1 - k) above the straight line at a fraction k of the way, so it
// clears what stands mid-way and only cover close to either end, on the side it comes from, still stops it. The first cut0 px
// and the last cut1 px (the shooter's and the target's own footprint) are left out, and so are the house, wall or boulder
// each of them stands in (own0, own1 from ownAt). Returns null if the way is clear, else where the shot is stopped:
// { x, y, z: the shot's height there, g: the ground's, what: 'hill' | 'house' | 'rock' | 'wall' | 'ruin' | 'woods', id }.
function sightLine(map, ax, ay, az, bx, by, bz, arc, cut0, cut1, own0, own1) {
  if (!map) return null;
  const dx = bx - ax, dy = by - ay, L = hyp(dx, dy);
  if (L < 1) return null;
  let k0 = cut0 / L, k1 = 1 - cut1 / L;
  const lo = map.kind === 'valleys' ? 0 : map.x0 - 70, hi = map.W - lo; // nothing stands outside the battlefield (the bases are flat and open; but for the ridges between them)
  if (dx !== 0) { const ka = (lo - ax) / dx, kb = (hi - ax) / dx; k0 = Math.max(k0, Math.min(ka, kb)); k1 = Math.min(k1, Math.max(ka, kb)); }
  else if (ax < lo || ax > hi) return null;
  if (!(k1 > k0)) return null;
  const n = Math.ceil((k1 - k0) * L / LOS_STEP), dk = (k1 - k0) / n, step = dk * L, { nx, ny } = map, top = roofOf(map);
  let wood = 0;
  for (let j = 0; j <= n; j++) {
    const k = k0 + dk * j, x = ax + dx * k, y = ay + dy * k, z = az + (bz - az) * k + 4 * arc * k * (1 - k);
    let cx = (x / CELL) | 0, cy = (y / CELL) | 0; if (cx < 0) cx = 0; else if (cx >= nx) cx = nx - 1; if (cy < 0) cy = 0; else if (cy >= ny) cy = ny - 1;
    const i = cy * nx + cx; if (z >= top[i]) continue; // above everything there
    const tp = map.type[i];
    let g = 0;
    if (map.hgt[i] > 0.05) { g = groundAt(map, x, y); if (g > z) return { x, y, z, g, what: tp === MOUNT ? 'mountain' : 'hill', id: -1 }; }
    if (tp === OPEN || tp === WATER || tp === STUMPS || tp === MOUNT || tp === DEEP || tp === FORD || tp === SEA || tp === MUD) continue;
    if (tp === WOODS) { if (z < g + CANOPY && (wood += step) > WOODS_SEE) return { x, y, z, g, what: 'woods', id: -1 }; continue; }
    let up = RUIN_TOP, what = 'ruin';
    if (tp === HOUSE || tp === WALL) {
      const o = map.owner[i], key = tp * 65536 + o; if (key === own0 || key === own1) continue;
      if (tp === HOUSE) { up = HOUSE_TOP[map.houses[o].style] || 14; what = 'house'; } else { up = WALL_TOP[map.walls[o].kind] || 1.8; what = 'wall'; }
    } else if (tp === ROCK) {
      const key = tp * 65536 + map.owner[i]; if (key === own0 || key === own1) continue;
      const r = map.rocks[map.owner[i]], q = r ? hyp(x - r.x, y - r.y) / r.r : 0;
      up = r ? ROCK_K * r.r * Math.sqrt(Math.max(0.09, 1 - q * q)) : 8; what = 'rock';
    }
    if (g + up > z) return { x, y, z, g, what, id: what === 'house' || what === 'wall' ? map.owner[i] : -1 };
  }
  return null;
}
// A shot that cover stopped on its way (sim.js): a house takes it like gunfire at a soldier inside it (coverHit), a heavy round
// may bring a tree down, a flamer sets the wood or the house alight. Hills, boulders and walls just eat it.
function shotCover(s, b, dmg, type, fire) {
  const map = s.map; if (!map || !b) return;
  if (b.what === 'house') {
    const h = map.houses[b.id]; if (!h || !h.alive) return;
    if (fire) igniteHouse(s, h);
    damageHouse(s, h, dmg * (type === 'blast' ? 1 : type === 'pen' || type === 'energy' ? 0.8 : 0.35), 'shot');
  } else if (b.what === 'woods') {
    if (fire) { igniteNear(s, b.x, b.y, 14, 0); return; }
    if (dmg < 120) return;
    let best = null, bd = 16;
    for (let by = ((b.y - 16) / 16) | 0; by <= ((b.y + 16) / 16 | 0); by++) for (let bx = ((b.x - 16) / 16) | 0; bx <= ((b.x + 16) / 16 | 0); bx++) {
      const ids = map.tb.get(by * 1000 + bx); if (ids) for (const id of ids) { const t = map.trees[id], d = hyp(t.x - b.x, t.y - b.y); if (t.alive && d < bd) { bd = d; best = t; } }
    }
    if (best && hash3(best.id, (s.t * 30) | 0, 7) < dmg / 1500) { fellTree(s, best, hash3(best.id, 3, 4) * TAU, 'blast'); settleTrees(map, best.x, best.y, TREE_R * 2 + 4); }
  }
}

// Once per step: rebuild what changed (crushed woods and houses open new routes). Fields are rebuilt one per step so a
// burst of destruction never stalls a frame; until then units use the old (more cautious) route.
function update(s, dt) {
  const map = s.map; if (!map) return;
  burn(s, dt || 1 / 30);
  if (map.dirty && s.t >= (map.rebuildAt || 0)) { map.dirty = false; map.rebuildAt = s.t + 0.75; derive(map); map.costVer = map.ver; }
  const k = staleField(map);
  if (k >= 0) { map.flow[k] = rebuildField(map, k); map.flowVer[k] = map.ver; }
}
// (the valleys have more fields than there are steps between two rebuilds: there the stalest goes first, or the last ones would never get their turn)
function staleField(map) {
  if (map.dirty || map.costVer !== map.ver) return -1; const all = bandsOf(map) > 2; let old = -1;
  for (let k = 0; k < map.flow.length; k++) if (map.flow[k] && map.flowVer[k] < map.ver && (old < 0 || map.flowVer[k] < map.flowVer[old])) { old = k; if (!all) break; }
  return old;
}

// ---------------------------------------------------------------- snapshots (online play, lockstep.js)
// The distance fields, cost grids and march fields are about 1.8 MB of numbers, all worked out from the cell types. A snapshot
// leaves out every one of them that is up to date (pack) and the receiver works them out again (unpack): the same arithmetic,
// so the same numbers to the last bit. Only grids that are waiting for a rebuild (ground was just destroyed) travel as they are,
// because the receiver could not get the stale version back from the new ground.
function pack(map) {
  const clean = !map.dirty && map.costVer === map.ver, o = Object.assign({}, map), lean = { cost: clean, flow: [] };
  o.flow = [];
  for (let k = 0; k < map.flow.length; k++) {
    const f = map.flow[k] || null, skip = !!f && clean && map.flowVer[k] === map.ver;
    lean.flow.push(skip); o.flow.push(skip ? null : f);
  }
  if (clean) { o.sdf = null; o.cost = null; }
  if (map.ship) { o.ship = null; o.subm = null; o.seaHold = null; lean.ship = true; } // the receiver works the sea out again (it never changes)
  if (map.crater && !map.crater.some(v => v)) { o.crater = null; lean.crater = true; } // no crater dug yet: the receiver starts an empty grid
  if (map.jam) { lean.jam = map.jam.map(j => !!j && j.ver === map.costVer); o.jam = map.jam.map((j, k) => lean.jam[k] ? { ver: j.ver, at: j.at } : j); }
  const J = map.jamNext, j = J && JOBS.get(map);
  if (J && !J.f && J.ver !== map.costVer && j && j.of === J) { const own = BF; BF = j.table; strips(0); o.jamNext = { k: J.k, ver: J.ver, at: J.at, due: J.due, f: written(map) }; BF = own; } // (its ground is gone: the outcome travels)
  o.lean = lean;
  return o;
}
// A field travels only when the ground has changed since it was laid: a moment later all can be worked out again, and nothing but the
// ground travels. On the valleys' grid (LARGE squares and more) that is a sixth of what it can be otherwise, up to 50 MB, so there the host
// waits for such a moment (settled) and has everybody drop the ways round jams that still belong to an older ground (an order, tidy).
const LARGE = 100000, oldJam = (map, j) => !!j && j.ver !== map.costVer;
const settled = map => map.N < LARGE || !map.dirty && map.costVer === map.ver && map.flow.every((f, k) => !f || map.flowVer[k] === map.ver);
const untidy = map => map.N >= LARGE && (oldJam(map, map.jamNext) || (map.jam || []).some(j => oldJam(map, j)));
function tidy(map) { if (oldJam(map, map.jamNext)) map.jamNext = null; if (map.jam) map.jam.forEach((j, k) => { if (oldJam(map, j)) map.jam[k] = null; }); }
function unpack(map) {
  const lean = map.lean; if (!lean) return map;
  delete map.lean;
  if (lean.crater) map.crater = new Uint8Array(map.N);
  if (lean.ship) deriveSea(map);
  if (lean.cost) derive(map);
  for (let k = 0; k < lean.flow.length; k++) if (lean.flow[k]) map.flow[k] = rebuildField(map, k);
  if (lean.jam) for (let k = 0; k < lean.jam.length; k++) if (lean.jam[k]) map.jam[k].f = jamField(map, k, map.jam[k].at);
  if (map.jamNext && !map.jamNext.f) jamLay(map);
  return map;
}

// A mine needs open ground (not inside rocks, water, houses or mountains).
function mineOk(s, x, y) { const t = typeAt(s.map, x, y); return t !== ROCK && t !== WATER && t !== HOUSE && t !== MOUNT && t !== DEEP && t !== FORD && t !== SEA; }

// Every movement type must have a fair route across the map (no row with a detour of more than ~60%), and no stretch of the
// lane may be squeezed: in every column at least 40% of the rows stay open to tanks, with one gap of 12 cells or more (96 px
// plus the tanks' own clearance on both sides), so a crowd never has to file through a slit.
const SQUEEZE = 0.4, GAP_MIN = 12;
function validate(map) {
  map.flow = []; map.flowVer = []; map.costVer = map.ver;
  const span = (map.cx1 - map.cx0) * CELL, rows = map.cy1 - map.cy0 + 1, tc = map.cost[TRACK];
  for (let cx = map.cx0; cx <= map.cx1; cx++) {
    let open = 0, run = 0, best = 0;
    for (let cy = map.cy0; cy <= map.cy1; cy++) if (tc[cy * map.nx + cx] < Infinity) { open++; run++; if (run > best) best = run; } else run = 0;
    if (open < rows * SQUEEZE || best < GAP_MIN) return false;
  }
  for (let m = 0; m < NMOB; m++) {
    const limit = m === FOOT ? 1.45 : m === WHEEL ? 1.85 : 1.7;
    for (let side = 0; side < (map.asym ? 2 : 1); side++) { // (a mirrored map: red's routes are blue's)
      const F = field(map, m, side).F, cx = side ? map.cx1 : map.cx0;
      let worst = 0, open = 0;
      for (let cy = map.cy0; cy <= map.cy1; cy++) { const i = cy * map.nx + cx, v = F[i]; if (v < Infinity && map.cost[m][i] < Infinity) { open++; worst = Math.max(worst, v / span); } }
      if (open < (map.cy1 - map.cy0 + 1) * 0.7 || worst > limit) return false;
    }
    field(map, m, 1);
  }
  return true;
}
// The island map: the top half (the bottom is its mirror image) must not be squeezed between the sea and the mountains, and from
// each blue base every movement type needs a fair route to both red bases (the map is symmetric, so red's routes are the same).
function validateIsle(map) {
  map.flow = []; map.flowVer = []; map.costVer = map.ver;
  const tc = map.cost[TRACK], halves = map.asym ? 2 : 1; // (four lands: the bottom half is no longer the top's mirror image)
  for (let hf = 0; hf < halves; hf++) {
    const ya = hf ? Math.ceil(map.midY / CELL - 0.5) : map.cy0, yb = hf ? map.ny - 1 - map.cy0 : Math.floor(map.midY / CELL - 0.5), rows = yb - ya + 1;
    for (let cx = map.gx0; cx <= map.gx1; cx++) {
      let open = 0, run = 0, best = 0;
      for (let cy = ya; cy <= yb; cy++) if (tc[cy * map.nx + cx] < Infinity) { open++; run++; if (run > best) best = run; } else run = 0;
      if (open < rows * 0.33 || best < GAP_MIN) return false;
    }
  }
  for (let m = 0; m < NMOB; m++) {
    const limit = m === FOOT ? 1.6 : m === WHEEL ? 2.0 : 1.85;
    for (let side = 0; side < halves; side++) for (let b = 0; b < halves; b++) for (let g = 0; g < 2; g++) { // from each base (blue top alone on a mirrored map) to both enemy bases
      const sx = side ? map.W - (map.x0 - 80) : map.x0 - 80, cxs = (sx / CELL) | 0, gxg = side ? (map.gx0 + 0.5) * CELL : (map.gx1 + 0.5) * CELL;
      const F = field(map, m, side, g).F, gy = map.TOP + g * map.bdy + map.band / 2, yb0 = map.TOP + b * map.bdy;
      let worst = 0, open = 0, n = 0;
      for (let y = yb0 + 30; y <= yb0 + map.band - 30; y += CELL) {
        const i = ((y / CELL) | 0) * map.nx + cxs; n++;
        if (F[i] < Infinity && map.cost[m][i] < Infinity) { open++; worst = Math.max(worst, F[i] / hyp(gxg - sx, gy - y)); }
      }
      if (open < n * 0.7 || worst > limit) return false;
    }
  }
  for (let m = 0; m < NMOB; m++) for (let k = 0; k < 4; k++) field(map, m, k >> 1, k & 1); // the rest, up front
  return true;
}
// What the selected unit's ground gives it (info panel)
function info(s, u) {
  if (!s.map || u.fly || u.terr == null) return null;
  const m = u.mob, t = u.terr, bits = [];
  if (u.cover < 1) bits.push(Math.round((1 - u.cover) * 100) + '% cover from gunfire');
  if (u.hide < 1) bits.push('hard to spot');
  if (u.highK > 1.005) bits.push('high ground +' + Math.round((u.highK - 1) * 100) + '% range');
  if (u.crater > 40 && CRATER_SLOW[m]) bits.push('crossing a crater');
  if (u.terrK < 0.95) bits.push('speed ' + Math.round(u.terrK * 100) + '%');
  if (u.blind > s.t) bits.push('no clear shot at its target: moving to get one'); // sim.js: weapon 0 in range, but the way is blocked
  const k = m != null ? m : mobOf(u.def); // (ships steer by their own code and never cache a movement type)
  return { ground: TYPES[t], mob: MOBS[k] || (k === SHIP ? 'Ship' : k === SUBM ? 'Submarine' : ''), text: TYPES[t] + (bits.length ? ': ' + bits.join(', ') : '') };
}
// One line per movement type for the help screen
function rules() {
  const name = (m, t) => { const sp = SPEED[m][t]; return sp === 0 ? 'goes round' : CRUSHER[m] && (t === WOODS || t === HOUSE || t === WALL) ? 'crushes it' : 'through (' + Math.round(sp * 100) + '% speed)'; };
  return MOBS.map((mob, m) => ({ mob, woods: name(m, WOODS), house: name(m, HOUSE), wall: name(m, WALL), water: name(m, WATER), deep: name(m, DEEP), rocks: name(m, ROCK), mountain: name(m, MOUNT), ford: name(m, FORD), sea: name(m, SEA), mud: name(m, MUD) }));
}

// Fingerprint of this file's source: online, players must all run exactly the same terrain rules.
const FINGERPRINT = (() => { const src = String(lanefrontTerrain); let h = 2166136261; for (let i = 0; i < src.length; i++) h = Math.imul(h ^ src.charCodeAt(i), 16777619); return (h >>> 0).toString(36); })();

const api = { setDbg: d => { DBG = d; }, pack, unpack, settled, untidy, tidy, FINGERPRINT, CELL, OPEN, WOODS, HOUSE, RUIN, ROCK, WATER, WALL, STUMPS, MOUNT, DEEP, FORD, SEA, MUD, TYPES, mtnQ, mtnProf, blobQ, MTN_FOOT, MTN_SKIRT,
  seaType, seaDepth, seaHW, seaInn, backInn, seaFace, ellQ, SHORE, SEA_D, FORD_D, ISLE_H, FOOT, HORSE, WHEEL, TRACK, WALKER, MOBS, SPEED, COVER, CLEAR, HILL_H, HOUSE_HP,
  SHIP, SUBM, deriveSea, seaField, steerSea, collideSea, afterSea, seaLaunch, seaOk, torpRun, SEA_GOAL,
  mobOf, generate, landAt, bandsOf, borderAt, RACE_LAND, heightAt, typeAt, cellOf, steer, bodies, put, walk, stand, close, moveUp, stride, tight, pace, collide, afterMove, update, blast, coverHit, mineOk, info, rules, field, astar, sample, clearSeg, inRect, inPond, inBlob, segDist,
  landAtH, mtnAt, groundAt, ownAt, canStand, sightLine, shotCover, crater, CRATER_SLOW, pondCap, pondLevel, POND_Q, POND_FLASH, ROCK_HP, TREE_HP, WALL_HP, HOUSE_TOP, WALL_TOP, CANOPY, WOODS_SEE };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LanefrontTerrain = api;
})(typeof window !== 'undefined' ? window : globalThis);
