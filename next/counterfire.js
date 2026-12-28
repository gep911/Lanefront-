// Lanefront "next" renderer: counter-artillery at work (GEP 2026-12-24: "it protects an area from artillery attacks by destroying
// the artillery shell"; each race in its own way). The sim decides (sim.js ramStep): a 'ram' event is one try at a shell or, for a
// howl, at every shell coming down in the ring; about a third of a second later the shell goes in the air ('shellkill') or flies
// on. In here: the gun, horn or crystal turned to the shells coming in, what it sends up in that third of a second, and the
// burst where the shell was. It reads the game and never writes it.
//   gun     Humanity, Age 4: a stream of tracers         laser   Humanity, Age 5: a beam held on the shell
//   horn    Orcs: a howl, rings of it spreading out      magic   Elves: a mote of light that rises to the shell
//   charge  Dwarves: a charge thrown among the shells, that goes off there whether it stops one or not
import { newLay, wrap, placed } from './gunlay.js';
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, rnd = (a, b) => a + Math.random() * (b - a);
const WATCH = 2.4, TURN = 7, SCAN = 0.9; // s before it lands: it turns to a shell; radians a second; how far it looks about, at rest
const GLOW = { gun: '#ffdf9a', laser: '#ffb648', horn: '#ffb08a', magic: '#c4f6ff', charge: '#ffb45e' };

