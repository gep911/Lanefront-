// The packs a race has to itself: assets/next/skins-a<age>-<race>.json (its soldiers: a sheet and models that move on the Age pack's
// rig and clips, skins.js) and assets/next/machines-a<age>-<race>.json (its war machines and aircraft, a whole pack, machines.js).
// ships: assets/next/ships-a<age>-<race>.json (its ships, a whole pack, ships.js); blds: true where assets/next/blds-index-<race>.json
// lists its buildings: blds-a<age>-<race>.json (on land, the HQ too), blds-a<age>-<race>-sea.json (on the shore), blds.js.
// What a race's pack holds is drawn from there, everything else from the Age's shared pack, as before. They are fetched only for
// the races in the match. One row a race: the Ages it has a pack for (a pack that is not listed here is never asked for); team: how
// bright its soldiers' owner colour is where their paint is darkest (skins.js; 0.3 if left out); glass: how much of what it wears
// and drives is cut crystal, Age by Age (0 to 1, rig.js glassPaint and glassLight); fire: what glows on its soldiers and machines is
// fire and molten metal (rig.js fireLight).
export const RACE_PACKS = {
  hum: { skins: [1, 2, 3, 4], machines: [2, 3, 4], ships: [1, 2, 3, 4], blds: true },
  elf: { skins: [1, 2, 3, 4, 5], machines: [2, 3, 4, 5], ships: [1, 2, 3, 4, 5], blds: true, team: 0.46, glass: { 4: 0.35, 5: 1 } },
  dwf: { skins: [1, 2, 3, 4, 5], machines: [1, 2, 3, 4, 5], ships: [1, 2, 3, 4, 5], blds: true, fire: true },
  orc: { skins: [1, 2, 3, 4, 5], machines: [2, 3, 4, 5], ships: [1, 2, 3, 4, 5], blds: true }
};
export const raceGlass = (race, age) => (race && RACE_PACKS[race].glass && RACE_PACKS[race].glass[age]) || 0;
export const racePack = (what, age, race) => !!(RACE_PACKS[race] && (RACE_PACKS[race][what] || []).includes(age));
