// Lanefront "next" renderer: the race lands' own props (GEP 2026-12-21: "each side of the map will have the biome of the
// player"). TRELLIS.2 models made on GEP's PC (batches p-17, p-18): orc, elf and dwarf village houses, each race's trees,
// rocks and crags, ice floes, dead reeds, windmills, ruins and such, baked by tools/next-blds/bake-biomes.py into one pack on
// one atlas (assets/next/blds-bio.json; in the prototype artifact an asset, through next/packs.js). world.js asks bioModel()
// for 'orc:tree-withered' and the like, and keeps its nature-kit models until the pack is in (or if it never comes).
//
// The models draw with world.js's land materials (rig.js o.land: the instance colour tints, act lays snow), on this atlas.
import * as THREE from 'three/webgpu';
import { rigMaterial } from './rig.js';
import { BLD, bldGeometry } from './blds.js';

export const BIO = { ready: false, failed: false, models: new Map(), mat: null, matSnow: null, white: [0, 0], onReady: [], keys: [] };
const unb64 = (s) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };

export async function loadBio(url) {
  try {
    const res = await fetch(url); if (!res.ok) throw new Error(res.status + ' ' + url);
    const P = await res.json();
    const m = /^data:([^;]+);base64,(.*)$/.exec(P.atlas), blob = new Blob([unb64(m[2])], { type: m[1] });
    const img = await createImageBitmap(blob, { imageOrientation: 'none', premultiplyAlpha: 'none' }).catch(() => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = URL.createObjectURL(blob); }));
    const atlas = new THREE.Texture(img); atlas.flipY = false; atlas.colorSpace = THREE.SRGBColorSpace; atlas.anisotropy = 4;
    atlas.minFilter = THREE.LinearMipmapLinearFilter; atlas.magFilter = THREE.LinearFilter; atlas.generateMipmaps = true; atlas.needsUpdate = true;
    BIO.mat = rigMaterial({ map: atlas, normals: true, land: 'tint' });
    BIO.matSnow = rigMaterial({ map: atlas, normals: true, land: 'snow' });
    BIO.white = P.white || [0, 0];
    const pack = { white: BIO.white }; // (blds.js puts a plinth's plain triangles on its model's pack's white square)
    for (const [k, d] of Object.entries(P.models)) { BIO.models.set(k, { key: k, d, geo: null, posQ: P.posQ, pack, bio: true }); BIO.keys.push(k); }
    BIO.ready = true;
    for (const f of BIO.onReady) f(BIO);
  } catch (e) { BIO.failed = true; console.warn('next view: race land props not loaded, keeping the nature kit', e); }
  return BIO;
}
// 'orc:tree-withered' -> its model, or null (not baked, or the pack not in yet)
export function bioModel(k) { return BIO.ready ? BIO.models.get('bio:' + k) || null : null; }
// every model of a land whose name starts so ('orc', 'tree-') -> names ('tree-withered', ...)
export function bioNames(race, prefix) { const p = 'bio:' + race + ':' + prefix; return BIO.keys.filter(k => k.startsWith(p)).map(k => k.slice(race.length + 5)); }
// its geometry (opt as blds.js bldGeometry: a house's body or roof, stretched); extra triangles go on this pack's white square
export function bioGeometry(mdl, extra = null, opt = null) {
  const w = BLD.white; BLD.white = BIO.white; // (blds.js without packs reads BLD.white for them)
  try { return bldGeometry(mdl, extra, opt); } finally { BLD.white = w; }
}
