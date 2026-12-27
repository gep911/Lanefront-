/* Lanefront: hands the game to the 3D view (next/*.js, three.js WebGPU with a WebGL 2 fallback, loaded from a CDN through the
   page's import map). It is the game's only view: the classic one (view3d.js) was taken out on 2026-12-19 and is kept on the
   branch claude/classic-view-archive.
   Loaded right before ui.js. ui.js calls View3D.init while it loads, before an ES module can be ready, so window.View3D starts
   as a stand-in that answers at once and forwards everything to the view once its module has loaded. If the graphics
   device is lost mid-game, the view starts again (relaunch below). #webgl (or ?webgl) in the address skips WebGPU.
   The sim, the rules and the interface don't depend on it: the view only draws the game state. */
(function (root) {
'use strict';
try { root.localStorage.removeItem('lf.view'); } catch (e) { /* private mode: nothing was kept */ } // the old view switch's setting
root.LF_RENDERER = 'next';

let real = null, dead = false, args = null;
const state = { side: 0, covers: [], cam: null, view: null }; // calls made before the view was ready, replayed once it is
const ready = () => real && !dead;
const shim = {
  next: true,
  init(stage, overlay, S) {
    args = [stage, overlay, S];
    let force = false; try { force = /(^#|[#&])webgl\b/.test(location.hash || '') || /[?&]webgl\b/.test(location.search || ''); } catch (e) { /* no address */ }
    launch(force);
    return true;
  },
  groundAt(x, y) { return ready() ? real.groundAt(x, y) : 0; },
  toScreen(x, y, h) { return ready() ? real.toScreen(x, y, h) : { x: -9999, y: -9999, behind: true }; },
  drawn(o) { return ready() && real.drawn ? real.drawn(o) : o; },
  pick(sx, sy, h) { return ready() ? real.pick(sx, sy, h) : null; },
  height(o) { return ready() ? real.height(o) : 0; },
  barLift(o) { return ready() && real.barLift ? real.barLift(o) : 1; },
  top(o) { return ready() && real.top ? real.top(o) : null; },
  head(o) { return ready() && real.head ? real.head(o) : null; },
  covers(list) { state.covers = list || []; if (ready()) real.covers(list); },
  zoom(f, sx, sy) { if (ready()) real.zoom(f, sx, sy); },
  dragStart(sx, sy) { return ready() ? real.dragStart(sx, sy) : null; },
  dragTo(s, sx, sy) { if (ready()) real.dragTo(s, sx, sy); },
  fit() { if (ready()) real.fit(); else state.view = ['fit', []]; },
  home() { if (ready()) real.home(); else state.view = ['home', []]; },
  focus(x, w, y) { if (ready()) real.focus(x, w, y); else state.view = ['focus', [x, w, y]]; },
  setSide(s) { state.side = s ? 1 : 0; if (ready()) real.setSide(s); },
  side() { return ready() ? real.side() : state.side; },
  zoomLevel() { return ready() ? real.zoomLevel() : 1; },
  camera(c) { if (ready()) return real.camera(c); if (c) state.cam = c; return state.cam || { dist: 600, tx: 0, tz: 0, home: true }; },
  quality(q, a) { return ready() ? real.quality(q, a) : 1; },
  gpu() { return ready() ? real.gpu() : { name: '', soft: false }; },
  gfx(l, a) { if (ready()) return real.gfx(l, a); let s = {}; try { s = JSON.parse(localStorage.getItem('lf.gfx') || '{}') || {}; } catch (e) { /* none */ } return { level: s.level != null ? s.level : 3, auto: s.auto != null ? !!s.auto : true, post: 1, pixelRatio: 1, avg: 0 }; },
  stats() { return ready() ? real.stats() : null; },
  render(g, o) { if (ready()) real.render(g, o); },
  onEvent(e, see) { if (ready()) real.onEvent(e, see); },
  reset() { if (ready()) real.reset(); },
  get real() { return real; }
};
// start the view (force: WebGL 2 even where WebGPU is there). If the graphics device is lost mid-game, start again.
function launch(force) {
  const [stage, overlay, S] = args, url = root.LF_NEXT_URL || new URL('next/view.js', document.baseURI).href; // (the single-file build sets LF_NEXT_URL)
  const turn = ++launches; // (a view that comes up after it was given up on, or that reports its loss twice, is not the one in charge)
  import(url).then(m => m.createView(stage, overlay, S, { forceWebGL: force, onLost: info => { if (turn === launches) relaunch(info, force); } })).then(v => {
    if (turn !== launches) { v.dispose(); return; }
    real = v;
    if (state.side) v.setSide(state.side);
    v.covers(state.covers);
    if (state.view) v[state.view[0]].apply(v, state.view[1]);
    if (state.cam) v.camera(state.cam);
    root.dispatchEvent(new CustomEvent('lf-renderer', { detail: { mode: 'next', backend: v.gpu().backend } }));
  }).catch(err => { if (turn === launches) fail(err, force); });
}
// The graphics device went away (the driver started again, the computer woke up, the card was busy elsewhere), or WebGPU could not
// finish a frame. A lost WebGPU device is a passing thing: WebGPU again, the first time in ten minutes. After that, and after a
// frame it cannot draw (it would fail the same way again), WebGL 2. A lost WebGL 2 context starts again too, as often as it
// takes: once was all it got before, and the picture then stood still until the page was loaded again.
const AGAIN = 6e5, losses = []; // losses: when the last ones were
let launches = 0;
function relaunch(info, wasWebGL) {
  const now = Date.now(), why = info && info.reason, old = real;
  while (losses.length && now - losses[0] > AGAIN) losses.shift();
  losses.push(now); launches++; real = null;
  const gl = wasWebGL || (old && old.gpu().backend !== 'WebGPU') || why === 'frame' || why === 'error' || losses.length > 1;
  console.warn('3D view: the graphics device was lost, going on with ' + (gl ? 'WebGL 2' : 'WebGPU'), info && info.message || info);
  if (old) { try { state.cam = old.camera(); state.side = old.side(); } catch (e) { /* gone */ } try { old.dispose(); } catch (e) { /* gone */ } }
  // (straight away; when it keeps going, a little later each time, 20 seconds at most)
  setTimeout(launch, losses.length < 3 ? 0 : Math.min(20000, 1000 * 2 ** (losses.length - 3)), gl);
}
// the view would not start. WebGPU: try WebGL 2. WebGL 2, in a game that was being drawn: the driver may still be starting again,
// so try some more. Else say why on the title screen (the game cannot be drawn)
let shown = false;
root.addEventListener('lf-renderer', e => { if (e.detail.mode === 'next') { shown = true; tries = 0; } });
let tries = 0;
function fail(err, wasWebGL) {
  if (!wasWebGL) { console.warn('3D view: could not start on WebGPU, trying WebGL 2', err); launch(true); return; }
  if (shown && tries++ < 8) { console.warn('3D view: could not start again, trying once more', err); setTimeout(launch, 1000 * tries, true); return; }
  dead = true;
  console.error('3D view: could not start', err);
  root.dispatchEvent(new CustomEvent('lf-renderer', { detail: { mode: 'none', error: String(err && err.message || err) } }));
  const n = document.getElementById('gfxNote');
  if (n) { n.hidden = false; n.textContent = 'The 3D view could not start in this browser (' + (err && err.message || err) + '). It needs an up-to-date Chrome, Edge or Firefox with graphics acceleration on, and an internet connection for three.js.'; }
}
root.View3D = shim;
})(typeof window !== 'undefined' ? window : globalThis);
