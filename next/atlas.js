// Lanefront "next" renderer: the model packs' texture pages (buildings, war machines, ships, the race lands' props) and how
// much graphics memory they take.
// The sharper bakes (GEP 2026-12-22, "they seem a bit blurry") paint their models on several 4096 px pages a pack: 90 MB of
// graphics memory a page, gigabytes in a five-Age game if every page a match ever needed stayed in. So a page keeps its
// compressed picture (a few MB) and is on the graphics card at the size it is worth:
//   half size       to begin with. From the usual heights a model's paint is finer than the screen even so
//   full size       once a model painted on it stands so near the camera that the half page would show soft (need(): how many
//                   screen pixels one of its texels covers), on graphics levels Medium and up
//   smaller again   only when the pages together pass BUDGET: first those nothing was drawn with for a minute (an eighth), then
//                   full ones that are no longer near
// Every change of size sends up to 64 MB to the graphics card in one frame, which is a frame the player sees hang. The first
// version sorted the pages by distance twice a second and swapped them as the armies and the camera moved: about one hang a second
// in a big battle (GEP 2026-12-22, "serious fps issues"). So: a page that is big enough stays as it is, there is no shrinking to
// tidy up, pictures are unpacked and resized in a worker, and at most one page goes to the card in a frame.
// The soldiers' sheets (GEP 2026-12-30: a gigabyte of an Age 5 match, on Low graphics too) are pages as well, by rules of their own (`men`):
//   Medium and up   full size, always
//   Low, Lowest     half size, which from the usual heights is all the screen shows; full while the camera is close to somebody painted on it
// And what a match has no use for (atlasFor(): another race's packs, the Ages far ahead) goes down to an eighth, a sixty-fourth of the
// memory, and is back at its size before it is drawn again.
// Without atlasStart() and atlasTick() (the review page) every page simply stays at the size it came in.
import * as THREE from 'three/webgpu';
import { pictureOf } from './unpack.js';

// anisotropic filtering: the camera looks down at walls and hulls at a slant, where 4 taps smeared the paint; the renderer
// caps it to what the GPU offers
export const ANISO = 16;

const IDLE = 60000, SMALL = 1 / 8, SETTLE = 8000;
// megabytes of pages at a time (a browser tells of 8 GB of memory at most, and only some tell at all)
const BUDGET = (navigator.deviceMemory || 8) >= 8 ? 1200 : 700;
const SHARP = 0.56;   // need() from which on a page is worth its full size (at 0.5 a texel of the half page covers one pixel)
const NEAR = 1000;    // ms a page must be worth more before it grows: not for every camera jump
const REST = 20000;   // ms a page stays full after it was last near, however short the room
const FRAME_MB = 24;  // pages sent to the card in one frame: one big one, or a few small ones up to this many megabytes
const MEN = { sharp: 0.4, rest: 60000 }; // the soldiers' sheets on the low levels: need() from which on one is full, how long (ms) it stays so after
const BLANK = 1e-3, TINY = 256; // BLANK: p.k of a page whose picture is not in; TINY: the size (px) of the small copy each page keeps in main memory
const pages = [];
let low = false, since = 0, last = 0, busy = false, bringing = 0, gpu = null;

// a picture's size from its first bytes (webp in its three forms, png), or null
export function sizeOf(u) {
  const at = (i, s) => { for (let k = 0; k < s.length; k++) if (u[i + k] !== s.charCodeAt(k)) return false; return true; }, n = (i, b) => { let v = 0; for (let k = 0; k < b; k++) v += u[i + k] * 2 ** (8 * k); return v; };
  if (at(0, 'RIFF') && at(8, 'WEBP')) {
    if (at(12, 'VP8X')) return [1 + n(24, 3), 1 + n(27, 3)];
    if (at(12, 'VP8L')) { const v = n(21, 4); return [(v & 0x3fff) + 1, ((v >>> 14) & 0x3fff) + 1]; }
    if (at(12, 'VP8 ')) return [n(26, 2) & 0x3fff, n(28, 2) & 0x3fff];
  }
  return at(1, 'PNG') ? [(u[16] << 24 | u[17] << 16 | u[18] << 8 | u[19]) >>> 0, (u[20] << 24 | u[21] << 16 | u[22] << 8 | u[23]) >>> 0] : null;
}

