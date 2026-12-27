// Lanefront "next" renderer: unit models, all built from the kit (kit.js) in one low-poly style.
// One recipe per unit key (sim.js UNITS). Infantry share one body (man) dressed per Age: Medieval tabards and mail, Gunpowder
// coats and shakos, World War olive, Modern plate carriers, Techgothic powered plate in gunmetal and brass. Riders sit on one
// horse, vehicles share hulls and tracks, aircraft share fuselages. Team colour (F.TEAM) goes on tabards, coats, plumes,
// pauldrons and hull panels, and every unit stands on a small team disc so blue and red read at any zoom.
// Front is +X. Heights in sim pixels: a soldier is about 13 tall.
import { Kit, P, F, M, col, mixc, shade, hash } from './kit.js';
import { SHIPS } from './naval.js';

const T = F.TEAM, G = F.GLOW, ME = F.METAL;
const PI = Math.PI;

// ---------------------------------------------------------------- heads
const HEADS = {
  bare(k, o) { k.ball(1.62, 0.15, 11.5, 0, o.hair || P.hair, 0, 0, null, 0.55); },
  kettle(k) { k.cyl(1.75, 1.6, 1.3, 0, 11.6, 0, P.steel, 8, ME); k.cyl(2.75, 2.75, 0.25, 0, 11.6, 0, P.steel, 10, ME); },
  nasal(k) { k.cone(1.75, 3.1, 0, 11.3, 0, P.steel, 8, ME); k.box(0.35, 1.9, 0.5, 1.6, 10.2, 0, P.steel, ME); },
  hood(k, o) { k.ball(1.85, 0, 11.7, 0, o.hoodC || P.leatherD, 0, 0, null, 1.05); k.cone(1.2, 1.6, -0.9, 12.6, 0, o.hoodC || P.leatherD, 5, 0, { rz: 0.9 }); },
  coif(k) { k.ball(1.85, 0, 11.4, 0, P.steelL, 1, ME, null, 1.05); },
  greathelm(k) { k.cyl(1.8, 1.8, 3.2, 0, 10.1, 0, P.steel, 8, ME); k.box(0.3, 0.35, 2.6, 1.7, 11.5, 0, P.ironD); k.cone(0.5, 1.6, 0, 13.3, 0, P.gold, 6, ME); },
  wizard(k, o) { k.cyl(2.9, 2.9, 0.3, 0, 12.2, 0, o.hatC || '#3b3a6e', 10); k.cone(1.7, 5.2, 0, 12.4, 0, o.hatC || '#3b3a6e', 7, 0, { rz: -0.18 }); },
  tonsure(k) { k.ball(1.62, 0.15, 11.5, 0, P.skin, 0); k.ball(1.66, 0.05, 11.75, 0, P.hair, 0, 0, null, 0.45); },
  tricorne(k) { k.cyl(1.5, 1.6, 1.2, 0, 12.2, 0, '#26211d', 6); k.cyl(2.8, 2.8, 0.35, 0, 12.4, 0, '#26211d', 3, 0, { ry: PI / 2 }); },
  shako(k) { k.cyl(1.6, 1.85, 3.0, 0, 11.9, 0, '#25211e', 8); k.box(0.4, 0.6, 2.6, 1.6, 12.0, 0, '#25211e'); k.cyl(0.42, 0.42, 1.9, 0.2, 14.9, 0, '#ffffff', 5, T); k.box(0.5, 0.6, 0.5, 1.75, 13.6, 0, P.brass, ME); },
  mitre(k) { k.tbox(3.3, 3.3, 1.8, 2.4, 4.4, 0, 11.8, 0, '#2a2420', 0, null, -0.6, 0); k.box(0.3, 3.4, 2.5, 1.65, 11.9, 0, P.brass, ME, { rz: 0.12 }); },
  bicorne(k) { k.cyl(2.9, 2.9, 1.9, 0, 12.0, 0, '#1f1c1a', 3, 0, { ry: 0, rx: PI / 2 }); k.cone(0.4, 2.2, 0.4, 13.4, 0, '#ffffff', 5, T); },
  morion(k) { k.dome(2.0, 2.2, 0, 11.6, 0, P.steel, 8, ME); k.box(0.3, 1.2, 3.4, 0, 13.1, 0, P.steel, ME); k.cyl(2.6, 2.6, 0.25, 0, 11.6, 0, P.steel, 8, ME); },
  crested(k) { k.dome(1.95, 2.3, 0, 11.4, 0, P.steelL, 8, ME); k.box(3.6, 0.9, 0.5, -0.6, 13.4, 0, '#2a201a'); k.box(3.0, 1.3, 0.4, -1.4, 12.5, 0, '#2a201a', 0, { rz: 0.6 }); },
  ww(k, o) { k.dome(2.05, 1.8, 0, 11.7, 0, o.helmC || P.oliveD, 8); k.cyl(2.6, 2.6, 0.22, 0, 11.6, 0, o.helmC || P.oliveD, 9); k.cyl(2.08, 2.08, 0.42, 0, 11.75, 0, '#ffffff', 8, T); },
  cap(k) { k.cyl(1.75, 1.75, 1.1, 0, 12.3, 0, P.olive, 8); k.box(1.6, 0.25, 2.2, 1.3, 12.2, 0, '#22211d'); k.cyl(1.78, 1.78, 0.35, 0, 12.3, 0, '#ffffff', 8, T); },
  modern(k, o) { k.dome(2.15, 2.0, 0, 11.6, 0, o.helmC || P.tanD, 8); k.box(0.7, 0.9, 1.6, 1.9, 12.4, 0, '#202326'); k.box(0.9, 0.6, 2.7, 1.4, 11.2, 0, '#1b1d20'); },
  goth(k) { // powered plate helm: a box with a glowing visor and a crest in team colour
    k.tbox(3.0, 3.0, 2.5, 2.6, 3.0, 0.1, 10.2, 0, P.iron, ME);
    k.box(0.3, 0.45, 2.3, 1.55, 11.6, 0, P.red, G);
    k.box(0.5, 0.7, 1.3, 1.6, 10.5, 0, P.brass, ME); // rebreather grille
    k.box(3.2, 1.1, 0.55, -0.2, 13.2, 0, '#ffffff', T);
  },
  gothhood(k) { k.ball(2.0, 0, 11.6, 0, '#2b2a2a', 0, 0, null, 1.15); k.box(0.3, 0.35, 0.5, 1.75, 11.5, 0.6, P.red, G); k.box(0.3, 0.35, 0.5, 1.75, 11.5, -0.6, P.red, G); },
  skullmask(k) { k.ball(2.0, -0.2, 11.7, 0, '#2b2a2a', 0, 0, null, 1.1); k.ball(1.35, 0.7, 11.3, 0, P.bone, 0); k.box(0.3, 0.4, 0.45, 1.95, 11.5, 0.5, '#151515'); k.box(0.3, 0.4, 0.45, 1.95, 11.5, -0.5, '#151515'); },
  halo(k) { HEADS.goth(k); k.torus(2.4, 0.22, -1.2, 13.2, 0, P.gold, 14, ME, { rz: PI / 2 }); },
  // the races' Medieval helms (RACE_LOOK heads swaps them in): same steel, iron and brass, their own cut
  orchelm(k) { k.cyl(1.7, 1.95, 1.7, 0, 11.2, 0, P.iron, 7, ME); k.cone(0.5, 2.0, -0.3, 12.8, 0, P.bone, 5, 0, { rz: 0.35 }); for (const z of [-1, 1]) k.cone(0.34, 1.5, -0.1, 12.2, z * 1.35, P.bone, 4, 0, { rx: z * 0.8 }); },
  elfhelm(k) { k.cyl(1.6, 1.7, 1.0, 0, 11.1, 0, P.steelL, 8, ME); k.cone(1.6, 3.8, 0, 12.1, 0, P.steelL, 8, ME, { rz: 0.3 }); k.box(3.0, 0.6, 0.25, -0.7, 13.0, 0, P.gold, ME, { rz: -0.45 }); },
  elfgreat(k) { k.cyl(1.75, 1.8, 2.4, 0, 10.4, 0, P.steelL, 8, ME); k.cone(1.75, 3.6, 0, 12.8, 0, P.steelL, 8, ME, { rz: 0.3 }); for (const z of [-1, 1]) k.box(3.4, 1.4, 0.25, -0.6, 12.6, z * 1.7, P.gold, ME, { rz: -0.55 }); },
  dwarfhelm(k) { k.dome(2.0, 1.9, 0, 11.5, 0, P.steel, 8, ME); k.cyl(2.15, 2.15, 0.5, 0, 11.3, 0, P.brass, 8, ME); k.box(0.35, 1.8, 0.5, 1.95, 10.0, 0, P.steel, ME); k.box(0.3, 0.5, 0.5, 0, 13.3, 0, P.brass, ME); },
  dwarfgreat(k) { k.cyl(2.0, 1.9, 3.0, 0, 10.2, 0, P.steel, 8, ME); k.cyl(2.1, 2.1, 0.45, 0, 13.0, 0, P.brass, 8, ME); k.box(0.3, 0.35, 2.4, 1.85, 11.7, 0, P.ironD); k.box(0.6, 0.9, 0.6, 0, 13.4, 0, P.brass, ME); }
};
const headOf = o => (LOOK && LOOK.heads && LOOK.heads[o.head]) || o.head; // a race swaps Humanity's Medieval helms for its own

// ---------------------------------------------------------------- the body
// o: coat, coatF, legs, boots, sleeve, skin, head, bulk, robe, belt, pads (pauldron colour), cross (cross belts), back(k), cape
function body(k, o) {
  const W = o.bulk || 1, skin = o.skin || P.skin;
  if (o.robe) k.tbox(4.4 * W, 3.6 * W, 3.2 * W, 2.6 * W, 6.0, 0, 0, 0, o.robe, o.robeF || 0);
  else for (const s of [-1, 1]) {
    k.push().part(M.LEG, 0, 5.3, s * 0.95 * W, s < 0 ? 0 : 1);
    k.box(1.65 * W, 4.4, 1.75 * W, 0, 1.0, s * 0.95 * W, o.legs || P.leather);
    k.box(1.95 * W, 1.25, 2.0 * W, 0.2, 0, s * 0.95 * W, o.boots || P.leatherD);
    k.pop();
  }
  k.tbox(3.4 * W, 2.45 * W, 4.0 * W, 2.8 * W, 4.4, 0, 5.2, 0, o.coat, o.coatF || 0);
  if (o.belt !== false) k.box(3.55 * W, 0.75, 2.6 * W, 0, 5.6, 0, o.belt || P.leatherD);
  if (o.cross) { k.box(0.5, 5.2, 2.9 * W, 0.1, 5.3, 0, o.cross, 0, { rx: 0.55 }); k.box(0.5, 5.2, 2.9 * W, 0.1, 5.3, 0, o.cross, 0, { rx: -0.55 }); }
  if (o.pads) for (const s of [-1, 1]) k.ball(1.55 * W, 0, 9.2, s * 2.15 * W, o.pads, 0, o.padsF != null ? o.padsF : T, null, 0.75);
  if (o.cape) k.tbox(3.6 * W, 0.4, 3.0 * W, 0.4, 7.5, -1.5 * W, 1.6, 0, o.cape, o.capeF || 0);
  k.box(1.1, 0.9, 1.1, 0, 9.4, 0, skin);
  const head = headOf(o);
  (HEADS[head] || HEADS.bare)(k, o);
  if (!/^(goth|halo|gothhood|skullmask|greathelm|dwarfgreat)$/.test(head)) k.box(0.5, 1.4, 1.9, 1.35, 10.6, 0, skin); // the face, so the head turns the right way
  if (o.back) o.back(k);
}
// an arm as two beams shoulder -> elbow -> hand (points in model space), with a fist
function arm(k, sh, el, ha, c, W = 1, hand = P.skin) {
  k.beam(sh, el, 1.35 * W, c); k.beam(el, ha, 1.2 * W, c); k.ball(0.75 * W, ha[0], ha[1], ha[2], hand, 0);
}
const SH = 9.3; // shoulder height
// arms hanging, one free (swings), one carrying (part set by caller)
function freeArm(k, o, s = -1) { const W = o.bulk || 1, z = s * 2.3 * W; k.push().part(M.ARM, 0, SH, z, 1); arm(k, [0, SH, z], [0.4, 6.9, z * 1.05], [1.1, 4.9, z], o.sleeve || o.coat, W, o.hand); k.pop(); }

