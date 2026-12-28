// Lanefront "next" renderer: giants as broad as they are built. (GEP 2026-12-28: "Make sure all gigantic units are properly
// proportioned, their shoulders must be wider"; "their legs sometimes also go through".)
//
// The clips move one skeleton, a man's: his shoulders 19 cm out from the middle, his hips 9. The giants stand on the same one, but
// their chests are two and three times as broad and their thighs as thick as his waist: their arms hung inside their ribs, and at every
// step one leg went through the other. So when an Age's pack has loaded, broaden() gives each giant rows of his own for the clips he
// plays: shoulders and hips moved out, the arms hanging clear of the body, the feet set down as far apart as such legs need. Nobody
// else's rows change. The new clips have the old names (skins.js gives a giant a pack of his own to look them up in), so whatever
// asks for a clip, a joint or a muzzle gets the broad one.
// Nothing here needs three.js: tools/giants-check.js runs the same file in Node.
import { MAN, PARTS } from './parts.js';
import { readRows, toHalf } from './gait.js';

// By Age, by model key (metres of the model, before its size in the game):
//   arm    how far each shoulder moves out, and all that hangs on that arm with it
//   hip    the same for each hip and its leg: the feet come down so much further apart
//   out    how far (rad) an arm that hangs down stands off the body: a thick one cannot hang straight
//   keep   how near to his middle a hand may come, before him: two thick forearms side by side would go through each other
//   room   half the width of his picture (px), where that is more than the rules' circle round him: in a crowd the view keeps the others' pictures that far off (crowd.js)
//   kind   his skeleton, where it is not the men's (parts.js)
//   play   the clips he plays besides the ones all of a kind have (EVERY)
export const GIANTS = {
  1: {
    hum_champion: { arm: 0.1, hip: 0.05, play: 'kk2hIdle kk2hChop kk2hSlice chop', mv: '_sw' },
    orc_grimtusk: { arm: 0.12, hip: 0.06, play: 'kk2hIdle kk2hChop kk2hSlice chop', mv: '_sw' },
    dwf_lord: { arm: 0.1, hip: 0.04, kind: 'dwarf', play: 'kk2hIdle kk2hChop kk2hSlice chop', mv: '_sw' },
  },
  2: { elf_moonwood: { arm: 0.12, hip: 0.08, out: 0.08, keep: 0.16, play: 'idle hook jab thrust throw' } },
  3: { elf_heartwood: { arm: 0.14, hip: 0.1, out: 0.08, keep: 0.18, play: 'idle hook jab thrust cast' } },
  4: { elf_lumengiant: { arm: 0.12, hip: 0.06, out: 0.08, keep: 0.16, play: 'idle jab cast' } },
  5: {
    orc_ironmaw: { arm: 0.13, hip: 0.1, out: 0.12, keep: 0.3, room: 25, play: 'idle idleAim jab thrust shoot' },
    elf_starwood: { arm: 0.14, hip: 0.08, out: 0.08, keep: 0.16, play: 'idle jab cast' },
    dwf_forgeheart: { arm: 0.16, hip: 0.12, out: 0.08, keep: 0.3, room: 25, play: 'idle jab thrust cast' },
    hum_hierarch: { arm: 0.08, hip: 0.05, play: 'idleStaff castStaff', mv: '_pu' },
    orc_bloodwarlord: { arm: 0.12, hip: 0.06, play: 'idleStaff castStaff', mv: '_pu' },
    dwf_forgeking: { arm: 0.12, hip: 0.05, kind: 'dwarf', play: 'idleStaff castStaff', mv: '_pu' },
  },
};
const EVERY = 'hit hit2 death death2 death3', GAITS = 'walk gait1 gait2 jog';

