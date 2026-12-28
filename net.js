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
const VER = 'lanefront-net-2/' + L.VERSION; // (the number goes up when players of an old page and a new one should not meet)
const PEER_URLS = ['vendor/peerjs.min.js', 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js', 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js'];
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
// Every player has their own base, Age and Material (GEP 2026-12-21), so a team takes as many people and AIs as the biggest map has bases
// a side: three, since there are the valleys (GEP 2026-12-28: "Make a 3v3 map with no water"; it was "Up to 2v2 for now" before).
const MAX_TEAM = Math.max(...Object.values(S.MAPS).map(m => m.np)) / 2, MAX_HUMANS = 2 * MAX_TEAM, TICK = 1 / 30, HASH_EVERY = 15;
// heartbeat: guests ping every 2 s; the host drops a guest it has not heard from in 9 s, a guest gives up on a host after 12 s.
// While the browser still holds the connection itself open, a quiet player is busy rather than gone (a slow computer can
// freeze for seconds on the first frame of a new map) and gets 45 s.
const PING_EVERY = 2000, DROP_AFTER = 9000, HOST_LOST_AFTER = 12000, BUSY_LIMIT = 45000, FROZE_AFTER = 2000;
// A guest's order takes the way to the host and back, and then waits behind the ticks that lie unplayed on the guest's computer. So
// as few as possible may lie there (GEP 2026-12-28: friends "were doing everything with a delay"):
// - The shortest time that any tick of the last LOOK ms lay there is time the line does not need: it is played off, HURRY faster than
//   usual. (Up to six ticks used to stay for the rest of the match after any hiccup, 0.2 s on every order.)
// - A guest tells the host how far it has got and how many ticks its computer cannot get rid of (ACK_EVERY ms). From EASE on the
//   host plays the battle a little slower for everyone, SLOWER a tick, before a slow computer falls behind. (It used to be left
//   over a second behind for good.) At most LEAD ticks past the slowest guest that is still answering (within ACK_STALE ms).
// - A guest that is behind plays CATCH_MS of battle a frame more than is due, and draws fewer pictures (skipDraw), so that its picture
//   keeps moving meanwhile.
// - A guest's long pictures count in full, up to LONG seconds. (Cut to a tenth of a second, as they were, a computer with fewer than ten
//   pictures a second fell behind however fast it was at the battle itself.)
// - The battle starts when every guest's page is ready, START_WAIT ms at most.
const ACK_EVERY = 100, LEAD = 36, ACK_STALE = 3000, CATCH_MS = 24, LOOK = 600, HURRY = 0.3, EASE = 4, SLOWER = 0.05, LONG = 0.25, START_WAIT = 8000;
// The fast lane. PeerJS's channel brings everything, in order: a packet lost on the way (wifi, a busy line) holds up all that follow
// until it has been sent again, a quarter of a second or more. So what the battle waits for also goes over a second channel of the
// same connection, where what is lost is just gone: the last REDO ticks with every new one, and a guest's orders every AGAIN ms until they
// have come back in a tick. Whichever copy arrives first counts. (FIT: bytes that travel in one packet.)
const REDO = 10, AGAIN = 40, FIT = 1100, FAST_ID = 100;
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
  playing: false, game: null, cfg: null, seat: -1, tick: 0, top: 0, queue: [], out: null, recent: [], inq: [], expect: new Map(), sent: new Map(), sentAt: 0, acc: 0, due: 0,
  awaitSnap: false, snapReq: new Set(), q: 0, cbs: new Map(), desyncs: 0, snaps: 0, ping: 0, open: false, back: false, held: 0, waitFor: '', slowName: '',
  early: [], lateTill: 0, snapAt: 0, low: 0, lowNow: 0, lowAt: 0, stuck: 0, stuckNow: 0, stuckAt: 0, spare: 0, pace: 1, drawn: 0, drawMs: 0, begun: 0, files: null, meter: null, log: [], logAt: 0, link: ''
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
function openFast(conn, recv) {
  try {
    const f = conn.peerConnection.createDataChannel('fast', { negotiated: true, id: FAST_ID, ordered: false, maxRetransmits: 0 });
    f.onmessage = e => { try { recv(JSON.parse(e.data)); } catch (err) { console.error(err); } }; conn.fast = f;
  } catch (e) { conn.fast = null; } // (then everything goes the one way)
}
function sendFast(conn, str) { const f = conn && conn.fast; try { if (f && f.readyState === 'open' && f.bufferedAmount < 4 * FIT && str.length <= FIT) f.send(str); } catch (e) { /* closing */ } }
function status(s) { N.status = s; const el = $('net-status'); if (el) el.textContent = s; }