// weapons drawn in model space at the hands; each sets its own part
const WPN = {
  // one-handed melee: arm down, blade up-forward; chop swing about the shoulder
  sword(k, o, len = 6.2, c = P.steelL) {
    const W = o.bulk || 1, z = 2.3 * W;
    k.push().part(M.WEAPON, 0, SH, z, 1);
    arm(k, [0, SH, z], [0.9, 7.0, z + 0.2], [2.3, 6.0, z], o.sleeve || o.coat, W, o.hand);
    k.box(0.5, 1.4, 0.5, 2.3, 5.3, z, P.leatherD); k.box(0.5, 0.35, 2.0, 2.3, 6.6, z, P.brass, ME);
    k.box(0.4, len, 0.9, 2.3, 6.9, z, c, ME, { rz: -0.18 });
    k.pop();
  },
  axe(k, o) { const W = o.bulk || 1, z = 2.3 * W; k.push().part(M.WEAPON, 0, SH, z, 1); arm(k, [0, SH, z], [0.9, 7.0, z + 0.2], [2.3, 6.0, z], o.sleeve || o.coat, W, o.hand); k.beam([2.0, 4.6, z], [3.6, 12.4, z], 0.55, P.timber); k.box(2.6, 2.6, 0.4, 3.9, 10.4, z, P.steel, ME); k.pop(); },
  // a spear or pike held in the right hand, point up and forward; thrust
  spear(k, o, len = 19, tilt = 0.3) {
    const W = o.bulk || 1, z = 2.3 * W;
    k.push().part(M.WEAPON, 0, SH, z, 2);
    arm(k, [0, SH, z], [1.0, 7.2, z + 0.3], [2.4, 7.4, z], o.sleeve || o.coat, W, o.hand);
    const a = [2.4 - Math.sin(tilt) * 7, 7.4 - Math.cos(tilt) * 7, z], b = [2.4 + Math.sin(tilt) * (len - 7), 7.4 + Math.cos(tilt) * (len - 7), z];
    k.beam(a, b, 0.5, P.timber); k.cone(0.55, 2.2, b[0], b[1], b[2], P.steelL, 4, ME, { rz: -tilt });
    k.pop();
  },
  // a pike levelled forward with both hands
  pike(k, o, len = 30) {
    const W = o.bulk || 1;
    k.push().part(M.WEAPON, 0, SH, 0, 2);
    arm(k, [0, SH, 2.3 * W], [0.5, 7.2, 2.4], [1.4, 7.6, 1.0], o.sleeve || o.coat, W, o.hand);
    arm(k, [0, SH, -2.3 * W], [1.8, 8.4, -2.0], [3.8, 8.6, -0.6], o.sleeve || o.coat, W, o.hand);
    const a = [-6, 5.4, 0.6], d = [Math.cos(0.32), Math.sin(0.32)], b = [a[0] + d[0] * len, a[1] + d[1] * len, 0.2];
    k.beam(a, b, 0.5, P.timber); k.cone(0.6, 2.6, b[0], b[1], b[2], P.steelL, 4, ME, { rz: -(PI / 2 - 0.32) });
    k.pop();
  },
  shield(k, o, kind = 'heater', c = '#ffffff', f = T) {
    const W = o.bulk || 1, z = -2.4 * W;
    k.push().part(M.ARM, 0, SH, z, 1);
    arm(k, [0, SH, z], [0.9, 7.2, z - 0.2], [2.2, 6.8, z + 0.4], o.sleeve || o.coat, W, o.hand);
    if (kind === 'round') { k.cyl(2.9, 2.9, 0.5, 2.7, 6.4, z - 0.3, c, 10, f, { rz: -PI / 2, at: [0, 0, 0] }); k.ball(0.6, 3.25, 6.4, z - 0.3, P.steel, 0, ME); }
    else { k.tbox(4.2, 0.55, 3.0, 0.55, 5.6, 2.7, 3.6, z - 0.1, c, f, { ry: PI / 2 }); k.box(0.3, 3.6, 0.6, 3.05, 4.6, z - 0.1, P.brass, ME); }
    k.pop();
  },
  // two-handed long gun held at the chest: musket, rifle, carbine, energy rifles
  gun(k, o, g = {}) {
    const W = o.bulk || 1, len = g.len || 10, y = g.y || 8.3;
    k.push().part(M.WEAPON, 0, SH, 0, 0);
    arm(k, [0, SH, 2.3 * W], [0.3, 7.0, 2.5 * W], [1.9, y - 0.6, 0.9], o.sleeve || o.coat, W, o.hand);
    arm(k, [0, SH, -2.3 * W], [2.0, 7.6, -2.0 * W], [4.6, y - 0.3, -0.1], o.sleeve || o.coat, W, o.hand);
    const c = g.c || P.timber, m = g.m || P.iron;
    k.box(len * 0.42, g.stock || 1.05, 0.75, 0.6 + len * 0.21, y - 1.0, 0.3, c);            // stock
    k.beam([2.0, y, 0.25], [2.0 + len * 0.95, y + 0.25, 0.1], g.bore || 0.55, m, ME, 6); // barrel
    if (g.bay) k.beam([2.0 + len * 0.95, y + 0.25, 0.1], [2.0 + len * 0.95 + g.bay, y + 0.3, 0.1], 0.25, P.steelL, ME);
    if (g.mag) k.box(0.9, g.mag, 0.6, 3.6, y - 0.6 - g.mag, 0.2, m, ME);
    if (g.optic) k.box(2.2, 0.7, 0.6, 3.6, y + 0.45, 0.2, '#1d2024', ME);
    if (g.glow) k.box(len * 0.35, 0.45, 0.85, 2.2 + len * 0.45, y + 0.5, 0.2, g.glow, G);
    if (g.box) k.box(g.box[0], g.box[1], 1.4, 2.6 + g.box[0] / 2, y - 0.8, 0.25, g.boxC || P.iron, ME);
    if (g.extra) g.extra(k, y);
    k.pop();
  },
  bow(k, o) {
    const W = o.bulk || 1;
    k.push().part(M.WEAPON, 0, SH, 0, 3);
    arm(k, [0, SH, -2.3 * W], [2.6, 9.4, -1.8], [5.0, 9.6, -0.9], o.sleeve || o.coat, W, o.hand);
    arm(k, [0, SH, 2.3 * W], [-0.2, 9.0, 2.4], [1.6, 10.2, 0.5], o.sleeve || o.coat, W, o.hand);
    const x = 5.2, y = 9.6, z = -0.9, c = P.timberD;
    k.beam([x, y, z], [x - 0.9, y + 3.6, z], 0.45, c); k.beam([x - 0.9, y + 3.6, z], [x - 2.0, y + 6.2, z], 0.4, c);
    k.beam([x, y, z], [x - 0.9, y - 3.6, z], 0.45, c); k.beam([x - 0.9, y - 3.6, z], [x - 2.0, y - 6.2, z], 0.4, c);
    k.beam([x - 2.0, y + 6.2, z], [1.6, 10.2, 0.4], 0.12, P.linen); k.beam([x - 2.0, y - 6.2, z], [1.6, 10.2, 0.4], 0.12, P.linen);
    k.pop();
  },
  staff(k, o, c = P.cyan, top = 'orb') {
    const W = o.bulk || 1, z = 2.3 * W;
    k.push().part(M.WEAPON, 0, SH, z, 3);
    arm(k, [0, SH, z], [1.2, 8.0, z + 0.3], [2.6, 8.6, z], o.sleeve || o.coat, W, o.hand);
    k.beam([2.6, 0.4, z], [2.8, 17, z], 0.55, P.timberD);
    if (top === 'orb') { k.ball(1.2, 2.8, 17.8, z, c, 0, G); k.torus(1.3, 0.22, 2.8, 17.8, z, P.brass, 8, ME); }
    else if (top === 'rod') { k.beam([2.8, 17, z], [2.8, 21, z], 0.3, P.brass, ME); k.ball(0.7, 2.8, 21.3, z, c, 0, G); }
    else { k.box(1.4, 1.4, 1.4, 2.8, 17, z, c, G); }
    k.pop();
  },
  banner(k, o, h = 22, w = 8, hang = false) {
    const W = o.bulk || 1, z = 2.3 * W;
    k.push().part(M.WEAPON, 0, SH, z, 3);
    arm(k, [0, SH, z], [1.0, 7.6, z + 0.3], [2.2, 8.4, z], o.sleeve || o.coat, W, o.hand);
    k.beam([2.2, 0.8, z], [2.2, h, z], 0.5, P.timberD); k.ball(0.6, 2.2, h + 0.4, z, P.gold, 0, ME);
    k.pop();
    k.push().part(M.CLOTH, 2.2, h - 0.5, z, hang ? 1 : 0);
    if (hang) { k.box(0.3, w * 0.4, w * 0.06, 2.2, h - 0.6, z, P.gold, ME, { ry: 0 }); k.box(w * 0.55, w * 0.95, 0.25, 2.2 + w * 0.28, h - 0.6 - w * 0.95, z, '#ffffff', T); }
    else k.box(w, w * 0.62, 0.25, 2.2 + w / 2, h - 0.5 - w * 0.62, z, '#ffffff', T);
    k.pop();
  }
};

// ---------------------------------------------------------------- base and assembly helpers
function disc(k, r) { k.torus(r * 0.88, r * 0.065, 0, 0.14, 0, '#ffffff', 22, T | F.FEET); } // a thin ring in the team colour round the feet (not on the dead)
// a soldier: body + weapon + free arm unless the weapon takes both hands
function soldier(k, o) {
  if (BARE) o = Object.assign({}, o, { sleeve: P.skin, hand: P.skin }); // Medieval Orcs fight bare-armed (green arms read at any zoom)
  body(k, o);
  const w = o.weapon;
  if (typeof w === 'function') w(k, o);
  if (!o.twoHand && !o.shield) freeArm(k, o, -1);
  if (o.shield) WPN.shield(k, o, o.shield, o.shieldC, o.shieldF);
}
const at = (k, x, z, fn, r = 0) => { k.push().at(x, 0, z).rot(0, r, 0); fn(); k.pop(); };

// ---------------------------------------------------------------- dress per Age
const DRESS = {
  1: { coat: '#ffffff', coatF: T, sleeve: P.steelL, legs: P.leather, boots: P.leatherD, belt: P.leatherD },
  2: { coat: '#ffffff', coatF: T, sleeve: '#ffffff', legs: P.whitewash, boots: '#26221f', belt: P.whitewash, cross: P.whitewash },
  3: { coat: P.olive, sleeve: P.olive, legs: P.oliveD, boots: '#3a2e24', belt: '#5b5034', helmC: P.oliveD },
  4: { coat: P.khaki, sleeve: P.khaki, legs: P.tanD, boots: '#4a3f33', belt: '#5c5648', helmC: P.tanD },
  5: { coat: P.iron, sleeve: P.ironD, legs: P.ironD, boots: P.darkD, belt: P.brass, pads: '#ffffff', bulk: 1.18, hand: P.ironD }
};
const dress = (age, extra) => Object.assign({}, DRESS[age], extra);
// Modern plate carrier, pouches, radio; World War webbing and pack
function carrier(k, c = '#ffffff', f = T) { k.tbox(3.8, 3.1, 4.1, 3.2, 3.4, 0.1, 6.0, 0, c, f); k.box(0.9, 1.2, 2.6, 1.95, 6.3, 0, '#4d4a3e'); k.box(1.6, 3.0, 2.4, -2.0, 6.4, 0, '#55513f'); }
function webbing(k) { k.box(1.8, 2.8, 2.6, -2.0, 6.0, 0, '#5d5638'); k.box(1.0, 0.9, 2.8, -2.1, 8.9, 0, '#6b6142'); k.box(0.7, 0.8, 0.7, 1.9, 6.0, 1.2, '#4b4430'); k.box(0.7, 0.8, 0.7, 1.9, 6.0, -1.2, '#4b4430'); }
function gothPack(k, smoke = true) { k.box(2.2, 4.4, 3.6, -2.5, 6.4, 0, P.iron, ME); k.cyl(0.5, 0.5, 2.6, -2.9, 10.4, 1.0, P.brass, 6, ME); k.cyl(0.5, 0.5, 2.6, -2.9, 10.4, -1.0, P.brass, 6, ME); if (smoke) k.ball(0.75, -1.4, 8.4, 0, P.bone, 0); }
function seals(k) { k.box(0.3, 2.2, 0.8, 1.9, 4.0, 0.9, P.linen); k.ball(0.45, 2.0, 6.3, 0.9, P.cloth, 0); }

