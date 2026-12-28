/* Lanefront online: play with friends in the browser, the way the TD game (Ages of the Crown) does it.
   One player hosts and gets a room code; friends join with it or with the invite link. Browsers connect directly (WebRTC through
   PeerJS; the free PeerJS server only introduces them). Every browser runs the same battle in lockstep: the host numbers the
   simulation ticks and relays everyone's orders for each tick, so every browser runs the same orders on the same tick. Every half
   second the host adds a checksum; a browser that drifted asks for a snapshot of the whole battle and carries on from there.
   The same lobby sets up offline matches against AIs too (no network). Needs sim.js, lockstep.js and ui.js (window.LF). */
(function () {
'use strict';
const S = window.Sim, L = window.Lockstep;
const $ = id => document.getElementById(id);
const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const VER = 'lanefront-net-1/' + L.VERSION;
const PEER_URLS = ['vendor/peerjs.min.js', 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js', 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js'];
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
// Every player has their own base, Age and Material (GEP 2026-12-21), and the biggest map has two bases a side, so a team takes
// at most two seats, people or AIs (GEP's pick the same day: "Up to 2v2 for now"; bigger teams wait for a map with more bases).
const MAX_HUMANS = 4, MAX_TEAM = 2, TICK = 1 / 30, HASH_EVERY = 15;
// heartbeat: guests ping every 2 s; the host drops a guest it has not heard from in 9 s, a guest gives up on a host after 12 s.
// While the browser still holds the connection itself open, a quiet player is busy rather than gone (a slow computer can
// freeze for seconds on the first frame of a new map) and gets 45 s.
const PING_EVERY = 2000, DROP_AFTER = 9000, HOST_LOST_AFTER = 12000, BUSY_LIMIT = 45000, FROZE_AFTER = 2000;
// A guest tells the host how far it has got (ACK_EVERY ms); the host runs at most LEAD ticks past the slowest guest that is still
// answering (an answer in the last ACK_STALE ms), so a slow computer slows the battle down a little for everyone instead of
// falling further and further behind (GEP 2026-12-17: a friend lagged a lot while the host ran smoothly). A guest that is behind
// catches up within CATCH_MS of simulation a frame, so its picture keeps moving meanwhile.
const ACK_EVERY = 100, LEAD = 36, ACK_STALE = 3000, CATCH_MS = 24;
const TEAM = ['Blue team', 'Red team'], AG = S.agents, IMPS = AG ? AG.DIFFS : [], DIFFS = ['easy', 'normal', 'hard', 'expert', ...IMPS],
  DIFF_NAME = Object.assign({ easy: 'Easy', normal: 'Normal', hard: 'Hard', expert: 'Expert' }, Object.fromEntries(IMPS.map(d => [d, AG.nameOf(d)]))); // Impossible: an agent of the doctrine tournament (agents.js)
const dry = (d, map) => !!AG && AG.needsSea(d) && !(S.MAPS[map] || {}).sea; // the Naval one on a map without a sea
// races (GEP 2026-12-18): every seat picks one; a player's base plays its first commander's race. Random is drawn by the match.
const RACE_LIST = ['human', 'orc', 'elf', 'dwarf', 'random'], RACE_NAME = { human: 'Humanity', orc: 'Orcs', elf: 'Elves', dwarf: 'Dwarves', random: 'Random' };
const okRace = v => RACE_LIST.includes(v) ? v : null;
function myRace() { try { return okRace(localStorage.getItem('lf.race')) || 'human'; } catch (e) { return 'human'; } }
const store = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } };
const load = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const randCode = n => Array.from({ length: n }, () => CODE_CHARS[(Math.random() * CODE_CHARS.length) | 0]).join('');
const N = {
  pid: load('lf_pid') || randCode(12), name: (load('lf_name') || '').slice(0, 14),
  on: false, host: false, local: false, peer: null, conn: null, conns: [], code: '', status: '',
  seats: [], lobby: null, // the host's seats; a guest's copy of the last lobby message
  playing: false, game: null, cfg: null, seat: -1, tick: 0, queue: [], out: null, inq: [], expect: new Map(), acc: 0, due: 0,
  awaitSnap: false, snapReq: new Set(), q: 0, cbs: new Map(), desyncs: 0, snaps: 0, ping: 0, open: false, back: false, held: 0, waitFor: '', slowName: ''
};
store('lf_pid', N.pid);

