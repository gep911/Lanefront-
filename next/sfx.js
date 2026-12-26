// Lanefront "next" view: combat sound effects. Plays the battle the view draws: blades on armour and flesh, bows, muskets,
// cannons, rifles, machine guns, explosions, engines, strikes and buildings coming down, for all five Ages and races.
// It only listens to the sim's events (view.js onEvent) and reads the game state; it never writes it (online play is lockstep).
//
// Sound graph: one-shot voices (buffer -> low-pass -> stereo pan -> gain) and loop slots -> a glue compressor -> our gain ->
// LF_AUDIO.sfx (next/audio.js: the shared context, the Effects slider, Mute). Clips come from assets/next/sfx.json, one MP3
// atlas baked by tools/bake-sfx.py, decoded once (the claude.ai viewer refuses fetch() of data: URLs, so the page decodes the
// base64 itself).
//
// Where a sound is: the listener stands over the point the camera looks at, raised with the zoom. A sound's loudness falls
// with its distance from there, it is duller the farther it is, it pans by where it is on screen, and sounds off screen are
// quieter still. Far explosions switch to rolling distant booms.
//
// Big battles: every sound bank has a rate cap (voices per second) and a voice cap; the loudest events of a frame win, the
// rest only count toward the battle's density. A distant-battle loop for the Age being fought fades in with that density,
// so 800 soldiers sound like a battle while the separate voices stay a few dozen.
import { ORC_BANKS, orcSound, orcEngine } from './sfx-orc.js'; // (the orcs' own: louder, lower, scrap that rattles)
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const rnd = (a, b) => a + Math.random() * (b - a);
const db = d => Math.pow(10, d / 20);

