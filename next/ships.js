// Lanefront "next" renderer: ships and submarines from real models (GEP 2026-12-19 22:15 UTC: every sea unit in its own style
// for each of the four races, made with TRELLIS.2 on GEP's PC). tools/bake-next-ships.py bakes them, one pack per Age
// (assets/next/ships-a<age>.json): each model is one static mesh on the pack's texture atlas, bow to +x, the waterline at
// y = 0, in metres. The view draws every copy of a model in one instanced draw with the same material as the low-poly ships
// (rig.js rigMaterial, with the atlas), so the hit flash, the char and the team colour work the same: the atlas alpha marks the
// texels painted in the team colour (flag 8). Each model is scaled to the length of the game's own low-poly hull for that ship,
// so a ship keeps its size on the map. A pack is fetched the first time a ship of its Age shows; until it has loaded, or for a
// ship and race it has no model for, the view keeps the low-poly ship (naval.js).
// Humanity's ships of Age 5 are built from code instead (tools/next-ships/hum_a5.py): armored steel with moving parts (d.parts,
// d.part) and the points their shots leave from (d.muz: per weapon of the sim's unit the points that take turns, in the model's
// metres, a 4th number the way a fixed gun faces in degrees, 90 to starboard; those of a turret turn with it).
// Its ships of Ages 1 to 4 are built from code too (tools/next-hum/fleet1.py, fleet.py, fleet4.py): crews that row, sails, screws that turn, and
// turrets that rest facing aft or to a side (rig.js: 4 + 16 x 1, 2 or 3).
// A race may have an Age's ships to itself (race-packs.js ships: assets/next/ships-a<age>-<race>.json, the same layout and keys,
// 'elf:galley'): what that pack holds is drawn from there, the rest from the Age's shared one.
import * as THREE from 'three/webgpu';
import { rigMaterial, warmUp } from './rig.js';
import { atlasPages } from './atlas.js';
import { bytes, fetchPack } from './unpack.js';
import { racePack } from './race-packs.js';

// models that lie stern first in their Age's shared pack (guns, torpedo tubes and bridges pointing aft): turned round as they load
const TURNED = new Set(['elf:psalterfrigate', 'elf:cmdcruiser', 'elf:arsenalship', 'elf:basilicacarrier', 'dwf:basilicacarrier', 'elf:bombketch', 'elf:catbarge', 'orc:huntersub']);

