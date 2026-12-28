// Empires Front 3D view: what the fallen leave standing on the field (2026-12-27, critics on the melee: "the busy ground wins", and nothing told where men had died but the bodies).
// Where a man of the first two Ages falls, what he carried stays in the ground: his spear with a rag of his colour on it, his cleaver sunk in where it dropped, his sword half fallen over beside it, his shield on its edge
// in the turf. It comes down after him with a jolt, quivers, stands there for the rest of the fight and at last sinks away. One low model for all of it, one draw call and its shadow: each copy
// shows one of the five things in it. View only.
//   strewn.fell(c, d, key, race)   a man has died: c: his body as view.js keeps it (x, z, side, id, def), d: his definition   ·   strewn.draw(dt, colours, large)   once a picture   ·   strewn.clear()
import * as THREE from 'three/webgpu';
import { Fn, abs, attribute, cos, max, mix, mx_noise_float, positionGeometry, positionWorld, sin, smoothstep, varying, vec3 } from 'three/tsl';
import { LitMaterial } from './light.js';
import { fogged, seenAt } from './rig.js';
import { Kit } from './kit.js';
import { AIR } from './air.js';

const MOST = 48, STAYS = 46, SPEAR = 0, KITE = 1, ROUND = 2, SWORD = 3, CLEAVER = 4, BANNER = 5; // (how many at once; how long one stands, seconds; the five things; and a leader's or a rider's flag: standards.js)
const WOOD = '#6a4c32', PALE = '#b9a684', IRON = '#6d7176', STEEL = '#a7aeb4', HIDE = '#4c3726', BONE = '#cdbf9f', DYE = '#ffffff';
function geometry() { // px, the ground at y = 0, everything thinner than a man's own so that it stays behind him
  const k = new Kit(5, { jit: 0.05 }), as = (what, dyed = 0, steel = 0) => { k.rig = [what, dyed, steel, 0]; }; let g;
  as(SPEAR); k.beam([0, -1, 0], [0, 15.6, 0], 0.42, WOOD, 0, 6); k.beam([0, 5.4, 0], [0, 7.6, 0], 0.54, HIDE, 0, 6); as(SPEAR, 0, 1); k.tbox(0.34, 0.2, 0.95, 0.24, 0.9, 0, 15.3, 0, IRON); k.tbox(0.95, 0.24, 0.05, 0.05, 2.7, 0, 16.2, 0, STEEL);
  as(SPEAR, 1); for (let i = 0; i < 3; i++) { const w = [1.75, 1.45, 0.9][i], z = [0.1, 0.5, 0.25][i]; k.tbox(1.05 + (i ? 0.1 : 0), 0.08, 1.05, 0.08, w, 0.62 + i * 0.12, 13.2 - i * 1.45 - w, z, DYE, 0, { rx: [0.12, -0.2, 0.24][i], rz: 0.1 * i }); } // (a rag tied under the point)
  as(KITE, 1); { // a long shield on its point, bent along its middle; a pale rim, a boss, straps behind
    const rim = [[0, -2.2], [1.7, 0.6], [2.75, 3.6], [2.9, 7.2], [0, 8.1]], V = (s, i, o, z) => [s * rim[i][0] * o, 3.4 + (rim[i][1] - 3.4) * o, z - Math.abs(rim[i][0] * o) * 0.3], tri = [];
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const a = V(s, i, 0.86, 0.6), b = V(s, i + 1, 0.86, 0.6), c = [0, 3.4, 0.66]; tri.push(...(s > 0 ? [...c, ...a, ...b] : [...c, ...b, ...a])); }
    g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3)); k.add(g, DYE);
    as(KITE); for (const s of [-1, 1]) for (let i = 0; i < 4; i++) k.beam(V(s, i, 0.94, 0.52), V(s, i + 1, 0.94, 0.52), 0.52, PALE); const back = []; for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const a = V(s, i, 0.9, 0.36), b = V(s, i + 1, 0.9, 0.36), c = [0, 3.4, 0.4]; back.push(...(s > 0 ? [...c, ...b, ...a] : [...c, ...a, ...b])); } g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(back, 3)); k.add(g, HIDE);
    k.box(2.6, 0.5, 0.2, 0, 4.4, 0.02, WOOD); as(KITE, 0, 1); k.ball(0.85, 0, 4.4, 0.55, STEEL, 1, 0, null, 1);
  }
  as(ROUND, 1); k.cyl(3.1, 3.1, 0.34, 0, 0, 0, DYE, 14, 0, { rx: 1.5708 }); // (stands on its edge, a third of it in the ground; the frames below lift it)
  as(ROUND); k.torus(3.15, 0.3, 0, 0, 0.17, HIDE, 14, 0, { rx: 1.5708 }); for (const x of [-1.05, 1.05]) k.box(0.16, 5.6, 0.1, x, -2.8, 0.34, HIDE); as(ROUND, 0, 1); k.ball(0.95, 0, 0, 0.4, STEEL, 1); for (let i = 0; i < 5; i++) k.ball(0.24, Math.cos(i * 1.257) * 2.2, Math.sin(i * 1.257) * 2.2, 0.38, IRON, 0);
  as(SWORD, 0, 1); k.tbox(0.72, 0.16, 0.86, 0.2, 6.6, 0, -0.8, 0, STEEL); k.box(0.16, 6.2, 0.26, 0, -0.6, 0, IRON); k.box(3, 0.42, 0.5, 0, 5.8, 0, IRON); k.ball(0.46, 0, 8.3, 0, '#b08a45', 0); as(SWORD); k.cyl(0.26, 0.22, 1.8, 0, 6.2, 0, HIDE, 6);
  as(CLEAVER, 0, 1); { const q = [[-1.5, -1.6], [1.5, -1.2], [1.9, 2.6], [1.1, 3.3], [1.5, 4.6], [-0.7, 5], [-1.1, 1.8]], f = []; for (const z of [0.18, -0.18]) for (let i = 1; i + 1 < q.length; i++) { const t = [q[0], q[i], q[i + 1]]; if (z < 0) t.reverse(); for (const p of t) f.push(p[0], p[1], z); } for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; f.push(a[0], a[1], -0.18, b[0], b[1], -0.18, b[0], b[1], 0.18, a[0], a[1], -0.18, b[0], b[1], 0.18, a[0], a[1], 0.18); } g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(f, 3)); k.add(g, STEEL); }
  as(CLEAVER); k.beam([-0.5, 1.4, 0], [-1.7, 9.4, 0], 0.62, WOOD, 0, 6); k.beam([-1.38, 7.2, 0], [-1.68, 9.2, 0], 0.8, HIDE, 0, 6); k.cone(0.4, 1.3, -1.72, 9.2, 0, BONE, 5);
  const o = k.geometry(); o.userData.attrs = ['position', 'vcol', 'rig']; return o;
}
function material() {
  const m = new LitMaterial({ flatShading: true, side: THREE.DoubleSide }), iA = attribute('iA', 'vec4'), iB = attribute('iB', 'vec4'), iC = attribute('iC', 'vec4'), part = attribute('rig', 'vec4'), vc = attribute('vcol', 'vec4'); m.quiet = 0.8;
  // iB: how large, which of the five, tipped about its own two ways (rad); iC.w: how far it is sunk in
  m.positionNode = Fn(() => {
    const p = positionGeometry.toVar(), a = iB.z, b = iB.w; p.y.subAssign(iC.w);
    p.assign(vec3(p.x.mul(cos(a)).sub(p.y.mul(sin(a))), p.x.mul(sin(a)).add(p.y.mul(cos(a))), p.z)); p.assign(vec3(p.x, p.y.mul(cos(b)).sub(p.z.mul(sin(b))), p.y.mul(sin(b)).add(p.z.mul(cos(b)))));
    p.assign(vec3(p.x.mul(cos(iA.w)).add(p.z.mul(sin(iA.w))), p.y, p.z.mul(cos(iA.w)).sub(p.x.mul(sin(iA.w)))));
    return p.mul(iB.x).mul(smoothstep(0.5, 0.4, abs(part.x.sub(iB.y)))).add(iA.xyz); // (the other four shrink to a point)
  })();
  const own = varying(vc.xyz.mul(mix(vec3(1), iC.xyz, part.y)), 'vStrewn'), up = varying(vec3(positionGeometry.y.sub(iC.w), part.z, part.y), 'vStrewnUp');
  const n = mx_noise_float(positionWorld.mul(0.9)).toVar(), fine = mx_noise_float(positionWorld.mul(vec3(3.1, 1.4, 3.1))).toVar(), mud = smoothstep(2.6, 0.5, up.x.add(n.mul(1.6)).add(fine.mul(0.5))).toVar();
  m.colorNode = fogged(mix(own.mul(n.mul(0.5).add(fine.mul(0.45)).add(0.6)), vec3(0.05, 0.035, 0.022), max(mud.mul(0.92), smoothstep(0.05, 0.6, n.add(fine.mul(0.6))).mul(0.45))), seenAt(positionWorld)); // (what has stood in the ground is caked with it from below)
  m.steel = up.y.mul(mud.oneMinus()).mul(0.5); m.roughnessNode = mix(mix(0.92, 0.6, up.y), 0.95, mud); m.metalnessNode = up.y.mul(0.35).mul(mud.oneMinus()); m.sober = true; m.drinks = 0.6; return m;
}

