/* Lanefront: the game's one audio graph and its Sound panel (shared by next/music.js and the combat sound effects).
   Plain script, loaded right after ui.js. Nothing here reads or writes the game state.

   window.LF_AUDIO
     ctx                one AudioContext, null until the first pointerdown / keydown / touchend unlocks it (browsers only let a
                        page start sound after a gesture); master, music and sfx below are made in the same step
     master, music, sfx GainNodes: music -> master, sfx -> master, master -> a safety limiter -> ctx.destination
     ready()            true once ctx exists
     onReady(fn)        fn(ctx) when ctx is made, or at once if it already is
     paused             true while the battle is paused or a full-screen cover hides it (title screen, online lobby, codex)
     onPause(fn)        fn(paused) on each change
     volume(bus[, v])   read or set 'master' | 'music' | 'sfx' (0..1, saved); mute([on]), muted, toggleMute()
     onChange(fn)       fn(settings) after any volume or mute change
     duck(v, hold, back) the music steps back under a great moment (next/juice.js: a new Age): to v of its loudness for `hold`
                        seconds, then up again over `back`
     nowPlaying(info)   music.js names the playing track here ({title, by, license, url} or null) for the Sound panel
     setSkip(fn)        music.js gives the panel a "Next track" action
     credits(list)      [{title, by, license, url, use}]: the panel's "Music credits" list (CC BY asks for credit in the game)
   Settings live in localStorage 'lf.audio' = {master, music, sfx, muted}. The slider is the loudness people hear: gain = v².
   The M key mutes and unmutes everything; the Sound button sits beside each Gfx button. */
(function (root) {
'use strict';
if (root.LF_AUDIO) return;
const KEY = 'lf.audio', BUSES = ['master', 'music', 'sfx'];
const DEF = { master: 0.8, music: 0.6, sfx: 0.8, muted: false };
const set = load();
const readyFns = [], pauseFns = [], changeFns = [];
let skip = null, playing = null, paused = false, credits = [];

function load() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { /* private mode or no storage: defaults */ }
  const o = Object.assign({}, DEF);
  for (const b of BUSES) if (typeof s[b] === 'number' && isFinite(s[b])) o[b] = Math.max(0, Math.min(1, s[b]));
  o.muted = !!s.muted;
  return o;
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(set)); } catch (e) { /* not kept */ } }
const gainOf = b => b === 'master' ? (set.muted ? 0 : set.master * set.master) : set[b] * set[b];

const A = {
  ctx: null, master: null, music: null, sfx: null,
  ready() { return !!A.ctx; },
  onReady(fn) { if (A.ctx) call(fn, A.ctx); else readyFns.push(fn); },
  get paused() { return paused; },
  onPause(fn) { pauseFns.push(fn); },
  onChange(fn) { changeFns.push(fn); },
  settings() { return Object.assign({}, set); },
  volume(b, v) {
    if (BUSES.indexOf(b) < 0) return 0;
    if (v == null) return set[b];
    set[b] = Math.max(0, Math.min(1, +v || 0));
    changed();
    return set[b];
  },
  get muted() { return set.muted; },
  mute(on) { set.muted = on == null ? true : !!on; changed(); return set.muted; },
  toggleMute() { return A.mute(!set.muted); },
  duck(v, hold, back) { // (from wherever a dip before it left the music)
    if (!A.dip) return; const p = A.dip.gain, t = A.ctx.currentTime; p.cancelScheduledValues(t); p.setValueAtTime(p.value, t); p.linearRampToValueAtTime(v, t + 0.25); p.setValueAtTime(v, t + 0.25 + hold); p.linearRampToValueAtTime(1, t + 0.25 + hold + back);
  },
  nowPlaying(info) { playing = info || null; panelNow(); },
  setSkip(fn) { skip = typeof fn === 'function' ? fn : null; panelNow(); },
  credits(list) { credits = Array.isArray(list) ? list : []; panelCredits(); }
};
root.LF_AUDIO = A;

