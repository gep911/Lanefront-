// Lanefront "next" renderer: a building that is destroyed breaks into 15 to 30 pieces of its own model (GEP 2026-12-26: "Pieces nearest
// the hit go first, the parts they held up fall after, and pieces land on the ground, on each other and against nearby buildings, then
// settle and stay as rubble").
//
//   cut ahead   cut.js cuts every kind of building that stands on the field, once, the damaged ones first: when one falls, its pieces
//               are ready. A worker does it (cutter.js, cut-worker.js), so no picture waits for it
//   what goes when   plan(): the pieces round the hit are thrown out by it; whatever they carried has nothing under it and follows; a
//               crack runs on through the rest
//   the fall    phys.js: every piece is a body of its own from the moment it is let go. Nothing here moves a piece but that
//   drawing     in the building's own material: every kind that is coming down is one mesh, with a copy for each of its ruins, and what lies
//               still shares a few meshes. The graphics card moves the corners, by one matrix a piece (pieces.js)
// Only the view knows of all this: the sim has long taken the building off the field.
import * as THREE from 'three/webgpu';
import { hashOf, chance } from './cut.js';
import { kitOf, boxing, pack, plain } from './cutter.js';
import { room, leave, none, held, place, hide, send } from './pieces.js';

// what a building is made of: its walls and its upper works (above 55% of its height), by race for Ages 1 to 5, and by
// building. A model may say it itself, in its row of the pack (blds.js): stuff, core
const S = 'stone', W = 'wood', M = 'metal', GEM = 'crystal';
const MADE = { hum: [[S, W], [S, W], [S, M], [M, M], [S, S]], orc: [[W, W], [W, W], [W, M], [M, M], [S, M]], elf: [[S, W], [S, W], [S, W], [S, S], [S, S]], dwf: [[S, S], [S, W], [S, M], [S, M], [S, M]] };
const OWN = { barracks: [S, S], castle: [S, S], quarry: [S, S], citadel: [S, S], ravelin: [S, S], bastion: [S, S], bunker: [S, S], fortbunker: [S, S], fortbureau: [S, S], concwall: [S, S], barrier: [S, S], bastionwall: [S, S], rampart: [S, S], motte: [S, W], redoubt: [S, W],
  palisade: [W, W], stakes: [W, W], frise: [W, W], thorns: [W, W], trebuchet: [W, W], cannonbat: [W, M], siegemortar: [S, M], balloongun: [W, M], hospitaltent: [W, W], camp: [W, W], staffcollege: [W, W], warcouncil: [W, W], generalstaff: [W, W], airfield: [W, M], bomberfield: [W, M], raiderdugout: [W, W], trenchden: [W, W], crowperch: [W, W],
  wire: [M, M], hedgehogs: [M, M], atgun: [M, M], howitzer: [S, M], flak: [M, M] };
// the broken stuff inside (linear colours): a fresh break is paler than the weathered face
const CORE = { hum: [0.31, 0.26, 0.2], orc: [0.25, 0.2, 0.15], elf: [0.44, 0.4, 0.33], dwf: [0.27, 0.235, 0.19] }, DARK = [0.27, 0.24, 0.225], WOOD = [0.42, 0.25, 0.115], IRON = [0.2, 0.2, 0.21];
const CAST = new Set(['bunker', 'fortbunker', 'fortbureau', 'concwall', 'barrier']), CONCRETE = [0.25, 0.23, 0.195]; // (poured, not laid: it breaks into rough lumps, not along courses)
export const WALLS = 8; // what still stands is a kind of its own among the bodies (phys.js cat)
// ditches and pits: nothing stands up that could fall
const FLAT = new Set(['moat', 'fosse', 'tankditch', 'trench', 'foxholes', 'mire']);
const DENS = { stone: 1, wood: 0.35, metal: 0.45, crystal: 0.9 }; // (sheet metal round air, not solid iron)
const THROW = { stone: 1, wood: 1.35, metal: 1.25, crystal: 1.1 }; // how readily a push moves it
const MOST = { stone: 42, wood: 56, metal: 56, crystal: 48 }; // but never faster than this, whatever hit it
const SPIN = { stone: 1.6, wood: 0.5, metal: 0.35, crystal: 1 }; // how soon it stops turning: a stone does not roll on
const REST = 1.5; // slower than this (20 cm a second) a piece counts as lying still
const AWAKE = 420, RUINS = 70; // pieces on the move at most before the next building has to wait its turn, and ruins that stay
const CROWD = 260; // from so many on, each moves in every other picture only, what touches is found in a plainer way (phys.js), and the heaps settle sooner: a whole base coming down (2v2: with its headquarters)

// the worker that cuts, one for the page: null until the first building wants it, false where there is none to be had
let cutter = null, askId = 0; const asked = new Map();
function ask(job, move, done) { // done(what came of it, or null; what went wrong, or null: it was never done). false: nobody to ask
  if (cutter === null) try {
    cutter = new Worker(new URL('./cut-worker.js', import.meta.url), { type: 'module' });
    cutter.onmessage = ({ data: { id, got, err } }) => { const f = asked.get(id); asked.delete(id); if (f) f(got || null, err || null); };
    cutter.onerror = e => { if (e.preventDefault) e.preventDefault(); alone(); }; // (a page that may not start workers)
  } catch (e) { cutter = false; }
  if (!cutter) return false; const id = ++askId; asked.set(id, done); cutter.postMessage({ id, job }, move); return true;
}
function alone() { if (cutter) cutter.terminate(); cutter = false; const l = [...asked.values()]; asked.clear(); for (const f of l) f(null, null); }

