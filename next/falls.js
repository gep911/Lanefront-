// Lanefront "next" renderer: from a unit's death to the bodies that fall.
//
// view.js knows that a unit is dead and how it died (corpse()); ragdoll.js makes a real body of it, one for every part, in our own physics
// (phys.js). In between sits this: what throws him (the last shot or blow he took, a blast), how many may be falling at once, and where the
// picture finds them.
//
//   const F = createFalls(P, { poses, rows, level, seen, land });
//   once a picture:  F.keep(objs)                 // before the poses of the last picture are written over: the dead keep theirs
//                    c.bodies = F.fall(r, ...)    // somebody died: his body, or null (nobody sees him, no room, no parts known): the old death
//                    F.make(); P.step(dt); F.frame();
//                    F.draw(c.bodies, put, sink)
//                    F.bury(c.bodies)             // he is gone from the field
//   F.blast(x, y, z, r, dmg)                      // whoever lies round a blast is thrown again
//
// Every unit falls by its own number (seed), so the same battle has the same falls. A rider and his mount are two bodies.
import { PARTS } from './parts.js';
import { canDrop, createDolls, rigReady } from './ragdoll.js';
import { rng } from './phys.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
// by graphics level 0..4: how many bodies may be moving at once before the first of them are told to lie still, and how many may lie about
const MOVING = [4, 8, 16, 32, 48], LYING = [24, 40, 70, 110, 150], ROOM = 166; // (ROOM: pose.js has places for 170)
const A_PICTURE = 6; // bodies made in one picture; the next ones wait for the next picture in the pose they died in (so does one whose model is still being measured)

