// Lanefront "next" renderer: ships, submarines and the shore buildings that launch them (GEP 2026-12-19: sea buildings and
// naval units). Built from the same kit and swatches as every unit and building, Age by Age: Medieval timber and linen,
// Gunpowder black hulls with an ochre strake, World War and Modern grey steel, Techgothic gunmetal, brass and ember light.
// Front is +X and the waterline is y = 0 (the view floats a ship on the sea). Team colour runs along a strake under the deck
// edge and goes on sail bands, funnel bands, turret roofs and flags, so blue and red read at any zoom. Ships are drawn small
// beside the soldiers (a galley is about three soldiers long), as the buildings are.
// A shore building stands on its build tile with its quay and pier reaching out to sea along model +z, the ship of its line
// moored at the pier's end (seaBuildingGeometry; the view mirrors it for a base on the other side of the water).
import * as THREE from 'three/webgpu';
import { Kit, P, F, M, shade, hash } from './kit.js';
import { style, hall, tower, gun, flag } from './buildings.js';

const T = F.TEAM, G = F.GLOW, ME = F.METAL, PI = Math.PI;
const sstep = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);

// hull, deck and trim by Age
const AGE = {
  1: { c: P.timber, lo: P.timberD, deck: P.plank, trim: P.timberD, metal: P.iron },
  2: { c: '#2b2723', lo: '#3c3128', deck: P.plankL, trim: '#c9a045', metal: P.ironD },
  3: { c: '#7b848a', lo: '#7a3a30', deck: '#8e8b80', trim: '#6a7378', metal: '#5d6569' },
  4: { c: '#a2a9ad', lo: '#6e3a32', deck: '#5e656a', trim: '#8a9297', metal: '#7d868c' },
  5: { c: '#3a3b3c', lo: '#262323', deck: '#4b4542', trim: P.brass, metal: P.iron }
};

// ---------------------------------------------------------------- the hull
// triangles, each turned to face `out` (the material culls back faces)
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _n = new THREE.Vector3();
class Sheet {
  constructor() { this.p = []; }
  tri(a, b, c, out) {
    _a.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); _b.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]); _n.crossVectors(_a, _b);
    if (_n.x * out[0] + _n.y * out[1] + _n.z * out[2] < 0) { const t = b; b = c; c = t; }
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); return this;
  }
  quad(a, b, c, d, out) { return this.tri(a, b, c, out).tri(a, c, d, out); }
  put(k, c, f = 0) { if (!this.p.length) return; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); k.add(g, c, f); }
}
// a flat sheet seen from both sides (a fore-and-aft sail, a pennant): points in the x-y plane
function sheet(k, pts, c, f = 0) { const s = new Sheet(); for (let i = 1; i < pts.length - 1; i++) { s.tri(pts[0], pts[i], pts[i + 1], [0, 0, 1]); s.tri(pts[0], pts[i], pts[i + 1], [0, 0, -1]); } s.put(k, c, f); }
// A ship's hull from stern to bow: L long, B in the beam, the deck H above the water, the keel D below. bowK: how much of the
// length the bow narrows over (bowP its fullness), sternW: the transom's width, rake: how far the stem leans forward, over: the
// counter's overhang, sheerB/sheerS: the deck rising to the bow and the stern. The hull is painted above the waterline (c), below
// it (lo), the deck (deck), with a team strake under the deck edge, an optional band (o.band: {y, h, c}) and a bulwark (o.rail).
// Returns the deck height and half-beam at any x, for the deckhouses.
export function hull(k, o) {
  const L = o.L, B = o.B, H = o.H, D = o.D != null ? o.D : Math.max(1.4, B * 0.3), n = o.n || 16;
  const bowK = o.bowK != null ? o.bowK : 0.3, bowP = o.bowP || 0.8, sternW = o.sternW != null ? o.sternW : 0.7;
  const rake = o.rake != null ? o.rake : L * 0.06, over = o.over != null ? o.over : L * 0.03;
  const half = t => { const b = t >= 1 ? 0 : t > 1 - bowK ? Math.pow((1 - t) / bowK, bowP) : 1, s = t < 0.25 ? sternW + (1 - sternW) * sstep(t / 0.25) : 1; return B / 2 * Math.min(b, s); };
  const top = t => H + (o.sheerB || 0) * Math.pow(Math.max(0, (t - 0.5) / 0.5), 2) + (o.sheerS || 0) * Math.pow(Math.max(0, (0.3 - t) / 0.3), 2);
  const sec = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, w = half(t), y = top(t), xu = -L / 2 + t * L, xl = -L / 2 + over + t * (L - over - rake);
    const at = (yy, wk) => { const f = (y - yy) / (y + D); return [xu + (xl - xu) * f, yy, w * wk]; };
    sec.push({ w, y, at, d: [xu, y, w], wl: at(0.3, 0.97), bl: at(-D * 0.55, o.flat ? 0.9 : 0.7), kl: [xl, -D, 0] });
  }
  const Zs = (p, s) => [p[0], p[1], p[2] * s];
  const up = new Sheet(), lo = new Sheet(), dk = new Sheet();
  for (let i = 0; i < n; i++) {
    const a = sec[i], b = sec[i + 1];
    for (const s of [-1, 1]) {
      up.quad(Zs(a.d, s), Zs(b.d, s), Zs(b.wl, s), Zs(a.wl, s), [0, 0, s]);
      lo.quad(Zs(a.wl, s), Zs(b.wl, s), Zs(b.bl, s), Zs(a.bl, s), [0, 0, s]);
      lo.quad(Zs(a.bl, s), Zs(b.bl, s), b.kl, a.kl, [0, -0.6, s]);
    }
    dk.quad(Zs(a.d, -1), Zs(a.d, 1), Zs(b.d, 1), Zs(b.d, -1), [0, 1, 0]);
  }
  const s0 = sec[0], ring = [Zs(s0.d, -1), Zs(s0.wl, -1), Zs(s0.bl, -1), s0.kl, Zs(s0.bl, 1), Zs(s0.wl, 1), Zs(s0.d, 1)];
  for (let i = 1; i < ring.length - 1; i++) up.tri(ring[0], ring[i], ring[i + 1], [-1, 0, 0]); // the transom
  up.put(k, o.c); lo.put(k, o.lo || shade(o.c, 0.6)); dk.put(k, o.deck || P.plank);
  // bands a hair proud of the side: the team strake, and the Age's paint
  const band = (lo_, hi_, c, f) => {
    const sh = new Sheet();
    for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
      const a = sec[i], b = sec[i + 1], p = (q, yy) => { const v = q.at(yy, 1); return [v[0], yy, s * (q.w + 0.07)]; };
      sh.quad(p(a, lo_(a)), p(b, lo_(b)), p(b, hi_(b)), p(a, hi_(a)), [0, 0, s]);
    }
    sh.put(k, c, f);
  };
  if (o.strake !== false) { const sw = o.sw || Math.min(0.9, H * 0.32); band(q => q.y - 0.3 - sw, q => q.y - 0.3, '#ffffff', T); }
  if (o.band) band(() => o.band.y, () => o.band.y + o.band.h, o.band.c, o.band.f || 0);
  if (o.rail) { // the bulwark: both faces, and across the stern
    const r = new Sheet(), h = o.rail;
    for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
      const a = sec[i], b = sec[i + 1], p = (q, dy, dw) => [q.d[0], q.y + dy, s * Math.max(0, q.w - dw)];
      r.quad(p(a, 0, 0), p(b, 0, 0), p(b, h, 0), p(a, h, 0), [0, 0, s]);
      r.quad(p(a, 0, 0.22), p(b, 0, 0.22), p(b, h, 0.22), p(a, h, 0.22), [0, 0, -s]);
    }
    const a = sec[0], q = (z, dy) => [a.d[0], a.y + dy, z];
    r.quad(q(-a.w, 0), q(a.w, 0), q(a.w, h), q(-a.w, h), [-1, 0, 0]); r.quad(q(-a.w, 0), q(a.w, 0), q(a.w, h), q(-a.w, h), [1, 0, 0]);
    r.put(k, o.railC || o.c);
  }
  return { top: x => top((x + L / 2) / L), half: x => half((x + L / 2) / L), L, B, H, D };
}

// ---------------------------------------------------------------- fittings
// a sailor about five tall (ships and their crews are drawn small beside the soldiers)
function crew(k, x, y, z, c = P.linen, hat = null) {
  k.box(0.9, 1.8, 1.2, x, y, z, P.leatherD);
  k.box(1.2, 2.0, 1.6, x, y + 1.8, z, c, c === '#ffffff' ? T : 0);
  k.ball(0.6, x + 0.05, y + 4.4, z, P.skin, 0);
  if (hat) k.cyl(0.62, 0.66, 0.5, x, y + 4.7, z, hat, 6);
}
function mast(k, x, y, h, c = P.timber, r = 0.42) { k.cyl(r, r * 0.7, h, x, y, 0, c, 6); }
// a square sail across the ship, bellied forward, on its yard; band: a team band across it
function sail(k, x, y, w, h, c = P.linen, f = 0, band = true, bc = '#ffffff', bf = T) {
  for (const s of [-1, 1]) {
    k.box(0.3, h, w / 2, x + 0.45, y, s * w / 4, c, f, { ry: -s * 0.2 });
    if (band) k.box(0.34, h * 0.26, w / 2 - 0.1, x + 0.5, y + h * 0.37, s * w / 4, bc, bf, { ry: -s * 0.2 });
  }
  k.beam([x, y + h, -w / 2 - 0.5], [x, y + h, w / 2 + 0.5], 0.4, P.timberD, 0, 5);
}
// a team pennant streaming aft from a masthead, a team ensign on a staff at the stern
function pennant(k, x, y, w = 5) { k.push().part(M.CLOTH, x, y, 0, 0); k.box(w, 0.55, 0.15, x - w / 2, y - 0.55, 0, '#ffffff', T); k.pop(); }
function ensign(k, x, y, h = 5, w = 3.6) {
  k.beam([x, y, 0], [x, y + h, 0], 0.28, P.timberD);
  k.push().part(M.CLOTH, x, y + h, 0, 0); k.box(w, w * 0.62, 0.18, x - w / 2, y + h - w * 0.62, 0, '#ffffff', T); k.pop();
}
// a gun house that turns to its target (rig TURRET) with n barrels that kick back as they fire (BARREL); built facing +X
// shape: box | round | stealth | open (a shielded mount); el: barrel elevation; tip: a glowing muzzle (lances); band: team roof
function tur(k, x, y, o = {}) {
  const { z = 0, w = 4, d = 3.6, h = 1.8, c = AGE[3].c, n = 1, len = 5, bore = 0.6, gap = 0.9, el = 0 } = o;
  k.push().part(M.TURRET, x, y, z);
  if (o.shape === 'round') k.cyl(w / 2, w / 2 * 0.9, h, x, y, z, c, 12);
  else if (o.shape === 'stealth') k.tbox(w, d, w * 0.55, d * 0.6, h, x, y, z, c, 0, null, -w * 0.12, 0);
  else if (o.shape === 'open') { k.cyl(w / 2, w / 2, h * 0.35, x, y, z, c, 8); k.box(0.3, h, d, x + w * 0.3, y, z, c); }
  else k.tbox(w, d, w * 0.84, d * 0.8, h, x - w * 0.05, y, z, c);
  if (o.band) k.box(w * 0.46, 0.3, d * 0.7, x - w * 0.12, y + h, z, '#ffffff', T);
  if (o.extra) o.extra(k, x, y, z);
  k.pop();
  if (!len) return;
  k.push().part(M.BARREL, x, y, z);
  const y0 = y + h * (o.by != null ? o.by : 0.5), x0 = x + w * 0.3, ce = Math.cos(el), se = Math.sin(el);
  for (let i = 0; i < n; i++) {
    const zz = z + (i - (n - 1) / 2) * gap;
    k.beam([x0, y0, zz], [x0 + len * ce, y0 + len * se, zz], bore, o.bc || P.ironD, ME, 6);
    if (o.tip) k.ball(bore * 0.8, x0 + len * ce, y0 + len * se, zz, o.tip, 0, G);
  }
  k.pop();
}
function radar(k, x, y, w = 5, sub = 2) { k.cyl(0.25, 0.25, 1.2, x, y, 0, P.steel, 5); k.push().part(M.SPIN, x, y + 1.2, 0, sub); k.box(0.7, 1.3, w, x, y + 1.2, 0, P.panelD, ME); k.box(0.25, 1.5, w + 0.2, x - 0.42, y + 1.1, 0, P.dark); k.pop(); }
// a funnel raked aft, with a team band and a sooty top
function funnel(k, x, y, r, h, c, rake = 0.1, sq = 1) {
  k.push().at(x, y, 0).rot(0, 0, rake).sc(sq, 1, 1);
  k.cyl(r, r * 0.95, h, 0, 0, 0, c, 10); k.cyl(r * 1.04, r * 1.04, h * 0.15, 0, h * 0.62, 0, '#ffffff', 10, T); k.cyl(r * 1.02, r * 1.02, h * 0.1, 0, h * 0.92, 0, '#1b1b1b', 10);
  k.pop();
}
function vls(k, x, y, nx, nz, s = 1.1) {
  k.box(nx * s + 0.4, 0.45, nz * s + 0.4, x, y, 0, '#4a5156');
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) k.box(s * 0.78, 0.14, s * 0.78, x + (i - (nx - 1) / 2) * s, y + 0.45, (j - (nz - 1) / 2) * s, '#363c40');
}
function glassBand(k, w, d, x, y, h = 0.8) { k.box(w + 0.08, h, d + 0.08, x, y, 0, P.glass); }
function spire(k, x, y, z, w, h, c = P.dark) { k.tbox(w, w, w * 0.8, w * 0.8, h, x, y, z, c); k.pyr(w * 0.95, w * 2, w * 0.95, x, y + h, z, P.slateD); k.cone(0.22, 1.4, x, y + h + w * 2, z, P.gold, 5, ME); }
function skull(k, x, y, z, s = 1) { k.ball(0.7 * s, x, y, z, P.bone, 0); k.box(0.3 * s, 0.3 * s, 0.3 * s, x + 0.55 * s, y - 0.1 * s, z + 0.25 * s, '#141414'); k.box(0.3 * s, 0.3 * s, 0.3 * s, x + 0.55 * s, y - 0.1 * s, z - 0.25 * s, '#141414'); }
function brazier(k, x, y, z) { k.cyl(0.55, 0.32, 0.6, x, y, z, P.ironD, 6, ME); k.ball(0.5, x, y + 0.9, z, P.ember, 0, G); }
function banner(k, x, y, z, h = 4, w = 2, s = 1) { k.push().part(M.CLOTH, x, y, z, 1); k.box(w, h, 0.2, x, y - h, z + s * 0.15, '#ffffff', T); k.box(w + 0.4, 0.35, 0.3, x, y - 0.35, z + s * 0.15, P.gold, ME); k.pop(); }
function castle(k, x, y, w, d, h, c, trim) { k.box(w, h, d, x, y, 0, c); for (let i = 0; i < Math.round(w / 1.6); i++) for (const s of [-1, 1]) k.box(0.9, 0.9, 0.5, x - w / 2 + 0.6 + i * 1.6, y + h, s * (d / 2 - 0.25), trim); }

