// Lanefront "next" renderer: the neutral ground's models (trees, houses at each stage of damage, boulders, crags,
// pond plants, yard props; farms, villages and ruins: farmland.js), built from the same low-poly kit and swatches as the units and buildings, so a Medieval village,
// a Gunpowder fort and a Techgothic cloister stand in one world.
import * as THREE from 'three/webgpu';
import { Kit, M, F, P, mixc, shade, rng } from './kit.js';
import { Block, chunk, pebble, turnBy, trianglesOf } from './stone.js';

const PI = Math.PI;

// ---------------------------------------------------------------- trees (3 kinds x 3 variants; +X is the way a tree falls)
// Each tree is a trunk and a crown that sways (M.SWAY: more the higher up). Sim TREE_R is 14 px: crowns are ~11-15 across.
const LEAF = [P.leaf, P.leafL, P.leafD, '#6c9440', '#557f35'], PINE = [P.pine, P.pineD, '#46784a', '#355f3a'];
export function treeGeometry(kind, v, opt = {}) {
  const k = new Kit(1000 + v * 31 + kind.length * 7, { jit: 0.09 }), R = () => k.r();
  const burnt = opt.burnt;
  const bark = burnt ? '#2a2420' : P.bark;
  if (kind === 'stump') { k.cyl(1.6, 1.3, 2.2, 0, 0, 0, P.barkL, 7); k.cyl(1.25, 1.25, 0.3, 0, 2.2, 0, '#c9a46e', 7); return k.geometry(); }
  if (kind === 'log') { // a felled or burnt-out trunk lying along +X
    k.cyl(1.4, 0.8, 22 + v * 3, 0, 1.2, 0, burnt ? '#2b2521' : P.bark, 6, 0, { rz: -PI / 2 });
    k.cyl(1.7, 1.3, 2, 0, 0, 0, burnt ? '#231e1b' : P.barkL, 6);
    if (burnt) for (let i = 0; i < 4; i++) k.box(1.2, 0.6, 0.9, 4 + i * 4, 2.4, R() - 0.5, '#3a2f29');
    return k.geometry();
  }
  k.part(M.SWAY, 0, 0, 0);
  if (kind === 'pine') {
    const h = 6 + v * 1.2, tiers = 4;
    k.cyl(1.2, 0.7, h + 6, 0, 0, 0, bark, 6);
    if (!burnt) for (let i = 0; i < tiers; i++) {
      const r = 7.4 - i * 1.55 + R() * 0.6, y = h - 1 + i * 4.6, c = PINE[(v + i) % PINE.length];
      k.cone(r, 8.2 - i * 0.6, R() - 0.5, y, R() - 0.5, c, 7, 0, { ry: R() * 3 });
    } else for (let i = 0; i < 5; i++) k.beam([0, h + i * 3, 0], [(R() - 0.5) * 9, h + i * 3 + 2, (R() - 0.5) * 9], 0.5, '#2a2320');
  } else if (kind === 'old') { // a big old elm: thick, forked, wide crown
    k.cyl(2.6, 1.6, 9, 0, 0, 0, bark, 7);
    k.beam([0, 8, 0], [-4, 15, 2], 1.6, bark); k.beam([0, 8, 0], [4.5, 16, -1.5], 1.5, bark);
    if (!burnt) {
      const C = [[-4.5, 17, 2, 6.5], [4.5, 18, -2, 7], [0, 21, 0, 7.5], [1, 16, 4.5, 5.5], [-2, 15.5, -4.5, 5.4]];
      C.forEach(([x, y, z, r], i) => k.ball(r * (0.9 + R() * 0.2), x, y, z, mixc(LEAF[(v + i) % 5], P.leafD, 0.25), 0, 0, null, 0.8));
    } else { k.beam([-4, 15, 2], [-7, 19, 4], 0.8, '#2a2320'); k.beam([4.5, 16, -1.5], [8, 20, -3], 0.8, '#2a2320'); }
  } else { // a broadleaf: trunk, a branch or two, a cluster of balls for a crown
    const h = 7 + v;
    k.cyl(1.5, 1.0, h + 2, 0, 0, 0, bark, 6);
    k.beam([0, h - 1, 0], [2.5, h + 3, 1.5], 0.8, bark);
    if (!burnt) {
      const n = 4 + (v % 2);
      for (let i = 0; i < n; i++) {
        const a = i / n * PI * 2 + v, r = 4.4 + R() * 1.6, d = i === 0 ? 0 : 3.6;
        k.ball(r, Math.cos(a) * d, h + 4 + (i === 0 ? 3 : R() * 2), Math.sin(a) * d, LEAF[(v * 2 + i) % LEAF.length], 0, 0, null, 0.85);
      }
    } else for (let i = 0; i < 4; i++) { const a = i * 1.7; k.beam([0, h, 0], [Math.cos(a) * 6, h + 4, Math.sin(a) * 6], 0.5, '#2a2320'); }
  }
  return k.geometry(4, 0.3);
}

