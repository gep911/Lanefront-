/* Lanefront: the interface answers the player (GEP 2026-12-26: "This game feels flat and dead. Make it feel juicy."). A press, a
   purchase, a refusal, a card that can be afforded again, a level, a new Age, the end of a match: each gets its sound and a small
   motion. The battlefield's share of it (buildings that spring and hop, squads, coins, the golden wave) is next/lively.js, which
   plays its sounds through here. Plain script, loaded after ui.js and next/audio.js; the rules of the game know nothing of it.

   window.LF_JUICE, called by ui.js (through its JU): did(order, args, result), alert(box, e), hold(key), open(building), shut(),
     banner(box), age() -> seconds until the blow of a new Age, sold([[x, y, value]]), over(how), starAt(building), draw(ctx, k), frame(dt, now)
   and by next/lively.js: play(name, { gain, pan, rate, soft }), ageUp(age, wait), earned(building, seconds), star(building),
     rocket(from, to, seconds, colour, colour, size)

   What it keeps to:
     - nothing here changes the layout: transforms, opacity and overlays only (GEP 2026-12-25: "the interface was bugging and was
       going up and down"), and the rolling number is never longer than the true one
     - the picture never shakes (GEP 2026-12-23: "Less shaking"): what is refused shakes its own head, no more
     - with reduced motion only sounds, colours and fades are left */
(function (root) {
'use strict';
const LF = root.LF, A = root.LF_AUDIO;
if (root.LF_JUICE || !LF) return;
const $ = id => document.getElementById(id), secs = () => performance.now() / 1000;
const rnd = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const back = (e, s = 2) => { e = clamp(e, 0, 1) - 1; return 1 + (s + 1) * e * e * e + s * e * e; }; // past the mark and back
const CALM = !!(root.matchMedia && matchMedia('(prefers-reduced-motion:reduce)').matches);
const SPRING = 'cubic-bezier(.3,2,.5,1)', OUT = 'cubic-bezier(.2,.8,.3,1)';
const life = () => { const v = root.View3D && root.View3D.real; return v && v.life || null; }; // next/lively.js, once the 3D view stands

// ---------------------------------------------------------------- sound
// assets/next/juice-sfx.json (tools/bake-juice-sfx.py): every clip equally loud. They are decoded before the first click, so the
// first click already sounds. How loud each set is played (dB), how soon it may come again (s), how many at once, how far its
// pitch strays (octaves), and for what goes on all match long: how many seconds until it is fresh again. Heard again and again
// it sinks into the background, after a rest it is itself again
const SOUND = {
  tick: [-23, 0.05, 2, 0.06], snap: [-20, 0.05, 2, 0.05], press: [-12, 0.03, 3, 0.04], soft: [-12, 0.03, 3, 0.04],
  open: [-13, 0.08, 1, 0.03], close: [-14, 0.08, 1, 0.03], pick: [-9, 0.05, 2, 0.03], deny: [-8, 0.12, 1, 0.02],
  pay: [-10, 0.07, 2, 0.05], coin: [-13, 0.035, 5, 0.08], coins: [-8, 0.1, 2, 0.04], ready: [-14, 2.5, 1, 0, 8],
  plW: [-3, 0.03, 4, 0.03], plM: [-3, 0.03, 4, 0.03], hamW: [-9, 0.24, 4, 0.05, 5], hamM: [-10, 0.24, 4, 0.05, 5], doneW: [-6, 0.06, 3, 0.03], doneM: [-6, 0.06, 3, 0.03],
  up: [-9, 0.06, 2, 0.02], lvl: [-7, 0.05, 3, 0], refit: [-5, 0.08, 3, 0.02], age2: [-3, 1, 1, 0], age3: [-3, 1, 1, 0], age4: [-3, 1, 1, 0], age5: [-3, 1, 1, 0],
  squad: [-13, 0.8, 2, 0.03, 14], hero: [-4, 0.4, 1, 0], sellW: [-6, 0.06, 3, 0.03], sellM: [-6, 0.06, 3, 0.03], stamp: [-5, 0.1, 2, 0.02],
  win: [-3, 2, 1, 0], cheer: [-9, 5, 1, 0], lose: [-3, 2, 1, 0], fw: [-9, 0.05, 5, 0.08]
};
const LOUD = 1.7; // (the battle's clips, next/sfx.js, are cut that much louder than these)
const takes = {}, state = {}, played = {}; let ctx = null, out = null;
const bytes = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; };
async function load() {
  const r = await fetch(new URL('assets/next/juice-sfx.json', document.baseURI).href); if (!r.ok) throw new Error(r.status);
  const P = await r.json(), OC = root.OfflineAudioContext || root.webkitOfflineAudioContext, oc = OC ? new OC(2, 1, 44100) : null; // (it needs no gesture, unlike the game's own context)
  if (!oc) return;
  await Promise.all(Object.entries(P.clips).map(([k, c]) => new Promise((ok, no) => { const p = oc.decodeAudioData(bytes(c.mp3), ok, no); if (p && p.catch) p.catch(no); }).then(b => {
    const name = /^age\d$/.test(k) ? k : k.replace(/\d+$/, ''), x = b.getChannelData(0), most = Math.min(x.length, Math.round(b.sampleRate * 0.08)); let i = 0;
    while (i < most && Math.abs(x[i]) < 0.004) i++; // (MP3 starts with some silence, which would make every click late)
    (takes[name] || (takes[name] = [])).push({ b, off: Math.max(0, (name === k && /^age/.test(k) ? Math.min(i / b.sampleRate, Math.max(0, b.duration - c.t)) : i / b.sampleRate) - 0.002) });
  }).catch(e => console.warn('sound ' + k + ': ' + e))));
}
setTimeout(() => load().catch(e => console.warn('sounds of the interface: ' + e)), 300);
if (A) A.onReady(c => { ctx = c; out = c.createGain(); out.gain.value = LOUD; out.connect(A.sfx); });
// o: gain (1), rate (1), pan (-1..1), soft: heard from beside the picture, wait (s)
function play(name, o = {}) {
  const S = SOUND[name], T = takes[name]; if (!S || !T || !out || document.hidden || (ctx.state !== 'running' && ctx.currentTime > 0)) return null;
  const q = state[name] || (state[name] = { t: -9, n: 0, last: -1, much: 0 }), t = secs(); if (t - q.t < S[1] || q.n >= S[2]) return null;
  q.much = S[4] ? q.much * Math.exp((q.t - t) / S[4]) + 1 : 1;
  let i = Math.floor(Math.random() * T.length); if (i === q.last) i = (i + 1) % T.length; q.last = i; q.t = t; q.n++;
  const s = ctx.createBufferSource(), g = ctx.createGain(); let end = g; s.buffer = T[i].b;
  s.playbackRate.value = (o.rate || 1) * Math.pow(2, rnd(-1, 1) * S[3]); g.gain.value = Math.pow(10, S[0] / 20) * (o.gain != null ? o.gain : 1) / Math.sqrt(q.much); s.connect(g);
  if (o.soft) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2400; end.connect(f); end = f; }
  if (o.pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = o.pan; end.connect(p); end = p; }
  end.connect(out); s.onended = () => { q.n--; end.disconnect(); }; s.start(o.wait ? ctx.currentTime + o.wait : 0, T[i].off); played[name] = (played[name] || 0) + 1;
  return { fade(d) { const n = ctx.currentTime; g.gain.setValueAtTime(g.gain.value, n); g.gain.linearRampToValueAtTime(0, n + d); try { s.stop(n + d + 0.05); } catch (e) { /* over */ } } };
}

