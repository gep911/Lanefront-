// Lanefront "next" renderer: where each weapon's shot leaves a unit (GEP 2026-12-24: "make sure that different attacks come from
// different weapons ... the muzzle and attack should start from the weapon"). A defense building's guns: gunlay.js.
//
// The sim says which of its weapons a unit fires (the 'fire' event's wi). The view has that weapon's muzzle on the model here, and
// the flash, the tracer, the beam and the shell in flight start from it, wherever the model, its turret or its arms stand in that
// picture. Three kinds of model, each with a table below; a list has one entry per weapon of the unit, in the sim's order:
//   null                      no muzzle of its own (a blade, a bomb bay): the shot starts as it always did
//   [[x, y, z], ...]          the muzzles, which take turns
//   [x, y, z, way]            a gun port that faces `way` degrees off the bow (90: its right side): the ports that face the target fire
// MACH   war machines and aircraft, by model key, in model units (+x ahead, +y up, +z its right): the machine packs' own scale. A
//        point on a turret turns with it. A model baked with its muzzles brings them in its pack (`muz`, the same list): they win
//        (Humanity's Age 5, sculpted by hand: tools/next-machines/recipes.py has theirs).
// SHIP   by unit key, then race: hundredths of the hull's length, bow at +50, the waterline at 0. A model that brings its own (`muz` in
//        its pack, in the model's metres) goes by those
// SKIN   soldiers, riders, giants and beasts: metres, the same axes, measured in the pose the shot is fired in (a beast that carries
//        its guns under its own key, mnt_...: as it stands). The point then moves with the bones it sits on. Whoever is not in the
//        table fires from the front end of what he holds (tipOf).
// No three.js in here. Check and pictures of every weapon in the game: tools/browser-tests/muzzles.js.

const TAU = Math.PI * 2, RAD = Math.PI / 180;
export const wrap = a => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };

