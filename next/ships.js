// Lanefront "next" renderer: ships and submarines from real models (GEP 2026-12-19 22:15 UTC: every sea unit in its own style
// for each of the four races, made with TRELLIS.2 on GEP's PC). tools/bake-next-ships.py bakes them, one pack per Age
// (assets/next/ships-a<age>.json): each model is one static mesh on the pack's texture atlas, bow to +x, the waterline at
// y = 0, in metres. The view draws every copy of a model in one instanced draw with the same material as the low-poly ships
// (rig.js rigMaterial, with the atlas), so the hit flash, the char and the team colour work the same: the atlas alpha marks the
// texels painted in the team colour (flag 8). Each model is scaled to the length of the game's own low-poly hull for that ship,
// so a ship keeps its size on the map. A pack is fetched the first time a ship of its Age shows; until it has loaded, or for a
// ship and race it has no model for, the view keeps the low-poly ship (naval.js).
import * as THREE from 'three/webgpu';
import { rigMaterial } from './rig.js';

const unb64 = (s) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
const lin = new Float32Array(256).map((_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
const packs = new Map(); // age -> { state: 'loading' | 'ready' | 'failed', models: Map(race:key -> model), mat }
// the Ages whose pack is in the game: GEP sees every model before it goes in, so a pack's Age is added here once it is approved.
// localStorage lf.ships = 'all' fetches any Age's pack (to look at a new bake in the game), 'low' keeps the low-poly ships.
const AGES = new Set([1, 2, 3, 4, 5]); // GEP 2026-12-21 01:40 UTC: all five Ages in
let mode = '';
try { mode = (typeof localStorage !== 'undefined' && localStorage.getItem('lf.ships')) || ''; } catch (e) { /* no storage */ }
const off = mode === 'low', any = mode === 'all';

async function loadPack(age) {
  const P = { state: 'loading', models: new Map(), mat: null };
  packs.set(age, P);
  try {
    const res = await fetch(new URL('../assets/next/ships-a' + age + '.json', import.meta.url).href);
    if (!res.ok) throw new Error(res.status);
    const J = await res.json();
    const m = /^data:([^;]+);base64,(.*)$/.exec(J.atlas), blob = new Blob([unb64(m[2])], { type: m[1] });
    // premultiplyAlpha none: the atlas's alpha marks the team paint, its colour must come through as painted
    const img = await createImageBitmap(blob, { imageOrientation: 'none', premultiplyAlpha: 'none' }).catch(() => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = URL.createObjectURL(blob); }));
    const atlas = new THREE.Texture(img); atlas.flipY = false; atlas.colorSpace = THREE.SRGBColorSpace; atlas.anisotropy = 4; atlas.premultiplyAlpha = false;
    atlas.minFilter = THREE.LinearMipmapLinearFilter; atlas.magFilter = THREE.LinearFilter; atlas.generateMipmaps = true; atlas.needsUpdate = true;
    P.mat = rigMaterial({ map: atlas, normals: true });
    for (const [k, d] of Object.entries(J.models)) P.models.set(k, { key: k, id: d.id || k, d, posQ: J.posQ, mat: P.mat, geo: new Map() });
    P.state = 'ready';
  } catch (e) { P.state = 'failed'; if (String(e.message) !== '404') console.warn('next view: ship models of Age ' + age + ' not loaded, keeping the low-poly ships', e); }
}

// the model for a ship of this Age and race (race: hum, orc, elf, dwf; key: the sim's unit key), or null (draw the low-poly
// one). The first call for an Age starts fetching its pack.
export function shipModel(age, race, key) {
  if (off || !(any || AGES.has(age))) return null;
  const P = packs.get(age);
  if (!P) { loadPack(age); return null; }
  return P.state === 'ready' ? P.models.get((race || 'hum') + ':' + key) || null : null;
}

// the mesh, scaled to `len` (the low-poly hull's length): int16 positions, int8 normals, uint16 uvs, rgba8 colours (alpha =
// flags), indices. Every vertex still (rig code 0).
export function shipGeometry(mdl, len) {
  const k = Math.round(len * 100) / 100;
  if (mdl.geo.has(k)) return mdl.geo.get(k);
  const u8 = unb64(mdl.d.b64), dv = new DataView(u8.buffer), nv = dv.getUint32(0, true), ni = dv.getUint32(4, true), big = dv.getUint32(8, true), Q = mdl.posQ;
  const sc = len / Math.max(1e-3, mdl.d.size[0]);
  let o = 16;
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uvs = new Float32Array(nv * 2), vc = new Float32Array(nv * 4);
  for (let i = 0; i < nv; i++) { for (let c = 0; c < 3; c++) pos[i * 3 + c] = dv.getInt16(o + c * 2, true) / Q * sc; o += 6; }
  for (let i = 0; i < nv; i++) { for (let c = 0; c < 3; c++) nor[i * 3 + c] = dv.getInt8(o + c) / 127; o += 3; }
  for (let i = 0; i < nv; i++) { uvs[i * 2] = dv.getUint16(o, true) / 65535; uvs[i * 2 + 1] = dv.getUint16(o + 2, true) / 65535; o += 4; }
  for (let i = 0; i < nv; i++, o += 4) { for (let c = 0; c < 3; c++) vc[i * 4 + c] = lin[u8[o + c]]; vc[i * 4 + 3] = u8[o + 3]; }
  const idx = big ? new Uint32Array(ni) : new Uint16Array(ni);
  for (let i = 0; i < ni; i++) { if (big) { idx[i] = dv.getUint32(o, true); o += 4; } else { idx[i] = dv.getUint16(o, true); o += 2; } }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setAttribute('vcol', new THREE.BufferAttribute(vc, 4));
  g.setAttribute('rig', new THREE.BufferAttribute(new Float32Array(nv * 4), 4));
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