// ------------------------------------------------------------------------------------------------ the banks
// clips: name prefixes in the pack; gain (dB) at the listener's spot; rate: new voices a second at most; max: voices at
// once; pitch: random spread (+-); pri: priority when voices run out; far: clips used past FAR (explosions); dist: how far it
// carries (1 = normal; big guns and explosions carry, footsteps and grunts do not)
const B = {
  swing:      { clips: ['swing_'], gain: -12, rate: 14, max: 8, pitch: 0.08, pri: 1, dist: 0.6 },
  swingh:     { clips: ['swingh_'], gain: -10, rate: 8, max: 5, pitch: 0.08, pri: 1, dist: 0.6 },
  clash:      { clips: ['clash_'], gain: -7, rate: 12, max: 8, pitch: 0.07, pri: 2, dist: 0.8 },
  block:      { clips: ['block_'], gain: -9, rate: 8, max: 4, pitch: 0.08, pri: 2, dist: 0.7 },
  armor:      { clips: ['armor_'], gain: -7, rate: 12, max: 8, pitch: 0.07, pri: 2, dist: 0.8 },
  flesh:      { clips: ['flesh_'], gain: -8, rate: 12, max: 8, pitch: 0.08, pri: 2, dist: 0.7 },
  blunt:      { clips: ['blunt_', 'thud_'], gain: -7, rate: 10, max: 6, pitch: 0.08, pri: 2, dist: 0.8 },
  bow:        { clips: ['bow_'], gain: -10, rate: 10, max: 6, pitch: 0.06, pri: 1, dist: 0.7 },
  volley:     { clips: ['volley_'], gain: -9, rate: 2.5, max: 3, pitch: 0.05, pri: 3, dist: 1 },
  arrowby:    { clips: ['arrowby_'], gain: -18, rate: 3, max: 2, pitch: 0.1, pri: 0, dist: 0.5 },
  arrowhit:   { clips: ['arrowwood_'], gain: -12, rate: 10, max: 5, pitch: 0.1, pri: 1, dist: 0.6 },
  xbow:       { clips: ['xbow_'], gain: -9, rate: 8, max: 5, pitch: 0.06, pri: 1, dist: 0.7 },
  ballista:   { clips: ['ballista_'], gain: -8, rate: 4, max: 3, pitch: 0.05, pri: 3, dist: 1 },
  catapult:   { clips: ['catapult_'], gain: -7, rate: 3, max: 3, pitch: 0.05, pri: 3, dist: 1.1 },
  musket:     { clips: ['musket_'], gain: -8, rate: 10, max: 7, pitch: 0.05, pri: 3, dist: 1.2 },
  mvolley:    { clips: ['mvolley_'], gain: -6, rate: 2, max: 2, pitch: 0.04, pri: 4, dist: 1.3 },
  pistol:     { clips: ['pistol_'], gain: -10, rate: 8, max: 4, pitch: 0.05, pri: 2, dist: 1 },
  blunder:    { clips: ['blunder_'], gain: -8, rate: 6, max: 4, pitch: 0.05, pri: 3, dist: 1.1 },
  cannon:     { clips: ['cannon_'], gain: -5, rate: 5, max: 4, pitch: 0.06, pri: 5, dist: 1.6 },
  rifle:      { clips: ['rifle_'], gain: -9, rate: 12, max: 8, pitch: 0.04, pri: 3, dist: 1.2 },
  arifle:     { clips: ['arifle_'], gain: -9, rate: 12, max: 8, pitch: 0.04, pri: 3, dist: 1.2 },
  burst:      { clips: ['burst_'], gain: -9, rate: 6, max: 5, pitch: 0.04, pri: 3, dist: 1.2 },
  mg:         { clips: ['mg_'], gain: -9, rate: 4, max: 4, pitch: 0.04, pri: 3, dist: 1.3, cut: 0.45 },
  autocannon: { clips: ['autocannon_'], gain: -8, rate: 3, max: 3, pitch: 0.05, pri: 4, dist: 1.4 },
  flak:       { clips: ['flak_'], gain: -8, rate: 5, max: 4, pitch: 0.06, pri: 4, dist: 1.4 },
  airburst:   { clips: ['airburst_'], gain: -10, rate: 5, max: 4, pitch: 0.08, pri: 3, dist: 1.4 },
  artillery:  { clips: ['artillery_'], gain: -4, rate: 4, max: 4, pitch: 0.05, pri: 5, dist: 1.8 },
  tankgun:    { clips: ['tankgun_'], gain: -5, rate: 5, max: 4, pitch: 0.05, pri: 5, dist: 1.6 },
  mortar:     { clips: ['mortar_'], gain: -9, rate: 5, max: 3, pitch: 0.06, pri: 3, dist: 1.1 },
  rocket:     { clips: ['rocket_'], gain: -9, rate: 4, max: 4, pitch: 0.06, pri: 4, dist: 1.3 },
  ric:        { clips: ['ric_'], gain: -20, rate: 4, max: 3, pitch: 0.12, pri: 0, dist: 0.6 },
  ping:       { clips: ['ping_'], gain: -16, rate: 8, max: 4, pitch: 0.1, pri: 0, dist: 0.6 },
  bflesh:     { clips: ['bflesh_'], gain: -18, rate: 5, max: 3, pitch: 0.1, pri: 0, dist: 0.5 },
  bdirt:      { clips: ['bdirt_'], gain: -20, rate: 5, max: 3, pitch: 0.12, pri: 0, dist: 0.5 },
  boom_s:     { clips: ['boom_s'], gain: -5, rate: 8, max: 6, pitch: 0.08, pri: 5, dist: 1.5, far: 'boom_far' },
  boom_m:     { clips: ['boom_m'], gain: -3, rate: 6, max: 5, pitch: 0.07, pri: 6, dist: 1.8, far: 'boom_far' },
  boom_l:     { clips: ['boom_l'], gain: -1, rate: 4, max: 4, pitch: 0.06, pri: 7, dist: 2.2, far: 'boom_far' },
  boom_far:   { clips: ['boom_far'], gain: -6, rate: 4, max: 3, pitch: 0.1, pri: 4, dist: 3 },
  napalm:     { clips: ['napalm_'], gain: -3, rate: 3, max: 3, pitch: 0.06, pri: 6, dist: 1.8 },
  fire:       { clips: ['fire_'], gain: -14, rate: 3, max: 3, pitch: 0.1, pri: 1, dist: 0.8 },
  splash:     { clips: ['splash_'], gain: -7, rate: 5, max: 3, pitch: 0.1, pri: 3, dist: 1.2 },
  ballhit:    { clips: ['ballstone_', 'ballwood_'], gain: -8, rate: 4, max: 3, pitch: 0.08, pri: 3, dist: 1.2 },
  debris:     { clips: ['debris_'], gain: -14, rate: 3, max: 3, pitch: 0.1, pri: 1, dist: 0.9 },
  whistle:    { clips: ['whistle_'], gain: -15, rate: 2, max: 2, pitch: 0.06, pri: 2, dist: 0.9 },
  bombfall:   { clips: ['bombfall_'], gain: -12, rate: 2, max: 2, pitch: 0.05, pri: 3, dist: 1.2 },
  nuke:       { clips: ['nuke_'], gain: 0, rate: 1, max: 1, pitch: 0.02, pri: 9, dist: 9, global: true },
  laser:      { clips: ['laser_'], gain: -11, rate: 10, max: 6, pitch: 0.06, pri: 2, dist: 1 },
  beam:       { clips: ['beam_'], gain: -7, rate: 4, max: 3, pitch: 0.05, pri: 5, dist: 1.5 },
  plasma:     { clips: ['plasma_'], gain: -4, rate: 2, max: 2, pitch: 0.04, pri: 7, dist: 2.5 },
  charge:     { clips: ['charge_'], gain: -10, rate: 1, max: 2, pitch: 0.03, pri: 4, dist: 2 },
  eburst:     { clips: ['burst_e'], gain: -11, rate: 5, max: 3, pitch: 0.06, pri: 2, dist: 1 },
  slug:       { clips: ['slug_'], gain: -8, rate: 10, max: 7, pitch: 0.05, pri: 3, dist: 1.3 },
  rail:       { clips: ['rail_'], gain: -8, rate: 4, max: 3, pitch: 0.05, pri: 4, dist: 1.5 },
  zap:        { clips: ['zap_'], gain: -8, rate: 5, max: 4, pitch: 0.08, pri: 4, dist: 1.4 },
  emp:        { clips: ['emp_'], gain: -7, rate: 2, max: 2, pitch: 0.04, pri: 5, dist: 1.6 },
  shield:     { clips: ['shield_'], gain: -12, rate: 6, max: 3, pitch: 0.1, pri: 2, dist: 1.2 },
  shieldbreak:{ clips: ['shieldbreak_'], gain: -5, rate: 1, max: 1, pitch: 0.03, pri: 7, dist: 2 },
  flamer:     { clips: ['flamer_'], gain: -10, rate: 4, max: 3, pitch: 0.06, pri: 2, dist: 0.9 },
  lance:      { clips: ['lance_'], gain: -2, rate: 2, max: 2, pitch: 0.04, pri: 8, dist: 3 },
  heal:       { clips: ['heal_'], gain: -20, rate: 2, max: 2, pitch: 0.1, pri: 0, dist: 0.5 },
  grunt:      { clips: ['grunt_'], gain: -16, rate: 3, max: 3, pitch: 0.1, pri: 0, dist: 0.5 },
  fall:       { clips: ['fall_'], gain: -16, rate: 4, max: 3, pitch: 0.1, pri: 0, dist: 0.5 },
  vehdie:     { clips: ['vehdie_'], gain: -2, rate: 3, max: 3, pitch: 0.06, pri: 7, dist: 2 },
  dive:       { clips: ['dive_'], gain: -14, rate: 1, max: 2, pitch: 0.05, pri: 3, dist: 1.6 },
  crash:      { clips: ['crash_'], gain: -3, rate: 2, max: 2, pitch: 0.05, pri: 7, dist: 2 },
  collapse_w: { clips: ['collapse_w'], gain: -4, rate: 2, max: 2, pitch: 0.05, pri: 6, dist: 1.6 },
  collapse_s: { clips: ['collapse_s'], gain: -3, rate: 2, max: 2, pitch: 0.05, pri: 6, dist: 1.8 },
  collapse_hq:{ clips: ['collapse_hq'], gain: 0, rate: 1, max: 1, pitch: 0.02, pri: 9, dist: 4 },
  wallbreak:  { clips: ['wallbreak_'], gain: -9, rate: 4, max: 3, pitch: 0.08, pri: 3, dist: 1.1 },
  treefall:   { clips: ['treefall_'], gain: -10, rate: 2, max: 2, pitch: 0.08, pri: 2, dist: 1 },
  howl:       { clips: [], made: warHorn, gain: -5, rate: 2, max: 2, pitch: 0.04, pri: 5, dist: 1.8 }, // (counter-artillery horns: no clip in the pack, made here)
  ...ORC_BANKS
};
// a giant war horn, 1.5 s: two low notes a fifth apart that slide up and growl, with breath in them. Made once from sines
function warHorn(ctx) {
  const sr = ctx.sampleRate, n = Math.round(sr * 1.5), buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0); let a = 0, b = 0, air = 0, top = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr, f = 74 + 26 * Math.min(1, t / 0.28) - 14 * Math.max(0, t - 0.95) + 1.6 * Math.sin(t * 34), env = Math.min(1, t / 0.07) * Math.min(1, (1.5 - t) / 0.55), open = 0.35 + 0.65 * Math.min(1, t / 0.3);
    a += f / sr; b += f * 1.503 / sr; air += (Math.random() * 2 - 1 - air) * 0.12;
    let v = 0; for (let h = 1; h <= 9; h++) { const k = Math.pow(open, h - 1) / Math.pow(h, 0.75); v += Math.sin(2 * Math.PI * a * h) * k + 0.45 * Math.sin(2 * Math.PI * b * h) * k; }
    d[i] = Math.tanh((v * 0.55 + air * 0.8) * (1 + 0.3 * Math.sin(2 * Math.PI * 27 * t))) * env; top = Math.max(top, Math.abs(d[i]));
  }
  for (let i = 0; i < n; i++) d[i] *= 0.85 / top;
  return buf;
}
// loops: engines and the distant battle
const LOOP = {
  tank: ['eng_tank', 'eng_tankfast'], prop: ['eng_prop', 'eng_prop2'], jet: ['eng_jet'], heli: ['eng_heli'], gothic: ['eng_gothic'], gallop: ['gallop'],
};
const BEDS = { 1: 'bed_melee', 2: 'bed_powder', 3: 'bed_guns', 4: 'bed_modern', 5: 'bed_gothic' };
// which Age each bank belongs to, for the distant battle (banks used in every Age count for the Age of whoever played them)
const BANK_AGE = { musket: 2, mvolley: 2, pistol: 2, blunder: 2, cannon: 2, rifle: 3, burst: 3, mg: 3, artillery: 3, tankgun: 3, arifle: 4, rocket: 4, autocannon: 4, laser: 5, beam: 5, slug: 5, rail: 5, plasma: 5, eburst: 5,
  swing: 1, swingh: 1, clash: 1, armor: 1, flesh: 1, blunt: 1, bow: 1, volley: 1, xbow: 1, catapult: 1, ballista: 1 };

