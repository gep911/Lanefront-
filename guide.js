// New player guide (GEP 2026-12-17): "guide them to build eco buildings first, but not fall off building unit buildings and etc,
// warn them if they have inefficient energy and etc, it should not be too intrusive and should be able to be turned off and on
// at any moment".
// Guide.tips() reads the battle as one player's side knows it (fog included: only what that side sees or remembers of the enemy)
// and returns advice, most urgent first. ui.js shows the top few in a small panel at the top left; the Guide button or the I
// key turn it on and off. It only reads: no orders, nothing stored in the game, so online games stay in step.
// Its yardsticks come from the computer opponent's own plan (sim.js aiAct): Material buildings first, a stream of units worth
// about the side's income, supply ahead of demand, then the Age-up. tools/guide-check.js plays good and bad build orders
// against it.
(function (root) {
'use strict';
// About when a steady player starts saving for the next Age. The Ages cost three times more since GEP 2026-12-21 (6,000 /
// 15,000 / 30,000 / 50,000), so saving takes a minute or more: the Normal AI may Age up from these times (its AGE_AT) and
// reaches Age 2 at ~360 s, Age 3 at ~690 s and Age 4 at ~1,090 s (tools/ai-check.js AI-vs-AI; it was ~300 / 610 / 900 s).
const AGE_DUE = [0, 300, 600, 900, 1200];
// How long "Got it" hides a tip, in seconds of battle time: warnings come back sooner.
const SNOOZE = { warn: 60, tip: 150, good: 90 };
const round = (v, k) => Math.round(v / k) * k;
const num = v => Math.round(v).toLocaleString('en-US');
const plural = (n, a) => n === 1 ? a : /[^aeiou]y$/.test(a) ? a.slice(0, -1) + 'ies' : /(s|x|sh|ch)$/.test(a) ? a + 'es' : a + 's'; // Quarry -> Quarries
const an = n => (/^[aeiou]/i.test(n) ? 'an ' : 'a ') + n, An = n => an(n).replace(/^a/, 'A'); // an Archer tower, a Village
const dur = v => v < 90 ? `${Math.max(5, round(v, 5))} s` : `${Math.round(v / 60)} min`;
const aaW = d => !!(d && d.weapons && d.weapons.some(w => w.type === 'aa')); // only anti-air hits aircraft (PR 20)

// S: window.Sim; g: the game; pl: my player (my base); k: my seat on it (always 0 since every player has their own base); mem: the panel's memory
// between calls ({ was: Set of tips shown last time, for hysteresis; snooze: { id: battle time it may show again } }).
// A tip: { id, pri (higher first), lvl ('warn' | 'tip' | 'good'), title, text, act? }. act: { build: key } (start placing it,
// in its build bar tab), { open: building id } (open its panel), { tab: category } (show that tab), { market: true } (open the
// HQ's perk market).
function tips(S, g, pl, k, mem) {
  // pl: my player. On the lane that is my side; on the island and in the valleys each side has two or three, each with its own base and Material
  const side = g.players[pl] ? g.players[pl].side : pl, own = o => (o.pl != null ? o.pl : o.side) === pl;
  mem = mem || {};
  const was = mem.was || new Set(), out = [];
  const add = (id, pri, lvl, title, text, act, hold) => out.push({ id, pri, lvl, title, text, act: act || null, hold: hold || 0 });
  const P = g.players[pl], age = P.age, t = g.t, B = S.BUILDINGS, U = S.UNITS, foe = 1 - side;
  const hq = g.buildings.find(b => b.alive && b.hq && own(b));
  if (!hq || g.mode !== 'match') return out;
  const mat = P.mat, myInc = P.income;
  const pow = age <= 2 ? 'Manpower' : 'Energy';
  const supK = 1 + S.perkSum(P, 'supply') + (P.mods.supply || 0), incK = 1 + S.perkSum(P, 'income') + (P.mods.income || 0);
  const mine = g.buildings.filter(b => b.alive && own(b) && !b.hq);
  const ofAge = (cat, f) => Object.keys(B).filter(x => B[x].cat === cat && B[x].age === age && (!S.raceOk || S.raceOk(P, B[x])) && (!f || f(B[x]))); // the player's race's own and the shared ones
  const cheapest = list => list.sort((a, b) => B[a].cost - B[b].cost)[0] || null;
  const name = key => B[key].name;

  // ---- what my side has ----
  let pendSup = 0, pendDraw = 0, prod = 0, spawners = 0;
  const prodOf = b => { const d = b.def, u = d.unit && U[d.unit]; return u && !u.support && d.cat === 'spawner' ? u.cost * S.squadOf(b) / u.cycle * Math.pow(0.6, age - b.age) : 0; };
  for (const b of mine) {
    if (b.cons != null) { pendSup += (b.def.supply || 0) * supK; pendDraw += b.def.draw || 0; } // rising: its supply and its draw are on the way
    const p = prodOf(b); if (p) { prod += p; spawners++; }
  }
  const incB = mine.filter(b => b.def.income), cap = S.incomeCap ? S.incomeCap(P) : S.MAX_INCOME;
  const incKey = ofAge('econ', d => d.income)[0], supKey = ofAge('econ', d => d.supply)[0];
  const units = S.armyOf(g, pl, k), armyCap = S.unitCap(g, pl, k), atCap = units >= armyCap * 0.95; // my own units against my own cap (every player has one)
  const spawnKey = cheapest(ofAge('spawner', d => !d.special && d.unit && !U[d.unit].support && !U[d.unit].fly));
  const supply = P.supply, spare = supply + pendSup - P.demand - pendDraw;
  const oneSup = supKey ? B[supKey].supply * supK : 8;
  // room left on my land for another building (no build tiles since 2026-12-21): with none, upgrades are the only way to grow
  const free = S.roomFor ? S.roomFor(g, pl, 1) : 1;

  // ---- what my side knows of the enemy: in sight now, or remembered (fog ghosts keep the Age a building had when last seen) ----
  const memo = g.seen && g.seen[side];
  const known = b => !g.fog || S.visible(g, side, b) ? b : memo && memo.get(b.id);
  let foeProd = 0, foeAge = 0;
  const foeStrikes = [];
  for (const b of g.buildings) {
    if (!b.alive || b.side !== foe) continue;
    const o = known(b), d = o && o.def; if (!o) continue;
    if (b.hq) { foeAge = o.age; continue; }
    if (!d) continue;
    if (d.cat === 'strike') foeStrikes.push(d);
    const u = d.unit && U[d.unit];
    if (u && d.cat === 'spawner' && !u.support && !u.scout) foeProd += u.cost * (d.count || 1) * (1 + 0.25 * ((o.level || 1) - 1)) / u.cycle;
  }
  const seenFoes = g.units.filter(u => u.alive && u.side === foe && (!g.fog || S.visible(g, side, u)));
  // with several bases a side every army parts evenly between those that stand: at mine comes the enemy team's total by their number
  const share = g.players.length > 2 ? 1 / Math.max(1, S.teamOf(g, side).filter(Q => S.hqOf(g, Q.id)).length) : 1; foeProd *= share;

  // ---- Energy / Manpower: short now, short once the buildings going up are finished, almost used up, or far more than needed ----
  // when a supply building was last added (the surplus tip is for building too many, not for a surplus left by lost spawners)
  const supN = mine.filter(b => b.def.supply).length;
  if (mem.supN == null || supN > mem.supN || t < (mem.supT || 0)) mem.supT = mem.supN == null ? -1e9 : t;
  mem.supN = supN;
  if (supKey) {
    // a full base grows its supply by upgrades (+50% of a building's supply per level), or by bringing an older one to the Age
    const supB = mine.filter(b => b.def.supply && b.cons == null).map(b => ({ b, c: S.refitKey(g, b) ? S.refitCost(g, b) : S.upgradeCost(b) })).filter(x => x.c != null).sort((a, b) => a.c - b.c)[0];
    const up = !free && supB, fix = up ? `Your base is full: upgrade ${an(supB.b.def.name)} (${num(supB.c)}) for more.` : `Build ${an(name(supKey))} (+${num(oneSup)})`;
    const act = up ? { open: supB.b.id } : { build: supKey };
    if (P.demand > supply + pendSup + 0.01)
      add('power', 95, 'warn', `Short of ${pow}: units train at ${Math.round(P.ratio * 100)}% speed`,
        `Your buildings need ${num(P.demand)} ${pow} and you have ${num(supply)}. ${up ? fix : fix + ' to get back to full speed.'}`, act);
    else if (P.demand + pendDraw > supply + pendSup + 0.01)
      add('powerSoon', 84, 'warn', `Not enough ${pow} for what you are building`,
        `Once finished, your buildings will need ${num(P.demand + pendDraw)} and you have ${num(supply + pendSup)}. ${up ? fix : fix + ' so nothing slows down.'}`, act);
    else if (spawners && t > 20 && spare < (was.has('powerLow') ? 3 : 2))
      add('powerLow', 50, 'tip', `${pow} almost used up (${num(Math.max(0, spare))} spare)`,
        `Every building except walls draws some: unit buildings 2 to 12, defenses 2 to 14, Material, support and intel buildings 1 to 5. ${up ? fix : fix + ' before your next one.'}`, act);
    else if (supN && t - mem.supT < (was.has('powerWaste') ? 75 : 60) && (spawners || t > 90) && spare >= Math.max(oneSup + 6, 0.5 * (P.demand + pendDraw)) - (was.has('powerWaste') ? 2 : 0)) // big bases keep some headroom
      add('powerWaste', 33, 'tip', `${num(spare)} ${pow} unused`,
        `That is more than your buildings need. No more ${plural(2, name(supKey))} until you add unit buildings: put the Material into ${incB.length < cap && incKey ? plural(2, name(incKey)) : 'units'} instead.`,
        incB.length < cap && incKey ? { build: incKey } : spawnKey ? { build: spawnKey } : null);
  }

  // ---- economy first: Material buildings up to the limit ----
  if (incKey && incB.length < cap) {
    const gain = B[incKey].income * incK, pb = Math.round(B[incKey].cost / gain);
    if (age === 1 && incB.length < 3 && t < 240)
      add('eco', 74, 'tip', incB.length ? `More ${plural(2, name(incKey))} first (${incB.length} of ${cap})` : `Start with ${plural(2, name(incKey))}`,
        `Each adds +${+gain.toFixed(1)} Material/s and pays for itself in about ${dur(pb)}. Build two or three, a unit building, then up to ${cap}.`, { build: incKey });
    else
      add('eco', 52, 'tip', `Material buildings: ${incB.length} of ${cap}`,
        `${An(name(incKey))} adds +${+gain.toFixed(1)} Material/s and pays for itself in about ${dur(pb)}. They are your best buy until you have ${cap}.`, { build: incKey });
  }

  // ---- buildings of an older Age (they stay in their Age until upgraded, PR 40) ----
  const old = mine.filter(b => b.cons == null && b.age < age && S.refitKey(g, b));
  const oldSp = old.filter(b => prodOf(b) > 0).sort((a, b) => S.refitCost(g, a) - S.refitCost(g, b));
  if (oldSp.length) {
    const lo = Math.min(...oldSp.map(b => b.age)), c = S.refitCost(g, oldSp[0]);
    add('refit', 63, 'tip', `${oldSp.length} unit ${plural(oldSp.length, 'building')} still in Age ${lo}`,
      `${oldSp.length === 1 ? 'It sends' : 'They send'} older, weaker units. Press Upgrade in the menu on the left (from ${num(c)}): a click takes one to Age ${age}, a double-click all of its kind. Or point at one and press C.`, { open: oldSp[0].id });
  }
  // ---- but keep the army coming: a stream of units worth about the income (units march as they spawn, so a thin stream is
  // eaten piece by piece), and never far below what the enemy spawners it has spotted turn out ----
  const ramp = age === 1 ? Math.min(40, Math.max(0, t - 40) * 0.3) : 15 + 15 * age;
  const need = Math.max(ramp, t > 120 || age > 1 ? 0.8 * P.income : 0, 0.7 * foeProd);
  if (!spawners && t > 35 && spawnKey)
    add('army0', 86, 'warn', 'No unit buildings yet',
      `Nothing holds your lane. Build a unit building: ${an(name(spawnKey))} (${num(B[spawnKey].cost)}) is the cheapest. Units march out on their own.`, { build: spawnKey });
  else if (spawners && !atCap && need > 0) {
    const r = prod / need, foeN = foeProd > P.income * 0.8 ? ` The enemy's unit buildings you have seen ${share < 1 ? 'send your base' : 'make'} about ${num(foeProd)}/s.` : '';
    const what = `Your unit buildings train ${num(prod)} Material worth of units a second; aim for about ${num(need)}.${foeN}`;
    const fix = oldSp.length ? ` Upgrade your older unit buildings to Age ${age}, or build new ones.` : ' Build another unit building.';
    if (r < (was.has('army') ? 0.65 : 0.55)) add('army', 80, 'warn', 'Your army is falling behind', what + fix, oldSp.length ? { open: oldSp[0].id } : { tab: 'spawner' });
    else if (r < (was.has('armyLow') ? 0.9 : 0.8)) add('armyLow', 54, 'tip', 'Keep adding unit buildings', what, { tab: 'spawner' });
  }
  if (atCap) add('cap', 40, 'tip', `Army at the unit limit (${units}/${armyCap})`,
    'More unit buildings add nothing now. Upgrade your strongest ones, bring older ones to your Age, or advance an Age for stronger units.');

  // ---- the Age-up: ready, due, or the enemy is already ahead ----
  if (age < S.MAX_AGE && !P.research) {
    const cost = S.ageUpCost(g, pl), have = mat;
    if (have >= cost)
      add('age', 66, 'good', `Age ${age + 1} is ready (${num(cost)} Material)`,
        `Click your HQ and advance. Newer units hit older ones 15% harder and take 20% less damage from them; afterwards upgrade your buildings to the new Age one by one.`, { open: hq.id });
    else if (foeAge > age)
      add('behind', 82, 'warn', `The enemy is in Age ${foeAge}, you are in Age ${age}`,
        `For each Age, their units hit yours 15% harder and take 20% less from them. Save for Age ${age + 1}: ${num(have)} of ${num(cost)} Material.`, { open: hq.id });
    else if (t > AGE_DUE[age])
      add('ageDue', 44, 'tip', `Time to save for Age ${age + 1}`,
        `It costs ${num(cost)} and you have ${num(have)}: about ${dur((cost - have) / Math.max(1, myInc))} of income. Spend a little less until then.`, { open: hq.id });
  }

  // ---- Material doing nothing in the bank (not while saving for the Age-up, which the tips above cover) ----
  // saving: from a minute before the Age is due, or as long before as the price takes at this income (up to two minutes)
  const ahead = age < S.MAX_AGE ? Math.min(120, Math.max(60, (S.ageUpCost(g, pl) - mat) / Math.max(1, myInc))) : 0;
  const lim = Math.max(600, 45 * myInc) * (was.has('idle') ? 0.8 : 1), saving = age < S.MAX_AGE && !P.research && (t > AGE_DUE[age] - ahead || foeAge > age);
  // with every Material building up and an Age still ahead, a full bank is most likely the next Age's price: a tip, no warning
  const banking = incB.length >= cap && age < S.MAX_AGE && !P.research, much = mat > lim * 3 && !banking;
  if (mat > lim && !saving && !out.some(x => x.id === 'age')) {
    const ecoB = incB.filter(b => b.cons == null && b.age === age && S.upgradeCost(b) != null).sort((a, b) => S.upgradeCost(a) - S.upgradeCost(b))[0];
    const why = incB.length < cap && incKey && free ? [`build ${plural(2, name(incKey))} (${incB.length} of ${cap})`, { build: incKey }]
      : !atCap && prod < need * 1.2 && free ? ['add unit buildings', { tab: 'spawner' }]
      : ecoB ? [`upgrade your ${plural(2, ecoB.def.name)}`, { open: ecoB.id }] : ['upgrade your best unit buildings', null];
    const ageNote = age < S.MAX_AGE && !P.research ? ` Or keep it for Age ${age + 1} (${num(S.ageUpCost(g, pl))}).` : '';
    add('idle', much ? 72 : 58, much ? 'warn' : 'tip', `${num(round(mat, 50))} Material unspent`,
      `Material in the bank does nothing. Spend it: ${why[0]}.${ageNote}`, why[1]);
  }

  const oldInc = old.filter(b => b.def.income).map(b => { const c = S.refitCost(g, b), gain = (B[S.refitKey(g, b)].income - b.def.income) * (1 + 0.5 * (b.level - 1)) * incK; return { b, c, pb: gain > 0 ? c / gain : 1e9 }; })
    .filter(x => x.pb < 150).sort((a, b) => a.pb - b.pb);
  if (oldInc.length) add('refitEco', 38, 'tip', `${oldInc.length} Material ${plural(oldInc.length, 'building')} still in an older Age`,
    `Upgrading one to Age ${age} costs ${num(oldInc[0].c)} and pays for itself in about ${dur(oldInc[0].pb)}.`, { open: oldInc[0].b.id });

  // ---- all Material buildings built: their upgrades, and the treasury ----
  if (incB.length >= cap) {
    let best = null, bpb = 150;
    for (const b of incB) { if (b.cons != null || b.age < age) continue; const c = S.upgradeCost(b); if (c == null) continue; const pb = c / (b.def.income * 0.5 * incK); if (pb < bpb) { bpb = pb; best = b; } }
    if (best) add('ecoUp', 46, 'tip', 'Upgrade your Material buildings',
      `All ${cap} are built. A level adds +${+(best.def.income * 0.5 * incK).toFixed(1)} Material/s for ${num(S.upgradeCost(best))} and pays for itself in about ${dur(bpb)}.`, { open: best.id });
  }
  const tKey = ofAge('support', d => d.family === 'treasury')[0];
  if (tKey && incB.length >= 4 && !mine.some(b => b.def.family === 'treasury')) {
    const gain = (P.income - (P.mods.trade || 0) * (S.AGE_K ? S.AGE_K[age] : age) - (P.seaInc || 0) * (P.mods.fish || 0)) / incK * 0.1;
    if (gain > 0 && B[tKey].cost / gain < 120) add('treasury', 36, 'tip', `${An(name(tKey))} pays off now`,
      `+10% Material income: about +${+gain.toFixed(1)}/s for ${num(B[tKey].cost)} (pays for itself in ${dur(B[tKey].cost / gain)}).`, { build: tKey });
  }

  // ---- threats: enemies in the base with no defenses, aircraft with no anti-air, strike buildings with no counter ----
  const nearHq = u => Math.abs(u.x - hq.x) < S.BASE_R + 160 && Math.abs(u.y - hq.y) < 380; // (from the HQ: as before the room behind the base; my own base's rows, not my ally's on the 2v2 island)
  const nearV = seenFoes.filter(u => nearHq(u) && !u.def.scout && !u.def.support && !aaW(u.def)).reduce((a, u) => a + u.cost, 0);
  const homeV = g.units.filter(u => u.alive && own(u) && nearHq(u) && !u.def.scout && !u.def.support).reduce((a, u) => a + u.cost, 0);
  const guns = mine.filter(b => b.def.cat === 'defense' && b.def.weapons && !aaW(b.def) && !b.def.sea); // (a sea defense only fires on ships)
  const gunKey = cheapest(ofAge('defense', d => d.weapons && !aaW(d) && !d.abm && !d.shield && !d.sea));
  if (nearV > 150 * age && nearV > homeV * 1.2 && !guns.length && gunKey)
    add('raid', 78, 'warn', 'Enemies in your base',
      `Your army is out in the lane. Defenses guard the base: ${an(name(gunKey))} (${num(B[gunKey].cost)}) shoots whatever comes close.`, { build: gunKey }, 10);
  const myAA = mine.some(b => aaW(b.def) || (b.def.unit && aaW(U[b.def.unit])));
  const aaKey = cheapest(ofAge('defense', d => aaW(d))), fKey = cheapest(ofAge('spawner', d => d.unit && aaW(U[d.unit])));
  if (!myAA && seenFoes.some(u => u.fly && !u.def.scout && !aaW(u.def)))
    add('air', 88, 'warn', 'Enemy aircraft: only anti-air hits them',
      aaKey ? `Rifles, guns and cannons cannot. Build ${an(name(aaKey))} (Defenses)${fKey ? ` or ${an(name(fKey))} (Units)` : ''}.` : `Nothing in Age ${age} can hit them: advance to Age 2 for anti-air.`,
      aaKey ? { build: aaKey } : { open: hq.id }, 10);
  // enemy artillery outranges every defense: from Age 4 a building shoots its shells down (GEP 2026-12-24)
  const ramKey = ofAge('defense', d => d.ram)[0], foeArty = share * seenFoes.filter(u => u.def.weapons[0] && S.shellOf(u.def.weapons[0])).reduce((a, u) => a + u.cost, 0);
  if (ramKey && foeArty > 0.7 * B[ramKey].cost && !mine.some(b => b.def.ram))
    add('arty', 74, 'warn', 'Enemy artillery in range of your base',
      `It fires from farther than your defenses reach. ${An(name(ramKey))} (${num(B[ramKey].cost)}) stops many of its shells in the air.`, { build: ramKey }, 10);
  const kinds = new Set(foeStrikes.map(d => d.strike ? d.strike.kind : 'bombers'));
  for (const kind of kinds) {
    const [has, ctr, what] = kind === 'icbm' ? [mine.some(b => b.def.abm), ofAge('defense', d => d.abm)[0], 'ICBM silo']
      : kind === 'orbital' || kind === 'plasma' ? [mine.some(b => b.def.shield && !b.hq), ofAge('defense', d => d.shield)[0], kind === 'plasma' ? 'Vesper plasma cannon' : 'orbital lance array'] // the Age 5 HQ's own veil only covers the HQ
      : [myAA, aaKey || fKey, 'bomber wing'];
    if (has) continue;
    add('strike-' + kind, 76, 'warn', `Enemy ${what} scouted`,
      ctr ? `It strikes your base from afar. ${An(name(ctr))} counters it.` : `It strikes your base from afar; its counter comes in a later Age.`, ctr ? { build: ctr } : null, 10);
  }

  if (!free) add('full', 42, 'tip', 'Your base is full',
    'There is no room left on your land up to the build line (in front of it stand walls only). Grow by upgrades now: levels, and older buildings to your Age. Selling a weak building frees its ground.');

  // ---- seeing the enemy, and support buildings once the army is going ----
  const scouted = g.buildings.some(b => b.hq && b.alive && b.side === foe && known(b)); // (with several enemy bases: one of them)
  const scoutKey = cheapest(ofAge('intel', d => d.unit));
  if (t > 120 && !scouted && !mine.some(b => b.def.cat === 'intel') && scoutKey)
    add('scout', 30, 'tip', 'You have not seen the enemy base',
      `${An(name(scoutKey))} (${num(B[scoutKey].cost)}) reveals what the enemy builds, so you can pick the right counters.`, { build: scoutKey });
  const armK = ofAge('support', d => d.family === 'armory')[0];
  if (armK && spawners >= 4 && !mine.some(b => b.def.family === 'armory' || b.def.family === 'drill'))
    add('support', 28, 'tip', 'Make every unit better',
      `With ${spawners} unit buildings, ${an(name(armK))} (+10% damage for all units) pays off. The Support tab has more.`, { build: armK });
  // the ships' support building (GEP 2026-12-21), once a fleet is going: two sea buildings that put out fighting ships
  const navK = S.HAS_SEA && ofAge('support', d => d.family === 'navy')[0], fleetB = mine.filter(b => b.def.sea && b.def.unit && !b.def.fishing).length;
  if (navK && fleetB >= 2 && !mine.some(b => b.def.family === 'navy'))
    add('navy', 27, 'tip', 'Make your ships better',
      `With ${fleetB} sea buildings putting out ships, ${an(name(navK))} (+10% damage for ships and submarines) pays off: its doctrines also mend hulls, speed up the yards, the fishing and the carriers.`, { build: navK });

  // the War council (GEP 2026-12-23): build it once an army is going, then never leave a choice open that can be paid for
  const warK = ofAge('support', d => d.war)[0], warB = mine.find(b => b.def.war), warO = warB && !(warB.cons != null) && S.warOffer(g, pl, warB);
  if (warO && mat >= warO.cost) add('warPick', 47, 'tip', warO.kind === 'pick' ? 'Choose your war doctrine' : `A new tactic for your ${S.DOCTRINES[warB.war.key].name}`,
    warO.kind === 'pick' ? `Your ${name(warB.key)} does nothing until you choose one (${num(warO.cost)}). Take the one for the units you build most.`
      : `Age ${warO.age} opened one in each branch: take one of the ${warO.list.length === 2 ? 'two' : 'three'} (${num(warO.cost)}). A second one in the same branch makes that branch stronger.`, { open: warB.id });
  if (warK && !warB && spawners >= 3)
    add('war', 29, 'tip', 'Give your army a war doctrine',
      `${An(name(warK))} (${num(B[warK].cost)}) lets you choose one: infantry, artillery, tanks, air, supply and more. Every Age then opens a deeper tactic.`, { build: warK });

  // ---- perks: the HQ's perk market opens two more each Age; a slot left open is kept, but perks cost more in each Age ----
  const slots = S.perkSlots ? S.perkSlots(g, pl) : 0;
  if (slots > 0) {
    const shop = S.PERK_KEYS.filter(x => { const e = S.canBuyPerk(g, pl, x); return !e || e === 'Not enough Material'; }).map(x => ({ k: x, c: S.perkPrice(g, pl, x) }));
    const lo = shop.length ? Math.min(...shop.map(o => o.c)) : Infinity, free = shop.find(o => o.c <= 0);
    if (free && age === 1) add('perkFree', 68, 'tip', `Free perk: ${S.PERKS[free.k].name}`,
      `${S.PERKS[free.k].name} at your HQ's perk market gives ${num(S.PERKS[free.k].plunder * S.AGE_K[age])} Material now. You can buy ${slots} ${plural(slots, 'perk')} now.`, { market: true });
    else if (P.research > 0 && mat >= lo) add('perkLast', 64, 'warn', `${slots} ${plural(slots, 'perk')} left to buy in Age ${age}`,
      `Age ${age + 1} comes in ${Math.ceil(P.research)} s, and perks cost ${+(S.PERK_AGE_K[age + 1] / S.PERK_AGE_K[age]).toFixed(1)} times as much there. A slot you leave open is kept. The perk market is in your HQ.`, { market: true });
    else if (mat >= lo && t > 30) add('perks', 48, 'tip', `${slots} ${plural(slots, 'perk')} to buy`,
      `Perks last the whole match: more health or damage for every unit, more income, stronger defenses. Buy them at your HQ's perk market, from ${num(lo)} Material.`, { market: true });
  }

  // ---- tips about what is in sight (enemies in the base, aircraft, strikes) stay a few seconds after it moves out of view, so
  // the panel does not flicker; the rest go as soon as they are dealt with. Snoozed tips ("Got it") stay hidden for a while. ----
  const last = mem.last || (mem.last = {});
  for (const x of out) if (x.hold) last[x.id] = { tip: x, t };
  for (const id in last) { if (t - last[id].t > last[id].tip.hold || t < last[id].t) delete last[id]; else if (!out.some(x => x.id === id)) out.push(last[id].tip); }
  mem.was = new Set(out.map(x => x.id));
  const sn = mem.snooze || {};
  return out.filter(x => !(sn[x.id] > t)).sort((a, b) => b.pri - a.pri);
}

// Everything a finished support building of mine still has to give, whether I can pay for it now or not: [{ k, text, cost }].
function offers(S, g, pl, b) {
  const d = b.def, out = [], add = (k, text, cost) => { if (cost != null) out.push({ k, text, cost }); }, aging = b.up && b.up.k === 'age'; // (moving to a new Age: its doctrines wait until it is there)
  const n = d.family && !aging ? S.docRoom(g, b) : 0; if (n) add('doc', `${n} ${plural(n, 'doctrine')}`, S.specCost(b));
  const f = d.faith && S.faithOffer(g, pl), w = d.war && S.warOffer(g, pl, b);
  if (f) add('faith', f.kind === 'pick' ? 'choose a religion' : `choose an Age ${f.age} tenet`, f.cost);
  if (w) add('war', w.kind === 'pick' ? 'choose a war doctrine' : `choose an Age ${w.age} tactic`, w.cost);
  const to = S.refitKey(g, b); if (to) add('age', `Age ${S.BUILDINGS[to].age} upgrade`, S.refitCost(g, b));
  add('level', `level ${b.level + 1}`, S.upgradeCost(b));
  return out;
}
// The support buildings with something left to choose (GEP 2026-12-27: a panel that "will only show the support buildings that you
// have the option of getting new upgrades"): doctrines, a religion or tenet, a war doctrine or tactic, the next level. The move
// to my Age is left to the Upgrade to Age N menu. Returns [{ b, items: [text...], costs: [the price of each] }], the choices before the level.
function choices(S, g, pl) {
  const out = []; if (!g.players[pl] || g.mode !== 'match') return out;
  for (const b of g.buildings) {
    if (!b.alive || b.hq || b.cons != null || b.def.cat !== 'support' || (b.pl != null ? b.pl : b.side) !== pl) continue;
    const l = offers(S, g, pl, b).filter(x => x.k !== 'age'); if (l.length) out.push({ b, items: l.map(x => x.text), costs: l.map(x => x.cost) });
  }
  return out;
}

// What my buildings offer me right now (GEP 2026-12-24: "buildings who have available options for the player, for example support
// buildings or the HQ, will have a small ! over it to draw the attention, the guide will also tell them what buildings need
// attention"). One entry per building of mine with a choice I can pay for: my HQ (an Age-up, perks, upgrades for a hero I have),
// and finished support buildings (doctrines, a religion or tenet, a war doctrine or tactic, the refit to my Age, the next level).
// Unit buildings, defenses and Material buildings are left out: they can nearly always gain a level, and a mark over the whole
// base would say nothing. Returns [{ id, hq, name, items: ['2 perks', ...], pick }], the HQ first, then the oldest building first;
// pick: one of them is a choice only its own panel offers, not just the next level or Age.
function needs(S, g, pl) {
  const P = g.players[pl], out = [];
  if (!P || g.mode !== 'match') return out;
  const mat = P.mat, can = c => c != null && mat >= c;
  for (const b of g.buildings) {
    if (!b.alive || b.cons != null || (b.pl != null ? b.pl : b.side) !== pl) continue;
    const items = []; let pick = false;
    if (b.hq) {
      if (P.age < S.MAX_AGE && !P.research && can(S.ageUpCost(g, pl))) items.push(`Age ${P.age + 1} ready`);
      const slots = S.perkSlots(g, pl), n = slots ? Math.min(slots, S.PERK_KEYS.filter(k => !S.canBuyPerk(g, pl, k)).length) : 0;
      if (n) items.push(`${n} ${plural(n, 'perk')}`);
      if (S.HERO_UP_KEYS.some(k => { const h = S.HERO_UPS[k].hero; return (S.heroOf(g, pl, h) || S.heroTraining(g, pl, h)) && !S.canHeroUp(g, pl, k); })) items.push('hero upgrades');
      pick = items.some(t => !/^Age/.test(t));
    } else if (b.def.cat === 'support') {
      for (const x of offers(S, g, pl, b)) if (can(x.cost)) { items.push(x.text); if (x.k !== 'age' && x.k !== 'level') pick = true; }
    }
    if (items.length) out.push({ id: b.id, hq: !!b.hq, name: b.hq ? 'Your HQ' : b.def.name, items, pick });
  }
  return out.sort((a, b) => b.hq - a.hq || a.id - b.id);
}

root.Guide = { tips, needs, choices, AGE_DUE, SNOOZE };
if (typeof module !== 'undefined' && module.exports) module.exports = root.Guide;
})(typeof window !== 'undefined' ? window : globalThis);
