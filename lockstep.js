/* Lanefront online play: the parts of lockstep that do not need a network. Runs in the browser (window.Lockstep) and in Node.
   - Orders: everything a player does to the battle goes through exec(game, seat, order, args). Solo play calls it at once;
     online, the host numbers the simulation ticks and every browser runs the same orders on the same tick.
   - Snapshots: the whole battle as plain JSON (the shared rule tables travel as names, not copies), to bring a joining or
     drifting browser up to date.
   - Checksums: a 32-bit hash of the battle, compared every half second to catch a browser that drifted. */
(function lanefrontLockstep(root) {
'use strict';
const S = typeof module !== 'undefined' && module.exports ? require('./sim.js') : root.Sim;

// ---------- orders ----------
const str = v => String(v == null ? '' : v).slice(0, 40);
const int = v => (Number.isFinite(+v) ? Math.trunc(+v) : 0);
const spotArg = (x, y) => ({ x: Number.isFinite(+x) ? +x : NaN, y: Number.isFinite(+y) ? +y : NaN }); // a spot on the map (a bad one is turned down by the sim)
// Orders act for the commander's player (c.pl: its base; on the lane, its side), so "mine" means that player's buildings.
const own = (s, pl, id) => s.buildings.find(b => b.id === id && b.alive && b.pl === pl) || null;
// the listed buildings of mine that still stand (never the HQ), in the battle's own order
const owned = (s, pl, v) => { const want = new Set((Array.isArray(v) ? v : [v]).slice(0, 80).map(int)); return s.buildings.filter(b => want.has(b.id) && b.alive && b.pl === pl && !b.hq); };
// a support building whose doctrine raises sell refunds: sold last, so the bonus still counts for the rest of the selection
const refunds = b => !!(b.def.family && b.cons == null && (b.picks || []).some(i => { const x = S.SUPPORT[b.def.family].specs[i]; return x && x.fx && x.fx.refund; }));
const HOST_ONLY = new Set(['ai', 'speed', 'kick', 'tidy']);

// ---------- pausing a match with friends (GEP 2026-12-23) ----------
// One player asks for a pause and the other people in the match answer. At least half of them saying yes pauses the game, so in a
// 1v1 the opponent has to agree; no answer within ASK_S counts as no. Only the player who asked can end the pause, and it ends by
// itself after PAUSE_S. If that player leaves the match meanwhile, anyone still there can end it. A player alone against AIs
// has nobody to ask: the pause starts at once and has no limit, as in a solo match.
// It all sits in the battle (s.ask, s.askAt, s.paused, s.pausedBy, s.pauseLeft) and is counted in ticks, so every browser agrees
// and a snapshot carries it.
const ASK_S = 20, ASK_AGAIN = 30, PAUSE_S = 300; // seconds: to answer, before the same player may ask again after a no, the longest pause
const voters = (s, by) => (s.cmdrs || []).filter(c => !c.ai && c.id !== by); // the others at the controls right now
const people = s => (s.cmdrs || []).filter(c => !c.ai || c.away).length; // everyone who plays this match, also those who are away
const news = (s, what, by, more) => { s.events.push(Object.assign({ k: 'pause', what, by }, more)); }; // for the players' screens
// whether this player may end the pause
function canResume(s, id) { const c = s.cmdrs && s.cmdrs[s.pausedBy]; return !c || c.id === id || !!c.ai; }
function dropAsk(s, what, more) {
  const by = s.ask.by; s.ask = null;
  (s.askAt || (s.askAt = {}))[by] = s.t + ASK_AGAIN * (s.speed || 1); // (battle time: at 4x it runs four times as fast)
  news(s, what, by, more);
}
function settleAsk(s) {
  const q = s.ask; if (!q) return;
  const all = voters(s, q.by), yes = all.filter(c => q.yes.includes(c.id)).length, no = all.filter(c => q.no.includes(c.id)).length;
  if (s.cmdrs && s.cmdrs[q.by].ai) dropAsk(s, 'off'); // the player who asked has left
  else if (yes * 2 >= all.length) {
    s.ask = null; s.paused = true; s.pausedBy = q.by; s.pauseLeft = people(s) > 1 ? PAUSE_S : null;
    news(s, 'on', q.by);
  } else if (no * 2 > all.length || q.left <= 0) dropAsk(s, 'no', { yes, no, of: all.length });
}
function endPause(s, what, by) { s.paused = false; s.pauseLeft = null; news(s, what, by); }
// Once a tick on every browser, after the tick's orders and before the battle's step: the two clocks.
function pauseTick(s, dt) {
  if (s.ask) { s.ask.left -= dt / (s.speed || 1); settleAsk(s); }
  else if (s.paused && s.pauseLeft != null) { s.pauseLeft -= dt; if (s.pauseLeft <= 0) endPause(s, 'limit', s.pausedBy); }
}
// Each order returns what the sim returns: null/undefined on success, or a short reason it could not be done.
const ORDERS = {
  // [key, x, y]: on that spot of the player's land (GEP 2026-12-21: no build tiles; the sim rounds it); [key]: wherever the AI's
  // layout finds room (mines: in the lane)
  build: (s, c, a) => S.build(s, c.pl, str(a[0]), a.length >= 3 ? spotArg(a[1], a[2]) : undefined),
  // [key, [[x, y], ...]]: several at once (a row of walls dragged out): builds until Material runs out
  buildMany: (s, c, a) => {
    const pts = Array.isArray(a[1]) ? a[1].slice(0, 70).filter(Array.isArray).map(p => spotArg(p[0], p[1])) : [];
    let n = 0, err = null;
    for (const p of pts) { const e = S.build(s, c.pl, str(a[0]), p); if (e) { err = e; if (e === 'Not enough Material') break; } else n++; }
    return { n, err, of: pts.length };
  },
  upgrade: (s, c, a) => { const b = own(s, c.pl, int(a[0])); return b ? S.upgrade(s, c.pl, b) : 'That building is gone'; },
  upgradeGroup: (s, c, a) => S.upgradeGroup(s, c.pl, str(a[0])),
  // loadouts: [building ids, 0 as is | 1 second choice | 2 third choice] for every listed spawner of mine (one building, a
  // double-click group or a Shift-click selection); each building takes its own unit's loadout
  kit: (s, c, a) => {
    let err = null, n = 0;
    for (const id of (Array.isArray(a[0]) ? a[0] : [a[0]]).slice(0, 80)) { const e = S.setKit(s, c.pl, own(s, c.pl, int(id)), int(a[1])); if (e) err = e; else n++; }
    return n ? null : err || 'No building';
  },
  // defensive artillery's rounds: [building ids, 'he' | 'ap'] for every listed emplacement of mine (GEP 2026-12-24)
  shells: (s, c, a) => {
    let err = null, n = 0;
    for (const id of (Array.isArray(a[0]) ? a[0] : [a[0]]).slice(0, 80)) { const e = S.setShells(s, c.pl, own(s, c.pl, int(id)), str(a[1])); if (e) err = e; else n++; }
    return n ? null : err || 'No building';
  },
  // carriers' air wings: [ids of carrier yards or carriers of mine, 'fighter' | 'bomber' | 'heli']
  wing: (s, c, a) => {
    let err = null, n = 0;
    for (const id of (Array.isArray(a[0]) ? a[0] : [a[0]]).slice(0, 40)) {
      const i = int(id), o = own(s, c.pl, i) || s.units.find(u => u.alive && u.id === i && u.pl === c.pl) || null;
      const e = o ? S.setWing(s, c.pl, o, str(a[1])) : 'That is gone'; if (e) err = e; else n++;
    }
    return n ? null : err || 'No carrier';
  },
  spec: (s, c, a) => { const b = own(s, c.pl, int(a[0])); return b ? S.specialize(s, c.pl, b, int(a[1])) : 'That building is gone'; },
  faith: (s, c, a) => { const b = own(s, c.pl, int(a[0])); return b ? S.devote(s, c.pl, b, str(a[1])) : 'That building is gone'; }, // temple: the religion, then a tenet per Age
  war: (s, c, a) => { const b = own(s, c.pl, int(a[0])); return b ? S.adoptWar(s, c.pl, b, str(a[1])) : 'That building is gone'; }, // war council: the war doctrine, then a tactic per Age as "age:branch"
  sell: (s, c, a) => { const b = own(s, c.pl, int(a[0])); return b ? S.sell(s, c.pl, b) : 'That building is gone'; },
  // a selection of buildings at once (Shift-click or double-click): [building ids]
  // upgrade each by one level, lowest levels first, while Material lasts
  upgradeMany: (s, c, a) => {
    const list = owned(s, c.pl, a[0]).sort((x, y) => x.level - y.level);
    let n = 0;
    for (const b of list) if (!S.upgrade(s, c.pl, b)) n++;
    return { n, of: list.length };
  },
  // Age refits (GEP 2026-12-17): one building, or a selection (unit buildings first, while Material lasts), to the current Age
  refit: (s, c, a) => { const b = own(s, c.pl, int(a[0])); return b ? S.refit(s, c.pl, b) : 'That building is gone'; },
  refitMany: (s, c, a) => { const list = owned(s, c.pl, a[0]); return { n: S.refitMany(s, c.pl, list), of: list.length }; },
  // sell every one this player may sell (on a team, the ones they built); reports what each one paid back, for the view
  sellMany: (s, c, a) => {
    const P = s.players[c.pl], m0 = P.mat, got = [];
    const list = owned(s, c.pl, a[0]).sort((x, y) => refunds(x) - refunds(y));
    let err = list.length ? null : 'Those buildings are gone';
    for (const b of list) { const v = S.sellValue(s, b), e = S.sell(s, c.pl, b); if (e) err = e; else got.push([b.x, b.y, v]); }
    return { n: got.length, of: list.length, mat: P.mat - m0, got, err };
  },
  muster: (s, c, a) => S.muster(s, c.pl, Math.max(1, Math.min(10, int(a[0]))), a[1] === 'aa' ? 'aa' : 'inf'), // the HQ's unit shop: [how many, 'inf' or 'aa']
  commander: (s, c, a) => S.callCommander(s, c.pl, str(a[0])), // trains at the HQ, then takes the field
  heroCancel: (s, c, a) => S.cancelHero(s, c.pl, str(a[0])), // ['aura' or 'champion']: called off, paid back
  heroUp: (s, c, a) => S.buyHeroUp(s, c.pl, str(a[0])), // the HQ's hero upgrades
  ageUp: (s, c) => S.ageUp(s, c.pl),
  buyPerk: (s, c, a) => S.buyPerk(s, c.pl, str(a[0])), // the HQ's perk market: paid from the presser's own Material, two a base each Age
  // strike orders: [building ids, { x, y } or { auto: true }] for every listed strike building of mine (each weapon keeps its own radius).
  // A path dragged across the map (GEP 2026-12-17) sends { pts: [[x, y], ...] } instead: the n-th listed building takes the n-th spot.
  aim: (s, c, a) => {
    const o = a[1] && typeof a[1] === 'object' ? a[1] : {}, num = v => (v == null || !Number.isFinite(+v) ? null : +v);
    const pts = !o.auto && Array.isArray(o.pts) ? o.pts : null, spot = p => (Array.isArray(p) ? { x: num(p[0]), y: num(p[1]) } : {});
    const opts = o.auto ? { auto: true } : { x: num(o.x), y: num(o.y) };
    let err = null;
    (Array.isArray(a[0]) ? a[0] : [a[0]]).slice(0, 40).forEach((id, i) => { const b = own(s, c.pl, int(id)); const e = b ? S.setStrikeAim(s, c.pl, b, pts ? spot(pts[i]) : opts) : 'That building is gone'; if (e) err = e; });
    return err;
  },
  // the test room's buttons (solo, GEP 2026-12-19): clear my units off the field, raise or drop the middle wall, +Material,
  // a later Age at once (GEP 2026-12-26).
  // Anywhere but a test room they only answer that they are not there.
  testClear: (s, c) => S.testClear(s, c.pl),
  testWall: (s, c, a) => S.testWall(s, a[0] == null ? null : !!a[0]),
  testMat: (s, c, a) => S.testMat(s, c.pl, int(a[0])),
  testAge: (s, c, a) => S.testAge(s, c.pl, int(a[0])), // [Age]: both sides move up to it at once
  // [true]: ask for a pause (or agree to the one asked for: both players pressing pause pauses the game); [false]: end the pause, or
  // call off my own request
  pause: (s, c, a) => {
    const q = s.ask;
    if (s.paused) {
      if (a[0]) return null;
      if (!canResume(s, c.id)) return `Only ${s.cmdrs[s.pausedBy].name} can end the pause`;
      endPause(s, 'end', c.id); return null;
    }
    if (!a[0]) { if (q && q.by === c.id) dropAsk(s, 'off'); return null; }
    if (q) return q.by === c.id ? null : ORDERS.pauseVote(s, c, [true]);
    const wait = ((s.askAt && s.askAt[c.id]) || 0) - s.t;
    if (wait > 0) return `You can ask for a pause again in ${Math.ceil(wait / (s.speed || 1))} s`;
    s.ask = { by: c.id, yes: [], no: [], left: ASK_S };
    if (voters(s, c.id).length) news(s, 'ask', c.id);
    settleAsk(s); return null;
  },
  pauseVote: (s, c, a) => { // [yes?]: my answer to the request that is open (it can be changed while the vote runs)
    const q = s.ask; if (!q || q.by === c.id) return 'That request is over';
    q.yes = q.yes.filter(i => i !== c.id); q.no = q.no.filter(i => i !== c.id);
    (a[0] ? q.yes : q.no).push(c.id);
    settleAsk(s); return null;
  },
  // host only: before a snapshot of a big map (terrain.js, settled), game speed, and handing a seat to the AI while its player is away (and back)
  tidy: s => { if (s.map && S.Terrain) S.Terrain.tidy(s.map); return null; },
  speed: (s, c, a) => { s.speed = [1, 2, 4].includes(int(a[0])) ? int(a[0]) : 1; },
  ai: (s, c, a) => { const t = s.cmdrs && s.cmdrs[int(a[0])]; if (t) { const back = t.ai && !a[1]; t.ai = !!a[1]; t.away = !!a[1] && !!a[2]; t.next = s.t + 1; if (back) S.aiHandBack(s, t.pl); } }
};
// seat: index into s.cmdrs (online and custom matches); in a plain solo match it is the side (0 = you).
function seatOf(s, who) { return s.cmdrs ? s.cmdrs[who] || null : { id: who, side: who ? 1 : 0, pl: who ? 1 : 0, k: 0 }; }
function exec(s, who, f, a) {
  const c = seatOf(s, who);
  if (!c || !Object.prototype.hasOwnProperty.call(ORDERS, f) || !Array.isArray(a)) return 'Unknown order';
  if (s.winner || s.result) return 'The match is over';
  return ORDERS[f](s, c, a);
}

// ---------- snapshots ----------
// Every object reachable from the rule tables gets a name, so a snapshot sends { $s: 'U.archer.weapons.0' } and the receiver
// gets back the very same table object, instead of a copy.
const REG = new Map(), NAMED = Object.create(null);
function reg(o, path) {
  if (!o || typeof o !== 'object' || REG.has(o)) return;
  REG.set(o, path); NAMED[path] = o;
  for (const k of Object.keys(o)) reg(o[k], path + '.' + k);
}
[['U', S.UNITS], ['B', S.BUILDINGS], ['G', S.HQ_GUN], ['P', S.SUPPORT], ['K', S.PERKS], ['T', S.STRUCT], ['O', S.HQ_OFFER], ['M', S.MATRIX], ['A', S.AGE_AT]].forEach(([p, o]) => reg(o, p));
const SKIP = new Set(['events', 'texts', 'fx', 'rand']); // view-only, or rebuilt on arrival
// number grids (the terrain) travel as base64 of their bytes: exact, and a fraction of the size of a list of numbers
function b64(v) { const u = new Uint8Array(v.buffer, v.byteOffset, v.byteLength); let str = ''; for (let i = 0; i < u.length; i += 0x8000) str += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(str); }
function unb64(str) { const bin = atob(str), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; }
// The battle as a flat list of nodes; references between objects (a unit's target, a shell's source) stay references.
function snapshot(s) {
  const ids = new Map(), nodes = [], queue = [];
  const enc = v => {
    if (v === null || v === undefined) return null;
    const t = typeof v;
    if (t === 'number') return Number.isFinite(v) ? v : { $n: String(v) };
    if (t === 'string' || t === 'boolean') return v;
    if (t !== 'object') return undefined; // functions
    const named = REG.get(v);
    if (named != null) return { $s: named };
    let id = ids.get(v);
    if (id == null) { id = queue.length; ids.set(v, id); queue.push(v); }
    return { $r: id };
  };
  enc(s);
  // the terrain leaves out the grids the receiver can work out again (terrain.js pack / unpack)
  const map = s.map && S.Terrain && S.Terrain.pack ? S.Terrain.pack(s.map) : s.map;
  for (let i = 0; i < queue.length; i++) { // breadth first, no deep recursion
    const v = queue[i];
    let n;
    if (Array.isArray(v)) { const a = []; for (let j = 0; j < v.length; j++) { const e = enc(v[j]); a.push(e === undefined ? null : e); } n = { a }; } // by index: holes become null
    else if (ArrayBuffer.isView(v)) n = { ta: v.constructor.name, b: b64(v) }; // grids (Uint8Array etc.)
    else if (v instanceof Set) n = { s: [...v].map(enc) };
    else if (v instanceof Map) n = { m: [...v].map(([k, x]) => [enc(k), enc(x)]) };
    else { const o = {}; for (const k of Object.keys(v)) { if (i === 0 && SKIP.has(k)) continue; const x = i === 0 && k === 'map' ? map : v[k], e = enc(x); if (e !== undefined && !(e === null && x === undefined)) o[k] = e; } n = { o }; }
    nodes.push(n);
  }
  return nodes;
}
function restore(nodes) {
  const TA = { Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array };
  const objs = nodes.map(n => n.a ? [] : n.ta ? new TA[n.ta](unb64(n.b)) : n.s ? new Set() : n.m ? new Map() : S.blankRecord(n.o.kind || ('retarget' in n.o ? 'weapon' : ''))); // (units, buildings and what their weapons remember of one shape each, as the battle makes them: sim.js records)
  const dec = v => v && typeof v === 'object' ? ('$r' in v ? objs[v.$r] : '$s' in v ? NAMED[v.$s] : '$n' in v ? Number(v.$n) : v) : v;
  nodes.forEach((n, i) => {
    const o = objs[i];
    if (n.a) for (const x of n.a) o.push(dec(x));
    else if (n.s) for (const x of n.s) o.add(dec(x));
    else if (n.m) for (const [k, x] of n.m) o.set(dec(k), dec(x));
    else if (n.o) for (const k in n.o) o[k] = dec(n.o[k]);
  });
  const s = objs[0];
  if (S.useMap) S.useMap(s.mapKind); // the battlefield's size (the island map is bigger than the lane)
  s.events = []; s.texts = []; s.fx = [];
  if (s.map && S.Terrain && S.Terrain.unpack) S.Terrain.unpack(s.map);
  return S.restoreRand(s);
}

// ---------- checksums ----------
const F64 = new Float64Array(1), U32 = new Uint32Array(F64.buffer);
function hash(s) {
  let h = 2166136261 | 0;
  const mix = v => { F64[0] = v; h = Math.imul(h ^ U32[0], 16777619); h = Math.imul(h ^ U32[1], 16777619); };
  mix(s.t); mix(s.nextId); mix(s.rs); mix(s.units.length); mix(s.buildings.length); mix(s.projs.length); mix(s.mines.length);
  mix(s.paused ? 1 : 0); mix(s.pauseLeft || 0); if (s.ask) { mix(s.ask.by); mix(s.ask.left); mix(s.ask.yes.length); mix(s.ask.no.length); }
  for (const P of s.players) { mix(P.mat); mix(P.age); mix(P.research); mix(P.perks.length); }
  for (const u of s.units) { mix(u.id); mix(u.x); mix(u.y); mix(u.hp); }
  for (const b of s.buildings) { mix(b.id); mix(b.hp); mix(b.level); mix(b.cons == null ? -1 : b.cons); mix(b.up ? b.up.p : -1); } // (b.up: a level or Age refit under way)
  if (s.map) { const m = s.map; mix(m.ver); mix(m.burning ? m.burning.length : 0); for (const x of m.houses) mix(x.hp); for (const p of m.ponds) mix(p.heat || 0); for (const r of m.rocks) mix(r.dmg || 0); let w = 0; for (const t of m.trees) if (t.dmg) w += t.dmg; for (const x of m.walls) if (x.dmg) w += x.dmg; mix(w); } // destroyed ground, boiling ponds, chipped boulders, trees and walls worn down
  return h >>> 0;
}

// ---------- the wire ----------
// PeerJS turns each message into JSON and refuses one of 16300 bytes or more ("Message too big for JSON channel"). A big message
// (a snapshot) therefore travels in pieces. A piece is a slice of the message's JSON, sent as a string, so on the wire every
// quote and backslash in it doubles and a letter outside ASCII takes up to six bytes: the pieces are cut by what they weigh on
// the wire, not by their length.
const WIRE_MAX = 15000, UTF8 = new TextEncoder();
const wireSize = v => UTF8.encode(typeof v === 'string' ? v : JSON.stringify(v)).length; // bytes PeerJS would send for it
function cut(text, max) {
  const room = (max || WIRE_MAX) - 100, out = []; // 100 bytes for the piece's own wrapping ({ k, id, i, n, d })
  for (let i = 0; i < text.length;) {
    let n = Math.min(room, text.length - i), w = wireSize(JSON.stringify(text.substr(i, n)));
    while (w > room && n > 1) { n = Math.max(1, Math.min(n - 1, Math.floor(n * room / w))); w = wireSize(JSON.stringify(text.substr(i, n))); }
    out.push(text.substr(i, n)); i += n;
  }
  return out;
}

// Fingerprint of this file and the simulation: players on different versions cannot play together.
const VERSION = (() => { const src = String(lanefrontLockstep); let h = 2166136261; for (let i = 0; i < src.length; i++) h = Math.imul(h ^ src.charCodeAt(i), 16777619); return S.FINGERPRINT + '.' + (h >>> 0).toString(36) + (S.agents ? '.' + S.agents.FINGERPRINT : ''); })(); // (the Impossible opponents' plans are part of the simulation)

const api = { exec, seatOf, ORDERS, HOST_ONLY, pauseTick, voters, canResume, ASK_S, ASK_AGAIN, PAUSE_S, snapshot, restore, b64, unb64, hash, WIRE_MAX, wireSize, cut, VERSION };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Lockstep = api;
})(typeof window !== 'undefined' ? window : globalThis);