// ---------- the battle in lockstep ----------
// Orders from this browser: run on every browser at the host's next tick; done(result) runs here when it does.
function order(f, a, done) {
  if (!N.playing || N.seat < 0) return 'Not in a match';
  const q = ++N.q; if (done) N.cbs.set(q, done);
  if (N.host) N.queue.push([N.seat, f, a, q]); else { send(N.conn, { k: 'cmd', f, a, q }); N.sent.set(q, { at: performance.now(), m: [q, f, a] }); sendOrders(); }
  return null;
}
// my orders that have not come back in a tick yet, over the fast lane
function sendOrders() {
  const now = performance.now(); N.sentAt = now;
  for (const [q, o] of N.sent) if (now - o.at > 5000) N.sent.delete(q);
  if (N.sent.size) sendFast(N.conn, JSON.stringify({ k: 'cmds', l: [...N.sent.values()].map(o => o.m) }));
}
function runOrder(c) {
  const [who, f, a, q] = c, r = L.exec(N.game, who, f, a);
  const o = who === N.seat && N.sent.get(q); if (o) { N.sent.delete(q); const m = N.meter, d = performance.now() - o.at; if (m) { m.orders++; m.delay += d; m.delayMax = Math.max(m.delayMax, d); } }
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
  const h = N.tick % HASH_EVERY === 0 ? L.hash(g) : null; if (h != null) (o.h || (o.h = [])).push([N.tick, h]);
  N.recent.push({ t: N.tick, c: cmds.map(c => [N.tick, c[0], c[1], c[2], c[3]]), h }); if (N.recent.length > REDO) N.recent.shift();
}
function flush() {
  if (N.out) {
    bcast(N.out); N.out = null;
    const R = N.recent, all = N.conns.filter(c => c.ready && c.fast);
    if (all.length) { const m = JSON.stringify({ k: 't', a: R[0].t, n: R.length, c: R.flatMap(x => x.c), h: R.filter(x => x.h != null).map(x => [x.t, x.h]) }); for (const c of all) sendFast(c, m); }
  }
  if (N.snapReq.size && N.game && goodMoment()) { for (const c of N.snapReq) if (N.conns.includes(c)) sendSnap(c); N.snapReq.clear(); N.snapAt = 0; }
}
// On the valleys a snapshot is a sixth of the size once the paths have caught up with the ground (terrain.js, settled): wait for that, SNAP_WAIT ms at most
const SNAP_WAIT = 6000;
function goodMoment() {
  const T = S.Terrain, m = N.game.map, now = performance.now(); if (!T || !T.settled || !m) return true;
  N.snapAt = N.snapAt || now; if (now - N.snapAt > SNAP_WAIT) return true;
  if (!T.settled(m)) return false;
  if (T.untidy(m)) { N.queue.push([N.seat, 'tidy', [], null]); return false; }
  return true;
}
// The battle in full: for a guest that has lost step, or (late) for one who comes back into the match and gets the seat back with it. It is
// megabytes of text that says much the same over and over: squeezed it is a quarter of that, and the host's line is free for the orders
// again that much sooner. What happens while it is squeezed, sent and opened reaches the guest meanwhile and is played after it (N.inq, N.early).
const GZ = typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
const through = (data, way) => new Response(new Blob([data]).stream().pipeThrough(way));
async function sendSnap(conn) {
  const g = N.game, late = conn.late, state = L.snapshot(g); let m = late ? { k: 'start', cfg: N.cfg, tick: N.tick, state } : { k: 'snap', tick: N.tick, state };
  N.snaps++; conn.late = false; if (late) { const i = N.cfg.cmdrs.findIndex(c => c.pid === conn.pid); if (i >= 0 && g.cmdrs[i].away) N.queue.push([N.seat, 'ai', [i, false]]); }
  if (GZ && conn.gz) { try { m = { k: 'z', d: L.b64(new Uint8Array(await through(JSON.stringify(m), new CompressionStream('gzip')).arrayBuffer())) }; } catch (e) { console.warn(e); } }
  if (N.playing && N.game === g && N.conns.includes(conn)) send(conn, m);
}
async function unsqueeze(conn, d) { const m = await through(L.unb64(d), new DecompressionStream('gzip')).json(); if (N.conn === conn) guestRecv(m); }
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
  clearTimeout(N.snapT); N.snapT = setTimeout(() => { N.awaitSnap = false; }, SNAP_WAIT + 10000);
}
function applySnap(m) {
  const fresh = L.restore(m.state), g = N.game;
  // keep the same game object, so the 3D view and the menus keep their place
  for (const k of Object.keys(g)) delete g[k];
  Object.assign(g, fresh); S.restoreRand(g);
  N.tick = m.tick; N.top = Math.max(N.top, m.tick); N.inq = N.inq.filter(e => e.t > m.tick); N.expect.clear(); N.awaitSnap = false; clearTimeout(N.snapT);
  LF.remap();
}
// Called by ui.js every frame while a lobby match runs: dt is cut to a tenth of a second, real is not.
function frame(dt, real = dt) {
  const g = N.game; if (!g) return;
  const t0 = performance.now(), k0 = N.tick, m = N.meter;
  if (N.host) hostFrame(g, dt); else guestFrame(g, Math.min(LONG, real));
  if (!m) return; const w = N.inq.length;
  if (N.lastFrame) m.frame = Math.max(m.frame, t0 - N.lastFrame); N.lastFrame = t0;
  m.ticks += N.tick - k0; m.work += performance.now() - t0; m.n++; m.wait += w; m.waitMax = Math.max(m.waitMax, w);
}
function hostFrame(g, dt) {
  if (g.winner || g.result) { flush(); return; }
  // A pause is counted by the clock on the wall, so its five minutes are five minutes on a slow computer too: its ticks cost
  // nothing, so none is skipped and none waits for a guest.
  const now = performance.now(), real = Math.min(10, (now - (N.frameAt || now)) / 1000), idle = !!g.paused; N.frameAt = now;
  const room = idle ? Infinity : guestRoom(dt);
  N.acc += 30 * (idle ? real : dt * (g.speed || 1) * N.pace);
  let n = Math.floor(N.acc); N.acc -= n;
  // a long stall: skip ahead rather than freeze the next frames
  if (n > 8 && !idle) { n = 8; N.acc = 0; }
  const want = n;
  if (n > room) { n = Math.max(0, room); N.acc = Math.min(N.acc, 1); } // wait for a guest that is behind
  // share of the battle's pace lost lately to a guest: past a tenth, the room chip names the one the battle is waiting for
  if (want > 0) N.held += (1 - N.pace * n / want - N.held) * 0.05;
  N.waitFor = N.held > 0.1 ? N.slowName : '';
  while (n-- > 0) { hostTick(); if (idle && !g.paused) { N.acc = 0; break; } } // (the pause ended: the battle goes on at its own pace)
  flush();
}
function guestFrame(g, dt) {
  if (N.awaitSnap) return;
  const back = N.inq.length, t0 = performance.now(), rate = 30 * (g.paused ? 1 : g.speed || 1), beat = dt * rate, more = Math.min(N.spare, beat * HURRY);
  if (N.drawn) { N.drawMs = t0 - N.drawn; N.drawn = 0; }
  N.due += beat + more; N.spare -= more;
  const due = Math.floor(N.due); N.due -= due;
  let n = due;
  if (back > due + 8) n = back - 2; // behind (a freeze, a hidden tab, a slow computer): catch up
  n = Math.min(n, back, 600);
  if (due > n) N.due = Math.min(1, N.due + due - n); // (a step that is late is played as soon as it is here)
  // the ticks this frame is due run in any case; catching up stops after CATCH_MS so the picture keeps moving (the rest waits
  // for the next frames) instead of the page freezing while hundreds of ticks are worked through at once
  for (let i = 0; i < n; i++) { const e = N.inq.shift(); N.lowNow = Math.min(N.lowNow, t0 - e.at); if (!clientTick(e)) break; if (i + 1 >= due && performance.now() - t0 > CATCH_MS) break; }
  const left = N.inq.length, now = performance.now();
  if (now - N.lowAt > LOOK) { N.low = N.lowNow < 1e9 ? N.lowNow : 0; N.spare = Math.max(0, N.low - 3) / 1000 * rate; N.lowNow = 1e9; N.lowAt = now; } // (less 3 ms: clocks and frames are never quite even)
  // ... and what is there however fast it goes is what this computer cannot keep up with (a line that hung sends many at once: gone in a few frames)
  N.stuckNow = Math.min(N.stuckNow, left); if (now - N.stuckAt > 300) { N.stuck = N.stuckNow; N.stuckNow = left; N.stuckAt = now; }
  ack(); if (N.sent.size && now - N.sentAt > AGAIN) sendOrders();
}
// Is this frame's picture better left out? (ui.js asks once a frame.) A guest that is behind puts its time into the battle first, down to about eight pictures a second
function skipDraw() {
  const now = performance.now();
  if (N.playing && !N.host && N.inq.length > EASE && N.stuck > EASE && now - N.lastDraw < Math.max(110, N.drawMs * 1.6)) return true;
  N.drawn = N.lastDraw = now; if (N.meter) N.meter.pics++; return false;
}
// the guest's progress, for the host's pacing
function ack() {
  const now = performance.now();
  if ((N.tick === N.acked && N.stuck === N.ackedB) || now - (N.ackAt || 0) < ACK_EVERY || !N.conn) return;
  if (now < N.lateTill) { if (N.inq.length > EASE) return; N.lateTill = 0; } // (back in a running match: nobody waits while I catch up)
  N.acked = N.tick; N.ackedB = N.stuck; N.ackAt = now; send(N.conn, { k: 'ack', t: N.tick, b: N.stuck });
}
// How many more ticks the host may run before the slowest guest still answering is LEAD ticks behind (Infinity with none); N.pace: how
// fast the battle runs, 1 unless a guest's computer cannot keep up.
function guestRoom(dt) {
  const now = performance.now(); let room = Infinity, slow = 0, who = null; N.slowName = '';
  for (const c of N.conns) {
    if (!c.ready) continue;
    if (c.ack == null) { if (N.tick < 2 && now - N.begun < START_WAIT) { room = 0; who = c; } continue; } // (its page is still getting ready for the battle)
    if (now - c.ackAt > ACK_STALE) continue;
    const r = c.ack + LEAD - N.tick;
    if (r < room) { room = r; if (r < 8 || !who) who = c; }
    if (c.stuck - EASE > slow) { slow = c.stuck - EASE; who = c; }
  }
  if (who) { const x = N.seats.find(s => s.conn === who); N.slowName = x ? x.name : 'a player'; }
  N.pace += (Math.max(0.3, 1 - slow * SLOWER) - N.pace) * Math.min(1, dt * 6);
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
  tellFiles(); if (N.playing) sayMeter();
  if (froze) { for (const c of N.conns) c.seen = now; if (N.hostSeen) N.hostSeen = now; return; }
  const quiet = (seen, limit, conn) => now - (seen || now) > (linkUp(conn) ? Math.max(limit, BUSY_LIMIT) : limit);
  if (N.host) { for (const c of N.conns.slice()) if (c.ready && quiet(c.seen, DROP_AFTER, c)) { try { c.close(); } catch (e) { /* closed */ } if (c.drop) c.drop(); } }
  else if (N.conn) {
    if (now - (N.pingAt || 0) >= PING_EVERY) { N.pingAt = now; send(N.conn, { k: 'ping', t: now, p: N.ping }); }
    if (quiet(N.hostSeen, HOST_LOST_AFTER, N.conn)) hostLost('Lost the connection to the host.');
  }
}