function call(fn, a) { try { fn(a); } catch (e) { console.error(e); } }
function changed() {
  save(); apply(0.08);
  labels(); panelSync();
  for (const fn of changeFns) call(fn, A.settings());
}
function apply(t) {
  if (!A.ctx) return;
  const now = A.ctx.currentTime;
  for (const b of BUSES) { const p = A[b].gain; p.cancelScheduledValues(now); p.setValueAtTime(p.value, now); p.linearRampToValueAtTime(gainOf(b), now + (t || 0.01)); }
}

// ---- unlock: make the context inside the first gesture, and resume it on later ones if the browser suspended it
function unlock(e) {
  if (e && e.isTrusted === false) return;
  if (!A.ctx) {
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) { stopListening(); return; }
    let ctx;
    try { ctx = new AC({ latencyHint: 'interactive' }); } catch (er) { try { ctx = new AC(); } catch (er2) { stopListening(); return; } }
    const lim = ctx.createDynamicsCompressor(); // a safety limiter: music and a big battle together never clip
    lim.threshold.value = -3; lim.knee.value = 2; lim.ratio.value = 16; lim.attack.value = 0.003; lim.release.value = 0.2;
    lim.connect(ctx.destination);
    const master = ctx.createGain(), music = ctx.createGain(), sfx = ctx.createGain(), dip = ctx.createGain();
    master.connect(lim); music.connect(dip); dip.connect(master); sfx.connect(master);
    master.gain.value = gainOf('master'); music.gain.value = gainOf('music'); sfx.gain.value = gainOf('sfx');
    Object.assign(A, { ctx, master, music, sfx }); A.dip = dip;
    while (readyFns.length) call(readyFns.shift(), ctx);
  }
  if (A.ctx.state === 'suspended' && !document.hidden) A.ctx.resume().catch(() => { /* needs another gesture */ });
}
const GESTURES = ['pointerdown', 'keydown', 'touchend', 'mousedown'];
function listen() { for (const k of GESTURES) document.addEventListener(k, unlock, true); }
function stopListening() { for (const k of GESTURES) document.removeEventListener(k, unlock, true); }
listen(); // kept on: a later gesture resumes a context the browser suspended
// a hidden tab stops the game loop, so the sound stops with it
document.addEventListener('visibilitychange', () => {
  if (!A.ctx) return;
  if (document.hidden) { if (A.ctx.state === 'running') A.ctx.suspend().catch(() => {}); }
  else if (A.ctx.state === 'suspended') A.ctx.resume().catch(() => {});
});

// ---- paused: the Pause button's state (ui.js lights it while paused, also under the title screen), or a full-screen cover
const COVERS = ['screen', 'online', 'codex'];
function poll() {
  const pb = document.getElementById('pause');
  const p = !!(pb && pb.classList.contains('on')) || COVERS.some(id => { const el = document.getElementById(id); return el && !el.hidden; });
  if (p !== paused) { paused = p; for (const fn of pauseFns) call(fn, p); }
}
setInterval(poll, 200);

