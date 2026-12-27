// Empires Front 3D view: the colours that go with whoever leads (2026-12-27, critics on every battle: "no silhouette survives", "a row outshone by a barn"; Call of Duty has one hero in every picture).
// A commander and a champion carry a tall standard on their backs, over all heads; riders have a pennon behind the saddle, tanks fly a small one on an aerial. It is one low model for all of
// them (one draw call) with a material of its own: heavy cloth. It rolls in the wind from the pole to its tail and its light comes from the slope of those very waves, pixel by pixel; it is woven, has a pale
// border with a stitched hem and the sign of its people painted on; its tail is torn, holed and black with smoke; and the low sun shines through it.
//   standards.put(r, d, x, y, z, s, c)   r: the view's record of the unit, d: its definition, s: how large it is drawn, c: its side's colour
import * as THREE from 'three/webgpu';
import { Fn, abs, atan, attribute, cos, dFdx, dFdy, float, floor, fract, length, max, min, mix, mx_noise_float, normalLocal, normalView, normalize, positionLocal, positionWorld, select, sin, smoothstep, step, texture, time, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { LitMaterial } from './light.js';
import { fogged, seenAt } from './rig.js';
import { AIR, windAt } from './air.js';
import { bumped, stuff } from './near.js';

const TOP = 30, LONG = 12.4, HIGH = 7.4, N = 26, J = 7; // px: the pole's top, the cloth's length and height; its squares
function geometry() {
  const P = [], Q = [], U = [], C = [], I = [];
  const v = (p, n, u, c) => { P.push(...p); Q.push(...n); U.push(...u); C.push(...c); return P.length / 3 - 1; };
  // a round rod from y0 to y1, r0 and r1 thick; k: 0 wood, 0.25 brass, 0.5 iron (vcol.w)
  const rod = (x0, y0, x1, y1, r0, r1, c, k, n = 7) => { const at = [], dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy), ax = dx / l, ay = dy / l; for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2, s = Math.cos(a), z = Math.sin(a), nx = ay * s, ny = -ax * s; at.push(v([x0 + nx * r0, y0 + ny * r0, z * r0], [nx, ny, z], [i / n, 0], [...c, k]), v([x1 + nx * r1, y1 + ny * r1, z * r1], [nx, ny, z], [i / n, l], [...c, k])); } for (let i = 0; i < n; i++) { const a = at[i * 2], b = at[i * 2 + 1], d = at[i * 2 + 2], e = at[i * 2 + 3]; I.push(a, b, d, d, b, e); } };
  rod(0, 6, 0, TOP, 0.34, 0.27, [0.13, 0.085, 0.05], 0); rod(0, TOP - 0.3, 0, TOP + 0.5, 0.62, 0.5, [0.5, 0.34, 0.12], 0.25); rod(0, TOP + 0.5, 0, TOP + 1.5, 0.3, 0.62, [0.34, 0.35, 0.37], 0.5, 5); rod(0, TOP + 1.5, 0, TOP + 3.9, 0.62, 0.02, [0.42, 0.43, 0.45], 0.5, 5);
  rod(-0.9, TOP - 0.7, 3.2, TOP - 0.6, 0.2, 0.16, [0.13, 0.085, 0.05], 0, 5); // (the yard it is laced to, so that its head stands stiff)
  const first = P.length / 3; for (let i = 0; i <= N; i++) for (let j = 0; j <= J; j++) v([0.2 + i / N * LONG, TOP - 0.9 - j / J * HIGH, 0], [0, 0, 1], [i / N, j / J], [1, 1, 1, 1]);
  for (let i = 0; i < N; i++) for (let j = 0; j < J; j++) { const a = first + i * (J + 1) + j, b = a + 1, c = a + J + 1, d = c + 1; I.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry(); for (const [k, a, w] of [['position', P, 3], ['normal', Q, 3], ['uv', U, 2], ['vcol', C, 4]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, w));
  g.setIndex(I); g.userData.attrs = ['position', 'normal', 'uv', 'vcol']; g.userData.tris = I.length / 3; return g;
}

