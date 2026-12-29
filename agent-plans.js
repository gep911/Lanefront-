/* MADE BY tools/build-agents.js FROM tools/doctrine-arena/plans/: change a plan there, then run it again.
   The plans of the Impossible opponents, one a war doctrine (agents.js puts them to work). */
(function lanefrontPlans(root) {
'use strict';
const PLANS = {
// ---------- foot ----------
foot: function (module, Math) {
// INFANTRY, round 3: SHIELD AND SPEAR. At the 300-unit limit a soldier holds the same place as a tank, and a tank is worth four of them (Age 4: 1000 v 260, Age 5: 2400 v 560): an army of soldiers alone
// stood at 54k when the enemy had 167k (results/r2-4). So from Age 3 on tanks are the shield in front and the soldiers behind them are the spear: anti-tank teams only (they out-damage a tank per place for a
// quarter of its price), dug in under the doctrine's Hold the line, which gives them reach (Interlocking fire), fire rate (Trench discipline) and half the damage taken. Before Age 3 the army is foot and
// fills the unit limit first (minute 5); that lead goes into riders' halls, which are tank halls the second Age 3 opens. The clock (halls stand before the Age, all turned over in its first seconds,
// the next Age before anything else) comes from the logistics doctrine's plan, the fastest of the league (supply-13: Ages 264/387/500/645).
const HAWKS = new Set('balloon skiff fighter recon jet cherub orc_vulturerider orc_crowcaller orc_vulture orc_scoutvulture orc_rocketkite orc_emberkite elf_glider elf_owlcaller elf_swift elf_owlscout elf_aetherswift elf_starswift dwf_thunderkite dwf_ironballoon dwf_kite dwf_spotterkite dwf_ironhawk dwf_runehawk'.split(' '));
module.exports = { doctrine: 'foot', plan: ({ race, foe, map, sea }) => {
  const DX = map === 'coast' ? 240 : 0; // the base stands 240 further in on the coast
  const K = { // at: the spear by Age, with the Age 1-2 halls that turn into it; mg: what mows soldiers in Age 3; mob: the shield; n5: the walker (twice a tank's health); like: Ages 1-2
    human: { at: [0, 'xbow', 'cannonyard', 'atsection', 'atgmpost', 'reliquary'], mg: [0, 'pikeyard', 'pikehall', 'mgschool', 'firebase', 'chapter'], mob: [0, 'stables', 'cavyard', 'depot', 'armorworks', 'ossuaryworks'], n5: 'sepulchrevault', t5: 2, fk: ['flakgarage', 'addepot', 'hosannachancel'],
      air: ['bomberfield', 'helipad', 'eyrie'], like: { pikeyard: 1.6, xbow: 1.6, barracks: 1.1, range: 0.4, pikehall: 1.2, cannonyard: 1.4 } },
    orc: { at: [0, 'hookspearcamp', 'pikehookcamp', 'chargespearpit', 'breachspearpit', 'bloodlancepit'], mg: [0, 'bloodpit', 'brutepit', 'shockpit', 'steelhidepit', 'bloodforgepit'], mob: [0, 'tuskbackpens', 'goretuskpens', 'mammothpens', 'steelhidepens', 'behemothpens'], n5: 'ironmawpit', t5: 0, fk: ['scrapflakyard', 'rocketflakyard', 'emberflakforge'],
      air: ['carrionroost', 'roceyrie', 'bloodroceyrie'], like: { hookspearcamp: 1.4, bloodpit: 1.4, brutepit: 1.4, javelinyard: 0.7, howlingden: 0.6 } },
    elf: { at: [0, 'marksmanglade', 'ballistagrove', 'sunlanceglade', 'lanceglade', 'starlanceglade'], mg: [0, 'thornguardhall', 'glaivehall', 'shardglade', 'shardstormglade', 'starsongglade'], mob: [0, 'elkpaddock', 'moonpaddock', 'skimmeryard', 'lumenskimmeryard', 'starskimmeryard'], n5: 'stridergrove', t5: 2, fk: ['aetherbowglade', 'skylanceglade', 'sentinelspire'],
      air: ['hawkeyrie', 'dragonflyglade', 'mothglade'], like: { thornguardhall: 1.6, greenbowrange: 1.2, marksmanglade: 1.1, twinbladecourt: 0.8, ballistagrove: 1.6, repeaterrange: 1.4 } },
    dwarf: { at: [0, 'boltworks', 'bombardfoundry', 'gunfoundry', 'railfoundry', 'corefoundry'], mg: [0, 'shieldwallhall', 'halberdhall', 'crankworks', 'autogunworks', 'gatlingforge'], mob: [0, 'rampens', 'ramstables', 'crawlerworks', 'boreworks', 'landshipworks'], n5: 'walkerforge', t5: 2, fk: ['steamflakworks', 'deepflakworks', 'coreflakforge'],
      air: ['zeppelindock', 'rotorpad', 'runebargedock'], like: { shieldwallhall: 1.5, boltworks: 1.3, axehall: 0.9, arbalestworks: 1.1, handgunhall: 1.2 } }
  }[race];
  // from Age 4 on only the spear is worth a place among the soldiers: halls of the others are not built
  const LIKE = Object.assign({}, K.like); for (const k of 'mechinf fireteam breacher warden litany templar orc_serumhowler orc_rocketgang orc_steelbrute orc_bloodhowler orc_furnacegunner orc_bloodbrute elf_lumenrifle elf_shardstorm elf_lumenblade elf_starbow elf_starsong elf_starblade dwf_railrifle dwf_autogun dwf_drillbreacher dwf_corerifleman dwf_runegatling dwf_forgeknight'.split(' ')) LIKE[k] = 0.2;
  for (const k of [K.at[4], K.at[5]]) LIKE[k] = 2.5;
  const gunny = race === 'dwarf', G = { human: [0, 0, 0, 'mortarpit', 'rocketbat', 'foundry'], orc: [0, 0, 0, 'lobberpit', 'rhinopens', 'bombardforge'], elf: [0, 0, 0, 'stargrove', 'mirrorgrove', 'starcallergrove'], dwarf: [0, 0, 'volleyworks', 'howitzerworks', 'railhowitzerworks', 'driverforge'] }[race];
  const base = [0, { foot: 0.76, mob: 0.24 }, { foot: 0.62, mob: 0.32, guns: 0.06 }, { foot: 0.32, mob: 0.54, guns: 0.14 }, { foot: 0.16, mob: 0.66, guns: 0.18 }, { foot: 0.22, mob: 0.6, guns: 0.18 }];
  if (gunny) for (const a of [3, 4, 5]) { base[a].guns += 0.06; base[a].mob -= 0.06; }
  const PUSH = 130; // seconds of Age 4 in which everything goes into the army: it opens there first, and that lead breaks a base (Age 5 at once gave it away)
  const TANKS = [0, 0, 6, 9, 13, race === 'elf' ? 18 : 15], SPEARS = [0, 0, 0, 3, 3, 6], GUNS = gunny ? [0, 0, 1, 3, 5, 9] : [0, 0, 0, 2, 3, 6], KEEP = [0, 0, 0, 9, 7, 7];
  return {
    path: { 2: 0, 3: 0, 4: 0, 5: 0 }, council: [0, 2, 4, 6, 8, 10], temple: [0, 1, 2, 3, 5, 8],
    faith: 'blood', tenets: { 2: 0, 3: 1, 4: 0, 5: K.t5 }, faithAt: 236, warAt: 236, ageAt: [0, 130, 270, 400, 640],
    perks: ['plunder', 'economy', 'academy', 'foot', 'mounted', 'edge', 'volley', 'sight', 'drill', 'medics', 'plate'],
    mix: base, like: LIKE, level: { aa: 0.5, def: 0.9 },
    share: [0, 0.05, 0.12, 0.15, 0.25, 0.35],
    list: a => a === 1 ? [['doc', 'treasury', [0, 3]]]
      : a === 2 ? [['doc', 'treasury', [0, 3, 2]], ['doc', 'armory', [13, 6]], ['doc', 'drill', [3, 2]]]
      : a === 3 ? [['doc', 'treasury', [0, 3, 2]], ['doc', 'armory', [13, 14, 6, 8]], ['doc', 'drill', [3, 2, 14]], ['doc', 'treasury', [0, 3, 2, 13]], ['lv', 'mob', 2]]
      : [['doc', 'treasury', [9, 13]], ['doc', 'armory', a > 4 ? [11, 14, 12, 13, 8, 6] : [14, 13, 8, 6]], ['doc', 'drill', [3, 2, 14, 11]], ['lv', K.at[a], a - 1], ['lv', 'mob', a - 1], ['doc', 'armory', [2, 3, 0]], ['doc', 'drill', [8, 1, 12]], ['lv', K.at[a], a], ['lv', 'mob', a + 1], ['lv', 'guns', a], ['doc', 'treasury', [11]], ['lv', 'mob', a + 3]],
    kits: [0, 0, 0, 0, 0.3, 0.8], strikes: [0, 0, 0, 0, 0, 0],
    hero: 'aura', heroes: [0, null, ['aura'], ['aura'], ['aura'], ['aura', 'champion']], heroGap: 25, heroUps: [0, 1, 1, 3, 5, 6], heroVal: { a_dmg: 16, a_rof: 13, a_dr: 13, a_regen: 9, a_radius: 9 },
    turn(me) {
      const m = me.memo, F = me.fight, t = me.t, a = me.age, p = me.plan;
      if (a !== m.age) { m.age = a; m.at = t; m.rt = 0; m.done = 0; }
      if (me.researching && !m.rt) { m.rt = t; if (a === 1) me.tune({ faithAt: 0, warAt: 0 }); } // temple and council while Age 2 is on its way: they cost it no time then
      const isTank = b => K.mob.includes(b.key) || b.key === K.n5, isSpear = b => K.at.includes(b.key), tanks = me.blds(isTank), spears = me.blds(isSpear), wave = tanks.concat(spears);
      const safe = !me.hot && me.front > 0.25 && me.hq > 0.5;
      // ---- 1. opening: the counting house and its +20% income right after the first six quarries
      if (a === 1 && t > 12 && !m.tre) {
        const d = me.docs('treasury');
        if (!d) { if (me.count('income') >= 6) { if (me.mat >= 200) me.build('treasury'); else me.save(me.mat); } }
        else if (!d.picks.includes(0)) { const b = me.blds('treasury')[0]; if (b && b.ready && !me.doctrine('treasury', 0)) me.save(Math.min(me.mat, d.cost)); }
        else m.tre = 1;
      }
      // ---- 2. foot fills the unit limit first: then riders' halls instead of more soldiers' halls (they become tank halls the second Age 3 opens), an old soldiers' hall makes way for each
      if (a === 2 && !me.hot && me.near === 0 && t > m.at + 20 && t >= (m.rd || 0) && me.units > me.cap * 0.9 && tanks.length < TANKS[2]) {
        m.rd = t + 4; const f = me.blds(b => b.cat === 'spawner' && b.group === 'foot' && !b.special && !isSpear(b) && b.ready && !b.busy).sort((x, y) => x.prod - y.prod);
        if (me.mat < me.cost(K.mob[2]) && f.length > 7 && (m.gone || 0) < 3 && me.sell(f[0].id)) m.gone = (m.gone || 0) + 1;
        if (me.build(K.mob[2]) && tanks.length + 1 === TANKS[2]) me.log(TANKS[2] + ' riders\' halls for Age 3, ' + (m.gone || 0) + ' soldiers\' halls sold for them');
      }
      // ---- 3. the wave: the moment an Age opens every tank hall and every spear hall is refitted, before anything else is bought
      if (a >= 3 && !m.done) {
        const old = wave.filter(b => b.age < a), idle = old.filter(b => b.ready && !b.busy && b.refit != null).sort((x, y) => x.refit - y.refit);
        for (const b of idle) if (me.mat >= b.refit) me.refit(b.id); else break;
        const left = old.filter(b => !b.busy).length;
        if (!left || t - m.at > 45) { m.done = 1; me.log('Age ' + a + ': ' + tanks.length + ' tank halls and ' + spears.length + ' spear halls, ' + left + ' left to turn after ' + Math.round(t - m.at) + ' s'); }
        else if (!me.hot) me.save(me.mat);
      }
      // ---- 4. the next Age before anything else while the line holds
      const went = a === 3 ? m.done : a === 4 ? m.done && t - m.at > PUSH : false;
      let saving = false;
      if (went && !me.researching) {
        if (safe && t - m.at < 330) { if (me.mat >= me.ageCost()) { if (me.ageUp()) me.log('Age ' + (a + 1) + ' ordered: income ' + Math.round(me.income) + ', front ' + me.front); } else { me.save(a === 3 ? me.mat : me.mat * 0.75); saving = true; } }
        else if (!m.un || m.un !== a) { m.un = a; me.log('not safe (front ' + me.front + '): the army before the next Age'); }
      }
      if (a === 4 && me.researching && !m.champ) { m.champ = 1; p.heroes[4] = ['aura', 'champion']; }
      // perks at once: a fifth more health and damage for soldiers, a quarter for tanks
      if (a >= 3 && m.done && me.slots() > 0 && t > (m.pk || 0) && !me.hot) { m.pk = t + 4; const k = p.perks.find(k => !me.perks.includes(k)); if (k && me.mat >= me.perkPrice(k)) me.perk(k); }
      // ---- 5. while the next Age is researched: tank halls and spear halls for it, supply for what they will draw, and at the end the price of turning them over
      if (a >= 2 && a < 5 && me.researching) {
        const el = t - m.rt, left = [0, 45, 55, 70, 90][a] - el, dr = [0, 0, 2, 2, 2][a], pend = me.blds('supply').filter(b => !b.ready).length, sup = [0, 8, 9, 10, 14, 18][a];
        if (me.supply + pend * sup - me.demand < tanks.length * dr + 8 && pend < 3) me.build('supply');
        const c = me.cost(K.mob[a]), cs = me.cost(K.at[a]);
        if (el > 4 && left > 12 && !me.hot && t > (m.th || 0)) {
          if (tanks.length < TANKS[a] + (a === 4 && me.units < me.cap * 0.92 ? 4 : 0) && me.mat > c * 1.1) { m.th = t + 3; if (me.build(K.mob[a]) && tanks.length + 1 === TANKS[a]) me.log(TANKS[a] + ' tank halls for the next Age'); }
          else if (spears.length < SPEARS[a + 1] - 1 && me.mat > cs * 1.1) { m.th = t + 3; me.build(K.at[a]); }
        }
        const L = tanks[0], disc = L && L.up != null ? L.up / (me.cost(K.mob[a]) * 0.5 * Math.pow(1.4, L.level - 1)) : 0.7, lvW = b => { let k = 1; for (let l = 1; l < b.level; l++) k += 0.5 * Math.pow(1.4, l - 1); return k; };
        const gap = [0, 230, 350, 1250, 2900][a], gs = [0, 50, 60, 330, 720][a], need = tanks.reduce((s, b) => s + gap * Math.min(1, disc) * lvW(b), 0) + spears.reduce((s, b) => s + gs * Math.min(1, disc) * lvW(b), 0), now = need - me.income * Math.max(0, left - 2) * 0.75;
        m.chest = Math.max(0, now); if (now > 0 && !me.hot) me.save(Math.min(me.mat, now));
      } else m.chest = 0;
      // the push of Age 4: tank halls by name while places in the army are free (Expert builds one now and then)
      if (a === 4 && m.done && !me.researching && !me.hot && !saving && t >= (m.th || 0) && me.units < me.cap * 0.95 && tanks.length < TANKS[4] + 4 && me.mat > me.cost(K.mob[3]) * 1.1) { m.th = t + 3; if (!me.build(K.mob[3]) && /upply/.test(me.why || '')) m.th = t + 1; }
      // ---- 6. the spear: anti-tank halls by name (Expert builds none near the unit limit), as many as the Age asks for; more against tanks, fewer against guns that shell them
      const V = Math.max(1, me.foe.ground + me.foe.air), arm = (me.foe.kinds.mob || 0) / V, shelled = F.lost > 600 * a * a ? ((F.byFoe.guns || 0) + (F.byFoe.artyB || 0)) / F.lost : 0; m.sh = m.sh == null ? shelled : m.sh * 0.97 + shelled * 0.03;
      const nS = SPEARS[a] + (arm > 0.45 ? 1 : 0) - (m.sh > 0.45 ? 2 : 0);
      if (a >= 3 && m.done && !me.hot && !saving && !(a < 5 && me.researching) && t >= (m.sp || 0) && spears.length < nS && (a === 3 || spears.length < 4 || (me.army.foot || 0) < 0.3 * me.army.total) && me.mat > me.cost(K.at[a]) * 1.3) { m.sp = t + 4; me.build(K.at[a]); }
      // guns behind both: they kill the soldiers of the other side and lose almost nothing
      if (a >= 3 && m.done && !me.hot && !saving && t >= (m.gn || 0) && t > m.at + 30 && me.blds(b => b.cat === 'spawner' && b.group === 'guns').length < GUNS[a] && arm < 0.6 && me.mat > me.cost(G[a]) * 1.3) { m.gn = t + 6; me.build(G[a]); }
      // ---- 7. at the unit limit the oldest halls get every free place, and they are the soldiers' of old: they go, one by one, all but the spear (and in Age 3 some machine guns against soldiers)
      const pr = me.prod, A = me.army;
      if (a >= 3 && t >= (m.sell || 0) && me.units > me.cap * 0.955 && !me.hot && (pr.mob || 0) + (pr.guns || 0) > [0, 0, 0, 230, 600, 1300][a]) {
        m.sell = t + 5; const f = me.blds(b => b.cat === 'spawner' && b.group === 'foot' && !b.special && b.ready && !b.busy), rank = b => b.key === K.at[a] ? 3 : isSpear(b) ? 2 : b.key === K.mg[a] ? 1 : 0, over = f.length > KEEP[a] || (a > 3 && f.some(b => rank(b) < 2));
        if (over) { const b = f.sort((x, y) => rank(x) - rank(y) || x.age - y.age || x.prod - y.prod)[0]; if (me.sell(b.id)) { m.sold = (m.sold || 0) + 1; if (m.sold % 5 === 1) me.log('at the limit: ' + b.key + ' sold, its places go to tanks (' + m.sold + '), ' + (f.length - 1) + ' soldiers\' halls left'); } }
        else if (a > 3 && f.length > 4 && (A.foot || 0) > 0.42 * (A.total || 1)) { m.sell = t + 15; const b = f.sort((x, y) => x.level - y.level)[0]; if (me.sell(b.id)) me.log('soldiers hold too many places (' + Math.round(100 * A.foot / A.total) + '% of the army by value): ' + b.key + ' sold'); }
      }
      // ---- 8. loadouts. Age 3: high-explosive shells for part of the tanks while their army is soldiers. From Age 4 the elite ones (soldiers +35% damage, +15% reach, +30-60% health) once the next Age is paid
      if (a === 3 && m.done && t >= (m.kitT || 0)) {
        m.kitT = t + 8; const gnd = me.foe.ground + 1, soft = ((me.foe.kinds.foot || 0) + (me.foe.kinds.guns || 0)) / gnd, now = tanks.filter(b => b.ready && b.age === 3), n = Math.round((soft > 0.75 ? 0.7 : soft > 0.6 ? 0.55 : soft > 0.45 ? 0.35 : 0) * now.length); let k = 0;
        now.forEach((b, i) => { const q = i < n ? 1 : 0; if ((b.kit || 0) !== q && k < 6 && me.kit(b.id, q)) k++; }); if (n && !m.he) { m.he = 1; me.log('high-explosive shells for ' + n + ' of ' + now.length + ' tank halls (their army ' + Math.round(100 * soft) + '% soft)'); }
      }
      if (a >= 4 && t >= (m.kitT || 0)) {
        m.kitT = t + 4; const on = a === 5 ? !!m.done && me.mat > (m.kit ? 800 : 2500) : m.kit && me.researching ? me.mat > 1500 : me.researching && me.mat > 4000;
        if (!!m.kit !== on) { m.kit = on; me.log(on ? 'elite loadouts (bank ' + Math.round(me.mat) + ')' : 'loadouts off: Material short'); }
        let k = 0; for (const b of me.blds(b => b.cat === 'spawner' && !b.special && b.age === a && b.ready && ['foot', 'mob', 'guns'].includes(b.group)).sort((x, y) => (y.group === 'foot') - (x.group === 'foot'))) { if (k >= 7) break; const w = on ? me.kits(b.id).length : 0; if ((b.kit || 0) !== w && me.kit(b.id, w)) k++; }
      }
      // ---- 9. a strike on our war council would end the doctrine: a missile battery beside it in Age 4, a veil over it and the economy in Age 5
      if (a >= 4 && !me.hot && t > (m.abT || 0) && (a === 5 ? m.done : me.researching)) {
        m.abT = t + 8; const c = me.blds(b => b.war)[0];
        if (c) {
          const kind = a === 5 ? 'veil' : 'abm', R = a === 5 ? 300 : 125, price = me.cost(a === 5 ? 'veilgen' : 'abm');
          const old = a === 5 && !me.blds(b => b.veil && Math.hypot(b.x - c.x, b.y - c.y) < 380).length ? me.blds(b => b.abm && b.ready && !b.busy && b.refit != null && Math.hypot(b.x - c.x, b.y - c.y) < 340)[0] : null;
          if (old) { if (me.mat > old.refit && me.refit(old.id)) { m.abT = t + 40; me.log('the missile battery by our council becomes a veil'); } }
          else if (me.blds(b => (a === 5 ? b.veil : b.abm) && Math.hypot(b.x - c.x, b.y - c.y) < R).length < (a === 5 ? 1 : t - m.rt > 40 ? 2 : 1) && me.mat > price) {
            const S = []; for (let dx = -36; dx <= R; dx += 36) for (let dy = -R; dy <= R; dy += 36) { const d = Math.hypot(dx, dy); if (d > 36 && d < R) S.push([d, dx, dy]); }
            let ok = false; for (const [, dx, dy] of S.sort((x, y) => x[0] - y[0])) { if (me.build(a === 5 ? 'veilgen' : 'abm', { x: c.x + dx, y: c.y + dy })) { ok = true; me.log(kind + ' beside our war council'); break; } if (/Material|supply/.test(me.why || '')) break; }
            if (!ok && (m.rm || 0) < 3 && /close|room|space/i.test(me.why || '')) { const q = me.blds(b => (b.supply && b.age < a || b.cat === 'spawner' && b.group === 'foot' && !b.special) && b.ready && Math.hypot(b.x - c.x, b.y - c.y) < R).sort((x, y) => x.paid - y.paid)[0]; if (q && me.sell(q.id)) { m.rm = (m.rm || 0) + 1; m.abT = t + 1; me.log('no room by our council: ' + q.key + ' makes way for the ' + kind); } }
          }
        }
      }
      // ---- 10. our strike building works on their war council: a silo (18,000) once Age 5 is paid and the change-over lies in the bank, plasma (32,500) in Age 5
      if (a >= 4 && m.done && !me.hot && t >= (m.stT || 0)) {
        m.stT = t + 4; const st = me.blds(b => b.strike)[0], c = me.foe.blds.filter(b => /^(warcouncil|staffcollege|generalstaff|jointcommand|warconclave)$/.test(b.key || '')).pop();
        if (!st && (a === 5 || me.researching) && me.mat - (m.chest || 0) > me.cost(a === 4 ? 'icbmsilo' : 'plasmacannon')) { if (me.build(a === 4 ? 'icbmsilo' : 'plasmacannon')) me.log('strike building ordered' + (c ? ' against their war council' : '')); }
        if (st && st.ready && !st.busy && st.refit != null && st.age < a && me.mat > st.refit) me.refit(st.id);
        if (st && c) { const k = Math.round(c.x) + ',' + Math.round(c.y); if (m.aim !== k + st.key && me.aim(st.id, { x: c.x, y: c.y })) { m.aim = k + st.key; me.log(st.key + ' marked on their ' + c.key + ' at ' + k); } }
      }
      // ---- 11. flak on tracks by hand, as many as the aircraft that can hit the ground ask for (their pure fighters do nothing to soldiers or tanks: results/foot-6)
      if (a >= 3 && m.done && t >= (m.fkT || 0) && (a > 3 || me.researching)) { m.fkT = t + 6; const n = me.blds(b => K.fk.includes(b.key)).length, want = [0, 2, 4, 6][m.lv || 0]; if (n < want && me.mat > me.cost(K.fk[a - 3]) * 1.3) me.build(K.fk[a - 3]); }
      // ---- 12. rich in the last Age: more tank halls (every third a walker), emplacements on the front edge of the base (they take no place in the army), levels
      if (a === 5 && m.done && t >= (m.more || 0) && !me.hot) {
        m.more = t + 4; const thin = me.units < me.cap * 0.9, w = tanks.filter(b => b.key === K.n5).length, key = race === 'elf' || w < 0.34 * tanks.length ? K.n5 : K.mob[5];
        if (me.mat > (thin ? me.cost(key) : 9000) && tanks.length < TANKS[5] + 8 && !me.build(key) && /room/i.test(me.why || '')) { const x = me.blds(b => b.ready && b.cat === 'defense' && !b.abm && !b.veil && !b.aa && !b.arty).sort((q, r) => q.age - r.age || q.paid - r.paid)[0]; if (x && (m.ds = (m.ds || 0) + 1) < 5) me.sell(x.id); }
        const N = me.blds('arty').filter(b => b.age === 5).length; if (me.mat > 14000 && N < (me.mat > 50000 ? 14 : 7)) { let ok = false; for (const x of [724, 636, 548, 460]) { for (const y of [368, 248, 488, 128, 608, 308, 428, 188, 548, 88, 648]) if (me.build('choirbat', { x: x + DX, y })) { ok = true; break; } else if (/upply|aterial/.test(me.why || '')) break; if (ok || /upply|aterial/.test(me.why || '')) break; } if (ok && N % 5 === 0) me.log('emplacement ' + (N + 1) + ' on the front edge'); }
        if (me.mat > 24000) { let n = 0; for (const b of me.blds(b => (b.cat === 'spawner' && ['foot', 'mob', 'guns'].includes(b.group) || b.arty || b.strike) && b.ready && !b.busy && b.up != null).sort((x, y) => x.level - y.level)) { if (n >= 6 || me.mat < 12000 + b.up) break; if (me.upgrade(b.id)) n++; } }
        if (!m.last) { m.last = 1; me.tune({ worth: { 'level:mob': 3, 'level:guns': 2.5, 'level:foot': 2, 'level:eco': 0.4, doctrine: 2 } }); }
      }
      // ---- 13. a thin line and money: recruits at the HQ at once
      if (a >= 3 && !me.researching && !saving && me.units < me.cap * 0.72 && me.mat > 1500 * a && t > (m.rec || 0)) { m.rec = t + 6; me.recruit(Math.min(10, Math.floor(me.mat / 2 / Math.max(1, me.recruitCost('inf')))), 'inf'); }
      // ---- 14. every 20 s: what kills us and what stands against us decide the shares
      if (t < (m.next || 0)) return; m.next = t + 20;
      if (a < 3) return;
      const big = F.lost > 1500, by = k => big ? (F.byFoe[k] || 0) / F.lost : 0, w = Object.assign({}, base[a]), comp = me.foe.comp || {}, ship = (me.foe.kinds.ship || 0) / V; let hawks = 0, why = ''; for (const k in comp) if (HAWKS.has(k)) hawks += comp[k];
      const sky = Math.max(by('air'), Math.max(0, me.foe.air - hawks) / V), foot = (me.foe.kinds.foot || 0) / V;
      if (by('guns') + by('artyB') > 0.4) { w.foot *= 0.55; w.mob *= 1.2; why = 'their guns kill: armor in front, fewer soldiers'; }
      else if (arm > 0.45) { if (a > 3) w.guns *= 0.6; w.foot *= 1.15; why = 'their tanks: spears and tanks, few guns'; }
      else if (foot > 0.5 || by('foot') > 0.45) { w.guns *= 1.6; why = 'their soldiers: guns behind the tanks'; }
      if (sea && ship > 0.15) { w.air = Math.min(0.35, 0.7 * ship); why += ' ships: aircraft'; }
      const lv = sky > 0.42 ? 3 : sky > 0.26 ? 2 : sky > 0.12 ? 1 : 0; m.lv = lv; if (lv) { w.aa = [0, 0.06, 0.12, 0.18][lv]; w.fighter = [0, 0.02, 0.05, 0.08][lv]; why += ' air threat ' + lv; }
      if (a + why !== m.why) { m.why = a + why; const M = p.mix.slice(); M[a] = w; me.tune({ mix: M, level: { aa: [0.5, 0.8, 1.2, 1.5][lv] } }); if (why) me.log(why + ' (lost ' + F.lost + ', destroyed ' + F.destroyed + ')'); }
      if (t - (m.lg || 0) > 58) { m.lg = t; me.log('front ' + me.front + ' units ' + me.units + ' army ' + Math.round((A.total || 0) / 1000) + 'k: foot ' + Math.round(100 * (A.foot || 0) / (A.total || 1)) + '% tanks ' + Math.round(100 * (A.mob || 0) / (A.total || 1)) + '% | halls: tank ' + tanks.length + ' spear ' + spears.length + ' | by us foot ' + Math.round((F.byMe.foot || 0) / 1000) + 'k tanks ' + Math.round((F.byMe.mob || 0) / 1000) + 'k guns ' + Math.round(((F.byMe.guns || 0) + (F.byMe.artyB || 0)) / 1000) + 'k'); }
    }
  };
} };
},
// ---------- mob ----------
mob: function (module, Math) {
// Mobile doctrine, round 3, version 22. Heart: tanks only true anti-tank arms can pierce, hitting first (Wedge, Overrun, Iron pilgrimage) around the HQ's commander and its giant (a tank
// too, it fights under the doctrine), guns behind them for the anti-tank foot, flak on tracks for the sky. Recovery crews pay a quarter of
// every own wreck. All of it goes into Ages first (a tank one Age ahead cannot be pierced at all), then quality per unit slot.
module.exports = { doctrine: 'mob', plan: ({ race, foe, map, sea, wide, range }) => {
  const R = {
    human: { m1: { mob: 0.3, foot: 0.7 }, m2: { mob: 0.4, foot: 0.5, guns: 0.1 }, m3: { mob: 0.62, foot: 0.22, guns: 0.16 }, m4: { mob: 0.65, foot: 0.07, guns: 0.28 } },
    orc: { m1: { mob: 0.35, foot: 0.65 }, m2: { mob: 0.45, foot: 0.45, guns: 0.1 }, m3: { mob: 0.65, foot: 0.2, guns: 0.15 }, m4: { mob: 0.68, foot: 0.07, guns: 0.25 } },
    elf: { m1: { mob: 0.3, foot: 0.7 }, m2: { mob: 0.35, foot: 0.55, guns: 0.1 }, m3: { mob: 0.55, foot: 0.27, guns: 0.18 }, m4: { mob: 0.62, foot: 0.08, guns: 0.3 } },
    dwarf: { m1: { mob: 0.3, foot: 0.55, guns: 0.15 }, m2: { mob: 0.4, foot: 0.45, guns: 0.15 }, m3: { mob: 0.6, foot: 0.2, guns: 0.2 }, m4: { mob: 0.62, foot: 0.06, guns: 0.32 } }
  }[race];
  const PERKS = ['plunder', 'economy', 'academy', 'mounted', 'edge', 'volley', 'drill', 'sight', 'medics', 'plate', 'pierce'];
  const FK = { human: ['flakgarage', 'addepot', 'hosannachancel'], orc: ['scrapflakyard', 'rocketflakyard', 'emberflakforge'], elf: ['aetherbowglade', 'skylanceglade', 'sentinelspire'], dwarf: ['steamflakworks', 'deepflakworks', 'coreflakforge'] }[race];
  const TK = { human: ['depot', 'armorworks', 'ossuaryworks', 'sepulchrevault'], orc: ['mammothpens', 'steelhidepens', 'behemothpens', 'ironmawpit'], elf: ['skimmeryard', 'lumenskimmeryard', 'starskimmeryard', 'stridergrove'], dwarf: ['crawlerworks', 'boreworks', 'landshipworks', 'walkerforge'] }[race];
  const FT = { human: ['airfield', 'jetbase', 'roost'], orc: ['vultureeyrie', 'kitepit', 'emberkitepit'], elf: ['swifteyrie', 'swiftspire', 'starswiftspire'], dwarf: ['kitefield', 'hawkfield', 'runehawkfield'] }[race];
  const HL = { human: ['helipad', 'eyrie'], orc: ['roceyrie', 'bloodroceyrie'], elf: ['dragonflyglade', 'mothglade'], dwarf: ['rotorpad', 'runebargedock'] }[race]; // gunships, Ages 4 and 5
  const GW = { human: ['mortarpit', 'rocketbat', 'foundry'], orc: ['lobberpit', 'rhinopens', 'bombardforge'], elf: ['stargrove', 'mirrorgrove', 'starcallergrove'], dwarf: ['howitzerworks', 'railhowitzerworks', 'driverforge'] }[race]; // guns, Ages 3 to 5
  const RD = { human: 'cavyard', orc: 'goretuskpens', elf: 'moonpaddock', dwarf: 'ramstables' }[race]; // Age 2 riders: their works become tank works in Age 3
  const ARM = { 3: ['tank', 'orc_mammoth', 'elf_skimmer', 'dwf_crawler'], 4: ['mbt', 'orc_steelmammoth', 'elf_lumenskimmer', 'dwf_boretank'], 5: ['ossuary', 'sepulchre', 'orc_behemoth', 'orc_ironmaw', 'elf_starskimmer', 'elf_strider', 'dwf_landship', 'dwf_deepforge'] };
  const DIVE = /^(bomber|strikejet|heli|requiem|seraph|orc_carrion|orc_roc|orc_bloodroc|elf_hawkdiver|elf_kestrel|elf_dragonfly|elf_comet|elf_starmoth|dwf_zeppelin|dwf_rotor|dwf_runebarge)$/;
  const HQM = { x: map === 'lane' ? 460 : 700, y: 368 }; // our HQ, from our own edge
  return {
    path: { human: { 2: 0, 3: 2, 4: 0, 5: 0 }, orc: { 2: 1, 3: 1, 4: 1, 5: 1 }, elf: { 2: 0, 3: 2, 4: 0, 5: 0 }, dwarf: { 2: 0, 3: 2, 4: 0, 5: 0 } }[race], council: [0, 2, 4, 6, 8, 10], temple: [0, 2, 3, 4, 6, 10],
    faith: 'blood', tenets: { 2: 0, 3: 1, 4: 2, 5: 0 }, faithAt: 236, warAt: 236, // (temple and council go up while Age 2 is on its way: they cost it no time then)
    perks: PERKS.slice(),
    hero: 'aura', heroes: [0, null, ['aura'], ['aura'], ['aura'], ['aura', 'champion']], heroGap: 15,
    heroUps: [0, 1, 2, 3, 5, 6], heroVal: { a_dmg: 16, a_rof: 13, a_dr: 13, a_regen: 9, a_radius: 9 },
    mix: [0, R.m1, R.m2, R.m3, R.m4, R.m4],
    like: { flaktrack: 2, adtrack: 2, hosanna: 2, orc_scrapflak: 2, orc_rocketflak: 2, orc_emberflak: 2, elf_aetherbow: 2, elf_skylance: 2, elf_sentinel: 2, dwf_steamflak: 2, dwf_deepflak: 2, dwf_coreflak: 2 },
    ageAt: [0, 130, 270, 400, 520], level: { aa: 0.25, def: 0.8 }, strikes: [0, 0, 0, 0, 0, 1], strikeKey: 'plasmacannon',
    share: [0, 0.03, 0.12, 0.18, 0.25, 0.45],
    list: a => a === 1 ? [['doc', 'treasury', [0, 3]]] : a === 2 ? [['doc', 'treasury', [0, 3]], ['doc', 'armory', [6]], ['doc', 'drill', [2]]]
      : a === 3 ? [['doc', 'treasury', [0, 13]], ['doc', 'armory', [6, 8]], ['doc', 'drill', [2, 8]], ['doc', 'armory', [6, 8, 3]], ['lv', 'mob', 2]]
      : [['doc', 'treasury', [9]], ['doc', 'armory', a > 4 ? [6, 12, 8, 3] : [6, 8, 3]], ['doc', 'drill', [2, 8, 11]], ['doc', 'treasury', [9, 0, 13, 11]], ['lv', 'mob', a > 4 ? 3 : 2], ['doc', 'drill', [2, 8, 11, 1, 14]], ['doc', 'armory', a > 4 ? [6, 12, 8, 3, 1] : [6, 8, 3, 1]], ['lv', 'mob', a > 4 ? 6 : 2]],
    turn(me) {
      const m = me.memo, F = me.fight, a = me.age, t = me.t; let held = 0; const hold = v => { if (v > held) { held = v; me.save(v); } }; // (the largest sum asked for this turn counts)
      if (a !== m.age) { m.age = a; m.at = t; }
      m.fr = m.fr == null ? me.front : m.fr * 0.92 + me.front * 0.08; // the fighting line over the last half minute
      if (me.researching) { if (!m.rs) { m.rs = t; if (a === 1) me.tune({ faithAt: 0, warAt: 0 }); } } else m.rs = 0;
      if (a === 4 && me.researching && !m.champ) { m.champ = 1; me.plan.heroes[4] = ['aura', 'champion']; } // the giant once Age 5 is paid
      const no = () => /upply|aterial|orders/.test(me.why || '');
      if (a >= 3 && F.lost > 1500 && t >= (m.nl || 0)) { m.nl = t + 60; const top = o => Object.entries(o).sort((x, y) => y[1] - x[1]).slice(0, 4).map(([k, v]) => k + ' ' + Math.round(v / 1000)).join(' '); me.log('front ' + (+m.fr).toFixed(2) + ' batteries ' + me.count('arty') + ' | killed (k) by my ' + top(F.byMe) + ' | lost to ' + top(F.byFoe)); }
      // 0. opening: the counting house and its +20% income doctrine right after the first quarries: 300 Material for +30% income, paid back in half a minute
      if (a === 1 && t > 10 && !m.tre) {
        const d = me.docs('treasury');
        if (!d) { if (me.count('income') >= 6) { if (me.mat < 200 || !me.build('treasury')) hold(me.mat); } }
        else if (!d.picks.includes(0)) { const b = me.blds('treasury')[0]; if (b && b.ready && !me.doctrine('treasury', 0)) hold(Math.min(me.mat, d.cost)); }
        else { m.tre = 1; me.log('counting house and its income doctrine stand'); }
      }
      // what stands against us: soft = share of soldiers and guns, hard = share of tanks as new as ours (our guns cannot pierce those), dive = works that send aircraft against tanks
      const K = me.foe.kinds, C = me.foe.comp, gnd = (K.foot || 0) + (K.mob || 0) + (K.guns || 0) + 1, soft = ((K.foot || 0) + (K.guns || 0)) / gnd;
      const arm = g => (ARM[g] || []).reduce((q, u) => q + (C[u] || 0), 0), hard = a < 3 ? 0 : (arm(a) + arm(a + 1)) / gnd, dive = me.foe.blds.filter(b => DIVE.test(b.unit || '')).length;
      const tanks = b => b.cat === 'spawner' && b.group === 'mob' && !FK.includes(b.key);
      // 1z. heavy already in Age 2, once the army is at the cap: a rider is worth 2.5 soldiers in the same slot (bench, same value: riders beat mixed foot, elves and orcs best), a rider works turned into a tank
      //     works costs together what a new tank works costs, and it stands ready the second Age 3 opens. Old foot halls make room for them (a level 5 hall sells for about what the new works costs)
      if (a === 2 && me.near === 0 && t >= (m.rd || 0) && me.researching && me.units > me.cap * 0.8 && t > m.at + 20) { // (before the order they cost Age 3 four seconds)
        m.rd = t + 4;
        const w = me.blds(tanks).length, foot = me.blds(b => b.cat === 'spawner' && b.group === 'foot' && !b.special && b.ready && !b.busy).sort((p, q) => q.level - p.level);
        if (w < 8) { if (me.mat < me.cost(RD) && (m.gone || 0) < 4 && foot.length > 7 && me.sell(foot[0].id)) m.gone = (m.gone || 0) + 1; if (me.build(RD) && w === 7) me.log('at the cap in Age 2: eight works for riders, ' + (m.gone || 0) + ' foot halls sold for them'); }
      }
      if (a === 2 && me.researching && t - m.rs > 40) hold(me.blds(b => b.key === RD).length * 420 + 1000); // (the change-over of Age 3 stands ready)
      // 1x. the second Age 3 opens the riders' works turn into tank works, before anything else (the computer did the soldiers' halls first: twelve seconds)
      const rid = a === 3 && t < m.at + 40 ? me.blds(b => b.key === RD && b.refit != null && b.ready && !b.busy).sort((p, q) => p.refit - q.refit) : [];
      for (const b of rid) { if (me.mat < b.refit || !me.refit(b.id)) { if (!me.hot) hold(me.mat); break; } }
      // 1w. the economy and the soldiers' halls turn over by my own hand: cheap, and saving for the next Age had held them back (mob-15: income 382 v 525 at 600 s)
      if (a >= 3 && !me.hot && !rid.length && (me.researching || a === 5) && t >= (m.ec || 0)) {
        m.ec = t + 2; let n = 0;
        const E = me.blds(b => ((b.income && !b.sea) || (a === 3 && b.cat === 'spawner' && b.group === 'foot')) && b.age < a && b.refit != null && b.ready && !b.busy).sort((p, q) => (p.income ? 0 : 1) - (q.income ? 0 : 1) || p.refit - q.refit);
        for (const b of E) { if (n >= 4 || me.mat < b.refit) break; if (me.refit(b.id)) n++; }
      }
      // 1y. then the two perks of an Age (mounted: +25% health and damage for every tank costs no more than two of them)
      if (a >= 3 && t > m.at + 1 && (rid.length < 5 || t > m.at + 20) && (a === 3 || t > m.at + 14 || me.blds(b => TK.includes(b.key) && b.age < a).length < 3) && !me.hot && me.slots() > (a === 5 && t < m.at + 75 ? 1 : 0)) { const k = (a === 5 && m.fr > 0.56 && !me.perks.includes('siege')) ? 'siege' : me.plan.perks.find(k => !me.perks.includes(k)); if (k) { const c = me.perkPrice(k); if (me.mat >= c) me.perk(k); else if (!me.researching) hold(me.mat); } }
      // 1a. Age 3 opens: three old foot halls go, tank works come at once (sold for about 450 each, a tank works costs 700-900): eight works within half a minute instead of a minute and a half
      if (a === 3 && t < m.at + 70 && t >= (m.cv || 0) && me.near === 0) {
        m.cv = t + 2;
        const w = me.blds(tanks).length, foot = me.blds(b => b.cat === 'spawner' && b.group === 'foot' && !b.special && b.ready && !b.busy).sort((p, q) => p.age - q.age || q.level - p.level);
        if (w < 8) { if (me.mat < me.cost(TK[0]) && (m.gone || 0) < 4 && foot.length > 7 && me.units > me.cap * 0.85 && me.sell(foot[0].id)) m.gone = (m.gone || 0) + 1; if (me.build(TK[0])) { if (w === 7) me.log('eight tank works, ' + (m.gone || 0) + ' old foot halls sold for them'); } }
      }
      // 1b. a new Age (4, 5): the tank works change over before anything else. A level multiplies the price of changing over: a level 6 works of Age 4 costs 18100 to refit, but sells for 6900, and a new
      //     works of Age 5 costs 4800 (level 4 into Age 4: 2860 against 1050 and 2000). So only cheap refits; the others are sold and built anew on the same ground, two dozen works in twenty seconds
      if (a >= 4 && me.near === 0 && t >= (m.rf || 0)) {
        m.rf = t + 2;
        const old = me.blds(b => TK.includes(b.key) && b.age < a && b.ready && !b.busy).sort((p, q) => (p.refit || 1e9) - (q.refit || 1e9)); let r = 0, room = me.supply - me.demand;
        const most = a === 4 ? 15 : 99; let cur = me.blds(b => TK.includes(b.key) && (b.age === a || b.busy)).length; // Age 4: fifteen works are enough, turning over thirty cost Age 5 half a minute (mob-14)
        for (const b of old) {
          if (r >= 5) break;
          if (cur + r >= most) { if (me.sell(b.id)) { m.sur = (m.sur || 0) + 1; if (m.sur === 1) me.log('enough tank works for Age 4: the old ones left are sold'); } continue; }
          const n = (m.nw || 0) + 1, elf5 = a === 5 && race === 'elf', key = a === 5 && (elf5 ? n % 3 !== 0 : n % 3 === 0) ? TK[3] : TK[a - 3], c = me.cost(key); // (elves: a skimmer's armor of 600 is pierced by the guns of Age 4, a strider's 900 is not)
          if (b.refit > 0 && b.refit <= c && !(elf5 && key === TK[3])) { if (me.mat >= b.refit && me.refit(b.id)) { r++; if (elf5) m.nw = n; } else break; }
          else { if (room < 3) { if (t >= (m.sp || 0) && me.build('supply')) m.sp = t + 5; break; } if (me.mat + 0.5 * (b.paid || 0) < c || !me.sell(b.id)) break; if (me.build(key)) { r++; m.nw = n; room -= 2; } else break; }
        }
        if (r) { m.co = (m.co || 0) + r; if (m.co === r || (m.co > 11 && m.cl !== a)) { if (m.co > 11) m.cl = a; me.log('tank works changed over to Age ' + a + ': ' + m.co); } }
        if (old.length > r && t < m.at + 45) hold(me.mat);
      }
      // 1c. while the next Age is on its way: tank works by number (13 and 20; Expert at the cap built 31 in mob-14), supply for what the new Age will draw, and the price of the change-over is put aside
      const tw = me.blds(b => TK.includes(b.key)), late = tw.filter(b => b.age < a).length, left = me.researching ? Math.max(0, [0, 45, 55, 70, 90][a] - (t - m.rs)) : 0;
      const chest = me.researching && a >= 3 ? Math.max(0, tw.length * (a === 3 ? 1300 : 3300) - me.income * Math.max(0, left - 2) * 0.75) : 0;
      if ((a === 3 || a === 4) && me.researching && me.near === 0) {
        const pend = me.blds('supply').filter(b => !b.ready).length; if (me.supply + pend * 10 - me.demand < tw.length * 2 + 8 && pend < 3) me.build('supply');
        if (tw.length < (a === 3 ? 13 : me.units < me.cap * 0.92 ? 28 : 20) && left > 12 && t >= (m.th || 0) && me.mat - chest > me.cost(TK[a - 3])) { m.th = t + 3; me.build(TK[a - 3]); }
        hold(Math.min(me.units > me.cap * 0.85 ? me.mat - (a === 3 ? 150 : 300) : me.mat * 0.6, chest + (a === 3 ? 12000 : 10000))); // what is left above that Expert may spend
      }
      // 1d. the commander's aura, all of it: in the tests of the lead doctrine an army with every rank was worth twice the same army without (6.2 against 13.2 for one lost), for the price of three tank works in Age 5
      if (a >= 3 && (a === 5 ? !late : me.researching) && !me.hot && t >= (m.hu || 0)) {
        m.hu = t + 3; let n = 0;
        for (const k of ['a_dmg', 'a_rof', 'a_dr', 'a_exalt', 'a_radius', 'a_rally', 'a_dread', 'a_last', 'a_guard', 'a_regen', 'a_pen']) if (n < (a === 5 ? 3 : 1) && me.mat - chest > me.heroUpPrice(k) * (a === 5 ? 1.3 : 2.5) && me.heroUp(k)) n++;
        if (n && a === 5 && !m.hs) { m.hs = 1; me.log("the commander's aura gets all its ranks"); }
      }
      // 8. guns behind the tanks: for the same value they killed two to five times what the tanks did in every match (dwarf 2038k with 37% of the army, r2-1), and at the unit cap Expert builds none. So their works
      //    go up by number: fewer against an army of tanks, where part of them fires armor-piercing rounds (rule 4)
      const gw = me.blds(b => b.cat === 'spawner' && b.group === 'guns');
      if (a >= 3 && !me.hot && t >= (m.gt || 0) && t > m.at + 6 && (a === 3 ? tw.length >= 6 : late < 3 || t > m.at + 35)) {
        const old = gw.filter(b => b.age < a && b.refit != null && b.ready && !b.busy).sort((p, q) => p.refit - q.refit)[0], c = me.cost(GW[a - 3]), want = (race === 'dwarf' ? [4, 7, 9] : hard > 0.5 ? [2, 3, 5] : [3, 6, 9])[a - 3];
        m.gt = t + 2;
        if (old && a > 3 && old.refit < c * 1.3) { if (me.mat - chest * 0.5 >= old.refit) me.refit(old.id); }
        else if (gw.length < want && (me.researching || a === 5 || m.fr < 0.32) && me.mat - chest * 0.5 >= c && me.build(GW[a - 3]) && gw.length + 1 === want) me.log(want + ' gun works behind the tanks');
      }
      if (m.wa !== a) { m.wa = a; me.tune({ worth: { 'level:mob': a === 5 ? 1.3 : 0.45 } }); }
      // 9. the next Age before anything else while the line holds: armor one Age ahead cannot be pierced (supply is in Age 5 at 645-662 that way, we came at 712-761)
      if ((a === 3 || a === 4) && !me.researching && t > m.at + (a === 3 ? 14 : 16) && t < m.at + 170 && ((late === 0 && !rid.length) || t > m.at + 40)) {
        if (!me.hot && me.near === 0 && m.fr > 0.28 && me.hq > 0.55 && me.units > me.cap * 0.7) {
          if (me.mat >= me.ageCost()) { if (me.ageUp()) me.log('Age ' + (a + 1) + ' ordered: income ' + Math.round(me.income) + ', front ' + (+m.fr).toFixed(2) + ', tank works ' + tw.length); }
          else hold(a === 3 ? me.mat : me.mat * 0.9);
        } else if (m.un !== a) { m.un = a; me.log('not safe (front ' + (+m.fr).toFixed(2) + ', units ' + me.units + '): the army before the next Age'); }
      }
      // 1. the unit cap is full: every slot a cheap soldier holds is a slot a tank does not have, and older buildings get the free slots first. Sell foot halls, oldest and cheapest first.
      if (a >= 3 && t >= (m.sell || 0)) {
        m.sell = t + 6;
        const full = me.units / me.cap, pr = me.prod, foot = me.blds(b => b.cat === 'spawner' && b.group === 'foot' && !b.special && b.ready && !b.busy), keep = [0, 0, 0, 5, 2, 1][a];
        if (full > 0.955 && foot.length > keep && (pr.mob || 0) + (pr.guns || 0) > [0, 0, 0, 260, 700, 1500][a]) {
          const b = foot.sort((p, q) => p.age - q.age || p.prod - q.prod)[0];
          if (me.sell(b.id)) { m.sold = (m.sold || 0) + 1; if (m.sold % 5 === 1) me.log('at the cap: ' + b.key + ' sold for tank slots (' + m.sold + ' so far, foot halls left ' + (foot.length - 1) + ')'); }
        }
      }
      // 2. the enemy may own up to five strike buildings, but they are dear. Two bombers (Age 3) take a third of the HQ a raid: four flak batteries on their way in. A missile (Age 4 on: a fifth of the HQ
      //    each, every 220 s, the first one 339 s after the silo was ordered) meets one battery beside the HQ from the first minute of Age 4, two once the silo is seen or in Age 5
      if (a === 3 && t >= (m.flkT || 0) && (me.foe.blds.some(b => b.key === 'bomberwing') || me.foe.comp.stratbomber > 0)) {
        m.flkT = t + 4;
        const have = me.blds(b => b.key === 'flak').length;
        for (let i = 0, k = have; k < 4 && i < 16 && me.mat > me.cost('flak'); i++) if (me.build('flak', { x: HQM.x + 200 + 55 * (i % 4), y: HQM.y + [-55, 55, -110, 110][Math.floor(i / 4)] })) { if (++k === 4) me.log('four flak batteries against their bomber wing'); } else if (/supply/i.test(me.why || '')) break;
      }
      // 2b. everybody's strikes go for the war council and the schools beside it: with it fall the doctrine and all its tactics. A missile battery beside it early in Age 4, a second once their silo is seen or
      //     late in the Age, a veil over it in Age 5 (the battery turns into it); an old hall makes room if there is none
      const co = me.blds(b => b.war)[0], dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
      if (a >= 4 && co && !me.hot && (a === 5 ? t > m.at + 16 : me.researching || t > m.at + 60) && t >= (m.abm || 0)) {
        m.abm = t + 4; const k = a === 5 ? 'veilgen' : 'abm', r = a === 5 ? 330 : 145, have = me.blds(b => (a === 5 ? b.veil || (b.abm && b.busy) : b.abm) && dist(b, co) < r).length, seen = me.foe.blds.some(b => /icbmsilo|orbital|plasmacannon/.test(b.key || ''));
        if (have < (a === 4 && (seen || me.foe.age > 4 || t > m.at + 90) ? 2 : 1)) {
          const o = a === 5 ? me.blds(b => b.abm && b.refit != null && b.ready && !b.busy && dist(b, co) < r).sort((p, q) => dist(p, co) - dist(q, co))[0] : null, c = o ? o.refit : me.cost(k); let ok = false;
          if (me.mat >= c) {
            if (o) ok = me.refit(o.id);
            else {
              for (const d of a === 5 ? [120, 190, 260] : [70, 95, 125]) for (let i = 0; i < 10 && !ok; i++) { ok = me.build(k, { x: Math.round(co.x + d * Math.cos(i * 0.628)), y: Math.round(co.y + d * Math.sin(i * 0.628)) }); if (!ok && no()) i = 99; }
              if (!ok && !no()) { const v = me.blds(b => ['mob', 'air', 'foot'].includes(b.group) && b.ready && !b.busy && dist(b, co) < r - 6).sort((x, y) => (x.group === 'foot' ? 1 : 0) - (y.group === 'foot' ? 1 : 0) || x.paid - y.paid)[0]; if (v && me.sell(v.id)) ok = me.build(k, { x: v.x, y: v.y }); if (!ok) m.abm = t + 14; }
            }
            if (ok) me.log((a === 5 ? 'veil over' : 'missile battery beside') + ' the war council');
          } else if (seen && t > m.at + 45) hold(me.mat);
        }
      }
      // 2c. our own strike goes for theirs: war council 7, schools 4, the rest little; missile defense and veils near the mark count against it
      //     The silo (18,000) goes up once Age 5 is paid and the change-over lies in the bank; two minutes to build, 220 s more to its first missile
      const own = me.blds(b => b.strike)[0], stk = own && own.ready ? own : null;
      if (a === 4 && !own && !late && me.researching && t < m.at + 140 && !me.hot && me.mat - chest > me.cost('icbmsilo') && me.build('icbmsilo')) me.log('a missile silo for their war council');
      if (a === 5 && stk && stk.age < a && stk.refit != null && !stk.busy && !late && me.mat > stk.refit) me.refit(stk.id);
      if (stk && t >= (m.aimT || 0)) {
        m.aimT = t + 8; const L = me.foe.blds, R1 = stk.key === 'icbmsilo' ? 105 : 85, park = F.lost > 5000 && ((F.byFoe.artyB || 0) / F.lost) > 0.2, val = b => b.arty ? (!park ? 0.2 : stk.key === 'icbmsilo' ? 1.4 : 0.7) : b.cat === 'support' ? (/council|staffcollege|generalstaff|jointcommand|warconclave/.test(b.key || '') ? 7 : 4) : b.cat === 'spawner' || b.cat === 'econ' ? 0.6 : 0.2; let best = null, bv = 5;
        for (const c of L) { if (c.cat === 'hq') continue; let v = 0; for (const o of L) if (o.cat !== 'hq' && dist(o, c) < R1) v += val(o); if (stk.key === 'icbmsilo') for (const g of L) if (g.abm && dist(g, c) < 150) v *= 0.4; if (a === 5) for (const g of L) if (g.veil && dist(g, c) < 390) v *= 0.2; if (v > bv) { bv = v; best = c; } }
        const mk = best ? Math.round(best.x) + ',' + Math.round(best.y) : 'auto'; if (mk !== m.mark && me.aim(stk.id, best ? { x: Math.round(best.x), y: Math.round(best.y) } : null)) { m.mark = mk; if ((m.marks = (m.marks || 0) + 1) < 4) me.log(stk.key + ' aimed at ' + mk + (best ? ' (' + best.key + ')' : '')); }
      }
      // 2d. aircraft are what beats massed tanks (bench: 28 dive bombers kill 24 tanks without a loss; live match: helicopters took 530k of our 1330k). Works for flak on tracks and fighters by hand, as soon
      //     as the works that build such aircraft are seen, a minute before they do the killing: at the unit cap the engine builds none, and Expert's own answer is batteries in the base, where nobody flies
      if (a >= 3 && me.foe.age >= 3 && me.near === 0 && t >= (m.fkT || 0) && (a > 3 || t > m.at + 20)) {
        m.fkT = t + 4;
        const air = me.foe.air / (me.foe.air + me.foe.ground + 1), kill = F.lost > 3000 ? (F.byFoe.air || 0) / F.lost : 0, sky = Math.max(air, kill);
        const lv = dive >= 6 || sky > 0.4 ? 3 : dive >= 3 || sky > 0.24 ? 2 : dive >= 1 || sky > 0.1 ? 1 : 0; if (lv > (m.lv || 0)) me.log('air threat ' + lv + ': ' + dive + ' works for dive bombers or gunships seen, aircraft did ' + Math.round(100 * kill) + '% of our losses'); m.lv = lv;
        const n = me.blds(b => FK.includes(b.key)).length, want = (a === 3 ? [0, 2, 3, 5] : [me.researching || (a === 5 && !late) ? 1 : 0, 3, 5, 7])[lv], nf = me.blds(b => FT.includes(b.key)).length, wf = [0, 0, 1, 2][lv];
        if (n < want && me.mat > me.cost(FK[a - 3])) me.build(FK[a - 3]); else if (nf < wf && me.mat > me.cost(FT[a - 3])) me.build(FT[a - 3]);
      }
      // 2f. their artillery kills the tanks from behind their line (armor-piercing shells of Age 5 from 870 away: 756k of our 801k in a minute of the live match). Tanks cannot reach it, gunships can (bench, same
      //     value against landships and mass drivers: tanks alone keep 24%, tanks with two fifths gunships 62%), as long as their flak and fighters are few
      if (a >= 4 && F.lost > 20000 && t >= (m.gs2 || 0) && me.near === 0 && t > m.at + 60 && (me.researching || a === 5)) {
        m.gs2 = t + 6; const g = ((F.byFoe.guns || 0) + (F.byFoe.artyB || 0)) / F.lost, aaU = (me.foe.aaUnits || 0) / (me.foe.ground + me.foe.air + 1), n = me.blds(b => b.key === HL[a - 4]).length;
        if (!m.gun && g > 0.45 && aaU < 0.18) { m.gun = t; me.log('their artillery did ' + Math.round(100 * g) + '% of our losses: gunships to reach it'); }
        if (m.gun && (g < 0.2 || aaU > 0.28)) m.gun = 0;
        if (m.gun && n < 5 && me.mat - chest > me.cost(HL[a - 4]) && !me.build(HL[a - 4]) && /room/i.test(me.why || '')) { const x = me.blds(b => b.cat === 'spawner' && b.ready && !b.busy && (b.group === 'foot' || b.age < a || (FK.includes(b.key) && (m.lv || 0) < 2))).sort((p, q) => p.age - q.age || p.level - q.level)[0]; if (x) me.sell(x.id); }
      }
      // 7. batteries in the front row of the base (x 724 is the front-most legal place; Expert puts them at the back, where they never fire): they take none of the 300 places, their armor-piercing rounds go through
      //    tanks. Only while the line is within their reach and after the tank works; what the next change-over will cost is kept back
      if (a >= 3 && !me.hot && t >= (m.bt || 0)) {
        m.bt = t + 2;
        const N = me.blds(b => b.arty && !b.sea && b.x > 480), key = [0, 0, 0, 'howitzer', 'sph', 'choirbat'][a], c = me.cost(key), sd = me.docs('bastion'), DX = map === 'coast' ? 240 : 0, reach = (724 + DX + range(key) * (1 + (race === 'dwarf' ? 0.1 : 0) + (sd && sd.picks.includes(2) ? 0.12 : 0) + (sd && sd.picks.includes(10) ? 0.16 : 0) + (me.perks.includes('ranges') ? 0.12 : 0))) / wide;
        const go = a === 3 ? tw.length >= 7 || t > m.at + 45 : late < 3 || t > m.at + 40;
        const want = !go || m.fr > reach + 0.01 || (!me.researching && a < 5 && me.mat > 0.55 * me.ageCost()) ? 0 : a < 5 && !me.researching ? (m.fr < 0.32 ? 5 : 0) : a === 3 ? 8 : a === 4 ? 12 : me.mat > 100000 ? 20 : me.mat > 25000 ? 12 : 6;
        let free = me.mat - chest, q = 0, stop = false;
        if (go && m.fr < reach + 0.03 && (me.researching || a === 5 || m.fr < 0.32)) for (const b of N.filter(b => b.age < a && b.refit != null && b.ready && !b.busy).sort((x, y) => y.x - x.x)) { if (q >= 3 || free < b.refit) break; if (me.refit(b.id)) { q++; free -= b.refit; } }
        for (const x of [724, 636, 548]) for (let k = 0, X = x + (map === 'coast' ? 240 : 0); k < 15 && !stop; k++) { if (N.length + q >= want || q >= 3 || free < c) { stop = true; break; } if (me.build(key, { x: X, y: 368 + 40 * (k & 1 ? (k + 1) / 2 : -k / 2) })) { q++; free -= c; } else if (no()) stop = true; }
        // their school once four stand: reach, damage, rate of fire
        if (N.length >= 4 && (me.researching || a === 5) && t >= (m.nd || 0)) {
          m.nd = t + 4; const kb = [0, 0, 0, 'fortbureau', 'defcommand', 'sanctum'][a], b = me.blds(b => b.family === 'bastion')[0], sp = me.mat - chest;
          if (!sd) { if (sp > me.cost(kb) * 1.5) me.build(kb); }
          else if (b && b.age < a) { if (b.refit != null && b.ready && !b.busy && sp > b.refit * 1.3) me.refit(b.id); }
          else { const i = [2, 10, 1, 3, 14].find(i => sd.offer.includes(i)); if (i != null && sd.room > 0 && sp > sd.cost * 1.2 && me.doctrine('bastion', i) && !m.sl) { m.sl = 1; me.log('defense school for the batteries: reach first'); } }
        }
        if (!q && a === 5 && N.length < want && me.mat > 60000 && !no() && t >= (m.mk || 0)) { m.mk = t + 4; const x = me.blds(b => b.ready && !b.busy && b.x > 500 && ((b.cat === 'defense' && !b.arty && !b.abm && !b.veil && !b.ram) || (b.group === 'foot' && !b.special))).sort((p, q) => p.age - q.age || p.paid - q.paid)[0]; if (x) me.sell(x.id); else m.mk = t + 30; } // no room: old guns and foot halls in front make way
        if (q && (m.bn = (m.bn || 0) + q) && m.bl !== a) { m.bl = a; me.log('batteries in the front row: ' + (N.length + q) + ' of ' + want + ', front ' + (+m.fr).toFixed(2)); }
      }
      // 3. a full base: guns no enemy comes near make way for tank works while the army is not at the cap (at the cap a new level 1 works would only thin out the veterans)
      if (a >= 4 && t >= (m.room || 0) && me.near === 0) {
        m.room = t + 6;
        if (me.units < me.cap * 0.93 && me.mat > (a === 5 ? 9000 : me.researching ? 5000 : 1e9) && !me.build('mob') && /room/i.test(me.why || '')) {
          const x = me.blds(b => b.ready && !b.abm && !b.veil && !b.strike && b.cat === 'defense' && !b.ram && !(b.arty && b.age === a && m.fr < (724 + 1.09 * range('choirbat')) / wide)).sort((p, q) => p.age - q.age || p.paid - q.paid)[0];
          if (x && me.sell(x.id)) { m.room = t + 1; m.gave = (m.gave || 0) + 1; if (m.gave % 6 === 1) me.log('full base: ' + x.key + ' makes way (' + m.gave + ')'); }
        }
      }
      // 4. loadouts. A tank gun does 0.3 of its damage to soldiers. Age 3: high-explosive shells (a fifth of the tank's price) do 3.5 times that and hit the men beside, but bounce off tanks (bench: tanks against
      //    the same value of anti-tank foot keep 21% of their army without them, all of it with half the tanks firing them); long guns against tanks (keep 34% without, all with). So: shells for as large a share
      //    of the works as their army is soft, long guns for the rest once tanks are a third of it. Age 4 on: elite tanks once the next Age is paid. New Age: no fees before the works have changed over
      if (t >= (m.kitT || 0) && a >= 3) {
        m.kitT = t + (a === 3 ? 8 : 4);
        const w = me.blds(b => TK.includes(b.key) && b.ready), old = w.filter(b => b.age < a), now = w.filter(b => b.age === a);
        let c = 0; const kit = (b, q) => { if ((b.kit || 0) !== q && c < 6 && me.kit(b.id, q)) c++; };
        if (a === 3) {
          const he = soft > 0.75 ? 0.7 : soft > 0.6 ? 0.55 : soft > 0.45 ? 0.35 : 0, n = Math.round(he * now.length), long = hard > 0.3 && (me.mat > 1200 || me.researching);
          now.forEach((b, i) => kit(b, i < n ? 1 : long ? 2 : 0));
          if (now.length > 3 && t >= (m.he || 0)) { m.he = t + 60; me.log('shells: ' + n + ' of ' + now.length + ' tank works fire high explosive' + (long ? ', the others long guns' : '') + ' (their army ' + Math.round(100 * soft) + '% soft, ' + Math.round(100 * hard) + '% tanks)'); }
        } else {
          old.forEach(b => kit(b, 0));
          const full = me.units > me.cap * 0.95, on = old.length > 2 ? false : a === 5 ? me.mat > (m.kit ? 1500 : 5000) : me.researching ? me.mat - chest > (m.kit ? 3000 : 11000) : full && hard > 0.5 && me.mat > (m.kit ? 2500 : 6000);
          if (!!m.kit !== on) { m.kit = on; me.log(on ? 'elite loadouts for the tanks' : 'loadouts off: Material short or works changing over'); }
          // Age 4, their army mostly foot (missile teams and machine guns killed 73k of our 98k in a minute): splash shells for part of the works, cheap enough to pay at once
          const nh = a === 4 ? Math.round((soft > 0.7 ? 0.5 : soft > 0.55 ? 0.35 : 0) * now.length) : 0;
          if (nh && !m.hf) { m.hf = 1; me.log('splash shells for ' + nh + ' of ' + now.length + ' tank works (their army ' + Math.round(100 * soft) + '% soft)'); }
          now.forEach((b, i) => kit(b, i < nh ? 1 : on ? 2 : 0));
          // guns: armor-piercing rounds (a fifth of the price; penetration 700 to 2800) for part of the works by how many new tanks stand against us, elite for the rest (a fifth more damage, wider blast, +75 to 120 reach)
          const g5 = gw.filter(b => b.age === a && b.ready), ap = Math.round((hard > 0.65 ? 0.7 : hard > 0.5 ? 0.5 : hard > 0.35 ? 0.3 : 0) * g5.length);
          g5.forEach((b, i) => kit(b, i < ap ? 1 : on ? 2 : 0));
          if (ap && m.ap !== a) { m.ap = a; me.log('armor-piercing rounds for ' + ap + ' of ' + g5.length + ' gun works (' + Math.round(100 * hard) + '% new tanks)'); }
          if (a === 5 && me.mat > 60000) for (const b of me.blds(b => b.cat === 'spawner' && !b.special && b.age === a && b.ready && !TK.includes(b.key) && b.group !== 'guns')) kit(b, me.kits(b.id).length); // rich: elite for everything that marches or flies
        }
      }
      // 6. if the bank runs over in Age 5: lowest works up a level, the commander's upgrades, the doctrines left, veils over the base
      // 6a. output a second decides a long match at the cap (supply beat us with 47 halls against 25 while millions lay in our bank): more tank works up to thirty, old foot halls and old guns of the base make room
      if (a === 5 && !me.hot && !late && t > m.at + 25 && t >= (m.mw || 0) && tw.length < 30 && me.mat > (tw.length < 20 ? 12000 : 25000)) {
        m.mw = t + 3; if (!me.build((race === 'elf' ? tw.length % 3 !== 2 : tw.length % 3 === 2) ? TK[3] : TK[2]) && /room|close|place/i.test(me.why || '')) { const x = me.blds(b => b.ready && !b.busy && ((b.cat === 'spawner' && b.group === 'foot' && !b.special) || (b.cat === 'defense' && b.age < a && !b.abm && !b.veil && !b.ram && !b.strike))).sort((p, q) => p.age - q.age || p.paid - q.paid)[0]; if (x && me.sell(x.id)) m.mw = t + 1; else m.mw = t + 15; }
      }
      if (a === 5 && me.mat > 45000 && !me.hot && !late && t > m.at + 20 && t >= (m.wc || 0)) {
        m.wc = t + 4; let n = 0;
        for (const [f, L] of [['armory', [2, 0, 4]], ['drill', [5, 4]]]) { const d = me.docs(f); if (d) for (const i of L) if (n < 2 && !d.picks.includes(i) && me.doctrine(f, i)) n++; }
        for (const k of ['a_dmg', 'a_rof', 'a_dr', 'a_regen', 'a_pen']) if (n < 4 && me.heroUp(k)) n++;
        if (me.count('veil') < 4 && me.build('veil')) n++;
        for (const b of me.blds(b => b.cat === 'spawner' && (b.group === 'mob' || b.group === 'guns') && b.age === 5 && b.ready && !b.busy && b.up).sort((p, q) => p.level - q.level)) { if (n >= 9 || me.mat < b.up + 20000) break; if (me.upgrade(b.id)) n++; }
        if (n && !m.rich) { m.rich = 1; me.log('the bank runs over: levels for every tank and gun works, commander upgrades, veils'); }
      }
      // 6b. a long match at the cap with Material lying idle while the line stands still. What needs none of the 300 places: levels of the strike building (at level 10 it fires every 58 s instead of 150, at
      //     halls and schools no veil covers), the defense school (reach first, then damage and rate of fire) and levels for the batteries, which then reach 0.7 of the map
      if (a === 5 && me.mat > 60000 && !me.hot && !late && t > m.at + 40 && t >= (m.w6 || 0)) {
        m.w6 = t + 2; let n = 0;
        if (own && own.ready && !own.busy && own.age === 5 && own.up && me.mat > own.up + 30000 && me.upgrade(own.id)) n++;
        const d = me.docs('bastion'), bs = me.blds(b => b.family === 'bastion')[0]; if (d && !d.room && d.picks.length < 5 && bs && bs.ready && !bs.busy && bs.up && me.mat > bs.up + 30000 && me.upgrade(bs.id)) n++; // (a level more, room for a doctrine more)
        for (const b of me.blds(b => b.arty && b.age === 5 && b.ready && !b.busy && b.up).sort((p, q) => p.level - q.level || q.x - p.x)) { if (n >= 7 || me.mat < b.up + 40000) break; if (me.upgrade(b.id)) n++; }
        if (n && !m.r6) { m.r6 = 1; me.log('millions idle: strike building, defense school and batteries go up'); }
      }
      // 5. who kills us, every 20 s
      if (t < (m.next || 0)) return; m.next = t + 20;
      if (a < 3 || F.lost < 3000) return;
      const by = k => (F.byFoe[k] || 0) / F.lost, base = a === 3 ? R.m3 : R.m4, mix = { mob: base.mob, foot: base.foot, guns: base.guns, air: 0 }, lv = m.lv || 0;
      let why = '';
      if (hard > 0.45 || by('mob') > 0.55) { mix.mob += 0.2; mix.guns = 0.03; why = 'their tanks: tanks, no guns'; }
      else if (soft > 0.6 || (by('foot') > 0.4 && soft > 0.5)) { mix.guns += a === 3 ? 0.08 : 0.14; mix.mob -= 0.05; why = 'their army is foot and guns: more guns behind the tanks'; } // nine works of howitzers (32k in the field) did 165k of 261k in a minute
      else if (by('guns') > 0.4) { mix.foot = 0.03; mix.mob += 0.1; why = 'their guns kill: armor instead of foot'; }
      if (lv) { mix.aa = [0, 0.08, 0.16, 0.24][lv]; mix.fighter = [0, 0.02, 0.05, 0.08][lv]; why += ' air threat ' + lv; }
      if (a + why !== m.why) { m.why = a + why; me.tune({ mix }); if (!lv && me.plan.mix.aa) me.tune({ mix: { aa: 0, fighter: 0 } }); if (why) me.log(why + ' (lost ' + F.lost + ', destroyed ' + F.destroyed + ')'); }
    }
  };
} };
},
// ---------- guns ----------
guns: function (module, Math) {
// Artillery doctrine. The heart is a gun park on the front edge of the base: emplacements take no unit slot, get the doctrine's bonuses, and their armor-piercing rounds
// (penetration 150 / 800 / 1500 in Ages 3 / 4 / 5) go through every tank of their Age, which no gun unit can. Counter-battery (branch 2) gives them reach and aim: with the ranges
// perk and the defense school an Age 4 battery reaches 0.6 of the field, an Age 5 one 0.8, the front halls of the enemy's base (until 27 December 2026, on a shorter field and with a tenth more range: 0.68 and the enemy's HQ). Gun units clear soldiers, tanks and anti-tank teams hold the line in front.
// (Until 2026-12-26 kills paid, and the park, which does most of the killing, paid for the Ages. The tournament was played that way.)
module.exports = { doctrine: 'guns', plan: ({ race, foe, map, sea, wide, range }) => {
  // The tactics are picked Age by Age, not by branch: the best one of an Age is worth more than the +10% a branch gives (notes/guns-branch.js, from the numbers in sim.js). 2:2 Firing tables (reach, aim),
  // 3:1 Creeping fire (whoever is hit is 40-45% slower for 6 s and more), 4:0 Concrete breakers (+45% against tanks: a battery's shell kills one), 5:2 All-seeing battery (reach into their base, aim, damage)
  const DX = map === 'lane' ? 0 : 240; // on the coast the base stands 240 further in
  // The religion, measured on 29 December 2026 (faiths.js: 24 meetings on the lane with each of them, everything else the same). The Machine with Salvage rites took 79% of the points (won 14, open 7, lost 3), Greed 2:2 3:2 4:0 5:0 77%,
  // Stone 2:1 3:1 4:0 5:0 63%, Blood 2:0 3:0 4:0 5:2 (the choice from the time when kills paid) 49%; Storm stood behind Blood after six. What decides is Material: Salvage rites pay back 30%, times the temple's level, of every tank, gun
  // vehicle and aircraft that falls, and sending the next one costs nothing. With Overclock in its place the Machine is no better than Blood
  const PATH = { 2: 2, 3: 1, 4: 0, 5: 2 }, FAITH = 'machine', TENETS = { 2: 0, 3: 0, 4: 2, 5: 0 };
  // pre: the lines of Ages 1-2 that turn into guns (g) and tanks (t) in Age 3; G: the gun buildings by Age; cheap: soldiers to sell first once the army is full
  const R = {
    human: { g: [0, 'range', 'marksrange', 'mortarpit', 'rocketbat', 'foundry'], t: [0, 'stables', 'cavyard', 'depot', 'armorworks', 'ossuaryworks'], n1: 2, n2: 5,
      cheap: ['riflecamp', 'raiderdugout', 'mgschool', 'mechdepot', 'breacherschool', 'firebase', 'coilworks', 'pulselab', 'cloister', 'templarcommandery'], like: { range: 1.6, marksrange: 2, atsection: 1.6, atgmpost: 2.2, reliquary: 2 } },
    orc: { g: [0, 'howlingden', 'bombden', 'lobberpit', 'rhinopens', 'bombardforge'], t: [0, 'tuskbackpens', 'goretuskpens', 'mammothpens', 'steelhidepens', 'behemothpens'], n1: 2, n2: 5,
      cheap: ['trenchden', 'hailgunnest', 'shockpit', 'serumden', 'rocketyard', 'furnacealtar', 'howlaltar', 'steelhidepit', 'bloodden', 'furnaceyard'], like: { howlingden: 1.8, bombden: 2, chargespearpit: 1.4, breachspearpit: 2.2, bloodlancepit: 2 } },
    elf: { g: [0, 'marksmanglade', 'windrifleglade', 'stargrove', 'mirrorgrove', 'starcallergrove'], t: [0, 'elkpaddock', 'moonpaddock', 'skimmeryard', 'lumenskimmeryard', 'starskimmeryard'], n1: 3, n2: 5,
      cheap: ['aetherrange', 'windcourt', 'shardglade', 'rootgrove', 'lumenrange', 'lumencourt', 'shardstormglade', 'tempestspire', 'bramblegrove', 'stormspire', 'starrange', 'starcourt'], like: { marksmanglade: 2, windrifleglade: 2, sunlanceglade: 1.6, lanceglade: 2.2, starlanceglade: 2 } },
    dwarf: { g: [0, 'boltworks', 'volleyworks', 'howitzerworks', 'railhowitzerworks', 'driverforge'], t: [0, 'rampens', 'ramstables', 'crawlerworks', 'boreworks', 'landshipworks'], n1: 1, n2: 5,
      cheap: ['riflehall', 'crankworks', 'hammerforge', 'railhall', 'autogunworks', 'sparkrunehall', 'stormrunehall', 'drillforge', 'corehall', 'gatlingforge'], like: { volleyworks: 2, howitzerworks: 1.6, trenchmortarworks: 0.6, railhowitzerworks: 1.6, driverforge: 1.5, gunfoundry: 1.4, railfoundry: 2.2, corefoundry: 2 } }
  }[race];
  // mobile anti-air by Age: it goes with the army, stationary flak stands 900 behind the front (live-guns-my4frf39: 67 flak shot nothing, twenty depots of air-defense tracks turned the match)
  const FK = { human: ['flakgarage', 'addepot', 'hosannachancel'], orc: ['scrapflakyard', 'rocketflakyard', 'emberflakforge'], elf: ['aetherbowglade', 'skylanceglade', 'sentinelspire'], dwarf: ['steamflakworks', 'deepflakworks', 'coreflakforge'] }[race];
  const base = [null, { foot: 0.8, mob: 0.18, guns: 0.02 }, { foot: 0.7, mob: 0.23, guns: 0.07 }, { mob: 0.54, guns: 0.28, foot: 0.18 }, { mob: 0.62, guns: 0.26, foot: 0.12 }, { mob: 0.64, guns: 0.28, foot: 0.08 }]; // units cost nothing once the hall stands: what counts is the strength of a place in the army, so tanks before anti-tank teams
  return {
    path: PATH, faithAt: 232, warAt: 232, ageAt: [0, 130, 270, 400, 600], council: [0, 2, 4, 6, 8, 10], temple: [0, 2, 3, 5, 7, 10],
    faith: FAITH, tenets: TENETS,
    perks: ['plunder', 'economy', 'academy', 'ranges', 'gunnery', 'mounted', 'edge', 'volley', 'drill', 'spotters', 'medics'], hero: 'aura', heroes: [0, null, ['aura'], ['aura'], ['aura', 'champion'], ['aura', 'champion']], heroGap: 20,
    heroUps: [0, 1, 2, 3, 5, 6], heroVal: { a_dmg: 16, a_rof: 13, a_dr: 13, a_regen: 9, a_radius: 9 }, strikes: [0, 0, 0, 0, 0, 1], strikeKey: 'plasmacannon',
    mix: base.slice(), level: { aa: 0.9 }, like: Object.assign({ flaktrack: 2, adtrack: 2, hosanna: 2, orc_scrapflak: 2, orc_rocketflak: 2, orc_emberflak: 2, elf_aetherbow: 2, elf_skylance: 2, elf_sentinel: 2, dwf_steamflak: 2, dwf_deepflak: 2, dwf_coreflak: 2 }, R.like),
    share: [0, 0.03, 0.12, 0.18, 0.3, 0.42], navy: { max: 8, k: 1.15, 1: {}, 2: { war: 1, sub: 1 }, 3: { sub: 3, war: 1 }, 4: { sub: 5, war: 1 }, 5: { sub: 5, war: 1 } },
    list: a => a === 1 ? [['doc', 'treasury', [0, 3]]] : a === 2 ? [['doc', 'treasury', [0, 3]], ['doc', 'armory', [6, 3]], ['doc', 'drill', [2]]]
      : a === 3 ? [['doc', 'treasury', [0, 13]], ['doc', 'armory', [6, 8, 3]], ['doc', 'drill', [2, 14]], ['lv', 'mob', 2]]
      : [['doc', 'treasury', [9]], ['doc', 'armory', a > 4 ? [6, 12, 8, 3] : [6, 8, 3]], ['doc', 'drill', [2, 14, 11]], ['lv', d => d.arty && d.cat === 'defense' && d.age === a, a === 4 ? 2 : 3], ['doc', 'treasury', [9, 0, 13, 11]], ['lv', 'mob', a === 4 ? 2 : 4],
         ['lv', d => d.arty && d.cat === 'defense' && d.age === a, a === 4 ? 3 : 7], ['lv', 'guns', a === 4 ? 2 : 4], ['doc', 'drill', [2, 14, 11, 10]], ['doc', 'armory', a > 4 ? [6, 12, 8, 3, 9, 4, 0] : [6, 8, 3, 9]], ['lv', 'mob', a === 4 ? 3 : 8]],
    turn(me) {
      const m = me.memo, t = me.t, a = me.age;
      if (m.age !== a) { m.age = a; m.ageAt = t; }
      const F = me.fight, foeV = me.foe, inAge = t - m.ageAt, front = me.front; m.fr = m.fr == null ? front : m.fr * 0.95 + front * 0.05; // about the last 40 s
      const no = () => /supply|Material|orders/.test(me.why || '');
      let kept = 0; const save = v => { kept = Math.max(kept, v); me.save(Math.min(me.mat, kept)); }; // (the largest wish of this turn counts)
      if (a === 1 && me.researching && !m.fw) { m.fw = 1; me.tune({ faithAt: 0, warAt: 0 }); } // temple and council while Age 2 is on its way: then they cost it no time
      // ---- the next Age first: four fifths of all that comes in is put aside for it while the line holds; until it is ordered only the first batteries, the refits and anti-air go before
      const free = () => me.mat - (m.sv || 0);
      if (a >= 3 && a < 5 && !me.researching) {
        const c = me.ageCost(), safe = !me.hot && front > 0.32 && F.ratio > 0.55 && me.units > me.cap * 0.5;
        const wait = me.count(b => b.age < a && b.refit != null && b.ready && !b.busy && (b.arty || (b.cat === 'spawner' && ['mob', 'guns'].includes(b.group))));
        if (safe) { m.uns = 0; if (inAge > (wait ? 40 : a === 3 ? 12 : 24)) m.sv = Math.min(me.mat, c, (m.sv || 0) + me.income * 2 * (a === 3 ? 0.8 : 0.75)); else m.sv = 0; }
        else if ((m.uns = (m.uns || 0) + 1) > 2) { if (m.sv > 3000 && t > (m.unL || 0)) { m.unL = t + 60; me.log('the line is not safe (front ' + front + ', ratio ' + F.ratio + ', units ' + me.units + '): the army before the next Age'); } m.sv = Math.min(me.mat, (m.sv || 0) * 0.8); }
        if (safe && me.mat >= c && inAge > 12 && me.ageUp()) { m.sv = 0; me.log('Age ' + (a + 1) + ' ordered, ' + Math.round(inAge) + ' s after the last: income ' + Math.round(me.income)); }
        else if (m.sv > 0) save(m.sv);
        if (a === 4 && wait && inAge < 14 && !me.hot) save(me.mat); // (the chest is for the refits, not for Expert to order Age 5 with)
      } else m.sv = 0;
      // ---- opening: the counting house and its +20% income right after the first quarries (300 Material for +30% income)
      if (a === 1 && t > 10 && !m.tre) {
        const d = me.docs('treasury');
        if (!d) { if (me.count('income') >= 6) { if (me.mat < 200 || !me.build('treasury')) save(me.mat); } }
        else if (!d.picks.includes(0)) { const b = me.blds('treasury')[0]; if (b && b.ready && !me.doctrine('treasury', 0)) save(Math.min(me.mat, d.cost)); }
        else { m.tre = 1; me.log('counting house and its income doctrine stand'); }
      }
      // ---- perks: +25% health and damage for every tank costs no more than two of them; the slots stood empty for a minute after each Age
      if (a >= 3 && (a > 3 || me.researching) && inAge > 2 && !me.hot && me.slots() > 0 && t < m.ageAt + 170) {
        const k = me.plan.perks.find(k => !me.perks.includes(k)); if (k) { const c = me.perkPrice(k); if (me.mat >= c) me.perk(k); else if (!me.researching && inAge < 70) save(me.mat); }
      }
      m.ap = a >= 5 || (a === 4 && (foeV.age < 5 || race === 'dwarf' || foe === 'elf'));
      // ---- the sky: works for anti-air tracks by the share of the enemy's army that flies and by what aircraft kill of ours. They come before batteries when it is serious
      const lv = m.lv || 0, dom = me.army.total / (foeV.ground + foeV.air + 1), nFK = me.count(b => FK.includes(b.key)); let wFK = a < 3 ? 0 : [[0, 2, 4, 7], [0, 3, 8, 14], [0, 4, 10, 16]][a - 3][lv], skyFirst = false;
      m.dom = m.dom == null ? dom : m.dom * 0.93 + dom * 0.07; // about the last half minute
      if (a === 5 && inAge > 60 && me.units > me.cap * 0.9 && m.dom > 1.7) { // the field is won and every place in the army taken: anti-air tracks cannot take a base, tanks and guns can
        wFK = Math.ceil(wFK * (m.dom > 2.6 ? 0.25 : 0.5)); if (nFK > wFK && !me.hot && t >= (m.fkO || 0)) { m.fkO = t + 4; const x = me.blds(b => FK.includes(b.key) && b.ready && !b.busy).sort((p, q) => p.age - q.age || p.level - q.level)[0]; if (x && me.sell(x.id) && !m.fkL) { m.fkL = 1; me.log('the field is won (' + m.dom.toFixed(1) + ' to 1): anti-air works make way for tanks and guns'); } }
      }
      if (a >= 3 && !me.hot && lv > 0 && t >= (m.fkT || 0)) {
        const o = me.blds(b => FK.includes(b.key) && b.refit != null && b.ready && !b.busy)[0], c = me.cost(FK[a - 3]); m.fkT = t + 1.5;
        if (o) { if (me.mat > o.refit) me.refit(o.id); else if (lv > 1) { save(me.mat); skyFirst = true; } }
        else if (nFK < wFK && (lv > 1 || free() >= c)) {
          skyFirst = lv > 1; if (me.mat < c) { if (lv > 1 && !me.researching) save(me.mat); }
          else { let k = 0; while (k < 3 && nFK + k < wFK && me.mat >= c && me.build(FK[a - 3])) k++; if (k && nFK + k >= wFK) me.log('the sky, threat ' + lv + ': ' + (nFK + k) + ' works for anti-air tracks');
            if (!k && /room/i.test(me.why || '')) { const x = me.blds(b => b.ready && !b.busy && (b.key === 'flak' || b.key === 'balloongun' || R.cheap.includes(b.key) || (b.group === 'guns' && b.age < a))).sort((p, q) => p.age - q.age || p.paid - q.paid)[0]; if (x) me.sell(x.id); } }
        }
      }
      if (a >= 4 && t >= (m.flkS || 0)) { m.flkS = t + 5; // (obsolete now, so Expert cannot build it again: half its price back)
        const l = me.blds(b => (b.key === 'flak' || b.key === 'balloongun') && b.ready).sort((p, q) => p.x - q.x), keep = 2; if (l.length > keep && me.near === 0) { let k = 0; for (const b of l.slice(0, Math.min(5, l.length - keep))) if (me.sell(b.id)) k++; if (k && !m.flkL) { m.flkL = 1; me.log('stationary flak sold, it stands far behind the front'); } } }
      // ---- supply ahead of the halls: a hall that lacks supply only orders one plant, and nothing else until that stands (10 s for five halls)
      if (a >= 3 && !me.hot && t >= (m.spT || 0)) {
        m.spT = t + 2; const L = me.blds(b => b.supply && !b.ready), pend = L.reduce((q, b) => q + b.supply, 0), dr = [0, 0, 0, 6, 8, 10][a], halls = Math.min(5, Math.floor(me.mat / me.cost(R.t[a]))); // (more halls than that a few seconds cannot take)
        if (halls >= 1 && L.length < 3 && me.supply + pend - me.demand < 4 + dr * halls && me.mat > me.cost(R.t[a]) * 0.8) me.build('supply');
      }
      // ---- the lines of the next Age: laid while the next Age is on its way (the money is free then), so its guns and tanks are there from the first second
      if (me.researching && a < 5 && !me.hot && t >= (m.nextL || 0)) {
        const ng = me.count(b => b.key === R.g[a]), nt = me.count(b => b.key === R.t[a]), wg = [0, R.n1, R.n2, 7, 7][a], wt = [0, 2, 4, 7, 9][a];
        const k = ng < wg && (ng <= nt || nt >= wt) ? R.g[a] : nt < wt ? R.t[a] : null;
        if (k && me.mat > me.cost(k) * 1.1) { if (me.build(k)) m.nextL = t + 2; }
      }
      // ---- guns: at the unit cap Expert builds none (too cheap a unit), so the plan keeps their share of the output itself
      if (a >= 3 && inAge > 12 && !me.hot && !me.researching && t >= (m.nextG || 0)) {
        const p = me.prod, w = me.plan.mix[a].guns, A = me.army; if ((p.guns || 0) < (p.total || 1) * w && (A.guns || 0) < (A.total || 1) * ((m.gHi || 0.5) - 0.12) && me.count('guns') < 12 && free() > me.cost(R.g[a]) * 1.05) { if (me.build(R.g[a])) m.nextG = t + (a === 3 ? 4 : 6); }
      }
      // ---- the oldest buildings fill every free place first, and they are the soldiers'. From Age 3 on their halls make way for tanks and guns (live-guns-my4fjuks: nine blade halls of
      // level 8 sold at second 598, the army was worth 54k then, 96k 20 s later, 225k after a minute). Anti-tank teams stay
      if (a >= 3 && inAge > [0, 0, 0, 40, 12, 8][a] && t >= (m.nextS || 0) && !me.hot) {
        m.nextS = t + 4; const p = me.prod, AT = b => /atsection|atgmpost|reliquary|chargespearpit|breachspearpit|bloodlancepit|sunlanceglade|lanceglade|starlanceglade|gunfoundry|railfoundry|corefoundry/.test(b.key);
        const l = me.blds(b => b.cat === 'spawner' && b.group === 'foot' && !b.special && !AT(b) && b.ready && !b.busy).sort((x, y) => x.age - y.age || x.prod / x.level - y.prod / y.level), keep = [0, 0, 0, 4, 1, 0][a];
        if (l.length > keep && me.units > me.cap * (a === 3 ? 0.95 : 0.85) && (p.mob || 0) + (p.guns || 0) > [0, 0, 0, 300, 600, 1200][a]) for (const b of l.slice(0, a === 3 ? 1 : 2)) if (me.sell(b.id)) { m.sold = (m.sold || 0) + 1; if (m.sold < 3 || m.sold % 5 === 0) me.log('soldiers make way: sold ' + b.key + ' (' + m.sold + ')'); }
      }
      if (a >= 3 && m.wA !== a) { m.wA = a; me.tune({ worth: { 'level:foot': a === 3 ? 0.35 : 0.15, 'level:guns': [0, 0, 0, 0.8, 0.35, 1.2][a], 'level:mob': [0, 0, 0, 0.9, 0.5, 1.4][a], 'level:def': a === 4 ? 0.4 : 1 } }); }
      // ---- their strike goes for our war council and the schools beside it (supply and arms aim there): with it fall the doctrine and all its tactics. One missile defense beside it early in
      // Age 4 (a silo takes 119 s to build and 220 s more to its first missile), a second one when a silo is seen, a veil over it in Age 5
      const co = me.blds(b => b.war)[0], isStk = b => /icbmsilo|orbital|plasmacannon/.test(b.key || '');
      if (a >= 4 && co && !me.hot && inAge > (a === 4 ? 14 : 25) && t >= (m.gdT || 0)) {
        m.gdT = t + 4; const near = (b, r) => Math.hypot(b.x - co.x, b.y - co.y) < r, seen = foeV.blds.some(isStk), k = a === 5 ? 'veilgen' : 'abm', r = a === 5 ? 320 : 140, n = me.blds(b => (a === 5 ? b.veil : b.abm) && near(b, r)).length, c = me.cost(k);
        if (n < (a === 5 ? 1 : seen || foeV.age >= 5 ? 2 : 1)) {
          if (me.mat < c) { if (inAge > 40 && seen) { save(me.mat); m.hold = t + 5; } }
          else {
            let ok = false; for (const d of a === 5 ? [120, 190, 260] : [70, 95, 125]) for (let i = 0; i < 10 && !ok; i++) { ok = me.build(k, { x: Math.round(co.x + d * Math.cos(i * 0.628)), y: Math.round(co.y + d * Math.sin(i * 0.628)) }); if (!ok && no()) i = 99; }
            if (!ok && !no()) { const v = me.blds(b => ['mob', 'air', 'foot'].includes(b.group) && b.ready && !b.busy && near(b, r - 6)).sort((x, y) => (x.group === 'foot' ? 1 : 0) - (y.group === 'foot' ? 1 : 0) || x.paid - y.paid)[0]; if (v && me.sell(v.id)) ok = me.build(k, { x: v.x, y: v.y }); }
            if (ok) { m.gd = (m.gd || 0) + 1; if (m.gd < 4) me.log(k + ' beside our war council'); } else m.gdT = t + 14;
          }
        }
      }
      // ---- our own strike goes for theirs: war council 7, schools 4, the rest little; missile defense and veils near the mark count against it
      const stk = me.blds(b => b.strike && b.ready)[0];
      if (stk && a === 5 && stk.up != null && !stk.busy && inAge > 40 && me.mat > stk.up + (m.dom > 1.25 ? 15000 : 40000) && me.upgrade(stk.id) && !m.stL) { m.stL = 1; me.log('riches into the strike building: a salvo comes 10% sooner with every level'); }
      if (stk && t >= (m.aimT || 0)) {
        m.aimT = t + 8; const L = foeV.blds, R1 = stk.key === 'bomberwing' ? 45 : stk.key === 'icbmsilo' ? 105 : 85, dd = (p, q) => Math.hypot(p.x - q.x, p.y - q.y), val = b => b.cat === 'support' ? (/council|staffcollege|generalstaff|jointcommand|warconclave/.test(b.key || '') ? 7 : 4) : b.cat === 'spawner' || b.cat === 'econ' ? 0.6 : 0.2; let best = null, bv = 5;
        for (const c of L) { if (c.cat === 'hq') continue; let v = 0; for (const o of L) if (o.cat !== 'hq' && dd(o, c) < R1) v += val(o); if (stk.key === 'icbmsilo') for (const g of L) if (g.abm && dd(g, c) < 150) v *= 0.4; if (a === 5) for (const g of L) if (g.veil && dd(g, c) < 390) v *= 0.6; if (v > bv) { bv = v; best = c; } }
        if (a === 5 && inAge > 70 && stk.key !== 'icbmsilo' && (m.dom > 1.25 || t > 1050)) { const h = L.find(c => c.cat === 'hq') || { x: wide - 460 - DX, y: 368, key: 'HQ' }; best = { x: h.x, y: h.y, key: 'their HQ' }; } // the field is ours: three salvos take a whole HQ
        const mk = best ? Math.round(best.x) + ',' + Math.round(best.y) : 'auto'; if (mk !== m.mark && me.aim(stk.id, best ? { x: Math.round(best.x), y: Math.round(best.y) } : null)) { m.mark = mk; if ((m.marks = (m.marks || 0) + 1) < 4) me.log(stk.key + ' marked at ' + mk + (best ? ' (' + best.key + ')' : '')); }
      }
      // ---- a war chest for the new Age: refitting costs the price difference times every level bought, and until it is done shells and tank guns of the old Age bounce off. So levels stay at 3 in
      // Age 4, in the last seconds of the research Expert keeps only small change, and on the first second of the new Age batteries, tank halls and the rest are refitted all together
      if (me.researching) { if (!m.resT) m.resT = t; } else m.resT = 0;
      const eta = m.resT ? [0, 45, 55, 70, 90][a] - (t - m.resT) : 0, chest = me.researching && a >= 3 && eta < (a === 3 ? 34 : 60) && !me.hot && front > 0.36 && F.ratio > 0.7 && me.units > me.cap * 0.8;
      if (chest) { save(Math.max(0, me.mat - 500)); if (m.chA !== a) { m.chA = a; me.log('war chest for Age ' + (a + 1) + ', ' + Math.round(eta) + ' s to go'); } }
      if (a >= 3 && inAge < 100 && !me.hot) {
        const rank = b => b.arty ? 0 : b.group === 'mob' ? (FK.includes(b.key) ? (m.lv > 1 ? 1 : 3) : 1) : b.group === 'guns' ? 2 : 5;
        const l = me.blds(b => b.age < a && b.refit != null && b.ready && !b.busy && (b.arty || (b.cat === 'spawner' && ['mob', 'guns'].includes(b.group)))).sort((x, y) => rank(x) - rank(y) || x.refit - y.refit); let k = 0;
        for (const b of l) { if (k >= 10) break; if (me.mat < b.refit) { if (inAge < 40 && rank(b) < 2 && b.refit < 9000) save(me.mat); break; } if (me.refit(b.id)) k++; }
        if (k && m.cvA !== a) { m.cvA = a; me.log('Age ' + a + ': ' + k + ' works refitted at once, ' + l.length + ' waiting, bank ' + Math.round(me.mat)); }
      }
      // ---- the commander's upgrades: everybody around him hits 25% harder and faster, takes 15% less, the enemy there does 15% less damage. All of them cost 38k together
      if (t >= (m.huT || 0) && !me.hot && (a === 5 ? inAge > 5 && me.mat > 9000 : a === 4 && me.researching && me.mat > 15000)) {
        m.huT = t + 2; let n = 0; const L = ['a_exalt', 'a_dread', 'a_dmg', 'a_rof', 'a_dr', 'a_radius', 'a_rally', 'a_last', 'a_regen', 'a_guard', 'a_pen'].concat(a === 5 && me.mat > 45000 ? ['c_legend', 'c_hp', 'c_dmg', 'c_rof', 'c_armor', 'c_undying', 'c_bulwark', 'c_terror', 'c_leech', 'c_wide', 'c_stand', 'c_range'] : []);
        for (const k of L) { while (n < 3 && !me.canHeroUp(k) && me.heroUp(k)) n++; if (n >= 3) break; }
        if (n) { m.hu = (m.hu || 0) + n; if (m.hu === n) me.log('riches into the commander: his upgrades'); }
      }
      // ---- riches of the last Age: levels for the park, +30% damage and health each, up to 10 (depth-6: 694k lay in the bank while the front stood still)
      if (a === 5 && inAge > 15 && t >= (m.lvT || 0) && !me.hot && me.mat > 9000) {
        m.lvT = t + 2; let k = 0, left = me.mat - 5000;
        for (const b of me.blds('arty').filter(b => b.ready && !b.busy && b.age === a && b.up != null).sort((p, q) => p.level - q.level || q.x - p.x)) { const c = b.up; if (k >= 9 || left < c) break; if (me.upgrade(b.id)) { k++; left -= c; } }
      }
      if (a === 5 && inAge > 40 && t >= (m.suT || 0) && !me.hot && me.mat > 60000) { m.suT = t + 5; const b = me.blds(b => b.supply && b.ready && !b.busy && b.up != null && b.age === a && b.level < 4).sort((p, q) => q.level - p.level)[0]; if (b && me.mat > b.up + 40000) me.upgrade(b.id); } // (a plant of level 3 stands for two: room for batteries)
      if (a === 5 && t >= (m.riT || 0) && !me.hot && me.mat > 14000) { // the last Age has nothing left to save for: halls to Age 5, then levels for what wins
        m.riT = t + 6; let k = 0;
        for (const b of me.blds(b => b.cat === 'spawner' && !b.special && ['mob', 'guns'].includes(b.group) && b.ready && !b.busy).sort((p, q) => p.age - q.age || p.level - q.level)) {
          if (k >= 5) break; const c = b.age < a ? b.refit : b.up; if (c == null || me.mat < c + 6000) continue; if (b.age < a ? me.refit(b.id) : me.upgrade(b.id)) k++; }
      }
      // ---- the gun park, on the front edge of the base. With ranges, the defense school and its own tactics it reaches 0.47 of the field in Age 3, 0.6 in Age 4 and 0.8 in Age 5.
      // at(k): how far forward the line may stand for a battery with k times its own reach to hit it; as shares of the field these are the limits of the first tournament (0.42, 0.53, 0.52, 0.56, 0.6), moved with the guns' reach and the field
      const N = me.blds('arty'), old = N.find(b => b.ready && b.age < a && !b.busy), key = [0, 'trebuchet', 'siegemortar', 'howitzer', 'sph', 'choirbat'][a], cost = me.cost(key), did = F.byMe.artyB || 0, tanks = /^tanks/.test(m.mode || '');
      const pays = did > N.length * cost * 0.35; // a minute of its work is worth more than a third of its price: more of them
      const at = k => (724 + DX + k * range(key)) / wide;
      const want = a === 2 ? (inAge > 60 && m.fr < at(1.07) ? 3 : 0) : a === 3 ? (m.fr < at(1.44) ? 6 : 3) + (m.fr < at(1.39) && pays ? 3 : 0) + (me.researching && m.fr < at(1.58) ? me.mat > 9000 ? 8 : 4 : 0) : a >= 4 ? (a === 4 ? 12 : 16) + (tanks ? 4 : 0) + (pays && m.fr < at(a === 4 ? 1.32 : 1.03) ? 6 : 0) + (a === 5 && me.mat > 20000 ? 6 : 0) + (a === 4 && me.researching && me.mat > 25000 ? 4 : 0) : 0;
      const rich = (N.length < [0, 0, 0, 6, 10, 0][a] ? me.mat : free()) > cost * 1.05, saving = !me.researching && a < 5 && me.mat > 0.45 * me.ageCost() && N.length >= [0, 0, 0, 5, 10][a]; // the next Age is half paid: it comes first
      if (want && inAge > 8 && !me.hot && !skyFirst && t >= (m.hold || 0)) {
        if (old && a >= 3) { if (old.refit != null) { if (me.mat >= old.refit) me.refit(old.id); else if (!me.researching) save(me.mat); } }
        else if (N.length < want && t >= (m.nextB || 0) && !saving) {
          if (!rich) { if (N.length < [0, 0, 0, 5, 10, 14][a] && !me.researching && t > (m.svB || 0)) { save(me.mat); if (!m.svS) m.svS = t; if (t - m.svS > 16) { m.svS = 0; m.svB = t + 14; } } }
          else {
            let ok = false; const X = [724 + DX, 636 + DX, 548 + DX, 460 + DX], Y = [[368, 248, 488, 128, 608], [308, 428, 188, 548, 88, 648]];
            for (let c = 0; c < 4 && !ok; c++) for (const y of Y[c & 1]) { if (me.build(key, { x: X[c], y })) { ok = true; break; } if (no()) { c = 9; break; } }
            if (!ok && !no()) for (let c = 0; c < 6 && !ok; c++) for (let y = 88; y <= 648; y += 40) if (me.build(key, { x: 724 + DX - 44 * c, y })) { ok = true; break; }
            if (ok) { m.svS = 0; m.nextB = t + (me.mat > 6 * cost ? 0 : 2); m.built = (m.built || 0) + 1; if (m.built < 7 || m.built % 5 === 0) me.log('battery ' + (N.length + 1) + '/' + want + ' front ' + front); }
            else if (!no()) { m.nextB = t + 6; const x = me.blds(b => b.ready && !b.busy && b.x > 500 + DX && (R.cheap.includes(b.key) || (b.cat === 'defense' && !b.arty && !b.abm && !b.veil && b.age < a) || (a === 5 && b.key === 'samsite') || (a === 5 && b.supply && b.level === 1 && me.supply - me.demand > 130))).sort((p, q) => p.age - q.age || p.paid - q.paid)[0]; if (x && me.sell(x.id)) me.log('the gun park needs room: sold ' + x.key); }
          }
        }
      }
      if (a >= 3 && N.length >= 2 && !me.hot && t >= (m.nextD || 0)) { m.nextD = t + 4; // the defense school: reach first, then rate and weight of fire
        const d = me.docs('bastion'), kb = [0, 'engineers', 'engcorps', 'fortbureau', 'defcommand', 'sanctum'][a];
        if (!d) { if (me.mat > me.cost(kb) * 1.1) me.build(kb); }
        else { const i = [2, 10, 3, 1, 14].find(i => d.offer.includes(i)), b = me.blds('bastion')[0]; if (b && b.age < a && b.refit != null && me.mat > b.refit * 1.3) me.refit(b.id); else if (i != null && d.room > 0 && (i === 2 && N.length >= 5 ? me.mat : free()) > d.cost * 1.2) { if (me.doctrine('bastion', i)) me.log('defense school doctrine ' + i); } else if (b && b.up != null && b.level < a + 1 && N.length >= 8 && free() > 3 * b.up) me.upgrade(b.id); } }
      if (a === 5 && N.length >= 6 && !m.eye && t >= (m.eyeT || 0)) { m.eyeT = t + 6; if (me.count(b => b.key === 'augur')) m.eye = 1; else { const o = me.blds(b => b.key === 'satlink' && b.refit != null)[0]; if (o ? me.mat > o.refit && me.refit(o.id) : me.mat > me.cost('augur') && me.build('augur')) { m.eye = 1; me.log('the Augur spire: eyes over their base for the long guns'); } } }
      // ---- loadouts: at the cap +55% health and +35% damage a unit is the best buy there is, once the next Age is paid
      if (a >= 4 && t >= (m.kitT || 0)) {
        m.kitT = t + 4; const on = m.kit ? me.mat > 1500 : a === 5 ? me.mat > 6000 : me.researching ? me.mat > 4000 : false; if (!!m.kit !== on) { m.kit = on; me.log(on ? 'elite loadouts' : 'loadouts off: Material short'); }
        // gun units with armor-piercing rounds (Guided shells 700, Penitent shot 1400, a dwarf's twice that; 2.4 times the damage and x1.5 against heavy armor; a fifth of the unit's price) kill tanks from three times a tank's
        // reach, plain ones and the elite loadout cannot even scratch them: as large a share of the gun halls as their army is machines
        const K = foeV.kinds, mach = ((K.mob || 0) + (K.ship || 0)) / ((K.mob || 0) + (K.ship || 0) + (K.foot || 0) + (K.guns || 0) + 1), G = me.blds(b => b.cat === 'spawner' && b.group === 'guns' && b.age === a && b.ready), nAP = Math.round(G.length * Math.max(0, Math.min(1, (mach - 0.15) / 0.38)) * (m.ap ? 1 : 0.5));
        if (nAP !== m.nAP && (m.apL || 0) < 5 && (nAP === 0) !== !m.nAP) { m.apL = (m.apL || 0) + 1; me.log('armor-piercing rounds for ' + nAP + ' of ' + G.length + ' gun halls (' + Math.round(100 * mach) + '% machines)'); } m.nAP = nAP;
        let k = 0; G.forEach((b, i) => { const w = i < nAP ? 1 : on ? 2 : 0; if (k < 5 && (b.kit || 0) !== w && me.kit(b.id, w)) k++; });
        for (const b of me.blds(b => b.cat === 'spawner' && ['mob', 'foot'].includes(b.group) && b.age === a && b.ready)) { if (k >= 7) break; const w = on ? me.kits(b.id).length : 0; if (b.kit !== w && me.kit(b.id, w)) k++; }
      } else if (a === 3 && (me.researching || race === 'dwarf') && t >= (m.kitT || 0)) { // the next Age is paid and the army is full: better tanks for the places there are (+55% health, +35% damage)
        m.kitT = t + 4; const on = me.researching && me.mat > (chest ? 22000 : 7000) && me.units > me.cap * 0.9; let k = 0;
        // a dwarf's siege howitzer: penetration 50, the clan's veterans 80; Age 3 tanks have 60 (human) and 69 (dwarf), 48 (orc) and 30 (elf): only against the first two the loadout decides whether it hurts them at all
        if (race === 'dwarf' && (foe === 'human' || foe === 'dwarf')) { const K = foeV.kinds, mach = (K.mob || 0) / ((K.mob || 0) + (K.foot || 0) + (K.guns || 0) + 1), w = mach > 0.33 && me.mat > 900 ? 2 : 0; for (const b of me.blds(b => b.key === 'howitzerworks' && b.ready)) { if (k >= 4) break; if ((b.kit || 0) !== w && me.kit(b.id, w)) { k++; if (w && !m.k3) { m.k3 = 1; me.log('siege howitzers in the elite loadout: their shells pierce tanks now (' + Math.round(100 * mach) + '% machines)'); } } } }
        for (const b of me.blds(b => b.cat === 'spawner' && b.group === 'mob' && b.age === a && b.ready && !FK.includes(b.key))) { if (k >= 5) break; const w = on ? me.kits(b.id).length : 0; if ((b.kit || 0) !== w && me.kit(b.id, w)) k++; }
      }
      if (t < (m.next || 0)) return; m.next = t + 20;
      // ---- the screen by what the enemy fields
      if (a >= 3) {
        const K = foeV.kinds, ship = K.ship || 0, gnd = (K.mob || 0) + (K.foot || 0) + (K.guns || 0) + ship + 1, mob = ((K.mob || 0) + ship) / gnd, air = foeV.air / (gnd + foeV.air), mix = Object.assign({}, base[a]);
        const mode = mob > 0.45 ? 'tanks' : mob < 0.25 ? 'soldiers' : 'mixed';
        // gun units cannot even aim at tanks of their Age (penetration 80 against 400-575): against tanks the emplacements shoot and tanks hold the line; against soldiers a third guns
        const dw = race === 'dwarf' ? 0.1 : race === 'elf' ? 0.06 : 0; // (its rail howitzers and mass drivers outshoot tanks at any range)
        if (mode === 'tanks') Object.assign(mix, a === 3 ? { guns: 0.15, mob: 0.63, foot: 0.22 } : m.ap ? { guns: 0.3 + dw, mob: 0.61 - dw, foot: 0.09 } : { guns: 0.1, mob: 0.76, foot: 0.14 });
        if (ship > 0.35 * gnd && a >= 4) Object.assign(mix, { guns: 0.5, mob: 0.42, foot: 0.08 }); // ships: only guns, aircraft and ships reach them
        if (mode === 'soldiers') Object.assign(mix, a === 3 ? { guns: 0.35, mob: 0.55, foot: 0.1 } : { guns: 0.36, mob: 0.58, foot: 0.06 });
        me.plan.mix[a] = mix; if (m.mode !== mode + a) { m.mode = mode + a; me.log('their ground army: ' + mode + ' (' + Math.round(100 * mob) + '% machines), air ' + Math.round(100 * air) + '%'); }
        // the tactic of the next Age by what stands against us: tanks -> Concrete breakers and All-seeing battery, soldiers -> Cluster shells and Bells without end (wide blasts hit four times as many)
        if (a < 5 || !m.p5) { const so = mode === 'soldiers', p4 = so ? 1 : 0, p5 = so ? 1 : 2; if (a === 5) m.p5 = 1; if (me.plan.path[4] !== p4 || me.plan.path[5] !== p5) { me.tune({ path: { 4: p4, 5: p5 } }); me.log('tactics for Ages 4-5: ' + (so ? 'Rolling barrage, wide blasts for soldiers' : 'Concrete breakers and All-seeing battery for tanks')); } }
        // gun units stand far back and outlive the tanks, so at the full army they pile up. With 5 batteries and 64-81% of them the army was rolled over (dwarf v mob, guns-3); behind 22 batteries 46-66% won twice
        // against massed tanks and did half of the work (guns-6: 640k of 1236k, 154k lost): the limit goes by the number of batteries
        const A = me.army, gs = (A.guns || 0) / (A.total || 1), gh = me.blds(b => b.group === 'guns' && b.ready && !b.busy).sort((x, y) => x.age - y.age || x.level - y.level);
        m.gHi = (mode === 'tanks' ? 0.5 : mode === 'mixed' ? 0.55 : 0.62) + (N.length >= 12 ? 0.1 : 0); if (gs > m.gHi && me.units > me.cap * 0.93 && gh.length > (a === 5 ? 5 : 4) && me.sell(gh[0].id)) { m.gs = (m.gs || 0) + 1; if (m.gs === 1 || m.gs % 4 === 0) me.log('gun units ' + Math.round(100 * gs) + '% of the army against ' + mode + ': sold ' + gh[0].key); }
        const sky = Math.max(air, F.lost > 2000 ? (F.byFoe.air || 0) / F.lost : 0), was = m.lv || 0, now = sky > 0.45 ? 3 : sky > 0.26 ? 2 : sky > 0.12 ? 1 : 0;
        m.lv = now >= was ? now : t > (m.lvD || 0) ? was - 1 : was; if (now >= was) m.lvD = t + 60; else if (m.lv < was) m.lvD = t + 40; // up at once, down slowly
        mix.aa = [0, 0.08, 0.2, 0.32][m.lv]; mix.fighter = [0, 0.02, 0.05, 0.08][m.lv]; me.plan.mix[a] = mix;
        if (m.lv !== was) me.log('air threat ' + m.lv + ' (' + Math.round(100 * sky) + '%)');
        me.tune({ level: { aa: a === 3 ? 0.35 : 0.3 } });
      }
      if (F.lost > 1500 && (m.logT || 0) < t - 60) { m.logT = t; const top = o => Object.entries(o).sort((x, y) => y[1] - x[1]).slice(0, 4).map(([k, v]) => k + ' ' + Math.round(v / 100) / 10).join(' '), P = me.prod, A = me.army; me.log('front ' + front + ' arty ' + N.length + ' value/unit ' + Math.round(A.total / Math.max(1, me.units)) + ' | by me: ' + top(F.byMe) + ' | by foe: ' + top(F.byFoe)); }
    }
  };
} };
},
// ---------- wings ----------
wings: function (module, Math) {
// Air doctrine, round 3. Only anti-air can hit an aircraft, and anti-air cannot hit the ground, so it is all in or nothing: from Age 4 on nine tenths of the output flies, a thin line of tanks and a row of batteries hold the ground, soldiers go
// (in four matches of the league they destroyed a sixth of what they cost). An Age 4 helicopter's armor (25) shrugs off Age 3 fighters and flak
// (penetration 12-14), an Age 5 tank's armor every Age 4 gun: so each Age comes first, and a war chest saved while it is researched turns every hall over in its first seconds.
module.exports = { doctrine: 'wings', plan: ({ race, foe, map, sea, wide, range }) => {
  const K = { // halls by Age: fighters f, attack aircraft b (from Age 4 the helicopter line), tanks t
    human: { f: [0, 0, 'mooringmast', 'airfield', 'jetbase', 'roost'], b: [0, 0, 'airshipshed', 'bomberfield', 'helipad', 'eyrie'], t: [0, 'stables', 'cavyard', 'depot', 'armorworks', 'ossuaryworks'] },
    orc: { f: [0, 0, 'vultureroost', 'vultureeyrie', 'kitepit', 'emberkitepit'], b: [0, 0, null, 'carrionroost', 'roceyrie', 'bloodroceyrie'], t: [0, 'tuskbackpens', 'goretuskpens', 'mammothpens', 'steelhidepens', 'behemothpens'] },
    elf: { f: [0, 0, 'glidereyrie', 'swifteyrie', 'swiftspire', 'starswiftspire'], b: [0, 0, 'swandock', 'hawkeyrie', 'dragonflyglade', 'mothglade'], t: [0, 'elkpaddock', 'moonpaddock', 'skimmeryard', 'lumenskimmeryard', 'starskimmeryard'] },
    dwarf: { f: [0, 0, 'kitemast', 'kitefield', 'hawkfield', 'runehawkfield'], b: [0, 0, 'bargedock', 'zeppelindock', 'rotorpad', 'runebargedock'], t: [0, 'rampens', 'ramstables', 'crawlerworks', 'boreworks', 'landshipworks'] }
  }[race];
  const JETLINE = { human: ['strikefield', 'requiemnave'], elf: ['kestrelspire', 'cometnest'] }[race]; // what the bomber halls of these two become if refitted: weaker than helicopters
  const FU = ['skiff', 'fighter', 'jet', 'cherub', 'elf_glider', 'elf_swift', 'elf_aetherswift', 'elf_starswift', 'orc_vulturerider', 'orc_vulture', 'orc_rocketkite', 'orc_emberkite', 'dwf_thunderkite', 'dwf_kite', 'dwf_ironhawk', 'dwf_runehawk'];
  const A2 = race === 'orc' ? 0 : 0.36, AIR = [0, 0, A2, 0.58, 0.88, 0.88]; // share of the output that attacks from the air
  const BASE = [null, { foot: 0.72, mob: 0.24, guns: 0.04 }, race === 'orc' ? { foot: 0.6, mob: 0.36, guns: 0.04 } : { foot: 0.42, mob: 0.2, guns: 0.02, air: 0.36 }, { foot: 0.18, mob: 0.24, air: 0.58 }, { foot: 0, mob: 0.12, air: 0.88 }, { foot: 0, mob: 0.12, air: 0.88 }];
  const TIME = [0, 45, 55, 70, 90], ART = [0, 0, 0, 'howitzer', 'sph', 'choirbat'], REACH = ART.map(range), DX = map === 'coast' ? 240 : 0, WIDE = wide;
  const sum = (l, f) => l.reduce((a, b) => a + f(b), 0), lvW = b => { let k = 1; for (let l = 1; l < b.level; l++) k += 0.5 * Math.pow(1.4, l - 1); return k; }; // what its levels make a refit dearer
  return {
    path: { 2: 2, 3: 2, 4: 1, 5: 0 }, council: [0, 2, 4, 6, 6, 8], temple: [0, 1, 1, 3, 3, 4],
    faith: 'blood', tenets: { 2: 0, 3: 1, 4: 0, 5: 0 }, faithAt: 236, warAt: 236, ageAt: [0, 130, 270, 400, 560],
    perks: ['plunder', 'economy', 'academy', 'wings', 'edge', 'muster', 'volley', 'drill', 'sight', 'medics', 'plate'],
    mix: BASE.slice(), hero: 'aura', heroes: [0, null, null, null, null, null], heroGap: 40, heroUps: [0, 1, 1, 2, 3, 6],
    like: { strikefield: 0.1, requiemnave: 0.1, kestrelspire: 0.1, cometnest: 0.1, atsection: 1.5, chargespearpit: 1.4, sunlanceglade: 1.5, gunfoundry: 1.4 },
    level: { aa: 0 }, // the computer player counts half of the enemy's anti-air as an air threat and answers with dozens of SAM sites: own fighters do that work
    strikes: [0, 0, 0, 0, 0, 0], kits: [0, 0, 0, 0, 0, 0.5],
    worth: { 'level:air': 0.35, 'level:mob': 0.35, 'level:foot': 0.15 }, // before Age 5 a level costs more than its share of a new hall, and makes the next Age's refit dearer
    share: [0, 0.05, 0.12, 0.16, 0, 0],
    list: a => a === 1 ? [['doc', 'treasury', [0, 3]]] : a === 2 ? [['doc', 'treasury', [0, 3, 2]], ['doc', 'drill', [2]], ['doc', 'armory', [1]]]
      : a === 3 ? [['doc', 'treasury', [13]], ['doc', 'drill', [2, 9]], ['doc', 'armory', [10, 5]], ['doc', 'drill', [2, 9, 0]]]
      : a === 4 ? [['doc', 'treasury', [9, 13]], ['doc', 'drill', [2, 9, 0]], ['doc', 'armory', [10, 5, 3]], ['doc', 'drill', [2, 9, 0, 11, 14]]]
      : [['doc', 'drill', [13, 2, 9, 0, 11, 14]], ['doc', 'armory', [10, 5, 3, 2]], ['doc', 'treasury', [9, 11, 13]]],
    turn(me) {
      const m = me.memo, a = me.age, t = me.t, F = me.fight, foeS = me.foe;
      if (m.age !== a) { m.age = a; m.ageT = t; m.rt = 0; }
      const inAge = t - m.ageT; let hold = 0; // what is kept back from everything else this turn
      if (me.researching && !m.rt) { m.rt = t; if (a === 1) me.tune({ faithAt: 0, warAt: 0 }); } // temple and council while Age 2 is on its way
      const left = me.researching ? TIME[a] - (t - m.rt) : 99;
      // 1. opening: the counting house and its +20% income after the first six quarries
      if (a === 1 && t > 12 && !m.tre) {
        const d = me.docs('treasury');
        if (!d) { if (me.count('income') >= 6) { if (me.mat >= 200) me.build('treasury'); else me.save(me.mat); } }
        else if (!d.picks.includes(0)) { const b = me.blds('treasury')[0]; if (b && b.ready && !me.doctrine('treasury', 0)) me.save(Math.min(me.mat, d.cost)); }
        else m.tre = 1;
      }
      if (a < 2) return;
      // 2. perks first: the academy (every later Age 15% cheaper) before anything is saved, the aircraft perk with the first bombers
      if (me.slots() > 0 && !me.hot) for (const k of [null, null, ['academy'], ['wings', 'edge'], ['muster', 'volley'], ['drill', 'sight']][a]) if (!me.perks.includes(k)) { me.perk(k); break; }
      const B = me.blds(), P = me.prod, tot = P.total || 1, air = B.filter(b => b.group === 'air'), isF = b => K.f.includes(b.key), fig = air.filter(isF), att = air.filter(b => !isF(b)), tank = B.filter(b => K.t.includes(b.key));
      const pF = sum(fig, b => b.prod), pA = sum(att, b => b.prod), foot = B.filter(b => b.cat === 'spawner' && b.group === 'foot' && !b.special && b.ready && !b.busy);
      const safe = !me.hot && me.hq > 0.6 && (me.front > 0.27 || a > 3 && me.near === 0) && (F.lost < 2500 * a || F.ratio > (a > 3 ? 0.35 : 0.45)); // (the front is measured on the ground, where few of ours stand from Age 4 on)
      const bad = () => /Material|supply|orders/i.test(me.why || '');
      // 2b. the school of money the moment Ages 3 and 4 open: +15% income, then +30%
      const tr = B.find(b => b.family === 'treasury');
      if ((a === 3 || a === 4) && tr && tr.ready && !tr.busy && !me.hot && m.ec !== a) { const L = a === 3 ? [13] : [9, 13], i = L.find(i => !tr.picks.includes(i)); if (i == null) m.ec = a; else if (tr.age < a) { if (tr.refit != null && me.mat >= tr.refit) me.refit(tr.id); } else me.doctrine('treasury', i); }
      // 3. halls of the new Age before anything else, the cheapest to change over first: aircraft, then tanks (in Age 5 four tank halls first while the enemy is in Age 4)
      const olds = l => l.filter(b => b.age < a && b.refit != null && b.ready && !b.busy).sort((x, y) => x.refit - y.refit || x.id - y.id);
      const late = b => JETLINE && JETLINE.includes(b.key) ? 1 : 0, airOld = olds(air).filter(b => isF(b) || !(a >= 4 && JETLINE && b.age === 3)).sort((x, y) => late(x) - late(y) || x.refit - y.refit), mobOld = olds(tank);
      const need = airOld.concat(a > 3 ? mobOld.slice(0, 5) : mobOld);
      // the bomber halls of humans and elves would only become strike jets: they are sold from the first second of Age 4, helicopter halls take their places
      const heli = B.filter(b => b.key === K.b[a]).length; let nH = 0;
      if (a === 4 && JETLINE && inAge < 100) {
        const hs = att.filter(b => b.age === 3 && b.ready && !b.busy).sort((x, y) => x.level - y.level || x.id - y.id);
        if (hs.length && t > (m.swT || 0)) { m.swT = t + 6; for (const b of hs.slice(0, 5)) me.sell(b.id); }
        while (nH < 7 && heli + nH < 18 && me.mat >= me.cost(K.b[4])) { if (!me.build(K.b[4])) break; nH++; }
        if (nH) { m.nh = (m.nh || 0) + nH; if (heli + nH >= 12 && !m.hl) { m.hl = 1; me.log((heli + nH) + ' helicopter halls ' + Math.round(inAge) + ' s into Age 4'); } } if (heli + nH < 10) hold = me.mat;
      }
      if (a >= 3 && (!me.hot || a > 3) && need.length && !(a === 4 && JETLINE && inAge < 60 && heli + nH < 10)) {
        let n = 0; for (const b of need) { if (me.mat >= b.refit) { if (me.refit(b.id)) n++; else break; } else break; if (n > 9) break; }
        if (inAge < (a === 5 ? 60 : 40) && n < need.length) hold = me.mat;
      }
      if (a >= 4 && !me.hot && m.done === a && t > (m.tkT || 0) && tank.length > 6) { m.tkT = t + 4; const b = tank.filter(b => b.ready && !b.busy).sort((x, y) => x.age - y.age || x.level - y.level)[0]; if (b) me.sell(b.id); }
      if (a === 5 && JETLINE && !me.hot && t > (m.swT || 0)) { m.swT = t + 6; for (const b of att.filter(b => b.age === 3 && b.ready && !b.busy).slice(0, 3)) me.sell(b.id); } // Age 3 bomber halls left over
      // 3b. the halls stand (or have had their time): now the purse for doctrines, the council and the temple
      if (a >= 3 && m.done !== a && inAge > 4 && (inAge > (a === 5 ? 60 : 45) || (a === 4 && JETLINE ? heli + nH >= 10 : need.length < 3))) { m.done = a; if (a > 3) { me.plan.share[a] = a === 4 ? 0.08 : 0.3; me.plan.heroes[a] = ['aura']; } me.log('Age ' + a + ': halls turned over in ' + Math.round(inAge) + ' s, bank ' + Math.round(me.mat / 1000) + 'k, ' + att.length + ' attack aircraft, ' + tank.length + ' tank halls'); }
      const done = m.done === a;
      if (a === 4 && me.researching && !m.up4) { m.up4 = 1; me.plan.share[4] = 0.16; me.plan.council[4] = 8; me.plan.temple[4] = 5; } // their dear levels wait until the last Age is paid
      // 3c. the war chest: before a new Age opens, what its halls will cost lies ready (and is not spent on levels and loadouts)
      if (me.researching && a >= 3 && !me.hot) {
        const g = (x, y) => Math.max(0, me.cost(y) - me.cost(x)) * 0.85, n = a + 1;
        const price = (a === 3 && JETLINE ? 11 * me.cost(K.b[4]) - sum(att, b => 0.5 * (b.paid || 0)) : sum(att, b => g(K.b[a], K.b[n]) * lvW(b))) + sum(tank.slice(0, 5), b => g(K.t[a], K.t[n]) * lvW(b)) + sum(fig, b => g(K.f[a], K.f[n]) * lvW(b));
        const now = price - me.income * Math.max(0, left - 2) * 0.65; m.price = price; if (now > 0) hold = Math.max(hold, now);
      }
      if ((me.researching || a === 5) && a >= 2 && !me.hot && t >= (m.suT || 0) && me.supply - me.demand < [0, 0, 12, JETLINE ? 40 : 26, 46, 22][a] && me.blds('supply').filter(b => !b.ready).length < 3) { m.suT = t + 2; me.build('supply'); } // newer halls draw more: power for them before they stand
      // 4. the next Age: a holding line saves for it. (Orcs have no aircraft in Age 2: five bomber halls first)
      const wait = [0, 999, 24, 14, 24, 999][a], few = a === 3 && att.length < 5 && inAge < 45;
      const saving = a < 5 && !me.researching && inAge > wait && safe && !few && (a < 4 || done);
      if (a === 4 && !me.researching && !me.hot && me.mat >= me.ageCost() * 1.1) me.ageUp();
      if (saving) { if (me.mat >= me.ageCost()) { if (me.ageUp()) me.log('Age ' + (a + 1) + ' ordered at income ' + Math.round(me.income) + ', ' + me.units + ' units, front ' + me.front); } else hold = Math.max(hold, a === 4 ? 0.88 * me.mat : me.mat - 100); }
      if (hold > 0) me.save(Math.min(me.mat, hold));
      const can = c => me.mat - hold >= c && (!me.hot || a > 3); // (an overrun base needs its aircraft more than anything)
      if (t < (m.next || 0)) return; m.next = t + 2;
      // 5. the sky: how much of his army is anti-air, how many of his aircraft are up, how ours trade
      const foeF = FU.reduce((v, k) => v + (foeS.comp[k] || 0), 0), all = foeS.ground + foeS.aa + foeS.air + 1, fSh = foeF / all, flak = Math.max(0, foeS.aa - foeF) / all;
      m.aa = m.aa == null ? flak : m.aa * 0.9 + flak * 0.1; m.fs = m.fs == null ? fSh : m.fs * 0.85 + fSh * 0.15;
      const la = F.lostKinds.air || 0, lm = F.lostKinds.mob || 0; if (la > 2500 * a) m.qa = 0.9 * (m.qa || 1.2) + 0.1 * (F.byMe.air || 0) / la; if (lm > 1500 * a) m.qm = 0.9 * (m.qm || 0.8) + 0.1 * (F.byMe.mob || 0) / lm;
      const fs = m.fs > (a > 2 ? 0.03 : 0.015) || foeS.air > 0.03 * all ? Math.min(0.24, 0.03 + 1.1 * m.fs + 0.7 * foeS.air / all) : 0, sA = Math.max(0, AIR[a] - (a > 3 ? 0.9 : a > 2 ? 0.4 : 0) * fs), key = a + ':' + Math.round(sA * 12) + '/' + Math.round(fs * 12);
      if ((t > (m.mixT || 0) || m.mixA !== a) && key !== m.key) { m.mixA = a;
        m.key = key; m.mixT = t + 16; const w = Object.assign({}, BASE[a]), g = Math.max(0.1, 1 - sA - fs), q = w.foot + w.mob + (w.guns || 0); for (const x of ['foot', 'mob', 'guns']) if (w[x]) w[x] = w[x] / q * g; w.air = sA; w.fighter = fs + 0.001; me.plan.mix[a] = w;
        me.log('attack aircraft ' + sA.toFixed(2) + ', fighters ' + fs.toFixed(2) + ' (his ground anti-air ' + Math.round(m.aa * 100) + '%, fighters ' + Math.round(m.fs * 100) + '%; aircraft trade ' + (m.qa || 0).toFixed(1) + ', tanks ' + (m.qm || 0).toFixed(1) + ')');
      }
      // 6. halls by name (the computer player builds none once the army is full): fighters, attack aircraft up to their share, tanks for the rest
      if ((!me.hot || a > 3) && t > m.ageT + 2 && (a < 4 || done || inAge > 30)) {
        const nA = att.filter(b => b.key === K.b[a] || b.age < a).length, nT = tank.length, gS = Math.max(0.1, 1 - sA - fs); let k = 0;
        if (fs > 0 && pF < fs * tot && fig.length < 8 && can(me.cost(K.f[a])) && me.build(K.f[a])) k++;
        if (K.b[a] && (!saving || few) && !(a === 3 && JETLINE && left < 26) && pA < sA * tot) while (k < (a > 3 ? 3 : 1) && nA + k < [0, 0, 6, 14, 24, 30][a] && can(me.cost(K.b[a])) && me.build(K.b[a])) k++;
        if (!k && a >= 3 && !saving && (me.researching || a > 3) && (P.mob || 0) < gS * tot && nT < [0, 0, 0, 6, 6, 6][a] && can(me.cost(K.t[a]))) me.build(K.t[a]);
        if (a === 5 && done && me.mat > 25000 && /room/i.test(me.why || '')) { const x = B.filter(b => b.ready && !b.busy && b.cat === 'defense' && !b.arty && b.age < 5).sort((p, q) => p.paid - q.paid)[0]; if (x) me.sell(x.id); }
      }
      // 7. batteries in the front row: they take no place in the army, load armor-piercing rounds against tanks, and kill what walks under the aircraft
      if (a >= 3 && !me.hot && t >= (m.arT || 0) && (a === 3 ? me.researching : done)) {
        m.arT = t + 2; const N = me.blds('arty'), c = me.cost(ART[a]), old = N.filter(b => b.age < a && b.ready && !b.busy && b.refit != null); m.fr = m.fr == null ? me.front : m.fr * 0.9 + me.front * 0.1;
        const near = m.fr < (724 + DX + REACH[a]) / WIDE + 0.02, want = a === 3 ? (near ? 4 : 0) : a === 4 ? (!me.researching ? (near ? 4 : 0) : near ? 12 : 5) : me.mat > 40000 ? 18 : near ? 12 : 8; let k = 0;
        for (const b of old) if (k < 3 && can(b.refit) && (a < 5 || me.mat > 8000)) { if (me.refit(b.id)) k++; else break; }
        if (!old.length && N.length < want && can(c * (a === 5 ? 2.2 : 1.2))) { let ok = false; for (const x of [724, 636, 548]) { for (let i = 0; i < 17 && !ok; i++) { ok = me.build(ART[a], { x: x + DX, y: 368 + 40 * (i & 1 ? (i + 1) / 2 : -i / 2) }); if (!ok && bad()) i = 99; } if (ok || bad()) break; } if (ok && !m['ar' + a]) { m['ar' + a] = 1; me.log('batteries in the front row, front ' + me.front); } else if (!ok && !bad()) m.arT = t + 20; }
      }
      // 8. our council: a missile battery beside it in Age 4, a veil in Age 5 (with it fall the doctrine and all its tactics). Our own missile and plasma cannon go for his
      const cc = B.find(b => b.war);
      if (a >= 4 && cc && done && t > (m.abT || 0) && (a === 5 || me.researching)) {
        m.abT = t + 6; const R = a === 5 ? 300 : 125, k = a === 5 ? 'veilgen' : 'abm', D = b => Math.hypot(b.x - cc.x, b.y - cc.y), old = a === 5 && !B.some(b => /veil/.test(b.key) && D(b) < 380) ? B.find(b => b.key === 'abm' && b.ready && !b.busy && b.refit != null && D(b) < 340) : null;
        if (old) { if (can(old.refit) && me.refit(old.id)) { m.abT = t + 40; me.log('the missile battery by our council becomes a veil'); } }
        else if (!B.some(b => b.key === k && D(b) < R) && can(me.cost(k))) {
          const S = []; for (let dx = -36; dx <= R; dx += 36) for (let dy = -R; dy <= R; dy += 36) { const d = Math.hypot(dx, dy); if (d > 36 && d < R) S.push([d, dx, dy]); }
          let ok = false; for (const [, dx, dy] of S.sort((x, y) => x[0] - y[0])) { ok = me.build(k, { x: cc.x + dx, y: cc.y + dy }); if (ok || bad()) break; }
          if (ok) me.log(k + ' beside our war council'); else if (!bad() && (m.rm || 0) < 3) { const q = B.filter(b => (b.supply && b.age < a || b.cat === 'spawner' && b.group === 'foot') && b.ready && !b.busy && D(b) < R).sort((x, y) => x.paid - y.paid)[0]; if (q && me.sell(q.id)) { m.rm = (m.rm || 0) + 1; m.abT = t + 1; } }
        }
      }
      if (a >= 4 && done && t >= (m.stT || 0) && (a === 5 || me.researching)) {
        m.stT = t + 6; const st = B.find(b => b.cat === 'strike'), c = foeS.blds.filter(b => /^(warcouncil|staffcollege|generalstaff|jointcommand|warconclave)$/.test(b.key || '')).pop(), k = a === 4 ? 'icbmsilo' : 'plasmacannon';
        if (!st) { if (can(me.cost(k) * 1.1) && me.build(k)) me.log(k + ' ordered' + (c ? ' against his war council' : '')); }
        else { if (st.ready && !st.busy && st.refit != null && st.age < a && can(st.refit)) me.refit(st.id); if (c) { const q = Math.round(c.x) + ',' + Math.round(c.y) + st.key; if (m.aim !== q && me.aim(st.id, { x: c.x, y: c.y })) m.aim = q; } }
      }
      // 9. Material left over: elite loadouts (half again the health, a third more damage a place) once the chest is full, then levels
      if (a >= 4 && t >= (m.kitT || 0)) {
        m.kitT = t + 4; const on = a === 5 ? done && me.mat > (m.kit ? 2500 : 7000) : me.researching && me.mat - (m.price || 0) > (m.kit ? 2000 : 9000); if (!!m.kit !== on) { m.kit = on; if ((m.kl = (m.kl || 0) + 1) < 6) me.log(on ? 'elite loadouts (bank ' + Math.round(me.mat / 1000) + 'k)' : 'loadouts off: Material short'); }
        let k = 0; for (const b of B) if (k < 8 && b.cat === 'spawner' && (b.group === 'air' || b.group === 'mob') && b.ready && b.age === a) { const w = on ? me.kits(b.id).length : 0; if (b.kit !== w && me.kit(b.id, w)) k++; }
      }
      if (a === 5 && done && me.mat > 30000) { me.plan.council[5] = 10; me.plan.temple[5] = 6; }
      if (a === 5 && done && me.mat > 14000 && !me.hot && t >= (m.lvT || 0)) { m.lvT = t + 4; let n = 0;
        if (!m.last) { m.last = 1; me.tune({ worth: { 'level:air': 2, 'level:mob': 2, 'level:eco': 0.5, doctrine: 2 } }); }
        for (const b of B.filter(b => (b.group === 'air' || b.group === 'mob') && b.age === 5 && b.ready && !b.busy && b.up != null).sort((p, q) => p.up - q.up)) { if (n > 6 || me.mat < b.up + 9000) break; if (me.upgrade(b.id)) n++; }
        if (me.mat > 25000) for (const b of B.filter(b => b.arty && b.age === 5 && b.ready && !b.busy && b.up != null).sort((p, q) => p.up - q.up).slice(0, 4)) if (me.mat > b.up + 18000 && me.upgrade(b.id)) n++;
        for (const x of ['a_dmg', 'a_rof', 'a_dr', 'a_rally', 'a_exalt', 'a_radius', 'a_regen', 'a_guard']) if (n < 9 && me.mat > 20000 && me.heroUp(x)) n++;
        me.plan.heroes[5] = me.mat > 40000 ? ['aura', 'champion'] : ['aura'];
      }
      if (a >= 4 && me.supply > me.demand * 1.35 + 40 && t > (m.pT || 0)) { const x = B.filter(b => b.supply && b.ready && !b.busy).sort((p, q) => p.age - q.age || p.level - q.level)[0]; if (x && me.sell(x.id)) m.pT = t + 6; }
      // 10. soldiers' halls: in Ages 2 and 3 the oldest go when the army is full (the oldest halls fill free places first); in Age 4 all of them, as soon as the new halls stand
      m.full = me.units >= me.cap - 8 ? (m.full || 0) + 1 : Math.max(0, (m.full || 0) - 1);
      if (!me.hot && t > (m.sT || 0) && foot.length) {
        const keep = [0, 0, race === 'orc' ? 9 : 7, 5, 0, 0][a], dear = (P.mob || 0) + (P.air || 0);
        if (a < 4 ? m.full > 4 && foot.length > keep && dear > [0, 0, 80, 200][a] : done || inAge > 12) { const b = foot.sort((x, y) => x.age - y.age || x.prod - y.prod)[0]; if (me.sell(b.id)) { m.sT = t + (a < 4 ? 5 : 3); m.sold = (m.sold || 0) + 1; if (m.sold % 6 === 1) me.log('soldiers make way: sold ' + b.key + ' (' + m.sold + ')'); } }
      }
      if (t - (m.lg || 0) > 58) { m.lg = t; const A = me.army, v = x => Math.round((x || 0) / 1000) + 'k'; me.log('front ' + me.front + ' | army ' + v(A.total) + ' air ' + v(A.air) + ' tanks ' + v(A.mob) + ' foot ' + v(A.foot) + ' | last minute destroyed ' + v(F.destroyed) + ' (batteries ' + v(F.byMe.artyB) + '), lost ' + v(F.lost) + ' | chest ' + v(m.price)); }
    }
  };
} };
},
// ---------- supply ----------
supply: function (module, Math) {
// LOGISTICS, round 2. First in every Age, and the lead is turned into tanks: armor one Age ahead is nearly immune
// (Age 3 tanks 60 against pen 36, Age 4 500 against 100, Age 5 1200 against 700). So tank halls and their supply stand ready BEFORE an Age opens and all are refitted
// the moment it does; at the 300-unit cap the soldiers' halls make way. Fresh reserves: every unit fights its first 15 s (30 s in Age 5) harder, and ours are replaced fastest.
// Our strike building goes for their WAR COUNCIL (a council lost takes the whole doctrine and all its tactics with it), and ours is guarded the same way.
// Rich: elite loadouts, levels, commanders, all doctrines of armory and drill.
module.exports = { doctrine: 'supply', plan: ({ race, foe, map, sea, wide, range }) => {
  const R = {
    human: { mob: [0, 'stables', 'cavyard', 'depot', 'armorworks', 'ossuaryworks'], t5: 2 },
    orc: { mob: [0, 'tuskbackpens', 'goretuskpens', 'mammothpens', 'steelhidepens', 'behemothpens'], t5: 0 },
    elf: { mob: [0, 'elkpaddock', 'moonpaddock', 'skimmeryard', 'lumenskimmeryard', 'starskimmeryard'], t5: 2, n5: 'stridergrove' },
    dwarf: { mob: [0, 'rampens', 'ramstables', 'crawlerworks', 'boreworks', 'landshipworks'], t5: 2 }
  }[race];
  const FK = { human: ['flakgarage', 'addepot', 'hosannachancel'], orc: ['scrapflakyard', 'rocketflakyard', 'emberflakforge'], elf: ['aetherbowglade', 'skylanceglade', 'sentinelspire'], dwarf: ['steamflakworks', 'deepflakworks', 'coreflakforge'] }[race];
  // guns: a twentieth of the army did a quarter of the killing (arms-15). Their line starts as archers or throwers in Ages 1-2 and turns into guns in Age 3; free places at the cap go to the oldest halls, so it is laid early
  const GL = { human: ['range', 'marksrange', 'mortarpit', 'rocketbat', 'foundry'], orc: ['howlingden', 'bombden', 'lobberpit', 'rhinopens', 'bombardforge'], elf: ['marksmanglade', 'windrifleglade', 'stargrove', 'mirrorgrove', 'starcallergrove'], dwarf: ['boltworks', 'volleyworks', 'howitzerworks', 'railhowitzerworks', 'driverforge'] }[race];
  const FT = { human: ['airfield', 'jetbase', 'roost'], orc: ['vultureeyrie', 'kitepit', 'emberkitepit'], elf: ['swifteyrie', 'swiftspire', 'starswiftspire'], dwarf: ['kitefield', 'hawkfield', 'runehawkfield'] }[race];
  const HAWKS = ['fighter', 'jet', 'cherub', 'orc_vulture', 'orc_rocketkite', 'orc_emberkite', 'elf_glider', 'elf_swift', 'elf_aetherswift', 'elf_starswift', 'dwf_kite', 'dwf_ironhawk', 'dwf_runehawk'];
  const base = [0, { foot: 0.7, mob: 0.3 }, { foot: 0.55, mob: 0.33, guns: 0.12 }, { foot: 0.32, mob: 0.53, guns: 0.15 }, { foot: 0.18, mob: 0.6, guns: 0.2, air: 0.02 }, { foot: 0.15, mob: 0.62, guns: 0.2, air: 0.03 }];
  const AT = ['atsection', 'atgmpost', 'chargespearpit', 'breachspearpit', 'sunlanceglade', 'lanceglade', 'gunfoundry', 'railfoundry'];
  const ATU = ['atgm', 'lance', 'orc_breachspear', 'orc_bloodlance', 'elf_lumenlance', 'elf_starlance', 'dwf_railcannon', 'dwf_corecannon'];
  const MEN = ['mechinf', 'fireteam', 'breacher', 'warden', 'litany', 'templar', 'orc_serumhowler', 'orc_rocketgang', 'orc_steelbrute', 'orc_bloodhowler', 'orc_furnacegunner', 'orc_bloodbrute', 'elf_lumenrifle', 'elf_shardstorm', 'elf_lumenblade', 'elf_starbow', 'elf_starsong', 'elf_starblade', 'dwf_railrifle', 'dwf_autogun', 'dwf_drillbreacher', 'dwf_corerifleman', 'dwf_runegatling', 'dwf_forgeknight'];
  const PUSH = 130; // seconds of Age 4 in which everything goes into the army: it opens there first, and that lead breaks a base (Age 5 at once gave it away)
  const HALLS = [0, 0, 5, 9, 14, race === 'elf' ? 22 : 16]; // tank halls wanted at the end of each Age
  return {
    path: { 2: 1, 3: 0, 4: 0, 5: 0 }, council: [0, 2, 4, 6, 8, 10], temple: [0, 1, 2, 3, 5, 8],
    faith: 'blood', tenets: { 2: 0, 3: 1, 4: 0, 5: R.t5 }, faithAt: 236, warAt: 236, ageAt: [0, 130, 270, 400, 640],
    perks: ['plunder', 'economy', 'academy', 'mounted', 'edge', 'volley', 'drill', 'medics', 'plate', 'sight'],
    mix: base, like: {}, level: { aa: 0.9, def: 0.9 },
    share: [0, 0.05, 0.12, 0.15, 0.25, 0.35],
    list: a => a === 1 ? [['doc', 'treasury', [0, 3]]]
      : a === 2 ? [['doc', 'treasury', [0, 3, 2]], ['doc', 'armory', [6, 1]], ['doc', 'drill', [2]]]
      : a === 3 ? [['doc', 'treasury', [0, 3, 2]], ['doc', 'armory', [6, 8]], ['doc', 'drill', [2, 8]], ['doc', 'armory', [6, 8, 3, 1]], ['doc', 'treasury', [0, 3, 2, 13]], ['lv', 'mob', 2]]
      : [['doc', 'treasury', [9, 13]], ['doc', 'armory', a > 4 ? [6, 12, 8, 3] : [6, 8, 3]], ['doc', 'drill', [2, 8, 11, 14]], ['lv', 'armory', a + 1], ['lv', 'mob', a - 1], ['lv', 'guns', a - 2], ['doc', 'armory', [0, 1, 2]], ['lv', 'drill', a], ['doc', 'drill', [1, 5]], ['lv', 'mob', a + 1], ['lv', 'guns', a], ['lv', 'armory', a > 4 ? 10 : 8], ['doc', 'treasury', [11]], ['lv', 'mob', a + 3], ['lv', 'drill', a > 4 ? 10 : 7]],
    kits: [0, 0, 0, 0, 0.3, 0.8], strikes: [0, 0, 0, 0, 0, 0],
    hero: 'aura', heroes: [0, null, ['aura'], ['aura'], ['aura'], ['aura', 'champion']], heroGap: 25, heroUps: [0, 1, 1, 3, 5, 6], heroVal: { a_dmg: 16, a_rof: 13, a_dr: 13, a_regen: 9, a_radius: 9 },
    turn(me) {
      const m = me.memo, F = me.fight, t = me.t, a = me.age, p = me.plan;
      if (a !== m.age) { m.age = a; m.at = t; m.rt = 0; m.done = 0; }
      if (me.researching && !m.rt) { m.rt = t; if (a === 1) me.tune({ faithAt: 0, warAt: 0 }); } // temple and council while Age 2 is on its way: they cost it no time then
      m.fr = m.fr == null ? me.front : m.fr * 0.93 + me.front * 0.07;
      if (t >= (m.say || 300)) { m.say = t + 60; me.log('line at ' + m.fr.toFixed(2) + ', batteries ' + me.count('arty') + ', bank ' + Math.round(me.mat)); }
      // ---- 1. opening: the counting house and its +20% income right after the first quarries (300 Material for +30% income)
      if (a === 1 && t > 12 && !m.tre) {
        const d = me.docs('treasury');
        if (!d) { if (me.count('income') >= 6) { if (me.mat >= 200) me.build('treasury'); else me.save(me.mat); } }
        else if (!d.picks.includes(0)) { const b = me.blds('treasury')[0]; if (b && b.ready && !me.doctrine('treasury', 0)) me.save(Math.min(me.mat, d.cost)); }
        else m.tre = 1;
      }
      const KF = me.foe.kinds, soft = ((KF.foot || 0) + (KF.guns || 0)) / ((KF.foot || 0) + (KF.mob || 0) + (KF.guns || 0) + 1), gunH = a < 2 ? [] : me.blds(b => GL.includes(b.key) && b.age >= 2), dw = race === 'dwarf' ? 1 : 0;
      const safe = !me.hot && me.front > 0.25 && me.hq > 0.5, line = b => R.mob.includes(b.key) || b.key === R.n5, tanks = me.blds(line);
      // ---- 2. the tank wave: the moment an Age opens every tank hall is refitted, before anything else is bought
      if (a >= 3 && !m.done) {
        const old = tanks.filter(b => b.age < a), idle = old.filter(b => b.ready && !b.busy && b.refit != null).sort((x, y) => x.refit - y.refit);
        for (const b of idle) if (me.mat >= b.refit) me.refit(b.id); else break;
        const left = old.filter(b => !b.busy).length;
        if (!left || t - m.at > 45) { m.done = 1; me.log('Age ' + a + ': ' + (tanks.length - left) + ' tank halls turned over ' + Math.round(t - m.at) + ' s after it opened'); }
        else if (!me.hot) me.save(me.mat);
      }
      if (a >= 3 && m.done && !me.hot && t - m.at < 90) for (const b of gunH) if (b.age < a && b.ready && !b.busy && b.refit != null && me.mat > b.refit) me.refit(b.id);
      // ---- 3. Age 4 (and Age 5) before anything else while the line holds
      const went = a === 3 ? m.done : a === 4 ? m.done && t - m.at > PUSH : false;
      if (went && !me.researching) {
        if (safe && t - m.at < 330) { if (me.mat >= me.ageCost()) { if (me.ageUp()) me.log('Age ' + (a + 1) + ' ordered: income ' + Math.round(me.income)); } else me.save(a === 3 ? me.mat : me.mat * 0.75); }
        else if (!m.un) { m.un = 1; me.log('not safe (front ' + me.front + '): the army before the next Age'); }
      }
      if (a === 4 && me.researching && !m.champ) { m.champ = 1; p.heroes[4] = ['aura', 'champion']; }
      // perks of Age 4 at once: +12% fire rate, +15% health on everything for the price of 5 s of Age 5
      if (a >= 4 && m.done && me.slots() > 0 && t > (m.pk || 0)) { m.pk = t + 4; const k = p.perks.find(k => !me.perks.includes(k)); if (k) { if (me.mat >= me.perkPrice(k)) me.perk(k); } }
      // ---- 4. while the next Age is researched: more tank halls, supply for what they will draw, and at the end the price of turning them over
      if (a >= 2 && a < 5 && me.researching) {
        const el = t - m.rt, left = [0, 45, 55, 70, 90][a] - el, dr = [0, 0, 2, 2, 2][a], pend = me.blds('supply').filter(b => !b.ready).length, sup = [0, 8, 9, 10, 14, 18][a];
        if (me.supply + pend * sup - me.demand < tanks.length * dr + 8 && pend < 3) me.build('supply');
        const c = me.cost(R.mob[a]);
        if (el > 4 && left > 12 && !me.hot && tanks.length < HALLS[a] + (a === 4 && me.units < me.cap * 0.92 ? 6 : 0) && me.mat > c * 1.1 && t > (m.th || 0)) { m.th = t + 3; if (me.build(R.mob[a]) && tanks.length + 1 === HALLS[a]) me.log(HALLS[a] + ' tank halls for the next Age'); }
        const gw = (a === 2 ? 3 : a === 3 ? (soft > 0.5 ? 5 : 4) : soft > 0.4 ? 6 : 4) + (a > 2 ? dw : 0), gc = me.cost(GL[a - 1]);
        if (el > 4 && left > 7 && !me.hot && tanks.length >= HALLS[a] - 1 && gunH.length < gw && me.mat > gc * 1.1 && t > (m.gh || 0)) { m.gh = t + 2; if (me.build(GL[a - 1]) && gunH.length + 1 === gw) me.log(gw + ' gun halls for the next Age (their army ' + Math.round(100 * soft) + '% soldiers and guns)'); }
        const L = tanks[0], disc = L && L.up != null ? L.up / (me.cost(R.mob[a]) * 0.5 * Math.pow(1.4, L.level - 1)) : 0.7, lvW = b => { let k = 1; for (let l = 1; l < b.level; l++) k += 0.5 * Math.pow(1.4, l - 1); return k; };
        const gap = [0, 230, 350, 1250, 2900][a], need = tanks.reduce((s, b) => s + gap * Math.min(1, disc) * lvW(b), 0) + gunH.reduce((s, b) => s + [0, 0, 160, 1100, 1500][a] * Math.min(1, disc) * lvW(b), 0), now = need - me.income * Math.max(0, left - 2) * 0.75;
        m.hold = Math.max(0, now); if (now > 0 && !me.hot) me.save(Math.min(me.mat, now));
      } else m.hold = 0;
      // ---- 5. at the cap: the oldest and cheapest soldiers' halls give their slots to tanks
      const full = me.units / me.cap, pr = me.prod;
      if (a >= 3 && t >= (m.sell || 0) && full > 0.955 && !me.hot) {
        m.sell = t + 5; const foot = me.blds(b => b.cat === 'spawner' && b.group === 'foot' && !b.special && b.ready && !b.busy && !(GL.includes(b.key) && b.age < 3)), keep = [0, 0, 0, 6, 3, 2][a];
        if (foot.length > keep && (pr.mob || 0) + (pr.guns || 0) + (pr.air || 0) > [0, 0, 0, 230, 650, 1500][a]) {
          const b = foot.sort((x, y) => AT.includes(x.key) - AT.includes(y.key) || x.age - y.age || x.prod - y.prod)[0];
          if (me.sell(b.id)) { m.sold = (m.sold || 0) + 1; if (m.sold % 5 === 1) me.log('at the cap: ' + b.key + ' sold, its slots go to tanks (' + m.sold + ')'); }
        }
      }
      // ---- 6. loadouts by hand: elite for tanks and guns once the next Age is paid and there is Material in the bank
      if (a >= 3 && t >= (m.kitT || 0)) {
        const G0 = me.foe.kinds, gnd = (G0.foot || 0) + (G0.mob || 0) + (G0.guns || 0) + 1, soft = ((G0.foot || 0) + (G0.guns || 0)) / gnd, now = tanks.filter(b => b.ready && b.age === a);
        // a tank gun does 0.3 of its damage to soldiers; high-explosive shells (a fifth of the price) hit the whole squad but bounce off tanks: for as many halls as their army is soft
        const nh = a === 5 ? 0 : Math.round((a === 3 ? soft > 0.75 ? 0.7 : soft > 0.6 ? 0.5 : soft > 0.45 ? 0.3 : 0 : soft > 0.7 ? 0.5 : soft > 0.55 ? 0.35 : 0) * now.length), HE = now.slice(0, nh).map(b => b.id);
        if (nh !== m.nh && a + '' !== m.nhA) { m.nhA = a + ''; if (nh) me.log('shells for soldiers: ' + nh + ' of ' + now.length + ' tank halls (their army ' + Math.round(100 * soft) + '% soft)'); } m.nh = nh;
        m.kitT = t + 4; const on = a === 5 ? !!m.done : a === 4 && me.researching && me.mat - (m.hold || 0) > (m.kit ? 500 : 5000);
        if (!!m.kit !== on) { m.kit = on; me.log(on ? 'elite loadouts (bank ' + Math.round(me.mat) + ')' : 'loadouts off: Material short'); }
        let k = 0; for (const b of me.blds(b => b.cat === 'spawner' && !b.special && b.age === a && b.ready && b.group !== 'sup')) { if (k >= 7) break; const w = HE.includes(b.id) ? 1 : on ? me.kits(b.id).length : 0; if ((b.kit || 0) !== w && me.kit(b.id, w)) k++; }
      }
      // ---- 7. one strike on our war council would end the doctrine: a missile battery beside it in Age 4, a veil over it and the economy in Age 5
      if (a >= 4 && !me.hot && t > (m.abT || 0) && (a === 5 ? m.done : me.researching)) {
        m.abT = t + 8; const c = me.blds(b => b.war)[0]; if (a === 5 && me.mat > 40000) { const v = me.blds(b => b.veil && b.ready && !b.busy && b.up != null && b.level < 6).sort((q, r) => q.level - r.level)[0]; if (v && v.up < me.mat * 0.25) me.upgrade(v.id); }
        if (c) {
          const kind = a === 5 ? 'veil' : 'abm', R = a === 5 ? 300 : 125, price = me.cost(a === 5 ? 'veilgen' : 'abm');
          const old = a === 5 && !me.blds(b => b.veil && Math.hypot(b.x - c.x, b.y - c.y) < 380).length ? me.blds(b => b.abm && b.ready && !b.busy && b.refit != null && Math.hypot(b.x - c.x, b.y - c.y) < 340)[0] : null;
          if (old) { if (me.mat > old.refit && me.refit(old.id)) { m.abT = t + 40; me.log('the missile battery by our council becomes a veil'); } }
          else if (me.blds(b => (a === 5 ? b.veil : b.abm) && Math.hypot(b.x - c.x, b.y - c.y) < R).length < (a === 5 ? me.mat > 50000 ? 2 : 1 : t - m.rt > 40 ? 2 : 1) && me.mat > price) {
            const S = []; for (let dx = -36; dx <= R; dx += 36) for (let dy = -R; dy <= R; dy += 36) { const d = Math.hypot(dx, dy); if (d > 36 && d < R) S.push([d, dx, dy]); }
            let ok = false; for (const [, dx, dy] of S.sort((x, y) => x[0] - y[0])) { if (me.build(a === 5 ? 'veilgen' : 'abm', { x: c.x + dx, y: c.y + dy })) { ok = true; me.log(kind + ' beside our war council'); break; } if (/Material|supply/.test(me.why || '')) break; }
            if (!ok && (m.rm || 0) < 1 && !/Material|supply/i.test(me.why || '')) { // the 2 x 2 place of a hall beside it
              const q = me.blds(b => ['mob', 'foot', 'guns', 'air'].includes(b.group) && b.ready && !b.busy && Math.hypot(b.x - c.x, b.y - c.y) < R - 4 && (b.group === 'mob' || /pen|bolt|xbow|range|den|glade/.test(b.key))).sort((x, y) => (x.group === 'mob' ? 1 : 0) - (y.group === 'mob' ? 1 : 0) || x.paid - y.paid)[0];
              if (q) { m.rm = (m.rm || 0) + 1; if (me.sell(q.id)) { if (me.build(a === 5 ? 'veilgen' : 'abm', { x: q.x, y: q.y })) me.log(kind + ' beside our war council, in the place of ' + q.key); else { me.log('no place beside our council after ' + q.key + ' was sold: ' + me.why); if (a === 4) me.build('abm'); } } }
              else if (a === 4 && !me.count('abm')) { if (me.build('abm')) me.log('missile battery where it covers most'); }
            }
          }
        }
      }
      // ---- 7b. our strike building works on their war council. It is bought once Age 5 is paid (before, it only delays the Age). Against a fleet it is the only thing on land that reaches a ship: every blast
      // of a strike sinks each ship it catches, whatever its health, and the sea is a channel 140 deep where they lie side by side: bombers from Age 3 on, the missile, the lance, marked on the water off the line
      const K7 = me.foe.kinds, afloat = sea && (K7.ship || 0) > 0.2 * ((K7.foot || 0) + (K7.mob || 0) + (K7.guns || 0) + (K7.air || 0) + (K7.ship || 0) + 1);
      if (a >= (afloat ? 3 : 4) && m.done && !me.hot && t >= (m.stT || 0)) {
        m.stT = t + 4; const st = me.blds(b => b.strike)[0], c = me.foe.blds.filter(b => /^(warcouncil|staffcollege|generalstaff|jointcommand|warconclave)$/.test(b.key || '')).pop(), key = a === 3 ? 'bomberwing' : a === 4 ? 'icbmsilo' : afloat ? 'orbital' : 'plasmacannon';
        if (!st && (a === 5 || me.researching) && me.mat - (afloat ? 0 : (m.hold || 0) + (a === 5 ? 15000 : 5000)) > me.cost(key) * 1.02) { if (me.build(key)) me.log('strike building ordered' + (afloat ? ' against their ships' : c ? ' against their war council' : '')); }
        if (st && st.ready && !st.busy && st.refit != null && st.age < a && me.mat > st.refit) me.refit(st.id);
        else if (st && afloat && st.ready && !st.busy && st.up != null && st.level < [0, 0, 0, 2, 5, 8][a] && me.mat - (m.hold || 0) > st.up * 1.6) me.upgrade(st.id);
        if (st && afloat) { // they stop where their guns first reach our line, about 0.73 / 0.92 / 1.04 of the gun ship's range beyond it in Ages 3 / 4 / 5, never past the middle of the sea
          const x = Math.round(Math.max(wide / 2 + 108, Math.min(wide - 984, m.fr * wide + range([0, 0, 0, 'battleship', 'arsenalship', 'monitor'][a]) * [0, 0, 0, 0.73, 0.92, 1.04][a])) / 60) * 60, k = x + ',875'; if (m.aim !== k + st.key && me.aim(st.id, { x, y: 875 })) { m.aim = k + st.key; if ((m.am = (m.am || 0) + 1) % 5 === 1) me.log(st.key + ' marked on the sea at ' + k + ' (ships ' + Math.round(K7.ship) + ' seen)'); } }
        else if (st && c) {
          const shut = me.foe.blds.some(b => (b.veil && Math.hypot(b.x - c.x, b.y - c.y) < (b.cat === 'hq' ? 97 : 390)) || (b.abm && st.key === 'icbmsilo' && Math.hypot(b.x - c.x, b.y - c.y) < 150)), k = shut ? 'auto' : Math.round(c.x) + ',' + Math.round(c.y);
          if (m.aim !== k + st.key && me.aim(st.id, shut ? null : { x: c.x, y: c.y })) { m.aim = k + st.key; if ((m.am = (m.am || 0) + 1) < 7) me.log(st.key + (shut ? ': their ' + c.key + ' is shielded, it picks its own mark' : ' marked on their ' + c.key + ' at ' + k)); }
        }
      }
      // ---- 7c. artillery in the front row of the base: no unit slot, armor-piercing shells that go through the tanks of its Age. Only while the line stands in its reach (then we need it), after the next Age is paid
      if (a >= 3 && m.done && !me.hot && (me.researching || a === 5) && t >= (m.btT || 0)) {
        m.btT = t + 2; const key = [0, 0, 0, 'howitzer', 'sph', 'choirbat'][a], WD = wide, DX = map === 'coast' ? 240 : 0, reach = (724 + DX + range(key) * (race === 'dwarf' ? 1.1 : 1)) / WD, N = me.blds('arty'), free = () => me.mat - (m.hold || 0) - (a === 5 ? 12000 : 0);
        if (m.fr < reach + 0.03) {
          const old = N.filter(b => b.age < a && b.ready && !b.busy && b.refit != null); let n = 0;
          for (const b of old) if (n < 4 && free() > b.refit * 1.1 && me.refit(b.id)) n++;
          const want = a === 3 ? 8 : a === 4 ? 12 : me.mat > 150000 ? 34 : me.mat > 60000 ? 26 : me.mat > 30000 ? 20 : 14, X = a === 5 ? [724, 636, 548, 460] : [724, 636, 548];
          if (a === 5 && free() > 15000) { let u = 0; for (const b of N.filter(b => b.age === 5 && b.ready && !b.busy && b.up != null).sort((q, r) => q.level - r.level)) { if (u >= 4 || b.up > free() * 0.2) break; if (me.upgrade(b.id)) u++; else break; } }
          for (let q = 0; q < 3 && !old.length && N.length + q < want && free() > me.cost(key) * 1.15; q++) {
            let ok = false, stop = false; for (const x of X) { for (let k = 0; k < 17 && !ok && !stop; k++) { ok = me.build(key, { x: x + DX, y: 368 + 40 * (k & 1 ? (k + 1) / 2 : -k / 2) }); if (!ok && /Material|supply|orders/i.test(me.why || '')) stop = true; } if (ok || stop) break; }
            if (!ok) { m.btT = t + 8; if (!stop && a === 5 && me.mat > 60000 && (m.bs || 0) < 10) { const x = me.blds(b => b.ready && !b.busy && b.x > 440 + DX && b.cat === 'defense' && !b.arty && !b.abm && !b.veil).sort((q, r) => q.age - r.age || q.paid - r.paid)[0]; if (x && me.sell(x.id)) { m.bs = (m.bs || 0) + 1; m.btT = t + 2; } } break; } m.bt = (m.bt || 0) + 1; if (m.bt === 1 || m.bt % 6 === 0) me.log('battery ' + (N.length + q + 1) + ' of ' + want + ' in the front row, line at ' + m.fr.toFixed(2));
          }
        }
      }
      // the defense school gives the batteries reach, then rate and weight of fire
      if (a === 5 && m.done && !me.hot && me.mat > 40000 && t >= (m.bsT || 0) && me.count('arty') >= 8) {
        m.bsT = t + 5; const d = me.docs('bastion');
        if (!d) me.build('sanctum'); else { const i = [2, 10, 3, 1, 14].find(i => d.offer.includes(i)), b = me.blds('bastion')[0]; if (b && b.ready && !b.busy) { if (b.age < a && b.refit != null) me.refit(b.id); else if (i != null && d.room > 0 && me.mat > d.cost * 2) me.doctrine('bastion', i); else if (b.up != null && b.level < 6 && me.mat > b.up * 4) me.upgrade(b.id); } }
      }
      // ---- 8. anti-air by hand (at the cap Expert builds no new halls): tracks and fighters, as many as their aircraft ask for. The threat falls one step a minute
      if ((m.lv || 0) >= (m.sky || 0)) { m.sky = m.lv || 0; m.skT = t; } else if (t - m.skT > 60) { m.sky--; m.skT = t; }
      if (a >= 3 && m.done && t >= (m.fkT || 0) && (a > 3 || me.researching) && !me.hot) {
        m.fkT = t + 5; const lv = m.sky || 0, nk = me.count(b => FK.includes(b.key)), nf = me.count(b => FT.includes(b.key)), wk = [[1, 2, 3, 5], [2, 3, 5, 7], [2, 4, 6, 9]][a - 3][lv], wf = [[0, 0, 1, 2], [0, 1, 3, 5], [0, 2, 4, 7]][a - 3][lv];
        const key = nk < wk && (nk <= nf * 2 || nf >= wf) ? FK[a - 3] : nf < wf ? FT[a - 3] : nk < wk ? FK[a - 3] : null;
        if (key && me.foe.age >= 3 && me.mat - (m.hold || 0) * (lv > 1 ? 0.5 : 1) > me.cost(key) * 1.2) {
          if (me.build(key)) {
            if (lv > 1 && a > 3 && me.units > me.cap * 0.95 && tanks.length > 12) { const x = tanks.filter(b => b.ready && !b.busy).sort((p, q) => p.level - q.level || p.id - q.id)[0]; if (x) me.sell(x.id); }
            if ((m.aaN = (m.aaN || 0) + 1) % 4 === 1) me.log('their aircraft, threat ' + lv + ': ' + key + ' (' + nk + ' halls of tracks, ' + nf + ' of fighters)');
          }
        }
        for (const b of me.blds(b => FT.includes(b.key) || FK.includes(b.key))) if (b.age < a && b.ready && !b.busy && b.refit != null && me.mat - (m.hold || 0) > b.refit * 1.1) { me.refit(b.id); break; }
      }
      // ---- 9. rich in the last Age: more tank halls, every doctrine, levels
      if (a === 5 && m.done && t >= (m.more || 0) && !me.hot) {
        m.more = t + 5; const thin = me.units < me.cap * 0.9, gw5 = (soft > 0.35 ? 7 : 4) + dw * 2;
        if (gunH.length < gw5 && me.mat > me.cost(GL[4]) * 1.3) { if (me.build(GL[4]) && gunH.length + 1 === gw5) me.log(gw5 + ' gun halls'); } if (me.mat > (thin ? me.cost(R.n5 || R.mob[5]) : 9000) && tanks.length < HALLS[5] + 10 && !me.build(R.n5 || R.mob[5]) && /room/i.test(me.why || '')) { const x = me.blds(b => b.ready && b.cat === 'defense' && !b.abm && !b.veil && !b.aa && !b.arty).sort((q, r) => q.age - r.age || q.paid - r.paid)[0]; if (x && (m.ds = (m.ds || 0) + 1) < 5) me.sell(x.id); }
        if (!m.last) { m.last = 1; me.tune({ worth: { 'level:mob': 3, 'level:guns': 3, 'level:air': 2, 'level:foot': 1.5, 'level:eco': 0.4, 'level:treasury': 0.4, 'level:armory': 3, 'level:drill': 2, doctrine: 2 } }); }
      }
      // ---- 9b. rich for good (all halls at their last level, the bank only grows): Material wins nothing any more, so the council changes from Living off the land to Fresh reserves: every unit hits and lasts better
      // in its first 30 s of fighting. The choice lives in the building: it is sold and built again in the same place, about 25 s without a doctrine, 7200 Material
      if (a === 5 && m.done && !m.sw && p.path[5] === 2 && !me.hot && t - m.at > 60 && me.mat > 100000 && me.units > me.cap * 0.93 && m.fr > 0.3) {
        const c = me.blds(b => b.war)[0];
        if (c && c.ready) { m.sw = 1; me.tune({ path: { 2: 1, 3: 1, 4: 1, 5: 1 }, temple: [0, 1, 2, 3, 5, 10] }); const bank = Math.round(me.mat); if (me.sell(c.id)) { const ok = me.build('warconclave', { x: c.x, y: c.y }) || me.build('warconclave'); me.log('bank ' + bank + ': the council changes from Living off the land to Fresh reserves' + (ok ? '' : ' (no place yet: ' + me.why + ')')); } }
      }
      // ---- 10. every 20 s: what kills us decides the mix
      if (t < (m.next || 0)) return; m.next = t + 20;
      if (a < 2 || F.lost < 1500) return;
      const by = k => (F.byFoe[k] || 0) / F.lost, w = Object.assign({}, base[a]), G = me.foe.kinds, all = (G.foot || 0) + (G.mob || 0) + (G.guns || 0) + (G.air || 0) + 1, hawks = HAWKS.reduce((s, u) => s + (me.foe.comp && me.foe.comp[u] || 0), 0), sky = Math.max(by('air') * (hawks > me.foe.air * 0.7 ? 0.5 : 1), (me.foe.air - hawks) / all), arm = Math.max(by('mob'), (G.mob || 0) / all);
      let why = '';
      if (by('guns') + by('artyB') > 0.4) { w.foot *= 0.6; w.mob *= 1.15; w.air = 0.12; why = 'their guns kill: armor and air'; }
      else if (arm > 0.45 && a >= 3) { if (a === 3) w.foot = 0.35; else { w.mob += 0.05; w.guns = 0.12; w.air = 0.12; } why = a === 3 ? 'their tanks: anti-tank foot beside ours' : 'their tanks: ours and gunships'; }
      else if (by('foot') > 0.4) { w.guns += 0.1; why = 'their foot kills: guns'; }
      const lv = sky > 0.42 ? 3 : sky > 0.26 ? 2 : sky > 0.12 ? 1 : 0; m.lv = lv;
      if (lv) { w.aa = [0, 0.06, 0.12, 0.18][lv]; w.fighter = [0, 0.02, 0.05, 0.09][lv]; w.air = Math.min(w.air || 0, 0.06); why += ' | air threat ' + lv; }
      const at5 = a >= 4 && arm > 0.45; if (at5 !== !!m.at5) { m.at5 = at5; const L = {}; for (const u of ATU) L[u] = at5 ? 3 : 1; for (const u of MEN) L[u] = at5 ? 0.15 : 1; me.tune({ like: L }); }
      if (a + why !== m.why) { m.why = a + why; const M = p.mix.slice(); M[a] = w; me.tune({ mix: M }); if (why) me.log(why + ' (lost ' + F.lost + ', destroyed ' + F.destroyed + ')'); }
    }
  };
} };
},
// ---------- depth ----------
depth: function (module, Math) {
// FORTRESS, round 3: the army walks out of its own works stronger than it came in (Counterattack: more damage, faster fire, healing, a quarter less taken for the next 15 to 40 seconds of fighting),
// and the guns of the fortress, artillery emplacements in the FRONT row of the base, shell whatever comes within their reach; they take no unit spot.
// Around that: tank halls ready before an Age opens and turned over in its first seconds, long guns behind the tanks, flak on tracks as soon as they fly, the next Age before anything dear,
// one strike building for their council, a shield over ours. At the 300-unit cap soldiers' halls are sold: only better units make a stronger army then.
module.exports = { doctrine: 'depth', plan: ({ race, foe, map, sea, wide, range }) => {
  const ART = [0, 'trebuchet', 'siegemortar', 'howitzer', 'sph', 'choirbat'], REACH = ART.map(range), SCHOOL = [0, 'engineers', 'engcorps', 'fortbureau', 'defcommand', 'sanctum'];
  const DX = map === 'coast' ? 240 : 0, WIDE = wide, K = race === 'dwarf' ? 1.1 : 1;
  // halls by name. TANK: the riders' line, tanks from Age 3 on, the walker of Age 5 last. GUN: the guns of Ages 3-5. FK: anti-air on tracks, Ages 3-5
  const TANK = { human: ['stables', 'cavyard', 'depot', 'armorworks', 'ossuaryworks', 'sepulchrevault'], orc: ['tuskbackpens', 'goretuskpens', 'mammothpens', 'steelhidepens', 'behemothpens', 'ironmawpit'],
    elf: ['elkpaddock', 'moonpaddock', 'skimmeryard', 'lumenskimmeryard', 'starskimmeryard', 'stridergrove'], dwarf: ['rampens', 'ramstables', 'crawlerworks', 'boreworks', 'landshipworks', 'walkerforge'] }[race];
  const GUN = { human: ['mortarpit', 'rocketbat', 'foundry'], orc: ['lobberpit', 'rhinopens', 'bombardforge'], elf: ['stargrove', 'mirrorgrove', 'starcallergrove'], dwarf: ['howitzerworks', 'railhowitzerworks', 'driverforge'] }[race];
  const FK = { human: ['flakgarage', 'addepot', 'hosannachancel'], orc: ['scrapflakyard', 'rocketflakyard', 'emberflakforge'], elf: ['aetherbowglade', 'skylanceglade', 'sentinelspire'], dwarf: ['steamflakworks', 'deepflakworks', 'coreflakforge'] }[race];
  const FI = { human: ['airfield', 'jetbase', 'roost'], orc: ['vultureeyrie', 'kitepit', 'emberkitepit'], elf: ['swifteyrie', 'swiftspire', 'starswiftspire'], dwarf: ['kitefield', 'hawkfield', 'runehawkfield'] }[race]; // fighters
  const LONG = race === 'dwarf' ? 1 : 0; // its guns reach a tenth further than any other's: one or two more of them
  const MIX = [0, { foot: 0.6, mob: 0.25, guns: 0.15, air: 0 }, { foot: 0.6, mob: 0.32, guns: 0.08, air: 0 }, { foot: 0.38, mob: 0.44, guns: 0.18, air: 0 }, { foot: 0.1, mob: 0.63, guns: 0.27, air: 0 }, { foot: 0.05, mob: 0.68, guns: 0.27, air: 0 }];
  const AT = /atsection|atgmpost|reliquary|chargespearpit|breachspearpit|bloodlancepit|sunlanceglade|lanceglade|starlanceglade|gunfoundry|railfoundry|corefoundry/; // tank hunters are sold last
  const PERKS = ['plunder', 'economy', 'academy', 'mounted', 'edge', 'volley', 'drill', 'medics', 'sight', 'ranges', 'gunnery'];
  const COUNCIL = /council|staffcollege|generalstaff|jointcommand|warconclave/;
  return {
    path: { 2: 2, 3: 2, 4: 2, 5: 2 }, council: [0, 2, 4, 6, 8, 10], temple: [0, 1, 2, 3, 5, 8],
    faith: 'blood', tenets: { 2: 0, 3: 1, 4: 0, 5: 0 }, faithAt: 236, warAt: 236, ageAt: [0, 130, 270, 400, 560],
    perks: PERKS.slice(), mix: MIX.slice(), hero: 'aura', heroes: [0, null, ['aura'], ['aura'], ['aura'], ['aura']], heroGap: 30, heroUps: [0, 2, 3, 3, 4, 10], heroVal: { a_dmg: 16, a_rof: 13, a_dr: 13, a_regen: 9, a_radius: 9 },
    strikes: [0, 0, 0, 0, 0, 1], strikeKey: 'orbital', kits: [0, 0, 0, 0, 0.1, 0.35],
    level: { walls: 4, aa: 0.3, def: 0.8 }, worth: { wall: 0.3 },
    share: [0, 0, 0.08, 0.1, 0.16, 0.45],
    list: (a, me) => a <= 2 ? [['doc', 'treasury', [0, 3]], a === 2 ? ['doc', 'armory', [1, 3]] : null] : a === 3 ? [['doc', 'treasury', [0, 13, 3]], ['doc', 'armory', [3, 8, 1]], ['doc', 'drill', [2, 14, 5]]]
      : [['doc', 'treasury', [9]], ['doc', 'armory', a > 4 ? [6, 12, 8, 3] : [6, 8, 3]], ['doc', 'drill', [2, 14, 5, 11]], me.count('arty') >= 6 ? ['doc', 'bastion', [2, 1, 3, 10, 14]] : null, ['doc', 'treasury', [9, 13]], ['lv', 'mob', a > 4 ? 5 : 2], ['lv', 'guns', a > 4 ? 3 : 2], ['doc', 'armory', a > 4 ? [6, 12, 8, 3, 2, 1, 4] : [6, 8, 3, 2, 1]], ['doc', 'drill', [2, 14, 5, 11, 8, 1]]],
    turn(me) {
      const m = me.memo, t = me.t, a = me.age, F = me.fight, front = me.front, key = ART[a], p = me.plan, E = me.foe, R = me.researching;
      if (m.age !== a) { m.age = a; m.at = t; }
      if (R && m.ra !== a) { m.ra = a; m.rt = t; if (a === 1) me.tune({ faithAt: 0, warAt: 0 }); } // temple and council while Age 2 is on its way: they cost it no time then
      m.fr = m.fr == null ? front : m.fr * 0.9 + front * 0.1; // the line over the last twenty seconds
      const inAge = t - m.at, left = R ? [0, 45, 55, 70, 90][a] - (t - m.rt) : 0, spend = R || a === 5, safe = !me.hot && front > 0.29 && me.hq > 0.6, foeV = E.ground + E.air;
      const halls = me.blds('any').filter(b => b.group), tanks = halls.filter(b => TANK.includes(b.key)), guns = halls.filter(b => b.group === 'guns'), flak = halls.filter(b => FK.includes(b.key)), figh = halls.filter(b => FI.includes(b.key)), N = me.blds('arty');
      m.full = me.units >= me.cap - 5 ? (m.full || 0) + 1 : 0;
      const noRoom = () => /room|place|close/i.test(me.why || ''), blocked = () => /Material|supply|orders/.test(me.why || '');
      let hold = 0; // Material kept from Expert this turn
      // ---- 1. opening: the counting house and its +20% income after the first six Material buildings
      if (a === 1 && t > 12 && !m.tre) {
        const d = me.docs('treasury');
        if (!d) { if (me.count('income') >= 6) { if (me.mat >= 200) me.build('treasury'); else hold = me.mat; } }
        else if (!d.picks.includes(0)) { const b = me.blds('treasury')[0]; if (b && b.ready && !me.doctrine('treasury', 0)) hold = Math.min(me.mat, d.cost); }
        else m.tre = 1;
      }
      // ---- 2. supply never short (Expert cannot see to it while we save)
      if (a >= 3 && me.demand > me.supply - (a === 5 && me.mat > 8000 ? 50 : 8) && me.blds('supply').filter(b => !b.ready).length < 3) me.build('supply');
      // ---- 3. the moment an Age opens its tank halls are turned over, before anything else is bought: armor one Age ahead is nearly immune. Then flak and guns, in Age 3 the soldiers' halls too (cheap)
      let turned = true;
      if (a >= 3) {
        const ripe = l => l.filter(b => b.age < a && b.ready && !b.busy && b.refit != null).sort((x, y) => x.refit - y.refit), l1 = ripe(tanks), l2 = ripe(a === 3 ? halls.filter(b => !tanks.includes(b)) : m.lv ? flak.concat(figh, guns) : guns.concat(flak, figh)); let n = 0;
        for (const b of l1.concat(l2)) { if (n >= 9) break; const nk = TANK[a - 1], c = me.cost(nk);
          if (b.level > 2 && tanks.includes(b) && b.refit > c && me.mat >= c) { if (me.sell(b.id)) { me.build(nk, { x: b.x, y: b.y }); n++; } continue; } // levels multiply the price of turning over: a new hall is cheaper then
          if (me.mat >= b.refit && me.refit(b.id)) n++; }
        turned = l1.length <= n || inAge > 40;
        if (!turned && !me.hot) hold = me.mat;
      }
      // ---- the two perks of the Age as soon as the tank halls are paid
      if (a >= 3 && turned && !me.hot && me.slots() > 0 && t >= (m.pk || 0) && (spend || a === 4 && inAge > 12)) { m.pk = t + 2; const k = PERKS.find(k => !me.perks.includes(k)); if (k && me.mat >= me.perkPrice(k)) me.perk(k); }
      // ---- 4. the sky: how much of their army flies, how much of our dead fell to aircraft. Flak on tracks goes with the army (batteries in the base stand far behind it)
      if (t >= (m.skT || 0)) { m.skT = t + 8; const s = Math.max(E.air / Math.max(1, foeV), F.lost > 2000 ? 0.8 * (F.byFoe.air || 0) / F.lost : 0), now = s > 0.42 ? 3 : s > 0.24 ? 2 : s > 0.1 ? 1 : 0, was = m.lv || 0;
        if (now >= was) { m.lv = now; m.lvD = t + 50; } else if (t > (m.lvD || 0)) { m.lv = was - 1; m.lvD = t + 40; }
        if (m.lv !== was) { me.log('air threat ' + m.lv + ' (' + Math.round(100 * s) + '%)'); }
        const L = a < 3 ? [0.3, 0.8, 1.1, 1.3][m.lv] : [0.25, 0.3, 0.45, 0.6][m.lv]; if (L !== m.aaL) { m.aaL = L; me.tune({ level: { aa: L } }); } }
      const lv = m.lv || 0, wantFk = a < 3 ? 0 : [[0, 1, 3, 4], [0, 2, 4, 7], [0, 2, 5, 8]][a - 3][lv], wantFi = a < 3 ? 0 : [[0, 1, 2, 4], [0, 1, 3, 5], [0, 1, 4, 7]][a - 3][lv], wantG = a < 3 ? 0 : a === 3 ? (R ? 3 + LONG : 0) : a === 4 ? (R ? 6 : 4) + LONG : 9 + 2 * LONG, wantT = [0, 0, R ? 6 : 0, R ? 10 : 6, R ? 16 : 11, 20][a];
      const tankKey = i => a === 5 ? TANK[4 + (i + (race === 'elf' ? 1 : 0)) % 2] : TANK[a - 1];
      const make = () => { // room for a dear hall: the oldest soldiers' hall or an old defense goes
        const x = me.blds(b => b.ready && !b.busy && (b.group === 'foot' && a > 3 || b.cat === 'defense' && !b.arty && !b.abm && !b.veil && !b.ram && b.age < a)).sort((q, r) => q.age - r.age || q.paid - r.paid)[0]; return !!(x && me.sell(x.id)); };
      let short = false; // a hall we still need before saving for the next Age
      if (a >= 2 && !me.hot && turned && t >= (m.hT || 0) && (a < 5 || t >= m.at + 6)) {
        let n = 0; const res = a < 5 && R ? 14 : -1; // nothing new in the last seconds before an Age: the price of turning the halls over is put aside then
        const go = (k, have, want) => { while (n < 4 && have < want) { const kk = typeof k === 'function' ? k(have) : k; if (me.mat < me.cost(kk)) { short = true; return; } if (me.build(kk)) { n++; have++; } else { if (noRoom()) make(); return; } } };
        if (!(R && left <= res)) {
          if (lv > 1) { go(FK[a - 3], flak.length, wantFk); go(FI[a - 3], figh.length, wantFi); }
          if (a > 3 || R) go(tankKey, tanks.length, Math.min(wantT, 8));
          if (a >= 3 && lv === 1) { go(FK[a - 3], flak.length, wantFk); go(FI[a - 3], figh.length, wantFi); }
          if (a >= 3 && (spend || inAge > 14)) go(GUN[a - 3], guns.length, (me.army.guns || 0) > 0.36 * me.army.total ? 0 : wantG);
          if (a > 3 || R) go(tankKey, tanks.length, wantT);
        }
        if (n) m.hT = t + 2;
      }
      // at the end of a research the price of turning the tank halls over is put aside
      m.put = 0;
      if (R && a >= 2 && !me.hot && left < 22) { const need = tanks.length * [0, 0, 340, 1250, 2900][a] * 0.95, now = need - me.income * Math.max(0, left - 2) * 0.8; if (now > 0) { m.put = Math.min(me.mat, now); hold = Math.max(hold, m.put); } }
      // ---- 5. the batteries: only while the fighting line is in their reach (seven of them stood idle whole matches), then they destroy their own price in a minute or two
      let waiting = false; const doc = me.docs('bastion'), dp = doc ? doc.picks : [];
      const far = x => (x + DX + REACH[a] * K * (1 + (me.perks.includes('ranges') ? 0.12 : 0) + (dp.includes(2) ? 0.12 : 0) + (dp.includes(10) ? 0.16 : 0))) / WIDE - m.fr, gap = far(724); // how far beyond the line a battery at x can shoot, as a share of the map
      const place = () => { for (const x of a === 5 ? [724, 636, 548, 460, 372, 284, 196, 108] : [724, 636, 548]) { if (x < 548 && far(x) < 0.06) break; for (let k = 0; k < 15; k++) { const y = 368 + 40 * (k & 1 ? (k + 1) / 2 : -k / 2); if (me.build(key, { x: x + DX, y })) return true; if (blocked()) return false; } } return false; };
      if (a >= 2 && !me.hot && turned && !m.put) {
        const want = a === 2 ? (gap > 0.03 && m.fr < 0.4 ? 3 : 0) : a === 3 ? (gap < 0 ? 0 : R ? (gap > 0.03 ? 10 : 6) : gap > 0.03 ? 5 : 0) : a === 4 ? (gap < 0 ? 0 : R ? (gap > 0.04 ? 14 : 8) : gap > 0.05 ? 8 : 0) : gap < 0.04 || tanks.length < 14 ? 0 : me.mat > 200000 ? 60 : me.mat > 60000 ? 36 : me.mat > 25000 ? 22 : me.mat > 14000 ? 12 : 0;
        const old = N.filter(b => b.age < a && !b.busy && b.ready); let n = 0;
        if (gap > 0.02 && (a < 5 || me.mat > 12000 && tanks.length >= 14)) for (const b of old) if (n < 4 && me.mat >= b.refit && me.refit(b.id)) n++;
        waiting = a < 5 && gap > 0.02 && old.length > n;
        if (!waiting && N.length < want && (!short || a === 3)) { let q = 0, stop = false; while (q < (me.mat > 60000 ? 7 : 3) && N.length + q < want && me.mat >= me.cost(key)) { if (place()) q++; else { stop = !blocked(); break; } } if (q && (N.length + q >= want || t >= (m.bl || 0))) { m.bl = t + 30; me.log('batteries ' + (N.length + q) + '/' + want + ', reach ' + gap.toFixed(2) + ' beyond the line'); } waiting = N.length + q < want && !stop;
          // the last Age, the army at its limit, Material by the hundred thousand: only guns that take no unit spot make us stronger now. What the army no longer needs makes room for them, two batteries for a hall
          if (stop && a === 5 && me.mat > 90000 && far(300) > 0.05) for (let z = 0; z < 2; z++) {
            const own = me.blds(b => b.ready && !b.busy), low = l => l.sort((x, y) => x.level - y.level || x.paid - y.paid)[0], pr = me.prod.total * 60;
            const v = low(own.filter(b => b.group === 'foot')) || low(own.filter(b => b.cat === 'defense' && !b.arty && !b.abm && !b.veil && !b.ram)) || (lv ? null : low(own.filter(b => FK.includes(b.key) || FI.includes(b.key)))) || (m.full > 8 && pr > 1.7 * F.lost ? low(tanks.length > 15 ? tanks.filter(b => b.ready && !b.busy) : []) || (guns.length > 6 ? low(guns.filter(b => b.ready && !b.busy)) : null) : null);
            if (!v || !me.sell(v.id)) break; let g = 0; for (const dy of v.group === 'mob' || v.group === 'air' ? [-20, 20] : [0]) if (me.build(key, { x: v.x, y: v.y + dy })) g++; m.gun = (m.gun || 0) + 1; if (m.gun % 8 === 1) me.log(v.key + ' level ' + v.level + ' makes room for ' + g + ' batteries (' + m.gun + ')');
          } }
        if (a >= 3 && spend && N.length >= 6 && gap > 0) { if (!doc) { if (me.mat > me.cost(SCHOOL[a])) me.build(SCHOOL[a]); } else { const i = [2, 1, 3, 10, 14].find(i => doc.offer.includes(i)); if (i != null && doc.room > 0 && me.mat >= doc.cost) me.doctrine('bastion', i); } }
      }
      // ---- 6. the next Age before anything dear
      if (a >= 3 && a < 5 && !R && inAge > 3) {
        const thin = me.units < me.cap * (a === 3 ? 0.55 : 0.6) && me.army.total < foeV * 1.2; // too few left to hold the line
        if (safe && !thin) { if ((!waiting || inAge > 25) && me.mat >= me.ageCost()) { if (me.ageUp()) { me.log('Age ' + (a + 1) + ' ordered, front ' + front + ', batteries ' + N.length + ', units ' + me.units + ', halls ' + tanks.length + ' tanks ' + guns.length + ' guns ' + (flak.length + figh.length) + ' anti-air'); } } else if (a === 3 || inAge > 16) hold = me.mat; }
        else if (!m.un || t - m.un > 60) { m.un = t; me.log('not safe (front ' + front + ', units ' + me.units + '): the army first'); }
      }
      // ---- 7. loadouts: +50% health, +35% damage for half a tank's price each time one leaves the hall. Never before the next Age is ordered (they ate the price of Age 5)
      if (a >= 4 && t >= (m.kT || 0)) { m.kT = t + 4; const on = m.kit ? spend && me.mat > 1500 : a === 5 ? me.mat > 6000 && turned : R && me.mat > 5000 && left > 20; if (!!m.kit !== on) { m.kit = on; if ((m.kl = (m.kl || 0) + 1) < 5) me.log(on ? 'elite loadouts' : 'loadouts off'); }
        let n = 0; for (const b of halls) { if (n >= 7) break; const w = on && (b.group === 'mob' || b.group === 'guns') && b.age === a ? me.kits(b.id).length : 0; if (b.ready && b.kit !== w && me.kit(b.id, w)) n++; } }
      // ---- 8. the army is full: the oldest halls fill every free spot first, and they are the soldiers'. They are sold, tanks and guns take the spots
      if (a >= 3 && m.full > 4 && t >= (m.nextS || 0) && !me.hot && tanks.length >= 5 && turned) {
        const idle = flak.length + figh.length > 2 && !lv && t > (m.lvD || 0) + 30 ? flak.concat(figh).filter(b => b.ready && !b.busy).sort((x, y) => x.age - y.age || x.paid - y.paid)[0] : null; if (idle && me.sell(idle.id)) m.nextS = t + 8; // nothing flies any more
        const l = halls.filter(b => b.group === 'foot' && b.ready && !b.busy).sort((x, y) => AT.test(x.key) - AT.test(y.key) || x.age - y.age || me.cost(x.key) - me.cost(y.key));
        if (l.length > [0, 0, 0, 7, 3, 1][a] && me.sell(l[0].id)) { m.nextS = t + (a === 5 ? 4 : 6); m.sold = (m.sold || 0) + 1; if (m.sold % 5 === 1) me.log('army full: sold ' + l[0].key + ' (' + m.sold + ')'); }
      }
      // ---- 9. our strike building: a silo (18,000) once Age 5 is paid and the change-over lies in the bank, the lance (32,500) in Age 5; two minutes to build, the first salvo a whole reload later. It goes for the war council and the schools beside it
      const st = me.blds(b => b.strike)[0], cc = me.blds(b => b.war)[0];
      if (a >= 4 && turned && st && st.age < a && st.ready && !st.busy && !me.hot && (a === 4 || inAge > 20) && me.mat >= st.refit && me.refit(st.id)) me.log(st.key + ' refitted for the new Age');
      const later = a === 4 ? Math.max(0, tanks.length * 2755 - me.income * Math.max(0, left - 2) * 0.8) : 0; // what the change-over to Age 5 still needs from the bank
      if (a >= 4 && turned && !st && !me.hot && spend && me.mat - later > me.cost(a === 4 ? 'icbmsilo' : 'orbital') * 1.2 && me.build(a === 4 ? 'icbmsilo' : 'orbital')) me.log('a strike building for their council');
      if (st && st.ready && t >= (m.aimT || 0)) {
        m.aimT = t + 8; const B = E.blds, r = st.key === 'bomberwing' ? 45 : st.key === 'icbmsilo' ? 105 : 85, veil = B.filter(b => b.veil), abm = B.filter(b => b.abm), dd = (x, y) => Math.hypot(x.x - y.x, x.y - y.y); let best = null, bv = 5;
        const val = b => b.cat === 'support' ? (COUNCIL.test(b.key || '') ? 7 : 4) : b.cat === 'econ' || b.cat === 'spawner' ? 0.6 : 0.2;
        for (const c of B) { if (c.cat === 'hq') continue; let v = 0; for (const o of B) if (o.cat !== 'hq' && dd(o, c) < r) v += val(o); if (st.key === 'icbmsilo') for (const g of abm) if (dd(g, c) < 150) v *= 0.4; if (a === 5) for (const g of veil) if (dd(g, c) < 390) v *= 0.6; if (v > bv) { bv = v; best = c; } }
        const k = best ? best.x + ',' + best.y : 'auto'; if (k !== m.mark && me.aim(st.id, best ? { x: best.x, y: best.y } : null)) { m.mark = k; if ((m.marks = (m.marks || 0) + 1) < 4) me.log(st.key + ' marked at ' + k + (best ? ' (' + (best.key || best.cat) + ')' : '')); }
      }
      // ---- 10. theirs comes for our dearest cluster, most often the council and the schools: a missile battery beside it in Age 4, a dome in Age 5 (a hall makes room if there is none)
      if (cc && a >= 4 && turned && !me.hot && t >= (m.gT || 0) && (a === 5 && inAge > 12 || a === 4 && inAge > 30)) {
        m.gT = t + 6; const own = me.blds(b => !b.wall && b.cat !== 'line'); let T = cc, tv = -1; for (const c of own) { let v = 0; for (const o of own) if (Math.hypot(o.x - c.x, o.y - c.y) < 110) v += o.paid || 0; if (v > tv) { tv = v; T = c; } }
        const near = (b, q, r) => Math.hypot(b.x - q.x, b.y - q.y) < r, k = a === 5 ? 'veilgen' : 'abm', r = a === 5 ? 330 : 140, seen = E.blds.some(b => /icbmsilo|orbital|plasmacannon/.test(b.key || ''));
        const have = me.count(k === 'abm' ? 'abm' : 'veil'), most = a === 5 ? (me.mat > 150000 ? 5 : me.mat > 40000 ? 3 : me.mat > 14000 ? 2 : 1) : seen || R ? 2 : 1; let q = [T, cc].find(q => !me.blds(b => (a === 5 ? b.veil : b.abm) && near(b, q, r + 6)).length); if (!q && a === 5 && have < most) q = have & 1 ? cc : T; // domes over each other hold longer
        if (q && have < (a === 5 ? Math.max(2, most) : most) && me.mat > me.cost(k) + 300 && (a === 5 || R || seen && inAge > 45)) {
          let ok = false; for (const d of a === 5 ? [90, 170, 250, 310] : [60, 90, 125]) for (let i = 0; i < 10 && !ok; i++) { ok = me.build(k, { x: Math.round(q.x + d * Math.cos(i * 0.628)), y: Math.round(q.y + d * Math.sin(i * 0.628)) }); if (!ok && blocked()) i = 99; }
          if (!ok && !blocked()) { const v = me.blds(b => (b.group === 'mob' || b.group === 'air' || b.group === 'guns') && b.ready && !b.busy && near(b, q, r)).sort((x, y) => x.paid - y.paid)[0]; if (v && me.sell(v.id)) ok = me.build(k, { x: v.x, y: v.y }); }
          if (ok) me.log((a === 5 ? 'dome' : 'missile battery') + ' over our ' + (q === cc ? 'council' : 'dearest corner')); else m.gT = t + 16;
        }
      }
      // ---- 11. riches: the champion while Age 5 is on its way, then levels for halls and schools, hero upgrades. In the last Age nothing is left to save for
      if (a === 4 && R && me.mat > 9000 && !me.heroes().some(h => h.kind === 'champion') && !me.training().includes('champion')) me.hero('champion');
      if (a === 5 && turned && !me.hot && t >= (m.riT || 0)) {
        m.riT = t + 2; let n = 0; const top = me.mat > 60000 ? 11 : 6; // levels, the cheapest first: halls of tanks and guns, batteries that reach the line, the schools; when Material overflows the strike building and the domes too
        if (me.mat > 12000) for (const b of tanks.concat(guns, lv ? flak.concat(figh) : [], gap > 0.05 ? N : [], me.blds('armory'), me.blds('drill'), me.blds('bastion'), me.mat > 80000 ? me.blds(b => b.strike || b.veil) : []).filter(b => b.age === 5 && b.up != null && b.ready && !b.busy).sort((x, y) => x.up - y.up)) { if (n >= top || me.mat < b.up + 7000) break; if (me.upgrade(b.id)) n++; }
        if (me.mat > 10000) { p.heroes[5] = ['aura', 'champion']; let q = 0; for (const k of ['a_exalt', 'a_dmg', 'a_rof', 'a_dr', 'a_radius', 'a_guard', 'a_rally', 'a_last', 'a_dread', 'a_regen', 'a_pen', 'c_hp', 'c_dmg', 'c_rof', 'c_armor']) while (q < 3 && me.mat > 7000 && me.heroUp(k)) q++; }
      }
      if (a >= 3 && a < 5 && R && me.units < me.cap * 0.7 && me.mat > 2500 && t >= (m.rT || 0)) { m.rT = t + 8; if (me.recruit(10, 'inf')) me.log('recruits fill the line, units ' + me.units); }
      // ---- 12. walls only when the line comes near them
      const wl = m.fr < 0.36 || me.hot ? 14 : 4; if (wl !== m.wl && t >= (m.wt || 0)) { m.wl = wl; m.wt = t + 20; me.tune({ level: { walls: wl, def: wl > 4 ? 1.4 : 0.8 }, worth: { wall: wl > 4 ? 1.2 : 0.3 } }); if (a > 1) me.log('walls ' + wl + ', front ' + m.fr.toFixed(2)); }
      // ---- 13. what they field and what kills us sets the mix (for the halls Expert picks)
      if (a >= 3 && t >= (m.mixT || 0)) {
        m.mixT = t + 20; const kd = E.kinds, tot = (kd.foot || 0) + (kd.mob || 0) + (kd.guns || 0) + (kd.air || 0) + 1, s = k => F.lost > 3000 ? 0.5 * (kd[k] || 0) / tot + 0.5 * ((F.byFoe[k] || 0) + (k === 'guns' ? F.byFoe.artyB || 0 : 0)) / F.lost : (kd[k] || 0) / tot, w = Object.assign({}, MIX[a]); let why = '';
        if (s('guns') > 0.35) { w.foot *= 0.4; w.mob *= 1.2; why = 'their guns: no soldiers'; }
        else if (s('mob') > 0.45) { if (a === 3) w.foot *= 1.2; w.guns *= race === 'dwarf' ? 1 : 0.7; why = 'their tanks: tanks'; }
        else if (s('foot') > 0.5) { w.foot *= 0.6; w.guns *= 1.3; why = 'their soldiers: guns'; }
        w.fighter = [0, 0.03, 0.07, 0.12][lv]; w.aa = [0, 0.05, 0.1, 0.16][lv]; p.mix[a] = w; if (why !== m.why) { m.why = why; if (why) me.log(why); }
      }
      if (a >= 3 && m.wA !== a) { m.wA = a; me.tune({ worth: a === 5 ? { 'level:mob': 2.5, 'level:guns': 1.5, 'level:foot': 0.3, 'level:eco': 0.4, doctrine: 2, 'refit:foot': 0.2 } : { 'level:foot': 0.3, 'level:mob': 0.5, 'level:guns': 0.4, 'build:foot': 0.6 } }); }
      if (hold > 0) me.save(Math.min(me.mat, hold));
      if (t >= (m.nl || 0)) { m.nl = t + (a < 3 ? 60 : 40); me.log('front ' + front + ' army ' + Math.round(me.army.total / 1000) + 'k (tanks ' + Math.round((me.army.mob || 0) / 1000) + ' guns ' + Math.round((me.army.guns || 0) / 1000) + ') v ' + Math.round(foeV / 1000) + 'k, bank ' + Math.round(me.mat / 1000) + 'k, halls ' + tanks.length + '/' + guns.length + '/' + (flak.length + figh.length) + ', batteries ' + N.length + ' killed ' + Math.round((F.byMe.artyB || 0) / 1000) + ' of ' + Math.round(F.destroyed / 1000) + 'k, lost ' + Math.round(F.lost / 1000) + 'k'); }
    }
  };
} };
},
// ---------- lead ----------
lead: function (module, Math) {
// COMMAND, round 2 (the armies decide). The heart: a hero at the head of the army at all times. Within 190 (260 from Age 3) of the commander or the champion
// everything hits harder, fires faster and takes less (branch 0, Banner and voice); the commander's own aura multiplies on top and its upgrades reach the whole army at once.
// The champion is the second banner: it stands in the line, shields the commander with the same doctrine, and Blood heals it by a third of its health with every kill.
// Around them tanks in front and an artillery park behind, all within the banner's reach: the guns do most of the killing, lose almost nothing, and shell the enemy HQ from the middle of
// the map (live-lead-my4g17c9). Kills paid for it until 2026-12-26, nothing since.
module.exports = { doctrine: 'lead', plan: ({ race, foe, map, sea, wide, range }) => {
  const DX = map === 'coast' ? 240 : 0; // the base stands 240 further in on the coast
  const BRANCH = 2, CHAMP = 3, AURA = 1; // for the tests: branch of the doctrine, first Age of the champion, of the commander
  const K = {
    human: { foot: ['pikeyard', 'pikehall', 'mgschool', 'firebase', 'chapter'], mob: ['stables', 'cavyard', 'depot', 'armorworks', 'ossuaryworks'], guns: ['', 'cannonyard', 'mortarpit', 'rocketbat', 'foundry'], air: ['', 'mooringmast', 'bomberfield', 'helipad', 'eyrie'], fk: ['', 'skygunyard', 'flakgarage', 'addepot', 'hosannachancel'], scout: 'lodge' },
    orc: { foot: ['bloodpit', 'brutepit', 'shockpit', 'steelhidepit', 'bloodforgepit'], mob: ['tuskbackpens', 'goretuskpens', 'mammothpens', 'steelhidepens', 'behemothpens'], guns: ['', 'bombardpens', 'lobberpit', 'rhinopens', 'bombardforge'], air: ['', 'vultureroost', 'carrionroost', 'roceyrie', 'bloodroceyrie'], fk: ['', 'harpoonyard', 'scrapflakyard', 'rocketflakyard', 'emberflakforge'], scout: 'wolfkennel' },
    elf: { foot: ['thornguardhall', 'glaivehall', 'shardglade', 'shardstormglade', 'starsongglade'], mob: ['elkpaddock', 'moonpaddock', 'skimmeryard', 'lumenskimmeryard', 'starskimmeryard'], guns: ['', 'ballistagrove', 'stargrove', 'mirrorgrove', 'starcallergrove'], air: ['', 'glidereyrie', 'hawkeyrie', 'dragonflyglade', 'mothglade'], fk: ['', '', 'aetherbowglade', 'skylanceglade', 'sentinelspire'], scout: 'runnerslodge' },
    dwarf: { foot: ['shieldwallhall', 'halberdhall', 'crankworks', 'autogunworks', 'gatlingforge'], mob: ['rampens', 'ramstables', 'crawlerworks', 'boreworks', 'landshipworks'], guns: ['boltworks', 'bombardfoundry', 'howitzerworks', 'railhowitzerworks', 'driverforge'], air: ['', 'kitemast', 'zeppelindock', 'rotorpad', 'runebargedock'], fk: ['', '', 'steamflakworks', 'deepflakworks', 'coreflakforge'], scout: 'goatpens' }
  }[race];
  const BASE = {
    human: [0, { foot: 0.72, mob: 0.28 }, { foot: 0.62, mob: 0.35, guns: 0.03 }, { foot: 0.34, mob: 0.5, guns: 0.16 }, { mob: 0.74, guns: 0.16, foot: 0.1 }, { mob: 0.66, guns: 0.28, foot: 0.06 }],
    orc: [0, { foot: 0.68, mob: 0.32 }, { foot: 0.6, mob: 0.37, guns: 0.03 }, { foot: 0.35, mob: 0.5, guns: 0.15 }, { mob: 0.74, guns: 0.14, foot: 0.12 }, { mob: 0.76, guns: 0.17, foot: 0.07 }],
    elf: [0, { foot: 0.76, mob: 0.24 }, { foot: 0.67, mob: 0.3, guns: 0.03 }, { foot: 0.44, mob: 0.36, guns: 0.2 }, { mob: 0.48, guns: 0.36, foot: 0.16 }, { mob: 0.54, guns: 0.38, foot: 0.08 }],
    dwarf: [0, { foot: 0.62, mob: 0.23, guns: 0.15 }, { foot: 0.55, mob: 0.28, guns: 0.17 }, { foot: 0.3, mob: 0.42, guns: 0.28 }, { mob: 0.52, guns: 0.4, foot: 0.08 }, { mob: 0.54, guns: 0.4, foot: 0.06 }]
  }[race];
  const HOME = map === 'coast' ? 700 : 460;
  const BN = BRANCH === 2 ? [0, 1, 2, 3, 3, 4] : [0, 1, 2, 3, 3, 4], HN = BRANCH === 2 ? [0, 1, 1, 2, 3, 3] : [0, 1, 1, 1, 1, 1]; // banner halls and healers' halls by Age
  const GN = { human: [0, 2, 3, 4, 4, 10], orc: [0, 2, 3, 4, 4, 6], elf: [0, 2, 4, 6, 9, 12], dwarf: [0, 0, 4, 7, 11, 14] }[race]; // how many of them
  // the line of halls that stays artillery to the end: laid early, because older halls get the free slots first
  const GL = { human: ['range', 'marksrange', 'mortarpit', 'rocketbat', 'foundry'], orc: ['howlingden', 'bombden', 'lobberpit', 'rhinopens', 'bombardforge'], elf: ['marksmanglade', 'windrifleglade', 'stargrove', 'mirrorgrove', 'starcallergrove'], dwarf: ['', 'volleyworks', 'howitzerworks', 'railhowitzerworks', 'driverforge'] }[race];
  return {
    path: { 2: BRANCH, 3: BRANCH, 4: BRANCH, 5: BRANCH }, council: [0, 2, 4, 6, 8, 10], temple: [0, 1, 2, 3, 5, 8],
    faith: 'blood', tenets: { 2: 0, 3: 1, 4: 0, 5: 2 }, faithAt: 232, warAt: 232,
    perks: ['plunder', 'economy', 'academy', 'mounted', 'leader', 'spotters', 'guard', 'sight', 'edge', 'volley', 'drill'],
    mix: BASE, hero: 'aura', heroUps: 0, strikes: [0, 0, 0, 0, 0, 1], level: { aa: 0.6, def: 0.45, walls: 4 }, worth: { 'level:mob': 0.4, 'level:guns': 0.4, wall: 0.3 },
    specialists: { heal: HN, aura: BN, mage: BRANCH === 2 ? [0, 0, 1, 1, 2, 2] : [0, 0, 0, 0, 1, 1], after: { aura: 3, heal: 6, mage: 9 } },
    share: [0, 0.05, 0.1, 0.18, 0.32, 0.4], docK: { armory: { 8: 3, 6: 2, 12: 3, 14: 0.25, 11: 0.2 }, drill: { 8: 1.5, 11: 1.5 } },
    list: a => a === 1 ? [['doc', 'treasury', [0, 3]]]
      : a === 2 ? [['doc', 'treasury', [0, 3]], ['heroUp', ['a_rof', 'a_dmg', 'a_radius']], ['doc', 'armory', [6]], ['doc', 'drill', [2]]]
      : a === 3 ? [['doc', 'treasury', [0]], ['heroUp', ['a_rally']], ['doc', 'armory', [6, 8]], ['heroUp', ['a_rof', 'a_dmg', 'a_guard', 'a_radius', 'a_dr']], ['doc', 'drill', [2, 8]]]
      : [a > 4 ? ['b', 'veil', 2] : null, a === 4 ? ['doc', 'treasury', [9]] : null, a === 4 ? ['doc', 'armory', [6, 8]] : null, ['heroUp', a > 4 ? ['a_exalt', 'a_rally', 'a_last', 'a_rof', 'a_dmg', 'a_dr', 'a_radius', 'a_guard', 'a_dread'] : ['a_rally', 'a_rof', 'a_dmg', 'a_dr', 'a_radius', 'a_last', 'a_guard', 'a_dread']], ['doc', 'treasury', [9]], ['doc', 'armory', a > 4 ? [6, 12, 8, 3] : [6, 8, 3]], ['doc', 'drill', [2, 8, 11]], a > 4 ? ['lv', 'mob', 3] : null,
        ['doc', 'treasury', [9, 0, 13, 11]], a > 4 ? ['lv', 'guns', 4] : null, a > 4 ? ['lv', 'mob', 7] : null, ['doc', 'armory', a > 4 ? [6, 12, 8, 3, 0, 1] : [6, 8, 3, 0, 1]], ['doc', 'drill', [2, 8, 11, 14, 1]], ['heroUp', ['a_regen', 'a_pen']], a > 4 ? ['lv', 'any', 6] : null],
    turn(me) {
      const m = me.memo, t = me.t, a = me.age, F = me.fight;
      const H = me.heroes(), T = me.training(), inField = k => H.some(h => h.kind === k), have = k => inField(k) || T.includes(k);
      // ---- the book: how long each hero stood in the field, Age by Age
      if (!m.up) { m.up = { aura: 0, champion: 0 }; m.falls = 0; }
      if (m.age !== a) { if (a === 5) me.tune({ worth: { 'level:mob': 1.3, 'level:guns': 1.2 } }); if (m.age) me.log(`Age ${m.age}: commander in the field ${Math.round(m.up.aura)}s, champion ${Math.round(m.up.champion)}s of ${Math.round(t - m.at)}s, ${m.falls} fell`); m.age = a; m.at = t; m.up = { aura: 0, champion: 0 }; m.falls = 0; }
      for (const k of ['aura', 'champion']) { const now = inField(k); if (now) m.up[k] += 2; if (m['was_' + k] && !now) m.falls++; m['was_' + k] = now; }
      if (me.researching && m.ra !== a) { m.ra = a; m.rt = t; if (a === 1) me.tune({ faithAt: 0, warAt: 0 }); } // temple and council go up while Age 2 is on its way: no time lost
      let hold = 0;
      // 0. the opening: the counting house and its +20% income right after the first six Material buildings
      if (a === 1 && t > 12 && !m.tre) { const d = me.docs('treasury'); if (!d) { if (me.count('income') >= 6) { if (me.mat >= 200) me.build('treasury'); else hold = me.mat; } } else if (!d.picks.includes(0)) { const b = me.blds('treasury')[0]; if (b && b.ready && !me.doctrine('treasury', 0)) hold = Math.min(me.mat, d.cost); } else m.tre = 1; }
      // 0b. and the last Material buildings before the first riders' hall (orc and elf came to them at second 81)
      if (a === 1 && m.tre && !m.eco && t < 90 && !me.hot) { if (me.count('income') >= 11) m.eco = 1; else if (me.mat >= me.cost('quarry')) me.build('quarry'); else hold = me.mat; }
      // 1. never without a hero: the commander from the research of Age 2 on, the champion as the second banner (it walks behind the front and covers the guns) from the research of Age 4 on; a fallen one is called again at once
      const want = []; if (a >= AURA && (a > 1 || me.researching || t > 260)) want.push('aura'); if (a > CHAMP || a === CHAMP && me.researching) want.push('champion');
      for (const k of want) { if (have(k)) continue; const c = me.heroCost(k); if (k === 'champion' && a < 5 && me.mat - hold < c * (me.researching && a === 4 ? 2.2 : 4)) continue; if (me.mat - hold >= c && me.hero(k)) continue; if (a >= 4 || me.researching) hold += c; }
      // 1c. Age 5: every rank of the commander's upgrades before anything else (bench: his army trades 13 to 1 with them, 6 to 1 without, and he stays on his feet)
      if (a === 5 && t < m.at + 150) for (const k of ['a_exalt', 'a_radius', 'a_dmg', 'a_rof', 'a_dr', 'a_guard', 'a_last', 'a_rally', 'a_dread']) { let i = 0, e = null; while (i++ < 5 && !(e = me.canHeroUp(k))) if (!me.heroUp(k)) break; if (e === 'Not enough Material') { hold += me.heroUpPrice(k); break; } }
      // 1b. perks the moment an Age opens: their slots stood empty for a minute otherwise
      if (a >= 2 && me.slots() > 0 && t < m.at + 90) { const k = me.plan.perks.find(k => !me.perks.includes(k)); if (k) { const c = me.perkPrice(k); if (me.mat - hold >= c) me.perk(k); else if (!me.researching) hold += c; } }
      // 1g. money first: the treasury school changes over in the first second of an Age and takes what pays most there: +15% income (Age 3), +30% (Age 4), +20% (Age 5). Expert came to them half a minute to a minute and a half later
      if (a >= 3) { const tr = me.blds('treasury')[0]; if (tr && tr.ready && !tr.busy) { if (tr.age < a) { if (tr.refit > 0 && me.mat >= tr.refit) me.refit(tr.id); }
        else { const d = me.docs('treasury'), i = d ? (a === 3 ? [13, 0] : [9, 11, 13, 0]).find(i => !d.picks.includes(i)) : null; if (i != null) { if (me.mat >= d.cost) me.doctrine('treasury', i); else if (t < m.at + 60) hold += d.cost; } } } }
      // 1d. heavy halls early: riders' halls while Age 3 is researched (money is free then); riders' hall + change-over costs what a new tank hall costs, and it stands ready the second Age 3 opens
      const TK = K.mob, isT = b => TK.includes(b.key), isG = b => GL.includes(b.key), AT = [0, 45, 55, 70, 90][a], left = me.researching ? AT - (t - (m.rt || t)) : 99;
      if (a === 2 && me.researching && left > 12 && me.near === 0 && t >= (m.rd || 0)) { m.rd = t + 2; const w = me.blds(isT).length, foot = me.blds(b => b.cat === 'spawner' && b.group === 'foot' && !b.special && b.ready && !b.busy).sort((p, q) => p.age - q.age || q.level - p.level);
        if (w < 8) { const c = me.cost(TK[1]); if (me.mat - hold < c && (m.gone || 0) < 3 && foot.length > 8 && me.units > me.cap * 0.9 && me.sell(foot[0].id)) m.gone = (m.gone || 0) + 1; if (me.mat - hold >= c && me.build(TK[1]) && w === 7) me.log('eight riders\' halls stand ready for Age 3'); } }
      // 1e. a new Age: tank halls and artillery halls change over before anything else. A level multiplies the price of it (level 6 into Age 5: 18100, a new hall 4800): dear ones are sold and built anew
      let wait = 0; const thin = me.units < me.cap * 0.7 || F.ratio < 0.5 && me.front < 0.42; // an army that melts comes before the next Age
      if (a >= 3) { const old = me.blds(b => (isT(b) || isG(b)) && b.age < a && b.ready && !b.busy).sort((p, q) => isT(q) - isT(p) || (p.refit || 1e9) - (q.refit || 1e9)); let r = 0;
        for (const b of old) { if (r >= 7) break; const key = isT(b) ? TK[a - 1] : GL[a - 1], c = me.cost(key);
          if (b.refit > 0 && b.refit <= c * 1.15) { if (me.mat >= b.refit && me.refit(b.id)) r++; else break; }
          else { if (me.supply - me.demand < 4) { if (t >= (m.sp || 0) && me.build('supply')) m.sp = t + 5; break; } if (me.mat + 0.4 * (b.paid || 0) < c || !me.sell(b.id)) break; if (me.build(key)) r++; else break; } }
        if (r) { m.co = (m.ca === a ? m.co : 0) + r; m.ca = a; if (old.length <= r) me.log('Age ' + a + ': ' + m.co + ' tank and gun halls changed over, ' + Math.round(t - m.at) + ' s in'); }
        wait = old.length - r; if (wait > 0 && t < m.at + 45) hold = 1e9; }
      // 1h. the Material buildings follow the tank halls at once: next to nothing in Ages 2 and 3 (paid back in 45 s), 85 s in Age 4
      if (a >= 2 && a <= 4 && !wait && !thin && !me.hot && t < m.at + 60) { let r = 0; for (const b of me.blds('income')) { if (b.age >= a || !b.ready || b.busy || !(b.refit > 0)) continue; if (r >= (a === 4 ? 3 : 8) || me.mat - hold < b.refit || !me.refit(b.id)) break; r++; } }
      // 1f. the war chest: what the change-over will cost is put aside at the end of the research
      if (a >= 2 && a < 5 && me.researching) { let need = a === 2 ? 900 : 0; for (const b of me.blds(b => isT(b) || isG(b))) need += Math.max(0, me.cost(isT(b) ? TK[a] : GL[a]) - me.cost(b.key)) * Math.min(3, 1 + 0.5 * (Math.pow(1.4, b.level - 1) - 1) / 0.4);
        const now = need - me.income * Math.max(0, left - 2) * 0.75; if (now > 0) hold += now; }
      // 2. the commander rides 55 behind the foremost of our ground units, scout riders too: from Age 2 the scouts go up in balloons
      if (a >= 2 && (me.researching || t > m.at + 30) && t > (m.nextScout || 0)) { m.nextScout = t + 10; for (const b of me.blds(x => x.key === K.scout)) if (b.refit != null && b.refit < me.mat) me.refit(b.id); }
      // 3. Age 3 is a bridge: while the line holds, everything from second 20 of it on is saved for Age 4
      if (a === 3 && !me.researching && t > m.at + 14 && !wait && !thin && !me.hot && me.hq > 0.5 && me.front > 0.27) { if (me.mat - hold >= me.ageCost() && me.ageUp()) me.log('Age 4 is on its way'); else hold = 1e9; }
      if (a === 4 && !me.researching && t > m.at + 50 && !wait && !thin && !me.hot && me.hq > 0.5 && me.front > 0.33) { if (me.mat - hold >= me.ageCost() && me.ageUp()) me.log('Age 5 is on its way'); else hold = 1e9; }
      if (hold) me.save(Math.min(me.mat, hold));
      // 4. the army is full: slots are scarce, not halls, and the oldest halls fill free slots first: cheap soldiers' halls go, dear units take their slots
      if (a >= 3 && t >= (m.sell || 0) && !me.hot) {
        m.sell = t + 6; const pr = me.prod, foot = me.blds(b => b.cat === 'spawner' && b.group === 'foot' && !b.special && b.ready && !b.busy), keep = [0, 0, 0, 5, 2, 2][a];
        if (me.units > me.cap * 0.955 && foot.length > keep && (pr.mob || 0) + (pr.guns || 0) + (pr.air || 0) > [0, 0, 0, 260, 700, 1500][a]) { const b = foot.sort((p, q) => p.age - q.age || p.prod - q.prod)[0]; if (me.sell(b.id)) { m.sold = (m.sold || 0) + 1; if (m.sold % 5 === 1) me.log('army full: ' + b.key + ' sold, its slots go to dearer units (' + m.sold + ')'); } }
        // full and rich: one more hall of the dearest kind by name (Expert builds none at the cap)
        if (a >= 4 && me.units > me.cap * 0.9 && me.blds('mob').length < [0, 0, 0, 0, 10, 12][a] && me.mat > me.cost(K.mob[a - 1]) * 1.6 && t > (m.addT || 0)) { m.addT = t + 12; me.build(K.mob[a - 1]); }
      }
      // 4a. Age 4 with places free in the army: a tank hall (2000) turns out one and a half times its price a minute; Expert builds one, we want five or six more before the next Age is saved for
      if (a === 4 && !wait && me.units < me.cap * 0.9 && me.near === 0 && t > m.at + 8 && t >= (m.addT || 0)) { const n = me.blds(b => b.key === K.mob[3]).length, c = me.cost(K.mob[3]); if (n < (me.researching ? 22 : 19) && me.mat - Math.min(hold, 1e6) > c * 1.1) { m.addT = t + 5; if (!me.build(K.mob[3]) && /supply/i.test(me.why || '')) m.addT = t + 1; } }
      // 4b. artillery under the banner: so many halls of the line that stays artillery (by name: Expert builds none near the unit cap)
      if (GL[a - 1] && t > (a === 1 ? 150 : m.at + 12) && t > (m.gunT || 0) && !me.hot) { m.gunT = t + 4; const n = me.blds(b => GL.includes(b.key)).length; if (n < GN[a] && me.mat - hold > me.cost(GL[a - 1]) * 1.2 && me.build(GL[a - 1])) m.gunT = t + (a > 3 ? 10 : 6); }
      // 4e. batteries in the front row of our base: no unit slot, armor-piercing rounds by themselves; they stand in for the tanks we are short of while the front is within their reach
      if (a >= 3 && !wait && t > m.at + 10 && t >= (m.parkT || 0)) { m.parkT = t + 4; const N = me.blds('arty'), key = [0, 0, 0, 'howitzer', 'sph', 'choirbat'][a], rch = (724 + DX + range(key)) / wide, near = me.front < rch + 0.06, old = N.filter(b => b.refit != null && b.ready && !b.busy), rich = a === 5 && me.mat > 40000;
        const want = !near ? 0 : me.front >= rch - 0.065 ? 0 : a === 3 ? thin ? 4 : 0 : a === 4 ? 6 : rich ? 16 : 8, no = () => /upply|aterial|orders/.test(me.why || ''), rows = me.front > 0.36 ? [724, 636, 548].map(x => x + DX) : [548, 460, 372].map(x => x + DX); let q = 0;
        for (const b of old) if (q < 2 && near && me.mat > b.refit * 1.2 && me.refit(b.id)) q++;
        if (!old.length && N.length < want && me.mat > me.cost(key) * 1.15 && (hold < 1e8 || thin || me.front < 0.42)) { let ok = false; for (const x of rows) { for (const y of [368, 248, 488, 128, 608, 308, 428, 188, 548, 88, 648]) if (me.build(key, { x, y })) { ok = true; break; } else if (no()) break; if (ok || no()) break; } if (ok && (N.length % 4 === 0)) me.log('battery ' + (N.length + 1) + ' of ' + want + ' in the front row, front ' + me.front); }
        if (rich) { let n = 0; for (const b of me.blds(b => (b.group === 'mob' || b.group === 'guns' || b.arty) && b.age === 5 && b.ready && !b.busy && b.up != null).sort((p, q) => p.level - q.level)) { if (n >= 4 || me.mat < 25000 + b.up) break; if (me.upgrade(b.id)) n++; } } }
      // 4c. our strike building: a silo (18,000) once Age 5 is paid and the change-over lies in the bank, a lance (32,500) in Age 5: it takes their dearest halls
      if (a >= 4) { const st = me.blds('strike')[0], sk = a === 4 ? 'icbmsilo' : 'orbital'; if (!st) { if ((a === 5 ? t > m.at + 20 : me.researching) && !me.hot && me.mat - hold > me.cost(sk) * 1.1) me.build(sk); } else if (st.refit != null && st.ready && !st.busy && me.mat - hold > st.refit && t > m.at + 25) me.refit(st.id);
        else if (st.ready && t >= (m.aimT || 0)) { m.aimT = t + 10; const P = me.foe.blds.filter(b => b.arty); let c = null, bv = 0; for (const o of P) { let v = 0; for (const q of P) if (Math.hypot(o.x - q.x, o.y - q.y) < 110) v++; if (v > bv) { bv = v; c = o; } } const on = false; /* its own aim at the Material buildings pays ten times more */ if (on) me.aim(st.id, { x: c.x, y: c.y }); else if (m.aimed) me.aim(st.id, null); if (on && !m.aimed) me.log('our strike aims at their gun park: ' + bv + ' batteries within its blast'); m.aimed = on; } }
      // 4d. banner halls: whoever stands near a bearer fires 25% faster and hits 15% harder (Age 4: and 12% further, Age 5: and takes 15% less), on top of the commander's aura; each hall keeps only two bearers
      //     alive and a new one walks a minute to the front, so three halls cover the line; new Age at once, and every level makes the bonus a tenth stronger, for the bearers in the field too
      if (a >= 2 && t >= (m.banT || 0) && !me.hot) { m.banT = t + 4; for (const role of BRANCH === 2 ? ['aura', 'heal'] : ['aura']) { const B = me.blds(b => b.special === role), N = (role === 'aura' ? BN : HN)[a], old = B.find(b => b.refit != null && b.ready && !b.busy), key = me.pick(role), L = [0, 1, 1, 2, me.researching ? 4 : 3, 10][a];
        if (old) { if (me.mat > old.refit) me.refit(old.id); } else if (B.length < N) { if (key && t > m.at + [0, 0, 24, 8, 14, 6][a] && me.mat > me.cost(key) * 1.1) me.build(key); }
        else { const low = B.filter(b => b.ready && !b.busy && b.up != null && b.age === a && b.level < L).sort((p, q) => p.level - q.level)[0]; if (low && me.mat > low.up * (a === 5 ? 2.5 : 2)) me.upgrade(low.id); } } }
      // 5. their missile goes for the council and the schools, or for the levelled Material buildings and the supply at the back (lead-16: one missile, income 808 > 322, the army was gone 20 s later): a missile defense (reach 150) beside each in Age 4
      const near2 = (p, q) => Math.hypot(p.x - q.x, p.y - q.y), marks = () => { const l = me.blds(b => !b.wall && (b.cat === 'econ' || b.cat === 'support' || b.war || b.faith)), best = (r, f) => { let c = null, bv = 0; for (const o of l) { let v = 0; for (const q of l) if (near2(o, q) < r) v += f(q); if (v > bv) { bv = v; c = o; } } return c; };
        const eco = me.blds(b => b.income > 0).sort((p, q) => p.y - q.y); return [best(110, b => b.paid || 0), best(105, b => b.war ? 7 : b.cat === 'support' || b.faith ? 4 : 0.6), eco[eco.length >> 1]].filter(Boolean); };
      if (a === 4 && !me.hot && !wait && t > m.at + 12 && t >= (m.abm || 0)) { m.abm = t + 6; const A = me.blds('abm');
        if ((me.foe.blds.some(b => b.cat === 'strike') || t > m.at + 35) && A.length < 4 && (m.abn || 0) < 5 && me.mat > me.cost('abm')) { const c = marks().find(c => !A.some(b => near2(b, c) < 125));
          if (c) { let ok = false, w = ''; for (let r = 44; r <= 120 && !ok && !/Material|supply/i.test(w); r += 25) for (const q of [0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4, 3.1]) { if (me.build('abm', { x: Math.round(c.x + r * Math.cos(q)), y: Math.round(c.y + r * Math.sin(q)) })) { ok = true; break; } w = me.why || ''; if (/Material|supply|orders/i.test(w)) break; }
            if (ok) { m.abn = (m.abn || 0) + 1; me.log('missile defense beside ' + c.key + ' at ' + Math.round(c.x) + ',' + Math.round(c.y)); }
            else if (/room/i.test(w)) { const x = me.blds(b => (b.cat === 'spawner' && b.group === 'foot' || b.cat === 'defense' && !b.veil && !b.abm) && !b.busy && near2(b, c) < 115).sort((p, q) => (p.paid || 0) - (q.paid || 0))[0]; if (x && me.sell(x.id)) m.abm = t + 2; else m.abn = (m.abn || 0) + 1; } } } }
      // 6. loadouts. Age 3: a tank gun does 0.3 of its damage to soldiers, explosive shells (a fifth of the price) 3.5 times that: for as many tank halls as their army is soft, long guns once they have tanks.
      //    From the research of Age 4 on elite loadouts (half the price more for +55% health and +35% damage), but not in the last half minute of a research: those tanks are old at once and the chest needs the money
      if (a >= 3 && t >= (m.kitT || 0)) { m.kitT = t + 4; const Q = me.foe.kinds, gnd = (Q.foot || 0) + (Q.mob || 0) + (Q.guns || 0) + 1, soft = ((Q.foot || 0) + (Q.guns || 0)) / gnd;
        const on = !wait && (a === 5 || me.researching && left > 32) && me.mat > (m.kit ? 1500 : 4000); if (!!m.kit !== on) { m.kit = on; if (a > 3) me.log(on ? 'elite loadouts on' : 'loadouts off'); }
        const L = me.blds(b => b.cat === 'spawner' && b.ready && b.age === a && (b.group === 'mob' || b.group === 'guns' || a === 5)).sort((p, q) => q.prod - p.prod), T0 = L.filter(isT); let k = 0;
        const he = a === 3 ? soft > 0.75 ? 0.7 : soft > 0.6 ? 0.5 : soft > 0.45 ? 0.3 : 0 : a === 4 ? soft > 0.7 ? 0.4 : soft > 0.55 ? 0.25 : 0 : 0, nh = Math.round(he * T0.length);
        for (const b of L) { if (k >= 8) break; const n = me.kits(b.id).length, i = T0.indexOf(b), w = Math.min(n, i >= 0 && i < nh ? 1 : on && (a > 3 || i >= 0 && soft < 0.7) ? n : 0); if (b.kit !== w && me.kit(b.id, w)) k++; } }
      // 6b. Age 5 and money to burn: aircraft and foot make way for artillery (it kills five times what it loses, tanks break even; not for orcs, whose guns reach less far)
      if (a === 5 && t > m.at + 60 && t >= (m.swapT || 0) && !me.hot && me.mat > 15000 && me.units > me.cap * 0.93) { m.swapT = t + 5; const g = me.blds(b => GL.includes(b.key)).length, x = me.blds(b => b.cat === 'spawner' && b.ready && !b.special && (b.group === 'air' || b.group === 'foot'))[0];
        if (g < (race === 'orc' ? 6 : 14)) { if (me.build(GL[4])) { if (g % 3 === 0) me.log('artillery hall ' + (g + 1)); } else if (x && /room/i.test(me.why || '')) me.sell(x.id); } if (x && g >= 5 && me.units > me.cap * 0.98) me.sell(x.id); for (const b of me.blds(GL[4])) if (b.ready && !b.busy && b.level < 6 && b.up != null && me.mat > b.up * 3) { me.upgrade(b.id); break; } }
      // 6c. the veil over our dearest corner: their lance goes for the levelled schools and foundries at the back, where the veils by the HQ do not reach
      if (a === 5 && t >= (m.veilT || 0) && !me.hot) { m.veilT = t + 4; const l = me.blds(b => !b.wall); let c = null, bv = 0; for (const o of l) { let v = 0; for (const q of l) if (Math.hypot(o.x - q.x, o.y - q.y) < 130) v += q.paid || 0; if (v > bv) { bv = v; c = o; } }
        const veils = me.blds('veilgen'), under = c => veils.some(v => Math.hypot(v.x - c.x, v.y - c.y) < 330); if (c && under(c) && veils.length < 6) c = marks().find(c => !under(c)) || c; const over = c && under(c);
        if (c && !over && me.mat > me.cost('veilgen')) { let ok = false; for (let r = 60; r <= 320 && !ok; r += 52) for (const q of [0, 0.7, -0.7, 1.4, -1.4]) if (me.build('veilgen', { x: Math.round(c.x + r * Math.cos(q)), y: Math.round(c.y + r * Math.sin(q)) })) { ok = true; break; } else if (/Material|supply/i.test(me.why || '')) { r = 999; break; }
          if (ok) me.log('a veil over our dearest corner ' + Math.round(c.x) + ',' + Math.round(c.y)); else if (/room/i.test(me.why || '')) { const x = l.filter(b => b.cat === 'spawner' && b.group === 'foot' || b.cat === 'defense' && !b.veil && !b.abm).sort((p, q) => Math.hypot(p.x - c.x, p.y - c.y) - Math.hypot(q.x - c.x, q.y - c.y))[0]; if (x) me.sell(x.id); } }
        for (const b of me.blds('abm')) if (b.refit != null && b.ready && !b.busy && veils.length < 4 && me.mat > b.refit) { me.refit(b.id); break; } }
      // 6d. a thin line and money: recruits at the HQ at once
      if (a >= 3 && !me.researching && me.units < me.cap * 0.72 && me.mat > 1500 * a && t > (m.recT || 0)) { m.recT = t + 6; me.recruit(Math.min(10, Math.floor(me.mat / 2 / Math.max(1, me.recruitCost('inf')))), 'inf'); }
      // the book: how things stand, every 45 s from Age 3 on
      if (a >= 3 && t >= (m.bookT || 0)) { m.bookT = t + 45; const k = v => Math.round(v / 1000), n = g => me.blds(b => b.cat === 'spawner' && b.group === g && !b.special).length, B = me.blds(b => b.special === 'aura'), A = me.army;
        me.log(`front ${me.front} units ${me.units} army ${k(A.total)}k bank ${k(me.mat)}k min ${k(F.destroyed)}/${k(F.lost)}k halls mob${n('mob')} guns${n('guns')} air${n('air')} foot${n('foot')} banners ${B.length}xL${B.length ? Math.max(...B.map(b => b.level)) : 0} veil${me.blds('veilgen').length} abm${me.count('abm')} heroes ${H.map(h => h.kind[0] + Math.round(h.hp * 100) + '@' + Math.round(h.x)).join(' ')}`); }
      // 7. what kills us decides the mix, every 24 s
      if (t < (m.next || 0) || a < 2) return; m.next = t + 24;
      const by = k => F.lost > 1000 * a ? (F.byFoe[k] || 0) / F.lost : 0, w = Object.assign({}, BASE[a]), sky = Math.max(by('air'), me.foe.air / (me.foe.air + me.foe.ground + 1)); let why = '';
      if (by('guns') + by('artyB') > 0.4) { w.mob *= 1.25; w.foot *= 0.6; why = 'their guns kill: riders and tanks'; }
      else if (by('mob') > 0.45) { w.mob *= 1.15; if (a === 3) w.foot *= 1.2; why = 'their tanks kill: tanks and what pierces them'; }
      else if (a >= 3 && by('foot') > 0.45) { w.guns = (w.guns || 0.1) * 1.7; why = 'their foot kills: guns'; }
      const lv = sky > 0.45 ? 3 : sky > 0.28 ? 2 : sky > 0.14 ? 1 : 0; if (lv) { w.aa = [0, 0.07, 0.14, 0.22][lv]; w.fighter = [0, 0.03, 0.06, 0.1][lv]; why += ' air ' + lv + ': anti-air and fighters'; }
      if (a >= 3 && lv && K.fk[a - 1] && !me.hot && me.near === 0 && t > m.at + 20) { const n = me.blds(b => b.key === K.fk[a - 1]).length; if (n < [0, 2, 4, 6][lv] && me.mat > me.cost(K.fk[a - 1])) me.build(K.fk[a - 1]); }
      if (a + why !== m.why) { m.why = a + why; const M = me.plan.mix.slice(); M[a] = w; me.tune({ mix: M, level: { aa: lv ? 1.1 : 0.6 } }); if (why) me.log(why); }
    }
  };
} };
},
// ---------- arms ----------
arms: function (module, Math) {
// Combined arms, round 3. Heart: five kinds in the field from early Age 2 (each +3% damage and 3% less taken for everyone) and side by side; two living units of a
// kind are enough for the bonus, so a token of every kind always stays and the rest of the army follows the answer to THIS enemy and the kinds that earn the most right now.
// Its Material goes into Ages first (kills paid most of it until 2026-12-26, nothing since; a unit an Age ahead deals x1.5, takes x0.6, and its armor stops the old guns), then into dear units per slot.
module.exports = { doctrine: 'arms', plan: ({ race, foe, map, sea, wide, range }) => {
  // the hall of each kind by Age (Expert's own pick skips cheap units once the army is full, so a missing kind is ordered by name); fi, fk: against aircraft
  const K = {
    human: { guns: [0, 0, 'cannonyard', 'mortarpit', 'rocketbat', 'foundry'], air: [0, 0, 'mooringmast', 'bomberfield', 'helipad', 'eyrie'], mob: [0, 'stables', 'cavyard', 'depot', 'armorworks', 'ossuaryworks'], sup: [0, 'drumhall', 'colourhall', 'signalpost', 'dronehangar', 'cantoria'],
      foot: [0, 'xbow', 'pikehall', 'atsection', 'atgmpost', 'reliquary'], fi: [0, 0, 0, 'airfield', 'jetbase', 'roost'], fk: [0, 0, 0, 'flakgarage', 'addepot', 'hosannachancel'] },
    orc: { guns: [0, 0, 'bombardpens', 'lobberpit', 'rhinopens', 'bombardforge'], air: [0, 0, 'vultureroost', 'carrionroost', 'roceyrie', 'bloodroceyrie'], mob: [0, 'tuskbackpens', 'goretuskpens', 'mammothpens', 'steelhidepens', 'behemothpens'], sup: [0, 'horntower', 'drumwagon', 'sirentower', 'ragetower', 'chantpit'],
      foot: [0, 'hookspearcamp', 'pikehookcamp', 'chargespearpit', 'breachspearpit', 'bloodlancepit'], fi: [0, 0, 0, 'vultureeyrie', 'kitepit', 'emberkitepit'], fk: [0, 0, 0, 'scrapflakyard', 'rocketflakyard', 'emberflakforge'] },
    elf: { guns: [0, 0, 'ballistagrove', 'stargrove', 'mirrorgrove', 'starcallergrove'], air: [0, 0, 'glidereyrie', 'hawkeyrie', 'dragonflyglade', 'mothglade'], mob: [0, 'elkpaddock', 'moonpaddock', 'skimmeryard', 'lumenskimmeryard', 'starskimmeryard'], sup: [0, 'heraldsglade', 'moonglade', 'heraldspire', 'lumenspire', 'starheraldspire'],
      foot: [0, 'marksmanglade', 'glaivehall', 'sunlanceglade', 'lanceglade', 'starlanceglade'], fi: [0, 0, 0, 'swifteyrie', 'swiftspire', 'starswiftspire'], fk: [0, 0, 0, 'aetherbowglade', 'skylanceglade', 'sentinelspire'] },
    dwarf: { guns: [0, 'boltworks', 'bombardfoundry', 'howitzerworks', 'railhowitzerworks', 'driverforge'], air: [0, 0, 'kitemast', 'zeppelindock', 'rotorpad', 'runebargedock'], mob: [0, 'rampens', 'ramstables', 'crawlerworks', 'boreworks', 'landshipworks'], sup: [0, 'anvilhall', 'chantershall', 'hornworks', 'signalworks', 'chantforge'],
      foot: [0, 'shieldwallhall', 'halberdhall', 'gunfoundry', 'railfoundry', 'corefoundry'], fi: [0, 0, 0, 'kitefield', 'hawkfield', 'runehawkfield'], fk: [0, 0, 0, 'steamflakworks', 'deepflakworks', 'coreflakforge'] }
  }[race];
  const WALK = { human: 'sepulchrevault', orc: 'ironmawpit', elf: 'stridergrove', dwarf: 'walkerforge' }[race]; // Age 5 walkers: up to twice a tank's health in one unit slot
  const FKS = K.fk, isT = b => b.cat === 'spawner' && b.group === 'mob' && !FKS.includes(b.key); // tank halls (flak on tracks counts as riders too)
  const RES = [0, 45, 55, 70, 90], lvK = L => { let k = 1; for (let l = 1; l < L; l++) k += 0.5 * Math.pow(1.4, l - 1); return k; }; // seconds of research; what a hall's levels make of its refit price
  const HUNT = K.foot.slice(3), TANKS = /^(tank|mbt|ossuary|sepulchre|orc_mammoth|orc_steelmammoth|orc_behemoth|orc_ironmaw|elf_skimmer|elf_lumenskimmer|elf_starskimmer|elf_strider|dwf_crawler|dwf_boretank|dwf_landship|dwf_deepforge)$/;
  const DIVE = /^(bomber|strikejet|heli|requiem|seraph|orc_carrion|orc_roc|orc_bloodroc|elf_hawkdiver|elf_kestrel|elf_dragonfly|elf_comet|elf_starmoth|dwf_zeppelin|dwf_rotor|dwf_runebarge)$/; // aircraft that hunt tanks and guns
  const isM = b => b.cat === 'spawner' && b.group === 'foot' && !HUNT.includes(b.key); // soldiers whose weapons do nothing to a tank
  const ART = [0, 0, 0, 'howitzer', 'sph', 'choirbat'], RCH = ART.map(range), DX = map === 'coast' ? 240 : 0, WID = wide;
  const gunny = race === 'dwarf'; // its guns outrange everything (about 376 / 643 / 752 in Ages 3 to 5): they shell the enemy's halls from the middle of the field
  // our own balance by Age, and the answer to each kind of enemy (tank guns and gunships for tanks, tanks and guns for soldiers, tanks and aircraft for guns)
  const base = [0, { foot: 0.66, mob: 0.29, guns: 0.05, air: 0 }, { foot: 0.5, mob: 0.34, guns: 0.1, air: 0.06 }, { foot: 0.2, mob: 0.52, guns: 0.17, air: 0.11 }, { foot: 0.06, mob: 0.54, guns: 0.26, air: 0.14 }, { foot: 0.05, mob: 0.55, guns: 0.27, air: 0.13 }];
  if (gunny) for (const a of [3, 4, 5]) { base[a].guns += 0.06; base[a].mob -= 0.02; base[a].foot -= 0.02; base[a].air -= 0.02; }
  const late = { foot: { foot: 0.04, mob: 0.5, guns: 0.38, air: 0.08 }, mob: { foot: 0.07, mob: 0.57, guns: 0.2, air: 0.16 }, guns: { foot: 0.04, mob: 0.55, guns: 0.24, air: 0.17 }, air: { foot: 0.07, mob: 0.64, guns: 0.23, air: 0.06 } };
  const C = [0, 0,
    { foot: { foot: 0.38, mob: 0.36, guns: 0.2, air: 0.06 }, mob: { foot: 0.7, mob: 0.2, guns: 0.06, air: 0.04 }, guns: { foot: 0.34, mob: 0.5, guns: 0.06, air: 0.1 }, air: { foot: 0.6, mob: 0.28, guns: 0.08, air: 0.04 } },
    { foot: { foot: 0.1, mob: 0.58, guns: 0.27, air: 0.05 }, mob: { foot: 0.24, mob: 0.51, guns: 0.1, air: 0.15 }, guns: { foot: 0.06, mob: 0.6, guns: 0.12, air: 0.22 }, air: { foot: 0.16, mob: 0.63, guns: 0.17, air: 0.04 } }, late, late];
  return {
    path: { 2: 1, 3: race === 'orc' ? 2 : 1, 4: 1, 5: 0 }, council: [0, 2, 4, 6, 8, 10], temple: [0, 1, 1, 3, 6, 9],
    faith: 'blood', tenets: { 2: 0, 3: 1, 4: 0, 5: 0 }, faithAt: 236, warAt: 236,
    perks: ['plunder', 'economy', 'academy', 'mounted', 'edge', 'volley', 'spotters', 'drill', 'medics', 'sight', 'plate'],
    mix: base.slice(), docK: { drill: { 0: 0 }, armory: { 0: 0.2 } }, strikes: [0, 0, 0, 0, 0, 1], level: { aa: 0.35, def: 0.4, walls: 4 }, like: { [K.foot[3]]: 2, [K.foot[4]]: 2.5, [K.foot[5]]: 2 }, worth: { 'level:mob': 0.45, 'level:guns': 0.5, 'level:air': 0.4, wall: 0.4 }, // (a level multiplies the price of the next refit: none on tank halls before Age 5)
    specialists: { heal: 1, aura: 1, mage: 0, after: { aura: 4, heal: 6 } },
    hero: 'aura', heroes: [0, null, ['aura'], ['aura'], ['aura'], ['aura']], heroGap: 20, heroUps: [0, 1, 2, 3, 5, 6], heroVal: { a_dmg: 16, a_rof: 13, a_dr: 13, a_regen: 9, a_radius: 9 },
    kits: [0, 0, 0, 0, 0.35, 0.6], share: [0, 0.05, 0.1, 0.12, 0.25, 0.4],
    list: a => a === 1 ? [['doc', 'treasury', [0, 3]]] : a === 2 ? [['doc', 'treasury', [0, 3]], ['doc', 'armory', [1]], ['doc', 'drill', [1]]]
      : a === 3 ? [['doc', 'treasury', [0, 13, 3]], ['doc', 'armory', [6, 8]], ['doc', 'drill', [2, 1]], ['doc', 'armory', [3, 1]]]
      : [['doc', 'treasury', [9]], ['doc', 'armory', a > 4 ? [12, 8, 6, 3] : [8, 6, 3]], ['doc', 'drill', [2, 11, 14]], ['doc', 'treasury', [9, 13]], a > 4 ? ['lv', 'mob', 4] : null, ['doc', 'armory', a > 4 ? [12, 8, 6, 3, 1, 5, 10, 2] : [8, 6, 3, 1, 5, 2]], ['doc', 'drill', [2, 11, 14, 8, 1, 9]], ...(a > 4 ? [['lv', 'guns', 4], ['lv', 'mob', 8], ['lv', 'air', 4], ['lv', 'guns', 6]] : [])],
    turn(me) {
      const m = me.memo, a = me.age, F = me.fight, t = me.t, p = me.plan; let sv = 0; const save = v => { sv = Math.max(sv, v); me.save(sv); }, free = () => me.mat - sv; // (the largest wish of a turn counts)
      m.fr = m.fr == null ? me.front : m.fr * 0.9 + me.front * 0.1; // the line over the last twenty seconds
      if (m.age !== a) { m.age = a; m.ageT = t; }
      if (me.researching && m.ra !== a) { m.ra = a; m.rt = t; if (a === 1) me.tune({ faithAt: 0, warAt: 0 }); } // temple and council while Age 2 is on its way: they cost no time then
      // 1. opening: the counting house and its +20% income after the first six quarries
      if (a === 1 && t > 12 && !m.tre) {
        const d = me.docs('treasury');
        if (!d) { if (me.count('income') >= 6) { if (me.mat >= 200) me.build('treasury'); else me.save(me.mat); } }
        else if (!d.picks.includes(0)) { const b = me.blds('treasury')[0]; if (b && b.ready && !me.doctrine('treasury', 0)) me.save(Math.min(me.mat, d.cost)); }
        else m.tre = 1;
      }
      const foeV = me.foe.ground + me.foe.air, mine = me.army.total, safe = !me.hot && me.front > 0.27 && me.hq > 0.55, slow = a >= 3 && a < 5 && !me.researching, council = me.blds(b => b.war)[0];
      // perks at once: two an Age, never held back by the saving below
      if (a >= 2 && !me.hot && me.slots() > 0 && t > (m.pk || 0)) { m.pk = t + 2; const k = a === 5 && me.front > 0.56 && !me.perks.includes('siege') ? 'siege' : p.perks.find(k => !me.perks.includes(k)); if (k) me.perk(k); } // (their base within reach: +40% damage to buildings)
      // 2. every kind in the field: a hall for each kind that has none
      if (t > 60 && !me.hot && t - (m.kindT || 0) > 6) {
        const have = {}; for (const b of me.blds()) { if (b.group) have[b.group] = 1; if (b.special === 'aura' || b.special === 'heal') have.sup = 1; }
        const early = a === 2 && t - m.ageT < 25; // the halls' own Age first
        for (const g of a === 1 ? (t > 150 ? ['mob', 'guns', 'sup'] : ['mob']) : early ? [] : ['guns', 'air', 'sup', 'mob', 'foot']) if (!have[g] && K[g][a]) { m.kindT = t; if (me.build(K[g][a])) me.log('no ' + g + ' yet: ' + K[g][a]); break; }
      }
      // 3. our strike building goes for their schools: war council, armory, drill, treasury and temple stand side by side, and with them fall the doctrine, its tactics and every support doctrine.
      //    It is dear (a silo 18,000, the lance 32,500), takes two minutes to build and fires a whole reload later (silo 220 s, lance 200 s): a silo only once Age 5 is paid and the change-over lies in the bank, the lance in Age 5
      const st = me.blds(b => b.strike)[0];
      if (a >= 4 && m.wv === a && st && st.age < a && st.ready && !st.busy && !me.hot && me.mat >= st.refit && me.refit(st.id)) me.log(st.key + ' refitted for the new Age'); // (after the halls: silo into lance costs 14,500)
      if (a >= 4 && !st && !me.hot && t - m.ageT > 12 && (a === 5 || me.researching && me.units > me.cap * 0.8) && me.mat - (m.chest || 0) > me.cost(a === 4 ? 'icbmsilo' : 'orbital') && me.build(a === 4 ? 'icbmsilo' : 'orbital')) me.log('a strike building for their schools');
      if (st && st.ready && t >= (m.aimT || 0)) {
        m.aimT = t + 8; const B = me.foe.blds, R = st.key === 'bomberwing' ? 45 : st.key === 'icbmsilo' ? 105 : 85, veil = B.filter(b => b.veil), abm = B.filter(b => b.abm), hq = B.find(b => b.cat === 'hq'); let best = null, bv = 5;
        const val = b => b.cat === 'support' ? (/council|staffcollege|generalstaff|jointcommand|warconclave/.test(b.key || '') ? 7 : 4) : b.cat === 'econ' ? 0.6 : b.cat === 'spawner' ? 0.6 : 0.2;
        for (const c of B) { if (c.cat === 'hq') continue; let v = 0; for (const o of B) if (o.cat !== 'hq' && Math.hypot(o.x - c.x, o.y - c.y) < R) v += val(o); if (st.key === 'icbmsilo') for (const g of abm) if (Math.hypot(g.x - c.x, g.y - c.y) < 150) v *= 0.4; if (a === 5) for (const g of veil) if (Math.hypot(g.x - c.x, g.y - c.y) < 390) v *= 0.6; if (v > bv) { bv = v; best = c; } }
        if (a === 5 && hq && !veil.some(g => Math.hypot(g.x - hq.x, g.y - hq.y) < 390) && bv < 14) { best = hq; bv = 14; }
        const k = best ? best.x + ',' + best.y : 'auto'; if (k !== m.mark && me.aim(st.id, best ? { x: best.x, y: best.y } : null)) { m.mark = k; if ((m.marks = (m.marks || 0) + 1) < 8) me.log(st.key + ' marked at ' + k + (best ? ' (' + (best.key || best.cat) + ', worth ' + bv.toFixed(0) + ')' : '')); }
      }
      // 4. they aim at ours: two missile batteries beside our own schools in Age 4, a veil over the back of the base as Age 5 opens (an old hall makes room)
      if (a >= 4 && council && !me.hot && t >= (m.shT || 0)) {
        m.shT = t + 4; const own = me.blds(b => !b.wall && b.cat !== 'line'); let T = council, tv = -1; for (const c of own) { let v = 0; for (const o of own) if (Math.hypot(o.x - c.x, o.y - c.y) < 110) v += o.paid || 0; if (v > tv) { tv = v; T = c; } } // their automatic aim falls on our dearest cluster: the same sum as the game's
        const near = (b, r) => Math.hypot(b.x - T.x, b.y - T.y) < r && Math.hypot(b.x - council.x, b.y - council.y) < Math.max(r, 300), abms = me.blds(b => b.abm && near(b, 148)).length, veils = me.blds(b => b.veil && Math.hypot(b.x - T.x, b.y - T.y) < 385 && Math.hypot(b.x - council.x, b.y - council.y) < 385).length;
        const put = (k, r) => { // free ground first; else the cheapest hall of 2 x 2 cells in reach makes room, its place is legal at once
          for (const d of r > 200 ? [60, 110, 160, 220, 280] : [44, 88, 130]) for (let i = 0; i < 12; i++) { const c = r > 200 ? council : T; if (me.build(k, { x: Math.round(c.x + d * Math.cos(i * 0.524)), y: Math.round(c.y + d * Math.sin(i * 0.524)) })) { me.log(k + ' beside our schools'); return true; } if (/Material|supply|orders/.test(me.why || '')) return false; }
          const v = me.blds(b => (b.group === 'mob' || b.group === 'air') && b.ready && !b.busy && near(b, r)).sort((x, y) => x.paid - y.paid)[0]; if (!v || !me.sell(v.id)) return false;
          if (me.build(k, { x: v.x, y: v.y })) { me.log(v.key + ' made way for ' + k + ' at ' + v.x + ',' + v.y); return true; } return !!me.build(K.mob[a], { x: v.x, y: v.y }) && false; };
        if (a === 5 && !veils && (m.vn || 0) < 5 && me.mat > me.cost('veilgen') + 300 && t >= (m.vlT || 0)) { m.vlT = t + 8; m.vn = (m.vn || 0) + 1; put('veilgen', 330); }
        else if (a === 4 && (me.researching || t - m.ageT > 100) && me.count('abm') < (me.researching && t - m.rt > 40 ? 2 : 1) && abms < 2 && me.mat > me.cost('abm') + 300 && t >= (m.abT || 0)) { m.abT = t + 12; put('abm', 144); }
      }
      // 5. a new Age: the tank halls turn first, then guns and aircraft, in Age 3 the soldiers' halls too (a few coins each); nothing else is bought until they have
      let hold = false; const spawners = me.blds(b => b.cat === 'spawner' && b.group), tanks = spawners.filter(isT), rk = b => isT(b) ? 0 : b.group === 'guns' ? 1 : b.group === 'air' ? 2 : 3;
      if (a >= 3 && !me.hot && t - m.ageT < 60) {
        const old = spawners.filter(b => b.age < a && b.ready && !b.busy && b.refit != null && (a === 3 || rk(b) < 3)).sort((x, y) => rk(x) - rk(y) || x.refit - y.refit), nw = me.cost(K.mob[a]); let n = 0;
        for (const b of old) { if (n > 11) break;
          if (a > 3 && isT(b) && b.refit > 1.25 * nw) { if (me.mat + 0.45 * b.paid > nw && me.sell(b.id)) { me.build(K.mob[a], { x: b.x, y: b.y }); n++; } continue; } // levels make a refit dearer than a new hall: sold and built anew
          if (me.mat >= b.refit && me.refit(b.id)) n++; else if (rk(b) < 1) break; }
        const left = old.length - n; if (left > 0 && t - m.ageT < (a === 3 ? 26 : 40) && (a === 3 || old.slice(n).some(isT))) { hold = true; save(me.mat); }
        if (m.wv !== a && (!left || t - m.ageT > 26)) { m.wv = a; me.log('Age ' + a + ': halls turned over ' + Math.round(t - m.ageT) + ' s after it opened, ' + tanks.length + ' for tanks, ' + left + ' left'); }
      }
      // 5a. while the next Age is researched: halls for its tanks, supply for what they will draw, and at the end the price of turning them all over in its first seconds
      const wait = me.blds('supply').filter(b => !b.ready).length;
      if (a >= 2 && !me.hot && me.supply + wait * [0, 8, 9, 10, 14, 18][a] < me.demand + (me.researching ? tanks.length * 2 + 6 : 4) && wait < 3) me.build('supply');
      if (me.researching && a >= 2 && a < 5 && !me.hot) {
        const left = RES[a] - (t - m.rt); if (a === 2 && t - m.rt > 4 && left > 9 && tanks.length < 8 && t >= (m.thT || 0) && me.mat > me.cost(K.mob[2])) { m.thT = t + 3; me.build(K.mob[2]); }
        let need = 0; for (const b of spawners) { const g = b.group; if (!K[g]) continue; const gap = g === 'foot' ? (a === 2 ? 90 : 0) : Math.max(0, me.cost(K[g][a + 1]) - me.cost(K[g][a])); need += Math.min(gap * lvK(b.level), 1.25 * me.cost(K[g][a + 1])); }
        if (a === 4 && me.units < me.cap * 0.8) need = left < 35 ? need * 0.5 : 0; // (a thin army needs halls and levels now)
        const now = need - me.income * Math.max(0, left - 2) * 0.75; m.chest = Math.max(0, now); if (now > 0) save(Math.min(me.mat, now));
      } else m.chest = 0;
      // 5b. their aircraft: halls for flak on tracks and fighters by name (at the cap Expert builds none, and its own answer is sites in the base, where nobody flies), before anything else when it is serious
      let sky2 = false;
      if (a >= 3 && t >= (m.dvT || 0)) {
        m.dvT = t + 4; const dv = me.foe.blds.filter(b => DIVE.test(b.unit || '')).length, kill = F.lost > 2500 ? (F.byFoe.air || 0) / F.lost : 0; m.sky = Math.max(me.foe.air / (foeV + 1), kill);
        const now = dv >= 6 || m.sky > 0.38 ? 3 : dv >= 3 || m.sky > 0.22 ? 2 : dv >= 1 && a > 3 || m.sky > 0.1 ? 1 : 0; if (now >= (m.lv || 0)) { m.lv = now; m.lvT = t; } else if (t - m.lvT > 40) { m.lv--; m.lvT = t; } // up at once, down slowly
      }
      if (a >= 3 && m.lv && !me.hot && (!hold || m.lv > 2)) {
        const fk = me.blds(b => FKS.includes(b.key)).length, fi = me.blds(b => K.fi.includes(b.key)).length, want = (a === 3 ? [0, 1, 3, 5] : [0, 2, 5, 8])[m.lv], k = fk <= 2 * fi ? K.fk[a] : K.fi[a];
        if (fk + fi < want) {
          if (me.mat >= me.cost(k)) { if (me.build(k)) { if (t - (m.fkL || 0) > 25) { m.fkL = t; me.log('their aircraft (' + Math.round((m.sky || 0) * 100) + '%): ' + k + ' ' + (fk + fi + 1) + '/' + want); } }
            else if (/room|place|close/i.test(me.why || '')) { const x = me.blds(b => b.ready && !b.busy && (b.group === 'foot' || b.cat === 'defense' && !b.abm && !b.veil && !b.ram && !b.arty)).sort((q, r) => q.age - r.age || q.paid - r.paid)[0]; if (x) me.sell(x.id); } }
          else if (m.lv > 1) { save(Math.min(me.mat, me.cost(k))); sky2 = true; }
        }
      }
      const key = g => g === 'mob' && a === 5 && me.blds(b => b.key === WALK).length < (race === 'elf' ? 0.6 : 0.34) * me.blds(b => b.group === 'mob').length ? WALK : K[g][a];
      // 5b. halls, not levels: from the research of Age 4 on a set number of tank, gun and aircraft halls, soldiers' halls of old make room for them
      const cnt = g => g === 'mob' ? me.blds(isT).length : me.blds(b => b.group === g && b.cat === 'spawner').length;
      if (!me.hot && !hold && (a >= 4 || a === 3 && me.researching)) {
        const T = a === 3 ? { mob: 12, guns: gunny ? 3 : 2, air: 2 } : a === 4 ? { mob: me.researching ? 17 : 14, guns: gunny ? 8 : 6, air: 3 } : { mob: 20, guns: m.gk || (gunny ? 11 : 9), air: 4 }; let n = 0;
        if (a === 4 && !me.researching && t - m.ageT > 30 && cnt('mob') >= 11) T.mob = 0, T.guns = gunny ? 6 : 4, T.air = 1; // enough to save for Age 5
        for (const g of ['mob', 'guns', 'air']) while (n < 4 && cnt(g) < T[g] && free() >= me.cost(key(g))) {
          if (me.build(key(g))) { n++; m.hl = (m.hl || 0) + 1; continue; }
          const f = me.blds(b => isM(b) && b.ready && !b.busy).sort((x, y) => x.age - y.age || x.prod - y.prod)[0]; if (/room|place|close/i.test(me.why || '')) { m.noR = t; if (f && (me.units > me.cap * 0.9 || a > 3)) me.sell(f.id); } break;
        }
        if (me.units > me.cap * 0.9 && cnt('mob') >= 7 && t >= (m.fsT || 0)) { m.fsT = t + 3; const f = me.blds(b => isM(b) && b.ready && !b.busy).sort((x, y) => x.age - y.age || x.prod - y.prod); if (f.length > (a === 3 ? (m.hard > 0.3 ? 2 : 5) : a === 4 ? 1 : 0)) me.sell(f[0].id); }
      }
      // 5c. blades and rifles do nothing to a tank: once they field tanks, halls of tank hunters (they outrange tanks and cost a third of a tank hall) take the place of the soldiers' halls, whose sale pays for them; more of them while the army is thin
      const thin = me.units < me.cap * 0.88;
      if (a >= 3 && !me.hot && !hold && t >= (m.htT || 0)) {
        m.htT = t + 2; let h = 0; for (const u in me.foe.comp) if (TANKS.test(u)) h += me.foe.comp[u]; h /= me.foe.ground + 1; m.hard = m.hard == null ? h : m.hard * 0.8 + h * 0.2;
        const at = me.blds(b => HUNT.includes(b.key)), men = me.blds(b => isM(b) && b.ready && !b.busy).sort((x, y) => x.age - y.age || y.paid - x.paid), want = m.sw ? 2 : m.hard > 0.45 ? (thin ? 8 : 5) : m.hard > 0.2 ? (thin ? 6 : 4) : me.foe.age >= 3 ? 3 : 2, c = me.cost(K.foot[a]);
        for (const b of at) if (b.age < a && b.ready && !b.busy && b.refit != null && free() >= b.refit) { me.refit(b.id); break; }
        if (at.length < want) { let ok = false; for (let n = 0; n < 2 && at.length + n < want && free() >= c; n++) if (me.build(K.foot[a])) ok = true; else break;
          if (!ok && men.length > (m.hard > 0.45 ? 0 : 3) && (free() < c || /room|place|close/i.test(me.why || '')) && !/supply/.test(me.why || '') && me.sell(men[0].id)) { m.hs = (m.hs || 0) + 1; if (m.hs % 4 === 1) me.log(men[0].key + ' sold for tank hunters (their tanks ' + Math.round(100 * m.hard) + '% of their ground army, ours ' + at.length + '/' + want + ' halls)'); if (me.mat >= c) me.build(K.foot[a]); } }
      }
      // 5d. artillery batteries in the front row: they take no unit slot, their armor-piercing rounds go through tanks, but only while the fighting line is within their reach
      if (a >= 3 && !me.hot && !hold && t >= (m.bT || 0)) {
        m.bT = t + 2; const L = me.blds('arty'), reach = (724 + DX + RCH[a] * (gunny ? 1.1 : 1)) / WID, near = m.fr < reach + 0.02, old = L.filter(b => b.age < a && b.ready && !b.busy && b.refit != null);
        const want = !near ? 0 : a === 3 ? (me.researching ? 6 : m.fr < reach - 0.03 ? 3 : 0) : a === 4 ? (me.researching ? 10 : m.fr < reach - 0.06 ? 8 : 4) : me.mat > 20000 ? 16 : 12;
        if (near && old.length) { let n = 0; for (const b of old) if (n < 4 && free() >= b.refit && me.refit(b.id)) n++; }
        else if (L.length < want && (a < 4 || me.researching || a === 5 || tanks.length > 7)) for (let n = 0, stop = false; n < 2 && !stop && L.length + n < want && free() >= me.cost(ART[a]); n++) { // front row first, from the middle outward
          let ok = false; for (const x of [724, 636, 548]) { for (let k = 0; k < 15 && !ok && !stop; k++) { ok = me.build(ART[a], { x: x + DX, y: 368 + 40 * (k & 1 ? (k + 1) / 2 : -k / 2) }); if (!ok && /Material|supply|orders/.test(me.why || '')) stop = true; } if (ok || stop) break; }
          if (!ok) { stop = true; m.bT = t + 12; } else { m.bn = (m.bn || 0) + 1; if (m.bn % 4 === 1) me.log('battery ' + (L.length + n + 1) + '/' + want + ' in the front row, front ' + m.fr.toFixed(2)); }
        }
      }
      // 6. Ages first: while the line holds with a full army everything goes into Age 4; in Age 4 the halls first, then the same for Age 5
      if (slow && !hold && safe && (me.units > me.cap * 0.78 || mine > foeV * 1.3) && (a === 3 || t - m.ageT > 20)) {
        if (me.mat >= me.ageCost()) { if (me.ageUp()) me.log('Age ' + (a + 1) + ' ordered, income ' + Math.round(me.income) + ', front ' + me.front); } else save(me.mat);
        m.sv = t;
      } else if (slow && m.sv && t - m.sv < 3) me.log('no saving: front ' + me.front + ', ' + me.units + ' units, army ' + Math.round(mine / 1000) + 'k v ' + Math.round(foeV / 1000) + 'k');
      const saving = hold || m.sv && t - m.sv < 1;
      // 7. below the unit limit new halls bring four times what a level brings: the kind furthest behind its share, supply always ahead
      if (a >= 4 && !me.hot && !saving) {
        if (me.supply < me.demand + 40 && wait < 3) me.build('supply');
        if (me.units < me.cap * 0.92) for (let n = 0; n < 3; n++) {
          const pr = me.prod, mx = p.mix[a], all = (pr.mob || 0) + (pr.air || 0) + (pr.guns || 0) + (pr.foot || 0) + 1; let g = 'mob', bv = -9;
          for (const k of ['mob', 'air', 'guns', 'foot']) { const v = (mx[k] || 0) - (pr[k] || 0) / all; if (v > bv) { bv = v; g = k; } }
          if (free() < me.cost(key(g))) break;
          if (!me.build(key(g))) {
            if (/room|place|close/i.test(me.why || '')) { const x = me.blds(b => b.ready && !b.busy && (b.cat === 'defense' && !b.abm && !b.veil && !b.ram && !b.arty || isM(b) && b.age < a)).sort((q, r) => q.age - r.age || q.paid - r.paid)[0]; m.noR = t; if (x && me.sell(x.id)) { m.gave = (m.gave || 0) + 1; if (m.gave % 6 === 1) me.log('full base: ' + x.key + ' makes way (' + m.gave + ')'); } }
            break;
          }
        }
      }
      // 7b. the base is full and the army is not: levels bring the output then (a quarter more each), lowest first
      if (a >= 3 && a < 5 && thin && !hold && !me.hot && m.noR && t - m.noR < 20) { let n = 0; for (const b of me.blds(b => isT(b) && b.age === a && b.level < 4 && b.ready && !b.busy && b.up).sort((x, y) => x.up - y.up)) { if (n > 3 || me.mat < b.up + 300) break; if (me.upgrade(b.id)) n++; } if (n && !m.lvL) { m.lvL = 1; me.log('no room for halls, ' + me.units + ' units: levels for the tank halls'); } }
      if (t < (m.next || 0)) return; m.next = t + 4;
      // 8. the army is full: slots are scarce, not halls, and the oldest halls fill free slots first. Cheap soldiers' halls go, dear units take the slots
      const full = me.units > me.cap * 0.955, pr = me.prod, dear = (pr.mob || 0) + (pr.guns || 0) + (pr.air || 0);
      if (a >= 3 && full && !me.hot) {
        const foot = me.blds(b => isM(b) && b.ready && !b.busy), keep = [0, 0, 0, m.hard > 0.3 ? 2 : 5, 1, 0][a]; // (tank hunters stay: at the cap they stand last in the queue for places)
        if (foot.length > keep && dear > [0, 0, 0, 260, 750, 1600][a]) { const b = foot.sort((x, y) => x.age - y.age || x.prod - y.prod)[0]; if (me.sell(b.id)) { m.sold = (m.sold || 0) + 1; if (m.sold % 5 === 1) me.log('army full: ' + b.key + ' sold, its slots go to tanks, guns and aircraft (' + m.sold + ')'); } }
      }
      // 9a. a tank gun does a third of its damage to soldiers: against a soft army part of the tank halls load high explosive (a fifth of the price), against tanks long guns while Age 4 is on its way
      if (a === 3 || a === 4 && !m.rich) {
        const k = me.foe.kinds, g = (k.foot || 0) + (k.mob || 0) + (k.guns || 0) + 1, soft = g > 500 ? ((k.foot || 0) + (k.guns || 0)) / g : 0, now = me.blds(b => isT(b) && b.age === a && b.ready), he = a === 3 ? (soft > 0.75 ? 0.7 : soft > 0.6 ? 0.55 : soft > 0.45 ? 0.35 : 0) : soft > 0.7 ? 0.5 : soft > 0.55 ? 0.35 : 0;
        const nh = Math.round(he * now.length), lg = a === 3 && soft < 0.7 && me.researching && me.mat > 1500 ? 2 : 0; let c = 0; now.forEach((b, i) => { const w = i < nh ? 1 : lg; if (c < 6 && (b.kit || 0) !== w && (w !== 0 || b.kit === 1) && me.kit(b.id, w)) c++; });
        if (nh && m.he !== a) { m.he = a; me.log('high-explosive shells for ' + nh + ' of ' + now.length + ' tank halls: their army is ' + Math.round(100 * soft) + '% soft'); }
      }
      // 9. Material left over: elite loadouts (+50% health, +35% damage) for tanks, aircraft and guns, then levels of the tank halls, then the champion
      if (a >= 4 && !saving) {
        const full = me.units / me.cap, on = !sky2 && (full > 0.9 && me.mat > (a === 5 ? 5000 : me.researching ? 5000 : 1e9) || me.mat > 40000), off = !on && (sky2 || me.mat < 1200 || full < 0.8 && me.mat < 25000); let k = 0;
        if (on || off) for (const b of me.blds(b => b.cat === 'spawner' && (['mob', 'air', 'guns'].includes(b.group) || b.group === 'foot' && me.mat > 100000) && b.age === a && b.ready)) { if (k >= 7) break; const w = on ? me.kits(b.id).length : b.group === 'mob' ? Math.min(b.kit, 1) : 0; if (b.kit !== w && me.kit(b.id, w)) k++; }
        m.rich = on ? 1 : off ? 0 : m.rich;
        // Age 5, all halls standing: levels (+25% output, +6% health and damage each), the cheapest first; below the cap as soon as they can be paid
        if (a === 5 && !sky2 && cnt('mob') >= 16 && (me.mat > 15000 || full < 0.92)) { let n = 0; for (const b of me.blds(b => ['mob', 'guns', 'air'].includes(b.group) && b.age === 5 && b.ready && !b.busy && b.up).sort((x, y) => x.up * (x.group === 'mob' ? 1 : x.group === 'guns' ? 1.3 : 2) - y.up * (y.group === 'mob' ? 1 : y.group === 'guns' ? 1.3 : 2))) { if (n > 5 || free() < b.up + (full < 0.92 ? 1000 : 7000)) break; if (me.upgrade(b.id)) n++; } }
        if (a === 5 && me.mat > 45000 && t >= (m.riT || 0)) { m.riT = t + 4; let n = 0; // the bank runs over: guns and batteries up a level, commander upgrades, the doctrines left
          for (const [f, L] of [['armory', [2, 0, 4]], ['drill', [5, 4]]]) { const d = me.docs(f); if (d) for (const i of L) if (n < 2 && !d.picks.includes(i) && me.doctrine(f, i)) n++; }
          for (const k of ['a_dmg', 'a_rof', 'a_dr', 'a_regen', 'a_pen']) if (n < 4 && me.heroUp(k)) n++;
          for (const b of me.blds(b => (b.group === 'guns' || b.arty) && b.age === 5 && b.ready && !b.busy && b.up).sort((x, y) => x.level - y.level)) { if (n >= 9 || me.mat < b.up + 20000) break; if (me.upgrade(b.id)) n++; } }
        if (a === 5 && me.mat > 250000 && t >= (m.slT || 0)) { m.slT = t + 30; const s = me.blds(b => b.strike && b.age === 5 && b.ready && !b.busy && b.up && b.level < 8)[0]; if (s) me.upgrade(s.id); }
        p.heroes[a] = me.mat > 25000 || p.heroes[a].length > 1 && me.mat > 12000 ? ['aura', 'champion'] : ['aura'];
      }
      // 11. Age 5, the army full and Material running over: places are scarce now, in the army and in the base. A block of cheap things (tank hunters beyond two, gun halls if guns trade worse than tanks, old defenses,
      //     at last the Material buildings themselves) makes room for a walker, tank or gunship hall, whatever trades best; the levels follow by rule 9
      if (a === 5 && !me.hot && !sky2 && t - m.ageT > 100 && me.mat > 50000 && me.units > me.cap * 0.9 && (m.swF || 0) < 4 && cnt('mob') + cnt('air') < 44) {
        const tr = m.tr || {}, q = g => tr[g] == null ? 1 : tr[g], air = q('air') > 1.2 * q('mob') && me.foe.aa < 0.12 * (foeV + 1) && cnt('air') < 10, k5 = air ? K.air[5] : key('mob'), hn = me.blds(b => b.cat === 'spawner' && b.group === 'foot').length, gn = cnt('guns'), gk = q('guns') < 0.7 * q('mob') ? (gunny ? 5 : 3) : 99, inc = me.mat > 200000, all = me.blds(b => !b.wall && b.cat !== 'wall' && b.cat !== 'line');
        const w = b => !b.ready || b.busy || b.hq ? 1e9 : b.cat === 'spawner' && b.group === 'foot' ? (hn > 2 ? 0.5 : 1e9) : b.cat === 'spawner' && b.group === 'guns' ? (gn > gk ? 1 : 1e9) : b.supply ? (inc && me.supply - me.demand > 60 ? 3 : 1e9) : b.cat === 'econ' ? (inc ? 2 : 1e9) : b.cat === 'defense' && !b.abm && !b.veil && !b.ram && !b.arty && !b.aa ? 1 : 1e9;
        const hx = b => b.cat === 'econ' || b.cat === 'support' || b.cat === 'intel' || b.group === 'foot' || b.special || /^(tower|blockhouse|cannonbat|balloongun|bunker|atgun|flak|rws|atgmnest|samsite|bastion|lanceshrine|warding)$/.test(b.key) ? 22 : 44, hy = b => hx(b) < 44 || b.group === 'guns' || FKS.includes(b.key) || b.arty ? 20 : 40; let best = null, bv = 1e8;
        if (me.supply - me.demand > 12 && me.mat > me.cost(k5)) for (const b of all) { if (w(b) > 1e8) continue;
          for (const [dx, dy] of hx(b) < 44 ? [[22, 20], [22, -20], [-22, 20], [-22, -20]] : [[0, 20], [0, -20]]) { const x = b.x + dx, y = b.y + dy; if (x < 50 + DX || x > 724 + DX || y < 72 || y > 664) continue; const c = all.filter(o => Math.abs(o.x - x) < hx(o) + 43 && Math.abs(o.y - y) < hy(o) + 39); let v = 0, f = 0, g = 0; for (const o of c) { v += w(o); if (o.group === 'foot') f++; if (o.group === 'guns') g++; } if (hn - f < 2 || gn - g < Math.min(gk, gn)) continue; if (v < bv) { bv = v; best = { x, y, c }; } } }
        if (best) { const nm = best.c.map(b => b.key).join(' '); for (const b of best.c) me.sell(b.id); if (me.build(k5, { x: Math.round(best.x), y: Math.round(best.y) }) || me.build(k5)) { m.sw = (m.sw || 0) + 1; if (gk < 99) m.gk = gk; me.tune({ level: { eco: 0 }, worth: { eco: 0.01, 'build:foot': 0.05, 'build:guns': m.gk ? 0.05 : 1 } }); if (m.sw < 4 || m.sw % 4 === 0) me.log(nm + ' make room for ' + k5 + ' (' + m.sw + ')'); } else { m.swF = (m.swF || 0) + 1; me.log('no hall fits where ' + nm + ' stood: ' + me.why); } }
      }
      if (a >= 3 && a < 5 && m.wA !== a) { m.wA = a; me.tune({ worth: { 'level:foot': a === 3 ? 0.35 : 0.15, 'refit:foot': a === 3 ? 1 : 0.3 } }); }
      const wl = m.fr < 0.35 || me.hot ? 14 : 4; if (a > 1 && wl !== m.wl && t >= (m.wlT || 0)) { m.wl = wl; m.wlT = t + 20; me.tune({ level: { walls: wl }, worth: { wall: wl > 4 ? 1 : 0.3 } }); }
      if (a === 5 && !m.last) { m.last = 1; me.tune({ worth: { 'level:mob': 3, 'level:air': 2, 'level:guns': 2, 'level:foot': 0.8, 'level:eco': 0.5, doctrine: 2 } }); }
      // 10. the weights: our balance, pulled toward the answer to what they field and what kills us. How far: 0.5 at first, more while we trade badly, less while we trade well
      if (a < 2 || t < (m.mixT || 0)) return; m.mixT = t + 20;
      const kd = me.foe.kinds, e = {}, big = F.lost > 500 * a * a, G = ['foot', 'mob', 'guns', 'air']; let tot = 0, los = F.byFoe.artyB || 0;
      for (const g of G) { tot += kd[g] || 0; los += F.byFoe[g] || 0; }
      for (const g of G) { const seen = (kd[g] || 0) / Math.max(1, tot), kill = ((F.byFoe[g] || 0) + (g === 'guns' ? F.byFoe.artyB || 0 : 0)) / Math.max(1, los); e[g] = big ? 0.5 * seen + 0.5 * kill : seen; }
      const r = big ? F.destroyed / Math.max(1, F.lost) : 1; m.c = m.cf != null ? m.cf : Math.min(0.9, Math.max(0.35, (m.c == null ? 0.5 : m.c) + (r < 0.85 ? 0.12 : r > 1.4 ? -0.08 : 0)));
      const w = {}; for (const g of G) { let x = 0; for (const k in e) x += e[k] * C[a][k][g]; w[g] = Math.max(0.04, (1 - m.c) * base[a][g] + m.c * (tot > 0 ? x : base[a][g])); }
      // ... and toward what earns: value destroyed in the last minute for each value standing in the field, by kind (guns behind a wall of tanks earn 5 to 20 times what tanks do). Tanks stay the wall
      if (a >= 3 && big && F.destroyed > 500 * a * a) {
        const ar = me.army; let d = 0, v = 0; for (const g of G) { d += F.byMe[g] || 0; v += ar[g] || 0; }
        const avg = d / Math.max(1, v); m.eff = m.eff || {}; for (const g of G) if ((ar[g] || 0) > 0.01 * v) { const q = Math.min(1.7, Math.max(0.6, Math.pow((F.byMe[g] || 0) / ar[g] / Math.max(1e-6, avg) + 0.01, 0.35))); m.eff[g] = 0.6 * (m.eff[g] || 1) + 0.4 * q; w[g] *= m.eff[g]; }
        let z = 0; for (const g of G) z += w[g]; for (const g of G) w[g] = Math.max(0.03, w[g] / z);
        if (w.mob < 0.46) { const k = (1 - 0.46) / (1 - w.mob); for (const g of G) if (g !== 'mob') w[g] *= k; w.mob = 0.46; } if (w.guns > 0.38) { w.mob += w.guns - 0.38; w.guns = 0.38; }
      }
      const aa = me.foe.aa / Math.max(1, foeV + me.foe.aa); if (aa > 0.12) { const cut = w.air * Math.min(0.8, 3 * aa); w.air -= cut; w.mob += cut; } // much anti-air: tanks instead
      m.tr = m.tr || {}; for (const g of G) if (a >= 3 && F.lostKinds && (F.lostKinds[g] || 0) > 300 * a * a) { const q = Math.min(4, (F.byMe[g] || 0) / F.lostKinds[g]); m.tr[g] = m.tr[g] == null ? q : 0.75 * m.tr[g] + 0.25 * q; } // destroyed for each value lost, by kind
      const lv = a < 3 ? 0 : m.lv || 0; w.fighter = [0, 0.03, 0.07, 0.12][lv]; w.aa = [0, 0.05, 0.1, 0.16][lv];
      const mx = Array.isArray(p.mix) ? p.mix.slice() : base.slice(); mx[a] = w; me.tune({ mix: mx, level: { aa: [0.1, 0.2, 0.3, 0.35][lv], def: me.front < 0.3 || me.hot ? 1.1 : 0.35 } });
      if (t - (m.lg || 0) > 58) { m.lg = t; const q = o => G.map(g => Math.round(100 * (o[g] || 0))).join('/'); me.log('front ' + me.front + ', follow ' + m.c.toFixed(2) + ', trade ' + r.toFixed(2) + ', foe foot/mob/guns/air ' + q(e) + ' -> ' + q(w) + (m.eff ? ' earns ' + G.map(g => (m.eff[g] || 1).toFixed(1)).join('/') : '') + (lv ? ' sky ' + lv : '')); }
    }
  };
} };
},
// ---------- fleet ----------
fleet: function (module, Math) {
// NAVAL, round 3. The gun line (barge > ketch > battleship > arsenal ship > monitor) shells the land front from where soldiers cannot reach it (its kills
// paid for the Ages until 2026-12-26, nothing since); the next Age comes before anything else; in Age 5 the monitors reach his base from the middle of the sea. What naval shells cannot do is stop the tanks of
// Ages 4 and 5 (penetration 190 / 320 against armor 500 / 1200): that is the work of the coastal batteries in the front row (armor-piercing, no unit slot) and of a line of tanks in front of them.
module.exports = { doctrine: 'fleet', plan: ({ race, foe, map, sea, wide, range }) => {
  const PATH = { 2: 0, 3: 0, 4: 2, 5: 2 }, FAITH = 'blood', PERKS = ['plunder', 'economy', 'academy', 'spotters', 'edge', 'mounted', 'volley', 'siege', 'sight', 'drill', 'medics', 'muster'];
  const GUN = { catbarge: 1, bombketch: 1, battleship: 1, arsenalship: 1, monitor: 1 }, WAR = { galley: 1, frigate: 1, destroyer: 1, missilefrigate: 1, psalterfrigate: 1 }, SUB = { borer: 1, divingboat: 1, patrolsub: 1, huntersub: 1, leviathan: 1 }, AID = { cog: 1, sloop: 1, corvette: 1, cmdcruiser: 1, sanctumbarque: 1 };
  const yard = K => d => d.sea && d.cat === 'spawner' && !!K[d.unit], T = { gun: yard(GUN), war: yard(WAR), sub: yard(SUB), aid: yard(AID) };
  // the riders' line of each race, its tanks from Age 3 on
  const TANK = { human: [0, 'stables', 'cavyard', 'depot', 'armorworks', 'ossuaryworks'], orc: [0, 'tuskbackpens', 'goretuskpens', 'mammothpens', 'steelhidepens', 'behemothpens'], elf: [0, 'elkpaddock', 'moonpaddock', 'skimmeryard', 'lumenskimmeryard', 'starskimmeryard'], dwarf: [0, 'rampens', 'ramstables', 'crawlerworks', 'boreworks', 'landshipworks'] }[race];
  const ART = [0, 'trebuchet', 'siegemortar', 'howitzer', 'sph', 'choirbat'], REACH = ART.map(range), SCHOOL = [0, 'engineers', 'engcorps', 'fortbureau', 'defcommand', 'sanctum'], RK = race === 'dwarf' ? 1.1 : 1;
  // what goes through armor on foot, by race; and the soldiers whose blades and bullets do not
  const AT = { human: ['bazooka', 'atgm', 'lance'], orc: ['orc_chargespear', 'orc_breachspear', 'orc_bloodlance'], elf: ['elf_sunlance', 'elf_lumenlance', 'elf_starlance'], dwarf: ['dwf_atgun', 'dwf_railcannon', 'dwf_corecannon'] }[race];
  const SOFT = { human: ['rifleman', 'mechinf', 'mg', 'fireteam', 'raider', 'breacher'], orc: ['orc_trenchhowler', 'orc_serumhowler', 'orc_hailgunner', 'orc_rocketgang', 'orc_shockbrute'], elf: ['elf_windblade', 'elf_aetherrifle', 'elf_lumenblade', 'elf_lumenrifle', 'elf_shard', 'elf_shardstorm'], dwarf: ['dwf_steamhammer', 'dwf_rifleclan', 'dwf_crank', 'dwf_railrifle', 'dwf_autogun', 'dwf_drillbreacher'] }[race];
  const FLY = { human: ['helipad', 'eyrie'], orc: ['roceyrie', 'bloodroceyrie'], elf: ['dragonflyglade', 'mothglade'], dwarf: ['rotorpad', 'runebargedock'] }[race];
  const KV = { econ: 1.6, spawner: 1.1, strike: 1.8, support: 1, defense: 0.7, wall: 0.1, line: 0.1 }, COUNCIL = /^(warcouncil|staffcollege|generalstaff|jointcommand|warconclave)$/;
  // aircraft: only the gunships (penetration 800 / 1400) are worth their places, they kill the tanks that shells cannot; bombers lose three times what they destroy
  const SKY = { helipad: 4, eyrie: 4, roceyrie: 4, bloodroceyrie: 4, dragonflyglade: 4, mothglade: 4, rotorpad: 4, runebargedock: 4, strikefield: 0.02, requiemnave: 0.02, kestrelspire: 0.02, cometnest: 0.02, bomberfield: 0.1, hawkeyrie: 0.1, carrionroost: 0.3, zeppelindock: 0.3 };
  const likeAT = on => { const o = {}; for (const k of AT) o[k] = on ? 4 : 1; for (const k of SOFT) o[k] = on ? 0.3 : 1; return o; };
  const ATIME = [0, 45, 55, 70, 90], lvW = L => { let k = 1; for (let l = 1; l < L; l++) k += 0.5 * Math.pow(1.4, l - 1); return k; }; // what a building's levels do to its refit price
  return {
    path: PATH, council: [0, 2, 4, 6, 8, 10], temple: [0, 1, 2, 3, 4, 6],
    faith: FAITH, tenets: { 2: 0, 3: 0, 4: 0, 5: 1 },
    perks: PERKS,
    mix: [0, { foot: 0.75, mob: 0.2, guns: 0.05 }, { foot: 0.72, mob: 0.25, guns: 0.03, air: 0 }, { foot: 0.55, mob: 0.44, guns: 0.01, air: 0 }, { foot: 0.25, mob: 0.65, guns: 0, air: 0.1 }, { foot: 0.12, mob: 0.73, guns: 0, air: 0.15 }], like: SKY,
    hero: 'aura', heroes: [0, null, null, ['aura'], ['aura'], ['aura', 'champion']], heroGap: 25,
    docK: { armory: { 5: 0, 10: 0 }, navy: { 7: 0, 8: 0, 10: 0, 12: 0 }, drill: { 9: 0, 13: 0 }, treasury: { 5: 0, 6: 0, 8: 0, 12: 0 } },
    navy: { max: 26, k: 1.05, all: { fish: 1 } }, // (the yards themselves: turn(), at the quay nearest the front)
    level: { prodK: 1.0, match: 0.9 }, worth: { 'level:ship': 0.35, 'level:mob': 0.35, 'level:foot': 0.6, wall: 0.5 }, // new halls before levels: a level costs twice as much for the same output and multiplies the next refit; turn() buys the levels of the yards when nothing has to be saved
    strikes: [0, 0, 0, 0, 0, 0], strikeKey: 'plasmacannon',
    share: [0, 0.03, 0.12, 0.15, 0.2, 0.3],
    list: a => [a < 3 && ['doc', 'treasury', [0, 3]], a >= 2 && ['doc', 'navy', [1, 9, 0]], a >= 2 && ['doc', 'armory', [7, 3]], a >= 3 && ['doc', 'armory', [8, 3, 7, 6]], a >= 3 && ['doc', 'drill', [2, 14, 11, 1]], a === 5 && ['lv', T.gun, 6]],
    turn(me) {
      const m = me.memo, F = me.fight, t = me.t, n = me.age, dt = Math.min(6, t - (m.last == null ? t : m.last)); m.last = t;
      if (m.age !== n) { m.age = n; m.ageT = t; m.tanks = null; m.tk = 0; m.sv = 0; m.rt = 0; m.turned = n < 3; m.unsafe = 0; }
      if (me.researching && !m.rt) m.rt = t;
      const kept = b => !!m.rv && m.rv.some(p => p && Math.abs(p.x - b.x) < 3 && Math.abs(p.y - b.y) < 3); // a hall that holds the place of a missile defense
      const inAge = t - m.ageT, left = me.researching ? ATIME[n] - (t - m.rt) : 0, win = me.researching || n === 5; // win: nothing has to be saved for the next Age
      m.fr = m.fr == null ? me.front : m.fr * 0.9 + me.front * 0.1;
      const guns = me.blds(b => GUN[b.unit]), full = me.units > me.cap * 0.95, halls = me.blds(b => TANK.includes(b.key)), N = me.blds(b => b.arty && b.cat === 'defense' && !b.sea);
      const K0 = me.foe.kinds, mob = K0.mob || 0, danger = !!m.tanks || mob > [0, 0, 0, 9000, 15000, 30000][n];
      const safe = !me.hot && me.hq > 0.6 && me.front > (n === 4 ? 0.36 : 0.3) && (F.ratio > 0.55 || me.front > 0.43);
      let hold = 0; const free = () => me.mat - hold, blocked = () => /Material|supply|orders/i.test(me.why || '');
      // buys the named doctrines in order (refits the school first when it is an Age behind); returns what it still has to save for
      const school = L => { for (const [f, i] of L) { const d = me.docs(f); if (!d) { if (me.mat > 1500) me.build(f === 'navy' ? me.offers('navy')[0].key : f === 'bastion' ? SCHOOL[n] : f); return 0; } if (d.picks.includes(i)) continue; const b = me.blds(b => b.id === d.id)[0]; if (!b || !b.ready || b.busy) return 0; if (!d.offer.includes(i)) { if (b.refit == null) continue; if (me.mat < b.refit) return b.refit; me.refit(b.id); return 0; } if (d.room <= 0) continue; if (me.mat < d.cost) return d.cost; if (me.doctrine(f, i)) me.log('doctrine ' + f + ' ' + i); else return 0; } return 0; };
      // the free spot nearest a building of ours (missile defense, veil)
      const beside = (key, c, R) => { const S = []; for (let x = 260; x <= 964; x += 22) for (let y = 68; y <= 668; y += 20) { const d = Math.hypot(x - c.x, y - c.y); if (d < R) S.push([d + ((x - 260) % 44 ? 200 : 0) + ((y - 8) % 40 ? 200 : 0), x, y]); } for (const [, x, y] of S.sort((p, q) => p[0] - q[0])) { if (me.build(key, { x, y })) return { x, y }; if (blocked()) return null; } return null; }; // (on the lines of the base's own grid first: a building of four cells)
      // ---- 1. opening: the counting house and its +20% income doctrine right after the first six quarries
      if (n === 1 && t > 10 && !m.tre) {
        const td = me.docs('treasury');
        if (!td) { if (me.count('income') >= 6 && (me.mat < 200 || !me.build('treasury'))) hold = me.mat; }
        else if (!td.picks.includes(0)) { const b = me.blds('treasury')[0]; if (b && b.ready && !me.doctrine('treasury', 0)) hold = Math.min(me.mat, td.cost); }
        else m.tre = 1;
      }
      // supply for what is coming (Expert cannot see to it while we save)
      if (n >= 2 && !me.hot) { const sup = me.blds('supply'), pend = sup.filter(b => !b.ready).length, more = me.researching ? halls.length * 2 + guns.length * [0, 1, 3, 2, 3][n] + N.length * (n === 4 ? 2 : 1) : 6; if (me.supply + pend * [0, 8, 9, 10, 14, 20][n] - me.demand < Math.min(40, more) && pend < 3) me.build('supply'); }
      // ---- 2. a new Age turns the works over before anything else is bought: Age 3 the gun yards (they do the killing), Age 4 batteries, tank halls, gun yards (his tanks come first), Age 5 the gun yards, batteries, tank halls
      if (n >= 3 && !m.turned) {
        const rank = b => GUN[b.unit] ? (n === 4 ? 2 : 0) : b.arty ? (n === 3 ? 2 : n === 4 ? 0 : 1) : (n === 4 ? 1 : 2), old = guns.concat(N, halls).filter(b => b.age < n && !(n === 4 && kept(b))), idle = old.filter(b => b.refit != null && b.ready && !b.busy).sort((p, q) => rank(p) - rank(q) || p.refit - q.refit); let k = 0;
        for (const b of idle) { if (k >= 9) break; if (me.mat >= b.refit) { if (me.refit(b.id)) k++; } else { if (!me.hot) hold = me.mat; break; } }
        if (idle.length <= k && old.length <= k || inAge > [0, 0, 0, 36, 40, 55][n]) { m.turned = true; me.log('Age ' + n + ': ' + guns.length + ' gun yards, ' + halls.length + ' tank halls, ' + N.length + ' batteries turned over in ' + Math.round(inAge) + ' s, front ' + me.front); }
      }
      // the Age's perks: at once in Age 2 (what is saved would hide them from Expert; academy is worth 15% of every later Age), +25% for tanks as Age 4 is turned over, the others when nothing has to be saved
      if (n >= 2 && me.slots() > 0 && !me.hot && !hold && m.turned) { const k = PERKS.find(k => !me.perks.includes(k)); if (k && (n === 2 || win || k === 'mounted')) { const c = me.perkPrice(k); if (me.mat >= c) me.perk(k); else hold = Math.min(me.mat, c); } }
      if (n >= 3 && m.turned && !me.hot && !hold) hold = Math.min(me.mat, school([[], [], [], [['treasury', 13]], [['treasury', 9], ['treasury', 13]], [['treasury', 11], ['treasury', 9]]][n]));
      // ---- 3. the strike of the other side goes for the war council or the Material column. By Age 4 the base is full, so a riders' hall beside each holds the place (four cells) from the start; in Age 4 it makes way for a missile defense, in Age 5 that becomes a veil
      const eco = me.blds(b => b.income && !b.sea).sort((p, q) => p.y - q.y), marks = [me.blds(b => b.war)[0], eco[eco.length >> 1]];
      if (!m.rv) m.rv = [undefined, undefined];
      if (n <= 2 && !me.hot && !hold && t > (m.rvT || 0)) {
        const i = t > 130 && marks[1] && m.rv[1] === undefined ? 1 : marks[0] && m.rv[0] === undefined ? 0 : -1, c = marks[i];
        if (c) { m.rvT = t + 3; const p = beside(TANK[n], c, 128); if (p) { m.rv[i] = p; m.rvN = 0; me.log(TANK[n] + ' at ' + p.x + ',' + p.y + ' holds a place beside ' + c.key); } else if (!blocked() && (m.rvN = (m.rvN || 0) + 1) > 3) { m.rvN = 0; m.rv[i] = null; me.log('no place to hold beside ' + c.key); } }
      }
      if (n >= 4 && m.turned && !me.hot && !hold && t > (m.gT || 0)) {
        m.gT = t + 2; const has = c => me.blds(b => (b.abm || b.veil) && Math.hypot(b.x - c.x, b.y - c.y) < 150).length, i = marks.findIndex((c, i) => c && (i === 0 || win || inAge > 30) && !has(c) && (m['no' + i] || 0) < 2), c = marks[i];
        if (n === 5) { const o = me.blds(b => b.abm && b.refit != null && b.ready && !b.busy)[0]; if (o) { if (me.mat < o.refit) hold = me.mat; else if (me.refit(o.id)) me.log('the missile defense becomes a veil'); } }
        if (c && n === 4) {
          const p = m.rv && m.rv[i], h = p && me.blds(b => kept(b) && Math.abs(p.x - b.x) < 3 && Math.abs(p.y - b.y) < 3 && b.ready && !b.busy)[0];
          if (me.mat < me.cost('abm')) hold = me.mat;
          else if (h && TANK.includes(h.key)) { if (me.sell(h.id) && me.build('abm', p)) me.log('missile defense beside ' + c.key); }
          else if (p && me.build('abm', p) || beside('abm', c, 128)) me.log('missile defense beside ' + c.key);
          else if (!blocked()) {
            const v = (m['mk' + i] || 0) < 5 && me.blds(b => b.cat === 'spawner' && b.group === 'foot' && !b.special && b.ready && !b.busy && Math.hypot(b.x - c.x, b.y - c.y) < 150).sort((p, q) => Math.hypot(p.x - c.x, p.y - c.y) - Math.hypot(q.x - c.x, q.y - c.y))[0];
            if (v && me.sell(v.id)) { m['mk' + i] = (m['mk' + i] || 0) + 1; me.log(v.key + ' makes way for a missile defense beside ' + c.key); }
            else { m['no' + i] = (m['no' + i] || 0) + 1; me.log('no room for a missile defense beside ' + c.key); }
          }
        }
      }
      // our own strike building: a missile silo (18,000) out of what is left once Age 5 is paid and the change-over lies in the bank, the plasma cannon (32,500) in Age 5. Two minutes to build, the first salvo a whole reload later
      if (n >= 4 && win && m.turned && !me.hot && !hold && t > (m.stT || 0)) {
        m.stT = t + 2; const st = me.blds(b => b.strike)[0], key = n > 4 ? 'plasmacannon' : 'icbmsilo', c = me.cost(key);
        if (st) { if (st.age < n && st.refit != null && st.ready && !st.busy && me.mat >= st.refit && me.refit(st.id)) me.log(st.key + ' to the new Age (' + Math.round(st.refit) + ')'); }
        else if (me.mat - (m.chest || 0) >= c && (m.stN || 0) < 4) { if (me.build(key)) me.log(key); else if (!blocked()) { m.stN = (m.stN || 0) + 1; m.stT = t + 15; } }
      }
      // ---- 4. the coastal batteries: front row of the base (x 964), armor-piercing by themselves. They take no unit slot and stop the tanks that naval shells do not
      const reach = (964 + REACH[n] * RK * (1 + (me.docs('bastion') && me.docs('bastion').picks.includes(2) ? 0.12 : 0) + (me.docs('bastion') && me.docs('bastion').picks.includes(10) ? 0.16 : 0))) / wide, did = F.byMe.artyB || 0, cost = n > 1 ? me.cost(ART[n]) : 1e9;
      const idleB = N.length >= 4 && t - (m.bT || t) > 60 && did < N.length * cost * 0.12; // a minute without work: out of reach
      const wantB = n < 3 || m.fr > reach + (n === 3 ? 0.005 : 0.03) ? 0 : idleB ? N.length : n === 3 ? (win ? 10 : 4) : n === 4 ? (win ? danger ? 20 : 16 : danger ? 10 : 7) : (danger ? 22 : 18) + (me.mat > 25000 ? 6 : 0);
      if (n >= 3 && m.turned && !me.hot && !hold && N.length < wantB && t > (m.bX || 0)) {
        let q = 0, no = false; while (q < 3 && N.length + q < wantB && me.mat >= cost) { let ok = false; for (const x of [964, 876, 788]) { for (let k = 0; k < 17 && !ok; k++) { const y = 368 + 40 * (k & 1 ? (k + 1) / 2 : -k / 2); ok = me.build(ART[n], { x, y }); if (!ok && blocked()) { no = true; break; } } if (ok || no) break; } if (ok) q++; else { if (!no) { m.bX = t + 12; const v = me.blds(b => b.x > 740 && b.ready && !b.busy && !b.sea && (b.cat === 'defense' && !b.arty && !b.abm && !b.veil && b.age < n && !(b.aa && (K0.air || 0) > 6000) || b.cat === 'spawner' && b.group === 'foot' && b.age < n)).sort((p, r) => p.age - r.age || p.paid - r.paid)[0]; if (v && me.sell(v.id)) m.bX = t + 1; } break; } }
        if (q) { if (!m.bT) m.bT = t; if (!m.bL || N.length + q >= m.bL + 4) { m.bL = N.length + q; me.log('batteries ' + (N.length + q) + '/' + wantB + ', front ' + me.front + ', reach ' + reach.toFixed(2) + ', they destroyed ' + Math.round(did / 1000) + 'k in a minute'); } }
        else if (!no && me.mat < cost && N.length < (n === 3 ? 4 : 7)) hold = me.mat;
      }
      if (n >= 3 && N.length >= 3 && m.turned && !me.hot && !hold && t > (m.dT || 0)) { m.dT = t + 3; const c = school(n < 4 || !win ? [['bastion', 2]].concat(win ? [['bastion', 1], ['bastion', 3], ['bastion', 14]] : []) : [['bastion', 2], ['bastion', 10], ['bastion', 1], ['bastion', 3], ['bastion', 14]]); if (c && me.mat < c) hold = me.mat; }
      // ---- 5. the price of turning everything over is put aside while the last seconds of the research run
      if (n >= 2 && n < 5 && me.researching && !me.hot) {
        const sum = (l, g) => l.reduce((s, b) => s + g * lvW(b.level), 0), need = 0.85 * (sum(guns, [0, 180, 940, 1500, 3000][n]) + (n > 2 ? sum(halls, [0, 70, 350, 1200, 2800][n]) + sum(N, [0, 150, 200, 950, 1600][n]) : 0)), now = need - me.income * Math.max(0, left - 2) * 0.65;
        m.chest = Math.max(0, now); if (now > 0) hold = Math.max(hold, Math.min(me.mat, now));
      } else m.chest = 0;
      // ---- 6. tank halls: the wall in front of the batteries. While the next Age is on its way (they are turned over with it), at once when his tanks are many and the line gives way
      const wantT = (danger ? [0, 0, 4, 7, 12, 16] : [0, 0, 4, 5, 8, 12])[n], thin = n === 4 && !win && danger && m.fr < 0.43 ? 8 : n === 3 && !win && danger && m.fr < 0.4 ? 5 : 0;
      const tankStep = () => { if (n >= 2 && m.turned && !me.hot && halls.length < (win ? wantT : thin) && (left > 12 || !me.researching) && t > (m.hT || 0)) { const c = me.cost(TANK[n]); if (free() >= c) { if (me.build(TANK[n])) { m.hN = (m.hN || 0) + 1; if (m.hN % 4 === 1) me.log(TANK[n] + ' ' + (halls.length + 1) + '/' + wantT + ', his tanks ' + Math.round(mob / 1000) + 'k'); } m.hT = t + 2; } else if (thin && !hold) hold = me.mat; } };
      if (n < 5) tankStep(); // (Age 5: the yards first)
      // ---- 7. anti-tank foot halls while they are cheap (Age 3), gunship aircraft in Ages 4 and 5
      if (n >= 3 && m.turned && !me.hot && t > (m.atT || 0)) {
        const at = me.blds(b => AT.includes(b.unit)).length, sky = me.blds(b => FLY.includes(b.key)).length;
        const key = n === 3 && at < (danger ? 4 : 2) ? (me.offers(d => d.cat === 'spawner' && AT.includes(d.unit))[0] || {}).key : n >= 4 && win && !m.noAir && sky < (n === 4 ? (danger ? 3 : 1) : danger ? 6 : 3) ? FLY[n - 4] : null;
        if (key) { const c = me.cost(key); if (free() >= c) { me.build(key); m.atT = t + 3; } }
      }
      // ---- 8. the yards, at the quay nearest the front: ships are slow, 260 closer is 40 seconds sooner under fire
      if (!me.hot && m.turned && !(hold && !win)) {
        // submarines for the yards of his that fight at sea (his ships out of sight still sink ours)
        const his = me.foe.blds.filter(b => b.cat === 'spawner' && (WAR[b.unit] || SUB[b.unit] || AID[b.unit])).length;
        let sub = n === 1 ? 0 : Math.max(1, Math.min(n < 4 ? 2 : 3, his));
        if (sub !== m.sub) { m.sub = sub; me.log('submarine yards wanted ' + sub + ' (his yards ' + his + ', ships lost in a minute ' + (F.lostKinds.ship || 0) + ')'); }
        const want = [['gun', n === 1 ? (me.researching ? 3 : t > 165 ? 1 : 0) : [0, 0, 4, 5, 5, 8][n]], ['sub', Math.min(sub, 1)], ['aid', n < 2 ? 0 : 1], ['gun', [0, 0, 5, win ? 7 : 5, win ? danger ? 6 : 7 : 5, 10][n]], ['sub', sub]];
        const next = t < (m.noT || 0) ? null : want.find(([k, c]) => me.count(b => T[k](b)) < c);
        if (!next) m.bank = 0;
        else {
          const key = me.offers(d => T[next[0]](d))[0];
          if (!key) m.bank = 0;
          else {
            m.bank = Math.min(me.mat, key.cost * 1.1, (m.bank || 0) + me.income * dt * [0, 0.25, 0.3, 0.2, 0.15, 0.35][n]);
            if (m.bank >= key.cost && me.mat >= key.cost || me.mat - Math.max(m.sv || 0, hold) > key.cost * 2) {
              let ok = false, why = '';
              for (let x = 964; x >= 440 && !ok; x -= 44) for (let y = 700; y <= 790; y += 3) { ok = me.build(key.key, { x, y }); why = me.why || ''; if (ok || !/touch the water/.test(why)) break; }
              if (!ok) { ok = me.build(key.key); why = me.why || ''; } // the front quays are taken: anywhere on the shore, or behind the base
              if (ok) m.bank = 0; else if (!/supply|Material/i.test(why)) { m.noT = t + 60; m.bank = 0; me.log('no quay for a ' + key.key + ': ' + why); }
            }
            hold += Math.min(m.bank, Math.max(0, me.mat - hold));
          }
        }
      }
      if (n === 5) tankStep();
      // levels for the gun yards while the next Age is on its way (monitors of level 4 come twice as fast; what they cost at the next refit is in the reserve of 5)
      if (n >= 3 && n < 5 && me.researching && m.turned && !me.hot && !hold && left > 18 && t > (m.lvT || 0) && me.mat > 4000) { m.lvT = t + 3; let k = 0, r = me.mat - 2000; for (const b of guns.filter(b => b.ready && !b.busy && b.age === n && b.up != null && b.level < n).sort((p, q) => p.level - q.level || p.up - q.up)) { if (k >= 3 || b.up > r) break; if (me.upgrade(b.id)) { k++; r -= b.up; } } }
      // ---- 9. the next Age before anything else while the line holds: nine tenths of all that comes in goes there, Expert lives on the rest
      if (n >= 2 && n < 5 && !me.researching && m.turned) {
        const c = me.ageCost();
        if (safe) {
          m.sv = Math.min(me.mat, c, (m.sv || 0) + me.income * dt * [0, 0, 0.7, 0.88, 0.9][n]);
          if (me.mat >= c && me.ageUp()) { me.log('Age ' + (n + 1) + ' ordered: income ' + Math.round(me.income) + ', front ' + me.front + ', batteries ' + N.length + ' (' + Math.round(did / 1000) + 'k a minute), tank halls ' + halls.length); m.sv = 0; }
          else hold = Math.min(me.mat, Math.max(hold, m.sv));
          m.unsafe = 0;
        } else if (!m.unsafe) { m.unsafe = 1; me.log('line not safe (front ' + me.front + ', ratio ' + F.ratio + '): the army before the next Age'); }
      }
      // ---- 10. while the next Age is on its way (and in the last one): range, damage, fleet doctrines, the champion, the strike building, loadouts
      if (n >= 3 && win && m.turned && !me.hot && !hold) {
        const c = school(n === 3 ? [['navy', 1], ['navy', 9], ['armory', 7], ['armory', 8], ['armory', 3]] : n === 4 ? [['armory', 8], ['armory', 2], ['armory', 9], ['navy', 13], ['navy', 5], ['drill', 11]] : [['navy', 14], ['armory', 4], ['armory', 2], ['armory', 9], ['armory', 12], ['navy', 13], ['navy', 5], ['navy', 3], ['navy', 2]]);
        if (c && me.mat < c && me.mat > c * 0.4) hold = me.mat;
        if (n === 4 && me.mat > 8000 && t > (m.chT || 0) && !me.heroes().some(h => h.kind === 'champion') && !me.training().includes('champion')) { m.chT = t + 30; me.hero('champion'); }
      }
      // loadouts: a ship's hit chance goes by thirds of its gun's own reach, so the reach loadout (a fifth of the ship's price) is aim as well; elite crews for monitors and tanks when there is Material
      if (n >= 3 && t > (m.kitT || 0)) {
        m.kitT = t + 6; const fr = me.mat - Math.max(m.sv || 0, hold), g = n < 5 && !me.researching && fr < 6000 ? 0 : fr > 4000 ? (n < 5 ? 1 : 2) : fr < 1200 ? 0 : m.kit || 0, rich = win && n >= 4 && fr > (m.rich ? 2000 : 6000);
        if (g !== (m.kit || 0) || rich !== !!m.rich) { m.kit = g; m.rich = rich; if (t > (m.kitL || 0)) { m.kitL = t + 40; me.log('loadouts: gun ships ' + ['none', 'reach', 'elite'][g] + (rich ? ', elite for tanks, submarines and gunships too' : '')); } }
        for (const b of me.blds(b => b.cat === 'spawner' && b.ready && b.age === n && (GUN[b.unit] || SUB[b.unit] || b.group === 'mob' || FLY.includes(b.key)))) { const w = GUN[b.unit] ? g : rich ? me.kits(b.id).length : 0; if (b.kit !== w) me.kit(b.id, w); }
      }
      // riches of the last Age: levels for the gun yards, the batteries and the tank halls
      if (n === 5 && m.turned && !me.hot && t > (m.riT || 0) && me.mat > 24000) { m.riT = t + 4; let k = 0, left = me.mat - 14000; for (const b of guns.concat(N, halls).filter(b => b.ready && !b.busy && b.age === n && b.up != null).sort((p, q) => p.level - q.level || (GUN[q.unit] || 0) - (GUN[p.unit] || 0))) { if (k >= 5 || b.up > left) break; if (me.upgrade(b.id)) { k++; left -= b.up; } } }
      if (hold > 0) me.save(Math.min(hold, me.mat));
      if (n === 3 && !m.last3) { m.last3 = 1; me.tune({ worth: { 'level:foot': 0.2 } }); }
      if (n === 5 && !m.last5) { m.last5 = 1; me.tune({ worth: { 'level:ship': 1.6, 'level:mob': 1.5, 'level:foot': 0.3 } }); }
      // ---- 11. the strike building's mark: his war council and the schools beside it, or the richest quarter, those without missile defense first
      if (n >= 4 && t >= (m.aimT || 0)) {
        m.aimT = t + 10; const st = me.blds(b => b.cat === 'strike' && b.ready)[0];
        if (st) {
          const B = me.foe.blds.map(b => ({ x: b.x, y: b.y, abm: b.abm || b.veil, v: b.cat === 'hq' ? 6000 : COUNCIL.test(b.key || '') ? 9000 : (b.key ? me.cost(b.key) : 300) * (KV[b.cat] || 0.5) * (1 + 0.3 * ((b.level || 1) - 1)) })), abm = B.filter(b => b.abm); let best = null;
          for (const c of B) { let v = 0; for (const o of B) if (Math.hypot(o.x - c.x, o.y - c.y) < 90) v += o.v; v *= Math.pow(0.45, abm.filter(b => Math.hypot(b.x - c.x, b.y - c.y) < 155).length); if (!best || v > best.v) best = { x: c.x, y: c.y, v }; }
          if (best && (m.mark !== st.id + ':' + best.x + ',' + best.y) && me.aim(st.id, { x: best.x, y: best.y })) m.mark = st.id + ':' + best.x + ',' + best.y;
        }
      }
      // ---- 12. the army is full: the oldest halls take the free places first, so cheap soldiers' halls make way for ships and tanks
      if (n >= 3 && full && !me.hot && m.turned && me.front > 0.34 && halls.length >= [0, 0, 0, 4, 5, 5][n] && t > (m.soldT || 0)) {
        const l = me.blds(b => b.cat === 'spawner' && b.group === 'foot' && !AT.includes(b.unit) && !b.special && b.ready && !b.busy), keep = [0, 0, 0, 6, 2, 0][n];
        if (l.length > keep) { const b = l.sort((p, q) => p.age - q.age || p.prod - q.prod)[0]; if (me.sell(b.id)) { m.soldT = t + (n === 3 ? 9 : 6); m.sold = (m.sold || 0) + 1; if (m.sold % 4 === 1) me.log('army full: ' + b.key + ' sold, its places go to ships and tanks (' + m.sold + ')'); } }
        // aircraft that lose more than they destroy: bombers go at once, gunships only when it is plain
        const a = me.blds(b => b.group === 'air' && b.ready && !b.busy).sort((p, q) => FLY.includes(p.key) - FLY.includes(q.key))[0], la = F.lostKinds.air || 0, da = F.byMe.air || 0;
        if (a && la > (FLY.includes(a.key) ? 20000 : 3000) && la > (FLY.includes(a.key) ? 2.5 : 1.5) * da && me.sell(a.id)) { if (FLY.includes(a.key) && !m.noAir) { m.noAir = 1; me.tune({ mix: { air: 0 } }); me.log('gunships lose more than they destroy: no more of them'); } }
      }
      // ---- 13. his tanks shrug off naval shells: anti-tank foot and tanks instead of blades and rifles
      if (t < (m.next || 0)) return; m.next = t + 10;
      if (n >= 3) {
        const g = (K0.foot || 0) + mob + (K0.guns || 0) + 1, r = mob / g, tanks = m.tanks ? r > 0.3 : r > 0.4;
        if (tanks !== m.tanks && t > (m.tk || 0)) { m.tanks = tanks; m.tk = t + 60; me.tune({ like: likeAT(tanks), mix: { [n]: n < 4 ? tanks ? { foot: 0.4, mob: 0.6 } : { foot: 0.6, mob: 0.4 } : tanks ? { foot: 0.12, mob: 0.75, air: m.noAir ? 0 : 0.13 } : { foot: 0.25, mob: 0.65, air: m.noAir ? 0 : 0.1 } } }); me.log(tanks ? 'mostly armor: anti-tank foot, tanks and gunships' : 'mostly soldiers: the usual mix'); }
      }
      if (n >= 3 && F.lost > 2000 && t > (m.nl || 0)) { m.nl = t + 50; const top = o => Object.entries(o).sort((x, y) => y[1] - x[1]).slice(0, 4).map(([k, v]) => k + ' ' + Math.round(v / 1000)).join(' '), A = me.army; me.log('front ' + me.front + ', ships ' + Math.round(100 * (A.ship || 0) / (A.total + 1)) + '% tanks ' + Math.round(100 * (A.mob || 0) / (A.total + 1)) + '% of ' + Math.round(A.total / 1000) + 'k, batteries ' + N.length + ' | by us: ' + top(F.byMe) + ' | by them: ' + top(F.byFoe)); }
    }
  };
} };
}
};
// The simulation's exact functions under Math's names: the same in every browser, to the last bit
function exactMath(S) {
  const M = {}; for (const k of ['abs', 'min', 'max', 'floor', 'ceil', 'round', 'trunc', 'sign', 'sqrt', 'PI', 'E']) M[k] = Math[k];
  M.hypot = S.hyp; M.sin = S.dsin; M.cos = S.dcos; M.atan2 = S.datan2;
  M.pow = (b, e) => { const n = Math.floor(e); let r = S.ipow(b, n), f = e - n, q = b; for (let i = 0; i < 40 && f > 0; i++) { q = Math.sqrt(q); f *= 2; if (f >= 1) { r *= q; f -= 1; } } return r; }; // (a broken power: one square root a binary place)
  return M;
}
const api = { source: String(lanefrontPlans), load(S) { const M = exactMath(S), o = {}; for (const d in PLANS) { const m = { exports: null }; PLANS[d](m, M); o[d] = m.exports; } return o; } };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LanefrontPlans = api;
})(typeof window !== 'undefined' ? window : globalThis);
