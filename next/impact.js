// Lanefront "next" renderer: what a hit feels like (GEP 2026-12-26: "Do a hit-feedback pass on the existing battle", "Do a juice pass
// on the existing game", "Do not change any mechanic, speed, damage or collision"). Only the view: it listens to the sim's events
// and moves what is drawn; the sim never knows (online play is lockstep), and with juice(false) every hit looks as it did before.
//
// Two scales. How HARD a blow is felt goes by GEP's measure, its damage over the most damage any weapon of that Age deals at once
// (I, 0 .. 1): how long the one who is hit stands frozen (40 to 100 ms), how bright he flashes (three pictures at 60 a second), how
// far he is squashed (a spring, 5 swings a second, damping 0.4, as much wider as he is lower), how much the camera shakes (0.3 x I,
// felt as its square, so only by the heaviest). How BIG a hit looks goes by the damage itself (its cube root) and its kind, the same
// in every Age: a rifle's bullet stays a spark, a siege shell throws up the ground.
//
// Seven kinds of hit, each with its flash, its sparks or earth, its push (view.js knock), its sound in layers and the mark it leaves:
//   blade    a trail behind it (a crescent; a thin wake behind a spear's point), needles off steel or scraps of cloth, a furrow in the grass
//   arrow    it stays stuck where it hit; a ballista's bolt splinters
//   bullet   a glint and a spark on steel, a spurt of dust on cloth or ground, a pock
//   shell    a star of needles, a shock round the shell's own way, splinters, soot; with a blast: two crowns of earth, one in the other
//   bomb     three crowns of earth, the third low and wide, clods and splinters all round
//   energy   molten needles in the beam's own colour, a spot that glows on the ground and cools
//   spell    lightning, a dome of force, roots: their own shapes (view.js, the events of the spells); a fireball's are fireball.js's
// A blow lands when the blade does: the sim deals the damage at the start of the last tenth of the swing, so what is seen and heard
// of a blow waits for it (skins.js beatLeft). And since a weapon's cooldown runs in the sim, the view knows that a blow, a spell or a
// heavy beam is coming, and winds up for it (foresee). A spell strikes all its foes at once in the sim; on the screen lightning jumps
// from one to the next and a fireball has to get there, and each of them feels it when it does (settle).
// A race with shots of its own (shots.js: elves, dwarves, orcs) hits just as hard and as big, in its own light and with its own pieces
// flying off (tint, burst).
import { MARK } from './marks.js';
import { pointFirst } from './mouths.js';
import { CASTERS } from './firecast.js';
import { AIR } from './air.js';
import { LARGE } from './toon.js';
import { createGunfire } from './shots.js';
import { col } from './kit.js';

const clamp = (v, a, b) => v < a ? a : v > b ? b : v, rnd = (a, b) => a + Math.random() * (b - a), HALF = Math.PI / 2;
const FREEZE = [0.04, 0.1], FLASH = 0.05, REST = 0.3, EPS = 1e-4; // s: the shortest and the longest freeze, the flash, how long after a freeze nobody is frozen again
const W0 = 2 * Math.PI * 5, Z0 = 0.4, SHAKE = 0.3;   // the squash spring, the shake of the hardest hit there is

// colours (linear): [at birth, once cool]; over what they are made of
const C = {
  steel: [[1, 0.95, 0.82], [1, 0.5, 0.12]], fire: [[1, 0.88, 0.58], [1, 0.33, 0.05]], powder: [[1, 0.9, 0.68], [0.95, 0.52, 0.2]],
  red: [[1, 0.84, 0.66], [1, 0.17, 0.035]], blue: [[0.86, 0.97, 1], [0.12, 0.42, 1]], gold: [[1, 0.95, 0.75], [1, 0.62, 0.12]],
  earth: [[0.085, 0.056, 0.033], [0.175, 0.122, 0.073]], dust: [[0.3, 0.24, 0.16], [0.42, 0.35, 0.24]], wood: [[0.2, 0.11, 0.05], [0.46, 0.3, 0.15]], stone: [[0.3, 0.29, 0.27], [0.55, 0.53, 0.49]],
  metal: [[0.075, 0.078, 0.086], [0.27, 0.28, 0.31]], brass: [[0.34, 0.2, 0.05], [0.62, 0.42, 0.13]], linen: [0.5, 0.42, 0.3], leather: [0.16, 0.09, 0.045], edge: [[0.84, 0.92, 1], [0.34, 0.42, 0.54]], leaf: [[0.16, 0.24, 0.05], [0.33, 0.45, 0.1]]
};
const HEAVY = { shell: 1, rocket: 1, ball: 1 };
const tints = new Map(), tint = L => { let t = tints.get(L); if (!t) { const a = col(L.core), b = col(L.c); tints.set(L, t = [a.map((v, i) => v * 0.65 + b[i] * 0.35), b]); } return t; }; // (a look of shots.js, as the pairs of C)
const STAYS = { arrow: 'arrow', bolt: 'bolt', javelin: 'javelin', 'o1-javelin': 'o1-javelin', 'd1-bolt': 'd1-bolt', 'd1-great': 'd1-great', 'e1-arrow': 'arrow', 'e2-arrow': 'arrow' }; // which shots stay stuck where they hit, and as what (the elves' without their light; what is all crystal or light does not)
const BIG = { blade: 1, arrow: 0.72, bolt: 1, bullet: 0.52, shell: 1, energy: 0.78, fire: 0.9 }, MOST = { blade: 3, arrow: 0.8, bolt: 1.8, bullet: 0.85, shell: 3.4, energy: 3.2, fire: 3 };
const JUMP = 0.045; // s: from one foe to the next, for lightning