const MAX_VOICES = 44, FAR = 1500;

// ------------------------------------------------------------------------------------------------ what a weapon sounds like
const MG = /\b(mg|mgs)\b|machine|gatling|chain ?gun|repeater|hailgun|coaxial|volley gun|minigun|rotor gun|gun pods|spray|storm/i;
function weaponOf(o, e) {
  if (!o || !o.weapons) return null;
  return o.weapons[e.wi != null ? e.wi : 0] || o.weapons[0] || null;
}
const ageOf = o => (o && (o.age || (o.def && o.def.age))) || 1;
const raceOf = o => (o && o.def && o.def.race) || '';
function fireBank(e, o) {
  const w = weaponOf(o, e) || {}, name = w.name || '', age = ageOf(o), proj = e.proj || w.proj, type = e.type || w.type;
  const bld = o && o.kind === 'building', big = e.big || (w.dmg || 0) >= 100, elf = raceOf(o) === 'elf';
  if (/rail|mass driver/i.test(name) && proj !== 'arrow') return 'rail';
  if (/anti-tank gun|\bat gun/i.test(name)) return 'tankgun';
  if (/grenade|powder bomb|kegs|sling/i.test(name) && proj !== 'bomb') return 'swing'; // thrown: the blast comes with 'boom'
  switch (proj) {
    case 'arrow': return /javelin|spear|harpoon/i.test(name) ? 'swingh' : 'bow';
    case 'bolt': return bld || /ballista|engine|great bolt|harpoon/i.test(name) ? 'ballista' : 'xbow';
    case 'bullet':
      if (/rocket/i.test(name)) return 'rocket';
      if (age <= 3 && /dart/i.test(name) && type !== 'aa') return 'bow';
      if (age <= 2) {
        if (/volley|organ|seven|gallery|galleries/i.test(name)) return 'mvolley';
        if (/swivel|blunderbuss|canister|kite gun|scrap|hail|spray/i.test(name)) return 'blunder';
        if (/pistol/i.test(name)) return 'pistol';
        return 'musket';
      }
      if (type === 'aa') return age >= 5 ? 'laser' : 'autocannon';
      if (/cannon|autogun/i.test(name)) return 'autocannon';
      if (age >= 5) return /rail/i.test(name) ? 'rail' : MG.test(name) ? 'mg' : /shard|star|moon|sun|rune|ember/i.test(name) ? 'laser' : 'slug';
      if (MG.test(name) || (w.cd && w.cd < 0.5)) return 'mg';
      if (/smg|sub-?machine|carbine|squad/i.test(name)) return 'burst';
      if (age >= 4) return /rail/i.test(name) ? 'rail' : 'arifle';
      return 'rifle';
    case 'shell': case 'ball':
      if (age <= 1 || /boulder|stone shot/i.test(name)) return 'catapult';
      if (/rocket/i.test(name)) return 'rocket';
      if (/bolt/i.test(name)) return 'ballista';
      if (/mortar|trench|bombard|tube/i.test(name)) return 'mortar';
      if (/rail|mass driver/i.test(name)) return 'rail';
      if (age >= 5 && type === 'energy') return 'beam';
      if (/sun|star|lumen|mirror/i.test(name) && age >= 4) return 'beam';
      if (age === 2) return 'cannon';
      if (w.minRange) return 'artillery';
      if (o && (o.cls === 'arm' || o.cls === 'veh') && !bld) return 'tankgun';
      return 'artillery';
    case 'rocket': return elf && /lumen|sun|aether|star|lance|dart|shard/i.test(name) ? (big ? 'beam' : 'laser') : 'rocket';
    case 'flak': return 'flak';
    case 'bomb': return null; // the falling whistle is played at the target (see 'fire' below), the blast by 'boom'
    case 'beam':
      if (/flamer|censer|flame|fire|slag/i.test(name)) return 'flamer';
      if (/gatling/i.test(name)) return 'eburst';
      return big ? 'beam' : 'laser';
    case 'plasma': return 'plasma';
    default: return null; // spells: their own events (zap, fork, emp, root) carry the sound
  }
}
// The elves shoot with wind and light, not with powder (their shots: next/shots-elf.js): where another race's gun would bang, a
// bowstring, a hum or a ringing ray; their blasts from Age 3 on burst like crystal, with less thunder in them
const ELF_BANK = { musket: 'bow', pistol: 'bow', mvolley: 'volley', blunder: 'volley', rifle: 'laser', arifle: 'laser', burst: 'laser', slug: 'laser', mg: 'eburst', autocannon: 'eburst', flak: 'eburst', cannon: 'beam', tankgun: 'beam', artillery: 'beam', mortar: 'beam', rocket: 'beam' };
function swingBank(o) {
  const w = o && o.weapons ? o.weapons.find(x => x.melee) || o.weapons[0] : null, name = (w && w.name) || '';
  if (w && w.type === 'energy') return 'laser';
  if (/axe|maul|hammer|cleaver|great|tusk|horn|fist|claw|club|piston|drill|glaive|scythe/i.test(name) || (o && (o.cls === 'cav' || o.cls === 'arm' || o.cls === 'veh'))) return 'swingh';
  return 'swing';
}
const ARMOURED = { hinf: 1, cav: 1, arm: 1, veh: 1 };
function hitBank(e) {
  if (e.melee) {
    if (e.cls === 'str' || e.block) return e.type === 'blade' ? 'block' : 'blunt';
    if (e.type === 'energy') return 'zap';
    if (e.deflect) return Math.random() < 0.6 ? 'clash' : 'armor';
    if (ARMOURED[e.cls]) return e.type === 'pen' ? 'blunt' : Math.random() < 0.35 ? 'clash' : 'armor';
    return e.type === 'pen' ? 'blunt' : Math.random() < 0.25 ? 'clash' : 'flesh'; // (a quarter of the blows meet a blade or a shield boss)
  }
  const p = e.proj;
  if (p === 'arrow' || p === 'bolt') return e.cls === 'str' || e.block || e.deflect || e.cls === 'arm' || e.cls === 'veh' ? 'arrowhit' : Math.random() < 0.5 ? 'flesh' : null;
  if (p === 'bullet') {
    if (e.type === 'aa') return null;
    if (e.deflect || e.cls === 'arm' || e.cls === 'veh') return Math.random() < 0.3 ? 'ric' : 'ping';
    if (e.block || e.cls === 'ground' || e.cls === 'str') return Math.random() < 0.3 ? 'bdirt' : null;
    return Math.random() < 0.25 ? 'bflesh' : null;
  }
  if ((p === 'shell' || p === 'ball') && !e.splash && (e.cls === 'str' || e.block)) return 'ballhit';
  return null;
}

