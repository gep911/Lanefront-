/* Lanefront: the soundtrack. Plain script, loaded after next/audio.js (which owns the AudioContext and the Music volume).
   It only reads the game state (window.LF from ui.js); nothing here touches the sim, so online play is unaffected.

   What plays when
   - The title screen and the online lobby (the battle behind them is a backdrop): the menu theme.
   - In a match: your Age's music (Medieval, Gunpowder, World War, Modern, Techgothic), in one of two moods.
     calm   while the armies build up and between fights
     battle once a real fight is on (about 8 units shooting or being hit, smoothed over a few seconds) or your
            buildings take damage; back to calm after 20 s of quiet (and never sooner than 30 s after the fight began)
     Each mood is a short playlist: tracks follow each other with crossfades, and a mood you come back to resumes where
     it left off. Advancing an Age crossfades into the new Age's music.
   - Paused, or the menu or codex open over a match: the music drops to a muffled murmur until you resume.
   - The match won or lost: a victory or defeat piece, then the Age's calm music, quietly.
   - The counter sandbox: the Age of the armies on the field, calm or battle the same way.
   Tracks are MP3 files in assets/music/ (credits: assets/CREDITS.md, Music). They are loaded with fetch() into blob: URLs,
   because the claude.ai viewer allows media only from data: and blob: URLs, and played by <audio> elements routed into
   LF_AUDIO.music, so only what plays is decoded. Each file is levelled when it is made (tools/make-music.sh), so they need
   no gain here beyond the mood's own.
   Debug and tests: window.LF_MUSIC = { state(), lib, force(slot|null), skip() }. */