// ---------------------------------------------------------------- small vector help
const at = (r, b) => [r[b * 12 + 3], r[b * 12 + 7], r[b * 12 + 11]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const smooth = (x, a, b) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
// bones `l` of row r moved by v
const shift = (r, l, v) => { for (const b of l) { r[b * 12 + 3] += v[0]; r[b * 12 + 7] += v[1]; r[b * 12 + 11] += v[2]; } };
// ... turned about the axis k (unit) through the point p, c and s the turn's cosine and sine
function turn(r, l, k, c, s, p) {
  const [x, y, z] = k, t = 1 - c, R = [c + x * x * t, x * y * t - z * s, x * z * t + y * s, y * x * t + z * s, c + y * y * t, y * z * t - x * s, z * x * t - y * s, z * y * t + x * s, c + z * z * t];
  for (const b of l) for (let o = b * 12, i = 0; i < 4; i++) {
    const at0 = i === 3 ? p : [0, 0, 0], a = r[o + i] - at0[0], d = r[o + 4 + i] - at0[1], e = r[o + 8 + i] - at0[2];
    r[o + i] = R[0] * a + R[1] * d + R[2] * e + at0[0]; r[o + 4 + i] = R[3] * a + R[4] * d + R[5] * e + at0[1]; r[o + 8 + i] = R[6] * a + R[7] * d + R[8] * e + at0[2];
  }
}

// ---------------------------------------------------------------- one row made broad
// his left and his right side: the bones of the arm with what the hand holds, and of the leg; the joints of shoulder, wrist and hip
function limbs(kind, nb) {
  const K = PARTS[kind], of = (...p) => Array.from({ length: nb }, (_, b) => b).filter(b => p.includes(K.of[b])), J = K.at;
  return [[MAN.armL, MAN.foreL, MAN.handL, MAN.heldL, MAN.thighL, MAN.shinL, MAN.footL], [MAN.armR, MAN.foreR, MAN.handR, MAN.heldR, MAN.thighR, MAN.shinR, MAN.footR]]
    .map(([a, f, h, g, t, s, o]) => ({ arm: of(a, f, h, g), leg: of(t, s, o), S: J[a], W: J[h], H: J[t] }));
}
// row r, L: his two sides (limbs), o: his line of the table. Each arm goes out whole, along the line through both shoulders, then turns about its shoulder
function broad(r, L, o) {
  const [l, m] = L, SL = at(r, l.S), SR = at(r, m.S), across = unit(sub(SL, SR)), up = unit(sub(add(SL, SR), add(at(r, l.H), at(r, m.H)))), ahead = unit(cross(across, up)), over = cross(ahead, across), wide = len(sub(SL, SR)) / 2 + o.arm;
  [l, m].forEach((q, i) => {
    const g = i ? -1 : 1; shift(r, q.arm, add([0, 0, 0], across, o.arm * g)); const S = at(r, q.S);
    if (o.out) { const hangs = smooth(-dot(unit(sub(at(r, q.W), S)), up), 0.2, 0.85), a = o.out * hangs * g; turn(r, q.arm, ahead, Math.cos(a), Math.sin(a), S); } // (stands off the body)
    if (o.keep) { // (a hand that comes too near the middle: the arm swings out about the shoulder until it does not)
      const v = sub(at(r, q.W), S), x = dot(v, across) * g, z = dot(v, ahead), far = Math.hypot(x, z), to = Math.asin(Math.max(-1, Math.min(1, (o.keep - wide) / (far || 1)))), a = Math.max(0, to - Math.atan2(x, z)); if (z > 0 && a > 0) turn(r, q.arm, over, Math.cos(a * g), Math.sin(a * g), S);
    }
  });
}

// ---------------------------------------------------------------- a pack
// P: the Age's pack as unpacked, feet: what gait.js made of it ({ u16: the rows, seats }), changed in place: the giants' rows behind all others.
// Returns { model key: his clips } (all of the pack's, his own in place of those he plays), or null where an Age has no giants.
// a texture is no higher than 4096 rows: more go into columns side by side, each as high as the others (P.page: skins.js)
const MOST = 4096;
export async function broaden(P, feet, age, breath = () => null) {
  const all = Object.entries(GIANTS[age] || {}); if (!all.length) return null;
  const nb = P.nb || P.bones.length, W = nb * 12, R = readRows(P, feet.u16), S = P.skels, rows = [], own = {};
  for (const [key, o] of all) {
    const kind = o.kind || 'man', pre = kind === 'dwarf' ? 'D_' : '', L = limbs(kind, nb), C = own[key] = { ...P.clips };
    const names = [...(o.play + ' ' + EVERY).split(' '), ...GAITS.split(' ').map(n => n + (o.mv || '')), ...GAITS.split(' ')].map(n => pre + n);
    for (const n of new Set(names)) {
      const c = P.clips[n]; if (!c) continue; const walk = !!c[8], falls = /death/.test(n), from = P.rows + rows.length - S;
      // the way the hips lie, level, over the whole clip: both legs go out along it and no foot leaves its spot. Who falls goes over with them
      let ax = [0, 0, 0]; for (let f = 0; f < c[1]; f++) { const r = R.get(S + c[0] + f); ax = add(ax, unit(sub(at(r, L[0].H), at(r, L[1].H)))); } ax = walk ? [1, 0, 0] : unit([ax[0], 0, ax[2]]);
      for (let f = 0; f < c[1]; f++) {
        const r = Float32Array.from(R.get(S + c[0] + f)); broad(r, L, o); const u = falls ? unit(sub(at(r, L[0].H), at(r, L[1].H))) : ax;
        shift(r, L[0].leg, add([0, 0, 0], u, o.hip)); shift(r, L[1].leg, add([0, 0, 0], u, -o.hip)); rows.push(r); if (rows.length % 32 === 0) await breath();
      }
      C[n] = [from, ...c.slice(1)]; if (walk) C[n][8] = { ...c[8], x: c[8].x.map((x, i) => x + (i ? -o.hip : o.hip)) };
    }
  }
  const was = P.page || 0, had = was ? Math.ceil(P.rows / was) : 1, total = P.rows + rows.length, cols = Math.ceil(total / MOST), page = Math.ceil(total / cols), out = new Uint16Array(W * cols * page), spot = (r) => ((r % page) * cols + Math.floor(r / page)) * W;
  for (let r = 0; r < P.rows; r++) { const a = was ? ((r % was) * had + Math.floor(r / was)) * W : r * W; out.set(feet.u16.subarray(a, a + W), spot(r)); }
  for (const [i, r] of rows.entries()) { const a = spot(P.rows + i); for (let k = 0; k < W; k++) out[a + k] = toHalf(r[k]); if (i % 64 === 63) await breath(); }
  if (feet.seats) { const s = new Int16Array(total * 3); s.set(feet.seats.subarray(0, P.rows * 3)); feet.seats = s; }
  feet.u16 = out; P.rows = total; P.page = cols > 1 ? page : 0; return own;
}
