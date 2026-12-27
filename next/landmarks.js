// Empires Front 3D view: what one sees past the lane, up to the picture's upper edge. The land there went on, but nothing in it was worth looking at ("an upper third of flat fog").
// A country at war: a castle on its hill, half fallen in; a town that burns, its smoke a tall column that leans with the wind and stands dark before the pale far land; other
// fires further off, whose glow hangs in the night over the skyline. Two kinds of thing that stand (each a copy of one merged model) and one draw for all smoke, flames
// and glows together. Nobody walks or shoots there: view only, and nothing of it moves on the processor (the shader has the clock).
import * as THREE from 'three/webgpu';
import { Fn, abs, attribute, cameraProjectionMatrix, cameraViewMatrix, clamp, cos, cross, dot, exp, float, floor, fract, length, max, min, mix, normalize, positionGeometry, pow, select, sign, sin, smoothstep, sqrt, step, texture, varyingProperty, vec2, vec3, vec4 } from 'three/tsl';
import { AIR, mistCol, mistPlain, streaks } from './air.js';
import { V } from './frame.js';
import { HEARTH } from './hearth.js';
import { Kit, shade } from './kit.js';
import { SUN } from './sky.js';

const TAU = Math.PI * 2;

// ---------------------------------------------------------------- the castle: a ring of walls with its towers, a keep on the high side, one corner shot down
export function castleGeometry() {
  const k = new Kit(5021, { jit: 0.09 }), S = q => shade('#918a7b', k.r(0.78, 1.05) * q), T = q => shade('#474c58', k.r(0.82, 1.1) * q), DOWN = 26;
  const C = [[-56, -20, 30], [-24, -40, 26], [22, -42, 33], [56, -18, 27], [48, 26, 24], [6, 42, 11], [-42, 30, 28]]; // (x, z, how high the tower there stands)
  const wall = (a, b, h, low) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.round(L / 7), yaw = -Math.atan2(b[1] - a[1], b[0] - a[0]); for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, q = low ? 0.3 + 0.7 * Math.abs(t - low) ** 0.8 * 1.3 : 1, H = h * Math.min(1, q) * k.r(0.95, 1.04), x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t; k.box(L / n + 0.4, H + DOWN, 5, x, -DOWN, z, S(0.92), 0, { ry: yaw }); if (q >= 1 && i % 2) k.box(L / n * 0.72, 2.8, 5.6, x, H - 0.2, z, S(1.04), 0, { ry: yaw }); } };
  C.forEach((c, i) => wall(c, C[(i + 1) % C.length], 16, i === 4 ? 0.66 : i === 5 ? 0.2 : 0));
  C.forEach(([x, z, h], i) => { const r = 7.4 + (i % 3); k.cyl(r * 1.08, r * 0.94, h + DOWN, x, -DOWN, z, S(1), 9); if (h < 14) return; k.cyl(r * 1.2, r * 1.2, 3.4, x, h - 0.5, z, S(0.9), 9); if (i === 1 || i === 6) for (let j = 0; j < 7; j++) { const a = j / 7 * TAU; k.box(3, 2.8, 3, x + Math.cos(a) * r * 1.08, h + 2.8, z + Math.sin(a) * r * 1.08, S(1.06), 0, { ry: -a }); } else k.cone(r * 1.4, 15 + (i % 2) * 5, x, h + 2.8, z, T(1), 9); });
  // the keep: two blocks and a stair tower, the roof of one burnt out
  k.box(34, 42 + DOWN, 26, -16, -DOWN, -14, S(1.02)); for (const [x, z] of [[-33, -27], [1, -27], [-33, -1], [1, -1]]) { k.box(8, 48 + DOWN, 8, x, -DOWN, z, S(0.96)); k.pyr(11, 11, 11, x, 48, z, T(1.04)); }
  k.hip(33, 15, 25, -16, 42, -14, T(0.96)); k.box(24, 27 + DOWN, 20, 17, -DOWN, -18, S(0.94)); for (const s of [-1, 1]) k.tbox(3, 20, 2, 7, 11, 17 + s * 11, 27, -18, S(0.8)); for (let i = 0; i < 4; i++) k.beam([9 + i * 5, 27, -27], [9 + i * 5, 36, -18], 1, shade('#2c241d', 1));
  // what makes it large: small dark windows and slits, bands of paler stone, timber hoardings under two roofs, a breach shot into the keep
  const D = '#15120f', L = q => shade('#a49c8a', k.r(0.9, 1.04) * q); for (const y of [19, 38.6]) k.box(35.4, 1.3, 27.4, -16, y, -14, L(1)); k.box(25.2, 1.2, 21.2, 17, 17, -18, L(0.98));
  for (const y of [8, 25, 33]) for (const x of [-27, -20.5, -11, -4.6]) if (y !== 25 || x !== -11) k.box(1.7, y === 25 ? 5.4 : 3.6, 0.5, x, y, -1, D); for (const y of [9, 26]) for (const z of [-22, -14, -6]) k.box(0.5, 4.4, 1.7, 1, y, z, D); for (const x of [9.6, 16.6, 24]) k.box(1.8, 4.6, 0.5, x, 20, -8, D); for (const y of [7, 20]) k.box(0.5, 4, 1.7, 29.1, y, -18, D);
  k.push().at(-9.6, 21, -1.4).rot(0, 0, 0.3); k.tbox(8, 1.6, 5, 1.6, 9.5, 0, 0, 0, D); k.tbox(5, 1.6, 9.5, 1.6, 5, 0.6, -4.6, 0, '#1b1713'); k.pop(); for (let i = 0; i < 7; i++) k.tbox(4.4, 3.8, 2.8, 2.2, k.r(2, 4.4), -12 + k.r(-5, 8), -0.6, 3 + k.r(0, 6), S(0.84), 0, { ry: k.r(0, 3), rz: k.r(-0.3, 0.3) });
  C.forEach(([x, z, h], i) => { if (h < 14) return; const r = 7.4 + (i % 3); for (let j = 0; j < 6; j++) { const a = j / 6 * TAU + i; k.box(0.6, 3.6, 1.2, x + Math.cos(a) * r * 0.985, h * (j % 2 ? 0.44 : 0.72), z + Math.sin(a) * r * 0.985, D, 0, { ry: -a }); } if (i === 0 || i === 3) k.cyl(r * 1.34, r * 1.3, 4.6, x, h - 4.4, z, shade('#4a3b2c', k.r(0.86, 1.05)), 10); });
  for (let i = 0; i < 9; i++) { const a = k.r(0, TAU), r = k.r(2, 15); k.tbox(6, 5, 4, 3, k.r(2, 5), 8 + Math.cos(a) * r, -1, 40 + Math.sin(a) * r * 0.7, S(0.82), 0, { ry: a, rz: k.r(-0.3, 0.3) }); }
  return k.geometry(6, 0.4);
}
// the town: a dozen houses about one crooked street, half of them open to the sky, soot over every window; a tall bell tower without its bell
export function townGeometry() {
  const k = new Kit(6113, { jit: 0.1 }), W = q => shade('#8d8270', k.r(0.62, 1) * q), B = q => shade('#2a231d', k.r(0.8, 1.25) * q), R = q => shade('#6d4434', k.r(0.7, 1.05) * q), DOWN = 16;
  const H = [[-50, -8, 0.2], [-34, 14, -0.3], [-28, -18, 0.1], [-12, 20, 0.25], [-8, -20, -0.2], [10, 14, 0.15], [16, -24, 0.3], [32, 12, -0.15], [38, -16, 0.1], [54, 6, 0.4], [-60, 18, -0.5], [2, -44, 0.6], [-32, -44, 0.2]];
  H.forEach(([x, z, a], i) => {
    const w = k.r(15, 23), d = k.r(10.5, 13.5), h = k.r(8, 12.5), open = i % 2 === 0; k.push().at(x, 0, z).rot(0, a, 0);
    if (!open) { k.box(w, h + DOWN, d, 0, -DOWN, 0, W(1)); k.gable(w + 2, d * 0.62, d + 2.6, 0, h - 0.6, 0, R(1)); k.box(2.6, 7, 2.6, w * 0.3, h + d * 0.3, 0, W(0.7)); for (const s of [-0.3, 0.05]) k.box(2.4, 3, 0.6, w * s, h * 0.4, d / 2 + 0.1, B(0.7)); }
    else { // (four walls of uneven height, the gable ends still up, black rafters)
      for (const s of [-1, 1]) { k.box(w, h * k.r(0.45, 0.95) + DOWN, 1.8, 0, -DOWN, s * d / 2, W(0.62)); k.box(1.8, h + DOWN, d, s * w / 2, -DOWN, 0, W(0.7)); k.tbox(1.8, d, 1.4, 1.6, d * 0.55 * (s > 0 ? 1 : 0.5), s * w / 2, h, 0, B(1.6)); }
      for (let j = 0; j < 5; j++) { const X = -w * 0.38 + j * w * 0.19; k.beam([X, h, -d / 2], [X + k.r(-1, 1), h + d * 0.5 * k.r(0.3, 1), k.r(-1, 1)], 0.8, B(1)); if (j % 2) k.beam([X, h, d / 2], [X, h + d * 0.5, 0], 0.8, B(1)); } k.beam([-w / 2, h + d * 0.5, 0], [w * 0.2, h + d * 0.42, 0], 1, B(1));
    }
    k.pop();
  });
  k.box(11, 36 + DOWN, 11, -2, -DOWN, -2, W(0.96)); k.box(12.6, 2, 12.6, -2, 35.6, -2, W(0.8)); for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.box(2.4, 8, 2.4, -2 + x * 4.3, 37, -2 + z * 4.3, W(0.86)); k.pyr(13.4, 17, 13.4, -2, 45, -2, shade('#3a3f49', 1)); k.box(26, 13 + DOWN, 12, 16, -DOWN, -2, W(0.8)); k.gable(27, 8, 14, 16, 13, -2, B(1.5));
  for (let i = 0; i < 9; i++) { const x = k.r(-56, 52), z = k.r(-34, 28), a = k.r(0, TAU), l = k.r(5, 10); k.beam([x, 0.4, z], [x + Math.cos(a) * l, k.r(0.6, 3.4), z + Math.sin(a) * l], 1.1, B(1)); } // (beams in the street)
  return k.geometry(5, 0.4);
}

