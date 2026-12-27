// Lanefront "next" renderer: war machines and aircraft from real models (assets/next/machines-a<age>.json, one pack per Age,
// baked by tools/bake-next-machines.py from TRELLIS.2 models made from our own reference pictures).
//
// Each machine is one mesh on its Age's texture atlas, with a near copy (~5,000 triangles) and a far one (~1,200). Its moving
// parts were cut out by region in the bake and each vertex names its part; the part table gives every part a pivot and a
// motion code, and the vertex shader (rig.js rigMaterial, `legs`) moves them from the same 16 numbers per copy as every
// other model: wheels roll by the distance driven (13), track links run under the hull (14), turrets turn to the target and
// barrels recoil (4, 5), rotors and propellers spin (6, 7), jet flames flicker (14), walker legs swing at the hip and bend
// at the knee (15, a second pivot per vertex; style 3: wings beating at the root). The view adds what the shader cannot:
// exhaust and stack smoke, smoke trails and contrails, the body's bob on a walker's stride, the wingbeat's clock, a hover
// craft's float, and a gun's crewmen (the soldiers' pack, '<unit>_crew').
//
// Packs load in the background the first time a unit of that Age is drawn; until then (or for a unit without a model) the
// view keeps the low-poly one (units.js).
import * as THREE from 'three/webgpu';
import { rigMaterial, Pools, SQUASH, warmUp } from './rig.js';
import { atlasPages } from './atlas.js';
import { bytes, fetchPack } from './unpack.js';
import { machMouths, onModel, pick, wrap } from './mouths.js';
import { RACE_PACKS, racePack, raceGlass } from './race-packs.js';
import { WALKER, walkerStride, walkerDip } from './gait.js';
import { enginesOf } from './exhaust.js';

const HALF = Math.PI / 2;