// ---------------------------------------------------------------- styles and the overlay everything of it is drawn on
const css = document.createElement('style'); css.id = 'juiceCss'; css.textContent = `
button{transition:color .15s,border-color .15s,background .15s,transform .26s ${SPRING},filter .2s}
button:active:not(:disabled){transform:translateY(1px) scale(.95);filter:brightness(1.3);transition:transform .05s,filter .05s}
.bbtn svg,.tabb svg,.mi .nn svg{transition:transform .24s ${SPRING}}
.bbtn::after{content:"";position:absolute;inset:0;pointer-events:none;opacity:0;background:linear-gradient(105deg,rgba(255,236,170,0) 32%,rgba(255,240,190,.75) 50%,rgba(255,236,170,0) 68%)}
@media (hover:hover){.bbtn:hover:not(:disabled) svg{transform:translateY(-1px) scale(1.2)}.tabb:hover:not(:disabled) svg{transform:scale(1.25) rotate(-8deg)}.mi:hover:not(:disabled):not(.on) .nn svg{transform:scale(1.18)}}
.bbtn.act svg{animation:juHeld 1s ease-in-out infinite}
@keyframes juHeld{0%,100%{transform:translateY(0) scale(1.12)}50%{transform:translateY(-2px) scale(1.2)}}
#juice{position:fixed;inset:0;z-index:8;pointer-events:none;overflow:hidden}
#juice > *{position:absolute;left:0;top:0;will-change:transform,opacity}
.ju-coin{width:15px;height:15px;margin:-7.5px;border-radius:50%;background:radial-gradient(circle at 36% 32%,#fff6cf 0 12%,#ffd34d 34%,#d9930f 78%,#8a5606);box-shadow:0 0 7px rgba(255,205,80,.65),inset 0 0 0 1.5px rgba(120,70,0,.55)}
.ju-spark{width:5px;height:5px;margin:-2.5px;border-radius:50%;background:#ffe9a6;box-shadow:0 0 8px 2px rgba(255,200,80,.8)}
.ju-num{font:700 17px var(--f-cond);font-variant-numeric:tabular-nums;letter-spacing:.02em;text-shadow:0 1px 0 #000,0 0 6px rgba(0,0,0,.9);white-space:nowrap}
#juice > .ju-edge{inset:0;opacity:0;box-shadow:inset 0 0 34px 6px var(--c),inset 0 0 150px 10px var(--c2)}
#banner::before{content:"";position:absolute;z-index:-1;left:50%;top:50%;width:min(1100px,100vw);height:calc(100% + 90px);transform:translate(-50%,-50%);background:radial-gradient(closest-side,rgba(5,8,6,.78),rgba(5,8,6,.5) 55%,rgba(5,8,6,0))}
#banner small{letter-spacing:.2em}
@media (prefers-reduced-motion:reduce){button,button:active:not(:disabled){transition:color .15s,border-color .15s,background .15s;transform:none}.bbtn svg,.tabb svg,.mi .nn svg{transition:none;transform:none!important}.bbtn.act svg{animation:none}}
/* the end of a match: the battlefield stays in view, the news stands over it, the panel comes last (#over, index.html) */
#over{flex-direction:column;align-items:center;justify-content:space-between;pointer-events:none;padding:0 16px calc(7vh + 18px);background:radial-gradient(ellipse 85% 75% at 50% 46%,rgba(4,6,5,0) 30%,rgba(4,6,5,.72));backdrop-filter:none;overflow:hidden}
#over::before{display:none}
#over .ov-head{position:relative;display:flex;flex-direction:column;align-items:center;gap:6px;margin-top:max(64px,13vh);text-align:center}
#over .title{font-size:clamp(58px,12vw,150px);line-height:.95;letter-spacing:.06em}
#over .eyebrow{color:#f2e4bd;text-shadow:0 1px 2px #000,0 0 10px #000,0 0 22px rgba(0,0,0,.7)}
#over .ov-rays{position:absolute;z-index:-2;left:50%;top:50%;width:150vmax;height:150vmax;margin:-75vmax;opacity:0;background:repeating-conic-gradient(rgba(255,214,110,.34) 0 7deg,rgba(255,214,110,0) 7deg 20deg);-webkit-mask-image:radial-gradient(closest-side,#000 4%,rgba(0,0,0,.35) 30%,transparent 62%);mask-image:radial-gradient(closest-side,#000 4%,rgba(0,0,0,.35) 30%,transparent 62%);animation:juRays 60s linear infinite}
@keyframes juRays{to{transform:rotate(360deg)}}
#over.won .ov-rays{opacity:.75}
#over.lost .title{background:linear-gradient(180deg,#f0dfd6 0%,#b5604f 46%,#4a1712 100%);-webkit-background-clip:text;background-clip:text}
#over > .slate{pointer-events:auto;margin:0}
#over .ov-stats{display:flex;gap:10px;flex-wrap:wrap;justify-content:center;width:100%}
#over .ov-stats div{flex:1 1 120px;padding:6px 10px 7px;background:rgba(0,0,0,.34);border:1px solid var(--line)}
#over .ov-stats b{display:block;font:700 30px/1.1 var(--f-cond);font-variant-numeric:tabular-nums;color:var(--amber)}
#over .ov-stats span{font:11px var(--f-mono);letter-spacing:.12em;text-transform:uppercase;color:var(--dim)}
#stage{transition:filter 2.6s}
body.ju-end.ju-won #stage{filter:brightness(.6) saturate(1.12) contrast(1.06)}
body.ju-end.ju-lost #stage{filter:saturate(.28) brightness(.8) contrast(1.06)}
#over > .ju-sky{position:absolute;z-index:-3;inset:0;width:100%;height:100%}
body.ju-end :is(#topbar,#buildbar,#selpanel,#guide,#supups,#ageups,#built,#testroom,#timers,#foes,#minimap,#bhint,#btip,#hkTag,.alert,#banner){opacity:0!important;pointer-events:none!important;transition:opacity .5s}
body.ju-end :is(#topbar,#buildbar,#selpanel,#guide,#supups,#ageups,#built,#testroom,#timers,#foes,#minimap) *{pointer-events:none!important}
body.ju-end #cv{opacity:0}
#over > .ju-bar{position:absolute;z-index:-1;left:0;right:0;height:7vh;background:#040605}
@media (max-height:560px){#over .ov-head{margin-top:9vh}#over .title{font-size:min(12vw,17vh)}#over > .slate{padding:8px 14px;gap:8px}}
@media (prefers-reduced-motion:reduce){#over .ov-rays{animation:none}#stage{transition:none}}`;
document.head.appendChild(css);
const layer = document.createElement('div'); layer.id = 'juice'; layer.setAttribute('aria-hidden', 'true');
const edge = document.createElement('div'); edge.className = 'ju-edge'; layer.appendChild(edge); document.body.appendChild(layer);
// an animation that leaves nothing behind (kf: keyframes)
const anim = (el, kf, ms, o = {}) => el && el.animate ? el.animate(kf, Object.assign({ duration: ms, easing: OUT }, o)) : null;
const move = (el, kf, ms, o) => CALM ? null : anim(el, kf, ms, o); // (one that moves: none with reduced motion)
// something small that lives on the overlay for `ms`, then `done`
function mote(tag, cls, kf, ms, o = {}, done) { const el = document.createElement(tag); el.className = cls; layer.appendChild(el); anim(el, kf, ms, Object.assign({ fill: 'both' }, o)); setTimeout(() => { el.remove(); if (done) done(); }, ms + (o.delay || 0)); return el; }
const glowEdge = (c, c2, ms, a = 1) => { edge.style.setProperty('--c', c); edge.style.setProperty('--c2', c2); anim(edge, [{ opacity: 0 }, { opacity: a, offset: 0.08 }, { opacity: a * 0.55, offset: 0.35 }, { opacity: 0 }], ms, { easing: 'linear' }); };
const mid = el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, r }; };

