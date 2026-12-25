/* Lanefront: the four races (GEP 2026-12-18: "create 3 more races, for a total of 4 ... Orc race, more focused on going melee,
   more resistant to damage (careful not to make them immortal through armor, we can use larger health pools and life
   regeneration as well), Elf race, more focused on agility, magic and fast attacks, Dwarf race, more focused on economy,
   industry, trade and range attacks like artillery, Humanity will stay an all around race ... add at least 1 building to all
   races that spawns melee units", then "Are you ready to implement the new races into the game? If yes do so").

   GAME DATA, read by sim.js at load (in Node: require('./races.js'); in the browser: this script before sim.js). No DOM, no
   state: the same tables in every browser, so online play stays in lockstep (sim.js folds this file into its FINGERPRINT).
   The design and the bench results are in the Claude Doc "Four races: Humanity, Orcs, Elves, Dwarves" and design/races/.

   Every race climbs the same five Ages and shares the combat rules, defenses, walls, mines, support, economy, strikes, faith
   and intel posts. What is its own: the units and the buildings that send them (every role in every Age, with gaps and
   extras per race), its HQ recruit and two commanders per Age, and the race traits:
     Humanity  Steady taxes: +10% income. Adaptable: perks 20% cheaper at the HQ's perk market, support doctrines 15%
               cheaper. Levy: HQ recruits 15% over the spawner price instead of 30%. Three new melee buildings (Trench
               raider, Breacher, Glaive templar).
     Orcs      Thick hide: soldiers, riders and living beasts +30% health. Second wind: 2% health per second, all the
               time, in a fight too. Blood price: melee blows heal the striker by 10% of the damage. Bloodrush: Orc
               melee runs 40% faster over the last 100 before it strikes. Spoils: kills pay 10% more of the victim's cost. Armor never above
               Humanity's. Defenses and walls 15% less health and 10% cheaper. Units 5-17% dearer, more where nonstop
               healing tipped the fights (WIND_COST, Cleaver brute, Scattergunner, Ironmaw), and trained slower to match
               (fairCycle).
     Elves     Slight (15% less health), Swift (12% faster), Quick hands (15% faster attacks), Light-footed (10% of aimed
               shots miss elf soldiers and riders; blasts, splash, spells and blows always land), Long bows. Living
               groves: Material buildings start at 85% and grow to 125% over 5 minutes. Defenses fire 15% faster.
     Dwarves   Short legs (ground units 15% slower), Stout (8% less damage taken), Gunwrights (artillery and defenses reach
               15% further), Deep mines (+5% income, 1 more Material building), Master builders (build 30% faster,
               upgrades 10% cheaper), defenses and walls +15% health, the Trade hall. Units 10-20% dearer,
               and trained slower to match (fairCycle).
   From World War on every melee unit of every race sprints the last 120 before contact at 1.6x speed.
   Fighting for their home (GEP 2026-12-21, against snowballing; `home` below, the rule in sim.js homeTick): in the quarter of
   the field next to its own base, and in the base, a unit gets its race's buff: Humanity +25% damage, Orcs +25% health, Elves
   +25% attack speed, Dwarves +50% armor (toughness: 20% less damage taken, less on top of other armor, never immune).

   Three kinds of entries:
     RAW       units written like sim.js UNITS (raw numbers, before the load-time scaling: health and damage x3, cooldowns
               x2, speed x0.6): the Age 1 rosters and the Techgothic walkers. Race traits are already in their numbers.
     SPECS     units written as CHANGES to the Humanity unit they mirror (`from`), applied after the scaling (derive):
                 hp, armor, speed, cost   multiply the `from` unit's value (cost: Elves and Orcs default 1.05)
                 w: [ {..}, null ]        one entry per weapon of `from`: dmg, pen, cd multiply, rangeK multiplies the
                                          range, any other field is set; null drops it; `base: [unit, i]` adds a weapon
                 any other field          set on the unit (name, cls, living, brawl, sprint, abil, blurb...)
               derive() then adds the race traits (above).
     BUILDINGS the race's spawners and scout posts, written as [key, name, unit, like, next(, cost)]: `like` is the
               Humanity building in the same role (cost, draw, category, specialist kind, keep and info come from it).
   Every race unit and building carries race and base (the Humanity unit or building in the same role): the views draw a
   race unit from its base until it has a model of its own. */