const rotY = (v, a) => vec3(v.x.mul(cos(a)).add(v.z.mul(sin(a))), v.y, v.z.mul(cos(a)).sub(v.x.mul(sin(a))));
// the cloth at (u along, v down): how far it stands out to the side (px) and its slope along u and v. ph: its own beat, W: the wind
const wave = (u, v, ph, W) => {
  const k = u.add(0.02).sqrt().mul(LONG * 0.092).mul(W.mul(0.4).add(0.75)).toVar(), a = u.mul(8.2).add(v.mul(1.5)).sub(time.mul(4.1)).add(ph).toVar(), b = u.mul(16.5).sub(v.mul(2.6)).sub(time.mul(7.4)).add(ph.mul(1.7)).toVar(), q = k.mul(W.mul(0.3).add(0.2)).toVar(), hung = u.oneMinus().mul(u.oneMinus()).mul(0.34).toVar();
  const rise = k.mul(0.5).div(u.add(0.02));
  return vec4(k.mul(sin(a)).add(q.mul(sin(b))).add(hung.mul(sin(v.mul(17)))), rise.mul(sin(a)).add(k.mul(8.2).mul(cos(a))).add(q.mul(16.5).mul(cos(b))), k.mul(1.5).mul(cos(a)).sub(q.mul(2.6).mul(cos(b))).add(hung.mul(17).mul(cos(v.mul(17)))), 0);
};
function flagMaterial() {
  const m = new LitMaterial({ side: THREE.DoubleSide }); m.quiet = 0; const iA = attribute('iA', 'vec4'), iB = attribute('iB', 'vec4'), iC = attribute('iC', 'vec4'), vc = attribute('vcol', 'vec4');
  const ph = iA.x.mul(0.21).add(iA.z.mul(0.17)), cloth = step(0.75, vc.w);
  m.positionNode = Fn(() => {
    const p = positionLocal.toVar(), n = normalLocal.toVar(), W = windAt(iA.xyz).toVar(), w = wave(uv().x, uv().y, ph, W).toVar(), u = uv().x;
    // (it is heavy: it hangs lower the further from the pole, less so in a gust, and what stands in waves is shorter)
    const out = vec3(p.x.sub(u.mul(LONG * 0.1)), p.y.sub(u.mul(u).mul(LONG * 0.3).mul(W.mul(-0.35).add(1))).sub(sin(u.mul(5).sub(time.mul(2.6)).add(ph)).mul(u).mul(0.5)), w.x);
    n.assign(mix(n, normalize(vec3(w.y.div(-LONG), w.z.div(HIGH), 1)), cloth)); p.assign(mix(p, out, cloth));
    p.assign(vec3(p.x.mul(cos(iB.w)).sub(p.y.mul(sin(iB.w))), p.x.mul(sin(iB.w)).add(p.y.mul(cos(iB.w))), p.z)); // (iB.w: how far it leans, rad: one that is left stuck in the ground, strewn.js)
    normalLocal.assign(rotY(n, iA.w)); return rotY(p, iA.w).mul(iB.x).add(iA.xyz);
  })();
  const own = varying(vec4(iC.xyz, iB.y.add(0.25).add(iB.z.mul(8))), 'vFlag'), V = varying(vec4(vc.xyz, vc.w), 'vWood'), isCloth = step(0.75, V.w).toVar(), st = uv(), race = own.w.sub(floor(own.w.div(8)).mul(8)).toVar();
  // where on the cloth, in the metres of the men under it
  const q = vec2(st.x.mul(LONG), st.y.oneMinus().mul(HIGH)).toVar(), page = texture(stuff()), at = q.div(7.2), s = page.sample(at.div(0.62)).toVar(), h1 = page.sample(at.div(0.62)).bias(float(1.5)).toVar(), wide = page.sample(at.div(1.35).add(0.31)).bias(float(1)).toVar(), rag = page.sample(at.div(2.1).add(vec2(race.mul(0.13), 0.6))).toVar();
  const px = max(length(dFdx(q)), length(dFdy(q))).toVar(), e = px.mul(0.7).add(0.03), on = d => smoothstep(e.negate(), e, d); // (px: how much cloth a pixel covers)
  // its sign, painted by hand: the sun of men, the leaf of the elves, the peaks of the dwarves, the claw of the orcs
  const p = vec2(q.x.sub(LONG * 0.33), q.y.sub(HIGH * 0.5)).div(HIGH * 0.36).toVar(), r = length(p).toVar(), ang = atan(p.y, p.x), one = HIGH * 0.36, sharp = d => on(d.mul(one));
  const ray = abs(fract(ang.mul(8 / 6.2832)).sub(0.5)).mul(2), sun = max(sharp(float(0.44).sub(r)), sharp(ray.mul(0.52).add(0.5).sub(r)).mul(sharp(r.sub(0.53))));
  const rib = sharp(abs(p.x.add(p.y.mul(0.12))).sub(0.045)), leaf = sharp(cos(p.y.mul(1.5)).mul(0.56).sub(abs(p.x))).mul(sharp(float(0.98).sub(abs(p.y)))).mul(rib).mul(sharp(abs(fract(p.y.add(abs(p.x).mul(-0.8)).mul(2.2)).sub(0.5)).sub(0.07).mul(0.5)).mul(0.6).add(0.4));
  const peak = (x, h, k) => sharp(float(h).sub(abs(p.x.sub(x)).mul(k)).sub(p.y).mul(0.6)), peaks = max(max(peak(0, 0.85, 1.7), max(peak(-0.62, 0.3, 1.6), peak(0.62, 0.3, 1.6))).mul(sharp(p.y.add(0.42))), sharp(float(0.09).sub(abs(p.y.add(0.68)))).mul(sharp(float(0.95).sub(abs(p.x)))));
  const claw = k => sharp(float(0.15).mul(p.y.mul(p.y).oneMinus()).sub(abs(p.x.sub(k).add(p.y.mul(0.32)).sub(p.y.mul(p.y).mul(0.16))))).mul(sharp(float(1).sub(abs(p.y)))), claws = max(claw(-0.5), max(claw(0.02), claw(0.54)));
  const sign = select(race.lessThan(0.5), sun, select(race.lessThan(1.5), leaf, select(race.lessThan(2.5), peaks, claws))).mul(smoothstep(0.14, 0.3, rag.g.mul(0.5).add(s.b.mul(0.25)).add(rag.a.mul(0.3)))).toVar(); // (the paint has come off in places)
  // a pale border, a dark line of stitches inside it; the hem is folded over: it stands out
  const rim = min(min(q.y, q.y.oneMinus().add(HIGH - 1)), q.x.add(0.1)).toVar(), border = on(rim.sub(0.62)).oneMinus().toVar(), stitch = smoothstep(0.1, 0.02, abs(rim.sub(0.86)).sub(px.mul(0.2))).mul(step(0.35, fract(q.x.add(q.y).mul(1.7)))).toVar();
  const linen = select(race.greaterThan(2.5), vec3(0.3, 0.215, 0.115), vec3(0.4, 0.355, 0.255)).toVar(), dye = own.xyz.mul(mix(float(0.92), float(0.62), rag.a.sub(0.5).mul(2.2).add(0.5).clamp(0, 1))).toVar();
  let c = mix(dye, linen, max(border.mul(0.92), sign)); c = mix(c, c.mul(0.35), stitch);
  c = c.mul(s.b.sub(0.5).mul(0.8).mul(smoothstep(0.32, 0.1, px)).add(1)).mul(wide.a.sub(0.5).mul(0.9).add(1));
  // sun and rain have bleached its upper half, smoke has blackened its tail
  const dot3 = c.x.mul(0.3).add(c.y.mul(0.59)).add(c.z.mul(0.11)); c = mix(c, mix(vec3(dot3), c, 0.6).mul(1.25), smoothstep(0.55, 0.15, st.y).mul(0.4));
  const burnt = smoothstep(0.6, 1.12, st.x.add(rag.a.sub(0.5).mul(0.6)).add(s.g.sub(0.5).mul(0.25))).toVar(); c = mix(c, vec3(0.03, 0.026, 0.024), burnt.mul(0.62));
  // the torn end: a swallow's tail cut out of it, frayed; and holes with charred edges
  const cut = st.x.add(rag.a.sub(0.5).mul(0.3)).add(s.b.sub(0.5).mul(0.1)).add(abs(st.y.sub(0.5)).mul(-0.5)).toVar(), hole = (x, y, w) => vec2(q.x.sub(x * LONG), q.y.sub(y * HIGH).mul(1.2)).length().add(rag.g.sub(0.5).mul(2.6)).add(rag.a.sub(0.5).mul(1.6)).sub(w), holes = min(min(hole(0.7, 0.72, 0.75), hole(0.58, 0.22, 0.5)), hole(0.86, 0.4, 0.62)).toVar();
  const gone = max(smoothstep(0.725, 0.735, cut), step(holes, 0)).toVar(); c = mix(c, vec3(0.012, 0.01, 0.009), max(smoothstep(0.42, 0, holes), smoothstep(0.66, 0.73, cut)).mul(0.85));
  // the pole: worn wood, brass, iron
  const grain = mx_noise_float(vec3(st.x.mul(6), st.y.mul(0.5), 1)), pole = V.xyz.mul(grain.mul(0.5).add(0.95));
  m.opacityNode = mix(float(1), gone.oneMinus(), isCloth); m.alphaTest = 0.5; m.holes = true;
  m.colorNode = fogged(mix(pole, c, isCloth).toVar(), seenAt(positionWorld));
  m.leaf = isCloth.mul(burnt.mul(-0.8).add(1)).mul(0.62); m.thru = mix(vec3(1.5), own.xyz.div(max(own.x, max(own.y, own.z)).add(0.02)).add(0.35).mul(1.9), 0.8); // (what comes through it has its colour)
  m.roughnessNode = mix(float(0.5), float(0.94), isCloth); m.metalnessNode = float(0); m.steel = step(0.2, V.w).mul(isCloth.oneMinus()).mul(0.8); m.sober = true; m.drinks = 0.7;
  m.normalNode = normalize(bumped(h1.b.sub(0.5).mul(0.11).mul(smoothstep(0.32, 0.1, px)).add(wide.a.sub(0.5).mul(1.5)).add(border.mul(0.16)).add(sign.mul(0.05)).mul(isCloth), normalView, 1));
  return m;
}

