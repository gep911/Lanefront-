// Lanefront "next" renderer: buildings from real models (assets/next/blds.json, baked by tools/bake-next-blds.js from the free
// building packs GEP uploaded: Quaternius's Ultimate Fantasy RTS for Humanity, Elves and Dwarves, BitGem's orc RTS set for the
// Orcs, and the Elven tower, Moonwell and Magic Tree for the Elves' own buildings).
//
// Each building is one static mesh on one shared texture atlas, already fitted to its build tile with its door towards +x
// (the enemy). It draws with the same instanced material as the low-poly buildings (rig.js rigMaterial, with the atlas), so the
// build cut, the fall, the char and the team colour work the same; the vertex flags say which parts take the team colour
// (the RTS pack's roofs and flags; on the orc set, the red cloth in its texture). Until the pack has loaded, or for any building
// it has no model for, the view keeps the low-poly model (buildings.js).
//
// Ages 2-5: TRELLIS.2 models (made on GEP's PC from painted reference pictures; tools/next-blds/trellis-clean.py cuts them to
// game size), one pack per Age and race (assets/next/blds-a2-hum.json ... and blds-a2-all.json for the shared buildings and the
// defenses), each on its own atlas. assets/next/blds-index.json says which pack holds which model; a pack is fetched the first
// time a building needs one of its models, and until it is in, that building keeps its low-poly model.
//
// A model's row may say how it breaks when the building is destroyed (breakup.js): stuff: 'stone' | 'wood' | 'metal' | 'crystal', or
// a pair of them (the walls, and what lies above 55% of its height), and core: [r, g, b] (linear), or a pair: the colour of a fresh break.
//
// A race may have its buildings to itself, in all five Ages (race-packs.js blds): blds-index-<race>.json, laid out like
// blds-index.json, names its packs, blds-a<age>-<race>.json (on land, the HQ too: a3:elf:hq) and blds-a<age>-<race>-sea.json (on the
// shore). A pack named there takes the place of the whole row of that name in blds-index.json, and its models are drawn before
// anything else that building could stand in: a hall it borrows, a prop, the shared walls (a3:all:concwall), quay and pier.
// What such a model may bring, besides its mesh (all in sim units from the middle of its plot, front to +x):
//   turret, gun     where its gun turns, and the first vertex of the gun (the gun's vertices come last): one piece, pointing to +x (a gun
//                   made of parts of its own, codes 4 and 5 below, rolls back on its barrel only)
//   parts, part     moving parts, as the ships have them: [[pivot x, y, z, rig code], ...] and one byte a vertex, its part. The codes
//                   are rig.js's: 4 a turret, 5 its barrel, 10 a flag, 12 what spins, 15 the machinery of buildings (see there)
//   smoke           the mouths of its chimneys
//   crew            where the archers of a tower or castle stand: [[x, y, z], ...]; orbit: 1, they walk round it to face their target
//   yard            1: it brings its own yard, so dress-table.js sets nothing round it
// A pack with gem: 1 is of crystal: what glows in it shines in its own colour, or its owner's (rig.js o.gem); glass: how
// much of its green and blue paint is cut crystal that the light plays in, 0 to 1 (rig.js o.glass).
import * as THREE from 'three/webgpu';
import { rigMaterial, warmUp } from './rig.js';
import { atlasPage, atlasPages } from './atlas.js';
import { bytes, fetchPack } from './unpack.js';
import { dressOf } from './dress-table.js';
import { RACE_PACKS } from './race-packs.js';

export const BLD = { ready: false, failed: false, models: new Map(), mat: null, matSmooth: null, matLeaf: null, onReady: [], index: new Map(), own: new Set(), packs: new Map(), url: null }; // (index: model key -> its pack; own: the keys in packs of a race's own)
const lin = new Float32Array(256).map((_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });

