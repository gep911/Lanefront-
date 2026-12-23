// Lanefront "next" renderer: the neutral ground's models (trees, houses at each stage of damage, field walls, boulders, ruins,
// crops, yard props, crags), built from the same low-poly kit and swatches as the units and buildings, so a Medieval village,
// a Gunpowder fort and a Techgothic cloister stand in one world.
import * as THREE from 'three/webgpu';
import { Kit, M, F, P, mixc, shade, rng } from './kit.js';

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
  if (ruin) { // a heap: broken wall stubs, a chimney, beams and roof tiles in the rubble
    // the plinth has burst too: its floor in shifted slabs sunk into the ground, the outer course in broken stones, some rolled off
    // (they reach deep: craters dig the ground away round them)
    const nx = Math.max(2, Math.round(w / 9)), nz = Math.max(2, Math.round(d / 8)), deep = foot + 4;
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) k.box(w / nx * (0.9 + Rs() * 0.12), deep - 0.5 + Rs() * 1.7, d / nz * (0.9 + Rs() * 0.12), ((i + 0.5) / nx - 0.5) * w * 0.94, -deep, ((j + 0.5) / nz - 0.5) * d * 0.94, shade(st.sill, 0.62 + Rs() * 0.16), 0, { ry: (Rs() - 0.5) * 0.3, rx: (Rs() - 0.5) * 0.14, rz: (Rs() - 0.5) * 0.14 });
    for (const [L, x0, z0, ux, uz] of [[w, -W2, -D2, 1, 0], [w, -W2, D2, 1, 0], [d, -W2, -D2, 0, 1], [d, W2, -D2, 0, 1]]) for (let t = Rs() * 2; t < L;) {
      const l = 1.8 + Rs() * 2.4, off = Rs() < 0.3 ? 1.5 + Rs() * 3 : Rs() * 0.7, nX = uz ? Math.sign(x0) : 0, nZ = ux ? Math.sign(z0) : 0;
      if (Rs() < 0.8) k.box(l, 1.4 + Rs() * 1.7 + (off > 1.5 ? 0 : 1.5), 1.8 + Rs() * 1.2, x0 + ux * (t + l / 2) + nX * off, off > 1.5 ? -0.9 : -1.5, z0 + uz * (t + l / 2) + nZ * off, shade(st.sill, 0.78 + Rs() * 0.3), 0, { ry: (uz ? PI / 2 : 0) + (Rs() - 0.5) * (off > 1.5 ? 2.4 : 0.35), rz: (Rs() - 0.5) * (off > 1.5 ? 0.6 : 0.14), rx: (Rs() - 0.5) * 0.2 });
      t += l + Rs() * 0.8;
    }
    for (let i = 0; i < 16; i++) k.box(2.4 + Rs() * 4.6, 1.8 + Rs() * 2.6, 2.4 + Rs() * 3.8, (Rs() - 0.5) * w * 0.85, -0.4 + Rs() * 0.8, (Rs() - 0.5) * d * 0.8, i % 3 ? st.wall : '#8d8577', 0, { ry: Rs() * 3, rz: (Rs() - 0.5) * 0.6 });
    for (let i = 0; i < 9; i++) k.box(1 + Rs() * 1.5, 0.7 + Rs() * 0.8, 2 + Rs() * 3, (Rs() - 0.5) * w * 0.9, 0.6 + Rs() * 1.6, (Rs() - 0.5) * d * 0.7, rf[0], 0, { ry: Rs() * 3, rx: (Rs() - 0.5) });
    for (let i = 0; i < 4; i++) { const a = [(Rs() - 0.5) * w * 0.8, 0.5, (Rs() - 0.5) * d * 0.8], b = [a[0] + (Rs() - 0.5) * 14, 1.5 + Rs() * 6, a[2] + (Rs() - 0.5) * 10]; k.beam(a, b, 0.9, st.beam); }
    for (const [sx, sz] of [[-1, -1], [1, 1], [1, -1]]) if (Rs() < 0.75) k.box(2.2, 5 + Rs() * 5, 2.2, sx * (W2 - 1), -2, sz * (D2 - 1), st.wall);
    if (st.chimney) k.box(2.8, 12, 2.8, W2 * 0.55, -2, D2 * 0.3, P.stoneD);
    fire.push([0, 5, 0], [W2 * 0.4, 4, 0]);
    return { geo: k.geometry(), fire };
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