const OWN = new Set(['orc_chieftain', 'dwf_holdmarshal']); // (whose own model carries one already)
const RACES = { elf: 1, dwf: 2, orc: 3 };
export function createStandards(pools) {
  return {
    put(r, d, x, y, z, s, c) {
      const lead = d.commander ? 1 : 0, ride = !lead && d.cls === 'cav'; if (lead ? OWN.has(r.o.key) : ride ? d.scout : d.cls !== 'arm') return;
      const W = AIR.dir.value, fx = W.x * 16 - r.wx, fz = W.y * 16 - r.wy, tall = Math.max(10, (r.hd || y + 13 * s) - y), cs = Math.cos(r.yaw), sn = Math.sin(r.yaw);
      // (a leader's stands on his back, a head and a half over him; a rider's just over his helmet; a tank's on an aerial behind its hatch: further out it stood in the air behind the short hulls)
      const car = d.cls === 'veh', k = lead ? car ? 0.62 : Math.min(2.4, Math.max(0.8, (tall + 11) / TOP)) : ride ? 0.48 * s : 0.36 * s, R = (d.r || 8), back = lead ? (d.cls === 'arm' ? R * 0.5 : R * 0.34) * s : R * (ride ? 0.42 : 0.36) * s, aside = lead ? 0 : R * (ride ? 0.2 : 0.22) * s, lift = lead ? tall + (car ? 7 : 11) - TOP * k : ride ? tall + 4.5 * s - TOP * k : tall * 0.8 - 9 * k;
      pools.still.get('standard', () => ({ geo: geometry(), mat: flagMaterial() })).put(x - cs * back + sn * aside, y + lift, z + sn * back + cs * aside, Math.atan2(-fz, fx), k, RACES[String(r.o.key).slice(0, 3)] || 0, lead, 0, c[0] * 0.6, c[1] * 0.6, c[2] * 0.6, 0, 0, 0, 0, 1e5);
    }
  };
}