// ---------------------------------------------------------------- nearer things, one of which stands behind every fight (ridges.js says where): few, large, plain forms, told by their outline
// a village church that was shelled: the tower still up with the ribs of its spire, the nave open to the sky, a strip of its roof left; the churchyard wall down on one side
export function churchGeometry() {
  const k = new Kit(7321, { jit: 0.09 }), W = q => shade('#978d7c', k.r(0.7, 1.02) * q), B = q => shade('#2b241e', k.r(0.8, 1.2) * q), T = q => shade('#50474a', k.r(0.76, 1.05) * q), DOWN = 16;
  for (const s of [-1, 1]) for (let i = 0; i < 7; i++) { const x = -11 + i * 5.6, h = 14 * (s > 0 && i > 3 ? k.r(0.3, 0.62) : k.r(0.94, 1.02)); k.box(2.7, h + DOWN, 2, x, -DOWN, s * 8.4, W(1)); k.tbox(1.7, 3, 1.7, 0.7, h * 0.72, x, 0, s * 10.4, W(0.86)); if (i < 6) { k.box(3.2, 4.4 + DOWN, 1.5, x + 2.8, -DOWN, s * 8.4, W(0.88)); if (h > 12) k.box(3.4, 2.2, 1.8, x + 2.8, h - 2.2, s * 8.4, W(0.94)); } }
  k.box(2.2, 14 + DOWN, 17, 24.6, -DOWN, 0, W(0.94)); k.tbox(2.2, 17, 2, 2.2, 12, 24.6, 14, 0, W(0.99)); k.box(0.7, 4.6, 4.6, 25.7, 13, 0, B(0.55), 0, { rx: 0.785 });
  for (let i = 0; i < 6; i++) { const x = -9 + i * 5.8; k.beam([x, 14, -8.4], [x + k.r(-0.5, 0.5), 25, 0], 0.95, B(1)); if (i !== 1 && i !== 4) k.beam([x, 14, 8.4], [x, 25 - (i === 3 ? 4 : 0), i === 3 ? 2.6 : 0], 0.95, B(1)); } k.beam([-14, 25, 0], [9, 24.6, 0], 1.1, B(1.1)); k.beam([-14, 19, -4.6], [20, 19, -4.6], 0.7, B(1));
  k.push().at(-9.5, 19.6, -4.4).rot(-0.92, 0, 0); k.box(10, 1.1, 13.4, 0, 0, 0, T(1)); k.box(4.4, 1, 7, 7, 0, 3, T(0.9)); k.pop();
  k.box(13, 42 + DOWN, 13, -20.5, -DOWN, 0, W(1.03)); for (const y of [13, 27, 40.6]) k.box(14.4, 1.5, 14.4, -20.5, y, 0, W(0.84)); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.tbox(3.4, 3.4, 2.4, 2.4, 30 + DOWN, -20.5 + a * 6.4, -DOWN, b * 6.4, W(0.9));
  for (const y of [30, 17]) for (const e of [-2.4, 2.4]) if (y > 20 || e > 0) { k.tbox(2.5, 13.3, 2, 13.3, y > 20 ? 8.4 : 5.6, -20.5 + e, y, 0, B(0.45)); k.tbox(13.3, 2.5, 13.3, 2, y > 20 ? 8.4 : 5.6, -20.5, y, e, B(0.45)); }
  k.cyl(8.8, 5.6, 9, -20.5, 42, 0, T(1), 8); for (let i = 0; i < 8; i++) { const a = (i + 0.5) / 8 * TAU, t = [1, 0.9, 0.45, 0.2, 0.34, 0.7, 1, 1][i]; k.beam([-20.5 + Math.cos(a) * 5.5, 51, Math.sin(a) * 5.5], [-20.5 + Math.cos(a) * 5.5 * (1 - t), 51 + 19 * t, Math.sin(a) * 5.5 * (1 - t)], 0.85, B(1.1)); } k.beam([-20.5, 68, 0], [-19.6, 75, 0.4], 0.6, B(1.3));
  for (let i = 0; i < 26; i++) { const a = i / 26 * TAU, x = 3 + Math.cos(a) * 34, z = Math.sin(a) * 17; if (i % 9 === 4 || (i > 15 && i < 19)) continue; k.box(8.2, k.r(2.6, 3.8) + 6, 1.5, x, -6, z, W(0.7), 0, { ry: -a - Math.PI / 2 + 0.3 * Math.sin(2 * a) }); }
  for (let i = 0; i < 9; i++) k.tbox(4, 3.4, 2.6, 2, k.r(1.4, 3), 6 + k.r(-5, 14), -0.4, 9 + k.r(-1, 5), W(0.8), 0, { ry: k.r(0, 3), rz: k.r(-0.3, 0.3) });
  return k.geometry(6, 0.42);
}
// a mill on its mound: a tarred tower, the cap turned to the wind, four long sails, two of them down to the bare lattice
export function windmillGeometry() {
  const k = new Kit(907, { jit: 0.08 }), W = q => shade('#8a8274', k.r(0.76, 1.04) * q), T = q => shade('#5a4a3a', k.r(0.74, 1.08) * q), C = q => shade('#8c8470', k.r(0.78, 1.02) * q);
  k.cyl(15, 10.5, 7, 0, -4, 0, shade('#5b5a3e', 1), 12); k.cyl(8.2, 5.4, 30, 0, 2, 0, W(1), 10); k.cyl(8.5, 8.3, 2, 0, 2.4, 0, W(0.8), 10); k.cyl(11, 11, 0.8, 0, 12.6, 0, T(1), 10); for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; k.beam([Math.cos(a) * 10.4, 13.2, Math.sin(a) * 10.4], [Math.cos(a) * 10.4, 16, Math.sin(a) * 10.4], 0.5, T(1.1)); k.beam([Math.cos(a) * 6.6, 7.5, Math.sin(a) * 6.6], [Math.cos(a) * 10.6, 12.6, Math.sin(a) * 10.6], 0.55, T(0.8)); }
  k.cyl(5.9, 5.7, 1.3, 0, 31.6, 0, T(0.9), 10); k.dome(5.8, 7, 0, 32.6, 0, T(0.72), 10); for (const [y, a] of [[7, 1.57], [21, 1.2], [21, 3.6]]) k.box(2.4, 4, 0.8, Math.cos(a) * 7, y, Math.sin(a) * 7, '#1f1a16', 0, { ry: Math.PI / 2 - a });
  k.beam([0, 35, 3], [0, 35.6, 9.4], 1.4, T(1)); k.push().at(0, 35.6, 9).rot(0.06, 0, 0.42); for (let i = 0; i < 4; i++) { k.push().rot(0, 0, i * Math.PI / 2); k.beam([0, 0, 0], [0, 25, 0], 0.95, T(1.1)); const n = i === 2 ? 5 : 9; for (let j = 0; j < n; j++) k.box(5, 0.36, 0.34, 2.3, 5 + j * 2.3, 0, T(1.15)); k.box(0.36, i === 2 ? 11 : 20, 0.34, 4.8, 4.6, 0, T(1.15)); if (!(i & 1)) k.box(4.2, i ? 7 : 15, 0.2, 2.5, 5.4, 0.2, C(1)); else k.box(4.2, 5, 0.2, 2.5, 5.2, 0.2, C(0.9)); k.pop(); } k.pop();
  k.box(11, 6 + 5, 7.6, -15, -5, 2, W(0.8)); k.gable(12, 4.6, 8.8, -15, 6, 2, T(0.8)); k.beam([-6, 0, 12], [8, 0.6, 14], 1.2, T(1)); for (let i = 0; i < 5; i++) k.ball(1.5, 9 + i * 1.9, 0.9, 9 + (i % 2) * 1.4, '#8d8063', 1, 0, null, 0.7);
  return k.geometry(4, 0.4);
}
// a farm that burns: the long house without its roof, gables and chimneys still up, black rafters; the barn half down
export function farmGeometry() {
  const k = new Kit(3559, { jit: 0.1 }), W = q => shade('#857a68', k.r(0.62, 1) * q), B = q => shade('#28211c', k.r(0.8, 1.25) * q), R = q => shade('#5f3f34', k.r(0.7, 1.05) * q), DOWN = 14;
  for (const s of [-1, 1]) { for (let i = 0; i < 6; i++) k.box(5.9, (s < 0 ? k.r(8, 11) : k.r(3, 9.6)) + DOWN, 1.8, -22 + i * 5.7, -DOWN, s * 7 - 3, W(0.8)); k.box(2, 10 + DOWN, 14, s * 17.6 - 7.6, -DOWN, -3, W(0.84)); k.tbox(2, 14, 1.8, 2, 9, s * 17.6 - 7.6, 10, -3, W(0.92)); k.box(3.6, 25 + DOWN, 3.4, s * 13 - 7.6, -DOWN, -3, W(0.74)); }
  for (let i = 0; i < 7; i++) { const x = -21 + i * 4.5; k.beam([x, 10, -10], [x + k.r(-0.8, 0.8), 19 * k.r(0.72, 1), -3], 0.85, B(1)); if (i % 3) k.beam([x, 9, 4], [x, 18 * k.r(0.7, 1), -3], 0.85, B(1)); } k.beam([-23, 18.6, -3], [-6, 17.2, -3], 1, B(1.1));
  k.push().at(20, 0, 5).rot(0, 0.5, 0); k.box(17, 8 + DOWN, 1.6, 0, -DOWN, -6, W(0.72)); k.box(1.6, 8 + DOWN, 12, -8, -DOWN, 0, W(0.78)); k.gable(12, 7, 14, -2.4, 8, 0, R(0.8)); for (let i = 0; i < 4; i++) k.beam([5 + i * 1.6, 8 - i * 1.6, -6], [5 + i * 2, 14 - i * 3, 0], 0.7, B(1)); k.box(1.4, 7 + DOWN, 1.4, 8, -DOWN, 6, B(1.4)); k.pop();
  for (let i = 0; i < 12; i++) { const x = k.r(-26, 30), z = k.r(6, 17), a = k.r(0, TAU), l = k.r(4, 9); k.beam([x, 0.3, z], [x + Math.cos(a) * l, k.r(0.6, 2.4), z + Math.sin(a) * l], 0.8, B(1.1)); } for (let i = 0; i < 7; i++) k.beam([-34 + i * 3.4, -2, 17 + (i % 2) * 0.6], [-34 + i * 3.4 + k.r(-1, 1), 4 + k.r(-0.6, 0.8), 17.4], 0.7, B(1.7));
  k.cone(5, 8, 30, 0, -8, '#6d5c36', 9); return k.geometry(5, 0.42);
}
// a camp of the war's: a palisade of sharpened trunks, two watch towers and a gate, a hall inside, tents before it
export function fortGeometry() {
  const k = new Kit(8263, { jit: 0.12 }), T = q => shade('#5d4a37', k.r(0.66, 1.08) * q), H = q => shade('#4c443b', k.r(0.76, 1.08) * q), C = q => shade('#7b7159', k.r(0.76, 1.02) * q), DOWN = 12;
  for (let i = 0; i < 74; i++) { const a = i / 74 * TAU, x = Math.cos(a) * 34, z = Math.sin(a) * 19 - 3; if (Math.abs(a - Math.PI / 2) < 0.16) continue; const h = 10 + k.r(-1.4, 1.6); k.cyl(1.25, 1.1, h + DOWN, x, -DOWN, z, T(1), 5); k.cone(1.15, 2.6, x, h, z, T(1.12), 5); }
  for (const s of [-1, 1]) { const x = s * 9, z = 15; for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.beam([x + a * 4.4, -DOWN, z + b * 4.4], [x + a * 3.4, 25, z + b * 3.4], 1.25, T(0.92)); for (const y of [8, 16]) for (const b of [-1, 1]) k.beam([x - 4, y, z + b * 3.9], [x + 4, y + 6, z + b * 3.7], 0.7, T(0.8)); k.box(10.4, 1, 10.4, x, 24, z, T(1)); for (const [w, d, dx, dz] of [[10.4, 0.7, 0, 5], [10.4, 0.7, 0, -5], [0.7, 10.4, 5, 0], [0.7, 10.4, -5, 0]]) k.box(w, 3.4, d, x + dx, 25, z + dz, T(1.06)); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.beam([x + a * 4.6, 25, z + b * 4.6], [x + a * 4.6, 32, z + b * 4.6], 0.8, T(0.9)); k.pyr(14, 7.4, 14, x, 31.4, z, H(1)); k.beam([x, 38, z], [x, 47, z], 0.5, T(1.2)); k.box(6.6, 3.6, 0.3, x + 3.4, 42.6, z, shade('#5c5348', 1), 0, { rz: -0.12 }); }
  k.beam([-6, 14, 15.6], [6, 14, 15.6], 1.6, T(1)); k.box(30, 10 + DOWN, 13, -3, -DOWN, -6, H(1.1)); k.gable(33, 12, 17, -3, 9.4, -6, H(0.78), 0, null, 1.4); for (const s of [-1, 1]) k.beam([s * 16.6 - 3, 10, -6 + 8.6], [s * 16.6 - 3, 26, -6 - 2], 0.9, T(1.1)); k.box(4, 6, 0.8, -3, 0, 1, '#1d1814');
  for (const [x, z, r] of [[21, -3, 6], [24, 8, 4.6], [-26, 6, 5]]) { k.cone(r, r * 1.6, x, 0, z, C(0.9), 7); k.beam([x, r * 1.5, z], [x, r * 1.9, z], 0.4, T(1)); }
  return k.geometry(6, 0.42);
}
// a covered cart of those who had to leave: hoops and a patched sheet, what they own piled behind it, an ox before it, two who walk beside it
export function cartGeometry() {
  const k = new Kit(1213, { jit: 0.12 }), T = q => shade('#5e4a36', k.r(0.7, 1.1) * q), C = q => shade('#80765f', k.r(0.74, 1) * q), O = q => shade('#4b3a2c', k.r(0.8, 1.1) * q);
  k.box(12, 1.1, 5.4, 0, 3, 0, T(1)); for (const s of [-1, 1]) { k.box(12.4, 2.2, 0.5, 0, 3.8, s * 2.7, T(0.9)); for (const x of [-4.2, 3.9]) { k.push().at(x, 2.5, s * 3.3).rot(Math.PI / 2, 0, 0); k.torus(2.4, 0.34, 0, 0, 0, T(0.7), 12); k.cyl(0.6, 0.6, 0.8, 0, -0.4, 0, T(0.8), 6); for (let i = 0; i < 3; i++) k.box(4.4, 0.3, 0.42, 0, -0.1, 0, T(1), 0, { ry: i * 1.047 }); k.pop(); } }
  for (let i = 0; i < 5; i++) { const x = -4.6 + i * 1.95, r = 3.1 + (i % 2) * 0.16; for (let j = 0; j < 6; j++) { const a = j / 6 * Math.PI, b = (j + 1) / 6 * Math.PI, m = (a + b) / 2; k.box(2, 0.3, 1.86, x, 5.6 + Math.sin(m) * r * 1.25, Math.cos(m) * r, C(1 - 0.24 * Math.cos(m)), 0, { rx: Math.PI / 2 - m }); } }
  k.box(2.4, 2.6, 4, 5.2, 4, 0, T(1.2)); k.cyl(1.1, 1.1, 2.4, 4.4, 4.2, 1.6, T(0.8), 8); k.beam([-6.4, 4, -2], [-8, 9.4, -3], 0.36, T(1.2)); k.beam([6, 3, 0.9], [13.4, 4.6, 0.9], 0.44, T(1)); k.beam([6, 3, -0.9], [13.4, 4.6, -0.9], 0.44, T(1));
  k.tbox(6.4, 2.7, 5.6, 2.3, 3, 13.4, 3.4, 0, O(1)); k.tbox(2, 1.9, 1.5, 1.4, 2.1, 17.4, 4.6, 0, O(0.9)); for (const s of [-1, 1]) { k.beam([17, 6.6, s * 0.7], [17.5, 7.8, s * 2], 0.36, '#b3a88c', 0, 4); for (const x of [11, 15.6]) k.beam([x, 4, s * 0.9], [x + 0.2, -0.3, s * 0.9], 0.8, O(0.8)); }
  for (const [x, z, h, c] of [[8, 5.2, 10.6, '#5a5046'], [-9.4, 2.8, 9.8, '#4d4a4c']]) { for (const e of [-0.6, 0.6]) k.beam([x + e, h * 0.36, z + e * 0.8], [x + e * 2, 0, z + e * 0.8], 0.8, shade(c, 0.6)); k.tbox(2.9, 2.5, 2.3, 2, h * 0.46, x, h * 0.26, z, shade(c, 1)); k.tbox(2.3, 2.1, 0.9, 0.9, 1, x, h * 0.72, z, shade(c, 1.1)); k.ball(0.92, x + 0.3, h * 0.88, z, shade('#6d5442', 0.8), 1); k.cone(1.25, 1.5, x + 0.1, h * 0.88, z, shade(c, 0.8), 7); k.ball(1.5, x - 1.7, h * 0.62, z, shade('#7a6a50', 0.9), 1, 0, null, 1.2); k.beam([x + 1.6, h * 0.5, z + 0.6], [x + 2.6, 0, z + 1.4], 0.3, T(1.2)); }
  return k.geometry(2.4, 0.4);
}
// which model stands for which kind of place; what burns there [along it, how high, across it, how big, how dark the smoke]; its lights at night [along, how high, across, how bright]
export const MODELS = { town: townGeometry, castle: castleGeometry, church: churchGeometry, mill: windmillGeometry, farm: farmGeometry, fort: fortGeometry, carts: cartGeometry };
export const FIRES_OF = { town: [[18, 9, 4, 1, 0.1], [-30, 5, 0, 0.56, 0.5]], fire: [[0, 2, 0, 0.8, 0.35]], farm: [[-8, 6, -3, 0.5, 0.15], [20, 4, 5, 0.3, 0.5]] };
export const LAMPS_OF = { fort: [[-9, 28, 15, 1], [9, 28, 15, 1], [0, 8, 16, 1.3], [-3, 5, 2, 1.1], [21, 3, 4, 0.8]], castle: [[-16, 34, 0, 0.8], [6, 12, 34, 0.7]], mill: [[1.5, 22, 6, 0.7]], church: [[8, 5, 0, 0.8]] };

