/* Lanefront prototype: deterministic lane simulation. No DOM, runs in Node too. */
(function lanefrontSim(root) {
'use strict';
const TR = typeof module !== 'undefined' && module.exports ? require('./terrain.js') : root.LanefrontTerrain; // neutral ground: woods, villages, hills...
// The four races (GEP 2026-12-18): their units, buildings, HQ offers and traits are data in races.js (loaded before this file).
// Without it the game is Humanity only.
const RC = (typeof module !== 'undefined' && module.exports ? require('./races.js') : root.LanefrontRaces) || null;
const RACES = RC ? RC.RACES : { human: { name: 'Humanity', adj: 'Human', traits: [] } }, RACE_KEYS = RC ? RC.RACE_KEYS : ['human'];

// ---------- maps ----------
// lane: one long lane, a base at each end (1v1). island (GEP 2026-12-17, the 2v2 map; every team of two plays there): every
// player has a base of their own, two per side one above the other, with a sea between the teammates; a channel of deep water
// runs down the middle of the map, and in the middle of it an island ringed by shallows that every unit can wade, with
// mountains above and below. Every unit heads for the middle, then the army splits in half between the two enemy bases.
// Each player runs their own base: Age, perks, doctrines, faith and Material are theirs alone (GEP's choice); allies share
// what their armies see. A base is always as deep as the lane (LANE_H); the second base of a side sits BASE_DY lower.
// valleys (GEP 2026-12-28: "Make a 3v3 map with no water"; every team of three plays there): three bases a side, one below the other,
// and dry land from edge to edge. A mountain ridge runs between every two neighbouring bases and out past their walls (terrain.js), so
// each base lies in a valley of its own; the valleys open into one wide middle, and each army parts in thirds for the three enemy bases.
// The size of the battlefield is per match: useMap sets it (createGame, and lockstep's restore after a snapshot).
// Wider bases (GEP 2026-12-23: "expand the building area of top, bottom and behind the base by 2 more hexes"): two more rows of the
// lock grid at the top and two at the bottom (SIDE each). A base is as deep as the lane, so the lane is that much wider too: its
// walls still close it from edge to edge, and nothing of a base stands out of an attacker's reach.
const CELL_W = 44, CELL_H = 40; // the lock grid's cells (building land, below)
const SIDE = 2 * CELL_H, LANE_H = 576 + 2 * SIDE, LANE_MID = LANE_H / 2; // 80; 736; 368
// coast (GEP 2026-12-19, sea buildings): the lane with a strait along its south edge (sea: the map has shore tiles and ships). The
// land is the lane's own, tile for tile (the same seed draws the same lane); the sea adds COAST_H below it.
const COAST_H = 240;
// The water behind the bases (GEP 2026-12-23: "expand the water to also reach the back of the base, add the appropriate building
// tiles for sea buildings as well"): on a map with a sea, a strip of open sea BACK_SEA wide lies behind every base too, joined to
// the rest of it, so sea buildings stand along the back shore as well and their ships sail out round the base.
const BACK_SEA = 240;
// The wall ground in front of each base (GEP 2026-12-23: "add two more tiles in the front of the base that only wall buildings can
// be built"): two more columns of the grid past the build line, for walls and line works alone. The map grows by it as well.
const FRONT = 2 * CELL_W; // 88
// Room behind each base (GEP 2026-12-21: "Add 4 more building columns behind the base", 2026-12-23: two more): every base reaches
// BACK further back, six more columns of the lock grid behind its HQ. The map grows by BACK at both ends and everything set from
// the back of a base (the HQ, the wall line, the base's edge BASE_W, the build line) moves with it, so the field between the two
// bases is as long as before. A distance from the HQ stays what it was (BASE_R).
// The ground between the two bases, wall ground to wall ground: 1392 until GEP 2026-12-27 ("Increase the map size between the two
// players by 10%"). In steps of 16, so both halves of the map are whole terrain cells.
const FIELD = 1536;
const BACK = 6 * CELL_W, MAP_W = 1008 + FIELD + 2 * BACK + 2 * FRONT, SEA_W = MAP_W + 2 * BACK_SEA, BASE_R = 440; // 264; 3248; 3728 (1008: a base from its HQ's back row to the build line, twice)
const ISLE_H = 1344 + 4 * SIDE; // two bases a side, each as deep as the lane, and the sea between them as wide as it was
const VALE_DY = 22 * CELL_H; // 880: from a valley's base to the next one's, 144 px of it for the ridge between them
const MAPS = { lane: { W: MAP_W, H: LANE_H, np: 2 }, coast: { W: SEA_W, H: LANE_H + COAST_H, land: LANE_H, np: 2, sea: true }, island: { W: SEA_W, H: ISLE_H, np: 4, sea: true, dy: ISLE_H - LANE_H },
  valleys: { W: MAP_W, H: LANE_H + 2 * VALE_DY, np: 6, dy: VALE_DY } }; // np: players (bases); every seat has its own unit cap (unitCap)
let W = MAP_W, H = LANE_H, TOP = 36, BOT = LANE_H - 36, MID = (TOP + BOT) / 2, BASE_DY = 0, BASES = 1, HAS_SEA = false; // BASES: how many a side has, BASE_DY apart
// Measured from a player's own end of the map, so they go by the map too: LAND_X where the land of a base begins (behind it the
// back sea, or the end of the map), HQ_X its HQ, WALL_X its wall line, BASE_W its edge, the lock grid's first line GRID_X0, the
// build line BUILD_X (17 columns of land: 9 behind the HQ, 2 of its own, 6 in front) and the end of the wall ground FRONT_X.
let LAND_X, HQ_X, WALL_X, BASE_W, GRID_X0, BUILD_X, FRONT_X;
// Which of a side's bases a row of the map belongs to (0 the top one): the map is parted halfway between every two neighbours.
function bankOf(y) { let k = 0; while (k < BASES - 1 && y >= LANE_MID + (k + 0.5) * BASE_DY) k++; return k; }
function useMap(kind) {
  kind = MAPS[kind] ? kind : 'lane';
  const m = MAPS[kind];
  W = m.W; H = m.H; TOP = 36; BOT = (m.land || H) - 36; MID = (TOP + BOT) / 2; BASE_DY = m.dy || 0; BASES = m.np / 2; HAS_SEA = !!m.sea;
  LAND_X = m.sea ? BACK_SEA : 0; HQ_X = LAND_X + BACK + 196; WALL_X = LAND_X + BACK + 438 + FRONT; BASE_W = LAND_X + BACK + BASE_R + FRONT;
  GRID_X0 = LAND_X + (BACK + 196 - CELL_W) % CELL_W; BUILD_X = GRID_X0 + 17 * CELL_W; FRONT_X = BUILD_X + FRONT; // (20: two grid lines run along the HQ's sides)
  return kind;
}
useMap('lane');
// Five Ages since GEP 2026-12-18 ("Add the new age between 1 and 2, from now on it's the new age 2"): Medieval, Gunpowder, World
// War, Modern, Techgothic. AGE_COST: the fixed Material price of Ages 2-5 (GEP 2026-12-17 fixed the prices). GEP 2026-12-21:
// "Increase the cost of advancing the age, it should be much higher, to force players into having to choose to either invest
// more heavily on their eco, or to defend/attack and a slower investment". Three times the old 2000/5000/9000/15000 (a little
// more for the last two, where incomes run highest): an Age-up was 7-17% of the Material a side had earned by then and 10-35 s
// of its income; now it is about a quarter to two fifths, 40-90 s of a full economy's income and 100-240 s of a light one's.
// AGE_TIME: research seconds to the next Age.
const AGGRO = 190, AGE_TIME = [0, 45, 55, 70, 90], AGE_COST = [0, 6000, 15000, 30000, 50000], MAX_AGE = 5;
const SEAS = 8; // sea buildings the test room's red base fields at most
const COLS = 8, ROWS = 11, MAX_SLOTS = COLS * ROWS, WALL0 = 100, WALLS = 14, WALL_LINES = 2, MAX_MINES = 10, ALT = 30, REARM = 6, BOMB_COMMIT = 320;
// Army cap: living units, by the size of the match: 300 a team in 1v1, 400 in 2v2, 700 in 3v3, 800 in 4v4 (GEP 2026-12-25:
// "double the unit cap for each player"; it was 150/200/350/400 since 2026-12-18).
// Both teams get the total of the bigger team, so an uneven match still has even armies. MAX_UNITS is the 1v1 cap.
// Every player has a cap of their own (GEP 2026-12-19: "make sure the unit cap is not shared between players, otherwise a
// stronger player might be able to essentially choke out his opponent"): a player is a seat (s.cmdrs: a person or an AI),
// their team's total is split evenly between the team's seats (c.cap: 200 each in 2v2, a lone player against two keeps all
// 400), and only that seat's own units count against it. So nobody, enemy or ally, can fill the field and stall someone
// else's buildings. A unit belongs to its player (u.pl). Since 2026-12-21 every seat has a base of its own (setupTeams), so
// the seat on a base (k, u.k) is always 0; seatIx/curSeat/ownSeat keep their shape for the callers.
const UNIT_CAPS = [300, 400, 700, 800], MAX_UNITS = UNIT_CAPS[0], SEATS_MAX = 8; // SEATS_MAX: seats one base can have (seatIx)
function capFor(players) { return UNIT_CAPS[Math.max(1, Math.min(UNIT_CAPS.length, players | 0)) - 1]; }
function shareCaps(s) { // createGame: each seat's share of its team's total
  if (s.cmdrs) for (const side of [0, 1]) { const mine = s.cmdrs.filter(c => c.side === side), n = mine.length; mine.forEach((c, j) => { c.cap = Math.floor(s.cap / n) + (j < s.cap % n ? 1 : 0); }); }
}
const seatIx = (pl, k) => pl * SEATS_MAX + (k || 0); // a key for counting units by seat (livingBySeat)
const curSeat = P => 0; // the seat acting for player P: always its one seat
const ownSeat = (P, b) => true; // a unit building whose units count against the acting seat's cap: all of the player's
// pl: the player (on the lane, the side); k: their seat on it (0 unless a base has several). A base with no seat of its own
// (a solo lane match has no s.cmdrs) has the team's whole total.
function unitCap(s, pl, k) {
  k = k || 0;
  if (s.cmdrs) for (const c of s.cmdrs) if (c.pl === pl && c.k === k && c.cap) return c.cap;
  return s.cap || MAX_UNITS;
}
// Fishing boats take no unit spots (GEP 2026-12-25: "It also shouldnt take Unit spots"): every count against a cap skips them (def.fish).
function armyOf(s, pl, k) { k = k || 0; let n = 0; for (const u of s.units) if (u.alive && !u.def.fish && u.pl === pl && (u.k || 0) === k) n++; return n; }
const WALL_GAP = 32, SPEED_K = 0.6, HP_K = 3, DMG_K = 3, CD_K = 2, HQ_CELLS = [35, 43, 51]; // HQ fills column 3, rows 4-6 (the middle of 11)

// ---------- deterministic math (online play) ----------
// Online, every browser runs the same battle in lockstep, so the simulation must come out bit for bit the same in Chrome,
// Firefox and Safari. Math.hypot, sin, cos, atan2 and pow may differ in the last bit between browsers. These use only
// + - * / and sqrt, which IEEE 754 makes exact everywhere: use them, not Math.*, for anything that changes the battle.
const hyp = (x, y) => Math.sqrt(x * x + y * y);
function ipow(b, n) { let r = 1; for (let i = n < 0 ? -n : n; i > 0; i--) r *= b; return n < 0 ? 1 / r : r; } // whole-number powers only
const PIO2_1 = 1.57079632673412561417e+00, PIO2_2 = 6.07710050630396597660e-11, PIO2_3 = 2.02226624871116645580e-21; // pi/2 in three parts (fdlibm)
function ksin(x) { const z = x * x, v = z * x, r = 8.33333333332248946124e-03 + z * (-1.98412698298579493134e-04 + z * (2.75573137070700676789e-06 + z * (-2.50507602534068634195e-08 + z * 1.58969099521155010221e-10))); return x + v * (-1.66666666666666324348e-01 + z * r); }
function kcos(x) { const z = x * x, r = z * (4.16666666666666019037e-02 + z * (-1.38888888888741095749e-03 + z * (2.48015872894767294178e-05 + z * (-2.75573143513906633035e-07 + z * (2.08757232129817482790e-09 + z * -1.13596475577881948265e-11))))); return 1 - (0.5 * z - z * r); }
function dsin(x) { const k = Math.round(x * 0.63661977236758134308), r = ((x - k * PIO2_1) - k * PIO2_2) - k * PIO2_3, q = k & 3; return q === 0 ? ksin(r) : q === 1 ? kcos(r) : q === 2 ? -ksin(r) : -kcos(r); }
function dcos(x) { const k = Math.round(x * 0.63661977236758134308), r = ((x - k * PIO2_1) - k * PIO2_2) - k * PIO2_3, q = k & 3; return q === 0 ? kcos(r) : q === 1 ? -ksin(r) : q === 2 ? -kcos(r) : ksin(r); }
const ATANHI = [4.63647609000806093515e-01, 7.85398163397448278999e-01, 9.82793723247329054082e-01, 1.57079632679489655800e+00];
const ATANLO = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17];
const AT = [3.33333333333329318027e-01, -1.99999999998764832476e-01, 1.42857142725034663711e-01, -1.11111104054623557880e-01, 9.09088713343650656196e-02, -7.69187620504482999495e-02,
  6.66107313738753120669e-02, -5.83357013379057348645e-02, 4.97687799461593236017e-02, -3.65315727442169155270e-02, 1.62858201153657823623e-02];
function datan(x) {
  const neg = x < 0; let a = neg ? -x : x, id = -1;
  if (a >= 0.4375) {
    if (a < 1.1875) { if (a < 0.6875) { id = 0; a = (2 * a - 1) / (2 + a); } else { id = 1; a = (a - 1) / (a + 1); } }
    else if (a < 2.4375) { id = 2; a = (a - 1.5) / (1 + 1.5 * a); } else { id = 3; a = -1 / a; }
  }
  const z = a * a, w = z * z;
  const s1 = z * (AT[0] + w * (AT[2] + w * (AT[4] + w * (AT[6] + w * (AT[8] + w * AT[10]))))), s2 = w * (AT[1] + w * (AT[3] + w * (AT[5] + w * (AT[7] + w * AT[9]))));
  const r = id < 0 ? a - a * (s1 + s2) : ATANHI[id] - ((a * (s1 + s2) - ATANLO[id]) - a);
  return neg ? -r : r;
}
function datan2(y, x) {
  if (x > 0) return datan(y / x);
  if (x < 0) return y >= 0 ? datan(y / x) + Math.PI : datan(y / x) - Math.PI;
  return y > 0 ? Math.PI / 2 : y < 0 ? -Math.PI / 2 : 0;
}

// ---------- combat tables ----------
// Damage type vs armor class, applied after the penetration check.
// Only anti-air hurts aircraft (GEP 2026-12-16: "I don't want to see foot soldiers take out planes with small arms"): fighters,
// flak, SAM sites, CIWS and warding halos bring planes down, rifles, machine guns, cannons and lances never do.
const MATRIX = {
  blade:  { inf: 1.0, hinf: 0.6, cav: 1.0, veh: 0.3, arm: 0.1, str: 0.5, air: 0, ship: 0.3, sub: 0.6 },
  pierce: { inf: 1.0, hinf: 0.6, cav: 1.2, veh: 0.5, arm: 0.3, str: 0.15, air: 0, ship: 0.8, sub: 0.3 },
  blast:  { inf: 1.5, hinf: 1.2, cav: 1.2, veh: 1.0, arm: 0.6, str: 1.5, air: 0, ship: 1.0, sub: 1.2 },
  pen:    { inf: 0.3, hinf: 0.6, cav: 0.8, veh: 1.5, arm: 1.5, str: 1.0, air: 0, ship: 1.4, sub: 1.0 },
  energy: { inf: 1.2, hinf: 1.2, cav: 1.0, veh: 1.2, arm: 1.0, str: 0.8, air: 0, ship: 1.1, sub: 1.0 },
  aa:     { inf: 0.3, hinf: 0.3, cav: 0.3, veh: 0.5, arm: 0.2, str: 0.3, air: 2.0, ship: 0.2, sub: 0 },
  // torpedoes (GEP 2026-12-19, the sea): they run under the water, so they only ever meet hulls, submarines and the piers of sea buildings
  torp:   { inf: 0, hinf: 0, cav: 0, veh: 0, arm: 0, str: 0.6, air: 0, ship: 2.0, sub: 1.5 }
};
const CLS = { inf: 'Infantry', hinf: 'Heavy infantry', cav: 'Cavalry', veh: 'Vehicle', arm: 'Heavy armor', str: 'Structure', air: 'Aircraft', ship: 'Ship', sub: 'Submarine' };
const TYPES = { blade: 'Blade', pierce: 'Pierce', blast: 'Blast', pen: 'Penetrator', energy: 'Energy', aa: 'Anti-air', torp: 'Torpedo' };
const AGES = ['', 'Medieval', 'Gunpowder', 'World War', 'Modern', 'Techgothic'];
// What an Age is worth to the economy (trade, plunder, interest) and to the AI's yardsticks: the Gunpowder Age sits halfway between
// Medieval and World War, so the four older Ages keep the values they had before it came in.
const AGE_K = [0, 1, 1.5, 2, 3, 4];
// The Age gap in damage, per Age between the two: an older attacker deals AGE_OLD times its damage, a newer one AGE_NEW times.
// GEP 2026-12-29: "Tone down the impact advancing an age has, it's way too strong and it cancels early rush builds". It was
// x0.6 and x1.5, a swing of 2.5 for one Age; now it is 1.44. A newer unit is still the better buy (better stats, and
// penetration against armor is untouched), but a bigger army of the older Age is worth having.
const AGE_OLD = 0.8, AGE_NEW = 1.15;

// Weapons hit ground only unless air:true; airOnly weapons cannot hit ground. Only anti-air weapons (type 'aa') keep air:true: see the
// anti-air rule below these tables.
const UNITS = {
  // Age 1
  spearman: { name: 'Spearman', age: 1, cls: 'inf', hp: 55, armor: 1, speed: 28, r: 5, cost: 55, cycle: 6.5, look: 'spear',
    weapons: [{ name: 'Spear', type: 'blade', dmg: 10, pen: 6, range: 14, cd: 1.2, melee: true, brace: 3 }], blurb: 'Braces against cavalry for x3 damage.' },
  swordsman: { name: 'Swordsman', age: 1, cls: 'hinf', hp: 100, armor: 3, speed: 24, r: 5, cost: 75, cycle: 8, look: 'sword',
    weapons: [{ name: 'Sword', type: 'blade', dmg: 13, pen: 5, range: 13, cd: 1.1, melee: true }], blurb: 'Mail armor. Wins the melee line against spears.' },
  archer: { name: 'Archer', age: 1, cls: 'inf', hp: 40, armor: 0, speed: 30, r: 5, cost: 65, cycle: 7.5, look: 'bow',
    weapons: [{ name: 'Longbow', type: 'pierce', dmg: 12, pen: 3, range: 130, cd: 1.4, proj: 'arrow' }], blurb: 'Shreds light infantry. Arrows bounce off plate.' },
  crossbow: { name: 'Crossbowman', age: 1, cls: 'inf', hp: 45, armor: 1, speed: 28, r: 5, cost: 70, cycle: 8, look: 'xbow',
    weapons: [{ name: 'Crossbow', type: 'pierce', dmg: 42, pen: 7, range: 115, cd: 2.6, proj: 'bolt' }], blurb: 'Slow, but bolts punch through mail and plate.' },
  knight: { name: 'Knight', age: 1, cls: 'cav', hp: 190, armor: 5, speed: 58, r: 8, cost: 150, cycle: 13, look: 'knight',
    weapons: [{ name: 'Lance', type: 'blade', dmg: 20, pen: 7, range: 16, cd: 1.4, melee: true, charge: 3 }], blurb: 'Plate and horse. First hit is a x3 charge. Hunts archers.' },
  scout: { name: 'Scout rider', age: 1, cls: 'cav', hp: 70, armor: 1, speed: 72, r: 7, cost: 40, cycle: 25, look: 'scout', sight: 280, scout: true,
    weapons: [], blurb: 'Rides ahead to reveal the enemy. Does not fight.' },
  // Age 2 (Gunpowder, GEP 2026-12-18): pike and shot, cannon, cuirassiers, balloons and airships. Line infantry, also bought at the HQ:
  musketeer: { name: 'Musketeer', age: 2, cls: 'inf', hp: 60, armor: 1, speed: 27, r: 5, cost: 80, cycle: 7, look: 'musket',
    weapons: [{ name: 'Flintlock musket', type: 'pierce', dmg: 28, pen: 8, range: 105, cd: 2.4, proj: 'bullet' },
              { name: 'Bayonet', type: 'blade', dmg: 9, pen: 5, range: 14, cd: 1.2, melee: true }],
    blurb: 'Slow, heavy volleys whose balls go through any knight\'s plate. Longbows outrange it, and it fixes bayonets when the enemy closes.' },
  // ---- anti-cavalry: the pike half of pike and shot ----
  pikeman: { name: 'Pikeman', age: 2, cls: 'inf', hp: 70, armor: 2, speed: 25, r: 5, cost: 65, cycle: 6.5, look: 'pike',
    weapons: [{ name: 'Pike', type: 'blade', dmg: 11, pen: 7, range: 22, cd: 1.3, melee: true, brace: 3 }],
    blurb: 'A hedge of long pikes: x3 against cavalry, and riders meet the points before their sabres reach. Musket volleys shoot it apart.' },
  // ---- long-range marksman ----
  sharpshooter: { name: 'Sharpshooter', age: 2, cls: 'inf', hp: 45, armor: 1, speed: 28, r: 5, cost: 95, cycle: 8.5, look: 'marksman', sight: 200,
    weapons: [{ name: 'Rifled musket', type: 'pierce', dmg: 40, pen: 9, range: 145, cd: 3.4, proj: 'bullet' }],
    blurb: 'A grooved barrel and a patient eye: picks off gun crews, mages and officers from beyond musket range. Riders cut it down.' },
  // ---- assault and siege infantry ----
  grenadier: { name: 'Grenadier', age: 2, cls: 'inf', hp: 65, armor: 1, speed: 27, r: 5, cost: 95, cycle: 9, look: 'grenadier',
    weapons: [{ name: 'Hand grenades', type: 'blast', dmg: 24, pen: 12, range: 62, cd: 3.4, splash: 16, proj: 'shell' },
              { name: 'Hanger', type: 'blade', dmg: 10, pen: 5, range: 13, cd: 1.2, melee: true }],
    blurb: 'Lobs fused bombs into packed ranks, gun crews and over walls; the blasts tear palisades down. Short reach: muskets and canister cut them down on the way in.' },
  // ---- old cannon: the Age's anti-armor and wall breaker ----
  fieldgun: { name: 'Field gun', age: 2, cls: 'inf', hp: 100, armor: 1, speed: 17, r: 9, cost: 150, cycle: 14, look: 'fieldgun', sight: 170,
    weapons: [{ name: 'Roundshot', type: 'pen', dmg: 60, pen: 36, range: 220, cd: 4.5, proj: 'shell' },
              { name: 'Canister', type: 'pierce', dmg: 20, pen: 6, range: 85, cd: 3.2, splash: 22, proj: 'bullet' }],
    blurb: 'A bronze six-pounder and its crew. Solid shot smashes iron-clad engines and walls from long range; up close it fires canister into the ranks. Slow to haul: it needs a screen, or riders and marksmen get to the crew.' },
  // ---- heavy cavalry ----
  cuirassier: { name: 'Cuirassier', age: 2, cls: 'cav', hp: 250, armor: 6, speed: 60, r: 8, cost: 170, cycle: 13, look: 'cuirassier',
    weapons: [{ name: 'Heavy sabre', type: 'blade', dmg: 22, pen: 7, range: 16, cd: 1.3, melee: true, charge: 3 },
              { name: 'Horse pistols', type: 'pierce', dmg: 16, pen: 8, range: 60, cd: 4, proj: 'bullet' }],
    blurb: 'Breastplate, heavy sabre and a brace of pistols. First blow is a x3 charge that breaks musket lines and overruns gun crews; pikes stop it cold.' },
  // ---- the first aircraft ----
  balloon: { name: 'Observation balloon', age: 2, cls: 'air', fly: true, hover: true, scout: true, support: 'spot', hp: 110, armor: 0, speed: 30, r: 10, cost: 50, cycle: 25, look: 'balloon', sight: 320,
    weapons: [], blurb: 'A tethered balloon with an observer and a telescope. Floats just behind your own line and spots far ahead for your guns. Only gun skiffs and balloon guns can bring it down.' },
  airship: { name: 'War airship', age: 2, cls: 'air', fly: true, hover: true, sortie: 2, hp: 380, armor: 2, speed: 45, r: 16, cost: 260, cycle: 18, look: 'airship',
    weapons: [{ name: 'Fire bombs', type: 'blast', dmg: 110, pen: 14, range: 40, cd: 13.5, splash: 30, proj: 'bomb', burn: true }],
    blurb: 'A hydrogen dirigible that passes over packed ranks, guns and buildings, leaves two big fire bombs behind it and turns for home to rearm. Nothing on the ground reaches it but balloon guns; gun skiffs hunt it.' },
  skiff: { name: 'Gun skiff', age: 2, cls: 'air', fly: true, hover: true, patrol: true, hp: 200, armor: 2, speed: 110, r: 11, cost: 180, cycle: 14, look: 'skiff',
    weapons: [{ name: 'Swivel guns', type: 'aa', dmg: 14, pen: 10, range: 110, cd: 1, proj: 'bullet', air: true, airOnly: true }],
    blurb: 'A small, fast powered airship with swivel guns. Patrols the lane, short of the enemy base, hunts balloons and war airships, and flies home to refuel. Cannot fire at the ground.' },
  // ---- anti-air escort (GEP 2026-12-18: "a ground anti-air unit that will try to avoid the front line, but will stay close enough
  // to protect it from air attacks"). One in every Age from here on: it keeps behind its own line (escortSpot), never fights on
  // the ground, and its guns fire on the move.
  skygun: { name: 'Sky-gun wagon', age: 2, cls: 'inf', escort: true, hp: 120, armor: 1, speed: 24, r: 9, cost: 140, cycle: 13, look: 'skygun',
    weapons: [{ name: 'Sky gun', type: 'aa', dmg: 18, pen: 12, range: 200, cd: 1.25, proj: 'flak', air: true, airOnly: true }],
    blurb: 'A long high-angle gun on a horse-drawn wagon. It follows the army a little behind the line, out of musket range, and shoots down the balloons, airships and gun skiffs over it. Cannot fire at the ground: riders and cannon make short work of its crew.' },
  // Age 3 (World War)
  rifleman: { name: 'Rifleman', age: 3, cls: 'inf', hp: 70, armor: 1, speed: 30, r: 5, cost: 100, cycle: 7, look: 'rifle',
    weapons: [{ name: 'Bolt-action rifle', type: 'pierce', dmg: 22, pen: 8, range: 135, cd: 1.5, proj: 'bullet' }], blurb: 'Accurate long-range line infantry.' },
  mg: { name: 'MG team', age: 3, cls: 'inf', hp: 85, armor: 1, speed: 26, r: 6, cost: 150, cycle: 10, look: 'mg',
    weapons: [{ name: 'Machine gun', type: 'pierce', dmg: 7, pen: 8, range: 140, cd: 0.2, proj: 'bullet' }], blurb: 'Mows down infantry and cavalry. Cannot hurt tanks.' },
  bazooka: { name: 'Bazooka team', age: 3, cls: 'inf', hp: 60, armor: 1, speed: 29, r: 5, cost: 110, cycle: 9, look: 'bazooka',
    weapons: [{ name: 'Rocket launcher', type: 'pen', dmg: 130, pen: 100, range: 110, cd: 4, proj: 'rocket' }], blurb: 'Shaped-charge rockets for tanks and bunkers.' },
  mortar: { name: 'Mortar team', age: 3, cls: 'inf', hp: 55, armor: 1, speed: 26, r: 5, cost: 170, cycle: 12, look: 'mortar', sight: 150,
    weapons: [{ name: '81 mm mortar', type: 'blast', dmg: 45, pen: 25, range: 252, minRange: 50, cd: 4.5, splash: 24, proj: 'shell' }], blurb: 'Long-range splash. Needs spotters to see far targets.' },
  tank: { name: 'Medium tank', age: 3, cls: 'arm', hp: 850, armor: 60, speed: 22, r: 13, cost: 380, cycle: 18, look: 'tank',
    weapons: [{ name: '75 mm gun', type: 'pen', dmg: 150, pen: 85, range: 170, cd: 3.5, proj: 'shell' },
              { name: 'Coaxial MG', type: 'pierce', dmg: 5, pen: 8, range: 120, cd: 0.25, proj: 'bullet' }], blurb: '60 mm of steel. No pre-gunpowder weapon can penetrate it.' },
  fighter: { name: 'Fighter', age: 3, cls: 'air', fly: true, patrol: true, hp: 260, armor: 6, speed: 270, r: 9, cost: 260, cycle: 14, look: 'fighter',
    weapons: [{ name: 'Wing guns', type: 'aa', dmg: 10, pen: 12, range: 130, cd: 0.15, proj: 'bullet', air: true, airOnly: true }], blurb: 'Hunts aircraft. Holds the sky over the lane, short of the enemy base, until its fuel runs low, then flies home to refuel.' },
  bomber: { name: 'Dive bomber', age: 3, cls: 'air', fly: true, sortie: 3, hp: 300, armor: 6, speed: 150, r: 10, cost: 320, cycle: 16, look: 'bomber',
    weapons: [{ name: '250 kg bomb', type: 'blast', dmg: 155, pen: 70, range: 60, cd: 4.2, splash: 30, proj: 'bomb' }], blurb: 'Dives in, leaves three heavy bombs in line behind it as it passes over the armor, then flies home to rearm. Easy prey for fighters and flak.' },
  stratbomber: { name: 'Strategic bomber', age: 3, cls: 'air', fly: true, raid: true, ammo: 3, hp: 380, armor: 3, speed: 70, r: 13, cost: 400, cycle: 140, look: 'heavybomber',
    weapons: [{ name: 'Bomb load', type: 'blast', dmg: 300, pen: 40, range: 45, cd: 1.6, splash: 55, proj: 'bomb', level: true }], blurb: 'Flies straight for the enemy base (or the spot its wing marks), drops 3 heavy bombs in line behind it as it passes over and flies home. Ignores the battle on the way.' },
  recon: { name: 'Recon plane', age: 3, cls: 'air', fly: true, hp: 150, armor: 2, speed: 110, r: 8, cost: 60, cycle: 25, look: 'recon', sight: 340, scout: true,
    weapons: [], blurb: 'Flies deep to reveal the enemy base.' },
  flaktrack: { name: 'Flak half-track', age: 3, cls: 'veh', escort: true, hp: 280, armor: 10, speed: 32, r: 11, cost: 240, cycle: 14, look: 'flaktrack',
    weapons: [{ name: 'Quad 20 mm flak', type: 'aa', dmg: 8, pen: 14, range: 250, cd: 0.22, proj: 'bullet', air: true, airOnly: true }],
    blurb: 'Four 20 mm cannons on a half-track. It drives behind the line, out of rifle range, and fills the sky over it with tracer: bombers and fighters that come for the line fly into it. Cannot fire at the ground; tanks and bazookas knock it out.' },
  // Age 4 (Modern)
  mechinf: { name: 'Mechanized infantry', age: 4, cls: 'hinf', hp: 135, armor: 8, speed: 32, r: 5, cost: 180, cycle: 8, look: 'modern',
    weapons: [{ name: 'Assault rifle', type: 'pierce', dmg: 12, pen: 12, range: 160, cd: 0.5, proj: 'bullet' }], blurb: 'Body armor and fast-firing rifles.' },
  fireteam: { name: 'Fire team', age: 4, cls: 'hinf', hp: 125, armor: 8, speed: 30, r: 6, cost: 240, cycle: 10, look: 'mg',
    weapons: [{ name: 'Squad machine gun', type: 'pierce', dmg: 9, pen: 12, range: 170, cd: 0.12, proj: 'bullet' }], blurb: 'Suppressive fire that shreds infantry.' },
  atgm: { name: 'ATGM team', age: 4, cls: 'hinf', hp: 90, armor: 8, speed: 28, r: 5, cost: 260, cycle: 11, look: 'atgm',
    weapons: [{ name: 'Guided missile', type: 'pen', dmg: 600, pen: 700, range: 300, cd: 6, proj: 'rocket', vsInf: 0.15 }], blurb: 'Tandem warheads defeat modern composite armor.' },
  mlrs: { name: 'Self-propelled howitzer', age: 4, cls: 'veh', hp: 700, armor: 20, speed: 24, r: 11, cost: 700, cycle: 18, look: 'mlrs', sight: 160,
    weapons: [{ name: '155 mm howitzer', type: 'blast', dmg: 125, pen: 80, range: 468, minRange: 90, cd: 8, splash: 50, proj: 'shell' }], blurb: 'A tracked 155 mm gun that shells an area from far behind the line. Needs spotters.' },
  mbt: { name: 'Main battle tank', age: 4, cls: 'arm', hp: 2600, armor: 500, speed: 26, r: 15, cost: 1000, cycle: 22, look: 'mbt',
    weapons: [{ name: '120 mm gun', type: 'pen', dmg: 650, pen: 700, range: 260, cd: 4, proj: 'shell' },
              { name: 'Coaxial MG', type: 'pierce', dmg: 10, pen: 12, range: 170, cd: 0.2, proj: 'bullet' }], blurb: 'Composite armor. Immune to everything from earlier Ages.' },
  jet: { name: 'Jet fighter', age: 4, cls: 'air', fly: true, patrol: true, hp: 700, armor: 15, speed: 420, r: 11, cost: 900, cycle: 20, look: 'jet',
    weapons: [{ name: 'Air-to-air missile', type: 'aa', dmg: 450, pen: 200, range: 350, cd: 5, proj: 'rocket', air: true, airOnly: true }], blurb: 'Clears the sky at long range, then flies home to refuel.' },
  strikejet: { name: 'Strike jet', age: 4, cls: 'air', fly: true, sortie: 4, hp: 800, armor: 10, speed: 240, r: 11, cost: 1100, cycle: 22, look: 'strikejet',
    weapons: [{ name: 'Guided cluster bombs', type: 'blast', dmg: 260, pen: 650, range: 70, cd: 3, splash: 48, proj: 'bomb', vsInf: 0.3 }], blurb: 'Ground-attack jet. It drops four cluster bombs in line as it passes over an armor column, then rearms at its airfield. Prey for SAMs and jets.' },
  heli: { name: 'Attack helicopter', age: 4, cls: 'air', fly: true, hp: 1100, armor: 25, speed: 60, r: 12, cost: 1100, cycle: 22, look: 'heli',
    weapons: [{ name: 'Guided missiles', type: 'pen', dmg: 600, pen: 800, range: 300, cd: 3.5, proj: 'rocket' },
              { name: 'Chain gun', type: 'pierce', dmg: 20, pen: 30, range: 200, cd: 0.3, proj: 'bullet' }], blurb: 'Tank hunter. Flies home to refuel when its fuel runs low. Vulnerable to SAMs and jets.' },
  adtrack: { name: 'Air-defense track', age: 4, cls: 'veh', escort: true, hp: 800, armor: 30, speed: 32, r: 12, cost: 800, cycle: 18, look: 'adtrack',
    weapons: [{ name: 'Short-range SAMs', type: 'aa', dmg: 120, pen: 300, range: 440, cd: 2, proj: 'rocket', air: true, airOnly: true },
              { name: 'Twin 35 mm cannons', type: 'aa', dmg: 8, pen: 45, range: 260, cd: 0.25, proj: 'bullet', air: true, airOnly: true }],
    blurb: 'A tracked gun-missile carrier with its own radar. It keeps well behind the line, where rifles cannot reach it, and covers the sky over it: missiles for jets and helicopters far off, twin cannons for anything that comes close. Cannot fire at the ground; tanks, ATGMs and gunships hunt it.' },
  // Age 5 (original techgothic setting)
  warden: { name: 'Vow-Warden', age: 5, cls: 'hinf', hp: 320, armor: 60, speed: 30, r: 6, cost: 400, cycle: 9, look: 'warden',
    weapons: [{ name: 'Vow rifle', type: 'blast', dmg: 45, pen: 80, range: 180, cd: 0.7, proj: 'bullet', air: true }], blurb: 'Oath-bound infantry in powered plate. Its rifle fires self-propelled explosive rounds.' }, // GEP 2026-12-16: the non-energy gun
  litany: { name: 'Litany gunner', age: 5, cls: 'hinf', hp: 340, armor: 60, speed: 28, r: 7, cost: 480, cycle: 11, look: 'litany',
    weapons: [{ name: 'Litany repeater', type: 'energy', dmg: 28, pen: 80, range: 190, cd: 0.12, proj: 'beam', air: true }], blurb: 'A chanting stream of energy bolts.' },
  lance: { name: 'Psalm-Lance bearer', age: 5, cls: 'hinf', hp: 220, armor: 60, speed: 28, r: 6, cost: 560, cycle: 12, look: 'lance',
    weapons: [{ name: 'Psalm-Lance', type: 'energy', dmg: 1500, pen: 1400, range: 210, cd: 6, proj: 'beam' }], blurb: 'Melts the heaviest armor in one hymn.' },
  choir: { name: 'Choir cannon', age: 5, cls: 'veh', hp: 1400, armor: 120, speed: 22, r: 13, cost: 1400, cycle: 20, look: 'choir', sight: 170,
    weapons: [{ name: 'Choir shell', type: 'blast', dmg: 360, pen: 200, range: 540, minRange: 100, cd: 8, splash: 60, proj: 'shell' }], blurb: 'Cathedral artillery. Needs spotters.' },
  ossuary: { name: 'Ossuary tank', age: 5, cls: 'arm', hp: 6300, armor: 1200, speed: 22, r: 17, cost: 2400, cycle: 26, look: 'ossuary',
    weapons: [{ name: 'Reliquary cannon', type: 'energy', dmg: 1600, pen: 1400, range: 300, cd: 4, proj: 'beam' },
              { name: 'Censer flamer', type: 'energy', dmg: 60, pen: 100, range: 120, cd: 0.3, proj: 'beam', burn: true }], blurb: 'A rolling bone-and-iron shrine.' },
  cherub: { name: 'Cherub interceptor', age: 5, cls: 'air', fly: true, patrol: true, hp: 1600, armor: 60, speed: 450, r: 11, cost: 1800, cycle: 20, look: 'jet',
    weapons: [{ name: 'Halo lances', type: 'aa', dmg: 900, pen: 400, range: 380, cd: 3, proj: 'beam', air: true, airOnly: true }], blurb: 'Winged interceptor that guards the sky, with the longest time in the air of any fighter.' },
  requiem: { name: 'Requiem bomber', age: 5, cls: 'air', fly: true, sortie: 5, hp: 2800, armor: 70, speed: 300, r: 15, cost: 2600, cycle: 26, look: 'requiem',
    weapons: [{ name: 'Dirge bombs', type: 'blast', dmg: 680, pen: 1400, range: 70, cd: 2.4, splash: 60, proj: 'bomb', vsInf: 0.3, level: true }], blurb: 'Cathedral-winged bomber that leaves five Dirge bombs in line behind it, cracks Ossuary plate and flies home to rearm. Falls to Cherubs and warding spires.' },
  // GEP round 12: a slow walking sarcophagus that shoots at range and smashes whatever reaches it (brawl: the gun holds while the claw has a target)
  sepulchre: { name: 'Sepulchre walker', age: 5, cls: 'arm', hp: 11000, armor: 1000, speed: 16, r: 16, cost: 2400, cycle: 26, look: 'sepulchre', brawl: true,
    weapons: [{ name: 'Ember cannon', type: 'energy', dmg: 700, pen: 1300, range: 240, cd: 2.6, proj: 'beam', vsInf: 0.15 },
              { name: 'Penitent claw', type: 'pen', dmg: 2000, pen: 1500, range: 20, cd: 2.4, melee: true, cleave: 18 }],
    blurb: 'An entombed hero walks again inside a sarcophagus of iron and gold. Its ember cannon burns infantry at range; anything that closes in is torn apart by its claw. Slow, and its plate only yields to lances, Ossuary guns and gunships.' },
  seraph: { name: 'Seraph gunship', age: 5, cls: 'air', fly: true, hp: 3000, armor: 120, speed: 55, r: 14, cost: 2600, cycle: 24, look: 'heli',
    weapons: [{ name: 'Judgement lances', type: 'energy', dmg: 1400, pen: 1400, range: 320, cd: 3.5, proj: 'beam' }], blurb: 'Heavy gunship that hunts armor, then flies home to refuel.' },
  hosanna: { name: 'Hosanna carriage', age: 5, cls: 'veh', escort: true, hp: 1900, armor: 150, speed: 26, r: 14, cost: 1800, cycle: 20, look: 'hosanna',
    weapons: [{ name: 'Hosanna lances', type: 'aa', dmg: 380, pen: 500, range: 440, cd: 3, proj: 'beam', air: true, airOnly: true },
              { name: 'Censer flak', type: 'aa', dmg: 25, pen: 150, range: 280, cd: 0.35, proj: 'flak', air: true, airOnly: true }],
    blurb: 'A tracked shrine crowned with halo emitters, sung on by a choir inside. It rolls behind the line, out of rifle range, and burns aircraft out of the sky over it: lances for gunships and bombers far off, censer flak close in. Cannot fire at the ground; lances, Ossuary guns and gunships destroy it.' },
  // Specialists (GEP 2026-12-15): healers, banner bearers and battle mages, three new buildings in every Age. Each Age's form
  // keeps what the one before could do and adds one more ability; upgrades make the abilities stronger (specOf). abil numbers
  // are final (the x3 health and damage scaling does not touch them); hp, speed and spell weapons scale like any other unit.
  // Healers: heal (Age 1), two at once (Age 2), + mass heal (Age 3), + barrier (Age 4), + revive (Age 5). Heals mend soldiers and riders, not machines,
  // and go to the fighting units only: healers and banner bearers cannot keep each other alive behind the line.
  priest: { name: 'Priest', age: 1, cls: 'inf', hp: 50, armor: 1, speed: 26, r: 5, cost: 90, cycle: 12, look: 'priest', support: 'heal',
    abil: { heal: { amt: 45, cd: 2.5, range: 110, n: 1 } }, weapons: [],
    blurb: 'Walks behind the army and prays over the wounded, healing the most hurt soldier nearby. Does not fight.' },
  surgeon: { name: 'Barber-surgeon', age: 2, cls: 'inf', hp: 55, armor: 1, speed: 26, r: 5, cost: 85, cycle: 12, look: 'surgeon', support: 'heal',
    abil: { heal: { amt: 80, cd: 2.5, range: 125, n: 2 } }, weapons: [],
    blurb: 'Saw, splints and brandy: tends the two most hurt soldiers nearby at once. Does not fight.' },
  medic: { name: 'Medic', age: 3, cls: 'inf', hp: 70, armor: 1, speed: 28, r: 5, cost: 120, cycle: 12, look: 'medic', support: 'heal',
    abil: { heal: { amt: 80, cd: 2.5, range: 120, n: 1 }, mass: { amt: 70, cd: 7, r: 70, range: 120 } }, weapons: [],
    blurb: 'Patches up the most hurt soldier nearby and treats whole groups at once. Does not fight.' },
  traumamedic: { name: 'Trauma medic', age: 4, cls: 'hinf', hp: 110, armor: 8, speed: 28, r: 5, cost: 240, cycle: 13, look: 'traumamedic', support: 'heal',
    abil: { heal: { amt: 130, cd: 2.5, range: 130, n: 1 }, mass: { amt: 100, cd: 7, r: 72, range: 130 }, guard: { amt: 300, dur: 6, cd: 9, n: 2, range: 140 } }, weapons: [],
    blurb: 'Heals, treats groups, and throws barrier shields over the soldiers and vehicles taking the heaviest fire. Does not fight.' },
  anointer: { name: 'Anointer', age: 5, cls: 'hinf', hp: 280, armor: 60, speed: 26, r: 6, cost: 550, cycle: 14, look: 'anointer', support: 'heal',
    abil: { heal: { amt: 290, cd: 2.5, range: 150, n: 1 }, mass: { amt: 200, cd: 7, r: 75, range: 150 }, guard: { amt: 800, dur: 6, cd: 9, n: 2, range: 160 },
      revive: { cd: 20, range: 170, win: 10, hp: 0.5 } }, weapons: [],
    blurb: 'A plated healer-priest with a censer of holy oil: heals, mends whole groups, wards the hardest-pressed and raises a fallen soldier back to the fight. Does not fight.' },
  // Banner bearers: +fire rate (Age 1), + damage (Age 2 +10%, Age 3 +15%), + range (Age 4), + armor (Age 5: everyone near takes less damage).
  // Several bearers do not stack: each unit takes the best bonus per stat. They do stack with a warlord's aura.
  drummer: { name: 'War drummer', age: 1, cls: 'inf', hp: 50, armor: 1, speed: 26, r: 5, cost: 50, cycle: 12, look: 'drummer', support: 'aura',
    abil: { buff: { r: 110, rof: 0.25 } }, weapons: [],
    blurb: 'Beats the pace of battle: friendly units near the drum attack 25% faster. Does not fight.' },
  colours: { name: 'Colour sergeant', age: 2, cls: 'inf', hp: 55, armor: 1, speed: 26, r: 5, cost: 60, cycle: 12, look: 'colours', support: 'aura',
    abil: { buff: { r: 120, rof: 0.25, dmg: 0.1 } }, weapons: [],
    blurb: 'Carries the regiment\'s colours beside a fifer: friendly units near the colours attack 25% faster and deal 10% more damage. Does not fight.' },
  radioteam: { name: 'Radio team', age: 3, cls: 'inf', hp: 70, armor: 1, speed: 28, r: 6, cost: 130, cycle: 12, look: 'radioteam', support: 'aura',
    abil: { buff: { r: 120, rof: 0.25, dmg: 0.15 } }, weapons: [],
    blurb: 'Calls out fire orders over the radio: units near it attack 25% faster and deal 15% more damage. Does not fight.' },
  droneop: { name: 'Drone operator', age: 4, cls: 'hinf', hp: 110, armor: 8, speed: 28, r: 6, cost: 230, cycle: 13, look: 'droneop', support: 'aura',
    abil: { buff: { r: 130, rof: 0.25, dmg: 0.15, rng: 0.12 } }, weapons: [],
    blurb: 'A spotter drone hovers over the line: units near the operator attack 25% faster, deal 15% more damage and reach 12% further (artillery 9.6%). Does not fight.' },
  cantor: { name: 'War-cantor', age: 5, cls: 'hinf', hp: 280, armor: 60, speed: 26, r: 6, cost: 500, cycle: 14, look: 'cantor', support: 'aura',
    abil: { buff: { r: 140, rof: 0.25, dmg: 0.15, rng: 0.12, dr: 0.15 } }, weapons: [],
    blurb: 'Sings the battle-hymn: units near the cantor attack 25% faster, deal 15% more damage, reach 12% further (artillery 9.6%) and take 15% less damage. Does not fight.' },
  // Battle mages: thunderbolt (Age 1), + a two-foe arc (Age 2), + forked lightning (Age 3, shorter reach than rifles), + EMP (Age 4), + a ward (Age 5).
  // Spells hit at once (no projectile). A thunderbolt falls from the sky, so cover does not shield its target.
  stormmage: { name: 'Storm mage', age: 1, cls: 'inf', hp: 45, armor: 0, speed: 26, r: 5, cost: 110, cycle: 11, look: 'stormmage',
    weapons: [{ name: 'Thunderbolt', type: 'energy', dmg: 30, pen: 10, range: 125, cd: 1.9, spell: 'bolt', sky: true, burn: true }],
    blurb: 'Calls lightning down on one foe at a time. The bolt falls from the sky, so woods and houses give no cover, and it goes through mail and plate. Fragile: riders and archers make short work of mages.' },
  galvanist: { name: 'Galvanist', age: 2, cls: 'inf', hp: 50, armor: 0, speed: 26, r: 5, cost: 140, cycle: 11, look: 'galvanist',
    weapons: [{ name: 'Leyden arc', type: 'energy', dmg: 16, pen: 14, range: 95, cd: 2.2, spell: 'fork', jumps: 2, jumpR: 50, decay: 0.75, burn: true },
              { name: 'Galvanic bolt', type: 'energy', dmg: 42, pen: 18, range: 130, cd: 2.6, spell: 'bolt', sky: true, burn: true }],
    blurb: 'A natural philosopher with a cart of Leyden jars: a crackling arc jumps between two foes in a packed line, and a bolt strikes from the sky. Fragile: riders and sharpshooters make short work of him.' },
  coiltrooper: { name: 'Coil trooper', age: 3, cls: 'inf', hp: 70, armor: 1, speed: 27, r: 5, cost: 170, cycle: 11, look: 'coiltrooper',
    weapons: [{ name: 'Forked lightning', type: 'energy', dmg: 22, pen: 30, range: 105, cd: 2.2, spell: 'fork', jumps: 3, jumpR: 55, decay: 0.75, burn: true },
              { name: 'Thunderbolt', type: 'energy', dmg: 55, pen: 40, range: 135, cd: 2.8, spell: 'bolt', sky: true, burn: true }],
    blurb: 'A field-coil backpack: lightning forks from foe to foe through a packed line, and a thunderbolt strikes from the sky. The fork only reaches 105, shorter than a rifle, and the bolts cannot hurt tanks.' },
  pulsetrooper: { name: 'Pulse trooper', age: 4, cls: 'hinf', hp: 110, armor: 8, speed: 27, r: 6, cost: 300, cycle: 12, look: 'pulsetrooper',
    weapons: [{ name: 'Forked lightning', type: 'energy', dmg: 22, pen: 60, range: 120, cd: 2.2, spell: 'fork', jumps: 3, jumpR: 60, decay: 0.75, burn: true },
              { name: 'Thunderbolt', type: 'energy', dmg: 68, pen: 150, range: 160, cd: 2.8, spell: 'bolt', sky: true, burn: true },
              { name: 'EMP burst', type: 'energy', dmg: 0, pen: 0, range: 170, cd: 8, spell: 'emp', radius: 55, stun: 3, air: true }],
    blurb: 'Adds an EMP burst every 16s: every enemy aircraft caught in it loses its systems and must fly home to rearm before it can fight again, vehicles and tanks in it are stunned for 3s and soldiers for 1.5s. Modern armor still shrugs off its lightning.' },
  anchorite: { name: 'Thunder anchorite', age: 5, cls: 'hinf', hp: 300, armor: 60, speed: 26, r: 6, cost: 650, cycle: 14, look: 'anchorite',
    abil: { ward: { amt: 600, dur: 6, cd: 12, r: 70 } },
    weapons: [{ name: 'Forked lightning', type: 'energy', dmg: 50, pen: 120, range: 140, cd: 2.2, spell: 'fork', jumps: 3, jumpR: 65, decay: 0.75, burn: true },
              { name: 'Thunderbolt', type: 'energy', dmg: 186, pen: 600, range: 185, cd: 2.8, spell: 'bolt', sky: true, burn: true },
              { name: 'EMP burst', type: 'energy', dmg: 0, pen: 0, range: 190, cd: 8, spell: 'emp', radius: 60, stun: 3.5, air: true }],
    blurb: 'A storm-hermit sealed in a lightning-rod reliquary: forked lightning, thunderbolts and EMP bursts that send aircraft home to rearm, and when the fighting starts it raises a ward that shields itself and every ally close by.' },
  // Commanders (GEP round 11): bought at the HQ's unit shop and trained there (GEP 2026-12-21: one of each kind alive per player). A warlord buffs everything near it; a champion is one huge fighter.
  marshal: { name: 'Banner marshal', age: 1, cls: 'cav', commander: 'aura', hp: 520, armor: 6, speed: 46, r: 9, cost: 700, look: 'marshal', scale: 1.2,
    aura: { r: 150, dmg: 0.25, dr: 0.2, regen: 0.01 },
    weapons: [{ name: 'Warlord blade', type: 'blade', dmg: 22, pen: 8, range: 16, cd: 1.2, melee: true }], blurb: 'Rides behind the line under a great banner: units near him deal +25% damage, take 20% less and heal 1%/s.' },
  champion: { name: 'Iron champion', age: 1, cls: 'hinf', commander: 'champion', hp: 1100, armor: 6, speed: 24, r: 9, cost: 900, look: 'champion', scale: 1.7,
    weapons: [{ name: 'Greatsword', type: 'blade', dmg: 70, pen: 10, range: 18, cd: 1.4, melee: true, cleave: 20 }], blurb: 'A giant in plate whose greatsword cleaves through ranks. Only crossbows, spears and lances bite through his armor.' },
  general: { name: 'Mounted general', age: 2, cls: 'cav', commander: 'aura', hp: 650, armor: 6, speed: 44, r: 9, cost: 1000, look: 'general', scale: 1.2,
    aura: { r: 160, dmg: 0.25, dr: 0.2, regen: 0.01 },
    weapons: [{ name: 'Sabre', type: 'blade', dmg: 22, pen: 7, range: 16, cd: 1.2, melee: true },
              { name: 'Pistols', type: 'pierce', dmg: 16, pen: 8, range: 60, cd: 3, proj: 'bullet' }],
    blurb: 'Rides behind the line with his staff and a telescope: units near him deal +25% damage, take 20% less and heal 1%/s.' },
  ironclad: { name: 'Land ironclad', age: 2, cls: 'arm', commander: 'champion', hp: 2400, armor: 30, speed: 14, r: 17, cost: 1600, look: 'ironclad', scale: 1.4,
    weapons: [{ name: 'Broadside guns', type: 'pen', dmg: 150, pen: 36, range: 200, cd: 4, splash: 18, proj: 'shell' },
              { name: 'Volley guns', type: 'pierce', dmg: 8, pen: 8, range: 110, cd: 0.4, proj: 'bullet' }],
    blurb: 'A steam-driven iron fortress on great wheels: broadside guns smash ranks and walls, deck volley guns rake infantry. Iron plate 30 deep: only cannon shot gets through.' },
  fieldmarshal: { name: 'Field marshal', age: 3, cls: 'veh', commander: 'aura', hp: 900, armor: 30, speed: 30, r: 10, cost: 1300, look: 'staffcar',
    aura: { r: 170, dmg: 0.25, dr: 0.2, regen: 0.01 },
    weapons: [{ name: 'Escort MG', type: 'pierce', dmg: 7, pen: 10, range: 140, cd: 0.25, proj: 'bullet' }], blurb: 'Command car with radio and escort: units near it deal +25% damage, take 20% less and heal 1%/s.' },
  landbreaker: { name: 'Landbreaker', age: 3, cls: 'arm', commander: 'champion', hp: 3500, armor: 100, speed: 16, r: 18, cost: 2400, look: 'landbreaker', scale: 1.5,
    weapons: [{ name: '128 mm gun', type: 'pen', dmg: 420, pen: 150, range: 210, cd: 5.2, splash: 22, proj: 'shell' },
              { name: 'Hull MGs', type: 'pierce', dmg: 7, pen: 10, range: 140, cd: 0.15, proj: 'bullet' }], blurb: 'A super-heavy breakthrough tank. Only AT guns and bazookas at close range get through its 100 mm of steel.' },
  cmdtrack: { name: 'Command track', age: 4, cls: 'veh', commander: 'aura', hp: 2400, armor: 120, speed: 30, r: 12, cost: 2600, look: 'cmdtrack',
    aura: { r: 190, dmg: 0.25, dr: 0.2, regen: 0.012 },
    weapons: [{ name: 'Remote cannon', type: 'pierce', dmg: 30, pen: 60, range: 220, cd: 0.4, proj: 'bullet', air: true }], blurb: 'Networked command vehicle: units in its data link deal +25% damage, take 20% less and heal 1.2%/s.' },
  // GEP 2026-12-15: his four-legged walker tank on tracked pods. One long main gun, twin rocket pods behind the turret, machine-gun turrets on the roof.
  goliath: { name: 'Goliath super-tank', age: 4, cls: 'arm', commander: 'champion', hp: 16000, armor: 650, speed: 20, r: 20, cost: 4800, look: 'goliath', scale: 1.45,
    weapons: [{ name: '152 mm main gun', type: 'pen', dmg: 1500, pen: 800, range: 290, cd: 3, splash: 26, proj: 'shell' },
              { name: 'Tandem rocket pods', type: 'pen', dmg: 1100, pen: 720, range: 300, cd: 3, splash: 22, proj: 'rocket' },
              { name: 'Roof MG turrets', type: 'pierce', dmg: 12, pen: 20, range: 200, cd: 0.12, proj: 'bullet', air: true }], blurb: 'A four-legged super-tank on tracked pods: one long main gun, twin rocket pods and machine-gun turrets on the roof. Needs massed ATGMs, helicopters or strike jets.' },
  hierarch: { name: 'Hierarch', age: 5, cls: 'hinf', commander: 'aura', hp: 2200, armor: 120, speed: 28, r: 9, cost: 3600, look: 'hierarch', scale: 1.35,
    aura: { r: 210, dmg: 0.3, dr: 0.2, regen: 0.015 },
    weapons: [{ name: 'Crozier of judgement', type: 'energy', dmg: 140, pen: 220, range: 190, cd: 1, proj: 'beam', air: true }], blurb: 'A war-priest in gilded plate whose hymn steels the host: units near him deal +30% damage, take 20% less and heal 1.5%/s.' },
  // GEP 2026-12-15: his walking-cathedral model. Right arm: the plasma weapon (one burning bolt that cracks armor and fortifications);
  // left arm: the rotary gatling (a stream of shells for infantry and light vehicles; heavy plate shrugs it off).
  // GEP 2026-12-25: "The Cathedral colossus also has a small personal veil", "Also double his size". size: how much bigger than its
  // model it stands (its footprint r with it, 20 before); shield: its own veil, see "the Cathedral colossus' own veil". His alone:
  // the other races' giants, built from him, keep their size and have no veil (races.js derive).
  colossus: { name: 'Cathedral colossus', age: 5, cls: 'arm', commander: 'champion', hp: 30000, armor: 1300, speed: 18, r: 40, cost: 9000, look: 'colossus', scale: 2.5, size: 2,
    shield: { share: 0.2, radius: 72, mid: 56, delay: 8, whole: true },
    weapons: [{ name: 'Crucible cannon', type: 'energy', dmg: 5000, pen: 1600, range: 310, cd: 3.2, splash: 26, proj: 'plasma', burn: true },
              { name: 'Canticle gatling', type: 'pierce', dmg: 40, pen: 500, range: 280, cd: 0.06, proj: 'bullet' }],
    blurb: 'A cathedral that walks. The Crucible cannon on its right arm hurls a burning plasma bolt that cracks the heaviest plate; the Canticle gatling on its left arm scythes down infantry and light vehicles. A small veil of its own stops shots, bombs and strikes until it breaks, and is whole again 8s later, whatever hits it meanwhile. It cannot shoot at aircraft: Seraph gunships and Requiem bombers bring it down.' },
};
// What the HQ offers each Age: its basic infantry (bought one at a time) and two commanders (a warlord and a champion: one of each alive at a time, trained at the HQ first).
const HQ_OFFER = { 1: { inf: 'spearman', cmd: ['marshal', 'champion'] }, 2: { inf: 'musketeer', cmd: ['general', 'ironclad'] },
  3: { inf: 'rifleman', cmd: ['fieldmarshal', 'landbreaker'] }, 4: { inf: 'mechinf', cmd: ['cmdtrack', 'goliath'] }, 5: { inf: 'warden', cmd: ['hierarch', 'colossus'] } };
const MUSTER_K = 1.3; // HQ recruits cost 30% more than the spawner price (spawners produce them for free)
// The HQ's unit shop (GEP 2026-12-21): "the unit shop, where you can buy the basic unit of the age, champion, commander but
// also add the ground anti-air unit ... add a build time for the champion and commander, the rest of the units bought from the
// HQ spawn instantly". Recruits and anti-air guns march out at once (at the recruit markup); a commander or champion trains at
// the HQ for HERO_TIME seconds first. One of each kind can be in the field (or training) at a time.
const HERO_KINDS = ['aura', 'champion']; // the warlord (commander) and the giant fighter (champion)
const HERO_NAME = { aura: 'Commander', champion: 'Champion' };
const HERO_TIME = { aura: [0, 20, 25, 30, 35, 40], champion: [0, 30, 38, 45, 52, 60] }; // training seconds by the hero's Age
// Hero upgrades (GEP 2026-12-21): "an upgrade window with commander/champion upgrades, I want to see a variety, from more stats,
// like damage, armor penetration, attack speed, health, etc, but also buff to the auras, try to be creative". Bought at the HQ for
// one kind of hero; they last the whole match and reach the one in the field at once and every later one, in every Age.
// Ranked upgrades (ranks) open one rank per Age (rank r from Age r + from - 1); a rank costs price x HERO_RANK_K of the Age it
// opens in, so it costs the same whenever it is bought. Talents (one rank) open in their minAge. fx: stats of the hero itself
// (through modsFor); aura: stats added to a commander's aura (r is a share of its radius; rof, spd, pen are new aura stats);
// the other keys are read where they act (fitCommander puts them on the unit).
const HERO_RANK_K = [0, 1, 2.5, 4, 6, 8];
const HERO_UPS = {
  // Commander (the warlord): its aura first, then the warlord itself
  a_radius: { hero: 'aura', name: 'Tall standards', text: 'Aura reaches 10% farther', ranks: 5, aura: { r: 0.1 }, price: 150 },
  a_dmg:    { hero: 'aura', name: 'War cry', text: 'Aura: +5% damage', ranks: 5, aura: { dmg: 0.05 }, price: 220 },
  a_dr:     { hero: 'aura', name: 'Steadfast ranks', text: 'Aura: units take 3% less damage', ranks: 5, aura: { dr: 0.03 }, price: 200 },
  a_regen:  { hero: 'aura', name: 'Field surgeons', text: 'Aura: units heal 0.3% of their health per second', ranks: 5, aura: { regen: 0.003 }, price: 180 },
  a_rof:    { hero: 'aura', name: 'Drum cadence', text: 'Aura: +5% attack speed', ranks: 5, aura: { rof: 0.05 }, price: 200 },
  a_pen:    { hero: 'aura', name: 'Weak-point drill', text: 'Aura: +8% armor penetration', ranks: 5, aura: { pen: 0.08 }, price: 180 },
  a_spd:    { hero: 'aura', name: 'Route march', text: 'Aura: units move 6% faster', ranks: 3, aura: { spd: 0.06 }, price: 140 },
  a_guard:  { hero: 'aura', name: 'Household guard', text: 'The commander itself: +15% health and +10% armor', ranks: 5, fx: { hp: 0.15, armor: 0.1 }, price: 150 },
  a_rally:  { hero: 'aura', name: 'Rallying horn', text: 'Every 20 s in a fight, everyone in the aura heals 12% of their health at once', minAge: 1, rally: 0.12, price: 400 },
  a_calm:   { hero: 'aura', name: 'Iron resolve', text: 'Units in the aura shake off stuns, roots and EMP twice as fast', minAge: 2, calm: 0.5, price: 350 },
  a_dread:  { hero: 'aura', name: 'Dread banner', text: 'Enemies inside the aura deal 15% less damage', minAge: 3, dread: 0.15, price: 450 },
  a_last:   { hero: 'aura', name: 'Last orders', text: 'When the commander falls, its aura stays on everyone near it for 15 s at double strength', minAge: 4, last: 15, price: 400 },
  a_exalt:  { hero: 'aura', name: 'Exalted presence', text: 'Every effect of the aura 25% stronger', minAge: 5, exalt: 0.25, price: 500 },
  // Champion (the giant fighter): its stats first, then its talents
  c_hp:     { hero: 'champion', name: 'Tempered plate', text: '+12% health', ranks: 5, fx: { hp: 0.12 }, price: 200 },
  c_dmg:    { hero: 'champion', name: 'Heavier blows', text: '+10% damage', ranks: 5, fx: { dmg: 0.1 }, price: 220 },
  c_pen:    { hero: 'champion', name: 'Armor-piercing', text: '+15% armor penetration', ranks: 5, fx: { pen: 0.15 }, price: 180 },
  c_rof:    { hero: 'champion', name: 'Battle tempo', text: '+8% attack speed', ranks: 5, fx: { rof: 0.08 }, price: 200 },
  c_armor:  { hero: 'champion', name: 'Layered armor', text: '+12% armor (takes less damage)', ranks: 5, fx: { armor: 0.12 }, price: 180 },
  c_range:  { hero: 'champion', name: 'Far reach', text: '+8% weapon range (its guns, not its blades)', ranks: 4, from: 2, fx: { range: 0.08 }, price: 160 },
  c_speed:  { hero: 'champion', name: 'Long stride', text: 'Moves 8% faster', ranks: 3, fx: { speed: 0.08 }, price: 140 },
  c_siege:  { hero: 'champion', name: 'Wall-breaker', text: '+50% damage to buildings and walls', minAge: 1, siege: 0.5, price: 300 },
  c_thorns: { hero: 'champion', name: 'Spiked hull', text: 'Melee attackers take back 40% of the damage they deal it', minAge: 1, thorns: 0.4, price: 250 },
  c_leech:  { hero: 'champion', name: 'Bloodthirst', text: 'Heals by 10% of the damage it deals', minAge: 2, leech: 0.1, price: 350 },
  c_bulwark:{ hero: 'champion', name: 'Bulwark', text: 'Allies within 100 of it take 15% less damage', minAge: 2, bulwark: { r: 100, dr: 0.15 }, price: 350 },
  c_stand:  { hero: 'champion', name: 'Last stand', text: 'Below 35% health: +40% damage and +30% attack speed', minAge: 3, stand: 0.35, price: 350 },
  c_unstop: { hero: 'champion', name: 'Unstoppable', text: 'Never stunned, rooted or knocked out by EMP', minAge: 3, unstop: true, price: 300 },
  c_wide:   { hero: 'champion', name: 'Wide arc', text: 'Splash and cleave reach 50% farther', minAge: 3, wide: 0.5, price: 300 },
  c_undying:{ hero: 'champion', name: 'Undying', text: 'Once in its life a killing blow leaves it standing at 35% health', minAge: 4, undying: 0.35, price: 450 },
  c_terror: { hero: 'champion', name: 'Terror', text: 'Enemies within 130 of it deal 15% less damage', minAge: 4, terror: { r: 130, k: 0.15 }, price: 400 },
  c_legend: { hero: 'champion', name: 'Living legend', text: '+20% health, damage and attack speed', minAge: 5, fx: { hp: 0.2, dmg: 0.2, rof: 0.2 }, price: 500 }
};
const HERO_UP_KEYS = Object.keys(HERO_UPS);

// Buildings. `next` is the building it becomes at the next Age.
const BUILDINGS = {
  // Age 1
  pikeyard:  { name: 'Pike yard', age: 1, cat: 'spawner', unit: 'spearman', cost: 150, draw: 2, next: 'pikehall' },
  barracks:  { name: 'Barracks', age: 1, cat: 'spawner', unit: 'swordsman', cost: 200, draw: 2, next: 'muskethall' },
  range:     { name: 'Archery range', age: 1, cat: 'spawner', unit: 'archer', cost: 180, draw: 2, next: 'marksrange' },
  xbow:      { name: 'Crossbow works', age: 1, cat: 'spawner', unit: 'crossbow', cost: 220, draw: 3, next: 'cannonyard' },
  stables:   { name: 'Stables', age: 1, cat: 'spawner', unit: 'knight', cost: 380, draw: 4, next: 'cavyard' },
  // specialists (GEP 2026-12-15): special = which kind; keep = how many of its own a healer or banner building keeps alive
  chapel:    { name: 'Chapel', age: 1, cat: 'spawner', special: 'heal', unit: 'priest', keep: 3, cost: 240, draw: 2, next: 'hospitaltent' },
  drumhall:  { name: 'Drum hall', age: 1, cat: 'spawner', special: 'aura', unit: 'drummer', keep: 2, cost: 220, draw: 2, next: 'colourhall' },
  magecollege: { name: 'Mage college', age: 1, cat: 'spawner', special: 'mage', unit: 'stormmage', cost: 260, draw: 3, next: 'galvanic' },
  lodge:     { name: 'Scout lodge', age: 1, cat: 'intel', unit: 'scout', cost: 100, draw: 1, next: 'balloonpark', info: 'Sends a scout rider every 25s to reveal the enemy' },
  spyden:    { name: 'Spy den', age: 1, cat: 'intel', spy: true, cost: 160, draw: 1, next: 'cabinet', info: 'Spies reveal every enemy building for 10s, every 40s' },
  watchpost: { name: 'Watch post', age: 1, cat: 'intel', watch: true, cost: 80, draw: 1, next: 'semaphore', info: 'Always reveals everything on your half of the map, out to the middle. Short reach, but never blinks' },
  tower:     { name: 'Archer tower', age: 1, cat: 'defense', cost: 160, hp: 700, next: 'blockhouse',
               weapons: [{ name: 'Tower bows', type: 'pierce', dmg: 8, pen: 3, range: 150, cd: 0.8, proj: 'arrow' }] },
  pits:      { name: 'Spike pits', age: 1, cat: 'mine', cost: 60, next: 'fougasse', mine: { type: 'pierce', dmg: 210, pen: 6, splash: 22 } },
  trebuchet: { name: 'Trebuchet', age: 1, cat: 'defense', cost: 300, hp: 600, next: 'siegemortar', arty: true,
               weapons: [{ name: 'Stone shot', type: 'blast', dmg: 70, pen: 10, range: 414, minRange: 80, cd: 5, splash: 32, proj: 'shell' }] },
  castle:    { name: 'Castle tower', age: 1, cat: 'defense', cost: 700, hp: 2600, next: 'ravelin', fort: true,
               weapons: [{ name: 'Arrow slits', type: 'pierce', dmg: 10, pen: 3, range: 170, cd: 0.4, proj: 'arrow' },
                         { name: 'Ballista', type: 'pierce', dmg: 90, pen: 9, range: 200, cd: 3, proj: 'bolt' }] },
  palisade:  { name: 'Palisade wall', age: 1, cat: 'wall', cost: 90, hp: 1600, armor: 4, next: 'rampart' },
  smith:     { name: 'Blacksmith', age: 1, cat: 'support', cost: 220, draw: 1, family: 'armory', next: 'gunsmith' },
  drill:     { name: 'Drill yard', age: 1, cat: 'support', cost: 200, draw: 1, family: 'drill', next: 'paradeground' },
  counting:  { name: 'Counting house', age: 1, cat: 'support', cost: 200, draw: 1, family: 'treasury', next: 'exchange' },
  engineers: { name: "Engineers' guild", age: 1, cat: 'support', cost: 220, draw: 1, family: 'bastion', next: 'engcorps' },
  village:   { name: 'Village', age: 1, cat: 'econ', cost: 110, supply: 8, next: 'milltown' },
  quarry:    { name: 'Quarry', age: 1, cat: 'econ', cost: 160, draw: 1, income: 3, next: 'ironworks' },
  // Age 2 (Gunpowder, GEP 2026-12-18): pike and shot, cannon and the first aircraft
  pikehall:  { name: 'Pike hall', age: 2, cat: 'spawner', unit: 'pikeman', cost: 190, draw: 2, next: 'mgschool' },
  muskethall:{ name: 'Musket hall', age: 2, cat: 'spawner', unit: 'musketeer', cost: 225, draw: 2, next: 'riflecamp' },
  marksrange:{ name: 'Marksman range', age: 2, cat: 'spawner', unit: 'sharpshooter', cost: 230, draw: 2, next: 'mortarpit' },
  grenadierhall: { name: 'Grenadier hall', age: 2, cat: 'spawner', unit: 'grenadier', cost: 250, draw: 2, next: 'mortarpit' },
  cannonyard:{ name: 'Cannon yard', age: 2, cat: 'spawner', unit: 'fieldgun', cost: 270, draw: 3, next: 'atsection' },
  cavyard:   { name: 'Cavalry yard', age: 2, cat: 'spawner', unit: 'cuirassier', cost: 450, draw: 4, next: 'depot' },
  airshipshed: { name: 'Airship shed', age: 2, cat: 'spawner', unit: 'airship', cost: 500, draw: 4, next: 'bomberfield' },
  mooringmast: { name: 'Mooring mast', age: 2, cat: 'spawner', unit: 'skiff', cost: 420, draw: 4, next: 'airfield' },
  skygunyard: { name: 'Sky-gun yard', age: 2, cat: 'spawner', unit: 'skygun', cost: 280, draw: 3, next: 'flakgarage' },
  hospitaltent: { name: 'Hospital tent', age: 2, cat: 'spawner', special: 'heal', unit: 'surgeon', keep: 3, cost: 300, draw: 2, next: 'aidstation' },
  colourhall:{ name: 'Colour hall', age: 2, cat: 'spawner', special: 'aura', unit: 'colours', keep: 2, cost: 280, draw: 2, next: 'signalpost' },
  galvanic:  { name: 'Galvanic institute', age: 2, cat: 'spawner', special: 'mage', unit: 'galvanist', cost: 330, draw: 3, next: 'coilworks' },
  balloonpark: { name: 'Balloon park', age: 2, cat: 'intel', unit: 'balloon', cost: 170, draw: 1, next: 'airstrip', info: 'Raises an observation balloon every 25s; it floats just behind your line and spots far ahead' },
  cabinet:   { name: 'Cabinet noir', age: 2, cat: 'intel', spy: true, cost: 230, draw: 1, next: 'intoffice', info: 'Postal spies open the enemy\'s letters: every enemy building is revealed for 10s, every 40s' },
  semaphore: { name: 'Semaphore tower', age: 2, cat: 'intel', watch: true, cost: 110, draw: 1, next: 'listenpost', info: 'Always reveals everything on your half of the map, out to the middle. Short reach, but never blinks' },
  blockhouse:{ name: 'Blockhouse', age: 2, cat: 'defense', cost: 240, hp: 1000, next: 'bunker',
               weapons: [{ name: 'Loophole muskets', type: 'pierce', dmg: 15, pen: 8, range: 150, cd: 0.9, proj: 'bullet' }] },
  cannonbat: { name: 'Cannon battery', age: 2, cat: 'defense', cost: 300, hp: 900, next: 'atgun',
               weapons: [{ name: 'Battery guns', type: 'pen', dmg: 110, pen: 40, range: 230, cd: 3.2, proj: 'shell' }] },
  siegemortar: { name: 'Siege mortar', age: 2, cat: 'defense', cost: 450, hp: 750, next: 'howitzer', arty: true,
               weapons: [{ name: 'Mortar bombs', type: 'blast', dmg: 90, pen: 22, range: 486, minRange: 90, cd: 5.5, splash: 36, proj: 'shell' }] },
  ravelin:   { name: 'Ravelin fort', age: 2, cat: 'defense', cost: 1000, hp: 4000, next: 'fortbunker', fort: true,
               weapons: [{ name: 'Musket galleries', type: 'pierce', dmg: 12, pen: 8, range: 175, cd: 0.3, proj: 'bullet' },
                         { name: 'Embrasure cannon', type: 'pen', dmg: 130, pen: 40, range: 220, cd: 3, proj: 'shell' }] },
  balloongun:{ name: 'Balloon gun', age: 2, cat: 'defense', cost: 240, hp: 700, next: 'flak',
               weapons: [{ name: 'High-angle gun', type: 'aa', dmg: 20, pen: 14, range: 220, cd: 1.1, proj: 'flak', air: true, airOnly: true }] },
  rampart:   { name: 'Earthen rampart', age: 2, cat: 'wall', cost: 160, hp: 2600, armor: 12, next: 'concwall' },
  fougasse:  { name: 'Fougasse', age: 2, cat: 'mine', cost: 100, next: 'minefield', mine: { type: 'blast', dmg: 480, pen: 20, splash: 24 } },
  gunsmith:  { name: 'Gunsmith', age: 2, cat: 'support', cost: 300, draw: 1, family: 'armory', next: 'workshop' },
  paradeground: { name: 'Parade ground', age: 2, cat: 'support', cost: 280, draw: 1, family: 'drill', next: 'camp' },
  exchange:  { name: 'Exchange hall', age: 2, cat: 'support', cost: 280, draw: 1, family: 'treasury', next: 'bonds' },
  engcorps:  { name: 'Corps of engineers', age: 2, cat: 'support', cost: 300, draw: 1, family: 'bastion', next: 'fortbureau' },
  milltown:  { name: 'Mill town', age: 2, cat: 'econ', cost: 130, supply: 9, next: 'generator' },
  ironworks: { name: 'Ironworks', age: 2, cat: 'econ', cost: 190, draw: 1, income: 3.5, next: 'oremine' },
  // Age 3 (World War)
  riflecamp: { name: 'Rifle camp', age: 3, cat: 'spawner', unit: 'rifleman', cost: 250, draw: 2, next: 'mechdepot' },
  mgschool:  { name: 'MG school', age: 3, cat: 'spawner', unit: 'mg', cost: 330, draw: 3, next: 'firebase' },
  atsection: { name: 'AT section', age: 3, cat: 'spawner', unit: 'bazooka', cost: 280, draw: 3, next: 'atgmpost' },
  mortarpit: { name: 'Mortar pit', age: 3, cat: 'spawner', unit: 'mortar', cost: 380, draw: 3, next: 'rocketbat' },
  depot:     { name: 'Tank depot', age: 3, cat: 'spawner', unit: 'tank', cost: 800, draw: 6, next: 'armorworks' },
  airfield:  { name: 'Fighter airfield', age: 3, cat: 'spawner', unit: 'fighter', cost: 600, draw: 5, next: 'jetbase' },
  bomberfield: { name: 'Bomber airfield', age: 3, cat: 'spawner', unit: 'bomber', cost: 700, draw: 5, next: 'strikefield' },
  flakgarage: { name: 'Flak garage', age: 3, cat: 'spawner', unit: 'flaktrack', cost: 500, draw: 4, next: 'addepot' },
  aidstation: { name: 'Aid station', age: 3, cat: 'spawner', special: 'heal', unit: 'medic', keep: 3, cost: 380, draw: 2, next: 'traumacenter' },
  signalpost: { name: 'Signal post', age: 3, cat: 'spawner', special: 'aura', unit: 'radioteam', keep: 2, cost: 350, draw: 2, next: 'dronehangar' },
  coilworks: { name: 'Coil works', age: 3, cat: 'spawner', special: 'mage', unit: 'coiltrooper', cost: 400, draw: 3, next: 'pulselab' },
  airstrip:  { name: 'Recon airstrip', age: 3, cat: 'intel', unit: 'recon', cost: 250, draw: 2, next: 'satlink', info: 'Launches a recon plane every 25s' },
  intoffice: { name: 'Intelligence office', age: 3, cat: 'intel', spy: true, cost: 300, draw: 2, next: 'cyberops', info: 'Agents reveal every enemy building for 10s, every 40s' },
  listenpost:{ name: 'Listening post', age: 3, cat: 'intel', watch: true, cost: 150, draw: 1, next: 'radar', info: 'Always reveals everything on your half of the map, out to the middle. Short reach, but never blinks' },
  bunker:    { name: 'MG bunker', age: 3, cat: 'defense', cost: 320, hp: 1400, next: 'rws',
               weapons: [{ name: 'Bunker MG', type: 'pierce', dmg: 6, pen: 8, range: 155, cd: 0.22, proj: 'bullet' }] },
  atgun:     { name: 'AT gun nest', age: 3, cat: 'defense', cost: 360, hp: 1000, next: 'atgmnest',
               weapons: [{ name: '57 mm AT gun', type: 'pen', dmg: 170, pen: 110, range: 230, cd: 2.8, proj: 'shell' }] },
  howitzer:  { name: 'Howitzer emplacement', age: 3, cat: 'defense', cost: 650, hp: 900, next: 'sph', arty: true,
               weapons: [{ name: '105 mm howitzer', type: 'blast', dmg: 110, pen: 45, range: 576, minRange: 100, cd: 6, splash: 42, proj: 'shell' }] },
  fortbunker:{ name: 'Bunker complex', age: 3, cat: 'defense', cost: 1400, hp: 6000, next: 'hardfort', fort: true,
               weapons: [{ name: 'Twin MGs', type: 'pierce', dmg: 8, pen: 8, range: 180, cd: 0.12, proj: 'bullet' },
                         { name: 'Casemate gun', type: 'pen', dmg: 200, pen: 110, range: 240, cd: 3, proj: 'shell' }] },
  concwall:  { name: 'Concrete wall', age: 3, cat: 'wall', cost: 240, hp: 3800, armor: 60, next: 'barrier' },
  flak:      { name: 'Flak battery', age: 3, cat: 'defense', cost: 300, hp: 900, next: 'samsite',
               weapons: [{ name: '88 mm flak', type: 'aa', dmg: 30, pen: 30, range: 260, cd: 0.9, proj: 'flak', air: true, airOnly: true }] },
  minefield: { name: 'Minefield', age: 3, cat: 'mine', cost: 140, next: 'smartmines', mine: { type: 'blast', dmg: 960, pen: 70, splash: 26 } },
  workshop:  { name: 'Ordnance workshop', age: 3, cat: 'support', cost: 400, draw: 2, family: 'armory', next: 'deflab' },
  camp:      { name: 'Training camp', age: 3, cat: 'support', cost: 360, draw: 2, family: 'drill', next: 'tcenter' },
  bonds:     { name: 'War bonds office', age: 3, cat: 'support', cost: 360, draw: 2, family: 'treasury', next: 'logistics' },
  fortbureau:{ name: 'Fortification bureau', age: 3, cat: 'support', cost: 400, draw: 2, family: 'bastion', next: 'defcommand' },
  generator: { name: 'Generator', age: 3, cat: 'econ', cost: 150, supply: 10, next: 'powerplant' },
  oremine:   { name: 'Ore mine', age: 3, cat: 'econ', cost: 220, draw: 2, income: 4, next: 'refinery' },
  // Age 4 (Modern)
  mechdepot: { name: 'Mech infantry depot', age: 4, cat: 'spawner', unit: 'mechinf', cost: 450, draw: 3, next: 'cloister' },
  firebase:  { name: 'Fire base', age: 4, cat: 'spawner', unit: 'fireteam', cost: 550, draw: 3, next: 'chapter' },
  atgmpost:  { name: 'ATGM post', age: 4, cat: 'spawner', unit: 'atgm', cost: 600, draw: 4, next: 'reliquary' },
  rocketbat: { name: 'Gun park', age: 4, cat: 'spawner', unit: 'mlrs', cost: 1500, draw: 6, next: 'foundry' },
  armorworks:{ name: 'Armor works', age: 4, cat: 'spawner', unit: 'mbt', cost: 2000, draw: 8, next: 'ossuaryworks' },
  jetbase:   { name: 'Jet base', age: 4, cat: 'spawner', unit: 'jet', cost: 1800, draw: 7, next: 'roost' },
  strikefield: { name: 'Strike wing', age: 4, cat: 'spawner', unit: 'strikejet', cost: 1900, draw: 7, next: 'requiemnave' },
  helipad:   { name: 'Helipad', age: 4, cat: 'spawner', unit: 'heli', cost: 2000, draw: 7, next: 'eyrie' },
  addepot:   { name: 'Air-defense depot', age: 4, cat: 'spawner', unit: 'adtrack', cost: 1600, draw: 6, next: 'hosannachancel' },
  traumacenter: { name: 'Trauma center', age: 4, cat: 'spawner', special: 'heal', unit: 'traumamedic', keep: 3, cost: 700, draw: 3, next: 'mercyshrine' },
  dronehangar: { name: 'Drone hangar', age: 4, cat: 'spawner', special: 'aura', unit: 'droneop', keep: 2, cost: 650, draw: 3, next: 'cantoria' },
  pulselab:  { name: 'Pulse lab', age: 4, cat: 'spawner', special: 'mage', unit: 'pulsetrooper', cost: 750, draw: 4, next: 'anchorhold' },
  satlink:   { name: 'Satellite uplink', age: 4, cat: 'intel', sat: true, cost: 900, draw: 4, next: 'augur', info: 'Satellite passes reveal the whole map for 10s every 30s' },
  cyberops:  { name: 'Cyber ops center', age: 4, cat: 'intel', spy: true, cost: 700, draw: 3, next: 'whisper', info: 'Hackers reveal every enemy building for 10s, every 40s' },
  radar:     { name: 'Radar station', age: 4, cat: 'intel', watch: true, cost: 300, draw: 2, next: 'vigil', info: 'Always reveals everything on your half of the map, out to the middle. Short reach, but never blinks' },
  rws:       { name: 'Remote weapon station', age: 4, cat: 'defense', cost: 800, hp: 2400, next: 'bastion',
               weapons: [{ name: 'Remote MG', type: 'pierce', dmg: 14, pen: 30, range: 220, cd: 0.15, proj: 'bullet' }] },
  atgmnest:  { name: 'ATGM nest', age: 4, cat: 'defense', cost: 900, hp: 2200, next: 'lanceshrine',
               weapons: [{ name: 'Guided missiles', type: 'pen', dmg: 700, pen: 750, range: 340, cd: 4.5, proj: 'rocket' }] },
  sph:       { name: 'Artillery battery', age: 4, cat: 'defense', cost: 1600, hp: 2000, next: 'choirbat', arty: true,
               weapons: [{ name: '155 mm guns', type: 'blast', dmg: 260, pen: 110, range: 774, minRange: 120, cd: 6, splash: 58, proj: 'shell' }] },
  hardfort:  { name: 'Hardened fortress', age: 4, cat: 'defense', cost: 3200, hp: 14000, next: 'citadel', fort: true,
               weapons: [{ name: 'Weapon stations', type: 'pierce', dmg: 16, pen: 30, range: 230, cd: 0.1, proj: 'bullet' },
                         { name: 'Missile turret', type: 'pen', dmg: 700, pen: 750, range: 340, cd: 4, proj: 'rocket' },
                         { name: 'CIWS', type: 'aa', dmg: 40, pen: 60, range: 300, cd: 0.15, proj: 'bullet', air: true, airOnly: true }] },
  barrier:   { name: 'Barrier wall', age: 4, cat: 'wall', cost: 600, hp: 9000, armor: 300, next: 'bastionwall' },
  samsite:   { name: 'SAM site', age: 4, cat: 'defense', cost: 700, hp: 1600, next: 'warding',
               weapons: [{ name: 'Surface-to-air missile', type: 'aa', dmg: 500, pen: 300, range: 420, cd: 3, proj: 'rocket', air: true, airOnly: true }] },
  smartmines:{ name: 'Smart mines', age: 4, cat: 'mine', cost: 400, next: 'pyremines', mine: { type: 'pen', dmg: 2700, pen: 700, splash: 26 } },
  deflab:    { name: 'Weapons lab', age: 4, cat: 'support', cost: 800, draw: 3, family: 'armory', next: 'relicforge' },
  tcenter:   { name: 'Training center', age: 4, cat: 'support', cost: 700, draw: 3, family: 'drill', next: 'sermon' },
  logistics: { name: 'Logistics command', age: 4, cat: 'support', cost: 700, draw: 3, family: 'treasury', next: 'exchequer' },
  defcommand:{ name: 'Defense command', age: 4, cat: 'support', cost: 800, draw: 3, family: 'bastion', next: 'sanctum' },
  powerplant:{ name: 'Power plant', age: 4, cat: 'econ', cost: 350, supply: 14, next: 'fusion' },
  refinery:  { name: 'Refinery', age: 4, cat: 'econ', cost: 450, draw: 2, income: 6, next: 'relicfoundry' },
  // Age 5 (Techgothic)
  cloister:  { name: 'Warden cloister', age: 5, cat: 'spawner', unit: 'warden', cost: 1000, draw: 4 },
  chapter:   { name: 'Litany chapter', age: 5, cat: 'spawner', unit: 'litany', cost: 1200, draw: 4 },
  reliquary: { name: 'Lance reliquary', age: 5, cat: 'spawner', unit: 'lance', cost: 1300, draw: 5 },
  foundry:   { name: 'Choir foundry', age: 5, cat: 'spawner', unit: 'choir', cost: 3000, draw: 8 },
  ossuaryworks: { name: 'Ossuary works', age: 5, cat: 'spawner', unit: 'ossuary', cost: 4800, draw: 10 },
  sepulchrevault: { name: 'Sepulchre vault', age: 5, cat: 'spawner', unit: 'sepulchre', cost: 4800, draw: 10 },
  roost:     { name: 'Cherub roost', age: 5, cat: 'spawner', unit: 'cherub', cost: 3600, draw: 8 },
  requiemnave: { name: 'Requiem nave', age: 5, cat: 'spawner', unit: 'requiem', cost: 4800, draw: 9 },
  eyrie:     { name: 'Seraph eyrie', age: 5, cat: 'spawner', unit: 'seraph', cost: 5000, draw: 9 },
  hosannachancel: { name: 'Hosanna chancel', age: 5, cat: 'spawner', unit: 'hosanna', cost: 3400, draw: 8 },
  mercyshrine: { name: 'Mercy shrine', age: 5, cat: 'spawner', special: 'heal', unit: 'anointer', keep: 3, cost: 1400, draw: 4 },
  cantoria:  { name: 'Cantoria', age: 5, cat: 'spawner', special: 'aura', unit: 'cantor', keep: 2, cost: 1300, draw: 4 },
  anchorhold: { name: 'Anchorhold', age: 5, cat: 'spawner', special: 'mage', unit: 'anchorite', cost: 1500, draw: 5 },
  augur:     { name: 'Augur spire', age: 5, cat: 'intel', sat: true, cost: 1800, draw: 5, info: 'Seers reveal the whole map for 14s every 30s' },
  whisper:   { name: 'Whisper cloister', age: 5, cat: 'intel', spy: true, cost: 1400, draw: 4, info: 'Whisperers reveal every enemy building for 10s, every 40s' },
  vigil:     { name: 'Vigil mast', age: 5, cat: 'intel', watch: true, cost: 600, draw: 3, info: 'Always reveals everything on your half of the map, out to the middle. Short reach, but never blinks' },
  bastion:   { name: 'Bastion shrine', age: 5, cat: 'defense', cost: 2000, hp: 5000,
               weapons: [{ name: 'Bastion litany', type: 'energy', dmg: 60, pen: 150, range: 240, cd: 0.3, proj: 'beam' }] },
  lanceshrine: { name: 'Lance shrine', age: 5, cat: 'defense', cost: 2000, hp: 8000,
               weapons: [{ name: 'Shrine lance', type: 'energy', dmg: 2000, pen: 1500, range: 360, cd: 3.5, proj: 'beam' }] },
  choirbat:  { name: 'Choir battery', age: 5, cat: 'defense', cost: 3200, hp: 4000, arty: true,
               weapons: [{ name: 'Choir salvo', type: 'blast', dmg: 520, pen: 260, range: 990, minRange: 150, cd: 7, splash: 72, proj: 'shell' }] },
  citadel:   { name: 'Citadel bastion', age: 5, cat: 'defense', cost: 6400, hp: 32000, fort: true,
               weapons: [{ name: 'Litany batteries', type: 'energy', dmg: 70, pen: 160, range: 260, cd: 0.15, proj: 'beam' },
                         { name: 'Judgement lance', type: 'energy', dmg: 1700, pen: 1500, range: 360, cd: 4, proj: 'beam' }] },
  bastionwall: { name: 'Bastion wall', age: 5, cat: 'wall', cost: 1300, hp: 20000, armor: 900 },
  warding:   { name: 'Warding spire', age: 5, cat: 'defense', cost: 1600, hp: 3200,
               weapons: [{ name: 'Warding halo', type: 'aa', dmg: 900, pen: 500, range: 460, cd: 2.5, proj: 'beam', air: true, airOnly: true }] },
  // Strategic strikes: hit the enemy base, or any spot the player marks (strike orders). Each has a counter (flak and fighters, missile defense, the Aegis veil).
  // GEP 2026-12-26: "Strike buildings are too strong, increase their cost by 10times, increase the building time by 5 and the base
  // "reload" by 2", then on the price: "go for 5 times, but also limit it to 5 buildings per player" (MAX_STRIKE). So they no longer
  // follow the build-time curve (buildTime): theirs is written out, five times what the curve gave them at their old price (1600,
  // 3600, 6500 Material). What weighs buildings by their price counts them at a fifth (stakeOf).
  bomberwing: { name: 'Strategic bomber wing', age: 3, cat: 'strike', cost: 8000, buildTime: 99, draw: 5, unit: 'stratbomber', count: 2, next: 'icbmsilo', info: 'Every 140s, 2 heavy bombers fly straight to the enemy base and each lays 3 bombs in line across its buildings, or side by side across the spot you mark. Each bomb sinks every ship and submarine in its blast. Countered by flak and fighters.' },
  icbmsilo:   { name: 'ICBM silo', age: 4, cat: 'strike', cost: 18000, buildTime: 119, draw: 8, next: 'orbital', aimR: 110, strike: { kind: 'icbm', cycle: 220, dmg: 9000, pen: 3000, splash: 110, flight: 14, hqFrac: 0.2 }, info: 'Every 220s, launches a nuclear missile at the most valuable enemy target, or at the spot you mark. 5 hits destroy a full-health HQ. Sinks every ship and submarine in its blast. Countered by missile defense.' },
  orbital:    { name: 'Orbital lance array', age: 5, cat: 'strike', cost: 32500, buildTime: 134, draw: 12, aimR: 130, strike: { kind: 'orbital', cycle: 200, dmg: 6000, pen: 4000, splash: 70, shots: 3, spread: 60, charge: 4, hqFrac: 1 / 9 }, info: 'Every 200s, calls down 3 orbital lances after a 4s targeting warning, on the most valuable enemy target or the spot you mark. 3 strikes destroy a full-health HQ. Each lance sinks every ship and submarine in its blast. Countered by the Aegis veil.' },
  // Their counters guard a ring around them, about a third of a base each (GEP 2026-12-18: the build grid is 416 x 506, a third of
  // it is a circle of radius 150), so a base needs several, placed where they count; selecting one shows its ring (coverR).
  // GEP 2026-12-21: the Aegis veil 30% larger (radius 195, over half a base), and it stops enemy shots from outside its dome too
  // (veilShot): ranged fire can wear it down and break it, which opens the way for the strikes it holds off.
  // GEP 2026-12-24: twice that ring (radius 390, nearly the whole base from its middle) at the same price and Energy.
  abm:        { name: 'Missile defense battery', age: 4, cat: 'defense', cost: 1600, hp: 2400, next: 'veilgen', abm: { chance: 0.75, reload: 20, radius: 150 },
                weapons: [{ name: 'Point-defense missiles', type: 'aa', dmg: 160, pen: 200, range: 300, cd: 2, proj: 'rocket', air: true, airOnly: true }], info: 'Shoots down ICBMs headed into the ring around it, radius 150, about a third of your base (75% per battery, 20s reload). Also fires at aircraft.' },
  veilgen:    { name: 'Aegis veil generator', age: 5, cat: 'defense', cost: 3000, draw: 6, hp: 4000, shield: { hp: 40000, radius: 390, regen: 1000, delay: 8 },
                weapons: [{ name: 'Veil discharge', type: 'aa', dmg: 300, pen: 600, range: 320, cd: 2, proj: 'beam', air: true, airOnly: true }], info: 'Projects a veil dome over the ring around it, radius 390, nearly your whole base when it stands in the middle. It absorbs orbital lances, missiles, bombs and enemy shots fired from outside the dome until it breaks (one veil holds a full volley from two lance arrays), and recharges after 8s without hits. Enemies who come inside the dome fire freely.' },
  // Counter-artillery (GEP 2026-12-24: "a new defensive building from age 4, counter artillery, it protects an area from artillery
  // attacks by destroying the artillery shell ... The weapon will not have 100% success rate, and it should also have a reload every
  // X seconds, so it would make sense to build more"). They fire at shells alone (ramStep): no weapons entry, so nothing takes them
  // for a gun against units or aircraft. Each race has its own ("different variants for all 4 races, based on their theme": Elves
  // "more magic oriented", Dwarves "using explosives", Orcs "something else"), about as good as each other (tools/ram-check.js).
  // ram: chance a try brings the shell down, shots: tries before it reloads, gap: seconds between two, reload: seconds to a full
  // magazine, radius: its ring (GEP 2026-12-28: twice as wide, it was 150 and 175). each: the tries come back one by one, not all at the end of the reload. blast: a shell it hits goes
  // off and takes the enemy shells within this distance with it. howl: one try goes at every shell coming down in the ring.
  cram:       { name: 'C-RAM battery', age: 4, race: 'human', cat: 'defense', cost: 1000, hp: 1800, next: 'skylantern', ram: { kind: 'gun', chance: 0.6, shots: 3, gap: 0.35, reload: 12, radius: 300 } },
  skylantern: { name: 'Skyward lantern', age: 5, race: 'human', cat: 'defense', cost: 2000, hp: 3600, ram: { kind: 'laser', chance: 0.7, shots: 6, gap: 0.3, reload: 12, radius: 350 } },
  howlhorns:  { name: 'Howling horns', age: 4, race: 'orc', base: 'cram', cat: 'defense', cost: 1000, hp: 2100, next: 'bloodbellow', ram: { kind: 'horn', howl: true, chance: 0.5, shots: 3, gap: 0.8, reload: 11, radius: 300 } },
  bloodbellow:{ name: 'Bloodbellow', age: 5, race: 'orc', base: 'skylantern', cat: 'defense', cost: 2000, hp: 4200, ram: { kind: 'horn', howl: true, chance: 0.6, shots: 6, gap: 0.5, reload: 10, radius: 350 } },
  moonglass:  { name: 'Moonglass ward', age: 4, race: 'elf', base: 'cram', cat: 'defense', cost: 1000, hp: 1500, next: 'starcatcher', ram: { kind: 'magic', each: true, chance: 0.65, shots: 3, gap: 0.35, reload: 20, radius: 300 } },
  starcatcher:{ name: 'Starcatcher', age: 5, race: 'elf', base: 'skylantern', cat: 'defense', cost: 2000, hp: 3000, ram: { kind: 'magic', each: true, chance: 0.75, shots: 5, gap: 0.3, reload: 20, radius: 350 } },
  skyburst:   { name: 'Skyburst battery', age: 4, race: 'dwarf', base: 'cram', cat: 'defense', cost: 1000, hp: 2000, next: 'coreburst', ram: { kind: 'charge', blast: 45, chance: 0.55, shots: 3, gap: 0.45, reload: 12, radius: 300 } },
  coreburst:  { name: 'Coreburst battery', age: 5, race: 'dwarf', base: 'skylantern', cat: 'defense', cost: 2000, hp: 4000, ram: { kind: 'charge', blast: 60, chance: 0.6, shots: 6, gap: 0.4, reload: 12, radius: 350 } },
  pyremines: { name: 'Pyre mines', age: 5, cat: 'mine', cost: 900, mine: { type: 'blast', dmg: 6000, pen: 1500, splash: 30, burn: true } },
  relicforge:{ name: 'Relic forge', age: 5, cat: 'support', cost: 1600, draw: 4, family: 'armory' },
  sermon:    { name: 'Sermon tower', age: 5, cat: 'support', cost: 1400, draw: 4, family: 'drill' },
  exchequer: { name: 'Tithe exchequer', age: 5, cat: 'support', cost: 1400, draw: 4, family: 'treasury' },
  sanctum:   { name: 'Bastion sanctum', age: 5, cat: 'support', cost: 1600, draw: 4, family: 'bastion' },
  fusion:    { name: 'Fusion shrine', age: 5, cat: 'econ', cost: 700, supply: 20 },
  relicfoundry: { name: 'Relic foundry', age: 5, cat: 'econ', cost: 900, draw: 3, income: 9 }
};
// The Vesper plasma cannon (GEP 2026-12-18): the Age 4 super gun of the strike group, beside the orbital lance array. Like the
// array it strikes anywhere on the map, but from the ground: every cycle it throws a salvo of 3 plasma bolts (one each `gap`
// seconds) in a towering arc, each landing anywhere within `spread` of the mark, so their blasts fill a ring half again as wide
// as the lances' (aimR 195 against 130). The Aegis veil is its counter: it catches each bolt where the arc meets its dome.
BUILDINGS.plasmacannon = { name: 'Vesper plasma cannon', age: 5, cat: 'strike', cost: 32500, buildTime: 134, draw: 12, aimR: 195, strike: { kind: 'plasma', cycle: 150, dmg: 5500, pen: 3500, splash: 70, shots: 3, spread: 125, gap: 0.8, hqFrac: 1 / 9 },
  info: 'Every 150s, fires a salvo of 3 plasma bolts in a towering arc at the most valuable enemy target or the spot you mark. Each bolt lands anywhere inside a ring half again as wide as the orbital lances\' and leaves the ground burning. 9 hits destroy a full-health HQ. Each bolt sinks every ship and submarine in its blast. Countered by the Aegis veil, which catches the bolts on its dome.' };

// ---------- line works (GEP 2026-12-16: more defensive options in the Walls tab) ----------
// Each takes one wall-line tile, like a wall segment, but none of them blocks the lane: enemies cross it, and it works on them
// while they do (lineWorks). Three families run through the Ages beside the walls, and an Age-up converts each one to its
// next-Age equivalent, keeping its level, like every other building:
//   ditch: enemy ground units crossing the tile slow down by how they move (slow: foot, horse, wheeled, tracked, walker; the
//          share of their speed left). pin: a moat or tank ditch also keeps them from fighting while they are down in it.
//   post:  its own crew of post.n soldiers of post.unit (a lost one replaced every post.every seconds) holds it: cover from
//          gunfire (cover: the share of a hit that gets through; blasts get through half of what cover stops), height on a motte
//          (high: range). Enemies climbing through it slow down a little.
//   trap:  hurts enemy ground units inside it: stakes impale riders once and break their charge (hit), barbed wire tangles
//          soldiers and tanks crush it (crush: seconds a tank needs), thorns burn whatever is in them (dot: damage per second);
//          a claymore belt fires a fan of steel at soldiers coming at the line (burst), then its crew lays a new one.
//   ward:  the Age 4 work is a pylon whose small energy dome over itself and the line either side of it (GEP) soaks up all damage
//          to everything of yours under it until it breaks, and recharges after `delay` seconds without hits.
// Ditches, posts and traps are earthworks, wire and hidden charges: no one can target them, only blasts wear them down.
// The ward pylon is a machine: it can be shot, once its own dome is down.
const LINE_WORKS = {
  // Age 1. GEP asked for "mottes": read as moats (a water ditch), and the Age 1 fighting post is a motte too (a raised earth mound).
  moat:      { name: 'Moat', age: 1, cat: 'wall', line: 'ditch', cost: 90, hp: 1600, armor: 4, next: 'fosse', slow: [0.3, 0.25, 0.2, 0.35, 0.5], pin: true,
               info: 'A water ditch across the lane line. Enemy soldiers and riders crossing it wade at a third of their speed and cannot fight until they are out. Cannot be targeted; only blasts fill it in.' },
  motte:     { name: 'Motte', age: 1, cat: 'wall', line: 'post', cost: 150, hp: 1600, armor: 4, next: 'redoubt', post: { n: 3, unit: 'archer', every: 10, cover: 0.6, high: 1.2 }, slow: [0.7, 0.6, 0.5, 0.8, 0.9],
               info: 'A raised earth mound with a timber breastwork and its own crew of 3 archers (a new one every 10s while a place is empty). They never leave it: +20% range from the height, and 40% less damage from arrows. Cannot be targeted; only blasts wreck it.' },
  stakes:    { name: 'Stake field', age: 1, cat: 'wall', line: 'trap', cost: 70, hp: 1000, armor: 4, next: 'frise', slow: [0.7, 0.3, 0.5, 0.9, 1],
               hit: { name: 'Sharpened stakes', type: 'pierce', dmg: 70, pen: 8, brace: 3 },
               info: 'Sharpened stakes angled at the enemy. Riders that cross are impaled once (x3 against cavalry), lose their charge and slow to a walk; soldiers pick their way through slowly. Cannot be targeted.' },
  // Age 2
  fosse:     { name: 'Fosse', age: 2, cat: 'wall', line: 'ditch', cost: 150, hp: 2400, armor: 12, next: 'tankditch', slow: [0.35, 0.28, 0.18, 0.3, 0.45], pin: true,
               info: 'A dry ditch with a steep stone-faced wall. Enemy soldiers and riders scramble across at a third of their speed and cannot fight until they are out; gun carriages and engines barely move. Cannot be targeted; only blasts fill it in.' },
  redoubt:   { name: 'Redoubt', age: 2, cat: 'wall', line: 'post', cost: 230, hp: 2400, armor: 12, next: 'trench', post: { n: 3, unit: 'musketeer', every: 11, cover: 0.5 }, slow: [0.65, 0.55, 0.45, 0.8, 0.9],
               info: 'A square earthwork with a firing step and its own crew of 3 musketeers (a new one every 11s while a place is empty). They never leave it: 50% less damage from gunfire (25% from blasts). Cannot be targeted; only blasts wreck it.' },
  frise:     { name: 'Chevaux-de-frise', age: 2, cat: 'wall', line: 'trap', cost: 110, hp: 1500, armor: 12, next: 'wire', slow: [0.5, 0.25, 0.5, 0.95, 1],
               hit: { name: 'Spiked beams', type: 'pierce', dmg: 90, pen: 8, brace: 3 },
               info: 'Timber beams bristling with iron-tipped spikes. Riders that cross are impaled once (x3 against cavalry), lose their charge and slow to a walk; soldiers climb over at half speed. Cannot be targeted.' },
  // Age 3
  tankditch: { name: 'Anti-tank ditch', age: 3, cat: 'wall', line: 'ditch', cost: 220, hp: 3200, armor: 20, next: 'hedgehogs', slow: [0.45, 0.3, 0.12, 0.18, 0.4], pin: true,
               info: 'A deep ditch with concrete teeth. Tanks and trucks nose down into it at a crawl and cannot fire until they climb out; soldiers scramble across at half speed. Cannot be targeted; only blasts fill it in.' },
  trench:    { name: 'Trenches', age: 3, cat: 'wall', line: 'post', cost: 320, hp: 3200, armor: 20, next: 'foxholes', post: { n: 4, unit: 'rifleman', every: 12, cover: 0.4 }, slow: [0.6, 0.5, 0.4, 0.8, 0.9],
               info: 'Sandbagged trenches with their own crew of 4 riflemen (a new one every 12s while a place is empty). They hold the line: 60% less damage from gunfire (30% from blasts). Cannot be targeted; only blasts wreck it.' },
  wire:      { name: 'Barbed wire', age: 3, cat: 'wall', line: 'trap', cost: 150, hp: 2000, armor: 20, next: 'claymores', slow: [0.25, 0.2, 0.5, 1, 1], crush: 2,
               info: 'Coils of barbed wire. Soldiers caught in it slow to a quarter of their speed and riders to a fifth, right in front of your guns. Tanks roll over it and flatten it in a few seconds. Cannot be targeted.' },
  // Age 4
  hedgehogs: { name: 'Tank-trap belt', age: 4, cat: 'wall', line: 'ditch', cost: 500, hp: 6000, armor: 60, next: 'mire', slow: [0.6, 0.4, 0.1, 0.15, 0.35],
               info: 'Steel hedgehogs and concrete blocks. Tanks and vehicles must grind through at a crawl (a tenth of their speed for wheels), right in front of your missiles. Infantry slips through at 60%. Cannot be targeted.' },
  foxholes:  { name: 'Fighting positions', age: 4, cat: 'wall', line: 'post', cost: 700, hp: 6000, armor: 60, next: 'wardpylon', post: { n: 4, unit: 'mechinf', every: 12, cover: 0.3 }, slow: [0.6, 0.5, 0.4, 0.8, 0.9],
               info: 'Sandbag pits and gabion walls with their own crew of 4 mechanized infantry (a new one every 12s while a place is empty). They hold the line: 70% less damage from gunfire (35% from blasts). Cannot be targeted; only blasts wreck it.' },
  claymores: { name: 'Claymore belt', age: 4, cat: 'wall', line: 'trap', cost: 420, hp: 2500, armor: 20, next: 'thorns',
               burst: { name: 'Claymore', type: 'pierce', dmg: 750, pen: 30, range: 80, charges: 3, rearm: 12 },
               info: 'Directional mines facing the enemy. When soldiers or riders come at the line, a claymore fires a fan of steel balls through everyone in front of it (useless against armor). 3 charges; the crew lays a new one every 12s. Cannot be targeted.' },
  // Age 5 (original names; GEP: "small energy shields covering their own tile and the adjacent")
  mire:      { name: 'Grave mire', age: 5, cat: 'wall', line: 'ditch', cost: 1100, hp: 10000, armor: 150, slow: [0.3, 0.3, 0.25, 0.25, 0.3], pin: true,
               info: 'Hallowed grave-soil sown with gravity anchors. Everything that walks or rolls into it sinks to a crawl and cannot fight until it is out. Cannot be targeted.' },
  wardpylon: { name: 'Ward pylon', age: 5, cat: 'wall', line: 'ward', cost: 1400, draw: 4, hp: 4000, armor: 400, ward: { hp: 13500, r: 64, regen: 800, delay: 6 },
               info: 'Throws a small energy dome over itself and the ground either side of it: it soaks up all damage to your soldiers, walls and the pylon under it until it breaks (13500), then recharges after 6s without hits.' },
  thorns:    { name: 'Ember thorns', age: 5, cat: 'wall', line: 'trap', cost: 1000, hp: 10000, armor: 150, slow: [0.35, 0.3, 0.45, 0.7, 0.8],
               dot: { name: 'Ember thorns', type: 'energy', dmg: 120, pen: 1500, burn: true },
               info: 'Iron thorn-hedges that glow like embers. Anything caught in them slows down and burns (120 damage per second, through any plate); soldiers are cut down. Cannot be targeted.' }
};
Object.assign(BUILDINGS, LINE_WORKS);

// Support buildings: base effect, upgrade effect per level, and doctrines bought one by one (each pick costs more).
// Buffs never stack across buildings of the same kind: each stat takes that kind's best building (penalties still apply), GEP
// round 11. Different kinds (armory, drill, treasury, bastion) add up, GEP 2026-12-15.
// Each Age unlocks extra doctrines (minAge) that fit its technology, so every family offers several playstyles (GEP round 13).
// Each kind has 15 doctrines (the defense school 21) and its upgrades open in equal fifths, one per Age (GEP 2026-12-19), every
// doctrine adoptable by Age 5 (GEP 2026-12-21): see SUP_LV_AGE below. minAge spreads them: 3 new ones each Age (the defense
// school 4, and 5 in Age 5), each Age's set spread over the unit kinds it fields.
// No kind of unit is left behind (GEP 2026-12-21 "make sure a specific is not over, or under upgraded"; "increase the options
// for the rest"): infantry, riders, vehicles and tanks get doctrines of their own as strong as the aircraft ones, one more each
// Age a kind fights in, and melee units take range bonuses as damage (modsFor). Artillery units take their class's doctrines
// (infantry or vehicles) as well as the artillery ones, so the artillery ones are small (GEP chose the trim). tools/support-audit.js
// checks every Age.
// fx keys: dmg, hp, rate (spawn speed), pen, armor, range, speed (march), rof (fire rate), regen (HP/s share), siege (vs buildings),
//          defDmg / defHp / defRange / defRof / defArmor / defAir (defenses and walls), artyRange (artillery defenses), mineDmg, hqHp,
//          shield (Aegis veil strength), abm (interception chance, missile defense and counter-artillery), build (construction speed), repair (buildings HP/s share),
//          strikeRate (strikes launch sooner), strikeDmg (strike damage), strikeEvade (enemy missile defense misses more, bombers
//          tougher), strikeVeil (strikes drain veils faster), veilRegen (veils recharge faster and sooner), veilGun (veils take less
//          from enemy gunfire),
//          income / supply (shares), trade (Material/s per Age), interest (share of banked Material per s),
//          upCost / ageCost (discounts), refund (extra sell refund). cls limits to classes ('arty' = artillery units).
const SUPPORT = {
  armory: { base: { dmg: 0.10 }, upgrade: { dmg: 0.05 }, desc: '+10% damage for all units', upText: '+5% damage for all units',
    specs: [
      { minAge: 4, names: [null, null, null, 'Munitions lab', 'Lance-wright'], tag: 'Army', fx: { pen: 0.3 }, text: '+30% penetration for all weapons' },
      { names: ['Armorer', 'Cuirass makers', 'Armor plating', 'Composite armor', 'Sanctified plate'], tag: 'Army', fx: { armor: 0.25, hp: 0.1 }, text: '+25% armor and +10% HP for new units' },
      { minAge: 4, names: [null, null, null, 'Targeting systems', 'Oracle choir'], tag: 'Army', fx: { range: 0.15 }, text: '+15% range for ranged units (artillery: +12%; melee units: +15% damage)' },
      { minAge: 2, names: [null, 'Paper cartridges', 'Autoloaders', 'Fire-control computers', 'Litany cadence'], tag: 'Army', fx: { rof: 0.15 }, text: '+15% fire rate for new units' },
      { minAge: 5, names: [null, null, null, null, 'Breach relics'], tag: 'Siege', fx: { siege: 0.3 }, text: 'Units deal +30% damage to buildings' },
      { minAge: 2, names: [null, 'Envelope makers', 'Aero engines', 'Avionics', 'Seraphic wings'], tag: 'Air', fx: { cls: ['air'], dmg: 0.25, hp: 0.15 }, text: 'Aircraft: +25% damage, +15% HP' },
      { names: ['Barding smiths', 'Remount depot', 'Tank arsenal', 'Armor depot', 'Ossuary forge'], tag: 'Armor', fx: { cls: ['cav', 'veh', 'arm'], dmg: 0.2, armor: 0.2 }, text: 'Cavalry, vehicles and tanks: +20% damage, +20% armor' },
      // Age 2+: guns, engines and shells (Gunpowder names first)
      { minAge: 2, names: [null, 'Gunner\'s quadrants', 'Forward observers', 'Counter-battery radar', 'Seer-guided shells'], tag: 'Artillery', fx: { cls: ['arty'], range: 0.12 }, text: 'Artillery units: +12% range' },
      { minAge: 3, names: [null, null, 'Heavy armor works', 'Composite armor lab', 'Hallowed plating'], tag: 'Armor', fx: { cls: ['veh', 'arm'], armor: 0.25, hp: 0.25 }, text: 'Vehicles and tanks: +25% armor, +25% HP' },
      { minAge: 4, names: [null, null, null, 'Guided munitions', 'Psalm-guided munitions'], tag: 'Artillery', fx: { cls: ['arty'], dmg: 0.1 }, text: 'Artillery units: +10% damage' },
      { minAge: 3, names: [null, null, 'Self-sealing tanks', 'Stealth coatings', 'Shroud veils'], tag: 'Air', fx: { cls: ['air'], hp: 0.25, armor: 0.2 }, text: 'Aircraft: +25% HP, +20% armor' },
      { minAge: 5, names: [null, null, null, null, 'Martyr lances'], tag: 'Infantry', fx: { cls: ['inf', 'hinf'], dmg: 0.3, rof: 0.1 }, text: 'Infantry: +30% damage, +10% fire rate' },
      { minAge: 5, names: [null, null, null, null, 'Ossuary engines'], tag: 'Armor', fx: { cls: ['veh', 'arm'], dmg: 0.3, hp: 0.15, speed: 0.15 }, text: 'Vehicles and tanks: +30% damage, +15% HP, +15% speed' },
      // GEP 2026-12-19: every kind has 15, three for each Age. Infantry armor opens in Age 1 and the infantry speed drill in Age 2
      // (2026-12-21: infantry had one doctrine of its own in Ages 1-2 while riders had three); the aircraft doctrine above waits
      // for the first aircraft (Age 2), and the aircraft armor one opens in Age 3, the first Age of fighters and bombers.
      { names: ['Gambeson makers', 'Buff coats', 'Steel helmets', 'Ceramic body armor', 'Reliquary harness'], tag: 'Infantry', fx: { cls: ['inf', 'hinf'], armor: 0.25, hp: 0.2 }, text: 'Infantry: +25% armor, +20% HP' },
      { minAge: 3, names: [null, null, 'Light machine guns', 'Smart rifle sights', 'Hymn-bore rifles'], tag: 'Infantry', fx: { cls: ['inf', 'hinf'], dmg: 0.2, range: 0.1 }, text: 'Infantry: +20% damage, +10% range (mortars: +8%; melee: +10% more damage)' }
    ] },
  drill: { base: { rate: 0.10 }, upgrade: { rate: 0.05 }, desc: '+10% spawn speed', upText: '+5% spawn speed',
    specs: [
      { minAge: 3, names: [null, null, 'Conscription', 'Rapid deployment', 'Mass oath'], tag: 'Army', fx: { rate: 0.25, hp: -0.1 }, text: '+25% spawn speed, -10% HP' },
      { names: ['Veterans', 'Old guard', 'Elite training', 'Special forces', 'Ascended'], tag: 'Army', fx: { hp: 0.15, dmg: 0.05 }, text: '+15% HP and +5% damage for new units' },
      { names: ['Cavalry school', 'Riding academy', 'Armored school', 'Aviation school', 'Engine sanctum'], tag: 'Armor', fx: { cls: ['cav', 'veh', 'arm', 'air'], dmg: 0.2, hp: 0.2 }, text: '+20% damage and HP for cavalry, vehicles, armor and aircraft' },
      { names: ['Shield wall', 'Line drill', 'Infantry school', 'Ranger course', 'Oath of iron'], tag: 'Infantry', fx: { cls: ['inf', 'hinf'], dmg: 0.2, hp: 0.2 }, text: 'Infantry: +20% HP, +20% damage' },
      { minAge: 4, names: [null, null, null, 'Rapid transit', 'Pilgrim roads'], tag: 'Army', fx: { speed: 0.15 }, text: '+15% movement speed for new units' },
      { minAge: 3, names: [null, null, 'Field hospital', 'Combat medics', 'Rite of mending'], tag: 'Army', fx: { regen: 0.008 }, text: 'Units heal 0.8% of their HP per second' },
      { minAge: 5, names: [null, null, null, null, 'Fabricator rites'], tag: 'Logistics', fx: { build: 0.35 }, text: 'Buildings are built 35% faster' },
      { minAge: 5, names: [null, null, null, null, 'Cog-thrall menders'], tag: 'Logistics', fx: { repair: 0.003 }, text: 'Buildings (not the HQ) repair 0.3% HP per second' },
      { minAge: 2, names: [null, 'Flying columns', 'Blitz doctrine', 'Maneuver warfare', 'Crusade doctrine'], tag: 'Armor', fx: { cls: ['cav', 'veh', 'arm'], speed: 0.3, dmg: 0.2 }, text: 'Cavalry, vehicles and tanks: +30% speed, +20% damage' },
      { minAge: 2, names: [null, 'Aeronaut school', 'Flight school', 'Top-gun program', 'Seraph novitiate'], tag: 'Air', fx: { cls: ['air'], rof: 0.2, speed: 0.15 }, text: 'Aircraft: +20% fire rate, +15% speed' },
      { minAge: 4, names: [null, null, null, 'Fire mission drills', 'Cannon litanies'], tag: 'Artillery', fx: { cls: ['arty'], rof: 0.1 }, text: 'Artillery units: +10% fire rate' },
      { minAge: 4, names: [null, null, null, 'Combined arms', 'Holy combined host'], tag: 'Army', fx: { dmg: 0.06, hp: 0.06, speed: 0.06 }, text: 'All units: +6% damage, HP and speed' },
      { minAge: 2, names: [null, 'Skirmisher drill', 'Infiltration tactics', 'Air assault school', 'Zealot vows'], tag: 'Infantry', fx: { cls: ['inf', 'hinf'], speed: 0.2, hp: 0.2 }, text: 'Infantry: +20% speed, +20% HP' },
      { minAge: 5, names: [null, null, null, null, 'Rapture wings'], tag: 'Air', fx: { cls: ['air'], dmg: 0.3 }, text: 'Aircraft: +30% damage' },
      { minAge: 3, names: [null, null, 'Radio nets', 'Battle networks', 'Psalm-link'], tag: 'Army', fx: { rof: 0.1, range: 0.05 }, text: 'All units: +10% fire rate, +5% range (artillery: +4%; melee: +5% damage)' }
    ] },
  // Economy (GEP round 13): income, supply, discounts and other ways to turn Material into more Material
  treasury: { base: { income: 0.10 }, upgrade: { income: 0.05 }, desc: '+10% Material income', upText: '+5% Material income',
    specs: [
      { names: ['Tax collectors', 'Excise men', 'Revenue service', 'Fiscal analytics', 'Tithe-takers'], tag: 'Economy', fx: { income: 0.2 }, text: '+20% Material income' },
      { minAge: 3, names: [null, null, 'Fuel depots', 'Power grid', 'Reactor shrines'], tag: 'Logistics', fx: { supply: 0.3 }, text: '+30% Manpower/Energy supply' },
      { minAge: 2, names: [null, 'Manufactories', 'Mass production', 'Industrial robotics', 'Forge litanies'], tag: 'Economy', fx: { upCost: 0.15 }, text: 'Upgrades cost 15% less' },
      { names: ['Royal treasury', 'Crown bank', 'War bonds', 'Sovereign fund', 'Holy exchequer'], tag: 'Economy', fx: { ageCost: 0.15 }, text: 'The next Age costs 15% less' },
      { minAge: 4, names: [null, null, null, 'Investment funds', 'Vault of ages'], tag: 'Economy', fx: { interest: 0.004 }, text: 'Banked Material earns 0.4% per second (up to 2/s per Age)' },
      { names: ['Merchant road', 'Canal network', 'Rail network', 'Global trade', 'Pilgrim trade'], tag: 'Economy', fx: { trade: 1.5 }, text: '+1.5 Material/s per Age' },
      { minAge: 5, names: [null, null, null, null, 'Reclamation rites'], tag: 'Economy', fx: { refund: 0.3 }, text: 'Selling refunds 80% instead of 50%' },
      { minAge: 2, names: [null, 'Division of labour', 'Assembly lines', 'Automated factories', 'Fabricator choirs'], tag: 'Logistics', fx: { build: 0.3, upCost: 0.1 }, text: 'Buildings are built 30% faster, upgrades cost 10% less' },
      { minAge: 2, names: [null, 'Victualling board', 'Ration boards', 'Supply chain', 'Penance rations'], tag: 'Logistics', fx: { supply: 0.2, rate: 0.08 }, text: '+20% supply, +8% spawn speed' },
      { minAge: 4, names: [null, null, null, 'Automated mining', 'Deep-core mining'], tag: 'Economy', fx: { income: 0.3 }, text: '+30% Material income' },
      { minAge: 4, names: [null, null, null, 'Arms exports', 'Relic trade'], tag: 'Economy', fx: { refund: 0.2 }, text: 'Selling refunds 70% instead of 50%' },
      { minAge: 5, names: [null, null, null, null, 'Tithe of worlds'], tag: 'Economy', fx: { income: 0.2, supply: 0.2 }, text: '+20% income and +20% supply' },
      { minAge: 5, names: [null, null, null, null, 'Reliquary vaults'], tag: 'Economy', fx: { interest: 0.008 }, text: 'Banked Material earns 0.8% per second (up to 2/s per Age)' },
      { minAge: 3, names: [null, null, 'War industries board', 'Defense contracts', 'Crusade tithes'], tag: 'Economy', fx: { income: 0.15, rate: 0.05 }, text: '+15% Material income, +5% spawn speed' }
    ] },
  // Defense (GEP round 13): building health, weapon damage, range and fire rate, plus mines, the HQ and strike counters
  bastion: { base: { defDmg: 0.10 }, upgrade: { defDmg: 0.04, defHp: 0.04 }, desc: 'Defenses: +10% damage', upText: 'Defenses: +4% damage, defenses and walls +4% HP',
    specs: [
      { names: ['Stonemasons', 'Rampart builders', 'Reinforced concrete', 'Composite revetments', 'Blessed masonry'], tag: 'Defense', fx: { defHp: 0.3 }, text: 'Defenses and walls: +30% HP' },
      { names: ['Engine-wrights', 'Master gunners', 'Gun-laying school', 'Fire-control network', 'Choir of wrath'], tag: 'Defense', fx: { defDmg: 0.25 }, text: 'Defenses: +25% damage' },
      { minAge: 2, names: [null, 'Spyglass watch', 'Rangefinders', 'Radar fire control', 'Starsight wards'], tag: 'Defense', fx: { defRange: 0.15 }, text: 'Defenses and the HQ: +15% range (artillery: +12%)' },
      { names: ['Ready quivers', 'Cartridge boxes', 'Ready racks', 'Belt-fed mounts', 'Litany drums'], tag: 'Defense', fx: { defRof: 0.2 }, text: 'Defenses and the HQ: +20% fire rate' },
      { minAge: 3, names: [null, null, 'Sandbag crews', 'Reactive armor', 'Warded stone'], tag: 'Defense', fx: { defArmor: 0.3 }, text: 'Defenses and walls: +30% armor' },
      { minAge: 4, names: [null, null, null, 'Hardpoint crews', 'Mason-thralls'], tag: 'Defense', fx: { repair: 0.004 }, text: 'Buildings (not the HQ) repair 0.4% HP per second' },
      { names: ['Spike crews', 'Powder miners', 'Minelayers', 'Smart fuzes', 'Hex-mines'], tag: 'Defense', fx: { mineDmg: 0.4 }, text: 'Mines: +40% damage' },
      { minAge: 2, names: [null, 'Fort garrison', 'HQ bunkering', 'Hardened command', 'Citadel wards'], tag: 'Defense', fx: { hqHp: 0.25 }, text: 'HQ: +25% HP' },
      { minAge: 2, names: [null, 'Skyward gunnery', 'Flak doctrine', 'Integrated air defense', 'Seraphic wards'], tag: 'Air', fx: { defAir: 0.5 }, text: 'Anti-air defenses: +50% damage against aircraft' },
      { minAge: 2, names: [null, 'Trace italienne', 'Bunker lines', 'Hardened lines', 'Bastion lines'], tag: 'Defense', fx: { defHp: 0.2, defArmor: 0.2 }, text: 'Defenses and walls: +20% HP, +20% armor' },
      { minAge: 4, names: [null, null, null, 'Counter-battery fire', 'Wrath-guided batteries'], tag: 'Artillery', fx: { artyRange: 0.16 }, text: 'Artillery defenses: +16% range' },
      { minAge: 4, names: [null, null, null, 'Missile shield program', 'Interdiction array'], tag: 'Shield', fx: { abm: 0.1 }, text: 'Missile defense and counter-artillery: +10% interception chance' },
      { minAge: 5, names: [null, null, null, null, 'Aegis lattice'], tag: 'Shield', fx: { shield: 0.3 }, text: 'Aegis veils, the HQ\'s own too: +30% strength' },
      { minAge: 5, names: [null, null, null, null, 'Martyr wards'], tag: 'Defense', fx: { defHp: 0.25, repair: 0.004 }, text: 'Defenses and walls: +25% HP; buildings repair 0.4% HP per second' },
      { minAge: 3, names: [null, null, 'Pillbox crews', 'Overwatch nests', 'Vigil spires'], tag: 'Defense', fx: { defDmg: 0.15, defRof: 0.1 }, text: 'Defenses: +15% damage; defenses and the HQ: +10% fire rate' },
      // Strikes and shields (GEP 2026-12-21: "add options to upgrade the shields and the strike buildings (all of strikes and the
      // massive cannon building) in the building that also upgrades defensive units"). Strikes: the bomber wing, ICBM silo, orbital
      // lance array and Vesper plasma cannon. Shields: the Aegis veil (the Age 5 HQ's own veil too) and missile defense. These come
      // on top of the kind's 15 (the strike ones from the Age strikes arrive, the veil ones in Age 5), so the defense school opens
      // 4 doctrines an Age and 5 in Age 5, all 21 by then.
      { minAge: 3, names: [null, null, 'Bomber command', 'Launch readiness', 'Wrath synod'], tag: 'Strike', fx: { strikeRate: 0.15 }, text: 'Strikes (bomber wings, ICBMs, orbital lances, the plasma cannon): launch 15% sooner' },
      { minAge: 3, names: [null, null, 'Blockbuster bombs', 'Enhanced warheads', 'Sunfire reliquaries'], tag: 'Strike', fx: { strikeDmg: 0.2 }, text: 'Strikes: +20% damage (strategic bombers\' bombs too, and the share an HQ takes)' },
      { minAge: 4, names: [null, null, null, 'Penetration aids', 'Phantom choirs'], tag: 'Strike', fx: { strikeEvade: 0.3 }, text: 'Enemy missile defense intercepts your ICBMs 30% less often; strategic bombers +30% HP' },
      { minAge: 5, names: [null, null, null, null, 'Veil-breaker hymns'], tag: 'Strike', fx: { strikeVeil: 0.5 }, text: 'ICBMs, orbital lances and plasma bolts drain an Aegis veil 50% faster' },
      { minAge: 5, names: [null, null, null, null, 'Aegis cantors'], tag: 'Shield', fx: { veilRegen: 0.6 }, text: 'Aegis veils, the HQ\'s own too: recharge 60% faster, starting 5s after the last hit instead of 8s' },
      { minAge: 5, names: [null, null, null, null, 'Bulwark psalms'], tag: 'Shield', fx: { veilGun: 0.4 }, text: 'Aegis veils, the HQ\'s own too: enemy gunfire wears them down 40% slower' }
    ] },
  // Ships (GEP 2026-12-21: "Add a ship support building (similar to the eco etc)"): the fleet's own kind, built on land on a map
  // with a sea (NAVY_B below). Hulls, guns and speed for ships and submarines, the yards, the fishing boats, the support ships,
  // the sea defenses, sonar, the artillery ships' aim, the carriers' decks and the ships' anti-air. Same rules as the others: one
  // per player, 2 levels and 3 new doctrines per Age of the building, and it adds up with the other kinds (the armory's bonuses
  // reach ships too, as they reach aircraft).
  navy: { base: { cls: ['ship', 'sub'], dmg: 0.10 }, upgrade: { cls: ['ship', 'sub'], dmg: 0.04, hp: 0.04 }, desc: 'Ships and submarines: +10% damage', upText: 'Ships and submarines: +4% damage, +4% HP',
    specs: [
      { names: ['Oak hulls', 'Copper sheathing', 'Armor belts', 'Composite hulls', 'Hallowed keels'], tag: 'Fleet', fx: { cls: ['ship', 'sub'], hp: 0.2, armor: 0.15 }, text: 'Ships and submarines: +20% HP, +15% armor' },
      { names: ['Deck crews', 'Gun drill', 'Rangekeepers', 'Combat data systems', 'Broadside litanies'], tag: 'Fleet', fx: { cls: ['ship', 'sub'], rof: 0.15, range: 0.1 }, text: 'Ships and submarines: +15% fire rate, +10% range (artillery ships: +8%)' },
      { minAge: 5, names: [null, null, null, null, 'Tide engines'], tag: 'Fleet', fx: { cls: ['ship', 'sub'], speed: 0.2 }, text: 'Ships and submarines: +20% speed' },
      { minAge: 3, names: [null, null, 'Emergency shipbuilding', 'Modular shipyards', 'Keel-forge rites'], tag: 'Logistics', fx: { seaRate: 0.25 }, text: 'Sea buildings put out their ships 25% faster' },
      { names: ['Fishmongers\' guild', 'Salting houses', 'Cannery fleets', 'Fish-finding sonar', 'Brine tithes'], tag: 'Economy', fx: { fish: 0.3 }, text: 'Fishing buildings bring in 30% more Material' },
      { minAge: 4, names: [null, null, null, 'Automated damage control', 'Mending psalms'], tag: 'Fleet', fx: { shipRegen: 0.01 }, text: 'Ships and submarines mend 1% of their HP per second' },
      { minAge: 5, names: [null, null, null, null, 'Choir of the deep'], tag: 'Fleet', fx: { fleet: 0.3 }, text: 'Support ships: their repairs, wards and spur on nearby ships are 30% stronger' },
      { minAge: 2, names: [null, 'Shore batteries', 'Coastal artillery corps', 'Coastal radar net', 'Tide wardens'], tag: 'Defense', fx: { seaDef: 0.3 }, text: 'Sea defenses: +30% damage' },
      // Age 2+: submarines under the surface, guns that lob shells at the coast
      { minAge: 2, names: [null, 'Masthead lookouts', 'Asdic', 'Towed arrays', 'Abyssal choirs'], tag: 'Submarines', fx: { sonar: 0.4 }, text: 'Lookouts and sonar find submarines 40% further off' },
      { minAge: 2, names: [null, 'Bomb-vessel drill', 'Gunfire spotters', 'Drone spotters', 'Lantern spotters'], tag: 'Artillery', fx: { shipAcc: 0.15 }, text: 'Artillery ships: +15% chance to hit at every range' },
      // Age 3+: carriers and wolfpacks
      { minAge: 3, names: [null, null, 'Flight deck crews', 'Catapult crews', 'Seraph decks'], tag: 'Air', fx: { deck: 0.4 }, text: 'Carriers ready and launch their aircraft 40% faster' },
      { minAge: 3, names: [null, null, 'Wolfpack tactics', 'Silent running', 'Abyssal hunt'], tag: 'Submarines', fx: { cls: ['sub'], dmg: 0.25, speed: 0.15 }, text: 'Submarines: +25% damage, +15% speed' },
      // Age 4+
      { minAge: 4, names: [null, null, null, 'Area air defense', 'Seraphic flak'], tag: 'Air', fx: { seaAir: 0.5 }, text: 'Ships: +50% damage against aircraft' },
      { minAge: 4, names: [null, null, null, 'Carrier strike groups', 'Crusade armada'], tag: 'Fleet', fx: { cls: ['ship', 'sub'], dmg: 0.1, hp: 0.1, speed: 0.1 }, text: 'Ships and submarines: +10% damage, HP and speed' },
      // Age 5
      { minAge: 5, names: [null, null, null, null, 'Wrath of the deep'], tag: 'Fleet', fx: { cls: ['ship', 'sub'], dmg: 0.25 }, text: 'Ships and submarines: +25% damage' }
    ] }
};
const MOD_KEYS = ['dmg', 'hp', 'rate', 'pen', 'armor', 'range', 'speed', 'rof', 'regen', 'siege', 'defDmg', 'defHp', 'build', 'repair',
  'income', 'supply', 'trade', 'interest', 'upCost', 'ageCost', 'refund', 'defRange', 'defRof', 'defArmor', 'defAir', 'artyRange', 'mineDmg', 'hqHp', 'shield', 'abm',
  'strikeRate', 'strikeDmg', 'strikeEvade', 'strikeVeil', 'veilRegen', 'veilGun',
  // the fleet's own (navy): sea buildings' spawn speed, fishing income, ships' self-repair, support ships' strength, sea defenses'
  // damage, sonar reach, artillery ships' hit chance, carrier decks' pace, ships' damage to aircraft
  'seaRate', 'fish', 'shipRegen', 'fleet', 'seaDef', 'sonar', 'shipAcc', 'deck', 'seaAir'];
const CLS_KEYS = ['dmg', 'hp', 'armor', 'speed', 'range', 'rof'];
// Upgrades: up to level 10, each level 40% dearer than the last (GEP round 11).
const MAX_LEVEL = 10, UP_GROWTH = 1.4, MAX_INCOME = 11; // all Material buildings combined (GEP 2026-12-17: 11, was 7)
const MAX_STRIKE = 5; // strike buildings of one player, every kind and Age together (GEP 2026-12-26: "limit it to 5 buildings per player")
// Support buildings (the doctrine kinds and the temple line) open their upgrades in equal fifths, one per Age (GEP
// 2026-12-19 "each age has equal upgrades"): each Age of the building allows 2 more levels (an Age 1 building stops at level 2,
// an Age 5 one reaches 10). Its doctrines are split evenly between the Ages too, and a side can adopt every one of them by Age 5
// (GEP 2026-12-21 "The player should be able to acquire all the upgrades from the upgrade buildings by the age 5. Split all
// option evenly between ages, do not reduce them"): each Age opens the same number of new doctrines (3 of 15; the defense school
// 4 of its 21, and 5 in Age 5; the treasury 2 in Age 3, since its doctrine that raised the pay for kills went on 2026-12-26), and a building of that Age can hold all it has opened (docCap). Doctrines count across all of a
// side's buildings of one kind, so a second building cannot get round the limit.
const SUP_LV_AGE = 2;
function levelCap(b) { return b.def.cat === 'support' ? Math.min(MAX_LEVEL, SUP_LV_AGE * b.age) : MAX_LEVEL; }
// supply: the Manpower/Energy the HQ gives by itself (GEP 2026-12-21: +10 in every Age, was 8/9/10/12/14, as every building
// but the energy makers and walls now draws some: see DRAW_FREE)
const STRUCT = {
  1: { armor: 2, hp: 1800, hqHp: 22500, hqName: 'Keep', base: 5, supply: 18 },
  2: { armor: 6, hp: 2200, hqHp: 27000, hqName: 'Star fort', base: 6, supply: 19 },
  3: { armor: 20, hp: 2700, hqHp: 33000, hqName: 'Command bunker', base: 7, supply: 20 },
  4: { armor: 60, hp: 4200, hqHp: 48000, hqName: 'Command center', base: 10, supply: 22 },
  5: { armor: 150, hp: 6000, hqHp: 66000, hqName: 'Basilica citadel', base: 14, supply: 24 }
};
// GEP 2026-12-21: the Age 5 HQ raises its own Aegis veil, half the size of the one a player could build then (radius 97.5, the HQ
// and what stands right beside it) and as strong. It kept its size when the generator's ring was doubled (GEP 2026-12-24).
// It is the HQ's def.shield, so it works like any veil: strikes, bombs and enemy shots from outside meet its dome, veil doctrines
// strengthen it, and the panel and the view show it (mkStructure, finishAge).
STRUCT[MAX_AGE].veil = Object.assign({}, BUILDINGS.veilgen.shield, { radius: 97.5 });
const HQ_GUN = {
  1: { name: 'Keep archers', type: 'pierce', dmg: 7, pen: 3, range: 130, cd: 1.0, proj: 'arrow' },
  2: { name: 'Fort swivel guns', type: 'pierce', dmg: 9, pen: 8, range: 135, cd: 0.9, proj: 'bullet' },
  3: { name: 'HQ machine guns', type: 'pierce', dmg: 6, pen: 8, range: 140, cd: 0.3, proj: 'bullet' },
  4: { name: 'HQ weapon station', type: 'pierce', dmg: 14, pen: 30, range: 200, cd: 0.2, proj: 'bullet' },
  5: { name: 'Citadel litany', type: 'energy', dmg: 60, pen: 150, range: 230, cd: 0.4, proj: 'beam' }
};

// The races' Age 1 units and walkers are written in the same raw numbers as UNITS (copied, so a second load starts clean).
if (RC) for (const k in RC.RAW) UNITS[k] = JSON.parse(JSON.stringify(RC.RAW[k]));
// ---------- the sea (GEP 2026-12-19): sea buildings and their vessels ----------
// "New sea buildings, the building spots similar to the wall building spots, but adjacent to the water": they stand on the shore
// of every base that has a coast (the Coast map's strait, the island map's sea arms), anywhere their quay meets the water
// (GEP 2026-12-21: "water buildings have to be adjacent/partially on the water"; spotErr). Six lines
// run through the five Ages, all shared by the four races:
//   fishing (econ):   a Material building, the equal of the land one of its Age, with one boat that fishes your half of the sea (wharfStep)
//   underwater:       swimmers, then submarines: hidden below the surface, torpedoes for hulls; only lookouts and sonar find them
//   fighter ship:     wins against other ships and carries anti-air (from the Gunpowder Age; depth charges from World War)
//   artillery ship:   long-range guns, the one ship that shells the land: soldiers, tanks and buildings along the coast
//   support ship:     repairs and spurs the ships near it, finds submarines with its lookouts or sonar, and still fights hard
//   sea defense:      a harbor tower, sea fort, coastal fortress, missile battery or tide bastion on the shore: hits everything that
//                     floats or dives, artillery ships and submarines too, and nothing on land
// Who can hit what (damage): a surface ship (cls 'ship') only takes hits from weapons with `sea` (naval guns, torpedoes, the
// bombs, rockets and guns of aircraft); a submarine (cls 'sub') only from `asw` weapons (depth charges, harpoons, torpedoes).
// `seaOnly` naval weapons cannot reach the land, apart from the sea buildings on the shore. Soldiers, tanks and land defenses
// cannot shoot at ships at all.
const NAVAL_UNITS = {
  // Age 1 (Medieval)
  fishboat: { name: 'Fishing boat', age: 1, cls: 'ship', sea: true, fish: true, hp: 70, armor: 1, speed: 32, r: 8, cost: 40, cycle: 20, look: 'fishboat', weapons: [],
    blurb: 'A sailing smack with nets. It fishes your half of the sea and runs home from enemy ships. Takes no unit spot. Does not fight.' },
  borer: { name: 'Hull-borer', age: 1, cls: 'sub', sea: true, sub: true, swim: true, hp: 40, armor: 0, speed: 36, r: 5, cost: 55, cycle: 8, look: 'borer',
    weapons: [{ name: 'Auger and knife', type: 'torp', dmg: 28, pen: 8, range: 12, cd: 2, melee: true, sea: true, asw: true, seaOnly: true }],
    blurb: 'Swimmers who slip under the water and bore holes in enemy hulls. Hidden below the surface: only lookouts close by (a chaplain\'s cog, a harbor tower) or its own attack give it away, and only other swimmers, a chaplain\'s cog and a harbor tower\'s harpoons can hurt it.' },
  galley: { name: 'War galley', age: 1, cls: 'ship', sea: true, hp: 380, armor: 4, speed: 34, r: 14, cost: 220, cycle: 16, look: 'galley',
    weapons: [{ name: 'Deck ballista', type: 'pierce', dmg: 44, pen: 9, range: 170, cd: 2.6, proj: 'bolt', sea: true, seaOnly: true },
              { name: 'Bronze ram', type: 'pen', dmg: 80, pen: 10, range: 16, cd: 4, melee: true, sea: true, seaOnly: true }],
    blurb: 'Oars, a deck ballista and a bronze ram: wins the fight against other ships. Cannot reach the land, nor the swimmers under the water.' },
  catbarge: { name: 'Catapult barge', age: 1, cls: 'ship', sea: true, hp: 340, armor: 3, speed: 26, r: 15, cost: 300, cycle: 18, look: 'catbarge', sight: 170,
    weapons: [{ name: 'Onager', type: 'blast', dmg: 64, pen: 10, range: 360, minRange: 80, cd: 5, splash: 30, proj: 'shell', sea: true }],
    blurb: 'A broad barge with an onager on deck: hurls stones at soldiers, ships and buildings along the coast from far out. The only ship that reaches the land; galleys and hull-borers sink it.' },
  cog: { name: 'Chaplain\'s cog', age: 1, cls: 'ship', sea: true, hp: 400, armor: 3, speed: 30, r: 14, cost: 240, cycle: 18, look: 'cog', sonar: 130,
    fleet: { repair: { amt: 40, cd: 2.5, range: 130, n: 1 }, buff: { r: 130, rof: 0.15 }, shield: { amt: 60, cd: 10, r: 130, t: 6 } },
    weapons: [{ name: 'Crossbow deck', type: 'pierce', dmg: 30, pen: 7, range: 150, cd: 2.4, proj: 'bolt', sea: true, seaOnly: true },
              { name: 'Boathooks and nets', type: 'blade', dmg: 45, pen: 6, range: 60, cd: 1.6, asw: true, seaOnly: true }],
    blurb: 'A tall cog with a chaplain and carpenters aboard: patches up the most damaged ship near it, blesses a ship under fire with a ward, and ships near it shoot 15% faster. Its lookouts spot swimmers and its crew hooks them out of the water. Crossbowmen line its rails.' },
  // Age 2 (Gunpowder)
  whaler: { name: 'Whaler', age: 2, cls: 'ship', sea: true, fish: true, hp: 110, armor: 3, speed: 32, r: 9, cost: 60, cycle: 20, look: 'whaler', weapons: [],
    blurb: 'A whaling brig with its boats and try-works. It hunts your half of the sea and runs home from enemy ships. Takes no unit spot. Does not fight.' },
  divingboat: { name: 'Diving boat', age: 2, cls: 'sub', sea: true, sub: true, hp: 170, armor: 10, speed: 24, r: 8, cost: 170, cycle: 13, look: 'divingboat',
    weapons: [{ name: 'Spar torpedo', type: 'torp', dmg: 150, pen: 24, range: 30, cd: 6, proj: 'torpedo', sea: true, asw: true, seaOnly: true }],
    blurb: 'A hand-cranked iron boat that runs under the water and rams a charge on a pole into a hull. Hidden until it strikes; lookouts and sea forts find it, and only other boats under the water, surgeon sloops and sea forts can sink it.' },
  frigate: { name: 'Frigate', age: 2, cls: 'ship', sea: true, hp: 950, armor: 14, speed: 36, r: 16, cost: 420, cycle: 18, look: 'frigate',
    weapons: [{ name: 'Broadside', type: 'pen', dmg: 68, pen: 30, range: 210, cd: 3, proj: 'shell', sea: true, seaOnly: true },
              { name: 'Swivel guns', type: 'aa', dmg: 13, pen: 10, range: 130, cd: 1, proj: 'bullet', air: true, airOnly: true }],
    blurb: 'A fast three-master with a gun deck: its broadsides win the fight against other ships, and swivel guns in the tops shoot at balloons and airships. Cannot reach the land or the diving boats.' },
  bombketch: { name: 'Bomb ketch', age: 2, cls: 'ship', sea: true, hp: 720, armor: 10, speed: 27, r: 15, cost: 480, cycle: 20, look: 'bombketch', sight: 170,
    weapons: [{ name: 'Sea mortars', type: 'blast', dmg: 90, pen: 24, range: 414, minRange: 90, cd: 5.5, splash: 36, proj: 'shell', sea: true }],
    blurb: 'A stout two-master built round two great mortars: lobs bombs into soldiers, ships and buildings along the coast. The only ship that reaches the land; frigates and diving boats sink it.' },
  sloop: { name: 'Surgeon sloop', age: 2, cls: 'ship', sea: true, hp: 850, armor: 12, speed: 34, r: 14, cost: 380, cycle: 18, look: 'sloop', sonar: 170,
    fleet: { repair: { amt: 90, cd: 2.5, range: 140, n: 2 }, buff: { r: 140, rof: 0.15, dmg: 0.1 }, shield: { amt: 140, cd: 10, r: 140, t: 6 }, screen: { r: 150, cd: 16 } },
    weapons: [{ name: 'Carronades', type: 'pen', dmg: 50, pen: 26, range: 170, cd: 2.6, proj: 'shell', sea: true, seaOnly: true },
              { name: 'Sounding grenades', type: 'blast', dmg: 40, pen: 18, range: 100, cd: 3, splash: 18, proj: 'shell', asw: true, seaOnly: true }],
    blurb: 'A sloop with a surgeon and a carpenters\' crew: repairs the two most damaged ships near it, hangs mantlets on a ship under fire, and ships near it shoot 15% faster for 10% more damage. Its boats fend off spar torpedoes, its lookouts spot diving boats and its grenades sink them; carronades hit hard.' },
  // Age 3 (World War)
  trawler: { name: 'Steam trawler', age: 3, cls: 'ship', sea: true, fish: true, hp: 240, armor: 8, speed: 32, r: 10, cost: 90, cycle: 20, look: 'trawler', weapons: [],
    blurb: 'A steam trawler that drags its nets through your half of the sea and runs home from enemy ships. Takes no unit spot. Does not fight.' },
  patrolsub: { name: 'Patrol submarine', age: 3, cls: 'sub', sea: true, sub: true, hp: 620, armor: 40, speed: 26, r: 11, cost: 440, cycle: 18, look: 'patrolsub',
    weapons: [{ name: 'Torpedoes', type: 'torp', dmg: 400, pen: 120, range: 230, cd: 7, proj: 'torpedo', sea: true, asw: true, seaOnly: true }],
    blurb: 'A diesel boat that hunts below the surface with torpedoes: heavy ships and trawlers are its prey. Hidden until it fires; sonar on destroyers, corvettes and coastal forts finds it, and only other submarines, escort corvettes, coastal fortresses and strikes can sink it.' },
  destroyer: { name: 'Destroyer', age: 3, cls: 'ship', sea: true, hp: 1700, armor: 70, speed: 42, r: 16, cost: 640, cycle: 20, look: 'destroyer', sonar: 110,
    weapons: [{ name: '5-inch guns', type: 'pen', dmg: 130, pen: 95, range: 270, cd: 2.6, proj: 'shell', sea: true, seaOnly: true },
              { name: 'AA guns', type: 'aa', dmg: 9, pen: 16, range: 230, cd: 0.25, proj: 'bullet', air: true, airOnly: true }],
    blurb: 'Fast and heavily gunned: wins the fight against other ships and fills the sky over it with flak. Its sonar finds submarines close by for the escorts to hunt. Cannot reach the land.' },
  battleship: { name: 'Battleship', age: 3, cls: 'ship', sea: true, hp: 3400, armor: 90, speed: 24, r: 21, cost: 1400, cycle: 26, look: 'battleship', sight: 190,
    weapons: [{ name: '16-inch guns', type: 'blast', dmg: 320, pen: 130, range: 504, minRange: 120, cd: 7, splash: 52, proj: 'shell', sea: true },
              { name: 'Secondary battery', type: 'pen', dmg: 90, pen: 95, range: 260, cd: 3, proj: 'shell', sea: true, seaOnly: true }],
    blurb: 'Three turrets of 16-inch guns that shell the land well inland, and anything on the sea. Less accurate the further it fires. The only ship that reaches the land. Needs spotters for far targets; destroyers, submarines and bombers sink it.' },
  corvette: { name: 'Escort corvette', age: 3, cls: 'ship', sea: true, hp: 1500, armor: 60, speed: 40, r: 15, cost: 560, cycle: 20, look: 'corvette', sonar: 230,
    fleet: { repair: { amt: 260, cd: 2.5, range: 160, n: 2 }, buff: { r: 150, rof: 0.15, dmg: 0.15 }, shield: { amt: 260, cd: 10, r: 160, t: 6 }, screen: { r: 170, cd: 14 } },
    weapons: [{ name: '4-inch gun', type: 'pen', dmg: 100, pen: 90, range: 240, cd: 2.4, proj: 'shell', sea: true, seaOnly: true },
              { name: 'Hedgehog mortar', type: 'blast', dmg: 260, pen: 80, range: 150, cd: 4.5, splash: 26, proj: 'shell', asw: true, seaOnly: true },
              { name: 'Pom-pom', type: 'aa', dmg: 8, pen: 14, range: 200, cd: 0.3, proj: 'bullet', air: true, airOnly: true }],
    blurb: 'An escort with a repair crew and long-range sonar: mends the two most damaged ships near it, lays a smoke screen round a ship under fire, spurs their gunners (+15% fire rate and damage), shoots down torpedoes running at the fleet, finds submarines far off and throws hedgehog bombs on them.' },
  // Age 4 (Modern)
  factorytrawler: { name: 'Factory trawler', age: 4, cls: 'ship', sea: true, fish: true, hp: 700, armor: 30, speed: 32, r: 12, cost: 160, cycle: 20, look: 'factorytrawler', weapons: [],
    blurb: 'A stern trawler with a fish factory below decks. It works your half of the sea and runs home from enemy ships. Takes no unit spot. Does not fight.' },
  huntersub: { name: 'Hunter-killer sub', age: 4, cls: 'sub', sea: true, sub: true, hp: 2100, armor: 420, speed: 32, r: 12, cost: 1400, cycle: 22, look: 'huntersub', sonar: 160,
    weapons: [{ name: 'Heavy torpedoes', type: 'torp', dmg: 1700, pen: 700, range: 360, cd: 7, proj: 'torpedo', sea: true, asw: true, seaOnly: true }],
    blurb: 'A nuclear attack submarine: wire-guided heavy torpedoes break any hull, and it hunts other submarines with its own sonar. Hidden until it fires; frigates, cruisers and coastal batteries find it, and only other submarines, command cruisers, coastal batteries and strikes (an ICBM) can sink it.' },
  missilefrigate: { name: 'Missile frigate', age: 4, cls: 'ship', sea: true, hp: 3800, armor: 480, speed: 42, r: 16, cost: 1700, cycle: 22, look: 'missilefrigate', sonar: 140,
    weapons: [{ name: 'Anti-ship missiles', type: 'pen', dmg: 1300, pen: 720, range: 440, cd: 5, proj: 'rocket', sea: true, seaOnly: true },
              { name: 'Ship SAMs', type: 'aa', dmg: 420, pen: 280, range: 440, cd: 3.5, proj: 'rocket', air: true, airOnly: true },
              { name: 'CIWS', type: 'aa', dmg: 30, pen: 60, range: 220, cd: 0.15, proj: 'bullet', air: true, airOnly: true }],
    blurb: 'Stealthy hull, anti-ship missiles, a SAM launcher and a CIWS: wins the fight against other ships and clears the sky over the fleet. Its sonar finds submarines for the escorts to hunt. Cannot reach the land.' },
  arsenalship: { name: 'Arsenal ship', age: 4, cls: 'ship', sea: true, hp: 5200, armor: 480, speed: 26, r: 20, cost: 2800, cycle: 26, look: 'arsenalship', sight: 190,
    weapons: [{ name: 'Guided naval shells', type: 'blast', dmg: 440, pen: 190, range: 684, minRange: 140, cd: 7, splash: 62, proj: 'shell', sea: true },
              { name: '57 mm gun', type: 'pen', dmg: 260, pen: 520, range: 300, cd: 2.6, proj: 'shell', sea: true, seaOnly: true }],
    blurb: 'A low hull packed with long-range guns: guided shells fall on soldiers, armor and buildings deep inland, less surely the further they go. The only ship that reaches the land. Needs spotters; frigates, submarines and strike jets sink it.' },
  cmdcruiser: { name: 'Command cruiser', age: 4, cls: 'ship', sea: true, hp: 4200, armor: 460, speed: 36, r: 18, cost: 1900, cycle: 22, look: 'cmdcruiser', sonar: 340,
    fleet: { repair: { amt: 700, cd: 2.5, range: 180, n: 2 }, buff: { r: 170, rof: 0.15, dmg: 0.15, rng: 0.1 }, shield: { amt: 600, cd: 10, r: 180, t: 6 }, screen: { r: 200, cd: 12 } },
    weapons: [{ name: '127 mm gun', type: 'pen', dmg: 420, pen: 600, range: 330, cd: 2.5, proj: 'shell', sea: true, seaOnly: true },
              { name: 'ASW rockets', type: 'torp', dmg: 900, pen: 600, range: 260, cd: 6, proj: 'rocket', asw: true },
              { name: 'Point defense', type: 'aa', dmg: 25, pen: 60, range: 220, cd: 0.2, proj: 'bullet', air: true, airOnly: true }],
    blurb: 'A fleet flagship with damage-control teams and a towed sonar: repairs the two most damaged ships near it, and ships in its data link shoot 15% faster, hit 15% harder and reach 10% further (artillery ships 8%). It jams the guidance of a ship under fire, shoots down torpedoes running at the fleet, finds submarines far off and rockets torpedoes onto them.' },
  // Age 5 (Techgothic)
  tithetrawler: { name: 'Tithe trawler', age: 5, cls: 'ship', sea: true, fish: true, hp: 1800, armor: 80, speed: 32, r: 13, cost: 300, cycle: 20, look: 'tithetrawler', weapons: [],
    blurb: 'An iron trawler blessed to harvest the deep. It works your half of the sea and runs home from enemy ships. Takes no unit spot. Does not fight.' },
  leviathan: { name: 'Leviathan reliquary', age: 5, cls: 'sub', sea: true, sub: true, hp: 6400, armor: 1100, speed: 30, r: 14, cost: 3200, cycle: 26, look: 'leviathan', sonar: 200,
    weapons: [{ name: 'Grief torpedoes', type: 'torp', dmg: 4600, pen: 1500, range: 400, cd: 7, proj: 'torpedo', sea: true, asw: true, seaOnly: true }],
    blurb: 'A drowned reliquary that swims the abyss and looses grief torpedoes that split the heaviest hulls. Hidden until it strikes; Psalter frigates, Sanctum barques and tide bastions hear it, and only other leviathans, Sanctum barques, tide bastions and strikes can sink it.' },
  psalterfrigate: { name: 'Psalter frigate', age: 5, cls: 'ship', sea: true, hp: 9500, armor: 1150, speed: 40, r: 17, cost: 3600, cycle: 24, look: 'psalterfrigate', sonar: 160,
    weapons: [{ name: 'Lance batteries', type: 'energy', dmg: 1500, pen: 1450, range: 440, cd: 3.6, proj: 'beam', sea: true, seaOnly: true },
              { name: 'Halo flak', type: 'aa', dmg: 650, pen: 480, range: 440, cd: 3, proj: 'beam', air: true, airOnly: true }],
    blurb: 'A gilded warship of chanting lance batteries: wins the fight against other ships and burns aircraft out of the sky. Its choir hears what lurks below for the barques to hunt. Cannot reach the land.' },
  monitor: { name: 'Cathedral monitor', age: 5, cls: 'ship', sea: true, hp: 12500, armor: 1200, speed: 22, r: 23, cost: 5600, cycle: 28, look: 'monitor', sight: 200,
    weapons: [{ name: 'Choir guns', type: 'blast', dmg: 720, pen: 320, range: 864, minRange: 160, cd: 7, splash: 74, proj: 'shell', sea: true },
              { name: 'Censer lances', type: 'energy', dmg: 600, pen: 1300, range: 320, cd: 2.8, proj: 'beam', sea: true, seaOnly: true }],
    blurb: 'A floating cathedral with a choir of great guns: shells far inland from the sea, less surely the further it fires. The only ship that reaches the land. Needs spotters; Psalter frigates, leviathans and Requiem bombers sink it.' },
  sanctumbarque: { name: 'Sanctum barque', age: 5, cls: 'ship', sea: true, hp: 10000, armor: 1100, speed: 34, r: 18, cost: 4000, cycle: 26, look: 'sanctumbarque', sonar: 380,
    fleet: { repair: { amt: 1800, cd: 2.5, range: 200, n: 2 }, buff: { r: 190, rof: 0.15, dmg: 0.15, rng: 0.1, dr: 0.15 }, shield: { amt: 1450, cd: 10, r: 200, t: 6 }, screen: { r: 220, cd: 10 } },
    weapons: [{ name: 'Litany broadside', type: 'energy', dmg: 70, pen: 1300, range: 340, cd: 0.3, proj: 'beam', sea: true, seaOnly: true },
              { name: 'Grave charges', type: 'torp', dmg: 2400, pen: 1400, range: 280, cd: 6, proj: 'torpedo', asw: true }],
    blurb: 'A sanctified hospital barque: mends the two most damaged ships near it, and ships near it shoot faster, hit harder, reach further and take 15% less damage. It raises a ward over a ship under fire and unmakes torpedoes running at the fleet; its choir hears the abyss far off and its grave charges hunt it, and a litany broadside rakes enemy hulls.' },
  // Aircraft carriers, Ages 3-5 (GEP 2026-12-19: "on age 3,4,5 add air carriers to the tree, the player will be able to choose
  // what each carrier carries between fighters, bombers or helis depending on the age"). carrier: the air wings on offer, each
  // [aircraft, how many it keeps in the air], chosen at the carrier's dock (setWing). Its aircraft take off from the deck and
  // rearm on it, so their sorties are short, and they only take on what comes within their wing's reach of the carrier (WING_R);
  // with nothing there the fighters circle over it and the others wait over the deck. It keeps to its own side of the sea like
  // the artillery ships (stayOff) and its own guns only shoot at aircraft.
  fleetcarrier: { name: 'Fleet carrier', age: 3, cls: 'ship', sea: true, hp: 2600, armor: 70, speed: 22, r: 22, cost: 1300, cycle: 40, look: 'fleetcarrier', sight: 220,
    carrier: { fighter: ['fighter', 4], bomber: ['bomber', 3] },
    weapons: [{ name: 'Deck flak', type: 'aa', dmg: 9, pen: 16, range: 220, cd: 0.3, proj: 'bullet', air: true, airOnly: true }],
    blurb: 'A flat-top with an air wing of its own: four fighters or three dive bombers, chosen at its yard. They take off from its deck and rearm on it, so their sorties are short; the fighters circle over it until enemy aircraft come near, the bombers strike what comes within reach. It holds back at the edge of its own waters, turns away from enemy warships, and has only flak of its own.' },
  supercarrier: { name: 'Supercarrier', age: 4, cls: 'ship', sea: true, hp: 6000, armor: 470, speed: 24, r: 25, cost: 3000, cycle: 44, look: 'supercarrier', sight: 240,
    carrier: { fighter: ['jet', 4], bomber: ['strikejet', 3], heli: ['heli', 3] },
    weapons: [{ name: 'Deck SAMs', type: 'aa', dmg: 380, pen: 280, range: 400, cd: 4, proj: 'rocket', air: true, airOnly: true },
              { name: 'Deck CIWS', type: 'aa', dmg: 30, pen: 60, range: 220, cd: 0.15, proj: 'bullet', air: true, airOnly: true }],
    blurb: 'A nuclear flat-top with an air wing of its own: four jet fighters, three strike jets or three attack helicopters, chosen at its dock. They take off from its deck and rearm on it, so their sorties are short; the jets circle over it until enemy aircraft come near. It holds back at the edge of its own waters, turns away from enemy warships, and has only SAMs and a CIWS of its own.' },
  basilicacarrier: { name: 'Basilica carrier', age: 5, cls: 'ship', sea: true, hp: 13000, armor: 1150, speed: 22, r: 27, cost: 6000, cycle: 48, look: 'basilicacarrier', sight: 260,
    carrier: { fighter: ['cherub', 4], bomber: ['requiem', 3], heli: ['seraph', 3] },
    weapons: [{ name: 'Choir flak', type: 'aa', dmg: 600, pen: 480, range: 420, cd: 3, proj: 'beam', air: true, airOnly: true }],
    blurb: 'A floating basilica whose nave is a hangar: four Cherub interceptors, three Requiem bombers or three Seraph gunships, chosen at its basin. They rise from its deck and rearm on it, so their sorties are short; the Cherubs circle over it until enemy aircraft come near. It holds back at the edge of its own waters, turns away from enemy warships, and has only its choir flak.' }
};
// Only the gunners' scaled numbers: speed, health and damage as every other unit (below), and the races fight at sea alike.
for (const k in NAVAL_UNITS) UNITS[k] = NAVAL_UNITS[k];
// How a ship's main gun is laid (def.aim; GEP 2026-12-20: "the ships turn so the guns face their target"; shipStep below):
// 'bow' fixed forward (rams, bow ballistae and onagers, sea mortars, torpedo tubes): the hull turns its bow on the target;
// 'side' a broadside battery (sailing warships): the hull turns a beam to it; 'turret': the hull keeps its heading and the
// turrets traverse. The rest (a cog's crossbowmen, vertical launchers, carriers' deck mounts) fire every way.
const SHIP_AIM = { bow: ['galley', 'catbarge', 'bombketch', 'divingboat', 'patrolsub', 'huntersub', 'leviathan'], side: ['frigate', 'sloop', 'sanctumbarque'],
  turret: ['destroyer', 'battleship', 'corvette', 'arsenalship', 'cmdcruiser', 'psalterfrigate', 'monitor'] };
for (const a in SHIP_AIM) for (const k of SHIP_AIM[a]) NAVAL_UNITS[k].aim = a;
// Health and damage both x3 (same hits to kill, so the counters hold), fire rate halved: fights last about twice as long.
const scaleW = w => { w.dmg *= DMG_K; w.cd *= CD_K; };
for (const u of Object.values(UNITS)) { u.speed *= SPEED_K; u.hp *= HP_K; u.weapons.forEach(scaleW); }
// Everything at sea is very slow (GEP 2026-12-19: "Ships must also be extremely slow"): ships and submarines sail at 40% of the
// speeds above, about half a foot soldier's pace, and the swimmers with them. They turn slowly too (hullTurn).
const SHIP_K = 0.4;
for (const u of Object.values(NAVAL_UNITS)) u.speed *= SHIP_K;
// Fixed-wing combat aircraft fly 25% slower than their round 11 speeds (GEP round 13: "they move too fast").
// Turn rate follows speed, so their turning circles and attack runs keep the same shape.
const AIR_K = 0.75;
for (const u of Object.values(UNITS)) if (u.fly && u.look !== 'heli' && !u.hover && !u.raid && !u.scout) u.speed *= AIR_K;
// The races' units of Ages 2-5 are changes to the Humanity unit in the same role (races.js derive), made from the scaled unit;
// then their spawners and scout posts. Humanity's own spawners and scout posts are Humanity's alone from here on.
if (RC) {
  for (const k in RC.SPECS) UNITS[k] = RC.derive(UNITS, k, RC.SPECS[k]);
  const RB = RC.buildings(BUILDINGS, UNITS);
  for (const k in BUILDINGS) { const d = BUILDINGS[k]; if (d.unit && (d.cat === 'spawner' || d.cat === 'intel')) d.race = 'human'; }
  Object.assign(BUILDINGS, RB);
}
// Every unit of every race, on land, at sea and in the air, moves 10% slower (GEP 2026-12-27: "reduce movement speed of all unites
// by 10%"). Last of all, so the races' units (made from the ones above) get it once too.
const PACE_K = 0.9;
for (const u of new Set(Object.values(UNITS))) u.speed *= PACE_K;
// Fighters fly on fuel (GEP 2026-12-28: "after flying for 20 seconds they have to return to base, 20 seconds on age 2, increasing up to
// 50 seconds on age 5"): the seconds each one of every race has in the air before it turns for home, by its own Age. It fires at what
// comes before its guns on the way, refuels at its airfield (or on its carrier's deck) for REARM seconds and goes out again (dry).
// The gun skiff went twice as fast from that day on (his choice: with 20 s of fuel it got nowhere near the middle).
// That evening he had every time doubled ("double everything").
const FUEL = [0, 0, 40, 60, 80, 100];
for (const u of new Set(Object.values(UNITS))) if (u.fly && u.patrol) u.fuel = FUEL[u.age];
// Helicopters and gunships too (GEP the same day: "the same rule as fighters, at age 5 they return after 60 seconds",
// then "Double their fuel": at 40 and 60 s the slow Age 4 ones spent most of it on the way to the front).
const HELI_FUEL = [0, 0, 80, 120, 160, 240];
// ... and "increase the heli flying speed by 20%" (the same evening).
const HELI_PACE_K = 1.2;
for (const u of new Set(Object.values(UNITS))) if (u.fly && u.look === 'heli') { u.fuel = HELI_FUEL[u.age]; u.speed *= HELI_PACE_K; }
// The six sea lines (see NAVAL_UNITS): each stands on the shore, and an Age-up refits it to the next one like any
// building. Shared by every race. fishing: a Material building, the equal of the land one of its Age (GEP 2026-12-25: "Make sure
// the sea material gathering building is equal that of the land"): price, draw and income are copied from it below, so the two
// never part. It has one boat out (GEP the same day: "1 ship per building"; wharfStep).
// keep: how many of its own a building keeps afloat (support ships, carriers), a lost one replaced.
const NAVAL_BUILDINGS = {
  // fishing
  wharf:        { name: 'Fishing wharf', age: 1, cat: 'econ', sea: true, fishing: true, unit: 'fishboat', next: 'whalestation' },
  whalestation: { name: 'Whaling station', age: 2, cat: 'econ', sea: true, fishing: true, unit: 'whaler', next: 'trawlerport' },
  trawlerport:  { name: 'Trawler port', age: 3, cat: 'econ', sea: true, fishing: true, unit: 'trawler', next: 'factorydock' },
  factorydock:  { name: 'Factory-ship dock', age: 4, cat: 'econ', sea: true, fishing: true, unit: 'factorytrawler', next: 'tithequay' },
  tithequay:    { name: 'Tithe quay', age: 5, cat: 'econ', sea: true, fishing: true, unit: 'tithetrawler' },
  // underwater
  divecove:     { name: 'Divers\' cove', age: 1, cat: 'spawner', sea: true, unit: 'borer', cost: 200, draw: 2, next: 'subworks' },
  subworks:     { name: 'Submersible works', age: 2, cat: 'spawner', sea: true, unit: 'divingboat', cost: 300, draw: 3, next: 'subpen' },
  subpen:       { name: 'Submarine pen', age: 3, cat: 'spawner', sea: true, unit: 'patrolsub', cost: 680, draw: 5, next: 'subbase' },
  subbase:      { name: 'Submarine base', age: 4, cat: 'spawner', sea: true, unit: 'huntersub', cost: 2000, draw: 7, next: 'abysscrypt' },
  abysscrypt:   { name: 'Abyss crypt', age: 5, cat: 'spawner', sea: true, unit: 'leviathan', cost: 4600, draw: 10 },
  // fighter ships
  shipwright:   { name: 'Shipwright', age: 1, cat: 'spawner', sea: true, unit: 'galley', cost: 320, draw: 3, next: 'navalyard' },
  navalyard:    { name: 'Naval yard', age: 2, cat: 'spawner', sea: true, unit: 'frigate', cost: 500, draw: 4, next: 'destroyeryard' },
  destroyeryard:{ name: 'Destroyer yard', age: 3, cat: 'spawner', sea: true, unit: 'destroyer', cost: 760, draw: 5, next: 'frigatedock' },
  frigatedock:  { name: 'Frigate dock', age: 4, cat: 'spawner', sea: true, unit: 'missilefrigate', cost: 2100, draw: 7, next: 'psalterdock' },
  psalterdock:  { name: 'Psalter drydock', age: 5, cat: 'spawner', sea: true, unit: 'psalterfrigate', cost: 4600, draw: 9 },
  // artillery ships
  bargeyard:    { name: 'Siege barge yard', age: 1, cat: 'spawner', sea: true, unit: 'catbarge', cost: 380, draw: 3, next: 'ketchyard' },
  ketchyard:    { name: 'Bomb-ketch yard', age: 2, cat: 'spawner', sea: true, unit: 'bombketch', cost: 560, draw: 4, next: 'battledock' },
  battledock:   { name: 'Battleship dock', age: 3, cat: 'spawner', sea: true, unit: 'battleship', cost: 1500, draw: 7, next: 'arsenaldock' },
  arsenaldock:  { name: 'Arsenal dock', age: 4, cat: 'spawner', sea: true, unit: 'arsenalship', cost: 3000, draw: 9, next: 'monitorslip' },
  monitorslip:  { name: 'Monitor slip', age: 5, cat: 'spawner', sea: true, unit: 'monitor', cost: 6000, draw: 12 },
  // support ships
  chapeldock:   { name: 'Chapel dock', age: 1, cat: 'spawner', sea: true, unit: 'cog', keep: 2, cost: 300, draw: 2, next: 'sloopyard' },
  sloopyard:    { name: 'Sloop yard', age: 2, cat: 'spawner', sea: true, unit: 'sloop', keep: 2, cost: 440, draw: 3, next: 'corvetteyard' },
  corvetteyard: { name: 'Corvette yard', age: 3, cat: 'spawner', sea: true, unit: 'corvette', keep: 2, cost: 680, draw: 4, next: 'cruiserdock' },
  cruiserdock:  { name: 'Cruiser dock', age: 4, cat: 'spawner', sea: true, unit: 'cmdcruiser', keep: 2, cost: 2100, draw: 7, next: 'sanctumquay' },
  sanctumquay:  { name: 'Sanctum quay', age: 5, cat: 'spawner', sea: true, unit: 'sanctumbarque', keep: 2, cost: 4400, draw: 9 },
  // carriers (Ages 3-5): one carrier afloat per yard, a lost one replaced; its air wing is chosen here (setWing)
  carrieryard:  { name: 'Carrier yard', age: 3, cat: 'spawner', sea: true, unit: 'fleetcarrier', keep: 1, cost: 1500, draw: 6, next: 'carrierdock' },
  carrierdock:  { name: 'Supercarrier dock', age: 4, cat: 'spawner', sea: true, unit: 'supercarrier', keep: 1, cost: 3200, draw: 8, next: 'basilicabasin' },
  basilicabasin:{ name: 'Basilica basin', age: 5, cat: 'spawner', sea: true, unit: 'basilicacarrier', keep: 1, cost: 6200, draw: 11 },
  // sea defenses (GEP 2026-12-25: "should be able to hit all sea units of its age, including submarines and artillery ships, but it
  // cant attack land units"): every gun is for the water alone (seaOnly). The first one is the main battery against ships; the long
  // gun reaches a little further than the artillery ship of its Age (360, 414, 504, 684, 864), so none of them can shell it from out
  // of its reach; and one weapon hunts submarines (asw), a little beyond their torpedoes and within its own sonar. It spots ships on
  // the open water, and the submarines its sonar finds, out to its longest gun (updateVision).
  harbortower:  { name: 'Harbor tower', age: 1, cat: 'defense', sea: true, cost: 240, hp: 900, sonar: 140, next: 'seafort',
                  weapons: [{ name: 'Harbor ballistas', type: 'pierce', dmg: 50, pen: 9, range: 220, cd: 2.6, proj: 'bolt', sea: true, seaOnly: true },
                            { name: 'Harpoons', type: 'pierce', dmg: 22, pen: 6, range: 110, cd: 1.4, proj: 'bolt', sea: true, asw: true, seaOnly: true },
                            { name: 'Stone thrower', type: 'blast', dmg: 36, pen: 10, range: 430, cd: 6, splash: 18, proj: 'shell', sea: true, seaOnly: true }] },
  seafort:      { name: 'Sea fort', age: 2, cat: 'defense', sea: true, cost: 420, hp: 1500, sonar: 170, next: 'coastfort',
                  weapons: [{ name: 'Sea battery', type: 'pen', dmg: 110, pen: 40, range: 260, cd: 3.2, proj: 'shell', sea: true, seaOnly: true },
                            { name: 'Grenade gallery', type: 'blast', dmg: 50, pen: 20, range: 130, cd: 2.6, splash: 18, proj: 'shell', sea: true, asw: true, seaOnly: true },
                            { name: 'Long culverins', type: 'pen', dmg: 64, pen: 30, range: 490, cd: 7, proj: 'shell', sea: true, seaOnly: true }] },
  coastfort:    { name: 'Coastal fortress', age: 3, cat: 'defense', sea: true, cost: 950, hp: 3200, sonar: 270, next: 'coastmissile',
                  weapons: [{ name: 'Coastal guns', type: 'pen', dmg: 260, pen: 130, range: 360, cd: 3.6, proj: 'shell', sea: true, seaOnly: true },
                            { name: 'Depth charge throwers', type: 'blast', dmg: 115, pen: 80, range: 260, cd: 5, splash: 26, proj: 'shell', asw: true, seaOnly: true },
                            { name: 'Long rifles', type: 'pen', dmg: 260, pen: 130, range: 600, cd: 8, proj: 'shell', sea: true, seaOnly: true }] },
  coastmissile: { name: 'Coastal missile battery', age: 4, cat: 'defense', sea: true, cost: 2200, hp: 5600, sonar: 400, next: 'tidebastion',
                  weapons: [{ name: 'Anti-ship missiles', type: 'pen', dmg: 1600, pen: 760, range: 500, cd: 5, proj: 'rocket', sea: true, seaOnly: true },
                            { name: 'Anti-submarine rockets', type: 'torp', dmg: 500, pen: 600, range: 390, cd: 5.5, proj: 'rocket', asw: true, seaOnly: true },
                            { name: 'Cruise missiles', type: 'pen', dmg: 660, pen: 720, range: 820, cd: 10, proj: 'rocket', sea: true, seaOnly: true }] },
  tidebastion:  { name: 'Tide bastion', age: 5, cat: 'defense', sea: true, cost: 4400, hp: 9000, sonar: 450,
                  weapons: [{ name: 'Tide lances', type: 'energy', dmg: 2600, pen: 1550, range: 500, cd: 3.6, proj: 'beam', sea: true, seaOnly: true },
                            { name: 'Abyssal charges', type: 'torp', dmg: 1750, pen: 1400, range: 440, cd: 7, proj: 'shell', asw: true, seaOnly: true },
                            { name: 'Horizon lance', type: 'energy', dmg: 1800, pen: 1500, range: 1030, cd: 9, proj: 'beam', sea: true, seaOnly: true }] }
};
for (const d of Object.values(NAVAL_BUILDINGS)) if (d.fishing) { const L = Object.values(BUILDINGS).find(x => x.income && x.age === d.age); d.cost = L.cost; d.draw = L.draw; d.income = L.income; }
Object.assign(BUILDINGS, NAVAL_BUILDINGS);
for (const b of Object.values(BUILDINGS)) { if (b.hp) b.hp *= HP_K; if (b.weapons) b.weapons.forEach(scaleW); }
Object.values(HQ_GUN).forEach(scaleW);
// Defenses attack 10% slower (GEP 2026-12-27: "reduce the attack speed of defenses by 10%"), every weapon of every one, sea
// defenses too. Not the HQ's own guns, nor what only shoots down shells and strikes (ram, abm).
const DEF_ROF_K = 0.9;
for (const b of Object.values(BUILDINGS)) if (b.cat === 'defense' && b.weapons) for (const w of b.weapons) w.cd /= DEF_ROF_K;
// Counter-artillery tells its rule from its numbers (ram), so the two never part.
const RAM_WHAT = {
  gun: 'a rapid gun that shoots enemy artillery shells out of the air', laser: 'a laser that burns enemy artillery shells out of the sky',
  magic: 'a ward of living crystal whose light unmakes enemy artillery shells in the air', horn: 'great war horns whose howl shakes enemy artillery shells apart in the air',
  charge: 'launchers that throw bursting charges among enemy artillery shells'
}, RAM_TRY = { gun: ['burst', 'bursts'], laser: ['beam', 'beams'], magic: ['spell', 'spells'], horn: ['howl', 'howls'], charge: ['charge', 'charges'] };
function ramRules(d) { // [[label, value], ...]: the panel and the tooltip list these
  const a = d.ram, t = RAM_TRY[a.kind];
  return [['Stops', a.howl ? `${Math.round(a.chance * 100)}% of the shells in reach per howl` : `${Math.round(a.chance * 100)}% of shells per ${t[0]}`],
    ['Magazine', `${a.shots} ${t[1]}`], ['Reload', a.each ? `one ${t[0]} every ${+(a.reload / a.shots).toFixed(1)}s` : `${a.reload}s`],
    a.blast && ['Blast', `also takes shells within ${a.blast}`], ['Guards', `radius ${a.radius}`]].filter(Boolean);
}
for (const d of Object.values(BUILDINGS)) if (d.ram) {
  const a = d.ram, t = RAM_TRY[a.kind], pc = Math.round(a.chance * 100);
  d.info = `Counter-artillery: ${RAM_WHAT[a.kind]} before they land in the ring around it, radius ${a.radius}. ` +
    (a.howl ? `Each howl reaches every shell coming down there and stops ${pc}% of them. ` : `Each ${t[0]} stops its shell ${pc}% of the time${a.blast ? `, and the blast takes every enemy shell within ${a.blast} of it too` : ''}. `) +
    (a.each ? `Holds ${a.shots} ${t[1]}, one more every ${+(a.reload / a.shots).toFixed(1)}s. ` : `${a.shots} ${t[1]}, then ${a.reload}s to reload. `) +
    'What it misses is open to the next one, so several cover each other. Does not fire at units or aircraft.';
}
// Defenses hold a lane: extra health and firepower on top of the general scaling (GEP, round 5)
for (const b of Object.values(BUILDINGS)) {
  if (b.cat === 'defense') { b.hp *= 1.4; if (b.weapons) b.weapons.forEach(w => { w.dmg *= 1.25; }); } // (counter-artillery has no weapons: ram)
  if (b.cat === 'wall') b.hp *= 1.3;
}
// Only anti-air reaches aircraft (GEP 2026-12-16: "I don't want to see foot soldiers take out planes with small arms"): the air
// flag stays on anti-air weapons alone, whatever a weapon's line above says. Spells keep theirs: the mages' EMP still reaches
// aircraft (GEP chose that the same day); since 2026-12-18 it sends them home to rearm instead of bringing them down.
for (const w of [...Object.values(UNITS), ...Object.values(BUILDINGS)].flatMap(d => d.weapons || []).concat(Object.values(HQ_GUN))) if (w.type !== 'aa' && !w.spell) delete w.air;
// Aircraft reach ships (GEP 2026-12-19): the bombs, rockets and guns they turn on the ground hit hulls on the sea too.
for (const u of Object.values(UNITS)) if (u.fly) for (const w of u.weapons) if (!w.airOnly && !w.spell) w.sea = true;
// Bombers go out for them (GEP 2026-12-23: "Bomber planes will also attack ships"). Their road runs down the middle of the lane, the
// ships lie some 500 off it, and a unit looks out only to AGGRO, so on the coast hardly a bomb ever fell on a ship. On a map with a
// sea every bomber of the fight (UNITS: sortie; airships too) spots ships on the open water from SEA_SEEK away (updateVision), and as
// long as its side has an enemy ship in sight it picks its target, afloat or ashore, from everything within SEA_SEEK (pickTarget).
// Its bombs come down on the deck, which is thinner than the side armor: DECK_K of a hull's armor counts against them (damage), so
// a dive bomber can hurt a battleship. A carrier's wing keeps to its own leash (WING_R), strategic bombers to the enemy base or
// their mark.
const SEA_SEEK = 600, DECK_K = 0.6;
const bombs = u => !!(u.def && u.def.sortie && u.weapons[0] && u.weapons[0].proj === 'bomb');
// Torpedoes and anti-submarine weapons only reach what floats: ships, submarines and the sea buildings on the shore.
// Who may fire on a ship (GEP 2026-12-19: "nothing can attack the ships other than other ships, planes and artillery. Only ships
// with artillery can attack ground units"): other ships and the sea defenses, aircraft (above), and artillery on land: the
// defensive artillery line (trebuchet to Choir battery) and the artillery units (whose main gun has a minimum range: mortars,
// howitzers, rocket batteries, the Dwarf bolt engine), with their artillery pieces. Everything else on land (soldiers, tanks,
// riders, towers, the HQ, mages, strikes) does nothing to a ship. Of the ships, only the artillery line (catbarge, bomb ketch,
// battleship, arsenal ship, monitor) reaches the land; the others fire on ships, the sea buildings and, some of them, aircraft.
const seaW = w => { if (w.type === 'torp' || (w.asw && !w.sea)) w.seaOnly = true; };
for (const u of Object.values(UNITS)) u.weapons.forEach(seaW);
for (const b of Object.values(BUILDINGS)) { if (b.weapons) b.weapons.forEach(seaW); if (b.arty && b.weapons && !b.sea) for (const w of b.weapons) if (w.splash) w.sea = true; }
for (const u of Object.values(UNITS)) if (!u.sea && !u.fly && u.weapons[0] && u.weapons[0].minRange) for (const w of u.weapons) if (w.minRange) w.sea = true;
for (const u of Object.values(NAVAL_UNITS)) if (u.fleet) for (const a of ['repair', 'shield']) if (u.fleet[a]) u.fleet[a].amt *= HP_K; // repairs and wards for scaled hulls
// The lines' roles at sea (GEP 2026-12-19): the fighter ships (warship) are the ones the artillery ships and carriers turn away
// from; those two (stayOff) never cross the island's shallows (on the coast, the middle of the sea) and patrol short of them.
for (const d of Object.values(NAVAL_BUILDINGS)) {
  const U = UNITS[d.unit]; if (!U || d.fishing) continue;
  if (U.carrier || (U.weapons[0] && U.weapons[0].minRange)) U.stayOff = true;
  else if (!U.sub && !U.fleet) U.warship = true;
}
// Submarines (GEP 2026-12-19 19:21): "Subs can only be hurt by other subs, enemy support ships, and Strike building attacks (an
// ICBM should destroy a sub)". Since 2026-12-25 the sea defenses hurt them too (GEP). So the anti-submarine weapons (asw) are on the
// submarines, the support ships and the sea defenses; a strategic
// strike (ICBM, orbital lance, plasma bolt: w.strike) or a strategic bomber's stick (deep) also reaches what is on and under
// the sea, and its blast sinks every ship and submarine it catches (explode; GEP 2026-12-19 21:09).
for (const u of Object.values(UNITS)) if (u.raid) for (const w of u.weapons) { w.deep = true; w.sea = true; }

// ---------- blasts grow with the Ages (GEP 2026-12-22) ----------
// "All explosions other than strike attacks (vesper, icbm, orbital) will have a larger explosion as the one of the previous age
// unit, 10% radius increase on each age, that affects from planes, to artillery and all HE attacks, if it explodes, the radius
// goes up." The radii in the tables above are the Age 1 yardstick: everything that bursts (shells, bombs, grenades, rockets,
// mines, plasma, a loadout's blast, a martyr) reaches 10% further for every Age after the first, one step on top of the other.
// Case shot is no explosion (canister, buckshot: proj 'bullet'), and the three base strikes keep their own radius (def.strike).
const BLAST_K = [1, 1, 1.1, 1.21, 1.331, 1.4641];
const BOMB_LAP = 0.64, bombGap = w => w.splash * (2 - BOMB_LAP); // the bombs of a stick (layStick): neighbours' blasts overlap by this share of their radius (0.3 until GEP 2026-12-24)
const blastR = (r, age) => Math.round(r * BLAST_K[age] * 10) / 10;
function growBlast(w, age) { if (w.splash && w.proj !== 'bullet') w.splash = blastR(w.splash, age); return w; }
for (const u of Object.values(UNITS)) for (const w of u.weapons) growBlast(w, u.age);
for (const b of Object.values(BUILDINGS)) { if (b.weapons) for (const w of b.weapons) growBlast(w, b.age); if (b.mine) growBlast(b.mine, b.age); }
// ---------- defensive artillery: HE or armor-piercing rounds (GEP 2026-12-24) ----------
// "Defensive artillery can now choose to toggle between HE rounds (as it's now) or Armor pen, with much smaller blast radius, with
// high armor piercing". Every artillery emplacement carries both; its owner switches them any time, free (setShells, the panel's
// Rounds toggle), and shells already in the air stay what they were. HE is the weapon in the tables above. The armor-piercing round
// (d.ap, built here from it) is type 'pen' and goes through the heaviest armor of its own Age, the Age's giants and ships too. It
// bursts over about a quarter of HE's radius and does little to soldiers. dmg multiplies HE's; pen and splash are set (splash: the
// Age 1 yardstick, growBlast). A round meant for one target is laid ahead of it (lead: step keeps its landing point on the target),
// or so small a blast would only ever fall behind whatever moves; hitChance's odds count as before, and a miss lands wide.
// Against a base it is no better than HE (he, heK: damage counts its hit on a building or the HQ as the HE round's, and a veil soaks
// no more of it, in shoot): three times the damage broke veils and flattened a base faster than HE, and HE is the siege round.
const AP_ROUNDS = {
  trebuchet:   { name: 'Iron-shod stones', dmg: 2.75, pen: 34, splash: 10 },
  siegemortar: { name: 'Solid mortar shot', dmg: 3, pen: 45, splash: 11 },
  howitzer:    { name: '105 mm armor-piercing shells', dmg: 3, pen: 150, splash: 12 },
  sph:         { name: '155 mm penetrator shells', dmg: 3, pen: 800, splash: 14 },
  choirbat:    { name: 'Piercing salvo', dmg: 3, pen: 1500, splash: 16 }
};
for (const k in AP_ROUNDS) {
  const d = BUILDINGS[k], x = AP_ROUNDS[k];
  d.ap = d.weapons.map(w => growBlast(Object.assign({}, w, { name: x.name, type: 'pen', dmg: w.dmg * x.dmg, pen: x.pen, splash: x.splash, lead: true, he: w, heK: x.dmg }), d.age));
}
const AP_FOOT = 0.3; // pickTarget: what a soldier is worth to a gun loaded with armor-piercing rounds, next to a vehicle, a ship or a building
const roundsOf = (d, kind) => kind === 'ap' && d.ap ? d.ap : d.weapons; // b.shells: 'ap', or 'he' / not set
// A wing's carpet: two sticks of bombs side by side (armBomber); its ring reaches as far as the corner blasts do
for (const b of Object.values(BUILDINGS)) if (b.cat === 'strike' && b.unit) { const U = UNITS[b.unit], g = bombGap(U.weapons[0]); b.aimR = Math.ceil(Math.sqrt(ipow((U.ammo - 1) / 2 * g, 2) + ipow(g / 2, 2)) + U.weapons[0].splash); }

// Seeded random numbers. The state lives on the game (s.rs), so a restored game (an online snapshot) carries on with the same sequence.
function randOf(s) { return () => { const a = s.rs = (s.rs + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function restoreRand(s) { s.rand = randOf(s); return s; }
// ---------- building land (GEP 2026-12-21: no build tiles) ----------
// "Players are no longer limited to build on the tiles, completely remove the tiles, players are allowed to place and build
// anywhere on their building land (basically draw a line to where the side facing the enemy is and players can build up to
// there), allow units to pass through buildings, the only limitation is that water buildings have to be adjacent/partially on
// the water."
// A player's building land runs from their own end of the map out to the build line, BUILD_X from that end, across the rows of
// their base (landBand: the lane between its edges; on the coast down to the water; on the island map their own half of the
// side). A building goes anywhere on it where its footprint stays on dry ground and clear of every other building (footHalf:
// half its width across the lane, half its depth along it). A sea building stands on the shore: dry ground under the back of
// its quay, the front of the quay partly out on the water. Units walk through buildings: only an enemy wall stops a unit (the
// wall pass in step).
// The lock grid (GEP 2026-12-21 09:59 UTC: "make the buildings lock with each other ... show ... a grid of where those locks
// are ... to help players build efficiently without wasting space"). Cells CELL_W across the lane by CELL_H along it, in lines
// GRID_X0 + n CELL_W from a player's own end of the map and n CELL_H from the middle of their HQ, which fills 2 x 2 cells; the
// last column ends on the build line (17 columns by 16 rows since GEP 2026-12-23). In front of it lies the wall ground, two more
// columns out to FRONT_X that take walls and line works only (wallKind). Every building is whole cells (cellsOf), so buildings set on the grid stand flush against
// each other, the HQ and the build line. A wall or line work is half a cell thick (two lines of them fill a column) and one wall
// segment long (WALL_HY: 14 rows of them, 48 apart, close the lane); a quay is one or two cells wide and stands flush with the
// shore, along the water beside the base (quayY) or, turned a quarter, along the water behind it (quayX). A spot off the grid is still allowed (Alt in the panel: lockSpot is the
// panel's and the AI's helper, not a rule).
const BUILD_EDGE = 6, QUAY_BACK = 16, QUAY_OUT = 42, WALL_HY = 24;
const FOOT = { hq: [CELL_W, CELL_H], bld: [CELL_W / 2, CELL_H / 2], wall: [CELL_W / 4, WALL_HY], line: [CELL_W / 4, WALL_HY], sea: [CELL_W / 2, 0] };
const wallKind = d => !!d && d.cat === 'wall'; // walls and line works: what the wall ground in front of a base takes
const footKind = d => !d || d.cat === 'hq' ? 'hq' : d.sea ? 'sea' : d.cat === 'wall' ? (d.line ? 'line' : 'wall') : 'bld';
// Building sizes (GEP 2026-12-21 10:00 UTC: "Make the more expensive buildings larger, taking 2 (side by side) and 4 (square
// blocks)"): 1 a cell, 2 two cells side by side (along the lane), 4 a block of 2 x 2. A line of buildings keeps its size through
// the Ages (the next-Age version a building is refitted into stands on the same ground), so the size goes by how dear the whole
// line is: each version's price over its Age's plainest building (AGE_PLAIN), averaged; SIZE_2 and up two cells, SIZE_4 and up
// four. So the Barracks line is one cell, the archery line (to rocket batteries) two, the Stables line (cavalry, then tanks) and
// the Castle line a block, strikes a block. A race's line takes the size of the Humanity buildings in its roles (def.base): the
// one most of them have, for the whole line, as its roles can change from Age to Age (bow range, then musket yard).
// Walls, line works, mines and the HQ are not sized this way. A quay is two cells wide for 2 and 4 (the shore sets its depth).
const AGE_PLAIN = [0, 150, 190, 250, 450, 1000], SIZE_2 = 1.9, SIZE_4 = 3;
const BLD_R = [0, 16, 22, 22, 30]; // a building's body radius (what reaches it, what it shields) by its cells
let CELLS = null;
function cellsOf(d) {
  if (!d || !d.cat || d.cat === 'hq' || d.cat === 'wall' || d.cat === 'mine') return 1;
  if (d.cells) return d.cells;
  if (!CELLS) { // every line of buildings (linked by next, joined where two lines meet), once
    const key = new Map(Object.entries(BUILDINGS).map(([k, b]) => [b, k])), up = {}, find = k => { while (up[k] !== k) k = up[k] = up[up[k]]; return k; };
    for (const k in BUILDINGS) up[k] = k;
    for (const k in BUILDINGS) if (BUILDINGS[k].next && BUILDINGS[BUILDINGS[k].next]) up[find(k)] = find(BUILDINGS[k].next);
    const sum = {}, n = {};
    for (const k in BUILDINGS) { const b = BUILDINGS[k], r = find(k); sum[r] = (sum[r] || 0) + b.cost / (AGE_PLAIN[b.age] || AGE_PLAIN[1]); n[r] = (n[r] || 0) + 1; }
    CELLS = new Map();
    for (const k in BUILDINGS) { const r = find(k), m = sum[r] / n[r]; CELLS.set(k, m >= SIZE_4 ? 4 : m >= SIZE_2 ? 2 : 1); }
    CELLS.key = key;
    const votes = {};
    for (const k in BUILDINGS) { const b = BUILDINGS[k].base; if (b && b !== k) { const r = find(k), v = votes[r] || (votes[r] = {}), c = cellsOf(BUILDINGS[b]); v[c] = (v[c] || 0) + 1; } }
    for (const k in BUILDINGS) { const b = BUILDINGS[k].base, v = b && b !== k && votes[find(k)]; if (v) CELLS.set(k, [4, 2, 1].reduce((m, c) => (v[c] || 0) > (v[m] || 0) ? c : m)); }
  }
  const k = CELLS.key.get(d), base = d.base && BUILDINGS[d.base];
  return CELLS.get(k) || (base && base !== d ? cellsOf(base) : 1);
}
// half the width (across the lane) and half the depth (along it) of the ground a building covers
const FOOTS = new WeakMap(); // by building type: asked for tens of thousands of times when an AI looks for room
function footHalf(d) {
  let h = d && FOOTS.get(d); if (h) return h;
  const k = footKind(d), f = d && d.hx ? [d.hx, d.hy] : FOOT[k]; // (hx, hy: a made-up building's own size)
  if (k !== 'bld' && k !== 'sea') return f;
  const n = cellsOf(d);
  FOOTS.set(d, h = [n > 1 ? f[0] * 2 : f[0], n > 2 ? f[1] * 2 : f[1]]);
  return h;
}
const seaDir = (s, y) => s && s.map && s.map.sea ? (s.map.sea.y > y ? 1 : -1) : 1; // which way the water lies from a point: +1 south
// Which shore a quay at this spot stands on: 1 the back shore (its water lies behind the base), 0 the shore beside it (by seaDir).
// The nearer water counts: the spots along the two shores lie well apart at the corner.
const quayFace = (s, x, y) => s && s.map && s.map.sea && s.map.sea.back && TR.seaFace(s.map.sea, x, y) ? 1 : 0;
const backDir = x => x < W / 2 ? -1 : 1; // the way out to the water behind the base x lies in
// The ground a building covers: { x0, x1, y0, y1 }. A sea building's reaches QUAY_OUT toward the water and QUAY_BACK inland.
function footRect(s, d, x, y) {
  const k = footKind(d), f = footHalf(d);
  if (k === 'sea' && quayFace(s, x, y)) { const dir = backDir(x); return { x0: x - (dir > 0 ? QUAY_BACK : QUAY_OUT), x1: x + (dir > 0 ? QUAY_OUT : QUAY_BACK), y0: y - f[0], y1: y + f[0] }; }
  if (k === 'sea') { const dir = seaDir(s, y); return { x0: x - f[0], x1: x + f[0], y0: y - (dir > 0 ? QUAY_BACK : QUAY_OUT), y1: y + (dir > 0 ? QUAY_OUT : QUAY_BACK) }; }
  return { x0: x - f[0], x1: x + f[0], y0: y - f[1], y1: y + f[1] };
}
const rectsMeet = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1; // touching is fine (walls close a line)
// The rows a player may build on: [top, bottom] in map y.
function landBand(P) {
  const k = P ? P.base : 0;
  if (BASE_DY && !HAS_SEA) return [TOP - 4 + k * BASE_DY, LANE_H - TOP + 4 + k * BASE_DY]; // the valleys: a base's own rows, as on the lane
  if (BASE_DY) return k ? [H / 2, BOT + 4] : [TOP - 4, H / 2]; // the island map: the sea arm between a side's two bases parts them
  return [TOP - 4, HAS_SEA ? H : BOT + 4]; // the coast: down to the water
}
// What the ground is at a point: 0 dry, 1 water (the sea, its shallows and shore, a pond or lake), 2 rough (rocks, houses,
// mountains, field walls). Bases are kept clear of the map's features (terrain.js), so in practice only the shore matters.
function groundOf(s, x, y) {
  const m = s.map; if (!m || !TR) return 0;
  const t = TR.typeAt(m, x, y);
  return t === TR.WATER || t === TR.SEA || t === TR.FORD || t === TR.DEEP ? 1 : t === TR.ROCK || t === TR.HOUSE || t === TR.MOUNT || t === TR.WALL ? 2 : 0;
}
function anyPt(R, f) { // f at points over the rectangle, 8 px apart or closer, edges included: true as soon as one says so
  const nx = Math.max(1, Math.ceil((R.x1 - R.x0) / 8)), ny = Math.max(1, Math.ceil((R.y1 - R.y0) / 8));
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) if (f(R.x0 + 1 + (R.x1 - R.x0 - 2) * i / nx, R.y0 + 1 + (R.y1 - R.y0 - 2) * j / ny)) return true;
  return false;
}
// Why the ground itself will not take this building here (null: it will): past the line, off the base, wet or rough.
function groundErr(s, P, d, R, x, y) {
  const a = P.side ? W - R.x1 : R.x0, b = P.side ? W - R.x0 : R.x1; // from this player's own end of the map
  if (b > (wallKind(d) ? FRONT_X : BUILD_X)) return b <= FRONT_X ? 'Only walls stand here' : 'Past your build line';
  if (a < BUILD_EDGE) return 'Too close to the edge of the map';
  const [y0, y1] = landBand(P);
  if (R.y0 < y0 || R.y1 > y1) return 'Outside your base';
  if (d.sea) {
    if (!HAS_SEA) return 'Needs a coast';
    const far = quayFace(s, x, y), dir = far ? backDir(x) : seaDir(s, y);
    const inn = { x0: R.x0, x1: R.x1, y0: R.y0, y1: R.y1 }, out = { x0: R.x0, x1: R.x1, y0: R.y0, y1: R.y1 }; // the back of the quay, and its front
    if (far) { inn[dir > 0 ? 'x1' : 'x0'] = x; out[dir > 0 ? 'x0' : 'x1'] = x; } else { inn[dir > 0 ? 'y1' : 'y0'] = y; out[dir > 0 ? 'y0' : 'y1'] = y; }
    if (anyPt(inn, (px, py) => groundOf(s, px, py) !== 0)) return 'The back of the quay must stand on dry land';
    if (!anyPt(out, (px, py) => groundOf(s, px, py) === 1)) return 'Sea buildings must touch the water';
  } else {
    let wet = false;
    if (anyPt(R, (px, py) => { const g = groundOf(s, px, py); if (g === 1) wet = true; return g !== 0; })) return wet ? 'Only sea buildings stand in the water' : 'Rough ground';
  }
  return null;
}
// Why this building cannot stand here for this player (null: it can). extra: more footprints to keep clear of (the AI sizing
// up its room, a row of walls laid in one go).
function spotErr(s, pl, d, x, y, extra) {
  const P = s.players[pl];
  if (!P || !d) return 'Not a place to build';
  if (!(Number.isFinite(x) && Number.isFinite(y))) return 'Not a place to build';
  const R = footRect(s, d, x, y), e = groundErr(s, P, d, R, x, y);
  if (e) return e;
  for (const o of s.buildings) if (o.alive && rectsMeet(R, footRect(s, o.def, o.x, o.y))) return 'Too close to ' + (o.hq ? 'the HQ' : o.pl === pl ? 'your ' + o.def.name : o.def.name);
  if (extra) for (const r of extra) if (rectsMeet(R, r)) return 'Too close to another building';
  return null;
}
// Where a player's quays stand on the shore beside their base: the y of a sea building whose quay just reaches the water's edge of their base (null:
// no sea). The view frames its home view to take it in; the panel takes clicks along it.
function shoreY(s, pl) {
  const P = s && s.players[pl];
  if (!HAS_SEA || !P) return null;
  const mid = LANE_MID + P.base * BASE_DY, dir = seaDir(s, mid), x = P.side ? W - HQ_X : HQ_X;
  for (let y = mid; Math.abs(y - mid) < LANE_H; y += dir * 2) if (groundOf(s, x, y) === 1) return y - dir * QUAY_OUT;
  return null;
}
// The y where a quay of this size at x stands flush with the shore: the furthest inland that its front still touches the water
// (null: the shore there takes none). Kept per map (the shore never moves).
const QUAYS = new WeakMap();
function quayY(s, P, d, x) {
  if (!HAS_SEA || !s.map) return null;
  let m = QUAYS.get(s.map); if (!m) QUAYS.set(s.map, m = new Map());
  const f = footHalf(d), k = x + ',' + f[0] + ',' + P.base;
  if (m.has(k)) return m.get(k);
  const sy = shoreY(s, P.id), mid = LANE_MID + P.base * BASE_DY, dir = seaDir(s, mid);
  let out = null;
  if (sy != null) for (let y = sy - dir * 60; Math.abs(y - sy) <= 60; y += dir) if (!quayFace(s, x, y) && !groundErr(s, P, d, footRect(s, d, x, y), x, y)) { out = y; break; }
  m.set(k, out);
  return out;
}
// The same along the back shore: the x where a quay of this size at y stands flush with the water behind the base (null: no water
// there, or the shore takes none). Its rows run CELL_W apart from the middle of the HQ, a quay being as long there as beside it.
function quayX(s, P, d, y) {
  if (!HAS_SEA || !s.map || !s.map.sea || !s.map.sea.back) return null;
  let m = QUAYS.get(s.map); if (!m) QUAYS.set(s.map, m = new Map());
  const f = footHalf(d), k = 'b' + y + ',' + f[0] + ',' + P.id;
  if (m.has(k)) return m.get(k);
  let out = null;
  for (let xo = LAND_X + CELL_W; xo >= LAND_X - 2 * CELL_W; xo--) {
    const x = P.side ? W - xo : xo;
    if (quayFace(s, x, y) && !groundErr(s, P, d, footRect(s, d, x, y), x, y)) { out = x; break; }
  }
  m.set(k, out);
  return out;
}
const QUAY_1 = { cat: 'defense', sea: true, cells: 1 };
function shoreX(s, pl) { const P = s && s.players[pl]; return P ? quayX(s, P, QUAY_1, gridY0(P)) : null; } // where a player's quays stand on the shore behind their base (null: no water there)
function backRows(P, d) { // the rows of the back shore's quay spots, from the middle out
  const [y0, y1] = landBand(P), h = footHalf(d)[0], m = gridY0(P), out = [];
  for (let y = m - CELL_W * Math.floor((m - y0) / CELL_W) + h; y + h <= y1; y += CELL_W) out.push(y);
  return out.sort((a, b) => Math.abs(a - m) - Math.abs(b - m) || a - b);
}
// The grid's spot (a building's middle) nearest (x, y) for this building, whether it fits or not: { x, y }.
function gridY0(P) { return LANE_MID + (P ? P.base * BASE_DY : 0); } // a grid line through the middle of the player's HQ
const WALL_Y0 = TOP - 4; // wall rows: 48 apart from the top of the base, 14 of them, a little past the lane's edges at both ends
function snapLock(s, P, d, x, y) {
  const k = footKind(d), [hx, hy] = footHalf(d), half = k === 'wall' || k === 'line', gx = half ? CELL_W / 2 : CELL_W;
  const xo = P.side ? W - x : x, i = Math.round((xo - GRID_X0 - hx) / gx), cx = GRID_X0 + hx + i * gx, X = P.side ? W - cx : cx;
  if (k === 'sea') { // the spot along the nearer shore
    const q = quayY(s, P, d, X), m = gridY0(P), Y = m + hx + Math.round((y - m - hx) / CELL_W) * CELL_W, b = quayX(s, P, d, Y);
    if (b != null && (q == null || Math.abs(b - x) + Math.abs(Y - y) < Math.abs(X - x) + Math.abs(q - y))) return { x: b, y: Y };
    return { x: X, y: q != null ? q : Math.round(y) };
  }
  const y0 = half ? WALL_Y0 + P.base * BASE_DY : gridY0(P), gy = half ? 2 * WALL_HY : CELL_H;
  return { x: X, y: y0 + hy + Math.round((y - y0 - hy) / gy) * gy };
}
// Every quay spot of the grid on a player's shores, taken or not: along the water beside the base, then along the water behind it.
function quaySpots(s, P, d) {
  const out = [], h = footHalf(d)[0];
  for (let xo = GRID_X0 + h; xo + h <= BUILD_X; xo += CELL_W) { const x = P.side ? W - xo : xo, y = quayY(s, P, d, x); if (y != null) out.push({ x, y }); }
  for (const y of backRows(P, d)) { const x = quayX(s, P, d, y); if (x != null) out.push({ x, y }); }
  return out;
}
// The spot where this building locks on nearest (x, y), within r (default: about its own size): a spot of the grid, or one
// flush against a building already standing (a side, its ends lined up). null: none that fits near. The panel's ghost and a
// click snap to it; the AI's layout is the grid itself (aiSpots).
function lockSpot(s, pl, key, x, y, r) {
  const d = typeof key === 'string' ? BUILDINGS[key] : key, P = s.players[pl];
  if (!d || !P || !Number.isFinite(x) || !Number.isFinite(y) || d.cat === 'mine') return null;
  const k = footKind(d), [hx, hy] = footHalf(d), half = k === 'wall' || k === 'line', gx = half ? CELL_W / 2 : CELL_W, gy = half ? 2 * WALL_HY : CELL_H;
  const lim = r != null ? r : Math.max(hx, hy) * 2 + 24;
  let best = null, bd = lim * lim;
  const at = (cx, cy, pref) => {
    const dd = (cx - x) * (cx - x) + (cy - y) * (cy - y) - pref;
    if (dd < bd && !spotErr(s, pl, d, cx, cy)) { bd = dd; best = { x: cx, y: cy }; }
  };
  if (k === 'sea') for (const p of quaySpots(s, P, d)) if (Math.abs(p.x - x) < lim && Math.abs(p.y - y) < lim) at(p.x, p.y, 40);
  const c = snapLock(s, P, d, x, y), sx = P.side ? -1 : 1;
  if (k !== 'sea') for (let di = -2; di <= 2; di++) {
    const X = c.x + sx * di * gx;
    for (let dj = -2; dj <= 2; dj++) at(X, c.y + dj * gy, 40);
  }
  for (const o of s.buildings) { // flush against a building near (one set off the grid, or a quay along the shore)
    if (!o.alive || Math.abs(o.x - x) > lim + 60 || Math.abs(o.y - y) > lim + 60) continue;
    const R = footRect(s, o.def, o.x, o.y);
    if (k === 'sea') {
      if (!o.def.sea) continue;
      if (quayFace(s, o.x, o.y)) for (const Y of [R.y0 - hx, R.y1 + hx]) { const q = quayX(s, P, d, Y); if (q != null) at(q, Y, 0); }
      else for (const X of [R.x0 - hx, R.x1 + hx]) { const q = quayY(s, P, d, X); if (q != null) at(X, q, 0); }
      continue;
    }
    for (const [cx, cy] of [[R.x1 + hx, R.y0 + hy], [R.x1 + hx, R.y1 - hy], [R.x0 - hx, R.y0 + hy], [R.x0 - hx, R.y1 - hy],
      [R.x0 + hx, R.y0 - hy], [R.x1 - hx, R.y0 - hy], [R.x0 + hx, R.y1 + hy], [R.x1 - hx, R.y1 + hy]]) at(cx, cy, 0);
  }
  return best;
}
// The free cells of a player's land (each { x, y }, a cell's middle): the grid the panel shows while a building is being placed.
// For a wall or a line work the wall ground's cells are among them; for anything else the wall ground is listed apart, wall: true
// on each of its cells, so that the view can mark it as shut. sea: the quay spots along its shores instead (for this sea building).
function lockCells(s, pl, key) {
  const P = s.players[pl], d = typeof key === 'string' ? BUILDINGS[key] : key, out = [];
  if (!P) return out;
  if (d && d.sea) return quaySpots(s, P, d).filter(p => !spotErr(s, pl, d, p.x, p.y));
  const [y0, y1] = landBand(P), m = gridY0(P), one = { cat: 'support' }, wl = { cat: 'wall', hx: CELL_W / 2, hy: CELL_H / 2 };
  for (let xo = GRID_X0 + CELL_W / 2; xo < FRONT_X; xo += CELL_W) for (let y = m - CELL_H * Math.floor((m - y0) / CELL_H) + CELL_H / 2; y + CELL_H / 2 <= y1; y += CELL_H) {
    const X = P.side ? W - xo : xo, front = xo > BUILD_X;
    if (front ? y + CELL_H / 2 <= LANE_H + P.base * BASE_DY && !spotErr(s, pl, wl, X, y) : !spotErr(s, pl, one, X, y)) out.push(front ? { x: X, y, wall: true } : { x: X, y });
  }
  return out;
}
// A build order's spot, as whole numbers (online games send it as is; every browser rounds it the same way), or null. Tests and
// tools may also name a spot of the old build grid by its number (gridPos: 0-87 the grid, WALL0.. the two wall lines).
function spotOf(at, P) {
  if (typeof at === 'number') return P && Number.isInteger(at) && (gridFree(at) || (at >= WALL0 && at < WALL0 + 2 * WALLS)) ? gridPos(P.side, at, P.base) : null;
  return at && typeof at === 'object' && Number.isFinite(+at.x) && Number.isFinite(+at.y) ? { x: Math.round(+at.x), y: Math.round(+at.y) } : null;
}
// The old build grid's spots, by number (tests, tools and the test room still name them): the 8 x 11 grid round the HQ, rows 46
// apart from its middle as before; columns 0-2 on the three lock grid columns right behind the HQ, 3 the HQ's, 4-7 in front as far from the
// HQ as they always were (52 apart: off the lock grid; the test room snaps them on to it, snapLock); and the two wall lines at
// the front of the wall ground (inner, outer), WALLS rows each from the top of the base.
function wallLine(i) { return i >= WALL0 ? ((i - WALL0) / WALLS) | 0 : 0; } // 0 inner, 1 outer
function gridPos(side, i, k) { // k: which of the side's bases (the island map has two, the lower one BASE_DY further down)
  let x, y;
  const c = i % COLS;
  if (i >= WALL0) { x = FRONT_X - CELL_W * 3 / 4 + wallLine(i) * CELL_W / 2; y = WALL_Y0 + WALL_HY + (i - WALL0) % WALLS * 2 * WALL_HY; }
  else { x = c < 3 ? HQ_X - CELL_W * (3.5 - c) : c === 3 ? HQ_X : BUILD_X - CELL_W * 3 / 4 - (398 - 52 * c); y = LANE_MID + (((i / COLS) | 0) - (ROWS - 1) / 2) * 46; }
  return { x: side === 0 ? x : W - x, y: y + (k ? k * BASE_DY : 0) };
}
const gridFree = i => i >= 0 && i < MAX_SLOTS && !HQ_CELLS.includes(i); // a grid spot the HQ does not cover
// The AI's layout (it has no hand to place with): the lock grid, in the order it always built. Defenses from the front, the rest from the back, a column at a time, rows from the middle out; walls on the inner line, then
// the outer, at the front of the wall ground; quays along the shore beside the base from the HQ out, then along the shore behind
// it from the middle out (fishing wharfs the other way round: the water behind the base is the safe one). After the grid (out.nLock spots) a finer
// lattice over the rest of its land in the same order, so a base that a player has built over off the grid still finds room.
const SPOTS = new Map(); // the AI's spots by map size, side, base, kind and size (a pure function of those: the same on every machine)
function aiSpots(P, d) {
  const k = footKind(d), n = cellsOf(d), kind = k === 'sea' ? (d.fishing ? 'fish' : 'sea') : k === 'wall' || k === 'line' ? 'wall' : d && d.cat === 'defense' && !d.arty ? 'front' : 'back';
  const key = [W, H, BASE_DY, HAS_SEA ? 1 : 0, P.side, P.base, kind, n].join();
  let out = SPOTS.get(key);
  if (out) return out;
  out = [];
  const X = x => P.side === 0 ? x : W - x, [y0, y1] = landBand(P), mid = gridY0(P), [hx, hy] = footHalf(d);
  const yEnd = Math.min(y1, BOT + 2 + P.base * BASE_DY);
  const midOut = list => list.sort((p, q) => Math.abs(p - mid) - Math.abs(q - mid) || p - q);
  if (k === 'sea') { // columns from the HQ out, rows from the middle out (autoSpot finds each one's quay)
    const cols = [], back = LAND_X ? backRows(P, d).map(y => ({ x: null, y })) : [];
    for (let x = GRID_X0 + hx; x + hx <= BUILD_X; x += CELL_W) cols.push(x);
    cols.sort((a, b) => Math.abs(a - HQ_X) - Math.abs(b - HQ_X) || a - b);
    if (kind === 'fish') out.push(...back);
    for (const x of cols) out.push({ x: X(x), y: null });
    if (kind !== 'fish') out.push(...back);
    out.nLock = out.length;
  } else if (kind === 'wall') {
    for (let l = 0; l < WALL_LINES; l++) for (const r of WALL_ORDER) out.push(gridPos(P.side, WALL0 + l * WALLS + r, P.base));
    out.nLock = out.length;
    const rows = midOut(Array.from({ length: Math.floor((yEnd - y0) / WALL_HY) }, (_, j) => y0 + WALL_HY + j * WALL_HY).filter(y => y + WALL_HY <= yEnd));
    for (let x = FRONT_X - CELL_W * 5 / 4; x >= BUILD_X - 7 * CELL_W / 2; x -= CELL_W / 2) for (const y of rows) out.push({ x: X(x), y });
  } else {
    const front = kind === 'front', xs = [], ys = [];
    for (let x = GRID_X0 + hx; x + hx <= BUILD_X; x += CELL_W) xs.push(x);
    if (front) xs.reverse();
    for (let y = mid - CELL_H * Math.floor((mid - y0) / CELL_H) + hy; y + hy <= yEnd; y += CELL_H) if (y - hy >= y0) ys.push(y);
    midOut(ys);
    for (const x of xs) for (const y of ys) out.push({ x: X(x), y });
    out.nLock = out.length;
    const rows = midOut(Array.from({ length: Math.ceil((yEnd - y0) / 23) }, (_, j) => y0 + hy + j * 23).filter(y => y + hy <= yEnd)), fx = [];
    for (let x = LAND_X + BUILD_EDGE + hx; x <= BUILD_X - hx; x += 13) fx.push(x);
    if (front) fx.reverse();
    for (const x of fx) for (const y of rows) out.push({ x: X(x), y });
  }
  SPOTS.set(key, out);
  return out;
}
// Where a building goes when the order names no spot (the AI, the test room, a mine-like quick build): the first of the AI's
// spots it fits; missile defense and the Aegis veil where their ring guards the most (coverSpot). null: no room.
function autoSpot(s, pl, key) {
  const d = typeof key === 'string' ? BUILDINGS[key] : key, P = s.players[pl];
  if (!d || !P || (d.sea && !HAS_SEA)) return null;
  if (coverR(d)) return coverSpot(s, pl, d).p;
  const T = takenGround(s, P), known = roomKnown(s, P, T), [hx, hy] = footHalf(d), k = [footKind(d), cellsOf(d), hx, hy, d.fishing ? 1 : 0, d.cat === 'defense' && !d.arty ? 1 : 0, wallKind(d) ? 1 : 0].join();
  if (known.has(k)) return known.get(k);
  let spot = null;
  for (const p of aiSpots(P, d)) {
    const x = p.x != null ? p.x : quayX(s, P, d, p.y), y = p.y != null ? p.y : quayY(s, P, d, p.x);
    if (x != null && y != null && spotFree(s, P, d, x, y, T)) { spot = p.x != null && p.y != null ? p : { x, y }; break; }
  }
  known.set(k, spot);
  return spot;
}
// What autoSpot and roomFor found out for each size of building, by player: it holds until a building on the player's land comes or goes or
// the ground changes. A computer opponent asks for a spot some forty times each time it thinks, for a handful of sizes, and in a
// full base every one of those searches ran through all of its land. (never part of the battle's state)
const ROOM = new WeakMap();
function roomKnown(s, P, T) {
  let l = ROOM.get(s); if (!l) ROOM.set(s, l = []);
  const ver = s.map ? s.map.ver : 0, r = l[P.id];
  if (r && r.map === s.map && r.ver === ver && r.a.length === T.a.length && r.a.every((v, i) => v === T.a[i])) return r.known;
  l[P.id] = { map: s.map, ver, a: T.a.slice(), known: new Map() };
  return l[P.id].known;
}
// The same answer as !spotErr(), for the searches that try a thousand spots in a row: T holds the ground of every standing
// building on the player's land (takenGround: [x0, x1, y0, y1] each, n of them), and the one in the way of the last spot, which is most
// often in the way of the next one too, is tried first. In a full late base each search used to work out every building's ground anew
// for every spot: a stop of a tenth of a second whenever a computer opponent thought (GEP 2026-12-22).
function takenGround(s, P) {
  const T = { a: [], n: 0, hit: 0 }, [y0, y1] = landBand(P);
  for (const o of s.buildings) {
    if (!o.alive) continue;
    const R = footRect(s, o.def, o.x, o.y);
    if ((P.side ? R.x1 > W - FRONT_X : R.x0 < FRONT_X) && R.y1 > y0 && R.y0 < y1) takeGround(T, R);
  }
  return T;
}
function takeGround(T, R) { T.a.push(R.x0, R.x1, R.y0, R.y1); T.n++; }
function spotFree(s, P, d, x, y, T) {
  const R = footRect(s, d, x, y), a = T.a, x0 = R.x0, x1 = R.x1, y0 = R.y0, y1 = R.y1;
  let i = T.hit * 4;
  if (T.n && x0 < a[i + 1] && a[i] < x1 && y0 < a[i + 3] && a[i + 2] < y1) return false;
  for (i = 0; i < a.length; i += 4) if (x0 < a[i + 1] && a[i] < x1 && y0 < a[i + 3] && a[i + 2] < y1) { T.hit = i / 4; return false; }
  return !groundErr(s, P, d, R, x, y);
}
// How many more plain buildings still fit on this player's land, counting up to n (the AI's sense of a full base): one after
// another on the first free spots of its layout.
const ROOM_D = { cat: 'support' };
function roomFor(s, pl, n) {
  const P = s.players[pl];
  if (!P) return 0;
  const T = takenGround(s, P), known = roomKnown(s, P, T), key = 'room ' + n;
  if (known.has(key)) return known.get(key);
  let k = 0;
  for (const p of aiSpots(P, ROOM_D)) {
    if (k >= n) break;
    if (spotFree(s, P, ROOM_D, p.x, p.y, T)) { takeGround(T, footRect(s, ROOM_D, p.x, p.y)); k++; }
  }
  known.set(key, k);
  return k;
}
// The spot nearest (x, y), within r, where this building fits, off the grid (Alt in the panel): a click a little off still
// builds (the view's ghost snaps to it).
function nearSpot(s, pl, key, x, y, r) {
  const d = typeof key === 'string' ? BUILDINGS[key] : key;
  if (!d) return null;
  x = Math.round(x); y = Math.round(y);
  if (!spotErr(s, pl, d, x, y)) return { x, y };
  for (let ring = 2; ring <= (r || 20); ring += 2) {
    let best = null, bd = Infinity;
    for (let dy = -ring; dy <= ring; dy += 2) for (let dx = -ring; dx <= ring; dx += 2) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
      const dd = dx * dx + dy * dy;
      if (dd < bd && !spotErr(s, pl, d, x + dx, y + dy)) { bd = dd; best = { x: x + dx, y: y + dy }; }
    }
    if (best) return best;
  }
  return null;
}
// ---------- players and bases ----------
// s.players has one entry per base: P.id its index, P.side its side (0 blue, 1 red), P.base which of the side's bases (0 the top
// one). Player p's side is p & 1 and its base p >> 1, so on the lane the players are just the two sides. Every building,
// mine and unit carries both: .side for the battle (who fights whom, who sees what) and .pl for its owner (whose Material,
// Age, doctrines and perks). Functions that act for a player (build, sell, upgrade, ageUp, muster...) take the player index
// where the lane code took the side; on the lane they are the same number.
const plOf = o => o.pl != null ? o.pl : o.side;
const homeMid = (s, o) => { const P = s.players[plOf(o)]; return LANE_MID + (P ? P.base * BASE_DY : 0); }; // the middle row of its owner's base
const teamOf = (s, side) => s.players.filter(P => P.side === side); // a side's players
function hqOf(s, pl) { return s.buildings.find(b => b.hq && b.pl === pl && b.alive) || null; }
const sideHQ = (s, side) => s.buildings.find(b => b.hq && b.side === side && b.alive) || null; // any HQ still standing on that side
// The enemy HQ a ground unit (or plane) marches on. With several bases a side every army parts evenly between the enemy bases
// (u.goal, the enemy player); once one has fallen, those sent against it turn to the nearest that still stands.
function goalHQ(s, u) {
  if (s.players.length < 3) return null;
  const hq = u.goal != null ? hqOf(s, u.goal) : null;
  if (hq) return hq;
  let o = null, near = Infinity;
  for (const b of s.buildings) if (b.hq && b.alive && b.side !== u.side) { const d = Math.abs(b.y - u.y); if (d < near) { near = d; o = b; } }
  if (o) u.goal = o.pl;
  return o;
}

// ---------- game setup ----------
const AGE_AT = { easy: [0, 420, 840, 1260, 1680], normal: [0, 300, 600, 900, 1200], hard: [0, 240, 480, 720, 960] }, AI_GAP = { easy: 8, normal: 5, hard: 4 };
function createGame(opts) {
  opts = opts || {};
  const diff = opts.difficulty || 'normal', mapKind = useMap(mapFor((opts.mode || 'match') === 'match' ? opts.map : 'lane', opts.cmdrs)), np = MAPS[mapKind].np;
  const s = {
    t: 0, mode: opts.mode || 'match', mapKind, difficulty: diff, rs: (opts.seed || 7) >>> 0, rand: null, fog: opts.mode !== 'sandbox',
    units: [], buildings: [], mines: [], projs: [], strikes: [], texts: [], fx: [], events: [], nextId: 1, winner: null, result: null,
    players: [...Array(np).keys()].map(id => ({ id, side: id & 1, base: id >> 1, race: 'human', age: 1, mat: 400, research: 0, mods: emptyMods(), supply: STRUCT[1].supply, demand: 0, ratio: 1, rate: 1, income: 5, seaInc: 0, kills: 0, lost: 0, perks: [], perkBuys: [0, 0, 0, 0, 0, 0] })),
    vis: [new Set(), new Set()], seen: [new Map(), new Map()], visT: 0, reveal: [{ all: 0, blds: 0 }, { all: 0, blds: 0 }],
    ai: { next: 3, ageAt: AGE_AT[diff] || AGE_AT.normal }
  };
  s.rand = randOf(s);
  if (opts.test && s.mode === 'match' && (mapKind === 'lane' || mapKind === 'coast') && !opts.cmdrs) { s.test = { wall: opts.test.wall !== false, esc: 1 }; s.fog = false; } // the test room (testThink): no fog
  if (opts.cmdrs) setupTeams(s, opts.cmdrs);
  else if (np > 2) setupTeams(s, [{ side: 0, name: 'You' }, { side: 1, ai: true }]); // a solo island game: you and an AI ally against two AIs
  s.cap = capFor(s.cmdrs ? Math.max(...[0, 1].map(side => s.cmdrs.filter(c => c.side === side).length)) : 1); // a team's total
  shareCaps(s);
  // Each player (base) plays one race: opts.races[player], else its first commander's choice, else Humanity. 'random' is drawn
  // here from the match's own random numbers, so every machine in an online match draws the same race.
  for (const P of s.players) {
    const c = s.cmdrs && s.cmdrs.find(x => x.pl === P.id && x.race);
    let r = (opts.races && opts.races[P.id]) || (c && c.race) || 'human';
    if (r === 'random') r = RACE_KEYS[(s.rand() * RACE_KEYS.length) | 0];
    P.race = RACES[r] ? r : 'human';
  }
  // the ground between the bases: generated from the seed (terrain.js); each half (island: each quarter) is its player's race's
  // land (GEP 2026-12-21), mirror-symmetric when the races are the same; opts.lands false: the old race-blind maps (tests)
  if (s.mode === 'match' && TR && opts.terrain !== false) s.map = TR.generate(opts.seed || 7, { W, H, TOP, BOT, BASE_W, BASE_DY, bases: BASES, kind: mapKind, land: MAPS[mapKind].land, back: LAND_X, open: opts.terrain === 'open',
    races: opts.lands === false ? null : s.players.map(P => P.race), relief: opts.lands !== false && opts.relief !== false }); // (relief false: the flat ground and round mountains of before 2026-12-23)
  if (s.mode === 'match') for (const P of s.players) {
    const hq = addBuilding(s, P.id, null, null);
    hq.x = P.side === 0 ? HQ_X : W - HQ_X; hq.y = LANE_MID + P.base * BASE_DY;
  }
  if (s.mode === 'match') for (const P of s.players) recalc(s, P.id); // race traits (the Dwarves' income) count from the first second
  if (s.test) { // the test room: its HQ cannot fall, the middle wall from the start; it can open in any Age, with Material in hand
    if (opts.test.age > 1) { testAges(s, opts.test.age); s.texts = []; }
    if (opts.test.mat > 0) s.players[0].mat = Math.min(TEST_MAT, Math.floor(opts.test.mat));
    hqOf(s, 1).immortal = true; testMidWall(s, 1); s.ai.next = TEST_GAP;
  }
  return s;
}
// ---------- teams (online and custom matches): every commander has a base of their own ----------
// GEP 2026-12-21: "in 2v2 each player can be on his own age and the resources are not shared". Nobody shares a base, an Age or
// Material with a teammate any more (until then teammates on the lane shared one base, with a wallet each and a shared Age
// fund). s.cmdrs lists every seat: { id, side, pl (the player, i.e. the base, it commands), k (always 0: one seat a base; kept
// for older callers), name, ai, diff, pid }. The j-th commander of a side takes that side's j-th base (on the island the 1st
// the north base, the 2nd the south one), and a base nobody takes gets an AI, so every base has a commander.
// A team bigger than a map's bases a side plays on the smallest map with room for it (mapFor).
const teamSeats = cmdrs => cmdrs ? Math.max(1, ...[0, 1].map(side => cmdrs.filter(c => (c.side ? 1 : 0) === side).length)) : 1; // the bigger team's seats
function mapFor(kind, cmdrs) {
  const n = teamSeats(cmdrs), fits = k => MAPS[k].np / 2 >= n;
  if (!MAPS[kind]) kind = 'lane';
  if (fits(kind)) return kind;
  const k = Object.keys(MAPS).filter(fits).sort((a, b) => MAPS[a].np - MAPS[b].np)[0];
  if (!k) throw new Error(`A team of ${n} needs ${n} bases a side, and no map has that many`);
  return k;
}
function setupTeams(s, list) {
  s.cmdrs = list.map((c, i) => ({ id: i, side: c.side ? 1 : 0, pl: 0, k: 0, name: String(c.name || (c.ai ? 'AI' : 'Player ' + (i + 1))).slice(0, 16), ai: !!c.ai,
    diff: AGE_AT[c.diff] ? c.diff : s.difficulty, pid: c.pid || null, race: RACES[c.race] || c.race === 'random' ? c.race : null, next: 3 + i * 0.6 }));
  const nb = s.players.length / 2; // bases per side
  if (nb > 1) for (const side of [0, 1]) for (let b = s.cmdrs.filter(c => c.side === side).length; b < nb; b++) // an empty base gets an AI
    s.cmdrs.push({ id: s.cmdrs.length, side, pl: 0, k: 0, name: 'AI', ai: true, diff: s.difficulty, pid: null, next: 3 + s.cmdrs.length * 0.6 });
  for (const side of [0, 1]) s.cmdrs.filter(c => c.side === side).forEach((c, j) => {
    if (j >= nb) throw new Error('More commanders than bases on a side'); // createGame picks a map with room (mapFor)
    c.pl = side + 2 * j;
  });
}
// Orders and AI turns run through asCmd and the UI reads through peek and purseOf. With one commander a base they are plain
// calls on the player's own Material; they stay so the callers keep one shape.
function asCmd(s, pl, k, fn) { return fn(); }
function peek(s, pl, k, fn) { return fn(); }
function purseOf(s, pl) { return s.players[pl].mat; }
function gainAll(P, v) { P.mat += v; }
// ---------- records ----------
// To the JavaScript engine a record is of the kind its fields make, in the order they came. Units got theirs one by one as the battle
// went, so a match had thousands of kinds, and every loop over units and buildings ran at less than half its speed. So a record has
// every field from the start, in one order, those that come later still unset: a step of a battle of 540 units took 35 ms before and
// 16 after, and the battle goes exactly as it did. A new field belongs in this list too (without it: slower again, nothing else).
// (A function and not one `{ ... }`: with more than 128 fields the engine made the first eleven units of every battle a kind each,
// and that was enough to have every place that reads a unit look its fields up the slow way for the rest of the battle.)
function UnitRecord() {
  const U = undefined;
  this.id = 0; this.kind = 'unit'; this.side = 0; this.pl = 0; this.key = ''; this.def = null; this.x = 0.5; this.y = 0.5; this.r = 0.5;
  this.age = 1; this.cls = ''; this.armor = 0.5; this.tough = 0.5; this.rangeMult = 0.5; this.lvl = 0.5; this.spd = 0.5; this.rof = 0.5;
  this.fly = false; this.arty = false; this.hp = 0.5; this.maxHp = 0.5; this.alive = true; this.incoming = 0.5; this.weapons = null; this.ws = null;
  this.charged = false; this.ammo = U; this.cost = 0.5; this.homeX = U; this.homeY = U; this.face = 1; this.moving = true; this.plane = false;
  this.alt = 0.5; this.locks = U; this.stallX = U; this.stallY = U; this.stallT = U; this.mob = U; this.nav = U; this.avA = U; this.avS = U;
  this.hx = U; this.hy = U; this.ox = U; this.oy = U; this.terr = U; this.cover = U; this.hide = U; this.highK = U; this.terrK = U; this.crater = U;
  this.home = U; this.homeDmg = U; this.vx = U; this.vy = U; this.homeHp = U; this.from = U; this.blv = U; this.ab = U; this.bf = U; this.aim = U;
  this.killType = U; this.killProj = U; this.hurtT = U; this.shotT = U; this.queue = U; this.upT = U; this.asks = U; this.askAt = U; this.blockedBy = U; this.side_step = U; this.sideT = U;
  this.bump = U; this.lastText = U; this.avoid = U; this.hold = U; this.crewOf = U; this.crewK = U; this.inPost = U; this.lineFx = U; this.vk = U;
  this.blind = U; this.losSpot = U; this.auraFx = U; this.terror = U; this.siegeK = U; this.thorns = U; this.leech = U; this.stand = U;
  this.unstop = U; this.aura = U; this.auraT = U; this.layT = U; this.run = U; this.runAt = U; this.runI = U; this.lock = U; this.ext = U;
  this.runX = U; this.runY = U; this.runEnd = U; this.passT = U; this.rallyT = U; this.rearmAt = U; this.recall = U; this.wg = U; this.wc = U;
  this.wq = U; this.wo = U; this.wn = U; this.digX = U; this.digY = U; this.wdig = U; this.wD = U; this.wF = U; this.wG = U; this.wS = U;
  this.wT = U; this.wH = U; this.supK = U; this.supT = U; this.head = U; this.px = U; this.py = U; this.lockUntil = U; this.hxHp = U; this.extT = U;
  this.ward = U; this.wardT = U; this.wardMax = U; this.wardK = U; this.homeTough = U; this.homeRof = U; this.wm = U; this.wx = U; this.by = U;
  this.wk = U; this.sea = U; this.laneY = U; this.gunA = U; this.fishing = U; this.atGoal = U; this.dread = U; this.dreadT = U; this.xg = U;
  this.xt = U; this.xe = U; this.goal = U; this.wM = U; this.acc = U; this.fishX = U; this.fishY = U; this.fleeT = U; this.friedT = U; this.k = U;
  this.revived = U; this.rootT = U; this.sh = U; this.shMax = U; this.shT = U; this.stunImm = U; this.stunT = U; this.sub = U; this.det = U;
  this.dome = U; this.domeT = U; this.gone = U; this.noShot = U; this.patK = U; this.pinned = U; this.repT = U; this.screenT = U; this.staked = U;
  this.stock = U; this.fuel = U; this.yard = U; this.undying = U; this.waitT = U; this.wardCd = U; this.wA = U; this.wing = U; this.risen = U; this.sabK = U; this.sabT = U;
  this.warHitT = U;
  this.detour = U; this.lookT = U; this.heldT = U; this.turnK = U; this.standT = U; this.aside = U; this.gapT = U; this.hurry = U; // (terrain.js: its way round the others)
  this.carrier = U; this.cx = U; this.cy = U; this.wingK = U; this.readyT = U; this.launchT = U; this.retire = U; this.undone = U;
}
UnitRecord.prototype = Object.prototype; // a plain object like any other
const unitRecord = () => new UnitRecord();
const bldRecord = () => ({ id: 0, kind: 'building', side: 0, pl: 0, base: 0, key: null, def: null, x: 0.5, y: 0.5, r: 0.5, wall: false, age: 1, cls: 'str', armor: 0.5, hp: 0.5, maxHp: 0.5, alive: true, incoming: 0.5, prog: 0.5,
    cost: 0.5, paid: 0.5, ws: null, hq: false, level: 1, picks: null, timer: 0.5, abmCd: 0.5, extra: 0.5,
    weapons: undefined, upK: undefined, rangeMult: undefined, rof: undefined, locks: undefined, cons: undefined, consT: undefined, dk: undefined, doneT: undefined, up: undefined, hqHpM: undefined, defHpM: undefined,
    pk: undefined, tough: undefined, kit: undefined, kitAi: undefined, kitPaid: undefined, crewKey: undefined, crewFull: undefined, crewT: undefined, war: undefined, shotT: undefined, aim: undefined, blind: undefined,
    stK: undefined, by: undefined, killType: undefined, killProj: undefined, ramN: undefined, ramCd: undefined, ramT: undefined, abmK: undefined, lx: undefined, ly: undefined, wing: undefined, wingAi: undefined,
    sh: undefined, shMax: undefined, shT: undefined, aiAim: undefined, aimR: undefined, boat: undefined, broken: undefined, burstT: undefined, charges: undefined, crushT: undefined, kitShort: undefined, runs: undefined,
    shK: undefined, shells: undefined, shellsAi: undefined, sold: undefined, vgK: undefined, vrK: undefined, wC: undefined, wD: undefined, wF: undefined, wG: undefined, wT: undefined, lastText: undefined,
});
// what a weapon of theirs remembers: when it fires again, its target, and what it found out about the line to it (all of it from the start too)
const weaponState = cd => ({ cd, target: null, retarget: 0, lid: undefined, keepT: undefined, losId: undefined, losT: undefined, losOk: undefined, blockT: undefined, blockId: undefined,
  wasteId: undefined, waste: undefined, wasteT: undefined });
// an empty one for a battle that comes from a snapshot (lockstep.js): every field unset
function blankRecord(kind) { const o = kind === 'unit' ? unitRecord() : kind === 'building' ? bldRecord() : kind === 'weapon' ? weaponState(0) : {}; for (const k in o) o[k] = undefined; return o; }
function mkStructure(s, pl, key, at, age) { // pl: the owner (the player index; on the lane, the side); at: its spot { x, y }
  const st = STRUCT[age], O = s.players[pl], side = O ? O.side : pl & 1, base = O ? O.base : 0;
  const R = RACES[raceOf(O)], def = key ? BUILDINGS[key] : defForm({ name: (R.hq && R.hq[age]) || st.hqName, cat: 'hq', cost: 1000 });
  if (!key && st.veil) def.shield = st.veil; // the Age 5 HQ's own veil
  let hp = key ? (def.hp || st.hp) : st.hqHp;
  const wall = def.cat === 'wall' && !def.line; // line works sit on the wall lines too, but do not block
  if (s.mode === 'match' && (def.cat === 'defense' || def.cat === 'wall')) hp *= 1 + perkSum(s.players[pl], 'defHp');
  const p = at || { x: 0, y: MID };
  const b = Object.assign(bldRecord(), { id: s.nextId++, kind: 'building', side, pl, base, key, def, x: p.x, y: p.y, r: wall ? 8 : def.line ? 12 : key ? BLD_R[cellsOf(def)] : 30, wall, age, cls: 'str', armor: def.armor || st.armor,
    hp, maxHp: hp, alive: true, incoming: 0, prog: 0, cost: def.cost, paid: def.cost, ws: [], hq: !key, level: 1, picks: [], timer: 0, abmCd: 0, extra: 0 });
  const pk = priceK(O, def); if (pk !== 1) { b.pk = pk; b.cost = b.paid = priceOf(O, def); } // Orc defenses and walls cost less
  if (def.family && R.docK) b.dk = R.docK; // Humanity's doctrines cost less
  if (def.shield) { b.sh = b.shMax = def.shield.hp; b.shT = -99; }
  if (def.ram) { b.ramN = def.ram.shots; b.ramT = b.ramCd = 0; } // counter-artillery: tries left, seconds to a full magazine, to the next try
  const weapons = key ? def.weapons : [HQ_GUN[age]];
  if (weapons) { b.weapons = weapons; b.ws = weapons.map(() => weaponState(0)); }
  return b;
}
function addBuilding(s, pl, key, at) {
  const b = mkStructure(s, pl, key, at, key ? BUILDINGS[key].age : s.players[pl].age);
  s.buildings.push(b);
  return b;
}

// ---------- building actions ----------
function incomeCount(s, pl) { return s.buildings.filter(b => b.alive && b.pl === pl && b.def.income).length; } // fishing wharves are Material buildings too
function strikeCount(s, pl) { return s.buildings.filter(b => b.alive && b.pl === pl && b.def.cat === 'strike').length; } // going up or finished
// Rows from the middle out (5, 4, 6, 3, 7...): the AI's base grows around its HQ and only spreads to the outer rows when it
// needs them (aiSpots).
const midFirst = n => [...Array(n).keys()].sort((a, b) => Math.abs(a - (n - 1) / 2) - Math.abs(b - (n - 1) / 2) || a - b), ROW_ORDER = midFirst(ROWS), WALL_ORDER = midFirst(WALLS);
// The ring a missile-defense battery (GEP 2026-12-18: about a third of a base), an Aegis veil (GEP 2026-12-24: nearly a whole
// one) or a counter-artillery building guards; 0 for anything else. k: a counter-artillery building's reach (b.rangeMult: levels
// and range doctrines); the others' rings stay.
function coverR(d, k) { return !d ? 0 : d.shield ? d.shield.radius : d.abm ? d.abm.radius : d.ram ? d.ram.radius * (k || 1) : 0; }
const coverKind = d => !d ? '' : d.shield ? 'veil' : d.abm ? 'abm' : d.ram ? 'ram' : '';
// The spot where a new one of these guards the most: the value of the buildings its ring would take in (the HQ 4000 more,
// as an enemy strike sees it), each counting a third as much for every one of the same kind already over it (a second battery
// still doubles up over the HQ). Counter-artillery goes where the last enemy shells came down on the base (P.shellAt), each of
// them counting like a building there; what stands near them only settles a tie. Before any have, it guards the strip behind the
// build line from the middle out, built on yet or not (RAM_FRONT): in whole matches every shell on a base came down in the 220
// units there, while the dear works stand at the back. p: null with no room; v: what that ring takes in. Ties go to the spot
// nearer the front. The AI's grid spots are weighed first, the rest of its land only when none of them is free.
const RAM_FRONT = [60, 180]; // behind the build line
// What a building counts for where buildings are weighed by their price c: what an army shoots at first (threatOf), where strikes and
// bombs go on their own (strikeSpot, layStick), what a shield is put over (coverSpot), what a doctrine for it is worth (aiMix). A
// strike building counts for a fifth: its price went up fivefold on 2026-12-26 to make it rare, not to have tanks turn from the
// enemy in front of them to the silo behind, or every missile go for the other side's silo.
const STRIKE_DEAR = 5;
function stakeOf(b, c) { return b.def && b.def.cat === 'strike' ? c / STRIKE_DEAR : c; }
function coverSpot(s, pl, d) { // pl: the player (see plOf)
  const P = s.players[pl], R = coverR(d), kind = coverKind(d), mine = s.buildings.filter(b => b.alive && b.pl === pl && b.def && b.def.cat !== 'wall'), same = mine.filter(b => coverKind(b.def) === kind);
  let hits = d.ram && shelledAgo(s, P) < 180 && P.shellAt || [];
  if (d.ram && !hits.length) { hits = []; const [y0, y1] = landBand(P), my = gridY0(P); for (const q of RAM_FRONT) for (let y = y0 + 40; y < y1; y += 60) hits.push([P.side ? W - BUILD_X + q : BUILD_X - q, y, 1 - 0.5 * Math.abs(y - my) / (y1 - y0)]); }
  const worth = o => d.ram ? stakeOf(o, o.paid || o.def.cost || 0) * 0.001 : stakeOf(o, o.paid || o.def.cost || 0) + (o.hq ? 4000 : 0);
  const over = (x, y) => { let n = 0; for (const c of same) if (hyp(x - c.x, y - c.y) <= coverR(c.def, c.rangeMult)) n++; return ipow(1 / 3, n); }; // each over its own ring (the Age 5 HQ's veil is a small one)
  const goods = mine.map(o => ({ x: o.x, y: o.y, v: worth(o) * over(o.x, o.y) }));
  for (const [x, y, k = 1] of hits) goods.push({ x, y, v: 1000 * k * over(x, y) });
  let best = null, v = -1;
  const spots = aiSpots(P, d), nGrid = spots.nLock, T = takenGround(s, P);
  for (let i = 0; i < spots.length; i++) {
    if (i === nGrid && best) break; // the grid had room: the lattice only when it is full
    const p = spots[i];
    if (!spotFree(s, P, d, p.x, p.y, T)) continue;
    let t = 0;
    for (const o of goods) if (hyp(o.x - p.x, o.y - p.y) <= R) t += o.v;
    if (t > v) { v = t; best = p; }
  }
  return { p: best, v: Math.max(0, v) };
}
// ---------- races (GEP 2026-12-18): what a player's race changes about building ----------
// A building with def.race belongs to that race alone (spawners and scout posts); every other building is shared. anyAge: it
// can be built in its Age and every later one (the Dwarf trade hall). Orc defenses and walls are 10% cheaper (priceK).
function raceOf(P) { return (P && P.race) || 'human'; }
function raceOk(P, d) { return !d.race || d.race === raceOf(P); }
function offered(P, d) { return raceOk(P, d) && (d.age === P.age || (d.anyAge && d.age <= P.age)) && (!(d.sea || d.coast) || HAS_SEA); } // on this player's build bar now
function priceK(P, d) { const R = P && RACES[raceOf(P)]; return R && R.defCost && (d.cat === 'defense' || d.cat === 'wall') ? R.defCost : 1; }
function priceOf(P, d) { const k = priceK(P, d); return k === 1 ? d.cost : Math.round(d.cost * k / 5) * 5; }
function incomeCap(P) { return MAX_INCOME + ((RACES[raceOf(P)] || {}).incomeCap || 0); }
// One of each support building per player (GEP 2026-12-21: "when a support building is built, it also becomes unavailable to be
// chosen again, unless the one built is destroyed, same way the religion building works"): an armory, a drill yard, a treasury
// and a defense school (and on a map with a sea, the ships' one: navy), of any Age, finished or still going up. A newer Age's version comes by upgrading the one it has (refit:
// it keeps its levels and doctrines). Once it is destroyed or sold, the player may build another.
function famHeld(s, side, fam) { return s.buildings.find(b => b.alive && b.pl === side && b.def.family === fam) || null; }
const aOr = n => (/^[aeiou]/i.test(n) ? 'an ' : 'a ') + n;
// Everything but the spot: why this player cannot build this now (null: they can, given room). The build bar asks this.
function buildRule(s, side, key) { // side: the player (see plOf)
  const d = BUILDINGS[key], P = s.players[side];
  if (!d) return 'Unknown building';
  if (s.mode === 'match' && !hqOf(s, side)) return 'Your base has fallen';
  if (!raceOk(P, d)) return 'Built by ' + RACES[d.race].name + ' only';
  if (d.age !== P.age && !(d.anyAge && d.age < P.age)) return d.age > P.age ? 'Needs Age ' + d.age : 'Obsolete';
  if ((d.sea || d.coast) && !HAS_SEA) return 'Needs a coast'; // sea buildings, and the ships' support building
  if (d.faith && faithBld(s, side, false)) return 'Only one ' + d.name + ' per side'; // faith: one temple per side
  if (d.war) { const w = warBld(s, side, false); if (w) return w.age < d.age ? `Only one per player: upgrade your ${w.def.name} to Age ${d.age}` : `Only one per player: you have ${aOr(w.def.name)}`; } // the war doctrine's building
  const fam = d.family && famHeld(s, side, d.family);
  if (fam) return fam.age < d.age ? `One of each support building: upgrade your ${fam.def.name} to Age ${d.age}` : `One of each support building: you have ${aOr(fam.def.name)}`;
  if (d.one && s.buildings.some(b => b.alive && b.pl === side && b.key === key)) return 'Only one ' + d.name;
  if (d.cat === 'strike' && strikeCount(s, side) >= MAX_STRIKE) return `Limit: ${MAX_STRIKE} strike buildings`;
  if (P.mat < priceOf(P, d)) return 'Not enough Material';
  if (d.cat === 'mine') return s.mines.filter(m => m.alive && m.pl === side).length >= MAX_MINES ? 'Mine limit reached' : null;
  if (d.income && incomeCount(s, side) >= incomeCap(P)) return `Limit: ${incomeCap(P)} Material buildings`;
  return null;
}
// at: the spot { x, y } a player picked on their land; none: wherever the AI's layout finds room (autoSpot).
const NO_ROOM = 'No room left in your base';
function canBuild(s, side, key, at) {
  const e = buildRule(s, side, key);
  if (e || BUILDINGS[key].cat === 'mine') return e;
  const p = spotOf(at, s.players[side]);
  if (at != null) return p ? spotErr(s, side, BUILDINGS[key], p.x, p.y) : 'Not a place to build';
  return autoSpot(s, side, key) ? null : NO_ROOM;
}
function build(s, side, key, at) {
  const err = buildRule(s, side, key);
  if (err) return err;
  const d = BUILDINGS[key], P = s.players[side];
  let p = null;
  if (d.cat !== 'mine') {
    p = spotOf(at, P);
    if (at != null) { const e = p ? spotErr(s, side, d, p.x, p.y) : 'Not a place to build'; if (e) return e; }
    else if (!(p = autoSpot(s, side, key))) return NO_ROOM;
  }
  P.mat -= priceOf(P, d);
  if (d.cat === 'mine') { // in front of the player's own base (on the island map, its band of the map)
    let x, y, k = 0; const y0 = TOP + P.base * BASE_DY, y1 = y0 + LANE_H - 72;
    do { x = P.side === 0 ? BASE_W + 60 + s.rand() * 500 : W - BASE_W - 60 - s.rand() * 500; y = y0 + 20 + s.rand() * (y1 - y0 - 40); } while (s.map && !TR.mineOk(s, x, y) && ++k < 8);
    s.mines.push({ id: s.nextId++, side: P.side, pl: side, key, def: d, x, y, age: d.age, alive: true });
    return null;
  }
  const b = addBuilding(s, side, key, p);
  // construction: the building rises over buildTime seconds, starts at 15% health and does nothing until finished. Its job starts
  // from zero then (GEP 2026-12-23: "first it completes then the new process start"): a full training time to its first unit or
  // raid, a full cycle to its first strike, satellite pass or spy report. Before, a unit building or bomber wing came half trained.
  if (s.mode === 'match') { b.cons = 0; b.consT = buildTime(d); b.hp = b.maxHp * 0.15; }
  recalc(s, side);
  s.lastBuilt = b;
  return null;
}
// Build time grows slowly with cost: about 9s for a 100-Material wall, 16s for a 700 spawner. Strike buildings have their own (99 to 134s).
function buildTime(d) { return d.buildTime || Math.round((5 + 12 * Math.log10(1 + d.cost / 100)) * 10) / 10; }
function sell(s, side, b) {
  if (!b || b.hq || b.pl !== side || !b.alive) return 'Nothing to sell';
  const P = s.players[side];
  P.mat += sellValue(s, b); b.alive = false; b.sold = true; // sold, not destroyed: the view takes it down without fire
  s.buildings = s.buildings.filter(x => x.alive);
  recalc(s, side);
}
// Selling refunds half (more with recycling doctrines); cancelling a construction refunds it in full.
// Both are shares of the Material actually paid (build, upgrades, doctrines, Age refits).
function sellValue(s, b) { return Math.floor((b.paid != null ? b.paid : b.cost) * (b.cons != null ? 1 : 0.5 + Math.min(0.4, s.mode === 'match' ? s.players[b.pl].mods.refund : 0))); }
function upgradeCost(b) {
  if (b.hq || b.up || b.level >= levelCap(b)) return null; // (b.up: busy with a level or an Age refit)
  return Math.round(b.def.cost * (b.pk || 1) * 0.5 * ipow(UP_GROWTH, b.level - 1) * (b.upK || 1) / 10) * 10; // upK: economy discount, set by recalc
}
// Spawner upgrades: +6% HP and damage per level, and a quarter more units per cycle (level 10 sends 3.25x the units).
const SPAWN_LV = 0.06, SPAWN_COUNT = 0.25;
// The pace a building turns out its units at: the player's production rate (supply, spawn-speed doctrines and perks), and for
// the sea buildings the navy's yards doctrine on top (seaRate)
function spawnRate(P, d) { return P.rate * (d.sea && P.mods ? 1 + P.mods.seaRate : 1); }
function squadOf(b) { return b.def.special || b.def.keep ? 1 : (b.def.count || 1) * (1 + SPAWN_COUNT * (b.level - 1)); } // specialists: one per cycle at any level (upgrades strengthen their abilities)
function strikeCycle(b) { return b.def.strike.cycle * ipow(0.9, b.level - 1) / (b.stK || 1); } // stK: the strike doctrine (recalc)
function raidCycle(b) { return UNITS[b.def.unit].cycle / (b.stK || 1); } // a bomber wing's training time, with the strike doctrine
function spyPeriod(b) { return Math.max(16, 40 - 3 * (b.level - 1)); }
function satTime(b) { return Math.min(24, (b.def.key === 'augur' || b.key === 'augur' ? 14 : 10) + 2 * (b.level - 1)); }
// Plain-language description of what the next upgrade does.
function upgradeText(b) {
  const d = b.def;
  if (d.faith) return FAITH_UP;
  if (d.war) return WAR_UP;
  if (d.family) return SUPPORT[d.family].upText;
  if (d.watch) return '+30% HP (vision always reaches the middle)';
  if (d.special) return specUpText(b);
  if (d.cat === 'spawner' || d.cat === 'strike' && d.unit) { const n0 = squadOf(b), n1 = n0 + (d.count || 1) * SPAWN_COUNT; return `${+n1.toFixed(2)} units per cycle (now ${+n0.toFixed(2)}), +6% HP and damage`; }
  if (d.cat === 'intel' && d.unit) return '+6% HP for its units, +12% launch speed';
  if (d.shield) return '+35% veil strength and recharge speed, +30% HP, +1% anti-air range';
  if (d.abm) return '+10% interception chance (max 95%), 2s faster reload, +30% HP, +1% anti-air range';
  if (d.strike) return 'Launches 10% sooner (same damage per strike)';
  if (d.ram) return `+3% chance to stop a shell (max ${Math.round(RAM_MAX * 100)}%), +1 ${RAM_TRY[d.ram.kind][0]} per reload, +30% HP, +1% range`;
  if (d.cat === 'defense') return `+30% damage and HP, +${+(DEF_LV_RANGE * (d.arty ? ARTY_RANGE_K : 1) * 100).toFixed(1)}% range`;
  if (d.line) return lineUpText(d);
  if (d.cat === 'wall') return '+40% HP and +25% armor';
  if (d.income) return `+${d.income / 2} Material/s`;
  if (d.trade) return `+${d.trade / 2} Material/s per Age`;
  if (d.supply) return `+${d.supply / 2} ${b.age <= 2 ? 'Manpower' : 'Energy'}`;
  if (d.sat) return '+2s of satellite vision per pass';
  if (d.spy) return 'Reveals buildings 3s sooner each cycle';
  return '';
}
function lineUpText(d) { // line works: what a level adds
  if (d.ward) return '+35% dome strength and recharge speed, +40% HP';
  if (d.post) return '+1 soldier in the crew (up to 8), crew +6% stats, +3% cover, +40% HP';
  if (d.burst || d.dot || d.hit) return '+30% damage' + (d.slow ? ', crossing takes 15% longer' : '') + ', +40% HP';
  return 'Crossing takes 15% longer, +40% HP';
}
function upgrade(s, side, b, now) { // now: the level lands at once (the test room's red side)
  const P = s.players[side];
  if (b.cons != null) return 'Under construction';
  if (b.up) return upBusy(b);
  const c = upgradeCost(b);
  if (c == null) return b.hq || b.level >= MAX_LEVEL ? 'Fully upgraded' : 'Age ' + (b.age + 1) + ' opens levels ' + (b.level + 1) + '-' + Math.min(MAX_LEVEL, SUP_LV_AGE * (b.age + 1));
  if (P.mat < c) return 'Not enough Material';
  P.mat -= c; b.cost += c; b.paid += c;
  if (s.mode === 'match' && !now) { b.up = { k: 'lv', p: 0, T: upTime(b) }; ev(s, { k: 'upstart', id: b.id, side: b.side, x: b.x, y: b.y }); return null; }
  levelUp(s, side, b);
  return null;
}
// The level itself: what upgrade() paid for, once the work is done (at once outside a match).
function levelUp(s, side, b) {
  const P = s.players[side];
  b.level++;
  if (b.def.watch) { const add = STRUCT[b.age].hp * 0.3; b.maxHp += add; b.hp += add; }
  // a level adds a share of the health the building was built with: perks (Master masons) and doctrines count, as they do at an Age-up
  const hpK = (b.defHpM || 1) * (s.mode === 'match' ? 1 + perkSum(P, 'defHp') : 1);
  if (b.def.cat === 'defense') { const add = (b.def.hp || STRUCT[b.age].hp) * 0.3 * hpK; b.maxHp += add; b.hp += add; }
  if (b.def.cat === 'wall') { const add = b.def.hp * 0.4 * hpK; b.maxHp += add; b.hp += add; b.armor = b.def.armor * (1 + 0.25 * (b.level - 1)); }
  if (b.def.shield) { const m = shieldMax(b); b.sh += m - b.shMax; b.shMax = m; }
  if (b.def.ram) b.ramN++; // the extra try comes loaded
  recalc(s, side);
}
// ---------- upgrade times (GEP 2026-12-21: "add small building times on building upgrades (both level and age)") ----------
// A level or an Age refit is paid when it starts and takes a short while, longer the dearer it is: about 3 s for a wall's
// second level, 3 s for a barracks' and 8 s for its tenth, 9-15 s for a strike building's; an Age refit 3-15 s. Meanwhile the building goes on working
// as it was (spawning, firing, earning) and gains the level or turns into its new Age's version when the work is done. One job
// at a time: no second level, no refit and no doctrine while it is busy. Faster with the doctrines and perks that speed up
// construction (P.mods.build). b.up = { k: 'lv' | 'age', p: done 0..1, T: seconds, to: the refit's new key }.
const UP_TK = 0.4, REFIT_TK = 0.5;
const UP_MAX_T = 15; // never longer than this (a level-10 ICBM silo's Age refit would take 20 s on the curve)
const workTime = (c, k) => Math.min(UP_MAX_T, Math.round(k * (5 + 12 * Math.log10(1 + Math.max(0, c) / 100)) * 10) / 10); // the build-time curve (buildTime) on a price
function upTime(b) { return workTime(b.def.cost * 0.5 * ipow(UP_GROWTH, b.level - 1), UP_TK); } // by the level's undiscounted price
function refitTime(b, nk) { return workTime((BUILDINGS[nk].cost - b.def.cost) * worth(b), REFIT_TK); } // by the difference in value, its levels included
function upBusy(b) { return b.up.k === 'age' ? 'Upgrading to Age ' + BUILDINGS[b.up.to].age : 'Upgrading to level ' + (b.level + 1); }
function upLeft(s, b) { return b.up ? b.up.T * (1 - b.up.p) / (1 + (s.mode === 'match' ? s.players[b.pl].mods.build : 0)) : 0; } // seconds to go
function upTick(s, b, P, dt) {
  const u = b.up;
  u.p += dt * (1 + P.mods.build) / u.T;
  if (u.p >= 1) upDone(s, b);
}
function upDone(s, b) {
  const u = b.up; b.up = undefined;
  if (u.k === 'age') {
    convert(s, b, u.to);
    text(s, b.x, b.y - 26, 'AGE ' + b.age, '#ffd35c', 1.6, 12);
    ev(s, { k: 'refit', id: b.id, side: b.side, x: b.x, y: b.y, age: b.age });
    recalc(s, b.pl);
  } else {
    levelUp(s, b.pl, b);
    text(s, b.x, b.y - 26, 'LEVEL ' + b.level, '#ffd35c', 1.4, 11).own = b.side;
    ev(s, { k: 'leveled', id: b.id, side: b.side, x: b.x, y: b.y, level: b.level });
  }
}
// Upgrade every building of one kind by a level, lowest level first, while Material lasts. Returns how many were upgraded.
function upgradeGroup(s, side, key, now) {
  const group = s.buildings.filter(b => b.alive && b.pl === side && b.key === key && !b.hq).sort((a, b) => a.level - b.level);
  let n = 0;
  for (const b of group) if (!upgrade(s, side, b, now)) n++;
  return n;
}
function groupUpgradeCost(s, side, key) {
  let c = 0, n = 0;
  for (const b of s.buildings) if (b.alive && b.pl === side && b.key === key && b.cons == null) { const u = upgradeCost(b); if (u != null) { c += u; n++; } }
  return { cost: c, count: n };
}
// Defensive upgrades scale what the building does: a veil absorbs more, a missile battery intercepts more often.
function shieldMax(b) { return b.def.shield.hp * (1 + 0.35 * (b.level - 1)) * (b.shK || 1); }
function abmStats(b) { const a = b.def.abm; return { chance: Math.min(0.95, a.chance + 0.1 * (b.level - 1) + (b.abmK || 0)), reload: Math.max(6, a.reload - 2 * (b.level - 1)) }; }
// Counter-artillery: each level a better aim and one more try before it reloads; the interception doctrine counts here too, never
// up to certain (RAM_MAX): "the weapon will not have 100% success rate". The fire rate doctrines (b.rof) speed up its pace and reload.
const RAM_MAX = 0.9;
function ramStats(b) {
  const a = b.def.ram, k = b.rof || 1, shots = a.shots + b.level - 1;
  return { chance: Math.min(RAM_MAX, a.chance + 0.03 * (b.level - 1) + (b.abmK || 0)), shots, gap: a.gap / k, reload: a.reload / (a.each ? shots : 1) / k, radius: coverR(b.def, b.rangeMult) }; // (each: seconds to one more)
}
// Doctrines: a support building can buy any number of its options; each further pick costs 50% more.
function specCost(b) { return Math.round(b.def.cost * 0.5 * (1 + 0.5 * (b.picks ? b.picks.length : 0)) * (b.dk || 1) / 10) * 10; } // dk: Humanity's cheaper doctrines
function specialize(s, side, b, i) {
  const sp = SUPPORT[b.def.family], P = s.players[side];
  if (!sp) return 'Not a support building';
  if (!sp.specs[i]) return 'Unknown doctrine';
  if ((sp.specs[i].minAge || 1) > b.age) return 'Needs Age ' + sp.specs[i].minAge;
  if (b.cons != null) return 'Under construction';
  if (b.up && b.up.k === 'age') return upBusy(b); // its doctrines are priced by the Age it is leaving
  if (b.picks.includes(i)) return 'Already adopted';
  const fp = famPicks(s, b);
  if (fp.includes(i)) return 'Already adopted at your ' + s.buildings.find(o => o.alive && o.pl === b.pl && o.def.family === b.def.family && o.picks.includes(i)).def.name;
  if (fp.length >= docCap(b)) return b.age < MAX_AGE ? 'Age ' + (b.age + 1) + ' opens ' + docsNew(b.def.family, b.age + 1) + ' more doctrines' : 'Every doctrine is adopted';
  const c = specCost(b);
  if (P.mat < c) return 'Not enough Material';
  P.mat -= c; b.picks.push(i); b.cost += c; b.paid += c; recalc(s, side);
  return null;
}
function specName(b, i) { return SUPPORT[b.def.family].specs[i].names[b.age - 1]; }
// The doctrines a side holds in one kind of support building (all its buildings of that kind), in the order found
function famPicks(s, b) {
  const out = [];
  for (const o of s.buildings) if (o.alive && o.pl === b.pl && o.def.family === b.def.family) for (const i of o.picks) if (!out.includes(i)) out.push(i);
  return out;
}
// The doctrines of a kind that open in one Age (docsNew), and how many a side may hold through a building of this Age: every
// one its Age has opened, so all of them in Age 5.
function docsNew(fam, age) { return SUPPORT[fam].specs.filter(x => (x.minAge || 1) === age).length; }
function docCap(b) { return SUPPORT[b.def.family].specs.filter(x => (x.minAge || 1) <= b.age).length; }
function docRoom(s, b) { return Math.max(0, docCap(b) - famPicks(s, b).length); } // how many more it may adopt here
// Doctrines on offer at this building's Age (adopted ones stay listed, and keep working, after an Age-up)
function specsOf(b) { return SUPPORT[b.def.family].specs.map((x, i) => i).filter(i => (SUPPORT[b.def.family].specs[i].minAge || 1) <= b.age); }
function emptyMods() { const m = { cls: {} }; for (const k of MOD_KEYS) m[k] = 0; return m; }
function addFx(m, fx, k) {
  for (const key of MOD_KEYS) {
    if (!fx[key]) continue;
    if (!fx.cls) { m[key] += fx[key] * k; if (key === 'range' && fx[key] < 0) m.rangeLoss = (m.rangeLoss || 0) + fx[key] * k; } // rangeLoss: penalties, which artillery takes whole (modsFor)
    else for (const c of fx.cls) { m.cls[c] = m.cls[c] || {}; m.cls[c][key] = (m.cls[c][key] || 0) + fx[key] * k; }
  }
}
// Non-stacking merge within one kind of support building: its best building counts per stat; penalties (negative values) always apply.
function mergeBest(into, m, pos, neg) {
  for (const k of MOD_KEYS) { const v = m[k]; if (v > 0) pos[k] = Math.max(pos[k] || 0, v); else if (v < 0) neg[k] = (neg[k] || 0) + v; }
  for (const c in m.cls) for (const k in m.cls[c]) { const v = m.cls[c][k], key = c + '.' + k; if (v > 0) pos[key] = Math.max(pos[key] || 0, v); else if (v < 0) neg[key] = (neg[key] || 0) + v; }
}
function supportFx(b) {
  const sp = SUPPORT[b.def.family], m = emptyMods();
  addFx(m, sp.base, 1); addFx(m, sp.upgrade, b.level - 1);
  for (const i of b.picks || []) addFx(m, sp.specs[i].fx, 1);
  return m;
}
// Range upgrades do less for artillery (GEP 2026-12-24: "The artillery hits too far and becomes hard to counter ... reduce all
// upgrades to artillery range to 80% of their current value"). Upgrades for artillery alone (Gunner's quadrants, Counter-battery
// fire, Spotter network, Thunderhead, the Artillery doctrine) have the cut number in their own table. Every other range upgrade
// gives artillery (units, ships and emplacements) ARTY_RANGE_K of what it gives the rest: modsFor, defRangeK, the banners' aura
// (updateSpecialists), warTick and the loadouts. Not upgrades, so not cut: base ranges, penalties, the Dwarf trait (raceRange), hills.
const ARTY_RANGE_K = 0.8;
// arty: artillery units also take the 'arty' class bonuses on top of their own class;
// champ: the HQ's champion commanders also take the 'champ' class bonuses (Champion's forge);
// melee: a unit that only fights hand to hand takes range bonuses as damage (a longer reach does nothing for a sword), so the
// range doctrines are not wasted on it (GEP 2026-12-21). Range penalties do not cut its damage.
function modsFor(P, cls, arty, champ, melee) {
  const m = P.mods, c = m.cls[cls] || {}, a = (arty && m.cls.arty) || {}, h = (champ && m.cls.champ) || {}, k = key => (c[key] || 0) + (a[key] || 0) + (h[key] || 0);
  const cut = arty ? (1 - ARTY_RANGE_K) * (m.range - (m.rangeLoss || 0) + (c.range || 0)) : 0; // artillery's smaller share of what is not its own
  const range = 1 + m.range + k('range') - cut;
  return { dmg: 1 + m.dmg + k('dmg') + (melee ? Math.max(0, range - 1) : 0), hp: Math.max(0.3, 1 + m.hp + k('hp')), pen: 1 + m.pen, armor: 1 + m.armor + k('armor'), range,
    speed: 1 + m.speed + k('speed'), rof: 1 + m.rof + k('rof') };
}
const isArty = d => !!(d.weapons[0] && d.weapons[0].minRange);
const isMelee = d => d.weapons.length > 0 && d.weapons.every(w => w.melee); // fights only hand to hand
// Race traits that work like doctrines: Humanity and Dwarf income; Dwarf building speed, upgrade discount, defense reach and
// health; Elf defense fire rate. Elf Material buildings (Living groves) grow from 85% to 120%
// of their income over 5 minutes from the moment they are finished (recalc runs every 5 s for Elves to keep up).
const RACE_MODS = ['income', 'build', 'upCost', 'defRange', 'defHp', 'defRof'];
function groveK(s, b, g) { return g.from + (g.to - g.from) * Math.min(1, Math.max(0, s.t - (b.doneT || 0)) / g.secs); }
function recalc(s, side) { // side: the player
  const P = s.players[side], st = STRUCT[P.age];
  let supply = st.supply, demand = 0, sea = 0, income = s.players.length > 2 && s.mode === 'match' && !hqOf(s, side) ? 0 : st.base; // a fallen base earns nothing
  const mods = emptyMods(), kinds = {}, RR = RACES[raceOf(P)] || {}; // per support kind (family): best bonus per stat, summed penalties
  for (const b of s.buildings) {
    if (!b.alive || b.pl !== side || b.hq || b.cons != null) continue;
    const d = b.def, lv = 1 + 0.5 * (b.level - 1);
    supply += (d.supply || 0) * lv; demand += d.draw || 0;
    const inc = d.fishing && b.boat === 0 ? 0 : (d.income || 0) * lv * (d.income && RR.grove ? groveK(s, b, RR.grove) : 1); // boat 0: its fishing boat was sunk (wharfStep)
    income += inc; if (d.fishing) sea += inc;
    if (d.trade) mods.trade += d.trade * lv; // the Dwarf trade hall: Material/s per Age, like the trade doctrines
    if (SUPPORT[d.family]) { const k = kinds[d.family] || (kinds[d.family] = { pos: {}, neg: {} }); mergeBest(mods, supportFx(b), k.pos, k.neg); }
  }
  // different kinds add up
  for (const f in kinds) for (const src of [kinds[f].pos, kinds[f].neg]) for (const key in src) {
    const dot = key.indexOf('.');
    if (dot < 0) mods[key] += src[key];
    else { const c = key.slice(0, dot), k = key.slice(dot + 1); mods.cls[c] = mods.cls[c] || {}; mods.cls[c][k] = (mods.cls[c][k] || 0) + src[key]; }
  }
  for (const k of P.perks || []) if (PERKS[k].fx) addFx(mods, PERKS[k].fx, 1);
  for (const k of RACE_MODS) if (RR[k]) mods[k] += RR[k]; // the race's own economy and defenses (races.js RACES)
  mods.raceRange = RR.defRange || 0; // the part of defRange that is no upgrade (defRangeK)
  faithMods(s, side, mods); // the side's religion, while its temple stands
  warMods(s, side, mods); // the player's war doctrine, while its building stands
  supply *= 1 + perkSum(P, 'supply') + mods.supply; income = income * (1 + perkSum(P, 'income') + mods.income) + sea * mods.fish + mods.trade * AGE_K[P.age]; // fish: the navy's fishing doctrine, on what the boats bring in
  P.watch = s.buildings.some(b => b.alive && b.pl === side && b.def.watch && b.cons == null) ? W / 2 : 0; // watch posts: vision out to the middle (for the player's whole side)
  const ratio = demand > supply ? supply / demand : 1;
  Object.assign(P, { supply, demand, income, seaInc: sea, mods, ratio, rate: ratio * (1 + mods.rate) });
  // the navy's spotters (shipAcc) reach the artillery ships already at sea as well as new ones (hitChance)
  if (s.units) for (const u of s.units) if (u.alive && u.pl === side && u.sea && u.arty) { if (mods.shipAcc) u.acc = mods.shipAcc; else u.acc = undefined; }
  // defense HP doctrines apply to standing defenses and walls too (and come off again if the building is lost)
  const dh = 1 + mods.defHp;
  for (const b of s.buildings) if (b.alive && b.pl === side && !b.hq && (b.def.cat === 'defense' || b.wall)) {
    const old = b.defHpM || 1;
    if (old !== dh) { b.maxHp *= dh / old; b.hp *= dh / old; b.defHpM = dh; }
    b.tough = toughOf(1 + mods.defArmor); // armor doctrines make defenses and walls tougher (see toughOf), not immune
  }
  // defense doctrines on weapons, the veil, missile defense and the HQ; economy discount on upgrades
  for (const b of s.buildings) if (b.alive && b.pl === side) {
    b.upK = 1 - Math.min(0.5, mods.upCost);
    if (b.def.ram || b.weapons && (b.hq || b.def.cat === 'defense')) { b.rangeMult = defRangeK(P, b.def, b.level); b.rof = 1 + mods.defRof; }
    if (b.def.shield) { b.shK = 1 + mods.shield; const m = shieldMax(b); if (m !== b.shMax) { b.sh = Math.min(m, b.sh * m / b.shMax); b.shMax = m; } b.vrK = 1 + mods.veilRegen; b.vgK = mods.veilGun; }
    if (b.def.abm || b.def.ram) b.abmK = mods.abm;
    if (b.def.cat === 'strike') b.stK = 1 + mods.strikeRate;
    if (b.hq) { const hh = 1 + mods.hqHp, oh = b.hqHpM || 1; if (oh !== hh) { b.maxHp *= hh / oh; b.hp *= hh / oh; b.hqHpM = hh; } }
  }
}
// A defense's reach, times its weapons' own: the defense school's doctrines, and 1% more with every level (GEP 2026-12-23:
// "defensive weapons also get 1% increased range with each upgrade"). For one not built yet (the circle while placing it): level 1.
const DEF_LV_RANGE = 0.01;
// Artillery emplacements take ARTY_RANGE_K of both, and Counter-battery fire (artyRange) on top.
function defRangeK(P, d, level) {
  const m = P.mods, own = m.raceRange || 0, up = m.defRange - own + (d.cat === 'defense' ? DEF_LV_RANGE * ((level || 1) - 1) : 0);
  return 1 + own + (d.arty ? up * ARTY_RANGE_K + m.artyRange : up);
}
function defDmgOf(s, side) { const P = s.players[side]; return 1 + perkSum(P, 'defDmg') + (P.mods.defDmg || 0); }

// ---------- faith: the Temple line and its religions (GEP 2026-12-16) ----------
// One more support building: Temple (Age 1) > Abbey > Church > Cathedral > Basilica, each upgraded to the next Age like every building.
// There a player chooses ONE religion, for Material, for the whole match (allies choose their own). Each religion has a direction
// (damage, machines, protection, economy, defense, speed, numbers) and a rite that works from the moment it is chosen, often
// with a drawback that costs less than the rite gives. Every later Age opens three tenets of that religion; the side takes one.
// The faith works while a finished faith building of the side stands: lose it and the blessings fall silent until another is
// built (the religion and tenets stay chosen and paid for). Upgrading it strengthens every blessing, never a drawback.
// An effect is a list of parts. A part holds MOD_KEYS stats (with cls: dmg/hp/armor/speed/range/rof for those classes only)
// and the faith's own keys (FAITH_ONE, FAITH_CLS); bad: 1 marks a drawback (not strengthened by upgrades).
const FAITH_B = {
  temple:    { name: 'Temple', age: 1, cat: 'support', faith: true, cost: 200, draw: 1, next: 'abbey' },
  abbey:     { name: 'Abbey', age: 2, cat: 'support', faith: true, cost: 280, draw: 1, next: 'church' },
  church:    { name: 'Church', age: 3, cat: 'support', faith: true, cost: 360, draw: 2, next: 'cathedral' },
  cathedral: { name: 'Cathedral', age: 4, cat: 'support', faith: true, cost: 700, draw: 3, next: 'basilica' },
  basilica:  { name: 'Basilica', age: 5, cat: 'support', faith: true, cost: 1400, draw: 4 }
};
for (const d of Object.values(FAITH_B)) d.info = 'Choose one religion for your side here, then one tenet in each later Age. Upgrades strengthen every blessing (not the drawbacks). One per side; if it falls, the faith is silent until you build another.';
Object.assign(BUILDINGS, FAITH_B);
// The ships' support building (SUPPORT.navy): built on land like the other support buildings, in their tab, but only on a map with
// a sea (coast: on a map without one it is not offered). Same prices and Energy draw as the drill yard and treasury lines.
const NAVY_B = {
  harborguild:    { name: 'Harbor guild', age: 1, cat: 'support', cost: 200, draw: 1, family: 'navy', coast: true, next: 'admiralty' },
  admiralty:      { name: 'Admiralty', age: 2, cat: 'support', cost: 280, draw: 1, family: 'navy', coast: true, next: 'navaloffice' },
  navaloffice:    { name: 'Naval war office', age: 3, cat: 'support', cost: 360, draw: 2, family: 'navy', coast: true, next: 'fleetcommand' },
  fleetcommand:   { name: 'Fleet command', age: 4, cat: 'support', cost: 700, draw: 3, family: 'navy', coast: true, next: 'fleetreliquary' },
  fleetreliquary: { name: 'Fleet reliquary', age: 5, cat: 'support', cost: 1400, draw: 4, family: 'navy', coast: true }
};
Object.assign(BUILDINGS, NAVY_B);
// Energy/Manpower (GEP 2026-12-21): every building draws some, except the ones that make it, the HQ and fortifications
// (walls and line works; GEP: "Guns, artillery, anti-air etc still cost energy"). The shields draw too: the Aegis veil and
// the ward pylon, and both recharge slower on a brownout. Mines are not buildings (laid in the lane). A defense without a
// draw of its own draws one per DEF_DRAW Material of its price (its Age's step, at least 1), any other building its Age's
// Material-building draw (DRAW_AGE), so nothing slips through.
const DRAW_FREE = d => !!d.supply || d.cat === 'mine' || (d.cat === 'wall' && !d.ward);
const DRAW_AGE = [0, 1, 1, 2, 2, 3], DEF_DRAW = [0, 100, 120, 160, 300, 450];
for (const d of Object.values(BUILDINGS)) if (!d.draw && !DRAW_FREE(d)) d.draw = d.cat === 'defense' ? Math.max(1, Math.round(d.cost / DEF_DRAW[d.age])) : DRAW_AGE[d.age] || 1;
// Material: choosing the religion costs more the later it is chosen; a tenet costs by its Age
const FAITH_COST = { pick: [0, 300, 450, 600, 1100, 2000], tenet: [0, 0, 300, 500, 1000, 2000] }, FAITH_LV = 0.08; // +8% blessings per level
// faith keys: plain numbers, and per class
//   killHeal: share of its health a unit heals on a killing blow   miss: chance its own shot or blow misses (not shells and bombs)
//   ward / wardB: chance an enemy shot (not a melee blow) does nothing to our units and buildings / extra for buildings
//   rage: more damage while below half health   execute: more damage to targets below 30%   rush: more damage for 8 s after a kill
//   leech: share of damage dealt to units healed back   martyr: a fallen unit bursts for this share of its health   riseHp: health of the risen
//   per class: rate (production speed), regen (health per second), salvage (share of a lost unit's cost paid back), rise (chance to stand up again)
const FAITH_ONE = ['killHeal', 'miss', 'ward', 'wardB', 'rage', 'execute', 'rush', 'leech', 'martyr', 'riseHp'], FAITH_CLS = ['rate', 'regen', 'salvage', 'rise'];
const F_INF = ['inf', 'hinf'], F_MACH = ['cav', 'veh', 'arm', 'air'], F_VEH = ['veh', 'arm'], F_ENG = ['veh', 'arm', 'air'], F_AIR = ['air'], F_LIVE = ['inf', 'hinf', 'cav'],
  F_GROUND = ['inf', 'hinf', 'cav', 'veh', 'arm'], F_ALL = ['inf', 'hinf', 'cav', 'veh', 'arm', 'air'];
const fe = (n, good, fx, bad) => ({ n, good, bad: bad || null, fx });
const FAITHS = {
  blood: { name: 'Religion of Blood', tag: 'Damage', col: '#c8323c', theme: 'Every kill feeds the army; its fury costs some aim.',
    rite: fe('The red rite', 'A killing blow heals the killer by 35% of its health', [{ killHeal: 0.35 }, { bad: 1, miss: 0.04 }], 'Shots and blows miss 4% of the time (shells and bombs still land)'),
    tenets: {
      2: [fe('Blood oath', '+10% damage', [{ dmg: 0.1 }]),
          fe('Crimson fervor', 'Units below half health deal +15% damage', [{ rage: 0.15 }])],
      3: [fe('Bloodrage', 'Units below half health deal +25% damage', [{ rage: 0.25 }]),
          fe('Crimson edge', '+20% damage', [{ dmg: 0.2 }, { bad: 1, range: -0.1 }], '10% less range')],
      4: [fe('Executioner\'s oath', '+40% damage against targets below 30% health', [{ execute: 0.4 }]),
          fe('Martyr\'s gift', 'A unit that falls bursts in a blast worth 25% of its health', [{ martyr: 0.25 }]),
          fe('Feeding frenzy', 'Killing blows heal 25% more of the killer\'s health (60% in all)', [{ killHeal: 0.25 }, { bad: 1, hp: -0.05 }], '5% less health')],
      5: [fe('Sanguine feast', 'Every hit on an enemy unit heals the attacker by 10% of the damage', [{ leech: 0.1 }]),
          fe('Red tide', 'After a kill, the killer deals +30% damage for 8 seconds', [{ rush: 0.3 }]),
          fe('Berserk host', '+20% fire rate and +5% speed', [{ rof: 0.2, speed: 0.05 }, { bad: 1, armor: -0.1 }], '10% less armor')]
    } },
  machine: { name: 'Religion of the Machine', tag: 'Machines', col: '#d09a3a', theme: 'Riders, vehicles, tanks and aircraft come faster and fight harder; foot soldiers matter less.',
    rite: fe('Rite of the engine', 'Riders, vehicles, tanks and aircraft are produced 10% faster and have 10% more health', [{ cls: F_MACH, rate: 0.1, hp: 0.1 }, { bad: 1, cls: F_INF, hp: -0.05 }], 'Infantry has 5% less health'),
    tenets: {
      2: [fe('Clockwork drill', 'Riders, vehicles, tanks and aircraft: +12% fire rate', [{ cls: F_MACH, rof: 0.12 }]),
          fe('Steam blessing', 'Riders, vehicles, tanks and aircraft are produced 10% faster', [{ cls: F_MACH, rate: 0.1 }]),
          fe('Iron rivets', 'Vehicles and tanks: +15% armor', [{ cls: F_VEH, armor: 0.15 }])],
      3: [fe('Iron hide', 'Vehicles and tanks: +20% armor, +10% health', [{ cls: F_VEH, armor: 0.2, hp: 0.1 }]),
          fe('Oiled gears', 'Riders, vehicles, tanks and aircraft: +20% fire rate, +8% speed', [{ cls: F_MACH, rof: 0.2, speed: 0.08 }]),
          fe('Field forges', 'Vehicles, tanks and aircraft repair 1% of their health per second', [{ cls: F_ENG, regen: 0.01 }])],
      4: [fe('Overclock', 'Riders, vehicles, tanks and aircraft: +25% damage', [{ cls: F_MACH, dmg: 0.25 }, { bad: 1, cls: F_MACH, hp: -0.1 }], 'They have 10% less health'),
          fe('Assembly hymn', 'Every unit is produced 12% faster; buildings go up 30% faster', [{ rate: 0.12, build: 0.3 }]),
          fe('Salvage rites', 'Lost vehicles, tanks and aircraft pay back 30% of their cost', [{ cls: F_ENG, salvage: 0.3 }])],
      5: [fe('Engine saints', 'Vehicles and tanks: +25% health, +15% damage', [{ cls: F_VEH, hp: 0.25, dmg: 0.15 }]),
          fe('Gunwright\'s psalm', 'Defenses and the HQ: +20% fire rate, +10% range (artillery: +8%)', [{ defRof: 0.2, defRange: 0.1 }]),
          fe('Forge eternal', 'Upgrades cost 20% less; riders, vehicles, tanks and aircraft are produced 15% faster', [{ upCost: 0.2 }, { cls: F_MACH, rate: 0.15 }])]
    } },
  light: { name: 'Religion of Light', tag: 'Protection', col: '#f0d26a', theme: 'Shots turned aside and wounds mended. Smaller gifts, but no drawbacks.',
    rite: fe('Radiant ward', 'Each enemy shot has a 4% chance to do no damage to your units and buildings (melee blows still land)', [{ ward: 0.04 }]),
    tenets: {
      2: [fe('Candle vigil', 'Units heal 0.4% of their health per second', [{ regen: 0.004 }]),
          fe('Gilded halo', 'The ward turns aside 2% more shots (6% in all)', [{ ward: 0.02 }]),
          fe('Hallowed walls', 'Buildings, walls and the HQ turn aside 5% more shots', [{ wardB: 0.05 }])],
      3: [fe('Dawn\'s mercy', 'Units heal 0.6% of their health per second', [{ regen: 0.006 }]),
          fe('Brighter halo', 'The ward turns aside 3% more shots', [{ ward: 0.03 }]),
          fe('Sanctuary', 'HQ +20% health; buildings repair 0.3% of their health per second', [{ hqHp: 0.2, repair: 0.003 }])],
      4: [fe('Shining plate', '+15% armor for all units', [{ armor: 0.15 }]),
          fe('Radiant walls', 'Buildings, walls and the HQ turn aside 8% more shots', [{ wardB: 0.08 }]),
          fe('Halo of the faithful', '+10% health for all units', [{ hp: 0.1 }])],
      5: [fe('Undying light', 'A unit struck down has a 15% chance to stand again with 30% health (once; not aircraft)', [{ cls: F_GROUND, rise: 0.15, riseHp: 0.3 }]),
          fe('Dawn chorus', 'The ward turns aside 5% more shots', [{ ward: 0.05 }]),
          fe('Aegis of heaven', 'Aegis veil +25% strength, missile defense and counter-artillery +10% interception, defenses +15% health', [{ shield: 0.25, abm: 0.1, defHp: 0.15 }])]
    } },
  // Greed (GEP 2026-12-18, was the Harvest): the cult grows with its side and takes a new name each Age (names[age])
  greed: { name: 'Cult of the Endless', names: [null, 'Cult of the Endless', 'Brotherhood of the Endless', 'Church of the Endless', 'Endless Syndicate', 'Endless Dominion'], tag: 'Economy', col: '#2fb36b', mark: '#ffc94a',
    theme: 'Endless want: fuller coffers and a hoard that grows, from an army that fights for pay.',
    rite: fe('The endless purse', '+15% Material income', [{ income: 0.15 }, { bad: 1, dmg: -0.03 }], 'Units deal 3% less damage'),
    tenets: {
      2: [fe('Hired hands', '+20% Manpower/Energy supply', [{ supply: 0.2 }]),
          fe('Chartered trade', '+1.5 Material/s per Age', [{ trade: 1.5 }]),
          fe('Haggling', 'Upgrades cost 10% less', [{ upCost: 0.1 }])],
      3: [fe('Bought hands', '+30% Manpower/Energy supply', [{ supply: 0.3 }]),
          fe('Toll keepers', '+2 Material/s per Age', [{ trade: 2 }]),
          fe('Hard bargain', 'Upgrades cost 15% less', [{ upCost: 0.15 }])],
      4: [fe('Compound interest', '+10% income; banked Material earns 0.3% per second (up to 2/s per Age)', [{ income: 0.1, interest: 0.003 }]),
          fe('Bought crown', 'The next Age costs 20% less', [{ ageCost: 0.2 }])],
      5: [fe('Avarice', '+25% Material income', [{ income: 0.25 }, { bad: 1, hp: -0.05 }], 'Units have 5% less health'),
          fe('The endless hoard', 'Banked Material earns 0.6% per second (up to 2/s per Age)', [{ interest: 0.006 }]),
          fe('Mercenary gold', 'Units: +10% damage, +10% health', [{ dmg: 0.1, hp: 0.1 }])]
    } },
  stone: { name: 'Religion of Stone', tag: 'Defense', col: '#a4a093', theme: 'Walls and guns that hold the line; an army that walks slower.',
    rite: fe('Bedrock', 'Defenses and walls: +25% health, +15% damage', [{ defHp: 0.25, defDmg: 0.15 }, { bad: 1, speed: -0.05 }], 'Units move 5% slower'),
    tenets: {
      2: [fe('Earthen walls', 'Defenses and walls: +20% armor', [{ defArmor: 0.2 }]),
          fe('High watch', 'Defenses and the HQ: +10% range (artillery: +8%)', [{ defRange: 0.1 }]),
          fe('Patient masons', 'Buildings (not the HQ) repair 0.3% of their health per second', [{ repair: 0.003 }])],
      3: [fe('Iron gates', 'Defenses and walls: +30% armor', [{ defArmor: 0.3 }]),
          fe('Watchful stone', 'Defenses and the HQ: +15% range (artillery: +12%)', [{ defRange: 0.15 }]),
          fe('Masons\' vow', 'Buildings (not the HQ) repair 0.4% of their health per second', [{ repair: 0.004 }])],
      4: [fe('Gargoyle choir', 'Defenses and the HQ: +20% fire rate', [{ defRof: 0.2 }]),
          fe('Keep of ages', 'HQ +35% health', [{ hqHp: 0.35 }]),
          fe('Unyielding', 'Units: +20% armor', [{ armor: 0.2 }, { bad: 1, speed: -0.05 }], 'Units move 5% slower')],
      5: [fe('Mountain\'s heart', 'Defenses: +25% damage', [{ defDmg: 0.25 }]),
          fe('Living stone', 'Buildings (not the HQ) repair 0.8% of their health per second', [{ repair: 0.008 }]),
          fe('Hallowed ground', 'Mines +50% damage; defenses and the HQ +30% damage against aircraft', [{ mineDmg: 0.5, defAir: 0.3 }])]
    } },
  storm: { name: 'Religion of the Storm', tag: 'Speed', col: '#6aaeea', theme: 'Fast feet, fast guns and the sky; thinner skin.',
    rite: fe('Tempest', 'Units fire 15% faster and move 8% faster', [{ rof: 0.15, speed: 0.08 }, { bad: 1, hp: -0.03 }], 'Units have 3% less health'),
    tenets: {
      2: [fe('Gale march', 'Units move 8% faster', [{ speed: 0.08 }]),
          fe('Quick powder', 'Units fire 8% faster', [{ rof: 0.08 }]),
          fe('Kite winds', 'Aircraft: +15% speed, +10% damage', [{ cls: F_AIR, speed: 0.15, dmg: 0.1 }])],
      3: [fe('Wind riders', 'Aircraft: +20% speed, +15% damage', [{ cls: F_AIR, speed: 0.2, dmg: 0.15 }]),
          fe('Squall', 'Units fire 10% faster', [{ rof: 0.1 }]),
          fe('Lightning drill', 'Infantry fires 25% faster', [{ cls: F_INF, rof: 0.25 }])],
      4: [fe('Thunderhead', 'Artillery units: +20% damage, +8% range', [{ cls: ['arty'], dmg: 0.2, range: 0.08 }]),
          fe('Storm surge', '+20% fire rate', [{ rof: 0.2 }, { bad: 1, dmg: -0.05 }], '5% less damage'),
          fe('Skyfather', 'Aircraft: +20% health, +10% armor', [{ cls: F_AIR, hp: 0.2, armor: 0.1 }])],
      5: [fe('Eye of the storm', '+12% range (artillery: +9.6%; melee units: +12% damage)', [{ range: 0.12 }]),
          fe('Rolling thunder', '+15% fire rate', [{ rof: 0.15 }]),
          fe('Hurricane wings', 'Aircraft: +20% fire rate, +10% speed', [{ cls: F_AIR, rof: 0.2, speed: 0.1 }])]
    } },
  ancestors: { name: 'Religion of the Ancestors', tag: 'Numbers', col: '#8fd6c8', theme: 'The fallen rise again and the ranks fill.',
    rite: fe('Call of the ancestors', 'A fallen soldier or rider has a 25% chance to rise again with half its health (once)', [{ cls: F_LIVE, rise: 0.25, riseHp: 0.5 }, { bad: 1, cls: F_LIVE, rate: -0.03 }], 'Soldiers and riders are trained 3% slower'),
    tenets: {
      2: [fe('Ancestral muster', 'Soldiers and riders rise 5% more often (30% in all)', [{ cls: F_LIVE, rise: 0.05 }]),
          fe('Family regiments', 'Infantry: +10% health', [{ cls: F_INF, hp: 0.1 }]),
          fe('Village levies', 'Infantry is produced 12% faster', [{ cls: F_INF, rate: 0.12 }])],
      3: [fe('Honored dead', 'Soldiers and riders rise 10% more often', [{ cls: F_LIVE, rise: 0.1 }]),
          fe('Kinship', 'Infantry: +15% health', [{ cls: F_INF, hp: 0.15 }]),
          fe('Many hands', 'Infantry is produced 20% faster', [{ cls: F_INF, rate: 0.2 }])],
      4: [fe('Unbroken line', 'The risen stand up with full health', [{ riseHp: 0.5 }]),
          fe('Elders\' wisdom', 'Infantry: +10% damage, +10% range (mortars: +8%; melee: +10% more damage)', [{ cls: F_INF, dmg: 0.1, range: 0.1 }]),
          fe('Grave tithe', 'Every unit you lose pays back 15% of its cost', [{ cls: F_ALL, salvage: 0.15 }])],
      5: [fe('Eternal legion', 'Vehicles and tanks can rise too (20% chance)', [{ cls: F_VEH, rise: 0.2 }]),
          fe('Vengeful spirits', 'Units: +15% damage', [{ dmg: 0.15 }]),
          fe('Ancestral host', 'Every unit is produced 15% faster', [{ rate: 0.15 }])]
    } }
};
for (const f of Object.values(FAITHS)) for (const a in f.tenets) f.tenets[a].forEach((x, i) => { x.age = +a; x.i = i; });
const faithBld = (s, side, done) => s.buildings.find(b => b.alive && b.pl === side && b.def.faith && (!done || b.cons == null)) || null; // side: the player
function faithPickCost(s, side) { return FAITH_COST.pick[s.players[side].age]; }
// A religion's name in an Age: most keep one name; one with names[] takes a new one as its side advances (Cult of the Endless > Church of the Endless ...)
const faithName = (f, age) => (f && f.names && f.names[Math.max(1, Math.min(MAX_AGE, age || 1))]) || (f ? f.name : '');
// Everything a side's faith gives, in the order it was taken: the rite, then the tenet of each Age
function faithEffects(P) {
  const f = P.faith && FAITHS[P.faith.key];
  if (!f) return [];
  const out = [f.rite];
  for (let a = 2; a <= MAX_AGE; a++) if (P.faith.t[a] != null) out.push(f.tenets[a][P.faith.t[a]]);
  return out;
}
// What a side may still take at its temple: its religion, or this Age's (or an earlier Age's) tenet
function faithOffer(s, side) {
  const P = s.players[side];
  if (!P.faith) return { kind: 'pick', cost: faithPickCost(s, side), list: Object.keys(FAITHS) };
  const f = FAITHS[P.faith.key];
  for (let a = 2; a <= P.age; a++) if (P.faith.t[a] == null) return { kind: 'tenet', age: a, cost: FAITH_COST.tenet[a], list: f.tenets[a] };
  return null;
}
// One order for both choices: a religion key while the side has none, then a tenet as "age:index" (e.g. "3:1")
function devote(s, side, b, key) {
  const P = s.players[side];
  if (!b || !b.alive || b.pl !== side || !b.def.faith) return 'Not a temple';
  if (b.cons != null) return 'Under construction';
  const off = faithOffer(s, side);
  if (!off) return P.age < MAX_AGE ? 'The next Age opens new tenets' : 'Every tenet is chosen';
  if (P.mat < off.cost) return 'Not enough Material';
  if (off.kind === 'pick') {
    if (!Object.prototype.hasOwnProperty.call(FAITHS, key)) return 'Choose a religion first'; // (an order from the network can name anything)
    P.faith = { key, t: {}, at: s.t };
  } else {
    const m = /^(\d):(\d)$/.exec(String(key || ''));
    if (!m || +m[1] !== off.age || !off.list[+m[2]]) return 'Choose one of the Age ' + off.age + ' tenets';
    P.faith.t[off.age] = +m[2];
  }
  P.mat -= off.cost;
  recalc(s, side);
  if (off.kind === 'pick') { const fn = faithName(FAITHS[key], P.age); alert(s, P.side, 'Your side now follows the ' + fn, 'The enemy now follows the ' + fn, P.id, 'Your ally now follows the ' + fn); }
  else { const n = off.list[+key.slice(2)].n; alert(s, P.side, 'New tenet of your faith: ' + n, 'The enemy\'s faith gains a tenet: ' + n, P.id, 'Your ally\'s faith gains a tenet: ' + n); }
  ev(s, { k: 'faith', f: 'devote', id: b.id, x: b.x, y: b.y, side: P.side, pl: P.id, faith: P.faith.key });
  return null;
}
// recalc: a standing, finished faith building turns the side's religion into stats (mods) and the faith's own keys (P.bless)
function faithMods(s, side, mods) {
  const P = s.players[side];
  P.bless = null;
  if (s.mode !== 'match' || !P.faith) return;
  const b = faithBld(s, side, true);
  if (!b) return;
  const k = 1 + FAITH_LV * (b.level - 1), B = { rate: {}, regen: {}, salvage: {}, rise: {} };
  for (const key of FAITH_ONE) B[key] = 0;
  for (const e of faithEffects(P)) for (const part of e.fx) {
    const m = part.bad ? 1 : k;
    for (const key in part) {
      if (key === 'cls' || key === 'bad') continue;
      const v = part[key] * m;
      if (FAITH_ONE.includes(key)) B[key] += v;
      else if (FAITH_CLS.includes(key) && (part.cls || key === 'salvage' || key === 'rise')) for (const c of part.cls || F_ALL) B[key][c] = (B[key][c] || 0) + v;
      else if (MOD_KEYS.includes(key)) addFx(mods, part.cls ? { [key]: v, cls: part.cls } : { [key]: v }, 1);
    }
  }
  B.ward = Math.min(0.3, B.ward); B.wardB = Math.min(0.3, B.wardB); B.miss = Math.min(0.5, B.miss); B.riseHp = Math.min(1, B.riseHp || 0.5);
  for (const c in B.rise) B.rise[c] = Math.min(0.6, B.rise[c]);
  P.bless = B;
}
function faithRate(P, U) { const B = P.bless; return B && B.rate[U.cls] ? 1 + B.rate[U.cls] : 1; } // per-class production speed
// Every hit (applyHit; explode with no src): the attacker's faith may miss or hit harder, the target's may turn the shot.
// Returns false when the hit does nothing; may raise r.dmg. Rolls s.rand() only for sides whose faith asks for it.
// pl: the attacking player (the side on the lane)
function faithHit(s, t, w, src, r, pl) {
  const A = pl != null && s.players[pl] && s.players[pl].bless, D = s.players[plOf(t)] && s.players[plOf(t)].bless;
  const me = src && src.kind === 'unit' && plOf(src) === pl ? src : null;
  if (A && me) {
    if (A.killHeal || A.rush) t.by = me.id; // who struck it: the killing blow feeds that unit
    if (A.miss && s.rand() < A.miss) { if (!t.lastText || s.t - t.lastText > 0.7) { text(s, t.x, t.y - 14 - (t.fly ? ALT : 0), 'MISS', '#d88', 0.7); t.lastText = s.t; } return false; }
    let k = 1;
    if (A.rage && me.hp < me.maxHp * 0.5) k += A.rage;
    if (A.execute && t.hp < t.maxHp * 0.3) k += A.execute;
    if (A.rush && me.rushT > s.t) k += A.rush;
    r.dmg *= k;
    if (A.leech && t.kind === 'unit' && me.hp < me.maxHp) me.hp = Math.min(me.maxHp, me.hp + Math.min(r.dmg, t.hp) * A.leech);
  }
  if (D && !w.melee && (D.ward || D.wardB) && r.dmg > 0) {
    const c = D.ward + (t.kind === 'building' ? D.wardB : 0);
    if (s.rand() < c) {
      if (!t.lastText || s.t - t.lastText > 0.7) { text(s, t.x, t.y - 14 - (t.fly ? ALT : 0), 'WARDED', '#ffe9a0', 0.8); t.lastText = s.t; }
      ev(s, { k: 'faith', f: 'ward', id: t.id, x: t.x, y: t.y, a: altOf(t) });
      return false;
    }
  }
  return true;
}
// hurt, the moment a unit's health runs out: a faith that raises the fallen may keep it standing (once)
function faithRise(s, t) {
  const B = s.players[plOf(t)] && s.players[plOf(t)].bless;
  if (!B || t.risen || t.fly || t.def.commander || t.def.support || !B.rise[t.cls] || s.rand() >= B.rise[t.cls]) return false;
  t.risen = true; t.hp = t.maxHp * B.riseHp; t.incoming = 0;
  text(s, t.x, t.y - 18, 'RISES AGAIN', '#bff3ea', 1.2);
  ev(s, { k: 'faith', f: 'rise', id: t.id, x: t.x, y: t.y, side: t.side, faith: s.players[plOf(t)].faith.key });
  return true;
}
// hurt, after a death: the killer drinks the kill (Blood), the fallen bursts (Martyr's gift) or pays back (salvage)
function faithDeath(s, t, pl) { // pl: the killer's player
  const A = pl != null && s.players[pl] && s.players[pl].bless, P = s.players[plOf(t)], D = P && P.bless;
  if (A && t.by && (A.killHeal || A.rush)) {
    const k = s.units.find(u => u.id === t.by && u.alive && plOf(u) === pl);
    if (k) {
      if (A.killHeal && k.hp < k.maxHp) { k.hp = Math.min(k.maxHp, k.hp + k.maxHp * A.killHeal); ev(s, { k: 'faith', f: 'drink', id: k.id, x: t.x, y: t.y, tx: k.x, ty: k.y, a: altOf(k) }); }
      if (A.rush) k.rushT = s.t + 8;
    }
  }
  if (!D || t.kind !== 'unit') return;
  if (D.salvage[t.cls]) P.mat += (t.cost || 0) * D.salvage[t.cls];
  if (D.martyr && !t.fly && !t.def.support) {
    const pen = Math.max(5, ...t.weapons.map(w => w.pen));
    explode(s, t.side, { age: t.age, dmgMult: 1, penMult: 1, pl: plOf(t) }, { name: 'Martyr\'s gift', type: 'blast', dmg: t.maxHp * D.martyr, pen, splash: (18 + t.r * 1.5) * BLAST_K[t.age], proj: 'martyr' }, t.x, t.y, false);
  }
}
// Every tick: a growing faith takes its new Age's name, machines mend themselves (Field forges), and computer sides tend their faith
function faithTick(s, dt) {
  for (const P of s.players) {
    const F = P.faith && FAITHS[P.faith.key];
    if (F && F.names && P.faith.age !== P.age) { // a faith that grows with its side takes its new Age's name
      const was = P.faith.age ? faithName(F, P.faith.age) : null, now = faithName(F, P.age);
      P.faith.age = P.age;
      if (was && was !== now) alert(s, P.side, 'Your ' + was + ' is now the ' + now, 'The enemy\'s ' + was + ' is now the ' + now, P.id, 'Your ally\'s ' + was + ' is now the ' + now);
    }
    const B = P.bless;
    if (!B) continue;
    let any = false; for (const c in B.regen) if (B.regen[c]) any = true;
    if (any) for (const u of s.units) if (u.alive && u.pl === P.id && u.hp < u.maxHp && B.regen[u.cls]) u.hp = Math.min(u.maxHp, u.hp + u.maxHp * B.regen[u.cls] * homeHeal(u) * dt);
  }
  if (s.t < (s.ai.faithT || 0)) return;
  s.ai.faithT = s.t + 1;
  for (const P of s.players) {
    const side = P.id;
    if (s.cmdrs) { const seats = s.cmdrs.filter(c => c.pl === side); if (seats.length && seats.every(c => c.ai)) { asCmd(s, side, seats[0].k, () => aiFaith(s, side, seats[0].diff)); continue; } }
    else if (side === 1 ? !s.test : s.autoPlayer) { aiFaith(s, side, s.difficulty); continue; } // the test room's side has no temple
    if (P.faithBank) { P.mat += P.faithBank; P.faithBank = 0; } // a player has the side (back): the computer's savings are theirs
  }
}
// The computer's faith (only for sides with no human on them): a temple once its economy runs, a religion that suits its
// army, then each Age the tenet that suits what it fields. Easy waits for Age 2. The rest of the AI spends every coin it
// sees, so the faith puts Material aside (P.faithBank, out of the AI's sight) until the next step is paid for.
const AI_FAITH_AT = { easy: 0, normal: 120, hard: 90 };
function aiFaith(s, side, diff) {
  if (AG()) AG().sync(s, side, diff);
  const P = s.players[side], b = faithBld(s, side, false), bank = P.faithBank || 0;
  const giveBack = () => { if (bank) { P.mat += bank; P.faithBank = 0; } };
  if (!hqOf(s, side)) return;
  let cost = 0, act = null;
  if (!b) {
    if (diff === 'easy' ? P.age < 2 : s.t < numOr(planOf(s, side).faithAt, AI_FAITH_AT[diff] || 120)) return giveBack();
    const key = Object.keys(FAITH_B).find(k => FAITH_B[k].age === P.age), m = P.mat;
    P.mat = 1e12; const err = canBuild(s, side, key); P.mat = m; // anything but the price in the way (no free tile)?
    if (err) return giveBack();
    cost = FAITH_B[key].cost + (P.faith ? 0 : faithPickCost(s, side)); act = () => build(s, side, key);
  } else {
    const off = b.cons == null && faithOffer(s, side);
    if (off) {
      cost = off.cost;
      if (off.kind === 'pick') act = () => {
        let best = null, bv = -1;
        for (const k of off.list) { const v = aiFaithScore(s, side, FAITHS[k].rite) * (0.7 + 0.6 * s.rand()); if (v > bv) { bv = v; best = k; } }
        if (off.list.includes(planOf(s, side).faith)) best = planOf(s, side).faith;
        devote(s, side, b, best);
      };
      else act = () => {
        let best = 0, bv = -1;
        off.list.forEach((x, i) => { const v = aiFaithScore(s, side, x) * (0.85 + 0.3 * s.rand()); if (v > bv) { bv = v; best = i; } });
        { const T = planOf(s, side).tenets; if (T && T[off.age] != null && off.list[T[off.age]]) best = T[off.age]; }
        devote(s, side, b, off.age + ':' + best);
      };
    }
  }
  if (!act) { if (b && b.cons == null) giveBack(); return; }
  if (P.mat + bank < cost) { P.faithBank = bank + P.mat; P.mat = 0; return; }
  giveBack();
  act();
}
// How much an effect suits this side: class shares of its army (by value) weigh class bonuses; defenses weigh defense stats
function aiFaithScore(s, side, e) {
  const val = {}; let tot = 0, defs = 0;
  for (const u of s.units) if (u.alive && u.pl === side && !u.def.support) { val[u.cls] = (val[u.cls] || 0) + u.cost; tot += u.cost; }
  for (const b of s.buildings) if (b.alive && b.pl === side && b.def.unit && b.def.cat === 'spawner' && UNITS[b.def.unit]) { const U = UNITS[b.def.unit]; val[U.cls] = (val[U.cls] || 0) + U.cost * 3; tot += U.cost * 3; }
  for (const b of s.buildings) if (b.alive && b.pl === side && (b.def.cat === 'defense' || b.wall)) defs++;
  const share = cls => tot ? (cls || F_ALL).reduce((a, c) => a + (val[c] || 0), 0) / tot : 0.5;
  let v = 0;
  for (const p of e.fx) for (const key in p) {
    if (key === 'cls' || key === 'bad') continue;
    const x = Math.abs(p[key]) * (p.bad ? -1 : 1), cls = p.cls && p.cls[0] === 'arty' ? null : p.cls;
    if (/^def|^mine|^shield|^abm|^hqHp|^repair|^wardB/.test(key)) v += x * Math.min(1, 0.2 + defs / 10);
    else if (/income|supply|trade|interest|upCost|ageCost|build/.test(key)) v += x * (key === 'trade' ? 0.06 : key === 'interest' ? 30 : 0.8);
    else if (key === 'riseHp') v += x * 0.1;
    else v += x * share(cls) * (key === 'killHeal' || key === 'rise' ? 0.8 : key === 'ward' ? 3 : key === 'speed' ? 0.3 : 1); // speed alone strings armies out
  }
  return Math.max(0.01, v + 0.05);
}
const FAITH_UP = 'Every blessing of your faith 8% stronger (drawbacks stay as they are)';
// exports of the Temple line: the last line of this file adds them to the module (apart from other branches' export lines)
root.LanefrontFaith = { FAITHS, FAITH_COST, FAITH_LV, faithName, faithOffer, faithEffects, faithPickCost, faithBld, devote, aiFaith };

// ---------- war doctrines: the War council line (GEP 2026-12-23) ----------
// "A military tactics building that will function like the religion building ... a way to go deeper into builds and tactics, for
// example artillery doctrine, flying doctrine, infantry doctrine, logistics doctrine ... Each new age will unlock more options to
// go deeper into a certain direction, if someone wants to change his choices he must destroy the building and start all over.
// Doctrines must be strong, but relative to each other."
// War council (Age 1) > Staff college > General staff > Joint command > Strategy conclave: one per player. There a player adopts ONE
// war doctrine: its core rule works at once, and each later Age opens the next step of its three branches, of which the player takes
// one tactic. A tactic from a branch already followed makes that whole branch stronger (WAR_FOCUS per step after the first), so
// staying with one branch goes deep and spreading out stays flexible. Not to be confused with the doctrines of the support
// buildings (SUPPORT: plain bonuses, any number of them): a war doctrine changes HOW the army fights (digging in, opening blows,
// suppressing fire, crossfire...), and it is one choice.
// The choices live in the building (b.war = { key, t: { age: branch } }), not in the player: sold or destroyed, they are gone, and a
// new one starts from nothing. What was paid counts as paid into the building, so selling gives back the usual share.
// How it works: warMods (recalc) turns the doctrine into P.war (numbers per group of units, plus MOD_KEYS stats like any
// support building). Four times a second warTick looks at how each unit stands (dug in, on the move, beside comrades, near its
// own works or a hero...) and writes its multipliers on it: u.wD damage, u.wF fire rate, u.wG range, u.wT damage taken, u.wS
// speed, u.wH healing per second. The combat code only multiplies by those. Hits and kills go through warHit and warDeath.
const WAR_B = {
  warcouncil:   { name: 'War council', age: 1, cat: 'support', war: true, cost: 200, draw: 1, next: 'staffcollege' },
  staffcollege: { name: 'Staff college', age: 2, cat: 'support', war: true, cost: 280, draw: 1, next: 'generalstaff' },
  generalstaff: { name: 'General staff', age: 3, cat: 'support', war: true, cost: 360, draw: 2, next: 'jointcommand' },
  jointcommand: { name: 'Joint command', age: 4, cat: 'support', war: true, cost: 700, draw: 3, next: 'warconclave' },
  warconclave:  { name: 'Strategy conclave', age: 5, cat: 'support', war: true, cost: 1400, draw: 4 }
};
for (const d of Object.values(WAR_B)) d.info = 'Choose one war doctrine here (infantry, artillery, air, logistics...), then one tactic from its branches in each later Age. The choices live in this building: to change them, sell it and start over. Lost to the enemy, they are lost too.';
Object.assign(BUILDINGS, WAR_B);
const WAR_COST = { pick: [0, 300, 450, 600, 1100, 2000], tactic: [0, 0, 300, 500, 1000, 2000] };
const WAR_LV = 0.05, WAR_FOCUS = 0.1; // each level of the building: every number +5%; each further tactic in a branch: that branch +10%
// The groups a tactic can speak of: every unit is in one (warGroup). Field guns are guns though they have no minimum range.
for (const k of ['fieldgun', 'orc_bombardboar', 'elf_ballista', 'dwf_greatbombard']) if (UNITS[k]) UNITS[k].fieldGun = true;
const WAR_CLS = { foot: ['inf', 'hinf'], mob: ['cav', 'veh', 'arm'], guns: ['arty'], air: ['air'], ship: ['ship', 'sub'] };
const WG = ['foot', 'mob', 'guns', 'air', 'ship', 'sup', 'def']; // sup: healers and banner bearers; def: defenses (their artillery is guns)
function warGroup(d) {
  if (d.cat) return d.arty ? 'guns' : 'def';
  return d.sea ? 'ship' : d.fly ? 'air' : d.support ? 'sup' : isArty(d) || d.fieldGun ? 'guns' : d.cls === 'inf' || d.cls === 'hinf' ? 'foot' : 'mob';
}
// A part of an effect: with g (groups) its keys are the war keys below, for those groups; without g they are MOD_KEYS stats (as
// in SUPPORT), or war keys for every group. War keys:
//   dmg rof range speed dr: always on. hp: health of new units. rate: production speed
//   massDmg massDr: standing near others of its group (MASS_N)   digDr digRof digRng digHeal: after 2 s within DIG_R of one spot
//   first firstDr firstRof: the first seconds of a fight (FIRST_T, firstT adds seconds; a fight is over after WAR_CALM quiet ones);
//   reopen: a kill starts them again
//   movDr: on the move   restHeal: healing 4 s after its last fight   heal: always
//   vet: damage per kill (up to VET_N, vetN adds), vet0: kills a new unit starts with, vetHeal: health back per kill
//   vsBld vsAir vsGnd vsFoot vsMach vsGun: damage against buildings, aircraft, ground units, soldiers, machines, artillery and defenses
//   supp suppT: whoever its shells hit moves and fires slower   sab: an enemy building it hits works slower for 5 s
//   blast: wider blasts   acc: artillery emplacements miss less   rearm: aircraft reload faster   salvage: cost back when lost
//   march: the walk through its own half   fresh freshDr freshT: its first WAR_FRESH
//   seconds of fighting (armies walk for most of their life: the clock runs only in a fight)   nearDr nearDmg nearRof nearHeal nearT:
//   near its own defenses, walls and HQ, and for the next WAR_STAY seconds of fighting   cross: against a foe two groups are hitting
//   mixDr mixRng mixRof mixHeal: beside a unit of another group   kindDmg kindDr kindRate: per group it fields (up to 5)
//   lead leadDr leadRof leadHeal leadR: near its commander or champion   hero*: the heroes themselves   ret, keep, supRate: healers, bearers, mages
const MASS_N = { foot: 2, mob: 2, guns: 1, air: 1, ship: 1, sup: 3, def: 9 }, MASS_R = { foot: 80, mob: 90, guns: 90, air: 130, ship: 170, sup: 60, def: 0 };
const FIRST_T = 3, WAR_CALM = 6, DIG_R = 16, VET_N = 4, WAR_NEAR = 180, WAR_STAY = 15, WAR_FRESH = 15, WAR_LEAD = 190, WAR_MIX = 80;
const WAR_FLAT = new Set(['firstT', 'reopen', 'vetN', 'vet0', 'suppT', 'nearT', 'freshT', 'leadR', 'ret', 'keep']); // counts and seconds: never scaled
// wt(name, text, parts): {12} in a text is a percentage that grows with the building's level and the branch's focus (warText)
const wt = (n, text, fx) => ({ n, text, fx });
const WG_ALL = ['foot', 'mob', 'guns', 'air', 'ship', 'sup'];
const DOCTRINES = {
  foot: { name: 'Infantry doctrine', tag: 'Soldiers', col: '#8fb35a', g: ['foot'], theme: 'Wars are won by the soldier who holds the ground, or takes it.',
    core: wt('Close ranks', 'Soldiers are trained {20}% faster. With two others near them they deal +{20}% damage and take {28}% less', [{ g: ['foot'], rate: 0.2, massDmg: 0.2, massDr: 0.28 }]),
    paths: [
      { n: 'Hold the line', t: [
        wt('Stand fast', 'Soldiers who have held their ground for 2 seconds take {24}% less damage', [{ g: ['foot'], digDr: 0.24 }]),
        wt('Trench discipline', 'Soldiers who hold their ground fire {32}% faster', [{ g: ['foot'], digRof: 0.32 }]),
        wt('Interlocking fire', 'Soldiers who hold their ground reach {25}% further (melee: hit {25}% harder) and take {12}% less damage', [{ g: ['foot'], digRng: 0.25, digDr: 0.12 }]),
        wt('Not one step back', 'Soldiers who hold their ground fire {30}% faster, take {18}% less damage and heal {2.5}% a second', [{ g: ['foot'], digRof: 0.3, digDr: 0.18, digHeal: 0.025 }])] },
      { n: 'Storm troops', t: [
        wt('Rush drill', 'Soldiers move {8}% faster and deal +{60}% damage in the first 3 seconds of a fight', [{ g: ['foot'], speed: 0.08, first: 0.6 }]),
        wt('Satchel charges', 'Soldiers deal +{35}% damage to buildings and walls, and +{16}% to everything', [{ g: ['foot'], vsBld: 0.35, dmg: 0.16 }]),
        wt('First through the door', 'The first seconds of a fight: +{40}% damage more, and soldiers take {30}% less', [{ g: ['foot'], first: 0.4, firstDr: 0.3 }]),
        wt('Vow of the assault', 'Those first seconds last 6 instead of 3, and soldiers fire {40}% faster in them', [{ g: ['foot'], firstT: 3, firstRof: 0.4 }])] },
      { n: 'Old soldiers', t: [
        wt('Battle-tested', 'Every kill makes a soldier hit {10}% harder, up to 4 kills, and new soldiers start one kill ahead', [{ g: ['foot'], vet: 0.1, vet0: 1 }]),
        wt('Sergeants', 'Every kill makes a soldier hit {7}% harder (up to 4) and heals {30}% of its health. New soldiers start one more kill ahead', [{ g: ['foot'], vet: 0.07, vet0: 1, vetHeal: 0.3 }]),
        wt('Long service', 'Kills count up to 7, each for +{5}% damage, and soldiers have +{20}% health', [{ g: ['foot'], vet: 0.05, vetN: 3, hp: 0.2 }]),
        wt('Saints of the regiment', 'New soldiers start two more kills ahead, and every kill is worth {5}% more damage', [{ g: ['foot'], vet0: 2, vet: 0.05 }])] }
    ] },
  mob: { name: 'Mobile doctrine', tag: 'Riders and tanks', col: '#d08a3c', g: ['mob'], theme: 'Horse, wheel and track: hit one place hard, then be somewhere else.',
    core: wt('Momentum', 'Riders, vehicles and tanks move {8}% faster, deal +{10}% damage, and +{30}% more in the first 3 seconds of a fight', [{ g: ['mob'], speed: 0.08, dmg: 0.1, first: 0.3 }]),
    paths: [
      { n: 'Spearhead', t: [
        wt('Wedge formation', 'With two others beside them they deal +{18}% damage', [{ g: ['mob'], massDmg: 0.18 }]),
        wt('Breakthrough', '+{35}% damage to buildings and walls, +{12}% to everything', [{ g: ['mob'], vsBld: 0.35, dmg: 0.12 }]),
        wt('Overrun', 'A kill starts those first seconds again, and they hit {25}% harder in them', [{ g: ['mob'], reopen: 1, first: 0.25 }]),
        wt('Iron pilgrimage', 'With two others beside them they deal +{18}% damage and take {14}% less', [{ g: ['mob'], massDmg: 0.18, massDr: 0.14 }])] },
      { n: 'Hit and run', t: [
        wt('Loose reins', 'They take {15}% less damage while they are on the move', [{ g: ['mob'], movDr: 0.15 }]),
        wt('Fuel dumps', 'They move {8}% faster and fire {10}% faster', [{ g: ['mob'], speed: 0.08, rof: 0.1 }]),
        wt('Deep raid', 'Enemy buildings they hit work {35}% slower for 5 seconds; +{8}% damage', [{ g: ['mob'], sab: 0.35, dmg: 0.08 }]),
        wt('Shoot and scoot', '+{10}% range (melee: damage), and {8}% less damage taken at all times', [{ g: ['mob'], range: 0.1, dr: 0.08 }])] },
      { n: 'Workshops', t: [
        wt('Farriers and fitters', 'They heal {1.5}% a second once they have been out of a fight for 4 seconds, and have +{8}% health', [{ g: ['mob'], restHeal: 0.015, hp: 0.08 }]),
        wt('Recovery crews', 'Every one lost pays back {22}% of its cost', [{ g: ['mob'], salvage: 0.22 }]),
        wt('Interchangeable parts', 'They are produced {14}% faster', [{ g: ['mob'], rate: 0.14 }]),
        wt('Forge on the march', 'They heal {0.6}% a second, in a fight too, and have +{8}% health', [{ g: ['mob'], heal: 0.006, hp: 0.08 }])] }
    ] },
  guns: { name: 'Artillery doctrine', tag: 'Artillery', col: '#c65b4a', g: ['guns'], theme: 'Field guns, artillery and artillery emplacements: whoever is under the shells does not shoot back.',
    core: wt('Drumfire', 'Your artillery is built {15}% faster and fires {30}% faster. Whoever its shells hit moves and fires {22}% slower for 3 seconds. All your units: +{8}% damage to buildings and walls', [{ g: ['guns'], rate: 0.15, rof: 0.3, supp: 0.22 }, { g: WG_ALL, vsBld: 0.08 }]),
    paths: [
      { n: 'Siege train', t: [
        wt('Mining shells', 'Artillery: +{30}% damage to buildings and walls, +{15}% to everything', [{ g: ['guns'], vsBld: 0.3, dmg: 0.15 }]),
        wt('Observed fire', 'Artillery: +{25}% damage', [{ g: ['guns'], dmg: 0.25 }]),
        wt('Concrete breakers', 'Artillery: +{45}% damage to vehicles, tanks and artillery, +{20}% to buildings', [{ g: ['guns'], vsMach: 0.45, vsBld: 0.2 }]),
        wt('City-breaker hymns', 'Artillery: +{30}% damage, and +{30}% more to buildings and walls', [{ g: ['guns'], dmg: 0.3, vsBld: 0.3 }])] },
      { n: 'Rolling barrage', t: [
        wt('Case shot', 'Artillery blasts reach {20}% wider and deal +{8}% damage', [{ g: ['guns'], blast: 0.2, dmg: 0.08 }]),
        wt('Creeping fire', 'Suppression slows by {10}% more and lasts 6 seconds instead of 3; artillery +{10}% damage', [{ g: ['guns'], supp: 0.1, suppT: 3, dmg: 0.1 }]),
        wt('Cluster shells', 'Artillery blasts reach {15}% wider and deal +{30}% damage to soldiers', [{ g: ['guns'], blast: 0.15, vsFoot: 0.3 }]),
        wt('Bells without end', 'Artillery fires {35}% faster', [{ g: ['guns'], rof: 0.35 }])] },
      { n: 'Counter-battery', t: [
        wt('Firing tables', 'Artillery reaches {9.6}% further, and emplacements miss less often ({8} points)', [{ g: ['guns'], range: 0.096, acc: 0.08 }]),
        wt('Flash spotting', 'Artillery: +{45}% damage to enemy artillery and defenses', [{ g: ['guns'], vsGun: 0.45 }]),
        wt('Gun pits', 'Artillery takes {30}% less damage and is built {20}% faster', [{ g: ['guns'], dr: 0.3, rate: 0.2 }]),
        wt('All-seeing battery', 'Artillery reaches {9.6}% further and deals +{20}% damage; emplacements miss less often ({12} points)', [{ g: ['guns'], range: 0.096, dmg: 0.2, acc: 0.12 }])] }
    ] },
  wings: { name: 'Air doctrine', tag: 'Aircraft', col: '#6fb2dc', g: ['air'], from: 2, theme: 'Own the sky and the ground follows. Opens in Age 2, with the first aircraft.',
    core: wt('Command of the air', 'Aircraft are produced {16}% faster, deal +{8}% damage and take {16}% less', [{ g: ['air'], rate: 0.16, dmg: 0.08, dr: 0.16 }]),
    paths: [
      { n: 'Dogfighters', t: [
        wt('Height advantage', 'Aircraft: +{25}% damage to aircraft, +{8}% to everything', [{ g: ['air'], vsAir: 0.25, dmg: 0.08 }]),
        wt('Wingmen', 'Two aircraft flying together deal +{12}% damage and take {12}% less', [{ g: ['air'], massDmg: 0.12, massDr: 0.12 }]),
        wt('Out of the sun', 'Aircraft deal +{40}% damage in the first 3 seconds of a fight', [{ g: ['air'], first: 0.4 }]),
        wt('Halo of aces', 'Every kill makes an aircraft hit {8}% harder (up to 4) and heals {15}% of its health', [{ g: ['air'], vet: 0.08, vetHeal: 0.15 }])] },
      { n: 'Ground attack', t: [
        wt('Low passes', 'Aircraft: +{18}% damage to ground units and buildings', [{ g: ['air'], vsGnd: 0.18, vsBld: 0.18 }]),
        wt('Cab rank', 'Aircraft rearm {30}% faster and fire {10}% faster', [{ g: ['air'], rearm: 0.3, rof: 0.1 }]),
        wt('Tank plinking', 'Aircraft: +{30}% damage to vehicles, tanks and artillery', [{ g: ['air'], vsMach: 0.3 }]),
        wt('Rain of judgment', 'Aircraft: blasts {10}% wider, +{14}% damage to ground units and buildings', [{ g: ['air'], blast: 0.1, vsGnd: 0.14, vsBld: 0.14 }])] },
      { n: 'Ground crews', t: [
        wt('Patch and fly', 'Aircraft heal {2}% a second once they have been out of a fight for 4 seconds, and have +{8}% health', [{ g: ['air'], restHeal: 0.02, hp: 0.08 }]),
        wt('Spare airframes', 'Every aircraft lost pays back {28}% of its cost', [{ g: ['air'], salvage: 0.28 }]),
        wt('Dispersed fields', 'Aircraft are produced {14}% faster', [{ g: ['air'], rate: 0.14 }]),
        wt('Wings never folded', 'Aircraft: +{8}% health, {6}% faster fire, and they rearm {20}% faster', [{ g: ['air'], hp: 0.08, rof: 0.06, rearm: 0.2 }])] }
    ] },
  supply: { name: 'Logistics doctrine', tag: 'Supply', col: '#c9a94e', g: [], theme: 'Amateurs talk tactics. More units, sooner and better fed.',
    core: wt('Supply trains', 'Every unit is produced {8}% faster, has +{5}% health and marches {40}% faster through your own half until it nears the enemy', [{ rate: 0.08 }, { g: WG_ALL, hp: 0.05 }, { march: 0.4 }]),
    paths: [
      { n: 'Supply lines', t: [
        wt('Magazines', '+{20}% Manpower/Energy supply', [{ supply: 0.2 }]),
        wt('Standard issue', 'Upgrades cost {15}% less, buildings go up {25}% faster', [{ upCost: 0.15, build: 0.25 }]),
        wt('War economy board', '+{18}% Material income', [{ income: 0.18 }]),
        wt('Endless convoys', '+{20}% supply, every unit is produced {10}% faster', [{ supply: 0.2, rate: 0.1 }])] },
      { n: 'Fresh reserves', t: [
        wt('Hot meals', 'Units deal +{16}% damage in their first 15 seconds of fighting', [{ g: WG_ALL, fresh: 0.16 }]),
        wt('Replacement depots', 'Every unit is produced {8}% faster', [{ rate: 0.08 }]),
        wt('Rotation', 'Units take {16}% less damage in those first 15 seconds of fighting', [{ g: WG_ALL, freshDr: 0.16 }]),
        wt('The host renewed', 'Those first 15 seconds become 30, and units deal +{10}% more damage in them', [{ g: WG_ALL, freshT: 15, fresh: 0.1 }])] }
    ] },
  depth: { name: 'Fortress doctrine', tag: 'Defense', col: '#a99c84', g: ['def'], theme: 'Let them come to the guns, then send them home.',
    core: wt('Defense in depth', 'Defenses deal +{14}% damage. Units near your defenses, walls and HQ take {14}% less, and so they do in their next 15 seconds of fighting out in the field', [{ defDmg: 0.14 }, { g: WG_ALL, nearDr: 0.14 }]),
    paths: [
      { n: 'Kill zones', t: [
        wt('Measured ground', 'Defenses and the HQ reach {18}% further (artillery: {14.4}%)', [{ defRange: 0.18 }]),
        wt('Pinned down', 'Whoever your defenses hit moves and fires {24}% slower for 3 seconds', [{ g: ['def', 'guns'], supp: 0.24 }]),
        wt('Crossing arcs', 'Defenses and the HQ fire {30}% faster', [{ defRof: 0.3 }]),
        wt('The field of ash', 'Defenses deal +{40}% damage', [{ defDmg: 0.4 }])] },
      { n: 'Deep works', t: [
        wt('Second trench', 'Defenses and walls: +{18}% health', [{ defHp: 0.18 }]),
        wt('Night shifts', 'Buildings (not the HQ) repair {0.4}% of their health a second', [{ repair: 0.004 }]),
        wt('Under the hill', 'Defenses and walls: +{30}% armor; HQ +{15}% health', [{ defArmor: 0.3, hqHp: 0.15 }]),
        wt('The buried city', 'Defenses and walls: +{22}% health, buildings repair {0.4}% a second', [{ defHp: 0.22, repair: 0.004 }])] },
      { n: 'Counterattack', t: [
        wt('Rally behind the wall', 'Units near your works, and in those next 15 seconds, deal +{16}% damage', [{ g: WG_ALL, nearDmg: 0.16 }]),
        wt('Dressing stations', 'Units near your works, and in those next 15 seconds, heal {1}% a second', [{ g: WG_ALL, nearHeal: 0.01 }]),
        wt('Sally ports', 'Those 15 seconds of fighting become 40', [{ g: WG_ALL, nearT: 25 }]),
        wt('The gates open', 'Units near your works, and after, deal +{16}% damage and fire {12}% faster', [{ g: WG_ALL, nearDmg: 0.16, nearRof: 0.12 }])] }
    ] },
  lead: { name: 'Command doctrine', tag: 'Heroes', col: '#b98ad0', g: ['hero'], theme: 'One voice, one banner: armies follow the one in front.',
    core: wt('Lead from the front', 'Commanders and champions cost {25}% less and train {30}% faster. Units within 190 of one deal +{13}% damage', [{ heroCost: 0.25, heroRate: 0.3, lead: 0.13 }]),
    paths: [
      { n: 'Banner and voice', t: [
        wt('Eyes on the banner', 'Units near your commander or champion take {12}% less damage', [{ leadDr: 0.12 }]),
        wt('Dispatch riders', 'They lead from 260 away instead of 190, and units near them fire {10}% faster', [{ leadR: 70, leadRof: 0.1 }]),
        wt('Map room', 'Units near them deal +{14}% damage', [{ lead: 0.14 }]),
        wt('The voice of command', 'Units near them heal {1.2}% a second and take {14}% less damage', [{ leadHeal: 0.012, leadDr: 0.14 }])] },
      { n: 'Champion\'s path', t: [
        wt('Sworn shields', 'Commanders and champions take {22}% less damage', [{ heroDr: 0.22 }]),
        wt('Trial of arms', 'Commanders and champions deal +{45}% damage', [{ heroDmg: 0.45 }]),
        wt('Always another', 'They cost {15}% less and train {40}% faster, and heal {1.5}% a second out of a fight', [{ heroCost: 0.15, heroRate: 0.4, heroHeal: 0.015 }]),
        wt('Paragon', 'Commanders and champions deal +{40}% damage, fire {30}% faster and take {18}% less', [{ heroDmg: 0.4, heroRof: 0.3, heroDr: 0.18 }])] },
      { n: 'The retinue', t: [
        wt('Field schools', 'Healers, banner bearers and mages work as if their buildings were 2 levels higher', [{ ret: 2 }]),
        wt('Full complement', 'One more healer and banner bearer alive per building, and they are trained {40}% faster', [{ keep: 1, supRate: 0.4 }]),
        wt('War colleges', 'They work as if 2 levels higher still, and take {30}% less damage', [{ ret: 2, supDr: 0.3 }]),
        wt('Household of the host', '3 levels more, and one more healer and banner bearer per building', [{ ret: 3, keep: 1 }])] }
    ] },
  arms: { name: 'Combined arms doctrine', tag: 'Every kind', col: '#5fb8a0', g: [], theme: 'Soldiers, riders and tanks, guns, wings and healers: each covers what the others cannot.',
    core: wt('All arms', 'For every kind you field (soldiers, riders and tanks, artillery, aircraft, support, ships; five at most) all units deal +{3}% damage and take {3}% less', [{ kindDmg: 0.03, kindDr: 0.03 }]),
    paths: [
      { n: 'Crossfire', t: [
        wt('Called shots', 'A foe hit by two kinds of unit within 3 seconds takes +{12}% damage', [{ cross: 0.12 }]),
        wt('Shared spotters', 'Units beside another kind reach {8}% further (artillery: {6.4}%; melee: hit {8}% harder)', [{ mixRng: 0.08 }]),
        wt('Converging fire', 'That crossfire damage: +{15}% more', [{ cross: 0.15 }]),
        wt('Choir of guns', 'Units beside another kind fire {12}% faster; crossfire +{8}% more', [{ mixRof: 0.12, cross: 0.08 }])] },
      { n: 'Mutual support', t: [
        wt('Shoulder to shoulder', 'Units beside another kind take {8}% less damage', [{ mixDr: 0.08 }]),
        wt('Shared stores', 'Units beside another kind heal {0.6}% a second', [{ mixHeal: 0.006 }]),
        wt('Screens and shields', 'Units beside another kind take {10}% less damage', [{ mixDr: 0.1 }]),
        wt('The whole host as one', 'Units beside another kind take {10}% less damage and heal {0.6}% a second', [{ mixDr: 0.1, mixHeal: 0.006 }])] },
      { n: 'Tempo', t: [
        wt('Balanced musters', 'Every unit is produced {1.5}% faster for each kind you field', [{ kindRate: 0.015 }]),
        wt('Common drill', 'All units fire {8}% faster and move {6}% faster', [{ g: WG_ALL, rof: 0.08, speed: 0.06 }]),
        wt('Joint staff', 'Each kind you field counts for +{2}% more damage', [{ kindDmg: 0.02 }]),
        wt('Host of hosts', 'Each kind you field: {2}% faster production, +{1}% damage, {1}% less damage taken', [{ kindRate: 0.02, kindDmg: 0.01, kindDr: 0.01 }])] }
    ] },
  fleet: { name: 'Naval doctrine', tag: 'Ships', col: '#4f8fc4', g: ['ship'], sea: true, theme: 'Who holds the water holds the shore. Only on maps with a sea.',
    core: wt('Command of the sea', 'Ships and submarines deal +{12}% damage and leave the yards {12}% faster', [{ g: ['ship'], dmg: 0.12, rate: 0.12 }]),
    paths: [
      { n: 'Battle line', t: [
        wt('Line ahead', 'A ship with another beside it takes {12}% less damage', [{ g: ['ship'], massDr: 0.12 }]),
        wt('Broadside drill', 'Ships and submarines fire {14}% faster', [{ g: ['ship'], rof: 0.14 }]),
        wt('Crossing the T', 'A ship with another beside it deals +{16}% damage', [{ g: ['ship'], massDmg: 0.16 }]),
        wt('Wall of keels', 'Ships and submarines: +{15}% health, {10}% less damage taken', [{ g: ['ship'], hp: 0.15, dr: 0.1 }])] },
      { n: 'Wolfpack', t: [
        wt('Lie in wait', 'Ships and submarines deal +{35}% damage in the first 3 seconds of a fight', [{ g: ['ship'], first: 0.35 }]),
        wt('Night running', 'Ships and submarines move {15}% faster and take {15}% less damage on the move', [{ g: ['ship'], speed: 0.15, movDr: 0.15 }]),
        wt('Feeding time', 'A kill starts those first seconds again, and heals {15}% of its health', [{ g: ['ship'], reopen: 1, vetHeal: 0.15 }]),
        wt('Teeth of the deep', 'Those first seconds last 6 instead of 3, with +{25}% more damage', [{ g: ['ship'], firstT: 3, first: 0.25 }])] },
      { n: 'Coastal raids', t: [
        wt('Shore parties', 'Ships: +{25}% damage to buildings', [{ g: ['ship'], vsBld: 0.25 }]),
        wt('Harbor fires', 'Buildings your ships hit work {30}% slower for 5 seconds; ships +{6}% damage', [{ g: ['ship'], sab: 0.3, dmg: 0.06 }]),
        wt('Long nines', 'Ships and submarines reach {12}% further (artillery ships: {9.6}%)', [{ g: ['ship'], range: 0.12 }]),
        wt('The tide comes in', 'Ships: +{15}% damage, and +{30}% more to buildings', [{ g: ['ship'], dmg: 0.15, vsBld: 0.3 }])] }
    ] }
};
for (const k in DOCTRINES) { const D = DOCTRINES[k]; D.core.age = D.from || 1; D.paths.forEach((p, i) => p.t.forEach((x, j) => { x.age = j + 2; x.path = i; })); }
const DOCTRINE_KEYS = Object.keys(DOCTRINES);
const warBld = (s, side, done) => s.buildings.find(b => b.alive && b.pl === side && b.def.war && (!done || b.cons == null)) || null; // side: the player
const warDocOf = b => (b && b.war && DOCTRINES[b.war.key]) || null;
// How many tactics a building holds in one branch, and what one of its effects is multiplied by: the building's level, and for a
// tactic its branch's focus. path null: the core rule. plus: with one more tactic of that branch (the panel's preview).
function warDepth(b, path) { let n = 0; if (b.war) for (const a in b.war.t) if (b.war.t[a] === path) n++; return n; }
function warK(b, path, plus) { return 1 + WAR_LV * (b.level - 1) + (path == null ? 0 : WAR_FOCUS * Math.max(0, warDepth(b, path) + (plus || 0) - 1)); }
// A tactic's text with its numbers at multiplier k: {12} is a percentage that grows
function warText(x, k) { return x.text.replace(/\{([\d.]+)\}/g, (_, v) => String(+(v * (k || 1)).toFixed(v < 5 ? 1 : 0))); }
// What a player may choose at its war building now: the doctrine, or the tactic of the earliest Age still open
function warOffer(s, side, b) {
  const P = s.players[side];
  if (!b || !b.war) return { kind: 'pick', cost: WAR_COST.pick[P.age], list: DOCTRINE_KEYS.filter(k => !DOCTRINES[k].sea || HAS_SEA) };
  for (let a = 2; a <= P.age; a++) if (b.war.t[a] == null) return { kind: 'tactic', age: a, cost: WAR_COST.tactic[a], list: DOCTRINES[b.war.key].paths.map(p => p.t[a - 2]) };
  return null;
}
// One order for both: a doctrine's key while the building has none, then a tactic as "age:branch" (e.g. "3:1")
function adoptWar(s, side, b, key) {
  const P = s.players[side];
  if (!b || !b.alive || b.pl !== side || !b.def.war) return 'Not a war council';
  if (b.cons != null) return 'Under construction';
  const off = warOffer(s, side, b);
  if (!off) return P.age < MAX_AGE ? 'The next Age opens new tactics' : 'Every tactic is chosen';
  let name;
  if (off.kind === 'pick') {
    if (!off.list.includes(key)) return 'Choose a war doctrine first'; // (an order from the network can name anything)
    if ((DOCTRINES[key].from || 1) > P.age) return 'Opens in Age ' + DOCTRINES[key].from;
    if (P.mat < off.cost) return 'Not enough Material';
    b.war = { key, t: {} }; name = DOCTRINES[key].name;
  } else {
    const m = /^(\d):(\d)$/.exec(String(key || ''));
    if (!m || +m[1] !== off.age || !off.list[+m[2]]) return 'Choose one of the Age ' + off.age + ' tactics';
    if (P.mat < off.cost) return 'Not enough Material';
    b.war.t[off.age] = +m[2]; name = off.list[+m[2]].n;
  }
  P.mat -= off.cost; b.cost += off.cost; b.paid += off.cost;
  recalc(s, side);
  if (off.kind === 'pick') alert(s, P.side, 'Your army takes up the ' + name, 'The enemy takes up the ' + name, P.id, 'Your ally takes up the ' + name);
  else alert(s, P.side, 'New tactic: ' + name, 'The enemy has a new tactic: ' + name, P.id, 'Your ally has a new tactic: ' + name);
  ev(s, { k: 'war', id: b.id, x: b.x, y: b.y, side: P.side, pl: P.id, war: b.war.key });
  return null;
}
// recalc: a standing, finished war building turns its doctrine into stats (mods) and the war keys (P.war)
function warMods(s, side, mods) {
  const P = s.players[side], b = s.mode === 'match' ? warBld(s, side, true) : null, D = warDocOf(b), old = P.war;
  P.war = null;
  if (!D) { if (old && s.mode === 'match' && !warBld(s, side, true) && hqOf(s, side)) alert(s, P.side, 'Your ' + DOCTRINES[old.key].name + ' is lost with its building', 'The enemy has lost its ' + DOCTRINES[old.key].name, P.id, 'Your ally has lost the ' + DOCTRINES[old.key].name); return; }
  const T = { key: b.war.key, g: {}, kinds: old && old.key === b.war.key ? old.kinds : 0 };
  for (const g of WG) T.g[g] = {};
  const add = (x, k) => {
    for (const part of x.fx) for (const key in part) {
      if (key === 'g') continue;
      const v = part[key] * (WAR_FLAT.has(key) ? 1 : k);
      if (part.g) {
        for (const g of part.g) {
          if (key === 'hp') { if (WAR_CLS[g]) addFx(mods, { hp: v, cls: WAR_CLS[g] }, 1); }
          else T.g[g][key] = (T.g[g][key] || 0) + v;
        }
      } else if (MOD_KEYS.includes(key)) addFx(mods, { [key]: v }, 1);
      else T[key] = (T[key] || 0) + v;
    }
  };
  add(D.core, warK(b, null));
  for (let a = 2; a <= MAX_AGE; a++) { const i = b.war.t[a]; if (i != null) add(D.paths[i].t[a - 2], warK(b, i)); }
  if (T.heroCost) T.heroCost = Math.min(0.5, T.heroCost);
  // against whom: one table per group that has any (attOf hands it to damage)
  T.vs = {}; for (const g of WG) { const q = T.g[g]; if (q.vsBld || q.vsAir || q.vsGnd || q.vsFoot || q.vsMach || q.vsGun) T.vs[g] = { bld: q.vsBld || 0, air: q.vsAir || 0, gnd: q.vsGnd || 0, foot: q.vsFoot || 0, mach: q.vsMach || 0, gun: q.vsGun || 0 }; }
  P.war = T;
}
function warVs(v, t) { // damage(): the attacker's doctrine against this target
  let k = 1;
  if (t.kind === 'building' || t.cls === 'str') { k += v.bld; if (t.weapons || (t.def && t.def.weapons)) k += v.gun; return k; }
  if (t.cls === 'air') return k + v.air;
  k += v.gnd;
  if (t.arty) k += v.gun + v.mach; else if (t.cls === 'inf' || t.cls === 'hinf') k += v.foot; else k += v.mach;
  return k;
}
// How fast a player's unit building turns out this kind of unit under its doctrine
function warRate(P, U) {
  const T = P.war;
  if (!T) return 1;
  const g = warGroup(U);
  return 1 + (T.g[g].rate || 0) + (T.kindRate || 0) * T.kinds + (U.support && T.supRate ? T.supRate : 0);
}
const WAR_NONE = {};
function warHero(s, side) { const P = s.players[side]; return (s.mode === 'match' && P && P.war) || WAR_NONE; } // heroCost, heroRate, ret, keep: for the HQ and the specialists' buildings
// Four times a second: how each unit of a player with a doctrine stands, as multipliers on the unit
const WAR_DT = 0.25;
const warSpd = (s, u) => (u.wS || 1) * (u.supT > s.t ? 1 - u.supK : 1); // on the move: its own doctrine, and an enemy's suppression
function warClear(o) { for (const k of ['wD', 'wF', 'wG', 'wT', 'wS', 'wH', 'wM', 'wA', 'wC']) if (o[k]) o[k] = 0; } // (0: none; never deleted, see homeTick)
function warTick(s) {
  if (!(s.t >= (s.warT || 0))) return;
  s.warT = s.t + WAR_DT;
  for (const P of s.players) {
    const T = P.war;
    if (!T) { if (P.warOn) { P.warOn = false; for (const u of s.units) if (u.pl === P.id) warClear(u); for (const b of s.buildings) if (b.pl === P.id) warClear(b); } continue; }
    P.warOn = true;
    // what the rules in force need to know: who stands beside whom, where the works and the heroes are
    const mine = [], n = { foot: 0, mob: 0, guns: 0, air: 0, ship: 0, sup: 0 };
    let mix = T.mixDr || T.mixRng || T.mixRof || T.mixHeal, mass = false, near = false;
    for (const g of WG_ALL) { const q = T.g[g]; if (q.massDmg || q.massDr) mass = true; if (q.nearDr || q.nearDmg || q.nearHeal) near = true; }
    for (const u of s.units) if (u.alive && u.pl === P.id) { if (!u.wg) u.wg = warGroup(u.def); if (!u.def.scout && !u.def.fish) { n[u.wg]++; mine.push(u); } }
    let kinds = 0; for (const g in n) if (n[g] >= (g === 'sup' ? 1 : 2)) kinds++;
    T.kinds = Math.min(5, kinds); T.has = n;
    const ord = mix || mass ? mine.slice().sort((a, b) => a.x - b.x || a.id - b.id) : null;
    if (ord) ord.forEach((u, i) => {
      const R = MASS_R[u.wg], need = MASS_N[u.wg], M = Math.max(R, WAR_MIX);
      let m = 0, x = false;
      for (const d of [-1, 1]) for (let j = i + d; j >= 0 && j < ord.length; j += d) {
        const o = ord[j], dx = Math.abs(o.x - u.x);
        if (dx > M) break;
        if (o.wg === u.wg ? m >= need : x || !mix) { if (m >= need && (x || !mix)) break; continue; }
        const dd = hyp(dx, o.y - u.y);
        if (o.wg === u.wg) { if (dd <= R) m++; } else if (dd <= WAR_MIX) x = true;
      }
      u.wm = m >= need; u.wx = x;
    });
    const works = near ? s.buildings.filter(b => b.alive && b.pl === P.id && b.cons == null && (b.hq || b.wall || b.def.cat === 'defense')) : null;
    const lead = T.lead || T.leadDr ? mine.filter(u => u.def.commander) : null, LR = WAR_LEAD + (T.leadR || 0);
    for (const u of mine) {
      const q = T.g[u.wg], hot = u.shotT > s.t || u.hurtT > s.t - 1; // in a fight: it fired within 2 s, or was just hit
      if (u.wc == null) { u.wc = 0; u.wq = -99; u.wo = 0; u.wn = 0; u.digX = u.x; u.digY = u.y; u.wdig = s.t; if (q.vet0) u.wk = q.vet0; }
      if (hyp(u.x - u.digX, u.y - u.digY) > DIG_R) { u.digX = u.x; u.digY = u.y; u.wdig = s.t; }
      const calm = !hot && s.t - u.wq > WAR_CALM;
      if (hot) { if (s.t - u.wq > WAR_CALM) u.wo = s.t + FIRST_T + (q.firstT || 0); u.wq = s.t; u.wc += WAR_DT; if (u.wn > 0) u.wn -= WAR_DT; } // wc: seconds it has fought; wn: how many more its works' help lasts
      let D = 1 + (q.dmg || 0), F = 1 + (q.rof || 0), G = 1 + (q.range || 0) * (u.arty && u.wg !== 'guns' ? ARTY_RANGE_K : 1), S = 1 + (q.speed || 0), dr = q.dr || 0, H = q.heal || 0;
      if (u.moving !== false && !u.fly) dr += q.movDr || 0;
      const mel = isMelee(u.def), reach = v => { if (mel) D += v; else G += u.arty ? v * ARTY_RANGE_K : v; };
      if (q.range && mel) { G -= q.range; D += q.range; }
      if (s.t - u.wdig >= 2 && !u.fly) { dr += q.digDr || 0; F += q.digRof || 0; H += q.digHeal || 0; if (q.digRng) reach(q.digRng); }
      if (u.wm) { D += q.massDmg || 0; dr += q.massDr || 0; }
      if (calm || u.wo > s.t) { D += q.first || 0; F += q.firstRof || 0; dr += q.firstDr || 0; }
      if (q.vet && u.wk) D += q.vet * Math.min(u.wk, VET_N + (q.vetN || 0));
      if (u.wc < WAR_FRESH + (q.freshT || 0)) { D += q.fresh || 0; dr += q.freshDr || 0; }
      if (works) {
        for (const b of works) if (Math.abs(b.x - u.x) <= WAR_NEAR && hyp(b.x - u.x, b.y - u.y) <= WAR_NEAR) { u.wn = WAR_STAY + (q.nearT || 0); break; }
        if (u.wn > 0) { D += q.nearDmg || 0; dr += q.nearDr || 0; F += q.nearRof || 0; H += q.nearHeal || 0; }
      }
      if (lead) for (const c of lead) if (c !== u && Math.abs(c.x - u.x) <= LR && hyp(c.x - u.x, c.y - u.y) <= LR) { D += T.lead || 0; dr += T.leadDr || 0; F += T.leadRof || 0; H += T.leadHeal || 0; break; }
      const rest = s.t - u.wq > 4;
      if (rest && q.restHeal) H += q.restHeal;
      if (u.def.commander) { D += T.heroDmg || 0; dr += T.heroDr || 0; F += T.heroRof || 0; if (rest) H += T.heroHeal || 0; }
      if (u.def.support || u.from != null) dr += T.supDr || 0;
      if (u.wx) { dr += T.mixDr || 0; F += T.mixRof || 0; H += T.mixHeal || 0; if (T.mixRng) reach(T.mixRng); }
      D += (T.kindDmg || 0) * T.kinds; dr += (T.kindDr || 0) * T.kinds;
      u.wD = D; u.wF = F; u.wG = G; u.wS = S; u.wT = 1 - Math.min(WAR_DR_MAX, dr); u.wH = H;
      if (T.march) u.wM = 1 + T.march;
      if (q.rearm) u.wA = 1 - Math.min(0.75, q.rearm);
    }
    // artillery emplacements fight under the artillery doctrine
    for (const b of s.buildings) if (b.alive && b.pl === P.id && b.def.arty && b.weapons) { const q = T.g.guns; b.wD = 1 + (q.dmg || 0); b.wF = 1 + (q.rof || 0); b.wG = 1 + (q.range || 0); b.wT = 1 - Math.min(WAR_DR_MAX, q.dr || 0); b.wC = q.acc || 0; }
  }
}
const WAR_DR_MAX = 0.5, WAR_SLOW_MAX = 0.45, WAR_CROSS = 3, WAR_SAB = 5;
// attOf: what a shot carries with it, for damage() (vs) and for when it lands (warHit): who fired it, of which group
function warAtt(s, u, att) {
  const T = s.players[plOf(u)].war;
  if (u.wD) att.dmgMult *= u.wD;
  if (!T) return att;
  const g = u.kind === 'unit' ? u.wg || warGroup(u.def) : warGroup(u.def), q = T.g[g];
  if (T.vs[g]) att.vs = T.vs[g];
  att.wg = g;
  if (q.vet || q.vetHeal || q.reopen) att.uid = u.id;
  if (q.blast) att.blast = q.blast;
  return att;
}
// Every hit that lands (applyHit, explode), before the damage is dealt; returns the damage with a crossfire added
function warHit(s, t, w, att, dmg, pl) {
  const T = att && att.wg && pl != null && s.players[pl] ? s.players[pl].war : null;
  if (!T || !(dmg > 0)) return dmg;
  const q = T.g[att.wg];
  if (att.uid != null) t.by = att.uid;
  if (T.cross && t.kind === 'unit') { // hit by two kinds of unit within a few seconds
    if (t.xg && t.xg !== att.wg && s.t - t.xt < WAR_CROSS) t.xe = s.t + WAR_CROSS;
    t.xg = att.wg; t.xt = s.t;
    if (t.xe > s.t) dmg *= 1 + T.cross;
  }
  if (q.supp && (w.splash || att.wg === 'def')) { // pinned under fire: slower on its feet and at its weapon
    const k = Math.min(WAR_SLOW_MAX, q.supp) * (t.def && t.def.commander ? 0.5 : 1);
    if (!(t.supT > s.t) || k >= t.supK) t.supK = k;
    t.supT = s.t + 3 + (q.suppT || 0);
  }
  if (q.sab && t.kind === 'building' && !t.hq) { t.sabT = s.t + WAR_SAB; t.sabK = Math.min(0.6, q.sab); }
  return dmg;
}
// hurt, after a death: the killer's skill grows, and a lost unit may pay some of its cost back
function warDeath(s, t, pl) {
  const A = pl != null && s.players[pl] && s.players[pl].war, D = t.kind === 'unit' && s.players[plOf(t)] && s.players[plOf(t)].war;
  if (A && t.by && t.kind === 'unit') {
    const k = s.units.find(u => u.id === t.by && u.alive && plOf(u) === pl), q = k && k.wg && A.g[k.wg];
    if (q) {
      if (q.vet) k.wk = (k.wk || 0) + 1;
      if (q.vetHeal && k.hp < k.maxHp) k.hp = Math.min(k.maxHp, k.hp + k.maxHp * q.vetHeal);
      if (q.reopen) k.wo = s.t + FIRST_T + (q.firstT || 0);
    }
  }
  if (D && t.wg && D.g[t.wg].salvage) s.players[plOf(t)].mat += (t.cost || 0) * Math.min(0.6, D.g[t.wg].salvage);
}
const WAR_UP = 'Every number of your war doctrine 5% stronger';
// The computer's war doctrine (only for players with no human on them), chosen like its religion: a war council once its economy
// and its temple are paid for, the doctrine that suits what it trains (with a good deal of chance, so its armies differ from
// match to match), then each Age a tactic, mostly further down the branch it has begun. From then on it leans towards the kinds
// of unit its doctrine is about (warBias, in aiPickSpawner). It saves for each step out of the rest of the AI's sight (P.warBank).
const AI_WAR_AT = { easy: 0, normal: 260, hard: 200, expert: 190 }; // seconds; Easy waits for Age 3
function warAI(s) {
  if (s.t < (s.ai.warT || 0)) return;
  s.ai.warT = s.t + 1;
  for (const P of s.players) {
    const side = P.id;
    if (s.cmdrs) { const seats = s.cmdrs.filter(c => c.pl === side); if (seats.length && seats.every(c => c.ai)) { asCmd(s, side, seats[0].k, () => aiWar(s, side, seats[0].diff)); continue; } }
    else if (side === 1 ? !s.test : s.autoPlayer) { aiWar(s, side, s.difficulty); continue; } // the test room's side has none
    if (P.warBank) { P.mat += P.warBank; P.warBank = 0; } // a player has the side (back): the computer's savings are theirs
  }
}
function aiWar(s, side, diff) {
  if (AG()) AG().sync(s, side, diff);
  const P = s.players[side], b = warBld(s, side, false), bank = P.warBank || 0;
  const giveBack = () => { if (bank) { P.mat += bank; P.warBank = 0; } };
  if (!hqOf(s, side)) return;
  { const d = planOf(s, side).doctrine; if (d === 'none' || (d && (DOCTRINES[d].from || 1) > P.age)) return giveBack(); }
  if (P.faithBank > 0 && !planOf(s, side).warFirst) return giveBack(); // its temple first
  // a command doctrine calls its next hero as soon as the last one has fallen, not once an Age
  if (P.war && P.war.key === 'lead' && s.ai.cmd && s.ai.cmd[side] === P.age && s.units.every(u => !u.alive || u.pl !== side || !u.def.commander) && !HERO_KINDS.some(k => heroTraining(s, side, k)) && s.t - (P.warCmdT || 0) > 45) { s.ai.cmd[side] = 0; P.warCmdT = s.t; }
  let cost = 0, act = null;
  if (!b) {
    if (diff === 'easy' ? P.age < 3 : s.t < numOr(planOf(s, side).warAt, AI_WAR_AT[diff] || 260)) return giveBack();
    const key = Object.keys(WAR_B).find(k => WAR_B[k].age === P.age), m = P.mat;
    P.mat = 1e12; const err = canBuild(s, side, key); P.mat = m; // anything but the price in the way?
    if (err) return giveBack();
    cost = WAR_B[key].cost + WAR_COST.pick[P.age]; act = () => build(s, side, key);
  } else {
    const off = b.cons == null && warOffer(s, side, b);
    if (off) { cost = off.cost; act = () => adoptWar(s, side, b, off.kind === 'pick' ? (planOf(s, side).doctrine || aiWarPick(s, side, off.list)) : off.age + ':' + (planOf(s, side).path && planOf(s, side).path[off.age] != null ? planOf(s, side).path[off.age] : aiWarPath(s, side, b))); }
  }
  if (!act) { if (b && b.cons == null) giveBack(); return; }
  if (P.mat + bank < cost) { P.warBank = bank + P.mat; P.mat = 0; return; }
  giveBack();
  act();
}
// How well each doctrine fits: the share of its army (what it trains counts three times) in the groups the doctrine is about,
// against a flat value for the ones that help any army
function aiWarPick(s, side, list) {
  const val = {}; let tot = 1, defs = 0;
  const add = (g, v) => { val[g] = (val[g] || 0) + v; tot += v; };
  for (const u of s.units) if (u.alive && u.pl === side && !u.def.scout && !u.def.fish) add(warGroup(u.def), u.cost);
  for (const b of s.buildings) if (b.alive && b.pl === side && !b.hq) {
    if (b.def.cat === 'spawner' && b.def.unit && !b.def.fishing) add(warGroup(UNITS[b.def.unit]), UNITS[b.def.unit].cost * 3);
    else if (b.def.cat === 'defense' || b.wall) defs++;
  }
  const P = s.players[side], sh = g => (val[g] || 0) / tot, kinds = Object.keys(val).length, near = s.ai.mem && s.ai.mem[side] && s.t - s.ai.mem[side].nearT < 90;
  const W8 = { foot: 0.12 + 0.36 * sh('foot'), mob: 0.12 + 0.8 * sh('mob'), guns: 0.04 + 1.3 * sh('guns'), wings: 0.12 + sh('air'), supply: 0.42, depth: Math.min(0.5, 0.14 + defs / 24) + (near ? 0.1 : 0), lead: 0.36, arms: 0.1 + 0.08 * kinds, fleet: 0.05 + 1.1 * sh('ship') };
  let best = list[0], bv = -1;
  for (const k of list) {
    if ((DOCTRINES[k].from || 1) > P.age) continue;
    const v = W8[k] * (0.6 + 0.8 * s.rand());
    if (v > bv) { bv = v; best = k; }
  }
  return best;
}
function aiWarPath(s, side, b) {
  const m = s.ai.mem && s.ai.mem[side], stall = m ? m.stall : 0, siege = { foot: 1, mob: 0, guns: 0, wings: 1, depth: 2, fleet: 2 }[b.war.key];
  let best = 0, bv = -1;
  for (let i = 0; i < DOCTRINES[b.war.key].paths.length; i++) {
    const v = (1 + 0.45 * Math.min(2, warDepth(b, i))) * (stall > 0.3 && siege === i ? 1.3 : 1) * (0.65 + 0.7 * s.rand());
    if (v > bv) { bv = v; best = i; }
  }
  return best;
}
// The spawner picks lean towards the kinds the doctrine is about; combined arms towards a kind it does not field yet
function warBias(P, U, me) {
  const T = P.war;
  if (!T) return 1;
  const g = warGroup(U), D = DOCTRINES[T.key];
  if (D.g.includes(g)) { // two fifths of what it turns out should be what the doctrine is for, or the doctrine does nothing
    let own = 0, all = 0; for (const k in me.wgp) { all += me.wgp[k]; if (D.g.includes(k)) own += me.wgp[k]; }
    return own < all * 0.4 ? 2.5 : 1.15;
  }
  return T.key === 'arms' && T.has && !T.has[g] ? 1.3 : 1;
}

// ---------- perks: bought at the HQ's perk market, up to two in each Age (GEP 2026-12-18) ----------
// "Completely remove the random opening perks and perks from each age up and instead the player can open a market menu from the
// HQ and buy up to 2 for each age." Then (GEP 2026-12-18 21:05 UTC): "Add more options, for example having a stronger mega unit
// (the one that spawns from the HQ) should have about 30 different perks": 30 perks in five tabs, four of them for the HQ's
// commanders. Every perk is on sale from the start (Airborne tradition and Sky watch from Age 2, when the first aircraft come; Royal
// academy until Age 4, while an Age is left to research); each one can be bought once and lasts the whole match. Its price is the Age 1 price times PERK_AGE_K, which rises with the Age
// about as income does (an Age-2 player earns some 2-3 times what an Age-1 player does, an Age-5 one 6-8 times), so a perk
// costs about the same share of a player's means in every Age, and the strongest ones are a bargain when bought early. Up to
// PERKS_PER_AGE more open with each Age, and nothing is lost (GEP 2026-12-21 "if the player has chosen anything in an age, he
// doesnt lose it, he can choose more on the next age"): a slot not used in its Age waits, so a player in Age 3 may hold 6 perks
// however few it bought before. Plunder costs nothing and pays its Material at once (a slot traded for Material). Each player
// buys its own perks (one base each since PR 117).
const PERKS_PER_AGE = 2, PERK_AGE_K = [0, 1, 2.5, 4, 6, 8];
// tag: the market's tab. Most effects are doctrine stats (fx, through recalc and modsFor; cls 'champ' = the HQ's champion
// commanders); the rest are read where they act (income, supply, defHp, defDmg, siege, regen, plunder, and the commander keys
// auraR/auraDmg, cmdCost, cmdDr/cmdRegen).
const PERK_TAGS = [['army', 'Army'], ['types', 'Unit types'], ['cmd', 'Commanders'], ['def', 'Defenses'], ['eco', 'Economy']];
const PERKS = {
  drill:    { tag: 'army', name: 'Iron discipline', text: '+15% health for all units', fx: { hp: 0.15 }, price: 500 },
  edge:     { tag: 'army', name: 'Honed arms', text: '+12% damage for all units', fx: { dmg: 0.12 }, price: 500 },
  volley:   { tag: 'army', name: 'Drilled volleys', text: '+12% fire rate for all units', fx: { rof: 0.12 }, price: 500 },
  muster:   { tag: 'army', name: 'Rapid muster', text: '+15% spawn speed', fx: { rate: 0.15 }, price: 500 },
  pierce:   { tag: 'army', name: 'Piercing doctrine', text: '+20% armor penetration', fx: { pen: 0.2 }, price: 350 },
  sight:    { tag: 'army', name: 'Long sight', text: '+10% weapon range (artillery: +8%; melee units: +10% damage)', fx: { range: 0.1 }, price: 400 },
  plate:    { tag: 'army', name: 'Heavy plating', text: '+15% unit armor', fx: { armor: 0.15 }, price: 350 },
  swift:    { tag: 'army', name: 'Quick march', text: '+12% movement speed for all units', fx: { speed: 0.12 }, price: 350 },
  medics:   { tag: 'army', name: 'Field medics', text: 'Units heal 1% of their health per second', regen: 0.01, price: 450 },
  mounted:  { tag: 'types', name: 'Armored tradition', text: 'Cavalry, vehicles and tanks: +25% health and damage', fx: { hp: 0.25, dmg: 0.25, cls: ['cav', 'veh', 'arm'] }, price: 400 },
  foot:     { tag: 'types', name: 'Infantry tradition', text: 'Infantry: +20% health and damage', fx: { hp: 0.2, dmg: 0.2, cls: ['inf', 'hinf'] }, price: 400 },
  wings:    { tag: 'types', name: 'Airborne tradition', text: 'Aircraft: +25% health and damage', fx: { hp: 0.25, dmg: 0.25, cls: ['air'] }, minAge: 2, price: 400 },
  spotters: { tag: 'types', name: 'Spotter network', text: 'Artillery units: +16% range and +15% damage', fx: { range: 0.16, dmg: 0.15, cls: ['arty'] }, price: 400 },
  siege:    { tag: 'types', name: 'Siege engineers', text: 'Units deal +40% damage to buildings', siege: 0.4, price: 400 },
  forge:    { tag: 'cmd', name: 'Champion\'s forge', text: 'Your HQ\'s champion (the giant fighter): +40% health and +30% damage, also the one in the field', fx: { hp: 0.4, dmg: 0.3, cls: ['champ'] }, price: 450 },
  leader:   { tag: 'cmd', name: 'Born leader', text: 'Your HQ\'s warlord: its aura reaches 30% farther and gives +10% more damage', auraR: 0.3, auraDmg: 0.1, price: 400 },
  guard:    { tag: 'cmd', name: 'Sworn bodyguard', text: 'Commanders take 20% less damage and heal 1.5% of their health per second', cmdDr: 0.2, cmdRegen: 0.015, price: 400 },
  crown:    { tag: 'cmd', name: 'Crown\'s favour', text: 'Commanders cost 25% less at the HQ', cmdCost: 0.25, price: 300 },
  masons:   { tag: 'def', name: 'Master masons', text: 'Defenses and walls: +35% health', defHp: 0.35, price: 350 },
  gunnery:  { tag: 'def', name: 'Gunnery school', text: 'Defenses: +25% damage', defDmg: 0.25, price: 350 },
  ranges:   { tag: 'def', name: 'Range tables', text: 'Defenses and the HQ: +15% range (artillery: +12%)', fx: { defRange: 0.15 }, price: 350 },
  skywatch: { tag: 'def', name: 'Sky watch', text: 'Defenses and the HQ deal +35% damage to aircraft', fx: { defAir: 0.35 }, minAge: 2, price: 300 },
  citadel:  { tag: 'def', name: 'Inner citadel', text: 'HQ: +35% health', fx: { hqHp: 0.35 }, price: 300 },
  guild:    { tag: 'def', name: 'Builders\' guild', text: 'Buildings go up 50% faster; buildings (not the HQ) repair 0.4% of their health per second', fx: { build: 0.5, repair: 0.004 }, price: 400 },
  economy:  { tag: 'eco', name: 'War economy', text: '+30% Material income', income: 0.3, price: 600 },
  reserves: { tag: 'eco', name: 'Deep reserves', text: '+40% ' + 'Manpower/Energy supply', supply: 0.4, price: 300 },
  caravans: { tag: 'eco', name: 'Trade caravans', text: '+3 Material/s in Age 1, rising to +12/s in Age 5', fx: { trade: 3 }, price: 350 },
  quarter:  { tag: 'eco', name: 'Quartermasters', text: 'Building upgrades cost 15% less', fx: { upCost: 0.15 }, price: 450 },
  academy:  { tag: 'eco', name: 'Royal academy', text: 'Every later Age costs 15% less', fx: { ageCost: 0.15 }, maxAge: 4, price: 400 },
  plunder:  { tag: 'eco', name: 'Plunder', text: 'Gain Material now: 500 in Age 1, up to 2,000 in Age 5', plunder: 500, price: 0 }
};
const PERK_KEYS = Object.keys(PERKS);
// What a perk costs this player now: its price at the player's Age, less the race's discount (Humanity: Adaptable).
function perkPrice(s, side, k) {
  const P = s.players[side], d = PERKS[k];
  return d ? Math.round(d.price * PERK_AGE_K[P.age] * ((RACES[raceOf(P)] || {}).perkK || 1)) : 0;
}
// Perks this player bought in one Age (its current one by default), in all, and how many more it may buy now: PERKS_PER_AGE
// for each Age it has reached, less every perk it bought.
function perksBought(P, age) { return (P.perkBuys && P.perkBuys[age == null ? P.age : age]) || 0; }
function perksTotal(P) { return (P.perkBuys || []).reduce((a, v) => a + (v || 0), 0); }
function perkSlots(s, side) { const P = s.players[side]; return s.mode === 'match' ? Math.max(0, PERKS_PER_AGE * P.age - perksTotal(P)) : 0; }
// Why this player cannot buy perk k now (null: it can). Material is checked last, so the reason a perk is out of reach
// stays the same while Material comes in.
function canBuyPerk(s, side, k) {
  const P = s.players[side], d = PERKS[k];
  if (!d || !Object.prototype.hasOwnProperty.call(PERKS, k)) return 'No such perk';
  if (s.mode !== 'match') return 'Perks are for matches';
  if (P.perks.includes(k)) return 'Already yours';
  if ((d.minAge || 1) > P.age) return 'From Age ' + d.minAge;
  if (d.maxAge && P.age > d.maxAge) return 'No Age left to research';
  if (!perkSlots(s, side)) return 'All ' + PERKS_PER_AGE * P.age + ' perks of Age ' + P.age + ' bought';
  if (P.mat < perkPrice(s, side, k)) return 'Not enough Material';
  return null;
}
function buyPerk(s, side, k) {
  const e = canBuyPerk(s, side, k);
  if (e) return e;
  const P = s.players[side], c = perkPrice(s, side, k);
  P.mat -= c;
  (P.perkBuys || (P.perkBuys = [0, 0, 0, 0, 0, 0]))[P.age] = perksBought(P) + 1;
  grantPerk(s, side, k);
  const hq = hqOf(s, side);
  ev(s, { k: 'perk', pl: side, side: P.side, perk: k, cost: c, x: hq ? hq.x : 0, y: hq ? hq.y : 0 }); // (for tools; the views have nothing to draw)
  return null;
}
// The perk's effects, from now on: unit bonuses through recalc, defenses and walls standing now get their extra health.
function grantPerk(s, side, k) {
  const P = s.players[side], d = PERKS[k], hs = s.units.filter(u => u.alive && u.pl === side && u.def.commander), hp0 = hs.map(c => modsFor(P, c.cls, c.arty, c.def.commander === 'champion').hp);
  P.perks.push(k);
  if (d.plunder) P.mat += d.plunder * AGE_K[P.age];
  if (d.defHp) for (const b of s.buildings) if (b.alive && b.pl === side && b.def && (b.def.cat === 'defense' || b.def.cat === 'wall')) { b.maxHp *= 1 + d.defHp / (1 + perkSum(P, 'defHp') - d.defHp); b.hp = Math.min(b.maxHp, b.hp * (1 + d.defHp)); }
  recalc(s, side);
  hs.forEach((c, i) => { // the commander and champion in the field take it at once (other units keep the health they were sent with)
    const k1 = modsFor(P, c.cls, c.arty, c.def.commander === 'champion').hp / hp0[i];
    if (k1 !== 1) { c.maxHp *= k1; c.hp *= k1; }
    fitCommander(s, c);
  });
}
function perkSum(P, key) { return (P.perks || []).reduce((a, k) => a + (PERKS[k][key] || 0), 0); }

// ---------- fixed-wing flight: planes never stop; they steer with a limited turn rate ----------
// Gun fighters end up circling their target, bombers dive on it, release, pull up and come round again.
function flyPlane(s, u, t, dt) {
  const bomber = u.weapons[0] && u.weapons[0].proj === 'bomb';
  const home = homebound(u) || dry(u), past = home && !u.recall && s.t < u.passT; // past: its last bomb is still falling
  if (bomber && !past) runSpeed(u, dt, home);
  const sp = u.spd * (u.vk || 1) * (u.wS || 1); // wS: a war doctrine
  let tx, ty;
  if (past) { tx = u.x + dcos(u.head) * 60; ty = u.y + dsin(u.head) * 60; } // straight on, clear of the blasts, before it turns for home
  else if (home && (u.def.sortie || u.recall || dry(u))) { // out of bombs or fuel, or sent home by an EMP: fly back to the airfield, circle it while rearming, then go out again
    const hx = homeXOf(u), hy = homeYOf(s, u);
    if (u.rearmAt == null && hyp(hx - u.x, hy - u.y) < 70) { u.rearmAt = s.t + REARM * (u.wA || 1); ev(s, { k: 'rearm', id: u.id, x: u.x, y: u.y }); }
    if (u.rearmAt != null && s.t >= u.rearmAt) rearmed(s, u);
    tx = hx + dcos(s.t * 0.8 + u.id) * 60; ty = hy + dsin(s.t * 0.8 + u.id) * 60;
  } else if (home) { tx = u.side === 0 ? 0 : W; ty = homeMid(s, u); if ((u.side === 0 && u.x < 40) || (u.side === 1 && u.x > W - 40)) { u.alive = false; u.gone = true; return; } }
  else if (u.run && u.runAt && !u.runI && comeRound(s, u, sp / turnRate(u, bomber))) { tx = u.x + (u.x < W / 2 ? 200 : -200); ty = u.y; }
  else if (u.run) { const q = runPoint(u); tx = q.x; ty = q.y; } // on its bomb run: down the line of its marks
  else if (t && t.alive) {
    // Attack runs (GEP round 13): a plane that overshoots a target inside its turning circle no longer orbits it.
    // It extends straight away until it has room to turn round and line its nose up, then comes back in.
    const d = hyp(t.x - u.x, t.y - u.y), R = sp / turnRate(u, bomber), off = Math.abs(angDiff(datan2(t.y - u.y, t.x - u.x), u.head || 0));
    if (u.ext && (d >= u.ext || !u.extT || s.t > u.extT)) u.ext = 0;
    if (!u.ext && d < 2.2 * R + 10 && off > 1.1) { u.ext = Math.max(4 * R, 70); u.extT = s.t + 3; }
    if (u.ext) { const k = 220 / (d || 1); tx = u.x + (u.x - t.x) * k; ty = Math.max(TOP + 20, Math.min(s.map && s.map.sea ? Math.max(BOT - 20, s.map.H - 80) : BOT - 20, u.y + (u.y - t.y) * k)); }
    else { tx = t.x; ty = t.y; }
  }
  else if (u.carrier != null) { const a = s.t * 0.7 + u.id * 1.3; tx = u.cx + dcos(a) * WING_CIRCLE; ty = u.cy + dsin(a) * WING_CIRCLE; } // over its carrier until something comes within reach (carrierTick)
  else if (u.def.patrol) {
    const line = u.side === 0 ? W - BASE_W - 260 : BASE_W + 260;
    if ((u.side === 0 && u.x >= line - 80) || (u.side === 1 && u.x <= line + 80)) { tx = line + dcos(s.t * 0.5 + u.id) * 90; ty = watchRow(s, u) + dsin(s.t * 0.5 + u.id) * 130; }
    else { tx = line; ty = watchRow(s, u); }
  } else { const g = goalHQ(s, u); tx = g ? g.x : u.side === 0 ? W : 0; ty = g ? g.y : MID; }
  if (u.head == null) u.head = u.side === 0 ? 0 : Math.PI;
  const want = datan2(ty - u.y, tx - u.x);
  const dh = angDiff(want, u.head);
  const turn = turnRate(u, bomber) * dt;
  u.head += Math.max(-turn, Math.min(turn, dh));
  const out = u.run || past ? 150 : 0; // a bomb run across the edge of the map goes on past it, and it comes back in from there
  u.x = Math.max(Math.min(u.x, -out), Math.min(Math.max(u.x, W + out), u.x + dcos(u.head) * sp * dt));
  u.y = Math.max(TOP - 60, Math.min(s.map && s.map.sea ? Math.max(BOT + 60, s.map.H - 12) : BOT + 60, u.y + dsin(u.head) * sp * dt)); // (out over the sea too: ships and carriers)
  u.face = dcos(u.head) >= 0 ? 1 : -1;
  u.moving = true;
  // altitude: cruise high; a bomber lined up on its target dives toward it and pulls up after the pass
  const cruise = ALT * (bomber ? 1.5 : 1.15);
  let want_alt = cruise;
  if (bomber && !u.weapons[0].level && t && t.alive && t.point && !home) want_alt = ALT * 0.45; // laying its stick: low and level
  else if (bomber && !u.weapons[0].level && t && t.alive && !home) { const d = hyp(t.x - u.x, t.y - u.y); if (dcos(want - u.head) > 0.85) want_alt = ALT * (0.25 + 0.75 * Math.max(0, Math.min(1, (d - 25) / 170))); }
  const fried = u.friedT > s.t; // an EMP just knocked its systems out: it sinks for a moment, then climbs away home
  if (fried) want_alt = ALT * 0.35;
  if (u.alt == null) u.alt = cruise;
  u.alt += Math.max((fried ? -28 : -70) * dt, Math.min(35 * dt, want_alt - u.alt));
}
// The row a side's fighters and gun skiffs keep their patrol in: the middle of the map; over the three valleys, the one each is sent to.
function watchRow(s, u) { const g = BASES > 2 ? goalHQ(s, u) : null; return g ? g.y : MID; }
// Where an aircraft's airfield is: the building it took off from (tests and sandbox units without one use their own side's base).
function homeXOf(u) { return u.homeX != null ? u.homeX : (u.side === 0 ? BASE_W : W - BASE_W); }
function homeYOf(s, u) { return u.homeY != null ? u.homeY : homeMid(s, u); } // the island map: its own base's middle line, not the map's
// Back in the fight from the airfield: a full load of bombs, and a strategic bomber flies its wing's order again.
function rearmed(s, u) {
  if (renewPlane(s, u)) return;
  u.rearmAt = null; u.recall = false; u.run = u.runAt = null; u.runI = 0;
  if (u.ws[0]) u.ws[0].cd = Math.min(u.ws[0].cd, 0);
  const full = u.def.sortie || u.def.ammo;
  if (full) u.ammo = full;
  if (u.def.fuel) u.fuel = u.def.fuel;
  if (u.def.raid) { const b = s.buildings.find(o => o.alive && o.id === u.wing); if (b) armBomber(s, u, b); }
}
// GEP 2026-12-28: "when a fighter, bomber or heli returns to their base, it upgrades to the current level if it's from a previous age".
// Its building (u.yard) has been refitted to a newer Age since it took off: the aircraft that building sends out now takes its place,
// with the same share of its health, free of charge, in the building's loadout if it had one itself. A carrier's aircraft are their
// carrier's, which keeps its Age.
function renewPlane(s, u) {
  if (u.yard == null || u.carrier != null) return false;
  const b = s.buildings.find(o => o.alive && o.id === u.yard), U = b && UNITS[b.def.unit];
  if (!U || !U.fly || !(U.age > u.age)) return false;
  const n = spawnUnit(s, u.pl, b.def.unit, u.x, u.y, b.level, u.def.kit ? b.kit || 0 : 0);
  n.hp = n.maxHp * u.hp / u.maxHp;
  for (const k of ['yard', 'k', 'homeX', 'homeY', 'goal', 'head', 'alt', 'hx', 'hy', 'face']) if (u[k] !== undefined) n[k] = u[k];
  u.alive = false; u.gone = true;
  ev(s, { k: 'renew', id: u.id, nid: n.id, x: u.x, y: u.y });
  return true;
}
// A helicopter (or gunship) sent home by an EMP flies straight back to its pad, hovers there while it rearms, then goes out again.
// It drops when the pulse hits and climbs back to its height on the way. So does an airship that has dropped its bombs (GEP
// 2026-12-23): it ties up at its shed, a few of them side by side. And so do a gun skiff and a helicopter out of fuel.
function heliHome(s, u, dt) {
  const ship = u.def.sortie ? 1 : 0, row = ship || u.def.fuel ? 1 : 0, hx = homeXOf(u) + row * (u.id % 3 - 1) * 24, hy = homeYOf(s, u) + row * ((u.id >> 2) % 3 - 1) * 30;
  if (ship && !u.recall && s.t < u.passT) { u.moving = true; u.x += u.runX * u.spd * u.vk * dt; u.y += u.runY * u.spd * u.vk * dt; return; } // (its last bomb is still falling: straight on, clear of the blast)
  const dx = hx - u.x, dy = hy - u.y, d = hyp(dx, dy);
  if (u.rearmAt == null && d < 12) { u.rearmAt = s.t + REARM * (u.wA || 1); ev(s, { k: 'rearm', id: u.id, x: u.x, y: u.y }); }
  if (u.rearmAt != null && s.t >= u.rearmAt) rearmed(s, u);
  if (ship) runSpeed(u, dt, true);
  u.moving = d > 1;
  if (u.moving) { const sp = Math.min(d, u.spd * (ship ? u.vk : 1) * dt); u.x += dx / d * sp; u.y += dy / d * sp; u.hx = dx / d; u.hy = dy / d; if (Math.abs(dx) > 1) u.face = dx > 0 ? 1 : -1; }
  const fried = u.friedT > s.t, want = fried ? ALT * 0.5 : ALT * 1.15;
  u.alt = (u.alt != null ? u.alt : ALT * 1.15) + Math.max((fried ? -18 : -40) * dt, Math.min(10 * dt, want - u.alt));
}
function angDiff(a, b) { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }
// Turn rate (rad/s). Faster planes turn harder so their circles stay inside the lane (round 11);
// GEP round 13: every aircraft turns about twice as hard, air-superiority fighters three times.
function turnRate(u, bomber) {
  const sp = u.spd, base = Math.max(bomber ? 0.9 : 1.4, sp / (bomber ? 85 : 75));
  return base * (u.def.patrol ? 3 : 2);
}
function planeCanFire(u, t, w) {
  if (u.ammo != null && u.ammo <= 0) return false;
  const a = datan2(t.y - u.y, t.x - u.x);
  let d = a - (u.head || 0); while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
  if (w.proj === 'bomb') return Math.abs(d) < 0.6; // (a stick is laid along the line it already flies: layStick)
  return Math.abs(d) < (w.proj === 'bullet' ? 0.5 : 1.0); // guns fire along the nose; missiles and lances have a wider seeker cone
}
function wallBetween(walls, u, t) { // walls: the enemy's standing walls, in s.buildings' order (listed once a step: foes.walls)
  const dir = u.side === 0 ? 1 : -1;
  let best = null;
  for (const w of walls) {
    if (dir * (w.x - u.x) <= 0 || dir * (t.x - w.x) <= 0 || !w.alive) continue;
    if (Math.abs(w.y - u.y) > 23) continue;
    if (!best || Math.abs(w.y - u.y) < Math.abs(best.y - u.y)) best = w;
  }
  return best;
}
// The spot just behind the most advanced friendly ground unit (null: nobody ahead, so march normally).
function warlordSpot(s, u) {
  const dir = u.side === 0 ? 1 : -1;
  let front = null;
  for (const o of s.units) if (o.alive && o.side === u.side && !o.fly && o !== u && (front == null || dir * (o.x - front) > 0)) front = o.x;
  return front == null ? null : front - dir * 55;
}

// ---------- HQ: the unit shop and hero upgrades (GEP round 11; unit shop, training and upgrades 2026-12-21) ----------
// What a player's HQ offers in its Age: Humanity's HQ_OFFER, or the race's own recruit and commanders (races.js HQ).
function offerOf(s, side) { const P = s.players[side], r = raceOf(P); return (r !== 'human' && RC && RC.HQ[r] && RC.HQ[r][P.age]) || HQ_OFFER[P.age]; }
// The Age's ground anti-air escort of the player's race (Humanity's where the race has none), from Age 2: no aircraft before then.
const AA_KEY = {}; // race + Age -> unit key (rule tables only, never battle state)
function aaOf(s, side) {
  const P = s.players[side], r = raceOf(P), id = r + P.age;
  if (!(id in AA_KEY)) { const f = rr => Object.keys(UNITS).find(k => UNITS[k].escort && !UNITS[k].sea && UNITS[k].age === P.age && (UNITS[k].race || 'human') === rr); AA_KEY[id] = f(r) || f('human') || null; }
  return AA_KEY[id];
}
// The unit shop's instant buys: the Age's recruit ('inf', the default) and its anti-air escort ('aa'), both at the recruit markup.
function shopKey(s, side, kind) { return kind === 'aa' ? aaOf(s, side) : offerOf(s, side).inf; }
function musterCost(s, side, kind) { const P = s.players[side], R = RACES[raceOf(P)], k = shopKey(s, side, kind); return k ? Math.round(UNITS[k].cost * ((R && R.musterK) || MUSTER_K) / 5) * 5 : 0; }
function hqSpawnPos(s, side, k) { const hq = hqOf(s, side); return hq ? { x: hq.x + (hq.side ? -48 : 48), y: hq.y + ((k % 5) - 2) * 16 + s.rand() * 6 - 3 } : null; } // side: the player
function muster(s, side, n, kind) {
  const P = s.players[side], key = shopKey(s, side, kind), c = musterCost(s, side, kind);
  if (!key) return kind === 'aa' ? 'Anti-air guns come with Age 2' : 'Nothing to recruit';
  n = n || 1;
  let made = 0;
  for (let k = 0; k < n; k++) {
    if (P.mat < c) return made ? null : 'Not enough Material';
    if (armyOf(s, side, curSeat(P)) >= unitCap(s, side, curSeat(P))) return made ? null : 'Army is at the unit limit';
    const p = hqSpawnPos(s, side, k); if (!p) return 'No HQ';
    P.mat -= c; spawnUnit(s, side, key, p.x, p.y, 1); made++;
  }
  return null;
}
// The player's commander ('aura') or champion ('champion') in the field; no kind: either one.
function heroOf(s, side, kind) { return s.units.find(u => u.alive && u.pl === side && u.def.commander && (!kind || u.def.commander === kind)) || null; }
function commanderOf(s, side) { return heroOf(s, side); } // (any hero of this player)
// The Age's commander and champion at this player's HQ: { aura: key, champion: key }.
function heroOffer(s, side) { const r = {}; for (const k of offerOf(s, side).cmd) r[UNITS[k].commander] = k; return r; }
function heroTime(key) { const d = UNITS[key]; return (HERO_TIME[d.commander] || HERO_TIME.champion)[d.age] || 30; }
function heroTraining(s, side, kind) { const P = s.players[side]; return (P.train && P.train[kind]) || null; } // { key, left, T, cost, k }
// What a commander costs this player: its price, less Crown's favour.
function commanderCost(s, side, key) { const P = s.players[side]; return Math.round(UNITS[key].cost * (1 - (s.mode === 'match' && P ? perkSum(P, 'cmdCost') : 0)) * (1 - (warHero(s, side).heroCost || 0)) / 10) * 10; }
// Everything a player's upgrades of one hero kind add up to: { fx: own stats, aura: aura stats, and each talent's value }.
// Worked out once per purchase (a cache beside the battle, never part of it: a restored battle works it out again).
const HFX = new WeakMap(), HERO_TALENTS = ['rally', 'calm', 'dread', 'last', 'exalt', 'siege', 'thorns', 'leech', 'bulwark', 'stand', 'unstop', 'wide', 'undying', 'terror'];
const NO_HERO_FX = { fx: {}, aura: {} };
function heroRanks(P, k) { return (P.heroUp && P.heroUp[k]) || 0; }
function heroFx(P, kind) {
  if (!P || !P.heroUp) return NO_HERO_FX;
  let H = HFX.get(P);
  if (!H || H.v !== P.heroUpN) { H = { v: P.heroUpN }; HFX.set(P, H); }
  if (H[kind]) return H[kind];
  const o = { fx: {}, aura: {} };
  for (const k of HERO_UP_KEYS) {
    const d = HERO_UPS[k], n = heroRanks(P, k);
    if (d.hero !== kind || !n) continue;
    if (d.fx) for (const x in d.fx) o.fx[x] = (o.fx[x] || 0) + d.fx[x] * n;
    if (d.aura) for (const x in d.aura) o.aura[x] = (o.aura[x] || 0) + d.aura[x] * n;
    for (const x of HERO_TALENTS) if (d[x] != null) o[x] = d[x];
  }
  return (H[kind] = o);
}
// A hero's perks and upgrades beyond the stats spawnUnit gave it: its upgrades multiply what perks and doctrines give it (health,
// armor as toughness, range, speed, fire rate; damage and penetration in attOf), Sworn bodyguard makes it take less damage, Born
// leader and the aura upgrades make a commander's aura its own (u.auraFx), and the talents go on the unit where they act. Run
// when it is called, and again on the one in the field when a perk or an upgrade is bought (health rises in proportion).
function fitCommander(s, u) {
  const P = s.players[u.pl], d = u.def, kind = d.commander, H = heroFx(P, kind), x = H.fx, a = d.aura;
  const m = modsFor(P, u.cls, u.arty, kind === 'champion');
  const hk = 1 + (x.hp || 0), h0 = u.hxHp || 1;
  if (hk !== h0) { u.maxHp *= hk / h0; u.hp *= hk / h0; u.hxHp = hk; }
  u.tough = toughOf(m.armor + (x.armor || 0)) * (1 - perkSum(P, 'cmdDr'));
  u.rangeMult = m.range * (1 + (x.range || 0)); u.spd = d.speed * m.speed * (1 + (x.speed || 0)); u.rof = m.rof * (1 + (x.rof || 0));
  u.hx = x.dmg || x.pen ? { dmg: x.dmg || 0, pen: x.pen || 0 } : null;
  if (a) { // the commander's aura, made its own by Born leader and the aura upgrades (Exalted presence: every effect 25% stronger)
    const ha = H.aura, ex = 1 + (H.exalt || 0);
    u.auraFx = { r: a.r * (1 + perkSum(P, 'auraR') + (ha.r || 0)), dmg: (a.dmg + perkSum(P, 'auraDmg') + (ha.dmg || 0)) * ex, dr: Math.min(0.5, (a.dr + (ha.dr || 0)) * ex),
      regen: (a.regen + (ha.regen || 0)) * ex, rof: (ha.rof || 0) * ex, spd: (ha.spd || 0) * ex, pen: (ha.pen || 0) * ex, rally: (H.rally || 0) * ex, calm: H.calm || 0, last: H.last || 0 };
  } else u.auraFx = H.bulwark ? { r: H.bulwark.r, dmg: 0, dr: H.bulwark.dr, regen: 0 } : null; // a champion's Bulwark: a small aura of its own
  u.terror = H.terror || (a && H.dread ? { r: u.auraFx.r, k: H.dread } : null); // enemies near it deal less damage (updateAuras)
  u.siegeK = H.siege || 0; u.thorns = H.thorns || 0; u.leech = H.leech || 0; u.stand = H.stand || 0; u.unstop = !!H.unstop;
  if (H.undying && !u.undone) u.undying = H.undying;
  // Wide arc: its own copies of the weapons with splash and cleave reaching further
  u.weapons = H.wide ? d.weapons.map(w => w.splash || w.cleave ? Object.assign({}, w, w.splash ? { splash: w.splash * (1 + H.wide) } : null, w.cleave ? { cleave: w.cleave * (1 + H.wide) } : null) : w) : d.weapons;
}
function canCommand(s, side, key) {
  const P = s.players[side], d = UNITS[key];
  if (!d || !d.commander || !offerOf(s, side).cmd.includes(key)) return 'Not on offer this Age';
  if (heroOf(s, side, d.commander)) return `Your ${HERO_NAME[d.commander].toLowerCase()} is still in the field`;
  if (heroTraining(s, side, d.commander)) return 'Already training at the HQ';
  if (!hqOf(s, side)) return 'No HQ';
  if (P.mat < commanderCost(s, side, key)) return 'Not enough Material';
  return null;
}
// Paid now; it trains at the HQ for heroTime(key) seconds and then takes the field (heroTick). Training goes on through an
// Age-up (the hero stays of the Age it was bought in). k: whose wallet paid, for a refund on a team.
function callCommander(s, side, key) {
  const err = canCommand(s, side, key);
  if (err) return err;
  const P = s.players[side], d = UNITS[key], c = commanderCost(s, side, key), T = heroTime(key);
  P.mat -= c;
  (P.train || (P.train = {}))[d.commander] = { key, left: T, T, cost: c, k: P.cur != null ? P.cur : 0 };
  return null;
}
// Calls off a hero in training: its full price goes back to whoever paid it.
function cancelHero(s, side, kind) {
  const P = s.players[side], tr = HERO_KINDS.includes(kind) ? heroTraining(s, side, kind) : null; // (an order from the network can name anything)
  if (!tr) return 'Nothing is training';
  P.train[kind] = null;
  if (P.purse && tr.k !== P.cur && P.purse[tr.k] != null) P.purse[tr.k] += tr.cost; else P.mat += tr.cost;
  return null;
}
// Every step: heroes trained at each HQ take the field beside it (an HQ that fell takes its training with it).
function heroTick(s, P, dt) {
  if (!P.train) return;
  for (const kind of HERO_KINDS) {
    const tr = P.train[kind];
    if (!tr || (tr.left -= dt * (1 + (warHero(s, P.id).heroRate || 0))) > 0) continue; // heroRate: the command doctrine
    P.train[kind] = null;
    const p = hqSpawnPos(s, P.id, 2);
    if (!p) continue;
    const u = asCmd(s, P.id, tr.k, () => spawnUnit(s, P.id, tr.key, p.x, p.y, 1)); // (a team: the seat that paid commands it)
    alert(s, u.side, `${u.def.name} takes the field`, `Enemy ${HERO_NAME[kind].toLowerCase()}: ${u.def.name}`, u.pl, `Your ally's ${u.def.name} takes the field`);
  }
}
// ----- hero upgrades: ranks open one per Age, talents in their Age; the price of a rank is fixed by the Age it opens in
const heroMax = d => d.ranks || 1;
function heroRankAge(d, r) { return d.ranks ? r + (d.from || 1) - 1 : d.minAge || 1; } // the Age rank r (1-based) opens in
function heroUpPrice(s, side, k) {
  const P = s.players[side], d = HERO_UPS[k];
  if (!d) return 0;
  return Math.round(d.price * HERO_RANK_K[Math.min(MAX_AGE, heroRankAge(d, Math.min(heroMax(d), heroRanks(P, k) + 1)))] / 5) * 5;
}
// Why this player cannot buy upgrade k now (null: it can). Material is checked last, as with perks.
function canHeroUp(s, side, k) {
  const P = s.players[side], d = HERO_UPS[k];
  if (!d || !Object.prototype.hasOwnProperty.call(HERO_UPS, k)) return 'No such upgrade';
  if (s.mode !== 'match') return 'Hero upgrades are for matches';
  const r = heroRanks(P, k);
  if (r >= heroMax(d)) return d.ranks ? 'Every rank bought' : 'Already yours';
  const at = heroRankAge(d, r + 1);
  if (at > P.age) return d.ranks ? `Rank ${r + 1} opens in Age ${at}` : `From Age ${at}`;
  if (P.mat < heroUpPrice(s, side, k)) return 'Not enough Material';
  return null;
}
function buyHeroUp(s, side, k) {
  const e = canHeroUp(s, side, k);
  if (e) return e;
  const P = s.players[side], d = HERO_UPS[k], c = heroUpPrice(s, side, k);
  P.mat -= c;
  (P.heroUp || (P.heroUp = {}))[k] = heroRanks(P, k) + 1;
  P.heroUpN = (P.heroUpN || 0) + 1; // (the heroFx cache key)
  for (const u of s.units) if (u.alive && u.pl === side && u.def.commander === d.hero) fitCommander(s, u); // the one in the field at once
  const hq = hqOf(s, side);
  ev(s, { k: 'heroUp', pl: side, side: P.side, up: k, rank: P.heroUp[k], cost: c, x: hq ? hq.x : 0, y: hq ? hq.y : 0 }); // (for tools)
  return null;
}
// Warlord auras (and a champion's Bulwark): refreshed with vision (4 times a second) on every friendly unit in range. A unit
// carries one aura: a weaker one does not push out a stronger one it still has. Dread banner and Terror: enemies near the hero
// deal less damage. Rallying horn: once every 20 s, when someone in the aura has been hurt in the last 3 s, everyone in it heals.
const auraPow = a => a.dmg + a.dr + (a.rof || 0) + (a.pen || 0) + (a.regen || 0) * 10;
function updateAuras(s) {
  for (const c of s.units) {
    const a = c.alive && (c.auraFx || c.def.aura); // Born leader, aura upgrades: the commander's own aura
    if (!a) continue;
    const pw = auraPow(a);
    let rally = a.rally > 0 && !(c.rallyT > s.t), hurtN = false;
    for (const u of s.units) {
      if (!u.alive || u.side !== c.side || Math.abs(u.x - c.x) >= a.r || hyp(u.x - c.x, u.y - c.y) >= a.r) continue;
      if (u.aura !== a && u.auraT > s.t && auraPow(u.aura) > pw) continue;
      u.aura = a; u.auraT = s.t + 0.4;
      if (rally && u.hurtT > s.t - 3) hurtN = true;
    }
    if (rally && hurtN) {
      c.rallyT = s.t + 20;
      for (const u of s.units) if (u.alive && u.side === c.side && u.aura === a && u.auraT > s.t && u.hp < u.maxHp) u.hp = Math.min(u.maxHp, u.hp + u.maxHp * a.rally);
      text(s, c.x, c.y - 30, 'RALLY!', '#ffd35c', 1.2, 12);
      ev(s, { k: 'rally', id: c.id, x: c.x, y: c.y, r: a.r, side: c.side });
    }
  }
  for (const c of s.units) {
    const T = c.alive && c.terror;
    if (!T) continue;
    for (const e of s.units) if (e.alive && e.side !== c.side && Math.abs(e.x - c.x) < T.r && hyp(e.x - c.x, e.y - c.y) < T.r && !(e.dreadT > s.t && e.dread >= T.k)) { e.dread = T.k; e.dreadT = s.t + 0.4; }
  }
  updateSpecialists(s);
}
// Last orders: a fallen commander's aura stays on everyone near it at double strength for a while (damage taken: at most 60% off).
function lastOrders(s, c) {
  const a = c.auraFx, L = { r: a.r, dmg: a.dmg * 2, dr: Math.min(0.6, a.dr * 2), regen: a.regen * 2, rof: a.rof * 2, spd: a.spd * 2, pen: a.pen * 2 };
  for (const u of s.units) if (u.alive && u !== c && u.side === c.side && Math.abs(u.x - c.x) < a.r && hyp(u.x - c.x, u.y - c.y) < a.r) { u.aura = L; u.auraT = s.t + a.last; }
  text(s, c.x, c.y - 30, 'LAST ORDERS', '#ffd35c', 1.6, 12);
}
// Bloodthirst: a hero heals by a share of the damage it deals (att.hero: the hero that fired).
function heroLeech(att, dealt) { const h = att && att.hero; if (h && h.alive && h.leech && h.hp < h.maxHp && dealt > 0) h.hp = Math.min(h.maxHp, h.hp + dealt * h.leech); }

// ---------- specialists (GEP 2026-12-15): healers, banner bearers and battle mages ----------
// Their buildings send one unit per cycle at every level; an upgrade makes the abilities of the building's units stronger,
// also of those already in the field. Healer and banner buildings keep only a few of their own alive (def.keep).
const LIVING = { inf: 1, hinf: 1, cav: 1 }; // what heals and revives can mend: soldiers and riders, not machines
const livingOf = o => !!(LIVING[o.cls] || (o.def && o.def.living)); // heals also mend a living giant (the Orc Ironmaw); revives never raise one
const SPELL_LV = 0.1; // spell damage per building level, on top of the usual +6% per level
// A specialist unit's abilities at building level L (the unit def holds level 1).
function specOf(d, L) {
  const a = d.abil || {}, l = (L || 1) - 1, k = 1 + 0.1 * l, o = { spell: 1 + SPELL_LV * l, jumps: (l >= 3 ? 1 : 0) + (l >= 7 ? 1 : 0), stun: 0.2 * l, empR: 1 + 0.02 * l };
  if (a.heal) o.heal = { amt: a.heal.amt * k, cd: a.heal.cd, range: a.heal.range, n: a.heal.n + ((l / 3) | 0) };
  if (a.mass) o.mass = { amt: a.mass.amt * k, cd: a.mass.cd, r: a.mass.r * (1 + 0.03 * l), range: a.mass.range };
  if (a.guard) o.guard = { amt: a.guard.amt * k, dur: a.guard.dur, cd: a.guard.cd, n: a.guard.n + ((l / 4) | 0), range: a.guard.range };
  if (a.revive) o.revive = { cd: Math.max(11, a.revive.cd - l), range: a.revive.range, win: a.revive.win, hp: Math.min(0.8, a.revive.hp + 0.03 * l) };
  if (a.buff) o.buff = { r: a.buff.r * (1 + 0.02 * l), rof: (a.buff.rof || 0) * k, dmg: (a.buff.dmg || 0) * k, rng: (a.buff.rng || 0) * k, dr: (a.buff.dr || 0) * k };
  if (a.ward) o.ward = { amt: a.ward.amt * k, dur: a.ward.dur, cd: a.ward.cd, r: a.ward.r * (1 + 0.02 * l) };
  return o;
}
function keepMax(s, b) { return b.def.keep + (b.def.special ? warHero(s, b.pl).keep || 0 : 0); } // how many at most (a war doctrine adds one)
function keptOf(s, b) { let n = 0; for (const u of s.units) if (u.alive && u.from === b.id && u.key === b.def.unit) n++; return n; }
// Fire rate with a drummer's beat on top of doctrines and perks.
function rofOf(u, s) { return (u.rof || 1) * (u.bf ? 1 + u.bf.rof : 1) * (u.homeRof || 1) * (s && u.auraT > s.t && u.aura.rof ? 1 + u.aura.rof : 1) * (u.stand && u.hp < u.maxHp * u.stand ? 1.3 : 1) * (u.wF || 1) * (s && u.supT > s.t ? 1 - u.supK : 1); } // wF: a war doctrine; supK: pinned under an enemy's; homeRof: Elves fighting for their home; s: the battle (a commander's aura counts; without it, only the rest)
// Four times a second: building levels reach the units in the field, banner bonuses are handed out (each unit takes the best
// per stat; a stunned bearer gives none), and the line each side's healers, bearers and anti-air escorts follow is found.
function updateSpecialists(s) {
  let sup = false;
  for (const u of s.units) {
    if (u.bf) u.bf = null;
    if (!u.alive) continue;
    if (u.def.support || u.def.escort) sup = true; // anti-air escorts follow the line too
    if (u.from != null) { const b = s.buildings.find(x => x.id === u.from); if (b && b.alive) u.blv = b.level + (warHero(s, u.pl).ret || 0); } // ret: the command doctrine's retinue
  }
  for (const c of s.units) {
    if (!c.alive || c.def.support !== 'aura' || c.stunT > s.t) continue;
    const b = specOf(c.def, c.blv).buff;
    for (const u of s.units) {
      if (!u.alive || u.side !== c.side || Math.abs(u.x - c.x) > b.r || hyp(u.x - c.x, u.y - c.y) > b.r) continue;
      const f = u.bf || (u.bf = { rof: 0, dmg: 0, rng: 0, dr: 0 });
      if (b.rof > f.rof) f.rof = b.rof;
      if (b.dmg > f.dmg) f.dmg = b.dmg;
      const rng = u.arty ? b.rng * ARTY_RANGE_K : b.rng;
      if (rng > f.rng) f.rng = rng;
      if (b.dr > f.dr) f.dr = b.dr;
    }
  }
  // support ships spur the gunners of the ships around them (the sea, above): the best of each stat, as banners
  for (const c of s.units) {
    if (!c.alive || !c.def.fleet || !c.def.fleet.buff || c.stunT > s.t) continue;
    const b = c.def.fleet.buff, k = (1 + 0.1 * ((c.blv || 1) - 1)) * fleetK(s, c);
    for (const u of s.units) {
      if (!u.alive || !u.sea || u.side !== c.side || Math.abs(u.x - c.x) > b.r || hyp(u.x - c.x, u.y - c.y) > b.r) continue;
      const f = u.bf || (u.bf = { rof: 0, dmg: 0, rng: 0, dr: 0 });
      f.rof = Math.max(f.rof, (b.rof || 0) * k); f.dmg = Math.max(f.dmg, (b.dmg || 0) * k); f.rng = Math.max(f.rng, (b.rng || 0) * k * (u.arty ? ARTY_RANGE_K : 1)); f.dr = Math.max(f.dr, (b.dr || 0) * k);
    }
  }
  // several bases a side: a line in each band of the map (on the island each bank of the channel), so healers and bearers keep with the part of the army they are in
  if (sup || s.front) s.front = !sup ? null : s.players.length > 2 ? [0, 1].map(side => Array.from({ length: BASES }, (_, k) => lineOf(s, side, k))) : [lineOf(s, 0), lineOf(s, 1)];
}
// Where a side's line stands: its leading combat units on the march (a quarter of them are further ahead, so one runaway rider
// does not drag the healers along), and the middle of that line across the lane.
function lineOf(s, side, bank) {
  const dir = side === 0 ? 1 : -1, xs = [], fighter = u => u.alive && u.side === side && !u.fly && !u.sea && !u.hold && !u.def.support && !u.def.escort && !u.def.scout && u.weapons.length && (bank == null || bankOf(u.y) === bank);
  for (const u of s.units) if (fighter(u)) xs.push(u.x);
  if (!xs.length) return null;
  xs.sort((a, b) => dir * (b - a));
  const fx = xs[Math.min(xs.length - 1, (xs.length / 4) | 0)], ys = [];
  let sy = 0;
  for (const u of s.units) if (fighter(u) && Math.abs(u.x - fx) < 150) { sy += u.y; ys.push(u.y); }
  ys.sort((a, b) => a - b);
  // q: the line's spread across the lane (its 1/6, 1/2 and 5/6 points), so banner bearers can split it between them
  const q = ys.length ? [1, 3, 5].map(k => ys[Math.min(ys.length - 1, (ys.length * k / 6) | 0)]) : [MID, MID, MID];
  return { x: fx, y: ys.length ? sy / ys.length : MID, q };
}
// Where a healer or banner bearer walks: a little behind its line (healers: within reach of the most wounded soldier near the
// front), spread across the lane. With no line on the march it waits behind its own wall.
// Every healer and bearer looks over its own side each step, so each side's bearers and the soldiers a healer can mend are
// listed once per unit list (s.units only grows within a step and is replaced when the dead are cleared out), in s.units
// order: the same picks, ties included, as a scan of every unit. Kept outside the game state (snapshots stay plain data).
const SUPP = new WeakMap();
function suppLists(s) {
  const us = s.units; let c = SUPP.get(us);
  if (c && c.n === us.length) return c;
  c = { n: us.length, aura: [[], []], mend: [[], []], esc: [[], []] };
  for (const o of us) { if (o.def.support === 'aura') c.aura[o.side].push(o); else if (o.def.escort) c.esc[o.side].push(o); else if (!o.def.support && livingOf(o)) c.mend[o.side].push(o); }
  SUPP.set(us, c); return c;
}
// the line a healer, bearer or escort goes by: the one in its own band of the map, else the nearest there is
function frontFor(s, u) {
  const fs = s.front && s.front[u.side]; if (!Array.isArray(fs)) return fs;
  const b = bankOf(u.y); for (let d = 0; d < fs.length; d++) { const f = fs[b - d] || fs[b + d]; if (f) return f; }
  return null;
}
function supportSpot(s, u) {
  const dir = u.side === 0 ? 1 : -1, f = frontFor(s, u);
  if (!f) return { x: u.side === 0 ? WALL_X - 34 : W - WALL_X + 34, y: u.y };
  const back = f.x - dir * (u.def.support === 'heal' ? 70 : 50);
  let x = back, y = f.y + ((u.id % 3) - 1) * 45;
  if (u.def.support === 'aura') { // bearers split the line between them: one in the middle, two at its thirds, more fill in
    let i = 0, k = 0;
    for (const o of suppLists(s).aura[u.side]) if (o.alive && !o.hold) { k++; if (o.id < u.id) i++; }
    y = k <= 1 ? f.q[1] : k === 2 ? (f.q[0] + f.q[1]) / 2 + i * (f.q[2] - f.q[0]) / 2 : f.q[i % 3];
  }
  if (u.def.support === 'heal') {
    let best = null, bv = 0.1;
    for (const o of suppLists(s).mend[u.side]) {
      const v = 1 - o.hp / o.maxHp; // (first: most are unhurt, or no worse off than the best so far)
      if (v > bv && o.alive && !o.fly && !o.hold && !(dir * (o.x - f.x) < -260)) { bv = v; best = o; }
    }
    if (best) { const reach = specOf(u.def, u.blv).heal.range * 0.7, d = hyp(u.x - best.x, u.y - best.y); if (d > reach) { x = best.x + (u.x - best.x) * reach / d; y = best.y + (u.y - best.y) * reach / d; } else { x = u.x; y = u.y; } }
  }
  if (dir * (x - back) > 0) x = back; // never ahead of the line
  return { x, y: Math.max(TOP + 8, Math.min(BOT - 8, y)) };
}
// ---------- anti-air escorts (GEP 2026-12-18) ----------
// "A ground anti-air unit that will try to avoid the front line, but will stay close enough to protect it from air attacks."
// An escort keeps behind its side's line (lineOf, the line healers and banner bearers follow): far enough back that the enemy's
// front-line guns do not reach it, close enough that its own guns cover the sky over the line. It never fights on the ground,
// and its guns fire on the move. Where it stands:
//  - its post: ESC.back of its longest anti-air reach behind the line (at least ESC.min, at most ESC.max), the escorts of a side
//    shared out across the line's width like banner bearers; it watches the sky ESC.watch beyond its reach (pickTarget);
//  - enemy soldiers, vehicles and defenses whose guns would reach it there push it further back (artillery does not: it reaches
//    every post), out of their reach plus ESC.margin, but never more than ESC.far of its reach behind the line, so its guns still
//    cover it;
//  - an aircraft it has picked out but cannot reach draws it forward and sideways, to just inside its reach, never closer than
//    ESC.near behind the line;
//  - with no line on the march it waits behind its own wall, like the healers.
const ESC = { back: 0.3, min: 50, max: 140, far: 0.8, near: 30, margin: 30, watch: 160 };
// How far an enemy ground unit or defense can shoot at a ground target (0: it cannot, or it is artillery that reaches everywhere).
function groundReach(e) {
  if (e.fly || e.arty || !e.weapons || !e.weapons.length || (e.def && (e.def.support || e.def.arty))) return 0;
  let r = 0;
  for (const w of e.weapons) if (!w.airOnly && w.spell !== 'emp' && !w.minRange) r = Math.max(r, rangeOf(e, w));
  return r;
}
function escortSpot(s, u, foes, air) {
  const dir = u.side === 0 ? 1 : -1, f = frontFor(s, u);
  if (!f) return { x: u.side === 0 ? WALL_X - 34 : W - WALL_X + 34, y: u.y };
  const R = rangeOf(u, u.weapons[0]), far = f.x - dir * R * ESC.far, near = f.x - dir * ESC.near;
  let x = f.x - dir * Math.max(ESC.min, Math.min(ESC.max, R * ESC.back)), y;
  // shared out across the line: one in the middle, two at its thirds, more fill in
  let i = 0, k = 0;
  for (const o of suppLists(s).esc[u.side]) if (o.alive && !o.hold) { k++; if (o.id < u.id) i++; }
  y = k <= 1 ? f.q[1] : k === 2 ? (f.q[0] + f.q[1]) / 2 + i * (f.q[2] - f.q[0]) / 2 : f.q[i % 3] + (((i / 3) | 0) % 2 ? 22 : 0);
  if (air) { // an aircraft out of reach: close in to 80% of the reach, along the line of sight to it
    const dx = u.x - air.x, dy = u.y - air.y, d = hyp(dx, dy) || 1, r = R * 0.8;
    x = air.x + dx / d * r; y = air.y + dy / d * r;
    if (dir * (x - near) > 0) x = near;
  } else {
    // enemy soldiers, vehicles and defenses whose guns would reach the post push it back
    const push = e => {
      if (e.fly || dir * (e.x - u.x) < -20) return; // aircraft, and anything already behind it, do not move its post
      const er = groundReach(e); if (!er) return;
      const reach = er + (e.r || 0) + u.r + ESC.margin;
      if (Math.abs(e.y - y) > reach || dir * (e.x - x) > reach) return;
      const sx = e.x - dir * Math.sqrt(Math.max(0, reach * reach - (e.y - y) * (e.y - y)));
      if (dir * (sx - x) < 0) x = sx;
    };
    nearX(foes, 'units', x, 320, foes.mv ? foes.mv.d : 0, push);
    nearX(foes, 'blds', x, 360, 0, push);
    if (dir * (x - far) < 0) x = far;
  }
  if (dir * (x - near) > 0) x = near; // never at the front
  return { x, y: Math.max(TOP + 8, Math.min(BOT - 8, y)) };
}
// Abilities that are not weapons: heals, mass heals, barriers, revives and wards, each on its own cooldown.
function abilities(s, u, dt) {
  const a = u.ab || (u.ab = {});
  for (const k in a) a[k] -= dt;
  const d = u.def.abil;
  if (d.heal && !(a.heal > 0)) a.heal = castHeal(s, u, specOf(u.def, u.blv).heal) ? d.heal.cd : 0.3;
  if (d.mass && !(a.mass > 0)) a.mass = castMass(s, u, specOf(u.def, u.blv).mass) ? d.mass.cd : 0.5;
  if (d.guard && !(a.guard > 0)) a.guard = castGuard(s, u, specOf(u.def, u.blv).guard) ? d.guard.cd : 0.4;
  if (d.revive && !(a.revive > 0)) { const r = specOf(u.def, u.blv).revive; a.revive = castRevive(s, u, r) ? r.cd : 0.5; }
  if (d.ward && !(a.ward > 0)) a.ward = castWard(s, u, specOf(u.def, u.blv).ward) ? d.ward.cd : 0.3;
}
const nearOf = (u, o, r) => Math.abs(o.x - u.x) <= r + o.r && hyp(o.x - u.x, o.y - u.y) <= r + o.r;
const pickTop = (list, n) => list.sort((p, q) => q.sc - p.sc || p.o.id - q.o.id).slice(0, n).map(p => p.o);
// Heal: the most hurt soldiers in reach (a scratch is not worth a prayer).
function castHeal(s, u, h) {
  const c = [];
  for (const o of s.units) {
    if (!o.alive || o.side !== u.side || o.fly || !livingOf(o) || o.def.support || !nearOf(u, o, h.range)) continue;
    const miss = o.maxHp - o.hp;
    if (o.incoming >= o.hp + h.amt) continue; // the shots already on their way will kill it anyway
    if (miss >= Math.min(h.amt * 0.5, o.maxHp * 0.15)) c.push({ o, sc: Math.min(miss, h.amt) * (2 - o.hp / o.maxHp) });
  }
  if (!c.length) return false;
  for (const o of pickTop(c, h.n)) { const add = Math.min(h.amt, o.maxHp - o.hp); o.hp += add; ev(s, { k: 'heal', id: u.id, tid: o.id, x: o.x, y: o.y, a: altOf(o), amt: add }); if (!u.moving) u.aim = o; }
  return true;
}
// Mass heal: a circle where it mends the most, around a soldier in reach.
function castMass(s, u, m) {
  const near = s.units.filter(o => o.alive && o.side === u.side && !o.fly && livingOf(o) && !o.def.support && nearOf(u, o, m.range + m.r));
  let best = null, bv = 0;
  for (const c of near) {
    if (!nearOf(u, c, m.range)) continue;
    let v = 0;
    for (const o of near) if (o.hp < o.maxHp && nearOf(c, o, m.r)) v += Math.min(m.amt, o.maxHp - o.hp);
    if (v > bv) { bv = v; best = c; }
  }
  if (!best || bv < m.amt * 1.5) return false;
  let n = 0;
  for (const o of near) if (o.hp < o.maxHp && nearOf(best, o, m.r)) { o.hp = Math.min(o.maxHp, o.hp + m.amt); n++; }
  ev(s, { k: 'massheal', id: u.id, x: best.x, y: best.y, r: m.r, n });
  return true;
}
// Barrier and ward: a shield that soaks up damage until it breaks or runs out (kind 1 a healer's barrier, 2 a mage's ward).
function giveWard(s, o, amt, dur, kind) {
  const on = o.wardT > s.t;
  o.ward = on ? Math.max(o.ward, amt) : amt; o.wardT = Math.max(on ? o.wardT : 0, s.t + dur); o.wardMax = Math.max(on ? o.wardMax || 0 : 0, amt); o.wardK = kind;
}
// Barrier: the allies taking fire right now (soldiers or vehicles), the most valuable and most hurt first.
function castGuard(s, u, g) {
  const c = [];
  for (const o of s.units) {
    if (!o.alive || o.side !== u.side || o.fly || o.def.support || !nearOf(u, o, g.range)) continue;
    if (!(o.incoming > 0 || o.hurtT > s.t - 1.5) || (o.wardT > s.t && o.ward >= g.amt * 0.5)) continue;
    c.push({ o, sc: (o.cost || 1) * (2 - o.hp / o.maxHp) });
  }
  if (!c.length) return false;
  const ids = [];
  for (const o of pickTop(c, g.n)) { giveWard(s, o, g.amt, g.dur, 1); ids.push(o.id); }
  ev(s, { k: 'guard', id: u.id, x: u.x, y: u.y, ids });
  return true;
}
// Revive: the most valuable soldier who fell near it in the last few seconds stands up again with part of its health.
function reviverOn(s, side) { return s.units.some(o => o.alive && o.side === side && o.def.abil && o.def.abil.revive); }
function castRevive(s, u, r) {
  const f = s.fallen;
  if (!f || !f.length) return false;
  let bi = -1, living = null;
  for (let i = 0; i < f.length; i++) {
    const e = f[i];
    if (e.side !== u.side || s.t - e.t > r.win || hyp(e.x - u.x, e.y - u.y) > r.range || (bi >= 0 && e.cost <= f[bi].cost)) continue;
    const pl = e.pl != null ? e.pl : u.side;
    if ((living || (living = livingBySeat(s)))[seatIx(pl, e.k)] >= unitCap(s, pl, e.k)) continue; // its own player's cap is full
    bi = i;
  }
  if (bi < 0) return false;
  const e = f.splice(bi, 1)[0], n = spawnUnit(s, e.pl != null ? e.pl : u.side, e.key, e.x, e.y, e.L); // it stands up for its own player
  if (e.k) n.k = e.k; // and its own seat
  n.hp = n.maxHp * r.hp; n.hold = e.hold; n.revived = true;
  if (e.from != null) { n.from = e.from; n.blv = e.blv; }
  ev(s, { k: 'revive', id: u.id, nid: n.id, x: e.x, y: e.y });
  text(s, e.x, e.y - 16, 'REVIVED', '#fff1b8', 1.2);
  return true;
}
// Ward (Age 4 mages): once it is fighting, a shield over itself and every ally close by (ground or air).
function castWard(s, u, w) {
  if (!(u.shotT > s.t || u.hurtT > s.t - 2)) return false;
  const ids = [];
  for (const o of s.units) if (o.alive && o.side === u.side && nearOf(u, o, w.r)) { giveWard(s, o, w.amt, w.dur, 2); ids.push(o.id); }
  ev(s, { k: 'ward', id: u.id, x: u.x, y: u.y, r: w.r, ids });
  return true;
}
// Spells hit at once. A thunderbolt falls on one target; forked lightning arcs from the caster to its target and jumps on to the
// nearest foes (never one it already hit), a quarter weaker each time. Spell damage grows with the building's level.
function castSpell(s, u, w, t, att) {
  const L = u.blv || 1;
  if (L > 1) att = Object.assign({}, att, { dmgMult: att.dmgMult * (1 + SPELL_LV * (L - 1)) });
  if (veilSpell(s, u, w, t, att)) return; // cast from outside an enemy veil at something under it: the dome takes it
  if (w.spell === 'bolt') { ev(s, { k: 'zap', id: u.id, x: t.x, y: t.y, a: altOf(t), age: u.age }); applyHit(s, u.side, att, w, t, u); return; }
  const pts = [u.x, u.y, t.x, t.y], hit = [t.id], jumps = w.jumps + specOf(u.def, L).jumps;
  applyHit(s, u.side, att, w, t, u);
  let cur = t, k = 1;
  for (let j = 0; j < jumps; j++) {
    let nx = null, nd = w.jumpR;
    for (const e of s.units) {
      if (!e.alive || e.side === u.side || e.fly || hit.includes(e.id)) continue;
      const d = hyp(e.x - cur.x, e.y - cur.y) - e.r;
      if (d < nd) { nd = d; nx = e; }
    }
    if (!nx) break;
    k *= w.decay; hit.push(nx.id); pts.push(nx.x, nx.y);
    applyHit(s, u.side, att, Object.assign({}, w, { dmg: w.dmg * k }), nx, null);
    cur = nx;
  }
  ev(s, { k: 'fork', id: u.id, x: t.x, y: t.y, pts, age: u.age }); // x, y: where it is seen from under fog
}
// EMP: aimed where it catches the most (aircraft count in full, stunning a ground unit counts a third of its value), and only
// cast when that is worth half the mage. Aircraft in the pulse are not shot down (GEP 2026-12-18: "force any air units hit to
// retreat and rearm, instead of killing them"): their systems go down for EMP_FRY seconds (they sink), then they break off, fly
// home to their airfield without firing, rearm there for REARM seconds and come back with a full load (recallAir). Anti-air can
// still shoot them down on the way. Ground units are stunned: no shots, no steps. It fries electronics, so vehicles and tanks are
// stunned for the full time and soldiers and riders for half (commanders half again, newer Ages shorter).
// A unit that shakes off a stun cannot be stunned again for STUN_IMM seconds, so several mages cannot keep a line locked.
const STUN_IMM = 6, EMP_FRY = 1.5;
// What sending an aircraft home is worth to the AI's counter picks, as a share of shooting it down (dpsVs).
const EMP_AIR = 0.25;
// An aircraft already on its way home (sent home, or out of bombs) is left alone: an empty strategic bomber leaving the field
// must not be handed a fresh load.
const dry = u => u.fuel != null && u.fuel <= 0; // a fighter, helicopter or gunship out of fuel: on its way home, or refuelling there
const homebound = e => e.recall || (e.ammo != null && e.ammo <= 0);
function recallAir(s, e) {
  e.recall = true; e.rearmAt = null; e.friedT = s.t + EMP_FRY; e.lock = null; e.run = null; e.ext = 0;
  for (const st of e.ws) st.target = null; // its guns and bombs are dead until it has rearmed
  ev(s, { k: 'recall', id: e.id, x: e.x, y: e.y, a: altOf(e) });
}
function empTick(s, u, w, st, foes) {
  if (st.retarget > 0) return;
  st.retarget = 0.3;
  const sp = specOf(u.def, u.blv), R = w.radius * sp.empR, reach = rangeOf(u, w);
  const near = foes.units.filter(e => Math.abs(e.x - u.x) <= reach + R + e.r && hyp(e.x - u.x, e.y - u.y) <= reach + R + e.r);
  let best = null, bv = 0;
  for (const c of near) {
    if (hyp(c.x - u.x, c.y - u.y) > reach) continue;
    let v = 0;
    for (const e of near) {
      if (!nearOf(c, e, R)) continue;
      if (e.fly) { if (!homebound(e)) v += e.cost * (e.incoming >= e.hp ? 0.2 : 1); continue; } // one already on its way home counts for nothing
      const G = e.age > u.age ? ipow(AGE_OLD, e.age - u.age) : 1;
      if (!(e.stunImm > s.t)) v += e.cost * G * (livingOf(e) ? 0.5 : 1) / 3;
    }
    if (v > bv) { bv = v; best = c; }
  }
  if (!best || bv < u.cost * 0.5) return;
  st.cd = w.cd / rofOf(u); u.shotT = s.t + 2; u.aim = best;
  const stun = w.stun + sp.stun, ids = [];
  let sent = 0;
  ev(s, { k: 'emp', id: u.id, x: best.x, y: best.y, r: R, age: u.age });
  for (const e of s.units) {
    if (!e.alive || e.side === u.side || !nearOf(best, e, R)) continue;
    if (e.fly) { if (!homebound(e)) { recallAir(s, e); sent++; } continue; } // every aircraft, whatever its Age, breaks off to rearm
    const G = e.age > u.age ? ipow(AGE_OLD, e.age - u.age) : 1;
    if (!(e.stunImm > s.t) && !e.unstop) { e.stunT = s.t + stun * G * (livingOf(e) ? 0.5 : 1) * (e.def.commander ? 0.5 : 1) * (e.auraT > s.t && e.aura.calm ? 1 - e.aura.calm : 1); e.stunImm = e.stunT + STUN_IMM; ids.push(e.id); } // unstop: an Unstoppable champion; calm: Iron resolve
  }
  if (ids.length) text(s, best.x, best.y - 18, 'STUNNED', '#9cd2ff', 1);
  if (sent) text(s, best.x, best.y - (ids.length ? 32 : 18), sent > 1 ? 'AIRCRAFT SENT HOME TO REARM' : 'SENT HOME TO REARM', '#9cd2ff', 1.4);
}
// Elf Thorn-weaver (and its later kin): roots burst from the ground under the most valuable cluster of enemy ground units in
// reach. Each one is held in place for w.root seconds (commanders half as long; it can still fight) and takes the hit, then
// cannot be rooted again for 4 s. Like the EMP it waits for a cluster worth half its own price.
const ROOT_IMM = 4;
function rootTick(s, u, w, st, foes) {
  if (st.retarget > 0) return;
  st.retarget = 0.3;
  const R = w.radius, reach = rangeOf(u, w);
  const near = foes.units.filter(e => !e.fly && Math.abs(e.x - u.x) <= reach + R + e.r && hyp(e.x - u.x, e.y - u.y) <= reach + R + e.r);
  let best = null, bv = 0;
  for (const c of near) {
    if (hyp(c.x - u.x, c.y - u.y) > reach) continue;
    let v = 0;
    for (const e of near) if (!(e.rootImm > s.t) && nearOf(c, e, R)) v += e.cost;
    if (v > bv) { bv = v; best = c; }
  }
  if (!best || bv < u.cost * 0.5) return;
  st.cd = w.cd / rofOf(u); u.shotT = s.t + 2; u.aim = best;
  const att = attOf(s, u);
  ev(s, { k: 'root', id: u.id, x: best.x, y: best.y, r: R, age: u.age });
  let n = 0;
  for (const e of s.units) {
    if (!e.alive || e.side === u.side || e.fly || !nearOf(best, e, R)) continue;
    if (!(e.rootImm > s.t) && !e.unstop) { e.rootT = s.t + w.root * (e.def.commander ? 0.5 : 1) * (e.auraT > s.t && e.aura.calm ? 1 - e.aura.calm : 1); e.rootImm = e.rootT + ROOT_IMM; n++; }
    applyHit(s, u.side, att, w, e, u);
  }
  if (n) { text(s, best.x, best.y - 18, 'ROOTED', '#9fdc7a', 1); s.rooted = (s.rooted || 0) + n; }
}
// Plain-language lines for the panels: what a specialist does at building level L.
function specLines(U, L) {
  const sp = specOf(U, L), o = [], pc = v => Math.round(v * 100) + '%', r0 = v => Math.round(v);
  if (sp.heal) o.push(`Heal: ${r0(sp.heal.amt)} HP to the ${sp.heal.n > 1 ? sp.heal.n + ' most wounded soldiers' : 'most wounded soldier'} within ${sp.heal.range}, every ${sp.heal.cd}s`);
  if (sp.mass) o.push(`Mass heal: ${r0(sp.mass.amt)} HP to every soldier in a circle of ${r0(sp.mass.r)}, every ${sp.mass.cd}s`);
  if (sp.guard) o.push(`Barrier: shields the ${sp.guard.n} allies under the heaviest fire, soaking up ${r0(sp.guard.amt)} damage for ${sp.guard.dur}s, every ${sp.guard.cd}s`);
  if (sp.revive) o.push(`Revive: raises the most valuable soldier who fell within ${sp.revive.range} in the last ${sp.revive.win}s, at ${pc(sp.revive.hp)} health, every ${sp.revive.cd}s`);
  if (sp.buff) { const b = sp.buff, l = []; if (b.rof) l.push(`+${pc(b.rof)} fire rate`); if (b.dmg) l.push(`+${pc(b.dmg)} damage`); if (b.rng) l.push(`+${pc(b.rng)} range (artillery +${pc(b.rng * ARTY_RANGE_K)})`); if (b.dr) l.push(`${pc(b.dr)} less damage taken`); o.push(`Aura, radius ${r0(b.r)}: ${l.join(', ')} for every friendly unit inside`); }
  const lv = 1 + SPAWN_LV * ((L || 1) - 1);
  for (const w of U.weapons) {
    const dm = r0(w.dmg * sp.spell * lv);
    if (w.spell === 'bolt') o.push(`${w.name}: ${dm} damage to one target from the sky (ignores cover), pen ${w.pen}, range ${w.range}, every ${+w.cd.toFixed(1)}s`);
    else if (w.spell === 'fork') o.push(`${w.name}: ${dm} damage, then jumps to ${w.jumps + sp.jumps} more foes within ${w.jumpR}, ${pc(1 - w.decay)} weaker each jump; pen ${w.pen}, range ${w.range}, every ${+w.cd.toFixed(1)}s`);
    else if (w.spell === 'emp') o.push(`${w.name}: every ${+w.cd.toFixed(1)}s, a pulse of radius ${r0(w.radius * sp.empR)} up to ${w.range} away: aircraft in it break off and fly home to rearm, vehicles are stunned for ${+(w.stun + sp.stun).toFixed(1)}s and soldiers for half that (then immune for ${STUN_IMM}s)`);
  }
  if (sp.ward) o.push(`Ward: once fighting, shields itself and every ally within ${r0(sp.ward.r)}, soaking up ${r0(sp.ward.amt)} damage for ${sp.ward.dur}s, every ${sp.ward.cd}s`);
  return o;
}
// What the next upgrade of a specialist building does.
function specUpText(b) {
  const U = UNITS[b.def.unit], a = specOf(U, b.level), n = specOf(U, b.level + 1), o = [];
  if (n.heal) o.push(`heals ${Math.round(a.heal.amt)} → ${Math.round(n.heal.amt)} HP` + (n.heal.n > a.heal.n ? `, ${n.heal.n} soldiers per heal` : ''));
  if (n.mass) o.push(`mass heal ${Math.round(a.mass.amt)} → ${Math.round(n.mass.amt)}`);
  if (n.guard) o.push(`barrier ${Math.round(a.guard.amt)} → ${Math.round(n.guard.amt)}` + (n.guard.n > a.guard.n ? `, ${n.guard.n} allies` : ''));
  if (n.revive) o.push(`revive every ${n.revive.cd}s at ${Math.round(n.revive.hp * 100)}% health`);
  if (n.buff) { const f = k => `${Math.round(a.buff[k] * 100)} → ${Math.round(n.buff[k] * 100)}%`; o.push('aura ' + ['rof', 'dmg', 'rng', 'dr'].filter(k => n.buff[k]).map(k => ({ rof: 'fire rate +', dmg: 'damage +', rng: 'range +', dr: 'damage taken -' })[k] + f(k)).join(', ')); }
  if (U.weapons.some(w => w.spell === 'bolt' || w.spell === 'fork')) o.push(`spell damage +${Math.round((SPELL_LV + SPAWN_LV) * 100)}%` + (n.jumps > a.jumps ? ', +1 lightning jump' : ''));
  if (U.weapons.some(w => w.spell === 'emp')) o.push(`EMP stun +0.2s, radius +2%`);
  if (n.ward) o.push(`ward ${Math.round(a.ward.amt)} → ${Math.round(n.ward.amt)}`);
  o.push(`+${Math.round(SPAWN_LV * 100)}% HP`);
  const t = o.join('; ');
  return t[0].toUpperCase() + t.slice(1) + ` (still one ${U.name.toLowerCase()} per cycle${b.def.keep ? ', up to ' + b.def.keep + ' alive' : ''})`;
}

// ---------- ages ----------
// GEP 2026-12-17: "Moving into the next age also upgrading all the buildings is both abusable and bad for the game play, now
// the advancement has a static cost per stage and buildings will be upgraded by the player." An Age-up has a fixed price
// (AGE_COST, less with the Age discount doctrines and tenets) and only changes the HQ, what can be built, the perks and the
// commanders. Every other building stays in the Age it was built in until its owner upgrades it to the current Age (refit), one
// at a time or a selection at once. An older building keeps working as it is: its units, guns and walls are of its own Age, and
// the Age gap in damage (AGE_OLD, AGE_NEW) makes it weaker the further it falls behind.
function ageUpCost(s, side) {
  const P = s.players[side];
  if (P.age >= MAX_AGE) return null;
  return Math.round(AGE_COST[P.age] * (1 - Math.min(0.4, P.mods.ageCost)) / 10) * 10;
}
function ageUp(s, side) {
  const P = s.players[side], c = ageUpCost(s, side);
  if (c == null) return 'Final Age reached';
  if (P.research) return 'Already researching';
  if (P.mat < c) return 'Need ' + c + ' Material';
  P.mat -= c; P.research = AGE_TIME[P.age];
  return null;
}
function finishAge(s, side) { // side: the player
  const P = s.players[side];
  P.age++; P.research = 0;
  const hq = hqOf(s, side); // its own HQ (on the 2v2 island a side has two)
  if (hq) {
    const frac = hq.hp / hq.maxHp, n = mkStructure(s, side, null, null, P.age);
    Object.assign(hq, { def: n.def, age: P.age, armor: n.armor, maxHp: n.maxHp, hp: n.maxHp * frac, weapons: n.weapons, ws: n.ws, hqHpM: 1 });
    if (n.def.shield && hq.shMax == null) { hq.sh = hq.shMax = n.shMax; hq.shT = -99; } // Age 5: its veil goes up charged (recalc adds the doctrines)
    text(s, hq.x, hq.y - 40, 'AGE ' + P.age, '#ffd35c', 2.5, 16);
  }
  // Mines are not buildings a player can pick: the ones still in the lane are re-armed with the new Age's charges.
  for (const m of s.mines) if (m.alive && m.pl === side && m.def.next) { m.key = m.def.next; m.def = BUILDINGS[m.key]; m.age = P.age; }
  recalc(s, side); // (two new perk slots open at the HQ's perk market)
}

// ---------- refits: a building upgraded to the current Age (GEP 2026-12-17) ----------
// The price is what the building is worth in the new Age minus what it is worth now: the base price, its levels and its
// doctrines at the new Age's prices (upgrades and doctrines cost a share of the base price), less the same at the old Age's.
// So a refit costs exactly what building the new version fresh and bringing it to the same level would cost on top of what
// the old one already cost. Nothing is gained by building old buildings before an Age-up (no discount), and nothing is lost
// by having built early (no penalty): an Age-4 refit of a level-1 Age-1 barracks costs 1000 - 200 = 800. The economy
// doctrines that make upgrades cheaper (upK) make refits cheaper too. A refit is instant and keeps the slot, health share,
// level, doctrines, loadout and builder; a building can jump several Ages at once (it pays for each).
function worth(b) { // a building's price in multiples of its base price: build, levels and doctrines
  let k = 1;
  for (let l = 1; l < b.level; l++) k += 0.5 * ipow(UP_GROWTH, l - 1);
  for (let i = 0; i < (b.picks ? b.picks.length : 0); i++) k += 0.5 * (1 + 0.5 * i);
  return k;
}
// The key it becomes when it is upgraded to Age `age` (default: its owner's Age), or null when there is nothing to upgrade to.
function refitKey(s, b, age) {
  if (!b || b.hq || !b.def.next || !b.alive || b.up) return null; // (b.up: busy with a level or an Age refit)
  const to = age || (s.players[plOf(b)] ? s.players[plOf(b)].age : b.age);
  let k = b.key;
  while (BUILDINGS[k].next && BUILDINGS[BUILDINGS[k].next].age <= to) k = BUILDINGS[k].next;
  return k === b.key ? null : k;
}
function refitCost(s, b, age) {
  const k = refitKey(s, b, age);
  if (!k) return null;
  return Math.max(10, Math.round((BUILDINGS[k].cost - b.def.cost) * (b.pk || 1) * worth(b) * (b.upK || 1) / 10) * 10);
}
function refit(s, side, b, now) { // now: it turns at once (the test room's red side)
  if (!b || b.hq || b.pl !== side || !b.alive) return 'Nothing to upgrade';
  if (b.cons != null) return 'Under construction';
  if (b.up) return upBusy(b);
  const nk = refitKey(s, b), P = s.players[side];
  if (!nk) return b.def.next ? 'Already of the current Age' : 'Final Age reached';
  const c = refitCost(s, b);
  if (P.mat < c) return 'Not enough Material';
  P.mat -= c;
  b.cost += c; b.paid += c;
  b.up = { k: 'age', p: 0, T: refitTime(b, nk), to: nk };
  if (s.mode !== 'match' || now) upDone(s, b); // (the work starts here and lands in step(), upTick)
  else ev(s, { k: 'upstart', id: b.id, side: b.side, x: b.x, y: b.y, age: BUILDINGS[nk].age });
  return null;
}
// Upgrade every listed building to the current Age while Material lasts: unit buildings first, then defenses, strike buildings
// last (one costs as much as a dozen of the others). Returns how many were upgraded.
function refitMany(s, side, list, now) { // now: each turns at once (tests)
  const pr = b => (b.def.cat === 'spawner' ? 3 : b.def.cat === 'strike' ? -1 : b.def.cat === 'defense' ? 2 : b.def.income || b.def.supply ? 1 : 0);
  const order = list.filter(b => refitKey(s, b)).sort((a, b) => pr(b) - pr(a) || a.id - b.id);
  let n = 0;
  for (const b of order) if (!refit(s, side, b, now)) n++;
  return n;
}
// The building becomes its `nk` version, keeping its spot, health share, level, doctrines and specialization.
function convert(s, b, nk) {
  const nd = BUILDINGS[nk], n = mkStructure(s, plOf(b), nk, null, nd.age), f = b.hp / b.maxHp;
  const extra = b.def.cat === 'defense' || b.def.watch ? 1 + 0.3 * (b.level - 1) : b.def.cat === 'wall' ? 1 + 0.4 * (b.level - 1) : 1;
  Object.assign(b, { key: nk, def: n.def, age: nd.age, armor: n.armor * (b.wall ? 1 + 0.25 * (b.level - 1) : 1), maxHp: n.maxHp * extra, hp: n.maxHp * extra * f, weapons: n.weapons, ws: n.ws });
  b.defHpM = 1;
  if (nd.ap) b.weapons = roundsOf(nd, b.shells); // artillery keeps the rounds its owner chose
  if (n.def.shield) { b.shMax = shieldMax(b); b.sh = b.shMax * f; b.shT = -99; }
  if (n.def.ram) { b.ramN = ramStats(b).shots; b.ramT = b.ramCd = 0; }
}

// ---------- loadouts (GEP 2026-12-16) ----------
// Every spawner sends its units "as is" (free, the default) or in one of two paid loadouts, chosen per building (or for a
// selection of buildings at once). A paid loadout costs Material for every unit sent out in it; when the Material is not
// there, the unit goes out as is. The second choice alters or improves the unit's attack (fire arrows, HE instead of armor-
// piercing shells and back, a grenade launcher...), often turning it against a different enemy; the third is a bigger,
// dearer change to the whole unit. GEP will tune the numbers.
// How to read an entry: fee is the share of the unit's price paid per unit sent. On a weapon (w0, w1, w2: the unit's first,
// second and third weapon) dmg, pen, range and cd multiply; every other field (type, splash, burn, brace, charge, vsInf,
// jumps, jumpR, radius, cleave...) is set to the value written. add: extra weapons, written like the ones in UNITS. On the unit:
// hp and speed multiply, armor adds, sortie sets the bombs per sortie. ab multiplies the abilities of healers, banner bearers
// and mages field by field (n: how many at a time); abAdd adds to them.
const KITS = {
  // Age 1 (the Gunpowder Age's loadouts are at the end of the table)
  spearman: [
    { name: 'Long pikes', tag: 'Anti-cavalry', fee: 0.2, w0: { range: 1.6, brace: 5 }, text: 'Longer shafts: riders are met a step sooner, and harder.' },
    { name: 'Halberds', tag: 'Elite', fee: 0.5, w0: { dmg: 1.4, pen: 1.35, brace: 4 }, hp: 1.5, text: 'Axe-headed polearms and padded jacks: deadlier against riders and much harder to kill.' }],
  swordsman: [
    { name: 'Fire pots', tag: 'Fire', fee: 0.2, add: [{ name: 'Fire pot', type: 'blast', dmg: 10, pen: 4, range: 55, cd: 6, splash: 16, proj: 'shell', burn: true }],
      text: 'Clay pots of burning pitch thrown before the charge: fire splashes over packed ranks and sets cover alight.' },
    { name: 'Men-at-arms', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35, pen: 1.4 }, hp: 1.5, speed: 0.95, text: 'Plate harness and longswords: harder hits and much harder to kill, a little slower.' }],
  archer: [
    { name: 'Fire arrows', tag: 'Fire', fee: 0.2, w0: { dmg: 1.4, burn: true }, text: 'Pitch-soaked arrows: more damage, and the woods and houses the enemy hides in catch fire.' },
    { name: 'Yeoman war bows', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35, pen: 1.67, range: 1.15 }, hp: 1.5, text: 'Veteran yeomen with heavy war bows and bodkin heads: they pierce knightly plate, shoot further and wear padded jacks.' }],
  crossbow: [
    { name: 'Pavise shields', tag: 'Protection', fee: 0.2, hp: 1.8, text: 'Every crossbowman shoots from behind a tall standing shield.' },
    { name: 'Arbalests', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35, range: 1.12 }, hp: 1.5, text: 'Steel-bowed arbalests: heavier bolts that outrange longbows.' }],
  knight: [
    { name: 'Flanged maces', tag: 'Anti-armor', fee: 0.2, w0: { type: 'blast', dmg: 0.85 }, text: 'Crushing blows instead of cuts: maces dent plate, so armored men and buildings suffer most.' },
    { name: 'Barded destriers', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35 }, hp: 1.5, armor: 1, speed: 0.95, text: 'Armored warhorses and longer blades. Armor 6: swords no longer bite.' }],
  priest: [
    { name: 'Holy oils', tag: 'Healing', fee: 0.2, ab: { heal: { amt: 1.35 } }, text: 'Blessed oils: every prayer heals more.' },
    { name: 'Abbot', tag: 'Elite', fee: 0.5, ab: { heal: { amt: 1.35, n: 2 } }, hp: 1.5, text: 'Prays over two of the wounded at once, and wears mail.' }],
  drummer: [
    { name: 'War horns', tag: 'Reach', fee: 0.2, ab: { buff: { r: 1.35 } }, text: 'Horns carry further: the beat reaches a wider circle.' },
    { name: 'Battle standard', tag: 'Elite', fee: 0.5, ab: { buff: { r: 1.3, rof: 1.2 } }, abAdd: { buff: { dmg: 0.1 } }, hp: 1.5,
      text: 'A great standard beside the drum: a wider circle, a faster beat and harder blows for the troops in it.' }],
  stormmage: [
    { name: 'Storm focus', tag: 'Damage', fee: 0.2, w0: { dmg: 1.35, range: 1.1 }, text: 'A crystal focus: heavier bolts from further away.' },
    { name: 'Archmage', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35, cd: 0.85 }, hp: 1.6, text: 'A seasoned caster in warded robes: stronger bolts, called down faster.' }],
  // Age 3
  rifleman: [
    { name: 'Rifle grenades', tag: 'Splash', fee: 0.2, add: [{ name: 'Rifle grenade', type: 'blast', dmg: 22, pen: 15, range: 115, cd: 7, splash: 18, proj: 'shell' }],
      text: 'A launcher cup on the muzzle: splash shots into packed infantry and gun nests.' },
    { name: 'Self-loading rifles', tag: 'Elite', fee: 0.5, w0: { cd: 0.62 }, hp: 1.6, text: 'Semi-automatic rifles fire much faster; helmets and webbing keep the men alive.' }],
  mg: [
    { name: 'Incendiary belts', tag: 'Fire', fee: 0.2, w0: { dmg: 1.4, burn: true }, text: 'Incendiary rounds: more damage, and cover goes up in flames.' },
    { name: 'Heavy tripod', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35, range: 1.15 }, hp: 1.5, text: 'A heavy gun on a tripod behind a gun shield: harder hits from further away.' }],
  bazooka: [
    { name: 'HE rockets', tag: 'Anti-infantry', fee: 0.2, w0: { type: 'blast', dmg: 0.4, pen: 0.4, splash: 22 },
      text: 'High-explosive warheads instead of shaped charges: splash damage on infantry and buildings, but no longer a tank killer.' },
    { name: 'Heavy AT rockets', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35, range: 1.25 }, hp: 1.5, text: 'Bigger rockets from a longer tube with a blast shield: more damage and reach against armor.' }],
  mortar: [
    { name: 'Phosphorus shells', tag: 'Fire', fee: 0.2, w0: { dmg: 1.35, burn: true }, text: 'White phosphorus: more damage, and woods and houses burn.' },
    { name: '120 mm mortar', tag: 'Elite', fee: 0.5, w0: { dmg: 1.5, pen: 1.6, splash: 35, range: 1.15, cd: 1.15 }, text: 'A heavy tube: bigger shells, a wider blast, further reach.' }],
  tank: [
    { name: 'HE shells', tag: 'Anti-infantry', fee: 0.2, w0: { type: 'blast', dmg: 0.7, pen: 0.55, splash: 26 }, text: 'High-explosive shells: they blast infantry, guns and buildings, but bounce off other tanks.' },
    { name: 'Long gun and skirts', tag: 'Anti-armor', fee: 0.5, w0: { dmg: 1.35, pen: 1.45, range: 1.12 }, hp: 1.55,
      text: "A long-barrelled gun that pierces even the Landbreaker's 100 mm and outranges other tanks, and armor skirts on the hull." }],
  fighter: [
    { name: 'Cannon wings', tag: 'Damage', fee: 0.2, w0: { dmg: 1.4, pen: 2.2 }, text: '20 mm cannons: heavier hits that tear bombers apart and pierce jet armor.' },
    { name: 'Ace pilots', tag: 'Elite', fee: 0.5, w0: { dmg: 1.3, range: 1.15 }, hp: 1.5, speed: 1.15, text: 'Veteran pilots in a faster, armored mark: they open fire first.' }],
  bomber: [
    { name: 'AP bomb', tag: 'Anti-armor', fee: 0.2, w0: { type: 'pen', pen: 1.7, dmg: 0.85, splash: 12 }, text: 'An armor-piercing bomb: it cracks tanks and the Landbreaker, with little splash.' },
    { name: 'Twin racks', tag: 'Elite', fee: 0.5, sortie: 6, hp: 1.3, text: 'Twice the bombs: six in line per sortie, and an armored cockpit.' }],
  medic: [
    { name: 'Morphine and plasma', tag: 'Healing', fee: 0.2, ab: { heal: { amt: 1.35 }, mass: { amt: 1.35 } }, text: 'Better supplies: every heal mends more.' },
    { name: 'Field surgeon', tag: 'Elite', fee: 0.5, ab: { heal: { amt: 1.4, n: 2 }, mass: { amt: 1.4, r: 1.25 } }, hp: 1.5, text: 'Treats two soldiers at a time, and whole groups over a wider area.' }],
  radioteam: [
    { name: 'Long-range set', tag: 'Reach', fee: 0.2, ab: { buff: { r: 1.35 } }, text: 'A bigger radio: the fire orders reach a wider circle.' },
    { name: 'Fire direction team', tag: 'Elite', fee: 0.5, ab: { buff: { r: 1.3, rof: 1.2, dmg: 1.5 } }, hp: 1.5, text: 'Observers call every shot: a wider circle, faster and heavier fire for the troops in it.' }],
  coiltrooper: [
    { name: 'Overcharged coils', tag: 'Splash', fee: 0.2, w0: { jumps: 4, jumpR: 66, dmg: 1.35 }, text: 'The forked lightning jumps to one more foe, further and harder.' },
    { name: 'Tesla rig', tag: 'Elite', fee: 0.5, w0: { dmg: 1.4 }, w1: { dmg: 1.4, pen: 1.75 }, hp: 1.6, text: 'Heavier coils: stronger spells, and the thunderbolt now burns through tank armor.' }],
  // Age 4
  mechinf: [
    { name: 'Grenade launchers', tag: 'Splash', fee: 0.2, add: [{ name: '40 mm grenade', type: 'blast', dmg: 40, pen: 25, range: 140, cd: 6, splash: 18, proj: 'shell' }],
      text: 'Underbarrel 40 mm launchers: splash shots on packed infantry.' },
    { name: 'Plate carriers', tag: 'Elite', fee: 0.5, w0: { dmg: 1.3, range: 1.15 }, hp: 1.5, text: 'Heavy plate carriers and thermal sights: they last longer and hit from further away.' }],
  fireteam: [
    { name: 'Incendiary rounds', tag: 'Fire', fee: 0.2, w0: { dmg: 1.4, burn: true }, text: 'Tracer-incendiary belts: more damage, and cover goes up in flames.' },
    { name: 'Fifty-cal', tag: 'Elite', fee: 0.5, w0: { dmg: 1.5, pen: 3.4, range: 1.15, cd: 1.2 }, hp: 1.5,
      text: 'A heavy machine gun: harder hits at longer range that punch through rocket launchers and other light vehicles.' }],
  atgm: [
    { name: 'Thermobaric missiles', tag: 'Anti-infantry', fee: 0.2, w0: { type: 'blast', dmg: 0.24, pen: 0.12, splash: 20, vsInf: 1 },
      text: 'A wide pressure blast for infantry and buildings, wasted on tanks.' },
    { name: 'Top-attack missiles', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35, range: 1.15, cd: 0.85 }, hp: 1.3, text: 'Missiles that dive onto thin roof armor: more damage, longer reach, faster reloads.' }],
  mlrs: [
    { name: 'Guided shells', tag: 'Anti-armor', fee: 0.2, w0: { type: 'pen', pen: 8.75, dmg: 2.4, splash: 12 }, text: 'Satellite-guided penetrator shells: they hit tanks and bunkers hard, with a small blast.' },
    { name: 'Rocket-assisted shells', tag: 'Elite', fee: 0.5, w0: { dmg: 1.3, splash: 60, range: 1.2 }, hp: 1.4, text: 'Heavier shells with a rocket motor in the base: wider blasts from deeper behind the line.' }],
  mbt: [
    { name: 'HE-frag shells', tag: 'Anti-infantry', fee: 0.2, w0: { type: 'blast', dmg: 0.45, pen: 0.17, splash: 28 },
      text: 'Multi-purpose high-explosive shells: they shred infantry and fortifications, but not other tanks.' },
    { name: 'Long-rod rounds', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35, pen: 1.15, range: 1.1 }, hp: 1.55, text: 'Heavier penetrators that outrange other tanks, and reactive armor bricks on the hull.' }],
  jet: [
    { name: 'Dogfight missiles', tag: 'Anti-air', fee: 0.2, w0: { cd: 0.6, range: 0.75, dmg: 0.9 }, text: 'Short-range missiles: less reach, but many more of them in a turning fight.' },
    { name: 'Long-range radar', tag: 'Elite', fee: 0.5, w0: { dmg: 1.3, range: 1.3 }, hp: 1.5, text: 'A powerful radar and long-range missiles: it fires first.' }],
  strikejet: [
    { name: 'Anti-personnel clusters', tag: 'Anti-infantry', fee: 0.2, w0: { vsInf: 1, dmg: 0.8, pen: 0.2, splash: 62 }, text: 'Cluster bomblets over a wide area: full effect on infantry, poor against tanks.' },
    { name: 'Extra hardpoints', tag: 'Elite', fee: 0.5, sortie: 6, hp: 1.3, text: 'Six cluster bombs in line per sortie.' }],
  heli: [
    { name: 'Rocket pods', tag: 'Anti-infantry', fee: 0.2, w0: { type: 'blast', dmg: 0.35, pen: 0.08, splash: 24 }, text: 'Unguided rocket pods instead of tank-killer missiles: area fire on infantry and buildings.' },
    { name: 'Mast radar', tag: 'Elite', fee: 0.5, w0: { dmg: 1.25, range: 1.2 }, w1: { dmg: 1.25 }, hp: 1.45, text: 'A mast-mounted radar and more armor: it hits tanks from further away and survives missiles longer.' }],
  traumamedic: [
    { name: 'Trauma kits', tag: 'Healing', fee: 0.2, ab: { heal: { amt: 1.35 }, mass: { amt: 1.35 } }, text: 'Better supplies: every heal mends more.' },
    { name: 'Combat surgeons', tag: 'Elite', fee: 0.5, ab: { heal: { amt: 1.35 }, mass: { amt: 1.35 }, guard: { amt: 1.5, n: 1.5 } }, hp: 1.5, text: 'Better heals, and stronger barriers over three soldiers at a time.' }],
  droneop: [
    { name: 'Relay drones', tag: 'Reach', fee: 0.2, ab: { buff: { r: 1.35 } }, text: 'Relay drones widen the spotting circle.' },
    { name: 'Strike drones', tag: 'Elite', fee: 0.5, ab: { buff: { r: 1.3, dmg: 1.5, rng: 1.25 } }, hp: 1.5, text: 'Armed drones mark targets: a wider circle, heavier and longer-reaching fire for the troops in it.' }],
  pulsetrooper: [
    { name: 'Arc amplifiers', tag: 'Splash', fee: 0.2, w0: { jumps: 4, jumpR: 72, dmg: 1.15 }, text: 'The forked lightning jumps to one more foe, further and harder.' },
    { name: 'Pulse capacitors', tag: 'Elite', fee: 0.5, w0: { dmg: 1.3 }, w1: { dmg: 1.3 }, w2: { radius: 70, cd: 0.8 }, hp: 1.5, text: 'Stronger spells, and a wider EMP that pulses more often.' }],
  // Age 5
  warden: [
    { name: 'Penitent shells', tag: 'Anti-armor', fee: 0.2, w0: { pen: 2, dmg: 1.3 }, text: 'Hardened-core rounds: they crack Choir cannons, Hierarchs and fortifications.' },
    { name: 'Relic plate', tag: 'Elite', fee: 0.5, w0: { dmg: 1.4 }, hp: 1.6, text: 'Relic-blessed plate and a heavier rifle.' }],
  litany: [
    { name: 'Searing hymn', tag: 'Fire', fee: 0.2, w0: { dmg: 1.35, burn: true }, text: 'Burning bolts: more damage, and cover goes up in flames.' },
    { name: 'Grand litany', tag: 'Elite', fee: 0.5, w0: { dmg: 1.3, range: 1.15 }, hp: 1.5, text: 'A longer repeater and heavier plate.' }],
  lance: [
    { name: 'Scatter psalm', tag: 'Anti-infantry', fee: 0.2, w0: { dmg: 0.4, pen: 0.11, splash: 26 }, text: 'The beam fans out: it burns through packed infantry, but no longer melts heavy armor.' },
    { name: 'Grand psalm', tag: 'Elite', fee: 0.5, w0: { dmg: 1.4, range: 1.15 }, hp: 1.6, text: 'A longer lance and heavier plate: it hits the heaviest armor harder, from further away.' }],
  choir: [
    { name: 'Penitent shot', tag: 'Anti-armor', fee: 0.2, w0: { type: 'pen', pen: 7, dmg: 1.2, splash: 16 }, text: 'Solid shot that smashes Ossuary tanks and walkers, with a small blast.' },
    { name: 'Cathedral bombard', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35, splash: 72, range: 1.15 }, hp: 1.4, text: 'A bigger bore: heavier shells, wider blasts, further reach.' }],
  ossuary: [
    { name: 'Ember shells', tag: 'Anti-infantry', fee: 0.2, w0: { type: 'blast', dmg: 0.5, pen: 0.15, splash: 30, burn: true }, text: 'Incendiary shells: splash fire on infantry and buildings, poor against other tanks.' },
    { name: 'Martyr plating', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35, range: 1.1 }, w1: { dmg: 1.35 }, hp: 1.55, text: 'Martyr-forged plating and a longer cannon.' }],
  sepulchre: [
    { name: 'Pyre cannon', tag: 'Anti-infantry', fee: 0.2, w0: { vsInf: 1, dmg: 0.6, splash: 24, burn: true }, text: 'The ember cannon throws burning splashes that catch whole squads.' },
    { name: "Saint's reliquary", tag: 'Elite', fee: 0.5, w0: { dmg: 1.2 }, w1: { dmg: 1.3, cleave: 27 }, hp: 1.4, speed: 1.15, text: 'A greater hero walks inside: longer strides, and a heavier claw that tears wider.' }],
  cherub: [
    { name: 'Twin halos', tag: 'Anti-air', fee: 0.2, w0: { cd: 0.65, dmg: 0.9 }, text: 'Two halo emitters: more lances in the air, each a little weaker.' },
    { name: 'Gilded pinions', tag: 'Elite', fee: 0.5, w0: { dmg: 1.25, range: 1.1 }, hp: 1.5, speed: 1.15, text: 'Faster, armored wings: it reaches the fight first and stays in it longer.' }],
  requiem: [
    { name: 'Plague dirges', tag: 'Anti-infantry', fee: 0.2, w0: { vsInf: 1, dmg: 0.75, pen: 0.15, splash: 78, burn: true }, text: 'Burning dirges for massed infantry: full effect on soldiers over a wide area, poor against tanks.' },
    { name: 'Cathedral bays', tag: 'Elite', fee: 0.5, sortie: 7, hp: 1.3, text: 'Seven Dirge bombs in line per sortie.' }],
  seraph: [
    { name: 'Censer rotary', tag: 'Anti-infantry', fee: 0.2, add: [{ name: 'Censer rotary', type: 'energy', dmg: 40, pen: 120, range: 220, cd: 0.25, proj: 'beam', burn: true }],
      text: 'A rotary censer gun under the nose sweeps infantry while the lances hunt armor.' },
    { name: 'Golden wings', tag: 'Elite', fee: 0.5, w0: { dmg: 1.25, range: 1.15 }, hp: 1.5, text: 'Gilded armor and longer judgement lances.' }],
  anointer: [
    { name: 'Holy unguents', tag: 'Healing', fee: 0.2, ab: { heal: { amt: 1.3 }, mass: { amt: 1.3 } }, text: 'Every heal mends more.' },
    { name: "Saint's relic", tag: 'Elite', fee: 0.5, ab: { heal: { amt: 1.3 }, mass: { amt: 1.3 }, revive: { hp: 1.3, cd: 0.75 } }, hp: 1.5, text: 'Raises the fallen more often and stronger, and heals more.' }],
  cantor: [
    { name: 'Resounding hymn', tag: 'Reach', fee: 0.2, ab: { buff: { r: 1.35 } }, text: 'The hymn carries over a wider circle.' },
    { name: 'Choir of saints', tag: 'Elite', fee: 0.5, ab: { buff: { r: 1.3, dmg: 1.4, dr: 1.4 } }, hp: 1.5, text: 'A wider circle, and harder blows and less damage taken for the troops in it.' }],
  anchorite: [
    { name: 'Storm reliquary', tag: 'Splash', fee: 0.2, w0: { jumps: 4, jumpR: 78, dmg: 1.15 }, text: 'Forked lightning jumps to one more foe, further and harder.' },
    { name: 'Thunder saint', tag: 'Elite', fee: 0.5, w0: { dmg: 1.3 }, w1: { dmg: 1.3 }, ab: { ward: { amt: 1.5 } }, hp: 1.5, text: 'Stronger spells, and a ward half again as strong.' }],
  // Age 2 (Gunpowder)
  musketeer: [
    { name: 'Buck and ball', tag: 'Anti-infantry', fee: 0.2, w0: { dmg: 1.2, splash: 10 }, text: 'A ball and three buckshot in every cartridge: harder hits, and the shot spreads into the man beside.' },
    { name: 'Foot guards', tag: 'Elite', fee: 0.5, w0: { dmg: 1.3 }, w1: { dmg: 1.3 }, hp: 1.5, text: 'Picked veterans in tall bearskins: steadier volleys, a harder bayonet, and much harder to kill.' }],
  pikeman: [
    { name: 'Pike and shot', tag: 'Ranged', fee: 0.2, add: [{ name: 'Arquebus', type: 'pierce', dmg: 30, pen: 7, range: 95, cd: 3.2, proj: 'bullet' }],
      text: 'Every third man carries an arquebus: a ragged volley before the pikes go in.' },
    { name: 'Corselet pikes', tag: 'Elite', fee: 0.5, w0: { dmg: 1.3, brace: 4 }, hp: 1.5, armor: 2, text: 'Breastplates and steel helmets: much harder to kill, and the pikes meet a charge harder still.' }],
  sharpshooter: [
    { name: 'Telescopic sights', tag: 'Counter-marksman', fee: 0.2, w0: { range: 1.2, dmg: 1.15 }, text: 'A brass telescope along the barrel: the marksmen reach further and one aimed shot drops an enemy marksman.' },
    { name: 'Master marksmen', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35, range: 1.1 }, hp: 1.5, text: 'Veterans with heavy target rifles: harder hits from further away, and better at keeping their heads down.' }],
  grenadier: [
    { name: 'Petards', tag: 'Siege', fee: 0.2, w0: { name: 'Petard', type: 'pen', dmg: 6, pen: 2.7, range: 0.35, cd: 1.3, splash: 0 },
      text: 'Bell-shaped charges carried right up to the target: they blow in gates, walls and iron plate, but the bearer must reach it.' },
    { name: 'Picked grenadiers', tag: 'Elite', fee: 0.5, w0: { dmg: 1.3, range: 1.2 }, hp: 1.5, text: 'The tallest men in the army: they throw further and harder, and take more killing.' }],
  fieldgun: [
    { name: 'Shrapnel shell', tag: 'Anti-infantry', fee: 0.2, w0: { type: 'blast', dmg: 0.45, pen: 0.5, splash: 22 },
      text: 'Hollow shells packed with musket balls that burst over the ranks: splash on infantry far beyond canister range, but no longer an iron-breaker.' },
    { name: 'Twelve-pounders', tag: 'Elite', fee: 0.5, w0: { dmg: 1.4, range: 1.12 }, w1: { dmg: 1.3 }, hp: 1.4, speed: 0.85, text: 'Heavier guns and bigger crews: harder hits from further away, slower to haul.' }],
  cuirassier: [
    { name: 'Lancers', tag: 'Charge', fee: 0.2, w0: { charge: 4, range: 1.3 }, text: 'Lances instead of sabres: the first blow lands from further away and hits x4.' },
    { name: 'Heavy horse', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35 }, hp: 1.5, armor: 1, speed: 0.95, text: 'Bigger horses and a back-and-breast: armor 7, so only firearms, crossbows and pikes get through.' }],
  airship: [
    { name: 'Iron bombs', tag: 'Siege', fee: 0.2, w0: { burn: false, dmg: 1.3, pen: 2.4, splash: 20 }, text: 'Iron-cased bombs instead of fire: they crack walls and iron plate, with a smaller blast.' },
    { name: 'Rigid hull', tag: 'Elite', fee: 0.5, w0: { dmg: 1.2 }, hp: 1.5, speed: 1.2, text: 'A framed hull with more gas cells: faster, tougher, and a bigger bomb load.' }],
  skiff: [
    { name: 'Volley swivels', tag: 'Damage', fee: 0.2, w0: { dmg: 1.4 }, text: 'Seven-barrelled volley guns on the swivels: heavier hits on balloons and airships.' },
    { name: 'Racing skiff', tag: 'Elite', fee: 0.5, w0: { range: 1.15 }, hp: 1.5, speed: 1.2, text: 'A faster, armored skiff whose gunners open fire first.' }],
  surgeon: [
    { name: 'Clean linen', tag: 'Healing', fee: 0.2, ab: { heal: { amt: 1.35 } }, text: 'Boiled linen and a steady supply of splints: every treatment mends more.' },
    { name: 'Regimental surgeon', tag: 'Elite', fee: 0.5, ab: { heal: { amt: 1.35, n: 1.5 } }, hp: 1.5, text: 'A trained surgeon with orderlies: three wounded at a time, and every treatment mends more.' }],
  colours: [
    { name: 'Fifes and bugles', tag: 'Reach', fee: 0.2, ab: { buff: { r: 1.35 } }, text: 'Fifes and bugles carry further: the colours reach a wider circle.' },
    { name: 'Battle honours', tag: 'Elite', fee: 0.5, ab: { buff: { r: 1.3, rof: 1.2, dmg: 1.5 } }, hp: 1.5, text: 'Colours heavy with battle honours: a wider circle, and faster, harder volleys for the troops in it.' }],
  galvanist: [
    { name: 'Voltaic pile', tag: 'Splash', fee: 0.2, w0: { jumps: 3, jumpR: 58, dmg: 1.2 }, text: 'A tall voltaic pile: the arc jumps to one more foe, further and harder.' },
    { name: 'Great battery', tag: 'Elite', fee: 0.5, w0: { dmg: 1.3 }, w1: { dmg: 1.3, cd: 0.85 }, hp: 1.6, text: 'A wagon of Leyden jars and a famed experimenter: stronger arcs and bolts, called down faster.' }],
  // the anti-air escorts (all Ages)
  skygun: [
    { name: 'Burst shells', tag: 'Damage', fee: 0.2, w0: { dmg: 1.4 }, text: 'Shells on a time fuze that burst beside the envelope: heavier hits on balloons, airships and skiffs.' },
    { name: 'Rifled sky guns', tag: 'Elite', fee: 0.5, w0: { dmg: 1.25, range: 1.15 }, hp: 1.5, text: 'Longer rifled barrels and a bigger crew behind a gun shield: they reach further and take more killing.' }],
  flaktrack: [
    { name: 'Tracer belts', tag: 'Damage', fee: 0.2, w0: { dmg: 1.4, pen: 1.5 }, text: 'High-explosive tracer in every belt: heavier hits that tear bombers apart and pierce armored cockpits.' },
    { name: '40 mm autocannon', tag: 'Elite', fee: 0.5, w0: { dmg: 1.3, range: 1.15 }, hp: 1.5, text: 'A heavier gun with a longer reach on an armored mount: it opens fire first and takes more killing.' }],
  adtrack: [
    { name: 'Proximity rounds', tag: 'Damage', fee: 0.2, w0: { dmg: 1.15 }, w1: { dmg: 1.4 }, text: 'Programmable airburst shells and bigger warheads: the cannons hit much harder, the missiles a little.' },
    { name: 'Phased-array radar', tag: 'Elite', fee: 0.5, w0: { dmg: 1.2, range: 1.15 }, w1: { dmg: 1.2 }, hp: 1.5, text: 'A radar that tracks a whole sky at once, and more armor: it fires first and takes more killing.' }],
  hosanna: [
    { name: 'Gloria emitters', tag: 'Damage', fee: 0.2, w0: { cd: 0.7, dmg: 0.9 }, text: 'A second ring of emitters: many more lances in the air, each a little weaker.' },
    { name: 'Choir of the heights', tag: 'Elite', fee: 0.5, w0: { dmg: 1.25, range: 1.1 }, w1: { dmg: 1.2 }, hp: 1.5, text: 'A greater choir and gilded plate: harder lances from further off, and much harder to destroy.' }]
};
// Ships (GEP 2026-12-19, sea buildings): every sea spawner offers two paid loadouts like the land ones. fleet: a support ship's
// repair and spur, field by field (multiplied)
const NAVAL_KITS = {
  // the underwater line
  borer: [
    { name: 'Long augers', tag: 'Anti-armor', fee: 0.2, w0: { dmg: 1.2, pen: 1.5 }, text: 'Longer augers and iron-shod chisels: they bore through thicker hulls.' },
    { name: 'Pearl divers', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35 }, hp: 1.5, speed: 1.1, text: 'Veteran divers who stay down twice as long: quicker in the water, harder work on a hull and much harder to catch.' }],
  divingboat: [
    { name: 'Double charge', tag: 'Anti-armor', fee: 0.2, w0: { dmg: 1.3, pen: 1.4 }, text: 'Twice the powder on the spar: a bigger hole below the waterline.' },
    { name: 'Picked volunteers', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35 }, hp: 1.5, text: 'Volunteers who know their boat: a better-placed charge and a hull braced to take more.' }],
  patrolsub: [
    { name: 'Magnetic pistols', tag: 'Anti-armor', fee: 0.2, w0: { dmg: 1.2, pen: 1.4 }, text: 'Torpedoes that burst under the keel instead of on the plating: they break heavier hulls.' },
    { name: 'Ace commander', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35 }, hp: 1.5, text: 'A commander with a famous tally and a crew to match: deadlier attacks, and a boat that lives through the depth charges.' }],
  huntersub: [
    { name: 'Long-range torpedoes', tag: 'Reach', fee: 0.2, w0: { range: 1.15 }, text: 'Wire-guided torpedoes with bigger fuel tanks: they strike from further off.' },
    { name: 'Quiet-running crew', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35 }, hp: 1.5, text: 'The fleet\'s best submariners on a rafted, silenced hull: deadlier shots and a boat much harder to kill.' }],
  leviathan: [
    { name: 'Far-sung grief', tag: 'Reach', fee: 0.2, w0: { range: 1.15 }, text: 'Longer dirges for its torpedoes: they run further through the deep.' },
    { name: 'Elder reliquary', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35 }, hp: 1.5, text: 'One of the oldest drowned reliquaries, thick with relics: heavier grief and a hull much harder to break.' }],
  // the fighter line
  galley: [
    { name: 'Iron-headed bolts', tag: 'Anti-armor', fee: 0.2, w0: { dmg: 1.2, pen: 1.4 }, text: 'Heavier ballista bolts with iron heads: they punch through stouter planking.' },
    { name: 'Marines', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35 }, hp: 1.5, text: 'Picked oarsmen and armored marines: harder hits and a galley much harder to take.' }],
  frigate: [
    { name: 'Long guns', tag: 'Reach', fee: 0.2, w0: { range: 1.15 }, text: 'Longer barrels and heavier charges: the broadside reaches further.' },
    { name: 'Veteran gun crews', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35 }, hp: 1.5, text: 'Crews that fire three broadsides to the enemy\'s two, on a heavier-timbered hull.' }],
  destroyer: [
    { name: 'Gunnery radar', tag: 'Reach', fee: 0.2, w0: { range: 1.15 }, text: 'A gunnery radar lays the guns: they hit from further off.' },
    { name: 'Battle-hardened crew', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35 }, hp: 1.5, text: 'A crew with a convoy war behind it: faster, surer gunnery and damage control that keeps the ship fighting.' }],
  missilefrigate: [
    { name: 'Extended-range missiles', tag: 'Reach', fee: 0.2, w0: { range: 1.12 }, text: 'Missiles with a bigger booster: they reach ships further off.' },
    { name: 'Top fleet crew', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35 }, hp: 1.5, text: 'The fleet\'s best-drilled crew and an armored citadel: harder hits and a ship much harder to kill.' }],
  psalterfrigate: [
    { name: 'Burning psalms', tag: 'Anti-armor', fee: 0.2, w0: { dmg: 1.2, pen: 1.2 }, text: 'Hotter lances that burn deeper: the heaviest hulls give way sooner.' },
    { name: 'Ordained crew', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35 }, hp: 1.5, text: 'Priest-gunners sworn to the ship: harder lances and a hull much harder to break.' }],
  // the artillery line
  catbarge: [
    { name: 'Pitch pots', tag: 'Fire', fee: 0.2, w0: { dmg: 1.2, burn: true }, text: 'Pots of burning pitch for the onager: ashore they set woods and houses alight.' },
    { name: 'Barge engineers', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35 }, hp: 1.5, text: 'Master engineers lay the onager, and the barge is armored with hides: harder hits and much harder to sink.' }],
  bombketch: [
    { name: 'Heavier mortars', tag: 'Reach', fee: 0.2, w0: { range: 1.15 }, text: 'Bigger mortars on a stronger bed: the bombs land further inland.' },
    { name: 'Master bombardiers', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35 }, hp: 1.5, text: 'Bombardiers who judge the fuse to the second: deadlier bursts from a ketch much harder to sink.' }],
  battleship: [
    { name: 'Spotter planes', tag: 'Reach', fee: 0.2, w0: { range: 1.12 }, text: 'Floatplanes spot the fall of shot: the big guns hit further inland.' },
    { name: 'Veteran crew', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35 }, hp: 1.5, text: 'A crew that has fought the ship for years: heavier salvos and damage control that keeps her afloat.' }],
  arsenalship: [
    { name: 'Long-glide shells', tag: 'Reach', fee: 0.2, w0: { range: 1.12 }, text: 'Shells with a rocket motor: they glide further inland.' },
    { name: 'Picked fire team', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35 }, hp: 1.5, text: 'The best fire-control team in the fleet: deadlier strikes from a ship much harder to kill.' }],
  monitor: [
    { name: 'Resonant choir', tag: 'Reach', fee: 0.2, w0: { range: 1.12 }, text: 'A larger choir sings the guns on: the shells fall further inland.' },
    { name: 'Choirmaster\'s crew', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35 }, hp: 1.5, text: 'The choirmaster sails with it: heavier shells and a hull much harder to break.' }],
  // the support line
  cog: [
    { name: 'Master carpenters', tag: 'Repair', fee: 0.2, fleet: { repair: { amt: 1.4 } }, text: 'More carpenters and a hold full of timber: every patch mends more.' },
    { name: 'Flagship cog', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35 }, hp: 1.5, fleet: { buff: { r: 1.3 } }, text: 'A bigger cog with a herald and veteran crossbowmen: its spur reaches further, it shoots harder and takes much more.' }],
  sloop: [
    { name: 'Shipwrights', tag: 'Repair', fee: 0.2, fleet: { repair: { amt: 1.4 } }, text: 'A gang of shipwrights and spare spars aboard: every repair mends more.' },
    { name: 'Flag sloop', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35 }, hp: 1.5, fleet: { buff: { r: 1.3 } }, text: 'A commodore\'s sloop: its signals carry further, its carronades hit harder and it takes much more.' }],
  corvette: [
    { name: 'Damage-control party', tag: 'Repair', fee: 0.2, fleet: { repair: { amt: 1.4 } }, text: 'Pumps, welders and a trained party: every repair mends more.' },
    { name: 'Escort leader', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35 }, hp: 1.5, fleet: { buff: { r: 1.3 } }, text: 'The escort group\'s leader: its orders reach further, its gun hits harder and it takes much more.' }],
  cmdcruiser: [
    { name: 'Repair teams', tag: 'Repair', fee: 0.2, fleet: { repair: { amt: 1.4 } }, text: 'More damage-control teams and a machine shop: every repair mends more.' },
    { name: 'Fleet flagship', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35 }, hp: 1.5, fleet: { buff: { r: 1.3 } }, text: 'An admiral aboard and a wider data link: it reaches further, hits harder and takes much more.' }],
  sanctumbarque: [
    { name: 'Hospital choir', tag: 'Repair', fee: 0.2, fleet: { repair: { amt: 1.4 } }, text: 'More menders and a larger choir: every repair mends more.' },
    { name: 'Cardinal\'s barque', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35 }, hp: 1.5, fleet: { buff: { r: 1.3 } }, text: 'A cardinal sails with it: its blessing reaches further, its broadside burns harder and it takes much more.' }],
  // the carriers (wingN: aircraft added to whichever air wing it flies)
  fleetcarrier: [
    { name: 'Armored flight deck', tag: 'Protection', fee: 0.2, hp: 1.4, text: 'An armored flight deck over the hangar: bombs that would close a wooden deck burst on the steel.' },
    { name: 'Deck park', tag: 'Elite', fee: 0.5, wingN: 1, hp: 1.15, text: 'Aircraft parked on deck as well as below, on a longer hull: one more in the air wing.' }],
  supercarrier: [
    { name: 'Composite deck armor', tag: 'Protection', fee: 0.2, hp: 1.4, text: 'Composite plating and a spaced hull: missiles that would cripple it burst short.' },
    { name: 'Extra squadron', tag: 'Elite', fee: 0.5, wingN: 1, hp: 1.15, text: 'A fuller hangar and a fourth catapult crew: one more aircraft in the air wing.' }],
  basilicacarrier: [
    { name: 'Warded nave', tag: 'Protection', fee: 0.2, hp: 1.4, text: 'Wards graven along the nave: the hull shrugs off what would break it.' },
    { name: 'Reliquary hangar', tag: 'Elite', fee: 0.5, wingN: 1, hp: 1.15, text: 'A second reliquary opened as a hangar: one more aircraft in the air wing.' }]
};
Object.assign(KITS, NAVAL_KITS);
const KIT_MUL = { dmg: 1, pen: 1, range: 1, cd: 1 }; // weapon fields a loadout multiplies; it sets every other field
const kitFee = (U, x) => Math.max(5, Math.round(U.cost * x.fee / 5) * 5); // Material per unit sent, rounded to 5
function kitWeapon(w, m, age) {
  const c = Object.assign({}, w);
  for (const f in m) c[f] = KIT_MUL[f] ? w[f] * m[f] : m[f];
  if (m.splash) growBlast(c, age);
  if (c.type !== 'aa' && !c.spell) delete c.air; // the anti-air rule holds for loadouts too: only anti-air weapons reach aircraft
  return c;
}
// What a loadout says it does, worked out from its numbers (so the text stays true when the numbers are tuned).
const kpc = v => (v >= 0 ? '+' : '−') + Math.round(Math.abs(v) * 100) + '%';
const KIT_AB = { heal: 'heals', mass: 'mass heals', guard: 'barriers', revive: 'revives', buff: 'aura', ward: 'ward' };
const KIT_ABF = { amt: '', r: ' radius', rof: ' fire rate', dmg: ' damage', rng: ' range', dr: ' protection', hp: ' health', cd: ' cooldown' };
function kitLines(U, x, V) {
  const o = [];
  U.weapons.forEach((w, i) => {
    const m = x['w' + i]; if (!m) return;
    const v = V.weapons[i], p = [];
    if (m.type) p.push(`${TYPES[w.type]} → ${TYPES[m.type]}`);
    if (m.dmg) p.push('damage ' + kpc(m.dmg - 1));
    if (m.cd) p.push('fire rate ' + kpc(1 / m.cd - 1));
    if (m.pen) p.push(`pen ${+w.pen.toFixed(0)} → ${+v.pen.toFixed(0)}`);
    if (m.range) p.push('range ' + kpc(m.range - 1));
    if (m.splash) p.push(w.splash ? `blast radius ${Math.round(w.splash)} → ${Math.round(v.splash)}` : `blast radius ${Math.round(v.splash)}`);
    if (m.burn && !w.burn) p.push('sets cover alight');
    if (m.brace) p.push(`x${m.brace} against cavalry`);
    if (m.charge) p.push(`charge x${m.charge}`);
    if (m.vsInf != null && (w.vsInf || 1) !== m.vsInf) p.push('full damage on infantry');
    if (m.jumps) p.push(`jumps ${w.jumps} → ${m.jumps}`);
    if (m.jumpR) p.push(`jump reach ${w.jumpR} → ${m.jumpR}`);
    if (m.radius) p.push(`radius ${w.radius} → ${m.radius}`);
    if (m.cleave) p.push(`sweep ${w.cleave} → ${m.cleave}`);
    o.push(`${w.name}: ${p.join(', ')}`);
  });
  for (const a of V.weapons.slice(U.weapons.length)) o.push(`Adds ${a.name}: ${TYPES[a.type]}, ${a.splash ? 'blast radius ' + Math.round(a.splash) + ', ' : ''}range ${a.range}`);
  const abName = (a, f) => KIT_AB[a] + (f in KIT_ABF ? KIT_ABF[f] : ' ' + f);
  for (const a in Object.assign({}, x.ab, x.abAdd)) for (const f in Object.assign({}, (x.ab || {})[a], (x.abAdd || {})[a])) {
    const was = U.abil[a][f] || 0, now = V.abil[a][f];
    if (f === 'n') o.push(`${KIT_AB[a]}: ${was} → ${now} at a time`);
    else if (a === 'buff' && f !== 'r') o.push(`${abName(a, f)} ${kpc(was)} → ${kpc(now)}`); // a banner's bonuses are shares already
    else if (a === 'revive' && f === 'hp') o.push(`revived at ${Math.round(was * 100)}% → ${Math.round(now * 100)}% health`);
    else o.push(`${abName(a, f)} ${kpc(now / was - 1)}`);
  }
  if (x.hp) o.push('health ' + kpc(x.hp - 1));
  if (x.armor) o.push(`armor ${U.armor} → ${V.armor}`);
  if (x.speed) o.push('speed ' + kpc(x.speed - 1));
  if (x.sortie) o.push(`${x.sortie} bombs in line per sortie (was ${U.sortie})`);
  if (x.wingN) o.push(`air wing +${x.wingN} aircraft`);
  for (const a in x.fleet || {}) for (const f in x.fleet[a]) o.push((a === 'repair' ? (f === 'amt' ? 'repairs' : 'repair ' + f) : f === 'r' ? 'fleet spur reach' : 'fleet spur ' + (KIT_ABF[f] || f).trim()) + ' ' + kpc(x.fleet[a][f] - 1));
  return o.map(l => l[0].toUpperCase() + l.slice(1));
}
// Race units take the loadouts of the Humanity unit in their role (def.base); the third choice carries the race's own name.
// Where one fights hand to hand and the Humanity unit shoots (or the other way round) it gets a plain pair instead.
const RACE_ELITE = { orc: ['Blooded veterans', 'The warband\'s scarred veterans'], elf: ['Elder kin', 'Elders of the kindred, centuries in the field'],
  dwarf: ['Clan veterans', 'Greybeards of the clan in the best rune-steel'] };
const PLAIN_KITS = {
  melee: [{ name: 'Heavy blades', tag: 'Anti-armor', fee: 0.2, w0: { pen: 1.4 }, text: 'Heavier, better-forged weapons: blows bite through armor.' },
    { name: 'Picked veterans', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35, pen: 1.3 }, hp: 1.5, text: 'Picked fighters in the best armor there is: harder blows and much harder to kill.' }],
  shot: [{ name: 'Long shots', tag: 'Reach', fee: 0.2, w0: { range: 1.15 }, text: 'Better sights and heavier charges: they hit from further away.' },
    { name: 'Picked marksmen', tag: 'Elite', fee: 0.5, w0: { dmg: 1.35 }, hp: 1.5, text: 'Picked marksmen in the best armor there is: harder hits and much harder to kill.' }]
};
for (const key in UNITS) {
  const U = UNITS[key], B = U.race && U.base && UNITS[U.base];
  if (!B || KITS[key] || U.commander) continue;
  const m = !!(U.weapons[0] && U.weapons[0].melee), same = m === !!(B.weapons[0] && B.weapons[0].melee);
  const list = same ? KITS[U.base] : !U.support && PLAIN_KITS[m ? 'melee' : 'shot'];
  const E = RACE_ELITE[U.race];
  if (list) KITS[key] = list.map(x => x.tag === 'Elite' && E ? Object.assign({}, x, { name: E[0], text: E[1] + ': better arms and much harder to kill.' }) : x);
}
// Loadouts multiply range too: artillery pieces take ARTY_RANGE_K of the gain
function artyKit(U, x) {
  if (!isArty(U)) return x;
  const o = Object.assign({}, x);
  U.weapons.forEach((w, i) => { const m = x['w' + i]; if (w.minRange && m && m.range > 1) o['w' + i] = Object.assign({}, m, { range: 1 + (m.range - 1) * ARTY_RANGE_K }); });
  return o;
}
// Each loadout becomes a unit of its own (the same unit with the changes made), built once at load: UNITS[key].kits[0] is the
// second choice, [1] the third. A unit sent out in it simply has it as its def, so combat, the AI and the view need nothing new.
for (const key in KITS) {
  const U = UNITS[key]; if (!U) continue; // a unit another branch has not added yet
  U.kits = KITS[key].map((x0, i) => {
    const x = artyKit(U, x0);
    const fee = kitFee(U, x), V = Object.assign({}, U, { cost: U.cost + fee, kit: i + 1, kitName: x.name });
    delete V.kits;
    V.weapons = U.weapons.map((w, j) => x['w' + j] ? kitWeapon(w, x['w' + j], U.age) : w);
    if (x.add) V.weapons = V.weapons.concat(x.add.map(a => { const w = Object.assign({}, a); scaleW(w); return kitWeapon(growBlast(w, U.age), {}); }));
    if (x.hp) V.hp = U.hp * x.hp;
    if (x.speed) V.speed = U.speed * x.speed;
    if (x.armor) V.armor = U.armor + x.armor;
    if (x.sortie) V.sortie = x.sortie;
    if (x.wingN) V.wingN = (U.wingN || 0) + x.wingN;
    if (x.fleet) { V.fleet = {}; for (const a in U.fleet) V.fleet[a] = Object.assign({}, U.fleet[a]); for (const a in x.fleet) for (const f in x.fleet[a]) V.fleet[a][f] *= x.fleet[a][f]; }
    if (x.ab || x.abAdd) {
      V.abil = {}; for (const a in U.abil) V.abil[a] = Object.assign({}, U.abil[a]);
      for (const a in x.ab || {}) for (const f in x.ab[a]) V.abil[a][f] = (V.abil[a][f] || 0) * x.ab[a][f];
      for (const a in x.abAdd || {}) for (const f in x.abAdd[a]) V.abil[a][f] = (V.abil[a][f] || 0) + x.abAdd[a][f];
    }
    return { tier: i + 1, name: x.name, tag: x.tag, text: x.text, fee, def: V, lines: kitLines(U, x, V) };
  });
}
// One form for every kind of unit and building, and one for every weapon: all the fields any of them has, in one order, unset where
// it has none. The tables above give each only what it needs. To the JavaScript engine that made over a hundred forms (see `records`),
// and a battle looked up every number of a unit or a weapon the slow way. So the tables hold these from here on; what is written
// above keeps no hold of the old ones. A kind added further down still works, it is only slower to read.
function inForm(list) { // -> what gives a thing the form they all share
  const keys = [...new Set(list.flatMap(o => Object.keys(o)))], blank = JSON.parse('{' + keys.map(k => JSON.stringify(k) + ':0').join() + '}');
  for (const k of keys) blank[k] = undefined;
  return o => ({ ...blank, ...o });
}
const ALL_DEFS = [UNITS, BUILDINGS].flatMap(T => Object.values(T)).flatMap(d => [d, ...(d.kits || []).map(k => k.def)]);
const defForm = inForm(ALL_DEFS), gunForm = inForm(ALL_DEFS.flatMap(d => [...(d.weapons || []), ...(d.ap || [])]).concat(Object.values(HQ_GUN)));
{
  const done = new Map(), once = (o, make) => { if (!done.has(o)) done.set(o, make(o)); return done.get(o); };
  const gun = w => once(w, () => { const n = gunForm(w); if (w.he) n.he = gun(w.he); return n; });
  const def = d => once(d, () => {
    const n = defForm(d);
    if (d.weapons) n.weapons = d.weapons.map(gun);
    if (d.ap) n.ap = d.ap.map(gun);
    if (d.kits) n.kits = d.kits.map(k => ({ ...k, def: def(k.def) }));
    return n;
  });
  for (const T of [UNITS, NAVAL_UNITS, BUILDINGS, LINE_WORKS, NAVAL_BUILDINGS, FAITH_B, NAVY_B, WAR_B]) for (const k in T) T[k] = def(T[k]);
  for (const a in HQ_GUN) HQ_GUN[a] = gun(HQ_GUN[a]);
}
// The loadout a unit kind offers at a choice (1: second, 2: third), or null.
function kitOf(key, tier) { const U = UNITS[key]; return tier > 0 && U && U.kits ? U.kits[tier - 1] || null : null; }
// The loadouts a building offers: only spawners (not scouts, strike wings or the HQ).
function kitsOf(b) { const U = b && b.def && b.def.cat === 'spawner' && UNITS[b.def.unit]; return U && U.kits ? U.kits : null; }
// Player order: send this spawner's units as is (0) or in its second (1) or third (2) loadout.
function setKit(s, side, b, tier, ai) {
  if (!b || !b.alive || b.pl !== side || b.hq) return 'That building is gone';
  if (!kitsOf(b)) return 'This building has no loadouts';
  tier = tier | 0;
  if (tier < 0 || tier > kitsOf(b).length) return 'No such loadout';
  b.kit = tier; b.kitAi = !!ai; // the AI only ever changes a choice it made itself
  b.kitShort = undefined;
  return null;
}
// Player order: load this artillery emplacement with HE ('he') or armor-piercing ('ap') rounds. Free, any time; it looks for a
// target anew and its reload runs on.
function setShells(s, side, b, kind, ai) {
  if (!b || !b.alive || b.pl !== side || b.hq) return 'That building is gone';
  if (!b.def.ap) return 'Only defensive artillery has a choice of rounds';
  if (kind !== 'he' && kind !== 'ap') return 'No such round';
  if (kind !== (b.shells || 'he')) { b.weapons = roundsOf(b.def, kind); for (const st of b.ws) { st.target = null; st.retarget = 0; } }
  b.shells = kind; b.shellsAi = !!ai; // the AI only ever changes a choice it made itself
  return null;
}
// At spawn: the loadout this unit goes out in, paid now. Short of Material, it goes out as is (and the building says so).
function kitFor(s, b) {
  const x = b.kit && s.mode === 'match' ? kitOf(b.def.unit, b.kit) : null;
  if (!x) return 0;
  const P = s.players[b.pl];
  if (P.mat < x.fee) {
    if (!(s.t - b.kitShort < 6)) text(s, b.x, b.y - 34, 'Low Material: sent as is', '#e8a36a', 1.4, 9).own = b.side;
    b.kitShort = s.t;
    return 0;
  }
  P.mat -= x.fee;
  b.kitShort = undefined; // b.kitShort: when the last unit went out as is for want of Material (the panel warns until one is paid)
  b.kitPaid = (b.kitPaid || 0) + x.fee;
  return b.kit;
}

// ---------- units ----------
function spawnUnit(s, pl, key, x, y, lvl, kit) { // pl: the owner (the side, on the lane); kit: 1 or 2 sends it in that loadout (kitFor has paid for it)
  const K = kitOf(key, kit), d = K ? K.def : UNITS[key], P = s.players[pl], side = P ? P.side : pl & 1;
  const m = s.mode === 'match' ? modsFor(P, d.cls, isArty(d), d.commander === 'champion', isMelee(d)) : modsFor({ mods: emptyMods() }, d.cls);
  const lv = 1 + SPAWN_LV * ((lvl || 1) - 1);
  const hp = d.hp * m.hp * lv * (d.raid && s.mode === 'match' && P ? 1 + P.mods.strikeEvade : 1); // strategic bombers: the strike doctrine
  const u = Object.assign(unitRecord(), { id: s.nextId++, kind: 'unit', side, pl, key, def: d, x: x != null ? x : (side === 0 ? BASE_W : W - BASE_W),
    y: y != null ? y : MID - 135 + s.rand() * 270, r: d.r, age: d.age, cls: d.cls, armor: d.armor, tough: toughOf(m.armor), rangeMult: m.range, lvl: lv, spd: d.speed * m.speed, rof: m.rof, // no y given (sandbox, tests): the middle 270 of the lane, the old 7-row band, so duels stay as close
    fly: !!d.fly, arty: isArty(d), hp, maxHp: hp, alive: true, incoming: 0, weapons: d.weapons, ws: d.weapons.map(() => weaponState(s.rand() * 0.5)),
    charged: false, ammo: d.ammo != null ? d.ammo : d.sortie, fuel: d.fuel, cost: d.cost, homeX: x, homeY: y, face: side === 0 ? 1 : -1, moving: true, plane: !!d.fly && d.look !== 'heli' && !d.hover, alt: d.fly ? ALT * 1.15 : 0 });
  // island map: every unit marches on one of the two enemy bases, in turn, so each player's army splits in half (goalHQ)
  if (P && s.players.length > 2) { const foes = teamOf(s, 1 - side), n = P.sent = (P.sent || 0) + 1; u.goal = foes[n % foes.length].id; }
  if (d.commander && s.mode === 'match' && P) fitCommander(s, u);
  if (d.shield) { fitVeil(u); u.shT = -99; }
  if (d.sea) { u.sea = true; if (d.sub) u.sub = true; u.hx = side === 0 ? 1 : -1; u.hy = 0; if (u.arty && s.mode === 'match' && P && P.mods.shipAcc) u.acc = P.mods.shipAcc; } // ships and submarines (shipStep); acc: the navy's spotters
  s.units.push(u);
  return u;
}
// How far out a sea defense spots ships on the open water, and the submarines its sonar has found: to the end of its longest gun
// (GEP 2026-12-25). Until then it saw no further than any building, 190, less than most ships' guns reach: it stood silent under
// fire from ships it could have hit.
const seaPost = b => b.kind === 'building' && b.def.sea && b.def.cat === 'defense' && !!b.weapons && b.cons == null;
function seaWatch(b) { let r = 0; for (const w of b.weapons) r = Math.max(r, rangeOf(b, w)); return r + b.r; }
function sightOf(o) {
  if (o.def.sight) return o.def.sight;
  if (o.kind === 'building') return o.hq ? 260 : 190;
  const r = o.weapons.length ? Math.max(...o.weapons.map(w => w.range)) : 100;
  return Math.min(260, Math.max(140, r + 60));
}

// Lethality (GEP 2026-12-16, "units must die a lot faster and be replenished"): unit-on-unit hits deal LETHAL times their
// damage, so armies trade and refill instead of piling up at the unit cap. Defenses, the HQ and damage to buildings keep their
// numbers, so defenses still beat units of the same cost. By the target's Age: Ages 1-2 already trade fast, the higher-end units
// are the ones that piled up. Every Age 3-4 pair scales the same, so counters hold; the Pulse and Anchorite thunderbolts were
// trimmed (75 -> 68, 190 -> 186) so one bolt still does not kill a fire team or Litany gunner (counter-matrix).
const LETHAL = [1, 1, 1, 1, 1.3, 1.5];
// Armor bonuses (doctrines, perks, faiths: "+25% armor") make a unit or defense TOUGHER, they do not raise the armor that
// penetration is measured against. Raising it used to push a unit past what its own counter could pierce, and the counter's
// damage fell 20-fold (P drops from 1 to 0.05 at the threshold): stacked Age 3-4 tanks and infantry took no damage at all.
// Now +X% armor means 1 / (1 + ARMOR_K * X) of the damage taken: +25% -> 11% less, +60% -> 23% less, never immune.
// Flat armor from a paid loadout (Barded destriers: armor 6) still counts against penetration: that is the kit's purpose.
const ARMOR_K = 0.5;
function toughOf(mult) { return mult === 1 ? 1 : 1 / Math.max(0.5, 1 + ARMOR_K * (mult - 1)); }
// Fighting for their home (GEP 2026-12-21, the first rule against snowballing): the open field between the two building lines
// splits in four, and the quarter next to a side's base, with the base behind it, is that side's home. A unit standing there
// fights for its home and gets its race's buff (races.js RACES[race].home): Humanity +25% damage, Orcs +25% health, Elves +25%
// attack speed, Dwarves +50% armor. The armor is toughness like every armor bonus (toughOf), added to the unit's own armor
// bonuses before it turns into less damage: 20% less on a bare dwarf, less on top of stacked armor, never immune, and it never
// raises the armor that penetration is measured against. An army that pushes into the enemy's home meets a stronger defender,
// so a side that is winning cannot simply roll on into the base. Matches only: duels and benches stay as they were.
// It is measured from where the building land ends (the front of the wall ground, FRONT_X; HOME_FROM for the views and tests).
// HOME_PAD: a unit that steps back out keeps the buff for this much further, so one standing on the line does not flicker.
const HOME_FRAC = 0.25, HOME_PAD = 12;
function homeEdge(side) { const x = FRONT_X + HOME_FRAC * (W - 2 * FRONT_X); return side === 0 ? x : W - x; }
// Healing over time (a share of max health a second) keeps its pace in the buff's own terms: an Orc heals by its health before
// the buff, a Dwarf heals as much less as it takes less damage. So both buffs are worth exactly +25% life, and no amount of
// healing stacked on top can turn a unit that dies into one that out-heals whatever is killing it (tools/home-check.js).
function homeHeal(u) { return (u.homeTough || 1) / (u.homeHp || 1); }
function homeFx(s, u) { const P = s.players[plOf(u)]; return P ? (RACES[raceOf(P)] || {}).home : null; }
const HOME_FIELDS = ['homeDmg', 'homeRof', 'homeTough', 'homeHp'];
function homeTick(s) {
  const e = [homeEdge(0), homeEdge(1)];
  for (const u of s.units) {
    if (!u.alive) continue;
    const fx = homeFx(s, u);
    if (!fx) continue;
    const on = (u.side === 0 ? u.x - e[0] : e[1] - u.x) <= (u.home ? HOME_PAD : 0);
    if (on === !!u.home) continue;
    if (on) {
      u.home = true;
      if (fx.dmg) u.homeDmg = 1 + fx.dmg;
      if (fx.rof) u.homeRof = 1 + fx.rof;
      if (fx.armor) { const a = modsFor(s.players[plOf(u)], u.cls, u.arty, u.def.commander === 'champion').armor; u.homeTough = toughOf(a + fx.armor) / toughOf(a); }
      if (fx.hp) { u.homeHp = 1 + fx.hp; u.maxHp *= u.homeHp; u.hp *= u.homeHp; }
    } else {
      if (u.homeHp) { u.maxHp /= u.homeHp; u.hp /= u.homeHp; }
      u.home = false; for (const k of HOME_FIELDS) if (u[k]) u[k] = 0; // (never deleted: a unit that loses a field is slower to read from then on)
    }
  }
}
// Per-hit damage with its full breakdown. Used by combat, targeting, tooltips and the AI.
function damage(att, w, t) {
  return dealt(att, w, t) ? { dmg: HIT[0], mult: HIT[1], m: HIT[2], P: HIT[3], G: HIT[4], tr: HIT[5] } : { dmg: 0, mult: 0, m: 0, P: 0, G: 1, tr: 1, noReach: true };
}
// The same into HIT (dmg, mult, m, P, G, tr), for whoever asks thousands of times a second; false: the weapon does not reach such a target.
const HIT = new Float64Array(6);
function dealt(att, w, t) {
  if (t.cls === 'air' ? !w.air : w.airOnly) return none();
  // the sea (GEP 2026-12-19): only naval guns, torpedoes and aircraft reach a ship, only anti-submarine weapons a submarine, and a
  // naval gun that cannot reach the land still hits the sea buildings on the shore
  if (t.cls === 'ship' ? !(w.sea || w.strike) : t.cls === 'sub' ? !(w.asw || w.strike || w.deep) : t.seaMid ? !(w.sea || w.strike) : w.seaOnly && !(t.def && t.def.sea)) return none();
  const H = w.he && t.cls === 'str' ? w.he : w; // an armor-piercing artillery round only punches a hole in a building: an HE round's hit
  const m = MATRIX[H.type][t.cls];
  const pen = H.pen * (att.penMult || 1);
  const armor = t.cls === 'ship' && w.proj === 'bomb' ? t.armor * DECK_K : t.armor; // a bomb hits a ship from above, on the deck
  let P = pen >= armor ? 1 : 0.05 * ipow(pen / armor, 2);
  if (t.wall) P = Math.max(P, 0.12); // any soldier can hack, dig or blast through a wall in time
  const gap = t.age - att.age;
  const G = gap > 0 ? ipow(AGE_OLD, gap) : gap < 0 ? ipow(AGE_NEW, -gap) : 1;
  let tr = 1;
  if (w.brace && t.cls === 'cav') tr *= w.brace;
  if (w.vsInf && (t.cls === 'inf' || t.cls === 'hinf')) tr *= w.vsInf; // guided anti-tank missiles are wasted on dispersed infantry
  if (t.cover < 1 && !w.melee && !w.sky) tr *= w.type === 'blast' ? (1 + t.cover) / 2 : t.cover; // soldiers in woods, houses or ruins (terrain.js); lightning from the sky ignores it
  if (t.tough) tr *= t.tough; // armor doctrines, perks and faiths: tougher, never immune
  if (t.homeTough) tr *= t.homeTough; // Dwarves fighting for their home (homeTick)
  if (t.def && t.def.stout) tr *= t.def.stout; // Dwarves: stout, 8% less damage from everything
  const mult = m * P * G * tr;
  HIT[0] = (H === w ? w.dmg : w.dmg / w.heK) * mult * (att.dmgMult || 1) * (t.cls === 'air' && att.airMult || 1) * (att.unit && t.kind === 'unit' ? LETHAL[t.age] || 1 : 1) * (att.bldK && t.kind === 'building' ? 1 + att.bldK : 1) * (att.vs ? warVs(att.vs, t) : 1); // bldK: a champion's Wall-breaker
  HIT[1] = mult; HIT[2] = m; HIT[3] = P; HIT[4] = G; HIT[5] = tr; return true;
}
function none() { HIT[0] = HIT[1] = HIT[2] = HIT[3] = 0; HIT[4] = HIT[5] = 1; return false; }
function attOf(s, u) {
  const bk = u.bf ? 1 + u.bf.dmg : 1; // a Radio team's fire orders
  if (s.mode !== 'match') return { age: u.age, dmgMult: bk * (u.homeDmg || 1), penMult: 1, unit: u.kind === 'unit' }; // (homeDmg: only tests set it here)
  const pl = plOf(u); // the attacker's player: its doctrines and perks, and who gets the kill (hurt)
  const M = s.players[pl].mods;
  if (u.kind !== 'unit') return warAtt(s, u, { age: u.age, dmgMult: (u.def.cat === 'defense' && !u.def.shield && !u.def.abm ? 1 + 0.3 * (u.level - 1) : 1) * defDmgOf(s, pl) * (u.def.sea && u.def.cat === 'defense' ? 1 + M.seaDef : 1), penMult: 1, airMult: 1 + M.defAir, pl }); // seaDef: the navy's coastal doctrine
  const m = modsFor(s.players[pl], u.cls, u.arty, u.def.commander === 'champion', isMelee(u.def)), au = u.auraT > s.t ? u.aura : null, hx = u.hx;
  const att = { age: u.age, dmgMult: m.dmg * u.lvl * (au ? 1 + au.dmg : 1) * bk * (u.homeDmg || 1) * (u.def.raid ? 1 + M.strikeDmg : 1), penMult: m.pen * (au && au.pen ? 1 + au.pen : 1), airMult: u.sea ? 1 + M.seaAir : 1, unit: true, pl }; // homeDmg: Humanity fighting for its home; raid: a strike's bombers; seaAir: the navy's fleet anti-air
  if (u.dreadT > s.t) att.dmgMult *= 1 - u.dread; // a Dread banner or a champion's Terror nearby
  if (u.def.commander) { // hero upgrades and talents (fitCommander)
    if (hx) { att.dmgMult *= 1 + hx.dmg; att.penMult *= 1 + hx.pen; }
    if (u.stand && u.hp < u.maxHp * u.stand) att.dmgMult *= 1.4; // Last stand
    if (u.siegeK) att.bldK = u.siegeK; // Wall-breaker
    if (u.leech) att.hero = u; // Bloodthirst
  }
  return warAtt(s, u, att); // the player's war doctrine
}
function rangeOf(u, w) { return w.melee ? w.range : w.range * (u.rangeMult || 1) * (u.highK || 1) * (u.bf ? 1 + u.bf.rng : 1) * (u.wG || 1); } // highK: standing on a hill; bf.rng: a Drone operator's spotting
function altOf(o) { return o.fly ? (o.alt != null ? o.alt : ALT) : 0; }
function dist(a, b) { return hyp(a.x - b.x, a.y - b.y); }
// edge-to-edge gap; a wall is a segment across the lane (46 tall), not a point
function gapTo(u, t) { return t.wall ? hyp(u.x - t.x, Math.max(0, Math.abs(u.y - t.y) - 21)) - 17 - u.r : dist(u, t) - t.r - u.r; }
function visible(s, side, o) { return (!o.sub || o.det || o.side === side) && (!s.fog || s.vis[side].has(o.id)); } // a submarine only once found (sonarTick)
function enemiesOf(s, side) { // earthworks, wire and traps cannot be targeted (line works: only blasts wear them down)
  return { units: s.units.filter(u => u.alive && u.side !== side && visible(s, side, u)), blds: s.buildings.filter(b => b.alive && b.side !== side && visible(s, side, b) && !(b.def.line && !b.def.ward)) };
}
// hand to hand: is this foe worth a blow (for a fighter who cannot get at the one he chose: terrain.js, plan)
function canStrike(s, u, e) { return !e.fly && visible(s, u.side, e) && e.incoming < e.hp && dealt(attOf(s, u), u.weapons[0], e) && HIT[0] / e.maxHp >= 0.002; }
const THREAT_TOP = 1.6; // threatOf is never more than this times the foe's price (and never less than 1)
function threatOf(e, me) {
  let canHurt = 0;
  if (e.weapons) for (const w of e.weapons) if (dealt(e, w, me)) canHurt = Math.max(canHurt, Math.min(2, HIT[1]));
  let base = e.cost * (0.4 + 0.6 * canHurt);
  if (e.def && e.def.support) base *= 0.5; // healers and banner bearers: worth a strike when in reach, but nobody turns his back on a soldier to chase one
  if (e.kind === 'building') base = stakeOf(e, base) * (e.weapons ? 0.6 : 0.25);
  return Math.max(1, base);
}
function shipSeen(foes) { if (foes.ship == null) foes.ship = foes.units.some(e => e.cls === 'ship'); return foes.ship; } // an enemy ship in sight (worked out once a step)
// pickTarget's foes in reach: their place in the lists (units, then buildings), how far off their edge is, what they are worth in plain sight
let PICK_O = new Int32Array(256), PICK_D = new Float64Array(256), PICK_W = new Float64Array(256);
function pickTarget(s, u, wi, foes) {
  const w = u.weapons[wi], st = u.ws[wi];
  // units look out to AGGRO and walk into range; a building cannot move, so it only considers what is already in its range
  // (an anti-air escort watches the sky a little beyond its reach, and moves up to meet what it sees: escortSpot)
  const reach = u.kind === 'building' || u.crewOf ? rangeOf(u, w) + u.r : wi === 0 ? Math.max(w.melee ? 0 : rangeOf(u, w) + (u.def && u.def.escort ? ESC.watch : 0) + (u.sea && w.minRange ? SHORE_SEEK : 0), s.mode === 'sandbox' ? 3000 : AGGRO) : rangeOf(u, w); // (an artillery ship sails in to the shore for a target a little out of its reach)
  const cur = st.target && st.target.alive ? st.target : null;
  const wr = wi === 0 && u.carrier != null ? WING_R[u.wingK] || AGGRO : 0; // a carrier's aircraft: what comes within its wing's reach of the carrier (carrierTick)
  const wide = !wr && wi === 0 && HAS_SEA && bombs(u) && shipSeen(foes); // a bomber looks out over the sea too, with ships about
  const out = wr || (wide ? Math.max(SEA_SEEK, reach) : reach);
  const ux = wr ? u.cx : u.x, uy = wr ? u.cy : u.y;
  // Big armies (GEP 2026-12-18; caps doubled 2026-12-25; written out 2026-12-26). First those in reach are gathered, from the step's
  // foe lists laid out by x. Then they are weighed, the target it has first: most others could not be worth as much even in plain
  // sight, and are passed over. Last, those that could are looked at, the most promising first: is there cover or a veil in the
  // way, which only takes from what they are worth. The pick is what a plain look through the lists, units and then buildings,
  // comes to: the foe worth the most, and of equals the one that stands first there.
  const units = foes.units, blds = foes.blds, nu = units.length; let m = 0, at = -1;
  for (let part = u.def && u.def.raid ? 1 : 0; part < 2; part++) {
    const list = part ? blds : units, n = list.length, ix = part ? foes._blds || (foes._blds = xOrder(blds)) : foes._units || (foes._units = xOrder(units));
    const { ord, xs, ys, rs } = ix, lim = out + 1 + (part || !foes.mv ? 0 : foes.mv.d + foes.mv.y), lo = ux - lim - ix.rMax, hi = ux + lim + ix.rMax; // (foes.mv: how far one may have moved since they were laid out)
    let i = 0, i1 = n;
    while (i < i1) { const mid = (i + i1) >> 1; if (xs[mid] < lo) i = mid + 1; else i1 = mid; }
    for (; i < n; i++) {
      if (xs[i] > hi) break;
      const ax = xs[i] - ux, ay = ys[i] - uy, far = lim + rs[i]; if (ax * ax + ay * ay > far * far) continue;
      const o = ord[i], e = list[o], ox = e.x - ux, oy = e.y - uy, d = Math.sqrt(ox * ox + oy * oy) - e.r;
      if (d > out || (w.minRange && d < w.minRange)) continue;
      if (m === PICK_O.length) { const go = new Int32Array(m * 2), gd = new Float64Array(m * 2); go.set(PICK_O); gd.set(PICK_D); PICK_O = go; PICK_D = gd; PICK_W = new Float64Array(m * 2); }
      if (e === cur) at = m;
      PICK_O[m] = part ? nu + o : o; PICK_D[m++] = d;
    }
  }
  let best = null, bs = 0, bo = -1, left = 0; // bo: where the best one stands in the lists; left: how many are still to be looked at
  const att = m ? attOf(s, u) : null, odds = u.sea || u.kind === 'building', per = w.melee ? 60 : wide ? SEA_SEEK : 250, nv = !m || w.melee || w.proj === 'bomb' || w.proj === 'torpedo' ? 0 : veilsFacing(s, u);
  const look = (o, d, e, sc) => { // what is it worth from here, and is that more than the best so far?
    if (s.map) sc *= sightK(s, u, wi, w, e, d); // hidden behind a hill, a house or deep woods (line of sight)
    if (nv && (sc > bs || (sc === bs && o < bo))) { const v = veilFacing(s, u, nv, e); if (v && v !== e) sc *= VEIL_PICK; } // under an enemy veil this shot would only wear the veil down (a Colossus' own veil is part of it: worth wearing down)
    if (sc > bs || (sc === bs && o < bo)) { bs = sc; best = e; bo = o; }
  };
  for (let k = at < 0 ? 0 : -1; k < m; k++) {
    if (k === at) continue; // (had his turn as the first)
    const c = k < 0 ? at : k, o = PICK_O[c], d = PICK_D[c], e = o < nu ? units[o] : blds[o - nu];
    if (w.proj === 'torpedo' && torpBlock(s, u, e)) continue; // no open water all the way: a torpedo cannot reach it from here
    if (e.incoming >= e.hp) continue; // already doomed (below)
    dealt(att, w, e); const hit = HIT[0];
    // cannot hurt it: ignore and move on (buildings only count as immune when the hit cannot penetrate, so armies never idle next to a base)
    if (hit <= 0 || (e.kind === 'building' ? HIT[3] < 0.02 : hit / e.maxHp < 0.002)) continue;
    // already doomed: shots in flight (round 8) plus the next salvo of weapons locked on it that land before this one
    // (round 13) will kill it, so spend this shot on something else
    const com = e.locks ? committed(e, st, etaOf(u, w, st, e)) : e.incoming, doomed = com >= e.hp;
    const rem = doomed ? Math.max(1, e.hp - e.incoming) : Math.max(1, e.hp - com);
    // inaccurate guns prefer targets they are likely to hit; a bomber weighing the army against ships counts no more than what is
    // left of a target (a bomb that would kill a rifleman five times over is worth one rifleman, or no ship would ever be picked),
    // and so does a gun loaded with armor-piercing rounds (lead), which keeps them for armor while there is any in reach
    const worth = (wide || w.lead ? Math.min(hit, rem) : hit) * (odds ? hitChance(u, w, e) : 1) / w.cd, away = 1 + Math.max(0, d) / per;
    // a foe that could not beat the best so far even as the greatest threat there is (THREAT_TOP) is passed over before its threat
    // is worked out; all that follows can only add the factors in this line
    if (Math.max(1, e.cost * THREAT_TOP) * worth / rem / away * (hit >= rem ? 1.5 : 1) * (e === cur ? 2 : 1) * 1.000001 < bs) continue;
    let sc = threatOf(e, u) * worth / rem;
    if (w.lead && (e.cls === 'inf' || e.cls === 'hinf')) sc *= AP_FOOT;
    if (hit >= rem) sc *= 1.5;
    sc /= away; // melee strongly prefers what it can actually reach; a few seconds' more flight matter little to a bomber's sortie
    if (u.avoid && u.avoid.id === e.id && s.t < u.avoid.until) continue;
    if (e === cur) sc *= 1.25;
    if (wi === 0 && u.sea && u.def.aim) { sc /= 1 + layTime(u, e) / 4; if (e === cur) sc *= 1.6; } // a ship keeps to what its guns bear on
    if (doomed) sc *= 0.02; // the salvo already on its way will finish it: any other target comes first, but never idle
    if (!(sc > bs || (sc === bs && o < bo))) continue;
    if (k < 0) look(o, d, e, sc); else { PICK_O[left] = o; PICK_D[left] = d; PICK_W[left++] = sc; } // (left never runs ahead of k)
  }
  while (left) {
    let t = 0; for (let i = 1; i < left; i++) if (PICK_W[i] > PICK_W[t] || (PICK_W[i] === PICK_W[t] && PICK_O[i] < PICK_O[t])) t = i;
    const sc = PICK_W[t], o = PICK_O[t]; if (sc < bs || (sc === bs && o > bo)) break; // nobody left is worth more than the best
    look(o, PICK_D[t], o < nu ? units[o] : blds[o - nu], sc);
    left--; PICK_W[t] = PICK_W[left]; PICK_O[t] = PICK_O[left]; PICK_D[t] = PICK_D[left];
  }
  // hand to hand, nobody walks off from a foe in his reach to one that is not, only because that one is as good as dead already
  // (2026-12-22: fighters ran to and fro between two foes, four times a second)
  if (w.melee && wi === 0 && cur && cur !== best && cur.kind !== 'building' && !(u.avoid && u.avoid.id === cur.id && s.t < u.avoid.until)) {
    const rg = rangeOf(u, w); if (gapTo(u, cur) <= rg && (!best || gapTo(u, best) > rg)) return cur;
  }
  return best;
}
// Foes near an x (late-game speed, 2026-12-18): each foe list of a step gets its order by x once, the first time a search needs
// it. A search then visits only the foes whose x is within span + their radius of x, in the list's own order. slack: how far a
// unit may have moved along x since the order was taken (the step's actor loop keeps foes.mv up to date; buildings never move).
// Short lists are scanned whole.
const NX_MIN = 24;
let NX_SEL = new Int32Array(256);
function nearX(foes, key, x, span, slack, fn) {
  const list = foes[key], n = list.length;
  if (n < NX_MIN || !(span < 1e6)) { for (let i = 0; i < n; i++) fn(list[i]); return; }
  const ix = foes['_' + key] || (foes['_' + key] = xOrder(list));
  const xs = ix.xs, w = span + ix.rMax + slack, lo = x - w, hi = x + w;
  let i0 = 0, i1 = n;
  while (i0 < i1) { const mid = (i0 + i1) >> 1; if (xs[mid] < lo) i0 = mid + 1; else i1 = mid; }
  let m = 0;
  for (let i = i0; i < n && xs[i] <= hi; i++) {
    if (m >= NX_SEL.length) { const g = new Int32Array(NX_SEL.length * 2); g.set(NX_SEL); NX_SEL = g; } NX_SEL[m++] = ix.ord[i];
  }
  if (!m) return;
  const sel = NX_SEL; sortInts(sel, m); // back into the list's order (numbers ascending)
  for (let i = 0; i < m; i++) fn(list[sel[i]]);
}
function sortInts(a, m) { // the first m numbers, ascending: by insertion while they are few (a typed array's own sort costs more to call than that)
  if (m > 48) { a.subarray(0, m).sort(); return; }
  for (let i = 1; i < m; i++) { const v = a[i]; let j = i; while (j > 0 && a[j - 1] > v) { a[j] = a[j - 1]; j--; } a[j] = v; }
}
function xOrder(list) {
  const n = list.length, ord = new Int32Array(n), x0 = new Float64Array(n), xs = new Float64Array(n), ys = new Float64Array(n), rs = new Float64Array(n);
  let rMax = 0;
  for (let i = 0; i < n; i++) { ord[i] = i; x0[i] = list[i].x; const r = list[i].r || 0; if (r > rMax) rMax = r; }
  ord.sort((a, b) => x0[a] - x0[b] || a - b);
  for (let i = 0; i < n; i++) { const e = list[ord[i]]; xs[i] = e.x; ys[i] = e.y; rs[i] = e.r; }
  return { ord, xs, ys, rs, rMax };
}

// ---------- salvo locks (GEP round 13) ----------
// Every weapon that is in range of its target and about to fire registers its next hit on that target, with the time
// it will land. Another weapon only treats the target as doomed if shots in flight plus the locks that land BEFORE its
// own shot already cover the target's health, so two guns never both drop a target and two guns never both overkill it.
const LOCK_WIN = 1.2; // seconds: a weapon this close to firing counts as committed
const PROJ_SPEED = { arrow: 260, bolt: 320, bullet: 900, rocket: 300, shell: 700, bomb: 160, flak: 600, beam: 1400, plasma: 440, torpedo: 170 };
// Artillery shells (shellOf) fly 276: 240 and 15% more (GEP 2026-12-27: "reduce the base artillery range by 10% but increase the shell
// traveling speed by 15%"; the ranges in the tables are the cut ones). Any other bursting shell, a tank's or a grenade, stays at 240.
const ARTY_SHELL_V = 276;
function projSpeed(w) { return shellOf(w) ? ARTY_SHELL_V : w.proj === 'shell' && w.splash ? 240 : PROJ_SPEED[w.proj] || 400; }
function etaOf(u, w, st, t) { return Math.max(0, st.cd) + (w.melee ? 0 : dist(u, t) / projSpeed(w)); }
function committed(e, st, eta) {
  let c = e.incoming;
  if (e.locks) for (const l of e.locks) if (l.st !== st && (l.eta < eta || (l.eta === eta && l.id < st.lid))) c += l.dmg;
  return c;
}
function updateLocks(s, actors) {
  for (const o of s.units) o.locks = null;
  for (const o of s.buildings) o.locks = null;
  for (const u of actors) for (let wi = 0; wi < u.ws.length; wi++) {
    const st = u.ws[wi], t = st.target; if (st.lid == null) st.lid = u.id * 8 + wi;
    if (!t || !t.alive || t.point || st.cd > LOCK_WIN) continue;
    const w = u.weapons[wi]; if (gapTo(u, t) > rangeOf(u, w)) continue;
    if (u.plane && !planeCanFire(u, t, w)) continue;
    if (u.sea && !shipCanFire(u, t, wi)) continue; // a ship's main gun not yet bearing
    if (!dealt(attOf(s, u), w, t)) continue;
    let dmg = HIT[0] * hitChance(u, w, t); // an inaccurate gun only promises its odds
    if (veiledFrom(s, u, w, t)) dmg = Math.max(0, dmg - veilRoom(s, u.side, u.x, u.y, t.x, t.y)); // charged enemy veils in between soak it first
    if (dmg <= 0) continue;
    (t.locks || (t.locks = [])).push({ st, id: st.lid, eta: etaOf(u, w, st, t), dmg });
  }
}

// ---------- defensive artillery accuracy (GEP, after round 13) ----------
// Gun emplacements (trebuchet, howitzer, artillery battery, choir battery) are accurate close to home and lose it with
// distance. What counts is where the target stands, measured from the gun's own edge of the map: 90% of shells hit in the
// first quarter, 70% out to the middle, 40% past the middle. Artillery units are not affected.
const ARTY_ACC = [[0.25, 0.9], [0.5, 0.7], [Infinity, 0.4]]; // [share of the map from the gun's own edge, chance to hit]
// Artillery ships (GEP 2026-12-19: "must have a shorter range than the defense artillery (still more range than other units)
// and also be more inaccurate, the same accuracy drop also happens but sooner"): a ship's main gun hits 80% of shots out to a
// third of its reach, 60% to two thirds and 30% beyond, by the distance it fires (a ship moves, so not by where it stands);
// defensive artillery keeps 90/70/40 by where the target stands on the map.
const SHIP_ACC = [[1 / 3, 0.8], [2 / 3, 0.6], [Infinity, 0.3]]; // [share of the gun's range, chance to hit]
function hitChance(u, w, t) {
  if (u.sea && w.minRange && w.splash) { const f = hyp(t.x - u.x, t.y - u.y) / w.range; for (const [edge, p] of SHIP_ACC) if (f < edge) return Math.min(1, p + (u.acc || 0)); return 1; } // acc: the navy's spotters (shipAcc)
  if (u.kind !== 'building' || !u.def.arty || !w.splash) return 1;
  const f = ((u.side === 0 ? t.x : W - t.x) - LAND_X) / (W - 2 * LAND_X); // (the sea behind the bases does not count)
  for (const [edge, p] of ARTY_ACC) if (f < edge) return Math.min(0.97, p + (u.wC || 0)); // wC: the artillery doctrine
  return 1;
}
// A missed shell still comes down and explodes, visibly off target: outside the blast circle around the target, mostly
// long or short along the line of fire, near misses more often than wide ones, wider for big shells and long shots.
// Whoever stands where it lands is still hit. Only s.rand() and hyp (no Math.sin/cos), so online games stay in lockstep.
const MISS_LONG = 1.4; // a shell strays this much further long or short than to the side
function missPoint(s, u, w, t) {
  const dx = t.x - u.x, dy = t.y - u.y, d = hyp(dx, dy) || 1, fx = dx / d, fy = dy / d;
  let a = 1, c = 0; // a random direction: along the line of fire (a) and across it (c)
  for (let i = 0; i < 8; i++) { const x = s.rand() * 2 - 1, y = s.rand() * 2 - 1, q = x * x + y * y; if (q <= 1 && q > 1e-4) { const n = hyp(x, y); a = x / n; c = y / n; break; } }
  const k = s.rand(), R = t.r + w.splash + 4 + k * k * (w.splash + 0.05 * d);
  const along = a * R * MISS_LONG;
  const lo = t.sea ? 12 : TOP, hi = t.sea && s.map ? s.map.H - 12 : BOT; // (a shell at a ship splashes down in the sea)
  let across = c * R, y = t.y + fy * along + fx * across;
  if (y < lo || y > hi) { across = -across; y = t.y + fy * along + fx * across; } // stray into the lane, not off the map
  return { x: Math.max(20, Math.min(W - 20, t.x + fx * along - fy * across)), y: Math.max(lo, Math.min(hi, y)) };
}

// One-shot visual events for the renderer (it drains s.events each frame).
function ev(s, e) { if (s.events.length < 600) s.events.push(e); }
// alerts carry both wordings: own (for the side it happens to) and foe (for the other side)
function alert(s, side, own, foe, pl, ally) { ev(s, pl == null ? { k: 'alert', side, text: side ? foe : own, own, foe } : { k: 'alert', side, pl, text: side ? foe : own, own, foe, ally }); } // pl: one player's news (on the island map an ally reads `ally`)
function text(s, x, y, str, color, life, size) { const t = { x, y, str, color, life: life || 1, max: life || 1, size: size || 11 }; s.texts.push(t); return t; }
function fire(s, u, wi, t) {
  const w = u.weapons[wi], att = attOf(s, u); if (s.lab) att.who = AG().kindOf(u);
  u.shotT = s.t + 2; // muzzle flashes give a hidden shooter away
  if (u.ammo != null) u.ammo--;
  if (u.lock && w.proj === 'bomb') u.lock = null; // bombs away: the next pass picks a fresh target
  if (t.point) u.runI++; // carpet run: on to the next mark
  if (w.spell) { castSpell(s, u, w, t, att); return; } // lightning strikes at once
  if (w.melee) {
    ev(s, { k: 'swing', id: u.id, x: u.x, y: u.y, tx: t.x, ty: t.y }); // the view strikes the weapon home on this beat
    applyHit(s, u.side, att, w, t, u);
    if (w.cleave) { // the swing carries on into whoever stands next to the target, at 60%
      const cw = Object.assign({}, w, { dmg: w.dmg * 0.6, cleave: 0 });
      for (const e of s.units) if (e.alive && e !== t && e.side !== u.side && !e.fly && hyp(e.x - t.x, e.y - t.y) < w.cleave + e.r) applyHit(s, u.side, att, cw, e, null);
    }
    return;
  }
  // defensive artillery may miss: the shell then lands off target (rolled now, but nobody knows until it comes down)
  const hc = hitChance(u, w, t), miss = hc < 1 && s.rand() >= hc, at = miss ? missPoint(s, u, w, t) : t;
  // A shot is not a body in flight (GEP 2026-12-17): where it ends is settled now. A straight shot whose line to the target
  // is cut by a hill, house, wall, boulder or wood ends on that cover instead; nothing is checked again on the way.
  const shoal = w.proj === 'torpedo' ? torpBlock(s, u, t) : null; // (the target sailed into the shallows since it was picked)
  const block = shoal ? { x: shoal.x, y: shoal.y, z: 0, g: 0, what: 'shoal', id: -1 } : s.map && !w.splash && !t.point && needsLine(w) ? coverAhead(s, u, w, t) : null;
  let end = block || at;
  // a charged enemy Aegis veil over where it ends, with the shooter outside: the shot ends on the dome (GEP 2026-12-21, veilShot)
  const vg = t.point ? null : veiledFrom(s, u, w, end), a0 = altOf(u);
  let a1 = block ? 0 : altOf(t), vd = 0;
  if (vg) { const f = domeEntry(vg, u.x, u.y, end.x, end.y); vd = damage(att, w, t).dmg * siegeMult(s); if (w.he) vd = Math.min(vd, damage(att, w, vg).dmg * siegeMult(s)); a1 = a0 + (a1 - a0) * f; end = { x: u.x + (end.x - u.x) * f, y: u.y + (end.y - u.y) * f, ox: end.x, oy: end.y }; }
  const d = dist(u, end);
  // splash shells count their centre hit against the target they were aimed at (round 13: artillery used to ignore this),
  // scaled by the gun's odds of hitting it, so other guns neither trust a long shot fully nor know in advance that it misses;
  // under a veil only what the veils there cannot soak counts; a bomb of a stick counts against the target it was laid on (mark)
  const aim = t.point && t.mark && t.mark.alive ? t.mark : t;
  const exp = aim.point || block ? 0 : damage(att, w, aim).dmg * hc * (vg ? Math.max(0, 1 - veilRoom(s, u.side, u.x, u.y, end.ox, end.oy) / (vd || 1)) : 1);
  aim.incoming += exp;
  const air = t.point && w.proj === 'bomb' ? fallTime(a0) : d / projSpeed(w); // a bomb falls, everything else flies
  // it lands when its flight time runs out: the shot only counts down (tx, ty: where a shell bursts or the cover it meets;
  // a shot at a unit lands on that unit wherever it has gone, as before)
  const p = { side: u.side, att, w, target: aim, sx: u.x, sy: u.y, tx: end.x, ty: end.y, life: air, max: air, exp, src: u, a0, a1, miss, block,
    veil: vg || undefined, vd: vg ? vd : undefined, ox: vg ? end.ox : undefined, oy: vg ? end.oy : undefined, // ox, oy: where the rest goes on if the veil breaks
    done: undefined, ramBy: undefined, ram: undefined, ramK: undefined, ramR: undefined, ramHit: undefined }; // (counter-artillery: ramStep)
  s.projs.push(p);
  s.fx.push({ kind: 'muzzle', x: u.x, y: u.y, a: a0, tx: t.x, proj: w.proj, life: 0.08 });
  ev(s, { k: 'fire', id: u.id, wi, x: u.x, y: u.y, a: a0, tx: vg ? end.x : t.x, ty: vg ? end.y : t.y, proj: w.proj, type: w.type, big: w.dmg >= 100 }); // wi: which weapon, so the view fires the right barrel
}
function applyHit(s, side, att, w, t, src) {
  if (!s.lab) return land(s, side, att, w, t, src);
  const o = s.lab.by; s.lab.by = AG().blame(att, w); land(s, side, att, w, t, src); s.lab.by = o;
}
function land(s, side, att, w, t, src) {
  if (!t.alive) return;
  const r = damage(att, w, t);
  const pl = att && att.pl != null ? att.pl : side; // the attacking player
  if (t.kind === 'unit' && t.def.evade && !w.melee && !w.spell && w.type !== 'blast' && !w.splash && evades(s, t)) return; // Elves: light-footed
  if (s.mode === 'match' && !faithHit(s, t, w, src, r, pl)) return; // faith: a Blood soldier may miss, a Light ward may turn the shot
  let dmg = r.dmg;
  if (src && w.charge && !src.charged) { dmg *= w.charge; src.charged = true; text(s, t.x, t.y - 16, 'CHARGE x3', '#ffd35c', 0.9); }
  if (src && src.def && src.def.rage && src.hp < src.maxHp * 0.5) dmg *= 1 + src.def.rage; // an Orc Howler hits harder when hurt
  dmg = warHit(s, t, w, att, dmg, pl); // the attacker's war doctrine: crossfire, suppression, raids
  const hp0 = t.hp;
  t.killType = w.melee ? 'blade' : w.burn ? 'fire' : w.type; t.killProj = w.proj || null; // (null, not undefined: a snapshot keeps the key, so a restored battle matches field for field) the view picks the death effect from the killing blow
  if (s.map && t.cover < 1 && !w.melee && !w.sky) { const cf = w.type === 'blast' ? (1 + t.cover) / 2 : t.cover; TR.coverHit(s, t, dmg / cf - dmg, w.type, w.burn); } // the house or trees it hides in take the rest
  hurt(s, t, dmg, side, false, pl);
  if (t.sea && t.def.stayOff && src && src.def && src.def.warship) t.warHitT = s.t; // an artillery ship or carrier under a fighter ship's guns turns away (shipStep)
  heroLeech(att, Math.min(dmg, Math.max(0, hp0))); // a champion's Bloodthirst
  if (w.melee && t.thorns && src && src.alive && src.kind === 'unit') { src.killType = 'blade'; hurt(s, src, dmg * t.thorns, t.side, true, plOf(t)); } // Spiked hull
  // Orcs (Blood price): a melee blow heals the striker by a share of the damage it did
  if (src && src.alive && w.melee && src.def.leech && t.kind === 'unit' && src.hp < src.maxHp) { const h = Math.min(src.maxHp - src.hp, Math.min(dmg, Math.max(0, hp0)) * src.def.leech); src.hp += h; s.leeched = (s.leeched || 0) + h; }
  ev(s, { k: 'hit', id: t.id, x: t.x, y: t.y, sx: src ? src.x : null, sy: src ? src.y : null, a: altOf(t), deflect: r.P < 0.1, type: w.type, proj: w.proj, melee: !!w.melee, cls: t.cls, dmg, pl, ag: att ? att.age : 1 }); // (id, sx/sy: the views shove the unit hit away from the shooter; pl, ag: whose shot and of which Age, for its look)
  if (!t.lastText || s.t - t.lastText > 0.7) {
    if (r.P < 0.1) { text(s, t.x, t.y - 14 - (t.fly ? ALT : 0), 'DEFLECTED', '#c9c9c9', 0.9); t.lastText = s.t; }
    else if (r.mult >= 1.4) { text(s, t.x, t.y - 14 - (t.fly ? ALT : 0), 'x' + r.mult.toFixed(1), '#ffb020', 0.8, 12); t.lastText = s.t; }
  }
}
// Elves (Light-footed): an aimed shot misses a soldier or rider this often. Blasts, splash, spells and blows always land. With a
// Light faith's ward the two together turn at most 20% of shots (SHOT_IGNORE).
const SHOT_IGNORE = 0.2;
function evades(s, t) {
  const B = s.mode === 'match' && s.players[plOf(t)] && s.players[plOf(t)].bless, c = Math.min(t.def.evade, SHOT_IGNORE - ((B && B.ward) || 0));
  if (!(c > 0) || s.rand() >= c) return false;
  s.evaded = (s.evaded || 0) + 1; // (counted for tools/race-bench.js)
  if (!t.lastText || s.t - t.lastText > 0.7) { text(s, t.x, t.y - 14, 'EVADED', '#cfe8b0', 0.7); t.lastText = s.t; }
  return true;
}
// Overtime: from minute 18 of a match, damage against structures grows 40% per minute, so turtled bases still fall.
// (There is no sudden death: GEP had it removed on 2026-12-15. HQs only fall to attacks.)
const OVERTIME = 1080;
// Out-of-combat march (GEP 2026-12-16 "increase the out of combat speed"): late-game units spent three quarters of their life
// walking to a front where they lasted ~15 s, so armies sat at the unit cap and turned over slowly. A ground unit marching through
// its own half of the map, with no enemy ground unit, defense or wall within MARCH_GAP ahead, moves MARCH_K times faster. In the
// enemy half and near the fighting every unit moves at its own speed, so attacks on a base arrive as before (counter-matrix line
// works: a faster approach there bunched attackers into one wave).
const MARCH_K = 1.8, MARCH_GAP = 450;
// Orcs (Second wind, races.js SW): a share of max health per second, all the time, in a fight too (GEP 2026-12-21: it no
// longer waits until nothing has hurt the unit for 3 s).
// REGEN_CAP: all passive healing together (perks, doctrines, auras and Second wind) on an Orc unit.
const REGEN_CAP = 0.04;
function windOf(u) { const w = u.def.secondWind; return w ? w.rate : 0; }
function siegeMult(s) { return s.mode === 'match' && s.t > OVERTIME && !s.test ? 1 + 0.4 * (s.t - OVERTIME) / 60 : 1; }
// side: the attacking side; pl: the attacking player (its siege perks and kill count), the side's own on the lane
// (s.lab, only in a match with an Impossible opponent: who destroyed what, by kind; its plan reads the last minute of it)
function hurt(s, t, dmg, side, raw, pl) {
  if (!t.alive) return;
  if (!s.lab) return harm(s, t, dmg, side, raw, pl);
  const hp = t.hp; harm(s, t, dmg, side, raw, pl);
  AG().lost(s, t, Math.max(0, Math.min(hp, hp - t.hp)), pl == null ? side : pl);
}
function harm(s, t, dmg, side, raw, pl) {
  if (pl == null) pl = side;
  if (t.kind === 'building' && !raw) dmg *= siegeMult(s) * (s.mode === 'match' && pl != null && s.players[pl] ? 1 + perkSum(s.players[pl], 'siege') + s.players[pl].mods.siege : 1);
  if (t.wT && !raw) dmg *= t.wT; // the target's war doctrine: dug in, among comrades, near its own works...
  if (t.domeT > s.t && !raw) dmg = domeSoak(s, t, dmg); // under a ward pylon's dome (line works): the dome takes the hit first
  if (t.auraT > s.t) dmg *= 1 - t.aura.dr; // a warlord's presence steels the troops around it
  if (t.bf && t.bf.dr) dmg *= 1 - t.bf.dr; // a War-cantor's hymn
  if (t.wardT > s.t && t.ward > 0) { // a barrier or ward soaks up damage until it breaks
    const a = Math.min(t.ward, dmg); t.ward -= a; dmg -= a;
    if (t.ward <= 0) { t.wardT = 0; ev(s, { k: 'wardbreak', id: t.id, x: t.x, y: t.y, a: altOf(t) }); }
  }
  if (t.kind === 'unit') t.hurtT = s.t;
  if (t.undying && !t.undone && t.hp <= dmg) { // a champion's Undying: once in its life a killing blow leaves it standing
    t.undone = true; t.hp = t.maxHp * t.undying;
    text(s, t.x, t.y - 30, 'UNDYING', '#ffd35c', 1.6, 13); ev(s, { k: 'undying', id: t.id, x: t.x, y: t.y, side: t.side });
    return;
  }
  t.hp -= dmg;
  if (t.immortal) { t.hitT = s.t; if (t.hp < 1) t.hp = 1; } // the test room's HQ and middle wall never fall (testKeep heals them)
  if (t.hp <= 0) {
    if (t.kind === 'unit' && s.mode === 'match' && faithRise(s, t)) return; // faith: the fallen may stand up again
    t.alive = false;
    if (t.auraFx && t.auraFx.last) lastOrders(s, t); // a commander's Last orders
    // an Anointer nearby may raise a fallen soldier: remember who fell where for a few seconds
    if (t.kind === 'unit' && LIVING[t.cls] && !t.fly && !t.def.commander && !t.def.support && reviverOn(s, t.side)) {
      const f = s.fallen || (s.fallen = []);
      while (f.length && (s.t - f[0].t > 12 || f.length >= 30)) f.shift();
      f.push({ side: t.side, pl: plOf(t), k: t.k || 0, key: t.key, x: t.x, y: t.y, t: s.t, L: Math.round((t.lvl - 1) / SPAWN_LV) + 1, cost: t.cost, hold: !!t.hold, from: t.from != null ? t.from : null, blv: t.blv || 1 });
    }
    // (a kill pays nothing: GEP 2026-12-26 "Remove the material generation from kills", upgrades that raised it are gone too)
    s.players[pl].kills++; s.players[plOf(t)].lost++;
    s.fx.push({ kind: 'death', x: t.x, y: t.y, a: t.fly ? ALT : 0, r: t.r, life: 0.6, max: 0.6, big: t.kind === 'building' || t.cls === 'arm' || t.fly });
    ev(s, { k: 'death', x: t.x, y: t.y, a: altOf(t), r: t.r, cls: t.cls, kind: t.kind, hq: !!t.hq, fly: !!t.fly, face: t.face || 1, age: t.age, side: t.side, kt: t.killType || 'blast', kp: t.killProj });
    if (t.hq && s.players.length > 2) baseFalls(s, t);
    else if (t.hq && !s.winner) s.winner = side === 0 ? 'player' : 'enemy';
    if (s.mode === 'match') faithDeath(s, t, pl); // faith: the killer drinks the kill, the fallen bursts or pays back
    if (s.mode === 'match') warDeath(s, t, pl); // war doctrine: the killer's skill, the lost unit's salvage
  }
}
// Island map: an HQ that falls takes its base down with it (its buildings and mines); the player's army fights on. The side
// loses once every one of its bases has fallen.
function baseFalls(s, hq) {
  const pl = hq.pl;
  for (const b of s.buildings) if (b.alive && b.pl === pl && b !== hq) { b.alive = false; b.hp = 0; ev(s, { k: 'death', x: b.x, y: b.y, a: 0, r: b.r, cls: 'str', kind: 'building', hq: false, fly: false, face: 1, age: b.age, side: b.side, kt: 'blast' }); }
  for (const m of s.mines) if (m.pl === pl) m.alive = false;
  recalc(s, pl);
  if (!sideHQ(s, hq.side)) { if (!s.winner) s.winner = hq.side === 1 ? 'player' : 'enemy'; return; }
  alert(s, hq.side, 'Your base has fallen: your army fights on', 'An enemy base has fallen', pl, 'Your ally\'s base has fallen');
}
function explode(s, side, att, w, x, y, airToo) {
  if (!s.lab) return burst(s, side, att, w, x, y, airToo);
  const o = s.lab.by; s.lab.by = AG().blame(att, w); burst(s, side, att, w, x, y, airToo); s.lab.by = o;
}
function burst(s, side, att, w, x, y, airToo) {
  let share = 1; const pl = att && att.pl != null ? att.pl : side; // the attacking player
  if (w.strike || w.proj === 'bomb') { const left = shieldAbsorb(s, 1 - side, x, y, w.dmg); if (left <= 0) return; if (left < w.dmg) { share = left / w.dmg; w = Object.assign({}, w, { dmg: left }); } }
  if (att && att.blast) w = Object.assign({}, w, { splash: w.splash * (1 + att.blast) }); // a war doctrine's wider blasts
  s.fx.push({ kind: 'boom', x, y, a: 0, r: w.splash, life: 0.45, max: 0.45 });
  ev(s, { k: 'boom', x, y, r: w.splash, dmg: w.dmg, type: w.type, proj: w.proj, burn: !!w.burn, side, pl, ag: att ? att.age : 1 });
  if (s.map) TR.blast(s, x, y, w.splash, w.dmg, w.type, w.burn, w.strike); // houses crumble, big blasts fell trees, breach walls, crack boulders, boil ponds
  const foes = [...s.units.filter(u => u.alive && u.side !== side), ...s.buildings.filter(b => b.alive && b.side !== side)];
  for (const e of foes) {
    if (e.fly && !airToo) continue;
    const d = hyp(e.x - x, e.y - y) - e.r;
    if (d > w.splash) continue;
    // Strategic strikes take a fixed share of the HQ per hit (ICBM 1/5, orbital lance 1/9 so 3 strikes of 3), whatever the Age gap
    if (w.hqFrac && e.hq) { e.killType = 'blast'; hurt(s, e, e.maxHp * w.hqFrac * share * 1.0001, side, true, pl); continue; }
    // GEP 2026-12-19 21:09: an ICBM "sinks everything in it's hit radious, same as orbital strike, or strategic bomber strike": a
    // strategic strike's blast (ICBM, orbital lance, plasma bolt) or a strategic bomber's bomb (deep) sinks every ship and submarine it catches
    if ((w.strike || w.deep) && (e.cls === 'ship' || e.cls === 'sub')) { e.killType = w.type; e.killProj = w.proj || 'shell'; hurt(s, e, (e.hp + (e.wardT > s.t ? e.ward : 0) + 1) * 100, side, true, pl); continue; } // through any ward or fleet buff
    const fall = d <= 0 ? 1 : 1 - 0.5 * (d / w.splash);
    const r = damage(att, w, e);
    if (s.mode === 'match' && !faithHit(s, e, w, null, r, pl)) continue; // faith: a Light ward may turn the shell
    const hp0 = e.hp; e.killType = w.burn ? 'fire' : w.type; e.killProj = w.proj || 'shell'; hurt(s, e, veilBlast(s, e, x, y, warHit(s, e, w, att, r.dmg * fall, pl)), side, false, pl);
    if (att && att.hero) heroLeech(att, Math.min(r.dmg * fall, Math.max(0, hp0))); // a champion's Bloodthirst
    if (r.P < 0.1 && r.dmg > 0 && (!e.lastText || s.t - e.lastText > 0.7)) { text(s, e.x, e.y - 14, 'DEFLECTED', '#c9c9c9', 0.9); e.lastText = s.t; }
  }
}

// ---------- strategic strikes ----------
// Target: the known enemy building whose neighbourhood holds the most value (the HQ always counts as known).
function strikeTarget(s, side, splash) { return strikeSpot(s, side, splash).b; }
// The same with that value (v), passing over the buildings skip(x, y) rules out (the AI: those under a ring it knows of).
function strikeSpot(s, side, splash, skip) {
  const foe = 1 - side, cand = s.buildings.filter(b => b.alive && b.side === foe && (b.hq || !s.fog || visible(s, side, b) || s.seen[side].has(b.id)));
  let best = null, bv = -1;
  for (const c of cand) {
    if (skip && skip(c.x, c.y)) continue;
    let v = c.hq ? 4000 : 0;
    for (const o of cand) if (hyp(o.x - c.x, o.y - c.y) < splash) v += stakeOf(o, o.cost || 0);
    if (v > bv) { bv = v; best = c; }
  }
  return { b: best, v: Math.max(0, bv) };
}

// ---------- strike orders (GEP, after round 13) ----------
// The player can mark where a strike building's strikes land, anywhere on the map (GEP's choice): the enemy base, or the
// fighting anywhere along the lane. Each weapon keeps its own fixed radius (GEP): aimR is the ring shown when aiming, the
// farthest its blasts reach (ICBM blast 110; lances fall within 60 of the mark with a 70 blast; a bomber wing's carpet: see BLAST_K).
// Missile defense only shoots at ICBMs headed into its ring, and an Aegis veil only covers the ground in its ring (coverR).
// Without a mark a strike picks its own target as before (strikeTarget; bombers use their smart targeting).
function aimZone(s) { return { x0: 20, x1: W - 20, y0: TOP, y1: s && s.map && s.map.sea ? s.map.H - 20 : BOT }; } // where a mark may go: anywhere on the field, either side, and the sea (a strike sinks the ships and submarines in its blast)
function aimOf(b) { const a = b.aim; return { x: a ? a.x : null, y: a ? a.y : null, r: b.def.aimR || 100 }; }
// Player command. o: { x, y } marks a spot (clamped onto the field), { auto: true } clears the mark. Bombers of the wing that
// have not dropped a bomb yet take the new order on their way.
function setStrikeAim(s, side, b, o) {
  if (!b || !b.alive || b.pl !== side || !b.def || b.def.cat !== 'strike') return 'Not a strike building';
  o = o || {};
  const z = aimZone(s);
  if (o.auto) b.aim = null;
  else if (o.x != null && o.y != null && isFinite(o.x) && isFinite(o.y)) b.aim = { x: Math.round(Math.max(z.x0, Math.min(z.x1, +o.x))), y: Math.round(Math.max(z.y0, Math.min(z.y1, +o.y))) };
  else return 'No spot given';
  for (const u of s.units) if (u.alive && u.wing === b.id && u.ammo === u.def.ammo) armBomber(s, u, b);
  return null;
}
// A strategic bomber carries its wing's order. With a spot marked it lays its stick across it, along its approach: the wing's
// bombers fly side by side, the lines of bombs a bomb's spacing apart like the bombs in them (the corner blasts reach aimR), and
// a bigger wing's third bomber flies down the middle.
function armBomber(s, u, b) {
  const a = aimOf(b);
  u.wing = b.id; u.lock = null; u.run = u.runAt = null; u.runI = 0; u.ext = 0;
  if (a.x == null) return;
  u.runAt = { x: a.x, y: a.y, lat: [-0.5, 0.5, 0][(b.runs = (b.runs || 0) + 1) % 3] * bombGap(u.weapons[0]) };
  layAimed(u);
}
function layAimed(u) {
  const a = u.runAt, dx = a.x - u.x, dy = a.y - u.y, d = hyp(dx, dy) || 1, ux = dx / d, uy = dy / d, n = Math.max(1, u.ammo), gap = bombGap(u.weapons[0]);
  u.run = []; u.runI = 0; u.runEnd = 0; u.runX = ux; u.runY = uy;
  for (let i = 0; i < n; i++) { const al = (i - (n - 1) / 2) * gap; u.run.push(bombMark(a.x + ux * al - uy * a.lat, a.y + uy * al + ux * a.lat, null)); }
}
// A marked spot too near to line up on (its own airfield's doorstep, a mark moved when it was almost there): the bomber flies off
// towards the middle of the map until it has room, then comes round and lays its line afresh from there. True while it flies off.
function comeRound(s, u, R) {
  const m = u.run[0], al = (m.x - u.x) * u.runX + (m.y - u.y) * u.runY, off = Math.abs(angDiff(datan2(u.runY, u.runX), u.head == null ? (u.side === 0 ? 0 : Math.PI) : u.head));
  if (u.ext) { if (hyp(u.runAt.x - u.x, u.runAt.y - u.y) < u.ext && s.t < u.extT) return true; u.ext = 0; layAimed(u); return false; }
  if (al < runDrop(u) * 0.5 || (off > 0.5 && al < 2.2 * R + runDrop(u))) { u.ext = u.run.length * bombGap(u.weapons[0]) / 2 + 3 * R + 80; u.extT = s.t + 14; return true; }
  return false;
}
// ---------- sticks of bombs (GEP 2026-12-22) ----------
// "Bombers now release their load in line, carpet bombing, age 2 starts with 2 bombs, they drop basically next to each other, 30%
// of the explosion radius must overlap with the one behind it, and another 30% with the one in front, age 3, 3 bombs etc etc."
// Every bomber lays its whole load in one pass, a bomb for every Age (UNITS: sortie or ammo): a straight line of bombs along its
// flight path, each one's centre bombGap past the last. One bomb of the line falls right on the target; which one is the bomber's
// choice, whatever puts the most enemy value under the blasts.
// GEP 2026-12-24: "Condense how close the bombers release their load by 20%". The bombs were 1.7 blast radii apart and are now 1.36,
// so neighbouring blasts overlap by 64% of their radius instead of 30%. A wing's two lines moved together by the same 20%.
// GEP 2026-12-23: "drop their bombs as they pass by behind them, to strike again it must return back and rearm", "including air
// ships". So a bomber flies over its target and lets go of each bomb over the bomb's own mark: the bomb keeps little of its speed
// (BOMB_KEEP) and falls away behind it, and the blasts go up one after another in its wake. With that one pass its load is spent
// (endStick) and it flies home to rearm; the airships of Age 2 too.
// It speeds up for the run, a slow one more, so the blasts follow each other within about RUN_BEAT seconds.
const RUN_BEAT = 1, RUN_MIN = 1.5, RUN_MAX = 2.2, BOMB_KEEP = 0.35, BOMB_G = 90;
function fallTime(alt) { return Math.sqrt(2 * Math.max(6, alt) / BOMB_G); } // seconds a bomb takes to the ground from that height
function runK(u) { return Math.max(RUN_MIN, Math.min(RUN_MAX, bombGap(u.weapons[0]) / (u.spd * RUN_BEAT))); }
function runDrop(u) { const w = u.weapons[0]; return BOMB_KEEP * u.spd * runK(u) * fallTime(u.plane ? ALT * (w.level ? 1.5 : 0.45) : ALT * 1.15); } // how far ahead of its mark it will let a bomb go, at the speed and height of its run
function runSpeed(u, dt, home) { u.vk = (u.vk || 1) + Math.max(-1.5 * dt, Math.min(1.5 * dt, (!home && onRun(u) ? runK(u) : 1) - (u.vk || 1))); } // it picks up speed for its bomb run
function bombMark(x, y, mark) { return { id: -1, point: true, alive: true, r: 0, hp: 1, incoming: 0, x, y, mark }; }
function overMark(u, m) { return (m.x - u.x) * u.runX + (m.y - u.y) * u.runY <= BOMB_KEEP * u.spd * (u.vk || 1) * fallTime(altOf(u)) && !u.ext; }
function runPoint(u) { const m = u.run[0], al = (u.x - m.x) * u.runX + (u.y - m.y) * u.runY + Math.max(40, u.spd * (u.vk || 1) * 0.6); return { x: m.x + u.runX * al, y: m.y + u.runY * al }; } // where it steers on its run: the line of its marks, a little ahead of it
function onRun(u) { // (a strike order's stick is laid out from take-off: its run starts when it gets there)
  if (!u.run) return false;
  const m = u.run[0];
  return u.runEnd > 0 || u.runI > 0 || (m.x - u.x) * u.runX + (m.y - u.y) * u.runY < 2.5 * u.spd * runK(u);
}
// Called every step while a bomber with bombs ready closes on its target t: true once its stick is laid out (u.run, the marks in
// the order they fall, along the line runX, runY; from then on it flies down them and drops a bomb over each).
function layStick(s, u, w, t, foes) {
  if (!w.splash) return false;
  const n = u.ammo, gap = bombGap(w), v = u.spd * runK(u), ah = runDrop(u), room = ah + v * 0.35, d = hyp(t.x - u.x, t.y - u.y);
  if (d > (n - 1) * gap + room || u.layT > s.t) return false;
  let ux = (t.x - u.x) / (d || 1), uy = (t.y - u.y) / (d || 1);
  if (d < 6) { ux = u.plane ? dcos(u.head || 0) : u.face || 1; uy = u.plane ? dsin(u.head || 0) : 0; } // right over it
  else if (u.plane && Math.abs(angDiff(datan2(uy, ux), u.head || 0)) > 0.35) return false; // still turning in
  u.layT = s.t + 0.2;
  // where the target will be when its bomb comes down: the bomber picks up speed until it is over it, then the bomb falls
  const v0 = u.spd * (u.vk || 1), acc = 1.5 * u.spd, go = Math.max(0, d - ah), up = Math.max(0, (v * v - v0 * v0) / (2 * acc));
  const eta = (go < up ? (Math.sqrt(v0 * v0 + 2 * acc * go) - v0) / acc : Math.max(0, v - v0) / acc + (go - up) / v) + ah / (BOMB_KEEP * v);
  const pace = e => e.kind === 'unit' && e.moving && e.hx != null ? e.spd * (e.terrK || 1) : 0;
  const q0 = Math.min(60, pace(t) * eta), X = t.x + (q0 ? t.hx * q0 : 0), Y = t.y + (q0 ? t.hy * q0 : 0);
  // the enemy value under a bomb i places before or past the target's (worth[i + n - 1]): what it would take off each foe that
  // will be there when it comes down, a beat later than the one before it
  const att = attOf(s, u), worth = new Array(2 * n - 1).fill(0), R = w.splash, beat = gap / v;
  const weigh = e => {
    if (e.fly) return;
    const p = pace(e), far = (n - 1) * gap + R + e.r + (p ? 60 : 0);
    if (Math.abs(e.x - X) > far || Math.abs(e.y - Y) > far) return;
    let v = -1;
    for (let i = 1 - n; i < n; i++) {
      const q1 = p ? Math.min(60, p * Math.max(0, eta + i * beat)) : 0, rx = e.x - X + (q1 ? e.hx * q1 : 0), ry = e.y - Y + (q1 ? e.hy * q1 : 0);
      const q = hyp(rx - i * gap * ux, ry - i * gap * uy) - e.r; if (q > R) continue;
      if (v < 0) v = (e.hq ? 4000 : stakeOf(e, e.cost || 0)) * Math.min(1, damage(att, w, e).dmg / e.maxHp);
      worth[i + n - 1] += v * (1 - 0.5 * Math.max(0, q) / R);
    }
  };
  if (!u.def.raid) for (const e of foes.units) weigh(e);
  for (const e of foes.blds) weigh(e);
  // the target takes bomb k (0: the first) of those it still has room to drop before it: the whole line on the map if it can be,
  // then the most value; between equals the one nearest the middle
  const off = c => { const e = X + ux * (n - 1 - c) * gap; return e < 10 || e > W - 10; };
  let k = 0, bv = -1, bo = true;
  for (let c = Math.max(0, Math.min(n - 1, Math.floor((d - ah + 10) / gap))); c >= 0; c--) {
    let v = 0; for (let i = 0; i < n; i++) v += worth[i - c + n - 1];
    const o = off(c); if (o && !bo) continue;
    if (bo && !o) { bo = false; bv = -1; }
    if (v > bv * 1.001 || (v >= bv * 0.999 && Math.abs(c - (n - 1) / 2) < Math.abs(k - (n - 1) / 2))) { bv = Math.max(v, bv); k = c; }
  }
  if (d > k * gap + room) return false; // not there yet
  // near the edge of the field the line bends in, so its far end still falls on it
  const lo = TOP, hi = s.map && s.map.sea ? s.map.H - 20 : BOT, L = (n - 1 - k) * gap, far = Y + uy * L;
  if (L > 0 && (far < lo || far > hi)) { uy = Math.max(-0.9, Math.min(0.9, ((far < lo ? lo : hi) - Y) / L)); ux = (ux < 0 ? -1 : 1) * Math.sqrt(1 - uy * uy); }
  const run = [];
  for (let i = 0; i < n; i++) {
    const x = X + ux * (i - k) * gap, y = Y + uy * (i - k) * gap;
    if (i !== k && (x < 10 || x > W - 10)) { if (i > k) break; continue; } // off the map: that bomb goes home again
    run.push(bombMark(x, y, i === k ? t : null));
  }
  u.run = run; u.runAt = null; u.runI = 0; u.lock = null; u.ext = 0; u.runX = ux; u.runY = uy;
  u.runEnd = s.t + 6 + n * gap / u.spd; // (a run it cannot finish is called off)
  return true;
}
// The stick is laid (or called off): one pass and the bomber is done, whatever is left in its bomb bay (GEP 2026-12-23: "to strike
// again it must return back and rearm"). A run it broke off before the first bomb it flies again.
function endStick(s, u, w, st) {
  if (u.runI > 0) { u.ammo = 0; u.passT = s.t + fallTime(altOf(u)) + 0.3; }
  u.run = u.runAt = null; u.runI = 0; st.target = null; st.retarget = 0; st.cd = 1;
}
// The defense school's strike doctrines, of the player who owns strike building b or strike k (pl): damage, and how much faster
// a strike drains a veil it meets (GEP 2026-12-21).
function strikeMod(s, pl, k) { const P = s.players[pl]; return (P && P.mods && P.mods[k]) || 0; }
function strikeDmgK(s, b) { return 1 + strikeMod(s, b.pl, 'strikeDmg'); }
function launchStrike(s, b) {
  const st = b.def.strike, a = aimOf(b);
  let tx = a.x, ty = a.y;
  if (tx == null) { const t = strikeTarget(s, b.side, st.splash); if (!t) return; tx = t.x; ty = t.y; }
  if (st.kind === 'plasma') return launchSalvo(s, b, tx, ty, a.r);
  // the strike lands within 10 of its mark; k.r is the ring it can hit (aimR), which the view draws where it is headed
  const k = { id: s.nextId++, kind: st.kind, side: b.side, pl: b.pl, src: b.id, sx: b.x, sy: b.y, tx: tx + (s.rand() - 0.5) * 20, ty: ty + (s.rand() - 0.5) * 20, r: a.r, t: 0, alive: true,
    w: { name: st.kind === 'icbm' ? 'ICBM' : 'Orbital lance', type: st.kind === 'icbm' ? 'blast' : 'energy', dmg: st.dmg * strikeDmgK(s, b), pen: st.pen, splash: st.splash, strike: true, hqFrac: st.hqFrac * strikeDmgK(s, b) } };
  if (st.kind === 'icbm') { k.flight = st.flight; k.tried = new Set(); }
  else { k.flight = st.charge; k.shots = st.shots; k.spread = st.spread; k.shotT = 0; }
  s.strikes.push(k);
  for (const P of teamOf(s, 1 - b.side)) P.strikeThreat = true;
  ev(s, { k: 'strike', id: k.id, kind: k.kind, side: b.side, x: b.x, y: b.y, tx: k.tx, ty: k.ty, r: k.r, flight: k.flight });
  alert(s, b.side, st.kind === 'icbm' ? 'ICBM launched' : 'Orbital lances charging', st.kind === 'icbm' ? 'Enemy ICBM launched!' : 'Orbital strike targeting your base!');
}
// A veil that is up: its generator is finished (one still being built shields nothing) and it has strength left.
function veilUp(g) { return g.alive && g.cons == null && g.sh > 0; }
function shieldAbsorb(s, side, x, y, dmg) {
  for (const g of veilList(s)) {
    if (g.side !== side || !veilUp(g)) continue;
    if (hyp(g.x - x, g.y - y) > g.def.shield.radius) continue;
    dmg = soakVeil(s, g, dmg);
    ev(s, { k: 'shield', id: g.id, x, y, broke: g.sh <= 0 });
    if (dmg <= 0) break;
  }
  return dmg;
}
// A veil soaks what it can of a hit and returns what is left. shT: when it was last hit; for one that comes back whole (whole, the
// colossus' own) when that clock started: at the first hit it took, and again as it broke.
function soakVeil(s, g, dmg) {
  const a = Math.min(g.sh, dmg), first = g.sh >= g.shMax; g.sh -= a;
  if (!g.def.shield.whole || first || g.sh <= 0) g.shT = s.t;
  if (g.sh <= 0) text(s, g.x, g.y - 40, 'VEIL BROKEN', '#9cd2ff', 1.6, 13);
  return dmg - a;
}
// ---------- the Aegis veil against enemy fire (GEP 2026-12-21) ----------
// "Anti nuke shields ... now also absorb range attacks from units (enemy units who enter the shield, can attack units inside the
// shield), this also means that the shield can also break from range attacks and clear the way for an icbm or orbital strike."
// A charged veil stops every enemy shot fired from outside its dome at something under it (a soldier, a building, an aircraft
// flying low over the base, or a shell's landing spot): the shot ends where it meets the dome, and the veil soaks the hit its
// target would have taken (with the overtime siege growth, as on a building). Where veils overlap the first dome it meets takes it
// and the next one what that cannot hold (veilsSoak). Once they are all broken, shots go through, and a veil
// recharges as it does against strikes: after `delay` seconds without hits. Enemies who come in under the dome have no veil
// between them and what is inside, so they fire freely; the veil's own side fires out of it as it likes. Blades always land;
// bombs and strikes meet the veil by their own rules (shieldAbsorb, veilCatch). Under the dome = over its ring on the ground
// (aircraft fly far below its top). The Age 5 HQ's own veil works the same way (STRUCT veil).
const VEIL_PICK = 0.25; // pickTarget: a foe under an enemy veil is worth this share as a target (it only wears the veil down)
// The veils of the step (not game state: worked out again from the buildings for each step of each game, so online play stays in
// step and a restored game starts afresh). Most of a match has none, which keeps the checks below free.
const VEILS = { s: null, t: -1, list: [] };
function veilsOf(s) {
  if (VEILS.s !== s || VEILS.t !== s.t) { VEILS.s = s; VEILS.t = s.t; VEILS.list = veilList(s); }
  return VEILS.list;
}
// Every veil there is, up or down: the generators' and the HQs', then the ones units carry (the Cathedral colossus).
function veilList(s) {
  const L = s.buildings.filter(b => b.def && b.def.shield);
  for (const u of s.units) if (u.alive && u.def.shield) L.push(u);
  return L;
}
// Is veil g charged, not of `side`, and its ring over (x, y) but not over the shooter at (ux, uy)?
function veilHolds(g, side, ux, uy, x, y) {
  if (g.side === side || !veilUp(g)) return false;
  const R2 = g.def.shield.radius * g.def.shield.radius, dx = x - g.x, dy = y - g.y, ex = ux - g.x, ey = uy - g.y;
  return dx * dx + dy * dy <= R2 && ex * ex + ey * ey > R2;
}
// Veils overlap (a generator's covers nearly a whole base since GEP 2026-12-24, the Age 5 HQ's own with it): of those over
// (x, y) and not over the shooter, the one whose dome the shot meets first, or null. The next one takes over once it breaks.
function veilOver(s, side, ux, uy, x, y) {
  const L = veilsOf(s);
  let best = null, bf = -1; // bf: how far along the shot it meets the best one's edge (-1: not worked out, there was only one)
  for (let i = 0; i < L.length; i++) {
    const g = L[i];
    if (!veilHolds(g, side, ux, uy, x, y)) continue;
    if (!best) { best = g; continue; }
    if (bf < 0) bf = domeEntry(best, ux, uy, x, y);
    const f = domeEntry(g, ux, uy, x, y);
    if (f < bf) { best = g; bf = f; }
  }
  return best;
}
// The same for one shooter who looks at many targets (pickTarget): first the veils that could be in his way, those of the other
// side that are up and do not stand over him, into FACING; then the one a shot from him at e would meet.
const FACING = [];
function veilsFacing(s, u) {
  let n = 0;
  for (const g of veilsOf(s)) {
    if (g.side === u.side || !veilUp(g)) continue;
    const R = g.def.shield.radius, ex = u.x - g.x, ey = u.y - g.y; if (ex * ex + ey * ey > R * R) FACING[n++] = g;
  }
  return n;
}
function veilFacing(s, u, n, e) {
  let v = null;
  for (let i = 0; i < n; i++) {
    const g = FACING[i], R = g.def.shield.radius, dx = e.x - g.x, dy = e.y - g.y; if (!(dx * dx + dy * dy <= R * R)) continue;
    if (v) return veilOver(s, u.side, u.x, u.y, e.x, e.y); // (more than one: which does it meet first)
    v = g;
  }
  return v;
}
// How much damage all the veils between a shooter at (ux, uy) and (x, y) can still soak together.
function veilRoom(s, side, ux, uy, x, y) {
  let n = 0;
  for (const g of veilsOf(s)) if (veilHolds(g, side, ux, uy, x, y)) n += g.sh / veilGunK(g);
  return n;
}
// The share of a shot's damage veil g takes off its strength: all of it, less with the gunfire doctrine (Bulwark psalms).
function veilGunK(g) { return 1 - (g.vgK || 0); }
// The veil a shot of weapon w from u to p (a target or a spot) would meet: none for blades, bombs and torpedoes (under the sea).
function veiledFrom(s, u, w, p) { return w.melee || w.proj === 'bomb' || w.proj === 'torpedo' ? null : veilOver(s, u.side, u.x, u.y, p.x, p.y); }
// How far along a straight shot from (ux, uy) to (x, y) it meets the edge of veil g's ring (0 at the shooter, 1 at the end).
function domeEntry(g, ux, uy, x, y) {
  const R = g.def.shield.radius, dx = x - ux, dy = y - uy, fx = ux - g.x, fy = uy - g.y;
  const a = dx * dx + dy * dy, b = 2 * (fx * dx + fy * dy), c = fx * fx + fy * fy - R * R, q = b * b - 4 * a * c;
  if (!(a > 0) || q < 0) return 1;
  return Math.max(0, Math.min(1, (-b - Math.sqrt(q)) / (2 * a)));
}
// Veil g soaks what it can of damage `dmg` from (ux, uy) to (x, y); should it break on it (or have gone down already), every other
// charged veil over the spot takes its share in turn. hit(g) after each. Returns what gets through them all.
function veilsSoak(s, side, g, ux, uy, x, y, dmg, hit) {
  if (!(g.alive && g.sh > 0)) g = veilOver(s, side, ux, uy, x, y);
  while (g) {
    const k = veilGunK(g);
    dmg = soakVeil(s, g, dmg * k) / k; hit(g);
    g = dmg > 0 ? veilOver(s, side, ux, uy, x, y) : null; // (what is left of a hit has broken the veil: never the same one again)
  }
  return dmg;
}
// A shot that ended on a veil's dome lands: the veils there soak what they can. What gets through goes on to the target as before,
// weaker by what they took.
function veilShot(s, p) {
  const left = veilsSoak(s, p.side, p.veil, p.sx, p.sy, p.ox, p.oy, p.vd, g => {
    const f = g === p.veil ? null : domeEntry(g, p.sx, p.sy, p.ox, p.oy); // (the one it was fired at: tx, ty)
    ev(s, { k: 'veilshot', id: g.id, x: f == null ? p.tx : p.sx + (p.ox - p.sx) * f, y: f == null ? p.ty : p.sy + (p.oy - p.sy) * f, a: p.a1, side: g.side, proj: p.w.proj, type: p.w.type, broke: g.sh <= 0, big: p.vd >= 600 });
  });
  if (left <= 0) return;
  const w = left < p.vd ? Object.assign({}, p.w, { dmg: p.w.dmg * left / p.vd }) : p.w;
  if (w.splash) explode(s, p.side, p.att, w, p.ox, p.oy, !!w.air);
  else applyHit(s, p.side, p.att, w, p.target, p.src && p.src.alive ? p.src : null);
}
// Lightning cast from outside a veil at something under it: a thunderbolt from the sky meets the dome over its target, forked
// lightning the dome's side; the veils there soak the strike and the fork does not jump on. True when a veil took it.
function veilSpell(s, u, w, t, att) {
  const vg = veiledFrom(s, u, w, t);
  if (!vg) return false;
  const vd = damage(att, w, t).dmg * siegeMult(s), left = veilsSoak(s, u.side, vg, u.x, u.y, t.x, t.y, vd, g => {
    const f = w.spell === 'bolt' ? 1 : domeEntry(g, u.x, u.y, t.x, t.y);
    ev(s, { k: 'veilshot', id: g.id, x: u.x + (t.x - u.x) * f, y: u.y + (t.y - u.y) * f, a: 0, h: w.spell === 'bolt' ? veilOverhead(g, t.x - g.x, t.y - g.y) : null, side: g.side, spell: w.spell, src: u.id, sx: u.x, sy: u.y, broke: g.sh <= 0, big: true });
  });
  if (left > 0) applyHit(s, u.side, att, Object.assign({}, w, { dmg: w.dmg * left / (vd || 1) }), t, u); // it broke: the rest strikes home
  return true;
}
// ---------- the Cathedral colossus' own veil (GEP 2026-12-25: "a small personal veil") ----------
// A globe just big enough for him that walks with him ("make the veil more spherical"; def.shield: radius, and mid, how high its middle
// is over his feet). It is a veil like any other: enemy shots, bombs
// and strikes from outside end on it, he fires out of it, blades and whoever gets in under it strike home, and under a
// generator's veil that one takes the shots first. It holds a fifth of his health (share: the champion's health upgrades raise it
// with him). "The veil is repaired after 8 seconds, regardless of damage taken": `delay` seconds after the first hit it is whole again
// at once, however much it took and whatever hits it meanwhile; one that broke stays down that long. It draws no Energy, and the defense
// school's veil doctrines are not for it. A blast that goes off outside it and reaches him breaks on it too (veilBlast): a generator's veil is so wide that
// this never mattered there, but most of what is fired at the troops round him bursts right beside this one.
function fitVeil(u) { // its strength follows his health
  const m = u.maxHp * u.def.shield.share;
  if (u.shMax !== m) { u.sh = u.shMax && u.sh < u.shMax ? u.sh * m / u.shMax : m; u.shMax = m; }
}
function unitVeils(s) {
  for (const u of s.units) {
    const d = u.def.shield; if (!d || !u.alive) continue;
    fitVeil(u);
    if (u.sh < u.shMax && s.t - u.shT >= d.delay) u.sh = u.shMax;
  }
}
function veilBlast(s, e, x, y, dmg) { // a blast at (x, y) reaches e for dmg: what gets through e's own veil, if it carries one
  if (e.kind !== 'unit' || !e.def.shield || !(dmg > 0) || !veilUp(e)) return dmg;
  const R = e.def.shield.radius, dx = x - e.x, dy = y - e.y, d = hyp(dx, dy); if (d <= R) return dmg; // (it went off under the dome)
  const left = soakVeil(s, e, dmg);
  ev(s, { k: 'veilshot', id: e.id, x: e.x + dx / d * R, y: e.y + dy / d * R, a: 0, side: e.side, proj: 'blast', broke: e.sh <= 0, big: dmg >= 600 });
  return left;
}
// How high the dome of veil g stands over the ground: a building's is flat (VEIL_H), the one a unit carries a globe round its middle.
function veilTop(g) { const d = g.def.shield; return d.mid ? d.mid + d.radius : d.radius * VEIL_H; }
// How high its glass is over a spot dx, dy from its middle.
function veilOverhead(g, dx, dy) { const d = g.def.shield, m = d.mid || 0; return m + (veilTop(g) - m) * Math.sqrt(Math.max(0, 1 - (dx * dx + dy * dy) / (d.radius * d.radius))); }
// The Aegis veil is a dome: radius R across the ground, VEIL_H x R high over its generator. Strikes from the sky meet it there,
// not on the ground (GEP 2026-12-16): an ICBM bursts where its arc first touches the dome, a lance stops on top of it. Heights
// are the view's own units (it draws the dome and the missile's arc from these numbers); the ground is 0. It stands 0.75 R
// high: a generator's ~290 (radius 390, GEP 2026-12-24), the Age 5 HQ's own ~73.
const VEIL_H = 0.75, ICBM_APEX = 300, ICBM_LIFT = 12, LANCE_TOP = 1000;
// Where an ICBM is at f (0 at launch, 1 on its mark): a ballistic arc from its silo, ICBM_APEX high at mid-flight.
function icbmPos(k, f) { return { x: k.sx + (k.tx - k.sx) * f, y: k.sy + (k.ty - k.sy) * f, h: ICBM_LIFT * (1 - f) + ICBM_APEX * dsin(Math.PI * f) }; }
// (Under the widest part of a globe counts as in it, down to the ground: the ring that shots meet on the map.)
function inDome(g, p) { const d = g.def.shield, R = d.radius, m = d.mid || 0, rh = veilTop(g) - m, h = Math.max(0, p.h - m), dx = p.x - g.x, dy = p.y - g.y; return (dx * dx + dy * dy) / (R * R) + h * h / (rh * rh) <= 1; }
// Follows strike k along path(f) from f0 to f1: the first charged veil of the defender whose dome it touches soaks what it can of
// dmg, then the next one it meets if that veil broke. Each hit is a 'veilhit' event up on the dome (stop: the veil held, the strike
// ends there). Returns what is left and the last place a veil caught it (at: null if none did).
function veilCatch(s, k, path, f0, f1, dmg) {
  let at = null;
  while (dmg > 0) {
    let g = null, fc = 2;
    for (const v of veilList(s)) {
      if (v.side === k.side || !veilUp(v) || !inDome(v, path(f1))) continue;
      let a = f0, b = f1;
      if (inDome(v, path(a))) a = b; // the veil came back up around it: caught where it is now
      while (b - a > 1e-5) { const m = (a + b) / 2; if (inDome(v, path(m))) b = m; else a = m; } // the point where it meets the dome
      if (b < fc) { fc = b; g = v; }
    }
    if (!g) break;
    const p = path(fc), m = 1 + strikeMod(s, k.pl, 'strikeVeil'); // veil-breaker doctrine: the veil loses m times what the strike does
    dmg = soakVeil(s, g, dmg * m) / m;
    at = { id: g.id, x: p.x, y: p.y, h: p.h };
    ev(s, { k: 'veilhit', id: g.id, kind: k.kind, x: p.x, y: p.y, h: p.h, gx: g.x, gy: g.y, R: g.def.shield.radius, broke: g.sh <= 0, stop: dmg <= 0 });
  }
  return { left: dmg, at };
}
function updateStrikes(s, dt) {
  unitVeils(s);
  for (const g of s.buildings) {
    if (!g.alive) continue;
    if (g.abmCd > 0) g.abmCd -= dt;
    if (g.def.shield && s.t - g.shT > g.def.shield.delay / (g.vrK || 1) && g.sh < g.shMax) g.sh = Math.min(g.shMax, g.sh + g.def.shield.regen * (1 + 0.35 * (g.level - 1)) * (g.vrK || 1) * powK(s, g) * dt); // vrK: the recharge doctrine; powK: slower on a brownout (it draws Energy)
  }
  for (const k of s.strikes) {
    if (!k.alive) continue;
    if (k.kind === 'plasma') { stepSalvo(s, k, dt); continue; }
    k.t += dt;
    const foe = 1 - k.side;
    if (k.kind === 'icbm') {
      const f = k.t / k.flight;
      // terminal phase: every finished, ready missile-defense battery of the defender whose ring it is headed into gets one shot at it
      if (f > 0.55) for (const g of s.buildings) {
        if (!k.alive) break;
        if (!g.alive || g.cons != null || g.side !== foe || !g.def.abm || g.abmCd > 0 || k.tried.has(g.id) || hyp(k.tx - g.x, k.ty - g.y) > g.def.abm.radius) continue;
        const ab = abmStats(g); k.tried.add(g.id); g.abmCd = ab.reload;
        const hit = s.rand() < ab.chance * (1 - strikeMod(s, k.pl, 'strikeEvade')); // the attacker's penetration aids
        ev(s, { k: 'intercept', id: k.id, from: g.id, x: g.x, y: g.y, hit, f });
        if (hit) { k.alive = false; k.killedAt = f; text(s, k.tx, k.ty - 40, 'ICBM INTERCEPTED', '#9cd2ff', 1.8, 13); }
      }
      // a charged veil of the defender stops it where its arc meets the dome; a veil that breaks lets the rest of the warhead fly on
      if (k.alive) {
        const f1 = Math.min(1, f), c = veilCatch(s, k, q => icbmPos(k, q), k.f0 || 0, f1, k.w.dmg);
        k.f0 = f1;
        if (c.at && c.left <= 0) { k.alive = false; text(s, c.at.x, c.at.y - 40, 'ICBM STOPPED BY VEIL', '#9cd2ff', 1.8, 13); }
        else if (c.at) { k.w.hqFrac *= c.left / k.w.dmg; k.w.dmg = c.left; } // a weaker blast, and a smaller share of an HQ
      }
      if (k.alive && f >= 1) { k.alive = false; explode(s, k.side, { age: MAX_AGE, dmgMult: 1, penMult: 1, pl: k.pl }, k.w, k.tx, k.ty, true); ev(s, { k: 'nuke', x: k.tx, y: k.ty, r: k.r }); }
    } else if (k.t >= k.flight) {
      k.shotT -= dt;
      if (k.shotT <= 0 && k.shots > 0) {
        k.shots--; k.shotT = 0.6;
        const an = s.rand() * Math.PI * 2, rr = Math.sqrt(s.rand()) * k.spread, x = k.tx + dcos(an) * rr, y = k.ty + dsin(an) * rr; // anywhere within spread of the mark, so every blast stays inside the ring
        // it comes straight down: a charged veil over the spot takes it on its dome, and only what breaks through reaches the ground
        const c = veilCatch(s, k, q => ({ x, y, h: LANCE_TOP * (1 - q) }), 0, 1, k.w.dmg);
        if (c.left > 0) {
          ev(s, { k: 'lance', x, y });
          explode(s, k.side, { age: MAX_AGE, dmgMult: 1, penMult: 1, pl: k.pl }, c.at ? Object.assign({}, k.w, { dmg: c.left, hqFrac: k.w.hqFrac * c.left / k.w.dmg }) : k.w, x, y, false);
        }
      }
      if (k.shots <= 0) k.alive = false;
    }
  }
  s.strikes = s.strikes.filter(k => k.alive);
}
// ---------- the Vesper plasma cannon's salvo (GEP 2026-12-18) ----------
// One strike holds the salvo: the mark (tx, ty), the ring (r) and its bolts. The cannon fires a bolt every `gap` seconds until
// `shots` are away; each picks its own spot anywhere within `spread` of the mark (so its blast stays inside the ring) and flies a
// towering lob from the cannon to it, higher the further it goes. A charged Aegis veil of the defender catches a bolt where the
// arc first meets its dome: a bolt the veil holds bursts there, one that breaks the veil comes down weaker by what it soaked.
const PLASMA_H0 = 40, PLASMA_V = 420, PLASMA_T0 = 2.4; // muzzle height, ground speed and time added to every flight
// Where bolt q of salvo k is at f (0 at the muzzle, 1 on its spot): heights are the view's own units, like icbmPos.
function plasmaPos(k, q, f) { return { x: k.sx + (q.x - k.sx) * f, y: k.sy + (q.y - k.sy) * f, h: PLASMA_H0 * (1 - f) + 4 * q.apex * f * (1 - f) }; }
function launchSalvo(s, b, tx, ty, r) {
  const st = b.def.strike;
  const k = { id: s.nextId++, kind: 'plasma', side: b.side, pl: b.pl, src: b.id, sx: b.x, sy: b.y, tx, ty, r, t: 0, alive: true, shots: st.shots, spread: st.spread, gap: st.gap, shotT: 0, bolts: [],
    w: { name: 'Vesper bolt', type: 'energy', dmg: st.dmg * strikeDmgK(s, b), pen: st.pen, splash: st.splash, strike: true, hqFrac: st.hqFrac * strikeDmgK(s, b), burn: true, proj: 'vesper' } };
  s.strikes.push(k);
  for (const P of teamOf(s, 1 - b.side)) P.strikeThreat = true;
  ev(s, { k: 'strike', id: k.id, kind: k.kind, side: b.side, x: b.x, y: b.y, tx, ty, r, flight: 0 });
  alert(s, b.side, 'Plasma salvo fired', 'Enemy plasma salvo incoming!');
}
function stepSalvo(s, k, dt) {
  k.t += dt; k.shotT -= dt;
  if (k.shots > 0 && k.shotT <= 0) {
    const n = k.bolts.length, an = s.rand() * Math.PI * 2, rr = Math.sqrt(s.rand()) * k.spread; // anywhere within spread of the mark
    const z = aimZone(s), x = Math.max(z.x0, Math.min(z.x1, k.tx + dcos(an) * rr)), y = Math.max(z.y0, Math.min(z.y1, k.ty + dsin(an) * rr)), d = hyp(x - k.sx, y - k.sy); // out over the sea too
    const q = { n, x, y, t: 0, f0: 0, flight: PLASMA_T0 + d / PLASMA_V, apex: Math.max(220, Math.min(760, d * 0.42)), dmg: k.w.dmg, alive: true };
    k.bolts.push(q); k.shots--; k.shotT = k.gap;
    ev(s, { k: 'plasmafire', id: k.id, src: k.src, side: k.side, n, x: k.sx, y: k.sy, tx: x, ty: y, flight: q.flight });
  }
  let live = k.shots > 0;
  for (const q of k.bolts) {
    if (!q.alive) continue;
    q.t += dt;
    const f = Math.min(1, q.t / q.flight), c = veilCatch(s, k, z => plasmaPos(k, q, z), q.f0, f, q.dmg);
    q.f0 = f;
    if (c.at && c.left <= 0) { q.alive = false; continue; } // the veil held: it burst on the dome
    if (c.at) q.dmg = c.left;
    if (f >= 1) {
      q.alive = false;
      const w = q.dmg < k.w.dmg ? Object.assign({}, k.w, { dmg: q.dmg, hqFrac: k.w.hqFrac * q.dmg / k.w.dmg }) : k.w;
      explode(s, k.side, { age: MAX_AGE, dmgMult: 1, penMult: 1, pl: k.pl }, w, q.x, q.y, false);
    } else live = true;
  }
  if (!live) k.alive = false;
}

// ---------- line works on the wall lines (GEP 2026-12-16) ----------
// Ditches, posts, traps and ward pylons (LINE_WORKS). Runs once a step, after the units have moved: what it sets (speed for the
// next step, cover, height, the dome) is read by movement, damage and range like the terrain's own flags.
const WORK_HX = 15, WORK_HY = 23; // a work's footprint (FOOT.line): half its depth across the lane line, half its height along it
const CREW_RESERVE = 24; // crews may go this far over the unit cap, so a line still gets its defenders when the field is full
const mobOfUnit = u => u.mob != null ? u.mob : (u.mob = TR ? TR.mobOf(u.def) : u.cls === 'cav' ? 1 : u.cls === 'veh' ? 2 : u.cls === 'arm' ? 3 : 0);
const inWork = (b, u) => Math.abs(u.x - b.x) <= WORK_HX && Math.abs(u.y - b.y) <= WORK_HY;
// the share of its speed a unit keeps while crossing a work; each level makes the crossing take 15% longer
function workSlow(b, mob) { const k = b.def.slow && b.def.slow[mob]; return k == null || k >= 1 ? 1 : k / (1 + 0.15 * (b.level - 1)); }
function workMult(b) { return 1 + 0.3 * (b.level - 1); } // trap damage: +30% per level
function postCap(b) { return Math.min(8, b.def.post.n + b.level - 1); } // +1 soldier per level
function postCover(b) { return Math.max(0.25, b.def.post.cover - 0.03 * (b.level - 1)); }
// the k-th place in a post: one staggered rank along the tile (every place within reach of the same enemies), soldiers a step apart
function postSpot(b, k) {
  const n = postCap(b), f = b.side === 0 ? 1 : -1, dx = k % 2 ? -3 : 3;
  return { x: b.x + f * dx, y: b.y - 20 + 40 * k / Math.max(1, n - 1) };
}
// A crew soldier walks to its place and stays there, firing at whatever comes into reach (lineWorks gives it cover and height).
// A crew whose work is gone (sold, wrecked) or was carried into the next Age is free: it joins the fight like any unit.
function crewKept(s, u) { const b = u.crewOf; if (b.alive && b.def.post && crewUnit(s, b) === u.key && b.side === u.side) return true; u.crewOf = null; u.inPost = false; return false; }
// The crew a post of this player's race keeps: the race's own unit in the Humanity crew's role (def.base), else its cheapest
// shooting foot soldier of that Age (Dwarves have no archers: their mottes take arbalesters).
const CREW_OF = {};
function crewUnit(s, b) {
  const k = b.def.post.unit, r = raceOf(s.players[plOf(b)]);
  if (r === 'human' || !RC) return k;
  const ck = r + ':' + k;
  if (CREW_OF[ck] === undefined) {
    const H = UNITS[k], ok = U => U.race === r && U.age === H.age && !U.commander && !U.support && !U.scout && !U.fly && U.cls === H.cls;
    const twin = Object.keys(UNITS).find(x => UNITS[x].base === k && ok(UNITS[x]));
    const shot = Object.keys(UNITS).filter(x => ok(UNITS[x]) && UNITS[x].weapons[0] && !UNITS[x].weapons[0].melee && !UNITS[x].weapons[0].minRange).sort((a, c) => UNITS[a].cost - UNITS[c].cost)[0];
    CREW_OF[ck] = twin || shot || k;
  }
  return CREW_OF[ck];
}
function crewMove(s, u, dt) {
  if (!crewKept(s, u)) return false;
  const p = postSpot(u.crewOf, u.crewK), dx = p.x - u.x, dy = p.y - u.y, d = hyp(dx, dy);
  u.moving = d > 0.5;
  if (u.moving) { const sp = Math.min(d, u.spd * dt); u.x += dx / d * sp; u.y += dy / d * sp; u.hx = dx / d; u.hy = dy / d; if (Math.abs(dx) > 1) u.face = dx > 0 ? 1 : -1; }
  else { u.x = p.x; u.y = p.y; u.face = u.aim ? (u.aim.x > u.x ? 1 : -1) : u.side === 0 ? 1 : -1; }
  return true;
}
const powK = (s, b) => { const P = !b.hq && s.players[plOf(b)]; return P && P.ratio != null ? P.ratio : 1; }; // the owner's Energy/Manpower share (1 = enough); the HQ's own veil (where it has one) needs none
function wardMax(s, b) { return b.def.ward.hp * (1 + 0.35 * (b.level - 1)) * (s.mode === 'match' ? 1 + s.players[plOf(b)].mods.shield : 1); }
// a hit on something under a ward pylon's dome: the dome soaks it up until it breaks
function domeSoak(s, t, dmg) {
  const d = t.dome;
  if (!d || !d.alive || !(d.sh > 0) || !(dmg > 0)) return dmg;
  const a = Math.min(d.sh, dmg); d.sh -= a; d.shT = s.t;
  if (d.sh <= 0) { d.sh = 0; ev(s, { k: 'domebreak', id: d.id, x: d.x, y: d.y, side: d.side }); }
  else if (s.t - (d.hitT || -9) > 0.12) { d.hitT = s.t; ev(s, { k: 'domehit', id: d.id, x: t.x, y: t.y, a: altOf(t), side: d.side }); }
  return dmg - a;
}
function lineWorks(s, live, dt) {
  // without a map nothing else sets these flags each step: what the works gave a unit last step wears off first
  if (!s.map) for (const u of live) if (u.lineFx) { u.terrK = 1; u.cover = 1; u.highK = 1; u.lineFx = false; }
  for (const u of live) if (u.crewOf) crewKept(s, u);
  const works = [];
  for (const b of s.buildings) if (b.alive && b.def.line && b.cons == null) works.push(b);
  if (!works.length) return;
  let army = null; // living units per seat, counted when the first crew is due
  // crews: each trench, motte or fighting position keeps its own crew of the Age's gun infantry. A finished work fills its
  // places one soldier at a time; after that a lost soldier is replaced every post.every seconds. They come from behind the line.
  for (const b of works) {
    const P = b.def.post;
    if (!P) continue;
    const ck = crewUnit(s, b);
    if (b.crewKey !== ck) { b.crewKey = ck; b.crewFull = false; b.crewT = null; } // new, or carried into the next Age: a fresh crew fills it quickly
    const cap = postCap(b), taken = new Array(cap).fill(false);
    for (const u of live) if (u.crewOf === b && u.crewK < cap) taken[u.crewK] = true;
    const k = taken.indexOf(false);
    if (k < 0) { b.crewFull = true; b.crewT = null; continue; }
    if (b.crewT == null) b.crewT = s.t + (b.crewFull ? P.every : 0); // the clock for a replacement starts when a place empties
    const by = b.by || 0, si = seatIx(plOf(b), by); // the crew counts against the cap of whoever built the work
    if (s.t < b.crewT || (army || (army = livingBySeat(s)))[si] >= unitCap(s, plOf(b), by) + CREW_RESERVE) continue;
    const p = postSpot(b, k), u = spawnUnit(s, plOf(b), ck, p.x - (b.side === 0 ? 36 : -36), p.y, b.level);
    if (by) u.k = by;
    army[si] = (army[si] || 0) + 1;
    u.hold = false; // a crew is never part of a wave (only matters until PR 27 removes waves; harmless after)
    u.crewOf = b; u.crewK = k; u.moving = true;
    b.crewT = s.t + (b.crewFull ? P.every : 0.8);
  }
  for (const u of live) {
    if (u.fly) continue;
    if (u.crewOf) { // in its place: cover, and height on a motte
      const b = u.crewOf, p = postSpot(b, u.crewK);
      u.inPost = hyp(u.x - p.x, u.y - p.y) < 5;
      if (u.inPost) {
        const c = postCover(b), h = b.def.post.high || 1;
        if (c < 1) u.cover = Math.min(u.cover != null ? u.cover : 1, c);
        if (h > 1) u.highK = Math.max(u.highK || 1, h);
        u.lineFx = true;
        // it holds its place: a foe that walked out of its reach is dropped, not chased (pickTarget only offers foes in reach)
        for (let wi = 0; wi < u.ws.length; wi++) { const st = u.ws[wi], t = st.target; if (t && (!t.alive || gapTo(u, t) > rangeOf(u, u.weapons[wi]))) st.target = null; }
      }
    } else if (u.inPost) u.inPost = false;
    // enemy works under it: slowed, pinned down, impaled, burnt; tanks flatten wire
    let k = 1, pin = false;
    for (const b of works) {
      if (b.side === u.side || !inWork(b, u)) continue;
      const d = b.def, mob = mobOfUnit(u);
      k = Math.min(k, workSlow(b, mob));
      if (d.pin) pin = true;
      if (d.hit && mob === 1 && u.staked !== b.id) { // stakes: each rider is impaled once per stake field, and its charge is broken
        u.staked = b.id; u.charged = true; u.killType = 'pierce'; u.killProj = 'arrow';
        const dmg = damage({ age: b.age, dmgMult: workMult(b) }, d.hit, u).dmg;
        hurt(s, u, dmg, b.side, false, plOf(b));
        if (dmg > 0) text(s, u.x, u.y - 16, 'IMPALED', '#ff8a3d', 0.9);
        ev(s, { k: 'impale', id: b.id, x: u.x, y: u.y });
      }
      if (d.dot) { u.killType = 'fire'; u.killProj = 'beam'; hurt(s, u, damage({ age: b.age, dmgMult: workMult(b) }, d.dot, u).dmg * dt, b.side, false, plOf(b)); }
      if (d.crush && (mob === 3 || mob === 4)) { // a tank or walker rolls the wire flat
        hurt(s, b, b.maxHp / d.crush * dt, u.side, true, plOf(u));
        if (s.t - (b.crushT || -9) > 0.4) { b.crushT = s.t; ev(s, { k: 'wirecrush', id: b.id, x: u.x, y: u.y }); }
      }
    }
    if (k < 1) { u.terrK = (s.map ? u.terrK || 1 : 1) * k; u.lineFx = true; }
    if (pin) {
      // down in a moat, ditch or mire it cannot fight, so it keeps wading on toward the far bank
      for (const st of u.ws) if (st.cd < dt * 1.5) st.cd = dt * 1.5;
      if (!u.moving) { u.x += (u.side === 0 ? 1 : -1) * u.spd * k * dt; u.moving = true; }
      u.pinned = true;
    } else if (u.pinned) u.pinned = false;
  }
  for (const b of works) { if (b.def.burst) claymore(s, b, live, dt); if (b.def.ward) wardDome(s, b, live, dt); }
}
// A claymore belt: when soldiers or riders come at the line inside its fan, one claymore fires steel through everyone in the fan
// (full damage out to 25, half at the edge of its reach); the crew lays a new one every rearm seconds.
function claymore(s, b, live, dt) {
  const B = b.def.burst, f = b.side === 0 ? 1 : -1, R = B.range;
  if (b.charges == null) { b.charges = B.charges; b.timer = 0; }
  if (b.charges < B.charges) { b.timer += dt; if (b.timer >= B.rearm) { b.timer = 0; b.charges++; } }
  if (b.charges <= 0 || b.burstT > s.t) return;
  const inFan = u => { const dx = f * (u.x - b.x); return dx >= -6 && dx <= R && Math.abs(u.y - b.y) <= 18 + Math.max(0, dx) * 0.55; };
  if (!live.some(u => u.alive && !u.fly && u.side !== b.side && (u.cls === 'inf' || u.cls === 'hinf' || u.cls === 'cav') && inFan(u) && f * (u.x - b.x) <= R * 0.8)) return;
  b.charges--; b.burstT = s.t + 0.5;
  const att = { age: b.age, dmgMult: workMult(b) };
  for (const u of live) {
    if (!u.alive || u.fly || u.side === b.side || !inFan(u)) continue;
    const dx = Math.max(0, f * (u.x - b.x)), fall = dx <= 25 ? 1 : 1 - 0.5 * (dx - 25) / (R - 25);
    u.killType = 'pierce'; u.killProj = 'bullet';
    hurt(s, u, damage(att, B, u).dmg * fall, b.side, false, plOf(b));
  }
  ev(s, { k: 'claymore', id: b.id, x: b.x, y: b.y, f, r: R, side: b.side });
}
// A ward pylon's dome: everything of its side under it (ground units, buildings, the pylon itself) is shielded while it holds.
function wardDome(s, b, live, dt) {
  const w = b.def.ward, m = wardMax(s, b);
  if (b.shMax == null) { b.shMax = b.sh = m; b.shT = -99; }
  if (m !== b.shMax) { b.sh = Math.max(0, Math.min(m, b.sh + m - b.shMax)); b.shMax = m; } // upgrades and doctrines change its size
  if (s.t - b.shT > w.delay && b.sh < b.shMax) b.sh = Math.min(b.shMax, b.sh + w.regen * (1 + 0.35 * (b.level - 1)) * powK(s, b) * dt); // slower on a brownout (it draws Energy)
  if (!(b.sh > 0)) return;
  const until = s.t + dt * 1.5;
  for (const u of live) if (u.alive && !u.fly && u.side === b.side && Math.abs(u.x - b.x) < w.r && hyp(u.x - b.x, u.y - b.y) < w.r) { u.dome = b; u.domeT = until; }
  for (const o of s.buildings) if (o.alive && o.side === b.side && Math.abs(o.x - b.x) < w.r && hyp(o.x - b.x, o.y - b.y) < w.r) { o.dome = b; o.domeT = until; }
}
// What a line work is doing right now, for its panel
function workStatus(s, b) {
  const d = b.def;
  if (!d.line || b.cons != null) return '';
  const out = [];
  if (d.post) { const n = s.units.filter(u => u.alive && u.crewOf === b && u.inPost).length, cap = postCap(b), nm = UNITS[b.crewKey || d.post.unit].name.toLowerCase().replace(/man$/, 'men').replace(/er$/, 'ers'); out.push(`crew: ${n} of ${cap} ${nm}${n < cap && b.crewT > s.t ? `, next in ${Math.ceil(b.crewT - s.t)}s` : ''}, ${Math.round((1 - postCover(b)) * 100)}% cover`); }
  if (d.ward) out.push(`dome ${Math.round(b.sh || 0)} of ${Math.round(b.shMax || wardMax(s, b))}`);
  if (d.burst) out.push(`${b.charges != null ? b.charges : d.burst.charges} of ${d.burst.charges} claymores ready`);
  if (d.slow) { const k = d.slow[0] < 1 ? workSlow(b, 0) : null, kt = workSlow(b, 3); out.push(`crossing speed: soldiers ${Math.round((k == null ? 1 : k) * 100)}%, tanks ${Math.round(kt * 100)}%`); }
  return out.join('; ');
}
// The line works' helpers for the view and the tests. A global of their own rather than a name in the api literal at the end
// of this file: every open change adds its names there, and two additions at one spot cannot merge.
root.SimWorks = { LINE_WORKS, workStatus, postSpot, postCap, postCover, workSlow, wardMax, inWork };

// ---------- vision ----------
function watchOf(s, side) { let w = 0; for (const P of s.players) if (P.side === side && P.watch > w) w = P.watch; return w; } // allies share their watch posts
function updateVision(s) {
  const standing = new Set(); for (const b of s.buildings) if (b.alive) standing.add(b.id); // to forget remembered buildings that fell
  for (const side of [0, 1]) {
    const R = s.reveal[side], vis = new Set(), seen = s.seen[side];
    const src = s.units.filter(u => u.alive && u.side === side).concat(s.buildings.filter(b => b.alive && b.side === side));
    const foes = s.units.filter(u => u.alive && u.side !== side).concat(s.buildings.filter(b => b.alive && b.side !== side));
    // Late-game speed (2026-12-16): each watcher's sight is worked out once (it was again for every enemy) and the watchers are
    // sorted along the lane, so an enemy is only held against the watchers within sight of it along x. Who is seen is unchanged:
    // the ones left out could not pass the |dx| < sight test below. A watcher with no usable position or sight never sees anything.
    const eyes = []; let maxSr = 0;
    for (const o of src) { const sr = sightOf(o) * (o.highK > 1 ? 1 + (o.highK - 1) * 1.25 : 1); if (sr === sr && o.x === o.x) { eyes.push({ x: o.x, y: o.y, sr }); if (sr > maxSr) maxSr = sr; } }
    eyes.sort((a, b) => a.x - b.x);
    const crews = HAS_SEA ? src.filter(o => o.fly && bombs(o)) : []; // bomber crews: they spot ships from far off (SEA_SEEK)
    const posts = HAS_SEA ? src.filter(seaPost).map(o => ({ x: o.x, y: o.y, r: seaWatch(o) })) : []; // sea defenses: every ship in reach of their guns (seaWatch)
    for (const e of foes) {
      const wx = watchOf(s, side);
      let v = R.all > 0 || (R.blds > 0 && e.kind === 'building') || (wx > 0 && (side === 0 ? e.x <= wx : e.x >= W - wx));
      const hid = e.hide < 1 && !(e.shotT > s.t) ? e.hide : 1; // woods hide soldiers and riders until they open fire
      if (!v) {
        const lim = (hid > 0 ? maxSr * hid : 0) + e.r + 1, lo = e.x - lim, hi = e.x + lim; // no watcher outside lo..hi is close enough
        let a = 0, b = eyes.length; while (a < b) { const m = (a + b) >> 1; if (eyes[m].x < lo) a = m + 1; else b = m; }
        for (let k = a; k < eyes.length; k++) { const o = eyes[k]; if (o.x > hi) break; const sr = o.sr * hid + e.r; if (Math.abs(o.x - e.x) < sr && hyp(o.x - e.x, o.y - e.y) < sr) { v = true; break; } }
      }
      if (!v && e.cls === 'ship') v = crews.some(o => hyp(o.x - e.x, o.y - e.y) < SEA_SEEK + e.r);
      if (!v && e.sea) v = posts.some(o => hyp(o.x - e.x, o.y - e.y) < o.r + e.r);
      if (e.sub && !e.det) v = false; // below the surface: only sonar finds it (sonarTick)
      if (v) { vis.add(e.id); if (e.kind === 'building') seen.set(e.id, { x: e.x, y: e.y, key: e.key, def: e.def, age: e.age, hq: e.hq, hp: e.hp, maxHp: e.maxHp, level: e.level, side: e.side, r: e.r }); }
    }
    // Forget remembered buildings once they are seen destroyed.
    const prev = s.vis[side];
    for (const [id] of seen) if (!standing.has(id) && (prev.has(id) || R.all > 0)) seen.delete(id);
    s.vis[side] = vis;
  }
}

// ---------- line of sight (GEP 2026-12-16) ----------
// "A straight line attack shouldn't hit over a hill or a mountain, a weapon that hits curve could hit over some obstacles at
// certain angles." Hills, houses, boulders and deep woods (terrain.js sightLine) stand in the way of everything that flies
// straight: bullets, beams, rockets, tank and anti-tank guns. Curved fire comes down from above: arrows and bolts are lobbed and
// artillery shells (mortars, rocket salvos, howitzers, the Choir) fall steeply, so they clear what stands mid-way and only
// cover close to the target, on the side the shot comes from, still shields it. Bombs, sky spells and blades need no line.
// A unit whose target is in range but out of sight walks on (round the house, up the hill, into the wood) until it has a clear
// shot instead of firing into the hill; a target it cannot get a clear shot at within LOS_GIVEUP seconds, or whose shots keep
// hitting cover, it drops for NOSHOT_T seconds. Buildings and second guns cannot walk: they only pick targets they can see.
// Units are drawn bigger than life; their heights here are life size next to the houses and trees, in the map's height
// units (hilltops stand 11-18 above the plain).
const EYE = { inf: 2.6, hinf: 3, cav: 3.6, veh: 3, arm: 3.2, ship: 6, sub: 1 }, BODY = { inf: 1.6, hinf: 1.9, cav: 2.4, veh: 2, arm: 2, ship: 3, sub: 0.6 };
const WALKER_H = { sepulchre: [7, 4.5], colossus: [18, 11], choir: [5, 3] }; // [eyes, body] of the walking machines
const TOWER_EYE = { tower: 9, castle: 12, rws: 5, hardfort: 4, bastion: 6, lanceshrine: 10, citadel: 12, warding: 9, veilgen: 6 }; // tall defenses fire from up high
const HQ_EYE = [0, 9, 7, 3, 6, 12]; // keep towers, star fort bastions, command bunker, command center, basilica (by Age)
const LOS_RECHECK = 0.2, LOS_GIVEUP = 6, NOSHOT_T = 8, WASTED_MAX = 3;
function eyeOf(o) {
  if (o.kind === 'building') return o.hq ? HQ_EYE[o.age] || 6 : TOWER_EYE[o.key] || 3;
  const wk = WALKER_H[o.def.look]; if (wk) return wk[0] * (o.def.size || 1);
  return (EYE[o.cls] || 2.6) * (o.def.scale || 1);
}
function bodyOf(o) {
  if (o.kind === 'building') return o.wall ? 3 : o.hq ? 8 : 4;
  const wk = WALKER_H[o.def.look]; if (wk) return wk[1] * (o.def.size || 1);
  return (BODY[o.cls] || 1.6) * (o.def.scale || 1);
}
// how high a curved shot rises above the straight line, per px of its length (0: it flies straight)
function arcOf(w) { return w.proj === 'arrow' ? 0.22 : w.proj === 'bolt' ? 0.12 : w.splash && w.minRange ? 0.3 : 0; }
// How high an artillery shell flies (GEP 2026-12-17: "a bigger arc, same distance"). Guns that fire over the lane (arcOf's
// splash + minRange weapons: mortars, rocket salvos, howitzers, the Choir) fire high, as guns firing indirect do: steepest at
// their nearest range, flattening toward full range, a mortar steepest of all. The views alone use this, to draw the shell and
// to lay the barrel: the shell still lands when projSpeed says, and the drawn apex never falls below the arcOf line that the
// sight rule lets over cover. Returns { el: launch angle (radians), h: apex height }, the apex of a thrown body's parabola.
const LOB_DEG = { mortar: [80, 64], rocket: [60, 50], gun: [72, 52] }; // launch angle at minRange, at full range
function shellLob(w, d) {
  const band = LOB_DEG[/mortar/i.test(w.name) ? 'mortar' : /rocket/i.test(w.name) ? 'rocket' : 'gun'], m = w.minRange || 0;
  const f = Math.max(0, Math.min(1, (d - m) / Math.max(1, w.range - m))), el = (band[0] + (band[1] - band[0]) * f) * Math.PI / 180;
  return { el, h: Math.max(arcOf(w), dsin(el) / dcos(el) / 4) * d };
}
function needsLine(w) { return !w.melee && w.proj !== 'bomb' && !w.sky && !w.strike; }
// heights above the plain: a shooter's muzzle and a target's body (aircraft fly at their altitude)
function zEye(s, o) { return o.fly ? altOf(o) : TR.groundAt(s.map, o.x, o.y) + eyeOf(o); }
function zBody(s, o) { return o.fly ? altOf(o) : TR.groundAt(s.map, o.x, o.y) + bodyOf(o); }
// where cover would stop a shot of weapon w from u at t (null: the way is clear)
function lineBlock(s, u, w, t) {
  if (!s.map || !needsLine(w) || t.point) return null;
  return TR.sightLine(s.map, u.x, u.y, zEye(s, u), t.x, t.y, zBody(s, t), arcOf(w) * dist(u, t), u.r || 0, (t.r || 0) + 2,
    u.fly ? -1 : TR.ownAt(s.map, u.x, u.y), t.fly ? -1 : TR.ownAt(s.map, t.x, t.y));
}
function canHit(s, u, w, t) { return !lineBlock(s, u, w, t); }
function noShotOf(s, u, e) { if (u.noShot) for (const n of u.noShot) if (n.id === e.id && n.until > s.t) return true; return false; }
function giveUpOn(s, u, t) {
  const l = (u.noShot || []).filter(n => n.until > s.t && n.id !== t.id);
  l.push({ id: t.id, until: s.t + NOSHOT_T }); if (l.length > 6) l.shift();
  u.noShot = l;
  for (const st of u.ws) if (st.target === t) { st.target = null; st.retarget = 0; }
}
// pickTarget: a target this weapon cannot see from here is worth 30% to a unit's main weapon (it can walk to a clear shot) and
// nothing to a building or a second gun. One given up on is only taken again once it stands in plain sight and in range.
// d: distance to the target's edge.
function sightK(s, u, wi, w, e, d) {
  const near = d - (u.r || 0) <= rangeOf(u, w);
  if (u.noShot && noShotOf(s, u, e)) return near && canHit(s, u, w, e) ? 1 : 0;
  if (!near || canHit(s, u, w, e)) return 1;
  return u.kind === 'unit' && wi === 0 ? 0.3 : 0;
}
// Where to stand for a clear shot at t: the nearest spot the unit can walk to, in range (and past its minimum range), from which
// it sees t. Spots round the unit come first (a step out from behind the corner, up the slope, to the edge of the wood), then
// spots round the target at a flank. null if none is near: the unit then walks straight at the target.
function shotSpot(s, u, w, t) {
  const map = s.map, m = u.mob != null ? u.mob : TR.mobOf(u.def);
  if (m == null || m < 0) return null;
  const far = rangeOf(u, w) + (t.r || 0) + u.r, near = w.minRange ? w.minRange + (t.r || 0) : 0, bz = zBody(s, t), own1 = t.fly ? -1 : TR.ownAt(map, t.x, t.y);
  const dx = u.x - t.x, dy = u.y - t.y, D = hyp(dx, dy) || 1, a0 = datan2(dy, dx);
  let best = null, bd = Infinity;
  const at = (x, y) => {
    const dd = hyp(x - u.x, y - u.y), dt = hyp(x - t.x, y - t.y);
    if (dd >= bd || dt > far * 0.95 || dt < near || !TR.canStand(map, m, x, y)) return;
    if (TR.sightLine(map, x, y, TR.groundAt(map, x, y) + eyeOf(u), t.x, t.y, bz, arcOf(w) * dt, u.r, (t.r || 0) + 2, TR.ownAt(map, x, y), own1)) return;
    bd = dd; best = { x, y };
  };
  for (const r of [16, 32, 56]) for (let k = 0; k < 8; k++) at(u.x + dcos(k * Math.PI / 4) * r, u.y + dsin(k * Math.PI / 4) * r);
  for (const f of [1, 0.7]) for (const da of [0.5, -0.5, 1, -1, 1.6, -1.6, 2.4, -2.4]) { const r = Math.min(D, far * 0.9) * f; at(t.x + dcos(a0 + da) * r, t.y + dsin(a0 + da) * r); }
  return best;
}
// The step's range check with the line of fire in it: a target in range that the weapon cannot see counts as out of range (-1),
// so the unit walks on (to u.losSpot if it found one) instead of firing into the hill. The answer is kept LOS_RECHECK s per weapon.
function fireRange(s, u, wi, t, d) {
  const w = u.weapons[wi], rg = rangeOf(u, w), st = u.ws[wi];
  if (d > rg || !s.map || !needsLine(w) || t.point) return rg;
  if (st.losId !== t.id || !(s.t < st.losT)) { st.losId = t.id; st.losT = s.t + LOS_RECHECK; st.losOk = canHit(s, u, w, t); }
  if (st.losOk) { st.blockT = null; return rg; }
  const walker = u.kind === 'unit' && wi === 0;
  if (wi === 0) u.blind = s.t + LOS_RECHECK + 0.1; // the unit panel says why it is not firing (terrain.js info)
  if (u.noShot && noShotOf(s, u, t)) { giveUpOn(s, u, t); return -1; } // given up on before, and hidden again: no second chase
  if (walker && !u.fly) { // where to go for a clear shot (looked for again once reached, or after a while)
    const sp = u.losSpot;
    if (!sp || sp.id !== t.id || s.t > sp.until || (!sp.none && hyp(sp.x - u.x, sp.y - u.y) < 3)) {
      const q = shotSpot(s, u, w, t);
      u.losSpot = q ? { x: q.x, y: q.y, id: t.id, alive: true, r: 0, until: s.t + 2.5 } : { id: t.id, until: s.t + 1, none: true };
    }
  }
  // the time it may spend on it: longer while it has a spot to walk to than while it can only walk at the target and hope
  const going = walker && u.losSpot && !u.losSpot.none && u.losSpot.id === t.id;
  if (st.blockId !== t.id || st.blockT == null) { st.blockId = t.id; st.blockT = s.t; }
  else if (s.t - st.blockT > (walker ? (going ? LOS_GIVEUP * 2.5 : LOS_GIVEUP) : 0.6)) { st.blockT = null; giveUpOn(s, u, t); }
  return -1;
}
// what a unit walks to when its target is in range but hidden: its firing spot if it has one, else the target itself
function chaseOf(u, t, rg) { const sp = u.losSpot; return rg < 0 && sp && !sp.none && sp.id === t.id ? sp : t; }
// Straight shots (bullets, beams, arrows, bolts, rockets without a blast) meet whatever cover stands between the shooter and
// the target when they are fired: coverAhead returns that point (terrain.js sightLine), or null for a clear line. Shells and
// rockets that burst on a spot are not checked (the shooter only fires them with a clear line, see fireRange).
function coverAhead(s, u, w, t) {
  const z0 = u.fly ? altOf(u) : TR.groundAt(s.map, u.x, u.y) + eyeOf(u), L = hyp(t.x - u.x, t.y - u.y);
  return TR.sightLine(s.map, u.x, u.y, z0, t.x, t.y, zBody(s, t), arcOf(w) * L, u.r || 0, (t.r || 0) + 2, u.fly ? -1 : TR.ownAt(s.map, u.x, u.y), t.fly ? -1 : TR.ownAt(s.map, t.x, t.y)) || null;
}
// Torpedoes run under the water (GEP 2026-12-19: never through the island's shallows, the shore band or over land): where the
// run from u to t would run aground (terrain.js torpRun), or null. A sea building lets go at the water's edge in front of it,
// and a torpedo at one runs up to the shore under its pier.
function torpBlock(s, u, t) {
  if (!TR || !s.map || !s.map.sea || t.point) return null;
  return TR.torpRun(s.map, u.x, u.y, t.x, t.y, u.kind === 'building' ? u.r + 60 : 0, t.kind === 'building' ? t.r + 60 : t.r || 0);
}
// A shot that met cover lands on it: the cover takes it (terrain.js shotCover) and the view shows the impact there. A weapon
// whose shots keep hitting cover gives that target up for a while.
function landOnCover(s, p) {
  const t = p.target, w = p.w, src = p.src, b = p.block;
  const dmg = w.dmg * (p.att && p.att.dmgMult || 1);
  TR.shotCover(s, b, dmg, w.type, w.burn);
  ev(s, { k: 'hit', x: b.x, y: b.y, a: Math.max(0, b.z - b.g) * 0.93, type: w.type, proj: w.proj, cls: b.what === 'house' || b.what === 'rock' || b.what === 'wall' ? 'str' : 'ground', dmg, block: b.what, pl: p.att && p.att.pl, ag: p.att ? p.att.age : 1 });
  const wi = src && src.weapons ? src.weapons.indexOf(w) : -1, st = wi >= 0 ? src.ws[wi] : null;
  if (st && src.alive) {
    st.losT = 0; // look again before the next shot
    if (st.wasteId === t.id && s.t - st.wasteT < 6) st.waste++; else { st.wasteId = t.id; st.waste = 1; }
    st.wasteT = s.t;
    if (st.waste >= WASTED_MAX && t.alive) giveUpOn(s, src, t);
  }
}

// ---------- the sea (GEP 2026-12-19: sea buildings and naval units) ----------
// Sea buildings stand on the shore of a map with a sea (the coast, the island) and put their ships out at the
// nearest water deep and wide enough for a hull (terrain.js seaLaunch). Warships of the fighter, artillery and underwater lines
// sail for the enemy's end of the sea (terrain.js seaField) and fight whatever they meet on the way; fishing boats work their
// own half of the sea and run home from enemy warships; support ships keep behind the
// leading warship of their side, repair the most damaged ships near them and spur the gunners of ships around them.
// Submarines are hidden below the surface: only a sonar or lookouts (def.sonar on support ships, destroyers, frigates, hunter
// submarines and every sea defense), an enemy hull passing right over one, or its own shots (shotT) give it away.
const FISH_FLEE = 260, FLEE_T = 5, SUB_CONTACT = 34, SHORE_SEEK = 200;
// Ships turn slowly, the big ones slowest (GEP 2026-12-20: "if a ship has to turn to aim, it doesn't turn instantly, make the
// turn a bit slower to add realism, i don't want to see a massive ship spinning around while changing between targets"): a hull
// turns at SHIP_TURN_R / r radians a second under way (a galley about 27 degrees a second, a battleship 18, a supercarrier 15)
// and at PIVOT_K of that with no way on (holding to fire); turrets traverse at TURRET_R / r (a destroyer's 32 degrees a second,
// a battleship's 25). The main gun fires only within its arc (def.aim): bow guns within BOW_ARC of the bow, a broadside within
// SIDE_ARC of a beam, a turret once it bears (TURRET_ARC); the lighter guns (secondary batteries, swivels, flak, CIWS, ASW) fire
// every way. A ship keeps its target rather than swing to another (pickTarget).
const SHIP_TURN_R = 6.5, PIVOT_K = 0.7, TURRET_R = 9, BOW_ARC = 0.35, SIDE_ARC = 0.5, TURRET_ARC = 0.1, FLEET_FIGHT = 90;
const hullTurn = u => SHIP_TURN_R / Math.max(8, u.r), turretTurn = u => TURRET_R / Math.max(8, u.r);
const headOf = u => datan2(u.hy, u.hx);
// How far (radians, signed) the main gun still has to turn to bear on t: the turrets, or the hull (bow or the nearer beam)
function gunOff(u, t) {
  const b = datan2(t.y - u.y, t.x - u.x), aim = u.def.aim;
  if (aim === 'turret') return angDiff(b, u.gunA != null ? u.gunA : headOf(u));
  const h = headOf(u);
  if (aim === 'side') { const l = angDiff(b - Math.PI / 2, h), r = angDiff(b + Math.PI / 2, h); return Math.abs(l) <= Math.abs(r) ? l : r; }
  return angDiff(b, h);
}
function shipCanFire(u, t, wi) {
  const a = u.def.aim; if (wi !== 0 || !a) return true;
  return Math.abs(gunOff(u, t)) <= (a === 'turret' ? TURRET_ARC : a === 'side' ? SIDE_ARC : BOW_ARC);
}
// seconds the main gun needs to come round onto t (pickTarget prefers what it already bears on)
function layTime(u, t) { const a = u.def.aim; return a ? Math.abs(gunOff(u, t)) / (a === 'turret' ? turretTurn(u) : hullTurn(u) * PIVOT_K) : 0; }
function launchOf(s, b) {
  if (b.lx == null) { const ud = UNITS[b.def.unit], far = quayFace(s, b.x, b.y), p = s.map && TR.seaLaunch(s.map, b.x, b.y, ud && ((ud.sub && !ud.swim) || ud.stayOff) ? TR.SUBM : TR.SHIP, far); b.lx = p ? p.x : far ? b.x + backDir(b.x) * 72 : b.x; b.ly = p ? p.y : far ? b.y : b.y + 72; }
  return { x: b.lx, y: b.ly };
}
function launchShips(s, b, n, by) { // by: the seat whose ships they are (unitCap)
  const L = launchOf(s, b), dir = b.side === 0 ? 1 : -1, far = quayFace(s, b.x, b.y);
  const laneY = far && shoreY(s, b.pl) != null ? shoreY(s, b.pl) + seaDir(s, b.y) * 80 : L.y; // (from the back shore: the sea beside the base, once it is round it)
  for (let k = 0; k < n; k++) {
    const u = spawnUnit(s, b.pl, b.def.unit, L.x + (far ? 0 : dir * (k >> 1) * 22), L.y + (far ? (k >> 1) * 22 : 0) + (k & 1) * 16 + (s.rand() * 6 - 3), b.level, kitFor(s, b));
    u.from = b.id; u.blv = b.level; u.homeX = L.x; u.homeY = L.y; if (by) u.k = by;
    u.laneY = laneY + (s.map && s.map.sea && s.map.sea.y < laneY ? -1 : 1) * (8 + s.rand() * 120); // its own lane across the sea (terrain.js steerSea)
    if (u.def.fish) fishSpot(s, u);
    if (u.def.carrier) { u.wing = u.def.carrier[b.wing] ? b.wing : Object.keys(u.def.carrier)[0]; u.stock = wingSize(u); } // it puts out with its air wing aboard
  }
}
// A fishing ground in the boat's own half of the sea, clear of the shore (drawn from the match's random numbers): the near
// half of it, as the boats are slow
function fishSpot(s, u) {
  const map = s.map, sgn = map && map.sea ? (map.sea.y > u.homeY ? 1 : -1) : 1, far = quayFace(s, u.homeX, u.homeY); // far: from the shore behind the base, whose boats fish the water there
  for (let k = 0; k < 16; k++) {
    const near = HQ_X - 20, fx = far ? 24 + s.rand() * (LAND_X - 90) : near + s.rand() * (W / 2 - 220 - near) * 0.5, x = u.side === 0 ? fx : W - fx;
    const y = far ? u.homeY + (s.rand() - 0.5) * 320 : u.homeY + sgn * (24 + s.rand() * 150);
    if (TR && TR.seaOk(map, x, y) && TR.seaOk(map, x, y - 22) && TR.seaOk(map, x, y + 22)) { u.fishX = x; u.fishY = y; return; }
  }
  u.fishX = u.homeX + (far ? 0 : u.side === 0 ? 140 : -140); u.fishY = u.homeY + sgn * 40;
}
// A fishing building's turn. It earns what the land Material building of its Age earns (recalc: levels, doctrines, perks and race
// alike) for as long as its one boat is afloat, sailing out, fishing or running home alike. The boat puts out the moment the
// building is finished; sunk, it takes a full training time to replace, and until then the building earns nothing (b.boat 0).
// A level or an Age refit passes to the boat where it lies. It takes no unit spot, so no cap holds it back.
function boatOf(s, b) { for (const u of s.units) if (u.alive && u.from === b.id && u.def.fish) return u; return null; }
function wharfStep(s, b, P, dt) {
  const u = boatOf(s, b);
  if (u) { b.prog = 0; if (u.key !== b.def.unit || u.lvl !== 1 + SPAWN_LV * (b.level - 1)) renewBoat(s, b, u); return; }
  if (b.boat) { b.boat = 0; b.prog = 0; recalc(s, b.pl); }
  else if (b.boat == null) b.prog = 1;
  b.prog += dt * spawnRate(P, b.def) / UNITS[b.def.unit].cycle;
  if (b.prog < 1) return;
  const lost = b.boat === 0;
  launchShips(s, b, 1, b.by || 0); b.prog = 0; b.boat = 1;
  if (lost) recalc(s, b.pl);
}
function renewBoat(s, b, u) {
  const n = spawnUnit(s, b.pl, b.def.unit, u.x, u.y, b.level, 0);
  n.hp = n.maxHp * u.hp / u.maxHp;
  for (const k of ['from', 'k', 'homeX', 'homeY', 'laneY', 'fishX', 'fishY', 'fleeT', 'hx', 'hy', 'face']) if (u[k] !== undefined) n[k] = u[k];
  n.blv = b.level; u.alive = false; u.gone = true;
}
// support ships: the leading warship of the side (furthest toward the enemy), and the spot a little behind it
function fleetSpot(s, u) {
  const dir = u.side === 0 ? 1 : -1;
  let lead = null;
  for (const o of s.units) if (o.alive && o.sea && o.side === u.side && !o.def.fish && !o.def.fleet && o.weapons.length && (!lead || dir * o.x > dir * lead.x)) lead = o;
  if (!lead) return { x: u.homeX + (quayFace(s, u.homeX, u.homeY) ? 0 : dir * 160), y: u.homeY + ((u.id % 3) - 1) * 24 };
  return { x: lead.x - dir * (64 + (u.id % 3) * 22), y: lead.y + ((u.id % 3) - 1) * 28 };
}
// the navy's support-ship doctrine (fleet): repairs, wards and the spur on nearby ships, all stronger
function fleetK(s, o) { const P = s.mode === 'match' && s.players[o.pl]; return P ? 1 + P.mods.fleet : 1; }
function fleetRepair(s, u) {
  const r = u.def.fleet.repair; if (!r || u.repT > s.t) return;
  const amt = r.amt * (1 + 0.1 * ((u.blv || 1) - 1)) * fleetK(s, u), list = [];
  for (const o of s.units) if (o.alive && o.sea && o.side === u.side && o.hp < o.maxHp && Math.abs(o.x - u.x) < r.range && hyp(o.x - u.x, o.y - u.y) < r.range) list.push(o);
  if (!list.length) return;
  list.sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp || a.id - b.id);
  for (let i = 0; i < r.n && i < list.length; i++) { const o = list[i], add = Math.min(amt, o.maxHp - o.hp); o.hp += add; ev(s, { k: 'heal', id: u.id, tid: o.id, x: o.x, y: o.y, a: 0, amt: add, fleet: true }); }
  u.repT = s.t + r.cd;
}
// A support ship's ward (GEP 2026-12-19: "buffs, shields, repairs, etc (dont over tune it)"): every cd seconds the ship near it
// hit most lately gets a ward that soaks amt damage for t seconds (a healer's barrier: giveWard), one ship at a time.
function fleetShield(s, u) {
  const sh = u.def.fleet.shield; if (!sh || u.wardCd > s.t) return;
  let best = null;
  for (const o of s.units) if (o.alive && o.sea && !o.sub && o.side === u.side && o.hurtT > s.t - 2 && !(o.wardT > s.t) && Math.abs(o.x - u.x) < sh.r && hyp(o.x - u.x, o.y - u.y) < sh.r && (!best || o.hurtT > best.hurtT)) best = o;
  if (!best) return;
  giveWard(s, best, sh.amt * (1 + 0.1 * ((u.blv || 1) - 1)) * fleetK(s, u), sh.t, 1);
  u.wardCd = s.t + sh.cd;
  ev(s, { k: 'guard', id: u.id, x: u.x, y: u.y, ids: [best.id] });
}
// ... and it stops the enemy's torpedoes (GEP: "capable to destroy enemy torpedos"): every cd seconds the nearest one running
// within r of it, at any of its own side's ships (its boats, guns or wards: the view shows a burst in the water)
function fleetScreen(s, u) {
  const sc = u.def.fleet.screen; if (!sc || u.screenT > s.t) return;
  let best = null, bd = sc.r, bx = 0, by = 0;
  for (const p of s.projs) {
    if (p.done || p.side === u.side || p.w.proj !== 'torpedo' || !(p.life > 0)) continue;
    const f = 1 - p.life / p.max, x = p.sx + (p.tx - p.sx) * f, y = p.sy + (p.ty - p.sy) * f, d = hyp(x - u.x, y - u.y);
    if (d < bd) { bd = d; best = p; bx = x; by = y; }
  }
  if (!best) return;
  best.done = true; best.target.incoming = Math.max(0, best.target.incoming - best.exp);
  s.projs = s.projs.filter(p => !p.done);
  u.screenT = s.t + sc.cd;
  ev(s, { k: 'torpkill', id: u.id, x: bx, y: by });
}
// ---------- counter-artillery (GEP 2026-12-24) ----------
// "it protects an area from artillery attacks by destroying the artillery shell". A shell of any enemy artillery (units,
// emplacements, ships: shellOf) that is headed into a building's ring is tried at in the last RAM_NEAR seconds of its flight, by
// one building at a time: of those ready, the one with the most tries left. A try takes RAM_BURST seconds and one round of the
// magazine; the shell bursts in the air or flies on, and then the next building may try. Each tries a shell once. With more
// shells coming down than tries left, the heaviest go first. The magazine is full again ram.reload seconds after the last try,
// or fills round by round (each); slower on a brownout, as it draws Energy. A Dwarf charge that hits takes the shells round it
// too (blast). An Orc howl (howl) goes at all the shells over its ring at once: it waits for the volley, RAM_HOLD seconds before
// the first one lands. A shell an Aegis veil would catch counts by the spot it was aimed at.
const RAM_NEAR = 1.5, RAM_BURST = 0.3, RAM_RISE = 0.2, RAM_HOLD = 0.85; // RAM_RISE: it has to be out of the barrel for this long
function shellOf(w) { return !!(w && w.minRange && w.splash); }
function shellAt(p) { const f = 1 - p.life / p.max; return { x: p.sx + (p.tx - p.sx) * f, y: p.sy + (p.ty - p.sy) * f }; }
function ramStep(s, dt) { // true: a shell went (p.done)
  let guns = null, near = null, hits = false;
  for (const g of s.buildings) {
    if (!g.alive || g.cons != null || !g.def.ram) continue;
    if (g.ramCd > 0) g.ramCd -= dt;
    if (g.ramT > 0) {
      g.ramT -= dt * powK(s, g);
      if (g.ramT <= 0) {
        const st = ramStats(g);
        g.ramN = g.def.ram.each ? g.ramN + 1 : st.shots;
        if (g.ramN < st.shots) g.ramT += st.reload; else ev(s, { k: 'ramload', id: g.id, x: g.x, y: g.y });
      }
    }
    if (g.ramN > 0 && !(g.ramCd > 0)) (guns || (guns = [])).push(g);
  }
  const down = (p, id, x, y, kind) => { p.done = hits = true; shellsAt(s, p); p.target.incoming = Math.max(0, p.target.incoming - p.exp); ev(s, { k: 'shellkill', id, x, y, kind, p }); }; // p: the shell, for the view alone
  for (const p of s.projs) {
    if (p.done) continue;
    if (p.ram > 0) { // under fire: the try is decided now
      p.ram -= dt;
      if (p.ram > 0) continue;
      if (p.ramHit) {
        const at = shellAt(p), id = p.ramBy[p.ramBy.length - 1];
        down(p, id, at.x, at.y, p.ramK);
        if (p.ramR) for (const q of s.projs) {
          if (q.done || q.side !== p.side || q.life > RAM_NEAR || !shellOf(q.w)) continue;
          const o = shellAt(q); if (hyp(o.x - at.x, o.y - at.y) <= p.ramR) down(q, id, o.x, o.y, p.ramK);
        }
        continue;
      }
    }
    if (guns && p.life <= RAM_NEAR && p.life > RAM_BURST + dt && p.max - p.life >= RAM_RISE && shellOf(p.w)) (near || (near = [])).push(p);
  }
  if (!near) return hits;
  const blow = p => p.w.dmg * ((p.att && p.att.dmgMult) || 1);
  if (near.length > 1) near.sort((a, b) => blow(b) - blow(a) || a.life - b.life);
  const over = (g, p) => g.side !== p.side && !p.done && !(p.ram > 0) && !(p.ramBy && p.ramBy.includes(g.id)) && hyp((p.ox != null ? p.ox : p.tx) - g.x, (p.oy != null ? p.oy : p.ty) - g.y) <= coverR(g.def, g.rangeMult);
  const open = g => g.ramN > 0 && !(g.ramCd > 0);
  const go = (g, list) => {
    const st = ramStats(g), a = g.def.ram;
    if (!(a.each && g.ramT > 0)) g.ramT = st.reload; // (one by one: the next is already on its way)
    g.ramN--; g.ramCd = st.gap;
    for (const p of list) { (p.ramBy || (p.ramBy = [])).push(g.id); p.ram = RAM_BURST; p.ramK = a.kind; p.ramR = a.blast || 0; p.ramHit = s.rand() < st.chance; }
    ev(s, { k: 'ram', id: g.id, x: g.x, y: g.y, kind: a.kind, T: RAM_BURST, ps: list }); // ps: the shells, for the view alone
  };
  for (const p of near) {
    let best = null;
    for (const g of guns) if (!g.def.ram.howl && open(g) && !(best && best.ramN >= g.ramN) && over(g, p)) best = g;
    if (best) go(best, [p]);
  }
  for (const g of guns) {
    if (!g.def.ram.howl || !open(g)) continue;
    const list = near.filter(p => over(g, p));
    if (list.some(p => p.life <= RAM_HOLD)) go(g, list);
  }
  return hits;
}
// ---------- carriers' air wings (GEP 2026-12-19) ----------
// "on age 3,4,5 add air carriers to the tree, the player will be able to choose what each carrier carries between fighters,
// bombers or helis depending on the age" and "the air planes will be flying shorter missions, since they will spawn and rearm
// on the carrier, thus be more deadly, make the naval air fighter fly over the carrier until new targets appear, but will also be
// more vulnerable as they will be more exposed to enemy artillery and enemy planes much sooner than the air base building".
// A carrier keeps its wing in the air: u.stock aircraft ready aboard (a full wing when it puts out), one launched every
// DECK_GAP seconds while fewer than its wing are up, a lost one readied again by the deck crews at its airfield pace. Its
// aircraft rearm on the deck (it is their home: homeX/Y follow it) and take on only what comes within WING_R of it; with
// nothing there the fighters circle over it and the bombers and helicopters wait over the deck. A changed wing: the aircraft
// of the old one fly back aboard and are struck below (each one back is one more of the new wing ready). A carrier lost, its
// aircraft fly home to their own side's base. Each race flies its own aircraft in the role (WING_RACE).
const WING_R = { fighter: 520, bomber: 800, heli: 620 }, DECK_GAP = 2, DECK_LAND = 75, WING_CIRCLE = 80;
const WING_RACE = {};
for (const k in UNITS) { const U = UNITS[k]; if (U.race && U.base && U.fly) WING_RACE[U.race + ':' + U.base] = k; }
function wingUnit(P, key) { return (P && WING_RACE[P.race + ':' + key]) || key; }
function wingSize(c) { const w = c.def.carrier[c.wing]; return w ? w[1] + (c.def.wingN || 0) + Math.floor(((c.blv || 1) - 1) / 2) : 0; }
function wingsOf(o) { const U = o && o.def && (o.kind === 'building' ? o.def.cat === 'spawner' && UNITS[o.def.unit] : o.def); return U && U.carrier ? Object.keys(U.carrier) : null; }
// Player order: the air wing of a carrier yard and its carrier (or of a carrier, and its yard). ai: the AI's own choice
function setWing(s, side, o, kind, ai) {
  if (!o || !o.alive || o.pl !== side) return 'That is gone';
  const ks = wingsOf(o); if (!ks) return 'Not a carrier';
  if (!ks.includes(kind)) return 'This carrier cannot fly that';
  const b = o.kind === 'building' ? o : s.buildings.find(x => x.alive && x.id === o.from) || null;
  if (b) { b.wing = kind; b.wingAi = !!ai; }
  for (const u of s.units) if (u.alive && u.def.carrier && (u === o || (b && u.from === b.id))) u.wing = kind;
  return null;
}
function carrierTick(s, dt) {
  let cs = null;
  for (const u of s.units) if (u.alive && u.def.carrier) (cs || (cs = [])).push(u);
  const up = new Map(); // carrier id -> its aircraft in the air for the wing it flies now
  if (cs) for (const c of cs) { up.set(c.id, 0); if (!c.def.carrier[c.wing]) c.wing = Object.keys(c.def.carrier)[0]; if (c.stock == null) c.stock = wingSize(c); } // (a carrier put down in the sandbox)
  for (const a of s.units) {
    if (!a.alive || a.carrier == null) continue;
    const c = up.has(a.carrier) ? cs.find(o => o.id === a.carrier) : null;
    if (!c) { a.carrier = null; a.homeX = null; a.homeY = null; a.retire = false; continue; } // its carrier is gone: home to the airfield
    a.homeX = a.cx = c.x; a.homeY = a.cy = c.y;
    if (!a.plane && a.alt < ALT * 1.15) a.alt = Math.min(ALT * 1.15, a.alt + 30 * dt); // a helicopter climbs off the deck
    if (a.wingK !== c.wing && !a.retire) { a.retire = true; a.recall = true; a.lock = null; a.run = null; for (const st of a.ws) st.target = null; }
    if (a.retire) {
      if (hyp(a.x - c.x, a.y - c.y) < (a.plane ? DECK_LAND : 16)) { a.alive = false; a.gone = true; c.stock = Math.min(wingSize(c), (c.stock || 0) + 1); ev(s, { k: 'land', id: a.id, cid: c.id, x: a.x, y: a.y }); }
      continue;
    }
    up.set(c.id, up.get(c.id) + 1);
  }
  if (!cs) return;
  let living = null;
  for (const c of cs) {
    const n = wingSize(c), aloft = up.get(c.id), P = s.players[c.pl];
    if (c.stock > n) c.stock = n;
    const key = wingUnit(P, c.def.carrier[c.wing][0]), A = UNITS[key];
    // the deck crews ready a lost aircraft at the airfield pace (an airfield's cycle at this player's production rate)
    const dk = P && s.mode === 'match' ? 1 + P.mods.deck : 1; // the navy's deck crews doctrine
    if (aloft + (c.stock || 0) < n) { if (c.readyT == null) c.readyT = s.t + A.cycle / Math.max(0.25, P ? P.rate * faithRate(P, A) * warRate(P, A) * dk : 1); else if (s.t >= c.readyT) { c.stock = (c.stock || 0) + 1; c.readyT = null; } }
    else c.readyT = null;
    if (!(c.stock > 0) || aloft >= n || c.launchT > s.t || c.stunT > s.t) continue;
    const ck = c.k || 0, si = seatIx(c.pl, ck); // its aircraft are its seat's (unitCap)
    if ((living || (living = livingBySeat(s)))[si] >= unitCap(s, c.pl, ck)) continue;
    const a = spawnUnit(s, c.pl, key, c.x + (c.hx || 0) * c.r * 0.5, c.y + (c.hy || 0) * c.r * 0.5, c.blv, 0);
    a.carrier = c.id; a.wingK = c.wing; a.cx = c.x; a.cy = c.y; a.homeX = c.x; a.homeY = c.y;
    a.alt = ALT * 0.12; a.head = datan2(c.hy || 0, c.hx || (c.side ? -1 : 1)); // off the deck, into the wind
    if (ck) a.k = ck;
    c.stock--; c.launchT = s.t + DECK_GAP / dk; living[si]++;
    ev(s, { k: 'launch', id: a.id, cid: c.id, x: a.x, y: a.y });
  }
}
// Where the artillery ships and carriers of a side hold (terrain.js map.seaHold: short of the island's shallows, or of the
// middle of a sea with none), and the open water across the sea at x (their patrol beat)
const RETREAT_T = 12;
function seaHoldX(s, side) { const h = s.map && s.map.seaHold; return h ? h[side] : side === 0 ? W / 2 - 40 : W / 2 + 40; }
function seaSpan(s, x) {
  const map = s.map, sea = map && map.sea; if (!sea || !TR) return { lo: MID - 60, hi: MID + 60 };
  const hw = TR.seaHW(sea, x), lo = Math.max(30, sea.y - hw + 40), hi = Math.min(map.H - 30, sea.y + hw - 40);
  return hi > lo ? { lo, hi } : { lo: (lo + hi) / 2, hi: (lo + hi) / 2 };
}
// Steer a hull: it turns at hullTurn rad/s (small boats faster) and slows down for a sharp turn
function sail(u, ex, ey, sp, dt) {
  let hx = u.hx || (u.side ? -1 : 1), hy = u.hy || 0;
  const c = hx * ex + hy * ey, sn = hx * ey - hy * ex, a = datan2(sn, c), lim = hullTurn(u) * dt, t = a > lim ? lim : a < -lim ? -lim : a;
  const ct = dcos(t), st = dsin(t), nx = hx * ct - hy * st, ny = hx * st + hy * ct, n = hyp(nx, ny) || 1;
  hx = nx / n; hy = ny / n;
  const k = 0.3 + 0.7 * Math.max(0, hx * ex + hy * ey);
  u.x += hx * sp * k; u.y += hy * sp * k; u.hx = hx; u.hy = hy; u.moving = true;
  if (Math.abs(hx) > 0.2) u.face = hx > 0 ? 1 : -1;
}
function holdShip(u) { u.moving = false; u.fishing = u.fishing || false; }
// Holding to fire: a ship with bow guns or a broadside turns on the spot, slowly, to bring them to bear on its target
function layHull(u, dt) {
  holdShip(u);
  const a = u.def.aim, t = u.ws[0] && u.ws[0].target;
  if ((a !== 'bow' && a !== 'side') || !t || !t.alive) return;
  const off = gunOff(u, t), lim = hullTurn(u) * PIVOT_K * dt, r = off > lim ? lim : off < -lim ? -lim : off;
  if (!r) return;
  const h = headOf(u) + r; u.hx = dcos(h); u.hy = dsin(h);
  if (Math.abs(u.hx) > 0.2) u.face = u.hx > 0 ? 1 : -1;
}
// The turrets traverse toward the main gun's target (or back to the bow with none)
function traverse(u, dt) {
  const t = u.ws[0] && u.ws[0].target, g = u.gunA != null ? u.gunA : headOf(u), want = t && t.alive ? datan2(t.y - u.y, t.x - u.x) : headOf(u);
  const off = angDiff(want, g), lim = turretTurn(u) * dt;
  u.gunA = angDiff(g + (off > lim ? lim : off < -lim ? -lim : off), 0);
}
// A ship's turn of the step, after its guns (engaged: its main gun has a target in range; chase: what it would close on)
function shipStep(s, u, engaged, chase, foes, dt) {
  const d = u.def;
  if (d.aim === 'turret') traverse(u, dt);
  let tx, ty, march = false;
  u.fishing = false;
  if (d.fish) {
    let threat = false;
    for (const e of foes.units) if (e.sea && !e.def.fish && e.weapons.length && Math.abs(e.x - u.x) < FISH_FLEE && hyp(e.x - u.x, e.y - u.y) < FISH_FLEE) { threat = true; break; }
    if (threat) u.fleeT = s.t + FLEE_T;
    const over = u.from != null && !s.buildings.some(b => b.id === u.from && b.alive), home = over || u.fleeT > s.t; // over: its building was sold or destroyed: it sails home and leaves
    tx = home ? u.homeX : u.fishX; ty = home ? u.homeY : u.fishY;
    if (hyp(tx - u.x, ty - u.y) < 14) {
      if (over) { u.alive = false; u.gone = true; }
      u.fishing = !home;
      return holdShip(u);
    }
  } else if (d.fleet) {
    if (!(u.stunT > s.t)) { fleetRepair(s, u); fleetShield(s, u); fleetScreen(s, u); }
    const f = fleetSpot(s, u), fd = hyp(f.x - u.x, f.y - u.y); tx = f.x; ty = f.y;
    if (fd < 18 || (engaged && fd < FLEET_FIGHT)) return engaged ? layHull(u, dt) : holdShip(u); // near its fleet, it stops to lay its guns
  } else if (d.stayOff) {
    // Artillery ships and carriers (GEP 2026-12-19): "will stop and patrol near the island. They never cross it, carriers and
    // artillery ships will retreat if attacked by enemy fighter ships". They hold their own side of the island's shallows (on
    // the coast, of the middle of the sea: seaHoldX) and cruise up and down there; hit by an enemy fighter ship, they make for
    // their own harbor for RETREAT_T seconds. An artillery ship with its gun on a target stops to fire, and closes on a target a
    // little out of reach only as far as its line.
    const dir = u.side === 0 ? 1 : -1, hold = seaHoldX(s, u.side);
    if (s.t - (u.warHitT != null ? u.warHitT : -1e9) < RETREAT_T) { tx = u.homeX; ty = u.homeY; if (hyp(tx - u.x, ty - u.y) < 30) return holdShip(u); }
    else if (engaged && !d.carrier) return layHull(u, dt);
    else if (chase && !d.carrier) { tx = dir > 0 ? Math.min(chase.x, hold) : Math.max(chase.x, hold); ty = chase.y; }
    else {
      const sp = seaSpan(s, hold), px = hold - dir * (24 + (u.id % 4) * 26), py = sp.lo + (sp.hi - sp.lo) * (u.patK ? 0.75 : 0.25);
      if (hyp(px - u.x, py - u.y) < 26) u.patK = u.patK ? 0 : 1;
      tx = px; ty = py;
    }
  } else if (engaged) return layHull(u, dt);
  else if (chase) { tx = chase.x; ty = chase.y; }
  else {
    // the enemy's harbor in sight: anchor off its nearest sea building (it is in reach from there); else sail on down the sea
    let hb = null, hd = 700;
    for (const e of foes.blds) if (e.def.sea) { const dd = Math.abs(e.x - u.x); if (dd < hd) { hd = dd; hb = e; } }
    if (hb) { const L = launchOf(s, hb), far = quayFace(s, hb.x, hb.y); tx = far ? L.x + backDir(hb.x) * 30 : hb.x; ty = far ? hb.y : L.y + (L.y > hb.y ? 30 : -30); } // (round into the water behind the base for one that stands there)
    else { march = true; tx = u.side === 0 ? W : 0; ty = u.y; }
  }
  let wx = tx, wy = ty;
  if (s.map) { const wp = TR.steerSea(s, u, tx, ty, march); if (wp) { wx = wp.x; wy = wp.y; } if (march && u.atGoal) return holdShip(u); }
  const dx = wx - u.x, dy = wy - u.y, dd = hyp(dx, dy);
  if (dd < 2) return holdShip(u);
  // no way on (a full channel, a shore its target stands behind): it lies still for a moment instead of grinding against the
  // others and turning on the spot (2026-12-22: on the island, ships that sailed and got nowhere)
  if (u.waitT > s.t) return holdShip(u);
  if (u.stallT == null || s.t >= u.stallT) {
    if (u.stallX != null && hyp(u.x - u.stallX, u.y - u.stallY) < 4) { u.waitT = s.t + 2 + (u.id % 5) * 0.4; u.stallX = null; u.stallT = u.waitT; return holdShip(u); }
    u.stallX = u.x; u.stallY = u.y; u.stallT = s.t + 2;
  }
  const e = passShip(s, u, dx / dd, dy / dd);
  sail(u, e.x, e.y, Math.min(dd, u.spd * (u.terrK || 1) * warSpd(s, u) * dt), dt);
}
// Round a ship of its own side that lies in the way (one that stopped to fire, or sails slower or across): it steers past on
// the side where it lies less in the way and there is water, before, it ran into it and pushed
const FLEET = { s: null, t: -1, a: [] }; // the ships afloat, listed once a step (a cache, not game state)
function fleet(s) { if (FLEET.s !== s || FLEET.t !== s.t) { FLEET.s = s; FLEET.t = s.t; FLEET.a = s.units.filter(u => u.sea && u.alive); } return FLEET.a; }
const PASS = { x: 0, y: 0 }, PASS_C = dcos(0.95), PASS_S = dsin(0.95);
function passShip(s, u, ex, ey) {
  PASS.x = ex; PASS.y = ey;
  if (u.def.swim || !s.map) return PASS;
  let o = null, of = Infinity, ol = 0, on = 0;
  for (const v of fleet(s)) {
    if (!v.alive || v === u || v.side !== u.side || !v.sub !== !u.sub) continue;
    const rx = v.x - u.x; if (rx > 90 || rx < -90) continue;
    const ry = v.y - u.y, f = rx * ex + ry * ey, need = u.r + v.r + 3;
    if (f <= 0 || f > need + 24 || f >= of) continue;
    const l = ex * ry - ey * rx; if (l > need * 0.85 || l < -need * 0.85) continue;
    if (v.moving && v.hx * ex + v.hy * ey > 0.5 && v.spd >= u.spd * 0.9) continue; // it is on its way too, as fast: fall in behind
    o = v; of = f; ol = l; on = need;
  }
  if (!o) return PASS;
  let sg = ol > 1 ? -1 : ol < -1 ? 1 : u.id & 1 ? 1 : -1; // away from its middle
  for (let i = 0; i < 2; i++, sg = -sg) {
    const x = ex * PASS_C - ey * PASS_S * sg, y = ey * PASS_C + ex * PASS_S * sg;
    if (TR.seaOk(s.map, u.x + x * on, u.y + y * on) && TR.seaOk(s.map, u.x + x * on * 0.5, u.y + y * on * 0.5)) { PASS.x = x; PASS.y = y; return PASS; }
  }
  return PASS;
}
// Ships keep apart from ships, submarines from submarines (a submarine passes under a hull): their circles (r), and their
// hulls too, as long as they are drawn (GEP 2026-12-20, ships turning to lay their guns): a hull is a capsule HULL_L x r
// long and HULL_B x r wide along its heading, so two that cross or meet end to end are pushed apart along the gap between them
const HULL_L = 1.3, HULL_B = 0.4, SEG = { s: 0, t: 0 };
function segNear(p1x, p1y, d1x, d1y, p2x, p2y, d2x, d2y) { // the closest points of two segments p + s d, s in [0, 1] (into SEG)
  const rx = p1x - p2x, ry = p1y - p2y, a = d1x * d1x + d1y * d1y, e = d2x * d2x + d2y * d2y, f = d2x * rx + d2y * ry, c = d1x * rx + d1y * ry, b = d1x * d2x + d1y * d2y, den = a * e - b * b;
  const cl = v => v < 0 ? 0 : v > 1 ? 1 : v;
  let sv = den > 1e-9 ? cl((b * f - c * e) / den) : 0, tv = (b * sv + f) / e;
  if (tv < 0) { tv = 0; sv = cl(-c / a); } else if (tv > 1) { tv = 1; sv = cl((b - c) / a); }
  SEG.s = sv; SEG.t = tv;
}
function shipSep(live) {
  const sh = []; for (const u of live) if (u.sea) sh.push(u);
  for (let i = 0; i < sh.length; i++) for (let j = i + 1; j < sh.length; j++) {
    const a = sh[i], b = sh[j]; if (!a.sub !== !b.sub) continue;
    const dx = b.x - a.x; if (Math.abs(dx) > HULL_L * (a.r + b.r) + 1) continue;
    const dy = b.y - a.y, dd = hyp(dx, dy), min = a.r + b.r, k = a.side === b.side ? 1 : 0.5;
    if (dd > 0 && dd < min) { const push = Math.min((min - dd) / 2, SEP_V) * k, nx = dx / dd, ny = dy / dd; a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push; }
    if (a.def.swim || b.def.swim) continue;
    const la = (HULL_L - HULL_B) * a.r, lb = (HULL_L - HULL_B) * b.r, ax = a.hx * la, ay = a.hy * la, bx = b.hx * lb, by = b.hy * lb;
    segNear(a.x - ax, a.y - ay, 2 * ax, 2 * ay, b.x - bx, b.y - by, 2 * bx, 2 * by);
    const gx = (b.x - bx + 2 * bx * SEG.t) - (a.x - ax + 2 * ax * SEG.s), gy = (b.y - by + 2 * by * SEG.t) - (a.y - ay + 2 * ay * SEG.s), g = hyp(gx, gy), gmin = HULL_B * (a.r + b.r);
    if (g < gmin) {
      const nx = g > 1e-6 ? gx / g : -a.hy, ny = g > 1e-6 ? gy / g : a.hx, push = Math.min((gmin - g) / 2, SEP_V) * k; // (hulls crossing dead centre: apart sideways)
      a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
    }
  }
}
// Four times a second: which submarines the other side has found (u.det). Satellites and spies never find one.
// the navy's sonar doctrine (sonar): lookouts and sonar reach further, on ships and the sea defenses alike
function sonarK(s, o) { const P = s.mode === 'match' && s.players[o.pl]; return P ? 1 + P.mods.sonar : 1; }
function sonarTick(s) {
  let subs = null;
  for (const u of s.units) if (u.alive && u.sub) (subs || (subs = [])).push(u);
  if (!subs) return;
  const ears = [[], []], hulls = [[], []];
  for (const o of s.units) if (o.alive) { if (o.def.sonar) ears[o.side].push(o); if (o.sea && !o.sub) hulls[o.side].push(o); } // (a hunter submarine has its own sonar)
  for (const b of s.buildings) if (b.alive && b.def.sonar && b.cons == null) ears[b.side].push(b);
  for (const u of subs) {
    const f = 1 - u.side;
    let det = u.shotT > s.t;
    if (!det) for (const e of ears[f]) { const R = e.def.sonar * sonarK(s, e) + u.r; if (Math.abs(e.x - u.x) < R && hyp(e.x - u.x, e.y - u.y) < R) { det = true; break; } }
    if (!det) for (const e of hulls[f]) { const R = SUB_CONTACT + e.r + u.r; if (Math.abs(e.x - u.x) < R && hyp(e.x - u.x, e.y - u.y) < R) { det = true; break; } }
    u.det = det;
  }
}

// ---------- main step ----------
const SEP_V = 1.5; // px a step at most: two ships whose hulls touch slide apart (on the ground nobody is pushed: terrain.js, bodies)
function livingBySeat(s) { const n = new Array(s.players.length * SEATS_MAX).fill(0); for (const u of s.units) if (u.alive && !u.def.fish) n[seatIx(u.pl, u.k)]++; return n; } // index seatIx(pl, k)
function step(s, dt) {
  if (s.winner || s.result) return;
  s.t += dt;
  if (s.mode === 'match') {
    for (const P of s.players) {
      P.mat += P.income * dt;
      if (P.mods.interest) P.mat += Math.min(P.mat * P.mods.interest, 2 * AGE_K[P.age]) * dt; // banked Material earns interest
      if (P.research) { P.research -= dt; if (P.research <= 0) finishAge(s, P.id); }
      if (P.train) heroTick(s, P, dt); // commanders and champions training at the HQ
      if (P.race === 'elf' && Math.floor(s.t / 5) !== Math.floor((s.t - dt) / 5)) recalc(s, P.id); // Living groves grow
      const rg = perkSum(P, 'regen') + P.mods.regen, cr = perkSum(P, 'cmdRegen');
      for (const u of s.units) if (u.alive && u.pl === P.id && u.hp < u.maxHp) {
        let r = rg + (u.auraT > s.t ? u.aura.regen : 0) + (u.def.commander ? cr : 0) + (u.sea ? P.mods.shipRegen : 0) + (u.wH || 0); // cr: Sworn bodyguard; shipRegen: the navy's damage control
        if (u.def.secondWind) r = Math.min(REGEN_CAP, r + windOf(u)); // Orcs: Second wind, and never more than 4% a second in all
        if (r) u.hp = Math.min(u.maxHp, u.hp + u.maxHp * r * homeHeal(u) * dt);
      }
      if (P.mods.repair) for (const b of s.buildings) if (b.alive && b.pl === P.id && !b.hq && b.cons == null && b.hp < b.maxHp) b.hp = Math.min(b.maxHp, b.hp + b.maxHp * P.mods.repair * dt);
    }
    homeTick(s); // units in their own quarter of the field fight for their home
    for (const R of s.reveal) { R.all = Math.max(0, R.all - dt); R.blds = Math.max(0, R.blds - dt); } // satellite and spy reports, per side
    let living = null; // units alive per seat, counted once a step and kept up to date here (a full count for every ready spawner was slow at the cap)
    for (const b of s.buildings) {
      if (!b.alive) continue;
      const P = s.players[b.pl], d = b.def;
      if (b.cons != null) { // under construction
        const k = dt * (1 + P.mods.build) / b.consT; b.cons += k; b.hp = Math.min(b.maxHp, b.hp + b.maxHp * 0.85 * k);
        if (b.cons >= 1) { b.cons = undefined; b.doneT = s.t; recalc(s, b.pl); ev(s, { k: 'built', id: b.id, x: b.x, y: b.y, side: b.side }); text(s, b.x, b.y - 30, d.name + ' ready', '#bfe6a0', 1.4, 10).own = b.side; }
        continue;
      }
      if (b.up) upTick(s, b, P, dt); // a level or an Age refit under way (it works on meanwhile)
      if (!b.alive || b.def !== d) continue; // (just turned into its new Age's version: it works as that from the next step)
      if (d.fishing) wharfStep(s, b, P, dt);
      else if (d.unit) {
        const U = UNITS[d.unit];
        b.prog += dt * spawnRate(P, d) * (d.cat === 'intel' ? 1 + 0.12 * (b.level - 1) : 1) / (d.cat === 'strike' ? raidCycle(b) : U.cycle) * faithRate(P, U) * warRate(P, U) * (b.sabT > s.t ? 1 - b.sabK : 1); // sabK: raiders of a war doctrine at its door
        if (b.prog >= 1) {
          const by = b.by || 0, si = seatIx(b.pl, by); // its units are the builder's: only their own cap holds it back
          if ((living || (living = livingBySeat(s)))[si] >= unitCap(s, b.pl, by)) { b.prog = 1; continue; }
          if (d.keep && keptOf(s, b) >= keepMax(s, b)) { b.prog = 1; continue; } // (and support ships and carriers: a few afloat per sea building) // healers and banner bearers: a few alive per building, a loss is replaced
          // upgraded spawners send bigger squads: the fractional part carries over to the next cycle
          b.prog -= 1; b.extra += d.cat === 'intel' ? d.count || 1 : squadOf(b);
          const n = Math.floor(b.extra + 1e-9); b.extra -= n;
          if (d.sea) { launchShips(s, b, n, by); if (living) living[si] += n; continue; } // ships put out from the quay
          for (let k = 0; k < n; k++) { const u = spawnUnit(s, b.pl, d.unit, b.x + (b.side ? -18 : 18) + (k >> 1) * (b.side ? -12 : 12), b.y + ((k % 3) - 1) * 14 + (s.rand() * 10 - 5), b.level, kitFor(s, b)); if (by) u.k = by; if (d.cat === 'strike') armBomber(s, u, b); else if (U.fly) u.yard = b.id; if (d.special) { u.from = b.id; u.blv = b.level; } }
          if (living) living[si] += n;
          if (d.cat === 'strike') alert(s, b.side, 'Bomber raid launched', 'Enemy bombers inbound', b.pl, 'Your ally\'s bombers are on their way');
        }
      } else if (d.strike) {
        b.timer += dt * P.ratio;
        if (b.timer >= strikeCycle(b)) { b.timer = 0; launchStrike(s, b); living = null; }
      } else if (d.sat || d.spy) {
        b.timer += dt * P.ratio;
        const period = d.sat ? 30 : spyPeriod(b);
        if (b.timer >= period) {
          b.timer = 0;
          if (d.sat) { s.reveal[b.side].all = Math.max(s.reveal[b.side].all, satTime(b)); }
          else s.reveal[b.side].blds = Math.max(s.reveal[b.side].blds, 10);
          text(s, b.x, b.y - 30, d.sat ? 'SATELLITE PASS' : 'SPIES REPORT', '#9cd2ff', 1.6, 11).own = b.side; // texts with .own show to that side only
        }
      }
    }
    if (s.cmdrs) { for (const c of s.cmdrs) if (c.ai && s.t >= c.next) { aiTurn(s, c.pl, c); c.next = s.t + (AI_GAP[c.diff] || 4); } } // every AI seat plays its own base
    else {
      if (s.test) { if (s.t >= s.ai.next) { testThink(s, 1); s.ai.next = s.t + TEST_GAP; } testKeep(s, dt); } // the test room's own AI
      else if (s.t >= s.ai.next) { aiTurn(s, 1); s.ai.next = s.t + AI_GAP[s.difficulty]; }
      if (s.autoPlayer && s.t >= (s.autoNext || 0)) { aiTurn(s, 0); s.autoNext = s.t + 4; }
    }
  }
  else for (const u of s.units) if (u.alive && u.def.secondWind && u.hp < u.maxHp) u.hp = Math.min(u.maxHp, u.hp + u.maxHp * windOf(u) * homeHeal(u) * dt); // (sandbox and tests)
  if (s.t >= s.visT) { s.visT = s.t + 0.25; sonarTick(s); if (s.fog) updateVision(s); updateAuras(s); }
  updateStrikes(s, dt);
  if (s.mode === 'match') faithTick(s, dt); // faith: machines mend; computer sides tend their temple
  if (s.mode === 'match') { warTick(s); warAI(s); } // war doctrines: how each unit stands; computer sides choose theirs
  if (s.map) TR.update(s, dt);
  carrierTick(s, dt); // carriers launch, recover and steer their air wings
  const foesBy = [enemiesOf(s, 0), enemiesOf(s, 1)], mv = { d: 0, y: 0 }; // mv: the furthest any unit has moved so far this step, along x (d) and along y
  foesBy[0].mv = foesBy[1].mv = mv;
  foesBy[0].walls = []; foesBy[1].walls = []; // the enemy walls standing as the step begins (wallBetween: every fighter with a target asks)
  for (const b of s.buildings) if (b.alive && b.wall) foesBy[1 - b.side].walls.push(b);
  const front = [W - BASE_W, BASE_W]; // per side: how far the nearest enemy ground unit or defense reaches (out-of-combat march, below)
  const near = e => { if (e.side === 1) { if (e.x < front[0]) front[0] = e.x; } else if (e.x > front[1]) front[1] = e.x; };
  for (const e of s.units) if (e.alive && !e.fly && !e.sea) near(e);
  for (const b of s.buildings) if (b.alive && (b.weapons || b.wall)) near(b); // defenses, walls and the HQ count as the enemy too
  const troops = s.units.filter(u => u.alive), actors = troops.concat(s.buildings.filter(b => b.alive && b.weapons && b.cons == null));
  updateLocks(s, actors);
  TR.bodies(s, troops, W, H, TOP, BOT); // where everybody on the ground stands: nobody walks into anybody (terrain.js)
  let mvU = null, mvX = 0, mvY = 0; // the actor before this one and where it stood (units only move in their own turn of this loop)
  for (let ai = 0; ai < actors.length; ai++) {
    const u = actors[ai];
    if (mvU) { const m = Math.abs(mvU.x - mvX), n = Math.abs(mvU.y - mvY); if (m > mv.d) mv.d = m; if (n > mv.y) mv.y = n; } mvU = u; mvX = u.x; mvY = u.y;
    if (u.stunT > s.t) { u.moving = false; continue; } // knocked out by an EMP: no shots, no steps, cooldowns wait
    if (u.recall || (u.def && u.def.sortie && u.ammo <= 0)) { if (u.plane) flyPlane(s, u, null, dt); else heliHome(s, u, dt); continue; } // out of bombs, or sent home by an EMP: no shots until it has rearmed
    const foes = foesBy[u.side];
    let engaged = false, chase = null;
    // a brawler (Sepulchre walker) closes in while shooting; once its melee weapon has a foe within reach it stops, holds the gun and strikes
    const mt = u.def && u.def.brawl && u.ws[1] && u.ws[1].target, brawl = !!(mt && mt.alive && gapTo(u, mt) <= u.weapons[1].range);
    for (let wi = 0; wi < u.weapons.length; wi++) {
      const w = u.weapons[wi], st = u.ws[wi];
      st.cd -= dt; st.retarget -= dt;
      if (w.spell === 'emp') { if (st.cd <= 0) empTick(s, u, w, st, foes); continue; } // an EMP picks its own spot
      if (w.spell === 'root') { if (st.cd <= 0) rootTick(s, u, w, st, foes); continue; } // so do an Elf Thorn-weaver's roots
      const lk = wi === 0 && u.lock;
      if (lk && (!lk.alive || s.t > u.lockUntil || (u.ammo != null && u.ammo <= 0))) u.lock = null;
      if (wi === 0 && u.run && u.runEnd && s.t > u.runEnd) endStick(s, u, w, st);
      if (wi === 0 && u.run) st.target = u.run[u.runI] || null; // laying a stick of bombs (or a strike order's carpet): the next one's mark
      else if (wi === 0 && u.lock) st.target = u.lock; // committed bomb run: smart targeting may not switch mid-approach
      else {
        // on his way to a foe (and hand to hand, for a second after he chose one) a unit stays with him, unless another comes within his
        // reach: nobody walks to and fro between two foes
        const was = wi === 0 && !u.fly && !u.sea && st.target && st.target.alive && (u.detour ? s.t < u.detour.t : w.melee && s.t < st.keepT) ? st.target : null;
        if (st.retarget <= 0 || !st.target || !st.target.alive || (!was && st.target.incoming >= st.target.hp)) {
          const n = pickTarget(s, u, wi, foes); st.retarget = 0.25;
          if (n !== st.target && !(was && (!n || gapTo(u, n) > rangeOf(u, w)))) { st.target = n; st.keepT = s.t + 1.2; }
        }
      }
      // a bomber commits once its target is inside its attack-run distance
      if (wi === 0 && u.plane && w.proj === 'bomb' && !u.lock && !u.run && st.target && st.target.alive && (u.ammo == null || u.ammo > 0) && dist(u, st.target) < BOMB_COMMIT) { u.lock = st.target; u.lockUntil = s.t + 20; }
      if (wi === 0 && w.proj === 'bomb' && u.kind === 'unit' && !u.run && st.cd <= 0 && st.target && st.target.alive && (u.ammo == null || u.ammo > 0) && layStick(s, u, w, st.target, foes)) st.target = u.run[0];
      if (wi === 0 && u.kind === 'unit' && !u.fly && !u.sea) {
        const bt = st.target;
        // stuck at a wall: break it if the real target is out of reach; melee also attacks a wall that stands between it and its target
        if (u.blockedBy && u.blockedBy.alive && (w.melee || !bt || gapTo(u, bt) > rangeOf(u, w))) st.target = u.blockedBy;
        else if (w.melee && bt && !bt.fly && !bt.wall) { const wb = wallBetween(foes.walls, u, bt); if (wb) st.target = wb; }
      }
      const t = st.target;
      if (!t) continue;
      if (wi === 0 && w.proj === 'bomb' && u.kind === 'unit') { // a bomber never stops: it drops each bomb as it passes over its mark
        if (u.run && overMark(u, t)) { fire(s, u, wi, t); if (u.runI >= u.run.length) endStick(s, u, w, st); }
        chase = u.aim = t; continue;
      }
      const d = gapTo(u, t), rg = fireRange(s, u, wi, t, d); // -1 when cover blocks the shot: walk on for a clear one
      if (wi === 0 && d > rg) chase = chaseOf(u, t, rg);
      if (wi === 0 && brawl) { engaged = true; u.aim = mt; continue; }
      // a mage whose first spell finds nothing it can hurt (forked lightning against tanks) stops for its thunderbolt instead
      const lead = wi === 0 || (w.spell && !u.ws[0].target);
      if (d <= rg) {
        if (lead) { if (u.def && u.def.brawl && !t.fly) chase = t; else engaged = true; } // a brawler keeps walking in, firing as it goes
        if (st.cd <= 0 && (!u.plane || planeCanFire(u, t, w)) && (!u.sea || shipCanFire(u, t, wi))) { fire(s, u, wi, t); st.cd = w.cd / rofOf(u, s); }
      }
      if (lead) u.aim = t;
    }
    if (u.kind !== 'unit') continue;
    if (u.sea) { shipStep(s, u, engaged, chase, foes, dt); continue; } // ships and submarines (the sea, above)
    if (u.crewOf && crewMove(s, u, dt)) continue; // a trench, motte or fighting position's own crew stays in its place
    if (u.fuel > 0) u.fuel -= dt;
    if (u.plane) { flyPlane(s, u, u.ws[0] && u.ws[0].target, dt); continue; }
    if (dry(u)) { heliHome(s, u, dt); continue; } // (a gun skiff, a helicopter)
    if (u.def.abil) abilities(s, u, dt);
    // healers and banner bearers follow their line instead of marching on the enemy; at their spot they wait. Anti-air escorts
    // keep to their post behind the line (escortSpot) and fire on the move: only reaching the post stops them.
    const spot = u.def.support && !u.hold ? supportSpot(s, u) : u.def.escort ? escortSpot(s, u, foes, chase && chase.fly ? chase : null) : null;
    if (u.def.escort) engaged = false;
    if (spot && hyp(spot.x - u.x, spot.y - u.y) < 6) engaged = true;
    if (engaged && !spot && !u.fly && u.detour && u.detour.slip && TR.tight(ai)) { engaged = false; chase = chase || u.ws[0].target || u.aim; } // in reach, but squeezed in between two friends: firing, on to the free place he was making for
    u.moving = !engaged;
    // stall watch: a unit that wants to move but has not moved for 1.5s drops its target for a while and sidesteps
    if (!u.fly && !engaged) {
      if (u.queue > s.t) { u.stallX = u.x; u.stallY = u.y; u.stallT = s.t + 1.5; } // following a moving column is not a stall
      if (u.stallT == null || s.t >= u.stallT) {
        if (u.stallX != null && hyp(u.x - u.stallX, u.y - u.stallY) < 3) {
          const t0 = u.ws[0] && u.ws[0].target;
          if (t0) { u.avoid = { id: t0.id, until: s.t + 4 }; u.ws[0].target = null; u.ws[0].retarget = 0; }
          u.side_step = (s.rand() < 0.5 ? -1 : 1) * (u.y < TOP + 30 ? -1 : u.y > BOT - 30 ? -1 : 1) * (u.y < TOP + 30 ? -1 : 1); u.sideT = s.t + 1.2;
        }
        u.stallX = u.x; u.stallY = u.y; u.stallT = s.t + 1.5;
      }
    }
    if (!engaged) {
      let tx, ty, march = false, tgt = null;
      if (u.def.sortie) runSpeed(u, dt, false); // (an airship)
      if (u.run) { const q = runPoint(u); tx = q.x; ty = q.y; }
      else if (spot) { tx = spot.x; ty = spot.y; }
      else if (chase && !u.def.aura) { tx = chase.x; ty = chase.y; tgt = chase; }
      else if (u.def.aura && (tx = warlordSpot(s, u)) != null) { ty = u.y; }
      else if (u.carrier != null) { const a = (u.id % 6) * 1.047; tx = u.cx + dcos(a) * 36; ty = u.cy + dsin(a) * 36; } // a carrier's helicopter waits over its deck
      else {
        tx = u.side === 0 ? W : 0; ty = u.y; march = true; // every unit marches from the moment it spawns (GEP 2026-12-16: no waves)
        const g = goalHQ(s, u); if (g) { tx = g.x; ty = g.y; } // island map: on the enemy base it was sent against, by way of the middle
        // Air-superiority fighters hold a patrol line short of the enemy base instead of flying into its defenses.
        if (u.def.patrol) { const line = u.side === 0 ? W - BASE_W - 260 : BASE_W + 260; if ((u.side === 0 && u.x >= line) || (u.side === 1 && u.x <= line)) { tx = u.x; ty = watchRow(s, u) + dsin(s.t + u.id) * 110; } }
      }
      // terrain (terrain.js): the next corner of the route round, through or over whatever is in the way
      const gx = tx, gy = ty;
      if (s.map && !u.fly) { const wp = TR.steer(s, u, tx, ty, march, tgt); if (wp) { tx = wp.x; ty = wp.y; } }
      const dx = tx - u.x, dy = ty - u.y, d = hyp(dx, dy) || 1;
      const far = (march || (spot && u.def.escort)) && !u.fly && (u.side === 0 ? u.x < W / 2 && front[0] - u.x > MARCH_GAP : u.x > W / 2 && u.x - front[1] > MARCH_GAP); // out of combat: own half, nobody near yet
      let ex = dx / d, ey = dy / d, sp = Math.min(d, u.spd * (u.fly ? u.vk || 1 : u.terrK || 1) * (far ? MARCH_K * (u.wM || 1) : 1) * warSpd(s, u) * (u.rootT > s.t ? 0 : 1) * (u.auraT > s.t && u.aura.spd ? 1 + u.aura.spd : 1) * (u.def.sprint && tgt && gapTo(u, tgt) < u.def.sprint.r ? u.def.sprint.k : 1) * dt);
      if (u.fly) { u.x += ex * sp; u.y += ey * sp; u.hx = ex; u.hy = ey; }
      else { // his own steps, round whoever stands in the way (terrain.js: nobody is pushed)
        const w = u.weapons[0], foe = tgt && tgt.kind ? tgt : null, need = foe && w ? (gapTo(u, foe) <= rangeOf(u, w) && !u.def.brawl ? 2 : u.def.brawl && u.weapons[1] && !foe.fly ? u.weapons[1].range : rangeOf(u, w)) + (foe.wall ? 17 : foe.r) + u.r : march ? 8 : 5;
        TR.walk(s, ai, u, gx, gy, need, foe, march, tx, ty, sp, dt, foes.walls, foe && w && w.melee ? canStrike : null);
      }
      if (Math.abs(dx) > 1) u.face = dx > 0 ? 1 : -1;
    } else {
      if (u.aim) u.face = u.aim.x > u.x ? 1 : -1;
      if (!u.fly) { // he keeps his ground; hand to hand he steps up to his foe, so that the man behind him can strike too
        const w = u.weapons[0], foe = w && w.melee && !spot ? u.ws[0].target : null;
        if (!(foe && foe.alive && !foe.fly && TR.close(s, ai, u, foe, gapTo(u, foe), rangeOf(u, w), dt))) {
          const aim = u.ws[0] && u.ws[0].target; // with a gun: he moves up, firing, when friends behind him cannot get by
          if (w && !w.melee && !w.minRange && !spot && !u.hold && u.upT > s.t && aim && aim.alive && !aim.fly && TR.moveUp(s, ai, u, aim, gapTo(u, aim), rangeOf(u, w), dt)) u.moving = true;
          else TR.stand(s, ai, u, dt);
        }
      }
    }
  }
  // enemy walls block ground units; they look for a gap nearby or break through. Walls stand anywhere on their builder's land
  // (GEP 2026-12-21: no build tiles), so the gap is found from where the walls stand: those across the lane within a wall's
  // width of the one in the way close the rows they cover (a unit's body included, so it never squeezes through a crack), and
  // the unit slips round to the nearest open row it can walk, or breaks through if that is far.
  const walls = s.buildings.filter(b => b.alive && b.wall);
  const wallsOf = [walls.filter(o => o.side === 0), walls.filter(o => o.side === 1)]; // each side's walls, so a unit only looks at the ones it can run into
  const wallX = wallsOf.map(l => { let a = Infinity, b = -Infinity; for (const o of l) { if (o.x < a) a = o.x; if (o.x > b) b = o.x; } return [a, b]; }); // where each side's walls begin and end along the lane
  if (walls.length) for (let ai = 0; ai < troops.length; ai++) {
    const u = troops[ai]; if (!u.alive || u.fly || u.sea) continue;
    u.blockedBy = null;
    const wx = wallX[1 - u.side]; if (u.x < wx[0] - 30 - u.r || u.x > wx[1] + 30 + u.r) continue; // (nowhere near one: most of a big army)
    // the nearest enemy wall ahead in this unit's row: with two lines, the outer one until the unit is through it
    const dir = u.side === 0 ? 1 : -1, band = WALL_HY + Math.max(0, Math.min(u.r, 12) - 2), foes = wallsOf[1 - u.side];
    let w = null, wa = Infinity;
    for (const o of foes) { const ahead = dir * (o.x - u.x); if (Math.abs(u.y - o.y) < band && ahead >= -4 && ahead < 6 + u.r + 22 && ahead < wa) { w = o; wa = ahead; } }
    if (!w) continue;
    if (wa < 6 + u.r) { u.x = w.x - dir * (6 + u.r); TR.put(ai, u); }
    const iv = [];
    for (const o of foes) if (Math.abs(o.x - w.x) <= 20) iv.push([o.y - band, o.y + band]);
    iv.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const m = [];
    for (const v of iv) { const t = m[m.length - 1]; if (t && v[0] <= t[1]) { if (v[1] > t[1]) t[1] = v[1]; } else m.push([v[0], v[1]]); }
    const oy = (s.players[plOf(w)] ? s.players[plOf(w)].base : 0) * BASE_DY, ya = oy + TOP + 4, yb = oy + LANE_H - TOP - 4; // the rows of that base a unit walks
    let gap = null;
    for (let i = 0; i < m.length; i++) {
      if (u.y < m[i][0] || u.y > m[i][1]) continue;
      const up = i ? Math.max(m[i][0] - 3, (m[i - 1][1] + m[i][0]) / 2) : m[i][0] - 3, dn = i + 1 < m.length ? Math.min(m[i][1] + 3, (m[i][1] + m[i + 1][0]) / 2) : m[i][1] + 3;
      for (const y of [up, dn]) if (y >= ya && y <= yb && (gap == null || Math.abs(y - u.y) < Math.abs(gap - u.y))) gap = y;
      break;
    }
    if (gap != null && Math.abs(gap - u.y) < 120 && !(u.gapT > 1)) { if (u.moving === false) continue; const go = Math.min(Math.abs(gap - u.y), u.spd * dt); u.gapT = TR.stride(s, ai, u, 0, gap > u.y ? 1 : -1, go, 0) < go * 0.3 ? (u.gapT || 0) + dt : 0; } // (held up on the way there for a second: it breaks through)
    else { u.blockedBy = w; if (u.gapT) u.gapT = Math.max(0, u.gapT - dt * 0.2); }
  }
  if (s.test && s.test.wall) testSeaBar(s); // the test room's middle wall across the sea (the Coast map)
  const live = s.units.filter(u => u.alive);
  shipSep(live);
  if (s.map) for (const u of live) if (!u.fly) { if (u.sea) TR.collideSea(s, u); else TR.collide(s, u); }
  const skyHi = s.map && s.map.sea ? Math.max(BOT, s.map.H - 40) : BOT; // aircraft fly out over the sea too (the coast's sea lies below the lane)
  const endX = LAND_X ? LAND_X - 30 : 60; // on foot: no further back than the beach behind a base
  for (const u of live) if (!u.sea) {
    u.y = Math.max(TOP, Math.min(u.fly ? skyHi : BOT, u.y));
    if (!u.plane || u.ammo == null) { const e = u.fly ? 60 : endX; u.x = Math.max(e, Math.min(W - e, u.x)); } // (bombers fly out over the edge: flyPlane)
  }
  if (s.map) for (const u of live) if (!u.fly) { if (u.sea) TR.afterSea(s, u, dt); else TR.afterMove(s, u, dt); } // cover, concealment, high ground, speed, crushing
  if (!s.map) for (const u of live) if (!u.fly) TR.pace(u, dt);
  lineWorks(s, live, dt); // moats, trenches, wire, claymores, ward domes... on the wall lines
  for (const m of s.mines) {
    if (!m.alive) continue;
    const hit = live.find(u => u.alive && !u.fly && !u.sea && u.side !== m.side && Math.abs(u.x - m.x) < 15 + u.r && hyp(u.x - m.x, u.y - m.y) < 14 + u.r);
    if (hit) { m.alive = false; explode(s, m.side, { age: m.age, dmgMult: 1 + s.players[plOf(m)].mods.mineDmg, pl: plOf(m) }, m.def.mine, m.x, m.y, false); text(s, m.x, m.y - 18, m.def.name.toUpperCase(), '#ff8a3d', 1); }
  }
  // shots only count down to their landing (nothing moves or steers them: the views draw the flight); an armor-piercing artillery
  // round was laid ahead of its target (lead), so where it comes down goes along with it
  let landed = ramStep(s, dt); // shells the counter-artillery shot down
  for (const p of s.projs) {
    if (p.w.lead && !p.miss && !p.veil && p.target.alive) { p.tx = p.target.x; p.ty = p.target.y; }
    p.life -= dt;
    if (p.done || p.life > 0) continue;
    p.done = landed = true;
    if (p.block) { landOnCover(s, p); continue; }
    p.target.incoming = Math.max(0, p.target.incoming - p.exp); shellsAt(s, p);
    if (p.veil) { veilShot(s, p); continue; }
    if (p.w.splash) explode(s, p.side, p.att, p.w, p.tx, p.ty, !!p.w.air);
    else applyHit(s, p.side, p.att, p.w, p.target, p.src && p.src.alive ? p.src : null);
  }
  if (landed) s.projs = s.projs.filter(p => !p.done);
  for (const t of s.texts) { t.life -= dt; t.y -= 14 * dt; }
  s.texts = s.texts.filter(t => t.life > 0);
  for (const f of s.fx) f.life -= dt;
  s.fx = s.fx.filter(f => f.life > 0);
  if (s.units.length > 300 || s.t % 5 < dt) s.units = s.units.filter(u => u.alive);
  s.mines = s.mines.filter(m => m.alive);
  const before = s.buildings.length;
  s.buildings = s.buildings.filter(b => b.alive);
  if (s.buildings.length !== before) for (const P of s.players) recalc(s, P.id);
  if (s.mode !== 'match' && s.t > 0.5) {
    const armed = side => s.units.some(u => u.alive && u.side === side) || s.buildings.some(b => b.alive && b.side === side && b.weapons);
    const a = armed(0), b = armed(1);
    if (!a || !b) s.result = a ? 'blue' : b ? 'red' : 'draw';
  }
}

// ---------- AI ----------
function dpsVs(attDef, tgt) {
  let best = 0, spell = 0;
  for (const w of attDef.weapons) {
    if (w.spell === 'emp') { if (tgt.cls === 'air' && tgt.hp) spell += EMP_AIR * tgt.hp / w.cd; continue; } // an EMP sends an aircraft home per pulse
    const d = damage({ age: attDef.age, dmgMult: 1 }, w, tgt).dmg / w.cd;
    if (w.spell) spell += w.spell === 'fork' ? d * (1 + w.decay * 1.5) : d; // a mage casts all its spells; a fork reaches more foes
    else best = Math.max(best, d);
  }
  return Math.max(best, spell);
}
const WORTH = new WeakMap(); // by list of foes, a new one each time a computer player looks around: what each kind of unit came out at (it asks some twenty times a turn)
function counterScore(U, foes) {
  // Enemy value this unit removes per unit of its own cost, weighted by how long it survives against them.
  let known = WORTH.get(foes), sc = known && known.get(U);
  if (sc != null) return sc;
  if (!known) WORTH.set(foes, known = new Map());
  sc = 0;
  for (const e of foes) {
    const ed = e.def || e;
    if (!ed.weapons || ed.scout || ed.support) continue;
    const off = dpsVs(U, { cls: ed.cls, armor: ed.armor, age: ed.age, hp: ed.hp }) / ed.hp;
    const inc = dpsVs(ed, { cls: U.cls, armor: U.armor, age: U.age });
    sc += (e.cost || ed.cost) * off * Math.min(60, U.hp / (inc + 0.5));
  }
  sc /= U.cost; known.set(U, sc);
  return sc;
}
// The computer opponent (reworked 2026-12-16 after GEP: "way too weak, it needs to build eco more aggressively and try to
// counter units that are attacking it"). Every AI_GAP seconds it gives up to AI_LEVEL[diff].acts orders, the most urgent first:
//  - the counter to enemy strategic strikes, and help for a base that is being overrun;
//  - economy first: all eleven Material buildings in the first minutes, with just enough spawners to hold the line, then the
//    upgrades and treasury doctrines that pay for themselves within its payback horizon, and supply ahead of demand;
//  - a steady army: spawners that turn out units worth prodK times its income per second, and never far below what the enemy
//    spawners it has spotted turn out (units march as they spawn, so a smaller stream is beaten piece by piece);
//  - an Age-up as soon as its economy and army are in place (AGE_AT is only the earliest it may start one);
//  - counters to what the enemy fields: it remembers the value of every enemy unit type it has seen lately (fading over a couple
//    of minutes), adds what the enemy spawners it has spotted will send, and picks spawners with counterScore against that army;
//    anti-air as soon as aircraft show up (only anti-air hits them), defenses against what has reached its base;
//  - siege: enemy defenses, walls and the HQ count as targets in those picks, and count far more once its army stalls at the
//    enemy walls without wearing them down: then artillery, bombers and tanks win the picks, with the siege perk and doctrine;
//  - one commander and (Normal and Hard) one strike building per Age, then upgrades, support buildings and doctrines; strikes
//    that an enemy Aegis veil or missile defense would stop are marked outside their rings instead (aiAim); its own veils and
//    batteries go where their rings guard the most (coverSpot).
// Levels: Hard (and Expert, below) play as above. Since 2026-12-29 at a calmer pace (GEP: "tone down Hard and Expert", "do 5 orders
// every 4 and 3 seconds", then 4 for Hard): Hard gave up to 10 every 2.5 seconds and Expert 16 every 2; a smaller army in Age 1 (age1), so the
// orders go to the economy first, and their Age-ups on the clock (onTime).
// Normal and Easy were toned down on 2026-12-18 (GEP: "tone down the AI combat difficulties a bit, even the normal and easy seem
// too strong"): the same rules with less of everything.
//  - eco: the Material buildings it keeps (Normal 5, Easy 3), at first no more than one every ecoGap seconds;
//  - prodK, match, ramp: the army it keeps producing (a share of its income, of the enemy output it has spotted, and of the
//    floor over the first minutes); spare: how far past that it builds spawners with Material left over (the rest waits for Ages);
//  - noise: how much chance rather than counters picks its units, defenses and perks (Easy picks almost at random);
//  - aa, def, walls: the anti-air, base defenses and walls it keeps against what it has seen;
//  - AGE_AT and rich: the earliest Age-ups, and the Material (times the price) that lets it Age up sooner;
//  - acts and AI_GAP: orders per think and seconds between thinks; perks: perks it buys each Age at the HQ's market (once that
//    market is in; Normal and Easy 1). Easy also never builds strike buildings, spies or loadouts.
// Units march as they spawn (GEP 2026-12-16: no waves).
// Everything here runs inside the lockstep simulation: plain data in s.ai, s.rand() only, no Math.pow/sin/hypot.
const AI_LEVEL = {
  easy:   { acts: 1, eco: 3, payback: 45,  noise: 1.0,  aa: 0.4, def: 0.4, prodK: 0.6, match: 0.25, ramp: 0.35, rich: 3, walls: 3, ecoGap: 45, spare: 1, perks: 1 },
  normal: { acts: 4, eco: 5, payback: 60,  noise: 0.7,  aa: 0.7, def: 0.6, prodK: 0.7, match: 0.5, ramp: 0.6, rich: 1.8, walls: 5, ecoGap: 30, spare: 1.2, perks: 1 },
  hard:   { acts: 4, eco: 11, payback: 210, noise: 0.05, aa: 1.3, def: 1.2, prodK: 1.2, match: 1.0, onTime: true, age1: { prodK: 0.8, match: 0.6 } }
};
const aaW = d => !!(d && d.weapons && d.weapons.some(w => w.type === 'aa')); // anti-air: the only weapons that hit aircraft
function prodOf(b) { const U = UNITS[b.def.unit]; return U && !U.support && b.def.cat === 'spawner' ? U.cost * squadOf(b) / U.cycle : 0; } // unit value per second
// A defense as counterScore sees it.
function defAsUnit(d) { return { weapons: d.weapons, hp: d.hp || STRUCT[d.age].hp, cls: 'str', armor: d.armor || STRUCT[d.age].armor, age: d.age, cost: d.cost }; }
function aiMem(s, side) {
  const M = s.ai.mem || (s.ai.mem = [null, null]);
  return M[side] || (M[side] = { t: s.t, u: {}, near: 0, nearNow: 0, nearT: -1e9, siegeT: -1, siegeHp: 0, stall: 0 });
}
// What it sees of the enemy army this turn: the value of each unit type in sight. Memory keeps the most seen at once, fading by
// half in about 70 s, so an attack that has been beaten still shapes its picks for a while. Enemies inside its base count apart.
// The AI works for one player (pl: on the lane, the side); tm is that player's side, for what it sees and who it fights.
const atHome = (u, hq) => Math.abs(u.x - hq.x) < BASE_R + 160 && Math.abs(u.y - hq.y) < 380; // near this base (on the lane: the whole width)
function aiWatch(s, side, m, hq) {
  const dt = Math.max(0, s.t - m.t), f = 1 / (1 + dt / 100), now = {}, tm = s.players[side].side;
  let near = 0, nearAir = 0;
  for (const u of s.units) {
    if (!u.alive || u.side === tm || u.def.scout || !visible(s, tm, u)) continue;
    const v = u.cost * (u.lvl || 1);
    now[u.key] = (now[u.key] || 0) + v;
    if (atHome(u, hq) && !u.def.support && !aaW(u.def)) { near += v; if (u.fly) nearAir += v; } // fighters and healers do not hurt a base
  }
  for (const k in m.u) m.u[k] *= f;
  for (const k in now) if (!(m.u[k] >= now[k])) m.u[k] = now[k];
  m.t = s.t; m.nearNow = near; m.nearAir = nearAir; m.near = Math.max(m.near * f, near);
  if (near > 0) m.nearT = s.t;
}
// The enemy as the AI knows it: its army by type (memory, plus half a minute of output from each enemy spawner it has spotted,
// as it was when last seen: buildings only change Age when their owner upgrades them), its defenses and walls as remembered,
// and its HQ.
function aiFoes(s, side, m) {
  const tm = s.players[side].side, foe = 1 - tm, fa = Math.max(...teamOf(s, foe).map(P => P.age)), comp = {}, ground = [], air = [], str = [];
  let artyV = 0, groundV = 0, airV = 0, aaV = 0, aaU = 0, defV = 0, strHp = 0, prod = 0;
  // Two or three bases a side: every army parts evenly between the bases that stand, so this player meets the enemy team's total by
  // the number of its own team's bases. Counted whole, it tried to match two or three players alone and never got to its Age-ups
  // (GEP 2026-12-28, asked whether to mend it in 2v2 as well: "yes").
  const K = 1 / Math.max(1, teamOf(s, tm).filter(P => hqOf(s, P.id)).length);
  for (const k in m.u) comp[k] = m.u[k] * K;
  for (const [, b] of s.seen[tm]) {
    if (!b.def || b.hq || b.def.sea) continue; // (the enemy's navy: aiNavy)
    if (b.def.unit && b.def.cat !== 'intel') {
      const d = b.def, U = UNITS[d.unit];
      const p = U && !U.scout && !U.support ? U.cost * (d.count || 1) * (1 + SPAWN_COUNT * ((b.level || 1) - 1)) / U.cycle * K : 0; // army value per second
      if (p) { comp[d.unit] = (comp[d.unit] || 0) + p * 15; prod += p; }
    }
    if ((b.def.weapons && b.def.cat === 'defense') || b.def.cat === 'wall') {
      const v = b.def.cost * (1 + 0.3 * ((b.level || 1) - 1)) * K;
      if (aaW(b.def)) aaV += v;
      str.push({ weapons: b.def.weapons || [], cls: 'str', armor: b.def.armor || STRUCT[b.age].armor, age: b.age, hp: b.maxHp, cost: v });
      if (b.def.arty && shelledAgo(s, s.players[side]) < 180) artyV += v; // its howitzers and batteries count once shells come down on this base (as built they only reach the field)
      defV += v; strHp += b.hp;
    }
  }
  const eh = sideHQ(s, foe); // the HQ is where the enemy is, whatever the fog
  if (eh) { str.push({ weapons: [HQ_GUN[eh.age]], cls: 'str', armor: eh.armor, age: eh.age, hp: eh.maxHp, cost: 1500 * AGE_K[eh.age] }); strHp += eh.hp; }
  for (const k in comp) {
    const U = UNITS[k], v = comp[k];
    if (U && v >= 1 && U.weapons.length && shellOf(U.weapons[0])) artyV += v * ipow(0.7, Math.max(0, fa - U.age)); // its artillery, ships too: what counter-artillery stops (aiGuard)
    if (!U || !U.weapons.length || v < 1 || U.sea) continue;
    if (aaW(U)) { aaV += v; aaU += v; } // fighters only hunt aircraft: no threat to an army on the ground
    else if (U.fly) { air.push({ def: U, cost: v }); airV += v; } else { ground.push({ def: U, cost: v }); groundV += v; }
  }
  return { ground, air, str, artyV, groundV, airV, aaV, aaU, defV, strHp, comp, prod, age: fa };
}
// Its own side: Material buildings, production (unit value per second) per spawner kind, anti-air, defenses, army.
// Every player has a base and a unit cap of their own (unitCap): fill and average unit price are its own units'.
function aiMine(s, side, hq) {
  const P = s.players[side], k = curSeat(P); // the AI seat thinking
  const o = { myB: [], inc: 0, prod: 0, spawn: {}, spawners: 0, aa: 0, aaDef: 0, aaSp: 0, def: 0, army: 0, home: 0, units: 0, cls: {}, wgp: {}, supPend: 0, drawPend: 0, airAtk: 0, old: 0, oldProd: 0, seats: 1 };
  const age = P.age;
  for (const b of s.buildings) {
    if (!b.alive || b.pl !== side || b.hq) continue;
    o.myB.push(b);
    const d = b.def;
    if (b.cons != null) { o.supPend += d.supply || 0; o.drawPend += d.draw || 0; } // rising: its supply and its draw are on the way
    if (d.income) o.inc++;
    if (b.age < age && d.next && b.cons == null) o.old++; // a building of an older Age it can upgrade (refit)
    if (d.sea) continue; // its navy is aiNavy's business
    if (d.cat === 'spawner' && d.unit && !UNITS[d.unit].support) {
      const p = prodOf(b) * ipow(AGE_OLD, age - b.age), U = UNITS[d.unit]; // units of an older Age are worth less: x AGE_OLD per Age behind
      if (aaW(U)) { o.aa += p * 30; o.aaSp++; } // half a minute of its fighters, so one airfield is not followed by another at once
      if (!ownSeat(P, b)) continue;
      if (b.age < age) o.oldProd += p;
      o.prod += p; o.spawners++; o.spawn[b.key] = (o.spawn[b.key] || 0) + 1;
      const c = U.fly ? 'air' : isArty(U) ? 'arty' : U.cls === 'hinf' ? 'inf' : U.cls === 'arm' ? 'veh' : U.cls;
      o.cls[c] = (o.cls[c] || 0) + p; const wg = warGroup(U); o.wgp[wg] = (o.wgp[wg] || 0) + p;
      if (U.fly && !aaW(U)) o.airAtk += p;
    }
    if (d.cat === 'defense' && d.weapons && !d.sea) { if (aaW(d)) { o.aa += b.paid; o.aaDef++; } else o.def += b.paid; } // (a sea defense does nothing against an army: aiNavy)
  }
  let n = 0, val = 0;
  for (const u of s.units) {
    if (!u.alive || u.pl !== side) continue;
    if ((u.k || 0) === k && !u.def.fish) { o.units++; if (!u.def.commander) { n++; val += u.cost; } } // its own units against its own cap
    if (u.def.scout || u.def.support) continue;
    const v = u.cost * (u.lvl || 1);
    if (aaW(u.def)) o.aa += v; else { o.army += v; if (atHome(u, hq)) o.home += v; }
  }
  o.fill = Math.min(1, o.units / unitCap(s, side, k)); o.avg = n ? val / n : 100;
  return o;
}
// Spawners: counterScore against the enemy army, its aircraft and (weighted by wS) its structures; then how much army the
// spawner turns out per Material, and a little less for each one of the same kind it already has, so the army stays mixed.
function aiPickSpawner(s, side, X, only) {
  const { P, L, F, me } = X;
  let best = null, bs = 0;
  for (const k in BUILDINGS) {
    const d = BUILDINGS[k];
    if (d.cat !== 'spawner' || d.age !== P.age || d.sea || !raceOk(P, d) || d.special === 'heal' || d.special === 'aura') continue;
    const U = UNITS[d.unit];
    if (only && !only(U, d)) continue;
    let sc = (F.ground.length ? counterScore(U, F.ground) : 0) + (F.air.length ? counterScore(U, F.air) : 0) + X.wS * counterScore(U, F.str);
    if (U.fly && !aaW(U)) sc /= 1 + 2 * F.aaV / (F.groundV + F.airV + F.aaV + 1); // the enemy's fighters and flak wait for it
    sc *= Math.sqrt(U.cost / U.cycle * 60 / (d.cost + 30 * (d.draw || 0))) * (1 + (s.rand() * 2 - 1) * L.noise) / (1 + 0.35 * (me.spawn[k] || 0));
    sc *= planMix(s, side, P, U, me, k, only); // the plan's army, or the kinds its war doctrine is about
    if (me.fill > 0.5) sc *= me.fill > 0.75 ? U.cost / me.avg : Math.sqrt(U.cost / me.avg); // near the unit limit a slot is worth more than a fast spawn
    if (me.fill > 0.85 && U.cost < me.avg * 1.5) continue; // at the limit only better units than it has are worth a new spawner
    if (sc > bs) { bs = sc; best = k; }
  }
  return best;
}
// Defenses against what has reached the base (artillery emplacements count a little less: they miss far targets, PR 15).
function aiPickDef(s, side, X, foes, air) {
  const { P, L } = X;
  let best = null, bs = 0;
  for (const k in BUILDINGS) {
    const d = BUILDINGS[k];
    if (d.cat !== 'defense' || d.age !== P.age || !d.weapons || d.sea || d.abm || d.shield || aaW(d) !== !!air || (d.fort && P.mat < d.cost * 1.6)) continue;
    let sc = counterScore(defAsUnit(d), foes) * (d.arty ? 0.6 : 1) * (1 + (s.rand() * 2 - 1) * L.noise);
    if (sc > bs) { bs = sc; best = k; }
  }
  return best;
}
// ---------- perks: the HQ's perk market (GEP 2026-12-18) ----------
// What a perk is worth to it now, in points (roughly: a share of all it fields for the rest of the match): the ones for every unit
// by a fixed weight, the class ones by its share of that class, the defense ones by its share of defenses, Siege engineers by how
// stalled it is at the enemy walls, War economy by how much of the match is left to pay it back, Plunder by the seconds of income
// it brings now (so it takes Plunder at the very start, when 500 Material is worth the most).
// The commander ones by the commander it calls in this Age (it alternates warlord and champion) or has in the field, the
// economy ones by the share of income they add or the Age price they save.
function aiPerkVal(s, side, X, k) {
  const P = X.P, me = X.me, tot = Object.values(me.cls).reduce((a, v) => a + v, 0) || 1, sh = c => (me.cls[c] || 0) / tot;
  const defSh = me.def + me.aa > 0 ? Math.min(1, (me.def + me.aa) / (me.army + me.def + me.aa + 1)) : 0;
  const eco = P.age <= 3 ? 87 : P.age === 4 ? 60 : 30; // points per +100% income
  const cmd = () => { const c = commanderOf(s, side), o = offerOf(s, side).cmd; return c ? c.def.commander : UNITS[o[planHero(s, side, P)]].commander; };
  switch (k) {
    case 'edge': case 'drill': case 'volley': return 12;
    case 'medics': return 11;
    case 'muster': return 10;
    case 'pierce': case 'sight': return 8;
    case 'plate': return 6;
    case 'swift': case 'guard': return 5;
    case 'reserves': case 'crown': return 4;
    case 'quarter': return 8;
    case 'academy': return P.age < MAX_AGE ? 6 : 0;
    case 'economy': return eco * 0.3;
    case 'caravans': return eco * 3 * AGE_K[P.age] / (P.income + 12);
    case 'plunder': return PERKS.plunder.plunder * AGE_K[P.age] / (P.income + 12);
    case 'mounted': return 25 * (sh('cav') + sh('veh') + sh('arm'));
    case 'foot': return 20 * (sh('inf') + sh('hinf'));
    case 'wings': return 25 * sh('air');
    case 'spotters': return 25 * sh('arty');
    case 'forge': return cmd() === 'champion' ? 9 : 2;
    case 'leader': return cmd() === 'aura' ? 7 : 1;
    case 'masons': case 'gunnery': case 'ranges': return 16 * defSh;
    case 'guild': return 4 + 8 * defSh;
    case 'skywatch': return X.F.airV > 0 ? 18 * defSh : 1;
    case 'citadel': return 3 + (s.t - X.m.nearT < 120 ? 6 : 0);
    case 'siege': return 6 + 20 * X.m.stall;
  }
  return 5;
}
// Buys the perk worth the most to it (aiPerkVal, with its level's noise) while it has a slot left (one it could not use in an
// earlier Age waits, as a player's does). free: only a perk
// that costs nothing (Plunder), when it is among the best ones for the slots left (Plunder and War economy fill an Age). 1 bought, -1 the best one is a few seconds of income away (it saves for it), 0 not
// now. Easy buys one perk an Age. An AI seat that shares its base with people leaves the perks to them.
function aiBuyPerk(s, side, X, free) {
  const { P, L } = X;
  const left = Math.min(perkSlots(s, side), (L.perks || PERKS_PER_AGE) * P.age - perksTotal(P)); // a slot it could not use waits too
  if (left <= 0 || humanOn(s, side)) return 0;
  { const r = planPerk(s, side, P, free); if (r !== undefined) return r; }
  const vs = [];
  for (const k of PERK_KEYS) {
    const e = canBuyPerk(s, side, k);
    if (e && e !== 'Not enough Material') continue;
    const v = aiPerkVal(s, side, X, k) * (1 + (s.rand() * 2 - 1) * L.noise * 0.5);
    if (v > 0) vs.push({ k, v });
  }
  vs.sort((a, b) => b.v - a.v || (a.k < b.k ? -1 : 1));
  // free: a free perk (Plunder) as soon as it is one of the perks it would fill its slots left with
  const best = free ? (vs.slice(0, left).find(o => perkPrice(s, side, o.k) === 0) || {}).k : vs.length ? vs[0].k : null;
  if (!best) return 0;
  const c = perkPrice(s, side, best);
  if (c > P.mat) return c - P.mat < P.income * 15 ? -1 : 0;
  return buyPerk(s, side, best) ? 0 : 1;
}
// Doctrine wish lists per support kind, best first; the first one on offer that is not adopted yet is bought.
function aiDoctrine(s, side, X, b) {
  const me = X.me, tot = Object.values(me.cls).reduce((a, v) => a + v, 0) || 1, sh = c => (me.cls[c] || 0) / tot;
  let list;
  if (b.def.family === 'treasury') list = [0, 9, 13, 11, 5, ageAhead(X) ? 3 : -1, 2, 7, 1, 10, 4, 12, 8, 6];
  // after its main kinds' doctrines and the ones for every unit, those of any kind it fields at all (since 2026-12-21 each Age
  // opens three, spread over the kinds, so an Age may hold nothing else for it)
  else if (b.def.family === 'armory') list = (X.m.stall > 0.3 ? [4] : []).concat(sh('air') > 0.35 ? [5, 10] : [], sh('cav') + sh('veh') > 0.35 ? [6, 8, 12] : [], sh('inf') > 0.4 ? [11, 14, 13] : [], sh('arty') > 0.2 ? [9, 7] : [], [0, 3, 1, 2, 14, 13, 4],
    sh('inf') > 0.1 ? [11] : [], sh('cav') + sh('veh') > 0.1 ? [6, 8, 12] : [], sh('air') > 0.1 ? [5, 10] : [], sh('arty') > 0.1 ? [9, 7] : []);
  else if (b.def.family === 'drill') list = [1, sh('inf') > 0.4 ? 3 : 2, 11, 14, 5, sh('cav') + sh('veh') > 0.35 ? 8 : 9, 4, 6, 7, 0, 10, 12, 13,
    sh('inf') > 0.1 ? 3 : -1, sh('cav') + sh('veh') + sh('air') > 0.1 ? 2 : -1, sh('cav') + sh('veh') > 0.1 ? 8 : -1, sh('air') > 0.1 ? 9 : -1];
  else if (b.def.family === 'navy') { // the fleet: what it has at sea first (fishing, submarines, carriers, artillery ships, anti-air, support ships)
    const has = f => me.myB.some(o => o.def.sea && f(o.def, UNITS[o.def.unit])), subs = s.units.some(u => u.alive && u.sub && u.side !== X.P.side && u.det);
    list = [has(d => d.fishing) ? 4 : -1, 0, 1, has((d, U) => U && U.sub) ? 11 : -1, has((d, U) => U && U.carrier) ? 10 : -1, has((d, U) => U && !d.fishing && isArty(U)) ? 9 : -1,
      X.F.airV > 0 ? 12 : -1, 13, 14, subs ? 8 : -1, has((d, U) => U && U.fleet) ? 6 : -1, 5, has(d => d.cat === 'defense') ? 7 : -1, 3, 2, 8, 12, 6, 7, 9, 10, 11, 4];
  }
  else { // the defense school: strike doctrines once it has strikes, veil ones once a veil stands (the Age 5 HQ has its own)
    const stk = me.myB.filter(o => o.def.cat === 'strike'), veil = X.P.age >= MAX_AGE || me.myB.some(o => o.def.shield);
    list = [1, 0, X.F.airV > 0 ? 8 : 3, stk.length ? 15 : -1, stk.length ? 16 : -1, 3, 14, 9, 2, me.myB.some(o => o.def.abm || o.def.ram) ? 11 : -1, veil ? 12 : -1, veil ? 20 : -1,
      stk.some(o => o.def.unit || (o.def.strike && o.def.strike.kind === 'icbm')) ? 17 : -1, stk.some(o => o.def.strike && o.def.strike.kind !== 'icbm') ? 18 : -1, veil ? 19 : -1, 4, 5, 6, 7, 10, 13];
  }
  const offer = specsOf(b), held = famPicks(s, b); // a doctrine its kind already holds elsewhere adds nothing
  for (const i of list) if (i >= 0 && offer.includes(i) && !held.includes(i)) return i;
  return null;
}
// How many of a strike counter it keeps: anti-air against bomber wings 2; one veil or two missile-defense batteries (a second shot
// at an ICBM headed for the HQ), and one more while a free tile's ring would take in
// buildings worth twice its price that none of its kind guards yet (coverSpot places it there).
// How many counter-artillery buildings answer the enemy artillery it knows of (artyV, its worth): one once that is worth most of
// its price, and one more for every two and a half times its price, four at most. Much artillery only ever fights the army out in
// the lane, so a base that no shell has come down on lately (shelled: seconds ago) waits: one, against a big park of it.
const guardsFor = (d, artyV, shelled) => artyV < (shelled < 180 ? 0.7 : 2.5) * d.cost ? 0 : shelled < 180 ? Math.min(4, 1 + Math.floor(artyV / (2.5 * d.cost))) : 1;
const shelledAgo = (s, P) => P.shelled == null ? 1e9 : s.t - P.shelled;
// Artillery fire on a player's base, stopped or not: when, and where the last 24 shells at its buildings came down (coverSpot; not
// the walls, which are there to be shot at).
function shellsAt(s, p) {
  if (p.target.kind !== 'building' || !shellOf(p.w)) return;
  const P = s.players[p.target.pl]; P.shelled = s.t;
  if (p.target.def && p.target.def.cat === 'wall') return;
  const at = P.shellAt || (P.shellAt = []); at.push(p.ox != null ? [p.ox, p.oy] : [p.tx, p.ty]);
  if (at.length > 24) at.shift();
}
function aiCounters(s, side, k) { const d = BUILDINGS[k]; return !coverR(d) ? 2 : (d.shield ? 1 : 2) + (coverSpot(s, side, d).v >= 2 * d.cost ? 1 : 0); }
function ageAhead(X) { return X.P.age < MAX_AGE; } // an Age-up is still ahead: the discount doctrine pays
// How many Material buildings it aims for: its level's number, and the Dwarves' extra one on top.
function aiIncT(P, L) { return Math.min(incomeCap(P), L.eco + incomeCap(P) - MAX_INCOME); }
// The Dwarf trade hall (one per player, any Age): once a few Material buildings stand and the base is not overrun.
function aiTrade(s, side, X, want) {
  const P = X.P, me = X.me;
  if (me.inc < 4 || X.m.nearNow > (me.home + me.def) * 0.9) return 0;
  const k = Object.keys(BUILDINGS).find(x => BUILDINGS[x].trade && offered(P, BUILDINGS[x]));
  return k && !me.myB.some(b => b.key === k) ? want(k) : 0;
}
// One order (or a decision to save). Returns true when it gave an order.
// Hero upgrades (GEP 2026-12-21): Normal buys one an Age, Hard two, Expert three, for the hero it has in the field or training
// (else the one it calls this Age), once that hero is called and while Material is spare (never before an Age-up it saves for).
// Worth per Material: the hero's own health, damage and fire rate and the aura's damage, protection and fire rate first.
const AI_HERO_UPS = { easy: 0, normal: 1, hard: 2, expert: 3 };
const HERO_VAL = { a_dmg: 10, a_dr: 9, a_rof: 9, a_radius: 7, a_regen: 6, a_pen: 6, a_spd: 3, a_guard: 6, a_rally: 7, a_calm: 4, a_dread: 8, a_last: 5, a_exalt: 10,
  c_hp: 10, c_dmg: 10, c_rof: 9, c_pen: 8, c_armor: 8, c_range: 5, c_speed: 3, c_siege: 6, c_thorns: 4, c_leech: 7, c_bulwark: 5, c_stand: 7, c_unstop: 5, c_wide: 5, c_undying: 9, c_terror: 6, c_legend: 12 };
function aiHeroUp(s, side, X, save) { // save: an Age-up is coming, so only an upgrade under 6% of its price
  const { P, diff } = X, n = numOr(atAge(X.P, planOf(s, side).heroUps), AI_HERO_UPS[diff] || 0), A = s.ai.hup || (s.ai.hup = s.players.map(() => 0));
  if (!n || humanOn(s, side) || s.ai.cmd[side] !== P.age || A[side] >= P.age * 10 + n) return false;
  const h = heroOf(s, side), tr = P.train && HERO_KINDS.find(k => P.train[k]), kind = h ? h.def.commander : tr || UNITS[offerOf(s, side).cmd[planHero(s, side, P)]].commander;
  const mine = k => HERO_UPS[k].hero === kind, open = k => mine(k) && (!canHeroUp(s, side, k) || canHeroUp(s, side, k) === 'Not enough Material');
  const dear = k => P.mat < heroUpPrice(s, side, k) + 150 * AGE_K[P.age], big = k => save && heroUpPrice(s, side, k) > 0.06 * ageUpCost(s, side);
  const hv = planOf(s, side).heroVal, AI_HERO_VAL = hv ? Object.assign({}, HERO_VAL, hv) : HERO_VAL;
  const val = k => (AI_HERO_VAL[k] || 4) / heroUpPrice(s, side, k);
  let best = null, bv = 0;
  // first this Age's talent for the hero (the one it values most): it waits for the Material, unless it is saving for an Age
  if (!HERO_UP_KEYS.some(k => mine(k) && HERO_UPS[k].minAge === P.age && heroRanks(P, k))) {
    for (const k of HERO_UP_KEYS) if (open(k) && HERO_UPS[k].minAge === P.age && (AI_HERO_VAL[k] || 4) > bv) { bv = AI_HERO_VAL[k] || 4; best = k; }
    if (best && (dear(best) || big(best))) { if (!save) return false; best = null; }
  }
  if (!best) { // then the rank with the most value per Material
    bv = 0;
    for (const k of HERO_UP_KEYS) if (open(k) && !HERO_UPS[k].minAge && !dear(k) && !big(k) && val(k) > bv) { bv = val(k); best = k; }
  }
  if (!best || buyHeroUp(s, side, best)) return false;
  A[side] = Math.max(A[side], P.age * 10) + 1; // bought this Age: Age x 10 + how many
  return true;
}
function aiAct(s, side, X) {
  const { P, L, m, me, F, hq, ageAt } = X, t = s.t, myB = me.myB;
  const ofAge = (cat, f) => Object.keys(BUILDINGS).filter(k => BUILDINGS[k].cat === cat && BUILDINGS[k].age === P.age && !BUILDINGS[k].sea && raceOk(P, BUILDINGS[k]) && (!f || f(BUILDINGS[k]))); // (the sea: aiNavy)
  // 1 built, -1 too dear right now (worth saving for), 0 cannot (no tile, a limit, nothing to build)
  const want = k => { if (!k) return 0; const e = canBuild(s, side, k); if (e) return e === 'Not enough Material' ? -1 : 0; return build(s, side, k) ? 0 : 1; };
  const up = b => !upgrade(s, side, b);
  const threat = m.nearNow, overrun = threat > 0 && threat > (me.home + me.def) * 0.9;
  // Strategic strikes: their counter first (missile defense, the Aegis veil, or anti-air against bomber wings)
  if (P.strikeThreat || [...s.seen[P.side].values()].some(o => o.def && o.def.cat === 'strike')) {
    const ctr = ofAge('defense', d => d.abm || d.shield)[0] || ofAge('defense', d => d.weapons && d.weapons[0].airOnly)[0];
    if (ctr && myB.filter(b => b.key === ctr).length < aiCounters(s, side, ctr)) { const r = want(ctr); if (r === 1) return true; if (r === -1 && P.age >= 4) return false; }
  }
  // Counter-artillery against enemy artillery (Easy keeps one at most); nothing for it while the base is being overrun
  const ram = !overrun && F.artyV > 0 && ofAge('defense', d => d.ram)[0];
  if (ram && me.prod > 0) {
    const has = myB.filter(b => b.def.ram).length, need = Math.min(X.diff === 'easy' ? 1 : 4, guardsFor(BUILDINGS[ram], F.artyV, shelledAgo(s, P)));
    if (has < need) { const r = want(ram); if (r === 1) return true; if (r === -1 && P.mat > 0.5 * BUILDINGS[ram].cost && t - m.nearT > 60) return false; }
  }
  // A base being overrun: HQ recruits now, and a defense that counters the attackers
  if (overrun) {
    if (P.mat >= musterCost(s, side) * 2 && (!L.plan || hq.hp < hq.maxHp * 0.9) && !muster(s, side, Math.min(5, Math.floor(P.mat / musterCost(s, side) / 2)))) return true; // Expert: only once the HQ is hit (recruits cost 30% more than a spawner's units, which come free)
    const air = m.nearAir > threat / 2; // bombers over the base: flak, not bunkers
    if (want(air ? aiPickDef(s, side, X, F.air, true) : aiPickDef(s, side, X, F.ground.length ? F.ground : F.str)) === 1) return true;
  }
  // Supply ahead of demand (a depot already rising counts)
  if (P.demand + me.drawPend + 2 > P.supply && !me.supPend) { const r = L.plan ? aiSupply(s, side, X, want) : want(ofAge('econ', d => d.supply)[0]); if (r === 1) return true; if (r === -1) return false; }
  // The army it must keep producing: a floor that rises over the first minutes, then a share of its income, and never far below
  // what the enemy spawners it has spotted turn out (units march as they spawn, so a smaller stream is beaten piece by piece)
  // (on a base several seats share, each seat keeps up its share of that stream: the base's income and cap are split between them)
  const ramp = L.ramp || 1, a1 = P.age === 1 && L.age1 || L, needProd = Math.max(P.age === 1 ? Math.max(Math.min(45, Math.max(0, t - 25) * 0.3) * ramp, t > 60 ? a1.prodK * P.income : 0) : Math.max((30 + 25 * AGE_K[P.age]) * ramp, L.prodK * P.income), F.prod * a1.match) / me.seats;
  const spawn = only => {
    const k = aiPickSpawner(s, side, X, only);
    if (!k) return 0;
    if (P.demand + me.drawPend + (BUILDINGS[k].draw || 0) > P.supply + me.supPend + 1) return me.supPend ? 0 : want(ofAge('econ', d => d.supply)[0]); // supply first
    return want(k);
  };
  // Unit buildings of an older Age turn out weaker units than new ones (x AGE_OLD per Age behind): it upgrades them to the current Age
  // before it builds more, the busiest first, and saves for it while most of its army comes from them
  if (me.old) { const r = aiRefit(s, side, X, b => prodOf(b) > 0 || b.def.cat === 'strike' || (overrun && b.def.cat === 'defense')); if (r === 1) return true; if (r === -1 && me.oldProd > me.prod * 0.5 && !overrun) return false; }
  if (me.prod < needProd * 0.5) { const r = spawn(); if (r === 1) return true; if (r === -1) return false; }
  // Perks from the HQ's market: Plunder at the very start (500 Material at once), the rest once the economy stands
  if (aiBuyPerk(s, side, X, true) === 1) return true;
  // Material buildings: all eleven early (Normal and Easy keep fewer, built more slowly at first)
  const incT = aiIncT(P, L);
  if (me.inc < (L.ecoGap ? Math.min(incT, 1 + Math.floor(t / L.ecoGap)) : incT) && !overrun) { const r = want(ofAge('econ', d => d.income)[0]); if (r === 1) return true; if (r === -1) return false; }
  // two perks each Age (a slot left unused stays open, but prices rise with the Age, so they come before the Age-up below)
  if (!overrun) { const r = aiBuyPerk(s, side, X, false); if (r === 1) return true; if (r === -1) return false; }
  if (aiTrade(s, side, X, want) === 1) return true;
  // Anti-air the moment the enemy shows aircraft: fighters for the lane, guns for the base. Its own bombers need cover from the
  // enemy's anti-air units, never from its guns: with those counted, two such players answered each other's guns with guns, 60 to
  // 90 each by Age 4 (GEP 2026-12-24, "test different scenarios, and builds")
  const airThreat = F.airV + (me.airAtk ? F.aaU * 0.5 : 0), aaNeed = airThreat * L.aa - me.aa;
  if (airThreat > 0 && aaNeed > 0 && P.age >= 2) {
    const def = me.aaDef < 1 || (me.aaSp >= 1 && me.aaDef < me.aaSp * 2);
    const k = def ? aiPickDef(s, side, X, F.air, true) : aiPickSpawner(s, side, X, U => aaW(U));
    const r = want(k || aiPickDef(s, side, X, F.air, true));
    if (r === 1) return true;
    if (r === -1 && aaNeed > airThreat * 0.5) return false; // badly short: save for it
  }
  if (me.prod < needProd * 0.8) { const r = spawn(); if (r === 1) return true; if (r === -1 && me.prod < needProd * 0.65) return false; }
  // Intel: scouts and a watch post early, so it sees what is coming; spies from Age 2 to find the enemy spawners
  if (t > 30 && !myB.some(b => b.def.cat === 'intel' && b.def.unit) && want(ofAge('intel', d => d.unit)[0]) === 1) return true;
  if (t > 60 && !myB.some(b => b.def.watch) && want(ofAge('intel', d => d.watch)[0]) === 1) return true;
  if (P.age >= 2 && X.diff !== 'easy' && !myB.some(b => b.def.spy || b.def.sat) && want(ofAge('intel', d => d.spy)[0]) === 1) return true;
  // Age up once the economy and army are in place
  const late = t > ageAt[P.age] + 120;
  // (onTime, Hard and Expert: it saves just early enough to have the price at AGE_AT, and never goes sooner)
  const due = P.age < MAX_AGE && !P.research && (L.onTime ? t >= ageAt[P.age] - Math.max(0, ageUpCost(s, side) - P.mat) / Math.max(1, P.income) : t >= ageAt[P.age] || P.mat >= ageUpCost(s, side) * (L.rich || 1.1));
  if (due && (me.inc >= Math.min(incT, L.eco - 1) || late) && (me.prod >= needProd * 0.6 || late) && (!overrun || P.mat >= ageUpCost(s, side) + 1000 * P.age || (late && hq.hp > hq.maxHp * 0.5))) {
    const cost = ageUpCost(s, side);
    if (P.mat >= cost) { ageUp(s, side); return true; }
    const tr = myB.find(b => b.def.family === 'treasury' && b.cons == null && !b.picks.includes(3));
    if (tr && specsOf(tr).includes(3) && docRoom(s, tr) > 0 && !famPicks(s, tr).includes(3) && P.mat >= specCost(tr) && specCost(tr) < cost * 0.15 * 0.8 && !specialize(s, side, tr, 3)) return true; // Royal treasury: the Age costs 15% less
    if (L.plan) { if (aiSaving(s, side, X, cost)) return true; } // Expert: economy that brings the Age sooner
    // while it saves: economy upgrades that pay back before the price is saved bring the Age sooner (aiSaving), up to its payback
    // limit (Easy and Normal keep to a minute)
    else if (aiEcoUp(s, side, X, Math.max(60, Math.min(L.payback, (cost - P.mat) / Math.max(1, P.income))))) return true;
    return false;
  }
  // Defenses against what has reached the base lately, sized to those attacks: units march as they spawn, so a few stragglers
  // reach the base all the time, and they do not call for guns against the whole enemy army (tiles and Material go to spawners)
  if (t - m.nearT < 90 && F.groundV > 0 && me.def < Math.min(F.groundV * 0.3, m.near * 0.5) * L.def) { const r = want(aiPickDef(s, side, X, F.ground)); if (r === 1) return true; }
  if (L.plan) return aiPlan(s, side, X, want); // Expert: the rest is bought by worth per Material (see aiPlan)
  // Economy upgrades that pay for themselves, and the treasury
  if (aiEcoUp(s, side, X, L.payback)) return true;
  // Its other buildings of older Ages: defenses once attacked, then the rest when it pays (Material buildings by payback time)
  if (me.old && aiRefit(s, side, X, null) === 1) return true;
  // HQ commander: one per Age, once the Age's economy and army are going
  if (t > 120 && s.ai.cmd[side] !== P.age && me.inc >= incT && me.prod >= needProd * 0.8) {
    const k = offerOf(s, side).cmd[planHero(s, side, P)];
    if (commanderOf(s, side)) s.ai.cmd[side] = P.age;
    else if (P.mat >= commanderCost(s, side, k)) { if (!callCommander(s, side, k)) { s.ai.cmd[side] = P.age; return true; } }
    else if (!overrun && P.age === MAX_AGE) return false; // in the last Age there is nothing else to save for
  }
  // A strategic strike building once per Age from Age 3 (not on Easy), when it can spare the price (aiStrike); sooner when its army
  // stalls at the enemy walls
  const stk = ofAge('strike')[0];
  if (stk && X.diff !== 'easy' && s.ai.stk[side] !== P.age && (s.ai.cmd[side] === P.age || m.stall > 0.5) && me.inc >= incT) {
    if (myB.some(b => b.def.cat === 'strike') || (P.age < MAX_AGE && t > ageAt[P.age] + 300)) s.ai.stk[side] = P.age;
    else { const r = aiStrike(s, side, X, stk, want); if (r === 1) { s.ai.stk[side] = P.age; return true; } if (r === -1 && !overrun) return false; }
  }
  // Healers, banner bearers and battle mages (PR 17): one of each once it fields a few spawners
  for (const [role, need, most] of planSpecials(s, side)) {
    if (me.spawners < need || myB.filter(b => b.def.special === role).length >= most) continue;
    if (want(ofAge('spawner', d => d.special === role)[0]) === 1) return true;
  }
  // Support buildings: armory, drill yard, a defense school once it has defenses, the ships' one once it has two fighting sea
  // buildings; then their doctrines
  for (const [fam, need] of [['armory', 4], ['drill', 7], ['bastion', 0], ['navy', 2]]) {
    if (myB.some(b => b.def.family === fam)) continue;
    if (fam === 'bastion' ? myB.filter(b => b.def.cat === 'defense' || b.wall).length < 4 : fam === 'navy' ? !HAS_SEA || myB.filter(b => b.def.sea && b.def.unit && !b.def.fishing).length < need : me.spawners < need) continue;
    if (want(ofAge('support', d => d.family === fam)[0]) === 1) return true;
  }
  for (const b of myB) {
    if (!b.def.family || b.cons != null || b.picks.length >= 4 + P.age || !docRoom(s, b)) continue;
    const i = aiDoctrine(s, side, X, b);
    if (i == null) continue;
    // 2 + its Age a building, and 2 more for strike and veil doctrines: they come late (once it fields strikes or a veil),
    // after the early picks have filled the rest
    const tag = SUPPORT[b.def.family].specs[i].tag;
    if (b.picks.length >= 2 + P.age + (tag === 'Strike' || tag === 'Shield' ? 2 : 0)) continue;
    if (P.mat > specCost(b) * 1.2 && !specialize(s, side, b, i)) return true;
  }
  // Walls once it has been attacked or the enemy has an army, mines against ground attacks
  if (t > 60 && (t - m.nearT < 120 || F.groundV > 600) && myB.filter(b => b.wall).length < (L.walls || WALLS) && want(ofAge('wall')[0]) === 1) return true;
  if (t - m.nearT < 60 && F.groundV > 0 && s.mines.filter(o => o.alive && o.pl === side).length < MAX_MINES && P.mat > 600 && want(ofAge('mine')[0]) === 1) return true;
  // More army with what is left: spawners up to the unit limit, then upgrades
  if (P.mat > 300 && me.prod < needProd * (L.spare || 1.6)) { const r = spawn(); if (r === 1) return true; }
  // Luxuries below wait while an Age-up is coming: it saves the Age's price (a cheap hero upgrade still goes in)
  const saving = P.age < MAX_AGE && t > ageAt[P.age] - 60 && P.mat < ageUpCost(s, side);
  if (aiHeroUp(s, side, X, saving)) return true; // upgrades for its commander or champion
  if (saving) return false;
  let ub = null, uv = 0;
  for (const b of myB) { // the spawner upgrade that adds the most army per Material (near the unit limit, only dear units' spawners)
    if (b.cons != null || !prodOf(b) || b.age < P.age || !ownSeat(P, b) || (me.fill > 0.85 && UNITS[b.def.unit].cost < me.avg)) continue; // an older one is upgraded to the Age first; a teammate's fills their cap, not its own
    const c = upgradeCost(b);
    if (c == null || P.mat < c + 150) continue;
    const v = prodOf(b) * (0.25 / (1 + 0.25 * (b.level - 1)) + 0.06) / c * (1 + 0.3 * (me.spawn[b.key] || 0)) * (me.fill > 0.75 ? UNITS[b.def.unit].cost / me.avg : 1);
    if (v > uv) { uv = v; ub = b; }
  }
  if (ub && up(ub)) return true;
  if (P.mat > 1200) for (const b of myB) {
    if (b.cons != null || !b.def.family || b.def.family === 'treasury' || b.age < P.age) continue;
    const c = upgradeCost(b);
    if (c != null && P.mat > c * 2 + 400 && up(b)) return true;
  }
  // Defenses and walls get stronger when it is attacked, and with spare Material
  if (t - m.nearT < 120 || P.mat > 2500) for (const b of myB) {
    if (b.cons != null || !(b.def.cat === 'defense' || b.wall) || b.age < P.age) continue;
    const c = upgradeCost(b);
    if (c != null && P.mat > c * 1.5 + 200 && up(b)) return true;
  }
  if (P.mat > 1500 && (!L.spare || me.prod < needProd * L.spare * 1.5)) { const r = spawn(); if (r === 1) return true; }
  return false;
}
// A strike building costs up to a minute of everything it earns (GEP 2026-12-26: five times the price), so nothing waits for it. It buys
// one with Material it has in hand, as long as the next Age still comes on time, and holds its other orders back only when the rest
// is seconds of income away (AI_STRIKE_WAIT): a few, or up to two minutes once its army is at the unit limit, where Material
// buys little more army. By then its base is full too: the unit building that turns out least, of those that stand on as much
// ground, makes way. It never saves for one it has no room for. 1: ordered; -1: worth waiting for; 0: not now.
const AI_STRIKE_WAIT = [15, 120];
function aiSpare(s, side, X) { // what the next Age still needs from its Material in hand
  const P = X.P;
  return P.age < MAX_AGE && !P.research ? Math.max(0, ageUpCost(s, side) - P.income * Math.max(0, X.ageAt[P.age] - s.t)) : 0;
}
function aiStrike(s, side, X, k, want) {
  const P = X.P, need = BUILDINGS[k].cost + aiSpare(s, side, X), full = X.me.fill > 0.9;
  if (P.mat + P.income * AI_STRIKE_WAIT[full ? 1 : 0] < need || strikeCount(s, side) >= MAX_STRIKE) return 0;
  let out = null;
  if (!autoSpot(s, side, k)) {
    if (!full) return 0;
    let least = Infinity;
    for (const b of X.me.myB) {
      const p = b.cons == null && !b.def.sea && cellsOf(b.def) >= cellsOf(BUILDINGS[k]) ? prodOf(b) * ipow(AGE_OLD, P.age - b.age) : 0;
      if (p > 0 && p < least) { least = p; out = b; }
    }
    if (!out) return 0;
    out.alive = false; const room = autoSpot(s, side, k); out.alive = true; // would it fit there?
    if (!room) return 0;
  }
  if (P.mat < need) return -1;
  if (out) sell(s, side, out);
  return want(k) === 1 ? 1 : 0;
}
// Refits (an older building upgraded to the current Age, GEP 2026-12-17). only: which buildings count (null: all). The best one
// by gain per Material: unit buildings by the army value a second they add, defenses and walls when the base is attacked,
// Material buildings by payback time, supply when it runs short, support and intel buildings with spare Material.
// 1: upgraded one; -1: the best one is too dear right now, but within about 40 s of income (worth saving for); 0: nothing to do.
function aiRefit(s, side, X, only) {
  const { P, L, m, me } = X, k = 1 + perkSum(P, 'income') + P.mods.income, hit = s.t - m.nearT < 120;
  let best = null, bv = 0, bc = 0;
  for (const b of me.myB) {
    if (b.cons != null || b.age >= P.age || (only && !only(b))) continue;
    const c = refitCost(s, b);
    if (c == null || (b.def.cat === 'strike' && P.mat < c + aiSpare(s, side, X))) continue; // a strike building's refit is never saved for, or no unit building would be upgraded before it
    const nd = BUILDINGS[refitKey(s, b)], lv = 1 + 0.5 * (b.level - 1), gap = P.age - b.age;
    let v = 0;
    const p = prodOf(b);
    if (p) { const U = UNITS[nd.unit]; v = (U.cost * squadOf(b) / U.cycle - p * ipow(AGE_OLD, gap)) / c * 30; } // army value gained in 30 s per Material
    else if (b.def.cat === 'strike') v = 0.3; // after the unit buildings
    else if (b.def.cat === 'defense' || b.wall || b.def.line) v = (hit || (b.def.ram && X.F.artyV > b.def.cost) ? 1.2 : P.mat > 3000 ? 0.4 : 0) * (1 - ipow(AGE_OLD, gap)) * nd.cost / c;
    else if (b.def.income) { const g = (nd.income - b.def.income) * lv * k; v = g > 0 && c / g < L.payback ? 1.5 * 60 / (c / g + 30) : 0; }
    else if (b.def.supply) v = P.demand + 4 > P.supply ? 1.5 : P.mat > 2000 ? 0.3 : 0;
    else if (b.def.special || b.def.family || b.def.faith || b.def.war) v = P.mat > 1500 ? 0.6 * (1 - ipow(AGE_OLD, gap)) * nd.cost / c : 0;
    else v = P.mat > 2500 ? 0.3 : 0; // intel and the rest
    if (v > bv) { bv = v; best = b; bc = c; }
  }
  if (!best) return 0;
  if (P.mat >= bc + (only ? 0 : 150)) return refit(s, side, best) ? 0 : 1;
  return bc < 40 * P.income ? -1 : 0;
}
// Economy upgrades: the cheapest Material building or treasury level (or the treasury itself) that pays back within `horizon` s.
function aiEcoUp(s, side, X, horizon) {
  const P = s.players[side], me = X.me, k = 1 + perkSum(P, 'income') + P.mods.income;
  let best = null, bt = horizon;
  for (const b of me.myB) {
    if (b.cons != null) continue;
    const c = upgradeCost(b);
    if (c == null || c > P.mat) continue;
    const gain = b.def.income ? b.def.income * 0.5 * k : b.def.family === 'treasury' ? (P.income - P.mods.trade * AGE_K[P.age] - P.seaInc * P.mods.fish) / k * 0.05 : 0;
    if (gain > 0 && c / gain < bt) { bt = c / gain; best = b; }
  }
  if (best) return !upgrade(s, side, best);
  // the treasury: +10% income (and its doctrines follow with the other support buildings)
  if (me.inc >= 4 && !me.myB.some(b => b.def.family === 'treasury')) {
    const tk = Object.keys(BUILDINGS).find(x => BUILDINGS[x].family === 'treasury' && BUILDINGS[x].age === P.age);
    if (tk && BUILDINGS[tk].cost / ((P.income - P.mods.trade * AGE_K[P.age] - P.seaInc * P.mods.fish) / k * 0.1 + 0.01) < horizon * 1.5 && !canBuild(s, side, tk)) return !build(s, side, tk);
  }
  return false;
}
// Stalled at the walls: its army has stood at the enemy wall line for a while and the enemy structures it can see are not
// wearing down. m.stall rises 0 -> 1 over a few such checks (45 s each) and falls again once the walls give.
function aiSiege(s, side, X) {
  const { m, F } = X;
  let there = 0;
  for (const u of s.units) if (u.alive && u.pl === side && !u.fly && !u.def.scout && (u.side === 0 ? u.x : W - u.x) > W - WALL_X - 170) there++;
  if (there >= 4) {
    if (m.siegeT < 0) { m.siegeT = s.t; m.siegeHp = F.strHp; }
    else if (s.t - m.siegeT >= 45) {
      const prog = m.siegeHp > 0 ? 1 - F.strHp / m.siegeHp : 1;
      m.stall = prog < 0.08 ? Math.min(1, m.stall + 0.34) : Math.max(0, m.stall - 0.34);
      m.siegeT = s.t; m.siegeHp = F.strHp;
    }
  } else if (m.siegeT >= 0 && s.t - m.siegeT > 60) { m.siegeT = -1; m.stall = Math.max(0, m.stall - 0.1); }
}
// Strike marks, with the order a player gives (PR 9): an ICBM or a lance headed under an enemy Aegis veil is wasted (the veil
// soaks it and is charged again before the next one), and so is an ICBM headed into the ring of enemy missile defense. Then it
// marks the best target outside every ring it knows of (veils and, for an ICBM, missile defense; coverR): the
// enemy buildings worth the most there, or the densest enemy army in sight if that is worth more.
// With nothing in the way, or nothing worth a strike, it clears the mark and the strike picks the enemy base itself.
// A veil it can see is down (worn through by gunfire, GEP 2026-12-21) guards nothing until it recharges: the way is open.
// Never on a side where people play: their marks are theirs.
function veilDown(s, side, id) { const g = s.buildings.find(b => b.id === id); return !!g && g.alive && visible(s, side, g) && !(g.sh > 0); } // a veil `side` sees down
const humanOn = (s, side) => s.cmdrs ? s.cmdrs.some(o => o.pl === side && !o.ai) : side === 0 && !s.autoPlayer; // people play this player (base)
function aiAim(s, side, X) {
  if (humanOn(s, side)) return;
  let veils = null, abms = null; const tm = X.P.side;
  for (const b of X.me.myB) {
    if (!b.def.strike || b.cons != null || b.planAim) continue; // bomber wings keep their own targeting
    if (!veils) { veils = []; abms = []; for (const [id, o] of s.seen[tm]) if (o.def && o.def.shield) { if (!veilDown(s, tm, id)) veils.push(o); } else if (o.def && o.def.abm) abms.push(o); }
    const st = b.def.strike, t = strikeTarget(s, tm, st.splash), rings = st.kind === 'icbm' ? veils.concat(abms) : veils;
    const under = (x, y) => rings.some(v => hyp(v.x - x, v.y - y) < coverR(v.def));
    let aim = null;
    if (t && under(t.x, t.y)) {
      const r = st.splash + (st.spread || 0) / 2, foes = s.units.filter(u => u.alive && u.side !== tm && !u.fly && visible(s, tm, u) && !under(u.x, u.y));
      const alt = strikeSpot(s, tm, st.splash, under); // the enemy buildings worth the most outside the rings
      let bv = 1000 * AGE_K[X.P.age]; // a target worth the strike
      if (alt.b && alt.v > bv) { bv = alt.v; aim = alt.b; }
      for (const c of foes) {
        let v = 0;
        for (const o of foes) if (Math.abs(o.x - c.x) < r && hyp(o.x - c.x, o.y - c.y) < r) v += o.cost * (o.lvl || 1);
        if (v > bv) { bv = v; aim = c; }
      }
    }
    if (aim) { if (!b.aim || hyp(b.aim.x - aim.x, b.aim.y - aim.y) > 20) { setStrikeAim(s, side, b, { x: aim.x, y: aim.y }); b.aiAim = true; } }
    else if (b.aim) { setStrikeAim(s, side, b, { auto: true }); b.aiAim = false; }
  }
}
// Loadouts (Normal and Hard): once all its Material buildings stand, it picks for each kind of unit the loadout that does the
// most per Material against the enemy it knows of (counterScore against its army, aircraft and structures) and spends at most a
// share of its income on the fees. Easy never pays. It never changes a loadout a player chose.
const AI_KITS = { easy: 0, normal: 0.15, hard: 0.35 };
function aiKits(s, side, X) {
  const { P, F, me } = X;
  const list = me.myB.filter(b => kitsOf(b) && !UNITS[b.def.unit].support && (b.kit == null || b.kitAi));
  if (!list.length) return;
  // Fees come out of the same Material as buildings, upgrades and Age-ups, which build its strength faster: in AI v AI an AI that
  // paid fees before the last Age reached it later and lost to one that did not. So it pays only in the last Age, near the unit
  // limit (quality is then the only way up) or while it floats Material; before that only at the limit with its next Age paid for.
  const lastAge = P.age >= MAX_AGE, rich = lastAge ? P.mat > 2000 : P.mat > ageUpCost(s, side) + 1000 * AGE_K[P.age];
  let budget = me.inc >= aiIncT(P, X.L) && (lastAge ? me.fill > 0.6 || rich : me.fill > 0.75 && rich) ? numOr(atAge(P, planOf(s, side).kits), AI_KITS[X.diff] || 0) * P.income : 0;
  const val = V => (F.ground.length ? counterScore(V, F.ground) : 0) + (F.air.length ? counterScore(V, F.air) : 0) + X.wS * counterScore(V, F.str);
  const want = {}, order = [], bar = 0.15, own = {};
  let top = 0;
  for (const b of list) if (own[b.def.unit] == null) { own[b.def.unit] = val(UNITS[b.def.unit]); if (own[b.def.unit] > top) top = own[b.def.unit]; }
  for (const b of list) {
    const k = b.def.unit; if (want[k]) continue;
    const U = UNITS[k], base = own[k] * U.cost; // enemy value one unit removes
    let tier = 0, bv = bar - 0.05;
    // gain per Material: a unit's worth grows with its damage times its staying power, while an army's grows with the square of
    // its numbers (Lanchester), so a loadout must beat its price squared; at the unit limit numbers are capped and the price
    // counts once. A loadout that still leaves its unit a poor match for this enemy (a big gain on next to nothing) is skipped.
    U.kits.forEach((x, i) => { const c = x.def.cost / U.cost, vk = val(x.def), v = vk * x.def.cost / Math.max(1e-9, base) / (me.fill > 0.75 ? c : c * c) - 1; if (vk >= 0.3 * top && v > bv + 0.05) { bv = v; tier = i + 1; } });
    want[k] = { tier, v: bv }; order.push(k);
  }
  order.sort((a, c) => want[c].v - want[a].v || (a < c ? -1 : 1)); // the biggest gains get the budget first
  for (const k of order) for (const b of list) {
    if (b.def.unit !== k) continue;
    let t = want[k].tier;
    const x = t && kitOf(k, t), rate = x ? x.fee * squadOf(b) * P.rate / UNITS[k].cycle : 0; // Material a second
    if (rate > budget) t = 0; else budget -= rate;
    if ((b.kit || 0) !== t) setKit(s, side, b, t, true);
  }
}
// A player who was away takes their seat back (lockstep order 'ai'): the strike marks the AI set are cleared, theirs stay.
// Its artillery's rounds (every level but Easy): what one round of each kind destroys of the army and fleet it knows of, foot packed
// closer than the rest. It changes over only for a clear gain, and never touches a choice a player made.
function aiShells(s, side, X) {
  const guns = X.me.myB.filter(b => b.def.ap && (b.shells == null || b.shellsAi));
  for (const b of guns) {
    const worth = w => { let v = 0; for (const k in X.F.comp) {
      const U = UNITS[k]; if (!U || U.fly || U.sub || !U.weapons.length) continue;
      const foot = U.cls === 'inf' || U.cls === 'hinf', hit = damage({ age: b.age, dmgMult: 1 }, w, U).dmg;
      v += X.F.comp[k] * U.cost * Math.min(1, hit / U.hp) * (1 + w.splash / (foot ? 20 : 60));
    } return v; };
    const he = worth(b.def.weapons[0]), ap = worth(b.def.ap[0]), now = b.shells === 'ap';
    if (now ? he > ap * 1.2 : ap > he * 1.2) setShells(s, side, b, now ? 'he' : 'ap', true);
  }
}
function aiHandBack(s, side) { // side: the player
  if (AG()) AG().close(s, side);
  for (const b of s.buildings) if (b.pl === side && b.aiAim) { b.aim = null; b.aiAim = false; }
  for (const b of s.buildings) if (b.pl === side && b.kitAi) { b.kit = undefined; b.kitAi = false; } // and its loadouts go back to as is
  for (const b of s.buildings) if (b.pl === side && b.shellsAi) { setShells(s, side, b, 'he'); b.shells = undefined; } // (its guns to HE)
}
function aiThink(s, side, c) { // side: the player it plays (on the lane, the side); c: the AI seat (online and custom matches), with its own difficulty
  const P = s.players[side], ai = s.ai;
  const hq = hqOf(s, side);
  if (!hq) return;
  if (AG()) AG().sync(s, side, (c && c.diff) || s.difficulty);
  const diff = AI_LEVEL[(c && c.diff) || s.difficulty] ? (c && c.diff) || s.difficulty : 'normal', L = planOf(s, side).L || AI_LEVEL[diff], ageAt = planOf(s, side).ageAt || (c && AGE_AT[c.diff]) || ai.ageAt;
  ai.cmd = ai.cmd || s.players.map(() => 0); ai.stk = ai.stk || s.players.map(() => 0);
  const m = aiMem(s, side);
  aiWatch(s, side, m, hq);
  const X = { P, L, m, hq, diff, ageAt, F: aiFoes(s, side, m), me: aiMine(s, side, hq), wS: 0 };
  aiSiege(s, side, X);
  // structures weigh in the spawner picks a little always (an army must be able to break a base), a lot once it is stalled,
  // and more against a side that builds more defenses than army
  X.wS = 0.3 + 1.4 * m.stall + (X.F.defV > X.F.groundV ? 0.3 : 0);
  aiKits(s, side, X);
  if (diff !== 'easy') { aiAim(s, side, X); aiShells(s, side, X); }
  const agent = s.books && s.books[side], kept = agent ? AG().think(s, side, X) : 0; // kept: Material it hides from Expert this turn
  if (agent) X.me = aiMine(s, side, hq);
  for (let n = 0; n < (X.skip ? 0 : L.acts); n++) {
    if (n) X.me = aiMine(s, side, hq);
    if (!aiAct(s, side, X)) break;
  }
  aiNavy(s, side, X);
  if (kept) P.mat += kept;
}

// ---------- the AI at sea (GEP 2026-12-19: sea buildings and naval units) ----------
// On a map with a sea the computer keeps a navy beside its army, one sea building a turn at most and only from Material it can
// spare, so the land war comes first: a fishing wharf early on (a second one later); fighters once the enemy puts warships to
// sea (more as its fleet grows) and to escort its own; a support ship once it has two warship lines, or when enemy submarines
// are about; its own submarines against an enemy relying on fighters; a sea defense when enemy ships come near its shore; and
// from Normal up an artillery line to shell the enemy's coast. Easy keeps a small navy. Same rules online: s.rand() only.
const AI_NAVY = { easy: 2, normal: 4, hard: 6, expert: 7 }; // the most sea buildings it keeps
function seaLine(d) {
  if (d.fishing) return 'fish';
  if (d.cat === 'defense') return 'def';
  const U = UNITS[d.unit];
  return !U ? 'def' : U.carrier ? 'air' : U.sub ? 'sub' : U.fleet ? 'fleet' : isArty(U) ? 'arty' : 'war';
}
function aiNavy(s, side, X) {
  if (!HAS_SEA || !s.map || !s.map.ship || s.mode !== 'match') return;
  const { P, diff } = X, tm = P.side, mine = s.buildings.filter(b => b.alive && b.pl === side && b.def.sea), has = {};
  for (const b of mine) { const l = seaLine(b.def); has[l] = (has[l] || 0) + 1; }
  const n = k => has[k] || 0, keyOf = l => Object.keys(NAVAL_BUILDINGS).find(k => NAVAL_BUILDINGS[k].age === P.age && seaLine(NAVAL_BUILDINGS[k]) === l);
  // its carriers' air wings: fighters while enemy aircraft are about, else bombers (helicopters on every other carrier, where
  // the Age has them); it only changes a choice it made itself
  let air = 0;
  for (const u of s.units) if (u.alive && u.fly && u.side !== tm && visible(s, tm, u)) air += u.cost;
  for (const b of mine) if (b.def.cat === 'spawner' && (b.wing == null || b.wingAi)) {
    const ks = wingsOf(b); if (!ks) continue;
    const k = air > (b.wing === 'fighter' ? 300 : 700) ? 'fighter' : ks.includes('heli') && b.id % 2 ? 'heli' : 'bomber';
    if (b.wing !== k) setWing(s, side, b, k, true);
  }
  if (planOf(s, side).navy) return planNavy(s, side, X, mine, n, keyOf);
  if (mine.length >= (AI_NAVY[diff] || 4)) return;
  // what the enemy has at sea: ships in sight, submarines found, and the sea buildings it has been seen to own
  let war = 0, arty = 0, subs = 0, near = 0;
  for (const u of s.units) if (u.alive && u.sea && u.side !== tm && visible(s, tm, u)) {
    if (u.sub) subs += u.cost; else if (u.def.fish || u.def.fleet) continue; else if (isArty(u.def)) arty += u.cost; else war += u.cost;
    if ((tm === 0 ? u.x : W - u.x) < BASE_W + 260 && !u.def.fish) near += u.cost; // (in front of its base)
  }
  for (const [, b] of s.seen[tm]) if (b.def && b.def.sea && b.def.unit) { const l = seaLine(b.def); if (l === 'war') war += 200; else if (l === 'arty') arty += 200; else if (l === 'sub') subs += 150; }
  const spare = k => k && P.mat >= BUILDINGS[k].cost * (diff === 'easy' ? 1.6 : 1.3) && !canBuild(s, side, k);
  const go = l => { const k = keyOf(l); if (spare(k)) { build(s, side, k); return true; } return false; };
  if (near > 300 && n('def') < 1 + (near > 1500 ? 1 : 0) && go('def')) return;
  if (subs > 0 && n('fleet') < 1 && go('fleet')) return; // support ships go out after submarines (a sea defense only guards its own shore)
  if (war + arty > 0 && n('war') < Math.min(3, 1 + Math.floor((war + arty) / 1200)) && go('war')) return;
  if (s.t > 40 && n('fish') < (s.t > 420 && diff !== 'easy' ? 2 : 1) && incomeCount(s, side) < incomeCap(P) && go('fish')) return;
  if (diff === 'easy') return;
  if (war > 600 && n('sub') < 1 && s.rand() < 0.5 && go('sub')) return;
  if (s.t > 240 && n('war') < 1 && go('war')) return;
  if (s.t > 300 && n('war') >= 1 && n('arty') < (P.age >= 4 ? 2 : 1) && go('arty')) return;
  if (n('war') + n('arty') + n('sub') >= 2 && n('fleet') < 1 && go('fleet')) return;
  if (s.t > 420 && n('war') >= 1 && n('air') < 1 && go('air')) return; // a carrier once it has a fleet to sail with (World War on)
}
// Line works for the AI: a few per Age, picked by what it has seen coming. A crewed post or two, a ward pylon in Age 4; armor and
// vehicles get a ditch; soldiers and riders get a trap.
// An AI turn: the AI's own plan (aiThink), then now and then a line work, kept apart so both can change without touching the other.
// ---------- the Impossible opponents (GEP 2026-12-28: "Add the agents (from a tournament)") ----------
// Above Expert stand the nine agents of the doctrine tournament, one a war doctrine: difficulty 'imp-guns' is the Artillery agent.
// Expert runs their base; the agent's plan (s.books[player], agents.js) steers it: planOf() is asked at every choice below and
// elsewhere in the AI (what to train, tactics, tenets, perks, heroes, strikes, prices), and agents.js think() gives orders of its own
// at each turn. For a computer without a plan every one of these answers as the AI did before.
const AG = () => api.agents; // (agents.js joins the module after this file)
const NO_PLAN = {};
const planOf = (s, side) => (s.books && s.books[side] && s.books[side].p) || NO_PLAN;
const atAge = (P, v) => Array.isArray(v) ? v[P.age] : v; // a number, or one per Age
const numOr = (v, d) => v == null || !Number.isFinite(+v) ? d : +v;
const planKind = U => aaW(U) && U.fly ? 'fighter' : aaW(U) ? 'aa' : warGroup(U);
function planHero(s, side, P) { // which of the Age's two heroes it calls
  const h = atAge(P, planOf(s, side).hero), o = offerOf(s, side).cmd;
  if (h == null) return (side + P.age) % 2;
  const i = o.findIndex(k => UNITS[k].commander === h); return i < 0 ? (side + P.age) % 2 : i;
}
function planLike(p, key, U) { const L = p.like; if (!L) return 1; const a = L[key], b = U && L[BUILDINGS[key].unit]; return a != null ? a : b != null ? b : 1; }
// How much the plan wants this unit building now: its mix of the army (shares by kind), its likes, the doctrine's own lean
function planMix(s, side, P, U, me, key, only) {
  const p = planOf(s, side);
  if (p === NO_PLAN) return warBias(P, U, me);
  const lk = planLike(p, key, U), mx = atAge(P, p.mix);
  if (only && aaW(U)) return lk;
  if (!mx) return lk * warBias(P, U, me);
  const g0 = planKind(U), g = mx[g0] != null ? g0 : warGroup(U), sum = Object.values(mx).reduce((a, v) => a + v, 0) || 1, want = (mx[g] || 0) / sum;
  if (want <= 0) return 0.01 * lk;
  let own = 0, all = 0;
  for (const b of me.myB) { if (b.def.sea) continue; const v = prodOf(b); if (!v) continue; const V = UNITS[b.def.unit]; let h = planKind(V); if (mx[h] == null) h = warGroup(V); all += v; if (h === g) own += v; }
  const k = (want + 0.03) / ((all ? own / all : 0) + 0.03);
  return lk * Math.min(12, Math.max(0.04, k * Math.sqrt(k)));
}
// The auction's worth of an offer, scaled by the plan: worth: { 'level:foot': 1.5, eco: 0.8, 'build:armory': 2, ... }
function planWorth(s, side, what) {
  const p = planOf(s, side), W8 = p.worth;
  if (!W8 && !p.like) return 1;
  const w = what.split(' '), key = w[1].replace(':', ''), d = BUILDINGS[key]; if (!d) return 1;
  const U = d.unit && d.cat === 'spawner' ? UNITS[d.unit] : null, g = U ? warGroup(U) : d.family ? d.family : d.income ? 'eco' : d.supply ? 'supply' : d.cat === 'wall' ? 'wall' : 'def';
  const a = W8 ? (W8[w[0] + ':' + g] != null ? W8[w[0] + ':' + g] : W8[g] != null ? W8[g] : W8[w[0]] != null ? W8[w[0]] : 1) : 1;
  return a * (U && w[0] === 'level' ? planLike(p, key, U) : 1);
}
function planDoc(s, side, fam, i) { const d = planOf(s, side).docK; return d && d[fam] && d[fam][i] != null ? d[fam][i] : 1; }
function planPerk(s, side, P, free) { // the plan's perks in order; undefined: none left on its list
  const L = planOf(s, side).perks; if (!L) return undefined;
  for (const k of L) { const e = canBuyPerk(s, side, k); if (e && e !== 'Not enough Material') continue; const c = perkPrice(s, side, k); if (free) return c === 0 ? (buyPerk(s, side, k) ? 0 : 1) : 0; if (c > P.mat) return c - P.mat < P.income * 15 ? -1 : 0; return buyPerk(s, side, k) ? 0 : 1; }
  return undefined;
}
function planSpecials(s, side) { // healers, banner bearers, mages: [kind, unit buildings needed first, how many]
  const p = planOf(s, side), P = s.players[side], m = p.specialists; if (!m) return [['heal', 3, 1], ['aura', 4, 1], ['mage', 5, 1]];
  return [['heal', 3], ['aura', 4], ['mage', 5]].map(([k, n]) => { const x = atAge(P, m[k]); return [k, m.after && m.after[k] != null ? m.after[k] : n, x == null ? 1 : x]; });
}
function planStrike(s, side, X, want, ofAge, incT, overrun) {
  const { P, m, me, ageAt } = X, t = s.t, myB = me.myB, p = planOf(s, side), n = atAge(P, p.strikes);
  if (n == null) { // as Expert has it: one an Age, unless one stands
    const stk = ofAge('strike')[0];
    if (stk && s.ai.stk[side] !== P.age && (s.ai.cmd[side] === P.age || m.stall > 0.5) && me.inc >= incT) {
      if (myB.some(b => b.def.cat === 'strike') || (P.age < MAX_AGE && t > ageAt[P.age] + 300)) s.ai.stk[side] = P.age;
      else { const r = aiStrike(s, side, X, stk, want); if (r === 1) { s.ai.stk[side] = P.age; return 1; } if (r === -1 && !overrun) return -1; }
    }
    return 0;
  }
  if (myB.filter(b => b.def.cat === 'strike').length >= n || me.inc < incT) return 0;
  const ks = ofAge('strike'), k = p.strikeKey && ks.includes(p.strikeKey) ? p.strikeKey : ks[0];
  if (!k) return 0;
  const r = aiStrike(s, side, X, k, want); if (r === 1) return 1;
  return r === -1 && !overrun ? -1 : 0;
}
function planNavy(s, side, X, mine, n, keyOf) { // navy: { max, k, 1: { war: 2, fish: 1 }, 2: ... } (wanted sea buildings per line, by Age)
  const { P } = X, nv = planOf(s, side).navy, w = nv[P.age] || nv.all; if (!w || mine.length >= (nv.max || 99)) return;
  for (const l in w) {
    const key = BUILDINGS[l] ? l : keyOf(l), have = BUILDINGS[l] ? mine.filter(b => b.key === l).length : n(l);
    if (!key || have >= w[l] || !offered(P, BUILDINGS[key])) continue;
    if (l === 'fish' && incomeCount(s, side) >= incomeCap(P)) continue;
    if (P.mat < BUILDINGS[key].cost * (nv.k || 1.1)) { if (nv.save) return; continue; }
    if (!canBuild(s, side, key)) { build(s, side, key); return; }
  }
}
function aiTurn(s, side, c) {
  aiThink(s, side, c);
  const P = s.players[side];
  if (s.t > 80 && !P.research && s.rand() < 0.15) { const k = aiLineWork(s, side, s.units.filter(u => u.alive && u.side !== P.side && visible(s, P.side, u))); if (k && P.mat > BUILDINGS[k].cost * 2 && !canBuild(s, side, k)) build(s, side, k); }
}
function aiLineWork(s, side, seen) {
  const P = s.players[side], mine = s.buildings.filter(b => b.alive && b.pl === side && b.def.line);
  if (mine.length >= 1 + P.age) return null;
  const of = line => Object.keys(BUILDINGS).find(k => BUILDINGS[k].line === line && BUILDINGS[k].age === P.age);
  let foot = 0, armor = 0;
  for (const u of seen) if (!u.fly && !u.def.scout) { if (u.cls === 'inf' || u.cls === 'hinf' || u.cls === 'cav') foot += u.cost; else armor += u.cost; }
  if (of('ward') && !mine.some(b => b.def.ward)) return of('ward');
  if (of('post') && mine.filter(b => b.def.post).length < 1 + (P.age >> 1) && s.rand() < 0.5) return of('post');
  if (armor > foot) return of('ditch');
  return of(foot > 0 && s.rand() < 0.6 ? 'trap' : 'ditch');
}

// ---------- Expert: a fourth difficulty, above Hard (GEP 2026-12-18) ----------
// "The AI should try to utilize all of its gold efficiently, it upgrades the buildings efficiently depending on its needs, it
// also upgrades through the support buildings depending on what it needs (won't upgrade artillery if it doesn't have artillery,
// and it will prioritize upgrades for units it's more invested in)."
// Expert keeps Hard's urgent rules (aiAct down to its base defenses: strike counters, an overrun base, supply, its unit buildings
// up to the Age, the army it must keep, every Material building, anti-air, intel, Age-ups). Everything after that is one auction
// (aiPlan): each purchase on offer gets a worth, what it adds to its army in army value per second (or to its income, in Material
// per second), and it buys the one worth the most per Material while it pays for itself within AI_PAYBACK seconds. It saves only
// for the auction's best buy when that is a few seconds of income away, or for the next Age; everything else gets spent.
// Support buildings: a level or a doctrine is worth what it adds to the units it touches, weighed by the share of its unit
// production (and of the army in the field) of those classes, so a doctrine for a class it does not field is worth nothing,
// and the classes it has put the most into come first. Within one kind of support building only the best bonus per stat counts
// (mergeBest), so a second building of a kind is only worth its new doctrines. Same rules online: plain data, s.rand() only.
AI_LEVEL.expert = { acts: 16, eco: 11, payback: 240, noise: 0.03, aa: 1.1, def: 1.1, prodK: 1.2, match: 1.0, plan: true };
AGE_AT.expert = [0, 140, 300, 450, 600]; AI_GAP.expert = 2; AI_FAITH_AT.expert = 90; AI_KITS.expert = 0.35;
for (const d of DOCTRINE_KEYS) for (const T of [AI_LEVEL, AGE_AT, AI_GAP, AI_FAITH_AT, AI_KITS, AI_WAR_AT, AI_HERO_UPS, AI_NAVY]) T['imp-' + d] = T.expert; // the Impossible opponents: what their plan leaves open, they do as Expert
// Expert toned down (GEP 2026-12-29, with Hard): 5 orders every 3 seconds, and its Age-ups at 3, 6, 9 and 12
// minutes. The Impossible opponents above keep the pace Expert had. Its economy and its counters are as they were; to pay for Age 2 by
// minute 3 it holds back the size of its Age 1 army (age1), takes its religion after that, and saves without long investments (aiSaving).
AI_LEVEL.expert = Object.assign({}, AI_LEVEL.expert, { acts: 5, onTime: true, age1: { prodK: 0.8, match: 0.6 } });
AI_GAP.expert = 3; AGE_AT.expert = [0, 180, 360, 540, 720]; AI_FAITH_AT.expert = 200;
const AI_PAYBACK = 900; // seconds: dearer than this for what it adds, a purchase is not worth making
// Army power per unit of a bonus (fights go by the square law, so damage and health each count half), and the bonuses that also
// reach the units already in the field (the rest come with new units).
const AI_Q = { dmg: 0.5, hp: 0.5, rof: 0.5, rate: 1, armor: 0.25, pen: 0.15, range: 0.25, speed: 0.05, regen: 8, siege: 0.5 };
const AI_LIVE = { dmg: 1, pen: 1, regen: 1, siege: 1 };
// What it fields: unit production (value per second) and army in the field by class ('arty' apart), its defenses, and how
// much each kind of unit it trains is worth against the enemy it knows of (counterScore, as its spawner picks).
function aiMix(s, side, X) {
  const { P, me, m } = X, own = o => o.pl === side; // (the player who owns it)
  const x = { prod: {}, army: {}, P: 0, A: 0, aP: 0, aA: 0, def: 0, wall: 0, aaDef: 0, artyDef: 0, veil: 0, abm: 0, strike: 0, bld: 0, mines: 0, cs: {}, csAvg: 0,
    seaP: 0, seaA: 0, sartP: 0, sartA: 0, seaDef: 0, deckV: 0, fleetN: 0, subSeen: false }; // the fleet's own (navy doctrines: aiModsGain)
  let cw = 0, cp = 0;
  for (const b of me.myB) {
    const d = b.def;
    if (b.cons != null) continue;
    x.bld += b.paid;
    if (d.cat === 'spawner' && prodOf(b)) {
      const U = UNITS[d.unit], p = prodOf(b) * P.rate * ipow(AGE_OLD, P.age - b.age);
      x.prod[U.cls] = (x.prod[U.cls] || 0) + p; x.P += p; if (isArty(U)) x.aP += p;
      if (d.sea) { x.seaP += p; if (isArty(U)) x.sartP += p; }
      if (x.cs[d.unit] == null) x.cs[d.unit] = aiWorth(X, U);
      cw += p * x.cs[d.unit]; cp += p;
    } else if (d.ram) x.abm += b.paid; // (the interception doctrine counts for both)
    else if (d.cat === 'defense' && d.weapons) {
      if (d.shield) x.veil += b.paid; else if (d.abm) x.abm += b.paid;
      else { x.def += b.paid; if (aaW(d)) x.aaDef += b.paid; if (d.arty) x.artyDef += b.paid; if (d.sea) x.seaDef += b.paid; }
    } else if (b.wall) x.wall += b.paid;
    else if (d.cat === 'strike') x.strike += stakeOf(b, b.paid);
  }
  if (P.age >= MAX_AGE) x.veil += BUILDINGS.veilgen.cost; // the Age 5 HQ's own veil (me.myB leaves the HQ out)
  for (const u of s.units) {
    if (!u.alive || !own(u) || u.def.scout || u.def.commander) continue;
    const v = u.cost * (u.lvl || 1);
    x.army[u.cls] = (x.army[u.cls] || 0) + v; x.A += v; if (u.arty) x.aA += v;
    if (u.sea) { x.seaA += v; if (u.arty) x.sartA += v; if (u.def.carrier) x.deckV += u.cost; if (u.def.fleet) x.fleetN++; }
  }
  if (HAS_SEA) for (const u of s.units) if (u.alive && u.sub && u.det && u.side !== P.side) { x.subSeen = true; break; }
  for (const o of s.mines) if (o.alive && own(o)) x.mines += o.def.cost;
  x.csAvg = cp > 0 ? cw / cp : 0;
  x.capF = me.fill < 0.7 ? 1 : Math.max(0.15, (1 - me.fill) / 0.3); // near the unit limit more units per minute add little
  x.flowK = Math.max(0.5, x.capF); // new units still replace the fallen there, and they carry the bonuses
  x.kappa = Math.max(0.8, 1.6 - s.t / 1200); // army value per second that a Material per second buys (more early: it compounds)
  x.siegeW = Math.min(1, 0.25 + X.wS / 2);
  x.thr = s.t - m.nearT < 120 ? 1 : 0.3; // attacked lately: defenses count in full
  const dep = Object.keys(BUILDINGS).find(k => BUILDINGS[k].cat === 'econ' && BUILDINGS[k].supply && BUILDINGS[k].age === P.age);
  x.perSup = dep ? BUILDINGS[dep].cost / (BUILDINGS[dep].supply * (1 + perkSum(P, 'supply') + P.mods.supply)) : 20; // Material per point of supply
  x.dep = dep;
  return x;
}
// A kind of unit against the enemy it knows of (as aiPickSpawner weighs it): its army, its aircraft and its structures.
function aiWorth(X, U) {
  const F = X.F;
  let sc = (F.ground.length ? counterScore(U, F.ground) : 0) + (F.air.length ? counterScore(U, F.air) : 0) + X.wS * counterScore(U, F.str);
  if (U.fly && !aaW(U)) sc /= 1 + 2 * F.aaV / (F.groundV + F.airV + F.aaV + 1);
  return sc;
}
function aiQual(mx, X, key) { // how much better than its average unit this one fits the fight (0.4 to 1.6)
  if (!(mx.csAvg > 0)) return 1;
  const c = mx.cs[key] != null ? mx.cs[key] : (mx.cs[key] = aiWorth(X, UNITS[key]));
  return Math.min(1.6, Math.max(0.4, c / mx.csAvg));
}
// The worth of a change in bonuses (dm: the shape of emptyMods), in army value per second.
function aiModsGain(X, mx, dm) {
  const P = X.P, M = P.mods;
  let v = 0;
  const arm = (k, x, pv, av, cur) => {
    let g = AI_Q[k] * x / Math.max(0.3, 1 + cur) * (k === 'rate' ? pv * mx.capF : pv * mx.flowK + (AI_LIVE[k] ? av / 150 : 0));
    return k === 'siege' ? g * mx.siegeW : g;
  };
  for (const k in AI_Q) if (dm[k]) v += arm(k, dm[k], mx.P, mx.A, (M[k] || 0) + perkSum(P, k));
  for (const c in dm.cls) for (const k in dm.cls[c]) {
    const x = dm.cls[c][k];
    if (!x || !AI_Q[k]) continue;
    const pv = c === 'arty' ? mx.aP : mx.prod[c] || 0, av = c === 'arty' ? mx.aA : mx.army[c] || 0;
    if (pv || av) v += arm(k, x, pv, av, (M[k] || 0) + ((M.cls[c] || {})[k] || 0));
  }
  // defenses: what the bonus adds to what it has standing, over a few minutes, in full only when attacked lately
  const D = { defDmg: [0.5, mx.def], defHp: [0.5, mx.def + mx.wall], defRof: [0.5, mx.def], defRange: [0.25, mx.def], defArmor: [0.25, mx.def + mx.wall],
    defAir: [0.5, mx.aaDef], artyRange: [0.25, mx.artyDef], mineDmg: [0.4, mx.mines], repair: [40, mx.def + mx.wall + mx.bld * 0.3], hqHp: [0.4, 1500 * AGE_K[P.age]],
    shield: [0.5, mx.veil], abm: [1, mx.abm], veilRegen: [0.25, mx.veil], veilGun: [0.4, mx.veil] };
  for (const k in D) if (dm[k]) v += D[k][0] * dm[k] * D[k][1] * mx.thr / 240;
  // strikes: what the bonus adds to the strike buildings it has, whether it is attacked or not
  const SK = { strikeRate: 0.8, strikeDmg: 0.6, strikeEvade: 0.3, strikeVeil: 0.3 };
  if (mx.strike) for (const k in SK) if (dm[k]) v += SK[k] * dm[k] * mx.strike / 240;
  // the fleet (navy): what its own bonuses add to the ships, boats and sea defenses it has (cls ship/sub bonuses count above)
  if (dm.seaRate) v += arm('rate', dm.seaRate, mx.seaP, 0, M.seaRate);
  if (dm.shipRegen) v += arm('regen', dm.shipRegen, mx.seaP, mx.seaA, M.shipRegen);
  if (dm.fleet && mx.fleetN) v += arm('hp', dm.fleet * 0.3, mx.seaP, mx.seaA, M.fleet);
  if (dm.shipAcc) v += arm('dmg', dm.shipAcc * 1.8, mx.sartP, mx.sartA, M.shipAcc); // +15 points on a ~55% hit chance
  if (dm.seaAir) v += arm('dmg', dm.seaAir * (X.F.airV > 0 ? 0.3 : 0.03), mx.seaP, mx.seaA, M.seaAir);
  if (dm.sonar) v += arm('range', dm.sonar * (mx.subSeen ? 1 : 0.2), mx.seaP, mx.seaA, M.sonar);
  if (dm.deck) v += AI_Q.rate * dm.deck / (1 + M.deck) * mx.deckV / 90 * mx.capF; // a carrier's wing: about its price in aircraft each 90 s
  if (dm.seaDef) v += 0.5 * dm.seaDef * mx.seaDef * mx.thr / 240;
  // economy: Material per second, worth kappa army value per second each
  const kp = mx.kappa, inc0 = Math.max(0, P.income - M.trade * AGE_K[P.age] - P.seaInc * M.fish) / (1 + perkSum(P, 'income') + M.income);
  if (dm.income) v += dm.income * inc0 * kp;
  if (dm.fish) v += dm.fish * P.seaInc * kp; // the fishing boats' Material
  if (dm.trade) v += dm.trade * AGE_K[P.age] * kp;
  if (dm.interest) v += Math.min(400 * dm.interest, 2 * AGE_K[P.age]) * 0.5 * kp;
  if (dm.upCost) v += Math.max(0, Math.min(dm.upCost, 0.5 - M.upCost)) * P.income * 0.35 * kp;
  if (dm.ageCost && P.age < MAX_AGE) v += Math.max(0, Math.min(dm.ageCost, 0.4 - M.ageCost)) * AGE_COST[P.age] / 240 * kp;
  if (dm.build) v += dm.build * P.income * 0.02 * kp;
  if (dm.supply) {
    const ds = dm.supply * P.supply / (1 + perkSum(P, 'supply') + M.supply);
    v += (P.demand > P.supply ? mx.P * Math.min(ds, P.demand - P.supply) / P.demand : 0) + ds * mx.perSup / 300 * kp;
  }
  return v;
}
// mergeBest for one kind of support building: what its merged bonus gains when building b's own bonuses become nm (b null: a
// new building of that kind). Each stat counts its best building; penalties add up.
function aiFamDelta(list, b, nm, fx) {
  const d = emptyMods(), om = b ? fx(b) : emptyMods();
  const best = (k, c) => { let v = 0; for (const o of list) if (o !== b) { const f = fx(o), y = c ? (f.cls[c] || {})[k] || 0 : f[k] || 0; if (y > v) v = y; } return v; };
  const one = (k, c, nv, ov) => {
    if (nv === ov) return 0;
    const o = best(k, c);
    return Math.max(o, Math.max(0, nv)) - Math.max(o, Math.max(0, ov)) + Math.min(0, nv) - Math.min(0, ov);
  };
  for (const k of MOD_KEYS) { const g = one(k, null, nm[k] || 0, om[k] || 0); if (g) d[k] = g; }
  const cs = {};
  for (const c in nm.cls) cs[c] = 1;
  for (const c in om.cls) cs[c] = 1;
  for (const c in cs) for (const k of CLS_KEYS) {
    const g = one(k, c, (nm.cls[c] || {})[k] || 0, (om.cls[c] || {})[k] || 0);
    if (g) { d.cls[c] = d.cls[c] || {}; d.cls[c][k] = g; }
  }
  return d;
}
// Saving for the next Age (Expert): an economy upgrade whose payback is shorter than the time still needed to save the price
// brings the Age-up sooner (time (need + c) / (income + g) < need / income exactly when c / g < need / income), and one that
// pays back within a few minutes delays it by a few seconds at most and pays for the rest of the match, so it buys those:
// levels on its Material buildings and treasury, and Material buildings of an older Age upgraded to the current one.
function aiSaving(s, side, X, cost) {
  const P = X.P, T = Math.max(X.L.age1 && P.age === 1 ? 40 : 90, (cost - P.mat) / Math.max(1, P.income));
  if (aiEcoUp(s, side, X, T)) return true;
  if (!X.me.old) return false;
  const k = 1 + perkSum(P, 'income') + P.mods.income;
  let best = null, bt = T;
  for (const b of X.me.myB) {
    if (!b.def.income || b.cons != null || b.age >= P.age) continue;
    const c = refitCost(s, b), nd = BUILDINGS[refitKey(s, b)];
    if (c == null || c > P.mat) continue;
    const g = (nd.income - b.def.income) * (1 + 0.5 * (b.level - 1)) * k;
    if (g > 0 && c / g < bt) { bt = c / g; best = b; }
  }
  return !!best && !refit(s, side, best);
}
// Supply (Expert): a new depot while its base has plenty of room, else a level on its lowest depot of the Age (the first level
// costs the same Material per point of supply as a new depot, and takes no room). 1 done, -1 too dear now, 0 cannot.
function aiSupply(s, side, X, want) {
  const P = X.P, key = Object.keys(BUILDINGS).find(k => BUILDINGS[k].cat === 'econ' && BUILDINGS[k].supply && BUILDINGS[k].age === P.age);
  if (roomFor(s, side, 5) > 4) return want(key);
  let lo = null; for (const b of X.me.myB) if (b.def.supply && b.cons == null && b.age === P.age && upgradeCost(b) != null && (!lo || b.level < lo.level)) lo = b;
  if (!lo || upgradeCost(lo) > BUILDINGS[key].cost * 1.5) return want(key);
  return upgrade(s, side, lo) ? (P.mat < upgradeCost(lo) ? -1 : 0) : 1;
}
function aiCopyMods(m) { const c = Object.assign({}, m); c.cls = {}; for (const k in m.cls) c.cls[k] = Object.assign({}, m.cls[k]); return c; }
// The auction (Expert): the commander, the strike building, specialists and walls as Hard has them, then every purchase on
// offer by worth per Material. Returns true when it gave an order.
function aiPlan(s, side, X, want) {
  const { P, L, m, me, F, ageAt } = X, t = s.t, myB = me.myB;
  const ofAge = (cat, f) => Object.keys(BUILDINGS).filter(k => BUILDINGS[k].cat === cat && BUILDINGS[k].age === P.age && !BUILDINGS[k].sea && raceOk(P, BUILDINGS[k]) && (!f || f(BUILDINGS[k]))); // (the sea: aiNavy)
  const incT = aiIncT(P, L), overrun = m.nearNow > 0 && m.nearNow > (me.home + me.def) * 0.9;
  if (aiEcoUp(s, side, X, 60)) return true; // economy that pays for itself within a minute first
  if (aiTrade(s, side, X, want) === 1) return true;
  // older buildings up to the Age when it pays: Material buildings (by payback), supply while it runs short, defenses and
  // walls while attacked, healers, banner bearers and mages; a support building's doctrines stay, and it is upgraded to
  // the Age only when the doctrines the Age opens are worth it (below), and its own Material is worth more than a newer scout or spy post
  const hit = t - m.nearT < 120, tight = P.demand + 4 > P.supply;
  if (me.old && aiRefit(s, side, X, b => b.def.income || b.def.special || b.def.cat === 'strike' || (tight && b.def.supply) || (hit && (b.def.cat === 'defense' || b.wall || b.def.line))) === 1) return true;
  // HQ commander and a strategic strike building once per Age, healers, banner bearers and mages, walls and mines: as Hard
  if (t > 120 && s.ai.cmd[side] !== P.age && me.inc >= incT) {
    const k = offerOf(s, side).cmd[planHero(s, side, P)];
    if (commanderOf(s, side)) s.ai.cmd[side] = P.age;
    else if (P.mat >= commanderCost(s, side, k)) { if (!callCommander(s, side, k)) { s.ai.cmd[side] = P.age; return true; } }
    else if (!overrun && P.age === MAX_AGE && P.mat + P.income * 20 >= commanderCost(s, side, k)) return false;
  }
  { const r = planStrike(s, side, X, want, ofAge, incT, overrun); if (r === 1) return true; if (r === -1) return false; }
  for (const [role, need, most] of planSpecials(s, side)) {
    if (me.spawners < need || myB.filter(b => b.def.special === role).length >= most) continue;
    if (want(ofAge('spawner', d => d.special === role)[0]) === 1) return true;
  }
  if (t > 60 && (t - m.nearT < 120 || F.groundV > 600) && myB.filter(b => b.wall).length < (L.walls == null ? WALLS : L.walls) && want(ofAge('wall')[0]) === 1) return true;
  if (t - m.nearT < 60 && F.groundV > 0 && s.mines.filter(o => o.alive && o.pl === side).length < MAX_MINES && P.mat > 600 && want(ofAge('mine')[0]) === 1) return true;
  if (aiHeroUp(s, side, X, P.age < MAX_AGE && !P.research && t > ageAt[P.age] - 60 && P.mat < ageUpCost(s, side))) return true; // hero upgrades (only cheap ones when the next Age is near)
  // the auction
  const C = aiOffers(s, side, X, want);
  if (!C.length) return false;
  const soon = P.age < MAX_AGE && !P.research && t > ageAt[P.age] - 60 && P.mat < ageUpCost(s, side); // the next Age is near: only quick returns
  const floor = soon ? 1 / Math.max(60, (ageUpCost(s, side) - P.mat) / Math.max(1, P.income)) : 1 / AI_PAYBACK;
  for (const c of C) {
    if (c.r < floor) break;
    if (c.cost <= P.mat) { if (c.go()) return true; continue; }
    if (c === C[0] && c.cost - P.mat < P.income * 15) return false; // the best buy is a few seconds away: save for it
  }
  return false;
}
// Everything on offer, best worth per Material first: { r: worth / cost, cost, go (gives the order; true if given), what }.
function aiOffers(s, side, X, want) {
  const { P, m, me } = X, myB = me.myB;
  const ofAge = (cat, f) => Object.keys(BUILDINGS).filter(k => BUILDINGS[k].cat === cat && BUILDINGS[k].age === P.age && !BUILDINGS[k].sea && raceOk(P, BUILDINGS[k]) && (!f || f(BUILDINGS[k]))); // (the sea: aiNavy)
  const mx = aiMix(s, side, X), C = [], k0 = 1 + perkSum(P, 'income') + P.mods.income;
  const add = (gain, cost, go, what) => { gain *= planWorth(s, side, what); if (gain > 0 && cost > 0) C.push({ r: gain / cost, cost, go, what }); };
  const supCost = draw => (draw || 0) * mx.perSup;
  const short = draw => P.demand + me.drawPend + (draw || 0) > P.supply + me.supPend + 1;
  const free = roomFor(s, side, 3); // room for more buildings (only how much below three matters)
  const lowDep = () => { let lo = null; for (const b of myB) if (b.def.supply && b.cons == null && b.age === P.age && upgradeCost(b) != null && (!lo || b.level < lo.level)) lo = b; return lo; };
  const raise = k => short(BUILDINGS[k].draw) ? !me.supPend && aiSupply(s, side, X, want) === 1 : want(k) === 1; // supply first
  // short of supply now: every unit building works slower (ratio), so supply is worth the production it gives back
  if (P.demand > P.supply && !me.supPend) {
    const lo = lowDep(), sk = 1 + perkSum(P, 'supply') + P.mods.supply, back = dS => mx.P * (Math.min(1, (P.supply + dS) / P.demand) / P.ratio - 1);
    if (lo) add(back(lo.def.supply * 0.5 * sk), upgradeCost(lo), () => !upgrade(s, side, lo), 'level ' + lo.key);
    if (mx.dep && free > 2) add(back(BUILDINGS[mx.dep].supply * sk), BUILDINGS[mx.dep].cost, () => want(mx.dep) === 1, 'build ' + mx.dep);
  }
  // a full base: the unit building that adds least to its army (what it turns out, against the enemy it knows of) may make way
  // for a support building worth much more (sold for its refund, its ground reused)
  let victim = null, vLoss = 0;
  if (!free) for (const b of myB) {
    const p = prodOf(b);
    if (!p || b.cons != null || b.wall || b.def.line || b.def.sea) continue;
    const loss = p * P.rate * ipow(AGE_OLD, P.age - b.age) * aiQual(mx, X, b.def.unit) * mx.flowK;
    if (!victim || loss < vLoss) { victim = b; vLoss = loss; }
  }
  // unit buildings: one more, or a level on one it has (a quarter more units per cycle, +6% health and damage), by how well
  // their units fit the fight; near the unit limit numbers count less and quality more
  const nk = aiPickSpawner(s, side, X);
  if (nk && autoSpot(s, side, nk)) {
    const d = BUILDINGS[nk], U = UNITS[d.unit];
    add(U.cost * (d.count || 1) / U.cycle * P.rate * aiQual(mx, X, d.unit) * mx.capF, d.cost + supCost(d.draw), () => raise(nk), 'build ' + nk);
  }
  for (const b of myB) {
    const p = prodOf(b);
    if (!p || b.cons != null || b.age < P.age || !ownSeat(P, b)) continue; // an older one is upgraded to the Age first (aiRefit); a teammate's fills their cap
    const c = upgradeCost(b);
    if (c == null) continue;
    add(p * P.rate * aiQual(mx, X, b.def.unit) * (SPAWN_COUNT / (1 + SPAWN_COUNT * (b.level - 1)) * mx.capF + 2 * AI_Q.dmg * SPAWN_LV / (1 + SPAWN_LV * (b.level - 1)) * mx.flowK), c, () => !upgrade(s, side, b), 'level ' + b.key);
  }
  // Material buildings: a level adds half their income
  for (const b of myB) if (b.def.income && b.cons == null) { const c = upgradeCost(b); if (c != null) add(b.def.income * 0.5 * k0 * mx.kappa, c, () => !upgrade(s, side, b), 'level ' + b.key); }
  // support buildings: levels and doctrines by what they add to what it fields; a missing kind; an older one upgraded to the
  // Age when the doctrines that Age opens are worth it
  const fams = {}, fxc = new Map(), fx = b => { let f = fxc.get(b); if (!f) { f = supportFx(b); fxc.set(b, f); } return f; };
  for (const b of myB) if (b.def.family) (fams[b.def.family] || (fams[b.def.family] = [])).push(b);
  for (const fam in SUPPORT) {
    const sp = SUPPORT[fam], list = fams[fam] || [], built = list.filter(b => b.cons == null);
    for (const b of built) {
      const c = upgradeCost(b);
      if (c != null) { const nm = aiCopyMods(fx(b)); addFx(nm, sp.upgrade, 1); add(aiModsGain(X, mx, aiFamDelta(list, b, nm, fx)), c, () => !upgrade(s, side, b), 'level ' + b.key); }
      const sc = specCost(b), held = docRoom(s, b) ? famPicks(s, b) : null; // none while its kind holds all this Age allows
      if (held) for (const i of specsOf(b)) {
        if (held.includes(i)) continue;
        const nm = aiCopyMods(fx(b)); addFx(nm, sp.specs[i].fx, 1);
        add(aiModsGain(X, mx, aiFamDelta(list, b, nm, fx)) * planDoc(s, side, fam, i), sc, () => !specialize(s, side, b, i), 'doctrine ' + b.key + ': ' + sp.specs[i].tag + ' ' + specName(b, i));
      }
    }
    const key = ofAge('support', d => d.family === fam)[0];
    if (!key || list.some(b => b.cons != null || b.age >= P.age)) continue;
    if (list.length) { // one of each kind (GEP 2026-12-21): its kind stands from an older Age, so it upgrades that one to the Age
      // when a doctrine only the newer Ages open is worth it (the refit keeps its levels and doctrines)
      const ob = list[0], c = refitCost(s, ob);
      if (c == null) continue;
      let bg = 0;
      sp.specs.forEach(o => { if ((o.minAge || 1) > ob.age && (o.minAge || 1) <= P.age) { const nm = aiCopyMods(fx(ob)); addFx(nm, o.fx, 1); bg = Math.max(bg, aiModsGain(X, mx, aiFamDelta(list, ob, nm, fx))); } });
      add(bg, c + specCost(ob), () => !refit(s, side, ob), 'refit ' + ob.key);
      continue;
    }
    const d = BUILDINGS[key], base = emptyMods(); addFx(base, sp.base, 1);
    let g = aiModsGain(X, mx, aiFamDelta(list, null, base, fx)), extra = 0, bg = 0;
    // a missing kind is also worth the best doctrine it would open (paid for on top), e.g. a defense school for its strikes
    sp.specs.forEach(o => { if ((o.minAge || 1) <= P.age) { const nm = aiCopyMods(base); addFx(nm, o.fx, 1); bg = Math.max(bg, aiModsGain(X, mx, aiFamDelta(list, null, nm, fx))); } });
    if (bg > g * 2) { g = bg; extra = Math.round(d.cost * 0.5 * (RACES[raceOf(P)].docK || 1)); }
    if (free) add(g, d.cost + extra + supCost(d.draw), () => raise(key), 'build ' + key);
    else if (victim && g > 2 * vLoss) { const v = victim; add(g - vLoss, Math.max(1, d.cost + extra - sellValue(s, v)), () => !sell(s, side, v) && want(key) === 1, 'build ' + key + ' for ' + v.key); }
  }
  // defenses and walls get stronger while the base is attacked: +30% damage and health a level (walls +40% health)
  if (mx.thr === 1) for (const b of myB) {
    if (b.cons != null || b.age < P.age || !((b.def.cat === 'defense' && b.def.weapons && !b.def.shield && !b.def.abm) || b.wall || (b.def.ram && X.F.artyV > b.def.cost))) continue;
    const c = upgradeCost(b);
    if (c != null) add(b.def.cost * (b.wall ? 0.4 * AI_Q.hp : 0.3) / (1 + 0.3 * (b.level - 1)) / 240 * Math.min(2, 1 + m.near / (mx.def + mx.wall + 1)), c, () => !upgrade(s, side, b), 'level ' + b.key);
  }
  return C.sort((a, b) => b.r - a.r);
}
// For tools (tools/expert-check.js): Expert's auction for a side as it stands, best first, without buying anything.
function aiOffersFor(s, side) {
  const P = s.players[side], hq = hqOf(s, side);
  if (!hq) return [];
  const m = aiMem(s, side);
  aiWatch(s, side, m, hq);
  const X = { P, L: AI_LEVEL.expert, m, hq, diff: 'expert', ageAt: AGE_AT.expert, F: aiFoes(s, side, m), me: aiMine(s, side, hq), wS: 0 };
  X.wS = 0.3 + 1.4 * m.stall + (X.F.defV > X.F.groundV ? 0.3 : 0);
  return aiOffers(s, side, X, () => 0).map(o => ({ what: o.what, r: o.r, cost: o.cost }));
}

// ---------- Test room (GEP 2026-12-19) ----------
// "Create a test mode, an immortal AI that will ONLY defend, it can use all defensive buildings other than artillery. The AI will
// not send units, or attack in any way, but will always be able to counter what I send, this will be a test room." Then: "the HQ
// must also be immortal, so even if the base is wiped out, it can rebuild instantly", "a way to kill all attacking units, so I can
// let it rebuild", and "an immortal wall at the center of the map so I can also test attacks, not just walk patterns".
// createGame({ test: {} }) on the lane, no fog. The red side is the test room's own AI (testThink, every TEST_GAP seconds):
//  - Material without end; it follows the player's Age at once and keeps every building upgraded to that Age (refits);
//  - only defenses (no artillery), walls, line works (a crewed post's soldiers stay in their places), mines, missile defense
//    and the Aegis veil against base strikes, one defense school with its doctrines, and the defense perks. No unit buildings,
//    no strike buildings, no HQ recruits, no commanders, no temple: a soldier of its own that leaves its place is taken away;
//  - every building is finished the moment it is placed, so whatever falls is back at once;
//  - it knows the whole enemy army (the field, and half a minute of what every enemy spawner turns out) and keeps counters worth
//    about that much: the defense that removes the most of that army per Material (counterScore) on the front tiles, anti-air
//    behind them, then a poor fit sold for the counter, then levels on the ones that fit the army best, then the back tiles;
//  - whenever the enemy hurts its HQ or wrecks its buildings it raises that by a share every turn until it holds (TEST_ESC),
//    and lets it sink back over a few minutes of quiet; a base with no enemy in it is mended to full after a few seconds.
// Its HQ and the wall across the middle (s.test.wall, a row of the Age's wall on every lane row, switched on and off by the
// player) are immortal: they take hits down to 1 HP and heal once nothing has hit them for a few seconds. No overtime.
// Orders for the player (lockstep.js): testClear (every unit of theirs on the field is gone), testWall, testMat (+Material),
// testAge. GEP 2026-12-26: "on the test room the player can also set the Age he wants to test": a later Age comes at once and
// for free, for both sides (testAges), and the player's buildings stay in theirs until they are upgraded, as after any Age-up.
// There is no way back inside a match, so an earlier Age is a new test room: createGame({ test: { age, mat, wall } }).
const TEST_GAP = 0.5, TEST_MAT = 1e7, TEST_K = 1.1, TEST_ESC = 1.08, TEST_ACTS = 12;
const TEST_FRONT = [7, 6, 5, 4], TEST_BACK = [3, 2, 1, 0], TEST_AA = [2, 3, 1, 4, 0, 5, 6, 7]; // columns of the AI's grid (gridPos), the front (7) first
const testOn = s => !!(s && s.test && s.mode === 'match');
function testSpot(s, pl, key, cols) { // the first spot of the AI's grid in these columns where this fits, rows from the middle out
  const P = s.players[pl], d = BUILDINGS[key];
  if (d) for (const c of cols) for (const r of ROW_ORDER) { const i = r * COLS + c; if (!gridFree(i)) continue; const q = gridPos(P.side, i, P.base), p = snapLock(s, P, d, q.x, q.y); if (!spotErr(s, pl, d, p.x, p.y)) return p; } // (on the lock grid, for its size)
  return null;
}
const bldAt = (s, pl, p) => s.buildings.find(o => o.alive && o.pl === pl && o.x === p.x && o.y === p.y) || null; // what of its own stands on this spot
// Finished at once: the test room's base never waits for construction.
function testDone(s, pl) {
  const b = s.lastBuilt;
  if (!b || b.pl !== pl || b.cons == null) return;
  b.cons = undefined; b.hp = b.maxHp; b.doneT = s.t;
  recalc(s, pl);
  ev(s, { k: 'built', id: b.id, x: b.x, y: b.y, side: b.side });
}
function testBuild(s, pl, key, at) { if (!key || build(s, pl, key, at || undefined)) return false; testDone(s, pl); return true; } // at: a spot, or none (autoSpot)
// What it knows of the enemy: every unit on the field by type (the most seen at once, fading by half in about 100 s, so an army
// that was beaten or cleared away still shapes it for a while), half a minute of what every enemy unit building turns out, and
// the enemy's strike buildings. Ships count apart (F.sea): the ones that sail in on the shore, submarines too since the sea defenses
// can sink them (GEP 2026-12-25). Artillery ships and carriers hold in the middle of the sea, so the sea defenses are not sized
// against those.
function testFoes(s, pl) {
  const T = s.test, tm = s.players[pl].side, now = {}, m = T.mem || (T.mem = {}), dt = Math.max(0, s.t - (T.memT || 0)), f = 1 / (1 + dt / 100);
  T.memT = s.t;
  for (const u of s.units) if (u.alive && u.side !== tm && !u.def.scout && !u.def.support && u.def.weapons.length && (u.sea || !aaW(u.def))) now[u.key] = (now[u.key] || 0) + u.cost * (u.lvl || 1);
  for (const k in m) { m[k] *= f; if (m[k] < 1) delete m[k]; }
  for (const k in now) if (!(m[k] >= now[k])) m[k] = now[k];
  const comp = Object.assign({}, m), F = { ground: [], air: [], sea: [], groundV: 0, airV: 0, seaV: 0, foot: 0, artyV: 0, strikes: 0 };
  for (const b of s.buildings) {
    if (!b.alive || b.side === tm || b.cons != null) continue;
    if (b.def.strike) F.strikes++;
    const U = b.def.unit && UNITS[b.def.unit];
    if (!U || b.def.cat === 'intel' || U.scout || U.support || (!U.sea && aaW(U))) continue;
    comp[b.def.unit] = (comp[b.def.unit] || 0) + U.cost * squadOf(b) / U.cycle * 30 * (b.def.cat === 'strike' ? 2 : 1); // bomber wings count double: they come for the base
  }
  for (const k in comp) {
    const U = UNITS[k], v = comp[k];
    if (!U) continue;
    if (U.weapons.length && shellOf(U.weapons[0])) F.artyV += v;
    if (U.fly) { F.air.push({ def: U, cost: v }); F.airV += v; }
    else if (U.sea) { if (!U.stayOff && U.weapons.length) { F.sea.push({ def: U, cost: v }); F.seaV += v; } }
    else { F.ground.push({ def: U, cost: v }); F.groundV += v; if (LIVING[U.cls]) F.foot += v; } // F.foot: soldiers and riders (stakes and wire)
  }
  return F;
}
// How strong one of its defenses stands: its price, its levels (+30% damage and health each), and the health it has left.
function testPow(b) { return b.def.cost * (1 + 0.3 * (b.level - 1)) * (0.35 + 0.65 * Math.max(0, b.hp) / b.maxHp); }
function testThink(s, pl) {
  const P = s.players[pl], T = s.test, hq = hqOf(s, pl);
  if (!hq) return;
  P.mat = TEST_MAT;
  const foe = s.players.filter(Q => Q.side !== P.side), fa = Math.max(...foe.map(Q => Q.age));
  while (P.age < fa) finishAge(s, pl); // the player's Age, at once
  for (const b of s.buildings.slice()) if (b.alive && b.pl === pl && !b.hq && refitKey(s, b)) refit(s, pl, b, true);
  testMidWall(s, pl);
  // its own losses since the last turn (sold ones are not losses), and enemies inside its base
  const mine = s.buildings.filter(b => b.alive && b.pl === pl && !b.hq && !b.mid), ids = new Set(mine.map(b => b.id));
  const lost = (T.ids || []).filter(i => !ids.has(i)).length;
  T.ids = mine.map(b => b.id);
  let inside = 0;
  for (const u of s.units) if (u.alive && u.side !== P.side && Math.abs(u.x - hq.x) < BASE_R + 40 && !u.def.scout) inside += u.cost;
  if (inside > 0) T.quiet = 0; else T.quiet = (T.quiet || 0) + TEST_GAP;
  if (lost > 0 || s.t - (hq.hitT || -99) < 1.5) T.esc = Math.min(40, (T.esc || 1) * TEST_ESC);
  else if (!inside) T.esc = Math.max(1, (T.esc || 1) * 0.995);
  if (T.quiet >= 4) for (const b of s.buildings) if (b.alive && b.pl === pl && !b.mid && b.hp < b.maxHp) b.hp = b.maxHp; // nobody in the base: mended (the middle wall mends by itself, testKeep)
  const F = testFoes(s, pl), esc = T.esc || 1;
  const ofAge = f => Object.keys(BUILDINGS).filter(k => { const d = BUILDINGS[k]; return d.age === P.age && raceOk(P, d) && f(d); });
  let acts = TEST_ACTS;
  // base strikes: missile defense and the Aegis veil where their rings guard the most
  if (F.strikes) for (const k of ofAge(d => d.cat === 'defense' && (d.abm || d.shield))) {
    while (acts > 0 && s.buildings.filter(b => b.alive && b.pl === pl && b.key === k).length < Math.min(4, 1 + F.strikes)) { if (!testBuild(s, pl, k)) break; acts--; }
  }
  // counter-artillery against artillery, on land and at sea
  for (const k of ofAge(d => d.ram)) {
    while (acts > 0 && s.buildings.filter(b => b.alive && b.pl === pl && b.def.ram).length < guardsFor(BUILDINGS[k], F.artyV, 0)) { if (!testBuild(s, pl, k)) break; acts--; }
  }
  const ground = F.groundV > 0;
  // walls: the inner line once enemy ground units are about; line works on the outer line (two crewed posts, three from World
  // War, a ward pylon in the middle in Age 5; the rest stakes and wire against soldiers and riders, ditches against vehicles)
  if (ground) {
    const wall = ofAge(d => d.cat === 'wall' && !d.line)[0];
    for (let r = 0; r < WALLS && acts > 0; r++) { const p = gridPos(P.side, WALL0 + r, P.base); if (!bldAt(s, pl, p) && testBuild(s, pl, wall, p)) acts--; }
    const line = l => ofAge(d => d.line === l)[0], trap = F.foot > F.groundV * 0.5 ? line('trap') : line('ditch');
    const wm = WALLS >> 1, posts = P.age >= 3 ? [wm - 1, wm + 1, wm] : [wm - 1, wm + 1];
    for (const r of WALL_ORDER) {
      if (acts <= 0) break;
      const i = gridPos(P.side, WALL0 + WALLS + r, P.base), b = bldAt(s, pl, i);
      const want = r === wm && line('ward') ? line('ward') : posts.includes(r) && line('post') ? line('post') : trap;
      if (b && (b.key === want || !(BUILDINGS[want].line === 'trap' || BUILDINGS[want].line === 'ditch') || !(b.def.line === 'trap' || b.def.line === 'ditch'))) continue;
      if (b) { if (F.foot > F.groundV * 0.35 && F.foot < F.groundV * 0.65) continue; sell(s, pl, b); } // a mixed army: what stands stays
      if (testBuild(s, pl, want, i)) acts--;
    }
    const mk = ofAge(d => d.cat === 'mine')[0];
    while (acts > 0 && mk && s.mines.filter(o => o.alive && o.pl === pl).length < MAX_MINES) { if (build(s, pl, mk)) break; acts--; }
  }
  // the defense school and every doctrine it has for what it fields (none for artillery), and the defense perks
  const defs = () => s.buildings.filter(b => b.alive && b.pl === pl && b.def.cat === 'defense' && b.def.weapons && !b.def.abm && !b.def.shield && !b.def.sea);
  if (defs().length >= 3) {
    let sch = s.buildings.find(b => b.alive && b.pl === pl && b.def.family === 'bastion');
    if (!sch && acts > 0 && testBuild(s, pl, ofAge(d => d.family === 'bastion')[0], testSpot(s, pl, ofAge(d => d.family === 'bastion')[0], TEST_BACK))) { acts--; sch = s.lastBuilt; }
    if (sch) for (const i of specsOf(sch)) if (!sch.picks.includes(i) && !SUPPORT.bastion.specs[i].fx.artyRange) specialize(s, pl, sch, i);
    for (const k of ['masons', 'gunnery', 'ranges', F.airV ? 'skywatch' : 'guild', 'guild', 'citadel']) if (perkSlots(s, pl) && !canBuyPerk(s, pl, k)) buyPerk(s, pl, k);
  }
  // defenses, against the ground army and against aircraft
  for (const air of [false, true]) {
    const foes = air ? F.air : F.ground, val = air ? F.airV : F.groundV;
    if (!val && (air || defs().length >= 2)) continue; // before anything comes: two guns
    const opts = ofAge(d => d.cat === 'defense' && d.weapons && !d.arty && !d.abm && !d.shield && (air ? aaW(d) : d.weapons.some(w => !w.airOnly)));
    if (!opts.length) continue;
    const list = foes.length ? foes : Object.keys(UNITS).filter(k => UNITS[k].age === P.age && !UNITS[k].fly && !UNITS[k].sea && !UNITS[k].race && UNITS[k].weapons.length && !UNITS[k].scout && !UNITS[k].support && !UNITS[k].commander).map(k => ({ def: UNITS[k], cost: 100 }));
    const cs = {}; let top = 0;
    for (const k of opts) { cs[k] = counterScore(defAsUnit(BUILDINGS[k]), list); top = Math.max(top, cs[k]); }
    if (!top) continue;
    const fit = b => (cs[b.key] || 0) / top, cols = air ? TEST_AA : TEST_FRONT;
    const ours = () => defs().filter(b => opts.includes(b.key) || (air ? aaW(b.def) : b.def.weapons.some(w => !w.airOnly)));
    const need = Math.max(val * TEST_K * esc, air ? 0 : 2 * BUILDINGS[opts[0]].cost);
    const pick = () => { let best = null, bv = 0; for (const k of opts) if (cs[k] > bv) { bv = cs[k]; best = k; } return best; }; // the counter: most removed per Material
    while (acts > 0) {
      const list2 = ours();
      let have = 0; for (const b of list2) have += testPow(b) * fit(b);
      if (have >= need) break;
      const k = pick(), spot = testSpot(s, pl, k, cols);
      if (spot) { if (!testBuild(s, pl, k, spot)) break; acts--; continue; }
      // no front spot left: sell the worst fit for the best one, else a level on the best fit, else the back of the base
      const worst = list2.filter(b => !b.immortal).sort((a, b) => fit(a) - fit(b) || a.level - b.level)[0];
      if (worst && fit(worst) < 0.45 && worst.key !== k) { const i = { x: worst.x, y: worst.y }; T.ids = T.ids.filter(x => x !== worst.id); sell(s, pl, worst); if (testBuild(s, pl, k, i)) acts--; else break; continue; }
      const lv = list2.filter(b => b.level < MAX_LEVEL).sort((a, b) => fit(b) - fit(a) || a.level - b.level)[0];
      if (lv && fit(lv) >= 0.45) { if (upgrade(s, pl, lv, true)) break; acts--; continue; }
      const back = testSpot(s, pl, k, TEST_BACK);
      if (!back || !testBuild(s, pl, k, back)) break;
      acts--;
    }
  }
  // the sea (the Coast map): the Age's sea defense on the shore against the ships that come for the shore, the middle
  // ones first, then levels
  const seaK = HAS_SEA && F.seaV > 0 && ofAge(d => d.sea && d.cat === 'defense' && d.weapons)[0];
  if (seaK) {
    const sd = () => s.buildings.filter(b => b.alive && b.pl === pl && b.def.sea && b.def.cat === 'defense');
    const need = F.seaV * TEST_K * esc;
    while (acts > 0) {
      const list = sd();
      let have = 0; for (const b of list) have += testPow(b);
      if (have >= need) break;
      if (list.length < SEAS) { if (!testBuild(s, pl, seaK)) break; acts--; continue; }
      const lv = list.filter(b => b.level < MAX_LEVEL).sort((a, b) => a.level - b.level || a.id - b.id)[0];
      if (!lv || upgrade(s, pl, lv, true)) break;
      acts--;
    }
  }
  // walls and works keep pace with the guns: as many levels as its best defense has
  const lvl = defs().reduce((m, b) => Math.max(m, b.level), 1);
  for (const b of s.buildings) if (acts > 0 && b.alive && b.pl === pl && (b.wall || b.def.line || b.def.family === 'bastion') && !b.mid && b.level < lvl) { while (b.level < lvl && !upgrade(s, pl, b, true)); acts--; }
}
// The middle wall: one segment of the Age's wall on every lane row, across the middle of the map, while the player has it up.
// On the Coast map it runs on across the sea (GEP 2026-12-20: "the test room should be on the coast map"): segments every 48
// across the water (seaMid). Ships and submarines stop short of it and attack it; what can hit a ship can hit them (damage),
// and land units take no notice of them (not .wall).
function testMidWall(s, pl) {
  const P = s.players[pl], have = s.buildings.filter(b => b.alive && b.mid);
  if (!s.test.wall) {
    if (have.length) { for (const b of have) { b.alive = false; b.sold = true; } s.buildings = s.buildings.filter(b => b.alive); recalc(s, pl); }
    return;
  }
  const key = Object.keys(BUILDINGS).find(k => { const d = BUILDINGS[k]; return d.cat === 'wall' && !d.line && d.age === P.age && raceOk(P, d); });
  if (!key) return;
  const spots = [];
  for (let r = 0; r < WALLS; r++) spots.push({ k: r, y: WALL_Y0 + WALL_HY + r * 2 * WALL_HY });
  const sea = s.map && s.map.kind === 'coast' && s.map.sea;
  if (sea && TR) {
    let lo = Math.max(TOP, sea.y - TR.seaHW(sea, W / 2));
    while (lo < H - 60 && s.map.type[TR.cellOf(s.map, W / 2, lo)] !== TR.SEA) lo += 4; // past the shallows at the shore
    lo += 10;
    const hi = H - 14, n = Math.max(1, Math.round((hi - lo) / (2 * WALL_HY)) + 1);
    for (let k = 0; k < n; k++) spots.push({ k: 100 + k, y: n > 1 ? lo + (hi - lo) * k / (n - 1) : (lo + hi) / 2, sea: true });
  }
  for (const p of spots) {
    if (have.some(b => b.midK === p.k)) continue;
    const b = mkStructure(s, pl, key, null, P.age);
    Object.assign(b, { midK: p.k, x: W / 2, y: p.y, immortal: true, mid: true });
    if (p.sea) Object.assign(b, { seaMid: true, wall: false });
    s.buildings.push(b);
  }
}
// Every step while the middle wall is up: the player's ships and submarines stop short of its sea stretch (they find it in their
// reach as they come and fire on it; this only keeps a ram, a swimmer or a hull that has nothing to shoot at from slipping by).
function testSeaBar(s) {
  let bar = null;
  for (const b of s.buildings) if (b.alive && b.seaMid) { bar = b; break; }
  if (!bar) return;
  for (const u of s.units) {
    if (!u.alive || !u.sea || u.fly || u.side === bar.side) continue;
    const dir = u.side === 0 ? 1 : -1, stop = bar.x - dir * (bar.r + u.r + 4);
    if (dir * (u.x - stop) > 0) u.x = stop;
  }
}
// Every step of a test room: the immortal ones heal once nothing has hit them for 3 s, and a soldier of the test room's side
// that is not in its place in a post is taken away (a crew whose post was sold or carried into the next Age would march off).
function testKeep(s, dt) {
  for (const b of s.buildings) if (b.immortal && b.alive && b.hp < b.maxHp && s.t - (b.hitT || -99) > 3) b.hp = Math.min(b.maxHp, b.hp + b.maxHp * 0.25 * dt);
  for (const u of s.units) if (u.alive && u.side === 1 && !(u.crewOf && crewKept(s, u))) { u.alive = false; u.gone = true; }
}
// The player's buttons. testClear: every unit of theirs on the field is gone at once (their posts' crews stay).
function testClear(s, pl) {
  if (!testOn(s)) return 'Only in the test room';
  const side = s.players[pl].side;
  let n = 0;
  for (const u of s.units) if (u.alive && u.side === side && !u.crewOf) { u.alive = false; n++; }
  const hq = hqOf(s, pl);
  if (hq) text(s, hq.x, hq.y - 46, n ? n + (n === 1 ? ' unit' : ' units') + ' cleared' : 'No units to clear', '#9cd2ff', 1.6, 12).own = side;
  return n ? null : 'No units on the field';
}
function testWall(s, on) { if (!testOn(s)) return 'Only in the test room'; s.test.wall = on == null ? !s.test.wall : !!on; testMidWall(s, 1); return null; }
function testAges(s, n) { // every player in Age n, at once
  n = Math.min(MAX_AGE, n | 0);
  for (const P of s.players) { const k = s.texts.length; while (P.age < n) { s.texts.length = k; finishAge(s, P.id); } } // (one "AGE n" over each HQ, not one an Age)
}
function testAge(s, pl, n) {
  if (!testOn(s)) return 'Only in the test room';
  if (!(n >= 1 && n <= MAX_AGE)) return 'No such Age';
  if (n < s.players[pl].age) return 'An earlier Age needs a new test room';
  testAges(s, n);
  return null;
}
function testMat(s, pl, n) { if (!testOn(s)) return 'Only in the test room'; gainAll(s.players[pl], n > 0 ? Math.min(n, 1e6) : 10000); return null; }

// Sandbox helper: drop a structure anywhere (used by tests and the counter sandbox).
function placeBuilding(s, side, key, x, y) { const b = mkStructure(s, side, key, { x, y }, BUILDINGS[key].age); s.buildings.push(b); return b; }

// Fingerprint of this file's source: online, players must all run exactly the same simulation.
const FINGERPRINT = (() => { const src = String(lanefrontSim); let h = 2166136261; for (let i = 0; i < src.length; i++) h = Math.imul(h ^ src.charCodeAt(i), 16777619); return (h >>> 0).toString(36) + (TR && TR.FINGERPRINT ? '.' + TR.FINGERPRINT : '') + (RC ? '.' + RC.FINGERPRINT : ''); })(); // the terrain rules and the races are part of the simulation

const api = { blankRecord, MID, altOf, explode, PERKS, PERK_KEYS, PERK_TAGS, PERKS_PER_AGE, PERK_AGE_K, buyPerk, canBuyPerk, perkPrice, perkSlots, perksBought, perksTotal, grantPerk, perkSum, OVERTIME, siegeMult, placeBuilding, WALL0, WALLS, COLS, ROWS, W, H, TOP, BOT, ALT, MAX_UNITS, UNIT_CAPS, unitCap, armyOf, MAX_SLOTS, MAX_AGE, MAX_LEVEL, AGE_TIME, AGES, AGE_K, MATRIX, CLS, TYPES, UNITS, BUILDINGS, STRUCT, SUPPORT,
  icbmPos, VEIL_H, veilTop, // the view draws the missile's arc and the Aegis veil's dome from these, so a burst on the dome sits on it
  coverR, coverKind, coverSpot, // the rings missile defense, the Aegis veil and counter-artillery guard: the panel and the view show them
  createGame, step, build, canBuild, muster, musterCost, callCommander, canCommand, commanderOf, commanderCost, HQ_OFFER,
  // the HQ's unit shop and hero upgrades (GEP 2026-12-21)
  aaOf, shopKey, heroOf, heroOffer, heroTime, heroTraining, cancelHero, HERO_KINDS, HERO_NAME, HERO_TIME, HERO_UPS, HERO_UP_KEYS, HERO_RANK_K, heroRanks, heroRankAge, heroUpPrice, canHeroUp, buyHeroUp, heroFx,
  MAX_INCOME, incomeCount, MAX_STRIKE, strikeCount, squadOf, supportFx, SPAWN_LV, sell, ageUp, ageUpCost, AGE_COST, refit, refitCost, refitKey, refitMany, upgrade, upgradeCost, upgradeText, upgradeGroup, groupUpgradeCost, levelCap, SUP_LV_AGE, specialize, specCost, specName, specsOf, famPicks, docCap, docsNew, docRoom, sellValue, modsFor, attOf, rangeOf,
  upTime, refitTime, upLeft, spyPeriod, abmStats, ramStats, satTime, defRangeK, DEF_LV_RANGE, ARTY_RANGE_K, BLD_R, // upgrade times (GEP 2026-12-21), and what the activity bars over buildings read
  spawnUnit, buildTime, damage, hitChance, recalc, counterScore, visible, sightOf, setStrikeAim, aimOf, aimZone, strikeCycle, Terrain: TR,
  // online play: teams, wallets, restore after a snapshot, deterministic math, the AI turn
  asCmd, peek, purseOf, gainAll, mapFor, teamSeats, restoreRand, aiThink, aiHandBack, HQ_GUN, AGE_AT, FINGERPRINT, hyp, dsin, dcos, datan2, ipow,
  // loadouts: per spawner, as is or one of two paid kits
  KITS, kitOf, kitsOf, setKit, setShells,
  // specialists: healers, banner bearers and battle mages
  specOf, specLines, keptOf, keepMax, rofOf, LIVING };
// maps: the battlefield's size is per match (useMap), so these are read live, not copied at load
for (const [k, f] of Object.entries({ W: () => W, H: () => H, TOP: () => TOP, BOT: () => BOT, MID: () => MID, BASE_DY: () => BASE_DY, BASES: () => BASES, HAS_SEA: () => HAS_SEA,
  LAND_X: () => LAND_X, HQ_X: () => HQ_X, BASE_W: () => BASE_W, GRID_X0: () => GRID_X0, BUILD_X: () => BUILD_X, FRONT_X: () => FRONT_X, HOME_FROM: () => FRONT_X })) Object.defineProperty(api, k, { get: f, enumerable: true });
Object.assign(api, { useMap, MAPS, LANE_H, LANE_MID, bankOf, plOf, hqOf, sideHQ, teamOf, goalHQ, watchOf, homeMid });
Object.assign(api, { SEAS, NAVAL_UNITS, NAVAL_BUILDINGS, COAST_H, setWing, wingsOf, wingSize, wingUnit, WING_R, SHIP_ACC, seaLine }); // the sea (GEP 2026-12-19)
// building land (GEP 2026-12-21: no build tiles): where a player may build, footprints, the AI's spots
Object.assign(api, { BACK, FRONT, BACK_SEA, BASE_R, wallKind, WALL_HY, FOOT, CELL_W, CELL_H, footKind, footHalf, footRect, cellsOf, landBand, spotErr, autoSpot, nearSpot, lockSpot, snapLock, lockCells, quayY, quayX, quayFace, quaySpots, roomFor, buildRule, gridPos, NO_ROOM, groundOf, shoreY, shoreX });
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Sim = api;
Object.assign(api, { plasmaPos, strikeTarget }); // the Vesper plasma cannon: the view flies its bolts along the sim's own arc and lays the gun on the coming target
Object.assign(api, { canHit, lineBlock, eyeOf, bodyOf, arcOf, needsLine, LOS_GIVEUP, NOSHOT_T }); // line of sight
Object.assign(api, { shellLob, LOB_DEG, projSpeed }); // how artillery shells are drawn (view only)
Object.assign(api, { shellOf, ramRules, RAM_TRY, RAM_MAX, RAM_NEAR, RAM_BURST }); // counter-artillery
Object.assign(api, { aiParts: { aiMine, aiPickSpawner, aiPickDef, aiSaving, prodOf, unitCap } }); // for agents.js
Object.assign(api, { aiOffersFor }); // Expert's auction, for tools/expert-check.js
Object.assign(api, { testClear, testWall, testMat, testAge, testOn, TEST_MAT }); // the test room's buttons
Object.assign(api, { famHeld, MAX_MINES }); // one of each support building (GEP 2026-12-21); the mine limit, for the build bar counts
Object.assign(api, { homeEdge, homeTick, HOME_FRAC, rofOf }); // Fighting for their home: each side's home quarter (views, tests)
Object.assign(api, { raidCycle, veilGunK, strikeMod }); // the defense school's strike and shield doctrines (GEP 2026-12-21)
Object.assign(api, { NAVY_B, spawnRate, fleetK, sonarK, boatOf }); // the ships' support building (GEP 2026-12-21)
Object.assign(api, { WAR_B, DOCTRINES, DOCTRINE_KEYS, WAR_COST, WAR_LV, WAR_FOCUS, warBld, warOffer, adoptWar, warK, warDepth, warText, warGroup, warTick, aiWar }); // war doctrines (GEP 2026-12-23)
Object.assign(api, { RACES, RACE_KEYS, raceOf, raceOk, offered, offerOf, priceOf, incomeCap, livingOf, groveK, REGEN_CAP, SHOT_IGNORE }); // the four races
})(typeof window !== 'undefined' ? window : globalThis);
// the Temple line's exports join the module here, below its body (see LanefrontFaith in the faith section)
(function (root) { const S = typeof module !== 'undefined' && module.exports && module.exports.createGame ? module.exports : root.Sim, F = root.LanefrontFaith; if (S && F) { Object.assign(S, F); delete root.LanefrontFaith; } })(typeof window !== 'undefined' ? window : globalThis);
// the Impossible opponents join the module (agents.js; in the browser its own script does this)
if (typeof module !== 'undefined' && module.exports && module.exports.createGame) module.exports.agents = require('./agents.js')(module.exports);
