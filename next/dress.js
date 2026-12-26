// Lanefront "next" renderer: what stands round each building (GEP 2026-12-25: "make different buildings look unique, use our 3d
// assets"). dress-table.js says which props go where; this puts a building's props together into one mesh, drawn with every copy of
// the building (rig.js Pool.also), so they rise, burn, fall and turn into rubble with it. The props are packs of their own (blds.js,
// keys prop:yard-anvil), fetched like the buildings' packs; until they are in, a building stands without them.
import * as THREE from 'three/webgpu';
import { BLD, propModel, decode, bldMaterial } from './blds.js';
import { bannerGeometry } from './buildings.js';
import { machModel, machShow } from './machines.js';
import { shipModel, shipGeometry } from './ships.js';
import { dressOf } from './dress-table.js';

export { dressOf };
const D2R = Math.PI / 180;
// the arrays of a list of props: [{ r: decoded mesh, x, z, y, s (scale), rot (deg, 0 = its front to the enemy), tint }], and flags
// ([x, z, height]) on the white square white: { pos, nor, uvs, vc, idx, top }
export function joinProps(list, flags = [], white = [0, 0]) {
  const F = flags.length ? bannerGeometry(flags).attributes : null, fn = F ? F.position.count : 0;
  let nv = fn, ni = fn; for (const p of list) { nv += p.r.nv; ni += p.r.idx.length; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uvs = new Float32Array(nv * 2), vc = new Float32Array(nv * 4), rig = new Float32Array(nv * 4), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let v = 0, t = 0, top = 0;
  for (const { r, x, z, y = 0, s, rot = 0, tint } of list) {
    const c = Math.cos(rot * D2R), n = Math.sin(rot * D2R);
    for (let i = 0; i < r.nv; i++) {
      const a = r.pos[i * 3], b = r.pos[i * 3 + 1], d = r.pos[i * 3 + 2], o = (v + i) * 3, na = r.nor[i * 3], nd = r.nor[i * 3 + 2];
      pos[o] = x + (a * c + d * n) * s; pos[o + 1] = y + b * s; pos[o + 2] = z + (d * c - a * n) * s; if (pos[o + 1] > top) top = pos[o + 1];
      nor[o] = na * c + nd * n; nor[o + 1] = r.nor[i * 3 + 1]; nor[o + 2] = nd * c - na * n;
    }
    uvs.set(r.uvs, v * 2); vc.set(r.vc, v * 4);
    if (tint) for (let i = v; i < v + r.nv; i++) for (let k = 0; k < 3; k++) vc[i * 4 + k] *= tint[k];
    for (let i = 0; i < r.idx.length; i++) idx[t++] = r.idx[i] + v;
    v += r.nv;
  }
  if (F) { // (plain coloured triangles, each its own three vertices: kit.js)
    const P = F.position.array, A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
    pos.set(P, v * 3); vc.set(F.vcol.array, v * 4); rig.set(F.rig.array, v * 4);
    for (let i = 0; i < fn; i += 3) {
      A.fromArray(P, i * 3); B.fromArray(P, i * 3 + 3).sub(A); C.fromArray(P, i * 3 + 6).sub(A); B.cross(C).normalize(); top = Math.max(top, A.y);
      for (let k = 0; k < 3; k++) { nor.set([B.x, B.y, B.z], (v + i + k) * 3); uvs.set(white, (v + i + k) * 2); idx[t++] = v + i + k; }
    }
  }
  return { pos, nor, uvs, vc, rig, idx, top, tris: ni / 3 };
}
// a spot of a model (a chimney's mouth) where the model stands moved, turned and scaled (dress-table.js body)
export function stoodAt([x, y, z], { scale, at, rot }) { const c = Math.cos(rot * D2R), n = Math.sin(rot * D2R), a = x * scale[0], d = z * scale[2]; return [a * c + d * n + at[0], y * scale[1] + at[1], d * c - a * n + at[2]]; }
function geometry(a) {
  const g = new THREE.BufferGeometry();
  for (const [k, d, n] of [['position', a.pos, 3], ['normal', a.nor, 3], ['uv', a.uvs, 2], ['vcol', a.vc, 4], ['rig', a.rig, 4]]) g.setAttribute(k, new THREE.BufferAttribute(d, n));
  g.setIndex(new THREE.BufferAttribute(a.idx, 1)); g.computeBoundingSphere();
  g.userData.attrs = ['position', 'normal', 'uv', 'vcol', 'rig']; g.userData.top = a.top; g.userData.tris = a.tris;
  return g;
}
// a machine or a ship for show (geo as its own pools draw it): moved, turned, `size` long, every moving part at rest, its engines out
// (a parked jet's flames, rig code 46, shrink into their nozzles)
export function onShow(geo, { x, z, y, size, rot }) {
  const P = geo.attributes.position.array, N = geo.attributes.normal.array, R = geo.attributes.rig ? geo.attributes.rig.array : [], n = P.length / 3, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < P.length; i++) { const k = i % 3; if (P[i] < lo[k]) lo[k] = P[i]; if (P[i] > hi[k]) hi[k] = P[i]; }
  const s = size / Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]), cx = (lo[0] + hi[0]) / 2, cz = (lo[2] + hi[2]) / 2, c = Math.cos(rot * D2R), v = Math.sin(rot * D2R);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), g = new THREE.BufferGeometry();
  for (let i = 0; i < n * 3; i += 3) {
    const j = i / 3 * 4, [q, o] = R[j + 3] === 46 ? [R, j] : [P, i], a = (q[o] - cx) * s, d = (q[o + 2] - cz) * s; pos[i] = x + a * c + d * v; pos[i + 1] = y + (q[o + 1] - lo[1]) * s; pos[i + 2] = z + d * c - a * v;
    nor[i] = N[i] * c + N[i + 2] * v; nor[i + 1] = N[i + 1]; nor[i + 2] = N[i + 2] * c - N[i] * v;
  }
  for (const [k, a] of Object.entries(geo.attributes)) g.setAttribute(k, k === 'position' ? new THREE.BufferAttribute(pos, 3) : k === 'normal' ? new THREE.BufferAttribute(nor, 3) : k.startsWith('rig') ? new THREE.BufferAttribute(new Float32Array(a.array.length), a.itemSize) : a);
  if (geo.index) g.setIndex(geo.index); g.computeBoundingSphere();
  g.userData.attrs = geo.userData.attrs; g.userData.tris = geo.userData.tris; g.userData.top = y + (hi[1] - lo[1]) * s; return g;
}
// a building's pool p gets its props (D: its row in dress-table.js), once their pack is in; pools: where the view keeps its pools;
// flip, up: a shore building's (its water on the other side; how high its quay lies). They end up in p.dress, drawn as p.also
export function dressUp(p, D, age, race, pools, flip = false, up = 0) {
  if (p.dressed || !D || !D.put.length) return;
  const by = new Map(), show = []; // (by: a page of the pack: its material; nearly always the one)
  for (const row of D.put) {
    const q = flip || up ? { ...row, z: flip ? -row.z : row.z, y: row.y + up } : row;
    if (q.n[0] === '*') { const m = machModel(age, q.n.slice(1), BLD.url); if (m === undefined) return; if (m) show.push([q, machShow(m)]); continue; }
    if (q.n[0] === '~') { const m = shipModel(age, race, q.n.slice(1)); if (!m) return; show.push([q, { geo: shipGeometry(m, 40), mat: m.mat }]); continue; }
    const m = propModel(q.n); if (m === undefined) return; // (still coming)
    if (!m) continue;
    const mat = bldMaterial(m), l = by.get(mat) || by.set(mat, { mat, white: (m.pg || m.pack).white, list: [] }).get(mat);
    l.list.push({ ...q, r: decode(m), s: q.size / 10 });
  }
  p.dressed = true; p.dress = []; let i = 0, top = p.top;
  for (const l of by.values()) {
    const q = pools.get('dress:' + p.key + ':' + i, () => ({ geo: geometry(joinProps(l.list, i ? [] : D.flags, l.white)), mat: l.mat }));
    p.dress.push(q); top = Math.max(top, q.top); i++;
  }
  for (const [q, m] of show) { const o = pools.get('dress:' + p.key + ':' + q.n + i++, () => ({ geo: onShow(m.geo, q), mat: m.mat })); p.dress.push(o); top = Math.max(top, o.top); }
  p.also = (p.also || []).concat(p.dress); p.top = top;
}