// ---------------------------------------------------------------- pressing, hovering
const hit = { t: -9, x: 0, y: 0, b: null }; let input = -9, overB = null; // the last press on a button; the last press, tap or key of any kind
const recent = (s = 0.5) => secs() - input < s;
document.addEventListener('pointerdown', e => {
  input = secs(); const b = e.target.closest && e.target.closest('button'); if (!b || b.disabled) return;
  Object.assign(hit, { t: input, x: e.clientX, y: e.clientY, b });
  if (b.classList.contains('tabb') || b.closest('#topbtns,.tabs,.mktabs,.bk')) play('soft'); else play('press', b.classList.contains('primary') ? { gain: 1.5, rate: 0.8 } : {});
}, true);
document.addEventListener('keydown', e => { if (!e.repeat) input = secs(); }, true);
document.addEventListener('pointerover', e => {
  const b = e.pointerType !== 'touch' && e.target.closest ? e.target.closest('button') : null; if (b === overB) return;
  overB = b; if (b && !b.disabled) play('tick');
}, true);
document.addEventListener('change', e => { if (e.target.matches && e.target.matches('select,input')) play('soft'); }, true);
const nod = b => move(b, [{ transform: 'none' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(2px)' }, { transform: 'none' }], 300, { easing: 'ease-out' });

// ---------------------------------------------------------------- Material: a number that rolls, coins that fly to it
const MAT = { g: null, real: 0, shown: 0, t: 0, flash: 0, col: '', bump: 0, no: 0, hold: 0 }; let paid = -9, spot = null;
const matEl = () => document.querySelector('#hudP .stat.mat b');
function counter(dt, s) {
  const P = s.g.players && s.g.players[s.mep]; if (!P || s.g.mode !== 'match') { MAT.g = null; return; }
  if (MAT.g !== s.g) { Object.assign(MAT, { g: s.g, real: P.mat, shown: P.mat, t: s.g.t, flash: 0, bump: 0, no: 0, hold: 0 }); return; }
  const d = P.mat - MAT.real - (P.income || 0) * Math.max(0, s.g.t - MAT.t); MAT.real = P.mat; MAT.t = s.g.t;
  if (d < -1 && secs() - paid < 0.4) spent(-d);
  const gap = MAT.real - MAT.shown; if (!(gap > 0 && secs() < MAT.hold)) MAT.shown = Math.abs(gap) < 1 + (P.income || 0) * 0.25 ? MAT.real : MAT.shown + gap * (1 - Math.exp(-dt * 11)); // (once it has caught up it is the true number)
  const b = matEl(), tx = b && b.firstChild; if (!tx || tx.nodeType !== 3) return;
  const real = String(Math.floor(MAT.real)); let t = String(Math.max(0, Math.floor(MAT.shown))); if (t.length > real.length) t = '9'.repeat(real.length); // (never wider than the true number: the bar was measured with it)
  if (tx.nodeValue !== t) tx.nodeValue = t;
  MAT.flash = Math.max(0, MAT.flash - dt * 2.4); MAT.bump *= Math.exp(-dt * 9); MAT.no = Math.max(0, MAT.no - dt * 2.6);
  b.style.color = MAT.flash > 0.02 ? `color-mix(in srgb,${MAT.col} ${Math.round(MAT.flash * 100)}%,var(--amber))` : '';
  if (!CALM) { b.style.transformOrigin = '0 60%'; b.style.transform = Math.abs(MAT.bump) > 0.004 || MAT.no ? `translateX(${(Math.sin(MAT.no * 34) * 5 * MAT.no).toFixed(1)}px) scale(${(1 + MAT.bump).toFixed(3)})` : ''; }
}
const flashMat = (col, bump) => { MAT.col = col; MAT.flash = 1; MAT.bump = bump; };
function spent(n) {
  flashMat('#ff9d6b', -0.1); play('pay', { gain: clamp(0.45 + Math.log10(n) / 5, 0.5, 1.25) });
  const b = matEl(); if (b) {
    const q = mid(b), at = y => `translate(${q.r.left}px,${q.r.bottom + y}px)`;
    const el = mote('span', 'ju-num', CALM ? [{ transform: at(4), opacity: 1 }, { transform: at(4), opacity: 0 }] : [{ transform: at(-4) + ' scale(1.25)', opacity: 0 }, { transform: at(4), opacity: 1, offset: 0.15 }, { transform: at(9), opacity: 1, offset: 0.6 }, { transform: at(22), opacity: 0 }], 1000, { easing: 'linear' });
    el.textContent = '−' + Math.round(n).toLocaleString('en-US'); el.style.color = '#ffb48c';
  }
  if (spot) { float(spot.x, spot.y, '−' + Math.round(n), '#ffcf9a', 13); spot = null; }
  else if (hit.b && secs() - hit.t < 0.6) burst(hit.x, hit.y, 9);
}
// sparks from the button that bought something
function burst(x, y, n) {
  if (CALM) return;
  for (let i = 0; i < n; i++) { const a = rnd(0, 6.28), d = rnd(24, 64); mote('i', 'ju-spark', [{ transform: `translate(${x}px,${y}px) scale(1.4)`, opacity: 1 }, { transform: `translate(${x + Math.cos(a) * d}px,${y + Math.sin(a) * d * 0.8 + 10}px) scale(.2)`, opacity: 0 }], rnd(320, 560)); }
}
// coins from a spot of the window to the Material number: up in a small fountain, then drawn in faster and faster
let flying = 0;
function coins(x0, y0, n, wait) {
  const b = matEl(); if (!b || CALM || $('topbar').hidden) return; const q = mid(b), x1 = q.r.left + 14, y1 = q.y;
  for (let i = 0; i < n && flying < 60; i++) {
    const mx = x0 + rnd(-70, 70), my = y0 - rnd(50, 130), kf = [], spin = rnd(1, 3); flying++;
    for (let j = 0; j <= 12; j++) { const u = j / 12, e = u < 0.4 ? 0.36 * (1 - (1 - u / 0.4) ** 2) : 0.36 + 0.64 * ((u - 0.4) / 0.6) ** 2, r = 1 - e, x = r * r * x0 + 2 * r * e * mx + e * e * x1, y = r * r * y0 + 2 * r * e * my + e * e * y1; kf.push({ transform: `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) scale(${(0.5 + 0.7 * Math.sin(Math.min(1, u * 1.6) * 1.57) - 0.35 * u).toFixed(2)}) scaleX(${Math.cos(u * 6.28 * spin).toFixed(2)})`, opacity: u > 0.96 ? 0.6 : 1 }); }
    mote('i', 'ju-coin', kf, rnd(620, 820), { easing: 'linear', delay: wait * 1000 + i * 34 }, () => { flying--; play('coin', { rate: 1 + rnd(0, 0.25) }); flashMat('#fff6c8', 0.16); });
  }
}
const toWindow = (x, y, h) => { const p = root.View3D.toScreen(x, y, h), c = $('cv').getBoundingClientRect(), f = c.width / 1200; return p.behind ? null : { x: c.left + p.x * f, y: c.top + p.y * f }; };

// ---------------------------------------------------------------- numbers and stars over the battlefield (ui.js draw3d calls draw)
const floats = [], stars = new Map(), pumped = new Map();
function float(x, y, str, color, size, coin = true) { if (floats.length > 60) floats.shift(); floats.push({ x, y, str, color, size, coin, t: secs() }); }
function draw(c, k) {
  const t = secs(); c.textAlign = 'left'; c.lineJoin = 'round';
  for (let i = floats.length - 1; i >= 0; i--) {
    const f = floats[i], u = (t - f.t) / 1.25; if (u >= 1) { floats.splice(i, 1); continue; }
    const p = root.View3D.toScreen(f.x, f.y, 34); if (p.behind) continue;
    const z = (f.size * (0.7 + 0.3 * k)) * (CALM ? 1 : u < 0.16 ? 0.4 + 0.6 * back(u / 0.16, 3) : 1), y = p.y - (CALM ? 14 : 34 * (1 - (1 - u) ** 2.4)) * k; c.globalAlpha = u > 0.62 ? (1 - u) / 0.38 : 1;
    c.font = `700 ${z.toFixed(1)}px "Barlow Condensed",sans-serif`; const w = c.measureText(f.str).width, r = f.coin ? z * 0.36 : 0, x = p.x - (w + (r ? r * 2 + 3 : 0)) / 2;
    c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,.8)'; c.strokeText(f.str, x + (r ? r * 2 + 3 : 0), y); c.fillStyle = f.color; c.fillText(f.str, x + (r ? r * 2 + 3 : 0), y);
    if (r) { const cx = x + r, cy = y - z * 0.33; c.beginPath(); c.arc(cx, cy, r + 1, 0, 7); c.fillStyle = 'rgba(60,34,0,.9)'; c.fill(); c.beginPath(); c.arc(cx, cy, r, 0, 7); c.fillStyle = '#f2b52c'; c.fill(); c.beginPath(); c.arc(cx - r * 0.25, cy - r * 0.28, r * 0.45, 0, 7); c.fillStyle = '#ffeaa0'; c.fill(); }
  }
  c.globalAlpha = 1; c.lineJoin = 'miter';
}
// a level's star comes down on its place: how much bigger the stars over this building are drawn now
function starAt(b) { const t0 = stars.get(b.id); if (t0 == null) return 1; const u = (secs() - t0) / 0.5; if (u >= 1) { stars.delete(b.id); return 1; } return u < 0 ? 1 : u < 0.45 ? 3.2 - 2.4 * (u / 0.45) ** 2 : 0.8 + 0.2 * back((u - 0.45) / 0.55, 3); }
// what a Material building brought in since its last beat, over it: its share of the income
function earned(b, s) {
  const g = LF.game(), P = g.players[b.pl], w = o => (o.def.income || 0) * (o.level || 1); let all = 0; for (const o of g.buildings) if (o.alive && o.pl === b.pl && o.cons == null) all += w(o);
  const t0 = pumped.get(b.id), n = all ? P.income * w(b) / all * (t0 != null && g.t > t0 && g.t - t0 < s * 9 ? g.t - t0 : s) : 0; pumped.set(b.id, g.t); if (pumped.size > 200) pumped.clear();
  if (n >= 1) float(b.x, b.y, '+' + Math.round(n), '#ffe08a', 11.5);
}

// ---------------------------------------------------------------- the build bar's cards
// a card that can be paid again gets a gleam, and a soft ring if it was a while; a number that grew pops; new cards come up one by one
const bar = $('bbtns'), poorT = new Map(), gleamT = new Map(); let ageAt = -9;
const gleam = (b, wait = 0) => { if (!CALM && b.animate) b.animate([{ transform: 'translateX(-90%)', opacity: 1 }, { transform: 'translateX(90%)', opacity: 1 }], { duration: 520, delay: wait, easing: 'ease-in-out', pseudoElement: '::after' }); };
if (bar && root.MutationObserver) new MutationObserver(list => {
  let fresh = false; const t = secs();
  for (const m of list) {
    const b = m.target;
    if (m.type === 'childList') { if (b === bar) fresh = true; else if (b.classList && b.classList.contains('bn') && b.textContent && t - paid < 1) move(b, [{ transform: 'scale(1.9)', filter: 'brightness(1.8)' }, { transform: 'none', filter: 'none' }], 320, { easing: SPRING }); continue; }
    if (!b.dataset || !b.dataset.bb || m.oldValue == null) continue; const k = b.dataset.bb, was = /\bpoor\b/.test(m.oldValue), is = b.classList.contains('poor'); if (was === is) continue;
    if (is) { poorT.set(k, t); continue; }
    const long = t - (poorT.has(k) ? poorT.get(k) : t); if (t - (gleamT.get(k) || -9) < 5 || $('buildbar').hidden) continue;
    gleamT.set(k, t); gleam(b); if (long > 3) { const at = [...bar.querySelectorAll('[data-bb]')].indexOf(b); play('ready', { rate: Math.pow(2, clamp(at, 0, 9) / 12) }); }
  }
  if (fresh && recent(0.3) && t > ageAt + 0.2) bar.querySelectorAll('.bbtn').forEach((b, i) => move(b, [{ transform: 'translateY(9px) scale(.94)', opacity: 0 }, { transform: 'none', opacity: 1 }], 170, { delay: i * 18, fill: 'backwards' }));
}).observe(bar, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });

// ---------------------------------------------------------------- panels, news, refusals
// (a building's panel stands in its place at once and only what is in it slides in: the guide and the Age menu measure its box as it opens)
function watchPanels() { if (root.MutationObserver) for (const [id, from] of [['selpanel', 'translateX(-14px)'], ['perks', ''], ['codex', ''], ['online', '']]) {
  const el = $(id); if (!el) continue;
  new MutationObserver(() => {
    if (el.hidden) { if (recent(0.3) && id !== 'selpanel') play('close'); return; }
    const box = el.querySelector('.slate') || el; if (from) { move(el, [{ opacity: 0.2 }, { opacity: 1 }], 170); for (const c of el.children) move(c, [{ transform: from }, { transform: 'none' }], 200); } else move(box, [{ transform: 'translateY(12px) scale(.97)', opacity: 0 }, { transform: 'none', opacity: 1 }], 200);
    if (recent(0.3) && id !== 'selpanel') play('open');
  }).observe(el, { attributes: true, attributeFilter: ['hidden'] });
} }
if (document.readyState === 'complete') watchPanels(); else addEventListener('load', watchPanels); // (net.js, loaded after this, makes its own)
function alertBox(el, e) { // (it is centred with a transform of its own: kept in every step)
  const at = 'translateX(-50%) ', no = e.local && e.bad && recent();
  if (no) { play('deny'); if (/Material/.test(e.text)) { flashMat('#ff3b2a', 0); MAT.no = 1; } const L = life(); if (L && L.refuse) L.refuse(); if (hit.b && hit.b.isConnected && secs() - hit.t < 0.5) nod(hit.b); }
  move(el, no ? [{ transform: at + 'translateX(-9px)' }, { transform: at + 'translateX(8px)' }, { transform: at + 'translateX(-6px)' }, { transform: at + 'translateX(4px)' }, { transform: at + 'translateX(-2px)' }, { transform: at }]
    : [{ transform: at + 'translateY(-10px) scale(.92)' }, { transform: at + 'scale(1.03)', offset: 0.6 }, { transform: at }], no ? 340 : 260, { easing: 'ease-out' });
}
function bannerIn(el) {
  if (secs() < ageAt + 1) return ageBanner(el);
  anim(el, CALM ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: 'scale(1.35)' }, { opacity: 1, transform: 'scale(.985)', offset: 0.6 }, { opacity: 1, transform: 'none' }], 420, { easing: 'ease-out' }); if (recent(3)) play('stamp', { gain: 0.6, rate: 0.9 });
}

