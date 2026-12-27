// Lanefront "next" renderer: what earlier fights left lying on the field. Broken shields and spears, a cart that lost its wheel, a banner in the mud; later wire, sandbags and
// spent shell cases, in the last Ages drums, a shed tank track, steel hedgehogs. They lie in heaps, one here and one there, never strewn evenly: by the ways between the bases, beside
// rocks, walls and wood edges, with calm ground between. View only: nothing blocks a unit; a blast breaks them like the other props (wreckables.js). Those of a later Age come when the
// first player reaches it. One draw call a kind in the picture.
import * as THREE from 'three/webgpu';
import { abs, float, mix, normalWorld, positionWorld, select, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { Kit, rng, shade } from './kit.js';
import { Pool, STRIDE, rigMaterial } from './rig.js';
import { KINDS } from './wreckables.js';
import { chunk, pebble, trianglesOf } from './stone.js';

// What has lain out in the weather: the kit's plain colours with a grain, scratches and chips on every face, dirt caked on from below and dust on what looks up. For these, for the
// rubble of houses and for all that a blast leaves of the props (world.js)
export function wornMaterial({ noise, detail }) {
  const m = rigMaterial({}), p = positionWorld, n = normalWorld, up = smoothstep(0.3, 0.9, n.y), flat = select(abs(n.y).greaterThan(0.62), p.xz, select(abs(n.x).greaterThan(abs(n.z)), p.zy, p.xy));
  const a = texture(detail, flat.mul(1 / 21).add(vec2(0.2, 0.7))), b = texture(detail, flat.yx.mul(1 / 6.1)), c = texture(noise, p.xz.mul(1 / 47)), g = a.r.mul(0.55).add(b.r.mul(0.45)).toVar();
  const chips = smoothstep(0.62, 0.72, b.g.mul(0.5).add(a.r.mul(0.5))), pits = smoothstep(0.4, 0.3, g), lies = smoothstep(0.42, 0.62, c.g.mul(0.5).add(a.g.mul(0.5)).add(up.mul(0.16)));
  const own = m.colorNode.mul(mix(vec3(0.66, 0.68, 0.72), vec3(1.26, 1.22, 1.14), smoothstep(0.28, 0.72, g))).mul(pits.mul(-0.45).add(1)).mul(chips.mul(0.34).add(1));
  m.colorNode = mix(own, own.mul(0.42).add(vec3(0.088, 0.072, 0.052)), lies.mul(up.mul(0.62).add(0.16)));
  m.relief = a.ba.sub(0.5).mul(0.5).add(b.ba.sub(0.5).mul(0.6)).mul(up.mul(0.7).add(0.3)); m.drinks = float(0.45);
  return m;
}

const WOOD = ['#6e5238', '#7d5f41', '#5a4230', '#86694a'], RUST = ['#6b3f29', '#7a4a30', '#57392b'], DRAB = ['#5c6040', '#50563a', '#686a4b'];
// ---- the pieces (k: the kit; all lie about (x, z), on the ground)
const stones = (k, n, r) => { for (let i = 0; i < n; i++) { const a = k.r(0, 6.283), d = r * (0.35 + 0.65 * Math.sqrt(k.rand())), s = 0.35 + k.rand() ** 3 * 1.3, g = new THREE.BufferGeometry(), B = (s > 0.9 ? chunk(k.rand, 5, 0.9) : pebble(k.rand, 5)).scale(s * 1.5).move(Math.cos(a) * d, s * 0.16, Math.sin(a) * d); g.setAttribute('position', new THREE.BufferAttribute(trianglesOf([B]), 3)); k.add(g, shade('#8b8273', k.r(0.6, 1))); } };
const wheel = (k, x, y, z, R, o, c = WOOD[2]) => { k.push().at(x, y, z).rot(o.rx || 0, o.ry || 0, o.rz || 0); k.torus(R, R * 0.13, 0, 0, 0, c, 14); k.cyl(R * 0.2, R * 0.2, 0.7, 0, -0.35, 0, WOOD[0], 8); for (let i = 0; i < (o.n || 4); i++) k.box(R * 1.9, 0.26, 0.3, 0, -0.13, 0, WOOD[i & 1], 0, { ry: i * 3.1416 / 4 + 0.2 }); k.pop(); };
const shield = (k, x, z, r, c, o = {}) => { k.push().at(x, o.y || 0.3, z).rot(o.rx || 0, k.r(0, 6.28), o.rz || 0); const g = new THREE.CylinderGeometry(r * 0.93, r, 0.36, o.half ? 7 : 12, 1, false, 0, o.half ? 3.3 : 6.2832); k.add(g, c); if (!o.half) { k.torus(r * 0.97, 0.14, 0, 0.12, 0, '#6d6a63', 14); k.ball(r * 0.26, 0, 0.2, 0, '#7c7970', 1, 0, null, 0.7); } for (let i = 0; i < 2; i++) k.box(r * 1.7, 0.06, 0.12, 0, 0.17, (i - 0.5) * r * 0.7, shade(c, 0.5)); k.pop(); };
const spear = (k, x, z, l, up, a, tip = true) => { const c = Math.cos(up) * l, q = [x + Math.cos(a) * c, Math.max(0.25, Math.sin(up) * l), z + Math.sin(a) * c]; k.beam([x, -0.4, z], q, 0.3, WOOD[1], 0, 5); if (tip) { const e = [q[0] + Math.cos(a) * Math.cos(up) * 1.5, q[1] + Math.sin(up) * 1.5, q[2] + Math.sin(a) * Math.cos(up) * 1.5]; k.beam(q, e, 0.46, '#8a8b8a', 0, 4); } };
const arrows = (k, x, z, n, r) => { for (let i = 0; i < n; i++) { const a = -0.7 + k.r(-0.35, 0.35), up = k.r(0.75, 1.15), px = x + k.r(-r, r), pz = z + k.r(-r, r), l = k.r(2.4, 3.4), c = Math.cos(up) * l, q = [px + Math.cos(a) * c, Math.sin(up) * l, pz + Math.sin(a) * c]; k.beam([px, -0.2, pz], q, 0.13, WOOD[3]); k.box(0.62, 0.5, 0.06, q[0], q[1] - 0.45, q[2], '#b9b1a0', 0, { ry: -a, rz: up - 1.57 }); } };
const planks = (k, x, z, n, r) => { for (let i = 0; i < n; i++) k.box(k.r(2.2, 5.6), 0.34, k.r(0.7, 1.15), x + k.r(-r, r), 0.06 + i * 0.1, z + k.r(-r, r), shade(WOOD[i % 4], k.r(0.75, 1.1)), 0, { ry: k.r(0, 3.14), rz: k.r(-0.12, 0.16) }); };
const bags = (k, x, z, n, a, c = '#8f8363') => { const cs = Math.cos(a), sn = Math.sin(a); for (let i = 0; i < n; i++) { const row = i < n * 0.6 ? 0 : 1, j = row ? i - Math.ceil(n * 0.6) + 0.5 : i, u = (j - n * 0.3) * 2.1 + k.r(-0.2, 0.2), v = k.r(-0.25, 0.25) + (row ? 0 : Math.sin(j) * 0.2); const g = new THREE.IcosahedronGeometry(1, 1); g.scale(1.22, 0.62, 0.8); g.rotateY(-a + k.r(-0.25, 0.25)); g.translate(x + u * cs - v * sn, 0.5 + row * 0.92, z + u * sn + v * cs); k.add(g, shade(c, k.r(0.72, 1.05)), 0, null, 0.02); } };
const crate = (k, x, y, z, s, a, c, tilt = 0) => { k.push().at(x, y, z).rot(0, a, tilt); k.box(s * 1.5, s, s, 0, 0, 0, c); for (const e of [-1, 1]) { k.box(0.24, s * 1.06, s * 1.08, e * s * 0.56, -0.02 * s, 0, shade(c, 0.72)); k.box(s * 1.54, 0.2, 0.18, 0, s * 0.86, e * s * 0.47, shade(c, 0.8)); } k.box(s * 1.2, 0.04, 0.16, 0, s, 0.1, shade(c, 0.45)); k.pop(); };
const cases = (k, x, z, n, r, l = 2.6, w = 0.42) => { for (let i = 0; i < n; i++) { const a = k.r(0, 6.28), d = r * Math.sqrt(k.rand()), px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d, b = k.rand() < 0.7 ? 0.5 + k.r(-0.35, 0.35) : k.r(0, 3.14), y = w * (d < r * 0.4 ? 1.9 : 0.9), ux = Math.cos(b) * l / 2, uz = Math.sin(b) * l / 2, c = i % 5 === 4 ? '#5e4a30' : shade('#a07c3c', k.r(0.62, 1.05)); k.beam([px - ux, y, pz - uz], [px + ux, y + k.r(-0.15, 0.2), pz + uz], w * 2, c, 4, 7); k.beam([px - ux * 1.04, y, pz - uz * 1.04], [px - ux * 0.9, y, pz - uz * 0.9], w * 2.3, shade(c, 0.8), 4, 7); k.beam([px + ux * 0.99, y, pz + uz * 0.99], [px + ux * 1.03, y, pz + uz * 1.03], w * 1.5, '#17120d', 0, 6); } };
const helmet = (k, x, z, c) => { k.push().at(x, 0.05, z).rot(k.r(-0.5, 0.5), k.r(0, 6), k.r(-0.5, 0.5)); k.dome(0.95, 0.95, 0, 0, 0, c, 9); k.cyl(1.25, 0.98, 0.18, 0, -0.05, 0, shade(c, 0.85), 10); k.pop(); };
const wire = (k, x, z, n, a, step = 4.6) => { const cs = Math.cos(a), sn = Math.sin(a), Q = []; for (let i = 0; i < n; i++) { const u = (i - (n - 1) / 2) * step, h = k.r(2.6, 3.8), lx = k.r(-0.7, 0.7), px = x + u * cs + k.r(-0.4, 0.4) * sn, pz = z + u * sn, fallen = i === n - 1; const q = [px + lx + (fallen ? 2.6 : 0), fallen ? 0.7 : h, pz + k.r(-0.6, 0.6)]; k.beam([px, -0.6, pz], q, 0.42, WOOD[i % 4], 0, 5); Q.push([px, q, pz]); } for (let i = 0; i + 1 < n; i++) for (const f of [0.35, 0.68, 0.96]) { const A = Q[i], B = Q[i + 1], at = q => [q[0] + (q[1][0] - q[0]) * f, q[1][1] * f, q[2] + (q[1][2] - q[2]) * f], p = at(A), q = at(B), m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2 - k.r(0.15, 0.7), (p[2] + q[2]) / 2]; k.beam(p, m, 0.11, '#4a4039'); k.beam(m, q, 0.11, '#4a4039'); } for (let i = 0; i < 6; i++) { const u = (i / 5 - 0.5) * step * (n - 1); k.torus(k.r(0.9, 1.35), 0.055, x + u * cs - 1.5 * sn, 0.85, z + u * sn + 1.5 * cs, '#544a41', 9, 0, { rx: 1.4 + k.r(-0.3, 0.3), ry: k.r(-0.5, 0.5) - a }); } };
const drum = (k, x, z, a, c, up) => { k.push(); if (up) k.at(x, 0, z).rot(0.05, a, 0.06); else k.at(x, 1.35, z).rot(0, a, 1.5708).at(0, -2, 0); k.cyl(1.35, 1.35, 4, 0, 0, 0, c, 12); for (const y of [0.05, 1.3, 2.6, 3.82]) k.torus(1.38, 0.1, 0, y, 0, shade(c, 0.75), 12); k.cyl(1.12, 1.12, 0.06, 0, 3.98, 0, '#241d18', 10); k.pop(); };
const track = (k, x, z, n, a, bend, w = 3) => { let px = x, pz = z, b = a; for (let i = 0; i < n; i++) { const y = 0.12 + (i > n - 4 ? (i - n + 4) * 0.5 : 0) + 0.05 * Math.sin(i), c = shade(i % 5 ? '#4c4843' : '#5d4435', k.r(0.8, 1.1)); k.box(1.14, 0.3, w, px, y, pz, c, 4, { ry: -b, rz: i > n - 4 ? 0.4 : k.r(-0.05, 0.05) }); k.box(0.3, 0.26, w * 0.94, px, y + 0.28, pz, shade(c, 1.25), 4, { ry: -b }); k.box(0.5, 0.62, 0.34, px, y + 0.3, pz, shade(c, 0.8), 4, { ry: -b }); px += Math.cos(b) * 1.36; pz += Math.sin(b) * 1.36; b += bend; } };
const roller = (k, x, z, r, o) => { k.push().at(x, o.y || 0.5, z).rot(o.rx || 0, o.ry || 0, o.rz || 0); k.cyl(r, r, 0.95, 0, -0.4, 0, '#33302d', 14); k.cyl(r * 0.72, r * 0.72, 1.05, 0, -0.42, 0, DRAB[1], 12); k.cyl(r * 0.3, r * 0.24, 1.35, 0, -0.42, 0, '#5b5a50', 8); k.pop(); };
const hedgehog = (k, x, z, s, a) => { k.push().at(x, s * 0.52, z).rot(0.5, a, 0.35); for (const [rx, rz] of [[0.96, 0], [-0.96, 0], [0, 1.5708]]) { k.push().rot(rx, 0, rz); k.box(0.86, s * 2, 0.2, 0, -s, 0, RUST[0]); k.box(0.2, s * 2, 0.8, 0, -s, 0, shade(RUST[1], 0.8)); k.pop(); } k.pop(); };
const banner = (k, x, z, a, c) => { const cs = Math.cos(a), sn = Math.sin(a); k.beam([x - 6 * cs, 0.35, z - 6 * sn], [x + 6.4 * cs, 1.1, z + 6.4 * sn], 0.4, WOOD[0], 0, 6); k.ball(0.5, x + 6.7 * cs, 1.15, z + 6.7 * sn, '#8d7440', 1);
  const nu = 7, nv = 6, V = (i, j) => { const u = i / nu, v = j / nv, r = 5.8 - u * 5.4, s = v * (5 + 0.7 * Math.sin(u * 5)), y = Math.max(0.12, (0.9 - 0.12 * i) * (1 - v) + 0.32 * Math.sin(u * 9 + v * 4) * Math.sin(v * 3.1) + 0.24); return [x + r * cs - s * sn + 0.5 * Math.sin(v * 5) * cs, y, z + r * sn + s * cs]; }; // (its cloth in folds over the ground, torn at the end)
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { if (j === nv - 1 && (i === 1 || i === 4 || i === 5)) continue; const g = new THREE.BufferGeometry(), A = V(i, j), B = V(i + 1, j), C = V(i, j + 1), D = V(i + 1, j + 1); g.setAttribute('position', new THREE.Float32BufferAttribute([...A, ...B, ...C, ...B, ...D, ...C, ...A, ...C, ...B, ...B, ...C, ...D], 3)); k.add(g, j === 0 || j === nv - 1 || i === 0 ? shade(c, 0.55) : (i === 3 || i === 4) && (j === 2 || j === 3) ? '#a89a72' : c, 0, null, 0.1); } };

