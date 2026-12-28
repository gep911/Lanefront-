/* The Impossible opponents (GEP 2026-12-28): the nine agents of the doctrine tournament as computer players, one a war doctrine.
   Each follows a plan (agent-plans.js, made by tools/build-agents.js from tools/doctrine-arena/plans/): what army to train in each Age,
   which tactics, religion, perks and support doctrines, when to age up, and a turn(me) that reads the running battle every 2 seconds
   and changes course. The game's Expert computer runs the base under it. A plan gives only orders a person could give, pays for all of
   them, and sees only what its side sees; its one advantage is a fifth more income (EDGE). How a plan is written: tools/doctrine-arena/GUIDE.md.
   This file is the plan at work: sim.js calls think() at every turn of such a player and asks planOf() for its choices. It is part of the
   simulation (online, every browser runs it in step): no Math.random, sin, cos, pow or hypot here, and all state plain data in s. */
(function lanefrontAgents(root) {
'use strict';
function install(S, plans, print) {
const numOr = (v, d) => v == null || !Number.isFinite(+v) ? d : +v;
const clone = o => o && typeof o === 'object' ? Array.isArray(o) ? o.map(clone) : Object.fromEntries(Object.entries(o).map(([k, v]) => [k, clone(v)])) : o;
const byAge = o => Object.keys(o).length > 0 && Object.keys(o).every(k => /^[0-5]$/.test(k)); // { 4: ... } against a list by Age changes that Age only
function merge(a, b) { for (const k in b) if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object' && (!Array.isArray(a[k]) || byAge(b[k]))) merge(a[k], b[k]); else a[k] = b[k]; return a; }
const STOCK = { acts: 16, eco: 11, payback: 240, noise: 0.03, aa: 1.1, def: 1.1, prodK: 1.2, match: 1.0, plan: true };
const KNOWN = 'doctrine path warAt warFirst council faith tenets faithAt temple level ageAt mix like worth perks docK hero heroes heroUps heroVal heroGap specialists strikes strikeKey kits navy share behind list turn init note L'.split(' ');
// What a plan is told before the match: who plays, where, how long the field is and how far a weapon shoots by itself (before race, level, doctrines and perks). Always asked from the game, so a
// change of the map or of a gun does not leave a plan counting with yesterday's numbers
const rangeOf = k => { const d = S.BUILDINGS[k] || S.UNITS[k]; return d && d.weapons ? Math.max(...d.weapons.map(w => w.range || 0)) : 0; };
function context(race, foe, map, sea) { S.useMap(map); return Object.assign(told({ race, foe, map, sea })); }
const told = c => ({ race: c.race, foe: c.foe, map: c.map, sea: c.sea, wide: S.W, range: rangeOf });
// A plan at work. The book (B) lies in the battle (s.books[player]) and is plain data, so an online snapshot carries it: the plan's
// numbers as they stand now (B.p), its purse, its notes (memo) and the last minute's losses. The plan's code (turn, list) stays outside
// (CODE) and is looked up again from the book's doctrine after a snapshot.
// mod: what a plan file exports: { doctrine, plan: { ... } | ({ race, foe, map, sea, wide, range }) => ({ ... }) }
const CODE = new WeakMap(), PLANS = plans || {};
function rawPlan(mod, c) {
  const raw = typeof mod.plan === 'function' ? mod.plan(told(c)) : mod.plan || {}, bad = Object.keys(raw).filter(k => !KNOWN.includes(k));
  if (bad.length) throw new Error('unknown plan field: ' + bad.join(', '));
  return raw;
}
const codeIn = raw => ({ turn: raw.turn || null, list: typeof raw.list === 'function' ? raw.list : null });
function book(mod, ctx) {
  const raw = rawPlan(mod, ctx), p = {};
  for (const k in raw) if (typeof raw[k] !== 'function' && raw[k] !== undefined) p[k] = clone(raw[k]); // (a copy: what the plan's code changes in p must not reach back into its own tables, which a snapshot does not carry)
  p.doctrine = p.doctrine || mod.doctrine;
  p.kits = FEES.map((v, a) => Math.min(v, numOr(Array.isArray(p.kits) ? p.kits[a] : p.kits, a === 5 ? 0.15 : 0.1)));
  p.L = Object.assign({}, STOCK, p.level || {}, { plan: true, acts: Math.min(16, (p.level && p.level.acts) || 16) });
  const B = { d: mod.doctrine, p, purse: 0, last: 0, memo: {}, errs: [], orders: 0, n: 0, why: null, ring: [], ctx: { race: ctx.race, foe: ctx.foe, map: ctx.map, sea: ctx.sea } };
  CODE.set(B, codeIn(raw));
  return B;
}
function codeOf(B) {
  let c = CODE.get(B);
  if (!c) CODE.set(B, c = codeIn(rawPlan(PLANS[B.d], B.ctx)));
  return c;
}
// ---------- the Impossible opponents: a difficulty per doctrine ('imp-guns': the Artillery agent) ----------
const PRE = 'imp-', KEYS = S.DOCTRINE_KEYS.filter(d => PLANS[d]), DIFFS = KEYS.map(d => PRE + d), STAND_IN = 'lead';
const doctrineOf = diff => typeof diff === 'string' && diff.startsWith(PRE) && PLANS[diff.slice(PRE.length)] ? diff.slice(PRE.length) : null;
const nameOf = diff => { const d = doctrineOf(diff); return d ? 'Impossible - ' + styleOf(diff) : null; }; // as the menus write it
const styleOf = diff => { const d = doctrineOf(diff); return d ? S.DOCTRINES[d].name.replace(/ doctrine$/, '') : ''; };
const needsSea = diff => !!(S.DOCTRINES[doctrineOf(diff)] || {}).sea;
// The book of the player an Impossible computer plays, opened at its first turn; any other computer has none. (Called at every turn of
// the computer, because a seat's difficulty can change during a match.)
function sync(s, side, diff) {
  const d0 = doctrineOf(diff), d = d0 && S.DOCTRINES[d0].sea && !S.HAS_SEA ? STAND_IN : d0, B = s.books && s.books[side]; // (no fleet without a sea: the menus do not offer it there)
  if (B && B.pin || (B ? B.d : null) === d) return;
  if (B) close(s, side);
  if (!d) return;
  const P = s.players[side], foe = s.players.find(o => o.side !== P.side && o.base === P.base) || s.players[1 - P.side];
  if (!s.books) s.books = s.players.map(() => null);
  if (!s.lab) s.lab = meter(s);
  // (a plan knows two kinds of map: with the sea behind its base, or without)
  s.books[side] = book(PLANS[d], { race: S.raceOf(P), foe: S.raceOf(foe), map: S.HAS_SEA ? 'coast' : 'lane', sea: !!S.HAS_SEA });
  s.books[side].last = s.t < 5 ? 0 : s.t; // (its share of the income counts from the start of the match)
}
function close(s, side) { // a person takes the seat (back), or it plays at another level: its savings are the player's again
  const B = s.books && s.books[side]; if (!B || B.pin) return;
  s.players[side].mat += B.purse; s.books[side] = null;
  for (const b of s.buildings) if (b.pl === side && b.planAim) { b.planAim = false; b.aiAim = true; } // (the next at the controls starts from automatic aim)
  if (s.books.every(b => !b)) { s.books = null; s.lab = null; }
}
// Who destroyed what of whom, by kind: dealt[player][kind of attacker][kind of victim] and the same losses from the victim's side (taken)
const meter = s => ({ by: null, dealt: s.players.map(() => ({})), taken: s.players.map(() => ({})) });
const kindOf = u => { const d = u.def || {}; if (u.kind === 'building') return u.hq ? 'hq' : d.arty ? 'artyB' : 'def'; if (d.commander) return 'hero'; if (u.wing || d.bomber || d.sortie) return d.sortie && !d.bomber ? 'air' : 'strike'; return S.warGroup(d); };
const blame = (att, w) => w && w.strike ? 'strike' : (att && att.who) || (w && w.mine ? 'mine' : 'other');
const victim = t => { if (t.kind === 'unit') return t.def.commander ? 'hero' : S.warGroup(t.def); if (t.hq) return 'hq'; const d = t.def; return t.wall || d.line || d.cat === 'wall' ? 'wall' : d.cat === 'defense' ? 'def' : d.cat === 'spawner' || d.cat === 'strike' ? 'spawner' : 'eco'; };
function lost(s, t, d, pl) { // t lost d health to player pl
  const P = s.players[pl], M = s.lab; if (!(d > 0) || !P || t.side === P.side) return;
  const v = t.hq ? 4000 * d / t.maxHp : (t.kind === 'unit' ? t.cost || 0 : t.paid || (t.def && t.def.cost) || 0) * d / t.maxHp, a = M.by || 'other', k = victim(t);
  for (const T of [M.dealt[pl], M.taken[S.plOf(t)]]) { const r = T[a] || (T[a] = {}); r[k] = (r[k] || 0) + v; }
}
// Elite loadouts cost a fee for every unit sent out. The plans were trained when kills still paid Material and put up to four fifths of
// their income into fees; without that pay their halls stayed an Age behind. So all fees together stay within this share of the income.
const FEES = [0, 0, 0, 0.06, 0.1, 0.15];
const feeOf = (b, tier) => { const U = S.UNITS[b.def.unit], x = tier && U && U.kits && U.kits[tier - 1]; return x ? x.fee * S.squadOf(b) / U.cycle : 0; }; // Material a second
const feeRoom = (s, side) => { const P = s.players[side]; let v = P.income * FEES[P.age]; for (const b of s.buildings) if (b.alive && b.pl === side && b.kit) v -= feeOf(b, b.kit) * P.rate; return v; };
const EDGE = 0.2; // an Impossible opponent earns this much more than its buildings bring in, and nothing else is different for it (0: it plays by everybody's rules). Not in the tournament
const LATE = 60; // seconds of Age 5
const ECO = [0, 90, 90, 110, 150, 200]; // seconds, by Age
const ecoFirst = (s, side, X, B) => !(X.P.age === 4 && s.t - B.ageAt < 120) && !(X.P.research && B.sv > 0) && S.aiParts.aiSaving(s, side, X, X.P.mat + ECO[X.P.age] * X.P.income); // a level or a refit of a Material building (or the treasury) that pays back within that time (not from what the plan put aside to turn its halls over, and not in the first two minutes of Age 4: that Age opens for an agent first, and the army that uses the lead can break the enemy's base)
const ROLE = { // the shopping list's words for a building of the current Age, whatever the race calls it
  foot: d => grp(d) === 'foot', mob: d => grp(d) === 'mob', guns: d => grp(d) === 'guns', air: d => grp(d) === 'air', fighter: d => grp(d) === 'air' && S.UNITS[d.unit].weapons.some(w => w.type === 'aa'), bomber: d => grp(d) === 'air' && !S.UNITS[d.unit].weapons.some(w => w.type === 'aa'),
  heal: d => d.special === 'heal', aura: d => d.special === 'aura', mage: d => d.special === 'mage',
  arty: d => d.cat === 'defense' && d.arty && !d.sea, def: d => d.cat === 'defense' && d.weapons && !d.arty && !d.sea && !d.fort && !d.shield && !d.abm && !d.ram && !d.weapons.some(w => w.type === 'aa' && w.airOnly), fort: d => d.fort, aa: d => d.cat === 'defense' && !d.sea && !d.shield && !d.abm && !d.ram && d.weapons && d.weapons.some(w => w.type === 'aa'),
  veil: d => d.shield, abm: d => d.abm, ram: d => d.ram, strike: d => d.cat === 'strike', wall: d => d.cat === 'wall' && !d.line, supply: d => d.cat === 'econ' && d.supply, income: d => d.cat === 'econ' && d.income && !d.sea, spy: d => d.spy || d.sat,
  any: d => d.cat === 'spawner' && d.unit && !d.special && !d.sea
};
const grp = d => d.cat === 'spawner' && d.unit && !d.special && !d.sea ? S.warGroup(S.UNITS[d.unit]) : '';
function think(s, side, X) {
  const B = s.books[side], F0 = codeOf(B), p = B.p, P = X.P, A = S.aiParts, oy = P.base * S.BASE_DY, dt = s.t - B.last; B.last = s.t; B.n = 0; sample(s, side, B);
  // The last Age, once its halls are turned over: nothing is left to save for and the output of the halls decides, so Expert's auction
  // prices everything by itself again (it finds twice the output a second for the same Material) and the plan's own list gets little
  if (B.age !== P.age) { B.age = P.age; B.ageAt = s.t; }
  const late = P.age === 5 && s.t - B.ageAt > LATE; if (late && !B.late) { B.late = 1; p.worth = null; }
  if (EDGE && !B.pin && P.income > 0) P.mat += P.income * EDGE * dt;
  let view = null, foeV = null;
  const mine = () => s.buildings.filter(b => b.alive && b.pl === side && !b.hq);
  const own = id => s.buildings.find(b => b.id === id && b.alive && b.pl === side && !b.hq) || null;
  const rel = x => P.side ? S.W - x : x;
  const role = r => typeof r === 'function' ? r : ROLE[r] || (S.BUILDINGS[r] ? (d => d.key === r || d === S.BUILDINGS[r]) : S.SUPPORT[r] ? (d => d.family === r) : (() => { throw new Error('unknown role or building: ' + r); })());
  const did = e => { B.why = e || null; if (!e) { B.n++; B.orders++; view = null; } return !e; };
  const open = () => { if (B.n >= 16) { B.why = '16 orders a turn'; return false; } return true; };
  const refresh = () => { X.me = A.aiMine(s, side, X.hq); };
  const pick = r => { // the best building of a role in this Age, race and against this enemy
    if (S.BUILDINGS[r]) return S.offered(P, S.BUILDINGS[r]) ? r : null;
    if (['foot', 'mob', 'guns', 'air', 'fighter', 'bomber', 'any'].includes(r)) { refresh(); return A.aiPickSpawner(s, side, Object.assign({}, X, { only: 1 }), (U, d) => ROLE[r](d)); }
    if (r === 'def') return A.aiPickDef(s, side, X, X.F.ground.length ? X.F.ground : X.F.str) && keyBy(d => ROLE.def(d));
    return keyBy(role(r));
  };
  const keyBy = f => { let best = null, bv = -1; for (const k in S.BUILDINGS) { const d = S.BUILDINGS[k]; if (d.age !== P.age && !d.anyAge) continue; if (!S.offered(P, d) || !f(d)) continue; let v = 1; if (d.cat === 'defense' && d.weapons && !d.arty) v = S.counterScore(defU(d), X.F.ground.length && !d.weapons.some(w => w.type === 'aa') ? X.F.ground : X.F.air) + 1e-6; if (v > bv) { bv = v; best = k; } } return best; };
  const defU = d => ({ weapons: d.weapons, hp: d.hp || S.STRUCT[d.age].hp, cls: 'str', armor: d.armor || S.STRUCT[d.age].armor, age: d.age, cost: d.cost });
  const supplyOk = key => P.demand + (X.me.drawPend || 0) + (S.BUILDINGS[key].draw || 0) <= P.supply + (X.me.supPend || 0) + 1;
  const buildK = (key, at) => { // supply first, as Expert does
    if (!open() || !key || !S.BUILDINGS[key]) { B.why = B.why || 'nothing to build'; return false; }
    if (!supplyOk(key) && (S.BUILDINGS[key].draw || 0) > 0) { if (X.me.supPend) { B.why = 'waiting for supply'; return false; } const sk = keyBy(ROLE.supply); const e = S.build(s, side, sk); did(e); refresh(); B.why = e || 'supply first'; return false; }
    const e = S.build(s, side, key, at ? { x: rel(at.x), y: at.y + oy } : undefined); const ok = did(e); if (ok) refresh(); return ok;
  };
  // ---- standing orders of the plan: levels of the war council and the temple, heroes kept in the field
  const hot = X.m.nearNow > 0 && X.m.nearNow > (X.me.home + X.me.def) * 0.9;
  const lvTo = (b, L) => { if (!b || b.cons != null || b.up || L == null) return; const cap = S.levelCap(b);
    if (b.level >= L) return; if (b.level >= cap || b.age < P.age && L > cap) { const c = S.refitCost(s, b); if (c != null && b.age < P.age && P.mat >= c) did(S.refit(s, side, b)); return; }
    const c = S.upgradeCost(b); if (c != null && P.mat >= c) did(S.upgrade(s, side, b)); };
  if (!hot) { lvTo(S.warBld(s, side, true), at(P, p.council)); lvTo(S.faithBld(s, side, true), at(P, p.temple)); }
  // Material buildings first: what pays itself back soon is bought before anything the plan wants. The plans were trained when kills paid;
  // left alone they earn half of what Expert does by Age 5
  if (!hot && X.me.inc >= 4) for (let n = 0; n < 4 && ecoFirst(s, side, X, B); n++) { B.orders++; refresh(); }
  const hk = at(P, p.heroes);
  if (hk && !hot && X.me.inc >= Math.min(8, p.L.eco - 1)) for (const kind of Array.isArray(hk) ? hk : [hk]) {
    if (S.heroOf(s, side, kind) || S.heroTraining(s, side, kind)) { B['h' + kind] = s.t; continue; }
    if (s.t - (B['h' + kind] || -1e9) < (p.heroGap || 0)) continue;
    const k = S.heroOffer(s, side)[kind]; if (k && P.mat >= S.commanderCost(s, side, k)) { did(S.callCommander(s, side, k)); s.ai.cmd[side] = P.age; }
  }
  // ---- the plan's shopping list, paid from its own share of the income (list(age) in order; what it can't pay for yet it saves for)
  const list = F0.list || p.list;
  if (list) {
    const foeAge = X.F.age, sh = (late ? 0.3 : 1) * at(P, p.share == null ? [0, 0, 0.1, 0.2, 0.3, 0.3] : p.share) || 0, k = foeAge > P.age ? (p.behind == null ? 0.2 : p.behind) : 1, v = hot ? 0 : Math.min(P.mat, Math.max(0, P.income) * sh * k * dt);
    P.mat -= v; B.purse += v;
    if (hot && B.purse > 0) { P.mat += B.purse; B.purse = 0; }
    let n = 0, done = false;
    const pay = fn => { const o = P.mat; P.mat = B.purse; let e; try { e = fn(); } finally { B.purse = P.mat; P.mat = o; } return did(e); };
    while (n++ < 6 && B.purse > 0 && B.n < 16) { const r = shop(s, side, X, B, typeof list === 'function' ? list(P.age, facade()) : list, pay, { mine, pick, role, refresh, supplyOk, keyBy }); if (r === 'done') { done = true; break; } if (!r) break; }
    if (done && B.purse > 0) { P.mat += B.purse; B.purse = 0; }
  }
  for (let v = feeRoom(s, side), n = 0; v < 0 && n < 40; n++) { // over the limit (dearer units, a lost income): the dearest go out as they are again
    let q = null; for (const b of s.buildings) if (b.alive && b.pl === side && b.kit && (!q || feeOf(b, b.kit) > feeOf(q, q.kit))) q = b;
    if (!q || S.setKit(s, side, q, 0)) break; v = feeRoom(s, side);
  }
  // ---- the plan's own code
  let save = 0;
  function blds() {
    if (view) return view;
    return view = mine().map(b => { const d = b.def, U = d.unit ? S.UNITS[d.unit] : null; return { id: b.id, key: b.key, cat: d.line ? 'line' : d.cat, unit: d.cat === 'spawner' || d.cat === 'strike' ? d.unit || null : null, group: d.cat === 'spawner' && U && !d.special ? S.warGroup(U) : null, special: d.special || null, family: d.family || null, war: !!d.war, faith: !!d.faith, income: d.income || 0, supply: d.supply || 0, arty: !!d.arty, aa: !!(d.weapons && d.weapons.some(w => w.type === 'aa')), veil: !!d.shield, abm: !!d.abm, ram: !!d.ram, fort: !!d.fort, wall: !!b.wall, sea: !!d.sea, strike: d.cat === 'strike',
      age: b.age, level: b.level, cap: S.levelCap(b), hp: b.hp / b.maxHp, ready: b.cons == null, busy: !!b.up, paid: b.paid, kit: b.kit || 0, shells: b.shells || 'he', picks: b.picks ? b.picks.slice() : [], x: rel(b.x), y: b.y - oy, up: b.cons == null ? S.upgradeCost(b) : null, refit: b.cons == null && b.age < P.age ? S.refitCost(s, b) : null, prod: A.prodOf(b) }; });
  }
  function facade() {
    const m = {
      t: s.t, age: P.age, race: S.raceOf(P), foeRace: B.ctx.foe, map: B.ctx.map, sea: B.ctx.sea, wide: S.W, range: rangeOf, side: P.side, income: P.income, supply: P.supply, demand: P.demand, researching: P.research > 0, memo: B.memo, near: X.m.nearNow, stall: X.m.stall, hot,
      get mat() { return P.mat; }, get hq() { return X.hq.hp / X.hq.maxHp; }, get why() { return B.why; }, get purse() { return B.purse; },
      get units() { return S.armyOf(s, side); }, cap: A.unitCap(s, side),
      get prod() { const o = { total: 0 }; for (const b of blds()) if (b.prod) { o.total += b.prod; o[b.group || 'sup'] = (o[b.group || 'sup'] || 0) + b.prod; } return o; }, // army value a second its buildings turn out, by kind
      get army() { const o = { total: 0 }; for (const u of s.units) if (u.alive && u.pl === side && !u.def.scout && !u.def.fish) { const g = u.def.commander ? 'hero' : S.warGroup(u.def), v = u.cost * u.hp / u.maxHp; o[g] = (o[g] || 0) + v; o.total += v; } return o; },
      get fight() { return fight(s, side, B); }, // the last minute of battle: value destroyed and lost, and by which kind of unit
      get front() { return front(s, side); }, // how far the fighting line stands from your own edge: 0 your side, 0.5 the middle, 1 theirs
      get foe() { if (foeV) return foeV; const F = X.F, o = { age: F.age, comp: Object.assign({}, F.comp), ground: F.groundV, air: F.airV, arty: F.artyV, aa: F.aaV, aaUnits: F.aaU, def: F.defV, prod: F.prod, kinds: {} };
        for (const k in F.comp) { const U = S.UNITS[k]; if (U) { const g = S.warGroup(U); o.kinds[g] = (o.kinds[g] || 0) + F.comp[k]; } }
        o.blds = [...s.seen[P.side].values()].filter(b => b.def).map(b => ({ key: b.key || null, name: b.def.name, cat: b.hq ? 'hq' : b.def.cat, unit: b.def.unit || null, age: b.age, level: b.level || 1, arty: !!b.def.arty, veil: !!b.def.shield, abm: !!b.def.abm, ram: !!b.def.ram, x: rel(b.x), y: b.y - oy })); return foeV = o; },
      blds: f => { const l = blds(); return f == null ? l.slice() : l.filter(typeof f === 'function' ? f : b => { const d = S.BUILDINGS[b.key]; return role(f)(d) || b.key === f; }); },
      count: f => m.blds(f).length,
      offers: r => Object.keys(S.BUILDINGS).filter(k => S.offered(P, S.BUILDINGS[k]) && (r == null || role(r)(S.BUILDINGS[k]))).map(k => ({ key: k, name: S.BUILDINGS[k].name, unit: S.BUILDINGS[k].unit || null, cost: S.priceOf(P, S.BUILDINGS[k]), draw: S.BUILDINGS[k].draw || 0 })),
      pick, cost: k => S.BUILDINGS[k] ? S.priceOf(P, S.BUILDINGS[k]) : Infinity, can: k => S.canBuild(s, side, k),
      build: (r, xy) => { B.why = null; const k = pick(r); if (!k) { B.why = 'nothing of that kind'; return false; } return buildK(k, xy); },
      upgrade: id => open() && did(own(id) ? S.upgrade(s, side, own(id)) : 'gone'), refit: id => open() && did(own(id) ? S.refit(s, side, own(id)) : 'gone'), sell: id => open() && did(own(id) ? S.sell(s, side, own(id)) : 'gone'),
      doctrine: (fam, i) => { if (!open()) return false; const b = mine().find(x => x.def.family === fam); return did(b ? S.specialize(s, side, b, i) : 'no ' + fam); },
      docs: fam => { const b = mine().find(x => x.def.family === fam); return b ? { id: b.id, picks: b.picks.slice(), offer: S.specsOf(b).filter(i => !b.picks.includes(i)), cost: S.specCost(b), room: S.docRoom(s, b) } : null; },
      perk: k => open() && did(S.buyPerk(s, side, k)), perkPrice: k => S.perkPrice(s, side, k), slots: () => S.perkSlots(s, side), perks: P.perks.slice(),
      hero: kind => { if (!open()) return false; const k = S.heroOffer(s, side)[kind]; const ok = did(k ? S.callCommander(s, side, k) : 'no such hero'); if (ok) s.ai.cmd[side] = P.age; return ok; }, heroCost: kind => { const k = S.heroOffer(s, side)[kind]; return k ? S.commanderCost(s, side, k) : Infinity; },
      heroes: () => S.HERO_KINDS.filter(k => S.heroOf(s, side, k)).map(k => { const h = S.heroOf(s, side, k); return { kind: k, hp: h.hp / h.maxHp, x: rel(h.x), y: h.y - oy }; }), training: () => S.HERO_KINDS.filter(k => S.heroTraining(s, side, k)),
      heroUp: k => open() && did(S.buyHeroUp(s, side, k)), heroUpPrice: k => S.heroUpPrice(s, side, k), canHeroUp: k => S.canHeroUp(s, side, k),
      recruit: (n, kind) => open() && did(S.muster(s, side, Math.max(1, Math.min(10, n | 0)), kind === 'aa' ? 'aa' : 'inf')), recruitCost: kind => S.musterCost(s, side, kind),
      kit: (id, tier) => { const b = own(id); if (b && tier > (b.kit || 0) && (feeOf(b, tier) - feeOf(b, b.kit)) * P.rate > feeRoom(s, side)) { B.why = 'fees'; return false; } return open() && did(b ? S.setKit(s, side, b, tier | 0) : 'gone'); }, kits: id => { const b = own(id), U = b && S.UNITS[b.def.unit]; return U && U.kits ? U.kits.map((x, i) => ({ tier: i + 1, name: x.name, fee: x.fee })) : []; },
      shells: (id, kind) => open() && did(own(id) ? S.setShells(s, side, own(id), kind) : 'gone'), wing: (id, kind) => { const b = own(id); return open() && did(b ? S.setWing(s, side, b, kind) : 'gone'); },
      aim: (id, q) => { const b = own(id); if (!b || !open()) return false; b.planAim = !!q; return did(S.setStrikeAim(s, side, b, q ? { x: rel(q.x), y: q.y + oy } : { auto: true })); },
      ageUp: () => open() && did(S.ageUp(s, side)), ageCost: () => S.ageUpCost(s, side),
      save: v => { save = Math.max(0, v); }, skip: () => { X.skip = true; }, tune: o => { if (late && o.worth) { o = Object.assign({}, o); delete o.worth; } merge(p, o); if (o.level) Object.assign(p.L, o.level, { plan: true }); }, plan: p,
      log: x => { if (B.logs && B.logs.length < 60) B.logs.push(Math.round(s.t) + 's ' + String(x).slice(0, 160)); }
    };
    return m;
  }
  if (B.pin) arena(s, B, facade, X); // the tournament's extras (tools/doctrine-arena)
  if (F0.turn && B.errs.length < 3) try { F0.turn(facade()); } catch (e) { B.errs.push(Math.round(s.t) + 's ' + String(e.stack || e).split('\n').slice(0, 3).join(' | ')); }
  const sv = B.sv = Math.min(save, Math.max(0, P.mat)); if (sv > 0) P.mat -= sv;
  return sv;
}
const at = (P, v) => Array.isArray(v) ? v[P.age] : v;
// What anyone watching the battle sees: the last minute's losses on both sides by who dealt them (sampled every think)
function sample(s, side, B) {
  const q = B.ring || (B.ring = []);
  if (q.length && s.t - q[q.length - 1].t < 9.5) return;
  const by = d => { const o = {}; for (const a in d) { let v = 0; for (const k in d[a]) v += d[a][k]; o[a] = v; } return o; }, vic = d => { const o = {}; for (const a in d) for (const k in d[a]) o[k] = (o[k] || 0) + d[a][k]; return o; };
  q.push({ t: s.t, me: by(s.lab.dealt[side]), foe: by(s.lab.taken[side]), lost: vic(s.lab.taken[side]), won: vic(s.lab.dealt[side]) }); if (q.length > 8) q.shift();
}
function fight(s, side, B) {
  const q = B.ring || []; if (q.length < 2) return { secs: 0, destroyed: 0, lost: 0, ratio: 1, byFoe: {}, byMe: {}, lostKinds: {}, killedKinds: {} };
  const b = q[q.length - 1], a = q.find(x => b.t - x.t <= 62) || q[0], d = (x, y) => { const o = {}; for (const k in x) { const v = Math.round(x[k] - (y[k] || 0)); if (v > 0) o[k] = v; } return o; }, sum = o => Object.values(o).reduce((x, y) => x + y, 0);
  const byMe = d(b.me, a.me), byFoe = d(b.foe, a.foe), w = sum(byMe), l = sum(byFoe);
  return { secs: Math.round(b.t - a.t), destroyed: w, lost: l, ratio: +((w + 50) / (l + 50)).toFixed(2), byFoe, byMe, lostKinds: d(b.lost, a.lost), killedKinds: d(b.won, a.won) };
}
function front(s, side) { // where the two armies meet: between the forward tenth of each
  const xs = [[], []], tm = s.players[side].side; for (const u of s.units) if (u.alive && !u.fly && !u.sea && !u.def.scout && !u.def.support) xs[u.side === tm ? 0 : 1].push(tm ? S.W - u.x : u.x);
  const q = (a, f) => a.length ? a.sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(f * a.length))] : null, m = q(xs[0], 0.9), f = q(xs[1], 0.1);
  return +(((m == null ? 0 : m) + (f == null ? S.W : f)) / 2 / S.W).toFixed(2);
}
// One purchase from the list. true: bought; false: saving for the first thing it lacks; 'done': nothing left to want
function shop(s, side, X, B, list, pay, H) {
  const P = X.P;
  for (const it of list || []) {
    if (!it) continue;
    const mine = H.mine(), [op, a, b] = it;
    if (op === 'b') { // ['b', role or key, how many]: older ones count and are brought up to the Age first
      const f = H.role(a), have = mine.filter(x => f(x.def)); // (counts every Age's building of the role)
      if (have.length >= b) { const old = have.find(x => x.cons == null && !x.up && x.age < P.age && S.refitCost(s, x) != null); if (!old) continue; if (B.purse < S.refitCost(s, old)) return false; if (pay(() => S.refit(s, side, old))) return true; continue; }
      const key = H.pick(a); if (!key) continue; const d = S.BUILDINGS[key];
      if (!H.supplyOk(key) && (d.draw || 0) > 0) { if (X.me.supPend) return false; const sk = H.keyBy(ROLE.supply); if (B.purse < S.priceOf(P, S.BUILDINGS[sk])) return false; const ok = pay(() => S.build(s, side, sk)); H.refresh(); if (ok) return true; continue; }
      if (B.purse < S.priceOf(P, d)) { if (S.canBuild(s, side, key) && S.canBuild(s, side, key) !== 'Not enough Material') continue; return false; }
      if (pay(() => S.build(s, side, key))) { H.refresh(); return true; } continue;
    }
    if (op === 'lv') { // ['lv', role, key or test of a building, level]
      const f = typeof a === 'function' ? x => a(x.def, x) : (g => x => g(x.def))(H.role(a)); let best = null;
      for (const x of mine) if (x.cons == null && !x.up && x.level < Math.min(b, S.levelCap(x)) && f(x) && (!best || x.level < best.level || (x.level === best.level && x.id < best.id))) best = x;
      if (!best) continue; const c = S.upgradeCost(best); if (c == null) continue; if (B.purse < c) return false; if (pay(() => S.upgrade(s, side, best))) return true; continue;
    }
    if (op === 'doc') { // ['doc', family, [doctrines in order]]
      const x = mine.find(o => o.def.family === a);
      if (!x) { const k = H.keyBy(d => d.family === a); if (!k) continue; if (B.purse < S.priceOf(P, S.BUILDINGS[k])) return false; if (pay(() => S.build(s, side, k))) return true; continue; }
      if (x.cons != null || x.up) continue;
      const i = b.find(j => !x.picks.includes(j) && S.specsOf(x).includes(j));
      if (i == null || !S.docRoom(s, x)) { if (x.age < P.age && b.some(j => !x.picks.includes(j))) { const c = S.refitCost(s, x); if (c == null) continue; if (B.purse < c) return false; if (pay(() => S.refit(s, side, x))) return true; } continue; }
      if (B.purse < S.specCost(x)) return false; if (pay(() => S.specialize(s, side, x, i))) return true; continue;
    }
    if (op === 'perk') { if (!S.perkSlots(s, side)) continue; const o = P.mat; P.mat = B.purse; const k = a.find(q => { const e = S.canBuyPerk(s, side, q); return !e || e === 'Not enough Material'; }), e = k && S.canBuyPerk(s, side, k); P.mat = o; if (!k) continue; if (e) return false; if (pay(() => S.buyPerk(s, side, k))) return true; continue; }
    if (op === 'hero') { const k = S.heroOffer(s, side)[a]; if (!k || S.heroOf(s, side, a) || S.heroTraining(s, side, a)) continue; if (B.purse < S.commanderCost(s, side, k)) return false; if (pay(() => S.callCommander(s, side, k))) { s.ai.cmd[side] = P.age; return true; } continue; }
    if (op === 'heroUp') { // ['heroUp', [upgrades in order] or nothing: the cheapest]
      const o = P.mat; P.mat = 1e12; let ks = S.HERO_UP_KEYS.filter(k => !S.canHeroUp(s, side, k)); P.mat = o; if (a) ks = a.filter(k => ks.includes(k)); else ks.sort((x, y) => S.heroUpPrice(s, side, x) - S.heroUpPrice(s, side, y));
      if (!ks.length) continue; if (B.purse < S.heroUpPrice(s, side, ks[0])) return false; if (pay(() => S.buyHeroUp(s, side, ks[0]))) return true; continue; }
    if (op === 'recruit') { const n = a || 5, c = S.musterCost(s, side) * n; if (S.armyOf(s, side) > S.unitCap(s, side) - n - 5) continue; if (B.purse < c) return false; if (pay(() => S.muster(s, side, n))) return true; continue; }
    if (op === 'council' || op === 'temple') { const x = op === 'council' ? S.warBld(s, side, true) : S.faithBld(s, side, true); if (!x || x.up || x.level >= a) continue; if (x.level >= S.levelCap(x)) { if (x.age >= P.age) continue; const c = S.refitCost(s, x); if (c == null) continue; if (B.purse < c) return false; if (pay(() => S.refit(s, side, x))) return true; continue; } const c = S.upgradeCost(x); if (c == null) continue; if (B.purse < c) return false; if (pay(() => S.upgrade(s, side, x))) return true; continue; }
    throw new Error('unknown list order: ' + op);
  }
  return 'done';
}
// The tournament's extras: orders of a what-if match (play.js --at) and of somebody at the controls (live.js)
function arena(s, B, facade, X) {
  if (B.at) while (B.at.length && s.t >= B.at[0].t) (B.live || (B.live = [])).push(B.at.shift().f);
  if (B.live && B.live.length) for (const f of B.live.splice(0)) try { const r = f(facade()); B.said = (B.said || []).concat([[Math.round(s.t), r === undefined ? 'ok' : r]]); } catch (e) { B.said = (B.said || []).concat([[Math.round(s.t), 'ERROR ' + String(e.message || e)]]); }
  if (B.at && B.said) { for (const x of B.said) B.logs.push(x[0] + 's what-if orders: ' + (typeof x[1] === 'string' ? x[1] : JSON.stringify(x[1]))); B.said = null; }
  if (B.state) { const f = B.state; B.state = null; f(facade(), X); }
}
return { think, sync, close, blame, lost, kindOf, victim, meter, book, context, ROLE, STOCK, KNOWN, KEYS, DIFFS, doctrineOf, nameOf, styleOf, needsSea, EDGE, FINGERPRINT: print };
}
// Online, everybody must run the same agents: their fingerprint is part of the game's version (lockstep.js)
const print = P => { const src = String(lanefrontAgents) + String(P && P.source); let h = 2166136261; for (let i = 0; i < src.length; i++) h = Math.imul(h ^ src.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };
if (typeof module !== 'undefined' && module.exports) module.exports = S => { const P = require('./agent-plans.js'); return install(S, P.load(S), print(P)); };
else { const P = root.LanefrontPlans; root.Sim.agents = install(root.Sim, P.load(root.Sim), print(P)); }
})(typeof window !== 'undefined' ? window : globalThis);
