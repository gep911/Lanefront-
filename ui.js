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
  // map: 'island' for a 2v2 on the island map (you and an AI ally against two AIs), else the lane
  // test: a test room, in the Age last picked there; { age, wall, mat, seed, races } starts one that carries those over (trStart)
  // races (GEP 2026-12-18): yours and the AI's from the title screen; on the island your AI ally plays your race
  const mine = raceSel('race', 'human'), foe = raceSel('airace', 'random');
  const tr = test && backdrop !== true ? Object.assign({ wall: true, age: testAge }, test) : null;
  matchSeed = tr && tr.seed || (Math.random() * 1e9) | 0;
  g = S.createGame({ mode: 'match', difficulty: $('diff').value, seed: matchSeed, map: backdrop === true ? 'coast' : map || mapSel(),
    races: backdrop === true ? ['random', 'random'] : tr && tr.races || [mine, foe, mine, foe], test: tr || undefined });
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
  const land = !two ? (MAP_NOTE[m && m.theme] || '') : m.kind === 'island' ? 'Each player\'s corner is the land of their race.' : 'Each side fights from its own race\'s land. ' + [...new Set(L)].map(r => LAND_NOTE[r]).join(' ');
  const note = m ? (m.kind === 'island' ? ISLE_NOTE + ' ' : m.kind === 'coast' ? COAST_NOTE + ' ' : '') + land : '';
  banner(m ? m.name : `Age 1 · ${eraOf(1, P)}`, 'Perks are for sale at your HQ · P', note, 7000);
}
function raceSel(id, def) { const e = $(id); return e && e.value || def; }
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
function hpBar(o, x, y, w) {
  if (o.hp >= o.maxHp) return;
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
  ctx.fillStyle = '#fff'; ctx.font = '600 9px Inter,sans-serif'; ctx.textAlign = 'center';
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
  for (const t of g.texts) { if (t.own != null && t.own !== ME) continue; ctx.globalAlpha = Math.min(1, t.life / t.max * 1.5); ctx.font = `700 ${t.size}px Inter,sans-serif`; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.strokeText(t.str, t.x, t.y + OY); ctx.fillStyle = t.color; ctx.fillText(t.str, t.x, t.y + OY); }
  ctx.globalAlpha = 1;
  ctx.setTransform(bs, 0, 0, bs, 0, 0);
  if (g.fog && g.reveal[ME].all > 0) { ctx.fillStyle = '#9cd2ff'; ctx.font = '15px "Share Tech Mono",monospace'; ctx.textAlign = 'center'; ctx.fillText(`SATELLITE VISION ${Math.ceil(g.reveal[ME].all)}s`, CW / 2, 92); }
}

