// Lanefront "next" renderer: the life of the base (GEP 2026-12-26: "This game feels flat and dead. Make it feel juicy."). Whatever
// the player does gets an answer in motion, light and sound: a building drops from the hand and stamps on the ground, jolts under
// the hammers, springs up when it is done and at every level, squads jump out of its door, a sold one is taken down into coins, a new
// Age breaks out of the HQ as a golden wave that makes the whole base hop, and a match ends at the fallen HQ, not behind a panel.
//
// Only how things are drawn: how far a model is stretched and lifted, and effects of fx.js. No model, material or rule changes, and
// the camera never shakes. The clock is real time (at 4x speed a building still springs at its own pace) and stands still in a pause.
// With reduced motion (calm) nothing springs, hops or glides; light and sound stay. view.js asks: bld() for each building,
// born() for each unit on its way out, frame() once a picture. The sounds are next/juice.js's.
import { scaffoldGeometry } from './buildings.js';
import { col } from './kit.js';

const TAU = Math.PI * 2, rnd = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const smooth = e => { e = clamp(e, 0, 1); return e * e * (3 - 2 * e); };
const outBack = (e, s = 2.2) => { e = clamp(e, 0, 1) - 1; return 1 + (s + 1) * e * e * e + s * e * e; }; // past the mark and back
// (light is added to what is behind it: over the pale low fog a pale gold would only be white)
const GOLD = '#ffc238', PALE = '#ffe2a0', WOOD = ['#9a7652', '#b89466', '#6b4a30'], COINS = ['#ffcf4a', '#ffe28a', '#e0a21e'], STEEL = ['#8d949c', '#5c636b', '#b0b6bd'];
// the spring a building stands on: K how stiff (some 3 swings a second), C how soon it settles, G how fast it falls after a hop
const K = 270, C = 8.4, G = 420;
export const HIT = 1.05; // seconds from the click to the blow of an Age up: the fanfares land there (tools/bake-juice-sfx.py)
const DROP = 0.15, WAVE = 620, LAST = 1; // a placed building's fall (s); how fast (px/s) and how long (s) the golden wave runs