// how a pack's buildings weather and what their walls are of (patina.js wear, o): wall: which scan lies on grey walls (0 rough blocks, 1 large ashlar, 2 brick, 6 broken plaster), size: how much larger, laid: how much of it
// shows; moss: how much of it on the roofs; lift: how far dark stone is lifted; gain: how much lighter all of it
const LATE = { wall: 6, size: 1.5, laid: 0.7 }, SCRAP = { wall: 7, moss: 0.2, laid: 0.85 };
const WEAR = { a1: { wall: 0 }, a2: { wall: 1 }, a3: { wall: 6 }, a4: LATE, a5: { wall: 1, lift: 1, grey: 0.52 }, 'a3-hq': { wall: 1, grey: 0.55 }, 'a2-hq': { wall: 1, grey: 0.5 }, 'a5-hq': { wall: 1, lift: 1, gain: 1.06 }, dwf: { wall: 1, size: 1.12, moss: 0.25, grey: 0.62 }, orc: { wall: 0, size: 1.2, moss: 0.35 }, elf: { wall: 1, size: 1.25, laid: 0.6 }, 'a3-orc': SCRAP, 'a4-orc': SCRAP, 'a5-orc': SCRAP };
const wearOf = name => { const [a, r] = name.split('-'); return WEAR[a + '-' + r] || WEAR[r] || WEAR[a] || {}; }; // (a5-hum-sea: a race's own shore buildings are built like the rest of its town)

// which pack holds which model (none to be had: those Ages keep their low-poly buildings)
async function readIndex(url) {
  const get = (f) => fetch(new URL(f, url)).then(r => r.ok ? r.json() : null).catch(() => null);
  const [I, ...L] = await Promise.all(['blds-index.json', ...Object.keys(RACE_PACKS).filter(r => RACE_PACKS[r].blds).map(r => 'blds-index-' + r + '.json')].map(get));
  if (I) for (const [pk, keys] of Object.entries(I.packs)) for (const k of keys) BLD.index.set(k, pk);
  for (const J of L) if (J) for (const [pk, keys] of Object.entries(J.packs)) {
    for (const [k, p] of BLD.index) if (p === pk) BLD.index.delete(k);
    for (const k of keys) { BLD.index.set(k, pk); BLD.own.add(k); }
  }
}
export async function loadBlds(url) {
  BLD.url = url; BLD.loading = true; BLD.failed = false;
  const index = readIndex(url);
  try {
    const P = await fetchPack(url);
    const painting = P.kit && atlasPages(P.kit); // (all the pages at once)
    const atlas = await atlasPage(P.atlas, { fixed: true }); // (its leaf cards count on the page's size)
    const white = BLD.white = P.white || [0, 0]; // (each material that can break knows its page's white square: rig.js, breakup.js)
    BLD.mat = rigMaterial({ map: atlas, grain: 0.2, white });  // flat-coloured models: faceted, like the low-poly ones, with a faint mottle
    BLD.matSmooth = rigMaterial({ map: atlas, normals: true, painted: true, wear: true, white }); // painted models: their own smooth normals
    BLD.matLeaf = rigMaterial({ map: atlas, normals: true, leafMip: Math.max(P.aw || 4096, P.ah || 4096), white }); // trees: leaf cards that stay full far off
    // the same three for scenery in a race's land (rig.js o.land): tinted by the instance colour, snow by its act; houses keep
    // their roof (team) colour and only take the snow
    BLD.land = { mat: rigMaterial({ map: atlas, grain: 0.2, land: 'tint' }), matSmooth: rigMaterial({ map: atlas, normals: true, land: 'tint' }), matLeaf: rigMaterial({ map: atlas, normals: true, leafMip: Math.max(P.aw || 4096, P.ah || 4096), land: 'tint' }) };
    BLD.snow = { mat: rigMaterial({ map: atlas, grain: 0.2, land: 'snow' }), matSmooth: rigMaterial({ map: atlas, normals: true, painted: true, land: 'snow' }) };
    // the RTS kit's models have plain colours; their painting (wood grain, stone courses, shingles) is on pages of its own
    // (tools/next-blds/paint-kit.py): multiplied over the colours, so every race's recolour shares it
    const K = P.kit, kit = !K ? [] : (await painting).map(({ map, relief }, i) => {
      const of = (o) => rigMaterial({ map, relief, normals: true, gain: K.gain, ...o }); let tint = null, snow = null; // (made when first asked for)
      return { mat: of({ wear: true, white: K.white[i] }), get tint() { return tint || (tint = of({ land: 'tint' })); }, get snow() { return snow || (snow = of({ land: 'snow' })); }, white: K.white[i] };
    });
    for (const [k, d] of Object.entries(P.models)) BLD.models.set(k, { key: k, d, geo: null, posQ: P.posQ, pg: d.kit != null ? kit[d.kit] : undefined });
    await index;
    BLD.ready = true;
    for (const f of BLD.onReady) f(BLD);
  } catch (e) { BLD.failed = true; console.warn('next view: building models not loaded, keeping the low-poly ones', e); }
  BLD.loading = false;
  return BLD;
}

