// Empires Front 3D view: the lie of the land past the lane (round 11: "an empty smeared plain behind the fight"). From where a battle is watched the skyline is never in the picture, so depth has to come
// from the land itself: it rises from the lane's edge in long crests, one behind the other, each higher than the one before it, with a steep back, so that one sees an edge there and behind it the
// next one, paler. Hollows lie between them: the brook runs in the first one, the fog gathers in all (mist.js). Woods stand along the crests in stretches with gaps between.
// It also says where the few large things of the middle ground stand (landmarks.js, fields.js `stand`), near enough to the lane to be in the picture, and lays a level place under each. View only: the sim
// knows no land out there. Everything follows from the map's seed.
import { rng } from './kit.js';

const CREST = [[62, 17, 7], [130, 34, 11], [218, 60, 18], [336, 98, 28], [508, 148, 44], [770, 214, 66], [1130, 296, 96]]; // each crest: how far past the edge of the armies' field it runs, how high it is, how far it winds (px)
const BACK = 0.3, FROM = 8, YARD = 620; // where between two crests the hollow lies (nearer to the first: a steep back); where the land begins to rise; how far the bases reach along the lane
const sstep = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t), join = (a, b, t) => a + (b - a) * (sstep(t) * 0.7 + t * 0.3);
// the middle ground by turns, near the lane; each one's half width along the lane and depth across it
export const NEAR = { church: [36, 17], mill: [14, 14], farm: [36, 20], fort: [38, 24], carts: [66, 9] };
const TURNS = { human: ['church', 'carts', 'farm', 'mill'], elf: ['church', 'carts', 'farm', 'mill'], dwarf: ['fort', 'carts', 'church', 'farm'], orc: ['farm', 'fort', 'carts', 'fort'] };