(function (root) {
'use strict';
const A = root.LF_AUDIO;
if (!A || root.LF_MUSIC) return;
const DIR = 'assets/music/';
const AGE_NAME = ['', 'Medieval', 'Gunpowder', 'World War', 'Modern', 'Techgothic'];

// ---- the soundtrack: file, title, author, license (with its page) per track
const OGA = 'https://opengameart.org/content/';
const BY3 = 'CC BY 3.0', BY4 = 'CC BY 4.0', ZERO = 'CC0', OBY3 = 'OGA-BY 3.0';
const t = (file, title, by, license, page, more) => Object.assign({ file, title, by, license, url: OGA + page }, more || {});
const LIB = {
  menu: [
    t('menu-fall-of-arcana.mp3', 'The Fall of Arcana', 'Matthew Pablo (www.matthewpablo.com)', BY3, 'the-fall-of-arcana-epic-game-theme-music')
  ],
  1: { // Medieval: lute, fiddle and flute while the armies gather; strings, horns and war drums when they meet
    calm: [
      t('a1-calm-old-tower-inn.mp3', 'Medieval: The Old Tower Inn', 'RandomMind', ZERO, 'medieval-the-old-tower-inn'),
      t('a1-calm-woodland-fantasy.mp3', 'Woodland Fantasy', 'Matthew Pablo (www.matthewpablo.com)', BY3, 'woodland-fantasy'),
      t('a1-calm-bards-tale.mp3', "Medieval: The Bard's Tale", 'RandomMind', ZERO, 'medieval-the-bards-tale')
    ],
    battle: [
      t('a1-battle-theme-a.mp3', 'Battle Theme A', 'cynicmusic', ZERO, 'battle-theme-a'),
      t('a1-battle-heroic-demise.mp3', 'Heroic Demise', 'Matthew Pablo (www.matthewpablo.com)', BY3, 'heroic-demise-updated-version')
    ]
  },
  2: { // Gunpowder: baroque and period orchestra; an age-of-sail battle and a soaring symphonic charge
    calm: [
      t('a2-calm-baroque-opusendo.mp3', 'Baroque Opusendo', 'Alexandr Zhelanov', BY4, 'baroque-opusendo'),
      t('a2-calm-southern-pastures.mp3', 'Southern Pastures', 'Matthew Pablo (www.matthewpablo.com)', BY3, 'southern-pastures-miniature-suite-for-orchestra')
    ],
    battle: [
      t('a2-battle-blackmoor-tides.mp3', 'Blackmoor Tides (no chants)', 'Matthew Pablo (www.matthewpablo.com)', BY3, 'blackmoor-tides-epic-pirate-battle-theme'),
      t('a2-battle-thunderchild.mp3', 'Airship Thunderchild', 'Otto Halmén', OBY3, 'airship-thunderchild')
    ]
  },
  3: { // World War: a lament and a slow military march; a snare-driven combat march and a colossal orchestral clash
    calm: [
      t('a3-calm-lament-of-the-war.mp3', 'Lament of the War', 'Cethiel', ZERO, 'laments-of-the-war'),
      t('a3-calm-solemn-march.mp3', 'Solemn March', 'Yubatake', BY4, 'solemn-march')
    ],
    battle: [
      t('a3-battle-tread-of-war.mp3', 'The Tread of War', 'Jonathan Shaw (www.jshaw.co.uk)', BY3, 'the-tread-of-war-rpg-orchestral-essentials-military-music'),
      t('a3-battle-wasteland-showdown.mp3', 'Wasteland Showdown', 'Matthew Pablo (www.matthewpablo.com)', BY3, 'wasteland-showdown-battle-music')
    ]
  },
  4: { // Modern: covert-ops tension; action-film drums, hybrid rhythms and synths
    calm: [
      t('a4-calm-covert-operations.mp3', 'Covert Operations', 'artisticdude', ZERO, 'covert-operations'),
      t('a4-calm-enemy-spotted.mp3', 'Enemy Spotted', 'Alexandr Zhelanov', BY3, 'enemy-spotted')
    ],
    battle: [
      t('a4-battle-dream-raid.mp3', 'Dream Raid (Part I)', 'Matthew Pablo (www.matthewpablo.com)', BY3, 'dream-raid-cinematic-action-soundtrack'),
      t('a4-battle-wasteland-overdrive.mp3', 'Wasteland Overdrive (no choirs)', 'Matthew Pablo (www.matthewpablo.com)', BY3, 'wasteland-overdrive'),
      t('a4-battle-perpetual-tension.mp3', 'Perpetual Tension', 'Zander Noriega', BY3, 'perpetual-tension')
    ]
  },
  5: { // Techgothic: dark drones and a haunted castle; choir chants, industrial war and symphonic metal
    calm: [
      t('a5-calm-iron-wasteland.mp3', 'Iron Wasteland', 'Alexandr Zhelanov', BY4, 'iron-wasteland'),
      t('a5-calm-dark-shrine.mp3', 'Dark Shrine Loop', 'qubodup, after yd', ZERO, 'dark-shrine-loop'),
      t('a5-calm-modern-castle.mp3', 'Modern Castle Atmosphere', 'Bogart VGM', BY4, 'modern-castle-atmosphere')
    ],
    battle: [
      t('a5-battle-colossus.mp3', 'Colossal Boss Battle Theme', 'Matthew Pablo (www.matthewpablo.com)', BY3, 'colossal-boss-battle-theme'),
      t('a5-battle-act-of-war.mp3', 'Act of War', 'Alexandr Zhelanov', BY3, 'act-of-war'),
      t('a5-battle-boss-battle-2.mp3', 'Boss Battle #2 (symphonic metal)', 'nene', ZERO, 'boss-battle-2-symphonic-metal')
    ]
  },
  win: [t('win-lively-meadow.mp3', 'Lively Meadow (Victory Fanfare and Song)', 'Matthew Pablo (www.matthewpablo.com)', BY3, 'lively-meadow-victory-fanfare-and-song')],
  lose: [t('lose-the-fallen.mp3', 'The Fallen', 'Jonathan Shaw (www.jshaw.co.uk)', BY3, 'the-fallen-rpg-orchestral-essentials-defeated-music')]
};
const MOOD_GAIN = { menu: 1, calm: 0.85, battle: 1, win: 1, lose: 1 };
const XF = { calm: 6, battle: 2.5, menu: 3, age: 3.5, end: 2 }; // crossfade seconds into each mood (end: into a sting)
const DUCK = 0.3, DUCK_HZ = 900, AFTER = 0.55; // paused: level and muffle; after the match: level of the calm music

// ---- slots: 'menu', 'a<age>.calm', 'a<age>.battle', 'win', 'lose'
function listOf(slot) {
  if (slot === 'menu' || slot === 'win' || slot === 'lose') return LIB[slot];
  const m = /^a(\d)\.(calm|battle)$/.exec(slot); if (!m) return [];
  // an Age with no tracks yet borrows the nearest Age below that has some
  for (let a = +m[1]; a >= 1; a--) { const l = LIB[a] && LIB[a][m[2]]; if (l && l.length) return l; }
  return [];
}
const moodOf = slot => slot.indexOf('.') > 0 ? slot.split('.')[1] : slot;

// ---- files: fetched once into blob: URLs (a failed fetch, as on file://, falls back to the plain path)
const urls = new Map();
function load(tr) {
  if (!urls.has(tr.file)) {
    const path = DIR + tr.file;
    const p = (typeof fetch === 'function' ? fetch(path).then(r => { if (!r.ok) throw new Error(r.status + ' ' + path); return r.blob(); }).then(b => URL.createObjectURL(b)) : Promise.reject(new Error('no fetch')))
      .catch(err => { if (location.protocol === 'file:') return path; console.warn('music: could not load', path, err && err.message || err); tr.bad = true; return null; });
    urls.set(tr.file, p);
  }
  return urls.get(tr.file);
}
function prefetch(slot) { const l = listOf(slot); if (l.length) load(l[0]); }

// ---- the graph: voices (<audio> -> gain) -> mood bus -> duck (gain + low-pass) -> LF_AUDIO.music
let ctx = null, bus = null, lp = null;
const voices = [];
function setup(c) {
  ctx = c;
  lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 20000; lp.Q.value = 0.5;
  bus = ctx.createGain(); bus.gain.value = 1;
  bus.connect(lp); lp.connect(A.music);
  for (let i = 0; i < 3; i++) {
    const el = new Audio(); el.preload = 'auto'; el.loop = false;
    let src = null; try { src = ctx.createMediaElementSource(el); } catch (e) { console.warn('music: no media source', e); return; }
    const g = ctx.createGain(); g.gain.value = 0; src.connect(g); g.connect(bus);
    voices.push({ el, g, tr: null, slot: '', on: false, startAt: 0 });
  }
  tick();
}
function ramp(p, v, sec) { const n = ctx.currentTime; p.cancelScheduledValues(n); p.setValueAtTime(p.value, n); p.linearRampToValueAtTime(v, n + Math.max(0.02, sec)); }
function stopVoice(v, sec) {
  if (!v.on) return;
  v.on = false; ramp(v.g.gain, 0, sec);
  if (v.tr && v.slot && moodOf(v.slot) !== 'win' && moodOf(v.slot) !== 'lose') pos.set(v.tr.file, v.el.currentTime); // resume here later
  const el = v.el, tr = v.tr;
  setTimeout(() => { if (!v.on && v.tr === tr) { try { el.pause(); } catch (e) { /* gone */ } } }, sec * 1000 + 120);
}
const pos = new Map(); // file -> where it stopped
let cur = null; // the voice playing the current slot
let pending = null; // a start waiting on its file

// start a track of a slot, crossfading over sec
function start(slot, tr, sec, from) {
  const token = pending = { slot, tr };
  load(tr).then(url => {
    if (pending !== token) return; pending = null;
    if (!url) { tr.bad = true; return; }
    const v = voices.find(x => !x.on && x !== cur) || voices.find(x => x !== cur);
    if (!v) return;
    if (v.on) stopVoice(v, 0.05);
    const old = cur;
    v.tr = tr; v.slot = slot; v.on = true; v.startAt = ctx.currentTime;
    if (v.el.src !== url) v.el.src = url;
    let at = from != null ? from : (pos.get(tr.file) || 0);
    const go = () => {
      const d = v.el.duration;
      if (isFinite(d) && at > d - 15) at = 0; // too near the end to resume: from the top
      try { v.el.currentTime = at; } catch (e) { /* not seekable yet */ }
      const pr = v.el.play();
      if (pr && pr.catch) pr.catch(() => { // refused (no gesture yet) or cut short by a new load: silence it; tick starts the slot again
        if (!v.on || v.tr !== tr) return;
        v.on = false; v.g.gain.cancelScheduledValues(ctx.currentTime); v.g.gain.setValueAtTime(0, ctx.currentTime);
        if (cur === v) cur = null;
      });
    };
    if (v.el.readyState >= 1) go(); else v.el.addEventListener('loadedmetadata', go, { once: true });
    const n = ctx.currentTime, gp = v.g.gain; // a reused voice fades in from silence
    gp.cancelScheduledValues(n); gp.setValueAtTime(0, n); gp.linearRampToValueAtTime(MOOD_GAIN[moodOf(slot)] || 1, n + Math.max(0.02, sec));
    if (old && old !== v) stopVoice(old, sec);
    cur = v;
    A.nowPlaying({ title: tr.title, by: tr.by, license: tr.license, url: tr.url, mood: label(slot) });
  });
}
function label(slot) {
  if (slot === 'menu') return 'title theme';
  if (slot === 'win') return 'victory'; if (slot === 'lose') return 'defeat';
  const m = /^a(\d)\.(\w+)$/.exec(slot); return m ? AGE_NAME[+m[1]] + ', ' + m[2] : slot;
}
// the next track of a slot's playlist (in order from a random start, skipping broken files)
const order = new Map();
function pick(slot, after) {
  const l = listOf(slot).filter(x => !x.bad); if (!l.length) return null;
  if (after) { const i = l.indexOf(after); return l[(i + 1) % l.length]; }
  if (!order.has(slot)) order.set(slot, l[Math.floor(Math.random() * l.length)]);
  return order.get(slot);
}

// ---- what the game wants: slot, duck, level
const st = { g: null, slot: '', want: '', mood: 'calm', heat: 0, calmT: 0, battleT: 0, hit: -1e9, age: 1, ended: null, endDone: false, endSlot: '', force: null };
let backdrop = null; const lastHp = new Map();
const shown = id => { const e = document.getElementById(id); return !!e && !e.hidden; };
function sense(dt) {
  const L = root.LF, g = L && L.game ? L.game() : null;
  if (!g) return { slot: 'menu', duck: false };
  if (shown('screen') && !shown('resumeB')) backdrop = g; // the title screen before a match: the battle behind it is a backdrop
  if (g === backdrop) { st.ended = null; return { slot: 'menu', duck: false }; }
  if (g !== st.g) { st.g = g; st.mood = 'calm'; st.heat = 0; st.hit = -1e9; st.battleT = st.calmT = 0; lastHp.clear(); } // a new match starts calm
  const me = L.me ? L.me() : 0, seat = L.seat ? L.seat() : 0, c = g.cmdrs && g.cmdrs[seat];
  const P = g.players && g.players[c ? c.pl : me];
  let age = P && P.age || 1;
  if (g.mode !== 'match') { // the sandbox: the armies' Age
    age = 1; for (const u of g.units) if (u.alive && u.def && u.def.age > age) age = u.def.age;
  }
  st.age = Math.max(1, Math.min(5, age));
  // the end of a match: a victory or defeat piece once, then the calm music
  if (g.winner && g.mode === 'match') {
    if (st.ended !== g) { st.ended = g; st.endDone = false; const ws = g.winner === 'draw' ? -1 : g.winner === 'player' ? 0 : 1; st.endSlot = ws === me ? 'win' : 'lose'; }
    if (!st.endDone && listOf(st.endSlot).length) return { slot: st.endSlot, duck: false };
    return { slot: 'a' + st.age + '.calm', duck: A.paused, level: AFTER };
  }
  st.ended = null;
  // how hot the fighting is: units that shot or were hit in the last 2 s, smoothed (about 4 s)
  let n = 0;
  for (const u of g.units) if (u.alive && (u.shotT > g.t || u.hurtT > g.t - 2)) n++;
  // my buildings losing hit points (fire, shells, bombs, melee on the walls)
  let hit = false;
  for (const b of g.buildings) {
    if (!b.alive || b.side !== me) continue;
    const h = lastHp.get(b.id); if (h != null && b.hp < h - 0.5 && !(b.cons < 1)) hit = true;
    lastHp.set(b.id, b.hp);
  }
  if (lastHp.size > 600) lastHp.clear();
  const paused = A.paused;
  if (!paused) {
    const k = 1 - Math.exp(-dt / 4); st.heat += (n - st.heat) * k;
    if (hit) st.hit = g.t;
    const hot = st.heat >= 8 || g.t - st.hit < 3;
    if (st.mood === 'calm') { if (hot) { st.mood = 'battle'; st.battleT = 0; st.calmT = 0; } }
    else {
      st.battleT += dt;
      st.calmT = st.heat <= 3 && g.t - st.hit > 20 ? st.calmT + dt : 0;
      if (st.calmT >= 20 && st.battleT >= 30) { st.mood = 'calm'; st.calmT = 0; }
    }
  }
  return { slot: 'a' + st.age + '.' + st.mood, duck: paused };
}

let lastT = 0, duckOn = false, level = 1;
function tick() {
  setTimeout(tick, 250);
  if (!ctx || !voices.length) return;
  const now = performance.now() / 1000, dt = lastT ? Math.min(1, now - lastT) : 0.25; lastT = now;
  let w;
  try { w = sense(dt); } catch (e) { console.error(e); return; }
  if (st.force) w = { slot: st.force, duck: false };
  // duck: muffle and lower while paused or covered
  if (!!w.duck !== duckOn) { duckOn = !!w.duck; ramp(bus.gain, duckOn ? DUCK * level : level, 0.6); ramp(lp.frequency, duckOn ? DUCK_HZ : 20000, 0.6); }
  const lv = w.level || 1;
  if (lv !== level) { level = lv; if (!duckOn) ramp(bus.gain, level, 3); }
  // prefetch what comes next: both moods of this Age, the next Age's calm
  if (w.slot !== st.want) {
    st.want = w.slot;
    const m = /^a(\d)/.exec(w.slot);
    if (m) { prefetch('a' + m[1] + '.calm'); prefetch('a' + m[1] + '.battle'); if (+m[1] < 5) prefetch('a' + (+m[1] + 1) + '.calm'); prefetch('win'); prefetch('lose'); }
  }
  // a new slot: crossfade into it
  if (w.slot !== st.slot || !cur) {
    const tr = pick(w.slot);
    if (tr && (!pending || pending.slot !== w.slot)) {
      const was = st.slot, wm = moodOf(w.slot);
      const sec = wm === 'win' || wm === 'lose' ? XF.end : was && /^a\d/.test(was) && /^a\d/.test(w.slot) && was[1] !== w.slot[1] ? XF.age : XF[wm] || 3;
      st.slot = w.slot;
      start(w.slot, tr, cur ? sec : 1.5, wm === 'win' || wm === 'lose' ? 0 : null);
    } else if (!tr) { st.slot = w.slot; if (cur) { stopVoice(cur, 2); cur = null; } A.nowPlaying(null); }
    return;
  }
  // the playing track near its end: the next one of the playlist (a sting just ends)
  const v = cur, d = v.el.duration, left = isFinite(d) ? d - v.el.currentTime : 1e9, m = moodOf(st.slot);
  if (m === 'win' || m === 'lose') {
    if (v.el.ended || left < 0.3) { st.endDone = true; }
    return;
  }
  const xf = Math.min(XF[m] || 3, 5);
  if ((left < xf || v.el.ended) && !pending) { const nx = pick(st.slot, v.tr); pos.delete(v.tr.file); order.set(st.slot, nx); start(st.slot, nx, xf, 0); }
  else if (v.el.paused && !v.el.ended && v.on && ctx.state === 'running' && ctx.currentTime - v.startAt > 1) { const p = v.el.play(); if (p && p.catch) p.catch(() => {}); } // refused before a gesture: try again
}

// Next track (the Sound panel): the playlist's next one, from its start
function skip() {
  if (!cur || !st.slot) return;
  const m = moodOf(st.slot); if (m === 'win' || m === 'lose') return;
  const nx = pick(st.slot, cur.tr); if (!nx || nx === cur.tr) return;
  pos.delete(cur.tr.file); order.set(st.slot, nx); start(st.slot, nx, 1.5, 0);
}
A.onReady(setup);
A.setSkip(skip);
// every track, for the Sound panel's Music credits
(function () {
  const all = [];
  const add = (l, use) => l.forEach(x => all.push({ title: x.title, by: x.by, license: x.license, url: x.url, use }));
  add(LIB.menu, 'title screen');
  for (let a = 1; a <= 5; a++) { add(LIB[a].calm, AGE_NAME[a] + ', calm'); add(LIB[a].battle, AGE_NAME[a] + ', battle'); }
  add(LIB.win, 'victory'); add(LIB.lose, 'defeat');
  if (A.credits) A.credits(all);
})();
// the menu theme starts downloading at once, quietly, so it can play on the first click
if (document.readyState === 'complete') prefetch('menu'); else addEventListener('load', () => prefetch('menu'));
root.LF_MUSIC = {
  lib: LIB, listOf,
  state: () => ({ slot: st.slot, want: st.want, mood: st.mood, heat: +st.heat.toFixed(2), age: st.age, duck: duckOn, level,
    track: cur && cur.tr ? cur.tr.file : null, time: cur ? +cur.el.currentTime.toFixed(2) : 0, playing: !!(cur && !cur.el.paused),
    voices: voices.map(v => ({ on: v.on, file: v.tr && v.tr.file, gain: +v.g.gain.value.toFixed(3), t: +v.el.currentTime.toFixed(1), paused: v.el.paused })) }),
  force(slot) { st.force = slot || null; },
  skip,
  _voices: () => voices
};
})(typeof window !== 'undefined' ? window : globalThis);
