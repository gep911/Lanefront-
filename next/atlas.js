// Lanefront "next" renderer: the model packs' texture pages (buildings, war machines, ships, the race lands' props) and how
// much graphics memory they take.
// The sharper bakes (GEP 2026-12-22, "they seem a bit blurry") paint their models on several 4096 px pages a pack, about three
// times the old textures: 90 MB of graphics memory a page, gigabytes in a five-Age game if every page a match ever needed
// stayed in. So a page keeps its compressed picture (a few MB) and is on the graphics card at the size it is worth:
//   full size       while something on the map is drawn with it, on graphics levels Medium and up
//   half size       the same on the two lowest levels (about the old look, and the old memory); and on the others, when all of
//                   them together would take more than BUDGET, the pages whose models stand furthest from the camera
//   an eighth       once nothing was drawn with it for a minute (an Age both sides have left); full again when it is needed
// and the decoded copy in main memory (64 MB a page) goes as soon as the card has it. Changes happen one page at a time, away
// from the main thread but for the upload. Without atlasTick() (the review page) every page simply stays at full size.
import * as THREE from 'three/webgpu';

// anisotropic filtering: the camera looks down at walls and hulls at a slant, where 4 taps smeared the paint; the renderer
// caps it to what the GPU offers
export const ANISO = 16;

const IDLE = 60000, SMALL = 1 / 8, SETTLE = 8000;
// megabytes of full pages at a time (a browser tells of 8 GB of memory at most, and only some tell at all)
const BUDGET = (navigator.deviceMemory || 8) >= 8 ? 1200 : 700;
const pages = [];
let half = false, since = 0, last = 0, busy = false;

const unb64 = (s) => { if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s); const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
// premultiplyAlpha none: the pages' alpha marks what takes the team colour, the colour under it must come through as painted
const OPT = { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
async function picture(blob, k) {
  const img = await createImageBitmap(blob, OPT).catch(() => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = URL.createObjectURL(blob); }));
  if (k >= 1) return [img, 1];
  try {
    const s = await createImageBitmap(img, { ...OPT, resizeWidth: Math.max(1, Math.round(img.width * k)), resizeHeight: Math.max(1, Math.round(img.height * k)), resizeQuality: 'high' });
    if (img.close) img.close();
    return [s, k];
  } catch (e) { return [img, 1]; } // (a browser that cannot resize here: the full picture)
}
const worth = (p, now) => p.fixed ? 1 : now - p.used > IDLE ? SMALL : half || p.far ? 0.5 : 1;
// put the page on the card at scale k (the old picture stays until the new one is ready)
async function put(p, k) {
  const [img, got] = await picture(p.blob, k);
  if (!p.mb) p.mb = img.width * img.height / got / got * (p.tex.format === THREE.RedFormat ? 1 : 4) * 4 / 3 / 1e6; // (at full size, with its smaller copies)
  if (p.k) p.tex.dispose(); // (another size: the texture is made anew)
  p.k = got; p.want = k; p.tex.image = img; p.tex.needsUpdate = true;
}

