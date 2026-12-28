/* The title screen and the match set-up (#screen): two steps, the picture cards, the settings panel and the moving key art.
   View only. The lists #mapsel #race #airace #diff stay the truth (ui.js reads and remembers them): a card sets its list and fires
   "change", and shows what the list says. Looks and pictures: ui/menus.css. */
(function () {
'use strict';
const $ = id => document.getElementById(id), scr = $('screen'), S = window.Sim;
if (!scr || !$('playB') || !S) return;
const all = (q, el) => [...(el || scr).querySelectorAll(q)], one = (q, el) => (el || scr).querySelector(q);
const calm = matchMedia('(prefers-reduced-motion:reduce)');

// ---------- the cards ----------
const SAY = {
  race: { human: 'Does everything well', orc: 'Fight hand to hand and recover', elf: 'Fast and magical', dwarf: 'Build, trade and shell', random: 'Let fate decide' },
  agent: { foot: 'Holds the line with soldiers, breaks it with spears', mob: 'Tanks and riders, always on the move', guns: 'A park of guns that shells your base', wings: 'Bombers and helicopters over your army', supply: 'More units, sooner and better fed',
    depth: 'Walls and guns first, then the counterattack', lead: 'Two heroes and an army around them', arms: 'Every kind of unit, each covering the others' },
  mapsel: { coast: 'Sea along the lane', lane: 'Hills, woods, rock', island: '2 v 2 with an ally', valleys: '3 v 3, all on land' }
};
const TRAITS = 4; // how many of a race's traits the chosen card names
const LISTS = ['race', 'mapsel', 'airace', 'diff'];
const TEAMS = { island: ['Islands', '2 v 2 on the islands', 'You and an AI ally against two AIs on the island map: two bases a side, one way across the sea in the middle'],
  valleys: ['Valleys', '3 v 3 in the valleys', 'You and two AI allies against three AIs: three bases a side, each in a valley of its own, and one big middle where all the armies meet. No water'] }; // the team maps: name, how the sentence over the button says it, tip
let team = '', pick = ''; // team: the team map (2 v 2, 3 v 3) that is chosen now; pick: chosen by its card, so Play keeps it
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const names = id => [...$(id).options].map(o => [o.value, o.text, o.title]);
function card(id, v, text, title, n, of) {
  const say = SAY[id] && SAY[id][v], rc = id === 'race' && S.RACES[v];
  const traits = rc ? `<span class="tr">${rc.traits.slice(0, TRAITS).map(t => { const i = t.indexOf(':'); return i < 0 ? `<span>${esc(t)}</span>` : `<span><b>${esc(t.slice(0, i))}</b>${esc(t.slice(i + 1))}</span>`; }).join('')}</span>` : '';
  const pips = id === 'diff' ? `<span class="mm-pips">${Array.from({ length: of }, (_, i) => `<i${i <= n ? ' class="f"' : ''}></i>`).join('')}</span>` : '';
  const words = `<b>${esc(text)}</b>${say ? `<small>${esc(say)}</small>` : ''}${traits}`;
  return `<button type="button" role="radio" class="mm-c ${v === 'random' ? 'any' : v}" data-v="${v}" aria-checked="false" tabindex="-1"${title ? ` title="${esc(title)}"` : ''}>${id === 'diff' ? words + pips : `<span class="pic"></span><span class="cap">${words}</span><i class="seal"></i>`}</button>`;
}
// Impossible (GEP 2026-12-28): one more card right of Expert, "Impossible - <doctrine>". A click takes the agent it names and opens the
// list of all nine; each is a value of #diff like the others. The Naval one needs a map with a sea.
const AGENTS = S.agents ? S.agents.DIFFS : [], mapNow = () => team || $('mapsel').value, dry = v => S.agents.needsSea(v) && !S.MAPS[mapNow()].sea;
for (const v of AGENTS) $('diff').add(new Option(S.agents.nameOf(v), v));
let agent = AGENTS[0]; // the one the card names
try { const v = localStorage.getItem('lf.agent'); if (AGENTS.includes(v)) agent = v; } catch (e) { /* storage blocked */ }
const agentsUI = () => `<button type="button" class="mm-c mm-imp" id="mmImp" aria-haspopup="true" aria-expanded="false" title="Harder than Expert: the agents of the doctrine tournament, each a master of one war doctrine"><b></b><span class="mm-pips">${'<i class="f"></i>'.repeat(5)}</span></button>
  <div class="mm-agents" id="mmAgents" hidden><p>Choose who you fight${S.agents.EDGE ? `. They earn ${Math.round(S.agents.EDGE * 100)}% more Material than you` : ''}</p>${AGENTS.map(v => { const d = S.DOCTRINES[S.agents.doctrineOf(v)]; return `<button type="button" role="radio" data-v="${v}" aria-checked="false" tabindex="-1" style="--c:${d.col}"><i></i><b>${esc(S.agents.styleOf(v))}</b><small>${esc(S.agents.needsSea(v) ? 'Rules the sea. Only on maps with one' : SAY.agent[S.agents.doctrineOf(v)])}</small></button>`; }).join('')}</div>`;
function roster(on) { if (!AGENTS.length) return; $('mmAgents').hidden = !on; $('mmImp').setAttribute('aria-expanded', on); }
for (const id of LISTS) {
  const box = one(`[data-list="${id}"]`), os = id === 'diff' ? names(id).filter(o => !AGENTS.includes(o[0])) : names(id);
  if (id === 'mapsel') for (const k in TEAMS) os.push([k, TEAMS[k][0], TEAMS[k][2]]);
  box.innerHTML = os.map(([v, text, title], i) => card(id, v, text, title, i, AGENTS.length ? os.length + 1 : os.length)).join('') + (id === 'diff' && AGENTS.length ? agentsUI() : '');
}
const value = id => id === 'mapsel' && team || $(id).value;
function choose(id, v) {
  if (id === 'mapsel') { team = pick = TEAMS[v] ? v : ''; }
  if (id === 'diff' && AGENTS.includes(v) && dry(v)) return;
  const el = $(id);
  if (!TEAMS[v] && el.value !== v) { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }
  sync();
}
// the cards, the sentence over the start button and the button itself, from the lists
function sync() {
  if (AGENTS.length) {
    const v = $('diff').value, lead = S.agents.DIFFS.find(x => S.agents.doctrineOf(x) === 'lead');
    if (AGENTS.includes(v)) { if (dry(v)) { $('diff').value = lead; $('diff').dispatchEvent(new Event('change', { bubbles: true })); return; } agent = v; try { localStorage.setItem('lf.agent', v); } catch (e) { /* storage blocked */ } }
    else if (dry(agent)) agent = lead;
    const c = $('mmImp'), t = S.agents.nameOf(agent); if (c.firstChild.textContent !== t) c.firstChild.textContent = t;
    c.setAttribute('aria-checked', AGENTS.includes(v));
    for (const b of all('[data-v]', $('mmAgents'))) b.disabled = dry(b.dataset.v);
  }
  for (const id of LISTS) for (const b of all('[data-v]', one(`[data-list="${id}"]`))) {
    const on = b.dataset.v === value(id);
    if ((b.getAttribute('aria-checked') === 'true') !== on) b.setAttribute('aria-checked', on);
    b.tabIndex = on ? 0 : -1;
  }
  const nm = (id, any) => { const v = $(id).value; return v === 'random' ? any : S.RACES[v] ? S.RACES[v].name : v; };
  const me = nm('race', 'a random race'), foe = nm('airace', 'a random enemy'), hard = $('diff').selectedOptions[0].text, map = value('mapsel');
  const vs = `<b class="mm-you">${esc(me[0].toUpperCase() + me.slice(1))}</b> against <b class="mm-foe">${esc(foe)}</b><small>`
    + (TEAMS[map] ? TEAMS[map][1] : map === 'lane' ? '1 v 1 inland' : '1 v 1 on the coast') + ', ' + esc(hard) + '</small>';
  const n = S.MAPS[map].np / 2, arms = (side, id) => `<span class="mm-arms ${side}${n > 2 ? ' many' : ''}">${`<i class="${$(id).value}"></i>`.repeat(n)}</span>`, duel = arms('mine', 'race') + '<b>vs</b>' + arms('theirs', 'airace');
  for (const [q, t] of [['.mm-vs', vs], ['.mm-duel', duel]]) { const p = one(q); if (p.dataset.t !== t) { p.dataset.t = t; p.innerHTML = t; } }
  $('startB').hidden = !!team; $('isleB').hidden = !team; if (team && $('isleB').dataset.map !== team) { $('isleB').dataset.map = team; $('isleB').title = TEAMS[team][2]; }
}
for (const id of LISTS) $(id).addEventListener('change', sync);

// ---------- the two steps ----------
const step = () => scr.dataset.step;
function settings(on) { $('mmSet').hidden = !on; one('[data-mm="set"]').setAttribute('aria-expanded', on); }
function go(to, from) {
  scr.dataset.step = to; settings(false); roster(false); scr.classList.remove('first');
  if (to === 'setup') { sync(); (team ? $('isleB') : $('startB')).focus({ preventScroll: true }); }
  else if (from) $('playB').focus({ preventScroll: true });
  art();
}
$('playB').addEventListener('click', () => { team = pick; go('setup'); });
const ACTS = {
  isle() { team = 'island'; go('setup'); },
  vale() { team = 'valleys'; go('setup'); },
  back() { go('title', true); },
  set() { settings($('mmSet').hidden); },
  codex() { book(); scr.hidden = true; $('codex').hidden = false; $('codex').scrollTop = 0; }
};
// The codex leads back to this menu when it was opened from it. (ui.js does so only before the first match: over a battle, which
// stands still behind the menu, or after one it would leave you in that battle.)
let from = null; // the battle behind the menu as the codex was opened
const book = () => { from = window.LF && LF.game(); };
const home = () => {
  if (!from || !$('codex').hidden) return;
  if (from === LF.game()) { scr.hidden = false; $('paused').hidden = true; } // (a sandbox battle picked in the codex is another one: stay there)
  from = null;
};
$('codexX').addEventListener('click', home);
addEventListener('keydown', e => { if (e.key === 'Escape' && from) setTimeout(home); }, true);
// ("Counter sandbox" opens the codex too, ui.js: here it comes to the sandbox's own part of it)
$('sandB').addEventListener('click', () => { book(); const s = $('scen'); if (s) (s.closest('section') || s).scrollIntoView({ block: 'start' }); });
scr.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b && b.dataset.mm) return ACTS[b.dataset.mm]();
  if (b && b.id === 'mmImp') { const on = $('mmAgents').hidden; choose('diff', agent); return roster(on); }
  if (!e.target.closest('.mm-agents') || (b && b.dataset.v)) roster(false);
  if (b && b.dataset.v) return choose(b.closest('[data-list]').dataset.list, b.dataset.v);
  if (!$('mmSet').hidden && !e.target.closest('.mm-set')) settings(false);
});
// a double click on a card is "this one, go"
scr.addEventListener('dblclick', e => { if (e.target.closest('.mm-races [data-v]')) (team ? $('isleB') : $('startB')).click(); });

