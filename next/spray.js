// Empires Front 3D view: water thrown into the air (GEP 2026-12-26: "big water columns ... from explosions").
// It is made of soft, see-through cards, each lit like the cloud of froth it stands for: a blast under the surface throws up a few tall
// tongues that run together to one white plume, a crown of thin sheets round it that lean out and tear, froth that surges out along the
// water, drops, and a mist that drifts off with the wind; a wader's legs a dab or two, a ship's bow a sheet of them.
// A card is written once, when it is thrown: from where, how fast, how much the air slows it. The graphics card works out from the clock
// where it is now and how far it is torn to shreds. So the processor has nothing to do from frame to frame but to let go of those that are
// down again. (They were solid lumps once, with shadows on each other: a column of grey pebbles.)
import * as THREE from 'three/webgpu';
import { Fn, abs, attribute, cameraViewMatrix, clamp, dot, exp, float, floor, length, max, mix, mod, positionGeometry, positionView, positionWorld, renderGroup, select, sin, cos, smoothstep, sqrt, texture, uniform, uniformArray, varyingProperty, vec2, vec3, vec4 } from 'three/tsl';
import { behind, fogHere } from './frame.js';
import { lampLight, skyLight } from './light.js';
import { sightAt } from './rig.js';
import { SUN } from './sky.js';
import { waterTex } from './water.js';
import { rng } from './kit.js';

const all = (v, t) => uniform(v, t).setGroup(renderGroup), TAU = 6.28318;
export const G = 118; // how fast what is thrown up comes down again (px/s²)
const T = all(0);
// the froth of each land's water, and what shines through where it is thin
export const WATERS = ['sea', 'human', 'elf', 'dwarf', 'orc'], FROTH = { sea: ['#dfe8ea', '#6fa9ae'], human: ['#d9e4e6', '#6f8573'], elf: ['#d6e6e0', '#5f9a80'], dwarf: ['#d8e1e6', '#6b94a6'], orc: ['#a08e68', '#54401f'] }, MUD = { sea: '#8fa6a8', human: '#4d3b25', elf: '#463f2a', dwarf: '#4a5458', orc: '#432c17' }; // (not white: only where the sun strikes it full does it look so)
const white = uniformArray(WATERS.map(k => new THREE.Color(FROTH[k][0]))), thinC = uniformArray(WATERS.map(k => new THREE.Color(FROTH[k][1]))), mudC = uniformArray(WATERS.map(k => new THREE.Color(MUD[k])));