// ---------- guarded rings: missile defense, the Aegis veil (GEP 2026-12-18) and counter-artillery (GEP 2026-12-24) ----------
// Each guards a ring around it (S.coverR): a battery or a counter-artillery building about a third of a base, a veil nearly all
// of one. The view shows the rings while they matter: the battery or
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
function objH(o) { return S.altOf(o) * 1.4 + (!o.fly && o.kind === 'unit' && View3D.groundAt ? View3D.groundAt(o.x, o.y) : 0); } // units on hills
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
  if (o.kind !== 'building') { const g = objH(o); return g + (topH(o) - g) * View3D.barLift(o) + 4; }
  const t = View3D.top ? View3D.top(o) : null, h = topH(o) + 4;
  return t != null ? Math.min(h, t + 7) : h;
}
// A building's level as stars (GEP 2026-12-24: the row of up to ten gold squares was too intrusive): one to three bronze stars, then
// one to three silver, one to three gold, and a single diamond at level 10. They sit centred over the health bar and are never wider
// than it. A finished building of level 1 keeps its one bronze star to itself until its bar shows (hurt or selected), so a new base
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
const starSpan = lv => { const { n, tier } = starsOf(lv); return `<span class="lvs t${tier}">${(tier === 3 ? '◆' : '★').repeat(n)}</span>`; }; // the same in a panel's text
function drawStars(lv, x, y, r, px) { // centred on x, standing on y; px: canvas pixels to one unit here
  const c = starPic(lv, Math.max(2, Math.round(r * px * 2) / 2)), w = c.width / px, h = c.height / px;
  ctx.drawImage(c, Math.round((x - w / 2) * px) / px, Math.round((y - h) * px) / px, w, h);
}
const starR = k => 1.9 + 2.1 * k; // (k: how near the view is, 0.55 to 1.3)
let marked = new Set(); // the buildings of a group selection, this frame
const barShows = o => o.hp < o.maxHp || o === sel || marked.has(o) || (o.kind === 'building' && o.level > 1); // its health bar, and with it its stars
const starH = (o, k) => !o.hq && barShows(o) ? 2 * starR(k) + 3 : 0; // how far a building's stars reach over its bar, for what is written above them
function draw3d() {
  if (View3D.covers) View3D.covers(coverRings()); // the rings missile defense, the Aegis veil and counter-artillery guard, while they matter
  const reach = reachRings(); // how far the defense being placed, or selected, fires
  fitCanvas();
  const bs = cv.width / CW;
  View3D.render(g, { me: ME, mp: MEP, dt: lastDt, fxDt: isPaused() ? 0 : lastFx || (g.winner || g.result ? lastDt : 0), sel, group: several() ? picked() : null, menu, land: g.mode === 'match' ? buildLine() : null, reach, place: place ? { key: place, feet: ghostFeet(), grid: gridCells(), ats: ghostAts() } : null, seeable, reduceMotion: CALM, still: !shaky, paused: isPaused(), frameMs: covered ? 0 : lastRaw * 1000, backdrop: covered,
    aims: aimMarks().concat(pathMarks()), aiming: aiming(), ownStrikes: strikeSel() });
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); ctx.setTransform(bs, 0, 0, bs, 0, 0);
  const zl = View3D.zoomLevel(), k = Math.max(0.55, Math.min(1.3, zl / 3));
  const bar = (o, wd) => {
    const q = o.kind !== 'building' && View3D.drawn ? View3D.drawn(o) : o, p = View3D.toScreen(q.x, q.y, barH(o)); if (p.behind) return; // (units glide between sim steps)
    const f = Math.max(0, o.hp / o.maxHp), W2 = wd * k;
    ctx.fillStyle = 'rgba(0,0,0,.65)'; ctx.fillRect(p.x - W2 / 2 - 1, p.y - 1, W2 + 2, 5);
    ctx.fillStyle = o.side !== ME ? (f > 0.5 ? '#f07a5a' : '#f05a3a') : (f > 0.5 ? '#6fd35a' : f > 0.25 ? '#f2c23a' : '#f05a3a'); ctx.fillRect(p.x - W2 / 2, p.y, W2 * f, 3);
    if (o.kind === 'unit' && o.shMax) { ctx.fillStyle = 'rgba(0,0,0,.65)'; ctx.fillRect(p.x - W2 / 2 - 1, p.y + 4, W2 + 2, 4); ctx.fillStyle = ACT_COL.veil; ctx.fillRect(p.x - W2 / 2, p.y + 4, W2 * Math.max(0, Math.min(1, o.sh / o.shMax)), 3); } // the veil he carries
    if (o.kind === 'building' && !o.hq) drawStars(o.level || 1, p.x, p.y - 1.5, starR(k) * (JU('starAt', o) || 1), bs);
  };
  if (!covered) reachLabels(reach, k);
  const grp = several() ? picked() : []; marked = new Set(grp.length > 1 ? grp : []);
  for (const o of g.buildings) if (o.alive && seeable(o) && o.cons == null && barShows(o)) bar(o, o.hq ? 70 : 36);
  for (const o of marked) selMark(o, k);
  // construction progress: an amber bar with the percentage over each building that is still going up
  ctx.font = `700 ${Math.round(9 * k + 1)}px Inter,sans-serif`; ctx.textAlign = 'center';
  for (const o of g.buildings) if (o.alive && o.cons != null && seeable(o)) {
    const p = View3D.toScreen(o.x, o.y, 30); if (p.behind) continue;
    const W2 = 46 * k;
    ctx.fillStyle = 'rgba(0,0,0,.7)'; ctx.fillRect(p.x - W2 / 2 - 1.5, p.y - 1.5, W2 + 3, 7);
    ctx.fillStyle = '#ffc94a'; ctx.fillRect(p.x - W2 / 2, p.y, W2 * o.cons, 4);
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.75)'; const t = Math.floor(o.cons * 100) + '%'; ctx.strokeText(t, p.x, p.y - 4); ctx.fillStyle = '#ffe9a8'; ctx.fillText(t, p.x, p.y - 4);
  }
  actBars(k); // what each of your buildings works towards, under its health bar (GEP 2026-12-21)
  for (const o of g.units) if (o.alive && seeable(o) && (o.hp < o.maxHp || o.sh < o.shMax || o === sel)) bar(o, o.def.size ? 44 : o.cls === 'arm' || o.cls === 'veh' ? 26 : 16);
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
  for (const t of g.texts) { if (t.own != null && t.own !== ME) continue; const p = View3D.toScreen(t.x, t.y + 14, 30 * View3D.barLift()); ctx.globalAlpha = Math.min(1, t.life / t.max * 1.5); ctx.font = `700 ${t.size + 1}px Inter,sans-serif`; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.strokeText(t.str, p.x, p.y - (1 - t.life / t.max) * 14); ctx.fillStyle = t.color; ctx.fillText(t.str, p.x, p.y - (1 - t.life / t.max) * 14); }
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
function actBars(k) {
  ctx.font = `800 ${Math.round(7 * k + 3)}px Inter,sans-serif`; ctx.textAlign = 'center';
  for (const o of g.buildings) {
    if (!o.alive || o.cons != null || !seeable(o)) continue;
    const own = o.side === ME, a = own ? actOf(o) : null;
    if (!a && !o.up) continue;
    const p = View3D.toScreen(o.x, o.y, barH(o)); if (p.behind) continue;
    const W2 = (o.hq ? 70 : 36) * k;
    if (a) { // under the health bar's place (the bar shows when hurt, levelled or selected)
      const y = p.y + 6, f = Math.max(0, Math.min(1, a.f));
      ctx.fillStyle = 'rgba(0,0,0,.62)'; ctx.fillRect(p.x - W2 / 2 - 1, y - 1, W2 + 2, 5);
      ctx.fillStyle = a.c; ctx.fillRect(p.x - W2 / 2, y, W2 * f, 3);
      if (!a.hold && f > 0.02) { ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.fillRect(p.x - W2 / 2 + W2 * f - 1, y, 1, 3); } // a bright tip: it moves
    }
    if (o.up) { // a level or an Age refit under way, above the level's stars: everyone who can see the building sees the work, as with construction
      const u = o.up, f = Math.max(0, Math.min(1, u.p)), y = p.y - 7 - starH(o, k), age = u.k === 'age', W3 = 40 * k;
      ctx.fillStyle = 'rgba(0,0,0,.7)'; ctx.fillRect(p.x - W3 / 2 - 1.5, y - 1.5, W3 + 3, 6);
      ctx.fillStyle = age ? '#ffb04a' : '#ffd35c'; ctx.fillRect(p.x - W3 / 2, y, W3 * f, 3);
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
// Several buildings selected: each one's health bar gets a gold frame and a gold chevron above it, drawn over the 3D view. Marks on
// the ground (the ring, or brackets round the tile) hide behind tall buildings or land on the one in front; every building's top
// shows, so it is plain which buildings a group sell would take.
function selMark(o, k) {
  if (!seeable(o)) return;
  const p = View3D.toScreen(o.x, o.y, barH(o)); if (p.behind) return;
  const W2 = 36 * k, c = 4 + 3 * k, y = p.y - 4 - starH(o, k); // above its level's stars
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  for (const [col, w] of [['rgba(0,0,0,.7)', 4], ['#ffd35c', 1.8]]) {
    ctx.strokeStyle = col; ctx.lineWidth = w;
    ctx.strokeRect(p.x - W2 / 2 - 2.5, p.y - 2.5, W2 + 5, 8);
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
  ctx.font = `700 ${Math.max(12, Math.round(10 * k + 2))}px Inter,sans-serif`; ctx.textAlign = 'center'; ctx.lineJoin = 'round';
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
function hudSide(side, enemy) {
  const P = g.players[side], hq = g.buildings.find(b => b.hq && (b.pl != null ? b.pl : b.side) === side); // (side: my player, or the enemy side)
  if (g.mode !== 'match') return side ? `<span class="k">Red</span><b class="mono" style="color:var(--foe)">${g.units.filter(u => u.alive && u.side === 1).length} units</b>`
    : `<span class="agechip">Sandbox</span><div class="stat"><span class="k">Blue</span><b>${g.units.filter(u => u.alive && u.side === 0).length} <small>units</small></b></div>${scenario ? `<div class="stat"><span class="k">Scenario</span><b style="color:var(--text)">${esc(scenario.n)}</b></div>` : ''}`;
  if (enemy) { // one entry per enemy base (two on the island map)
    const hqs = g.players.length > 2 ? S.teamOf(g, side).map(Q => g.buildings.find(b => b.hq && b.pl === Q.id)) : [hq], two = hqs.length > 1;
    return hqs.map((hq, i) => {
      if (two && (!hq || !hq.alive)) return `<span class="k">Enemy ${i ? 'south' : 'north'}</span><span class="k" style="color:var(--dim)">base fallen</span>`;
      const known = hq && (S.visible(g, ME, hq) || g.seen[ME].has(hq.id));
      const m = hq && g.seen[ME].get(hq.id);
      const f = hq && S.visible(g, ME, hq) ? hq.hp / hq.maxHp : m ? m.hp / m.maxHp : null;
      return `<span class="k">${two ? 'Enemy ' + (i ? 'south' : 'north') : 'Enemy'}</span>${known ? `<b class="mono" style="color:${COL[side]}">AGE ${m ? m.age : hq.age}</b>` : '<span class="k" style="color:var(--dim)">base not scouted</span>'}${f != null ? `<span class="bar" title="Enemy HQ, last seen"><i style="width:${pct(f, 1)}%;background:linear-gradient(90deg,${DARK[side]},${COL[side]})"></i></span>` : ''}`;
    }).join(two ? '<span class="sep"></span>' : '');
  }
  const pow = P.age <= 2 ? 'Manpower' : 'Energy';
  const res = P.research ? `<div class="stat"><span class="k">Researching</span><b>Age ${P.age + 1} <small>${Math.ceil(P.research)}s</small></b></div>` : '';
  const RN = S.RACES && S.RACES[P.race];
  return `<span class="agechip" title="${esc((RN ? RN.name + ': ' : '') + S.AGES[P.age])}">Age ${P.age} · ${esc(eraOf(P.age, P))}</span>
    <div class="stat mat"><span class="k">Material</span><b class="num">${Math.floor(myMat())}<small>+${+P.income.toFixed(1)}/s</small></b></div>
    <div class="stat pow" title="Used / available. Your HQ and the ${pow} buildings in the Economy tab give it; every other building except walls uses some. Over the limit, units train slower, strikes and spies come later and shields recharge slower."><span class="k">${pow}</span><b class="num ${P.ratio < 1 ? 'warn' : ''}">${P.demand}/${+P.supply.toFixed(1)}${P.ratio < 1 ? `<small style="color:#ff8a6a">${Math.round(P.ratio * 100)}% speed</small>` : ''}</b></div>
    ${res}
    <div class="stat" title="Your HQ"><span class="k">HQ ${hq && hq.alive ? Math.ceil(hq.hp / hq.maxHp * 100) : 0}%</span><span class="bar"><i style="width:${hq && hq.alive ? pct(hq.hp, hq.maxHp) : 0}%;background:linear-gradient(90deg,${DARK[ME]},${COL[ME]})"></i></span></div>${allyStat()}
    ${P.perks.length ? `<div class="perkchips">${P.perks.map(k => `<span class="perkchip" title="${esc(S.PERKS[k].text)}">${esc(S.PERKS[k].name)}</span>`).join('')}</div>` : ''}`;
}
// the island map: my ally's base (its own Age and HQ)
function allyStat() {
  if (g.players.length < 3) return '';
  return S.teamOf(g, ME).filter(Q => Q.id !== MEP).map(Q => {
    const hq = g.buildings.find(b => b.hq && b.pl === Q.id), c = g.cmdrs && g.cmdrs.find(x => x.pl === Q.id && x.k === 0), up = hq && hq.alive;
    return `<div class="stat" title="Your ally's base"><span class="k">Ally${c && !c.ai ? ' ' + esc(c.name) : ''}</span><b class="num">${up ? 'Age ' + Q.age : '<small>base fallen</small>'}</b>${up ? `<span class="bar"><i style="width:${pct(hq.hp, hq.maxHp)}%;background:linear-gradient(90deg,${DARK[ME]},${COL[ME]})"></i></span>` : ''}</div>`;
  }).join('');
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
  return `<div class="mkhead"><div><div class="eyebrow">HQ · Age ${P.age} · ${esc(eraOf(P.age, P))}</div><h2>${title}</h2></div><button class="x" data-mclose aria-label="Close">✕</button></div>
    <div class="hqwins" role="tablist">${HQ_WINS.map(([w, n, k]) => `<button class="hqw${w === hqWin ? ' cur' : ''}" data-hqwin="${w}" role="tab" aria-selected="${w === hqWin}">${n}<span class="kbd">${k}</span></button>`).join('')}</div>`;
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
  if (!S.perkSlots(g, MEP)) return { st: 'full', price, label: `All ${S.PERKS_PER_AGE * P.age} bought` };
  const mm = myMat();
  if (mm < price) return { st: 'poor', price, label: `Need ${nfmt(price - mm)} more` };
  return { st: 'ok', price, label: 'Buy' };
}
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
    const R = S.RACES && S.RACES[P.race], cheap = R && R.perkK && R.perkK < 1 ? ` ${esc(R.name)} pays ${Math.round((1 - R.perkK) * 100)}% less (Adaptable).` : '';
    const owned = P.perks.length ? `<div class="mkown"><span class="k">Your perks</span>${P.perks.map(k => `<span class="perkchip" title="${esc(S.PERKS[k].text)}">${esc(S.PERKS[k].name)}</span>`).join('')}</div>` : '';
    el.innerHTML = `<div class="slate mk" role="dialog" aria-label="Perk market">${hqHead(P, 'Perk market')}
      <p>Each Age opens ${S.PERKS_PER_AGE} more perks to buy; each one lasts the whole match. A slot you leave open is kept for later Ages. Prices rise with each Age.${cheap}</p>
      <div class="mkslots"><span class="pips">${pips}</span><b>${left ? `${left} of ${all} left by Age ${P.age}` : `All ${all} perks of Age ${P.age} bought`}</b>${left || P.age >= S.MAX_AGE ? '' : '<span>· two more come with the next Age</span>'}<span class="mkmat">Material <b class="num" id="mkMat"></b></span></div>
      <div class="mktabs" role="tablist">${S.PERK_TAGS.map(([t, n], i) => `<button class="mkt" data-mktab="${t}" role="tab" title="${esc(n)} · key ${i + 1}">${esc(n)}<span class="n"></span></button>`).join('')}</div>
      <div class="pg mkg">${S.PERK_KEYS.map(k => `<button class="card mkc" data-buyperk="${k}"><b>${esc(S.PERKS[k].name)}</b><small>${esc(mkText(k, P))}</small><span class="mkp"><span class="c"></span><i></i></span></button>`).join('')}</div>
      ${owned}<small class="mute">P opens and closes the market · 1-5 pick a tab · H the unit shop · C hero upgrades · the battle keeps running.</small></div>`;
    mkShowTab(mkTab);
  }
  setTxt($('mkMat'), nfmt(myMat()));
  const ready = {};
  el.querySelectorAll('[data-buyperk]').forEach(b => {
    const k = b.dataset.buyperk, x = mkState(k, P), c = b.querySelector('.c'), l = b.querySelector('i'), pv = x.st === 'own' ? '' : mkPrice(k, x.price, P);
    if (b.dataset.st !== x.st) { b.dataset.st = x.st; b.disabled = x.st !== 'ok'; b.className = 'card mkc ' + x.st; }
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
function shopCard(kind, key, P) {
  const U = key && S.UNITS[key], what = kind === 'aa' ? 'Anti-air' : 'Recruit';
  if (!U) return `<div class="card ucard off"><div class="uh"><b>${what}</b><span class="tag">From Age 2</span></div><small>Ground anti-air guns come with Age 2, with the first aircraft. They keep behind your front line and shoot only at aircraft.</small></div>`;
  return `<div class="card ucard" data-shopcard="${kind}"><div class="uh"><b>${esc(U.name)}</b><span class="tag">${what}</span></div>
    <small>Marches out at once. ${esc(U.blurb || '')}</small><small class="ust">${esc(unitLine(U))}</small>
    <div class="ubuy">${SHOP_N.map(n => `<button class="mi" data-shop="${kind}" data-n="${n}"><span class="n">${n} ×</span><span class="c"></span></button>`).join('')}</div></div>`;
}
function heroCard(kind, key, P) {
  const U = S.UNITS[key], h = S.heroOf(g, MEP, kind), tr = S.heroTraining(g, MEP, kind), TU = tr ? S.UNITS[tr.key] : h ? h.def : U;
  const nUp = S.HERO_UP_KEYS.filter(k => S.HERO_UPS[k].hero === kind).reduce((a, k) => a + S.heroRanks(P, k), 0);
  let foot;
  if (h) foot = `<div class="ubar hp"><i data-uhp="${kind}"></i></div><div class="ust"><span class="tag on">In the field</span> <span class="uv" data-uhpv="${kind}"></span></div>`;
  else if (tr) foot = `<div class="ubar tr"><i data-utr="${kind}"></i></div><div class="urow"><span class="ust"><span class="tag mk">Training</span> <span class="uv" data-utrv="${kind}"></span></span><button class="mi ux" data-hcancel="${kind}"><span class="n">Call off <span class="c">+${nfmt(tr.cost)}</span></span></button></div>`;
  else foot = `<button class="mi" data-train="${key}"><span class="n">Train · ${S.heroTime(key)} s <span class="c"></span></span><small></small></button>`;
  return `<div class="card ucard hero" data-herocard="${kind}"><div class="uh"><b>${heroSym(kind)} ${esc(TU.name)}</b><span class="tag">${S.HERO_NAME[kind]}</span></div>
    <small>${esc(TU.blurb || '')}</small><small class="ust">${TU.age !== P.age ? `Age ${TU.age} · ` : ''}${esc(unitLine(TU))}</small>${foot}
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
      <p>Recruits and anti-air guns march out at once, at a price above a spawner's (spawners make theirs for free). A commander or a champion trains at the HQ first; you can have one of each in the field.</p>
      <div class="mkslots"><b>Units <span class="mono" id="usCap"></span></b><span class="mkmat">Material <b class="num" id="mkMat"></b></span></div>
      <div class="pg ushop">${shopCard('inf', inf, P)}${shopCard('aa', aa, P)}${heroCard('aura', off.aura, P)}${heroCard('champion', off.champion, P)}</div>
      <small class="mute">H opens and closes the unit shop · P the perk market · C hero upgrades · the battle keeps running.</small></div>`;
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
      return `<button class="card mkc huc" data-heroup="${k}" data-g="${d.hero} ${d.ranks ? 'r' : 't'}"><b>${esc(d.name)}</b>${pips}<small>${esc(d.text)}${d.ranks ? ` per rank` : ''}</small><span class="mkp"><span class="c"></span><i></i></span></button>`;
    };
    const grp = (kind, t) => `<div class="hugrp" data-hugrp="${kind} ${t}">${t === 'r' ? 'Ranks · one more opens each Age' : 'Talents · one each, from their Age'}</div>` + S.HERO_UP_KEYS.filter(k => S.HERO_UPS[k].hero === kind && !!S.HERO_UPS[k].ranks === (t === 'r')).map(card).join('');
    el.innerHTML = `<div class="slate mk hq" role="dialog" aria-label="Hero upgrades">${hqHead(P, 'Hero upgrades')}
      <p>Upgrades for your commander and your champion last the whole match: the one in the field gets them at once, and so does every later one, in every Age. Each rank costs the same whenever you buy it.</p>
      <div class="mkslots"><span class="mkmat">Material <b class="num" id="mkMat"></b></span></div>
      <div class="mktabs" role="tablist">${S.HERO_KINDS.map((kind, i) => `<button class="mkt" data-hutab="${kind}" role="tab" title="key ${i + 1}">${heroSym(kind)} ${S.HERO_NAME[kind]} · ${esc(name(kind))}<span class="n"></span></button>`).join('')}</div>
      ${S.HERO_KINDS.map(kind => `<div class="husum" data-husum="${kind}">${esc(huSummary(P, kind))}</div>`).join('')}
      <div class="pg mkg hug">${S.HERO_KINDS.map(kind => grp(kind, 'r') + grp(kind, 't')).join('')}</div>
      <small class="mute">U opens and closes this window · 1-2 pick a hero · H the unit shop · P the perk market · the battle keeps running.</small></div>`;
    huShowTab(huTab);
  }
  setTxt($('mkMat'), nfmt(myMat()));
  const ready = {};
  el.querySelectorAll('[data-heroup]').forEach(b => {
    const k = b.dataset.heroup, x = huState(k, P), pv = x.st === 'own' ? '' : nfmt(x.price);
    if (b.dataset.st !== x.st) { b.dataset.st = x.st; b.disabled = x.st !== 'ok'; b.className = 'card mkc huc ' + x.st; }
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
  TOP.rows = Math.max(TOP.rows, need); el.className = 'rows' + TOP.rows;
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
// Every building's icon shows what it makes or does, so a new player can almost guess it from the bar (GEP 2026-12-19): a bow
// for the building that trains archers, a tank lobbing a shell along a dashed arc for artillery, a plane dropping a bomb for
// bombers, a gun pointing at flak bursts for anti-air. 24 x 24 line drawings in the Age's colour (stroke = currentColor);
// FL parts are filled with a light wash of the same colour so silhouettes read at 30 px. iconKey(d) picks one from what the
// building's unit or weapons actually do, so the race buildings get the right one without a table of their own.
const FL = ' fill="currentColor" fill-opacity=".3"', SOLID = ' fill="currentColor" stroke="none"', ARC = ' stroke-dasharray="1.4 2.3"';
const UP = '<path d="M17.5 6.5L20 4l2.5 2.5M20 4v6"/>'; // "more of it": support buildings that raise a number
const BOOM = (x, y) => `<path d="M${x} ${y - 3.2}v1.8M${x - 2.6} ${y - 2}l1.2 1.1M${x + 2.6} ${y - 2}l-1.2 1.1M${x - 3} ${y + 0.6}h6"/>`; // a shell landing
const ICON = {
  // build bar tabs
  spawner: '<path d="M4 4l11 11M20 4L9 15M6 17l-2 3M18 17l2 3M7 14l3 3M17 14l-3 3"/>',
  special: '<path d="M12 3l2.2 6.3L20.5 12l-6.3 2.7L12 21l-2.2-6.3L3.5 12l6.3-2.7z"/>',
  defense: '<path d="M12 3l7 3v5c0 5-3 8.5-7 10-4-1.5-7-5-7-10V6z"/><path d="M12 7v10M8 11h8"/>',
  intel: '<path d="M2 12s4-6.5 10-6.5S22 12 22 12s-4 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  support: '<path d="M14.5 5.5l4 4-2 2-4-4zM12.5 7.5l4 4-9 9-4-4z"/><path d="M15 3l6 6"/>',
  econ: '<ellipse cx="12" cy="6.5" rx="7" ry="3"/><path d="M5 6.5v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5M5 11.5v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5"/>',
  wall: '<path d="M3 6h18v13H3zM3 10.3h18M3 14.6h18M9 6v4.3M15 10.3v4.3M9 14.6V19M15 6v4.3"/>',
  mine: '<circle cx="12" cy="14" r="5"' + FL + '/><path d="M12 3v4M4.5 7l2.5 2.5M19.5 7L17 9.5M2.5 14h3M18.5 14h3"/>',
  strike: '<path d="M13 4c3.5 0 7 3.5 7 7l-8.5 8.5-7-7z"/><path d="M8 13l-3.5 1-2 4.5 4.5-2 1-3.5M15 9h.01"/>',
  // foot soldiers, by their weapon
  sword: '<path d="M20.5 3.5l-.6 3.6-9.4 9.4-3-3 9.4-9.4z"' + FL + '/><path d="M5.2 12.2l6.6 6.6M8.2 15.8L4.4 19.6"/><circle cx="3.7" cy="20.3" r="1.1"/>',
  spear: '<path d="M21 3l-1.4 5.6-3 1.6-2-2 1.6-3z"' + FL + '/><path d="M15.3 8.7L3.5 20.5M12.2 9.8l2 2"/>',
  axe: '<g transform="rotate(22 12 12)"><path d="M9.5 2.5v19.5"/><path d="M9.5 4.5h2l1.6-1.6c2.7.6 5.4 2.9 6.4 5.6-1 2.7-3.7 5-6.4 5.6L11.5 12.5h-2z"' + FL + '/></g>',
  hammer: '<path d="M5 21l8-10.5"/><path d="M9.2 7.2l4.6-4.2 6.7 7.4-4.6 4.2z"' + FL + '/>',
  bow: '<path d="M4 8Q19.8 4.2 16 20M4 8l12 12"/><path d="M6.5 17.5L20.5 3.5"/><path d="M16 3.5h4.5V8z"' + SOLID + '/><path d="M4.2 16.6l2.4.6.6 2.4M6.2 14.6l2.4.6.6 2.4"/>',
  xbow: '<path d="M3 10.5C6 6.8 18 6.8 21 10.5"/><path d="M3 10.5l9 4 9-4"/><path d="M10.9 8.5h2.2v13h-2.2z"' + FL + '/><path d="M12 9V3.5M10.3 6.3L12 3l1.7 3.3"/>',
  javelin: '<path d="M21 3l-1.3 4.9-2.7 1.4-1.6-1.6 1.4-2.7z"' + FL + '/><path d="M16 8L7.5 16.5M2.5 14L7 9.5M7.5 21.5L12 17M2.5 19.5L5 17"/>',
  rifle: '<path d="M2.5 14.2L8 11.3h14.5v1.6h-11l-1.6 1.6-6 3.6z"' + FL + '/><path d="M10 14.5c-.2 1.8 1.3 2.6 2.6 1.4M19 11.3V9.8"/>',
  mg: '<path d="M4.5 10h9.5v4H4.5z"' + FL + '/><path d="M14 11.5h6M4.5 11L2 13v2.5h2.5M16.5 12.5l-2 7M16.5 12.5l2 7M7.5 14v3.5h4V14M21.5 8.5l1.5-.8M22 11.5h1.5M21.5 14.5l1.5.8"/>',
  grenade: '<circle cx="10.5" cy="14" r="6.5"' + FL + '/><path d="M13.8 8.3l1.8-1.8 2.2 2.2-1.8 1.8M16.7 7.6c.5-1.9 1.7-3 3.3-2.8M21 2.2v1.3M23 4.8h-1.3M22.5 2.7l-.9.9M7.5 12a3.2 3.2 0 0 1 2.6-2.4"/>',
  rocket: '<path d="M2.5 17.3l9.6-6 1.6 2.6-9.6 6z"' + FL + '/><path d="M7.5 17.8l1.4 2.7M14.8 10.5l4.4-2.8"/><path d="M19 6.4l3-1.1-1.3 3z"' + SOLID + '/><path d="M2.2 14.2l-1-1M3.2 12.8l-.4-1.3"/>',
  // guns and war machines
  cannon: '<path d="M5 11.4l16.5-1.6v2.4L5 14z"' + FL + '/><circle cx="8.5" cy="16" r="4.5"/><circle cx="8.5" cy="16" r="1"' + SOLID + '/><path d="M6.5 19.5l-4 2M3.5 12.7H2"/>',
  mortar: '<path d="M4.6 18.6l4.2-9.2 2.3 1.1-4.2 9.2z"' + FL + '/><path d="M2.5 20.5h7M9.8 14.2l2 6.3"/><path d="M10.3 7.6C12.2 1.6 18.6 1.8 20.5 13"' + ARC + '/>' + BOOM(20.5, 17.5),
  arty: '<rect x="1.5" y="16.5" width="13" height="4.3" rx="2.15"/><path d="M2.6 16.5l1.6-3h8l1.6 3z"' + FL + '/><path d="M5.5 13.5V11h4.5l1 2.5M9.4 11.3l4.4-4.6"/><path d="M14.6 5.9C16.6 1.7 21 2.4 21.6 12.5"' + ARC + '/>' + BOOM(20.8, 17) + '<path d="M4.5 18.6h.01M8 18.6h.01M11.5 18.6h.01"/>',
  tank: '<rect x="2" y="15" width="17.5" height="5" rx="2.5"/><path d="M3.5 15l1.6-2.7h11.6l1.6 2.7z"' + FL + '/><path d="M7.5 12.3V9.4h6l1.6 2.9M14.5 10.6H22.5M5.5 17.5h.01M9 17.5h.01M12.5 17.5h.01M16 17.5h.01"/>',
  walker: '<path d="M7.5 4h9l1 5.5h-11z"' + FL + '/><path d="M17.2 6h4.8M9 9.5l-2.5 5 2 6M15 9.5l2.5 5-2 6M5.5 20.5H10M14 20.5h4.5"/>',
  cav: '<path d="M6.5 21v-2.5c0-2.3 1.2-3.8 3-5l-3.3-.4c-1-.1-1.6-1.1-1.1-2l1.6-3.3c.6-1.1 1.7-1.9 3-2.2L10.3 3l2 2.3c3.8.4 6.7 3.6 6.7 7.7V21z"' + FL + '/><path d="M10.3 8.3h.01M12.6 5.4c1.4 2.4 1.4 5.2.3 8.1"/>',
  fighter: '<path d="M10.5 2.5c.9 0 1.4 1.3 1.4 3v3l7.1 4.6v1.9l-7.1-2.1v3.7l2.4 2v1.4l-3.8-.9-3.8.9v-1.4l2.4-2V13L2 15v-1.9l7.1-4.6v-3c0-1.7.5-3 1.4-3z"' + FL + '/><circle cx="19.5" cy="5" r="2.4"/><path d="M19.5 1.3v1.3M19.5 7.4v1.3M15.8 5h1.3M21.9 5h1.3"/>',
  bomber: '<path d="M2.5 3.5h1.7l2 2.2H17c1.9 0 3.6.6 4.5 1.3-.9.7-2.6 1.3-4.5 1.3H4.3z"' + FL + '/><path d="M8.5 8.3l-2.3 3.2h2.9l3.6-3.2"/><path d="M14.5 12.6c1.4-.3 2.5.6 2.9 2.2l.5 2.4c.3 1.6-.4 2.8-1.6 3s-2.4-.6-2.7-2.2l-.5-2.4c-.3-1.6.1-2.7 1.4-3z"' + FL + '/><path d="M14 12.6l-.6-1.8 3.1-.6.2 1.9M11.3 15.2l.4 2.2M19.7 13.4l.4 2.2"/>',
  heli: '<path d="M2.5 4.5h18M11.5 4.5v3"/><path d="M6.2 10c0-1.4 1-2.5 2.4-2.5h6c3.5 0 5.9 2.1 5.9 4.6 0 1.6-1.2 2.9-3 2.9H9.2c-1.8 0-3-1.3-3-2.9z"' + FL + '/><path d="M6.4 10.7H2.2M2.2 8.2v5M8.5 19.5h11M10.5 15v4.5M16.5 15v4.5M15 7.8c1.8.4 3.3 1.5 3.9 3.2h-3.9z"/>',
  airship: '<path d="M3.5 9c0-3 3.8-5 8.7-5s9.3 2 9.3 5-4.4 5-9.3 5S3.5 12 3.5 9z"' + FL + '/><path d="M4 6.3L1.6 4.8v8.4L4 11.7M9.5 13.8v2.6h5.4v-2.6"/><path d="M12.2 18.2c.8 0 1.3.8 1.3 1.7s-.5 1.8-1.3 1.8-1.3-.9-1.3-1.8.5-1.7 1.3-1.7z"' + SOLID + '/>',
  aa: '<path d="M3 20.5l2.6-4.5h6.2l2.6 4.5z"' + FL + '/><path d="M7.3 16l5.6-9.5M10.1 16l5.6-9.5M18.8 1.8v5.4M16.1 4.2h5.4M17.6 6.9h2.4M21 9.6v3M19.5 11.1h3"/>',
  scout: '<circle cx="6.5" cy="15.5" r="4"' + FL + '/><circle cx="17.5" cy="15.5" r="4"' + FL + '/><path d="M3 14L5 6.5h4L10 13M21 14l-2-7.5h-4L14 13M10 10.5h4"/>',
  // specialists
  heal: '<path d="M9.5 3.5h5v6h6v5h-6v6h-5v-6h-6v-5h6z"' + FL + '/>',
  aura: '<path d="M5.5 21.5V2.5"/><path d="M5.5 3.5H19l-3.2 4.5L19 12.5H5.5"' + FL + '/>',
  mage: '<path d="M13.5 2L5 13.5h6L9.5 22 19 10h-6.5z"' + FL + '/>',
  thorn: '<path d="M4 21c2.5-5 7-6.5 8.5-10.5S15 4 20.5 3"/><path d="M7 16.5l-2.6-.7M10.2 13.2l2.4 1.2M12 9.7L9.6 8.8M14.6 6.3l.4-2.5"/><path d="M15.5 11.5c2.3-1.7 5-1.5 6 .2-2 1.6-4.4 1.4-6-.2z"' + FL + '/>',
  // defenses
  tower: '<path d="M6.5 21.5V9.5h8v12z"' + FL + '/><path d="M5.5 9.5V5.5h2.2v1.8h1.7V5.5h2.2v1.8h1.7V5.5h2.2v4M10.5 12.5v3.5M14.5 13.5l7-3M18.8 9.4l2.7 1.1-1.3 2.6"/>',
  bunker: '<path d="M2.5 19.5c0-5 4.3-8.5 9.5-8.5s9.5 3.5 9.5 8.5z"' + FL + '/><path d="M1.5 19.5h21M8 15h7M15 15l7.5-1.4"/>',
  turret: '<path d="M3.5 20.5l2-4h12l2 4z"' + FL + '/><path d="M6.5 16.5V13c0-1.6 1.4-3 3-3h4.5l2 6.5M15 11.8h7.5"/>',
  fort: '<path d="M4 20V8h3v2h3V8h4v2h3V8h3v12z"' + FL + '/><path d="M10 20v-4.5a2 2 0 0 1 4 0V20"/>',
  catapult: '<path d="M2.5 20.5h11M4.5 20.5l3-6.5 3 6.5M7.5 14L4.8 7"/><circle cx="4.3" cy="5.5" r="1.6"' + FL + '/><path d="M6.5 4.2C10 .4 18.2 1 20.5 12.5"' + ARC + '/>' + BOOM(20.5, 17.5),
  howitzer: '<path d="M2 20.5c1-3 3-4.5 5.5-4.5h3c2.5 0 4.5 1.5 5.5 4.5z"' + FL + '/><path d="M8.6 16.2l5.6-6"/><path d="M15 9.4C16.6 3.4 21 3.2 21.8 13"' + ARC + '/>' + BOOM(21, 17.5),
  abm: '<path d="M2.5 21a9.5 9.5 0 0 1 19 0"/><path d="M10.6 17.5V8.6c0-2.4.6-4.2 1.4-5.6.8 1.4 1.4 3.2 1.4 5.6v8.9z"' + FL + '/><path d="M10.6 14l-2 2.5M13.4 14l2 2.5"/>',
  ram: '<path d="M2.5 21a9.5 9.5 0 0 1 13-8.8" stroke-dasharray="2.2 2"/><path d="M4.5 21v-3.4h6V21z"' + FL + '/><path d="M7.2 17.4l4.6-5M9.2 17.9l4.2-4.4"/><path d="M17.6 7.4l3.6-4M18.4 2.2v2.6M22.4 6.6h-2.6M14.2 4.4l1.9 1.3M20.4 11.2l-1.3-1.9M13.4 9.6l2-.6"/>',
  veil: '<path d="M2.5 20.5a9.5 9.5 0 0 1 19 0z"' + FL + '/><path d="M6.5 20.5a5.5 5.5 0 0 1 11 0M12 3v1.5M5.5 5.5l1 1M18.5 5.5l-1 1"/>',
  // strikes
  missile: '<path d="M12 2c1.6 1.5 2.4 3.6 2.4 6v8.5H9.6V8c0-2.4.8-4.5 2.4-6z"' + FL + '/><path d="M9.6 13.5L7 17v1.5h2.6M14.4 13.5L17 17v1.5h-2.6M10.5 19.2l1.5 2.8 1.5-2.8"/>',
  orbital: '<path d="M9.8 3h4.4v4.4H9.8z"' + FL + '/><path d="M2.5 4.2H8v2H2.5zM16 4.2h5.5v2H16z"/><path d="M12 9.5v8.5" stroke-width="2.6"/><path d="M6.5 21.5h11M8.5 19.5l-2.5-1.2M15.5 19.5l2.5-1.2"/>',
  plasma: '<path d="M2.5 20.5h9M4.5 20.5l2-4h3.5l1.5 4M7.6 16.5l3.6-8"/><path d="M11.8 7C13.5 1.5 20 1.6 21 13"' + ARC + '/><circle cx="14.2" cy="3.3" r="1.3"' + SOLID + '/><circle cx="18.3" cy="3.6" r="1.3"' + SOLID + '/><circle cx="20.6" cy="8.6" r="1.3"' + SOLID + '/><path d="M18 20.5h5M19 18l.6-1.6M21.6 18l.4-1.8"/>',
  // economy, support, intel
  houses: '<path d="M2.5 20.5V13l4.5-4 4.5 4v7.5"' + FL + '/><path d="M11.5 20.5v-9l5-4.5 5.5 4.5v9M15 20.5v-4h2.6v4M1.5 20.5h21"/>',
  power: '<path d="M8 2.5v4.5M16 2.5v4.5"/><path d="M5.5 7h13v4a6.5 6.5 0 0 1-13 0z"' + FL + '/><path d="M12 17.5v4M12.8 9.5l-2 3h2.5l-2 3"/>',
  income: '<ellipse cx="12" cy="6.5" rx="7" ry="3"' + FL + '/><path d="M5 6.5v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5M5 11.5v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5"/>',
  trade: '<path d="M2.5 8.5h13v7.5h-13z"' + FL + '/><circle cx="6" cy="18.5" r="2.2"/><circle cx="12.5" cy="18.5" r="2.2"/><path d="M15.5 12.5h6.5M6.5 8.5l1.5-3.5h3.5l1.5 3.5"/>',
  armory: '<path d="M3 8.5h12.5c0 2.6-2 4.3-4.5 4.8v2.7h3v3h-9v-3h3v-2.7C5.5 12.8 3.4 11 3 8.5z"' + FL + '/>' + UP,
  drill: '<circle cx="11" cy="13.5" r="7.5"' + FL + '/><path d="M9 3h4M11 3v3M11 13.5l3.2-3.2M17.3 7l1.3-1.3"/>' + UP,
  treasury: '<ellipse cx="9.5" cy="8.5" rx="6.5" ry="2.8"' + FL + '/><path d="M3 8.5v4.5c0 1.6 2.9 2.8 6.5 2.8S16 14.6 16 13V8.5M3 13v4.5c0 1.6 2.9 2.8 6.5 2.8S16 19.1 16 17.5V13"/>' + UP,
  bastion: '<path d="M10 3.5l6.5 2.8v4.7c0 4.6-2.8 7.9-6.5 9.3-3.7-1.4-6.5-4.7-6.5-9.3V6.3z"' + FL + '/>' + UP,
  navy: '<circle cx="10" cy="4.6" r="1.8"/><path d="M10 6.4v13.4M6.6 9.5h6.8"/><path d="M3.2 13.6c.5 3.6 3.3 6.2 6.8 6.2s6.3-2.6 6.8-6.2"' + FL + '/><path d="M3.2 13.6L1.8 15M16.8 13.6l1.4 1.4"/>' + UP, // the ships' support building: an anchor
  spy: '<path d="M3.5 10.5h17"/><path d="M7 10.5l1-5.2c.2-1 1-1.5 2-1.2l2 .7 2-.7c1-.3 1.8.2 2 1.2l1 5.2z"' + FL + '/><path d="M4.8 14.2c2.3-1.2 4.8-1 7.2.6 2.4-1.6 4.9-1.8 7.2-.6-.3 2.6-2 4.1-4 4.1-1.4 0-2.4-.8-3.2-2-.8 1.2-1.8 2-3.2 2-2 0-3.7-1.5-4-4.1z"' + FL + '/>',
  sat: '<g transform="rotate(-35 12 12)"><path d="M10 9.5h4v5h-4z"' + FL + '/><path d="M2.5 10h6v4h-6zM15.5 10h6v4h-6zM5.5 10v4M18.5 10v4M12 9.5V6.5M9.5 5.5a3 3 0 0 0 5 0"/></g><path d="M17 18.5a5 5 0 0 0 3.5-3.5M17.5 21.5a8 8 0 0 0 5-5"/>',
  // the sea (PR 96: shore tiles, ships, submarines, a Sea tab): an anchor for the tab, then what each yard launches
  sea: '<circle cx="12" cy="4.8" r="2"/><path d="M12 6.8v14M8.5 10h7M4.5 14.5c.6 3.6 3.6 6.2 7.5 6.2s6.9-2.6 7.5-6.2M4.5 14.5L3 16M19.5 14.5L21 16"/>',
  warship: '<path d="M2 13.5h20l-2.6 4.8H4.8z"' + FL + '/><path d="M7.5 13.5V10h6v3.5M9.5 10V6.8h2.5V10M11 6.8V3.2M13.5 11.5h6.5M1.5 21.5c1.5-.8 3-.8 4.5 0s3 .8 4.5 0 3-.8 4.5 0 3 .8 4.5 0"/>',
  shiparty: '<path d="M1.5 15.5h14l-2.2 4h-9.6z"' + FL + '/><path d="M4.5 15.5v-3h4.5v3M8.3 12.6l4.4-4.4M1.5 22c1.4-.7 2.8-.7 4.2 0s2.8.7 4.2 0 2.8-.7 4.2 0"/><path d="M13.4 7.6C15.4 2.4 20.6 2.8 21.6 12"' + ARC + '/>' + BOOM(21, 17),
  sub: '<path d="M2.5 14.5c0-1.9 2-3.2 4.8-3.2h10.4c2.5 0 4.3 1.4 4.3 3.2s-1.8 3.2-4.3 3.2H7.3c-2.8 0-4.8-1.3-4.8-3.2z"' + FL + '/><path d="M9.5 11.3V8h4.5l1.2 3.3M11.5 8V4.2h2.2M4 21h.01M7.5 20.3h.01M5.5 18.8h.01"/>',
  fishing: '<path d="M3 12.5h15l-2.4 4.5H5.6z"' + FL + '/><path d="M10 12.5V3.5M10 4l6 7.5h-6M14.5 20.5c1.6-1.5 3.6-1.5 5.2 0-1.6 1.5-3.6 1.5-5.2 0zM19.7 20.5l2-1.4v2.8"/>',
  // line works (GEP 2026-12-16): a ditch, a manned post, a trap, a ward dome
  ditch: '<path d="M2 8h5l2.5 8h5L17 8h5"/><path d="M9.5 16l1-3h3l1 3M5 5.5l1.5 2.5M19 5.5l-1.5 2.5"/>',
  post: '<path d="M3 18c2-4.5 5-6.5 9-6.5s7 2 9 6.5z"' + FL + '/><path d="M8 11.5V7.5M12 11.5V5.5M16 11.5V7.5M6.5 9.5h11"/>',
  trap: '<path d="M3 19l4-8 4 8M10 19l4-8 4 8M3 13.5c2.5-2 4.5 2 7 0s4.5 2 7 0 3.5 1 4 0"/>',
  ward: '<path d="M3 19a9 9 0 0 1 18 0z"' + FL + '/><path d="M12 19V9M10 11h4M12 6.5v.01"/>'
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
const icon = (c, col) => `<svg viewBox="0 0 24 24" fill="none"${col ? ` style="color:${col}"` : ''} stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[c] || ICON.support}</svg>`;
const AGE_COL = ['', '#d8b26a', '#d99a62', '#b9c27a', '#8fc0d8', '#d49be8'];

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
// button. In a narrow window the slots shrink down to BAR_MIN before a row goes under. Right of it, the minimap if there is one:
// the bar sits in the middle of the window, and moves left when the minimap needs more room than that leaves (mmRoom).
// GEP 2026-12-21: "reduce by half the box where the buildings are located so it covers less of the screen": slots 68 x 70 (were
// 96 x 100), and 58 x 60 in a small window (900 px wide or 760 px high and under; were 78 x 90). Every tab gets the same width
// (--tabw): the bar's width shared out evenly, and never less than the longest tab name needs. When the tabs will not fit in one
// row, their names get smaller ('small'), and if they still will not, whole groups go on in a row under.
const BAR_SLOT = [68, 58], BAR_ROW = [70, 60], BAR_MIN = [56, 50], BAR = { cols: 0, rows: 0, slot: 0, want: 0, tab: 0, mm: 0 }; // want: its own width, before a narrow window squeezes it; mm: the room left for the minimap
function tabMinOf(tb) { // the widest tab's own width: its whole name (scrollWidth, even where it is cut), the icon, the padding
  let m = 60;
  for (const t of tb.querySelectorAll('.tabb')) { const ct = getComputedStyle(t), px = k => parseFloat(ct[k]) || 0, ic = t.querySelector('svg');
    m = Math.max(m, Math.ceil(px('paddingLeft') + px('paddingRight') + px('borderLeftWidth') + px('borderRightWidth') + (ic ? ic.getBoundingClientRect().width + px('columnGap') : 0) + t.lastElementChild.scrollWidth)); }
  return m;
}
function barFit() {
  const bb = $('buildbar'), bt = $('bbtns'), tb = $('btabs');
  if (!g || g.mode !== 'match' || bb.hidden || !bt.isConnected) return;
  const vw = document.documentElement.clientWidth, small = vw <= 900 || window.innerHeight <= 760, cs = getComputedStyle(bt), ts = getComputedStyle(tb);
  const big = BAR_SLOT[+small], gap = parseFloat(cs.columnGap) || 0, padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
  const edge = bb.offsetWidth - bb.clientWidth, tabs = barTabs(), groups = tabGroups(tabs), most = Math.max(1, ...tabs.map(c => slotsOf(c, S.MAX_AGE).length));
  const g0 = tb.querySelector('.tgrp'), inGap = g0 ? parseFloat(getComputedStyle(g0).columnGap) || 0 : 3; // between tabs of a group; ts.columnGap between groups
  const tall = bb.offsetHeight; // (before 'small' comes off to measure the tabs: it changes the height)
  const tabsFix = (tabs.length - groups.length) * inGap + (groups.length - 1) * (parseFloat(ts.columnGap) || 0) + parseFloat(ts.paddingLeft) + parseFloat(ts.paddingRight);
  bb.classList.remove('small');
  const tabsW = tabs.length * tabMinOf(tb) + tabsFix; // (the tabs at their own size: what the minimap makes room for, BAR.want)
  const want = most * (big + gap) - gap + padX; BAR.want = Math.round(Math.max(tabsW, want) + edge);
  BAR.mm = mmRoom(vw, tall); const right = 12 + BAR.mm, room = Math.max(200, vw - 12 - right); // right: what stays free of the bar at the right of the window
  let slot = big, cols = most;
  if (want + edge > room) { // squeeze the slots to keep one row; past BAR_MIN, the row goes on under, at full size
    slot = Math.floor((room - edge - padX + gap) / most - gap); if (slot < BAR_MIN[+small]) slot = big;
    cols = Math.max(1, Math.min(most, Math.floor((room - edge - padX + gap) / (slot + gap))));
  }
  const smallTabs = small || tabsW + edge > room; bb.classList.toggle('small', smallTabs);
  const tabMin = smallTabs ? tabMinOf(tb) : (tabsW - tabsFix) / Math.max(1, tabs.length);
  const w = Math.min(room, Math.max(tabs.length * tabMin + tabsFix, cols * (slot + gap) - gap + padX) + edge), shift = Math.max(0, Math.round(right - (vw - w) / 2));
  const tab = Math.max(tabMin, Math.floor((w - edge - tabsFix) / Math.max(1, tabs.length))); // all the same width
  BAR.cols = cols; BAR.rows = Math.ceil(most / cols); BAR.slot = slot; BAR.tab = tab;
  const set = (el, k, v) => { if (el.style.getPropertyValue(k) !== v) el.style.setProperty(k, v); };
  set(bt, '--slot', slot + 'px'); set(bt, '--row', (slot < BAR_SLOT[0] - 4 ? BAR_ROW[1] : BAR_ROW[0]) + 'px'); set(bt, '--cols', String(cols)); set(bt, '--rows', String(BAR.rows));
  set(tb, '--tabw', tab + 'px'); set(bb, 'width', Math.round(w) + 'px'); set(bb, 'margin-left', shift ? -shift + 'px' : '');
  bb.classList.toggle('tight', slot < BAR_SLOT[0] - 4);
}
// A name that needs more than two lines in its slot ("Missile defense battery") gets a smaller font until it fits in two.
function fitNames() {
  for (const n of $('bbtns').querySelectorAll('.nm')) {
    n.style.fontSize = '';
    for (let f = parseFloat(getComputedStyle(n).fontSize); f > 8.5 && (n.scrollHeight > n.clientHeight + 1 || n.scrollWidth > n.clientWidth + 1); ) { f -= 0.5; n.style.fontSize = f + 'px'; }
  }
}
window.addEventListener('resize', () => { barFit(); fitNames(); });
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
      return `<button class="bbtn" data-bb="${k}" data-slot="${i}" aria-describedby="btip">${i < 9 ? `<span class="k">${i + 1}</span>` : ''}${icon(iconKey(d), AGE_COL[P.age])}<span class="nm">${esc(d.name)}</span><span class="c">${costOf(d)}</span><span class="bn" hidden></span></button>`; }).join('');
    barFit(); fitNames();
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
  if (err) toast(err); else act('build', [k, q.x, q.y], r => { if (r) toast(r); renderBuildBar(); });
  if ((!err && !e.shiftKey) || err === 'Not enough Material') setPlace(null);
  renderBuildBar(); renderInfo();
}
// A row of walls dragged out (wallRow): every segment that fits, while Material lasts.
function buildRow(k, pts) {
  act('buildMany', [k, pts.filter(p => p.ok).map(p => [p.x, p.y])], r => {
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
  if (U && d.special) return `One ${U.name.toLowerCase()} every ${U.cycle}s${d.keep ? `, at most ${d.keep} in the field` : ''}. ${unitLine(U)}. ${U.blurb}`;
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
    h = `<div class="mh"><b>${esc(b.hq ? d.name + ' (HQ)' : d.name)}</b><button class="x" data-close aria-label="Close">✕</button></div>`;
    if (b.hq) {
      const c = S.ageUpCost(g, MEP);
      h += `<p class="mute">Age ${b.age} · ${eraOf(b.age, P)} · HP ${Math.ceil(b.hp)} / ${b.maxHp}. Lose it and you lose the match.</p>`;
      if (d.shield) h += hqVeilNote(b) + docNote(b); // the Age 5 HQ's own Aegis veil (GEP 2026-12-21)
      if (c != null) h += P.research ? `<p>Researching Age ${P.age + 1}: ${Math.ceil(P.research)}s left.</p>` : `<button class="mi" data-age ${mm < c ? 'disabled' : ''}><span class="n">Advance to Age ${P.age + 1}: ${eraOf(P.age + 1, P)} <span class="c">${c}</span></span><small>${S.AGE_TIME[P.age]}s of research. A new HQ${P.age + 1 === S.MAX_AGE ? ' with its own Aegis veil' : ''}, new buildings to build, two more perks to buy and a commander. Your other buildings stay in their Age until you upgrade them, from the menu that opens on the left or each from its own panel.</small></button>`;
      h += hqRows(P, mm); // the unit shop, the perk market and hero upgrades: each in its own window (GEP 2026-12-21)
    } else if (several() && (menu.ids || b.cons == null || picked().length > 1)) {
      h = groupPanel(picked(), P, mm);
    } else if (b.cons != null) {
      h += `<p class="mute">Under construction: ${Math.floor(b.cons * 100)}%, ${Math.ceil((1 - b.cons) * b.consT)}s left. It starts working when finished. ${esc(bDesc(d))}</p>`;
      if (d.cat === 'strike') h += orderBlock([b]);
      h += sellRow(b, 'Cancel construction', `+${S.sellValue(g, b)}`, 'Full refund while it is still being built.');
    } else {
      h += `<p class="mute">${b.age < P.age ? `<span class="tag old">Age ${b.age}</span> ` : ''}${starSpan(b.level)} Level ${b.level} of ${S.MAX_LEVEL}${S.levelCap(b) < S.MAX_LEVEL ? ` (Age ${b.age} allows ${S.levelCap(b)})` : ''}. ${esc(bDesc(d, b))}${groupOf(b).length > 1 ? ' Double-click to select all of this kind.' : ''}</p>`;
      h += refitRow(b, mm);
      h += ramNote(b) + coverNote(b); // missile defense, the Aegis veil, counter-artillery: what its ring takes in
      h += docNote(b); // strikes, veils and missile defense: what the defense school's doctrines add
      if (d.special) h += `<div class="mc">Its ${esc(S.UNITS[d.unit].name.toLowerCase())}s at level ${b.level}</div>` + S.specLines(S.UNITS[d.unit], b.level).map(l => `<div class="brk">${esc(l)}</div>`).join('');
      // the upgrade slot keeps its place at max level, so nothing else slides under the cursor (GEP round 13)
      const uc = S.upgradeCost(b);
      h += b.up ? workRow(b) // a level or an Age refit under way (upgrade times, GEP 2026-12-21)
        : uc != null ? `<button class="mi" data-up ${mm < uc ? 'disabled' : ''}><span class="n">Upgrade to level ${b.level + 1} <span class="c">${uc}</span></span><small>${esc(S.upgradeText(b))}. ${workNote(S.upTime(b))}</small></button>`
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
        h += `<div class="mc">Doctrines ${held.length} of ${cap} for Age ${b.age} · each costs more than the last${next ? ` · Age ${b.age + 1} brings ${next} new` : ''}</div>` +
          (!room && held.length < sp.specs.length ? `<small class="mute">Every doctrine of Age ${b.age} is adopted. ${P.age > b.age ? `Upgrade it to Age ${b.age + 1} above` : `Once you reach Age ${b.age + 1}, upgrade it to that Age`} for its ${next} new ones.</small>` : '') + '<div class="docs">' +
          avail.map(i => { const x = sp.specs[i]; return b.picks.includes(i) ? `<div class="mi on"><span class="n">✓ ${nm(x)}</span>${sub(x)}</div>`
            : held.includes(i) ? `<div class="mi on"><span class="n">✓ ${nm(x)}</span><small>Adopted at your ${esc(g.buildings.find(o => o.alive && o.pl === b.pl && o.def.family === d.family && o.picks.includes(i)).def.name)}</small></div>`
            : `<button class="mi" data-spec="${i}" ${mm < sc || !room ? 'disabled' : ''}><span class="n">${nm(x)} <span class="c">${sc}</span></span>${sub(x)}</button>`; }).join('') + '</div><small class="mute">Two buildings of the same kind do not add up: the best one counts, and a doctrine is adopted once per kind. Different kinds of support building do add up.</small>';
      }
      h += sellRow(b, 'Sell', `+${S.sellValue(g, b)}`, b.war ? `The ${S.DOCTRINES[b.war.key].name} goes with it: a new one starts from nothing.` : 'Shift-click more buildings to select several.');
    }
    h = withKits(withWing(withShells(h))); // artillery's rounds, the air wing and loadouts sit above the sell footer
  }
  const m = $('menu');
  if (m.dataset.h !== h) { m.innerHTML = h; m.dataset.h = h; }
  const nx = $('stkNext'); if (nx) nx.textContent = nextLaunch(orderTargets());
  $('selpanel').hidden = false;
}
// The HQ panel's three windows (GEP 2026-12-21), each button with a line on what is in it now.
function hqRows(P, mm) {
  const inf = S.UNITS[S.offerOf(g, MEP).inf], aa = S.aaOf(g, MEP), mc = S.musterCost(g, MEP);
  const hs = S.HERO_KINDS.map(k => { const h = S.heroOf(g, MEP, k), t = S.heroTraining(g, MEP, k); return h ? `${heroSym(k)} ${esc(h.def.name)} in the field` : t ? `${heroSym(k)} ${esc(S.UNITS[t.key].name)} training, ${Math.ceil(t.left)} s` : ''; }).filter(Boolean);
  const can = S.HERO_UP_KEYS.filter(k => !asMe(() => S.canHeroUp(g, MEP, k))).length, have = S.HERO_UP_KEYS.reduce((a, k) => a + S.heroRanks(P, k), 0);
  return `<div class="mc">HQ windows</div><button class="mi hqb" data-hqwin="units"><span class="n">Unit shop <span class="c">from ${nfmt(mc)}</span></span><small>${esc(inf.name)}${aa ? ` and ${esc(S.UNITS[aa].name)}` : ''} at once; commander and champion trained. ${hs.length ? hs.join(' · ') : 'No hero in the field.'} <span class="kbd">H</span></small></button>`
    + perkRow(P, mm)
    + `<button class="mi hqb${can ? ' hot' : ''}" data-hqwin="heroes"><span class="n">Hero upgrades <span class="c">${can ? can + ' to buy' : have ? have + ' bought' : ''}</span></span><small>Stats, aura buffs and talents for your commander and champion${have ? ` · ${have} bought` : ''}. <span class="kbd">U</span></small></button>`;
}
// The HQ's perk market (GEP 2026-12-18): two more perks to buy each Age, a slot left open kept for later (GEP 2026-12-21); the
// button opens the market (P does too).
function perkRow(P, mm) {
  const left = S.perkSlots(g, MEP), on = S.PERK_KEYS.filter(k => !S.canBuyPerk(g, MEP, k) || S.canBuyPerk(g, MEP, k) === 'Not enough Material');
  const lo = on.length ? Math.min(...on.map(k => S.perkPrice(g, MEP, k))) : null, poor = left && lo != null && mm < lo;
  const sub = !left ? `All ${S.PERKS_PER_AGE * P.age} perks of Age ${P.age} are bought.${P.age < S.MAX_AGE ? ' Two more come with the next Age.' : ''}` : `${left} of ${S.PERKS_PER_AGE * P.age} left to buy by Age ${P.age}; a slot left open is kept for later Ages.`;
  return `<button class="mi mkb${left && !poor ? ' hot' : ''}" data-market><span class="n">Perk market <span class="c">${left ? (lo == null ? '' : lo > 0 ? 'from ' + nfmt(lo) : 'Free') : 'done'}</span></span><small>${P.perks.length} owned. ${sub} <span class="kbd">P</span></small></button>`;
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
  return `Becomes a ${nd.name}`;
}
function refitRow(b, mm) {
  const nk = S.refitKey(g, b), P = g.players[MEP];
  if (!nk) return '';
  const c = S.refitCost(g, b), nd = S.BUILDINGS[nk], gap = P.age - b.age;
  return `<button class="mi age" data-refit ${mm < c ? 'disabled' : ''}><span class="n">Upgrade to Age ${nd.age}: ${esc(nd.name)} <span class="c">${c}</span></span><small>${esc(refitWhat(b, nk))}${b.def.cat === 'support' ? `, opens levels up to ${Math.min(S.MAX_LEVEL, S.SUP_LV_AGE * nd.age)}${b.def.family ? ` and ${S.docCap({ def: nd, age: nd.age }) - S.docCap(b)} more doctrines` : ''}` : ''}. Keeps its level${b.picks && b.picks.length ? ' and doctrines' : ''}. ${workNote(S.refitTime(b, nk))} Until then it fights as an Age ${b.age} building: ${gap > 1 ? gap + ' Ages' : 'an Age'} behind, its attacks do ${Math.round(Math.pow(0.6, gap) * 100)}% damage to Age ${P.age} targets.</small></button>`;
}
// Upgrade times (GEP 2026-12-21): a level or an Age refit takes a short while; the building works on as it was meanwhile.
const workSecs = T => Math.max(1, Math.round(T / (1 + (g.players[MEP] ? g.players[MEP].mods.build : 0)))); // faster with the building-speed doctrines and perks, as the sim counts it
function workNote(T) { return `Takes ${workSecs(T)}s; it keeps working meanwhile.`; }
function workRow(b) {
  const u = b.up, f = Math.max(0, Math.min(1, u.p)), age = u.k === 'age', nd = age && S.BUILDINGS[u.to];
  return `<div class="mi work${age ? ' age' : ''}"><span class="n">${age ? `Upgrading to Age ${nd.age}: ${esc(nd.name)}` : `Upgrading to level ${b.level + 1}`} <span class="c">${Math.ceil(S.upLeft(g, b))}s</span></span><span class="wbar"><i style="width:${Math.round(f * 100)}%"></i></span><small>${Math.floor(f * 100)}% done. It ${age ? `works as its Age ${b.age} self` : `works at level ${b.level}`} until then; ${age ? 'its new Age' : 'the level'} lands when the bar fills.</small></div>`;
}
function refitAllRow(grp, P, mm) {
  const old = grp.filter(x => x.cons == null && S.refitKey(g, x));
  if (!old.length) return '';
  const c = old.reduce((a, x) => a + S.refitCost(g, x), 0), skip = grp.length - old.length;
  return `<button class="mi age" data-refitall ${mm < Math.min(...old.map(x => S.refitCost(g, x))) ? 'disabled' : ''}><span class="n">Upgrade ${skip ? old.length : 'all ' + old.length} to Age ${P.age} <span class="c">${c}</span></span><small>${skip ? `${skip} already of Age ${P.age}, upgrading or still being built. ` : ''}Each keeps its level and takes a few seconds, working on meanwhile. Unit buildings go first, then defenses, strike buildings last; if Material runs short, the rest wait.</small></button>`;
}
// Several buildings selected (double-click: every one of a kind; Shift-click: any mix): upgrade them all, aim their strikes, sell them.
function groupPanel(grp, P, mm) {
  const b = menu.b, d = b.def, one = grp.every(x => x.key === b.key), lv = grp.map(x => x.level);
  const levels = Math.min(...lv) === Math.max(...lv) ? 'level ' + lv[0] : 'levels ' + Math.min(...lv) + '–' + Math.max(...lv);
  let h = `<div class="mh"><b>${one ? `${grp.length} × ${esc(d.name)}` : `${grp.length} buildings`}</b><button class="x" data-close aria-label="Close">✕</button></div>`;
  h += `<p class="mute">${menu.group ? `All your ${esc(d.name)} buildings are selected (${levels})` : one ? `${grp.length} of your ${esc(d.name)} buildings (${levels})` : kindsLine(grp)}. Shift-click a building to add or remove it; tap one to select just that one.</p>`;
  const ups = grp.filter(x => x.cons == null && S.upgradeCost(x) != null), uc = ups.reduce((a, x) => a + S.upgradeCost(x), 0), skip = grp.length - ups.length, busy = grp.filter(x => x.up).length;
  if (ups.length) h += `<button class="mi" data-upall ${mm < Math.min(...ups.map(x => S.upgradeCost(x))) ? 'disabled' : ''}><span class="n">Upgrade ${skip ? ups.length : 'all ' + ups.length} by one level <span class="c">${uc}</span></span><small>${one ? esc(S.upgradeText(ups[0])) + '. ' : ''}${skip ? `${skip} ${busy ? 'upgrading already, ' : ''}still being built or at their top level. ` : ''}Lowest levels go first; if Material runs short, the rest wait. Each takes a few seconds and keeps working meanwhile.</small></button>`;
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
    h = `<div class="mh"><b>${esc(o.hq ? d.name + ' (HQ)' : d.name)}</b><span class="tag" style="color:${COL[o.side]};border-color:${COL[o.side]}">${o.side !== ME ? (g.mode === 'match' ? 'Enemy' : 'Red') : (g.mode === 'match' ? (mine(o) ? 'Yours' : 'Ally') : 'Blue')}</span><button class="x" data-close aria-label="Close">✕</button></div>
      <p class="mute">Age ${o.age} · ${S.CLS[o.cls]} · armor ${Math.round(o.armor)}${o.tough && o.tough !== 1 ? ` (takes ${Math.round(Math.abs(1 - o.tough) * 100)}% ${o.tough < 1 ? 'less' : 'more'} damage)` : ''} · HP ${Math.ceil(o.hp)} / ${Math.ceil(o.maxHp)}${o.kind === 'unit' ? ' · sight ' + S.sightOf(o) : ''}</p>`;
    if (d.blurb) h += `<p>${esc(d.blurb)}</p>`;
    if (o.kind === 'unit' && d.shield) h += unitVeilNote(o);
    if (o.kind === 'unit' && d.kit) h += kitInfo(o);
    if (o.kind === 'unit' && d.carrier) h += mine(o) ? wingBlock([o], true) : `<p class="mute">Air wing: ${esc(WING_NAME[o.wing] || '')}, ${wingAloft(o)} in the air.</p>`;
    if (o.kind === 'unit' && o.carrier != null) h += `<p class="mute">Flies from a carrier: rearms on its deck and takes on what comes within ${S.WING_R[o.wingK] || 0} of it.</p>`;
    const ti = o.kind === 'unit' && S.Terrain && S.Terrain.info(g, o);
    if (ti) h += `<p class="mute">Ground: ${esc(ti.text)}${ti.mob ? ' · moves as ' + esc(ti.mob.toLowerCase()) : ''}</p>`;
    if (o.kind === 'unit' && (d.support || d.abil || o.weapons.some(w => w.spell))) h += S.specLines(d, o.blv).map(l => `<div class="brk">${esc(l)}</div>`).join('');
    const now = o.kind === 'unit' ? [warNow(o), o.stunT > g.t ? `stunned for ${(o.stunT - g.t).toFixed(1)}s` : '', o.recall ? (o.rearmAt != null ? `rearming at its airfield, back in ${Math.max(0, o.rearmAt - g.t).toFixed(1)}s` : 'hit by an EMP: flying home to rearm, holding fire') : o.def.sortie && o.ammo <= 0 ? (o.rearmAt != null ? `rearming, back in ${Math.max(0, o.rearmAt - g.t).toFixed(1)}s` : 'bombs gone: flying home to rearm') : '', o.wardT > g.t && o.ward > 0 ? `shielded, ${Math.ceil(o.ward)} damage left` : '',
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
    const r = 2.2 + 1.2 * k, x0 = p.x - wd * k / 2 - r - 3;
    for (let i = 0; i < n; i++) {
      const x = x0 - i * (2 * r + 1.5), y = p.y + 1.5;
      ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
      ctx.fillStyle = KIT_COL[n]; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.stroke();
    }
  };
  for (const o of g.buildings) if (o.alive && seeable(o)) { if (o.kit > 0 && S.kitsOf(o)) mark(o, 36, o.kit); else if (o.def.ap && o.shells === 'ap') mark(o, 36, 1); } // (one diamond: a gun loaded with armor-piercing rounds)
  for (const o of g.units) if (o.alive && o.def.kit && seeable(o) && (o.hp < o.maxHp || o === sel)) mark(o, o.cls === 'arm' || o.cls === 'veh' ? 26 : 16, o.def.kit);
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
const HIT_GLYPH = { sol: '<circle cx="12" cy="5" r="2.6"/><path d="M12 8v7.5M6.5 11h11M12 15.5L8.5 21.5M12 15.5l3.5 6"/>', veh: ICON.tank,
  air: '<path d="M12 2.5c1 0 1.5 1.5 1.5 3V9l8 4v2l-8-2v4.5l2.5 2v1.5L12 20l-4 1v-1.5l2.5-2V13l-8 2v-2l8-4V5.5c0-1.5.5-3 1.5-3z"/>', str: ICON.fort, sea: ICON.warship };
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
      : `Reach ${Math.round(reach)} (${reachWord(reach)})${min ? `, not closer than ${Math.round(min)}` : ''}${fight.some(w => w.melee) ? ', melee up close' : ''}${seaDef ? ', ships and submarines only' : ''}`;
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
function roleBox(d) {
  const r = roleOf(d), main = r.tags[0];
  const tags = r.tags.map((t, i) => `<span class="tg${i ? '' : ' m'}${t === 'Ranged' ? ' rng' : t === 'Melee' ? ' mel' : ''}">${esc(t)}</span>`).join('');
  const hits = r.hits ? `<div class="tt-hits">${HIT_KINDS.filter(([c]) => r.hits[c] != null).map(([c, n]) => { const v = r.hits[c], g = v === 'emp' ? 2 : v;
    return `<span class="hk g${g}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${HIT_GLYPH[c]}</svg>${n}</span><b class="g${g}">${v === 'emp' ? 'Grounds' : GRADES[v]}</b>`; }).join('')}</div>` : '';
  return `<div class="tt-ico${main ? '' : ' bare'}"><div class="tt-pic">${icon(iconKey(d), AGE_COL[d.age])}</div>${main ? `<div class="tt-role"><div class="tt-tags">${tags}</div>${r.line ? `<div class="tt-line">${esc(r.line)}</div>` : ''}${hits}</div>` : ''}</div>`;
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
  const notes = [U.fly && (U.patrol ? 'patrols the sky over the lane, short of the enemy base' : U.sortie ? `drops its ${U.sortie} bombs in line as it passes over, then flies home to rearm${S.HAS_SEA ? '; goes for enemy ships too' : ''}` : U.raid ? `flies straight for its target, drops its ${U.ammo} bombs in line as it passes over and flies home` : 'flies'),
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
  const stat = [d.cat !== 'mine' && `Builds in ${nf(S.buildTime(d))}s`, d.draw && `draws ${d.draw} ${nrg(P.age).toLowerCase()}`].filter(Boolean).join(' · ');
  const warn = e === 'Not enough Material' ? `Needs ${Math.ceil(costOf(d) - mm)} more Material` : e || '', shut = !!e && e !== 'Not enough Material'; // as the button's disabled
  const cat = CAT_SHORT[d.special ? 'special' : d.cat] || CAT_SHORT[d.cat] || d.cat, pv = roleBox(d);
  const [lh, rh] = full ? tipMore(k) : ['', ''];
  return `<div class="tt-head"><span>${esc(cat)} · Age ${d.age}</span><b class="c ${mm < costOf(d) ? 'poor' : ''}">${costOf(d)}</b></div><div class="tt-cols"><div class="tt-main">` +
    `<div class="tt-name">${esc(d.name)}</div>${pv}<p class="tt-what">${esc(tipWhat(d))}</p>${haveLine(k)}<div class="tt-stat">${esc(stat)}${warn ? `<div class="bad">${esc(warn)}</div>` : ''}</div>${lh}</div>` +
    (full ? `<div class="tt-more">${rh}</div>` : '') + '</div>' +
    `<div class="tt-foot"><span>${shut ? '' : idx ? `<span class="kbd">${idx}</span> or click: place` : 'Click: place'}</span><span>${full ? 'Release <span class="kbd">Ctrl</span>: less' : 'Hold <span class="kbd">Ctrl</span>: details'}</span></div>`;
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
// Drag a panel by its header (the minimap by the grip in its corner) and it stays there, in later matches too (on this device).
// A press that does not move is still a click on the header, so folding works as before. A moved panel leaves the automatic
// layout: the others close up as if it were not there and it keeps the player's spot, held inside the window and under the top
// bar however it grows or the window shrinks. A double-click on the header, or Reset panels in the Menu, puts it back.
const MV_IDS = ['selpanel', 'guide', 'supups', 'ageups', 'testroom', 'timers', 'foes', 'minimap'], MV_SEL = MV_IDS.map(i => '#' + i).join(), MV_SCROLL = ['selpanel', 'guide', 'supups', 'ageups']; // MV_SCROLL: they scroll when the window is too low
const MV_TIP = 'Drag to move this panel', MV_BACK = MV_TIP + ' · double-click puts it back';
let MV = {}; // id -> { x, r, y }: x from the window's left edge, or from its right one (r), whichever was nearer; y from the top
try { const o = JSON.parse(localStorage.getItem('lf.panels') || '{}'); for (const id of MV_IDS) { const p = o && o[id]; if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) MV[id] = { x: p.x, r: !!p.r, y: p.y }; } } catch (e) { MV = {}; /* storage blocked or spoilt: where they always were */ }
const mvOut = id => !!MV[id];
const mvBox = id => { const el = $(id); if (!el || el.hidden || mvOut(id)) return null; const r = el.getBoundingClientRect(); return r.width ? r : null; }; // a panel that is up and in its automatic place
function mvPlace(id) { // a moved panel to its spot; false: it is not a moved one
  const p = MV[id], el = $(id); if (!p || !el) return false;
  el.classList.add('moved'); if (el.hidden) return true;
  const top = topBottom(), vw = document.documentElement.clientWidth, s = el.style;
  if (MV_SCROLL.includes(id)) s.maxHeight = Math.max(80, innerHeight - top - 8) + 'px';
  const w = el.offsetWidth, h = el.offsetHeight, x = Math.max(4, Math.min(vw - w - 4, p.r ? vw - p.x - w : p.x)), y = Math.max(top, Math.min(innerHeight - h - 4, p.y));
  s.left = Math.round(x) + 'px'; s.top = Math.round(y) + 'px'; s.right = s.bottom = 'auto';
  return true;
}
function mvAll() { for (const id of MV_IDS) mvPlace(id); gdPlace(); suPlace(true); auPlace(true); if (!eaBox.hidden) eaPlace(); }
function mvSave() {
  try { if (Object.keys(MV).length) localStorage.setItem('lf.panels', JSON.stringify(MV)); else localStorage.removeItem('lf.panels'); } catch (e) { /* storage blocked: for this visit */ }
  mvLabel();
}
function mvLabel() { document.querySelectorAll('[data-panels]').forEach(b => { b.hidden = !Object.keys(MV).length; }); }
function mvReset(ids) {
  for (const id of ids) { if (!mvOut(id)) continue; delete MV[id]; const el = $(id); el.classList.remove('moved'); for (const k of ['left', 'top', 'right', 'bottom', 'maxHeight', 'zIndex']) el.style[k] = ''; }
  mvSave(); mvAll();
}
const mvGrip = e => { const h = e.target.closest && !e.target.closest('button') && e.target.closest('.hp-head,.gd-head,.mh,.mm-grip'), el = h && h.closest(MV_SEL); return el ? { h, el } : null; };
let mvD = null; // the panel under the pointer's press; on: it is being moved
document.addEventListener('pointerdown', e => {
  const q = e.button === 0 && e.isPrimary && !mvD && mvGrip(e); if (!q) return;
  const r = q.el.getBoundingClientRect(); mvD = { el: q.el, id: q.el.id, p: e.pointerId, x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, on: false };
});
window.addEventListener('pointermove', e => {
  const d = mvD; if (!d || e.pointerId !== d.p) return;
  if (!(e.buttons & 1)) { mvEnd(e); return; } // (let go where the page could not see it)
  if (!d.on) {
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
    d.on = true; d.el.classList.add('mv-on'); try { d.el.setPointerCapture(d.p); } catch (er) { /* fine: the window hears it too */ }
    for (const id of MV_IDS) if ($(id)) $(id).style.zIndex = id === d.id ? 6 : ''; // the one moved last lies on top
  }
  const vw = document.documentElement.clientWidth, w = d.el.offsetWidth, x = Math.max(4, Math.min(vw - w - 4, e.clientX - d.dx)), right = x + w / 2 > vw / 2;
  MV[d.id] = { x: Math.round(right ? vw - x - w : x), r: right, y: Math.round(Math.max(topBottom(), Math.min(innerHeight - d.el.offsetHeight - 4, e.clientY - d.dy))) };
  mvPlace(d.id);
});
function mvEnd(e) {
  const d = mvD; if (!d || e.pointerId !== d.p) return; mvD = null; if (!d.on) return;
  d.el.classList.remove('mv-on'); mvSave(); mvAll();
  const eat = v => { v.stopPropagation(); v.preventDefault(); }; window.addEventListener('click', eat, true); setTimeout(() => window.removeEventListener('click', eat, true), 0); // the click that ends a drag folds nothing
}
window.addEventListener('pointerup', mvEnd); window.addEventListener('pointercancel', mvEnd);
document.addEventListener('dblclick', e => { const q = mvGrip(e); if (q && mvOut(q.el.id)) mvReset([q.el.id]); });
document.addEventListener('pointerover', e => { const q = mvGrip(e); if (q) { const t = mvOut(q.el.id) ? MV_BACK : MV_TIP; if (q.h.title !== t) q.h.title = t; } });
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
const GD = { on: true, mem: null, game: null, open: null, html: '', pinged: new Set() };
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
  const el = $('guide'); if (el.hidden || mvPlace('guide')) return;
  const bar = topBottom(), tr = mvBox('testroom'), a = mvBox('selpanel');
  let top = tr ? Math.round(tr.bottom + 6) : bar, left = '';
  if (a && top + el.offsetHeight + 8 > a.top) { top = bar; left = Math.round(a.right + 8) + 'px'; }
  el.style.top = top + 'px'; el.style.left = left;
}
if (window.ResizeObserver) { const o = new ResizeObserver(gdPlace); for (const id of ['guide', 'selpanel', 'topbar']) o.observe($(id)); } // at once when a panel opens or grows
// Below the tips: the buildings with a "!" over them (GEP 2026-12-24: "the guide will also tell them what buildings need
// attention"), one line each with what they have to offer; a click opens the building. Three lines, the rest behind "more".
const GD_NEEDS = 3;
function guideNeeds(need) {
  if (!need.length) return '';
  const few = need.length <= GD_NEEDS + 1, on = few || GD.needAll ? need : need.slice(0, GD_NEEDS);
  return `<div class="gd-need"><div class="gd-nh"><i>!</i>Needs your attention</div>` +
    on.map(n => `<button data-gd-open="${n.id}" title="${esc(n.name + ': ' + n.items.join(', '))}. Click to open it"><b>${esc(n.name)}</b><span>${esc(n.items.join(', '))}</span></button>`).join('') +
    (few ? '' : `<button class="gd-more" data-gd-needs>${GD.needAll ? 'Show fewer' : `${need.length - GD_NEEDS} more`}</button>`) + '</div>';
}
function guideTick(now) { // now: right after a click on the panel (the press is over), so the press guard does not apply
  const el = $('guide');
  const show = GD.on && window.Guide && g && g.mode === 'match' && started && !g.winner && !g.result && $('screen').hidden && $('perks').hidden
    && $('codex').hidden && $('over').hidden && $('online').hidden && !(innerWidth < 720 && !$('selpanel').hidden); // narrow screens: the building panel first
  if (GD.game !== g) { GD.game = g; GD.mem = { snooze: {} }; GD.open = null; GD.pinged = new Set(); GD.html = ''; }
  const list = show ? Guide.tips(S, g, MEP, MYK, GD.mem).slice(0, 3) : [];
  const need = show ? needList() : [];
  el.hidden = !list.length && !need.length;
  if (el.hidden || (pressing && !now)) return; // never swap buttons out from under a press
  const top = list.find(x => x.id === GD.open) || list[0];
  const html = `<div class="gd-head"><span>Guide</span>${list.length > 1 ? `<em>${list.length} tips</em>` : ''}<button class="x" data-gd-off title="Turn the guide off (I). The Guide button at the top turns it back on.">×</button></div>` +
    list.map(x => x === top
      ? `<div class="gd-tip ${GD_LV[x.lvl]}"><b>${esc(x.title)}</b><p>${esc(x.text)}</p><div class="gd-acts">${guideAct(x.act)}<button class="gd-ok" data-gd-ok="${x.id}" title="Hide this tip for a while">Got it</button></div></div>`
      : `<button class="gd-row ${GD_LV[x.lvl]}" data-gd-show="${x.id}" title="Show this tip"><i></i><span>${esc(x.title)}</span></button>`).join('') + guideNeeds(need);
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
  else if (ds.gdShow) GD.open = ds.gdShow;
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
  const i = Net.info(), t = Net.online() ? `Room ${i.code}${i.host ? ' · host' : i.ping ? ` · ${i.ping} ms` : ''}${i.waitFor ? ` · waiting for ${i.waitFor}` : i.behind > 15 ? ' · catching up' : ''}` : 'Offline teams';
  if (el.textContent !== t) el.textContent = t;
}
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
if ($('isleB')) $('isleB').onclick = () => { if (window.Net && Net.online()) Net.leave(); newMatch(false, 'island'); setPaused(false); }; // 2v2: you and an AI ally against two AIs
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
  el.onchange = () => { try { localStorage.setItem('lf.' + id, el.value); } catch (e) { /* storage blocked */ } };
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
ICON.faith = '<path d="M3 9.5l9-5.5 9 5.5M5 10v8.5M9.5 10v8.5M14.5 10v8.5M19 10v8.5M2.5 20.5h19"/>';
const faithSym = (k, col) => `<svg class="fsym" viewBox="0 0 24 24" fill="none" stroke="${col || 'currentColor'}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${FAITH_ICON[k] || ICON.faith}</svg>`;
const faithLines = e => `<small class="fgood">${/^\+/.test(e.good) ? '' : '+ '}${esc(e.good)}</small>${e.bad ? `<small class="fbad">− ${esc(e.bad)}</small>` : ''}`;
// my base's religion (on the island my ally chooses their own)
function faithPanel(b, P, mm) {
  const off = asMe(() => S.faithOffer(g, MEP));
  let h = '<div class="mc">Faith of your side</div>';
  if (!P.faith) {
    h += `<p class="mute">Choose one religion for your side, for the whole match. Each has a direction; most trade a small drawback for a bigger gift. Every later Age opens two or three tenets of your religion: you take one.</p><div class="faiths">`;
    h += Object.keys(S.FAITHS).map(k => { const f = S.FAITHS[k];
      return `<button class="mi fa" data-faith="${k}" style="--fc:${f.col}" ${mm < off.cost ? 'disabled' : ''}><span class="n"><span>${faithSym(k, f.col)} ${esc(S.faithName(f, P.age).replace('Religion of the ', '').replace('Religion of ', ''))}</span><span class="c">${off.cost}</span></span><small><span class="dtag" style="background:${f.col};color:#111">${esc(f.tag)}</span> ${esc(f.theme)}</small><small class="fname">${esc(f.rite.n)}</small>${faithLines(f.rite)}</button>`; }).join('');
    return h + '</div>';
  }
  const f = S.FAITHS[P.faith.key], k = 1 + S.FAITH_LV * (b.level - 1);
  h += `<div class="fhead" style="--fc:${f.col}"><b>${faithSym(P.faith.key, f.col)} ${esc(S.faithName(f, P.age))}</b> <span class="dtag" style="background:${f.col};color:#111">${esc(f.tag)}</span><small>${esc(f.theme)}</small>${b.level > 1 ? `<small class="fgood">Level ${b.level}: blessings ${Math.round((k - 1) * 100)}% stronger</small>` : ''}</div>`;
  h += `<div class="mi on fa" style="--fc:${f.col}"><span class="n">✓ ${esc(f.rite.n)}</span>${faithLines(f.rite)}</div>`;
  for (let a = 2; a <= S.MAX_AGE; a++) {
    const list = f.tenets[a], took = P.faith.t[a];
    if (a > P.age) { h += `<small class="mute">Age ${a} opens: ${list.map(x => esc(x.n)).join(', ')}.</small>`; continue; }
    const open = off && off.kind === 'tenet' && off.age === a;
    h += `<div class="mc">Age ${a} tenet${took == null ? ` · choose one of ${list.length === 2 ? 'two' : 'three'}${open ? '' : ' (after the Age ' + (off && off.age) + ' tenet)'}` : ''}</div><div class="faiths">` + list.map((x, i) => {
      if (took === i) return `<div class="mi on fa" style="--fc:${f.col}"><span class="n">✓ ${esc(x.n)}</span>${faithLines(x)}</div>`;
      if (took != null || !open) return `<div class="mi fa off" style="--fc:${f.col}"><span class="n">${esc(x.n)}</span>${faithLines(x)}</div>`;
      return `<button class="mi fa" data-faith="${a}:${i}" style="--fc:${f.col}" ${mm < off.cost ? 'disabled' : ''}><span class="n"><span>${esc(x.n)}</span><span class="c">${off.cost}</span></span>${faithLines(x)}</button>`;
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
ICON.war = '<path d="M3 6l6-2.5L15 6l6-2.5V18l-6 2.5L9 18l-6 2.5z"/><path d="M9 3.5V18M15 6v14.5M5.5 13l1.8-2.5 3.6 3 3.4-4.5 3.7 2.2"/>';
const warSym = (k, col) => `<svg class="fsym" viewBox="0 0 24 24" fill="none" stroke="${col || 'currentColor'}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${WAR_ICON[k] || ICON.war}</svg>`;
const warTag = D => `<span class="dtag" style="background:${D.col};color:#111">${esc(D.tag)}</span>`;
function warPanel(b, P, mm) {
  const off = asMe(() => S.warOffer(g, MEP, b)), up = k => Math.round((k - 1) * 100);
  let h = '<div class="mc">War doctrine of your army</div>';
  if (!b.war) {
    h += `<p class="mute">The first rule of the doctrine you choose works at once.</p><div class="faiths">`;
    return h + off.list.map(k => { const D = S.DOCTRINES[k], wait = (D.from || 1) > P.age;
      return `<button class="mi fa" data-war="${k}" style="--fc:${D.col}" ${wait || mm < off.cost ? 'disabled' : ''}><span class="n"><span>${warSym(k, D.col)} ${esc(D.name.replace(' doctrine', ''))}</span><span class="c">${wait ? 'Age ' + D.from : off.cost}</span></span><small>${warTag(D)} ${esc(D.theme)}</small><small class="fgood"><b>${esc(D.core.n)}.</b> ${esc(S.warText(D.core, S.warK(b, null)))}</small><small>Branches: ${D.paths.map(p => esc(p.n)).join(' · ')}</small></button>`; }).join('') + '</div>';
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
    return `<button class="mi fa" data-war="${open}:${i}" style="--fc:${D.col}" ${mm < off.cost ? 'disabled' : ''}><span class="n"><span>${esc(x.n)}</span><span class="c">${off.cost}</span></span><small class="fgood">${esc(S.warText(x, S.warK(b, i, 1)))}</small><small>${esc(D.paths[i].n)}${n ? `: goes deeper, this branch grows to +${Math.round(n * S.WAR_FOCUS * 100)}%` : ''}</small></button>`; }).join('') + '</div>';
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
// Age row opens the HQ. The header folds the panel down to one line (remembered on this device).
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
    out.push(tmRow({ k: `${name}${stk.length > 1 ? ` <small>×${stk.length}</small>` : ''}`, v: best.t === Infinity ? `building ${Math.floor(best.f * 100)}%` : tmClock(best.t), f: best.f, cls: 'stk', open: b.id,
      tip: `Next ${b.def.strike ? 'launch' : 'raid'} from your ${b.def.name}${marked ? ', on your marked spot' : ', at the target it picks itself'}. Click to open it and aim.` + (P.ratio < 1 ? ` Slowed to ${Math.round(P.ratio * 100)}% by low ${nrg(P.age)}.` : '') }));
  }
  // satellite passes (uplink, augur spire): every 30 s of charge the whole map shows for a while
  const R = g.reveal && g.reveal[ME];
  for (const [flag, label, period, now, what] of [['sat', 'Satellite pass', () => 30, R && R.all, 'whole map'], ['spy', 'Spy report', b => Math.max(16, 40 - 3 * (b.level - 1)), R && R.blds, 'enemy buildings']]) {
    const bs = own.filter(b => b.def[flag]); if (!bs.length) continue;
    let best = null;
    for (const b of bs) { const per = period(b), t = b.cons != null ? Infinity : (per - b.timer) / ratio; if (!best || t < best.t) best = { b, t, f: b.cons != null ? b.cons : b.timer / per }; }
    if (now > 0) out.push(tmRow({ k: label, v: `<span class="live">${what === 'whole map' ? 'map' : 'bases'} seen ${tmClock(now)}</span>`, f: 1, cls: 'sat on', open: best.b.id, tip: `Your ${what} ${what === 'whole map' ? 'is' : 'are'} in view for ${Math.ceil(now)} s more` }));
    else out.push(tmRow({ k: `${label}${bs.length > 1 ? ` <small>×${bs.length}</small>` : ''}`, v: best.t === Infinity ? `building ${Math.floor(best.f * 100)}%` : tmClock(best.t), f: best.f, cls: 'sat', open: best.b.id, tip: `Next ${label.toLowerCase()} from your ${best.b.def.name}: it reveals the ${what}` }));
  }
  // the next Age: researching, or saving up for it (Material and the time it takes at the current income)
  const hq = S.hqOf(g, MEP);
  if (P.research) { const T = S.AGE_TIME[P.age] || 1; out.push(tmRow({ k: `Age ${P.age + 1}`, v: tmClock(P.research), f: 1 - P.research / T, cls: 'age on', open: hq && hq.id, tip: `Advancing to ${eraOf(P.age + 1, P)}` })); }
  else if (P.age < S.MAX_AGE) {
    const cost = S.ageUpCost(g, MEP), have = myMat(), inc = P.income, gap = cost - have;
    out.push(tmRow({ k: `Age ${P.age + 1}`, v: gap <= 0 ? '<span class="live">ready</span>' : inc > 0 ? '~' + tmClock(gap / inc) : '—', f: have / cost, cls: 'age', open: hq && hq.id,
      tip: `${eraOf(P.age + 1, P)}: ${cost} Material. ${gap <= 0 ? 'Click your HQ to advance.' : `${Math.ceil(gap)} more; about ${tmClock(gap / Math.max(0.01, inc))} at your income if you spend nothing.`}` }));
  }
  // a perk offer still open while the battle runs (the first one holds the battle and has its own screen)
  // perks still to buy (the HQ's perk market: two more each Age, a slot left open is kept)
  const pl = S.perkSlots(g, MEP);
  for (const k of S.HERO_KINDS) { const t = S.heroTraining(g, MEP, k); if (t) out.push(tmRow({ k: `${heroSym(k)} ${S.HERO_NAME[k]}`, v: tmClock(t.left), f: 1 - t.left / t.T, cls: 'age on', open: 'units', tip: `${S.UNITS[t.key].name} is training at your HQ. Click (or press H) to open the unit shop` })); } // heroes training at the HQ (GEP 2026-12-21)
  if (pl > 0) out.push(tmRow({ k: 'Perks to buy', v: `${pl}<small>/${S.PERKS_PER_AGE * P.age}</small>`, f: 1 - pl / (S.PERKS_PER_AGE * P.age), cls: 'perk', open: 'perks', tip: `You can buy ${pl} more ${pl === 1 ? 'perk' : 'perks'} (a slot left open is kept for later Ages). Click (or press P) to open the perk market` }));
  return out;
}
function tmStats(P) {
  const out = [];
  const n = S.armyOf(g, MEP, MYK), cap = S.unitCap(g, MEP, MYK), solo = !g.cmdrs || g.cmdrs.filter(c => c.side === ME).length < 2; // my own units against my own cap: allies have theirs
  out.push(tmRow({ k: 'Units', v: `${n}<small>/${cap}</small>`, f: n / cap, cls: n >= cap ? 'cap low' : 'cap',
    tip: (n >= cap ? 'At your unit cap: your buildings wait until your units fall' : `Your units on the field; at ${cap} your buildings stop sending more`) + (solo ? '' : '. Every player has a cap of their own: your allies\' units never count against yours') }));
  out.push(tmRow({ k: 'Kills · lost', v: `${P.kills}<small> · </small>${P.lost}`, tip: `Enemy units your side has killed, and units your side has lost` }));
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
const EA_MAX = 4; // counter rows at most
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
// a plain pie: slices in class order from twelve o'clock, a thin gap of the panel's colour between them
function eaPie(parts) {
  const R = 30, C = 32, pt = a => `${(C + R * Math.cos(a)).toFixed(2)} ${(C + R * Math.sin(a)).toFixed(2)}`;
  let a = -Math.PI / 2, h = '';
  if (parts.length === 1) h = `<circle cx="${C}" cy="${C}" r="${R}" fill="${parts[0].col}" data-c="${parts[0].c}"/>`;
  else for (const p of parts) {
    const b = a + p.f * Math.PI * 2;
    h += `<path d="M${C} ${C}L${pt(a)}A${R} ${R} 0 ${p.f > 0.5 ? 1 : 0} 1 ${pt(b)}Z" fill="${p.col}" data-c="${p.c}"/>`;
    a = b;
  }
  return `<svg class="ea-pie" viewBox="0 0 64 64" width="64" height="64" role="img" aria-label="${esc(parts.map(p => `${p.name} ${p.p}%`).join(', '))}">${h}</svg>`;
}
function eaBody(snap) {
  const known = EA_CLS.filter(c => snap.cls[c]), extra = Object.keys(snap.cls).filter(c => !EA_CLS.includes(c)).sort(), order = [...known, ...extra];
  const pc = eaPct(order.map(c => snap.cls[c].v)), tot = order.reduce((a, c) => a + snap.cls[c].v, 0) || 1;
  const parts = order.map((c, i) => ({ c, name: EA_NAME[c] || S.CLS[c] || c, col: EA_COL[c] || EA_OTHER, p: pc[i], f: snap.cls[c].v / tot }));
  const who = c => Object.entries(snap.cls[c].n).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ×${n}`).join(' · ');
  const leg = parts.map(p => `<div class="er" data-c="${p.c}" title="${esc(p.name + ': ' + who(p.c))}"><i style="background:${p.col}"></i><span class="ek">${esc(p.name)}</span><b class="mono">${p.p}%</b></div>`).join('');
  const picks = snap.picks.length ? `<div class="ea-st">Counter</div>` + snap.picks.map(x => `<div class="cr${place === x.k ? ' on' : ''}" data-ea="${x.k}" title="${esc(S.BUILDINGS[x.k].name)}"><span class="ek">${esc(x.name)}</span><b class="mono">${x.p}%</b><span class="tb"><i style="width:${x.p}%"></i></span></div>`).join('') : '';
  return `<div class="ea-mix">${eaPie(parts)}<div class="ea-leg">${leg}</div></div>${picks}`;
}
// Where it goes: straight under the timers; if it would run into the minimap or the build bar, only its header shows.
function eaPlace() {
  if (mvPlace('foes')) return innerHeight; // where the player put it
  const tm = mvBox('timers'), top = tm ? tm.bottom + 6 : topBottom();
  eaBox.style.top = Math.round(top) + 'px';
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
let testMap = 'coast', testAge = 1, trAsk = null; // trAsk: the earlier Age pressed once, { age, t }
const testNote = coast => coast
  ? 'It counters what you send with defenses, sea defenses on its shore too, rebuilds at once and follows your Age. A wall that cannot fall stands across the middle, on land and across the sea: your units and ships stop there and attack it. Drop it to send them at the base. K clears your units off the field. Pick the Age to test in the panel on the left.'
  : 'It counters what you send with defenses, rebuilds at once and follows your Age. A wall that cannot fall stands across the middle: your units stop there and attack it. Drop it to send them at the base. K clears your units off the field. Pick the Age to test in the panel on the left.';
const trBox = document.createElement('div'); trBox.id = 'testroom'; trBox.className = 'slate'; trBox.hidden = true; trBox.setAttribute('aria-label', 'Test room'); document.body.appendChild(trBox);
function testAct(f, a) { act(f, a || [], r => { if (typeof r === 'string') toast(r); trRender(true); }); }
const trMine = () => g.buildings.filter(b => b.alive && b.pl === MEP && !b.hq);
const trAsked = a => !!(trAsk && trAsk.age === a && performance.now() - trAsk.t < SELL_ARM);
function trPick(a) { // an Age button
  const P = g.players[MEP];
  if (a === P.age) { trAsk = null; trRender(true); return; }
  if (a > P.age) { trAsk = null; testAge = a; testAct('testAge', [a]); return; }
  if (trMine().length && !trAsked(a)) { trAsk = { age: a, t: performance.now() }; trRender(true); return; }
  trAsk = null; testAge = a;
  newMatch(false, g.mapKind, { age: a, wall: g.test.wall, mat: P.mat + trMine().reduce((v, b) => v + (b.paid || 0), 0), seed: matchSeed, races: g.players.map(Q => Q.race) });
  setPaused(false); trRender(true);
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
  const m = e.target.closest('[data-map]'); if (m && g && g.test) { testMap = m.dataset.map; testAge = g.players[MEP].age; newMatch(false, testMap, true); setPaused(false); return; } // the other map: a new test room, in the same Age
  const ag = e.target.closest('[data-tage]'); if (ag && g && g.test) { trPick(+ag.dataset.tage); return; }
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
const SU = { g: null, pl: -1, els: new Map(), over: false, press: -1e9, aside: false, placed: false }; // els: building id -> its row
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
  if (o.key !== r.b.key) { o.key = r.b.key; o.i.innerHTML = icon(iconKey(d), AGE_COL[d.age]); o.n.textContent = d.name; } // (it can move to a new Age)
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
// building up, the cheapest first (the lowest level), with the same order as its own panel's button ('refit'). Made for fast
// clicking: a row and its button are the same elements for as long as the row stands, so a redraw never eats a press; an online
// order still on its way counts as done, so the next click takes the next building; and while the pointer is on the menu, or a
// press was under AU_HOLD ago, the menu does not move, no row leaves and none is put in between, so the button under the
// pointer stays the one you meant. Only kinds with a building that can go up now have a row (GEP 2026-12-24: "only the buildings
// that can be upgraded"): one whose buildings are all moving up, still being built or gaining a level leaves the list, and comes
// back when one of them can go. Nothing to upgrade: no menu. It folds to its header (remembered on this device) and gives no
// orders of its own kind, so online games stay in step.
const AU_HOLD = 1500, AU_SENT = 3000; // ms: rows stay put after a press; an online order without an answer is given up
let auFold = false; try { auFold = localStorage.getItem('lf.ageups') === '0'; } catch (e) { /* storage blocked: start open */ }
const AU = { g: null, pl: -1, els: new Map(), sent: new Map(), over: false, press: -1e9, aside: false, placed: false }; // els: kind -> its row; sent: building id -> { c: price, t: when }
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
  const n = r ? r.ready.length : 0, c = n ? r.ready[0][0] : 0, to = r && S.BUILDINGS[r.to];
  auSay(o.n, 'textContent', '× ' + n); o.el.classList.toggle('none', !n);
  auSay(o.sub, 'textContent', !r ? 'All upgraded' : r.going ? `${r.going} upgrading${r.left ? `, ${Math.ceil(r.left)}s` : ''}` : n ? 'to ' + to.name : r.cons ? `${r.cons} still being built` : `${r.lv} gaining a level`);
  o.sub.classList.toggle('go', !!(r && r.going));
  auSay(o.c, 'textContent', n ? nfmt(c) : r ? '–' : '✓');
  auSay(o.btn, 'disabled', !n || mat < c);
  auSay(o.btn, 'title', !n ? '' : `Upgrade one ${S.BUILDINGS[k].name} to ${to.name} (Age ${to.age}) for ${nfmt(c)} Material${mat < c ? `: ${nfmt(Math.ceil(c - mat))} short` : ''}. Every click upgrades one more, the cheapest first; each keeps its level and works on meanwhile`);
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
  const floor = (bb ? bb.top : innerHeight) - 8, w = el.offsetWidth, need = fold ? 26 : Math.min(150, 30 + M.els.size * 38); // (its header and up to three rows)
  const under = l => { let t = bar; for (const q of over) if (q && q.left < l + w && q.right > l) t = Math.max(t, q.bottom + 8); return Math.round(t); }; // below whatever of those stands in this column
  let left = 12, top = under(left), room = (sp ? sp.top - 8 : floor) - top, head = fold;
  if (sp && room < need) { left = Math.round(sp.right + 8); top = under(left); room = floor - top; head = true;
    if (gd && room < 26) { // a very low window: past the guide, clear of what stands on the right; no room there either: it waits unseen
      left = Math.round(Math.max(sp.right, gd.right) + 8); over.push(...['timers', 'foes'].map(mvBox)); top = under(left); room = left + w > innerWidth - 4 ? 0 : floor - top;
    } }
  else if (gd && room < need && gd.right + 8 + w < innerWidth - 230) { const l = Math.round(gd.right + 8), t = under(l); if (floor - t > room) { left = l; top = t; room = floor - t; } }
  M.aside = head && !fold; el.style.visibility = head && sp && room < 26 ? 'hidden' : '';
  el.style.left = left === 12 ? '' : left + 'px'; el.style.top = top + 'px'; el.style.maxHeight = Math.max(26, Math.floor(room)) + 'px';
  el.classList.toggle('tight', head || room < Math.min(need, 80)); // (no room for a row and a half: its header alone)
}
const auPlace = now => leftPlace(auBox, AU, auFold, ['testroom', 'guide', 'supups'], now);
function auUp(k) { // one more of this kind moves up
  const r = auScan().find(x => x.k === k), q = r && r.ready[0]; if (!q) return;
  if (NET()) AU.sent.set(q[1].id, { c: q[0], t: performance.now() });
  act('refit', [q[1].id], e => { AU.sent.delete(q[1].id); if (typeof e === 'string') toast(e); auRender(); if (menu && !pressing) renderMenu(); });
}
auBox.addEventListener('pointerenter', e => { AU.over = e.pointerType !== 'touch'; });
auBox.addEventListener('pointerleave', () => { AU.over = false; });
auBox.addEventListener('pointerdown', () => { AU.press = performance.now(); });
addEventListener('resize', () => { AU.over = false; AU.press = -1e9; }); // another window size: its place is worked out anew, whatever the pointer does
auBox.addEventListener('click', e => {
  if (!g) return; AU.press = performance.now();
  if (e.target.closest('[data-aufold]')) { if (AU.aside) { sel = null; closeMenu(); gdPlace(); suPlace(true); auPlace(true); auRender(); return; } auFold = !auFold; try { localStorage.setItem('lf.ageups', auFold ? '0' : '1'); } catch (er) { /* ignore */ } auPlace(true); auRender(); return; }
  const b = e.target.closest('[data-au]'); if (b) { auUp(b.dataset.au); auRender(); }
});
if (window.ResizeObserver) { const o = new ResizeObserver(auPlace); for (const id of ['guide', 'selpanel', 'topbar', 'buildbar', 'testroom', 'supups']) o.observe($(id)); } // at once when a panel opens or grows (after gdPlace: it watches them too)
setInterval(() => { if (g) auRender(); }, 250);

// ---------- strike alerts ----------
let alertEl = null, alertT = 0;
function showAlert(e) {
  if (g.mode !== 'match') return;
  if (!alertEl) { alertEl = document.createElement('div'); alertEl.className = 'alert'; alertEl.setAttribute('role', 'status'); document.body.appendChild(alertEl); }
  alertEl.textContent = e.own != null ? (e.side !== ME ? e.foe : e.pl != null && e.pl !== MEP ? e.ally || e.own : e.own) : e.text; // (island map: an ally's news)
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
// there. N hides it and brings it back (remembered on this device; M is the sound's mute key).
// GEP 2026-12-23: "the minimap is larger, is on the right side, the guide is on the left, the minimap extends from the building
// interface to the end of the screen on the right, and is not higher than the building interface bar". So its frame runs from
// the build bar to the right-hand margin, level with the bar's foot and never taller than the bar. The map fills the frame: it
// may be drawn up to MM_FIT wider or taller than its true shape, and in a wider frame still, the sea at its two ends runs on.
// When the bar in the middle of the window leaves less than the map needs at full height, the bar moves left (barFit).
// Pings: mmPing({ x, y, kind, text }) rings a spot on the minimap and shows a one-line caption on it (a click on the caption
// looks there). Two news so far: an enemy strike building scouted (strikeWatch above calls mmPing) and an enemy commander
// from the HQ sighted (champion or warlord; MM_RULES). To ping something new, add a rule to MM_RULES: it is checked four
// times a second and returns what my side sees now, each with a key; a key is pinged once per match.
// Only this browser draws it: nothing goes to the battle, so online games stay in step.
const MM_GROUND = [ // per terrain cell type (terrain.js): rgb, muted so the dots stand out
  [84, 94, 64], [44, 66, 40], [130, 106, 76], [98, 90, 72], [108, 108, 100], [52, 98, 126], [112, 102, 76], [76, 78, 56], // open, woods, house, ruin, rocks, pond, field wall, felled woods
  [138, 138, 130], [36, 70, 106], [76, 124, 138], [22, 46, 72], [92, 76, 52]]; // mountain, deep water, shallows, sea, (mud)
const MM_SIDE = [[92, 160, 240], [240, 96, 72]]; // blue and red, a shade lighter than COL so a dot reads on dark ground
const MM_KIND = { strike: '#ff6a4a', champion: '#ffd35c', info: '#9cd2ff' }; // ping colours
const MM_PAD = 3, MM_EDGE = MM_PAD * 2 + 2, MM_GAP = 8, MM_FIT = 1.25; // MM_EDGE: padding and border of the frame, MM_GAP: between the bar and the frame
let mmOn = true; try { mmOn = localStorage.getItem('lf.minimap') !== '0'; } catch (e) { /* storage blocked: on for this visit */ }
const mmBox = document.createElement('div'); mmBox.id = 'minimap'; mmBox.className = 'slate'; mmBox.hidden = true;
mmBox.setAttribute('aria-label', 'Minimap'); mmBox.title = 'Minimap: click or drag to look there · N hides it';
mmBox.innerHTML = '<canvas></canvas><i class="mm-grip"></i><div class="mm-cap" role="status"></div>';
document.body.appendChild(mmBox);
const mmCv = mmBox.querySelector('canvas'), mmCtx = mmCv.getContext('2d'), mmCap = mmBox.querySelector('.mm-cap');
const MM = { w: 0, h: 0, mx: 0, mw: 0, z: 1, dpr: 1, // w, h: the picture; mx, mw: where the map starts in it and how wide it is; z: how big its marks are
  g: null, ver: -1, ground: null, fog: null, fogAt: 0, pings: [], told: new Set(), toldG: null, cap: null, capT: 0, drawAt: 0, drag: false };
// map spot <-> minimap pixel (in canvas pixels). Turned like the 3D view: on the right-hand side (ME 1) the map is upside down.
const mmX = x => (MM.mx + (ME ? S.W - x : x) * MM.mw / S.W) * MM.dpr, mmY = y => (ME ? S.H - y : y) * MM.h * MM.dpr / S.H;
const mmShown = () => !!(mmOn && g && g.mode === 'match' && started && !$('topbar').hidden && $('screen').hidden && !$('buildbar').hidden);

// The room the build bar leaves at its right for the minimap, gap included (barFit asks): the map's true shape at the bar's full
// height. A narrow window: what the bar's own width leaves, down to a least size; past that the bar gives way. 0 with no minimap.
function mmRoom(vw, tall) { // tall: the bar's height
  if (!mmShown() || vw < 640) return 0;
  const full = (Math.max(60, tall) - MM_EDGE) * S.W / S.H + MM_EDGE, least = Math.max(150, Math.min(220, vw * 0.18));
  return Math.round(Math.max(least, Math.min(full, vw - 24 - MM_GAP - BAR.want))) + MM_GAP;
}
// Size and place it: from the build bar to the right-hand margin. Runs 4x a second. The bar comes first (barFit keeps it one
// size all match and leaves mmRoom), so it is told when the minimap comes or goes, or when it needs other room (a new map).
function mmLayout() {
  const bb = $('buildbar'), vw = document.documentElement.clientWidth, need = mmRoom(vw, bb.offsetHeight);
  if (need !== BAR.mm || mmBox.hidden === !!need) { mmBox.hidden = !need; barFit(); }
  if (!need) return false;
  const box = Math.floor(vw - 12 - MM_GAP - bb.getBoundingClientRect().right), w = Math.max(60, box - MM_EDGE), tall = Math.max(40, bb.offsetHeight - MM_EDGE);
  const h = Math.round(Math.min(tall, w * S.H / S.W * MM_FIT)), mw = Math.round(Math.min(w, h * S.W / S.H * MM_FIT)), dpr = Math.min(2, window.devicePixelRatio || 1);
  if (w !== MM.w || h !== MM.h || mw !== MM.mw || dpr !== MM.dpr) {
    MM.w = w; MM.h = h; MM.mw = mw; MM.mx = (w - mw) / 2; MM.z = Math.max(1, Math.min(1.4, mw / 300)); MM.dpr = dpr; MM.fogAt = MM.drawAt = 0;
    mmCv.style.width = w + 'px'; mmCv.style.height = h + 'px'; mmCv.width = Math.round(w * dpr); mmCv.height = Math.round(h * dpr);
  }
  return true;
}

// The ground, drawn once per map (and again when it changes: houses fall, woods are felled): terrain cells shaded by height,
// and each base's build area tinted in its side's colour.
function mmGround() {
  const map = g.map; MM.g = g; MM.ver = map ? map.ver : 0;
  const K = 2, cw = 8, nx = map ? map.nx : Math.ceil(S.W / cw), ny = map ? map.ny : Math.ceil(S.H / cw);
  const cells = document.createElement('canvas'); cells.width = nx; cells.height = ny;
  const cx = cells.getContext('2d'), img = cx.createImageData(nx, ny), d = img.data;
  for (let i = 0; i < nx * ny; i++) {
    const t = map ? map.type[i] : 0, c = MM_GROUND[t] || MM_GROUND[0], y = ((i / nx) | 0) * cw + cw / 2;
    let k = 1 + (map && t !== 8 && t !== 11 ? Math.min(0.28, Math.max(0, map.hgt[i]) / 50) : 0); // hills a little lighter
    if (map && map.roll && t !== 11) { const n = nx * ny, l = map.hgt[i ? i - 1 : i], u = map.hgt[i >= nx ? i - nx : i], r = map.hgt[i < n - 1 ? i + 1 : i], b = map.hgt[i < n - nx ? i + nx : i]; k += Math.max(-0.4, Math.min(0.4, (Math.min(9, Math.max(-9, r - l)) + Math.min(9, Math.max(-9, b - u))) * (t === 8 ? 0.022 : 0.07))); } // lit from the top left, so swells, hills and cliffs stand out
    if (y < S.TOP || y > S.BOT) k *= 0.55; // past the lane's edge
    d[i * 4] = Math.min(255, c[0] * k); d[i * 4 + 1] = Math.min(255, c[1] * k); d[i * 4 + 2] = Math.min(255, c[2] * k); d[i * 4 + 3] = 255;
  }
  cx.putImageData(img, 0, 0);
  const cv2 = MM.ground || document.createElement('canvas'); cv2.width = nx * K; cv2.height = ny * K;
  const c = cv2.getContext('2d'), k = K / cw;
  c.imageSmoothingEnabled = true; c.drawImage(cells, 0, 0, nx * K, ny * K);
  for (const P of g.players) { // each base's building land: from the back of the base out to the build line, across its rows, and the wall ground in front of it
    const m = S.homeMid(g, { pl: P.id }), hh = S.LANE_H / 2 - S.TOP + 4, x0 = P.side ? S.W - S.BUILD_X : S.LAND_X, y0 = m - hh, w = S.BUILD_X - S.LAND_X, h = 2 * hh;
    const s = MM_SIDE[P.side]; c.fillStyle = `rgba(${s},.14)`; c.strokeStyle = `rgba(${s},.45)`; c.lineWidth = 1;
    c.fillRect(x0 * k, y0 * k, w * k, h * k); c.strokeRect(x0 * k + 0.5, y0 * k + 0.5, w * k - 1, h * k - 1);
    const fw = S.FRONT_X - S.BUILD_X; c.fillStyle = `rgba(${s},.34)`; c.fillRect((P.side ? S.W - S.FRONT_X : S.BUILD_X) * k, y0 * k, fw * k, h * k);
  }
  MM.ground = cv2;
}

// What my side does not see right now, shaded: a dark sheet with my units' and buildings' sight cut out (and my watch posts'
// strip). The whole map is clear while a satellite pass shows it, or with no fog at all.
function mmFog() {
  const W = mmCv.width, H = mmCv.height;
  if (!MM.fog) MM.fog = document.createElement('canvas');
  const f = MM.fog; if (f.width !== W || f.height !== H) { f.width = W; f.height = H; }
  const c = f.getContext('2d'), kx = MM.mw * MM.dpr / S.W, ky = MM.h * MM.dpr / S.H;
  c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, W, H);
  if (!g.fog || (g.reveal && g.reveal[ME] && g.reveal[ME].all > 0)) return;
  c.fillStyle = 'rgba(6,8,7,.52)'; c.fillRect(0, 0, W, H);
  c.globalCompositeOperation = 'destination-out'; c.fillStyle = '#000'; c.beginPath();
  const wx = S.watchOf(g, ME); if (wx > 0) { c.rect(0, 0, mmX(ME ? S.W - wx : wx), H); } // (from my end of the picture)
  for (const list of [g.units, g.buildings]) for (const o of list) {
    if (!o.alive || o.side !== ME) continue;
    const r = S.sightOf(o), x = mmX(o.x), y = mmY(o.y); if (!(r > 0) || x !== x) continue;
    c.moveTo(x + r * kx, y); c.ellipse(x, y, r * kx, r * ky, 0, 0, Math.PI * 2);
  }
  c.fill();
}

// The patch of ground the camera shows, as an outline: the four corners of the screen picked onto the ground (a corner above
// the horizon, with the camera tipped low, is taken a little lower down the screen).
function mmCamera(c) {
  if (!V3) return;
  const pk = (sx, sy) => { for (let f = 0; f <= 0.6; f += 0.1) { const p = View3D.pick(sx, sy + CH * f * (sy ? -1 : 1), 0); if (p) return p; } return null; };
  const q = [pk(0, 0), pk(CW, 0), pk(CW, CH), pk(0, CH)];
  if (q.some(p => !p)) return;
  const cl = (v, m) => Math.max(-m * 0.3, Math.min(m * 1.3, v));
  c.save(); c.beginPath(); c.rect(0, 0, mmCv.width, mmCv.height); c.clip();
  c.beginPath(); q.forEach((p, i) => { const x = mmX(cl(p.x, S.W)), y = mmY(cl(p.y, S.H)); i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.closePath();
  c.fillStyle = 'rgba(255,248,225,.1)'; c.fill(); c.lineWidth = Math.max(1, MM.dpr); c.strokeStyle = 'rgba(255,248,225,.85)'; c.stroke();
  c.restore();
}

function mmDraw(now) {
  if (MM.g !== g || !MM.ground || MM.ver !== (g.map ? g.map.ver : 0)) mmGround();
  if (now - MM.fogAt > 150 || now < MM.fogAt) { MM.fogAt = now; mmFog(); }
  const c = mmCtx, W = mmCv.width, H = mmCv.height, d = MM.dpr, m = d * MM.z, TAU = Math.PI * 2; // m: the marks grow a little with the map
  c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.clearRect(0, 0, W, H);
  c.save(); if (ME) { c.translate(W, H); c.scale(-1, -1); } c.imageSmoothingEnabled = true;
  const x0 = Math.round(MM.mx * d), gr = MM.ground; c.drawImage(gr, x0, 0, W - 2 * x0, H);
  if (x0 > 0) { c.drawImage(gr, 0, 0, 1, gr.height, 0, 0, x0, H); c.drawImage(gr, gr.width - 1, 0, 1, gr.height, W - x0, 0, x0, H); } // past the map's ends the sea runs on
  c.restore();
  c.drawImage(MM.fog, 0, 0);
  // buildings: squares (the HQ a big one); an enemy building out of sight is drawn hollow where my side last saw it
  const memo = g.seen && g.seen[ME], sq = (o, ghost) => {
    const def = o.def || {}, s = (o.hq ? 6 : def.cat === 'wall' ? 2 : def.cat === 'mine' ? 0 : 3.2) * m; if (!s) return;
    const x = mmX(o.x), y = mmY(o.y), col = MM_SIDE[o.side] || MM_SIDE[1];
    if (ghost) { c.strokeStyle = `rgba(${col},.75)`; c.lineWidth = d; c.strokeRect(x - s / 2 + d / 2, y - s / 2 + d / 2, s - d, s - d); return; }
    c.fillStyle = `rgba(${col},${o.cons != null ? 0.5 : 1})`; c.fillRect(x - s / 2, y - s / 2, s, s);
    if (o.hq) { c.strokeStyle = 'rgba(255,240,200,.9)'; c.lineWidth = d; c.strokeRect(x - s / 2 - d / 2, y - s / 2 - d / 2, s + d, s + d); }
  };
  const live = new Map();
  const drawn = MM.drawn = { units: [], blds: [], ghosts: [] };
  for (const b of g.buildings) { if (!b.alive) continue; live.set(b.id, b); if (seeable(b)) { sq(b, false); drawn.blds.push(b.id); } }
  if (g.fog && memo) for (const [id, m] of memo) { const b = live.get(id); if (!b || !S.visible(g, ME, b)) { sq(m, true); drawn.ghosts.push(id); } }
  // units: dots in their side's colour, aircraft a shade lighter; a commander from the HQ is a big dot with a gold ring
  const big = [];
  for (const side of [0, 1]) for (const air of [false, true]) {
    const col = MM_SIDE[side]; c.fillStyle = air ? `rgb(${col.map(v => Math.round(v + (255 - v) * 0.45))})` : `rgb(${col})`; c.beginPath();
    for (const u of g.units) {
      if (!u.alive || u.side !== side || !!u.def.fly !== air || !seeable(u)) continue;
      drawn.units.push(u.id);
      if (u.def.commander) { big.push(u); continue; }
      const r = (u.cls === 'arm' || u.cls === 'veh' ? 1.5 : 1.15) * m, x = mmX(u.x), y = mmY(u.y);
      c.moveTo(x + r, y); c.arc(x, y, r, 0, TAU);
    }
    c.fill();
  }
  for (const u of big) { const x = mmX(u.x), y = mmY(u.y), r = 2.6 * m; c.fillStyle = `rgb(${MM_SIDE[u.side]})`; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); c.strokeStyle = '#ffd35c'; c.lineWidth = 1.2 * d; c.beginPath(); c.arc(x, y, r + 1.4 * d, 0, TAU); c.stroke(); }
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
const mmProbe = () => ({ shown: !mmBox.hidden, w: MM.w, h: MM.h, mx: MM.mx, mw: MM.mw, drawn: MM.drawn, pings: MM.pings.map(p => ({ x: p.x, y: p.y, kind: p.kind, text: p.text })), cap: MM.cap ? MM.cap.text : null, draw: () => { if (g && !mmBox.hidden && MM.w) mmDraw(performance.now()); } });
function mmLoop(now) {
  requestAnimationFrame(mmLoop);
  if (mmBox.hidden || document.hidden || !g || now - MM.drawAt < 66) return; // about 15 pictures a second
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
document.addEventListener('keydown', e => {
  if (keyOf(e) !== 'n' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || (e.target.closest && e.target.closest('input,select,textarea'))) return;
  if (!g || g.mode !== 'match' || !$('screen').hidden) return;
  mmOn = !mmOn; try { localStorage.setItem('lf.minimap', mmOn ? '1' : '0'); } catch (er) { /* storage blocked */ }
  mmLayout(); toast(mmOn ? 'Minimap on' : 'Minimap off · N brings it back');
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
  document.querySelectorAll('[data-gfx]').forEach(b => { if (b.textContent !== t) b.textContent = t; });
}
// Shake button (title screen): whether explosions and the hardest hits shake the camera (GEP 2026-12-26 asked for "No extra screen shake" and
// for a little of it by how hard a hit is: what there is can be turned off)
let shaky = true; try { shaky = localStorage.getItem('lf.shake') !== '0'; } catch (e) { /* storage blocked: on */ }
function shakeLabel() { document.querySelectorAll('[data-shake]').forEach(b => { b.textContent = CALM ? 'Shake: Off (your system)' : shaky ? 'Shake: On' : 'Shake: Off'; }); }
// A full-screen cover (title screen, online lobby, sandbox list) all but hides the battle behind it: that battle is
// then drawn at the lowest graphics level a few times a second, which leaves a slow computer free for the menus (GEP
// 2026-12-17: a friend's computer lagged before even joining the lobby).
const COVERS = ['screen', 'online', 'codex'], COVER_EVERY = 0.2; // (the perk market leaves the battle in view)
let covered = false, coverDt = 0, coverFx = 0, lastRaw = 0; // lastRaw: the real time of the last frame (Auto graphics watches it)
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
    const raw = Math.min(1, (ts - last) / 1000 || 0), dt = Math.min(0.1, raw); last = ts;
    const simDt = guard('battle', simFrame, dt) || 0;
    guard('effects', eventFrame, simDt);
    lastDt = dt; lastFx = simDt; lastRaw = raw;
    guard('picture', drawFrame, dt, simDt);
    if (!simDt && !isPaused()) guard('battle', () => S.Terrain.ahead(g)); // (a frame with no step in it: the ground's next piece of work, beside the battle)
    uiT -= raw; // real time: the countdowns keep up when frames are slow
    if (uiT <= 0) { uiT = 0.25; guard('panels', panelFrame); }
    if (!covered) JU('frame', dt, { g, mep: MEP, place, ghost }); // (after the panels: it rolls the Material number they wrote)
  } finally { requestAnimationFrame(frame); } // (last: three.js clears its counters in a callback of its own, which has to stay ahead of this one)
}
function simFrame(dt) { // -> seconds of battle played
  let simDt = 0;
  if (NET()) { const t0 = g.t; Net.frame(dt); simDt = isPaused() ? 0 : g.winner || g.result ? dt : Math.max(0, Math.min(0.25, g.t - t0)); } // online: the host's ticks drive the battle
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
LF.bars = { actOf, barH, starsOf, starR, starH }; // the checks of the bars and stars over buildings (activity-bars.js, stars.js)
LF.faults = FAULTS; // what the frame loop caught (soak.js)
LF.topBar = { draw: hud, now: () => ({ rows: TOP.rows, h: [...TOP.h], top: topBottom() }) }; // the top bar's check (top-bar.js)
LF.minimap = mmProbe; // the minimap's check
LF.strikeMarks = () => aimMarks(); // the strike marks on the map now (strike-marks.js)
LF.ageUps = () => ({ scan: auScan(), sent: AU.sent.size, over: AU.over }); // the Age upgrades menu's check
LF.keyOf = keyOf; // which letter a key is: the sound's M key (next/audio.js)
// A battle runs behind the title screen; New match starts a fresh one.
newMatch(true); started = false; showHud(false); $('screen').hidden = false; $('resumeB').hidden = true;
if (V3 && View3D.gpu().soft && $('gfxNote')) { $('gfxNote').hidden = false; $('gfxNote').textContent = "This browser is drawing the game without your graphics card, so it will run slowly. Turn on graphics acceleration in the browser's settings (Chrome and Edge: Settings > System > Use graphics acceleration when available), restart the browser and open the game again."; }
gfxLabel(); shakeLabel(); mvLabel();
if (window.ResizeObserver) { const o = new ResizeObserver(q => { for (const x of q) if (x.target.id === 'topbar') { for (const id of MV_IDS) mvPlace(id); } else mvPlace(x.target.id); }); for (const id of ['topbar', ...MV_IDS]) o.observe($(id)); } // a moved panel that opens or grows stays inside the window
requestAnimationFrame(frame);
}
