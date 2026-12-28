/* The game's files, kept on the player's computer. The public site's models, sounds and music come to 740 MB, and GitHub Pages
   marks every file as new each time the site is updated. So browsers fetched all of it again after every update, 60 to 150 MB at
   each new Age and in the middle of the match: over the same line as an online battle's orders, which then came late (GEP
   2026-12-28: friends "were doing everything with a delay").
   - The page lists its files (window.LF_LIST, written by tools/publish-pages.js: path -> [size, the mark of what is in it]). A file on
     the list is fetched once and kept in the browser's storage under its mark, so an update only brings the files that changed.
     fetch() answers from there: nothing else in the game needs to know (as next/packs.js does on claude.ai).
   - ahead(races, sea): what a match of these races needs comes while the players are still in the room, the first Age first.
   - calm(true) while an online battle runs: whatever is still missing comes one small piece at a time, so that the line always has
     room for the orders.
   It all happens in a worker (this same file), off the game's thread. Without a list (the prototype, a checkout), a worker or the
   browser's storage the page fetches as it always did. */
(function () {
'use strict';
if (typeof window === 'undefined') return keeper();
const LIST = window.LF_LIST, me = document.currentScript && document.currentScript.src;
if (!LIST || !me || !window.fetch || window.LF_FILES) return;
const plain = window.fetch.bind(window), base = new URL('.', document.baseURI).href, asked = new Map();
let W = null, ids = 0, last = '';

// the file's bytes as an answer to fetch(): arrayBuffer() hands them over without a copy
function answer(path, buf) {
  const type = /\.mp3$/.test(path) ? 'audio/mpeg' : /\.json$/.test(path) ? 'application/json' : 'application/octet-stream';
  const text = async () => new TextDecoder().decode(buf);
  return Object.assign(new Response(null, { status: 200, headers: { 'content-type': type } }),
    { arrayBuffer: async () => buf, text, json: async () => JSON.parse(await text()), blob: async () => new Blob([buf], { type }) });
}
const get = path => new Promise((ok, no) => { const id = ++ids; asked.set(id, m => (m.buf ? ok(answer(path, m.buf)) : no(new Error(m.err)))); W.postMessage({ k: 'get', id, path }); });
function stop() { if (W) W.terminate(); W = null; F.on = false; F.need = F.have = 0; const all = [...asked.values()]; asked.clear(); for (const f of all) f({ err: 'no worker' }); } // (what was asked for is fetched the plain way)
const pathOf = what => {
  const u = typeof what === 'string' ? what : what instanceof URL ? what.href : what && what.url; if (!u) return null;
  const h = new URL(u, base).href.split(/[?#]/)[0], p = h.startsWith(base) ? h.slice(base.length) : ''; return LIST[p] ? p : null;
};

// What a match needs, in the order it will: Age by Age, first what every race shares. A pack's name says what it is for:
// skins-a3-orc (Age 3, one race), blds-a2-elf-sea (only where the map has a sea). Left out: shared packs that nothing is drawn from since every
// race has its own buildings and ships (blds-index-<race>.json comes before them).
const RACE = { human: 'hum', orc: 'orc', elf: 'elf', dwarf: 'dwf' };
const IDLE = /^(blds-a\d-(all|hq|prop|sea|ram|works)|blds-a1-\w+2|ships-a[2-4])\.pack$/;
function matchFiles(races, sea) {
  const own = new Set([...races].map(r => RACE[r])), any = own.has(undefined), out = []; // any: a seat on Random. Age 1 of every race, the rest once the match has drawn one
  for (const path of Object.keys(LIST)) {
    const m = /^assets\/(next|music)\/([^/]+)$/.exec(path); if (!m || IDLE.test(m[2])) continue;
    const w = m[2].replace(/\.\w+$/, '').split('-'), race = w.find(x => Object.values(RACE).includes(x)), age = +((w.find(x => /^a\d$/.test(x)) || 'a1')[1]), music = m[1] === 'music';
    if ((race && !own.has(race) && !(any && age === 1)) || (!sea && (w[0] === 'ships' || w.includes('sea')))) continue;
    out.push([age + (music ? 0.5 : race ? 0.2 : 0) + (/^skins/.test(w[0]) ? 0 : 0.1), path]);
  }
  return out.sort((a, b) => a[0] - b[0]).map(x => x[1]);
}

const F = window.LF_FILES = {
  on: false, told: null, // on: files are kept here; told(): called when need or have changed
  need: 0, have: 0, matchFiles, // bytes: what ahead() was asked to bring, and how much of it is here
  // how much of the match's files is here: 0 to 1; null where nothing is kept
  share: () => (F.need ? Math.min(1, F.have / F.need) : null),
  ahead(races, sea) { const k = [...races].sort() + '/' + !!sea; if (!W || k === last) return; last = k; W.postMessage({ k: 'ahead', paths: matchFiles(races, sea) }); },
  calm(on) { if (W) W.postMessage({ k: 'calm', on: !!on }); },
  stats: () => new Promise(ok => { if (!W) return ok(null); asked.set(++ids, ok); W.postMessage({ k: 'stats', id: ids }); }) // (tests)
};
window.fetch = (what, opt) => { const p = W && !opt ? pathOf(what) : null; return p ? get(p).catch(() => plain(what, opt)) : plain(what, opt); };
try {
  W = new Worker(me); W.onerror = e => { if (e.preventDefault) e.preventDefault(); stop(); };
  W.onmessage = ({ data: m }) => { if (m.k === 'open') { F.on = m.on; return; } if (m.k === 'now') { F.need = m.need; F.have = m.have; if (F.told) F.told(); return; } const f = asked.get(m.id); asked.delete(m.id); if (f) f(m); };
  W.postMessage({ k: 'start', list: LIST, base });
} catch (e) { W = null; }

// ---------- the worker ----------
function keeper() {
  // LANES files at once, in pieces of BIG bytes. While an online battle runs, one piece at a time, of the size that holds the line for about HOLD ms
  const BOX = 'lf-files', LANES = 4, BIG = 4 << 20, SMALL = 24 << 10, LARGE = 512 << 10, HOLD = 25;
  let list = {}, base = '', box = null, opened = null, calm = false, piece = 96 << 10, busy = 0, ahead = [], crowd = 0, told = 0, later = 0;
  const kept = new Set(), jobs = new Map(), skip = new Set(), count = { kept: 0, came: 0, bytes: 0, pieces: 0 }; // kept: in the box, under their marks; jobs: path -> a file on its way
  const mark = p => base + p + '?' + list[p][1], size = p => list[p][0];
  async function open() {
    try {
      box = await caches.open(BOX); const now = new Set(Object.keys(list).map(mark));
      for (const r of await box.keys()) if (now.has(r.url)) kept.add(r.url); else await box.delete(r); // (what an update replaced goes)
    } catch (e) { box = null; } // (a private window, storage turned off)
  }
  const sha = async buf => [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf)).subarray(0, 8)].map(b => b.toString(16).padStart(2, '0')).join('');
  const give = (id, buf) => postMessage({ id, buf }, [buf]);

  onmessage = async ({ data: m }) => {
    if (m.k === 'start') { list = m.list; base = m.base; opened = open(); await opened; postMessage({ k: 'open', on: !!box }); return; }
    await opened;
    if (m.k === 'get') get(m.path, m.id);
    else if (m.k === 'ahead') { ahead = box ? m.paths : []; pump(); }
    else if (m.k === 'calm') { calm = m.on; if (calm) for (const j of jobs.values()) if (j.stop) j.stop.abort(); pump(); } // (what has come of them stays)
    else if (m.k === 'stats') postMessage({ id: m.id, ...count, box: !!box, files: kept.size, calm, piece, jobs: [...jobs.values()].map(j => [j.path, j.got, j.asked.length]) });
  };
  async function get(path, id) {
    if (kept.has(mark(path))) try {
      const r = await box.match(mark(path)), buf = r && await r.arrayBuffer();
      if (buf && buf.byteLength === size(path)) { count.kept++; return give(id, buf); }
    } catch (e) { /* the browser cleared it: fetch it again */ }
    kept.delete(mark(path)); job(path).asked.push(id); pump();
  }
  const job = path => { let j = jobs.get(path); if (!j) jobs.set(path, j = { path, all: size(path), got: 0, parts: [], cut: false, whole: false, asked: [], going: false, stop: null, fails: 0, rest: 0 }); return j; };
  // what comes next: what the game waits for, in the order it asked, then what it will need
  function next() {
    const t = performance.now(), free = j => !j.going && j.rest <= t;
    for (const tune of [false, true]) for (const j of jobs.values()) if (j.asked.length && free(j) && /\.mp3$/.test(j.path) === tune) return j; // (music last)
    if (t >= crowd) for (const p of ahead) if (!kept.has(mark(p)) && !skip.has(p) && free(job(p))) return job(p);
    return null;
  }
  function pump() {
    while (busy < (calm ? 1 : LANES)) {
      const j = next(); if (!j) break;
      busy++; j.going = true; j.stop = new AbortController();
      fetchPiece(j).then(() => (j.got >= j.all ? finish(j) : null)).catch(e => failed(j, e)).then(() => { busy--; j.going = false; j.stop = null; pump(); });
    }
    tell();
  }
  async function fetchPiece(j) {
    const gentle = calm && !j.whole, want = j.whole || !box ? Infinity : gentle ? piece : BIG, to = Math.min(j.all, j.got + want) - 1, whole = !j.got && to === j.all - 1;
    const r = await fetch(base + j.path, { cache: box ? 'no-store' : 'default', signal: j.stop.signal, headers: whole ? {} : { range: `bytes=${j.got}-${to}` } });
    if (!r.ok) throw Object.assign(new Error(r.status + ' ' + j.path), { busy: r.status === 429 || r.status === 503 });
    const cut = r.status === 206, all = cut && +(/\/(\d+)$/.exec(r.headers.get('content-range') || '') || [])[1] || j.all;
    if (!cut || all !== j.all) { j.got = 0; j.parts = []; } // (a server that does not cut files sends all of it; another length: the site was updated since this page was opened)
    if (all !== j.all) { j.all = all; throw new Error('changed ' + j.path); }
    const t0 = performance.now(), rd = r.body.getReader(); let n = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; j.parts.push(value); j.got += value.length; n += value.length; tell(); }
    if (cut) j.cut = true; else j.all = j.got;
    count.bytes += n; count.pieces++;
    if (gentle && n > want * 0.9) { const ms = performance.now() - t0; piece = Math.max(SMALL, Math.min(LARGE, piece * (ms > HOLD ? 0.7 : ms < HOLD / 2 ? 1.3 : 1))) | 0; } // (as large as the line takes in its stride)
  }
  async function finish(j) {
    const buf = await new Blob(j.parts).arrayBuffer(), right = !!box && await sha(buf) === list[j.path][1];
    // Another content than the list says: the page is older than the site. It is used, not kept; but pieces of before and after an update make no file
    if (box && !right && j.cut) { Object.assign(j, { got: 0, all: size(j.path), parts: [], cut: false, whole: true }); return; }
    const ids = j.asked, copy = right ? new Response(buf) : null; j.asked = []; count.came++;
    ids.forEach((id, i) => give(id, i < ids.length - 1 ? buf.slice(0) : buf));
    if (!right) skip.add(j.path);
    else try { await box.put(mark(j.path), copy); kept.add(mark(j.path)); } catch (e) { ahead = []; skip.add(j.path); } // (the computer's disk is full)
    jobs.delete(j.path); for (const id of j.asked) get(j.path, id); // (it counts as on its way until it is put away, or the next lane would fetch it again; what was asked for meanwhile is answered now)
  }
  function failed(j, e) {
    if (j.stop && j.stop.signal.aborted) return; // (calm: it goes on from where it was, gently)
    if (e && e.busy) { if (!j.asked.length) { crowd = performance.now() + 30000; setTimeout(pump, 30020); return; } j.fails = 9; } // (the server wants fewer requests: what is not needed yet waits, the rest is asked for in one go, by the page)
    if (j.asked.length && ++j.fails >= 3) { jobs.delete(j.path); for (const id of j.asked) postMessage({ id, err: String(e && e.message || e) }); return; } // (the page fetches it the plain way)
    if (!j.asked.length && ++j.fails >= 5) { jobs.delete(j.path); skip.add(j.path); return; }
    j.rest = performance.now() + 1000 * j.fails; setTimeout(pump, 1000 * j.fails + 20);
  }
  function tell() {
    const t = performance.now(); if (t - told < 200) { if (!later) later = setTimeout(() => { later = 0; tell(); }, 210); return; }
    told = t; let need = 0, have = 0;
    for (const p of ahead) { need += size(p); const j = jobs.get(p); have += kept.has(mark(p)) || skip.has(p) ? size(p) : j ? Math.min(j.got, size(p)) : 0; }
    postMessage({ k: 'now', need, have });
  }
}
})();