// ---------- the game's files (files.js) ----------
// What the match will show is fetched while the room fills, and gently once the battle runs: a line full of models holds up the orders
// of everyone who plays over it, the host's line those of all.
function bringFiles(races, map) { const F = window.LF_FILES; if (F && N.on && !N.local) F.ahead(races, !!(S.MAPS[map] || {}).sea); }
function calmFiles(on) { const F = window.LF_FILES; if (F) F.calm(on); }
if (window.LF_FILES) LF_FILES.told = () => tellFiles();
function tellFiles() { // how far my files are, for the others in the room
  if (!N.on || N.local) return; const F = window.LF_FILES, share = F && F.share(), p = share == null ? null : Math.floor(share * 100); if (p === N.files) return; N.files = p;
  if (!N.host) { send(N.conn, { k: 'files', p }); return; }
  const me = N.seats.find(x => x.pid === N.pid); if (me) me.files = p; showFiles(true);
}
const whoText = x => x.host && !N.local ? 'Host' : x.on === false ? 'Away' : 'Player';
const filesText = x => (x && !x.ai && x.files != null && x.files < 100 ? `Loading ${x.files}%` : '');
function showFiles(all) { // (the numbers alone, or an open menu of the lobby would close at every one)
  if (all) bcast({ k: 'files', f: N.seats.map(x => (x.files == null ? null : x.files)) });
  const seats = seatsView(); document.querySelectorAll('#online [data-files]').forEach(el => { const x = seats[+el.dataset.files], l = filesText(x), t = l || (x ? whoText(x) : ''); if (el.textContent !== t) { el.textContent = t; el.classList.toggle('load', !!l); } });
  if (N.warned && !seats.some(filesText)) { N.warned = false; status(''); const b = $('n-start'); if (b && b.dataset.armed) { delete b.dataset.armed; b.textContent = 'Start match'; } } // (everyone is ready now)
}

