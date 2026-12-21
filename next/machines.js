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
import { rigMaterial, Pools } from './rig.js';

export const MACH = { packs: new Map(), models: new Map() };
const unb64 = (s) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
const lin = new Float32Array(256).map((_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
const TAU = Math.PI * 2;
// the crew of a crew-served gun: the soldiers' pack's '<unit>_crew', else its unarmed gun crew of the Age ('crew_a<age>', one
// body per race). Never an armed soldier: the men who push and serve a heavy gun carry no weapons of their own (GEP's review)
const crewKeys = (u, d) => [u.key + '_crew', 'crew_a' + (d.age || 1)];

async function loadPack(age, url) {
  const pk = { age, ready: false, failed: false, mat: null };
  MACH.packs.set(age, pk);
  try {
    const res = await fetch(url); if (!res.ok) throw new Error(res.status + ' ' + url);
    const P = await res.json();
    const m = /^data:([^;]+);base64,(.*)$/.exec(P.atlas), blob = new Blob([unb64(m[2])], { type: m[1] });
    // premultiplyAlpha none: the atlas's alpha marks the team colour, its colour must come through as painted
    const img = await createImageBitmap(blob, { imageOrientation: 'none', premultiplyAlpha: 'none' }).catch(() => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = URL.createObjectURL(blob); }));
    const atlas = new THREE.Texture(img); atlas.flipY = false; atlas.colorSpace = THREE.SRGBColorSpace; atlas.anisotropy = 4; atlas.premultiplyAlpha = false;
    atlas.minFilter = THREE.LinearMipmapLinearFilter; atlas.magFilter = THREE.LinearFilter; atlas.generateMipmaps = true; atlas.needsUpdate = true;
    pk.mat = rigMaterial({ map: atlas, normals: true, legs: true });
    for (const [k, d] of Object.entries(P.models)) MACH.models.set(k, { key: k, d, pk, posQ: P.posQ, geo: null, far: null });
    pk.ready = true;
  } catch (e) { pk.failed = true; console.warn('next view: machine models for Age ' + age + ' not loaded, keeping the low-poly ones', e); }
}