const MACH = {
  fieldgun: [[[8.5, 6.6, 0]], [[8.5, 6.6, 0]]], airship: [[[-7, -7, 0]]], skiff: [[[7.8, 2.9, 0]]], skygun: [[[11.4, 21.9, 0.1]]], mortar: [[[2.5, 5.1, 0]]],
  tank: [[[12.6, 10.7, 0]], [[3, 10.4, 1.7]]], fighter: [[[5.4, -1.9, 5], [5.3, -1.9, -4.2]]], bomber: [[[1.5, -3.2, 0]]], stratbomber: [[[1, -4.6, 0]]],
  flaktrack: [[[7.8, 18.2, 0.9], [7.9, 18.2, -1]]], mlrs: [[[14.8, 25.2, -0.6]]], mbt: [[[15.4, 10.1, 0]], [[5.2, 9.8, 1.6]]],
  jet: [[[0, -0.8, 5.2], [-0.1, -0.9, -5.3]]], strikejet: [[[0, -2.2, 0]]], heli: [[[8.5, -3.1, 5.1], [4.3, -4.3, -6]], [[13.2, -5.3, -2.7]]],
  adtrack: [[[1, 9.6, 3.8], [0.4, 9.6, -3.8]], [[8.7, 10.4, 1.2], [8.6, 10.3, -1.1]]],
  ironclad: [[[-4.4, 7.2, 5.6, 90], [-4.4, 7.2, -5.6, -90], [0.2, 7.2, 5.6, 90], [0.2, 7.2, -5.6, -90], [4.6, 7.2, 5.6, 90], [4.6, 7.2, -5.6, -90], [11.6, 7.6, 3.2, 0], [11.6, 7.6, -3.2, 0]], [[8.8, 15.5, 2.2]]],
  fieldmarshal: [[[1.3, 7.7, -0.2]]], landbreaker: [[[14.9, 9.3, 0]], [[11.8, 6.2, 2.6], [11.8, 6.2, -2.6]]], cmdtrack: [[[1.9, 10.9, 0]]],
  goliath: [[[17.1, 19.2, 0]], [[-2.3, 19.7, 5.9], [-2.3, 19.6, -6.1]], [[-4.1, 22.7, 2.6], [-4.1, 22.6, -2.6]]],
  elf_strider: [[[16.3, 26.4, 0.1]], null], dwf_deepforge: [[[14.1, 22.3, 0.1]], null], orc_bombardboar: [[[9.2, 8.7, 0]], [[9.2, 8.7, 0]]],
  elf_ballista: [[[8.3, 6.7, 0]], [[8.3, 6.7, 0]]], elf_swanship: [[[3, -8.4, 0]]], elf_glider: [[[9.9, -0.9, 0]]],
  dwf_greatbombard: [[[9.3, 7.9, 0]], [[9.3, 7.9, 0]]],
  dwf_volleygun: [[[8.8, 8.8, -2.5], [8.8, 8.8, -1.7], [8.8, 8.8, -0.8], [8.8, 8.8, 0], [8.8, 8.8, 0.8], [8.8, 8.8, 1.7], [8.8, 8.8, 2.5]]],
  dwf_powdermortar: [[[6.4, 13.3, 0.1]]], dwf_bombbarge: [[[1, -8.6, 0]]], dwf_thunderkite: [[[9.8, -1.6, 1.2], [9.6, -1.8, -1.4]]],
  dwf_borefort: [[[-4.6, 7.5, 6.2, 90], [-4.6, 7.5, -6.2, -90], [0, 7.5, 6.2, 90], [0, 7.5, -6.2, -90], [4.6, 7.5, 6.2, 90], [4.6, 7.5, -6.2, -90], [11.6, 7.6, 3.2, 0], [11.6, 7.6, -3.2, 0]], [[8.1, 16.9, 1.7], [8.1, 16.9, -1.6]]],
  orc_lobber: [[[2.6, 5.3, -0.6]]], orc_ironchief: [[[5.3, 8.9, 0]]], elf_starlobber: [[[2, 5.2, 0]]], elf_skimmer: [[[7, 8.7, 0]], [[5, 9.9, 0.5]]],
  elf_swift: [[[3.1, -2.8, 3.8], [3.1, -2.9, -3.7]]], elf_hawkdiver: [[[2.5, -6, 0]]], elf_aetherregent: [[[3.4, 9, 0]]], dwf_atgun: [[[4.2, 4.1, 0]]],
  dwf_trenchmortar: [[[2.6, 4.7, 0.1]]], dwf_siegehowitzer: [[[5.7, 7.4, 0]]], dwf_crawler: [[[10.3, 13.6, 0]], [[4, 14.6, 2]]], dwf_kite: [[[6.4, -2.7, 0]]],
  dwf_zeppelin: [[[-1, -5.6, 0]]], dwf_holdmarshal: [[[4.6, 9, 0.2]]],
  dwf_railfort: [[[17.1, 13.7, 0]], [[-4.8, 8.1, 6.4, 90], [-4.8, 8.1, -6.4, -90], [0, 8.1, 6.4, 90], [0, 8.1, -6.4, -90], [4.6, 8.1, 6.4, 90], [4.6, 8.1, -6.4, -90], [11.8, 8.4, 2.4, 0], [11.8, 8.4, -2.4, 0]]],
  orc_rocketkite: [[[8.7, -2.9, 5.9], [8.6, -3.1, -5.9]]], orc_steelwarlord: [[[5.9, 10.7, 0]]], elf_sunmirror: [[[-2.4, 15, 0]]],
  elf_lumenskimmer: [[[6.7, 16.2, 0]], [[1.4, 13.2, 0]]], elf_aetherswift: [[[6.8, -0.5, 3.8], [6.6, -0.3, -3.8]]], elf_kestrel: [[[2, -6, 0]]],
  elf_dragonfly: [[[9.1, -0.7, 1.9], [9.2, -1.3, -2.2]], [[9.1, -1.8, 0]]], elf_lumenregent: [[[9.8, 4.1, 0.1]]],
  dwf_rocketbattery: [[[6.2, 21, 1.4], [6.3, 20.9, -1.4]]], dwf_railhowitzer: [[[11.3, 22, 1.2], [11.3, 22.1, -1.2]]],
  dwf_boretank: [[[9.4, 15.7, 0]], [[0.3, 14.4, 3.2]]], dwf_ironhawk: [[[7.6, -3.7, 9.1], [7.6, -3.7, -9.1]]],
  dwf_rotor: [[[14, -0.1, 0]], [[12, -2.5, 3.5], [12.1, -2.3, -3.5]]], dwf_cmdcrawler: [[[4.3, 11.2, 0]]],
  dwf_mountaincrawler: [[[17.3, 14.5, 0]], [[1.3, 14.7, 7.2], [-0.1, 15.1, -7.2]], [[-1.3, 20.7, 2.3], [-1.3, 20.7, -2.3]]], orc_bombard: [[[13.4, 27.6, -0.3]]],
  orc_emberkite: [[[8.8, -0.1, 1.1], [8.9, -0.1, -1]]], elf_starcaller: [[[-2, 20.6, 0]]], elf_starskimmer: [[[5.2, 13.8, 0]], [[14.3, 8.3, -0.1]]],
  elf_starswift: [[[9.4, -0.7, 0.1]]], elf_comet: [[[3, -4.8, 0]]], elf_starmoth: [[[11.5, -1.3, 2.3], [11.8, -1.2, -2.2]], [[11.5, -2.5, 0]]],
  dwf_coremortar: [[[9.6, 22.6, 0]]], dwf_massdriver: [[[10.2, 22, 1.9], [10.2, 21.9, -1.8], [10.7, 19.2, 1.8], [10.7, 19.1, -1.8]]],
  dwf_landship: [[[12, 14.6, 0]], [[-4.6, 7.9, 6.4, 90], [-4.6, 7.9, -6.4, -90], [0, 7.9, 6.4, 90], [0, 7.9, -6.4, -90], [4.2, 7.9, 6.4, 90], [4.2, 7.9, -6.4, -90], [11.4, 7.6, 0, 0]]],
  dwf_runehawk: [[[4.9, 1.2, 8.4], [4.9, 1.2, -8.4]]], dwf_runebarge: [[[6, 1.6, 7.5], [6.6, 1.8, -6.4]], [[9.5, -5.3, 0]]], orc_harpoon: [[[12.5, 23.3, -0.2]]],
  elf_skybow: [[[1.4, 13.6, 0]]], dwf_buster: [[[10.7, 17.8, 0.1]]], orc_scrapflak: [[[2.1, 21, -0.2]]], elf_aetherbow: [[[8.1, 10.2, 0]]],
  dwf_steamflak: [[[9.2, 15.7, -2.8], [11, 17.4, 0], [9.3, 15.6, 2.8]]],
  orc_rocketflak: [[[-2.2, 14, 2.5], [-2.1, 13.9, -2.5], [-1.9, 11.6, 2.6], [-2, 11.6, -2.5]], [[6.4, 11.7, 2.1], [6.3, 11.6, -2.2]]],
  elf_skylance: [[[7.7, 18.2, 0]], [[11.3, 2.5, 0]]], dwf_deepflak: [[[5.4, 10.6, 0]], [[2.6, 17.1, 1.3], [2.4, 17.2, -1.3]]],
  orc_emberflak: [[[7.5, 21.3, 3.4], [7.4, 21.2, -3.6]], [[-9, 19.4, 3.6], [-9, 19.4, -3.6]]],
  elf_sentinel: [[[-5.6, 21.2, 2], [5.6, 21.2, -2], [-2, 21.2, -5.8], [2, 21.2, 5.8]], [[0, 20.2, 0]]],
  dwf_coreflak: [[[4.2, 19, 2.1], [1.8, 18.7, -4.1]], [[7, 12.7, 0.3]]]
};
const SHIP = {
  galley: { hum: [[[38, 19, 0]]], orc: [[[30, 20, 0]]], elf: [[[-40, 35, 0]]], dwf: [[[15, 31, 0]]] },
  catbarge: { hum: [[[-5, 27, 0]]], orc: [[[-9, 38, 0]]], elf: [[[-14, 23, 0]]], dwf: [[[-8, 37, 0]]] },
  cog: { hum: [[[28, 27, 10], [28, 27, -10]]], orc: [[[24, 22, 8], [24, 22, -8]]], elf: [[[27, 31, 0]]], dwf: [[[47, 24, 0]]] },
  divingboat: { all: [[[48, -4, 0]]] },
  patrolsub: { all: [[[48, -4, 0]]] },
  huntersub: { all: [[[48, -4, 0]]] },
  leviathan: { all: [[[48, -4, 0]]] },
  frigate: { hum: [[[-20, 8, 13, 90], [-20, 8, -13, -90], [-9, 8, 13, 90], [-9, 8, -13, -90], [3, 8, 13, 90], [3, 8, -13, -90], [11, 8, 13, 90], [11, 8, -13, -90], [20, 8, 13, 90], [20, 8, -13, -90]], [[30, 16, 7, 90], [30, 16, -7, -90], [-38, 20, 8, 90], [-38, 20, -8, -90]]], orc: [[[-20, 10, 14, 90], [-20, 10, -14, -90], [-6, 10, 14, 90], [-6, 10, -14, -90], [8, 10, 14, 90], [8, 10, -14, -90], [20, 10, 14, 90], [20, 10, -14, -90]], [[28, 16, 10, 90], [28, 16, -10, -90], [-38, 20, 11, 90], [-38, 20, -11, -90]]], elf: [[[-11, 9, 16, 90], [-11, 9, -16, -90], [-5, 9, 16, 90], [-5, 9, -16, -90], [2, 9, 16, 90], [2, 9, -16, -90], [10, 9, 16, 90], [10, 9, -16, -90], [18, 9, 16, 90], [18, 9, -16, -90], [24, 9, 16, 90], [24, 9, -16, -90]], [[30, 13, 8, 90], [30, 13, -8, -90], [-38, 18, 6, 90], [-38, 18, -6, -90]]], dwf: [[[-14, 6, 18, 90], [-14, 6, -18, -90], [-6, 6, 18, 90], [-6, 6, -18, -90], [3, 6, 18, 90], [3, 6, -18, -90], [11, 6, 18, 90], [11, 6, -18, -90]], [[27, 17, 11, 90], [27, 17, -11, -90], [-40, 20, 12, 90], [-40, 20, -12, -90]]] },
  bombketch: { hum: [[[38, 28, 8], [38, 28, -8]]], orc: [[[22, 26, 6], [22, 26, -6]]], elf: [[[29, 22, 9], [29, 22, -9]]], dwf: [[[31, 22, 3], [31, 22, -3]]] },
  sloop: { hum: [[[25, 17, 3], [25, 17, -3]], [[-38, 22, 0]]], orc: [[[28, 17, 6], [28, 17, -6]], [[-35, 18, 0]]], elf: [[[22, 17, 0]], [[-36, 22, 0]]], dwf: [[[46, 22, 0]], [[-27, 32, 7], [-27, 32, -7]]] },
  destroyer: { hum: [[[27, 14, 0, 0], [-33, 14, 0, 180]], [[8, 17, 4, 90], [8, 17, -4, -90]]], orc: [[[12, 38, 8], [12, 38, -8]], [[-24, 26, 8], [-24, 26, -8]]], elf: [[[5, 21, 10], [5, 21, -10]], [[-3, 36, 0]]], dwf: [[[13, 37, -4], [13, 37, 6]], [[33, 20, 0]]] },
  battleship: { hum: [[[36, 12, 0, 0], [-40, 11, 0, 180]], [[-12, 12, 7, 90], [-12, 12, -7, -90], [2, 12, 7, 90], [2, 12, -7, -90], [10, 12, 7, 90], [10, 12, -7, -90]]], orc: [[[17, 49, 6], [17, 49, -6]], [[-20, 15, 18, 90], [-20, 15, -18, -90], [0, 15, 18, 90], [0, 15, -18, -90], [14, 15, 18, 90], [14, 15, -18, -90]]], elf: [[[19, 22, 3], [19, 22, -3]], [[-14, 9, 17, 90], [-14, 9, -17, -90], [5, 9, 17, 90], [5, 9, -17, -90], [12, 9, 17, 90], [12, 9, -17, -90], [22, 9, 17, 90], [22, 9, -17, -90]]], dwf: [[[20, 37, 6], [20, 37, -6]], [[-29, 31, 9, 90], [-29, 31, -9, -90], [8, 25, 12, 90], [8, 25, -12, -90]]] },
  corvette: { hum: [[[32, 13, 0, 0], [-38, 11, 0, 180]], [[39, 12, 0]], [[-8, 20, 0]]], orc: [[[32, 30, 0]], [[-36, 24, 0]], [[-2, 34, 0]]], elf: [[[-1, 42, 0]], [[4, 12, 22, 90], [4, 12, -22, -90]], [[-20, 22, 0]]], dwf: [[[-18, 22, 0]], [[20, 31, 4], [20, 31, -4]], [[34, 22, 4], [34, 22, -4]]] },
  missilefrigate: { hum: [[[-20, 13, 0]], [[-38, 13, 0]], [[33, 14, 0]]], orc: [[[11, 22, 0]], [[-5, 33, 0]], [[18, 16, 0]]], elf: [[[9, 30, 0]], [[20, 18, 0]], [[2, 20, 4], [2, 20, -4]]], dwf: [[[12, 17, 9], [12, 17, -9]], [[31, 17, 0]], [[19, 20, 0]]] },
  arsenalship: { hum: [[[32, 13, -6], [32, 13, 0], [32, 13, 6]], [[22, 17, 0]]], orc: [[[11, 30, -8], [11, 30, 0], [11, 30, 8]], [[-10, 34, 5], [-10, 34, -5]]], elf: [[[19, 30.5, 4], [19, 30.5, -4]], [[12, 21, 7], [12, 21, -7]]], dwf: [[[13, 27, 10], [13, 27, -10]], [[-3, 37, 9], [-3, 37, -9]]] },
  cmdcruiser: { hum: [[[36, 12, -1]], [[-33, 14, 0]], [[11, 19, 0]]], orc: [[[20, 23, 8.5], [20, 23, -8.5]], [[-33, 18, 0]], [[-3, 37, 0]]], elf: [[[8, 14.5, 11], [8, 14.5, -11]], [[-28, 10, 0], [-35, 10, 5]], [[-8, 23, 0]]], dwf: [[[9, 15, 15], [9, 15, -15]], [[-8, 33, 0]], [[30, 18, 0]]] },
  psalterfrigate: { hum: [[[37, 16, 0]], [[-21, 37, 0], [10, 38, 0]]], orc: [[[22, 21, -5], [18, 21, 4]], [[-5, 33, 0], [-20, 32, 0]]], elf: [[[50, 12, -2], [36, 17, 0]], [[-10, 38, 0]]], dwf: [[[27, 28.5, 10], [27, 28.5, -10]], [[-8, 45, 0], [-26, 46, 0]]] },
  monitor: { hum: [[[36, 19, 4], [36, 19, -4]], [[-7, 20, 8, 90], [-7, 20, -8, -90]]], orc: [[[19, 31, -6], [19, 31, 0], [19, 31, 6]], [[-25, 34, 7, 90], [-25, 34, -7, -90], [-18, 34, 0, 0]]], elf: [[[24, 16, 6], [24, 16, -6]], [[-5, 37, 0]]], dwf: [[[23, 47, 3], [23, 47, -3]], [[-18, 66, 0]]] },
  sanctumbarque: { hum: [[[0, 20, 10, 90], [0, 20, -10, -90], [7, 20, 10, 90], [7, 20, -10, -90], [14, 20, 10, 90], [14, 20, -10, -90]], [[0, 0, 14, 90], [0, 0, -14, -90]]], orc: [[[-10, 14, 18, 90], [-10, 14, -18, -90], [5, 14, 18, 90], [5, 14, -18, -90], [20, 14, 18, 90], [20, 14, -18, -90]], [[0, 0, 20, 90], [0, 0, -20, -90]]], elf: [[[10, 20, 11], [10, 20, -11]], [[0, 0, 20, 90], [0, 0, -20, -90]]], dwf: [[[-9, 17, 12, 90], [-9, 17, -12, -90], [5, 17, 12, 90], [5, 17, -12, -90], [18, 17, 12, 90], [18, 17, -12, -90]], [[0, 0, 17, 90], [0, 0, -17, -90]]] },
  fleetcarrier: { hum: [[[-28, 10, 11, 90], [-28, 10, -11, -90], [-10, 10, 11, 90], [-10, 10, -11, -90], [27, 10, 11, 90], [27, 10, -11, -90]]], orc: [[[-22, 13, 14, 90], [-22, 13, -14, -90], [-8, 13, 14, 90], [-8, 13, -14, -90], [16, 13, 14, 90], [16, 13, -14, -90]]], elf: [[[-15, 10, 15, 90], [-15, 10, -15, -90], [20, 10, 15, 90], [20, 10, -15, -90]]], dwf: [[[-24, 14, 11, 90], [-24, 14, -11, -90], [19, 14, 11, 90], [19, 14, -11, -90]]] },
  supercarrier: { hum: [[[-40, 10, -9, -90], [-10, 10, 11, 90]], [[34, 12, -6, -90], [24, 12, 9, 90]]], orc: [[[-17, 13, 17, 90], [-17, 13, -17, -90]], [[-34, 21, 7, 90], [-34, 21, -7, -90]]], elf: [[[-32, 13, 12, 90], [-32, 13, -12, -90]], [[-33, 24, 0]]], dwf: [[[-6, 16, 11, 90], [-6, 16, -11, -90]], [[26, 16, 10, 90], [26, 16, -10, -90]]] },
  basilicacarrier: { hum: [[[-18, 12, 11, 90], [-18, 12, -11, -90], [-10, 12, 11, 90], [-10, 12, -11, -90], [-2, 12, 11, 90], [-2, 12, -11, -90], [6, 12, 11, 90], [6, 12, -11, -90], [14, 12, 11, 90], [14, 12, -11, -90]]], orc: [[[-25, 13, 13, 90], [-25, 13, -13, -90], [-5, 13, 13, 90], [-5, 13, -13, -90], [15, 13, 13, 90], [15, 13, -13, -90]]], elf: [[[-37, 29, 0, 0], [-37, 29, 0, 180], [-15, 11, 17, 90], [-15, 11, -17, -90], [10, 11, 17, 90], [10, 11, -17, -90]]], dwf: [[[-38, 33, 0, 0], [-38, 33, 0, 180], [-15, 14, 17, 90], [-15, 14, -17, -90], [10, 14, 17, 90], [10, 14, -17, -90]]] }
};
const SKIN = {
  orc_howdah: [[[0.85, 3.1, 0, 0], [-0.5, 3, 1.12, 90], [-0.5, 3, -1.12, -90]], null], mnt_mammoth3: [[[0.92, 2.5, 0]], null],
  mnt_siegemammoth: [[[1.36, 3.82, 0]], null], mnt_steelmammoth: [[[1.1, 2.77, 0]], null], mnt_rampager: [[[0.52, 4.42, 0]], [[0.38, 3.28, 1.29], [0.38, 3.28, -1.29]], null],
  mnt_rhino: [[[0.54, 2, 0, 0], [-0.33, 2, 0.86, 90], [-0.33, 2, -0.86, -90]]], mnt_roc: [[[0.3, 0.52, 0.27], [0.3, 0.52, -0.27]], [[0.98, 0.48, 0]]],
  mnt_gorethrone: [[[1, 3.59, 0]], [[-0.68, 3.6, 1.44, 90], [-0.68, 3.6, -1.44, -90]], null], mnt_behemoth5: [[[1.5, 3.51, 0]], null],
  mnt_bloodroc: [[[0.73, 0.34, 0.13], [0.73, 0.34, -0.13]]], mnt_vulture3: [[[0.16, 0.34, 0.13], [0.16, 0.34, -0.13]]], mnt_carrion: [[[0.15, 0.03, 0], [-0.09, 0.03, 0], [-0.33, 0.03, 0]]],
  orc_ironmaw: [[[1.02, 1.47, 0.31]], null], dwf_forgeheart: [[[0.93, 1.54, 0.35]], [[1.24, 1.45, -0.27]]], elf_starwood: [[[0.97, 1.47, -0.15]], [[0.24, 2.19, -0.54], [-0.09, 2.39, -0.15], [-0.53, 2.26, 0.15]]],
  elf_heartwood: [[[1.17, 1.55, -0.33]], null], elf_lumengiant: [[[0.44, 1.78, 0.55]], [[-0.15, 1.87, 0.21], [0.22, 1.84, -0.13]], [[0.47, 1.55, 0.15]]],
  hum_cuirassier: [null, [[-0.22, 0.75, -0.65]]], hum_general: [null, [[-0.22, 0.72, -0.65]]], elf_moonregent: [null, [[-0.22, 0.72, -0.65]]],
  elf_moonelk: [null, [[-0.1, 0.58, -0.48]]], hum_hierarch: [[[0.04, 1.85, 0.35]]], orc_bloodwarlord: [[[0.28, 1.85, 0.3]]], elf_starregent: [[[0.14, 1.95, 0.35]]],
  dwf_forgeking: [[[0.18, 1.55, 0.29]]]
};
// the clip a giant fires a weapon with, by weapon, where it is not his usual one: the arm that holds that gun
const BLOW = {
  orc_ironmaw: ["thrust"], dwf_forgeheart: ["thrust", "cast"], elf_lumengiant: ["jab", "cast", "cast"]
};