// ---- the heaps: [from which Age, what a blast makes of it, how to build it]
const HEAPS = {
  shields: [1, 'wood', k => { shield(k, -2, 1.6, 2.3, '#7b6a45', { rx: 0.16 }); shield(k, 2.6, 3, 2, '#5c564c', { half: 1, rz: 0.2 }); shield(k, 3.4, -2.2, 2.2, '#6c5a3c', { y: 1.1, rx: 0.75 }); spear(k, -4.5, -2, 9, 0.12, 0.5); spear(k, 0.5, -3.6, 10.5, 0.95, -0.5); spear(k, 5.4, 1, 7, 0.06, 2.4, false); arrows(k, 0, 0, 7, 5.5); helmet(k, -4.8, 3.4, '#74716a'); stones(k, 12, 8); }],
  cart: [1, 'cart', k => { k.push().at(-0.5, 1.1, 0).rot(0.05, 0.3, -0.2); k.box(8.6, 0.5, 4.6, 0, 0, 0, WOOD[1]); for (const s of [-1, 1]) for (let i = 0; i < 4; i++) k.box(0.4, 1.9, 0.3, -3.8 + i * 2.5, 0.4, s * 2.2, WOOD[2]); k.box(8.4, 0.5, 0.26, 0, 1.6, -2.3, WOOD[0]); k.box(5, 0.5, 0.26, -1.6, 1.6, 2.3, WOOD[3]); k.beam([4, 0.2, -1.4], [9.4, -0.2, -1.1], 0.42, WOOD[0]); k.beam([4, 0.2, 1.4], [8, 0.6, 1.9], 0.42, WOOD[0]); k.pop(); wheel(k, -3.4, 2.1, 3, 2.1, { rx: 1.5708, ry: 0.3 }); wheel(k, 4.6, 0.4, 5.6, 2.1, { rx: 0.1, rz: 0.08 }); k.cyl(1.3, 1.4, 3.1, 6.6, 0, -3.4, WOOD[1], 9); k.torus(1.42, 0.12, 6.6, 0.7, -3.4, '#4d4a45', 9); k.torus(1.42, 0.12, 6.6, 2.4, -3.4, '#4d4a45', 9); bags(k, 1.6, 4.6, 4, 0.5, '#9c8c68'); planks(k, 2, -4.4, 4, 2.6); arrows(k, -1, -1, 4, 4); stones(k, 9, 9); }],
  banner: [1, 'wood', k => { banner(k, 0, 0, 0.35, '#7a4a34'); shield(k, -4.6, -2.8, 2.1, '#6f6348', { rx: -0.2 }); spear(k, 3, -3.4, 8, 0.1, 2.9); spear(k, -2.6, -4.6, 9.6, 1.05, 0.4); helmet(k, 1.2, -3, '#6f6c66'); arrows(k, 2, 2, 5, 6); stones(k, 10, 8.5); }],
  stakes: [1, 'wood', k => { for (let i = 0; i < 7; i++) { const x = (i - 3) * 2.1; if (i === 4) { planks(k, x, 2, 3, 1.4); continue; } k.push().at(x, -0.5, k.r(-0.4, 0.4)).rot(k.r(0.5, 0.75), 0, k.r(-0.16, 0.16)); k.cyl(0.52, 0.46, 5.2 + k.r(-1, 0.6), 0, 0, 0, WOOD[i % 4], 7); k.cone(0.46, 1.2, 0, 5.1, 0, '#a58a62', 7); k.pop(); } k.beam([-7, 1.3, 0.8], [3.4, 1.5, 1], 0.4, WOOD[0], 0, 5); shield(k, 5.6, 4, 2.1, '#5f5a4c', { rx: 0.25 }); arrows(k, 0, 1, 6, 5); stones(k, 9, 8); }],
  wire: [3, 'wood', k => { wire(k, 0, 0, 5, 0.25); helmet(k, 3.4, 4.2, '#5b5c4a'); planks(k, -4.4, 3.4, 3, 1.6); cases(k, -1, 4.6, 5, 1.6, 1.5, 0.24); stones(k, 9, 9); }],
  bags: [3, 'crates', k => { bags(k, 0, -1.6, 12, 0.14); crate(k, -4.2, 0, 2.6, 2.1, 0.5, '#6d6445'); crate(k, -1.2, 0.02, 4.4, 1.9, -0.3, '#746341', 0.12); cases(k, 3.8, 2.8, 13, 2.3); helmet(k, 1.2, 1.7, '#575a48'); planks(k, 6, -1.4, 3, 1.8); stones(k, 9, 9); }],
  gun: [3, 'iron', k => { wheel(k, -3, 1.6, 1.8, 2.5, { rx: 1.25, ry: 0.5 }, '#4c3a2c'); wheel(k, 4.4, 0.45, -3.2, 2.5, { rx: 0.14 }, '#4c3a2c'); k.push().at(0, 1, 0).rot(0.2, 0.5, -0.32); k.tbox(5.4, 0.3, 4.4, 0.3, 4, 0, 0, 0, DRAB[0], 4, { rx: -0.5 }); k.beam([-1, 1, 0.6], [7, 1.5, 0.7], 0.95, '#4b4d46', 4, 9); k.beam([-6, -0.9, -0.6], [0, 0.6, 0], 0.7, DRAB[1], 4); k.pop(); cases(k, 1.4, 4.6, 10, 2.2, 2.9, 0.46); crate(k, -6, 0, -3, 2, 0.9, '#6c6242'); stones(k, 9, 9); }],
  drums: [4, 'iron', k => { drum(k, -3, -1.6, 0.4, '#6e4a33', true); drum(k, 0.6, -3, 0.9, '#5d6247', true); drum(k, 1, 2.2, 0.35, '#74503a'); crate(k, 5.4, 0, -1.2, 2.3, 0.25, '#596044'); crate(k, 5.2, 2.32, -1, 1.7, 0.6, '#666a4c'); crate(k, -5.6, 0, 3, 2, -0.5, '#5b5c44'); for (let i = 0; i < 3; i++) k.box(1.5, 2.2, 0.75, 4.6 + i * 1.1, 0, 3 + i * 0.6, shade(DRAB[i % 3], 0.95), 0, { ry: 0.5 + i * 0.3, rx: i === 2 ? 1.4 : 0 }); cases(k, -1.6, 5, 9, 2.1, 3, 0.5); stones(k, 9, 9); }],
  track: [4, 'iron', k => { track(k, -8, -2.4, 13, 0.16, 0.05); roller(k, 4, 4.2, 2, { rx: 0.12, y: 0.5 }); roller(k, 7, 1.4, 2, { rx: 1.1, ry: 0.6, y: 1.5 }); k.push().at(-3.4, 0.2, 3.6).rot(0.22, 0.7, 0.1); k.tbox(4.6, 3.2, 3.8, 2.2, 0.3, 0, 0, 0, DRAB[1], 4); k.box(0.3, 0.5, 2.6, 1, 0.3, 0, RUST[1], 4); k.pop(); k.beam([-6, 0.3, 5.4], [-1.4, 1.5, 6.4], 0.4, RUST[2], 4, 5); cases(k, 1, 6, 6, 1.6, 3, 0.5); stones(k, 11, 9.5); }],
  hogs: [4, 'iron', k => { hedgehog(k, -5, 0.6, 3.5, 0.3); hedgehog(k, 1.6, -1.4, 3.6, 1.4); hedgehog(k, 7.4, 1.2, 3.2, 2.3); wire(k, 1, 4, 3, 0.05, 5.4); cases(k, -3, 5, 6, 1.7, 3, 0.5); stones(k, 9, 10); }]
};
const TALL = new Set(['cart', 'stakes', 'gun', 'drums', 'hogs']); // (only these throw a shadow, and a map has six kinds, not all: each kind is a draw call, its shadow another)
const HID = -1e5, FROM = k => HEAPS[k][0], CHOSEN = new WeakMap(); // (the sim's map -> its heaps: chosen once a match, so a heap that is gone stays gone)