// ---------------------------------------------------------------- horses and riders
// race mounts (set by unitGeometry while it builds a race rider): an Orc boar or wolf, an Elf elk, a Dwarf ram or goat. Same leg
// pivots and saddle height as the horse, so the rider sits and the walk cycle runs alike.
let MOUNT = null, BARE = false, LOOK = null; // set by unitGeometry while a race unit's recipe builds
function beast(k, kind, o) {
  const BE = {
    boar: { c: '#4d3d31', leg: 1.8 }, wolf: { c: '#706b63', leg: 1.05 }, elk: { c: '#7e6045', leg: 1.1 },
    ram: { c: '#8a7d6a', leg: 1.5, wool: '#d6ccb9' }, goat: { c: '#76695a', leg: 1.25, wool: '#9a8c78' }
  }[kind];
  const c = BE.c, d = shade(c, 0.7), W = BE.leg;
  for (const [x, z, sub] of [[4.2, 1.5, 0], [4.2, -1.5, 1], [-4.4, 1.5, 2], [-4.4, -1.5, 3]]) {
    k.push().part(M.HLEG, x, 8.0, z, sub);
    k.box(W, 5.6, W * 1.08, x, 2.4, z, c); k.box(W * 0.78, 2.5, W * 0.85, x, 0, z, d); k.box(W * 0.95, 0.6, W, x + 0.1, 0, z, '#2a2622');
    k.pop();
  }
  if (kind === 'boar') {
    k.tbox(13, 6.6, 12, 5.8, 5.8, 0, 6.6, 0, c);                                   // a deep, round barrel
    k.box(4.2, 1.8, 1.0, 4.6, 11.6, 0, '#2a211b'); k.box(3.4, 1.4, 0.9, -3.6, 11.9, 0, '#2a211b'); // bristles
    k.beam([5.4, 10.0, 0], [7.8, 11.0, 0], 4.4, c);                                 // short thick neck
    k.tbox(3.4, 3.4, 1.8, 2.2, 4.4, 8.0, 10.6, 0, c, 0, { rz: -1.8 });              // the head, low and forward
    k.cyl(0.95, 0.95, 0.5, 12.6, 10.0, 0, '#7f6152', 8, 0, { rz: Math.PI / 2 });     // snout
    for (const z of [-1, 1]) { k.cone(0.34, 2.4, 11.6, 9.0, z * 1.05, P.bone, 5, 0, { rz: -0.45 }); k.cone(0.6, 1.4, 8.6, 12.6, z * 1.1, c, 4); }
    k.beam([-6.4, 10.2, 0], [-7.0, 8.2, 0], 0.5, d);
  } else if (kind === 'wolf') {
    k.tbox(12, 3.8, 10.5, 3.4, 4.4, 0, 7.8, 0, c);
    k.ball(2.5, 5.4, 11.2, 0, '#8d887e', 0, 0, null, 0.9);                         // ruff
    k.beam([5.2, 10.8, 0], [7.6, 13.4, 0], 2.6, c);
    k.tbox(2.6, 2.6, 0.8, 1.0, 4.8, 7.6, 13.4, 0, c, 0, { rz: -1.8 });              // a long tapering muzzle
    for (const z of [-1, 1]) k.cone(0.5, 1.7, 7.6, 14.6, z * 0.85, c, 4);
    k.beam([-6.0, 10.8, 0], [-9.4, 8.4, 0], 1.3, '#8d887e');                       // bushy tail
  } else if (kind === 'elk') {
    k.tbox(12.5, 4.2, 11.5, 3.8, 5.0, 0, 7.4, 0, c);
    k.box(1.2, 3.0, 3.6, -6.2, 8.4, 0, '#d9ccb0');                                  // pale rump
    k.beam([5.2, 10.6, 0], [8.0, 15.6, 0], 2.7, c);
    k.box(2.0, 2.0, 2.2, 6.4, 10.6, 0, '#4d3a2a');                                  // dark throat mane
    k.tbox(2.2, 2.0, 1.4, 1.4, 4.6, 9.4, 14.8, 0, c, 0, { rz: -1.9 });
    const A = '#dccba6';
    for (const z of [-1, 1]) {
      k.beam([8.8, 16.4, z * 0.7], [8.0, 19.8, z * 3.0], 0.36, A);
      k.beam([8.4, 18.2, z * 1.9], [10.4, 19.6, z * 2.4], 0.3, A);
      k.beam([8.0, 19.8, z * 3.0], [6.8, 21.2, z * 3.5], 0.3, A);
      k.beam([8.0, 19.8, z * 3.0], [9.2, 21.6, z * 3.8], 0.3, A);
    }
  } else { // ram, goat
    k.tbox(12.5, 6.0, 11.5, 5.6, 5.4, 0, 7.0, 0, BE.wool);                        // a woolly barrel
    k.beam([5.2, 10.4, 0], [7.6, 13.4, 0], 3.2, BE.wool);
    k.tbox(2.6, 2.4, 1.6, 1.8, 4.0, 7.8, 13.6, 0, c, 0, { rz: -2.1 });
    if (kind === 'ram') for (const z of [-1, 1]) k.torus(1.25, 0.5, 8.0, 14.2, z * 1.7, '#b9a684', 10, 0, { rx: Math.PI / 2 });
    else { for (const z of [-1, 1]) k.cone(0.38, 3.4, 7.8, 14.6, z * 0.8, '#3a332a', 5, 0, { rz: 0.65 }); k.box(0.6, 1.6, 0.6, 10.6, 10.6, 0, BE.wool); }
    k.beam([-6.2, 10.4, 0], [-6.8, 9.2, 0], 0.7, BE.wool);
  }
  if (o.bard) { k.tbox(13.6, 5.4, 12.6, 5.0, 3.4, 0, 6.6, 0, o.bard, o.bardF != null ? o.bardF : T); }
  k.box(3.6, 0.7, 4.8, -0.2, 12.3, 0, o.saddle || P.leatherD);
}
function horse(k, o = {}) {
  if (MOUNT) return beast(k, MOUNT, o);
  const c = o.c || '#6b4a30', d = shade(c, 0.7), L = o.len || 1;
  for (const [x, z, sub] of [[4.2, 1.5, 0], [4.2, -1.5, 1], [-4.4, 1.5, 2], [-4.4, -1.5, 3]]) {
    k.push().part(M.HLEG, x, 8.0, z, sub);
    k.box(1.3, 5.6, 1.4, x, 2.4, z, c); k.box(1.0, 2.5, 1.1, x, 0, z, d); k.box(1.25, 0.6, 1.3, x + 0.1, 0, z, '#2a2622');
    k.pop();
  }
  k.tbox(12.5 * L, 4.4, 11.5 * L, 4.0, 5.0, 0, 7.4, 0, c);      // barrel
  k.beam([5.2, 10.6, 0], [8.4, 15.6, 0], 3.0, c);                // neck
  k.tbox(2.4, 2.4, 1.6, 2.0, 5.2, 10.2, 13.6, 0, c, 0, { rz: -1.95 }); // head
  k.box(5.4, 1.2, 0.7, 6.6, 14.9, 0, '#2a211b', 0, { rz: 0.95 }); // mane
  k.beam([-6.0, 11.5, 0], [-7.6, 6.0, 0], 1.0, '#2a211b');       // tail
  if (o.bard) { k.tbox(13.6, 5.4, 12.6, 5.0, 3.4, 0, 6.6, 0, o.bard, o.bardF != null ? o.bardF : T); }
  if (o.plate) { k.box(3.0, 3.6, 4.7, 6.2, 10.0, 0, P.steel, ME, { rz: 0.5 }); }
  k.box(3.6, 0.7, 4.8, -0.2, 12.3, 0, o.saddle || P.leatherD);
}
// a rider on the horse: no legs, sits at y 12.5
function rider(k, o) {
  if (BARE) o = Object.assign({}, o, { sleeve: P.skin, hand: P.skin });
  k.push().at(-0.3, 7.6, 0);
  for (const s of [-1, 1]) k.box(4.2, 1.6, 1.6, 0.8, 4.0, s * 2.2, o.legs || P.leather, 0, { rz: -0.4 });
  const r = Object.assign({}, o, { legs: null }); r.robe = null;
  k.tbox(3.4, 2.45, 4.0, 2.8, 4.4, 0, 5.2, 0, o.coat, o.coatF || 0);
  if (o.belt !== false) k.box(3.55, 0.75, 2.6, 0, 5.6, 0, o.belt || P.leatherD);
  if (o.pads) for (const s of [-1, 1]) k.ball(1.55, 0, 9.2, s * 2.15, o.pads, 0, T, null, 0.75);
  if (o.cape) k.tbox(3.6, 0.4, 3.0, 0.4, 7.5, -1.5, 1.6, 0, o.cape, o.capeF || 0);
  k.box(1.1, 0.9, 1.1, 0, 9.4, 0, o.skin || P.skin);
  (HEADS[headOf(o)] || HEADS.bare)(k, o);
  if (o.weapon) o.weapon(k, r);
  if (!o.twoHand) freeArm(k, r, -1);
  k.pop();
}

// ---------------------------------------------------------------- vehicles
function tracks(k, L, W, h, c = '#2d2c2a', wheels = 5) {
  for (const s of [-1, 1]) {
    k.tbox(L, 2.4, L * 0.92, 2.4, h, 0, 0.2, s * (W / 2 - 1.2), c);
    for (let i = 0; i < wheels; i++) k.cyl(h * 0.36, h * 0.36, 2.6, -L / 2 + 2 + i * (L - 4) / (wheels - 1), h * 0.42, s * (W / 2 - 1.2), '#4a4844', 7, ME, { rx: PI / 2, at: [0, -1.3, 0] });
  }
}
function wheels(k, xs, W, r, c = '#25231f') { for (const x of xs) for (const s of [-1, 1]) k.cyl(r, r, 1.4, x, r, s * W / 2, c, 9, 0, { rx: PI / 2, at: [0, -0.7, 0] }); }
// a turret with a barrel; pivot at (tx, ty) on the hull
function turret(k, o) {
  const { x = 0, y, w, d, h, c, len, bore = 0.9, mantlet = true, shape = 'box', tf = 0 } = o;
  k.push().part(M.TURRET, x, y, 0);
  if (shape === 'round') k.cyl(w / 2, w / 2 * 0.85, h, x, y, 0, c, 9, tf);
  else k.tbox(w, d, w * 0.82, d * 0.8, h, x, y, 0, c, tf);
  if (o.band) k.tbox(w * 1.01, d * 1.01, w * 0.93, d * 0.92, h * 0.28, x, y + h * 0.3, 0, '#ffffff', T);
  if (o.extra) o.extra(k);
  k.pop();
  k.push().part(M.BARREL, x, y, 0);
  if (mantlet) k.box(1.6, h * 0.7, d * 0.45, x + w / 2, y + h * 0.15, 0, c);
  k.beam([x + w / 2, y + h * 0.5, 0], [x + w / 2 + len, y + h * 0.5, 0], bore, o.bc || mixc(c, P.ironD, 0.6), ME, 6);
  if (o.brake) k.box(1.6, bore * 1.6, bore * 1.6, x + w / 2 + len, y + h * 0.5 - bore * 0.8, 0, shade(c, 0.7), ME);
  k.pop();
}

// ---------------------------------------------------------------- aircraft (front +X)
function planeBody(k, o) {
  const { len, r, c, wing, wingX = 0, tail = 1, f = 0 } = o;
  k.beam([-len / 2, 0, 0], [len / 2, 0, 0], r * 2, c, f, 8);
  k.cone(r, len * 0.16, len / 2, 0, 0, c, 8, f, { rz: -PI / 2 });
  k.box(wing.d, 0.5, wing.span, wingX, -r * 0.3, 0, o.wc || c, o.wf || 0);
  k.box(3.2 * tail, 0.4, 8 * tail, -len / 2 + 1.6, 0.2, 0, c, 0);
  k.box(3.4 * tail, 4.2 * tail, 0.45, -len / 2 + 1.4, 0.2, 0, '#ffffff', T);
}
function prop(k, x, y, z, r = 4.2) { k.push().part(M.PROP, x, y, z); k.box(0.3, r * 2, 0.7, x, y - r, z, '#2a2826'); k.box(0.3, 0.7, r * 2, x, y - 0.35, z, '#2a2826'); k.pop(); }
function rotor(k, y, r, sub = 0, x = 0) { k.push().part(M.ROTOR, x, y, 0, sub); k.box(r * 2, 0.25, 1.1, x, y, 0, '#2a2a2a'); k.box(1.1, 0.25, r * 2, x, y, 0, '#2a2a2a'); k.pop(); }

// ---------------------------------------------------------------- recipes
// Each returns nothing; it builds into k. u = the sim def (for age). Air units are built at their flying height 0 (the view
// lifts them).
const R = {};
// ---- Age 1: Medieval
R.spearman = k => soldier(k, dress(1, { head: 'kettle', weapon: (k, o) => WPN.spear(k, o, 20, 0.25), shield: 'round', shieldC: '#ffffff' }));
R.swordsman = k => soldier(k, dress(1, { head: 'nasal', sleeve: P.steelL, legs: P.steel, weapon: (k, o) => WPN.sword(k, o), shield: 'heater' }));
R.archer = k => soldier(k, dress(1, { head: 'hood', hoodC: '#5b6a3a', sleeve: '#6e6a44', weapon: WPN.bow, twoHand: true, back: k => { k.cyl(0.8, 0.9, 5.5, -1.7, 6.0, 1.0, P.leather, 6, 0, { rz: 0.3 }); } }));
R.crossbow = k => soldier(k, dress(1, { head: 'kettle', twoHand: true, weapon: (k, o) => WPN.gun(k, o, { len: 7, stock: 1.2, extra: (k, y) => { k.box(0.6, 0.4, 7.0, 7.4, y - 0.1, 0.25, P.timberD); } }), back: k => k.box(1.0, 3.0, 1.6, -1.8, 5.6, 1.2, P.leather) }));
R.knight = k => { horse(k, { c: '#5b4636', bard: '#ffffff', plate: true }); rider(k, dress(1, { head: 'greathelm', sleeve: P.steel, coat: '#ffffff', coatF: T, weapon: (k, o) => WPN.spear(k, o, 22, 1.1), shield: 'heater' })); };
R.scout = k => { horse(k, { c: '#8a6a45', len: 0.95 }); rider(k, dress(1, { head: 'hood', hoodC: '#4a5a34', coat: '#6b6a3e', coatF: 0, sleeve: '#6b6a3e', cape: '#ffffff', capeF: T })); };
R.priest = k => soldier(k, { robe: '#e4dccb', coat: '#e4dccb', sleeve: '#e4dccb', head: 'tonsure', weapon: (k, o) => WPN.staff(k, o, P.holy, 'cross'), back: k => { k.box(0.3, 4.6, 1.5, 1.8, 5.0, 0, '#ffffff', T); } });
R.drummer = k => soldier(k, dress(1, { head: 'hood', hoodC: '#ffffff', twoHand: true, weapon: (k, o) => { k.push().part(M.ARM, 0, SH, 0, 0); arm(k, [0, SH, 2.3], [1.4, 7.6, 2.6], [2.8, 7.6, 1.2], o.coat); arm(k, [0, SH, -2.3], [1.4, 7.6, -2.6], [2.8, 7.6, -1.2], o.coat); k.pop(); k.cyl(2.0, 2.0, 2.6, 2.6, 4.6, 0, '#ffffff', 10, T); k.cyl(2.05, 2.05, 0.3, 2.6, 7.2, 0, P.linen, 10); } }));
R.stormmage = k => soldier(k, { robe: '#3b3a6e', coat: '#3b3a6e', sleeve: '#3b3a6e', head: 'wizard', hair: '#d8d2c4', cape: '#ffffff', capeF: T, weapon: (k, o) => WPN.staff(k, o, P.cyan, 'orb') });
R.marshal = k => { horse(k, { c: '#e8e2d6', bard: '#ffffff', plate: true }); rider(k, dress(1, { head: 'greathelm', coat: '#ffffff', coatF: T, cape: '#ffffff', capeF: T, twoHand: false, weapon: (k, o) => WPN.banner(k, o, 30, 10, true) })); };
R.champion = k => soldier(k, dress(1, { head: 'greathelm', bulk: 1.15, sleeve: P.steel, legs: P.steel, coat: P.steelL, coatF: ME, pads: '#ffffff', cape: '#ffffff', capeF: T, twoHand: true, weapon: (k, o) => {
  k.push().part(M.WEAPON, 0, SH, 0, 1); arm(k, [0, SH, 2.6], [1.2, 7.4, 2.4], [2.6, 7.0, 0.6], P.steel, 1.15); arm(k, [0, SH, -2.6], [1.4, 7.6, -2.2], [2.8, 7.2, -0.3], P.steel, 1.15);
  k.box(0.6, 1.8, 0.6, 2.8, 5.6, 0.1, P.leatherD); k.box(0.6, 0.4, 3.2, 2.8, 7.4, 0.1, P.brass, ME); k.box(0.5, 11, 1.3, 2.9, 7.8, 0.1, P.steelL, ME, { rz: -0.12 }); k.pop(); } }));