export function createRidges(S, MARGIN) {
  let on = false, salt = 0, sea = false, pads = [], spots = [];
  const wave = (u, k) => Math.sin(u / 151 + k * 2.1 + salt) * 0.5 + Math.sin(u / 73 + k * 4.7 + salt * 1.7) * 0.32 + Math.sin(u / 37 - k * 1.3 + salt * 2.3) * 0.18;
  const out = (x, y) => Math.hypot(Math.max(0, -x, x - S.W), Math.max(0, -y, y - S.H)), along = (x, y, i) => x + y * (i & 1 ? 0.42 : -0.3) + i * 610;
  const runs = (u, i) => CREST[i][0] + CREST[i][2] * wave(u, i), tall = (u, i) => CREST[i][1] * (0.76 + 0.42 * wave(u * 1.07 + 900, i + 5));
  function bare(x, y, s) {
    let c0 = FROM, A0 = 0;
    for (let i = 0; i < CREST.length; i++) {
      const u = along(x, y, i), c = runs(u, i), A = tall(u, i);
      if (i) { const v = c0 + (c - c0) * BACK, V = 0.36 * Math.min(A0, A); if (s < v) return join(A0, V, (s - c0) / (v - c0)); c0 = v; A0 = V; }
      if (s < c) { const t = (s - c0) / (c - c0); return join(A0, A, t) + A * 0.15 * Math.sin(u / 24 + s / 66 + i) * 4 * t * (1 - t); } // (spurs and folds run down its face)
      c0 = c; A0 = A;
    }
    return A0 * (1 - 0.3 * sstep((s - c0) / 300));
  }
  // how high the land lies at (x, y) over the lane's own level
  function h(x, y) {
    if (!on) return 0; const s = out(x, y); if (s <= FROM) return 0; let v = bare(x, y, s);
    for (const p of pads) { const dx = Math.abs(x - p.x) - p.w, dy = Math.abs(y - p.y) - p.d; if (dx < p.soft && dy < p.soft) v += (p.h - v) * (1 - sstep(Math.hypot(Math.max(0, dx), Math.max(0, dy)) / p.soft)) * sstep((s - FROM) / 18); } // (no step at the lane's own edge)
    return sea ? v * sstep((s - MARGIN) / 170) : v; // (by the sea the lane's own edge stays as it is)
  }
  const onPad = (x, y, r) => pads.some(p => Math.abs(x - p.x) < p.w + r && Math.abs(y - p.y) < p.d + r);
  // how wooded the crests are there (0 .. 1)
  function wood(x, y) {
    if (!on) return 0; const s = out(x, y); let f = 0; if (s < 100) return 0;
    for (let i = 1; i < CREST.length; i++) { const u = along(x, y, i), q = (s - runs(u, i)) / (16 + i * 12); if (q > -2 && q < 2) f = Math.max(f, Math.exp(-q * q) * sstep((wave(u * 1.3 + 300, i + 11) + 0.3) / 0.35)); }
    return f;
  }
  // the brow of the first crest on one side: the road runs along it, and who is on it stands against the paler land behind
  const brow = (x, side) => { const y = side < 0 ? -62 : S.H + 62, s = runs(along(x, y, 0), 0) + 1; return side < 0 ? -s : S.H + s; };
  // where crest i runs abreast of x on one side, `off` px further out
  const crest = (x, side, i, off = 0) => { const y = side < 0 ? -CREST[i][0] : S.H + CREST[i][0], s = runs(along(x, y, i), i) + off; return side < 0 ? -s : S.H + s; };
  return {
    h, wood, onPad, brow, crest, get on() { return on; }, get spots() { return spots; },
    // where the first hollow runs on one side (-1 the far one, 1 the near one): the brook's bed
    vale(x, side) { const y = side < 0 ? -84 : S.H + 84, a = runs(along(x, y, 0), 0), b = runs(along(x, y, 1), 1), s = a + (b - a) * BACK; return side < 0 ? -s : S.H + s; },
    // a match begins. free(x, y): neither rock nor water there; land(x, y): whose land it is
    build(map, free, land) {
      on = !map.empty; sea = !!map.sea; pads = []; spots = []; if (!on) return; const R = rng((map.seed || 1) * 53 + 19); salt = R() * 50;
      const ok = (x, y, w, d) => [[0, 0], [w, 0], [-w, 0], [0, d], [0, -d], [w, d], [-w, -d], [w, -d], [-w, d]].every(([a, b]) => free(x + a, y + b)) && !pads.some(p => Math.abs(x - p.x) < p.w + w + 60 && Math.abs(y - p.y) < p.d + d + 20);
      for (const side of [-1, 1]) {
        const Y = s => side < 0 ? -s : S.H + s, turn = R() * 4 | 0;
        for (let i = 0, n = Math.max(2, Math.round((S.W - 2 * YARD) / 340)); i < n; i++) for (let k = 0; k < 18; k++) { // near the lane, where every camera has its upper third
          const x = YARD + (i + 0.5 + (R() - 0.5) * (0.4 + k * 0.05)) * (S.W - 2 * YARD) / n, L = land(x, Y(60)), kind = TURNS[L][(i + turn + (side > 0 ? 2 : 0)) % 4], [w, d] = NEAR[kind], y = kind === 'carts' ? brow(x, side) : Y(9 + d + R() * 9); if (!ok(x, y, w, d)) continue;
          const p = { kind, land: L, side, x, y, w, d, soft: 26, h: bare(x, y, Math.abs(side < 0 ? y : y - S.H) - d * 0.4) + 1, seed: R(), near: true }; spots.push(p); if (kind !== 'carts') pads.push(p); break;
        }
        for (let i = 0, n = Math.max(3, Math.round((S.W + 300) / 480)), t = R() * 3 | 0; i < n; i++) for (let k = 0; k < 16; k++) { // on the first great crest a castle, a burning town; behind it a fire one sees only the smoke of
          const x = -150 + (i + 0.2 + 0.6 * R()) * (S.W + 300) / n, kind = ['town', 'castle', 'fire'][(i + t) % 3], u = along(x, Y(CREST[1][0]), 1), c = runs(u, 1), s = kind === 'fire' ? c + 32 + R() * 18 : c + 6 + R() * 10, y = Y(s), w = kind === 'fire' ? 10 : 56, d = kind === 'fire' ? 10 : 36; if (!ok(x, y, w, d)) continue;
          const p = { kind, land: land(x, y), side, x, y, w, d, soft: 40, h: bare(x, Y(c), kind === 'fire' ? s : c - 1) * 0.98, seed: R(), near: false }; spots.push(p); if (kind !== 'fire') pads.push(p); break;
        }
      }
    }
  };
}