// ---------- what slows whom ----------
// Every player's browser sums up ten seconds at a time how it went (SAY ms); the host keeps them all, and the room chip and the lobby
// copy them as a text (GEP 2026-12-28: friends lagged, and nothing here could tell on whose computer or line).
const SAY = 10000, LOG_MAX = 1200;
const newMeter = () => ({ at: performance.now(), pics: 0, frame: 0, ticks: 0, work: 0, wait: 0, waitMax: 0, n: 0, orders: 0, delay: 0, delayMax: 0, quiet: 0, mb: 0 });
function sayMeter() {
  const m = N.meter, now = performance.now(); if (!m || now - m.at < SAY) return; N.meter = newMeter();
  const F = window.LF_FILES, V = window.View3D && View3D.stats ? View3D.stats() : {}, r = v => Math.round(v * 10) / 10, left = F && F.need ? Math.round((F.need - F.have) / 1e6) : 0;
  const s = [r(m.pics * 1000 / (now - m.at)), Math.round(m.frame), r(m.work / (m.ticks || 1)), r(m.wait / (m.n || 1)), m.waitMax, m.orders ? Math.round(m.delay / m.orders) : 0, Math.round(m.delayMax), N.host ? 0 : N.ping, Math.round(m.quiet), left, document.hidden ? 1 : 0, V.level == null ? '' : V.level, N.game ? N.game.units.length : 0, r(N.host ? N.pace : 1), N.desyncs];
  if (N.host) logSay(N.seats.find(x => x.pid === N.pid), s); else send(N.conn, { k: 'say', s, link: N.link });
}
function logSay(x, s) { if (x && N.log.length < LOG_MAX && Array.isArray(s)) N.log.push([N.game ? N.game.t : 0, x.name, s.slice(0, 15)]); }
// is the connection a direct one, or does it go through a relay?
async function linkKind(conn) {
  try {
    const st = await conn.peerConnection.getStats(); let pair = null; st.forEach(x => { if (x.type === 'candidate-pair' && x.nominated && x.state === 'succeeded') pair = x; }); if (!pair) return '';
    const a = st.get(pair.localCandidateId), b = st.get(pair.remoteCandidateId); return [a, b].some(c => c && c.candidateType === 'relay') ? 'through a relay' : 'direct';
  } catch (e) { return ''; }
}
function report() {
  const label = (document.head && document.head.innerHTML.match(/online build ([\w+ ]+)/) || [])[1] || 'test', mm = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const head = ['time', 'player', 'pictures a second', 'longest picture ms', 'battle step ms', 'steps waiting', 'most', 'order ms', 'worst', 'ping', 'line silent ms', 'MB to load', 'hidden', 'graphics', 'units', 'pace', 'drift'];
  return [`Empires Front lag report · build ${label} · room ${N.code} · map ${N.cfg ? N.cfg.map : ''}`, ...N.seats.filter(x => !x.ai).map(x => `${x.name}: ${x.pid === N.pid ? 'host' : x.link || '?'}`), head.join(' | '), ...N.log.map(([t, name, s]) => [mm(t), name, ...s].join(' | '))].join('\n');
}