// ---------------------------------------------------------------- pictures: unpacked and resized away from the game's thread
// premultiplyAlpha none: the pages' alpha marks what takes the team colour, the colour under it must come through as painted
const OPT = { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
// (a browser unpacks a picture on a thread of its own but resizes it on the caller's: 40 to 80 ms for a page. Hence the workers)
const WORK = `const OPT = ${JSON.stringify(OPT)};
onmessage = async ({ data: { id, blob, w, h, tiny } }) => {
  try {
    const img = await createImageBitmap(blob, w ? { ...OPT, resizeWidth: w, resizeHeight: h, resizeQuality: 'high' } : OPT);
    const t = tiny && img.width > tiny ? await createImageBitmap(img, { ...OPT, resizeWidth: tiny, resizeHeight: Math.max(1, Math.round(tiny * img.height / img.width)), resizeQuality: 'medium' }) : null;
    postMessage({ id, img, t }, t ? [img, t] : [img]);
  } catch (e) { postMessage({ id, err: String(e && e.message || e) }); }
};`;
const crew = [], asked = new Map(); let nWork = 0, askId = 0, noWork = false;
function ask(msg) {
  return new Promise((ok, no) => {
    try {
      if (crew.length < Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 2))) {
        const url = URL.createObjectURL(new Blob([WORK], { type: 'text/javascript' })), w = new Worker(url);
        w.onmessage = ({ data }) => { const q = asked.get(data.id); asked.delete(data.id); if (q) data.err ? q.no(new Error(data.err)) : q.ok(data); };
        w.onerror = (e) => { noWork = true; if (e.preventDefault) e.preventDefault(); for (const q of asked.values()) q.no(new Error('no worker')); asked.clear(); }; // (a page that may not start workers)
        crew.push(w);
      }
      const id = ++askId; asked.set(id, { ok, no }); crew[nWork++ % crew.length].postMessage({ ...msg, id });
    } catch (e) { noWork = true; no(e); }
  });
}
// the page's picture at scale k -> [picture, its scale, a tiny copy or null]
async function picture(p, k) {
  const w = k < 1 && p.w ? Math.max(1, Math.round(p.w * k)) : 0, h = w ? Math.max(1, Math.round(p.h * k)) : 0, tiny = p.tiny ? 0 : TINY;
  if (!noWork && typeof Worker !== 'undefined') try { const r = await ask({ blob: p.blob, w, h, tiny }); return [r.img, w ? k : 1, r.t]; } catch (e) { /* here, then */ }
  const img = await createImageBitmap(p.blob, w ? { ...OPT, resizeWidth: w, resizeHeight: h, resizeQuality: 'high' } : OPT).catch(() => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = URL.createObjectURL(p.blob); }));
  const got = p.w ? img.width / p.w : 1, t = tiny && img.width > tiny ? await createImageBitmap(img, { ...OPT, resizeWidth: tiny, resizeHeight: Math.max(1, Math.round(tiny * img.height / img.width)), resizeQuality: 'medium' }).catch(() => null) : null;
  return [img, got, t];
}

