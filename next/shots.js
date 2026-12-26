// Lanefront "next" renderer: a race's own shots. What a race looses, how it flies, what it leaves behind and how it lands,
// Age by Age (GEP 2026-12-26: the elves' "projectiles must also be reworked into a more magical" look). One file a race
// (shots-elf.js) holds its table; this one draws it. A race without a table, or an Age it leaves out, keeps the common shots.
//
// A race's table: { age: look }, a look being
//   ramp, ramp2   its colours of fire (toon.js RAMP), ramp2 for the odd one in between
//   c, c2, core   its glow, its second colour and the white-hot middle of it (css)
//   bits          what flies off where it strikes: [[piece, css, css...], ...] (PIECES below)
//   spike         what bursts from the ground under a blast or a root spell (a key of the race's models), or null
//   bloom         its blast is all light: { dim: the colour of what no longer shines (linear), haze: how thick its light hangs in the air
//                 after it, spark }. Without one:
//   style         its blast, as in fx.js STY
//   swirl         how strong the whirl of light is that rises out of a blast, leaves: how many more bits it throws
//   pick(kind, w) the model of a shot (a key of the race's models), or null for the common one
//   trails        a model -> what it leaves behind on its way:
//                 { glints: per 100 px flown, ribbon: how wide, helix: how wide, bits: per 100 px, c, c2, size, life,
//                   smoke: burning puffs per 100 px, puff: their size, tint: their two greys, line: the thin smoke line of a lobbed shell }
//   gun           it is loosed with powder and fire, not with light: 1, 2 black powder's white smoke; 3 up smokeless; how hot (shots-dwf.js)
//   wave          how strong the ring of light round a blast is (0.75); embers: how much of a blast rains down burning (0)
//   drip          its rays are molten: drops fall from them
//   own(tools)    for a race whose shots behave in a way of their own (the orcs: smoke and sparks in place of motes and waves of
//                 light): its versions of the functions createShots returns, all of them or some (shots-orc.js LOUD)
// Look only: nothing here is known to the sim.
import { Kit, F, col } from './kit.js';
import { Pool } from './rig.js';
import { ELF, ELF_MODELS } from './shots-elf.js';
import { DWF, DWF_MODELS } from './shots-dwf.js';
import { ORC, ORC_MODELS, ORC_PIECES } from './shots-orc.js';

const LOOKS = { elf: ELF, dwf: DWF, orc: ORC };
export const SHOT_MODELS = { ...ELF_MODELS, ...DWF_MODELS, ...ORC_MODELS };
const rnd = (a, b) => a + Math.random() * (b - a), TAU = Math.PI * 2, HALF = Math.PI / 2, pick = a => a[(Math.random() * a.length) | 0];
export const shotLook = (race, age) => (LOOKS[race] && LOOKS[race][Math.min(5, age || 1)]) || null;

// small pieces that tumble through the air, in the colour they are given: g how fast they fall, d how the air holds them, sway
// (a leaf's), glow (they shine and shrink away; the others lie where they fall)
const PIECES = {
  leaf: { g: 26, d: 2.2, sway: 9, life: [1.1, 2], s: [0.8, 1.35], geo: k => { k.push().sc(1, 1, 0.16).cone(0.62, 1.5, 0, 0, 0, '#ffffff', 4, F.TEAM).cone(0.62, 0.7, 0, 0, 0, '#ffffff', 4, F.TEAM, { rx: Math.PI }).pop(); } },
  shard: { g: 46, d: 0.7, sway: 0, life: [0.45, 0.85], s: [0.7, 1.4], glow: true, geo: k => { k.cone(0.34, 1.35, 0, 0, 0, '#ffffff', 4, F.TEAM | F.GLOW).cone(0.34, 0.55, 0, 0, 0, '#dfe8e8', 4, F.TEAM | F.GLOW, { rx: Math.PI }); } },
  star: { g: 8, d: 2.6, sway: 0, life: [0.5, 1], s: [0.7, 1.3], glow: true, geo: k => { for (let i = 0; i < 4; i++) k.push().rot(0, 0, i * HALF).sc(1, 1, 0.4).cone(0.3, i % 2 ? 0.9 : 1.5, 0, 0, 0, '#ffffff', 4, F.TEAM | F.GLOW).pop(); } },
  rock: { g: 95, d: 0.5, sway: 0, life: [1, 1.9], s: [0.6, 1.5], geo: k => { k.ball(0.62, 0, 0, 0, '#ffffff', 0, F.TEAM); } },
  slag: { g: 74, d: 0.5, sway: 0, life: [0.55, 1.1], s: [0.5, 1.15], glow: true, geo: k => { k.ball(0.46, 0, 0, 0, '#ffffff', 0, F.TEAM | F.GLOW); } },
  scrap: { g: 88, d: 0.8, sway: 0, life: [1, 1.8], s: [0.6, 1.3], geo: k => { k.tbox(0.9, 0.24, 0.3, 0.2, 1.5, 0, -0.7, 0, '#ffffff', F.TEAM | F.METAL); } },
  ...ORC_PIECES
};