// ---------------------------------------------------------------- the shapes of thrown water
// Eight on one picture, worked out once: each is painted with thousands of soft dabs, then light is sent through it from the right, from
// the left and from above. r g b: how much of that light still reaches a spot, a: how dense the water is there
const JET = 0, SHEET = 2, PUFF = 4, DROPS = 6, DAB = 7, CELL = 256, COLS = 4, ROWS = 2;
function sprayTexture() {
  const R = rng(3307), C = CELL, W = C * COLS, d = new Uint8Array(W * C * ROWS * 4), D = new Float32Array(C * C), r2 = (a, b) => a + (b - a) * R(), bell = () => (R() + R() + R() - 1.5) / 1.5;
  // one dab: at (x, y), r across, `long` times as long along the way (dx, dy), k: how dense (all 0 .. 1, y up)
  const dab = (x, y, r, k, long = 1, dx = 0, dy = 1) => {
    const X = x * C, Y = y * C, a = Math.max(0.8, r * C), b = a * long, m = Math.max(a, b), i0 = Math.max(1, Math.floor(X - m)), i1 = Math.min(C - 2, Math.ceil(X + m)), j0 = Math.max(1, Math.floor(Y - m)), j1 = Math.min(C - 2, Math.ceil(Y + m));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const px = i + 0.5 - X, py = j + 0.5 - Y, u = (px * dy - py * dx) / a, v = (px * dx + py * dy) / b, q = 1 - u * u - v * v; if (q > 0) D[j * C + i] += k * q * q; }
  };
  // soft noise, -1 .. 1, on a grid that is c across; it runs the sheets and tongues ragged
  const grid = Array.from({ length: 4096 }, () => R() * 2 - 1), G_ = (i, j) => grid[(i & 63) + (j & 63) * 64], noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, p = u * u * (3 - 2 * u), q = v * v * (3 - 2 * v); return (G_(i, j) * (1 - p) + G_(i + 1, j) * p) * (1 - q) + (G_(i, j + 1) * (1 - p) + G_(i + 1, j + 1) * p) * q; };
  const E = new Float32Array(C * C); let nth = 0; const ragged = (far, tall, eat) => { // every spot is fetched from a little way off, and the froth is eaten into in long flakes
    E.set(D); nth += 5.3; for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) {
      const x = i / C + nth, y = j / C, k = far * (0.35 + y), u = i + (noise(x * 9, y * 7 + 5) + noise(x * 23 + 9, y * 15) * 0.6 + noise(x * 51, y * 34 + 3) * 0.35) * k * C, v = j + (noise(x * 8 + 31, y * 6) + noise(x * 21, y * 14 + 17) * 0.6) * k * C * 1.4, i0 = Math.floor(u), j0 = Math.floor(v), p = u - i0, q = v - j0;
      if (i0 < 1 || j0 < 0 || i0 > C - 3 || j0 > C - 3) { D[j * C + i] = 0; continue; } const o = j0 * C + i0, m = (E[o] * (1 - p) + E[o + 1] * p) * (1 - q) + (E[o + C] * (1 - p) + E[o + C + 1] * p) * q;
      D[j * C + i] = m * Math.max(0, 1 + eat * (noise(x * 30 + 3, y * 30 / tall) * 0.9 + noise(x * 62, y * 62 / tall + 7) * 0.8 + noise(x * 13 + 40, y * 13 / tall) * 0.5));
    }
  };
  // a tongue: a thick foot, fingers of different height that run into each other and thin out to threads, drops torn off their tips
  const jet = n => {
    for (let i = 0; i < 520; i++) { const s = Math.pow(R(), 0.85); dab(0.5 + bell() * lerp(0.21, 0.1, s), 0.03 + s * 0.56, r2(0.012, 0.034), 0.3, 3); }
    for (let f = 0; f < n; f++) {
      const u = (f + 0.5) / n * 2 - 1 + r2(-0.2, 0.2), lean = u * 0.26 + r2(-0.07, 0.07), h = (0.95 - Math.abs(u) * 0.45) * r2(0.6, 1), w = r2(0.03, 0.075), x0 = 0.5 + u * 0.09, bend = u * 0.05 + r2(-0.05, 0.05);
      const X = s => x0 + lean * s * h + bend * s * s, way = s => { const q = lean + 2 * bend * s / h, l = Math.hypot(q, 1); return [q / l, 1 / l]; };
      for (let i = 0; i < 190; i++) { const s = Math.pow(R(), 0.8), [dx, dy] = way(s); dab(X(s) + bell() * w * (1.15 - s), 0.03 + s * h, lerp(0.02, 0.0045, Math.pow(s, 0.6)) * r2(0.5, 1.5), lerp(0.4, 0.6, s), lerp(2, 5, s), dx, dy); }
    }
    ragged(0.02, 3.2, 0.75);
    for (let i = 0; i < 230; i++) { const u = bell(), y = r2(0.3, 1) * (0.97 - Math.abs(u) * 0.4); dab(0.5 + u * (0.1 + 0.3 * y), y, r2(0.003, 0.0068) * (1.3 - y * 0.4), 1.2, r2(1, 3.4), u * 0.3, 1); }
  };
  // a sheet of the crown: thin as glass between its ribs, thicker along its torn rim, a finger and a few drops off each scallop
  const sheet = n => {
    const at = (a, s) => [0.5 + Math.sin(a) * (0.34 + s * 0.6), -0.3 + Math.cos(a) * (0.34 + s * 0.6)], ribs = Array.from({ length: n }, (_, i) => ((i + 0.5) / n * 2 - 1) * 0.5 + r2(-0.03, 0.03)), top = ribs.map(a => r2(0.62, 0.95) * (1 - a * a * 0.8));
    const rim = a => { let h = 0, w = 0; ribs.forEach((b, i) => { const q = Math.exp(-((a - b) * (a - b)) / 0.004); h += q * top[i]; w += q; }); return w > 1e-3 ? h / w * (0.72 + 0.28 * Math.min(1, w)) : 0.4; };
    for (let i = 0; i < 1500; i++) { const a = r2(-0.54, 0.54), s = R() * rim(a), [x, y] = at(a, s); if (Math.sin(a * 31 + s * 5) + Math.sin(a * 53 - s * 9) > 1.1 && s > 0.3) continue; dab(x, y, r2(0.008, 0.02), 0.085 + 0.1 * s, 4, Math.sin(a), Math.cos(a)); }
    for (let i = 0; i < 300; i++) { const a = r2(-0.54, 0.54), [x, y] = at(a, rim(a) * r2(0.86, 1.03)); dab(x, y, r2(0.004, 0.013), 0.4, r2(1, 2.4), Math.cos(a) * 0.6, 1); }
    ribs.forEach((b, k) => { const fat = r2(0.5, 1.3); for (let i = 0; i < 80; i++) { const s = R() * (top[k] + 0.2), [x, y] = at(b + bell() * 0.035, s); dab(x, y, lerp(0.013, 0.004, s) * fat, 0.4, 4, Math.sin(b), Math.cos(b)); } });
    ragged(0.02, 2.2, 0.85);
    ribs.forEach((b, k) => { for (let i = 0; i < 26; i++) { const [x, y] = at(b + bell() * 0.13, top[k] * r2(0.8, 1) + Math.pow(R(), 1.6) * 0.5); dab(x, Math.min(0.975, y), r2(0.003, 0.0075), 1.3, r2(1, 2.8), Math.sin(b), Math.cos(b)); } });
  };
  // froth and mist: a soft heap
  const puff = () => { for (let i = 0; i < 46; i++) { const a = R() * TAU, q = 0.25 * Math.sqrt(R()); dab(0.5 + Math.cos(a) * q, 0.5 + Math.sin(a) * q * 0.85, r2(0.09, 0.2), 0.16); } for (let i = 0; i < 230; i++) { const a = R() * TAU, q = 0.34 * Math.sqrt(R()); dab(0.5 + Math.cos(a) * q, 0.5 + Math.sin(a) * q * 0.85, r2(0.02, 0.06), 0.1 * (1.25 - q * 2.4)); } ragged(0.045, 1, 0.2); };
  const drops = () => { for (let i = 0; i < 24; i++) dab(0.5 + bell() * 0.42, 0.5 + bell() * 0.44, r2(0.006, 0.013), 2.4, r2(1.4, 4)); for (let i = 0; i < 70; i++) dab(0.5 + bell() * 0.46, 0.5 + bell() * 0.46, r2(0.0035, 0.006), 1.8, r2(1, 4)); };
  const tuft = () => { for (const [u, h] of [[-0.24, 0.55], [-0.02, 0.8], [0.2, 0.62]]) for (let i = 0; i < 80; i++) { const s = R(); dab(0.5 + u * s * 1.1 + bell() * 0.075 * (1.1 - s), 0.14 + s * h, lerp(0.07, 0.016, s) * r2(0.6, 1.2), 0.4, 1.8, u, 1); } ragged(0.03, 1.6, 0.6); for (let i = 0; i < 22; i++) dab(0.5 + bell() * 0.42, r2(0.3, 0.93), r2(0.007, 0.018), 2, r2(1, 2.4)); };
  const cells = [() => jet(11), () => jet(8), () => sheet(7), () => sheet(5), puff, puff, drops, tuft];
  cells.forEach((draw, v) => {
    D.fill(0); draw(); const soft = v === PUFF || v === PUFF + 1, k0 = soft ? 0.009 : 0.014, ox = (v % COLS) * C, oy = Math.floor(v / COLS) * C, put = (i, j, c, l, g) => { d[((oy + j) * W + ox + i) * 4 + c] = 255 * clamp01((0.16 + 0.84 * l) * (soft ? 0.72 + 0.28 * clamp01(0.5 + g * 0.8) : 0.42 + 0.58 * clamp01(0.5 + g * 0.42))); }, D_ = (i, j) => D[Math.max(0, Math.min(C - 1, j)) * C + Math.max(0, Math.min(C - 1, i))];
    for (let j = 0; j < C; j++) { let a = 0, b = 0; for (let i = C - 1; i >= 0; i--) { put(i, j, 0, Math.exp(-a * k0), D_(i - 2, j) - D_(i + 2, j)); a += D[j * C + i]; } for (let i = 0; i < C; i++) { put(i, j, 1, Math.exp(-b * k0), D_(i + 2, j) - D_(i - 2, j)); b += D[j * C + i]; } }
    for (let i = 0; i < C; i++) { let a = 0; for (let j = C - 1; j >= 0; j--) { put(i, j, 2, Math.exp(-a * k0 * 0.6), D_(i, j - 2) - D_(i, j + 2)); a += D[j * C + i]; d[((oy + j) * W + ox + i) * 4 + 3] = 255 * (1 - Math.exp(-D[j * C + i] * (soft ? 0.8 : 1.25))); } }
  });
  const t = new THREE.DataTexture(d, W, C * ROWS, THREE.RGBAFormat); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 2; t.needsUpdate = true; return t;
}
const lerp = (a, b, t) => a + (b - a) * t, clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;