// ---------------------------------------------------------------- field walls: one piece per stretch, whole or knocked down
// local: along +x from 0 to L; gy(t) gives the ground's rise along the wall
export function wallPieces(k, wl, L, gy, broken, R) {
  if (wl.kind === 'stone') {
    const cols = [P.stone, P.stoneD, P.cobble, '#a39c8d'];
    for (let t = 0; t < L;) {
      const sl = 2.4 + R() * 1.6, g = gy(t + sl / 2), c = cols[Math.floor(R() * 4)], b = broken(t + sl / 2);
      if (!b) { k.box(sl, 2.4, 3.6, t + sl / 2, g - 0.5, (R() - 0.5) * 0.4, c, 0, { ry: (R() - 0.5) * 0.12 }); k.box(sl * 0.9, 2.2, 3.1, t + sl / 2, g + 1.9, 0, cols[Math.floor(R() * 4)], 0, { ry: (R() - 0.5) * 0.15 }); k.box(sl * 0.8, 1, 2.4, t + sl / 2, g + 4.1, 0, P.stoneD, 0, { rz: (R() - 0.5) * 0.3 }); }
      else if (R() < 0.7) k.box(sl, 1.2 + R(), 3.2, t + sl / 2 + (R() - 0.5) * 2, g - 0.3, (R() - 0.5) * 5, c, 0, { ry: (R() - 0.5) * 1.2, rz: (R() - 0.5) * 0.5 });
      t += sl;
    }
  } else if (wl.kind === 'hedge') {
    for (let t = 0; t < L; t += 3.4) {
      const g = gy(t), b = broken(t);
      if (!b) k.ball(2.6 + R() * 0.6, t, g + 2.8 + R() * 0.6, (R() - 0.5) * 0.6, [P.leafD, P.leaf, '#4f7a36'][Math.floor(R() * 3)], 0, 0, null, 1.2);
      else if (R() < 0.5) k.ball(1.6, t, g + 0.8, (R() - 0.5) * 3, '#5f6b38', 0, 0, null, 0.6);
    }
  } else { // fence: posts and two rails
    let last = null;
    for (let t = 0; t <= L + 0.01; t += 5) {
      const g = gy(t), b = broken(t);
      if (!b) { k.box(0.8, 5, 0.8, t, g - 0.6, 0, P.timber); if (last != null) for (const y of [1.6, 3.4]) k.beam([last[0], last[1] + y, 0], [t, g + y, 0], 0.5, P.plank); last = [t, g]; }
      else { if (R() < 0.6) k.box(4.5, 0.5, 0.6, t + 2, g, (R() - 0.5) * 4, P.plank, 0, { ry: (R() - 0.5) * 1.4 }); last = null; }
    }
  }
}

// ---------------------------------------------------------------- boulders and crags
// a lumpy low-poly rock: an icosahedron with its corners pushed in and out (the same push for the same corner, so it stays closed)
export function rockGeometry(v, o = {}) {
  const k = new Kit(500 + v, { jit: 0.12 }), R = rng(77 + v * 13);
  const col = o.col || [P.stone, P.stoneD, '#9b9485', '#8a8273'][v % 4];
  const lump = (r, x, y, z, sy, c) => {
    const g = new IcoLike(r, v * 7 + x * 3 + z);
    g.scale(1, sy, 1); g.translate(x, y, z); k.add(g, c);
  };
  lump(1, 0, 0.35, 0, 0.72, col);
  if (o.cluster !== false) { lump(0.55, 0.8 + R() * 0.2, 0.15, 0.5, 0.7, shade(col, 0.92)); lump(0.42, -0.7, 0.1, -0.6 + R() * 0.3, 0.8, shade(col, 1.06)); }
  return k.geometry(0.6, 0.3);
}
class IcoLike extends THREE.IcosahedronGeometry {
  constructor(r, seed) {
    super(r, 0);
    const p = this.attributes.position, s = seed | 0;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const h = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + s * 0.37) * 43758.5453, f = 0.78 + 0.44 * (h - Math.floor(h));
      p.setXYZ(i, x * f, y * f, z * f);
    }
  }
}