// ---- the Sound button (beside each Gfx button) and its panel
const NAMES = { master: 'Master', music: 'Music', sfx: 'Effects' };
let panel = null, anchor = null;
function css() {
  if (document.getElementById('lfSoundCss')) return;
  const st = document.createElement('style'); st.id = 'lfSoundCss';
  st.textContent = `
#lfSound{position:fixed;z-index:30;width:290px;max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);overflow:auto;display:flex;flex-direction:column;gap:0;font:14px var(--f-cond)}
#lfSound .hp-head{justify-content:space-between}
#lfSound .x{padding:0 7px;font-size:12px;letter-spacing:0;line-height:18px}
#lfSound .rows{padding:8px 12px 4px;display:flex;flex-direction:column;gap:6px}
#lfSound label{display:grid;grid-template-columns:62px 1fr 40px;align-items:center;gap:8px;font:600 13px var(--f-cond);letter-spacing:.1em;text-transform:uppercase;color:var(--text)}
#lfSound input[type=range]{width:100%;accent-color:var(--amber);height:22px;margin:0;cursor:var(--cur-press,pointer)}
#lfSound .v{font:12px var(--f-mono);color:var(--amber);text-align:right}
#lfSound .acts{display:flex;gap:6px;padding:4px 12px 8px;flex-wrap:wrap}
#lfSound .acts button{padding:3px 10px;font-size:12px}
#lfSound .now{padding:6px 12px 9px;border-top:1px solid var(--line);font:12px/1.35 var(--f-mono);letter-spacing:.04em;color:var(--dim)}
#lfSound .now b{color:var(--text);font-weight:400}
#lfSound .now a,#lfSound .cred a{color:var(--term)}
#lfSound details{border-top:1px solid var(--line);font:12px/1.35 var(--f-mono);letter-spacing:.03em;color:var(--dim)}
#lfSound summary{padding:6px 12px;cursor:var(--cur-press,pointer);color:var(--text)}
#lfSound .cred{max-height:min(46vh,340px);overflow:auto;padding:0 12px 9px;margin:0;list-style:none}
#lfSound .cred li{padding:3px 0;border-top:1px solid rgba(255,255,255,.04)}
#lfSound .cred b{color:var(--text);font-weight:400}
[data-sound].muted{color:var(--dim);text-decoration:line-through}`;
  document.head.appendChild(st);
}
function label() { return set.muted ? 'Sound: off' : 'Sound'; }
function labels() {
  document.querySelectorAll('[data-sound]').forEach(b => { if (b.textContent !== label()) b.textContent = label(); b.classList.toggle('muted', set.muted); b.setAttribute('aria-pressed', panel && !panel.hidden && anchor === b ? 'true' : 'false'); });
}
function addButtons() {
  css();
  document.querySelectorAll('[data-gfx]').forEach(g => {
    let at = g; // after the 3D Next/Classic button that shim.js puts beside the Gfx button, when there is one
    while (at.nextElementSibling && at.nextElementSibling.dataset && at.nextElementSibling.dataset.renderer != null) at = at.nextElementSibling;
    if (at.nextElementSibling && at.nextElementSibling.dataset && at.nextElementSibling.dataset.sound != null) return;
    const b = document.createElement('button');
    b.dataset.sound = ''; b.type = 'button';
    b.title = 'Sound: Master, Music and Effects volume, mute (M) and the track playing';
    b.textContent = label();
    b.addEventListener('click', e => { e.stopPropagation(); unlock(e); toggle(b); });
    at.insertAdjacentElement('afterend', b);
  });
  labels();
}
function build() {
  panel = document.createElement('div');
  panel.id = 'lfSound'; panel.className = 'slate'; panel.hidden = true;
  panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Sound');
  panel.innerHTML = `<div class="hp-head"><span>Sound</span><button class="x" type="button" data-sx aria-label="Close">✕</button></div>
<div class="rows">${['master', 'music', 'sfx'].map(k => `<label>${NAMES[k]}<input type="range" min="0" max="100" step="1" id="lfVol-${k}" data-vol="${k}" aria-label="${NAMES[k]} volume"><span class="v" data-v="${k}"></span></label>`).join('')}</div>
<div class="acts"><button type="button" data-smute>Mute all</button><button type="button" data-sskip hidden>Next track</button></div>
<div class="now" data-now></div>
<details data-cred hidden><summary>Music credits</summary><ul class="cred"></ul></details>`;
  panel.addEventListener('input', e => { const k = e.target.dataset && e.target.dataset.vol; if (k) A.volume(k, e.target.value / 100); });
  panel.addEventListener('click', e => {
    e.stopPropagation();
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.sx != null) hide();
    else if (t.dataset.smute != null) A.toggleMute();
    else if (t.dataset.sskip != null && skip) call(skip);
  });
  for (const k of ['pointerdown', 'keydown', 'wheel']) panel.addEventListener(k, e => e.stopPropagation()); // the battle under it takes no input from the panel
  panel.querySelector('[data-cred]').addEventListener('toggle', () => { if (anchor) place(anchor); });
  document.body.appendChild(panel);
  panelSync(); panelNow(); panelCredits();
}
function panelCredits() {
  if (!panel) return;
  const d = panel.querySelector('[data-cred]'), ul = d && d.querySelector('ul'); if (!ul) return;
  d.hidden = !credits.length; ul.textContent = '';
  for (const c of credits) { // text only: titles and names go in as text, links only to https pages
    const li = document.createElement('li'), b = document.createElement('b'); b.textContent = c.title; li.append(b);
    if (c.by) li.append(' by ' + c.by);
    if (c.license) {
      li.append(' (');
      if (c.url && /^https:\/\//.test(c.url)) { const a = document.createElement('a'); a.href = c.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = c.license; li.append(a); } else li.append(c.license);
      li.append(')');
    }
    if (c.use) li.append(' · ' + c.use);
    ul.append(li);
  }
}
function panelSync() {
  if (!panel) return;
  for (const k of BUSES) {
    const r = panel.querySelector(`[data-vol="${k}"]`), v = panel.querySelector(`[data-v="${k}"]`), pc = Math.round(set[k] * 100);
    if (r && +r.value !== pc && document.activeElement !== r) r.value = pc;
    if (v) v.textContent = pc + '%';
  }
  const m = panel.querySelector('[data-smute]'); if (m) { m.textContent = set.muted ? 'Unmute (M)' : 'Mute all (M)'; m.classList.toggle('on', set.muted); }
}
function panelNow() {
  if (!panel) return;
  const n = panel.querySelector('[data-now]'), s = panel.querySelector('[data-sskip]');
  if (s) s.hidden = !skip;
  if (!n) return;
  n.textContent = '';
  if (!playing) { n.textContent = A.ctx ? 'No music playing.' : 'Sound starts with your first click or key press.'; return; }
  n.append('Now playing: ');
  const b = document.createElement('b'); b.textContent = playing.title; n.append(b);
  if (playing.by) n.append(' by ' + playing.by);
  if (playing.license) {
    n.append(' (');
    if (playing.url && /^https:\/\//.test(playing.url)) { const a = document.createElement('a'); a.href = playing.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = playing.license; n.append(a); }
    else n.append(playing.license);
    n.append(')');
  }
  if (playing.mood) n.append(' · ' + playing.mood);
}
function place(b) { // under its button, or above it when there is no room below
  const r = b.getBoundingClientRect(), w = panel.offsetWidth || 290, h = panel.offsetHeight || 200;
  panel.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + 'px';
  panel.style.top = (r.bottom + 6 + h <= innerHeight - 8 ? r.bottom + 6 : Math.max(8, Math.min(innerHeight - 8 - h, r.top - 6 - h))) + 'px';
}
function toggle(b) {
  if (!panel) build();
  if (!panel.hidden && anchor === b) { hide(); return; }
  anchor = b; panel.hidden = false; panelSync(); panelNow(); place(b); labels();
}
function hide() { if (panel) panel.hidden = true; labels(); }
document.addEventListener('pointerdown', e => { if (panel && !panel.hidden && !panel.contains(e.target) && !(e.target.closest && e.target.closest('[data-sound]'))) hide(); }, true);
addEventListener('resize', () => { if (panel && !panel.hidden && anchor) place(anchor); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && panel && !panel.hidden) { hide(); e.stopImmediatePropagation(); return; }
  if (LF.keyOf(e) !== 'm' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest && e.target.closest('input,select,textarea')) return;
  A.toggleMute();
}, true);
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addButtons); else addButtons();
})(typeof window !== 'undefined' ? window : globalThis);
