// Lanefront "next" renderer: building models. One style table per Age (and, for the style board, per race) and a small set of
// shared shapes (hall, tower, roof, gun, yard props), so a Medieval barracks and a Techgothic cloister are the same kind of
// object in different stone, timber and metal. Front (+X) faces the enemy; a build tile is about 40 x 36.
import * as THREE from 'three/webgpu';
import { Kit, P, F, M, col, mixc, shade, hash } from './kit.js';

const T = F.TEAM, G = F.GLOW, ME = F.METAL, PI = Math.PI;

// ---------------------------------------------------------------- styles
// wall, frame (beams/trim), base (plinth), roof, rk (roof kind), stone, metal, win (window), glow (lit windows), plaza
export const AGE_STYLE = {
  1: { age: 1, wall: P.plaster, frame: P.timber, base: P.stone, roof: P.roof, roof2: P.thatch, rk: 'gable', stone: P.stone, stoneD: P.stoneD, trim: P.timber, metal: P.iron, win: '#3a2e24', glow: null, door: P.timberD },
  2: { age: 2, wall: P.brick, frame: P.whitewash, base: P.stoneL, roof: P.slate, roof2: P.slateD, rk: 'hip', stone: P.stoneL, stoneD: P.stone, trim: P.whitewash, metal: P.iron, win: '#2e3238', glow: null, door: '#3c3027' },
  3: { age: 3, wall: P.concrete, frame: P.concreteD, base: P.concreteD, roof: '#767c6e', roof2: P.olive, rk: 'quonset', stone: P.concrete, stoneD: P.concreteD, trim: P.olive, metal: P.iron, win: '#25292b', glow: null, door: P.oliveD },
  4: { age: 4, wall: P.panel, frame: P.panelD, base: P.concrete, roof: P.grey, roof2: P.tan, rk: 'flat', stone: P.concreteL, stoneD: P.concrete, trim: P.tan, metal: P.steel, win: P.glass, glow: null, door: '#4a4f52' },
  5: { age: 5, wall: P.dark, frame: P.darkL, base: P.darkD, roof: P.slateD, roof2: P.dark, rk: 'gothic', stone: P.dark, stoneD: P.darkD, trim: P.brass, metal: P.iron, win: '#1c1412', glow: P.ember, door: '#2a1e18' }
};
// Races (the style board; not in the game yet): the same materials, another cut. Orcs build crude and leaning in timber,
// hide and rusty iron with tusks and spikes; Elves slender and pale with green roofs and gold; Dwarves low, heavy stone with
// brass, chimneys and rune glow.
export const RACE_STYLE = {
  hum: {},
  orc: { squat: 1.12, lean: 0.06, spikes: true, wallK: [P.timber, P.earth, P.rust, P.iron, P.ironD], roofK: [P.leather, P.thatchD, P.rust, P.iron, P.darkD], trimK: P.bone, glowK: P.ember, rk: ['hide', 'hide', 'shed', 'shed', 'shed'] },
  elf: { slim: 0.82, tall: 1.25, curves: true, wallK: [P.stoneL, P.whitewash, P.stoneL, P.panel, P.stoneL], roofK: ['#3f7a5a', '#3f7a5a', '#2f6a5e', '#2f6a5e', '#2c5f6b'], trimK: P.gold, glowK: P.cyan, rk: ['leaf', 'leaf', 'leaf', 'dome', 'leaf'] },
  dwf: { squat: 1.25, low: 0.78, heavy: true, wallK: [P.stoneD, P.stone, P.stoneD, P.concreteD, P.darkL], roofK: [P.slateD, P.slateD, P.iron, P.ironD, P.darkD], trimK: P.brass, glowK: P.amber, rk: ['hip', 'hip', 'flat', 'flat', 'flat'] }
};
export function style(age, race = 'hum') {
  const s = Object.assign({}, AGE_STYLE[age] || AGE_STYLE[1]);
  const r = RACE_STYLE[race] || {};
  s.race = race; s.rs = r;
  if (r.wallK) { s.wall = r.wallK[age - 1]; s.roof = r.roofK[age - 1]; s.trim = r.trimK; s.rk = r.rk[age - 1]; if (age >= 3 || race === 'dwf') s.glow = r.glowK; }
  if (race === 'orc') { s.base = P.earthD; s.frame = P.timberD; }
  if (race === 'elf') { s.base = P.stoneL; s.frame = P.gold; }
  if (race === 'dwf') { s.base = P.stoneD; s.frame = P.brass; }
  return s;
}

// ---------------------------------------------------------------- shapes
function quonset(k, len, r, x, y, z, c, f = 0, along = 'x') {
  // CylinderGeometry with theta 0..PI is the +x half of a cylinder standing on y: lay it down along x, curved side up
  const g = new THREE.CylinderGeometry(r, r, len, 10, 1, false, 0, PI);
  g.rotateZ(PI / 2); if (along === 'z') g.rotateY(PI / 2);
  g.translate(x, y, z); k.add(g, c, f);
}
function dome(k, r, h, x, y, z, c, f = 0) { k.dome(r, h, x, y, z, c, 10, f); }
function windows(k, s, w, d, y, h, o = {}) {
  const n = Math.max(1, Math.round(w / (o.gap || 8))), c = s.glow || s.win, f = s.glow ? G : 0, ww = o.ww || 2.2, wh = o.wh || h;
  for (const zs of [-1, 1]) for (let i = 0; i < n; i++) {
    const x = -w / 2 + (i + 0.5) * w / n;
    k.box(ww, wh, 0.5, x, y, zs * (d / 2 + 0.05), c, f);
    if (s.age === 5 || s.rs.curves) k.pyr(ww, wh * 0.45, 0.55, x, y + wh, zs * (d / 2 + 0.05), c, f);
    if (s.age === 1 || s.age === 2) k.box(ww + 0.6, 0.5, 0.8, x, y - 0.4, zs * (d / 2 + 0.1), s.trim);
  }
}
function door(k, s, d, h, x, wide = 4.2) {
  k.box(0.6, h, wide, x + 0.2, 1.2, 0, s.door);
  if (s.age === 5 || s.rs.curves) k.pyr(0.6, wide * 0.6, wide, x + 0.2, 1.2 + h, 0, s.door);
  if (s.age === 1) k.box(0.8, 0.8, wide + 1, x + 0.3, 1.2 + h, 0, s.frame);
}
export function roof(k, s, w, d, y, kind) {
  kind = kind || s.rk;
  const along = w >= d, L = along ? w : d, D = along ? d : w, ro = along ? null : { ry: PI / 2 };
  switch (kind) {
    case 'gable': k.gable(L + 2.4, D * 0.6, D + 2.4, 0, y, 0, s.roof, 0, ro); break;
    case 'thatch': k.gable(L + 3, D * 0.7, D + 3.4, 0, y - 0.4, 0, P.thatch, 0, ro); break;
    case 'hip': k.hip(w + 2.2, Math.min(w, d) * 0.45, d + 2.2, 0, y, 0, s.roof); break;
    case 'quonset': k.box(w, 0.6, d, 0, y, 0, s.frame); break; // quonset halls draw their own vault
    case 'flat': k.box(w + 0.8, 1.2, d + 0.8, 0, y, 0, s.frame); k.box(w * 0.3, 2.0, d * 0.25, -w * 0.15, y + 1.2, d * 0.15, s.metal, ME); break;
    case 'gothic': {
      k.gable(L + 1.6, D * 0.78, D + 1.6, 0, y, 0, s.roof, 0, ro);
      for (const a of [-1, 1]) for (const b of [-1, 1]) { const x = a * (w / 2), z = b * (d / 2); k.box(1.6, 3.4, 1.6, x, y - 1, z, s.wall); k.cone(1.0, 4.6, x, y + 2.4, z, s.stoneD || s.wall, 4); }
      k.cone(0.55, 3.6, along ? L / 2 : 0, y + D * 0.78 - 0.6, along ? 0 : L / 2, P.gold, 4, ME); break;
    }
    case 'dome': dome(k, Math.min(w, d) * 0.55, Math.min(w, d) * 0.45, 0, y, 0, s.roof); k.cone(0.5, 4, 0, y + Math.min(w, d) * 0.45, 0, P.gold, 5, ME); break;
    case 'leaf': { // elvish: a curved, swept roof with up-turned eaves and a slender finial
      k.tbox(w + 5, d + 5, w * 0.5, d * 0.5, D * 0.35, 0, y, 0, s.roof);
      k.tbox(w * 0.55, d * 0.55, 0.4, 0.4, D * 0.5, 0, y + D * 0.35, 0, s.roof);
      for (const a of [-1, 1]) for (const b of [-1, 1]) k.cone(0.5, 3, a * (w / 2 + 2.4), y - 0.6, b * (d / 2 + 2.4), s.trim, 4, ME, { rz: a * -0.9, rx: b * 0.9 });
      k.cone(0.4, 6, 0, y + D * 0.85, 0, s.trim, 5, ME); break;
    }
    case 'hide': { // orcish: hides over a crooked ridge pole, tusks on the ends
      k.gable(L + 3, D * 0.8, D + 3, 0.6, y, 0, s.roof, 0, ro);
      for (const a of [-1, 1]) k.cone(0.7, 4.5, along ? a * (L / 2 + 1.5) : 0, y + D * 0.6, along ? 0 : a * (L / 2 + 1.5), P.bone, 5, 0, { rz: along ? a * -0.8 : 0, rx: along ? 0 : a * 0.8 });
      break;
    }
    case 'shed': { k.tbox(w + 2, d + 2, w + 2, d * 0.3, 3.4, 0, y, -d * 0.35, s.roof, ME); for (let i = -1; i <= 1; i++) k.cone(0.6, 3, i * w / 3, y + 3.4, -d / 2, P.ironD, 4, ME); break; }
  }
}
// banners and flags: a pole with a team flag (waves)
export function flag(k, x, y, z, h = 14, w = 7) {
  k.beam([x, y, z], [x, y + h, z], 0.55, P.timberD); k.ball(0.5, x, y + h + 0.3, z, P.gold, 0, ME);
  k.push().part(M.CLOTH, x, y + h - 0.4, z, 0); k.box(w, w * 0.6, 0.25, x + w / 2, y + h - 0.4 - w * 0.6, z, '#ffffff', T); k.pop();
}
function hangBanner(k, x, y, z, h = 7, w = 3.6, nx = 1) { k.push().part(M.CLOTH, x, y, z, 1); k.box(0.3, h, w, x + nx * 0.3, y - h, z, '#ffffff', T); k.box(0.4, 0.5, w + 0.6, x + nx * 0.3, y - 0.5, z, P.gold, ME); k.pop(); }