// ---------------------------------------------------------------- ruins: an old chapel (a nave's broken walls, a gable, an arch) or a tower
export function ruinGeometry(r) {
  const k = new Kit(900 + (r.x | 0), { jit: 0.08 }), R = rng((r.x * 13 + r.y * 7) | 0), W2 = r.w / 2, D2 = r.d / 2;
  const sc = [P.stone, P.stoneD, '#a39a86'];
  const wallRun = (x0, z0, x1, z1, hmax) => {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(2, Math.round(L / 4)), ux = (x1 - x0) / L, uz = (z1 - z0) / L;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) * L / n, hh = Math.max(1.2, hmax * (0.25 + 0.75 * Math.abs(Math.sin(i * 1.3 + r.x))) * (R() < 0.15 ? 0.2 : 1));
      k.push().at(x0 + ux * t, 0, z0 + uz * t).rot(0, -Math.atan2(uz, ux), 0); k.box(L / n + 0.1, hh, 2.6, 0, -1, 0, sc[i % 3]); k.pop();
    }
  };
  if (r.style === 'tower') {
    const rad = Math.min(W2, D2) * 0.75;
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * PI * 2, hh = i < 7 ? 14 + R() * 12 : 3 + R() * 5;
      k.push().at(Math.cos(a) * rad, 0, Math.sin(a) * rad).rot(0, -a, 0); k.box(2.8, hh, rad * 0.55, 0, -1, 0, sc[i % 3]); k.pop();
    }
    wallRun(-W2, D2 - 2, rad, D2 - 2, 6);
  } else {
    wallRun(-W2, -D2, W2, -D2, 11); wallRun(-W2, D2, W2 * 0.4, D2, 9); wallRun(-W2, -D2, -W2, D2, 14);
    // the east gable with a pointed window
    k.box(2.6, 16, r.d * 0.9, W2, -1, 0, P.stone); k.pyr(2.6, 6, r.d * 0.9, W2, 15, 0, P.stone);
    k.box(2.8, 7, 3, W2, 5, 0, '#3b3832'); k.pyr(2.8, 2.6, 3, W2, 12, 0, '#3b3832');
  }
  for (let i = 0; i < 10; i++) k.box(1.5 + R() * 3, 0.8 + R() * 1.4, 1.5 + R() * 3, (R() - 0.5) * r.w, 0, (R() - 0.5) * r.d, sc[i % 3], 0, { ry: R() * 3 });
  for (let i = 0; i < 6; i++) k.ball(1.4 + R(), (R() - 0.5) * r.w, 0.5, (R() - 0.5) * r.d, P.leafD, 0, 0, null, 0.6); // ivy and weeds
  return k.geometry(3, 0.3);
}