// ---------------------------------------------------------------- the ships (one recipe per sim unit key)
export const SHIPS = {};
const S = SHIPS;
// ---- Age 1: Medieval
S.fishboat = k => { // a little sailing boat with its net over the side
  const a = AGE[1], h = hull(k, { L: 17, B: 5.6, H: 1.9, c: a.c, lo: a.lo, deck: a.deck, sheerB: 0.8, sheerS: 0.6, rail: 0.5 });
  mast(k, 1.5, 1.9, 10); sail(k, 1.5, 4.0, 6.6, 5.4);
  k.box(5.4, 0.25, 3.0, -4, 1.0, 3.8, '#4a5a52', 0, { rx: -0.55 });
  for (let i = 0; i < 4; i++) k.ball(0.35, -6 + i * 1.3, 0.15, 5.3, '#c9a46a', 0);
  k.cyl(0.6, 0.6, 1.0, -5.6, h.top(-5.6), -1.2, P.timberD, 6);
  crew(k, -3, 1.9, -1, P.linen, P.leatherD); crew(k, 4.6, 1.9, 0.6, '#ffffff');
};
S.borer = k => { // a hull-borer: a swimmer in an oiled hood, head and shoulders above the water, the auger held out in front
  k.box(5.2, 1.4, 2.4, -1.2, -1.3, 0, P.leatherD);
  k.ball(1.3, 1.5, -0.3, 0, P.leather, 0, 0, null, 0.8);
  k.ball(0.85, 2.6, 0.7, 0, P.leatherD, 0);
  k.box(0.2, 0.35, 0.9, 3.35, 0.7, 0, '#c9dbe0');
  for (const s of [-1, 1]) k.beam([1.6, -0.1, s * 1.1], [3.6, 0.2, s * 0.7], 0.55, P.leather);
  k.beam([3.4, 0.25, 0], [7.4, 0.3, 0], 0.4, P.iron, ME, 5); k.cone(0.45, 1.4, 7.4, 0.3, 0, P.steel, 6, ME, { rz: -PI / 2 });
  k.box(0.5, 0.25, 1.6, 3.6, 0.15, 0, P.timber);
  k.beam([2.2, 1.2, 0.35], [1.5, 3.4, 0.45], 0.2, P.plank);
  k.ball(1.0, -2.8, 0.2, 0, '#ffffff', 0, T, null, 0.7); // an air bladder in the team's colour
  k.ball(0.5, -4.5, -0.3, 0.8, P.leatherD, 0); k.ball(0.5, -4.6, -0.3, -0.8, P.leatherD, 0); // feet kicking
};
S.galley = k => { // a war galley: a low hull, oars, a bronze ram, one square sail, shields along the rail, a deck ballista
  const a = AGE[1], L = 34, h = hull(k, { L, B: 7, H: 2.6, c: a.c, lo: a.lo, deck: a.deck, sheerS: 2.2, sheerB: 0.8, bowK: 0.26, rake: 1, rail: 0.7 });
  k.beam([L / 2 - 1.5, 0.2, 0], [L / 2 + 3, 0, 0], 1.0, P.bronze, ME, 6); k.cone(0.65, 1.6, L / 2 + 3, 0, 0, P.bronze, 6, ME, { rz: -PI / 2 });
  k.beam([-L / 2 + 0.5, 4.4, 0], [-L / 2 - 1.2, 7.8, 0], 0.7, P.timberD, 0, 6); k.beam([-L / 2 - 1.2, 7.8, 0], [-L / 2 - 0.1, 9, 0], 0.6, P.timberD, 0, 6);
  for (const s of [-1, 1]) for (let i = 0; i < 8; i++) {
    const x = -10 + i * 2.8;
    k.beam([x, 2.4, s * 3.4], [x - 1.0, -0.6, s * 9.5], 0.32, P.plank);
    k.cyl(0.9, 0.9, 0.25, x + 1.4, 2.0, s * 3.6, i % 2 ? '#ffffff' : P.bronze, 8, i % 2 ? T : ME, { rx: s * PI / 2 });
  }
  k.beam([-L / 2 + 1, 3, 2.8], [-L / 2 - 1, -1, 4], 0.5, P.timberD); // the steering oar
  mast(k, -1, 2.6, 15); sail(k, -1, 6.4, 12, 8.4); pennant(k, -1, 17.6, 4);
  tur(k, 11, 2.6, { w: 2.2, d: 2.2, h: 1.4, c: P.timberD, len: 5, bore: 0.45, bc: P.timber, extra: (k, x, y) => { for (const s of [-1, 1]) k.beam([x + 1.4, y + 1.6, 0], [x + 0.4, y + 1.8, s * 2.8], 0.35, P.timber); } });
  crew(k, -12, 2.6, 0, P.linen, P.steel); crew(k, 7.6, 2.6, 1.2, '#ffffff'); crew(k, 3, 2.6, -1, '#ffffff', P.steel);
};
S.catbarge = k => { // a broad barge carrying an onager on a turntable, its shot stacked aft
  const a = AGE[1], L = 30, h = hull(k, { L, B: 12, H: 2.2, c: a.c, lo: a.lo, deck: a.deck, bowK: 0.12, bowP: 0.5, sternW: 0.9, rake: 2.2, over: 1.6, flat: true, rail: 0.5 });
  tur(k, 4, 2.2, { w: 6, d: 5, h: 1.6, c: P.timberD, len: 0, extra: (k, x, y) => { for (const s of [-1, 1]) k.beam([x - 2.5, y + 1.6, s * 2], [x + 0.6, y + 5.6, s * 1.4], 0.6, P.timber); k.box(1, 1, 4.4, x + 0.6, y + 5.2, 0, P.timber); k.cyl(1.0, 1.0, 1.6, x - 2.2, y + 1.6, -0.8, P.rope, 8, 0, { rx: PI / 2 }); } });
  k.push().part(M.BARREL, 4, 2.2, 0); k.beam([1.8, 4.8, 0], [6.4, 10.8, 0], 0.6, P.timber); k.box(1.6, 0.7, 1.6, 6.6, 10.6, 0, P.leather); k.ball(0.7, 6.6, 11.6, 0, P.stoneL, 0); k.pop();
  for (let i = 0; i < 7; i++) k.ball(0.85, -6 + (i % 3) * 1.8, 3.0 + Math.floor(i / 3) * 1.2, -2 + (i % 2) * 1.4, P.stoneL, 0);
  mast(k, -10, 2.2, 10); sail(k, -10, 4.6, 7, 5);
  crew(k, -1, 2.2, 3, '#ffffff', P.steel); crew(k, 8, 2.2, -3, P.linen);
  ensign(k, -L / 2 + 1.6, h.top(-L / 2 + 1.6), 5, 3.4);
};
S.cog = k => { // the chaplain's cog: tubby, castles fore and aft, one great sail with a gold sun, a crossbow on the forecastle
  const a = AGE[1], L = 28, h = hull(k, { L, B: 11, H: 3.2, c: a.c, lo: a.lo, deck: a.deck, sheerB: 1.6, sheerS: 1.4, bowK: 0.32, bowP: 0.6, sternW: 0.75, rake: 2.4, over: 2, rail: 0.6 });
  castle(k, 9, h.top(9), 6, h.half(9) * 1.9, 2.4, P.plank, P.timberD); castle(k, -9.5, h.top(-9.5), 8, h.half(-9.5) * 1.9, 3.2, P.plank, P.timberD);
  mast(k, 0.5, 3.2, 20); sail(k, 0.5, 8, 13, 10, '#ffffff', T, false);
  k.cyl(2.2, 2.2, 0.3, 1.4, 13, 0, P.gold, 12, ME, { rz: PI / 2 }); pennant(k, 0.5, 23.2, 5);
  tur(k, 10, h.top(10) + 2.4, { w: 1.6, d: 1.6, h: 1.2, c: P.timberD, len: 3.6, bore: 0.35, bc: P.timber, extra: (k, x, y) => { for (const s of [-1, 1]) k.beam([x + 1.2, y + 1.6, 0], [x + 0.5, y + 1.7, s * 1.8], 0.25, P.timber); } });
  const by = h.top(-9.5) + 3.2; k.beam([-11, by, -1.2], [-11, by + 3, -1.2], 0.3, P.timberD); k.beam([-11, by, 1.2], [-11, by + 3, 1.2], 0.3, P.timberD); k.beam([-11, by + 3, -1.4], [-11, by + 3, 1.4], 0.3, P.timberD); k.cone(0.8, 1.3, -11, by + 1.5, 0, P.bronze, 8, ME);
  crew(k, -8, by, -2, '#e4dccb', null); crew(k, 4, 3.2, 2, '#ffffff', P.steel);
};
// ---- Age 2: Gunpowder
S.whaler = k => { // a two-masted whaler with its try-works smoking amidships and a whaleboat on davits
  const a = AGE[2], L = 22, h = hull(k, { L, B: 6.6, H: 2.6, c: a.c, lo: a.lo, deck: a.deck, sheerB: 0.8, sheerS: 0.5, band: { y: 1.3, h: 0.6, c: a.trim }, rail: 0.5 });
  mast(k, 4, 2.6, 15); sail(k, 4, 6.4, 7.5, 5.6); sail(k, 4, 12.4, 6, 3.6, P.linen, 0, false); pennant(k, 4, 17.6, 4);
  mast(k, -4.5, 2.6, 12); sail(k, -4.5, 6.2, 6.4, 5, P.linen, 0, false);
  k.box(3.4, 1.8, 3.2, -0.2, 2.6, 0, P.brick); k.cyl(0.45, 0.45, 2.8, -0.8, 4.4, 0, P.brickD, 6);
  k.push().at(-1, 3.4, 4.2).sc(0.28); hull(k, { L: 24, B: 5, H: 2, c: '#e8e2d4', lo: '#e8e2d4', deck: P.plank, strake: false }); k.pop();
  for (const x of [-4, 2]) k.beam([x, 2.6, 3.0], [x, 5.2, 4.4], 0.3, P.timberD);
  crew(k, 8, 2.6, 0, '#ffffff', P.leatherD); crew(k, -7, 2.6, -1, P.linen, null);
  ensign(k, -L / 2 + 1, h.top(-L / 2 + 1), 4, 3);
};
S.divingboat = k => { // a hand-cranked iron diving boat: a cigar awash, its hatch tower above the water, a spar torpedo at the bow
  k.push().at(-0.5, -0.9, 0).sc(4.2, 1, 1); k.ball(1.9, 0, 0, 0, '#3e3a34', 1, ME); k.pop();
  k.cyl(1.0, 0.85, 1.9, 1.4, -0.3, 0, '#3e3a34', 8, ME); k.cyl(0.92, 0.92, 0.35, 1.4, 1.1, 0, '#ffffff', 8, T); k.dome(0.85, 0.5, 1.4, 1.6, 0, P.brass, 8, ME);
  k.box(0.2, 0.4, 0.5, 2.25, 0.7, 0, '#c9dbe0');
  k.beam([7, -0.6, 0], [12.4, -0.9, 0], 0.3, P.timber); k.cyl(0.7, 0.7, 1.4, 12.2, -0.9, 0, P.ironD, 8, ME, { rz: -PI / 2 });
  k.push().part(M.PROP, -8.6, -0.9, 0, 1); k.box(0.3, 2.6, 0.6, -8.6, -2.2, 0, P.brass, ME); k.box(0.3, 0.6, 2.6, -8.6, -1.2, 0, P.brass, ME); k.pop();
  k.box(1.4, 2.0, 0.2, -9.4, -1.6, 0, P.ironD);
};
S.frigate = k => { // a three-masted frigate: black hull, ochre strake along her gunports, the broadside run out
  const a = AGE[2], L = 40, h = hull(k, { L, B: 10, H: 4.2, c: a.c, lo: a.lo, deck: a.deck, sheerB: 1.2, sheerS: 1.2, band: { y: 1.7, h: 1.6, c: a.trim }, rail: 0.6, rake: 2.4, over: 2.4 });
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) { const x = -13 + i * 3.2; k.box(1.0, 0.95, 0.3, x, 2.0, s * 5.05, '#16120f'); k.beam([x, 2.45, s * 4.9], [x, 2.45, s * 6.2], 0.45, P.ironD, ME, 5); }
  k.beam([L / 2 - 2, 5.4, 0], [L / 2 + 7, 8.6, 0], 0.7, P.timber, 0, 6);
  sheet(k, [[L / 2 + 6, 8.6, 0], [12, 22, 0], [L / 2 - 1, 6, 0]], P.linen);
  for (const [x, hh, w] of [[11, 26, 13], [1, 30, 15], [-10, 22, 11]]) {
    mast(k, x, 4.2, hh); sail(k, x, 8.6, w, 7.4); sail(k, x, 16.6, w * 0.8, 6, P.linen, 0, false);
    if (hh > 24) sail(k, x, 23.2, w * 0.55, 4, P.linen, 0, false);
    pennant(k, x, 4.2 + hh, 5);
  }
  const ty = h.top(-15.5); k.box(6, 2.4, 8.6, -15.5, ty, 0, a.c); k.box(0.3, 1.0, 7, -18.6, ty + 0.8, 0, '#e8c070'); k.box(6.4, 0.4, 9, -15.5, ty + 2.4, 0, a.trim);
  tur(k, 16, h.top(16), { w: 1, d: 1, h: 1.2, c: P.timberD, len: 2.4, bore: 0.35, el: 0.3, bc: P.ironD });
  tur(k, -13, ty + 2.8, { w: 1, d: 1, h: 1.2, c: P.timberD, len: 2.4, bore: 0.35, el: 0.3, bc: P.ironD });
  ensign(k, -L / 2 - 0.6, ty + 2.4, 5, 4.4);
  crew(k, 6, 4.2, 2.5, '#ffffff', '#1f1c1a'); crew(k, -6, 4.2, -2.5, '#ffffff', '#1f1c1a'); crew(k, -16, ty + 2.8, 1, '#1f2a44', '#1f1c1a');
};
S.bombketch = k => { // a bomb ketch: two great sea mortars in the open fore deck, the masts set aft to give them room
  const a = AGE[2], L = 34, h = hull(k, { L, B: 10, H: 3.8, c: a.c, lo: a.lo, deck: a.deck, sheerB: 0.8, sheerS: 1, band: { y: 1.7, h: 1.2, c: a.trim }, rail: 0.6, bowK: 0.28 });
  for (const x of [5, 11]) tur(k, x, 3.8, { w: 4, d: 4, h: 1.2, c: P.timberD, len: 3.4, bore: 2.2, el: 0.9, bc: P.ironD, shape: 'round', by: 0.9 });
  mast(k, -2, 3.8, 24); sail(k, -2, 8, 13, 7); sail(k, -2, 15.6, 10, 5.4, P.linen, 0, false); pennant(k, -2, 27.8, 5);
  mast(k, -11, 3.8, 17); sail(k, -11, 7.6, 9, 6, P.linen, 0, false);
  for (let i = 0; i < 5; i++) k.ball(0.8, 1 + (i % 3) * 1.6, 4.6 + Math.floor(i / 3), 3.2, '#1e1e1e', 0, ME);
  ensign(k, -L / 2 + 0.6, h.top(-L / 2 + 0.6), 5, 4);
  crew(k, 8, 3.8, -3.4, '#ffffff', '#1f1c1a'); crew(k, -6, 3.8, 2.6, '#1f2a44', '#1f1c1a');
};
S.sloop = k => { // the surgeon sloop: a white hull, one mast with a gaff mainsail and a jib, carronades forward, the sick bay aft
  const a = AGE[2], L = 30, h = hull(k, { L, B: 8, H: 3.2, c: '#e3dccb', lo: a.lo, deck: a.deck, sheerB: 1, sheerS: 0.6, band: { y: 1.4, h: 0.6, c: P.clothD }, rail: 0.5, railC: P.timber });
  mast(k, 2, 3.2, 24);
  k.beam([1.6, 4.8, 0], [-13, 5.2, 0], 0.4, P.timber); k.beam([1.6, 21, 0], [-11, 16.5, 0], 0.35, P.timber);
  sheet(k, [[1.4, 5, 0], [1.4, 21, 0], [-11, 16.5, 0], [-12.6, 5.2, 0]], P.linen);
  k.box(13, 1.4, 0.3, -5.4, 11.6, 0, '#ffffff', T, { rz: 0.07 });
  k.beam([L / 2 - 1, 4.6, 0], [L / 2 + 5, 6.4, 0], 0.5, P.timber); sheet(k, [[2.4, 24, 0], [L / 2 + 4.6, 6.6, 0], [3, 5, 0]], P.linen);
  pennant(k, 2, 27.2, 5);
  for (const x of [8, 11.5]) tur(k, x, 3.2, { w: 2.4, d: 2.2, h: 1.2, c: P.timberD, len: 2.6, bore: 0.9, bc: P.ironD });
  k.box(7, 2.4, 6, -8, 3.2, 0, P.timber); k.box(7.4, 0.4, 6.4, -8, 5.6, 0, P.timberD);
  k.box(0.3, 1.4, 1.4, -4.4, 5.9, 0, '#f2eee4'); k.box(0.34, 0.4, 1.0, -4.4, 6.4, 0, P.red); k.box(0.34, 1.0, 0.4, -4.4, 6.1, 0, P.red);
  ensign(k, -L / 2 + 0.6, h.top(-L / 2 + 0.6), 4, 3.4);
  crew(k, 6, 3.2, 2.6, '#ffffff', '#1f1c1a'); crew(k, -12, 6.0, 1, '#f2eee4', null);
};
// ---- Age 3: World War
S.trawler = k => { // a steam trawler: high bow, wheelhouse and tall funnel aft, gallows and the trawl on deck
  const L = 26, h = hull(k, { L, B: 7, H: 2.8, c: '#3a3c3b', lo: '#7a3a30', deck: '#8a7a62', sheerB: 2.4, sheerS: 0.6, rake: 1.2, rail: 0.6 });
  const y = h.top(-3.5);
  k.box(4.6, 3.2, 4.6, -3.5, y, 0, '#e6e0d0'); glassBand(k, 4.6, 4.6, -3.5, y + 2.0, 0.9); k.box(5.2, 0.4, 5.2, -3.5, y + 3.2, 0, '#5b5a55');
  funnel(k, -7.4, y, 0.9, 6.2, '#2c2c2c', 0.12);
  mast(k, 6, h.top(6), 12, P.timber, 0.35); k.beam([6, h.top(6) + 11.5, 0], [-3.5, y + 6, 0], 0.15, '#333');
  for (const x of [8, -10]) { const yy = h.top(x); k.beam([x, yy, 2.8], [x, yy + 5, 4.0], 0.4, P.ironD); k.beam([x - 1.4, yy, 2.8], [x, yy + 5, 4.0], 0.4, P.ironD); }
  k.box(6, 0.8, 2.2, 1, h.top(1), 2.4, '#4a5a52'); k.box(1.6, 1.4, 0.4, 8, h.top(8) + 0.5, 3.6, '#6b4a30');
  crew(k, 2, h.top(2), -1.6, '#d8c07a', null); crew(k, -11, h.top(-11), 1, '#ffffff', null);
  ensign(k, -L / 2 + 0.8, h.top(-L / 2 + 0.8), 4, 3);
};
S.patrolsub = k => { // a patrol submarine running awash: long low casing, the conning tower with a deck gun before it
  const c = '#6f777a';
  k.push().at(0, -1, 0).sc(1, 0.8, 1); k.beam([-14, 0, 0], [14, 0, 0], 3.8, c, ME, 10); k.pop();
  k.cone(1.9, 3.6, 14, -1, 0, c, 10, ME, { rz: -PI / 2 }); k.cone(1.9, 4, -14, -1, 0, c, 10, ME, { rz: PI / 2 });
  k.tbox(30, 2.4, 28, 2.0, 0.9, 0.5, 0, 0, '#5f6669');
  k.tbox(7, 2.8, 5.6, 2.4, 3.0, 1, 0.9, 0, c); k.box(5.7, 0.6, 2.5, 1.1, 3.1, 0, '#ffffff', T); k.box(5.8, 0.5, 2.6, 1.1, 3.9, 0, '#4d5457');
  for (const [x, hh] of [[1.6, 4.4], [0.6, 3.2]]) k.beam([x, 3.9, 0], [x, 3.9 + hh, 0], 0.3, '#3a3d3f');
  tur(k, 7.4, 0.9, { w: 1.2, d: 1.2, h: 1.0, c, len: 3.2, bore: 0.35, shape: 'open' });
  k.beam([-1.2, 3.9, 0], [-1.2, 6.4, 0], 0.2, '#333'); k.push().part(M.CLOTH, -1.2, 6.4, 0, 0); k.box(2.2, 1.4, 0.15, -2.3, 5.0, 0, '#ffffff', T); k.pop();
  crew(k, 1.8, 3.9, 0.5, '#5d6066', null);
};
S.destroyer = k => { // a destroyer: flush deck, bridge and mast, two raked funnels, three gun houses, twin AA, depth charges aft
  const a = AGE[3], L = 40, h = hull(k, { L, B: 6.6, H: 3.2, c: a.c, lo: a.lo, deck: a.deck, sheerB: 1.4, bowK: 0.38, bowP: 0.9, rake: 3, sternW: 0.6, over: 0.6 });
  const y = x => h.top(x), g = { w: 3.4, d: 3, h: 1.8, c: a.c, len: 4.6, bore: 0.45, band: true };
  tur(k, 14, y(14), g); k.box(3.4, 1.4, 3, 9.6, y(9.6), 0, a.c); tur(k, 9.6, y(9.6) + 1.4, g); tur(k, -14.5, y(-14.5), g);
  k.box(5, 3, 4.4, 5, y(5), 0, a.c); k.box(4, 1.8, 4, 5.4, y(5) + 3, 0, a.c); glassBand(k, 4, 4, 5.4, y(5) + 3.7, 0.7); k.box(4.4, 0.3, 4.6, 5.4, y(5) + 4.8, 0, a.trim);
  mast(k, 2.8, y(5) + 4.8, 8, a.trim, 0.3); k.beam([2.8, y(5) + 10, -2.4], [2.8, y(5) + 10, 2.4], 0.3, a.trim); radar(k, 2.8, y(5) + 12.6, 2.4, 3);
  funnel(k, -0.4, y(0), 1.1, 5.6, a.c, 0.12, 1.25); funnel(k, -5, y(-5), 1.1, 5.2, a.c, 0.12, 1.25);
  k.push().at(-8.6, y(-8.6) + 0.5, 0).rot(0, 0.35, 0); for (const z of [-0.6, 0, 0.6]) k.beam([-2, 0, z], [2.4, 0, z], 0.5, a.metal, ME, 6); k.pop();
  tur(k, -11, y(-11), { w: 1.8, d: 1.8, h: 1.0, c: a.c, n: 2, len: 3.4, bore: 0.3, gap: 0.6, el: 0.5, shape: 'open' });
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) k.cyl(0.4, 0.4, 0.8, -17.5 + i * 0.9, y(-17.5), s * 1.9, '#3d4245', 7);
  ensign(k, -L / 2 + 0.6, y(-L / 2 + 0.6), 4, 3);
  crew(k, 12, y(12), 1.6, '#3b4757', null);
};
S.battleship = k => { // a battleship: three triple turrets, a tower bridge, one great funnel, secondary turrets on each beam
  const a = AGE[3], L = 52, h = hull(k, { L, B: 11, H: 4, c: a.c, lo: a.lo, deck: '#9a8a6c', sheerB: 1.6, bowK: 0.34, bowP: 0.85, rake: 3.6, sternW: 0.65, over: 1 });
  const y = x => h.top(x), big = { w: 6.4, d: 5.6, h: 2.6, c: a.c, n: 3, len: 9, bore: 0.8, gap: 1.4, band: true };
  tur(k, 17.5, y(17.5), big); k.cyl(2.8, 2.8, 2, 11.5, y(11.5), 0, a.c, 12); tur(k, 11.5, y(11.5) + 2, big); tur(k, -19, y(-19), big);
  const by = y(4.5);
  k.tbox(7.4, 6.4, 6.2, 5.4, 4, 4.5, by, 0, a.c); k.tbox(5.2, 4.6, 4.2, 3.8, 4, 4.8, by + 4, 0, a.c); glassBand(k, 4.2, 3.8, 4.8, by + 7.2, 0.8);
  k.tbox(3.6, 3.2, 2.4, 2.2, 4, 5, by + 8, 0, a.c); k.box(1, 1, 6.4, 5, by + 12, 0, a.trim); k.beam([5, by + 12, 0], [5, by + 20, 0], 0.4, a.trim); radar(k, 5, by + 16, 3, 3);
  funnel(k, -2.4, y(-2.4), 2.1, 7, a.c, 0.1, 1.3);
  for (const z of [-1.4, 1.4]) k.beam([-8, y(-8), z], [-8.6, y(-8) + 14, 0], 0.45, a.trim); k.beam([-8, y(-8), 0], [-8.6, y(-8) + 14, 0], 0.45, a.trim); k.beam([-8.6, y(-8) + 11, -2.6], [-8.6, y(-8) + 11, 2.6], 0.3, a.trim);
  for (const s of [-1, 1]) for (const x of [0.5, -5.5]) tur(k, x, y(x), { z: s * 3.8, w: 2.4, d: 2.2, h: 1.3, c: a.c, n: 2, len: 3.6, bore: 0.35, gap: 0.6 });
  ensign(k, -L / 2 + 0.8, y(-L / 2 + 0.8), 5, 3.6);
};
S.corvette = k => { // an escort corvette: high whaleback bow, a shielded gun forward, the hedgehog behind it, one fat funnel, a pom-pom aft
  const a = AGE[3], c = '#a7b0b2', L = 34, h = hull(k, { L, B: 7.6, H: 3.2, c, lo: a.lo, deck: a.deck, sheerB: 2.6, bowK: 0.34, rake: 2.6, sternW: 0.7, rail: 0.5 });
  const y = x => h.top(x);
  tur(k, 12, y(12), { w: 2.2, d: 2.0, h: 1.7, c, len: 3.8, bore: 0.45, shape: 'open' });
  k.box(2.4, 0.8, 2.2, 8.6, y(8.6), 0, a.metal); for (let i = 0; i < 6; i++) k.beam([7.8 + (i % 3) * 0.8, y(8.6) + 0.8, -0.6 + Math.floor(i / 3) * 1.2], [8.4 + (i % 3) * 0.8, y(8.6) + 2, -0.6 + Math.floor(i / 3) * 1.2], 0.22, '#3d4245');
  k.box(5, 3, 5, 4, y(4), 0, c); glassBand(k, 4.6, 4.6, 4.2, y(4) + 2.2, 0.7); k.box(6, 0.3, 6.6, 4, y(4) + 3, 0, a.trim);
  mast(k, 6.2, y(4) + 3, 9, a.trim, 0.3); k.cyl(0.9, 0.9, 0.9, 6.2, y(4) + 9.4, 0, a.trim, 8);
  funnel(k, -1.2, y(-1.2), 1.5, 5, c, 0.06, 1.15);
  tur(k, -10, y(-10), { w: 2.0, d: 2.0, h: 1.2, c, len: 2.8, bore: 0.35, el: 0.5, shape: 'open', n: 2, gap: 0.5 });
  for (let i = 0; i < 4; i++) k.cyl(0.4, 0.4, 0.8, -15.5 + i * 0.9, y(-15.5), 0, '#3d4245', 7);
  ensign(k, -L / 2 + 0.8, y(-L / 2 + 0.8), 4, 3);
};
// ---- Age 4: Modern
S.factorytrawler = k => { // a stern trawler: white superstructure forward, a gantry and ramp aft, containers on deck
  const L = 32, h = hull(k, { L, B: 8.4, H: 3.6, c: '#2d4a66', lo: '#7a3a30', deck: '#6b6f70', sheerB: 1.6, rake: 2, sternW: 0.92, over: 0.4, rail: 0.4 });
  const y = h.top(7);
  k.box(8, 5, 7.4, 7, y, 0, '#e8e6df'); glassBand(k, 8, 7.4, 7, y + 3.6, 0.9); k.box(1, 0.3, 9.4, 10.6, y + 4.4, 0, '#e8e6df');
  k.box(2, 3, 2.4, 2.6, y + 1, 0, '#e8e6df'); k.box(2.1, 0.5, 2.5, 2.6, y + 3.6, 0, '#ffffff', T);
  mast(k, 7.6, y + 5, 5, '#e8e6df', 0.25); radar(k, 7.6, y + 10, 3.4, 2);
  const sx = -L / 2 + 1.6, sy = h.top(sx);
  for (const s of [-1, 1]) k.beam([sx, sy, s * 3.6], [sx + 1.2, sy + 8, s * 2.6], 0.7, '#e07a2e'); k.beam([sx + 1.2, sy + 8, -2.8], [sx + 1.2, sy + 8, 2.8], 0.7, '#e07a2e');
  k.box(0.4, 2.2, 3.6, -L / 2 - 0.1, 0.8, 0, '#1b1d1f');
  k.box(3.4, 2.6, 2.6, -4, h.top(-4), -1.6, P.rust); k.box(3.4, 2.6, 2.6, -7.6, h.top(-7.6), 1.6, '#2f6d8a'); k.box(3.4, 2.6, 2.6, -4, h.top(-4) + 2.6, -1.6, '#8e8a3a');
  k.beam([0, h.top(0), 3.2], [-3, h.top(0) + 6, 2.2], 0.5, '#e07a2e'); k.beam([-3, h.top(0) + 6, 2.2], [-6, h.top(0) + 4, 1], 0.4, '#e07a2e');
  ensign(k, -L / 2 + 1.2, sy + 8.4, 3, 2.6);
};
S.huntersub = k => { // a hunter-killer submarine: a dark teardrop hull awash, its sail with diving planes and a team band
  const c = '#26292c';
  k.beam([-16, -1.3, 0], [15, -1.3, 0], 4.8, c, ME, 12); k.ball(2.4, 15, -1.3, 0, c, 1, ME); k.cone(2.4, 6, -16, -1.3, 0, c, 12, ME, { rz: PI / 2 });
  k.tbox(5.6, 1.7, 4.6, 1.3, 4.4, 6, 0.6, 0, c); k.box(1.8, 0.25, 6.4, 6.4, 3.2, 0, c); k.box(4.8, 0.6, 1.45, 6, 4.0, 0, '#ffffff', T);
  for (const [x, hh] of [[6.8, 2.4], [5.6, 1.6], [4.8, 2.0]]) k.beam([x, 5, 0], [x, 5 + hh, 0], 0.28, '#3a3d40');
  k.box(2.6, 3.2, 0.3, -21, -0.8, 0, c); k.box(2.2, 0.3, 4.4, -20.4, -1.3, 0, c);
};
S.missilefrigate = k => { // a missile frigate: a stealthy deckhouse and mast, a gun and missile cells forward, CIWS on the hangar, a helipad aft
  const a = AGE[4], L = 42, h = hull(k, { L, B: 7.4, H: 3.4, c: a.c, lo: a.lo, deck: a.deck, sheerB: 1.0, bowK: 0.4, bowP: 0.95, rake: 4, sternW: 0.75, over: 0.4 });
  const y = x => h.top(x), dy = y(-1);
  tur(k, 15, y(15), { w: 3.2, d: 2.8, h: 1.6, c: a.c, len: 4.4, bore: 0.45, shape: 'stealth', band: true });
  vls(k, 10.6, y(10.6), 4, 2);
  k.tbox(16, 6.8, 13, 5.2, 4.6, -1, dy, 0, a.c); k.tbox(7, 5, 5, 3.6, 3.4, 3, dy + 4.6, 0, a.c); glassBand(k, 5.6, 4.0, 3.4, dy + 6.4, 0.8);
  k.pyr(3.6, 6, 3.6, 2.4, dy + 8, 0, a.c); radar(k, 2.4, dy + 13.6, 4.6, 2);
  for (const s of [-1, 1]) for (const zz of [0.9, 2.0]) k.box(4.6, 0.9, 0.9, -3.4, dy + 4.6, s * zz * 0.8, a.metal, 0, { rz: -0.18 });
  tur(k, -7.6, dy + 4.6, { w: 1.6, d: 1.6, h: 1.8, c: '#e9ebea', len: 2.2, bore: 0.35, shape: 'round', extra: (k, x, yy) => k.dome(0.8, 0.9, x, yy + 1.8, 0, '#f4f4f2', 8) });
  k.box(10, 0.15, 6.4, -15, y(-15), 0, '#4d5458'); k.torus(2.3, 0.14, -15, y(-15) + 0.18, 0, '#e8e4d8', 14);
  ensign(k, -L / 2 + 0.6, y(-L / 2 + 0.6), 3.4, 2.8);
};
S.arsenalship = k => { // an arsenal ship: a long low hull covered in missile cells, a big gun forward, a small bridge aft
  const a = AGE[4], L = 50, h = hull(k, { L, B: 10, H: 3.0, c: a.c, lo: a.lo, deck: a.deck, sheerB: 1.2, bowK: 0.36, rake: 4, sternW: 0.8 });
  const y = x => h.top(x);
  tur(k, 18.5, y(18.5), { w: 4.2, d: 3.6, h: 2, c: a.c, len: 7.5, bore: 0.7, shape: 'stealth', band: true });
  k.box(30, 1.2, 8.2, -1, y(-1), 0, '#8b9397');
  for (let i = 0; i < 12; i++) for (let j = 0; j < 4; j++) k.box(1.9, 0.18, 1.6, -15 + i * 2.4, y(-1) + 1.2, -2.7 + j * 1.8, '#4a5156');
  const by = y(-19.5); k.tbox(6.4, 7, 5, 5.4, 5, -19.5, by, 0, a.c); glassBand(k, 5.2, 5.6, -19.2, by + 3.6, 0.8); k.pyr(3.2, 5, 3.2, -19.5, by + 5, 0, a.c); radar(k, -19.5, by + 9.6, 4, 2);
  tur(k, -15.4, y(-15.4) + 1.2, { w: 1.8, d: 1.8, h: 1.2, c: a.c, len: 2.8, bore: 0.35, shape: 'stealth' });
  ensign(k, -L / 2 + 0.6, y(-L / 2 + 0.6), 3.4, 2.8);
};
S.cmdcruiser = k => { // a command cruiser: deckhouses fore and aft with flat radar faces, guns at both ends, cells, a lattice mast
  const a = AGE[4], L = 48, h = hull(k, { L, B: 9, H: 3.6, c: a.c, lo: a.lo, deck: a.deck, sheerB: 1.6, bowK: 0.36, rake: 3.6 });
  const y = x => h.top(x), g = { w: 3.2, d: 2.8, h: 1.6, c: a.c, len: 4.4, bore: 0.45, shape: 'stealth', band: true };
  tur(k, 18, y(18), g); tur(k, -19.5, y(-19.5), g); vls(k, 13.4, y(13.4), 4, 3); vls(k, -14.6, y(-14.6), 4, 3);
  const fy = y(5);
  k.tbox(11, 7.4, 9.4, 6.4, 5.4, 5, fy, 0, a.c); k.tbox(7, 5.4, 5.6, 4.4, 2.6, 6, fy + 5.4, 0, a.c); glassBand(k, 5.6, 4.4, 6, fy + 6.6, 0.7);
  for (const s of [-1, 1]) k.box(2.8, 2.8, 0.3, 6.6, fy + 1.8, s * 3.45, '#5e6670', 0, { rx: s * -0.12 });
  k.box(0.3, 2.8, 2.8, 10.3, fy + 1.8, 0, '#5e6670', 0, { rz: -0.12 });
  for (const z of [-1.2, 1.2]) k.beam([3, fy + 5.4, z], [2.4, fy + 14, 0], 0.4, a.trim); k.beam([3.6, fy + 5.4, 0], [2.4, fy + 14, 0], 0.4, a.trim); radar(k, 2.4, fy + 14, 4.4, 2);
  for (const x of [-2.4, -6.4]) k.tbox(2.6, 3.6, 2.2, 3.2, 4.6, x, y(x), 0, a.c);
  const ay = y(-9.6); k.tbox(7, 6.4, 6, 5.6, 4.6, -9.6, ay, 0, a.c); for (const s of [-1, 1]) k.box(2.6, 2.6, 0.3, -10.2, ay + 1.6, s * 3.0, '#5e6670', 0, { rx: s * -0.12 }); k.box(0.3, 2.6, 2.6, -13.2, ay + 1.6, 0, '#5e6670', 0, { rz: 0.12 });
  ensign(k, -L / 2 + 0.6, y(-L / 2 + 0.6), 3.4, 2.8);
};
// ---- Age 5: Techgothic
S.tithetrawler = k => { // a tithe trawler: a black hull, a little chapel with a spire, braziers, an iron gallows and chain net, a skull at the stem
  const a = AGE[5], L = 30, h = hull(k, { L, B: 8, H: 3.4, c: a.c, lo: a.lo, deck: a.deck, sheerB: 2.2, sheerS: 0.8, rail: 0.6, band: { y: 1.8, h: 0.4, c: P.brass, f: ME } });
  const y = h.top(-4);
  k.box(7, 4, 5.4, -4, y, 0, P.dark); k.gable(7.8, 3, 6.2, -4, y + 4, 0, P.slateD); for (const s of [-1, 1]) for (const x of [-6, -2]) k.box(0.9, 2, 0.3, x, y + 1.2, s * 2.75, P.ember, G);
  spire(k, -7.6, y + 4, 0, 1.6, 4);
  brazier(k, 9, h.top(9), 1.6); brazier(k, -12, h.top(-12), -1.6); skull(k, L / 2 + 0.3, h.top(L / 2) - 0.8, 0, 1.3);
  k.beam([4, h.top(4), 3], [5, h.top(4) + 6, 4.2], 0.5, P.ironD); k.beam([5, h.top(4) + 6, 4.2], [2, h.top(4) + 5, 4.6], 0.4, P.ironD);
  k.box(5, 0.8, 2, 1, h.top(1), 2.2, '#3d3f3a'); k.box(2.4, 1.2, 1.6, 5, h.top(5), -1.8, P.gold, ME);
  banner(k, -0.4, y + 3.6, 2.7, 3, 1.8, 1); banner(k, -0.4, y + 3.6, -2.7, 3, 1.8, -1);
};
S.leviathan = k => { // the leviathan reliquary: a black hull ribbed with bone, its sail a spired shrine with ember slits, a skull ram
  const c = '#2c2a2a';
  k.beam([-17, -1.4, 0], [16, -1.4, 0], 5.6, c, ME, 12); k.ball(2.8, 16, -1.4, 0, c, 1, ME); k.cone(2.8, 6, -17, -1.4, 0, c, 12, ME, { rz: PI / 2 });
  for (let i = 0; i < 8; i++) { const x = -13 + i * 3.6; k.beam([x, 0.4, -2.4], [x + 0.6, 1.8, 0], 0.5, P.bone); k.beam([x + 0.6, 1.8, 0], [x, 0.4, 2.4], 0.5, P.bone); }
  for (const s of [-1, 1]) k.box(26, 0.3, 0.2, -1, 0.15, s * 2.65, P.ember, G);
  k.tbox(6, 2.6, 4.6, 2.0, 5, 3.4, 0.8, 0, P.dark); k.box(4.8, 0.6, 2.2, 3.5, 4.2, 0, '#ffffff', T);
  for (const s of [-1, 1]) k.box(0.6, 2.2, 0.2, 4.6, 1.6, s * 1.15, P.ember, G);
  k.pyr(4.4, 4, 2.0, 3.4, 5.8, 0, P.slateD); k.cone(0.3, 2.4, 3.4, 9.8, 0, P.gold, 5, ME);
  skull(k, 18.4, -0.6, 0, 2.2); for (let i = 0; i < 3; i++) k.cone(0.4, 2.2, -8 - i * 3, 1.2, 0, P.bone, 4, 0, { rz: 0.5 });
};
S.psalterfrigate = k => { // a psalter frigate: a gunmetal hull with brass, a chapel of spires amidships, lance turrets fore and aft, a halo flak mount
  const a = AGE[5], L = 44, h = hull(k, { L, B: 8, H: 3.8, c: a.c, lo: a.lo, deck: a.deck, sheerB: 1.8, sheerS: 1, bowK: 0.36, rake: 3, band: { y: 2.2, h: 0.4, c: P.brass, f: ME }, rail: 0.5, railC: P.darkL });
  const y = x => h.top(x), l = { w: 3.4, d: 3, h: 1.8, c: P.darkL, len: 6, bore: 0.6, bc: P.brass, tip: P.ember, band: true };
  tur(k, 15.4, y(15.4), l); tur(k, -16, y(-16), l);
  const cy = y(1);
  k.box(12, 5, 5.6, 1, cy, 0, P.dark); k.gable(12.8, 3.4, 6.4, 1, cy + 5, 0, P.slateD);
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const x = -3.4 + i * 3; k.box(0.9, 2.4, 0.3, x, cy + 1.4, s * 2.85, P.ember, G); k.tbox(0.9, 1.4, 0.6, 0.9, 5.8, x - 1.4, cy, s * 3.2, P.darkL); }
  spire(k, 5.6, cy + 5, 0, 1.6, 4); spire(k, -3.6, cy + 5, 0, 1.6, 3); spire(k, 1, cy + 6.6, 0, 2, 5.6);
  tur(k, 9, y(9), { w: 1.8, d: 1.8, h: 1, c: P.darkL, len: 2.6, bore: 0.35, el: 0.7, extra: (k, x, yy) => k.torus(1.4, 0.18, x, yy + 3.4, 0, P.cyan, 12, G) });
  banner(k, -1, cy + 4.6, 3.0, 3.4, 2, 1); banner(k, -1, cy + 4.6, -3.0, 3.4, 2, -1);
  skull(k, L / 2 + 0.2, y(L / 2) - 1, 0, 1.4);
};
S.monitor = k => { // the cathedral monitor: a wide low hull, one vast gothic turret of choir guns, a cathedral aft with organ-pipe stacks
  const a = AGE[5], L = 54, h = hull(k, { L, B: 16, H: 2.6, c: a.c, lo: a.lo, deck: a.deck, bowK: 0.22, bowP: 0.6, sternW: 0.9, rake: 3, over: 1.5, flat: true, band: { y: 1.3, h: 0.4, c: P.brass, f: ME } });
  const y = x => h.top(x);
  tur(k, 11, y(11), { w: 13, h: 5.2, c: P.dark, n: 2, len: 16, bore: 2.0, gap: 4.4, shape: 'round', bc: P.darkL, tip: P.ember, extra: (k, x, yy) => {
    for (let i = 0; i < 12; i++) { const an = i / 12 * PI * 2; k.box(1.4, 1.2, 1.4, x + Math.cos(an) * 6, yy + 5.2, Math.sin(an) * 6, P.darkL, 0, { ry: -an }); }
    k.box(6, 0.5, 6, x - 1, yy + 5.2, 0, '#ffffff', T); for (const s of [-1, 1]) { skull(k, x + 6.4, yy + 2.6, s * 2.2, 1.3); k.cone(0.7, 3, x - 2, yy + 5.2, s * 4.4, P.darkL, 4); }
  } });
  const cy = y(-10);
  k.box(14, 7, 9, -10, cy, 0, P.dark); k.gable(15, 4.6, 10, -10, cy + 7, 0, P.slateD);
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const x = -15 + i * 3.4; k.box(1.0, 3.4, 0.3, x, cy + 2, s * 4.65, P.ember, G); }
  k.torus(1.8, 0.35, -2.9, cy + 4.6, 0, P.ember, 12, G, { rz: PI / 2 });
  spire(k, -10, cy + 9, 0, 2.6, 7); spire(k, -5, cy + 7, -3.4, 1.4, 3); spire(k, -5, cy + 7, 3.4, 1.4, 3);
  for (let i = 0; i < 5; i++) k.cyl(0.7, 0.7, 6 + (i % 3) * 2.4, -19, cy, -3.2 + i * 1.6, P.brass, 8, ME);
  for (const s of [-1, 1]) tur(k, -1, y(-1), { z: s * 6, w: 2, d: 2, h: 1.2, c: P.darkL, len: 3.4, bore: 0.4, bc: P.brass, tip: P.ember });
  banner(k, -2.8, cy + 6.6, 4.6, 4, 2.2, 1); banner(k, -2.8, cy + 6.6, -4.6, 4, 2.2, -1);
};
S.sanctumbarque = k => { // the sanctum barque: three iron masts with dark sails banded in ember, a reliquary aft, brass lance tubes along her sides
  const a = AGE[5], L = 46, h = hull(k, { L, B: 9, H: 3.8, c: a.c, lo: a.lo, deck: a.deck, sheerB: 2, sheerS: 2.6, rail: 0.6, railC: P.darkL, band: { y: 2, h: 0.4, c: P.brass, f: ME } });
  const y = x => h.top(x);
  for (const [x, hh, w] of [[12, 22, 11], [2, 26, 13], [-9, 19, 10]]) {
    mast(k, x, y(x), hh, P.iron, 0.45); sail(k, x, y(x) + 4, w, 7, '#3d302b', 0, true, P.ember, G); sail(k, x, y(x) + 11.6, w * 0.78, 5.4, '#3d302b', 0, false); pennant(k, x, y(x) + hh, 5);
  }
  const ry = y(-16); k.box(8, 4, 8, -16, ry, 0, P.dark); k.gable(8.6, 3, 8.6, -16, ry + 4, 0, P.slateD); k.torus(1.4, 0.3, -20.1, ry + 2.2, 0, P.ember, 10, G, { rz: PI / 2 }); spire(k, -16, ry + 6, 0, 1.4, 3);
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) k.beam([-6 + i * 3.2, y(0) - 1, s * 4.3], [-6 + i * 3.2, y(0) - 1, s * 5.6], 0.6, P.brass, ME, 6);
  tur(k, 17.5, y(17.5), { w: 2.6, d: 2.4, h: 1.4, c: P.darkL, len: 4.4, bore: 0.5, bc: P.brass, tip: P.ember });
  for (let i = 0; i < 3; i++) k.box(1.4, 1, 1.4, -20 + i * 1.6, y(-20), 2.6, P.bone);
  skull(k, L / 2 + 0.6, y(L / 2) - 0.6, 0, 1.5); brazier(k, 19, y(19), 2); brazier(k, 19, y(19), -2);
};