// o: { grp, mat, X, Z, S, wrecks(), tread(x, y, r, a) }
export function createRelics(o) {
  const { grp, X, Z, S } = o, pools = {}; let list = [], era = 0, land = null; // (land: the ground's height, as it is dug now)
  return {
    // chosen by the map alone, so every player sees the same ones; clear(x, y): nothing grows, lies or stands there already
    build(map, hS, clear) {
      for (const p of Object.values(pools)) p.dispose(); for (const k in pools) delete pools[k]; list = []; era = 0; land = hS; if (map.empty) return;
      const names = Object.keys(HEAPS), known = CHOSEN.get(map); if (known) list = known.map(q => ({ ...q, on: false })); else {
      const R = rng(map.seed * 613 + 29), x0 = map.x0 + 20, x1 = map.x1 - 20, near = []; // (rather beside something than out in the open)
      for (const r of map.rocks) near.push([r.x, r.y, r.r + 9]); for (const w of map.walls) near.push([(w.x0 + w.x1) / 2, (w.y0 + w.y1) / 2, 14]); for (const h of map.houses) near.push([h.x, h.y, Math.hypot(h.w, h.d) / 2 + 12]); for (const w of map.woods) near.push([w.x, w.y, w.r + 14]); for (const m of map.mtns || []) for (const p of m.parts) near.push([p.x, p.y, Math.max(p.rx, p.ry) * 1.25 + 12]);
      const some = (n, f) => names.filter(f).sort(() => R() - 0.5).slice(0, n), old = some(3, k => FROM(k) < 3), late = some(2, k => FROM(k) === 3), last = some(1, k => FROM(k) > 3), bag = { a: [], b: [], c: [] }, of = (q, L) => { if (!bag[q].length) bag[q] = L.slice().sort(() => R() - 0.5); return bag[q].pop(); };
      const want = Math.round((x1 - x0) * (S.BOT - S.TOP) / 24000); let spots = 0;
      for (let i = 0; i < want * 14 && spots < want; i++) {
        let x, y; if (near.length && R() < 0.62) { const n = near[(R() * near.length) | 0], a = R() * 6.283; x = n[0] + Math.cos(a) * n[2]; y = n[1] + Math.sin(a) * n[2]; } else { x = x0 + R() * (x1 - x0); y = S.TOP + 20 + R() * (S.BOT - S.TOP - 40); }
        if (x < x0 || x > x1 || y < S.TOP + 14 || y > S.BOT - 14 || list.some(q => Math.hypot(q.x - x, q.y - y) < 96) || ![[0, 0], [8, 0], [-8, 0], [0, 7], [0, -7]].every(([a, b]) => clear(x + a, y + b))) continue;
        const n = spots++ % 5, next = n < 2 ? null : n < 4 ? of('b', late) : of('c', last), lay = (k, till) => list.push({ k, x, y, yaw: R() * 6.283, s: 0.86 + R() * 0.24, from: FROM(k), till, i: 0, p: null, on: false }); // (old arms first; a later Age's leavings take the place of more than half of them)
        lay(of('a', old), next ? FROM(next) : 99); if (next) lay(next, 99);
      }
      CHOSEN.set(map, list.map(q => ({ ...q }))); }
      for (const q of list) {
        let p = pools[q.k]; if (!p) { const kit = new Kit(911 + names.indexOf(q.k) * 37, { jit: 0.12 }); HEAPS[q.k][2](kit); p = pools[q.k] = new Pool(grp, kit.geometry(1.5, 0.45), o.mat, { cap: 12, shadow: TALL.has(q.k) }); p.mesh.name = 'relics:' + q.k; p.begin(); }
        q.p = p; q.i = p.n; const e = 5, gx = (hS(q.x + e, q.y) - hS(q.x - e, q.y)) / (2 * e), gz = (hS(q.x, q.y + e) - hS(q.x, q.y - e)) / (2 * e), c = Math.cos(q.yaw), s = Math.sin(q.yaw), nx = -gx * c + gz * s, nz = -gx * s - gz * c; // (it lies as the ground lies)
        p.put(X(q.x), HID, Z(q.y), q.yaw, 0, 0, 0, 0, 1, 1, 1, 0, 0, Math.max(-0.5, Math.min(0.5, nz)) / 1.5708, 0, 1e5, Math.max(-0.5, Math.min(0.5, -nx)));
      }
      for (const p of Object.values(pools)) p.end();
    },
    // those of the newest Age anyone has reached lie there from now on (a: their numbers in their pool; what a blast has taken stays gone)
    age(n) {
      if (n === era) return; era = n;
      for (const [i, q] of list.entries()) {
        const on = q.from <= n && n < q.till; if (on === q.on) continue; q.on = on;
        if (on) { q.p.a[q.i * STRIDE + 1] = land(q.x, q.y) - 0.12; o.wrecks().add('relic' + i, KINDS[HEAPS[q.k][1]], q.p, q.i, q.x, q.y, 0, 7, 5.5, q.p.top, { scale: q.s, hp: 210 }); o.tread(q.x, q.y, 15, 0.3); }
        const it = o.wrecks().items().find(t => t.pool === q.p && t.i === q.i); if (!on && it) it.hp = 0; if (on && it && it.hp > 0) q.p.a[q.i * STRIDE + 4] = q.s; else { q.p.a[q.i * STRIDE + 1] = HID; q.p.a[q.i * STRIDE + 4] = 0; } q.p.touch(q.i);
      }
    },
    list: () => list
  };
}