export function createShots({ scene, mat, fx, RAMP, pool, share }) {
  const pieces = [], spikes = [], pools = {};
  for (const k in PIECES) { const kit = new Kit(3, { jit: 0.02 }); PIECES[k].geo(kit); pools[k] = new Pool(scene, kit.geometry(), mat, { cap: 64, shadow: false, receive: false }); }
  const K = () => share(); // (the graphics level's share of effects)
  const lin = {}, c = s => lin[s] || (lin[s] = col(s)), dim = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

  // n pieces thrown from a spot at up to `speed`
  function throwBits(L, x, y, z, n, speed, o = {}) {
    for (let i = 0, m = n * Math.max(0.35, K()); i < m; i++) {
      if (m - i < 1 && Math.random() > m - i) break;
      const [kind, ...cols] = pick(L.bits), q = PIECES[kind], a = Math.random() * TAU, e = o.flat ? rnd(0, 0.4) : rnd(0.1, 1.3), sp = rnd(0.35, 1) * speed;
      if (pieces.length > 240) pieces.shift();
      pieces.push({ kind, q, x, y, z, vx: Math.cos(a) * Math.cos(e) * sp + (o.vx || 0), vy: Math.sin(e) * sp + (o.vy || 0), vz: Math.sin(a) * Math.cos(e) * sp + (o.vz || 0), yaw: rnd(0, TAU), rot: rnd(0, 4), sy: rnd(-7, 7), sr: rnd(-6, 6), s: rnd(...q.s) * (o.size || 1), c: c(pick(cols)), t: 0, life: rnd(...q.life), w: rnd(0, TAU) });
    }
  }
  // spikes that shoot out of the ground round a spot, stand a moment and are gone: crystals under a blast, roots under a spell
  function grow(L, x, z, R, n, h, life = 0.9) {
    if (!L.spike) return;
    for (let i = 0, m = Math.max(2, Math.round(n * Math.max(0.5, K()))); i < m; i++) {
      if (spikes.length > 170) spikes.shift();
      const a = i / m * TAU + rnd(-0.4, 0.4), q = Math.sqrt(rnd(0.12, 1)) * R, px = x + Math.cos(a) * q, pz = z + Math.sin(a) * q;
      spikes.push({ key: L.spike, x: px, z: pz, y: fx.groundY ? fx.groundY(px, pz) : 0, yaw: Math.atan2(Math.cos(a), Math.sin(a)), tilt: 0.12 + 0.5 * q / R, s: h * rnd(0.6, 1.15) * (1.15 - 0.45 * q / R), t: -0.12 * q / R - rnd(0, 0.06), life: life * rnd(0.8, 1.2) });
    }
  }
  const glint = (x, y, z, cc, s, life, vx = 0, vy = 0, vz = 0, o) => fx.emit({ x, y, z, vx, vy, vz, life, s0: s, s1: s * 0.3, a0: 1, a1: 0, c0: c(cc), c1: dim(c(cc), 0.6), drag: 1.5, spin: 0, ...o });
  // a streak of light between two points, w wide
  const streak = (a, b, w, cc, life, al = 0.75) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1;
    fx.emit({ x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, z: (a[2] + b[2]) / 2, vx: dx / L * 1e-3, vy: dy / L * 1e-3, vz: dz / L * 1e-3, life, s0: w, s1: w * 0.35, a0: al, a1: 0, c0: c(cc), c1: dim(c(cc), 0.5), drag: 0, str: Math.max(1.01, L * 1.5 / w), spin: 0 }, false);
  };
  // a blast of light instead of fire and smoke (a look with `bloom`): a star flares up, bursts and breaks into shreds that glow to the
  // last, its light runs out over the ground and a haze of it hangs there a while. As wide as fx.js's own blast of the same k
  function bloom(L, x, y, z, k, air) {
    const B = L.bloom, q = Math.sqrt(k), S = 28 * Math.pow(k, 0.74), kl = Math.min(k, 6.4), up = air ? 0 : S * 0.24, life = rnd(0.5, 0.6) * (0.8 + 0.2 * q);
    if (!air && fx.onBlast) fx.onBlast(x, z, S); // (it blows the low fog aside: mist.js)
    fx.flash(x, y + up, z, L.c, S * 0.62, 0.16); fx.flash(x, y + up, z, L.core, S * 0.26, 0.09);
    // (no wider than the blast reaches, and it thins out as light does: a dozen of them at once must not hide the battle. It cools through its
    // colours and comes apart in shreds: paler and paler to the end it lay over the field as one flat, light green patch)
    const burst = (bx, by, bz, s, l, ramp, delay, sheet) => fx.card({ sheet, x: bx, y: by, z: bz, vy: 5 * q, life: l, s0: s * 0.62, s1: s * 1.16, ease: 3, rot: rnd(0, TAU), asp: Math.random() < 0.5 ? -1 : 1, c0: B.dim, c1: B.dim, ramp, heat: [0.1, -0.14], cut: [0.3, 1.12], hold: 0.12, fade: 0.6, a: 1 - 0.07 * kl, wind: 0.2, pull: 0.32, delay });
    burst(x, y + up, z, S * 0.92, life, L.ramp, 0, 'burstA'); burst(x, y + up * 1.1, z, S * 0.64, life * 0.8, L.ramp2, 0.05, 'burstB');
    for (let i = 0, n = k >= 1.8 ? Math.max(2, Math.round(Math.min(6, 2 * q) * K())) : 0, a0 = rnd(0, TAU); i < n; i++) { const a = a0 + i / n * TAU, r = S * rnd(0.24, 0.4); burst(x + Math.cos(a) * r, y + S * rnd(0.08, 0.34), z + Math.sin(a) * r * 0.8, S * rnd(0.34, 0.56), life * rnd(0.7, 0.9), i % 2 ? L.ramp2 : L.ramp, rnd(0.06, 0.22), i % 2 ? 'burstB' : 'burstA'); }
    for (const [s, r, d] of [[1.5, L.ramp, 0], [1.05, L.ramp2, 0.05]]) fx.card({ sheet: 'hit', x, y: y + up, z, life: 0.24 + 0.05 * q, s0: S * s * 0.6, s1: S * s, rot: rnd(0, TAU), cut: [0.36, 0.7], ramp: r, pull: 0.5, delay: d }); // (its rays)
    for (const [s, d] of [[2.1, 0], [1.3, 0.06]]) fx.card({ sheet: 'glint', fps: 0, x, y: y + up, z, life: 0.2, s0: S * s, s1: S * s * 0.45, rot: rnd(-0.2, 0.2) + d * 13, cut: [0.25, 0.8], ramp: L.ramp, pull: 0.9, delay: d }); // (the flare: a star's points)
    for (let i = 0, n = Math.max(2, Math.round(3 * K())); i < n; i++) { const a = rnd(0, TAU), r = S * 0.2; fx.emit({ x: x + Math.cos(a) * r, y: y + up * rnd(0.6, 1.4), z: z + Math.sin(a) * r, vx: Math.cos(a) * 5, vy: rnd(3, 9), vz: Math.sin(a) * 5, life: rnd(0.8, 1.3) * (0.8 + 0.2 * q), s0: S * 0.36, s1: S * 0.8, a0: B.haze, a1: 0, c0: c(i % 2 ? L.c2 : L.c), c1: dim(c(L.c), 0.5), drag: 1.4, spin: 0, delay: 0.08 }, false); }
    if (k >= 1) fx.light(x, y + 14 * q, z, L.c, 0.8 + kl, 90 * q, 0.34 + 0.06 * kl);
    if (!air) { fx.groundGlow(x, y, z, 17 * kl, L.c, 0.5 + 0.1 * kl, 0.42); fx.wave(x, y, z, S * 0.3, S * 1.3, 0.42 + 0.05 * q, L.ramp); }
    fx.spark(x, y + 2 * q, z, 6 * q, 56 * q, B.spark);
    if (k >= 2) fx.addShake(0.25 * (kl - 1), x, y, z);
  }
  // two directions square to a flight, for what winds round it
  const across = (ux, uy, uz) => { const h = Math.hypot(ux, uz) || 1e-3, s = [-uz / h, 0, ux / h]; return [s, [uy * s[2] - uz * s[1], uz * s[0] - ux * s[2], ux * s[1] - uy * s[0]]]; };

  const api = {
    look: shotLook,
    model: (L, kind, w) => (L.pick && L.pick(kind, w)) || null,
    // what a shot leaves behind it between two frames (a: where it was, b: where it is), in the air for `at` px so far
    fly(L, key, a, b, at, busy) {
      const T = L.trails && L.trails[key]; if (!T) return;
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], d = Math.hypot(dx, dy, dz); if (d < 0.01) return;
      const ux = dx / d, uy = dy / d, uz = dz / d, sz = T.size || 1, life = T.life || 0.4, c1 = T.c || L.c, c2 = T.c2 || L.c2;
      if (T.ribbon) streak(a, b, T.ribbon, c1, life, 0.6);
      const [S, U] = across(ux, uy, uz), put = (f, r, w, cc, s, l) => { const q = Math.cos(w) * r, v = Math.sin(w) * r; glint(a[0] + dx * f + S[0] * q + U[0] * v, a[1] + dy * f + S[1] * q + U[1] * v, a[2] + dz * f + S[2] * q + U[2] * v, cc, s, l, (S[0] * q + U[0] * v) * 0.8, (S[1] * q + U[1] * v) * 0.8 + 1.5, (S[2] * q + U[2] * v) * 0.8); };
      if (T.helix) for (let g = Math.ceil(at / 3.2) * 3.2; g < at + d; g += 3.2) for (const s of [0, Math.PI]) put((g - at) / d, T.helix, g * 0.22 + s, s ? c2 : c1, 1.5 * sz, life);
      let n = (T.glints || 0) * d / 100 * busy; while (n > 0) { if (n < 1 && Math.random() > n) break; n--; put(Math.random(), rnd(0.1, 0.9) * sz, rnd(0, TAU), Math.random() < 0.35 ? c2 : c1, rnd(0.9, 1.7) * sz, rnd(0.6, 1.2) * life); }
      if (T.smoke) for (let q = T.smoke * d / 100 * Math.max(0.4, busy); q > 0; q--) { if (q < 1 && Math.random() > q) break; const f = Math.random(); fx.trail(a[0] + dx * f - ux * 3, a[1] + dy * f - uy * 3, a[2] + dz * f - uz * 3, -ux * 10, -uy * 10, -uz * 10, T.puff || 1, null, L.ramp, 1, T.tint); }
      if (T.bits && Math.random() < T.bits * d / 100 * busy) throwBits(L, b[0], b[1], b[2], 1, 5, { vx: ux * 14, vy: uy * 10, vz: uz * 14, size: 0.8 });
    },
    // the light in the hand, at the string or in the mouth of a staff as a shot leaves it
    muzzle(L, x, y, z, ux, uz, big, rise, kind) {
      if (L.gun) { // powder and fire: smoke rolls out after the flash, sparks and gobbets of burning stuff fly ahead of the shot
        const n = kind === 'bullet' && big < 1.5 ? (Math.random() < 0.3 ? 1 : 0) : (2 + L.gun * 0.8) * big;
        fx.muzzle(x, y, z, ux, uz, big * (big < 1.5 ? 1 : 1.15), L.gun < 3, rise, L.ramp, kind !== 'beam');
        for (let i = 0; i < n; i++) { const v = rnd(26, 70) * Math.sqrt(big), s = rnd(-0.4, 0.4); glint(x, y, z, i % 3 ? L.c : L.c2, rnd(0.8, 1.5) * Math.sqrt(big), rnd(0.25, 0.6), (ux - uz * s) * v, (rise + rnd(-0.1, 0.5)) * v, (uz + ux * s) * v, { grav: 55, str: 1.9, drag: 1.4 }); }
        if (big >= 1.5 && L.gun > 3 && Math.random() < 0.8) throwBits(L, x, y, z, 1.5, 24, { vx: ux * 30, vz: uz * 30, size: 0.8 });
        return;
      }
      fx.muzzle(x, y, z, ux, uz, big, false, rise, L.ramp, false);
      if (kind === 'bullet' && big < 1.5) { if (Math.random() < 0.4) glint(x, y, z, L.c2, 1.6, 0.25, ux * 8, 4, uz * 8); return; }
      fx.flash(x, y, z, L.c, 4.5 * big, 0.14); // a ring of light opens round the shot, and motes are drawn after it
      for (let i = 0; i < 5 * big; i++) { const w = i / (5 * big) * TAU, r = 1.6 * big; glint(x + -uz * Math.cos(w) * r, y + Math.sin(w) * r, z + ux * Math.cos(w) * r, i % 2 ? L.c : L.c2, 1.3 * Math.sqrt(big), 0.35, ux * 22 - uz * Math.cos(w) * 9, Math.sin(w) * 9 + 2, uz * 22 + ux * Math.cos(w) * 9); }
    },
    release(L, x, y, z) { if (Math.random() < 0.6) glint(x, y, z, L.c, 2.4, 0.16); if (Math.random() < 0.3) glint(x, y, z, L.c2, 1.2, 0.4, rnd(-4, 4), rnd(3, 8), rnd(-4, 4)); }, // (an arrow off the string: hardly anything)
    // a shot too fast to see fly: a dart of light with a glint or two shaken off it
    dart(L, x, y, z, vx, vy, vz, T, len) { fx.dart(x, y, z, vx, vy, vz, T, len, Math.random() < 0.25 ? L.ramp2 : L.ramp, c(L.c)); if (len > 9 || Math.random() < 0.25) { const f = rnd(0.2, 0.8); glint(x + vx * T * f, y + vy * T * f, z + vz * T * f, L.c2, 1.3, 0.35, 0, 3, 0, { delay: T * f }); } },
    // a ray: a coloured sheath round a white core, two threads of motes winding along it
    beam(L, a, b, size, big) {
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], len = Math.hypot(...d) || 1, u = d.map(v => v / len);
      streak(a, b, size * 2.8, L.c, 0.2, 0.9); streak(a, b, size * 1.7, L.c2, 0.13, 0.7); streak(a, b, size, L.core, 0.1, 1);
      const [S, U] = across(...u), n = Math.min(big ? 30 : 8, len / (big ? 7 : 24)) * K(), r = size * (big ? 1.1 : 0.8);
      for (let i = 0; i < n; i++) { const f = (i + Math.random()) / n, w = f * len * 0.09 + (i % 2) * Math.PI, q = Math.cos(w) * r, v = Math.sin(w) * r, o = [0, 1, 2].map(j => S[j] * q + U[j] * v); glint(a[0] + d[0] * f + o[0], a[1] + d[1] * f + o[1], a[2] + d[2] * f + o[2], i % 2 ? L.c : L.c2, big ? 1.9 : 1.2, rnd(0.25, big ? 0.6 : 0.35), o[0] * 3, o[1] * 3 + 2, o[2] * 3); }
      fx.strike(b[0], b[1], b[2], 'ping', big ? 11 : 5, L.ramp); fx.flash(b[0], b[1], b[2], L.c, big ? 12 : 6, 0.14);
      if (big || Math.random() < 0.2) throwBits(L, b[0], b[1], b[2], big ? 4 : 1, big ? 34 : 18);
      if (L.drip) for (let i = 0, m = Math.min(big ? 12 : 2, len / 16) * K(); i < m; i++) { const f = Math.random(); glint(a[0] + d[0] * f, a[1] + d[1] * f, a[2] + d[2] * f, i % 2 ? L.c : L.c2, rnd(0.9, 1.6), rnd(0.35, 0.7), u[0] * 9, rnd(0, 6), u[2] * 9, { grav: 60, str: 1.7, drag: 0.6 }); }
    },
    // where a shot strikes home: a burst of its light and a few pieces; heavy: how heavy (0: a small one), steel: on armour
    strike(L, x, y, z, heavy, steel, deflect) {
      const ramp = Math.random() < 0.3 ? L.ramp2 : L.ramp;
      if (!heavy) { if (Math.random() < 0.5) { fx.strike(x, y, z, 'ping', steel ? 5 : 4.2, ramp); if (Math.random() < 0.5) throwBits(L, x, y, z, 1, 16); if (Math.random() < 0.5) glint(x, y, z, L.c2, 1.4, 0.4, rnd(-8, 8), rnd(4, 14), rnd(-8, 8)); } return; }
      fx.flash(x, y, z, L.c, (deflect ? 6 : 10) * heavy, 0.1); fx.strike(x, y, z, deflect ? 'ping' : 'metal', (deflect ? 9 : 13) * heavy, ramp); fx.spark(x, y, z, deflect ? 5 : 4, 50 * heavy, L.c);
      throwBits(L, x, y, z, deflect ? 2 : 5 * heavy, 38 * Math.sqrt(heavy));
      if (!deflect) { for (let i = 0; i < 5; i++) glint(x, y, z, i % 2 ? L.c : L.c2, 1.8 * heavy, rnd(0.35, 0.7), rnd(-16, 16), rnd(4, 24), rnd(-16, 16)); if (heavy > 1.1) fx.light(x, y + 12, z, L.c, 0.8 * heavy, 50, 0.18); }
    },
    // a blast on the ground: its own fire, a wave of light, spikes out of the ground, pieces and motes (as wide as the common one)
    blast(L, x, y, z, k, o = {}) {
      const q = Math.sqrt(k), kk = Math.min(k, 6);
      if (L.bloom) bloom(L, x, y, z, k, !!o.air); else fx.blast(x, y, z, k, { style: L.style, chunks: false, flash: L.core, air: o.air });
      if (!o.air) { fx.ring(x, y + 0.3, z, 6 * q, 40 * Math.pow(k, 0.74), 0.4 + 0.06 * q, L.wave != null ? L.wave : 0.75, L.c, true); if (k > 0.75) grow(L, x, z, 13 * Math.pow(k, 0.74), 3 + 3.2 * q, 5.5 + 3.6 * q, 0.8 + 0.12 * q); }
      throwBits(L, x, y + 3 * q, z, (4 + 5 * q) * (L.leaves || 1), 34 + 16 * q, { size: 0.9 + 0.25 * q });
      if (L.embers) fx.embers(x, y + 3 * q, z, 7 * q * L.embers, 32 * q, L.c2);
      if (L.swirl) for (let i = 0, n = Math.round((10 + 8 * q) * L.swirl * K()), a0 = rnd(0, TAU); i < n; i++) { const u = i / n, a = a0 + u * 9 + (i % 2) * Math.PI, r = (13 - 8 * u) * q; glint(x + Math.cos(a) * r, y + (1 + 17 * u) * q, z + Math.sin(a) * r, i % 2 ? L.c : L.c2, rnd(1.7, 2.6) * (0.7 + 0.3 * q), 0.55, -Math.sin(a) * 20 * q, 9 * q, Math.cos(a) * 20 * q, { str: 2.4, drag: 0.6, delay: 0.05 + 0.4 * u }); } // (two threads of light that wind up out of the ground)
      for (let i = 0, n = 5 + 5 * kk; i < n; i++) { const a = rnd(0, TAU), r = rnd(0.1, 1) * 13 * q; glint(x + Math.cos(a) * r, y + rnd(1, 6) * q, z + Math.sin(a) * r, i % 3 ? L.c : L.c2, rnd(1.3, 2.3) * (0.8 + 0.2 * q), rnd(0.6, 1.4), Math.cos(a) * 6, rnd(12, 26) * q, Math.sin(a) * 6, { str: 1.8, drag: 1.1, delay: rnd(0, 0.15) }); } // (motes that rise out of it)
    },
    airburst(L, x, y, z, s) {
      fx.strike(x, y, z, 'metal', 17 * s, L.ramp); fx.strike(x, y, z, 'metal', 11 * s, L.ramp2); fx.flash(x, y, z, L.c, 15 * s, 0.16); throwBits(L, x, y, z, 4 * s, 40, {});
      for (let i = 0; i < 9 * s; i++) { const a = rnd(0, TAU), e = rnd(-1.2, 1.2); glint(x, y, z, i % 2 ? L.c : L.c2, 1.9 * s, rnd(0.3, 0.7), Math.cos(a) * Math.cos(e) * 40 * s, Math.sin(e) * 40 * s, Math.sin(a) * Math.cos(e) * 40 * s, { drag: 3, str: 2.2 }); }
    },
    // a root spell: thorns or crystals out of the ground all over it, a wave of light, motes and leaves
    root(L, x, y, z, R) {
      grow(L, x, z, R * 0.92, 9 + R / 5, 9, 1.5); fx.wave(x, y, z, R * 0.3, R * 2, 0.5, L.ramp); fx.groundGlow(x, y, z, R * 1.1, L.c, 0.7, 0.35);
      for (let i = 0; i < 16; i++) { const a = rnd(0, TAU), q = Math.sqrt(Math.random()) * R, px = x + Math.cos(a) * q, pz = z + Math.sin(a) * q; glint(px, (fx.groundY ? fx.groundY(px, pz) : y) + 1, pz, i % 3 ? L.c : L.c2, rnd(1.1, 1.8), rnd(0.6, 1.2), 0, rnd(8, 18), 0, { str: 2 }); if (i % 2) throwBits(L, px, y + 3, pz, 1, 14); }
    },
    // a puff out of a pipe on its back, r px wide, go: on the move, (bx, bz): astern
    vent(L, x, y, z, r, go, bx, bz) { fx.exhaust(x, y, z, bx * 4 + rnd(-1, 1), rnd(5, 9), bz * 4 + rnd(-1, 1), rnd(1, 1.7), 1.7 * r, 7.5 * r, 0.42, L.soot || [0.09, 0.085, 0.08]); },
    step(dt) {
      for (const k in pools) pools[k].begin();
      for (let i = pieces.length - 1; i >= 0; i--) {
        const p = pieces[i], q = p.q; p.t += dt; if (p.t >= p.life) { pieces.splice(i, 1); continue; }
        const g = fx.groundY ? fx.groundY(p.x, p.z) + 0.3 : 0.3, u = p.t / p.life;
        if (p.y > g || p.vy > 0) { const d = Math.max(0, 1 - q.d * dt); p.vx *= d; p.vz *= d; p.vy = p.vy * d - q.g * dt; p.x += (p.vx + (q.sway ? Math.sin(p.t * 7 + p.w) * q.sway : 0)) * dt; p.y += p.vy * dt; p.z += (p.vz + (q.sway ? Math.cos(p.t * 6 + p.w) * q.sway : 0)) * dt; p.yaw += p.sy * dt; p.rot += p.sr * dt; if (p.y < g) { p.y = g; if (q.glow) { p.vy *= -0.4; p.vx *= 0.6; p.vz *= 0.6; } else p.vx = p.vy = p.vz = 0; } }
        pools[p.kind].put(p.x, p.y, p.z, p.yaw, p.s * (q.glow ? 1 - u * u : u > 0.75 ? (1 - u) * 4 : 1), 0, 0, 0, p.c[0], p.c[1], p.c[2], 0, 0, p.rot, 0, 1e5);
      }
      for (const k in pools) pools[k].end();
      for (let i = spikes.length - 1; i >= 0; i--) {
        const s = spikes[i]; s.t += dt; if (s.t < 0) continue; if (s.t >= s.life) { spikes.splice(i, 1); continue; }
        const up = Math.min(1, s.t / 0.11), out = Math.max(0, (s.t - s.life + 0.3) / 0.3), h = up * (2 - up) * (1 - out * out); // up in a tenth of a second, a moment of standing, then down and gone
        pool(s.key).put(s.x, s.y - (1 - h) * s.s * 0.9, s.z, s.yaw, s.s * (0.45 + 0.55 * h) / 10, 0, 0, 0, 1, 1, 1, 0.35 * (1 - up) + 0.1, 0, s.tilt / HALF, 0, 1e5);
      }
    },
    clear() { pieces.length = spikes.length = 0; },
    stats: () => ({ pieces: pieces.length, spikes: spikes.length })
  };
  // a look with functions of its own (own) goes by those, the others by the ones above
  const mine = new Map(), by = L => { if (!L.own) return api; if (!mine.has(L.own)) mine.set(L.own, { ...api, ...L.own({ fx, share: K, rnd, streak, glint, throwBits, c }) }); return mine.get(L.own); }, out = { ...api };
  for (const f of ['fly', 'muzzle', 'release', 'dart', 'beam', 'strike', 'blast', 'airburst', 'root', 'vent']) out[f] = (L, ...a) => by(L)[f](L, ...a);
  return out;
}
