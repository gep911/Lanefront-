// Lanefront "next" renderer: the things on the map that explosions break and only the view knows (GEP 2026-12-23: "make sure that
// all objects that should be destroyed by explosions are actually destroyed"): barrels, crates, stalls, wells, carts, hay and the
// lands' own yard props, hedgerows, old ruins, and the trees and loose rocks on the mountains. The sim breaks what matters to the
// battle (terrain.js blast: houses, trees, field walls, boulders, ponds); nothing here blocks, hides or slows a unit, so this
// follows the same 'boom' events and never touches the sim.
//
// world.js puts each thing into a pool as before and adds it here with its place, footprint and kind. A blast that reaches the
// footprint takes the thing's strength down (more the closer), scorches it, and breaks it when nothing is left: some lie
// flattened in their own wreckage (a stall, a cart), some go down to a stump (a well), some are gone (hay, barrels); a tree falls;
// a ruin crumbles in steps. Debris stays for the rest of the match, and what was hit by fire burns for a while.
//
// What is broken is kept per map (STATE), so the packs' late arrival, a new graphics level or a restarted view (shim.js) do not
// put it back; a player who joins a running battle has no such memory, and reads it off the sim's craters.
import { Pool, STRIDE } from './rig.js';
import * as THREE from 'three/webgpu';
import { Kit, P, F as KF, rng } from './kit.js';
import { chunk, pebble, turnBy, trianglesOf } from './stone.js';

const clamp = (v, a, b) => v < a ? a : v > b ? b : v, rnd = (a, b) => a + Math.random() * (b - a);
const STATE = new WeakMap(); // the sim's map -> Map(id -> strength left; 0 broken)

// kinds: hp what it takes (a hand grenade ~70, a mortar shell 135, a field howitzer 410, a heavy bomb 900), left: how much of its
// height still stands once broken (0 nothing), deb: the debris that lies there, n pieces of it, cols the bits that fly
const WOOD = ['#6b4a30', '#9a7652', '#b89466', '#4f3522'], STONE = ['#b3a993', '#857b69', '#9a917f', '#d2c8b1'], LEAF = ['#5f8b3b', '#41702f', '#5c4231'], STRAW = ['#c8a659', '#a88a45', '#e0c47c'];
export const KINDS = {
  barrels: { hp: 90, left: 0, deb: 'staves', cols: WOOD, snd: 'wood' },
  crates: { hp: 110, left: 0, deb: 'planks', cols: WOOD, snd: 'wood' },
  straw: { hp: 60, left: 0, deb: 'straw', cols: STRAW, burns: 1.5 },
  sacks: { hp: 70, left: 0, deb: 'straw', cols: STRAW },
  wood: { hp: 130, left: 0.12, deb: 'planks', cols: WOOD, snd: 'wood' },
  cart: { hp: 130, left: 0.1, deb: 'wheels', cols: WOOD, snd: 'wood' },
  stall: { hp: 160, left: 0.13, deb: 'planks', cols: WOOD, n: 2, snd: 'wood' },
  post: { hp: 160, left: 0.14, deb: 'planks', cols: WOOD, snd: 'wood' }, // a totem, a signpost: snapped off
  log: { hp: 200, left: 0, deb: 'planks', cols: WOOD, snd: 'wood' },
  well: { hp: 320, left: 0.26, deb: 'blocks', cols: STONE, n: 2, snd: 'stone' },
  iron: { hp: 200, left: 0.16, deb: 'blocks', cols: ['#4d5157', '#33363b', '#857b69'], snd: 'stone' },
  hedge: { hp: 170, left: 0.13, deb: 'twigs', cols: LEAF, n: 3 },
  ruin: { hp: 1900, steps: [0.55, 0.28, 0.09], deb: 'heap', cols: STONE, n: 3, snd: 'stone' },
  tree: { hp: 320, falls: true, cols: LEAF },
  rock: { hp: 300, left: 0, deb: 'blocks', cols: STONE, bits: true, snd: 'stone' }
};
// the props' models (biomes.js keys without their land) and the low-poly stand-ins (scenery.js propGeometry) -> kind
const KIND_OF = { barrels: 'barrels', crates: 'crates', hay: 'straw', stook: 'straw', beehives: 'straw', sacks: 'sacks', cart: 'cart', handcart: 'cart', haycart: 'cart', barrow: 'cart', sledge: 'wood', table: 'wood', trough: 'wood',
  woodshed: 'stall', stall: 'stall', 'stall-2': 'stall', granary: 'stall', totem: 'post', signpost: 'post', 'log-mossy': 'log', well: 'well', brazier: 'iron', vines: 'hedge', hedge: 'hedge' };