// lA: where from, when · lB: how fast (vx, vy, vz), how big · lC: which water, a number of its own, how long it flies, how much it swells ·
// lD: how much the air slows it (1/s), how fast it is torn, how long it is drawn out along its way (under 0: it floats, as mist does), how much the wind takes it ·
// lE: which shape, how fast its foot goes for its head (0: it has none, the whole card flies), how high the water stands there, how dense
const NAMES = ['lA', 'lB', 'lC', 'lD', 'lE'], N = 20;
function sprayMaterial() {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }), [A, B, C, D, I] = NAMES.map(k => attribute(k, 'vec4')), q = positionGeometry; m.name = 'spray'; m.fog = false;
  const vQ = varyingProperty('vec4', 'vSpQ'), vK = varyingProperty('vec4', 'vSpK'), vS = varyingProperty('vec4', 'vSpS'), vL = varyingProperty('vec4', 'vSpL');
  const E = cameraViewMatrix, right = vec3(E.element(0).x, E.element(1).x, E.element(2).x), up = vec3(E.element(0).y, E.element(1).y, E.element(2).y), back = vec3(E.element(0).z, E.element(1).z, E.element(2).z);
  m.positionNode = Fn(() => {
    const t = max(T.sub(A.w), 0).toVar(), n = clamp(t.div(C.z), 0, 1).toVar(), c = D.x, e = exp(c.mul(t).negate()).toVar(), gc = float(G).mul(select(D.z.lessThan(0), float(0.034), float(1))).div(c) /* (mist hardly falls) */, on = select(T.greaterThan(A.w), float(1), float(0));
    const at = k => A.xyz.add(vec3(B.x.mul(k), B.y.mul(k).add(gc), B.z.mul(k)).mul(e.oneMinus().div(c))).sub(vec3(0, gc.mul(t), 0));
    const p = at(float(1)).add(vec3(3.2, 0, -1.6).mul(D.w).mul(t)).toVar(), v = vec3(B.x, B.y.add(gc), B.z).mul(e).sub(vec3(0, gc, 0)).toVar();
    const stands = I.y.greaterThan(0), sill = I.z.sub(select(stands, B.w.mul(0.32), float(0))).toVar(), f = at(I.y).toVar(); f.y.assign(max(f.y, sill)); // (a tongue reaches a little under the still water's level: a blast hollows it out there, and the plume hung over a dark hole)
    p.y.assign(select(stands, max(p.y, I.z.add(1)), p.y));
    // a tongue stands from its foot to its head; anything else is a card turned to the eye, its long side along its way
    const w = select(stands, vec2(dot(p.sub(f), right), dot(p.sub(f), up)), vec2(dot(v, right), dot(v, up))).toVar(), l = max(length(w), 0.01).toVar(), a0 = C.y.mul(1.7);
    const y = select(stands, w.div(l), select(I.x.greaterThan(DAB - 0.5), vec2(sin(a0).mul(0.3), 1), mix(vec2(sin(a0), cos(a0)), w.div(l), smoothstep(10, 45, l).mul(clamp(D.z.mul(4), 0, 1))))).toVar(); /* (a tuft stands upright: turned along its way it came down as a white arrow head) */ y.assign(y.div(max(length(y), 0.01))); const x = vec2(y.y, y.x.negate()).toVar();
    const size = B.w.mul(mix(select(I.y.greaterThan(0), float(0.62), float(0.42)), C.w, sqrt(n))).mul(on).toVar(), long = clamp(l.mul(0.012), 0, 1).mul(max(D.z, 0)).add(1);
    const X = right.mul(x.x).add(up.mul(x.y)).toVar(), Y = right.mul(y.x).add(up.mul(y.y)).toVar(), mirror = select(sin(C.y.mul(91)).greaterThan(0), float(1), float(-1));
    vQ.assign(vec4(q.x.mul(2).mul(mirror), q.y.mul(2), I.x, n)); vK.assign(vec4(C.x, D.y, I.w.mul(on), sill)); vS.assign(vec4(dot(SUN.dir, X).mul(mirror), dot(SUN.dir, Y), dot(SUN.dir, back), size));
    vL.assign(vec4(skyLight(vec3(0, 1, 0)).mul(SUN.flash).add(lampLight(p, vec3(0, 1, 0))), mix(float(1), dot(B.xz.div(max(length(B.xz), 1)), SUN.dir.xz).div(max(length(SUN.dir.xz), 0.1)).mul(0.3).add(0.72), smoothstep(2, 7, B.w)))); // (a big one shades itself: the tongues on the side away from the sun are the darker)
    const whole = p.add(X.mul(q.x.mul(2)).mul(size).div(sqrt(long))).add(Y.mul(q.y.mul(2)).mul(size).mul(long)), tongue = mix(f, p, q.y.add(0.5)).add(X.mul(q.x.mul(2)).mul(size)).add(Y.mul(q.y.add(0.35)).mul(size).mul(0.5));
    return select(stands, tongue, whole);
  })();
  const shapes = texture(sprayTexture()), { webs } = waterTex();
  m.colorNode = Fn(() => {
    const p = vQ.xy, cell = floor(vQ.z.add(0.5)), n = vQ.w, f = shapes.sample(vec2(mod(cell, COLS), floor(cell.div(COLS).add(0.001))).add(clamp(p.mul(0.5).add(0.5), 0.012, 0.988)).div(vec2(COLS, ROWS))).toVar();
    // it goes to shreds: where it is thin first, the thick middle of it last; and it runs out where it meets the water or stands before something
    // (what eats into it are long flakes that run up it; they give the froth its grain as well)
    const own = vQ.z.mul(0.37).add(vL.w.mul(3.1)), flake = texture(webs, vec2(p.x.mul(0.33).add(own), p.y.mul(0.15).sub(n.mul(0.16)).add(own.mul(1.7)))).b.sub(0.5).mul(2.1).toVar();
    const torn = vK.y.mul(n.mul(sqrt(n))).mul(1.05).toVar(); flake.addAssign(texture(webs, vec2(p.x.mul(1.05).sub(own.mul(2.3)), p.y.mul(0.4).sub(n.mul(0.35)).add(own))).b.sub(0.5).mul(1.6).mul(smoothstep(0.06, 0.4, torn))); // (the older, the finer the shreds: with the long flakes alone an old plume stood there like wax)
    const left = f.a.mul(smoothstep(torn, torn.mul(0.3).add(torn).add(0.22), f.a.add(0.02).sub(flake.mul(smoothstep(0.02, 0.4, torn).mul(0.75).add(0.12))))).toVar();
    const near = clamp(behind().add(positionView.z).div(clamp(vS.w.mul(0.6), 0.5, 5)), 0, 1), foot = smoothstep(-0.3, clamp(vS.w.mul(0.4), 0.8, 6), positionWorld.y.sub(vK.w)), there = clamp(left.mul(vK.z), 0, 1).mul(smoothstep(1, 0.72, n)).mul(near).mul(foot).mul(smoothstep(10, 40, positionView.z.negate())).mul(sightAt(positionWorld)); // (nor does it white out the eye it flies past)
    // the sun: on the side it comes from, from above, on the face that is turned to the eye; from behind it shines through where the water is thin
    const s = vS, sum = max(abs(s.x).add(abs(s.y)).add(abs(s.z)), 0.2), k = vK.x.add(0.5).toInt(), thin = exp(left.mul(-1.9));
    const got = f.r.mul(max(s.x, 0)).add(f.g.mul(max(s.x.negate(), 0))).add(f.b.mul(max(s.y, 0))).add(f.b.oneMinus().mul(max(s.y.negate(), 0)).mul(0.35)).add(f.b.mul(0.35).add(0.6).mul(max(s.z, 0))).add(thin.mul(1.7).mul(max(s.z.negate(), 0))).div(sum);
    const sun = SUN.col.mul(SUN.flash).mul(SUN.storm.mul(0.45).oneMinus()).mul(got.mul(got).mul(0.95).add(got.mul(0.4)).add(0.02)).mul(max(SUN.dir.y, 0.25).add(0.35).min(1)).mul(vL.w), sky = vL.xyz.mul(f.b.mul(0.72).add(0.26)).mul(vec3(0.86, 0.96, 1.1)); // (the side away from the sun has only the sky's light, and between the tongues hardly that)
    // a shell in a pond throws up its bed as well: the foot of the plume is mud, dark streaks of it run up between the tongues (each card has its own share), and only its crest is clean froth. At sea there is hardly any
    const high = positionWorld.y.sub(vK.w).toVar(), streak = smoothstep(0.35, 0.75, texture(webs, vec2(p.x.mul(0.62).add(own.mul(1.3)), p.y.mul(0.11).add(own))).b.add(sin(vL.w.mul(37).add(vQ.z.mul(2.1))).mul(0.12)));
    const earth = clamp(smoothstep(24, 1, high).mul(0.62).add(streak.mul(smoothstep(62, 12, high)).mul(0.66)), 0, 0.9).mul(select(k.equal(0), float(0.3), float(1))), look = mix(mix(thinC.element(k), white.element(k), smoothstep(0.03, 0.5, left)), mudC.element(k), earth).toVar();
    const light = sun.add(sky).toVar(), much = max(light.r, max(light.g, light.b)).toVar(); light.mulAssign(float(1.12).div(much.mul(0.5).add(1))); // (never burnt out: by a low sun and beside a fire it was a white hole in the picture)
    return vec4(fogHere(look.mul(light).mul(flake.mul(0.2).add(1))).rgb, there);
  })();
  return m;
}