// ---------------------------------------------------------------- picking a muzzle
// the n-th shot of a weapon with these muzzles, at a target h radians round from the model's front (the way yaw turns): which one
export function pick(pts, n, h) {
  if (pts.length < 2) return 0;
  if (pts[0].length < 4) return n % pts.length;
  let best = 9; const off = pts.map(p => { const d = Math.max(0, Math.abs(wrap(-(p[3] || 0) * RAD - h)) - (p[4] || 0) * RAD); if (d < best) best = d; return d; }); // (a 5th number: how far to either side that gun turns)
  const l = []; off.forEach((d, i) => { if (d < best + 0.35) l.push(i); });
  return l[n % l.length];
}

// ---------------------------------------------------------------- machines, aircraft and ships: a point on one mesh
// what a point sits on: the part of the vertex nearest to it. pos, rig: the geometry's arrays (machines.js geometry())
export function partAt(p, pos, rig) {
  let best = 1e9, k = 0; for (let i = 0; i < pos.length; i += 3) { const a = pos[i] - p[0], b = pos[i + 1] - p[1], c = pos[i + 2] - p[2], d = a * a + b * b + c * c; if (d < best) { best = d; k = i / 3; } }
  const code = rig[k * 4 + 3], type = Math.round(code % 16), sub = Math.floor(code / 16 + 0.01);
  return { piv: [rig[k * 4], rig[k * 4 + 1], rig[k * 4 + 2]], turns: type === 4 || (type === 5 && sub !== 1), barrel: type === 5, rest: type === 4 ? sub : type === 5 && sub > 1 ? sub - 1 : 0, off: Math.sqrt(best) };
}
// how far a gun turns that rests facing aft (rest 1), to starboard (2) or to port (3) (rig.js restTurn)
const REST = [0, Math.PI, -Math.PI / 2, Math.PI / 2];
export function restTurn(rest, a) {
  if (!rest) return a;
  const w = wrap(a - REST[rest]), arc = rest === 1 ? 2.45 : 1.4, t = Math.min(1, Math.max(0, (Math.abs(w) - arc) / 0.5));
  return w * (1 - t * t * (3 - 2 * t));
}
// the muzzles of a machine's weapon, with the parts they sit on (worked out once a model): null where it has none
export function machMouths(mdl, wi, geo) {
  const l = mdl.muz || (mdl.muz = []); if (l[wi] !== undefined) return l[wi];
  const t = (mdl.d.muz || MACH[mdl.key] || [])[wi]; if (!t || !t.length) return (l[wi] = null);
  const g = geo(), pos = g.attributes.position.array, rig = g.attributes.rig.array;
  return (l[wi] = t.map(p => ({ p, ...partAt(p, pos, rig) })));
}
// a point of a model in the world, moved as the vertex shader moves it (rig.js): the turret's turn about its pivot, then roll, pitch,
// yaw and size. T: { x, y, z, yaw, s, aux, roll, pitch }
export function onModel(p, m, T) {
  let x = p[0], y = p[1], z = p[2];
  if (m && m.turns && T.aux) { const a = x - m.piv[0], b = z - m.piv[2], t = restTurn(m.rest, T.aux), c = Math.cos(t), s = Math.sin(t); x = m.piv[0] + a * c + b * s; z = m.piv[2] + b * c - a * s; }
  if (T.roll) { const c = Math.cos(T.roll), s = Math.sin(T.roll), y0 = y; y = y0 * c - z * s; z = y0 * s + z * c; }
  if (T.pitch) { const c = Math.cos(T.pitch), s = Math.sin(T.pitch), x0 = x; x = x0 * c - y * s; y = x0 * s + y * c; }
  const c = Math.cos(T.yaw), s = Math.sin(T.yaw);
  return [T.x + (x * c + z * s) * T.s, T.y + y * T.s, T.z + (z * c - x * s) * T.s];
}
// a ship's muzzles for weapon wi, in the scale of the hull that is drawn: hull = its pool in the view ({ sm: the model, race, hull:
// the hull's length, src: the geometry }), key = the unit
export function shipMouths(hull, key, wi) {
  const all = hull.muz || (hull.muz = {}), l = all[key] || (all[key] = []); if (l[wi] !== undefined) return l[wi];
  const own = hull.sm.d.muz, t = SHIP[key], q = (own || (t && (t[hull.race] || t.all)) || [])[wi], k = own ? hull.hull / hull.sm.d.size[0] : hull.hull / 100; if (!q || !q.length) return (l[wi] = null);
  const g = hull.src.attributes; return (l[wi] = q.map(p => { const s = [p[0] * k, p[1] * k, p[2] * k, ...p.slice(3)]; return { p: s, ...partAt(s, g.position.array, g.rig.array) }; }));
}