export const MACH = { packs: new Map(), models: new Map() };
const lin = new Float32Array(256).map((_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
const TAU = Math.PI * 2;
// the crew of a crew-served gun: the soldiers' pack's '<unit>_crew', else its unarmed gun crew of the Age ('crew_a<age>', one
// body per race). Never an armed soldier: the men who push and serve a heavy gun carry no weapons of their own (GEP's review)
const crewKeys = (u, d) => [u.key + '_crew', 'crew_a' + (d.age || 1)];

// (race: the pack a race has to itself for an Age, race-packs.js; its models, also of a machine that all races share, like the
// strategic bomber, are drawn for that race only, before the shared pack's of the same key)
const packName = (age, race) => (race ? age + '-' + race : age), packUrl = (age, race, base) => new URL('machines-a' + packName(age, race) + '.json', base).href;
async function loadPack(age, url, race = null) {
  const id = packName(age, race), pk = { age, race, ready: false, failed: false, mat: null, models: race ? new Map() : MACH.models };
  MACH.packs.set(id, pk);
  try {
    const P = await fetchPack(url);
    // the atlas: one page, or (an Age whose sharper textures need more room) several, each model naming its near and far copy's page
    const mats = (await atlasPages(P)).map(({ map, relief }) => rigMaterial({ map, relief, normals: true, legs: true, solid: true, plates: true, unit: true, gem: !!P.gem, fire: !!race && RACE_PACKS[race].fire, glass: raceGlass(race, age) }));
    pk.mat = mats[0]; pk.mats = mats;
    for (const [k, d] of Object.entries(P.models)) pk.models.set(k, { key: k, pool: id + ':' + k, d, pk, posQ: P.posQ, geo: null, far: null, mat: mats[d.page || 0] || mats[0], farMat: mats[d.farpage || 0] || mats[0] });
    // (one model a page is enough: the light copy where there is one on that page)
    await warmUp(mats.map((mat, i) => { for (const m of pk.models.values()) if (m.pk === pk && m.farMat === mat) return [m.far || (m.far = geometry(m, true)), mat]; for (const m of pk.models.values()) if (m.pk === pk && m.mat === mat) return [m.geo || (m.geo = geometry(m, false)), mat]; return null; }).filter(Boolean));
    pk.ready = true;
  } catch (e) { pk.failed = true; console.warn('next view: machine models for Age ' + id + ' not loaded, keeping ' + (race ? 'the shared ones' : 'the low-poly ones'), e); }
}

// a leg that stands under the body (part code 15, styles 0 and 2: rig.js), and where its foot is: the ankle's x and how far the toes
// reach past it, from its own vertices
const legStyle = (p) => (p.code % 16 === 15 ? Math.floor(Math.floor(p.code / 16) / 4) : -1), isLeg = (p) => !!p.knee && (legStyle(p) === 0 || legStyle(p) === 2);
function footOf(pos, nv, part, j, p) {
  const h = p.piv[1]; let sum = 0, n = 0, tip = -1e9;
  for (let i = 0; i < nv; i++) if (part(i) === j) { const y = pos[i * 3 + 1] / h; if (y > WALKER.ankle * 0.8 && y < WALKER.ankle * 1.6) { sum += pos[i * 3]; n++; } if (y < WALKER.ankle * 0.8) tip = Math.max(tip, pos[i * 3]); }
  const ankle = n ? sum / n : p.knee[0]; return { ankle, toe: Math.min(h * 0.4, Math.max(h * 0.08, tip - ankle)) };
}
// how a walker's legs measure: its hips' height and the ground it covers in one loop of its gait (model px); null for wings and wheels
export function legsOf(mdl) {
  if (mdl.legs !== undefined) return mdl.legs;
  const P = mdl.d.parts.filter(isLeg), S = mdl.d.parts.filter(p => p.knee && legStyle(p) === 1), mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  if (P.length) { const h = mean(P.map(p => p.piv[1])); return (mdl.legs = { h, stride: walkerStride(h), foot: true }); }
  return (mdl.legs = S.length ? { h: 0, stride: 4 * WALKER.spider * mean(S.map(p => Math.abs(p.knee[2] - p.piv[2]))) || mdl.d.stride } : null); // (a spider's: half the loop on the ground, its feet sweeping round their hips)
}

// the legs of such a walker as steps.js wants them (+z ahead, +x its left: x y z of the rig are its -z y x), each at its number's place
export function ownLegs(mdl) {
  if (mdl.own) return mdl.own; if (!mdl.feet) mdl.geo = geometry(mdl, false);
  const h = legsOf(mdl).h, legs = mdl.d.parts.map((p, j) => isLeg(p) && { li: Math.floor(p.code / 16) % 4, fwd: legStyle(p) === 2 ? -1 : 1, hip: [-p.piv[2], p.piv[1], p.piv[0]], knee: [-p.knee[2], p.knee[1], p.knee[0]], ank: [-p.knee[2], p.piv[1] * WALKER.ankle, mdl.feet[j].ankle], toe: mdl.feet[j].toe }).filter(Boolean).sort((a, b) => a.li - b.li);
  // (on four legs, spread wide, a quick turn would cross them: only as fast as its feet can follow, most: rad a second)
  return (mdl.own = { kind: 'machine:' + mdl.key, size: h / 0.87, h, legs, most: legs.length > 2 ? 1.5 * h / Math.max(...legs.map(q => Math.hypot(q.ank[0], q.ank[2]))) : 0 });
}

// the vertex stream (see the bake's encode): int16 xyz | int8 normal | uint16 uv | rgba8 (colour, alpha = flags) | part, weight
function geometry(mdl, far) {
  const b64 = far ? mdl.d.farb64 : mdl.d.b64, u8 = bytes(b64), dv = new DataView(u8.buffer), nv = dv.getUint32(0, true), ni = dv.getUint32(4, true), big = dv.getUint32(8, true), Q = mdl.posQ;
  let o = 16;
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uvs = new Float32Array(nv * 2), vc = new Float32Array(nv * 4), rig = new Float32Array(nv * 4), rig2 = new Float32Array(nv * 4);
  for (let i = 0; i < nv * 3; i++) { pos[i] = dv.getInt16(o, true) / Q; o += 2; }
  for (let i = 0; i < nv * 3; i++) { nor[i] = dv.getInt8(o) / 127; o += 1; }
  for (let i = 0; i < nv * 2; i++) { uvs[i] = dv.getUint16(o, true) / 65535; o += 2; }
  for (let i = 0; i < nv; i++, o += 4) { for (let c = 0; c < 3; c++) vc[i * 4 + c] = lin[u8[o + c]]; vc[i * 4 + 3] = u8[o + 3]; }
  const parts = mdl.d.parts, part = (i) => u8[o + i * 2], feet = parts.map((p, j) => (isLeg(p) ? footOf(pos, nv, part, j, p) : null)); if (!mdl.feet) mdl.feet = feet;
  for (let i = 0; i < nv; i++, o += 2) {
    const p = parts[u8[o]] || parts[0], kn = p.knee || p.piv, ft = feet[u8[o]];
    // (a leg swings fore and aft only: for its vertices the two pivots' z say how far the toes reach past the ankle, and where the ankle is)
    rig[i * 4] = p.piv[0]; rig[i * 4 + 1] = p.piv[1]; rig[i * 4 + 2] = ft ? ft.toe : p.piv[2]; rig[i * 4 + 3] = p.code;
    rig2[i * 4] = kn[0]; rig2[i * 4 + 1] = kn[1]; rig2[i * 4 + 2] = ft ? ft.ankle : kn[2]; rig2[i * 4 + 3] = u8[o + 1] / 255;
  }
  const idx = big ? new Uint32Array(ni) : new Uint16Array(ni);
  for (let i = 0; i < ni; i++) { if (big) { idx[i] = dv.getUint32(o, true); o += 4; } else { idx[i] = dv.getUint16(o, true); o += 2; } }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setAttribute('vcol', new THREE.BufferAttribute(vc, 4));
  g.setAttribute('rig', new THREE.BufferAttribute(rig, 4));
  g.setAttribute('rig2', new THREE.BufferAttribute(rig2, 4));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  g.userData.attrs = ['position', 'normal', 'uv', 'vcol', 'rig', 'rig2'];
  g.userData.top = mdl.d.top; g.userData.tris = ni / 3;
  return g;
}

// a machine of an Age for show (a tank standing before its works: dress.js), its Age's pack fetched on first asking (url: the assets
// folder): undefined while that is on its way, null when there is no such model
export function machModel(age, key, url) {
  const of = Object.keys(RACE_PACKS).find(r => key.startsWith(r + '_')) || 'hum', race = racePack('machines', age, of) ? of : null; // (a name without a race's: Humanity's)
  if (race) { // its race's own pack first
    const own = MACH.packs.get(packName(age, race)); if (!own) { loadPack(age, packUrl(age, race, url), race); return undefined; }
    const m = own.ready && own.models.get(key); if (m) return m;
    if (!own.ready && !own.failed) return undefined;
  }
  const pk = MACH.packs.get(age); if (!pk) { loadPack(age, packUrl(age, null, url)); return undefined; }
  return pk.ready ? MACH.models.get(key) || null : pk.failed ? null : undefined;
}
export const machShow = (mdl) => ({ geo: mdl.d.farb64 ? mdl.far || (mdl.far = geometry(mdl, true)) : mdl.geo || (mdl.geo = geometry(mdl, false)), mat: mdl.d.farb64 ? mdl.farMat || mdl.pk.mat : mdl.mat || mdl.pk.mat });

// ctx: { camera, fx, level() (graphics level), drawSkin, skinFor, race(u, d) (the owner's race key), groundAt(x, z), base (url
// of the assets folder), steps (steps.js: the legs of the walkers near the camera; none: as the shader swings them) }
export function createMachines(scene, ctx) {
  const pools = new Pools(scene, null);
  const FAR2 = 700 * 700;
  // the model for a unit (its own key, else the Humanity unit it mirrors), loading its Age's pack on first sight
  const found = new Map(); // (a unit's description -> its models by race, once they are there: every unit asks in every picture)
  function model(u, d) {
    const race = ctx.race ? ctx.race(u, d) : null, l = found.get(d), had = l && l[race]; if (had && l.key === u.key) return had;
    const m = seek(u, d, race); if (m) { if (l && l.key === u.key) l[race] = m; else found.set(d, { key: u.key, [race]: m }); }
    return m;
  }
  function seek(u, d, race) {
    const age = d.age || 1;
    if (race && racePack('machines', age, race)) { // its race's own pack first; the Age's only for what that one lacks
      const own = MACH.packs.get(packName(age, race)); if (!own) { loadPack(age, packUrl(age, race, ctx.base), race); return null; }
      const m = own.ready && own.models.get(u.key); if (m) return m;
      if (!own.ready && !own.failed) return null;
    }
    if (age < 2) return null;
    const pk = MACH.packs.get(age);
    if (!pk) { loadPack(age, packUrl(age, null, ctx.base)); return null; }
    if (!pk.ready) return null;
    return MACH.models.get(u.key) || (d.base && MACH.models.get(d.base)) || null;
  }
  const near = mdl => mdl.geo || (mdl.geo = geometry(mdl, false));
  const poolsOf = [new Map(), new Map()]; // (the near ones and the far ones, by their model)
  const makePool = (mdl, far) => { const p = pools.get((far ? 'mf:' : 'm:') + mdl.pool, () => ({ geo: far ? (mdl.far || (mdl.far = geometry(mdl, true))) : near(mdl), mat: far ? mdl.farMat || mdl.pk.mat : mdl.mat || mdl.pk.mat })); poolsOf[far ? 1 : 0].set(mdl, p); return p; };
  const poolOf = (mdl, far) => poolsOf[far ? 1 : 0].get(mdl) || makePool(mdl, far);
  // a point of the model (sim px, model space) in the world, for a copy at x, y, z turned yaw, scaled s (rig.js rotY)
  const at = (p, x, y, z, yaw, s) => { const c = Math.cos(yaw), n = Math.sin(yaw); return [x + (p[0] * c + p[2] * n) * s, y + p[1] * s, z + (p[2] * c - p[0] * n) * s]; };
  const rnd = (a, b) => a + Math.random() * (b - a);
  const C = { exhaust: [0.09, 0.085, 0.08], stack: [0.34, 0.33, 0.32], steam: [0.8, 0.8, 0.78], jet: [0.62, 0.62, 0.64], trail: [0.92, 0.93, 0.95], ember: [0.25, 0.12, 0.08] };

  const OT = { x: 0, y: 0, z: 0, yaw: 0, S: 1, sw: 1, sy: 1, c: 1, s1: 0 }, OW = { now: 0, w: 0, moving: false, k: 1, dir: 0, spd: 0, look: null, lookP: 0, busy: 0, still: false, kp: 0, kr: 0 };
  const walks = (mdl) => !!(mdl.d.legs && mdl.d.legs.style !== 3 && legsOf(mdl) && legsOf(mdl).foot);
  // draw one machine: r the view's record of the unit (yaw, aux = turret turn, mv, act, fl, bank, alt...), x y z where
  // it stands (or flies), c its team colour, o the frame (fxDt), step the sim px it went forward since the last frame, gait what its crew's
  // legs do (skins.js animate: moving, walk; for a walker with legs of its own what view.js ownGait() says)
  function draw(r, u, d, mdl, x, y, z, s, c, dt, o, step, gait = { moving: r.mv > 0.3 }) {
    const D = mdl.d, cp = ctx.camera.position, ddx = x - cp.x, ddy = y - cp.y, ddz = z - cp.z;
    const far = ctx.level() <= 1 || ddx * ddx + ddy * ddy + ddz * ddz > FAR2;
    r.md = ((r.md || 0) + step + 8192) % 8192; // distance driven (wheels, tracks) or walked (backing off: less)
    let ph = r.md, yy = y;
    let mv = r.mv, tilt = 0, roll = r.bank, ref = 0;
    if (D.legs && D.legs.style === 3) { // wings (legs style 3) beat all the time, hovering or not, the body rising a little with each stroke
      r.ft = (r.ft || 0) + dt; ph = r.ft * (D.legs.rate || 20); mv = 1;
      yy += Math.sin(ph) * (D.legs.bob || 0) * s;
    } else if (D.legs && legsOf(mdl)) { // a walker: the ground it covers sets the gait's phase, so its feet stay where they are put; the hull dips as the legs spread
      const G = legsOf(mdl), own = gait.own > 0 && ctx.steps && G.foot; if (own) step = gait.go;
      // (with legs of its own it takes shorter steps when it is slow for its size: a walk's pace goes by the root of the legs' length)
      if (own) { const pace = 0.42 * Math.sqrt(9.8 * G.h * s / 7.2) * 7.2, to = 1 + (Math.max(0.7, Math.min(1.06, Math.sqrt(Math.max(0.5, gait.spd) / pace))) - 1) * gait.own; const k = to * (1 - 0.4 * Math.min(1, Math.abs(r.f1 ? r.f1.rate : 0) / 0.8)); r.lk = r.lk == null || !gait.moving ? to : r.lk + (k - r.lk) * (1 - Math.exp(-dt * (k < r.lk ? 6 : 2))); } else r.lk = 1; // (and in a turn, or its feet would be left too far behind)
      r.lper = G.stride * s * r.lk; r.lp = ((r.lp || 0) + step / r.lper + 1) % 1; // (lper: sim px a loop)
      ph = r.lp * TAU;
      if (own) { // on the ground it stands on, the hull riding on its legs
        OT.x = x; OT.y = y; OT.z = z; OT.yaw = r.yaw; OT.S = s; OW.now = gait.now; OW.w = gait.own; OW.moving = gait.moving; OW.k = r.lk; OW.dir = gait.dir; OW.spd = (gait.go < 0 ? -1 : 1) * gait.spd / 7.2; OW.still = gait.still; OW.kp = gait.kp; OW.kr = gait.kr;
        const m = ctx.steps.machine(r, 'f1', ownLegs(mdl), r.lp, OT, OW, dt); x += m.dx; z += m.dz; yy += m.dy; tilt = -m.pitch; roll += m.roll; ref = m.ref;
      } else yy -= walkerDip(ph, G.h) * r.mv * s;
    }
    if (D.hover) { // a hover craft floats a little over the ground and bobs (each its own phase)
      r.ht = (r.ht || 0) + dt;
      yy += (0.6 + 0.4 * Math.sin(r.ht * 1.8 + (u.id || 0) * 2.39)) * D.hover * s;
    }
    // aircraft pitch (rig iE.x, nose up +): planes follow their climb and dive, helicopters dip the nose as they speed up
    let pitch = tilt;
    if (u.fly && dt > 0) {
      const vy = r.palt != null ? (r.alt - r.palt) / dt : 0; r.palt = r.alt;
      const want = D.kind === 'heli' ? -Math.min(0.22, (r.spd || 0) / 160) : D.kind === 'air' ? Math.max(-0.6, Math.min(0.45, Math.atan2(vy, Math.max(30, r.spd || 0)))) : 0;
      r.pitch = (r.pitch || 0) + (want - (r.pitch || 0)) * Math.min(1, dt * 3); pitch = r.pitch;
    }
    const whole = r.j && r.j.q ? SQUASH * (1 + r.j.q) : 1e5; if (!ref) { roll += (r.kr || 0) * HALF; pitch += r.kp || 0; } // (a hit rocks it and squashes it: view.js knock, impact.js; on legs of its own steps.js has rocked it already)
    const pool = poolOf(mdl, far); if (r.climb && !u.fly) pitch += r.climb; // (up and over rubble: breakup.js)
    r.mach = far ? poolOf(mdl, false) : pool; r.mk = mdl.key; // a wreck uses the near copy
    const T = r.tm || (r.tm = {}), carried = D.carry && r.mv > 0.3; // where it is drawn (mouth())
    T.mdl = mdl; T.x = x; T.y = yy; T.z = z; T.yaw = r.yaw; T.s = s; T.aux = D.stores ? 0 : r.aux; T.roll = roll; T.pitch = pitch;
    if (carried) { // a tube the crew carry between them on the march (set down to fire): lifted to their hands,
      // tipped forward, bobbing with their steps (GEP's review: it must not vanish while they walk)
      const bob = Math.abs(Math.sin(r.md * TAU / 9)) * 0.35;
      pool.put(x, yy + ((D.carryY != null ? D.carryY : 2.4) + bob) * s, z, r.yaw, s, ph, 0, 0, c[0], c[1], c[2], r.fl, 0, 0, 0, whole, -0.55);
    } else pool.put(x, yy, z, r.yaw, s, ph, mv, r.act, c[0], c[1], c[2], r.fl,
      D.stores ? (u.ammo != null && u.ammo <= 0 ? 1 : 0) : r.aux, // (a bomber's turret channel: its bomb is gone, out flying home to rearm)
      roll / HALF, 0, whole, pitch, -ref);
    // engine effects: each on its own spot of the model as that is turned in this frame (T: its roll and its climb too)
    const fdt = o.fxDt || 0, jets = M_.exhaust && enginesOf(mdl, () => near(mdl)); if (jets && jets.length) M_.exhaust.jets(r, T, jets); // (their flames and smoke: exhaust.js)
    if (fdt > 0 && D.fx) for (let i = 0; i < D.fx.length; i++) {
      const e = D.fx[i]; if (jets && (e.t === 'jet' || e.own)) continue;
      if (jets && e.t === 'trail') { const q = onModel(e.at, null, T); M_.exhaust.tip(r, T, i, q[0], q[1], q[2], e.c ? C[e.c] || e.c : null); continue; }
      const bx = -Math.cos(r.yaw), bz = Math.sin(r.yaw); // backwards along the hull
      // (the dice first: where on the model a puff comes from is worked out when there is one)
      switch (e.t) {
        case 'exhaust': // diesel: dark puffs, more when moving
          if (Math.random() < fdt * (r.mv > 0.3 ? 9 : 2)) { const q = onModel(e.at, null, T); M_.fx.exhaust(q[0], q[1], q[2], bx * 4 + rnd(-1, 1), rnd(5, 9), bz * 4 + rnd(-1, 1), rnd(1.2, 2), 1.2 * s, 5 * s, 0.4, C.exhaust); } break;
        case 'stack': // coal or steam: big grey puffs rising
          if (Math.random() < fdt * (r.mv > 0.3 ? 6 : 2.5)) { const q = onModel(e.at, null, T); M_.fx.exhaust(q[0], q[1], q[2], rnd(-1.5, 1.5) + bx * 3, rnd(10, 16), rnd(-1.5, 1.5) + bz * 3, rnd(2.4, 3.6), 2 * s, 9 * s, 0.45, e.c ? C[e.c] || e.c : C.stack); } break;
        case 'jet': // heat haze and a thin grey trail behind the nozzle
          if (Math.random() < fdt * 14) { const q = onModel(e.at, null, T); M_.fx.exhaust(q[0], q[1], q[2], bx * 30, rnd(-1, 1), bz * 30, rnd(0.5, 0.9), 0.8 * s, 3 * s, 0.22, C.jet); } break;
        case 'trail': // contrail / smoke trail
          if (Math.random() < fdt * 22) { const q = onModel(e.at, null, T); M_.fx.exhaust(q[0], q[1], q[2], bx * 2, 0, bz * 2, rnd(1.2, 1.8), 0.6 * s, 2.2 * s, 0.3, e.c ? C[e.c] || e.c : C.trail); } break;
        case 'prop': // a piston engine's faint exhaust
          if (Math.random() < fdt * 6) { const q = onModel(e.at, null, T); M_.fx.exhaust(q[0], q[1], q[2], bx * 12, rnd(0, 2), bz * 12, rnd(0.6, 1.1), 0.6 * s, 2.6 * s, 0.25, C.exhaust); } break;
        case 'glim': // a crystal: a glint now and then, a breath of light
          if (Math.random() < fdt * 2.2) { const q = onModel(e.at, null, T); M_.fx.spark(q[0], q[1], q[2], 1, 7, e.c); }
          if (Math.random() < fdt * 3) { const q = onModel(e.at, null, T); M_.fx.exhaust(q[0], q[1], q[2], bx * 3 + rnd(-1, 1), rnd(1, 4), bz * 3 + rnd(-1, 1), rnd(0.7, 1.2), 0.5 * s, 1.7 * s, 0.2, e.c); } break;
        case 'ember': // forge glow and sparks (techgothic engines)
          if (Math.random() < fdt * 5) { const q = onModel(e.at, null, T); M_.fx.exhaust(q[0], q[1], q[2], rnd(-1, 1), rnd(8, 14), rnd(-1, 1), rnd(1.6, 2.4), 1.4 * s, 6 * s, 0.4, C.ember); }
          if (Math.random() < fdt * 3) { const q = onModel(e.at, null, T); M_.fx.spark(q[0], q[1], q[2], 1, 12, '#ffb060'); } break;
      }
    }
    // crewmen beside a gun (the soldiers' pack: '<unit>_crew', else the Age's unarmed gun crew, of the owner's race; none
    // drawn until the pack has one): each its own animation state; the view's 'fire' event makes them take turns at the
    // attack clip (r.crew, as a tower's archers)
    if (D.crew && ctx.skinFor) {
      const race = ctx.race ? ctx.race(u, d) : null;
      let sk = null;
      for (const k of crewKeys(u, d)) if ((sk = ctx.skinFor(k, race, u.id))) break;
      if (sk) {
        r.crew = r.crew || D.crew.map(() => ({ yaw: r.yaw }));
        D.crew.forEach((cw, i) => {
          const m = r.crew[i], [px, , pz] = at([cw[0], 0, cw[1]], x, y, z, r.yaw, s);
          m.yaw = r.yaw + (cw[2] || 0); m.skin = sk;
          ctx.drawSkin(m, sk, { moving: gait.moving, walk: gait.walk, go: step * Math.cos(cw[2] || 0), spd: gait.spd != null ? gait.spd : r.spd, hurt: false }, px, ctx.groundAt ? ctx.groundAt(px, pz) : y, pz, s, c, 1, r.fl, 0, dt);
        });
      }
    }
  }
  // it fires weapon wi at (tx, tz): where in the world that weapon's muzzle is (mouths.js), and whether its barrel kicks back; null
  // for a weapon the model has no muzzle for. A gun on the turret stands on the line of its shot: the first weapon of a turret lays
  // it, the machine gun beside the cannon fires from wherever the turret looks
  function mouth(r, wi, tx, tz) {
    const T = r.tm, l = T && machMouths(T.mdl, wi, () => near(T.mdl)); if (!l) return null;
    const n = r.shots || (r.shots = []), k = n[wi] = (n[wi] || 0) + 1, p = l.pts || (l.pts = l.map(m => m.p));
    const turret = l.find(m => m.turns);
    if (turret && !T.mdl.d.stores) {
      if (l.lays == null) { l.lays = true; for (let i = 0; i < wi; i++) { const o = machMouths(T.mdl, i, () => near(T.mdl)); if (o && o.some(m => m.turns)) l.lays = false; } }
      if (l.lays) { const q = onModel(turret.piv, null, T), a = wrap(Math.atan2(-(tz - q[2]), tx - q[0]) - T.yaw); r.off = wrap(a - T.aux); r.aux = T.aux = a; }
    }
    const m = l[pick(p, k, wrap(Math.atan2(-(tz - T.z), tx - T.x) - T.yaw))];
    return { at: onModel(m.p, m, T), kick: m.barrel };
  }
  const M_ = { model, draw, walks, mouth, pools, fx: ctx.fx, exhaust: null, stats: () => pools.stats() };
  return M_;
}