// ------------------------------------------------------------------------------------------------ the engine
export function createSfx(S, opt = {}) {
  const A = () => window.LF_AUDIO;
  const st = { ready: false, buf: null, clips: null, off: 0, pack: null, loading: false, err: null };
  let ctx = null, out = null, comp = null;
  const voices = [];                 // live one-shots: { src, g, bank, pri, end }
  const bankState = {};              // bank -> { tokens, last, n, clips[], lastClip }
  const queue = [];                  // this frame's requests
  const density = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }; // recent battle sounds per Age (decays), counts dropped ones too
  const loops = {};                  // slot key -> { src, g, f, p, name, id, fade }
  const seenPos = new Map();         // unit id -> [x, y, t] (speed for engines and hooves)
  let listener = { x: S.W / 2, y: S.MID, dist: 600, h: 500, toScreen: null }, paused = false, lastT = 0, enabled = true;
  const stats = { played: 0, dropped: 0, voices: 0, loops: 0, banks: {} }; // banks: how many played of each

  // pack: fetched in the background soon after the view starts; decoded once the context exists (the first click)
  const url = opt.url || new URL('../assets/next/sfx.json', import.meta.url).href;
  function fetchPack() {
    if (st.loading || st.pack) return; st.loading = true;
    fetch(url).then(r => { if (!r.ok) throw new Error('sfx pack ' + r.status); return r.json(); })
      .then(p => { st.pack = p; st.clips = p.clips; decode(); })
      .catch(e => { st.err = String(e); console.warn('sfx: ' + e); });
  }
  if (!(opt.delay < 0)) setTimeout(fetchPack, opt.delay != null ? opt.delay : 1500);
  function b64(s) { const bin = atob(s), n = bin.length, u = new Uint8Array(n); for (let i = 0; i < n; i++) u[i] = bin.charCodeAt(i); return u.buffer; }
  function decode() {
    if (!ctx || !st.pack || st.buf || st.decoding) return;
    st.decoding = true;
    const bytes = b64(st.pack.mp3);
    const done = buf => {
      st.buf = buf;
      // the timing click: where the decoder put it tells how far every clip moved (MP3 encoder delay)
      const d = buf.getChannelData(0), sr = buf.sampleRate, mark = st.pack.mark || 0.1, lim = Math.min(d.length, Math.round(sr * (mark + 0.1))); // (the first clip starts at mark + 0.2)
      let k = 0, m = 0; for (let i = 0; i < lim; i++) { const v = Math.abs(d[i]); if (v > m) { m = v; k = i; } }
      st.off = m > 0.2 ? k / sr - mark : 0;
      st.ready = true; st.pack.mp3 = null; // (the bytes are in the buffer now)
      Object.keys(ORC_BANKS).forEach((k, i) => setTimeout(() => { const s = clipsOf(k); s.made = s.made || B[k].made(ctx); }, 400 + i * 250)); // (made ahead, one at a time: no hitch when the first one is heard)
    };
    try { const p = ctx.decodeAudioData(bytes, done, e => { st.err = 'decode ' + e; }); if (p && p.catch) p.catch(e => { st.err = 'decode ' + e; }); }
    catch (e) { st.err = 'decode ' + e; }
  }
  function attach(c) {
    if (ctx) return;
    ctx = c;
    comp = ctx.createDynamicsCompressor(); // glue: a big battle stays loud without the shots clipping each other away
    comp.threshold.value = -20; comp.knee.value = 12; comp.ratio.value = 3.5; comp.attack.value = 0.004; comp.release.value = 0.25;
    out = ctx.createGain(); out.gain.value = 0.9;
    comp.connect(out);
    const L = A();
    out.connect(L && L.sfx ? L.sfx : ctx.destination);
    decode();
  }
  // the shared context (next/audio.js); a page without it makes its own on the first gesture
  if (A()) { A().onReady(attach); if (A().onPause) A().onPause(p => { paused = p; }); }
  else {
    const unlock = () => { if (ctx) return; const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; try { attach(new AC()); } catch (e) { /* no sound */ } };
    for (const k of ['pointerdown', 'keydown', 'touchend']) document.addEventListener(k, unlock, { capture: true, once: false });
  }

  function clipsOf(bank) {
    const s = bankState[bank] || (bankState[bank] = { tokens: B[bank].rate, last: 0, list: null, lastClip: -1 });
    if (!s.list && st.clips) s.list = Object.keys(st.clips).filter(k => B[bank].clips.some(p => k.startsWith(p)) && !st.clips[k][2]);
    return s;
  }

  // ---------------------------------------------------------------- where: gain, pan and dullness for a spot
  function place(x, y, h, carry) {
    const L = listener, dx = x - L.x, dy = y - L.y, dg = Math.hypot(dx, dy);
    const d = Math.hypot(dg, L.h * 0.55 + (h || 0) * 0.3);
    const ref = 300 * Math.sqrt(carry || 1);
    let g = Math.min(1, ref / Math.max(d, 1)); g = Math.pow(g, 1.15);
    let pan = 0, off = false;
    if (L.toScreen) { const p = L.toScreen(x, y, h || 0); pan = clamp(p.x, -1, 1) * 0.75; off = p.behind || p.x < -1.15 || p.x > 1.15 || p.y < -1.2 || p.y > 1.2; }
    if (off) g *= 0.45;
    const lp = clamp(19000 * Math.exp(-d / (1500 * (carry || 1))), off ? 700 : 1100, off ? 3500 : 19000);
    return { g, pan, lp, d };
  }

  // ---------------------------------------------------------------- one-shots
  function request(bank, x, y, opts) {
    if (!enabled || !bank || !B[bank]) return;
    const age = (opts && opts.age) || BANK_AGE[bank];
    if (age && density[age] != null) density[age] += (opts && opts.weight) || 1;
    if (paused) return;
    const q = { bank, x, y, h: (opts && opts.h) || 0, gain: (opts && opts.gain) || 0, delay: (opts && opts.delay) || 0, rate: (opts && opts.rate) || 1, pitch: opts && opts.pitch, global: B[bank].global || (opts && opts.global) };
    queue.push(q); return q; // (once played: q.ms, how long it sounds)
  }
  function flush(now) {
    if (!queue.length) return;
    if (!st.ready || !ctx || ctx.state !== 'running') { queue.length = 0; return; }
    // per bank: the loudest requests of this frame, within its rate and voice caps
    const byBank = new Map();
    for (const q of queue) {
      const b = B[q.bank], pl = q.global ? { g: 1, pan: 0, lp: 19000, d: 0 } : place(q.x, q.y, q.h, b.dist);
      q.pl = pl; q.loud = pl.g * db(b.gain + q.gain);
      if (q.loud < 0.004) { stats.dropped++; continue; }
      let a = byBank.get(q.bank); if (!a) byBank.set(q.bank, a = []); a.push(q);
    }
    queue.length = 0;
    for (const [bank, list] of byBank) {
      const b = B[bank], s = clipsOf(bank);
      s.tokens = Math.min(b.rate * 0.6 + 1, s.tokens + (now - s.last) * b.rate); s.last = now;
      list.sort((p, q) => q.loud - p.loud);
      const live = voices.filter(v => v.bank === bank).length;
      let n = Math.min(list.length, Math.floor(s.tokens), Math.max(0, b.max - live) + 1);
      if (n <= 0) { stats.dropped += list.length; continue; }
      // a crowd of the same sound in one frame: the ones that play are a little louder for the rest (never more than +5 dB)
      const lift = list.length > n ? Math.min(5, 3 * Math.log2(list.length / n)) : 0;
      for (let i = 0; i < n; i++) { const q = list[i]; if (play(q, b, s, lift, now)) s.tokens -= 1; }
      stats.dropped += list.length - n;
    }
  }
  function play(q, b, s, lift, now) {
    let bank = q.bank, pl = q.pl;
    if (b.far && pl.d > FAR) { bank = b.far; b = B[bank]; s = clipsOf(bank); } // past FAR a blast is a dull roll
    const synth = b.made && (s.made || (s.made = b.made(ctx))), list = s.list; if (!synth && (!list || !list.length)) return false; // synth: a sound made here, not a clip
    let k = synth ? 0 : Math.floor(Math.random() * list.length); if (!synth && k === s.lastClip && list.length > 1) k = (k + 1) % list.length; s.lastClip = k;
    const c = synth ? [0, synth.duration] : st.clips[list[k]], start = synth ? 0 : c[0] + st.off, dur = c[1];
    const pri = b.pri * 10 + q.loud * 10;
    // voices: drop this one, or make room by stopping the weakest older voice
    const own = voices.filter(v => v.bank === bank);
    if (own.length >= b.max) { const w = own.reduce((m, v) => v.pri < m.pri ? v : m, own[0]); if (w.pri > pri) return false; stopVoice(w); }
    if (voices.length >= MAX_VOICES) { const w = voices.reduce((m, v) => v.pri < m.pri ? v : m, voices[0]); if (w.pri > pri) return false; stopVoice(w); }
    const t0 = ctx.currentTime + 0.005 + (q.delay || 0);
    const src = ctx.createBufferSource(); src.buffer = synth || st.buf;
    src.playbackRate.value = q.rate * (1 + (Math.random() * 2 - 1) * (q.pitch != null ? q.pitch : b.pitch));
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = pl.lp; f.Q.value = 0.5;
    const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null; if (p) p.pan.value = pl.pan;
    const g = ctx.createGain(); const v0 = Math.min(1.6, q.loud * db(lift + rnd(-1.2, 1.2)));
    g.gain.value = v0;
    src.connect(f); if (p) { f.connect(p); p.connect(g); } else f.connect(g); g.connect(comp);
    const len = b.cut ? Math.min(dur, b.cut + Math.random() * (dur - b.cut)) : dur;
    if (b.cut && len < dur) { g.gain.setValueAtTime(v0, t0 + len / src.playbackRate.value - 0.06); g.gain.linearRampToValueAtTime(0, t0 + len / src.playbackRate.value); }
    src.start(t0, Math.max(0, start), len); q.ms = Math.round(len / src.playbackRate.value * 1000);
    const v = { src, g, bank, pri, end: t0 + len / src.playbackRate.value + 0.05 };
    src.onended = () => { const i = voices.indexOf(v); if (i >= 0) voices.splice(i, 1); try { src.disconnect(); f.disconnect(); if (p) p.disconnect(); g.disconnect(); } catch (e) { /* gone */ } };
    voices.push(v); stats.played++; stats.banks[bank] = (stats.banks[bank] || 0) + 1;
    return true;
  }
  function stopVoice(v) {
    const i = voices.indexOf(v); if (i >= 0) voices.splice(i, 1);
    try { const t = ctx.currentTime; v.g.gain.cancelScheduledValues(t); v.g.gain.setValueAtTime(v.g.gain.value, t); v.g.gain.linearRampToValueAtTime(0, t + 0.04); v.src.stop(t + 0.05); } catch (e) { /* ended */ }
  }

  // ---------------------------------------------------------------- loops (engines, hooves, the distant battle)
  function loopSlot(key, name, want, pan, lp, rate) {
    let L = loops[key];
    if (L && L.name !== name) { fadeLoop(L, 0.3); delete loops[key]; L = null; }
    if (!L) {
      if (want <= 0.002 || !st.ready) return;
      const c = st.clips[name]; if (!c) return;
      const src = ctx.createBufferSource(); src.buffer = st.buf; src.loop = true;
      src.loopStart = c[0] + st.off; src.loopEnd = c[0] + st.off + c[1];
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp;
      const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f); if (p) { f.connect(p); p.connect(g); } else f.connect(g); g.connect(comp);
      src.start(ctx.currentTime + 0.01, src.loopStart + Math.random() * c[1] * 0.9);
      L = loops[key] = { src, f, p, g, name, quiet: 0 };
    }
    const t = ctx.currentTime;
    L.g.gain.setTargetAtTime(want, t, 0.15);
    L.f.frequency.setTargetAtTime(lp, t, 0.15);
    if (L.p) L.p.pan.setTargetAtTime(pan, t, 0.15);
    if (rate) L.src.playbackRate.setTargetAtTime(rate, t, 0.3);
    L.quiet = want <= 0.002 ? L.quiet + 1 : 0;
  }
  function fadeLoop(L, t) { try { const n = ctx.currentTime; L.g.gain.setTargetAtTime(0, n, t / 3); L.src.stop(n + t + 0.1); } catch (e) { /* done */ } }
  function stopLoops() { for (const k in loops) { fadeLoop(loops[k], 0.2); delete loops[k]; } }

  // which engine a unit runs (null: a beast, a balloon, a walking tree)
  function engineOf(u) {
    const d = u.def || {}, look = d.look || '', race = d.race || '', key = u.key || '', age = ageOf(u);
    const beast = (race === 'orc' && /vulture|(^|_)(blood)?roc$|carrion|crow|mammoth|rhino|howdah|behemoth|rampager/.test(key)) ||
                  (race === 'elf' && /swan|owl|hawk|swift|dragonfly|moth|moonwood|heartwood|strider|starwood|giant|comet/.test(key));
    if (beast) return race === 'orc' ? orcEngine(u, key, age) : null;
    if (u.fly) {
      if (look === 'balloon' || look === 'airship' || look === 'skiff') return age >= 2 && /airship|barge|zeppelin/.test(key + look) ? 'prop' : null;
      if (!u.plane) return age >= 5 ? 'gothic' : 'heli';
      return age <= 3 ? 'prop' : age === 4 ? 'jet' : 'gothic';
    }
    if (u.cls !== 'arm' && u.cls !== 'veh') return null;
    if (age <= 2) return look === 'ironclad' ? 'tank' : null;
    return age >= 5 ? 'gothic' : 'tank';
  }
  const SLOTS = { tank: 3, prop: 3, jet: 2, heli: 2, gothic: 3, gallop: 1 };
  function updateLoops(g, o, dt) {
    if (!st.ready || !ctx) return;
    if (paused || !g || g.winner || g.result) { stopLoops(); return; }
    const cand = { tank: [], prop: [], jet: [], heli: [], gothic: [] }; let hooves = 0, hx = 0, hy = 0, hw = 0;
    const t = g.t;
    for (const u of g.units) {
      if (!u.alive) continue;
      const sp = seenPos.get(u.id); let spd = 0;
      if (sp) { const dtt = t - sp[2]; if (dtt > 0.05) { spd = Math.hypot(u.x - sp[0], u.y - sp[1]) / dtt; sp[0] = u.x; sp[1] = u.y; sp[2] = t; sp[3] = spd; } else spd = sp[3] || 0; }
      else seenPos.set(u.id, [u.x, u.y, t, 0]);
      if (o.seeable && !o.seeable(u)) continue;
      if (u.cls === 'cav' && !u.fly && spd > 18 && ageOf(u) <= 2) {
        const pl = place(u.x, u.y, 0, 0.6); if (pl.g > 0.05) { hooves += pl.g; hx += u.x * pl.g; hy += u.y * pl.g; hw += pl.g; }
        continue;
      }
      const e = engineOf(u); if (!e) continue;
      const h = u.fly ? (S.altOf ? S.altOf(u) * 1.4 : 60) : 0, pl = place(u.x, u.y, h, u.fly ? 1.3 : 1);
      const run = u.fly ? 1 : clamp(spd / ((u.def && u.def.speed) || 20), 0, 1);
      cand[e].push({ u, pl, run, w: pl.g * (u.fly ? 1 : 0.55 + 0.45 * run) });
    }
    if (seenPos.size > g.units.length * 2 + 200) { const live = new Set(g.units.map(u => u.id)); for (const k of seenPos.keys()) if (!live.has(k)) seenPos.delete(k); }
    const used = new Set();
    for (const e in cand) {
      const list = cand[e].sort((a, b) => b.w - a.w), n = SLOTS[e];
      // keep a slot on the unit it already follows while that unit is still among the loudest, so engines do not hop
      const top = list.slice(0, n), ids = new Set(top.map(c => c.u.id));
      const free = []; for (let i = 0; i < n; i++) { const k = e + i, L = loops[k]; if (!L || !ids.has(L.id)) free.push(k); else ids.delete(L.id); }
      for (const c of top) {
        let k = null; for (let i = 0; i < n; i++) if (loops[e + i] && loops[e + i].id === c.u.id) k = e + i;
        if (!k) { k = free.shift(); if (!k) continue; }
        const names = LOOP[e], name = names[(c.u.id % names.length)];
        const gain = clamp(c.w, 0, 1) * db(e === 'tank' ? -6 : e === 'gothic' ? -7 : -5) * (c.u.fly ? 1 : 0.6 + 0.4 * c.run);
        const rate = (c.u.fly ? 1 : 0.85 + 0.25 * c.run) * (e === 'gothic' && c.u.fly ? 1.25 : 1) * (1 + (c.u.id % 7 - 3) * 0.015);
        loopSlot(k, name, gain, c.pl.pan, c.pl.lp, rate); if (loops[k]) loops[k].id = c.u.id; used.add(k);
      }
      for (let i = 0; i < n; i++) { const k = e + i; if (!used.has(k) && loops[k]) { loopSlot(k, loops[k].name, 0, 0, 2000); if (loops[k].quiet > 60) { fadeLoop(loops[k], 0.1); delete loops[k]; } } }
    }
    // hooves: one loop for the riders near the listener, louder the more of them
    if (hw > 0) { const pl = place(hx / hw, hy / hw, 0, 0.6); loopSlot('gallop', 'gallop', clamp(Math.sqrt(hooves) * 0.35, 0, 0.8) * db(-4), pl.pan, pl.lp, 1); used.add('gallop'); }
    else if (loops.gallop) { loopSlot('gallop', 'gallop', 0, 0, 2000); if (loops.gallop.quiet > 60) { fadeLoop(loops.gallop, 0.1); delete loops.gallop; } }
    // the distant battle: the busiest Age's bed, as loud as the fighting is dense (sounds per second, dropped ones too)
    let best = 0, ba = 0; for (const a in density) { density[a] *= Math.exp(-dt / 2.5); if (density[a] > best) { best = density[a]; ba = +a; } }
    const rateNow = best / 2.5, zoomOut = clamp((listener.dist - 400) / 1400, 0, 1);
    const bedG = ba ? clamp(Math.log2(1 + rateNow / 6) * 0.22, 0, 0.75) * (0.7 + 0.5 * zoomOut) : 0;
    for (const a in BEDS) { const k = 'bed' + a, want = +a === ba ? bedG : 0; if (want > 0.002 || loops[k]) { loopSlot(k, BEDS[a], want * db(-3), 0, 2600 + 6000 * (1 - zoomOut)); if (loops[k] && loops[k].quiet > 90) { fadeLoop(loops[k], 0.1); delete loops[k]; } } }
    stats.loops = Object.keys(loops).length;
  }

  // ---------------------------------------------------------------- events -> sounds
  function event(e, vis, src, race = raceOf(src)) { // race: whose shot, blow or blast it is
    if (!enabled || !e) return;
    const loudAnyway = e.k === 'nuke' || e.k === 'lance' || e.k === 'strike' || e.k === 'plasmafire' || (e.k === 'death' && e.hq);
    if (!vis && !loudAnyway) { // unseen: it still counts toward the distant battle, but plays nothing
      if (e.k === 'fire' || e.k === 'swing') { const a = ageOf(src); if (density[a] != null) density[a] += 0.5; }
      return;
    }
    switch (e.k) {
      case 'fire': {
        const gun = fireBank(e, src), bank = (race === 'elf' && ELF_BANK[gun]) || gun, age = ageOf(src), h = src && src.fly ? 60 : 0;
        if (e.proj === 'bomb') { request('bombfall', e.tx, e.ty, { age, gain: -2 }); break; }
        if (!bank) break;
        if (race === 'orc' && orcSound('fire', bank, e, src, age, (b, o) => request(b, e.x, e.y, { age, h, ...o }))) { if (bank === 'artillery' || bank === 'mortar') request('whistle', e.tx, e.ty, { delay: 0.25 + Math.random() * 0.3, gain: -2, rate: 0.85 }); break; }
        request(bank, e.x, e.y, { age, h });
        // archers and musketeers loosing together: a volley on top when many fire in the same moment
        if (bank === 'bow') queueVolley('volley', e.x, e.y, age);
        else if (bank === 'musket') queueVolley('mvolley', e.x, e.y, age);
        if (bank === 'artillery' || bank === 'mortar') request('whistle', e.tx, e.ty, { delay: 0.25 + Math.random() * 0.3, gain: -3 });
        if (bank === 'bow' && Math.random() < 0.08) request('arrowby', e.tx, e.ty, { delay: 0.3 });
        break;
      }
      case 'swing': if (race !== 'orc' || !orcSound('swing', swingBank(src), e, src, ageOf(src), (b, o) => request(b, e.x, e.y, { age: ageOf(src), ...o }))) request(swingBank(src), e.x, e.y, { age: ageOf(src) }); break;
      case 'hit': { const b = opt.hits && !opt.hits(e) ? null : hitBank(e); // (opt.hits: whether they are its to play; impact.js plays them in layers)
        if (b) request(b, e.x, e.y, { h: e.a ? e.a * 1.4 : 0, gain: e.dmg != null && e.dmg < 8 ? -4 : 0 }); break; }
      case 'boom': {
        if (e.x == null) break;
        if (e.type === 'aa') { request('airburst', e.x, e.y, { h: 60 }); break; }
        if (e.type === 'pierce') break;
        const TR = S.Terrain || window.LanefrontTerrain, map = opt.map && opt.map();
        const tw = map && TR ? TR.typeAt(map, e.x, e.y) : null, wet = TR && tw != null && (tw === TR.WATER || tw === TR.DEEP || tw === TR.SEA || tw === TR.FORD);
        if (wet) { request('splash', e.x, e.y); break; }
        if (e.burn) { request('napalm', e.x, e.y); break; }
        const size = (e.r || 14) * Math.sqrt(Math.max(20, e.dmg || 100) / 200);
        const bank = size < 14 ? 'boom_s' : size < 34 ? 'boom_m' : 'boom_l', soft = race === 'elf' && e.proj && e.ag > 2, orc = race === 'orc';
        if (soft) request(bank === 'boom_l' ? 'plasma' : 'eburst', e.x, e.y, { age: e.ag, gain: bank === 'boom_s' ? 0 : 3 });
        request(bank, e.x, e.y, { gain: (bank === 'boom_s' && size < 8 ? -4 : 0) - (soft ? 6 : 0) + (orc ? 1.5 : 0), rate: orc ? 0.86 : 1 });
        if (orc) orcSound('boom', bank, e, src, e.ag || 1, (b, o) => request(b, e.x, e.y, o));
        if (bank === 'boom_l' && Math.random() < 0.5) request('debris', e.x, e.y, { delay: 0.5 + Math.random() * 0.4 });
        break;
      }
      case 'death': {
        if (e.kind === 'building' || e.cls === 'str') {
          if (e.hq) request('collapse_hq', e.x, e.y, { global: true });
          else request((e.age || 1) <= 2 && Math.random() < 0.6 ? 'collapse_w' : 'collapse_s', e.x, e.y);
          break;
        }
        if (e.fly) { request('crash', e.x, e.y, { delay: 0.6 }); request('dive', e.x, e.y, { h: 40 }); break; }
        if (e.cls === 'arm' || e.cls === 'veh') { request('vehdie', e.x, e.y); break; }
        if (e.kt !== 'energy' && Math.random() < 0.3) request('grunt', e.x, e.y);
        if (e.cls === 'cav') request('fall', e.x, e.y, { delay: 0.3 });
        break;
      }
      case 'strike': // a base strike leaving: bombers, an ICBM, the orbital lance or the plasma cannon charging
        if (e.kind === 'icbm') request('rocket', e.x, e.y, { rate: 0.55, gain: 4 });
        else if (e.kind === 'orbital' || e.kind === 'plasma') request('charge', e.tx, e.ty, { global: true, gain: -4 });
        break;
      case 'nuke': request('nuke', e.x, e.y, { global: true }); break;
      case 'lance': case 'orbital': request('lance', e.x, e.y); break;
      case 'plasmafire': request('plasma', e.tx != null ? e.tx : e.x, e.ty != null ? e.ty : e.y); break;
      case 'intercept': request('rocket', e.x, e.y, { rate: 1.15, gain: -3 }); if (e.hit) request('airburst', e.x, e.y, { delay: 0.9, h: 80 }); break; // (as long as its flight up is seen: exhaust.js)
      case 'veilhit': case 'domehit': case 'shield': request(e.broke ? 'shieldbreak' : 'shield', e.x, e.y, { h: e.h || 40 }); break;
      case 'domebreak': case 'wardbreak': request('shieldbreak', e.x, e.y); break;
      case 'ram': { // counter-artillery: its gun, beam, light, thrown charge or howl
        const a5 = ageOf(src) >= 5;
        if (e.kind === 'horn') request('howl', e.x, e.y, { rate: a5 ? 0.86 : 1, h: 30 });
        else if (e.kind === 'gun') request('autocannon', e.x, e.y, { rate: 1.35, h: 30 });
        else if (e.kind === 'laser') request('beam', e.x, e.y, { rate: 1.2, h: 30 });
        else if (e.kind === 'magic') request('eburst', e.x, e.y, { rate: a5 ? 1.15 : 1.35, h: 30 });
        else request('mortar', e.x, e.y, { rate: 1.25, gain: 3, h: 30 });
        break;
      }
      case 'shellkill': request(e.kind === 'magic' ? 'shield' : 'airburst', e.x, e.y, { h: 90, gain: 3 }); if (e.kind === 'horn') request('debris', e.x, e.y, { h: 60, delay: 0.15 }); break;
      case 'zap': case 'fork': if (!opt.spells || opt.spells(e)) request('zap', e.x, e.y, { gain: e.k === 'fork' ? -2 : 0 }); break; // (opt.spells: whether it is lightning. A fireball is heard when it lands: impact.js)
      case 'emp': request('emp', e.x, e.y); break;
      case 'heal': if (Math.random() < 0.3) request('heal', e.x, e.y); break;
      case 'massheal': case 'revive': case 'ward': request('heal', e.x, e.y, { gain: 4 }); break;
      case 'root': request('treefall', e.x, e.y, { rate: 1.4, gain: -6 }); break;
      case 'claymore': request('boom_s', e.x, e.y); break;
      case 'impale': request('flesh', e.x, e.y); break;
      case 'wirecrush': request('ping', e.x, e.y, { gain: -4 }); break;
      case 'collapse': request('collapse_w', e.x, e.y, { gain: -3 }); break;
      case 'treefall': request('treefall', e.x, e.y); break;
      case 'wallbreak': case 'crush': request('wallbreak', e.x, e.y); break;
      // (a building finished, levelled or refitted: next/lively.js and next/juice.js play those)
    }
  }
  // volleys: when several bows or muskets fire close together within a quarter second, play one volley over them
  const volleyAcc = {};
  function queueVolley(bank, x, y, age) {
    const now = performance.now() / 1000, v = volleyAcc[bank] || (volleyAcc[bank] = { n: 0, t: 0, x: 0, y: 0, played: 0 });
    if (now - v.t > 0.35) { v.n = 0; v.x = 0; v.y = 0; } v.t = now; v.n++; v.x += x; v.y += y;
    if (v.n >= 5 && now - v.played > 1.2) { v.played = now; request(bank, v.x / v.n, v.y / v.n, { age }); v.n = 0; v.x = v.y = 0; }
  }

  // ---------------------------------------------------------------- each frame
  function frame(g, o, L, dt) {
    if (L) Object.assign(listener, L);
    const now = ctx ? ctx.currentTime : 0;
    paused = !!(A() && A().paused) || !!listener.backdrop; // (behind the title screen the battle is a backdrop: silent)
    if (paused) queue.length = 0;
    flush(now);
    updateLoops(g, o || {}, Math.min(0.25, dt || 0));
    stats.voices = voices.length;
  }

  // a bug here must never stop the view's own event handling or drawing: note the first error (stats().err) and carry on
  const safe = f => function () { try { return f.apply(null, arguments); } catch (err) { if (!st.err) { st.err = 'play ' + (err && err.message); console.warn('sfx', err); } } };
  return {
    event: safe(event), frame: safe(frame), request: safe(request),
    reset() { queue.length = 0; seenPos.clear(); for (const a in density) density[a] = 0; if (ctx) { stopLoops(); for (const v of voices.slice()) stopVoice(v); } },
    enable(on) { enabled = on !== false; if (!enabled && ctx) { stopLoops(); queue.length = 0; } },
    stats() { return Object.assign({ ready: st.ready, err: st.err, offset: +st.off.toFixed(4), state: ctx && ctx.state }, stats); },
    banks: B, fireBank, hitBank, swingBank, engineOf, // (tests)
    get ready() { return st.ready; },
    preload: fetchPack,
  };
}
