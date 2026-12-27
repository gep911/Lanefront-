// The bombs that fall past the lens (2026-12-27: they were toys of fourteen flat sides in one plain olive). Turned on a lathe with round normals, in a painted skin of their own: a worn yellow band,
// stencilled figures, the weld where nose and tail are joined on, paint knocked off down to primer and steel, soot towards the tail. One model, one picture of 512 x 512, one draw as before.
import * as THREE from 'three/webgpu';
import { texture, uv, vec4 } from 'three/tsl';
import { rigMaterial } from './rig.js';
import { F, P, col } from './kit.js';

const LEN = [-5, 4]; // from the tail's end to the fuse, along +Y (the way it flies)
// its skin: across the picture round the body, up the picture from tail to nose
function skin() {
  const N = 512, cv = document.createElement('canvas'), g = cv.getContext('2d'); cv.width = cv.height = N;
  let sd = 77; const rnd = (a = 0, b = 1) => { sd = (sd * 16807) % 2147483647; return a + (b - a) * (sd / 2147483647); }, up = y => N * (1 - (y - LEN[0]) / (LEN[1] - LEN[0]));
  g.fillStyle = '#5c6345'; g.fillRect(0, 0, N, N);
  for (let i = 0; i < 260; i++) { const x = rnd(0, N), y = rnd(0, N), r = rnd(14, 60), q = g.createRadialGradient(x, y, 0, x, y, r), c = rnd() < 0.5 ? '44,48,32' : rnd() < 0.6 ? '122,124,92' : '96,78,50'; q.addColorStop(0, `rgba(${c},${rnd(0.08, 0.26)})`); q.addColorStop(1, `rgba(${c},0)`); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2); }
  // the band of live rounds, and a thin one behind it
  g.fillStyle = '#c39a2f'; g.fillRect(0, up(1.55), N, up(1.05) - up(1.55)); g.fillStyle = '#a8372a'; g.fillRect(0, up(0.92), N, up(0.8) - up(0.92));
  // what is stencilled on it, along the body on two sides
  g.fillStyle = '#ddd8c4'; for (const at of [0.2, 0.7]) { g.save(); g.translate(N * at, up(-0.15)); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 44px Arial, sans-serif'; g.fillText('500 KG', 0, -20); g.font = '700 25px Arial, sans-serif'; g.fillText('G.P.  LOT 17-A', 0, 20); g.fillStyle = '#5c6345'; for (const x of [-72, -46, -15, 40, 66]) g.fillRect(x, -44, 3.5, 44); g.fillStyle = '#ddd8c4'; g.restore(); }
  // welds round it, a seam along it, rivets
  for (const y of [2.05, 0.72, -1.15, -3.1]) { const Y = up(y); g.fillStyle = 'rgba(18,17,14,0.85)'; g.fillRect(0, Y - 2, N, 4); g.fillStyle = 'rgba(190,188,160,0.5)'; g.fillRect(0, Y - 4, N, 1.6); for (let x = 8; x < N; x += 32) { g.fillStyle = 'rgba(20,18,15,0.6)'; g.beginPath(); g.arc(x + 1, Y + 9, 3.4, 0, 7); g.fill(); g.fillStyle = 'rgba(196,192,166,0.65)'; g.beginPath(); g.arc(x, Y + 8, 2, 0, 7); g.fill(); } }
  g.fillStyle = 'rgba(18,17,14,0.7)'; g.fillRect(N * 0.46, up(0.7), 3, up(-3.1) - up(0.7));
  // paint knocked off: a rim of primer, bare steel within; most of it where it is handled, at the joints and the nose
  for (let i = 0; i < 190; i++) { const y = rnd() < 0.6 ? up([2.05, 0.72, -1.15, 3][(rnd() * 4) | 0] + rnd(-0.3, 0.3)) : rnd(0, N), x = rnd(0, N), r = rnd(1.5, 7) * (rnd() < 0.12 ? 1.8 : 1); for (const [k, c] of [[1.35, '#4a3324'], [1, rnd() < 0.7 ? '#a3a199' : '#7a4a2c']]) { g.fillStyle = c; g.beginPath(); for (let a = 0, s0 = sd; a < 7; a++) { sd = s0 + a * 991; const q = r * k * rnd(0.55, 1.25), A = a / 7 * Math.PI * 2; g.lineTo(x + Math.cos(A) * q * 1.3, y + Math.sin(A) * q); } g.fill(); } }
  g.lineCap = 'round'; for (let i = 0; i < 70; i++) { const x = rnd(0, N), y = rnd(0, N), a = rnd(-0.5, 0.5) + (rnd() < 0.7 ? Math.PI / 2 : 0), L = rnd(12, 70); g.strokeStyle = rnd() < 0.6 ? 'rgba(178,176,160,0.6)' : 'rgba(24,22,18,0.55)'; g.lineWidth = rnd(0.7, 2.2); g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L); g.stroke(); }
  // soot and dust drawn out towards the tail
  for (let i = 0; i < 90; i++) { const x = rnd(0, N), y = rnd(N * 0.3, N * 0.9), L = rnd(40, 190), q = g.createLinearGradient(0, y, 0, y + L), c = rnd() < 0.7 ? '16,14,12' : '140,122,88'; q.addColorStop(0, `rgba(${c},${rnd(0.12, 0.34)})`); q.addColorStop(1, `rgba(${c},0)`); g.fillStyle = q; g.fillRect(x, y, rnd(2, 9), L); }
  { const q = g.createLinearGradient(0, up(-2.2), 0, N); q.addColorStop(0, 'rgba(14,13,11,0)'); q.addColorStop(1, 'rgba(14,13,11,0.55)'); g.fillStyle = q; g.fillRect(0, up(-2.2), N, N); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}
