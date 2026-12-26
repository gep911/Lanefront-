// Lanefront "next" renderer: where every piece of every ruin is, for the graphics card. breakup.js writes it, rig.js reads it.
//
// A ruin's corners stay as the model has them. Each knows the number of its piece (its rig: 0 0 0 and -16 x (number + 1), a code no building
// has), and the vertex shader moves it by the matrix of that piece: three texels of one texture, the rows of a 3 x 4 matrix as in pose.js,
// from the model straight to the field. So a piece that falls costs the processor twelve numbers a picture, however fine the model is.
//
//   const at = room(n)     a place for n pieces, all of them out of sight; -1: there is none left
//   place(at + i * 3, ...) a piece's matrix; hide(at + i * 3): it is gone
//   leave(at)              the place is free again; none(): all are
//   send()                 once a picture: whatever changed goes to the card
import * as THREE from 'three/webgpu';
import { int, ivec2, vec4, textureLoad } from 'three/tsl';

const W = 1024, H = 12, data = new Float32Array(W * H * 4), tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType); // (4096 pieces: seventy ruins, with all that stood round them)
tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
const taken = []; let dirty = false; // (taken: [first texel, how many], in order)

export function room(n) {
  let at = 0, i = 0; while (i < taken.length && taken[i][0] - at < n * 3) { at = taken[i][0] + taken[i][1]; i++; }
  if (at + n * 3 > W * H) return -1; taken.splice(i, 0, [at, n * 3]); for (let k = 0; k < n; k++) hide(at + k * 3); return at;
}
export function leave(at) { const i = taken.findIndex(t => t[0] === at); if (i >= 0) taken.splice(i, 1); }
export function none() { taken.length = 0; }
export const held = () => taken.reduce((n, t) => n + t[1], 0) / 3; // how many pieces have a place
export function hide(at) { data.fill(0, at * 4, at * 4 + 12); data[at * 4 + 7] = -500; dirty = true; }
export function place(at, a, b, c, x, d, e, f, y, g, h, i, z) { const o = at * 4; data[o] = a; data[o + 1] = b; data[o + 2] = c; data[o + 3] = x; data[o + 4] = d; data[o + 5] = e; data[o + 6] = f; data[o + 7] = y; data[o + 8] = g; data[o + 9] = h; data[o + 10] = i; data[o + 11] = z; dirty = true; }
export function send() { if (dirty) tex.needsUpdate = true; dirty = false; }
export { data as places }; // (for the tests)

// in the material: the rows of a piece's matrix. at: its place, counted from 1; code: rig.w
export function rowsOf(at, code) {
  const i = int(at.add(0.5)).sub(1).add(int(code.div(-16).sub(0.5)).mul(3)).toVar(), row = k => { const n = i.add(k); return textureLoad(tex, ivec2(n.bitAnd(int(W - 1)), n.shiftRight(int(10)))); };
  return [vec4(row(0)).toVar(), vec4(row(1)).toVar(), vec4(row(2)).toVar()];
}