// ---------------------------------------------------------------- a new Age
// The view saw my HQ turn (next/lively.js): `wait` seconds later its walls break out in light, and the fanfare has its blow there.
// Then the edge of the picture glows, the Age's name comes down, and the light runs through the cards of the build bar.
function ageUp(age, wait) {
  ageAt = secs() + wait; if (A && A.duck) A.duck(0.22, 3.4, 2.2);
  setTimeout(() => {
    glowEdge('rgba(255,214,110,.8)', 'rgba(255,166,40,.5)', 1700); flashMat('#fff6c8', 0.2);
    const chip = document.querySelector('#hudP .agechip'); chipT = secs(); if (chip) gleamT.clear();
    if (!$('buildbar').hidden) bar.querySelectorAll('.bbtn').forEach((b, i) => { // each card turns over
      const turn = (d, k = 1) => `perspective(260px) rotateX(${d}deg) scale(${k})`;
      move(b, [{ transform: turn(0), filter: 'none' }, { transform: turn(88), filter: 'brightness(1.4)', offset: 0.28 }, { transform: turn(-88), filter: 'brightness(3)', offset: 0.281 }, { transform: turn(14, 1.08), filter: 'brightness(1.7)', offset: 0.66 }, { transform: 'none', filter: 'none' }], 560, { delay: 40 + i * 48 }); gleam(b, 380 + i * 48);
    });
  }, wait * 1000);
}
let chipT = -9;
function chip() { // (the bar's text is made anew several times a second, so its pop is set by hand, picture by picture)
  const u = (secs() - chipT) / 0.6; if (u > 1.4 || CALM) return; const el = document.querySelector('#hudP .agechip'); if (!el) return;
  el.style.transform = u < 1 ? `scale(${(1 + 0.16 * Math.exp(-u * 4) * Math.cos(u * 11)).toFixed(3)})` : ''; el.style.filter = u < 1 ? `brightness(${(1 + 0.7 * (1 - u) ** 2).toFixed(2)})` : '';
}
function ageBanner(el) {
  anim(el, CALM ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: 'scale(2.1)', filter: 'blur(9px) brightness(2.4)' }, { opacity: 1, transform: 'scale(.96)', filter: 'blur(0) brightness(1.9)', offset: 0.42 }, { opacity: 1, transform: 'scale(1.015)', filter: 'brightness(1.3)', offset: 0.7 }, { opacity: 1, transform: 'none', filter: 'none' }], 620, { easing: 'ease-out' });
}