// ---------------------------------------------------------------- crops (one small plant; fields are rows of them) and yard props
export function cropGeometry(kind, v = 0) {
  const k = new Kit(300 + v, { jit: 0.1 });
  if (kind === 'pumpkin') { // a sprawl of vine leaves, a pumpkin half hidden in them (the rows read green, dotted orange)
    k.ball(1.5, -0.7, 0.2, 0.3, P.leafD, 1, 0, null, 0.38); k.ball(1.25, 1.0, 0.25, -0.6, P.leaf, 1, 0, null, 0.42); k.ball(1.05, 0.2, 0.3, 1.3, '#557f35', 1, 0, null, 0.42);
    k.ball(0.95, 0.5, 0.7, 0.1, '#c8702c', 1, 0, null, 0.72); k.cyl(0.13, 0.09, 0.45, 0.5, 1.25, 0.1, '#5d4a26', 4);
  }
  else if (kind === 'cabbage') { k.ball(1.3, 0, 0.8, 0, '#7fae55', 0, 0, null, 0.75); k.ball(0.8, 0, 1.3, 0, '#a3c870', 0, 0, null, 0.8); }
  else if (kind === 'corn') { k.cyl(0.25, 0.15, 6, 0, 0, 0, '#9bb24d', 4); for (let i = 0; i < 3; i++) k.box(2.4, 0.2, 0.5, 0.8, 2 + i * 1.4, 0, '#88a845', 0, { ry: i * 2, rz: 0.4 }); k.cyl(0.35, 0.25, 1.4, 0.3, 3.6, 0, '#e8c55a', 4, 0, { rz: -0.3 }); }
  else { k.part(M.SWAY, 0, 0, 0); k.tbox(2.6, 2.6, 3.4, 3.4, 3.2, 0, 0, 0, '#d9b65c'); k.tbox(3.4, 3.4, 2.8, 2.8, 0.9, 0, 3.2, 0, '#e7c86f'); } // wheat: a tuft of ears
  return k.geometry();
}
// what grows in a pond (world.js drawPondDeco): 'reeds' a stand of them with a few bulrushes, bending in the wind; 'lily' a raft of
// water-lily leaves lying on the surface, 'bloom' one with flowers
export function pondPlantGeometry(kind, v = 0) {
  const k = new Kit(1900 + v * 13 + kind.length, { jit: 0.12 });
  if (kind === 'reeds') {
    k.part(M.SWAY, 0, 0, 0);
    for (let i = 0; i < 11; i++) {
      const a = k.r(0, 6.283), d = Math.sqrt(k.rand()) * 3.4, h = k.r(6, 11.5), lean = k.r(0.04, 0.2), x = Math.cos(a) * d, z = Math.sin(a) * d, bul = i % 4 === 0;
      k.push().at(x, -1.6, z).rot(0, k.r(0, 6.283), 0).rot(0, 0, bul ? lean * 0.4 : lean);
      if (bul) { k.cyl(0.13, 0.1, h + 2.4, 0, 0, 0, '#7c8a48', 4); k.cyl(0.36, 0.34, 2, 0, h + 0.9, 0, '#6b4427', 5); k.cyl(0.07, 0.03, 1, 0, h + 2.9, 0, '#8d7b4a', 3); }
      else { k.tbox(0.55, 0.14, 0.42, 0.1, h * 0.6, 0, 0, 0, i % 3 ? '#5f7f3a' : '#77904a'); k.tbox(0.42, 0.1, 0.03, 0.03, h * 0.42, 0, h * 0.6, 0, i % 3 ? '#6d8c42' : '#8b9c55', 0, null, h * 0.07); }
      k.pop();
    }
    return k.geometry(4, 0.45);
  }
  const n = 5 + (v % 3);
  for (let i = 0; i < n; i++) {
    const a = i * 2.4 + v, d = i ? 2.6 + Math.sqrt(i) * 1.7 : 0, s = k.r(1.35, 2.3), g = new THREE.CircleGeometry(s, 9, 0.28, 5.75); g.rotateX(-Math.PI / 2); // (a leaf with its notch)
    k.push().at(Math.cos(a) * d, 0.05 + i * 0.012, Math.sin(a) * d).rot(k.r(-0.03, 0.03), k.r(0, 6.283), k.r(-0.03, 0.03)); k.add(g, i % 3 === 1 ? '#6f8f3f' : i % 3 ? '#4d7a3a' : '#5a853c');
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