// ctx: { scene, phys, fx, base(x, z): how high the ground lies there, floor(x, z): where a unit stands there, field(): [x0, z0, x1, z1] all of it, water (its surface), thud(x, z, r): the bulk of one has come down,
// standing(x, z, r, f): f(id, pool, x, z, yaw, scale, height built so far) for every building that stands within r }
export function createBreakup(ctx) {
  none(); const { scene, phys: P, fx } = ctx, ruins = [], waiting = [], jobs = [], cutFor = new Set(), fixed = new Map(), perf = { cut: 0, made: 0 }; let age = 0, swept = 0; // (age: seconds of play; jobs: { pool, o, rank, g: at work on it here, sent: ... in the worker, since when })

  // ---------------------------------------------------------------- cutting ahead of time
  // (nothing in a ruin turns or shines any more: one list of noughts serves them all)
  const OWN_LISTS = { position: 'pos', normal: 'nor', uv: 'uv', vcol: 'vcol', rig: 'rig' };
  const nil = new Map(), noughts = (size, n) => { let a = nil.get(size); if (!a || a.count < n) nil.set(size, a = new THREE.BufferAttribute(new Float32Array(Math.max(32768, n) * size), size)); return a; };
  // about a megabyte each: what has not stood or lain on the field for a minute is forgotten, and cut again if it comes back
  function forget() { const lie = new Set(ruins.flatMap(r => r.parts.map(p => p.kit))); for (const p of cutFor) if (p.kit && p.kit.R) { for (const v of p.kit.shows.slice()) if (!v.of.length && age - v.last > 20) { v.g.dispose(); p.kit.shows.splice(p.kit.shows.indexOf(v), 1); } if (age - p.kit.used > 60 && !lie.has(p.kit)) { for (const v of p.kit.shows) v.g.dispose(); p.kit = null; cutFor.delete(p); } } }
  // o: { n, most, made, core, prop, bs }; rank: 1 it stands somewhere, 2 it is damaged, 3 it has just been destroyed
  function want(pool, o, rank = 1) {
    if (!pool.kit) { if (!pool.src || !pool.src.attributes.vcol || !pool.mat.userData.breaks) { pool.kit = { none: true }; return; } const j = { pool, o, rank, g: null }; pool.kit = { job: j }; jobs.push(j); }
    else if (pool.kit.job && pool.kit.job.rank < rank) pool.kit.job.rank = rank;
  }
  const usedBy = pool => pool.src.userData.attrs || ['position', 'vcol', 'rig'], jobOf = (j, copy) => { const { pool, o } = j, { model, move } = pack(pool.src, usedBy(pool), copy); return [{ key: pool.key, model, o, white: pool.mat.userData.white, boxes: !pool.boxes && !/^(dress|moor|quay|pier):/.test(pool.key) }, move]; };
  const next = () => { let j = null; for (const q of jobs) if (!j || q.rank > j.rank || (q.rank === j.rank && q.g && !j.g)) j = q; return j; };
  function done(j, r, err) { // its pieces are there
    const i = jobs.indexOf(j), { pool } = j; if (i >= 0) jobs.splice(i, 1); if (!pool.kit || pool.kit.job !== j) return; if (!r) { console.warn('3D view: could not cut ' + pool.key, err); pool.kit = { none: true }; return; }
    const { R, pieces, lumps, boxes } = r, used = usedBy(pool), A = pool.src.attributes, n = R.pos.length / 3, kit = pool.kit = { R, pieces, lumps, attrs: used, used: age, share: {}, index: new THREE.BufferAttribute(R.index, 1), shows: [] }; if (boxes && !pool.boxes) pool.boxes = boxes;
    for (const k of used) kit.share[k] = OWN_LISTS[k] ? new THREE.BufferAttribute(R[OWN_LISTS[k]], A[k].itemSize) : noughts(A[k].itemSize, n);
    cutFor.add(pool); perf.made++;
  }
  // the worker has one building at a time, and gets the next as soon as it is done with it
  function hand() {
    const j = cutter !== false && next(); if (!j || jobs.some(q => q.sent)) return; const t0 = performance.now(), [job, move] = jobOf(j, true); j.sent = [age, t0];
    if (!ask(job, move, (r, err) => { const t1 = performance.now(); j.sent = null; if (r || err) { done(j, r, err); hand(); } took(performance.now() - t1); })) j.sent = null; took(performance.now() - t0);
  }
  // no worker (a page that may not start one; node): it is done here, bit by bit, 0.3 ms a picture on average (1 for what is damaged, 4 while one has to fall and cannot yet), and
  // nothing in a picture that takes longer than most. credit: what is left of that; a bit of work that took longer is paid off over the next pictures
  let credit = 0, usual = 1 / 60;
  function work(dt) {
    if (!jobs.length) return; if (cutter !== false) { const j = jobs.find(q => q.sent); if (!j) hand(); else if (age - j.sent[0] > 10 && performance.now() - j.sent[1] > 20000) alone(); if (cutter !== false) return; } // (no answer in all that time: this page holds its workers back)
    const now = waiting.some(q => q.kits.some(p => p.kit && p.kit.job)), long = dt > usual * 1.35; if (dt > 0) usual += (Math.min(dt, 0.1) - usual) * 0.04; if (long && !now) return;
    const t0 = performance.now(); credit = Math.min(credit, 0) + (now ? 4 : jobs.some(j => j.rank > 1) ? 1 : 0.3) * Math.min(4, Math.max(1, dt * 60)); // (the same share of a slow machine's longer pictures)
    if (credit > 0) { const end = t0 + credit; do { const j = next(); if (!j) break; if (!j.g) j.g = kitOf(jobOf(j, false)[0]); let r, err = null; try { r = j.g.next(); } catch (e) { r = { done: true, value: null }; err = e; } if (r.done) done(j, r.value, err); } while (performance.now() < end); credit -= performance.now() - t0; }
    took(performance.now() - t0);
  }
  const took = ms => { perf.sum = (perf.sum || 0) + ms; };
  // how a building is cut: b: { race, age, key, cells, hq, wall, bs }
  const pair = x => Array.isArray(x) && typeof x[0] !== 'number' ? [x[0], x[1] || x[0]] : [x, x];
  const how = (b, pool) => {
    const own = (pool.src && pool.src.userData) || {}, made = own.stuff ? pair(own.stuff).map(k => DENS[k] ? k : S) : b.hq ? [b.race === 'orc' && b.age < 3 ? W : S, (MADE[b.race] || MADE.hum)[b.age - 1][1]] : OWN[b.key] || (MADE[b.race] || MADE.hum)[b.age - 1] || MADE.hum[0], cast = CAST.has(b.key), stone = cast ? CONCRETE : b.age === 5 && b.race !== 'elf' ? DARK : CORE[b.race] || CORE.hum, core = own.core ? pair(own.core) : made.map(m => m === S ? stone : m === W ? WOOD : m === M ? IRON : null); // (crystal is one colour through and through)
    const n = b.hq ? 27 : b.wall ? 15 : b.cells > 2 ? 24 : b.cells > 1 ? 21 : 18; return { n, most: b.hq ? 30 : n + 2, made, core, cast, prop: b.race === 'dwf' ? S : b.race === 'elf' || b.age < (b.race === 'orc' ? 4 : 3) ? W : M, bs: b.bs }; // (prop: what mostly stands round it)
  };

  // ---------------------------------------------------------------- the boxes of what still stands
  // (cutter.js boxing, along with its pieces: twenty kinds of neighbours at the moment one of them falls would hold that picture up)
  function boxesOf(pool) { if (!pool.boxes) { const { model: { position, index } } = pool.src && pool.src.attributes.position ? pack(pool.src, [], false) : { model: {} }; if (!position) pool.boxes = []; else { const g = boxing(plain(position, 3), index); let r; do r = g.next(); while (!r.done); pool.boxes = r.value; } } return pool.boxes; }
  // makes sure that the buildings round a spot stand in the way of what falls or flies there
  let boxed = 0;
  function near(x, z, r) {
    ctx.standing(x, z, r + 34, (id, pool, bx, bz, yaw, bs, top) => {
      if (!(top > 1)) return; // (a building site that has only just begun has no height yet: a box without a body)
      const e = fixed.get(id); if ((e && e.pool === pool && top - e.top < 4) || (!pool.boxes && pool.kit && pool.kit.job && boxed++)) return; if (e) gone(id); // (its boxes come with its pieces; before that, one kind a picture is worked out here)
      const c = Math.cos(yaw), s = Math.sin(yaw), y0 = ctx.base(bx, bz); fixed.set(id, { pool, top, l: boxesOf(pool).map(b => { const h = Math.min(b.h * bs, top) / 2, hx = b.hx * bs * 0.97, hz = b.hz * bs * 0.97, x = bx + (b.x * c + b.z * s) * bs, z = bz + (b.z * c - b.x * s) * bs; return P.fixed({ half: [hx, h, hz], p: [x, y0 + h, z], yaw, cat: WALLS, data: { x, z, c, s, hx, hz, top: y0 + h * 2 } }); }).filter(Boolean) });
    });
  }
  // is this spot inside a building near() has put there? (units walk through houses: the walls let go of who dies in one, WALLS out of his body's mask)
  function inside(x, y, z) { for (const e of fixed.values()) for (const { data: q } of e.l) { const dx = x - q.x, dz = z - q.z; if (y < q.top && Math.abs(dx * q.c - dz * q.s) < q.hx && Math.abs(dx * q.s + dz * q.c) < q.hz) return true; } return false; }
  function gone(id) { const e = fixed.get(id); if (!e) return; fixed.delete(id); for (const b of e.l) P.remove(b); }

  // ---------------------------------------------------------------- what goes when
  // L: the pieces ({ c: middle, box, m: mass, links: [[other, how much they touch, how high]], foot: stands on the ground }); hit: { x, y, z, r: how
  // far it reaches }. When each is let go, in seconds: 0 at the hit itself
  function plan(L, hit, rnd) {
    const n = L.length, T = new Float64Array(n), gone = new Uint8Array(n), D = L.map(q => Math.hypot(Math.max(q.box[0] - hit.x, 0, hit.x - q.box[3]), Math.max(q.box[1] - hit.y, 0, hit.y - q.box[4]), Math.max(q.box[2] - hit.z, 0, hit.z - q.box[5])) * 0.7 + Math.hypot(q.c[0] - hit.x, q.c[1] - hit.y, q.c[2] - hit.z) * 0.3), far = Math.max(...D), S0 = D.slice().sort((a, b) => a - b);
    const r = Math.max(hit.r, S0[Math.min(n - 1, 1)] + 0.01), v = Math.max(45, (far - r) / 0.55), bears = (i, l) => l[2] <= L[i].c[1] + (L[i].box[4] - L[i].box[1]) * 0.12 ? l[1] : 0;
    L.forEach((q, i) => { q.hit = !q.floor && D[i] <= r; T[i] = q.hit ? D[i] / 240 : 0.1 + (D[i] - r) / v + rnd() * 0.1 + (q.foot ? 0.12 : 0) + (q.floor ? 9 : 0); }); // (the floor of its yard stays till last)
    const all = L.map((q, i) => q.links.reduce((s, l) => s + bears(i, l), 0));
    for (let k = 0; k < n; k++) {
      let i = -1; for (let j = 0; j < n; j++) if (!gone[j] && (i < 0 || T[j] < T[i])) i = j; gone[i] = 1; const t = T[i], ok = new Uint8Array(n), todo = []; L.forEach((q, j) => { if (!gone[j] && q.foot) { ok[j] = 1; todo.push(j); } });
      while (todo.length) { const a = todo.pop(); for (const l of L[a].links) { const b = l[0]; if (gone[b] || ok[b]) continue; const back = L[b].links.find(q => q[0] === a); if (back && bears(b, back)) { ok[b] = 1; todo.push(b); } } } // (who is still carried, all the way down to the ground)
      for (let j = 0; j < n; j++) if (!gone[j] && !L[j].foot) { let s = 0; for (const l of L[j].links) if (!gone[l[0]]) s += bears(j, l); if (!ok[j] || s < all[j] * 0.4) { const u = t + 0.05 + rnd() * 0.08; if (u < T[j]) T[j] = u; } }
    }
    let last = 0; L.forEach((q, i) => { if (!q.floor) last = Math.max(last, T[i]); }); L.forEach((q, i) => { if (q.floor) T[i] = last; }); return T;
  }

  // ---------------------------------------------------------------- a building comes down
  // q: { id, pool, b (for how()), x, z, y, yaw, aux (its gun's turn), bs, c: team colour, side, age, cut: height built, hit: { x, y, z, r, how: 'blast' | 'shot' | 'blade' | 'fire', dx, dz, k }, R, burn: how long, 1 = 4 to 9 seconds, char: how sooty;
  // on(): its time has come; draw(): draws it as it stood }
  let hub = null; // (a headquarters that falls with its base, 2v2: the fall rolls outward from it, step)
  function fall(q) {
    gone(q.id); if (q.b.hq) hub = { q, age }; if (FLAT.has(q.b.key)) return false; const l = [q.pool, ...(q.pool.also || [])]; for (const p of l) want(p, how(q.b, p), 3); q.kits = l; q.t = 0; waiting.push(q); return true;
  }
  // lumps: a whole base is coming down, so it breaks into fewer bodies (cutter.js). hid: nobody sees it fall, so its pieces lie there at once
  function begin(q, lumps, hid) {
    const rnd = chance(hashOf(q.pool.key) ^ Math.imul(q.id + 1, 2654435761)), bs = q.bs, cs = Math.cos(q.yaw), sn = Math.sin(q.yaw), at = (x, y, z) => [q.x + (x * cs + z * sn) * bs, q.y + y * bs, q.z + (z * cs - x * sn) * bs], top = q.cut / bs, ruin = { q, x: q.x, z: q.z, parts: [], L: [], t: 0, tick: P.ticks, left: 0, burn: q.burn * (4 + rnd() * 5), last: P.ticks, calm: 0, fell: 0, all: 0, thud: 0, still: hid, rest: 0, laid: false, lit: hid ? 0 : 2, R: q.R, lumps, hid, seen: !hid, moves: 0, fires: [], rnd };
    if (!lumps && !hid) near(q.x, q.z, q.R * 2 + 40); const crowd = hid || waiting.length > 5 || P.awake > 160; // (then plainer bodies do)
    for (const pool of q.kits) {
      const kit = pool.kit; if (!kit || !kit.R) continue; kit.used = age; const part = mesh(pool, kit, q), from = ruin.L.length; if (!part) continue; ruin.parts.push(part);
      const prop = lumps && /^dress:/.test(pool.key); // (of a whole base, the barrels and crates just stay where they are)
      for (const p of (lumps && kit.lumps) || kit.pieces) {
        if (p.box[4] > top + 1.5) continue; // (not built yet)
        let yaw = q.yaw, w; if (p.gun) { const a = q.aux, c = Math.cos(a), s = Math.sin(a), g = p.gun, x = p.c[0] - g[0], z = p.c[2] - g[2]; yaw += a; w = at(g[0] + x * c + z * s, p.c[1], g[2] + z * c - x * s); } else w = at(...p.c);
        const l = hid && !p.floor ? lie(p, w, yaw, q, rnd) : null, body = P.body({ hull: crowd ? p.lite : p.hull, mat: p.stuff, mass: Math.max(0.5, p.hull.vol * DENS[p.stuff]), spin: SPIN[p.stuff], rest: REST, p: l ? l.p : w, q: l ? l.q : [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], held: !hid && !prop }); if (!body) continue; if (hid || prop) P.sleep(body);
        const e = { part, p, body, stuff: p.stuff, c: w, box: null, m: P.mass(body), links: [], foot: p.box[1] < kit.R.base + 1.6, floor: p.floor, t: 0, live: true, size: p.hull.rad }; body.data = { land, e, ruin };
        const r = p.box, xs = [r[0], r[3]], zs = [r[2], r[5]], b = [1e9, q.y + r[1] * bs, 1e9, -1e9, q.y + r[4] * bs, -1e9]; for (const x of xs) for (const z of zs) { const v = at(x, 0, z); b[0] = Math.min(b[0], v[0]); b[3] = Math.max(b[3], v[0]); b[2] = Math.min(b[2], v[2]); b[5] = Math.max(b[5], v[2]); } e.box = b; ruin.L.push(e);
      }
      if (hid) continue; const mine = ruin.L.slice(from), by = new Map(mine.map((e, i) => [e.p.id, from + i]));
      for (const e of mine) for (const [j, t] of e.p.joins) { const b = by.get(j); if (b === undefined) continue; const y = q.y + t.y * bs, a = by.get(e.p.id), f = ruin.L[b]; if (!e.links.some(l => l[0] === b)) e.links.push([b, t.area, y]); if (!f.links.some(l => l[0] === a)) f.links.push([a, t.area, y]); }
    }
    const L = ruin.L; if (!L.length) { drop(ruin); return null; }
    const burning = () => { ruin.fires = L.filter(e => e.size > 3).sort(() => rnd() - 0.5).slice(0, q.b.hq ? 6 : q.b.wall ? 0 : lumps || hid ? 1 : 3); }; // (a few of the larger pieces)
    if (hid) { burning(); ruins.push(ruin); if (ruins.length > RUINS) spare(true); return ruin; }
    // (parts of a kit model that only touch: a tower on a hall)
    for (let i = 0; i < L.length; i++) for (let j = 0; j < i; j++) { const a = L[i].box, b = L[j].box, g = 0.8, x = Math.min(a[3], b[3]) - Math.max(a[0], b[0]) + g, y = Math.min(a[4], b[4]) - Math.max(a[1], b[1]) + g, z = Math.min(a[5], b[5]) - Math.max(a[2], b[2]) + g; if (x > 0 && y > 0 && z > 0 && !L[i].links.some(l => l[0] === j)) { const s = Math.max(x * z, x * y * 0.4, y * z * 0.4) * 0.35, h = (Math.min(a[4], b[4]) + Math.max(a[1], b[1])) / 2; L[i].links.push([j, s, h]); L[j].links.push([i, s, h]); } }
    const T = plan(L, q.hit, rnd); L.forEach((e, i) => { e.at = T[i]; if (e.body.held) ruin.left++; ruin.all += e.m; }); burning(); ruins.push(ruin); if (ruins.length > RUINS) spare(true); return ruin;
  }
  // where a piece has come to lie that nobody saw fall: a little way out from where it was, on the side on which it lies best (the larger, the nearer
  // its middle, the less it had to turn for it)
  function lie(p, w, yaw, q, rnd) {
    const h = p.hull, V = h.v, F = h.fn, L = h.loop, c = Math.cos(yaw), s = Math.sin(yaw); let best = -1, f = 0;
    for (let k = 0; k < h.nf; k++) {
      const a = L[h.fs[k]] * 3; let A = 0; for (let i = h.fs[k] + 1; i + 1 < h.fs[k + 1]; i++) { const b = L[i] * 3, d = L[i + 1] * 3, x = V[b] - V[a], y = V[b + 1] - V[a + 1], z = V[b + 2] - V[a + 2], u = V[d] - V[a], v = V[d + 1] - V[a + 1], t = V[d + 2] - V[a + 2]; A += Math.hypot(y * t - z * v, z * u - x * t, x * v - y * u); }
      const g = A / (1 + F[k * 4 + 3]) * (1 - 0.4 * F[k * 4 + 1]); if (g > best) { best = g; f = k * 4; }
    }
    const nx = F[f] * c + F[f + 2] * s, ny = F[f + 1], nz = F[f + 2] * c - F[f] * s, a = ny > 0.999 ? [1, 0, 0, 0] : [nz, 0, -nx, 1 - ny], l = Math.hypot(...a), t = yaw / 2, S = Math.sin(t), C = Math.cos(t), [x, y, z, r] = a.map(v => v / l); // (that side turned down; before it the building's own turn)
    let ox = w[0] - q.x, oz = w[2] - q.z; const o = Math.hypot(ox, oz) || 1, d = THROW[p.stuff] * (2 + 8 * rnd()) * Math.min(1.6, 0.6 + (w[1] - q.y) / 40), px = w[0] + ox / o * d, pz = w[2] + oz / o * d;
    return { p: [px, ctx.floor(px, pz) + F[f + 3], pz], q: [x * C - z * S, y * C + r * S, z * C + x * S, r * C - y * S] };
  }
  // one ruin too many: the oldest that is out of the picture goes. (must: if there is none, the oldest of all)
  function spare(must) { const r = ruins.find(r => !r.seen && r.still) || ruins.find(r => !r.seen) || (must ? ruins[0] : null); if (r) drop(r); return !!r; }
  // every kind that is coming down: one mesh, a copy in it for each of its ruins (for a building of several models, one of each)
  const COPIES = 8, instanced = (g, a) => { const buf = new THREE.InstancedInterleavedBuffer(a, 20); for (const [k, i] of [['iA', 0], ['iB', 4], ['iC', 8], ['iD', 12], ['iE', 16]]) g.setAttribute(k, new THREE.InterleavedBufferAttribute(buf, 4, i)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1); return buf; };
  function drawn(g, like, name) { const m = new THREE.Mesh(g, like.material); m.castShadow = like.castShadow; m.receiveShadow = like.receiveShadow; m.name = name; m.matrixAutoUpdate = false; return m; }
  function mesh(pool, kit, q) { // -> its part in a ruin, null: no room for so many pieces
    const n = kit.pieces.length; let at = room(n); while (at < 0 && spare(true)) at = room(n); if (at < 0) return null; let v = kit.shows.find(v => v.of.length < COPIES);
    if (!v) { const g = new THREE.InstancedBufferGeometry(); for (const k of kit.attrs) g.setAttribute(k, kit.share[k]); g.setIndex(kit.index); const a = new Float32Array(COPIES * 20); kit.shows.push(v = { g, a, buf: instanced(g, a), m: drawn(g, pool.mesh, 'ruin:' + pool.key), of: [], last: age }); }
    const soot = !q.char ? 0 : q.char < 0.2 ? 0.16 : q.char < 0.35 ? 0.3 : 0.45, m = pool.mesh, part = { kit, v, at, a: Float32Array.of(0, 0, 0, 0, 1, 0, q.roof || 0, 0, q.c[0], q.c[1], q.c[2], 0, 0, 0, soot, 1e5, 0, at + 1, 0, 0), bs: q.bs, x: q.x, y: q.y, z: q.z, far: q.R * 1.5 + q.top, bed: null, like: [pool.mat.uuid, kit.attrs, q.c, soot, q.roof || 0, m.castShadow, m.receiveShadow].join('|') };
    if (!v.of.length) scene.add(v.m); v.of.push(part); copies(v); return part;
  }
  function copies(v) { v.of.forEach((p, i) => v.a.set(p.a, i * 20)); v.g.instanceCount = v.of.length; v.buf.needsUpdate = true; v.last = age; if (v.of.length) fit(v); else scene.remove(v.m); }
  function fit(v) { let x0 = 1e9, x1 = -1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of v.of) { x0 = Math.min(x0, p.x - p.far); x1 = Math.max(x1, p.x + p.far); y1 = Math.max(y1, p.y + p.far); z0 = Math.min(z0, p.z - p.far); z1 = Math.max(z1, p.z + p.far); } const s = v.g.boundingSphere; s.center.set((x0 + x1) / 2, y1 / 2, (z0 + z1) / 2); s.radius = Math.hypot(x1 - x0, z1 - z0) / 2 + 1; }
  const out = p => { p.v.of.splice(p.v.of.indexOf(p), 1); copies(p.v); };
  function drop(r) { if (r.paved) repave(r); for (const e of r.L) if (!e.body.gone) P.remove(e.body); for (const p of r.parts) { lift(p); leave(p.at); } r.parts.length = r.L.length = 0; const i = ruins.indexOf(r); if (i >= 0) ruins.splice(i, 1); }

  // ---------------------------------------------------------------- rubble at rest
  // What lies still and draws alike (material, team colour, soot) within a stretch of ground goes into one mesh, a part a picture: a field full of
  // rubble is a handful of draws. A piece that is struck there later moves on in that mesh
  const beds = [], old = [];
  function settle(r) {
    const p = r.parts.find(p => !p.bed); if (!p) { r.laid = true; r.hot = r.L.filter(e => e.p.hot); r.next = r.t; return; }
    const R = p.kit.R, n = R.pos.length / 3, t = R.index.length; let b = beds.find(b => b.like === p.like && b.v + n <= b.nv && b.t + t <= b.nt && Math.hypot(b.x - p.x, b.z - p.z) < 420); if (!b) { const size = beds.some(b => b.like === p.like) ? 100000 : 40000; beds.push(b = bed(p, Math.max(size, n), Math.max(size * 2.8, t))); } // (64 bytes a corner: the first of its kind is a small one)
    const o = b.v, i0 = b.t, I = b.index.array, G = b.own.rig, put = (a, from, size) => { a.addUpdateRange(from, size); a.needsUpdate = true; }; for (let i = 0; i < t; i++) I[i0 + i] = R.index[i] + o; put(b.index, i0, t);
    for (const k in b.own) { const a = b.own[k], l = R[OWN_LISTS[k]]; a.array.set(l, o * a.itemSize); if (a === G) for (let i = 0, q = o * 4; i < n; i++, q += 4) if (a.array[q + 3]) a.array[q] = p.at + 1; put(a, o * a.itemSize, l.length); }
    b.v += n; b.t += t; b.n++; b.g.setDrawRange(0, b.t); old.push({ p, n: 3 }); Object.assign(p, { bed: b, off: o, i0, size: t }); fits(p); // (it is drawn as before a moment longer: the card may not have the new one yet)
  }
  function bed(p, nv, nt) {
    const g = new THREE.InstancedBufferGeometry(), b = { like: p.like, g, nv, nt, v: 0, t: 0, n: 0, x: p.x, z: p.z, own: {}, index: new THREE.BufferAttribute(new Uint32Array(nt), 1) };
    for (const k of p.kit.attrs) { const size = p.kit.share[k].itemSize; g.setAttribute(k, OWN_LISTS[k] ? b.own[k] = new THREE.BufferAttribute(new Float32Array(nv * size), size) : noughts(size, nv)); } g.setIndex(b.index);
    const a = p.a.slice(); a[17] = 0; instanced(g, a); g.instanceCount = 1; g.boundingSphere.center.set(p.x, p.y, p.z); b.m = drawn(g, p.v.m, 'ruin:bed'); scene.add(b.m); return b;
  }
  function lift(p) { const b = p.bed; if (old.some(q => q.p === p) || !b) out(p); for (let i = old.length - 1; i >= 0; i--) if (old[i].p === p) old.splice(i, 1); if (!b) return; if (--b.n) { b.index.array.fill(0, p.i0, p.i0 + p.size); b.index.addUpdateRange(p.i0, p.size); b.index.needsUpdate = true; } else { scene.remove(b.m); b.g.dispose(); beds.splice(beds.indexOf(b), 1); } }
  // the glow of a piece that lies still goes out, one piece after another
  function cool(e) {
    const { part, p } = e, a = part.bed.own.vcol; for (const i of p.of) { const { v0, v1 } = part.kit.pieces[i], n = v1 - v0, from = (part.off + v0) * 4; for (let i = from + 3; i < from + n * 4; i += 4) { let f = a.array[i]; if (f % 32 > 15.5) f -= 16; if (f % 4 > 1.5) f -= 2; a.array[i] = f; } a.addUpdateRange(from, n * 4); }
    a.needsUpdate = true;
  }
  function tidy() { for (let i = old.length - 1; i >= 0; i--) if (--old[i].n <= 0) out(old.splice(i, 1)[0].p); }

  // ---------------------------------------------------------------- a way over the rubble
  // For the battle's rules the spot is free, so units walk right over it. The ground under them rises by the heap there (view.js: world.hU), its
  // steps worn down to slopes, so they climb over the pieces and do not wade through the inside of them. A grid over the whole field: `want` is what
  // the pieces come to, `now` follows it within half a second
  const CELL = 4, HIGH = 22, toPave = []; let way = null; // (HIGH: nobody climbs higher; what stands half as high again is a wall, and no way leads over it)
  function pave(r) {
    if (!way) { const [x0, z0, x1, z1] = ctx.field(), nx = Math.ceil((x1 - x0) / CELL) + 2, nz = Math.ceil((z1 - z0) / CELL) + 2; way = { x0, z0, nx, nz, want: new Float32Array(nx * nz), now: new Float32Array(nx * nz), live: [] }; }
    const at = (v, o, n) => Math.max(0, Math.min(n - 1, Math.round((v - o) / CELL))), w = way, far = Math.max(r.paved || 0, reach(r) + 14), i0 = at(r.x - far, w.x0, w.nx), i1 = at(r.x + far, w.x0, w.nx), j0 = at(r.z - far, w.z0, w.nz), j1 = at(r.z + far, w.z0, w.nz), G = 2, n = i1 - i0 + 1 + 2 * G, m = j1 - j0 + 1 + 2 * G; if (i1 <= i0 || j1 <= j0) return; r.paved = far; // (G: the slopes of what lies just outside reach in)
    let H = new Float32Array(n * m), T = new Float32Array(n * m); const X0 = w.x0 + (i0 - G) * CELL, Z0 = w.z0 + (j0 - G) * CELL;
    for (const q of ruins) { if (Math.abs(q.x - r.x) > far + q.R * 3 + 20 || Math.abs(q.z - r.z) > far + q.R * 3 + 20) continue; for (const e of q.L) if (!e.body.gone && !e.body.held) roof(e, H, n, m, X0, Z0); }
    const K = [1, 2, 3, 2, 1], blur = (A, B, n, m, d, e) => { for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { let s = 0; for (let k = -2; k < 3; k++) { const p = d ? i + k : j + k; if (p >= 0 && p < (d ? n : m)) s += K[k + 2] * A[d ? j * n + p : p * n + i]; } B[j * n + i] = s / e; } }; blur(H, T, n, m, 1, 9); blur(T, H, n, m, 0, 9);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) w.want[j * w.nx + i] = H[(j - j0 + G) * n + i - i0 + G]; w.live.push({ i0, i1, j0, j1, t: 1.2 });
  }
  // how high the top of a piece lies over each spot of the grid
  function roof(e, H, n, m, X0, Z0) {
    const h = e.p.hull, F = h.fn; P.pose(e.body, pose); const [px, py, pz, x, y, z, w] = pose, s = h.rad, a = 1 - 2 * (y * y + z * z), b = 2 * (x * y - w * z), c = 2 * (x * z + w * y), d = 2 * (x * y + w * z), f = 1 - 2 * (x * x + z * z), g = 2 * (y * z - w * x), k = 2 * (x * z - w * y), l = 2 * (y * z + w * x), o = 1 - 2 * (x * x + y * y);
    for (let j = Math.max(0, Math.ceil((pz - s - Z0) / CELL)), j1 = Math.min(m - 1, Math.floor((pz + s - Z0) / CELL)); j <= j1; j++) for (let i = Math.max(0, Math.ceil((px - s - X0) / CELL)), i1 = Math.min(n - 1, Math.floor((px + s - X0) / CELL)); i <= i1; i++) {
      const u = X0 + i * CELL - px, v = Z0 + j * CELL - pz; let lo = -1e9, hi = 1e9; for (let q = 0; q < F.length && lo <= hi; q += 4) { const A = F[q], B = F[q + 1], C = F[q + 2], N = d * A + f * B + g * C, t = F[q + 3] - (a * A + b * B + c * C) * u - (k * A + l * B + o * C) * v; if (N > 1e-3) hi = Math.min(hi, t / N); else if (N < -1e-3) lo = Math.max(lo, t / N); else if (t < 0) lo = 1e9; }
      if (lo > hi) continue; const t = py + hi - ctx.floor(px + u, pz + v) + Math.min(2.6, s * 0.3); // (one sees more of a piece than its body: FIT)
      if (t > H[j * n + i] && t < HIGH * 1.5) H[j * n + i] = Math.min(t, HIGH);
    }
  }
  function rise(x, z) {
    if (!way) return 0; const u = (x - way.x0) / CELL, v = (z - way.z0) / CELL, n = way.nx; if (!(u >= 0 && v >= 0 && u < n - 1 && v < way.nz - 1)) return 0;
    const i = u | 0, j = v | 0, k = j * n + i, a = u - i, b = v - j, H = way.now; return (H[k] * (1 - a) + H[k + 1] * a) * (1 - b) + (H[k + n] * (1 - a) + H[k + n + 1] * a) * b;
  }
  // a hull on wheels or tracks lies on what is under its bow and its stern, its left and its right: at.climb, how far its bow points up, at.bank, how far
  // it leans over (rig.js: its right side down); l: half its length. Returns how much higher it rides than the spot under its middle
  function ride(at, x, z, yaw, l, dt) {
    if (!way) return 0; const c = Math.cos(yaw), s = Math.sin(yaw), w = l * 0.6, f = rise(x + c * l, z - s * l), b = rise(x - c * l, z + s * l), p = rise(x + s * w, z + c * w), q = rise(x - s * w, z - c * w); if (!(f + b + p + q) && !at.climb && !at.bank) return 0;
    const k = 1 - Math.exp(-dt * 8), to = (v, u) => Math.abs(v += (u - v) * k) < 1e-4 && !u ? 0 : v; at.climb = to(at.climb || 0, Math.atan2(f - b, l * 2)); at.bank = to(at.bank || 0, -Math.atan2(p - q, w * 2)); at.over = to(at.over || 0, Math.max(0, Math.max(f + b, p + q) / 2 - rise(x, z))); return at.over;
  }
  let owed = 0;
  function follow(dt) { // (one heap a picture is worked out anew; where many sink together, twenty times a second is often enough)
    if (toPave.length) pave(toPave.shift()); if (!way || !(dt > 0)) return; owed += dt; if (way.live.length > 3 && owed < 0.049) return; const t = owed, k = 1 - Math.exp(-t * 6); owed = 0;
    for (let q = way.live.length - 1; q >= 0; q--) { const l = way.live[q], all = (l.t -= t) <= 0; for (let j = l.j0; j <= l.j1; j++) for (let p = j * way.nx + l.i0, e = j * way.nx + l.i1; p <= e; p++) way.now[p] = all ? way.want[p] : way.now[p] + (way.want[p] - way.now[p]) * k; if (all) way.live.splice(q, 1); }
  }
  const repave = r => { if (!toPave.includes(r)) toPave.push(r); };

  // ---------------------------------------------------------------- every frame
  // before the physics: the next buildings to cut, and those whose turn it is to fall
  function step(dt) {
    age += dt; if (age - swept > 10) { swept = age; forget(); } P.crowd = P.awake > CROWD; P.maxSteps = P.crowd ? 2 : 4; // (a slow machine shows a whole base coming down a little slower, not in jerks)
    work(dt); perf.cut += ((perf.sum || 0) - perf.cut) * 0.05; perf.sum = 0;
    boxed = 0; if (waiting.some(q => q.from == null)) { // (who has just been destroyed: at once, or when the wave from the headquarters gets there)
      for (const q of waiting) if (q.from == null) { const d = hub && hub.q !== q && age - hub.age < 0.5 ? Math.hypot(q.x - hub.q.x, q.z - hub.q.z) : 1e9; q.wave = d < 700; q.from = q.wave ? d / 180 : 0; } waiting.sort((a, b) => a.from - b.from); }
    let moving = 0; for (const r of ruins) moving += r.left + r.moves;
    for (let i = 0, n = 0; i < waiting.length; i++) {
      const q = waiting[i], on = seen => { if (q.on) q.on(seen); q.on = null; }; q.t += dt; if (!q.wave) on(true); if (q.t < q.from || n >= (q.wave ? 1 : 2) || q.kits.some(p => p.kit && p.kit.job)) { q.draw(q.t); continue; }
      // of a whole base, what is out of the picture is rubble at once; and once there are as many ruins as stay, the rest goes up in dust
      const seen = !(q.wave || P.awake > CROWD) || inView(q.x, q.z, q.R * 1.6 + 10), late = q.t > q.from + 4, full = q.wave && ((seen && late && moving > AWAKE) || (ruins.length >= RUINS && !(seen && spare(false)))); if (seen && !full && moving > AWAKE && !q.b.hq) { q.draw(q.t); continue; }
      waiting.splice(i--, 1); on(seen); if (full) continue; n += seen ? 1 : 0.34; const r = begin(q, seen && q.wave && moving > 100, !seen); if (r) moving += r.left;
    }
    if (dt > 0) for (const r of ruins) r.t += dt;
  }
  // before every fixed step of the physics (phys.js onTick): whose time has come is let go, at the very step, however fast the pictures come
  function tick(n) {
    for (const r of ruins) {
      if (r.left) { for (const e of r.L) if (e.body.held && n - r.tick >= e.at * 60) { letGo(r, e); r.last = n; } }
      // a heap settles: what still rocks or creeps two seconds after the last piece came loose loses its swing, and little by little less and
      // less of a move counts as one, until it all lies still. One that is wedged and only trembles where it is, is put to rest
      else if (!r.still && n - r.last > (r.lumps ? 50 : P.awake > CROWD ? 70 : 130)) {
        const t = ++r.calm, k = 1 - 0.16 * Math.min(1, t / 90);
        for (const e of r.L) if (e.body.awake) {
          if (t % 30 === 0) { e.body.rest = REST + Math.min(5, t / 80); if (t >= (r.lumps ? 120 : 270)) { P.at(e.body, pose); const w = e.was; if (w && Math.hypot(pose[0] - w[0], pose[1] - w[1], pose[2] - w[2]) < 0.7) { P.sleep(e.body); continue; } e.was = [pose[0], pose[1], pose[2]]; } }
          const v = P.vel(e.body, vel); if (v[0] * v[0] + v[1] * v[1] + v[2] * v[2] > 16) continue; for (let i = 0; i < 3; i++) { v3[i] = v[i] * k; w3[i] = v[i + 3] * k; } P.setVel(e.body, v3, w3);
        }
      }
    }
  }
  const v3 = [0, 0, 0], w3 = [0, 0, 0], vel = [];
  function letGo(r, e) {
    r.left--; e.live = true; if (e.body.gone) return; e.body.held = false; if (e.floor) return; const q = r.q, h = q.hit, rnd = r.rnd, f = THROW[e.stuff]; let ox = e.c[0] - q.x, oz = e.c[2] - q.z; const ol = Math.hypot(ox, oz) || 1; ox /= ol; oz /= ol;
    // a wall that gives way bursts outward under what stood on it, its foot the most; what comes down from above only leans out
    const low = 1 - Math.min(1, Math.max(0, (e.c[1] - q.y) / Math.max(8, q.top))), side = Math.min(1, 0.25 + ol / (q.R * 0.7)), turn = (rnd() - 0.5) * 1.1, c = Math.cos(turn), n = Math.sin(turn);
    let k = f * Math.max(1, Math.sqrt(Math.max(q.top, q.R * 1.3) / 28)) * (6 + 26 * low * low) * (0.75 + 0.5 * rnd()) * side; v3[0] = (ox * c - oz * n) * k; v3[2] = (oz * c + ox * n) * k; v3[1] = k * 0.38;
    if (e.hit) { // thrown by the hit as well: away from it, and along with the shot
      const dx = e.c[0] - h.x, dy = e.c[1] - h.y, dz = e.c[2] - h.z, d = Math.hypot(dx, dy, dz) || 1, b = h.how === 'blast' ? 1 : 0.35, t = h.k * f * (0.75 + rnd() * 0.5) * Math.min(1.25, Math.sqrt(5 / Math.max(2, e.size)));
      v3[0] += (dx / d * b + h.dx * (1 - b)) * t; v3[1] += (Math.max(0.1, dy / d) * 0.6 + 0.28) * t * (0.5 + b * 0.5); v3[2] += (dz / d * b + h.dz * (1 - b)) * t;
    }
    k = MOST[e.stuff] / Math.hypot(v3[0], v3[1], v3[2]); if (k < 1) for (let i = 0; i < 3; i++) v3[i] *= k;
    const l = Math.hypot(v3[0], v3[2]) || 1; k = Math.min(3.4, l / Math.max(3, e.size) * 0.75); w3[0] = v3[2] / l * k + (rnd() - 0.5) * 0.9; w3[1] = (rnd() - 0.5) * 0.8; w3[2] = -v3[0] / l * k + (rnd() - 0.5) * 0.9; // (it topples the way it goes)
    const tip = e.p.tip; if (tip) { // a wall or a tower that stands on the ground goes over: outward if it can, or the way it is thinnest
      const yaw = q.yaw + (e.p.gun ? q.aux : 0), cs = Math.cos(yaw), sn = Math.sin(yaw); let b = -1, best = 1e9, dx = 0, dz = 0; for (let d = 0; d < 12; d++) { const x = Math.cos(d * Math.PI / 6), z = Math.sin(d * Math.PI / 6), wx = x * cs + z * sn, wz = z * cs - x * sn, s = (tip.l[d] + 0.6) * (1.8 - 0.8 * (wx * ox + wz * oz)); if (s < best) { best = s; b = d; dx = wx; dz = wz; } }
      const s = tip.l[b] * 1.3, go = w3[0] * dz - w3[2] * dx; if (tip.l[b] < 2.4 && go < s) { v3[1] = Math.max(v3[1], s * tip.r[b]); // (over its edge: its middle rises as it turns)
        w3[0] += dz * (s - go); w3[2] -= dx * (s - go); const l = v3[0] * dx + v3[2] * dz, m = Math.max(l * 0.6, s * tip.up); v3[0] += dx * (m - l); v3[2] += dz * (m - l); }
    }
    P.setVel(e.body, v3, w3);
    if (e.foot) for (let i = e.stuff === S ? 0 : 1; i < 2; i++) fx.gust(e.c[0], q.y + 2, e.c[2], v3[0] * 0.7, v3[2] * 0.7, Math.min(7, 2 + e.size * 0.45), 0.55); else if (rnd() < 0.6) fx.dust(e.c[0], e.c[1], e.c[2], Math.min(5, 1.2 + e.size * 0.4), 0.5);
  }
  // a piece lands (phys.js onHit): dust off stone, splinters off wood, sparks off metal
  let landed = 0; const at = [0, 0, 0], CHIPS = { stone: ['#a39c8d', '#8f877a', '#6f685c'], wood: ['#7a5230', '#5d3c22', '#94683c'], metal: ['#5b5f66', '#3f4248', '#7a7f87'], crystal: ['#d6eef5', '#a9d3e6', '#8fb7d9'] };
  function land(b, other, x, y, z, speed, when) {
    { const o = other && other.data; if (o && o.ruin === this.ruin && other.held && speed > 13) o.e.at = Math.min(o.e.at, (when + 4 - o.ruin.tick) / 60); } // (what falls on a wall that still stands takes it along)
    if (!this.e.down && speed > 9 && P.at(this.e.body, at)[1] - this.ruin.q.y < (this.e.c[1] - this.ruin.q.y) * 0.7) { const r = this.ruin; this.e.down = true; r.fell += this.e.m; if (!r.thud && r.fell > r.all * 0.35) r.thud = 1; }
    if (landed > 7 || (other && other.data && other.data.ruin === this.ruin && speed < 34)) return; const e = this.e, k = Math.min(1.6, speed / 45) * Math.min(1.5, 0.5 + e.size / 9), w = ctx.water; if (k < 0.3) return; landed++;
    if (w != null && y < w - 0.5) { fx.splash(x, w, z, Math.min(1.6, k)); return; }
    if (e.stuff === 'metal') { fx.spark(x, y + 0.6, z, Math.round(2 + 4 * k), 26 + 26 * k, '#ffd48a'); fx.dust(x, y + 0.5, z, 1.5 + 2.4 * k, 0.4); }
    else { if (e.stuff === GEM) fx.spark(x, y + 0.6, z, Math.round(2 + 3 * k), 20 + 22 * k, '#cfeeff'); for (let i = 0; i < (e.stuff === 'stone' ? 2 : 1); i++) fx.dust(x + (i ? e.size * 0.5 : 0), y + 0.5, z, 2 + 4 * k, 0.55); if (k > 0.55) fx.chunks(x, y + 0.6, z, e.stuff === 'wood' ? 3 : 2, 9 + 10 * k, CHIPS[e.stuff], { size: 0.62, life: 0.8 }); }
  }
  // after the physics: where everything that moved is now
  const pose = new Float64Array(7), sph = new THREE.Sphere(), inView = (x, z, r) => { sph.center.set(x, r * 0.3, z); sph.radius = r; return !eye || eye.intersectsSphere(sph); }; let eye = null, afire = 0, blaze = 0; // (how many ruins burned a moment ago, and in this picture)
  function draw(dt, frustum) {
    landed = 0; eye = frustum || null; afire = blaze; blaze = 0; tidy(); follow(dt); let laid = false;
    for (const r of ruins) {
      if (r.lit > 0) { r.lit--; r.q.draw(0); } // (the building itself for a moment longer, till the card has its pieces)
      let moved = false; if (!r.still || r.t < 1) { r.still = !r.left; } r.seen = inView(r.x, r.z, r.R * 3); r.moves = 0;
      for (const e of r.L) { const a = !e.body.gone && e.body.awake; if (a) { r.still = false; r.moves++; } if (a || e.live) { put(e); moved = true; } e.live = a; }
      if (moved) for (const p of r.parts) fits(p); if (!r.still) r.rest = 0; else if (!r.laid) { if (++r.rest > 60 && !laid) { laid = true; settle(r); } } else if (r.hot.length && r.t > r.next) { r.next = r.t + 0.18; cool(r.hot.shift()); }
      if (r.t > 1.4 && !r.paved) repave(r); if (r.still !== r.was) { r.was = r.still; if (r.still && r.t > 1) repave(r); } // (most of it is down; it lies still)
      if (r.thud === 1) { r.thud = 2; thud(r); } if (dt > 0) burn(r, dt);
    }
    send();
  }
  // the bulk of it has come down: the dust it presses out rolls away along the ground, all round (chance of its own: r.rnd is for what moves the
  // pieces, and must not be drawn from at a moment that depends on the picture rate)
  function thud(r) {
    const R = r.R, n = Math.round(Math.min(24, 8 + R * 0.45)), v = 26 + R * 0.8, rnd = chance(r.q.id); for (let i = 0; i < n; i++) { const a = (i + rnd() * 0.8) / n * 6.283, c = Math.cos(a), s = Math.sin(a), d = R * (0.55 + 0.3 * rnd()); fx.gust(r.x + c * d, r.q.y + 1.5, r.z + s * d, c * v, s * v, 4 + R * 0.2, 0.66); }
    if (ctx.thud) ctx.thud(r.x, r.z, R);
  }
  // the matrix of a piece, from the model to the field: turned about its middle, which is where its body is (a lump: the same for all its pieces)
  function put(e) {
    const { part, p } = e, s = part.bs, [u, v, t] = p.c; if (e.body.gone) { for (const i of p.of) hide(part.at + i * 3); return; }
    P.pose(e.body, pose); const x = pose[3], y = pose[4], z = pose[5], w = pose[6];
    const a = (1 - 2 * (y * y + z * z)) * s, b = 2 * (x * y - w * z) * s, c = 2 * (x * z + w * y) * s, d = 2 * (x * y + w * z) * s, f = (1 - 2 * (x * x + z * z)) * s, g = 2 * (y * z - w * x) * s, h = 2 * (x * z - w * y) * s, i = 2 * (y * z + w * x) * s, j = (1 - 2 * (x * x + y * y)) * s;
    const X = pose[0] - a * u - b * v - c * t, Y = pose[1] - d * u - f * v - g * t, Z = pose[2] - h * u - i * v - j * t; for (const n of p.of) place(part.at + n * 3, a, b, c, X, d, f, g, Y, h, i, j, Z);
    const l = Math.hypot(pose[0] - part.x, pose[1] - part.y, pose[2] - part.z) + e.size; if (l > part.far) part.far = l;
  }
  // how far a part's pieces reach, for the camera (is any of it in the picture?)
  function fits(p) { if (p.bed) { const s = p.bed.g.boundingSphere; s.radius = Math.max(s.radius, Math.hypot(p.x - s.center.x, p.z - s.center.z) + p.far + 1); } if (p.v.of.includes(p)) fit(p.v); }
  // how far its pieces lie from the middle (the low fog is thinned over them: view.js)
  function reach(r) { if (r.far && (r.still || (r.look = (r.look || 0) + 1) % 8)) return r.far; let f = r.R; for (const e of r.L) if (!e.body.gone) { P.at(e.body, pose); f = Math.max(f, Math.hypot(pose[0] - r.x, pose[2] - r.z) + e.size * 0.6); } return (r.far = Math.min(f, r.R * 3)); }
  function burn(r, dt) {
    const q = r.q, few = 1 / (1 + Math.max(0, afire - 2) * 0.35); if (r.t < 10 && Math.random() < dt * 2 * few) fx.smoke(r.x + (Math.random() - 0.5) * r.R, 3, r.z + (Math.random() - 0.5) * r.R, 1.1, 0.35, 1); // (few: where a whole base burns, each ruin smokes less)
    if (!(r.burn > 0)) return; r.burn -= dt; blaze++; const f = Math.min(1, r.burn / 3), sea = ctx.water;
    for (const e of r.fires) { if (e.body.gone) continue; P.pose(e.body, pose); if (sea != null && pose[1] < sea) continue; const y = pose[1] + e.size * 0.35; fx.flames(pose[0], y, pose[2], dt * 9 * f, 0.7 + 0.25 * f); if (Math.random() < dt * 2 * few) fx.plume(pose[0], y + 3, pose[2], q.R / 14, 0.5, 1, 6); }
  }
  // something is built there: the pieces under it are cleared away
  function clear(x, z, hx, hz) {
    for (const r of ruins) { if (Math.abs(r.x - x) > r.R * 4 + hx + 60 || Math.abs(r.z - z) > r.R * 4 + hz + 60) continue; for (const e of r.L) if (!e.body.gone && !e.body.held) { P.at(e.body, pose); if (Math.abs(pose[0] - x) < hx + e.size * 0.4 && Math.abs(pose[2] - z) < hz + e.size * 0.4) { P.remove(e.body); e.live = true; r.was = null; } } }
    for (let i = ruins.length - 1; i >= 0; i--) if (ruins[i].L.length && ruins[i].L.every(e => e.body.gone)) drop(ruins[i]);
  }
  return {
    // a building stands there (rank 2: damaged): cut its kind ahead of time
    want(pool, b, rank) { for (let i = -1, l = pool.also; i < (l ? l.length : 0); i++) { const p = i < 0 ? pool : l[i], k = p.kit; if (!k || (k.job && rank > k.job.rank)) want(p, how(b, p), rank); else k.used = age; } },
    fall, near, inside, gone, step, tick, draw, clear, reach, rise, ride, ruins, waiting, boxesOf,
    reset() { for (const r of ruins.slice()) { r.L.forEach(e => { e.body = { gone: true }; }); drop(r); } none(); ruins.length = waiting.length = toPave.length = 0; way = null; fixed.clear(); },
    stats() { let pieces = 0, awake = 0; for (const r of ruins) for (const e of r.L) if (!e.body.gone) { pieces++; if (e.body.awake) awake++; } return { ruins: ruins.length, waiting: waiting.length, pieces, awake, toCut: jobs.length, cut: perf.made, cutMs: +perf.cut.toFixed(2), boxes: fixed.size, beds: beds.length, placed: held() }; }
  };
}