// ---------------------------------------------------------------- soldiers, riders, giants, beasts: a point on a moving body
// the clips are half floats (skins.js: rows of bone matrices, wrapped into columns of `page` rows)
let HALF = null;
function halves() {
  HALF = new Float32Array(65536);
  for (let h = 0; h < 65536; h++) { const e = (h >> 10) & 31, f = h & 1023, s = h & 32768 ? -1 : 1; HALF[h] = e === 0 ? s * f * 2 ** -24 : e === 31 ? 0 : s * (1 + f / 1024) * 2 ** (e - 15); }
  return HALF;
}
function row(pk, r, b) { const page = pk.page || pk.rows, cols = Math.ceil(pk.rows / page), W = pk.nb * 3; return ((r % page) * W * cols + Math.floor(r / page) * W + b * 3) * 4; }
// a bone's matrix in the pose ro ([row, row, blend], animate() in skins.js) on the skeleton `skel`: the clip's bone times the bind's
// inverse, as the shader multiplies them
export function boneAt(pk, skel, b, ro) {
  const H = HALF || halves(), A = pk.anim, I = row(pk, skel, b), p = row(pk, ro[0], b), q = row(pk, ro[1], b), k = ro[2], m = new Float32Array(12);
  for (let r = 0; r < 12; r += 4) {
    const f0 = H[A[p + r]] + (H[A[q + r]] - H[A[p + r]]) * k, f1 = H[A[p + r + 1]] + (H[A[q + r + 1]] - H[A[p + r + 1]]) * k, f2 = H[A[p + r + 2]] + (H[A[q + r + 2]] - H[A[p + r + 2]]) * k, f3 = H[A[p + r + 3]] + (H[A[q + r + 3]] - H[A[p + r + 3]]) * k;
    for (let c = 0; c < 4; c++) m[r + c] = f0 * H[A[I + c]] + f1 * H[A[I + 4 + c]] + f2 * H[A[I + 8 + c]] + (c === 3 ? f3 : 0);
  }
  return m;
}
// where the joint b itself is in the pose ro
function jointAt(pk, b, ro) { const H = HALF || halves(), A = pk.anim, p = row(pk, ro[0], b), q = row(pk, ro[1], b); return [3, 7, 11].map(i => H[A[p + i]] + (H[A[q + i]] - H[A[p + i]]) * ro[2]); }
// vertices `vs` of a soldier's mesh (null: all of them) in the pose ro: x, y, z of each, metres, model space (it faces +z). own: the
// matrices of his own parts, where he has them ({ d: numbers, at: where his begin }: pose.js)
export function posed(mdl, vs, ro, own = null) {
  const pk = mdl.pk, g = mdl.geo.attributes, P = g.position.array, bi = g.bi.array, bw = g.bw.array, sk = g.misc.array, n = vs ? vs.length : g.position.count, out = new Float32Array(n * 3), bones = new Map();
  for (let i = 0; i < n; i++) {
    const v = vs ? vs[i] : i, px = P[v * 3], py = P[v * 3 + 1], pz = P[v * 3 + 2], s = sk[v * 4]; let x = 0, y = 0, z = 0;
    for (let q = v * 4; q < v * 4 + 4; q++) {
      const w = bw[q] / 255; if (!w) continue;
      const b = bi[q] & 255, id = s * 256 + b; let m = bones.get(id); if (!m) bones.set(id, m = boneAt(pk, s, b, ro)); // (its high byte: the part, parts.js)
      x += w * (m[0] * px + m[1] * py + m[2] * pz + m[3]); y += w * (m[4] * px + m[5] * py + m[6] * pz + m[7]); z += w * (m[8] * px + m[9] * py + m[10] * pz + m[11]);
    }
    const lean = g.lean ? g.lean.array[v] * 0.5 : 0; // (the race's hunch, as the shader bends it)
    if (lean) { const h = Math.max(0, Math.min(1, (y - 0.8) / 0.45)), dd = ((h * h * h - h * h * h * h * 0.5) * 0.45 + Math.max(y - 1.25, 0)) * lean; y -= 0.3 * dd; z += dd; }
    if (own) { // (and his own parts move it on)
      const d = own.d; let X = 0, Y = 0, Z = 0, sum = 0;
      for (let q = v * 4; q < v * 4 + 4; q++) { const w = bw[q]; if (!w) continue; const o = (own.at + (bi[q] >> 8) * 3) * 4; sum += w; X += w * (d[o] * x + d[o + 1] * y + d[o + 2] * z + d[o + 3]); Y += w * (d[o + 4] * x + d[o + 5] * y + d[o + 6] * z + d[o + 7]); Z += w * (d[o + 8] * x + d[o + 9] * y + d[o + 10] * z + d[o + 11]); }
      if (sum) { x = X / sum; y = Y / sum; z = Z / sum; }
    }
    out[i * 3] = x; out[i * 3 + 1] = y; out[i * 3 + 2] = z;
  }
  return out;
}
const middle = (mdl, vs, ro, own) => { const p = posed(mdl, vs, ro, own), m = [0, 0, 0]; for (let i = 0; i < p.length; i++) m[i % 3] += p[i] / vs.length; return m; };
// the vertices a soldier's shot leaves from: the front end of him in the pose ro, above the knees (`from` of his height), which with
// a gun at the shoulder, a pistol held out or a hand stretched to cast is the end of that. With a bow, his hand on it
function tipOf(mdl, ro, from) {
  const p = posed(mdl, null, ro); let hi = 0, top = -1e9; const l = [];
  for (let i = 1; i < p.length; i += 3) if (p[i] > hi) hi = p[i];
  for (let i = 0; i < p.length; i += 3) if (p[i + 1] > hi * from && p[i + 2] > top) top = p[i + 2];
  for (let i = 0; i < p.length; i += 3) if (p[i + 1] > hi * from && p[i + 2] > top - 0.05) l.push(i / 3);
  return l;
}
// What he strikes with in a clip: the end of what the hand that strikes holds and the hand's end of it. That is the hand that holds the
// longer thing and moves it further as the blow falls, of two alike the right one; the end of it that is ahead of the hand or out to his
// side, not the butt of a spear behind him. Only what hangs on his arms counts: a crest, a cape or a banner goes as fast in some blows.
// { vs, hs: the vertices of the two, in: how far in from the end a trail reaches (a share of the way), top: how fast the end goes at the
// most, metres a second, from, to: when it is on its way in the blow itself, seconds from the beat (not while he brings it up, nor when he
// takes it back), stab: it goes point first }, or null for a clip that strikes no blow with it (a shot, a spell, a shove with the shield).
// pose(t): the rows of the clip t seconds from its beat
const HANDS = [[33, 34, 54], [9, 10, 30]], HANDS_D = [[19, 20, 20], [15, 16, 16]]; // (bones by number: the forearm, the hand, the last finger; the men's rig, the dwarves' own)
export function bladeOf(mdl, clip, pose) {
  const all = mdl.blades || (mdl.blades = {}); if (/block|bash|shoot|fire/i.test(clip)) all[clip] = null; if (all[clip] !== undefined) return all[clip];
  const g = mdl.geo.attributes, dist = (u, v) => Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]), at = (p, i) => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]];
  const bone = mdl.bone || (mdl.bone = Uint8Array.from({ length: g.position.count }, (_, v) => { let b = 0; for (let k = 1; k < 4; k++) if (g.bw.array[v * 4 + k] > g.bw.array[v * 4 + b]) b = k; return g.bi.array[v * 4 + b] & 255; })); // (what each vertex hangs on)
  const MID = pose(-0.05); let best = null; // (in the middle of the blow: once it has landed a slice may be behind him already)
  for (const [a, h, z] of clip.startsWith('D_') ? HANDS_D : HANDS) {
    const arm = []; for (let v = 0; v < bone.length; v++) if (bone[v] >= a && bone[v] <= z) arm.push(v); if (!arm.length) continue;
    const p = posed(mdl, arm, MID), J = jointAt(mdl.pk, h, MID), l = []; arm.forEach((v, i) => { const x = p[i * 3], z = p[i * 3 + 2]; if (z > J[2] - 0.05 || (z > 0 && Math.hypot(x, z) > Math.hypot(J[0], J[2]) + 0.1)) l.push([dist(at(p, i), J), v]); }); if (!l.length) continue;
    const some = l.sort((x, y) => y[0] - x[0]).slice(0, 24).map(e => e[1]), p0 = posed(mdl, some, MID), p1 = posed(mdl, some, pose(0.03)), go = some.map((v, i) => [dist(at(p0, i), at(p1, i)), v]).sort((x, y) => y[0] - x[0]);
    const how = go[0][0] * l[0][0] * (best ? 0.6 : 1); if (!best || how > best.how) best = { go, arm, p, how };
  }
  if (!best) return (all[clip] = null);
  const vs = best.go.slice(0, 4).map(e => e[1]), DT = 0.01, N = 20, way = []; let L = 0, top = 0, on = 1;
  for (let i = 0, was = middle(mdl, vs, pose(-N * DT)); i < N + 8; i++) { const m = middle(mdl, vs, pose((i + 1 - N) * DT)), d = m.map((x, c) => x - was[c]), l = Math.hypot(...d); way.push([d, l]); L += l; if (l / DT > top) { top = l / DT; on = i; } was = m; } // (way[i]: from i - N hundredths to one later)
  if (L < 0.4) return (all[clip] = null);
  // all of the weapon hangs on the joint that carries its end: the far end of that is where he holds it
  const B = bone[vs[0]], tip = middle(mdl, vs, MID), far = best.arm.map((v, i) => [bone[v] === B ? dist(at(best.p, i), tip) : -1, v]).sort((x, y) => y[0] - x[0]);
  const hs = far.slice(0, 6).filter(e => e[0] >= 0).map(e => e[1]), len = far[0][0], w = { vs, hs, in: Math.min(0.62, len * 0.55) / (len || 1), top, stab: false };
  // the blow: from its fastest just before the beat both ways, until the blade stands still or turns off (it may come round a corner, but
  // once it has hit any sharp turn is the way back)
  const goes = (i, j, cos) => way[i][1] > 0.08 * top * DT && way[j][1] > 0.08 * top * DT && way[i][0].reduce((s, x, c) => s + x * way[j][0][c], 0) > cos * way[i][1] * way[j][1];
  let a = N - 1; for (let i = N - 5; i < N; i++) if (way[i][1] > way[a][1]) a = i; let b = a; while (a > 0 && goes(a - 1, a, 0.1)) a--; while (b < way.length - 1 && goes(b, b + 1, 0.5)) b++; w.from = (a - N) * DT; w.to = (b + 1 - N) * DT;
  on = (on - N) * DT; w.stab = pointFirst(bladeAt(mdl, w, pose(on)), bladeAt(mdl, w, pose(on + DT))) > 0.75; return (all[clip] = w);
}
// how much a blade that was at a and is at b (bladeAt) goes point first: 1 as a stab does, 0 as a slash does, -1 on the way back
export function pointFirst(a, b) { let d = 0, u = 0, v = 0; for (let c = 0; c < 3; c++) { const x = b[0][c] - a[0][c], y = b[0][c] - b[1][c]; d += x * y; u += x * x; v += y * y; } return d / (Math.sqrt(u * v) || 1); }
// that end of it in the pose ro (own: see posed()), and the point as far in as its trail reaches: metres, model space
export function bladeAt(mdl, w, ro, own) { const a = middle(mdl, w.vs, ro, own), b = middle(mdl, w.hs, ro, own); return [a, a.map((x, i) => x + (b[i] - x) * w.in)]; }
// the vertices nearest to a point of the table (given in the game's axes)
function around(mdl, ro, q) {
  const p = posed(mdl, null, ro), l = []; for (let i = 0; i < p.length; i += 3) l.push([(p[i] + q[2]) ** 2 + (p[i + 1] - q[1]) ** 2 + (p[i + 2] - q[0]) ** 2, i / 3]);
  l.sort((a, b) => a[0] - b[0]); return l.slice(0, 6).map(e => e[1]);
}
// the clip a soldier's or a giant's weapon is fired with: a giant with a gun on each arm holds out the arm that fires
export const ownBlow = (mdl, wi) => { const b = BLOW[mdl.key] && BLOW[mdl.key][wi]; return b && mdl.pk.clips[b] ? b : null; };
export const blowOf = (mdl, wi) => { const s = mdl.style; return ownBlow(mdl, wi) || (s.shot && mdl.pk.clips[s.shot] ? s.shot : s.attack); };
// the muzzles of a soldier's weapon: { mdl: the body or the beast it sits on, vs: the vertices it follows, off, p }.
// pose(model, clip): the rows it is measured in (clip null: a beast as it stands)
export function skinMouths(mdl, wi, pose) {
  const l = mdl.muz || (mdl.muz = []); if (l[wi] !== undefined) return l[wi];
  const mo = mdl.mount, tm = mo && SKIN[mo.key] && SKIN[mo.key][wi], t = tm || (SKIN[mdl.key] && SKIN[mdl.key][wi]), on = tm ? mo : mdl, clip = tm ? null : blowOf(mdl, wi), ro = pose(on, clip);
  if (!t) return (l[wi] = [{ mdl, vs: tipOf(mdl, ro, /bow/i.test(clip) ? 0.72 : 0.4), off: [0, 0, 0], p: [] }]);
  return (l[wi] = t.map(p => { const vs = around(on, ro, p), m = middle(on, vs, ro); return { mdl: on, vs, off: [-p[2] - m[0], p[1] - m[1], p[0] - m[2]], p }; }));
}
// where that muzzle is in the pose ro (own: see posed()): metres, model space (it faces +z)
export function skinMouth(m, ro, own) { const p = middle(m.mdl, m.vs, ro, own); return [p[0] + m.off[0], p[1] + m.off[1], p[2] + m.off[2]]; }
// the pipes a body's engines smoke from (a race's own models: vents, [front, up, right, how wide], metres, as it stands), followed the same way
export function ventsOf(mdl, pose) {
  if (mdl.pipes) return mdl.pipes;
  const ro = pose(mdl, null), P = posed(mdl, null, ro);
  return (mdl.pipes = mdl.vents.map(p => {
    const far = i => (P[i] + p[2]) ** 2 + (P[i + 1] - p[1]) ** 2 + (P[i + 2] - p[0]) ** 2; let best = 1e9; for (let i = 0; i < P.length; i += 3) best = Math.min(best, far(i));
    const vs = [], reach = (Math.sqrt(best) + p[3] * 0.5) ** 2; for (let i = 0; i < P.length && vs.length < 8; i += 3) if (far(i) <= reach) vs.push(i / 3);
    const m = middle(mdl, vs, ro); return { mdl, vs, off: [-p[2] - m[0], p[1] - m[1], p[0] - m[2]], r: p[3] };
  }));
}
// and in the world. T: { x, y, z, yaw, s, sy, sw, roll } (view.js drawSkin; skins.js skinMaterial)
export function onSkin(p, T) {
  let x = p[0] * T.sw, y = p[1] * T.sy; const z = p[2] * T.sw;
  if (T.roll) { const c = Math.cos(T.roll), s = Math.sin(T.roll), x0 = x; x = x0 * c - y * s; y = x0 * s + y * c; }
  const a = T.yaw + Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
  return [T.x + (x * c + z * s) * T.s, T.y + y * T.s, T.z + (z * c - x * s) * T.s];
}
