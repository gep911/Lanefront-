// Lanefront "next" renderer: what roofs and walls are made of, from scans of real ones (assets/next/walls.json, tools/bake-walls.py): thatch, clay
// tiles, mossy tiles, slates, shingles, boards, plaster off its bricks, field stone. One texture array: how light and what hue a spot has against
// the scan's own mean (rgb) and how high it stands (a), so that a house keeps its own colour and takes light, wear and relief from the scan.
// What a corner is made of rides on its flags (vcol.a): 64 x (layer + 1), the lower bits stay as they were (rig.js); its uv then runs in
// pictures (SPAN: so many px of the field each). homes.js lays the village houses with them (faced), farmkit.js the farms' solid things.
import * as THREE from 'three/webgpu';
import { Fn, abs, attribute, cross, dFdx, dFdy, dot, floor, float, int, max, min, normalize, normalView, positionView, select, sign, step, texture, uv, vec2, vec3, vec4 } from 'three/tsl';
import { BREAK } from './cut.js';
import { rigMaterial } from './rig.js';

export const LAY = { thatch: 0, clay: 1, moss: 2, slate: 3, shingle: 4, boards: 5, plaster: 6, stone: 7 }, SPAN = [11, 21, 27, 20, 30, 8, 17, 13];
export const layFlag = k => 64 * (LAY[k] + 1);
const N = 512, D = 8, DEEP = [0.5, 0.75, 0.6, 0.34, 0.4, 0.2, 0.34, 0.8]; // (DEEP: px from the lowest to the highest spot of each)
let tex = null, asked = null;
export function wallTex() {
  if (tex) return tex; const d = new Uint8Array(N * N * D * 4).fill(128); tex = new THREE.DataArrayTexture(d, N, N, D); tex.format = THREE.RGBAFormat; tex.type = THREE.UnsignedByteType;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.anisotropy = 4; tex.needsUpdate = true; wallScans(); return tex;
}
const turn = () => new Promise(go => setTimeout(go));
export const wallScans = () => asked || (asked = read(new URL('../assets/next/walls.json', import.meta.url).href).catch(e => { asked = null; console.warn('walls', e && e.message || e); }));
async function read(url) {
  const doc = await (await fetch(url)).json(), n = doc.size; if (n !== N) throw new Error('size ' + n); wallTex(); const d = tex.image.data;
  const pixels = async s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); const im = await createImageBitmap(new Blob([u], { type: 'image/webp' }), { colorSpaceConversion: 'none' }), cv = document.createElement('canvas'); cv.width = cv.height = n; const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); if (im.close) im.close(); return x.getImageData(0, 0, n, n).data; };
  for (let k = 0; k < D; k++) { const c = await pixels(doc.look[k]); await turn(); const h = await pixels(doc.high[k]); await turn(); for (let i = 0, o = k * n * n * 4, e = n * n * 4; i < e; i += 4, o += 4) { d[o] = c[i]; d[o + 1] = c[i + 1]; d[o + 2] = c[i + 2]; d[o + 3] = h[i]; } await turn(); }
  tex.needsUpdate = true;
}

// ---------------------------------------------------------------- in the shader. at: the spot's uv, w: its flags (vcol.a)
export const layerOf = w => floor(floor(w.add(0.5)).div(64)); // (0: no scan)
// the scan there as { look: colour against its mean (rgb, about 1), hx, hy: how much higher it stands one pixel on and one pixel down, h: its height (0 .. 1) }
export function scanAt(at, layer) {
  const T = texture(wallTex()), l = int(max(layer.sub(1), 0)), dx = dFdx(at).toVar(), dy = dFdy(at).toVar(), read = (o, s) => T.sample(at.add(o)).depth(l).grad(dx.mul(s), dy.mul(s));
  const c = read(vec2(0), 0.7).toVar(), h = read(vec2(0), 1.7).a.toVar(), hx = read(dx, 1.7).a.sub(h).toVar(), hy = read(dy, 1.7).a.sub(h).toVar();
  return { look: c.rgb.mul(c.rgb).mul(4).toVar(), h, hx, hy };
}
const pickOf = (layer, A) => A.reduceRight((e, v, i) => e == null ? float(v) : select(layer.lessThan(i + 1.5), float(v), e), null);
export const deepOf = layer => pickOf(layer, DEEP);
// the normal n (of the view) bent by heights hx, hy (px of the field) that lie one pixel to the right and one pixel down
export const leanOn = (hx, hy, n0) => Fn(() => {
  const px = dFdx(positionView).toVar(), py = dFdy(positionView).toVar(), n = vec3(n0).toVar(), r1 = cross(py, n).toVar(), r2 = cross(n, px).toVar(), det = dot(px, r1).toVar(), g = sign(det).mul(r1.mul(hx).add(r2.mul(hy))).toVar(), a = max(abs(det), 1e-6).toVar();
  return normalize(n.sub(g.mul(min(a.div(max(g.length(), 1e-6)).mul(1.5), 1)).div(a)));
})();

// the houses' own material (world.js rtsHouse, shells.js): all of it from scans, weathered as other buildings are (patina.js); it breaks as they do
let mat = null;
export function houseMaterial() {
  if (mat) return mat; const w = attribute('vcol', 'vec4').w, layer = layerOf(w).toVar(), whole = step(uv().x, BREAK * 0.5), S = scanAt(uv(), layer), on = step(0.5, layer).mul(whole).toVar(); // (whole: not the broken face of a wall)
  mat = rigMaterial({ map: wallTex(), skin: () => vec4(mixIn(S.look, on), 1), normals: true, wear: { moss: 0.55 }, white: [0, 0] }); const k = deepOf(layer).mul(on).toVar(), n0 = mat.normalNode || normalView; mat.normalNode = leanOn(S.hx.mul(k), S.hy.mul(k), n0); return mat;
}
const mixIn = (look, on) => look.sub(1).mul(on).add(1);
// for a material that has pictures of its own beside the scans (farmkit.js): what the page shows there, or the scan
export const overPage = (page, at, S, layer) => select(layer.lessThan(0.5), page, vec4(S.look, 1));
