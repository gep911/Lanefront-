// Lanefront "next" renderer: a body of its own for each copy.
//
// skins.js shows soldiers and beasts from frames made beforehand. A copy with a pose of its own has one matrix more for each of its
// parts (parts.js: pelvis, chest, head, thighs ...), which moves that part from where the clip has it to where it is to be. All of
// them lie in one texture, sent to the card once a picture; a copy carries only the number of its first texel (Pool.put's 17th
// value, 0: none, and then the shader skips all this). In the vertex shader:
//   clip (bones) -> the race's hunch -> the copy's own parts -> build (height, width) -> roll -> yaw -> place
// A part's matrix is three texels, the rows of a 3 x 4 matrix in the model's metres (+z ahead, +y up, +x its left): the point p goes to
// (r0 . (p, 1), r1 . (p, 1), r2 . (p, 1)). No move at all is 1 0 0 0 | 0 1 0 0 | 0 0 1 0.
//
//   beginPoses()          once a picture before anyone is drawn: the places of the last picture are free again
//   const a = place(n)    n parts for this picture: write them at POSE.data[a * 4 ...], 12 numbers a part; give ref(a) to Pool.put
//   const a = hold()      a place for up to MAXPARTS parts that stays until letGo(a): written once, it needs nothing more (a body
//                         on the ground). Call held() after writing into one
//   flushPoses()          once a picture after everyone is drawn: sends what changed
// POSE.data may be a new, longer array after a place() or a hold(): read it from POSE each time.
import * as THREE from 'three/webgpu';
import { float, int, ivec2, vec3, vec4, dot, textureLoad } from 'three/tsl';
import { MAXPARTS } from './parts.js';

const W = 1024, KEPT = MAXPARTS * 3, KEPT_ROWS = 12; // the first rows hold the places that stay: 170 of them, then more in the rows after
export const POSE = { data: null, tex: null, used: 0, kept: 0, dirty: false };
const free = []; let rows = 0, top = 0, end = 0; // (top: the next free texel of this picture; end: where the places that stay stop)
function grow(texels) {
  const need = Math.ceil(texels / W); if (need <= rows) return;
  let h = Math.max(rows, 16); while (h < need) h *= 2;
  const d = new Float32Array(W * h * 4); if (POSE.data) d.set(POSE.data);
  rows = h; POSE.data = d; POSE.dirty = true;
}
grow(KEPT_ROWS * W + 1); end = KEPT_ROWS * W; top = end;
for (let i = Math.floor(end / KEPT) - 1; i >= 0; i--) free.push(i * KEPT);
const tex = POSE.tex = new THREE.DataTexture(POSE.data, W, rows, THREE.RGBAFormat, THREE.FloatType);
tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;

export const ref = (a) => a + 1;
export function beginPoses() { top = end; POSE.used = 0; }
export function place(n) { const a = top; top += n * 3; POSE.used++; POSE.dirty = true; if (top > rows * W) grow(top); return a; }
export function hold() { if (!free.length) return -1; POSE.kept++; return free.pop(); } // (-1: all taken: draw it without)
export function letGo(a) { if (a >= 0 && a < end) { free.push(a); POSE.kept--; } }
export const held = () => { POSE.dirty = true; };
export function flushPoses() {
  if (!POSE.dirty) return;
  if (tex.image.data !== POSE.data) { tex.image = { data: POSE.data, width: W, height: rows }; tex.dispose(); }
  tex.needsUpdate = true; POSE.dirty = false;
}
// writes the matrix that turns by R (3 x 3, rows) about the point p and puts that point at q
export function setPart(d, a, i, R, p, q) {
  let o = (a + i * 3) * 4;
  for (let r = 0; r < 9; r += 3) { d[o++] = R[r]; d[o++] = R[r + 1]; d[o++] = R[r + 2]; d[o++] = q[r / 3] - R[r] * p[0] - R[r + 1] * p[1] - R[r + 2] * p[2]; }
}
export function setNone(d, a, i) { const o = (a + i * 3) * 4; d.fill(0, o, o + 12); d[o] = d[o + 5] = d[o + 10] = 1; }

// ---------------------------------------------------------------- in the material
// the point p (w 1) or the direction p (w 0) moved by the one part whose first texel is `at`
export const partOf = (at, p, w) => { const row = (i) => textureLoad(tex, ivec2(i.bitAnd(int(W - 1)), i.shiftRight(int(10)))), v = vec4(p, w); return vec3(dot(row(at), v), dot(row(at.add(1)), v), dot(row(at.add(2)), v)); };
// at: the copy's number (iE.x, over 0), part: the parts of a vertex's four bones, w: their weights, p, n: the point and its normal, both
// moved in place
export function posed(at, part, w, p, n) {
  const base = int(at.add(0.5)).sub(1).toVar(), r0 = vec4(0).toVar(), r1 = vec4(0).toVar(), r2 = vec4(0).toVar();
  const row = (i) => textureLoad(tex, ivec2(i.bitAnd(int(W - 1)), i.shiftRight(int(10))));
  let sum = float(0);
  for (const c of ['x', 'y', 'z', 'w']) {
    const i = base.add(int(part[c].add(0.5)).mul(3)).toVar();
    r0.addAssign(row(i).mul(w[c])); r1.addAssign(row(i.add(1)).mul(w[c])); r2.addAssign(row(i.add(2)).mul(w[c])); sum = sum.add(w[c]);
  }
  const q = vec4(p, 1).toVar(); // (the weights are bytes: they come to 1 within a hair)
  n.assign(vec3(dot(r0.xyz, n), dot(r1.xyz, n), dot(r2.xyz, n)));
  p.assign(vec3(dot(r0, q), dot(r1, q), dot(r2, q)).div(sum));
}