export function createLively({ S, fx, world, X, Z, objs, pools, cam, screen, ghost, me, seat, fog, warm }) {
  const J = () => window.LF_JUICE || null;
  let calm = false, game = null, first = true, lastU = 0, rt = 0, now = 0, hamAt = 0, hopSnd = 0, squadAt = 0, no = -9;
  const waves = [], gone = [], hqAt = new Map();
  const gy = (x, z) => world.hS(x + S.W / 2, z + S.MID);
  // a sound at a spot of the field: as loud as the camera is near, from the side it is seen on (screen: where a spot is, -1..1)
  function say(name, x, z, o = {}) {
    const j = J(); if (!j || !j.play) return;
    const q = screen(x + S.W / 2, z + S.MID, 10), off = q.behind ? 3 : Math.max(0, Math.max(Math.abs(q.x), Math.abs(q.y)) - 1);
    const near = o.far ? 1 : clamp(Math.pow(520 / Math.max(200, cam.dist), 0.6), 0.45, 1.15), g = near * Math.max(o.far ? 0.8 : 0, 1 - off * 1.4); if (g < 0.05) return;
    j.play(name, { gain: g * (o.gain || 1), pan: clamp(q.x, -1, 1) * 0.6, rate: o.rate, soft: off > 0 });
  }
  const mine = b => b.pl === seat(), ours = b => b.side === me();
  const heavy = age => age >= 3 ? 'M' : 'W';

  // ---------------------------------------------------------------- the spring
  // p: x how far it is stretched (1: as built), v its speed, h how high it is off the ground, u its speed up, rest: where it settles
  const springOf = r => r.sp || (r.sp = { x: 1, v: 0, h: 0, u: 0, rest: 1, on: false, s: 1, st: 1, land: 0 });
  // v > 0 throws it up tall, v < 0 presses it flat; hop: its speed off the ground. Bigger models move less
  function kick(r, v, hop = 0) {
    if (!r || calm) return; const p = springOf(r), m = 1 / (0.6 + (r.top || 30) / 75);
    p.v = clamp(p.v + v * m, -9, 9); if (hop) p.u = Math.max(p.u, hop * Math.sqrt(m)); p.on = true;
  }
  function swing(p, dt) {
    if (!p.on) return; const n = Math.max(1, Math.ceil(dt * 120)), q = dt / n; p.land = 0;
    for (let i = 0; i < n; i++) {
      p.v += (-K * (p.x - p.rest) - C * p.v) * q; p.x += p.v * q;
      if (p.h > 0 || p.u > 0) { p.u -= G * q; p.h += p.u * q; if (p.h <= 0) { const hit = -p.u; p.h = 0; p.land = Math.max(p.land, hit); p.v -= hit * 0.045; p.u = hit > 60 ? hit * 0.26 : 0; } }
    }
    p.x = clamp(p.x, 0.6, 1.45);
    if (Math.abs(p.x - p.rest) < 0.0015 && Math.abs(p.v) < 0.03 && p.h <= 0 && p.u <= 0) { p.x = p.rest; p.v = 0; if (p.rest === 1) p.on = false; }
    const k = Math.sqrt(p.x); p.s = 1 / k; p.st = p.x * k; // (as much thinner as it is taller)
  }

  // ---------------------------------------------------------------- light and dust used by several
  const lin = c => col(c);
  // effects run on the battle's clock, these ones on real time: at 4x speed they last as long and fly as far as at 1x (T: how much
  // faster the battle's clock runs now)
  let T = 1;
  function emit(o, thin) { if (T !== 1) { o.life *= T; o.vx = (o.vx || 0) / T; o.vy = (o.vy || 0) / T; o.vz = (o.vz || 0) / T; if (o.grav) o.grav /= T * T; o.drag = (o.drag != null ? o.drag : 0.6) / T; if (o.delay) o.delay *= T; } fx.emit(o, thin); }
  const puff = (x, y, z, vx, vy, vz, life, s0, s1, a, c) => fx.exhaust(x, y, z, vx / T, vy / T, vz / T, life * T, s0, s1, a, c);
  const ring = (x, y, z, r0, r1, life, a, c, glowing) => fx.ring(x, y, z, r0, r1, life * T, a, c, glowing), flash = (x, y, z, c, size, life) => fx.flash(x, y, z, c, size, life * T);
  const pool = (x, y, z, r, c, life, a) => fx.sheen(x, y, z, r, c, life * T, a), light = (x, y, z, c, k, r, life) => fx.light(x, y, z, c, k, r, life * T);
  const far = () => clamp(cam.dist / 480, 0.9, 2); // from far off small lights are drawn bigger, or nobody would see them
  // a ring of light, or of dust, running out from r0 to r1 round (x, z): over the low fog, which it pushes aside
  const halo = (x, y, z, r0, r1, life, a, c = GOLD) => ring(x, y + 6, z, r0 * 2.15, r1 * 2.15, life, a, c, 2);
  const clear = (x, z, r) => { if (fog) fog.blast(x, z, (r - 6) / 0.78); };
  // a shaft of light standing on (x, z), h high: three soft streaks one in the other
  function pillar(x, y, z, h, w, c = GOLD, life = 0.8, a = 0.5) {
    for (const [k, q, cc, l] of [[1, 0.5, c, 1], [0.5, 0.8, c, 0.8], [0.2, 1, PALE, 0.6]]) emit({ x, y: y + h * 0.42, z, vy: 5, life: life * l, s0: w * k, s1: w * k * 0.35, a0: a * q, a1: 0, c0: lin(cc), c1: lin(cc), str: h / (w * k), spin: 0, drag: 0 }, false);
  }
  // sparks of light running up along a building
  function rise(x, y, z, R, n, h, c = GOLD) { const k = far(); for (let i = 0; i < n; i++) { const a = Math.random() * TAU, q = R * rnd(0.6, 1.1); emit({ x: x + Math.cos(a) * q, y: y + rnd(0, 6), z: z + Math.sin(a) * q, vx: -Math.cos(a) * 3, vy: rnd(0.8, 1.5) * h, vz: -Math.sin(a) * 3, life: rnd(0.55, 1), s0: rnd(2.2, 3.8) * k, s1: 0.5, a0: 1, a1: 0, c0: lin(PALE), c1: lin(c), str: 3.4, drag: 0.8, spin: 0, delay: rnd(0, 0.18) }); } }
  function dustRing(x, y, z, R, n, v = 26, a = 0.55) { for (let i = 0; i < n; i++) { const q = (i + rnd(-0.3, 0.3)) / n * TAU, c = Math.cos(q), s = Math.sin(q); puff(x + c * R * 0.85, y + 5, z + s * R * 0.85, c * v * rnd(0.8, 1.3), rnd(4, 11), s * v * rnd(0.8, 1.3), rnd(0.6, 1.1), R * 0.45, R * rnd(0.9, 1.25), a, DUST); } }
  const DUST = [0.42, 0.32, 0.21];
  const wet = def => !!(def && def.sea);
  const splashRing = (x, z, R) => { for (let i = 0; i < 7; i++) { const a = i / 7 * TAU; fx.foam(x + Math.cos(a) * R, world.water + 0.3, z + Math.sin(a) * R, R * 0.12, 0.6); } };

  // ---------------------------------------------------------------- buildings
  const radius = (b, def, bs) => b.hq ? 32 : def.cat === 'wall' ? 9 : 15 * bs;
  // the Age an HQ is drawn in: on the way up it keeps its old walls until the blow
  function ageOf(r, b) {
    if (!b.hq) return b.age;
    if (r.ag == null || first) r.ag = b.age;
    else if (b.age > r.ag && !r.up1) { r.up1 = { t: 0, from: r.ag }; r.ag = b.age; if (mine(b)) say('age' + clamp(b.age, 2, 5), X(b.x), Z(b.y), { far: true }); if (J() && J().ageUp && mine(b)) J().ageUp(b.age, HIT); }
    const P = game && game.players[b.pl]; if (P && P.research > 0 && r.pre !== P.age) { r.pre = P.age; warm(b, P.age + 1); } // (the new walls' models, fetched while it is being researched)
    return r.up1 && (r.up1.t < HIT || (r.up1.t < HIT + 2.5 && !warm(b, b.age))) ? r.up1.from : b.age;
  }
  // Called for each building as it is drawn; returns its spring (s: scale, st: stretch on top of it, h: off the ground).
  // pool: its model, top: how high it stands at rest, sz: its scaffold's size
  function bld(r, b, def, x, z, yaw, bs, top, sz, c) {
    const p = springOf(r), R = radius(b, def, bs); swing(p, rt);
    if (r.lv == null || first) { // seen for the first time: standing already, or a site just staked out
      r.lv = b.level; r.at = b.age; r.busy = !!b.up; r.was = b.cons != null; r.ham = rnd(0.2, 0.6);
      if (r.was && b.cons < 0.1 && !first) { r.site = { t: 0, own: mine(b) && !calm, sp: { x: 1, v: 0, h: 0, u: 0, rest: 1, on: true, s: 1, st: 1 } }; if (!r.site.own) stamp(b, def, x, z, R, 0.5); }
    }
    if (r.site) site(r, b, def, x, z, yaw, bs, top, R);
    if (b.cons != null) { r.was = true; hammer(r, b, x, z, R, top * b.cons, 1); }
    else if (r.was) { r.was = false; r.site = null; done(r, b, def, x, z, yaw, bs, top, sz, c, R); }
    if (r.scaf) { // the scaffold folds up and drops
      const e = (r.scaf.t += rt) / 0.42; if (e >= 1) r.scaf = null;
      else pools.still.get('scaffold', () => scaffoldGeometry()).put(x, -30 * sz * e * e, z, yaw, sz * (1 + 0.06 * e), 0, 0, 0, c[0], c[1], c[2], 0, 0, 0.1 * e * r.scaf.k, 0, 1e5, 0.1 * e);
    }
    if (b.up) { if (!r.busy) { r.busy = true; begun(r, b, x, z, R, top); } hammer(r, b, x, z, R, top, 0.55); } else r.busy = false;
    if (b.level > r.lv) { r.lv = b.level; levelled(r, b, def, x, z, R, top); }
    if (b.age > r.at) { r.at = b.age; if (!b.hq) refitted(r, b, def, x, z, R, top); } else if (b.age < r.at) r.at = b.age;
    if (b.hq) { if (!hqAt.has(b.pl)) hqAt.set(b.pl, [x, z, b.side]); if (r.up1) ageing(r, b, x, z, top); else if (mine(b)) research(r, b, x, z, top); }
    if (def.income && b.cons == null && !b.up && mine(b) && rt) { // a Material building pumps out what it earned (the number: next/juice.js)
      const n = Math.floor((now + b.id * 1.37) / EARN); if (r.earn != null && n !== r.earn) { kick(r, -1.7); if (J() && J().earned) J().earned(b, EARN); if (cam.dist < 1000) fx.embers(x, gy(x, z) + top * 0.85, z, 4, 20, '#ffe08a'); } r.earn = n;
    }
    for (const w of waves) if (r.wv !== w && b.pl === w.pl && !b.hq && Math.hypot(x - w.x, z - w.z) < w.r) { r.wv = w; hopped(r, b, x, z, R, top); }
    if (p.land > 50) { if (wet(def)) splashRing(x, z, R); else dustRing(x, gy(x, z), z, R, 8, 24, 0.5); }
    return p;
  }
  const EARN = 6; // seconds between two pumps of a Material building
  // placed: the building falls out of the hand, whole, stamps on the ground, and sinks into its site as the scaffold comes up
  function site(r, b, def, x, z, yaw, bs, top, R) {
    const q = r.site; if (!q.own) { r.site = null; return; }
    const was = q.t; q.t += rt; const e = q.t / DROP;
    if (was < DROP && e >= 1) { stamp(b, def, x, z, R, 1); q.sp.v = -5.2; }
    if (e >= 1) swing(q.sp, rt);
    const u = clamp((q.t - DROP - 0.1) / 0.42, 0, 1); if (u >= 1) { r.site = null; return; }
    const h = e < 1 ? 30 * (1 - e * e) : 0, sp = q.sp, sc = e < 1 ? 0.97 : sp.s, st = e < 1 ? 1.1 : sp.st;
    ghost(b, def, x, h, z, bs * sc, u > 0 ? Math.max(0.5, top * sp.x * (1 - smooth(u))) / (bs * sc) : 1e5 * st, 0.12 + 0.5 * Math.max(0, 1 - Math.abs(q.t - DROP) / 0.14) + 0.25 * u);
  }
  function stamp(b, def, x, z, R, k) {
    const y = gy(x, z), own = mine(b), c = b.side ? '#ff8a70' : '#8fc0ff';
    clear(x, z, R * (own ? 2.6 : 1.8));
    if (wet(def)) { splashRing(x, z, R); fx.splash(x, world.water, z, 0.7 * k); }
    else { dustRing(x, y, z, R, own ? 14 : 6, 46, 0.7); ring(x, y + 1, z, R * 1.2, R * 5.4, 0.4, 0.6 * k); fx.chunks(x, y + 3, z, own ? 8 : 2, 30, b.age >= 3 ? STEEL : ['#8f7a58', '#6b5636', '#a08a66'], { size: 1, life: 0.35 }); }
    if (own) { halo(x, y, z, R * 0.8, R * 2.7, 0.45, 1, c); pool(x, y + 3, z, R * 4.4, c, 0.32, 0.42); }
    if (ours(b)) say('pl' + heavy(b.age), x, z, { gain: own ? 1 : 0.45, rate: rnd(0.96, 1.05) * (def.cat === 'wall' ? 1.15 : R > 20 ? 0.9 : 1) });
  }
  // the hammers: every half second or so a blow runs through it, chips fly, and the nearest few are heard
  function hammer(r, b, x, z, R, h, k) {
    if (!rt || (r.ham -= rt) > 0) return; r.ham = rnd(0.4, 0.78) / (0.6 + 0.4 * k); kick(r, (Math.random() < 0.5 ? -1 : 1) * rnd(1.1, 1.8) * k);
    const a = Math.random() * TAU, px = x + Math.cos(a) * R * 0.75, pz = z + Math.sin(a) * R * 0.75, y = gy(x, z) + Math.max(3, h * rnd(0.75, 1));
    if (b.age >= 3) fx.spark(px, y, pz, 8, 46, '#ffe0a0'); fx.chunks(px, y, pz, 2, 20, b.age >= 3 ? STEEL : WOOD, { size: 0.8, life: 0.3 }); fx.dust(px, y, pz, b.age < 3 ? 5 : 3, 0.5);
    if (ours(b) && now - hamAt > 0.24) { hamAt = now; say('ham' + heavy(b.age), x, z, { gain: mine(b) ? 1 : 0.5, rate: rnd(0.92, 1.1) }); }
  }
  function done(r, b, def, x, z, yaw, bs, top, sz, c, R) {
    const y = gy(x, z), own = mine(b); kick(r, 7, 98); if (!calm) r.scaf = { t: 0, k: Math.random() < 0.5 ? -1 : 1 }; clear(x, z, R * 2.4);
    if (wet(def)) splashRing(x, z, R); else dustRing(x, y, z, R, 11, 34, 0.6);
    fx.chunks(x, y + top * 0.6, z, own ? 12 : 4, 34, WOOD, { size: 1.5, life: 0.45 });
    if (own) { halo(x, y, z, R * 0.7, R * 2.9, 0.6, 1); rise(x, y, z, R, 18, top * 1.6); flash(x, y + top * 0.55, z, PALE, R * 3, 0.16); light(x, y + top + 16, z, '#ffd890', 1.2, 130, 0.4); }
    if (ours(b)) say('done' + heavy(b.age), x, z, { gain: own ? 1 : 0.4 });
  }
  function begun(r, b, x, z, R, top) { // a level or a refit is paid and under way
    const y = gy(x, z); kick(r, -3.4); r.ham = 0.3; if (!mine(b)) return;
    halo(x, y, z, R * 2.4, R * 0.8, 0.38, 0.8); dustRing(x, y, z, R, 6, 14, 0.4); say('up', x, z);
  }
  function levelled(r, b, def, x, z, R, top) {
    const y = gy(x, z), own = mine(b); kick(r, 6.8, 88); clear(x, z, R * 2.2);
    halo(x, y, z, R * 0.6, R * (own ? 3.3 : 2), 0.65, own ? 1 : 0.5); rise(x, y, z, R, own ? 24 : 6, top * 1.7);
    if (own) { pillar(x, y, z, top * 2 + 50, R * 1.9, GOLD, 0.75, 0.5); flash(x, y + top * 0.5, z, GOLD, R * 3.4, 0.2); light(x, y + top + 18, z, '#ffd890', 1.3, 140, 0.5); if (J() && J().star) J().star(b); }
    if (ours(b)) say('lvl', x, z, { gain: own ? 1 : 0.4, rate: Math.pow(2, Math.min(9, b.level - 2) / 12) }); // (a half tone higher with every level)
  }
  function refitted(r, b, def, x, z, R, top) { // turned into its new Age's building: a cloud, a blaze, and there it stands
    const y = gy(x, z), own = mine(b); kick(r, 8.5, 125); clear(x, z, R * 3.2);
    dustRing(x, y, z, R, 14, 54, 0.75); for (let i = 0; i < 7; i++) fx.dust(x + rnd(-R, R) * 0.7, y + rnd(4, top), z + rnd(-R, R) * 0.7, R * 0.6, 0.7);
    fx.chunks(x, y + top * 0.7, z, 12, 40, b.age >= 4 ? STEEL : WOOD, { size: 1.6, life: 0.6 }); flash(x, y + top * 0.5, z, PALE, R * 4.4, 0.24);
    halo(x, y, z, R * 0.6, R * (own ? 4.4 : 2.6), 0.75, own ? 1 : 0.6); if (own) halo(x, y + 2, z, R * 0.4, R * 2.8, 0.55, 0.8, PALE); rise(x, y, z, R * 1.1, own ? 32 : 8, top * 1.9);
    if (own) { pillar(x, y, z, top * 2.4 + 70, R * 2.4, GOLD, 0.95, 0.6); light(x, y + top + 20, z, '#ffe0a0', 1.8, 190, 0.6); }
    if (ours(b)) say('refit', x, z, { gain: own ? 1 : 0.4 });
  }

  // ---------------------------------------------------------------- a new Age
  // For HIT seconds light is drawn in to the HQ, which gathers itself; then it breaks out: the new walls stand, and a golden wave
  // runs over the base. Everything of that player hops as it passes.
  function research(r, b, x, z, top) { // while a new Age is being researched: the HQ glows in slow beats, faster toward the end
    const P = game.players[b.pl], left = P.research || 0; if (!left) { r.study = false; return; } // (its own mark: `busy` is taken back in every picture in which the HQ itself is not being levelled, and the ring would start anew each time)
    if (!r.study) { r.study = true; r.beat = 1.2; begun(r, b, x, z, 40, top); }
    if (!rt || (r.beat -= rt) > 0) return; r.beat = left < 8 ? 0.7 : 2.4; const y = gy(x, z), k = left < 8 ? 1 : 0.6;
    kick(r, -1.1 * k); pool(x, y + 4, z, 130, GOLD, 0.9, 0.2 * k); rise(x, y, z, 38, 7, top);
  }
  function ageing(r, b, x, z, top) {
    const q = r.up1, y = gy(x, z), own = mine(b), was = q.t, p = springOf(r); q.t += rt;
    if (q.t < HIT) {
      const e = q.t / HIT; if (!calm) { p.rest = 1 - 0.13 * smooth(e); p.on = true; }
      q.owe = (q.owe || 0) + rt * (own ? 60 : 24) * (0.4 + e);
      while (q.owe > 1) { q.owe--; const a = Math.random() * TAU, d = rnd(90, 190) * (1 - 0.3 * e), T = rnd(0.35, 0.6), h = rnd(8, 80), k = far(); emit({ x: x + Math.cos(a) * d, y: y + h, z: z + Math.sin(a) * d, vx: -Math.cos(a) * d / T, vy: (top * 0.6 - h) / T, vz: -Math.sin(a) * d / T, life: T, s0: 1.8 * k, s1: 4 * k, a0: 0.25, a1: 1, c0: lin(GOLD), c1: lin(PALE), str: 5, drag: 0, spin: 0 }); }
      if ((q.glow = (q.glow || 0) - rt) <= 0) { q.glow = 0.12; pool(x, y + 4, z, 130 + 130 * e, GOLD, 0.3, 0.14 + 0.32 * e); flash(x, y + top * 0.6, z, GOLD, 50 + 90 * e, 0.2); if (own && e > 0.25) halo(x, y, z, 200 - 60 * e, 40, 0.32, 0.45 * e); }
    } else if (was < HIT) {
      p.rest = 1; kick(r, 12, 120); if (!calm) p.v = Math.max(p.v, 5.5); clear(x, z, 150);
      flash(x, y + top * 0.5, z, PALE, 210, 0.26); flash(x, y + top * 0.5, z, GOLD, 360, 0.55); light(x, y + top + 46, z, '#ffdc96', own ? 3 : 1.6, own ? 480 : 260, 1.1);
      pillar(x, y, z, 480, 86, GOLD, 1.3, 0.65); dustRing(x, y, z, 42, 18, 80, 0.75); rise(x, y, z, 42, own ? 60 : 14, top * 1.9);
      halo(x, y, z, 30, own ? 30 + WAVE * LAST : 180, own ? LAST : 0.6, 1); halo(x, y + 3, z, 12, own ? 330 : 110, own ? 0.95 : 0.6, 0.7, PALE);
      if (own) { pool(x, y + 6, z, 1500, GOLD, 1.2, 0.3); waves.push({ pl: b.pl, x, z, y, r: 30, t: 0, owe: 0 }); }
    } else if (q.t > HIT + 2.6) r.up1 = null;
    else if (own && rt) { // gold still sifting down over the base
      q.owe = (q.owe || 0) + rt * 38 * (1 - (q.t - HIT) / 2.6);
      while (q.owe > 1) { q.owe--; const a = Math.random() * TAU, d = Math.sqrt(Math.random()) * 330; emit({ x: x + Math.cos(a) * d, y: y + rnd(70, 170), z: z + Math.sin(a) * d, vx: rnd(-6, 6), vy: -rnd(18, 34), vz: rnd(-6, 6), life: rnd(1.4, 2.4), s0: rnd(1.7, 3.2) * far(), s1: 0.6, a0: 0.95, a1: 0, c0: lin(PALE), c1: lin(GOLD), drag: 0.2, str: 1.4 }); }
    }
  }
  function hopped(r, b, x, z, R, top) { // the wave passes under it
    const y = gy(x, z); kick(r, 5.4, 118); dustRing(x, y, z, R, 5, 26, 0.5); rise(x, y, z, R, 9, top * 1.5); halo(x, y, z, R * 0.6, R * 2.2, 0.4, 0.8);
    if (now - hopSnd > 0.07) { hopSnd = now; say('pl' + heavy(b.age), x, z, { gain: 0.3, rate: rnd(1.1, 1.35) }); }
  }

  // ---------------------------------------------------------------- units on their way out
  // A new unit jumps out of the building that made it: soldiers and riders in a hop, engines rolling, aircraft climbing from its
  // roof, ships rising on the swell; a hero lands in a shaft of light. r.born: { t, wait, T, dx, dy from the door, k }
  function arrived(r) {
    const u = r.o; if (first || calm || u.id <= lastU || !u.def) return;
    const d = u.def, hero = !!d.commander, b = doorOf(u); if (!b && !d.sea) return;
    const sgn = u.side ? -1 : 1, n = b ? (b.n = b.at === now ? (b.n || 0) + 1 : 0) : 0; if (b) b.at = now;
    const kind = u.fly ? 'fly' : d.sea ? 'sea' : u.cls === 'arm' || u.cls === 'veh' ? 'roll' : 'hop', at = b && b.o;
    r.born = { t: 0, wait: Math.min(0.5, n * 0.07), T: hero ? 0.75 : kind === 'fly' ? 1.5 : kind === 'sea' ? 0.9 : kind === 'roll' ? 0.6 : 0.46, dx: at && kind !== 'sea' ? at.x + sgn * 5 - u.x : 0, dy: at && kind !== 'sea' ? at.y - u.y : 0, kind, hero, k: 0.01, x: 0, y: 0, h: 0, tall: 1 };
    if (!b || n) return;
    const x = X(at.x), z = Z(at.y), y = gy(x, z), R = 14; kick(objs.get(at.id), hero ? -3 : -3.8);
    if (kind !== 'sea') for (let i = 0; i < 5; i++) puff(x + sgn * R, y + 5, z + rnd(-7, 7), sgn * rnd(18, 36), rnd(4, 10), rnd(-14, 14), rnd(0.5, 0.9), 5, rnd(11, 16), 0.55, DUST);
    if (mine(u) && !hero) halo(x + sgn * R * 0.6, y, z, 8, 34, 0.35, 0.6, '#8fc0ff');
    if (hero) {
      const hx = X(u.x), hz = Z(u.y), hy = gy(hx, hz); pillar(hx, hy, hz, 280, 40, u.side ? '#ff9a70' : GOLD, 1.1, 0.6); halo(hx, hy, hz, 6, 70, 0.7, 1, u.side ? '#ff9a70' : GOLD); clear(hx, hz, 60); light(hx, hy + 34, hz, '#ffe0a0', 1.6, 170, 0.7); rise(hx, hy, hz, 16, 22, 70);
      if (ours(u)) say('hero', hx, hz, { gain: mine(u) ? 1 : 0.5, far: mine(u) });
    } else if (mine(u) && now - squadAt > 0.8) { squadAt = now; say('squad', x, z, { gain: kind === 'hop' ? 1 : 0.6, rate: kind === 'hop' ? 1 : 0.8 }); }
  }
  function doorOf(u) { // the building it came out of: its own record (objs), so a squad counts as one
    let best = null, bd = 52; if (!game) return null;
    for (const b of game.buildings) { if (!b.alive || b.pl !== u.pl || b.cons != null || !(b.hq || b.def.unit)) continue; const q = Math.abs(b.x - u.homeX) + Math.abs(b.y - u.homeY) * 0.7; if (b.id === u.from) { best = b; break; } if (q < (b.hq ? 90 : bd) && (!best || q < bd)) { bd = q; best = b; } }
    const r = best && objs.get(best.id); return r ? r.door || (r.door = { o: best, at: -1, n: 0 }) : null;
  }
  // how far out it is: x, y off its place, h off its ground, k its scale, tall its stretch
  function born(r, u, alt) {
    const q = r.born; q.t += rt; const e = clamp((q.t - q.wait) / q.T, 0, 1); if (e >= 1) { landed(r, u); r.born = null; return null; }
    if (q.kind === 'cheer') { q.h = Math.sin(e * Math.PI) * q.up; q.k = 1; q.tall = 1 + 0.12 * Math.sin(e * TAU + 1); return q; }
    const out = 1 - Math.pow(1 - e, 2.2); q.x = q.dx * (1 - out); q.y = q.dy * (1 - out); q.tall = 1;
    if (q.kind === 'hop') { q.h = Math.sin(e * Math.PI) * (q.hero ? 26 : 9); q.k = q.t < q.wait ? 0.01 : 0.3 + 0.7 * outBack(e * 1.25); q.tall = 1 + 0.16 * Math.cos(e * Math.PI); }
    else if (q.kind === 'fly') { q.h = -(alt - 10) * (1 - smooth(e)); q.k = 0.55 + 0.45 * smooth(e * 2.5); }
    else if (q.kind === 'sea') { q.h = -5 * (1 - outBack(e)); q.k = 0.7 + 0.3 * outBack(e); if (rt && Math.random() < rt * 14) fx.foam(X(u.x) + rnd(-9, 9), world.water + 0.3, Z(u.y) + rnd(-9, 9), 2, 0.6); }
    else { q.h = 0; q.k = q.t < q.wait ? 0.01 : 0.45 + 0.55 * outBack(e * 1.2, 1.5); }
    return q;
  }
  function landed(r, u) {
    const q = r.born, x = X(u.x), z = Z(u.y); if (q.kind === 'fly' || q.kind === 'sea') return;
    const y = gy(x, z); fx.dust(x, y + 1, z, q.hero ? 7 : q.kind === 'roll' ? 5 : q.kind === 'cheer' ? 1.8 : 2.6, 0.4); if (q.hero) { dustRing(x, y, z, 16, 12, 46, 0.7); halo(x, y, z, 6, 52, 0.4, 0.9); say('stamp', x, z, { gain: 0.6 }); }
  }
  const cheer = (r, wait, up) => { if (!r.born && !r.o.fly && !r.o.sea) r.born = { t: 0, wait, T: rnd(0.36, 0.46), kind: 'cheer', up: r.o.cls === 'arm' || r.o.cls === 'veh' ? up * 0.4 : up, k: 1, x: 0, y: 0, h: 0, tall: 1 }; };

  // ---------------------------------------------------------------- sold: taken down, not blown up
  function sold(r, src, x, z, yaw, bs, c, aux) {
    const b = r.o, def = b.def || {}, top = (src.top || 20) * bs, up = b.cons == null ? 1 : Math.max(0.12, b.cons || 0); if (def.cat === 'mine') return;
    gone.push({ src, x, z, yaw, bs, c, aux, roof: r.roof || 0, top, up, t: 0, R: radius(b, def, bs), age: b.age, wet: wet(def), own: mine(b), paid: false }); if (gone.length > 24) gone.shift();
    if (ours(b)) say('sell' + heavy(b.age), x, z, { gain: mine(b) ? 1 : 0.45 });
  }
  function takeDown(q) {
    const T = calm ? 0.25 : 0.6, e = (q.t += rt) / T, y = gy(q.x, q.z); if (e >= 1) return false;
    const w = e < 0.2 ? Math.sin(e / 0.2 * Math.PI) * 0.09 : 0, u = smooth((e - 0.15) / 0.85), s = q.bs * (1 + 0.09 * u - w * 0.4), h = q.top * q.up * (1 + w) * (1 - u);
    q.src.put(q.x, 0, q.z, q.yaw, s, 0, q.roof, 0, q.c[0], q.c[1], q.c[2], 0.12 * (1 - e), q.aux, 0, 0, Math.max(0.4, h) / s);
    if (rt && Math.random() < rt * 26) { const px = q.x + rnd(-q.R, q.R) * 0.8, pz = q.z + rnd(-q.R, q.R) * 0.8; if (q.wet) fx.foam(px, world.water + 0.3, pz, 2, 0.6); else fx.dust(px, y + h + 3, pz, 9, 0.6); fx.chunks(px, y + h + 1, pz, 2, 22, q.age >= 3 ? STEEL : WOOD, { size: 1.3, life: 0.4 }); }
    if (!q.paid && e > 0.42) { q.paid = true; if (q.own) { fx.chunks(q.x, y + 6, q.z, 14, 46, COINS, { size: 0.95, life: 0.4, bright: true }); fx.embers(q.x, y + 8, q.z, 14, 46, '#ffd75a'); halo(q.x, y, q.z, q.R * 0.5, q.R * 2.4, 0.45, 0.9); } if (!q.wet) { clear(q.x, q.z, q.R * 2.2); dustRing(q.x, y, q.z, q.R, 10, 32, 0.6); } }
    return true;
  }

  // ---------------------------------------------------------------- the end of a match
  // The view slows down as the HQ goes, glides over to it and circles it slowly; fireworks and a cheering army for the winner, ash
  // for the loser. Moving the camera by hand ends the glide at once. end: { won, x, z, t }
  let end = null;
  function finale(won) {
    if (end || first) return; let at = null;
    for (const [pl, [x, z, side]] of hqAt) if ((side === me()) !== won && !(game.buildings.some(b => b.hq && b.alive && b.pl === pl))) at = [x, z];
    if (!at) for (const [, [x, z, side]] of hqAt) if ((side === me()) !== won) at = [x, z];
    end = { won, x: at ? at[0] : cam.tx, z: at ? at[1] : cam.tz, t: 0, next: 1.5, from: { tx: cam.tx, tz: cam.tz, dist: cam.dist, pitch: cam.pitch, ry: cam.ry }, glide: !calm && !!at, last: null };
    const V = slowMo(), q = V && at && !calm && screen(at[0] + S.W / 2, at[1] + S.MID, 20); if (q && (q.behind || Math.abs(q.x) > 1.1 || Math.abs(q.y) > 1.1)) V.slowmo(0.05, 2.4, 1.8, 0); // (it falls out of sight: slowly, until the camera is there)
  }
  const slowMo = () => { const v = window.View3D && window.View3D.real; return v && v.slowmo && v.phys ? v : null; }; // (the view's own slow motion as an HQ falls, where there is one: then this one keeps out of it)
  const pace = () => !end || calm || slowMo() ? 1 : end.t < 0.5 ? 0.3 : clamp(0.3 + (end.t - 0.5) * 0.7, 0.3, 1); // (how fast the picture runs)
  function glide(dt) {
    const E = end, L = E.last; if (!E.glide) return;
    if (L && (Math.abs(cam.tx - L.tx) + Math.abs(cam.tz - L.tz) + Math.abs(cam.dist - L.dist) > 0.5 || Math.abs(cam.pitch - L.pitch) + Math.abs(cam.ry - L.ry) > 0.004)) { E.glide = false; return; } // (the player took the camera)
    const e = clamp((E.t - 0.15) / 2.1, 0, 1), k = e * e * e * (e * (6 * e - 15) + 10), F = E.from, mix = (a, b) => a + (b - a) * k;
    cam.home = false; cam.tx = mix(F.tx, E.x); cam.tz = mix(F.tz, E.z + 18); cam.dist = mix(F.dist, 430 + 12 * Math.max(0, E.t - 2)); cam.pitch = mix(F.pitch, 0.66); cam.ry = mix(F.ry, 0.3) + 0.045 * Math.max(0, E.t - 1.2) * k;
    cam.dist = Math.min(cam.dist, 620); E.last = { tx: cam.tx, tz: cam.tz, dist: cam.dist, pitch: cam.pitch, ry: cam.ry };
  }
  const ROCKET = ['#ffb43a', '#ff5a3c', '#4aa8ff', '#6be36e', '#ff62c0', '#ffe28a', '#b18cff'], any = l => l[(Math.random() * l.length) | 0];
  function rocket() { // a shell climbs from the field and bursts over it: its stars are next/juice.js's, its light falls on the land
    const a = Math.random() * TAU, d = Math.sqrt(Math.random()) * 250, x = cam.tx + Math.cos(a) * d, z = cam.tz + Math.sin(a) * d * 0.7, h = rnd(40, 125), T = 0.55, c = any(ROCKET), j = J();
    if (j && j.rocket) j.rocket(screen(x + S.W / 2, z + S.MID, 3), screen(x + S.W / 2, z + S.MID, h), T, c, Math.random() < 0.4 ? any(ROCKET) : c, 430 / Math.max(200, cam.dist));
    later.push({ t: T, f: () => { const y = gy(x, z); say('fw', x, z, { gain: 0.8, rate: rnd(0.85, 1.15) }); light(x, y + h, z, c, 1.6, 340, 0.4); pool(x, y + 5, z, 220, c, 0.6, 0.4); } });
  }
  const later = [];
  function ending(dt) {
    const E = end; E.t += dt; glide(dt);
    if ((E.next -= dt) > 0 || E.t > 45) return;
    const V = slowMo(); if (V && V.phys.timeScale < 0.9) { E.next = 0.1; return; } // (nothing new while the picture all but stands still)
    if (E.won) { E.next = E.t < 9 ? rnd(0.22, 0.6) : rnd(0.7, 1.8); rocket();
      for (const [, r] of objs) if (r.kind === 'unit' && r.o.alive && ours(r.o) && Math.random() < 0.3) cheer(r, rnd(0, 0.35), rnd(4, 8)); }
    else { E.next = 0.1; for (let i = 0; i < 2; i++) emit({ x: cam.tx + rnd(-260, 260), y: rnd(60, 190), z: cam.tz + rnd(-200, 200), vx: rnd(4, 14), vy: -rnd(8, 16), vz: rnd(-5, 5), life: rnd(3, 5), s0: rnd(0.8, 1.7), s1: 0.6, a0: 0.55, a1: 0, c0: Math.random() < 0.2 ? [1, 0.35, 0.08] : [0.3, 0.29, 0.28], c1: [0.2, 0.2, 0.2], drag: 0.1, wind: 0.6 }); }
  }

  return {
    HIT, ageOf, bld, arrived, born, sold, finale, pace, kick, rise, pillar, get slow() { return !!slowMo(); },
    // a place that will not do: the building in hand shakes its head (how far aside it is now, px)
    refuse() { no = now; }, get aside() { const t = now - no; return calm || t > 0.5 ? 0 : Math.sin(t * 38) * 7 * Math.exp(-t * 7); },
    // the building the player just picked: a small nod
    poke(id) { const r = objs.get(id); if (r && r.kind === 'bld') kick(r, -2.6); },
    // before anything is drawn: dt real seconds of this picture (0 in a pause), fxDt what the battle's clock moves in it
    begin(g, dt, quiet, fxDt) {
      if (g !== game) { game = g; first = true; lastU = 0; end = null; waves.length = gone.length = later.length = 0; hqAt.clear(); }
      calm = !!quiet; rt = Math.min(0.1, dt); now += rt; if (dt > 0 && fxDt > 0) T += (clamp(fxDt / dt, 0.5, 8) - T) * 0.2;
      for (let i = later.length - 1; i >= 0; i--) if ((later[i].t -= rt) <= 0) { const f = later[i].f; later.splice(i, 1); f(); }
      for (let i = waves.length - 1; i >= 0; i--) {
        const w = waves[i]; w.t += rt; w.r = 30 + WAVE * w.t; if (w.t > LAST) { waves.splice(i, 1); continue; }
        const n = Math.min(44, Math.ceil(w.r * TAU / 60)), gap = w.r * TAU / n; // (its front sweeps the low fog aside and throws sparks before it)
        if (fog && rt) for (let k = 0; k < n; k++) { const a = (k + w.t * 7 % 1) / n * TAU; fog.shove(w.x + Math.cos(a) * w.r, w.z + Math.sin(a) * w.r, 20 + gap * 0.6, 1); }
        for (w.owe += rt * 420; w.owe > 1; w.owe--) { const a = Math.random() * TAU, c = Math.cos(a), s = Math.sin(a), x = w.x + c * w.r, z = w.z + s * w.r; emit({ x, y: gy(x, z) + rnd(3, 16), z, vx: c * WAVE * rnd(0.55, 0.95), vy: rnd(4, 40), vz: s * WAVE * rnd(0.55, 0.95), life: rnd(0.18, 0.34), s0: rnd(2.4, 4.4) * far(), s1: 1, a0: 1, a1: 0, c0: lin(PALE), c1: lin(GOLD), str: 4.5, drag: 1.5, spin: 0 }); }
        for (const [, r] of objs) if (r.kind === 'unit' && r.o.pl === w.pl && r.wv !== w && r.vx != null && Math.hypot(X(r.vx) - w.x, Z(r.vy) - w.z) < w.r) { r.wv = w; if (!calm) cheer(r, 0, 6); }
      }
      if (end) ending(rt);
    },
    // after the buildings: what is being taken down
    draw() { for (let i = gone.length - 1; i >= 0; i--) if (!takeDown(gone[i])) gone.splice(i, 1); },
    end() { const U = game && game.units; if (U && U.length) lastU = Math.max(lastU, U[U.length - 1].id); first = false; },
    reset() { game = null; first = true; },
    get stats() { let moving = 0; for (const [, r] of objs) if (r.sp && r.sp.on) moving++; return { first, moving, waves: waves.length, gone: gone.length, end: end && { won: end.won, t: +end.t.toFixed(2), glide: end.glide } }; }, // (tests)
  };
}