// Keys. Esc: closes the settings, then goes back from the set-up to the title (and only then on to ui.js, which goes back to a running
// match; with none to go back to it does nothing). Arrows: along the choices, or from card to card. Enter with nothing in hand: the
// gold button.
addEventListener('keydown', e => {
  if (scr.hidden || e.ctrlKey || e.metaKey || e.altKey) return;
  const at = document.activeElement, inside = at && at !== document.body && scr.contains(at);
  if (e.key === 'Escape') {
    if (AGENTS.length && !$('mmAgents').hidden) { roster(false); $('mmImp').focus({ preventScroll: true }); } else if (!$('mmSet').hidden) settings(false); else if (step() === 'setup') go('title', true); else if (!$('resumeB').hidden) return;
    e.stopPropagation(); e.preventDefault(); return;
  }
  if (e.key === 'Enter' && !inside && at === document.body) {
    e.preventDefault(); (step() === 'setup' ? (team ? $('isleB') : $('startB')) : $('resumeB').hidden ? $('playB') : $('resumeB')).click(); return;
  }
  const way = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]; if (!way) return;
  if (inside && at.matches('input,select')) return;
  const box = inside && at.closest('[role=radiogroup]');
  const set = box ? all('[data-v]', box).filter(b => !b.disabled) : step() === 'title' ? all('.mm-nav button').filter(b => !b.hidden) : null;
  if (!set) return;
  const i = at.id === 'mmImp' ? set.findIndex(b => b.dataset.v === agent) : set.indexOf(at), to = set[i < 0 ? (way > 0 ? 0 : set.length - 1) : (i + way + set.length) % set.length];
  e.preventDefault(); if (box) { choose(box.dataset.list, to.dataset.v); if (box.dataset.list === 'diff') roster(AGENTS.includes(to.dataset.v)); } to.focus({ preventScroll: true });
}, true);