// ---------------------------------------------------------------- the end of a match
// First the battlefield: the interface fades, the view slows and glides to the fallen HQ (next/lively.js), then the word comes down
// over it, and only then the panel with the numbers and the buttons. A click, Enter, Space or Esc brings the panel at once, but not in
// the first moments: whoever was busy playing as the HQ fell would miss it all.
const END = { n: 0, t0: 0, steps: [], cheer: null, open: false };
function over(how) { // how: { won, draw, quick }
  const el = $('over'), box = el.querySelector('.slate'), head = el.querySelector('.ov-head'), L = life(), id = ++END.n; END.open = false; END.t0 = secs();
  el.classList.toggle('won', !!how.won); el.classList.toggle('lost', !how.won && !how.draw && !how.quick);
  if (how.quick || how.draw) { el.classList.remove('won'); END.open = true; move(box, [{ transform: 'translateY(30px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 300); play('stamp'); return; } // (a battle of the sandbox, a draw)
  document.body.classList.add('ju-end'); document.body.classList.add(how.won ? 'ju-won' : 'ju-lost');
  head.style.visibility = box.style.visibility = 'hidden';
  if (L && L.finale) L.finale(!!how.won);
  if (!CALM) for (const top of [true, false]) { const b = document.createElement('div'); b.className = 'ju-bar'; b.style[top ? 'top' : 'bottom'] = '0'; el.prepend(b); anim(b, [{ transform: `translateY(${top ? -100 : 100}%)` }, { transform: 'none' }], 700); }
  const at = (s, f) => END.steps.push(setTimeout(() => { if (id === END.n && !el.hidden) f(); }, s * 1000));
  const word = (how.won ? 1.5 : 1.7) + (L && L.slow ? 0.7 : 0); // (a slow motion of the falling HQ, where the view has one, has its time first)
  if (how.won) at(0.9, () => { END.cheer = play('cheer'); });
  at(word, () => {
    head.style.visibility = ''; play(how.won ? 'win' : 'lose');
    if (how.won) { glowEdge('rgba(255,214,110,.7)', 'rgba(255,166,40,.45)', 2200); move(head.querySelector('.title'), [{ transform: 'scale(3.2)', opacity: 0, filter: 'blur(12px) brightness(3)' }, { transform: 'scale(.93)', opacity: 1, filter: 'blur(0) brightness(2.2)', offset: 0.36 }, { transform: 'scale(1.03)', filter: 'brightness(1.4)', offset: 0.62 }, { transform: 'none', filter: 'none' }], 720, { easing: 'ease-out' }); }
    else { glowEdge('rgba(150,20,10,.7)', 'rgba(70,0,0,.5)', 2600, 0.9); anim(head.querySelector('.title'), CALM ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: 'translateY(-26px) scale(1.12)', opacity: 0, filter: 'blur(8px)' }, { transform: 'none', opacity: 1, filter: 'blur(0)' }], 1500); }
    anim(head.querySelector('.eyebrow'), [{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }], 1200);
    const rays = head.querySelector('.ov-rays'); if (how.won && rays) anim(rays, [{ opacity: 0 }, { opacity: 0.75 }], 1400);
  });
  at(word + 1.9, () => panel(true));
}
// fireworks over the darkened battlefield, on a canvas of their own under the words: next/lively.js says where a rocket goes up and
// where it bursts (p, q: -1..1 of the picture, as the view sees that spot), z how big it is seen from here
const sky = {
  cv: null, c: null, up: [], stars: [], flash: [], k: 1,
  on() {
    if (this.cv) return; const cv = this.cv = document.createElement('canvas'); this.k = Math.min(1.5, root.devicePixelRatio || 1);
    cv.className = 'ju-sky'; cv.width = Math.round(innerWidth * this.k); cv.height = Math.round(innerHeight * this.k); $('over').prepend(cv); this.c = cv.getContext('2d');
  },
  off() { if (this.cv) this.cv.remove(); this.cv = this.c = null; this.up.length = this.stars.length = this.flash.length = 0; },
  rocket(p, q, T, c1, c2, z) {
    if ($('over').hidden || p.behind || q.behind) return; this.on(); const W = this.cv.width, H = this.cv.height, at = o => [(o.x * 0.5 + 0.5) * W, (0.5 - o.y * 0.5) * H], [x0, y0] = at(p), [x1, y1] = at(q); // (q.y points up)
    this.up.push({ x0, y0, x1, y1: Math.max(H * 0.1, y1), t: 0, T, c1, c2, z: clamp(z, 0.6, 1.6) * H / 900 });
  },
  burst(r) {
    this.flash.push({ x: r.x1, y: r.y1, r: 260 * r.z, c: r.c1, t: 0 }); if (CALM) return; const n = 88, v = rnd(400, 540) * r.z;
    const kind = Math.random(), ring = kind > 0.8, gold = kind < 0.24, tilt = rnd(0.3, 0.6), lean = rnd(-0.6, 0.6), cl = Math.cos(lean), sl = Math.sin(lean); // a ball, a ring seen aslant, or a willow: gold that hangs in the air and falls
    for (let i = 0; i < n; i++) { // (a ball seen from the side: the stars flying at us or away stay near the middle)
      const u = rnd(-1, 1), a = Math.random() * 6.283, core = i > 68, flat = ring && !core, s = flat ? 1 : Math.sqrt(1 - u * u), w = v * (core ? rnd(0.15, 0.4) : flat ? 1 : rnd(0.88, 1.04)), ax = Math.cos(a) * s * w, ay = Math.sin(a) * s * w * (flat ? tilt : 1);
      if (this.stars.length < 1000) this.stars.push({ x: r.x1, y: r.y1, vx: ax * cl - ay * sl, vy: ax * sl + ay * cl - 30 * r.z, t: 0, T: core ? rnd(0.5, 1) : gold ? rnd(1.8, 2.6) : rnd(1.1, 1.9), c: core ? '#fff3cf' : gold ? '#ffc25a' : i % 3 ? r.c1 : r.c2, w: (core ? 1.8 : 2.8) * r.z * 1.25, g: (gold ? 150 : 95) * r.z });
    }
  },
  step(dt) {
    const c = this.c; if (!c) return; dt = Math.min(0.05, dt); const W = this.cv.width, H = this.cv.height;
    c.globalCompositeOperation = 'destination-out'; c.globalAlpha = 1; c.fillStyle = `rgba(0,0,0,${(1 - Math.exp(-dt * 7.5)).toFixed(3)})`; c.fillRect(0, 0, W, H); // (what was drawn before fades: every star trails its light)
    c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
    for (let i = this.up.length - 1; i >= 0; i--) {
      const r = this.up[i], e0 = 1 - (1 - r.t / r.T) ** 1.8; r.t += dt; const u = Math.min(1, r.t / r.T), e = 1 - (1 - u) ** 1.8, at = k => [r.x0 + (r.x1 - r.x0) * k, r.y0 + (r.y1 - r.y0) * k];
      if (!CALM) { c.globalAlpha = 1; c.strokeStyle = '#ffe2a0'; c.lineWidth = 2.4 * r.z; c.beginPath(); c.moveTo(...at(e0)); c.lineTo(...at(e)); c.stroke(); }
      if (u >= 1) { this.up.splice(i, 1); this.burst(r); }
    }
    for (let i = this.flash.length - 1; i >= 0; i--) {
      const f = this.flash[i]; f.t += dt; const u = f.t / 0.35; if (u >= 1) { this.flash.splice(i, 1); continue; }
      const G = c.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r); G.addColorStop(0, '#fff6dc'); G.addColorStop(0.18, f.c); G.addColorStop(1, f.c + '00'); c.globalAlpha = 0.5 * (1 - u) ** 2; c.fillStyle = G; c.fillRect(f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
    }
    for (let i = this.stars.length - 1; i >= 0; i--) {
      const s = this.stars[i]; s.t += dt; const u = s.t / s.T; if (u >= 1) { this.stars[i] = this.stars[this.stars.length - 1]; this.stars.pop(); continue; }
      const d = Math.exp(-dt * 1.9), x = s.x, y = s.y; s.vx *= d; s.vy = s.vy * d + s.g * dt; s.x += s.vx * dt; s.y += s.vy * dt;
      c.globalAlpha = u > 0.6 ? (1 - u) / 0.4 * (Math.random() < 0.35 ? 0.25 : 1) : 1; c.strokeStyle = s.c; c.lineWidth = s.w * (1 - 0.55 * u); c.beginPath(); c.moveTo(x, y); c.lineTo(s.x + 0.1, s.y); c.stroke(); // (going out, they glitter)
    }
    c.globalAlpha = 1;
  }
};
function panel(count) {
  const el = $('over'), box = el.querySelector('.slate'), head = el.querySelector('.ov-head'); if (END.open || el.hidden) return; END.open = true;
  for (const t of END.steps) clearTimeout(t); END.steps.length = 0; head.style.visibility = box.style.visibility = '';
  play('open'); move(box, [{ transform: 'translateY(60px)', opacity: 0 }, { transform: 'translateY(-4px)', opacity: 1, offset: 0.7 }, { transform: 'none', opacity: 1 }], 460);
  const nums = [...box.querySelectorAll('[data-n]')]; if (!count || CALM) return;
  const id = END.n, t0 = secs() + 0.35, show = (b, v) => { b.textContent = b.dataset.time != null ? Math.floor(v / 60) + ':' + String(Math.floor(v % 60)).padStart(2, '0') : Math.round(v).toLocaleString('en-US'); };
  const last = nums.map(b => { show(b, 0); return 0; });
  (function roll() { // they count up one after another
    if (id !== END.n || el.hidden) return; const t = secs() - t0; let more = false;
    nums.forEach((b, i) => { const u = clamp((t - i * 0.32) / 0.6, 0, 1), n = +b.dataset.n; if (last[i] === 1) return; more = true; if (u <= 0) return; show(b, n * (1 - (1 - u) ** 3)); if (u < 1) play('tick', { gain: 2.2, rate: 0.8 + 0.7 * u }); else { last[i] = 1; show(b, n); play('press', { gain: 1.2, rate: 1 + i * 0.12 }); move(b, [{ transform: 'scale(1.35)', filter: 'brightness(1.8)' }, { transform: 'none', filter: 'none' }], 300, { easing: SPRING }); } });
    if (more) setTimeout(roll, 30);
  })();
}
for (const k of ['pointerdown', 'keydown']) document.addEventListener(k, e => { if (END.steps.length && secs() - END.t0 > 1.4 && (!e.key || /^(Enter|Escape| )$/.test(e.key))) panel(false); });
if ($('over') && root.MutationObserver) new MutationObserver(() => {
  if (!$('over').hidden) return; END.n++; for (const t of END.steps) clearTimeout(t); END.steps.length = 0;
  document.body.classList.remove('ju-end', 'ju-won', 'ju-lost'); sky.off(); document.querySelectorAll('.ju-bar').forEach(b => b.remove()); if (END.cheer) END.cheer.fade(0.5); END.cheer = null;
}).observe($('over'), { attributes: true, attributeFilter: ['hidden'] });

// ---------------------------------------------------------------- once a picture (ui.js frame)
let ghostAt = '';
function frame(dt, s) {
  counter(dt, s); chip(); sky.step(dt);
  const q = s.place && s.ghost ? Math.round(s.ghost.x) + ',' + Math.round(s.ghost.y) : ''; if (q && ghostAt && q !== ghostAt) play('snap'); ghostAt = q; // the building in hand goes on to the next place of the grid
}

root.LF_JUICE = {
  play, ageUp, earned, draw, starAt, frame, over, banner: bannerIn, alert: alertBox,
  star(b) { stars.set(b.id, secs()); }, rocket: (...a) => sky.rocket(...a),
  age: () => Math.max(0, ageAt - secs()), // seconds until the blow of the Age up under way, 0: none
  did(f, a, r) { if (typeof r === 'string' || !recent(3)) return; paid = secs(); spot = f === 'build' && a[1] != null ? { x: a[1], y: a[2] } : null; },
  hold(k) { if (!k) return; play('pick'); const b = bar && bar.querySelector(`[data-bb="${k}"]`); if (b) gleam(b); },
  open(b) { const L = life(); if (L) L.poke(b.id); play('open', { rate: b.hq ? 0.8 : 1 }); },
  shut() { if (recent(0.3)) play('close'); },
  sold(list) { let n = 0; for (const [x, y, v] of list) { n += v; float(x, y, '+' + Math.round(v).toLocaleString('en-US'), '#ffe08a', 15); const p = toWindow(x, y, 20); if (p) coins(p.x, p.y, clamp(Math.round(2 + Math.log2(1 + v) * 0.9), 4, list.length > 4 ? 5 : 11), 0.22); } if (n) { MAT.hold = secs() + 0.75; play('coins', { gain: clamp(0.6 + Math.log10(n) / 6, 0.7, 1.2) }); } },
  starNow: b => stars.has(b.id) ? starAt(b) : 1, // (tests)
  get stats() { return { clips: Object.values(takes).reduce((n, t) => n + t.length, 0), played: Object.assign({}, played), floats: floats.length, flying, shown: MAT.shown, open: END.open, calm: CALM }; } // (tests)
};
})(window);