// ---- the carriers (Ages 3-5): a flight deck over the hull, an island on the starboard edge, part of the air wing parked aft
// a parked aircraft (s: size, c: paint): fuselage, wings folded up or spread, tailplane and fin; heli: a rotor cross instead
function parked(k, x, y, z, s, c, a = 0, heli = false) {
  k.push().at(x, y, z).rot(0, a, 0);
  k.box(4.4 * s, 0.75 * s, 0.85 * s, 0, 0.15 * s, 0, c);
  k.box(0.5 * s, 0.45 * s, 0.6 * s, 1.5 * s, 0.9 * s, 0, P.glass);
  if (heli) { k.box(6.4 * s, 0.1, 0.35 * s, 0.2 * s, 1.35 * s, 0, P.dark); k.box(0.35 * s, 0.1, 6.4 * s, 0.2 * s, 1.35 * s, 0, P.dark); k.box(2.6 * s, 0.3 * s, 0.3 * s, -2.8 * s, 0.6 * s, 0, c); }
  else { k.box(1.1 * s, 0.14 * s, 4.8 * s, 0.4 * s, 0.4 * s, 0, c); k.box(0.7 * s, 0.12 * s, 1.9 * s, -1.9 * s, 0.5 * s, 0, c); k.box(0.7 * s, 1.0 * s, 0.14 * s, -1.9 * s, 0.6 * s, 0, c); }
  k.pop();
}
// the flight deck: a slab over the hull from stern to near the bow (overhanging it a little), its lines painted on
function flightDeck(k, x0, x1, w, y, c, line, h = 0.8) {
  const L = x1 - x0, cx = (x0 + x1) / 2;
  k.box(L, h, w, cx, y, 0, c);
  for (let x = x0 + 2; x < x1 - 2; x += 4) k.box(2, 0.06, 0.35, x + 1, y + h, 0, line); // the centre line, dashed
  k.box(0.4, 0.06, w * 0.8, x1 - 3, y + h, 0, line); k.box(0.4, 0.06, w * 0.8, x0 + 3, y + h, 0, line);
  k.box(L, 0.3, 0.4, cx, y + h - 0.3, w / 2 - 0.2, '#ffffff', T); // the team's edge on the deck
  return y + h;
}
S.fleetcarrier = k => { // a fleet carrier: a wooden flight deck over a grey hull, the island with its funnel and mast, flak tubs, fighters parked aft
  const a = AGE[3], L = 60, h = hull(k, { L, B: 10, H: 4.2, c: a.c, lo: a.lo, deck: a.deck, sheerB: 1.2, bowK: 0.3, bowP: 0.9, rake: 3.4, sternW: 0.75, over: 0.8 });
  const dy = flightDeck(k, -L / 2 + 1, L / 2 - 4, 13, h.top(0) + 1.6, '#8a7d62', '#f2efe4');
  for (const x of [-20, -8, 4, 16]) for (const s2 of [-1, 1]) k.box(1.2, 1.6, 1.2, x, h.top(x), s2 * 4.6, a.metal); // the deck's pillars
  const ix = 4, iz = 5.4; k.box(9, 3.6, 2.6, ix, dy, iz, a.c); k.box(6, 2.2, 2.4, ix + 1, dy + 3.6, iz, a.c); glassBand(k, 6, 2.4, ix + 1, dy + 4.6, 0.7);
  funnel(k, ix - 3, dy + 3.6, 1.2, 3.4, a.c, 0.05, 1.3); mast(k, ix + 2, dy + 5.8, 7, a.trim, 0.3); radar(k, ix + 2, dy + 12.2, 2.4, 3);
  k.box(6.4, 0.5, 2.8, ix + 1, dy + 5.8, iz, '#ffffff', T);
  for (const [x, z] of [[22, -5.4], [-22, -5.4], [-12, 5.6], [18, 5.6]]) tur(k, x, dy - 1.2, { z, w: 1.6, d: 1.6, h: 1.0, c: a.c, n: 2, len: 2.8, bore: 0.25, gap: 0.5, el: 0.6, shape: 'open' });
  for (let i = 0; i < 4; i++) parked(k, -22 + (i >> 1) * 6, dy, -3 + (i & 1) * 4.4, 0.9, '#5d6a5a', 0);
  ensign(k, -L / 2 + 0.4, dy, 4, 3);
};
S.supercarrier = k => { // a supercarrier: a dark angled deck, the island aft with flat radar faces, jets and helicopters parked on the deck edge
  const a = AGE[4], L = 66, h = hull(k, { L, B: 11, H: 4.4, c: a.c, lo: a.lo, deck: a.deck, sheerB: 1.0, bowK: 0.28, bowP: 0.85, rake: 3, sternW: 0.85, over: 0.6 });
  const dy = flightDeck(k, -L / 2 + 0.5, L / 2 - 3, 15, h.top(0) + 1.4, '#4b5054', '#e8e6da');
  k.push().at(-6, dy - 0.8, -3.4).rot(0, 0.16, 0); k.box(30, 0.8, 7, 0, 0, 0, '#4b5054'); k.box(28, 0.06, 0.35, 0, 0.8, 0, '#e8c84a'); k.pop(); // the angled landing deck
  for (let i = 0; i < 2; i++) k.box(14, 0.06, 0.3, 18, dy, -2 + i * 3, '#9aa0a3'); // the catapult tracks
  const ix = -8, iz = 6.2; k.box(9, 4, 2.8, ix, dy, iz, a.c); k.box(6.4, 3, 2.6, ix + 0.6, dy + 4, iz, a.c); glassBand(k, 6.4, 2.6, ix + 0.6, dy + 5.6, 0.8);
  for (const s2 of [-1, 1]) k.box(0.2, 1.6, 1.6, ix + 0.6 + s2 * 3.3, dy + 4.6, iz, P.panelD);
  mast(k, ix, dy + 7, 6, a.trim, 0.3); radar(k, ix, dy + 12.6, 3, 3); k.box(6.8, 0.5, 2.8, ix + 0.6, dy + 7, iz, '#ffffff', T);
  for (const [x, z] of [[28, -6.4], [-28, 6.4], [-26, -6.6]]) tur(k, x, dy - 1.0, { z, w: 1.4, d: 1.4, h: 1.2, c: a.c, len: 2.0, bore: 0.3, shape: 'stealth' });
  vls(k, 26, dy - 1.0, 2, 2, 0.9);
  for (let i = 0; i < 3; i++) parked(k, 6 + i * 5.4, dy, 5.6, 1.0, '#8d969b', -0.6);
  for (let i = 0; i < 2; i++) parked(k, -24 + i * 7, dy, -3.4, 1.0, '#5f6a5a', 0.2, true);
  ensign(k, -L / 2 + 0.4, dy, 3.6, 2.8);
};
S.basilicacarrier = k => { // the basilica carrier: a black nave of a hull under a gunmetal flight deck, the island a cathedral tower of spires, cherubs on the deck
  const a = AGE[5], L = 70, h = hull(k, { L, B: 12, H: 4.6, c: a.c, lo: a.lo, deck: a.deck, sheerB: 1.6, sheerS: 1.2, bowK: 0.3, rake: 4, sternW: 0.8, band: { y: 2.2, h: 0.4, c: P.brass, f: ME } });
  const dy = flightDeck(k, -L / 2 + 1, L / 2 - 5, 16, h.top(0) + 1.8, '#3b3634', P.ember);
  for (const x of [-24, -12, 0, 12, 24]) for (const s2 of [-1, 1]) { k.box(1.4, 1.8, 1.4, x, h.top(x), s2 * 5.2, P.darkL); k.box(1.8, 0.5, 1.8, x, h.top(x) + 1.3, s2 * 5.2, P.brass, ME); } // buttresses under the deck
  const ix = -4, iz = 6.4; k.box(10, 5, 3, ix, dy, iz, P.dark); k.gable(10.4, 2.4, 3.4, ix, dy + 5, iz, P.slateD);
  spire(k, ix - 3.2, dy + 5, iz, 1.6, 7); spire(k, ix + 3.4, dy + 5, iz, 1.2, 4.6);
  k.torus(1.0, 0.22, ix + 5.1, dy + 3, iz, P.ember, 10, G, { rz: PI / 2 }); banner(k, ix - 1, dy + 4.6, iz + 1.6, 3.6, 1.8, 1);
  for (const [x, z] of [[26, -7], [-26, -7], [-20, 7]]) tur(k, x, dy - 1.2, { z, w: 1.8, d: 1.8, h: 1.2, c: P.darkL, len: 3, bore: 0.35, bc: P.brass, tip: P.ember });
  for (let i = 0; i < 3; i++) parked(k, 8 + i * 6, dy, 5.6, 1.05, '#5a5550', -0.5);
  for (const x of [-30, 22]) { brazier(k, x, dy, -6.6); }
  skull(k, L / 2 + 0.8, h.top(L / 2) - 0.6, 0, 1.6);
  ensign(k, -L / 2 + 0.6, dy, 4, 3.2);
};