// an Ages 2-5 pack ('a2-hum'): fetched once, in the background; its models join BLD.models with their pack (own atlas, materials)
function loadPack(name) {
  let pk = BLD.packs.get(name); if (pk) return pk;
  BLD.packs.set(name, pk = { name, ready: false, failed: false, mat: null, matFlat: null, white: [0, 0] });
  (async () => {
    try {
      // one atlas page, or (a pack whose sharper textures need more room) several, each model naming its page: a page = its two
      // materials (with the page's relief) and its white square
      const P = await fetchPack(new URL('blds-' + name + '.json', BLD.url)), many = Array.isArray(P.atlas);
      const wear = wearOf(name); // (how it weathers: patina.js)
      const look = P.gain ? { gain: P.gain, wear } : { painted: true, solid: true, wear, thin: !!P.thin, gem: !!P.gem, glass: P.glass || 0, tall: 26 }; // (gain: plain colours under a painted page, like the kit's: works.py)
      const pages = (await atlasPages(P, { race: (/-(hum|elf|dwf|orc)/.exec(name) || [])[1], age: +(/^a(\d)/.exec(name) || [])[1] })).map(({ map, relief }, i) => { const white = (many ? P.white && P.white[i] : P.white) || [0, 0]; return { mat: rigMaterial({ map, relief, normals: true, white, ...look }), matFlat: rigMaterial({ map, grain: 0.2, painted: true, white }), white }; });
      Object.assign(pk, pages[0]); pk.pages = pages;
      // (not what the index has in another pack: a shared pack may still hold the old model of what a race has a new one for)
      for (const [k, d] of Object.entries(P.models)) if ((BLD.index.get(k) || name) === name) BLD.models.set(k, { key: k, d, geo: null, posQ: P.posQ, pack: pk, pg: pages[d.page || 0] || pages[0] });
      await warmUp(pages.map(pg => { const m = [...BLD.models.values()].find(m => m.pg === pg); return m && [bldGeometry(m), bldMaterial(m)]; }).filter(Boolean));
      pk.ready = true;
    } catch (e) { pk.failed = true; console.warn('next view: building pack ' + name + ' not loaded, keeping the low-poly ones', e); }
  })();
  return pk;
}
// a model by key: in memory, or in a pack still to come (undefined: wait for it; null: there is none)
function byKey(k) {
  const m = BLD.models.get(k); if (m) return m.pack && !m.pack.ready ? undefined : m; // (its pack is still being made ready for the card)
  const pn = BLD.index.get(k); if (!pn) return null;
  const pk = loadPack(pn); return pk.failed ? null : undefined;
}
// the model for a building of this race: its own key first (elf:windspire), then the Humanity building it stands in for
// (elf:magecollege); the HQ is race:hq (an Age 1 TRELLIS model, a1:dwf:axehall, before those once its pack is in). Ages 2-5: a2:elf:galespire, then a2:elf:<base>, then the shared one (a2:all:exchange);
// the HQ is a2:elf:hq. null: draw the low-poly one (also while the model's pack is on its way).
// The ships' support buildings stand inland in the hall of one of their race's shore buildings of the Age, with a signal mast and an
// anchor (buildings.js navyGeometry)
const NAVY_HALL = { harborguild: 'wharf', admiralty: 'sloopyard', navaloffice: 'corvetteyard', fleetcommand: 'cruiserdock', fleetreliquary: 'tithequay' };
// The war council line likewise borrows a hall of its race: a map table and two tall standards tell it apart (buildings.js warGeometry)
export const STAND_IN = Object.assign({ warcouncil: 'drumhall', staffcollege: 'cabinet', generalstaff: 'intoffice', jointcommand: 'defcommand', warconclave: 'sermon' }, NAVY_HALL);
// over: a shore building whose sea lies on its other side
export function bldModel(race, own, base, age, over = false) {
  if (over) { const m = bldModel(race, own, base, age); return m && mirrored(m); }
  if (!BLD.ready) return null;
  const r = race || 'hum', mine = 'a' + age + ':' + r + ':' + (own || 'hq');
  if (BLD.own.has(mine)) { const m = byKey(mine); if (m) return m; if (m === undefined) return null; } // (its race's own model of it comes before everything else)
  const D = own && dressOf(r, own, age);
  if (D && D.use) { const m = byKey(D.use); if (m) return m; if (m === undefined) return null; } // (a building that stands in a model of its own choosing: dress-table.js)
  own = STAND_IN[own] || own;
  if (age === 1) { // a TRELLIS model of its own (the Dwarves' buildings, four Elf halls: a1:dwf:axehall), else the free models'
    const t = byKey('a1:' + r + ':' + (own || 'hq')); if (t) return t;
    return BLD.models.get(r + ':' + (own || 'hq')) || (base && base !== own ? BLD.models.get(r + ':' + base) : null) || byKey('a1:all:' + own) || null; // (all: the moat, the stakes ...)
  }
  const a = 'a' + age + ':';
  for (const k of own == null ? [a + r + ':hq'] : [a + r + ':' + own, base && base !== own ? a + r + ':' + base : null, a + 'all:' + own]) {
    if (!k) continue;
    const m = byKey(k); if (m) return m; if (m === undefined) return null;
  }
  return null;
}
// has it a gun of its own that turns (else a defense gets the low-poly one of its kind)
export const hasGun = (mdl) => mdl.d.gun != null || !!(mdl.d.parts && mdl.d.parts.some(p => [4, 5].includes(p[3] % 16)));
// is the HQ of this race and Age there to be drawn? Asking fetches its pack: lively.js asks while the Age is being researched
export const hqReady = (race, age) => age < 2 || !BLD.ready || byKey('a' + age + ':' + (race || 'hum') + ':hq') !== undefined;
// a prop (dress.js): undefined while its pack is on its way, null where there is none
export const propModel = (name) => byKey('prop:' + name);
// the model the other way round in z: its front stays to +x, and what faced the water faces it again on the other side. (Its triangles
// then run round the other way, or they would show their inside)
function mirrored(mdl) {
  if (mdl.over) return mdl.over;
  const d = mdl.d, r = decode(d.like ? BLD.models.get(d.like) : mdl), back = (v, i) => i % 3 === 2 ? -v : v, at = q => q && q.map(back);
  return (mdl.over = { ...mdl, geo: null, cw: null, d: { ...d, like: undefined, turret: at(d.turret), smoke: d.smoke && d.smoke.map(at), parts: d.parts && d.parts.map(at), crew: d.crew && d.crew.map(at) },
    raw: { ...r, pos: Float32Array.from(r.pos, back), nor: Float32Array.from(r.nor, back), vc: d.like ? colours(bytes(d.col), 0, r.nv) : r.vc, idx: r.idx.map((v, i, a) => a[i - i % 3 + (3 - i % 3) % 3]) } });
}
// the mesh: int16 positions, then (if stored) int8 normals and uint16 uvs, rgba8 colours (sRGB, alpha = flags), indices.
// A recolour (like) shares its model's positions and indices and brings only its own colours (and a squash, sy).
export function decode(mdl) {
  if (mdl.raw) return mdl.raw;
  const u8 = bytes(mdl.d.b64), dv = new DataView(u8.buffer), nv = dv.getUint32(0, true), ni = dv.getUint32(4, true), big = dv.getUint32(8, true), what = dv.getUint32(12, true), Q = mdl.posQ;
  let o = 16;
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uvs = new Float32Array(nv * 2);
  for (let i = 0; i < nv; i++) { for (let c = 0; c < 3; c++) pos[i * 3 + c] = dv.getInt16(o + c * 2, true) / Q; o += 6; }
  if (what & 1) for (let i = 0; i < nv; i++) { for (let c = 0; c < 3; c++) nor[i * 3 + c] = dv.getInt8(o + c) / 127; o += 3; }
  if (what & 2) for (let i = 0; i < nv; i++) { uvs[i * 2] = dv.getUint16(o, true) / 65535; uvs[i * 2 + 1] = dv.getUint16(o + 2, true) / 65535; o += 4; }
  else { const W = (mdl.pg || mdl.pack || BLD).white; for (let i = 0; i < nv; i++) { uvs[i * 2] = W[0]; uvs[i * 2 + 1] = W[1]; } }
  const vc = colours(u8, o, nv); o += nv * 4;
  const idx = big ? new Uint32Array(ni) : new Uint16Array(ni);
  for (let i = 0; i < ni; i++) { if (big) { idx[i] = dv.getUint32(o, true); o += 4; } else { idx[i] = dv.getUint16(o, true); o += 2; } }
  return (mdl.raw = { nv, pos, nor, uvs, vc, idx });
}
function colours(u8, o, nv) { const vc = new Float32Array(nv * 4); for (let i = 0; i < nv; i++, o += 4) { for (let c = 0; c < 3; c++) vc[i * 4 + c] = lin[u8[o + c]]; vc[i * 4 + 3] = u8[o + 3]; } return vc; }
// extra: more triangles to add (a Kit geometry: position, vcol, rig; non-indexed), e.g. the archer that turns on a tower
// opt (not cached): a house in the world: part 'b' (the body) or 'r' (the roof) of a model baked with a roof split, and
// scale [x, y, z] (stretched to the house's footprint; normals follow); a dock: at [x, y, z] (moved there), turn (half round);
// rot: turned by so many degrees; tint [r, g, b]: its colours times that (dress-table.js)
export function bldGeometry(mdl, extra = null, opt = null) {
  if (mdl.geo && !extra && !opt) return mdl.geo;
  const base = mdl.d.like ? BLD.models.get(mdl.d.like) : mdl, r = decode(base), sy = mdl.d.sy || 1;
  let { pos, nor, uvs, idx } = r, vc = mdl.d.like ? colours(bytes(mdl.d.col), 0, r.nv) : r.vc, nv = r.nv;
  if (sy !== 1) pos = Float32Array.from(pos, (v, i) => i % 3 === 1 ? v * sy : v);
  if (opt && opt.scale) {
    const S = opt.scale; pos = Float32Array.from(pos, (v, i) => v * S[i % 3]);
    nor = Float32Array.from(nor, (v, i) => v / S[i % 3]); for (let i = 0; i < nv; i++) { const l = Math.hypot(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]) || 1; nor[i * 3] /= l; nor[i * 3 + 1] /= l; nor[i * 3 + 2] /= l; }
  }
  const at = (opt && opt.at) || null; // (a shore building stands up on its quay's deck)
  if (opt && opt.turn) { const half = (v, i) => i % 3 === 1 ? v : -v; pos = Float32Array.from(pos, half); nor = Float32Array.from(nor, half); }
  if (opt && opt.rot) {
    const c = Math.cos(opt.rot * Math.PI / 180), n = Math.sin(opt.rot * Math.PI / 180), rotate = (A) => { const o = new Float32Array(A.length); for (let i = 0; i < A.length; i += 3) { o[i] = A[i] * c + A[i + 2] * n; o[i + 1] = A[i + 1]; o[i + 2] = A[i + 2] * c - A[i] * n; } return o; };
    pos = rotate(pos); nor = rotate(nor);
  }
  if (opt && opt.tint) vc = Float32Array.from(vc, (v, i) => i % 4 < 3 ? v * opt.tint[i % 4] : v);
  if (at) pos = Float32Array.from(pos, (v, i) => v + at[i % 3]);
  if (opt && opt.part && mdl.d.split != null) idx = opt.part === 'r' ? idx.slice(mdl.d.split) : idx.slice(0, mdl.d.split);
  let rig = new Float32Array(nv * 4); // every vertex still (no moving parts); trees sway (M.SWAY 8, more the higher up)
  if (mdl.d.sway) for (let i = 0; i < nv; i++) rig[i * 4 + 3] = 8;
  // what moves on it (a machine, a banner, a crystal in the air), each vertex with its part's pivot and rig code. The pivot of a
  // piston or hammer is its stroke, a way and not a place (rig.js 15): turned and stretched with the model, never moved
  if (mdl.d.parts) {
    const part = bytes(mdl.d.part), S = (opt && opt.scale) || [1, 1, 1], a = opt && opt.rot ? opt.rot * Math.PI / 180 : 0, c = Math.cos(a), n = Math.sin(a), h = opt && opt.turn ? -1 : 1;
    const piv = mdl.d.parts.map(([x, y, z, code]) => { const X = x * S[0] * h, Z = z * S[2] * h, t = code % 16 === 15 && [1, 2].includes(Math.floor(code / 16) % 16) ? null : at; return [X * c + Z * n + (t ? t[0] : 0), y * sy * S[1] + (t ? t[1] : 0), Z * c - X * n + (t ? t[2] : 0), code]; });
    for (let i = 0; i < nv; i++) { const p = piv[part[i]]; if (p && p[3]) rig.set(p, i * 4); }
  }
  // a defense's own gun (the vertices from d.gun on): it turns about the turret point to its target and rolls back when it
  // fires (M.BARREL 5: the recoil, then the turret's turn)
  if (mdl.d.gun != null && mdl.d.turret && !(mdl.d.parts || []).some(p => p[3] % 16 === 4 || p[3] % 16 === 5)) { const [tx, ty, tz] = mdl.d.turret, a = at || [0, 0, 0]; for (let i = mdl.d.gun; i < nv; i++) rig.set([tx + a[0], ty * sy + a[1], tz + a[2], 5], i * 4); }
  if (extra) { // append the extra triangles, each its own three vertices, flat normals, on the atlas's white square
    const P = extra.attributes.position.array, C = extra.attributes.vcol.array, G = extra.attributes.rig.array, n = P.length / 3;
    const cat = (a, b) => { const o = new a.constructor(a.length + b.length); o.set(a); o.set(b, a.length); return o; };
    const en = new Float32Array(n * 3), eu = new Float32Array(n * 2), ei = new Uint32Array(n), A = new THREE.Vector3(), B = new THREE.Vector3(), Cc = new THREE.Vector3();
    for (let t = 0; t < n; t += 3) { A.fromArray(P, t * 3); B.fromArray(P, t * 3 + 3); Cc.fromArray(P, t * 3 + 6); B.sub(A); Cc.sub(A); B.cross(Cc).normalize(); for (let k = 0; k < 3; k++) en.set([B.x, B.y, B.z], (t + k) * 3); }
    const W = (mdl.pg || mdl.pack || BLD).white; // (the white square of the model's own atlas)
    for (let i = 0; i < n; i++) { eu[i * 2] = W[0]; eu[i * 2 + 1] = W[1]; ei[i] = nv + i; }
    pos = cat(pos, P); nor = cat(nor, en); uvs = cat(uvs, eu); vc = cat(vc, C); rig = cat(rig, G); idx = cat(Uint32Array.from(idx), ei); nv += n;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setAttribute('vcol', new THREE.BufferAttribute(vc, 4));
  g.setAttribute('rig', new THREE.BufferAttribute(rig, 4));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  g.userData.attrs = mdl.d.flat ? ['position', 'uv', 'vcol', 'rig'] : ['position', 'normal', 'uv', 'vcol', 'rig'];
  g.userData.stuff = mdl.d.stuff; g.userData.core = mdl.d.core; // (what it is made of, for when it breaks: breakup.js)
  g.userData.top = mdl.d.top * (opt && opt.scale ? opt.scale[1] : 1) + (at ? at[1] : 0); g.userData.tris = idx.length / 3;
  if (!extra && !opt) mdl.geo = g;
  return g;
}
// a flat-coloured model as extra triangles for another model (bldGeometry's extra), stood at `at` (sim units), every vertex
// the rig part `part` turning about `at` (4: a turret, e.g. a castle's ballista turning to its target on the castle's top)
export function bldExtra(mdl, at, part = 0) {
  const r = decode(mdl.d.like ? BLD.models.get(mdl.d.like) : mdl), n = r.idx.length, sy = mdl.d.sy || 1;
  const P = new Float32Array(n * 3), C = new Float32Array(n * 4), G = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const v = r.idx[i];
    P[i * 3] = r.pos[v * 3] + at[0]; P[i * 3 + 1] = r.pos[v * 3 + 1] * sy + at[1]; P[i * 3 + 2] = r.pos[v * 3 + 2] + at[2];
    for (let c = 0; c < 4; c++) C[i * 4 + c] = r.vc[v * 4 + c];
    G[i * 4] = at[0]; G[i * 4 + 1] = at[1]; G[i * 4 + 2] = at[2]; G[i * 4 + 3] = part;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('vcol', new THREE.BufferAttribute(C, 4)); g.setAttribute('rig', new THREE.BufferAttribute(G, 4));
  return g;
}
export const bldMaterial = (mdl) => mdl.d.kit != null ? mdl.pg.mat : mdl.pack ? (mdl.d.flat ? (mdl.pg || mdl.pack).matFlat : (mdl.pg || mdl.pack).mat) : mdl.d.flat ? BLD.mat : mdl.d.leaves ? BLD.matLeaf : BLD.matSmooth;
// scenery in a race's land: instance colour = tint, act = snow (natMaterial); a house: act = snow only (snowMaterial)
export const natMaterial = (mdl) => mdl.d.kit != null ? mdl.pg.tint : mdl.d.flat ? BLD.land.mat : mdl.d.leaves ? BLD.land.matLeaf : BLD.land.matSmooth;
export const snowMaterial = (mdl) => mdl.d.kit != null ? mdl.pg.snow : mdl.d.flat ? BLD.snow.mat : BLD.snow.matSmooth;
// a nature model (trees, boulders: nat:pine0 ...) for world.js, or null until the pack has loaded
export function natModel(k) { return BLD.ready ? BLD.models.get('nat:' + k) || null : null; }