// a hall: plinth, walls with the Age's detailing, door on the front, windows on the long sides, roof. Returns the roof height.
export function hall(k, s, w, d, h, o = {}) {
  const rs = s.rs || {}, sq = rs.squat || 1, tl = (rs.tall || 1) * (rs.low || 1);
  w *= (rs.slim || 1) * (o.noRace ? 1 : 1); h *= tl;
  if (rs.squat && !o.noRace) { d *= Math.min(1.15, sq); }
  const y0 = 1.2;
  k.box(w + 1.6, y0, d + 1.6, 0, 0, 0, s.base);
  k.box(w, h, d, 0, y0, 0, o.wall || s.wall, o.wallF || 0);
  if (s.age === 1 && !rs.wallK) { // timber framing
    for (const a of [-1, 1]) for (const b of [-1, 1]) k.box(0.9, h, 0.9, a * (w / 2), y0, b * (d / 2), s.frame);
    for (const b of [-1, 1]) { k.box(w, 0.7, 0.4, 0, y0 + h * 0.55, b * (d / 2 + 0.1), s.frame); k.box(0.5, h * 0.6, 0.4, -w * 0.25, y0 + h * 0.05, b * (d / 2 + 0.1), s.frame, 0, { rz: 0.6 }); k.box(0.5, h * 0.6, 0.4, w * 0.25, y0 + h * 0.05, b * (d / 2 + 0.1), s.frame, 0, { rz: -0.6 }); }
  } else if (s.age === 2) { // stone quoins and a cornice
    for (const a of [-1, 1]) for (const b of [-1, 1]) for (let i = 0; i < Math.floor(h / 2.2); i++) k.box(i % 2 ? 1.8 : 1.1, 1.1, i % 2 ? 1.1 : 1.8, a * (w / 2), y0 + i * 2.2 + 0.3, b * (d / 2), s.trim);
    k.box(w + 0.8, 0.8, d + 0.8, 0, y0 + h - 0.8, 0, s.trim);
  } else if (s.age === 3) { k.box(w + 0.4, 0.9, d + 0.4, 0, y0 + h - 0.9, 0, s.frame); }
  else if (s.age === 4) { for (let x = -w / 2 + 4; x < w / 2 - 1; x += 4) for (const b of [-1, 1]) k.box(0.3, h, 0.3, x, y0, b * (d / 2 + 0.05), s.frame); k.box(w + 0.1, 1.6, d + 0.1, 0, y0 + h * 0.55, 0, s.win); }
  else if (s.age === 5) { // buttresses
    const n = Math.max(2, Math.round(w / 9));
    for (const b of [-1, 1]) for (let i = 0; i <= n; i++) { const x = -w / 2 + i * w / n; k.tbox(2.0, 3.2, 1.6, 1.2, h + 1.5, x, y0, b * (d / 2 + 1.2), s.stoneD || s.wall); k.cone(0.8, 2.8, x, y0 + h + 1.5, b * (d / 2 + 1.2), s.stoneD || s.wall, 4); }
  }
  if (rs.heavy) { k.box(w + 1.0, 1.4, d + 1.0, 0, y0 + h * 0.5, 0, s.trim, ME); if (s.glow) k.box(w + 1.1, 0.4, d + 1.1, 0, y0 + h * 0.5 + 0.5, 0, s.glow, G); }
  if (rs.spikes) for (let i = 0; i < 4; i++) k.cone(0.5, 3.2, -w / 2 + (i + 0.5) * w / 4, y0 + h * 0.75, d / 2 + 0.4, P.bone, 4, 0, { rx: 1.25 });
  if (!o.noWin && s.age !== 3) windows(k, s, w, d, y0 + h * (s.age === 4 ? 0.55 : 0.4), Math.min(3.4, h * 0.32));
  if (!o.noDoor) door(k, s, d, Math.min(h * 0.7, 7), w / 2, o.doorW || 4.2);
  const top = y0 + h;
  if (o.roof !== false) roof(k, s, w, d, top, o.roof);
  return top;
}
// a tower: round or square, its Age's top (cone, crenels, flat with rail, gothic spire)
export function tower(k, s, r, h, x = 0, z = 0, o = {}) {
  const rs = s.rs || {}; h *= (rs.tall || 1) * (rs.low || 1); r *= (rs.squat || 1) * (rs.slim || 1);
  const sq = o.square != null ? o.square : s.age >= 3, c = o.c || (s.age === 1 ? s.stone : s.wall);
  if (sq) k.tbox(r * 2, r * 2, r * 1.8, r * 1.8, h, x, 0, z, c); else k.cyl(r * 1.06, r * 0.94, h, x, 0, z, c, 9);
  if (!o.noWin) for (let i = 1; i < Math.floor(h / 9); i++) k.box(0.5, 2.4, 1.2, x + r * 0.95, i * 9, z, s.glow || s.win, s.glow ? G : 0);
  const top = o.top || (s.age === 1 ? 'cone' : s.age === 2 ? 'crenel' : s.age === 5 ? 'spire' : 'flat');
  if (rs.curves) { k.tbox(r * 2.6, r * 2.6, r * 0.4, r * 0.4, r * 3.2, x, h, z, s.roof); k.cone(0.4, 5, x, h + r * 3.2, z, s.trim, 5, ME); return h; }
  if (rs.spikes) { k.cyl(r * 1.3, r * 1.1, 1.4, x, h, z, s.roof, 7); for (let i = 0; i < 6; i++) { const a = i / 6 * PI * 2; k.cone(0.5, 3.4, x + Math.cos(a) * r * 1.2, h + 1, z + Math.sin(a) * r * 1.2, P.bone, 4, 0, { rz: -Math.cos(a) * 0.5, rx: Math.sin(a) * 0.5 }); } return h + 1.4; }
  if (top === 'cone') { k.cone(r * 1.35, r * 2.2, x, h, z, s.roof, 9); }
  else if (top === 'crenel') { k.cyl(r * 1.15, r * 1.15, 1.2, x, h, z, s.trim, 9); for (let i = 0; i < 8; i++) { const a = i / 8 * PI * 2; k.box(1.4, 1.6, 1.4, x + Math.cos(a) * r, h + 1.2, z + Math.sin(a) * r, s.trim); } }
  else if (top === 'spire') { k.box(r * 2.2, 1.2, r * 2.2, x, h, z, s.trim, ME); k.pyr(r * 2, r * 3.2, r * 2, x, h + 1.2, z, s.roof); k.cone(0.5, 3.6, x, h + 1.2 + r * 3.2, z, P.gold, 5, ME); for (const a of [-1, 1]) for (const b of [-1, 1]) k.cone(0.6, 3.4, x + a * r * 0.95, h + 1.2, z + b * r * 0.95, s.stoneD || s.wall, 4); }
  else { k.box(r * 2.1, 1.0, r * 2.1, x, h, z, s.frame); for (const a of [-1, 1]) k.box(r * 2.1, 1.2, 0.3, x, h + 1, z + a * r, s.metal, ME); }
  return h;
}
// a gun on a turntable: pivot (x, y, z); kind cannon | howitzer | mg | aa | beam | rail | missile
export function gun(k, s, x, y, z, kind = 'cannon', size = 1) {
  const c = s.age === 5 ? P.darkL : s.age === 4 ? P.tanD : s.age === 3 ? P.olive : s.age === 2 ? P.bronze : P.timber, sz = size;
  k.push().part(M.TURRET, x, y, z);
  if (kind === 'missile') { k.box(5 * sz, 2.4 * sz, 5 * sz, x, y, z, c); }
  else if (kind === 'beam' || kind === 'rail') { k.cyl(3.0 * sz, 3.4 * sz, 2.2 * sz, x, y, z, P.dark, 8); k.box(3.4 * sz, 3.4 * sz, 4 * sz, x, y + 2.2 * sz, z, P.darkL); }
  else if (kind === 'mg') k.box(3.0 * sz, 1.8 * sz, 2.6 * sz, x, y, z, c, ME);
  else k.cyl(2.6 * sz, 3.0 * sz, 2.0 * sz, x, y, z, s.age === 2 ? P.timber : c, 8);
  k.pop();
  k.push().part(M.BARREL, x, y, z);
  const by = y + (kind === 'beam' || kind === 'rail' ? 4 : 2) * sz;
  if (kind === 'howitzer') { k.box(4 * sz, 3 * sz, 3.4 * sz, x, y + 1.6 * sz, z, c); k.beam([x + 1, by + 1.4 * sz, z], [x + 12 * sz, by + 5 * sz, z], 1.4 * sz, shade(c, 0.85), ME, 7); }
  else if (kind === 'aa') { k.box(3.6 * sz, 2.2 * sz, 3.4 * sz, x, y + 1.6 * sz, z, c); for (const d of [-0.7, 0.7]) k.beam([x + 1, by + 1 * sz, z + d * sz], [x + 9 * sz, by + 8 * sz, z + d * sz], 0.7 * sz, shade(c, 0.8), ME, 6); }
  else if (kind === 'mg') k.beam([x + 1, by - 0.6 * sz, z], [x + 7 * sz, by - 0.5 * sz, z], 0.6 * sz, P.ironD, ME, 6);
  else if (kind === 'missile') { for (const a of [-1, 1]) for (const b of [0, 1]) k.beam([x - 2.4 * sz, by + 0.6 * sz + b * 1.6 * sz, z + a * 1.2 * sz], [x + 4.6 * sz, by + 3.6 * sz + b * 1.6 * sz, z + a * 1.2 * sz], 1.3 * sz, P.panel, 0, 6); }
  else if (kind === 'beam') { k.beam([x + 1, by, z], [x + 10 * sz, by, z], 1.3 * sz, P.brass, ME, 7); k.box(1.2 * sz, 1.2 * sz, 1.6 * sz, x + 10 * sz, by - 0.6 * sz, z, P.ember, G); }
  else if (kind === 'rail') { for (const d of [-0.8, 0.8]) k.box(14 * sz, 0.8 * sz, 0.6 * sz, x + 7 * sz, by - 0.4 * sz, z + d * sz, P.brass, ME); k.box(6 * sz, 0.6 * sz, 0.8 * sz, x + 6 * sz, by - 0.3 * sz, z, P.cyan, G); }
  else { k.beam([x, by, z], [x + 10 * sz, by + 0.6 * sz, z], 1.6 * sz, s.age === 2 ? P.bronze : shade(c, 0.85), ME, 8); }
  k.pop();
}
// earth and sandbag ring for guns, gabions for the Gunpowder Age, hesco for Modern
function sandbags(k, r, h, x = 0, z = 0, c = P.sandbag, open = 0.5) {
  const n = Math.round(r * 1.4);
  for (let i = 0; i < n; i++) { const a = i / n * PI * 2; if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < open) continue; for (let j = 0; j < h; j++) k.box(2.6, 1.1, 1.5, x + Math.cos(a) * r, j * 1.1, z + Math.sin(a) * r, j % 2 ? c : shade(c, 0.92), 0, { ry: -a + PI / 2 }); }
}
function gabions(k, r, x = 0, z = 0) { for (let i = -2; i <= 2; i++) { const a = i * 0.45; k.cyl(1.6, 1.6, 3.4, x + Math.cos(a) * r, 0, z + Math.sin(a) * r, P.plank, 7); k.cyl(1.7, 1.7, 0.3, x + Math.cos(a) * r, 3.4, z + Math.sin(a) * r, P.earth, 7); } }
function hesco(k, len, x, z, along = 'z') { const n = Math.round(len / 3.2); for (let i = 0; i < n; i++) { const p = -len / 2 + (i + 0.5) * len / n; if (along === 'z') k.box(3.1, 4.2, 3.1, x, 0, z + p, P.tan); else k.box(3.1, 4.2, 3.1, x + p, 0, z, P.tan); } }
function crates(k, x, z, n = 3, c = P.plank) { for (let i = 0; i < n; i++) k.box(2.6, 2.6, 2.6, x + (i % 2) * 2.8, Math.floor(i / 2) * 2.6, z + (i % 3) * 0.6, c); }
function barrels(k, x, z, n = 3, c = P.timber) { for (let i = 0; i < n; i++) k.cyl(1.1, 1.1, 2.6, x + i * 2.3, 0, z, c, 7); }
function skull(k, x, y, z, s = 1) { k.ball(1.2 * s, x, y, z, P.bone, 0); k.box(0.5 * s, 0.5 * s, 0.5 * s, x + 1.0 * s, y - 0.1 * s, z + 0.45 * s, '#141414'); k.box(0.5 * s, 0.5 * s, 0.5 * s, x + 1.0 * s, y - 0.1 * s, z - 0.45 * s, '#141414'); }
function brazier(k, x, z, y = 0, s) { k.cyl(0.4, 0.4, 3.4, x, y, z, P.ironD, 5, ME); k.cyl(1.4, 0.8, 1.0, x, y + 3.4, z, P.ironD, 6, ME); k.ball(0.9, x, y + 4.6, z, (s && s.glow) || P.ember, 0, G); }
function stack(k, s, x, z, h = 18, r = 1.8) { k.cyl(r, r * 1.15, h, x, 0, z, s.age >= 3 ? P.concreteD : P.brickD, 8); k.cyl(r * 1.2, r * 1.2, 1, x, h, z, s.age === 5 ? P.brass : P.ironD, 8, ME); if (s.age === 5) skull(k, x + r + 0.6, h * 0.7, z, 0.9); }
function antenna(k, x, z, h, y = 0) { k.beam([x, y, z], [x, y + h, z], 0.3, '#333'); k.ball(0.45, x, y + h, z, P.red, 0, G); }
function dish(k, x, y, z, r = 5, spin = 0) { k.push().part(spin ? M.SPIN : M.STATIC, x, y, z, spin); k.beam([x, y, z], [x, y + 3, z], 0.8, P.steel); k.dome(r, r * 0.4, x + 1, y + 3 + r * 0.3, z, P.panel, 10, 0, { rz: -PI / 2 + 0.5 }); k.pop(); }
function strip(k, len, w, x = 0, z = 0, c = P.concreteD) { k.box(len, 0.5, w, x, 0, z, c); for (let i = 0; i < len / 6; i++) k.box(2.4, 0.6, 0.5, x - len / 2 + 3 + i * 6, 0, z, '#e8e4d8'); }