// ---- Age 2: Gunpowder
const musket = (bay = 2.6) => (k, o) => WPN.gun(k, o, { len: 12.5, bay, stock: 1.0 });
R.musketeer = k => soldier(k, dress(2, { head: 'shako', twoHand: true, weapon: musket(), back: k => k.box(1.6, 2.6, 2.6, -2.0, 6.2, 0, '#2a2622') }));
R.pikeman = k => soldier(k, dress(2, { head: 'morion', coat: P.steelL, coatF: ME, sleeve: '#ffffff', twoHand: true, weapon: (k, o) => WPN.pike(k, o, 30), back: k => { k.box(0.4, 4.6, 3.0, 1.0, 5.0, 0, '#ffffff', T); } }));
R.sharpshooter = k => soldier(k, dress(2, { head: 'shako', coat: '#3d5a34', coatF: 0, sleeve: '#3d5a34', legs: '#4a4436', cross: '#2a2622', twoHand: true, weapon: (k, o) => WPN.gun(k, o, { len: 11, stock: 1.0 }), back: k => { k.box(1.6, 2.4, 2.6, -2.0, 6.2, 0, '#ffffff', T); } }));
R.grenadier = k => soldier(k, dress(2, { head: 'mitre', weapon: (k, o) => { const z = 2.3; k.push().part(M.WEAPON, 0, SH, z, 1); arm(k, [0, SH, z], [-0.8, 10.6, z + 0.4], [-1.4, 12.6, z], o.coat); k.ball(1.0, -1.4, 13.6, z, '#1d1d1d', 0, ME); k.cyl(0.15, 0.15, 1.2, -1.4, 14.4, z, P.amber, 4, G); k.pop(); }, back: k => k.beam([-1.8, 3, -1.4], [-1.4, 13, 1.8], 0.6, P.timber) }));
R.fieldgun = k => {
  // a bronze six-pounder on its carriage and two gunners
  k.push().part(M.BARREL, 0, 5.4, 0);
  k.beam([-2.0, 5.4, 0], [9.0, 5.9, 0], 1.7, P.bronze, ME, 8); k.cyl(1.2, 1.2, 0.8, -2.4, 5.4, 0, P.bronze, 8, ME, { rz: PI / 2, at: [0, 0, 0] });
  k.pop();
  k.box(9, 1.4, 2.0, -3.0, 3.4, 0, P.timber, 0, { rz: -0.22 }); wheels(k, [0.2], 6.6, 3.6, P.timberD); k.box(1.0, 0.8, 7.6, 0.2, 3.2, 0, P.iron, ME);
  at(k, -6, 3.6, () => soldier(k, dress(2, { head: 'shako', twoHand: true, weapon: (k, o) => { k.push().part(M.WEAPON, 0, SH, 0, 2); arm(k, [0, SH, 2.3], [1.4, 8, 2.0], [3.2, 9.0, 1.0], o.coat); arm(k, [0, SH, -2.3], [1.6, 8, -2.0], [3.6, 9.0, -0.6], o.coat); k.beam([1.0, 8.6, 0.4], [8.0, 9.6, 0.2], 0.45, P.timber); k.pop(); } })), 0.5);
  at(k, -4.5, -5.5, () => soldier(k, dress(2, { head: 'shako' })), -0.4);
};
R.cuirassier = k => { horse(k, { c: '#3a2c22' }); rider(k, dress(2, { head: 'crested', coat: P.steelL, coatF: ME, sleeve: '#ffffff', cape: '#ffffff', capeF: T, weapon: (k, o) => WPN.sword(k, o, 7.5) })); };
R.general = k => { horse(k, { c: '#dcd6ca', bard: '#ffffff' }); rider(k, dress(2, { head: 'bicorne', cape: '#25201c', weapon: (k, o) => { const z = 2.3; k.push().part(M.WEAPON, 0, SH, z, 3); arm(k, [0, SH, z], [1.4, 9.8, z + 0.3], [2.6, 11.4, z * 0.6], o.coat); k.beam([2.6, 11.4, z * 0.6], [5.6, 12.2, z * 0.5], 0.55, P.brass, ME); k.pop(); } })); };
R.surgeon = k => soldier(k, dress(2, { head: 'tricorne', coat: '#3a3530', coatF: 0, sleeve: '#3a3530', legs: '#4a4238', cross: false, weapon: (k, o) => { WPN.staff(k, o, P.linen, 'none'); }, back: k => { k.box(2.0, 2.6, 2.8, -2.2, 5.4, 0, P.leather); k.box(2.1, 0.8, 0.6, -2.2, 6.6, 0, '#ffffff', T); } }));
R.colours = k => soldier(k, dress(2, { head: 'shako', weapon: (k, o) => WPN.banner(k, o, 24, 9) }));
R.galvanist = k => {
  soldier(k, dress(2, { head: 'tricorne', coat: '#4a3f36', coatF: 0, sleeve: '#4a3f36', cross: false, weapon: (k, o) => WPN.staff(k, o, P.cyan, 'rod') }));
  // the cart of Leyden jars beside him
  k.push().at(-1.5, 0, -6.5);
  k.box(7, 2.4, 4.4, 0, 2.4, 0, P.timber); wheels(k, [-1.6, 1.6], 5.2, 1.8, P.timberD);
  for (let i = 0; i < 4; i++) { k.cyl(0.9, 0.9, 2.4, -2.4 + i * 1.6, 4.8, 0, '#8fb8c8', 6); k.cyl(0.6, 0.6, 0.6, -2.4 + i * 1.6, 7.2, 0, P.cyan, 6, G); }
  k.pop();
};
R.ironclad = k => {
  // a steam fortress on great iron wheels: riveted casemate, broadside gun ports, a smoking stack and a deck gun
  wheels(k, [-9, 0, 9], 15, 6.2, P.ironD);
  k.tbox(30, 12, 26, 10, 7, 0, 4.4, 0, P.ironD, ME);
  k.tbox(26, 13, 20, 9, 7.5, 0, 11.2, 0, P.iron, ME);
  for (const s of [-1, 1]) for (const x of [-7, 0, 7]) { k.box(2.4, 2.4, 0.6, x, 13.4, s * 6.6, '#1a1a1a'); k.beam([x, 14.6, s * 6.6], [x, 14.6, s * 8.4], 1.1, P.ironD, ME, 6); }
  k.box(26.4, 1.0, 13.4, 0, 15.5, 0, '#ffffff', T);
  k.cyl(1.6, 1.8, 10, -7, 18, 0, '#2a2624', 8, ME); k.cyl(2.1, 2.1, 0.8, -7, 27.6, 0, P.brass, 8, ME);
  turret(k, { x: 5, y: 18.6, w: 7, d: 7, h: 3.6, c: P.iron, len: 9, bore: 1.2, shape: 'round' });
};
R.balloon = k => { k.ball(8.5, 0, 22, 0, '#d9cfb8', 1, 0, null, 1.2); k.torus(7.2, 0.6, 0, 20, 0, '#ffffff', 14, T); for (const [x, z] of [[2, 2], [-2, 2], [2, -2], [-2, -2]]) k.beam([x * 1.3, 13.5, z * 1.3], [x * 0.7, 5.4, z * 0.7], 0.25, P.rope); k.box(4.4, 3.4, 4.4, 0, 2.2, 0, P.timber); soldier(k.push().at(0, 4.8, 0).sc(0.55), dress(2, { head: 'tricorne' })); k.pop(); k.beam([0, 2.2, 0], [0, -26, 0], 0.2, P.rope); };
R.airship = k => {
  k.push().sc(1.35);
  k.ball(10, 0, 18, 0, '#cfc5ad', 1, 0, null, 0.5); k.sc(1); k.pop();
  k.push().at(0, 18, 0).sc(2.7, 0.62, 0.62); k.ball(10, 0, 0, 0, '#cfc5ad', 1); k.pop();
  k.box(30, 0.8, 13.0, -1, 17.5, 0, '#ffffff', T); for (const s of [-1, 1]) k.box(6, 7, 0.4, -24, 17, s * 4.6, '#cfc5ad', 0, { rx: s * 0.6 });
  k.box(16, 3.8, 4.4, 2, 6.4, 0, P.timber); k.box(16.6, 0.6, 4.8, 2, 10.2, 0, P.timberD);
  for (const x of [-4, 8]) k.beam([x, 10.4, 0], [x, 12.6, 0], 0.4, P.rope);
  prop(k, -7.5, 8.2, 0, 3.2);
};
R.skiff = k => {
  k.push().at(0, 14, 0).sc(1.9, 0.6, 0.6); k.ball(8, 0, 0, 0, '#d4c9b0', 1); k.pop();
  k.box(15, 0.6, 9.2, 0, 13.6, 0, '#ffffff', T);
  k.tbox(13, 5.2, 15, 5.8, 3.2, 0, 3.4, 0, P.timber); k.box(1.2, 1.2, 1.2, 7.4, 6.4, 0, P.brass, ME); k.beam([7.4, 7.2, 0], [12, 7.4, 0], 0.6, P.brass, ME);
  for (const x of [-4, 4]) k.beam([x, 6.6, 0], [x, 9.4, 0], 0.4, P.rope);
  prop(k, -8, 5.2, 0, 2.8);
};
// ---- Age 3: World War
const ww = (x) => dress(3, Object.assign({ head: 'ww', back: webbing }, x));
R.rifleman = k => soldier(k, ww({ twoHand: true, weapon: (k, o) => WPN.gun(k, o, { len: 10.5, bay: 0 }) }));
R.mg = k => { // MG team: gunner with the gun on its bipod, loader with an ammo box
  at(k, 0, 1.8, () => soldier(k, ww({ twoHand: true, weapon: (k, o) => WPN.gun(k, o, { len: 9, bore: 0.75, stock: 1.2, box: [2.4, 1.8], boxC: P.iron, extra: (k, y) => { k.beam([8, y - 0.3, 0.1], [9, 1.2, 1.4], 0.25, P.iron); k.beam([8, y - 0.3, 0.1], [9, 1.2, -1.2], 0.25, P.iron); } }) })));
  at(k, -3.2, -3.2, () => { soldier(k, ww({})); k.box(1.6, 1.6, 2.4, 1.5, 3.2, 2.6, '#4f5134'); }, 0.2);
};
R.bazooka = k => { at(k, 0, 1.6, () => soldier(k, ww({ twoHand: true, weapon: (k, o) => { k.push().part(M.WEAPON, 0, SH, 0, 0); arm(k, [0, SH, 2.3], [1.0, 8.6, 2.4], [2.2, 10.2, 1.6], o.coat); arm(k, [0, SH, -2.3], [1.8, 9.4, -1.0], [3.2, 10.6, 1.0], o.coat); k.beam([-4.4, 11.2, 1.8], [7.0, 11.4, 1.8], 1.3, '#4f5536', ME, 8); k.cyl(0.9, 1.0, 1.0, -4.4, 11.2, 1.8, '#2d2f24', 8, 0, { rz: PI / 2, at: [0, 0, 0] }); k.pop(); } }))); at(k, -3.4, -3.4, () => soldier(k, ww({ twoHand: true, weapon: (k, o) => WPN.gun(k, o, { len: 9 }) })), 0.2); };
R.mortar = k => {
  k.push().part(M.BARREL, 2.6, 0.5, 0); k.cyl(1.7, 1.7, 0.4, 2.6, 0.2, 0, P.iron, 8, ME); k.beam([2.6, 0.8, 0], [6.4, 8.2, 0], 1.1, '#4a5236', ME, 8); k.beam([4.6, 3.6, 0], [4.0, 0.2, 1.2], 0.3, P.iron); k.beam([4.6, 3.6, 0], [4.0, 0.2, -1.2], 0.3, P.iron); k.pop();
  at(k, -2.2, 2.2, () => soldier(k.push().sc(1, 0.84, 1), ww({})) || k.pop(), 0.2);
  at(k, -3.0, -3.6, () => soldier(k, ww({ twoHand: true, weapon: (k, o) => WPN.gun(k, o, { len: 9 }) })), -0.2);
};
R.medic = k => soldier(k, ww({ weapon: (k, o) => { k.box(0.6, 1.2, 0.6, 0.5, 7.7, 2.4, '#ffffff'); }, back: k => { webbing(k); k.box(1.8, 2.2, 2.6, -2.1, 5.4, 0, '#f0ece0'); k.box(1.9, 1.0, 0.4, -2.1, 6.0, 0, P.red); k.box(1.9, 0.4, 1.0, -2.1, 6.3, 0, P.red); } }));
R.radioteam = k => soldier(k, ww({ back: k => { k.box(2.2, 3.6, 2.8, -2.2, 6.0, 0, '#4e5332'); k.beam([-2.4, 9.6, 1.0], [-3.2, 22, 1.0], 0.22, '#222'); k.ball(0.4, -3.2, 22, 1.0, '#ffffff', 0, T); }, weapon: (k, o) => { const z = 2.3; k.push().part(M.WEAPON, 0, SH, z, 3); arm(k, [0, SH, z], [0.8, 8.2, z], [1.2, 11.0, 1.4], o.coat); k.box(0.7, 1.6, 0.6, 1.3, 10.2, 1.3, '#1d1d1d'); k.pop(); } }));
R.coiltrooper = k => soldier(k, ww({ twoHand: true, weapon: (k, o) => WPN.gun(k, o, { len: 8, c: P.iron, glow: P.cyan }), back: k => { k.box(2.0, 4.2, 3.0, -2.3, 5.6, 0, P.iron, ME); for (let i = 0; i < 3; i++) k.torus(1.25, 0.28, -2.5, 6.4 + i * 1.1, 0, P.bronze, 10, ME); k.ball(0.6, -2.5, 11.0, 0, P.cyan, 0, G); } }));
R.tank = k => {
  tracks(k, 22, 12, 4.4, '#33332f', 5);
  k.tbox(20, 9.6, 17, 9.0, 4.0, 0, 3.6, 0, P.olive);
  k.box(17, 0.7, 9.4, -0.4, 6.6, 0, '#ffffff', T);
  k.box(3.6, 2.0, 3.6, -7.4, 7.2, 0, P.oliveD); // engine deck
  turret(k, { x: 0.6, y: 7.6, w: 8.4, d: 7.4, h: 3.8, c: P.olive, len: 9.5, bore: 1.0, shape: 'round', extra: k => { k.cyl(1.0, 1.0, 1.2, -0.8, 11.4, 1.6, P.oliveD, 8); k.cyl(1.05, 1.05, 0.5, 0.6, 10.2, 0, '#ffffff', 9, T); } });
};
R.fighter = k => { planeBody(k, { len: 17, r: 1.4, c: '#6f7a5a', wing: { d: 3.6, span: 20 }, wingX: 1.4 }); k.box(3.4, 1.4, 1.6, 2.6, 1.0, 0, '#2c3a40'); prop(k, 9.9, 0, 0, 3.0); k.box(3.7, 0.55, 2.4, 1.4, -0.35, 7.0, '#ffffff', T); k.box(3.7, 0.55, 2.4, 1.4, -0.35, -7.0, '#ffffff', T); };
R.bomber = k => { planeBody(k, { len: 20, r: 1.7, c: '#78806a', wing: { d: 4.2, span: 23 }, wingX: 1.0 }); k.box(4.8, 1.5, 1.8, 1.6, 1.2, 0, '#2c3a40'); prop(k, 11.4, 0, 0, 3.2); k.ball(1.4, 1.6, -2.6, 0, '#26231f', 0, ME, null, 0.7); k.box(4.2, 0.55, 2.6, 1.0, -0.4, 8.0, '#ffffff', T); k.box(4.2, 0.55, 2.6, 1.0, -0.4, -8.0, '#ffffff', T); };
R.stratbomber = k => { planeBody(k, { len: 34, r: 2.4, c: '#8a8f87', wing: { d: 6.4, span: 44 }, wingX: 2, tail: 1.6 }); for (const z of [-15, -7, 7, 15]) { k.beam([0.6, -0.8, z], [6.6, -0.8, z], 1.8, '#7a7f78', 0, 7); prop(k, 6.8, -0.8, z, 2.6); } k.box(5, 1.6, 2.6, 13, 1.2, 0, '#2c3a40'); k.box(7, 0.65, 5, 2, -0.3, 13, '#ffffff', T); k.box(7, 0.65, 5, 2, -0.3, -13, '#ffffff', T); };
R.recon = k => { planeBody(k, { len: 15, r: 1.2, c: '#a2a690', wing: { d: 3.0, span: 21 }, wingX: 1.2 }); k.box(3.0, 1.3, 1.4, 2.6, 0.9, 0, '#2c3a40'); prop(k, 8.6, 0, 0, 2.6); k.box(3.1, 0.55, 3.0, 1.2, -0.3, 6.0, '#ffffff', T); };
R.fieldmarshal = k => {
  wheels(k, [-4.4, 4.6], 8.4, 2.2);
  k.tbox(15, 7.6, 13.6, 7.0, 3.2, 0, 2.0, 0, P.olive); k.box(5.0, 1.2, 7.4, 5.0, 5.2, 0, P.oliveD); k.box(0.4, 2.6, 6.6, 2.6, 5.2, 0, '#9fb0b4', 0, { rz: 0.35 });
  at(k, -1.6, 1.6, () => { k.push().sc(0.8).at(0, 5, 0); body(k, ww({ head: 'cap' })); k.pop(); });
  k.beam([-6.4, 5, -3], [-6.4, 17, -3], 0.25, '#222'); k.push().part(M.CLOTH, -6.4, 16.6, -3, 0); k.box(4, 2.6, 0.2, -4.4, 14, -3, '#ffffff', T); k.pop();
};
R.landbreaker = k => {
  tracks(k, 30, 16, 6.0, '#30302c', 7);
  k.tbox(28, 13.4, 24, 12, 5.8, 0, 5.0, 0, P.oliveD);
  k.box(24, 0.8, 13.8, -0.5, 9.4, 0, '#ffffff', T);
  turret(k, { x: -2, y: 10.6, w: 12, d: 10, h: 5.2, c: P.olive, len: 14, bore: 1.4, brake: true });
  k.push().at(9.4, 10.4, 0); turret(k, { x: 0, y: 0, w: 4.6, d: 4.4, h: 2.6, c: P.olive, len: 5, bore: 0.6, mantlet: false }); k.pop();
};
// ---- Age 4: Modern
const md = (x) => dress(4, Object.assign({ head: 'modern', back: k => carrier(k) }, x));
R.mechinf = k => soldier(k, md({ twoHand: true, weapon: (k, o) => WPN.gun(k, o, { len: 8.5, c: '#2a2b2c', m: '#1f2021', mag: 1.6, optic: true }) }));
R.fireteam = k => { at(k, 0, 2.2, () => soldier(k, md({ twoHand: true, weapon: (k, o) => WPN.gun(k, o, { len: 9.5, c: '#2a2b2c', m: '#1f2021', box: [2.2, 1.6], optic: true }) }))); at(k, -3.4, -3.2, () => soldier(k, md({ twoHand: true, weapon: (k, o) => WPN.gun(k, o, { len: 8.5, c: '#2a2b2c', m: '#1f2021', mag: 1.6, optic: true }) })), 0.25); };
R.atgm = k => { k.push().part(M.BARREL, 3, 3.4, 1.0); k.beam([2.4, 4.0, 1.0], [8.4, 4.6, 1.0], 1.6, '#535a49', ME, 8); k.box(2.0, 1.6, 1.6, 3.6, 2.6, 1.0, '#2d302b'); k.pop(); k.beam([4, 2.6, 1], [4, 0, 2.2], 0.3, P.iron); k.beam([4, 2.6, 1], [4, 0, -0.2], 0.3, P.iron); at(k, -1.8, 1.0, () => soldier(k.push().sc(1, 0.72, 1), md({})) || k.pop()); at(k, -3.6, -3.4, () => soldier(k, md({ twoHand: true, weapon: (k, o) => WPN.gun(k, o, { len: 8, c: '#2a2b2c', m: '#1f2021', mag: 1.4, optic: true }) })), 0.2); };
R.traumamedic = k => soldier(k, md({ weapon: (k, o) => k.box(0.7, 1.3, 0.7, 0.5, 7.7, 2.4, '#e8e8e8'), back: k => { carrier(k); k.box(2.0, 3.0, 2.8, -2.3, 5.6, 0, '#eeeeea'); k.box(2.1, 1.1, 0.45, -2.3, 6.6, 0, P.red); k.box(2.1, 0.45, 1.1, -2.3, 6.9, 0, P.red); } }));
R.droneop = k => { soldier(k, md({ twoHand: true, weapon: (k, o) => { k.push().part(M.WEAPON, 0, SH, 0, 3); arm(k, [0, SH, 2.3], [1.2, 7.6, 2.2], [2.6, 7.8, 0.8], o.coat); arm(k, [0, SH, -2.3], [1.2, 7.6, -2.2], [2.6, 7.8, -0.8], o.coat); k.box(1.6, 0.4, 2.4, 2.8, 7.8, 0, '#1d1f22'); k.pop(); } })); k.push().at(3, 22, 0); k.box(2.4, 0.8, 2.4, 0, 0, 0, '#2b2d30'); for (const [x, z] of [[1.8, 1.8], [-1.8, 1.8], [1.8, -1.8], [-1.8, -1.8]]) { k.beam([0, 0.4, 0], [x, 0.4, z], 0.35, '#2b2d30'); rotor(k, 0.9, 1.3, 0, 0); } k.box(0.7, 0.5, 0.7, 0, -0.5, 0, '#ffffff', T); k.pop(); };
R.pulsetrooper = k => soldier(k, md({ twoHand: true, weapon: (k, o) => WPN.gun(k, o, { len: 8.5, c: '#2a2b2c', m: '#1f2021', glow: P.violet }), back: k => { carrier(k); k.box(1.8, 3.6, 3.0, -2.3, 5.8, 0, '#33363a', ME); k.cyl(0.9, 0.9, 1.6, -2.4, 9.4, 0, P.violet, 8, G); } }));
R.mlrs = k => { // the self-propelled howitzer
  tracks(k, 22, 12, 4.0, '#34332f', 6);
  k.tbox(21, 10.4, 19, 9.6, 3.6, 0, 3.2, 0, P.tan);
  k.box(18, 0.6, 10.2, -0.6, 6.0, 0, '#ffffff', T);
  turret(k, { x: -2.6, y: 6.8, w: 11, d: 9.4, h: 5.0, c: P.tan, len: 15, bore: 1.2, brake: true, mantlet: true });
};
R.mbt = k => {
  tracks(k, 24, 13, 4.4, '#34332f', 6);
  k.tbox(23, 11.6, 20, 10.6, 3.6, 0, 3.6, 0, P.tan); k.tbox(6, 11, 2, 10, 1.8, 10.0, 4.2, 0, P.tanD, 0, { rz: -0.3 });
  k.box(21, 0.6, 12.0, -0.6, 7.1, 0, '#ffffff', T);
  turret(k, { x: -0.6, y: 7.6, w: 11, d: 9.8, h: 3.4, c: P.tan, len: 14, bore: 0.9, band: true, extra: k => { k.box(1.8, 1.5, 1.6, -2.6, 11.0, 2.4, '#3a3c3a'); k.beam([-4, 11.2, -3.4], [-4.6, 19, -3.4], 0.2, '#222'); } });
};
R.cmdtrack = k => {
  tracks(k, 20, 11, 4.0, '#34332f', 5);
  k.tbox(19, 9.6, 17, 9.0, 6.0, 0, 3.2, 0, P.tan); k.box(17, 0.6, 9.4, -0.6, 9.2, 0, '#ffffff', T);
  k.box(4, 2.0, 3.6, 3.4, 9.2, 0, P.tanD); for (const [x, z, h] of [[-6, 3.6, 13], [-4, -3.6, 9], [0, 3.6, 7]]) k.beam([x, 9.2, z], [x, 9.2 + h, z], 0.25, '#222');
  k.push().part(M.SPIN, -5, 10, 0, 2); k.box(0.4, 3.4, 5.2, -5, 10.6, 0, '#e0e0dc'); k.pop();
};
R.goliath = k => { // four-legged super-tank on tracked pods
  for (const [x, z, sub] of [[8, 9, 0], [8, -9, 1], [-8, 9, 1], [-8, -9, 0]]) {
    k.push().part(M.WLEG, x * 0.6, 11, z * 0.6, sub);
    k.beam([x * 0.6, 11, z * 0.6], [x, 5, z], 2.4, P.tanD, ME); k.box(8, 3.6, 4.4, x, 0.4, z, '#34332f');
    k.pop();
  }
  k.tbox(24, 15, 20, 13, 5.2, 0, 9.2, 0, P.tan); k.box(20, 0.6, 13.4, 0, 14.0, 0, '#ffffff', T);
  turret(k, { x: -1, y: 14.4, w: 11, d: 10, h: 4.2, c: P.tan, len: 17, bore: 1.3, brake: true, band: true, extra: k => { for (const s of [-1, 1]) { k.box(5, 3.0, 2.4, -1, 15.6, s * 6.4, P.tanD); for (let i = 0; i < 3; i++) k.cyl(0.6, 0.6, 0.4, 1.5, 16.2 + i * 0.8, s * 6.4, '#2a2a2a', 6, 0, { rz: PI / 2, at: [0, 0, 0] }); } } });
};
R.jet = k => { planeBody(k, { len: 20, r: 1.3, c: '#8d969d', wing: { d: 8.0, span: 15 }, wingX: -2.2 }); k.box(3.2, 1.1, 1.3, 4.4, 1.0, 0, '#2a3842'); for (const s of [-1, 1]) k.box(3.4, 3.6, 0.35, -8, 1.8, s * 1.6, '#8d969d', 0, { rx: s * 0.35 }); k.box(6.4, 0.55, 3.0, -2.4, -0.5, 5.0, '#ffffff', T); k.box(6.4, 0.55, 3.0, -2.4, -0.5, -5.0, '#ffffff', T); k.cyl(1.1, 1.1, 0.6, -10.2, 0, 0, P.ember, 8, G, { rz: PI / 2, at: [0, 0, 0] }); };
R.strikejet = k => { R.jet(k); for (const s of [-1, 1]) k.beam([-1, -1.6, s * 4.4], [3.6, -1.6, s * 4.4], 1.0, '#555b4e', 0, 6); };
R.heli = k => {
  k.tbox(12, 3.6, 9, 3.0, 5.0, 0, 1.4, 0, '#5d6450'); k.box(3.4, 2.4, 2.6, 5.6, 2.8, 0, '#2a3842'); k.beam([-5.4, 4.0, 0], [-17, 5.4, 0], 1.4, '#5d6450');
  k.box(2.4, 3.6, 0.4, -16.8, 5.0, 0, '#ffffff', T); k.push().part(M.PROP, -17, 5.6, 1.0, 0); k.box(0.3, 5.6, 0.6, -17, 2.8, 1.0, '#2a2a2a'); k.pop();
  for (const s of [-1, 1]) { k.box(2.8, 0.5, 5.0, -0.4, 3.0, s * 3.4, '#4b5143'); k.beam([-1.2, 2.2, s * 5.4], [2.4, 2.2, s * 5.4], 1.1, '#3c3f36', 0, 6); }
  k.cyl(0.7, 0.7, 1.4, 0, 6.4, 0, '#2a2a2a', 6); rotor(k, 7.8, 10.5, 0);
  k.box(6, 0.4, 0.4, 0, 0.2, 2.4, '#2a2a2a'); k.box(6, 0.4, 0.4, 0, 0.2, -2.4, '#2a2a2a');
};
// ---- Age 5: Techgothic
const goth = (x) => dress(5, Object.assign({ head: 'goth', coatF: ME, back: k => { gothPack(k); seals(k); } }, x));
const vow = (k, o) => WPN.gun(k, o, { len: 10, c: P.iron, m: P.ironD, stock: 1.6, mag: 2.0, bore: 0.8, extra: (k, y) => { k.box(2.6, 0.5, 0.9, 4.0, y + 0.55, 0.25, P.brass, ME); k.ball(0.5, 1.6, y + 0.4, 0.3, P.bone, 0); } });
R.warden = k => soldier(k, goth({ twoHand: true, weapon: vow, cape: '#ffffff', capeF: T }));
R.litany = k => soldier(k, goth({ twoHand: true, weapon: (k, o) => WPN.gun(k, o, { len: 11, c: P.iron, m: P.brass, bore: 1.1, glow: P.amber, box: [2.8, 2.4], boxC: P.ironD }), back: k => { gothPack(k); k.cyl(1.0, 0.6, 2.0, -3.0, 12.0, 0, P.brass, 6, ME, { rz: 0.6 }); } }));
R.lance = k => soldier(k, goth({ twoHand: true, weapon: (k, o) => WPN.gun(k, o, { len: 13, c: P.ironD, m: P.brass, bore: 1.0, glow: P.cyan, extra: (k, y) => { for (let i = 0; i < 3; i++) k.torus(0.9, 0.22, 5 + i * 2.2, y + 0.3, 0.1, P.bronze, 8, ME, { rz: PI / 2 }); } }) }));
R.anointer = k => soldier(k, goth({ head: 'skullmask', robe: '#ffffff', robeF: T, coat: P.iron, weapon: (k, o) => { const z = 2.6; k.push().part(M.WEAPON, 0, SH, z, 3); arm(k, [0, SH, z], [1.2, 7.8, z], [2.4, 8.4, z], P.ironD, 1.2); k.beam([2.4, 8.4, z], [3.4, 4.6, z], 0.15, P.brass); k.ball(0.9, 3.4, 4.0, z, P.brass, 0, ME); k.ball(0.45, 3.4, 4.0, z + 0.6, P.amber, 0, G); k.pop(); } }));
R.cantor = k => soldier(k, goth({ head: 'gothhood', robe: '#ffffff', robeF: T, weapon: (k, o) => { const z = 2.6; k.push().part(M.WEAPON, 0, SH, z, 3); arm(k, [0, SH, z], [1.4, 8.2, z], [2.6, 9.4, 1.2], P.ironD, 1.2); k.box(1.8, 0.5, 2.4, 2.9, 9.4, 1.0, '#4a2c20'); k.pop(); }, back: k => { gothPack(k, false); for (const s of [-1, 1]) k.cyl(0.5, 1.5, 2.6, -2.8, 12, s * 1.6, P.brass, 7, ME, { rz: 0.8 }); } }));
R.anchorite = k => { // a hermit sealed in a lightning-rod reliquary on stubby legs
  for (const s of [-1, 1]) { k.push().part(M.LEG, 0, 4.4, s * 1.6, s < 0 ? 0 : 1); k.box(2.2, 4.6, 2.2, 0, 0, s * 1.6, P.ironD, ME); k.pop(); }
  k.tbox(6.2, 5.2, 5.6, 4.6, 9.4, 0, 4.2, 0, P.iron, ME); k.box(0.5, 4.6, 3.4, 3.05, 7.0, 0, '#1a1414'); k.box(0.4, 0.5, 2.4, 3.1, 11.0, 0, P.red, G);
  k.pyr(6.6, 3.0, 5.8, 0, 13.6, 0, P.darkL); k.box(6.6, 0.8, 5.8, 0, 12.8, 0, '#ffffff', T);
  for (const [x, z] of [[1.6, 1.6], [-1.6, 1.6], [1.6, -1.6], [-1.6, -1.6], [0, 0]]) { k.beam([x, 14, z], [x, 21 + (x === 0 ? 3 : 0), z], 0.3, P.bronze, ME); k.ball(0.45, x, 21.2 + (x === 0 ? 3 : 0), z, P.cyan, 0, G); }
  k.box(0.5, 3.4, 1.2, 3.1, 5.0, 1.0, P.linen); k.ball(0.5, 3.2, 8.4, 1.0, P.cloth, 0);
};
R.hierarch = k => soldier(k, goth({ head: 'halo', coat: P.gold, coatF: ME, pads: P.gold, padsF: ME, cape: '#ffffff', capeF: T, weapon: (k, o) => WPN.staff(k, o, P.holy, 'rod') }));
R.choir = k => { // the spider-tank cannon: four legs, a cathedral body, one long gun
  for (const [x, z, sub] of [[7, 8, 0], [7, -8, 1], [-7, 8, 1], [-7, -8, 0]]) {
    k.push().part(M.WLEG, x * 0.5, 11, z * 0.5, sub);
    k.beam([x * 0.5, 11, z * 0.5], [x * 1.3, 13.5, z * 1.25], 1.6, P.ironD, ME); k.beam([x * 1.3, 13.5, z * 1.25], [x * 1.45, 0, z * 1.4], 1.3, P.iron, ME); k.cone(1.1, 1.2, x * 1.45, -0.2, z * 1.4, P.brass, 5, ME);
    k.pop();
  }
  k.tbox(14, 11, 11, 9, 5.4, 0, 8.6, 0, P.dark); k.box(12, 0.7, 9.6, 0, 14.0, 0, P.darkL); for (const z of [-4.2, 4.2]) k.box(12.2, 0.9, 1.4, 0, 14.0, z, '#ffffff', T);
  k.pyr(7, 6, 6, -3, 14.6, 0, P.darkL); k.cone(0.5, 3, -3, 20.4, 0, P.gold, 5, ME);
  turret(k, { x: 2, y: 14.6, w: 6, d: 6, h: 3.6, c: P.darkL, len: 15, bore: 1.4, brake: true, bc: P.brass });
};
R.ossuary = k => { // a rolling bone-and-iron shrine: slab hull, sponson beam guns, skull prow, smoking stacks
  tracks(k, 26, 16, 7.4, '#2a2826', 6);
  k.tbox(24, 12, 21, 10.6, 8.4, 0, 3.4, 0, P.dark); k.box(22, 0.8, 12.4, -0.6, 11.8, 0, P.darkL); for (const z of [-5.6, 5.6]) k.box(22.2, 1.0, 1.6, -0.6, 11.8, z, '#ffffff', T);
  k.tbox(10, 9, 7, 6, 6, -2, 12.6, 0, P.darkL); k.pyr(7.4, 4, 6.4, -2, 18.6, 0, P.dark); k.cone(0.5, 3.4, -2, 22.6, 0, P.gold, 5, ME);
  k.ball(2.0, 12.6, 7.6, 0, P.bone, 0); k.box(0.5, 0.7, 0.8, 14.4, 8.2, 0.7, '#151515'); k.box(0.5, 0.7, 0.8, 14.4, 8.2, -0.7, '#151515');
  for (const s of [-1, 1]) { k.box(5, 4, 3.0, 3, 7.0, s * 7.6, P.darkL); k.beam([5.4, 9.0, s * 7.6], [11.4, 9.0, s * 7.6], 1.1, P.brass, ME, 6); k.box(1.2, 1.0, 1.4, 11.4, 8.5, s * 7.6, P.amber, G); }
  for (const z of [-2.5, 2.5]) { k.cyl(0.8, 0.9, 6, -10, 12, z, P.ironD, 6, ME); }
  turret(k, { x: 3.6, y: 12.6, w: 5.6, d: 5.4, h: 3.0, c: P.darkL, len: 9, bore: 1.0, bc: P.brass });
};
R.sepulchre = k => { // an iron-and-gold sarcophagus on two great legs, an ember cannon and a crushing fist
  for (const s of [-1, 1]) {
    k.push().part(M.WLEG, 0, 15, s * 4.6, s < 0 ? 0 : 1);
    k.beam([0, 15, s * 4.6], [2.6, 8, s * 5.2], 3.2, P.ironD, ME); k.beam([2.6, 8, s * 5.2], [0, 1.2, s * 5.2], 2.8, P.iron, ME); k.box(6.4, 1.6, 3.6, 0.8, 0, s * 5.2, P.dark);
    k.pop();
  }
  k.tbox(10, 11, 12, 12, 12, 0, 14, 0, P.dark); k.box(0.6, 8, 6, 6.1, 16.4, 0, P.gold, ME); k.box(0.7, 6, 4, 6.4, 17.4, 0, '#2a1e16'); k.ball(1.3, 6.6, 21.4, 0, P.bone, 0);
  k.pyr(12, 5, 12.4, 0, 26, 0, P.darkL); k.box(12.4, 0.9, 12.8, 0, 25.4, 0, '#ffffff', T); for (const z of [-4, 4]) k.cone(0.6, 4.6, -3, 26, z, P.gold, 5, ME);
  for (const s of [-1, 1]) { k.ball(3.4, 0, 24, s * 7.6, P.iron, 0, ME, null, 0.8); k.torus(3.1, 0.5, 0, 23.4, s * 7.6, '#ffffff', 12, T); }
  k.push().part(M.WEAPON, 0, 23, 8.4, 0); k.beam([0, 23, 8.4], [3, 17, 9.4], 2.6, P.iron, ME); k.box(9, 3.2, 3.2, 4.4, 15.8, 9.4, P.ironD, ME); k.beam([9, 17.4, 9.4], [15, 17.4, 9.4], 1.6, P.brass, ME, 7); k.box(1.4, 1.4, 1.8, 14.6, 16.7, 9.4, P.ember, G); k.pop();
  k.push().part(M.WEAPON, 0, 23, -8.4, 1); k.beam([0, 23, -8.4], [3, 16, -9.4], 2.6, P.iron, ME); k.box(5, 5, 4.4, 4.6, 12.4, -9.4, P.ironD, ME); for (let i = 0; i < 3; i++) k.cone(0.7, 3, 7, 13.6 + i * 1.3, -9.4, P.steelL, 4, ME, { rz: -PI / 2 }); k.pop();
};
R.colossus = k => { // a cathedral that walks: buttressed body, spire, railgun right arm, twin guns left
  for (const s of [-1, 1]) {
    k.push().part(M.WLEG, 0, 20, s * 6, s < 0 ? 0 : 1);
    k.beam([0, 20, s * 6], [2, 10, s * 6.6], 5, P.iron, ME); k.beam([2, 10, s * 6.6], [0, 2, s * 6.6], 4.2, P.dark, ME); k.box(9, 2.4, 6, 1, 0, s * 6.6, P.darkD);
    k.pop();
  }
  k.tbox(15, 14, 17, 15, 16, 0, 19, 0, P.dark);
  for (const s of [-1, 1]) for (const x of [-5, 5]) k.beam([x, 20, s * 7.6], [x * 1.1, 33, s * 9.6], 1.4, P.darkL);
  k.box(0.6, 10, 9, 8.7, 22, 0, '#ffffff', T); for (const z of [-2.4, 2.4]) { k.box(0.7, 5.4, 1.8, 8.8, 25.2, z, P.red, G); k.pyr(1.8, 1.6, 0.8, 8.8, 30.6, z, P.darkL); }
  k.pyr(14, 10, 13, 0, 35, 0, P.darkL); k.cone(1.2, 12, 0, 44, 0, P.dark, 6); k.cone(0.4, 3, 0, 55.6, 0, P.gold, 5, ME);
  k.ball(2.2, 9.4, 33.4, 0, P.bone, 0); k.box(0.6, 0.8, 0.9, 11.2, 33.6, 0.9, P.red, G); k.box(0.6, 0.8, 0.9, 11.2, 33.6, -0.9, P.red, G);
  for (const s of [-1, 1]) { k.ball(5, 0, 33, s * 10.6, P.iron, 0, ME, null, 0.75); k.torus(4.6, 0.7, 0, 32.2, s * 10.6, '#ffffff', 14, T); }
  k.push().part(M.WEAPON, 0, 32, 12, 0); k.beam([0, 32, 12], [3, 23, 13], 4, P.iron, ME); k.box(14, 4.4, 4.4, 6, 19.6, 13, P.ironD, ME); k.beam([12, 21.8, 13], [24, 21.8, 13], 2.0, P.brass, ME, 7); for (let i = 0; i < 4; i++) k.torus(1.8, 0.35, 14 + i * 2.4, 21.8, 13, P.cyan, 8, G, { rz: PI / 2 }); k.pop();
  k.push().part(M.WEAPON, 0, 32, -12, 0); k.beam([0, 32, -12], [3, 23, -13], 4, P.iron, ME); k.box(9, 4.6, 5.4, 5, 19.6, -13, P.ironD, ME); for (const z of [-11.8, -14.2]) k.beam([9.4, 22, z], [16, 22, z], 1.0, P.ironD, ME, 6); k.pop();
};
R.cherub = k => { planeBody(k, { len: 16, r: 1.6, c: P.dark, wing: { d: 5, span: 6 }, wingX: 0 }); for (const s of [-1, 1]) { k.box(5.4, 0.5, 10, -1, 0.6, s * 7, P.darkL, 0, { rx: s * 0.18 }); k.box(4.8, 0.55, 3.4, -1.4, 0.8, s * 10, '#ffffff', T, { rx: s * 0.18 }); } k.ball(1.4, 7.6, 0.4, 0, P.bone, 0); k.cone(0.4, 3, -4, 1.4, 0, P.gold, 5, ME); k.cyl(1.2, 1.2, 0.6, -8.2, 0, 0, P.amber, 8, G, { rz: PI / 2, at: [0, 0, 0] }); };
R.requiem = k => { planeBody(k, { len: 32, r: 2.6, c: P.dark, wing: { d: 8, span: 38 }, wingX: 0, tail: 1.6 }); for (const s of [-1, 1]) { for (const z of [8, 15]) { k.pyr(3.2, 6, 3.2, -1, 1, s * z, P.darkL); k.cone(0.35, 2.6, -1, 7, s * z, P.gold, 5, ME); } k.box(7, 0.8, 6, 0, 0.2, s * 12, '#ffffff', T); k.cyl(1.5, 1.5, 0.6, -15.2, 0, s * 4, P.amber, 8, G, { rz: PI / 2, at: [0, 0, 0] }); } k.pyr(5, 7, 4, -3, 2, 0, P.darkL); k.cone(0.4, 3.6, -3, 9, 0, P.gold, 5, ME); };
R.seraph = k => { R.heli(k); k.pyr(4, 4.4, 3, -2, 6.4, 0, P.darkL); k.cone(0.3, 2.4, -2, 10.8, 0, P.gold, 5, ME); for (const s of [-1, 1]) k.box(1.4, 1.0, 1.2, 2.5, 2.2, s * 5.4, P.amber, G); };
// fall-backs for anything new: a soldier of its Age
// ---- the anti-air escorts (GEP 2026-12-18: "a ground anti-air unit that will try to avoid the front line, but will stay
// close enough to protect it from air attacks"). Each is a gun mount that turns to its aircraft (M.TURRET, r.aux follows
// u.aim) with its barrels raised high to the sky (M.BARREL: they turn with it and kick back as they fire).
// o: x, y pivot on the hull; e elevation (radians); len, bore, c barrels; at [[dy, dz]...] one barrel each; base(k) the turning
// mount; extra(k) more that turns and recoils with the barrels (missile boxes, emitters)
function skyGun(k, o) {
  const { x, y, e = 0.9, len, bore, c, at: bs = [[0, 0]] } = o, ce = Math.cos(e), se = Math.sin(e);
  k.push().part(M.TURRET, x, y, 0); if (o.base) o.base(k); k.pop();
  k.push().part(M.BARREL, x, y, 0);
  for (const [dy, dz] of bs) k.beam([x + 0.6, y + 1.4 + dy, dz], [x + 0.6 + ce * len, y + 1.4 + dy + se * len, dz], bore, c, ME, 6);
  if (o.extra) o.extra(k);
  k.pop();
}
R.skygun = k => { // Gunpowder: a long bronze gun raised on a turntable in a horse-drawn wagon, its gunner riding in the bed
  at(k, 10.5, 0, () => horse(k, { c: '#5a4030' }));
  for (const z of [-1.6, 1.6]) k.beam([0, 4.8, z], [6.4, 7.0, z], 0.4, P.timberD);
  k.box(11, 1.6, 6.6, -2.4, 3.4, 0, P.timber); wheels(k, [-6, 1.4], 7.6, 2.8, P.timberD);
  k.box(11.2, 0.5, 6.8, -2.4, 5.0, 0, '#ffffff', T);
  skyGun(k, { x: -1.6, y: 5.4, e: 1.0, len: 13, bore: 1.4, c: P.bronze,
    base: k => { k.cyl(2.4, 2.6, 0.8, -1.6, 5.4, 0, P.iron, 8, ME); for (const z of [-1.4, 1.4]) k.box(3.0, 2.6, 0.5, -1.6, 6.0, z, P.timberD); },
    extra: k => k.cyl(1.0, 1.0, 1.2, -1.0, 6.2, 0, P.bronze, 8, ME, { rz: 1.0 - PI / 2 }) });
  at(k, -6.8, 2.0, () => { k.push().at(0, 5.0, 0); soldier(k, dress(2, { head: 'shako' })); k.pop(); }, -0.5);
};
R.flaktrack = k => { // World War: a half-track with a quad 20 mm flak mount and its gun shield in the open bed
  wheels(k, [7.4], 9.6, 2.6, '#2a2926');
  k.push().at(-3.6, 0, 0); tracks(k, 13, 10.4, 3.8, '#33332f', 4); k.pop();
  k.tbox(8.4, 7.6, 7.2, 6.8, 3.8, 6.4, 3.0, 0, P.olive);
  k.box(4.2, 3.4, 9.0, 1.4, 3.2, 0, P.oliveD); k.box(0.4, 2.2, 8.0, 3.4, 6.6, 0, '#2c3a40');
  k.box(12.4, 3.0, 10.0, -5.4, 3.0, 0, P.olive); k.box(12.6, 0.7, 10.2, -5.4, 6.0, 0, '#ffffff', T);
  const q = [[0.9, 0.95], [0.9, -0.95], [-0.5, 0.95], [-0.5, -0.95]];
  skyGun(k, { x: -5.6, y: 6.4, e: 0.8, len: 9.5, bore: 0.6, c: '#2a2b28', at: q,
    base: k => { k.cyl(2.6, 2.8, 1.0, -5.6, 6.4, 0, P.oliveD, 8); k.box(0.5, 3.6, 6.4, -3.6, 7.0, 0, P.olive, 0, { rz: -0.25 }); k.box(1.8, 1.6, 1.8, -7.6, 7.4, 0, P.oliveD); },
    extra: k => { for (const z of [-2.0, 2.0]) k.box(1.6, 1.8, 0.8, -5.4, 7.4, z, '#3a3a2e'); } });
  at(k, -10.6, 2.6, () => { k.push().at(0, 4.8, 0); soldier(k, ww({})); k.pop(); }, 0.3);
};
R.adtrack = k => { // Modern: a tracked gun-missile carrier, a spinning search radar behind its turret, missile boxes and twin cannons
  tracks(k, 22, 12.4, 4.2, '#34332f', 6);
  k.tbox(21, 11, 19, 10.2, 4.0, 0, 3.4, 0, P.tan); k.box(19, 0.6, 10.8, -0.6, 7.0, 0, '#ffffff', T);
  k.tbox(5, 10, 2, 9.4, 1.8, 9.6, 4.0, 0, P.tanD, 0, { rz: -0.3 });
  k.beam([-8.4, 7.4, 0], [-8.4, 13.4, 0], 0.7, '#3a3c3a');
  k.push().part(M.SPIN, -8.4, 13.4, 0, 3); k.box(0.6, 2.6, 7.0, -8.4, 12.8, 0, '#dcdad2'); k.box(1.2, 1.0, 1.0, -7.8, 13.6, 0, '#3a3c3a'); k.pop();
  skyGun(k, { x: 0.4, y: 7.6, e: 0.55, len: 9, bore: 0.7, c: '#2a2b2c', at: [[1.2, 3.6], [1.2, -3.6]],
    base: k => { k.tbox(9, 8.4, 7.4, 7.2, 4.0, 0.4, 7.6, 0, P.tan); k.box(3.0, 1.6, 2.2, -1.6, 11.6, 0, P.tanD); k.box(0.5, 2.4, 3.6, 4.6, 9.4, 0, '#2a2d30', 0, { rz: 0.3 }); },
    extra: k => { for (const z of [-5.6, 5.6]) { k.box(6.2, 3.0, 2.6, 1.6, 9.6, z, '#c9c3a8', 0, { rz: 0.42 }); for (const dy of [0.7, 2.1]) k.cyl(0.55, 0.55, 0.3, 4.4, 10.6 + dy, z, '#e05a2a', 6, G, { rz: 0.42 - PI / 2 }); } } });
};
R.hosanna = k => { // Techgothic: a tracked shrine with halo emitters, two long sky-lances and censer flak, a choir sealed inside
  tracks(k, 26, 15, 6.6, '#2a2826', 6);
  k.tbox(24, 12.4, 21, 11, 6.4, 0, 3.4, 0, P.dark); k.box(22, 0.8, 12.6, -0.6, 9.8, 0, P.darkL);
  for (const z of [-5.6, 5.6]) k.box(22.2, 1.0, 1.6, -0.6, 9.8, z, '#ffffff', T);
  k.ball(1.8, 12.4, 7.0, 0, P.bone, 0); k.box(0.5, 0.6, 0.7, 14.0, 7.4, 0.6, '#151515'); k.box(0.5, 0.6, 0.7, 14.0, 7.4, -0.6, '#151515');
  for (const s of [-1, 1]) { k.cyl(0.7, 0.8, 5, -9.6, 10.6, s * 3.2, P.ironD, 6, ME); k.cone(0.9, 2.2, -9.6, 15.6, s * 3.2, P.brass, 6, ME); }
  skyGun(k, { x: 1.0, y: 10.6, e: 0.95, len: 16, bore: 1.2, c: P.brass, at: [[0, 2.6], [0, -2.6]],
    base: k => { k.tbox(10, 9, 8, 7.4, 5.4, 1.0, 10.6, 0, P.darkL); k.pyr(8.4, 5.4, 7.6, 1.0, 16.0, 0, P.dark); k.cone(0.45, 3.4, 1.0, 21.4, 0, P.gold, 5, ME); k.torus(2.6, 0.3, 1.0, 19.8, 0, P.gold, 14, ME); k.box(0.6, 2.2, 1.0, 5.3, 12.6, 0, P.amber, G); },
    extra: k => {
      const ce = Math.cos(0.95), se = Math.sin(0.95);
      for (const z of [-2.6, 2.6]) { k.torus(1.5, 0.3, 1.6 + ce * 16, 12.0 + se * 16, z, P.gold, 10, ME, { rz: 0.95 - PI / 2 }); k.ball(0.9, 1.6 + ce * 16.6, 12.0 + se * 16.6, z, P.holy, 0, G); }
      for (const dz of [-0.8, 0.8]) k.beam([4.4, 12.4, dz], [4.4 + Math.cos(0.7) * 6, 12.4 + Math.sin(0.7) * 6, dz], 0.5, P.ironD, ME, 5);
    } });
};
const FALLBACK = { 1: R.swordsman, 2: R.musketeer, 3: R.rifleman, 4: R.mechinf, 5: R.warden };
// the Age-5 aircraft and the Seraph reuse Modern frames recoloured
const RECOLOR = { seraph: [['#5d6450', P.dark], ['#4b5143', P.darkL], ['#3c3f36', P.brass]] };