function model() {
  const pos = [], nor = [], uvs = [], C = [], R = [];
  const put = (g0, c, f, flat) => { const g = g0.index ? g0.toNonIndexed() : g0, a = g.attributes, q = col(c); for (let i = 0; i < a.position.count; i++) { const y = a.position.getY(i); pos.push(a.position.getX(i), y, a.position.getZ(i)); nor.push(a.normal.getX(i), a.normal.getY(i), a.normal.getZ(i)); uvs.push(flat ? 0.33 + a.position.getX(i) * 0.05 + a.position.getZ(i) * 0.05 : a.uv.getX(i), (y - LEN[0]) / (LEN[1] - LEN[0])); C.push(q[0], q[1], q[2], f); R.push(0, 0, 0, 0); } };
  const turn = (pts, c, f = F.METAL, seg = 20) => put(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg), c, f);
  turn([[0.44, -4.75], [0.5, -4.1], [0.68, -3.1], [0.95, -2.1], [1.14, -1.35], [1.22, -0.7], [1.23, 0.2], [1.23, 1.1], [1.16, 1.75], [1, 2.35], [0.76, 2.9], [0.42, 3.32]], '#f4f4f4'); // the casing: an ogive, a straight middle, a tail that draws in
  turn([[0, -4.72], [0.44, -4.75]], P.ironD); turn([[0.42, 3.32], [0.36, 3.36], [0.34, 3.6], [0.24, 3.66], [0.2, 3.9], [0, 3.98]], P.brass, F.METAL, 12); // the fuse
  for (const a of [0.785, 2.356]) { const g = new THREE.BoxGeometry(2.84, 1.7, 0.1); g.rotateY(a); g.translate(0, -3.95, 0); put(g, '#c9c9c4', F.METAL, true); } // four fins in a drum
  turn([[1.44, -4.75], [1.5, -4.7], [1.5, -3.35], [1.44, -3.3], [1.38, -3.36], [1.38, -4.69], [1.44, -4.75]], '#d8d8d2');
  for (const y of [-0.45, 0.45]) { const g = new THREE.TorusGeometry(0.26, 0.09, 6, 10); g.rotateY(Math.PI / 2); g.translate(0, y, 1.36); put(g, P.ironD, F.METAL, true); } // the lugs it hung by
  const g = new THREE.BufferGeometry(), set = (k, a, n) => g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(a), n)); set('position', pos, 3); set('normal', nor, 3); set('uv', uvs, 2); set('vcol', C, 4); set('rig', R, 4);
  g.computeBoundingSphere(); g.userData.attrs = ['position', 'normal', 'uv', 'vcol', 'rig']; g.userData.top = 4; g.userData.tris = pos.length / 9; return g;
}
export function bombModel() {
  const m = rigMaterial({ normals: true }), paint = texture(skin(), uv()); m.colorNode = vec4(m.colorNode).mul(vec4(paint.rgb, 1));
  return { geo: model(), mat: m };
}