// a pack's page as a texture. o.fixed: always at full size (a page whose material counts on its size: leaf cards). o.relief: the
// page's fine surface (tools/sharpbake.py relief_page: a grey picture, the normals' x in its left half and y in its right), one
// byte a texel; it follows the size of the colour page it belongs to (o.of)
export async function atlasPage(url, o = {}) { const p = page(url, o); await show(p); return p.tex; }
function page(url, o) {
  const m = /^data:([^;]+);base64,(.*)$/.exec(url), tex = new THREE.Texture();
  tex.flipY = false; tex.colorSpace = o.relief ? THREE.NoColorSpace : THREE.SRGBColorSpace; if (o.relief) tex.format = THREE.RedFormat;
  tex.anisotropy = ANISO; tex.premultiplyAlpha = false;
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = true;
  const p = { tex, blob: new Blob([unb64(m[2])], { type: m[1] }), fixed: !!o.fixed, k: 0, want: 0, used: performance.now(), relief: null, of: o.of ? o.of.userData.page : null, near: 0, far: false, mb: 0 };
  Object.defineProperty(tex.userData, 'page', { value: p, enumerable: false }); if (o.of) o.of.userData.page.relief = p;
  // uploaded: the decoded copy can go (its size stays, for whoever asks the texture)
  tex.onUpdate = () => { const i = tex.image; if (i && i.close) { tex.image = { width: i.width, height: i.height }; i.close(); } };
  if (last && !p.fixed) p.far = (p.of ? p.of.far : pages.reduce((a, q) => a + q.mb * q.k * q.k, 0) > BUDGET * 0.85); // (little room left: half size to begin with)
  return p;
}
const show = async (p) => { await put(p, worth(p, p.used)); pages.push(p); };
// a pack's pages with their relief: P.atlas and P.relief are one page each or lists -> [{ map, relief (or null) }]
export function atlasPages(P, o = {}) {
  const list = (v) => Array.isArray(v) ? v : [v], R = list(P.relief || null);
  return Promise.all(list(P.atlas).map(async (url, i) => {
    const a = page(url, o), b = R[i] ? page(R[i], { ...o, relief: true, of: a.tex }) : null;
    await Promise.all([show(a), b && show(b)]); return { map: a.tex, relief: b && b.tex };
  }));
}
// a view starts on graphics level `level`. Pages from a view before it (the graphics device was lost, WebGL 2 takes over) have
// no picture left to upload: a grey dot until atlasTick has put each back
export function atlasStart(level) {
  half = level <= 1; since = last = 0; busy = false;
  for (const p of pages) { const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d'); x.fillStyle = '#8a857c'; x.fillRect(0, 0, 1, 1); p.tex.dispose(); p.tex.image = c; p.tex.needsUpdate = true; p.k = 1e-3; p.want = 0; p.used = performance.now(); }
}
// once a frame (it looks twice a second): which pages are drawn, and the next one to grow or shrink. The level must hold for a
// while before the Auto setting moves the textures with it; a level picked by hand counts at once
export function atlasTick(now, level, auto, scene, cam) {
  if (now - last < 500) return; last = now;
  const h = level <= 1;
  if (h === half) since = now; else if (!auto || now - since > SETTLE) { half = h; since = now; }
  for (const p of pages) p.near = Infinity;
  scene.traverseVisible(o => {
    const p = o.material && o.material.userData && o.material.userData.page; if (!p) return;
    p.used = now; if (p.relief) p.relief.used = now;
    if (!half && cam) p.near = Math.min(p.near, nearest(o.geometry, cam));
  });
  if (!half) share(now);
  if (busy) return;
  const next = pages.find(p => worth(p, now) < p.want) || pages.find(p => worth(p, now) > p.want); // (room first)
  if (!next) return;
  busy = true;
  put(next, worth(next, now)).catch(e => { next.want = worth(next, now); console.warn('next view: a texture page could not change size', e); }).finally(() => { busy = false; });
}
// how near the closest copy in a pool's mesh (rig.js Pool) stands to the camera, of those before it
const eye = new THREE.Vector3(), look = new THREE.Vector3();
function nearest(g, cam) {
  const at = g.attributes.iA; if (!at) return 0;
  const a = at.data.array, st = at.data.stride; let d = Infinity;
  cam.getWorldPosition(eye); cam.getWorldDirection(look);
  for (let i = 0, n = Math.min(g.instanceCount, at.data.count) * st; i < n; i += st) {
    const x = a[i] - eye.x, y = a[i + 1] - eye.y, z = a[i + 2] - eye.z; if (x * look.x + y * look.y + z * look.z > -40) d = Math.min(d, x * x + y * y + z * z);
  }
  return Math.sqrt(d);
}
// the budget: every page in use at half size at least, and the nearest at full size while they fit (a page at full size counts
// as a fifth nearer, so two at about the same distance do not take turns)
function share(now) {
  const big = pages.filter(p => !p.of && (p.fixed || now - p.used <= IDLE)), all = (p) => p.mb + (p.relief ? p.relief.mb : 0), key = (p) => p.fixed ? -1 : p.near * (p.far ? 1 : 0.8);
  let mb = 0; for (const p of big) mb += all(p) / 4;
  for (const p of big.sort((a, b) => key(a) - key(b))) { const more = all(p) * 0.75; p.far = !p.fixed && mb + more > BUDGET; if (!p.far) mb += more; if (p.relief) p.relief.far = p.far; }
}
// for tests and the performance readout: pages by size, and the megabytes on the graphics card (with their smaller copies)
export function atlasStats() {
  const o = { pages: pages.length, full: 0, half: 0, small: 0, mb: 0, open: 0 };
  for (const p of pages) { const i = p.tex.image; o[p.k >= 1 ? 'full' : p.k >= 0.5 ? 'half' : 'small']++; o.mb += i ? i.width * i.height * (p.tex.format === THREE.RedFormat ? 1 : 4) * 4 / 3 / 1e6 : 0; if (i && i.close) o.open++; }
  o.mb = Math.round(o.mb); return o;
}