// ---------------------------------------------------------------- by category
// spawners: a hall dressed for what it sends out
const UNIT_KIND = {
  spearman: 'inf', swordsman: 'inf', archer: 'range', crossbow: 'range', knight: 'cav', scout: 'cav', priest: 'chapel', drummer: 'aura', stormmage: 'mage',
  pikeman: 'inf', musketeer: 'inf', sharpshooter: 'range', grenadier: 'inf', fieldgun: 'yard', cuirassier: 'cav', airship: 'shed', skiff: 'mast', surgeon: 'tent', colours: 'aura', galvanist: 'mage', balloon: 'mast',
  rifleman: 'inf', mg: 'inf', bazooka: 'inf', mortar: 'pit', tank: 'garage', fighter: 'air', bomber: 'air', medic: 'tent', radioteam: 'aura', coiltrooper: 'mage', recon: 'air', stratbomber: 'air',
  mechinf: 'inf', fireteam: 'inf', atgm: 'inf', mlrs: 'garage', mbt: 'garage', jet: 'air', strikejet: 'air', heli: 'pad', traumamedic: 'tent', droneop: 'aura', pulsetrooper: 'mage',
  skygun: 'skyyard', flaktrack: 'skyyard', adtrack: 'skyyard', hosanna: 'skyyard',
  warden: 'inf', litany: 'inf', lance: 'inf', choir: 'garage', ossuary: 'garage', sepulchre: 'vault', cherub: 'roost', requiem: 'air', seraph: 'roost', anointer: 'chapel', cantor: 'aura', anchorite: 'mage'
};
function spawner(k, s, d) {
  const kind = UNIT_KIND[d.unit] || 'inf', A = s.age;
  if (kind === 'cav') { // a long low stable, a paddock fence, hay
    hall(k, s, 30, 16, 7.5, { roof: A === 1 ? 'thatch' : null }); for (let i = 0; i < 5; i++) k.box(0.6, 3.2, 0.6, -14 + i * 7, 0, 13, P.timber); k.box(30, 0.6, 0.4, -0.5, 2.4, 13, P.timber); k.cyl(1.6, 1.6, 2.2, 12, 0, -12, P.thatch, 8, 0, { rx: PI / 2, at: [0, -1.1, 0] }); flag(k, -15, 0, -11, 16);
  } else if (kind === 'air' || kind === 'shed') { // a hangar and a strip out front
    const L = 30;
    if (A === 2) { quonset(k, L, 9, -2, 0, 0, P.plank); k.box(0.6, 10, 16, -17, 0, 0, P.timber); }
    else if (A === 5) { hall(k, s, L, 18, 12, { noDoor: true }); k.box(0.6, 10, 10, L / 2, 1.2, 0, '#141010'); }
    else { quonset(k, L, 10, -2, 0, 0, A === 3 ? '#7b8170' : P.panelD); k.box(0.6, 9, 14, 13, 0, 0, '#2c2f30'); }
    strip(k, 40, 8, 0, 14, A === 2 ? P.earth : P.concreteD); flag(k, -16, 0, -12, 18);
    if (A >= 3) antenna(k, -12, -10, 14);
  } else if (kind === 'pad') { k.cyl(16, 16, 0.8, 0, 0, 0, P.concreteD, 16); k.torus(12, 0.4, 0, 0.8, 0, '#e8e4d8', 16); k.box(8, 0.3, 1.2, 0, 0.8, 0, '#e8e4d8'); k.box(1.2, 0.3, 8, -3.4, 0.8, 0, '#e8e4d8'); k.box(1.2, 0.3, 8, 3.4, 0.8, 0, '#e8e4d8'); k.push().at(-14, 0, -12); hall(k, s, 10, 8, 6, { noWin: true }); k.pop(); antenna(k, 14, -12, 12); flag(k, 14, 0, 12, 14); }
  else if (kind === 'roost') { tower(k, s, 6, 34); for (let i = 0; i < 3; i++) { const a = i * 2.1; k.box(8, 1.0, 5, Math.cos(a) * 9, 14 + i * 7, Math.sin(a) * 9, P.darkL, 0, { ry: -a }); } hangBanner(k, 6.2, 30, 0, 9, 4); }
  else if (kind === 'garage') { // a vehicle shop with a big door
    if (A === 5) { hall(k, s, 30, 22, 14, { doorW: 12 }); k.box(0.6, 11, 12, 15.3, 1.2, 0, '#150f0d'); stack(k, s, -10, -8, 26, 2); stack(k, s, -10, 8, 22, 1.8); }
    else { hall(k, s, 30, 22, 11, { noDoor: true, roof: A === 3 ? 'gable' : null }); k.box(0.6, 8.5, 13, 15.2, 1.2, 0, A === 4 ? '#55595c' : '#4b4a40'); for (let y = 2; y < 9; y += 1.4) k.box(0.7, 0.25, 13, 15.3, y, 0, '#3c3c38'); }
    crates(k, -10, 14, 3); flag(k, -15, 0, -13, 16);
  } else if (kind === 'skyyard') { // the anti-air escorts' shed, with a gun raised to the sky in a ring of sandbags beside it
    if (A === 2) hall(k, s, 22, 14, 8, {});
    else if (A === 5) { hall(k, s, 26, 20, 12, { doorW: 10 }); k.box(0.6, 10, 10, 13.3, 1.2, 0, '#150f0d'); }
    else { hall(k, s, 26, 20, 10, { noDoor: true, roof: A === 3 ? 'gable' : null }); k.box(0.6, 8, 12, 13.2, 1.2, 0, A === 4 ? '#55595c' : '#4b4a40'); }
    const gx = 6, gz = 15, gc = A === 2 ? P.bronze : A === 5 ? P.brass : '#2a2b28', e = 1.0;
    sandbags(k, 5.4, 2, gx, gz, A === 5 ? P.darkL : P.sandbag, 0.6);
    k.cyl(2.0, 2.2, 1.6, gx, 0, gz, A === 5 ? P.dark : P.iron, 8, ME);
    for (const z of A === 2 ? [0] : [-0.9, 0.9]) k.beam([gx, 2.6, gz + z], [gx + Math.cos(e) * 11, 2.6 + Math.sin(e) * 11, gz + z], A === 2 ? 1.4 : 0.8, gc, ME, 6);
    if (A === 5) k.torus(1.4, 0.3, gx + Math.cos(e) * 11, 2.6 + Math.sin(e) * 11, gz, P.gold, 10, ME, { rz: e - PI / 2 });
    if (A >= 4) antenna(k, -11, -8, 20, A === 5 ? 12 : 10);
    flag(k, -12, 0, 12, 16);
  } else if (kind === 'yard') { hall(k, s, 22, 14, 8, {}); k.push().at(6, 0, 12); for (const z of [-3, 3]) { k.beam([-4, 2.6, z], [5, 3.2, z], 1.6, P.bronze, ME, 7); k.cyl(2.2, 2.2, 0.8, -1, 2.2, z + 1.2, P.timberD, 8, 0, { rx: PI / 2 }); } k.pop(); k.box(0.6, 3, 30, 15, 0, 0, P.timber); flag(k, -12, 0, -12, 16); }
  else if (kind === 'pit') { sandbags(k, 10, 3, 2, 0, P.sandbag, 0); k.cyl(9, 9, 0.6, 2, 0, 0, P.earthD, 12); k.beam([2, 0.6, 0], [5, 7, 0], 1.2, '#4a5236', ME, 8); k.push().at(-12, 0, -8); hall(k, s, 12, 10, 7, { noWin: true }); k.pop(); flag(k, -14, 0, 10, 14); }
  else if (kind === 'tent') { for (const [x, z] of [[-6, -6], [6, 5]]) { k.gable(14, 8, 10, x, 0, z, A === 5 ? P.linen : '#efeadb'); k.box(0.3, 3, 3, x + 7, 0, z, '#ffffff', T); } k.box(3, 0.4, 0.9, 14, 6.2, -6, P.red); k.box(0.9, 0.4, 3, 14, 6.2, -6, P.red); flag(k, -14, 0, 12, 14); }
  else if (kind === 'chapel') { hall(k, s, 22, 13, 9, {}); const ty = tower(k, s, 4, 20, -12, 0, { top: A === 1 ? 'cone' : A === 5 ? 'spire' : 'cone' }); k.box(0.5, 2.8, 0.5, -12, ty + (A === 5 ? 16 : 9), 0, P.gold, ME); hangBanner(k, 11.6, 9, -4, 6, 3); }
  else if (kind === 'mage') { hall(k, s, 18, 14, 8, {}); const h = tower(k, s, 5, 24, -9, 0, { top: 'flat' }); k.ball(2.4, -9, h + 4, 0, A === 4 ? P.violet : A === 5 ? P.ember : P.cyan, 1, G); for (let i = 0; i < 3; i++) k.torus(3.2 + i * 0.8, 0.25, -9, h + 1.4 + i * 1.4, 0, P.brass, 12, ME); }
  else if (kind === 'aura') { hall(k, s, 24, 15, 9, {}); for (const z of [-5, 5]) flag(k, 13, 0, z, 18, 8); if (A >= 3) antenna(k, -10, 0, 20, 10); }
  else if (kind === 'vault') { hall(k, s, 26, 22, 10, { noDoor: true }); k.box(0.6, 12, 12, 13.4, 1.2, 0, '#141010'); for (const z of [-7, 7]) { k.box(2.4, 14, 2.4, 14, 1.2, z, P.dark); skull(k, 15.4, 12, z, 1.2); } k.pyr(10, 8, 10, -4, 11.2, 0, P.darkL); k.cone(0.5, 4, -4, 19, 0, P.gold, 5, ME); }
  else if (kind === 'range') { hall(k, s, 20, 12, 8, {}); for (const z of [-8, 0, 8]) { k.box(0.8, 5, 0.8, 16, 0, z, P.timber); k.cyl(2.2, 2.2, 0.6, 16.5, 5.4, z, '#e9dfc8', 10, 0, { rz: PI / 2, at: [0, 0, 0] }); k.cyl(1.2, 1.2, 0.7, 16.6, 5.4, z, P.cloth, 10, 0, { rz: PI / 2, at: [0, 0, 0] }); } flag(k, -12, 0, -10, 15); }
  else if (kind === 'mast') { // a mooring or balloon mast
    for (const [x, z] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) k.beam([x, 0, z], [x * 0.3, 30, z * 0.3], 0.6, s.age >= 3 ? P.steel : P.timber);
    k.box(3, 2, 3, 0, 30, 0, P.iron, ME); for (let y = 6; y < 30; y += 6) k.box(6 - y * 0.12, 0.4, 6 - y * 0.12, 0, y, 0, P.timberD);
    k.push().at(-10, 0, 10); hall(k, s, 12, 10, 7, { noWin: true }); k.pop(); flag(k, 10, 0, -10, 14);
  } else { // infantry: barracks with a weapon rack and a training dummy
    if (A === 3) { quonset(k, 26, 9, 0, 0, -4, '#7b8170'); k.box(0.5, 7, 7, 13, 0, -4, P.oliveD); k.gable(12, 6, 8, -6, 0, 11, P.canvas); sandbags(k, 4, 2, 10, 12, P.sandbag, 1.2); }
    else if (A === 4) { hall(k, s, 26, 16, 9, {}); hesco(k, 18, 16, 6); }
    else { hall(k, s, 26, 16, 10, {}); }
    for (let i = 0; i < 4; i++) k.beam([-12 + i * 1.6, 0, 11], [-12 + i * 1.6 + 0.6, 8, 11.6], 0.4, A <= 2 ? P.timber : P.ironD);
    k.box(0.8, 5, 0.8, 9, 0, 12, P.timber); k.box(3, 0.6, 0.6, 9, 4, 12, P.timber); k.ball(1.0, 9, 5.8, 12, P.thatch, 0);
    if (A === 5) { brazier(k, 14, 9, 0, s); brazier(k, 14, -9, 0, s); hangBanner(k, 13.4, 12, 0, 8, 4); } else flag(k, 13, 0, -10, 16);
  }
}
// economy
function econ(k, s, d, key) {
  const A = s.age;
  if (key === 'village') { for (const [x, z, r] of [[-8, -7, 0.2], [7, -8, -0.3], [-2, 8, 1.7]]) { k.push().at(x, 0, z).rot(0, r, 0); hall(k, s, 12, 9, 5.5, { roof: 'thatch' }); k.pop(); } k.cyl(2, 2, 1.6, 9, 0, 8, P.stone, 8); k.box(0.4, 4, 0.4, 7.6, 1.6, 8, P.timber); k.box(0.4, 4, 0.4, 10.4, 1.6, 8, P.timber); k.gable(4, 1.6, 4, 9, 5.6, 8, P.roof); }
  else if (key === 'quarry') { k.cyl(12, 9, 2, 0, 0, 0, P.stoneD, 9); k.cyl(8, 8, 0.4, 0, 2, 0, '#5d554a', 9); for (let i = 0; i < 6; i++) k.box(3 + (i % 3), 2.4, 2.6, -12 + i * 4.4, 0, 13 - (i % 2) * 3, P.stoneL, 0, { ry: i }); k.beam([10, 0, -10], [4, 18, -4], 0.9, P.timber); k.beam([10, 0, -10], [14, 0, -4], 0.9, P.timber); k.beam([4, 18, -4], [0, 10, 0], 0.2, P.rope); }
  else if (key === 'milltown') { tower(k, s, 5.5, 20, -4, 0, { square: false, c: P.whitewash, top: 'cone', noWin: true }); k.push().part(M.PROP, 1.2, 17, 0, 2); for (let i = 0; i < 4; i++) { const a = i * PI / 2; k.push().at(1.2, 17, 0).rot(a, 0, 0); k.box(0.4, 13, 3.2, 0, 0, 1.4, P.linen); k.box(0.6, 13, 0.6, 0, 0, 0, P.timber); k.pop(); } k.pop(); for (const [x, z] of [[10, -10], [10, 9]]) { k.push().at(x, 0, z); hall(k, s, 10, 8, 5, {}); k.pop(); } }
  else if (key === 'ironworks') { hall(k, s, 24, 16, 9, { roof: 'gable' }); stack(k, s, -8, -10, 26, 2.2); stack(k, s, 4, -10, 20, 1.8); k.box(4, 3, 4, 13, 0, 9, P.brickD); k.box(2.4, 1.2, 1.2, 15.4, 1.2, 9, P.ember, G); }
  else if (key === 'generator') { hall(k, s, 24, 16, 10, { roof: 'flat' }); stack(k, s, -6, -12, 24, 2.2); stack(k, s, 4, -12, 24, 2.2); for (let i = 0; i < 3; i++) k.cyl(2.4, 2.4, 6, -10 + i * 6, 0, 12, '#6f7564', 8); }
  else if (key === 'oremine') { for (const [x, z] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) k.beam([x, 0, z], [x * 0.4, 24, z * 0.4], 0.9, P.iron, ME); k.push().part(M.PROP, 0, 25, 0, 3); k.cyl(3.4, 3.4, 0.6, 0, 22, 0, P.ironD, 10, ME, { rx: PI / 2, at: [0, 0, 0] }); k.pop(); k.cone(10, 8, 9, 0, 9, '#5d554a', 7); k.push().at(-10, 0, -10); hall(k, s, 12, 10, 7, { roof: 'gable' }); k.pop(); }
  else if (key === 'powerplant') { k.cyl(10, 7.4, 24, -4, 0, -2, P.concreteL, 14); k.cyl(7.6, 7.6, 0.6, -4, 24, -2, P.concreteD, 14); k.push().at(9, 0, 9); hall(k, s, 14, 12, 9, {}); k.pop(); }
  else if (key === 'refinery') { for (const [x, z, r, h] of [[-9, -8, 5, 8], [3, -9, 4, 7], [-6, 8, 4.4, 10]]) { k.cyl(r, r, h, x, 0, z, P.panel, 12); k.dome(r, 1.6, x, h, z, P.panelD, 10); } k.cyl(0.9, 0.9, 26, 12, 0, 8, P.steel, 6, ME); k.ball(1.3, 12, 27, 8, P.ember, 0, G); k.beam([-9, 4, -8], [12, 4, 8], 0.8, P.steel, ME); k.beam([3, 3, -9], [12, 3, 8], 0.8, P.steel, ME); }
  else if (key === 'fusion') { k.cyl(13, 13, 3, 0, 0, 0, P.dark, 12); dome(k, 11, 12, 0, 3, 0, P.darkL); for (let i = 0; i < 3; i++) k.torus(12 - i * 2.4, 0.5, 0, 6 + i * 3.4, 0, P.cyan, 16, G); for (let i = 0; i < 4; i++) { const a = i * PI / 2 + 0.4; k.box(2.6, 16, 2.6, Math.cos(a) * 13, 0, Math.sin(a) * 13, P.dark); k.cone(1.6, 4, Math.cos(a) * 13, 16, Math.sin(a) * 13, P.darkL, 4); skull(k, Math.cos(a) * 14.4, 12, Math.sin(a) * 14.4, 1); } k.cone(0.6, 5, 0, 15, 0, P.gold, 5, ME); }
  else if (key === 'relicfoundry') { hall(k, s, 24, 16, 11, {}); stack(k, s, -8, -11, 28, 2.2); stack(k, s, 2, -11, 24, 2); k.box(6, 4, 6, 12, 0, 10, P.dark); k.box(3, 2, 0.6, 12, 1, 13.2, P.ember, G); }
  else { hall(k, s, 22, 16, 9, {}); stack(k, s, -8, -10, 18); }
}
// support (doctrines) and faith
const FAITH_SIZE = { temple: 0.8, abbey: 0.95, church: 1.0, cathedral: 1.15, basilica: 1.3 };
// a signal mast with its yard and pennants, foot at (x, y, z); an anchor on a plinth, broad side to the front
function mast(k, A, x, y, z, h = 17) {
  const c = A >= 3 ? P.steel : P.timberD, f = A >= 3 ? ME : 0, b = y + h - 4.5;
  k.beam([x, y, z], [x, y + h, z], 0.5, c, f); k.beam([x, b, z - 5], [x, b, z + 5], 0.32, c, f);
  hangBanner(k, x, b - 0.2, z - 3.6, 3.4, 1.6); hangBanner(k, x, b - 0.2, z + 3.6, 3.4, 1.6); flag(k, x, y + h, z, 3, 3.6);
}
function anchor(k, A, x, z, base) { // shank, stock, ring, arms and flukes
  const c = A === 5 ? P.brass : P.ironD;
  k.box(2.6, 0.8, 4.2, x, 0, z, base); k.beam([x, 0.8, z], [x, 8.4, z], 0.42, c, ME); k.box(0.5, 0.5, 4.6, x, 7.2, z, P.timberD);
  k.torus(0.9, 0.22, x, 9.2, z, c, 8, ME, { rz: PI / 2 });
  for (const b of [-1, 1]) { k.beam([x, 1.6, z], [x, 3.6, z + b * 2.8], 0.36, c, ME); k.cone(0.5, 1.3, x, 3.4, z + b * 2.9, c, 4, ME, { rx: -b * 0.5 }); }
}
// the war council line (sim WAR_B): its map table, in front of the hall, and two tall standards behind. The table is the Age's own:
// a trestle with a painted map and blocks of soldiers, the staff's cloth-covered table with a globe and a spyglass, a sand table
// under a camouflage net, a lit console with a wall of screens, and a stone dais with the battle burning above it.
export const WAR_KEYS = new Set(['warcouncil', 'staffcollege', 'generalstaff', 'jointcommand', 'warconclave']);
function warTable(k, A, x, y, z) {
  const men = (h, s, own, foe) => { // the two armies on the map: ours in team colour, theirs dark
    for (const [i, j] of [[-3, -2.2], [-3.2, 0.4], [-1.6, 1.8], [-1.2, -0.8]]) k.box(s, s * 1.3, s, x + i, h, z + j, own, own === '#ffffff' ? T : G);
    for (const [i, j] of [[2.6, -1.6], [3.1, 1.2], [1.4, 2.4]]) k.cone(s * 0.75, s * 1.8, x + i, h, z + j, foe, 4, A >= 4 ? G : 0);
  };
  if (A === 1 || A === 2) {
    const top = y + 4;
    if (A === 1) for (const a of [-3.6, 3.6]) for (const b of [-1, 1]) k.beam([x + a, y, z + b * 2.8], [x + a, top, z + b * 1.2], 0.5, P.timberD);
    else { k.tbox(11.4, 8.4, 11, 8, 4, x, y, z, '#3d4a63'); k.box(11.2, 0.5, 0.3, x, y + 0.6, z + 4.2, P.gold, ME); k.box(0.3, 0.5, 8.2, x + 5.65, y + 0.6, z, P.gold, ME); }
    k.box(11, 0.5, 8, x, top, z, P.timber); k.box(10.2, 0.16, 7.2, x, top + 0.5, z, '#d9c79a');
    k.box(4, 0.1, 6.6, x - 2.6, top + 0.66, z, '#8fa866'); k.box(3, 0.1, 5, x + 3, top + 0.66, z - 0.6, '#a9975e'); k.box(0.8, 0.12, 7.1, x + 0.6, top + 0.68, z, '#5f93b3', 0, { ry: 0.25 });
    men(top + 0.7, 0.9, '#ffffff', '#2b2320');
    if (A === 1) { k.box(0.5, 6.4, 0.5, x + 7, y, z - 4.4, P.timberD); k.box(1.3, 1.6, 1.3, x + 7, y + 6.2, z - 4.4, P.amber, G); k.cone(1.2, 1, x + 7, y + 7.8, z - 4.4, P.ironD, 4, ME); }
    else { k.cyl(0.35, 0.9, 3, x + 8.6, y, z - 3.4, P.timberD, 6); k.torus(2.1, 0.2, x + 8.6, y + 5, z - 3.4, P.gold, 12, ME, { rx: 0.5 }); k.ball(1.75, x + 8.6, y + 5, z - 3.4, '#6f9fb8', 1); // globe
      for (const a of [0, 2.1, 4.2]) k.beam([x - 8.4, y + 5, z + 2], [x - 8.4 + Math.cos(a) * 1.8, y, z + 2 + Math.sin(a) * 1.8], 0.25, P.timberD); k.beam([x - 9.6, y + 4.6, z + 2], [x - 5.8, y + 6.2, z + 2], 0.6, P.bronze, ME, 7); } // spyglass
  } else if (A === 3) {
    k.box(12, 3.4, 9, x, y, z, P.oliveD); k.box(11, 0.5, 8, x, y + 3.2, z, '#b8a06a'); for (const [i, j, r, h] of [[-3.4, 2, 1.9, 1.2], [3.6, -2, 2.2, 1.6], [0.4, 2.6, 1.4, 0.8]]) k.cone(r, h, x + i, y + 3.7, z + j, '#8d8a55', 7);
    men(y + 3.7, 0.85, '#ffffff', '#3a2f2a');
    for (const a of [-1, 1]) for (const b of [-1, 1]) k.beam([x + a * 7.6, y, z + b * 6], [x + a * 7, y + 10, z + b * 5.4], 0.4, P.timberD);
    for (let i = 0; i < 5; i++) k.box(3.1, 0.25, 11.6, x - 6 + i * 3, y + 10 - Math.abs(i - 2) * 0.35, z, i % 2 ? '#5c6642' : '#737a4e', 0, { rz: (2 - i) * 0.08 });
  } else if (A === 4) {
    k.tbox(12, 8, 11, 7, 3.6, x, y, z, P.panelD); k.box(11.4, 0.5, 7.4, x, y + 3.6, z, P.dark); k.box(10.4, 0.16, 6.4, x, y + 4.1, z, '#1c566f', G);
    men(y + 4.3, 0.8, P.cyan, P.red);
    k.box(0.7, 7.4, 13, x - 8.2, y + 2.6, z, P.dark, ME); for (const b of [-4.2, 0, 4.2]) { k.box(0.2, 2.9, 3.7, x - 7.8, y + 6.6, z + b, b ? '#2f86a8' : '#3fa06a', G); k.box(0.2, 2.9, 3.7, x - 7.8, y + 3.2, z + b, b ? '#2c6f8c' : '#2f86a8', G); }
  } else {
    k.cyl(8, 7.4, 1.4, x, y, z, P.darkD, 10); k.cyl(6.2, 5.4, 2.4, x, y + 1.4, z, P.dark, 10); k.torus(5.6, 0.35, x, y + 3.8, z, P.brass, 14, ME); k.cyl(5, 5, 0.2, x, y + 3.8, z, P.ember, 12, G);
    men(y + 4.6, 1.0, P.gold, P.red);
    for (const [r, h] of [[4.6, 8.4], [3.2, 10.2], [1.7, 11.8]]) k.torus(r, 0.18, x, y + h, z, P.amber, 14, G); k.cone(0.8, 2, x, y + 12.2, z, P.gold, 4, ME);
    for (const a of [-1, 1]) for (const b of [-1, 1]) { k.box(1.2, 6.4, 1.2, x + a * 5.4, y, z + b * 5.4, P.dark); k.cone(0.7, 1.4, x + a * 5.4, y + 6.4, z + b * 5.4, P.ember, 5, G); }
  }
}
function standards(k, A, x, z, h) { for (const b of [-1, 1]) { const c = A >= 3 ? P.steel : P.timberD; k.beam([x, 0, z + b * 5], [x, h, z + b * 5], 0.6, c, A >= 3 ? ME : 0); k.box(0.5, 0.5, 5.2, x + 0.3, h - 1.4, z + b * 5, P.gold, ME); hangBanner(k, x + 0.2, h - 1.6, z + b * 5, 11, 4.6); k.cone(0.9, 2.4, x, h, z + b * 5, P.gold, 4, ME); } }
export const NAVY_KEYS = new Set(['harborguild', 'admiralty', 'navaloffice', 'fleetcommand', 'fleetreliquary']); // sim NAVY_B
function church(k, s, size) {
  const A = s.age, sz = size;
  if (A === 1) { // a small stone temple: columns round a fire
    k.box(28 * sz, 2, 20 * sz, 0, 0, 0, s.stoneD); for (let i = 0; i < 6; i++) for (const z of [-7, 7]) k.cyl(1.2, 1.2, 10, -12 + i * 4.8, 2, z * sz, P.stoneL, 8);
    k.box(28 * sz, 1.6, 18 * sz, 0, 12, 0, P.stoneL); k.gable(29 * sz, 5, 19 * sz, 0, 13.6, 0, s.roof); brazier(k, 0, 0, 2, s); return;
  }
  const w = 30 * sz, d = 16 * sz, h = 13 * sz;
  hall(k, s, w, d, h, { roof: A === 5 ? 'gothic' : 'gable' });
  const th = tower(k, s, 4.4 * sz, (A === 2 ? 24 : 30) * sz, w / 2 - 2, 0, { square: true, top: A === 5 ? 'spire' : A >= 3 ? 'spire' : 'cone', c: s.stone });
  if (A >= 4) tower(k, s, 4.4 * sz, 30 * sz, w / 2 - 2, d / 2 - 1, { square: true, top: 'spire', c: s.stone });
  if (A === 5) { dome(k, 7 * sz, 7 * sz, -w / 4, h + 1.2, 0, P.darkL); for (let i = 0; i < 4; i++) skull(k, w / 2 + 1.4, 4 + i * 2.6, -4 + i * 2.6, 0.9); brazier(k, w / 2 + 4, 7, 0, s); brazier(k, w / 2 + 4, -7, 0, s); }
  k.torus(2.4, 0.4, w / 2 + 2.3, h * 0.75, 0, s.glow || P.stoneL, 12, s.glow ? G : 0, { rz: PI / 2 });
}
function support(k, s, d, key) {
  if (FAITH_SIZE[key]) return church(k, s, FAITH_SIZE[key]);
  const A = s.age;
  if (key === 'smith' || key === 'gunsmith' || key === 'workshop' || key === 'deflab' || key === 'relicforge') { hall(k, s, 22, 15, 8, {}); stack(k, s, -7, -9, A === 5 ? 22 : 16, 1.8); k.box(3, 2, 1.6, 13, 0, 8, P.ironD, ME); k.box(1.8, 1.0, 1.8, 13, 2, 8, P.ember, G); return; }
  if (key === 'drill' || key === 'paradeground' || key === 'camp' || key === 'tcenter') { k.box(36, 0.5, 32, 0, 0, 0, A >= 3 ? P.concreteD : P.earth); k.push().at(-11, 0, -9); hall(k, s, 12, 10, 7, {}); k.pop(); for (let i = 0; i < 4; i++) { k.box(0.8, 5, 0.8, 4 + (i % 2) * 7, 0.5, -4 + Math.floor(i / 2) * 9, P.timber); k.ball(1.1, 4 + (i % 2) * 7, 6.4, -4 + Math.floor(i / 2) * 9, P.thatch, 0); } flag(k, 14, 0, 12, 18); return; }
  if (key === 'counting' || key === 'exchange' || key === 'bonds' || key === 'logistics' || key === 'exchequer') { // a counting house: columns in front
    const top = hall(k, s, 22, 16, 11, { roof: A === 2 ? 'gable' : null });
    if (A <= 2 || A === 5) { for (let i = 0; i < 4; i++) k.cyl(1.0, 1.0, top - 1.2, 12, 1.2, -6 + i * 4, A === 5 ? P.darkL : P.stoneL, 8); k.gable(4, 3, 18, 12.4, top, 0, A === 5 ? P.darkL : P.stoneL, 0, { ry: PI / 2 }); }
    crates(k, -12, 10, 3, A >= 3 ? P.olive : P.plank); return;
  }
  if (NAVY_KEYS.has(key)) { // the ships' support building: an office with a signal mast and pennants, and an anchor by its door
    const top = hall(k, s, 22, 15, A === 5 ? 11 : 9, {}), mx = -7, mz = -3;
    mast(k, A, mx, top, mz);
    if (A === 3) antenna(k, mx + 4, mz + 4, 9, top); else if (A === 4) dish(k, mx + 6, top, mz + 5, 2.6, 1); else if (A === 5) { brazier(k, 13.5, -6, 0, s); skull(k, 12.2, top - 2, 0, 1.2); }
    anchor(k, A, 13.6, 5.4, s.base);
    if (A <= 2) { k.cyl(0.7, 0.7, 2, 11, 0, -6.5, P.timberD, 6); k.torus(0.9, 0.3, 11, 2.2, -6.5, P.rope, 8); } else crates(k, 9, -9, 2, A >= 3 ? P.olive : P.plank); // a bollard with rope, or stores
    return;
  }
  if (WAR_KEYS.has(key)) { k.push().at(-6, 0, -5); hall(k, s, 20, 14, A === 5 ? 11 : 9, {}); k.pop(); standards(k, A, -17, 10, 24); warTable(k, A, 9, 0, 11); if (A >= 3) antenna(k, -12, -8, 12, 10); return; } // the war council line
  if (key === 'sermon') { tower(k, s, 6, 34); for (let i = 0; i < 4; i++) { const a = i * PI / 2; k.cyl(0.6, 2.6, 3.4, Math.cos(a) * 6, 26, Math.sin(a) * 6, P.brass, 8, ME, { rz: -Math.cos(a) * 1.3, rx: Math.sin(a) * 1.3 }); } hangBanner(k, 6.2, 22, 0, 8, 4); return; }
  // engineers, fortification bureaus, commands, sanctums: a hall with a crane or antennas
  hall(k, s, 24, 16, 10, {});
  if (A <= 2) { k.beam([-14, 0, -12], [-6, 22, -6], 0.9, P.timber); k.beam([-6, 22, -6], [4, 20, -2], 0.7, P.timber); k.beam([4, 20, -2], [4, 12, -2], 0.15, P.rope); }
  else { antenna(k, -9, -6, 16, 11.2); antenna(k, -5, -6, 11, 11.2); if (A === 5) skull(k, 12.6, 8, 0, 1.2); }
  flag(k, 13, 0, 12, 15);
}
// intel
function intel(k, s, d, key) {
  const A = s.age;
  if (key === 'watchpost' || key === 'lodge' || key === 'spyden') {
    if (key === 'watchpost') { for (const [x, z] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) k.beam([x, 0, z], [x * 0.7, 20, z * 0.7], 0.7, P.timber); k.box(7, 0.8, 7, 0, 20, 0, P.plank); k.gable(8, 3.4, 8, 0, 24, 0, P.thatch); for (const [x, z] of [[-2.6, -2.6], [2.6, -2.6], [-2.6, 2.6], [2.6, 2.6]]) k.beam([x, 20.8, z], [x, 24, z], 0.4, P.timber); flag(k, 0, 27, 0, 6, 4); return; }
    hall(k, s, 18, 12, 6.5, { roof: 'thatch' }); if (key === 'lodge') { k.box(8, 0.5, 0.5, 9, 6, 7, P.timber); flag(k, -10, 0, 9, 12); } else { k.gable(9, 5, 7, 10, 0, 10, P.leather); }
    return;
  }
  if (key === 'semaphore' || key === 'vigil' || key === 'augur') {
    const h = tower(k, s, 4.6, key === 'semaphore' ? 22 : 30, 0, 0, { square: true, top: key === 'semaphore' ? 'flat' : 'spire' });
    if (key === 'semaphore') { k.beam([0, h, 0], [0, h + 10, 0], 0.6, P.timberD); k.box(8, 0.8, 0.6, 0, h + 8, 0, P.timberD, 0, { rz: 0.6 }); k.box(6, 0.8, 0.6, 0, h + 5, 0, P.timberD, 0, { rz: -0.5 }); }
    else { k.ball(2.6, 0, h + 5.4, 0, key === 'vigil' ? P.amber : P.red, 1, G); skull(k, 5.2, h - 4, 0, 1.4); }
    k.push().at(-10, 0, 10); hall(k, s, 12, 10, 7, {}); k.pop(); return;
  }
  if (key === 'balloonpark') { k.push().at(0, 18, 0); k.ball(8, 0, 4, 0, '#d9cfb8', 1, 0, null, 1.2); k.torus(6.8, 0.6, 0, 2.4, 0, '#ffffff', 14, T); k.box(3.6, 2.6, 3.6, 0, -5, 0, P.timber); k.pop(); k.beam([0, 13, 0], [8, 1, 8], 0.2, P.rope); k.box(5, 3, 4, 8, 0, 8, P.timber); k.cyl(1.4, 1.4, 4, 8, 3, 8, P.iron, 8, ME, { rx: PI / 2, at: [0, -2, 0] }); return; }
  if (key === 'radar') { k.box(10, 2, 10, 0, 0, 0, P.concreteD); k.cyl(1.4, 1.4, 14, 0, 2, 0, P.steel, 8, ME); k.push().part(M.SPIN, 0, 16, 0, 2); k.box(1.2, 6, 14, 0, 16, 0, P.panel); k.box(1.4, 6.2, 14.2, -0.4, 16, 0, P.panelD); k.pop(); k.push().at(10, 0, 10); hall(k, s, 12, 10, 7, {}); k.pop(); return; }
  if (key === 'satlink' || key === 'listenpost' || key === 'airstrip' || key === 'cyberops' || key === 'intoffice' || key === 'cabinet' || key === 'whisper') {
    if (key === 'airstrip') { strip(k, 38, 8, 0, 10); k.push().at(-6, 0, -8); quonset(k, 18, 6, 0, 0, 0, '#7b8170'); k.pop(); antenna(k, 12, -10, 14); return; }
    if (key === 'listenpost') { sandbags(k, 7, 3, 0, 0, P.sandbag, 0.8); for (let i = 0; i < 4; i++) antenna(k, -6 + i * 4, 8, 14 + i * 2); k.box(4, 2, 3, 0, 0, 0, P.oliveD); return; }
    hall(k, s, 22, 15, 10, {});
    if (key === 'satlink' || key === 'cyberops') { dish(k, -6, 11.2, 0, 5, 1); antenna(k, 6, 4, 10, 11.2); }
    else if (key === 'whisper') { for (const z of [-8, 8]) tower(k, s, 2.6, 22, -10, z, { square: true, top: 'spire' }); }
    else antenna(k, -6, 0, 12, 11.2);
    return;
  }
  hall(k, s, 20, 14, 9, {}); antenna(k, -6, 0, 12, 10);
}
// defenses
function defense(k, s, d, key) {
  const A = s.age;
  switch (key) {
    case 'tower': { const h = tower(k, s, 6, 22, 0, 0, { top: 'crenel', c: s.stone }); k.box(0.6, 2.4, 1.6, 5.8, 9, 0, '#2a221c'); k.push().part(M.TURRET, 0, h, 0); k.box(2, 4, 2, 0, h + 1, 0, '#ffffff', T); k.ball(1.2, 0, h + 6, 0, P.skin, 0); k.cone(1.4, 1.8, 0, h + 6.6, 0, P.steel, 6, ME); k.beam([1.6, h + 4, 1.2], [1.6, h + 9, 1.2], 0.3, P.timberD); k.pop(); flag(k, -3, h + 1, -3, 8, 5); return; }
    case 'castle': { k.box(30, 16, 22, 0, 0, 0, s.stone); for (let i = 0; i < 7; i++) for (const z of [-11, 11]) k.box(2.6, 2.2, 1.6, -13 + i * 4.4, 16, z, s.stone); for (const [x, z] of [[-14, -10], [14, -10], [-14, 10], [14, 10]]) tower(k, s, 4.4, 22, x, z, { top: 'cone', noWin: true }); gun(k, s, 6, 16.2, 0, 'mg', 0.9); hangBanner(k, 15.2, 14, 0, 8, 4); return; }
    case 'trebuchet': { k.box(14, 2, 10, 0, 0, 0, P.timber); for (const z of [-4, 4]) { k.beam([-5, 2, z], [0, 16, z], 1.1, P.timber); k.beam([5, 2, z], [0, 16, z], 1.1, P.timber); } k.push().part(M.TURRET, 0, 2, 0); k.box(4, 4, 4, -2, 2, 0, P.stoneD); k.pop(); k.beam([-6, 10, 0], [12, 22, 0], 0.9, P.timberD); k.box(4, 4, 4, -6, 6, 0, P.stoneD); return; }
    case 'blockhouse': { k.box(18, 9, 18, 0, 0, 0, P.timber); k.box(22, 8, 22, 0, 9, 0, P.timberD); for (let i = 0; i < 4; i++) k.box(0.6, 1, 3, 11, 12, -6 + i * 4, '#1a1612'); k.hip(24, 6, 24, 0, 17, 0, P.slate); flag(k, 0, 23, 0, 8, 5); return; }
    case 'cannonbat': case 'atgun': { if (A === 2) gabions(k, 12, -2, 0); else sandbags(k, 11, 3, 0, 0, P.sandbag, 0.9); k.cyl(10, 10, 0.4, 0, 0, 0, P.earthD, 10); gun(k, s, 0, 1, 0, 'cannon', A === 2 ? 1 : 0.9); flag(k, -10, 0, -8, 12, 5); return; }
    case 'siegemortar': case 'howitzer': case 'sph': case 'choirbat': {
      const big = key === 'choirbat';
      if (A === 5) { k.box(28, 3, 24, 0, 0, 0, P.darkD); for (const [x, z] of [[-12, -10], [-12, 10], [12, -10], [12, 10]]) { k.box(3, 10, 3, x, 3, z, P.dark); skull(k, x + 1.8, 9, z, 1); } }
      else if (A === 4) hesco(k, 26, -13, 0); else sandbags(k, 13, 3, 0, 0, A === 2 ? P.earth : P.sandbag, 0.6);
      gun(k, s, 0, A === 5 ? 3 : 0.8, 0, 'howitzer', big ? 1.8 : 1.15); crates(k, -10, 10, 3, A >= 3 ? P.olive : P.plank); return;
    }
    case 'ravelin': case 'fortbunker': case 'hardfort': case 'citadel': {
      if (A === 2) { k.tbox(34, 30, 26, 22, 7, 0, 0, 0, P.sod); k.tbox(26, 22, 22, 18, 3, 0, 7, 0, P.stoneL); gun(k, s, 4, 10, 0, 'cannon'); flag(k, -8, 10, 0, 12); return; }
      if (A === 5) { k.box(30, 14, 26, 0, 0, 0, P.dark); for (const [x, z] of [[-15, -13], [15, -13], [-15, 13], [15, 13]]) tower(k, s, 4, 24, x, z, { top: 'spire', square: true }); for (let i = 0; i < 6; i++) k.box(2.4, 2.2, 1.6, -12 + i * 4.8, 14, 13, P.darkL); gun(k, s, 2, 14, 0, 'beam', 1.2); hangBanner(k, 15.2, 12, 0, 9, 5); skull(k, 15.6, 6, -5, 1.4); skull(k, 15.6, 6, 5, 1.4); return; }
      k.tbox(32, 28, 28, 24, 9, 0, 0, 0, A === 4 ? P.concreteL : P.concrete); k.box(1, 1.2, 14, 15.8, 5, 0, '#1b1c1c'); gun(k, s, 2, 9, 0, A === 4 ? 'mg' : 'cannon', 1.1); if (A === 4) { gun(k, s, -8, 9, 8, 'missile', 0.7); antenna(k, -10, -8, 14, 9); } else sandbags(k, 18, 2, 0, 0, P.sandbag, 0.4); return;
    }
    case 'cram': case 'skylantern': { // counter-artillery (until its pack is in): a fast gun, or a lens, on a drum
      if (A === 5) { k.cyl(11, 13, 4, 0, 0, 0, P.darkD, 10); k.cyl(6, 7.5, 7, 0, 4, 0, P.dark, 10); gun(k, s, 0, 11, 0, 'beam', 1.05); return; }
      hesco(k, 24, -12, 0); k.box(24, 0.5, 24, 0, 0, 0, P.concreteD); k.cyl(5, 6.5, 6, 0, 0.5, 0, P.concreteL, 10); gun(k, s, 0, 6.5, 0, 'aa', 1.15); dish(k, -9, 0, 9, 3, 2); return;
    }
    case 'balloongun': case 'flak': case 'samsite': case 'abm': case 'warding': {
      if (key === 'warding') { tower(k, s, 5, 30, 0, 0, { top: 'flat', square: true }); gun(k, s, 0, 31, 0, 'beam', 0.9); return; }
      if (A === 4) { hesco(k, 24, -12, 0); hesco(k, 24, 12, 0); k.box(24, 0.5, 24, 0, 0, 0, P.concreteD); gun(k, s, 2, 0.5, 0, 'missile', key === 'abm' ? 1.3 : 1.1); if (key === 'abm') dish(k, -9, 0, -9, 4, 2); else dish(k, -9, 0, 9, 3.4, 2); return; }
      if (A === 2) gabions(k, 11); else sandbags(k, 10, 3, 0, 0, P.sandbag, 0);
      gun(k, s, 0, 1, 0, 'aa', A === 2 ? 0.9 : 1.1); return;
    }
    case 'bunker': { k.tbox(22, 20, 18, 16, 8, 0, 0, 0, P.concrete); k.box(1, 1.2, 12, 10.6, 4.6, 0, '#1a1b1b'); k.dome(9, 3, 0, 8, 0, P.concreteD, 10); sandbags(k, 13, 2, 0, 0, P.sandbag, 0.5); gun(k, s, 9.6, 4.6, 0, 'mg', 0.7); return; }
    case 'rws': case 'atgmnest': { hesco(k, 22, -6, 0); k.box(8, 6, 8, 2, 0, 0, P.concreteL); gun(k, s, 2, 6, 0, key === 'rws' ? 'mg' : 'missile', key === 'rws' ? 1 : 0.8); antenna(k, -2, -3, 10, 6); return; }
    case 'bastion': case 'lanceshrine': { k.box(20, 3, 20, 0, 0, 0, P.darkD); k.tbox(14, 14, 11, 11, 10, 0, 3, 0, P.dark); for (const [x, z] of [[-8, -8], [8, -8], [-8, 8], [8, 8]]) { k.cone(1.4, 6, x, 3, z, P.darkL, 4); } skull(k, 7.2, 8, 0, 1.4); gun(k, s, 0, 13, 0, key === 'lanceshrine' ? 'rail' : 'beam', 1); return; }
    case 'veilgen': { k.cyl(10, 12, 4, 0, 0, 0, P.dark, 12); k.cyl(5, 6, 10, 0, 4, 0, P.darkL, 10); for (let i = 0; i < 3; i++) k.torus(7 - i * 1.4, 0.5, 0, 6 + i * 3, 0, P.cyan, 14, G); k.ball(2.4, 0, 17, 0, P.cyan, 1, G); for (let i = 0; i < 4; i++) { const a = i * PI / 2; k.beam([Math.cos(a) * 10, 0, Math.sin(a) * 10], [Math.cos(a) * 4, 15, Math.sin(a) * 4], 0.9, P.brass, ME); } return; }
    default: { hall(k, s, 18, 16, 8, {}); gun(k, s, 0, 9.2, 0, 'cannon', 0.8); }
  }
}
// walls and line works: one tile is about 24 along x by 44 along z (the lane's width)
function wall(k, s, d, key) {
  const A = s.age;
  switch (key) {
    case 'palisade': for (let i = 0; i < 14; i++) { const z = -20 + i * 3.1, h = 11 + (i % 3); k.cyl(1.4, 1.4, h, 0, 0, z, P.timber, 6); k.cone(1.4, 2, 0, h, z, P.timberD, 6); } k.box(1, 1, 44, -1.3, 6, 0, P.timberD); return;
    case 'rampart': k.tbox(16, 46, 6, 44, 8, 0, 0, 0, P.sod); k.box(5, 3, 44, 2, 8, 0, P.earth); for (let i = 0; i < 5; i++) k.cyl(1.4, 1.4, 3, 4, 8, -18 + i * 9, P.plank, 6); return;
    case 'concwall': k.tbox(8, 46, 6, 46, 12, 0, 0, 0, P.concrete); for (let i = 0; i < 5; i++) k.box(8.6, 0.4, 0.4, 0, 0.2, -18 + i * 9, P.concreteD); k.box(6, 1, 46, 0, 12, 0, P.concreteD); return;
    case 'barrier': for (let i = 0; i < 6; i++) { const z = -18 + i * 7.2; k.box(7, 1.2, 6.6, 0, 0, z, P.concreteL); k.tbox(2.4, 6.8, 1.6, 6.6, 12, 0, 1.2, z, P.concreteL); } return;
    case 'bastionwall': k.tbox(10, 46, 8, 46, 16, 0, 0, 0, P.dark); for (let i = 0; i < 6; i++) k.box(3, 2.4, 2.2, 3, 16, -19 + i * 7.6, P.darkL); for (const z of [-22, 0, 22]) { k.tbox(4, 4, 3, 3, 20, 6, 0, z, P.darkL); k.cone(2, 5, 6, 20, z, P.dark, 4); skull(k, 8.4, 12, z, 1.1); } for (const z of [-11, 11]) hangBanner(k, 5.4, 14, z, 7, 3.6); return;
    case 'moat': { // sloped earth banks, a still dark channel with paler shallows, reeds along the edges
      k.tbox(18, 46, 13.6, 46, 0.7, 0, 0, 0, P.earthD); k.box(13.2, 0.45, 45.4, 0, 0.3, 0, '#5d8a86'); k.box(11.6, 0.5, 44.8, 0, 0.38, 0, '#2f5866');
      for (const sx of [-1, 1]) for (let z = -21; z <= 21; z += 4.2) { if (k.r() < 0.3) continue; const x = sx * (6.6 + k.r(0, 0.6)), zz = z + k.r(-1.2, 1.2); for (let j = 0; j < 3; j++) k.cone(0.28, k.r(2.6, 4.4), x + k.r(-0.6, 0.6), 0.5, zz + k.r(-0.8, 0.8), j ? '#6f8a3c' : '#8a9a48', 4, 0, { rz: k.r(-0.25, 0.25), rx: k.r(-0.25, 0.25) }); }
      return;
    }
    case 'motte': { // a grassy two-step mound, an earth top ringed with sharpened stakes, a ramp up the back, the team's flag
      k.cyl(15, 10.6, 5, 0, 0, 0, P.sod, 16); k.cyl(15.6, 15.2, 0.5, 0, 0, 0, P.earthD, 16); k.cyl(10.6, 8.6, 3, 0, 5, 0, '#67823a', 16); k.cyl(8.6, 8.6, 0.6, 0, 8, 0, P.earth, 16);
      for (let i = 0; i < 18; i++) { const a = (i + 0.5) / 18 * PI * 2; if (Math.abs(Math.cos(a) + 1) < 0.1) continue; const x = Math.cos(a) * 8, z = Math.sin(a) * 8, h = 3.2 + (i % 3) * 0.5, c = i % 2 ? P.timber : P.timberD; k.cyl(0.62, 0.62, h, x, 8.4, z, c, 6); k.cone(0.62, 1.3, x, 8.4 + h, z, c, 6); }
      k.box(13, 0.7, 4.4, -13.2, 3.6, 0, P.plank, 0, { rz: 0.62 }); for (const z of [-2.3, 2.3]) k.box(13, 0.5, 0.5, -13.2, 4.4, z, P.timberD, 0, { rz: 0.62 });
      flag(k, -4, 8.6, -5, 9, 4); return;
    }
    case 'stakes': for (let i = 0; i < 18; i++) { const x = (i % 3) * 5 - 5, z = -20 + Math.floor(i / 3) * 8 + (i % 2) * 2; k.cone(0.7, 9, x, 0, z, i % 2 ? P.timber : P.timberD, 5, 0, { rz: -0.7 }); k.ball(1.3, x - 0.6, 0, z, P.earthD, 0, 0, null, 0.45); } return;
    case 'fosse': case 'tankditch': k.box(14, 0.6, 46, 0, 0, 0, A >= 3 ? P.earthD : P.earth); k.tbox(4, 46, 2, 46, 4, -8, 0, 0, P.earth); return;
    case 'redoubt': k.tbox(22, 30, 14, 22, 6, 0, 0, 0, P.sod); k.box(10, 1, 16, 0, 6, 0, P.earth); gun(k, s, 2, 6.5, 0, 'cannon', 0.8); return;
    case 'frise': for (let i = 0; i < 5; i++) { const z = -18 + i * 9; k.beam([0, 3, z - 4], [0, 3, z + 4], 1.2, P.timber); for (let j = 0; j < 4; j++) { k.beam([-4, 0, z - 3 + j * 2], [4, 6, z - 3 + j * 2], 0.5, P.timberD); k.beam([4, 0, z - 3 + j * 2], [-4, 6, z - 3 + j * 2], 0.5, P.timberD); } } return;
    case 'trench': k.box(10, 0.5, 46, 0, 0, 0, P.earthD); for (let i = 0; i < 8; i++) { const z = -21 + i * 6; k.box(2.6, 2.2, 5.6, 5.6 + (i % 2) * 1.6, 0, z, P.sandbag); } k.box(1, 3, 46, -5, 0, 0, P.plank); return;
    case 'wire': for (let i = 0; i < 6; i++) { k.box(0.4, 6, 0.4, 0, 0, -20 + i * 8, P.timber); } for (const y of [1.5, 3.5, 5.5]) k.box(0.2, 0.2, 44, 0, y, 0, '#5b5550'); for (let i = 0; i < 14; i++) k.torus(1.8, 0.12, 3, 1.8, -21 + i * 3.2, '#5b5550', 6, ME, { rz: PI / 2 }); return;
    case 'hedgehogs': for (let i = 0; i < 9; i++) { const x = (i % 2) * 6 - 3, z = -18 + i * 4.6; for (let j = 0; j < 3; j++) k.box(0.8, 7, 0.8, x, 0, z, P.ironD, ME, { rz: 0.7, ry: j * 2.1 }); } return;
    case 'foxholes': for (let i = 0; i < 4; i++) { const z = -16 + i * 11; sandbags(k, 3.4, 2, 0, z, P.tan, 1.6); k.cyl(3, 3, 0.3, 0, 0, z, P.earthD, 8); } return;
    case 'claymores': for (let i = 0; i < 10; i++) { const z = -20 + i * 4.4; k.box(0.8, 1.6, 2.2, (i % 2) * 4, 0, z, P.olive); k.beam([(i % 2) * 4, 0.2, z], [(i % 2) * 4 - 2, 0.2, z + 2], 0.15, '#444'); } return;
    case 'mire': k.box(18, 0.4, 46, 0, 0, 0, '#2a2a24'); for (let i = 0; i < 12; i++) k.ball(1.4, (i % 3) * 5 - 5, 0.3, -20 + i * 3.6, i % 4 ? '#3a3e2a' : P.green, 0, i % 4 ? 0 : G, null, 0.4); for (let i = 0; i < 4; i++) skull(k, (i % 2) * 6 - 3, 0.8, -15 + i * 10, 0.9); return;
    case 'wardpylon': k.box(10, 2, 10, 0, 0, 0, P.darkD); k.tbox(4, 4, 2, 2, 22, 0, 2, 0, P.dark); for (let i = 0; i < 3; i++) k.torus(3 - i * 0.5, 0.35, 0, 8 + i * 5, 0, P.cyan, 10, G); k.ball(1.6, 0, 25, 0, P.cyan, 0, G); return;
    case 'thorns': for (let i = 0; i < 22; i++) { const x = (i % 4) * 4 - 6, z = -21 + Math.floor(i / 4) * 8 + (i % 2) * 2.5; k.cone(0.6, 6 + (i % 3) * 2, x, 0, z, i % 3 ? P.darkL : P.ember, 4, i % 3 ? 0 : G, { rz: (i % 2 - 0.5) * 0.6, rx: ((i >> 1) % 2 - 0.5) * 0.6 }); } return;
    default: k.box(8, 12, 44, 0, 0, 0, s.stone);
  }
}
function mine(k, s) { k.cyl(5, 5, 0.6, 0, 0, 0, P.earthD, 10); k.box(0.4, 4, 0.4, 0, 0, 0, P.timber); k.push().part(M.CLOTH, 0, 4, 0, 0); k.box(2.6, 1.6, 0.2, 1.3, 2.4, 0, '#ffffff', T); k.pop(); for (let i = 0; i < 4; i++) k.cyl(0.9, 0.9, 0.5, Math.cos(i * 1.6) * 3, 0.2, Math.sin(i * 1.6) * 3, A_MINE[s.age], 7, ME); }
const A_MINE = { 1: P.timber, 2: P.ironD, 3: P.olive, 4: P.oliveD, 5: P.ember };
function strike(k, s, d, key) {
  if (key === 'bomberwing') { k.push().at(-4, 0, -6); quonset(k, 36, 12, 0, 0, 0, '#7b8170'); k.pop(); strip(k, 44, 9, 0, 14); flag(k, 18, 0, -14, 18); return; }
  if (key === 'icbmsilo') { k.box(30, 1.4, 30, 0, 0, 0, P.concrete); k.cyl(8, 8, 1.6, 0, 1.4, 0, P.concreteD, 14); k.box(8, 0.8, 16, -4.2, 3, 0, P.panelD, ME, { rz: 0.5 }); k.box(8, 0.8, 16, 4.2, 3, 0, P.panelD, ME, { rz: -0.5 }); k.push().at(-11, 0, -11); hall(k, s, 8, 8, 6, { noWin: true }); k.pop(); for (const [x, z] of [[12, 12], [-12, 12]]) antenna(k, x, z, 10); k.cone(1.1, 3.6, 0, 1.5, 0, P.panel, 8); return; }
  if (key === 'orbital') { k.box(30, 2, 30, 0, 0, 0, P.darkD); tower(k, s, 4, 36, 0, 0, { top: 'spire', square: true }); for (let i = 0; i < 4; i++) { const a = i * PI / 2 + PI / 4; dish(k, Math.cos(a) * 11, 2, Math.sin(a) * 11, 4.2, 0); } k.ball(2.2, 0, 44, 0, P.cyan, 1, G); return; }
  if (key === 'plasmacannon') { k.box(30, 3, 28, 0, 0, 0, P.darkD); k.cyl(10, 12, 6, 0, 3, 0, P.dark, 12); for (let i = 0; i < 4; i++) { const a = i * PI / 2 + PI / 4; k.box(3, 12, 3, Math.cos(a) * 12, 3, Math.sin(a) * 12, P.dark); skull(k, Math.cos(a) * 13.6, 11, Math.sin(a) * 13.6, 1); } gun(k, s, 0, 9, 0, 'howitzer', 2.0); for (let i = 0; i < 3; i++) k.torus(3.2, 0.5, 6 + i * 4, 15 + i * 2.6, 0, P.violet, 10, G, { rz: PI / 2 - 0.6 }); return; }
  hall(k, s, 24, 18, 10, {});
}
// HQs: keep, star fort, command bunker, command centre, basilica citadel. About 48 along x by 130 along z.
function hq(k, s) {
  const A = s.age;
  if (A === 1) {
    k.box(44, 1.6, 120, 0, 0, 0, s.stoneD);
    for (const z of [-54, 54]) { k.box(36, 14, 8, -2, 1.6, z, s.stone); for (let i = 0; i < 8; i++) k.box(2.6, 2.4, 2, -17 + i * 4.8, 15.6, z + 3, s.stone); }
    for (const x of [-20, 16]) { k.box(6, 14, 100, x, 1.6, 0, s.stone); for (let i = 0; i < 18; i++) k.box(2.2, 2.4, 2.6, x + (x > 0 ? 2.4 : -2.4), 15.6, -48 + i * 5.6, s.stone); }
    for (const [x, z] of [[-20, -54], [16, -54], [-20, 54], [16, 54]]) tower(k, s, 7, 26, x, z, { top: 'cone' });
    tower(k, s, 7.5, 34, 16, 0, { top: 'cone' }); k.box(1, 10, 12, 19.5, 1.6, 0, s.door); // gatehouse
    k.box(26, 34, 24, -4, 1.6, 0, s.stone); for (let i = 0; i < 6; i++) for (const z of [-12, 12]) k.box(3, 3, 2, -15 + i * 4.4, 35.6, z, s.stone);
    for (let i = 0; i < 3; i++) k.box(1.6, 3.6, 0.5, 9.2, 22 - i * 7, 0, s.win);
    tower(k, s, 5, 46, -10, -8, { top: 'cone' });
    flag(k, -4, 35.6, 0, 18, 12); hangBanner(k, 9.4, 32, -8, 12, 5); hangBanner(k, 9.4, 32, 8, 12, 5);
    for (let i = 0; i < 4; i++) { k.push().at(-6 + (i % 2) * 10, 1.6, -34 + i * 20); hall(k, s, 10, 8, 6, { roof: 'thatch' }); k.pop(); }
    return;
  }
  if (A === 2) { // a star fort: bastions, a glacis, barracks and a tall flag
    k.box(48, 0.8, 130, 0, 0, 0, P.sod);
    k.tbox(40, 112, 34, 104, 9, 0, 0.8, 0, P.stoneL); k.box(30, 0.6, 98, 0, 9.8, 0, P.cobble);
    for (const [x, z] of [[20, -56], [20, 56], [-20, -56], [-20, 56], [24, 0]]) { k.push().at(x, 0.8, z).rot(0, PI / 4, 0); k.tbox(18, 18, 14, 14, 9, 0, 0, 0, P.stoneL); k.box(14, 1.2, 14, 0, 9, 0, P.sod); k.pop(); }
    for (const z of [-28, 28]) { k.push().at(-4, 9.8, z); hall(k, s, 22, 16, 10, {}); k.pop(); }
    k.push().at(-2, 9.8, 0); hall(k, s, 18, 22, 14, { roof: 'hip' }); k.pop();
    for (const [x, z] of [[22, -54], [22, 54], [26, 0]]) gun(k, s, x, 10, z, 'cannon', 0.9);
    flag(k, 8, 9.8, 0, 32, 14); return;
  }
  if (A === 3) { // a command bunker with sandbags, aerials, a flag and a radio truck
    k.box(48, 0.8, 130, 0, 0, 0, P.concreteD);
    k.tbox(40, 80, 34, 72, 16, -2, 0.8, 0, P.concrete); k.box(36, 1.4, 76, -2, 16.8, 0, P.concreteD);
    for (let i = 0; i < 5; i++) k.box(1.2, 1.4, 8, 18.4, 8, -26 + i * 13, '#1a1b1b');
    k.push().at(-4, 18, -14); hall(k, s, 16, 16, 9, { roof: 'flat', noWin: true }); k.pop();
    for (const z of [-52, 52]) { sandbags(k, 10, 3, 4, z, P.sandbag, 0.6); gun(k, s, 4, 0.8, z, 'mg', 1); }
    for (const [x, z, h] of [[-12, 20, 30], [-8, 26, 24], [-16, -30, 20]]) antenna(k, x, z, h, 18);
    flag(k, 10, 18, 14, 22, 12); k.box(5, 4, 9, -18, 0.8, 50, P.oliveD); return;
  }
  if (A === 4) { // a command centre: glass bands, a radome, a helipad, hesco and antennas
    k.box(48, 0.8, 130, 0, 0, 0, P.concrete);
    k.push().at(-2, 0.8, -6); hall(k, s, 34, 60, 18, { roof: 'flat', doorW: 10 }); k.pop();
    k.box(34.4, 2.2, 60.4, -2, 12, -6, P.glass); k.box(34.4, 2.2, 60.4, -2, 6, -6, P.glass);
    k.dome(7, 7, -6, 20, -22, P.panel, 12); k.cyl(1, 1, 4, -6, 18.8, -22, P.panelD, 6);
    k.push().part(M.SPIN, 6, 20, 6, 2); k.box(1, 4, 10, 6, 20.8, 6, P.panelD); k.pop();
    k.cyl(13, 13, 0.6, 0, 0.8, 46, P.concreteD, 16); k.torus(10, 0.4, 0, 1.4, 46, '#e8e4d8', 16);
    hesco(k, 120, 22, 0); for (const z of [-48, 48]) gun(k, s, 14, 0.8, z, 'mg', 1);
    antenna(k, -14, 8, 28, 19); antenna(k, -14, 14, 22, 19); flag(k, 14, 0.8, -40, 22, 12); return;
  }
  // Age 5: the basilica citadel — a cathedral-fortress of black stone, gold and lit glass, skulls along its walls
  k.box(50, 2, 132, 0, 0, 0, P.darkD);
  for (const x of [-21, 19]) { k.tbox(8, 112, 6, 110, 16, x, 2, 0, P.dark); for (let i = 0; i < 16; i++) k.box(2.6, 2.6, 3.0, x + (x > 0 ? 1.6 : -1.6), 18, -50 + i * 6.7, P.darkL); for (let i = 0; i < 7; i++) skull(k, x + (x > 0 ? 4.4 : -4.4), 10, -45 + i * 15, 1.3); }
  for (const [x, z] of [[-21, -58], [19, -58], [-21, 58], [19, 58]]) tower(k, s, 6.5, 34, x, z, { top: 'spire', square: true });
  k.push().at(-2, 2, 0);
  k.box(30, 26, 60, 0, 0, 0, P.dark);
  for (const zs of [-1, 1]) for (let i = 0; i < 5; i++) { const x = -12 + i * 6; k.tbox(2.4, 4, 1.8, 2, 30, x, 0, zs * 32, P.darkL); k.cone(1.2, 5, x, 30, zs * 32, P.darkL, 4); k.beam([x, 24, zs * 32], [x, 21, zs * 30], 1.0, P.darkL); k.box(2.2, 9, 0.5, x, 9, zs * 30.1, P.ember, G); k.pyr(2.2, 2, 0.5, x, 18, zs * 30.1, P.ember, G); }
  k.gable(31, 22, 61, 0, 26, 0, P.slateD, 0, { ry: PI / 2 });
  k.box(0.6, 18, 12, 15.2, 4, 0, '#140e0c'); k.pyr(0.6, 6, 12, 15.2, 22, 0, '#140e0c');
  k.torus(6, 0.8, 15.6, 30, 0, P.ember, 18, G, { rz: PI / 2 }); k.cyl(5.4, 5.4, 0.4, 15.4, 30, 0, '#3a1812', 16, 0, { rz: PI / 2, at: [0, -0.2, 0] });
  for (const z of [-18, 18]) { tower(k, s, 7, 54, 10, z, { top: 'spire', square: true }); skull(k, 18, 40, z, 2.2); hangBanner(k, 17.6, 36, z, 14, 6); }
  tower(k, s, 5, 74, -8, 0, { top: 'spire', square: true });
  k.pop();
  for (const z of [-46, 46]) { brazier(k, 20, z - 6, 2, s); brazier(k, 20, z + 6, 2, s); gun(k, s, 12, 2, z, 'beam', 1); }
}
// scaffold drawn while a building goes up (view.js shows it with the build cut)
export function scaffoldGeometry() {
  const k = new Kit(7), L = P.plankL, D = P.plank, T = P.timber;
  for (let s = 0; s < 4; s++) { // each side: an outer and an inner row of poles lashed to ledgers, three floors of loose planks, braces
    k.push().rot(0, s * PI / 2, 0);
    for (const x of [-18.6, -6, 6.4]) k.beam([x, 0, 19.6], [x + k.r(-0.5, 0.5), 27 + k.r(-1.5, 3.5), 19.4], 0.85, L, 0, 6);
    for (const x of [-15.4, 3]) k.beam([x, 0, 15.8], [x + k.r(-0.3, 0.3), 27 + k.r(-1, 1), 15.8], 0.75, D, 0, 5);
    for (const y of [8, 16.5, 25]) {
      k.beam([-20, y - 0.6, 20.1], [20, y - 0.6, 20.1], 0.55, D, 0, 5); for (const x of [-15.4, 3]) k.beam([x, y - 0.5, 15.2], [x, y - 0.5, 20.8], 0.5, D, 0, 5);
      const a = k.r(-18, -9), b = k.r(7, 18); for (let i = 0; i < 2; i++) k.box(b - a + k.r(-2, 3), 0.5, 1.7, (a + b) / 2 + k.r(-1, 1), y, 16.8 + i * 1.9, i ? L : D, 0, { ry: k.r(-0.02, 0.02) });
    }
    k.beam([-18, 0.6, 20.2], [-6, 16, 20.2], 0.5, L, 0, 5); k.beam([18, 8.4, 20.2], [6, 25, 20.2], 0.5, L, 0, 5); k.pop();
  }
  const ladder = (x, y, z, h) => { for (const e of [-0.9, 0.9]) k.beam([x + e, y, z + 3.4], [x + e, y + h, z + 0.4], 0.42, T, 0, 4); for (let i = 1; i < 7; i++) k.beam([x - 0.9, y + h * i / 7, z + 3.4 - 3 * i / 7], [x + 0.9, y + h * i / 7, z + 3.4 - 3 * i / 7], 0.3, L, 0, 3); };
  ladder(10, 0, 20.4, 10); ladder(-11, 8.4, 16.6, 10);
  // a hoist over the corner: mast, boom, rope and a load of stone
  k.beam([18, 0, 21.5], [18, 35, 21.5], 1.1, T, 0, 6); k.beam([20.5, 30, 22.4], [6, 36.5, 19], 0.8, T, 0, 5); k.beam([7, 36, 19.2], [7, 14, 19.2], 0.22, P.rope, 0, 3); k.box(4, 2.4, 2.8, 7, 11.6, 19.2, P.stoneL, 0, { ry: 0.3 });
  // what is to be built with, at its foot: sawn timber, cut stone, a heap of sand, a trough and a barrow's load
  for (let j = 0; j < 3; j++) for (let i = 0; i < 4 - j; i++) k.box(15, 1.3, 1.5, -6 + k.r(-0.8, 0.8), j * 1.35, 25.4 + i * 1.7 + j * 0.8, i & 1 ? D : L);
  for (let i = 0; i < 9; i++) k.box(3, 2, 2.2, 22.6 + (i % 3) * 0.3, ((i / 3) | 0) * 2.05, -9 + (i % 3) * 2.6 + k.r(-0.3, 0.3), i % 2 ? P.stone : P.stoneL, 0, { ry: k.r(-0.08, 0.08) });
  k.cone(5, 3.2, 23.4, 0, 6, P.sand, 9); k.cone(3, 2, 25.4, 0, 10.4, P.sand, 8); k.box(5, 1.2, 3, -23, 0, 4, T); k.box(4.4, 0.2, 2.4, -23, 1.1, 4, P.concreteL); k.cyl(1.3, 1.5, 3, -22.6, 0, 9.6, P.plank, 8);
  return k.geometry(6);
}
// team banners on a building model that has no team colour of its own (a quarry yard, the Elves' spring and grove): [x, z, h]
// a castle's ballista on a building model's top (the low-poly castle's swivel gun is too small up there): a big crossbow on a
// turntable, the whole of it the TURRET part so it turns to its target; at = the model's top, in sim units
export function ballistaGeometry(at) {
  const k = new Kit(17), [x, y, z] = at, W = P.timber, D = P.timberD, I = P.ironD;
  k.push().part(M.TURRET, x, y, z);
  k.cyl(1.7, 2.0, 0.8, x, y, z, D, 8);                                   // the turntable
  k.box(1.3, 3.0, 1.3, x, y + 0.8, z, W);                                // the post
  k.box(10, 1.0, 1.4, x + 1.2, y + 3.7, z, W);                           // the stock along +x
  k.box(1.6, 2.0, 3.2, x + 5.2, y + 3.2, z, D);                          // the bow block at the front
  k.box(1.8, 1.4, 2.0, x - 3.8, y + 3.3, z, I, ME);                      // the winch at the back
  for (const s of [-1, 1]) {
    k.beam([x + 5.4, y + 4.3, z + s * 1.5], [x + 4.2, y + 4.5, z + s * 5.6], 0.6, W, 0, 6); // the arms, swept back
    k.box(0.7, 0.7, 0.7, x + 4.2, y + 4.15, z + s * 5.6, I, ME);          // iron tips
    k.beam([x + 4.2, y + 4.6, z + s * 5.6], [x - 1.6, y + 4.5, z + s * 0.25], 0.14, '#d8cfb8', 0, 4); // the string
  }
  k.beam([x - 1.6, y + 4.75, z], [x + 7.2, y + 4.75, z], 0.32, D, 0, 5);  // the bolt
  k.box(1.4, 0.7, 0.7, x + 7.6, y + 4.4, z, I, ME);                      // its head
  k.pop();
  return k.geometry();
}
export function bannerGeometry(spots) { const k = new Kit(11); for (const [x, z, h] of spots) flag(k, x, 0, z, h || 13, 5.5); return k.geometry(); }
// what tells the ships' support building from the shore building whose model it stands in (blds.js NAVY_HALL)
export function navyGeometry(age) { const k = new Kit(12); mast(k, age, -15, 0, 14, 36); anchor(k, age, 18, 13, (AGE_STYLE[age] || AGE_STYLE[1]).base); return k.geometry(); }
// ... and the war council line from the hall it stands in (blds.js STAND_IN): the map table and the standards
export function warGeometry(age) { const k = new Kit(13); warTable(k, age, 15, 0, 14); standards(k, age, -16, 14, 34); return k.geometry(); }
// what stands beside a borrowed hall (null: a building with a model of its own)
export const yardOf = (own, age) => NAVY_KEYS.has(own) ? navyGeometry(age) : WAR_KEYS.has(own) ? warGeometry(age) : null;