// ---------------------------------------------------------------- races
// Orcs, Elves and Dwarves live in the same world and use the same materials as Humanity (GEP 2026-12-18): a race unit draws its
// own recipe when it has one (R[key]), else the Humanity unit it mirrors (def.base, or the closest Humanity unit the view
// finds), re-cut for the race: build, skin and hair, and a head detail. Vehicles and aircraft keep their shapes.
export const RACE_LOOK = {
  orc: { sx: 1.08, sy: 1.04, sz: 1.16, skin: '#6f8a3d', hair: '#1f1b16', tusks: true, mount: 'boar', heads: { kettle: 'orchelm', nasal: 'orchelm', greathelm: 'orchelm' } },
  elf: { sx: 0.92, sy: 1.08, sz: 0.88, skin: '#ecd5b8', hair: '#d9c98f', ears: true, mount: 'elk', heads: { kettle: 'elfhelm', nasal: 'elfhelm', greathelm: 'elfgreat' } },
  dwf: { sx: 1.1, sy: 0.8, sz: 1.18, skin: '#d4a17a', hair: '#8a4a22', beard: true, mount: 'ram', heads: { kettle: 'dwarfhelm', nasal: 'dwarfhelm', greathelm: 'dwarfgreat' } }
};
const RACE_NAMES = { hum: 'hum', human: 'hum', humans: 'hum', humanity: 'hum', orc: 'orc', orcs: 'orc', elf: 'elf', elves: 'elf', dwf: 'dwf', dwarf: 'dwf', dwarves: 'dwf' };
const SHORT = new Map(); // (each name as it has been asked for: every unit asks in every picture)
export function raceKey(r) { let k = SHORT.get(r); if (k === undefined) SHORT.set(r, k = RACE_NAMES[String(r || '').toLowerCase()] || 'hum'); return k; }
// Race units with shapes of their own (no Humanity twin fits them): the Orc Grimtusk, a bare-chested brute with a bone-and-iron
// cleaver; the Elf Thornfather, a walking oak; the Dwarf Stone guardian, a rune-cut stone giant with a carved beard; the Dwarf
// Bolt engine, a two-wheeled bolt thrower with its crewman. Same oak, stone, iron and brass as everything else in the world.
R.orc_grimtusk = k => soldier(k, dress(1, { head: 'bare', bulk: 1.3, coat: P.skin, coatF: 0, sleeve: P.skin, legs: P.leather, pads: '#ffffff', twoHand: true,
  back: k => {
    for (let i = -2; i <= 2; i++) k.cone(0.3, 1.0, 2.25, 8.9 - Math.abs(i) * 0.3, i * 0.75, P.bone, 4, 0, { rz: -2.0 }); // a necklace of teeth
    k.box(0.4, 3.2, 2.4, 1.75, 2.6, 0, '#ffffff', T);                                                               // loincloth in the team colour
    for (const z of [-0.6, 0.6]) k.cone(0.36, 1.5, 1.75, 9.6, z, P.bone, 4);                                         // big tusks
  },
  weapon: (k, o) => {
    k.push().part(M.WEAPON, 0, SH, 0, 1);
    arm(k, [0, SH, 3.0], [1.3, 7.4, 2.8], [2.7, 7.0, 0.7], P.skin, 1.3, P.skin); arm(k, [0, SH, -3.0], [1.5, 7.6, -2.5], [2.9, 7.2, -0.3], P.skin, 1.3, P.skin);
    k.beam([2.8, 4.2, 0.2], [2.9, 15.6, 0.2], 0.7, P.timberD);          // a long haft
    k.tbox(3.4, 0.5, 2.4, 0.4, 5.2, 4.3, 10.4, 0.2, P.iron, ME);         // the cleaver
    k.box(0.8, 5.0, 0.6, 5.9, 10.5, 0.2, P.steelL, ME);                   // its edge
    k.cone(0.45, 1.6, 2.9, 15.4, 0.2, P.bone, 5);                         // a horn on the end
    k.pop();
  } }));