// every opening starts at the title; over a running match it is the same menu with Resume on top and the battle behind it
function opened() {
  if (scr.hidden) { scr.classList.remove('first'); art(); return; }
  scr.classList.toggle('live', !$('resumeB').hidden);
  scr.dataset.step = 'title'; settings(false); sync(); art();
}
new MutationObserver(opened).observe(scr, { attributes: true, attributeFilter: ['hidden'] });

// ---------- the moving key art ----------
// The still picture is always there (menus.css). Over it, where a real graphics card draws, a small canvas shows the same picture alive:
// near and far things drift apart a little, capes, manes and banners stir, clouds and mist move, embers rise, and now and then a far
// stroke of lightning lights the field. It stands still on the set-up, over a running match, in a hidden tab and for whoever asked
// for less motion, and gives everything back when a match starts.
// Pictures: the art, its map (red: how near, green: how loose the cloth and hair, blue: how misty) and the light of the lightning.
const VS = `attribute vec2 p; varying vec2 v; void main() { v = p * vec2(.5, -.5) + .5; gl_Position = vec4(p, 0., 1.); }`;
const FS = `precision highp float; varying vec2 v; uniform sampler2D art, map, bolt; uniform vec4 crop; uniform vec2 lean, px; uniform float t, f, on;
vec3 pic(vec2 w) { return (texture2D(art, w + px * vec2(.375, .125)).rgb + texture2D(art, w + px * vec2(-.125, .375)).rgb + texture2D(art, w - px * vec2(.375, .125)).rgb + texture2D(art, w + px * vec2(.125, -.375)).rgb) * .25; } // (four looks for a spot: clean edges on a small screen too)
float h(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n(vec2 p) { vec2 i = floor(p), q = fract(p); q = q * q * (3. - 2. * q); return mix(mix(h(i), h(i + vec2(1, 0)), q.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), q.x), q.y); }
float fb(vec2 p) { return n(p) * .55 + n(p * 2.03 + 7.) * .3 + n(p * 4.1 + 3.) * .15; }
void main() {
  vec2 u = (v - .5) * (1. - .022 * on) * crop.xy + crop.zw, s = vec2(0.);
  for (int i = 0; i < 3; i++) s = lean * (texture2D(map, u - s).r - .3) * .011; // (how far this spot has moved, asked again where it came from)
  vec3 q = texture2D(map, u - s).rgb; float loose = q.g * q.g * on;
  s += vec2(sin(u.x * 41. - t * 2.7 + u.y * 23.), cos(u.x * 33. + u.y * 29. - t * 2.2)) * loose * vec2(.0020, .0036);
  vec3 c = pic(u - s);
  float sky = smoothstep(.07, .02, q.r); // the storm drifts: two copies on their way, one fading in while the other fades out
  if (sky > .01) { vec2 d = vec2(.0105, .0016) * on; float a = fract(t * .045), b = fract(a + .5); vec2 ua = u + d * (a - .5), ub = u + d * (b - .5);
    float sa = smoothstep(.07, .02, texture2D(map, ua).r), sb = smoothstep(.07, .02, texture2D(map, ub).r);
    c = mix(c, mix(mix(c, texture2D(art, ua).rgb, sa), mix(c, texture2D(art, ub).rgb, sb), abs(2. * a - 1.)), sky); }
  float m = fb(vec2(u.x * 6. - t * .055, u.y * 15.)) * fb(vec2(u.x * 11. - t * .09, u.y * 24. + 4.)); vec2 e = (u - vec2(.665, .60)) / vec2(.17, .20);
  c += mix(vec3(.10, .13, .19), vec3(.66, .36, .16), exp(-dot(e, e))) * q.b * (m - .24) * .62 * on;
  vec3 b = texture2D(bolt, u - s).rgb * f; gl_FragColor = vec4(1. - (1. - clamp(c, 0., 1.)) * (1. - b), 1.);
}`;
const EV = `attribute vec4 a; uniform vec4 crop; uniform vec2 lean, px; uniform float t; varying float b;
void main() { float l = fract(t * (.035 + .05 * a.z) + a.x), k = l * (1. - l) * 4., r = 6.28 * a.w; // an ember: from between the ranks up and away on the wind
  vec2 q = vec2(.46 + .52 * a.y, .86 - .20 * a.w) + vec2(-.13 * l + .012 * sin(l * 17. + r), -(.26 + .34 * a.z) * l); q += lean * .006 * a.z; vec2 w = (q - crop.zw) / crop.xy; // (crop.zw: the middle)
  b = k * (.55 + .45 * sin(t * (5. + 9. * a.y) + r)); gl_Position = vec4(w.x * 2., -w.y * 2., 0., 1.); gl_PointSize = px.y / 900. * (a.z > .93 ? 11. : 2.4 + 3.4 * a.w * a.w); }`;