for (const k in KINDS) KINDS[k].name = k;
export const kindOf = key => KINDS[KIND_OF[key.slice(key.indexOf(':') + 1)] || 'wood'];

// how hard a blast hits things: by what it is made of (as the sim's own rules for houses and trees). Bullets, arrows and flak
// bursts in the air break nothing
const TYPE_K = { blast: 1, energy: 1, pen: 0.6 };
export const blastK = e => (TYPE_K[e.type] || 0) * (e.burn ? 1.3 : 1);

// ---------------------------------------------------------------- debris: low heaps about 12 across, 3 of each
const DEBRIS = {
  planks(k) {
    for (let i = 0; i < 9; i++) k.box(k.r(3, 7), 0.45, k.r(0.8, 1.3), k.r(-4, 4), k.r(0, 0.7), k.r(-4, 4), [P.plank, P.plankL, P.timber, P.timberD][i % 4], 0, { ry: k.r(0, 3.1), rz: k.r(-0.16, 0.16), rx: k.r(-0.2, 0.2) });
    for (let i = 0; i < 3; i++) { const a = k.r(0, 6.28), d = k.r(1, 3.5); k.beam([Math.cos(a) * d, 0, Math.sin(a) * d], [Math.cos(a) * (d + k.r(1, 3)), k.r(1.4, 3), Math.sin(a) * (d + k.r(1, 3))], 0.6, P.timber); }
    chips(k, 9, [P.plankL, P.plank, P.timberD]);
  },
  staves(k) { // a burst barrel or two: staves fanned out, hoops, a lid
    for (let b = 0; b < 2; b++) {
      const x = b ? k.r(1.5, 3) : k.r(-3, -1.5), z = k.r(-2, 2);
      for (let i = 0; i < 7; i++) { const a = i / 7 * 6.28 + k.r(-0.3, 0.3), d = k.r(1.6, 3); k.box(3.3, 0.32, 0.85, x + Math.cos(a) * d, k.r(0, 0.4), z + Math.sin(a) * d, i % 3 ? P.plank : P.timber, 0, { ry: -a + k.r(-0.4, 0.4), rz: k.r(-0.05, 0.22) }); }
      k.torus(1.55, 0.13, x + k.r(-1, 1), 0.5, z + k.r(-1, 1), P.iron, 10, 0, { rx: k.r(-0.25, 0.25), rz: k.r(-0.25, 0.25) });
      k.cyl(1.3, 1.3, 0.3, x, 0.15, z, P.plankL, 8, 0, { rz: k.r(-0.2, 0.2) });
    }
    k.torus(1.5, 0.13, k.r(-4, 4), 0.9, k.r(-4, 4), P.ironD, 10, 0, { rx: 0.5, rz: 0.4 });
    chips(k, 8, [P.plankL, P.plank, P.timber]);
  },
  wheels(k) { // a cart's: planks, a wheel lying flat, half of another
    DEBRIS.planks(k);
    const x = k.r(-4, -2), z = k.r(-3, 3); k.torus(2.1, 0.3, x, 0.75, z, P.timberD, 12, 0, { rx: 0.12, rz: 0.16 }); for (let i = 0; i < 3; i++) k.box(4, 0.3, 0.35, x, 0.6, z, P.timber, 0, { ry: i * 1.05, rz: 0.1 });
    k.beam([3, 0, k.r(-2, 2)], [7, 1.3, k.r(-2, 2)], 0.5, P.timber);
  },
  straw(k) {
    for (let i = 0; i < 5; i++) k.ball(k.r(1.4, 2.6), k.r(-3.5, 3.5), 0.2, k.r(-3.5, 3.5), [P.thatch, P.thatchD][i % 2], 0, 0, { ry: k.r(0, 3) }, 0.32);
    for (let i = 0; i < 26; i++) { const a = k.r(0, 6.28), d = k.r(1, 7.5); k.box(k.r(1.4, 2.8), 0.14, 0.2, Math.cos(a) * d, k.r(0.05, 0.5), Math.sin(a) * d, i % 3 ? P.thatch : '#dcc37a', 0, { ry: k.r(0, 3.1), rz: k.r(-0.2, 0.2) }); }
  },
  blocks(k) { // (TEAM: the stone's colour comes with the instance, each land's own)
    for (let i = 0; i < 7; i++) { const a = k.r(0, 6.28), d = 5 * Math.sqrt(k.rand()); stone(k, Math.cos(a) * d, 0.15, Math.sin(a) * d, i < 2 ? k.r(2.6, 3.6) : k.r(1.1, 2.2), ['#ffffff', '#d8d8d8', '#bfbfbf'][i % 3]); }
    for (let i = 0; i < 22; i++) { const a = k.r(0, 6.28), d = 1.5 + 6.5 * k.rand(); stone(k, Math.cos(a) * d, 0, Math.sin(a) * d, 0.35 + k.rand() ** 2 * 1.1, ['#c8c8c8', '#a8a8a8', '#e6e6e6'][i % 3], true); }
  },
  twigs(k) {
    for (let i = 0; i < 8; i++) k.ball(k.r(0.7, 1.7), k.r(-5, 5), 0.25, k.r(-4, 4), [P.leafD, '#4b5f2c', '#5f5a30'][i % 3], 0, 0, { ry: k.r(0, 3) }, 0.4);
    for (let i = 0; i < 12; i++) { const x = k.r(-5, 5), z = k.r(-4, 4), a = k.r(0, 6.28), l = k.r(1.5, 3.4); k.beam([x, 0.1, z], [x + Math.cos(a) * l, k.r(0.3, 1.7), z + Math.sin(a) * l], 0.28, i % 2 ? P.bark : P.barkL); }
  },
  heap(k) { // a fallen wall: a low mound of mortar and dust, a few great pieces sunk in it, stones of every size on it and rolled off round it
    k.ball(4.4, 0.4, -0.5, 0, '#8e8a84', 1, KF.TEAM, { ry: k.r(0, 3) }, 0.32); k.ball(3, -2.4, -0.4, 1.4, '#9c9892', 1, KF.TEAM, null, 0.26);
    for (let i = 0; i < 10; i++) { const a = k.r(0, 6.28), q = Math.sqrt(k.rand()), d = 6 * q; stone(k, Math.cos(a) * d, Math.max(-0.1, 1.2 * (1 - q)), Math.sin(a) * d, i < 3 ? k.r(3, 4.6) : k.r(1.3, 2.6), ['#ffffff', '#dadada', '#b9b9b9', '#eeeeee'][i % 4]); }
    for (let i = 0; i < 30; i++) { const a = k.r(0, 6.28), q = k.rand(), d = 1.5 + 8 * q; stone(k, Math.cos(a) * d, Math.max(0, 0.9 * (1 - q * 1.6)), Math.sin(a) * d, 0.35 + k.rand() ** 2 * 1.3, ['#cccccc', '#a9a9a9', '#e2e2e2'][i % 3], true); }
  }
};
// a broken stone, s across, turned anyhow and a third sunk; small: of few faces
function stone(k, x, y, z, s, c, small) { const g = new THREE.BufferGeometry(), B = small ? pebble(k.rand, k.rand() < 0.5 ? 4 : 5) : chunk(k.rand, 4, 0.9); g.setAttribute('position', new THREE.BufferAttribute(trianglesOf([B.scale(s * 1.2).turn(turnBy(k.r(0, 6.28), k.r(0, 0.7), k.r(0, 6.28))).move(x, y + s * 0.12, z)]), 3)); k.add(g, c, KF.TEAM); }
function chips(k, n, cols) { for (let i = 0; i < n; i++) { const a = k.r(0, 6.28), d = k.r(3.5, 7.5); k.box(k.r(0.6, 1.6), 0.25, k.r(0.25, 0.5), Math.cos(a) * d, 0.02, Math.sin(a) * d, cols[i % cols.length], 0, { ry: k.r(0, 3.1), rz: k.r(-0.2, 0.2) }); } }
const NV = 3; // variants of each