// ---------------------------------------------------------------- to the graphics card, a page a frame
const line = []; // what waits for its frame: { mb, go, drop }
function send(p, img, k, t) {
  if (t && !p.tiny) p.tiny = t; // a small copy stays in main memory (256 KB a page): what the models wear until the page is back when the graphics device goes away
  if (!p.w) { p.w = img.width; p.h = img.height; weigh(p); }
  if (p.k) p.tex.dispose(); // (another size: the texture is made anew)
  p.k = k; p.tex.image = img; p.tex.needsUpdate = true;
  upload(p.tex);
}
function upload(tex) { if (gpu) try { gpu.initTexture(tex); } catch (e) { /* the frame that draws it uploads it */ } }
// go() in a frame of its own (with no frames being drawn: at once)
function inLine(mb, go, drop) { return new Promise(ok => { const job = { mb, go: () => { go(); ok(); }, drop: () => { if (drop) drop(); ok(); } }; if (last && performance.now() - last < 1000) line.push(job); else job.go(); }); }
// any other big texture (the soldiers' atlases, skins.js), on the card before something is drawn with it
export const toCard = (tex, mb) => inLine(mb, () => upload(tex));
const weigh = (p) => { p.mb = p.w * p.h * (p.tex.format === THREE.RedFormat ? 1 : 4) * 4 / 3 / 1e6; if (Math.max(p.w, p.h) <= 2048) p.fixed = true; }; // (at full size, with its smaller copies)
// put the page on the card at scale k (the old picture stays until the new one is ready)
async function put(p, k) {
  const [img, got, t] = await picture(p, p.fixed ? 1 : k);
  await inLine(p.mb * got * got, () => send(p, img, got, t), () => { if (img.close) img.close(); });
}
function sendSome() { let mb = 0; while (line.length) { const m = line[0].mb; if (mb && mb + m > FRAME_MB) return; mb += m; line.shift().go(); } }