export function createSpray(scene, o = {}) {
  const cap = 2400, buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * N), N), a = buf.array, end = new Float32Array(cap), rip = o.rip, rnd = (x, y) => x + Math.random() * (y - x); buf.setUsage(THREE.StreamDrawUsage);
  const g = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(1, 1); g.setAttribute('position', quad.attributes.position); g.setIndex(quad.index); NAMES.forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(buf, 4, i * 4)));
  g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const mesh = new THREE.Mesh(g, sprayMaterial()); mesh.name = 'spray'; mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 4.5; scene.add(mesh);
  let n = 0, clock = 0, dirty = false;
  // when something thrown up at vy from h over the water is down again, the air slowing it (c)
  const down = (vy, h, c) => { const gc = G / c, y = t => h + (vy + gc) * (1 - Math.exp(-c * t)) / c - gc * t; let lo = Math.max(0, vy / G * 0.5), hi = 0.2; while (y(hi) > 0 && hi < 30) hi *= 1.6; for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (y(m) > 0) lo = m; else hi = m; } return hi; };
  const S = {
    get clock() { return clock; }, get count() { return n; }, share: 1, // (share: how much of it the graphics level wants)
    // one card, thrown from (x, y, z) at (vx, vy, vz); w: which water (WATERS); level: how high the water stands there. e: { c: how much the air
    // slows it, tear: how fast it goes to shreds, long: drawn out along its way, grow, wait, life: at most so long, cell: which shape, foot: see
    // lE, thick: how dense, wind }
    lump(x, y, z, vx, vy, vz, size, w, level, e = {}) {
      if (n >= cap) return; const c = e.c || 0.35, wait = e.wait || 0, k = n * N, small = e.cell == null, cell = !small ? e.cell : vy < 8 || Math.random() < 0.62 ? DROPS : Math.random() < 0.55 ? PUFF : DAB, t = Math.min(cell === DAB ? 0.42 : cell === PUFF ? 0.6 : 99, e.life || 99, down(vy, Math.max(0, y - level) + size * 0.25, c));
      a[k] = x; a[k + 1] = y; a[k + 2] = z; a[k + 3] = clock + wait; a[k + 4] = vx; a[k + 5] = vy; a[k + 6] = vz; a[k + 7] = size * (cell === DROPS && small ? 2.4 : small ? 1.7 : 1); a[k + 8] = w; a[k + 9] = Math.random() * 20; a[k + 10] = t; a[k + 11] = e.grow || 1.2;
      a[k + 12] = c; a[k + 13] = e.tear ?? 0.9; a[k + 14] = e.long ?? 0.8; a[k + 15] = e.wind || 0; a[k + 16] = cell; a[k + 17] = e.foot || 0; a[k + 18] = level; a[k + 19] = e.thick ?? (cell === DROPS ? 1 : 0.7);
      end[n++] = clock + wait + t; dirty = true;
    },
    // a patch of mist, size across at its end, thick: 0 .. 1; it sinks a little and drifts off with the wind
    mist(x, y, z, vx, vy, vz, size, life, thick, w, wait = 0) { S.lump(x, y, z, vx, vy, vz, size * 1.35, w, y - 400, { c: 0.9, tear: 0.55, long: -1, grow: 1, wait, life, cell: PUFF + (Math.random() < 0.5 ? 1 : 0), thick: thick * 1.5, wind: 1.4 }); },
    // a blast of size k (1: a shell) in the water at (x, y, z), y the water's surface
    column(x, y, z, k, w = 0) {
      const H = 38 * Math.pow(k, 0.6), V = Math.sqrt(2 * G * H) * 1.08, s = Math.pow(k, 0.55), lx = rnd(-0.07, 0.07), lz = rnd(-0.07, 0.07), room = Math.max(0.4, 1 - n / cap) * (0.55 + 0.45 * S.share), more = Math.pow(k, 0.2) * room; // (room: where many stand already, or on a slow card, one has fewer cards)
      const L = (dir, up, out, r, size, e) => S.lump(x + Math.cos(dir) * r, y + 0.3, z + Math.sin(dir) * r, Math.cos(dir) * out + lx * up, up, Math.sin(dir) * out + lz * up, size, w, y, e), one = c => c + (Math.random() < 0.5 ? 1 : 0), turn = Math.random() * TAU;
      // the froth that surges out along the water, under all the rest
      for (let i = 0, m = Math.round(11 * more); i < m; i++) L(turn + (i + rnd(-0.3, 0.3)) / m * TAU, V * rnd(0.02, 0.09), V * rnd(0.26, 0.44), s * 3, s * rnd(6, 9), { c: 1.9, tear: 0.8, grow: 1.7, long: -1, life: rnd(0.9, 1.5), cell: one(PUFF), thick: 0.9, wind: 0.6 });
      for (let i = 0, m = Math.round(4 * more); i < m; i++) S.mist(x + rnd(-4, 4) * s, y + s * 1.6, z + rnd(-4, 4) * s, 0, rnd(0, 4), 0, s * rnd(8, 11), rnd(1.4, 2.2), 0.65, w, rnd(0, 0.08)); // (and hides where the plume stands on it)
      // the plume: tongues of different height that lean a little apart
      for (let i = 0, m = Math.round(9 * more); i < m; i++) { const f = i / Math.max(1, m - 1); L(turn + i * 2.4, V * lerp(0.56, 1, f) * rnd(0.94, 1.05), V * lerp(0.17, 0.03, f) * rnd(0.7, 1.2), s * lerp(2.6, 0.6, f), s * lerp(8, 10.5, f) * rnd(0.9, 1.15), { c: 0.3, tear: 1.12, wait: rnd(0, 0.05), grow: 1.3, cell: one(JET), foot: lerp(0.12, 0.04, f), thick: 1 }); }
      // the crown: thin sheets that lean out and tear, gone in under a second
      for (let i = 0, m = Math.round(9 * more); i < m; i++) L(turn + 0.4 + (i + rnd(-0.25, 0.25)) / m * TAU, V * rnd(0.36, 0.5), V * rnd(0.24, 0.34), s * 3.4, s * rnd(6.5, 9), { c: 0.6, tear: 1.25, grow: 1.7, life: rnd(0.7, 0.95), cell: one(SHEET), foot: rnd(0.2, 0.3), thick: 0.85 });
      // drops, a good many on one card
      for (let i = 0, m = Math.round(9 * more); i < m; i++) { const f = Math.random(); L(Math.random() * TAU, V * lerp(0.5, 1.12, f), V * rnd(0.06, 0.34) * (1.15 - f * 0.7), s * 2, s ** 0.7 * rnd(4.5, 7.5), { c: rnd(0.35, 0.7), tear: 0.25, wait: rnd(0, 0.08), grow: 1.9, long: 0.7, cell: DROPS, thick: 1 }); }
      // and a mist that hangs where it stood
      for (let i = 0, m = Math.round(7 * more); i < m; i++) { const f = (i + Math.random()) / m, h = H * (0.06 + 0.5 * f); S.mist(x + lx * h + rnd(-3, 3) * s, y + h, z + lz * h + rnd(-3, 3) * s, rnd(-4, 4), rnd(2, 9) * (1 - f), rnd(-4, 4), s * rnd(12, 18) * (1.25 - 0.4 * f), rnd(1.4, 2.6), 0.22, w, 0.15 + 0.4 * f); }
    },
    update(dt) {
      clock += dt; T.value = clock;
      for (let i = n - 1; i >= 0; i--) if (end[i] <= clock) {
        const k = i * N; if (rip && a[k + 16] >= DROPS && a[k + 7] > 1.2) { // (where it comes down it makes a ring, or on land a wet spot)
          const c = a[k + 12], t = a[k + 10], f = (1 - Math.exp(-c * t)) / c, s = Math.min(4, a[k + 7] * 0.6), x = a[k] + a[k + 4] * f, z = a[k + 2] + a[k + 6] * f, b = 2 + s * 1.9;
          if (o.dry && o.dry(x, z)) { rip.wake(x, z, b, 0, 2); rip.put(x, z, b, b, 0, 0, 0, 0.4, 0, 0, a[k + 9]); } else rip.put(x, z, b, b, 0, -8 * s, 0.13, 0.02);
        }
        n--; if (i !== n) { a.copyWithin(k, n * N, (n + 1) * N); end[i] = end[n]; } dirty = true;
      }
      g.instanceCount = n; mesh.visible = n > 0; if (dirty && n) { buf.clearUpdateRanges(); buf.addUpdateRange(0, n * N); buf.needsUpdate = true; } dirty = false;
    },
    clear() { n = 0; g.instanceCount = 0; mesh.visible = false; }
  };
  return S;
}