const EF = `precision mediump float; varying float b; void main() { vec2 d = gl_PointCoord * 2. - 1.; float r = dot(d, d), k = exp(-r * 5.) * (1. - r); if (r > 1.) discard; gl_FragColor = vec4(vec3(1.0, .47, .13) * k * b * 1.15, 0.); }`;
const EMBERS = 36, FRAME = 32; // (milliseconds between two drawings: about 30 a second is plenty here)
let show = null; // the running show
const forced = () => scr.dataset.art === 'on'; // (for pictures of it on a machine without a graphics card)
const wanted = () => !scr.hidden && step() === 'title' && !scr.classList.contains('live') && !document.hidden && !calm.matches;
const urls = q => (getComputedStyle(one(q)).backgroundImage.match(/url\((["']?)(.*?)\1\)/g) || []).map(u => u.replace(/^url\(["']?|["']?\)$/g, ''));
const picture = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
const soft = name => /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name || '');
let ready = false; // (the game's own start comes first)
function art() {
  if (scr.hidden) { if (show) show.end(); show = null; return; }
  if (!ready || !wanted()) return;
  if (show) { show.go(); return; }
  if (!forced() && window.View3D && View3D.gpu && soft((View3D.gpu() || {}).name)) return;
  begin();
}
async function begin() {
  const me = show = { go() {}, end() { me.gone = true; } }; let pics;
  try { pics = await Promise.all([urls('.mm-img')[0], ...urls('.mm-more')].map(picture)); } catch (e) { return; }
  if (me.gone || pics.length < 3) return;
  const cv = one('.mm-live'), gl = cv.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' }); if (!gl) return;
  const info = gl.getExtension('WEBGL_debug_renderer_info'), free = () => { cv.classList.remove('on'); const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); cv.replaceWith(cv.cloneNode()); };
  if (!forced() && info && soft(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))) { free(); return; }
  const prog = (vs, fs, name) => { const P = gl.createProgram(); for (const [k, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const o = gl.createShader(k); gl.shaderSource(o, src); gl.compileShader(o); gl.attachShader(P, o); } gl.bindAttribLocation(P, 0, name); gl.linkProgram(P); return gl.getProgramParameter(P, gl.LINK_STATUS) ? P : null; };
  const A = prog(VS, FS, 'p'), E = prog(EV, EF, 'a'); if (!A || !E) { free(); return; }
  const at = (P, k) => gl.getUniformLocation(P, k), uA = {}, uE = {}; for (const k of ['art', 'map', 'bolt', 'crop', 'lean', 'px', 't', 'f', 'on']) uA[k] = at(A, k); for (const k of ['crop', 'lean', 't', 'px']) uE[k] = at(E, k);
  try {
    pics.forEach((im, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, im); for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v); });
  } catch (e) { free(); return; } // (a picture the page may not read)
  const buf = d => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW); return b; };
  let sd = 7; const rnd = () => (sd = sd * 16807 % 2147483647) / 2147483647; // (its own numbers: the game's are not touched)
  const quad = buf([-1, -1, 3, -1, -1, 3]), seeds = buf(Array.from({ length: EMBERS * 4 }, rnd));
  const W = pics[0].naturalWidth, H = pics[0].naturalHeight, bs = getComputedStyle(one('.mm-img')).backgroundPosition.split(',')[0].split(' ').map(x => parseFloat(x) / 100);
  let crop = [1, 1, 0.5, 0.5], size = 1, t = 0, held = false, last = 0, raf = 0, slow = 0, seen = 0, strike = 5 + rnd() * 4; const aim = [0, 0], lean = [0, 0];
  const fit = () => { // the same piece of the picture as the still one behind (cover, its position), its middle in crop[2], crop[3]
    const w = cv.clientWidth || innerWidth, h = cv.clientHeight || innerHeight, k = Math.min(1, 2560 / w) * Math.min(size * (window.devicePixelRatio || 1), 1.5), x = Math.max(w / W, h / H), cw = w / (W * x), ch = h / (H * x);
    cv.width = Math.round(w * k); cv.height = Math.round(h * k); crop = [cw, ch, (1 - cw) * bs[0] + cw / 2, (1 - ch) * bs[1] + ch / 2];
  };
  const move = e => { aim[0] = e.clientX / innerWidth * 2 - 1; aim[1] = e.clientY / innerHeight * 2 - 1; };
  const flash = x => x < 0 ? 0 : (Math.exp(-x * 11) + (x > 0.17 ? 0.75 * Math.exp(-(x - 0.17) * 6) : 0)) * 0.62;
  function paintArt(now) {
    raf = 0; if (me.gone || !wanted()) return; raf = requestAnimationFrame(paintArt);
    const dt = now - last; if (dt < FRAME - 6) return; last = now; if (dt < 400 && !held) t += dt / 1000;
    // too slow here (the battle behind it is loading, or a weak card): a coarser picture first, then the still one
    if (!held && dt < 400 && seen++ > 20) { slow += ((dt > 62 ? 1 : 0) - slow) * 0.03; if (slow > 0.55) { slow = 0; seen = 0; if (size > 0.6) { size = 0.6; fit(); } else { me.end(); return; } } }
    lean[0] += (aim[0] * 0.75 + Math.sin(t * 0.23) * 0.55 - lean[0]) * 0.035; lean[1] += (aim[1] * 0.4 + Math.sin(t * 0.17 + 1) * 0.3 - lean[1]) * 0.035;
    if (t > strike + 2.5) strike = t + 8 + rnd() * 9;
    const on = Math.min(1, t / 3), so = on * on * (3 - 2 * on);
    gl.viewport(0, 0, cv.width, cv.height); gl.disable(gl.BLEND); gl.useProgram(A); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1i(uA.art, 0); gl.uniform1i(uA.map, 1); gl.uniform1i(uA.bolt, 2); gl.uniform4fv(uA.crop, crop); gl.uniform2f(uA.px, crop[0] / cv.width, crop[1] / cv.height); gl.uniform2f(uA.lean, lean[0] * so, lean[1] * so); gl.uniform1f(uA.t, t); gl.uniform1f(uA.f, flash(t - strike)); gl.uniform1f(uA.on, so); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.useProgram(E); gl.bindBuffer(gl.ARRAY_BUFFER, seeds); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.uniform4fv(uE.crop, crop); gl.uniform2f(uE.lean, lean[0] * so, lean[1] * so); gl.uniform2f(uE.px, cv.width, cv.height); gl.uniform1f(uE.t, t + 40); gl.drawArrays(gl.POINTS, 0, Math.round(EMBERS * so));
    cv.classList.add('on');
  }
  addEventListener('pointermove', move, { passive: true }); addEventListener('resize', fit); cv.addEventListener('webglcontextlost', () => me.end());
  me.go = () => { if (!raf && !me.gone) { last = performance.now(); raf = requestAnimationFrame(paintArt); } };
  me.end = () => { if (me.gone) return; me.gone = true; if (raf) cancelAnimationFrame(raf); raf = 0; removeEventListener('pointermove', move); removeEventListener('resize', fit); free(); };
  me.at = (x, bolt) => { t = x; held = true; strike = x - bolt; }; // (for pictures: one moment, so long after a stroke of lightning)
  scr.mmShow = me; fit(); me.go();
}
document.addEventListener('visibilitychange', art); calm.addEventListener('change', () => { if (calm.matches && show) { show.end(); show = null; } else art(); });
// the pictures that show up later (a lit plate, the cards of the set-up) are fetched early, so that nothing blinks or pops in
const kept = [];
function fetchAll() {
  const css = [...document.styleSheets].find(q => /ui\/menus\.css/.test(q.href || '')); if (!css) return; // (the one-file build has them inside)
  try {
    const list = [...css.cssRules].flatMap(r => [...r.cssText.matchAll(/url\(["']?([^"')]+)["']?\)/g)].map(m => new URL(m[1], css.href).href));
    for (const u of new Set(list)) { const i = new Image(); i.src = u; kept.push(i); }
  } catch (e) { /* (a page opened from the disk: they come when they are needed) */ }
}
const wake = () => { fetchAll(); setTimeout(() => { ready = true; art(); }, 1500); };
if (document.readyState === 'complete') wake(); else addEventListener('load', wake);

opened();
})();