// a pack's page as a texture. o.fixed: always at full size (a page whose material counts on its size: leaf cards). o.relief: the
// page's fine surface (tools/sharpbake.py relief_page: a grey picture, the normals' x in its left half and y in its right), one
// byte a texel; it follows the size of the colour page it belongs to (o.of)
export async function atlasPage(pic, o = {}) { const p = page(pic, o); await show(p); return p.tex; }
function page(pic, o) {
  const { type, u8: u } = pictureOf(pic), tex = new THREE.Texture(), sz = sizeOf(u);
  tex.flipY = false; tex.colorSpace = o.relief ? THREE.NoColorSpace : THREE.SRGBColorSpace; if (o.relief) tex.format = THREE.RedFormat;
  tex.anisotropy = ANISO; tex.premultiplyAlpha = false;
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = true;
  // k: the scale it is at; used: when something was last drawn with it; need: how near its nearest model on screen is (need() below),
  // since: from when on that was worth the full size, near: when it last was
  const p = { tex, blob: new Blob([u], { type }), fixed: !!o.fixed, men: !!o.men, race: o.race || null, age: o.age || 0, gone: false, k: 0, used: performance.now(), relief: null, of: o.of ? o.of.userData.page : null, need: 0, since: 0, near: 0, mb: 0, w: sz ? sz[0] : 0, h: sz ? sz[1] : 0 };
  if (sz) weigh(p);
  Object.defineProperty(tex.userData, 'page', { value: p, enumerable: false }); if (o.of) o.of.userData.page.relief = p;
  // uploaded: the decoded copy can go (its size stays, for whoever asks the texture)
  tex.onUpdate = () => { const i = tex.image; if (i && i.close && i !== p.tiny) { tex.image = { width: i.width, height: i.height }; i.close(); } };
  return p;
}
const usual = (p) => (p.men && !low ? 1 : 0.5); // the scale a page has when nothing near is painted on it
const show = async (p) => { await put(p, gpu ? usual(p) : 1); pages.push(p); }; // (without atlasStart(), the review page: as it came)
// a pack's pages with their relief: P.atlas and P.relief are one page each or lists -> [{ map, relief (or null) }]
export function atlasPages(P, o = {}) {
  const list = (v) => Array.isArray(v) ? v : [v], R = list(P.relief || null);
  return Promise.all(list(P.atlas).map(async (pic, i) => {
    const a = page(pic, o), b = R[i] ? page(R[i], { ...o, relief: true, of: a.tex }) : null;
    await Promise.all([show(a), b && show(b)]); return { map: a.tex, relief: b && b.tex };
  }));
}
// a view starts on graphics level `level`, drawn by `renderer`. Pages from a view before it (the graphics device was lost, WebGL 2
// takes over) have no picture left to upload: their small copy (a grey dot if there is none) until it is decoded again. All of them
// at once, a few side by side, and those on screen first: grey dots put back one a tick left models grey for half a minute (GEP
// 2026-12-22)
export function atlasStart(level, renderer) {
  low = level <= 1; since = last = 0; busy = false; gpu = renderer || null;
  for (const j of line.splice(0)) j.drop();
  for (const p of pages) {
    const i = p.tex.image; let c = p.tiny; p.back = p.k > BLANK ? p.k : p.back || usual(p);
    if (!c) { c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d'); x.fillStyle = '#8a857c'; x.fillRect(0, 0, 1, 1); }
    p.tex.dispose(); p.tex.image = c; p.tex.needsUpdate = true; p.k = BLANK; p.wait = p.fails = 0; if (i && i.close && i !== c) i.close();
  }
  const left = pages.slice(), me = ++bringing; // (p.used still tells which were drawn last before the device went)
  const bring = async () => {
    while (left.length && me === bringing) {
      let b = 0; for (let i = 1; i < left.length; i++) if (left[i].used > left[b].used) b = i;
      const p = left.splice(b, 1)[0];
      await put(p, p.back).catch(e => failed(p, e));
    }
  };
  if (left.length) Promise.all([bring(), bring(), bring(), bring()]).then(() => { if (me === bringing) bringing = 0; }); else bringing = 0;
}
// a page's picture would not decode or shrink (memory was short): it stays as it is and is tried again, each time after a longer wait
function failed(p, e) { p.fails = (p.fails || 0) + 1; p.wait = performance.now() + 2000 * 2 ** Math.min(p.fails, 5); console.warn('next view: a texture page could not change size', e); }

// once a frame: a page that is ready goes to the card; twice a second: which pages are drawn, how near, and whether one should grow
// or shrink. The level must hold for a while before the Auto setting counts; a level picked by hand counts at once
export function atlasTick(now, level, auto, scene, cam, tall = 1080) {
  const first = !last || now - last >= 1000; // (the first frame, or after a pause)
  if (line.length) sendSome();
  if (!first && now - tickAt < 500) { last = now; return; }
  last = tickAt = now;
  const l = level <= 1;
  if (l === low) since = now; else if (!auto || now - since > SETTLE) { low = l; since = now; }
  for (const p of pages) p.need = 0;
  if (cam) look(cam, tall);
  scene.traverseVisible(o => {
    const p = o.material && o.material.userData && o.material.userData.page; if (!p) return;
    p.used = now; if (cam && !p.fixed) p.need = Math.max(p.need, need(o.geometry, p));
  });
  for (const p of pages) if (!p.of) { if (p.need > (p.men ? MEN.sharp : SHARP)) { p.near = now; p.since = p.since || now; } else p.since = 0; }
  if (busy || bringing) return;
  const next = choose(now); if (!next) return;
  const [p, k] = next, set = [p, p.relief].filter(q => q && !q.fixed && q.k !== k); busy = true;
  Promise.all(set.map(q => put(q, k).then(() => { q.fails = 0; }, e => failed(q, e)))).finally(() => { busy = false; if (p.men) tickAt = 0; }); // (the next sheet at once)
}
let tickAt = 0;
const all = (p, k) => (p.fixed ? p.mb : p.mb * k * k) + (p.relief ? (p.relief.fixed ? p.relief.mb : p.relief.mb * k * k) : 0);
// What the match on the field can need: races: the races in it, age: the highest Age anybody has reached (a pack of an Age is wanted from the
// Age before it on, as it is first loaded). What it cannot is let go once nothing was drawn with it for a minute, one page at a time; what it can again comes
// back at once. A page nobody named a race or an Age for (the kit, the lands' props) stays as it is
export function atlasFor(races, age, now) {
  const back = [];
  for (const p of pages) {
    if (p.of) continue; p.gone = !p.fixed && !!((p.race && !races.has(p.race)) || p.age > age + 1);
    if (!p.gone && p.let && p.k < 0.5 && p.k !== BLANK && !p.coming && !(p.wait > now)) { p.coming = true; back.push(p); }
  }
  back.sort((p, q) => (q.age === age) - (p.age === age) || p.age - q.age); // (what stands on the field first)
  for (const p of back) Promise.all([p, p.relief].filter(q => q && !q.fixed).map(q => put(q, usual(p)))).then(() => { p.fails = 0; p.let = false; }, e => failed(p, e)).finally(() => { p.coming = false; });
}
// the soldiers' sheet to change now and its new scale, or null
function manNext(now) {
  for (const p of pages) {
    if (!p.men || p.fixed || (p.gone && now - p.used > IDLE) || p.coming || p.k === BLANK || p.wait > now) continue;
    if (p.k < 1 && (!low || p.since)) return [p, 1];
    if (p.k < 0.5) return [p, 0.5];
    if (low && p.k > 0.5 && now - Math.max(p.near, since) > MEN.rest) return [p, 0.5];
  }
  return null;
}
// the next page to change and its new scale, or null: most often null
function choose(now) {
  const men = manNext(now), idle = (p) => now - p.used > IDLE; if (men) return men;
  for (const p of pages) if (p.gone && p.k > SMALL && idle(p) && !p.coming && !(p.wait > now)) { p.let = true; return [p, SMALL]; }
  const own = pages.filter(p => !p.of && !p.men), can = own.filter(p => !p.fixed && !(p.wait > now) && !(p.relief && p.relief.wait > now));
  for (const q of pages) if (q.k === BLANK && !(q.wait > now)) return [q.of || q, (q.of || q).back || usual(q)];
  let mb = 0; for (const p of own) mb += all(p, p.k);
  // who should grow: a shrunk page that is drawn again (at once), then the one whose models are nearest
  let up = null, to = 0;
  for (const p of can) {
    const k = p.k < 0.5 ? (idle(p) || p.need === 0 ? 0 : !low && p.need > SHARP ? 1 : 0.5) : p.k < 1 && !low && p.since && now - p.since >= NEAR ? 1 : 0;
    if (k > p.k && (!up || (p.k < 0.5) > (up.k < 0.5) || ((p.k < 0.5) === (up.k < 0.5) && p.need > up.need))) { up = p; to = k; }
  }
  const over = mb + (up ? all(up, to) - all(up, up.k) : 0) - BUDGET;
  if (over <= 0) return up && [up, to];
  // no room: one page has to give way
  let out = null, k = 0;
  for (const p of can) if (p !== up && p.k > SMALL && idle(p) && (!out || p.used < out.used)) { out = p; k = SMALL; }
  if (!out) for (const p of can) if (p !== up && p.k > 0.5 && now - p.near > REST && (!out || p.near < out.near)) { out = p; k = 0.5; }
  if (!out && up && up.k >= 0.5) for (const p of can) if (p !== up && p.k > 0.5 && p.need < up.need * 0.5 && now - p.near > NEAR * 3 && (!out || p.need < out.need)) { out = p; k = 0.5; }
  if (out) return [out, k];
  return up && up.k < 0.5 ? [up, 0.5] : null; // (a page that is drawn is never left at an eighth; a nearer look can wait)
}
// how large a page's texels show: screen pixels per texel of the full page, at the nearest of a pool's copies (rig.js Pool) that is on
// screen. 0: none is
const eye = new THREE.Vector3(), fwd = new THREE.Vector3(), rgt = new THREE.Vector3(), upw = new THREE.Vector3(); let px1 = 1000, tanX = 1, tanY = 1;
function look(cam, tall) {
  const e = cam.matrixWorld.elements; eye.setFromMatrixPosition(cam.matrixWorld); rgt.set(e[0], e[1], e[2]).normalize(); upw.set(e[4], e[5], e[6]).normalize(); fwd.set(-e[8], -e[9], -e[10]).normalize();
  tanY = Math.tan((cam.fov || 32) * Math.PI / 360); tanX = tanY * (cam.aspect || 1); px1 = tall / (2 * tanY); // (px1: pixels per world unit, one unit away)
}
function need(g, p) {
  const at = g.attributes.iA; if (!at || !p.w) return 0;
  const a = at.data.array, st = at.data.stride, T = paint(g) * Math.sqrt(p.w * p.h); if (!(T > 0)) return 0;
  let best = 0;
  for (let i = 0, n = Math.min(g.instanceCount, at.data.count) * st; i < n; i += st) {
    const x = a[i] - eye.x, y = a[i + 1] - eye.y, z = a[i + 2] - eye.z, s = a[i + 4] || 1, d = x * fwd.x + y * fwd.y + z * fwd.z, R = (p.men ? 3 : 40) * s; if (d < -R) continue;
    if (Math.abs(x * rgt.x + y * rgt.y + z * rgt.z) > Math.max(d, 1) * tanX + R || Math.abs(x * upw.x + y * upw.y + z * upw.z) > Math.max(d, 1) * tanY + R) continue;
    let k = s / Math.max(d - R * 0.3, 20);
    if (p.men) { const t = Math.min(1, Math.max(0, (Math.sqrt(x * x + y * y + z * z) - 120) / 300)); k *= 2 ** (-1.15 * t * t * (3 - 2 * t)); } // (from afar their paint is read softer: skinMaterial's bias)
    best = Math.max(best, k);
  }
  return best * px1 / T;
}
// how much of its page a model unit takes, along one side (0 .. 1): from the triangles' size on the model and on the page
const paints = new WeakMap();
function paint(g) {
  const U = g.attributes.uv, P = g.attributes.position; if (!U || !P) return 0; let v = paints.get(U); if (v != null) return v;
  const ix = g.index ? g.index.array : null, n = ix ? ix.length : P.count, step = 3 * Math.max(1, Math.floor(n / 3 / 1500)), u = U.array, q = P.array, us = U.itemSize, ps = P.itemSize; let sw = 0, su = 0;
  for (let i = 0; i + 2 < n; i += step) {
    const A = ix ? ix[i] : i, B = ix ? ix[i + 1] : i + 1, C = ix ? ix[i + 2] : i + 2;
    if (u[A * us] > 1.5) continue; // (a break: off the page, cut.js)
    const e = [], f = []; for (let c = 0; c < 3; c++) { e.push(q[B * ps + c] - q[A * ps + c]); f.push(q[C * ps + c] - q[A * ps + c]); }
    const w = Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]);
    const t = Math.abs((u[B * us] - u[A * us]) * (u[C * us + 1] - u[A * us + 1]) - (u[C * us] - u[A * us]) * (u[B * us + 1] - u[A * us + 1])); if (!(t > 0)) continue; // (plain-coloured parts sit on one texel)
    sw += w; su += t;
  }
  v = sw > 0 ? Math.sqrt(su / sw) : 0; paints.set(U, v); return v;
}
// for tests and the performance readout: pages by size, and the megabytes on the graphics card (with their smaller copies)
export function atlasStats() {
  const o = { pages: pages.length, waits: pages.filter(p => p.let && !p.gone).map(p => p.age + (p.race || '')), men: pages.filter(p => p.men).map(p => [p.age, p.race || '', p.w * p.k, +p.need.toFixed(2)].join(' ')), full: 0, half: 0, small: 0, mb: 0, open: 0, need: +pages.reduce((m, p) => Math.max(m, p.need), 0).toFixed(2) };
  for (const p of pages) { const i = p.tex.image; o[p.k >= 1 ? 'full' : p.k >= 0.5 ? 'half' : 'small']++; o.mb += i ? i.width * i.height * (p.tex.format === THREE.RedFormat ? 1 : 4) * 4 / 3 / 1e6 : 0; if (i && i.close && i !== p.tiny) o.open++; }
  o.mb = Math.round(o.mb); return o;
}
