// Lanefront "next" renderer: the race lands' own props (GEP 2026-12-21: "each side of the map will have the biome of the
// player"). TRELLIS.2 models made on GEP's PC (batches p-17, p-18): orc, elf and dwarf village houses, each race's trees,
// rocks and crags, ice floes, dead reeds, windmills, ruins and such, baked by tools/next-blds/bake-biomes.py into a pack a race and
// one for all (assets/next/blds-bio-orc.json, blds-bio-all.json ...; in the prototype artifact assets, through next/packs.js): a map
// loads only those of its own lands. world.js asks bioModel()
// for 'orc:tree-withered' and the like, and keeps its nature-kit models until the pack is in (or if it never comes).
//
// The models draw with world.js's land materials (rig.js o.land: the instance colour tints, act lays snow), on their page.
// The trees, bushes and the like are not in the packs any more (2026-12-26): foliage.js builds them, and they are asked for here the
// same way ('hum:tree-oak-0'), from the first frame on.
import { rigMaterial } from './rig.js';
import { atlasPages } from './atlas.js';
import { bldGeometry } from './blds.js';
import { fetchPack } from './unpack.js';
import { plantModel, plantNames, plantGeometry, leafMaterial } from './foliage.js';

export const BIO = { ready: false, models: new Map(), onReady: [], keys: [], packs: new Map() }; // packs: name -> its loading

// the packs of these races ('orc', 'elf'), and the shared one: those not in yet, then onReady once they all are
export async function loadBio(base, races) {
  const want = ['all', ...new Set(races)].filter(n => !BIO.packs.has(n)); if (!want.length) return BIO;
  for (const n of want) BIO.packs.set(n, loadPack(new URL('blds-bio-' + n + '.json', base).href));
  if ((await Promise.all(BIO.packs.values())).some(Boolean)) { BIO.ready = true; for (const f of BIO.onReady) f(BIO); }
  return BIO;
}
async function loadPack(url) {
  try {
    const P = await fetchPack(url);
    // a page: its material and its white square (blds.js puts a plinth's plain triangles there)
    const pages = (await atlasPages(P)).map(({ map, relief }, i) => ({ mat: rigMaterial({ map, relief, normals: true, solid: true, land: 'tint', frost: url.includes('bio-dwarf') }), white: P.white[i] }));
    for (const [k, d] of Object.entries(P.models)) { BIO.models.set(k, { key: k, d, geo: null, posQ: P.posQ, pack: pages[d.page], bio: true }); BIO.keys.push(k); }
    return true;
  } catch (e) { console.warn('next view: race land props not loaded, keeping the nature kit', e); return false; }
}
// 'orc:tree-withered' -> its model, or null (not baked, or the pack not in yet)
export function bioModel(k) { return plantModel(k) || (BIO.ready ? BIO.models.get('bio:' + k) || null : null); }
// every model of a land whose name starts so ('orc', 'tree-') -> names ('tree-withered', ...)
export function bioNames(race, prefix) { const p = 'bio:' + race + ':' + prefix; return [...plantNames(race, prefix), ...BIO.keys.filter(k => k.startsWith(p)).map(k => k.slice(race.length + 5))]; }
// its geometry (opt as blds.js bldGeometry: a house's body or roof, stretched; extra: plain triangles for the page's white square)
export const bioGeometry = (mdl, extra = null, opt = null) => mdl.plant ? plantGeometry(mdl) : bldGeometry(mdl, extra, opt);
export const bioMaterial = (mdl) => mdl.plant ? leafMaterial() : mdl.pack.mat;