// ---------- host ----------
const humans = () => N.seats.filter(x => !x.ai);
const teamSize = t => N.seats.filter(x => x.team === t).length;
// The map the match is played on: the host's pick, unless a team is bigger than its bases a side (a team of two on the lane plays on
// the island, a team of three in the valleys; sim.js mapFor). With smaller teams again, the host's pick holds again.
const MAPS = { coast: 'The coast: one base a side, a sea along the lane for a navy', lane: 'Inland: one base a side, no sea', island: 'The island: two bases a side (2v2)', valleys: 'The valleys: three bases a side (3v3), no water' };
function playMap() { try { return S.mapFor(N.map || 'lane', N.seats.map(x => ({ side: x.team }))); } catch (e) { return N.map || 'lane'; } }
function lobbyMsg() { return { k: 'lobby', code: N.code, playing: N.playing, map: N.playing && N.cfg ? N.cfg.map : playMap(), seats: N.seats.map(x => ({ team: x.team, ai: x.ai, diff: x.diff, race: x.race || 'human', name: x.name, pid: x.pid, on: x.on, host: x.pid === N.pid, files: x.files == null ? null : x.files })) }; }
function pushLobby() {
  const map = playMap(); for (const x of N.seats) if (x.ai && dry(x.diff, map)) x.diff = 'imp-lead'; // (as the match itself would do)
  bringFiles(new Set(N.seats.map(x => x.race || 'human')), map);
  bcast(lobbyMsg()); render();
}
async function host(local) {
  N.local = !!local; N.map = N.map || 'lane'; N.seats = [{ team: 0, ai: false, diff: 'normal', race: myRace(), name: N.name || 'Player', pid: N.pid, on: true }];
  if (local) { Object.assign(N, { on: true, host: true, code: '' }); status(''); render(); return; }
  status('Opening a room…');
  let P; try { P = await loadPeer(); } catch (e) { status(e.message); return; }
  const tryOpen = tries => {
    const code = randCode(5), peer = new P(roomId(code), peerOpts());
    peer.on('open', () => { Object.assign(N, { peer, code, on: true, host: true }); status(''); startWorker(); pushLobby(); });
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
  conn.on('open', () => { conn.seen = performance.now(); N.conns.push(conn); openFast(conn, m => { conn.seen = performance.now(); hostRecv(conn, m, true); }); });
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
function hostRecv(conn, m, fast) {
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
    Object.assign(x, { on: true, conn, name, files: m.files === 0 ? 0 : null }); conn.pid = pid; conn.gz = !!m.gz; conn.ready = true; conn.q = +m.q || 0;
    send(conn, { k: 'welcome', code: N.code });
    pushLobby();
    if (N.playing) { // back into the running match
      conn.late = true; N.snapReq.add(conn);
      LF.toast(name + ' is back');
    } else LF.toast(name + ' joined');
    return;
  }
  const x = N.seats.find(s => s.conn === conn); if (!x) return;
  if (m.k === 'cmd') command(conn, x, m.q, m.f, m.a);
  else if (m.k === 'cmds' && Array.isArray(m.l)) { for (const [q, f, a] of m.l) command(conn, x, q, f, a, true); }
  else if (m.k === 'resync' && N.playing) N.snapReq.add(conn);
  else if (m.k === 'leave') { try { conn.close(); } catch (e) { /* closed */ } conn.drop(); }
  else if (m.k === 'ping') { x.ping = +m.p || 0; send(conn, { k: 'pong', t: m.t }); }
  else if (m.k === 'files') { x.files = m.p == null ? null : +m.p; showFiles(true); }
  else if (m.k === 'say') { x.link = String(m.link || '').slice(0, 20); logSay(x, m.s); }
  else if (m.k === 'ack' && N.playing && typeof m.t === 'number' && m.t <= N.tick) { conn.ack = m.t; conn.ackAt = performance.now(); conn.stuck = +m.b || 0; }
  else if (m.k === 'name' && !N.playing) { x.name = String(m.name || x.name).slice(0, 14); pushLobby(); }
  else if (m.k === 'team' && !N.playing && (m.team === 0 || m.team === 1) && x.team !== m.team && teamSize(m.team) < MAX_TEAM) { x.team = m.team; pushLobby(); }
  else if (m.k === 'race' && !N.playing && okRace(m.race)) { x.race = m.race; pushLobby(); }
}
// a guest's order, the first copy of it to arrive; in the order they were given
function command(conn, x, q, f, a, fast) {
  if (typeof f !== 'string' || !Array.isArray(a) || !(q > conn.q) || (fast && q > conn.q + 1)) return;
  conn.q = q; if (!N.playing || L.HOST_ONLY.has(f)) return;
  const i = N.cfg.cmdrs.findIndex(c => c.pid === x.pid); if (i >= 0) N.queue.push([i, f, a, q]);
}
function hostEdit(f, i, v) {
  const x = N.seats[i];
  if (f === 'addAI' && N.seats.length < 8 && teamSize(i) < MAX_TEAM) N.seats.push({ team: i, ai: true, diff: 'normal', race: 'random', name: 'AI', pid: null, on: true });
  else if (f === 'diff' && x && x.ai && DIFFS.includes(v)) x.diff = v;
  else if (f === 'race' && x && (x.ai || x.pid === N.pid) && okRace(v)) x.race = v; // the host sets the AIs' races and its own
  else if (f === 'drop' && x && (x.ai || x.pid !== N.pid)) { if (x.conn) { send(x.conn, { k: 'bye', why: 'The host removed you from the room.' }); try { x.conn.close(); } catch (e) { /* closed */ } } N.seats.splice(i, 1); }
  else if (f === 'swap' && x && teamSize(1 - x.team) < MAX_TEAM) x.team = 1 - x.team;
  else if (f === 'map' && MAPS[v]) N.map = v; // (a team bigger than the map's bases a side plays on a bigger one: playMap)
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
    conn.on('open', () => { opened = true; openFast(conn, m => { N.hostSeen = performance.now(); if (m.k === 't') guestRecv(m, true); }); send(conn, { k: 'hello', name: N.name || 'Player', pid: N.pid, race: myRace(), ver: VER, gz: GZ, q: N.q, files: window.LF_FILES && LF_FILES.on ? 0 : null }); }); // (files: 0 until this page has counted what it needs)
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
function guestRecv(m, fast) {
  if (!m || typeof m !== 'object') return;
  switch (m.k) {
    case 'welcome': Object.assign(N, { on: true, host: false, code: m.code }); status(''); startWorker(); render(); break;
    case 'bye': { const why = m.why || 'The host closed the connection.', was = N.playing; reset(); if (was) LF.endOnline(); status(why); render(); show(true); break; }
    case 'lobby': N.lobby = m; if (!N.playing) bringFiles(new Set(m.seats.map(x => x.race || 'human')), m.map); render(); break;
    case 'files': if (N.lobby && Array.isArray(m.f)) { m.f.forEach((p, i) => { if (N.lobby.seats[i]) N.lobby.seats[i].files = p; }); showFiles(); } break;
    case 'z': unsqueeze(N.conn, m.d).catch(e => console.error(e)); break;
    case 'start': { const l = N.early; N.early = []; begin(m.cfg, m.tick || 0, m.state || null); if (m.state) for (const x of l) if (x.a + x.n - 1 > m.tick) guestRecv(x); break; }
    case 't': {
      if (!N.playing) { if (!fast && N.lobby && N.lobby.playing) N.early.push(m); break; } // (a running match is on its way to me)
      const now = performance.now(); if (N.meter && N.tickAt) N.meter.quiet = Math.max(N.meter.quiet, now - N.tickAt); N.tickAt = now;
      if (fast && m.a > N.top + 1) break; // (one before these is missing: the other lane brings it)
      const byT = {};
      for (let t = Math.max(m.a, N.top + 1); t < m.a + m.n; t++) { const e = { t, c: [], at: now }; byT[t] = e; N.inq.push(e); N.top = t; } // (only what the other lane has not brought yet)
      for (const [t, who, f, a, q] of m.c) if (byT[t]) byT[t].c.push([who, f, a, q]);
      if (m.h) for (const [t, h] of m.h) if (byT[t]) N.expect.set(t, h);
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
  Object.assign(N, { hostSeen: 0, on: false, host: false, local: false, peer: null, conn: null, conns: [], code: '', seats: [], lobby: null, playing: false, game: null, cfg: null, seat: -1, queue: [], inq: [], early: [], out: null, awaitSnap: false, cbs: new Map() });
  N.expect.clear(); N.snapReq.clear(); N.sent.clear(); N.files = null; calmFiles(false);
}
function leave() { const was = N.playing; if (N.host) bcast({ k: 'bye', why: 'The host closed the room.' }); else if (N.conn) send(N.conn, { k: 'leave' }); reset(); if (was) LF.endOnline(); status(''); render(); }

// ---------- starting and stopping a match ----------
function begin(cfg, tick, state) {
  N.cfg = cfg; N.seat = cfg.cmdrs.findIndex(c => c.pid === N.pid);
  const g = state ? L.restore(state) : S.createGame({ mode: 'match', seed: cfg.seed, cmdrs: cfg.cmdrs, map: cfg.map });
  if (!state) { g.speed = 1; g.paused = false; }
  Object.assign(N, { game: g, playing: true, tick, top: tick, queue: [], out: null, recent: [], inq: [], sentAt: 0, acc: 0, due: 0, awaitSnap: false, desyncs: 0, acked: -1, ackAt: 0, waitFor: '', held: 0, frameAt: 0, pace: 1, spare: 0, low: 0, lowNow: 1e9, lowAt: 0, stuck: 0, stuckNow: 1e9, stuckAt: 0, lastDraw: 0, begun: performance.now(), snapAt: 0, lateTill: state ? performance.now() + 20000 : 0 });
  for (const c of N.conns) { c.ack = null; c.ackAt = 0; c.stuck = 0; }
  N.expect.clear(); N.cbs.clear(); N.sent.clear(); N.meter = newMeter(); N.tickAt = 0; if (!tick || !N.log.length) N.log = [];
  if (N.on && !N.local) { bringFiles(new Set(g.players.map(P => P.race || 'human')), cfg.map); calmFiles(true); } // (which races Random drew is known now)
  if (N.conn) { N.link = ''; linkKind(N.conn).then(k => { N.link = k; }); }
  show(false);
  LF.startGame(g, N.seat);
}
function stopMatch() { N.playing = false; N.game = null; N.inq = []; N.queue = []; N.cbs.clear(); N.sent.clear(); calmFiles(false); LF.endOnline(); }

// ---------- lobby screen ----------
function show(on) { const el = $('online'); if (!el) return; N.open = on; el.hidden = !on; if (on) render(); }
async function copyReport() { try { await navigator.clipboard.writeText(report()); return true; } catch (e) { console.warn(report()); return false; } }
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
      const mine = seats.map((x, i) => [x, i]).filter(([x]) => x.team === t), meHere = seats.some(x => !x.ai && x.pid === N.pid && x.team === t), free = S.MAPS[map].np / 2 - mine.length;
      return `<div class="team t${t}"><div class="th"><b>${TEAM[t]}</b><span class="mono mute">${mine.length}/${MAX_TEAM}</span></div>` +
        mine.map(([x, i]) => `<div class="seat${x.on === false ? ' off' : ''}"><span class="nm">${esc(x.name)}${x.pid === N.pid ? ' <i>(you)</i>' : ''}</span>
          ${!playing && ((x.ai && h) || (!x.ai && x.pid === N.pid)) ? `<select data-race="${i}" aria-label="Race">${RACE_LIST.map(r => `<option value="${r}" ${r === (x.race || 'human') ? 'selected' : ''}>${RACE_NAME[r]}</option>`).join('')}</select>` : `<span class="tag">${RACE_NAME[x.race || 'human']}</span>`}
          ${x.ai ? (h && !playing ? `<select data-diff="${i}" aria-label="AI difficulty">${DIFFS.map(d => `<option value="${d}" ${d === x.diff ? 'selected' : ''} ${dry(d, playMap()) ? 'disabled' : ''}>${DIFF_NAME[d]}${dry(d, playMap()) ? ' (needs a sea)' : ''}</option>`).join('')}</select>` : `<span class="tag">AI · ${DIFF_NAME[x.diff]}</span>`)
            : `<span class="tag${filesText(x) ? ' load' : ''}" data-files="${i}">${filesText(x) || whoText(x)}</span>`}
          ${h && !playing && (x.ai || x.pid !== N.pid) ? `<button class="x" data-swap="${i}" title="Move to the other team">⇄</button><button class="x" data-drop="${i}" title="Remove">✕</button>` : ''}</div>`).join('') +
        (!playing && mine.length < MAX_TEAM ? `<div class="nrow">${h ? `<button data-addai="${t}">+ AI</button>` : ''}${!meHere && !h ? `<button data-team="${t}">Join ${TEAM[t]}</button>` : ''}${!meHere && h ? `<button data-myteam="${t}">Move here</button>` : ''}</div>` : '') +
        (!playing && mine.length && free > 0 ? `<small class="mute">${free > 1 ? `The ${free} bases left over get AIs.` : 'The base left over gets an AI.'}</small>` : '') + '</div>';
    };
    const ready = seats.some(x => x.team === 0) && seats.some(x => x.team === 1), map = (N.host ? (N.playing && N.cfg ? N.cfg.map : playMap()) : N.lobby && N.lobby.map) || 'lane';
    const most = Math.max(...[0, 1].map(t => seats.filter(x => x.team === t).length)), fits = k => S.MAPS[k].np / 2 >= most; // only maps with a base for each player of the bigger team
    const mapRow = `<div class="nrow"><span class="mono mute">Map</span>${h && !playing ? `<select id="n-map" aria-label="Map">${Object.keys(MAPS).map(k => `<option value="${k}" ${k === map ? 'selected' : ''} ${fits(k) ? '' : 'disabled'}>${MAPS[k]}</option>`).join('')}</select>` : `<b>${MAPS[map] || MAPS.lane}</b>`}${most > 1 && !playing ? `<small class="mute">Every player gets a base of their own: ${most > 2 ? 'three a side play in the valleys' : 'a team of two plays on the island or in the valleys'}.</small>` : ''}</div>`;
    body = (N.local ? `<p>Offline match: set up both teams, then start. Every seat except yours is an AI.</p>`
      : `<div class="nrow" style="justify-content:space-between"><div><div class="eyebrow">Room code</div><div class="code">${esc(N.code)}</div></div>
        <div class="nrow">${onWeb ? '<button id="n-copy">Copy invite link</button>' : ''}</div></div>
        ${h ? (onWeb ? `<small class="mute">Send your friends the code, or this link: <span class="mono" style="user-select:all">${esc(link)}</span></small>`
          : '<small class="mute">Send your friends this code. They open the same game file, press Play online and join with it. (An invite link needs the game on a website, such as GitHub Pages.)</small>') : ''}`) +
      mapRow + `<div class="teams">${col(0)}${col(1)}</div>` + (map === 'island' ? `
      <small class="mute">The island map: each team has two bases with the sea between them, and the only way across is the shallows round the island in the middle. A team's 1st player takes the north base, its 2nd the south one (an empty base gets an AI). Half of every army marches on each enemy base, and a team loses when both its HQs fall.</small>` : map === 'valleys' ? `
      <small class="mute">The valleys: each team has three bases, each in a valley of its own between two mountain ridges, and all of them open into one big middle, where the armies meet. No water. A team's 2nd player takes the middle base, its 1st and its 3rd the ones beside it (an empty base gets an AI). Every army parts evenly between the three enemy bases, and a team loses when all three of its HQs have fallen.</small>` : '') + `
      <small class="mute">Every player has their own base, Age, Material, perks and research, and nobody shares them; allies share the army and what they see. A team takes up to three players or AIs. Perks come from your HQ's perk market: two in each Age.</small>
      <div class="nrow">${playing ? `<span class="mono" style="color:var(--amber)">Match in progress${N.playing ? '' : ': it opens as soon as the battle is here'}</span>${N.playing ? '<button class="primary" id="n-resume">Return to the battle</button>' : ''}${h ? '<button id="n-backlobby">End match for everyone</button>' : ''}`
        : h ? `<button class="primary" id="n-start" ${ready ? '' : 'disabled'}>Start match</button>${ready ? '' : '<span class="mono mute">Each team needs a player or an AI.</span>'}` : '<span class="mono" style="color:var(--amber)">Waiting for the host to start…</span>'}
        ${h && !N.local && N.log.length ? '<button id="n-report" title="How fast everyone\'s computer and connection was, ten seconds at a time">Copy lag report</button>' : ''}<button class="danger" id="n-leave">${N.local ? 'Cancel' : h ? 'Close the room' : 'Leave'}</button></div>`;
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
  else if (id === 'n-start') {
    const wait = N.local || b.dataset.armed ? '' : N.seats.filter(filesText).map(x => `${x.name} ${x.files}%`).join(', ');
    if (!wait) { startMatch(); return; }
    b.dataset.armed = 1; b.textContent = 'Start anyway'; N.warned = true; status(`Still loading the game's models: ${wait}. It is better to wait until everyone is done: during the match they load slowly.`);
  }
  else if (id === 'n-report') copyReport().then(ok => { b.textContent = ok ? 'Copied' : 'Could not copy'; });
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
  order, frame, skipDraw, show, render, leave, backToLobby,
  playing: () => N.playing, isHost: () => N.host, online: () => N.on && !N.local, local: () => N.local, seat: () => N.seat,
  race: () => (seatsView().find(x => !x.ai && x.pid === N.pid) || {}).race || null, // the race my seat has picked in the room
  report, copyReport, logged: () => N.log.length,
  info: () => ({ code: N.code, ping: N.ping, files: filesText({ files: N.files }), guests: N.host ? N.seats.filter(x => x.conn).map(x => ({ name: x.name, ping: x.ping || 0, stuck: x.conn.stuck || 0, files: filesText(x) })) : [], desyncs: N.desyncs, snaps: N.snaps, tick: N.tick, host: N.host, local: N.local, players: seatsView().filter(x => !x.ai).length, behind: N.host ? 0 : N.inq.length, waitFor: N.host ? N.waitFor || '' : '' }),
  _N: N // tests
};
// an invite link opens the online screen with the code filled in
if (new URLSearchParams(location.search).get('join') || /^#join-/.test(location.hash)) setTimeout(() => { LF.closeTitle(); show(true); status("You've been invited. Type your name and press Join."); }, 0);
})();