// ---------------------------------------------------------------- houses
// w along local x, d along z, at four stages: 0 whole, 1 damaged (holes, a sagging roof), 2 wrecked (walls broken, roof
// fallen in), 3 rubble. Roofs: 0 thatch, 1 clay tile, 2 slate.
export const HOUSE = {
  cottage: { h: 12, pitch: 0.66, wall: P.plaster, beam: '#4b3526', sill: '#9c927f', timber: true },
  farmhouse: { h: 13, pitch: 0.6, wall: '#e3d6b6', beam: '#583c29', sill: '#968b78', timber: true, chimney: true },
  barn: { h: 15, pitch: 0.74, wall: '#8c4a33', beam: '#4a2c1c', sill: '#7d7466', planks: true },
  townhouse: { h: 20, pitch: 0.8, wall: '#cdbf9f', beam: '#6e6455', sill: '#8d8371', stone: true, chimney: true }
};
export const ROOFS = [[P.thatch, P.thatchD], [P.roof, P.roofD], [P.slate, P.slateD]];
const SHUT = ['#5b7a4d', '#7a3b2e', '#3f5d7a', '#6b5a3a'];
// the other races' houses are models (world.js); their rubble is of the same stuff: log and hide, white stone and green tiles, dark stone under snow
const RUBBLE = { orc: { wall: '#5b4330', beam: '#3a2a1f', sill: '#857f76', roof: '#77593a' }, elf: { wall: '#c4c2be', beam: '#94793c', sill: '#99968f', roof: '#3d6a5a' }, dwarf: { wall: '#4f5a68', beam: '#40312a', sill: '#8b8f94', roof: '#aebfce' } };
// returns the house's Kit geometry and a few spots on it where fire shows (local); land: whose house the rubble (stage 3) was, if not the humans'
export function houseGeometry(h, stage, foot = 1.5, land = null) {
  const own = RUBBLE[land], st = Object.assign({}, HOUSE[h.style] || HOUSE.cottage, own), rf = own ? [own.roof, own.roof] : ROOFS[h.roof % 3], R0 = rng(h.id * 7919 + 17), Rs = rng(h.id * 104729 + stage * 977 + 5);
  const k = new Kit(h.id * 31 + stage, { jit: 0.05 });
  const w = h.w, d = h.d, W2 = w / 2, D2 = d / 2, hw = st.h, hr = D2 * st.pitch * 1.25;
  const front = R0() < 0.5 ? 1 : -1, shutter = SHUT[Math.floor(R0() * 4)], fire = [];
  const ruin = stage === 3, broken = stage >= 2;
  if (!ruin) k.box(w + 0.8, 11.6 + foot, d + 0.8, 0, -foot - 9, 0, st.sill); // plinth down into the slope (and past it: craters dig there)
  if (ruin) { // what is left of it: a low mound of dust and mortar, great broken pieces of wall lying in it, the stumps of two corners, roof beams across each
    // other, tiles that slid down in a drift, and stones from the size of a chest down to a fist, thrown out all round. No two alike, all half sunk
    // (they reach deep: craters dig the ground away round them)
    const put = (B, c) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(trianglesOf([B]), 3)); k.add(g, c, 0, null, 0.05); }, pick = l => l[Math.floor(Rs() * l.length)], rr = (a, b) => a + Rs() * (b - a);
    const dusty = own ? mixc(st.sill, st.wall, 0.4) : '#8a7a62', high = Math.min(5.2, 1.6 + Math.min(w, d) * 0.12), pn = [Rs() * 6, Rs() * 6, Rs() * 6];
    const heap = (x, z) => { const u = x / (W2 * 1.13), v = z / (D2 * 1.15), q = Math.pow(Math.pow(Math.abs(u), 2.2) + Math.pow(Math.abs(v), 2.2), 1 / 2.2) * (1 + 0.15 * Math.sin(Math.atan2(v, u) * 3 + pn[0]) + 0.1 * Math.sin(Math.atan2(v, u) * 7 + pn[1])); return q > 1.25 ? -1.4 : (1 - q * q * 0.86) * high * (0.72 + 0.28 * Math.sin(x * 0.42 + pn[2]) * Math.cos(z * 0.47 + pn[0])) - 0.5; };
    // the mound itself
    const nx = Math.max(6, Math.round(w / 2.6)), nz = Math.max(5, Math.round(d / 2.6)), ex = W2 * 1.42, ez = D2 * 1.44, V = []; for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const x = (i / nx - 0.5) * 2 * ex + (i % nx ? rr(-0.5, 0.5) : 0), z = (j / nz - 0.5) * 2 * ez + (j % nz ? rr(-0.5, 0.5) : 0); V.push([x, i % nx && j % nz ? heap(x, z) + rr(-0.35, 0.35) : -foot - 4, z]); }
    const T = []; for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = V[j * (nx + 1) + i], b = V[j * (nx + 1) + i + 1], c = V[(j + 1) * (nx + 1) + i], e = V[(j + 1) * (nx + 1) + i + 1]; if ((i + j) % 2) T.push(...a, ...c, ...b, ...b, ...c, ...e); else T.push(...a, ...c, ...e, ...a, ...e, ...b); }
    { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(T, 3)); k.add(g, shade(dusty, 0.78), 0, null, 0.1); }
    const tone = [st.wall, shade(st.wall, 0.8), mixc(st.wall, '#8a7a62', 0.5), st.sill, shade(st.sill, 0.78), '#6b6157', '#857a69'], lie = (B, x, z, up, tilt) => { B.turn(turnBy(Rs() * 6.283, tilt, Rs() * 6.283)).move(x, heap(x, z) + up, z); return B; };
    // a piece of wall, a hand thick: broken off crookedly on every side
    const slab = (l, h, t) => { const B = new Block(-l / 2, -h / 2, -t / 2, l / 2, h / 2, t / 2); B.F[0].tag = 0; for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283 + rr(-0.5, 0.5), n = [Math.cos(a), Math.sin(a), rr(-0.25, 0.25)], q = Math.hypot(...n); B.cut(n[0] / q, n[1] / q, n[2] / q, B.reach(n[0] / q, n[1] / q, n[2] / q) - rr(0.08, 0.3) * Math.min(l, h)); } return B; };
    for (let i = 0, n = 4 + Math.round(w * d / 130); i < n; i++) { const x = rr(-0.8, 0.8) * W2, z = rr(-0.8, 0.8) * D2, B = slab(rr(3.4, 7.4), rr(3, 5.2), rr(0.9, 1.4)); B.turn([1, 0, 0, 0, Math.cos(1.57), -Math.sin(1.57), 0, Math.sin(1.57), Math.cos(1.57)]); put(lie(B, x, z, rr(0.1, 0.7), rr(0.12, 0.62)), i % 4 === 3 ? mixc(st.wall, dusty, 0.6) : shade(st.wall, rr(0.62, 1.12))); }
    for (const [sx, sz] of [[-1, -1], [1, 1], [1, -1], [-1, 1]].sort(() => Rs() - 0.5).slice(0, 2)) for (let i = 0, t = rr(6, 10); i < 5; i++) { // the stump of a corner: its courses stepped down along both walls
      const along = (i + 1 >> 1) * 1.9, side = i % 2, x = sx * (W2 - 0.8 - (side ? along : 0)), z = sz * (D2 - 0.8 - (side ? 0 : along)), h = Math.max(1.6, t - along * rr(0.9, 1.7)), B = new Block(-1.1, -2.4 - foot, -0.95, 1.1, h, 0.95); B.F[0].tag = 0; B.chip(rr(0, 6.283), 0.9, rr(0.3, 1)); B.chip(rr(0, 6.283), 0.7, rr(0.2, 0.7)); B.chip(rr(0, 6.283), 0, rr(0.1, 0.3)); B.turn(turnBy(rr(-0.12, 0.12) + (side ? 0 : 1.57), rr(0, 0.07), Rs() * 6)).move(x, 0, z); put(B, i % 2 ? st.wall : shade(st.sill, 0.95));
    }
    for (let i = 0, n = 6 + Math.round(w / 6); i < n; i++) { // beams, some charred, some reared up
      const x = rr(-0.75, 0.75) * W2, z = rr(-0.75, 0.75) * D2, a = Rs() * 6.283, l = rr(4, 5 + w * 0.36), up = i < 2 ? rr(0.5, 0.95) : rr(-0.06, 0.24), c = Math.cos(up) * l; const p = [x - Math.cos(a) * c / 2, 0, z - Math.sin(a) * c / 2], q = [x + Math.cos(a) * c / 2, 0, z + Math.sin(a) * c / 2]; p[1] = heap(p[0], p[2]) - (i < 2 ? 1 : -0.35); q[1] = i < 2 ? p[1] + Math.sin(up) * l : Math.max(heap(q[0], q[2]) + 0.45, p[1] - 1);
      k.beam(p, q, rr(0.5, 0.95), Rs() < 0.45 ? '#2b2420' : st.beam);
    }
    for (let g = 0, a0 = Rs() * 6.283; g < 2; g++) { const cx = Math.cos(a0 + g * 2.6) * W2 * 0.55, cz = Math.sin(a0 + g * 2.6) * D2 * 0.55, y0 = Rs() * 3; for (let i = 0; i < 13; i++) { const x = cx + (Rs() + Rs() - 1) * 5.4, z = cz + (Rs() + Rs() - 1) * 4.4, s = rr(0.7, 1.25); k.box(1.5 * s, 0.28, 1.9 * s, x, heap(x, z) + rr(0.05, 0.5), z, shade(rf[i % 2], rr(0.62, 1.08)), 0, { ry: y0 + rr(-0.7, 0.7), rx: rr(-0.45, 0.45), rz: rr(-0.35, 0.35) }); } }
    for (let i = 0, n = 46 + Math.round(w * d / 14); i < n; i++) { // stones: few great, many small; a third of them has rolled out over the ground
      const out = Rs() < 0.36, a = Rs() * 6.283, q = out ? rr(1, 1.28) + Rs() * Rs() * 0.55 : Math.sqrt(Rs()) * 1.02, e = Math.pow(Math.pow(Math.abs(Math.cos(a)), 4) + Math.pow(Math.abs(Math.sin(a)), 4), -0.25), x = Math.cos(a) * e * q * W2, z = Math.sin(a) * e * q * D2, s = (out ? 0.55 : 0.8) + Math.pow(Rs(), 3) * (out ? 1.5 : 2.5), y = Math.max(heap(x, z), -0.55);
      const B = s > 1.9 ? chunk(Rs, 5, 1).scale(s * 1.5) : pebble(Rs, Rs() < 0.5 ? 4 : 5).scale(s * 1.35); B.turn(turnBy(Rs() * 6.283, rr(0, 0.7), Rs() * 6.283)).move(x, y + s * 0.16, z); put(B, shade(pick(tone), rr(0.58, 1.16)));
    }
    if (st.chimney) { const B = new Block(-1.4, -foot - 3, -1.4, 1.4, 9.5, 1.4); B.F[0].tag = 0; B.chip(0.6, 0.8, 1.6); B.chip(3.4, 0.6, 1); put(B.move(W2 * 0.55, 0, D2 * 0.3), P.stoneD); }
    fire.push([0, 5, 0], [W2 * 0.4, 4, 0]);
    return { geo: k.geometry(2.4, 0.42), fire };
  }
  // walls: whole, or broken into jagged piers
  const faces = [[0, D2, w, 0], [0, -D2, w, 0], [W2, 0, d, 1], [-W2, 0, d, 1]];
  const top = hw - 2.6;
  if (!broken) {
    // hollow walls round a floor, so soldiers inside show once the roof lifts off
    const shell = (y, h, c) => { const t = 1.2; k.box(w, h, t, 0, y, D2 - t / 2, c); k.box(w, h, t, 0, y, -D2 + t / 2, c); k.box(t, h, d - 2 * t, W2 - t / 2, y, 0, c); k.box(t, h, d - 2 * t, -W2 + t / 2, y, 0, c); };
    k.box(w - 1, 0.4, d - 1, 0, 2.6, 0, P.plank);
    if (st.stone) { shell(2.6, 5, P.stone); shell(7.6, top - 5, st.wall); for (const sz of [-1, 1]) { k.box(w + 1.2, 0.8, 1, 0, 7.4, sz * (D2 + 0.1), st.beam); k.box(1, 0.8, d + 1.2, sz * (W2 + 0.1), 7.4, 0, st.beam); } } // stone ground floor, jettied upper
    else shell(2.6, top, st.wall);
  } else {
    let n0 = 0;
    for (const [fx, fz, len, alongZ] of faces) {
      const n = Math.max(3, Math.round(len / 3.2)), cw = len / n;
      for (let i = 0; i < n; i++, n0++) {
        const edge = i === 0 || i === n - 1, f = edge ? 1 : 0.35 + 0.6 * (0.5 + 0.5 * Math.sin(n0 * 0.9 + h.id) * Math.cos(n0 * 0.37 + h.id * 2.1));
        const ch = top * f, o = -len / 2 + (i + 0.5) * cw;
        if (alongZ) k.box(1.4, ch, cw + 0.05, fx - Math.sign(fx) * 0.7, 2.6, o, st.wall); else k.box(cw + 0.05, ch, 1.4, o, 2.6, fz - Math.sign(fz) * 0.7, st.wall);
        if (f < 0.95) { if (alongZ) k.box(1.5, 0.5, cw * 0.9, fx - Math.sign(fx) * 0.7, 2.6 + ch, o, '#5f554b', 0, { rx: (Rs() - 0.5) * 0.5 }); else k.box(cw * 0.9, 0.5, 1.5, o, 2.6 + ch, fz - Math.sign(fz) * 0.7, '#5f554b', 0, { rz: (Rs() - 0.5) * 0.5 }); }
      }
    }
    k.box(w - 1.5, 0.5, d - 1.5, 0, 2.6, 0, '#5d4632'); // a charred floor
    for (let i = 0; i < 5; i++) k.box(2 + Rs() * 3, 1 + Rs() * 1.5, 2 + Rs() * 3, (Rs() - 0.5) * w * 0.7, 3, (Rs() - 0.5) * d * 0.7, st.wall, 0, { ry: Rs() * 3 });
  }
  // half-timbering, planks or quoins
  if (st.timber && stage < 2) {
    for (const s of [-1, 1]) {
      k.box(w + 0.2, 0.7, 0.4, 0, 2.6, s * (D2 + 0.05), st.beam); k.box(w + 0.2, 0.7, 0.4, 0, hw - 0.7, s * (D2 + 0.05), st.beam);
      for (let x = -W2 + 0.4; x <= W2; x += Math.max(4.5, w / 6)) k.box(0.6, top, 0.4, x, 2.6, s * (D2 + 0.05), st.beam);
      k.beam([-W2 + 1, 3, s * (D2 + 0.1)], [-W2 + 5, hw - 1, s * (D2 + 0.1)], 0.5, st.beam);
      k.beam([W2 - 1, 3, s * (D2 + 0.1)], [W2 - 5, hw - 1, s * (D2 + 0.1)], 0.5, st.beam);
    }
    for (const s of [-1, 1]) for (let z = -D2; z <= D2 + 0.1; z += d / 2) k.box(0.4, top, 0.6, s * (W2 + 0.05), 2.6, z, st.beam);
  }
  if (st.planks && stage < 2) for (let x = -W2 + 2; x < W2; x += 3.2) for (const s of [-1, 1]) k.box(0.35, top, 0.3, x, 2.6, s * (D2 + 0.1), shade(st.wall, 0.78));
  if (st.stone && stage < 2) for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let y = 3; y < 7; y += 2) k.box(1.6, 1, 1.6, sx * (W2 - 0.4), y, sz * (D2 - 0.4), P.stoneL);
  // door and windows (with shutters) on the front
  if (stage < 2) {
    const fz = front * (D2 + 0.12), barn = h.style === 'barn';
    k.box(barn ? 8 : 3.4, barn ? 9 : 6, 0.5, (R0() - 0.5) * w * 0.3, 2.6, fz, barn ? '#5a3a26' : '#4a3424');
    const nwin = Math.max(1, Math.floor(w / 9)), rows = h.style === 'townhouse' ? 2 : 1;
    for (let r = 0; r < rows; r++) for (let i = 0; i < nwin; i++) {
      const x = -W2 + (i + 0.5) * w / nwin + (barn ? 0 : 3), y = 6 + r * 7.5;
      if (Math.abs(x) < 3 && r === 0) continue;
      for (const s of [-1, 1]) { const z = s * (D2 + 0.12); k.box(2.6, 2.8, 0.3, x, y, z, '#2c2a2a'); if (!barn) { k.box(1.1, 3, 0.3, x - 1.9, y - 0.1, z, shutter); k.box(1.1, 3, 0.3, x + 1.9, y - 0.1, z, shutter); } }
    }
  }
  // roof
  let kr = null;
  if (stage === 0) { // the whole roof is its own model: it lifts off while soldiers hold the house
    kr = new Kit(h.id * 31 + 9, { jit: 0.05 });
    kr.gable(w + 2.6, hr, d + 2.4, 0, hw - 0.2, 0, rf[0], 0, null, 0);
    if (h.roof % 3 === 1) for (let z = -D2; z <= D2; z += 2.2) kr.box(w + 2.8, 0.25, 0.3, 0, hw + (1 - Math.abs(z) / (D2 + 1.2)) * hr - 0.1, z, rf[1]); // tile courses
    kr.box(w + 2.8, 0.7, 0.8, 0, hw + hr - 0.3, 0, rf[1]); // ridge
    if (st.chimney || R0() < 0.4) { const cx = (R0() < 0.5 ? -1 : 1) * W2 * 0.55; kr.box(2.8, hr + 5, 2.8, cx, hw - 1, D2 * 0.32, P.stoneD); kr.box(3.4, 0.6, 3.4, cx, hw + hr + 4, D2 * 0.32, '#6f685c'); }
  } else if (stage === 1) { // holes: the roof in two halves with gaps, a beam showing
    k.gable(w * 0.45, hr, d + 2.4, -w * 0.28, hw - 0.2, 0, rf[0]); k.gable(w * 0.35, hr * 0.92, d + 2.4, w * 0.33, hw - 0.4, 0, rf[0], 0, { rz: 0.05 });
    k.box(w * 0.3, 0.8, 0.8, w * 0.03, hw + hr - 0.8, 0, st.beam);
    for (let i = 0; i < 3; i++) k.beam([w * 0.05 + (i - 1) * 3, hw, -D2], [w * 0.05 + (i - 1) * 3, hw + hr - 0.5, 0], 0.6, st.beam);
    if (st.chimney) k.box(2.8, hr + 3, 2.8, W2 * 0.55, hw - 1, D2 * 0.32, P.stoneD);
  } else { // wrecked: the roof fallen in, rafters sticking up
    for (let i = 0; i < 5; i++) { const x = (Rs() - 0.5) * w * 0.8; k.beam([x, 3, (Rs() - 0.5) * d * 0.6], [x + (Rs() - 0.5) * 6, hw * (0.5 + Rs() * 0.5), (Rs() - 0.5) * d * 0.8], 0.7, st.beam); }
    k.gable(w * 0.5, hr * 0.6, d * 0.7, (Rs() - 0.5) * w * 0.3, 3.5, 0, rf[0], 0, { rz: (Rs() - 0.5) * 0.5, rx: (Rs() - 0.5) * 0.3 });
    if (st.chimney) k.box(2.8, hw + 2, 2.8, W2 * 0.55, 2.6, D2 * 0.32, P.stoneD);
  }
  for (let i = 0; i < 4; i++) fire.push([(R0() - 0.5) * w * 0.7, hw + (stage ? 0 : hr * 0.5), (R0() - 0.5) * d * 0.5]);
  return { geo: k.geometry(3, 0.25), roof: kr ? kr.geometry() : null, fire, top: hw + hr, wall: hw };
}

