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
import * as THREE from 'three/webgpu';
import { rigMaterial, warmUp } from './rig.js';
import { atlasPage, atlasPages } from './atlas.js';
import { bytes, unpack } from './unpack.js';
import { dressOf } from './dress-table.js';

export const BLD = { ready: false, failed: false, models: new Map(), mat: null, matSmooth: null, matLeaf: null, onReady: [], index: new Map(), packs: new Map(), url: null };
const lin = new Float32Array(256).map((_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });

export async function loadBlds(url) {
  BLD.url = url; BLD.loading = true; BLD.failed = false;
  // the Ages 2-5 packs' index (none yet: those Ages keep their low-poly buildings)
  fetch(new URL('blds-index.json', url)).then(r => r.ok ? r.json() : null).then(I => { if (I) for (const [pk, keys] of Object.entries(I.packs)) for (const k of keys) BLD.index.set(k, pk); }).catch(() => {});
  try {
    const res = await fetch(url); if (!res.ok) throw new Error(res.status + ' ' + url);
    const P = await unpack(res);
    const painting = P.kit && atlasPages(P.kit); // (all the pages at once)
    const atlas = await atlasPage(P.atlas, { fixed: true }); // (its leaf cards count on the page's size)
    BLD.mat = rigMaterial({ map: atlas, grain: 0.2 });         // flat-coloured models: faceted, like the low-poly ones, with a faint mottle
    BLD.matSmooth = rigMaterial({ map: atlas, normals: true, painted: true }); // painted models: their own smooth normals
    BLD.matLeaf = rigMaterial({ map: atlas, normals: true, leafMip: Math.max(P.aw || 4096, P.ah || 4096) }); // trees: leaf cards that stay full far off
    BLD.white = P.white || [0, 0];
    // the same three for scenery in a race's land (rig.js o.land): tinted by the instance colour, snow by its act; houses keep
    // their roof (team) colour and only take the snow
    BLD.land = { mat: rigMaterial({ map: atlas, grain: 0.2, land: 'tint' }), matSmooth: rigMaterial({ map: atlas, normals: true, land: 'tint' }), matLeaf: rigMaterial({ map: atlas, normals: true, leafMip: Math.max(P.aw || 4096, P.ah || 4096), land: 'tint' }) };
    BLD.snow = { mat: rigMaterial({ map: atlas, grain: 0.2, land: 'snow' }), matSmooth: rigMaterial({ map: atlas, normals: true, painted: true, land: 'snow' }) };
    // the RTS kit's models have plain colours; their painting (wood grain, stone courses, shingles) is on pages of its own
    // (tools/next-blds/paint-kit.py): multiplied over the colours, so every race's recolour shares it
    const K = P.kit, kit = !K ? [] : (await painting).map(({ map, relief }, i) => {
      const of = (o) => rigMaterial({ map, relief, normals: true, gain: K.gain, ...o }); let tint = null, snow = null; // (made when first asked for)
      return { mat: of(), get tint() { return tint || (tint = of({ land: 'tint' })); }, get snow() { return snow || (snow = of({ land: 'snow' })); }, white: K.white[i] };
    });
    for (const [k, d] of Object.entries(P.models)) BLD.models.set(k, { key: k, d, geo: null, posQ: P.posQ, pg: d.kit != null ? kit[d.kit] : undefined });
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
      const res = await fetch(new URL('blds-' + name + '.json', BLD.url)); if (!res.ok) throw new Error(res.status + ' ' + name);
      // one atlas page, or (a pack whose sharper textures need more room) several, each model naming its page: a page = its two
      // materials (with the page's relief) and its white square
      const P = await unpack(res), many = Array.isArray(P.atlas);
      const look = P.gain ? { gain: P.gain } : { painted: true, solid: true }; // (gain: plain colours under a painted page, like the kit's: works.py)
      const pages = (await atlasPages(P)).map(({ map, relief }, i) => ({ mat: rigMaterial({ map, relief, normals: true, ...look }), matFlat: rigMaterial({ map, grain: 0.2, painted: true }), white: (many ? P.white && P.white[i] : P.white) || [0, 0] }));
      Object.assign(pk, pages[0]); pk.pages = pages;
      for (const [k, d] of Object.entries(P.models)) BLD.models.set(k, { key: k, d, geo: null, posQ: P.posQ, pack: pk, pg: pages[d.page || 0] || pages[0] });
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
export function bldModel(race, own, base, age) {
  if (!BLD.ready) return null;
  const r = race || 'hum', D = own && dressOf(r, own, age);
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
// a prop (dress.js): undefined while its pack is on its way, null where there is none
export const propModel = (name) => byKey('prop:' + name);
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
  // a defense's own gun (the vertices from d.gun on): it turns about the turret point to its target and rolls back when it
  // fires (M.BARREL 5: the recoil, then the turret's turn)
  if (mdl.d.gun != null && mdl.d.turret) { const [tx, ty, tz] = mdl.d.turret, a = at || [0, 0, 0]; for (let i = mdl.d.gun; i < nv; i++) rig.set([tx + a[0], ty * sy + a[1], tz + a[2], 5], i * 4); }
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