export function createFalls(P, o) {
  const dolls = createDolls(P, o.poses), waiting = [], wanted = [], { POSE } = o.poses; let kept = 0; // (wanted: models that have come to the field and may not be measured yet)
  const moving = () => { let n = waiting.length; for (const d of dolls.live) if (!d.asleep) n++; return n; };

  // the dead keep the parts they moved by themselves (steps.js) as the last picture had them (and a model seen for the first time is put down to be measured before one of it dies)
  function keep(objs) {
    for (const r of objs.values()) {
      if (r.crew) for (const m of r.crew) if (m.skin !== m.known) know(m, m.skin);
      const T = r.ts; if (!T) continue; if (T.sk !== r.known) know(r, T.sk);
      if (r.o.alive !== false) continue;
      for (const [q, m] of [[T.b, T.sk], [T.m, T.sk && T.sk.mount]]) if (q.own >= 0 && m && m.kind && !q.parts) q.parts = POSE.data.slice(q.own * 4, q.own * 4 + PARTS[m.kind].n * 12);
    }
  }
  function know(r, sk) { r.known = sk; for (const m of [sk, sk && sk.mount]) if (canDrop(m) && !wanted.includes(m)) wanted.push(m); }
  // the two frames of the clip somebody was between, and how many of them went by in a second
  function pace(a, pk, r) {
    const c = a && pk.clips[a.clip]; if (!c) return null; const n = c[1], gait = c[5] && a.per > 0;
    return { rows: o.rows(pk, a.clip, gait ? a.ph * c[2] : a.t), fps: gait ? n * clamp((r.spd || 0) / a.per, 0, 3) : c[4] || pk.fps };
  }

  // r: the unit as the view had it (r.ts: where and in what pose it was drawn last). style: how it died (view.js deathStyle). mass: its weight against a
  // soldier's. hit: { dx, dy, k, melee, heavy, y }: the way the last blow went, its punch over the weight and how high up it struck, 0..1 (view.js hitKnock; y may be missing), boom: { x, y, z, r, dmg },
  // large: how much larger than life he is drawn (view.js drawnScale): what throws him and what pulls him down grow with it, so it is the same fall from every height of the camera.
  // mask: what he knocks against (phys.js; none given: everything)
  function fall(r, style, mass, hit, boom, large = 1, mask) {
    const T = r.ts, sk = T && T.sk; if (!sk || !T.b.ro) return null;
    const who = sk.mount ? [[sk.mount, T.m, r.sm], [sk, T.b, r.sa]] : [[sk, T.b, r.sa]]; for (const [m] of who) if (!canDrop(m)) return null;
    const L = o.level(), n = moving(); if (kept + who.length > ROOM || n > MOVING[L] * 2 || !o.seen(T.b.x, T.b.y + 6, T.b.z)) return null;
    const R = rng((r.o.id || 1) * 31 + 7), vel = [clamp(r.wx || 0, -70, 70), 0, clamp(r.wy || 0, -70, 70)], B = { list: [], x: T.b.x, y: T.b.y, z: T.b.z, over: false, up: 0 };
    for (const [mdl, at, a] of who) {
      const beast = !PARTS[mdl.kind].two, ridden = who.length > 1, go = pace(a, mdl.pk, r), w = ridden ? (beast ? mass : Math.max(1, mass * 0.25)) : mass, b = { mdl, ro: at.ro, at, doll: null, last: -1, B };
      b.how = { large, seed: (r.o.id || 1) * 2 + (beast ? 1 : 0), vel, rows: go && go.rows, fps: go ? go.fps : 0, own: at.parts || null, mask, tone: style === 'burn' ? 0.9 : boom ? 0.12 : 0.4, hit: (_, other, x, y, z, v) => { if (v > 15 * large && b.doll && b.doll.t - b.last > 0.25) { b.last = b.doll.t; o.land(x, y, z, v / large, b.doll.big / large); } } };
      if (boom) b.boom = { ...boom, v: 42 * clamp(Math.sqrt(boom.dmg / 150), 0.8, boom.r > 60 ? 2.4 : 1.5) * large / Math.sqrt(w) };
      else { // the blow that killed him; without one he gives way where he stands
        const l = hit ? Math.hypot(hit.dx, hit.dy) || 1 : 1, t = R() * 6.283, x = hit ? hit.dx / l : Math.cos(t), z = hit ? hit.dy / l : Math.sin(t), v = (hit ? clamp(17 * Math.sqrt(hit.k * mass / w), 4, 50) : 3 + R() * 3) * large, up = !hit ? 0 : hit.heavy ? 0.45 : hit.melee ? 0.18 : 0.08;
        b.push = [x * v, up * v, z * v, hit && hit.y != null ? hit.y : hit && hit.melee ? 0.62 + R() * 0.25 : 0.5 + R() * 0.38, hit && hit.heavy ? 0.7 : 0.45]; // (which way, how fast; how high up it struck, and how much of it all of him takes)
      }
      B.list.push(b); waiting.push(b); kept++;
    }
    if (n > MOVING[L]) quieten(n - MOVING[L]);
    return B;
  }
  // too many at once: those who have been falling longest are to lie still soon
  function quieten(n) { for (const d of dolls.live) { if (n <= 0) return; if (!d.asleep && d.t > 1) { dolls.hush(d); n--; } } }

  // before P.step(): the bodies of those who died, and what throws them
  function make() {
    if (!waiting.length) while (wanted.length && rigReady(wanted[0], 1)) wanted.shift(); // (a millisecond a picture; skins.js does a whole pack's when it comes, so mostly there is nothing to do)
    for (let i = 0, n = 0, ms = 4; i < waiting.length && n < A_PICTURE;) {
      const b = waiting[i]; if (!b.gone && !rigReady(b.mdl, ms)) { ms = 0; i++; continue; } waiting.splice(i, 1); if (b.gone) continue; n++; const d = b.doll = dolls.drop(b.mdl, b.ro, b.at, b.how); if (!d) { b.B.none = true; continue; } d.b = b;
      const q = b.boom, p = b.push, m = d.mass; if (q) dolls.blast(d, q.x, q.y, q.z, q.v, (q.r * 1.6 + 6) * 1.25, 0.25); else dolls.push(d, p[0] * m, p[1] * m, p[2] * m, { y: b.at.y + b.at.s * b.at.sy * 1.8 * p[3], share: p[4] });
    }
  }
  function frame() {
    dolls.frame(); const most = LYING[o.level()]; let n = 0; for (const d of dolls.live) if (!d.b.B.over) n++;
    for (const d of dolls.live) { const b = d.b; b.B.x = d.x; b.B.y = d.y; b.B.z = d.z; if (n > most && !b.B.over) { b.B.over = true; n -= b.B.list.length; } } // (over: the view lets him go now)
  }
  // put(mdl, x, y, z, at, ro, ref): draws one copy; sink: how far it has gone into the ground. False: there was no room for it after all
  function draw(B, put, sink = 0) {
    if (B.none) return false;
    for (const b of B.list) {
      const d = b.doll; if (d) { put(b.mdl, d.x, d.y - sink * d.big, d.z, b.at, b.ro, d.ref); continue; }
      let ref = 0; if (b.how.own) { const a = o.poses.place(b.how.own.length / 12); POSE.data.set(b.how.own, a * 4); ref = o.poses.ref(a); } put(b.mdl, b.at.x, b.at.y, b.at.z, b.at, b.ro, ref); // (still waiting for his body)
    }
    return true;
  }
  function bury(B) { for (const b of B.list) if (!b.gone) { b.gone = true; kept--; if (b.doll) dolls.free(b.doll); } }

  // a blast throws the bodies that lie round it as well, the nearest first
  function blast(x, y, z, r, dmg) {
    const reach = (r * 1.6 + 6) * 1.25, near = []; for (const d of dolls.live) { const l = Math.hypot(d.x - x, d.z - z); if (l < reach && d.t > 0.1) near.push([l, d]); }
    if (!near.length) return; near.sort((a, b) => a[0] - b[0]); let room = MOVING[o.level()] * 1.5 - moving(); const v = 38 * clamp(Math.sqrt(dmg / 150), 0.8, r > 60 ? 2.4 : 1.5);
    for (const [, d] of near) { if (d.asleep && room-- <= 0) continue; d.hushed = false; dolls.blast(d, x, y, z, v * d.large / Math.sqrt(d.mass / 12.5 / d.large ** 3), reach, 0.6); }
  }
  return {
    keep, fall, make, frame, draw, bury, blast, dolls,
    clear() { waiting.length = 0; dolls.clear(); kept = 0; },
    stats() { let asleep = 0; for (const d of dolls.live) if (d.asleep) asleep++; return { bodies: dolls.live.size, asleep, waiting: waiting.length, kept }; },
  };
}