// ---------- transport (PeerJS) ----------
const peerCtor = () => window.FakePeer || (window.Peer && (window.Peer.Peer || window.Peer)) || (window.peerjs && (window.peerjs.Peer || window.peerjs.default));
function loadPeer() {
  const P = peerCtor(); if (P) return Promise.resolve(P);
  return new Promise((res, rej) => {
    let i = 0;
    const next = () => {
      if (i >= PEER_URLS.length) return rej(new Error('Could not load the networking library. Check your internet connection.'));
      const s = document.createElement('script'); s.src = PEER_URLS[i++]; s.crossOrigin = 'anonymous';
      s.onload = () => { const P = peerCtor(); if (P) res(P); else next(); }; s.onerror = next; document.head.appendChild(s);
    };
    next();
  });
}
// ?peerhost=host:port (and peerpath, peersecure=1) points at your own PeerJS server, e.g. for testing on one machine
function peerOpts() {
  const q = new URLSearchParams(location.search), h = q.get('peerhost'), o = { debug: 1 };
  if (h) { const [host, port] = h.split(':'); Object.assign(o, { host, port: +port || 9000, path: q.get('peerpath') || '/', secure: q.get('peersecure') === '1' }); }
  if (q.get('peerlocal')) o.config = { iceServers: [] };
  return o;
}
const roomId = code => 'lanefront-' + code.toLowerCase();
// ?join=CODE on the page's own address; none when the game was opened from a file (friends then type the code)
function inviteLink() {
  if (!/^https?:$/.test(location.protocol)) return '';
  const q = new URLSearchParams(location.search); q.delete('join'); q.set('join', N.code);
  return location.origin + location.pathname + '?' + q.toString();
}
// every message travels as JSON; big ones (snapshots) go in pieces under PeerJS's limit of 16300 bytes a message, which also
// keeps them under what browsers accept in one WebRTC message (lockstep.js cuts them by their size on the wire)
function pack(m) {
  const str = JSON.stringify(m); if (L.wireSize(str) <= L.WIRE_MAX) return [m];
  const id = Math.random().toString(36).slice(2, 9), d = L.cut(str), n = d.length;
  return d.map((x, i) => ({ k: 'ch', id, i, n, d: x }));
}
function rawSend(conn, parts) { try { if (conn && conn.open) for (const p of parts) conn.send(p); } catch (e) { console.warn('send failed', e); } }
function send(conn, m) { rawSend(conn, pack(m)); }
function bcast(m) { if (!N.conns.length) return; const parts = pack(m); for (const c of N.conns) if (c.ready) rawSend(c, parts); }
function unchunk(conn, m, fn) {
  if (!m || m.k !== 'ch') return fn(m);
  const buf = conn._chunks || (conn._chunks = {}), b = buf[m.id] || (buf[m.id] = { n: m.n, got: 0, parts: [] });
  if (b.parts[m.i] == null) { b.parts[m.i] = m.d; b.got++; }
  if (b.got === b.n) { delete buf[m.id]; fn(JSON.parse(b.parts.join(''))); }
}
function status(s) { N.status = s; const el = $('net-status'); if (el) el.textContent = s; }