// ---------------------------------------------------------------- smoke, flames and the glow of fires: one mesh of ribbons that are turned to the camera
// (and what else is seen of a larger war, in the same draw: guns that flash behind the crests, a thread of tracer at night, crows over a ruin by day)
// (DOME: the light of a fire that burns behind a hill, one never sees the fire: brightest on the brow, gone a finger's width over it, and the dark smoke it lights from below)
const CAP = 320, SEG = 14, SMOKE = 0, FLAME = 1, GLOW = 2, FLASH = 3, TRACER = 4, BIRD = 5, DOME = 6;
export function createFarFires(grp) {
  const g = new THREE.InstancedBufferGeometry(), P = [], I = []; for (let i = 0; i <= SEG; i++) P.push(-1, i / SEG, 0, 1, i / SEG, 0); for (let i = 0; i < SEG; i++) { const a = i * 2; I.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setIndex(I);
  const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(CAP * 8), 8), dA = new THREE.InterleavedBufferAttribute(buf, 4, 0), dB = new THREE.InterleavedBufferAttribute(buf, 4, 4); g.setAttribute('fA', dA); g.setAttribute('fB', dB);
  g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }); m.name = 'FarFires'; m.fog = false; m.forceSinglePass = true;
  m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendEquation = THREE.AddEquation; // (a colour already times its alpha: so one draw has smoke that covers and fire that only adds light)
  const A = attribute('fA', 'vec4'), B = attribute('fB', 'vec4'), t = HEARTH.t; // A: the foot (x, y, z), how high; B: how wide, a number of its own, what it is, how dark or bright
  const uvw = varyingProperty('vec4', 'vFfA'), li = varyingProperty('vec4', 'vFfB'), air = varyingProperty('vec3', 'vFfC');
  m.vertexNode = Fn(() => {
    const u = positionGeometry.x, v = positionGeometry.y, H = A.w, wind = AIR.dir, smoke = B.z.lessThan(0.5), sway = sin(v.mul(6.5).sub(t.mul(0.12)).add(B.y.mul(17))).mul(v).mul(B.x).mul(0.32);
    // it goes up hot and straight, then the wind takes it: it leans over more and more and grows as it goes
    const along = H.mul(v.mul(0.22).add(pow(v, 2.1).mul(0.95))).add(sway), way = normalize(vec3(wind.x.mul(v.mul(2).add(0.22)), 1, wind.y.mul(v.mul(2).add(0.22))));
    const C = A.xyz.add(vec3(wind.x.mul(along), H.mul(v.mul(1.18).sub(v.mul(v).mul(0.18))), wind.y.mul(along))).toVar(), e = normalize(V.eye.sub(C)).toVar(), side = normalize(cross(way, e)).toVar(), w = B.x.mul(pow(v, 0.72).mul(0.95).add(0.16)).toVar();
    const flat = A.xyz.add(normalize(V.right).mul(u.mul(B.x))).add(normalize(V.up).mul(v.sub(select(abs(B.z.sub(2)).lessThan(0.5), float(0.5), float(0))).mul(H)));
    const Q = select(smoke, C.add(side.mul(u.mul(w))), flat).toVar(), far = vec3(A.x, Q.y.sub(A.y), A.z);
    // a gun flashes behind a hill, twice, and then not for a while; a thread of tracer climbs, bends over and goes out; a crow sails round, beats its wings a few times and sails on
    const beat = t.mul(B.y.mul(0.12).add(0.2)).add(B.y.mul(37)).toVar(), at_ = fract(beat).toVar(), shot = step(0.4, fract(sin(floor(beat).mul(12.9898).add(B.y.mul(78.2))).mul(43758.5))).mul(exp(at_.mul(-11)).add(exp(at_.sub(0.14).max(0).mul(-15)).mul(step(0.14, at_)).mul(0.8))), a = B.y.mul(TAU * 3).toVar();
    const goes = vec3(cos(a), 0, sin(a)), T = A.xyz.add(goes.mul(v.mul(B.x))).add(vec3(0, v.mul(H).sub(v.mul(v).mul(H).mul(0.4)), 0)).toVar(), eT = V.eye.sub(T).toVar(), thread = T.add(normalize(cross(goes.mul(B.x).add(vec3(0, H.mul(v.mul(-0.8).add(1)), 0)), eT)).mul(u.mul(max(length(eT).mul(0.0011), 0.45))));
    const turn = t.mul(sign(B.x)).mul(B.y.mul(0.1).add(0.2)).add(a), R_ = abs(B.x), q = v.mul(2).sub(1).toVar(), wing = abs(q).toVar(), lies = vec3(sin(turn).negate(), 0, cos(turn)).mul(sign(B.x)), out_ = vec3(cos(turn), 0, sin(turn)), flap = sin(t.mul(B.y.mul(3).add(9)).add(a.mul(5))).mul(smoothstep(-0.1, 0.6, sin(t.mul(0.7).add(a)))).toVar();
    const crow = A.xyz.add(out_.mul(R_)).add(vec3(0, sin(t.mul(0.4).add(a.mul(2))).mul(4).add(B.y.mul(22)), 0)).add(out_.mul(q.mul(H))).add(vec3(0, wing.mul(H).mul(flap.mul(0.6).add(0.16)), 0)).add(lies.mul(u.mul(H).mul(0.34).mul(wing.mul(-0.85).add(1)).sub(wing.mul(wing).mul(H).mul(0.3))));
    Q.assign(select(B.z.greaterThan(3.5).and(B.z.lessThan(5.5)), select(B.z.greaterThan(4.5), crow, thread), Q));
    const low = select(abs(B.z.sub(4.5)).greaterThan(1).and(B.z.greaterThan(2.5)).and(B.x.greaterThan(0)), smoothstep(0.5, 0.3, normalize(V.eye.sub(A.xyz)).y), float(1)); // (looked down on from high up there is no hill before it: a stain on the field)
    uvw.assign(vec4(u, v, select(smoke, w, abs(B.x)), B.y)); li.assign(vec4(dot(side, SUN.dir), dot(e, SUN.dir), B.z, B.w.mul(low).mul(select(B.z.greaterThan(2.5).and(B.z.lessThan(3.5)), shot, float(1))).mul(smoothstep(-70, 10, dot(A.xz.sub(AIR.focus.xy), AIR.focus.zw))))); // (none of it between the eye and what it looks at)
    air.assign(vec3(mistPlain(far).mul(AIR.far).mul(0.5), H, dot(way, SUN.dir))); // (less haze than the land behind it: a dark column before pale country is what tells how far off that is)
    return cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(Q, 1));
  })();
  m.colorNode = Fn(() => {
    const u = uvw.x, v = uvw.y, seed = uvw.w, kind = li.z, look = q => texture(streaks(), q).level(float(0)), out = vec4(0).toVar();
    // smoke: billows that rise; each has a lit and a shaded side, the whole column is round, the fire reddens its foot
    const q = vec2(u.mul(uvw.z), v.mul(air.y).mul(1.35).sub(t.mul(9))).mul(float(250).div(max(air.y, 1))).toVar(), big = q.mul(1 / 300).add(seed.mul(vec2(3.7, 1.9))).toVar(), n = look(big).r.mul(0.5).add(look(q.mul(1 / 120).add(seed.mul(vec2(1.3, 5.1)))).g.mul(0.5)).toVar();
    const lean = vec2(li.x, air.z).mul(1 / 60).toVar(), bump = n.sub(look(big.add(lean)).r.mul(0.5).add(look(q.mul(1 / 120).add(seed.mul(vec2(1.3, 5.1))).add(lean.mul(2))).g.mul(0.5)));
    const edge = float(1).sub(u.abs()).toVar(), body = smoothstep(0, 0.3, edge.mul(1.3).sub(n.oneMinus().mul(v.mul(0.5).add(0.72)))).mul(smoothstep(0, 0.05, v)).mul(smoothstep(1, 0.25, v.add(n.oneMinus().mul(0.5)))).toVar(), round = clamp(u.mul(li.x).add(sqrt(max(u.mul(u).oneMinus(), 0)).mul(li.y)), -1, 1);
    const lit = clamp(round.mul(0.55).add(0.42).add(bump.mul(3.4)), 0, 1.25), dark = mix(float(0.03), float(0.105), v.mul(0.8).add(li.w.mul(0.4))), foot = exp(v.mul(-19)).mul(smoothstep(0.36, 0.8, n).mul(1.05).add(0.02));
    const soot = SUN.col.mul(lit).mul(0.8).add(SUN.air.mul(1.05)).mul(dark).add(vec3(1.9, 0.48, 0.07).mul(foot).mul(HEARTH.on.mul(HEARTH.on).mul(0.2).add(0.04)));
    // flames, and the light of a fire in the air round it
    const f = look(vec2(u.mul(0.32).add(seed), v.mul(0.42).sub(t.mul(0.36)))).g.mul(0.6).add(look(vec2(u.mul(0.7).sub(seed), v.mul(0.8).sub(t.mul(0.62)))).g.mul(0.5)), hot = smoothstep(0.42, 0.95, f.add(v.oneMinus().mul(0.62)).sub(u.abs().mul(0.5)).sub(v.mul(0.32))).mul(smoothstep(1, 0.8, u.abs())).mul(smoothstep(0, 0.2, v.add(f.mul(0.12)).sub(u.mul(u).mul(0.3)))).toVar(); // (its foot is round and ragged)
    const r = vec2(u, v.sub(0.5).mul(2)), halo = pow(max(dot(r, r).oneMinus(), 0), 2.4), live = sin(t.mul(5.1).add(seed.mul(40))).mul(sin(t.mul(3.3).add(seed.mul(23)))).mul(0.12).add(0.95);
    const here = smoothstep(0, 0.02, li.w), night = smoothstep(0.5, 0.95, HEARTH.on).toVar(), run = fract(t.mul(seed.mul(0.05).add(0.1)).add(seed.mul(9))).mul(3.2), dash = smoothstep(0.42, 0.6, fract(v.mul(13).sub(t.mul(5)))).mul(smoothstep(run.sub(0.75), run.sub(0.4), v)).mul(smoothstep(run, run.sub(0.05), v)).mul(smoothstep(1, 0.8, v)).mul(edge);
    const s = vec4(mix(soot, mistCol(vec3(0)), air.x), 1).mul(body.mul(li.w.mul(-0.2).add(0.94))).mul(here), fire = vec4(mix(vec3(1.4, 0.3, 0.04), vec3(1.7, 0.74, 0.16), hot.mul(hot)).mul(hot).mul(night.mul(0.08).add(0.56)), hot.mul(0.7)).mul(air.x.mul(0.5).oneMinus()), glare = halo.mul(live).mul(li.w).mul(HEARTH.on.mul(HEARTH.on)).mul(night.mul(0.4).add(0.45)).toVar(), glow = vec4(vec3(1.0, 0.36, 0.08).mul(glare), min(glare.mul(1.3), 0.5)); // (it takes some of the blue air away: only added to it, it was pink)
    // behind a hill: its light in the smoke that hangs there, brightest at the foot, in billows, no wider than it is; over that the smoke itself, darker than the night behind it
    const m_ = vec2(u.mul(uvw.z), v.mul(air.y).sub(t.mul(1.6))).toVar(), bil = look(m_.mul(1 / 260).add(seed.mul(vec2(5.3, 2.7)))).r.mul(0.5).add(look(m_.mul(1 / 96).add(seed.mul(vec2(2.1, 7.9)))).g.mul(0.5)).toVar(), wide = max(u.mul(u).oneMinus(), 0).toVar(), foot_ = smoothstep(0, 0.12, v.sub(u.mul(u).mul(0.3)).add(0.01)).toVar();
    const shine = foot_.mul(exp(v.mul(bil.mul(-3.4).add(6.6)).negate())).mul(pow(wide, 2)).mul(bil.mul(1.1).add(0.45)).toVar(), pall = foot_.mul(smoothstep(0.16, 0.8, wide.mul(v.oneMinus()).mul(bil.add(0.55)))).toVar();
    const dome = vec4(mix(vec3(0.8, 0.16, 0.03), vec3(1.15, 0.46, 0.1), clamp(shine, 0, 1)).mul(shine).mul(live).mul(li.w).add(mistCol(vec3(0)).mul(0.34).mul(pall).mul(0.5)), clamp(pall.mul(0.5).add(shine.mul(0.75)), 0, 0.86)).mul(night).mul(here).mul(air.x.mul(0.7).oneMinus());
    const flash = vec4(vec3(1.25, 0.78, 0.46).mul(foot_).mul(exp(v.mul(-3.6))).mul(pow(wide, 2.5)).mul(li.w).mul(night.mul(0.85).add(SUN.storm.mul(0.3)).add(0.05)), 0), line = vec4(vec3(2.6, 1.15, 0.4).mul(dash).mul(night).mul(li.w), 0), bird = vec4(mix(vec3(0.016, 0.018, 0.022), mistCol(vec3(0)), air.x.mul(0.8)), 1).mul(night.oneMinus().mul(0.92)).mul(li.w);
    out.assign(select(kind.lessThan(0.5), s, select(kind.lessThan(1.5), fire.mul(here), select(kind.lessThan(2.5), glow, select(kind.lessThan(3.5), flash, select(kind.lessThan(4.5), line, select(kind.lessThan(5.5), bird, dome))))))); return out;
  })();
  const mesh = new THREE.Mesh(g, m); mesh.name = 'FarFires'; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = false; mesh.renderOrder = 3; mesh.visible = false; grp.add(mesh); let n = 0, all_ = [], far = 0;
  const put = (x, y, z, h, w, seed, kind, tone) => { all_.push([far, x, y, z, h, w, seed, kind, tone]); }; // (far: how far off the lane: the furthest is drawn first, or the smoke of a far fire lies over a near one's)
  return {
    begin() { n = 0; all_ = []; },
    // a fire at (x, y, z) with its column; big: 1 a burning town
    fire(x, y, z, big, seed, tone = 0.3) {
      far = Math.abs(z); put(x - 9 * big, y - 2, z - 5 * big, 330 * big, 92 * big, (seed + 0.37) % 1, SMOKE, Math.min(1, tone + 0.35)); put(x, y - 2, z, 270 * big, 62 * big, seed, SMOKE, tone); // (a pale wide column and before it a dark one)
      put(x + 3, y + 1, z + 3, 19 * big, 15 * big, seed, FLAME, 1); put(x, y - 1, z + 2, 84 * big, -40 * big, seed, DOME, 0.36); // (a width below 0: this fire one sees, from high up too)
    },
    smoke(x, y, z, big, seed, tone) { far = Math.abs(z); put(x, y, z, 290 * big, 74 * big, seed, SMOKE, tone); },
    dome(x, y, z, w, h, k, seed) { far = Math.abs(z); put(x, y, z, h, w, seed, DOME, k); },
    lamp(x, y, z, k, seed) { far = Math.abs(z); put(x, y, z, 5.4, 2.6, seed, GLOW, 3.4 * k); put(x, y, z, 30, 15, seed, GLOW, 0.2 * k); }, // (a lit window, a lantern: a small bright heart and its light in the air)
    flash(x, y, z, w, h, k, seed) { far = Math.abs(z); put(x, y, z, h, w, seed, FLASH, k); },
    tracer(x, y, z, w, h, seed) { far = Math.abs(z); put(x, y, z, h, w, seed, TRACER, 1); }, // (w: how far it goes, h: how high)
    bird(x, y, z, r, seed) { far = Math.abs(z) - 60; put(x, y, z, 3.6, r, seed, BIRD, 1); }, // (r: how wide it circles; below 0 the other way round)
    end() { all_.sort((a, b) => b[0] - a[0]); n = Math.min(CAP, all_.length); for (let i = 0; i < n; i++) buf.array.set(all_[i].slice(1), i * 8); all_ = []; g.instanceCount = n; mesh.visible = n > 0; buf.needsUpdate = true; },
    get count() { return n; }
  };
}