// ---------------------------------------------------------------- shore buildings
// The quay runs from the back of the build tile to the water's edge (model z 30), its sea wall dropping into the water; a pier
// runs on out over the water, and a line's ship lies moored across its end. Width about 46 (the shore tiles are 52 apart).
const QUAY = { deck: [P.plank, P.stoneL, P.concrete, P.concreteL, P.darkD], wall: [P.timberD, P.stone, P.concreteD, P.concreteD, P.dark] };
const Z1 = 30; // the quay's edge, model z
function shore(k, A, o = {}) {
  const deck = QUAY.deck[A - 1], wall = QUAY.wall[A - 1], z0 = -16, w = o.w || 46;
  k.box(w, 1.2, Z1 - z0, 0, 0, (z0 + Z1) / 2, deck);
  k.box(w, 9, 1.6, 0, -7.8, Z1, wall);
  for (const s of [-1, 1]) k.box(1.6, 9, Z1 - z0 - 6, s * w / 2, -7.8, (z0 + Z1 + 6) / 2, wall);
  if (A === 1) for (let x = -w / 2 + 1.5; x < w / 2; x += 3.2) k.cyl(0.7, 0.7, 10, x, -8.4, Z1 + 0.9, P.timberD, 6);
  else k.box(w + 0.6, 0.5, 2.2, 0, 1.2, Z1 - 0.2, A === 2 ? P.stone : A === 5 ? P.darkL : P.concreteD);
  if (A >= 3) for (let x = -w / 2 + 4; x < w / 2; x += 9) k.cyl(0.55, 0.45, 1.0, x, 1.2, Z1 - 0.8, A === 5 ? P.brass : '#3d4245', 7, ME);
  if (o.pier === false) return;
  const px = o.px != null ? o.px : -15, pl = o.pl || 34, pw = o.pw || 6, pc = A <= 2 ? P.plank : wall;
  k.box(pw, 1.0, pl, px, 0.4, Z1 + pl / 2, pc);
  for (let z = Z1 + 4; z <= Z1 + pl; z += 6) for (const s of [-1, 1]) k.cyl(0.55, 0.55, 9, px + s * (pw / 2 - 0.4), -8.2, z, A <= 2 ? P.timberD : wall, 6);
  for (let z = Z1 + 8; z <= Z1 + pl - 2; z += 10) for (const s of [-1, 1]) k.cyl(0.4, 0.35, 0.9, px + s * (pw / 2 - 0.5), 1.4, z, A <= 2 ? P.timberD : '#3d4245', 6);
}
// the line's ship lying across the pier's end
function moor(k, unit, x = 2, z = Z1 + 40, sc = 0.6) { const fn = SHIPS[unit]; if (!fn) return; k.push().at(x, -1.2, z).sc(sc); fn(k, {}); k.pop(); }
const yard = (k, s, x, z, w, d, h, o) => { k.push().at(x, 1.2, z); hall(k, s, w, d, h, o || {}); k.pop(); };
function crane(k, x, z, h, jib, c = P.timber, A = 1) { // a jib crane on the quay, its arm out over the water
  if (A <= 2) { k.beam([x - 2, 1.2, z], [x, h, z + 1], 0.8, c); k.beam([x + 2, 1.2, z], [x, h, z + 1], 0.8, c); k.beam([x, 1.2, z - 3], [x, h, z + 1], 0.7, c); k.beam([x, h, z + 1], [x, h - 3, z + jib], 0.6, c); k.beam([x, h - 3, z + jib], [x, h - 9, z + jib], 0.15, P.rope); return; }
  k.box(2.4, h - 1.2, 2.4, x, 1.2, z, c); for (let y = 4; y < h; y += 3) k.box(2.6, 0.3, 2.6, x, y, z, shade(c, 0.8));
  k.box(2.0, 1.2, jib + 8, x, h, z + jib / 2 - 3, c); k.box(3.4, 2.6, 3.4, x, h - 0.6, z - 4, shade(c, 0.85)); k.beam([x, h, z + jib], [x, h - 8, z + jib], 0.15, '#333');
}
function slipway(k, A, x, z0, z1, w) { // a ramp running down into the water
  const c = A === 1 ? P.plank : A === 2 ? P.stone : A === 5 ? P.darkD : P.concreteD, L = z1 - z0, dr = 9;
  k.push().at(x, 1.2, z0).rot(Math.atan2(dr, L), 0, 0); k.box(w, 0.8, Math.hypot(L, dr), 0, -0.8, Math.hypot(L, dr) / 2, c); for (const s of [-1, 1]) k.box(0.6, 1.4, Math.hypot(L, dr), s * w / 2, -0.8, Math.hypot(L, dr) / 2, shade(c, 0.8)); k.pop();
}
function ribs(k, x, y, z, n, L, w, c = P.timber) { // a hull under construction on the slip: keel, stem, ribs
  k.beam([x, y, z - L / 2], [x, y, z + L / 2], 0.8, c);
  for (let i = 0; i < n; i++) { const zz = z - L / 2 + 2 + i * (L - 4) / (n - 1), ww = w * Math.sin(PI * (0.15 + 0.7 * i / (n - 1))); for (const s of [-1, 1]) { k.beam([x, y, zz], [x + s * ww, y + 1.6, zz], 0.45, c); k.beam([x + s * ww, y + 1.6, zz], [x + s * ww * 1.1, y + 4.4, zz], 0.45, c); } }
}
function piles(k, x, z, n, c) { for (let i = 0; i < n; i++) k.box(10 - i * 1.4, 1.2, 2.6, x, 1.2 + i * 1.2, z, c, 0, { ry: i * 0.1 }); }
function barrels(k, x, z, n = 3, c = P.timber) { for (let i = 0; i < n; i++) k.cyl(0.9, 0.9, 2.2, x + (i % 3) * 2, 1.2, z + Math.floor(i / 3) * 2, c, 7); }
function crates(k, x, z, n = 3, c = P.plank) { for (let i = 0; i < n; i++) k.box(2.4, 2.4, 2.4, x + (i % 2) * 2.6, 1.2 + Math.floor(i / 2) * 2.4, z + (i % 3) * 0.5, c); }
function racks(k, x, z) { for (let i = 0; i < 2; i++) { const zz = z + i * 5; for (const s of [-1, 1]) k.beam([x + s * 5, 1.2, zz], [x + s * 5, 6, zz], 0.4, P.timber); k.beam([x - 5, 6, zz], [x + 5, 6, zz], 0.3, P.timber); for (let j = 0; j < 7; j++) k.box(0.5, 2, 0.3, x - 4 + j * 1.3, 3.8, zz, j % 2 ? '#a7b3b5' : '#c2b48e'); } }
function containers(k, x, z, n) { const C = ['#b9502e', '#2f6d8a', '#8e8a3a', '#7a7f84']; for (let i = 0; i < n; i++) k.box(9, 3, 3.6, x, 1.2 + Math.floor(i / 3) * 3, z + (i % 3) * 3.8, C[i % 4]); }
function gothicGate(k, x, z, w, h) { // a pointed arch of black stone, skulls along it, ember light inside
  for (const s of [-1, 1]) { k.box(3, h, 3, x + s * (w / 2 + 1.5), 1.2, z, P.dark); k.cone(1.4, 4, x + s * (w / 2 + 1.5), 1.2 + h, z, P.darkL, 4); skull(k, x + s * (w / 2 + 1.5), 1.2 + h * 0.6, z + 1.7, 1.2); }
  k.box(w + 6, 2.4, 3, x, 1.2 + h, z, P.dark); k.pyr(w + 6, 4, 3, x, 3.6 + h, z, P.dark); k.box(w, h, 0.4, x, 1.2, z - 0.8, '#3a1812'); k.box(w * 0.6, h * 0.5, 0.3, x, 1.2, z - 0.6, P.ember, G);
}