// ---------- the battle in lockstep ----------
// Orders from this browser: run on every browser at the host's next tick; done(result) runs here when it does.
function order(f, a, done) {
  if (!N.playing || N.seat < 0) return 'Not in a match';
  const q = ++N.q; if (done) N.cbs.set(q, done);
  if (N.host) N.queue.push([N.seat, f, a, q]); else send(N.conn, { k: 'cmd', f, a, q });
  return null;
}
function runOrder(c) {
  const [who, f, a, q] = c, r = L.exec(N.game, who, f, a);
  if (who === N.seat && q != null && N.cbs.has(q)) { const cb = N.cbs.get(q); N.cbs.delete(q); try { cb(r); } catch (e) { console.error(e); } }
}
function hostTick() {
  const g = N.game, cmds = N.queue; N.queue = [];
  N.tick++;
  for (const c of cmds) runOrder(c);
  L.pauseTick(g, TICK); // a pause being voted on or running out (GEP 2026-12-23)
  if (!g.paused && !g.winner) S.step(g, TICK);
  const o = N.out || (N.out = { k: 't', a: N.tick, n: 0, c: [] });
  o.n++; for (const c of cmds) o.c.push([N.tick, c[0], c[1], c[2], c[3]]);
  if (N.tick % HASH_EVERY === 0) (o.h || (o.h = [])).push([N.tick, L.hash(g)]);
}
function flush() {
  if (N.out) { bcast(N.out); N.out = null; }
  if (N.snapReq.size && N.game) { for (const c of N.snapReq) sendSnap(c); N.snapReq.clear(); }
}
function sendSnap(conn) { send(conn, { k: 'snap', tick: N.tick, state: L.snapshot(N.game) }); N.snaps++; }
function clientTick(e) {
  if (e.t <= N.tick) return true;
  if (e.t !== N.tick + 1) { requestSnap('gap'); return false; }
  N.tick = e.t;
  for (const c of e.c) runOrder(c);
  L.pauseTick(N.game, TICK);
  if (!N.game.paused && !N.game.winner) S.step(N.game, TICK);
  const h = N.expect.get(e.t);
  if (h != null) { N.expect.delete(e.t); if (h !== L.hash(N.game)) { N.desyncs++; requestSnap('drift'); return false; } }
  return true;
}
function requestSnap(why) {
  if (N.awaitSnap) return;
  N.awaitSnap = true; N.lastResync = why; send(N.conn, { k: 'resync', why });
  clearTimeout(N.snapT); N.snapT = setTimeout(() => { N.awaitSnap = false; }, 10000);
}
function applySnap(m) {
  const fresh = L.restore(m.state), g = N.game;
  // keep the same game object, so the 3D view and the menus keep their place
  for (const k of Object.keys(g)) delete g[k];
  Object.assign(g, fresh); S.restoreRand(g);
  N.tick = m.tick; N.inq = N.inq.filter(e => e.t > m.tick); N.expect.clear(); N.awaitSnap = false; clearTimeout(N.snapT);
  LF.remap();
}
// Called by ui.js every frame while a lobby match runs.
function frame(dt) {
  const g = N.game; if (!g) return;
  if (N.host) {
    if (g.winner || g.result) { flush(); return; }
    // A pause is counted by the clock on the wall, so its five minutes are five minutes on a slow computer too: its ticks cost
    // nothing, so none is skipped and none waits for a guest.
    const now = performance.now(), real = Math.min(10, (now - (N.frameAt || now)) / 1000), idle = !!g.paused; N.frameAt = now;
    N.acc += 30 * (idle ? real : dt * (g.speed || 1));
    let n = Math.floor(N.acc); N.acc -= n;
    // a long stall: skip ahead rather than freeze the next frames
    if (n > 8 && !idle) { n = 8; N.acc = 0; }
    const room = idle ? Infinity : guestRoom(), want = n;
    if (n > room) { n = Math.max(0, room); N.acc = Math.min(N.acc, 1); } // wait for a guest that is behind
    // share of the ticks wanted lately that waited: past a tenth, the room chip names the guest the battle is waiting for
    if (want > 0) N.held += ((want - n) / want - N.held) * 0.05;
    N.waitFor = N.held > 0.1 ? N.slowName : '';
    while (n-- > 0) { hostTick(); if (idle && !g.paused) { N.acc = 0; break; } } // (the pause ended: the battle goes on at its own pace)
    flush();
  } else {
    if (N.awaitSnap) return;
    const back = N.inq.length;
    N.due += dt * 30 * (g.paused ? 1 : g.speed || 1);
    const due = Math.floor(N.due); N.due -= due;
    let n = due;
    if (back > 6) n = Math.max(n, back - 3); // behind (a slow frame, a hidden tab): catch up
    n = Math.min(n, back, 600);
    if (!back) N.due = Math.min(N.due, 1);
    // the ticks this frame is due run in any case; catching up stops after CATCH_MS so the picture keeps moving (the rest waits
    // for the next frames) instead of the page freezing while hundreds of ticks are worked through at once
    const t0 = performance.now();
    for (let i = 0; i < n; i++) { if (!clientTick(N.inq.shift())) break; if (i + 1 >= due && performance.now() - t0 > CATCH_MS) break; }
    ack();
  }
}
// the guest's progress, for the host's pacing
function ack() {
  const now = performance.now();
  if (N.tick === N.acked || now - (N.ackAt || 0) < ACK_EVERY || !N.conn) return;
  N.acked = N.tick; N.ackAt = now; send(N.conn, { k: 'ack', t: N.tick });
}
// How many more ticks the host may run before the slowest guest still answering is LEAD ticks behind (Infinity with none).
function guestRoom() {
  const now = performance.now(); let room = Infinity; N.slowName = '';
  for (const c of N.conns) {
    if (!c.ready || c.ack == null || now - c.ackAt > ACK_STALE) continue;
    const r = c.ack + LEAD - N.tick;
    if (r < room) { room = r; const x = N.seats.find(s => s.conn === c); N.slowName = x ? x.name : 'a player'; }
  }
  return room;
}
// keep the battle going while a tab is in the background (browsers stop animation frames there)
function startWorker() {
  if (N.worker || N.beatT) return;
  const tick = () => { heartbeat(); if (document.hidden && N.playing) { try { frame(0.05); if (N.game) N.game.events.length = 0; } catch (e) { console.error(e); } } }; // no one sees the effects meanwhile
  try {
    N.worker = new Worker(URL.createObjectURL(new Blob(['setInterval(function(){postMessage(0)},50)'], { type: 'text/javascript' })));
    N.worker.onmessage = tick;
  } catch (e) { N.worker = null; N.beatT = setInterval(tick, 250); }
}
// Who is still there: guests ping; the host drops a guest that went quiet (closed tab, lost network), a guest notices a host that did.
// Silence only counts while this tab was running: after a freeze of its own, what the others sent meanwhile still waits in the
// queue, so the clocks start again instead of blaming them.
function linkUp(conn) { // the browser's own view of the connection, which it keeps alive even while the page is busy
  try { const pc = conn && conn.peerConnection, dc = conn && conn.dataChannel; return !!pc && (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') && (!dc || dc.readyState === 'open'); } catch (e) { return false; }
}
function heartbeat() {
  const now = performance.now(), gap = now - (N.beatAt || 0);
  if (gap < 500) return;
  const froze = N.beatAt && gap > FROZE_AFTER; N.beatAt = now;
  if (!N.on || N.local) return;
  if (froze) { for (const c of N.conns) c.seen = now; if (N.hostSeen) N.hostSeen = now; return; }
  const quiet = (seen, limit, conn) => now - (seen || now) > (linkUp(conn) ? Math.max(limit, BUSY_LIMIT) : limit);
  if (N.host) { for (const c of N.conns.slice()) if (c.ready && quiet(c.seen, DROP_AFTER, c)) { try { c.close(); } catch (e) { /* closed */ } if (c.drop) c.drop(); } }
  else if (N.conn) {
    if (now - (N.pingAt || 0) >= PING_EVERY) { N.pingAt = now; send(N.conn, { k: 'ping', t: now }); }
    if (quiet(N.hostSeen, HOST_LOST_AFTER, N.conn)) hostLost('Lost the connection to the host.');
  }
}

// ---------- host ----------
const humans = () => N.seats.filter(x => !x.ai);
const teamSize = t => N.seats.filter(x => x.team === t).length;
// The map the match is played on: the host's pick, unless a team is bigger than its bases a side (a team of two on the lane
// plays on the island, sim.js mapFor). Back to one a side, the host's pick holds again.
function playMap() { try { return S.mapFor(N.map || 'lane', N.seats.map(x => ({ side: x.team }))); } catch (e) { return N.map || 'lane'; } }
function lobbyMsg() { return { k: 'lobby', code: N.code, playing: N.playing, map: N.playing && N.cfg ? N.cfg.map : playMap(), seats: N.seats.map(x => ({ team: x.team, ai: x.ai, diff: x.diff, race: x.race || 'human', name: x.name, pid: x.pid, on: x.on, host: x.pid === N.pid })) }; }
function pushLobby() {
  const map = playMap(); for (const x of N.seats) if (x.ai && dry(x.diff, map)) x.diff = 'imp-lead'; // (as the match itself would do)
  bcast(lobbyMsg()); render();
}
async function host(local) {
  N.local = !!local; N.map = N.map || 'lane'; N.seats = [{ team: 0, ai: false, diff: 'normal', race: myRace(), name: N.name || 'Player', pid: N.pid, on: true }];
  if (local) { Object.assign(N, { on: true, host: true, code: '' }); status(''); render(); return; }
  status('Opening a room…');
  let P; try { P = await loadPeer(); } catch (e) { status(e.message); return; }
  const tryOpen = tries => {
    const code = randCode(5), peer = new P(roomId(code), peerOpts());
    peer.on('open', () => { Object.assign(N, { peer, code, on: true, host: true }); status(''); startWorker(); render(); });
    peer.on('connection', conn => hostConn(conn));
    peer.on('error', err => {
      if (err.type === 'unavailable-id' && tries < 4) { peer.destroy(); tryOpen(tries + 1); return; }
      console.warn('peer error', err);
      if (!N.on) status("Couldn't open a room: " + (err.type || err.message) + '. You can still play offline against AIs.');
      else if (err.type !== 'peer-unavailable') LF.toast('Network trouble: ' + (err.type || err.message));
    });
    peer.on('disconnected', () => { if (N.host && !peer.destroyed) setTimeout(() => { try { peer.reconnect(); } catch (e) { /* gone */ } }, 1500); });
  };
  tryOpen(0);
}
function hostConn(conn) {
  conn.on('open', () => { conn.seen = performance.now(); N.conns.push(conn); });
  conn.on('data', m => { conn.seen = performance.now(); try { unchunk(conn, m, x => hostRecv(conn, x)); } catch (e) { console.error(e); } });
  const drop = () => {
    if (!N.conns.includes(conn)) return;
    N.conns = N.conns.filter(c => c !== conn);
    const x = N.seats.find(s => s.conn === conn); if (!x) return;
    x.on = false; x.conn = null;
    if (N.playing) { const i = N.cfg.cmdrs.findIndex(c => c.pid === x.pid); if (i >= 0) N.queue.push([N.seat, 'ai', [i, true, true]]); LF.toast(x.name + ' left: the AI plays their seat until they come back'); }
    else { N.seats = N.seats.filter(s => s !== x); LF.toast(x.name + ' left the room'); }
    pushLobby();
  };
  conn.drop = drop; conn.on('close', drop); conn.on('error', drop);
}
function hostRecv(conn, m) {
  if (!m || typeof m !== 'object') return;
  if (m.k === 'hello') {
    if (m.ver !== VER) { send(conn, { k: 'bye', why: "Your game is a different version from the host's. Both of you reload the page (Ctrl+F5) and try again." }); return; }
    const pid = String(m.pid || '').slice(0, 24) || randCode(12), name = String(m.name || 'Player').slice(0, 14);
    let x = N.seats.find(s => !s.ai && s.pid === pid);
    if (x) { // a returning player takes their seat back, even if the old connection has not timed out yet
      if (x.conn && x.conn !== conn) { const old = x.conn; N.conns = N.conns.filter(c => c !== old); try { old.close(); } catch (e) { /* closed */ } }
    } else {
      if (N.playing) { send(conn, { k: 'bye', why: 'A match is under way in this room. Join again when it is over.' }); return; }
      if (humans().length >= MAX_HUMANS) { send(conn, { k: 'bye', why: `The room is full (${MAX_HUMANS} players).` }); return; }
      const t = teamSize(0) <= teamSize(1) ? (teamSize(0) < MAX_TEAM ? 0 : 1) : (teamSize(1) < MAX_TEAM ? 1 : 0);
      x = { team: t, ai: false, diff: 'normal', race: okRace(m.race) || 'human', name, pid };
      if (teamSize(t) >= MAX_TEAM) { // both teams full: a person takes an AI's seat (on the team with fewer people), never another person's
        const ais = N.seats.filter(s => s.ai), cnt = k => N.seats.filter(s => !s.ai && s.team === k).length;
        const ai = ais.sort((a, b) => cnt(a.team) - cnt(b.team))[0];
        if (!ai) { send(conn, { k: 'bye', why: 'Both teams are full.' }); return; }
        x.team = ai.team; N.seats[N.seats.indexOf(ai)] = x;
      } else N.seats.push(x);
    }
    Object.assign(x, { on: true, conn, name }); conn.pid = pid; conn.ready = true;
    send(conn, { k: 'welcome', code: N.code });
    pushLobby();
    if (N.playing) { // back into the running match
      const i = N.cfg.cmdrs.findIndex(c => c.pid === pid);
      send(conn, { k: 'start', cfg: N.cfg, tick: N.tick, state: L.snapshot(N.game) });
      if (i >= 0 && N.game.cmdrs[i].away) N.queue.push([N.seat, 'ai', [i, false]]);
      LF.toast(name + ' is back');
    } else LF.toast(name + ' joined');
    return;
  }
  const x = N.seats.find(s => s.conn === conn); if (!x) return;
  if (m.k === 'cmd' && typeof m.f === 'string' && Array.isArray(m.a)) {
    if (!N.playing || L.HOST_ONLY.has(m.f)) return;
    const i = N.cfg.cmdrs.findIndex(c => c.pid === x.pid); if (i < 0) return;
    N.queue.push([i, m.f, m.a, m.q]);
  } else if (m.k === 'resync' && N.playing) N.snapReq.add(conn);
  else if (m.k === 'leave') { try { conn.close(); } catch (e) { /* closed */ } conn.drop(); }
  else if (m.k === 'ping') send(conn, { k: 'pong', t: m.t });
  else if (m.k === 'ack' && N.playing && typeof m.t === 'number' && m.t <= N.tick) { conn.ack = m.t; conn.ackAt = performance.now(); }
  else if (m.k === 'name' && !N.playing) { x.name = String(m.name || x.name).slice(0, 14); pushLobby(); }
  else if (m.k === 'team' && !N.playing && (m.team === 0 || m.team === 1) && x.team !== m.team && teamSize(m.team) < MAX_TEAM) { x.team = m.team; pushLobby(); }
  else if (m.k === 'race' && !N.playing && okRace(m.race)) { x.race = m.race; pushLobby(); }
}
function hostEdit(f, i, v) {
  const x = N.seats[i];
  if (f === 'addAI' && N.seats.length < 8 && teamSize(i) < MAX_TEAM) N.seats.push({ team: i, ai: true, diff: 'normal', race: 'random', name: 'AI', pid: null, on: true });
  else if (f === 'diff' && x && x.ai && DIFFS.includes(v)) x.diff = v;
  else if (f === 'race' && x && (x.ai || x.pid === N.pid) && okRace(v)) x.race = v; // the host sets the AIs' races and its own
  else if (f === 'drop' && x && (x.ai || x.pid !== N.pid)) { if (x.conn) { send(x.conn, { k: 'bye', why: 'The host removed you from the room.' }); try { x.conn.close(); } catch (e) { /* closed */ } } N.seats.splice(i, 1); }
  else if (f === 'swap' && x && teamSize(1 - x.team) < MAX_TEAM) x.team = 1 - x.team;
  else if (f === 'map' && (v === 'lane' || v === 'island' || v === 'coast')) N.map = v; // the island map: two bases a side (2v2), where a team of two always plays (playMap); the coast: the lane with a sea
  pushLobby();
}
const aiName = (d, n) => IMPS.includes(d) ? (n > 1 ? `${AG.styleOf(d)} ${n}` : `${AG.styleOf(d)} AI`) : `AI ${n} (${DIFF_NAME[d]})`; // (a name holds 16 letters)
function startMatch() {
  N.seats = N.seats.filter(x => x.ai || x.on);
  if (!teamSize(0) || !teamSize(1)) { status('Each team needs at least one player or AI.'); render(); return; }
  // AIs get names by team and number; humans keep theirs
  const list = [0, 1].flatMap(t => N.seats.filter(x => x.team === t)), nAI = [0, 0];
  N.cfg = { seed: (Math.random() * 2147483647) | 0, map: playMap(), cmdrs: list.map(x => ({ side: x.team, name: x.ai ? aiName(x.diff, ++nAI[x.team]) : x.name, ai: x.ai, diff: x.diff, race: x.race || 'human', pid: x.ai ? null : x.pid })) };
  N.seats = list;
  bcast({ k: 'start', cfg: N.cfg, tick: 0 });
  begin(N.cfg, 0, null);
  pushLobby();
}
function backToLobby() { if (!N.host) return; bcast({ k: 'back' }); stopMatch(); N.seats.forEach(x => { if (!x.ai && !x.on) x.gone = true; }); N.seats = N.seats.filter(x => !x.gone); pushLobby(); show(true); }

// ---------- guest ----------
async function join(code) {
  code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length < 4) { status('Type the room code your host gave you.'); return; }
  status('Connecting to ' + code + '…');
  let P; try { P = await loadPeer(); } catch (e) { status(e.message); return; }
  const peer = new P(undefined, peerOpts()); N.peer = peer;
  let opened = false;
  peer.on('open', () => {
    const conn = peer.connect(roomId(code), { reliable: true, serialization: 'json' }); N.conn = conn;
    conn.on('open', () => { opened = true; send(conn, { k: 'hello', name: N.name || 'Player', pid: N.pid, race: myRace(), ver: VER }); });
    conn.on('data', m => { N.hostSeen = performance.now(); try { unchunk(conn, m, guestRecv); } catch (e) { console.error(e); } });
    conn.on('close', () => hostLost(opened ? 'The host left the game.' : null));
    setTimeout(() => { if (!opened && N.peer === peer) { status('No answer from room ' + code + '. Check the code, and that the host still has the game open.'); reset(); } }, 15000);
  });
  peer.on('error', err => {
    if (err.type === 'peer-unavailable') { status('No game found with code ' + code + '. Check the code, and that the host has the game open.'); reset(); return; }
    console.warn('peer error', err); if (!N.on) status("Couldn't connect: " + (err.type || err.message));
  });
  N.code = code;
}
function guestRecv(m) {
  if (!m || typeof m !== 'object') return;
  switch (m.k) {
    case 'welcome': Object.assign(N, { on: true, host: false, code: m.code }); status(''); startWorker(); render(); break;
    case 'bye': { const why = m.why || 'The host closed the connection.', was = N.playing; reset(); if (was) LF.endOnline(); status(why); render(); show(true); break; }
    case 'lobby': N.lobby = m; render(); break;
    case 'start': begin(m.cfg, m.tick || 0, m.state || null); break;
    case 't': {
      if (!N.playing) break;
      const byT = {};
      for (let i = 0; i < m.n; i++) { const e = { t: m.a + i, c: [] }; byT[e.t] = e; N.inq.push(e); }
      for (const [t, who, f, a, q] of m.c) if (byT[t]) byT[t].c.push([who, f, a, q]);
      if (m.h) for (const [t, h] of m.h) N.expect.set(t, h);
      break;
    }
    case 'snap': if (N.playing) applySnap(m); break;
    case 'back': stopMatch(); show(true); break;
    case 'pong': N.ping = Math.round(performance.now() - m.t); break;
  }
}
function hostLost(why) {
  if (!N.on || N.host) return;
  const was = N.playing; reset();
  if (was) LF.endOnline();
  status(why || ''); render(); show(true);
}
function reset() {
  try { if (N.conn) N.conn.close(); } catch (e) { /* closed */ }
  try { if (N.peer) N.peer.destroy(); } catch (e) { /* gone */ }
  Object.assign(N, { hostSeen: 0, on: false, host: false, local: false, peer: null, conn: null, conns: [], code: '', seats: [], lobby: null, playing: false, game: null, cfg: null, seat: -1, queue: [], inq: [], out: null, awaitSnap: false, cbs: new Map() });
  N.expect.clear(); N.snapReq.clear();
}
function leave() { const was = N.playing; if (N.host) bcast({ k: 'bye', why: 'The host closed the room.' }); else if (N.conn) send(N.conn, { k: 'leave' }); reset(); if (was) LF.endOnline(); status(''); render(); }

// ---------- starting and stopping a match ----------
function begin(cfg, tick, state) {
  N.cfg = cfg; N.seat = cfg.cmdrs.findIndex(c => c.pid === N.pid);
  const g = state ? L.restore(state) : S.createGame({ mode: 'match', seed: cfg.seed, cmdrs: cfg.cmdrs, map: cfg.map });
  if (!state) { g.speed = 1; g.paused = false; }
  Object.assign(N, { game: g, playing: true, tick, queue: [], out: null, inq: [], acc: 0, due: 0, awaitSnap: false, desyncs: 0, acked: -1, ackAt: 0, waitFor: '', held: 0, frameAt: 0 });
  for (const c of N.conns) { c.ack = null; c.ackAt = 0; }
  N.expect.clear(); N.cbs.clear();
  show(false);
  LF.startGame(g, N.seat);
}
function stopMatch() { N.playing = false; N.game = null; N.inq = []; N.queue = []; N.cbs.clear(); LF.endOnline(); }

// ---------- lobby screen ----------
function show(on) { const el = $('online'); if (!el) return; N.open = on; el.hidden = !on; if (on) render(); }
function seatsView() { return N.host ? lobbyMsg().seats : N.lobby ? N.lobby.seats : []; }
function render() {
  const el = $('online'); if (!el || el.hidden) return;
  const seats = seatsView(), inRoom = N.on, h = N.host, playing = N.host ? N.playing : !!(N.lobby && N.lobby.playing);
  const link = inviteLink(), onWeb = !!link;
  let body;
  if (!inRoom) {
    const join = (new URLSearchParams(location.search).get('join') || (location.hash.match(/^#join-([A-Za-z0-9]+)/) || [])[1] || '').toUpperCase();
    body = `<p>Play with friends, each on their own computer, or set up teams against AIs. One player hosts and shares the room code; everyone else joins with it. Nothing to install.</p>
      <label class="nrow"><span class="mono mute">Your name</span><input id="n-name" maxlength="14" value="${esc(N.name)}" placeholder="Player" autocomplete="nickname"></label>
      <div class="pg">
        <div class="card"><b>Host a game</b><small>Open a room, then send the code or invite link to your friends. Add AIs to either team.</small><div class="nrow"><button class="primary" id="n-host">Host</button></div></div>
        <div class="card"><b>Join a game</b><small>Type the 5-letter code your host gave you.</small><div class="nrow"><input id="n-code" maxlength="8" value="${esc(join)}" placeholder="CODE" style="width:110px;text-transform:uppercase;letter-spacing:.2em"><button class="${join ? 'primary' : ''}" id="n-join">Join</button></div></div>
        <div class="card"><b>Practice vs AI</b><small>The same teams screen offline: you and AI allies against AI opponents.</small><div class="nrow"><button id="n-local">Set up</button></div></div>
      </div>`;
  } else {
    const col = t => {
      const mine = seats.map((x, i) => [x, i]).filter(([x]) => x.team === t), meHere = seats.some(x => !x.ai && x.pid === N.pid && x.team === t);
      return `<div class="team t${t}"><div class="th"><b>${TEAM[t]}</b><span class="mono mute">${mine.length}/${MAX_TEAM}</span></div>` +
        mine.map(([x, i]) => `<div class="seat${x.on === false ? ' off' : ''}"><span class="nm">${esc(x.name)}${x.pid === N.pid ? ' <i>(you)</i>' : ''}</span>
          ${!playing && ((x.ai && h) || (!x.ai && x.pid === N.pid)) ? `<select data-race="${i}" aria-label="Race">${RACE_LIST.map(r => `<option value="${r}" ${r === (x.race || 'human') ? 'selected' : ''}>${RACE_NAME[r]}</option>`).join('')}</select>` : `<span class="tag">${RACE_NAME[x.race || 'human']}</span>`}
          ${x.ai ? (h && !playing ? `<select data-diff="${i}" aria-label="AI difficulty">${DIFFS.map(d => `<option value="${d}" ${d === x.diff ? 'selected' : ''} ${dry(d, playMap()) ? 'disabled' : ''}>${DIFF_NAME[d]}${dry(d, playMap()) ? ' (needs a sea)' : ''}</option>`).join('')}</select>` : `<span class="tag">AI · ${DIFF_NAME[x.diff]}</span>`)
            : `<span class="tag">${x.host && !N.local ? 'Host' : x.on === false ? 'Away' : 'Player'}</span>`}
          ${h && !playing && (x.ai || x.pid !== N.pid) ? `<button class="x" data-swap="${i}" title="Move to the other team">⇄</button><button class="x" data-drop="${i}" title="Remove">✕</button>` : ''}</div>`).join('') +
        (!playing && mine.length < MAX_TEAM ? `<div class="nrow">${h ? `<button data-addai="${t}">+ AI</button>` : ''}${!meHere && !h ? `<button data-team="${t}">Join ${TEAM[t]}</button>` : ''}${!meHere && h ? `<button data-myteam="${t}">Move here</button>` : ''}</div>` : '') + '</div>';
    };
    const ready = seats.some(x => x.team === 0) && seats.some(x => x.team === 1), map = (N.host ? (N.playing && N.cfg ? N.cfg.map : playMap()) : N.lobby && N.lobby.map) || 'lane';
    const MAPS = { coast: 'The coast: one base a side, a sea along the lane for a navy', lane: 'Inland: one base a side, no sea', island: 'The island: two bases a side (2v2)' };
    const two = Math.max(...[0, 1].map(t => seats.filter(x => x.team === t).length)) >= 2; // a team of two: only maps with two bases a side
    const fits = k => !two || (S.MAPS[k] && S.MAPS[k].np >= 4);
    const mapRow = `<div class="nrow"><span class="mono mute">Map</span>${h && !playing ? `<select id="n-map" aria-label="Map">${Object.keys(MAPS).map(k => `<option value="${k}" ${k === map ? 'selected' : ''} ${fits(k) ? '' : 'disabled'}>${MAPS[k]}</option>`).join('')}</select>` : `<b>${MAPS[map] || MAPS.lane}</b>`}${two && !playing ? '<small class="mute">A team of two plays on the island: every player gets a base of their own.</small>' : ''}</div>`;
    body = (N.local ? `<p>Offline match: set up both teams, then start. Every seat except yours is an AI.</p>`
      : `<div class="nrow" style="justify-content:space-between"><div><div class="eyebrow">Room code</div><div class="code">${esc(N.code)}</div></div>
        <div class="nrow">${onWeb ? '<button id="n-copy">Copy invite link</button>' : ''}</div></div>
        ${h ? (onWeb ? `<small class="mute">Send your friends the code, or this link: <span class="mono" style="user-select:all">${esc(link)}</span></small>`
          : '<small class="mute">Send your friends this code. They open the same game file, press Play online and join with it. (An invite link needs the game on a website, such as GitHub Pages.)</small>') : ''}`) +
      mapRow + `<div class="teams">${col(0)}${col(1)}</div>` + (map === 'island' ? `
      <small class="mute">The island map: each team has two bases with the sea between them, and the only way across is the shallows round the island in the middle. A team's 1st player takes the north base, its 2nd the south one (an empty base gets an AI). Half of every army marches on each enemy base, and a team loses when both its HQs fall.</small>` : '') + `
      <small class="mute">Every player has their own base, Age, Material, perks and research, and nobody shares them; allies share the army and what they see. A team takes up to two players or AIs (a team of two plays on the island). Perks come from your HQ's perk market: two in each Age.</small>
      <div class="nrow">${playing ? `<span class="mono" style="color:var(--amber)">Match in progress</span>${N.playing ? '<button class="primary" id="n-resume">Return to the battle</button>' : ''}${h ? '<button id="n-backlobby">End match for everyone</button>' : ''}`
        : h ? `<button class="primary" id="n-start" ${ready ? '' : 'disabled'}>Start match</button>${ready ? '' : '<span class="mono mute">Each team needs a player or an AI.</span>'}` : '<span class="mono" style="color:var(--amber)">Waiting for the host to start…</span>'}
        <button class="danger" id="n-leave">${N.local ? 'Cancel' : h ? 'Close the room' : 'Leave'}</button></div>`;
  }
  el.innerHTML = `<div class="slate" style="width:min(820px,100%)">
    <div class="nrow" style="justify-content:space-between"><div><div class="eyebrow">${inRoom && !N.local ? 'Online room' : 'Multiplayer'}</div><h2>${inRoom ? (N.local ? 'Offline teams' : 'Teams') : 'Play online'}</h2></div>${N.playing ? '' : '<button id="n-close">Back</button>'}</div>
    ${body}<span class="mono" id="net-status" style="color:var(--amber)">${esc(N.status)}</span></div>`;
}
document.addEventListener('click', e => {
  const b = e.target.closest('#online button'); if (!b) return;
  const id = b.id;
  if (id === 'n-host') host(false);
  else if (id === 'n-local') host(true);
  else if (id === 'n-join') join($('n-code').value);
  else if (id === 'n-copy') { const link = inviteLink(); try { navigator.clipboard.writeText(link).then(() => { b.textContent = 'Copied'; }, () => status(link)); } catch (err) { status(link); } }
  else if (id === 'n-leave') leave();
  else if (id === 'n-close') { show(false); LF.openTitle(); }
  else if (id === 'n-start') startMatch();
  else if (id === 'n-resume') show(false);
  else if (id === 'n-backlobby') { if (b.dataset.armed) backToLobby(); else { b.dataset.armed = 1; b.textContent = 'Press again to end it'; } }
  else if (b.dataset.addai != null) hostEdit('addAI', +b.dataset.addai);
  else if (b.dataset.drop != null) hostEdit('drop', +b.dataset.drop);
  else if (b.dataset.swap != null) hostEdit('swap', +b.dataset.swap);
  else if (b.dataset.myteam != null) { const x = N.seats.find(s => s.pid === N.pid); if (x && teamSize(+b.dataset.myteam) < MAX_TEAM) { x.team = +b.dataset.myteam; pushLobby(); } }
  else if (b.dataset.team != null) send(N.conn, { k: 'team', team: +b.dataset.team });
});
document.addEventListener('change', e => {
  const r = e.target.closest('#online select[data-race]');
  if (r) { const x = seatsView()[+r.dataset.race]; if (x && !x.ai && x.pid === N.pid) { try { localStorage.setItem('lf.race', r.value); } catch (er) { /* storage blocked */ } }
    if (N.host) hostEdit('race', +r.dataset.race, r.value); else send(N.conn, { k: 'race', race: r.value }); }
  const s = e.target.closest('#online select[data-diff]'); if (s) hostEdit('diff', +s.dataset.diff, s.value); if (e.target.id === 'n-map') hostEdit('map', 0, e.target.value); });
document.addEventListener('input', e => {
  if (e.target.id !== 'n-name') return;
  N.name = e.target.value.trim().slice(0, 14); store('lf_name', N.name);
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'n-code') join(e.target.value); });

addEventListener('pagehide', () => { if (!N.on || N.local) return; if (N.host) bcast({ k: 'bye', why: 'The host left the game.' }); else if (N.conn) send(N.conn, { k: 'leave' }); });

// ---------- public ----------
window.Net = {
  order, frame, show, render, leave, backToLobby,
  playing: () => N.playing, isHost: () => N.host, online: () => N.on && !N.local, local: () => N.local, seat: () => N.seat,
  race: () => (seatsView().find(x => !x.ai && x.pid === N.pid) || {}).race || null, // the race my seat has picked in the room
  info: () => ({ code: N.code, ping: N.ping, desyncs: N.desyncs, snaps: N.snaps, tick: N.tick, host: N.host, local: N.local, players: seatsView().filter(x => !x.ai).length, behind: N.host ? 0 : N.inq.length, waitFor: N.host ? N.waitFor || '' : '' }),
  _N: N // tests
};
// an invite link opens the online screen with the code filled in
if (new URLSearchParams(location.search).get('join') || /^#join-/.test(location.hash)) setTimeout(() => { LF.closeTitle(); show(true); status("You've been invited. Type your name and press Join."); }, 0);
})();