// w: { grp, mat (the kit's material), X, Z, hS, cell (the sim's map cell, px), seen(x, y), fx() -> the effects or null }
export function createWreckables(w) {
  const { grp, mat, X, Z, hS } = w, CELL = 64;
  let map = null, left = new Map(), items = [], grid = new Map(), big = 0, moving = [], fires = [], reseat = new Set(), debris = [], debDirty = false;
  const pools = {};

  // the blast's distance from a thing's footprint (a box hw x hd, turned by rot)
  const dist = (it, x, y) => { const dx = x - it.x, dy = y - it.y, c = Math.cos(it.rot), s = Math.sin(it.rot); return Math.hypot(Math.max(0, Math.abs(dx * c + dy * s) - it.hw), Math.max(0, Math.abs(-dx * s + dy * c) - it.hd)); };
  // the copy's own numbers in its pool, changed in place (rig.js Pool.put for what is where)
  const set = (it, o) => { const a = it.pool.a, i = it.i * STRIDE; if (o.y != null) a[i + 1] = o.y; if (o.s != null) a[i + 4] = o.s; if (o.fall != null) a[i + 13] = o.fall; if (o.char != null) a[i + 14] = Math.max(a[i + 14], o.char); if (o.cut != null) a[i + 15] = o.cut; if (o.yaw != null) a[i + 3] = o.yaw; it.pool.touch(it.i); };
  const seat = it => hS(it.x, it.y) + it.dy;
  // how high it still stands: whole (1e5), or cut down (the model's own height x the share left)
  const stepOf = it => Math.floor((1 - it.hp / it.max) * it.kind.steps.length + 1e-6); // (a ruin: 0 whole .. steps.length all down)
  const cutOf = it => { const K = it.kind; if (K.steps) { const n = stepOf(it); return n ? it.top * K.steps[n - 1] : 1e5; } return it.hp > 0 ? 1e5 : it.top * K.left; };

  // ---------------------------------------------------------------- the list, made anew whenever world.js builds its scenery
  function begin(m) {
    map = m; items = []; grid = new Map(); big = 0; moving = []; reseat.clear(); debris = []; debDirty = true;
    left = STATE.get(m); if (!left) STATE.set(m, left = new Map());
  }
  // one thing: copy `i` of a pool, at (x, y) turned by rot, its footprint 2 hw x 2 hd, its model `top` high (before the copy's
  // scale). o: hp, tint (stone debris takes it), scale (for the trees and rocks)
  function add(id, kind, pool, i, x, y, rot, hw, hd, top, o = {}) {
    const it = { id, name: kind.name, kind, pool, i, x, y, rot, hw, hd, top, max: o.hp || kind.hp, tint: o.tint || [0.45, 0.4, 0.32], dy: 0, hp: 0, h: top * (o.scale || 1) };
    it.dy = pool.a[i * STRIDE + 1] - hS(x, y);
    items.push(it); big = Math.max(big, Math.hypot(hw, hd));
    const k = Math.floor(x / CELL) + ':' + Math.floor(y / CELL); let g = grid.get(k); if (!g) grid.set(k, g = []); g.push(it);
    let hp = left.get(id);
    if (hp == null) { // new to this view: a battle joined late has craters already (terrain.js map.crater, 0..255), and what stood in one is gone
      const c = map.crater && !map.empty ? map.crater[Math.floor(y / w.cell) * map.nx + Math.floor(x / w.cell)] || 0 : 0;
      hp = c < 100 ? it.max : kind.steps ? it.max * (c > 200 ? 0 : 0.6) : 0;
    }
    it.hp = Math.min(hp, it.max);
    if (it.hp < it.max) { left.set(id, it.hp); settle(it); }
    return it;
  }
  // straight to how it lies now (rebuilt scenery: no fall, no dust)
  function settle(it) {
    const K = it.kind, k = 1 - it.hp / it.max;
    if (it.hp > 0 && !K.steps) return set(it, { char: 0.45 * k });
    if (K.falls) return set(it, { fall: 1, char: 0.4 });
    const cut = cutOf(it); if (cut <= 0) set(it, { s: 0 }); else set(it, { cut, char: 0.5 * k });
    litter(it, K.steps ? stepOf(it) : 1);
  }

  // ---------------------------------------------------------------- blasts
  // a blast at (x, y): r how far it reaches, dmg how hard it hits; fire: it sets things alight; vis: this side sees it
  function blast(x, y, r, dmg, fire, vis) {
    if (!items.length || !(dmg > 0)) return;
    r = Math.max(6, r); const R = r + big;
    for (let cy = Math.floor((y - R) / CELL); cy <= Math.floor((y + R) / CELL); cy++) for (let cx = Math.floor((x - R) / CELL); cx <= Math.floor((x + R) / CELL); cx++) {
      const g = grid.get(cx + ':' + cy); if (!g) continue;
      for (const it of g) {
        const d = dist(it, x, y); if (d >= r) continue;
        if (it.hp <= 0) { if (dmg >= 120) reseat.add(it); continue; }
        hurt(it, dmg * (1 - 0.6 * d / r), x, y, fire, vis);
      }
    }
  }
  function hurt(it, dmg, x, y, fire, vis) {
    const K = it.kind, s0 = K.steps ? stepOf(it) : 0;
    it.hp = Math.max(0, it.hp - dmg); left.set(it.id, it.hp); reseat.add(it);
    const k = 1 - it.hp / it.max, s1 = K.steps ? stepOf(it) : 0;
    if (it.hp > 0 && s1 === s0) { set(it, { char: (K.steps ? 0.3 : 0.45) * k }); return; }
    if (it.kind.falls) { // a tree goes over, away from the blast
      const a = Math.atan2(it.y - y, it.x - x); set(it, { yaw: -a, char: fire ? 0.7 : 0.35 }); moving.push({ it, t: 0, T: 1.1, fall: true });
    } else { const cut = cutOf(it), i = it.i * STRIDE; moving.push({ it, t: 0, T: K.steps ? 0.55 : 0.22, from: Math.min(it.top, it.pool.a[i + 15]), to: cut }); set(it, { char: fire ? 0.75 : 0.5 * k }); litter(it, K.steps ? s1 : 1); }
    if (fire && (K.burns || K.cols === WOOD || K.cols === LEAF)) fires.push({ x: it.x, y: it.y, r: Math.min(8, Math.max(it.hw, it.hd)), t: rnd(5, 9) * (K.burns || 1) });
    const fx = w.fx(); if (!fx || !vis || !w.seen(it.x, it.y)) return;
    // the bits it throws up, and its dust
    const h = hS(it.x, it.y), n = Math.max(it.hw, it.hd), big_ = K.steps ? 2.2 : 1;
    fx.chunks(X(it.x), h + Math.min(it.h * 0.5, 14), Z(it.y), K.steps ? 9 : 5, 15 + 7 * big_, K.cols, { size: (K.steps ? 1.7 : K.cols === LEAF ? 0.46 : 0.8), thin: K.cols === LEAF ? 0.3 : 1, life: K.cols === LEAF ? 0.8 : 1.4 }); // (a bush throws small torn leaves: blocks of green hung in the air like chips)
    for (let i = 0; i < (K.steps ? 12 : 3); i++) fx.dust(X(it.x) + rnd(-n, n), h + rnd(1, Math.max(3, it.h * 0.4)), Z(it.y) + rnd(-n, n), 3 + n * 0.45, 0.5);
  }
  // ---------------------------------------------------------------- what is left of them
  function litter(it, step) {
    const K = it.kind; if (!K.deb) return;
    const key = 'w:' + it.id; debris = debris.filter(d => d.key !== key); if (!step) { debDirty = true; return; }
    let h = 7; for (let i = 0; i < it.id.length; i++) h = Math.imul(h ^ it.id.charCodeAt(i), 16777619); // (the same heap every time it is laid out)
    const R = rng((h >>> 0) + 3), n = (K.n || 1) * step, c = Math.cos(it.rot), s = Math.sin(it.rot), size = K.steps ? 0.75 + 0.2 * step : clamp(Math.sqrt(it.hw * it.hd) / 5.2, 0.3, 1.5);
    for (let j = 0; j < n; j++) {
      const lx = n === 1 ? 0 : (it.hw > it.hd * 1.8 ? ((j + 0.5) / n * 2 - 1) * it.hw * 0.8 : (R() * 2 - 1) * it.hw * 0.75), ly = n === 1 ? 0 : (R() * 2 - 1) * it.hd * 0.7;
      debris.push({ key, k: K.deb + ((R() * NV) | 0), x: it.x + lx * c - ly * s, y: it.y + lx * s + ly * c, yaw: R() * 6.283, s: size * (0.85 + R() * 0.3), c: it.tint, ch: K.bits ? 0.15 : 0.22 + R() * 0.25 });
    }
    debDirty = true;
  }
  function drawDebris() {
    debDirty = false;
    for (const p of Object.values(pools)) p.begin();
    for (const d of debris) {
      let p = pools[d.k];
      if (!p) { const v = +d.k.slice(-1), name = d.k.slice(0, -1), kit = new Kit(4100 + v * 17 + name.length * 131, { jit: 0.1 }); DEBRIS[name](kit); p = pools[d.k] = new Pool(grp, kit.geometry(1.2, 0.25), mat, { cap: 32 }); p.mesh.name = 'debris:' + d.k; p.begin(); }
      p.put(X(d.x), hS(d.x, d.y) - 0.1, Z(d.y), d.yaw, d.s, 0, 0, 0, d.c[0], d.c[1], d.c[2], 0, 0, 0, d.ch, 1e5);
    }
    for (const p of Object.values(pools)) p.end();
  }

  // ---------------------------------------------------------------- every frame. dug: the ground's new craters went in just now;
  // calm: none is waiting to (hS is up to date)
  function update(dt, fxDt, dug, calm) {
    if (dug && debris.length) debDirty = true;
    if (calm && reseat.size) { for (const it of reseat) set(it, { y: seat(it) }); reseat.clear(); } // what stands (or lies) in a crater goes down with the ground
    if (moving.length) moving = moving.filter(m => {
      m.t = Math.min(m.T, m.t + dt); const u = m.t / m.T, e = u * u;
      if (m.fall) set(m.it, { fall: e }); else if (m.to <= 0 && u >= 1) set(m.it, { s: 0 }); else set(m.it, { cut: m.from + (Math.max(0, m.to) - m.from) * e });
      return u < 1;
    });
    if (debDirty) drawDebris();
    const fx = w.fx();
    if (fires.length && fxDt > 0) fires = fires.filter(f => {
      f.t -= fxDt; if (fx && w.seen(f.x, f.y)) { const y = hS(f.x, f.y) + 1.5; fx.fire(X(f.x) + rnd(-f.r, f.r) * 0.5, y, Z(f.y) + rnd(-f.r, f.r) * 0.5, fxDt * 12 * Math.min(1, f.t / 3), 0.75); if (Math.random() < fxDt * 3) fx.smoke(X(f.x), y + 6, Z(f.y), 1, 0.45, 1); }
      return f.t > 0;
    });
  }
  return { begin, add, blast, update, clear() { fires = []; }, items: () => items, debris: () => debris.length };
}