// ---------------------------------------------------------------- build
const cache = new Map();
// key = the building key (sim BUILDINGS), null for an HQ; age = its Age; race = 'hum' (style board: others)
export function buildingGeometry(key, age, race = 'hum', def) {
  const ck = (key || 'hq') + ':' + age + ':' + race;
  let g = cache.get(ck);
  if (g) return g;
  const k = new Kit(hash(ck)), s = style(age, race), d = def || {};
  const cat = key ? d.cat : 'hq';
  if (!key) hq(k, s);
  else if (cat === 'spawner') spawner(k, s, d);
  else if (cat === 'econ') econ(k, s, d, key);
  else if (cat === 'support') support(k, s, d, key);
  else if (cat === 'intel') { if (d.unit && UNIT_KIND[d.unit]) spawner(k, s, d); else intel(k, s, d, key); }
  else if (cat === 'defense') defense(k, s, d, key);
  else if (cat === 'wall') wall(k, s, d, key);
  else if (cat === 'mine') mine(k, s);
  else if (cat === 'strike') strike(k, s, d, key);
  else hall(k, s, 22, 16, 9, {});
  g = k.geometry(cat === 'wall' ? 3 : 6, 0.3);
  cache.set(ck, g);
  return g;
}
// the categories whose model turns a gun (the view aims part M.TURRET)
export const HAS_TURRET = new Set(['tower', 'castle', 'trebuchet', 'cannonbat', 'atgun', 'siegemortar', 'howitzer', 'sph', 'choirbat', 'ravelin', 'fortbunker', 'hardfort', 'citadel', 'balloongun', 'flak', 'samsite', 'abm', 'warding', 'bunker', 'rws', 'atgmnest', 'bastion', 'lanceshrine', 'redoubt', 'plasmacannon']);
// the turning part of a low-poly building (the archer on a tower, the gun on a castle: rig parts TURRET and BARREL), moved so
// its pivot stands at `at` [x, y, z]: set on a real building model (blds.js) that keeps the low-poly one's turning gun
export function turretGeometry(g, at) {
  const P = g.attributes.position.array, C = g.attributes.vcol.array, R = g.attributes.rig.array, n = P.length / 3;
  const keep = []; let piv = null;
  for (let t = 0; t < n; t += 3) { const ty = R[t * 4 + 3] % 16; if (ty > 3.5 && ty < 5.5) { keep.push(t); if (!piv && ty < 4.5) piv = [R[t * 4], R[t * 4 + 1], R[t * 4 + 2]]; } }
  if (!keep.length) return null;
  piv = piv || [R[keep[0] * 4], R[keep[0] * 4 + 1], R[keep[0] * 4 + 2]];
  const d = [at[0] - piv[0], at[1] - piv[1], at[2] - piv[2]], m = keep.length * 3;
  const p = new Float32Array(m * 3), c = new Float32Array(m * 4), r = new Float32Array(m * 4);
  let j = 0;
  for (const t of keep) for (let v = t; v < t + 3; v++, j++) {
    for (let k = 0; k < 3; k++) { p[j * 3 + k] = P[v * 3 + k] + d[k]; r[j * 4 + k] = R[v * 4 + k] + d[k]; }
    r[j * 4 + 3] = R[v * 4 + 3]; for (let k = 0; k < 4; k++) c[j * 4 + k] = C[v * 4 + k];
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.BufferAttribute(p, 3)); o.setAttribute('vcol', new THREE.BufferAttribute(c, 4)); o.setAttribute('rig', new THREE.BufferAttribute(r, 4));
  return o;
}