// one per sea building key: what stands on the quay (the shore, the pier and the moored ship come from seaBuildingGeometry)
const SB = {
  // ---- fishing
  wharf(k, s) { yard(k, s, 9, -6, 16, 10, 6, { roof: 'thatch' }); racks(k, -6, 2); barrels(k, 8, 12, 4); k.box(5, 0.3, 3.4, -15, 1.4, 20, '#4a5a52'); flag(k, 20, 1.2, 22, 12, 5); },
  whalestation(k, s) { yard(k, s, 10, -6, 16, 11, 7); k.box(7, 3.6, 6, -8, 1.2, 0, P.brick); for (const z of [-1.5, 1.5]) k.cyl(1.4, 1.2, 1.2, -8, 4.8, z, P.ironD, 8, ME); k.cyl(0.9, 0.9, 10, -10.6, 1.2, 2.4, P.brickD, 8); for (const s2 of [-1, 1]) k.beam([-15 + s2 * 4, 1.4, Z1 - 3], [-15, 13, Z1 - 3], 1.0, P.bone, 0, 6); barrels(k, 4, 12, 5, '#5b4532'); flag(k, 20, 1.2, 22, 12, 5); },
  trawlerport(k, s) { yard(k, s, 9, -6, 18, 12, 8, { roof: 'flat' }); crane(k, -8, 12, 16, 22, '#6f777a', 3); crates(k, 6, 14, 4, '#7f8a7a'); flag(k, 20, 1.2, 22, 14, 5); },
  factorydock(k, s) { k.box(18, 11, 14, 9, 1.2, -5, P.panel); k.box(18.2, 2.2, 14.2, 9, 8.6, -5, '#ffffff', T); k.box(4.4, 6, 0.3, 9, 1.2, 2.1, '#5a6066'); for (const x of [-20, -8]) k.box(1.6, 18, 1.6, x, 1.2, Z1 - 4, '#e07a2e'); k.box(14, 1.8, 2.2, -14, 19, Z1 - 4, '#e07a2e'); containers(k, -12, -8, 5); flag(k, 21, 1.2, 22, 14, 5); },
  tithequay(k, s) { yard(k, s, 8, -6, 16, 11, 9); for (let i = 0; i < 4; i++) k.box(2.4, 1.6, 1.8, -14 + i * 3, 1.2, 8, P.gold, ME); brazier(k, -18, 1.2, Z1 - 2); brazier(k, 18, 1.2, Z1 - 2); for (let i = 0; i < 3; i++) skull(k, -6 + i * 6, 2.4, Z1 + 1, 1.3); banner(k, 16.2, 9, 0, 6, 3, 1); },
  // ---- under the water
  divecove(k, s) { yard(k, s, 10, -6, 12, 9, 5, { roof: 'thatch' }); for (const [x, z, r] of [[-19, 22, 3.4], [-12, 26, 2.6], [20, 24, 3]]) k.ball(r, x, 1.2, z, P.stoneD, 0, 0, null, 0.7); crane(k, -15, Z1 + 26, 12, 8, P.timber, 1); k.push().at(-15, 2, Z1 + 34); k.dome(2, 2.6, 0, 0, 0, P.bronze, 8, ME); k.box(0.4, 0.6, 1.2, 1.9, 0.8, 0, '#c9dbe0'); k.pop(); flag(k, 18, 1.2, 8, 12, 5); for (const z of [Z1 + 12, Z1 + 22]) k.ball(0.8, -11, -0.9, z, '#ffffff', 0, T); },
  subworks(k, s) { k.box(20, 9, 1, -2, -8, Z1 + 26, P.stone); k.push().at(-2, 1.2, Z1 + 12); hall(k, s, 22, 26, 10, { noDoor: true, noRace: true }); k.pop(); k.box(14, 9, 0.6, -2, 1.2, Z1 + 25.4, '#16120f'); k.cyl(1.2, 1.4, 16, 14, 1.2, -6, P.brickD, 8); yard(k, s, 12, -8, 12, 9, 6); flag(k, 21, 1.2, 22, 12, 5); },
  subpen(k, s) { for (const x of [-21, 0, 21]) k.box(3.4, 20, 34, x, -8, Z1 + 15, P.concrete); k.box(46, 5, 36, 0, 12, Z1 + 14, P.concreteL); k.box(46.4, 1.4, 1.4, 0, 14, Z1 + 32, '#ffffff', T); for (const x of [-10.5, 10.5]) k.box(17.4, 9.6, 0.4, x, 2, Z1 + 30, '#1a1b1b'); yard(k, s, 8, -8, 20, 12, 7, { roof: 'flat' }); flag(k, 20, 17, Z1 + 4, 10, 5); },
  subbase(k, s) { yard(k, s, 8, -6, 22, 12, 7, { roof: 'flat' }); crane(k, 16, 14, 18, 22, '#e07a2e', 4); for (const [x, h] of [[-6, 22], [-2, 16]]) { k.beam([x, 8.4, -6], [x, 8.4 + h, -6], 0.3, '#333'); k.ball(0.4, x, 8.4 + h, -6, P.red, 0, G); } k.tbox(10, 8, 8, 6, 4, -14, 1.2, 8, P.concreteD); flag(k, 20, 1.2, 22, 14, 5); },
  abysscrypt(k, s) { gothicGate(k, 4, Z1 - 4, 12, 11); for (let i = 0; i < 5; i++) k.box(12, 0.8, 2.4, 4, 1.2 - i * 1.6, Z1 - 1 + i * 2.4, P.darkD); spire(k, -14, 1.2, -4, 4, 14); spire(k, 18, 1.2, -6, 3, 10); brazier(k, -8, 1.2, Z1 - 2); brazier(k, 16, 1.2, Z1 - 2); banner(k, -11.8, 14, -4, 7, 3, 1); },
  // ---- warships
  shipwright(k, s) { slipway(k, 1, 6, 12, Z1 + 14, 11); ribs(k, 6, 1.6, 0, 7, 20, 4.4); piles(k, -14, 0, 3, P.timber); crane(k, 16, 6, 16, 10, P.timber, 1); yard(k, s, -12, -10, 14, 9, 6); flag(k, 21, 1.2, -12, 12, 5); },
  navalyard(k, s) { slipway(k, 2, 6, 15, Z1 + 14, 12); ribs(k, 6, 1.6, 3, 8, 22, 5, P.timberD); k.box(40, 5, 6, 0, 1.2, -13, P.brick); k.hip(41, 3, 7, 0, 6.2, -13, P.slate); for (const s2 of [-1, 1]) k.beam([16 + s2 * 2.4, 1.2, 4], [16, 22, 10], 0.9, P.timber); flag(k, -20, 1.2, 4, 14, 5); },
  destroyeryard(k, s) { slipway(k, 3, 6, 0, Z1 + 14, 12); for (const x of [-2, 14]) { k.box(1.6, 22, 1.6, x, 1.2, 4, '#5d6569'); k.box(1.6, 22, 1.6, x, 1.2, 20, '#5d6569'); } k.box(18, 2, 18, 6, 23, 12, '#5d6569'); k.box(4, 2.6, 3, 4, 20.4, 12, '#e0b030'); yard(k, s, -12, -8, 16, 12, 8); flag(k, 21, 1.2, -10, 14, 5); },
  frigatedock(k, s) { k.box(30, 15, 34, 4, 1.2, 4, P.panel); k.box(30.2, 1.6, 34.2, 4, 13, 4, '#ffffff', T); k.box(24, 13, 0.4, 4, 1.2, 21.2, '#2b2f33'); k.dome(4, 3, -16, 1.2, -6, P.panel, 10); k.cyl(0.4, 0.4, 14, -16, 1.2, 6, P.steel, 6, ME); radar(k, -16, 15, 4, 2); flag(k, 21, 1.2, -12, 14, 5); },
  psalterdock(k, s) { slipway(k, 5, 4, 2, Z1 + 14, 12); for (const z of [2, 14, 26]) for (const sx of [-1, 1]) { k.box(2.6, 16, 2.6, 4 + sx * 10, 1.2, z, P.dark); k.beam([4 + sx * 10, 17, z], [4, 24, z], 1.4, P.darkL); } spire(k, 4, 22, 14, 2.4, 6); k.cyl(0.5, 0.5, 2, 4, 26, 26, P.ember, 6, G); brazier(k, -10, 1.2, -6); brazier(k, 18, 1.2, -6); banner(k, -6.7, 16, 14, 7, 3, -1); banner(k, 14.7, 16, 14, 7, 3, 1); },
  // ---- artillery ships
  bargeyard(k, s) { slipway(k, 1, 6, 4, Z1 + 14, 14); yard(k, s, -12, -8, 14, 9, 6); k.push().at(-12, 1.2, 12); k.box(6, 1, 4, 0, 0, 0, P.timberD); for (const s2 of [-1, 1]) k.beam([-2, 1, s2 * 1.6], [1, 5, s2 * 1.2], 0.5, P.timber); k.beam([-1, 2, 0], [3, 7.4, 0], 0.5, P.timber); k.pop(); for (let i = 0; i < 6; i++) k.ball(0.9, 14 + (i % 3) * 1.8, 2 + Math.floor(i / 3) * 1.4, -8, P.stoneL, 0); flag(k, 21, 1.2, 12, 12, 5); },
  ketchyard(k, s) { slipway(k, 2, 6, 2, Z1 + 14, 13); k.box(10, 6, 8, -14, 1.2, -6, P.stoneD); k.gable(11, 4, 9, -14, 7.2, -6, P.slate); k.beam([-8, 1.2, -1], [-8, 13, -1], 0.4, P.timberD); k.box(3, 2, 0.2, -6.5, 11, -1, P.red); k.push().at(-12, 1.2, 12); k.cyl(2, 2.2, 1, 0, 0, 0, P.timberD, 8); k.beam([0, 1.6, 0], [1.6, 4.4, 0], 2.2, P.ironD, ME, 8); k.pop(); flag(k, 21, 1.2, -10, 14, 5); },
  battledock(k, s) { k.box(4, 30, 4, 14, 1.2, 6, '#5d6569'); for (let y = 4; y < 30; y += 4) k.box(4.6, 0.4, 4.6, 14, y, 6, '#4d5458'); k.box(3, 2.6, 40, 14, 31, 14, '#5d6569'); k.box(5, 4, 6, 14, 30, -6, '#4d5458'); k.beam([14, 31, 30], [14, 20, 30], 0.2, '#333'); for (let i = 0; i < 8; i++) k.cyl(0.8, 0.8, 3.4, -18 + (i % 4) * 1.8, 1.2, 8 + Math.floor(i / 4) * 1.8, P.brass, 8, ME); yard(k, s, -10, -8, 18, 12, 8); flag(k, -20, 1.2, 18, 14, 5); },
  arsenaldock(k, s) { for (const x of [-12, 4]) { k.box(13, 6, 14, x, 1.2, -6, P.concreteD); k.cyl(6.6, 6.6, 13, x - 6.5, 7.2, -6, P.concreteD, 10, 0, { rz: -PI / 2 }); k.box(5, 4.4, 0.4, x, 1.2, 1.2, '#2b2f33'); } crane(k, 16, 12, 18, 22, '#e07a2e', 4); flag(k, 21, 1.2, -14, 14, 5); },
  monitorslip(k, s) { yard(k, s, -2, -6, 24, 14, 12, { roof: 'gothic' }); for (let i = 0; i < 6; i++) k.cyl(0.8, 0.8, 10 + (i % 3) * 4, -16 + i * 1.8, 1.2, 10, P.brass, 8, ME); brazier(k, 14, 1.2, 14); brazier(k, -20, 1.2, Z1 - 2); for (let i = 0; i < 4; i++) skull(k, -8 + i * 6, 2.4, Z1 + 1, 1.3); },
  // ---- support ships
  chapeldock(k, s) { yard(k, s, 6, -6, 18, 11, 7); const th = tower(k, s, 3.6, 18, -10, -6, { top: 'cone' }); k.box(0.4, 2.4, 0.4, -10, th + 9, -6, P.gold, ME); flag(k, 20, 1.2, 20, 12, 5); },
  sloopyard(k, s) { yard(k, s, 6, -6, 20, 12, 8); k.beam([-12, 1.2, 4], [-12, 15, 4], 0.4, P.timberD); k.box(4, 2.6, 0.2, -10, 12, 4, '#f2eee4'); k.box(0.8, 2.0, 0.24, -10, 12.3, 4, P.red); k.box(2.4, 0.7, 0.24, -10, 13, 4, P.red); barrels(k, 12, 14, 3); flag(k, 20, 1.2, 22, 12, 5); },
  corvetteyard(k, s) { k.push().at(-9, 1.2, -6); k.cyl(8, 8, 26, 0, 0, 0, '#7b8170', 12, 0, { rz: -PI / 2 }); k.pop(); k.box(0.6, 7, 9, 17.2, 1.2, -6, '#4b4a40'); k.cyl(3, 3, 6, -16, 12, 10, '#6f777a', 10); for (const s2 of [-1, 1]) for (const s3 of [-1, 1]) k.beam([-16 + s2 * 2.4, 1.2, 10 + s3 * 2.4], [-16 + s2 * 2, 12, 10 + s3 * 2], 0.5, '#5d6569'); crates(k, 8, 14, 4, P.olive); flag(k, 21, 1.2, 22, 14, 5); },
  cruiserdock(k, s) { yard(k, s, 6, -6, 22, 14, 9, { roof: 'flat' }); k.push().at(-14, 1.2, 6); k.box(6, 3, 6, 0, 0, 0, P.concreteD); k.pop(); k.push().part(M.SPIN, -14, 4.2, 6, 1); k.beam([-14, 4.2, 6], [-14, 7.2, 6], 0.8, P.steel); k.dome(4.2, 1.8, -13, 8.4, 6, P.panel, 10, 0, { rz: -PI / 2 + 0.5 }); k.pop(); for (const [x, h] of [[0, 20], [4, 14]]) { k.beam([x, 11.4, -8], [x, 11.4 + h, -8], 0.3, '#333'); k.ball(0.4, x, 11.4 + h, -8, P.red, 0, G); } flag(k, 21, 1.2, 22, 14, 5); },
  // ---- carriers: a deep basin with a hammerhead crane and hangar sheds
  carrieryard(k, s) { yard(k, s, 9, -6, 20, 12, 9, { roof: 'flat' }); crane(k, -12, 12, 20, 26, '#6f777a', 3); for (let i = 0; i < 3; i++) parked(k, -2 + i * 6, 1.2, 14, 0.9, '#5d6a5a', 0.3); flag(k, 21, 1.2, 22, 14, 5); },
  carrierdock(k, s) { k.box(20, 10, 14, 8, 1.2, -6, P.panel); k.box(20.2, 2, 14.2, 8, 9.2, -6, '#ffffff', T); crane(k, -14, 10, 24, 28, '#e07a2e', 4); for (let i = 0; i < 2; i++) parked(k, -4 + i * 8, 1.2, 14, 1.0, '#8d969b', 0.2); parked(k, 12, 1.2, 15, 1.0, '#5f6a5a', 0, true); flag(k, 21, 1.2, 22, 14, 5); },
  basilicabasin(k, s) { yard(k, s, 6, -6, 22, 13, 11); tower(k, s, 3.4, 22, -16, -6, { top: 'spire', square: true }); gothicGate(k, 6, Z1 - 4, 12, 10); brazier(k, -6, 1.2, 14); brazier(k, 18, 1.2, 14); banner(k, 17.2, 10, -6, 6, 3, 1); },
  sanctumquay(k, s) { yard(k, s, 4, -6, 24, 13, 11); tower(k, s, 3.6, 26, -14, -6, { top: 'spire', square: true }); brazier(k, 16, 1.2, 14); brazier(k, -6, 1.2, 14); banner(k, 16.6, 10, -6, 6, 3, 1); }
};
// the sea forts: their guns turn to their targets (rig TURRET, the view aims it)
const FORT = {
  harbortower(k, s) { // a round stone tower on a rock at the water's edge, a ballista on its top, a chain boom to a post
    k.box(8, 1.6, 20, 12, 0, Z1 + 8, P.stone); k.cyl(9, 7, 10, 12, -9, Z1 + 16, P.stoneD, 10); const h = tower(k, s, 6, 20, 12, Z1 + 16, { top: 'crenel', c: P.stone, noWin: true }) + 0.8;
    tur(k, 12, h + 0.4, { z: Z1 + 16, w: 2.4, d: 2.4, h: 1.6, c: P.timberD, len: 6, bore: 0.55, bc: P.timber, extra: (k, x, y, z) => { for (const s2 of [-1, 1]) k.beam([x + 1.6, y + 1.8, z], [x + 0.4, y + 2.0, z + s2 * 3.4], 0.4, P.timber); } });
    k.cyl(1.2, 1.2, 9, -14, -7, Z1 + 20, P.stoneD, 8); for (let i = 0; i < 8; i++) k.torus(0.6, 0.18, -10 + i * 2.6, 0.4 - Math.sin(i / 7 * PI) * 1.4, Z1 + 18.5 - i * 0.2, P.ironD, 6, ME, { rx: PI / 2 });
    yard(k, s, -10, -6, 14, 10, 6); flag(k, 21, 1.2, -10, 12, 5);
  },
  seafort(k, s) { // a stone star bastion standing in the water, a battery on its terrace
    k.push().at(4, -9, Z1 + 12).rot(0, PI / 4, 0); k.tbox(26, 26, 22, 22, 16, 0, 0, 0, P.stoneL); k.box(22, 0.6, 22, 0, 16, 0, P.cobble); k.pop();
    k.box(10, 1.6, 14, 4, 0, Z1 - 2, P.stone); gun(k, s, 4, 7.6, Z1 + 12, 'cannon', 1.3); for (let i = 0; i < 4; i++) k.ball(0.8, -3 + i * 1.7, 7.8, Z1 + 4, '#1e1e1e', 0, ME);
    yard(k, s, -12, -6, 16, 10, 7); flag(k, 14, 7, Z1 + 20, 12, 5);
  },
  coastfort(k, s) { // a concrete casemate on the shore with a twin-gun turret and a rangefinder
    k.tbox(34, 30, 28, 24, 10, 0, 0, 6, P.concrete); k.box(1, 1.4, 20, 15.4, 5, 6, '#1b1c1c');
    tur(k, 0, 10, { z: 8, w: 9, d: 7.4, h: 3.4, c: '#6f777a', n: 2, len: 12, bore: 1.1, gap: 2.4, band: true });
    k.box(2.4, 6, 2.4, -10, 10, -4, P.concreteD); k.box(1, 1, 8, -10, 16, -4, '#5d6569');
    flag(k, 14, 10, -4, 10, 5);
  },
  coastmissile(k, s) { // missile launchers on a pad with a radar and a control bunker
    k.box(40, 0.6, 30, 0, 1.2, 6, P.concreteD); gun(k, s, -6, 1.8, 12, 'missile', 1.5); gun(k, s, 10, 1.8, 12, 'missile', 1.5);
    k.tbox(14, 10, 12, 8, 4.6, -12, 1.2, -8, P.concrete); k.cyl(0.4, 0.4, 12, 14, 1.8, -8, P.steel, 6, ME); radar(k, 14, 13.8, 5, 2); flag(k, 20, 1.2, 22, 12, 5);
  },
  tidebastion(k, s) { // a black bastion on the water, spired and skulled, a lance battery on its roof
    k.tbox(30, 26, 26, 22, 20, 2, -9, Z1 + 6, P.dark); k.box(26, 0.6, 22, 2, 11, Z1 + 6, P.darkD);
    for (const [x, z] of [[-11, Z1 - 5], [15, Z1 - 5], [-11, Z1 + 17], [15, Z1 + 17]]) spire(k, x, 1.2, z, 2.6, 13);
    gun(k, s, 2, 11.6, Z1 + 6, 'beam', 1.5); for (let i = 0; i < 4; i++) skull(k, -7 + i * 6, 6, Z1 + 17.8, 1.5); brazier(k, -6, 11.6, Z1 + 14); brazier(k, 10, 11.6, Z1 + 14);
    banner(k, -12.4, 18, Z1 + 6, 8, 3.4, -1);
  }
};