R.elf_thornfather = k => {
  const B = P.bark, BL = P.barkL, BD = shade(P.bark, 0.72);
  for (const s of [-1, 1]) {                                            // root legs
    k.push().part(M.LEG, 0, 5.4, s * 1.5, s < 0 ? 0 : 1);
    k.tbox(2.4, 2.5, 1.8, 1.9, 5.8, 0, 0, s * 1.5, B);
    for (const a of [-0.7, 0.7, PI]) k.beam([0, 1.1, s * 1.5], [Math.cos(a) * 2.6, 0.05, s * 1.5 + Math.sin(a) * 1.5], 0.75, BD);
    k.pop();
  }
  k.tbox(3.6, 3.6, 4.6, 5.2, 6.6, 0, 5.0, 0, B);                       // the trunk, widening to the shoulders
  k.box(0.5, 6.0, 0.9, 2.0, 5.4, 0.9, BL); k.box(0.5, 4.4, 0.8, 2.0, 6.2, -1.0, BD); k.box(0.5, 5.0, 0.8, -2.1, 5.6, 0.4, BL); // bark ridges
  k.torus(2.75, 0.5, 0, 6.6, 0, '#ffffff', 10, T);                     // a woven girdle in the team colour
  k.box(0.4, 3.4, 1.8, 2.3, 3.4, 0, '#ffffff', T);
  k.box(1.6, 2.2, 2.4, 0.5, 11.4, 0, BL);                               // the head: a knot of wood with amber eyes
  for (const z of [-0.6, 0.6]) k.box(0.3, 0.45, 0.5, 1.3, 12.6, z, P.amber, G);
  for (const [x, y, z, r] of [[0, 15.2, 0, 3.6], [-1.2, 14.0, 2.6, 2.6], [0.8, 14.2, -2.7, 2.7], [-1.8, 16.4, -0.8, 2.4], [1.4, 16.8, 1.2, 2.1], [0.2, 13.6, 0, 2.4]])
    k.ball(r, x, y, z, P.leafD, 0, 0, null, 0.8);                       // a crown of leaves
  for (const [x, y, z] of [[2.2, 15.6, 1.4], [-2.0, 15.2, 2.4], [0.6, 17.6, -1.4]]) k.ball(0.55, x, y, z, '#e7a5c4', 0, G); // blossoms
  for (const s of [-1, 1]) {                                            // branch arms: the right one swings (melee), the left hangs
    k.push().part(s > 0 ? M.WEAPON : M.ARM, 0, 10.4, s * 2.8, 1);
    k.beam([0, 10.4, s * 2.8], [0.9, 6.6, s * 3.4], 1.5, B); k.beam([0.9, 6.6, s * 3.4], [2.6, 3.6, s * 3.0], 1.2, B);
    for (const [dx, dz] of [[1.4, 0.4], [0.6, -0.5], [1.2, -0.2]]) k.beam([2.6, 3.6, s * 3.0], [2.6 + dx, 1.4, s * 3.0 + dz * s], 0.45, BD); // twig fingers
    k.ball(1.2, 0.4, 9.6, s * 3.5, P.leaf, 0, 0, null, 0.7);             // leafy shoulder
    k.pop();
  }
};
R.elf_thornfather.own = true;
R.dwf_guardian = k => {
  const S = P.stone, SD = P.stoneD, SL = P.stoneL;
  for (const s of [-1, 1]) {
    k.push().part(M.LEG, 0, 5.2, s * 1.7, s < 0 ? 0 : 1);
    k.box(2.3, 4.6, 2.5, 0, 0.8, s * 1.7, SD); k.box(3.1, 1.0, 2.8, 0.35, 0, s * 1.7, SD);
    k.box(2.5, 0.5, 2.7, 0, 3.2, s * 1.7, P.brass, ME);                // a brass band at the knee
    k.pop();
  }
  k.box(3.4, 1.6, 4.8, 0, 4.8, 0, SD);                                   // hips
  k.tbox(3.8, 4.6, 4.6, 6.0, 5.0, 0, 6.2, 0, S);                        // a deep stone chest
  k.box(0.3, 3.4, 2.6, 2.05, 2.4, 0, '#ffffff', T);                      // a team-colour apron
  k.box(0.25, 2.6, 0.5, 2.25, 7.4, 0, P.amber, G); k.box(0.25, 0.5, 2.2, 2.25, 9.0, 0, P.amber, G); // runes cut in the chest
  k.box(0.25, 0.5, 0.5, 2.25, 7.8, 0.8, P.amber, G); k.box(0.25, 0.5, 0.5, 2.25, 7.8, -0.8, P.amber, G);
  k.box(2.0, 2.0, 2.4, 0.5, 11.1, 0, S);                                 // a small blocky head, sunk in the shoulders
  k.box(0.3, 0.4, 1.6, 1.55, 12.1, 0, P.amber, G);                       // the eye slit
  k.tbox(0.9, 2.4, 0.6, 1.3, 3.2, 1.55, 8.2, 0, SL);                     // a carved stone beard
  for (const s of [-1, 1]) {
    k.ball(1.9, 0, 10.6, s * 3.1, SD, 0, 0, null, 0.85);                 // boulder shoulders
    k.box(0.5, 0.6, 3.0, 0, 11.4, s * 3.1, P.brass, ME);
    k.push().part(s > 0 ? M.WEAPON : M.ARM, 0, 10.4, s * 3.3, 1);        // stone arms, the right one swings
    k.beam([0, 10.2, s * 3.3], [0.7, 6.8, s * 3.6], 2.0, S); k.beam([0.7, 6.8, s * 3.6], [1.9, 4.2, s * 3.4], 1.8, S);
    k.box(2.6, 2.4, 2.6, 2.0, 2.4, s * 3.4, SD);                         // a fist like a quarry block
    k.pop();
  }
};
R.dwf_guardian.own = true;
R.dwf_boltengine = k => {
  const L = LOOK || RACE_LOOK.dwf;
  k.push().at(-4.6, 0, 0).sc(L.sx, L.sy, L.sz);                          // the crewman at the crank
  const o = dress(1, { head: 'kettle', sleeve: P.leather });
  body(k, o); raceHead(k, L);
  arm(k, [0, SH, 2.3], [1.6, 7.6, 2.6], [3.2, 6.6, 1.6], o.sleeve); arm(k, [0, SH, -2.3], [1.6, 7.6, -2.6], [3.2, 6.6, -1.6], o.sleeve);
  k.pop();
  R.dwf_boltengine_cart(k);
};
// the carriage alone: in the new view the soldiers' pack puts an animated dwarf behind it, pushing it by its handles
R.dwf_boltengine_cart = k => {
  for (const s of [-1, 1]) k.beam([0.2, 2.6, s * 1.0], [-3.1, 6.9, s * 1.4], 0.32, P.timberD); // push handles
  wheels(k, [2.4], 6.6, 1.9, P.timberD);                                  // the carriage
  k.box(9.0, 1.0, 2.0, 3.4, 2.0, 0, P.timber);                           // the bed
  k.beam([-1.6, 0.2, 0], [0.6, 2.2, 0], 0.9, P.timber);                  // the trail
  k.box(1.0, 1.6, 1.8, 7.4, 2.8, 0, P.brass, ME);                        // brass bow mount
  for (const s of [-1, 1]) {
    k.beam([7.6, 3.8, 0], [6.2, 4.1, s * 4.8], 0.55, P.iron, ME);        // the iron bow arms
    k.beam([6.2, 4.1, s * 4.8], [0.8, 4.0, 0], 0.12, P.linen);           // the string, drawn back
    k.cyl(1.0, 1.0, 0.4, 0.4, 3.2, s * 1.4, P.iron, 8, ME, { rx: PI / 2 }); // the winch drums
  }
  k.box(1.0, 1.2, 3.0, 0.6, 3.0, 0, P.timberD);                          // the winch frame
  k.box(0.4, 2.8, 4.6, 8.4, 0.6, 0, '#ffffff', T);                       // a mantlet in the team colour
  k.push().part(M.WEAPON, 0, 4.2, 0, 0);                                 // the bolt (kicks on the shot)
  k.beam([0.8, 4.2, 0], [10.8, 4.3, 0], 0.4, P.timber); k.cone(0.45, 1.6, 10.8, 4.3, 0, P.iron, 4, ME, { rz: -PI / 2 });
  k.pop();
};
R.dwf_boltengine.own = true; R.dwf_boltengine_cart.own = true;