(function lanefrontRaces(root) {
'use strict';

const SW = { rate: 0.02 };   // Orc Second wind: 2% of max health per second, all the time, in a fight too (GEP 2026-12-21: no more 3 s wait)
// Healing that never stops made orc soldiers, riders and beasts of these Ages win most even fights (race-bench, 2026-12-21;
// GEP chose dearer orcs over slower healing), so they cost this much more on top of their own price. Raw units carry it in
// their numbers: Cleaver brute 88 -> 96, Ironmaw 2800 -> 3200; the Scattergunner also costs 1.13 (was 1.05).
const WIND_COST = { 2: 1.03, 3: 1.05 };
const RUSH = { r: 100, k: 1.4 };        // Orc Bloodrush (Ages 1-2): 1.4x speed for the last 100 before it reaches its target
const SPRINT = { r: 120, k: 1.6 };      // every melee unit from World War on

const RACES = {
  human: { name: 'Humanity', adj: 'Human', income: 0.1, perkK: 0.8, docK: 0.85, musterK: 1.15, home: { dmg: 0.25 },
    eras: ['', 'Medieval', 'Gunpowder', 'World War', 'Modern', 'Techgothic'], hq: null,
    traits: ['Steady taxes: +10% income', 'Adaptable: perks 20% cheaper, doctrines 15% cheaper', 'Levy: HQ recruits cost 15% over the spawner price instead of 30%', 'Fighting for their home: +25% damage near their own base'] },
  orc: { name: 'Orcs', adj: 'Orc', bounty: 0.1, defHp: -0.15, defCost: 0.9, musterK: 1.3, home: { hp: 0.25 },
    eras: ['', 'Warband', 'Blackpowder horde', 'Furnace', 'Steelhide', 'Bloodforge'], hq: ['', 'War camp', 'Powder camp', 'Furnace camp', 'Steelhide hold', 'Bloodforge throne'],
    traits: ['Thick hide: soldiers, riders and beasts +30% health', 'Second wind: heal 2% per second, even in a fight', 'Blood price: melee blows heal 10% of the damage',
      'Bloodrush: melee runs 40% faster over the last stretch', 'Spoils: kills pay 10% more', 'Defenses and walls: 15% less health, 10% cheaper', 'Fighting for their home: +25% health near their own base'] },
  elf: { name: 'Elves', adj: 'Elf', defRof: 0.15, musterK: 1.3, grove: { from: 0.85, to: 1.25, secs: 300 }, home: { rof: 0.25 },
    eras: ['', 'Greenwood', 'Moonsilver', 'Aether', 'Lumen', 'Starweave'], hq: ['', 'Heart-tree', 'Moon-tree', 'Aether-tree', 'Lumen-tree', 'Star-tree'],
    traits: ['Swift: 12% faster', 'Quick hands: 15% faster attacks', 'Light-footed: 10% of aimed shots miss soldiers and riders', 'Slight: 15% less health',
      'Living groves: Material buildings grow from 85% to 125% over 5 minutes', 'Defenses fire 15% faster', 'Fighting for their home: +25% attack speed near their own base'] },
  dwarf: { name: 'Dwarves', adj: 'Dwarf', income: 0.05, incomeCap: 1, build: 0.3, upCost: 0.1, defRange: 0.15, defHp: 0.15, musterK: 1.3, home: { armor: 0.5 },
    eras: ['', 'Stonehold', 'Blackpowder hold', 'Steam', 'Deepcore', 'Coreforge'], hq: ['', 'Hold gate', 'Powder gate', 'Steam gate', 'Deepcore gate', 'Coreforge gate'],
    traits: ['Deep mines: +5% income, 1 more Material building', 'Master builders: build 30% faster, upgrades 10% cheaper', 'Gunwrights: artillery and defenses reach 15% further',
      'Stout: units take 8% less damage', 'Short legs: ground units 15% slower', 'Defenses and walls +15% health', 'Trade hall: caravans pay Material every second', 'Fighting for their home: +50% armor near their own base (20% less damage)'] }
};
const RACE_KEYS = ['human', 'orc', 'elf', 'dwarf'];

// ======================================================================== Age 1 and the walkers (raw numbers)
const RAW = {
  // ================= ORCS: Warband =================
  // +30% health, at 5-17% over the Humanity price. Armor never above the Humanity unit's (heavy units 20% lower), so every
  // weapon that hurts a human soldier hurts an orc one. Ranged reach is shorter; melee blows feed the striker.
  orc_hookspear: { name: 'Hookspear', race: 'orc', base: 'spearman', age: 1, cls: 'inf', hp: 68, armor: 1, speed: 32, r: 5, cost: 60, cycle: 6.5, look: 'orc_spear',
    secondWind: SW, sprint: RUSH, leech: 0.1,
    weapons: [{ name: 'Hooked spear', type: 'blade', dmg: 9, pen: 6, range: 15, cd: 1.2, melee: true, brace: 3 }],
    blurb: 'A long spear with a hook behind the blade that drags riders out of the saddle: x3 against cavalry. Thick-skinned, and its wounds close even as it fights.' },
  orc_cleaver: { name: 'Cleaver brute', race: 'orc', base: 'swordsman', age: 1, cls: 'hinf', hp: 130, armor: 2, speed: 28, r: 6, cost: 96, cycle: 8.5, look: 'orc_cleaver',
    secondWind: SW, sprint: RUSH, leech: 0.1,
    weapons: [{ name: 'Iron cleaver', type: 'blade', dmg: 14, pen: 7, range: 13, cd: 1.1, melee: true }],
    blurb: 'A huge orc in scraps of mail with a butcher\'s iron cleaver that splits mail and plate. Less armor than a swordsman, far more to cut through.' },
  orc_howler: { name: 'Howler', race: 'orc', base: 'swordsman', age: 1, cls: 'inf', hp: 85, armor: 0, speed: 36, r: 5, cost: 57, cycle: 6.5, look: 'orc_howler',
    secondWind: SW, sprint: RUSH, leech: 0.1, rage: 0.3,
    weapons: [{ name: 'Twin axes', type: 'blade', dmg: 8, pen: 5, range: 13, cd: 0.8, melee: true }],
    blurb: 'Painted, half-naked and screaming: the fastest orc on foot. Hacks with two axes, and hits 30% harder once it is badly hurt. Arrows cut it down on the way in.' },
  orc_javelin: { name: 'Javelineer', race: 'orc', base: 'archer', age: 1, cls: 'inf', hp: 52, armor: 0, speed: 32, r: 5, cost: 66, cycle: 7.5, look: 'orc_javelin',
    secondWind: SW,
    weapons: [{ name: 'Iron javelins', type: 'pierce', dmg: 18, pen: 4, range: 95, cd: 2.0, proj: 'arrow' }],
    blurb: 'Throws heavy iron javelins that hit harder than arrows, but only reach 95: longbows shoot first.' },
  orc_tuskback: { name: 'Tuskback rider', race: 'orc', base: 'knight', age: 1, cls: 'cav', hp: 247, armor: 4, speed: 62, r: 8, cost: 155, cycle: 13, look: 'orc_boar',
    secondWind: SW, sprint: RUSH, leech: 0.1,
    weapons: [{ name: 'Tusks and cleaver', type: 'blade', dmg: 20, pen: 7, range: 16, cd: 1.4, melee: true, charge: 3 }],
    blurb: 'An orc on a giant war-boar. The first blow is a x3 charge, and the boar keeps goring. Hunts archers; spears stop it.' },
  orc_wolf: { name: 'Wolf runner', race: 'orc', base: 'scout', age: 1, cls: 'cav', hp: 105, armor: 0, speed: 76, r: 7, cost: 40, cycle: 25, look: 'orc_wolf', sight: 280, scout: true,
    secondWind: SW, weapons: [], blurb: 'A light rider on a great wolf that runs ahead to reveal the enemy. Does not fight.' },
  orc_bonesetter: { name: 'Bone-setter', race: 'orc', base: 'priest', age: 1, cls: 'inf', hp: 75, armor: 1, speed: 27, r: 5, cost: 90, cycle: 12, look: 'orc_bonesetter', support: 'heal',
    secondWind: SW, abil: { heal: { amt: 45, cd: 2.5, range: 105, n: 1 } }, weapons: [],
    blurb: 'Snaps bones back into place and packs wounds with moss and salve: heals the most hurt orc nearby. Does not fight.' },
  orc_horn: { name: 'War-drummer', race: 'orc', base: 'drummer', age: 1, cls: 'inf', hp: 75, armor: 1, speed: 27, r: 5, cost: 55, cycle: 12, look: 'orc_horn', support: 'aura',
    secondWind: SW, abil: { buff: { r: 110, rof: 0.25 } }, weapons: [],
    blurb: 'Pounds a great war-drum with bone beaters: friendly units near it attack 25% faster. Does not fight.' },
  orc_bloodcaller: { name: 'Bloodcaller', race: 'orc', base: 'stormmage', age: 1, cls: 'inf', hp: 68, armor: 0, speed: 27, r: 5, cost: 115, cycle: 11, look: 'orc_bloodcaller',
    secondWind: SW,
    weapons: [{ name: 'Boil blood', type: 'energy', dmg: 30, pen: 10, range: 110, cd: 1.9, spell: 'bolt', sky: true, burn: true }],
    blurb: 'A scarred orc witch who makes one foe\'s blood boil at a time. The curse ignores cover and goes through mail and plate. Shorter reach than a storm mage.' },
  orc_chieftain: { name: 'Tusk chieftain', race: 'orc', base: 'marshal', age: 1, cls: 'cav', commander: 'aura', hp: 780, armor: 5, speed: 48, r: 9, cost: 750, look: 'orc_chieftain', scale: 1.25,
    secondWind: SW, sprint: RUSH, leech: 0.1, aura: { r: 150, dmg: 0.25, dr: 0.2, regen: 0.01 },
    weapons: [{ name: 'Great cleaver', type: 'blade', dmg: 24, pen: 8, range: 16, cd: 1.2, melee: true }],
    blurb: 'Rides a scarred giant boar under a banner of skulls: units near him deal +25% damage, take 20% less and heal 1%/s.' },
  orc_grimtusk: { name: 'Grimtusk', race: 'orc', base: 'champion', age: 1, cls: 'hinf', commander: 'champion', hp: 1300, armor: 5, speed: 26, r: 9, cost: 950, look: 'orc_grimtusk', scale: 1.75,
    secondWind: SW, sprint: RUSH, leech: 0.1,
    weapons: [{ name: 'Gutting cleaver', type: 'blade', dmg: 70, pen: 10, range: 18, cd: 1.4, melee: true, cleave: 20 }],
    blurb: 'The biggest orc of the warband, in a tusked iron helm. Each swing of his cleaver goes through a rank; he does not stay hurt for long.' },

  // ================= ELVES: Greenwood =================
  // 15% less health (10% on the Twinblade), 12% faster, 15% faster attacks, longer bows, and 10% of aimed shots miss them.
  elf_thornguard: { name: 'Thornguard', race: 'elf', base: 'spearman', age: 1, cls: 'inf', hp: 47, armor: 1, speed: 31, r: 5, cost: 55, cycle: 6.5, look: 'elf_glaive',
    evade: 0.1,
    weapons: [{ name: 'Leaf glaive', type: 'blade', dmg: 9, pen: 6, range: 16, cd: 1.04, melee: true, brace: 3 }],
    blurb: 'A long leaf-bladed glaive held low against the charge: x3 against cavalry. Light on its feet; arrows often miss it.' },
  elf_twinblade: { name: 'Twinblade', race: 'elf', base: 'swordsman', age: 1, cls: 'hinf', hp: 90, armor: 2, speed: 27, r: 5, cost: 75, cycle: 8, look: 'elf_twinblade',
    evade: 0.1,
    weapons: [{ name: 'Twin swords', type: 'blade', dmg: 12, pen: 6, range: 13, cd: 0.9, melee: true }],
    blurb: 'A duelist in leaf-mail with two curved swords: quicker blows than a swordsman, less to hit, and hard to shoot.' },
  elf_greenbow: { name: 'Greenbow', race: 'elf', base: 'archer', age: 1, cls: 'inf', hp: 34, armor: 0, speed: 34, r: 5, cost: 65, cycle: 7.5, look: 'elf_bow',
    evade: 0.1,
    weapons: [{ name: 'Greenwood longbow', type: 'pierce', dmg: 12, pen: 3, range: 150, cd: 1.22, proj: 'arrow' }],
    blurb: 'Shoots faster and further than any human archer (150 against 130), and is gone before riders arrive. Fragile.' },
  elf_bodkin: { name: 'Bodkin marksman', race: 'elf', base: 'crossbow', age: 1, cls: 'inf', hp: 38, armor: 1, speed: 31, r: 5, cost: 70, cycle: 8, look: 'elf_marksman',
    evade: 0.1,
    weapons: [{ name: 'Bodkin war-bow', type: 'pierce', dmg: 38, pen: 7, range: 135, cd: 1.9, proj: 'arrow' }],
    blurb: 'A heavy war-bow and needle-pointed bodkin arrows that go through mail and plate. Faster than a crossbow, a little weaker per shot.' },
  elf_elk: { name: 'Elk lancer', race: 'elf', base: 'knight', age: 1, cls: 'cav', hp: 170, armor: 4, speed: 65, r: 8, cost: 145, cycle: 13, look: 'elf_elk',
    evade: 0.1,
    weapons: [{ name: 'Elk lance', type: 'blade', dmg: 19, pen: 7, range: 18, cd: 1.2, melee: true, charge: 3 }],
    blurb: 'A lancer on a great elk: faster and lighter than a knight, x3 on the first blow. Spears stop it.' },
  elf_fleetfoot: { name: 'Fleetfoot', race: 'elf', base: 'scout', age: 1, cls: 'inf', hp: 48, armor: 0, speed: 72, r: 5, cost: 40, cycle: 25, look: 'elf_runner', sight: 290, scout: true,
    evade: 0.1, weapons: [], blurb: 'A runner who crosses woods as fast as open ground and reveals the enemy. Does not fight.' },
  elf_leafmender: { name: 'Leafmender', race: 'elf', base: 'priest', age: 1, cls: 'inf', hp: 43, armor: 0, speed: 29, r: 5, cost: 90, cycle: 12, look: 'elf_mender', support: 'heal',
    evade: 0.1, abil: { heal: { amt: 45, cd: 2.2, range: 115, n: 1 } }, weapons: [],
    blurb: 'Sings a wound closed with sap and spring water: heals the most hurt soldier nearby, a little faster than a priest. Does not fight.' },
  elf_herald: { name: 'Hunt herald', race: 'elf', base: 'drummer', age: 1, cls: 'inf', hp: 43, armor: 0, speed: 29, r: 5, cost: 50, cycle: 12, look: 'elf_herald', support: 'aura',
    evade: 0.1, abil: { buff: { r: 115, rof: 0.25 } }, weapons: [],
    blurb: 'Winds the horn of the hunt: friendly units near it attack 25% faster. Does not fight.' },
  elf_windcaller: { name: 'Wind-caller', race: 'elf', base: 'stormmage', age: 1, cls: 'inf', hp: 38, armor: 0, speed: 29, r: 5, cost: 110, cycle: 11, look: 'elf_windcaller',
    evade: 0.1,
    weapons: [{ name: 'Thunderbolt', type: 'energy', dmg: 30, pen: 10, range: 130, cd: 1.65, spell: 'bolt', sky: true, burn: true }],
    blurb: 'Calls lightning out of a clear sky, faster than a storm mage. Riders and archers make short work of it.' },
  elf_thornweaver: { name: 'Thorn-weaver', race: 'elf', base: 'stormmage', age: 1, cls: 'inf', hp: 38, armor: 0, speed: 29, r: 5, cost: 120, cycle: 11, look: 'elf_thornweaver',
    evade: 0.1,
    weapons: [{ name: 'Thorn darts', type: 'pierce', dmg: 9, pen: 4, range: 115, cd: 1.3, proj: 'arrow' },
              { name: 'Grasping roots', type: 'pierce', dmg: 8, pen: 6, range: 125, cd: 7, spell: 'root', radius: 40, root: 2 }],
    blurb: 'Roots burst out of the ground under a group of enemy soldiers: they cannot move for 2 s (they can still fight), right in front of your archers. Spits thorn darts in between.' },
  elf_huntmaster: { name: 'Huntmaster', race: 'elf', base: 'marshal', age: 1, cls: 'cav', commander: 'aura', hp: 440, armor: 5, speed: 54, r: 9, cost: 700, look: 'elf_huntmaster', scale: 1.2,
    evade: 0.1, aura: { r: 160, dmg: 0.25, dr: 0.2, regen: 0.01 },
    weapons: [{ name: 'Hunting bow', type: 'pierce', dmg: 14, pen: 6, range: 135, cd: 1.0, proj: 'arrow' }],
    blurb: 'Rides a white stag behind the line and shoots from the saddle: units near him deal +25% damage, take 20% less and heal 1%/s.' },
  elf_thornfather: { name: 'Thornfather', race: 'elf', base: 'champion', age: 1, cls: 'hinf', commander: 'champion', hp: 935, armor: 6, speed: 28, r: 10, cost: 900, look: 'elf_thornfather', scale: 1.9,
    weapons: [{ name: 'Thorn lash', type: 'blade', dmg: 52, pen: 10, range: 26, cd: 1.1, melee: true, cleave: 24 }],
    blurb: 'A giant of living briar woken by the elves. Its thorned arms lash a wide arc; fire and crossbows hurt it most.' },

  // ================= DWARVES: Stonehold =================
  // 15% slower, take 8% less damage (Stout), cost 10-20% more (master-crafted; Deep mines pay for it), and the only Age 1
  // artillery that walks with the army.
  dwf_shieldspear: { name: 'Shield-spear', race: 'dwarf', base: 'spearman', age: 1, cls: 'inf', hp: 62, armor: 2, speed: 24, r: 5, cost: 65, cycle: 7, look: 'dwf_spear',
    stout: 0.92,
    weapons: [{ name: 'Short spear', type: 'blade', dmg: 9, pen: 6, range: 14, cd: 1.2, melee: true, brace: 3 }],
    blurb: 'A wall of round shields with short spears behind them: x3 against cavalry. Slow, and hard to break.' },
  dwf_axeguard: { name: 'Axeguard', race: 'dwarf', base: 'swordsman', age: 1, cls: 'hinf', hp: 105, armor: 3, speed: 20, r: 5, cost: 86, cycle: 8.5, look: 'dwf_axe',
    stout: 0.92,
    weapons: [{ name: 'Bearded axe', type: 'blade', dmg: 14, pen: 6, range: 13, cd: 1.2, melee: true }],
    blurb: 'A dwarf in heavy mail with a bearded axe. Slow to arrive, slow to fall.' },
  dwf_arbalest: { name: 'Arbalester', race: 'dwarf', base: 'crossbow', age: 1, cls: 'inf', hp: 50, armor: 2, speed: 24, r: 5, cost: 86, cycle: 8.5, look: 'dwf_arbalest',
    stout: 0.92,
    weapons: [{ name: 'Steel arbalest', type: 'pierce', dmg: 44, pen: 8, range: 120, cd: 2.7, proj: 'bolt' }],
    blurb: 'A steel-bowed arbalest cranked with a windlass: heavier bolts than a crossbow, from further away.' },
  dwf_boltengine: { name: 'Bolt engine', race: 'dwarf', base: 'crossbow', age: 1, cls: 'inf', hp: 75, armor: 2, speed: 15, r: 8, cost: 155, cycle: 13, look: 'dwf_boltengine', sight: 180,
    stout: 0.92,
    weapons: [{ name: 'Great bolt', type: 'pierce', dmg: 66, pen: 10, range: 230, minRange: 45, cd: 4.2, proj: 'bolt' }],
    blurb: 'A wheeled ballista and its crew: one great bolt every few seconds from 230 away, enough to unhorse a knight. Slow to haul and helpless up close.' },
  dwf_ram: { name: 'Ram rider', race: 'dwarf', base: 'knight', age: 1, cls: 'cav', hp: 200, armor: 5, speed: 46, r: 8, cost: 162, cycle: 13, look: 'dwf_ram',
    stout: 0.92,
    weapons: [{ name: 'Horns and axe', type: 'blade', dmg: 20, pen: 7, range: 15, cd: 1.4, melee: true, charge: 3 }],
    blurb: 'A dwarf on a great mountain ram: slower than a knight, but the horns hit just as hard (x3 charge).' },
  dwf_crag: { name: 'Crag runner', race: 'dwarf', base: 'scout', age: 1, cls: 'cav', hp: 80, armor: 1, speed: 60, r: 7, cost: 40, cycle: 25, look: 'dwf_goat', sight: 300, scout: true,
    stout: 0.92, weapons: [], blurb: 'A scout on a sure-footed goat who climbs where riders cannot. Does not fight.' },
  dwf_alepriest: { name: 'Ale-priest', race: 'dwarf', base: 'priest', age: 1, cls: 'inf', hp: 55, armor: 1, speed: 23, r: 5, cost: 90, cycle: 12, look: 'dwf_alepriest', support: 'heal',
    stout: 0.92, abil: { heal: { amt: 50, cd: 2.6, range: 105, n: 1 } }, weapons: [],
    blurb: 'A priest of the hold\'s brewery with a keg of healing ale: mends the most hurt soldier nearby. Does not fight.' },
  dwf_anvil: { name: 'Anvil-singer', race: 'dwarf', base: 'drummer', age: 1, cls: 'inf', hp: 55, armor: 1, speed: 23, r: 5, cost: 55, cycle: 12, look: 'dwf_anvil', support: 'aura',
    stout: 0.92, abil: { buff: { r: 110, rof: 0.25 } }, weapons: [],
    blurb: 'Beats time on a small anvil and sings the hold\'s marching songs: friendly units near it attack 25% faster. Does not fight.' },
  dwf_runecarver: { name: 'Rune-carver', race: 'dwarf', base: 'stormmage', age: 1, cls: 'inf', hp: 50, armor: 1, speed: 23, r: 5, cost: 115, cycle: 11, look: 'dwf_runecarver',
    stout: 0.92,
    weapons: [{ name: 'Ember rune', type: 'energy', dmg: 34, pen: 10, range: 120, cd: 2.2, spell: 'bolt', sky: true, burn: true }],
    blurb: 'Carves a fire rune and wakes it under one foe at a time: the ground bursts into flame. Slower than a storm mage, but tougher.' },
  dwf_clanlord: { name: 'Clan-lord', race: 'dwarf', base: 'marshal', age: 1, cls: 'hinf', commander: 'aura', hp: 600, armor: 6, speed: 30, r: 9, cost: 720, look: 'dwf_clanlord', scale: 1.25,
    stout: 0.92, aura: { r: 150, dmg: 0.25, dr: 0.2, regen: 0.01 },
    weapons: [{ name: 'Rune hammer', type: 'blade', dmg: 22, pen: 8, range: 15, cd: 1.2, melee: true }],
    blurb: 'The hold\'s lord with the great horn of the clan: units near him deal +25% damage, take 20% less and heal 1%/s.' },
  dwf_guardian: { name: 'Stone guardian', race: 'dwarf', base: 'champion', age: 1, cls: 'hinf', commander: 'champion', hp: 1050, armor: 6, speed: 18, r: 10, cost: 990, look: 'dwf_guardian', scale: 1.8,
    stout: 0.92,
    weapons: [{ name: 'Stone fists', type: 'blade', dmg: 75, pen: 10, range: 18, cd: 1.6, melee: true, cleave: 22 }],
    blurb: 'A rune-woken statue from the hold\'s gate. Slow, heavy fists that sweep a rank away; crossbows and bolt engines chip it down.' },

  // ================= the walkers (Techgothic): each race's Sepulchre walker =================
  // One big unit that walks in shooting and stops to tear apart whatever reaches it (brawl), from a spawner priced like the
  // Sepulchre vault. They walk like the Sepulchre (look), so the 3D view draws them on its model until they have theirs.
  orc_ironmaw: { name: 'Ironmaw', race: 'orc', base: 'sepulchre', age: 5, cls: 'arm', living: true, hp: 14300, armor: 800, speed: 18, r: 16, cost: 3200, cycle: 26,
    look: 'sepulchre', brawl: true, secondWind: SW, sprint: RUSH, leech: 0.1,
    weapons: [{ name: 'Slag cannon', type: 'energy', dmg: 640, pen: 1250, range: 200, cd: 2.6, proj: 'beam', vsInf: 0.15, burn: true },
              { name: 'Gut-saws', type: 'pen', dmg: 2100, pen: 1500, range: 22, cd: 2.3, melee: true, cleave: 22 }],
    blurb: 'A warlord too old to die, sewn into an iron frame with saw-arms and a slag cannon. It runs the last stretch, feeds on what it tears apart and never stops healing; healers mend it too.' },
  elf_strider: { name: 'Star strider', race: 'elf', base: 'sepulchre', age: 5, cls: 'arm', hp: 10000, armor: 900, speed: 22, r: 15, cost: 2400, cycle: 26,
    look: 'sepulchre', brawl: true,
    weapons: [{ name: 'Starlight lance', type: 'energy', dmg: 600, pen: 1350, range: 290, cd: 2.25, proj: 'beam', vsInf: 0.15 },
              { name: 'Moon-scythes', type: 'pen', dmg: 1500, pen: 1500, range: 22, cd: 1.6, melee: true, cleave: 16 }],
    blurb: 'A tall walker of silverwood and starlight on long, quick legs. It outranges the other walkers and cuts fast with two scythes, but its plate is thinner.' },
  dwf_deepforge: { name: 'Deepforge walker', race: 'dwarf', base: 'sepulchre', age: 5, cls: 'arm', hp: 11500, armor: 1100, speed: 13, r: 17, cost: 2650, cycle: 26,
    look: 'sepulchre', brawl: true, stout: 0.92,
    weapons: [{ name: 'Core rail', type: 'energy', dmg: 760, pen: 1400, range: 280, cd: 2.8, proj: 'beam', vsInf: 0.15 },
              { name: 'Piston hammer', type: 'pen', dmg: 2300, pen: 1500, range: 20, cd: 2.8, melee: true, cleave: 24 }],
    blurb: 'A walking forge on four stubby legs, glowing at every seam. Slow, but its plate and its long rail cannon make it the hardest walker to bring down.' }
};

// ======================================================================== Ages 2-5 (changes to the Humanity unit)
// Short helpers for the common shapes.
const MEL = (name, o) => Object.assign({ name, type: 'blade', melee: true, range: 16, brace: 0, charge: 0 }, o); // a weapon turned into a melee blow
const SPECS = {
  // ======================= GUNPOWDER (Age 2) =======================
  // ---- Orcs: Blackpowder horde. Blunderbusses, bombs and beasts hauling bombards; no bomber, no marksman.
  orc_scattergunner: { name: 'Scattergunner', race: 'orc', from: 'musketeer', speed: 1.08, cost: 1.13, sprint: RUSH,
    w: [{ name: 'Blunderbuss', rangeK: 0.72, dmg: 1.0, splash: 8 }, MEL('Boarding cleaver', { dmg: 1.4, pen: 1.3 })],
    blurb: 'A short bell-mouthed blunderbuss that sprays a cone of shot into the front rank, then a cleaver. Reaches 75 to the musket\'s 105: it has to close in.' },
  orc_pikehook: { name: 'Pike-hook', race: 'orc', from: 'pikeman', sprint: RUSH, w: [{ name: 'Hooked pike' }],
    blurb: 'A long pike with a hook that drags riders down: x3 against cavalry. Thick-skinned; musket volleys still thin it out.' },
  orc_maulbrute: { name: 'Maul brute', race: 'orc', from: 'pikeman', cls: 'hinf', hp: 1.35, armor: 0.5, speed: 1.08, cost: 1.7, sprint: RUSH,
    w: [MEL('Iron maul', { dmg: 1.5, pen: 1.2, range: 14, cd: 1.0, cleave: 8 })],
    blurb: 'A huge orc with an iron-shod maul whose swings carry into the next man. Runs the last stretch; muskets must drop it before it arrives.' },
  orc_bombhowler: { name: 'Bomb-howler', race: 'orc', from: 'grenadier', speed: 1.15, cost: 1.15, sprint: RUSH, w: [{ name: 'Powder bombs', rangeK: 0.85, dmg: 0.95 }, MEL('Hatchet', { dmg: 1.3 })],
    blurb: 'Screams in under the muskets with a sack of powder bombs: shorter throw than a grenadier, bigger bangs. Breaks walls and packed ranks.' },
  orc_bombardboar: { name: 'Bombard boar', race: 'orc', from: 'fieldgun', speed: 1.2, w: [{ name: 'Boar bombard', rangeK: 0.85, dmg: 1.15 }, { name: 'Scrap canister' }],
    blurb: 'A war-boar hauling a short bronze bombard: hits iron and walls harder than a field gun but from closer in, and the boar keeps up with the warband.' },
  orc_goretusk: { name: 'Goretusk rider', race: 'orc', from: 'cuirassier', hp: 0.9, armor: 0.85, cost: 1.15, sprint: RUSH, w: [{ name: 'Tusks and cleaver' }, { name: 'Hand-cannon', rangeK: 0.85 }],
    blurb: 'A great boar in iron plates under an orc with a cleaver and a hand-cannon: x3 charge, and it keeps healing, even in a fight. Pikes stop it.' },
  orc_vulturerider: { name: 'Vulture rider', race: 'orc', from: 'skiff', living: true, w: [{ name: 'Swivel blunderbuss', dmg: 0.95 }],
    blurb: 'An orc on a giant war-vulture with a swivel blunderbuss: hunts balloons and airships. A living beast: it keeps healing, even in a fight.' },
  orc_crowcaller: { name: 'Crow-caller', race: 'orc', from: 'balloon', blurb: 'A crow-caller on a tethered hide balloon whose birds fly ahead and spot for the guns.' },
  orc_sawbones: { name: 'Sawbones', race: 'orc', from: 'surgeon', cost: 1.1, blurb: 'Saws, hot irons and grog: tends the two most hurt orcs nearby at once. Does not fight.' },
  orc_drumcrew: { name: 'Drum-crew', race: 'orc', from: 'colours', cost: 1.1, r: 8, blurb: 'Two orcs with a drum the size of a cart: friendly units near it attack faster and hit harder. Does not fight.' },
  orc_emberwitch: { name: 'Ember-witch', race: 'orc', from: 'galvanist', cost: 1.1, w: [{ name: 'Ember arc', rangeK: 0.95 }, { name: 'Boil blood', rangeK: 0.9 }],
    blurb: 'A witch with a brazier of powder-embers: fire jumps between two foes in a packed line, and she boils one foe\'s blood from afar.' },
  orc_powderchief: { name: 'Powder chieftain', race: 'orc', from: 'general', sprint: RUSH, w: [{ name: 'Great cleaver' }, { name: 'Hand-cannons', rangeK: 0.85 }],
    blurb: 'Rides a war-boar hung with powder kegs and skulls: units near him deal +25% damage, take 20% less and heal 1%/s.' },
  orc_howdah: { name: 'Howdah behemoth', race: 'orc', from: 'ironclad', living: true, armor: 0.8, brawl: true,
    w: [{ name: 'Howdah bombards', rangeK: 0.85 }, null, { base: ['ironclad', 0], name: 'Tusks', type: 'blade', melee: true, range: 24, dmg: 0.8, cd: 0.45, splash: 0 }],
    blurb: 'A war-mammoth under a fortress of planks and bombards. Its tusks gore whatever reaches it, and it never stops healing.' },
  // ---- Elves: Moonsilver. Magazine bows, air rifles and gliders; two mages.
  elf_repeater: { name: 'Repeater archer', race: 'elf', from: 'musketeer',
    w: [{ name: 'Repeating bow', proj: 'arrow', dmg: 0.5, pen: 1, cd: 0.4, rangeK: 1.05 }, MEL('Long knife', { range: 14 })],
    blurb: 'A magazine bow that looses an arrow a second: lighter hits than a musket but just as many, from a little further, and still through a cuirass.' },
  elf_glaiveguard: { name: 'Glaive guard', race: 'elf', from: 'pikeman', hp: 1.12, w: [{ name: 'Moon glaive', dmg: 1.12 }],
    blurb: 'Long moonsilver glaives held low against the charge: x3 against cavalry. Light on their feet; shots often miss them.' },
  elf_moonblade: { name: 'Moonblade', race: 'elf', from: 'pikeman', cls: 'hinf', hp: 1.4, speed: 1.12, cost: 1.3,
    w: [MEL('Moonblades', { range: 14, dmg: 1.2, pen: 1.2, cd: 0.75 })],
    blurb: 'A duelist in moonsilver scale with two curved blades: fast blows, and hard to shoot on the way in.' },
  elf_windrifle: { name: 'Wind-rifle', race: 'elf', from: 'sharpshooter', w: [{ name: 'Wind-rifle', rangeK: 1.1 }],
    blurb: 'An air rifle charged with a hand pump: no smoke, no flash, and it outranges every musket on the field.' },
  elf_ballista: { name: 'Sunshard ballista', race: 'elf', from: 'fieldgun', speed: 1.1, w: [{ name: 'Sunshard bolt', rangeK: 1.05 }, { name: 'Shard spray' }],
    blurb: 'A light ballista that fires a bolt tipped with a sunshard: cracks iron and walls from range. Faster to move than a gun.' },
  elf_moonelk: { name: 'Moon-elk lancer', race: 'elf', from: 'cuirassier', w: [{ name: 'Moon lance' }, { name: 'Saddle bow', proj: 'arrow', rangeK: 1.6 }],
    blurb: 'A lancer on a silver-coated elk with a saddle bow: x3 charge, and arrows on the way in. Pikes stop it.' },
  elf_swanship: { name: 'Swan-ship', race: 'elf', from: 'airship', blurb: 'A white swan-hulled skyship that passes over packed ranks, leaves two fire bombs behind it and turns for home to rearm. Gun skiffs and gliders hunt it.' },
  elf_glider: { name: 'Glider wing', race: 'elf', from: 'skiff', w: [{ name: 'Glider darts', dmg: 1.1 }],
    blurb: 'Elves on wide silk gliders with dart-throwers: the fastest hunters of balloons and airships.' },
  elf_owlcaller: { name: 'Owl-caller', race: 'elf', from: 'balloon', blurb: 'An owl-caller on a leaf-sailed balloon: her owls see far into the enemy lines at night and day.' },
  elf_springmender: { name: 'Spring-mender', race: 'elf', from: 'surgeon', blurb: 'Washes wounds with moon-blessed spring water: two of the wounded at a time. Does not fight.' },
  elf_moonherald: { name: 'Moon herald', race: 'elf', from: 'colours', blurb: 'Carries a moonsilver standard that shines over the line: friendly units near it attack faster and hit harder. Does not fight.' },
  elf_galecaller: { name: 'Gale-caller', race: 'elf', from: 'galvanist', blurb: 'Calls a crackling gale that jumps between two foes and a bolt from a clear sky.' },
  elf_briarwitch: { name: 'Briar-witch', race: 'elf', from: 'galvanist', cost: 1.12,
    w: [{ name: 'Thorn darts', type: 'pierce', spell: null, proj: 'arrow', burn: false, dmg: 0.6, pen: 0.4 },
        { name: 'Grasping roots', type: 'pierce', spell: 'root', sky: false, burn: false, dmg: 0.2, pen: 0.35, range: 125, cd: 2.7, radius: 42, root: 2 }],
    blurb: 'Roots burst out of the ground under a group of enemy soldiers: they cannot move for 2 s (they can still fight). Spits thorn darts in between.' },
  elf_moonregent: { name: 'Moon regent', race: 'elf', from: 'general', w: [MEL('Moon sabre'), { name: 'Moon bow', proj: 'arrow', rangeK: 2.2 }],
    blurb: 'Rides a white stag behind the line and shoots from the saddle: units near her deal +25% damage, take 20% less and heal 1%/s.' },
  elf_moonwood: { name: 'Moonwood giant', race: 'elf', from: 'ironclad', brawl: true,
    w: [{ name: 'Hurled boulders', rangeK: 0.9 }, null, { base: ['ironclad', 0], name: 'Root lash', type: 'blade', melee: true, range: 26, dmg: 0.7, cd: 0.4, splash: 0, cleave: 20 }],
    blurb: 'A giant of living moonwood: it hurls boulders at range and lashes whatever reaches it. Bark thick as iron plate: only cannon gets through.' },
  // ---- Dwarves: Blackpowder hold. Handguns and three gun buildings; slow, tough and dear.
  dwf_handgunner: { name: 'Handgunner', race: 'dwarf', from: 'musketeer', hp: 1.1, armor: 2, cost: 1.1, w: [{ name: 'Hold handgun', dmg: 1.15 }, MEL('Hand axe', { range: 14 })],
    blurb: 'A clan musket on a forked rest, fired from behind a steel breastplate: heavier balls and more armor than a musketeer, slower to march.' },
  dwf_halberd: { name: 'Halberd guard', race: 'dwarf', from: 'pikeman', hp: 1.1, armor: 1.5, cost: 1.15, w: [{ name: 'Halberd' }],
    blurb: 'A rank of halberds behind round shields: x3 against cavalry. Slow, and hard to shift.' },
  dwf_gateguard: { name: 'Gateguard', race: 'dwarf', from: 'pikeman', cls: 'hinf', hp: 1.5, armor: 2, speed: 0.95, cost: 1.55,
    w: [MEL('Gate axe', { range: 14, dmg: 1.4, pen: 1.3, cd: 1.0, cleave: 8 })],
    blurb: 'The hold\'s gate wardens in heavy plate with long axes: slow to arrive, slow to fall, and each swing reaches the next man.' },
  dwf_greatbombard: { name: 'Great bombard', race: 'dwarf', from: 'fieldgun', hp: 1.2, cost: 1.25, w: [{ name: 'Great bombard', dmg: 1.25, rangeK: 1.1 }, { name: 'Canister' }],
    blurb: 'A great bronze bombard on a sledge: the heaviest shot of the Age from the longest range. Slow to haul.' },
  dwf_volleygun: { name: 'Volley gun', race: 'dwarf', from: 'fieldgun', hp: 1.1, cost: 1.15,
    w: [{ name: 'Seven-barrel volley', type: 'pierce', proj: 'bullet', dmg: 0.2, pen: 0.25, cd: 0.15, range: 150 }, null],
    blurb: 'Seven barrels on a wheeled frame, fired in turn: a hail of balls that mows down infantry and riders. Cannot hurt iron.' },
  dwf_powdermortar: { name: 'Powder mortar', race: 'dwarf', from: 'fieldgun', cost: 1.35, sight: 150,
    w: [{ name: 'Mortar bombs', type: 'blast', dmg: 0.45, pen: 0.6, splash: 24, range: 200, minRange: 70, cd: 1.6 }, null],
    blurb: 'A squat bronze mortar that lobs bombs over walls and into packed ranks from far behind the line. Needs spotters; helpless up close.' },
  dwf_ramdragoon: { name: 'Ram dragoon', race: 'dwarf', from: 'cuirassier', hp: 1.1, cost: 1.15, w: [{ name: 'Ram horns and axe' }, { name: 'Dragoon pistols', dmg: 1.1 }],
    blurb: 'A dwarf in plate on a mountain ram with a brace of pistols: slower than a cuirassier, just as hard a charge.' },
  dwf_bombbarge: { name: 'Bomb barge', race: 'dwarf', from: 'airship', hp: 1.3, speed: 0.85, cost: 1.15, w: [{ name: 'Powder kegs', dmg: 1.1 }],
    blurb: 'A riveted gas-bag barge that rolls two powder kegs onto the enemy as it passes over, then goes home for more. Slow and tough.' },
  dwf_thunderkite: { name: 'Thunder-kite', race: 'dwarf', from: 'skiff', cost: 1.1, w: [{ name: 'Kite guns', dmg: 0.95 }],
    blurb: 'A clockwork kite with a gunner and two swivel guns: hunts balloons and airships.' },
  dwf_ironballoon: { name: 'Iron balloon', race: 'dwarf', from: 'balloon', hp: 1.3, blurb: 'A riveted observation balloon with a long brass telescope: spots far ahead for the guns.' },
  dwf_holdsurgeon: { name: 'Hold-surgeon', race: 'dwarf', from: 'surgeon', cost: 1.15, blurb: 'Stitches, splints and strong ale: tends two of the wounded at a time. Does not fight.' },
  dwf_powderchanter: { name: 'Powder-chanter', race: 'dwarf', from: 'colours', cost: 1.15, blurb: 'Sings the gunners\' chant beside the clan banner: friendly units near it attack faster and hit harder. Does not fight.' },
  dwf_powderrune: { name: 'Powder-rune carver', race: 'dwarf', from: 'galvanist', cost: 1.15, blurb: 'Wakes powder runes under the enemy: fire jumps between two foes, and a rune bursts under another.' },
  dwf_gunlord: { name: 'Gun-lord', race: 'dwarf', from: 'general', w: [MEL('Rune hammer'), { name: 'Long pistols', rangeK: 1.3 }],
    blurb: 'The hold\'s master of guns on a ram, under the clan banner: units near him deal +25% damage, take 20% less and heal 1%/s.' },
  dwf_borefort: { name: 'Bore-fortress', race: 'dwarf', from: 'ironclad', hp: 1.15, armor: 1.1, cost: 1.2, w: [{ name: 'Bore guns' }, { name: 'Volley guns' }],
    blurb: 'A steam fortress on iron wheels: heavier plate and guns than any ironclad, slower than all of them.' },

  // ======================= WORLD WAR (Age 3) =======================
  raider: { name: 'Trench raider', race: 'human', from: 'rifleman', hp: 1.15, speed: 1.2, cost: 1.1, sprint: SPRINT,
    w: [MEL('Club and trench knife', { dmg: 1.6, pen: 1.25, cd: 0.4 })],
    blurb: 'Club, trench knife, pistol and stick grenades. Fast and light: sprints the last stretch and clears trenches and gun crews up close.' },
  orc_trenchhowler: { name: 'Trench howler', race: 'orc', from: 'rifleman', speed: 1.1, sprint: SPRINT, w: [MEL('Trench cleaver', { dmg: 1.4, pen: 1.25, cd: 0.4 })],
    blurb: 'Orc line infantry that does not bother with rifles: a trench cleaver, a sprint and a thick hide.' },
  orc_hailgunner: { name: 'Hailgunner', race: 'orc', from: 'mg', w: [{ name: 'Scrap hailgun', rangeK: 0.85 }] },
  orc_chargespear: { name: 'Charge-spear', race: 'orc', from: 'bazooka', hp: 1.2, speed: 1.1, sprint: SPRINT, w: [{ name: 'Shaped-charge spear', melee: true, range: 18, dmg: 1.2 }],
    blurb: 'Lunges at tanks with a spear tipped by a shaped charge. Has to reach them first.' },
  orc_shockbrute: { name: 'Shock brute', race: 'orc', from: 'rifleman', cls: 'hinf', hp: 1.6, armor: 2, speed: 1.05, cost: 1.5, sprint: SPRINT,
    w: [MEL('Shock maul', { dmg: 2.4, pen: 2, cd: 0.45, cleave: 8 })], blurb: 'A plated brute with a maul: sprints into the line and swings through it.' },
  orc_lobber: { name: 'Bomb-lobber', race: 'orc', from: 'mortar', w: [{ name: 'Bomb sling-tube', rangeK: 0.85, dmg: 1.15 }] },
  orc_mammoth: { name: 'War mammoth', race: 'orc', from: 'tank', living: true, armor: 0.8, speed: 1.05, brawl: true,
    w: [{ name: 'Howdah cannon', rangeK: 0.85 }, null, { base: ['tank', 0], name: 'Tusks', melee: true, range: 22, dmg: 1.2, cd: 0.45 }],
    blurb: 'A mammoth in steel plate with a cannon howdah on its back. It gores whatever reaches it and never stops healing.' },
  orc_vulture: { name: 'Iron vulture', race: 'orc', from: 'fighter', cost: 1.0, living: true, w: [{ name: 'Talon guns', dmg: 0.9 }] },
  orc_carrion: { name: 'Carrion diver', race: 'orc', from: 'bomber', cost: 1.0, living: true, w: [{ name: 'Carrion bombs', dmg: 0.95 }] },
  orc_stitcher: { name: 'Stitcher', race: 'orc', from: 'medic', cost: 1.1 },
  orc_sirencranker: { name: 'Siren-cranker', race: 'orc', from: 'radioteam', cost: 1.1, blurb: 'Cranks a howling war-siren: units near it attack faster and hit harder. Does not fight.' },
  orc_shaman: { name: 'Furnace shaman', race: 'orc', from: 'coiltrooper', cost: 1.1 },
  orc_scoutvulture: { name: 'Scout vulture', race: 'orc', from: 'recon', living: true, blurb: 'A vulture rider who flies deep to reveal the enemy base.' },
  orc_ironchief: { name: 'Iron chieftain', race: 'orc', from: 'fieldmarshal', blurb: 'A chieftain in a plated war-wagon with a war-horn: units near it deal +25% damage, take 20% less and heal 1%/s.' },
  orc_siegemammoth: { name: 'Siege mammoth', race: 'orc', from: 'landbreaker', living: true, armor: 0.8, brawl: true,
    w: [{ name: 'Siege howdah', rangeK: 0.85 }, null, { base: ['landbreaker', 0], name: 'Steel tusks', melee: true, range: 26, dmg: 0.6, cd: 0.4 }],
    blurb: 'The greatest mammoth of the Furnace, armored like a fortress with a siege gun on its back. It gores whatever reaches it.' },
  elf_aetherrifle: { name: 'Aether rifle', race: 'elf', from: 'rifleman', w: [{ name: 'Aether rifle', rangeK: 1.1 }] },
  elf_shard: { name: 'Shard-gunner', race: 'elf', from: 'mg', w: [{ name: 'Shard repeater' }] },
  elf_sunlance: { name: 'Sunlance team', race: 'elf', from: 'bazooka', w: [{ name: 'Sunlance', rangeK: 1.25, dmg: 0.9 }] },
  elf_windblade: { name: 'Windblade', race: 'elf', from: 'rifleman', hp: 1.1, speed: 1.2, cost: 1.1, sprint: SPRINT,
    w: [MEL('Wind-glaives', { dmg: 1.3, pen: 1.25, cd: 0.35 })], blurb: 'A duelist with two wind-glaives who sprints through the fire and cuts gun crews apart.' },
  elf_starlobber: { name: 'Starfall lobber', race: 'elf', from: 'mortar', w: [{ name: 'Starfall tube' }] },
  elf_skimmer: { name: 'Sail-skimmer', race: 'elf', from: 'tank', cls: 'veh', hp: 0.8, armor: 0.5, speed: 1.5, cost: 0.85, w: [{ name: 'Sun-cannon' }, {}],
    blurb: 'A fast wind-sail skimmer with a sun-cannon: trades the tank\'s plate for speed. Anti-tank guns go through it easily.' },
  elf_swift: { name: 'Swift', race: 'elf', from: 'fighter', w: [{ name: 'Swift darts', dmg: 1.1 }] },
  elf_hawkdiver: { name: 'Hawk-diver', race: 'elf', from: 'bomber', w: [{ name: 'Hawk bombs' }] },
  elf_mender: { name: 'Grove-mender', race: 'elf', from: 'medic' },
  elf_aetherherald: { name: 'Aether herald', race: 'elf', from: 'radioteam', blurb: 'Carries a singing aether-crystal: units near it attack faster and hit harder. Does not fight.' },
  elf_tempest: { name: 'Tempest-caller', race: 'elf', from: 'coiltrooper' },
  elf_rootwarden: { name: 'Root-warden', race: 'elf', from: 'coiltrooper', cost: 1.12,
    w: [{ name: 'Thorn darts', type: 'pierce', spell: null, proj: 'arrow', burn: false, dmg: 0.5, pen: 0.3 },
        { name: 'Grasping roots', type: 'pierce', spell: 'root', sky: false, burn: false, dmg: 0.25, pen: 0.2, range: 135, cd: 2.5, radius: 45, root: 2 }],
    blurb: 'Roots burst out under a group of enemy soldiers: they cannot move for 2 s (they can still fight). Thorn darts in between.' },
  elf_owlscout: { name: 'Owl-scout', race: 'elf', from: 'recon', blurb: 'A glider scout with a great owl that flies deep to reveal the enemy base.' },
  elf_aetherregent: { name: 'Aether regent', race: 'elf', from: 'fieldmarshal', blurb: 'An aether-sailed command skiff: units near it deal +25% damage, take 20% less and heal 1%/s.' },
  elf_heartwood: { name: 'Heartwood giant', race: 'elf', from: 'landbreaker', brawl: true,
    w: [{ name: 'Sun-lance' }, null, { base: ['landbreaker', 0], name: 'Root lash', melee: true, range: 28, dmg: 0.5, cd: 0.35, cleave: 22 }],
    blurb: 'A giant of living heartwood with a sun-lance grown into its arm: it lashes whatever reaches it.' },
  dwf_rifleclan: { name: 'Rifle clan', race: 'dwarf', from: 'rifleman', hp: 1.1, armor: 2, cost: 1.15, w: [{ name: 'Clan rifle' }] },
  dwf_crank: { name: 'Crank-gun crew', race: 'dwarf', from: 'mg', hp: 1.15, armor: 2, cost: 1.15, w: [{ name: 'Crank gun', dmg: 1.05 }] },
  dwf_atgun: { name: 'AT gun crew', race: 'dwarf', from: 'bazooka', hp: 1.2, speed: 0.85, cost: 1.2, w: [{ name: 'Anti-tank gun', rangeK: 1.4, dmg: 1.1 }],
    blurb: 'A wheeled anti-tank gun and its crew: outranges every bazooka, slow to move.' },
  dwf_steamhammer: { name: 'Steam-hammer', race: 'dwarf', from: 'rifleman', cls: 'hinf', hp: 1.5, armor: 3, speed: 0.95, cost: 1.6, sprint: SPRINT,
    w: [MEL('Steam hammer', { dmg: 2.2, pen: 2.5, cd: 0.5, cleave: 10 })], blurb: 'A dwarf in boiler plate with a steam hammer: slow, but each blow flattens the man in front and the one beside him.' },
  dwf_trenchmortar: { name: 'Trench mortar', race: 'dwarf', from: 'mortar', cost: 1.15, w: [{ name: 'Trench mortar' }] },
  dwf_siegehowitzer: { name: 'Siege howitzer', race: 'dwarf', from: 'mortar', cls: 'veh', hp: 6, armor: 20, speed: 0.6, cost: 2.6,
    w: [{ name: 'Siege howitzer', dmg: 3, pen: 2, range: 380, minRange: 90, splash: 40, cd: 1.4 }],
    blurb: 'A steam-tractor howitzer: the heaviest shells of the Age from far behind the line. Needs spotters; slow.' },
  dwf_crawler: { name: 'Steam crawler', race: 'dwarf', from: 'tank', hp: 1.15, armor: 1.15, cost: 1.2, w: [{ name: 'Crawler gun' }, {}] },
  dwf_kite: { name: 'Iron kite', race: 'dwarf', from: 'fighter', cost: 1.1, w: [{ name: 'Kite guns', dmg: 0.9 }] },
  dwf_zeppelin: { name: 'Raid zeppelin', race: 'dwarf', from: 'bomber', hp: 1.6, speed: 0.7, cost: 1.15, w: [{ name: 'Zeppelin bombs', dmg: 1.1 }],
    blurb: 'A slow, tough armored zeppelin that drops heavy bombs on armor, then turns for home to rearm.' },
  dwf_tonic: { name: 'Tonic medic', race: 'dwarf', from: 'medic', cost: 1.15 },
  dwf_steamhorn: { name: 'Steam-horn crew', race: 'dwarf', from: 'radioteam', cost: 1.15, blurb: 'A steam horn that blasts the fire orders over the noise: units near it attack faster and hit harder. Does not fight.' },
  dwf_sparkrune: { name: 'Spark-rune carver', race: 'dwarf', from: 'coiltrooper', cost: 1.15 },
  dwf_spotterkite: { name: 'Spotter kite', race: 'dwarf', from: 'recon', blurb: 'A powered box-kite with a spotter that flies deep to reveal the enemy base.' },
  dwf_holdmarshal: { name: 'Hold-marshal', race: 'dwarf', from: 'fieldmarshal', hp: 1.15, cost: 1.15, blurb: 'A steam command crawler with the clan\'s banner: units near it deal +25% damage, take 20% less and heal 1%/s.' },
  dwf_railfort: { name: 'Rail fortress', race: 'dwarf', from: 'landbreaker', hp: 1.15, armor: 1.1, cost: 1.2, w: [{ name: 'Rail siege gun', rangeK: 1.1 }, {}],
    blurb: 'A rolling fortress on rails of its own laying: the heaviest gun and plate of the Steam age.' },

  // ======================= MODERN (Age 4) =======================
  breacher: { name: 'Breacher', race: 'human', from: 'mechinf', hp: 1.4, armor: 1.5, speed: 1.05, cost: 1.2, sprint: SPRINT,
    w: [MEL('Breaching hammer', { range: 18, dmg: 5, pen: 2, cd: 1.2 })],
    blurb: 'Ballistic shield, breaching hammer and a shotgun for the last few metres: sprints in behind the shield and smashes gun crews.' },
  orc_serumhowler: { name: 'Serum howler', race: 'orc', from: 'mechinf', speed: 1.1, sprint: SPRINT, w: [MEL('Chain-cleaver', { range: 18, dmg: 4, pen: 2, cd: 1.0 })],
    blurb: 'A serum-fed orc with a chain-cleaver: the Steelhide line infantry fights up close.' },
  orc_rocketgang: { name: 'Rocket gang', race: 'orc', from: 'fireteam', w: [{ name: 'Scrap rockets', rangeK: 0.85 }] },
  // Modern and Techgothic armor kills a walking spearman long before he lands a blow, so the later spears are rocket-spears
  orc_breachspear: { name: 'Breach-spear', race: 'orc', from: 'atgm', hp: 1.25, speed: 1.1, w: [{ name: 'Rocket breach-spear', rangeK: 0.75 }] },
  orc_steelbrute: { name: 'Steelhide brute', race: 'orc', from: 'mechinf', role: 'breacher', hp: 1.6, armor: 1.5, speed: 1.05, cost: 1.5, sprint: SPRINT,
    w: [MEL('Steel maul', { range: 18, dmg: 6, pen: 3, cd: 1.1, cleave: 10 })], blurb: 'A serum-swollen brute in steel plate with a maul that swings through the line.' },
  orc_rhino: { name: 'Rocket rhino', race: 'orc', from: 'mlrs', living: true, w: [{ name: 'Rhino rockets', rangeK: 0.85, dmg: 1.1 }],
    blurb: 'An armored rhino carrying a rocket rack: shells an area from behind the line. A living beast: it keeps healing, even in a fight.' },
  orc_steelmammoth: { name: 'Steelhide mammoth', race: 'orc', from: 'mbt', living: true, armor: 0.8, speed: 1.05, brawl: true,
    w: [{ name: 'Howdah gun', rangeK: 0.85 }, null, { base: ['mbt', 0], name: 'Steel tusks', melee: true, range: 24, dmg: 1.2, cd: 0.45 }],
    blurb: 'A mammoth in composite plate with a gun turret on its back: it gores whatever reaches it and never stops healing.' },
  orc_rocketkite: { name: 'Rocket-kite', race: 'orc', from: 'jet', cost: 1.0, w: [{ name: 'Kite rockets', dmg: 0.9 }] },
  orc_roc: { name: 'Armored roc', race: 'orc', from: 'heli', living: true, w: [{ name: 'Roc rockets', rangeK: 0.9 }, {}],
    blurb: 'A giant roc in armor plates with rocket pods under its wings: hunts tanks, and keeps healing, even in a fight.' },
  orc_serumstitcher: { name: 'Serum-stitcher', race: 'orc', from: 'traumamedic', cost: 1.1 },
  orc_ragedrummer: { name: 'Rage-drummer', race: 'orc', from: 'droneop', cost: 1.1, blurb: 'Beats a rage-drum wired to a loudspeaker drone: units near it attack faster, hit harder and reach further. Does not fight.' },
  orc_howlshaman: { name: 'Thunder-howl shaman', race: 'orc', from: 'pulsetrooper', cost: 1.1 },
  orc_steelwarlord: { name: 'Steelhide warlord', race: 'orc', from: 'cmdtrack', blurb: 'A warlord on an armored war-crawler under a skull banner: units near it deal +25% damage, take 20% less and heal.' },
  orc_rampager: { name: 'Rampager', race: 'orc', from: 'goliath', living: true, armor: 0.8, brawl: true,
    w: [{ name: 'Back-cannon', rangeK: 0.85 }, {}, null, { base: ['goliath', 0], name: 'Rampage tusks', melee: true, range: 28, dmg: 0.6, cd: 0.4, splash: 0 }],
    blurb: 'A four-tusked beast the size of a building, wearing a gun deck: it tramples and gores whatever reaches it.' },
  elf_lumenrifle: { name: 'Lumen rifle', race: 'elf', from: 'mechinf', w: [{ name: 'Lumen rifle', rangeK: 1.1 }] },
  elf_shardstorm: { name: 'Shardstorm team', race: 'elf', from: 'fireteam', w: [{ name: 'Shardstorm' }] },
  elf_lumenlance: { name: 'Lumen lance team', race: 'elf', from: 'atgm', w: [{ name: 'Lumen lance', rangeK: 1.15, dmg: 0.9 }] },
  elf_lumenblade: { name: 'Lumen-blade', race: 'elf', from: 'mechinf', hp: 1.25, armor: 1.5, speed: 1.15, cost: 1.15, sprint: SPRINT,
    w: [MEL('Lumen blades', { range: 18, dmg: 3.5, pen: 2, cd: 0.7 })], blurb: 'A blade-dancer with two blades of light who sprints in and cuts teams apart.' },
  elf_sunmirror: { name: 'Sun-mirror array', race: 'elf', from: 'mlrs', w: [{ name: 'Sun-mirror burst' }] },
  elf_lumenskimmer: { name: 'Lumen skimmer', race: 'elf', from: 'mbt', cls: 'veh', hp: 0.8, armor: 0.5, speed: 1.5, cost: 0.85, w: [{ name: 'Lumen cannon' }, {}],
    blurb: 'A hover skimmer with a lumen cannon: fast, lightly armored, no heavy plate.' },
  elf_aetherswift: { name: 'Aether swift', race: 'elf', from: 'jet', w: [{ name: 'Aether darts', dmg: 1.1 }] },
  elf_kestrel: { name: 'Kestrel striker', race: 'elf', from: 'strikejet', w: [{ name: 'Kestrel bombs' }] },
  elf_dragonfly: { name: 'Dragonfly gunship', race: 'elf', from: 'heli', w: [{ name: 'Dragonfly lances' }, {}] },
  elf_bloom: { name: 'Bloom-warden', race: 'elf', from: 'traumamedic' },
  elf_lumenherald: { name: 'Lumen herald', race: 'elf', from: 'droneop', blurb: 'A herald with a hovering lumen-lantern: units near it attack faster, hit harder and reach further. Does not fight.' },
  elf_stormsinger: { name: 'Storm-singer', race: 'elf', from: 'pulsetrooper' },
  elf_bramble: { name: 'Bramble-sage', race: 'elf', from: 'pulsetrooper', cost: 1.12,
    w: [{ name: 'Thorn darts', type: 'pierce', spell: null, proj: 'arrow', burn: false }, { name: 'Grasping roots', type: 'pierce', spell: 'root', sky: false, burn: false, dmg: 0.3, pen: 0.3, range: 160, cd: 2.5, radius: 50, root: 2 }, null],
    blurb: 'Roots burst out under a group of enemy soldiers: they cannot move for 2 s (they can still fight). Thorn darts in between.' },
  elf_lumenregent: { name: 'Lumen regent', race: 'elf', from: 'cmdtrack', blurb: 'A lumen-sailed command skimmer: units in its light deal +25% damage, take 20% less and heal.' },
  elf_lumengiant: { name: 'Lumen giant', race: 'elf', from: 'goliath', w: [{ name: 'Lumen great-lance' }, { name: 'Lumen shards' }, {}],
    blurb: 'A walking giant of crystal and heartwood carrying three lances of light.' },
  dwf_railrifle: { name: 'Rail rifle team', race: 'dwarf', from: 'mechinf', hp: 1.1, armor: 1.5, cost: 1.15, w: [{ name: 'Rail rifle', rangeK: 1.1 }] },
  dwf_autogun: { name: 'Autogun team', race: 'dwarf', from: 'fireteam', hp: 1.15, armor: 1.5, cost: 1.15, w: [{ name: 'Autogun', dmg: 1.05 }] },
  dwf_railcannon: { name: 'Rail cannon crew', race: 'dwarf', from: 'atgm', hp: 1.2, speed: 0.85, cost: 1.2, w: [{ name: 'Rail cannon', rangeK: 1.2, dmg: 1.1 }] },
  dwf_drillbreacher: { name: 'Drill-breacher', race: 'dwarf', from: 'mechinf', hp: 1.5, armor: 2, speed: 0.95, cost: 1.6, sprint: SPRINT,
    w: [MEL('Rock drill', { range: 18, dmg: 5.5, pen: 3, cd: 1.1, cleave: 10 })], blurb: 'A miner in powered plate with a rock drill: slow, and it bores through whatever stands in front of it.' },
  dwf_rocketbattery: { name: 'Rocket battery', race: 'dwarf', from: 'mlrs', cost: 1.15, w: [{ name: 'Rocket battery' }] },
  dwf_railhowitzer: { name: 'Rail howitzer', race: 'dwarf', from: 'mlrs', hp: 1.3, cost: 1.5, w: [{ name: 'Rail howitzer', dmg: 1.8, pen: 2, splash: 40, range: 650, cd: 0.7 }],
    blurb: 'A rail-gun howitzer on a heavy crawler: hits harder and further than any other gun of the Age.' },
  dwf_boretank: { name: 'Bore tank', race: 'dwarf', from: 'mbt', hp: 1.15, armor: 1.15, cost: 1.2, w: [{ name: 'Bore cannon' }, {}] },
  dwf_ironhawk: { name: 'Iron hawk', race: 'dwarf', from: 'jet', cost: 1.1, w: [{ name: 'Hawk missiles', dmg: 0.9 }] },
  dwf_rotor: { name: 'Thunder-rotor', race: 'dwarf', from: 'heli', hp: 1.3, speed: 0.8, cost: 1.2, w: [{ name: 'Rotor cannon' }, {}] },
  dwf_rescue: { name: 'Rescue engineer', race: 'dwarf', from: 'traumamedic', cost: 1.15 },
  dwf_signal: { name: 'Signal engineer', race: 'dwarf', from: 'droneop', cost: 1.15, blurb: 'A signal engineer with a tethered spotting drone: units near it attack faster, hit harder and reach further. Does not fight.' },
  dwf_stormrune: { name: 'Storm-rune engineer', race: 'dwarf', from: 'pulsetrooper', cost: 1.15 },
  dwf_cmdcrawler: { name: 'Command crawler', race: 'dwarf', from: 'cmdtrack', hp: 1.15, cost: 1.15, blurb: 'A deep-core command crawler: units in its link deal +25% damage, take 20% less and heal.' },
  dwf_mountaincrawler: { name: 'Mountain crawler', race: 'dwarf', from: 'goliath', hp: 1.15, armor: 1.1, cost: 1.2, w: [{ name: 'Bore gun' }, {}, {}],
    blurb: 'A crawler the size of a hill: the heaviest plate and guns of the Deepcore age, the slowest of all.' },

  // ======================= TECHGOTHIC (Age 5) =======================
  // (the walkers are in RAW)
  templar: { name: 'Glaive templar', race: 'human', from: 'warden', hp: 1.4, speed: 1.05, cost: 1.15, sprint: SPRINT,
    w: [MEL('Power glaive', { type: 'energy', range: 20, dmg: 3, pen: 1.5, cd: 0.6, cleave: 12 })],
    blurb: 'A knight in powered plate with an energy glaive and a storm shield: sprints in and cleaves through infantry.' },
  orc_bloodhowler: { name: 'Blood-howler', race: 'orc', from: 'warden', speed: 1.1, sprint: SPRINT, w: [MEL('Blood-cleaver', { type: 'energy', range: 18, dmg: 2.6, pen: 1.5, cd: 0.6 })],
    blurb: 'Bloodforged orc line infantry with a burning cleaver: it closes in and cuts.' },
  orc_furnacegunner: { name: 'Furnace gunner', race: 'orc', from: 'litany', w: [{ name: 'Furnace gun', rangeK: 0.85 }] },
  orc_bloodlance: { name: 'Blood-lance', race: 'orc', from: 'lance', hp: 1.25, speed: 1.1, w: [{ name: 'Blood-lance launcher', rangeK: 0.75 }] },
  orc_bloodbrute: { name: 'Bloodforged brute', race: 'orc', from: 'warden', hp: 1.6, speed: 1.05, cost: 1.5, sprint: SPRINT,
    w: [MEL('Bloodforged maul', { type: 'energy', range: 20, dmg: 4, pen: 1.8, cd: 0.7, cleave: 12 })], blurb: 'A brute in blood-fired iron with a maul that swings through the line.' },
  orc_bombard: { name: 'Blood-bombard', race: 'orc', from: 'choir', w: [{ name: 'Blood-bombard', rangeK: 0.85, dmg: 1.15 }] },
  orc_behemoth: { name: 'Bloodforge behemoth', race: 'orc', from: 'ossuary', living: true, armor: 0.8, speed: 1.05, brawl: true,
    w: [{ name: 'Back-beam', rangeK: 0.85 }, null, { base: ['ossuary', 0], name: 'Bloodforged tusks', type: 'pen', melee: true, range: 24, dmg: 1.2, cd: 0.45 }],
    blurb: 'A colossal war-beast with a beam cannon on its back and tusks that gore at close range.' },
  orc_emberkite: { name: 'Ember kite', race: 'orc', from: 'cherub', cost: 1.0, w: [{ name: 'Ember lances', dmg: 0.9 }] },
  orc_bloodroc: { name: 'Blood-roc', race: 'orc', from: 'seraph', living: true, w: [{ name: 'Blood-roc lances', rangeK: 0.9 }] },
  orc_fleshmender: { name: 'Flesh-mender', race: 'orc', from: 'anointer', cost: 1.1 },
  orc_skullchanter: { name: 'Skull-chanter', race: 'orc', from: 'cantor', cost: 1.1, blurb: 'Chants the war-songs through a skull-horn: units near it attack faster, hit harder, reach further and take less damage. Does not fight.' },
  orc_bloodseer: { name: 'Blood-seer', race: 'orc', from: 'anchorite', cost: 1.1 },
  orc_bloodwarlord: { name: 'Bloodforge warlord', race: 'orc', from: 'hierarch', blurb: 'A warlord in blood-fired plate: units near him deal +30% damage, take 20% less and heal 1.5%/s.' },
  orc_gorethrone: { name: 'Gorethrone', race: 'orc', from: 'colossus', living: true, armor: 0.8, brawl: true,
    w: [{ name: 'Throne cannon', rangeK: 0.85 }, {}, { base: ['colossus', 0], name: 'Gore-tusks', type: 'pen', melee: true, range: 30, dmg: 0.5, cd: 0.4, splash: 0, burn: false }],
    blurb: 'A living mountain of a beast carrying the warlord\'s throne and its cannon: it gores whatever reaches it.' },
  elf_starbow: { name: 'Starbow', race: 'elf', from: 'warden', w: [{ name: 'Starbow', rangeK: 1.1 }] },
  elf_starsong: { name: 'Starsong repeater', race: 'elf', from: 'litany', w: [{ name: 'Starsong' }] },
  elf_starlance: { name: 'Starlance', race: 'elf', from: 'lance', w: [{ name: 'Starlance', rangeK: 1.1, dmg: 0.9 }] },
  elf_starblade: { name: 'Starblade', race: 'elf', from: 'warden', hp: 1.25, speed: 1.15, cost: 1.15, sprint: SPRINT,
    w: [MEL('Starblades', { type: 'energy', range: 20, dmg: 2.4, pen: 1.5, cd: 0.45, cleave: 10 })], blurb: 'A starweave duelist with two starlight blades: fast, and gone before the guns find it.' },
  elf_starcaller: { name: 'Starcaller', race: 'elf', from: 'choir', w: [{ name: 'Starcall' }] },
  elf_starskimmer: { name: 'Star skimmer', race: 'elf', from: 'ossuary', cls: 'veh', hp: 0.8, armor: 0.5, speed: 1.5, cost: 0.85, w: [{ name: 'Star cannon' }, {}],
    blurb: 'A fast star-sailed skimmer with a star cannon: no heavy plate, all speed.' },
  elf_starswift: { name: 'Star swift', race: 'elf', from: 'cherub', w: [{ name: 'Star darts', dmg: 1.1 }] },
  elf_comet: { name: 'Comet bomber', race: 'elf', from: 'requiem', w: [{ name: 'Comet bombs' }] },
  elf_starmoth: { name: 'Star-moth', race: 'elf', from: 'seraph', w: [{ name: 'Moth lances' }] },
  elf_dawnsinger: { name: 'Dawnsinger', race: 'elf', from: 'anointer' },
  elf_starherald: { name: 'Star herald', race: 'elf', from: 'cantor', blurb: 'Sings under a banner of woven starlight: units near it attack faster, hit harder, reach further and take less damage. Does not fight.' },
  elf_starsinger: { name: 'Star-singer', race: 'elf', from: 'anchorite' },
  elf_worldroot: { name: 'World-root sage', race: 'elf', from: 'anchorite', cost: 1.12,
    w: [{ name: 'Thorn darts', type: 'pierce', spell: null, proj: 'arrow', burn: false }, { name: 'Grasping roots', type: 'pierce', spell: 'root', sky: false, burn: false, dmg: 0.3, pen: 0.3, range: 185, cd: 2.5, radius: 55, root: 2 }, null],
    blurb: 'Wakes the roots of the world under a group of enemy soldiers: they cannot move for 2 s (they can still fight). Thorn darts in between.' },
  elf_starregent: { name: 'Star regent', race: 'elf', from: 'hierarch', blurb: 'A regent in starweave plate: units near her deal +30% damage, take 20% less and heal 1.5%/s.' },
  elf_starwood: { name: 'Starwood giant', race: 'elf', from: 'colossus', w: [{ name: 'Starfire' }, { name: 'Star-shard storm' }],
    blurb: 'A walking giant of starwood: a lance of starfire in one hand, a storm of star-shards in the other.' },
  dwf_corerifleman: { name: 'Core rifleman', race: 'dwarf', from: 'warden', hp: 1.1, armor: 1.3, cost: 1.15, w: [{ name: 'Core rifle' }] },
  dwf_runegatling: { name: 'Rune-gatling team', race: 'dwarf', from: 'litany', hp: 1.15, armor: 1.3, cost: 1.15, w: [{ name: 'Rune-gatling', dmg: 1.05 }] },
  dwf_corecannon: { name: 'Core cannon', race: 'dwarf', from: 'lance', hp: 1.2, speed: 0.85, cost: 1.2, w: [{ name: 'Core cannon', rangeK: 1.2, dmg: 1.1 }] },
  dwf_forgeknight: { name: 'Forge-knight', race: 'dwarf', from: 'warden', hp: 1.5, armor: 1.5, speed: 0.95, cost: 1.6, sprint: SPRINT,
    w: [MEL('Forge hammer', { type: 'energy', range: 20, dmg: 3.6, pen: 1.8, cd: 0.7, cleave: 14 })], blurb: 'A dwarf in core-forged plate with a glowing forge hammer: slow, and nothing stands up to its blows.' },
  dwf_coremortar: { name: 'Core mortar', race: 'dwarf', from: 'choir', cost: 1.15, w: [{ name: 'Core mortar' }] },
  dwf_massdriver: { name: 'Mass-driver battery', race: 'dwarf', from: 'choir', hp: 1.3, cost: 1.5, w: [{ name: 'Mass driver', dmg: 1.8, pen: 2, range: 760, cd: 1.1 }],
    blurb: 'A mass driver that throws a core-iron slug across the whole field: the longest gun of all.' },
  dwf_landship: { name: 'Core landship', race: 'dwarf', from: 'ossuary', hp: 1.15, armor: 1.1, cost: 1.2, w: [{ name: 'Core beam' }, {}] },
  dwf_runehawk: { name: 'Rune hawk', race: 'dwarf', from: 'cherub', cost: 1.1, w: [{ name: 'Rune lances', dmg: 0.9 }] },
  dwf_runebarge: { name: 'Rune-barge', race: 'dwarf', from: 'seraph', hp: 1.3, speed: 0.8, cost: 1.2, w: [{ name: 'Barge lances' }] },
  dwf_runemender: { name: 'Rune-mender', race: 'dwarf', from: 'anointer', cost: 1.15 },
  dwf_corechanter: { name: 'Core-chanter', race: 'dwarf', from: 'cantor', cost: 1.15, blurb: 'Chants the forge-songs over a core-anvil: units near it attack faster, hit harder, reach further and take less damage. Does not fight.' },
  dwf_runekeeper: { name: 'Core-rune keeper', race: 'dwarf', from: 'anchorite', cost: 1.15 },
  dwf_forgeking: { name: 'Forge-king', race: 'dwarf', from: 'hierarch', hp: 1.15, cost: 1.15, blurb: 'The king under the mountain in core-forged plate: units near him deal +30% damage, take 20% less and heal 1.5%/s.' },
  dwf_forgeheart: { name: 'Forgeheart golem', race: 'dwarf', from: 'colossus', hp: 1.15, armor: 1.1, cost: 1.2, w: [{ name: 'Forgeheart cannon' }, { name: 'Rune-gatling arm' }],
    blurb: 'A golem with a forge for a heart: the heaviest plate on the field, a core cannon and a rune-gatling. Slowest of all.' },

  // ======================= ANTI-AIR ESCORTS (Ages 2-5, GEP 2026-12-18) =======================
  // Every race's ground anti-air gun: it keeps behind its own line, out of reach of the enemy's front, and covers the sky over it.
  // Orcs: cruder and shorter-ranged, hit harder. Elves: longer reach (and their quick hands). Dwarves: tougher and dearer.
  orc_harpoon: { name: 'Harpoon wagon', race: 'orc', from: 'skygun', w: [{ name: 'Sky harpoons', dmg: 1.1, rangeK: 0.9 }],
    blurb: 'A boar-drawn wagon with a great harpoon gun that rips balloons and airships open. It keeps behind the warband, out of musket range. Cannot fire at the ground.' },
  elf_skybow: { name: 'Skybow cart', race: 'elf', from: 'skygun', w: [{ name: 'Skybow volley', proj: 'arrow', rangeK: 1.1 }],
    blurb: 'A light cart with a great bow strung to the sky: its long shafts find balloons, airships and skiffs over the line from far behind it. Cannot fire at the ground.' },
  dwf_buster: { name: 'Balloon-buster', race: 'dwarf', from: 'skygun', hp: 1.15, cost: 1.15, w: [{ name: 'Buster gun', dmg: 1.1, rangeK: 1.05 }],
    blurb: 'A squat high-angle gun on an iron sledge: heavier shot than any sky gun, and a crew that takes some shifting. Cannot fire at the ground.' },
  orc_scrapflak: { name: 'Scrap-flak crawler', race: 'orc', from: 'flaktrack', w: [{ name: 'Scrap flak', dmg: 1.1, rangeK: 0.9 }],
    blurb: 'A rattling crawler with four scrap-fed guns that fill the sky with nails and bolts. It hangs back behind the warband. Cannot fire at the ground.' },
  elf_aetherbow: { name: 'Aether skybow', race: 'elf', from: 'flaktrack', w: [{ name: 'Aether darts', rangeK: 1.1 }],
    blurb: 'A skimmer carrying a repeating aether bow: streams of glowing darts over the line from well behind it. Cannot fire at the ground.' },
  dwf_steamflak: { name: 'Steam flak crawler', race: 'dwarf', from: 'flaktrack', hp: 1.15, armor: 1.2, cost: 1.15, w: [{ name: 'Steam flak', dmg: 1.1 }],
    blurb: 'A riveted steam crawler with four pressure guns: heavier plate and heavier hits than a half-track, and slower. Cannot fire at the ground.' },
  orc_rocketflak: { name: 'Rocket-flak rig', race: 'orc', from: 'adtrack', w: [{ name: 'Sky rockets', dmg: 1.1, rangeK: 0.9 }, { name: 'Scrap autocannons' }],
    blurb: 'A truck bristling with sky rockets and a pair of scrap autocannons. It hangs back behind the warband and covers it from aircraft. Cannot fire at the ground.' },
  elf_skylance: { name: 'Lumen sky-lance', race: 'elf', from: 'adtrack', w: [{ name: 'Sky-lance', proj: 'beam', rangeK: 1.08 }, { name: 'Lumen darts', proj: 'beam' }],
    blurb: 'A skimmer with a lumen lance aimed at the sky: it burns aircraft from beyond the reach of any gunship. Cannot fire at the ground.' },
  dwf_deepflak: { name: 'Deepcore flak crawler', race: 'dwarf', from: 'adtrack', hp: 1.15, armor: 1.15, cost: 1.15, w: [{ name: 'Rune missiles' }, { name: 'Deepcore cannons', dmg: 1.1 }],
    blurb: 'A heavy crawler with rune-guided missiles and twin deepcore cannons: the toughest air defense of the Age, and the slowest. Cannot fire at the ground.' },
  orc_emberflak: { name: 'Ember-flak hauler', race: 'orc', from: 'hosanna', w: [{ name: 'Ember sky-lances', dmg: 1.1, rangeK: 0.9 }, { name: 'Ember flak' }],
    blurb: 'A forge on tracks that hurls ember lances and burning flak at anything in the sky over the warband. Cannot fire at the ground.' },
  elf_sentinel: { name: 'Star sentinel', race: 'elf', from: 'hosanna', w: [{ name: 'Starfall lances', rangeK: 1.08 }, { name: 'Star motes' }],
    blurb: 'A floating star-glass shrine that guards the sky: starfall lances from far behind the line, a swarm of motes up close. Cannot fire at the ground.' },
  dwf_coreflak: { name: 'Core flak engine', race: 'dwarf', from: 'hosanna', hp: 1.15, armor: 1.1, cost: 1.15, w: [{ name: 'Core lances' }, { name: 'Rune flak', dmg: 1.1 }],
    blurb: 'A rune-plated engine with core lances and rune flak: the hardest air defense to kill, and the slowest. Cannot fire at the ground.' }
};

// ======================================================================== buildings
// [key, name, unit, like (the Humanity building in the same role), next, cost?]
const BLD = {
  human: [
    ['raiderdugout', 'Raider dugout', 'raider', 'riflecamp', 'breacherschool', 280],
    ['breacherschool', 'Breacher school', 'breacher', 'mechdepot', 'templarcommandery', 540],
    ['templarcommandery', 'Templar commandery', 'templar', 'cloister', null, 1150]
  ],
  orc: [
    // Age 1 (Warband)
    ['hookspearcamp', 'Hookspear camp', 'orc_hookspear', 'pikeyard', 'pikehookcamp', 160],
    ['bloodpit', 'Blood pit', 'orc_cleaver', 'barracks', 'brutepit', 220],
    ['howlingden', 'Howling den', 'orc_howler', 'barracks', 'bombden', 170],
    ['javelinyard', 'Javelin yard', 'orc_javelin', 'range', 'blunderbussyard', 190],
    ['tuskbackpens', 'Tuskback pens', 'orc_tuskback', 'stables', 'goretuskpens', 410],
    ['bonehut', 'Bone-setter\'s hut', 'orc_bonesetter', 'chapel', 'sawbonestent', 240],
    ['horntower', 'War-drum hut', 'orc_horn', 'drumhall', 'drumwagon', 230],
    ['bloodaltar', 'Blood altar', 'orc_bloodcaller', 'magecollege', 'emberaltar', 270],
    ['wolfkennel', 'Wolf kennel', 'orc_wolf', 'lodge', 'crowperch', 100],
    // Age 2 (Blackpowder horde)
    ['pikehookcamp', 'Pike-hook camp', 'orc_pikehook', 'pikehall', 'chargespearpit', 200],
    ['brutepit', 'Brute pit', 'orc_maulbrute', 'muskethall', 'shockpit', 260],
    ['bombden', 'Bomb den', 'orc_bombhowler', 'grenadierhall', 'lobberpit'],
    ['blunderbussyard', 'Blunderbuss yard', 'orc_scattergunner', 'muskethall', 'trenchden', 235],
    ['bombardpens', 'Bombard pens', 'orc_bombardboar', 'cannonyard', 'hailgunnest', 280],
    ['goretuskpens', 'Goretusk pens', 'orc_goretusk', 'cavyard', 'mammothpens', 470],
    ['vultureroost', 'Vulture roost', 'orc_vulturerider', 'mooringmast', 'vultureeyrie'],
    ['harpoonyard', 'Harpoon yard', 'orc_harpoon', 'skygunyard', 'scrapflakyard'],
    ['sawbonestent', 'Sawbones tent', 'orc_sawbones', 'hospitaltent', 'stitchtent'],
    ['drumwagon', 'Drum wagon', 'orc_drumcrew', 'colourhall', 'sirentower'],
    ['emberaltar', 'Ember altar', 'orc_emberwitch', 'galvanic', 'furnacealtar'],
    ['crowperch', 'Crow perch', 'orc_crowcaller', 'balloonpark', 'vultureperch'],
    // Age 3 (Furnace)
    ['trenchden', 'Trench den', 'orc_trenchhowler', 'riflecamp', 'serumden'],
    ['hailgunnest', 'Hailgun nest', 'orc_hailgunner', 'mgschool', 'rocketyard'],
    ['chargespearpit', 'Charge-spear pit', 'orc_chargespear', 'atsection', 'breachspearpit'],
    ['shockpit', 'Shock pit', 'orc_shockbrute', 'riflecamp', 'steelhidepit', 380],
    ['lobberpit', 'Lobber pit', 'orc_lobber', 'mortarpit', 'rhinopens'],
    ['mammothpens', 'Mammoth pens', 'orc_mammoth', 'depot', 'steelhidepens'],
    ['vultureeyrie', 'Vulture eyrie', 'orc_vulture', 'airfield', 'kitepit'],
    ['scrapflakyard', 'Scrap-flak yard', 'orc_scrapflak', 'flakgarage', 'rocketflakyard'],
    ['carrionroost', 'Carrion roost', 'orc_carrion', 'bomberfield', 'roceyrie'],
    ['stitchtent', 'Stitch tent', 'orc_stitcher', 'aidstation', 'serumtent'],
    ['sirentower', 'Siren tower', 'orc_sirencranker', 'signalpost', 'ragetower'],
    ['furnacealtar', 'Furnace altar', 'orc_shaman', 'coilworks', 'howlaltar'],
    ['vultureperch', 'Vulture perch', 'orc_scoutvulture', 'airstrip', 'satlink'],
    // Age 4 (Steelhide)
    ['serumden', 'Serum den', 'orc_serumhowler', 'mechdepot', 'bloodden'],
    ['rocketyard', 'Rocket yard', 'orc_rocketgang', 'firebase', 'furnaceyard'],
    ['breachspearpit', 'Breach-spear pit', 'orc_breachspear', 'atgmpost', 'bloodlancepit'],
    ['steelhidepit', 'Steelhide pit', 'orc_steelbrute', 'mechdepot', 'bloodforgepit', 680],
    ['rhinopens', 'Rhino pens', 'orc_rhino', 'rocketbat', 'bombardforge'],
    ['steelhidepens', 'Steelhide pens', 'orc_steelmammoth', 'armorworks', 'behemothpens'],
    ['kitepit', 'Kite pit', 'orc_rocketkite', 'jetbase', 'emberkitepit'],
    ['rocketflakyard', 'Rocket-flak yard', 'orc_rocketflak', 'addepot', 'emberflakforge'],
    ['roceyrie', 'Roc eyrie', 'orc_roc', 'helipad', 'bloodroceyrie'],
    ['serumtent', 'Serum tent', 'orc_serumstitcher', 'traumacenter', 'mendingpit'],
    ['ragetower', 'Rage tower', 'orc_ragedrummer', 'dronehangar', 'chantpit'],
    ['howlaltar', 'Howl altar', 'orc_howlshaman', 'pulselab', 'seersaltar'],
    // Age 5 (Bloodforge)
    ['bloodden', 'Blood den', 'orc_bloodhowler', 'cloister', null],
    ['furnaceyard', 'Furnace yard', 'orc_furnacegunner', 'chapter', null],
    ['bloodlancepit', 'Blood-lance pit', 'orc_bloodlance', 'reliquary', null],
    ['bloodforgepit', 'Bloodforge pit', 'orc_bloodbrute', 'cloister', null, 1450],
    ['ironmawpit', 'Ironmaw pit', 'orc_ironmaw', 'sepulchrevault', null],
    ['bombardforge', 'Bombard forge', 'orc_bombard', 'foundry', null],
    ['behemothpens', 'Behemoth pens', 'orc_behemoth', 'ossuaryworks', null],
    ['emberkitepit', 'Ember kite pit', 'orc_emberkite', 'roost', null],
    ['emberflakforge', 'Ember-flak forge', 'orc_emberflak', 'hosannachancel', null],
    ['bloodroceyrie', 'Blood-roc eyrie', 'orc_bloodroc', 'eyrie', null],
    ['mendingpit', 'Mending pit', 'orc_fleshmender', 'mercyshrine', null],
    ['chantpit', 'Chant pit', 'orc_skullchanter', 'cantoria', null],
    ['seersaltar', 'Seer\'s altar', 'orc_bloodseer', 'anchorhold', null]
  ],
  elf: [
    // Age 1 (Greenwood)
    ['thornguardhall', 'Thornguard hall', 'elf_thornguard', 'pikeyard', 'glaivehall', 150],
    ['twinbladecourt', 'Twinblade court', 'elf_twinblade', 'barracks', 'moonbladecourt', 200],
    ['greenbowrange', 'Greenbow range', 'elf_greenbow', 'range', 'repeaterrange', 180],
    ['marksmanglade', 'Marksman glade', 'elf_bodkin', 'xbow', 'windrifleglade', 220],
    ['elkpaddock', 'Elk paddock', 'elf_elk', 'stables', 'moonpaddock', 370],
    ['healingspring', 'Healing spring', 'elf_leafmender', 'chapel', 'springgrotto', 240],
    ['heraldsglade', 'Herald\'s glade', 'elf_herald', 'drumhall', 'moonglade', 220],
    ['windspire', 'Wind spire', 'elf_windcaller', 'magecollege', 'galespire', 260],
    ['thorngrove', 'Thorn grove', 'elf_thornweaver', 'magecollege', 'briargrove', 280],
    ['runnerslodge', 'Runner\'s lodge', 'elf_fleetfoot', 'lodge', 'owltower', 100],
    // Age 2 (Moonsilver)
    ['glaivehall', 'Glaive hall', 'elf_glaiveguard', 'pikehall', 'shardglade'],
    ['moonbladecourt', 'Moonblade court', 'elf_moonblade', 'muskethall', 'windcourt', 250],
    ['repeaterrange', 'Repeater range', 'elf_repeater', 'muskethall', 'aetherrange'],
    ['windrifleglade', 'Wind-rifle glade', 'elf_windrifle', 'marksrange', 'stargrove'],
    ['ballistagrove', 'Ballista grove', 'elf_ballista', 'cannonyard', 'sunlanceglade'],
    ['moonpaddock', 'Moon paddock', 'elf_moonelk', 'cavyard', 'skimmeryard'],
    ['swandock', 'Swan dock', 'elf_swanship', 'airshipshed', 'hawkeyrie'],
    ['glidereyrie', 'Glider eyrie', 'elf_glider', 'mooringmast', 'swifteyrie'],
    ['skybowglade', 'Skybow glade', 'elf_skybow', 'skygunyard', 'aetherbowglade'],
    ['springgrotto', 'Spring grotto', 'elf_springmender', 'hospitaltent', 'mendinggrove'],
    ['moonglade', 'Moon glade', 'elf_moonherald', 'colourhall', 'heraldspire'],
    ['galespire', 'Gale spire', 'elf_galecaller', 'galvanic', 'tempestspire'],
    ['briargrove', 'Briar grove', 'elf_briarwitch', 'galvanic', 'rootgrove', 360],
    ['owltower', 'Owl tower', 'elf_owlcaller', 'balloonpark', 'owlnest'],
    // Age 3 (Aether)
    ['aetherrange', 'Aether range', 'elf_aetherrifle', 'riflecamp', 'lumenrange'],
    ['shardglade', 'Shard glade', 'elf_shard', 'mgschool', 'shardstormglade'],
    ['sunlanceglade', 'Sunlance glade', 'elf_sunlance', 'atsection', 'lanceglade'],
    ['windcourt', 'Wind court', 'elf_windblade', 'riflecamp', 'lumencourt', 280],
    ['stargrove', 'Star grove', 'elf_starlobber', 'mortarpit', 'mirrorgrove'],
    ['skimmeryard', 'Skimmer yard', 'elf_skimmer', 'depot', 'lumenskimmeryard', 700],
    ['swifteyrie', 'Swift eyrie', 'elf_swift', 'airfield', 'swiftspire'],
    ['aetherbowglade', 'Aether bow glade', 'elf_aetherbow', 'flakgarage', 'skylanceglade'],
    ['hawkeyrie', 'Hawk eyrie', 'elf_hawkdiver', 'bomberfield', 'kestrelspire'],
    ['mendinggrove', 'Mending grove', 'elf_mender', 'aidstation', 'bloomgrove'],
    ['heraldspire', 'Herald spire', 'elf_aetherherald', 'signalpost', 'lumenspire'],
    ['tempestspire', 'Tempest spire', 'elf_tempest', 'coilworks', 'stormspire'],
    ['rootgrove', 'Root grove', 'elf_rootwarden', 'coilworks', 'bramblegrove', 430],
    ['owlnest', 'Owl-scout nest', 'elf_owlscout', 'airstrip', 'satlink'],
    // Age 4 (Lumen)
    ['lumenrange', 'Lumen range', 'elf_lumenrifle', 'mechdepot', 'starrange'],
    ['shardstormglade', 'Shardstorm glade', 'elf_shardstorm', 'firebase', 'starsongglade'],
    ['lanceglade', 'Lance glade', 'elf_lumenlance', 'atgmpost', 'starlanceglade'],
    ['lumencourt', 'Lumen court', 'elf_lumenblade', 'mechdepot', 'starcourt', 520],
    ['mirrorgrove', 'Mirror grove', 'elf_sunmirror', 'rocketbat', 'starcallergrove'],
    ['lumenskimmeryard', 'Lumen skimmer yard', 'elf_lumenskimmer', 'armorworks', 'starskimmeryard', 1750],
    ['swiftspire', 'Swift spire', 'elf_aetherswift', 'jetbase', 'starswiftspire'],
    ['skylanceglade', 'Sky-lance glade', 'elf_skylance', 'addepot', 'sentinelspire'],
    ['kestrelspire', 'Kestrel spire', 'elf_kestrel', 'strikefield', 'cometnest'],
    ['dragonflyglade', 'Dragonfly glade', 'elf_dragonfly', 'helipad', 'mothglade'],
    ['bloomgrove', 'Bloom grove', 'elf_bloom', 'traumacenter', 'dawngrove'],
    ['lumenspire', 'Lumen spire', 'elf_lumenherald', 'dronehangar', 'starheraldspire'],
    ['stormspire', 'Storm spire', 'elf_stormsinger', 'pulselab', 'starspire'],
    ['bramblegrove', 'Bramble grove', 'elf_bramble', 'pulselab', 'worldrootgrove', 800],
    // Age 5 (Starweave)
    ['starrange', 'Star range', 'elf_starbow', 'cloister', null],
    ['starsongglade', 'Starsong glade', 'elf_starsong', 'chapter', null],
    ['starlanceglade', 'Starlance glade', 'elf_starlance', 'reliquary', null],
    ['starcourt', 'Star court', 'elf_starblade', 'cloister', null, 1100],
    ['stridergrove', 'Strider grove', 'elf_strider', 'sepulchrevault', null],
    ['starcallergrove', 'Starcaller grove', 'elf_starcaller', 'foundry', null],
    ['starskimmeryard', 'Star skimmer yard', 'elf_starskimmer', 'ossuaryworks', null, 4200],
    ['starswiftspire', 'Star swift spire', 'elf_starswift', 'roost', null],
    ['sentinelspire', 'Sentinel spire', 'elf_sentinel', 'hosannachancel', null],
    ['cometnest', 'Comet nest', 'elf_comet', 'requiemnave', null],
    ['mothglade', 'Moth glade', 'elf_starmoth', 'eyrie', null],
    ['dawngrove', 'Dawn grove', 'elf_dawnsinger', 'mercyshrine', null],
    ['starheraldspire', 'Star herald spire', 'elf_starherald', 'cantoria', null],
    ['starspire', 'Star spire', 'elf_starsinger', 'anchorhold', null],
    ['worldrootgrove', 'World-root grove', 'elf_worldroot', 'anchorhold', null, 1600]
  ],
  dwarf: [
    // Age 1 (Stonehold)
    ['shieldwallhall', 'Shieldwall hall', 'dwf_shieldspear', 'pikeyard', 'halberdhall', 160],
    ['axehall', 'Axe hall', 'dwf_axeguard', 'barracks', 'gatehall', 210],
    ['arbalestworks', 'Arbalest works', 'dwf_arbalest', 'xbow', 'handgunhall', 240],
    ['boltworks', 'Bolt works', 'dwf_boltengine', 'xbow', 'bombardfoundry', 320],
    ['rampens', 'Ram pens', 'dwf_ram', 'stables', 'ramstables', 380],
    ['alehouse', 'Alehouse', 'dwf_alepriest', 'chapel', 'surgeonshall', 240],
    ['anvilhall', 'Anvil hall', 'dwf_anvil', 'drumhall', 'chantershall', 220],
    ['runehall', 'Rune hall', 'dwf_runecarver', 'magecollege', 'powderrunehall', 270],
    ['goatpens', 'Goat pens', 'dwf_crag', 'lodge', 'balloonyard', 100],
    // Age 2 (Blackpowder hold)
    ['halberdhall', 'Halberd hall', 'dwf_halberd', 'pikehall', 'crankworks', 210],
    ['gatehall', 'Gate hall', 'dwf_gateguard', 'muskethall', 'hammerforge', 270],
    ['handgunhall', 'Handgun hall', 'dwf_handgunner', 'muskethall', 'riflehall', 250],
    ['bombardfoundry', 'Bombard foundry', 'dwf_greatbombard', 'cannonyard', 'gunfoundry', 340],
    ['volleyworks', 'Volley works', 'dwf_volleygun', 'cannonyard', 'howitzerworks', 290],
    ['powdermortarworks', 'Mortar works', 'dwf_powdermortar', 'cannonyard', 'trenchmortarworks', 320],
    ['ramstables', 'Ram stables', 'dwf_ramdragoon', 'cavyard', 'crawlerworks', 480],
    ['bargedock', 'Barge dock', 'dwf_bombbarge', 'airshipshed', 'zeppelindock', 540],
    ['kitemast', 'Kite mast', 'dwf_thunderkite', 'mooringmast', 'kitefield', 450],
    ['busterworks', 'Buster works', 'dwf_buster', 'skygunyard', 'steamflakworks', 320],
    ['surgeonshall', 'Surgeon\'s hall', 'dwf_holdsurgeon', 'hospitaltent', 'tonicworks'],
    ['chantershall', 'Chanter\'s hall', 'dwf_powderchanter', 'colourhall', 'hornworks'],
    ['powderrunehall', 'Powder-rune hall', 'dwf_powderrune', 'galvanic', 'sparkrunehall'],
    ['balloonyard', 'Balloon yard', 'dwf_ironballoon', 'balloonpark', 'spottermast'],
    // Age 3 (Steam)
    ['riflehall', 'Rifle hall', 'dwf_rifleclan', 'riflecamp', 'railhall', 280],
    ['crankworks', 'Crank works', 'dwf_crank', 'mgschool', 'autogunworks', 360],
    ['gunfoundry', 'Gun foundry', 'dwf_atgun', 'atsection', 'railfoundry', 360],
    ['hammerforge', 'Hammer forge', 'dwf_steamhammer', 'riflecamp', 'drillforge', 400],
    ['trenchmortarworks', 'Trench mortar works', 'dwf_trenchmortar', 'mortarpit', 'rocketworks', 420],
    ['howitzerworks', 'Howitzer works', 'dwf_siegehowitzer', 'mortarpit', 'railhowitzerworks', 760],
    ['crawlerworks', 'Crawler works', 'dwf_crawler', 'depot', 'boreworks', 900],
    ['kitefield', 'Kite field', 'dwf_kite', 'airfield', 'hawkfield', 650],
    ['steamflakworks', 'Steam flak works', 'dwf_steamflak', 'flakgarage', 'deepflakworks', 570],
    ['zeppelindock', 'Zeppelin dock', 'dwf_zeppelin', 'bomberfield', 'rotorpad', 780],
    ['tonicworks', 'Tonic works', 'dwf_tonic', 'aidstation', 'rescueworks'],
    ['hornworks', 'Horn works', 'dwf_steamhorn', 'signalpost', 'signalworks'],
    ['sparkrunehall', 'Spark-rune hall', 'dwf_sparkrune', 'coilworks', 'stormrunehall'],
    ['spottermast', 'Spotter mast', 'dwf_spotterkite', 'airstrip', 'satlink'],
    // Age 4 (Deepcore)
    ['railhall', 'Rail hall', 'dwf_railrifle', 'mechdepot', 'corehall', 500],
    ['autogunworks', 'Autogun works', 'dwf_autogun', 'firebase', 'gatlingforge', 600],
    ['railfoundry', 'Rail foundry', 'dwf_railcannon', 'atgmpost', 'corefoundry', 680],
    ['drillforge', 'Drill forge', 'dwf_drillbreacher', 'mechdepot', 'forgeknighthall', 720],
    ['rocketworks', 'Rocket works', 'dwf_rocketbattery', 'rocketbat', 'mortarforge', 1650],
    ['railhowitzerworks', 'Rail howitzer works', 'dwf_railhowitzer', 'rocketbat', 'driverforge', 2100],
    ['boreworks', 'Bore works', 'dwf_boretank', 'armorworks', 'landshipworks', 2300],
    ['hawkfield', 'Hawk field', 'dwf_ironhawk', 'jetbase', 'runehawkfield', 1950],
    ['deepflakworks', 'Deep flak works', 'dwf_deepflak', 'addepot', 'coreflakforge', 1800],
    ['rotorpad', 'Rotor pad', 'dwf_rotor', 'helipad', 'runebargedock', 2300],
    ['rescueworks', 'Rescue works', 'dwf_rescue', 'traumacenter', 'mendingforge'],
    ['signalworks', 'Signal works', 'dwf_signal', 'dronehangar', 'chantforge'],
    ['stormrunehall', 'Storm-rune hall', 'dwf_stormrune', 'pulselab', 'runeforge'],
    // Age 5 (Coreforge)
    ['corehall', 'Core hall', 'dwf_corerifleman', 'cloister', null, 1100],
    ['gatlingforge', 'Gatling forge', 'dwf_runegatling', 'chapter', null, 1350],
    ['corefoundry', 'Core foundry', 'dwf_corecannon', 'reliquary', null, 1500],
    ['forgeknighthall', 'Forge-knight hall', 'dwf_forgeknight', 'cloister', null, 1550],
    ['walkerforge', 'Walker forge', 'dwf_deepforge', 'sepulchrevault', null],
    ['mortarforge', 'Mortar forge', 'dwf_coremortar', 'foundry', null, 3300],
    ['driverforge', 'Driver forge', 'dwf_massdriver', 'foundry', null, 3900],
    ['landshipworks', 'Landship works', 'dwf_landship', 'ossuaryworks', null, 5400],
    ['runehawkfield', 'Rune hawk field', 'dwf_runehawk', 'roost', null, 3900],
    ['coreflakforge', 'Core flak forge', 'dwf_coreflak', 'hosannachancel', null, 3800],
    ['runebargedock', 'Rune-barge dock', 'dwf_runebarge', 'eyrie', null, 5600],
    ['mendingforge', 'Mending forge', 'dwf_runemender', 'mercyshrine', null],
    ['chantforge', 'Chant forge', 'dwf_corechanter', 'cantoria', null],
    ['runeforge', 'Rune forge', 'dwf_runekeeper', 'anchorhold', null]
  ]
};
// The Dwarves' own economy building (one per player, any Age): caravans pay `trade` x the Age's yardstick (sim AGE_K) in
// Material per second, like the Merchant road doctrine, on top of the income cap. Upgrades add half again per level.
const EXTRA = {
  tradehall: { name: 'Trade hall', race: 'dwarf', age: 1, anyAge: true, one: true, cat: 'econ', cost: 300, draw: 1, trade: 1.5,
    info: 'Caravans pay 1.5 Material per second, more in every later Age (x1.5, x2, x3, x4). One per player; it does not count against the Material building limit.' }
};

// HQ: each race's recruit (bought one at a time at the HQ) and its two commanders, per Age. Humanity keeps sim.js HQ_OFFER.
const HQ = {
  orc: { 1: { inf: 'orc_hookspear', cmd: ['orc_chieftain', 'orc_grimtusk'] }, 2: { inf: 'orc_scattergunner', cmd: ['orc_powderchief', 'orc_howdah'] },
    3: { inf: 'orc_trenchhowler', cmd: ['orc_ironchief', 'orc_siegemammoth'] }, 4: { inf: 'orc_serumhowler', cmd: ['orc_steelwarlord', 'orc_rampager'] },
    5: { inf: 'orc_bloodhowler', cmd: ['orc_bloodwarlord', 'orc_gorethrone'] } },
  elf: { 1: { inf: 'elf_greenbow', cmd: ['elf_huntmaster', 'elf_thornfather'] }, 2: { inf: 'elf_repeater', cmd: ['elf_moonregent', 'elf_moonwood'] },
    3: { inf: 'elf_aetherrifle', cmd: ['elf_aetherregent', 'elf_heartwood'] }, 4: { inf: 'elf_lumenrifle', cmd: ['elf_lumenregent', 'elf_lumengiant'] },
    5: { inf: 'elf_starbow', cmd: ['elf_starregent', 'elf_starwood'] } },
  dwarf: { 1: { inf: 'dwf_shieldspear', cmd: ['dwf_clanlord', 'dwf_guardian'] }, 2: { inf: 'dwf_handgunner', cmd: ['dwf_gunlord', 'dwf_borefort'] },
    3: { inf: 'dwf_rifleclan', cmd: ['dwf_holdmarshal', 'dwf_railfort'] }, 4: { inf: 'dwf_railrifle', cmd: ['dwf_cmdcrawler', 'dwf_mountaincrawler'] },
    5: { inf: 'dwf_corerifleman', cmd: ['dwf_forgeking', 'dwf_forgeheart'] } }
};

// ======================================================================== derive
const clone = o => JSON.parse(JSON.stringify(o));
// Build a later-Age race unit from its `from` unit (already loaded and scaled by sim.js) plus the changes and the race traits.
function derive(U, key, spec) {
  const base = U[spec.from];
  if (!base) throw new Error('races.js: ' + key + ' builds on unknown unit ' + spec.from);
  const d = clone(Object.assign({}, base, { kits: null }));
  delete d.kits;
  if (base.size) { d.r = base.r / base.size; delete d.size; } delete d.shield; // the Cathedral colossus' double size and own veil are his alone (GEP 2026-12-25)
  const SKIP = { from: 1, w: 1, hp: 1, armor: 1, speed: 1, cost: 1, role: 1 };
  for (const k in spec) if (!SKIP[k]) d[k] = spec[k];
  d.from = spec.from; d.base = spec.from; d.look = spec.look || base.look;
  if (!spec.blurb) d.blurb = autoBlurb(d, base);
  d.hp *= spec.hp || 1; d.armor *= spec.armor || 1; d.speed *= spec.speed || 1;
  const living = d.cls === 'inf' || d.cls === 'hinf' || d.cls === 'cav' || d.living;
  const wind = d.race === 'orc' && living ? WIND_COST[d.age] || 1 : 1; // Second wind's price
  d.cost = Math.round(d.cost * (spec.cost || (d.race === 'elf' || d.race === 'orc' ? 1.05 : 1)) * wind / 5) * 5; // Elves and Orcs: 5% over Humanity unless set
  if (spec.w) {
    const ws = [];
    spec.w.forEach((m, i) => {
      if (m === null) return;
      const src = m.base ? U[m.base[0]].weapons[m.base[1]] : base.weapons[i];
      if (!src) throw new Error('races.js: ' + key + ' weapon ' + i + ' has no source');
      const w = clone(src);
      for (const f in m) {
        if (f === 'base') continue;
        if (f === 'dmg' || f === 'pen' || f === 'cd') w[f] *= m[f];
        else if (f === 'rangeK') w.range *= m[f];
        else if (m[f] === null) delete w[f];
        else w[f] = m[f];
      }
      if (w.melee) { delete w.proj; delete w.minRange; delete w.splash; delete w.air; delete w.airOnly; }
      if (!w.brace) delete w.brace; if (!w.charge) delete w.charge;
      ws.push(w);
    });
    for (let i = spec.w.length; i < base.weapons.length; i++) ws.push(clone(base.weapons[i]));
    d.weapons = ws;
  }
  // race traits
  if (d.race === 'orc') {
    if (living) { d.hp *= 1.3; d.secondWind = SW; }
    if (d.weapons.some(w => w.melee)) d.leech = 0.1;
  } else if (d.race === 'elf') {
    d.hp *= 0.85; d.speed *= 1.12;
    for (const w of d.weapons) if (!w.spell || w.spell === 'bolt' || w.spell === 'fork') w.cd /= 1.15;
    if (d.cls === 'inf' || d.cls === 'hinf' || d.cls === 'cav') d.evade = 0.1;
  } else if (d.race === 'dwarf') {
    if (!d.fly) d.speed *= 0.85;
    d.stout = 0.92;
    for (const w of d.weapons) if (w.minRange) w.range *= 1.15;
  }
  d.hp = Math.round(d.hp);
  return d;
}
const TRAIT_LINE = {
  orc: 'Thick hide (+30% health on soldiers, riders and beasts) and Second wind (keeps healing, even in a fight).',
  elf: 'Slight but swift: 15% less health, 12% faster, 15% faster attacks.',
  dwarf: 'Stout (8% less damage taken) and slow (15% on the ground).',
  human: ''
};
function autoBlurb(d, base) {
  return `${RACES[d.race].adj} counterpart of the ${base.name}. ${TRAIT_LINE[d.race]}`.trim();
}

// A match never charges for the units a spawner sends: only the building's price and its training time do. Orc and Dwarf units
// are dearer because they are tougher, but they came as fast as Humanity's, so the difference was free (2026-12-22: Humanity
// lost most Hard matches to the Orcs). So their spawners' training time follows the price: Humanity's time x how much dearer
// the unit is, over how much dearer its building is, in steps of 0.5 s. Nearly all of them got slower, by 3-10% as a rule. Elf
// units are frail for their price, so they keep Humanity's times.
const FAIR = { orc: true, dwarf: true };
function fairCycle(u, cost, hu, hCost) { // u, cost: the race's unit and its building's price; hu, hCost: Humanity's
  return Math.round(hu.cycle * (u.cost / hu.cost) / (cost / hCost) * 2) / 2;
}

// The race's spawners and scout posts as BUILDINGS entries. B: sim.js BUILDINGS (the Humanity buildings they copy from).
function buildings(B, U) {
  const out = {};
  for (const race in BLD) for (const [key, name, unit, like, next, cost] of BLD[race]) {
    const L = B[like];
    if (!L) throw new Error('races.js: ' + key + ' copies unknown building ' + like);
    const u = U[unit];
    if (!u) throw new Error('races.js: ' + key + ' sends unknown unit ' + unit);
    const d = { name, race, base: like, age: u.age, cat: L.cat, unit, cost: cost || L.cost, draw: L.draw };
    if (L.special) d.special = L.special;
    if (L.keep) d.keep = L.keep;
    if (L.info) d.info = L.info;
    if (next) d.next = next;
    if (FAIR[race] && d.cat === 'spawner' && !u.support && U[L.unit]) u.cycle = fairCycle(u, d.cost, U[L.unit], L.cost);
    out[key] = d;
  }
  for (const k in EXTRA) out[k] = clone(EXTRA[k]);
  return out;
}

const api = { RACES, RACE_KEYS, RAW, SPECS, BLD, HQ, EXTRA, derive, buildings, SW, RUSH, SPRINT };
api.FINGERPRINT = (() => { const src = String(lanefrontRaces); let h = 2166136261; for (let i = 0; i < src.length; i++) h = Math.imul(h ^ src.charCodeAt(i), 16777619); return (h >>> 0).toString(36); })();
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.LanefrontRaces = api;
})(typeof window !== 'undefined' ? window : globalThis);
