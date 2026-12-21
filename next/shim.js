/* Lanefront: hands the game to the 3D view (next/*.js, three.js WebGPU with a WebGL 2 fallback, loaded from a CDN through the
   page's import map). It is the game's only view: the classic one (view3d.js) was taken out on 2026-12-19 and is kept on the
   branch claude/classic-view-archive.
   Loaded right before ui.js. ui.js calls View3D.init while it loads, before an ES module can be ready, so window.View3D starts
   as a stand-in that answers at once and forwards everything to the view once its module has loaded. If the WebGPU device is
   lost mid-game, the view starts again on WebGL 2. #webgl (or ?webgl) in the address skips WebGPU.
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
  top(o) { return ready() && real.top ? real.top(o) : null; },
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
// start the view (force: WebGL 2 even where WebGPU is there). If the WebGPU device is lost mid-game, start again on WebGL 2.
function launch(force) {
  const [stage, overlay, S] = args, url = root.LF_NEXT_URL || new URL('next/view.js', document.baseURI).href; // (the single-file build sets LF_NEXT_URL)
  import(url).then(m => m.createView(stage, overlay, S, { forceWebGL: force, onLost: info => relaunch(info) })).then(v => {
    real = v;
    if (state.side) v.setSide(state.side);
    v.covers(state.covers);
    if (state.view) v[state.view[0]].apply(v, state.view[1]);
    if (state.cam) v.camera(state.cam);
    root.dispatchEvent(new CustomEvent('lf-renderer', { detail: { mode: 'next', backend: v.gpu().backend } }));
  }).catch(err => { if (force || !relaunching) fail(err, force); else launch(true); });
}
let relaunching = false;
function relaunch(info) {
  if (relaunching) return; relaunching = true;
  console.warn('3D view: the WebGPU device was lost, going on with WebGL 2', info);
  const old = real; real = null;
  if (old) { try { state.cam = old.camera(); state.side = old.side(); } catch (e) { /* gone */ } try { old.dispose(); } catch (e) { /* gone */ } }
  launch(true);
}
// WebGPU would not start: try WebGL 2 once; if that fails too, say why on the title screen (the game cannot be drawn)
function fail(err, wasWebGL) {
  if (!wasWebGL && !relaunching) { relaunching = true; console.warn('3D view: could not start on WebGPU, trying WebGL 2', err); launch(true); return; }
  dead = true;
  console.error('3D view: could not start', err);
  root.dispatchEvent(new CustomEvent('lf-renderer', { detail: { mode: 'none', error: String(err && err.message || err) } }));
  const n = document.getElementById('gfxNote');
  if (n) { n.hidden = false; n.textContent = 'The 3D view could not start in this browser (' + (err && err.message || err) + '). It needs an up-to-date Chrome, Edge or Firefox with graphics acceleration on, and an internet connection for three.js.'; }
}
root.View3D = shim;
})(typeof window !== 'undefined' ? window : globalThis);