// the race's head detail on a soldier standing at the origin of the current frame: Orc tusks, Elf ears, a Dwarf beard
// After the Middle Ages the helmets are Humanity's (shako, steel helmet, plate helm), so the race marks them: Orc bone horns,
// Elf swept gold wings; a Dwarf's beard already shows under any helmet.
function raceHead(k, look, age = 1) {
  if (look.tusks) for (const z of [-0.55, 0.55]) k.cone(0.22, 0.9, 1.75, 9.9, z, P.bone, 4);
  if (look.ears) for (const s of [-1, 1]) k.cone(0.32, 1.5, 0, 11.6, s * 1.75, P.skin, 4, 0, { rx: s * 1.15 });
  if (look.beard) k.tbox(0.7, 1.0, 1.0, 2.0, 2.2, 1.55, 8.0, 0, P.hair);
  if (age < 2) return; // Medieval helms are swapped whole (RACE_LOOK heads)
  if (look.tusks) for (const z of [-1, 1]) k.cone(0.4, 2.1, -0.1, 12.4, z * 1.6, P.bone, 5, 0, { rx: z * 0.9 });
  else if (look.ears) for (const z of [-1, 1]) k.box(3.2, 0.9, 0.25, -0.9, 12.3, z * 1.75, P.gold, ME, { rz: -0.5 });
}
function raceCut(k, look, foot, machine, own, age) {
  if (own) return recolor(k, [[P.skin, look.skin], [P.hair, look.hair]]); // a recipe of the race's own: already cut
  if (foot) raceHead(k, look, age);
  recolor(k, [[P.skin, look.skin], [P.hair, look.hair]]);
  if (machine) return raceMachine(k, look);
  if (!foot) return;
  const Pp = k.P, Rr = k.R; // a broader, taller or stockier build: every vertex and every rig pivot scaled alike
  for (let i = 0; i < Pp.length; i += 3) { Pp[i] *= look.sx; Pp[i + 1] *= look.sy; Pp[i + 2] *= look.sz; }
  for (let i = 0; i < Rr.length; i += 4) { Rr[i] *= look.sx; Rr[i + 1] *= look.sy; Rr[i + 2] *= look.sz; }
}