// ctx: what it needs of the view (view.js createImpact)
export function createImpact(ctx) {
  const { S, fx, shapes: sh, marks, world, RAMP, X, Z, ALT, TEAM, objs, unitScale, chest, sideAge } = ctx, gunfire = createGunfire({ fx, shapes: sh });
  // the most damage one hit does, by Age (the measure of I)
  const most = [0, 1, 1, 1, 1, 1]; for (const d of [...Object.values(S.UNITS), ...Object.values(S.BUILDINGS)]) for (const w of d.weapons || []) if (w.dmg > most[d.age]) most[d.age] = w.dmg;
  const hardness = (dmg, side) => clamp((dmg || 0) / most[clamp(sideAge(side), 1, 5)], 0, 1);
  const size = (kind, dmg) => clamp(BIG[kind] * Math.cbrt((dmg || 20) / 100), 0.28, MOST[kind]) * (1 + 0.55 * LARGE.k); // (from where a battle is watched all of it is drawn larger, as the soldiers are: toon.js LARGE)
  let on = true, quake = true, now = 0, log = null, tremor = 0, purse = 40;
  const wait = [], stuck = [], seen = new WeakMap(); // (what is still to come; arrows that stay in what they hit; a weapon -> how it winds up)
  const later = (s, f) => { if (s > 0.004) wait.push({ t: now + s, f }); else f(); };
  const near = s => s * 330 > ctx.dist(); // whether something s px big can be made out from where the camera is
  // (tests: record() keeps what every hit set off, with how long each part of it really took: t0 .. t3 are when they began)
  const note = o => { if (log) { o.t = +now.toFixed(4); log.push(o); } return o; }, ms = from => +((now - from) * 1000).toFixed(1);
  // the measuring: each part's clock starts with the first picture that shows it. done: it is over, or the next hit took its place (cut)
  const done = (rec, k, t, cut = true) => { if (!rec) return; if (rec[t] != null) rec[k] = ms(rec[t]); if (cut) (rec.cut || (rec.cut = [])).push(k); };

  // ---------------------------------------------------------------- what the one who is hit feels
  const kindOf = e => e.melee ? 'blade' : e.type === 'energy' || e.proj === 'beam' || e.proj === 'plasma' ? 'energy' : e.proj === 'arrow' ? 'arrow' : e.proj === 'bolt' || e.proj === 'javelin' ? 'bolt' : HEAVY[e.proj] ? 'shell' : e.proj === 'bomb' ? 'shell' : 'bullet';
  const GIVE = { inf: 1, hinf: 0.9, cav: 0.8, veh: 0.5, arm: 0.42, ship: 0.16, sub: 0.16 }; // how far each gives way under a blow (a building: 0.09)
  // hold: still frozen for so long, rest: not again for so long, last: how long it was; flash, fk: how long yet and how bright, dark: not again
  // for so long; still, lit: whether it is frozen and whether it flashes in this picture; q, qv: how far it is squashed (-0.1: a tenth lower)
  // and how fast that changes; dx, dy: how far behind the sim it is drawn; the rest are the log's lines still being measured
  const state = r => r.j || (r.j = { told: -9, hold: 0, rest: 0, last: 0, still: false, flash: 0, fk: 0, dark: 0, lit: false, q: 0, qv: 0, dx: 0, dy: 0, x: null, y: null, flinch: false, rec: null, frec: null, srec: null, krec: [] });
  function freeze(r, s, rec) { // it stands still where it is drawn, in the pose it is in; what the sim has done meanwhile it makes up after
    const j = state(r), u = r.o; if (u.fly || u.sea || (u.def && u.def.sea) || r.kind !== 'unit') return 0; // (an aircraft or a ship that stops dead looks like a fault, not a blow)
    if (j.rest > 0 && s < j.last * 1.4) return 0; // (under a machine gun a column would stutter: one freeze, then a while without)
    j.hold = Math.max(j.hold, s); if (rec) { done(j.rec, 'freezeMs', 't0'); j.last = s; j.rest = s + REST; j.rec = rec; } return s; // (no rec: he strikes, he is not struck)
  }
  // I: how hard (0..1); part: the share of its health this took
  function feel(r, I, part, rec) {
    const u = r.o, j = state(r), firm = part < 0.012; // (a bullet on a tank: it glints, the tank does not care)
    if (!firm) { const s = freeze(r, FREEZE[0] + (FREEZE[1] - FREEZE[0]) * I, rec); if (s) rec.freeze = Math.round(s * 1000); }
    const fk = clamp((firm ? 0.07 : 0.12) + 0.34 * Math.sqrt(I), 0, 0.46) * (r.kind === 'bld' ? 0.8 : 1); // (under a machine gun it flickers, it does not glow)
    if (!(j.dark > 0) || fk > j.fk * 1.3) { done(j.frec, 'flashMs', 't1'); j.flash = FLASH; j.fk = fk; j.dark = FLASH * 2.4; rec.flash = +fk.toFixed(2); j.frec = rec; }
    const bld = r.kind === 'bld', a = clamp(0.055 + 0.21 * Math.sqrt(I), 0, 0.26) * (bld ? 0.09 : (GIVE[u.cls] || 0.4) * (u.fly ? 0.6 : 1)) * (firm && !bld ? 0.25 : 1);
    if (a > 0.008) { done(j.srec, 'squashMs', 't2'); j.q = Math.min(j.q, -a); j.qv = 0; rec.squash = +(a * 100).toFixed(1); j.srec = rec; }
    if (!bld && !firm) j.flinch = true;
  }
  // it has been shoved (view.js knock): how far and for how long, for the log
  function shoved(r, rec) { const j = state(r); if (log && (r.kvx || r.kvy)) { rec.push = 0; rec.t3 = null; j.krec.push(rec); } }
  // the camera's share: 0.3 x I, felt as its square, so only the heaviest are felt at all; many at once never add up to more than one
  // of the hardest. (An explosion shakes the ground by itself already: fx.js blast. Nothing is added to that)
  function shake(I, x, y, z, rec) {
    if (!quake) return; const v = SHAKE * I, room = SHAKE - tremor; rec.trauma = +v.toFixed(3);
    const a = Math.min(v, room), w = a * a * 3.2; if (a < 0.1) return; tremor += a; fx.addShake(w, x, y, z); rec.shake = +w.toFixed(2); rec.shakeMs = Math.round(300 + 200 * w); // (fx.js: how long a shake of that strength lasts)
  }
  // a unit's own clock for this picture: dt, or 0 while a blow holds it. s: the sim's time in it
  function pace(r, dt, s) {
    const j = r.j; if (!(s > 0)) return dt;
    if (j.rest > 0) j.rest -= s; if (j.dark > 0) j.dark -= s;
    // (a picture shows the freeze if any of its time is left as it begins, so none is shorter than it was meant to be; the flash, if at
    // least half a picture of it is left: three pictures at 60 a second, also when they are not quite even)
    if (j.flash > (j.lit ? s * 0.5 : EPS)) { j.lit = true; j.flash -= s; if (j.frec && j.frec.t1 == null) j.frec.t1 = now; } else if (j.lit) { j.lit = false; j.flash = r.fl = 0; done(j.frec, 'flashMs', 't1', false); j.frec = null; }
    if (j.krec.length) { // (over when it is back to a tenth of the way it went, and slow)
      const kx = r.kx || 0, ky = r.ky || 0, vx = r.kvx || 0, vy = r.kvy || 0, d = Math.sqrt(kx * kx + ky * ky), e = Math.sqrt(d * d + (vx * vx + vy * vy) / 169);
      for (let i = 0; i < j.krec.length; i++) { const k = j.krec[i]; if (d > 1e-4 && k.t3 == null) k.t3 = now; if (d > k.push) k.push = +d.toFixed(2); else if (k.t3 != null && e < 0.1 * k.push) { k.pushMs = ms(k.t3); j.krec.splice(i--, 1); } }
    }
    if (j.srec && j.srec.t2 == null) j.srec.t2 = now;
    if (j.hold > EPS) { j.still = true; j.hold -= s; if (j.rec && j.rec.t0 == null) j.rec.t0 = now; return 0; }
    if (j.still) { j.still = false; j.hold = 0; done(j.rec, 'freezeMs', 't0', false); j.rec = null; }
    if (j.q || j.qv) {
      for (let n = Math.ceil(s / 0.008), h = s / n, i = 0; i < n; i++) { j.qv += (-W0 * W0 * j.q - 2 * Z0 * W0 * j.qv) * h; j.q += j.qv * h; }
      if (Math.abs(j.q) < 0.004 && Math.abs(j.qv) < 0.15) { j.q = j.qv = 0; done(j.srec, 'squashMs', 't2', false); j.srec = null; }
    }
    return dt;
  }
  // where it is drawn: held on its spot, then catching up with the sim (its feet go with it: view.js counts the drawn way)
  function hold(r, x, y, dt) {
    const j = r.j;
    if (j.still) { if (j.x == null) { j.x = r.bx != null ? r.bx : x; j.y = r.bx != null ? r.by : y; } j.dx = j.x - x; j.dy = j.y - y; if (Math.abs(j.dx) + Math.abs(j.dy) > 14) j.dx = j.dy = 0; }
    else { j.x = null; if (j.dx || j.dy) { const k = Math.exp(-dt * 13); j.dx *= k; j.dy *= k; if (Math.abs(j.dx) + Math.abs(j.dy) < 0.02) j.dx = j.dy = 0; } }
  }

  // ---------------------------------------------------------------- marks on the ground
  const mark = (x, z, o) => { if (purse < 1 || !near(o.s * 1.6)) return false; const gx = x + S.W / 2, gy = z + S.MID; if (gx < 4 || gx > S.W - 4 || world.surface(gx, gy) != null) return false; purse--; marks.add({ x, z, ...o }); return true; };
  // an arrow, a bolt or a javelin stays where it hit: in the one it hit (r; it goes with him), or in the ground
  function stick(key, r, x, y, z, dx, dy, dz, s = 1) {
    if (stuck.length > 220) stuck.shift(); const L = Math.hypot(dx, dy, dz) || 1, o = { key, r: null, x, y, z, yaw: Math.atan2(dx, dz), th: Math.acos(clamp(dy / L, -1, 1)), t: 0, life: r ? rnd(4, 6.5) : rnd(6, 10), s };
    if (r) { let n = 0; for (const q of stuck) if (q.r === r) n++; if (n > 3) return; const a = r.yaw, qx = x - X(r.vx != null ? r.vx : r.o.x), qz = z - Z(r.vy != null ? r.vy : r.o.y); o.r = r; o.a = a; o.lx = qx; o.lz = qz; o.h = y - world.hU(r.o.x, r.o.y); }
    stuck.push(o);
  }
  function drawStuck(dt) {
    for (let i = stuck.length - 1; i >= 0; i--) {
      const q = stuck[i]; q.t += dt; let x = q.x, y = q.y, z = q.z, yaw = q.yaw;
      if (q.t > q.life || (q.r && (objs.get(q.r.o.id) !== q.r || !q.r.o.alive))) { stuck.splice(i, 1); continue; }
      if (q.r) { const r = q.r, a = q.a - r.yaw, c = Math.cos(a), s = Math.sin(a), gx = (r.vx != null ? r.vx : r.o.x) + (r.kx || 0), gy = (r.vy != null ? r.vy : r.o.y) + (r.ky || 0); x = X(gx) + q.lx * c - q.lz * s; z = Z(gy) + q.lx * s + q.lz * c; y = (r.o.fly ? r.alt : world.hU(gx, gy)) + q.h; yaw = q.yaw - a; }
      const k = Math.min(1, (q.life - q.t) / 0.5) * q.s, wob = q.t < 0.35 ? Math.sin(q.t * 90) * 0.09 * (1 - q.t / 0.35) : 0; // (it quivers, and at the end it is gone)
      ctx.arrow(q.key, x, y, z, yaw, k, (q.th + wob) / HALF);
    }
  }

  // ---------------------------------------------------------------- what it looks like
  const P = { x: 0, y: 0, z: 0, bx: 1, bz: 0, gx: 0, gz: 0, gy: 0, r: 4, out: 0 }; // the spot that is hit, the way back to who struck (bx, bz), the ground under the one hit
  const SOLID = { arm: 1, veh: 1, str: 1, ship: 1, sub: 1 };
  // how high up he is hit this time, 0..1: by his number and how often he has been hit, not by chance. The same battle then looks the same, and whoever dies of it falls the same
  const lot = r => { if (!r || !r.o) return Math.random(); r.hitN = (r.hitN || 0) + 1; const v = Math.sin(r.o.id * 12.9898 + r.hitN * 78.233) * 43758.5453; return v - Math.floor(v); };
  function spot(e, r) {
    const u = r && r.o, x0 = u && u.alive && r.vx != null && r.kind === 'unit' ? r.vx : e.x, y0 = u && u.alive && r.vy != null && r.kind === 'unit' ? r.vy : e.y, solid = SOLID[e.cls];
    let dx = 1, dy = 0; if (e.sx != null) { dx = e.sx - x0; dy = e.sy - y0; } else if (r) { dx = Math.cos(r.yaw); dy = -Math.sin(r.yaw); } const L = Math.hypot(dx, dy) || 1;
    P.bx = dx / L; P.bz = dy / L; const tall = u && u.def && r.kind === 'unit' ? ctx.larger(u.def) : 1; P.r = ((u && u.r) || (solid ? 10 : 4)) * tall; const out = e.block ? 0 : P.r * (!solid && e.cls !== 'cav' ? 0.42 : e.melee ? 0.55 : 0.7) * (r && r.kind === 'bld' ? 1.05 : 1); // (a soldier is thinner than the circle he takes up)
    P.out = out; P.gx = X(x0); P.gz = Z(y0); P.x = P.gx + P.bx * out; P.z = P.gz + P.bz * out; P.gy = world.hU(x0, y0);
    if (e.cls === 'ship' || e.cls === 'sub') { P.gy = world.water; P.y = world.water + 3; } // (a hull: just over the waterline)
    else P.y = e.block ? world.hS(e.x, e.y) + (e.a || 0) * ALT * 0.5 + 1 : e.a ? (r && r.alt) || world.hS(e.x, e.y) + e.a * ALT : P.gy + (solid ? 6.5 : e.cls === 'cav' ? 11 : 7.4) * (u && u.def && u.def.scale > 1 ? Math.min(1.5, u.def.scale) : 1) * tall + chest(u) * (0.6 + 0.8 * lot(r));
    if (LARGE.k > 0.02) { const c = ctx.camera.position, dx = c.x - P.x, dy = c.y - P.y, dz = c.z - P.z, q = 12 * LARGE.k / (Math.hypot(dx, dy, dz) || 1); P.x += dx * q; P.y += dy * q; P.z += dz * q; } // (from where a battle is watched: in front of the men round them, or nobody sees it)
    return P;
  }
  const HARD = { hinf: 1, cav: 1, arm: 1, veh: 1, ship: 1, sub: 1 }, stuffOf = e => e.block === 'tree' ? C.wood : e.block === 'rock' ? C.stone : sideAge(0) <= 2 ? C.wood : C.stone;
  const back = (p, up, side = 0) => [p.bx - p.bz * side, up, p.bz + p.bx * side];
  const away = (p, up, side = 0) => [-p.bx - p.bz * side, up, -p.bz + p.bx * side];
  // where it comes out of a soft body: what flies on is seen behind him, inside him nobody sees it
  const past = p => { const q = p.out * 2.2; return { ...p, x: p.x - p.bx * q, z: p.z - p.bz * q }; }, off = (p, e) => (SOLID[e.cls] ? p : past(p)); // (off: off a hull it goes up from where it was hit)
  // sparks: away from who struck and up, so that one sees from where the blow came; they fall and hop on the ground (r)
  const needles = (p, s, c, o = {}) => sh.spike.add({ x: p.x, y: p.y, z: p.z, d: o.d || away(p, o.up != null ? o.up : 0.5, rnd(-0.35, 0.35)), s, p: o.wide != null ? o.wide : 0.62, q: o.fat || 0.036, r: p.gy, life: o.life || 0.4 + s * 0.014, hot: c[0], glow: o.glow || 2.2, cool: c[1], delay: o.delay });
  // the hot heart of a hit: small, soft, gone in a moment
  const heat = (p, s, c, life = 0.11, glow = 2.2) => sh.spot.add({ x: p.x, y: p.y, z: p.z, s, life, hot: c[0], glow, cool: c[1] });
  // flakes of his paint or scraps of his coat (u: who is hit), in the colour of his side
  const flakes = (p, u, s, speed, hard) => { const c = u && TEAM[u.side]; if (c) bits(p, s, [[c[0] * 0.62, c[1] * 0.62, c[2] * 0.62], hard ? C.metal[1] : C.linen], speed, { d: away(p, 0.7), wide: 0.45, life: 1 }); };
  const bits = (p, s, n, speed, o = {}) => sh.shard.add({ x: p.x, y: p.y, z: p.z, d: o.d || back(p, o.up != null ? o.up : 0.9), s, p: o.wide != null ? o.wide : 0.3, q: speed, r: o.gy != null ? o.gy : world.hS(p.x + S.W / 2, p.z + S.MID), life: o.life || 1.3, hot: n[0], cool: n[1], glow: o.glow || 1 });

  // the light of a hit and what flies off: f draws the common one; a race's own (L) is shots.js's. heavy: how big that is, 0: small
  const burst = (L, p, e, heavy, solid, f) => { if (L) ctx.shots.strike(L, p.x, p.y, p.z, heavy, !!solid, !!e.deflect); else f(); };
  // e: the hit, r: who is hit (or null), k: how big, rec: the log's line, L: the look of the race that dealt it, or null (shots.js)
  const show = {
    blade(e, r, k, p, rec, L) {
      const energy = e.type === 'energy', own = L && e.ag > 2 ? L : null, c = own ? tint(own) : energy ? C.red : C.steel, hard = e.deflect || HARD[e.cls], u = r && r.o; // (steel is steel in every race, until its blades shine)
      if (e.cls === 'str' || e.block) { bits(p, 0.5 + 0.35 * k, stuffOf(e), 20 + 9 * k); fx.dust(p.x, p.y, p.z, 2 + 1.5 * k, 0.5); if (k > 1.4) needles(p, 5 * k, c); rec.sparks = 'splinters'; return; }
      if (hard || energy) {
        const q = off(p, e); needles(q, 4.4 * k + 1.8, c, { glow: energy ? 2.8 : 2.2, up: q === p ? 1.5 : 0.7 }); heat(p, 0.5 + 0.38 * k, c, 0.17); if (k > 0.5) flakes(q, u, 0.34 + 0.16 * k, 20 + 7 * k, true); rec.sparks = 'needles, sparks';
      } else { const q = past(p); needles(q, 3.4 * k + 1.7, c, { glow: 1.9 }); heat(p, 0.42 + 0.3 * k, c, 0.16, 2); fx.dust(q.x, q.y, q.z, 2.1 + 1.7 * k, 0.55); if (u && k > 0.35) { flakes(q, u, 0.38 + 0.2 * k, 18 + 8 * k); if (k > 0.7) bits(q, 0.32 + 0.14 * k, [C.linen, C.leather], 16 + 7 * k, { d: away(p, 0.8), wide: 0.3, life: 1 }); } rec.sparks = 'dust, scraps of cloth'; }
      if (k > 1.25) { for (let i = 0; i < 4; i++) fx.dust(p.gx + rnd(-4, 4) * k, p.gy + 1, p.gz + rnd(-4, 4) * k, 3 * k, 0.45); }
      if (k > 1.9) { bits(p, 0.55 * Math.min(k, 2.4), C.metal, 44, { glow: 1.6 }); mark(p.gx - p.bx * p.r, p.gz - p.bz * p.r, { s: 4.4 * k, kind: MARK.crack, life: 12 }); rec.mark = 'cracks, 12 s'; } // (a giant's claw)
      else if (!e.a && (k > 1 || Math.random() < 0.6) && mark(p.gx - p.bx * (p.r * 0.7 + 1.5), p.gz - p.bz * (p.r * 0.7 + 1.5), { s: 2.6 + 1.7 * k, wide: 0.42, way: Math.atan2(-p.bz, -p.bx), kind: MARK.scuff, life: 9, k: 0.85 })) rec.mark = 'furrow, 9 s';
    },
    arrow(e, r, k, p, rec, L) {
      const bolt = e.proj !== 'arrow', key = STAYS[(r && r.shotKey) || (L && ctx.shots.model(L, e.proj, { name: '', dmg: e.dmg })) || (e.proj === 'bolt' ? 'bolt' : 'arrow')], hard = e.deflect || HARD[e.cls] || e.cls === 'str';
      const d = [-p.bx, e.a ? 0.4 : bolt ? -0.16 : -0.42, -p.bz], sink = bolt ? 1.2 : 1.6;
      burst(L, p, e, bolt && hard ? 0.66 * k : 0, hard, () => { if (hard) heat(p, 0.38 + 0.28 * k, C.steel, 0.12); });
      if (hard) { const q = off(p, e); needles(q, 3.2 * k + 1.2, L ? tint(L) : C.steel, { up: q === p ? 1.4 : 0.7 }); } else { const q = past(p); fx.dust(q.x, q.y, q.z, 1.8 + 1.4 * k, 0.55); if (r) flakes(q, r.o, 0.32 + 0.18 * k, 16 + 5 * k); needles(q, 2.2 * k + 1, L ? tint(L) : C.steel, { glow: 1.8 }); }
      rec.sparks = hard ? 'glint, sparks' : 'glint, dust';
      if (e.deflect || e.cls === 'arm' || e.cls === 'veh') { bits(p, 0.42 + 0.2 * k, C.wood, 24); rec.mark = 'none: it breaks on the armour'; }
      else if (!key) rec.mark = 'none: it bursts into light'; else { stick(key, r && r.o.alive ? r : null, p.x - d[0] * sink * 0.4, r ? p.y : world.hS(e.x, e.y) + 1.6, p.z - d[2] * sink * 0.4, d[0], r ? d[1] : -0.9, d[2]); rec.mark = r ? 'it stays stuck in him, 4 to 6 s' : 'it stays stuck, 6 to 10 s'; }
      if (bolt && k > 0.9) { bits(p, 0.5 + 0.3 * k, C.wood, 30, { wide: 0 }); fx.dust(p.x, p.y, p.z, 3 * k, 0.5); }
      if (e.block) sh.crown.add({ x: p.x, y: world.hS(e.x, e.y), z: p.z, d: [p.bx * 0.5, 0.8, p.bz * 0.5], s: 3 * k + 1, p: 0.5, q: 0.13, life: 0.45, hot: C.earth[0], cool: C.earth[1], glow: 1 });
    },
    bullet(e, r, k, p, rec, L) {
      const hard = e.deflect || HARD[e.cls], c = L ? tint(L) : C.fire;
      if (e.block || e.cls === 'ground' || e.cls === 'str') {
        if (e.cls === 'str') { bits(p, 0.32 + 0.3 * k, stuffOf(e), 20); fx.dust(p.x, p.y, p.z, 1.5 + 2 * k, 0.45); heat(p, 0.2 + 0.26 * k, c, 0.06); rec.sparks = 'chips, dust'; }
        else { spurt(p.x, p.z, k, p.bx, p.bz); rec.sparks = 'spurt of earth'; if (mark(p.x, p.z, { s: 0.9 + 1.4 * k, kind: MARK.pock, life: 14 })) rec.mark = 'pock, 14 s'; }
        return;
      }
      if (hard || e.a) { const q = off(p, e); needles(q, 4.4 * k + 1.2, c, { life: 0.32 + 0.1 * k, up: q === p ? rnd(0.9, 1.8) : rnd(0.4, 1) }); burst(L, p, e, 0, hard, () => heat(p, 0.34 + 0.42 * k, c, 0.12)); rec.sparks = 'glint, sparks';
        if (e.deflect && Math.random() < 0.4) { const a = rnd(-1.2, 1.2), q = Math.cos(a), s = Math.sin(a); sh.dart.add({ x: p.x, y: p.y, z: p.z, d: [p.bx * q - p.bz * s, rnd(0.15, 0.6), p.bz * q + p.bx * s], s: 0.26, p: 36, fly: 0.13, hot: c[0], glow: 2, cool: c[1] }); } }
      else { const q = past(p); fx.dust(q.x, q.y, q.z, 1.9 + 1.9 * k, 0.55); if (r && k > 0.3) flakes(q, r.o, 0.32 + 0.24 * k, 18 + 8 * k); needles(q, 2.6 * k + 1, c, { glow: 1.9, life: 0.3 + 0.08 * k }); heat(p, 0.32 + 0.32 * k, c, 0.13, 2); rec.sparks = 'dust, scraps'; }
      if (!e.a && Math.random() < 0.38) { const q = rnd(3, 13), s = rnd(-3, 3), x = p.gx - p.bx * q - p.bz * s, z = p.gz - p.bz * q + p.bx * s; if (mark(x, z, { s: 0.8 + 1.3 * k, kind: MARK.pock, life: 14 })) { spurt(x, z, k * 0.9, p.bx, p.bz); rec.mark = 'pock behind him, 14 s'; } } // (some go through or by, into the ground behind)
    },
    shell(e, r, k, p, rec, L) {
      const u = r && r.o, solid = SOLID[e.cls], rocket = e.proj === 'rocket', g = e.deflect ? 0.7 : 1, c = L ? tint(L) : C.fire;
      if (e.cls === 'ground' || (e.block && e.cls !== 'str')) { const y = world.hS(e.x, e.y); earth(p.x, y, p.z, 7 * k, 0.55, p); fx.dust(p.x, y + 1, p.z, 4 * k, 0.6); fx.flash(p.x, y + 2, p.z, L ? L.c : '#ffd8a0', 5 * k, 0.07); mark(p.x, p.z, { s: 4 * k, kind: MARK.crack, life: 16 }); rec.sparks = 'crown of earth, clods'; rec.mark = 'cracks, 16 s'; return; }
      burst(L, p, e, 0.66 * k, solid, () => { heat(p, (solid ? 1.1 : 0.7) * k * g, C.fire, 0.13, 2.6); if (!e.deflect) for (let i = 0; i < 2; i++) fx.smoke(p.x - p.bx * 2 * i, p.y + 1 + i, p.z - p.bz * 2 * i, 0.4 * k, 0.5, 1); });
      if (solid) {
        needles(p, 8.5 * k * g, e.deflect && !L ? C.steel : c, { wide: e.deflect ? 0.8 : 0.45, glow: 2.6, fat: 0.03, up: e.deflect ? 1.3 : 0.5 }); if (k > 1.1 && !e.deflect) needles(p, 5 * k, c, { d: back(p, 0.8), wide: 0.1, fat: 0.034 }); // (on through him, and a few blown back out of the hole)
        flakes(p, u, 0.3 + 0.2 * k, 30 + 8 * k, true); rec.sparks = 'needles, flakes of paint, splinters';
        if (!e.deflect && !e.a) sh.spot.add({ x: p.x, y: p.y, z: p.z, s: 0.34 + 0.3 * k, life: e.cls === 'str' ? 1.5 : 0.4, hot: c[1], glow: 1.1, cool: [c[1][0] * 0.45, c[1][1] * 0.3, c[1][2] * 0.25] }); // (the dent glows on and cools; on what moves, only for a moment)
        if (e.cls === 'str') bits(p, 0.8 + 0.35 * k, stuffOf(e), 34 + 6 * k, { life: 1.7 }); else bits(p, 0.55 + 0.3 * k, C.metal, 38 + 8 * k, { glow: 2, life: 1.6 });
        if (!e.deflect) { if (!L) { fx.smoke(p.x, p.y + 1, p.z, 0.6 * k, 0.5, 1); if (k > 1.4) { fx.light(p.x, p.y + 12, p.z, '#ffb070', 0.6 * k, 46, 0.15); fx.embers(p.x, p.y, p.z, 3 + 2 * k, 26); } } if (rocket || k > 2.2) sh.jet.add({ x: p.x, y: p.y, z: p.z, d: back(p, 0.15), s: 6.5 * k, p: 0.17, q: 0, life: 0.17, hot: c[0], glow: 2, cool: c[1] }); } // (it blows back out of the hole it made)
        if (!e.a && mark(p.gx + p.bx * (p.r + 2), p.gz + p.bz * (p.r + 2), { s: 3.6 * k, kind: MARK.soot, life: 16, k: 0.9 })) rec.mark = 'soot, 16 s';
      } else { earth(p.gx - p.bx * 3, p.gy, p.gz - p.bz * 3, 5.4 * k, 0.6, p); fx.dust(p.x, p.y, p.z, 2.4 * k, 0.45); rec.sparks = 'crown of earth, sparks'; if (mark(p.gx - p.bx * 3, p.gz - p.bz * 3, { s: 3.6 * k, kind: MARK.crack, life: 16 })) rec.mark = 'cracks, 16 s'; } // (through him, into the ground)
    },
    energy(e, r, k, p, rec, L) {
      const blue = !L && (e.type === 'aa' || e.proj === 'plasma' || !e.proj), c = L ? tint(L) : blue ? C.blue : C.red, css = L ? L.c : blue ? '#9fdcff' : '#ff8a5a', u = r && r.o;
      const on = off(p, e); needles(on, 5 * k + 1.4, c, { glow: 2.8, wide: 0.35, up: on === p ? 1.3 : 0.5, life: 0.36 + 0.07 * k }); if (k > 0.9) needles(p, 3.4 * k, c, { d: back(p, 1.1), wide: 0, glow: 2.8, delay: 0.03 }); heat(p, 0.45 + 0.62 * k, c, 0.2 + 0.05 * k, 2.8); if (k > 0.6) flakes(on, u, 0.34 + 0.18 * k, 24 + 6 * k, HARD[e.cls]); rec.sparks = 'molten needles, sparks'; // (what it melts splashes on and back)
      burst(L, p, e, k > 1.4 ? 0.66 * k : 0, SOLID[e.cls], () => { if (k > 0.8) fx.smoke(p.x, p.y + 1.5, p.z, 0.34 * k, 0.4, 1); });
      if (k > 1.4) {
        bits(p, 0.4 + 0.24 * k, HARD[e.cls] || e.cls === 'str' ? C.metal : C.earth, 34 + 6 * k, { glow: 2.6, life: 1.6 });
        if (!L) { fx.embers(p.x, p.y, p.z, 4 + 2 * k, 24 + 5 * k, blue ? '#9fdcff' : '#ffb45a'); fx.light(p.x, p.y + 12, p.z, css, 0.6 * k, 60, 0.22); fx.smoke(p.x, p.y + 2, p.z, 0.45 * k, 0.45, 1); }
        sh.jet.add({ x: p.x, y: p.y, z: p.z, d: back(p, 0.25), s: 5 * k, p: 0.15, q: 0, life: 0.2, hot: c[0], glow: 2.4, cool: c[1] });
      }
      if (!e.a && (k > 1.2 || Math.random() < 0.3)) { const q = k > 1.4 ? p.r * 0.2 : p.r + rnd(1, 5); if (mark(p.gx - p.bx * q, p.gz - p.bz * q, { s: 1.5 + 2.4 * k, kind: MARK.molten, life: 7 + 2 * k })) rec.mark = 'molten spot, cools in 3 s, gone in ' + (7 + 2 * k).toFixed(0); }
    }
  };
  show.bolt = show.arrow; show.fire = (e, r, k, p, rec) => { rec.sparks = 'the fireball itself'; rec.mark = 'its scorch, that cools'; }; // (fireball.js)
  // where a lightning goes to earth: it runs on over the ground in a few small ones, the ground steams and glows, and all round is lit. k: how big; css: its light
  function struck(x, y, z, k, c, css) {
    const n = k > 1 ? 7 : 4, a0 = rnd(0, 6.283);
    for (let i = 0; i < n; i++) {
      const a = a0 + (i + rnd(-0.3, 0.3)) / n * 6.283, L = rnd(8, 17) * k, q = a + 0.5 * 6.283 / n, R = (k > 1 ? 9 : 7) * k; sh.bolt.add({ x, y: y + 0.7, z, d: [Math.cos(a), 0.03, Math.sin(a)], s: 0.2 * k, p: L, q: L * 0.16, life: rnd(0.16, 0.3), delay: rnd(0, 0.06), halo: 2.6 * k, hot: c[0], glow: 2.4, cool: c[1] });
      if (k > 1 || i % 2) sh.bolt.add({ x: x + Math.cos(a) * R, y: y + 0.9, z: z + Math.sin(a) * R, d: [-Math.sin(q), 0.02, Math.cos(q)], s: 0.13 * k, p: R * 1.1, q: R * 0.16, life: rnd(0.14, 0.24), delay: 0.07 + rnd(0, 0.09), halo: 1.6 * k, hot: c[0], glow: 2.1, cool: c[1] }); // (a ring of small ones runs round it)
      mark(x + Math.cos(a) * L * 0.42, z + Math.sin(a) * L * 0.42, { s: L * 0.5, wide: 0.2, way: Math.atan2(Math.sin(a), Math.cos(a)), kind: MARK.soot, life: 14, k: 0.95 }); // (and each leaves a black ray: a scorched star)
    }
    for (let i = 0; i < (k > 1 ? 4 : 2); i++) fx.steam(x + rnd(-3, 3) * k, y + 1, z + rnd(-3, 3) * k, 0.32 * k, 0.2, 0.5);
    if (css) fx.light(x, y + 13, z, css, 0.9, 64, 0.2); mark(x, z, { s: 3.4 * k, kind: MARK.soot, life: 14, k: 0.8 }); mark(x, z, { s: 1.9 * k, kind: MARK.molten, life: 7 });
  }
  // a bullet into the ground; a tongue or two of earth thrown back at who fired
  function spurt(x, z, k, bx, bz) { const y = world.hS(x + S.W / 2, z + S.MID); sh.crown.add({ x, y, z, d: [bx * 0.45, 0.85, bz * 0.45], s: 2.6 + 5.2 * k, p: 0.2, q: 0.085, life: 0.42 + 0.12 * k, hot: C.earth[0], cool: C.earth[1], glow: 1 }); fx.dust(x, y + 0.8, z, 1.2 + 1.6 * k, 0.42); }
  // earth thrown up: a crown s high, out as wide as p of that, and clods; q: the way back to who fired (it leans that way)
  function earth(x, y, z, s, p, q, glow = 1) {
    const d = q ? [q.bx * 0.35, 0.9, q.bz * 0.35] : null;
    sh.crown.add({ x, y: y - 0.3, z, d, s, p, q: 0.07, life: 0.62 + 0.06 * Math.sqrt(s), hot: C.earth[0], cool: C.earth[1], glow });
    sh.shard.add({ x, y: y + 1, z, d: d || [0, 1, 0], s: 0.5 + 0.055 * s, p: 0.45, q: 20 + 5.5 * Math.sqrt(s) * 1.6, r: y, life: 1.9, hot: C.earth[0], cool: C.earth[1], glow: 1 });
  }

  // the trail of his blow, which lands in `left` seconds: a band follows the end of the blade, wherever it is drawn (view.js blade), solid
  // where it goes fast: a crescent behind a sword, a line behind the point of a spear. It stops when he does. Only the blow itself leaves
  // one, not how he brings the blade up or takes it back (mouths.js bladeOf)
  const trails = [], way = Array.from({ length: sh.LONG }, () => new Array(7).fill(0));
  function trail(r, left) {
    r.trailT = ctx.time() + left; if (!near(4)) return; let q = trails.find(t => t.r === r); if (!q) { if (trails.length > 31) trails.shift(); trails.push(q = { r, p: [], s: 0 }); }
    const u = r.o, w = (u.weapons || []).find(d => d.melee) || {}, energy = w.type === 'energy', L = energy && ctx.lookOf(u); q.end = q.s + left + 0.22; q.c = L ? tint(L) : energy ? C.red : C.edge; q.glow = energy ? 2.2 : 1.1; q.thin = 0.45 + 0.35 * size('blade', w.dmg); q.rec = null;
  }
  function drawTrails(dt) {
    const TAIL = 0.075 * (1 + 0.35 * LARGE.k), wide = 1 + 0.4 * LARGE.k, day = AIR.lit.value, hour = clamp(0.35 + 0.95 * (day.r * 0.3 + day.g * 0.6 + day.b * 0.1), 0.45, 1.25); // (s; from where a battle is watched it stands a little longer and broader in the air, or nobody sees it. Steel only throws back the light there is: dim in the evening)
    sh.band.begin();
    for (let i = 0; i < trails.length; i++) {
      const q = trails[i], r = q.r, u = r.o, P = q.p, still = r.j && r.j.still, b = u.alive && q.s < q.end && !still ? ctx.blade(r) : null; if (!still) q.s += dt;
      if (b && b.on) {
        const l = P[P.length - 1], v = l ? Math.hypot(b.end[0] - l[0], b.end[1] - l[1], b.end[2] - l[2]) / Math.max(1e-4, q.s - l[7]) : 0, on = b.stab && l ? clamp((pointFirst([l, null], [b.end, b.in]) - 0.55) / 0.25, 0, 1) : 1; q.stab = b.stab;
        P.push([...b.end, ...b.in, clamp((v / (b.top || 1) - 0.25) / 0.3, 0, 1) * on, q.s]); if (P.length === 2) P[0][6] = P[1][6]; else if (P.length > 2 && !P[P.length - 1][6] && !P[P.length - 2][6]) P.splice(0, P.length - 1);
      }
      while (P.length > 1 && P[1][7] < q.s - TAIL) P.shift();
      if (q.s >= q.end && (P.length < 2 || P[P.length - 1][7] < q.s - TAIL)) { trails.splice(i--, 1); continue; } if (P.length < 2) continue;
      // the band: so many places evenly in time over the last eighth of a second, on a smooth curve through the ones it was drawn at
      const t1 = P[P.length - 1][7], t0 = Math.max(P[0][7], q.s - TAIL); if (t1 - t0 < 1e-3) continue; let k = 0, most = 0;
      for (let n = 0; n < way.length; n++) {
        const t = t0 + (t1 - t0) * n / (way.length - 1); while (k < P.length - 2 && P[k + 1][7] < t) k++;
        const p0 = P[Math.max(0, k - 1)], p1 = P[k], p2 = P[k + 1], p3 = P[Math.min(P.length - 1, k + 2)], f = clamp((t - p1[7]) / (p2[7] - p1[7]), 0, 1), f2 = f * f, f3 = f2 * f, o = way[n];
        for (let c = 0; c < 6; c++) o[c] = 0.5 * (2 * p1[c] + (p2[c] - p0[c]) * f + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * f2 + (3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * f3);
        o[6] = (p1[6] + (p2[6] - p1[6]) * f) * clamp(1.15 - (q.s - t1) / TAIL, 0, 1); most = Math.max(most, o[6]);
      }
      if (q.stab) { // (a stab's lies along the shaft, a good two times as far back from the point as that has come)
        const e = P[P.length - 1], sx = e[3] - e[0], sy = e[4] - e[1], sz = e[5] - e[2], L2 = sx * sx + sy * sy + sz * sz || 1;
        for (const o of way) { const d = Math.max(0, (o[0] - e[0]) * sx + (o[1] - e[1]) * sy + (o[2] - e[2]) * sz) / L2 * 2.4; o[0] = e[0] + sx * d; o[1] = e[1] + sy * d; o[2] = e[2] + sz * d; }
      }
      if (most < 0.06) continue; const steel = q.c === C.edge; sh.band.add(way, q.c[0], steel ? q.glow * hour : q.glow * (1 + 0.5 * LARGE.k), steel ? q.c[1].map(v => v * hour) : q.c[1], q.thin * wide, ctx.camera.position, q.stab);
      if (log) { if (!q.rec) { q.rec = note({ kind: 'swing', what: q.stab ? 'streak' : 'crescent', by: u.key }); q.rec.from = now; } q.rec.ms = Math.round((now - q.rec.from + dt) * 1000); }
    }
    sh.band.end();
  }

  // ---------------------------------------------------------------- what it sounds like: two or three layers, each +-5% in pitch
  const layers = {
    blade: (e, k) => e.cls === 'str' || e.block ? [[e.type === 'blade' ? 'block' : 'blunt', 0], ['debris', -8, 0.03]] : e.type === 'energy' ? [['zap', -4, 0, 1.25], ['armor', -4], ['blunt', -8, 0.02, 0.85]]
      : e.deflect || HARD[e.cls] ? [[Math.random() < 0.4 ? 'clash' : 'armor', 0], ['blunt', -9 + 3 * k, 0.012, 0.9]].concat(k > 1.6 ? [['ballhit', -4, 0.02, 0.8]] : []) : [['flesh', 0], [e.type === 'pen' ? 'blunt' : 'block', -10 + 3 * k, 0.01, 0.95]],
    arrow: (e, k) => e.deflect || HARD[e.cls] ? [['arrowhit', 0], ['ping', -2, 0.01, 0.9]] : [['arrowhit', -2], ['flesh', -6, 0.01, 1.1]],
    bolt: (e, k) => [['arrowhit', 4, 0, 0.8], [HARD[e.cls] || e.cls === 'str' ? 'armor' : 'flesh', 0, 0.008, 0.85], ['blunt', -5 + 3 * k, 0.015, 0.8]],
    bullet: (e, k) => e.type === 'aa' ? null : e.deflect || HARD[e.cls] ? [[Math.random() < 0.3 ? 'ric' : 'ping', 2], ['bdirt', -4, 0.02, 0.8]] : e.block || e.cls === 'ground' || e.cls === 'str' ? [['bdirt', 4], ['ric', -4, 0.03]] : [['bflesh', 3], ['bdirt', -3, 0.03]],
    shell: (e, k) => HARD[e.cls] && e.cls !== 'hinf' ? [['armor', 5, 0, 0.62], ['ballhit', 0, 0.006, 0.72], ['boom_s', -9 + 4 * k, 0.012, e.proj === 'rocket' ? 1.1 : 0.9]].concat(k > 1.6 ? [['debris', -2, 0.22]] : []) : e.cls === 'str' || e.block ? [['ballhit', 0], ['boom_s', -8 + 3 * k, 0.012], ['debris', -2, 0.18]] : [['blunt', 2, 0, 0.75], ['boom_s', -9 + 3 * k, 0.01], ['bdirt', 4, 0.05, 0.7]],
    fire: (e, k) => [['boom_s', -6 + 4 * k, 0, 1.4], ['flamer', 0, 0.01, 1.25], HARD[e.cls] || e.cls === 'str' ? ['armor', -4, 0.012, 0.9] : ['flesh', -4, 0.012]],
    energy: (e, k) => k > 1.4 ? [['zap', 2, 0, 0.8], ['boom_s', -8 + 2 * k, 0.01, 1.15], ['fire', 2, 0.08, 1.2]] : [['zap', -9 + 4 * k, 0, 1.35], ['fire', -4, 0.03, 1.5]]
  };
  function sound(kind, e, k, x, y, h, rec) {
    const list = ctx.sfx && layers[kind](e, k); if (!list) return; rec.sound = [];
    for (const [bank, gain = 0, delay = 0, rate = 1] of list) { const q = ctx.sfx.request(bank, x, y, { h, gain, delay, rate, pitch: 0.05 }); if (q) rec.sound.push(q); }
  }

  // ---------------------------------------------------------------- the events
  let swung = null; // whose blow the next melee hits are (the sim sends his swing just before them)
  // it lands. r: who is hit (or null), by: whose blow it is, fire: a fireball did it
  function strike(e, r, vis, knock, by, fire) {
    const u = r && r.o, kind = fire ? 'fire' : kindOf(e), I = hardness(e.dmg, u ? 1 - u.side : 0), k = size(kind, e.dmg), alive = u && u.alive && objs.get(u.id) === r;
    const rec = note({ kind: 'hit', what: kind, proj: e.proj || (e.melee ? 'melee' : null), type: e.type, on: u ? u.key || (r.kind === 'bld' ? 'building' : '') : e.block || e.cls, dmg: Math.round(e.dmg || 0), I: +I.toFixed(3), size: +k.toFixed(2), x: Math.round(e.x), y: Math.round(e.y) });
    const p = vis && e.x != null && !api.sea(e) ? spot(e, r) : null; if (p && u) r.hitAt = clamp((p.y - p.gy) / (u.cls === 'cav' ? 21 : 14.5) / Math.max(1, unitScale(u.def || {})) / ctx.larger(u.def || {}), 0.1, 0.95); // (how high up it was hit, a share of its height)
    if (u && !alive) rec.dead = true; // (it killed him: his fall is view.js's)
    if (alive) { feel(r, I, (e.dmg || 0) / Math.max(1, u.maxHp || 100), rec); knock(e, rec); }
    if (by && by.o.alive && alive && r.j.hold > 0) freeze(by, Math.min(0.06, r.j.hold)); // (who strikes feels it in his arms: he stops a moment too)
    if (!p) return;
    if (near(5 * k)) show[kind](e, r, k, p, rec, ctx.lookBy(e)); else fx.flash(p.x, p.y, p.z, '#ffe6b0', 3 + 2 * k, 0.05); // (from far off: a glint)
    sound(kind, e, k, e.x, e.y, e.a ? e.a * 1.4 : 0, rec); if (!fire) shake(I, p.x, p.y, p.z, rec); // (a fireball shakes the ground by itself, like an explosion)
  }
  // a spell's hits wait here for the event that says how it goes (zap, fork: before them or after them, but in the same step). Lightning
  // takes a moment from one foe to the next; of a fireball they hear when it lands, or, if it never does (nobody saw it), a little later
  const spells = [], casts = [], burning = [];
  function settle() {
    for (const { e, go } of spells) {
      let q = null; for (const l of casts) { const i = l.findIndex(p => Math.abs(p.x - e.x) + Math.abs(p.y - e.y) < 0.01); if (i >= 0) { q = l.splice(i, 1)[0]; break; } }
      const from = q && q.n ? Object.assign({}, e, { sx: q.fx, sy: q.fy }) : e; // (it comes from the last one it struck)
      if (q && q.fire) burning.push({ id: q.id, n: q.n, until: now + 0.4 + 0.3 * q.n, go: () => go(from, true) }); else later(q ? q.n * JUMP : 0, () => go(from, false));
    }
    spells.length = casts.length = 0;
  }
  const api = {
    get on() { return on; },
    juice(v) { if (v != null) { on = !!v; if (!on) { api.clear(); for (const [, r] of objs) r.j = null; } } return on; },
    quake(v) { if (v != null) quake = !!v; return quake; }, // (the camera's share alone)
    record(v) { log = v ? [] : null; return log; },
    get log() { return log; }, get clock() { return now; }, drawn: id => objs.get(id), // (tests: hits.js, fx-lab.js; drawn: a unit as the view has it, .j what it feels)
    sea: e => e.type === 'torp' || e.block === 'shoal', // (what runs into it under water: view.js draws it, sfx.js plays it)
    pace, hold, shoved,
    // a hit of the sim's. knock: the view's own shove (view.js hitKnock)
    hit(e, vis, knock) {
      const r = e.id != null ? objs.get(e.id) : null; if (r) state(r).told = ctx.time();
      if (e.type === 'energy' && !e.proj && !e.melee && !e.block) { spells.push({ e, go: (q, fire) => strike(q, r, vis, knock, null, fire) }); return; }
      const by = e.melee ? swung : null; later(by ? ctx.beatLeft(by) : 0, () => strike(e, r, vis, knock, by));
    },
    // the event of a spell, in the same step as its hits: whom it struck, one after the other. fire: it comes as a fireball
    cast(e, fire) { const p = e.pts || [0, 0, e.x, e.y], at = []; for (let i = 2; i < p.length; i += 2) at.push({ x: p[i], y: p[i + 1], fx: p[i - 2], fy: p[i - 1], n: i / 2 - 1, id: e.id, fire }); casts.push(at); },
    // a fireball has hit (firecast.js land)
    burnt(at) {
      settle(); for (let i = 0; i < burning.length; i++) { const b = burning[i]; if (b.id !== at.id || (at.last ? b.n < at.leap : b.n !== at.leap)) continue; burning.splice(i--, 1); later((b.n - at.leap) * 0.06, b.go); if (!at.last) break; }
    },
    // a blow is dealt (the hits that follow are his). One the view did not see coming shows its trail now
    swing(e, r, vis) { swung = r || null; if (on && r && vis && !(ctx.time() - r.trailT < 0.4)) trail(r, ctx.beatLeft(r)); },
    // someone stands in a blast: near its middle it is a hit like any other, further out less (f: 1 .. 0)
    blasted(r, e, f) { const u = r.o, dmg = (e.dmg || 0) * f; if (!on || !u.alive || f < 0.12) return; state(r).told = ctx.time(); feel(r, hardness(dmg, e.side), dmg / Math.max(1, u.maxHp || 100), note({ kind: 'blast', what: e.proj || 'blast', on: u.key, dmg: Math.round(dmg), I: +hardness(dmg, e.side).toFixed(3), x: Math.round(u.x), y: Math.round(u.y) })); },
    // an explosion on the ground: what it throws up. k: the size fx.blast drew it at; the fire and smoke are fx.js's own (L: shots.js's;
    // one that is all light, the elves', throws up no earth)
    boom(e, x, y, z, k, L = null) {
      const q = Math.pow(k, 0.74), bomb = e.proj === 'bomb', cold = e.proj === 'plasma' || e.type === 'energy', light = !!(L && L.bloom), I = hardness(e.dmg, e.side), rec = note({ kind: 'boom', what: bomb ? 'bomb' : cold ? 'energy' : 'shell', proj: e.proj, type: e.type, dmg: Math.round(e.dmg || 0), I: +I.toFixed(3), size: +k.toFixed(2), x: Math.round(e.x), y: Math.round(e.y), sparks: light ? 'star, shock ring, its own light' : 'crown of earth, clods, splinters' });
      const life = 0.85 + 0.12 * q, lump = Math.max(1, Math.pow(q / 1.9, 0.6)), slim = Math.max(1, 0.5 + 0.5 * q); // (what a bigger one throws goes farther; it does not get as much thicker, or the clods and needles of the biggest are as big as trees)
      const solid = !light && !fx.toon.films; // (the earth it throws up is a film: toon.js filmE. Before that is in, solid needles)
      if (solid) sh.crown.add({ x, y: y - 0.4, z, s: 18 * q, p: 1.15, q: 0.05 / lump, life, hot: C.earth[0], cool: C.earth[1], glow: cold ? 1 : 1.6 });
      if (solid && (k > 0.9 || bomb)) sh.crown.add({ x, y: y - 0.4, z, s: 27 * q, p: 0.42, q: 0.036 / lump, life: life * 1.15, delay: 0.025, hot: C.earth[0], cool: C.earth[1], glow: cold ? 1 : 1.6 });
      if (bomb && solid) sh.crown.add({ x, y: y - 0.4, z, s: 10 * q, p: 3, q: 0.085 / lump, life: life * 0.95, hot: C.earth[0], cool: C.dust[1], glow: 1.3 }); // (a bomb throws low and wide as well)
      if (!light) sh.shard.add({ x, y: y + 2, z, s: 0.42 + 0.24 * q, p: 0.25, q: 44 + 15 * q, r: y, life: 2.1, hot: C.earth[0], cool: C.earth[0], glow: 0.8 }); if (!L) sh.shard.add({ x, y: y + 3, z, s: 0.6 + 0.3 * q, p: 0.05, q: 58 + 15 * q, r: y, life: 1.9, hot: C.metal[0], cool: C.metal[1], glow: 2.4 });
      const c = L ? tint(L) : cold ? C.blue : C.fire; if (!light && (cold || fx.leads > 0.7)) sh.spike.add({ x, y: y + 2 * q, z, s: 15 * q, p: 0, q: 0.035 / slim, life: 0.2 + 0.03 * q, hot: c[0], glow: 2.1, cool: c[1] }); if (cold && !light) sh.ring.add({ x, y: y + 0.6, z, s: Math.max(13 * q, (e.r || 14) * 1.05), p: 0.06, q: 1, life: 0.22 + 0.04 * q, hot: c[0], glow: 1.4, cool: c[1] }); // (only plasma has a line of light round it: round a blast of fire it was a ring of chalk; the swell of dust there is fx.js's own. Needles only out of the blast that leads)
      if (cold && !light && near(3)) for (let i = 0, n = Math.min(8, 3 + Math.round(1.6 * q)), a0 = rnd(0, 6.283); i < n; i++) { const a = a0 + (i + rnd(-0.3, 0.3)) / n * 6.283, r = (e.air ? 14 : 19) * q * rnd(0.6, 1.1), h = rnd(5, 15) * q, d = [Math.cos(a) * r, -h, Math.sin(a) * r * 0.9], D = Math.hypot(...d); sh.bolt.add({ x: x + d[0] * 0.1, y: y + h, z: z + d[2] * 0.1, d, s: 0.26 + 0.1 * q, p: D, q: D * 0.2, life: rnd(0.16, 0.3), delay: 0.03 + i * 0.05, halo: 3 + 2.4 * q, hot: [0.86, 0.92, 1], glow: 2, cool: [0.4, 0.22, 1] }); } // (plasma is a hollow fire: arcs leap out of its heart and strike the ground round it, one after the other)
      if (light) { if ((e.dmg || 0) < 120) mark(x, z, { s: 5 * q, kind: MARK.soot, life: 14, k: 0.5 }); rec.mark = 'a light on the ground that dies away'; }
      else if (cold) { mark(x, z, { s: 6 * q, kind: MARK.molten, life: 14, k: 0.85 }); rec.mark = 'crater, molten spot that cools'; } else if ((e.dmg || 0) < 120) { mark(x, z, { s: 5.5 * q, kind: MARK.soot, life: 18 }); rec.mark = 'soot, 18 s'; } else rec.mark = 'crater, stays'; // (a crater of its own: world.js, dmg 120 and up)
    },
    // a gun full of small shot: it combs the ground and whoever stands on it
    canister(e, x, z) {
      const R = e.r || 14, n = near(3) ? 5 + Math.round(R / 4) : 2, rec = note({ kind: 'boom', what: 'canister', proj: e.proj, type: e.type, dmg: Math.round(e.dmg || 0), I: +hardness(e.dmg, e.side).toFixed(3), sparks: 'spurts of earth', mark: 'pocks, 14 s' });
      for (let i = 0; i < n; i++) { const a = rnd(0, 6.283), q = Math.sqrt(Math.random()) * R, px = x + Math.cos(a) * q, pz = z + Math.sin(a) * q; later(i * 0.012, () => { spurt(px, pz, rnd(0.35, 0.6), 0, 0); mark(px, pz, { s: rnd(1.2, 1.9), kind: MARK.pock, life: 14 }); }); }
      if (ctx.sfx) rec.sound = [['bdirt', 5, 0, 0.8], ['bdirt', 2, 0.05, 1], ['flesh', -4, 0.02, 1]].map(([b, gain, delay, rate]) => ctx.sfx.request(b, e.x, e.y, { gain, delay, rate, pitch: 0.05 })).filter(Boolean);
    },
    // ---- spells. Lightning jumps from one to the next (n: the how manieth jump), each a little later than the last
    arc(a, b, n, look = null) {
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d), wait = n * JUMP, c = look ? tint(look) : C.blue; if (!near(3)) return wait;
      const gy = world.hS(b[0] + S.W / 2, b[2] + S.MID);
      sh.bolt.add({ x: a[0], y: a[1], z: a[2], d, s: 0.4 + 0.16 * LARGE.k, p: L, q: Math.min(9, 1.5 + L * 0.13), life: 0.34, delay: wait, hot: c[0], glow: 3.2, cool: c[1] });
      sh.spike.add({ x: b[0], y: b[1], z: b[2], d: [d[0], L * 0.45, d[2]], s: 6.5, p: 0.2, q: 0.032, r: gy, life: 0.5, delay: wait, hot: c[0], glow: 2.6, cool: c[1] }); sh.spot.add({ x: b[0], y: b[1], z: b[2], s: 1.1, life: 0.16, delay: wait, hot: c[0], glow: 2.6, cool: c[1] });
      later(wait, () => struck(b[0], gy, b[2], 0.75, c, look ? look.c : '#a9b8ff'));
      note({ kind: 'spell', what: 'forked lightning', jump: n + 1, x: Math.round(b[0] + S.W / 2), y: Math.round(b[2] + S.MID), sparks: 'arc, needles, sparks over the ground' }); return wait; // (when it is there)
    },
    // a thunderbolt out of the sky, onto the ground or onto something that flies
    thunder(a, b, ground, look = null) {
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d), c = look ? tint(look) : C.blue;
      sh.bolt.add({ x: a[0], y: a[1], z: a[2], d, s: 0.85 + 0.3 * LARGE.k, p: L, q: Math.min(24, 6 + L * 0.08), life: 0.44, halo: 20, hot: c[0], glow: 3.6, cool: c[1] }); sh.spike.add({ x: b[0], y: b[1], z: b[2], s: 13, p: 0.1, q: 0.026, r: b[1] - 2.4, life: 0.62, hot: c[0], glow: 2.8, cool: c[1] }); sh.spot.add({ x: b[0], y: b[1], z: b[2], s: 2.4, life: 0.22, hot: c[0], glow: 3, cool: c[1] });
      if (ground) { const y = b[1] - 2.4; struck(b[0], y, b[2], 1.7, c, null); earth(b[0], y, b[2], 8, 0.75); mark(b[0], b[2], { s: 8, kind: MARK.soot, life: 16 }); }
      note({ kind: 'spell', what: 'thunderbolt', x: Math.round(b[0] + S.W / 2), y: Math.round(b[2] + S.MID), sparks: 'bolt that strikes three times, needles, ring, clods', mark: ground ? 'soot, 16 s, and a glowing spot' : 'none: it flies' });
    },
    // a wave that stops machines: the dome of force it runs out in, and an arc to every one it stops
    emp(e, x, y, z, R, L = null) {
      const c = L ? tint(L) : C.blue;
      sh.cage.add({ x, y, z, s: R, p: 0.42 + R * 0.003, life: 0.8, hot: c[0], glow: 1.7, cool: c[1] }); sh.ring.add({ x, y: y + 1, z, s: R * 1.05, p: 0.03, q: 1.8, life: 0.5, hot: c[0], glow: 1.5, cool: c[1] }); let n = 0;
      for (const [, r] of objs) { const u = r.o; if (r.kind !== 'unit' || !u.alive || !(u.stunT > ctx.time()) || n > 9 || Math.hypot(u.x - e.x, u.y - e.y) > R + (u.r || 5)) continue; const q = [X(u.x), (u.fly ? r.alt : world.hU(u.x, u.y)) + 5, Z(u.y)], wait = 0.06 + 0.2 * Math.hypot(u.x - e.x, u.y - e.y) / R; n++; later(wait, () => { fx.crackle(q[0], q[1], q[2], 11, 3, L ? L.ramp : RAMP.plasma); needles({ x: q[0], y: q[1], z: q[2] }, 6, c, { d: [0, 1, 0], wide: -0.1, glow: 2.2 }); }); }
      note({ kind: 'spell', what: 'EMP', x: Math.round(e.x), y: Math.round(e.y), sparks: 'ribbed dome, wave, arcs on what it stopped' });
    },
    // roots break out under everyone they hold, and here and there between them (L: thorns and crystals of its own, shots.js root; then
    // only the earth breaks here)
    roots(e, R, L = null) {
      const at = []; for (const [, r] of objs) { const u = r.o; if (r.kind === 'unit' && u.alive && u.rootT > ctx.time() && Math.hypot(u.x - e.x, u.y - e.y) < R + 12 && at.length < 12) at.push([r.vx != null ? r.vx : u.x, r.vy != null ? r.vy : u.y, (u.r || 5) * 1.5 + 1.5, u.cls === 'cav' ? 16 : 10 + (u.r || 5) * 0.4]); }
      for (let i = 0; i < 6; i++) { const a = rnd(0, 6.283), q = Math.sqrt(Math.random()) * R * 0.9; at.push([e.x + Math.cos(a) * q, e.y + Math.sin(a) * q, rnd(4, 7), rnd(6, 11)]); }
      for (const [gx, gy, w, h] of at) { const y = world.hS(gx, gy), wait = 0.12 * Math.hypot(gx - e.x, gy - e.y) / R; if (!L) sh.root.add({ x: X(gx), y, z: Z(gy), s: w, p: h, life: rnd(1.5, 2.1), delay: wait, hot: C.wood[0], cool: C.leaf[1] }); sh.crown.add({ x: X(gx), y, z: Z(gy), s: h * 0.5, p: 0.7, q: 0.11, life: 0.55, delay: wait, hot: C.earth[0], cool: C.earth[1], glow: 1 }); }
      note({ kind: 'spell', what: 'roots', x: Math.round(e.x), y: Math.round(e.y), held: at.length - 6, sparks: 'roots, clods' });
    },
    heal(e, x, y, z) { const all = e.k === 'massheal'; if (!all && !near(1.6)) return; sh.plus.add({ x, y, z, s: all ? Math.min(46, (e.r || 40) * 0.7) : 4, p: all ? 1.25 : 0.8, q: all ? 15 : 9, life: all ? 1.3 : 1, hot: [0.75, 1, 0.62], glow: 1.35, cool: [0.2, 0.78, 0.2] }); if (all) sh.ring.add({ x, y: y - 1, z, s: Math.min(60, e.r || 40), p: 0.05, q: 0.8, life: 0.7, hot: [0.7, 1, 0.55], glow: 1.4, cool: [0.16, 0.6, 0.14] }); },
    // a gun goes off (shots.js createGunfire): the fire at its mouth goes by what it fires, black powder's or not. d: the way it points; ground: the height of the ground under it. own: that
    // race has drawn its fire itself (shots.js muzzle, L: its look): here the rest
    muzzle(x, y, z, dx, dy, dz, e, w, age, ground, L = null) {
      const k = size('shell', w && w.dmg), shell = e.proj === 'shell' || e.proj === 'rocket', gun = shell || e.big; if (!near(gun ? 5 : 2.4)) { if (!L) fx.flash(x, y, z, '#ffb060', gun ? 5 : 2.4, 0.07); return; }
      if (!L) gunfire(x, y, z, dx, dy, dz, shell ? clamp(1.25 + 0.75 * k, 1.5, 3.6) : e.big || e.proj === 'flak' ? 1.55 : 1, { powder: age <= 2, brake: shell && age > 2, ground });
      if (e.proj === 'bullet' || e.proj === 'flak') {
        if (age > 2 && age < 5 && ground != null && near(1.4) && Math.random() < (e.big ? 0.45 : 0.18)) sh.shard.add({ x: x - dx * 3, y, z: z - dz * 3, d: [-dz * 0.7 - dx * 0.3, 1, dx * 0.7 - dz * 0.3], s: 0.17, p: 0.8, q: 17, r: ground, life: 0.9, hot: C.brass[0], cool: C.brass[1], glow: 1 }); return; // (empty cases, thrown out to the side)
      }
      if (e.proj === 'shell' && y - ground < 26 && k > 1.2) for (let i = 0; i < 3; i++) fx.dust(x + dx * 5 + rnd(-6, 6) * k, ground + 1, z + dz * 5 + rnd(-6, 6) * k, 3 * k, 0.36);
    },
    // a beam goes off, from (x, y, z) to (x1, y1, z1): the ray itself. left: how soon the sim deals its damage, r1: how far before that
    // end its target's skin is. L: that race has drawn a ray of its own (shots.js beam): here its core burns on until the damage falls
    beam(x, y, z, x1, y1, z1, w, aa, left, r1, L = null) {
      const dx = x1 - x, dy = y1 - y, dz = z1 - z, D = Math.hypot(dx, dy, dz) || 1, k = size('energy', w && w.dmg), c = L ? tint(L) : aa ? C.blue : C.red;
      const life = Math.max(0.2 + 0.1 * k, (left || 0) + 0.08), css = L ? L.c : aa ? '#8fd4ff' : '#ff7a4a', [lit] = sh.rank(k * 0.9, (x + x1) / 2, (z + z1) / 2, life), hue = c[1].map(v => v * (0.35 + 0.65 * lit)), ux = dx / D, uy = dy / D, uz = dz / D; // (the order of light: beside a heavier one it burns half as bright)
      sh.beam.add({ x, y, z, d: [dx, dy, dz], s: (0.2 + 0.36 * k) * (0.8 + 0.2 * lit), p: D, life, hot: c[0], glow: 0.9 + 1.1 * lit, cool: hue }); if (!near(3)) return; // (from however far: the line itself is always there)
      if (k > 0.7) for (let i = 0, n = Math.min(4, 1 + Math.round(k)); i < n; i++) { const u = (i + rnd(0.1, 0.9)) / n; sh.spike.add({ x: x + dx * u, y: y + dy * u, z: z + dz * u, d: [ux * 0.5 + rnd(-0.6, 0.6), rnd(-0.3, 0.6), uz * 0.5 + rnd(-0.6, 0.6)], s: 1.6 + 1.5 * k, p: 0.1, q: 0.04, r: world.hS(x + dx * u + S.W / 2, z + dz * u + S.MID), life: rnd(0.3, 0.6), delay: rnd(0, 0.14), hot: c[0], glow: 1.7, cool: c[1] }); } // (sparks peel off it and fall)
      if (k > 1.2) {
        const back = Math.min(4, r1 * 0.8), gy = world.hS(x1 + S.W / 2, z1 + S.MID); fx.light(x + ux * 5, y + 7, z + uz * 5, css, 0.5 * k * lit, 55, life); fx.light(x1 - ux * 5, y1 + 9, z1 - uz * 5, css, 0.75 * k * lit, 64, life + 0.08); // (it lights who shoots and who is hit)
        if (!aa) {
          sh.spot.add({ x: x1 - ux * back, y: y1, z: z1 - uz * back, s: 0.4 + 0.5 * k, life: life + 0.12, hot: c[0], glow: 2.2 * lit, cool: c[1] });
          // (where it burns in, molten metal sprays back; and the ground right under it is scorched, a line of light that cools)
          for (let i = 0; i < 2; i++) sh.spike.add({ x: x1 - ux * 3, y: y1, z: z1 - uz * 3, d: [-ux * 0.9 + rnd(-0.4, 0.4), 0.6, -uz * 0.9 + rnd(-0.4, 0.4)], s: 5 * k, p: 0.35, q: 0.034, r: gy, life: rnd(0.45, 0.75), delay: 0.04 + i * life * 0.45, hot: [1, 0.8, 0.5], glow: 2.2, cool: [1, 0.32, 0.05] });
          sh.shard.add({ x: x1 - ux * 4, y: y1, z: z1 - uz * 4, d: [-ux, 0.7, -uz], s: 0.28 + 0.16 * k, p: 0.45, q: 24 + 9 * k, r: gy, life: 1.3, delay: 0.06, hot: C.metal[0], cool: C.metal[1], glow: 3 });
          for (let i = 0, n = Math.min(8, Math.round(D * 0.8 / 22)), l = D * 0.8 / n; i < n; i++) { const u = 0.16 + (i + 0.5) / n * 0.8; if (y + dy * u - world.hS(x + dx * u + S.W / 2, z + dz * u + S.MID) < 45) mark(x + dx * u + rnd(-0.8, 0.8), z + dz * u + rnd(-0.8, 0.8), { s: l * rnd(0.85, 1.25), wide: rnd(0.8, 1.2) * (0.9 + 0.5 * k) / l, way: Math.atan2(dz, dx) + rnd(-0.035, 0.035), kind: MARK.molten, life: rnd(5, 8), k: rnd(0.6, 0.95), delay: u * 0.1 }); }
        }
      }
      if (left > 0.05 && !aa) { const q = Math.min(D * 0.5, r1 * 0.9) / D; sh.charge.add({ x: x1 - dx * q, y: y1 - dy * q, z: z1 - dz * q, s: 1.5 + 1.7 * k, p: 0.4 + 0.45 * k, life: left + 0.02, hot: c[0], glow: 2 * lit, cool: c[1] }); } // (it burns in, and then the hit bursts out of there)
      sh.spot.add({ x, y, z, s: 0.26 + 0.34 * k, life: life * 0.8, hot: c[0], glow: 2 * lit, cool: c[1] }); if (k > 0.9) { sh.ray.add({ x: x - ux, y: y - uy, z: z - uz, d: [dx, dy, dz], s: 1.5 * k, p: 8 + 5 * k, q: 0, r: 3, life: 0.24, hot: c[0], glow: 0.8 * lit, cool: hue }); if (k > 1.4) sh.jet.add({ x, y, z, d: [dx, dy, dz], s: 4 * k, p: 0.16, q: 0.5, life: 0.16, hot: c[0], glow: 1.5 * lit, cool: c[1] }); } // (a cone of light out of the muzzle)
    },
    // a bullet's tracer, from (x, y, z) to (x1, y1, z1) in T seconds: a short dart with a faint line behind it
    tracer(x, y, z, x1, y1, z1, T, big, age, L = null) { const c = L ? tint(L) : age <= 2 ? C.powder : C.fire, D = Math.hypot(x1 - x, y1 - y, z1 - z); if (D > 3) sh.dart.add({ x, y, z, d: [x1 - x, y1 - y, z1 - z], s: (big ? 0.46 : 0.32) * (1 + 0.5 * LARGE.k), p: D, fly: T, hot: c[0], glow: age <= 2 ? 1.6 : 2.6, cool: c[1] }); },
    // the wind-up. A weapon's cooldown is in the sim's state: when it runs out with a foe in reach, the blow falls. So the view starts
    // the swing or the cast that much earlier, and a heavy beam gathers light at its muzzle. The first blow of a charge falls the moment
    // the foe is in reach: how soon that is shows from how fast the two draw together
    foresee(r, u) {
      const ws = u.ws; if (!on || !ws || !u.weapons || u.stunT > ctx.time()) return;
      for (let i = 0; i < ws.length && i < 4; i++) {
        const w = u.weapons[i], st = ws[i], t = st.target; if (!w || st.cd > 0.55 || !t || !t.alive || t.wall) continue;
        let how = seen.get(w); if (!how) seen.set(w, how = w.melee ? { k: 'blow', lead: 0.42 } : w.spell && w.spell !== 'emp' && w.spell !== 'root' && !CASTERS.has(u.key) ? { k: 'cast', lead: 0.42 } : (w.proj === 'beam' || w.proj === 'plasma') && w.cd >= 2.5 ? { k: 'charge', lead: 0.5 } : { k: null });
        if (!how.k) continue; const tx = t.x - u.x, ty = t.y - u.y, gap = Math.sqrt(tx * tx + ty * ty) - (u.r || 5) - (t.r || 5) - w.range; let left = st.cd;
        if (gap > w.range * 0.02 + 1) {
          if (how.k !== 'blow' || gap > 90) continue; const c = r.closing || (r.closing = { id: null, gap: 0, v: 0, t: 0 }), at = ctx.time();
          if (c.id !== t.id || at - c.t > 0.3) { c.id = t.id; c.gap = gap; c.v = 0; c.t = at; continue; } if (at > c.t) { c.v += ((c.gap - gap) / (at - c.t) - c.v) * 0.35; c.gap = gap; c.t = at; }
          if (c.v < 6) continue; left = Math.max(left, gap / c.v);
        }
        if (!(left > 0) || left > how.lead) continue;
        const wu = r.wu || (r.wu = []); if (wu[i] && ctx.time() - wu[i] < 0.7) continue; // (this one is under way)
        if (how.k !== 'charge' && !ctx.windUp(r, how.k === 'cast', i, left)) continue; // (its swing is shorter: not yet)
        wu[i] = ctx.time(); if (how.k === 'blow') { trail(r, left); continue; }
        const m = ctx.mouth(r, i, X(t.x), Z(t.y)), k = size('energy', w.dmg), L = ctx.lookOf(u), c = L ? tint(L) : how.k === 'cast' || w.type === 'aa' || w.proj === 'plasma' ? C.blue : C.red; if (!m || !near(4)) continue;
        sh.charge.add({ x: m[0], y: m[1], z: m[2], s: 5 + 3.2 * k, p: 0.5 + 0.5 * k, life: st.cd + 0.02, hot: c[0], glow: 2.6, cool: c[1] }); note({ kind: 'wind-up', what: how.k, on: u.key, ms: Math.round(st.cd * 1000) });
      }
    },
    step(dt) {
      settle(); now += dt; tremor = Math.max(0, tremor - dt * 0.9); purse = Math.min(40, purse + dt * 34);
      for (let i = 0; i < wait.length; i++) if (wait[i].t <= now) { const f = wait[i].f; wait.splice(i--, 1); f(); }
      for (let i = 0; i < burning.length; i++) if (burning[i].until <= now) burning.splice(i--, 1)[0].go();
      marks.step(dt);
    },
    draw(dt) { if (stuck.length) drawStuck(dt); if (trails.length || sh.band.n) drawTrails(dt); },
    clear() { for (const l of [wait, stuck, trails, spells, casts, burning]) l.length = 0; now = tremor = 0; purse = 40; swung = null; marks.clear(); }, // (the clock too: the same battle is the same to the picture the second time)
    stats() { return { waiting: wait.length + burning.length, stuck: stuck.length, marks: marks.n, shapes: sh.stats() }; }
  };
  return api;
}
