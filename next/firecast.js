// Lanefront "next" renderer: the fireballs of a battle: who throws them, when and at what. fireball.js draws them.
// The rules deal a spell's damage at the moment it is cast, so a fireball that only began then would land a second late. The view
// looks ahead instead (it reads the sim and never writes to it): how long the caster's weapon still recovers, and how soon he has
// his target in range. The fire gathers in his hand, leaves it half a second before the blow and lands as the sim deals it (its
// 'zap' or 'fork' event). On the march it floats ahead of his chest until he is close enough; with nobody left to throw it at, it
// goes out there. What comes without a warning is thrown at once and lands a quarter of a second after the blow.
import { BEATS, HIT, createFireballs, inLight } from './fireball.js';
import { mistPlain } from './air.js';
import { RAMP } from './toon.js';

// the units whose spells are fire (races.js)
export const CASTERS = new Set(['orc_emberwitch', 'dwf_runecarver', 'dwf_powderrune']);
// how a spell flies. size: 1 is the test page's, its cloud some 35 px wide; arc: how high, as a share of the way
//   fork   thrown low, over the heads of his own ranks, at the first foe, and from him a leap of fire to each of the next ones
//   bolt   thrown high, down on one foe from above (the rules let it pass over cover)
const THROW = { fork: { size: 0.56, arc: 0.18 }, bolt: { size: 0.76, arc: 0.42 }, leap: { size: 0.43, arc: 0.32 } };
const HAND = BEATS[0][1], FLY = HIT - HAND, NOW = 0.26; // seconds in the hand, in the air, and in the air when the blow is dealt already
const GLOW = 15, OVER = 8; // how strong its light is, in the measure of the battle's other flashes (fx.light), and how much higher over a hit than on the test page (px: over the heads of who stands there, or their steel shines white)
const FAR = 620; // from this far off (px) the coarser cut of flames and smoke will do; the lower graphics levels have no other
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