// ---------------------------------------------------------------- boulders far off
// a cut block or two of the same stone as the mountains (stone.js), flat-coloured for the low-poly material
export function rockGeometry(v, o = {}) {
  const k = new Kit(500 + v, { jit: 0.12 }), R = rng(77 + v * 13), c = o.col || [P.stone, P.stoneD, '#9b9485', '#8a8273'][v % 4];
  const lump = (s, x, z, col, flat) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(trianglesOf([chunk(R, 7, flat).scale(s).turn(turnBy(R() * 6.283, R() * 0.35, R() * 6.283)).move(x, s * 0.16, z)]), 3)); k.add(g, col); };
  lump(1.8, 0, 0, c, 1.3);
  if (o.cluster !== false) { lump(0.95, 0.85, 0.4, shade(c, 0.92), 1.1); lump(0.7, -0.75, -0.45, shade(c, 1.06), 1.1); }
  return k.geometry(0.6, 0.3);
}

// ---------------------------------------------------------------- pond plants and yard props
// what grows in a pond (world.js drawPondDeco): 'reeds' a stand of them with a few bulrushes, bending in the wind; 'lily' a raft of
// water-lily leaves lying on the surface, 'bloom' one with flowers
// Ice on a mountain lake: a broken plate, blown snow on part of it, its edge blue where it shows, and the pieces that came off it. v: which of the three; about 1 px in radius
export const FLOES = 3;
export function floeGeometry(v = 0) {
  const k = new Kit(2700 + v * 37, { jit: 0.04 }), R = () => k.rand();
  const plate = (x, z, r, thick, long) => {
    const n = 6 + ((R() * 4) | 0), dir = R() * 6.283, ax = (R() - 0.5) * 0.07, az = (R() - 0.5) * 0.07, P = []; let a = R() * 6.283;
    for (let i = 0; i < n; i++) { a += 6.283 / n * (0.55 + R() * 0.9); const q = r * (0.74 + R() * 0.4), u = Math.cos(a) * q * long, w = Math.sin(a) * q; P.push([x + u * Math.cos(dir) - w * Math.sin(dir), z + u * Math.sin(dir) + w * Math.cos(dir)]); }
    P.sort((p, q) => Math.atan2(p[1] - z, p[0] - x) - Math.atan2(q[1] - z, q[0] - x)); const H = (px, pz, h) => h + (px - x) * ax + (pz - z) * az, ring = (s, h) => P.map(p => { const px = x + (p[0] - x) * s, pz = z + (p[1] - z) * s; return [px, H(px, pz, h), pz]; });
    const put = (T, c) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(T.flat(), 3)); k.add(g, c); }, band = (A, B, c) => { for (let i = 0; i < n; i++) { const j = (i + 1) % n; put([A[i], B[i], B[j], A[i], B[j], A[j]], c(i)); } };
    const low = ring(0.97, -thick), rim = ring(1, thick * 0.55), top = ring(0.88 - R() * 0.06, thick), sh = R() * 6.283, sx = Math.cos(sh) * r * 0.16, sz = Math.sin(sh) * r * 0.16, snow = ring(0.62 + R() * 0.16, thick * 1.06).map(p => [p[0] + sx, p[1], p[2] + sz]), mid = [x + sx, H(x, z, thick * 1.7), z + sz];
    band(low, rim, i => ['#4f8596', '#5f95a4', '#457a8c'][i % 3]); band(rim, top, () => '#a9c6cd'); band(top, snow, i => i % 3 ? '#9fbcc6' : '#b4cbd1'); for (let i = 0; i < n; i++) put([snow[i], mid, snow[(i + 1) % n]], '#d3dbe0');
  };
  plate(0, 0, 0.8, 0.07, 1 + R() * 0.5); const m = v % 3; for (let i = 0; i < m + 1; i++) { const a = R() * 6.283, d = 1.02 + R() * 0.35; plate(Math.cos(a) * d, Math.sin(a) * d, 0.13 + R() * 0.2, 0.05, 1 + R() * 0.6); }
  return k.geometry(0, 0);
}
export function pondPlantGeometry(kind, v = 0) {
  const k = new Kit(1900 + v * 13 + kind.length, { jit: 0.12 });
  // a blade of reed or grass: a thin ribbon of three pieces, seen from both sides, that bends over toward its tip; low, high: its colours
  const blade = (h, bend, w, low, high) => {
    const at = i => { const t = i / 3, a = bend * t * t; return [Math.sin(a) * h * t, Math.cos(a) * h * t, w * (1 - t * t * 0.94) * 0.5]; };
    for (let i = 0; i < 3; i++) { const [x0, y0, w0] = at(i), [x1, y1, w1] = at(i + 1), q = [[x0, y0, -w0], [x0, y0, w0], [x1, y1, w1], [x1, y1, -w1]], g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2].flatMap(j => q[j]), 3)); k.add(g, i ? high : low); }
  };
  if (kind === 'reeds') { // thin blades, last year's straw among the green ones, and a few bulrushes standing over them
    k.part(M.SWAY, 0, 0, 0);
    for (let i = 0; i < 30; i++) {
      const a = k.r(0, 6.283), d = Math.sqrt(k.rand()) * 3.6, bul = i % 9 === 0, dead = i % 5 === 2, h = (bul ? k.r(8.5, 11) : k.r(5.5, 11) * (1.08 - d * 0.07)) + 1.6;
      k.push().at(Math.cos(a) * d, -1.6, Math.sin(a) * d).rot(0, k.r(0, 6.283), 0).rot(0, 0, k.r(-0.06, 0.08));
      if (bul) { k.cyl(0.12, 0.08, h, 0, 0, 0, '#75803f', 3); k.cyl(0.27, 0.24, 1.8, 0, h - 1.5, 0, '#4a301e', 6); k.cyl(0.06, 0.02, 1, 0, h + 0.3, 0, '#9a8650', 3); }
      else blade(h, k.r(0.12, i % 6 ? 0.55 : 0.95), k.r(0.24, 0.38), dead ? '#6e6238' : '#3f5226', dead ? '#a3935a' : ['#5d7a33', '#6d8838', '#82903f', '#4f6d2e'][i % 4]);
      k.pop();
    }
    return k.geometry(4.5, 0.55);
  }
  // Dead wood in the water: v 0 a tree the bank has let go, lying out into the pond (toward +x) with its roots on land and its bare limbs over the water, 1 a broken trunk that still stands in it, 2 what a shell has thrown in: planks, a beam, a keg.
  // y 0 is the water
  if (kind === 'deadwood') {
    const limb = (a, b, r0, r1, c, seg = 6) => { const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1e-3, g = new THREE.CylinderGeometry(r1, r0, L, seg, 1, r1 > 0.2 && r1 === r0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / L, dy / L, dz / L))); g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); k.add(g, c); };
    const B = ['#57493b', '#4a3f35', '#655646'], G = '#83786a';
    const twig = (p, q, r, n) => { limb(p, q, r, r * 0.62, B[n % 3], 5); const d = q.map((v, i) => v - p[i]); for (let i = 0; i < 2; i++) limb(q, [q[0] + d[0] * k.r(0.3, 0.7) + k.r(-0.8, 0.8), q[1] + Math.abs(d[1]) * k.r(0.2, 0.7) + 0.4, q[2] + d[2] * k.r(0.2, 0.8) + k.r(-1.1, 1.1)], r * 0.55, 0.05, G, 4); };
    if (v === 0) {
      limb([-6.5, 2.3, 0.4], [0, 1.35, 0], 1.25, 1.05, B[0], 7); limb([0, 1.35, 0], [7, 0.45, 0.7], 1.05, 0.8, B[1], 7); limb([7, 0.45, 0.7], [13.5, -0.7, 0.1], 0.8, 0.45, B[0], 6);
      for (let i = 0; i < 6; i++) { const a = i * 1.05 + 0.3; limb([-6.2, 2.3, 0.4], [-7.6 - k.r(0, 0.8), 2.3 + Math.sin(a) * k.r(1.6, 2.6), 0.4 + Math.cos(a) * k.r(1.6, 2.8)], 0.5, 0.08, B[i % 3], 4); }
      twig([2.2, 1.3, 0.1], [4.6, 5.1, -2.3], 0.42, 0); twig([5.4, 0.8, 0.6], [8.6, 3.7, 3.2], 0.38, 1); twig([8.6, 0.3, 0.6], [11.4, 3.3, -1.7], 0.33, 2); twig([10.6, -0.1, 0.4], [14.3, 1.7, 2.2], 0.28, 1);
    } else if (v === 1) {
      limb([0, -4, 0], [0.5, 4.2, 0.2], 1.25, 0.95, B[1], 7); limb([0.5, 4.2, 0.2], [0.3, 9.6, 0.9], 0.95, 0.62, B[0], 7); limb([0.3, 9.6, 0.9], [0.55, 11.8, 1.2], 0.62, 0.12, G, 5); limb([0.1, 9.4, 0.6], [-0.2, 11, 0.5], 0.34, 0.05, G, 4);
      twig([0.5, 6.1, 0.4], [4.1, 9.2, -1.1], 0.4, 0); twig([0.4, 8, 0.6], [-2.9, 10.5, 1.9], 0.34, 2); twig([0.4, 3.6, 0.2], [2.2, 5.1, 2.7], 0.28, 1);
      for (let i = 0; i < 4; i++) { const a = i * 1.6 + 0.4; limb([0, 0.7, 0], [Math.cos(a) * 2.5, -1.2, Math.sin(a) * 2.5], 0.5, 0.2, B[i % 3], 4); }
    } else {
      for (let i = 0; i < 6; i++) k.box(k.r(4, 7.5), 0.34, k.r(0.7, 1.1), k.r(-6, 6), -0.1 - (i % 3) * 0.05, k.r(-5, 5), ['#7a6247', '#69543d', '#8a7558'][i % 3], 0, { ry: k.r(0, 3.14), rz: k.r(-0.05, 0.05), rx: k.r(-0.1, 0.1) });
      limb([-4.4, -0.3, 2.6], [3.8, 0.35, -1.4], 0.45, 0.42, '#4f4337', 6); k.cyl(0.95, 0.95, 2.3, 3.6, -0.1, 3.4, '#6d553b', 9, 0, { rz: PI / 2 - 0.16, ry: 0.7 }); for (const o of [0.45, 1.75]) k.cyl(1.02, 1.02, 0.22, 3.6 - o * 0.76, -0.1 + o * 0.16, 3.4 + o * 0.63, '#3b3936', 9, 0, { rz: PI / 2 - 0.16, ry: 0.7 });
      for (let i = 0; i < 9; i++) k.box(k.r(0.6, 1.7), 0.14, k.r(0.2, 0.4), k.r(-8, 8), 0.02, k.r(-7, 7), '#8f7c60', 0, { ry: k.r(0, 3.14) });
    }
    return k.geometry(1.2, 0.4);
  }
  if (kind === 'sod') { // a piece of cut bank: the turf hangs out over the water in a thick mat, under it the earth is washed out, dark and wet, with roots in it. +x: out over the water, y 0 its level
    const n = 6, L = 10.4, S = Array.from({ length: n + 1 }, (_, i) => { const t = i / n, e = Math.min(1, Math.min(t, 1 - t) * 3.4), h = 0.3 + 1.3 * e + k.r(-0.16, 0.16) * e; return { z: (t - 0.5) * L, x: -0.7 + 1.5 * e + k.r(-0.45, 0.45) * e, h }; });
    const strip = (A, B, cs) => { for (let i = 0; i < n; i++) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([A[i], A[i + 1], B[i], B[i], A[i + 1], B[i + 1]].flat(), 3)); k.add(g, cs[(i + v) % cs.length]); } }, row = f => S.map((s, i) => [...f(s, i), s.z]);
    const lip = row(s => [s.x, s.h]); // (no top of its own: the turf is the blades that stand on it, seen from above plates of it were folded paper)
    strip(lip, row(s => [s.x - 1.15, s.h * 0.35]), ['#4b3a28', '#574430', '#413223']); strip(row(s => [s.x - 1.15, s.h * 0.35]), row(s => [s.x - 0.8, -1.7]), ['#2c231a', '#33291e']);
    for (let i = 0; i < 7; i++) { const s = S[1 + i % (n - 1)]; k.push().at(s.x - 0.5, s.h * 0.75, s.z + k.r(-0.8, 0.8)).rot(0, k.r(-0.5, 0.5), 0).rot(0, 0, Math.PI - k.r(0.1, 0.5)); blade(k.r(0.9, 1.7), k.r(-0.5, 0.4), 0.16, '#6b5236', '#4d3b28'); k.pop(); } // (roots)
    k.part(M.SWAY, 0, 0, 0); const T = ['#4d6a2c', '#5f7a36', '#3f5a27', '#80803f', '#6d7f3a'];
    for (let i = 0; i < 40; i++) { const u = (i + k.r(0.1, 0.9)) / 40 * n, j = Math.min(n - 1, u | 0), f = u - j, a = S[j], b = S[j + 1], q = p => a[p] + (b[p] - a[p]) * f, over = i % 3 !== 2; k.push().at(q('x') - (over ? k.r(0, 0.9) : k.r(0.7, 3.6)), q('h') - 0.15, q('z')).rot(0, k.r(-0.7, 0.7), 0).rot(0, 0, over ? -k.r(0.35, 0.95) : k.r(-0.3, 0.25)); blade(over ? k.r(1.5, 2.9) : k.r(2, 3.8), over ? k.r(0.9, 1.9) : k.r(0.3, 1), k.r(0.24, 0.4), T[i % 3], T[(i + 1) % 5]); k.pop(); }
    return k.geometry(1.6, 0.5);
  }
  if (kind === 'pebbles') { // stones the water has washed out of the bank: a few fist-sized ones, gravel about them, all worn round and half sunk
    for (let i = 0; i < 11; i++) { const a = k.r(0, 6.283), d = i ? 0.7 + Math.pow(k.rand(), 0.7) * 4 : 0, s = i < 3 ? k.r(0.5, 0.95) : k.r(0.16, 0.4); k.ball(s, Math.cos(a) * d, s * 0.12, Math.sin(a) * d, ['#7d776a', '#918a7c', '#665f55', '#a39a88', '#746a58'][i % 5], 0, 0, { rx: k.r(-0.4, 0.4), ry: k.r(0, 6.283) }, 0.62); }
    return k.geometry(0.5, 0.4);
  }
  if (kind === 'sedge' || kind === 'straw') { // a tussock: narrow blades out of one root that bend over all round; straw: withered
    const T = kind === 'straw' ? ['#8a7a48', '#75653c', '#9c8b58', '#5f5232'] : ['#4d6a2c', '#64833a', '#3e5826', '#8a8a4a']; k.part(M.SWAY, 0, 0, 0);
    for (let i = 0; i < 26; i++) { k.push().at(k.r(-0.7, 0.7), -0.2, k.r(-0.7, 0.7)).rot(0, i / 26 * 6.283 * 3 + k.r(-0.3, 0.3), 0).rot(0, 0, k.r(0.02, 0.35)); blade(k.r(2.2, 4.6), k.r(0.6, 1.7), k.r(0.2, 0.32), T[(i + 2) % 3], T[(i + 1) % 4]); k.pop(); }
    return k.geometry(1.6, 0.5);
  }
  const n = 7 + (v % 3) * 2, TONE = ['#33522a', '#3f6030', '#2c4a28', '#4c6a34', '#39592c', '#77753a']; // (old ones turn yellow)
  for (let i = 0; i < n; i++) { // a leaf with its notch: a dark plate, its rim turned up a little and paler, a few of them tilted by the ones below
    const a = i * 2.4 + v * 1.3, d = i ? 1.9 + Math.sqrt(i) * 1.75 * k.r(0.8, 1.15) : 0, s = i % 4 === 3 ? k.r(0.7, 1.1) : k.r(1.3, 2.5), c = TONE[(i * 5 + v * 3) % (i % 7 === 6 ? 6 : 5)], tilt = i % 3 === 2 ? 0.13 : 0.03, wide = 5.72, at = 0.28;
    const plate = new THREE.CircleGeometry(s * 0.86, 11, at, wide); plate.rotateX(-Math.PI / 2); const rim = new THREE.RingGeometry(s * 0.86, s, 11, 1, at, wide); rim.rotateX(-Math.PI / 2); { const p = rim.attributes.position; for (let q = 0; q < p.count; q++) if (Math.hypot(p.getX(q), p.getZ(q)) > s * 0.93) p.setY(q, 0.13 * s * (0.7 + 0.3 * Math.sin(q * 2.1))); }
    k.push().at(Math.cos(a) * d, 0.07 + i * 0.016 + tilt * s * 0.35, Math.sin(a) * d).rot(k.r(-tilt, tilt), k.r(0, 6.283), k.r(-tilt, tilt)); k.add(plate, c); k.add(rim, shade(c, 1.45));
    if (kind === 'bloom' && i % 3 === 0) for (const [m, r, h, c] of [[7, 0.85, 0.5, v % 2 ? '#d9a3cf' : '#f0ead9'], [5, 0.5, 0.75, v % 2 ? '#ecc6e2' : '#fbf7ea']]) for (let j = 0; j < m; j++) { const b = j / m * 6.283 + h; k.cone(0.24, r * 1.15, Math.cos(b) * r * 0.45, h * 0.35, Math.sin(b) * r * 0.45, c, 3, 0, { rz: -Math.cos(b) * 0.95, rx: Math.sin(b) * 0.95 }); }
    if (kind === 'bloom' && i % 3 === 0) k.ball(0.22, 0, 0.55, 0, '#e8b93c');
    k.pop();
  }
  return k.geometry();
}
export function propGeometry(kind) {
  const k = new Kit(700 + kind.length, { jit: 0.08 });
  if (kind === 'hay') { k.cyl(3.2, 3.2, 4.6, 0, 3.2, 0, P.thatch, 9, 0, { rx: PI / 2 }); k.cyl(3.2, 3.2, 4.6, 7, 3.2, 1, P.thatchD, 9, 0, { rx: PI / 2, ry: 0.4 }); k.cyl(2.9, 2.9, 4.2, 3.5, 7.6, 0, P.thatch, 9, 0, { rx: PI / 2 }); }
  else if (kind === 'barrels') { for (const [x, z] of [[0, 0], [3.2, 0.6], [1.4, 2.9]]) { k.cyl(1.4, 1.5, 3.4, x, 0, z, P.plank, 8); k.torus(1.5, 0.15, x, 0.8, z, P.iron, 8); k.torus(1.5, 0.15, x, 2.6, z, P.iron, 8); } k.box(3.6, 2.2, 2.8, -4, 0, 1.5, P.plankL); }
  else if (kind === 'well') { k.cyl(3.4, 3.4, 3, 0, 0, 0, P.stone, 10); k.cyl(2.6, 2.6, 0.3, 0, 2.9, 0, '#2e4a55', 10); for (const s of [-1, 1]) k.box(0.7, 7, 0.7, s * 3, 2, 0, P.timber); k.gable(4.5, 2.6, 8.5, 0, 9, 0, P.roof, 0, { ry: PI / 2 }); k.cyl(0.4, 0.4, 6, -3, 7.4, 0, P.timber, 6, 0, { rz: PI / 2 }); }
  else if (kind === 'cart') { k.box(9, 1, 5, 0, 2.6, 0, P.plank); for (const s of [-1, 1]) { k.box(9, 1.6, 0.4, 0, 3.6, s * 2.5, P.plankL); k.cyl(2.2, 2.2, 0.5, -1, 2.2, s * 2.9, P.timber, 10, 0, { rx: PI / 2 }); } k.beam([4.5, 2.8, -1.2], [10, 1.2, -1], 0.5, P.timber); k.beam([4.5, 2.8, 1.2], [10, 1.2, 1], 0.5, P.timber); k.box(4, 2, 3, -1.5, 3.6, 0, P.thatch); }
  else if (kind === 'stall') { k.box(8, 3, 4, 0, 0, 0, P.plank); for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(0.5, 7.5, 0.5, sx * 3.8, 0, sz * 1.8, P.timber); k.tbox(9.5, 5.6, 9.5, 2, 1.8, 0, 7.5, 0.6, P.cloth); for (let i = 0; i < 4; i++) k.ball(0.8, -3 + i * 2, 3.6, 0, ['#e0822e', '#7fae55', '#c94b3a', '#e8c55a'][i], 0); }
  else { k.box(3, 2, 3, 0, 0, 0, P.plank); }
  return k.geometry(1.5, 0.25);
}

// ---------------------------------------------------------------- the far hills' small farms (decor past the map's edge)
export function farmsteadGeometry(v) {
  const k = new Kit(1300 + v, { jit: 0.06 }), R = rng(31 + v * 7);
  const n = 2 + (v % 3);
  for (let i = 0; i < n; i++) {
    const x = (R() - 0.5) * 40, z = (R() - 0.5) * 30, w = 16 + R() * 12, d = 11 + R() * 6, rf = ROOFS[(v + i) % 3][0];
    k.push().at(x, 0, z).rot(0, R() * 0.6, 0);
    k.box(w, 9, d, 0, -1, 0, i === 1 ? '#8c4a33' : P.plaster); k.gable(w + 2, d * 0.5, d + 2, 0, 8, 0, rf); k.pop();
  }
  return k.geometry(2, 0.25);
}