const lin = new Float32Array(256).map((_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
const packs = new Map(); // age, or '<age>-<race>' -> { state: 'loading' | 'ready' | 'failed', models: Map(race:key -> model), mat }
// the Ages whose pack is in the game: GEP sees every model before it goes in, so a pack's Age is added here once it is approved.
// localStorage lf.ships = 'all' fetches any Age's pack (to look at a new bake in the game), 'low' keeps the low-poly ships.
const AGES = new Set([1, 2, 3, 4, 5]); // GEP 2026-12-21 01:40 UTC: all five Ages in
let mode = '';
try { mode = (typeof localStorage !== 'undefined' && localStorage.getItem('lf.ships')) || ''; } catch (e) { /* no storage */ }
const off = mode === 'low', any = mode === 'all';

async function loadPack(age, race = null) {
  const id = race ? age + '-' + race : age, P = { state: 'loading', models: new Map(), mat: null };
  packs.set(id, P);
  try {
    const J = await fetchPack(new URL('../assets/next/ships-a' + id + '.json', import.meta.url).href);
    // one atlas, or (an Age whose sharper textures need more room) several pages, each model naming its page
    const mats = (await atlasPages(J, { race, age })).map(({ map, relief }) => rigMaterial({ map, relief, normals: true, solid: true, thin: !!J.thin, plates: !J.gem, painted: !!J.gem, gem: !!J.gem, glass: J.glass || 0, tall: 20 }));
    P.mat = mats[0];
    for (const [k, d] of Object.entries(J.models)) P.models.set(k, { key: k, id: (race ? id + ':' : '') + (d.id || k), turned: !race && TURNED.has(k), d, posQ: J.posQ, mat: mats[d.page || 0] || mats[0], geo: new Map() });
    await warmUp(mats.map(mat => { const m = [...P.models.values()].find(m => m.mat === mat); return m && [shipGeometry(m, 20), mat]; }).filter(Boolean));
    P.state = 'ready';
  } catch (e) { P.state = 'failed'; if (!String(e.message).startsWith('404')) console.warn('next view: ship models of Age ' + id + ' not loaded, keeping ' + (race ? 'the shared ones' : 'the low-poly ships'), e); }
}

// the model for a ship of this Age and race (race: hum, orc, elf, dwf; key: the sim's unit key), or null (draw the low-poly
// one). The first call for an Age starts fetching its pack.
export function shipModel(age, race, key) {
  if (off || !(any || AGES.has(age))) return null;
  if (racePack('ships', age, race)) { // its race's own pack first; the Age's only for what that one lacks
    const own = packs.get(age + '-' + race); if (!own) { loadPack(age, race); return null; }
    if (own.state === 'loading') return null;
    const m = own.state === 'ready' && own.models.get(race + ':' + key); if (m) return m;
  }
  const P = packs.get(age);
  if (!P) { loadPack(age); return null; }
  return P.state === 'ready' ? P.models.get((race || 'hum') + ':' + key) || null : null;
}

// the mesh, scaled to `len` (the low-poly hull's length): int16 positions, int8 normals, uint16 uvs, rgba8 colours (alpha =
// flags), indices. Every vertex still (rig code 0), but for a model with moving parts. at: moved there (a ship moored at its yard's pier)
export function shipGeometry(mdl, len, at = null) {
  const k = Math.round(len * 100) / 100 + (at ? '@' + at : '');
  if (mdl.geo.has(k)) return mdl.geo.get(k);
  const u8 = bytes(mdl.d.b64), dv = new DataView(u8.buffer), nv = dv.getUint32(0, true), ni = dv.getUint32(4, true), big = dv.getUint32(8, true), Q = mdl.posQ;
  const sc = len / Math.max(1e-3, mdl.d.size[0]), way = mdl.turned ? [-1, 1, -1] : [1, 1, 1];
  let o = 16;
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uvs = new Float32Array(nv * 2), vc = new Float32Array(nv * 4);
  for (let i = 0; i < nv; i++) { for (let c = 0; c < 3; c++) pos[i * 3 + c] = dv.getInt16(o + c * 2, true) / Q * sc * way[c] + (at ? at[c] : 0); o += 6; }
  for (let i = 0; i < nv; i++) { for (let c = 0; c < 3; c++) nor[i * 3 + c] = dv.getInt8(o + c) / 127 * way[c]; o += 3; }
  for (let i = 0; i < nv; i++) { uvs[i * 2] = dv.getUint16(o, true) / 65535; uvs[i * 2 + 1] = dv.getUint16(o + 2, true) / 65535; o += 4; }
  for (let i = 0; i < nv; i++, o += 4) { for (let c = 0; c < 3; c++) vc[i * 4 + c] = lin[u8[o + c]]; vc[i * 4 + 3] = u8[o + 3]; }
  const idx = big ? new Uint32Array(ni) : new Uint16Array(ni);
  for (let i = 0; i < ni; i++) { if (big) { idx[i] = dv.getUint32(o, true); o += 4; } else { idx[i] = dv.getUint16(o, true); o += 2; } }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setAttribute('vcol', new THREE.BufferAttribute(vc, 4));
  const rig = new Float32Array(nv * 4);
  if (mdl.d.parts) { // a ship built from code: each vertex's moving part (its pivot and rig code: turret, barrel, flag, spinning halo)
    const part = bytes(mdl.d.part);
    for (let i = 0; i < nv; i++) { const p = mdl.d.parts[part[i]]; if (p[3]) { for (let c = 0; c < 3; c++) rig[i * 4 + c] = p[c] * sc + (at ? at[c] : 0); rig[i * 4 + 3] = p[3]; } }
  }
  g.setAttribute('rig', new THREE.BufferAttribute(rig, 4));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingBox();
  g.userData = { attrs: ['position', 'normal', 'uv', 'vcol', 'rig'], top: g.boundingBox.max.y, tris: ni / 3 };
  mdl.geo.set(k, g);
  return g;
}

// the length of a low-poly hull (its geometry's extent along x)
export function hullLength(geo) {
  if (!geo.boundingBox) geo.computeBoundingBox();
  return geo.boundingBox.max.x - geo.boundingBox.min.x;
}