// view: what it needs of the battle view (view.js): battle(): the sim's game, dist(): how far off the camera is, X, Z (field to world), units (id -> { o: the sim's unit, vx, vy: where it is drawn, yaw, alt }),
// drawnAt(o), ground(x, y), water(): its level, wet(x, y), fog(): the low fog or null, hand(r, weapon): where a caster's hand is, swing(r, weapon, s): his
// arm, to let go in s seconds (false: too early to begin), land({ x, y, z, size, id, leap, last }): a fireball has hit (last: it was only a streak, and nothing leaps on from there), stage: the view's stage (stage.js)
export function createFirecasts({ S, scene, fx, view }) {
  const lamp = now => { const l = fx.torch(now); return l && { free: l.free, set: (x, y, z, c, k, range) => l.set(x, y, z, c, k * GLOW, range) }; };
  const balls = createFireballs(scene, { cap: 16, coreDetail: 6, puffDetail: 4, groundY: (x, z) => fx.groundY(x, z), haze: mistPlain, lamp, lampUp: OVER, shake: (...a) => fx.addShake(...a), ...inLight(view.stage) });
  const casts = []; // the fireballs whose blow is not dealt yet: { u, wi, m, f, hand, idle, late, swung }
  const { X, Z } = view, p = {}; let battle = null, slow = false;

  // how long until the sim deals this blow (s): Infinity with nobody to deal it to, or something in the way. m: what it was in the last picture;
  // m.near: he stands in range (else: the time he needs to come there)
  function due(g, u, wi, m, dt) {
    const w = u.weapons[wi], st = u.ws[wi], t = st.target; m.near = false; if (!t || !t.alive || u.stunT > g.t) return Infinity;
    const gap = t.wall ? Math.hypot(u.x - t.x, Math.max(0, Math.abs(u.y - t.y) - 21)) - 17 - u.r : Math.hypot(u.x - t.x, u.y - t.y) - t.r - u.r, over = gap - S.rangeOf(u, w); // (as the sim's gapTo)
    if (m.t !== t) { m.t = t; m.v = (u.moving ? u.spd || 0 : 0) + (t.moving ? t.spd || 0 : 0); } else m.v += ((m.gap - gap) / dt - m.v) * Math.min(1, dt * 4);
    m.gap = gap;
    if (over > 0) return m.v > 3 ? Math.max(st.cd, over / m.v) : Infinity;
    m.near = true; return S.needsLine(w) && st.losId === t.id && !st.losOk ? Infinity : Math.max(0, st.cd);
  }
  // a foe on the ground a few steps out of this weapon's range: whoever it is, the sim will turn to him as he steps in
  function close(g, u, wi) { const R = S.rangeOf(u, u.weapons[wi]) + u.r + 20; for (const t of g.units) if (t.side !== u.side && t.alive && !t.fly && !t.sea && Math.abs(t.x - u.x) < R + t.r && Math.hypot(t.x - u.x, t.y - u.y) < R + t.r) return t; return null; }
  // where a fireball from (x, y) meets its target: at the feet of a soldier, before a hull or a wall, on an aircraft or a ship where that is
  function spot(t, x, y) {
    const [tx, ty] = view.drawnAt(t), up = t.fly || t.sea;
    if (t.wall) { const q = clamp(y, ty - 18, ty + 18), a = tx - Math.sign(tx - x) * 11; return { x: X(a), y: view.ground(a, q), z: Z(q), air: false }; }
    const dx = tx - x, dy = ty - y, d = Math.hypot(dx, dy) || 1, k = Math.min(d, (t.r || 5) * (t.kind === 'building' ? 1 : 0.5)) / d, a = tx - dx * k, b = ty - dy * k;
    return { x: X(a), y: t.fly ? (view.units.get(t.id) || {}).alt || 40 : t.sea ? view.water() + 4 : Math.max(view.ground(a, b), view.water()), z: Z(b), air: !!up || view.wet(a, b) };
  }
  const plain = (x, y, a) => ({ x: X(x), y: a ? a : Math.max(view.ground(x, y), view.water()), z: Z(y), air: !!a || view.wet(x, y) });
  const palm = (r, wi) => view.hand(r, wi) || [X(r.vx) + Math.cos(r.yaw) * 4, view.ground(r.vx, r.vy) + 9, Z(r.vy) - Math.sin(r.yaw) * 4];
  // where he holds the fire: in his hand (c.hand: 1). On the march (0) that hand swings past his body, so there the fire floats ahead of his chest
  function hold(g, r, wi, c, dt) {
    const h = palm(r, wi); c.hand += ((c.swung || c.u.moving === false ? 1 : 0) - c.hand) * Math.min(1, dt * 9); if (c.hand > 0.99) return h;
    const fx = Math.cos(r.yaw), fz = -Math.sin(r.yaw), x = X(r.vx), z = Z(r.vy), side = (h[2] - z) * fx < (h[0] - x) * fz ? -1.6 : 1.6, k = 1 - c.hand;
    h[0] += (x + fx * 6.5 - fz * side - h[0]) * k; h[1] += (view.ground(r.vx, r.vy) + 8.6 + Math.sin(g.t * 5 + r.o.id) * 0.4 - h[1]) * k; h[2] += (z + fz * 6.5 + fx * side - h[2]) * k; return h;
  }
  const aim = (f, q, k) => { for (const a of ['x', 'y', 'z']) f.to[a] += (q[a] - f.to[a]) * k; f.air = q.air; };
  const kindOf = w => (w.spell === 'fork' || w.spell === 'bolt' ? w.spell : null);
  function toss(kind, from, q, more) { const d = Math.hypot(q.x - from.x, q.z - from.z), T = THROW[kind]; return balls.cast({ from, to: q, air: q.air, size: T.size, arc: d * T.arc, ...more }); }

  // the hit: it blows the fog aside, the view hears of it, and a fork's fire leaps on. pts: the field spots it strikes, one after the other
  function land(e, pts, i, size) {
    return at => {
      const fog = view.fog(); if (fog && !e.a) fog.blast(at.x, at.z, 26 * size); view.land({ x: at.x, y: at.y, z: at.z, size, id: e.id, leap: i });
      if (pts[i + 1]) { const from = { x: at.x, y: at.y + 3, z: at.z }, q = plain(...pts[i + 1]); if (balls.free < 5 || !toss('leap', from, q, { begin: HAND, lead: 0.2, onImpact: land(e, pts, i + 1, THROW.leap.size) })) flare(from, q, e.id, i + 1); }
    };
  }
  // too many at once: a streak of fire and a flash
  function flare(a, b, id, leap) { fx.bolt([a.x, a.y, a.z], [b.x, b.y + 5, b.z], 11, RAMP.fire); fx.strike(b.x, b.y + 5, b.z, 'metal', 11, RAMP.fire); view.land({ x: b.x, y: b.y, z: b.z, size: 0.4, id, leap, last: true }); }

  // before the blow: hold the fire in the hand, then bring it home in time. False: done with it
  function steer(g, c, dt) {
    const { u, wi, m, f } = c, r = view.units.get(u.id), t = u.ws[wi].target, s = u.alive ? due(g, u, wi, m, dt) : Infinity, q = t && t.alive && r ? spot(t, r.vx, r.vy) : null;
    if (f.done) { m.c = null; return false; }
    if (f.t < HAND) {
      c.idle = s < Infinity || close(g, u, wi) ? 0 : c.idle + dt; if (!u.alive || !r || c.idle > 0.7) { f.out = true; m.c = null; return false; }
      const h = hold(g, r, wi, c, dt), k = Math.min(1, dt * 22); f.from.x += (h[0] - f.from.x) * k; f.from.y += (h[1] - f.from.y) * k; f.from.z += (h[2] - f.from.z) * k; if (q) aim(f, q, Math.min(1, dt * 12));
      const go = m.near && s < FLY * 1.12; f.wait = go ? Infinity : HAND - 0.015; f.rate = go || m.near ? clamp((HAND - f.t) / Math.max(0.02, s - FLY), 0.35, 5) : 1; // (on the march he waits for the blow itself: he stops, and throws)
      if (!c.swung && u.moving === false && m.near && s < Infinity) c.swung = view.swing(r, wi, Math.max(0, s - FLY)); // (standing: the whole swing of his arm; walking, only the throw, or his feet would slide)
      return true;
    }
    if (!c.swung) { c.swung = true; if (r) view.swing(r, wi, 0); }
    if (q && Math.hypot(q.x - f.to.x, q.z - f.to.z) < 30 + (HIT - f.t) * 120) aim(f, q, Math.min(1, dt * 10));
    f.rate = s < Infinity ? clamp((HIT - f.t) / Math.max(0.02, s), 0.75, 3) : 1; f.wait = HIT - 0.001;
    if (f.t >= f.wait && (c.late += dt) > 0.12) { f.wait = Infinity; f.onImpact = land({ id: u.id }, [[0, 0]], 0, f.size); m.c = null; return false; } // (the blow did not come: his target fell to someone else)
    return true;
  }

  const api = {
    balls, casts,
    // every picture, after the units are drawn (fx.js's step calls it); dt: the effects' time since the last one
    frame(g, dt) {
      if (!g) return; if (g !== battle) { battle = g; api.clear(); }
      balls.far(slow || view.dist() > FAR);
      if (dt > 0) {
        for (const u of g.units) {
          if (!u.alive || !CASTERS.has(u.key)) continue; const r = view.units.get(u.id); if (!r || r.vx == null || r.o !== u) continue;
          for (let wi = 0; wi < u.weapons.length; wi++) {
            const kind = kindOf(u.weapons[wi]); if (!kind) continue;
            const l = r.casts || (r.casts = []), m = l[wi] || (l[wi] = { t: null, v: 0, gap: 0, near: false, c: null }); if (m.c) continue;
            const s = due(g, u, wi, m, dt), at = s <= (m.near ? HIT : HAND) ? u.ws[wi].target : u.ws[wi].cd <= HAND && !(u.stunT > g.t) && !m.near ? close(g, u, wi) : null; if (!at) continue;
            const c = { u, wi, m, f: null, hand: u.moving === false ? 1 : 0, idle: 0, late: 0, swung: false }, h = hold(g, r, wi, c, 0); c.f = toss(kind, { x: h[0], y: h[1], z: h[2] }, spot(at, r.vx, r.vy)); if (c.f) casts.push(m.c = c);
          }
        }
        for (let i = casts.length - 1; i >= 0; i--) if (!steer(g, casts[i], dt)) casts.splice(i, 1);
      }
      balls.step(dt);
      const fog = view.fog(); if (fog && dt > 0) for (const f of balls.live) if (f.t > HAND && f.t < HIT) { // its way through the low fog
        balls.at(f, p); const h = p.y - fx.groundY(p.x, p.z); if (f.px != null) fog.furrow(f.px, f.pz, p.x, p.z, 9 * f.size, 0.8, f.ph, h); f.px = p.x; f.pz = p.z; f.ph = h;
      }
    },
    // the sim casts a spell (its event: zap, fork, or veilshot when a dome takes it). True: it is fire, and drawn here. seen: the player sees the spot.
    // dome: where on it the spell ends
    spell(g, e, seen, dome = null) {
      if (!dome && e.k !== 'zap' && e.k !== 'fork') return false;
      const id = dome ? e.src : e.id, r = view.units.get(id), u = r ? r.o : g.units.find(q => q.id === id); if (!u || !CASTERS.has(u.key)) return false;
      const kind = dome ? e.spell : e.k === 'fork' ? 'fork' : 'bolt', wi = u.weapons.findIndex(w => w.spell === kind), t = u.ws[wi] && u.ws[wi].target, m = r && r.casts && r.casts[wi], c = m && m.c;
      const x = r && r.vx != null ? r.vx : u.x, y = r && r.vx != null ? r.vy : u.y, pts = !dome && e.pts ? e.pts.reduce((l, v, i) => { if (i > 1) i % 2 ? l[l.length - 1].push(v) : l.push([v]); return l; }, []) : [[e.x, e.y]];
      const q = dome ? { x: dome[0], y: dome[1], z: dome[2], air: true } : t && Math.hypot(t.x - e.x, t.y - e.y) < 1 ? spot(t, x, y) : plain(e.x, e.y, e.a ? Math.max(20, e.a) : 0);
      const hit = land(e, pts, 0, THROW[kind].size);
      if (c) {
        const i = casts.indexOf(c), f = c.f, held = f.t < HAND; if (i >= 0) casts.splice(i, 1); m.c = null;
        if (!f.done) {
          f.wait = Infinity; f.onImpact = hit; f.rate = Math.max(1, (HIT - f.t) / (held ? NOW : 0.05)); aim(f, q, 1); // (it is there already, or nearly)
          if (!c.swung) view.swing(r, wi, 0); return true;
        }
      } else if (r) view.swing(r, wi, 0);
      if (seen) { const h = r && r.vx != null ? palm(r, wi) : [X(x), view.ground(x, y) + 9, Z(y)], from = { x: h[0], y: h[1], z: h[2] }; if (!toss(kind, from, q, { begin: 0.2, lead: NOW + 0.06, onImpact: hit })) flare(from, q, e.id, 0); }
      return true;
    },
    level(share, bend) { slow = share < 0.5; balls.level(share, bend); },
    clear() { casts.length = 0; balls.clear(); },
    stats() { return { waiting: casts.length, ...balls.stats() }; }
  };
  fx.onStep = dt => api.frame(view.battle(), dt); return api;
}