// a race's machines keep the shared hull (same steel, same world) and get the race's mark at the front and back:
// Orcs a row of bone rams, Elves swept gold fins, Dwarves a brass rune plate that glows
function raceMachine(k, look) {
  const Pp = k.P; let x0 = 1e9, x1 = -1e9, y1 = 0, z1 = 0;
  for (let i = 0; i < Pp.length; i += 3) { x0 = Math.min(x0, Pp[i]); x1 = Math.max(x1, Pp[i]); y1 = Math.max(y1, Pp[i + 1]); z1 = Math.max(z1, Math.abs(Pp[i + 2])); }
  if (!(x1 > x0)) return;
  const h = Math.min(y1 * 0.35, 6), w = Math.min(z1, 12);
  if (look.tusks) for (let i = -2; i <= 2; i++) k.cone(0.5, 3.2, x1 - 0.4, h, i * w * 0.3, P.bone, 5, 0, { rz: -1.45 });
  else if (look.ears) for (const z of [-1, 1]) k.box(4.2, 0.35, 0.3, x0 + 2.2, y1 * 0.72, z * w * 0.7, P.gold, ME, { rz: 0.55 });
  else if (look.beard) { k.box(0.5, Math.max(1.6, h * 0.8), w * 1.1, x1 + 0.1, h * 0.55, 0, P.brass, ME); k.box(0.3, 0.5, w * 0.6, x1 + 0.4, h * 0.85, 0, P.amber, G); }
}

// ---------------------------------------------------------------- build
const geoCache = new Map();
// key: the sim unit key; race: 'hum' | 'orc' | 'elf' | 'dwf'; twin: the Humanity unit to draw when key has no recipe
export function unitGeometry(key, def, race = 'hum', twin = null) {
  const ck = key + ':' + race;
  let g = geoCache.get(ck);
  if (g) return g;
  const k = new Kit(hash('u:' + key));
  const age = (def && def.age) || 1, fly = def && def.fly, sea = def && def.sea, look = sea ? null : RACE_LOOK[race]; // ships are shared by every race
  const fn = R[key] || (def && (R[def.base] || R[def.from])) || R[twin] || FALLBACK[age] || R.swordsman; // def.base: the Humanity unit a race unit mirrors
  MOUNT = look ? (/wolf/.test(key) ? 'wolf' : /crag|goat/.test(key) ? 'goat' : look.mount) : null;
  BARE = race === 'orc' && age === 1; LOOK = look || null;
  try { fn(k, def || {}); } finally { MOUNT = null; BARE = false; LOOK = null; }
  if (RECOLOR[key]) recolor(k, RECOLOR[key]);
  if (look) raceCut(k, look, !fly && def && (def.cls === 'inf' || def.cls === 'hinf'), !fly && def && (def.cls === 'arm' || def.cls === 'veh'), fn.own, age);
  if (!fly && !sea) disc(k, Math.max(3.2, Math.min(9, ((def && def.r) || 5) * 0.95)) / ((def && def.scale) || 1));
  g = k.geometry(fly || sea ? 0 : 3.2, 0.25);
  g.userData.fly = !!fly;
  geoCache.set(ck, g);
  return g;
}
// the Humanity unit a race unit with no recipe of its own (nor def.base / def.from) is drawn as: same look, class, Age and weapon
const twins = new Map();
export function raceTwin(key, d, UNITS) {
  if (!d || R[key] || R[d.base] || R[d.from]) return null;
  if (twins.has(key)) return twins.get(key);
  const w = (d.weapons || [])[0] || {};
  let best = null, bs = -1;
  for (const k in UNITS) {
    const e = UNITS[k]; if (!R[k] || raceKey(e.race) !== 'hum' || !!e.fly !== !!d.fly) continue;
    const v = (e.weapons || [])[0] || {};
    const sc = (e.look && e.look === d.look ? 10 : 0) + (e.cls === d.cls ? 6 : 0) + (e.age === d.age ? 4 : 0) + (v.proj && v.proj === w.proj ? 5 : 0) + (!!v.melee === !!w.melee ? 3 : 0) + (!!e.heal === !!d.heal ? 2 : 0);
    if (sc > bs) { bs = sc; best = k; }
  }
  twins.set(key, best);
  return best;
}
function recolor(k, pairs) {
  const C = k.C;
  for (const [a, b] of pairs) {
    const A = col(a), B = col(b);
    for (let i = 0; i < C.length; i += 4) {
      const r = C[i] / A[0], gg = C[i + 1] / A[1], bb = C[i + 2] / A[2];
      if (Math.abs(r - gg) < 0.02 && Math.abs(gg - bb) < 0.02 && r > 0.85 && r < 1.15) { C[i] = B[0] * r; C[i + 1] = B[1] * r; C[i + 2] = B[2] * r; }
    }
  }
}
// what kind of motion a unit's model has (the view picks the material: infantry bob, vehicles don't)
// escorts (def.escort) ride wagons and tracks: no bob
export function unitBob(def) { if (!def) return 0.35; if (def.fly || def.escort || def.sea) return 0; if (def.cls === 'cav') return 0.7; if (def.cls === 'arm' || def.cls === 'veh') return 0; return 0.35; }
Object.assign(R, SHIPS); // ships and submarines (naval.js)
export const UNIT_RECIPES = R;
// the sim's def.scale grows a person or a rider; armour and walkers are built to their size already. def.size: a unit that stands
// bigger than its model was built (the Cathedral colossus, twice)
export function unitScale(def) { return def ? (def.cls !== 'arm' ? def.scale || 1 : 1) * (def.size || 1) : 1; }
// an Elf Thorn-weaver's roots round a held unit's feet: thorny vines in a ring (drawn while u.rootT runs)
export function rootsGeometry() {
  const k = new Kit(hash('roots'));
  for (let i = 0; i < 7; i++) {
    const a = i / 7 * Math.PI * 2, r = 3.4 + (i % 2) * 0.8;
    k.beam([Math.cos(a) * r, 0, Math.sin(a) * r], [Math.cos(a + 0.5) * 1.6, 5.5 + (i % 3), Math.sin(a + 0.5) * 1.6], 0.55, i % 2 ? '#4f6b2c' : '#3d5424');
    k.cone(0.3, 1.2, Math.cos(a + 0.25) * 2.6, 2.6 + (i % 3) * 0.6, Math.sin(a + 0.25) * 2.6, '#c9b98c', 4, 0, { rz: 1.2 });
  }
  k.torus(3.6, 0.45, 0, 0.6, 0, '#3d5424', 14);
  for (let i = 0; i < 3; i++) k.ball(0.45, Math.cos(i * 2.1) * 3.8, 1.2, Math.sin(i * 2.1) * 3.8, '#c25a8c', 0, G);
  return k.geometry(0, 0);
}