const cache = new Map();
// a shore building: flip mirrors it (its pier then reaches out along model -z) for a base whose sea lies the other way
export function seaBuildingGeometry(key, age, race = 'hum', def = {}, flip = false) {
  const ck = key + ':' + age + ':' + race + (flip ? ':f' : '');
  let g = cache.get(ck);
  if (g) return g;
  const k = new Kit(hash('sea:' + key)), s = style(age, race), A = Math.max(1, Math.min(5, age || 1));
  if (flip) k.sc(1, 1, -1);
  const fort = FORT[key];
  shore(k, A, { pier: !fort && key !== 'subpen' && key !== 'frigatedock', px: -15 });
  if (fort) fort(k, s);
  else {
    (SB[key] || SB.wharf)(k, s);
    const ship = def.unit || null;
    if (key === 'divecove') { /* the swimmers set out from the diving platform */ }
    else if (key === 'subpen') moor(k, ship, -10.5, Z1 + 16, 0.5);
    else if (key === 'frigatedock') moor(k, ship, 4, Z1 + 14, 0.55);
    else moor(k, ship, 4, Z1 + 41, (def.unit && SHIP_LEN[def.unit] > 56) ? 0.44 : (def.unit && SHIP_LEN[def.unit] > 48) ? 0.52 : 0.6);
  }
  g = k.geometry(6, 0.3);
  cache.set(ck, g);
  return g;
}
// the quay, pier and moored ship of a shore building without the building itself: a shore building's own TRELLIS model
// (pack a<age>-sea, blds.js) stands on it (view.js bldPool)
export function quayGeometry(key, age, def = {}, flip = false) {
  const ck = 'q:' + key + ':' + age + (flip ? ':f' : '');
  let g = cache.get(ck);
  if (g) return g;
  const k = new Kit(hash('sea:' + key)), A = Math.max(1, Math.min(5, age || 1)), m = moored(key, def);
  if (flip) k.sc(1, 1, -1);
  shore(k, A, { pier: hasPier(key), px: PIER_X });
  if (m) moor(k, m.unit, m.x, m.z, m.s);
  g = k.geometry(6, 0.3);
  cache.set(ck, g);
  return g;
}
// the painted docks (pack a<age>-works: `quay`, and `pier` along x 0) take the low-poly quay's place once they are in: whether
// this building has a pier, where the pier runs, and the ship lying there (its middle, the waterline at y -1.2, and its scale)
export const PIER_X = -15;
export const hasPier = (key) => !FORT[key] && key !== 'subpen' && key !== 'frigatedock';
export function moored(key, def = {}) {
  const unit = def.unit; if (FORT[key] || key === 'divecove' || !SHIPS[unit]) return null;
  if (key === 'subpen') return { unit, x: -10.5, z: Z1 + 16, s: 0.5 };
  if (key === 'frigatedock') return { unit, x: 4, z: Z1 + 14, s: 0.55 };
  return { unit, x: 4, z: Z1 + 41, s: SHIP_LEN[unit] > 56 ? 0.44 : SHIP_LEN[unit] > 48 ? 0.52 : 0.6 };
}
export function mooredGeometry(key, m, flip) { // the low-poly ship on its own, until its real model is in
  const ck = 'm:' + key + (flip ? ':f' : ''); let g = cache.get(ck); if (g) return g;
  const k = new Kit(hash('sea:' + key)); if (flip) k.sc(1, 1, -1);
  moor(k, m.unit, m.x, m.z, m.s); cache.set(ck, g = k.geometry(6, 0.3)); return g;
}
const SHIP_LEN = { battleship: 52, monitor: 54, arsenalship: 50, cmdcruiser: 48, sanctumbarque: 46, psalterfrigate: 44, fleetcarrier: 60, supercarrier: 66, basilicacarrier: 70 };