// the vertex stream (see the bake's encode): int16 xyz | int8 normal | uint16 uv | rgba8 (colour, alpha = flags) | part, weight
function geometry(mdl, far) {
  const b64 = far ? mdl.d.farb64 : mdl.d.b64, u8 = unb64(b64), dv = new DataView(u8.buffer), nv = dv.getUint32(0, true), ni = dv.getUint32(4, true), big = dv.getUint32(8, true), Q = mdl.posQ;
  let o = 16;
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uvs = new Float32Array(nv * 2), vc = new Float32Array(nv * 4), rig = new Float32Array(nv * 4), rig2 = new Float32Array(nv * 4);
  for (let i = 0; i < nv * 3; i++) { pos[i] = dv.getInt16(o, true) / Q; o += 2; }
  for (let i = 0; i < nv * 3; i++) { nor[i] = dv.getInt8(o) / 127; o += 1; }
  for (let i = 0; i < nv * 2; i++) { uvs[i] = dv.getUint16(o, true) / 65535; o += 2; }
  for (let i = 0; i < nv; i++, o += 4) { for (let c = 0; c < 3; c++) vc[i * 4 + c] = lin[u8[o + c]]; vc[i * 4 + 3] = u8[o + 3]; }
  const parts = mdl.d.parts;
  for (let i = 0; i < nv; i++, o += 2) {
    const p = parts[u8[o]] || parts[0], kn = p.knee || p.piv;
    rig[i * 4] = p.piv[0]; rig[i * 4 + 1] = p.piv[1]; rig[i * 4 + 2] = p.piv[2]; rig[i * 4 + 3] = p.code;
    rig2[i * 4] = kn[0]; rig2[i * 4 + 1] = kn[1]; rig2[i * 4 + 2] = kn[2]; rig2[i * 4 + 3] = u8[o + 1] / 255;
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

// ctx: { camera, fx, level() (graphics level), drawSkin, skinFor, race(u, d) (the owner's race key), groundAt(x, z), base (url
// of the assets folder) }
export function createMachines(scene, ctx) {
  const pools = new Pools(scene, null);
  const FAR2 = 700 * 700;
  const want = new Set();
  // the model for a unit (its own key, else the Humanity unit it mirrors), loading its Age's pack on first sight
  function model(u, d) {
    const age = d.age || 1;
    if (age < 2) return null;
    const pk = MACH.packs.get(age);
    if (!pk) { if (!want.has(age)) { want.add(age); loadPack(age, new URL('machines-a' + age + '.json', ctx.base).href); } return null; }
    if (!pk.ready) return null;
    return MACH.models.get(u.key) || (d.base && MACH.models.get(d.base)) || null;
  }
  const poolOf = (mdl, far) => pools.get((far ? 'mf:' : 'm:') + mdl.key, () => ({ geo: far ? (mdl.far || (mdl.far = geometry(mdl, true))) : (mdl.geo || (mdl.geo = geometry(mdl, false))), mat: mdl.pk.mat }));
  // a point of the model (sim px, model space) in the world, for a copy at x, y, z turned yaw, scaled s (rig.js rotY)
  const at = (p, x, y, z, yaw, s) => { const c = Math.cos(yaw), n = Math.sin(yaw); return [x + (p[0] * c + p[2] * n) * s, y + p[1] * s, z + (p[2] * c - p[0] * n) * s]; };
  const rnd = (a, b) => a + Math.random() * (b - a);
  const C = { exhaust: [0.09, 0.085, 0.08], stack: [0.34, 0.33, 0.32], steam: [0.8, 0.8, 0.78], jet: [0.62, 0.62, 0.64], trail: [0.92, 0.93, 0.95], ember: [0.25, 0.12, 0.08] };

  // draw one machine: r the view's record of the unit (yaw, aux = turret turn, mv, act, fl, bank, alt...), x y z where
  // it stands (or flies), c its team colour, o the frame (fxDt), step the sim px it moved since the last frame
  function draw(r, u, d, mdl, x, y, z, s, c, dt, o, step) {
    const D = mdl.d, cp = ctx.camera.position, ddx = x - cp.x, ddy = y - cp.y, ddz = z - cp.z;
    const far = ctx.level() <= 1 || ddx * ddx + ddy * ddy + ddz * ddz > FAR2;
    r.md = ((r.md || 0) + step) % 8192; // distance driven (wheels, tracks) or walked
    let ph = r.md, yy = y;
    let mv = r.mv;
    if (D.legs && D.legs.style === 3) { // wings (legs style 3) beat all the time, hovering or not, the body rising a little with each stroke
      r.ft = (r.ft || 0) + dt; ph = r.ft * (D.legs.rate || 20); mv = 1;
      yy += Math.sin(ph) * (D.legs.bob || 0) * s;
    } else if (D.legs) { // a walker: the stride sets the gait's phase; the body dips as the legs spread
      const L = D.stride || (D.size[0] * 0.8);
      ph = r.md * TAU / L;
      yy -= Math.pow(Math.sin(ph), 2) * (D.legs.bob != null ? D.legs.bob : D.size[1] * 0.025) * r.mv * s;
    }
    if (D.hover) { // a hover craft floats a little over the ground and bobs (each its own phase)
      r.ht = (r.ht || 0) + dt;
      yy += (0.6 + 0.4 * Math.sin(r.ht * 1.8 + (u.id || 0) * 2.39)) * D.hover * s;
    }
    // aircraft pitch (rig iE.x, nose up +): planes follow their climb and dive, helicopters dip the nose as they speed up
    let pitch = 0;
    if (u.fly && dt > 0) {
      const vy = r.palt != null ? (r.alt - r.palt) / dt : 0; r.palt = r.alt;
      const want = D.kind === 'heli' ? -Math.min(0.22, (r.spd || 0) / 160) : D.kind === 'air' ? Math.max(-0.6, Math.min(0.45, Math.atan2(vy, Math.max(30, r.spd || 0)))) : 0;
      r.pitch = (r.pitch || 0) + (want - (r.pitch || 0)) * Math.min(1, dt * 3); pitch = r.pitch;
    }
    const pool = poolOf(mdl, far);
    r.mach = poolOf(mdl, false); r.mk = mdl.key; // a wreck uses the near copy
    if (D.carry && r.mv > 0.3) { // a tube the crew carry between them on the march (set down to fire): lifted to their hands,
      // tipped forward, bobbing with their steps (GEP's review: it must not vanish while they walk)
      const bob = Math.abs(Math.sin(r.md * TAU / 9)) * 0.35;
      pool.put(x, yy + ((D.carryY != null ? D.carryY : 2.4) + bob) * s, z, r.yaw, s, ph, 0, 0, c[0], c[1], c[2], r.fl, 0, 0, 0, 1e5, -0.55);
    } else pool.put(x, yy, z, r.yaw, s, ph, mv, r.act, c[0], c[1], c[2], r.fl,
      D.stores ? (u.ammo != null && u.ammo <= 0 ? 1 : 0) : r.aux, // (a bomber's turret channel: its bomb is gone, out flying home to rearm)
      r.bank / (Math.PI / 2), 0, 1e5, pitch);
    // engine effects
    const fdt = o.fxDt || 0;
    if (fdt > 0 && D.fx) for (const e of D.fx) {
      const [wx, wy, wz] = at(e.at, x, yy, z, r.yaw, s), back = -1;
      const bx = Math.cos(r.yaw) * back, bz = -Math.sin(r.yaw) * back; // backwards along the hull
      switch (e.t) {
        case 'exhaust': // diesel: dark puffs, more when moving
          if (Math.random() < fdt * (r.mv > 0.3 ? 9 : 2)) M_.fx.exhaust(wx, wy, wz, bx * 4 + rnd(-1, 1), rnd(5, 9), bz * 4 + rnd(-1, 1), rnd(1.2, 2), 1.2 * s, 5 * s, 0.4, C.exhaust); break;
        case 'stack': // coal or steam: big grey puffs rising
          if (Math.random() < fdt * (r.mv > 0.3 ? 6 : 2.5)) M_.fx.exhaust(wx, wy, wz, rnd(-1.5, 1.5) + bx * 3, rnd(10, 16), rnd(-1.5, 1.5) + bz * 3, rnd(2.4, 3.6), 2 * s, 9 * s, 0.45, e.c ? C[e.c] || e.c : C.stack); break;
        case 'jet': // heat haze and a thin grey trail behind the nozzle
          if (Math.random() < fdt * 14) M_.fx.exhaust(wx, wy, wz, bx * 30, rnd(-1, 1), bz * 30, rnd(0.5, 0.9), 0.8 * s, 3 * s, 0.22, C.jet); break;
        case 'trail': // contrail / smoke trail
          if (Math.random() < fdt * 22) M_.fx.exhaust(wx, wy, wz, bx * 2, 0, bz * 2, rnd(1.2, 1.8), 0.6 * s, 2.2 * s, 0.3, e.c ? C[e.c] || e.c : C.trail); break;
        case 'prop': // a piston engine's faint exhaust
          if (Math.random() < fdt * 6) M_.fx.exhaust(wx, wy, wz, bx * 12, rnd(0, 2), bz * 12, rnd(0.6, 1.1), 0.6 * s, 2.6 * s, 0.25, C.exhaust); break;
        case 'ember': // forge glow and sparks (techgothic engines)
          if (Math.random() < fdt * 5) M_.fx.exhaust(wx, wy, wz, rnd(-1, 1), rnd(8, 14), rnd(-1, 1), rnd(1.6, 2.4), 1.4 * s, 6 * s, 0.4, C.ember);
          if (Math.random() < fdt * 3) M_.fx.spark(wx, wy, wz, 1, 12, '#ffb060'); break;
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
          ctx.drawSkin(m, sk, { moving: r.mv > 0.3, dist: r.md, spd: r.spd, hurt: false }, px, ctx.groundAt ? ctx.groundAt(px, pz) : y, pz, s, c, 1, r.fl, 0, dt);
        });
      }
    }
  }
  const M_ = { model, draw, pools, fx: ctx.fx, stats: () => pools.stats() };
  return M_;
}