// S: the sim's api, fx, RAMP: the effects, beam(x0, y0, z0, x1, y1, z1, colour, size), path(p): where the view draws a shell, as a
// function of how far it has flown (0..1), at(b, pivot, yaw, size): a pivot on the field, gun(pool): the turning part, fog: the low fog
export function createCounterfire({ S, fx, RAMP, beam, path, at, gun, fog }) {
  const tries = []; // under way: { r, p, kind, hit, t, T, end: where they meet, k: size }
  const frac = (p, ahead = 0) => clamp(1 - (p.life - ahead) / p.max, 0, 1);
  const spot = (p) => { const f = frac(p); return [p.sx + (p.tx - p.sx) * f, p.sy + (p.ty - p.sy) * f]; };
  const sizeOf = p => clamp(Math.sqrt((p.w.splash || 40) / 45), 0.8, 1.8);

  // the turning part of a building that is not firing: on the shell that lands first in its ring, else looking about (a crystal
  // turns slowly round itself)
  function lay(r, b, pool, x, y, z, yaw, bs, dt, g) {
    r.tf = { pool, x, y, z, yaw, bs, wi: 0 };
    const G = gun(pool); if (!G) return;
    const L = r.lay || (r.lay = newLay()), R = S.coverR(b.def, b.rangeMult), magic = b.def.ram.kind === 'magic';
    if (L.a == null) L.a = 0;
    if (b.cons != null || !(dt > 0)) { r.aux = L.a; return; }
    if (L.hold > 0) { L.hold -= dt; r.aux = L.a; return; }
    let best = null;
    if (!magic) for (const p of g.projs) if (p.side !== b.side && p.life < (best ? best.life : WATCH) && S.shellOf(p.w) && Math.hypot(p.tx - b.x, p.ty - b.y) <= R) best = p;
    if (magic) L.a = wrap(L.a + dt * (0.35 + 0.5 * Math.min(1, r.act || 0) * 6));
    else {
      const q = best && spot(best), v = at(b, G.at, yaw, bs), want = q ? wrap(Math.atan2(-(q[1] - v[1]), q[0] - v[0]) - yaw) : Math.sin(g.t * 0.3 + b.id) * SCAN;
      const off = wrap(want - L.a); L.a = wrap(L.a + clamp(off * (1 - Math.exp(-dt * (best ? 12 : 2))), -TURN * dt, TURN * dt));
    }
    r.aux = L.a;
  }
  function mouth(r) { const t = r.tf, G = t && gun(t.pool); return t ? G ? placed(G.mouth, G.at, r.aux || 0, t.yaw, t.bs, t.x, t.y, t.z) : [t.x, t.y + (t.pool.top || 20) * t.bs, t.z] : null; }

  // a try: e the event, r the building as drawn (its objs entry), vis: the player can see it
  function ram(e, r, vis) {
    if (!r || !r.tf || !e.ps || !e.ps.length) return;
    const first = e.ps[0], q = spot(first), t = r.tf, G = gun(t.pool);
    if (G && r.lay && e.kind !== 'magic') { const v = at(r.o, G.at, t.yaw, t.bs); r.lay.a = r.aux = wrap(Math.atan2(-(q[1] - v[1]), q[0] - v[0]) - t.yaw); r.lay.hold = 0.35; }
    r.act = 1;
    if (!vis) return;
    const m = mouth(r), k = r.o.age >= 5 ? 1.3 : 1;
    if (e.kind === 'horn') { howl(r, m, path(first)(frac(first, e.T)), S.coverR(r.o.def, r.o.rangeMult) / 2, k); return; }
    for (const p of e.ps) tries.push({ r, p, kind: e.kind, hit: p.ramHit, t: 0, T: e.T, end: path(p)(frac(p, e.T)), n: 0, k, side: rnd(-1, 1), up: rnd(8, 18) });
    if (e.kind === 'magic') { fx.flash(m[0], m[1] - 3, m[2], GLOW.magic, 15 * k, 0.2); fx.light(m[0], m[1] + 6, m[2], '#9fe8ff', 1.2, 70, 0.3); fx.motes(m[0], m[1] - 5, m[2], 5, GLOW.magic, 5); }
    if (e.kind === 'charge') { const d = Math.hypot(q[0] - r.o.x, q[1] - r.o.y) || 1; fx.muzzle(m[0], m[1], m[2], (q[0] - r.o.x) / d, (q[1] - r.o.y) / d, 1.7 * k, r.o.age < 5, 1); }
  }
  // the howl: rings of it one after another out of the horns, wider and wider on their way up to the shells, and the dust and fog
  // it blows away on the ground. A ring is a few dozen soft lights that fly apart in a cone (no mesh, so nothing new to compile)
  const howls = [], HOWL = { 4: [[1, 0.8, 0.52], [0.75, 0.36, 0.14]], 5: [[1, 0.52, 0.34], [0.7, 0.1, 0.05]] };
  function howl(r, m, E, R, k) { // R: how far the dust goes, half its reach
    const dx = E[0] - m[0], dy = E[1] - m[1], dz = E[2] - m[2], d = Math.hypot(dx, dy, dz) || 1, dh = Math.hypot(dx, dz) || 1;
    // the way they go (a), and two directions across it (b level, c up)
    const a = [dx / d, dy / d, dz / d], b = [-dz / dh, 0, dx / dh], c = [-a[1] * b[2], a[2] * b[0] - a[0] * b[2], a[1] * b[0]];
    howls.push({ m, a, b, c, d, k, col: HOWL[r.o.age >= 5 ? 5 : 4], t: 0, n: 0 });
    const t = r.tf; fx.ring(t.x, 0.5, t.z, R * 0.12, R * 1.7, 0.7, 0.4, '#e6cfae'); fx.flash(m[0], m[1], m[2], GLOW.horn, 13 * k, 0.16);
    for (let i = 0; i < 9; i++) { const a = rnd(0, Math.PI * 2), q = rnd(14, 26); fx.dust(t.x + Math.cos(a) * q, 1.5, t.z + Math.sin(a) * q, 3, 0.35); }
    if (fog()) fog().blast(t.x, t.z, R * 0.55);
  }

  // each frame, dt: seconds of the battle
  function frame(dt) {
    if (!(dt > 0)) return;
    for (let i = howls.length - 1; i >= 0; i--) {
      const h = howls[i]; h.t += dt;
      while (h.n < 6 && h.t >= h.n * 0.07) {
        const life = 0.55, V = h.d * 1.15 / life, W = 74 * h.k / life, N = 56, r0 = 4 * h.k;
        for (let j = 0; j < N; j++) {
          const q = j / N * Math.PI * 2, cs = Math.cos(q), sn = Math.sin(q), u = i => h.b[i] * cs + h.c[i] * sn, w = [u(0), u(1), u(2)];
          fx.emit({ x: h.m[0] + w[0] * r0, y: h.m[1] + w[1] * r0, z: h.m[2] + w[2] * r0, vx: h.a[0] * V + w[0] * W, vy: h.a[1] * V + w[1] * W, vz: h.a[2] * V + w[2] * W, life, s0: 2.8 * h.k, s1: 19 * h.k, a0: 0.5, a1: 0, c0: h.col[0], c1: h.col[1], drag: 0, grav: 0, str: 0, spin: 0 });
        }
        h.n++;
      }
      if (h.n >= 6) howls.splice(i, 1);
    }
    for (let i = tries.length - 1; i >= 0; i--) {
      const s = tries[i], m = s.r.tf && mouth(s.r); s.t += dt;
      if (!m || s.t > s.T + 0.02) { tries.splice(i, 1); if (m && !s.hit) miss(s); continue; }
      const E = s.end, f = clamp(s.t / s.T, 0, 1), dx = E[0] - m[0], dy = E[1] - m[1], dz = E[2] - m[2], d = Math.hypot(dx, dy, dz) || 1, dh = Math.hypot(dx, dz) || 1;
      if (s.kind === 'gun') { // about 75 rounds a second, there as the shell goes; those that miss it fly on
        for (s.n += dt * 75; s.n >= 1; s.n--) {
          const fly = 0.13 + d / 6000, q = 1 / fly, w = s.hit ? 5 : 12, life = fly * (s.hit ? rnd(1, 1.25) : rnd(1.6, 2.2));
          fx.dart(m[0], m[1], m[2], (dx + rnd(-w, w)) * q, (dy + rnd(-w, w)) * q, (dz + rnd(-w, w)) * q, life, 9, RAMP.fire);
        }
        if (Math.random() < dt * 28) fx.muzzle(m[0], m[1], m[2], dx / dh, dz / dh, 0.9, false, clamp(dy / dh, 0, 1.6), RAMP.fire, Math.random() < 0.3);
      } else if (s.kind === 'laser') { // held on the shell itself as it falls, or just past it
        if (s.p.done) continue;
        const c = path(s.p)(frac(s.p)), o = s.hit ? 0 : 7; c[0] += o * s.side; c[1] += o;
        for (s.n += dt * 45; s.n >= 1; s.n--) beam(m[0], m[1], m[2], c[0], c[1], c[2], GLOW.laser, 1.7 * s.k, 0.4); // (short: the shell moves on)
        fx.flash(m[0], m[1], m[2], '#ffd890', 9 * s.k, 0.06); if (s.hit && Math.random() < dt * 40) { fx.strike(c[0], c[1], c[2], 'ping', 7, RAMP.fire); fx.spark(c[0], c[1], c[2], 1, 40, '#ffd27a'); }
      } else if (s.kind === 'magic') { // a mote of light on a curve up to it, a ribbon of light behind it
        const on = u => { const b = Math.sin(u * Math.PI); return [m[0] + dx * u - dz / dh * b * 26 * s.side, m[1] + dy * u + b * s.up, m[2] + dz * u + dx / dh * b * 26 * s.side]; };
        const n = Math.max(1, Math.ceil((f - s.n) * d / 14)); let a = on(s.n), b = a; // (s.n: how far the ribbon is)
        for (let j = 1; j <= n; j++, a = b) { b = on(s.n + (f - s.n) * j / n); beam(a[0], a[1], a[2], b[0], b[1], b[2], GLOW.magic, 1.5 * s.k, 2); if (Math.random() < 0.25) fx.motes(b[0], b[1], b[2], 1, GLOW.magic, 3); }
        s.n = f; fx.flash(b[0], b[1], b[2], '#ffffff', 8 * s.k, 0.07); fx.flash(b[0], b[1], b[2], '#8fe6ff', 17 * s.k, 0.09);
      } else { // charge: thrown fast, smoke and fire behind it
        const go = dt / s.T, gap = Math.max(8 / fx.thin, go * d / 12), n = Math.max(1, Math.round(go * d / gap)); // (the smoke a shell leaves: view.js shellTrail)
        for (let j = 0; j < n; j++) { const u = clamp(f - go * (j + 0.5) / n, 0, 1); fx.streak(m[0] + dx * u, m[1] + dy * u + Math.sin(u * Math.PI) * 5, m[2] + dz * u, dx / d, dy / d, dz / d, go * d / n, 1.3 * s.k); }
        const x = m[0] + dx * f, y = m[1] + dy * f + Math.sin(f * Math.PI) * 5, z = m[2] + dz * f; fx.flash(x, y, z, '#fff1c8', 7 * s.k, 0.07); fx.flash(x, y, z, GLOW.charge, 16 * s.k, 0.1); // (its fuse)
        beam(x - dx / d * 26, y - dy / d * 26, z - dz / d * 26, x, y, z, GLOW.charge, 1.6 * s.k, 0.8);
      }
    }
  }
  function miss(s) { // what is seen of a try that failed: the charge goes off beside the shell, the mote goes out
    const E = s.end; if (s.kind === 'charge') { fx.airburst(E[0] + 13 * s.side, E[1] + 9, E[2] + rnd(-9, 9), 0.95 * s.k); }
    else if (s.kind === 'magic') fx.motes(E[0] + 6 * s.side, E[1] + 4, E[2], 4, GLOW.magic, 4);
  }

  // a shell stopped: it goes off where it was drawn
  function kill(e) {
    if (!e.p) return;
    const [x, y, z] = path(e.p)(frac(e.p)), k = sizeOf(e.p) * (e.p.w.dmg > 2000 ? 1.25 : 1);
    if (e.kind === 'magic') { // unmade: light, no smoke
      fx.flash(x, y, z, '#ffffff', 13 * k, 0.12); fx.flash(x, y, z, '#8fe6ff', 30 * k, 0.26); fx.strike(x, y, z, 'metal', 20 * k, RAMP.plasma); fx.crackle(x, y, z, 18 * k, 3); fx.motes(x, y, z, 9, GLOW.magic, 9 * k); fx.spark(x, y, z, 7, 46, '#d6f8ff');
    } else if (e.kind === 'horn') { // shaken to pieces: splinters, dust and its powder going up
      fx.airburst(x, y, z, 0.85 * k); fx.chunks(x, y, z, 7, 34, ['#5a5550', '#3d3a38', '#7a6a58']); fx.wave(x, y, z, 5, 34 * k, 0.3, RAMP.fire); fx.spark(x, y, z, 6, 60);
    } else {
      const s = e.kind === 'charge' ? 1.55 : e.kind === 'laser' ? 1.1 : 1.2;
      fx.airburst(x, y, z, s * k); fx.flash(x, y, z, GLOW[e.kind] || GLOW.gun, 20 * s * k, 0.14); fx.spark(x, y, z, 9, 70, '#ffd890'); fx.chunks(x, y, z, 4, 30, ['#4a4744', '#6a5a48']);
    }
    fx.light(x, y, z, e.kind === 'magic' ? '#a8ecff' : '#ffb070', 1.4 * k, 90, 0.2);
  }
  return { lay, ram, kill, frame, reset() { tries.length = howls.length = 0; } };
}
