// The orcs' own battle sounds: loud, scrap-built engineering. An orc gun is the same kind of gun as anyone's, but bored out twice as
// wide and bolted together from other people's wrecks: it plays lower and louder, its plates rattle after the shot, now and then its
// engine coughs. From Age 3 their blades have motors and their beasts run on engines; in Age 5 everything breathes fire.
// sfx.js asks orcSound() what to play for an orc's shot, blow or blast; the sounds that no clip has are made here, once, from sines
// and noise (B[...].made, as the war horn there).
const TAU = Math.PI * 2;
function make(ctx, secs, fill) {
  const sr = ctx.sampleRate, n = Math.round(sr * secs), buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0); fill(d, n, sr);
  let top = 1e-6; for (let i = 0; i < n; i++) top = Math.max(top, Math.abs(d[i]));
  const tail = Math.round(sr * 0.02); for (let i = 0; i < n; i++) d[i] *= 0.85 / top * Math.min(1, (n - 1 - i) / tail);
  return buf;
}
// an engine that misses a beat: four dull pops, each a thump and a crack
function backfire(ctx) {
  return make(ctx, 0.62, (d, n, sr) => {
    for (const [t0, k, f] of [[0, 1, 66], [0.105, 0.5, 84], [0.165, 0.85, 58], [0.32, 0.4, 92]]) {
      let a = 0, lo = 0; for (let i = Math.round(t0 * sr), j = 0; i < n; i++, j++) {
        const t = j / sr; a += (f + 90 * Math.exp(-t * 45)) / sr; lo += (Math.random() * 2 - 1 - lo) * 0.32;
        d[i] += k * (Math.sin(TAU * a) * Math.exp(-t * 24) * 0.9 + lo * 1.7 * Math.exp(-t * 48) + lo * 0.35 * Math.exp(-t * 12)) * Math.min(1, t / 0.0015);
      }
    }
    for (let i = 0; i < n; i++) d[i] = Math.tanh(d[i] * 1.6);
  });
}
// struck iron: the partials of a thick plate, none in tune with the next. hits: [when, how hard, how high]
const PLATE = [[287, 5, 1], [613, 4.2, 0.9], [1049, 6, 0.7], [1702, 9, 0.5], [2393, 12, 0.36], [3610, 20, 0.25]];
function struck(hits, secs, modes = PLATE) {
  return ctx => make(ctx, secs, (d, n, sr) => {
    for (const [t0, k, up] of hits) for (const [f, dec, a] of modes) {
      const w = TAU * f * up / sr, ph = Math.random() * TAU; for (let i = Math.round(t0 * sr), j = 0; i < n; i++, j++) { const e = Math.exp(-j / sr * dec * 2.2); if (e < 0.002) break; d[i] += k * a * e * Math.sin(w * j + ph) * Math.min(1, j / 20); }
    }
  });
}
const clank = struck([[0, 1, 1], [0.09, 0.55, 1.13], [0.17, 0.25, 1.4], [0.215, 0.16, 1.32]], 0.7);
const CHAIN = [[1240, 16, 1], [1985, 20, 0.8], [3170, 26, 0.6], [4630, 34, 0.4]]; // (links: small, short)
const chain = struck(Array.from({ length: 17 }, (_, i) => [0.012 + 0.6 * Math.pow(i / 17, 0.8), 0.5 + 0.5 * Math.abs(Math.sin(i * 2.4)), 0.8 + 0.09 * (i * 7 % 5)]), 0.8, CHAIN);
// a blade with a motor: the motor climbs, the teeth rasp
function saw(ctx) {
  return make(ctx, 0.78, (d, n, sr) => {
    let a = 0, b = 0, air = 0; for (let i = 0; i < n; i++) {
      const t = i / sr, up = Math.min(1, t / 0.3), f = 58 + 82 * up * up + 5 * Math.sin(t * 60), env = Math.min(1, t / 0.03) * Math.min(1, (0.78 - t) / 0.3);
      a += f / sr; b += f * 11 / sr; air += (Math.random() * 2 - 1 - air) * 0.55;
      const motor = (2 * (a % 1) - 1) * 0.8 + (2 * (a * 0.5 % 1) - 1) * 0.6, teeth = b % 1 < 0.45 ? 1 : 0.15;
      d[i] = Math.tanh(motor * 1.5 + air * teeth * (0.5 + 1.3 * up)) * env;
    }
  });
}
// a furnace door thrown open: a deep whoosh that flutters
function furnace(ctx) {
  return make(ctx, 1.05, (d, n, sr) => {
    let lo = 0, lo2 = 0, fl = 0, a = 0; for (let i = 0; i < n; i++) {
      const t = i / sr, open = t < 0.09 ? t / 0.09 : Math.exp(-(t - 0.09) * 3.1), cut = 1 - Math.exp(-TAU * (160 + 1900 * open) / sr);
      const w = Math.random() * 2 - 1; lo += (w - lo) * cut; lo2 += (lo - lo2) * cut; fl += (w - fl) * 0.0035; a += (46 + 26 * open) / sr;
      d[i] = Math.tanh((lo2 * 3.4 * (1 + 9 * fl) + 0.42 * Math.sin(TAU * a)) * (0.12 + open) * 1.5) * Math.min(1, t / 0.006) * Math.min(1, (1.05 - t) / 0.4);
    }
  });
}
export const ORC_BANKS = {
  backfire: { clips: [], made: backfire, gain: -13, rate: 3, max: 2, pitch: 0.14, pri: 1, dist: 1 },
  clank:    { clips: [], made: clank, gain: -19, rate: 6, max: 4, pitch: 0.2, pri: 0, dist: 0.8 },
  chain:    { clips: [], made: chain, gain: -17, rate: 3, max: 2, pitch: 0.1, pri: 1, dist: 0.8 },
  saw:      { clips: [], made: saw, gain: -15, rate: 5, max: 3, pitch: 0.12, pri: 1, dist: 0.7 },
  furnace:  { clips: [], made: furnace, gain: -8, rate: 6, max: 4, pitch: 0.12, pri: 3, dist: 1.3 },
};
// the common bank a shot would play -> [bank, how fast (lower = bigger), dB, [what follows, its chance, after (s), dB, rate]...]
const GUNS = {
  swingh: ['swingh', 0.84, 1], swing: ['swing', 0.84, 2],
  musket: ['blunder', 0.94, 1, ['clank', 0.3, 0.16, 0, 1.2]], pistol: ['blunder', 1, 0, ['clank', 0.25, 0.14, 0, 1.3]], blunder: ['blunder', 0.8, 2, ['clank', 0.4, 0.2, 0, 1]],
  cannon: ['cannon', 0.8, 2, ['clank', 0.6, 0.28, 3, 0.8]], mortar: ['cannon', 0.76, 1, ['clank', 0.6, 0.3, 3, 0.75]], artillery: ['artillery', 0.82, 2, ['clank', 0.7, 0.35, 4, 0.7]], tankgun: ['tankgun', 0.82, 2, ['clank', 0.6, 0.3, 3, 0.8]],
  rifle: ['rifle', 0.84, 1], arifle: ['arifle', 0.84, 1], burst: ['burst', 0.84, 1], mg: ['mg', 0.8, 2, ['backfire', 0.1, 0.4, 0, 1]], autocannon: ['autocannon', 0.82, 2, ['clank', 0.2, 0.3, 0, 1.2]],
  flak: ['flak', 0.84, 1, ['clank', 0.3, 0.2, 0, 1.1]], rocket: ['rocket', 0.82, 2, ['backfire', 0.35, 0.12, 0, 1.2]],
  laser: ['furnace', 1.45, -3], eburst: ['furnace', 1.3, -2], slug: ['slug', 0.78, 1, ['furnace', 0.5, 0.02, -5, 1.4]], beam: ['furnace', 0.95, 2, ['cannon', 1, 0, -3, 0.72]], // (Age 5: gobs of slag, not rays)
  plasma: ['plasma', 0.8, 1, ['furnace', 1, 0, 3, 0.7]], flamer: ['flamer', 0.84, 3, ['furnace', 0.6, 0.05, 0, 0.85]]
};
// what an orc's shot, blow or blast sounds like: say(bank, { rate, gain, delay }) plays it at the event's spot. Returns true when it
// was dealt with here, false to leave it to the common sounds. what: 'fire' (bank: the common one), 'swing' or 'boom'
export function orcSound(what, bank, e, o, age, say) {
  if (what === 'fire') {
    const w = o && o.weapons ? o.weapons[e.wi || 0] : null;
    if (e.proj === 'flak' && age <= 2) { say('ballista', { rate: 0.82, gain: 2 }); say('chain', { delay: 0.05 }); return true; } // (a harpoon on its chain)
    const g = GUNS[bank]; if (!g) return false;
    say(g[0], { rate: g[1], gain: g[2] });
    for (const [b, p, delay, gain, rate] of g.slice(3)) if (p >= 1 || Math.random() < p) say(b, { delay: delay * (0.8 + Math.random() * 0.5), gain, rate });
    if (w && w.dmg >= 1500 && age >= 4) say('boom_s', { rate: 0.7, gain: -5 }); // (the biggest guns shake the ground they stand on)
    return true;
  }
  if (what === 'swing') { // blades with a motor from Age 3, blades with a fire in them in Age 5
    if (age < 3) { say('swingh', { rate: 0.9, gain: 1 }); return true; }
    say('swingh', { rate: 0.82, gain: 2 }); if (Math.random() < 0.55) say('saw', { rate: age === 4 ? 1.12 : 1, gain: age >= 5 ? 1 : 0 }); if (age >= 5 && Math.random() < 0.4) say('furnace', { rate: 1.6, gain: -8, delay: 0.08 });
    return true;
  }
  if (what === 'boom') { if (Math.random() < 0.4) say('clank', { delay: 0.12 + Math.random() * 0.2, gain: 2, rate: 0.9 }); return false; } // scrap comes down round the blast
  return false;
}
// the engine of an orc beast (sfx.js engineOf: null for everyone's beasts): from Age 3 there is one on its back, a furnace in Age 5
export function orcEngine(u, key, age) {
  if (age < 3) return null;
  if (u.fly) return age === 3 ? 'prop' : age === 4 ? 'jet' : 'gothic';
  return age >= 5 ? 'gothic' : 'tank';
}