const dice = (id, k) => { const v = Math.sin(id * k + 2.1) * 43758.5453; return v - Math.floor(v); };
export function createStrewn(pools, land) { // (pools.still.standards: the leaders' and riders' colours, standards.js) land: { ground(x, z): the height there, wet(x, z): there is water }
  const all = [];
  const add = (what, c, n, k = 1) => {
    const a = dice(c.id + n, 5.17) * 6.283, l = (2.5 + 4.5 * dice(c.id + n, 3.31)), x = c.x + Math.cos(a) * l, z = c.z + Math.sin(a) * l; if (land.wet(x, z)) return null;
    if (all.length >= MOST) { let old = all[0]; for (const q of all) if (q.t > old.t && q.t < STAYS) old = q; old.t = Math.max(old.t, STAYS); if (all.length > MOST + 12) all.shift(); }
    const flat = what === KITE || what === ROUND, big = 1 + 0.16 * (dice(c.id + n, 8.9) - 0.5), lies = what === SWORD; // (a sword has half fallen over, its hilt near the ground: upright it was the cross of a grave)
    const q = { what, x, z, y: land.ground(x, z), yaw: dice(c.id + n, 7.13) * 6.283, a: lies ? (dice(c.id + n, 6.41) < 0.5 ? -1 : 1) * (1.08 + 0.3 * dice(c.id + n, 4.19)) : (dice(c.id + n, 6.41) - 0.5) * (flat ? 0.9 : 0.75), b: (dice(c.id + n, 4.73) - 0.5) * (flat ? 1.1 : 0.75), s: big, d: c.def, deep: what === ROUND ? -1.5 : flat ? 0.4 * dice(c.id + n, 2.9) : 0.7 * dice(c.id + n, 2.9), side: c.side, k, race: 0, t: -0.18 - 0.4 * dice(c.id + n, 1.7) }; all.push(q); return q;
  };
  return {
    fell(c, d, key, race) {
      if (d.commander || d.cls === 'cav' && !d.scout && dice(c.id, 2.73) < 0.3) { const q = add(BANNER, c, 57, d.commander ? 1.1 : 0.54); if (q) q.race = { elf: 1, dwarf: 2, orc: 3 }[race] || 0; } // (his colours lean over him; of every third rider, or the field was full of flags)
      const how = String(key), spear = /spear|hook|javelin|lance|pike|knight|guard$|scout|ram|elk|rider/i.test(how), bow = /bow|archer|arbal|cross/i.test(how), wild = race === 'orc' || race === 'dwarf' || /^(orc|dwf)/.test(how), r = dice(c.id, 9.7);
      if (!bow && r < 0.46) add(spear ? SPEAR : wild ? CLEAVER : SWORD, c, 0); if (r > (bow ? 0.8 : 0.74) || r < 0.1) add(wild ? ROUND : KITE, c, 31);
    },
    draw(dt, colours, large) { // (large(d): how much larger than life such a man is drawn now)
      if (!all.length) return; const P = pools.still.get('strewn', () => ({ geo: geometry(), mat: material() }));
      for (let i = all.length - 1; i >= 0; i--) {
        const q = all[i]; q.t += dt; if (q.t < 0) continue; if (q.t > STAYS + 4) { all.splice(i, 1); continue; }
        const fall = Math.min(1, q.t / 0.17), wob = q.t < 1.2 ? Math.sin((q.t - 0.17) * 46) * 0.1 * Math.exp(-q.t * 4.5) * (fall < 1 ? 0 : 1) : 0, c = colours[q.side] || colours[0], S = q.s * 0.86 * (q.d ? large(q.d) : 1), sink = Math.max(0, q.t - STAYS) * 4.5;
        if (q.what === BANNER) { pools.still.standards.stuck(q.race, q.d && q.d.age).put(q.x, q.y - (5.4 + sink) * q.k * S + (1 - fall * fall) * 6, q.z, Math.atan2(-AIR.dir.value.y, AIR.dir.value.x) + (q.yaw - 3.14) * 0.12, q.k * S, q.race, 0, 0.36 + q.a * 0.4 + wob * 0.5, c[0] * 0.26 + 0.02, c[1] * 0.26 + 0.016, c[2] * 0.26 + 0.012, 0, 0, 0, 0, 1e5); continue; }
        P.put(q.x, q.y + (1 - fall * fall) * 11 * S, q.z, q.yaw, S, q.what, q.a + wob, q.b + wob * 0.6 + (1 - fall) * 0.7, c[0] * 0.42 + 0.02, c[1] * 0.42 + 0.016, c[2] * 0.42 + 0.012, q.deep + sink, 0, 0, 0, 1e5);
      }
    },
    clear() { all.length = 0; }, stats() { return { strewn: all.length }; }
  };
}
