{
const S = window.Sim;
const $ = id => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d');
const CW = 1200, VH = S.H + 60, OY = 30, WW = S.W, BW = S.BUILD_X || S.BASE_W; // (the old flat view's: the inland map's size)
const COL = ['#4a8fe0', '#e0533d'], DARK = ['#1d3d66', '#6a1f14'], LIGHT = ['#9cc6f5', '#f5a593'];
// The letter a pressed key stands for, a to z, or '' (2026-12-23: GEP's Windows also types Greek, where Q types ';' and A types 'α').
// A key that types a Latin letter is that letter, so it always matches what is printed on it (French and German keyboards too);
// one that types anything else goes by its place on the keyboard. , . / + - = have jobs of their own and are never a letter.
const keyOf = e => { const k = e.key || ''; return /^[a-z]$/i.test(k) ? k.toLowerCase() : /^[,.<>/+=-]$/.test(k) ? '' : (/^Key([A-Z])$/.exec(e.code || '') || ['', ''])[1].toLowerCase(); };
const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FIT = CW / WW;
const HOME = () => ({ z: 1.15, x: ME ? WW : 0, y: 0 }); // start zoomed in on your own base (clampView keeps it on the map)
let CH = 470; // logical height: follows the window's shape (full-screen view, round 13)
let infoOff = false, place = null, ghost = null, lastAge = 1, started = false, lastOver = false; // ghost: where the building being placed would go (placeAt)
let g, speed = 1, paused = false, lines = false, sel = null, scenario = null, acc = 0, last = 0, menu = null;
let view = { z: FIT, x: 0, y: 0 };
// 3D battlefield (Three.js) when WebGL is available; the 2D canvas stays as the fallback and as the overlay for bars and text
const V3 = !!(window.View3D && View3D.init($('stage'), cv, S));
const CALM = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
let lastDt = 0, lastFx = 0;
// Whose eyes: ME is the side this browser plays (0 = left/blue, 1 = right/red); MYSEAT is my seat in g.cmdrs (online and lobby
// matches; in a solo match it is just my side). Online, the other team sees the map from its own end, so everything "mine" goes
// through ME, never a fixed 0. MYK is always 0 (one seat a base since 2026-12-21).
// In a team game (the island map, 2v2) each side has two bases, each its own player with its own Age, Material and buildings:
// MEP is mine (g.players[MEP]), ME still my side for what the whole team shares (vision, the army, who is friend or foe).
// On the lane MEP === ME.
let ME = 0, MEP = 0, MYSEAT = 0, MYK = 0;
const mine = o => (o.pl != null ? o.pl : o.side) === MEP; // my own building, mine, unit (an ally's belong to its own player)
const FOE = () => 1 - ME;
const NET = () => !!(window.Net && Net.playing());
const myMat = () => g.players[MEP].mat;
const asMe = fn => fn(); // read-only checks as my player (kept from team wallets: callers keep one shape)
// What just happened here, for the sounds and motion that answer it (next/juice.js, which comes after this file)
const JU = (what, ...a) => { const j = window.LF_JUICE; return j ? guard('answers', () => j[what](...a)) : undefined; };
// Every order to the battle goes through here: solo at once; online at the host's next tick, on every browser alike.
function act(f, a, done) {
  const told = r => { JU('did', f, a || [], r); if (done) done(r); };
  if (NET()) { const e = Net.order(f, a || [], told); if (e) toast(e); return; }
  const r = Lockstep.exec(g, MYSEAT, f, a || []);
  told(r);
  return r;
}
const isPaused = () => NET() ? !!g.paused : paused;
const gameSpeed = () => NET() ? g.speed || 1 : speed;
const inWatch = x => { const w = S.watchOf(g, ME); return w > 0 && (ME ? x >= S.W - w : x <= w); };

function clampView() {
  view.z = Math.max(FIT, Math.min(3, view.z));
  const vw = CW / view.z, vh = CH / view.z;
  view.x = vw >= WW ? (WW - vw) / 2 : Math.max(0, Math.min(WW - vw, view.x));
  view.y = vh >= VH ? (VH - vh) / 2 : Math.max(0, Math.min(VH - vh, view.y));
}
function zoomAt(f, sx, sy) { // sx, sy in canvas logical px
  if (V3) { View3D.zoom(f, sx, sy); return; }
  const wx = view.x + sx / view.z, wy = view.y + sy / view.z;
  view.z *= f; clampView();
  view.x = wx - sx / view.z; view.y = wy - sy / view.z; clampView();
}
function toWorld(e) {
  const r = cv.getBoundingClientRect();
  const sx = (e.clientX - r.left) / r.width * CW, sy = (e.clientY - r.top) / r.height * CH;
  return { sx, sy, x: view.x + sx / view.z, y: view.y + sy / view.z - OY, px: e.clientX - r.left, py: e.clientY - r.top };
}

// backdrop: the battle that runs behind the title screen.
// test: the test room (GEP 2026-12-19): the red side only defends, its HQ cannot fall, and a wall stands across the middle.
let matchSeed = 0; // the ground of the match on screen
function newMatch(backdrop, map, test) {
  ME = 0; MEP = 0; MYSEAT = 0; MYK = 0; if (V3) View3D.setSide(0);
  endAim(false); scenario = null; sel = null; closeMenu(); setPlace(null); started = true;
  $('screen').hidden = true; $('codex').hidden = true;
  // map: 'island' for a 2v2 on the island map (you and an AI ally against two AIs), 'valleys' for a 3v3, else the lane
  // test: a test room, in the Age and with the race last picked there; { age, wall, mat, seed, races } starts one that carries those over (trStart)
  // races (GEP 2026-12-18): yours and the AI's from the title screen; in a team game your AI allies play your race
  const mine = raceSel('race', 'human'), foe = raceSel('airace', 'random');
  const tr = test && backdrop !== true ? Object.assign({ wall: true, age: testAge }, test) : null;
  matchSeed = tr && tr.seed || (Math.random() * 1e9) | 0;
  g = S.createGame({ mode: 'match', difficulty: $('diff').value, seed: matchSeed, map: backdrop === true ? 'coast' : map || mapSel(),
    races: backdrop === true ? ['random', 'random'] : tr && tr.races || [tr && testRace || mine, foe, mine, foe, mine, foe], test: tr || undefined });
  lastAge = g.players[MEP].age; // (a test room can open in a later Age: nothing to announce)
  lastHud = ['', '']; lastMk = ''; $('perks').hidden = true;
  FX.reset(); if (V3) { View3D.reset(); View3D.home(); }
  view = HOME(); clampView();
  $('over').hidden = true; lastOver = false; showHud(true);
  renderBuildBar(true);
  renderInfo();
  if (backdrop !== true) startBanner();
}
// The battlefield, said once at the start of a match (it used to sit on the first perk screen), and where perks come from now.
function startBanner() {
  const m = g.map, P = g.players[MEP];
  if (g.test) { banner(`Test room · ${m && m.kind === 'coast' ? 'Coast' : 'Inland'}${P.age > 1 ? ' · Age ' + P.age : ''}`, 'Red only defends: its HQ cannot fall', testNote(m && m.kind === 'coast'), 7000); return; }
  const L = m && m.lands, two = L && new Set(L).size > 1; // (race lands, GEP 2026-12-21: each side fights from its own race's land)
  const land = !two ? (MAP_NOTE[m && m.theme] || '') : m.kind === 'island' ? 'Each player\'s corner is the land of their race.' : m.kind === 'valleys' ? 'Each valley is the land of its player\'s race.' : 'Each side fights from its own race\'s land. ' + [...new Set(L)].map(r => LAND_NOTE[r]).join(' ');
  const note = m ? (m.kind === 'island' ? ISLE_NOTE + ' ' : m.kind === 'valleys' ? VALE_NOTE + ' ' : m.kind === 'coast' ? COAST_NOTE + ' ' : '') + land : '';
  banner(m ? m.name : `Age 1 · ${eraOf(1, P)}`, 'Perks are for sale at your HQ · P', note, 7000);
}
function raceSel(id, def) { const e = $(id); return e && e.value || def; }
// The mouse pointer is my race's own (GEP 2026-12-28; pictures and rules: ui/cursor.css, made by tools/ui-art/cursors.js): on the title
// screen the race picked there, in an online room my seat's, in a battle the one I play. Random stays Humanity's until a match draws it.
function cursorRace() {
  const P = g && started && !scenario && g.players && g.players[MEP], open = id => !$(id).hidden;
  let r = NET() && P ? P.race : open('online') && window.Net && Net.race() || (open('screen') || !P ? raceSel('race', 'human') : P.race);
  if (!S.RACES[r]) r = 'human';
  const d = document.documentElement.dataset; if (d.cursor !== r) d.cursor = r;
}
function mapSel() { const e = $('mapsel'); return e && e.value || 'coast'; } // the 1v1 map: the coast (with a sea) or inland
// The four races: a player's Age names and what its race offers (races.js through sim.js).
const eraOf = (a, P) => { const R = S.RACES && S.RACES[(P || (g && g.players[MEP]) || {}).race]; return (R && R.eras && R.eras[a]) || S.AGES[a]; };
const costOf = d => S.priceOf && g ? S.priceOf(g.players[MEP], d) : d.cost; // what it costs me (Orc defenses and walls are cheaper)
// A lobby match (online, or offline teams): net.js builds the game and hands it over with my seat.
function startGame(gm, seat) {
  endAim(false); scenario = null; sel = null; menu = null; setPlace(null); started = true;
  g = gm; MYSEAT = seat >= 0 ? seat : 0;
  const c = g.cmdrs && g.cmdrs[MYSEAT]; ME = c ? c.side : 0; MEP = c ? c.pl : ME; MYK = c ? c.k : 0; lastAge = g.players[MEP].age;
  for (const id of ['screen', 'codex', 'over', 'perks']) $(id).hidden = true;
  lastOver = false; lastHud = ['', '']; lastMk = ''; $('menu').dataset.h = ''; $('selpanel').hidden = true;
  FX.reset(); if (V3) { View3D.reset(); View3D.setSide(ME); View3D.home(); }
  view = HOME(); clampView(); paused = false; showHud(true); renderBuildBar(true); renderInfo(); hud(); startBanner();
}
// The lobby match is over, or we left the room: a solo battle runs behind the title screen again.
function endOnline() { newMatch(true); started = false; showHud(false); $('screen').hidden = false; $('resumeB').hidden = true; $('over').hidden = true; hud(); }
// After a snapshot every object is new: point the selection and the open menu at the new ones.
function remap() {
  const f = o => o && (g.units.find(u => u.id === o.id) || g.buildings.find(b => b.id === o.id)) || null;
  sel = f(sel); if (menu && menu.b) { menu.b = f(menu.b); if (!menu.b) closeMenu(); }
  if (aim) { aim.b = f(aim.b); if (aim.group) aim.group = aim.group.map(f).filter(Boolean); if (!aim.b) endAim(true); } // a strike being aimed
}
function showHud(on) { for (const id of ['topbar', 'buildbar']) $(id).hidden = !on || (id !== 'topbar' && g && g.mode !== 'match'); barFit(); }
function fitCanvas() {
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth || 1, h = cv.clientHeight || 1;
  CH = CW * h / w;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
}

// ---------- terrain (drawn once) ----------
const terrain = document.createElement('canvas');
terrain.width = WW; terrain.height = VH;
(function paintTerrain() {
  const t = terrain.getContext('2d');
  t.fillStyle = '#3a3a28'; t.fillRect(0, 0, WW, VH);
  const lane = t.createLinearGradient(0, OY + S.TOP - 20, 0, OY + S.BOT + 20);
  lane.addColorStop(0, '#5d573c'); lane.addColorStop(0.5, '#7a6f4c'); lane.addColorStop(1, '#5a5439');
  t.fillStyle = lane; t.fillRect(0, OY + S.TOP - 24, WW, S.BOT - S.TOP + 48);
  let a = 12345; const r = () => (a = (a * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 4200; i++) {
    const x = r() * WW, y = r() * VH, onLane = y > OY + S.TOP - 24 && y < OY + S.BOT + 24;
    t.fillStyle = onLane ? `rgba(40,30,15,${0.06 + r() * 0.1})` : `rgba(${80 + r() * 40},${100 + r() * 40},50,${0.25 + r() * 0.3})`;
    t.fillRect(x, y, onLane ? 2 + r() * 3 : 1 + r() * 2, onLane ? 1 + r() * 2 : 2 + r() * 3);
  }
  t.strokeStyle = 'rgba(40,30,15,.18)'; t.lineWidth = 3;
  for (const y of [OY + S.MID - 30, OY + S.MID + 30]) { t.beginPath(); for (let x = 0; x <= WW; x += 20) t.lineTo(x, y + Math.sin(x / 70) * 6); t.stroke(); }
  const pad = (x0, c) => { t.fillStyle = c; t.fillRect(x0, OY + 22, BW - 10, S.H - 44); };
  pad(0, 'rgba(74,143,224,.13)'); pad(WW - BW + 10, 'rgba(224,83,61,.13)');
  t.setLineDash([8, 10]); t.strokeStyle = 'rgba(255,240,200,.25)'; t.lineWidth = 2;
  t.beginPath(); t.moveTo(WW / 2, OY + S.TOP - 20); t.lineTo(WW / 2, OY + S.BOT + 20); t.stroke(); t.setLineDash([]);
  for (let i = 0; i < 110; i++) {
    const x = r() * WW, y = r() < 0.5 ? 6 + r() * 20 : VH - 6 - r() * 20;
    t.fillStyle = `rgba(40,${70 + r() * 30},35,.85)`; t.beginPath(); t.arc(x, y, 4 + r() * 6, 0, 7); t.fill();
  }
})();
FX.init({ OY, ALT: S.ALT, W: WW, H: VH, near: (x, y) => { // how much an explosion there shakes the 2D view: from close by only, and only on screen (the 3D view: shakeCam in next/view.js)
  const u = (x - view.x) * view.z / CW, v = (y + OY - view.y) * view.z / CH;
  return u < 0 || u > 1 || v < 0 || v > 1 ? 0 : Math.max(0, Math.min(1, (view.z - 1.7) / 1.3));
} });
const fogC = document.createElement('canvas'); fogC.width = WW / 4; fogC.height = VH / 4;
const fctx = fogC.getContext('2d');

// ---------- drawing ----------
function shadow(x, y, rx, a) { ctx.fillStyle = `rgba(0,0,0,${a || 0.28})`; ctx.beginPath(); ctx.ellipse(x, y + 2, rx, rx * 0.45, 0, 0, 7); ctx.fill(); }
// Has it really lost health? Building up and every bonus to its health leave tiny rounding errors (0.99999999999999 of full), and
// a plain hp < maxHp then showed a full bar over a building nobody had touched, for good.
const isHurt = o => o.hp < o.maxHp * (1 - 1e-6);
function hpBar(o, x, y, w) {
  if (!isHurt(o)) return;
  ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(x - w / 2, y, w, 3);
  const f = o.hp / o.maxHp;
  ctx.fillStyle = f > 0.5 ? '#7bd65a' : f > 0.25 ? '#f2c23a' : '#f05a3a';
  ctx.fillRect(x - w / 2, y, w * Math.max(0, f), 3);
}
function aimAngle(u) { return u.aim && u.aim.alive ? Math.atan2(u.aim.y - u.y, u.aim.x - u.x) : (u.face > 0 ? 0 : Math.PI); }

// The 2D view's shapes come in four eras: the Gunpowder Age (Age 2) draws like Medieval, later Ages one era down (Age 3 World War = era 2).
const era = a => a >= 3 ? a - 1 : 1;
function drawAir(u) {
  const x = u.x, gy = u.y + OY, y = gy - S.ALT, f = u.face, c = COL[u.side], look = u.def.look;
  shadow(x, gy, u.r, 0.18);
  ctx.save(); ctx.translate(x, y); ctx.scale(f, 1);
  const ea = era(u.age), body = ea === 4 ? '#c9b98f' : ea === 3 ? '#7f8a92' : '#6f7552';
  if (look === 'heli') {
    ctx.fillStyle = body; ctx.beginPath(); ctx.ellipse(0, 0, 11, 4.5, 0, 0, 7); ctx.fill(); ctx.fillRect(-20, -1.5, 12, 3);
    ctx.fillStyle = c; ctx.fillRect(-4, -2, 8, 2);
    ctx.strokeStyle = 'rgba(30,30,30,.6)'; ctx.lineWidth = 1.5; const a = g.t * 40;
    ctx.beginPath(); ctx.moveTo(-14 * Math.cos(a), -7); ctx.lineTo(14 * Math.cos(a), -7); ctx.stroke();
  } else if (look === 'bomber' || look === 'strikejet' || look === 'requiem') {
    ctx.fillStyle = body; ctx.fillRect(-11, -2.5, 22, 5); ctx.fillRect(-3, -10, 6, 20); ctx.fillRect(-12, -5, 3, 10);
    ctx.fillStyle = c; ctx.fillRect(-1, -10, 2, 20);
  } else if (look === 'recon') {
    ctx.fillStyle = '#9aa08a'; ctx.fillRect(-8, -1.5, 16, 3); ctx.fillRect(-2, -9, 4, 18);
    ctx.fillStyle = c; ctx.fillRect(-1, -9, 2, 3);
  } else { // fighter, jet, cherub
    ctx.fillStyle = body; ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-9, -3); ctx.lineTo(-9, 3); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(2, 0); ctx.lineTo(-5, -10); ctx.lineTo(-7, -10); ctx.lineTo(-4, 0); ctx.lineTo(-7, 10); ctx.lineTo(-5, 10); ctx.closePath(); ctx.fill();
    ctx.fillStyle = c; ctx.fillRect(-6, -1, 8, 2);
    if (ea === 4) { ctx.strokeStyle = '#ffe9a8'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(-2, 0, 6, 0, 7); ctx.stroke(); }
  }
  ctx.restore();
  hpBar(u, x, y - 14, 18);
}

function drawGround(u) {
  const x = u.x, y = u.y + OY, f = u.face, c = COL[u.side], d = DARK[u.side], look = u.def.look;
  const bob = u.moving ? Math.sin(g.t * 10 + u.id) * 1 : 0;
  if (look === 'tank' || look === 'mbt' || look === 'ossuary' || look === 'mlrs' || look === 'choir') {
    const big = look === 'ossuary' ? 1.3 : look === 'mbt' ? 1.12 : 1;
    shadow(x, y + 4, 17 * big);
    ctx.save(); ctx.translate(x, y); ctx.scale(big, big);
    const hull = look === 'ossuary' || look === 'choir' ? '#5c5144' : look === 'mbt' || look === 'mlrs' ? '#77796a' : '#545a3c';
    ctx.fillStyle = '#2a2a22'; ctx.fillRect(-15, -2, 30, 8);
    ctx.fillStyle = hull; ctx.fillRect(-14, -9, 28, 10);
    ctx.fillStyle = c; ctx.fillRect(-14, -9, 28, 3);
    if (look === 'mlrs') { // self-propelled howitzer: a boxy turret aft, the long gun raised
      const a = aimAngle(u), bk = Math.cos(a) > 0 ? -1 : 1;
      ctx.fillStyle = '#8f8466'; ctx.fillRect(-7 + bk * 4, -17, 14, 8); ctx.fillStyle = c; ctx.fillRect(-5 + bk * 4, -18, 10, 2);
      ctx.strokeStyle = '#3c4030'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(bk * 4, -14); ctx.lineTo(Math.cos(a) * 24, -20 + Math.sin(a) * 6); ctx.stroke();
    }
    else if (look === 'choir') { ctx.fillStyle = '#c9b98f'; ctx.fillRect(-6, -22, 12, 13); ctx.beginPath(); ctx.moveTo(-6, -22); ctx.lineTo(0, -30); ctx.lineTo(6, -22); ctx.fill(); ctx.strokeStyle = '#3a3226'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(0, -18); ctx.lineTo(16 * f, -30); ctx.stroke(); }
    else {
      const a = aimAngle(u);
      ctx.fillStyle = look === 'ossuary' ? '#c9b98f' : hull; ctx.beginPath(); ctx.arc(0, -10, 7, 0, 7); ctx.fill();
      ctx.strokeStyle = '#3c4030'; ctx.lineWidth = look === 'ossuary' ? 4 : 3; ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(Math.cos(a) * 20, -10 + Math.sin(a) * 9); ctx.stroke();
      if (look === 'ossuary') { ctx.fillStyle = '#e8dfc6'; ctx.beginPath(); ctx.arc(0, -10, 2.5, 0, 7); ctx.fill(); ctx.fillStyle = '#c9b98f'; ctx.fillRect(-12, -18, 2, 9); ctx.fillRect(10, -18, 2, 9); }
      else { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(0, -10, 2.5, 0, 7); ctx.fill(); }
    }
    ctx.restore(); hpBar(u, x, y - 26 * big, 26); return;
  }
  if (look === 'knight' || look === 'scout') {
    shadow(x, y + 3, 11);
    ctx.save(); ctx.translate(x, y + bob); ctx.scale(f, 1);
    ctx.fillStyle = look === 'scout' ? '#8a6a44' : '#6b4a2e'; ctx.beginPath(); ctx.ellipse(0, -5, 10, 4.5, 0, 0, 7); ctx.fill();
    ctx.fillRect(6, -11, 4, 7); ctx.fillRect(-8, -2, 2, 6); ctx.fillRect(6, -2, 2, 6);
    ctx.fillStyle = c; ctx.fillRect(-6, -8, 12, 4);
    ctx.fillStyle = look === 'scout' ? '#6d5a3a' : '#c9ccd2'; ctx.fillRect(-2, -17, 5, 9); ctx.fillStyle = '#e2c4a0'; ctx.beginPath(); ctx.arc(0.5, -19, 3, 0, 7); ctx.fill();
    if (look === 'knight') { ctx.fillStyle = '#c9ccd2'; ctx.beginPath(); ctx.arc(0.5, -19, 3.2, 0, 7); ctx.fill(); ctx.strokeStyle = '#d9c9a0'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(-2, -13); ctx.lineTo(18, -16); ctx.stroke(); }
    ctx.restore(); hpBar(u, x, y - 26, 18); return;
  }
  shadow(x, y + 1, 6);
  ctx.save(); ctx.translate(x, y + bob); ctx.scale(f, 1);
  const ea = era(u.age), a4 = ea === 4, a3 = ea === 3, a2 = ea === 2;
  ctx.fillStyle = a4 ? '#c9b98f' : a3 ? '#6e735e' : a2 ? '#4d5536' : (look === 'sword' ? '#9aa0a8' : '#7a5d3c');
  const bw = a4 ? 8 : 6;
  ctx.fillRect(-bw / 2, -12, bw, 10);
  ctx.fillStyle = c; ctx.fillRect(-bw / 2, -8, bw, 3);
  ctx.fillStyle = '#2b2b22'; ctx.fillRect(-3, -2, 2, 4); ctx.fillRect(1, -2, 2, 4);
  ctx.fillStyle = a4 ? '#d9cba3' : '#e2c4a0'; ctx.beginPath(); ctx.arc(0, -15, a4 ? 3.6 : 3, 0, 7); ctx.fill();
  if (a2 || a3) { ctx.fillStyle = a3 ? '#5d6450' : '#4d5536'; ctx.beginPath(); ctx.arc(0, -16, 3.6, Math.PI, 0); ctx.fill(); }
  if (a4) { ctx.fillStyle = '#7d1f1a'; ctx.fillRect(-5, -12, 2, 12); ctx.fillStyle = '#3a3226'; ctx.fillRect(-2, -16, 4, 1.5); }
  ctx.strokeStyle = '#2d2a22'; ctx.lineWidth = 1.5; ctx.beginPath();
  if (look === 'spear') { ctx.moveTo(-2, -4); ctx.lineTo(10, -22); }
  else if (look === 'sword') { ctx.strokeStyle = '#dfe3e8'; ctx.moveTo(3, -8); ctx.lineTo(10, -15); ctx.stroke(); ctx.fillStyle = d; ctx.fillRect(-6, -11, 3, 7); ctx.beginPath(); }
  else if (look === 'bow') { ctx.arc(4, -9, 6, -1.2, 1.2); }
  else if (look === 'xbow') { ctx.moveTo(1, -8); ctx.lineTo(9, -8); ctx.moveTo(8, -11); ctx.lineTo(8, -5); }
  else if (look === 'rifle' || look === 'modern') { ctx.moveTo(-1, -7); ctx.lineTo(11, -10); }
  else if (look === 'mg') { ctx.lineWidth = 2.5; ctx.moveTo(-1, -6); ctx.lineTo(12, -7); ctx.moveTo(9, -7); ctx.lineTo(10, -2); }
  else if (look === 'bazooka' || look === 'atgm') { ctx.lineWidth = 3.5; ctx.strokeStyle = '#3d4230'; ctx.moveTo(-6, -12); ctx.lineTo(10, -14); }
  else if (look === 'mortar') { ctx.lineWidth = 3; ctx.moveTo(5, 1); ctx.lineTo(9, -10); }
  else if (look === 'warden' || look === 'litany') { ctx.lineWidth = 3; ctx.strokeStyle = '#3a3226'; ctx.moveTo(0, -8); ctx.lineTo(12, -9); }
  else if (look === 'lance') { ctx.lineWidth = 2.5; ctx.strokeStyle = '#d6c27a'; ctx.moveTo(-6, -2); ctx.lineTo(14, -20); }
  ctx.stroke(); ctx.restore();
  hpBar(u, x, y - 22, 12);
}
function drawUnit(u) {
  ctx.save(); ctx.translate(u.x, u.y + OY); ctx.scale(1.35, 1.35); ctx.translate(-u.x, -u.y - OY);
  u.fly ? drawAir(u) : drawGround(u);
  ctx.restore();
}

const ROOF = { 1: ['#8a6e4b', '#6e4a33'], 2: ['#7b7d72', '#5f6158'], 3: ['#9aa1a6', '#6c7378'], 4: ['#a8977a', '#4a3b32'] };
// Line works in the 2D view: a ditch, a manned post, a trap belt or a ward pylon with its dome (sim.js LINE_WORKS)
function work2D(b, x, y, age, c) {
  const d = b.def;
  if (d.line === 'ditch') {
    ctx.fillStyle = d.pin && age === 1 ? '#2f5d7a' : age === 4 ? '#2b2433' : '#4a3d2c'; ctx.fillRect(x - 12, y - 22, 24, 44);
    ctx.fillStyle = age === 1 ? '#4c86a8' : '#6b5b44'; ctx.fillRect(x - 8, y - 20, 16, 40);
    if (age >= 2) { ctx.fillStyle = age === 4 ? '#9a6bd8' : '#bdb6a6'; for (let k = -16; k <= 16; k += 8) { ctx.beginPath(); ctx.moveTo(x - 4, y + k + 3); ctx.lineTo(x, y + k - 4); ctx.lineTo(x + 4, y + k + 3); ctx.fill(); } }
  } else if (d.line === 'post' && !d.ward) {
    ctx.fillStyle = age === 1 ? '#6f6040' : '#8c7d5a'; ctx.beginPath(); ctx.ellipse(x, y, 13, 24, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = age === 1 ? '#7a5a36' : '#c2b089'; for (let k = -18; k <= 18; k += 6) ctx.fillRect(x + (b.side === 0 ? 6 : -10), y + k - 2, 4, 4);
  } else if (d.ward) {
    const f = b.shMax ? Math.max(0, b.sh / b.shMax) : 1;
    ctx.fillStyle = '#3b312a'; ctx.fillRect(x - 4, y - 18, 8, 18); ctx.fillStyle = '#c9b48a'; ctx.fillRect(x - 2, y - 24, 4, 6);
    if (f > 0) { ctx.globalAlpha = 0.18 + 0.25 * f; ctx.fillStyle = '#8fd0ff'; ctx.beginPath(); ctx.arc(x, y, d.ward.r, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; }
  } else {
    ctx.strokeStyle = d.dot ? '#ff7a3d' : d.burst ? '#4f5a3a' : age === 1 ? '#8a6a3f' : '#777'; ctx.lineWidth = 1.5; ctx.beginPath();
    for (let k = -20; k <= 20; k += 5) { ctx.moveTo(x - 9, y + k); ctx.lineTo(x + 9, y + k + 4); ctx.moveTo(x + 9, y + k); ctx.lineTo(x - 9, y + k + 4); }
    ctx.stroke();
  }
  ctx.fillStyle = c; ctx.fillRect(x - 6, y + 23, 12, 3);
  if (b.level > 1) drawStars(b.level, x, y - 24, 4, 2);
}
function drawBuilding(b, ghost) {
  const x = b.x, y = b.y + OY, c = COL[b.side], d = DARK[b.side], cat = b.hq ? 'hq' : b.def.cat, age = era(b.age);
  if (ghost) ctx.globalAlpha = 0.45;
  if (b.hq) {
    shadow(x, y + 18, 34);
    if (age === 1) {
      ctx.fillStyle = '#8b8577'; ctx.fillRect(x - 24, y - 30, 48, 46);
      ctx.fillStyle = '#a59f90'; for (let i = -24; i < 24; i += 10) ctx.fillRect(x + i, y - 36, 6, 7);
      ctx.fillStyle = '#5d584d'; ctx.fillRect(x - 6, y + 2, 12, 14);
    } else if (age === 4) {
      ctx.fillStyle = '#6b5d4c'; ctx.fillRect(x - 26, y - 26, 52, 42);
      ctx.fillStyle = '#a8977a'; ctx.beginPath(); ctx.moveTo(x - 10, y - 26); ctx.lineTo(x, y - 62); ctx.lineTo(x + 10, y - 26); ctx.fill();
      ctx.beginPath(); ctx.moveTo(x - 26, y - 26); ctx.lineTo(x - 20, y - 44); ctx.lineTo(x - 14, y - 26); ctx.fill(); ctx.beginPath(); ctx.moveTo(x + 14, y - 26); ctx.lineTo(x + 20, y - 44); ctx.lineTo(x + 26, y - 26); ctx.fill();
      ctx.fillStyle = '#ffd35c'; ctx.beginPath(); ctx.arc(x, y - 10, 5, 0, 7); ctx.fill();
    } else {
      ctx.fillStyle = age === 3 ? '#8d9398' : '#7d7f74'; ctx.beginPath(); ctx.ellipse(x, y, 30, 22, 0, Math.PI, 0); ctx.fill(); ctx.fillRect(x - 30, y, 60, 14);
      ctx.fillStyle = '#2b2c26'; ctx.fillRect(x - 14, y - 6, 28, 5);
      ctx.strokeStyle = '#555'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x + 10, y - 20); ctx.lineTo(x + 10, y - 44); ctx.stroke();
      if (age === 3) { ctx.strokeStyle = '#ddd'; ctx.beginPath(); ctx.arc(x + 10, y - 44, 6, Math.PI * 0.2, Math.PI * 0.9); ctx.stroke(); }
    }
    ctx.fillStyle = c; ctx.fillRect(x - 30, y + 12, 60, 4);
    hpBar(b, x, y - 66, 50);
    ctx.globalAlpha = 1; return;
  }
  if (b.def && b.def.line) { work2D(b, x, y, age, c); ctx.globalAlpha = 1; return; } // line works (2D view)
  if (cat === 'wall') { // a wall segment across the lane, seen from the side: posts or blocks stacked along y
    const WC = { 1: ['#7a5a36', '#5b4127'], 2: ['#9a9a8c', '#6f6f63'], 3: ['#b7bcbf', '#7d8488'], 4: ['#6d5f52', '#3b312a'] }[age];
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.fillRect(x - 4, y - 20, 14, 44);
    for (let k = -20; k < 22; k += age === 1 ? 6 : 10) {
      const h = age === 1 ? 22 + ((k * 7) & 3) : age === 4 ? 30 : 24;
      ctx.fillStyle = WC[0]; ctx.fillRect(x - 6, y + k - h + 8, 12, h);
      ctx.fillStyle = WC[1]; ctx.fillRect(x + 2, y + k - h + 8, 4, h);
      if (age === 1) { ctx.fillStyle = WC[0]; ctx.beginPath(); ctx.moveTo(x - 6, y + k - h + 8); ctx.lineTo(x, y + k - h + 1); ctx.lineTo(x + 6, y + k - h + 8); ctx.fill(); }
      if (age === 4) { ctx.fillStyle = '#c9b48a'; ctx.beginPath(); ctx.moveTo(x - 3, y + k - h + 8); ctx.lineTo(x, y + k - h - 2); ctx.lineTo(x + 3, y + k - h + 8); ctx.fill(); }
    }
    if (age >= 2) { ctx.strokeStyle = age === 2 ? '#3d3a33' : '#555'; ctx.lineWidth = 1; ctx.beginPath(); for (let k = -18; k < 22; k += 5) { ctx.moveTo(x - 9, y + k); ctx.lineTo(x - 6, y + k - 3); } ctx.stroke(); }
    ctx.fillStyle = c; ctx.fillRect(x - 6, y + 22, 12, 3);
    if (b.level > 1) drawStars(b.level, x, y - 22, 4, 2);
    hpBar(b, x, y - 30, 24);
    ctx.globalAlpha = 1; return;
  }
  if (b.def && b.def.fort) { // fortress: wide keep with towers, tier grows with Age
    const [fw, fr] = ROOF[age], dir = b.side ? -1 : 1;
    shadow(x, y + 16, 30);
    ctx.fillStyle = fw; ctx.fillRect(x - 26, y - 22, 52, 36);
    ctx.fillStyle = fr; ctx.fillRect(x - 28, y - 26, 56, 6);
    for (const tx of [-24, 24]) { ctx.fillStyle = fw; ctx.fillRect(x + tx - 7, y - 40, 14, 54); ctx.fillStyle = fr; for (let i = -7; i < 7; i += 5) ctx.fillRect(x + tx + i, y - 45, 3, 5); }
    ctx.fillStyle = 'rgba(0,0,0,.55)'; for (const sx of [-12, 0, 12]) ctx.fillRect(x + sx - 2, y - 14, 4, 7);
    ctx.fillStyle = '#2a2a24'; ctx.fillRect(x - 5, y + 2, 10, 12);
    ctx.strokeStyle = '#222'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x, y - 24); ctx.lineTo(x + dir * 20, y - 30); ctx.stroke();
    if (age === 4) { ctx.fillStyle = '#c9b48a'; for (const tx of [-24, 24]) { ctx.beginPath(); ctx.moveTo(x + tx - 6, y - 45); ctx.lineTo(x + tx, y - 62); ctx.lineTo(x + tx + 6, y - 45); ctx.fill(); } }
    ctx.fillStyle = c; ctx.fillRect(x - 26, y + 12, 52, 3);
    if (b.level > 1) drawStars(b.level, x, y - 48, 4, 2);
    hpBar(b, x, y - 66, 50);
    ctx.globalAlpha = 1; return;
  }
  if (b.def && b.def.arty) { // artillery emplacement: sandbag ring + long barrel raised toward the enemy
    const dir = b.side ? -1 : 1;
    shadow(x, y + 10, 20);
    ctx.fillStyle = age === 1 ? '#7a5a36' : '#8a8064'; ctx.beginPath(); ctx.ellipse(x, y + 4, 20, 10, 0, 0, 7); ctx.fill();
    ctx.fillStyle = age === 1 ? '#5b4127' : age === 4 ? '#3b312a' : '#4c5340'; ctx.fillRect(x - 10, y - 8, 20, 12);
    ctx.strokeStyle = age === 4 ? '#c9b48a' : '#2a2a24'; ctx.lineWidth = age === 1 ? 3 : 4; ctx.beginPath();
    if (age === 1) { ctx.moveTo(x - dir * 8, y); ctx.lineTo(x + dir * 12, y - 30); ctx.stroke(); ctx.fillStyle = '#3d2a1a'; ctx.beginPath(); ctx.arc(x + dir * 12, y - 30, 4, 0, 7); ctx.fill(); }
    else { ctx.moveTo(x, y - 4); ctx.lineTo(x + dir * 26, y - 22); ctx.stroke(); }
    ctx.fillStyle = c; ctx.fillRect(x - 10, y + 6, 20, 3);
    if (b.level > 1) drawStars(b.level, x, y - 14, 4, 2);
    hpBar(b, x, y - 38, 36);
    ctx.globalAlpha = 1; return;
  }
  shadow(x, y + 13, 18);
  const [wall, roof] = ROOF[age];
  const tall = cat === 'defense' ? 26 : cat === 'intel' ? 22 : 14;
  ctx.fillStyle = wall; ctx.fillRect(x - 14, y - tall, 28, tall + 12);
  ctx.fillStyle = roof; ctx.fillRect(x - 16, y - tall - 6, 32, 7);
  ctx.fillStyle = c; ctx.fillRect(x - 14, y + 6, 28, 3);
  ctx.fillStyle = d;
  if (cat === 'spawner') { if (S.UNITS[b.def.unit].fly) { ctx.fillStyle = '#333'; ctx.fillRect(x - 13, y + 1, 26, 4); ctx.fillStyle = '#ddd'; ctx.fillRect(x - 10, y + 2.5, 4, 1); ctx.fillRect(x - 2, y + 2.5, 4, 1); ctx.fillRect(x + 6, y + 2.5, 4, 1); } else ctx.fillRect(x - 4, y - 2, 8, 12); }
  if (cat === 'defense') { for (let i = -14; i < 14; i += 8) ctx.fillRect(x + i, y - tall - 11, 5, 6); if (b.def.weapons && b.def.weapons[0].airOnly) { ctx.strokeStyle = '#222'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x, y - tall - 6); ctx.lineTo(x + 10, y - tall - 22); ctx.stroke(); } }
  if (cat === 'econ') { ctx.fillStyle = '#444'; ctx.fillRect(x + 6, y - tall - 16, 5, 12); ctx.fillStyle = 'rgba(200,200,200,.4)'; ctx.beginPath(); ctx.arc(x + 9 + Math.sin(g.t) * 2, y - tall - 22 - (g.t * 6 % 8), 4, 0, 7); ctx.fill(); }
  if (cat === 'intel') { ctx.strokeStyle = '#ddd'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y - tall - 12, 6, Math.PI * 1.1 + g.t, Math.PI * 1.9 + g.t); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x, y - tall - 6); ctx.lineTo(x, y - tall - 12); ctx.stroke(); }
  if (cat === 'support') { ctx.fillStyle = '#ffd35c'; ctx.beginPath(); ctx.arc(x, y - 4, 4, 0, 7); ctx.fill(); if (b.picks && b.picks.length) { ctx.fillStyle = '#fff'; ctx.fillRect(x - 10, y - tall - 2, 20, 3); } }
  drawStars(b.level || 1, x, y + 16, 4, 2);
  ctx.fillStyle = '#fff'; ctx.font = '600 10px ' + F_UI; ctx.textAlign = 'center';
  if (view.z > 1.1) ctx.fillText(b.def.name.split(' ')[0].slice(0, 10), x, y + 24);
  if (b.def.unit && !ghost) {
    ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y - tall - 16, 5, 0, 7); ctx.stroke();
    ctx.strokeStyle = LIGHT[b.side]; ctx.beginPath(); ctx.arc(x, y - tall - 16, 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * b.prog); ctx.stroke();
  }
  hpBar(b, x, y - tall - 26, 26);
  ctx.globalAlpha = 1;
}

// where a shot is now: the battle only counts its flight down; a shot at a unit flies to that unit while it lives
function projXY(p) {
  const k = 1 - Math.max(0, p.life) / p.max, t = p.target, home = !p.w.splash && !p.block && t.alive;
  const tx = home ? t.x : p.tx, ty = home ? t.y : p.ty;
  return [p.sx + (tx - p.sx) * k, p.sy + (ty - p.sy) * k];
}
function drawProj(p) {
  const k = 1 - Math.max(0, p.life) / p.max, w = p.w;
  const lob = w.proj === 'shell' && w.splash && w.minRange ? 4 * k * (1 - k) * 0.85 * S.shellLob(w, Math.hypot(p.tx - p.sx, p.ty - p.sy)).h // artillery: fired high
    : w.proj === 'arrow' || w.proj === 'bolt' ? Math.sin(Math.PI * k) * Math.min(60, p.max * 70) : 0;
  const alt = p.a0 + (p.a1 - p.a0) * k, [px, py] = projXY(p);
  const x = px, y = py + OY - lob - 8 - alt;
  const dx = p.tx - p.sx, dy = p.ty - p.sy - (p.a1 - p.a0), l = Math.hypot(dx, dy) || 1;
  if (w.proj === 'bullet') { ctx.strokeStyle = 'rgba(255,230,140,.9)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - dx / l * 10, y - dy / l * 10); ctx.stroke(); }
  else if (w.proj === 'beam') { ctx.strokeStyle = w.type === 'aa' ? 'rgba(255,240,180,.95)' : 'rgba(255,190,90,.95)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - dx / l * 22, y - dy / l * 22); ctx.stroke(); }
  else if (w.proj === 'plasma') { ctx.fillStyle = 'rgba(150,215,255,.45)'; ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.fill(); ctx.fillStyle = '#eaf7ff'; ctx.beginPath(); ctx.arc(x, y, 3, 0, 7); ctx.fill(); }
  else if (w.proj === 'rocket') { ctx.fillStyle = '#ffb347'; ctx.beginPath(); ctx.arc(x, y, 2.5, 0, 7); ctx.fill(); ctx.fillStyle = 'rgba(220,220,220,.35)'; ctx.beginPath(); ctx.arc(x - dx / l * 6, y - dy / l * 6, 4, 0, 7); ctx.fill(); }
  else if (w.proj === 'shell' || w.proj === 'bomb') { ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(x, y, w.splash ? 2.8 : 2, 0, 7); ctx.fill(); }
  else if (w.proj === 'flak') { if (k > 0.9) { ctx.fillStyle = 'rgba(60,60,60,.6)'; ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.fill(); } }
  else { ctx.strokeStyle = '#e8dcc0'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - dx / l * 7, y - dy / l * 7); ctx.stroke(); }
}
function drawFx(f) {
  const a = f.a || 0;
  if (f.kind === 'muzzle') { if (f.proj !== 'arrow' && f.proj !== 'bolt') { ctx.fillStyle = 'rgba(255,220,120,.9)'; ctx.beginPath(); ctx.arc(f.x + Math.sign(f.tx - f.x) * 9, f.y + OY - 9 - a, f.proj === 'bullet' ? 2 : 4, 0, 7); ctx.fill(); } }
}

function pointSeen(x, y) {
  if (!g.fog || g.reveal[ME].all > 0) return true;
  if (inWatch(x)) return true;
  for (const o of g.units) if (o.alive && o.side === ME && Math.abs(o.x - x) < 300 && Math.hypot(o.x - x, o.y - y) < S.sightOf(o)) return true;
  for (const o of g.buildings) if (o.alive && o.side === ME && Math.hypot(o.x - x, o.y - y) < S.sightOf(o)) return true;
  return false;
}
const evSeen = e => pointSeen(e.x, e.y);
function seeable(o) { return o.side === ME || !g.fog || S.visible(g, ME, o); }
function drawFog() {
  if (!g.fog) return;
  if (g.reveal[ME].all > 0) return;
  fctx.globalCompositeOperation = 'source-over';
  fctx.clearRect(0, 0, fogC.width, fogC.height);
  fctx.fillStyle = 'rgba(8,10,14,.62)'; fctx.fillRect(0, 0, fogC.width, fogC.height);
  fctx.globalCompositeOperation = 'destination-out';
  const wch = S.watchOf(g, ME);
  if (wch) { fctx.fillStyle = '#000'; fctx.fillRect(ME ? (WW - wch) / 4 : 0, 0, wch / 4, fogC.height); } // watch posts: own half
  const src = g.units.filter(u => u.alive && u.side === ME).concat(g.buildings.filter(b => b.alive && b.side === ME));
  for (const o of src) {
    const r = S.sightOf(o) / 4, x = o.x / 4, y = (o.y + OY) / 4;
    const gr = fctx.createRadialGradient(x, y, r * 0.7, x, y, r);
    gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    fctx.fillStyle = gr; fctx.beginPath(); fctx.arc(x, y, r, 0, 7); fctx.fill();
  }
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(fogC, 0, 0, WW, VH);
}

function draw() {
  if (V3) return draw3d();
  fitCanvas();
  const bs = cv.width / CW;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cv.width, cv.height);
  clampView();
  const z = bs * view.z, [shx, shy] = FX.shakeOffset();
  ctx.setTransform(z, 0, 0, z, (-view.x + shx) * z, (-view.y + shy) * z);
  ctx.drawImage(terrain, 0, 0);
  FX.drawGround(ctx);
  // my building land: the build line, and the building being placed (no build tiles since 2026-12-21)
  if (g.mode === 'match') {
    const L = buildLine();
    ctx.strokeStyle = place ? 'rgba(255,211,92,.85)' : 'rgba(255,255,255,.28)'; ctx.lineWidth = 2; ctx.setLineDash([10, 7]);
    ctx.beginPath(); ctx.moveTo(L.x, L.y0 + OY); ctx.lineTo(L.x, L.y1 + OY); ctx.stroke(); ctx.setLineDash([]);
    for (const f of ghostFeet()) { ctx.strokeStyle = f.ok ? '#ffd35c' : '#ff6a5c'; ctx.fillStyle = f.ok ? 'rgba(255,211,92,.18)' : 'rgba(255,106,92,.18)'; ctx.lineWidth = 2; ctx.fillRect(f.x0, f.y0 + OY, f.x1 - f.x0, f.y1 - f.y0); ctx.strokeRect(f.x0, f.y0 + OY, f.x1 - f.x0, f.y1 - f.y0); }
  }
  for (const m of g.mines) if (m.alive && m.side === ME) { ctx.fillStyle = 'rgba(255,200,80,.5)'; ctx.beginPath(); ctx.arc(m.x, m.y + OY, 4, 0, 7); ctx.fill(); }
  // remembered enemy buildings (last seen)
  if (g.fog) for (const [id, m] of g.seen[ME]) { const b = g.buildings.find(x => x.id === id); if (!b || !S.visible(g, ME, b)) drawBuilding(m, true); }
  const ground = g.buildings.filter(b => b.alive && seeable(b)).concat(g.units.filter(u => u.alive && !u.fly && seeable(u))).sort((a, b) => a.y - b.y);
  const air = g.units.filter(u => u.alive && u.fly && seeable(u)).sort((a, b) => a.y - b.y);
  if (sel && sel.alive) { ctx.strokeStyle = '#ffd35c'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(sel.x, sel.y + OY + 2, sel.r + 6, (sel.r + 6) * 0.5, 0, 0, 7); ctx.stroke(); }
  if (several()) for (const b of picked()) { ctx.strokeStyle = '#ffd35c'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(b.x, b.y + OY + 2, b.r + 6, (b.r + 6) * 0.5, 0, 0, 7); ctx.stroke(); }
  drawCovers2d(); drawReach2d();
  for (const o of ground) o.kind === 'unit' ? drawUnit(o) : drawBuilding(o);
  drawFog();
  drawAims2d();
  if (lines || sel) {
    for (const u of ground.concat(air)) {
      if (!u.ws || (!lines && u !== sel)) continue;
      u.ws.forEach((st, i) => {
        const t = st.target; if (!t || !t.alive || !seeable(t)) return;
        ctx.strokeStyle = u === sel ? (i ? '#ffe9a8' : '#ffd35c') : (u.side ? 'rgba(255,120,100,.3)' : 'rgba(130,180,255,.3)');
        ctx.lineWidth = u === sel ? 2 : 1;
        ctx.beginPath(); ctx.moveTo(u.x, u.y + OY - 8 - (u.fly ? S.ALT : 0)); ctx.lineTo(t.x, t.y + OY - 8 - (t.fly ? S.ALT : 0)); ctx.stroke();
      });
    }
  }
  for (const o of air) drawUnit(o);
  for (const p of g.projs) if (p.side === ME || seeable(p.target) || seeable(p.src)) {
    drawProj(p);
    if (!isPaused() && (p.w.proj === 'rocket' || p.w.proj === 'shell')) { const k = 1 - Math.max(0, p.life) / p.max, [px, py] = projXY(p); FX.trail(px, py, p.a0 + (p.a1 - p.a0) * k + 8 + (p.w.splash && p.w.minRange && p.w.proj === 'shell' ? Math.sin(Math.PI * k) * Math.min(60, p.max * 70) : 0), p.w.proj); }
  }
  for (const f of g.fx) drawFx(f);
  FX.drawTop(ctx);
  ctx.textAlign = 'center';
  for (const t of g.texts) { if (t.own != null && t.own !== ME) continue; ctx.globalAlpha = Math.min(1, t.life / t.max * 1.5); ctx.font = `700 ${t.size}px ${F_UI}`; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.strokeText(t.str, t.x, t.y + OY); ctx.fillStyle = t.color; ctx.fillText(t.str, t.x, t.y + OY); }
  ctx.globalAlpha = 1;
  ctx.setTransform(bs, 0, 0, bs, 0, 0);
  if (g.fog && g.reveal[ME].all > 0) { ctx.fillStyle = '#9cd2ff'; ctx.font = '15px "Share Tech Mono",monospace'; ctx.textAlign = 'center'; ctx.fillText(`SATELLITE VISION ${Math.ceil(g.reveal[ME].all)}s`, CW / 2, 92); }
}

// ---------- guarded rings: missile defense, the Aegis veil (GEP 2026-12-18) and counter-artillery (GEP 2026-12-24) ----------
// Each guards a ring around it (S.coverR): a battery about a third of a base, a counter-artillery building most of one, a veil
// nearly all of one. The view shows the rings while they matter: the battery or
// veil selected (every one of them with a double-click or Shift-clicks), while placing a new one (the spot under the pointer
// and the ones already standing, so the gaps show), and while aiming a strike (the enemy's you know of: veils stop every
// strike, missile defense only ICBMs). Counter-artillery's ring is where a shell has to come down to be shot at; it grows with
// the building's range (levels, doctrines). kind 'veil', 'abm' or 'ram' (S.coverKind); hot: the one in focus, drawn brighter.
const COVER_COL = { veil: '#8fd0ff', abm: '#7ef0c2', ram: '#ffb45e' };
function coverRings() {
  const out = [], have = new Set(), kindOfCover = S.coverKind;
  const add = (b, hot) => { if (!b || !b.def || have.has(b.id) || !S.coverR(b.def)) return; have.add(b.id); out.push({ x: b.x, y: b.y, r: S.coverR(b.def, b.rangeMult), kind: kindOfCover(b.def), hot }); };
  if (!g) return out;
  if (aim && aimTargets().length) {
    const icbm = kindOf(aim.b) === 'icbm', known = g.fog ? [...g.seen[ME].values()] : g.buildings.filter(b => b.alive && b.side !== ME); // seen: what you remember
    for (const b of known) if (b.side !== ME && b.def && (b.def.shield || (icbm && b.def.abm))) out.push({ x: b.x, y: b.y, r: S.coverR(b.def), kind: kindOfCover(b.def), hot: false });
    return out;
  }
  const pd = place && S.BUILDINGS[place];
  if (pd && S.coverR(pd)) {
    for (const b of g.buildings) if (b.alive && mine(b) && b.def && kindOfCover(b.def) === kindOfCover(pd)) add(b, false);
    if (ghost && ghost.ok) out.push({ x: ghost.x, y: ghost.y, r: S.coverR(pd, S.defRangeK(g.players[MEP], pd, 1)), kind: kindOfCover(pd), hot: true, ghost: true });
    return out;
  }
  if (sel && sel.alive && sel.kind === 'building') add(sel, true);
  if (several()) for (const b of picked()) add(b, false);
  return out;
}
// what a selected battery's or veil's ring takes in, for its panel
function coverNote(b) {
  const R = Math.round(S.coverR(b.def, b.rangeMult)); if (!R) return '';
  const inside = g.buildings.filter(o => o.alive && o.side === b.side && o !== b && o.def && o.def.cat !== 'wall' && Math.hypot(o.x - b.x, o.y - b.y) <= R);
  const hq = inside.some(o => o.hq), n = inside.filter(o => !o.hq).length, what = [hq ? 'your HQ' : '', n ? `${n} building${n > 1 ? 's' : ''}` : ''].filter(Boolean).join(' and ');
  return `<p class="mute">Its ring (radius <b class="mono">${R}</b>, shown on the map) ${b.def.shield ? 'shelters' : 'guards'} ${what || 'none of your buildings'}${hq ? '' : what ? ', not your HQ' : ''}.</p>`;
}
// what a counter-artillery building does at its level, and what its magazine holds now
function ramNote(b) {
  if (!b.def.ram) return '';
  const q = S.ramStats(b), [one, many] = S.RAM_TRY[b.def.ram.kind], n = Math.floor(b.ramN || 0), left = Math.ceil(b.ramT || 0), each = b.def.ram.each, sec = v => +v.toFixed(1);
  return `<p class="mute">Now: <b class="mono">${Math.round(q.chance * 100)}%</b> a ${one}, ${q.shots} ${many}, ${each ? `one more every ${sec(q.reload)}s` : `then ${sec(q.reload)}s to reload`}.</p>
    <p class="wst">${n >= q.shots ? `Ready: all ${q.shots} ${many}` : n ? `${n} of ${q.shots} ${many} left${left ? each ? `, the next in ${left}s` : `, full again after ${left}s of quiet` : ''}` : `Reloading: ${left}s`}</p>`;
}
// What the defense school's doctrines add to a strike building, a veil (the HQ's own too) or missile defense (GEP 2026-12-21)
function docNote(b) {
  const d = b.def, M = (g.players[b.pl] || g.players[MEP]).mods || {}, pc = v => Math.round(v * 100) + '%', out = [];
  if (d.cat === 'strike') {
    if (M.strikeRate) out.push(`${d.unit ? 'trains its bombers' : 'launches'} ${pc(M.strikeRate)} sooner`);
    if (M.strikeDmg) out.push(`+${pc(M.strikeDmg)} damage`);
    if (M.strikeEvade && (d.unit || d.strike.kind === 'icbm')) out.push(d.unit ? `bombers +${pc(M.strikeEvade)} HP` : `missile defense intercepts ${pc(M.strikeEvade)} less often`);
    if (M.strikeVeil && !d.unit) out.push(`drains veils ${pc(M.strikeVeil)} faster`);
  } else if (d.shield) {
    if (M.shield) out.push(`+${pc(M.shield)} strength`);
    if (M.veilRegen) out.push(`recharges ${pc(M.veilRegen)} faster, from ${+(d.shield.delay / (1 + M.veilRegen)).toFixed(1)}s after a hit`);
    if (M.veilGun) out.push(`gunfire wears it ${pc(M.veilGun)} slower`);
  } else if ((d.abm || d.ram) && M.abm) out.push(`+${pc(M.abm)} interception chance`);
  return out.length ? `<p class="mute">Defense school doctrines: ${out.join(' · ')}.</p>` : '';
}
// the veil a unit carries (the Cathedral colossus), for its panel
function unitVeilNote(o) {
  const f = o.shMax ? Math.max(0, o.sh) / o.shMax : 0, sh = o.def.shield;
  return `<p class="mute"><b>Its own veil</b>: ${f > 0 ? `<b class="mono">${nfmt(Math.ceil(o.sh))}</b> of ${nfmt(Math.round(o.shMax))} left` : '<b style="color:#ff8a6a">down</b>'}. It takes shots, bombs, blasts and strikes that come from outside it, and is whole again ${sh.delay}s after the first hit, or after it broke${f < 1 ? ` (in <b class="mono">${Math.max(0, sh.delay - (g.t - o.shT)).toFixed(1)}s</b>)` : ''}, whatever hits it meanwhile. Blades, and enemies within ${sh.radius} of it, hit it directly.</p>`;
}
// the Age 5 HQ's own veil, for its panel: a quarter as wide as a veil you build, the same rules
function hqVeilNote(b) {
  const f = b.shMax ? Math.max(0, b.sh) / b.shMax : 0, sh = b.def.shield;
  return `<p class="mute"><b>Aegis veil</b> over the HQ (radius <b class="mono">${sh.radius}</b>, a quarter of a veil generator's, shown on the map): ${f > 0 ? `<b class="mono">${Math.round(f * 100)}%</b> strength` : '<b style="color:#ff8a6a">down</b>, recharging after ' + sh.delay + 's without hits'}. It stops strikes, bombs and enemy shots fired from outside it; enemies who come in under it fire freely.</p>`;
}
function drawReach2d() {
  for (const q of reachRings()) for (const [r, w] of [[q.r, 2], [q.min, 1]]) if (r) {
    ctx.save(); ctx.globalAlpha = q.ok ? 0.9 : 0.4; ctx.lineWidth = w; ctx.strokeStyle = REACH_COL[q.to]; ctx.beginPath(); ctx.arc(q.x, q.y + OY, r, 0, 7); ctx.stroke();
    if (q.to === 'both') { ctx.setLineDash([14, 14]); ctx.strokeStyle = REACH_COL.air; ctx.stroke(); }
    ctx.restore();
  }
}
function drawCovers2d() {
  for (const c of coverRings()) {
    ctx.save(); ctx.strokeStyle = ctx.fillStyle = COVER_COL[c.kind];
    ctx.globalAlpha = c.hot ? 0.16 : 0.08; ctx.beginPath(); ctx.arc(c.x, c.y + OY, c.r, 0, 7); ctx.fill();
    ctx.globalAlpha = c.hot ? 0.95 : 0.6; ctx.lineWidth = c.hot ? 2 : 1.4; if (c.kind !== 'veil') ctx.setLineDash(c.kind === 'abm' ? [9, 6] : [3, 5]);
    ctx.beginPath(); ctx.arc(c.x, c.y + OY, c.r, 0, 7); ctx.stroke(); ctx.restore();
  }
}

// ---------- 3D view: overlay (bars, text, lines) and picking ----------
function objH(o) { return (o.fly && View3D.height ? View3D.height(o) : S.altOf(o) * 1.4) + (!o.fly && o.kind === 'unit' && View3D.groundAt ? View3D.groundAt(o.x, o.y) : 0); } // units on hills, aircraft where the view draws them
function topH(o) {
  if (o.kind === 'unit') return objH(o) + (o.def.look === 'colossus' ? 52 : o.def.look === 'goliath' ? 28 : o.cls === 'arm' || o.cls === 'veh' ? 22 : o.def.look === 'warden' || o.def.look === 'litany' || o.def.look === 'lance' ? 26 : o.cls === 'cav' ? 30 : 22) * (o.def.scale || 1) + (o.def.look === 'marshal' ? 14 : o.def.look === 'hierarch' ? 10 : 0);
  if (o.hq) return o.age === 5 ? 100 : o.age <= 2 ? 120 : 60; // keep and star fort, bunker or command center, basilica citadel
  const d = o.def || {};
  return d.cat === 'wall' ? 30 : d.fort ? (o.age <= 2 ? 130 : 50) : d.cat === 'mine' ? 6 : o.age <= 2 && d.cat === 'defense' && !d.arty ? 78 : 44;
}
// Where a thing's bars hang (health, activity, level stars, selection marks): over a unit's head; over a building, just above its
// drawn model (View3D.top), never higher than the old fixed height for its kind (the bars of a low building floated well over
// it and, seen from above, under the building behind it).
function barH(o) {
  if (o.kind !== 'building') { const hd = View3D.head ? View3D.head(o) : null; if (hd != null) return hd + 2.2; const g = objH(o); return g + (topH(o) - g) * View3D.barLift(o) + 4; }
  const t = View3D.top ? View3D.top(o) : null, h = topH(o) + 4;
  return t != null ? Math.min(h, t + 7) : h;
}
// A building's level as stars (GEP 2026-12-24: the row of up to ten gold squares was too intrusive): one to three bronze stars, then
// one to three silver, one to three gold, and a single diamond at level 10. They sit centred over the health bar and are never wider
// than it. A finished building of level 1 keeps its one bronze star to itself until it is hurt or selected, so a new base
// stays clean. Each level is drawn once per size and then copied: a late base has hundreds of levelled buildings.
const STAR_COL = [['#f0a868', '#b5662c'], ['#ffffff', '#a9b4c2'], ['#ffec8a', '#f5b400'], ['#e6fbff', '#58c4f0']]; // bronze, silver, gold, diamond: lit top, foot
const starsOf = lv => ({ n: (lv - 1) % 3 + 1, tier: Math.min(3, Math.floor((lv - 1) / 3)) }); // level 10 = the fourth tier's first: the diamond
const starPics = new Map();
function starPic(lv, R) { // R: a star's outer radius in the canvas's own pixels
  const key = lv + ':' + R; let c = starPics.get(key); if (c) return c;
  if (starPics.size > 400) starPics.clear();
  const { n, tier } = starsOf(lv), gem = tier === 3, o = Math.max(1, R * 0.28), step = R * 1.9 + o * 0.5, q = gem ? R * 1.15 : R;
  c = document.createElement('canvas'); c.width = Math.ceil(2 * q + (n - 1) * step + 2 * o + 1); c.height = Math.ceil(2 * q + 2 * o + 1);
  const x = c.getContext('2d'), cy = c.height / 2; x.lineJoin = 'round';
  for (let i = 0; i < n; i++) {
    const cx = c.width / 2 + (i - (n - 1) / 2) * step, at = gem
      ? [[-0.55, -0.72], [0.55, -0.72], [1, -0.2], [0, 0.95], [-1, -0.2]] // a cut stone: flat top, point down
      : Array.from({ length: 10 }, (_, j) => { const a = -Math.PI / 2 + j * Math.PI / 5, r = j % 2 ? 0.5 : 1; return [Math.cos(a) * r, Math.sin(a) * r + 0.06]; });
    x.beginPath(); for (const [u, v] of at) x.lineTo(cx + u * q, cy + v * q); x.closePath();
    x.lineWidth = 2 * o; x.strokeStyle = 'rgba(0,0,0,.72)'; x.stroke();
    const gr = x.createLinearGradient(0, cy - q, 0, cy + q); gr.addColorStop(0, STAR_COL[tier][0]); gr.addColorStop(1, STAR_COL[tier][1]);
    x.fillStyle = gr; x.fill();
    if (gem && q >= 4) { x.beginPath(); x.moveTo(cx - q, cy - 0.2 * q); x.lineTo(cx + q, cy - 0.2 * q); x.moveTo(cx - 0.35 * q, cy - 0.2 * q); x.lineTo(cx, cy + 0.95 * q); x.lineTo(cx + 0.35 * q, cy - 0.2 * q); x.lineWidth = Math.max(0.6, q * 0.09); x.strokeStyle = 'rgba(20,80,120,.55)'; x.stroke(); }
  }
  starPics.set(key, c); return c;
}
const starSpan = lv => { const { n, tier } = starsOf(lv); return `<span class="lvs t${tier}" style="--n:${n}">${(tier === 3 ? '◆' : '★').repeat(n)}</span>`; }; // the same in a panel's text
function drawStars(lv, x, y, r, px) { // centred on x, standing on y; px: canvas pixels to one unit here
  const c = starPic(lv, Math.max(2, Math.round(r * px * 2) / 2)), w = c.width / px, h = c.height / px;
  ctx.drawImage(c, Math.round((x - w / 2) * px) / px, Math.round((y - h) * px) / px, w, h);
}
const starR = k => 1.9 + 2.1 * k; // (k: how near the view is, 0.55 to 1.3)
let marked = new Set(); // the buildings of a group selection, this frame
// ---------- what is written over the battle ----------
// A blow that glances off, a ward, a man who gets up again: a small sign on a dark plate, not a word (three "DEFLECTED" on top of each
// other hid the fight). One of a kind in one spot; the factor of a well countered hit stays a number. News (AGE 3, LEVEL 4, VEIL
// BROKEN) stays in words, in the interface's own letters.
const F_UI = '"Barlow Condensed","Arial Narrow",system-ui,sans-serif';
const SHIELD = 'M12 2.5l7.5 2.700v5.400c0 4.900-3.100 8.5-7.5 10.900-4.400-2.4-7.5-6-7.5-10.900V5.200z';
const SIGNS = { // word: [colour, filled, drawn as a line, dark line on top]
  DEFLECTED: ['#cfd7e0', SHIELD, '', 'M7.5 15.5l9-9'], WARDED: ['#ffe2a0', SHIELD, '', 'M12 7v9M8 11h8'],
  MISS: ['#e8b0a6', '', 'M6 12a6 6 0 1 0 12 0a6 6 0 1 0-12 0M4 20L20 4', ''], EVADED: ['#cfe8b0', '', 'M4.5 18c1-6.5 5-10 12-10M12.5 3.5l5 4.5-5 4.5', ''],
  'RISES AGAIN': ['#bff3ea', 'M12 2.5l7.5 8.5h-4.300v9.5h-6.400V11H4.5z', '', ''], REVIVED: ['#fff1b8', 'M12 2.5l2.300 7.200 7.200 2.300-7.200 2.300L12 21.5l-2.300-7.200L2.5 12l7.200-2.300z', '', ''],
  STUNNED: ['#9cd2ff', 'M14 1.800L4.800 13.600h5.600L9 22.200 19.400 9.700h-6z', '', ''], ROOTED: ['#a8e27f', 'M11.5 21.5C5 17.5 3.700 10.5 5.700 3.5c7.400 1 12.6 5.300 12.6 11-1.5-2.300-3.900-4.700-7.300-6.300 2.700 3.700 3 8.300.5 13.300z', '', ''],
  UNDYING: ['#ffd35c', 'M12.300 1.800c.6 4.300 5.700 6.300 5.700 12A6 6 0 0 1 12 20a6 6 0 0 1-6-6.200c0-2.800 1.5-4.300 2.6-5.700.3 1.700 1.100 2.5 2 2.900-.6-3.200.2-6.200 1.700-9.200z', '', ''], IMPALED: ['#ff9a5c', 'M12 1.5l3.600 13h-2.200v8h-2.800v-8H8.400z', '', '']
};
const signPics = new Map();
function signPic(kind, r, px) { // r: the plate's radius; px: canvas pixels to one unit
  const R = Math.max(5, Math.round(r * px)), id = kind + R; let c = signPics.get(id); if (c) return c;
  c = document.createElement('canvas'); c.width = c.height = R * 2 + 6; const t = c.getContext('2d'), [col, fill, line, over] = SIGNS[kind], m = R + 3;
  t.beginPath(); t.arc(m, m, R, 0, 7); t.fillStyle = 'rgba(10,13,19,.8)'; t.shadowColor = 'rgba(0,0,0,.6)'; t.shadowBlur = 3; t.fill(); t.shadowBlur = 0; t.lineWidth = Math.max(1, R * 0.13); t.strokeStyle = col; t.globalAlpha = 0.62; t.stroke(); t.globalAlpha = 1;
  const z = R * 1.34 / 24; t.translate(m - 12 * z, m - 12 * z); t.scale(z, z); t.lineCap = t.lineJoin = 'round'; t.fillStyle = t.strokeStyle = col;
  if (fill) t.fill(new Path2D(fill)); if (line) { t.lineWidth = 3; t.stroke(new Path2D(line)); } if (over) { t.lineWidth = 2.6; t.strokeStyle = '#141922'; t.stroke(new Path2D(over)); }
  signPics.set(id, c); return c;
}
// The factor of a well countered hit, cast in the interface's gold: lit at its top, darker under its middle, a fine dark edge. Drawn once.
const castPics = new Map();
function castPic(str, size, bs) {
  const px = Math.max(9, Math.round(size * bs)), id = str + px; let c = castPics.get(id); if (c) return c;
  c = document.createElement('canvas'); let t = c.getContext('2d'); const font = `700 ${px}px ${F_UI}`; t.font = font; const w = Math.ceil(t.measureText(str).width) + 8, h = Math.ceil(px * 1.1) + 6; c.width = w; c.height = h;
  t = c.getContext('2d'); t.font = font; t.textAlign = 'center'; t.textBaseline = 'alphabetic'; t.lineJoin = 'round'; const y = h - 4 - px * 0.12;
  t.lineWidth = Math.max(2.5, px * 0.2); t.strokeStyle = 'rgba(14,8,3,.9)'; t.strokeText(str, w / 2, y);
  const q = t.createLinearGradient(0, y - px * 0.74, 0, y); q.addColorStop(0, '#fff1c8'); q.addColorStop(0.42, '#f6cd72'); q.addColorStop(0.56, '#dca045'); q.addColorStop(1, '#f6cb78'); t.fillStyle = q; t.fillText(str, w / 2, y);
  if (castPics.size > 120) castPics.clear(); castPics.set(id, c); return c;
}
const WORDS = { num: 6, sign: 10 }; // so many at once: more would hide the fight
function battleWords(k) {
  const bs = cv.width / CW, r = 4.4 * k + 3, put = [], left = { num: WORDS.num, sign: WORDS.sign }; ctx.textAlign = 'center'; ctx.lineJoin = 'round';
  for (let i = g.texts.length - 1; i >= 0; i--) { // (the newest first: it is the one that is kept)
    const t = g.texts[i]; if (t.own != null && t.own !== ME) continue;
    const num = /^(?:CHARGE )?x(\d[\d.]*)$/.exec(t.str), kind = num ? 'x' : SIGNS[t.str] ? t.str : null, q = 1 - t.life / t.max, end = num ? 0.55 : 0.75; if (kind && q > end) continue; // (gone fast)
    const p = View3D.toScreen(t.x, t.y + 14, 30 * View3D.barLift()); if (p.behind || p.x < -80 || p.y < -40 || p.x > CW + 80) continue;
    const y = p.y - q * 14 - (kind ? 7 : 0);
    if (kind) { if (put.some(o => Math.abs(o.x - p.x) < (o.kind === kind ? 58 : 17) && Math.abs(o.y - y) < (o.kind === kind ? 40 : 15))) continue; if (left[num ? 'num' : 'sign']-- <= 0) continue; put.push({ x: p.x, y, kind }); }
    ctx.globalAlpha = kind ? Math.min(1, (end - q) / 0.2) : Math.min(1, t.life / t.max * 1.5);
    if (kind) {
      const c = num ? castPic('\u00d7' + num[1], 5.6 * k + 4.6, bs) : signPic(kind, r, bs), z = CALM ? 1 : 1 + 0.28 * Math.max(0, 1 - q * 8), w = c.width / bs * z, h = c.height / bs * z;
      ctx.drawImage(c, p.x - w / 2, y - h / 2, w, h); continue;
    }
    ctx.font = `700 ${t.size + 4}px ${F_UI}`; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(8,10,15,.85)'; ctx.strokeText(t.str, p.x, y); ctx.fillStyle = t.color; ctx.fillText(t.str, p.x, y);
  }
  ctx.globalAlpha = 1;
}
// The bars over the battle: a fine line on a dark ground of the same colour, in a dark frame of one pixel. An enemy
// building's is red; a building of mine goes from green to amber to red, because the bar under it, what it works at, is blue.
const BAR_COL = { own: ['#62b0ff', '#0f2338'], foe: ['#ff6b52', '#39120d'], veil: ['#aeeeff', '#17323b'], good: ['#74d160', '#12270e'], mid: ['#f2c23a', '#32260a'], low: ['#ff6b52', '#39120d'], gold: ['#f5c25c', '#2b1e0b'] };
function lifeBar(x, y, w, f, col, bs, h = 2.1) { // x: its middle, y: its top; bs: canvas pixels to one unit
  const W = Math.max(6, Math.round(w * bs)), H = Math.max(2, Math.round(h * bs)), X = Math.round(x * bs - W / 2), Y = Math.round(y * bs), u = 1 / bs;
  ctx.fillStyle = 'rgba(5,8,13,.86)'; ctx.fillRect((X - 1) * u, (Y - 1) * u, (W + 2) * u, (H + 2) * u);
  ctx.fillStyle = col[1]; ctx.fillRect(X * u, Y * u, W * u, H * u);
  if (f > 0) { ctx.fillStyle = col[0]; ctx.fillRect(X * u, Y * u, Math.max(1, Math.round(W * f)) * u, H * u); }
}
// A man's bar is quieter: three pixels in a dark rim, its colour dull enamel, lit on top, so that it never outshines the man under it (critics:
// "bright sticks everywhere"); what he has lost is a dark tint of his side's colour, so that a hurt man is still told at a glance. It comes with a
// real wound, not with a scratch.
const MAN_COL = [['#8abdee', '#4a7bab', 'rgba(12,27,45,.86)'], ['#ec8268', '#a34632', 'rgba(46,14,9,.86)']], MAN_HURT = 0.88;
function manBar(x, y, w, f, col, bs) {
  const W = Math.max(5, Math.round(w * bs)), H = Math.max(2, Math.round(1.9 * bs)), T = Math.ceil(H / 2), X = Math.round(x * bs - W / 2), Y = Math.round(y * bs), u = 1 / bs, F = f > 0 ? Math.max(1, Math.round(W * f)) : 0;
  ctx.fillStyle = 'rgba(4,6,10,.72)'; ctx.fillRect((X - 1) * u, (Y - 1) * u, (W + 2) * u, (H + 2) * u); if (col[2]) { ctx.fillStyle = col[2]; ctx.fillRect(X * u, Y * u, W * u, H * u); } if (!F) return;
  ctx.fillStyle = col[0]; ctx.fillRect(X * u, Y * u, F * u, T * u); ctx.fillStyle = col[1]; ctx.fillRect(X * u, (Y + T) * u, F * u, (H - T) * u);
}
const barShows = o => isHurt(o) || o === sel || marked.has(o) || (o.kind === 'building' && o.level > 1); // its stars, and its health bar if it is hurt
const starH = (o, k) => !o.hq && barShows(o) ? 2 * starR(k) + 3 : 0; // how far a building's stars reach over its bar, for what is written above them
function draw3d() {
  if (View3D.covers) View3D.covers(coverRings()); // the rings missile defense, the Aegis veil and counter-artillery guard, while they matter
  const reach = reachRings(); // how far the defense being placed, or selected, fires
  fitCanvas();
  const bs = cv.width / CW;
  View3D.render(g, { me: ME, mp: MEP, dt: lastDt, fxDt: isPaused() ? 0 : lastFx || (g.winner || g.result ? lastDt : 0), sel, group: several() ? picked() : blHot(), menu, land: g.mode === 'match' ? buildLine() : null, reach, place: place ? { key: place, feet: ghostFeet(), grid: gridCells(), ats: ghostAts() } : null, seeable, reduceMotion: CALM, still: !shaky, paused: isPaused(), frameMs: covered ? 0 : lastRaw * 1000, backdrop: covered,
    aims: aimMarks().concat(pathMarks()), aiming: aiming(), ownStrikes: strikeSel(), soon: soon() });
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); ctx.setTransform(bs, 0, 0, bs, 0, 0);
  const zl = View3D.zoomLevel(), k = Math.max(0.55, Math.min(1.3, zl / 3));
  const bar = (o, wd) => {
    const q = o.kind !== 'building' && View3D.drawn ? View3D.drawn(o) : o, p = View3D.toScreen(q.x, q.y, barH(o)); if (p.behind) return; // (units glide between sim steps)
    const f = Math.max(0, o.hp / o.maxHp), W2 = wd * k, whole = o.kind === 'building' && !isHurt(o); // (a building shows its health bar only once it has taken damage, selected or not: GEP 2026-12-28; whole, it shows its stars alone)
    if (o.kind !== 'building') { manBar(p.x, p.y, W2, f, MAN_COL[o.side !== ME ? 1 : 0], bs); if (o.shMax) manBar(p.x, p.y + 2.8, W2, Math.max(0, Math.min(1, o.sh / o.shMax)), ['#a6dcec', '#5f94a6'], bs); } // (under it the veil he carries)
    else if (!whole) lifeBar(p.x, p.y, W2, f, o.side !== ME ? BAR_COL.foe : f > 0.5 ? BAR_COL.good : f > 0.25 ? BAR_COL.mid : BAR_COL.low, bs);
    if (o.kind === 'building' && !o.hq) drawStars(o.level || 1, p.x, p.y - 1.5, starR(k) * (JU('starAt', o) || 1), bs);
  };
  if (!covered) reachLabels(reach, k);
  const grp = several() ? picked() : []; marked = new Set(grp.length > 1 ? grp : []);
  for (const o of g.buildings) if (o.alive && seeable(o) && o.cons == null && barShows(o)) bar(o, o.hq ? 70 : 36);
  for (const o of marked) selMark(o, k);
  if (!marked.size) for (const o of blHot() || []) if (!NEED.since.has(o.id)) selMark(o, k); // (the row of my list under the pointer: which ones these are)
  // construction progress: an amber bar with the percentage over each building that is still going up
  ctx.font = `700 ${Math.round(8 * k + 4)}px ${F_UI}`; ctx.textAlign = 'center';
  for (const o of g.buildings) if (o.alive && o.cons != null && seeable(o)) {
    const p = View3D.toScreen(o.x, o.y, 30); if (p.behind) continue;
    lifeBar(p.x, p.y, 44 * k, o.cons, BAR_COL.gold, bs, 2.6);
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.75)'; const t = Math.floor(o.cons * 100) + '%'; ctx.strokeText(t, p.x, p.y - 4); ctx.fillStyle = '#ffe9a8'; ctx.fillText(t, p.x, p.y - 4);
  }
  actBars(k); // what each of your buildings works towards, under its health bar (GEP 2026-12-21)
  for (const o of g.units) if (o.alive && seeable(o) && (o.hp < o.maxHp * MAN_HURT || o.sh < o.shMax * MAN_HURT || o === sel)) bar(o, o.def.size ? 40 : o.cls === 'arm' || o.cls === 'veh' ? 23 : o.cls === 'cav' ? 15 : 11.5);
  kitMarks(k); // loadout diamonds beside the health bars
  if (!covered) needMarks(k); // "!" over my buildings that have something for me
  if (lines || sel) for (const u of g.units.concat(g.buildings)) {
    if (!u.alive || !u.ws || (!lines && u !== sel) || !seeable(u)) continue;
    u.ws.forEach((st, i) => {
      const t = st.target; if (!t || !t.alive || !seeable(t)) return;
      const a = View3D.toScreen(u.x, u.y, objH(u) + 10), b = View3D.toScreen(t.x, t.y, objH(t) + 10);
      ctx.strokeStyle = u === sel ? (i ? '#ffe9a8' : '#ffd35c') : (u.side ? 'rgba(255,120,100,.45)' : 'rgba(130,180,255,.45)');
      ctx.lineWidth = u === sel ? 2 : 1; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    });
  }
  ctx.textAlign = 'center';
  battleWords(k);
  ctx.globalAlpha = 1;
  if (!covered) JU('draw', ctx, k); // what was paid, earned and sold, where it happened
  if (g.fog && g.reveal[ME].all > 0) { ctx.fillStyle = '#9cd2ff'; ctx.font = '15px "Share Tech Mono",monospace'; ctx.textAlign = 'center'; ctx.fillText(`SATELLITE VISION ${Math.ceil(g.reveal[ME].all)}s`, CW / 2, 92); }
  if (aiming() && aim.x != null) { // label over the reticle: what fires and its radius
    const b = aim.b, a = S.aimOf(b), gh = View3D.groundAt ? View3D.groundAt(aim.x, aim.y) : 0, p = View3D.toScreen(aim.x, aim.y - a.r, 2 + gh), q = View3D.toScreen(aim.x, aim.y, 2 + gh);
    if (!p.behind) aimLabel(b, a, p.x, Math.min(p.y, q.y - 30) - 10);
  }
  if (aim && aim.path) { // a path being dragged for several strikes
    const gy = (x, y) => 2 + (View3D.groundAt ? View3D.groundAt(x, y) : 0);
    drawPath((x, y) => View3D.toScreen(x, y, gy(x, y)));
    const plan = pathPlan(), h = plan && plan.at[plan.at.length - 1], a = S.aimOf(aim.b); // the label sits over the last ring, like over the reticle
    const p = h && View3D.toScreen(h.x, h.y - a.r, gy(h.x, h.y)), q = h && View3D.toScreen(h.x, h.y, gy(h.x, h.y));
    if (p && !p.behind) aimLabel(aim.b, a, p.x, Math.min(p.y, q.y - 30) - 10, plan.gap);
  }
}
// Activity bars (GEP 2026-12-21: "small timer bars, not intrusive, but easy to see, for the buildings activity"): a thin bar
// under the health bar's place over each of your side's buildings shows how far it is towards its next deed, and empties when it
// comes: a unit building's next squad (blue; it waits full and grey while the army cap or its few-at-a-time limit holds it), a
// strike's next launch or a bomber wing's next sortie (orange), a satellite pass, spy report or scout (violet), missile
// defense's or counter-artillery's reload (teal; while it still has shots, how many are left), an Aegis veil's or ward dome's strength (pale blue, only while below full), and the HQ's Age research
// (gold) or, without one, the hero it trains (blue). A level or Age refit under way gets a gold work bar above, with what it becomes and the seconds left.
const ACT_COL = { unit: '#5fb4ff', strike: '#ff8a3d', intel: '#b99cff', abm: '#3fe0c0', veil: '#aeeeff', age: '#ffd35c', hold: '#8d949c' };
function actOf(o) {
  const d = o.def, P = g.players[o.pl];
  if (!d || !P) return null;
  if (o.hq) {
    if (P.research > 0 && S.AGE_TIME[P.age]) return { f: 1 - P.research / S.AGE_TIME[P.age], c: ACT_COL.age };
    const tr = P.train && Object.values(P.train).filter(Boolean).sort((a, b) => a.left - b.left)[0]; // a commander or champion training (the HQ's unit shop)
    if (tr) return { f: 1 - tr.left / tr.T, c: ACT_COL.unit };
    return d.shield && o.shMax && o.sh < o.shMax ? { f: Math.max(0, o.sh) / o.shMax, c: ACT_COL.veil } : null;
  }
  if (d.fishing) return o.boat === 0 ? { f: Math.max(0, Math.min(1, o.prog || 0)), c: ACT_COL.unit } : null; // its lost boat being replaced
  if (d.unit) { // spawners, bomber wings, scouts, sea yards, healers' and banner bearers' halls
    const f = Math.max(0, Math.min(1, o.prog || 0)), c = d.cat === 'strike' ? ACT_COL.strike : d.cat === 'intel' ? ACT_COL.intel : ACT_COL.unit;
    return f >= 1 ? { f: 1, c: ACT_COL.hold, hold: true } : { f, c };
  }
  if (d.strike) return { f: Math.min(1, o.timer / S.strikeCycle(o)), c: ACT_COL.strike };
  if (d.sat || d.spy) return { f: Math.min(1, o.timer / (d.sat ? 30 : S.spyPeriod(o))), c: ACT_COL.intel };
  if (d.abm) { const r = S.abmStats(o).reload; return o.abmCd > 0 ? { f: 1 - o.abmCd / r, c: ACT_COL.abm } : null; } // reloading after a shot
  if (d.ram) { const q = S.ramStats(o), n = o.ramN || 0; return n >= q.shots ? null : { f: n && !d.ram.each ? n / q.shots : Math.max(0, n + 1 - (o.ramT || 0) / q.reload) / (d.ram.each ? q.shots : 1), c: ACT_COL.abm }; }
  if ((d.shield || d.ward) && o.shMax && o.sh < o.shMax - 0.5) return { f: Math.max(0, o.sh) / o.shMax, c: ACT_COL.veil }; // recharging
  return null;
}
// Why a building's finished unit waits (GEP 2026-12-28: "there is enough manpower and army slots, those 2 buildings are not spawning
// units"): its own few are all alive, or the army is at its cap. '' when it does not wait. Counted a few times a second, not every frame.
const HOLD = { g: null, t: -1e9, by: new Map() };
function holdOf(o) {
  const d = o.def; if (!d.unit || d.fishing || o.cons != null || !(o.prog >= 1)) return '';
  const now = performance.now(); if (HOLD.g !== g || now - HOLD.t > 250) { HOLD.g = g; HOLD.t = now; HOLD.by.clear(); }
  let t = HOLD.by.get(o.id);
  if (t == null) {
    const n = d.keep ? S.keptOf(g, o) : 0, seat = o.by || 0;
    t = d.keep && n >= S.keepMax(g, o) ? `${n}/${S.keepMax(g, o)} alive` : S.armyOf(g, o.pl, seat) >= S.unitCap(g, o.pl, seat) ? 'Army full' : '';
    HOLD.by.set(o.id, t);
  }
  return t;
}
// the same in the building's panel; one that keeps only a few alive always tells how many there are
function holdNote(b) {
  const d = b.def; if (!d.unit || d.fishing) return '';
  const why = holdOf(b), U = S.UNITS[d.unit].name.toLowerCase();
  if (why === 'Army full') return `<div class="brk hold"><b>Army full.</b> Its next ${esc(U)} is ready and comes out once your army is below ${S.unitCap(g, b.pl, b.by || 0)} units.</div>`;
  if (!d.keep) return '';
  const n = S.keptOf(g, b), max = S.keepMax(g, b);
  return `<div class="brk hold"><b>${n}/${max} alive.</b> ${n >= max ? `That is all this building keeps in the field. The next ${esc(U)} comes when one is lost.` : `It trains until ${max} ${max > 1 ? 'are' : 'is'} in the field.`}</div>`;
}
function actBars(k) {
  const bs = cv.width / CW; ctx.font = `800 ${Math.round(8 * k + 5)}px ${F_UI}`; ctx.textAlign = 'center';
  for (const o of g.buildings) {
    if (!o.alive || o.cons != null || !seeable(o)) continue;
    const own = o.side === ME, a = own ? actOf(o) : null;
    if (!a && !o.up) continue;
    const p = View3D.toScreen(o.x, o.y, barH(o)); if (p.behind) continue;
    const W2 = (o.hq ? 70 : 36) * k;
    if (a) { // under the health bar's place (the bar shows when hurt)
      const f = Math.max(0, Math.min(1, a.f)); lifeBar(p.x, p.y + 6.3, W2, f, [a.c, '#0d1521'], bs, 2.4);
      if (!a.hold && f > 0.02) { ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.fillRect(p.x - W2 / 2 + W2 * f - 1, p.y + 6.3, 1, 2.4); } // a bright tip: it moves
      const why = a.hold ? holdOf(o) : ''; // full and grey: why it waits, under the bar
      if (why) { const y = p.y + 11 + 8 * k + 5; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.strokeText(why, p.x, y); ctx.lineJoin = 'miter'; ctx.fillStyle = '#d5dbe2'; ctx.fillText(why, p.x, y); }
    }
    if (o.up) { // a level or an Age refit under way, above the level's stars: everyone who can see the building sees the work, as with construction
      const u = o.up, f = Math.max(0, Math.min(1, u.p)), y = p.y - 7 - starH(o, k), age = u.k === 'age', W3 = 40 * k;
      lifeBar(p.x, y, W3, f, age ? ['#ffb04a', '#2e1b07'] : BAR_COL.gold, bs, 2.4);
      if (own) { const t = `${age ? '▲ AGE ' + S.BUILDINGS[u.to].age : '▲ LV ' + (o.level + 1)} · ${Math.ceil(S.upLeft(g, o))}s`; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.strokeText(t, p.x, y - 4); ctx.lineJoin = 'miter'; ctx.fillStyle = age ? '#ffc77a' : '#ffe9a8'; ctx.fillText(t, p.x, y - 4); needTag(o, t, p.x, y - 4); } // (round joins: no spike over the A)
    }
  }
}
// A small "!" over each of my buildings with something to choose or buy that I can pay for now (GEP 2026-12-24: "a small ! over it
// to draw the attention"): Guide.needs says which (the HQ and support buildings), and the guide lists the same ones. It stands
// centred over the health bar and rank, or at the end of the work label where there is one (over it, it would reach
// into the building behind). It hops once when it comes up and is still from then on. A click on it opens the building.
const NEED = { g: null, t: -1e9, list: [], since: new Map(), tag: new Map(), at: [] }; // tag: where this frame's work labels end
const needTag = (o, t, x, y) => { if (NEED.since.has(o.id)) NEED.tag.set(o.id, { x: x + ctx.measureText(t).width / 2, y }); }; // (its font is set)
function needList() { // worked out a few times a second, not every frame
  const now = performance.now();
  if (NEED.g !== g) { NEED.g = g; NEED.t = -1e9; NEED.list = []; NEED.since.clear(); }
  if (now - NEED.t < 300) return NEED.list;
  NEED.t = now; NEED.list = window.Guide && started && !g.winner && !g.result ? Guide.needs(S, g, MEP) : [];
  for (const id of NEED.since.keys()) if (!NEED.list.some(n => n.id === id)) NEED.since.delete(id);
  for (const n of NEED.list) if (!NEED.since.has(n.id)) NEED.since.set(n.id, now);
  return NEED.list;
}
function needMarks(k) {
  NEED.at.length = 0;
  const now = performance.now();
  for (const n of needList()) {
    const o = g.buildings.find(b => b.id === n.id); if (!o || !o.alive || marked.has(o)) continue; // (one of a group selection has a chevron there)
    const p = View3D.toScreen(o.x, o.y, barH(o)); if (p.behind) continue;
    const tag = NEED.tag.get(n.id), H = 9 + 5 * k, w = H * 0.17, x = tag ? tag.x + w + 4 : p.x;
    const t = now - NEED.since.get(n.id), hop = CALM || t > 1100 ? 0 : Math.abs(Math.sin(t / 1100 * Math.PI * 2)) * 7 * (1 - t / 1100);
    const y = (tag ? tag.y + 1 : p.y - 4 - starH(o, k)) - hop; // its foot
    ctx.beginPath(); ctx.moveTo(x - w, y - H); ctx.lineTo(x + w, y - H); ctx.lineTo(x + w * 0.55, y - H * 0.36); ctx.lineTo(x - w * 0.55, y - H * 0.36); ctx.closePath();
    ctx.moveTo(x + w * 0.85, y - H * 0.13); ctx.arc(x, y - H * 0.13, w * 0.85, 0, 7);
    ctx.lineJoin = 'round'; ctx.lineWidth = 3.4; ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.stroke(); ctx.lineJoin = 'miter';
    ctx.fillStyle = '#ffe14a'; ctx.fill();
    NEED.at.push({ id: n.id, x, y: y - H / 2, r: H / 2 + 4 });
  }
  NEED.tag.clear();
}
function needAt(x, y) { const m = V3 && NEED.at.find(m => Math.hypot(m.x - x, m.y - y) < m.r); return (m && g.buildings.find(b => b.id === m.id && b.alive)) || null; } // the building whose "!" is under the pointer
// Several buildings selected: each one gets a gold chevron above it, and its health bar, if it is hurt, a gold frame, drawn over the 3D view. Marks on
// the ground (the ring, or brackets round the tile) hide behind tall buildings or land on the one in front; every building's top
// shows, so it is plain which buildings a group sell would take.
function selMark(o, k) {
  if (!seeable(o)) return;
  const p = View3D.toScreen(o.x, o.y, barH(o)); if (p.behind) return;
  const W2 = 36 * k, c = 4 + 3 * k, y = p.y - 4 - starH(o, k); // above its level's stars
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  for (const [col, w] of [['rgba(0,0,0,.7)', 4], ['#ffd35c', 1.8]]) {
    ctx.strokeStyle = col; ctx.lineWidth = w;
    if (isHurt(o)) ctx.strokeRect(p.x - W2 / 2 - 2.5, p.y - 2.5, W2 + 5, 8); // (a whole building has no bar to frame)
    ctx.beginPath(); ctx.moveTo(p.x - c, y - c - 2); ctx.lineTo(p.x, y - 2); ctx.lineTo(p.x + c, y - c - 2); ctx.stroke();
  }
  ctx.lineJoin = 'miter'; ctx.lineCap = 'butt';
}
function aimLabel(b, a, x, y, gap) { // gap: marks spread along a path, this far apart
  const t1 = `${AIM_NAME[kindOf(b)]}${aim.group && aim.group.length > 1 ? ' ×' + aim.group.length : ''} · radius ${Math.round(a.r)}${gap ? ' · ' + Math.round(gap) + ' apart' : ''}`.toUpperCase();
  ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.8)';
  ctx.font = '13px "Share Tech Mono",monospace'; ctx.strokeText(t1, x, y); ctx.fillStyle = AIM_COL[kindOf(b)]; ctx.fillText(t1, x, y);
}
// ---------- my building land (GEP 2026-12-21: no build tiles) ----------
// "Completely remove the tiles, players are allowed to place and build anywhere on their building land (basically draw a line
// to where the side facing the enemy is and players can build up to there)". My land runs from my end of the map out to the
// build line (S.BUILD_X), across my base's rows (S.landBand); a building goes wherever its footprint fits (S.spotErr). In
// front of the line lies the wall ground, two more columns out to S.FRONT_X where only walls and line works stand (GEP 2026-12-23). The
// ghost under the pointer locks on to the lock grid (GEP 2026-12-21: "make the buildings lock with each other"): the nearest
// spot of the grid where it fits, or flush against a building near (S.lockSpot), so buildings stand side by side without
// wasted ground; held Alt places it off the grid (the nearest spot that fits, S.nearSpot). A wall or line work snaps on to the
// end of a line of them first, so a line closes without a crack. While a building is being placed the view shows its own
// model on the ghost's spot and the grid's free cells (gridCells); the grid goes when nothing is being placed. The view draws
// the build line on the ground.
// Building first, then the spot (GEP 2026-12-23: "the player can no longer select a building tile and then build, the only way
// to build is to first select the building from the interface or keybinds and then select the location"): with nothing being
// placed, a click on empty land only clears the selection.
// The point under the pointer (a toWorld result) on my land: over water the ground pick finds the sea bed, far beyond the water's
// face, so there the point on a plane at the quays' deck height (QUAY_H) counts.
const QUAY_H = 2;
function landPick(pg, ps) { return ps && g && S.groundOf(g, ps.x, ps.y) === 1 ? ps : pg; }
const groundAt = q => !q ? null : V3 ? landPick(View3D.pick(q.sx, q.sy), View3D.pick(q.sx, q.sy, QUAY_H)) : { x: q.x, y: q.y };
const shoreY = () => (g && S.shoreY ? S.shoreY(g, MEP) : null); // where my quays beside the base stand (null: no sea)
const inland = p => ME ? S.W - p.x : p.x; // how far a point lies from my end of the map
const onWallGround = p => !!p && inland(p) > S.BUILD_X && inland(p) <= S.FRONT_X;
function buildLine() { const [y0, y1] = S.landBand(g.players[MEP]); return { x: ME ? S.W - S.BUILD_X : S.BUILD_X, fx: ME ? S.W - S.FRONT_X : S.FRONT_X, y0: Math.max(0, y0), y1: Math.min(S.H, y1), side: ME }; }
function onMyLand(p) { if (!p || !g || g.mode !== 'match') return false; const [y0, y1] = S.landBand(g.players[MEP]); return inland(p) <= S.FRONT_X && p.y >= y0 && p.y <= y1; }
const lineKey = k => !!(k && S.BUILDINGS[k] && S.BUILDINGS[k].cat === 'wall'); // walls and line works: laid in lines
function placeAt(k, p, free) { // where a click at p would put this building: { x, y, ok, err } (free: off the grid)
  const d = S.BUILDINGS[k];
  if (!p || !d) return null;
  if (lineKey(k)) for (const b of g.buildings) { // on to either end of a line of my walls or works
    if (!b.alive || !mine(b) || b.def.cat !== 'wall' || Math.abs(b.x - p.x) > 14) continue;
    const dy = p.y - b.y;
    if (Math.abs(Math.abs(dy) - 2 * S.WALL_HY) > 16) continue;
    const q = { x: b.x, y: b.y + (dy > 0 ? 1 : -1) * 2 * S.WALL_HY };
    if (!S.spotErr(g, MEP, d, q.x, q.y)) return { x: q.x, y: q.y, ok: true };
  }
  if (!free && S.lockSpot) {
    const shut = !lineKey(k) && !d.sea && onWallGround(p) && inland(p) > S.BUILD_X + S.CELL_W / 2; // well into the wall ground: no jump back over the build line
    const q = shut ? null : S.lockSpot(g, MEP, d, p.x, p.y);
    if (q) return { x: q.x, y: q.y, ok: true };
    const c = S.snapLock(g, g.players[MEP], d, p.x, p.y); // the grid's spot under the pointer, and why it will not do
    if (d.sea) { if (S.quayFace(g, p.x, p.y)) c.x = Math.round(p.x); else c.y = Math.round(p.y); } // (a quay's spot sits on the shore: off it, the pointer's own)
    return { x: c.x, y: c.y, ok: false, err: shut ? 'Only walls stand here' : S.spotErr(g, MEP, d, c.x, c.y) || 'No room here' };
  }
  const q = S.nearSpot(g, MEP, d, p.x, p.y, d.sea ? 40 : 16);
  if (q) return { x: q.x, y: q.y, ok: true };
  const x = Math.round(p.x), y = Math.round(p.y);
  return { x, y, ok: false, err: S.spotErr(g, MEP, d, x, y) };
}
// The free cells of my land while a building is being placed (the view draws them): kept a second, or until a building comes or goes
let gridMemo = null;
function gridCells() {
  if (!place || !g || g.mode !== 'match' || !S.lockCells) return null;
  const d = S.BUILDINGS[place], n = g.buildings.reduce((a, b) => a + (b.alive ? 1 : 0), 0), key = place + ':' + MEP + ':' + g.buildings.length + ':' + n, now = performance.now();
  if (gridMemo && gridMemo.key === key && now - gridMemo.t < 1000) return gridMemo.cells;
  const cells = S.lockCells(g, MEP, d.sea ? place : null).map(p => { if (!d.sea) return p; const R = S.footRect(g, d, p.x, p.y); return { x: (R.x0 + R.x1) / 2, cy: (R.y0 + R.y1) / 2, w: (R.x1 - R.x0) / 2, d: (R.y1 - R.y0) / 2 }; });
  gridMemo = { key, t: now, cells };
  return cells;
}
// the models to show while placing: the ghost's spot, or each segment of a row of walls being dragged out
function ghostAts() { if (!place) return null; const list = drag && drag.row ? drag.row.pts : ghost ? [ghost] : []; return list.map(p => ({ x: p.x, y: p.y, ok: !!p.ok })); }
// A row of walls dragged out from a: segments one wall long, straight across the lane (that is how a wall stands), up to 14.
function wallRow(k, a, p) {
  const d = S.BUILDINGS[k], step = 2 * S.WALL_HY, n = Math.min(13, Math.round(Math.abs(p.y - a.y) / step)), dir = p.y < a.y ? -1 : 1, out = [];
  for (let i = 0; i <= n; i++) { const y = a.y + dir * i * step; out.push({ x: a.x, y, ok: !S.spotErr(g, MEP, d, a.x, y) }); }
  return out;
}
// the footprints to show on the ground: what is being placed (a dragged row of walls: each segment)
function ghostFeet() {
  if (!place || !g || g.mode !== 'match') return [];
  const d = S.BUILDINGS[place], list = drag && drag.row ? drag.row.pts : ghost ? [ghost] : [];
  return list.map(p => Object.assign(S.footRect(g, d, p.x, p.y), { ok: p.ok }));
}
// ---------- reach: how far a defense fires ----------
// GEP 2026-12-23: "when building a defense building, its attack range is also shown, anti air circles are blueish". While a
// defense is being placed, circles round the spot under the pointer show what each of its weapons can hit from there (its
// player's doctrines counted in): gold for ground targets, blue for aircraft, gold and blue by turns for a weapon that fires at
// both, green for ships and violet for submarines (sea defenses); artillery has a small inner circle too, inside which it cannot fire. A building already standing shows the same when
// it is selected, its levels counted in. The line runs where the edge of a target comes into reach: a building's reach
// is measured from its walls.
const REACH_COL = { ground: '#ffc94f', air: '#5fb4ff', both: '#ffc94f', sea: '#3fe0b8', sub: '#b99bff' };
const REACH_TXT = { ground: ['Range', '#ffe09a'], air: ['Anti-air', '#a8d6ff'], both: ['Ground and air', '#ffe09a'], sea: ['Ships', '#a4f5df'], sub: ['Submarines', '#dccdff'] };
const reachKinds = w => w.airOnly ? ['air'] : w.air ? ['both'] : w.seaOnly ? [w.sea && 'sea', w.asw && 'sub'].filter(Boolean) : ['ground']; // what a weapon of a defense can hit
function reachOf(d, weapons, k, body) { // the furthest weapon of each kind: [{ to, r, min, range }]
  const out = [];
  for (const w of weapons || []) {
    if (w.melee || !w.range) continue;
    const range = w.range * k;
    for (const to of reachKinds(w)) {
      const q = out.find(x => x.to === to);
      if (!q) out.push({ to, range, r: range + body, min: w.minRange || 0 }); else if (range > q.range) Object.assign(q, { range, r: range + body, min: w.minRange || 0 });
    }
  }
  return out;
}
function reachRings() {
  if (!g) return [];
  const at = (list, o, ok) => list.map(q => Object.assign(q, { x: o.x, y: o.y, ok }));
  const d = place && S.BUILDINGS[place];
  if (d) return ghost && d.cat === 'defense' && d.weapons ? at(reachOf(d, d.weapons, S.defRangeK(g.players[MEP], d, 1), S.BLD_R[S.cellsOf(d)]), ghost, !!ghost.ok) : [];
  if (aim || !sel || !sel.alive || sel.kind !== 'building' || !seeable(sel)) return [];
  return at(reachOf(sel.def, sel.weapons, sel.rangeMult || 1, sel.r), sel, true);
}
// what the circles say, written on each where it shows best: ahead of the building, else the nearest part of it in view
function reachLabels(list, k) {
  ctx.font = `700 ${Math.max(14, Math.round(11 * k + 4))}px ${F_UI}`; ctx.textAlign = 'center'; ctx.lineJoin = 'round';
  list.forEach((q, n) => {
    for (let i = 0; i < 24; i++) {
      const a = (ME ? Math.PI : 0) + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI / 12 + (n ? 0.2 : -0.2), x = q.x + Math.cos(a) * q.r, y = q.y + Math.sin(a) * q.r;
      if (x < 0 || x > S.W || y < 0 || y > S.H) continue;
      const p = View3D.toScreen(x, y, View3D.groundAt ? Math.max(0, View3D.groundAt(x, y)) : 0); if (p.behind || p.x < 60 || p.x > CW - 60 || p.y < 100 || p.y > CH - 120 || (p.x > CW - 250 && p.y < 260)) continue; // (not under the panels)
      const [name, col] = REACH_TXT[q.to], t = `${name} ${Math.round(q.range)}`;
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.strokeText(t, p.x, p.y - 5); ctx.fillStyle = col; ctx.fillText(t, p.x, p.y - 5);
      return;
    }
  });
}
// Over my own base mobile units never take the cursor (GEP 2026-12-18): a column marching out of its spawner, a healer or an enemy
// raider walking past is not picked, so a click reaches the building or the ground under it. The base runs from my end of the
// map out a little past the wall ground, and on a coast along my shore. Elsewhere, and in the sandbox, units are picked first.
const baseReach = () => S.FRONT_X + 16; // (by the map)
function overMyBase(p, ps) { // ps: the same click on a plane at the quays' deck height (over water the ground pick finds the sea bed, far beyond)
  if (!p || !g || g.mode !== 'match') return false;
  if (inland(p) < baseReach() && (S.H <= S.LANE_H || Math.abs(p.y - S.homeMid(g, { pl: MEP })) < S.LANE_H / 2)) return true; // island: my own base's band only
  const q = ps || p, sy = shoreY(); return sy != null && inland(q) < baseReach() && shoreBand(q, sy, S.homeMid(g, { pl: MEP }));
}
// A shore building's quay, its pier and the ship moored at the pier's end (naval.js: the quay from 16 behind the building to 30
// out over the water, the moored ship out to about 85) all answer a click (GEP 2026-12-20: sea buildings were hard to click), and
// over my own shore, as over the rest of my base, my ships coming out of their yards never take the cursor.
const DECK_H = 2;
function shoreBand(p, y, mid) { if (!p || !g || !g.map || !g.map.sea) return false; const t = (p.y - y) * (y > mid ? 1 : -1); return t > -20 && t < 90; }
function seaHit(o, p) { // (on the shore behind a base the same, a quarter turned)
  if (!o.def || !o.def.sea || !p) return false;
  if (S.quayFace(g, o.x, o.y)) { const t = (p.x - o.x) * (o.x < S.W / 2 ? -1 : 1); return Math.abs(p.y - o.y) < 25 && t > -20 && t < 90; }
  return Math.abs(p.x - o.x) < 25 && shoreBand(p, o.y, S.homeMid(g, o));
}
function tap3d(e) {
  const q = toWorld(e), sx = q.sx, sy = q.sy;
  if (aim) { const p = View3D.pick(sx, sy); if (p) commitAim(p); return; }
  const pg = View3D.pick(sx, sy), ps = View3D.pick(sx, sy, DECK_H);
  if (place) { const p = landPick(pg, ps); if (p) tapLand(p, e); return; }
  const nb = !e.shiftKey && needAt(sx, sy); if (nb) { openBuilding(nb, q.px, q.py); return; } // its "!" counts as the building
  const k = Math.max(0.6, Math.min(1.6, View3D.zoomLevel() / 3));
  let best = null, bd = 20 * k + 6;
  if (!overMyBase(pg, ps)) for (const o of g.units) {
    if (!o.alive || !seeable(o)) continue;
    const p = View3D.toScreen(o.x, o.y, objH(o) + 9); let d = Math.hypot(p.x - sx, p.y - sy);
    if ((o.def.scale || 1) >= 1.4) { // a champion towers over its feet: a tap anywhere on its body counts (distance to the line from its feet up to its top)
      const q = View3D.toScreen(o.x, o.y, objH(o) + (topH(o) - objH(o)) * 0.85), vx = q.x - p.x, vy = q.y - p.y, f = Math.max(0, Math.min(1, ((sx - p.x) * vx + (sy - p.y) * vy) / (vx * vx + vy * vy || 1)));
      d = Math.hypot(p.x + vx * f - sx, p.y + vy * f - sy);
      if (o.def.size) { const e = View3D.toScreen(o.x + o.r * 0.6, o.y, objH(o) + 9), n = View3D.toScreen(o.x, o.y + o.r * 0.6, objH(o) + 9); d = Math.max(0, d - Math.max(Math.hypot(e.x - p.x, e.y - p.y), Math.hypot(n.x - p.x, n.y - p.y))); } // (as wide as he is)
    }
    if (d < bd) { bd = d; best = o; }
  }
  if (!best) { bd = 1e9; for (const o of g.buildings) { if (!o.alive || !seeable(o) || (o.def && o.def.cat === 'mine')) continue; const p = View3D.toScreen(o.x, o.y, Math.min(30, topH(o) * 0.4)); const d = seaHit(o, ps) ? 0 : Math.hypot(p.x - sx, p.y - sy), lim = (o.hq ? 46 : o.def && o.def.cat === 'wall' ? 12 : 22) * k * 1.4; if (d < lim && d < bd) { bd = d; best = o; } } }
  if (best && best.kind === 'building' && mine(best) && g.mode === 'match') { if (e.shiftKey && !best.hq) shiftBuilding(best); else openBuilding(best, q.px, q.py); return; }
  if (best) { sel = best; closeMenu(); renderInfo(); return; }
  if (!(e.shiftKey && several())) { sel = null; closeMenu(); renderInfo(); } // a Shift-click that misses keeps the selection
}

// ---------- HUD (top bar, perk picker) ----------
const pct = (a, b) => Math.max(0, Math.min(100, a / b * 100));
// Where a player's base lies among those of its side ('' with one a side). North is up on the player's own screen and minimap: the red
// side sees the map turned round.
const PLACES = [[''], ['north', 'south'], ['north', 'middle', 'south']];
const placeOf = Q => { const l = PLACES[S.BASES - 1] || PLACES[0]; return l[ME ? l.length - 1 - Q.base : Q.base] || ''; };
const inOrder = l => ME ? l.slice().reverse() : l; // a side's players from north to south
function hudSide(side, enemy) {
  const P = g.players[side], hq = g.buildings.find(b => b.hq && (b.pl != null ? b.pl : b.side) === side); // (side: my player, or the enemy side)
  if (g.mode !== 'match') return side ? `<i class="ic ic-foe"></i><span class="k">Red</span><b class="mono">${g.units.filter(u => u.alive && u.side === 1).length} units</b>`
    : `<span class="agechip"><span class="ag"><b>Sandbox</b></span></span><div class="stat army"><i class="ic ic-army"></i><span class="k">Blue</span><b>${g.units.filter(u => u.alive && u.side === 0).length} <small>units</small></b></div>${scenario ? `<div class="stat"><i class="ic ic-kills"></i><span class="k">Scenario</span><b>${esc(scenario.n)}</b></div>` : ''}`;
  if (enemy) { // one entry per enemy base (two on the island map, three in the valleys)
    const foes = g.players.length > 2 ? inOrder(S.teamOf(g, side)) : [P], many = foes.length > 2, icon = '<i class="ic ic-foe"></i>'; // (three: the word Enemy once, or the row is too long)
    return (many ? `${icon}<span class="k">Enemy</span>` : '') + foes.map(Q => {
      const hq = g.buildings.find(b => b.hq && (b.pl != null ? b.pl : b.side) === Q.id), at = placeOf(Q);
      const name = many ? `<span class="k at">${at}</span>` : `${icon}<span class="k">Enemy${at && ' ' + at}</span>`;
      if (at && (!hq || !hq.alive)) return name + `<span class="q">${many ? 'fallen' : 'base fallen'}</span>`;
      const known = hq && (S.visible(g, ME, hq) || g.seen[ME].has(hq.id));
      const m = hq && g.seen[ME].get(hq.id);
      const f = hq && S.visible(g, ME, hq) ? hq.hp / hq.maxHp : m ? m.hp / m.maxHp : null;
      return `${name}${known ? `<b class="mono">Age ${m ? m.age : hq.age}</b>` : `<span class="q">${many ? 'not scouted' : 'Base not scouted'}</span>`}${f != null ? `<span class="bar" title="Enemy HQ, last seen"><i style="width:${pct(f, 1)}%"></i></span>` : ''}`;
    }).join('<span class="sep"></span>');
  }
  const pow = P.age <= 2 ? 'Manpower' : 'Energy', RN = S.RACES && S.RACES[P.race], up = hq && hq.alive, hp = up ? Math.ceil(hq.hp / hq.maxHp * 100) : 0;
  // the Age: its medallion's ring fills with the research, or with the Material saved for it
  const ac = P.age < S.MAX_AGE ? S.ageUpCost(g, MEP) : null, T = S.AGE_TIME[P.age] || 1, way = P.research ? 1 - P.research / T : ac ? Math.min(1, myMat() / ac) : 1, go = !P.research && ac != null && way >= 1;
  const next = P.research ? `Age ${P.age + 1} in ${Math.ceil(P.research)} s` : ac == null ? 'The last Age' : go ? `Age ${P.age + 1} is ready` : `Age ${P.age + 1}: ${Math.floor(way * 100)}%`;
  const n = S.armyOf(g, MEP, MYK), cap = S.unitCap(g, MEP, MYK);
  return `<span class="agechip" title="${esc((RN ? RN.name + ': ' : '') + S.AGES[P.age])}. ${P.research ? 'The ring shows the research of the next Age' : ac == null ? 'Your last Age' : `The ring fills as you save the ${nfmt(ac)} Material for Age ${P.age + 1}; your HQ starts it`}"><i class="medal${go ? ' go' : ''}" style="--p:${Math.floor(way * 100)}"><b>${ROMAN[P.age]}</b></i><span class="ag"><b>${esc(eraOf(P.age, P))}</b><small${go ? ' class="go"' : ''}>${next}</small></span></span>
    <div class="stat mat" title="Material, and how much comes in a second"><i class="ic ic-mat"></i><span class="k">Material</span><b class="num">${Math.floor(myMat())}<small>+${+P.income.toFixed(1)}/s</small></b></div>
    <div class="stat pow" title="Used / available. Your HQ and the ${pow} buildings in the Economy tab give it; every other building except walls uses some. Over the limit, units train slower, strikes and spies come later and shields recharge slower."><i class="ic ic-${P.age <= 2 ? 'man' : 'nrg'}"></i><span class="k">${P.ratio < 1 ? `<em>${Math.round(P.ratio * 100)}% speed</em>` : pow}</span><b class="num ${P.ratio < 1 ? 'warn' : ''}">${P.demand}<small>/${+P.supply.toFixed(1)}</small></b></div>
    <div class="stat army${n >= cap ? ' full' : ''}" title="Your units on the field; at ${cap} your buildings stop sending more"><i class="ic ic-army"></i><span class="k">Army</span><b class="num">${n}<small>/${cap}</small></b></div>
    <div class="stat hqs${hp < 35 ? ' low' : ''}" title="Your HQ. Lose it and you lose the match"><i class="ic ic-hq"></i><span class="k">HQ <b class="num">${hp}%</b></span><span class="bar"><i style="width:${up ? pct(hq.hp, hq.maxHp) : 0}%"></i></span></div>${allyStat()}
    ${P.perks.length ? `<div class="perkchips${CHIPS.few ? ' tiny' : ''}" style="--k:${CHIPS.k}px">${P.perks.map(k => `<span class="perkchip" style="--t:${medalCol(k)}" title="${esc(S.PERKS[k].name)}: ${esc(S.PERKS[k].text)}">${emblem(k)}${esc(S.PERKS[k].name)}</span>`).join('')}</div>` : ''}`;
}
// The perks stand in one row as their emblems (the name and what it does are in the tip). topFit has it measured before it takes the
// bar's height; the answer goes into the markup above, so a redraw does not blink.
const CHIPS = { few: true, k: 30 }; // few: the emblems alone; k: how wide an emblem may be
function chipFit() {
  const P = g && g.mode === 'match' && g.players[MEP], el = P && $('hudP').querySelector('.perkchips'); if (!el) return;
  CHIPS.few = true; el.classList.add('tiny'); // (round 5: always the medallions; six plates of words were a line nobody reads twice)
  // as big as fits in one row; under 26 px it takes two rows of small ones, which stand no higher than the numbers beside them
  const n = P.perks.length, room = el.clientWidth - 2, fit = c => Math.floor((room - (c - 1) * 4) / c), own = el.offsetTop > el.parentNode.firstElementChild.offsetTop + 20;
  CHIPS.k = Math.min(own ? 24 : 30, fit(n)); if (CHIPS.k < 26 && !own) CHIPS.k = Math.max(16, Math.min(24, fit(Math.ceil(n / 2))));
  el.style.setProperty('--k', CHIPS.k + 'px');
}
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];
// team maps: each ally's base (its own Age and HQ), by the name of the person who plays there; an AI, with more than one ally, by the
// place of its base. Two allies stand one over the other in the room of one.
const personAt = Q => { const c = g.cmdrs && g.cmdrs.find(x => x.pl === Q.id && x.k === 0); return c && !c.ai ? c.name : ''; };
function allyStat() {
  if (g.players.length < 3) return '';
  const l = inOrder(S.teamOf(g, ME)).filter(Q => Q.id !== MEP).map(Q => { const hq = g.buildings.find(b => b.hq && b.pl === Q.id); return { age: 'Age ' + Q.age, who: esc(personAt(Q)), at: placeOf(Q), hp: hq && hq.alive ? pct(hq.hp, hq.maxHp) : null }; });
  if (l.length > 1) return `<div class="stat allies" title="Your allies' bases: how their HQs stand, and their Ages"><i class="ic ic-shield"></i>${l.map(a => `<span class="k">${a.who || 'Ally ' + a.at}</span>${a.hp != null ? `<span class="bar"><i style="width:${a.hp}%"></i></span><b class="num">${a.age}</b>` : '<span class="q">base fallen</span>'}`).join('')}</div>`;
  return l.map(a => `<div class="stat hqs ally" title="Your ally's base"><i class="ic ic-shield"></i><span class="k">Ally${a.who && ' ' + a.who} <b class="num">${a.hp != null ? a.age : ''}</b></span>${a.hp != null ? `<span class="bar"><i style="width:${a.hp}%"></i></span>` : '<b><small>base fallen</small></b>'}</div>`).join('');
}
let lastHud = ['', ''], lastMk = '';
const clock = v => { const n = Math.max(0, Math.ceil(v)); return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0'); };
const nfmt = v => Math.round(v).toLocaleString('en-US');
// ---------- the HQ's windows (GEP 2026-12-21): Unit shop, Perk market, Hero upgrades ----------
// "The HQ you will be able to open new windows with upgrades and options, like the perk shop, one will be the unit shop ... one
// shop will be the perk shop and a new one will be an upgrade window with commander/champion upgrades". The three share one
// overlay (#perks) under a strip of window tabs; H, P and U open each one (and close it again), and the HQ panel has a button
// for each. The battle keeps running. Each window is built once per state; after that only numbers, bars and the buttons'
// states change in place, so a click never lands on a card that was swapped out under it.
const HQ_WINS = [['units', 'Unit shop', 'H'], ['perks', 'Perk market', 'P'], ['heroes', 'Hero upgrades', 'U']];
let hqWin = 'perks';
const mkOpen = () => !$('perks').hidden;
function openHQ(w, on) {
  const el = $('perks');
  if (on === false || !g || g.mode !== 'match' || g.winner || g.result) { el.hidden = true; return; }
  if (aim) endAim(true);
  if (w) hqWin = w;
  el.hidden = false; lastMk = ''; marketTick();
}
function openMarket(on) { openHQ('perks', on); }
const toggleHQ = w => openHQ(w, !(mkOpen() && hqWin === w));
$('perks').addEventListener('click', e => { if (e.target === e.currentTarget) openMarket(false); }); // a click beside the window closes it
function hqHead(P, title) {
  return `<div class="mkhead"><div><div class="eyebrow">HQ · Age ${P.age} · ${esc(eraOf(P.age, P))}</div><h2>${title}</h2></div>
    <div class="hqwins" role="tablist">${HQ_WINS.map(([w, n, k]) => `<button class="hqw${w === hqWin ? ' cur' : ''}" data-hqwin="${w}" role="tab" aria-selected="${w === hqWin}">${n}<span class="kbd">${k}</span></button>`).join('')}</div><button class="x" data-mclose aria-label="Close">✕</button></div>`;
}
const setTxt = (el, v) => { if (el && el.textContent !== v) el.textContent = v; };
const setW = (el, f) => { const v = (Math.max(0, Math.min(1, f)) * 100).toFixed(1) + '%'; if (el && el.style.width !== v) el.style.width = v; };
// ----- the perk market (GEP 2026-12-18) -----
// "Completely remove the random opening perks and perks from each age up and instead the player can open a market menu from the
// HQ and buy up to 2 for each age." The HQ panel's Perk market button (or P) opens it over the battle, which keeps running.
// Five tabs (Army, Unit types, Commanders, Defenses, Economy: S.PERK_TAGS); each shows how many of its perks I can buy now.
// The tab is the view's own choice (kept between openings), never part of the battle.
let mkTab = 'army';
function mkShowTab(t) {
  mkTab = t;
  const el = $('perks');
  el.querySelectorAll('[data-mktab]').forEach(b => { const on = b.dataset.mktab === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  el.querySelectorAll('[data-buyperk]').forEach(b => { b.hidden = S.PERKS[b.dataset.buyperk].tag !== t; });
}
function mkState(k, P) { // what a card shows: { st: own|lock|full|poor|ok, price, label }
  const d = S.PERKS[k], price = S.perkPrice(g, MEP, k);
  if (P.perks.includes(k)) return { st: 'own', price, label: '✓ Yours' };
  if ((d.minAge || 1) > P.age) return { st: 'lock', price, label: `From Age ${d.minAge}` };
  if (d.maxAge && P.age > d.maxAge) return { st: 'lock', price, label: 'No Age left' };
  if (!S.perkSlots(g, MEP)) return { st: 'full', price, label: '' }; // (said once, over the cards)
  const mm = myMat();
  if (mm < price) return { st: 'poor', price, label: `Need ${nfmt(price - mm)} more` };
  return { st: 'ok', price, label: 'Buy' };
}
// What a card says: its number big, the rest beside it ("+15%", "health for all units").
function bigText(t) {
  const m = /^(\+[\d.]+%) (.+)$/.exec(t) || /^\+(\d+) Material\/s (.+)$/.exec(t), n = /^([A-Z][^:]+): (\+[\d.]+%) (.+)$/.exec(t), up = x => x[0].toUpperCase() + x.slice(1);
  if (m) return [/%/.test(m[1]) ? m[1] : `+${m[1]}/s`, /%/.test(m[1]) ? up(m[2]) : 'Material ' + m[2]];
  if (n) return [n[2], `${n[1]}: ${n[3]}`];
  const f = /([+]?\d[\d,.]*(?:%|(?= Material)| s\b)?)/.exec(t); return [f && /%| s$/.test(f[1]) || f && / Material/.test(t) ? f[1] : '', t];
}
const bigHtml = t => { const [b, x] = bigText(t); return `<span class="ef">${b ? `<em>${esc(b)}</em>` : ''}<small>${esc(x)}</small></span>`; };
const mkPrice = (k, price, P) => price > 0 ? nfmt(price) : 'Free';
const mkText = (k, P) => k === 'plunder' && !P.perks.includes(k) ? `Gain ${nfmt(S.PERKS.plunder.plunder * S.AGE_K[P.age])} Material now${P.age < S.MAX_AGE ? ' (more in later Ages)' : ''}` : S.PERKS[k].text;
function marketTick() {
  const el = $('perks');
  if (el.hidden) return;
  const P = g && g.mode === 'match' && g.players[MEP];
  if (!P || g.winner || g.result || !started) { el.hidden = true; return; }
  if (hqWin === 'units') { shopTick(P); return; }
  if (hqWin === 'heroes') { huTick(P); return; }
  const used = S.perksTotal(P), left = S.perkSlots(g, MEP), all = S.PERKS_PER_AGE * P.age; // slots open by this Age (nothing is lost: GEP 2026-12-21)
  const key = ['perks', P.age, P.perks.join(), used, P.race].join('|');
  if (key !== lastMk && !pressing) {
    lastMk = key;
    const pips = Array.from({ length: all }, (_, i) => `<i class="${i < used ? 'on' : ''}"></i>`).join('');
    const R = S.RACES && S.RACES[P.race], cheap = R && R.perkK && R.perkK < 1 ? ` · ${esc(R.name)} pays ${Math.round((1 - R.perkK) * 100)}% less` : '';
    // mine first: a gold medallion each, and an empty setting for every one I can still pick
    const mine = P.perks.map(k => `<div class="mkm" title="${esc(S.PERKS[k].text)}">${medal(k, true)}<span><b>${esc(S.PERKS[k].name)}</b><small>${esc(bigText(S.PERKS[k].text)[0])}</small></span></div>`)
      .concat(Array.from({ length: left }, () => `<div class="mkm free">${medal('')}<span><b>Free place</b><small>Pick a perk below</small></span></div>`));
    el.innerHTML = `<div class="slate mk" role="dialog" aria-label="Perk market">${hqHead(P, 'Perk market')}
      <div class="mkslots"><span class="pips">${pips}</span><b>${left ? `${left} of ${all} left by Age ${P.age}` : `All ${all} perks of Age ${P.age} bought`}</b><span>${P.age >= S.MAX_AGE ? 'they last all match' : `${S.PERKS_PER_AGE} more with Age ${P.age + 1}, they last all match`}${cheap}</span><span class="mkmat">Material <b class="num" id="mkMat"></b></span></div>
      <div class="mkown${mine.length > 4 ? ' many' : ''}" style="--n:${mine.length}">${mine.join('')}</div>
      <div class="mktabs" role="tablist">${S.PERK_TAGS.map(([t, n], i) => `<button class="mkt" data-mktab="${t}" role="tab" title="${esc(n)} · key ${i + 1}">${esc(n)}<span class="n"></span></button>`).join('')}</div>
      <div class="pg mkg">${S.PERK_KEYS.map(k => `<button class="card mkc" data-buyperk="${k}">${medal(k)}<b>${esc(S.PERKS[k].name)}</b>${bigHtml(mkText(k, P))}<span class="mkp"><span class="c"></span><i></i></span></button>`).join('')}</div>
      <small class="mute">P opens and closes the market · 1-5 pick a tab · H the unit shop · U hero upgrades · the battle keeps running</small></div>`;
    mkShowTab(mkTab);
  }
  setTxt($('mkMat'), nfmt(myMat()));
  const ready = {};
  el.querySelectorAll('[data-buyperk]').forEach(b => {
    const k = b.dataset.buyperk, x = mkState(k, P), c = b.querySelector('.c'), l = b.querySelector('i'), pv = x.st === 'own' ? '' : mkPrice(k, x.price, P);
    if (b.dataset.st !== x.st) { b.dataset.st = x.st; b.disabled = x.st !== 'ok'; b.className = 'card mkc ' + x.st; b.querySelector('.mdl').classList.toggle('own', x.st === 'own'); }
    if (c.textContent !== pv) c.textContent = pv;
    if (l.textContent !== x.label) l.textContent = x.label;
    if (x.st === 'ok') { const t = S.PERKS[k].tag; ready[t] = (ready[t] || 0) + 1; }
  });
  el.querySelectorAll('[data-mktab]').forEach(b => { const n = b.querySelector('.n'), v = ready[b.dataset.mktab] ? String(ready[b.dataset.mktab]) : ''; if (n.textContent !== v) { n.textContent = v; n.title = v ? v + ' you can buy now' : ''; } });
}
// ----- the unit shop (GEP 2026-12-21) -----
// "The unit shop, where you can buy the basic unit of the age, champion, commander but also add the ground anti-air unit ... add a
// build time for the champion and commander, the rest of the units bought from the HQ spawn instantly." Four cards: the Age's
// recruit and its anti-air guns (1, 5 or 10 at once), the commander and the champion (train, training with its bar and a call-off,
// or in the field with its health).
const SHOP_N = [1, 5, 10];
const heroSym = k => k === 'aura' ? '⚑' : '⚔';
// its key figures as signs and numbers, what it is in one line, what it does in two or three (all of it when you point at it)
function shopText(key, U, max, age) {
  const w = !U.support && U.weapons[0], is = [age, S.CLS[U.cls], `armor ${U.armor}`, w ? `${S.TYPES[w.type].toLowerCase()} ${w.pen}` : 'unarmed', w && (w.airOnly ? 'air only' : w.air && 'hits air')].filter(Boolean).join(' · ');
  return `${figs(keyFigs({ unit: key }))}<small class="ust" title="${esc(unitLine(U))}">${esc(is)}</small><small class="uw" title="${esc(sentence(U.blurb))}">${esc(cutText(sentence(U.blurb), max))}</small>`;
}
function shopCard(kind, key, P) {
  const U = key && S.UNITS[key], what = kind === 'aa' ? 'Anti-air' : 'Recruit';
  if (!U) return `<div class="card ucard off"><div class="uh"><b>${what}</b><span class="tag">From Age 2</span></div><small>Ground anti-air guns come with Age 2, with the first aircraft. They keep behind your front line and shoot only at aircraft.</small></div>`;
  return `<div class="card ucard" data-shopcard="${kind}"><div class="uh">${portrait(key, P.race)}<b>${esc(U.name)}</b><span class="tag">${what}</span></div>
    ${shopText(key, U, 96)}${hitRows(roleOf({ unit: key, age: U.age }).hits)}
    <div class="ubuy">${SHOP_N.map(n => `<button class="mi" data-shop="${kind}" data-n="${n}"><span class="n">${n} ×</span><span class="c"></span></button>`).join('')}</div></div>`;
}
function heroCard(kind, key, P) {
  const U = S.UNITS[key], h = S.heroOf(g, MEP, kind), tr = S.heroTraining(g, MEP, kind), TU = tr ? S.UNITS[tr.key] : h ? h.def : U;
  const nUp = S.HERO_UP_KEYS.filter(k => S.HERO_UPS[k].hero === kind).reduce((a, k) => a + S.heroRanks(P, k), 0);
  let foot;
  if (h) foot = `<div class="ubar hp"><i data-uhp="${kind}"></i></div><div class="ust"><span class="tag on">In the field</span> <span class="uv" data-uhpv="${kind}"></span></div>`;
  else if (tr) foot = `<div class="ubar tr"><i data-utr="${kind}"></i></div><div class="urow"><span class="ust"><span class="tag mk">Training</span> <span class="uv" data-utrv="${kind}"></span></span><button class="mi ux" data-hcancel="${kind}"><span class="n">Call off <span class="c">+${nfmt(tr.cost)}</span></span></button></div>`;
  else foot = `<button class="mi" data-train="${key}"><span class="n">Train · ${S.heroTime(key)} s <span class="c"></span></span><small></small></button>`;
  return `<div class="card ucard hero" data-herocard="${kind}"><div class="uh">${portrait(TU === U ? key : Object.keys(S.UNITS).find(k => S.UNITS[k] === TU) || key, P.race)}<b>${heroSym(kind)} ${esc(TU.name)}</b><span class="tag">${S.HERO_NAME[kind]}</span></div>
    ${shopText(TU === U ? key : Object.keys(S.UNITS).find(k => S.UNITS[k] === TU) || key, TU, 130, TU.age !== P.age ? `Age ${TU.age}` : '')}${foot}
    <button class="ulink" data-hqwin="heroes">Hero upgrades · ${nUp ? `${nUp} on it` : 'none yet'}<span class="kbd">U</span></button></div>`;
}
function shopTick(P) {
  const el = $('perks'), off = S.heroOffer(g, MEP), inf = S.offerOf(g, MEP).inf, aa = S.aaOf(g, MEP);
  const st = k => { const h = S.heroOf(g, MEP, k), t = S.heroTraining(g, MEP, k); return h ? 'f' + h.id : t ? 't' + t.key : 'r'; };
  const nUp = S.HERO_UP_KEYS.reduce((a, k) => a + S.heroRanks(P, k), 0);
  const key = ['units', P.age, P.race, inf, aa, off.aura, off.champion, st('aura'), st('champion'), nUp].join('|');
  if (key !== lastMk && !pressing) {
    lastMk = key;
    el.innerHTML = `<div class="slate mk hq" role="dialog" aria-label="Unit shop">${hqHead(P, 'Unit shop')}
      <div class="mkslots"><b>Units <span class="mono" id="usCap"></span></b><span>Recruits and anti-air guns march out at once; a commander or a champion trains first, one of each in the field</span><span class="mkmat">Material <b class="num" id="mkMat"></b></span></div>
      <div class="pg ushop">${shopCard('inf', inf, P)}${shopCard('aa', aa, P)}${heroCard('aura', off.aura, P)}${heroCard('champion', off.champion, P)}</div>
      <small class="mute">H opens and closes the unit shop · P the perk market · U hero upgrades · the battle keeps running</small></div>`;
  }
  const mm = myMat(), n = S.armyOf(g, MEP), cap = S.unitCap(g, MEP);
  setTxt($('mkMat'), nfmt(mm)); setTxt($('usCap'), `${n}/${cap}`);
  el.querySelectorAll('[data-shop]').forEach(b => {
    const kind = b.dataset.shop, c = S.musterCost(g, MEP, kind), k = +b.dataset.n, full = n >= cap;
    setTxt(b.querySelector('.c'), nfmt(c * k));
    const dis = full || mm < c; if (b.disabled !== dis) b.disabled = dis;
    const t = full ? 'Your army is at the unit limit' : mm < c * k ? `Material for ${Math.floor(mm / c)} of ${k}` : ''; if (b.title !== t) b.title = t;
  });
  el.querySelectorAll('[data-train]').forEach(b => {
    const k = b.dataset.train, e = asMe(() => S.canCommand(g, MEP, k)), c = S.commanderCost(g, MEP, k);
    setTxt(b.querySelector('.c'), nfmt(c)); setTxt(b.querySelector('small'), e ? (e === 'Not enough Material' ? `Need ${nfmt(c - mm)} more Material` : e) : 'Paid now; it marches out from your HQ when trained.');
    if (b.disabled !== !!e) b.disabled = !!e;
  });
  for (const kind of S.HERO_KINDS) {
    const h = S.heroOf(g, MEP, kind), tr = S.heroTraining(g, MEP, kind);
    if (h) { setW(el.querySelector(`[data-uhp="${kind}"]`), h.hp / h.maxHp); setTxt(el.querySelector(`[data-uhpv="${kind}"]`), `${nfmt(Math.ceil(h.hp))} / ${nfmt(h.maxHp)}`); }
    if (tr) { setW(el.querySelector(`[data-utr="${kind}"]`), 1 - tr.left / tr.T); setTxt(el.querySelector(`[data-utrv="${kind}"]`), `${Math.ceil(tr.left)} s left`); }
  }
}
// ----- hero upgrades (GEP 2026-12-21) -----
// "An upgrade window with commander/champion upgrades, I want to see a variety, from more stats, like damage, armor penetration,
// attack speed, health, etc, but also buff to the auras, try to be creative." Two tabs (Commander, Champion; keys 1-2), each with
// its ranked upgrades (pips: ranks bought; one more rank opens each Age) and its talents (one each, from their Age).
let huTab = 'aura';
function huShowTab(t) {
  huTab = t;
  const el = $('perks');
  el.querySelectorAll('[data-hutab]').forEach(b => { const on = b.dataset.hutab === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  el.querySelectorAll('[data-heroup]').forEach(b => { b.hidden = S.HERO_UPS[b.dataset.heroup].hero !== t; });
  el.querySelectorAll('[data-husum]').forEach(b => { b.hidden = b.dataset.husum !== t; });
  el.querySelectorAll('[data-hugrp]').forEach(b => { b.hidden = b.dataset.hugrp.split(' ')[0] !== t || !el.querySelector(`[data-heroup][data-g="${b.dataset.hugrp}"]`); });
}
function huState(k, P) { // what a card shows: { st: own|lock|poor|ok, price, label }
  const d = S.HERO_UPS[k], r = S.heroRanks(P, k), max = d.ranks || 1, price = S.heroUpPrice(g, MEP, k);
  if (r >= max) return { st: 'own', price, label: d.ranks ? '✓ Every rank' : '✓ Yours' };
  const at = S.heroRankAge(d, r + 1);
  if (at > P.age) return { st: 'lock', price, label: d.ranks ? `Rank ${r + 1} in Age ${at}` : `From Age ${at}` };
  const mm = myMat();
  if (mm < price) return { st: 'poor', price, label: `Need ${nfmt(price - mm)} more` };
  return { st: 'ok', price, label: d.ranks ? `Buy rank ${r + 1}` : 'Buy' };
}
const huPct = v => Math.round(v * 1000) / 10 + '%';
function huSummary(P, kind) { // what this kind's upgrades add up to now
  const H = S.heroFx(P, kind), x = H.fx, a = H.aura, out = [];
  const add = (v, s) => { if (v) out.push(s); };
  if (kind === 'aura') {
    add(a.r, `aura ${huPct(a.r)} wider`); add(a.dmg, `+${huPct(a.dmg)} damage`); add(a.dr, `${huPct(a.dr)} less damage taken`); add(a.regen, `+${huPct(a.regen)}/s healing`);
    add(a.rof, `+${huPct(a.rof)} attack speed`); add(a.pen, `+${huPct(a.pen)} penetration`); add(a.spd, `+${huPct(a.spd)} speed`); add(H.exalt, `all of it ${huPct(H.exalt)} stronger`);
    add(x.hp, `the commander +${huPct(x.hp)} health, +${huPct(x.armor || 0)} armor`);
  } else {
    add(x.hp, `+${huPct(x.hp)} health`); add(x.dmg, `+${huPct(x.dmg)} damage`); add(x.pen, `+${huPct(x.pen)} penetration`); add(x.rof, `+${huPct(x.rof)} attack speed`);
    add(x.armor, `+${huPct(x.armor)} armor`); add(x.range, `+${huPct(x.range)} range`); add(x.speed, `+${huPct(x.speed)} speed`);
  }
  const tal = S.HERO_UP_KEYS.filter(k => S.HERO_UPS[k].hero === kind && !S.HERO_UPS[k].ranks && S.heroRanks(P, k)).map(k => S.HERO_UPS[k].name);
  return (out.length ? (kind === 'aura' ? 'Aura upgrades: ' : 'Upgrades: ') + out.join(' · ') : 'No upgrades yet.') + (tal.length ? `. Talents: ${tal.join(', ')}.` : '');
}
function huTick(P) {
  const el = $('perks'), off = S.heroOffer(g, MEP);
  const key = ['heroes', P.age, P.race, S.HERO_UP_KEYS.map(k => S.heroRanks(P, k)).join('')].join('|');
  if (key !== lastMk && !pressing) {
    lastMk = key;
    const name = kind => { const h = S.heroOf(g, MEP, kind); return (h ? h.def : S.UNITS[off[kind]]).name; };
    const card = k => {
      const d = S.HERO_UPS[k], r = S.heroRanks(P, k), pips = d.ranks ? `<span class="hpips">${Array.from({ length: d.ranks }, (_, i) => `<i class="${i < r ? 'on' : ''}" title="Rank ${i + 1}: Age ${S.heroRankAge(d, i + 1)}"></i>`).join('')}</span>` : '';
      return `<button class="card mkc huc" data-heroup="${k}" data-g="${d.hero} ${d.ranks ? 'r' : 't'}">${medal(k)}<b>${esc(d.name)}</b>${pips}<small>${esc(d.text)}${d.ranks ? ` per rank` : ''}</small><span class="mkp"><span class="c"></span><i></i></span></button>`;
    };
    const grp = (kind, t) => `<div class="hugrp" data-hugrp="${kind} ${t}">${t === 'r' ? 'Ranks · one more opens each Age' : 'Talents · one each, from their Age'}</div>` + S.HERO_UP_KEYS.filter(k => S.HERO_UPS[k].hero === kind && !!S.HERO_UPS[k].ranks === (t === 'r')).map(card).join('');
    el.innerHTML = `<div class="slate mk hq" role="dialog" aria-label="Hero upgrades">${hqHead(P, 'Hero upgrades')}
      <div class="mkslots"><span>They last all match, for the hero in the field and every later one</span><span class="mkmat">Material <b class="num" id="mkMat"></b></span></div>
      <div class="mktabs" role="tablist">${S.HERO_KINDS.map((kind, i) => `<button class="mkt" data-hutab="${kind}" role="tab" title="key ${i + 1}">${heroSym(kind)} ${S.HERO_NAME[kind]} · ${esc(name(kind))}<span class="n"></span></button>`).join('')}</div>
      ${S.HERO_KINDS.map(kind => `<div class="husum" data-husum="${kind}">${esc(huSummary(P, kind))}</div>`).join('')}
      <div class="pg mkg hug">${S.HERO_KINDS.map(kind => grp(kind, 'r') + grp(kind, 't')).join('')}</div>
      <small class="mute">U opens and closes this window · 1-2 pick a hero · H the unit shop · P the perk market · the battle keeps running</small></div>`;
    huShowTab(huTab);
  }
  setTxt($('mkMat'), nfmt(myMat()));
  const ready = {};
  el.querySelectorAll('[data-heroup]').forEach(b => {
    const k = b.dataset.heroup, x = huState(k, P), pv = x.st === 'own' ? '' : nfmt(x.price);
    if (b.dataset.st !== x.st) { b.dataset.st = x.st; b.disabled = x.st !== 'ok'; b.className = 'card mkc huc ' + x.st; b.querySelector('.mdl').classList.toggle('own', x.st === 'own'); }
    setTxt(b.querySelector('.c'), pv); setTxt(b.querySelector('.mkp i'), x.label);
    if (x.st === 'ok') { const t = S.HERO_UPS[k].hero; ready[t] = (ready[t] || 0) + 1; }
  });
  el.querySelectorAll('[data-hutab]').forEach(b => { const n = b.querySelector('.n'), v = ready[b.dataset.hutab] ? String(ready[b.dataset.hutab]) : ''; if (n.textContent !== v) { n.textContent = v; n.title = v ? v + ' you can buy now' : ''; } });
}
function hud() {
  for (const k of [0, 1]) { const h = hudSide(k ? FOE() : MEP, k === 1); if (h !== lastHud[k]) { lastHud[k] = h; $(k ? 'hudE' : 'hudP').innerHTML = h; } }
  pauseView(); syncSpeed(); netChip(); gfxLabel(); topFit();
  marketTick();
  renderBuildBar();
  const P = g.mode === 'match' && g.players[MEP];
  if (P && P.age !== lastAge) { if (P.age > lastAge) banner(`Age ${P.age} · ${eraOf(P.age, P)}`, 'A new Age begins', 'Upgrade your buildings from the menu on the left. Two more perks and new hero upgrades are at your HQ.', 4200, JU('age')); lastAge = P.age; renderBuildBar(true); }
}
// The top bar keeps its shape (GEP 2026-12-25: "the interface was bugging and was going up and down"). It used to break into rows
// wherever its text ended, and the digits of Material are not equally wide: at some window widths every other number moved the bar,
// and the panels that hang under it, by a row. Now the rows are picked here: one when everything fits side by side, two (my side; the
// enemy and the buttons), or three in a narrow window (the enemy on its own). Within a match at one window size it only ever takes
// more room, never gives it back, so no number, label or ping can make it go to and fro. It measures only when the text has another
// shape (a digit more, a perk, the enemy found): numbers of the same length are equally wide.
const TOP = { g: null, key: '', rows: 1, h: [0, 0] };
const topBottom = () => Math.max(44, Math.round($('topbar').getBoundingClientRect().bottom - 14)); // where the panels under it start
function topPlace() { document.documentElement.style.setProperty('--bar', topBottom() + 'px'); } // the test room's panel and the timers hang from it
function topReset() { TOP.key = ''; TOP.rows = 1; TOP.h = [0, 0]; }
function topFit() {
  const el = $('topbar'); if (el.hidden) return;
  if (TOP.g !== g) { TOP.g = g; topReset(); }
  const key = (lastHud[0] + '|' + lastHud[1]).replace(/<[^>]*>/g, '|').replace(/\d/g, '0') + $('topbtns').textContent.replace(/\d/g, '0');
  if (key === TOP.key) return;
  TOP.key = key;
  const rows = [...el.children], cs = getComputedStyle(el), gap = parseFloat(cs.columnGap) || 0, wide = x => x.getBoundingClientRect().width;
  const room = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  el.className = 'fit';
  const second = wide($('hudE')) + gap + wide($('topbtns')), need = wide(rows[0]) + gap + second <= room ? 1 : second <= room ? 2 : 3;
  TOP.rows = Math.max(TOP.rows, need); el.className = 'rows' + TOP.rows; chipFit();
  rows.forEach((r, i) => { r.style.minHeight = ''; TOP.h[i] = Math.max(TOP.h[i], Math.ceil(r.getBoundingClientRect().height)); r.style.minHeight = TOP.h[i] + 'px'; });
  topPlace();
}
window.addEventListener('resize', topReset);
if (document.fonts) document.fonts.addEventListener('loadingdone', topReset); // the fallback font is wider
if (window.ResizeObserver) new ResizeObserver(topPlace).observe($('topbar')); // (first in line: the guide and the Age menu look where the test room's panel ends)
let bannerT = 0;
function banner(t, sub, note, ms, wait) { // wait: seconds until it comes up
  const b = $('banner'), show = () => { b.classList.add('show'); JU('banner', b); bannerT = setTimeout(() => b.classList.remove('show'), ms || 3200); };
  b.innerHTML = `${esc(t)}<small>${esc(sub || '')}</small>${note ? `<p>${esc(note)}</p>` : ''}`; clearTimeout(bannerT);
  if (wait > 0) { b.classList.remove('show'); bannerT = setTimeout(show, wait * 1000); } else show();
}

// ---------- icons ----------
// Every building's icon shows what it makes or does, so a new player can almost guess it (GEP 2026-12-19): a bow for the
// building that trains archers, a tank with its gun up for artillery, a gun pointing at a burst for anti-air. 24 x 24, solid
// shapes in one colour (currentColor) that still read at 12 px: the emblem on a card, a tab, a line of the tooltip; the painted
// portrait beside it shows the thing itself. iconKey(d) picks one from what the building's unit or weapons actually do, so the
// race buildings get the right one without a table of their own.
const THICK = w => ` fill="none" stroke="currentColor" stroke-width="${w}"`; // a line w thick; everything else is filled
const UP = '<path d="M19.4 1l4.2 4.8h-2.5v5.4h-3.4V5.8h-2.5z"/>'; // "more of it": support buildings that raise a number
const HOLE = (x, y, r) => `M${x} ${y - r}a${r} ${r} 0 1 0 0 ${2 * r} ${r} ${r} 0 0 0 0-${2 * r}z`; // a round hole (or disc) in a path
const BLADE = '<path d="M21.7 2.3l-1 3.7L9.1 17.5l-2.6-2.6L18 3.3z"/><path d="M4.7 13.5l5.8 5.8"' + THICK(2.2) + '/><path d="M6.6 17.4l-3 3"' + THICK(2.8) + '/>';
const MISSILE = `<path d="M12 .8c2.4 2.3 3.5 5.2 3.5 8.4v7.3h-7V9.2c0-3.2 1.1-6.1 3.5-8.4z${HOLE(12, 8.8, 1.5)}M7 11.4v6.8l-4 2.4v-3.4zM17 11.4v6.8l4 2.4v-3.4zM9.6 18h4.8L12 23.2z"/>`;
const TRACKS = `<path d="M4.2 15.6h14.6a3.3 3.3 0 0 1 0 6.6H4.2a3.3 3.3 0 0 1 0-6.6z${HOLE(5.4, 18.9, 1.3)}${HOLE(11.5, 18.9, 1.3)}${HOLE(17.6, 18.9, 1.3)}"/>`;
const COINS = '<ellipse cx="12" cy="5.8" rx="8.8" ry="3.8"/><path d="M3.2 8.9c1.7 1.8 5 2.9 8.8 2.9s7.1-1.1 8.8-2.9v2.9c0 2.1-3.9 3.8-8.8 3.8s-8.8-1.7-8.8-3.8zM3.2 15.1c1.7 1.8 5 2.9 8.8 2.9s7.1-1.1 8.8-2.9V18c0 2.1-3.9 3.8-8.8 3.8S3.2 20.1 3.2 18z"/>';
const ANCHOR = '<circle cx="12" cy="4.2" r="2.5"' + THICK(2.2) + '/><path d="M12 7v13.6"' + THICK(2.8) + '/><path d="M7.6 10.4h8.8"' + THICK(2.6) + '/><path d="M3.4 14.2c.8 4.4 4 7 8.6 7s7.8-2.6 8.6-7"' + THICK(2.8) + '/><path d="M.6 16.8l2.7-5.2 4 4.2zM23.4 16.8l-2.7-5.2-4 4.2z"/>';
const HULL = '<path d="M.6 14.4h22.8L20.4 20.6H4.2z"/>';
const ICON = {
  // build bar tabs
  spawner: BLADE + '<g transform="matrix(-1 0 0 1 24 0)">' + BLADE + '</g>',
  special: '<path d="M11 2.2l2.8 7.6 7.6 2.8-7.6 2.8L11 23l-2.8-7.6L.6 12.6l7.6-2.8zM19.4.8l1 2.8 2.8 1-2.8 1-1 2.8-1-2.8-2.8-1 2.8-1z"/>',
  defense: '<path d="M12 1.6l8.8 3.2v6.4c0 5.6-3.6 9.4-8.8 11.2-5.2-1.8-8.8-5.6-8.8-11.2V4.8zM12 5v13.9c3.4-1.5 5.6-4.1 5.6-7.7V7z"/>',
  intel: `<path d="M12 4.4c5.6 0 9.4 4.3 11.1 7.6-1.7 3.3-5.5 7.6-11.1 7.6S2.6 15.3.9 12C2.6 8.7 6.4 4.4 12 4.4z${HOLE(12, 12, 4.9)}${HOLE(12, 12, 2.5)}"/>`,
  support: '<path d="M9.8 3.9L10.1 1L13.9 1L14.2 3.9L16.1 4.7L18.5 2.9L21.1 5.5L19.3 7.9L20.1 9.8L23 10.1L23 13.9L20.1 14.2L19.3 16.1L21.1 18.5L18.5 21.1L16.1 19.3L14.2 20.1L13.9 23L10.1 23L9.8 20.1L7.9 19.3L5.5 21.1L2.9 18.5L4.7 16.1L3.9 14.2L1 13.9L1 10.1L3.9 9.8L4.7 7.9L2.9 5.5L5.5 2.9L7.9 4.7zM12 8.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6z"/>',
  econ: COINS,
  wall: '<path d="M1.2 3.8h10v4.8h-10zM12.8 3.8h10v4.8h-10zM1.2 10.2H6V15H1.2zM7.8 10.2h8.4V15H7.8zM18 10.2h4.8V15H18zM1.2 16.6h10v4.8h-10zM12.8 16.6h10v4.8h-10z"/>',
  mine: `<path d="${HOLE(12, 12.2, 6.2)}${HOLE(9.9, 10.2, 1.5)}"/><path d="M12 1.6v4M12 18.8v4M1.4 12.2h4M18.6 12.2h4M4.5 4.7l3 3M19.5 4.7l-3 3M4.5 19.7l3-3M19.5 19.7l-3-3"${THICK(2.6)}/>`,
  strike: '<g transform="rotate(218 12 12)">' + MISSILE + '</g>',
  // foot soldiers, by their weapon
  sword: '<path d="M21.8 2.2l-1.1 4.1L10.2 16.8l-3-3L17.7 3.3z"/><path d="M4.6 12.6l6.8 6.8"' + THICK(2.5) + '/><path d="M7 17l-2.6 2.6"' + THICK(3) + '/><circle cx="3.6" cy="20.4" r="1.9"/>',
  spear: '<path d="M22.4 1.6l-1.9 8.1-5.5 3.1-3.8-3.8 3.1-5.5z"/><path d="M12.6 11.4l-9.8 9.8"' + THICK(2.9) + '/>',
  axe: '<g transform="rotate(24 12 12)"><path d="M9 1.6v21"' + THICK(2.9) + '/><path d="M10.6 4.8h2.2c1.6-.3 2.7-1.2 3.4-2.8 3.4 1.6 5.6 4.4 5.6 7.6s-2.2 6-5.6 7.6c-.7-1.6-1.8-2.5-3.4-2.8h-2.2zM7.4 7L2.6 9.6l4.8 2.6z"/></g>',
  hammer: '<path d="M4.4 21.4l9-10.6"' + THICK(3.2) + '/><path d="M8 7.4l6-5.6 8.6 9.2-6 5.6z"/>',
  bow: '<g transform="rotate(-45 12 12)"><path d="M7.8 1.1c7 1.8 10 6.2 10 10.9s-3 9.1-10 10.9"' + THICK(3) + '/><path d="M7.8 1.1v21.8"' + THICK(1.4) + '/><path d="M.4 12h18"' + THICK(2.2) + '/><path d="M24.8 12l-6.2-4v8z"/></g>',
  xbow: '<g transform="rotate(45 12 12)"><path d="M1.6 10C5.4 4.6 18.6 4.6 22.4 10"' + THICK(2.9) + '/><path d="M1.6 10L12 15.4 22.4 10"' + THICK(1.4) + '/><path d="M10.1 7h3.8v16.4h-3.8zM12-.6l3.2 5.4H8.8z"/></g>',
  javelin: '<path d="M22.4 1.6l-1.8 6.8-4.1 2.3-3.2-3.2 2.3-4.1z"/><path d="M14.4 9.6l-7.8 7.8"' + THICK(2.7) + '/><path d="M1.6 15l4.8-4.8M9 22.4l4.8-4.8M2.2 21.8l1.6-1.6"' + THICK(2.1) + '/>',
  rifle: '<g transform="rotate(-36 12 12)"><path d="M10.5 9.4h14V12h-14zM19.6 7.4h2v2.4h-2zM-.6 11.4L6 8.8h8.6v4.6H9L-.6 18.4zM10 14.6h3l1.2 4.6h-3z"/></g>',
  mg: '<path d="M.8 7h13.4v5.8H5.4L.8 15.6zM14.2 8.2h9.2V11h-9.2zM6.4 14.4h5v4.8h-5z"/><path d="M17.6 12.4l-3 9.2M17.6 12.4l3 9.2"' + THICK(2.4) + '/>',
  grenade: `<path d="${HOLE(10, 14.6, 8)}M6.6 14.8c-.2-2.4 1.2-4.4 3.4-4.9l.4 1.9c-1.3.3-2 1.4-1.9 2.9zM14.2 5.8l2.8-1.7 2.9 4.8-2.8 1.7z"/><path d="M19 5.6c.2-2.2 1.6-3.6 3.8-3.4"${THICK(2.1)}/>`,
  rocket: '<g transform="rotate(-36 12 12)"><path d="M-1.4 7.6h3l1.6 1.6h12.2v5.6H3.2l-1.6 1.6h-3zM16.8 8.6h2.4l5.8 3.4-5.8 3.4h-2.4zM5.4 16.2h2.8v4H5.4zM10.6 16.2h2.8v3h-2.8z"/></g>',
  // guns and war machines
  cannon: '<path d="M2.6 8L22 4.4l1 6L4.4 13.8c-1.7.3-3.2-.8-3.4-2.5-.2-1.6.5-3 1.6-3.3z"/><circle cx="9.6" cy="16.6" r="4.6"' + THICK(2.4) + '/><circle cx="9.6" cy="16.6" r="1.5"/><path d="M4.4 19l-2.8 2.4"' + THICK(2.6) + '/>',
  mortar: `<path d="M4.4 17.8L10.4 3.6l5.2 2.2-6 14.2zM1.4 20h11.8v2.8H1.4z${HOLE(18.8, 4.4, 2.6)}"/><path d="M14 12l4.8 9.4"${THICK(2.5)}/>`,
  arty: TRACKS + '<path d="M3.4 14.6l1.8-3.4h12.6l1.8 3.4zM5.6 10.2l1.2-4h5.6l1.4 4z"/><path d="M10.4 8.4L20.6 1.8"' + THICK(3.1) + '/>',
  tank: TRACKS + '<path d="M3 14.6l1.8-3.2h13.4l1.8 3.2zM6.4 10.4l1.4-4.8h7l1.7 4.8zM15.4 6.4h8.4v2.8H16z"/>',
  walker: '<path d="M4.8 2.2h11.6l2 8.6H3zM17.2 4h6.4v2.8h-5.8zM3 20h6.6v2.8H3zM12.2 20h6.6v2.8h-6.6z"/><path d="M7.4 11.6L5 16l1.6 4.2M14.2 11.6l2.4 4.4-1.4 4.2"' + THICK(2.8) + '/>',
  cav: `<path d="M6 22.6c-.4-4.6 1.7-7 4.9-9.2-1.6.8-3.5 1.1-5.2.9-1 1.1-2.6 1-3.2-.3-.5-1.1-.3-2.1.4-3.2l3-4.9c1.1-1.8 2.6-2.8 4.7-3.2L11.5 0l2.7 2.8c5.2.9 8.2 5.3 8.2 10.9v8.9z${HOLE(9.6, 8, 1.2)}"/>`,
  fighter: '<path d="M12 .6c1.3 1.5 1.9 3.4 1.9 5.5v2.5l9 6.4v2.8l-9-2.7v3.6l2.9 2.2v2.2L12 21.8l-4.8 1.3v-2.2l2.9-2.2v-3.6l-9 2.7V15l9-6.4V6.1C10.1 4 10.7 2.1 12 .6z"/>',
  bomber: '<path d="M12 .8c1.4 1.2 2 3 2 5v2.6h9.6v3.4L14 13.6v4.2l3.6 2v2.4L12 21l-5.6 1.2v-2.4l3.6-2v-4.2L.4 11.8V8.4H10V5.8c0-2 .6-3.8 2-5zM4 5.6h2.4v3H4zM17.6 5.6H20v3h-2.4z"/>',
  heli: '<path d="M1.4 2.2h19.8v2.6H1.4zM9.6 4.4h3v3.4h-3zM4.6 12c0-2.6 2-4.4 4.6-4.4h5.2c4.6 0 8 2.6 8 5.8 0 2.2-1.8 3.8-4.2 3.8H9.4c-2.8 0-4.8-2.2-4.8-5.2zM15.2 9.8v3.4h5.2c-.5-1.9-2.5-3.2-5.2-3.4z"/><path d="M5 12.6H1.6M1.6 9v6.6M6.6 21.4H21M10 17v4M17.4 17v4"' + THICK(2.2) + '/>',
  airship: '<path d="M3 9c0-3.6 4.6-6.2 10-6.2S23.4 5.4 23.4 9 18.4 15.2 13 15.2 3 12.6 3 9zM5 5.4L.6 2.4v13.2L5 12.6zM8.8 16.8h8.4l-1.4 4.8h-5.6z"/>',
  aa: '<path d="M1.8 22.6l3.2-5.6h7.6l3.2 5.6zM19.6 1l1.2 3 3 1.2-3 1.2-1.2 3-1.2-3-3-1.2 3-1.2z"/><path d="M6.4 16.4l5-10.8M10.8 16.4l4-8.6"' + THICK(2.7) + '/>',
  scout: `<path d="M4.2 3h5.4l.6 9.4H2zM14.4 3h5.4L22 12.4h-8.2zM9.8 7.4h4.4v5.2H9.8z${HOLE(6.2, 16, 5)}${HOLE(6.2, 16, 2.2)}${HOLE(17.8, 16, 5)}${HOLE(17.8, 16, 2.2)}"/>`,
  // specialists
  heal: '<path d="M8.7 1.8h6.6v6.9h6.9v6.6h-6.9v6.9H8.7v-6.9H1.8V8.7h6.9z"/>',
  aura: '<path d="M4 1.6v21"' + THICK(3) + '/><path d="M6.6 2h16.2l-4.2 5.6 4.2 5.6H6.6z"/>',
  mage: '<path d="M14.8.6L3.6 13.8h6.5L8 23.4 20.6 9.2h-7.2z"/>',
  thorn: '<path d="M3 22.4c2.6-5.6 7.6-7 9.4-11.2S15.4 3.4 21.4 1.8"' + THICK(2.9) + '/><path d="M8 17.6l-6-1.6 4 4.4zM12.2 11.6L6.6 8.8l2.8 6zM10.8 15.4l6.4 3-2.4-6.2zM15.4 9.6c2.6-3 6.4-3.2 8.2-.8-2 3.2-5.4 3.8-8.2.8z"/>',
  // defenses
  tower: '<path d="M4.6 1.4h3.6v2.8h2V1.4h3.6v2.8h2V1.4h3.6v7.2l-2 1.6v12.6H6.6V10.2l-2-1.6zM10.9 11.4v5.4h2.2v-5.4z"/>',
  bunker: '<path d="M1 20.8C1 12.6 5.8 8 12 8s11 4.6 11 12.8zM6 14v2.8h12V14z"/><path d="M12 8V3.4M9 3.6h6"' + THICK(2.4) + '/>',
  turret: '<path d="M1.4 22.4l2.6-5.2h13.2l2.6 5.2zM4.2 16v-2.6c0-3.2 2.4-5.6 5.6-5.6h3.4l4 8.2zM13.6 7.8h10v3.2h-8.4z"/>',
  fort: '<path d="M1.2 3.6h3.8v2.8h2.2V3.6h3.4v2.8h2.8V3.6h3.4v2.8H19V3.6h3.8v18.6h-8v-4.6a2.8 2.8 0 0 0-5.6 0v4.6h-8z"/>',
  catapult: `<path d="M1.4 22.6l6.6-11 6.6 11zM8 16.6l-2.2 3.6h4.4z${HOLE(4.4, 3.8, 2.9)}${HOLE(18.4, 6, 2.5)}"/><path d="M14.8 17.4L6.4 6"${THICK(2.7)}/>`,
  howitzer: '<path d="M9.4 12.4L21.2 2.6"' + THICK(3.6) + '/><path d="M5.4 5.6l7.4 8.8-2.4 2L3 7.6z"/><circle cx="8" cy="17.4" r="4"' + THICK(2.6) + '/><path d="M4.6 19.4l-3 2.4"' + THICK(2.6) + '/>',
  abm: '<path d="M1.8 21.8a10.2 10.2 0 0 1 20.4 0"' + THICK(2.5) + '/><path d="M12 1.6c2 2 2.9 4.5 2.9 7.2V18H9.1V8.8c0-2.7.9-5.2 2.9-7.2zM8 13v4.4l-2.6 1.8v-3zM16 13v4.4l2.6 1.8v-3z"/>',
  ram: '<path d="M1.8 11.6C4.4 6 8 3.4 12.4 3.4c4 0 7.4 2 9.8 5.8"' + THICK(2.6) + '/><path d="M3.6 22.4v-4.8h12.8v4.8zM5.8 16.4l-1-3.6h7.4l1.6 3.6z"/><path d="M11.6 12.8l8-3.6"' + THICK(2.6) + '/>',
  veil: '<path d="M1 21.8C1 13.8 5.8 8 12 8s11 5.8 11 13.8zM5.6 19.2h12.8c-.7-4.6-3-7.6-6.4-7.6s-5.7 3-6.4 7.6z"/><path d="M12 1.4v3.4M3.4 4.8l2.4 2.8M20.6 4.8l-2.4 2.8"' + THICK(2.5) + '/>',
  // strikes
  missile: MISSILE,
  orbital: '<path d="M8.8 1h6.4v6.2H8.8zM.4 2.2h7v3.8h-7zM16.6 2.2h7v3.8h-7zM3 23l3.6-4 2.4 1.8 3-4.6 3 4.6 2.4-1.8L21 23z"/><path d="M12 9v6"' + THICK(3.4) + '/>',
  plasma: `<path d="${HOLE(15.4, 15.4, 7)}${HOLE(17.4, 13.2, 1.7)}"/><path d="M9.4 6.8L3.6 1.4M7 11.6L1.4 8M14 5.6l-2.6-4"${THICK(2.7)}/>`,
  // economy, support, intel
  houses: '<path d="M12 1.4l11.2 9.8h-2.8v11.2h-6v-6.2H9.6v6.2h-6V11.2H.8zM16.8 2.2h3v5.4l-3-2.6z"/>',
  power: '<path d="M6.2 1.2h3.2v5.6H6.2zM14.6 1.2h3.2v5.6h-3.2zM4 8.2h16v3.6a8 8 0 0 1-16 0z"/><path d="M12 19.6V23"' + THICK(3) + '/>',
  income: '<path d="M.4 21.6l2.2-7.2h7.2l1.6 7.2zM12.6 21.6l1.6-7.2h7.2l2.2 7.2zM6.2 12.6l2.2-7.2h7.2l2.2 7.2z"/>',
  trade: `<path d="M1 6.4h14.4v9.2H1zM4.4 2.6H12l1.6 2.6H2.8z${HOLE(5, 19.6, 3.1)}${HOLE(5, 19.6, 1.1)}${HOLE(12.6, 19.6, 3.1)}${HOLE(12.6, 19.6, 1.1)}"/><path d="M16.4 13.4h6"${THICK(2.6)}/>`,
  armory: '<path d="M.8 8.4h15v2.4c0 2.6-1.9 4.5-4.6 5v2.2h3.4v4.4H3.8V18H7v-2.2c-3.8-.6-6-3.4-6.2-7.4z"/>' + UP,
  drill: '<circle cx="10" cy="14.6" r="7"' + THICK(2.9) + '/><path d="M7.6 1.8h4.8v3.4H7.6z"/><path d="M10 14.6V10"' + THICK(2.5) + '/>' + UP,
  treasury: '<g transform="translate(-2.2 3.4) scale(.86)">' + COINS + '</g>' + UP,
  bastion: '<path d="M8.4 5l6.8 2.5v4.7c0 4.8-2.7 8.4-6.8 10.2-4.1-1.8-6.8-5.4-6.8-10.2V7.5zM8.4 8.4v10.4c2.4-1.4 3.9-3.6 3.9-6.6V9.8z"/>' + UP,
  navy: '<g transform="translate(-2.4 2.6) scale(.9)">' + ANCHOR + '</g>' + UP,
  spy: `<path d="M.8 10h22.4v2.8H.8zM6 9l1.3-6.2C7.5 1.6 8.6 1 9.7 1.4L12 2.2l2.3-.8c1.1-.4 2.2.2 2.4 1.4L18 9z${HOLE(6.8, 18, 3.9)}${HOLE(17.2, 18, 3.9)}"/><path d="M10 17.2h4"${THICK(2.2)}/>`,
  sat: '<g transform="rotate(-38 12 11)"><path d="M9.2 7.4h5.6v7.2H9.2zM.2 8.6h7.4v4.8H.2zM16.4 8.6h7.4v4.8h-7.4z"/></g><path d="M16 19.2a5.6 5.6 0 0 0 3.8-3.8M16.8 23a9.4 9.4 0 0 0 6.4-6.4"' + THICK(2.2) + '/>',
  // the sea: an anchor for the tab, then what each yard launches
  sea: ANCHOR,
  warship: HULL + '<path d="M6.4 13V8.8h2.4V5.2h4.4v3.6h2.4V13zM16.8 9.6h6.6v2.6h-6.6z"/><path d="M11 5V1.4"' + THICK(2.2) + '/>',
  shiparty: HULL + '<path d="M3.4 13V9h7l2 4z"/><path d="M8.6 9.6l10.4-7"' + THICK(3.2) + '/>',
  sub: `<path d="M.6 15c0-2.8 2.8-4.8 6.4-4.8h10c3.6 0 6.4 2 6.4 4.8s-2.8 4.8-6.4 4.8H7C3.4 19.8.6 17.8.6 15z${HOLE(7, 15, 1.4)}${HOLE(12, 15, 1.4)}${HOLE(17, 15, 1.4)}M8 9l.8-4h5.6l1.4 4z"/><path d="M11.4 5V1.6h3.2"${THICK(2.2)}/>`,
  fishing: `<path d="M.8 12c2.8-4.8 6.8-7.2 10.8-7.2 3.2 0 5.8 1.6 7.6 4.6l4.2-3.6v12.4l-4.2-3.6c-1.8 3-4.4 4.6-7.6 4.6-4 0-8-2.4-10.8-7.2z${HOLE(6.8, 10.8, 1.4)}"/>`,
  // line works: a ditch, a manned post, a trap, a ward
  ditch: '<path d="M.6 6h6.8l2.4 8.6h4.4L16.6 6h6.8v15.6H.6z"/>',
  post: '<path d="M.6 22.2c2-5.8 6-8.2 11.4-8.2s9.4 2.4 11.4 8.2zM4.8 14.6V6.2l2-3.2 2 3.2v7zM10 12.6V4.2L12 1l2 3.2v8.4zM15.2 13.2v-7l2-3.2 2 3.2v8.4z"/>',
  trap: '<path d="M.6 21.8L4.6 8l4 13.8zM7.8 21.8L12 4.4l4.2 17.4zM15.4 21.8l4-13.8 4 13.8z"/>',
  ward: '<path d="M9.4 22.8V9.4L12 3.4l2.6 6v13.4z"/><path d="M5 17a9.4 9.4 0 0 1 0-11M19 17a9.4 9.4 0 0 0 0-11"' + THICK(2.6) + '/>'
};
const isArty = w => !!(w && (w.minRange || (w.splash && w.range >= 250)));
// What a unit fights with, as an icon key: its weapon decides (a bow, a pike, a rifle, an anti-tank rocket...), then what it is
// (a tank, a walker, a rider, a plane). The races' later units borrow Humanity looks, so the weapon is the surer guide.
function unitIcon(U) {
  const ws = U.weapons || [], w = ws[0], nm = (w && w.name || '').toLowerCase(), ranged = ws.filter(x => !x.melee && x.spell !== 'emp');
  if (U.scout) return 'scout';
  if (U.cls === 'sub') return 'sub'; // the sea (PR 96)
  if (U.cls === 'ship') return !ranged.length ? 'fishing' : ranged.some(isArty) ? 'shiparty' : 'warship';
  if (/ballista/i.test(U.name)) return 'xbow';
  if (U.escort || (w && w.airOnly && !U.fly)) return 'aa';
  if (U.fly) return w && w.airOnly ? 'fighter' : U.look === 'heli' ? 'heli' : U.look === 'airship' ? 'airship' : 'bomber';
  if (ws.some(x => x.spell === 'root')) return 'thorn';
  if (ws.some(x => x.spell)) return 'mage';
  if (ranged.some(isArty)) return U.cls === 'veh' || U.cls === 'arm' ? 'arty' : ranged.some(x => isArty(x) && x.splash) ? 'mortar' : 'xbow'; // a bolt engine is a great crossbow
  if (U.cls === 'cav') return 'cav';
  if (U.cls === 'arm' || U.cls === 'veh') return U.look === 'sepulchre' ? 'walker' : 'tank';
  if (!ranged.length) { // hand to hand
    if (/spear|pike|glaive|halberd|lance/.test(nm)) return 'spear';
    if (/axe|cleaver|hatchet/.test(nm)) return 'axe';
    if (/maul|hammer|club|drill/.test(nm)) return 'hammer';
    return 'sword';
  }
  const r = ranged[0], rn = r.name.toLowerCase();
  if (/crossbow|arbalest/.test(rn)) return 'xbow';
  if (/bow/.test(rn)) return 'bow';
  if (/javelin/.test(rn)) return 'javelin';
  if (/grenade|bombs/.test(rn) || U.look === 'grenadier') return 'grenade';
  if (U.look === 'mg' || U.look === 'litany' || /gatling|machine|repeater|volley/.test(rn)) return 'mg';
  if (r.type === 'pen' || U.look === 'bazooka' || U.look === 'atgm' || U.look === 'lance') return U.look === 'fieldgun' ? 'cannon' : 'rocket';
  return 'rifle';
}
// pick an icon that says what the building fields, fires or does
function iconKey(d) {
  if (d.special === 'heal' || d.special === 'aura') return d.special;
  if (d.unit && S.UNITS[d.unit]) { const U = S.UNITS[d.unit]; return d.cat === 'strike' ? 'bomber' : unitIcon(U); }
  if (d.faith) return 'faith'; // temple, church, cathedral, basilica
  if (d.war) return 'war'; // war council ... strategy conclave
  if (d.cat === 'defense') {
    if (d.shield) return 'veil';
    if (d.abm) return 'abm';
    if (d.ram) return 'ram';
    if (d.fort) return 'fort';
    const w = d.weapons && d.weapons[0];
    if (d.arty) return d.age === 1 ? 'catapult' : 'howitzer';
    if (w && w.airOnly) return 'aa';
    if (w && w.type === 'pen') return 'turret';
    return d.age <= 2 ? 'tower' : 'bunker';
  }
  if (d.line) return d.ward ? 'ward' : d.line; // line works: ditch, post, trap, ward
  if (d.strike) return d.strike.kind === 'icbm' ? 'missile' : d.strike.kind === 'orbital' ? 'orbital' : d.strike.kind === 'plasma' ? 'plasma' : 'strike';
  if (d.family) return { armory: 'armory', drill: 'drill', treasury: 'treasury', bastion: 'bastion', navy: 'navy' }[d.family] || 'support';
  if (d.cat === 'intel') return d.spy ? 'spy' : d.sat ? 'sat' : 'intel';
  if (d.cat === 'econ') return d.trade ? 'trade' : d.supply ? (d.age <= 2 ? 'houses' : 'power') : 'income';
  return d.cat;
}
const icon = (c, col) => `<svg viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd"${col ? ` style="color:${col}"` : ''} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[c] || ICON.support}</svg>`;
// The emblem of a perk or a hero upgrade: a sign in raised gold (assets/ui/emblems.webp, baked by tools/ui-art/emblems.js: the same
// order there), and which one each has. medal(k): the sign on its enamel medallion, own: in a gold hoop, else silver.
const EMBLEMS = ['heart', 'spawner', 'bullets', 'horn', 'split', 'spyglass', 'defense', 'boot', 'heal', 'cav', 'helmet', 'fighter', 'howitzer', 'catapult', 'anvil', 'aura',
  'shieldstar', 'crown', 'wall', 'cannon', 'target', 'aa', 'fort', 'hammer', 'econ', 'people', 'trade', 'support', 'book', 'bag', 'chest', 'drill', 'special', 'axe', 'mine', 'veil', 'intel', 'drop', 'sword', 'houses'];
const EMBLEM_OF = { drill: 'heart', edge: 'spawner', volley: 'bullets', muster: 'horn', pierce: 'split', sight: 'spyglass', plate: 'defense', swift: 'boot', medics: 'heal', mounted: 'cav', foot: 'helmet', wings: 'fighter', spotters: 'howitzer', siege: 'catapult',
  forge: 'anvil', leader: 'aura', guard: 'shieldstar', crown: 'crown', masons: 'wall', gunnery: 'cannon', ranges: 'target', skywatch: 'aa', citadel: 'fort', guild: 'hammer', economy: 'econ', reserves: 'people', caravans: 'trade', quarter: 'support', academy: 'book', scavenge: 'bag', plunder: 'chest',
  a_radius: 'aura', a_dmg: 'spawner', a_dr: 'defense', a_regen: 'heal', a_rof: 'drill', a_pen: 'split', a_spd: 'boot', a_guard: 'shieldstar', a_rally: 'horn', a_calm: 'helmet', a_dread: 'intel', a_last: 'people', a_exalt: 'special',
  c_hp: 'heart', c_dmg: 'axe', c_pen: 'split', c_rof: 'bullets', c_armor: 'defense', c_range: 'target', c_speed: 'boot', c_siege: 'wall', c_thorns: 'mine', c_leech: 'drop', c_bulwark: 'veil', c_stand: 'fort', c_unstop: 'cav', c_wide: 'sword', c_undying: 'special', c_terror: 'intel', c_legend: 'crown' };
const emblemAt = s => { const i = Math.max(0, EMBLEMS.indexOf(s)); return `<span class="emb" style="--c:${i % 8};--r:${i >> 3}"></span>`; };
const emblem = k => emblemAt(EMBLEM_OF[k] || 'special');
// (the enamel says what kind of help it is: 0 blue guards, 1 copper hits, 2 violet leads, 3 teal sees and moves, 4 green heals and earns, 5 red stands or storms, 6 amber quickens; 7 an empty setting)
const MEDAL_COL = { drill: 5, edge: 1, volley: 6, muster: 2, pierce: 1, sight: 3, plate: 0, swift: 6, medics: 4, mounted: 1, foot: 0, wings: 3, spotters: 2, siege: 5, forge: 1, leader: 5, guard: 0, crown: 2, masons: 1, gunnery: 5, ranges: 3, skywatch: 2, citadel: 0, guild: 6,
  economy: 4, reserves: 0, caravans: 1, quarter: 3, academy: 2, scavenge: 5, plunder: 6, a_radius: 5, a_dmg: 1, a_dr: 0, a_regen: 4, a_rof: 6, a_pen: 1, a_spd: 3, a_guard: 0, a_rally: 6, a_calm: 3, a_dread: 5, a_last: 2, a_exalt: 2,
  c_hp: 5, c_dmg: 1, c_pen: 1, c_rof: 6, c_armor: 0, c_range: 3, c_speed: 3, c_siege: 5, c_thorns: 4, c_leech: 5, c_bulwark: 0, c_stand: 1, c_unstop: 6, c_wide: 1, c_undying: 4, c_terror: 2, c_legend: 2 };
const medalCol = k => k in MEDAL_COL ? MEDAL_COL[k] : 7;
const medal = (k, own) => `<span class="mdl${own ? ' own' : ''}" style="--t:${medalCol(k)}">${k ? emblem(k) : ''}</span>`;
const AGE_COL = ['', '#d8b26a', '#d99a62', '#b9c27a', '#8fc0d8', '#d49be8'];
// The enamel behind a building's emblem says what kind of thing it is: blue shoots, copper fights hand to hand, green helps,
// violet casts, gold earns, red strikes from afar, grey stands and guards.
function emblemKind(d) {
  if (d.cat === 'strike') return 'far';
  if (d.unit && S.UNITS[d.unit]) { const w = (S.UNITS[d.unit].weapons || []).filter(x => S.MATRIX[x.type])[0]; return d.special === 'heal' || d.special === 'aura' || !w ? d.fishing ? 'pay' : 'aid' : w.spell ? 'cast' : w.melee ? 'mel' : 'rng'; }
  return d.cat === 'defense' && !d.shield && !d.abm && !d.ram ? 'rng' : d.cat === 'econ' ? 'pay' : d.cat === 'support' || d.shield || d.abm || d.ram ? 'aid' : d.cat === 'intel' ? 'cast' : '';
}

// ---------- portraits ----------
// The painted picture of every building and unit, baked from the game's own models (tools/ui-art/portraits.js): one sheet a race
// and Age, assets/ui/portraits/human1.webp and so on, and assets/ui/portraits.json says which cell is whose. A building that sends
// out units shows the unit. portrait(key, race, size) gives the markup; key: a building, a unit or 'hq'; size in CSS px, or none
// where a style sheet sets it. Any <span class="portrait" data-portrait="key" data-race="elf" data-age="3"> that comes into the
// page, whoever wrote it, is filled as well (race and Age can be left out: mine). What stands in it, the icon, shows until then.
const FACES = { ix: null, img: new Map(), by: new Map() };
function faceOf(key, race, age) { // { name, i, n } of its cell: sheet, place, how many there are
  const ix = FACES.ix; if (!ix) return null; if (!key || key === 'null') key = 'hq'; // (an HQ has no key in the game)
  const me = g && g.players && g.players[MEP], id = [key, race, age, me && me.race, me && me.age].join(); if (FACES.by.has(id)) return FACES.by.get(id);
  const d = S.BUILDINGS[key], U = d ? null : S.UNITS[key], x = d || U; race = x && x.race || race || me && S.raceOf(me) || 'human'; age = x ? x.age : age || me && me.age || 1;
  const find = r => { const name = r + age, l = ix.sheets[name]; if (!l) return null; let i = l.indexOf(key); if (i < 0 && U) i = l.findIndex(k => S.BUILDINGS[k] && S.BUILDINGS[k].unit === key); return i < 0 ? null : { name, i, n: l.length }; };
  const f = find(race) || find('human') || find('dwarf'); FACES.by.set(id, f); return f; // (the Trade hall is a dwarf's in every Age)
}
function faceSheet(name) { // its picture: true once it can be drawn (one that didn't come is asked for again later)
  let q = FACES.img.get(name);
  if (!q) { q = { im: new Image(), ok: false }; FACES.img.set(name, q); q.im.onload = () => { q.ok = true; fillFaces(document); }; q.im.onerror = () => setTimeout(() => FACES.img.delete(name), 8000); q.im.src = `assets/ui/portraits/${name}.webp`; }
  return q.ok;
}
const faceCss = f => { const c = FACES.ix.cols, r = Math.ceil(f.n / c), x = f.i % c, y = Math.floor(f.i / c); return `background:url(assets/ui/portraits/${f.name}.webp) ${c > 1 ? +(x / (c - 1) * 100).toFixed(3) : 0}% ${r > 1 ? +(y / (r - 1) * 100).toFixed(3) : 0}%/${c * 100}% ${r * 100}% no-repeat`; };
function fillFaces(root) {
  if (!FACES.ix) return;
  const one = el => { const f = faceOf(el.dataset.portrait, el.dataset.race, +el.dataset.age || 0); if (!f || !faceSheet(f.name)) return; const z = el.style.width; el.style.cssText = faceCss(f) + (z ? `;width:${z};height:${z}` : ''); el.classList.add('on'); };
  if (root.matches && root.matches('.portrait[data-portrait]:not(.on)')) one(root);
  root.querySelectorAll('.portrait[data-portrait]:not(.on)').forEach(one);
}
function portrait(key, race, size, age) {
  const d = S.BUILDINGS[key], U = S.UNITS[key], f = faceOf(key, race, age), on = f && faceSheet(f.name), css = (on ? faceCss(f) : '') + (size ? `;width:${size}px;height:${size}px` : '');
  return `<span class="portrait${on ? ' on' : ''}" data-portrait="${key}"${race ? ` data-race="${race}"` : ''}${age ? ` data-age="${age}"` : ''}${css ? ` style="${css}"` : ''}>${icon(d ? iconKey(d) : U ? unitIcon(U) : 'fort', AGE_COL[(d || U || {}).age || age || 1])}</span>`;
}
fetch('assets/ui/portraits.json').then(r => r.ok ? r.json() : null).then(ix => { if (!ix || !ix.sheets) return; FACES.ix = ix; FACES.by.clear(); fillFaces(document); renderBuildBar(true); }).catch(() => { /* no portraits: the icons stay */ });
new MutationObserver(l => { if (FACES.ix) for (const m of l) for (const n of m.addedNodes) if (n.nodeType === 1 && (n.firstElementChild || n.dataset.portrait)) fillFaces(n); }).observe(document.body, { childList: true, subtree: true });

// ---------- build bar: pick a building, then click anywhere on your land (Shift keeps placing) ----------
const CAT_SHORT = { spawner: 'Units', special: 'Specialists', defense: 'Defenses', wall: 'Walls', intel: 'Intel', support: 'Support', econ: 'Economy', mine: 'Mines', strike: 'Strikes', sea: 'Sea' };
// The tabs in groups, each group next to each other (GEP 2026-12-21: "line them up in groups, for example units, specialists and
// sea will be next to each other, then the rest"): the army, then the defenses, then the base, then strikes. A race or map with
// none of a tab (no Sea inland) leaves it out; the keys go by place, five on each row of letters (GEP 2026-12-23: "q,w,e,r,t as
// they already are, and then a,s,d,f,g").
const TAB_GROUPS = [['spawner', 'special', 'sea'], ['defense', 'wall', 'mine'], ['econ', 'support', 'intel'], ['strike']];
const CAT_ORDER = TAB_GROUPS.flat();
const TAB_KEYS = 'QWERTASDFG';
const CAT = { sea: 'Sea buildings, on the shore with their quay at the water: fishing, warships, submarines, support ships and harbor forts', wall: 'Walls (block the lane until destroyed)', strike: 'Strategic strikes (hit the enemy base, or any spot you mark)', spawner: 'Units', special: 'Specialists: healers, banner bearers and mages', intel: 'Scouting and intel', defense: 'Defenses', mine: 'Mines (placed in the lane)', support: 'Support', econ: 'Economy' };
let barTab = 'spawner', barKey = '';
// healer, banner and mage buildings are spawners, but get a tab of their own
const catOf = d => d.sea ? 'sea' : d.special ? 'special' : d.cat; // sea buildings: a tab of their own (GEP 2026-12-19)
const ofCat = (c, age) => Object.keys(S.BUILDINGS).filter(k => { const d = S.BUILDINGS[k]; return catOf(d) === c && (!(d.sea || d.coast) || S.HAS_SEA) && (d.age === age || (d.anyAge && d.age < age)) && (!S.raceOk || !g || S.raceOk(g.players[MEP], d)); }); // my race's own and the shared ones
function barCats(age) { return CAT_ORDER.filter(c => ofCat(c, age).length); } // the tabs with something to build in this Age

// Fixed places on the bar (GEP 2026-12-20: "make sure the building icons retain their position when a new age comes, and new
// buildings are put the left/or under"). A building keeps the slot its line had in Age 1: when a new Age comes, its next-Age
// version (def.next, the one a refit turns it into) takes that slot over. A building that nothing on the bar leads to takes
// the first slot after the last one, so when a row is full it goes on in the row under it. A line that ends, or that joins
// another line (two Gunpowder halls both lead to the Mortar pit), leaves its slot empty, so nothing to the right of it moves.
// The slots of an Age are worked out from Age 1 on, so they are the same whenever a player gets there.
const slotMemo = new Map();
const slotId = (c, age) => (g ? S.raceOf(g.players[MEP]) : '') + (S.HAS_SEA ? '+sea' : '') + ':' + c + ':' + age;
function slotsOf(c, age) {
  const id = slotId(c, age);
  if (slotMemo.has(id)) return slotMemo.get(id);
  let slots = [];
  for (let a = 1; a <= age; a++) {
    const now = new Set(ofCat(c, a)), took = new Set();
    slots = slots.map(k => { let n = k; while (n && !now.has(n)) n = S.BUILDINGS[n].next; if (!n || took.has(n)) return null; took.add(n); return n; });
    for (const k of now) if (!took.has(k)) { slots.push(k); took.add(k); }
  }
  slotMemo.set(id, slots);
  return slots;
}
// The rest of a tab's row (critic, 2026-12-26: "seven to ten empty black slots look unfinished"): the building that will stand in each
// place later and the Age it comes with, [[key, Age]...] from the first free place on. Shown as dim silhouettes (soonDraw).
const soonOf = (c, age) => { const out = [], n = slotsOf(c, age).length; for (let a = age + 1; a <= S.MAX_AGE; a++) slotsOf(c, a).forEach((k, i) => { if (i >= n && k && !out[i - n]) out[i - n] = [k, a]; }); return out; };
// How many of a building the player has (GEP 2026-12-21: "the player can see how many he has already built, both on the mouse
// over tooltip and straight up in the interface, on the icon of the building itself"). Its whole line counts: the older Ages'
// versions too (an upgrade to the Age turns them into this one), finished or still going up. Support buildings, the temple and
// the one-per-player buildings come one of each: their count reads 1/1 and the button stays shut until that one is lost or sold.
const lineMemo = new Map();
function lineOf(k) { // the keys that are k or lead to it (def.next)
  let l = lineMemo.get(k);
  if (!l) { l = new Set(); for (const x in S.BUILDINGS) for (let n = x; n; n = S.BUILDINGS[n].next) if (n === k) { l.add(x); break; } lineMemo.set(k, l); }
  return l;
}
const oneOnly = d => !!(d.family || d.faith || d.war || d.one);
function myCounts() { // key -> [built, still going up] for my buildings; mines by key
  const c = new Map(), add = (k, cons) => { const v = c.get(k) || [0, 0]; v[0]++; if (cons) v[1]++; c.set(k, v); };
  for (const b of g.buildings) if (b.alive && !b.hq && mine(b)) add(b.key, b.cons != null);
  for (const m of g.mines) if (m.alive && mine(m)) add(m.key, false);
  return c;
}
function haveOf(k, cnt) { // { n, cons, by: [[key, count]...] } over k's line
  const r = { n: 0, cons: 0, by: [] };
  for (const x of S.BUILDINGS[k].cat === 'mine' ? [k] : lineOf(k)) { const v = (cnt || myCounts()).get(x); if (v) { r.n += v[0]; r.cons += v[1]; r.by.push([x, v[0]]); } }
  return r;
}
// The tabs are fixed as well: every tab this race gets in any Age, in the same place all match. One with nothing to build in
// this Age (Strikes before Age 3) is shown locked, so no tab moves and every tab keeps its key.
const tabFrom = (c, age) => { for (let a = age + 1; a <= S.MAX_AGE; a++) if (ofCat(c, a).length) return a; return 0; }; // the Age a locked tab opens in
const barTabs = () => { const id = slotId('tabs', 0); if (!slotMemo.has(id)) slotMemo.set(id, CAT_ORDER.filter(c => tabFrom(c, 0))); return slotMemo.get(id); };
const tabGroups = tabs => TAB_GROUPS.map(gr => gr.filter(c => tabs.includes(c))).filter(gr => gr.length); // the shown tabs, by group
// The bar is one panel of the same size all match: as wide as the longest row any tab gets by the last Age (or as the tabs, if
// that is wider), with as many rows as that row needs in this window, so neither a new Age, a new tab nor Material moves a
// button. In a narrow window the slots shrink down to BAR_MIN before a row goes under. Right of it, the minimap if there is one,
// left of it the list of my buildings: the bar sits in the middle of the window, and moves aside when one of the two needs more
// room than that leaves (mmRoom, blRoom).
// GEP 2026-12-21: "reduce by half the box where the buildings are located so it covers less of the screen": slots 68 x 70 (were
// 96 x 100), and 58 x 60 in a small window (900 px wide or 760 px high and under; were 78 x 90). Every tab gets the same width
// (--tabw): the bar's width shared out evenly, and never less than the longest tab name needs. When the tabs will not fit in one
// row, their names get smaller ('small'), and if they still will not, whole groups go on in a row under.
const BAR_SLOT = [68, 58], BAR_ROW = [70, 60], BAR_MIN = [56, 50], BAR = { cols: 0, rows: 0, slot: 0, want: 0, own: 0, tab: 0, mm: 0, bl: 0, side: false }; // want: its own width, before a narrow window squeezes it; own: the same with this window's size of cards and tabs; mm, bl: the room left for the minimap and for my buildings; side: whether this window has room for my buildings beside the bar
function tabMinOf(tb) { // the widest tab's own width: its whole name (scrollWidth, even where it is cut), the icon, the padding
  let m = 60;
  for (const t of tb.querySelectorAll('.tabb')) { const ct = getComputedStyle(t), px = k => parseFloat(ct[k]) || 0, ic = t.querySelector('svg');
    m = Math.max(m, Math.ceil(px('paddingLeft') + px('paddingRight') + px('borderLeftWidth') + px('borderRightWidth') + (ic ? ic.getBoundingClientRect().width + px('columnGap') : 0) + t.lastElementChild.scrollWidth + 1)); } // (+ 1: scrollWidth leaves out what a name has over a whole pixel, and that much too little cuts it)
  return m;
}
function barFit() {
  const bb = $('buildbar'), bt = $('bbtns'), tb = $('btabs');
  if (!g || g.mode !== 'match' || bb.hidden || !bt.isConnected) return;
  const vw = document.documentElement.clientWidth, cs = getComputedStyle(bt), ts = getComputedStyle(tb);
  const gap = parseFloat(cs.columnGap) || 0, padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
  const edge = bb.offsetWidth - bb.clientWidth, tabs = barTabs(), groups = tabGroups(tabs), most = Math.max(1, ...tabs.map(c => slotsOf(c, S.MAX_AGE).length));
  const g0 = tb.querySelector('.tgrp'), inGap = g0 ? parseFloat(getComputedStyle(g0).columnGap) || 0 : 3; // between tabs of a group; ts.columnGap between groups
  const tall = bb.offsetHeight; // (before 'small' comes off to measure the tabs: it changes the height)
  const tabsFix = (tabs.length - groups.length) * inGap + (groups.length - 1) * (parseFloat(ts.columnGap) || 0) + parseFloat(ts.paddingLeft) + parseFloat(ts.paddingRight);
  bb.classList.remove('small');
  const tabsW = tabs.length * tabMinOf(tb) + tabsFix; // (the tabs at their own size: what the minimap makes room for, BAR.want)
  const row = s => most * (BAR_SLOT[+s] + gap) - gap + padX, low = vw <= 900 || window.innerHeight <= 760; // the longest row, of big slots or small ones
  const own = s => { bb.classList.toggle('small', s); return Math.round(Math.max(s ? tabs.length * tabMinOf(tb) + tabsFix : tabsW, row(s)) + edge); }; // the bar's own width with big cards and tabs, or with small ones
  let small = low || blTight(vw - own(false)); BAR.own = own(small); BAR.side = blWide(vw, tall) > 0;
  if (small && !low && (blFold || !BAR.side)) { small = false; BAR.own = own(false); } // (small cards only for a list that stands open beside them)
  const big = BAR_SLOT[+small], want = row(small); BAR.want = Math.round(Math.max(tabsW, want) + edge);
  BAR.bl = blRoom(vw, tall); BAR.mm = mmRoom(vw, tall); const left = 12 + BAR.bl, right = 12 + BAR.mm, room = Math.max(200, vw - left - right); // left, right: what stays free of the bar at the two sides of the window
  let slot = big, cols = most;
  if (want + edge > room) { // squeeze the slots to keep one row; past BAR_MIN, the row goes on under, at full size
    slot = Math.floor((room - edge - padX + gap) / most - gap); if (slot < BAR_MIN[+small]) slot = big;
    cols = Math.max(1, Math.min(most, Math.floor((room - edge - padX + gap) / (slot + gap))));
  }
  const smallTabs = small || tabsW + edge > room; bb.classList.toggle('small', smallTabs);
  const tabMin = smallTabs ? tabMinOf(tb) : (tabsW - tabsFix) / Math.max(1, tabs.length);
  const w = Math.min(room, Math.max(tabs.length * tabMin + tabsFix, cols * (slot + gap) - gap + padX) + edge), mid = (vw - w) / 2, shift = Math.round(Math.max(right - mid, Math.min(0, mid - left))); // shift: how far it moves left of the middle (below 0: right of it)
  const tab = Math.max(tabMin, Math.floor((w - edge - tabsFix) / Math.max(1, tabs.length))); // all the same width
  BAR.cols = cols; BAR.rows = Math.ceil(most / cols); BAR.slot = slot; BAR.tab = tab;
  const set = (el, k, v) => { if (el.style.getPropertyValue(k) !== v) el.style.setProperty(k, v); };
  set(bt, '--slot', slot + 'px'); set(bt, '--row', (slot < BAR_SLOT[0] - 4 ? BAR_ROW[1] : BAR_ROW[0]) + 'px'); set(bt, '--cols', String(cols)); set(bt, '--rows', String(BAR.rows));
  set(tb, '--tabw', tab + 'px'); set(bb, 'width', Math.round(w) + 'px'); set(bb, 'margin-left', shift ? -shift + 'px' : ''); blPlace(true);
  bb.classList.toggle('tight', slot < BAR_SLOT[0] - 4);
  soonDraw();
}
// What lies under the cards of the open tab: places that fill in a later Age show that building's portrait as a silhouette with the
// Age's numeral, and what this tab never uses is closed with a plate. A layer of its own (#bsoon) over the tray: nothing in it is
// a button, no key or focus reaches it, and #bbtns holds the real cards only.
const LID = { spawner: 'Each building sends its soldiers out on its own, all match long.', special: 'Healers, banner bearers and mages march with your army and make it last.', sea: 'Yards stand at the water: their ships hold the coast beside your army.',
  defense: 'Towers and guns hold your base, as far as they reach. Guns need eyes: scout for them.', wall: 'Walls stop the enemy at your build line. Drag to lay a whole line.', mine: 'Mines go straight into the lane and wait there for the first enemy.',
  econ: 'Material pays for everything you build; Manpower, and later Energy, keeps it working.', support: 'One of each, for your whole side. Upgrade them and choose their doctrines.', intel: 'What your side sees, your guns can hit.', strike: 'They hit any spot on the map, from inside your base.' };
function soonDraw() {
  const bt = $('bbtns'), P = g && g.players[MEP]; if (!P || !barTab) return;
  let el = $('bsoon'); if (!el) { el = document.createElement('div'); el.id = 'bsoon'; el.setAttribute('aria-hidden', 'true'); $('buildbar').appendChild(el); }
  const { cols, rows, slot } = BAR, key = [slotId(barTab, P.age), cols, rows, slot].join('|'); if (el.dataset.k === key) return;
  if (FACES.ix && soonDraw.n < 12 && !faceSheet(S.raceOf(P) + P.age)) { soonDraw.n++; clearTimeout(soonDraw.t); soonDraw.t = setTimeout(soonDraw, 250); return; } // (the cards' own pictures first: these are of other Ages)
  el.dataset.k = key; el.style.cssText = bt.style.cssText;
  const at = i => `grid-area:${Math.floor(i / cols) + 1}/${i % cols + 1}`, n = slotsOf(barTab, P.age).length, soon = soonOf(barTab, P.age), R = S.raceOf(P);
  let h = soon.map(([k, a], i) => `<span class="soon${a === P.age + 1 ? ' nx' : ''}" data-soon="${k}" style="${at(n + i)}" title="Comes in Age ${a}: ${esc(S.BUILDINGS[k].name)}">${portrait(k, R)}<i class="fr"></i><b>${ROMAN[a]}</b></span>`).join('');
  for (let r = 0, i = n + soon.length; r < rows; r++) { const from = Math.max(i, r * cols), to = (r + 1) * cols; if (from < to) h += `<span class="lid" style="${at(from)}/auto/span ${to - from}">${to - from > 1 ? icon(barTab) : ''}${to - from > 3 ? `<span><b>${CAT_SHORT[barTab]}</b><small>${LID[barTab] || ''}</small></span>` : ''}</span>`; }
  el.innerHTML = h; reliefs();
}
soonDraw.n = 0;
// A card of a later Age is an engraving, not a black hole and not a lump (critics, 2026-12-26: "seven dead black cards", 2026-12-27: "bronze
// lumps"): the unit's own outline cut into the dark plate, crisp, its forms just readable on the floor of the cut, and light along the wall
// that looks up at it (the upper left, as on all the metal here). The outline is what differs from the painted backdrop (portraits.py LOOKS:
// its colours are known) and has some grain of its own, which the haze under a machine has not. Worked out once a building, a millisecond at
// a time between the frames; until then, and where a picture may not be read, the dim portrait stands there.
const RELIEF = { by: new Map(), bg: new Map(), t: 0, far: false, work: null,
  looks: { human: [[17, 11, 7], [163, 113, 58], [201, 138, 69]], orc: [[14, 7, 6], [148, 69, 42], [192, 106, 42]], elf: [[5, 15, 17], [47, 127, 116], [143, 174, 90]], dwarf: [[6, 10, 18], [69, 102, 148], [122, 140, 171]] },
  plate: [78, 97, 128], cut: [7, 9, 14], form: [46, 58, 80], lit: [236, 210, 156] };
function* strike(f, id) { // one plate, a canvas of 128 x 128, in short steps
  const N = 128, n = N * N, c = document.createElement('canvas'); c.width = c.height = N; const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(FACES.img.get(f.name).im, f.i % FACES.ix.cols * N, Math.floor(f.i / FACES.ix.cols) * N, N, N, 0, 0, N, N); yield;
  const im = x.getImageData(0, 0, N, N), d = im.data, look = RELIEF.looks[f.name.slice(0, -1)] || RELIEF.looks.human, lin = v => Math.pow(v / 255, 2.2), st = (a, b, v) => { v = Math.max(0, Math.min(1, (v - a) / (b - a))); return v * v * (3 - 2 * v); };
  let bg = RELIEF.bg.get(look); // the backdrop as the portraits have it: a glow behind the figure, a haze low down
  yield; if (!bg) { bg = new Float32Array(n * 3); for (let j = 0; j < n; j++) { if (!(j & 2047)) yield; const u = j % N / (N - 1), v = (j / N | 0) / (N - 1), gl = Math.pow(Math.max(0, 1 - Math.hypot((u - 0.5) * 1.02, v - 0.4) / 0.78), 1.6) * 0.7, hz = st(0.45, 0.95, v) * Math.max(0, 1 - Math.abs(u - 0.5) / 0.62) * 0.1; for (let q = 0; q < 3; q++) bg[j * 3 + q] = Math.pow(lin(look[0][q]) + lin(look[1][q]) * gl + lin(look[2][q]) * hz, 1 / 2.2); } RELIEF.bg.set(look, bg); }
  const F = () => new Float32Array(n), pass = (a, o, r, step, line) => { const w = 1 / (2 * r + 1), e = (N - 1) * step; for (let l = 0; l < N; l++) { const at = l * line; let sum = a[at] * (r + 1); for (let i = 1; i <= r; i++) sum += a[at + i * step]; for (let i = 0; i < N; i++) { o[at + i * step] = sum * w; sum += a[at + Math.min(e, (i + r + 1) * step)] - a[at + Math.max(0, (i - r) * step)]; } } };
  const box = (a, r) => { const t = F(), o = F(); pass(a, t, r, 1, N); pass(t, o, r, N, 1); return o; };
  const slope = (a, j) => { const X = j % N, y = j - X; return [(a[y + Math.min(N - 1, X + 1)] - a[y + Math.max(0, X - 1)]), (a[Math.min(n - N, y + N) + X] - a[Math.max(0, y - N) + X])]; };
  const L = F(), D = F(), G = F(), m = F();
  for (let j = 0; j < n; j++) { if (!(j & 4095)) yield; const r = d[j * 4] / 255, e = d[j * 4 + 1] / 255, b = d[j * 4 + 2] / 255; L[j] = r * 0.3 + e * 0.55 + b * 0.15; D[j] = Math.max(Math.abs(r - bg[j * 3]), Math.abs(e - bg[j * 3 + 1]), Math.abs(b - bg[j * 3 + 2])); }
  for (let j = 0; j < n; j++) { if (!(j & 4095)) yield; const [gx, gy] = slope(L, j); G[j] = Math.hypot(gx, gy); }
  yield; const near = box(G, 1); yield; const wide = box(box(G, 2), 2); yield;
  for (let j = 0; j < n; j++) m[j] = Math.max(st(0.25, 0.4, D[j]) * st(0.012, 0.03, wide[j]), st(0.07, 0.13, D[j]) * st(0.05, 0.11, near[j]));
  for (let i = 0; i < N; i++) for (const k of [0, 1]) { m[i * N + k] = m[i * N + 2]; m[i * N + N - 1 - k] = m[i * N + N - 3]; } // (the sheet's cells touch: their first pixels are half the neighbour's)
  for (let X = 0; X < N; X++) { m[X] = m[N + X] = 0; m[n - N + X] = m[n - 2 * N + X] = m[n - 3 * N + X]; }
  // what the outside cannot reach belongs to the figure; a wide gap, between the ropes of an airship, stays open
  yield; const m1 = box(m, 1), out = new Uint8Array(n), todo = [], go = j => { if (!out[j] && m1[j] <= 0.42) { out[j] = 1; todo.push(j); } };
  for (let i = 0; i < N; i++) { go(i); go(i * N); go(i * N + N - 1); }
  while (todo.length) { const j = todo.pop(), X = j % N; if (X) go(j - 1); if (X < N - 1) go(j + 1); if (j >= N) go(j - N); if (j < n - N) go(j + N); }
  yield; const hole = F(); for (let j = 0; j < n; j++) hole[j] = !out[j] && m1[j] <= 0.42 ? 1 : 0;
  const gap = box(hole, 2); for (let j = 0; j < n; j++) gap[j] = gap[j] > 0.8 ? 1 : 0;
  yield; const open = box(gap, 2), on = F(); for (let j = 0; j < n; j++) on[j] = st(0.34, 0.62, Math.max(m1[j], open[j] > 0.02 ? 0 : hole[j]));
  yield; const lone = box(on, 4); for (let j = 0; j < n; j++) on[j] *= st(0.12, 0.3, lone[j]); // (crumbs go, and the outline is drawn with one stroke)
  yield; const line = box(box(on, 1), 1); for (let j = 0; j < n; j++) on[j] = st(0.3, 0.66, line[j]);
  yield; const soft = box(on, 1), L1 = box(L, 1); yield; const L2 = box(box(L, 2), 2), off = F(); yield; for (let j = 0; j < n; j++) off[j] = 1 - on[j]; const deep = box(box(off, 2), 2);
  const { plate, cut, form, lit } = RELIEF;
  for (let j = 0; j < n; j++) {
    if (!(j & 2047)) yield;
    const X = j % N, Y = j / N | 0, u = X / (N - 1), v = Y / (N - 1), [gx, gy] = slope(soft, j), e = Math.hypot(gx, gy) / 2, edge = Math.min(1, e * 3.6), up = e > 1e-4 ? -(gx * 0.58 + gy * 0.81) / (2 * e) : 0; // up: 1 where the wall of the cut faces the light
    const g = Math.max(0.16, Math.min(1, 1 - 1.05 * Math.hypot((u - 0.5) * 0.95, v - 0.42))), sh = 1 - 0.6 * Math.min(1, 1.25 * deep[Math.max(0, Y - 4) * N + Math.max(0, X - 3)]);
    const fm = Math.max(0, Math.min(1, 0.04 + 0.42 * L1[j] + 0.8 * Math.max(-0.2, Math.min(0.2, L[j] - L2[j])))) * (1 - 0.3 * v), w = edge * (0.24 + 0.76 * Math.pow(Math.max(0, up), 1.1)), dark = 1 - 0.5 * edge * Math.max(0, -up), a = on[j];
    for (let q = 0; q < 3; q++) d[j * 4 + q] = (plate[q] * g * (1 - a) + (cut[q] + form[q] * fm) * sh * a) * dark * (1 - w) + lit[q] * w; d[j * 4 + 3] = 255;
  }
  x.putImageData(im, 0, 0); if (RELIEF.by.size > 160) RELIEF.by.clear(); RELIEF.by.set(id, c);
}
function reliefOf(k, race) { // the plate; false while it is being struck, null while its sheet is on the way
  const f = faceOf(k, race); if (!f || !faceSheet(f.name)) return null;
  const id = f.name + f.i, W = RELIEF.work, t = performance.now(); if (RELIEF.by.has(id)) return RELIEF.by.get(id);
  const it = W && W.id === id ? W.it : (RELIEF.work = { id, it: strike(f, id) }).it;
  while (performance.now() - t < 1.2) if (it.next().done) { RELIEF.work = null; return RELIEF.by.get(id); }
  return false;
}
function reliefs() { // the next plate that is not struck yet
  clearTimeout(RELIEF.t); const P = g && g.players[MEP], el = $('bsoon'), card = P && el && !RELIEF.far && el.querySelector('.soon:not(.cut)'); if (!card) return;
  let c = null; try { c = reliefOf(card.dataset.soon, S.raceOf(P)); } catch { RELIEF.far = true; return; } // (a page opened from the disk may not read its own pictures)
  if (c) { card.classList.add('cut'); card.prepend(c); }
  RELIEF.t = setTimeout(reliefs, c === null ? 300 : c ? 12 : 3);
}
// A name that needs more than two lines in its slot ("Missile defense battery") gets a smaller font until it fits in two.
function fitNames() {
  for (const n of $('bbtns').querySelectorAll('.nm')) {
    n.style.fontSize = '';
    for (let f = parseFloat(getComputedStyle(n).fontSize); f > 8.5 && (n.scrollHeight > n.clientHeight + 1 || n.scrollWidth > n.clientWidth + 1); ) { f -= 0.5; n.style.fontSize = f + 'px'; }
  }
}
window.addEventListener('resize', () => { barFit(); fitNames(); });
if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => { barFit(); fitNames(); }); // (a font that comes late is wider or narrower than what stood in for it)
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { barFit(); fitNames(); });
function renderBuildBar(force) {
  if (!g || g.mode !== 'match') return;
  const P = g.players[MEP], tabs = barTabs(), open = barCats(P.age);
  if (!open.includes(barTab)) barTab = open[0];
  const slots = slotsOf(barTab, P.age), key = slotId(barTab, P.age);
  if (force || key !== barKey) {
    barKey = key;
    $('btabs').innerHTML = tabGroups(tabs).map(gr => '<div class="tgrp">' + gr.map(c => { const i = tabs.indexOf(c), on = open.includes(c), at = on ? 0 : tabFrom(c, P.age);
      return `<button class="tabb${c === barTab ? ' act' : ''}" data-tab="${c}"${on ? '' : ' disabled'} title="${esc(CAT[c])}${on ? '' : at ? ` · opens in Age ${at}` : ' · none in this Age'}${TAB_KEYS[i] ? ` (${TAB_KEYS[i]})` : ''}">${icon(c)}<span>${CAT_SHORT[c]}</span></button>`; }).join('') + '</div>').join('');
    $('bbtns').innerHTML = slots.map((k, i) => { if (!k) return '<span class="bslot" aria-hidden="true"></span>'; const d = S.BUILDINGS[k];
      // a card: the portrait in its frame, the emblem on its enamel, the price plate with the slot's key, the count's seal; the name is for screen readers (the tooltip shows it)
      return `<button class="bbtn" data-bb="${k}" data-slot="${i}" aria-describedby="btip">${portrait(k, S.raceOf(P))}<i class="fr"></i><span class="em ${emblemKind(d)}">${icon(iconKey(d))}</span>${i < 9 ? `<span class="k">${i + 1}</span>` : ''}<span class="nm">${esc(d.name)}</span><span class="c">${costOf(d)}</span><span class="bn" hidden></span></button>`; }).join('');
    barFit(); fitNames(); if (FACES.ix) for (const a of [P.age, P.age + 1]) if (a <= S.MAX_AGE) faceSheet(S.raceOf(P) + a); // (the next Age's too: it is there when I reach it)
  }
  const mm = myMat(), cnt = myCounts();
  $('bbtns').querySelectorAll('[data-bb]').forEach(b => { const k = b.dataset.bb, d = S.BUILDINGS[k], e = asMe(() => S.buildRule(g, MEP, k)); b.classList.toggle('act', place === k); b.classList.toggle('poor', mm < costOf(d)); b.disabled = !!e && e !== 'Not enough Material';
    const n = haveOf(k, cnt).n, one = oneOnly(d), t = n ? (one ? n + '/1' : String(n)) : '', el = b.querySelector('.bn'); // how many I have, on the icon
    if (el.textContent !== t) { el.textContent = t; el.hidden = !t; }
    b.classList.toggle('full', one && n > 0); });
  hint();
}
function hint() {
  const h = $('bhint');
  let t = '';
  if (aim && aimTargets().length) { const a = S.aimOf(aim.b); t = `Aiming <b>${esc(aim.group && aim.group.length > 1 ? aim.group.length + ' × ' + aim.b.def.name : aim.b.def.name)}</b> · radius <b>${Math.round(a.r)}</b> · click any spot on the map${aimTargets().length > 1 ? ' · drag a path to spread them along it' : ''} · scroll to zoom · Esc cancels`; }
  else if (place) t = `Placing <b>${esc(S.BUILDINGS[place].name)}</b>${cellsText(place)} · ${lineKey(place) ? 'click your land, out to the front of the wall ground · drag to lay a line' : `click your land, up to the build line${S.BUILDINGS[place].sea ? ', its quay at the water beside or behind the base' : ''}`} · Alt: off the grid · Shift: keep placing · Esc or right-click: stop`;
  else if (g && several()) { const n = picked().length; if (n > 1) t = `<b>${n}</b> buildings selected · Shift-click a building to add or remove it · Esc clears`; }
  h.hidden = !t; if (h.dataset.t !== t) { h.innerHTML = t; h.dataset.t = t; }
}
// how much ground a building takes (GEP 2026-12-21: the dearer buildings take 2 cells side by side or a block of 4)
function cellsText(k) { const d = S.BUILDINGS[k], n = d && S.cellsOf && !lineKey(k) ? S.cellsOf(d) : 1; return n > 1 ? ` (${d.sea ? 'a quay 2 cells wide' : n > 2 ? '4 cells, 2 × 2' : '2 cells side by side'})` : ''; }
function setPlace(k) {
  if (k && aim) endAim(true);
  if (k !== place) JU('hold', k);
  place = k; ghost = null;
  $('stage').classList.toggle('placing', !!k);
  if (g) renderBuildBar(); else hint();
}
// Pressing a building in the bar: mines go straight into the lane; anything else is taken in hand, to be placed with a click.
function pickBar(k) {
  const d = S.BUILDINGS[k];
  if (d.cat === 'mine') { act('build', [k], e => { if (e) toast(e); renderBuildBar(); }); return; }
  setPlace(place === k ? null : k);
}
// A tap while placing: build there. A tap that misses keeps placing; Shift keeps placing after a build too.
function tapLand(p, e) {
  sel = null;
  const k = place, q = placeAt(k, p, e && e.altKey), err = !q ? 'Not a place to build' : q.ok ? asMe(() => S.canBuild(g, MEP, k, q)) : q.err;
  if (err) toast(err); else { const s = onItsWay(k, [q]); act('build', [k, q.x, q.y], r => { SOON.delete(s); if (r) toast(r); renderBuildBar(); }); }
  if ((!err && !e.shiftKey) || err === 'Not enough Material') setPlace(null);
  renderBuildBar(); renderInfo();
}
// Online a guest's order goes to the host and back before it counts. Until then the building shows, see-through, where it will stand
const SOON = new Set();
function onItsWay(k, ats) { const s = { key: k, ats: ats.map(p => ({ x: p.x, y: p.y })), t: performance.now() }; if (NET() && !Net.isHost()) SOON.add(s); return s; }
const soon = () => { if (!SOON.size) return null; const now = performance.now(); for (const s of SOON) if (now - s.t > 4000 || !NET()) SOON.delete(s); return [...SOON]; };
// A row of walls dragged out (wallRow): every segment that fits, while Material lasts.
function buildRow(k, pts) {
  const s = onItsWay(k, pts.filter(p => p.ok));
  act('buildMany', [k, pts.filter(p => p.ok).map(p => [p.x, p.y])], r => {
    SOON.delete(s);
    if (!r || typeof r === 'string') { if (r) toast(r); return; }
    if (r.n) text0(`${r.n} × ${S.BUILDINGS[k].name}`);
    if (r.err && !r.n) toast(r.err); else if (r.err) toast(`${r.err}: built ${r.n} of ${r.of}`);
    renderBuildBar();
  });
}
let toastT = 0;
function toast(t) { showAlert({ text: t, bad: true, local: true }); }
CAT.wall = 'Walls and line works (walls block the lane; ditches, posts and traps let enemies in and work on them)'; // line works share the Walls tab
function text0(t) { const hq = S.hqOf(g, MEP); if (hq) g.texts.push({ x: hq.x + 60, y: hq.y - 40, str: t, color: '#bfe6a0', life: 1.4, max: 1.4, size: 11 }); }

// ---------- selection panel (left): building orders, unit details ----------
function unitLine(U) { const w = U.weapons[0]; if (U.support) return `${S.CLS[U.cls]}, armor ${U.armor}, unarmed`; return w ? `${S.CLS[U.cls]}, armor ${U.armor}. ${S.TYPES[w.type]}, pen ${w.pen}, range ${w.range}${w.airOnly ? ', air only' : w.air ? ', hits air' : ''}` : `${S.CLS[U.cls]}, sight ${U.sight}`; }
const an = n => (/^[aeiou]/i.test(n) ? 'an ' : 'a ') + n; // an Ironworks, a Quarry
// a fishing building: the land Material building it equals, and how its one boat works
const landTwin = d => Object.values(S.BUILDINGS).find(x => x.income && !x.sea && x.age === d.age);
const boatRule = U => `It has one ${U.name.toLowerCase()} out, which takes no unit spot. Sunk, a new one puts out after ${U.cycle}s, and until then the building brings in nothing.`;
function bDesc(d, o) { // o: one that stands, its own reach (levels and doctrines) told
  if (d.info && (d.cat === 'strike' || d.abm || d.ram || d.shield || d.line)) return d.info; // line works: their own text (sim.js LINE_WORKS)
  const U = d.unit && S.UNITS[d.unit];
  if (d.fishing) return `+${d.income} Material/s, as much as ${an(landTwin(d).name)}. ${o && o.boat === 0 ? `Its ${U.name.toLowerCase()} was sunk: no Material until the next one puts out.` : boatRule(U)} At most ${S.MAX_INCOME} Material buildings, on land and sea together.`;
  if (U && d.special) return `One ${U.name.toLowerCase()} every ${U.cycle}s${d.keep ? `, at most ${o ? S.keepMax(g, o) : d.keep} in the field` : ''}. ${unitLine(U)}. ${U.blurb}`;
  if (U && U.carrier) return `One ${U.name.toLowerCase()} afloat, a lost one replaced in ${U.cycle}s. Air wing, your choice: ${Object.keys(U.carrier).map(k => `${U.carrier[k][1]} ${S.UNITS[U.carrier[k][0]].name.toLowerCase()}s`).join(', or ')}. ${U.blurb}`;
  if (U) return `${U.name} every ${U.cycle}s. ${unitLine(U)}. ${U.blurb}`;
  if (d.weapons) { // a fort's other weapons count too: "range 230 to 340", and the one it keeps for aircraft
    const w = (o && d.ap ? o.weapons : d.weapons)[0], k = o && o.rangeMult || 1, R = d.weapons.filter(q => !q.melee && !!q.airOnly === !!w.airOnly).map(q => Math.round(q.range * k)), a = Math.min(...R), z = Math.max(...R), sky = !w.airOnly && !w.air && d.weapons.find(q => q.airOnly);
    const more = Math.abs(k - 1) > 0.001 ? ` (${k > 1 ? '+' : ''}${+((k - 1) * 100).toFixed(1)}%)` : '', far = (z > a ? a + ' to ' + z : a) + more;
    if (d.sea) return `${S.TYPES[w.type]}, pen ${w.pen}. Hits every kind of ship, range ${z}${more}, and submarines, range ${Math.round(d.weapons.find(q => q.asw).range * k)}. Cannot hit land units or aircraft.`;
    return `${d.fort ? 'Fortress, ' + Math.round(d.hp) + ' HP, ' + d.weapons.length + ' weapons. ' : d.arty ? 'Artillery, fires at anything your side can see. Accurate near home: hits 90% in your quarter of the map, 70% out to the middle, 40% past it. ' : ''}${S.TYPES[w.type]}, pen ${w.pen}, range ${far}${w.airOnly ? '. Shoots aircraft only.' : w.air ? '. Hits ground and air.' : sky ? `. Aircraft too, up to ${Math.round(sky.range * k)}.` : '. Ground only.'}`;
  }
  if (d.cat === 'wall') return `Blocks enemy ground units until destroyed. ${d.hp} HP, armor ${d.armor}. Aircraft fly over it.`;
  if (d.mine) return `Hidden. ${S.TYPES[d.mine.type]} blast, pen ${d.mine.pen}. Ignores aircraft.`;
  if (d.family) { const sp = S.SUPPORT[d.family]; return `${sp.desc} (${sp.upText.replace(/^(Defenses|Ships and submarines): /, '')} per level).${d.coast ? ' Only on a map with a sea.' : ''} Adopt doctrines: ${docEach(d.family)}. Each Age of the building also opens ${S.SUP_LV_AGE} more levels. Two buildings of the same kind do not add up: the best one counts. Different kinds do add up.`; }
  if (d.supply) return `+${d.supply} ${d.age <= 2 ? 'Manpower' : 'Energy'}`;
  if (d.income) return `+${d.income} Material/s. At most ${S.MAX_INCOME} Material buildings.`;
  return d.info || '';
}
function openMenu(kind, data) { menu = { kind, ...data }; renderMenu(); }
// Tap a building to open it; tap the same building again quickly (double-click) to select every building of that kind.
let lastTap = { id: -1, t: 0 };
function openBuilding(b) {
  const now = performance.now(), dbl = lastTap.id === b.id && now - lastTap.t < 450 && !b.hq;
  lastTap = { id: b.id, t: dbl ? 0 : now };
  setPlace(null);
  sel = b; openMenu('bld', { b, group: dbl }); renderInfo(); hint(); JU('open', b);
}
// Shift-click a building of yours: add it to the selection, or take it out again. Kinds can mix; with several selected the panel
// upgrades or sells them all at once (GEP: selecting several buildings should let you sell them as a group).
function shiftBuilding(b) {
  const ids = picked().filter(x => !x.hq).map(x => x.id), i = ids.indexOf(b.id);
  if (i >= 0) ids.splice(i, 1); else ids.push(b.id);
  setPlace(null); lastTap = { id: -1, t: 0 };
  const list = g.buildings.filter(x => x.alive && ids.includes(x.id));
  if (!list.length) { sel = null; closeMenu(); hint(); return; }
  const a = menu && menu.b && list.includes(menu.b) ? menu.b : i < 0 ? b : list[0]; // the panel's own building stays put
  sel = a; openMenu('bld', list.length > 1 ? { b: a, ids: list.map(x => x.id) } : { b: a }); renderInfo(); hint();
}
function groupOf(b) { return g.buildings.filter(x => x.alive && x.side === b.side && x.key === b.key && !x.hq); }
// What an open building panel acts on: the building tapped, every one of its kind (double-click) or a hand-picked set (Shift-click).
function picked() {
  if (!menu || menu.kind !== 'bld' || !menu.b) return [];
  if (menu.ids) return g.buildings.filter(x => x.alive && menu.ids.includes(x.id));
  return menu.group ? groupOf(menu.b) : menu.b.alive ? [menu.b] : [];
}
const several = () => !!(menu && menu.kind === 'bld' && (menu.group || menu.ids));
const mineToSell = b => mine(b); // only my own buildings (an ally's base is its own player's)
function closeMenu() { if (aim) endAim(true); if (menu) JU('shut'); menu = null; $('menu').dataset.h = ''; renderInfo(); hint(); }
const SELL_ARM = 4000; // ms the "Confirm sell" button stays armed
function renderMenu() {
  const P = g.players[MEP], mm = myMat();
  let h = '';
  if (menu.kind === 'bld') {
    if (!menu.b.alive && several()) { const rest = picked(); if (rest.length) menu.b = sel = rest[0]; } // its building went: another selected one takes over
    if (menu.ids && picked().length < 2) delete menu.ids; // one left: its own panel
    const b = menu.b, d = b.def;
    if (!b.alive) { closeMenu(); return; }
    h = `<div class="mh${b.hq ? ' hq' : ''}">${mhName(d.name, b.hq)}<button class="x" data-close aria-label="Close">✕</button></div>`;
    const old = b.age < P.age ? ' old' : '', ageTag = `<span class="tag${old}">Age ${b.age}</span>`;
    if (b.hq) {
      const c = S.ageUpCost(g, MEP);
      h += bldHead(b, `<b>${esc(eraOf(b.age, P))}</b>${ageTag}`, 'The heart of your base. Lose it and you lose the match.');
      if (d.shield) h += hqVeilNote(b) + docNote(b); // the Age 5 HQ's own Aegis veil (GEP 2026-12-21)
      if (c != null) h += P.research ? `<div class="mi work age"><span class="n">Researching Age ${P.age + 1}: ${eraOf(P.age + 1, P)} <span class="c">${Math.ceil(P.research)}s</span></span>${workBar(1 - P.research / (S.AGE_TIME[P.age] || 1))}</div>` : `<button class="mi main" data-age ${mm < c ? 'disabled' : ''}><span class="n">Advance to Age ${P.age + 1}: ${eraOf(P.age + 1, P)} <span class="c p">${c}</span></span><small>${S.AGE_TIME[P.age]}s of research. A new HQ${P.age + 1 === S.MAX_AGE ? ' with its own Aegis veil' : ''}, new buildings, two more perks and a commander. Your other buildings stay in their Age until you upgrade them, from the menu on the left or their own panels.</small></button>`;
      h += hqRows(P, mm); // the unit shop, the perk market and hero upgrades: each in its own window (GEP 2026-12-21)
    } else if (several() && (menu.ids || b.cons == null || picked().length > 1)) {
      h = groupPanel(picked(), P, mm);
    } else if (b.cons != null) {
      h += bldHead(b, `<i class="ic s ic-hammer"></i><b>Under construction</b>${ageTag}`, esc(bDesc(d)), `<div class="hpb cons" title="It starts working when the bar is full"><i style="width:${Math.round(b.cons * 100)}%"></i><span>${Math.floor(b.cons * 100)}% · ${Math.ceil((1 - b.cons) * b.consT)} s left</span></div>`);
      if (d.cat === 'strike') h += orderBlock([b]);
      h += sellRow(b, 'Cancel construction', `+${S.sellValue(g, b)}`, 'Full refund.');
    } else {
      h += bldHead(b, `${starSpan(b.level)}<b>Level ${b.level}</b><small>of ${S.MAX_LEVEL}${S.levelCap(b) < S.MAX_LEVEL ? `, Age ${b.age} allows ${S.levelCap(b)}` : ''}</small>${ageTag}`, esc(b.war || d.faith && P.faith ? bDesc(d, b).replace(/^Choose one .*?\. (?=[A-Z])/, '') : bDesc(d, b))); // (once chosen, what there was to choose needs no words)
      h += holdNote(b); // its unit waits: why
      const refit = refitRow(b, mm); h += refit;
      h += ramNote(b) + coverNote(b); // missile defense, the Aegis veil, counter-artillery: what its ring takes in
      h += docNote(b); // strikes, veils and missile defense: what the defense school's doctrines add
      if (d.special) h += `<div class="mc">Its ${esc(S.UNITS[d.unit].name.toLowerCase())}s at level ${b.level}</div>` + S.specLines(S.UNITS[d.unit], b.level).map(l => `<div class="brk">${esc(l)}</div>`).join('');
      // the upgrade slot keeps its place at max level, so nothing else slides under the cursor (GEP round 13)
      const uc = S.upgradeCost(b);
      h += b.up ? workRow(b) // a level or an Age refit under way (upgrade times, GEP 2026-12-21)
        : uc != null ? `<button class="mi${refit ? '' : ' main'}" data-up ${mm < uc ? 'disabled' : ''}><span class="n"><span class="nn">Upgrade to level ${b.level + 1}</span> ${workTime(S.upTime(b))}<span class="c p">${uc}</span></span><small>${esc(S.upgradeText(b))}.</small></button>`
        : b.level < S.MAX_LEVEL ? `<button class="mi max" disabled><span class="n">Age ${b.age} limit <span class="c">LV ${b.level}</span></span><small>Support buildings open ${S.SUP_LV_AGE} levels per Age. ${P.age > b.age ? `Upgrade it to Age ${b.age + 1} above` : `Once you reach Age ${b.age + 1}, upgrade it to that Age`} for levels ${b.level + 1}-${Math.min(S.MAX_LEVEL, S.SUP_LV_AGE * (b.age + 1))}.</small></button>`
        : `<button class="mi max" disabled><span class="n">Fully upgraded <span class="c">LV ${b.level}</span></span><small>This building is at its highest level.</small></button>`;
      if (d.line) { const ws = SimWorks.workStatus(g, b); if (ws) h += `<p class="wst">${esc(ws)}</p>`; } // what a line work is doing now
      if (d.cat === 'strike') h += orderBlock([b]);
      if (d.faith) h += faithPanel(b, P, mm); // temple: the religion and its tenets
      if (d.war) h += warPanel(b, P, mm); // war council: the war doctrine and its tactics
      if (d.family) {
        // the doctrines on offer, oldest Age first; a side may adopt all its building's Age has opened (docCap), across all its buildings of this kind
        const sp = S.SUPPORT[d.family], sc = S.specCost(b), avail = S.specsOf(b).sort((i, j) => (sp.specs[i].minAge || 1) - (sp.specs[j].minAge || 1) || i - j);
        const next = sp.specs.filter(x => x.minAge === b.age + 1).length, held = S.famPicks(g, b), cap = Math.min(S.docCap(b), sp.specs.length), room = S.docRoom(g, b);
        const nm = x => esc(x.names[b.age - 1]), sub = x => `<small>${x.minAge === b.age && b.age > 1 ? '<span class="dnew">NEW</span> ' : ''}<span class="dtag dt-${x.tag.toLowerCase()}">${esc(x.tag)}</span> ${esc(x.text)}</small>`;
        h += `<div class="mc">Doctrines ${held.length} of ${cap} for Age ${b.age}${next ? ` · Age ${b.age + 1} brings ${next} new` : ''}</div>` +
          (!room && held.length < sp.specs.length ? `<small class="mute">Every doctrine of Age ${b.age} is adopted. ${P.age > b.age ? `Upgrade it to Age ${b.age + 1} above` : `Once you reach Age ${b.age + 1}, upgrade it to that Age`} for its ${next} new ones.</small>` : '') + '<div class="docs">' +
          avail.map(i => { const x = sp.specs[i]; return b.picks.includes(i) ? `<div class="mi on"><span class="n">✓ ${nm(x)}</span>${sub(x)}</div>`
            : held.includes(i) ? `<div class="mi on"><span class="n">✓ ${nm(x)}</span><small>Adopted at your ${esc(g.buildings.find(o => o.alive && o.pl === b.pl && o.def.family === d.family && o.picks.includes(i)).def.name)}</small></div>`
            : `<button class="mi" data-spec="${i}" ${mm < sc || !room ? 'disabled' : ''}><span class="n">${nm(x)} <span class="c p">${sc}</span></span>${sub(x)}</button>`; }).join('') + '</div><small class="mute">A doctrine is adopted once for each kind of building, and each costs more than the last.</small>';
      }
      h += sellRow(b, 'Sell', `+${S.sellValue(g, b)}`, b.war ? `The ${S.DOCTRINES[b.war.key].name} goes with it: a new one starts from nothing.` : groupOf(b).length > 1 ? 'Double-click: all of this kind. Shift-click: more.' : 'Shift-click more buildings to select several.');
    }
    h = withKits(withWing(withShells(h))); // artillery's rounds, the air wing and loadouts sit above the sell footer
  }
  const m = $('menu');
  if (m.dataset.h !== h) { m.innerHTML = h; m.dataset.h = h; }
  const nx = $('stkNext'); if (nx) nx.textContent = nextLaunch(orderTargets());
  const hb = m.querySelector('.hpb:not(.cons)'); if (hb && menu.b) hpFill(hb, menu.b);
  $('selpanel').hidden = false;
}
// The head of a building's panel (or a unit's): its picture (data-portrait: the building, for the painted portraits; its drawn icon until one is
// there), a line of its own (level, Age), its health, and what it does. The health bar is filled in place, or every hit would make
// the whole panel, and the buttons under the pointer, anew.
const mhName = (n, hq) => `<b${n.length > 21 ? ' class="l2"' : n.length > 16 ? ' class="l1"' : ''}>${esc(n)}${hq ? ' <small>(HQ)</small>' : ''}</b>`; // a panel's title; a long name in smaller letters, so that it stays on its strap
function bldHead(b, line, text, bar) {
  return `<div class="bhead"><span class="portrait" data-portrait="${b.key}" data-race="${esc((g.players[b.pl] || {}).race || 'human')}">${b.hq ? '<i class="ic l ic-hq"></i>' : icon(b.kind === 'unit' ? unitIcon(b.def) : iconKey(b.def), AGE_COL[b.age])}</span><div class="bh"><div class="bhl">${line}</div>${bar || '<div class="hpb" title="Health"><i></i><span></span></div>'}</div></div><p class="mute">${text}</p>`;
}
function hpFill(el, o) {
  const f = Math.max(0, Math.min(1, o.hp / o.maxHp)), w = (f * 100).toFixed(1) + '%', t = `${nfmt(Math.ceil(o.hp))} / ${nfmt(Math.ceil(o.maxHp))}`, c = 'hpb' + (f < 0.35 ? ' low' : f < 0.7 ? ' mid' : '');
  if (el.className !== c) el.className = c;
  if (el.firstChild.style.width !== w) el.firstChild.style.width = w;
  setTxt(el.lastChild, t);
}
// The HQ panel's three windows (GEP 2026-12-21), a tile each: its picture, its key, its name and what is in it now. The perk market
// (GEP 2026-12-18): two more perks to buy each Age, a slot left open kept for later.
function hqRows(P, mm) {
  const inf = S.UNITS[S.offerOf(g, MEP).inf], aa = S.aaOf(g, MEP), mc = S.musterCost(g, MEP);
  const out = S.HERO_KINDS.filter(k => S.heroOf(g, MEP, k)).length, tr = S.HERO_KINDS.some(k => S.heroTraining(g, MEP, k));
  const can = S.HERO_UP_KEYS.filter(k => !asMe(() => S.canHeroUp(g, MEP, k))).length, have = S.HERO_UP_KEYS.reduce((a, k) => a + S.heroRanks(P, k), 0);
  const left = S.perkSlots(g, MEP), max = S.PERKS_PER_AGE * P.age, on = S.PERK_KEYS.filter(k => !S.canBuyPerk(g, MEP, k) || S.canBuyPerk(g, MEP, k) === 'Not enough Material');
  const lo = on.length ? Math.min(...on.map(k => S.perkPrice(g, MEP, k))) : null, poor = left && lo != null && mm < lo;
  const tile = (at, pic, key, name, c, sub, hot, tip) => `<button class="mi hw${hot ? ' hot' : ''}" ${at} title="${esc(tip)}"><i class="ic l ic-${pic}"></i><b>${name}</b> <span class="c">${c}</span><small>${sub}</small><span class="kbd">${key}</span></button>`;
  return '<div class="hws">' + tile('data-hqwin="units"', 'army', 'H', 'Unit shop', 'from ' + nfmt(mc), `${esc(inf.name)} at once, ${tr ? 'a hero in training' : out ? `${out} ${out > 1 ? 'heroes' : 'hero'} in the field` : 'no hero yet'}`, false, `${inf.name}${aa ? ' and ' + S.UNITS[aa].name : ''} at once; your commander and your champion are trained here`)
    + tile('data-market', 'perk', 'P', 'Perk market', left ? (lo == null ? '–' : lo > 0 ? 'from ' + nfmt(lo) : 'Free') : 'All bought', left ? `${left} of ${max} left to buy by Age ${P.age}` : P.age < S.MAX_AGE ? `${max} owned, two more with the next Age` : `${max} owned`, left && !poor, 'Perks last the whole match. A slot left open is kept for later Ages')
    + tile('data-hqwin="heroes"', 'crown', 'U', 'Hero upgrades', can ? can + ' to buy' : have ? have + ' bought' : '–', `Stats, auras and talents${have ? `, ${have} bought` : ''}`, can > 0, 'Stats, aura buffs and talents for your commander and champion') + '</div>';
}
// Selling sits in its own footer, apart from upgrades, and takes a second press to confirm.
function sellRow(b, label, val, note) {
  const armed = menu.sellArm && performance.now() - menu.sellArm < SELL_ARM && menu.sellId === b.id;
  return `<div class="sellrow"><span class="mute">${armed ? 'Press again to confirm.' : esc(note)}</span><button class="danger" data-sell>${armed ? 'Confirm ' + label.toLowerCase() : label} <span class="mono">${val}</span></button></div>`;
}
// Age refits (GEP 2026-12-17): a building stays in the Age it was built in until you upgrade it to your current Age. The price
// is the difference in value (sim.js refitCost): what the new version at its level costs, less what this one cost.
function refitWhat(b, nk) {
  const nd = S.BUILDINGS[nk], U0 = b.def.unit && S.UNITS[b.def.unit], U1 = nd.unit && S.UNITS[nd.unit];
  if (nd.income) return `Becomes ${an(nd.name)}: +${nd.income} Material/s instead of +${b.def.income}`; // (at level 1)
  if (U0 && U1 && U0 !== U1) return `${b.def.cat === 'strike' ? 'Launches' : 'Trains'} ${U1.name} instead of ${U0.name}`;
  return `Becomes ${an(nd.name)}`;
}
function refitRow(b, mm) {
  const nk = S.refitKey(g, b), P = g.players[MEP];
  if (!nk) return '';
  const c = S.refitCost(g, b), nd = S.BUILDINGS[nk], gap = P.age - b.age;
  return `<button class="mi age main" data-refit ${mm < c ? 'disabled' : ''}><span class="n"><span class="nn">Upgrade to Age ${nd.age}</span> ${workTime(S.refitTime(b, nk))}<span class="c p">${c}</span></span><small>${esc(refitWhat(b, nk)).replace(/^(?!Becomes )./, x => `<b>${esc(nd.name)}</b>: ` + x.toLowerCase())}${b.def.cat === 'support' ? `, opens levels up to ${Math.min(S.MAX_LEVEL, S.SUP_LV_AGE * nd.age)}${b.def.family ? ` and ${S.docCap({ def: nd, age: nd.age }) - S.docCap(b)} more doctrines` : ''}` : ''}. Keeps its level${b.picks && b.picks.length ? ' and doctrines' : ''}. Now ${gap > 1 ? gap + ' Ages' : 'an Age'} behind: its attacks do ${Math.round(Math.pow(0.6, gap) * 100)}% damage to Age ${P.age} targets.</small></button>`;
}
// Upgrade times (GEP 2026-12-21): a level or an Age refit takes a short while; the building works on as it was meanwhile.
const workSecs = T => Math.max(1, Math.round(T / (1 + (g.players[MEP] ? g.players[MEP].mods.build : 0)))); // faster with the building-speed doctrines and perks, as the sim counts it
function workNote(T) { return `Takes ${workSecs(T)}s; it keeps working meanwhile.`; }
const workTime = T => `<span class="wn" data-t="${workSecs(T)} s" title="${workNote(T)}">${workNote(T)}</span>`; // on the button's first line: an hourglass and the seconds (theme.css .wn), the sentence for screen readers
const workBar = f => { const n = Math.round(Math.max(0, Math.min(1, f)) * 100) + '%'; return `<span class="wbar"><i style="width:${n}"></i><b>${n} done</b></span>`; };
function workRow(b) {
  const u = b.up, f = u.p, age = u.k === 'age', nd = age && S.BUILDINGS[u.to];
  return `<div class="mi work${age ? ' age' : ''}" title="It works ${age ? `as its Age ${b.age} self` : `at level ${b.level}`} until the bar is full"><span class="n">${age ? `Upgrading to Age ${nd.age}: ${esc(nd.name)}` : `Upgrading to level ${b.level + 1}`} <span class="c">${Math.ceil(S.upLeft(g, b))}s</span></span>${workBar(f)}</div>`;
}
function refitAllRow(grp, P, mm) {
  const old = grp.filter(x => x.cons == null && S.refitKey(g, x));
  if (!old.length) return '';
  const c = old.reduce((a, x) => a + S.refitCost(g, x), 0), skip = grp.length - old.length;
  return `<button class="mi age main" data-refitall ${mm < Math.min(...old.map(x => S.refitCost(g, x))) ? 'disabled' : ''}><span class="n">Upgrade ${skip ? old.length : 'all ' + old.length} to Age ${P.age} <span class="c p">${c}</span></span><small>${skip ? `${skip} already of Age ${P.age}, upgrading or still being built. ` : ''}Each keeps its level and takes a few seconds, working on meanwhile. Unit buildings go first, then defenses, strike buildings last; if Material runs short, the rest wait.</small></button>`;
}
// Several buildings selected (double-click: every one of a kind; Shift-click: any mix): upgrade them all, aim their strikes, sell them.
function groupPanel(grp, P, mm) {
  const b = menu.b, d = b.def, one = grp.every(x => x.key === b.key), lv = grp.map(x => x.level);
  const levels = Math.min(...lv) === Math.max(...lv) ? 'level ' + lv[0] : 'levels ' + Math.min(...lv) + '–' + Math.max(...lv);
  let h = `<div class="mh many"><b>${one ? `${grp.length} × ${esc(d.name)}` : `${grp.length} buildings`}</b><button class="x" data-close aria-label="Close">✕</button></div>`;
  h += `<p class="mute">${menu.group ? `All your ${esc(d.name)} buildings are selected (${levels})` : one ? `${grp.length} of your ${esc(d.name)} buildings (${levels})` : kindsLine(grp)}. Shift-click a building to add or remove it; tap one to select just that one.</p>`;
  const ups = grp.filter(x => x.cons == null && S.upgradeCost(x) != null), uc = ups.reduce((a, x) => a + S.upgradeCost(x), 0), skip = grp.length - ups.length, busy = grp.filter(x => x.up).length;
  if (ups.length) h += `<button class="mi${grp.some(x => x.cons == null && S.refitKey(g, x)) ? '' : ' main'}" data-upall ${mm < Math.min(...ups.map(x => S.upgradeCost(x))) ? 'disabled' : ''}><span class="n">Upgrade ${skip ? ups.length : 'all ' + ups.length} by one level <span class="c p">${uc}</span></span><small>${one ? esc(S.upgradeText(ups[0])) + '. ' : ''}${skip ? `${skip} ${busy ? 'upgrading already, ' : ''}still being built or at their top level. ` : ''}Lowest levels go first; if Material runs short, the rest wait. Each takes a few seconds and keeps working meanwhile.</small></button>`;
  else if (busy) h += `<div class="mi work"><span class="n">${busy} upgrading <span class="c">${Math.ceil(Math.max(...grp.filter(x => x.up).map(x => S.upLeft(g, x))))}s</span></span><small>The next level opens once their work is done.</small></div>`;
  else if (grp.every(x => S.upgradeCost(x) == null)) h += `<button class="mi max" disabled><span class="n">All fully upgraded <span class="c">MAX</span></span></button>`;
  else h += `<button class="mi max" disabled><span class="n">Upgrades once built</span><small>Still under construction.</small></button>`;
  h += refitAllRow(grp, P, mm);
  if (grp.every(x => x.def.cat === 'strike' && kindOf(x) === kindOf(b))) h += orderBlock(grp);
  return h + sellAllRow(grp, P);
}
// "3 × Watchtower, 2 × Barracks": what a mixed selection holds
function kindsLine(grp) { const m = new Map(); for (const x of grp) m.set(x.def.name, (m.get(x.def.name) || 0) + 1); return [...m].map(([n, c]) => `${c} × ${esc(n)}`).join(', '); }
// Selling a selection: the first press arms it, the second sells every selected building you may sell, in one order. If the
// selection changes in between, the press arms again instead of selling something else.
const sellKey = list => 'g' + list.map(x => x.id).sort((a, c) => a - c).join(',');
const sellArmed = id => !!(menu && menu.sellArm && performance.now() - menu.sellArm < SELL_ARM && menu.sellId === id);
function sellAllRow(grp, P) {
  const mine = grp.filter(x => mineToSell(x)), n = mine.length, rest = grp.length - n, cons = mine.filter(x => x.cons != null).length;
  if (!n) return `<div class="sellrow"><span class="mute">Your ally's buildings: only they can sell them.</span></div>`;
  const val = mine.reduce((a, x) => a + S.sellValue(g, x), 0), armed = sellArmed(sellKey(mine)), label = n === grp.length ? 'Sell all ' + n : 'Sell ' + n;
  const note = armed ? 'Press again to confirm.' : [rest ? `${rest} of your ally's stay${rest > 1 ? '' : 's'}.` : '', cons ? `${cons < n ? cons + ' still being built' : 'Still being built'}: full refund.` : ''].filter(Boolean).join(' ');
  return `<div class="sellrow"><span class="mute">${esc(note)}</span><button class="danger" data-sellall>${armed ? 'Confirm ' + label.toLowerCase() : label} <span class="mono">+${val}</span></button></div>`;
}
// "+120" rising where each sold building stood (this browser only: texts are not part of the battle's state)
function soldTexts(got) { if (got && got.length) JU('sold', got); } // what each brought in, over its place

function breakdown(att, w, t) {
  const r = S.damage(S.attOf(g, att), w, t);
  const parts = [`type ${r.m}`, r.P < 1 ? `pen ${Math.round(w.pen * (S.attOf(g, att).penMult || 1))} vs armor ${Math.round(t.armor)} → ${r.P < 0.001 ? r.P.toExponential(1) : r.P.toFixed(3)}` : `penetrates`, r.G !== 1 ? `age ${r.G.toFixed(2)}` : '', r.tr !== 1 ? `cover, brace, toughness ${+r.tr.toFixed(2)}` : ''].filter(Boolean);
  const hc = S.hitChance(att, w, t); // defensive artillery: odds of a shell landing on a target standing there
  return `${esc(w.name)} → ${esc(t.def.name)}: ${parts.join(' × ')} = <b>x${r.mult < 0.01 ? r.mult.toExponential(1) : r.mult.toFixed(2)}</b>, ${r.dmg.toFixed(1)} per hit${hc < 1 ? `, <b>${Math.round(hc * 100)}%</b> chance to hit there` : ''}`;
}
// With no menu open, the panel shows the selected unit (or an enemy building) and how its damage is worked out.
function renderInfo() {
  if (menu) return;
  const pan = $('selpanel'), box = $('menu');
  let h = '';
  if (sel && sel.alive) {
    const o = sel, d = o.def;
    h = `<div class="mh${o.side !== ME ? ' foe' : o.hq ? ' hq' : o.kind === 'unit' ? ' unit' : ''}">${mhName(d.name, o.hq)}<span class="tag" style="color:${COL[o.side]};border-color:${COL[o.side]}">${o.side !== ME ? (g.mode === 'match' ? 'Enemy' : 'Red') : (g.mode === 'match' ? (mine(o) ? 'Yours' : 'Ally') : 'Blue')}</span><button class="x" data-close aria-label="Close">✕</button></div>
      ` + bldHead(o, `<b>${esc(S.CLS[o.cls])}</b><span class="tag">Age ${o.age}</span>`, `Armor ${Math.round(o.armor)}${o.tough && o.tough !== 1 ? `, takes ${Math.round(Math.abs(1 - o.tough) * 100)}% ${o.tough < 1 ? 'less' : 'more'} damage` : ''}${o.kind === 'unit' ? ' · sight ' + S.sightOf(o) : ''}`);
    if (d.blurb) h += `<p>${esc(d.blurb)}</p>`;
    if (o.kind === 'unit' && d.shield) h += unitVeilNote(o);
    if (o.kind === 'unit' && d.kit) h += kitInfo(o);
    if (o.kind === 'unit' && d.carrier) h += mine(o) ? wingBlock([o], true) : `<p class="mute">Air wing: ${esc(WING_NAME[o.wing] || '')}, ${wingAloft(o)} in the air.</p>`;
    if (o.kind === 'unit' && o.carrier != null) h += `<p class="mute">Flies from a carrier: rearms on its deck and takes on what comes within ${S.WING_R[o.wingK] || 0} of it.</p>`;
    const ti = o.kind === 'unit' && S.Terrain && S.Terrain.info(g, o);
    if (ti) h += `<p class="mute">Ground: ${esc(ti.text)}${ti.mob ? ' · moves as ' + esc(ti.mob.toLowerCase()) : ''}</p>`;
    if (o.kind === 'unit' && (d.support || d.abil || o.weapons.some(w => w.spell))) h += S.specLines(d, o.blv).map(l => `<div class="brk">${esc(l)}</div>`).join('');
    const now = o.kind === 'unit' ? [warNow(o), o.stunT > g.t ? `stunned for ${(o.stunT - g.t).toFixed(1)}s` : '', o.recall ? (o.rearmAt != null ? `rearming at its airfield, back in ${Math.max(0, o.rearmAt - g.t).toFixed(1)}s` : 'hit by an EMP: flying home to rearm, holding fire') : o.def.sortie && o.ammo <= 0 ? (o.rearmAt != null ? `rearming, back in ${Math.max(0, o.rearmAt - g.t).toFixed(1)}s` : 'bombs gone: flying home to rearm') : '', d.fuel && !o.recall ? (o.fuel > 0 ? `fuel for ${Math.ceil(o.fuel)}s` : o.rearmAt != null ? `refuelling, back in ${Math.max(0, o.rearmAt - g.t).toFixed(1)}s` : 'out of fuel: flying home') : '', o.wardT > g.t && o.ward > 0 ? `shielded, ${Math.ceil(o.ward)} damage left` : '',
      o.bf ? 'banner aura: ' + [o.bf.rof && `+${Math.round(o.bf.rof * 100)}% fire rate`, o.bf.dmg && `+${Math.round(o.bf.dmg * 100)}% damage`, o.bf.rng && `+${Math.round(o.bf.rng * 100)}% range`, o.bf.dr && `${Math.round(o.bf.dr * 100)}% less damage taken`].filter(Boolean).join(', ') : '',
      o.home ? 'fighting for their home: ' + [o.homeDmg && `+${Math.round((o.homeDmg - 1) * 100)}% damage`, o.homeRof && `+${Math.round((o.homeRof - 1) * 100)}% attack speed`, o.homeHp && `+${Math.round((o.homeHp - 1) * 100)}% health`, o.homeTough && `${(S.RACES[(g.players[o.pl] || {}).race] || { home: {} }).home.armor ? `+${Math.round(S.RACES[g.players[o.pl].race].home.armor * 100)}% armor, ` : ''}${Math.round((1 - o.homeTough) * 100)}% less damage taken`].filter(Boolean).join(', ') : ''].filter(Boolean) : [];
    if (now.length) h += `<p class="mute">Now: ${esc(now.join(' · '))}</p>`;
    if (o.weapons) o.weapons.forEach((w, i) => {
      const t = o.ws[i].target;
      if (w.spell && (w.spell === 'emp' || !(t && t.alive))) return; // the spell lines above already say it
      h += `<div class="brk">${t && t.point ? `${esc(w.name)}: laying ${o.run ? o.run.length : 1} bombs in line${o.def.raid && !o.runEnd ? ' across the marked spot' : ''}, blast radius ${Math.round(w.splash)}, ${Math.round(w.dmg)} damage each.` : t && t.alive ? breakdown(o, w, t) : `${esc(w.name)}: ${S.TYPES[w.type]}, ${w.dmg} dmg, pen ${w.pen}, range ${Math.round(S.rangeOf(o, w))}${w.seaOnly || w.asw ? `, ${w.asw ? w.sea ? 'ships and submarines' : 'submarines' : 'ships'} only` : w.airOnly ? ', aircraft only' : w.air ? ', ground and air' : ', ground only'}. No target in range.`}</div>`;
    });
  } else if (scenario && !infoOff) h = `<div class="mh"><b>${esc(scenario.n)}</b><button class="x" data-close aria-label="Close">✕</button></div><p>${esc(scenario.note)}</p><p class="mute">Blue ${value(scenario.blue)} value vs red ${value(scenario.red)}. Click any unit to see what it targets and why.</p>`;
  pan.hidden = !h;
  if (h && box.dataset.h !== h) { box.innerHTML = h; box.dataset.h = h; }
  const hb = h && sel && box.querySelector('.hpb'); if (hb) hpFill(hb, sel);
}

// ---------- loadouts (GEP 2026-12-16) ----------
// A spawner sends its units as is (free) or in one of two paid loadouts. The panel of a spawner, a double-clicked kind or a
// Shift-clicked selection shows a three-way toggle; a press sets every selected spawner, each to its own unit's loadout.
function kitTargets() {
  if (!menu || menu.kind !== 'bld' || !menu.b) return [];
  const list = menu.ids ? g.buildings.filter(x => menu.ids.includes(x.id)) : menu.group ? groupOf(menu.b) : [menu.b];
  return list.filter(b => b.alive && mine(b) && S.kitsOf(b));
}
const KIT_TAG = { Fire: 'artillery', Damage: 'artillery', 'Anti-armor': 'armor', 'Anti-cavalry': 'armor', Charge: 'armor', 'Anti-infantry': 'infantry',
  Splash: 'siege', Elite: 'economy', Reach: 'logistics', Healing: 'logistics', Protection: 'defense', 'Anti-air': 'air' };
const kitTag = x => `<span class="dtag dt-${KIT_TAG[x.tag] || 'defense'}">${esc(x.tag)}</span>`;
// Material a minute the selection would pay at its spawn pace (healers and banner bearers only replace their losses)
function kitRate(list, t) {
  const P = g.players[MEP];
  return list.reduce((a, b) => { const x = S.kitsOf(b)[t - 1], U = S.UNITS[b.def.unit]; return a + (x && !b.def.special ? x.fee * S.squadOf(b) * (P.rate || 1) * 60 / U.cycle : 0); }, 0);
}
function kitBlock() {
  const list = kitTargets(); if (!list.length) return '';
  const b0 = list[0], kits = S.kitsOf(b0), one = list.every(b => b.def.unit === b0.def.unit), U = S.UNITS[b0.def.unit];
  const cur = list.every(b => (b.kit || 0) === (b0.kit || 0)) ? b0.kit || 0 : -1, n = list.length, many = n > 1;
  const rate = t => { const r = kitRate(list, t); return r >= 1 ? ` About ${Math.round(r)} Material a minute${many ? ' for these ' + n : ''} at the current pace.` : ''; };
  const opt = [{ name: 'As is', fee: 'Free', d: `<b>As is</b>: the ${one ? esc(U.name.toLowerCase()) : 'unit'} exactly as it comes. No charge.` }];
  for (const t of [1, 2]) {
    if (one) { const x = kits[t - 1]; opt.push({ name: x.name, fee: x.fee + ' each', d: `${kitTag(x)} <b>${esc(x.name)}</b>: ${esc(x.text)}<small>${esc(x.lines.join('. '))}.${rate(t)}</small>` }); }
    else { // a mix of kinds: each building takes its own unit's choice
      const kinds = [...new Map(list.map(b => [b.def.unit, S.kitsOf(b)[t - 1]])).entries()];
      opt.push({ name: t === 1 ? 'Second choice' : 'Third choice', fee: 'per kind', d: kinds.map(([k, x]) => `${esc(S.UNITS[k].name)}: <b>${esc(x.name)}</b> (${x.fee} each)`).join(' · ') + `<small>${rate(t).trim()}</small>` });
    }
  }
  const short = list.filter(b => b.kit > 0 && b.kitShort != null).length, paid = list.reduce((a, b) => a + (b.kitPaid || 0), 0);
  let h = `<div class="mc">Loadout${many ? ` · ${n} spawners` : ''} · paid per unit sent</div><div class="kitbox"><div class="kits">`;
  h += opt.map((o, t) => `<button class="kit k${t}${cur === t ? ' on' : ''}" data-kit="${t}"><b>${esc(o.name)}</b><span>${esc(o.fee)}</span></button>`).join('') + '</div>';
  h += opt.map((o, t) => `<p class="kd kd${t}${t === Math.max(0, cur) ? ' on' : ''}">${o.d}</p>`).join('') + '</div>';
  if (cur < 0) h += `<small class="mute">The selected spawners use different loadouts; a press sets them all.</small>`;
  if (short) h += `<small class="kwarn">Short of Material: ${many ? short + ' of these spawners are' : 'this spawner is'} sending units as is.</small>`;
  else if (cur > 0 || paid) h += `<small class="mute">${paid ? `Paid ${Math.round(paid)} for loadouts so far. ` : ''}Short of Material, a unit goes out as is.</small>`;
  return h;
}
// the toggle sits above the sell footer of whichever building panel is open
function withKits(h) { const k = kitBlock(); if (!k) return h; const i = h.indexOf('<div class="sellrow">'); return i < 0 ? h + k : h.slice(0, i) + k + h.slice(i); }
// ---------- carriers' air wings (GEP 2026-12-19) ----------
// A carrier yard's panel (or your carrier's) chooses what its carrier flies: fighters, bombers or (from the Modern Age)
// helicopters. A press sets every selected yard and its carrier; the old wing lands and the new one takes off.
const WING_NAME = { fighter: 'Fighters', bomber: 'Bombers', heli: 'Helis' };
function wingAloft(c) { let n = 0; for (const a of g.units) if (a.alive && a.carrier === c.id && !a.retire) n++; return n; }
function wingTargets() {
  if (!menu || menu.kind !== 'bld' || !menu.b) return [];
  const list = menu.ids ? g.buildings.filter(x => menu.ids.includes(x.id)) : menu.group ? groupOf(menu.b) : [menu.b];
  return list.filter(b => b.alive && mine(b) && S.wingsOf(b));
}
function wingBlock(list, one) {
  const o0 = list[0]; if (!o0) return '';
  const U = o0.kind === 'building' ? S.UNITS[o0.def.unit] : o0.def, ks = Object.keys(U.carrier), P = g.players[MEP];
  const curOf = o => U.carrier[o.wing] ? o.wing : ks[0], cur = list.every(o => curOf(o) === curOf(o0)) ? ks.indexOf(curOf(o0)) : -1;
  const opt = ks.map(k => ({ k, n: U.carrier[k][1] + (U.wingN || 0), A: S.UNITS[S.wingUnit(P, U.carrier[k][0])] }));
  const ids = list.map(o => o.id).join(',');
  let h = `<div class="mc">Air wing${list.length > 1 ? ` · ${list.length} carriers` : ''} · change it any time: the old wing lands, the new one takes off</div><div class="kitbox"><div class="kits">`;
  h += opt.map((x, t) => `<button class="kit k${t}${cur === t ? ' on' : ''}" data-wing="${x.k}" data-wids="${ids}"><b>${esc(WING_NAME[x.k])}</b><span>${x.n} × ${esc(x.A.name)}</span></button>`).join('') + '</div>';
  h += opt.map((x, t) => `<p class="kd kd${t}${t === Math.max(0, cur) ? ' on' : ''}"><b>${esc(x.A.name)}</b>: ${esc(x.A.blurb)}<small>From a carrier it takes on only what comes within ${S.WING_R[x.k]} of it, and rearms on the deck.</small></p>`).join('') + '</div>';
  if (one && o0.kind === 'unit') h += `<small class="mute">${wingAloft(o0)} in the air, ${o0.stock || 0} ready aboard.</small>`;
  if (cur < 0) h += `<small class="mute">The selected carriers fly different wings; a press sets them all.</small>`;
  return h;
}
function withWing(h) { const t = wingTargets(); if (!t.length) return h; const k = wingBlock(t), i = h.indexOf('<div class="sellrow">'); return i < 0 ? h + k : h.slice(0, i) + k + h.slice(i); }
// ---------- defensive artillery: HE or armor-piercing rounds (GEP 2026-12-24) ----------
// The panel of an artillery emplacement, a double-clicked kind or a Shift-clicked selection shows a two-way toggle: free, any
// time, and a press sets every selected gun.
function shellTargets() {
  if (!menu || menu.kind !== 'bld' || !menu.b) return [];
  const list = menu.ids ? g.buildings.filter(x => menu.ids.includes(x.id)) : menu.group ? groupOf(menu.b) : [menu.b];
  return list.filter(b => b.alive && mine(b) && b.def.ap);
}
const shellsOf = b => (b.shells === 'ap' ? 'ap' : 'he');
function shellBlock() {
  const list = shellTargets(); if (!list.length) return '';
  const b0 = list[0], one = list.every(b => b.key === b0.key), n = list.length, cur = list.every(b => shellsOf(b) === shellsOf(b0)) ? (shellsOf(b0) === 'ap' ? 1 : 0) : -1;
  const he = b0.def.weapons[0], ap = b0.def.ap[0], num = w => (one ? `<small>${esc(w.name)}: ${nf(Math.round(w.dmg))} damage, blast radius ${Math.round(w.splash)}, goes through armor up to ${nf(w.pen)}.</small>` : '');
  const opt = [['he', 'HE rounds', 'Wide blast', `<b>HE rounds</b>: a wide blast that hits everyone in it. Best against soldiers and light vehicles; it bounces off heavy armor.${num(he)}`],
    ['ap', 'Armor-piercing', 'One hard hit', `<b>Armor-piercing rounds</b>: one hard hit that goes through heavy armor, giants and ships, with a very small blast. Weak against soldiers, no better than HE against buildings.${num(ap)}`]];
  let h = `<div class="mc">Rounds${n > 1 ? ` · ${n} guns` : ''} · free, switch any time</div><div class="kitbox"><div class="kits two">`;
  h += opt.map(([k, name, what], t) => `<button class="kit k${t}${cur === t ? ' on' : ''}" data-shells="${k}"><b>${name}</b><span>${what}</span></button>`).join('') + '</div>';
  h += opt.map((o, t) => `<p class="kd kd${t}${t === Math.max(0, cur) ? ' on' : ''}">${o[3]}</p>`).join('') + '</div>';
  if (cur < 0) h += `<small class="mute">The selected guns fire different rounds; a press sets them all.</small>`;
  return h;
}
function withShells(h) { const k = shellBlock(); if (!k) return h; const i = h.indexOf('<div class="sellrow">'); return i < 0 ? h + k : h.slice(0, i) + k + h.slice(i); }
// a unit sent out in a loadout says so in its info panel (yours and the enemy's: their loadouts are worth knowing)
function kitInfo(o) {
  const x = S.kitOf(o.key, o.def.kit); if (!x) return '';
  return `<p>${kitTag(x)} <b>${esc(x.name)}</b>: ${esc(x.text)} <span class="mute">${esc(x.lines.join('. '))}.</span></p>`;
}
// Over the 3D view: one pale diamond for a second-choice loadout, two gold ones for the third, left of the health bar. Spawners
// show theirs always, units only while their health bar shows (hurt or selected), so a big army does not turn into confetti.
const KIT_COL = ['', '#a9d4ff', '#ffd35c'];
function kitMarks(k) {
  const mark = (o, wd, n) => {
    const p = View3D.toScreen(o.x, o.y, barH(o)); if (p.behind) return;
    const r = 1.6 + k, x0 = p.x - wd * k / 2 - r - 2.5;
    for (let i = 0; i < n; i++) {
      const x = x0 - i * (2 * r + 1.5), y = p.y + 1;
      ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
      ctx.fillStyle = KIT_COL[n]; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.stroke();
    }
  };
  for (const o of g.buildings) if (o.alive && seeable(o)) { if (o.kit > 0 && S.kitsOf(o)) mark(o, 36, o.kit); else if (o.def.ap && o.shells === 'ap') mark(o, 36, 1); } // (one diamond: a gun loaded with armor-piercing rounds)
  for (const o of g.units) if (o.alive && o.def.kit && seeable(o) && (o.hp < o.maxHp * MAN_HURT || o === sel)) mark(o, o.cls === 'arm' || o.cls === 'veh' ? 23 : o.cls === 'cav' ? 15 : 11.5, o.def.kit); // (as wide as his bar, draw3d)
}

// ---------- sandbox ----------
const SCEN = [
  { n: '1 tank vs 30 archers', blue: [['tank', 1]], red: [['archer', 30]], note: 'Five times the value in archers. Not one arrow penetrates.' },
  { n: 'Knights vs spearmen', blue: [['knight', 6]], red: [['spearman', 16]], note: 'Braced spears deal x3 to cavalry.' },
  { n: 'Knights vs archers', blue: [['knight', 7]], red: [['archer', 16]], note: 'Arrows bounce off plate; knights run them down.' },
  { n: 'Bazookas vs tanks', blue: [['bazooka', 7]], red: [['tank', 2]], note: 'Shaped charges beat steel.' },
  { n: 'Dive bombers vs tanks', blue: [['bomber', 3]], red: [['tank', 3]], note: 'Tank guns cannot hit aircraft. Bombs crack the armor.' },
  { n: 'Fighters vs bombers', blue: [['fighter', 4]], red: [['bomber', 4]], note: 'Fighters clear the sky; bombers have no way to shoot back. Fighters that overshoot extend away and come back in for another run.' },
  { n: 'Helicopters vs MBTs', blue: [['heli', 2]], red: [['mbt', 2]], note: 'Modern armor is helpless against an attack helicopter.' },
  { n: 'Jets vs helicopters', blue: [['jet', 2]], red: [['heli', 2]], note: 'Air-to-air missiles from beyond the helicopter\'s reach.' },
  { n: 'MBT vs 3 WW2 tanks', blue: [['mbt', 1]], red: [['tank', 3]], note: '75 mm shells cannot penetrate composite armor.' },
  { n: 'Psalm-Lances vs Ossuary', blue: [['lance', 8]], red: [['ossuary', 2]], note: 'Age 5 anti-armor against Age 5 heavy armor.' },
  { n: 'Ossuary vs 3 MBTs', blue: [['ossuary', 1]], red: [['mbt', 3]], note: 'Two Ages of armor separate them.' },
  { n: 'Sepulchre walkers vs Wardens', blue: [['sepulchre', 2]], red: [['warden', 12]], note: 'The walker shoots as it strides in, then its claw tears apart whoever reaches it.' },
  { n: 'Smart targeting demo', blue: [['tank', 2], ['rifleman', 4]], red: [['bazooka', 4], ['archer', 10], ['swordsman', 4]], note: 'Tank guns go for the bazookas first; archers are ignored because they cannot hurt a tank.' },
  { n: 'Salvo discipline', blue: [['mortar', 8]], red: [['rifleman', 12]], note: 'Mortars spread their shells: a weapon skips a target that shells already in the air, or the next salvo of the mortars aimed at it, will finish.' },
  { n: 'Priests behind the line', blue: [['swordsman', 10], ['priest', 2]], red: [['swordsman', 12]], note: 'Two priests keep ten swordsmen fighting against twelve: each prayer mends the most wounded soldier in reach. They never heal machines or each other.' },
  { n: 'Radio fire orders', blue: [['rifleman', 10], ['radioteam', 2]], red: [['rifleman', 12]], note: 'Every rifleman inside a radio team\'s circle fires 25% faster and hits 15% harder: ten out-shoot twelve.' },
  { n: 'Storm mages vs swordsmen', blue: [['stormmage', 6]], red: [['swordsman', 8]], note: 'Thunderbolts fall from the sky through mail and plate, and woods give no cover.' },
  { n: 'Knights vs storm mages', blue: [['knight', 5]], red: [['stormmage', 6]], note: 'Mages are fragile: riders close the distance before the bolts add up.' },
  { n: 'EMP vs helicopters', blue: [['pulsetrooper', 6], ['jet', 1]], red: [['heli', 2]], note: 'One EMP burst sends both helicopters home to rearm: they break off and fly back without firing, and the jet hunts them on the way. Mages alone never bring an aircraft down. Vehicles caught in the burst are only stunned.' },
  { n: 'Anointer: barrier and revive', blue: [['warden', 8], ['anointer', 1]], red: [['warden', 10]], note: 'Heals, a mass heal, barriers on the soldiers under the heaviest fire, and a fallen Vow-Warden raised again at half health.' }
];
const value = l => l.reduce((a, [k, c]) => a + S.UNITS[k].cost * c, 0);
function runScenario(i) {
  ME = 0; MEP = 0; MYSEAT = 0; MYK = 0; if (V3) View3D.setSide(0);
  const sc = SCEN[i]; endAim(false); sel = null; infoOff = false; menu = null; setPlace(null); started = true;
  g = S.createGame({ mode: 'sandbox', seed: (Math.random() * 1e9) | 0 });
  scenario = sc;
  FX.reset();
  const place2 = (side, list) => { let n = 0; for (const [k, c] of list) for (let j = 0; j < c; j++, n++) S.spawnUnit(g, side, k, side ? WW / 2 + 140 + (n % 4) * 14 : WW / 2 - 140 - (n % 4) * 14, S.TOP + 14 + ((n * 37) % (S.BOT - S.TOP - 28))); };
  place2(0, sc.blue); place2(1, sc.red);
  lines = true; $('lines').classList.add('on');
  view = { z: 1.6, x: WW / 2 - CW / 1.6 / 2, y: 0 }; clampView();
  if (V3) { View3D.reset(); View3D.focus(WW / 2, 560); }
  for (const id of ['over', 'codex', 'screen', 'perks']) $(id).hidden = true;
  lastOver = false; showHud(true); lastHud = ['', ''];
  renderInfo();
}
$('scen').innerHTML = SCEN.map((s, i) => `<button data-s="${i}">${esc(s.n)}</button>`).join('');

// ---------- matrix table ----------
const cls = Object.keys(S.CLS);
$('mx').innerHTML = `<tr><th>Damage type</th>${cls.map(c => `<th>${S.CLS[c]}</th>`).join('')}</tr>` +
  Object.keys(S.MATRIX).map(t => `<tr><td>${S.TYPES[t]}</td>${cls.map(c => { const v = S.MATRIX[t][c]; return `<td style="color:${v >= 1.2 ? 'var(--amber)' : v <= 0.3 ? 'var(--dim)' : 'inherit'}">${v}</td>`; }).join('')}</tr>`).join('');

// ---------- terrain table ----------
const MOB_EG = ['infantry', 'cavalry', 'command cars', 'tanks, howitzers', 'walkers, Choir cannon'];
if (S.Terrain && $('terr')) $('terr').innerHTML = '<tr><th>Moves as</th><th>Woods</th><th>Houses</th><th>Field walls</th><th>Ponds, lake shallows</th><th>Deep lake</th><th>Dry pond bed</th><th>Rocks</th><th>Mountains</th></tr>' +
  S.Terrain.rules().map((r, m) => `<tr><td>${esc(r.mob)} <span class="mute">(${esc(MOB_EG[m] || '')})</span></td>${['woods', 'house', 'wall', 'water', 'deep', 'mud', 'rocks', 'mountain'].map(k => `<td style="color:${/crush/.test(r[k]) ? 'var(--amber)' : /round/.test(r[k]) ? 'var(--dim)' : 'inherit'}">${esc(r[k])}</td>`).join('')}</tr>`).join('');
const COAST_NOTE = 'A sea runs along the south of the lane: build on the shore, the quay at the water (Sea tab), for fishing boats, warships, submarines, support ships and harbor forts. Only ships, aircraft, artillery and strikes can hit a ship, and only artillery ships reach the land. Bombers fly out over the sea for enemy ships; fighter ships and carriers shoot back at them. Sea defenses hit every ship and submarine in their reach, and nothing on land. Only submarines, support ships, sea defenses and strikes can hurt a submarine, and a strike (strategic bombers, ICBM, orbital lance, plasma bolt) sinks every ship and submarine in its blast. Artillery ships and carriers hold their own half of the sea.';
const ISLE_NOTE = 'Two bases a side: the sea runs between you and your ally, and the only way across is the shallows round the island in the middle. Half of every army marches on each enemy base; a side loses when both its HQs fall. Warships cross the shallows; submarines, torpedoes, artillery ships and carriers cannot. Bombers go for enemy ships too.';
const VALE_NOTE = 'Three bases a side and no water: a mountain ridge runs between you and each ally, and every valley opens into one big middle, where all the armies meet. Each army parts evenly between the three enemy bases; a side loses when all three of its HQs have fallen.';
const MAP_NOTE = {
  Farmland: 'Villages, fields and hedged lanes between wooded ridges. Houses shelter infantry; armor goes round them or knocks them down.',
  Woodland: 'Thick forests and rocky ridges. Infantry hide among the trees; tanks crush a way through, wheels go round.',
  Highlands: 'Mountains, hills and boulder fields. Nothing crosses a mountain and it blocks straight shots; high ground adds range and sight.',
  Lakeside: 'Lakes and ponds split the lane. Soldiers, riders and walkers wade the shallows, only walkers the deep water; vehicles go round.',
  Valley: 'A valley between two mountain ridges, with woods and lakes on its floor. The routes run round every mountain.',
  Badlands: 'Barren badlands: rock fields, red ridges and thin withered woods. Little cover in the open; rocks and ridges block shots.'
};
// one line per race's land, for a map where the two sides' lands differ
const LAND_NOTE = {
  human: 'Human farmland: villages and fields, where houses shelter infantry.',
  elf: 'Elven forest: thick woods hide infantry; tanks crush a way through.',
  dwarf: 'Dwarven highlands: snowy mountains block shots, high ground adds range.',
  orc: 'Orc badlands: barren and rocky, with withered woods and murky bogs.'
};

// ---------- build bar tooltips (GEP 2026-12-16) ----------
// "A tooltip on mouseover that would say the name, in game appearance, some short info on what it does, and then when you
// mouseover with ctrl on it, the tooltip expands for more advanced information." Hover: name, the building's icon, what it
// does and whether you can build it now.
// Ctrl: cost, build time and health, the unit it trains with its weapons, even-cost match-ups against this Age's units,
// doctrines, what an upgrade adds and what the building becomes in the next Age.
const TIP = { btn: null, ctrl: false, x: -1, y: -1, h: '', off: null, pend: null, wait: 0 };
const nf = v => { const a = Math.abs(v); return a >= 100 ? Math.round(v).toLocaleString('en-US') : a >= 10 ? String(Math.round(v * 10) / 10) : String(Math.round(v * 100) / 100); };
const nrg = age => age <= 2 ? 'Manpower' : 'Energy'; // muskets and pikes still march on Manpower
const sentence = t => { t = String(t || '').trim(); return t && !/[.!?]$/.test(t) ? t + '.' : t; };
// How a kind of support building opens its doctrines (GEP 2026-12-21: split evenly between the Ages, all of them by Age 5):
// "3 new doctrines each Age, all 15 by Age 5"; the defense school "4 new doctrines each Age (5 in Age 5), all 21 by Age 5".
function docEach(fam) {
  const per = []; for (let a = 1; a <= S.MAX_AGE; a++) per.push(S.docsNew(fam, a));
  const n = per[0], odd = per.map((v, i) => v !== n ? `${v} in Age ${i + 1}` : '').filter(Boolean);
  return `${n} new doctrines each Age${odd.length ? ` (${odd.join(', ')})` : ''}, all ${S.SUPPORT[fam].specs.length} by Age ${S.MAX_AGE}`;
}
const TYPE_ROLE = { blade: 'Best against unarmored soldiers and riders.', pierce: 'Best against soldiers and riders; armor stops it.', blast: 'Best against soldiers in the open and buildings.',
  pen: 'Best against tanks and vehicles.', energy: 'Hurts every kind of target.', aa: 'Best against aircraft.' };
// Ranged or melee, and what it can hit (GEP 2026-12-19: "on the simple tooltip make sure to say if it's ranged or not and what
// targets it can hit"). Each kind of target is graded by sim.js damage() against this Age's own targets: its Humanity soldiers
// and riders, its vehicles (the next Age's where it has none yet), aircraft and its buildings. The grade takes in the damage type,
// armor penetration and anti-infantry or anti-rider bonuses, the best weapon counting. A building it cannot get through (the hit
// would not penetrate: sim.js pickTarget ignores it then) counts as No, and only anti-air weapons reach aircraft.
const HIT_KINDS = [['sol', 'Soldiers'], ['veh', 'Vehicles'], ['air', 'Aircraft'], ['str', 'Buildings'], ['sea', 'Ships']];
// Ships and submarines (PR 96) get a row of their own on maps with a sea, and on the sea buildings themselves
const seaRow = d => !!(S.MATRIX.blade && S.MATRIX.blade.ship != null && (S.HAS_SEA || d.sea));
const HIT_GLYPH = { sol: `<path d="${HOLE(12, 5, 3.9)}M4.8 22.6v-6c0-4 2.8-6.6 7.2-6.6s7.2 2.6 7.2 6.6v6z"/>`, veh: ICON.tank, air: ICON.fighter, str: ICON.fort, sea: ICON.warship };
const GRADES = ['No', 'Weak', 'Fair', 'Good', 'Strong'];
const gradeOf = v => v >= 1.2 ? 4 : v >= 0.7 ? 3 : v >= 0.3 ? 2 : v > 0 ? 1 : 0;
const HIT_REPS = {};
function hitReps(age) { // what a weapon of this Age meets: this Age's soldiers, vehicles, aircraft and buildings
  if (HIT_REPS[age]) return HIT_REPS[age];
  const units = a => Object.values(S.BUILDINGS).filter(d => d.age === a && d.cat === 'spawner' && d.unit && (!d.race || d.race === 'human')).map(d => S.UNITS[d.unit]).filter(U => U && !U.fly && !U.support && !U.scout && U.cls !== 'ship' && U.cls !== 'sub');
  const us = units(age), veh = U => U.cls === 'veh' || U.cls === 'arm';
  let vs = us.filter(veh);
  for (let a = age + 1; !vs.length && a <= S.MAX_AGE; a++) vs = units(a).filter(veh);
  const sea = Object.values(S.UNITS).filter(U => U.age === age && (U.cls === 'ship' || U.cls === 'sub'));
  return HIT_REPS[age] = { sol: us.filter(U => !veh(U)), veh: vs, air: [{ cls: 'air', armor: 0 }], str: [{ cls: 'str', armor: (S.STRUCT[age] || {}).armor || 0, bld: true }],
    sea: sea.filter(U => U.cls === 'ship'), sub: sea.filter(U => U.cls === 'sub') };
}
// ws: weapons (or a mine's or a work's charge: type and pen). ground: it only goes off under ground units (mines, traps).
function hitGrades(ws, age, ground, sea) {
  const R = hitReps(age), out = {};
  const avg = (w, l) => l.length ? l.reduce((s, t) => { const r = S.damage({ age }, w, { cls: t.cls, armor: t.armor || 0, age, def: t.cls ? t : null }); return s + (t.bld && r.P < 0.02 ? 0 : r.mult); }, 0) / l.length : 0;
  for (const [k] of HIT_KINDS) {
    if (k === 'sea' && !sea) continue;
    let best = 0;
    if (!(ground && (k === 'air' || k === 'str' || k === 'sea'))) for (const w of ws) {
      if (!S.MATRIX[w.type] || w.spell === 'emp') continue;
      best = Math.max(best, avg(w, R[k]), k === 'sea' ? avg(w, R.sub) : 0); // ships: the better of hulls and submarines
    }
    out[k] = gradeOf(best);
  }
  if (!out.air && ws.some(w => w.spell === 'emp')) out.air = 'emp'; // the mages' EMP grounds aircraft: they fly home to rearm
  return out;
}
const plural = n => /infantry$/.test(n) ? n : /man$/.test(n) ? n.slice(0, -3) + 'men' : /[^aeiou]y$/.test(n) ? n.slice(0, -1) + 'ies' : n + 's';
const reachWord = r => r <= 100 ? 'short' : r <= 180 ? 'medium' : r <= 320 ? 'long' : 'very long';
// { tags: [main, extra...], line, hits }: main is Ranged or Melee for anything that fights, else what the building is for
function roleOf(d) {
  const U = d.unit && S.UNITS[d.unit], P = d.post && S.UNITS[d.post.unit], ws = (U ? U.weapons : P ? P.weapons : d.weapons) || [];
  const fight = ws.filter(w => S.MATRIX[w.type] && (w.dmg > 0 || w.spell === 'emp'));
  if (fight.length) {
    const ranged = fight.filter(w => !w.melee), seaDef = d.sea && !U && fight.every(w => w.seaOnly), arty = seaDef ? [] : ranged.filter(isArty), aaOnly = fight.every(w => w.airOnly), bombs = U && U.fly && ranged.some(w => w.proj === 'bomb');
    const reach = ranged.length ? Math.max(...ranged.map(w => w.range)) : 0, min = arty.length ? Math.min(...arty.map(w => w.minRange || 0)) : 0;
    const melee = fight[0].melee; // its main weapon decides: a cuirassier is a swordsman with pistols, a musketeer a shooter with a bayonet
    const tags = [melee ? 'Melee' : 'Ranged', d.cat === 'strike' && 'Strike', arty.length && 'Artillery', aaOnly && 'Anti-air', U && U.fly && 'Flies', U && U.cls === 'ship' && 'Ship', U && U.cls === 'sub' && 'Submarine', d.fort && 'Fortress'].filter(Boolean);
    let line = melee ? `Fights hand to hand${ranged.length ? `, also shoots out to ${Math.round(reach)}` : ''}` : bombs ? 'Drops bombs on what it flies over'
      : `Reach ${min ? Math.round(min) + ' to ' : ''}${Math.round(reach)} (${reachWord(reach)})${fight.some(w => w.melee) ? ', melee up close' : ''}${seaDef ? ', ships and submarines only' : ''}`;
    if (arty.some(w => w.splash && w.minRange) && !bombs) line = 'Lobs shells over walls and cover. ' + line; // sim.js arcOf: they fly high
    if (P) line = `Its ${d.post.n} ${plural(P.name.toLowerCase())}: ${line[0].toLowerCase() + line.slice(1)}`;
    return { tags, line, hits: hitGrades(d.ap ? fight.concat(d.ap) : fight, d.age, false, seaRow(d)) }; // (artillery: with the better of its two rounds)
  }
  const x = d.mine || d.hit || d.burst || d.dot;
  if (x) return { tags: ['Trap'], line: d.mine ? 'Goes off under enemy ground units' : 'Hurts enemy ground units that cross it', hits: hitGrades([x], d.age, true, seaRow(d)) };
  if (d.strike) return { tags: ['Strike'], line: 'Hits anywhere on the map, from your base', hits: hitGrades([{ type: 'blast', pen: d.strike.pen, dmg: d.strike.dmg }], d.age, false, seaRow(d)) };
  if (U && U.scout) return { tags: ['Scout'], line: 'Unarmed: finds the enemy for your army' };
  if (U && U.support) return { tags: ['Support'], line: d.special === 'heal' ? 'Unarmed: heals your soldiers near it' : 'Unarmed: makes your soldiers near it stronger' };
  if (d.ram) return { tags: ['Counter-artillery'], line: 'Does not fight: stops artillery shells in the air' };
  if (d.cat === 'wall') return { tags: [d.line === 'ditch' ? 'Obstacle' : d.ward ? 'Shield' : d.line === 'trap' ? 'Trap' : 'Wall'], line: d.ward ? 'Does not fight: shields what stands under it' : d.line ? 'Does not fight: slows enemies crossing it' : 'Does not fight: blocks ground units' };
  const what = { econ: ['Economy', 'Does not fight: pays for your army'], support: ['Support', d.faith ? 'Does not fight: your side\'s religion' : d.war ? 'Does not fight: your army\'s war doctrine' : 'Does not fight: makes your side stronger'], intel: ['Intel', 'Does not fight: reveals the enemy'] }[d.cat];
  return what ? { tags: [what[0]], line: what[1] } : { tags: [], line: '' };
}
// The numbers that matter most, large beside the picture (critic, 2026-12-26: "a dead hole right of the picture while 8 Manpower hides in
// the paragraph"): what a building brings in, or how hard it hits, how much it stands and how far it reaches: [sign, number, what it is].
// A sign is a painted icon ('ic-...') or a raised one of EMBLEMS.
const big = v => v >= 1e4 ? nf(Math.round(v / 100) / 10) + 'k' : v >= 10 ? Math.round(v).toLocaleString('en-US') : nf(v);
function keyFigs(d) {
  const U = d.unit && S.UNITS[d.unit], P = d.post && S.UNITS[d.post.unit], A = U && U.abil || {}, pc = v => '+' + Math.round(v * 100) + '%';
  if (d.supply) return [[d.age <= 2 ? 'ic-man' : 'ic-nrg', '+' + nf(d.supply), nrg(d.age)]];
  if (d.income) return [['ic-mat', '+' + nf(d.income), 'Material a second']];
  if (d.family) { const m = /^(?:(.+?): )?(\+?[\d.]+%) (.+)$/.exec(S.SUPPORT[d.family].desc); if (m) return [[{ armory: 'spawner', drill: 'drill', treasury: 'econ', bastion: 'defense', navy: 'cannon' }[d.family] || 'support', m[2], m[1] ? `${m[3]} of ${m[1].toLowerCase()}` : m[3]]]; }
  if (d.special === 'heal' && A.heal) return [['heal', '+' + nf(Math.round(A.heal.amt * (A.heal.n || 1) / A.heal.cd)), 'health/s'], ['target', nf(A.heal.range), 'reach'], ['heart', nf(U.hp), 'health']];
  if (d.special === 'aura' && A.buff) return [A.buff.rof && ['bullets', pc(A.buff.rof), 'fire rate'], A.buff.dmg && ['spawner', pc(A.buff.dmg), 'damage'], ['aura', nf(A.buff.r), 'around it']].filter(Boolean).slice(0, 3);
  if (U && U.scout) return [['intel', nf(S.sightOf({ def: U, kind: 'unit', weapons: U.weapons })), 'sight'], ['heart', nf(U.hp), 'health'], ['boot', nf(U.speed), 'speed']];
  if (d.spy || d.sat) { const m = /for (\d+)s,? every (\d+)s/.exec(d.info || ''); if (m) return [['intel', m[1] + ' s', 'in full view'], ['drill', m[2] + ' s', 'between them']]; }
  if (d.watch) return [['intel', 'Half', 'the map, always in sight']];
  if (d.strike) return [['spawner', nf(d.strike.dmg), 'damage'], ['mine', nf(d.strike.splash), 'blast'], ['drill', d.strike.cycle + ' s', 'between them']];
  if (d.abm) return [['aa', Math.round(d.abm.chance * 100) + '%', 'stopped'], ['target', nf(d.abm.radius), 'radius'], ['drill', d.abm.reload + ' s', 'reload']];
  if (d.mine) return [['spawner', nf(d.mine.dmg), 'damage'], ['mine', nf(d.mine.splash), 'blast']];
  const hp = U ? U.hp : d.hp || !P && d.cat !== 'wall' && (S.STRUCT[d.age] || {}).hp, ws = ((U ? U.weapons : P ? P.weapons : d.weapons) || []).filter(w => S.MATRIX[w.type] && w.dmg > 0), w = ws[0];
  if (w) {
    const bomb = w.proj === 'bomb', far = ws.filter(x => !x.melee), reach = far.length ? Math.max(...far.map(x => x.range)) : 0, min = isArty(w) && w.minRange || 0;
    return [['spawner', big(bomb ? w.dmg : w.dmg / w.cd), bomb ? 'a bomb' : 'damage/s'], hp && ['heart', big(hp), 'health'], w.melee || bomb || !reach ? U && U.speed && ['boot', nf(U.speed), 'speed'] : ['target', min ? String(Math.round(reach)) : nf(reach), min ? 'from ' + Math.round(min) : 'reach']].filter(Boolean);
  }
  if (d.ward) return [['veil', nf(d.ward.hp), 'its dome holds'], ['target', nf(d.ward.r), 'radius']];
  if (d.shield) return [['veil', nf(d.shield.hp), 'it absorbs'], ['target', nf(d.shield.radius), 'radius']];
  if (d.slow) return [['boot', '-' + Math.round((1 - Math.min(...d.slow)) * 100) + '%', 'speed of those crossing']];
  return hp ? [['heart', nf(hp), 'health'], d.armor && ['defense', nf(d.armor), 'armor']].filter(Boolean) : [];
}
const figs = l => l.length ? `<div class="tt-figs n${l.length}">${l.map(([s, v, t]) => `<span class="fg">${s.startsWith('ic-') ? `<i class="ic l ${s}"></i>` : emblemAt(s)}<b${String(v).length > 4 ? ' class="lg"' : ''}>${esc(v)}</b><small>${esc(t)}</small></span>`).join('')}</div>` : '';
// The card's text: two lines (all of it with Ctrl), and nothing the figures say already.
function cutText(t, max) { // whole sentences while they fit, else up to a comma
  const l = t.split(/(?<=[.!?])\s+(?=[A-Z])/); let out = l[0];
  if (out.length > max) { const c = out.slice(0, max), i = Math.max(c.lastIndexOf(','), c.lastIndexOf(';'), c.lastIndexOf(':')); return i > 30 ? c.slice(0, i) + '.' : c.slice(0, c.lastIndexOf(' ')) + ' ...'; }
  for (const x of l.slice(1)) { if (out.length + 1 + x.length > max) break; out += ' ' + x; }
  return out;
}
function tipShort(d) {
  const U = d.unit && S.UNITS[d.unit], w = d.weapons && d.weapons[0];
  const t = d.supply ? `All but these, your HQ and walls draw ${nrg(d.age)}; short of it, units come later.` : d.income && !d.fishing ? `Pays all match long. You can have ${S.MAX_INCOME} of them.`
    : d.family ? `Upgrades add more, and you adopt doctrines here: ${S.docsNew(d.family, d.age)} new ones each Age.` : U && !d.fishing && d.cat !== 'strike' && U.blurb ? sentence(U.blurb)
    : d.cat === 'wall' && !d.info ? 'Enemy ground units must break through it. Aircraft fly over it.' : d.mine && !d.info ? 'Goes off under the first enemies that cross it. Aircraft are safe.'
    : w && !U && !d.info ? (d.arty ? 'Shells any enemy your side can see: scouts and watch posts find its targets.' : d.sea ? 'Guards your shore against ships and hunts submarines close by.' : w.airOnly ? 'Shoots down aircraft. It cannot fire at ground units.'
      : (d.fort ? `A fortress with ${d.weapons.length} weapons. ` : '') + TYPE_ROLE[w.type] + (w.air ? ' Fires at aircraft too.' : '')) : tipWhat(d);
  return cutText(t, 88);
}
// what it can hit: a sign, a bar of four and the word (the unit shop's cards have these rows too)
const hitRows = h => h ? `<div class="tt-hits">${HIT_KINDS.filter(([c]) => h[c] != null).map(([c, n]) => { const v = h[c], g = v === 'emp' ? 2 : v;
    return `<span class="hk g${g}"><svg viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${HIT_GLYPH[c]}</svg>${n}</span><span class="hb g${g}"><i></i><i></i><i></i><i></i></span><b class="g${g}">${v === 'emp' ? 'Grounds' : GRADES[v]}</b>`; }).join('')}</div>` : '';
function roleBox(d, k) {
  const r = roleOf(d), main = r.tags[0], F = keyFigs(d), U = d.unit && S.UNITS[d.unit], P0 = g.players[MEP], short = d.draw && P0.demand + d.draw > P0.supply;
  // (the reach stands in the figures: the line under them says how often one comes, and what is special about it)
  let line = r.line; if (F.some(f => f[0] === 'target') && !d.post) { line = line.replace(/Reach [\d to]+\([a-z ]+\),? ?/, '').trim(); line = [U && U.cycle && `One every ${nf(U.cycle)} s`, line].filter(Boolean).join(U && U.cycle && !/^[A-Z]/.test(line) ? ', ' : '. ') || r.line; }
  else if (U && U.cycle && d.cat === 'spawner' && !d.special) line = `One every ${nf(U.cycle)} s. ${line}`;
  const tags = r.tags.map((t, i) => `<span class="tg${i ? '' : ' m'}${t === 'Ranged' ? ' rng' : t === 'Melee' ? ' mel' : ''}">${esc(t)}</span>`).join('');
  const hits = hitRows(r.hits);
  // its picture in a frame with the emblem in the corner, on the plate at its foot how long it takes and what it draws
  const nums = [d.cat !== 'mine' && `<span title="Build time">${nf(S.buildTime(d))} s</span>`, d.draw && `<span class="${d.age <= 2 ? 'man' : 'nrg'}${short ? ' short' : ''}" title="${nrg(d.age)} it draws">${d.draw}</span>`].filter(Boolean).join('');
  const said = line ? `<div class="tt-line">${esc(line)}</div>` : '';
  return `<div class="tt-ico${main ? '' : ' bare'}"><div class="tt-left"><div class="tt-pic">${portrait(k, S.raceOf(g.players[MEP]))}<i class="fr"></i><span class="em ${emblemKind(d)}">${icon(iconKey(d))}</span><div class="tt-nums">${nums}</div></div>${hits ? said : ''}</div>${main ? `<div class="tt-role"><div class="tt-tags">${tags}<span class="tt-cap">Age ${d.age}</span></div>${figs(F)}${hits || said}</div>` : ''}</div>`;
}
function tipWhat(d) {
  const U = d.unit && S.UNITS[d.unit];
  if (d.info && (d.cat === 'strike' || d.cat === 'intel' || d.abm || d.ram || d.shield || d.line)) return sentence(d.info); // d.line: moats, trenches, wire... (line works)
  if (d.fishing) return `Produces ${d.income} Material per second, as much as ${an(landTwin(d).name)}. ${boatRule(U)} You can have at most ${S.MAX_INCOME} Material buildings, on land and sea together.`;
  if (U && d.special) return `Sends one ${U.name} every ${U.cycle}s${d.keep ? `, at most ${d.keep} in the field at a time` : ''}. ${sentence(U.blurb)}`;
  if (U && U.escort) return `Trains one ${U.name} every ${U.cycle}s. Anti-air escort: it keeps just behind your front line, out of reach of enemy ground units, and shoots down the aircraft that come over it. ${sentence(U.blurb)}`;
  if (U) return `Trains one ${U.name} every ${U.cycle}s${U.fly ? '' : '; they march out as soon as they are trained'}. ${sentence(U.blurb)}`;
  if (d.weapons) {
    const w = d.weapons[0], rg = Math.max(...d.weapons.map(x => x.range));
    if (d.arty) return `Artillery: shells any enemy your side can see, out to ${rg}${w.minRange ? ` but not closer than ${w.minRange}` : ''}. Scouts and watch posts find its targets.${d.ap ? ' Fires HE rounds against soldiers or armor-piercing ones against heavy armor and ships: switch any time in its panel, free.' : ''}`;
    if (d.fort) return `A fortress with ${d.weapons.length} weapons and ${nf(d.hp)} health that anchors your defense. ${TYPE_ROLE[w.type]}`;
    if (d.sea) return `Guards your shore against everything afloat: it spots and fires at ships out to ${rg}, further than the artillery ships of its Age, and hunts submarines within ${d.weapons.find(x => x.asw).range}. It cannot hit land units or aircraft.`;
    if (w.airOnly) return `Anti-air: shoots down aircraft out to ${w.range}. It cannot fire at ground units.`;
    return `Guards your base: its ${w.name.toLowerCase()} fires at enemies within ${w.range}${w.air ? ', on the ground and in the air' : ''}. ${TYPE_ROLE[w.type]}`;
  }
  if (d.cat === 'wall') return 'Blocks the lane: enemy ground units must break through it before they reach your base. Aircraft fly over it.';
  if (d.mine) return 'Hidden in the lane, it blows up under the first enemy ground units that cross it. Placed in the lane at once. Aircraft are safe from it.';
  if (d.family) return `${sentence(S.SUPPORT[d.family].desc)} Upgrades add more, and you can adopt doctrines here; every Age brings new ones. Its upgrades open evenly: ${S.SUP_LV_AGE} more levels and ${docEach(d.family)}.${d.coast ? ' Built on land, on a map with a sea.' : ''}`;
  if (d.supply) return `Adds ${d.supply} ${nrg(d.age)}. Every building except these, your HQ and walls draws ${nrg(d.age)}; without enough of it units take longer to arrive, strikes and spies come later and shields recharge slower.`;
  if (d.income) return `Produces ${d.income} Material per second. You can have at most ${S.MAX_INCOME} Material buildings.`;
  return sentence(d.info);
}
// Even-cost fights between this Age's units (or a defense and this Age's units), worked out the way sim.js fights them:
// the same Material on each side closes in from out of range, each side stops at its longest reach (a brawler walks in to
// its claws) and every weapon fires while the gap is inside its range and outside its minimum. Hits use sim.js damage()
// (type, penetration, Age, brace...), capped at one target's health (overkill is wasted) and shared out by blast radius on
// groups. Only anti-air weapons count against aircraft (GEP: only anti-air hits planes). It agrees with 24 of the 26 counter
// cases tools/counter-matrix.js plays out in full (bazookas vs tanks comes out about even; MG teams vs fighters is not counted).
const ROSTER = {}, DUEL = new Map();
function rosterOf(age) { // the units of this Age that the races in this match field
  const rs = g && g.players ? [...new Set(g.players.map(P => P.race || 'human'))] : ['human'], key = age + rs.join();
  return ROSTER[key] || (ROSTER[key] = [...new Set(Object.values(S.BUILDINGS).filter(d => d.age === age && d.cat === 'spawner' && d.unit && (!d.race || rs.includes(d.race))).map(d => d.unit))]
    .map(k => S.UNITS[k]).filter(U => U && !U.scout && !U.support && !U.commander && U.weapons.length));
}
function hitsOn(A, t) {
  const out = [];
  for (const w of A.weapons || []) {
    if (!S.MATRIX[w.type] || (t.cls === 'air' && w.type !== 'aa')) continue;
    const r = S.damage({ age: A.age, dmgMult: 1 }, w, { cls: t.cls, armor: t.armor, age: t.age });
    if (r.dmg > 0) out.push({ w, hit: Math.min(r.dmg, t.hp), spl: w.splash && t.cls !== 'air' && t.cls !== 'str' ? Math.min(3, 1 + w.splash / 25) : 1 });
  }
  return out;
}
// Value B loses for each unit of value A loses (null: neither can hurt the other).
function duel(A, B) {
  const id = A.name + '>' + B.name;
  if (DUEL.has(id)) return DUEL.get(id);
  const wa = hitsOn(A, B), wb = hitsOn(B, A);
  let res = null;
  if (wa.length || wb.length) {
    const C = Math.max(A.cost, B.cost) * 4, a0 = C / A.cost * A.hp, b0 = C / B.cost * B.hp, reach = l => l.length ? Math.max(...l.map(x => x.w.range)) : 0;
    const ra = reach(wa), rb = reach(wb), ma = Math.min(ra, ...wa.filter(x => x.w.melee).map(x => x.w.range)), mb = Math.min(rb, ...wb.filter(x => x.w.melee).map(x => x.w.range));
    const fire = (l, n, m, d) => l.reduce((s, x) => d <= x.w.range && d >= (x.w.minRange || 0) ? s + n * x.hit * Math.min(x.spl, Math.max(1, m)) / x.w.cd : s, 0);
    let ha = a0, hb = b0, d = Math.max(ra, rb) + 60;
    for (let t = 0; ha > 0 && hb > 0 && t < 180; t += 0.1) {
      const na = ha / A.hp, nb = hb / B.hp, da = fire(wa, na, nb, d), db = fire(wb, nb, na, d);
      hb -= da * 0.1; ha -= db * 0.1;
      const va = !wa.length || d > (A.brawl ? ma : ra) ? A.speed || 0 : 0, vb = !wb.length || d > (B.brawl ? mb : rb) ? B.speed || 0 : 0;
      d = Math.max(0, d - (va + vb) * 0.1);
    }
    res = (1 - Math.max(0, hb) / b0 + 0.02) / (1 - Math.max(0, ha) / a0 + 0.02);
  }
  DUEL.set(id, res);
  return res;
}
function matchups(F, self) {
  const rows = rosterOf(F.age).filter(U => U !== self && (self || !F.sea || U.sea)).map(U => [U, duel(F, U)]).filter(r => r[1] != null);
  const beats = rows.filter(r => r[1] >= 1.6).sort((a, b) => b[1] - a[1] || b[0].cost - a[0].cost).slice(0, 4), loses = rows.filter(r => r[1] <= 1 / 1.6).sort((a, b) => a[1] - b[1] || b[0].cost - a[0].cost).slice(0, 4);
  const chips = (l, c) => l.map(([U]) => `<span class="tt-chip ${c}">${esc(U.name)}</span>`).join('');
  if (!beats.length && !loses.length) return '<p class="mute">No one-sided match-ups this Age.</p>';
  return (beats.length ? `<div class="tt-mu"><span>${self ? 'Beats' : 'Holds off'}</span>${chips(beats, 'ok')}</div>` : '') + (loses.length ? `<div class="tt-mu"><span>${self ? 'Loses to' : 'Falls to'}</span>${chips(loses, 'bad')}</div>` : '');
}
const sec = (t, h) => `<div class="tt-sec"><div class="tt-st">${t}</div>${h}</div>`;
const kv = l => `<div class="tt-kv">${l.filter(Boolean).map(([a, b]) => `<span><i>${a}</i><b>${b}</b></span>`).join('')}</div>`;
function wTraits(w) {
  return [w.melee && 'melee', w.splash && `blast radius ${Math.round(w.splash)}`, w.minRange && `not closer than ${w.minRange}`, w.brace && `x${w.brace} against riders`, w.charge && `x${w.charge} first strike`,
    w.cleave && `cleaves ${w.cleave} around`, w.vsInf && `x${w.vsInf} against soldiers`, w.burn && 'sets on fire', w.sky && 'from the sky, ignores cover', w.jumps && `jumps to ${w.jumps} more`, w.level && 'level bombing'].filter(Boolean);
}
function weaponTable(ws) {
  ws = ws.filter(w => S.MATRIX[w.type]);
  if (!ws.length) return '';
  const tr = ws.map(w => [w.name, wTraits(w)]).filter(x => x[1].length);
  return `<table class="tt-w"><tr><th>Weapon</th><th>Type</th><th>Dmg</th><th>Every</th><th>DPS</th><th>Pen</th><th>Range</th><th>Hits</th></tr>` +
    ws.map(w => `<tr><td>${esc(w.name)}</td><td>${S.TYPES[w.type]}</td><td>${nf(w.dmg)}</td>${w.proj === 'bomb' ? '<td>pass</td><td>-</td>' : `<td>${nf(w.cd)}s</td><td>${nf(w.dmg / w.cd)}</td>`}<td>${nf(w.pen)}</td><td>${w.melee ? 'melee' : w.proj === 'bomb' ? 'below' : w.range}</td><td>${w.airOnly ? 'air' : w.air ? 'both' : w.seaOnly ? [w.sea && 'ships', w.asw && 'subs'].filter(Boolean).join(', ') : 'ground'}</td></tr>`).join('') + '</table>' +
    (tr.length ? `<div class="tt-tr">${tr.map(([n, l]) => (tr.length > 1 || ws.length > 1 ? `<b>${esc(n)}:</b> ` : '') + esc(l.join(', '))).join(' · ')}</div>` : '');
}
function unitSec(d, U) {
  const n = d.count || 1, out = U.cost * n * 60 / U.cycle, abil = S.specLines && (U.support || U.abil || U.weapons.some(w => w.spell)) ? S.specLines(U, 1) : [];
  const notes = [U.fly && (U.patrol ? `patrols the sky over the lane, short of the enemy base; fuel for ${U.fuel}s, then flies home to refuel` : U.sortie ? `drops its ${U.sortie} bombs in line as it passes over, then flies home to rearm${S.HAS_SEA ? '; goes for enemy ships too' : ''}` : U.raid ? `flies straight for its target, drops its ${U.ammo} bombs in line as it passes over and flies home` : U.fuel ? `flies; fuel for ${U.fuel}s, then flies home to refuel` : 'flies'),
    U.brawl && 'shoots while it walks in, claws whatever reaches it', U.scout && 'unarmed: it scouts'].filter(Boolean);
  return sec(d.fishing ? `One boat, replaced in ${U.cycle}s when sunk` : n > 1 ? `Sends ${n} every ${U.cycle}s` : d.special ? `Sends one every ${U.cycle}s${d.keep ? `, at most ${d.keep} alive` : ''}` : `Trains one every ${U.cycle}s`,
    `<div class="tt-unit"><div><b>${esc(U.name)}</b><small>${S.CLS[U.cls]}${U.fly ? ', aircraft' : ''} · worth ${U.cost}${notes.length ? ' · ' + esc(notes.join('; ')) : ''}</small>` +
    kv([['Health', nf(U.hp)], ['Armor', nf(U.armor)], ['Speed', nf(U.speed)], ['Sight', nf(S.sightOf({ def: U, kind: 'unit', weapons: U.weapons }))], !U.scout && !U.support && !U.fish && ['Output', `${nf(out)}/min`]]) + '</div></div>' +
    weaponTable(U.weapons) + (abil.length ? `<ul class="tt-ab">${abil.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : ''));
}
// Line works (moats, trenches, wire, claymores... where a branch adds them): what they do to whoever crosses them.
const MOVES = ['Foot', 'Horse', 'Wheeled', 'Tracked', 'Walker'];
function worksSec(d) {
  const pc = v => `${Math.round(v * 100)}%`, w = d.hit || d.burst || d.dot, P = d.post;
  let h = '';
  if (d.slow) h += `<div class="tt-tr">Enemies crossing keep this much of their speed${d.pin ? ' and cannot fight until they are out' : ''}:</div>` + kv(d.slow.map((v, i) => MOVES[i] && [MOVES[i], pc(v)]));
  if (P) h += kv([['Holds', `${P.n} of your infantry`], P.cover < 1 && ['Gunfire taken', pc(P.cover)], P.high && ['Range', `+${pc(P.high - 1)}`]]);
  if (w) h += kv([[d.dot ? 'Burns' : 'Hits', d.dot ? `${nf(w.dmg)}/s` : nf(w.dmg)], ['Type', S.TYPES[w.type] || w.type], ['Pen', nf(w.pen)], d.burst && ['Charges', `${w.charges}, +1 every ${w.rearm}s`], w.range && ['Reach', nf(w.range)]]);
  if (d.crush) h += kv([['Tanks flatten it in', `${d.crush}s`]]);
  if (d.ward) h += kv([['Dome', nf(d.ward.hp)], ['Recharges', `${nf(d.ward.regen)}/s after ${d.ward.delay}s`], ['Radius', nf(d.ward.r)]]);
  return h ? sec('On the line', h) : '';
}
function tipMore(k) { // [under the icon, right column]
  const d = S.BUILDINGS[k], st = S.STRUCT[d.age] || {}, U = d.unit && S.UNITS[d.unit], fake = { def: d, key: k, age: d.age, side: ME, level: 1, hq: false, picks: [] };
  const hp = d.hp || st.hp, ar = d.armor || st.armor, mine = d.cat === 'mine';
  let h = sec('Building', kv([['Cost', costOf(d)], !mine && ['Build time', `${nf(S.buildTime(d))}s`], d.draw && ['Draws', `${d.draw} ${nrg(d.age)}`], !mine && ['Health', nf(hp)], !mine && ['Armor', nf(ar)],
    d.income && ['Material', `+${d.income}/s`], d.income && ['Built', `${S.incomeCount(g, MEP)} of ${S.incomeCap ? S.incomeCap(g.players[MEP]) : S.MAX_INCOME}`], d.cat === 'strike' && ['Built', `${S.strikeCount(g, MEP)} of ${S.MAX_STRIKE}`], d.supply && [nrg(d.age), `+${d.supply}`]]));
  if (U) h += unitSec(d, U) + (!U.scout && !U.support && !U.fish ? sec(`Even-cost fights, Age ${d.age} units`, matchups(U, U)) : '');
  if (U && U.kits && U.kits.length) h += sec('Loadouts · paid per unit sent', `<ul class="tt-ab tt-kit">${U.kits.map(x =>
    `<li><b>${esc(x.name)}</b> <i>+${nf(x.fee)} each</i>: ${esc((x.lines || []).join(', ') || x.text)}</li>`).join('')}</ul>`); // paid loadouts, where a branch adds them
  if (d.line) h += worksSec(d);
  if (d.weapons && !U) h += sec(d.ap ? 'Weapons · HE or armor-piercing rounds, your choice' : 'Weapons', weaponTable(d.ap ? d.weapons.concat(d.ap) : d.weapons)) + sec(`Against Age ${d.age} units, cost for cost`, matchups({ name: d.name, weapons: d.weapons, cls: 'str', sea: d.sea, armor: ar, age: d.age, hp, cost: d.cost, speed: 0 }, null));
  if (d.abm) h += sec('Missile defense', kv([['Intercepts', `${Math.round(d.abm.chance * 100)}% per missile`], ['Reload', `${d.abm.reload}s`], ['Guards', `ICBMs headed into radius ${d.abm.radius}`]]));
  if (d.ram) h += sec('Counter-artillery', kv(S.ramRules(d)));
  if (d.shield) h += sec('Aegis veil', kv([['Absorbs', nf(d.shield.hp)], ['Radius', d.shield.radius], ['Recharge', `${nf(d.shield.regen)}/s`], ['After', `${d.shield.delay}s without hits`]]));
  if (d.strike) { const x = d.strike; h += sec('Strike', kv([['Every', `${x.cycle}s`], ['Damage', nf(x.dmg) + (x.shots ? ` x${x.shots}` : '')], ['Blast radius', x.splash], x.charge && ['Warning', `${x.charge}s`], x.flight && ['Flight', `${x.flight}s`], x.hqFrac && ['HQ', `${Math.round(1 / x.hqFrac)} hits destroy it`], d.aimR && ['Aim ring', d.aimR]])); }
  else if (d.cat === 'strike' && d.aimR) h += sec('Strike orders', `<p class="mute">Aim it at any spot on the map: every run lands inside a ring of ${d.aimR}.</p>`);
  if (d.mine) h += sec('Charge', kv([['Damage', nf(d.mine.dmg)], ['Type', S.TYPES[d.mine.type]], ['Pen', nf(d.mine.pen)], ['Blast radius', Math.round(d.mine.splash)], d.mine.burn && ['Fire', 'burns']]) + `<p class="mute">In the lane now: ${g.mines.filter(m => m.alive && m.side === ME).length}.</p>`);
  if (d.family) {
    const sp = S.SUPPORT[d.family], docs = sp.specs.filter(x => (x.minAge || 1) <= d.age && x.names[d.age - 1]).sort((a, b) => (a.minAge || 1) - (b.minAge || 1)); // oldest Age first (stable)
    h += sec(`Doctrines in Age ${d.age}`, `<div class="tt-docs">${docs.map(x => `<div><span class="dtag dt-${x.tag.toLowerCase()}">${esc(x.tag)}</span> <b>${esc(x.names[d.age - 1])}</b> <small>${esc(x.text)}</small></div>`).join('')}</div>` +
      `<p class="mute">${docEach(d.family)}: an Age ${d.age} building can adopt all ${S.docCap(fake)} it has opened. The first costs <b class="c">${S.specCost(fake)}</b>, each next one 50% more. The same kind of support building never stacks: the best one counts. Different kinds add up.</p>`);
  }
  let lh = '';
  if (!mine) { const uc = S.upgradeCost(fake), ut = S.upgradeText(fake); const lc = S.levelCap(fake); if (uc != null) lh += sec(`Upgrades · ${lc < S.MAX_LEVEL ? `level ${lc} in Age ${d.age}` : S.MAX_LEVEL + ' levels'}`, `<p>Level 2 costs <b class="c">${uc}</b>, each level after it 40% more.${lc < S.MAX_LEVEL ? ` Support buildings open ${S.SUP_LV_AGE} levels per Age, up to ${S.MAX_LEVEL} in Age ${S.MAX_AGE}.` : ''}${ut ? ` Next level: ${esc(ut)}.` : ''}</p>`); }
  const nx = d.next && S.BUILDINGS[d.next];
  if (nx) lh += sec(`Age ${nx.age} · ${eraOf(nx.age)}`, `<p>Once you reach Age ${nx.age}, upgrade it to a <b>${esc(nx.name)}</b>${nx.unit && S.UNITS[nx.unit] ? `, which ${d.cat === 'strike' ? 'launches' : d.fishing ? 'sends out a' : 'trains'} ${esc(S.UNITS[nx.unit].name)}` : ''}: it keeps its level${d.family ? ' and doctrines' : ''} and costs the difference in value (<b class="c">${nx.cost - d.cost}</b> at level 1). Until then it stays an Age ${d.age} building.</p>`);
  return !U && !d.weapons && !d.family ? ['', h + lh] : [lh, h]; // a short right column (walls, economy, mines...) takes the upgrades too
}
// The tooltip's count line: how many I have of this line (and which of them are still of an older Age), the Material building
// and mine limits, or the one-of-each rule.
function haveLine(k) {
  const d = S.BUILDINGS[k], h = haveOf(k), parts = [];
  if (oneOnly(d)) { if (!h.n) parts.push(d.family ? 'One of each support building: build it once, then upgrade it through the Ages' : d.faith ? 'One per side' : 'One per player'); }
  else if (h.n) {
    const old = h.by.filter(([x]) => x !== k);
    parts.push(`You have <b>${h.n}</b>` + (old.length ? ': ' + h.by.map(([x, c]) => `${esc(S.BUILDINGS[x].name)} ×${c}${x !== k ? ` (Age ${S.BUILDINGS[x].age})` : ''}`).join(', ') : '') + (h.cons ? ` · ${h.cons} going up` : ''));
  }
  if (d.cat === 'mine') parts.push(`Mines in the lane <b>${g.mines.filter(m => m.alive && mine(m)).length}</b> of ${S.MAX_MINES}`);
  if (d.income) parts.push(`Material buildings <b>${S.incomeCount(g, MEP)}</b> of ${S.incomeCap ? S.incomeCap(g.players[MEP]) : S.MAX_INCOME}`);
  if (d.cat === 'strike') parts.push(`Strike buildings <b>${S.strikeCount(g, MEP)}</b> of ${S.MAX_STRIKE}`);
  return parts.length ? `<div class="tt-have">${parts.join(' · ')}</div>` : '';
}
function tipHtml(k, full) {
  const d = S.BUILDINGS[k], P = g.players[MEP], mm = myMat(), e = asMe(() => S.buildRule(g, MEP, k));
  const sb = $('bbtns').querySelector(`[data-bb="${k}"]`), idx = sb && sb.dataset.slot < 9 ? +sb.dataset.slot + 1 : 0;
  const warn = e === 'Not enough Material' ? `Needs ${Math.ceil(costOf(d) - mm)} more Material` : e || '', shut = !!e && e !== 'Not enough Material'; // as the button's disabled
  const [lh, rh] = full ? tipMore(k) : ['', ''];
  return `<div class="tt-head"><div class="tt-name${d.name.length > 19 ? ' long' : ''}">${esc(d.name)}</div><b class="c${mm < costOf(d) ? ' poor' : ''}">${costOf(d)}</b></div><div class="tt-cols"><div class="tt-main">` +
    `${roleBox(d, k)}<p class="tt-what">${esc(full ? tipWhat(d) : tipShort(d))}</p>${haveLine(k)}<div class="tt-stat">${warn ? `<div class="bad">${esc(warn)}</div>` : ''}</div>${lh}</div>` +
    (full ? `<div class="tt-more">${rh}</div>` : '') + '</div>' +
    `<div class="tt-foot"><span>${shut ? '' : idx ? `<span class="kbd">${idx}</span> or click: place` : 'Click: place'}</span><span>${full ? 'Release <span class="kbd">Ctrl</span>: less' : 'Hold <span class="kbd">Ctrl</span>: more'}</span></div>`;
}
// Show the tooltip for a build bar button (or hide it with null). It sits above the bar, centred on the button.
function tipAt(btn) {
  const el = $('btip');
  TIP.btn = btn && g && g.mode === 'match' && !$('buildbar').hidden && S.BUILDINGS[btn.dataset.bb] ? btn : null;
  if (!TIP.btn) { if (!el.hidden) el.hidden = true; return; }
  const k = TIP.btn.dataset.bb, full = TIP.ctrl, h = tipHtml(k, full);
  if (h !== TIP.h) { el.innerHTML = h; TIP.h = h; el.classList.toggle('full', full); }
  el.hidden = false;
  const r = TIP.btn.getBoundingClientRect(), bar = $('buildbar').getBoundingClientRect(), w = el.offsetWidth, vw = document.documentElement.clientWidth;
  const left = Math.max(8, Math.min(vw - w - 8, r.left + r.width / 2 - w / 2));
  el.style.left = left + 'px'; el.style.bottom = (window.innerHeight - bar.top + 10) + 'px'; el.style.maxHeight = Math.max(160, bar.top - 18) + 'px';
  el.style.setProperty('--ax', Math.max(14, Math.min(w - 14, r.left + r.width / 2 - left)) + 'px');
}
const tipBtnAt = (x, y) => { const t = x >= 0 && document.elementFromPoint(x, y); return t && t.closest ? t.closest('#bbtns [data-bb]') : null; };
// It opens once the pointer rests on a button (TIP_REST), so sweeping across the bar on the way to the map opens nothing; from
// one button to the next it follows at once. Clicking a button (picking it to place) closes it until the pointer moves on.
const TIP_REST = 220;
document.addEventListener('pointermove', e => {
  if (e.pointerType && e.pointerType !== 'mouse') return;
  TIP.x = e.clientX; TIP.y = e.clientY;
  let b = e.target && e.target.closest ? e.target.closest('#bbtns [data-bb]') : null;
  if (TIP.off) { if (b && b.dataset.bb === TIP.off) b = null; else TIP.off = null; }
  if (TIP.btn || !b) { clearTimeout(TIP.wait); TIP.pend = null; if (b !== TIP.btn || (b && e.ctrlKey !== TIP.ctrl)) { TIP.ctrl = e.ctrlKey; tipAt(b); } return; }
  TIP.ctrl = e.ctrlKey; TIP.pend = b; clearTimeout(TIP.wait);
  TIP.wait = setTimeout(() => { // the bar may have been rebuilt meanwhile (Material changes redraw it): take the same building's new button
    if (TIP.pend !== b) return; TIP.pend = null;
    const n = b.isConnected ? b : tipBtnAt(TIP.x, TIP.y); if (n && n.dataset.bb === b.dataset.bb) tipAt(n);
  }, TIP_REST);
});
$('bbtns').addEventListener('pointerdown', e => { const b = e.target.closest('[data-bb]'); if (b) { TIP.off = b.dataset.bb; clearTimeout(TIP.wait); TIP.pend = null; tipAt(null); } });
document.addEventListener('mouseout', e => { if (!e.relatedTarget) { TIP.x = -1; tipAt(null); } }); // the pointer left the page
document.addEventListener('keydown', e => { if (e.key === 'Control' && !TIP.ctrl) { TIP.ctrl = true; if (TIP.btn) tipAt(TIP.btn); } });
document.addEventListener('keyup', e => { if (e.key === 'Control' && TIP.ctrl) { TIP.ctrl = false; if (TIP.btn) tipAt(TIP.btn); } });
window.addEventListener('blur', () => { TIP.ctrl = false; tipAt(null); });
$('bbtns').addEventListener('focusin', e => { const b = e.target.closest('[data-bb]'); if (b && b.matches(':focus-visible')) tipAt(b); });
$('bbtns').addEventListener('focusout', () => { if (TIP.btn && TIP.x < 0) tipAt(null); });
// Keep it current: Material, the button under the pointer after a tab switch (the bar's buttons are rebuilt), an art pack that loaded.
setInterval(() => {
  if (!TIP.btn) return;
  const over = !$('screen').hidden || !$('perks').hidden || !$('codex').hidden || !$('over').hidden;
  tipAt(over ? null : TIP.btn.isConnected ? TIP.btn : tipBtnAt(TIP.x, TIP.y));
}, 250);

// ---------- keep the base in view (GEP 2026-12-16) ----------
// "When you select a building the tooltip sometimes blocks the base": the building panel sits on the left, over your own base
// (each side sees its base on the left). After a tap opens or grows it over the spot you tapped, the camera glides sideways
// just enough to bring that spot out from under it; the view lets the camera go past the map's ends so this works at the edge
// too, and so you can drag the base out yourself. It waits out the double-click (group select) and skips Shift-clicks, so
// picking several buildings in a row is not thrown off; dragging or zooming stops it.
let glide = 0, glideT = 0, tapAt = null;
const stopGlide = () => { cancelAnimationFrame(glide); clearTimeout(glideT); glide = glideT = 0; };
cv.addEventListener('pointerdown', e => { stopGlide(); tapAt = e.button === 2 || e.shiftKey ? null : { x: e.clientX, y: e.clientY }; });
cv.addEventListener('wheel', stopGlide, { passive: true });
cv.addEventListener('pointerup', e => {
  const t = tapAt; tapAt = null;
  if (V3 && t && Math.hypot(e.clientX - t.x, e.clientY - t.y) <= 6) glideT = setTimeout(() => { glideT = 0; clearOfPanel(e.clientX, e.clientY); }, 470);
});
function clearOfPanel(x, y) {
  const P = $('selpanel'); if (P.hidden || aim || aimBack || place || !g || g.mode !== 'match') return;
  const r = P.getBoundingClientRect(), c = cv.getBoundingClientRect(), m = 24;
  if (x > r.right + m || x < r.left - m || y < r.top - m || y > r.bottom + m) return;
  const k = CW / c.width, sx = (x - c.left) * k, sy = (y - c.top) * k, far = r.left + r.right > c.left + c.right; // far: the player has moved the panel to the right half, so the way out is to the left
  const to = ((far ? Math.max(c.left + 60, r.left - 110) : Math.min(c.right - 60, r.right + 110)) - c.left) * k;
  const start = (far ? to < sx : to > sx) && View3D.dragStart(sx, sy); if (!start) return;
  const t0 = performance.now(), step = now => {
    const f = Math.min(1, (now - t0) / 380), ez = 1 - (1 - f) ** 3;
    View3D.dragTo(start, sx + (to - sx) * ez, sy); glide = f < 1 ? requestAnimationFrame(step) : 0;
  };
  glide = requestAnimationFrame(step);
}
// The panel sits just above the build bar, however tall the bar is (it used to overlap the bar's tabs by a few pixels).
if (window.ResizeObserver) new ResizeObserver(() => document.documentElement.style.setProperty('--bar-h', $('buildbar').offsetHeight + 'px')).observe($('buildbar'));

// ---------- panels the player can move (GEP 2026-12-27: "Allow players to move panels around") ----------
// Drag a panel and it stays there, in later matches too (on this device). GEP 2026-12-28: "allow players to move all of those little
// windows around (stats, timers, enemy army, mini map, upgrades available, etc)": it was their headers one had to find, and the new
// look had left next to nothing of them (the guide's picture, one of the timers), so now a panel is taken anywhere on it.
// A press that does not move is still the click it was: a header folds its panel. A button, or a row that opens something
// (MV_CLICK), gives its panel up only to a press that is held and pulled well away (MV_BTN, MV_HOLD), so clicking fast on Upgrade
// with a restless hand moves nothing. On the minimap the map moves the camera, so that panel goes by its frame or by the grip in
// its corner; and a finger scrolls the panels that scroll (MV_SCROLL), so to a finger these are their headers. A moved panel
// leaves the automatic layout: the others close up as if it were not there and it keeps the player's spot, held inside the window
// and under the top bar however it grows or the window shrinks. One that scrolls is never taller than the room between the two
// bars, as in its automatic place, and a tall one gives way at the window's lower edge, down to MV_LOW, so it can be put low, too.
// A double-click on its header or its rim, or Reset panels in the Menu, puts it back.
// A new panel: its id in MV_IDS, a header (.hp-head), and the lists of panels in next/juice.js; the looks come with .mv.
const MV_IDS = ['selpanel', 'guide', 'supups', 'ageups', 'built', 'testroom', 'timers', 'foes', 'minimap'], MV_SEL = MV_IDS.map(i => '#' + i).join(), MV_SCROLL = ['selpanel', 'guide', 'supups', 'ageups', 'built']; // MV_SCROLL: they scroll when the window is too low
const MV_TIP = 'Drag to move this panel', MV_BACK = MV_TIP + ' · double-click puts it back';
const MV_PULL = 5, MV_BTN = 10, MV_HOLD = 200, MV_CLICK = 'button,[data-tm],[data-ea],.mm-cap'; // px a press has to pull before the panel comes along; from what a click works on (MV_CLICK): more of them, and ms it has been held
const MV_LOW = 480; // px
let MV = {}; // id -> { x, r, y }: x from the window's left edge, or from its right one (r), whichever was nearer; y from the top
try { const o = JSON.parse(localStorage.getItem('lf.panels') || '{}'); for (const id of MV_IDS) { const p = o && o[id]; if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) MV[id] = { x: p.x, r: !!p.r, y: p.y }; } } catch (e) { MV = {}; /* storage blocked or spoilt: where they always were */ }
const mvOut = id => !!MV[id];
const mvBox = id => { const el = $(id); if (!el || el.hidden || mvOut(id)) return null; const r = el.getBoundingClientRect(); return r.width ? r : null; }; // a panel that is up and in its automatic place
function mvPlace(id) { // a moved panel to its spot; false: it is not a moved one
  const p = MV[id], el = $(id); if (!p || !el) return false;
  el.classList.add('moved'); if (el.hidden) return true;
  const top = topBottom(), vw = document.documentElement.clientWidth, low = innerHeight - 4, s = el.style, w = el.offsetWidth, x = Math.max(4, Math.min(vw - w - 4, p.r ? vw - p.x - w : p.x));
  let h = el.offsetHeight;
  if (MV_SCROLL.includes(id)) { const q = el.querySelector('#menu,.au') || el; h = Math.min(MV_LOW, h + q.scrollHeight - q.clientHeight); } // (with what it has scrolled away)
  const y = Math.max(top, Math.min(low - h, p.y));
  if (MV_SCROLL.includes(id)) { const least = Math.max(80, Math.min(MV_LOW, low - top)); s.maxHeight = Math.max(least, Math.min(low - y, low - top - $('buildbar').offsetHeight - 6)) + 'px'; }
  s.left = Math.round(x) + 'px'; s.top = Math.round(y) + 'px'; s.right = s.bottom = 'auto';
  return true;
}
function mvAll() { for (const id of MV_IDS) mvPlace(id); gdPlace(); suPlace(true); auPlace(true); blFit(); blPlace(true); if (!eaBox.hidden) eaPlace(); }
function mvSave() {
  try { if (Object.keys(MV).length) localStorage.setItem('lf.panels', JSON.stringify(MV)); else localStorage.removeItem('lf.panels'); } catch (e) { /* storage blocked: for this visit */ }
  mvLabel();
}
function mvLabel() { document.querySelectorAll('[data-panels]').forEach(b => { b.hidden = !Object.keys(MV).length; }); }
function mvReset(ids) {
  for (const id of ids) { if (!mvOut(id)) continue; delete MV[id]; const el = $(id); el.classList.remove('moved'); for (const k of ['left', 'top', 'right', 'bottom', 'maxHeight', 'zIndex']) el.style[k] = ''; }
  mvSave(); mvAll();
}
// What the pointer can take where it is: { el: the panel, h: its header or its rim, if it is on one, btn: it is on something to click }, or null
function mvGrip(e) {
  const t = e.target, el = t.closest && t.closest(MV_SEL); if (!el || t.closest('canvas,input,select,textarea')) return null;
  const btn = !!t.closest(MV_CLICK), h = t.closest('.hp-head,.gd-head,.mh,.mm-grip');
  if (e.pointerType === 'touch' && !h && MV_SCROLL.includes(el.id)) return null;
  if (t.clientHeight && t.scrollHeight > t.clientHeight && e.clientX > t.getBoundingClientRect().right - 16 && /auto|scroll/.test(getComputedStyle(t).overflowY)) return null; // (a scroll bar)
  return { el, h: btn ? null : h || (t === el ? el : null), btn };
}
let mvD = null; // the panel under the pointer's press; on: it is being moved
document.addEventListener('pointerdown', e => {
  const q = e.button === 0 && e.isPrimary && !mvD && mvGrip(e); if (!q) return;
  const r = q.el.getBoundingClientRect(); mvD = { el: q.el, id: q.el.id, p: e.pointerId, t: e.timeStamp, btn: q.btn, x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, on: false };
});
window.addEventListener('pointermove', e => {
  const d = mvD; if (!d || e.pointerId !== d.p) return;
  if (!(e.buttons & 1)) { mvEnd(e); return; } // (let go where the page could not see it)
  if (!d.on) {
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < (d.btn ? MV_BTN : MV_PULL) || d.btn && e.timeStamp - d.t < MV_HOLD) return;
    d.on = true; pressing = tmPress = eaPress = trPress = false; d.el.classList.add('mv-on'); try { d.el.setPointerCapture(d.p); } catch (er) { /* fine: the window hears it too */ }
    for (const id of MV_IDS) if ($(id)) $(id).style.zIndex = id === d.id ? 6 : ''; // the one moved last lies on top
  }
  const vw = document.documentElement.clientWidth, w = d.el.offsetWidth, x = Math.max(4, Math.min(vw - w - 4, e.clientX - d.dx)), right = x + w / 2 > vw / 2;
  const p = MV[d.id] = { x: Math.round(right ? vw - x - w : x), r: right, y: Math.round(e.clientY - d.dy) };
  mvPlace(d.id); p.y = parseInt(d.el.style.top); if (!d.told) { d.told = true; if (!eaBox.hidden) eaPlace(); } // (the plate the clocks and the enemy's army share parts at once)
});
function mvEnd(e) {
  const d = mvD; if (!d || e.pointerId !== d.p) return; mvD = null; if (!d.on) return;
  d.el.classList.remove('mv-on'); mvSave(); mvAll();
  const eat = v => { v.stopPropagation(); v.preventDefault(); }; window.addEventListener('click', eat, true); setTimeout(() => window.removeEventListener('click', eat, true), 0); // the click that ends a drag folds nothing
}
window.addEventListener('pointerup', mvEnd); window.addEventListener('pointercancel', mvEnd);
document.addEventListener('dblclick', e => { const q = mvGrip(e); if (q && q.h && mvOut(q.el.id)) mvReset([q.el.id]); });
document.addEventListener('pointerover', e => { // header and rim say how it goes; what has no tip of its own in the small panels too, until the player has moved one
  const el = e.target.closest && e.target.closest(MV_SEL), q = el && mvGrip(e); if (!el) return;
  const h = q && q.h, t = h ? mvOut(el.id) ? MV_BACK : MV_TIP : q && !q.btn && el.id !== 'selpanel' && el.id !== 'guide' && !Object.keys(MV).length ? MV_TIP : '';
  if ((h || el).title !== t) (h || el).title = t;
  if (h && h !== el && el.title) el.title = '';
});
window.addEventListener('resize', mvAll);

// ---------- new player guide (GEP 2026-12-17) ----------
// "Guide them to build eco buildings first, but not fall off building unit buildings and etc, warn them if they have inefficient
// energy and etc, it should not be too intrusive and should be able to be turned off and on at any moment."
// guide.js reads the battle as my side knows it and ranks its advice; this small panel at the top left (GEP 2026-12-23: "the
// guide is on the left"; the building panel opens under it, the timers sit top right, the minimap bottom right) shows the most urgent tip in full and the next two as one line each (click one to read it).
// A tip's button does its first step: start placing the building in its build bar tab, open the building's panel, or show a
// tab. "Got it" hides that tip for a while. The Guide button in the top bar, the panel's × and the I key turn it off and on, and
// the choice is remembered. UI only: it gives no orders of its own (its buttons do what the build bar and panels do), so online
// games stay in step. Its own timer, not a line in frame().
// Round 5 of the critics: it took a fifteenth of the screen and said "Age 2 ready" a third time. Now its headline stands with its button on
// one small card and what it means beside it under the pointer (or in the card, once the headline is pressed: that works by touch too);
// the other tips are a line each; the buildings that need me are one line that opens when the pointer rests on it or on a click, and
// stays open. Round 9: "calmer, one headline, one button": the other tips are pages, counted at the card's foot. With nothing pressing (GD_PRESS) the card is a single line. That the next Age is ready says the top bar: here only as headline.
const GD = { on: true, mem: null, game: null, open: null, html: '', pinged: new Set(), list: false, listAt: -1e9, dwell: 0 }; // list: the buildings' list is open (since listAt)
const GD_ROOM = 170; // the height it wants over an open building's panel: with its list open, so that it does not jump aside when that opens
const GD_PRESS = 60; // a tip from this rank on (guide.js pri), and every warning, comes with its button at once
try { GD.on = localStorage.getItem('lf.guide') !== '0'; } catch (e) { /* storage blocked: on for this visit */ }
$('guideB').classList.toggle('on', GD.on);
function guideOn(v, told) {
  GD.on = v; $('guideB').classList.toggle('on', v);
  try { localStorage.setItem('lf.guide', v ? '1' : '0'); } catch (e) { /* storage blocked */ }
  if (told) showAlert({ text: v ? 'Guide on' : 'Guide off · I or the Guide button brings it back', local: true });
  GD.html = ''; guideTick(true);
}
const GD_LV = { warn: 'gd-w', tip: 'gd-t', good: 'gd-g' };
function guideAct(a) { // the button for a tip's first step
  if (!a) return '';
  if (a.build) {
    const d = S.BUILDINGS[a.build], i = barTabs().indexOf(catOf(d));
    return `<button class="gd-go${myMat() < costOf(d) ? ' poor' : ''}" data-gd-build="${a.build}" title="${esc(CAT_SHORT[catOf(d)])} tab${i >= 0 ? ` (${TAB_KEYS[i]})` : ''}, then click your land">Build ${esc(d.name)} <span class="c">${costOf(d)}</span></button>`;
  }
  if (a.open != null) { const b = g.buildings.find(x => x.id === a.open && x.alive); return b ? `<button class="gd-go" data-gd-open="${b.id}">${b.hq ? 'Open your HQ' : 'Open ' + esc(b.def.name)}</button>` : ''; }
  if (a.market) return `<button class="gd-go" data-gd-market>Perk market <span class="k">P</span></button>`;
  if (a.tab) { const i = barTabs().indexOf(a.tab); return i < 0 || !barCats(g.players[MEP].age).includes(a.tab) ? '' : `<button class="gd-go" data-gd-tab="${a.tab}">${esc(CAT_SHORT[a.tab])} tab <span class="k">${TAB_KEYS[i]}</span></button>`; }
  return '';
}
// Where it goes: under the top bar at the left (under the test room's panel, if that is up). An open building panel tall enough to
// reach it keeps its place and the guide steps to its right, so neither ever covers the other.
function gdPlace() {
  const el = $('guide'); if (el.hidden) return;
  if (!mvPlace('guide')) {
    const bar = topBottom(), tr = mvBox('testroom'), a = mvBox('selpanel');
    let top = tr ? Math.round(tr.bottom + 6) : bar, left = '';
    if (a && top + Math.max(GD_ROOM, el.offsetHeight) + 8 > a.top) { top = bar; left = Math.round(a.right + 8) + 'px'; }
    el.style.top = top + 'px'; el.style.left = left;
    const bb = top > bar && mvBox('buildbar'), room = bb ? Math.max(96, Math.floor(bb.top - 8 - top)) + 'px' : ''; if (el.style.maxHeight !== room) el.style.maxHeight = room; // under the test room's panel it ends above the build bar and the list beside it, and scrolls
  }
  const r = el.offsetLeft + el.offsetWidth + 8; el.style.setProperty('--fx', Math.round(r + 244 > innerWidth ? el.offsetLeft - 248 : r) + 'px'); el.style.setProperty('--fy', el.offsetTop + 'px'); // where a tip's explanation stands: beside the card, on the side with room
}
if (window.ResizeObserver) { const o = new ResizeObserver(gdPlace); for (const id of ['guide', 'selpanel', 'topbar']) o.observe($(id)); } // at once when a panel opens or grows
// Below the tips: the buildings with a "!" over them (GEP 2026-12-24: "the guide will also tell them what buildings need
// attention"), one line each with what they have to offer; a click opens the building. Three lines, the rest behind "more".
const GD_NEEDS = 3;
function guideNeeds(need) { // (a single building is named at once: a line that says which is no longer than one that says how many)
  if (!need.length) return '';
  const few = need.length <= GD_NEEDS + 1, on = few || GD.needAll ? need : need.slice(0, GD_NEEDS), one = need.length === 1, open = one || GD.list;
  return `<div class="gd-need${open ? ' open' : ''}${one ? ' one' : ''}">` + (one ? '' : `<button class="gd-nh" data-gd-list aria-expanded="${open}"><i>!</i><span>${need.length} buildings need you</span><em></em></button>`) + '<div class="gd-nl">' +
    on.map(n => `<button data-gd-open="${n.id}" title="${esc(n.name + ': ' + n.items.join(', '))}. Click to open it"><b>${esc(n.name)}</b><span>${esc(n.items.join(', '))}</span></button>`).join('') +
    (few ? '' : `<button class="gd-more" data-gd-needs>${GD.needAll ? 'Show fewer' : `${need.length - GD_NEEDS} more`}</button>`) + '</div></div>';
}
function guideTick(now) { // now: right after a click on the panel (the press is over), so the press guard does not apply
  const el = $('guide');
  const show = GD.on && window.Guide && g && g.mode === 'match' && started && !g.winner && !g.result && $('screen').hidden && $('perks').hidden
    && $('codex').hidden && $('over').hidden && $('online').hidden && !(innerWidth < 720 && !$('selpanel').hidden); // narrow screens: the building panel first
  if (GD.game !== g) { GD.game = g; GD.mem = { snooze: {} }; GD.open = null; GD.list = false; GD.pinged = new Set(); GD.html = ''; }
  const list = show ? Guide.tips(S, g, MEP, MYK, GD.mem).slice(0, 3) : [];
  const need = show ? needList() : [];
  el.hidden = !list.length && !need.length;
  if (el.hidden || (pressing && !now)) return; // never swap buttons out from under a press
  const read = list.find(x => x.id === GD.open), top = read || list[0], calm = top && !read && top.lvl !== 'warn' && top.pri < GD_PRESS;
  const rest = list.filter(x => x !== top), more = rest.filter(x => x.id !== 'age').length;
  const pages = top && !calm && rest.length ? `<button class="gd-pg" data-gd-next="${list.indexOf(top)}" title="${esc('Next tip. Also: ' + rest.map(x => x.title).join(' · '))}">${list.indexOf(top) + 1}/${list.length}<em></em></button>` : ''; // which of the tips this is; a click turns to the next
  const html = `<div class="gd-head"><span>Guide</span><button class="x" data-gd-off title="Turn the guide off (I). The Guide button at the top turns it back on.">×</button></div>` +
    (top ? `<div class="gd-tip ${GD_LV[top.lvl]}${read ? ' open' : ''}"><button class="gd-ttl" data-gd-show="${top.id}" aria-expanded="${!!read}"><b>${esc(top.title)}</b>${calm && more ? `<em>+${more}</em>` : ''}</button><p>${esc(top.text)}</p><div class="gd-acts">${guideAct(top.act)}<button class="gd-ok" data-gd-ok="${top.id}" title="Got it: hide this tip for a while">Got it</button></div></div>` : '') +
    rest.map(x => `<button class="gd-row ${GD_LV[x.lvl]}${x.id === 'age' ? ' gd-said' : ''}" data-gd-show="${x.id}" title="Show this tip"><i></i><span>${esc(x.title)}</span></button>`).join('') +
    (need.length || pages ? `<div class="gd-foot${pages ? ' paged' : ''}">${pages}${guideNeeds(need)}</div>` : '');
  el.classList.toggle('calm', !!calm);
  if (html !== GD.html) { el.innerHTML = html; GD.html = html; }
  gdPlace();
  if (top && top.lvl === 'warn' && !GD.pinged.has(top.id)) { GD.pinged.add(top.id); el.classList.remove('ping'); void el.offsetWidth; el.classList.add('ping'); } // a new warning glows once
}
setInterval(guideTick, 500);
$('guideB').onclick = () => guideOn(!GD.on, true);
$('guide').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !g) return;
  const ds = b.dataset;
  if (ds.gdOff != null) guideOn(false, true);
  else if (ds.gdShow) GD.open = GD.open === ds.gdShow ? null : ds.gdShow; // (the open headline folds again)
  else if (ds.gdNext) { const l = Guide.tips(S, g, MEP, MYK, GD.mem).slice(0, 3), i = (+ds.gdNext + 1) % Math.max(1, l.length); GD.open = i && l[i] ? l[i].id : null; }
  else if (ds.gdList != null) { if (performance.now() - GD.listAt < 700) return; GD.list = !GD.list; } // (the pointer that came to press it has just opened it)
  else if (ds.gdOk) { const x = Guide.tips(S, g, MEP, MYK, GD.mem).find(o => o.id === ds.gdOk); GD.mem.snooze[ds.gdOk] = g.t + Guide.SNOOZE[x ? x.lvl : 'tip']; if (GD.open === ds.gdOk) GD.open = null; }
  else if (ds.gdNeeds != null) GD.needAll = !GD.needAll;
  else if (ds.gdTab) { barTab = ds.gdTab; renderBuildBar(); }
  else if (ds.gdOpen) { const o = g.buildings.find(x => x.id === +ds.gdOpen && x.alive); if (o) openBuilding(o); }
  else if (ds.gdMarket != null) openMarket(true);
  else if (ds.gdBuild) {
    const k = ds.gdBuild, d = S.BUILDINGS[k];
    barTab = catOf(d); renderBuildBar();
    const err = asMe(() => S.canBuild(g, MEP, k));
    if (err) toast(err === 'Not enough Material' ? `Not enough Material: ${d.name} costs ${costOf(d)}` : err);
    else if (place !== k) pickBar(k);
  }
  GD.html = ''; guideTick(true);
});
$('guide').addEventListener('pointerover', e => { // resting on the line opens the list
  if (e.pointerType !== 'mouse' || GD.list || !e.target.closest('[data-gd-list]')) return;
  clearTimeout(GD.dwell); GD.dwell = setTimeout(() => { if (GD.list || !$('guide').querySelector('[data-gd-list]:hover')) return; GD.list = true; GD.listAt = performance.now(); GD.html = ''; guideTick(true); }, 240);
});
document.addEventListener('keydown', e => { // I turns the guide on and off (G is a build tab's since 2026-12-23)
  if (keyOf(e) !== 'i' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || (e.target.closest && e.target.closest('input,select,textarea'))) return;
  if (!$('screen').hidden || !g || g.mode !== 'match') return;
  guideOn(!GD.on, true);
});

// ---------- input ----------
function openScreen(on) {
  $('screen').hidden = !on; $('resumeB').hidden = !started;
  if (on) { wasPaused = paused; setPaused(true); } else setPaused(wasPaused);
}
let wasPaused = false;
// Online, a pause is asked for and voted on (lockstep.js pauseTick, GEP 2026-12-23); the host alone sets the speed.
function setPaused(v) { if (NET()) { pressPause(); return; } paused = v; pauseView(); }
// The Pause button and Space in a match with friends: ask for a pause, agree to the one asked for, call my own request off, or
// end my pause, whichever fits now.
function pressPause() {
  const q = g.ask, [f, a] = g.paused ? ['pause', [false]] : !q ? ['pause', [true]] : q.by === MYSEAT ? ['pause', [false]] : ['pauseVote', [true]];
  act(f, a, r => { if (r) toast(r); pauseView(); });
}
function pauseView() {
  const p = isPaused(), net = NET(), q = net && !g.winner && g.ask || null, by = net && g.cmdrs && g.cmdrs[g.pausedBy], may = !p || !net || Lockstep.canResume(g, MYSEAT);
  setTxt($('pause'), p ? may ? 'Resume' : 'Paused' : q ? q.by === MYSEAT ? 'Asking…' : 'Accept pause' : 'Pause');
  $('pause').classList.toggle('on', p || !!q); $('paused').hidden = !p || !$('screen').hidden || !$('codex').hidden;
  const left = net && p && g.pauseLeft != null ? Math.max(0, Math.ceil(g.pauseLeft)) : null; // (no limit alone against AIs)
  $('pausedS').hidden = left == null;
  if (left != null) setTxt($('pausedS'), `${by.id === MYSEAT ? 'Your pause' : 'Paused by ' + by.name} · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left\n${by.id === MYSEAT ? 'Press Resume or Space to go on' : may ? by.name + ' left the match: anyone can press Resume' : `Only ${by.name} can end it sooner`}`);
  askView(q);
}
// The request on everyone's screen: Yes and No for the others, who has answered for the player who asked. The buttons are made
// once for each request, so a press is never lost to a redraw; the rest is text.
let askKey = '';
function askView(q) {
  const el = $('askbox'); el.hidden = !q; if (!q) { askKey = ''; return; }
  const mine = q.by === MYSEAT, who = g.cmdrs[q.by].name, all = Lockstep.voters(g, q.by), key = Net.info().code + ':' + q.by + ':' + mine;
  if (key !== askKey) {
    askKey = key;
    el.innerHTML = `<div class="eyebrow">Pause</div><b class="ak-t"></b><p class="ak-p"></p><div class="ak-bar"><i></i></div>
      <div class="ak-b">${mine ? '<button data-ask="off">Call it off</button>' : '<button class="primary" data-ask="yes">Yes, pause <span class="kbd">Space</span></button><button data-ask="no">No</button>'}</div>`;
    setTxt(el.querySelector('.ak-t'), mine ? 'You asked for a pause' : `${who} asks for a pause`);
  }
  const ans = c => q.yes.includes(c.id) ? 'yes' : q.no.includes(c.id) ? 'no' : 'no answer yet', me = all.find(c => c.id === MYSEAT), said = me && ans(me), s = Math.max(0, Math.ceil(q.left));
  setTxt(el.querySelector('.ak-p'), (mine || (all.length > 1 && said !== 'no answer yet') ? all.map(c => `${c.id === MYSEAT ? 'You' : c.name}: ${ans(c)}`).join(' · ')
    : all.length > 1 ? 'Half of the votes is enough' : `Up to 5 minutes, only ${who} can end it sooner`) + ` · ${s} s`);
  el.querySelector('.ak-bar i').style.width = Math.max(0, Math.min(100, q.left / Lockstep.ASK_S * 100)) + '%';
  el.querySelectorAll('[data-ask]').forEach(b => b.classList.toggle('on', b.dataset.ask === said));
}
$('askbox').onclick = e => {
  const b = e.target.closest('[data-ask]'); if (!b || !NET()) return;
  const v = b.dataset.ask; act(v === 'off' ? 'pause' : 'pauseVote', [v === 'yes'], r => { if (r) toast(r); pauseView(); });
};
// What became of a request or a pause, said once on every screen.
function pauseNews(e) {
  pauseView(); if (!NET() || !g.cmdrs[e.by]) return;
  const me = e.by === MYSEAT, who = g.cmdrs[e.by].name, say = (text, bad) => showAlert({ text, local: true, bad, ms: 3500 });
  const one = e.of === 1 && Lockstep.voters(g, e.by)[0]; // (a 1v1: the opponent by name)
  if (e.what === 'no') say(e.no ? me ? `No pause: ${one ? one.name : 'the others'} said no` : `No pause for ${who}` : me ? `No pause: ${one ? 'no answer from ' + one.name : 'not enough yes votes in time'}` : `No pause for ${who}: no answer in time`, me);
  else if (e.what === 'off') { if (!me) say(`${who} no longer asks for a pause`); }
  else if (e.what === 'end') say(me ? 'The battle goes on' : `${who} ended the pause`);
  else if (e.what === 'limit') say('5 minutes are over: the battle goes on');
}
function syncSpeed() { const sp = gameSpeed(); document.querySelectorAll('[data-sp]').forEach(x => x.classList.toggle('on', +x.dataset.sp === sp)); }
function netChip() {
  const el = $('netchip'); if (!el) return;
  const on = NET(); el.hidden = !on; if (!on) return;
  const i = Net.info(), far = i.guests.reduce((a, x) => (!a || x.ping > a.ping ? x : a), null); // (the host sees the friend with the longest way)
  const t = Net.online() ? `Room ${i.code}${i.host ? far && far.ping ? ` · ${far.name} ${far.ping} ms` : ' · host' : i.ping ? ` · ${i.ping} ms` : ''}${i.waitFor ? ` · waiting for ${i.waitFor}` : i.behind > 8 ? ' · catching up' : i.files ? ` · ${i.files.toLowerCase()}` : ''}` : 'Offline teams';
  if (el.textContent !== t) el.textContent = t;
  const q = !Net.online() ? '' : [i.host ? i.guests.map(x => `${x.name}: ${x.ping} ms to you and back${x.stuck > 4 ? ', the computer is behind' : ''}${x.files ? ', ' + x.files.toLowerCase() : ''}`).join('\n') : `${i.ping} ms to the host and back`, i.host ? 'Click: copy a lag report of everyone in the room' : ''].filter(Boolean).join('\n');
  if (el.title !== q) el.title = q; el.style.cursor = i.host && Net.online() ? 'var(--cur-press,pointer)' : '';
}
$('netchip').addEventListener('click', () => { if (NET() && Net.online() && Net.isHost()) Net.copyReport().then(ok => showAlert({ text: ok ? 'Lag report copied: paste it into a message' : 'The browser does not let the game copy', local: true, bad: !ok })); });
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const after = r => { if (typeof r === 'string') toast(r); if (menu) renderMenu(); };
  if (b.dataset.age != null && b.closest('#menu')) { act('ageUp', [], after); return; }
  if (b.dataset.market != null) { openMarket(!mkOpen()); return; } // the HQ panel's Perk market button
  if (b.dataset.hqwin) { openHQ(b.dataset.hqwin, true); return; } // the HQ's windows: the panel's buttons and the windows' tab strip
  if (b.closest('#menu')) {
    if (b.dataset.close != null) { if (!menu) { if (!sel) infoOff = true; sel = null; } closeMenu(); renderBuildBar(); $('selpanel').hidden = true; }
    else if (b.dataset.up != null) act('upgrade', [menu.b.id], after);
    else if (b.dataset.refit != null) act('refit', [menu.b.id], after);
    else if (b.dataset.refitall != null) act('refitMany', [(menu.ids ? picked() : groupOf(menu.b)).map(x => x.id)], after);
    else if (b.dataset.upall != null) { if (menu.ids) act('upgradeMany', [picked().map(x => x.id)], after); else act('upgradeGroup', [menu.b.key], after); }
    else if (b.dataset.spec) act('spec', [menu.b.id, +b.dataset.spec], after);
    else if (b.dataset.kit != null) act('kit', [kitTargets().map(x => x.id), +b.dataset.kit], after);
    else if (b.dataset.shells) act('shells', [shellTargets().map(x => x.id), b.dataset.shells], after); // artillery: HE or armor-piercing
    else if (b.dataset.wing) act('wing', [b.dataset.wids.split(',').map(Number), b.dataset.wing], after); // a carrier's air wing
    else if (b.dataset.muster) act('muster', [+b.dataset.muster], after);
    else if (b.dataset.aim != null) { if (aim) endAim(true); else startAim(menu.b, several() ? picked() : null); }
    else if (b.dataset.aimauto != null) orderAim(orderTargets(), { auto: true }, after);
    else if (b.dataset.faith) act('faith', [menu.b.id, b.dataset.faith], after); // a religion, or an Age's tenet
    else if (b.dataset.war) act('war', [menu.b.id, b.dataset.war], r => { if (!r) menu && delete menu.warLook; after(r); }); // a war doctrine, or an Age's tactic
    else if (b.dataset.warlook) { menu.warLook = menu.warLook === b.dataset.warlook ? null : b.dataset.warlook; renderMenu(); } // read a tactic of the tree
    else if (b.dataset.cmd) act('commander', [b.dataset.cmd], after);
    else if (b.dataset.sell != null) {
      const armed = menu.sellArm && performance.now() - menu.sellArm < SELL_ARM && menu.sellId === menu.b.id;
      if (armed) { const sb = menu.b, v = S.sellValue(g, sb); act('sell', [sb.id], r => { if (r) toast(r); else soldTexts([[sb.x, sb.y, v]]); renderBuildBar(); }); sel = null; closeMenu(); renderBuildBar(); }
      else { menu.sellArm = performance.now(); menu.sellId = menu.b.id; renderMenu(); setTimeout(() => { if (menu && menu.sellArm) renderMenu(); }, SELL_ARM + 50); }
    }
    else if (b.dataset.sellall != null) { // several selected: one order sells them all
      const mine = picked().filter(x => mineToSell(x)), key = sellKey(mine);
      if (sellArmed(key)) {
        act('sellMany', [mine.map(x => x.id)], r => {
          if (typeof r === 'string') toast(r);
          else if (r) { soldTexts(r.got); if (r.err) toast(r.n ? `${r.err}: sold ${r.n} of ${r.of}` : r.err); }
          renderBuildBar();
        });
        sel = null; closeMenu(); renderBuildBar();
      } else { menu.sellArm = performance.now(); menu.sellId = key; renderMenu(); setTimeout(() => { if (menu && menu.sellArm) renderMenu(); }, SELL_ARM + 50); }
    }
    return;
  }
  if (b.dataset.tab) { barTab = b.dataset.tab; renderBuildBar(); return; }
  if (b.dataset.bb) { pickBar(b.dataset.bb); return; }
  if (b.dataset.mclose != null) { openMarket(false); return; }
  if (b.dataset.mktab) { mkShowTab(b.dataset.mktab); return; }
  if (b.dataset.buyperk) { // the perk market: paid from my own Material
    const k = b.dataset.buyperk;
    act('buyPerk', [k], r => { if (r) toast(r); else showAlert({ text: `Perk bought: ${S.PERKS[k].name}`, local: true }); lastMk = ''; marketTick(); hud(); if (menu) renderMenu(); });
    return;
  }
  // the unit shop and hero upgrades (GEP 2026-12-21)
  const hqAfter = r => { if (typeof r === 'string') toast(r); lastMk = ''; marketTick(); if (menu) renderMenu(); };
  if (b.dataset.shop) { act('muster', [+b.dataset.n, b.dataset.shop], hqAfter); return; }
  if (b.dataset.train) { const U = S.UNITS[b.dataset.train]; act('commander', [b.dataset.train], r => { if (!r) showAlert({ text: `Training ${U.name}: ready in ${S.heroTime(b.dataset.train)} s`, local: true }); hqAfter(r); }); return; }
  if (b.dataset.hcancel) { act('heroCancel', [b.dataset.hcancel], hqAfter); return; }
  if (b.dataset.hutab) { huShowTab(b.dataset.hutab); return; }
  if (b.dataset.heroup) {
    const k = b.dataset.heroup, d = S.HERO_UPS[k];
    act('heroUp', [k], r => { if (!r) showAlert({ text: `${d.name}${d.ranks ? ' rank ' + S.heroRanks(g.players[MEP], k) : ''}: your ${S.HERO_NAME[d.hero].toLowerCase()} is stronger`, local: true }); hqAfter(r); });
    return;
  }
  if (b.dataset.sp) { if (!NET()) speed = +b.dataset.sp; else if (Net.isHost()) act('speed', [+b.dataset.sp]); else toast('Only the host sets the game speed'); syncSpeed(); }
  else if (b.dataset.s) runScenario(+b.dataset.s);
  else if (b.dataset.zoom) { zoomAt(b.dataset.zoom === 'in' ? 1.4 : 1 / 1.4, CW / 2, CH / 2); }
  else if (b.dataset.fit != null) { view = { z: FIT, x: 0, y: 0 }; clampView(); if (V3) View3D.fit(); }
  else if (b.dataset.home != null) goBase();
  else if (b.dataset.gfx != null && V3) { const st = View3D.gfx(), i = st.auto ? 0 : GFX_PICK.indexOf(st.level), nx = (Math.max(0, i) + 1) % GFX_PICK.length; if (nx === 0) View3D.gfx(st.level, true); else View3D.gfx(GFX_PICK[nx], false); gfxLabel(); }
  else if (b.dataset.panels != null) mvReset(MV_IDS);
  else if (b.dataset.shake != null) { shaky = !shaky; try { localStorage.setItem('lf.shake', shaky ? '1' : '0'); } catch (er) { /* storage blocked: for this visit */ } shakeLabel(); }
});
$('pause').onclick = () => setPaused(!isPaused());
$('lines').onclick = () => { lines = !lines; $('lines').classList.toggle('on', lines); };
$('startB').onclick = () => { if (window.Net && Net.online()) Net.leave(); newMatch(false, mapSel()); setPaused(false); };
$('onlineB').onclick = () => { $('screen').hidden = true; Net.show(true); };
if ($('isleB')) $('isleB').onclick = () => { if (window.Net && Net.online()) Net.leave(); newMatch(false, $('isleB').dataset.map || 'island'); setPaused(false); }; // a team game: you and your AI allies against as many AIs, on the map ui/title.js puts there
$('resumeB').onclick = () => openScreen(false);
$('sandB').onclick = () => { $('screen').hidden = true; $('codex').hidden = false; };
if ($('testB')) $('testB').onclick = () => { if (window.Net && Net.online()) Net.leave(); newMatch(false, testMap, true); setPaused(false); }; // the test room (on the coast unless its panel switched it inland)
$('menuB').onclick = () => NET() ? Net.show(true) : openScreen(true); // online, the menu shows the room (it does not pause everyone)
$('codexB').onclick = () => { $('codex').hidden = false; pauseView(); };
$('codexX').onclick = () => { $('codex').hidden = true; if (!started) $('screen').hidden = false; pauseView(); };
$('overB').onclick = () => {
  if (NET()) { if (Net.isHost()) Net.backToLobby(); else { $('over').hidden = true; Net.show(true); } return; }
  scenario ? runScenario(SCEN.indexOf(scenario)) : newMatch(false, g && g.mapKind, !!(g && g.test)); // the same map again
};
$('overM').onclick = () => { $('over').hidden = true; if (NET()) { Net.leave(); return; } openScreen(true); $('resumeB').hidden = true; };
$('diff').onchange = () => { if (g && g.mode === 'match') g.difficulty = $('diff').value; };
// race pickers on the title screen: remembered for next time (they apply to the next match)
for (const id of ['race', 'airace', 'mapsel']) {
  const el = $(id); if (!el) continue;
  try { const v = localStorage.getItem('lf.' + id); if (v && [...el.options].some(o => o.value === v)) el.value = v; } catch (e) { /* storage blocked */ }
  el.onchange = () => { if (id === 'race') { testRace = null; cursorRace(); } try { localStorage.setItem('lf.' + id, el.value); } catch (e) { /* storage blocked */ } };
}

const ptrs = new Map(); let drag = null, pinch = null;
cv.addEventListener('contextmenu', e => { if (aim) { e.preventDefault(); endAim(true); return; } if (place) { e.preventDefault(); setPlace(null); renderBuildBar(); } });
cv.addEventListener('pointerdown', e => {
  clearTimeout(aimBack); aimBack = 0; // taking over the camera cancels the trip back after aiming
  if (e.button === 2) return;
  cv.setPointerCapture(e.pointerId);
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: view.z, last: Math.hypot(a.x - b.x, a.y - b.y) }; drag = null; if (aim) aim.path = null; }
  else {
    const p = toWorld(e); drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false, start: V3 ? View3D.dragStart(p.sx, p.sy) : null };
    if (e.button === 0 && aimTargets().length > 1) { drag.path = aim.path = []; pathPoint(p); } // several strikes: a drag draws their path (the middle button still pans)
    else if (e.button === 0 && lineKey(place)) { // placing walls or line works: a drag from my land lays a row of them (the middle button still pans)
      const a = placeAt(place, groundAt(p), e.altKey);
      if (a && onMyLand(a)) drag.row = { a, pts: [a] };
    }
  }
});
cv.addEventListener('pointermove', e => {
  if (place && !ptrs.size) ghost = placeAt(place, groundAt(toWorld(e)), e.altKey);
  if (aim && e.pointerType !== 'touch') aimHover(e);
  if (!ptrs.has(e.pointerId)) return;
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const r = cv.getBoundingClientRect(), k = CW / r.width;
  if (pinch && ptrs.size === 2) {
    const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
    const cx = ((a.x + b.x) / 2 - r.left) * k, cy = ((a.y + b.y) / 2 - r.top) * k;
    if (V3) { zoomAt(d / pinch.last, cx, cy); pinch.last = d; } else zoomAt(pinch.z * d / pinch.d / view.z, cx, cy);
  } else if (drag) {
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 6) drag.moved = true;
    if (drag.path) { if (aim && aim.path === drag.path) pathPoint(toWorld(e)); }
    else if (drag.row) { if (drag.moved && place) { const p = groundAt(toWorld(e)); if (p) drag.row.pts = wallRow(place, drag.row.a, p); } }
    else if (drag.moved) { if (V3) { const p = toWorld(e); View3D.dragTo(drag.start, p.sx, p.sy); } else { view.x = drag.vx - dx * k / view.z; view.y = drag.vy - dy * k / view.z; clampView(); } }
  }
});
const endPtr = e => {
  ptrs.delete(e.pointerId);
  if (ptrs.size < 2) pinch = null;
  if (drag && drag.path && (!aim || aim.path !== drag.path)) drag = null; // aiming ended mid-drag (Esc, right-click)
  if (e.type === 'pointerup' && drag && drag.path && ptrs.size === 0) { pathPoint(toWorld(e), true); if (!commitPath()) tap(e); } // a short drag is a click
  else if (e.type === 'pointerup' && drag && drag.row && drag.moved && ptrs.size === 0 && place) { // a row of walls
    const k = place, pts = drag.row.pts;
    if (pts.length < 2) tap(e);
    else if (!pts.some(q => q.ok)) toast(S.spotErr(g, MEP, S.BUILDINGS[k], pts[0].x, pts[0].y) || 'No room for a wall here');
    else { buildRow(k, pts); if (!e.shiftKey) setPlace(null); }
  }
  else if (e.type === 'pointerup' && drag && !drag.moved && ptrs.size === 0) tap(e);
  if (ptrs.size === 0) { drag = null; if (aim) aim.path = null; }
};
cv.addEventListener('pointerup', endPtr); cv.addEventListener('pointercancel', endPtr);
cv.addEventListener('wheel', e => {
  e.preventDefault(); clearTimeout(aimBack); aimBack = 0;
  const p = toWorld(e); zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, p.sx, p.sy);
}, { passive: false });

function tap(e) {
  if (V3) return tap3d(e);
  const p = toWorld(e);
  if (aim) { commitAim(p); return; }
  if (place) { tapLand(p, e); return; }
  // units first (air drawn higher; none over my base), then buildings
  let best = null, bd = 18 / Math.max(1, view.z / 1.5) + 8;
  if (!overMyBase(p)) for (const o of g.units) { if (!o.alive || !seeable(o)) continue; const d = Math.hypot(o.x - p.x, o.y - (o.fly ? S.ALT : 0) - 8 - p.y); if (d < bd) { bd = d; best = o; } }
  if (!best) for (const o of g.buildings) { if (!o.alive || !seeable(o)) continue; const d = Math.hypot(o.x - p.x, o.y - 6 - p.y); if (d < o.r + 10 && d < bd + 20) { bd = d; best = o; } }
  if (best && best.kind === 'building' && mine(best) && g.mode === 'match') { if (e.shiftKey && !best.hq) shiftBuilding(best); else openBuilding(best); return; }
  if (best) { sel = best; menu = null; renderInfo(); return; }
  if (!(e.shiftKey && several())) { sel = null; closeMenu(); }
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (!$('codex').hidden) { $('codex').hidden = true; if (!started) $('screen').hidden = false; return; }
    if (mkOpen()) { openMarket(false); return; }
    if (aim) { endAim(true); return; }
    if (place) { setPlace(null); renderBuildBar(); return; }
    if (menu || sel) { sel = null; closeMenu(); return; }
    if (NET()) { Net.show($('online').hidden); return; }
    if (started) openScreen($('screen').hidden);
    return;
  }
  if (e.target.closest && e.target.closest('input,select,textarea')) return;
  if (!$('screen').hidden) return;
  if (e.key === ' ') { e.preventDefault(); if (!e.repeat || !NET()) setPaused(!isPaused()); return; } // (held down online, it would ask and call off in turns)
  if (e.key === '+' || e.key === '=') zoomAt(1.25, CW / 2, CH / 2);
  if (e.key === '-') zoomAt(0.8, CW / 2, CH / 2);
  if (!g || g.mode !== 'match' || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = keyOf(e);
  if (k === 'p' && !e.repeat) { toggleHQ('perks'); return; } // the perk market
  if (k === 'k' && g.test && !e.repeat) { testAct('testClear'); return; } // the test room: clear my units
  if (k === 'h' && !e.repeat) { toggleHQ('units'); return; } // the HQ's unit shop (GEP 2026-12-21)
  if (k === 'u' && !e.repeat) { toggleHQ('heroes'); return; } // hero upgrades (C upgrades a building since 2026-12-23)
  if (mkOpen() && hqWin === 'heroes') { const t = S.HERO_KINDS[+e.key - 1]; if (/^[1-9]$/.test(e.key) && t) huShowTab(t); return; } // 1-2: commander, champion
  if (mkOpen() && hqWin === 'units') return; // the build bar's keys wait
  if (mkOpen()) { const t = S.PERK_TAGS[+e.key - 1]; if (/^[1-9]$/.test(e.key) && t) mkShowTab(t[0]); return; } // 1-5: the market's tabs; the build bar's keys wait
  if (k === 'z') { goBase(); return; }
  if (k === 'x') { if (!e.repeat) goFight(); return; }
  if (/^[1-9]$/.test(e.key)) { const b = $('bbtns').querySelector(`[data-slot="${+e.key - 1}"]`); if (b && !b.disabled) pickBar(b.dataset.bb); } // the key goes with the slot
  const ti = k ? TAB_KEYS.indexOf(k.toUpperCase()) : -1, c = ti >= 0 && barTabs()[ti], age = g.players[MEP].age;
  if (c) { if (barCats(age).includes(c)) { barTab = c; renderBuildBar(); } else { const at = tabFrom(c, age); toast(at ? `${CAT_SHORT[c]} open in Age ${at}` : `No ${CAT_SHORT[c].toLowerCase()} in this Age`); } }
});

// ---------- camera keys (GEP 2026-12-23: "z moves you to your base, x moves you to where combat is happening") ----------
// Z is the Base button. X goes to the biggest fight my side can see; pressed again within FIGHT_AGAIN it goes on to the next one, and
// round again. A fight is where units are being hit: every unit hurt in the last 2 s, and the target of every unit or gun that
// fired in the last 2 s (a long gun in my base points at the front, not at itself). The camera keeps its zoom, but comes in to
// FIGHT_W across if it was further out. Only the camera moves, so nothing here is an order (online play needs none).
const FIGHT_R = 220, FIGHT_W = 900, FIGHT_AGAIN = 4000;
function goBase() { view = HOME(); clampView(); if (V3) View3D.home(); }
function fights() { // [{ x, y, n }], the biggest first. Counted by 50 px squares first, so a battle of hundreds takes no time
  const sq = new Map(), add = o => { const k = (o.x / 50 | 0) * 1e4 + (o.y / 50 | 0), b = sq.get(k); if (b) { b.x += o.x; b.y += o.y; b.n++; } else sq.set(k, { x: o.x, y: o.y, n: 1 }); };
  for (const l of [g.units, g.buildings]) for (const o of l) {
    if (!o.alive || !seeable(o)) continue;
    if (o.hurtT > g.t - 2) add(o);
    if (o.shotT > g.t) { const st = (o.ws || []).find(w => w.target && w.target.alive && seeable(w.target)); add(st ? st.target : o); }
  }
  let pts = [...sq.values()].map(b => ({ x: b.x / b.n, y: b.y / b.n, n: b.n }));
  const out = [], gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  while (pts.length && out.length < 6) {
    let best = null, top = null;
    for (const p of pts) { const f = { x: 0, y: 0, n: 0 }; for (const q of pts) if (gap(p, q) < FIGHT_R) { f.x += q.x * q.n; f.y += q.y * q.n; f.n += q.n; } if (!top || f.n > top.n) { best = p; top = f; } }
    if (out.length && top.n < 2) break; // a stray shot is no second fight
    out.push({ x: top.x / top.n, y: top.y / top.n, n: top.n });
    pts = pts.filter(q => gap(best, q) >= FIGHT_R * 2);
  }
  return out;
}
let fightSeen = []; // the fights X has just shown
function goFight() {
  const l = fights(), now = performance.now();
  if (!l.length) { showAlert({ text: 'No fighting in sight right now', local: true }); return; }
  if (fightSeen.length && (fightSeen[0].g !== g || now - fightSeen[fightSeen.length - 1].t > FIGHT_AGAIN)) fightSeen = [];
  let f = l.find(a => !fightSeen.some(b => Math.hypot(a.x - b.x, a.y - b.y) < FIGHT_R * 1.5));
  if (!f) { fightSeen = []; f = l[0]; }
  fightSeen.push({ x: f.x, y: f.y, t: now, g });
  if (!V3) { view.x = f.x - CW / view.z / 2; view.y = f.y + OY - CH / view.z / 2; clampView(); return; }
  const was = View3D.camera(); View3D.focus(f.x, FIGHT_W, f.y);
  const c = View3D.camera(); if (was.dist < c.dist) View3D.camera(Object.assign(c, { dist: was.dist }));
}

// ---------- faith: the Temple line (Temple > Church > Cathedral > Basilica) and its religions (GEP 2026-12-16) ----------
// The temple panel: choose the side's religion, then one tenet each Age; the codex lists every religion and tenet.
const FAITH_ICON = {
  blood: '<path d="M12 3c3 4.5 6 7.8 6 11a6 6 0 0 1-12 0c0-3.2 3-6.5 6-11z"/>',
  machine: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="6.5"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  light: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9L7 7M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  greed: '<circle cx="12" cy="12" r="9.5"/><path d="M12 12c-1.2-1.6-2.4-2.4-3.6-2.4a2.4 2.4 0 0 0 0 4.8c1.2 0 2.4-.8 3.6-2.4s2.4-2.4 3.6-2.4a2.4 2.4 0 0 1 0 4.8c-1.2 0-2.4-.8-3.6-2.4z"/>', // a coin struck with the endless sign
  stone: '<path d="M3 20l6-11 3 5 3-6 6 12z"/><path d="M7.5 15.5h3M14 13.5h2.5"/>',
  storm: '<path d="M13.5 2L5 13.5h6L9.5 22 19 10h-6.5z"/>',
  ancestors: '<path d="M12 3c-4 0-6.5 3-6.5 7 0 2.5 1 4 2.5 5v4.5l2-1.5 2 1.5 2-1.5 2 1.5V15c1.5-1 2.5-2.5 2.5-5 0-4-2.5-7-6.5-7z"/><circle cx="9.5" cy="10" r="1"/><circle cx="14.5" cy="10" r="1"/>'
};
ICON.faith = '<path d="M12 1.2l11.2 6.6v2.6H.8V7.8zM3 12.2h3.8v6.6H3zM10.1 12.2h3.8v6.6h-3.8zM17.2 12.2H21v6.6h-3.8zM1 20.2h22V23H1z"/>';
const faithSym = (k, col) => `<svg class="fsym" viewBox="0 0 24 24" fill="none" stroke="${col || 'currentColor'}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${FAITH_ICON[k] || ICON.faith}</svg>`;
const faithLines = e => `<small class="fgood">${/^\+/.test(e.good) ? '' : '+ '}${esc(e.good)}</small>${e.bad ? `<small class="fbad">− ${esc(e.bad)}</small>` : ''}`;
// my base's religion (on the island my ally chooses their own)
function faithPanel(b, P, mm) {
  const off = asMe(() => S.faithOffer(g, MEP));
  let h = '<div class="mc">Faith of your side</div>';
  if (!P.faith) {
    h += `<p class="mute">Choose one religion for your side, for the whole match. Each has a direction; most trade a small drawback for a bigger gift. Every later Age opens two or three tenets of your religion: you take one.</p><div class="faiths">`;
    h += Object.keys(S.FAITHS).map(k => { const f = S.FAITHS[k];
      return `<button class="mi fa" data-faith="${k}" style="--fc:${f.col}" ${mm < off.cost ? 'disabled' : ''}><span class="n"><span>${faithSym(k, f.col)} ${esc(S.faithName(f, P.age).replace('Religion of the ', '').replace('Religion of ', ''))}</span><span class="c p">${off.cost}</span></span><small><span class="dtag" style="background:${f.col};color:#111">${esc(f.tag)}</span> ${esc(f.theme)}</small><small class="fname">${esc(f.rite.n)}</small>${faithLines(f.rite)}</button>`; }).join('');
    return h + '</div>';
  }
  const f = S.FAITHS[P.faith.key], k = 1 + S.FAITH_LV * (b.level - 1);
  h += `<div class="fhead" style="--fc:${f.col}"><b>${faithSym(P.faith.key, f.col)} ${esc(S.faithName(f, P.age))}</b> <span class="dtag" style="background:${f.col};color:#111">${esc(f.tag)}</span><small>${esc(f.theme)}</small>${b.level > 1 ? `<small class="fgood">Level ${b.level}: blessings ${Math.round((k - 1) * 100)}% stronger</small>` : ''}</div>`;
  h += `<div class="mi on fa" style="--fc:${f.col}"><span class="n">✓ ${esc(f.rite.n)}</span>${faithLines(f.rite)}</div>`;
  for (let a = 2; a <= S.MAX_AGE; a++) {
    const list = f.tenets[a], took = P.faith.t[a];
    if (a > P.age) { h += `<small class="mute">Age ${a} opens: ${list.map(x => esc(x.n)).join(', ')}.</small>`; continue; }
    if (took != null) { h += `<div class="mc">Age ${a} tenet</div><div class="mi on fa" style="--fc:${f.col}"><span class="n">✓ ${esc(list[took].n)}</span>${faithLines(list[took])}</div>`; continue; } // taken: the choice alone, not what was passed over (GEP 2026-12-28)
    const open = off && off.kind === 'tenet' && off.age === a;
    h += `<div class="mc">Age ${a} tenet · choose one of ${list.length === 2 ? 'two' : 'three'}${open ? '' : ' (after the Age ' + (off && off.age) + ' tenet)'}</div><div class="faiths">` + list.map((x, i) => {
      if (!open) return `<div class="mi fa off" style="--fc:${f.col}"><span class="n">${esc(x.n)}</span>${faithLines(x)}</div>`;
      return `<button class="mi fa" data-faith="${a}:${i}" style="--fc:${f.col}" ${mm < off.cost ? 'disabled' : ''}><span class="n"><span>${esc(x.n)}</span><span class="c p">${off.cost}</span></span>${faithLines(x)}</button>`;
    }).join('') + '</div>';
  }
  return h;
}
// ---------- war doctrines: the War council line (War council > Staff college > General staff > Joint command > Strategy conclave) ----------
// GEP 2026-12-23: a military tactics building "that will function like the religion building ... Each new age will unlock more
// options to go deeper into a certain direction". The panel: pick one of the doctrines, then a tree of its branches (three; Logistics has two), one
// tactic of three in every later Age. A tap on any square of the tree reads it, the open Age's three stand below it with prices.
const WAR_ICON = {
  foot: '<path d="M4 14c0-5 3.5-8.5 8-8.5s8 3.5 8 8.5z"/><path d="M2.5 14h19M7 14v3.5c1.5 1.7 8.5 1.7 10 0V14M12 5.5v-2"/>',
  mob: '<path d="M6 15l3-5.5h6l2.5 3H21V15z"/><circle cx="9.5" cy="17" r="2"/><circle cx="17.5" cy="17" r="2"/><path d="M2 8h5M1.5 11.5h4M2 15h2"/>',
  guns: '<path d="M9 21V9c0-3 1.4-5.2 3-6.5C13.6 3.8 15 6 15 9v12z"/><path d="M9 17h6M9 12.5h6M4.5 9l2 1.2M19.5 9l-2 1.2M4 15h2.3M20 15h-2.3"/>',
  wings: '<path d="M12 8v11.5M12 10C9 6 5 5 2 5c.4 5 3.8 8 10 8.5M12 10c3-4 7-5 10-5-.4 5-3.8 8-10 8.5M9 21h6"/>',
  supply: '<path d="M3 12.5h8V21H3zM13 12.5h8V21h-8zM8 3.5h8v8H8zM12 3.5v3M7 12.5v3M17 12.5v3"/>',
  depth: '<path d="M3 21V10h3.5v2.5h3V10h5v2.5h3V10H21v11z"/><path d="M10 21v-3.5a2 2 0 0 1 4 0V21M12 10V3l4.5 1.7L12 6.4"/>',
  lead: '<path d="M6 21.5V2.5M6 4h13l-3.5 4.25L19 12.5H6M3.5 21.5h5"/>',
  arms: '<circle cx="12" cy="8" r="5"/><circle cx="8" cy="15" r="5"/><circle cx="16" cy="15" r="5"/>',
  fleet: '<circle cx="12" cy="4.5" r="2"/><path d="M12 6.5V21M8 10h8M4 13.5c.5 4.5 4 7.5 8 7.5s7.5-3 8-7.5M4 13.5l-1.7 2.4M4 13.5l2.4 1.7M20 13.5l1.7 2.4M20 13.5l-2.4 1.7"/>'
};
ICON.war = '<path d="M1 5.4L7.8 2.6l8.4 2.8L23 2.6v16l-6.8 2.8-8.4-2.8L1 21.4zM7 6v10l1.8.6v-10zM15.2 8v10l1.8-.6v-10z"/>';
const warSym = (k, col) => `<svg class="fsym" viewBox="0 0 24 24" fill="none" stroke="${col || 'currentColor'}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${WAR_ICON[k] || ICON.war}</svg>`;
const warTag = D => `<span class="dtag" style="background:${D.col};color:#111">${esc(D.tag)}</span>`;
function warPanel(b, P, mm) {
  const off = asMe(() => S.warOffer(g, MEP, b)), up = k => Math.round((k - 1) * 100);
  let h = '<div class="mc">War doctrine of your army</div>';
  if (!b.war) {
    h += `<p class="mute">The first rule of the doctrine you choose works at once.</p><div class="faiths">`;
    return h + off.list.map(k => { const D = S.DOCTRINES[k], wait = (D.from || 1) > P.age;
      return `<button class="mi fa" data-war="${k}" style="--fc:${D.col}" ${wait || mm < off.cost ? 'disabled' : ''}><span class="n"><span>${warSym(k, D.col)} ${esc(D.name.replace(' doctrine', ''))}</span><span class="c${wait ? '' : ' p'}">${wait ? 'Age ' + D.from : off.cost}</span></span><small>${warTag(D)} ${esc(D.theme)}</small><small class="fgood"><b>${esc(D.core.n)}.</b> ${esc(S.warText(D.core, S.warK(b, null)))}</small><small>Branches: ${D.paths.map(p => esc(p.n)).join(' · ')}</small></button>`; }).join('') + '</div>';
  }
  const D = S.DOCTRINES[b.war.key], K = S.warK(b, null), took = a => b.war.t[a], open = off && off.kind === 'tactic' ? off.age : 0;
  h += `<div class="fhead" style="--fc:${D.col}"><b>${warSym(b.war.key, D.col)} ${esc(D.name)}</b> ${warTag(D)}<small>${esc(D.theme)}</small>${b.level > 1 ? `<small class="fgood">Level ${b.level}: every number ${up(K)}% stronger</small>` : ''}</div>`;
  // the tree: a column for each branch, a row for each Age
  h += `<div class="wtree" style="--fc:${D.col};--n:${D.paths.length}"><i></i>` + D.paths.map((p, i) => { const n = S.warDepth(b, i); return `<b class="${n ? 'on' : ''}">${esc(p.n)}${n > 1 ? `<small>+${Math.round((n - 1) * S.WAR_FOCUS * 100)}%</small>` : ''}</b>`; }).join('');
  for (let a = 2; a <= S.MAX_AGE; a++) h += `<i>${a}</i>` + D.paths.map((p, i) => {
    const x = p.t[a - 2], st = took(a) === i ? 'on' : took(a) != null ? 'off' : a === open ? 'open' : 'lock', at = a + ':' + i;
    return `<button class="wt ${st}${menu.warLook === at ? ' look' : ''}" data-warlook="${at}" title="${esc(S.warText(x, S.warK(b, i, st === 'on' ? 0 : 1)))}">${st === 'on' ? '✓ ' : ''}${esc(x.n)}</button>`;
  }).join('');
  h += '</div>';
  const card = (x, a, i, cls, extra) => `<div class="mi fa ${cls}" style="--fc:${D.col}"><span class="n"><span>${cls === 'on' ? '✓ ' : ''}${esc(x.n)}</span><span class="c">${extra || ''}</span></span><small class="fgood">${esc(S.warText(x, i == null ? K : S.warK(b, i, cls === 'on' ? 0 : 1)))}</small></div>`;
  const lk = menu.warLook && menu.warLook.split(':').map(Number);
  if (lk && lk[0] !== open) h += card(D.paths[lk[1]].t[lk[0] - 2], lk[0], lk[1], took(lk[0]) === lk[1] ? 'on' : 'read', took(lk[0]) != null && took(lk[0]) !== lk[1] ? 'not taken' : 'Age ' + lk[0]);
  if (open) h += `<div class="mc">Age ${open} tactic · choose one of ${off.list.length === 2 ? 'two' : 'three'}</div><div class="faiths">` + off.list.map((x, i) => {
    const n = S.warDepth(b, i);
    return `<button class="mi fa" data-war="${open}:${i}" style="--fc:${D.col}" ${mm < off.cost ? 'disabled' : ''}><span class="n"><span>${esc(x.n)}</span><span class="c p">${off.cost}</span></span><small class="fgood">${esc(S.warText(x, S.warK(b, i, 1)))}</small><small>${esc(D.paths[i].n)}${n ? `: goes deeper, this branch grows to +${Math.round(n * S.WAR_FOCUS * 100)}%` : ''}</small></button>`; }).join('') + '</div>';
  else if (P.age < S.MAX_AGE) h += `<small class="mute">Age ${P.age + 1} opens the next row. Each further tactic in one branch makes that branch ${Math.round(S.WAR_FOCUS * 100)}% stronger.</small>`;
  h += '<div class="mc">In force</div><div class="faiths">' + card(D.core, 1, null, 'on');
  for (let a = 2; a <= S.MAX_AGE; a++) if (took(a) != null) h += card(D.paths[took(a)].t[a - 2], a, took(a), 'on');
  return h + '</div>';
}
// What a selected unit gets from its player's war doctrine at this moment, and an enemy's suppression
function warNow(u) {
  const pc = v => Math.round(Math.abs(v - 1) * 100), T = g.players[u.pl] && g.players[u.pl].war, out = [];
  if (T && u.wD) {
    const x = [u.wD > 1.004 && `+${pc(u.wD)}% damage`, u.wF > 1.004 && `+${pc(u.wF)}% fire rate`, u.wG > 1.004 && `+${pc(u.wG)}% range`, u.wS > 1.004 && `+${pc(u.wS)}% speed`, u.wT < 0.996 && `${pc(u.wT)}% less damage taken`, u.wH > 0 && `heals ${(u.wH * 100).toFixed(1)}% a second`, u.wk > 0 && T.g[u.wg] && T.g[u.wg].vet && `${u.wk} ${u.wk === 1 ? 'kill' : 'kills'}`].filter(Boolean);
    if (x.length) out.push(`${S.DOCTRINES[T.key].name.toLowerCase()}: ${x.join(', ')}`);
  }
  if (u.supT > g.t) out.push(`pinned down: ${Math.round(u.supK * 100)}% slower to move and fire`);
  return out.join(' · ');
}
// The codex: every doctrine with its branches, so a player can plan ahead
(function warCodex() {
  const slate = $('codex') && $('codex').querySelector('.slate');
  if (!slate || $('warCodex')) return;
  const sec = document.createElement('section'); sec.id = 'warCodex';
  sec.innerHTML = `<h3>War doctrines</h3><p class="mute" style="margin:4px 0 8px">Build a War council (Support tab; it becomes a Staff college, General staff, Joint command and Strategy conclave as you advance) and choose one war doctrine: ${S.WAR_COST.pick.slice(1).join(' / ')} Material in Age 1 / 2 / 3 / 4 / 5. Its first rule works at once. Ages 2 to 5 each open one tactic in each of its branches (three, Logistics two), and you take one (${S.WAR_COST.tactic.slice(2).join(' / ')} Material). Every further tactic in the same branch makes that branch ${Math.round(S.WAR_FOCUS * 100)}% stronger, and each level of the building makes every number ${Math.round(S.WAR_LV * 100)}% stronger. The choices belong to the building: sold or destroyed, they are gone, and a new one starts from nothing.</p>` +
    `<div class="fcodex">${S.DOCTRINE_KEYS.map(k => { const D = S.DOCTRINES[k], ln = x => `<small class="fgood">${esc(S.warText(x, 1))}</small>`;
      return `<div class="fcard" style="--fc:${D.col}"><b>${warSym(k, D.col)} ${esc(D.name)}</b> ${warTag(D)}<small class="mute">${esc(D.theme)}</small><div class="frow"><i>Core</i> <b>${esc(D.core.n)}</b>${ln(D.core)}</div>` +
        D.paths.map(p => `<div class="frow"><i>${esc(p.n)}</i>${p.t.map((x, j) => `<span><b>${j + 2}. ${esc(x.n)}</b>${ln(x)}</span>`).join('')}</div>`).join('') + '</div>'; }).join('')}</div>`;
  slate.appendChild(sec);
})();

// The codex: every religion with its rite and tenets, so a player can plan ahead
function faithCodex() {
  const slate = $('codex') && $('codex').querySelector('.slate');
  if (!slate || $('faithCodex')) return;
  const sec = document.createElement('section'); sec.id = 'faithCodex';
  sec.innerHTML = `<h3>Religions</h3><p class="mute" style="margin:4px 0 8px">Build a Temple (Support tab; it becomes an Abbey, Church, Cathedral and Basilica as you advance) and choose one religion for your side: ${S.FAITH_COST.pick.slice(1).join(' / ')} Material in Age 1 / 2 / 3 / 4 / 5. Its rite works at once; Ages 2 to 5 each open two or three tenets of that religion, and you take one (${S.FAITH_COST.tenet.slice(2).join(' / ')} Material). Upgrading the temple makes every blessing ${Math.round(S.FAITH_LV * 100)}% stronger per level; drawbacks never grow. The faith works while a finished temple stands.</p>` +
    `<div class="fcodex">${Object.keys(S.FAITHS).map(k => { const f = S.FAITHS[k];
      return `<div class="fcard" style="--fc:${f.col}"><b>${faithSym(k, f.col)} ${esc(f.name)}</b> <span class="dtag" style="background:${f.col};color:#111">${esc(f.tag)}</span><small class="mute">${esc(f.theme)}</small>` +
        (f.names ? `<small class="mute">Its name grows with your Ages: ${f.names.slice(1).map(esc).join(' › ')}</small>` : '') +
        `<div class="frow"><i>Rite</i> <b>${esc(f.rite.n)}</b>${faithLines(f.rite)}</div>` +
        [2, 3, 4, 5].map(a => `<div class="frow"><i>Age ${a}</i>${f.tenets[a].map(x => `<span><b>${esc(x.n)}</b>${faithLines(x)}</span>`).join('')}</div>`).join('') + '</div>'; }).join('')}</div>`;
  slate.appendChild(sec);
}
faithCodex();
// ---------- hover hotkeys (GEP 2026-12-17): point at one of your buildings, C upgrades it, B sells it ----------
// (Q and R until 2026-12-23, GEP: "C now upgrades instead of q and b now sells"; Q and R are now only build tabs.)
// C does what the panel's main upgrade does (a level, or the refit to the current Age once PR 40 is in), once per press (holding the key does not repeat). B takes a second press on
// the same building within HK_ARM: the first press only arms it and hangs a small "B again · sell +N" tag over the building, which
// fades by itself; Esc drops it, and B on another building arms that one instead. With the pointer anywhere else
// they do nothing. Both go through the same lockstep orders as the panel ('upgrade', 'sell'), so they work online.
const HK_ARM = 3000;
let hkHov = null, hkArm = null;
cv.addEventListener('pointermove', e => { if (e.pointerType === 'touch') return; const q = toWorld(e); hkHov = { sx: q.sx, sy: q.sy }; });
cv.addEventListener('pointerleave', () => { hkHov = null; });
// The building of mine under the pointer: the same reach as a click on a building (tap3d / tap), units ignored.
function hkBuilding() {
  if (!hkHov || !g || g.mode !== 'match') return null;
  const { sx, sy } = hkHov; let best = null, bd = 1e9;
  if (V3) {
    const k = Math.max(0.6, Math.min(1.6, View3D.zoomLevel() / 3));
    for (const o of g.buildings) {
      if (!o.alive || !mine(o) || (o.def && o.def.cat === 'mine')) continue;
      const p = View3D.toScreen(o.x, o.y, Math.min(30, topH(o) * 0.4)); if (p.behind) continue;
      const d = Math.hypot(p.x - sx, p.y - sy), lim = (o.hq ? 46 : o.def && o.def.cat === 'wall' ? 12 : 22) * k * 1.4;
      if (d < lim && d < bd) { bd = d; best = o; }
    }
  } else {
    const x = view.x + sx / view.z, y = view.y + sy / view.z - OY;
    for (const o of g.buildings) { if (!o.alive || !mine(o) || (o.def && o.def.cat === 'mine')) continue; const d = Math.hypot(o.x - x, o.y - 6 - y); if (d < o.r + 10 && d < bd) { bd = d; best = o; } }
  }
  return best;
}
function hkUpgrade(b) {
  if (b.hq) { toast('Click your HQ to advance the Age'); return; }
  // the panel's main upgrade: a building older than its side's Age is first refitted to the current Age (S.refit, PR 40), else it gains a level
  const id = b.id, refit = !!(S.refitKey && S.refitKey(g, b));
  act(refit ? 'refit' : 'upgrade', [id], r => {
    if (typeof r === 'string') { toast(r); return; }
    // the level or Age lands when the work is done (upgrade times, GEP 2026-12-21): the sim floats 'LEVEL n' / 'AGE n' then, and
    // the gold work bar over the building shows it meanwhile
    if (menu) renderMenu();
  });
}
function hkSell(b) {
  if (b.hq) { toast('Your HQ cannot be sold'); return; }
  const now = performance.now();
  if (!(hkArm && hkArm.id === b.id && now - hkArm.t < HK_ARM)) { hkArm = { id: b.id, t: now }; return; } // first press: arm only
  hkArm = null;
  const v = S.sellValue(g, b), x = b.x, y = b.y;
  act('sell', [b.id], r => { if (r) toast(r); else soldTexts([[x, y, v]]); renderBuildBar(); });
  if (menu && menu.b && menu.b.id === b.id && !several()) { sel = null; closeMenu(); }
}
// Capture phase on window: runs before the other keys (document, bubbling), so a key used here never does anything else.
window.addEventListener('keydown', e => {
  if (e.key === 'Escape' && hkArm) { hkArm = null; e.stopImmediatePropagation(); return; }
  const k = keyOf(e);
  if ((k !== 'c' && k !== 'b') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest && e.target.closest('input,select,textarea')) return;
  if (!g || g.mode !== 'match' || g.winner || g.result || aim || ptrs.size) return;
  if (['screen', 'codex', 'perks', 'over', 'online'].some(id => $(id) && !$(id).hidden)) return;
  const b = hkBuilding(); if (!b) return; // not on a building of mine
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.repeat) return; // a held key never upgrades twice or confirms a sale
  if (k === 'c') hkUpgrade(b); else hkSell(b);
}, true);
// The armed tag: a small DOM label over the building's top (drawn by the browser, so the 3D overlay needs no hook)
const hkTag = document.createElement('div'); hkTag.id = 'hkTag'; hkTag.hidden = true; document.body.appendChild(hkTag);
(function hkLoop() {
  requestAnimationFrame(hkLoop);
  const b = hkArm && g && g.buildings.find(x => x.id === hkArm.id && x.alive), left = hkArm ? HK_ARM - (performance.now() - hkArm.t) : 0;
  if (hkArm && (!b || left <= 0)) hkArm = null;
  if (!b || left <= 0 || $('screen') && !$('screen').hidden) { hkTag.hidden = true; return; }
  const p = V3 ? View3D.toScreen(b.x, b.y, barH(b)) : { x: (b.x - view.x) * view.z, y: (b.y + OY - view.y) * view.z - 24 * view.z };
  if (p.behind) { hkTag.hidden = true; return; }
  const r = cv.getBoundingClientRect(), s = r.width / CW, h = `<b class="kbd">B</b> again · sell <span class="mono">+${S.sellValue(g, b)}</span><i style="width:${(left / HK_ARM * 100).toFixed(1)}%"></i>`;
  if (hkTag.dataset.h !== h) { hkTag.innerHTML = h; hkTag.dataset.h = h; }
  hkTag.style.left = (r.left + p.x * s) + 'px'; hkTag.style.top = (r.top + p.y * s - 12) + 'px'; hkTag.classList.toggle('war', !!b.war); hkTag.hidden = false;
})();

// ---------- timers and stats (GEP 2026-12-17): a small panel under the top bar, on the right ----------
// "A small HUD with different timers and stats, including time until the next base strike, time until the next satellite pass".
// Only my own side's clocks (an enemy strike building is reported elsewhere). Rows show up only when they mean something: a strike
// row once I own a strike building, a satellite row once I own an uplink, and so on. Times are battle seconds, like the strike
// panel's "next launch in" (2x speed runs them twice as fast). A row of a building opens that building's panel on a click, the
// Age row opens the HQ. The header folds the panel down to one line (remembered on this device). Round 9 of the critics ("interface repeats 168/300
// and 'Age 2 ready'"): the rows the top bar has as well (units and their cap, an Age that is ready or on its way) are marked .said and not shown.
const TM_KIND = { icbm: 'ICBM launch', orbital: 'Orbital lance' };
let tmFold = false; try { tmFold = localStorage.getItem('lf.timers') === '0'; } catch (e) { /* storage blocked: start open */ }
const tmBox = document.createElement('div'); tmBox.id = 'timers'; tmBox.className = 'slate'; tmBox.hidden = true; tmBox.setAttribute('aria-label', 'Timers and stats'); document.body.appendChild(tmBox);
const tmClock = v => { const n = Math.max(0, Math.ceil(v)); return n >= 60 ? Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0') : n + 's'; };
// one row: label, value, optional bar (0..1 filled) and a building to open on a click
const tmRow = (o) => `<div class="tr${o.cls ? ' ' + o.cls : ''}${o.open != null ? ' go' : ''}"${o.open != null ? ` data-tm="${o.open}"` : ''}${o.tip ? ` title="${esc(o.tip)}"` : ''}><span class="tk">${o.k}</span><b class="mono">${o.v}</b>${o.f != null ? `<i class="tb"><i style="width:${(Math.max(0, Math.min(1, o.f)) * 100).toFixed(1)}%"></i></i>` : ''}</div>`;
// My strike buildings and intel buildings: the soonest of each kind, with how many there are.
function tmTimers(P) {
  const out = [], own = g.buildings.filter(b => b.alive && mine(b) && !b.hq), ratio = Math.max(0.05, P.ratio), rate = Math.max(0.05, P.rate);
  // base strikes: ICBM silo / orbital lance array run a cycle; the bomber wing sends a raid when its bombers are trained
  const stk = own.filter(b => b.def.cat === 'strike');
  if (stk.length) {
    let best = null;
    for (const b of stk) {
      let t, f;
      if (b.cons != null) { t = Infinity; f = b.cons; }
      else if (b.def.strike) { const c = S.strikeCycle(b); t = (c - b.timer) / ratio; f = b.timer / c; }
      else { const c = S.raidCycle(b); t = (1 - b.prog) * c / rate; f = b.prog; }
      if (!best || t < best.t || (t === best.t && f > best.f)) best = { b, t, f };
    }
    const b = best.b, name = b.def.strike ? TM_KIND[b.def.strike.kind] || 'Base strike' : 'Bomber raid', marked = S.aimOf(b).x != null;
    out.push(tmRow({ k: `${name}${stk.length > 1 ? ` <small>×${stk.length}</small>` : ''}`, v: best.t === Infinity ? `<small class="bw">building </small>${Math.floor(best.f * 100)}%` : tmClock(best.t), f: best.f, cls: 'stk', open: b.id,
      tip: `Next ${b.def.strike ? 'launch' : 'raid'} from your ${b.def.name}${marked ? ', on your marked spot' : ', at the target it picks itself'}. Click to open it and aim.` + (P.ratio < 1 ? ` Slowed to ${Math.round(P.ratio * 100)}% by low ${nrg(P.age)}.` : '') }));
  }
  // satellite passes (uplink, augur spire): every 30 s of charge the whole map shows for a while
  const R = g.reveal && g.reveal[ME];
  for (const [flag, label, period, now, what] of [['sat', 'Satellite pass', () => 30, R && R.all, 'whole map'], ['spy', 'Spy report', b => Math.max(16, 40 - 3 * (b.level - 1)), R && R.blds, 'enemy buildings']]) {
    const bs = own.filter(b => b.def[flag]); if (!bs.length) continue;
    let best = null;
    for (const b of bs) { const per = period(b), t = b.cons != null ? Infinity : (per - b.timer) / ratio; if (!best || t < best.t) best = { b, t, f: b.cons != null ? b.cons : b.timer / per }; }
    if (now > 0) out.push(tmRow({ k: label, v: `<span class="live">${what === 'whole map' ? 'map' : 'bases'} seen ${tmClock(now)}</span>`, f: 1, cls: flag === 'spy' ? 'sat spy on' : 'sat on', open: best.b.id, tip: `Your ${what} ${what === 'whole map' ? 'is' : 'are'} in view for ${Math.ceil(now)} s more` }));
    else out.push(tmRow({ k: `${label}${bs.length > 1 ? ` <small>×${bs.length}</small>` : ''}`, v: best.t === Infinity ? `<small class="bw">building </small>${Math.floor(best.f * 100)}%` : tmClock(best.t), f: best.f, cls: flag === 'spy' ? 'sat spy' : 'sat', open: best.b.id, tip: `Next ${label.toLowerCase()} from your ${best.b.def.name}: it reveals the ${what}` }));
  }
  // the next Age: researching, or saving up for it (Material and the time it takes at the current income)
  const hq = S.hqOf(g, MEP);
  if (P.research) { const T = S.AGE_TIME[P.age] || 1; out.push(tmRow({ k: `Age ${P.age + 1}`, v: tmClock(P.research), f: 1 - P.research / T, cls: 'age on said', open: hq && hq.id, tip: `Advancing to ${eraOf(P.age + 1, P)}` })); }
  else if (P.age < S.MAX_AGE) {
    const cost = S.ageUpCost(g, MEP), have = myMat(), inc = P.income, gap = cost - have;
    out.push(tmRow({ k: `Age ${P.age + 1}`, v: gap <= 0 ? '<span class="live">ready</span>' : inc > 0 ? '~' + tmClock(gap / inc) : '—', f: have / cost, cls: gap <= 0 ? 'age said' : 'age', open: hq && hq.id,
      tip: `${eraOf(P.age + 1, P)}: ${cost} Material. ${gap <= 0 ? 'Click your HQ to advance.' : `${Math.ceil(gap)} more; about ${tmClock(gap / Math.max(0.01, inc))} at your income if you spend nothing.`}` }));
  }
  // a perk offer still open while the battle runs (the first one holds the battle and has its own screen)
  // perks still to buy (the HQ's perk market: two more each Age, a slot left open is kept)
  const pl = S.perkSlots(g, MEP);
  for (const k of S.HERO_KINDS) { const t = S.heroTraining(g, MEP, k); if (t) out.push(tmRow({ k: S.HERO_NAME[k], v: tmClock(t.left), f: 1 - t.left / t.T, cls: 'age on hero', open: 'units', tip: `${S.UNITS[t.key].name} is training at your HQ. Click (or press H) to open the unit shop` })); } // heroes training at the HQ (GEP 2026-12-21)
  if (pl > 0) out.push(tmRow({ k: 'Perks to buy', v: `${pl}<small>/${S.PERKS_PER_AGE * P.age}</small>`, f: 1 - pl / (S.PERKS_PER_AGE * P.age), cls: 'perk', open: 'perks', tip: `You can buy ${pl} more ${pl === 1 ? 'perk' : 'perks'} (a slot left open is kept for later Ages). Click (or press P) to open the perk market` }));
  return out;
}
function tmStats(P) {
  const out = [];
  const n = S.armyOf(g, MEP, MYK), cap = S.unitCap(g, MEP, MYK), solo = !g.cmdrs || g.cmdrs.filter(c => c.side === ME).length < 2; // my own units against my own cap: allies have theirs
  out.push(tmRow({ k: 'Units', v: `${n}<small>/${cap}</small>`, f: n / cap, cls: n >= cap ? 'cap low said' : 'cap said',
    tip: (n >= cap ? 'At your unit cap: your buildings wait until your units fall' : `Your units on the field; at ${cap} your buildings stop sending more`) + (solo ? '' : '. Every player has a cap of their own: your allies\' units never count against yours') }));
  out.push(tmRow({ k: 'Kills · lost', v: `${P.kills}<small> · </small>${P.lost}`, cls: P.kills > 999 || P.lost > 999 ? 'kill long' : 'kill', tip: `Enemy units your side has killed, and units your side has lost` }));
  const veil = g.buildings.filter(b => b.alive && mine(b) && b.def.shield && b.cons == null);
  if (veil.length) { const sh = veil.reduce((a, b) => a + b.sh, 0), mx = veil.reduce((a, b) => a + b.shMax, 0); out.push(tmRow({ k: 'Aegis veil', v: Math.round(sh / mx * 100) + '%', f: sh / mx, cls: 'veil', open: veil[0].id, tip: 'Strength left in your veil over the base (it recharges after a few seconds without hits)' })); }
  return out;
}
function tmRender() {
  const on = g && g.mode === 'match' && started && !$('topbar').hidden && $('screen').hidden;
  tmBox.hidden = !on; if (!on) return;
  const P = g.players[MEP], t = tmTimers(P);
  const head = `<div class="hp-head" data-tmfold><span>Timers</span><b class="mono tclk" title="Battle time">${clock(g.t)}</b><button class="x" aria-label="${tmFold ? 'Show' : 'Hide'} the timers">${tmFold ? '+' : '−'}</button></div>`;
  const h = head + (tmFold ? (t[0] ? `<div class="tm">${t[0]}</div>` : '') : `<div class="tm">${t.join('')}${t.length ? '<div class="tsep"></div>' : ''}${tmStats(P).join('')}</div>`);
  if (tmBox.dataset.h !== h && !tmPress) { tmBox.innerHTML = h; tmBox.dataset.h = h; } // never swap a row out from under a press
}
let tmPress = false;
tmBox.addEventListener('pointerdown', () => { tmPress = true; });
window.addEventListener('pointerup', () => { tmPress = false; });
window.addEventListener('pointercancel', () => { tmPress = false; });
tmBox.addEventListener('click', e => {
  if (e.target.closest('[data-tmfold]')) { tmFold = !tmFold; try { localStorage.setItem('lf.timers', tmFold ? '0' : '1'); } catch (er) { /* ignore */ } tmRender(); return; }
  const r = e.target.closest('[data-tm]'), b = r && g.buildings.find(x => x.id === +r.dataset.tm && x.alive);
  if (r && r.dataset.tm === 'perks') { openMarket(true); return; }
  if (r && r.dataset.tm === 'units') { openHQ('units', true); return; }
  if (b) openBuilding(b);
});
setInterval(() => { if (g) tmRender(); }, 250);

// ---------- the enemy army in sight (GEP 2026-12-19): under the timers, on the right ----------
// "A table that will help players choose what to build: show them in a basic pie chart the enemy's VISIBLE unit break down of
// armor and recommend units to counter them ... very minimalistic and not instructive." A pie of the enemy units my side sees right
// now by armor class (sim.js CLS, what the damage table is keyed on), each weighted by what it is worth in Material, so two
// tanks outweigh a handful of archers. Under it the units of my own build bar that answer each part, with that part's share: a
// part's answer is the unit that wins the even-cost fight against it by the widest margin (duel(), the same fights the build
// bar tooltips' "Beats" chips come from), worked out per enemy unit type and added up. Unarmed enemies (scouts, healers, banner
// bearers) show in the pie but need no answer. Only what my side sees counts (S.visible: fog, scouts, watch posts, satellite
// passes); with nothing in sight it keeps the last sighting, dimmed, never what has happened since. Only this browser reads it:
// no orders, no sim change, so online games stay in step. A counter row picks that unit's spawner for placing, like its build bar
// button; the header folds the panel (remembered on this device).
const EA_CLS = ['inf', 'hinf', 'cav', 'veh', 'arm', 'air']; // pie order, clockwise from the top; legend order
const EA_NAME = { inf: 'Infantry', hinf: 'Heavy infantry', cav: 'Cavalry', veh: 'Vehicles', arm: 'Heavy armor', air: 'Aircraft' };
// one fixed colour per class, never by rank (the dataviz palette's dark steps, in an order that keeps every neighbour, the last
// and the first included, apart for colour-blind eyes on the panel's dark ground)
const EA_COL = { inf: '#d28e05', hinf: '#00a888', cav: '#e76624', veh: '#9887ef', arm: '#e24d8b', air: '#338ced' }, EA_OTHER = '#8a8f80';
const EA_MAX = 3; // counter rows at most (a fourth, for a tenth of the army, made the panel a list nobody reads)
let eaFold = false; try { eaFold = localStorage.getItem('lf.foes') === '0'; } catch (e) { /* storage blocked: start open */ }
const eaBox = document.createElement('div'); eaBox.id = 'foes'; eaBox.className = 'slate'; eaBox.hidden = true; eaBox.setAttribute('aria-label', 'Enemy army in sight'); document.body.appendChild(eaBox);
let eaGame = null, eaLast = null, eaPress = false, eaHi = null, eaKey = '', eaPicks = [];
// whole percentages that add up to 100 (largest remainder)
function eaPct(vs) {
  const t = vs.reduce((a, v) => a + v, 0) || 1, raw = vs.map(v => v * 100 / t), out = raw.map(Math.floor);
  let left = 100 - out.reduce((a, v) => a + v, 0);
  for (const i of raw.map((v, i) => i).sort((a, b) => (raw[b] - out[b]) - (raw[a] - out[a]))) { if (left <= 0) break; out[i]++; left--; }
  return out;
}
// The enemy units my side sees now: Material value by class and by unit type.
function eaScan() {
  const cls = {}, types = new Map(); let n = 0;
  for (const u of g.units) {
    if (!u.alive || u.side === ME || !S.visible(g, ME, u)) continue;
    const v = (u.cost || u.def.cost || 1) * (u.lvl || 1), c = u.cls || u.def.cls;
    n++;
    const k = cls[c] || (cls[c] = { c, v: 0, n: {} });
    k.v += v; k.n[u.def.name] = (k.n[u.def.name] || 0) + 1;
    types.set(u.def, (types.get(u.def) || 0) + v);
  }
  return { n, cls, types };
}
// My answers. Per enemy unit type in sight: the unit of my build bar (my Age, my race) that wins the even-cost fight against it by
// the widest margin (pikes for riders, riders for archers), so each part of the enemy army gets its own answer with that part's
// share of the value. When several win about as well (within EA_NEAR), the one the whole enemy army in sight hurts least goes.
// Ground is answered from the ground, as aircraft meet anti-air this panel cannot see, unless nothing on the ground can hurt it;
// aircraft by what can hit them. Ships answer only ships: they fight along the shore, not in the lane.
const EA_CAP = 8, EA_NEAR = 0.9; // an even-cost win past EA_CAP is as good as total (units that cannot hit back come out at 51)
function eaAnswers(own, types) {
  const armed = [...types].filter(([E]) => !E.scout && !E.support && E.weapons && E.weapons.length), tot = armed.reduce((a, x) => a + x[1], 0) || 1;
  const risk = new Map(), riskOf = U => { if (!risk.has(U)) risk.set(U, armed.reduce((a, [F, v]) => a + v * Math.min(EA_CAP, duel(F, U) || 0), 0) / tot); return risk.get(U); };
  const pick = new Map();
  for (const [E, v] of armed) {
    const can = own.filter(o => hitsOn(o.U, E).length && (!o.U.sea || E.sea)), ground = can.filter(o => !o.U.fly), pool = (E.cls === 'air' || !ground.length ? can : ground).map(o => ({ o, d: Math.min(EA_CAP, duel(o.U, E) || 0) }));
    const top = Math.max(0, ...pool.map(x => x.d)), near = pool.filter(x => x.d > 0 && x.d >= top * EA_NEAR);
    near.sort((a, b) => riskOf(a.o.U) - riskOf(b.o.U) || b.d - a.d || a.o.U.cost - b.o.U.cost);
    if (near.length) pick.set(near[0].o, (pick.get(near[0].o) || 0) + v);
  }
  const top = [...pick].sort((a, b) => b[1] - a[1] || a[0].U.cost - b[0].U.cost).slice(0, EA_MAX), pc = eaPct(top.map(x => x[1]));
  return top.map(([o], i) => ({ k: o.k, name: o.U.name, p: pc[i] })).filter(x => x.p > 0);
}
function eaCounters(types) {
  const P = g.players[MEP], own = [];
  for (const [k, d] of Object.entries(S.BUILDINGS)) {
    if (d.cat !== 'spawner' || !d.unit || !S.offered(P, d) || (d.sea && !S.HAS_SEA)) continue; // (no ships on a map without a coast)
    const U = S.UNITS[d.unit];
    if (U && !U.scout && !U.support && !U.commander && U.weapons && U.weapons.length && !own.some(o => o.U === U)) own.push({ k, U });
  }
  return eaAnswers(own, types);
}
// what the army is made of: one bar, a piece for each class in class order
function eaPie(parts) {
  return `<div class="ea-pie" role="img" aria-label="${esc(parts.map(p => `${p.name} ${p.p}%`).join(', '))}">${parts.map(p => `<i data-c="${p.c}" style="flex:${(p.f * 100).toFixed(1)} 1 0;--ec:${p.col}"></i>`).join('')}</div>`;
}
function eaBody(snap) {
  const known = EA_CLS.filter(c => snap.cls[c]), extra = Object.keys(snap.cls).filter(c => !EA_CLS.includes(c)).sort(), order = [...known, ...extra];
  const pc = eaPct(order.map(c => snap.cls[c].v)), tot = order.reduce((a, c) => a + snap.cls[c].v, 0) || 1;
  const parts = order.map((c, i) => ({ c, name: EA_NAME[c] || S.CLS[c] || c, col: EA_COL[c] || EA_OTHER, p: pc[i], f: snap.cls[c].v / tot }));
  const who = c => Object.entries(snap.cls[c].n).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ×${n}`).join(' · ');
  const leg = parts.map(p => `<div class="er" data-c="${p.c}" title="${esc(p.name + ': ' + who(p.c))}"><i class="ic ic-${EA_COL[p.c] ? p.c : 'army'}"></i><b class="mono">${p.p}<small>%</small></b><span class="ek">${esc(p.name)}</span></div>`).join(''); // (an emblem for each class; the names show while there is room for them, and in the tip)
  const picks = snap.picks.length ? `<div class="ea-st">Counter</div><div class="ea-cards">` + snap.picks.map(x => `<div class="cr${place === x.k ? ' on' : ''}" data-ea="${x.k}" title="${esc(S.BUILDINGS[x.k].name)}">${portrait(x.k, S.raceOf(g.players[MEP]))}<i class="fr"></i><span class="ek">${esc(x.name)}</span><b class="mono">${x.p}<small>%</small></b></div>`).join('') + '</div>' : ''; // (the same cards as in the build bar: what to press is found by its picture)
  return `<div class="ea-mix n${parts.length}">${eaPie(parts)}<div class="ea-leg">${leg}</div></div>${picks}`;
}
// Where it goes: straight under the timers; if it would run into the minimap or the build bar, only its header shows.
function eaPlace() {
  const own = mvPlace('foes'); tmBox.classList.toggle('own', own || !mvBox('timers')); const tm = mvBox('timers'); // (one of the two was moved away: each has a whole plate of its own; a little taller, so measured after)
  if (own) { eaBox.style.setProperty('--up', '0px'); return innerHeight; } // where the player put it
  const top = tm ? tm.bottom + 6 : topBottom();
  eaBox.style.top = Math.round(top) + 'px'; eaBox.style.setProperty('--up', (tm ? Math.round(top - tm.top) : 0) + 'px'); // (one panel for both: its plate hangs here and reaches up behind the timers)
  const left = window.innerWidth - eaBox.offsetWidth - 16; let floor = window.innerHeight - 8;
  for (const id of ['guide', 'buildbar', 'minimap']) { const r = mvBox(id); if (r && r.right > left) floor = Math.min(floor, r.top - 6); }
  return floor - top;
}
if (window.ResizeObserver) { const o = new ResizeObserver(() => { if (!eaBox.hidden) eaPlace(); }); for (const el of [$('topbar'), tmBox]) o.observe(el); } // at once when what it hangs under grows
function eaRender() {
  const on = g && g.mode === 'match' && started && !$('topbar').hidden && $('screen').hidden;
  eaBox.hidden = !on; if (!on) return;
  if (eaGame !== g) { eaGame = g; eaLast = null; eaKey = ''; }
  const room = eaPlace(), snap = eaScan();
  if (snap.n) eaLast = { t: g.t, n: snap.n, cls: snap.cls, types: snap.types };
  const s = snap.n ? eaLast : eaLast && { ...eaLast, old: true };
  // the answers change only with what is in sight and with my own Age: worked out again only then (a last sighting gets the
  // answers of my Age now, not of the Age I was in when I saw it)
  const key = s ? MEP + ':' + g.players[MEP].age + ':' + [...s.types].map(([d, v]) => d.name + v).join() : '';
  if (s && key !== eaKey) { eaKey = key; eaPicks = eaCounters(s.types); }
  if (s) s.picks = eaPicks;
  const tag = !s ? '' : s.old ? `<b class="mono old" title="Last enemy units seen">${clock(g.t - s.t)}</b>` : `<b class="mono" title="Enemy units in sight">${s.n}</b>`;
  const head = `<div class="hp-head" data-eafold><span>Enemy army</span>${tag}<button class="x" aria-label="${eaFold ? 'Show' : 'Hide'} the enemy army">${eaFold ? '+' : '−'}</button></div>`;
  const h = head + (eaFold ? '' : `<div class="ea${s && s.old ? ' old' : ''}">${s ? eaBody(s) : '<div class="ea-none">None in sight</div>'}</div>`);
  if (eaBox.dataset.h !== h && !eaPress) { eaBox.innerHTML = h; eaBox.dataset.h = h; eaLight(); }
  // no room between the timers and the minimap (or the build bar): only the header shows until there is
  eaBox.classList.remove('tight');
  if (eaBox.offsetHeight > room) eaBox.classList.add('tight');
}
function eaLight() { for (const el of eaBox.querySelectorAll('[data-c]')) el.classList.toggle('dim', !!eaHi && el.dataset.c !== eaHi); } // one class lit, legend and pie
eaBox.addEventListener('pointerover', e => { const c = e.target.closest('[data-c]'), v = c ? c.dataset.c : null; if (v !== eaHi) { eaHi = v; eaLight(); } });
eaBox.addEventListener('pointerleave', () => { if (eaHi) { eaHi = null; eaLight(); } });
eaBox.addEventListener('pointerdown', () => { eaPress = true; });
window.addEventListener('pointerup', () => { eaPress = false; });
window.addEventListener('pointercancel', () => { eaPress = false; });
eaBox.addEventListener('click', e => {
  if (e.target.closest('[data-eafold]')) { eaFold = !eaFold; try { localStorage.setItem('lf.foes', eaFold ? '0' : '1'); } catch (er) { /* ignore */ } eaRender(); return; }
  const r = e.target.closest('[data-ea]');
  if (r && S.BUILDINGS[r.dataset.ea] && !$('buildbar').hidden) { pickBar(r.dataset.ea); eaRender(); }
});
setInterval(() => { if (g) eaRender(); }, 500);

// ---------- the test room (GEP 2026-12-19) ----------
// "A test mode, an immortal AI that will ONLY defend ... it will always be able to counter what I send, this will be a test
// room"; "a way to kill all attacking units, so I can let it rebuild"; "an immortal wall at the center of the map so I can also
// test attacks". A small panel under the top bar on the left, in a test room only: clear my units (K), raise or drop the
// middle wall, +10,000 Material, the map, and what the red side has up.
// GEP 2026-12-20: "The test room should be on the coast map": it opens on the Coast map (ships too: the middle wall runs on
// across the sea and red guards its shore with sea defenses); the panel's map button starts it again inland, or back.
// GEP 2026-12-26: "On the test room the player can also set the Age he wants to test": five buttons, one an Age. A later Age comes
// at once and free, for red too, and my buildings stay as after any Age-up (the Upgrade to Age N menu moves them on). An earlier
// Age is a new test room on the same ground, with the same races and wall and with my Material and what my buildings cost in
// hand; it takes my base away, so it asks for a second press when there is one. The room opens again in the Age picked last.
// GEP 2026-12-28: "Allow the player to choose his race for the test room": four faces, one a race. Another race is a new test
// room too, by the same rules as an earlier Age: the same map (my half becomes that race's land), Age, wall and red race, with
// my Material and what my buildings cost.
// The room keeps my race until I pick another one there or on the title screen; matches keep the title screen's.
let testMap = 'coast', testAge = 1, testRace = null, trAsk = null; // testRace: null, the title screen's. trAsk: the earlier Age or other race pressed once, { k, t }
const testNote = coast => coast
  ? 'It counters what you send with defenses, sea defenses on its shore too, rebuilds at once and follows your Age. A wall that cannot fall stands across the middle, on land and across the sea: your units and ships stop there and attack it. Drop it to send them at the base. K clears your units off the field. Pick your race and the Age to test in the panel on the left.'
  : 'It counters what you send with defenses, rebuilds at once and follows your Age. A wall that cannot fall stands across the middle: your units stop there and attack it. Drop it to send them at the base. K clears your units off the field. Pick your race and the Age to test in the panel on the left.';
const trBox = document.createElement('div'); trBox.id = 'testroom'; trBox.className = 'slate'; trBox.hidden = true; trBox.setAttribute('aria-label', 'Test room'); document.body.appendChild(trBox);
function testAct(f, a) { act(f, a || [], r => { if (typeof r === 'string') toast(r); trRender(true); }); }
const trMine = () => g.buildings.filter(b => b.alive && b.pl === MEP && !b.hq);
const trAsked = k => !!(trAsk && trAsk.k === k && performance.now() - trAsk.t < SELL_ARM);
function trPick(a) { // an Age button
  const P = g.players[MEP];
  if (a === P.age) { trAsk = null; trRender(true); return; }
  if (a > P.age) { trAsk = null; testAge = a; testAct('testAge', [a]); return; }
  if (trConfirm(a)) { testAge = a; trAgain({ age: a }); }
}
function trRace(k) { // a race button
  if (k === g.players[MEP].race) { trAsk = null; trRender(true); return; }
  if (trConfirm(k)) { testRace = k; trAgain({ race: k }); }
}
function trConfirm(k) { // starting over takes my base away: a second press when there is one
  if (trMine().length && !trAsked(k)) { trAsk = { k, t: performance.now() }; trRender(true); return false; }
  trAsk = null; return true;
}
function trAgain(o) { // a new test room from the same seed, with everything but o as it is now
  const P = g.players[MEP];
  newMatch(false, g.mapKind, { age: o.age || P.age, wall: g.test.wall, mat: P.mat + trMine().reduce((v, b) => v + (b.paid || 0), 0), seed: matchSeed, races: g.players.map(Q => Q.id === MEP && o.race || Q.race) });
  setPaused(false); trRender(true);
}
function trRaces() {
  const P = g.players[MEP], base = trMine().length > 0, name = k => S.RACES[k].name, ks = Object.keys(S.RACES), ask = ks.find(k => k !== P.race && trAsked(k));
  const tip = k => k === P.race ? 'The race you play' : `Start the test room again as ${name(k)}, on the same map and in the same Age.${base ? ' Your buildings go; what they cost comes back as Material' : ''}`;
  return `<div class="tra trr" role="group" aria-label="Your race"><span aria-live="polite">${ask ? `<em>Press ${esc(name(ask))} again to start over</em>` : `Race <em>${esc(name(P.race))}</em>`}</span>
    <div>${ks.map(k => `<button data-trace="${k}" class="${k}${k === P.race ? ' on' : k === ask ? ' ask' : ''}" aria-pressed="${k === P.race}" aria-label="${esc(name(k))}" title="${esc(name(k))}. ${tip(k)}"><i></i></button>`).join('')}</div></div>`;
}
function trAges() {
  const P = g.players[MEP], base = trMine().length > 0, ask = [1, 2, 3, 4, 5].find(a => a < P.age && trAsked(a));
  const tip = a => a === P.age ? 'The Age you are in' : a > P.age ? `Go to Age ${a} at once, free. Red comes along; your buildings stay in their Age until you upgrade them`
    : `Start the test room again in Age ${a}, on the same ground.${base ? ' Your buildings go; what they cost comes back as Material' : ''}`;
  return `<div class="tra" role="group" aria-label="Age to test"><span aria-live="polite">${ask ? `<em>Press ${ask} again to start over</em>` : `Age <em>${esc(eraOf(P.age, P))}</em>`}</span>
    <div>${[1, 2, 3, 4, 5].map(a => `<button data-tage="${a}" class="mono${a === P.age ? ' on' : a === ask ? ' ask' : ''}" aria-pressed="${a === P.age}" aria-label="Age ${a}, ${esc(eraOf(a, P))}" title="${esc(eraOf(a, P))}. ${tip(a)}">${a}</button>`).join('')}</div></div>`;
}
function trRender(force) {
  const on = !!(g && g.test && g.mode === 'match' && started && !$('topbar').hidden && $('screen').hidden);
  trBox.hidden = !on; if (!on) return;
  let def = 0, aa = 0, sea = 0, lv = 1, mine = 0, units = 0;
  for (const b of g.buildings) if (b.alive && b.side !== ME && !b.hq && !b.mid) { if (b.def.cat === 'defense' && b.def.weapons) { if (b.def.sea) sea++; else if (b.def.weapons.every(w => w.airOnly)) aa++; else def++; lv = Math.max(lv, b.level); } }
  for (const m of g.mines) if (m.alive && m.side !== ME) mine++;
  for (const u of g.units) if (u.alive && u.side === ME && !u.crewOf) units++;
  const wall = g.test.wall, R = g.players[1 - MEP] || g.players[1], coast = !!(g.map && g.map.kind === 'coast');
  const h = `<div class="hp-head"><span>Test room</span></div><div class="trb">
    ${trRaces()}
    ${trAges()}
    <button data-test="testClear" title="Every unit of yours on the field is gone at once, so the red base can rebuild (K)">Clear my units <small class="mono">${units}</small> <span class="kbd">K</span></button>
    <button data-test="testWall" class="${wall ? 'on' : ''}" title="${wall ? 'Drop the wall across the middle: your units' + (coast ? ' and ships' : '') + ' march on the red base' : 'Raise the wall across the middle' + (coast ? ', on land and across the sea' : '') + ': your units stop there and attack it'}">Middle wall: ${wall ? 'up' : 'down'}</button>
    <button data-test="testMat" title="Material for testing">+10,000 Material</button>
    <button data-map="${coast ? 'lane' : 'coast'}" title="${coast ? 'Start the test room again on the inland map (no sea)' : 'Start the test room again on the Coast map, with a sea for ships'}">Map: ${coast ? 'Coast' : 'Inland'} <small class="mono">${coast ? 'go inland' : 'go to the coast'}</small></button>
    <p class="mono">Red Age ${R.age} · ${def} ${def === 1 ? 'gun' : 'guns'} · ${aa} anti-air${coast ? ' · ' + sea + ' at sea' : ''}${mine ? ' · ' + mine + ' mines' : ''}${lv > 1 ? ' · up to level ' + lv : ''}</p></div>`;
  if (force || (trBox.dataset.h !== h && !trPress)) { trBox.innerHTML = h; trBox.dataset.h = h; }
}
let trPress = false;
trBox.addEventListener('pointerdown', () => { trPress = true; });
window.addEventListener('pointerup', () => { trPress = false; });
window.addEventListener('pointercancel', () => { trPress = false; });
trBox.addEventListener('click', e => {
  const m = e.target.closest('[data-map]'); if (m && g && g.test) { testMap = m.dataset.map; testAge = g.players[MEP].age; newMatch(false, testMap, { races: g.players.map(Q => Q.race) }); setPaused(false); return; } // the other map: a new test room, in the same Age, with the same races
  const ag = e.target.closest('[data-tage]'); if (ag && g && g.test) { trPick(+ag.dataset.tage); return; }
  const rc = e.target.closest('[data-trace]'); if (rc && g && g.test) { trRace(rc.dataset.trace); return; }
  const b = e.target.closest('[data-test]'); if (!b || !g || !g.test) return;
  testAct(b.dataset.test, b.dataset.test === 'testMat' ? [10000] : []);
});
setInterval(() => { if (g) trRender(); }, 250);

// ---------- support choices (GEP 2026-12-27): my support buildings with something left to choose, on the left ----------
// "Add a panel (the same way the upgrade panel works) for support buildings, it will only show the support buildings that you
// have the option of getting new upgrades, for example "Church [Select]", when you click select it will open up the Church so you
// can make your choice. If there are no options to make the panel is hidden."
// One row for each building (in the build bar's order): what it has to offer (Guide.choices), the price of the first of it and
// Select, which opens the building's own panel. Like the Age upgrades under it, a row stays when Material is short (its price
// turns red), nothing moves under the pointer, and it folds to its header. It gives no orders, so online games stay in step.
let suFold = false; try { suFold = localStorage.getItem('lf.supups') === '0'; } catch (e) { /* storage blocked: start open */ }
const SU = { row: 38, g: null, pl: -1, els: new Map(), over: false, press: -1e9, aside: false, placed: false }; // els: building id -> its row
const suBox = document.createElement('div'); suBox.id = 'supups'; suBox.className = 'slate'; suBox.hidden = true; suBox.setAttribute('aria-label', 'Support choices');
suBox.innerHTML = `<div class="hp-head" data-sufold><span>Support choices</span><b class="mono"></b><button class="x"></button></div><div class="au"></div>`;
document.body.appendChild(suBox);
const suList = suBox.querySelector('.au');
function suScan() {
  const at = b => { const d = b.def, c = catOf(d); return CAT_ORDER.indexOf(c) * 1e4 + ofCat(c, d.age).indexOf(b.key) * 10 + d.age; };
  return window.Guide ? Guide.choices(S, g, MEP).map(r => ({ ...r, at: at(r.b) })).sort((x, y) => x.at - y.at || x.b.id - y.b.id) : [];
}
function suRow(b) {
  const el = document.createElement('div'); el.className = 'ar'; el.dataset.id = b.id;
  el.innerHTML = `<i></i><span class="an"></span><small></small><button data-su="${b.id}"><span>Select</span><em class="mono"></em></button>`;
  return { el, key: '', i: el.querySelector('i'), n: el.querySelector('.an'), sub: el.querySelector('small'), btn: el.querySelector('button'), c: el.querySelector('em') };
}
function suFill(o, r) { // no r: nothing is left to choose there (its row waits for the pointer to leave)
  o.el.classList.toggle('none', !r); auSay(o.sub, 'textContent', r ? r.items.join(', ') : 'Nothing left to choose'); auSay(o.c, 'textContent', r ? nfmt(r.costs[0]) : '✓'); auSay(o.btn, 'disabled', !r);
  if (!r) return;
  const d = r.b.def, poor = myMat() < r.costs[0];
  if (o.key !== r.b.key) { o.key = r.b.key; o.i.innerHTML = portrait(o.key, S.raceOf(g.players[MEP])); o.n.textContent = d.name; } // (it can move to a new Age)
  o.c.classList.toggle('poor', poor);
  auSay(o.btn, 'title', `Open your ${d.name} to choose: ${r.items.map((t, i) => `${t} (${nfmt(r.costs[i])})`).join(', ')}`);
}
function suRender() {
  const on = g && g.mode === 'match' && started && !g.winner && !g.result && !$('topbar').hidden && $('screen').hidden && !(innerWidth < 720 && !$('selpanel').hidden); // narrow screens: the building panel first
  if (SU.g !== g || SU.pl !== MEP) { SU.g = g; SU.pl = MEP; SU.els.clear(); suList.textContent = ''; SU.over = false; SU.press = -1e9; }
  const rows = on ? suScan() : [], hold = on && leftHold(SU), by = new Map(rows.map(r => [r.b.id, r]));
  if (!hold) for (const [id, o] of SU.els) if (!by.has(id)) { o.el.remove(); SU.els.delete(id); }
  suBox.hidden = !SU.els.size && !rows.length; if (suBox.hidden) { SU.over = SU.placed = false; return; }
  let last = null;
  for (const r of rows) {
    let o = SU.els.get(r.b.id); if (!o) SU.els.set(r.b.id, o = suRow(r.b));
    if (hold) { if (!o.el.isConnected) suList.appendChild(o.el); } // a new one goes last until the pointer leaves
    else if (last ? last.nextSibling !== o.el : suList.firstChild !== o.el) suList.insertBefore(o.el, last ? last.nextSibling : suList.firstChild);
    last = o.el;
  }
  for (const [id, o] of SU.els) suFill(o, by.get(id));
  const hd = suBox.firstChild; auSay(hd.children[1], 'textContent', String(rows.length)); auSay(hd.children[1], 'title', `${rows.length} of your support buildings ${rows.length === 1 ? 'has' : 'have'} something to choose`);
  suPlace(); const shut = suFold || SU.aside;
  auSay(hd.children[2], 'textContent', shut ? '+' : '−'); auSay(hd.children[2], 'ariaLabel', `${shut ? 'Show' : 'Hide'} the support choices`);
}
const suPlace = now => leftPlace(suBox, SU, suFold, ['testroom', 'guide'], now);
suBox.addEventListener('pointerenter', e => { SU.over = e.pointerType !== 'touch'; });
suBox.addEventListener('pointerleave', () => { SU.over = false; });
suBox.addEventListener('pointerdown', () => { SU.press = performance.now(); });
addEventListener('resize', () => { SU.over = false; SU.press = -1e9; });
suBox.addEventListener('click', e => {
  if (!g) return; SU.press = performance.now();
  if (e.target.closest('[data-sufold]')) {
    if (SU.aside) { sel = null; closeMenu(); gdPlace(); } else { suFold = !suFold; try { localStorage.setItem('lf.supups', suFold ? '0' : '1'); } catch (er) { /* ignore */ } }
    suPlace(true); suRender(); auPlace(true); return;
  }
  const q = e.target.closest('[data-su]'), b = q && g.buildings.find(x => x.id === +q.dataset.su && x.alive);
  if (b) { lastTap = { id: -1, t: 0 }; openBuilding(b); suPlace(true); auPlace(true); } // (two quick presses are not a double-click on the building)
});
if (window.ResizeObserver) { const o = new ResizeObserver(suPlace); for (const id of ['guide', 'selpanel', 'topbar', 'buildbar', 'testroom']) o.observe($(id)); }
setInterval(() => { if (g) suRender(); }, 250);

// ---------- Age upgrades (GEP 2026-12-23): every kind of building of mine that can move to my Age, on the left ----------
// "Make an upgrade menu on the interface on the left of the map with all buildings eligible for age upgrade, for example:
// building name - number of buildings available to move to the next age and then an upgrade button"; "each click on the upgrade
// button upgrades 1 building, but you can click it a lot of times fast".
// One row for each kind (in the build bar's order) with how many can go now and the price of the next one: a click moves one
// building up, the cheapest first (the lowest level), with the same order as its own panel's button ('refit'). A double-click
// (GEP 2026-12-28: "double clicking the upgrade option of age upgrade menu should attempt to upgrade all the selected
// buildings") moves up every one of that row that the Material pays for, the cheapest first; the rest wait in the list. Its
// first press takes one at once, like any click, its second the others, so nothing waits to see whether a second press comes.
// Made for quick presses: a row and its button are the same elements for as long as the row stands, so a redraw never eats a
// press; an online order still on its way counts as done, so the next click takes the next building; and while the pointer is on
// the menu, or a press was under AU_HOLD ago, the menu does not move, no row leaves and none is put in between, so the button
// under the pointer stays the one you meant. Only kinds with a building that can go up now have a row (GEP 2026-12-24: "only the
// buildings that can be upgraded"): one whose buildings are all moving up, still being built or gaining a level leaves the list,
// and comes back when one of them can go. Nothing to upgrade: no menu. It folds to its header (remembered on this device) and
// gives no orders of its own kind, so online games stay in step.
const AU_HOLD = 1500, AU_SENT = 3000; // ms: rows stay put after a press; an online order without an answer is given up
const AU_DBL = 350; // ms between the two presses of a double-click: shorter than on a building (openBuilding), because this one spends Material and single clicks in a row have to stay possible
const AU_MANY = 80; // buildings in one order: lockstep.js reads no more
let auFold = false; try { auFold = localStorage.getItem('lf.ageups') === '0'; } catch (e) { /* storage blocked: start open */ }
const AU = { g: null, pl: -1, els: new Map(), sent: new Map(), over: false, press: -1e9, tap: { k: '', t: -1e9 }, aside: false, placed: false }; // els: kind -> its row; sent: building id -> { c: price, t: when }; tap: the last press of an Upgrade button
const auBox = document.createElement('div'); auBox.id = 'ageups'; auBox.className = 'slate'; auBox.hidden = true; auBox.setAttribute('aria-label', 'Age upgrades');
auBox.innerHTML = `<div class="hp-head" data-aufold><span></span><b class="mono"></b><button class="x"></button></div><div class="au"></div>`;
document.body.appendChild(auBox);
const auList = auBox.querySelector('.au'), auSay = (el, k, v) => { if (el[k] !== v) el[k] = v; };
function auTo(k, age) { let t = k; while (S.BUILDINGS[t].next && S.BUILDINGS[S.BUILDINGS[t].next].age <= age) t = S.BUILDINGS[t].next; return t === k ? null : t; } // what this kind becomes in that Age
const leftHold = M => M.over || performance.now() - M.press < AU_HOLD, auHold = () => leftHold(AU);
function auScan() { // [{ k, to, ready: [[price, building]...] cheapest first, going: how many are moving up, left: seconds, cons, lv }], in the build bar's order
  const P = g.players[MEP], rows = new Map(), now = performance.now();
  for (const [id, o] of AU.sent) if (now - o.t > AU_SENT) AU.sent.delete(id);
  for (const b of g.buildings) {
    if (!b.alive || b.hq || b.age >= P.age || !mine(b)) continue;
    let r = rows.get(b.key);
    if (!r) { const to = auTo(b.key, P.age); if (!to) continue; rows.set(b.key, r = { k: b.key, to, ready: [], going: 0, left: 0, cons: 0, lv: 0 }); }
    if (b.up && b.up.k === 'age') { r.going++; r.left = Math.max(r.left, S.upLeft(g, b)); }
    else if (AU.sent.has(b.id)) r.going++;
    else if (b.cons != null) r.cons++;
    else if (b.up) r.lv++;
    else r.ready.push([S.refitCost(g, b), b]);
  }
  for (const r of rows.values()) { const d = S.BUILDINGS[r.k], c = catOf(d); r.at = CAT_ORDER.indexOf(c) * 1e4 + d.age * 1e3 + ofCat(c, d.age).indexOf(r.k); r.ready.sort((x, y) => x[0] - y[0] || x[1].id - y[1].id); }
  return [...rows.values()].sort((x, y) => x.at - y.at);
}
const auMat = () => { let m = myMat(); for (const o of AU.sent.values()) m -= o.c; return m; }; // what is left to spend, orders on their way paid
function auRow(k) {
  const d = S.BUILDINGS[k], el = document.createElement('div'); el.className = 'ar'; el.dataset.k = k;
  el.innerHTML = `<i>${icon(iconKey(d), AGE_COL[d.age])}</i><span class="an">${esc(d.name)}</span><b class="mono"></b><small></small><button data-au="${k}"><span>Upgrade</span><em class="mono"></em></button>`;
  return { el, n: el.querySelector('b'), sub: el.querySelector('small'), btn: el.querySelector('button'), c: el.querySelector('em') };
}
function auFill(o, k, r, mat) { // r: what auScan says of this kind now; none: all of them have moved up (or are gone)
  const n = r ? r.ready.length : 0, c = n ? r.ready[0][0] : 0, all = n ? r.ready.reduce((a, q) => a + q[0], 0) : 0, to = r && S.BUILDINGS[r.to];
  auSay(o.n, 'textContent', '× ' + n); o.el.classList.toggle('none', !n);
  auSay(o.sub, 'textContent', !r ? 'All upgraded' : r.going ? `${r.going} upgrading${r.left ? `, ${Math.ceil(r.left)}s` : ''}` : n ? 'to ' + to.name : r.cons ? `${r.cons} still being built` : `${r.lv} gaining a level`);
  o.sub.classList.toggle('go', !!(r && r.going)); o.el.classList.toggle('plain', !!(n && !r.going)); // (plain: a name and a price; what it becomes stands in the tip. The row keeps its height: no button moves)
  auSay(o.c, 'textContent', n ? nfmt(c) : r ? '–' : '✓');
  auSay(o.btn, 'disabled', !n || mat < c);
  auSay(o.btn, 'title', !n ? '' : `Upgrade one ${S.BUILDINGS[k].name} to ${to.name} (Age ${to.age}) for ${nfmt(c)} Material${mat < c ? `: ${nfmt(Math.ceil(c - mat))} short` : ''}. ${n > 1 ? `Double-click: all ${n} for ${nfmt(all)}, the cheapest first${mat < all ? ', as far as your Material goes' : ''}. Each keeps its level and works` : 'It keeps its level and works'} on meanwhile`);
}
function auRender() {
  const on = g && g.mode === 'match' && started && !g.winner && !g.result && !$('topbar').hidden && $('screen').hidden && !(innerWidth < 720 && !$('selpanel').hidden); // narrow screens: the building panel first
  if (AU.g !== g || AU.pl !== MEP) { AU.g = g; AU.pl = MEP; AU.els.clear(); AU.sent.clear(); auList.textContent = ''; AU.over = false; AU.press = -1e9; }
  const all = on ? auScan() : [], rows = all.filter(r => r.ready.length), hold = on && auHold(), by = new Map(all.map(r => [r.k, r])); // by: also what a row that waits for the pointer to leave has to say
  if (!hold) for (const [k, o] of AU.els) if (!rows.some(r => r.k === k)) { o.el.remove(); AU.els.delete(k); }
  auBox.hidden = !AU.els.size && !rows.length; if (auBox.hidden) { AU.over = AU.placed = false; return; }
  let last = null;
  for (const r of rows) {
    let o = AU.els.get(r.k); if (!o) AU.els.set(r.k, o = auRow(r.k));
    if (hold) { if (!o.el.isConnected) auList.appendChild(o.el); } // a new kind goes last until the pointer leaves
    else if (last ? last.nextSibling !== o.el : auList.firstChild !== o.el) auList.insertBefore(o.el, last ? last.nextSibling : auList.firstChild);
    last = o.el;
  }
  const mat = auMat(), n = rows.reduce((a, r) => a + r.ready.length, 0), hd = auBox.firstChild;
  for (const [k, o] of AU.els) auFill(o, k, by.get(k), mat);
  auSay(hd.children[0], 'textContent', `Upgrade to Age ${g.players[MEP].age}`); auSay(hd.children[1], 'textContent', String(n)); auSay(hd.children[1], 'title', `${n} of your buildings can move to Age ${g.players[MEP].age} now`);
  auPlace(); const shut = auFold || AU.aside;
  auSay(hd.children[2], 'textContent', shut ? '+' : '−'); auSay(hd.children[2], 'ariaLabel', `${shut ? 'Show' : 'Hide'} the Age upgrades`);
}
// Where it goes: down the left side, under the guide (or the test room's panel) and the support choices (GEP 2026-12-27), which
// go by the same rule. While an open building panel leaves too little room there, its header alone waits at that panel's right (a
// click on it closes the panel and opens the menu again): two full panels side by side would cover the base. In a window too low
// for a few rows it stands beside the guide. el: the menu; M: AU or SU; ids: what it goes under; now: whatever the pointer does.
function leftPlace(el, M, fold, ids, now) {
  if (el.hidden) return;
  if (mvPlace(el.id)) { M.aside = false; M.placed = true; el.style.visibility = ''; el.classList.toggle('tight', fold); return; } // where the player put it
  if (M.placed && !M.aside && now !== true && leftHold(M)) return; // (the guide's tips change as Material is spent: the button under the pointer stays put)
  M.placed = true;
  const bar = topBottom(), over = ids.map(mvBox), gd = mvBox('guide'), sp = mvBox('selpanel'), bb = mvBox('buildbar');
  const floor = (bb ? bb.top : innerHeight) - 8, w = el.offsetWidth, need = fold ? 39 : Math.min(160, 42 + (M.most || M.els.size) * (M.row || 31)); // (its header and up to three rows; M.most: my list of buildings, the rows of its largest group, so that it stays where it is whichever is in sight)
  const under = l => { let t = bar; for (const q of over) if (q && q.left < l + w && q.right > l) t = Math.max(t, q.bottom + 8); return Math.round(t); }; // below whatever of those stands in this column
  let left = 12, top = under(left), room = (sp ? sp.top - 8 : floor) - top, head = fold;
  if (sp && room < need) { left = Math.round(sp.right + 8); top = under(left); room = floor - top; head = fold || !M.keep || room < need; // (M.keep: my list of buildings, one opens the next from it)
    if (gd && room < 39) { // a very low window: past the guide, clear of what stands on the right; no room there either: it waits unseen
      left = Math.round(Math.max(sp.right, gd.right) + 8); over.push(...['timers', 'foes'].map(mvBox)); top = under(left); room = left + w > innerWidth - 4 ? 0 : floor - top;
    } }
  else if (gd && room < need && gd.right + 8 + w < innerWidth - 230) { const l = Math.round(gd.right + 8), t = under(l); if (floor - t > room) { left = l; top = t; room = floor - t; } }
  M.aside = head && !fold; el.style.visibility = head && sp && room < 39 ? 'hidden' : '';
  el.style.left = left === 12 ? '' : left + 'px'; el.style.top = top + 'px'; el.style.maxHeight = Math.max(39, Math.floor(room)) + 'px';
  el.classList.toggle('tight', head || room < Math.min(need, 95)); // (no room for a row and a half: its header alone)
}
const auPlace = now => leftPlace(auBox, AU, auFold, ['testroom', 'guide', 'supups'], now);
function auUp(k, all) { // the next one of this kind moves up; all: every one that the Material pays for
  const r = auScan().find(x => x.k === k); if (!r || !r.ready.length) return;
  let m = auMat(); const paid = all ? r.ready.filter(q => (m -= q[0]) >= 0) : [], go = paid.length ? paid : r.ready.slice(0, 1); // (cheapest first: once one is too dear, so are the rest)
  for (let i = 0; i < go.length; i += AU_MANY) {
    const part = go.slice(i, i + AU_MANY), ids = part.map(q => q[1].id);
    if (NET()) for (const [c, b] of part) AU.sent.set(b.id, { c, t: performance.now() });
    act(ids.length > 1 ? 'refitMany' : 'refit', [ids.length > 1 ? ids : ids[0]], e => { for (const id of ids) AU.sent.delete(id); if (typeof e === 'string') toast(e); auRender(); if (menu && !pressing) renderMenu(); });
  }
}
auBox.addEventListener('pointerenter', e => { AU.over = e.pointerType !== 'touch'; });
auBox.addEventListener('pointerleave', () => { AU.over = false; });
auBox.addEventListener('pointerdown', () => { AU.press = performance.now(); });
addEventListener('resize', () => { AU.over = false; AU.press = -1e9; }); // another window size: its place is worked out anew, whatever the pointer does
auBox.addEventListener('click', e => {
  if (!g) return; AU.press = performance.now();
  if (e.target.closest('[data-aufold]')) { if (AU.aside) { sel = null; closeMenu(); gdPlace(); suPlace(true); auPlace(true); auRender(); return; } auFold = !auFold; try { localStorage.setItem('lf.ageups', auFold ? '0' : '1'); } catch (er) { /* ignore */ } auPlace(true); auRender(); return; }
  const b = e.target.closest('[data-au]'); if (!b) return;
  const k = b.dataset.au, dbl = AU.tap.k === k && e.timeStamp - AU.tap.t < AU_DBL; AU.tap = { k, t: e.timeStamp }; // (when the presses were made, not when a busy page got to them)
  auUp(k, dbl); auRender();
});
if (window.ResizeObserver) { const o = new ResizeObserver(auPlace); for (const id of ['guide', 'selpanel', 'topbar', 'buildbar', 'testroom', 'supups']) o.observe($(id)); } // at once when a panel opens or grows (after gdPlace: it watches them too)
setInterval(() => { if (g) auRender(); }, 250);

// ---------- my buildings (GEP 2026-12-28): what I have built, in a small list at the left of the build bar ----------
// "We need to make easier for the player to select buildings, make a small interface on the left side of the building interface with
// the built buildings that have toggle and upgrade options, the interface must be relative small in size, but also visible, perhaps it
// can be scrolled up and down." And the same evening: "On this list ignore the support buildings" (the panel of support choices on the
// left has those with something left to take). The day after: it "gets too hard to read, group each building together of other of
// it's kind (All unit buildings together, all eco together etc)".
// It shows one group at a time: the tabs in its header are my HQ, the unit buildings (specialists and ships too), the defenses (walls
// and mines too), the economy, intel and strikes, as many as I have, each with its number. The group is that of the tab that is open
// on the build bar, until I press another one here or open a building in the base; the HQ's tab opens the HQ as well.
// In a group one row for each kind, in the build bar's order. Its picture and name open the building: a click opens one of
// them, the next click the next one, a double-click all of them, as in the base; the pointer on a row rings them in the base. The
// switch sets all of the kind: a unit building's loadout (none, one or two diamonds, as over the building), a gun's rounds, a
// carrier's air wing. The button moves one of them a step up, the one that is open or else the cheapest: to my Age if it is of an
// older one, else a level; a double-click all the others too, as far as the Material goes. The HQ's button starts the next Age. All of
// it are orders the building's own panel gives as well, so online games stay in step.
// The plate stands beside the bar and is as high as the bar, so it covers no more of the battle, and as wide as the window leaves (two
// columns in a wide one; blWide). The list scrolls. As in the menus on the left a row and its buttons stay the same elements, and
// nothing moves while the pointer is on it. Folded it is a slim tab beside the bar. In a window too narrow for all three it is one
// more menu down the left side. The sign at the end of its header folds it. It can be dragged away like any panel.
const BL_GAP = 8, BL_W = [190, 240, 480], BL_TAB = 40, BL_SLIM = 225; // widths: the least beside the bar, one column, the most; folded; under BL_SLIM a switch shows only the side it is on, and a press takes the next
const BL_DBL = 450; // ms for a double-click on a row, as on a building (openBuilding); on an upgrade AU_DBL, as in the Age menu
let blFold = false; try { blFold = localStorage.getItem('lf.built') === '0'; } catch (e) { /* storage blocked: start open */ }
const BL = { row: 27, most: 0, keep: true, g: null, pl: -1, cat: '', pick: '', tabs: new Map(), fit: '', els: new Map(), over: false, press: -1e9, aside: false, placed: false, hot: '', open: { k: '', t: -1e9, b: null }, up: { k: '', t: -1e9 }, tab: '', on: '', how: 0, to: 0, toT: -1e9 }; // cat: the group in sight; pick: the one pressed or opened, until the bar's tab changes ('': that of the bar's tab); tabs: group -> its tab; fit: what the tabs were last fitted for; els: kind -> its row; hot: the row under the pointer; open, up: the last press on a row and on an upgrade; tab, on: the bar's tab and what was open when last looked; how: beside the bar, open (1) or folded (2), when the bar last made room; to, toT: where the wheel turns the list, and when
const blBox = document.createElement('div'); blBox.id = 'built'; blBox.className = 'slate'; blBox.hidden = true; blBox.setAttribute('aria-label', 'My buildings');
blBox.innerHTML = '<div class="hp-head"><div class="bk"></div><span>Buildings</span><b class="mono"></b><button class="x"></button></div><div class="bl"></div>'; // (open, its header is the tabs; folded, its name and how many there are)
document.body.appendChild(blBox);
const blList = blBox.querySelector('.bl'), blBar = blBox.querySelector('.bk'), blKey = b => b.hq ? 'hq' : b.key;
const BL_CATS = ['hq', ...CAT_ORDER], blCat = b => b.hq ? 'hq' : /^(wall|mine)$/.test(b.def.cat) ? 'defense' : b.def.cat; // the groups, in this order: what a building is for, wherever it stands on the bar (a wharf is economy, a shipyard makes units)
const BL_TIP = { hq: 'Your HQ: opens it', spawner: 'Your unit buildings, specialists and ships too', defense: 'Your defenses, walls and mines too', econ: 'Your economy: Material, Manpower and Energy', intel: 'Your scouts, spies and lookouts', strike: 'Your base strikes' };
const blShown = () => !!(g && g.mode === 'match' && started && !$('topbar').hidden && $('screen').hidden && !$('buildbar').hidden);

// ---- its place ----
// How wide it stands beside the bar, between what the bar and the minimap need: one column takes some of the minimap's width, a
// second one none. 0: no room there.
function blWide(vw, tall) {
  const mm = v => mmShown() && vw >= 640 ? v + MM_GAP : 0, rest = vw - 24 - BL_GAP - BAR.own;
  const w = Math.min(rest - mm(mmLeast(vw)), Math.max(BL_W[1], Math.min(BL_W[2], rest - mm(mmFull(vw, tall)))));
  return w < BL_W[0] ? 0 : Math.round(w);
}
const blDocks = () => blShown() && !mvOut('built');
function blRoom(vw, tall) { const w = !blDocks() ? 0 : !blFold ? blWide(vw, tall) : BAR.side ? BL_TAB : 0; return w && w + BL_GAP; } // what the bar leaves free for it, the gap included (barFit asks). Folded it stays where it stood open
const blTight = left => blDocks() && left > 350 && left < 640; // left: what the bar with its big cards leaves of the window. Its small cards then make the room, not the minimap
function blFit() { // it came, went, folded or was dragged away: the bar makes room, or takes it back
  if (!g || mvD && mvD.on) return; const how = blDocks() ? 1 + blFold : 0;
  if (how !== BL.how || blRoom(document.documentElement.clientWidth, $('buildbar').offsetHeight) !== BAR.bl) { BL.how = how; barFit(); }
}
function blPlace(now) {
  if (blBox.hidden) return;
  const own = mvOut('built'), dock = !own && BAR.bl > 0, s = blBox.style, c = blBox.classList, set = (k, v) => { if (s[k] !== v) s[k] = v; };
  c.toggle('dock', dock); c.toggle('tab', dock && blFold); c.toggle('slim', dock && BAR.bl - BL_GAP < BL_SLIM);
  if (!own && !dock) { set('width', ''); leftPlace(blBox, BL, blFold, ['testroom', 'guide', 'supups', 'ageups'], now); c.toggle('shut', blFold || BL.aside); return; }
  BL.aside = false; BL.placed = true; set('visibility', ''); c.toggle('tight', own && blFold); c.toggle('shut', blFold);
  if (own) { set('width', (blFold ? BL_W[0] : blWide(document.documentElement.clientWidth, $('buildbar').offsetHeight) || BL_W[1]) + 'px'); mvPlace('built'); return; } // where the player put it
  const w = BAR.bl - BL_GAP; set('width', w + 'px'); set('left', Math.round($('buildbar').getBoundingClientRect().left - BL_GAP - w) + 'px'); set('top', ''); set('maxHeight', '');
}

// ---- what stands in it ----
function blAt(b) { // its place in its group: as on the build bar, an older version of a building before the newer one; the tab the group is named after comes first
  if (b.hq) return -1;
  const c = catOf(b.def), i = slotsOf(c, g.players[MEP].age).findIndex(k => k && lineOf(k).has(b.key));
  return (c === blCat(b) ? 0 : 1 + CAT_ORDER.indexOf(c)) * 1e4 + (i < 0 ? 900 : i) * 10 + b.age;
}
function blOpenOnes() { // my buildings that are open or selected
  return menu && menu.kind === 'bld' ? picked() : sel && sel.kind === 'building' && sel.alive && mine(sel) ? [sel] : [];
}
function blScan() { // [{ k, d, hq, cat: its group, c: its tab on the bar, all: the buildings, one: the one of them that is open, to: what an older Age's becomes in mine, ready: [[price, building]...] the open one first, then the cheapest, work: those busy with a step up, cons: still being built }]
  const P = g.players[MEP], rows = new Map(), l = blOpenOnes(), one = l.length === 1 ? l[0] : null;
  for (const b of g.buildings) {
    if (!b.alive || !mine(b) || b.def.cat === 'support') continue;
    const k = blKey(b); let r = rows.get(k);
    if (!r) rows.set(k, r = { k, d: b.def, hq: !!b.hq, cat: blCat(b), c: b.hq ? '' : catOf(b.def), at: blAt(b), all: [], one: null, to: b.hq ? null : auTo(k, P.age), ready: [], work: [], cons: [] });
    r.all.push(b); if (b === one) r.one = b;
    if (b.hq) continue;
    if (b.cons != null) r.cons.push(b); else if (b.up || AU.sent.has(b.id)) r.work.push(b);
    else { const c = r.to ? S.refitCost(g, b) : S.upgradeCost(b); if (c != null) r.ready.push([c, b]); }
  }
  for (const r of rows.values()) r.ready.sort((x, y) => (y[1] === one) - (x[1] === one) || x[0] - y[0] || x[1].id - y[1].id);
  return [...rows.values()].sort((x, y) => BL_CATS.indexOf(x.cat) - BL_CATS.indexOf(y.cat) || x.at - y.at);
}
// What all buildings of a kind can be switched between: { f: the order, of: b => what it is set to, opts: [[value, face, what it is]...] }
const blGem = (d, col) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="${col || 'none'}"${col ? '' : ' stroke="currentColor" stroke-width="2"'}/></svg>`;
const BL_KIT = [blGem('M12 5l7 7-7 7-7-7z'), blGem('M12 4l8 8-8 8-8-8z', KIT_COL[1]), blGem('M6.5 6l6 6-6 6-6-6zM17.5 6l6 6-6 6-6-6z', KIT_COL[2])]; // as over the building
function blSwitch(b) {
  const wings = S.wingsOf(b), kits = S.kitsOf(b), U = S.UNITS[b.def.unit];
  if (wings) return { f: 'wing', of: x => wings.includes(x.wing) ? x.wing : wings[0], opts: wings.map(k => { const A = S.UNITS[S.wingUnit(g.players[MEP], U.carrier[k][0])]; return [k, icon(unitIcon(A)), `Air wing: ${A.name}. Free, any time`]; }) };
  if (kits) return { f: 'kit', of: x => x.kit || 0, opts: [[0, BL_KIT[0], `Loadout as is: the ${U.name.toLowerCase()} exactly as it comes. No charge`], ...kits.map((x, i) => [i + 1, BL_KIT[i + 1], `Loadout ${x.name} (${x.tag}): ${x.text} ${x.fee} Material for each one sent`])] };
  if (b.def.ap) return { f: 'shells', of: shellsOf, opts: [['he', 'HE', 'HE rounds: a wide blast, best against soldiers and light vehicles. Free, any time'], ['ap', 'AP', 'Armor-piercing rounds: one hard hit, best against heavy armor, giants and ships. Free, any time']] };
  return null;
}
function blRow(r) {
  const el = document.createElement('div'), T = blSwitch(r.all[0]), q = s => el.querySelector(s); el.className = 'br'; el.dataset.k = r.k;
  el.innerHTML = `<button class="bg" data-blopen><i></i><span class="an"></span><small></small></button>${T ? `<span class="bt">${T.opts.map(x => `<button data-blset>${x[1]}</button>`).join('')}</span>` : ''}<button class="bu" data-blup><i></i><em class="num"></em></button>`;
  return { el, T, face: '', open: q('.bg'), i: q('.bg i'), n: q('.an'), sub: q('small'), cells: [...el.querySelectorAll('.bt button')], btn: q('.bu'), sign: q('.bu i'), c: q('em') };
}
const blCost = v => v >= 1e4 ? +(v / 1000).toFixed(1) + 'k' : nfmt(v);
function blFill(o, r, mat, need, on) { // no r: none is left (its row waits for the pointer to leave)
  const P = g.players[MEP], cl = o.el.classList, n = r ? r.all.length : 0; cl.toggle('none', !r); cl.toggle('on', !!(r && on.has(r.k))); auSay(o.open, 'disabled', !r);
  if (!r) { cl.remove('need'); auSay(o.sub, 'textContent', 'None left'); auSay(o.sign, 'textContent', ''); auSay(o.c, 'textContent', '–'); for (const b of [o.btn, ...o.cells]) auSay(b, 'disabled', true); return; }
  const name = r.d.name, face = r.hq ? 'hq' + P.age : r.k; auSay(o.n, 'textContent', name);
  if (o.face !== face) { o.face = face; o.i.innerHTML = portrait(r.k, S.raceOf(P), 0, r.hq ? P.age : 0); }
  // how many there are, and how far they are; while one of them is open, which one of them it is
  const lv = (r.one ? [r.one] : r.all).map(b => b.level), lo = Math.min(...lv), hi = Math.max(...lv), many = n < 2 ? '' : r.one ? `${r.all.indexOf(r.one) + 1} of ${n} · ` : `×${n} · `;
  const left = b => S.upLeft(g, b), up = r.work.filter(b => b.up), next = r.one ? up.find(b => b === r.one) : up.sort((a, b) => left(a) - left(b))[0], sec = r.hq ? P.research : next ? left(next) : 0, cons = r.one ? r.cons.filter(b => b === r.one) : r.cons;
  auSay(o.sub, 'textContent', r.hq ? 'HQ · ' + (sec ? `Age ${P.age + 1} in ${Math.ceil(sec)}s` : `Age ${P.age}`)
    : many + (next ? up.length > 1 && !r.one ? `${up.length} upgrading` : `${next.up.k === 'age' ? 'Age ' + S.BUILDINGS[next.up.to].age : 'Level ' + (next.level + 1)} in ${Math.ceil(sec)}s`
    : cons.length === lv.length ? `${Math.floor(Math.max(...cons.map(b => b.cons)) * 100)}% built` : lo === hi ? `Level ${lo}` : `Level ${lo}–${hi}`));
  o.sub.classList.toggle('go', !!sec); cl.toggle('need', r.all.some(b => need.has(b.id)));
  auSay(o.open, 'title', (n > 1 ? `${name}: click to open one, again for the next one, double-click for all ${n}` : `Open your ${name}`) + (cl.contains('need') ? '. There is something to choose' : ''));
  // the switch: lit where all of them stand, half lit where some do
  if (o.T) { const set = r.all.map(o.T.of), all = set.every(v => v === set[0]); o.cells.forEach((b, i) => {
    const [v, , what] = o.T.opts[i], c = b.classList; c.toggle('on', all && set[0] === v); c.toggle('some', !all && set.includes(v)); c.toggle('cur', set[0] === v); auSay(b, 'disabled', false); auSay(b, 'title', what + (n > 1 ? `. Sets all ${n}` : '')); }); }
  // the next step up
  const k = r.ready.length, c = r.hq ? sec ? null : S.ageUpCost(g, MEP) : k ? r.ready[0][0] : null, b0 = k ? r.ready[0][1] : r.all[0], age = r.hq ? P.age + 1 : r.to ? S.BUILDINGS[r.to].age : 0, busy = r.hq ? !!sec : r.work.length + r.cons.length > 0, poor = c != null && mat < c;
  o.btn.classList.toggle('lv', c != null && !age); o.btn.classList.toggle('rest', c == null); auSay(o.btn, 'disabled', c == null || poor);
  auSay(o.sign, 'textContent', c != null && age ? ROMAN[age] : ''); auSay(o.c, 'textContent', c != null ? blCost(c) : busy ? sec ? Math.ceil(sec) + 's' : '–' : 'MAX');
  const it = n > 1 ? r.one === b0 ? 'this one' : 'one' : 'it', sum = r.ready.reduce((a, x) => a + x[0], 0), end = (poor ? `: ${nfmt(Math.ceil(c - mat))} short` : '') + (k > 1 ? `. Double-click: all ${k} for ${nfmt(sum)}${mat < sum ? ', as far as your Material goes' : ''}` : '');
  auSay(o.btn, 'title', c == null ? busy ? r.hq ? 'Your next Age is being researched' : r.work.length ? 'Its upgrade is under way' : 'Still being built' : r.hq ? 'You are in the last Age' : S.levelCap(b0) < S.MAX_LEVEL ? 'At the highest level of its Age' : 'Fully upgraded'
    : r.hq ? `Advance to Age ${age} for ${nfmt(c)} Material${end}` : r.to ? `Upgrade ${it} to ${S.BUILDINGS[r.to].name} (Age ${age}) for ${nfmt(c)} Material${end}` : `Upgrade ${it} to level ${b0.level + 1} for ${nfmt(c)} Material (${S.upgradeText(b0)})${end}`);
}
// The tabs: a group comes and goes with its buildings, but not under the pointer. As much of them as fits: names, numbers and icons;
// names and numbers; icons and numbers, or the icons alone, with the name of the group in sight at the end; only the icons.
const blName = c => c === 'hq' ? 'HQ' : CAT_SHORT[c] || '';
function blTabs(all, need, hold) {
  const n = new Map(); for (const r of all) n.set(r.cat, (n.get(r.cat) || 0) + r.all.length);
  if (!hold || !BL.tabs.size) {
    const l = BL_CATS.filter(c => n.has(c));
    if (l.join() !== [...BL.tabs.keys()].join()) {
      blBar.innerHTML = l.map(c => `<button data-blcat="${c}">${icon(c === 'hq' ? 'fort' : c)}<span>${blName(c)}</span>${c === 'hq' ? '' : '<b></b>'}</button>`).join('') + '<em></em>';
      BL.tabs = new Map(l.map((c, i) => [c, blBar.children[i]]));
    }
  }
  for (const [c, el] of BL.tabs) {
    const k = n.get(c) || 0, on = c === BL.cat; if (c !== 'hq') auSay(el.lastChild, 'textContent', String(k));
    el.classList.toggle('act', on); auSay(el, 'ariaPressed', String(on)); auSay(el, 'title', BL_TIP[c] + (c === 'hq' ? '' : `: ${k}`));
    el.classList.toggle('need', all.some(r => r.cat === c && r.all.some(b => need.has(b.id))));
  }
  auSay(blBar.lastChild, 'textContent', blName(BL.cat));
}
function blFitTabs() {
  const w = blBar.clientWidth, say = blBar.lastChild, was = say.textContent, key = w + [...BL.tabs.values()].map(e => e.textContent).join(); if (!w || key === BL.fit) return; BL.fit = key;
  say.textContent = CAT_SHORT.defense; // (the widest name: a press on another tab changes nothing here)
  for (const c of ['', 'plain', 'icons', 'bare', 'least']) { blBar.className = 'bk ' + c; if (blBar.scrollWidth <= w) break; }
  say.textContent = was;
}
if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => { BL.fit = ''; }); // (another font, another width)
function blGroup(c) { BL.cat = c; BL.els.clear(); blList.textContent = ''; blList.scrollTop = 0; } // another group in sight
function blRender() {
  if (BL.g !== g || BL.pl !== MEP) { BL.g = g; BL.pl = MEP; BL.over = false; BL.press = -1e9; BL.tab = BL.on = BL.hot = BL.pick = ''; BL.tabs.clear(); blGroup(''); }
  const show = blShown() && !(innerWidth < 720 && !$('selpanel').hidden); blBox.hidden = !show; blFit(); // narrow screens: the building panel first
  if (!show) { BL.over = BL.placed = false; BL.hot = ''; return; }
  const all = blScan(), hold = leftHold(BL), on = new Set(blOpenOnes().map(blKey)), need = new Set(needList().filter(n => n.pick).map(n => n.id)), mat = auMat();
  // the group: of the tab that was opened on the build bar, or of what was opened in the base (but the HQ, a row for itself); it turns to those buildings
  const of = c => all.find(r => r.cat === c), bar = all.find(r => r.c === barTab), now = [...on].join(), opened = now !== BL.on && all.find(r => r.k === now && !r.hq), turned = BL.tab && barTab !== BL.tab && bar;
  if (barTab !== BL.tab) BL.pick = ''; if (opened) BL.pick = opened.cat; BL.tab = barTab; BL.on = now;
  const cat = of(BL.pick) ? BL.pick : (bar || of(BL.cat !== 'hq' && BL.cat) || all.find(r => !r.hq) || all[0] || { cat: '' }).cat, other = cat !== BL.cat && !BL.over;
  if (other) blGroup(cat);
  BL.most = Math.max(0, ...BL_CATS.map(c => all.filter(r => r.cat === c).length));
  const rows = all.filter(r => r.cat === BL.cat), by = new Map(rows.map(r => [r.k, r]));
  if (!hold) for (const [k, o] of BL.els) if (!by.has(k)) { o.el.remove(); BL.els.delete(k); }
  const first = blList.scrollTop < 1 && blList.firstChild; let last = null;
  for (const r of rows) {
    let o = BL.els.get(r.k); if (!o) BL.els.set(r.k, o = blRow(r));
    if (hold) { if (!o.el.isConnected) blList.appendChild(o.el); } // a new kind goes last until the pointer leaves
    else if (last ? last.nextSibling !== o.el : blList.firstChild !== o.el) blList.insertBefore(o.el, last ? last.nextSibling : blList.firstChild);
    last = o.el;
  }
  if (first && first !== blList.firstChild) { const s = blList.style; s.scrollSnapType = 'none'; void blList.offsetHeight; blList.scrollTop = 0; s.scrollSnapType = ''; } // (a new first row: at the top it stays at the top, where a browser would keep to the row that was first)
  for (const [k, o] of BL.els) blFill(o, by.get(k), mat, need, on);
  blTabs(all, need, hold);
  const [, , count, x] = blBox.firstChild.children, n = all.reduce((a, r) => a + (r.hq ? 0 : r.all.length), 0); auSay(count, 'textContent', String(n)); auSay(count, 'title', `You have ${n} building${n === 1 ? '' : 's'}, not counting your HQ and support buildings`);
  blPlace(); const shut = blFold || BL.aside; auSay(x, 'textContent', shut ? '+' : '−'); auSay(x, 'ariaLabel', `${shut ? 'Show' : 'Hide'} the list of your buildings`);
  if (shut) return; blFitTabs();
  const to = turned || opened; if (to && !BL.over && BL.els.has(to.k)) blShow(BL.els.get(to.k).el, !!turned, other);
}
function blTurn(to, jump) { blList.scrollTo({ top: to, behavior: CALM || jump ? 'auto' : 'smooth' }); }
function blShow(el, top, jump) { // turns the list until the row is in sight, or at the top; jump: at once, a group that just came in sight
  const y = el.offsetTop, a = blList.scrollTop, h = blList.clientHeight, to = top || y < a ? y : y + el.offsetHeight > a + h ? y + el.offsetHeight - h : a;
  if (to !== a) blTurn(to, jump);
}

// ---- what a press does ----
function blOpen(r, t) { // the next one of its kind; a second press at once: all of them
  const T = BL.open, twice = T.k === r.k && t - T.t < BL_DBL && r.all.length > 1 && r.all.includes(T.b), b = twice ? T.b : r.all[(r.all.indexOf(r.one) + 1) % r.all.length];
  BL.open = { k: r.k, t: twice ? -1e9 : t, b }; if (aim) endAim(true);
  lastTap = twice ? { id: b.id, t: performance.now() } : { id: -1, t: 0 }; openBuilding(b); // (it takes a second tap on a building as all of its kind)
  if (!blBox.classList.contains('dock')) { gdPlace(); suPlace(true); auPlace(true); blPlace(true); } // (in the left column the panel that opens takes its place: at once, and not when the pointer leaves)
}
function blUp(r, t) { // one of them a step up; a second press at once: all the others too that the Material pays for
  const twice = BL.up.k === r.k && t - BL.up.t < AU_DBL; BL.up = { k: r.k, t };
  const done = e => { if (typeof e === 'string') toast(e); blRender(); if (menu && !pressing) renderMenu(); };
  if (r.hq) { if (!twice) act('ageUp', [], done); return; }
  let m = auMat(); const paid = twice ? r.ready.filter(q => (m -= q[0]) >= 0) : [], go = paid.length ? paid : r.ready.slice(0, 1);
  for (let i = 0; i < go.length; i += AU_MANY) {
    const part = go.slice(i, i + AU_MANY), ids = part.map(q => q[1].id), f = r.to ? 'refit' : 'upgrade';
    if (NET()) for (const [c, b] of part) AU.sent.set(b.id, { c, t: performance.now() }); // (an order on its way counts as done, as in the Age menu)
    act(ids.length > 1 ? f + 'Many' : f, ids.length > 1 ? [ids] : ids, e => { for (const id of ids) AU.sent.delete(id); done(e); });
  }
}
function blSet(r, o, i) { // the switch's side i for all of the kind
  if (blBox.classList.contains('slim')) i = (i + 1) % o.cells.length; // (only the side it is on is in sight)
  const ids = r.all.map(b => b.id), done = e => { if (typeof e === 'string') toast(e); blRender(); if (menu && !pressing) renderMenu(); };
  for (let j = 0; j < ids.length; j += AU_MANY) act(o.T.f, [ids.slice(j, j + AU_MANY), o.T.opts[i][0]], done);
}
blBox.addEventListener('pointerenter', e => { BL.over = e.pointerType !== 'touch'; });
blBox.addEventListener('pointerleave', () => { BL.over = false; BL.hot = ''; });
blBox.addEventListener('pointerover', e => { const el = e.pointerType !== 'touch' && e.target.closest('.br'); BL.hot = el ? el.dataset.k : ''; });
blBox.addEventListener('pointerdown', () => { BL.press = performance.now(); });
blList.addEventListener('wheel', e => { // a notch of the wheel turns it by two rows (three are in sight: a browser's own notch would skip one); a touchpad's fine steps are the browser's
  if (e.ctrlKey || !e.deltaY || e.deltaMode === 0 && Math.abs(e.deltaY) < 50) return;
  e.preventDefault(); const now = performance.now(), row = blList.firstChild ? blList.firstChild.offsetHeight : BL.row, from = now - BL.toT < 250 ? BL.to : blList.scrollTop;
  BL.to = Math.max(0, Math.min(blList.scrollHeight - blList.clientHeight, (Math.round(from / row) + Math.sign(e.deltaY) * 2) * row)); BL.toT = now; blTurn(BL.to);
}, { passive: false });
addEventListener('resize', () => { BL.over = false; BL.press = -1e9; blPlace(true); });
blBox.addEventListener('click', e => {
  if (!g) return; BL.press = performance.now();
  const t = e.target.closest('[data-blcat]'), c = t && t.dataset.blcat;
  if (c) { // another group; the HQ's is the HQ alone, so that opens too
    BL.pick = c; if (c !== BL.cat) blGroup(c); blRender(); const hq = c === 'hq' && blScan().find(r => r.hq); if (hq) { blOpen(hq, e.timeStamp); blRender(); } return;
  }
  const shut = blBox.classList.contains('shut');
  if (shut || e.target.closest('.x')) { // its sign folds it (not all of the header: a press beside a tab would, too); folded, a press anywhere on it opens it
    if (BL.aside) { sel = null; closeMenu(); gdPlace(); suPlace(true); auPlace(true); } else { blFold = !blFold; try { localStorage.setItem('lf.built', blFold ? '0' : '1'); } catch (er) { /* storage blocked: for this visit */ } }
    if (shut) { blBox.classList.add('fresh'); setTimeout(() => blBox.classList.remove('fresh'), BL_DBL); } // (the second press of a double-click is not for what came up under the pointer)
    BL.press = -1e9; blRender(); blPlace(true); return;
  }
  const b = e.target.closest('button'), el = b && b.closest('.br'), r = el && blScan().find(x => x.k === el.dataset.k), o = r && BL.els.get(r.k); if (!o) return;
  if (b === o.open) blOpen(r, e.timeStamp); else if (b === o.btn) blUp(r, e.timeStamp); else blSet(r, o, o.cells.indexOf(b));
  blRender();
});
const blHot = () => { const l = BL.hot && !blBox.hidden && g ? g.buildings.filter(b => b.alive && mine(b) && blKey(b) === BL.hot) : []; return l.length ? l : null; }; // the buildings of the row under the pointer: ringed in the base (draw3d)
if (window.ResizeObserver) { const o = new ResizeObserver(() => blPlace()); for (const id of ['buildbar', 'guide', 'selpanel', 'topbar', 'testroom', 'supups', 'ageups']) o.observe($(id)); }
setInterval(() => { if (g) blRender(); }, 250);

// ---------- strike alerts ----------
let alertEl = null, alertT = 0;
// With three bases a side the news says which ally it is about (a person by name, an AI by the place of its base) and which enemy base fell
function whichBase(t, e) {
  const Q = e.pl != null && g.players.length > 4 && g.players[e.pl]; if (!Q || !t) return t;
  const at = { north: 'northern', middle: 'middle', south: 'southern' }[placeOf(Q)], who = personAt(Q);
  return t.replace(/^Your ally/, who || `Your ${at} ally`).replace(/^An enemy base/, `The ${at} enemy base`);
}
function showAlert(e) {
  if (g.mode !== 'match') return;
  if (!alertEl) { alertEl = document.createElement('div'); alertEl.className = 'alert'; alertEl.setAttribute('role', 'status'); document.body.appendChild(alertEl); }
  alertEl.textContent = e.own != null ? (e.side !== ME ? whichBase(e.foe, e) : e.pl != null && e.pl !== MEP ? whichBase(e.ally || e.own, e) : e.own) : e.text; // (team maps: an ally's news)
  alertEl.classList.toggle('foe', e.local ? !!e.bad : e.side !== ME); alertEl.classList.add('show');
  clearTimeout(alertT); alertT = setTimeout(() => alertEl.classList.remove('show'), e.ms || (e.local ? 1800 : 3500)); JU('alert', alertEl, e);
}

// ---------- scouted strike buildings: warn like the enemy religion alert, but only once my side has seen it (GEP 2026-12-17) ----------
// Reads my side's vision (g.vis via S.visible) and its memory of buildings last seen under fog (g.seen[ME], the ghosts), so a
// building is told once it is scouted, never before. Only this browser shows it: nothing goes to the battle, so online games
// stay in step. Told once per building and kind: a scouted bomber wing later seen refitted into an ICBM silo is told again.
const STRIKE_WARN = { // short enough for the one-line alert: what was seen, and what stops it
  bombers: ['bomber wing', 'get flak or fighters'],
  icbm: ['ICBM silo', 'get missile defense'],
  orbital: ['orbital lances', 'get an Aegis veil'],
  plasma: ['Vesper plasma cannon', 'get an Aegis veil'],
};
let swGame = null, swTold = new Set();
function strikeWatch() {
  if (!g || g.mode !== 'match' || g.winner || g.result || !started || !$('screen').hidden) return;
  if (swGame !== g) { swGame = g; swTold = new Set(); }
  const memo = g.seen && g.seen[ME], found = [];
  for (const b of g.buildings) {
    if (!b.alive || b.side === ME) continue;
    // as my side knows it: in sight now, or the ghost it remembers (which keeps the Age it had when last seen)
    const o = !g.fog || S.visible(g, ME, b) ? b : memo && memo.get(b.id), d = o && o.def;
    if (!d || d.cat !== 'strike') continue;
    const k = b.id + ':' + o.key; if (swTold.has(k)) continue;
    swTold.add(k); found.push(d);
    mmPing({ x: o.x, y: o.y, kind: 'strike', text: `Enemy ${(STRIKE_WARN[d.strike ? d.strike.kind : 'bombers'] || ['strike building'])[0]} scouted` }); // and where, on the minimap
  }
  if (!found.length) return;
  const d = found[found.length - 1], w = STRIKE_WARN[d.strike ? d.strike.kind : 'bombers'];
  showAlert({ text: found.length > 1 ? `${found.length} enemy strike buildings scouted` : `Enemy ${w[0]} scouted · ${w[1]}`, side: 1 - ME });
}
setInterval(strikeWatch, 250); // its own timer, not a line in frame(): every open change edits that loop

// ---------- minimap (GEP 2026-12-19): the battleground in miniature at the bottom right, units as dots, pings for news ----------
// "A minimap at the bottom of the screen that will be a very simplistic layout of the battleground with all visible units as
// dots; you can also use this map to ping events to the player, like seeing a base strike building, or seeing the Champion unit
// from the HQ. We can expand on that later."
// It shows what my side knows and nothing more: the ground (terrain, the bases' build areas) is known from the start;
// units and buildings show while my side sees them (S.visible, the same test the 3D view draws by); an enemy building seen
// before stays as the faint ghost my side remembers (g.seen); ground out of sight right now is shaded. It is turned like the
// 3D view (my base on the left), outlines the patch of ground the camera shows, and a click or drag on it moves the camera
// there. N hides it and brings it back (remembered on this device; M is the sound's mute key); hidden, a small button stays.
// GEP 2026-12-23: "the minimap is larger, is on the right side, the guide is on the left, the minimap extends from the building
// interface to the end of the screen on the right, and is not higher than the building interface bar". So its frame runs from
// the build bar to the right-hand margin, level with the bar's foot and never taller than the bar. The map fills the frame: it
// may be drawn up to MM_FIT wider or taller than its true shape, and in a wider frame still, the sea at its two ends runs on.
// When the bar in the middle of the window leaves less than the map needs at full height, the bar moves left (barFit).
// (That is the lane and the coast. The island of 2v2 and the valleys of 3v3 have a taller one: MM_ISLE, MM_VALE.)
// Pings: mmPing({ x, y, kind, text }) rings a spot on the minimap and shows a one-line caption on it (a click on the caption
// looks there). Two news so far: an enemy strike building scouted (strikeWatch above calls mmPing) and an enemy commander
// from the HQ sighted (champion or warlord; MM_RULES). To ping something new, add a rule to MM_RULES: it is checked four
// times a second and returns what my side sees now, each with a key; a key is pinged once per match.
// Only this browser draws it: nothing goes to the battle, so online games stay in step.
// The land is painted like the campaign map on a general's table (round 11 of the critics: "a field of little blue and red squares, buildings and
// troops look alike"): old vellum with washes of colour, inked shores, tree crowns, rock stacks with sheer sides and flat tops as they stand in the
// world, a winding road from gate to gate. A base is a walled town: a castle for its HQ, every building a dull little roof, walls and gun towers in
// stone. Troops are the bright enamel on it: a man alone is a bead, a crowd is one calm shape with one dark rim, and the strongest carry a
// standard, the bigger the more they are. Between the two sides runs the front line, a blue and a red edge laid against each other, and their
// ground is washed in their colours; sparks burn where they fight.
const MM_WET = [0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 1, 1, 0], mmWet = t => MM_WET[t] || 0; // the terrain's cell types (terrain.js) that are water: pond, deep water, shallows, sea
const MM_SIDE = [[58, 138, 246], [240, 72, 50]], MM_DARK = ['#0b1a34', '#330d07'], MM_LITE = ['#a9d0ff', '#ffb09a'], MM_BODY = ['#2f69bd', '#b93a26'], MM_WING = ['#7fb4f4', '#f08a72'], MM_WASH = ['66,120,190', '186,70,46']; // troops: the enamel, its dark rim, the light on its upper edge, the fill of a crowd, an aircraft's wings; and the wash over the land each side holds
const MM_ROOF = [['#68788e', '#4f5f78', '#7c8a9c'], ['#8f6551', '#744c3d', '#a37b66']], MM_INK = '#271a0e', MM_EAVES = 'rgba(39,26,14,.50)'; // a town's roofs, in its side's colour but dull and near to its ground (a town is as quiet as the land, the armies are what one looks for): lit half, dark half, ridge; the gaps between them
const MM_KIND = { strike: '#ff6a4a', champion: '#ffd35c', info: '#9cd2ff' }; // ping colours
const MM_PAD = 3, MM_EDGE = MM_PAD * 2 + 2, MM_GAP = 8, MM_FIT = 1.25; // MM_EDGE: padding and border of the frame, MM_GAP: between the bar and the frame
let mmOn = true; try { mmOn = localStorage.getItem('lf.minimap') !== '0'; } catch (e) { /* storage blocked: on for this visit */ }
const mmBox = document.createElement('div'); mmBox.id = 'minimap'; mmBox.className = 'slate'; mmBox.hidden = true;
mmBox.setAttribute('aria-label', 'Minimap');
mmBox.innerHTML = '<canvas></canvas><i class="mm-grip"></i><div class="mm-cap" role="status"></div>';
document.body.appendChild(mmBox);
const mmCv = mmBox.querySelector('canvas'), mmCtx = mmCv.getContext('2d'), mmCap = mmBox.querySelector('.mm-cap');
mmCv.title = 'Minimap: click or drag to look there · N hides it';
const MM = { w: 0, h: 0, mx: 0, mw: 0, z: 1, dpr: 1, // w, h: the picture; mx, mw: where the map starts in it and how wide it is; z: how big its marks are
  mass: [null, null], massG: null, edge: null, army: [null, null], turn: 0, hatch: [null, null], loops: null, g: null, ver: -1, land: null, ground: null, pic: null, sheet: null, road: null, cell: null, front: null, frontAt: 0, f: null, paintAt: 0, rim: null, mist: null, sheets: '', yards: [], fog: null, holes: null, fogAt: 0, pings: [], told: new Set(), toldG: null, cap: null, capT: 0, drawAt: 0, drag: false };
// map spot <-> minimap pixel (in canvas pixels). Turned like the 3D view: on the right-hand side (ME 1) the map is upside down.
const mmX = x => (MM.mx + (ME ? S.W - x : x) * MM.mw / S.W) * MM.dpr, mmY = y => (ME ? S.H - y : y) * MM.h * MM.dpr / S.H;
const mmPlays = () => !!(g && g.mode === 'match' && started && !$('topbar').hidden && $('screen').hidden && !$('buildbar').hidden), mmShown = () => mmOn && mmPlays();

// Two bases a side (GEP 2026-12-28: "Add a mini map on the 2v2 map"). The island is more than twice as deep as the lane: no taller than the bar,
// its four bases were a band a hundred pixels high, a third of a strip that was filled up with mirrored land. So there the map alone is the
// picture, at its true shape, and it stands up out of the bar's row: MM_ISLE of the window's height, less where the room beside the bar is less.
// (The valleys of 3v3 are deeper still and hold half as many armies again: MM_VALE.)
const MM_ISLE = 0.22, MM_VALE = 0.27, mmIsle = () => !!g && g.players.length > 2;
const mmIsleW = () => Math.max(150, Math.min(360, innerHeight * (S.BASES > 2 ? MM_VALE : MM_ISLE))) * S.W / S.H + MM_EDGE; // the frame's width at that height

// The room the build bar leaves at its right for the minimap, gap included (barFit asks): the map's true shape at the bar's full
// height. A narrow window: what the bar's own width leaves, down to a least size; past that the bar gives way. 0 with no minimap.
const mmFull = (vw, tall) => mmIsle() ? Math.min(mmIsleW(), vw * 0.25) : (Math.max(60, tall) - MM_EDGE) * S.W / S.H + MM_EDGE, mmLeast = vw => Math.max(150, Math.min(220, vw * 0.18)); // tall: the bar's height
function mmRoom(vw, tall) {
  if (!mmShown() || vw < 640) return 0;
  return Math.round(Math.max(mmLeast(vw), Math.min(mmFull(vw, tall), vw - 24 - MM_GAP - (BAR.bl ? BAR.bl + BAR.own : BAR.want)))) + MM_GAP;
}
// Size and place it: from the build bar to the right-hand margin. Runs 4x a second. The bar comes first (barFit keeps it one
// size all match and leaves mmRoom), so it is told when the minimap comes or goes, or when it needs other room (a new map).
function mmLayout() {
  const bb = $('buildbar'), vw = document.documentElement.clientWidth, need = mmRoom(vw, bb.offsetHeight), off = !mmOn && vw >= 640 && mmPlays(); // off: hidden with N, which outlasts the match: a small button in its place brings it back
  if (need !== BAR.mm || mmBox.hidden === !!(need || off) || mmBox.classList.contains('off') !== off) {
    mmBox.hidden = !(need || off); mmBox.classList.toggle('off', off); barFit(); if (!mvPlace('minimap')) mmBox.style.bottom = '';
  }
  if (off && !mvOut('minimap')) { const r = bb.getBoundingClientRect(); mmBox.style.bottom = vw - 12 - MM_GAP - mmBox.offsetWidth < r.right ? Math.round(innerHeight - r.top) + MM_GAP + 'px' : ''; } // (above the bar where the bar takes the whole width)
  if (!need) return false;
  const isle = mmIsle(), box = Math.floor(vw - 12 - MM_GAP - bb.getBoundingClientRect().right), w = Math.max(60, Math.round(isle ? Math.min(box, mmIsleW()) : box) - MM_EDGE), tall = Math.max(40, bb.offsetHeight - MM_EDGE);
  const h = Math.round(isle ? w * S.H / S.W : Math.min(tall, w * S.H / S.W * MM_FIT)), mw = isle ? w : Math.round(Math.min(w, h * S.W / S.H * MM_FIT)), dpr = Math.min(2, window.devicePixelRatio || 1);
  if (w !== MM.w || h !== MM.h || mw !== MM.mw || dpr !== MM.dpr) {
    MM.w = w; MM.h = h; MM.mw = mw; MM.mx = (w - mw) / 2; MM.z = Math.max(1, Math.min(1.4, mw / 300)); MM.dpr = dpr; MM.fogAt = MM.drawAt = 0;
    mmCv.style.width = w + 'px'; mmCv.style.height = h + 'px'; mmCv.width = Math.round(w * dpr); mmCv.height = Math.round(h * dpr);
    mvPlace('minimap'); // (where the player put it, held inside the window at its new size)
  }
  return true;
}

const mmR = (x, y) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) ^ 0x5bf03635; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; }; // 0..1, always the same for a place
const mmN = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return (mmR(i, j) * (1 - a) + mmR(i + 1, j) * a) * (1 - b) + (mmR(i, j + 1) * (1 - a) + mmR(i + 1, j + 1) * a) * b; };
const mmTurn = l => ME ? l.slice().reverse() : l; // cells in the order they are shown: on the right-hand side the map lies upside down, but not its rocks and trees
const mmCanvas = (w, h, cv) => { cv = cv || document.createElement('canvas'); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } return cv; };
// Where a field lies above a level: its area as one path and its edge as another (marching squares over nx x ny points; sx, sy: canvas
// pixels from one to the next, ox, oy: where the first one lies). Drawn as lines, a shore or a body of men stays sharp at any size.
function mmArea(f, nx, ny, t, sx, sy, ox = 0, oy = 0) {
  const area = new Path2D(), edge = new Path2D(), px = [0, 0, 0, 0], py = [0, 0, 0, 0];
  for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    const i = y * nx + x, a = f[i] - t, b = f[i + 1] - t, c = f[i + nx + 1] - t, d = f[i + nx] - t, m = (a > 0 ? 1 : 0) | (b > 0 ? 2 : 0) | (c > 0 ? 4 : 0) | (d > 0 ? 8 : 0); if (!m) continue;
    const X = ox + x * sx, Y = oy + y * sy;
    if (m === 15) { let w = 1; while (x + w < nx - 1 && f[i + w + 1] > t && f[i + nx + w + 1] > t) w++; area.rect(X, Y, w * sx, sy); x += w - 1; continue; }
    let n = 0, on = false; const go = (u, v) => { if (on) area.lineTo(u, v); else { area.moveTo(u, v); on = true; } }, cut = (u, v) => { px[n] = u; py[n++] = v; go(u, v); };
    if (a > 0) go(X, Y); if (a > 0 !== b > 0) cut(X + sx * a / (a - b), Y); if (b > 0) go(X + sx, Y); if (b > 0 !== c > 0) cut(X + sx, Y + sy * b / (b - c));
    if (c > 0) go(X + sx, Y + sy); if (c > 0 !== d > 0) cut(X + sx * d / (d - c), Y + sy); if (d > 0) go(X, Y + sy); if (d > 0 !== a > 0) cut(X, Y + sy * a / (a - d));
    area.closePath(); const q = m === 10 ? 1 : 0; for (let k = 0; k < n; k += 2) { const u = (k + q) % n, v = (k + q + 1) % n; edge.moveTo(px[u], py[u]); edge.lineTo(px[v], py[v]); }
  }
  return { area, edge };
}
// The outline of a body of men, the same line in closed loops: a few hundred points instead of thousands of cells, for it is drawn all match long.
// (No man may stand on the outermost points of the field.) MM_WAY: from which side of a cell to which the line runs, the men at its right hand
// (0 top, 1 right, 2 bottom, 3 left), by which of its corners lie in the crowd.
const MM_WAY = [[], [0, 3], [1, 0], [1, 3], [2, 1], [0, 1, 2, 3], [2, 0], [2, 3], [3, 2], [0, 2], [1, 2, 3, 0], [1, 2], [3, 1], [0, 1], [3, 0], []];
function mmLoops(f, nx, ny, t, q, ox, oy) {
  const n = nx * ny, L = MM.loops && MM.loops.n === n ? MM.loops : (MM.loops = { n, to: new Int32Array(2 * n).fill(-1), at: new Float32Array(2 * n) }), { to, at } = L, from = [], path = new Path2D(); // a point lies on a grid line: 2 i + 0 right of point i, 2 i + 1 under it; at: how far along
  for (let y = 0; y < ny - 1; y++) for (let i = y * nx, e = i + nx - 1; i < e; i++) {
    const a = f[i], b = f[i + 1], c = f[i + nx + 1], d = f[i + nx], m = (a > t ? 1 : 0) | (b > t ? 2 : 0) | (c > t ? 4 : 0) | (d > t ? 8 : 0); if (!m || m === 15) continue;
    const w = MM_WAY[m], id = s => s === 0 ? 2 * i : s === 1 ? 2 * i + 3 : s === 2 ? 2 * (i + nx) : 2 * i + 1;
    if (a > t !== b > t) at[2 * i] = (a - t) / (a - b); if (a > t !== d > t) at[2 * i + 1] = (a - t) / (a - d);
    for (let k = 0; k < w.length; k += 2) { const s = id(w[k]); to[s] = id(w[k + 1]); from.push(s); }
  }
  const X = o => ox + ((o >> 1) % nx + (o & 1 ? 0 : at[o])) * q, Y = o => oy + (((o >> 1) / nx | 0) + (o & 1 ? at[o] : 0)) * q;
  for (const s of from) { if (to[s] < 0) continue; path.moveTo(X(s), Y(s)); for (let o = s; ;) { const k = to[o]; to[o] = -1; if (k < 0 || k === s) break; path.lineTo(X(k), Y(k)); o = k; } path.closePath(); }
  return path;
}
// a yes or no for every cell, softened over its neighbours: what mmArea draws a round outline from
function mmSoft(T, nx, ny, is, n = 1) {
  let a = new Float32Array(nx * ny), b = new Float32Array(nx * ny); for (let i = 0; i < a.length; i++) a[i] = is(T[i]) ? 1 : 0;
  for (; n > 0; n--) { for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const l = x ? x - 1 : 0, r = x < nx - 1 ? x + 1 : x, u = y ? y - 1 : 0, d = y < ny - 1 ? y + 1 : y, i = y * nx; b[i + x] = (a[i + x] * 4 + (a[i + l] + a[i + r] + a[u * nx + x] + a[d * nx + x]) * 2 + a[u * nx + l] + a[u * nx + r] + a[d * nx + l] + a[d * nx + r]) / 16; } [a, b] = [b, a]; }
  return a;
}
// The road from gate to gate: the easiest way across for a cart, round rocks, woods and water (once a match; only where two bases face each other)
function mmRoad(T, nx, ny) {
  if (!T || g.players.length > 2) return null;
  const Q = 3, x0 = Math.round(S.FRONT_X / 8), x1 = nx - x0, y0 = Math.ceil(S.TOP / 8) + 2, y1 = Math.floor((S.LANE_H - S.TOP) / 8) - 2, rows = Math.floor((y1 - y0) / Q), cols = Math.floor((x1 - x0) / Q), at = P => { const m = S.homeMid(g, { pl: P.id }) / 8; return ME ? ny - m : m; };
  if (rows < 3 || cols < 3) return null;
  const top = ME ? ny - y1 : y0, bad = (x, y) => { let n = 0; for (let j = -2; j <= 2; j += 2) for (let i = -2; i <= 2; i += 2) { const t = T[Math.min(ny - 1, Math.max(0, y + j)) * nx + x + i]; n += t === 8 || mmWet(t) ? 6 : t === 1 || t === 2 || t === 3 ? 2 : 0; } return n; };
  const mid = Math.round((at(g.players[0]) - top) / Q), cost = new Float32Array(rows * cols).fill(1e9), from = new Int16Array(rows * cols); cost[Math.max(0, Math.min(rows - 1, mid))] = 0;
  for (let c = 1; c < cols; c++) for (let r = 0; r < rows; r++) { const here = bad(x0 + c * Q, top + r * Q) + Math.abs(r - mid) * 0.05; for (let d = -1; d <= 1; d++) { const p = r + d; if (p < 0 || p >= rows) continue; const v = cost[(c - 1) * rows + p] + here + d * d * 0.7; if (v < cost[c * rows + r]) { cost[c * rows + r] = v; from[c * rows + r] = p; } } }
  let r = Math.max(0, Math.min(rows - 1, mid)); const pts = []; for (let c = cols - 1; c >= 0; c--) { pts.push([x0 + c * Q, top + r * Q + 0.5]); r = from[c * rows + r]; }
  for (let n = 0; n < 3; n++) for (let i = 1; i < pts.length - 1; i++) pts[i][1] = (pts[i - 1][1] + pts[i][1] * 2 + pts[i + 1][1]) / 4; // (no elbows)
  return pts;
}
// The land itself, painted once a match and once a size of the frame: vellum with washes of green and dry grass, hills in soft light with their
// height lines, water with an inked shore, and the rock stacks. (Woods and houses, which fall during a match, go on top in mmGround.)
function mmLand(W, H) {
  const map = g.map, nx = map ? map.nx : Math.ceil(S.W / 8), ny = map ? map.ny : Math.ceil(S.H / 8), N = nx * ny, T = map && mmTurn(map.type), hgt = map && mmTurn(map.hgt), k = W / nx, ky = H / ny, u = MM.dpr * MM.z;
  MM.road = null; MM.cell = [k, ky];
  const cells = mmCanvas(nx, ny), cx = cells.getContext('2d'), img = cx.createImageData(nx, ny), d = img.data;
  for (let i = 0; i < N; i++) {
    const x = i % nx, y = (i / nx) | 0, t = map ? T[i] : 0, a = mmN(x / 30, y / 22), b = mmN(x / 9 + 40, y / 7), g1 = Math.max(0, Math.min(1, (a - 0.36) * 4)), v = 10 * (b - 0.5);
    let r = 170 - 40 * g1 + v, gr = 148 - 14 * g1 + v, bl = 104 - 30 * g1 + v * 0.8; // vellum, and the green washed over it in broad patches
    if (t === 1 || t === 7) { r += (92 - r) * 0.5; gr += (100 - gr) * 0.5; bl += (58 - bl) * 0.5; } else if (t === 12) { r *= 0.86; gr *= 0.8; bl *= 0.76; } else if (t === 6) { r *= 0.7; gr *= 0.68; bl *= 0.64; }
    let q = 1; if (map && t !== 8 && !mmWet(t)) { const l = hgt[i ? i - 1 : i], up = hgt[i >= nx ? i - nx : i], e = hgt[i < N - 1 ? i + 1 : i], w = hgt[i < N - nx ? i + nx : i]; q += Math.max(-0.3, Math.min(0.24, (Math.min(6, Math.max(-6, e - l)) + Math.min(6, Math.max(-6, w - up))) * 0.06)); }
    d[i * 4] = Math.min(255, r * q); d[i * 4 + 1] = Math.min(255, gr * q); d[i * 4 + 2] = Math.min(255, bl * q); d[i * 4 + 3] = 255;
  }
  cx.putImageData(img, 0, 0);
  const cv = mmCanvas(W, H), c = cv.getContext('2d'); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.drawImage(cells, 0, 0, W, H); c.lineCap = c.lineJoin = 'round';
  // the vellum's grain, at the picture's own pixels
  const gt = mmCanvas(128, 128), gx = gt.getContext('2d'), gi = gx.createImageData(128, 128);
  for (let i = 0; i < 16384; i++) { const v = 128 + 54 * (mmN((i % 128) / 9 + 9, (i >> 7) / 6 + 5) - 0.5) + 40 * (mmN((i % 128) / 2.1 + 60, (i >> 7) / 2.1 + 31) - 0.5); gi.data[i * 4] = gi.data[i * 4 + 1] = gi.data[i * 4 + 2] = v; gi.data[i * 4 + 3] = 255; }
  gx.putImageData(gi, 0, 0); c.globalCompositeOperation = 'overlay'; c.fillStyle = c.createPattern(gt, 'repeat'); c.fillRect(0, 0, W, H); c.globalCompositeOperation = 'source-over';
  if (!map) return cv;
  const at = (f, t) => mmArea(f, nx, ny, t, k, ky, k / 2, ky / 2), ink = (p, col, w, dx = 0, dy = 0) => { c.save(); c.translate(dx, dy); c.strokeStyle = col; c.lineWidth = w * u; c.stroke(p); c.restore(); };
  // hills: two height lines (a rock's own height does not count)
  const hill = new Float32Array(N); let top = 0; for (let i = 0; i < N; i++) { hill[i] = T[i] === 8 ? 0 : hgt[i]; top = Math.max(top, hill[i]); }
  if (top > 3) for (const f of [0.3, 0.62]) ink(at(hill, top * f).edge, 'rgba(70,48,24,.34)', 0.7);
  const road = MM.road = mmRoad(T, nx, ny);
  if (road) { const way = () => { c.beginPath(); road.forEach((p, i) => i ? c.lineTo(p[0] * k, p[1] * ky) : c.moveTo(p[0] * k, p[1] * ky)); }; way(); c.strokeStyle = 'rgba(66,44,22,.42)'; c.lineWidth = 3.4 * u; c.stroke(); c.strokeStyle = 'rgba(214,190,140,.92)'; c.lineWidth = 1.8 * u; c.stroke(); }
  // water: sand round it, the wash, deep water darker, a pale line along the inked shore
  const wet = mmSoft(T, nx, ny, mmWet), sea = at(wet, 0.5), deep = at(mmSoft(T, nx, ny, t => mmWet(t) && t !== 10, 5), 0.86);
  ink(sea.edge, 'rgba(222,200,150,.75)', 4.4); c.fillStyle = '#46707c'; c.fill(sea.area); c.fillStyle = 'rgba(28,62,82,.62)'; c.fill(deep.area); ink(deep.edge, 'rgba(176,208,206,.34)', 0.8);
  if (map.sea && map.sea.ford) { // the shallows round the island in the middle, the one way across on foot: pale, the sand showing through, with the ripples of a map's ford
    const ford = at(mmSoft(T, nx, ny, t => t === 10), 0.5), p = new Path2D(); c.fillStyle = 'rgba(196,204,158,.50)'; c.fill(ford.area);
    for (let y = 2.4 * u, i = 0; y < H; y += 3.6 * u, i++) for (let x = (i % 2 ? 0 : 4.6) * u; x < W; x += 9.2 * u) { p.moveTo(x, y); p.quadraticCurveTo(x + 1.5 * u, y - 1.5 * u, x + 3 * u, y); p.quadraticCurveTo(x + 4.5 * u, y + 1.5 * u, x + 6 * u, y); }
    c.save(); c.clip(ford.area); c.strokeStyle = 'rgba(40,74,84,.55)'; c.lineWidth = 0.8 * u; c.stroke(p); c.restore();
  }
  ink(sea.edge, 'rgba(30,24,16,.86)', 1);
  // the rock stacks: their outline drawn upwards step by step is the cliff, fluted, and on it lies the flat green top
  const rock = at(mmSoft(T, nx, ny, t => t === 8), 0.5), tall = Math.round(6.5 * u), rc = mmCanvas(W, H), r = rc.getContext('2d');
  r.fillStyle = '#80694c'; for (let i = 0; i <= tall; i++) { r.save(); r.translate(0, -i); r.fill(rock.area); r.restore(); }
  r.globalCompositeOperation = 'source-atop'; for (let x = 0, i = 0; x < W; i++) { const w = (0.8 + 1.5 * mmR(i, 77)) * u, dark = i % 2; r.fillStyle = dark ? `rgba(40,26,14,${0.34 + 0.3 * mmR(i, 5)})` : `rgba(226,200,152,${0.10 + 0.34 * mmR(i, 9)})`; r.fillRect(x, 0, w, H); x += w; }
  r.globalCompositeOperation = 'source-over'; r.save(); r.translate(0, -tall); r.lineCap = 'round'; r.fillStyle = '#9aa060'; r.fill(rock.area); r.strokeStyle = '#d9cf96'; r.lineWidth = 1.5 * u; r.stroke(rock.edge); r.strokeStyle = 'rgba(39,26,14,.9)'; r.lineWidth = 0.75 * u; r.stroke(rock.edge); r.restore();
  c.save(); c.translate(3 * u, 1.6 * u); c.fillStyle = 'rgba(38,26,14,.40)'; c.fill(rock.area); c.restore(); ink(rock.edge, 'rgba(39,26,14,.85)', 1.6); c.drawImage(rc, 0, 0);
  if (S.BASES > 2) { // the ridges between the valleys: a chain of peaks along their tops, the way maps draw mountains (a long bare top looked like a road from base to base)
    const solid = (x, y) => [[0, 0], [-6, 0], [6, 0], [0, -4], [0, 3]].every(([a, b]) => { const i = Math.floor((x + a * u) / k), j = Math.floor((y + tall + b * u) / ky); return i < 0 || i >= nx || (j >= 0 && j < ny && T[j * nx + i] === 8); });
    for (let y = 3 * u, j = 0; y < H; y += 3.1 * u, j++) for (let x = (j % 3 * 4.6 + 1) * u, i = 0; x < W + 6 * u; x += 14 * u, i++) {
      const q = mmR(i + 7, j + 3), X = x + (mmR(i, j) - 0.5) * 5 * u, Y = y + (mmR(j + 5, i) - 0.5) * 2 * u, w = (3.9 + 2 * q) * u, h = (5.4 + 3.6 * q) * u, px = X + (mmR(i, j + 40) - 0.6) * w * 0.5; if (!solid(X, Y)) continue;
      const face = (l, m, col) => { c.fillStyle = col; c.beginPath(); c.moveTo(l, Y); c.lineTo(px, Y - h); c.lineTo(px + w * 0.16, Y - h * 0.45); c.lineTo(m, Y); c.closePath(); c.fill(); };
      face(X - w, px, '#d8c594'); face(X + w, px, '#6b553a'); c.strokeStyle = 'rgba(39,26,14,.92)'; c.lineWidth = 0.9 * u; c.beginPath(); c.moveTo(X - w, Y); c.lineTo(px, Y - h); c.lineTo(X + w, Y); c.stroke();
    }
  }
  return cv;
}
// The ground: the land, and what can change on it (again when the map does: houses fall, woods are felled), and each base's land.
function mmGround() {
  const map = g.map, W = Math.max(1, Math.round(MM.mw * MM.dpr)), H = mmCv.height, u = MM.dpr * MM.z, TAU = Math.PI * 2; if (MM.g !== g || !MM.land || MM.land.width !== W || MM.land.height !== H) MM.land = mmLand(W, H);
  MM.g = g; MM.ver = map ? map.ver : 0;
  const cv = MM.ground = mmCanvas(W, H, MM.ground), c = cv.getContext('2d'), fx = W / S.W, fy = H / S.H, X = x => (ME ? S.W - x : x) * fx, Y = y => (ME ? S.H - y : y) * fy; c.drawImage(MM.land, 0, 0); c.lineCap = c.lineJoin = 'round';
  if (map) {
    const nx = map.nx, ny = map.ny, T = mmTurn(map.type), kx = W / nx, ky = H / ny, trees = [], stumps = [];
    for (const f of map.farms || []) { // a field: furrows in its crop's colour
      c.save(); c.translate(X(f.x), Y(f.y)); c.rotate(f.rot || 0); const w = f.w * fx, h = f.d * fy; c.fillStyle = f.crop === 'wheat' || f.crop === 'corn' ? 'rgba(204,164,72,.55)' : 'rgba(104,116,56,.6)'; c.fillRect(-w / 2, -h / 2, w, h);
      c.strokeStyle = 'rgba(66,46,20,.55)'; c.lineWidth = 0.7 * u; c.beginPath(); for (let y = -h / 2 + 1.4 * u; y < h / 2; y += 2.2 * u) { c.moveTo(-w / 2, y); c.lineTo(w / 2, y); } c.stroke(); c.restore();
    }
    for (let y = 0; y < ny; y += 3) for (let x = 0; x < nx; x += 3) { let n = 0, s = 0; for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { const t = T[Math.min(ny - 1, y + j) * nx + Math.min(nx - 1, x + i)]; n += t === 1; s += t === 7; } const l = n > 2 ? trees : s > 2 ? stumps : null; if (l) l.push([(x + 0.8 + 1.4 * mmR(x, y)) * kx, (y + 0.8 + 1.4 * mmR(y + 9, x)) * ky, (1.75 + 0.9 * mmR(x + 3, y + 5)) * u]); }
    const dots = (l, col, dx, dy, m, a = 0) => { c.fillStyle = col; c.beginPath(); for (const [x, y, r] of l) { c.moveTo(x + dx * r + r * m + a * u, y + dy * r); c.arc(x + dx * r, y + dy * r, r * m + a * u, 0, TAU); } c.fill(); };
    dots(trees, 'rgba(38,26,14,.36)', 0.7, 0.8, 1, 0.2); dots(trees, '#28301a', 0, 0, 1, 0.55); dots(trees, '#566a34', 0, 0, 1); dots(trees, '#8c9a50', -0.26, -0.3, 0.52); dots(stumps, 'rgba(74,52,30,.75)', 0, 0, 0.42);
    for (const h of (map.houses || []).concat(map.ruins || [])) { // a village: the roofs' two slopes; a ruin is an open square of wall
      const i = Math.min(ny - 1, Math.max(0, h.y / 8 | 0)) * nx + Math.min(nx - 1, Math.max(0, h.x / 8 | 0)), t = map.type[i]; if (t !== 2 && t !== 3) continue; const ruin = !h.style, w = Math.max(4 * u, h.w * fx * 1.12), d = Math.max(3 * u, h.d * fy * 1.12);
      c.save(); c.translate(X(h.x), Y(h.y)); c.rotate(h.rot || 0); c.fillStyle = 'rgba(38,26,14,.45)'; c.fillRect(-w / 2 + u, -d / 2 + 1.2 * u, w, d); c.fillStyle = MM_INK; c.fillRect(-w / 2 - 0.6 * u, -d / 2 - 0.6 * u, w + 1.2 * u, d + 1.2 * u);
      if (ruin) { c.fillStyle = '#a99c80'; c.fillRect(-w / 2, -d / 2, w, d); c.fillStyle = '#5b4a34'; c.fillRect(-w / 2 + u, -d / 2 + u, w - 2 * u, d - 2 * u); } else { c.fillStyle = '#b98a4e'; c.fillRect(-w / 2, -d / 2, w, d / 2); c.fillStyle = '#74502c'; c.fillRect(-w / 2, 0, w, d / 2); }
      c.restore();
    }
  }
  MM.yards = [];
  for (const P of g.players) { // each base: a trodden yard inside a low wall with bastions at its corners, the gate where the road comes in; before it the ground for walls, hatched like a map's glacis
    const rt = P.side !== ME, B = x => (rt ? S.W - x : x) * fx, m = (ME ? S.H - S.homeMid(g, { pl: P.id }) : S.homeMid(g, { pl: P.id })) * fy, hh = (S.LANE_H / 2 - S.TOP + 6) * fy, s = MM_SIDE[P.side], l = B(S.LAND_X), e = B(S.BUILD_X), f = B(S.FRONT_X), o = rt ? -1 : 1, y0 = Math.max(2.5 * u, m - hh), y1 = Math.min(H - 2.5 * u, m + hh), x0 = Math.min(l, e), w = Math.abs(e - l);
    const yard = c.createLinearGradient(l, 0, e, 0); yard.addColorStop(0, 'rgba(112,88,56,.62)'); yard.addColorStop(1, 'rgba(150,124,82,.40)'); c.fillStyle = yard; c.fillRect(x0, y0, w, y1 - y0); c.fillStyle = `rgba(${MM_WASH[P.side]},.20)`; c.fillRect(x0, y0, w, y1 - y0);
    const hq = !rt && g.buildings.find(b => b.hq && (b.pl != null ? b.pl : b.side) === P.id), hx = hq ? X(hq.x) : (l + e) / 2, hy = hq ? Y(hq.y) : m; // (the enemy's castle stands in his yard's middle: where his HQ really is is for the scouts to find)
    if (rt) MM.yards.push({ pl: P.id, side: P.side, x: hx / W, y: hy / H });
    const gate = MM.road ? MM.road[rt ? 0 : MM.road.length - 1] : null, end = gate && Math.abs(gate[0] * MM.cell[0] - f) < 30 * u ? gate : null, gy = m;
    for (const [col, lw] of [['rgba(66,44,22,.42)', 3.4], ['rgba(214,190,140,.92)', 1.8]]) { c.strokeStyle = col; c.lineWidth = lw * u; c.beginPath(); c.moveTo(hx, hy); c.lineTo(e, gy); c.lineTo(end ? end[0] * MM.cell[0] : f, end ? end[1] * MM.cell[1] : gy); c.stroke(); }
    c.strokeStyle = `rgba(${s.map(v => Math.round(v * 0.5))},.5)`; c.lineWidth = 0.8 * u; c.beginPath(); for (let y = y0 + 2 * u, i = 0; y < y1; y += 3.4 * u, i++) if (Math.abs(y - gy) > 4 * u) { c.moveTo(e + o * 2 * u, y); c.lineTo(e + (f - e) * (i % 2 ? 0.62 : 0.95), y); } c.stroke();
    const wall = () => { c.beginPath(); c.moveTo(l, y0); c.lineTo(e, y0); c.lineTo(e, gy - 4 * u); c.moveTo(e, gy + 4 * u); c.lineTo(e, y1); c.lineTo(l, y1); }, stone = `rgb(${s.map((v, i) => Math.round(v * 0.34 + [206, 184, 142][i] * 0.66))})`;
    wall(); c.strokeStyle = MM_INK; c.lineWidth = 3.4 * u; c.stroke(); c.strokeStyle = stone; c.lineWidth = 1.5 * u; c.stroke();
    for (const [x, y, q] of [[e, y0, 2.8], [e, y1, 2.8], [e, gy - 5 * u, 2.3], [e, gy + 5 * u, 2.3], [(l + e) / 2, y0, 2.2], [(l + e) / 2, y1, 2.2]]) { const a = q * u; c.fillStyle = MM_INK; c.fillRect(x - a - 0.8 * u, y - a - 0.8 * u, 2 * a + 1.6 * u, 2 * a + 1.6 * u); c.fillStyle = stone; c.fillRect(x - a, y - a, 2 * a, 2 * a); c.fillStyle = 'rgba(39,26,14,.45)'; c.fillRect(x + a * 0.2, y - a, a * 0.8, 2 * a); }
  }
  MM.pic = null;
}
// The ground at the frame's own size. Past the map's ends (a frame wider than the map) the land or the sea runs on, mirrored and darker.
function mmPic() {
  const W = mmCv.width, H = mmCv.height, x0 = Math.round(MM.mx * MM.dpr), mw = W - 2 * x0, gr = MM.land, q = Math.min(gr.width, gr.width * x0 / mw), cv = MM.pic = MM.sheet = mmCanvas(W, H, MM.sheet);
  const c = cv.getContext('2d'); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.drawImage(MM.ground, x0, 0, mw, H); if (x0 < 1) return;
  c.save(); c.translate(x0, 0); c.scale(-1, 1); c.drawImage(gr, 0, 0, q, gr.height, 0, 0, x0, H); c.restore();
  c.save(); c.translate(W - x0, 0); c.scale(-1, 1); c.drawImage(gr, gr.width - q, 0, q, gr.height, -x0, 0, x0, H); c.restore();
  c.fillStyle = 'rgba(28,20,12,.45)'; c.fillRect(0, 0, x0, H); c.fillRect(W - x0, 0, x0, H);
}

// What lies over the picture's rim whatever the battle does: the dark, singed edge of an old map. And the shade over what my side does
// not see right now: dusk with drifts in it and a fine hatching. Both are made when the frame's size changes.
function mmSheets() {
  const W = mmCv.width, H = mmCv.height, d = MM.dpr;
  MM.rim = mmCanvas(W, H); let c = MM.rim.getContext('2d');
  for (const [x0, y0, x1, y1, r] of [[0, 0, 0, 1, 12], [0, H, 0, -1, 12], [0, 0, 1, 0, 16], [W, 0, -1, 0, 16]]) { const q = c.createLinearGradient(x0, y0, x0 + x1 * r * d, y0 + y1 * r * d); q.addColorStop(0, 'rgba(26,15,6,.78)'); q.addColorStop(0.35, 'rgba(32,20,9,.32)'); q.addColorStop(1, 'rgba(32,20,9,0)'); c.fillStyle = q; c.fillRect(0, 0, W, H); }
  MM.mist = mmCanvas(W, H); c = MM.mist.getContext('2d'); c.fillStyle = 'rgba(24,21,24,.62)'; c.fillRect(0, 0, W, H);
  for (let i = 0, n = Math.ceil(W / (17 * d)); i < n; i++) { const x = mmR(i, 3) * W, y = mmR(i, 8) * H, r = (16 + 34 * mmR(i, 5)) * d, q = c.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, 'rgba(150,140,130,.13)'); q.addColorStop(1, 'rgba(150,140,130,0)'); c.fillStyle = q; c.fillRect(x - r, y - r, 2 * r, 2 * r); }
  c.strokeStyle = 'rgba(224,204,164,.10)'; c.lineWidth = d; c.beginPath(); for (let x = -H; x < W; x += 5 * d) { c.moveTo(x, H); c.lineTo(x + H, 0); } c.stroke();
  MM.sheets = W + 'x' + H;
}
// The mist with my units' and buildings' sight cut out of it (and my watch posts' strip), its edge soft: the holes are drawn small and
// stretched. The whole map is clear while a satellite pass shows it, or with no fog at all.
function mmFog() {
  const W = mmCv.width, H = mmCv.height, Q = 1 / (3 * MM.dpr);
  if (MM.sheets !== W + 'x' + H) mmSheets();
  if (!MM.fog) { MM.fog = document.createElement('canvas'); MM.holes = document.createElement('canvas'); }
  const f = MM.fog, o = MM.holes, w = Math.ceil(W * Q), h = Math.ceil(H * Q); if (f.width !== W || f.height !== H) { f.width = W; f.height = H; } if (o.width !== w || o.height !== h) { o.width = w; o.height = h; }
  const c = f.getContext('2d'), q = o.getContext('2d'), kx = MM.mw * MM.dpr / S.W, ky = MM.h * MM.dpr / S.H;
  c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, W, H); q.setTransform(1, 0, 0, 1, 0, 0); q.clearRect(0, 0, w, h);
  if (!g.fog || (g.reveal && g.reveal[ME] && g.reveal[ME].all > 0)) return;
  q.setTransform(Q, 0, 0, Q, 0, 0); q.fillStyle = '#000';
  const wx = S.watchOf(g, ME), eyes = []; for (const list of [g.units, g.buildings]) for (const u of list) { if (!u.alive || u.side !== ME) continue; const r = S.sightOf(u), x = mmX(u.x), y = mmY(u.y); if (r > 0 && x === x) eyes.push(x, y, r); }
  for (const [al, m] of [[0.5, 1.04], [1, 0.94]]) { const strip = wx > 0 ? mmX(ME ? S.W - wx : wx) + (m > 1 ? 3 * MM.dpr : 0) : -9; q.globalAlpha = al; q.beginPath(); if (wx > 0) q.rect(-9, -9, strip + 9, H + 18); // (from my end of the picture; who sees nothing beyond it needs no hole of his own)
    for (let i = 0; i < eyes.length; i += 3) { const x = eyes[i], y = eyes[i + 1], r = eyes[i + 2] * m; if (x + r * kx <= strip) continue; q.moveTo(x + r * kx, y); q.ellipse(x, y, r * kx, r * ky, 0, 0, Math.PI * 2); } q.fill(); }
  q.globalAlpha = 1; c.drawImage(MM.mist, 0, 0); c.globalCompositeOperation = 'destination-out'; c.imageSmoothingEnabled = true; c.drawImage(o, 0, 0, w / Q, h / Q);
}
// a base's castle: a keep between two towers, their pointed roofs and the flag in its side's colour (q: whose place is not known: dim, with a question mark)
function mmCastle(c, x, y, s, col, q, dir = 1) {
  const u = s / 6, box = (a, b, w, h) => c.rect(x + a * u, y + b * u, w * u, h * u), tri = (a, b, w, h) => { c.moveTo(x + a * u, y + b * u); c.lineTo(x + (a + w / 2) * u, y + (b - h) * u); c.lineTo(x + (a + w) * u, y + b * u); c.closePath(); };
  const walls = () => { box(-5, 0.4, 10, 4.8); box(-6.4, -2, 3.4, 7.2); box(3, -2, 3.4, 7.2); box(-2.2, -4.6, 4.4, 9.8); }, roofs = () => { tri(-7, -2, 4.6, 4.2); tri(2.4, -2, 4.6, 4.2); tri(-2.9, -4.6, 5.8, 5.4); }, rgb = k => `rgb(${col.map(v => Math.round(Math.min(255, v * k)))})`;
  c.lineJoin = 'round'; c.fillStyle = 'rgba(30,20,10,.42)'; c.beginPath(); c.ellipse(x + 1.6 * u, y + 5.2 * u, 7.6 * u, 1.9 * u, 0, 0, Math.PI * 2); c.fill();
  c.strokeStyle = MM_INK; c.lineWidth = 2.2 * u; c.beginPath(); walls(); roofs(); c.stroke();
  c.fillStyle = '#e6d6b0'; c.beginPath(); walls(); c.fill(); c.fillStyle = 'rgba(96,70,40,.62)'; c.beginPath(); box(-4.3, -2, 1.3, 7.2); box(5, -2, 1.4, 7.2); box(0.6, -4.6, 1.6, 9.8); box(2.2, 0.4, 0.8, 4.8); c.fill();
  c.fillStyle = rgb(1); c.beginPath(); roofs(); c.fill(); c.fillStyle = rgb(0.55); c.beginPath(); for (const [a, b, w, h] of [[-4.7, -2, 2.3, 4.2], [4.7, -2, 2.3, 4.2], [0, -4.6, 2.9, 5.4]]) { c.moveTo(x + a * u, y + (b - h) * u); c.lineTo(x + (a + w) * u, y + b * u); c.lineTo(x + a * u, y + b * u); c.closePath(); } c.fill();
  c.fillStyle = MM_INK; c.beginPath(); c.moveTo(x - 1.15 * u, y + 5.2 * u); c.lineTo(x - 1.15 * u, y + 2.6 * u); c.arc(x, y + 2.6 * u, 1.15 * u, Math.PI, 0); c.lineTo(x + 1.15 * u, y + 5.2 * u); c.closePath(); c.fill(); c.fillRect(x - 0.5 * u, y - 2.6 * u, u, 1.9 * u);
  if (q) { c.font = `700 ${11 * u}px "Barlow Condensed",sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = 3 * u; c.strokeStyle = 'rgba(20,12,6,.9)'; c.strokeText('?', x, y); c.fillStyle = '#ffe9bc'; c.fillText('?', x, y); return; }
  mmFlag(c, x, y - 9.6 * u, 0.62 * u, col, dir, 5);
}
// More than one base a side: whose is whose, written under the castle. "You", an ally or an enemy by name if a person plays there, an AI ally as "Ally".
function mmName(c, P, m) {
  const name = P.id === MEP ? 'You' : personAt(P) || (P.side === ME ? 'Ally' : ''); if (!name) return;
  const b = g.buildings.find(o => o.hq && o.pl === P.id), y = b && b.alive && MM.yards.find(q => q.pl === P.id); if (!b || !b.alive) return;
  const known = P.side === ME || S.visible(g, ME, b) || g.seen[ME].has(b.id), X = known || !y ? mmX(b.x) : (MM.mx + y.x * MM.mw) * MM.dpr, Y = known || !y ? mmY(b.y) : y.y * mmCv.height; // (an enemy's HQ my side has not found: under the castle with the question mark)
  c.font = `700 ${9.6 * m}px "Barlow Condensed",sans-serif`; c.textAlign = 'center'; c.textBaseline = 'top'; c.lineJoin = 'round'; c.lineWidth = 3 * m; c.strokeStyle = 'rgba(16,10,5,.92)';
  const r = c.measureText(name).width / 2 + 3 * m, x = Math.max(r, Math.min(mmCv.width - r, X)); // (a long name stays inside the picture)
  c.strokeText(name, x, Y + 8.2 * m); c.fillStyle = P.id === MEP ? '#ffdf98' : P.side === ME ? '#f6f0e2' : MM_LITE[P.side]; c.fillText(name, x, Y + 8.2 * m); MM.drawn.names.push({ pl: P.id, name, x: X / MM.dpr, y: Y / MM.dpr });
}
// a pennant on its pole, foot at x, y; k: canvas pixels to its unit, up: the pole's length under the cloth
function mmFlag(c, x, y, k, col, dir, up = 6) {
  y = Math.max(y, (up + 10) * k); const t = y - (up + 7) * k, L = 9.6 * k * dir, cloth = () => { c.beginPath(); c.moveTo(x, t); c.quadraticCurveTo(x + L * 0.5, t - 1.2 * k, x + L, t + 1.1 * k); c.lineTo(x + L * 0.74, t + 3.5 * k); c.lineTo(x + L, t + 6.3 * k); c.quadraticCurveTo(x + L * 0.5, t + 4.9 * k, x, t + 6.8 * k); c.closePath(); };
  c.lineCap = c.lineJoin = 'round'; c.strokeStyle = 'rgba(16,10,5,.92)'; c.lineWidth = 2.7 * k; c.beginPath(); c.moveTo(x, y); c.lineTo(x, t - 1.2 * k); c.stroke(); c.lineWidth = 2.2 * k; cloth(); c.stroke();
  c.fillStyle = `rgb(${col})`; cloth(); c.fill(); c.save(); cloth(); c.clip(); c.fillStyle = 'rgba(255,255,255,.34)'; c.fillRect(Math.min(x, x + L), t - 2 * k, Math.abs(L), 3.6 * k); c.fillStyle = 'rgba(10,6,20,.28)'; c.fillRect(Math.min(x, x + L), t + 4.6 * k, Math.abs(L), 4 * k); c.restore();
  c.strokeStyle = '#f0d9a4'; c.lineWidth = 1.1 * k; c.beginPath(); c.moveTo(x, y); c.lineTo(x, t - 1.4 * k); c.stroke(); c.fillStyle = '#ffd97e'; c.beginPath(); c.arc(x, t - 1.8 * k, 1.4 * k, 0, Math.PI * 2); c.fill();
}

// How the war stands, three times a second: from the troops my side sees, the front line (row by row the place that parts blue from red best,
// smoothed, gliding to where it is now), each side's ground washed in its colour up to it, the strongest bodies (they carry a pennant)
// and the places where both sides stand in one another's reach (a spark). Nothing under the fog shifts it.
function mmFront(now, men) {
  const W = mmCv.width, H = mmCv.height, d = MM.dpr, m = d * MM.z, x0 = MM.mx * d, w = MM.mw * d, NB = 96, NR = 12, bin = w / NB, row = H / NR, F = MM.front && MM.front.W === W && MM.front.H === H && MM.front.g === g ? MM.front : (MM.front = { W, H, g, x: null, flags: [[], []], fights: [], cv: mmCanvas(W, H) });
  const mass = [new Float32Array((NB + 1) * (NR + 1)), new Float32Array((NB + 1) * (NR + 1))], cell = [new Map(), new Map()], K = 9 * m;
  for (const side of [0, 1]) { const l = men[side], a = mass[side === ME ? 0 : 1], q = cell[side]; for (let i = 0; i < l.length; i += 2) {
    const b = Math.max(0, Math.min(NB, Math.round((l[i] - x0) / bin))), v = Math.max(0, Math.min(NR - 0.001, l[i + 1] / row)), r = v | 0; a[r * (NB + 1) + b] += 1 - v + r; a[(r + 1) * (NB + 1) + b] += v - r;
    const key = (l[i] / K | 0) * 1000 + (l[i + 1] / K | 0), o = q.get(key); if (o) { o.n++; o.x += l[i]; o.y += l[i + 1]; } else q.set(key, { n: 1, x: l[i], y: l[i + 1], i: l[i] / K | 0, j: l[i + 1] / K | 0 }); } }
  const lo = S.FRONT_X / S.W * NB, hi = NB - lo, want = [];
  if (g.players.length < 3) {
    for (let r = 0; r <= NR; r++) { // mine should lie left of the line, his right of it; my foremost and his foremost man set it where the other side is not seen
      let best = 1e9, a = 0, b = 0, cost = 0, mineMax = -1, hisMin = NB + 1; const M = mass[0], E = mass[1], at = r * (NB + 1), up = Math.max(0, r - 1) * (NB + 1), dn = Math.min(NR, r + 1) * (NB + 1), of = (A, i) => A[at + i] + 0.5 * (A[up + i] + A[dn + i]);
      for (let i = 0; i <= NB; i++) cost += of(M, i); // the line at the far left: all of mine are past it
      for (let i = 0; i <= NB; i++) { const mi = of(M, i), hi2 = of(E, i); if (mi > 0.2 && i < hi) mineMax = i; if (hi2 > 0.2 && i > lo && hisMin > NB) hisMin = i; cost += hi2 - mi; if (i < lo || i > hi) continue; if (cost < best - 0.3) { best = cost; a = b = i; } else if (cost < best + 0.3 && b === i - 1) b = i; }
      want.push(hisMin > NB && mineMax < lo ? NB / 2 : hisMin > NB ? Math.min(hi, Math.max(lo, mineMax + 4)) : mineMax < lo ? Math.max(lo, hisMin - 4) : (a + b) / 2);
    }
    for (let n = 0; n < 2; n++) { const q = want.slice(); for (let r = 0; r <= NR; r++) want[r] = (q[Math.max(0, r - 1)] + 2 * q[r] + q[Math.min(NR, r + 1)]) / 4; }
    F.x = F.x ? F.x.map((v, r) => v + (want[r] - v) * 0.22) : want;
  } else F.x = null;
  // the wash and the line, on a sheet of their own: each side's land in its colour, deeper towards the line, and the line itself: a blue edge and a red one, gold between them, on one dark bed
  const c = F.cv.getContext('2d'); c.clearRect(0, 0, W, H);
  if (F.x) {
    const X = r => x0 + F.x[r] * bin, line = () => { c.moveTo(X(0), -4 * d); c.lineTo(X(0), 0); for (let r = 0; r < NR; r++) c.quadraticCurveTo(X(r), (r + 0.25) * row, (X(r) + X(r + 1)) / 2, (r + 0.5) * row), c.quadraticCurveTo(X(r + 1), (r + 0.75) * row, X(r + 1), (r + 1) * row); c.lineTo(X(NR), H + 4 * d); };
    c.lineJoin = 'round'; c.beginPath(); line(); c.strokeStyle = 'rgba(20,12,6,.88)'; c.lineWidth = 6.6 * m; const bed = () => { c.beginPath(); line(); c.stroke(); };
    for (const [end, side] of [[x0 - 9, ME], [x0 + w + 9, 1 - ME]]) {
      const col = MM_WASH[side]; c.save(); c.beginPath(); line(); c.lineTo(end, H + 9); c.lineTo(end, -9); c.closePath(); c.clip();
      const l = c.createLinearGradient(end < W / 2 ? x0 : x0 + w, 0, W / 2, 0); l.addColorStop(0, `rgba(${col},.06)`); l.addColorStop(1, `rgba(${col},.30)`); c.fillStyle = l; c.fillRect(0, 0, W, H);
      const pen = [c.strokeStyle, c.lineWidth]; c.strokeStyle = `rgba(${col},.20)`; for (const lw of [22, 13]) { c.lineWidth = lw * m; bed(); } [c.strokeStyle, c.lineWidth] = pen; bed(); c.strokeStyle = `rgb(${MM_SIDE[side]})`; c.lineWidth = 4.6 * m; bed(); c.restore();
    }
    c.strokeStyle = '#ffe9b8'; c.lineWidth = 1.2 * m; bed();
  }
  // the strongest bodies of each side
  for (const side of [0, 1]) {
    const q = cell[side], sum = o => { let n = 0, x = 0, y = 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const p = q.get((o.i + i) * 1000 + o.j + j); if (p) { n += p.n; x += p.x; y += p.y; } } return { n, x: x / n, y: y / n }; }, found = [];
    for (const s of [...q.values()].map(sum).filter(s => s.n >= 6).sort((a, b) => b.n - a.n)) { if (found.length > 2) break; if (!found.some(o => Math.hypot(o.x - s.x, o.y - s.y) < 62 * m)) found.push(s); }
    const old = F.flags[side]; for (const o of old) o.hit = false;
    for (const s of found) { const o = old.filter(o => !o.hit).sort((a, b) => Math.hypot(a.x - s.x, a.y - s.y) - Math.hypot(b.x - s.x, b.y - s.y))[0]; if (o && Math.hypot(o.x - s.x, o.y - s.y) < 40 * m) { o.hit = true; o.tx = s.x; o.ty = s.y; o.n = s.n; } else old.push({ x: s.x, y: s.y, tx: s.x, ty: s.y, n: s.n, a: 0.05, hit: true }); }
  }
  // where they fight
  const hot = []; for (const o of cell[0].values()) { let n = 0, f = 0, x = 0, y = 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const k = (o.i + i) * 1000 + o.j + j, a = cell[0].get(k), b = cell[1].get(k); if (a) { n += a.n; x += a.x; y += a.y; } if (b) { f += b.n; x += b.x; y += b.y; } } if (n > 1 && f > 1) hot.push({ v: Math.min(n, f), x: x / (n + f), y: y / (n + f) }); }
  F.fights = []; for (const h of hot.sort((a, b) => b.v - a.v)) if (F.fights.length < 4 && !F.fights.some(o => Math.hypot(o.x - h.x, o.y - h.y) < 30 * m)) F.fights.push(h);
}
// the hatching of one side's crowds, over the whole picture: made once a size
function mmHatch(side, W, H, m) {
  const o = MM.hatch[side], key = m + '|' + W + '|' + H; if (o && o.key === key) return o.cv;
  const cv = mmCanvas(W, H, o && o.cv), s = cv.getContext('2d'); s.clearRect(0, 0, W, H); s.beginPath(); for (let x = -H, w = 3.4 * m; x < W; x += w) { s.moveTo(x, side ? 0 : H); s.lineTo(x + H, side ? H : 0); }
  s.strokeStyle = MM_DARK[side]; s.lineWidth = 0.9 * m; s.stroke(); MM.hatch[side] = { key, cv }; return cv;
}
// One side's troops. Five and more who stand near each other are a crowd: one calm shape without a man to be seen in it, one dark rim round it, lit
// along its upper edge; it takes a moment to swell, part or melt away (F: how thick it stands at each point, kept from picture to picture), so
// nothing flickers. Whoever stands alone is a bead, smaller the more of them there are. Drawn on a sheet of the side's own (mmDraw: one side a picture).
function mmTroops(c, l, side, m, sheet) {
  const W = mmCv.width, H = mmCv.height, q = 2.4 * m, R = 8.6 * m, e = R / q, nx = Math.ceil(W / q) + 5, ny = Math.ceil(H / q) + 5, n = nx * ny, f = MM.f && MM.f.length === n ? MM.f.fill(0) : (MM.f = new Float32Array(n)), G = 6.5 * m, gx = Math.ceil(W / G) + 2, gy = Math.ceil(H / G) + 2;
  const men = new Uint16Array(gx * gy), crowd = new Uint16Array(gx * gy), at = i => Math.max(0, Math.min(gy - 1, l[i + 1] / G + 1 | 0)) * gx + Math.max(0, Math.min(gx - 1, l[i] / G + 1 | 0)), todo = [], seen = [];
  for (let i = 0; i < l.length; i += 2) men[at(i)]++;
  for (let k = 0; k < men.length; k++) if (men[k] && !crowd[k]) { // who stands next to whom, square by square
    let sum = 0; seen.length = 0; todo.push(k); crowd[k] = 1; while (todo.length) { const o = todo.pop(), x = o % gx, y = (o / gx) | 0; seen.push(o); sum += men[o]; for (let j = Math.max(0, y - 1); j <= Math.min(gy - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(gx - 1, x + 1); i++) { const v = j * gx + i; if (men[v] && !crowd[v]) { crowd[v] = 1; todo.push(v); } } }
    for (const o of seen) crowd[o] = sum;
  }
  const r = (l.length > 160 ? 1.1 : l.length > 60 ? 1.3 : 1.6) * m, rim = new Path2D(), beads = new Path2D(), thick = 1.12; let any = false;
  for (let i = 0; i < l.length; i += 2) {
    if (crowd[at(i)] < 5) continue; const u = l[i] / q + 2, v = l[i + 1] / q + 2; for (let j = Math.max(0, Math.ceil(v - e)); j <= Math.min(ny - 1, v + e); j++) for (let k = Math.max(0, Math.ceil(u - e)); k <= Math.min(nx - 1, u + e); k++) { const z = 1 - ((k - u) * (k - u) + (j - v) * (j - v)) / (e * e); if (z > 0) f[j * nx + k] += z * z; }
  }
  const old = MM.mass[side], F = old && old.length === n && MM.massG === g ? old : (MM.mass[side] = f.slice()); for (let i = 0; i < n; i++) F[i] += (Math.min(2.6, f[i]) - F[i]) * 0.42;
  for (let x = 0; x < nx; x++) F[x] = F[n - 1 - x] = 0; for (let y = 0; y < n; y += nx) F[y] = F[y + nx - 1] = 0; // (the rim of the field lies outside the picture)
  for (let i = 0; i < l.length; i += 2) { const x = l[i], y = l[i + 1], k = Math.max(0, Math.min(ny - 1, Math.round(y / q + 2))) * nx + Math.max(0, Math.min(nx - 1, Math.round(x / q + 2))); if (F[k] > thick * 0.94) continue; any = true; beads.moveTo(x + r, y); beads.arc(x, y, r, 0, Math.PI * 2); rim.moveTo(x + r + 0.9 * m, y); rim.arc(x, y, r + 0.9 * m, 0, Math.PI * 2); } // (who stands in no crowd)
  const body = mmLoops(F, nx, ny, thick, q, -2 * q, -2 * q); c.lineJoin = c.lineCap = 'round';
  c.save(); c.translate(1.1 * m, 1.8 * m); c.fillStyle = 'rgba(20,12,5,.40)'; c.fill(body); if (any) c.fill(rim); c.restore();
  c.strokeStyle = c.fillStyle = MM_DARK[side]; c.lineWidth = 2.6 * m; c.stroke(body); c.fillStyle = MM_BODY[side]; c.fill(body);
  const s = sheet.getContext('2d'); s.globalCompositeOperation = 'source-over'; s.clearRect(0, 0, W, H); s.lineWidth = 1.7 * m; s.lineJoin = 'round'; s.save(); s.translate(0.5 * m, 1.1 * m); s.strokeStyle = MM_LITE[side]; s.stroke(body); s.restore(); s.save(); s.translate(-0.5 * m, -1.1 * m); s.strokeStyle = MM_DARK[side]; s.globalAlpha = 0.5; s.stroke(body); s.restore();
  s.globalAlpha = 0.34; s.drawImage(mmHatch(side, W, H, m), 0, 0); s.globalAlpha = 1; s.globalCompositeOperation = 'destination-in'; s.fill(body); // (light and shade along its inner edge, and the fine hatching of an engraved map: mine leans one way, his the other)
  c.globalAlpha = 0.62; c.drawImage(sheet, 0, 0); c.globalAlpha = 1;
  if (any) { c.fillStyle = MM_DARK[side]; c.fill(rim); c.fillStyle = `rgb(${MM_SIDE[side]})`; c.fill(beads); }
}

// The patch of ground the camera shows: the four corners of a thin gold frame (the corners of the screen picked onto the ground; a corner
// above the horizon, with the camera tipped low, is taken a little lower down the screen).
function mmCamera(c) {
  if (!V3) return;
  const pk = (sx, sy) => { for (let f = 0; f <= 0.6; f += 0.1) { const p = View3D.pick(sx, sy + CH * f * (sy ? -1 : 1), 0); if (p) return p; } return null; };
  const q = [pk(0, 0), pk(CW, 0), pk(CW, CH), pk(0, CH)];
  if (q.some(p => !p)) return;
  const cl = (v, m) => Math.max(-m * 0.3, Math.min(m * 1.3, v)), p = q.map(o => [mmX(cl(o.x, S.W)), mmY(cl(o.y, S.H))]), m = MM.dpr * MM.z;
  c.save(); c.beginPath(); c.rect(0, 0, mmCv.width, mmCv.height); c.clip(); c.lineJoin = 'miter'; c.lineCap = 'square';
  c.beginPath(); p.forEach((o, i) => i ? c.lineTo(o[0], o[1]) : c.moveTo(o[0], o[1])); c.closePath(); c.fillStyle = 'rgba(255,240,200,.07)'; c.fill(); c.lineWidth = 0.7 * m; c.strokeStyle = 'rgba(255,232,178,.34)'; c.stroke();
  c.beginPath(); for (let i = 0; i < 4; i++) { const [x, y] = p[i], leg = j => { const a = p[j][0] - x, b = p[j][1] - y, f = Math.min(0.32, 10 * m / (Math.hypot(a, b) || 1)); return [x + a * f, y + b * f]; }, s = leg((i + 3) % 4), e = leg((i + 1) % 4); c.moveTo(s[0], s[1]); c.lineTo(x, y); c.lineTo(e[0], e[1]); }
  c.lineWidth = 2.7 * m; c.strokeStyle = 'rgba(20,12,5,.78)'; c.stroke(); c.lineWidth = 1.25 * m; c.strokeStyle = '#ffdf98'; c.stroke(); c.restore();
}

function mmDraw(now) {
  if (MM.g !== g || !MM.ground || MM.ground.height !== mmCv.height || MM.ground.width !== Math.max(1, Math.round(MM.mw * MM.dpr)) || (MM.ver !== (g.map ? g.map.ver : 0) && now - MM.paintAt > 1500)) { MM.paintAt = now; mmGround(); }
  if (now - MM.fogAt > 150 || now < MM.fogAt) { MM.fogAt = now; mmFog(); }
  const c = mmCtx, W = mmCv.width, H = mmCv.height, d = MM.dpr, m = d * MM.z, TAU = Math.PI * 2, kx = MM.mw * d / S.W, ky = MM.h * d / S.H; // m: the marks grow a little with the map
  c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.clearRect(0, 0, W, H);
  if (!MM.pic || MM.pic.width !== W || MM.pic.height !== H) mmPic();
  // who is to be seen: men on the ground, aircraft and commanders, each at his place on the map
  const drawn = MM.drawn = { units: [], blds: [], ghosts: [], names: [] }, men = [[], []], air = [[], []], big = [];
  for (const u of g.units) { if (!u.alive || !seeable(u)) continue; drawn.units.push(u.id); const s = u.side ? 1 : 0; if (u.def.commander) big.push(u); else (u.def.fly ? air : men)[s].push(mmX(u.x), mmY(u.y)); }
  if (!MM.front || MM.front.g !== g || MM.front.W !== W || now - MM.frontAt > 330 || now < MM.frontAt) { MM.frontAt = now; mmFront(now, men.map((l, s) => l.concat(air[s]))); }
  c.drawImage(MM.pic, 0, 0); c.drawImage(MM.front.cv, 0, 0); c.drawImage(MM.fog, 0, 0); c.drawImage(MM.rim, 0, 0);
  // buildings: roofs close together, a town; gun towers round, walls in stone; an enemy building out of sight is a faint outline where my side last saw it
  const memo = g.seen && g.seen[ME], later = [], town = [], eaves = new Path2D(), roof = (o, ghost) => {
    const def = o.def || {}, cat = def.cat; if (cat === 'mine') return; if (o.hq) { later.push([o, ghost]); return; }
    const x = mmX(o.x), y = mmY(o.y), h = S.footHalf(def), hw = h[0] * kx, hh = h[1] * ky, s = o.side ? 1 : 0, p = MM_ROOF[s];
    if (cat === 'defense' && !def.sea && !def.line) { const r = Math.max(2.2 * m, Math.min(hw, hh) * 0.86); c.globalAlpha = ghost ? 0.5 : o.cons != null ? 0.55 : 1; c.fillStyle = MM_INK; c.beginPath(); c.arc(x, y, r + 0.7 * d, 0, TAU); c.fill(); if (!ghost) { c.fillStyle = p[1]; c.beginPath(); c.arc(x, y, r - 0.2 * d, 0, TAU); c.fill(); c.fillStyle = p[2]; c.beginPath(); c.arc(x - 0.3 * d, y - 0.4 * d, r * 0.55, 0, TAU); c.fill(); } c.globalAlpha = 1; return; }
    const X = Math.round(x - hw), Y = Math.round(y - hh), w = Math.max(2 * d, Math.round(x + hw) - X - d), t = Math.max(2 * d, Math.round(y + hh) - Y - d);
    if (ghost) { c.globalAlpha = 0.62; c.fillStyle = p[1]; c.fillRect(X, Y, w, t); c.fillStyle = 'rgba(24,14,8,.72)'; c.fillRect(X + d, Y + d, w - 2 * d, t - 2 * d); c.globalAlpha = 1; return; }
    eaves.rect(X - d, Y - d, w + 2 * d, t + 2 * d); town.push([o, cat === 'wall' || def.line, X, Y, w, t, p]);
  }, tiles = ([o, wall, X, Y, w, t, p]) => {
    if (o.cons != null) { c.fillStyle = p[1]; c.globalAlpha = 0.6; c.fillRect(X, Y, w, t); c.globalAlpha = 1; return; }
    if (wall) { c.fillStyle = '#b5a47e'; c.fillRect(X, Y, w, t); c.fillStyle = p[1]; c.fillRect(X + Math.ceil(w / 2), Y, Math.floor(w / 2), t); return; }
    if ((o.id || 0) % 3) { const q = Math.ceil(t / 2); c.fillStyle = p[0]; c.fillRect(X, Y, w, q); c.fillStyle = p[1]; c.fillRect(X, Y + q, w, t - q); c.fillStyle = p[2]; c.fillRect(X, Y, w, Math.max(1, Math.round(0.8 * d))); } else { const q = Math.ceil(w / 2); c.fillStyle = p[0]; c.fillRect(X, Y, q, t); c.fillStyle = p[1]; c.fillRect(X + q, Y, w - q, t); c.fillStyle = p[2]; c.fillRect(X, Y, Math.max(1, Math.round(0.8 * d)), t); }
  };
  const live = new Map();
  for (const b of g.buildings) { if (!b.alive) continue; live.set(b.id, b); if (seeable(b)) { roof(b, false); drawn.blds.push(b.id); } }
  if (g.fog && memo) for (const [id, o] of memo) { const b = live.get(id); if (!b || !S.visible(g, ME, b)) { roof(o, true); drawn.ghosts.push(id); } }
  c.fillStyle = MM_EAVES; c.fill(eaves); for (const o of town) tiles(o);
  // the fights glow under the men
  const beat = CALM ? 0.5 : 0.5 + 0.5 * Math.sin(now / 210); for (const [i, f] of MM.front.fights.entries()) { const r = (11 + 3 * beat) * m, q = c.createRadialGradient(f.x, f.y, 0, f.x, f.y, r); q.addColorStop(0, 'rgba(255,176,70,.62)'); q.addColorStop(0.45, 'rgba(255,120,40,.26)'); q.addColorStop(1, 'rgba(255,90,20,0)'); c.fillStyle = q; c.fillRect(f.x - r, f.y - r, 2 * r, 2 * r); f.i = i; }
  // the troops, the enemy's under mine: the dearest part of the picture, so each side has its sheet and one of the two is drawn anew a picture, in turn
  MM.edge = mmCanvas(W, H, MM.edge); MM.turn = 1 - MM.turn; const fresh = MM.massG !== g || !MM.army[0] || MM.army[0].width !== W || MM.army[0].height !== H;
  for (const s of [1 - ME, ME]) { if (fresh || s === MM.turn) { const q = (MM.army[s] = mmCanvas(W, H, MM.army[s])).getContext('2d'); q.clearRect(0, 0, W, H); mmTroops(q, men[s], s, m, MM.edge); } c.drawImage(MM.army[s], 0, 0); } MM.massG = g;
  // aircraft: small wings over their shadow, flying the way their side goes (those that fly close together are one pair of wings)
  for (const s of [0, 1]) if (air[s].length) { const seen = new Set(), big = air[s].length > 24 ? 2.1 : air[s].length > 12 ? 1.5 : 1, l = air[s].filter((v, i, a) => { const k = i - i % 2, id = Math.round(a[k] / (9 * big * m)) * 1000 + Math.round(a[k + 1] / (8 * big * m)); if (i % 2) return seen.last; seen.last = !seen.has(id); seen.add(id); return seen.last; }), o = s === ME ? 1 : -1, wing = (dx, dy, k) => { c.beginPath(); for (let i = 0; i < l.length; i += 2) { const x = l[i] + dx, y = l[i + 1] + dy; c.moveTo(x + 2.7 * k * o, y); c.lineTo(x - 2 * k * o, y - 2.6 * k); c.lineTo(x - 0.8 * k * o, y); c.lineTo(x - 2 * k * o, y + 2.6 * k); c.closePath(); } }; c.lineJoin = 'round'; wing(1.6 * m, 2.6 * m, m); c.fillStyle = 'rgba(22,13,5,.40)'; c.fill(); wing(0, 0, m); c.strokeStyle = MM_DARK[s]; c.lineWidth = 1.8 * m; c.stroke(); c.fillStyle = MM_WING[s]; c.fill(); }
  // the castles, over the men in their yards
  for (const [o, ghost] of later) { if (ghost) c.globalAlpha = 0.72; mmCastle(c, mmX(o.x), mmY(o.y) + 2 * m, 5.6 * m, MM_SIDE[o.side] || MM_SIDE[1], false, o.side === ME ? 1 : -1); c.globalAlpha = 1; }
  // an enemy base whose HQ my side has not found: a dim castle with a question mark in the middle of its yard
  for (const y of MM.yards) { const b = g.buildings.find(o => o.hq && (o.pl != null ? o.pl : o.side) === y.pl); if (!b || !b.alive || drawn.blds.includes(b.id) || drawn.ghosts.includes(b.id)) continue; c.globalAlpha = 0.72; mmCastle(c, (MM.mx + y.x * MM.mw) * d, y.y * H + 2 * m, 5.6 * m, [150, 66, 52], true); c.globalAlpha = 1; }
  // sparks where they fight, pennants over the strongest bodies, and a commander: a round shield in a gold ring
  for (const f of MM.front.fights) { const r = (3.4 + 2.6 * (CALM ? 0.5 : 0.5 + 0.5 * Math.sin(now / 130 + f.i * 2.1))) * m; for (const [k, col] of [[1.35, 'rgba(255,120,30,.85)'], [1, '#fff6d8']]) { c.fillStyle = col; c.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + 0.35, q = (i % 2 ? 0.24 : i % 4 ? 0.72 : 1) * r * k; c.lineTo(f.x + Math.cos(a) * q, f.y + Math.sin(a) * q); } c.closePath(); c.fill(); } }
  for (const s of [1 - ME, ME]) { const l = MM.front.flags[s], F = MM.mass[s], q = 2.4 * m, nx = Math.ceil(W / q) + 5; for (let i = l.length - 1; i >= 0; i--) { const f = l[i]; f.x += (f.tx - f.x) * 0.12; f.y += (f.ty - f.y) * 0.12; const on = f.hit && F && F[Math.round(f.y / q + 2) * nx + Math.round(f.x / q + 2)] > 0.8; f.a += ((on ? 1 : 0) - f.a) * 0.16; if (!f.hit && f.a < 0.04) { l.splice(i, 1); continue; } c.globalAlpha = Math.min(1, f.a); mmFlag(c, f.x, f.y, Math.min(1.4, 0.76 + 0.16 * Math.log2(f.n / 4)) * m, MM_SIDE[s], s === ME ? 1 : -1, 4.5); c.globalAlpha = 1; } }
  for (const u of big) { const x = mmX(u.x), y = mmY(u.y), r = 3 * m, s = u.side ? 1 : 0; for (const [k, col] of [[2.1, MM_INK], [1.4, '#ffd97e'], [0, `rgb(${MM_SIDE[s]})`]]) { c.fillStyle = col; c.beginPath(); c.arc(x, y, r + k * m, 0, TAU); c.fill(); } c.fillStyle = MM_LITE[s]; c.beginPath(); c.arc(x - 0.8 * m, y - 0.9 * m, 1.2 * m, 0, TAU); c.fill(); }
  if (mmIsle()) for (const P of g.players) mmName(c, P, m);
  mmCamera(c);
  // pings: three rings run out from the spot, then a small diamond stays a while
  for (let i = MM.pings.length - 1; i >= 0; i--) {
    const p = MM.pings[i], age = (now - p.t0) / 1000;
    if (age > p.ttl) { MM.pings.splice(i, 1); continue; }
    if (p.follow && p.follow.alive && seeable(p.follow)) { p.x = p.follow.x; p.y = p.follow.y; }
    const x = mmX(p.x), y = mmY(p.y); c.strokeStyle = p.col;
    for (let j = 0; j < 3; j++) { const f = (age - j * 0.6) / 1.3; if (f < 0 || f > 1) continue; c.globalAlpha = 1 - f; c.lineWidth = 1.8 * d; c.beginPath(); c.arc(x, y, (3 + f * 17) * d, 0, TAU); c.stroke(); }
    const s = 4 * d; c.globalAlpha = Math.max(0, Math.min(1, (p.ttl - age) / 3)); c.fillStyle = p.col; c.strokeStyle = 'rgba(0,0,0,.8)'; c.lineWidth = d;
    c.beginPath(); c.moveTo(x, y - s); c.lineTo(x + s, y); c.lineTo(x, y + s); c.lineTo(x - s, y); c.closePath(); c.fill(); c.stroke();
    c.globalAlpha = 1;
  }
  if (MM.cap && now > MM.capT) { MM.cap = null; mmCap.classList.remove('show'); }
}
// for tools/browser-tests/minimap.js: is it up, its size, what the last picture drew, the pings; draw() draws one now
const mmProbe = () => ({ shown: mmOn && !mmBox.hidden, w: MM.w, h: MM.h, mx: MM.mx, mw: MM.mw, drawn: MM.drawn, pings: MM.pings.map(p => ({ x: p.x, y: p.y, kind: p.kind, text: p.text })), cap: MM.cap ? MM.cap.text : null, draw: () => { if (g && mmOn && !mmBox.hidden && MM.w) mmDraw(performance.now()); } });
function mmLoop(now) {
  requestAnimationFrame(mmLoop);
  if (!mmOn || mmBox.hidden || document.hidden || !g || now - MM.drawAt < 80) return; // about 12 pictures a second
  MM.drawAt = now; mmDraw(now);
}
requestAnimationFrame(mmLoop);

// Ping a spot: rings on the minimap, a caption on it for a few seconds and the frame flashes. kind: strike, champion, info
// (its colour); follow: a unit the ping moves with while my side sees it.
function mmPing(p) {
  if (!g || g.mode !== 'match' || p.x == null || p.y == null) return;
  const now = performance.now(), q = { x: p.x, y: p.y, kind: p.kind || 'info', col: MM_KIND[p.kind] || MM_KIND.info, text: p.text || '', follow: p.follow || null, t0: now, ttl: p.ttl || 12 };
  MM.pings.push(q); if (MM.pings.length > 12) MM.pings.shift();
  if (q.text) { MM.cap = q; MM.capT = now + 6000; mmCap.textContent = q.text; mmCap.className = 'mm-cap show k-' + q.kind; }
  mmBox.classList.remove('ping'); void mmBox.offsetWidth; mmBox.classList.add('ping');
  MM.drawAt = 0;
}
// Pinged news, checked four times a second: each rule lists what my side sees now that is worth a ping, with a key; a key is
// pinged once per match. (The scouted strike buildings are pinged from strikeWatch, beside their alert.)
const MM_RULES = [
  // an enemy commander from the HQ: the champion (one huge fighter) or the warlord (an aura), once my side sees it
  () => g.units.filter(u => u.alive && u.side !== ME && u.def.commander && seeable(u)).map(u => ({ key: 'cmd:' + u.id, x: u.x, y: u.y, kind: 'champion', follow: u,
    text: `Enemy ${u.def.commander === 'champion' ? 'champion' : 'commander'} sighted · ${u.def.name}` })),
];
function mmWatch() {
  if (g) mmLayout();
  if (!g || g.mode !== 'match' || g.winner || g.result || !started || !$('screen').hidden) return;
  if (MM.toldG !== g) { MM.toldG = g; MM.told = new Set(); MM.pings.length = 0; MM.cap = null; mmCap.classList.remove('show'); }
  for (const rule of MM_RULES) for (const p of rule()) { if (MM.told.has(p.key)) continue; MM.told.add(p.key); mmPing(p); }
}
setInterval(mmWatch, 250);
window.addEventListener('resize', () => { if (g) mmLayout(); });

// a click or drag on the minimap moves the camera there (it keeps its height and turn); a click on the caption looks at the ping
function mmLook(x, y) {
  if (!V3) return;
  const c = View3D.camera();
  View3D.camera({ dist: c.dist, tx: Math.max(0, Math.min(S.W, x)) - S.W / 2, tz: Math.max(0, Math.min(S.H, y)) - S.MID, home: false, ry: c.ry, pitch: c.pitch });
}
function mmAt(e) {
  const r = mmCv.getBoundingClientRect(), fx = (e.clientX - r.left - MM.mx) / MM.mw, fy = (e.clientY - r.top) / r.height; // (past the map's ends: mmLook stops at the end)
  return { x: (ME ? 1 - fx : fx) * S.W, y: (ME ? 1 - fy : fy) * S.H };
}
mmCv.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  e.preventDefault(); MM.drag = true; try { mmCv.setPointerCapture(e.pointerId); } catch (er) { /* fine */ }
  const p = mmAt(e); mmLook(p.x, p.y); MM.drawAt = 0;
});
mmCv.addEventListener('pointermove', e => { if (!MM.drag) return; const p = mmAt(e); mmLook(p.x, p.y); });
const mmUp = () => { MM.drag = false; };
mmCv.addEventListener('pointerup', mmUp); mmCv.addEventListener('pointercancel', mmUp);
mmCv.addEventListener('contextmenu', e => e.preventDefault());
mmCap.addEventListener('click', () => { const p = MM.cap; if (p) mmLook(p.x, p.y); });
function mmFlip() {
  mmOn = !mmOn; try { localStorage.setItem('lf.minimap', mmOn ? '1' : '0'); } catch (er) { /* storage blocked */ }
  mmLayout(); toast(mmOn ? 'Minimap on' : 'Minimap off · N brings it back');
}
mmBox.insertAdjacentHTML('beforeend', '<button class="mm-back" title="Show the minimap again">Minimap <span class="kbd">N</span></button>'); // what is left of a hidden one
mmBox.lastElementChild.addEventListener('click', mmFlip);
document.addEventListener('keydown', e => {
  if (keyOf(e) !== 'n' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || (e.target.closest && e.target.closest('input,select,textarea'))) return;
  if (!g || g.mode !== 'match' || !$('screen').hidden) return;
  mmFlip();
});

// ---------- strike orders: mark where a strike building's strikes land (GEP) ----------
// Aiming zooms out to the whole map; the reticle, at the weapon's fixed radius (GEP), follows the pointer anywhere on the field
// (GEP: strikes may hit anywhere) and the wheel zooms as usual. A click marks the spot for every selected strike building, the
// mark flashes, and the view goes back to where it was.
const AIM_COL = { bombers: '#ffb347', icbm: '#ff6a3d', orbital: '#8fd8ff' }, AIM_NAME = { bombers: 'Bomber run', icbm: 'ICBM', orbital: 'Orbital lances' };
AIM_COL.plasma = '#b694ff'; AIM_NAME.plasma = 'Plasma salvo'; // the Vesper plasma cannon (GEP 2026-12-18)
const kindOf = b => b.def.strike ? b.def.strike.kind : 'bombers';
let aim = null, aimFlash = null, aimBack = 0, aimHome = null; // aimHome: the view to go back to once a mark is set
// every strike order (mark or auto) goes through here: one order to the battle (solo at once; online on every browser alike)
function orderAim(bs, o, done) { if (bs.length) act('aim', [bs.map(b => b.id), o], done); }
function aimTargets() { return aim ? (aim.group || [aim.b]).filter(b => b.alive) : []; }
function orderTargets() { return aim ? aimTargets() : picked().filter(b => b.def.cat === 'strike'); }
function clampAim(p) { const z = S.aimZone(g); return { x: Math.max(z.x0, Math.min(z.x1, p.x)), y: Math.max(z.y0, Math.min(z.y1, p.y)) }; }
function startAim(b, group) {
  if (!b || !b.alive || b.def.cat !== 'strike') return;
  const home = aimBack && aimHome; // aimed again before the view went back: go back to where the player was, not the map view
  clearTimeout(aimBack); aimBack = 0; setPlace(null);
  aim = { b, group: group && group.length > 1 ? group : null, x: null, y: null, cam: home || (V3 ? View3D.camera() : Object.assign({}, view)) };
  // the whole map in view: a strike can be aimed anywhere on it
  const a = S.aimOf(b);
  if (V3) View3D.fit();
  else { view = { z: FIT, x: 0, y: 0 }; clampView(); }
  if (a.x != null) { aim.x = a.x; aim.y = a.y; } // the reticle starts on the current mark
  $('stage').classList.add('aiming');
  if (menu) renderMenu(); hint();
}
function endAim(restore) {
  if (!aim) return;
  const cam = aim.cam; aim = null;
  $('stage').classList.remove('aiming');
  if (restore) { if (V3) View3D.camera(cam); else { view = cam; clampView(); } }
  hint(); if (menu) renderMenu();
}
function commitAim(p) { sendAim(aimTargets(), clampAim(p)); }
function sendAim(bs, o) {
  const cam = aim.cam;
  orderAim(bs, o);
  aimFlash = { ids: bs.map(b => b.id), t: performance.now() };
  aim = null; $('stage').classList.remove('aiming'); hint(); if (menu) renderMenu();
  aimHome = cam; aimBack = setTimeout(() => { aimBack = 0; if (V3) View3D.camera(cam); else { view = cam; clampView(); } }, 750); // let the mark lock in on screen, then go back
}
function aimHover(e) {
  const q = toWorld(e), p = V3 ? View3D.pick(q.sx, q.sy) : { x: q.x, y: q.y };
  if (p) { const c = clampAim(p); aim.x = c.x; aim.y = c.y; }
}
// Strike paths (GEP 2026-12-17): with several strike buildings being aimed, a click-drag draws a path across the map and their
// marks spread out evenly along it, one per building, from where the drag began to where it ended, like a snake. The building
// that launches next takes the start of the path, so the strikes walk along it. A plain click still marks one spot for all.
const PATH_STEP = 6, PATH_MIN = 30; // map units between recorded points; a drag shorter than PATH_MIN counts as a click
function pathPoint(q, last) { // q: toWorld() of the pointer
  const w = V3 ? View3D.pick(q.sx, q.sy) : { x: q.x, y: q.y }, P = aim && aim.path;
  if (!w || !P || P.length >= 2000) return;
  const c = clampAim(w), z = P[P.length - 1];
  if (!z || last || Math.hypot(c.x - z.x, c.y - z.y) >= PATH_STEP) P.push(c);
}
const pathLen = P => P.reduce((L, q, i) => i ? L + Math.hypot(q.x - P[i - 1].x, q.y - P[i - 1].y) : 0, 0);
// n spots evenly spaced along the path, both ends included
function spreadAlong(P, n) {
  const L = pathLen(P), out = []; let i = 1, at = 0; // P[i - 1] lies at distance `at` along the path
  for (let k = 0; k < n; k++) {
    const want = L * k / (n - 1);
    while (i < P.length - 1 && at + Math.hypot(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y) < want) { at += Math.hypot(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y); i++; }
    const a = P[i - 1], b = P[i], d = Math.hypot(b.x - a.x, b.y - a.y), f = d ? Math.max(0, Math.min(1, (want - at) / d)) : 0;
    out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
  }
  return out;
}
function launchIn(b) { // seconds to this building's next launch (strike or bomber); Infinity while it is still being built
  const P = g.players[MEP];
  if (b.cons != null) return Infinity;
  if (b.def.strike) return (S.strikeCycle(b) - b.timer) / Math.max(0.05, P.ratio);
  return b.def.unit ? (1 - b.prog) * (b.def.cat === 'strike' ? S.raidCycle(b) : S.UNITS[b.def.unit].cycle) / Math.max(0.05, P.rate) : Infinity;
}
// the path being drawn as marks: { bs: buildings in launch order, at: their spots, gap: distance between neighbours }, or null
function pathPlan() {
  const P = aim && aim.path, bs = aimTargets().filter(b => b.def.cat === 'strike');
  if (!P || P.length < 2 || bs.length < 2) return null;
  const L = pathLen(P); if (L < PATH_MIN) return null;
  const order = bs.map((b, i) => ({ b, i, t: launchIn(b) })).sort((p, q) => (p.t - q.t) || (p.i - q.i)).map(o => o.b);
  return { bs: order, at: spreadAlong(P, order.length), gap: L / (order.length - 1) };
}
function commitPath() {
  const plan = pathPlan(); if (!plan) return false;
  sendAim(plan.bs, { pts: plan.at.map(c => [Math.round(c.x), Math.round(c.y)]) });
  return true;
}
// the snake: the path the pointer took, the planned rings along it and their launch order (2D overlay; sc maps a map point to the canvas)
function drawPath(sc) {
  const P = aim && aim.path; if (!P || P.length < 2) return;
  const plan = pathPlan(), col = AIM_COL[kindOf(aim.b)], pts = P.map(q => sc(q.x, q.y));
  ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const line = () => { ctx.beginPath(); let on = false; for (const q of pts) { if (q.behind) { on = false; continue; } on ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); on = true; } ctx.stroke(); };
  ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 7; line();
  ctx.strokeStyle = col; ctx.globalAlpha = 0.35; ctx.lineWidth = 11; line();
  ctx.globalAlpha = 1; ctx.lineWidth = 3; ctx.setLineDash([12, 9]); ctx.lineDashOffset = -performance.now() / 30; line(); ctx.setLineDash([]); // marching toward the head
  const h = pts[pts.length - 1];
  if (!h.behind) { ctx.fillStyle = col; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(h.x, h.y, 5, 0, 7); ctx.fill(); ctx.stroke(); }
  if (plan) {
    ctx.font = '700 12px "Share Tech Mono",monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    plan.at.forEach((c, i) => {
      const q = sc(c.x, c.y); if (q.behind) return;
      ctx.fillStyle = 'rgba(0,0,0,.75)'; ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(q.x, q.y, 9, 0, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = col; ctx.fillText(String(i + 1), q.x, q.y + 0.5);
    });
    ctx.textBaseline = 'alphabetic';
  }
  ctx.restore();
}
const pathMarks = () => { const plan = pathPlan(); return plan ? plan.at.map((c, i) => ({ x: c.x, y: c.y, r: S.aimOf(plan.bs[i]).r, col: AIM_COL[kindOf(plan.bs[i])], reticle: true })) : []; };
function nextLaunch(bs) {
  const P = g.players[MEP]; let t = Infinity, building = false;
  for (const b of bs) {
    if (b.cons != null) { building = true; continue; }
    if (b.def.strike) t = Math.min(t, (S.strikeCycle(b) - b.timer) / Math.max(0.05, P.ratio));
    else if (b.def.unit) t = Math.min(t, (1 - b.prog) * (b.def.cat === 'strike' ? S.raidCycle(b) : S.UNITS[b.def.unit].cycle) / Math.max(0.05, P.rate));
  }
  return t < Infinity ? Math.max(0, Math.ceil(t)) + 's' : building ? 'when built' : '—';
}
function orderBlock(bs) {
  const b = bs[0], a = S.aimOf(b), kind = kindOf(b), marked = bs.some(x => S.aimOf(x).x != null), on = !!aim;
  return `<div class="mc">Strike order${bs.length > 1 ? ` · all ${bs.length}` : ''}</div>
    <div class="order"><span class="tag${marked ? ' mk' : ''}">${marked ? 'Marked spot' : 'Auto target'}</span><span class="mute">${marked ? (kind === 'bombers' ? 'Bombers carpet-bomb your mark.' : 'Every strike lands on your mark.') : kind === 'bombers' ? 'Bombers pick the enemy buildings they can hurt most.' : 'Strikes hit the most valuable enemy target in sight.'}</span></div>
    <div class="row2"><button class="mi${on ? ' on' : ''}" data-aim><span class="n">${on ? 'Cancel aiming' : marked ? 'Move the mark' : 'Aim the strike'}</span><small>${on ? 'Esc or right-click also cancels' : bs.length > 1 ? 'Click a spot, or drag a path to spread them' : 'Pick any spot on the map'}</small></button>${marked && !on ? '<button class="mi" data-aimauto><span class="n">Auto target</span><small>Clear the mark</small></button>' : ''}</div>
    <p class="mute">Strike radius <b class="mono">${Math.round(a.r)}</b> · next ${kind === 'bombers' ? 'raid' : 'launch'} in <b class="mono" id="stkNext"></b></p>`;
}
// The marks and the rings of your strikes on their way stay off the map (GEP 2026-12-24: "too intrusive") until one of your strike
// buildings is selected (its panel is open) or being aimed; then all of them show.
const strikeSel = () => !!aim || picked().some(b => b.def.cat === 'strike' && mine(b));
// markers for the view: every marked spot of your strike buildings, brighter for the ones selected, flashing when just set
function aimMarks() {
  const out = [], seen = new Set(), now = performance.now(), all = strikeSel();
  for (const b of g.buildings) {
    if (!b.alive || !mine(b) || !b.def || b.def.cat !== 'strike' || !b.aim || b.aim.x == null) continue;
    if (g.strikes.some(k => k.src === b.id)) continue; // its strike is on the way: the strike's own ring shows where
    const a = S.aimOf(b), key = `${a.x},${a.y},${Math.round(a.r)}`;
    const fl = aimFlash && aimFlash.ids.includes(b.id) ? Math.max(0, 1 - (now - aimFlash.t) / 700) : 0;
    if ((!all && !fl) || seen.has(key)) continue; seen.add(key);
    out.push({ x: a.x, y: a.y, r: a.r, col: AIM_COL[kindOf(b)], flash: fl, hot: sel === b || picked().includes(b) });
  }
  return out;
}
function aiming() {
  if (!aim || !aimTargets().length || pathPlan()) return null;
  const a = S.aimOf(aim.b);
  return { x: aim.x, y: aim.y, r: a.r, col: AIM_COL[kindOf(aim.b)] };
}
function drawAims2d() {
  const A = aiming();
  const list = aimMarks().concat(pathMarks()); if (A && A.x != null) list.push(Object.assign({ reticle: true }, A));
  for (const m of list) {
    ctx.save(); ctx.strokeStyle = m.col; ctx.globalAlpha = m.reticle ? 0.95 : m.hot ? 0.8 : 0.45;
    ctx.lineWidth = m.reticle ? 2.5 : 1.6; ctx.beginPath(); ctx.arc(m.x, m.y + OY, m.r * (1 + 0.25 * (m.flash || 0)), 0, 7); ctx.stroke();
    ctx.setLineDash([5, 6]); ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(m.x, m.y + OY, m.r / 2, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(m.x + dx * 4, m.y + OY + dy * 4); ctx.lineTo(m.x + dx * 14, m.y + OY + dy * 14); } ctx.stroke();
    ctx.restore();
  }
  if (A && A.x != null) aimLabel(aim.b, S.aimOf(aim.b), A.x, A.y + OY - A.r - 8);
  drawPath((x, y) => ({ x, y: y + OY }));
  const plan = pathPlan(); if (plan) { const h = plan.at[plan.at.length - 1], a = S.aimOf(aim.b); aimLabel(aim.b, a, h.x, h.y + OY - a.r - 8, plan.gap); }
}

// ---------- loop ----------
// Graphics button (top bar and title screen): Auto, then each level from High down (next/stage.js LEVELS). Auto names the level it
// settled on, so a player can tell a friend what their computer manages.
const GFX_NAME = ['Lowest', 'Lower', 'Low', 'Medium', 'High'], GFX_PICK = [null, 4, 3, 2, 1, 0];
function gfxLabel() {
  if (!V3) return;
  const st = View3D.gfx(), t = st.auto ? `Gfx: Auto · ${GFX_NAME[st.level]}` : `Gfx: ${GFX_NAME[st.level]}`;
  document.querySelectorAll('[data-gfx]').forEach(b => { const w = b.closest('#screen') ? t.replace('Gfx', 'Graphics') : t; if (b.textContent !== w) b.textContent = w; if (!b.closest('#topbtns')) return; b.dataset.l = st.level; const q = `Graphics: ${GFX_NAME[st.level]}${st.auto ? ', chosen by Auto' : ''}. Click for the next setting (Auto, High down to Lowest). High adds ambient occlusion and glow, the lower levels cut resolution, shadows and far scenery`; if (b.title !== q) b.title = q; }); // (room for the words on the title screen; the top bar's button shows a screen with as many bars as the level, ui/theme.css)
}
// Shake button (title screen): whether explosions and the hardest hits shake the camera (GEP 2026-12-26 asked for "No extra screen shake" and
// for a little of it by how hard a hit is: what there is can be turned off)
let shaky = true; try { shaky = localStorage.getItem('lf.shake') !== '0'; } catch (e) { /* storage blocked: on */ }
function shakeLabel() { document.querySelectorAll('[data-shake]').forEach(b => { const w = CALM ? 'Shake: Off (your system)' : shaky ? 'Shake: On' : 'Shake: Off'; b.textContent = b.closest('#screen') ? w.replace('Shake', 'Camera shake') : w; }); }
// A full-screen cover (title screen, online lobby, sandbox list) all but hides the battle behind it: that battle is
// then drawn at the lowest graphics level a few times a second, which leaves a slow computer free for the menus (GEP
// 2026-12-17: a friend's computer lagged before even joining the lobby).
const COVERS = ['screen', 'online', 'codex'], COVER_EVERY = 0.2; // (the perk market leaves the battle in view)
let covered = false, coverDt = 0, coverFx = 0, lastRaw = 0, held = { dt: 0, fx: 0, raw: 0 }; // lastRaw: the real time of the last picture (Auto graphics watches it); held: time gone by since then
let pressing = false;
document.addEventListener('pointerdown', e => { if (e.target.closest('button')) pressing = true; }, true);
document.addEventListener('pointerup', () => setTimeout(() => { pressing = false; }, 60), true);
document.addEventListener('pointercancel', () => { pressing = false; }, true);
let uiT = 0;
const SIM_MS = 16; // battle steps a frame may take before the rest wait (see simFrame)
// The battle, the picture and the panels each run on their own, and the next frame is asked for whatever happens: a fault in one
// of them used to end the loop, so the whole game stood still for good (GEP 2026-12-22: "stable enough with lots of units"). A
// fault is still thrown for the console (and the tests), once for each kind, outside the loop.
const FAULTS = new Map(); // what went wrong -> how often
function guard(what, f, a, b) {
  try { return f(a, b); } catch (e) {
    const k = what + ': ' + (e && e.message || e), n = (FAULTS.get(k) || 0) + 1; FAULTS.set(k, n);
    if (n === 1) { console.warn('Lanefront: a fault in the ' + what + ', going on'); setTimeout(() => { throw e; }); }
  }
}
function frame(ts) {
  try {
    const raw = Math.max(0, Math.min(1, (ts - last) / 1000 || 0)), dt = Math.min(0.1, raw); last = ts;
    const simDt = guard('battle', simFrame, dt, raw) || 0;
    guard('effects', eventFrame, simDt);
    // (online, a computer that is behind leaves pictures out until it is level again: net.js skipDraw)
    held.dt += dt; held.fx += simDt; held.raw += raw;
    if (!NET() || !Net.skipDraw()) { const h = held; held = { dt: 0, fx: 0, raw: 0 }; lastDt = Math.min(0.25, h.dt); lastFx = h.fx; lastRaw = h.raw; cursorRace(); guard('picture', drawFrame, lastDt, lastFx); }
    uiT -= raw; // real time: the countdowns keep up when frames are slow
    if (uiT <= 0) { uiT = 0.25; guard('panels', panelFrame); }
    if (!covered) JU('frame', dt, { g, mep: MEP, place, ghost }); // (after the panels: it rolls the Material number they wrote)
  } finally { requestAnimationFrame(frame); } // (last: three.js clears its counters in a callback of its own, which has to stay ahead of this one)
}
function simFrame(dt, raw) { // -> seconds of battle played
  let simDt = 0;
  if (NET()) { const t0 = g.t; Net.frame(dt, raw); simDt = isPaused() ? 0 : g.winner || g.result ? dt : Math.max(0, Math.min(0.25, g.t - t0)); } // online: the host's ticks drive the battle
  else if (!paused && !g.winner && !g.result) {
    g.speed = speed;
    acc += dt * speed;
    // big armies (up to 400 a side since 2026-12-25): steps that do not fit in SIM_MS of this frame wait for the next one, and no
    // more than two steps are kept waiting, so a slow machine (or 4x speed) plays a little slower instead of freezing frames
    const t0 = performance.now();
    while (acc >= 1 / 30) {
      S.step(g, 1 / 30); acc -= 1 / 30; simDt += 1 / 30;
      if (acc >= 1 / 30 && performance.now() - t0 > SIM_MS) { acc = Math.min(acc, 2 / 30); break; }
    }
  } else if (!paused) simDt = dt; // let smoke settle after the battle ends
  return simDt;
}
function eventFrame(simDt) {
  const E = g.events.slice(); g.events.length = 0; // (emptied first: one that throws is not met again)
  for (const e of E) if (e.k === 'renew' && sel && sel.kind !== 'building' && sel.id === e.id) sel = g.units.find(u => u.id === e.nid) || null; // (an aircraft that went out again as a newer one stays selected)
  for (const e of E) { if (e.k === 'alert') showAlert(e); else if (e.k === 'pause') pauseNews(e); else V3 ? View3D.onEvent(e, evSeen) : FX.onEvent(e, evSeen); }
  if (!V3) FX.update(simDt);
}
function drawFrame(dt, simDt) {
  covered = !!V3 && COVERS.some(id => { const el = $(id); return el && !el.hidden; });
  if (!covered) { coverDt = coverFx = 0; draw(); }
  else { coverDt += dt; coverFx += simDt; if (coverDt >= COVER_EVERY) { lastDt = Math.min(0.25, coverDt); lastFx = coverFx; coverDt = coverFx = 0; draw(); } }
}
function panelFrame() {
  if (!pressing) { hud(); if (menu) renderMenu(); } // never swap buttons out from under a press
  if (sel && !sel.alive) { sel = null; }
  if (aim && (!aimTargets().length || g.winner || g.result)) endAim(true);
  renderInfo();
  if ((g.winner || g.result) && !lastOver) {
    lastOver = true; menu = null; setPlace(null); $('over').hidden = false;
    const stat = (k, n, time) => `<div><b data-n="${n}"${time ? ' data-time' : ''}>${time ? `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}` : n.toLocaleString('en-US')}</b><span>${k}</span></div>`;
    if (g.winner) {
      const ws = g.winner === 'draw' ? -1 : g.winner === 'player' ? 0 : 1, team = g.players.length > 2, won = ws === ME;
      const lost = side => S.teamOf(g, side).reduce((a, Q) => a + Q.lost, 0); // (the island map: both bases of a side)
      $('overT').textContent = ws < 0 ? 'Draw' : won ? 'Victory' : 'Defeat';
      $('overP').textContent = ws < 0 ? 'Both sides stand.' : won ? `The enemy ${team ? 'bases have' : 'HQ has'} fallen.` : `Your ${team ? 'bases have' : 'HQ has'} fallen.`;
      $('overS').innerHTML = stat('Match time', Math.floor(g.t), true) + stat('Enemy units destroyed', lost(FOE())) + stat(team ? 'Your team\'s losses' : 'Units lost', lost(ME));
      $('overB').textContent = NET() ? (Net.isHost() ? 'Back to the lobby' : 'Room') : 'New match'; $('overM').textContent = NET() ? 'Leave' : 'Main menu';
      JU('over', { won, draw: ws < 0, quick: covered });
    }
    else { const left = g.units.filter(u => u.alive); $('overT').textContent = g.result === 'draw' ? 'Draw' : (g.result === 'blue' ? 'Blue wins' : 'Red wins'); $('overP').textContent = `${left.length} ${left.length === 1 ? 'unit' : 'units'} left standing after ${g.t.toFixed(0)}s.`; $('overS').innerHTML = ''; $('overB').textContent = 'Run again'; JU('over', { quick: true }); }
  }
}
window.LF = { game: () => g, setGame: v => { g = v; }, view3d: V3, newMatch, runScenario, setPlace, placeAt, ghost: () => ghost, grid: () => gridCells(), reach: () => reachRings(), openScreen, openBuilding, startAim, endAim, aim: () => aim, // debug/test hook
  me: () => ME, seat: () => MYSEAT, act, startGame, endOnline, remap, toast, // online (net.js)
  icons: { ICON, iconKey, roleOf }, // build bar icons and tooltip roles (tooltips.js)
  bar: { slotsOf, barTabs, barFit, BAR }, // fixed build bar slots (bar-slots.js)
  openTitle: () => { $('screen').hidden = false; $('resumeB').hidden = !started; }, closeTitle: () => { $('screen').hidden = true; } };
LF.needs = () => { const r = cv.getBoundingClientRect(), f = r.width / CW; return NEED.at.map(m => ({ id: m.id, x: r.left + m.x * f, y: r.top + m.y * f, r: m.r * f })); }; // the "!" drawn last, with where they stand (needs.js)
LF.bars = { actOf, holdOf, barH, starsOf, starR, starH }; // the checks of the bars and stars over buildings (activity-bars.js, stars.js)
LF.faults = FAULTS; // what the frame loop caught (soak.js)
LF.topBar = { draw: hud, now: () => ({ rows: TOP.rows, h: [...TOP.h], top: topBottom() }) }; // the top bar's check (top-bar.js)
LF.minimap = mmProbe; // the minimap's check
LF.strikeMarks = () => aimMarks(); // the strike marks on the map now (strike-marks.js)
LF.ageUps = () => ({ scan: auScan(), sent: AU.sent.size, over: AU.over }); // the Age upgrades menu's check
LF.built = () => ({ cat: BL.cat, scan: blScan(), open: blOpenOnes().map(b => b.id), hot: (blHot() || []).map(b => b.id) }); // the list of my buildings (built-list.js)
LF.keyOf = keyOf; // which letter a key is: the sound's M key (next/audio.js)
// A battle runs behind the title screen; New match starts a fresh one.
newMatch(true); started = false; showHud(false); $('screen').hidden = false; $('resumeB').hidden = true;
if (V3 && View3D.gpu().soft && $('gfxNote')) { $('gfxNote').hidden = false; $('gfxNote').textContent = "This browser is drawing the game without your graphics card, so it will run slowly. Turn on graphics acceleration in the browser's settings (Chrome and Edge: Settings > System > Use graphics acceleration when available), restart the browser and open the game again."; }
gfxLabel(); shakeLabel(); mvLabel();
for (const id of MV_IDS) { const l = $(id).classList; l.add('mv'); l.toggle('mv-roll', MV_SCROLL.includes(id)); }
if (window.ResizeObserver) { const o = new ResizeObserver(q => { for (const x of q) if (x.target.id === 'topbar') { for (const id of MV_IDS) mvPlace(id); } else mvPlace(x.target.id); }); for (const id of ['topbar', ...MV_IDS]) o.observe($(id)); } // a moved panel that opens or grows stays inside the window
requestAnimationFrame(frame);
}
