// Lanefront "next" renderer: the stage. WebGPU renderer (three.js falls back to WebGL 2 on its own when the browser has no
// WebGPU) and the graphics levels. It lights and finishes the picture in one of two ways:
//   - the battle (view.js asks for it: o.storm): a sun that moves through the day, weather, soft shadows, ambient occlusion, fog lit
//     by the sun and the finishing effects: sky.js, light.js, mist.js, finish.js (GEP 2026-12-26)
//   - the model boards (gallery.js): three.js's own lights and a clear late-afternoon sun
import * as THREE from 'three/webgpu';
import { pass, mrt, output, normalView, vec3, vec4, float, mix, dot, smoothstep, length, screenUV, Fn } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { createAgain } from './again.js';
import { AIR } from './air.js';
import { FRONT } from './front.js';
import { LOOK, ON, createFinish } from './finish.js';
import { behind, markBattle } from './frame.js';
import { LAMP, LitMaterial, SHADE, createShadow } from './light.js';
import { LOW } from './mist.js';
import { WARM, showPools, sortPools } from './rig.js';
import { SUN, createSky } from './sky.js';

// Graphics levels, the same five the old view had (ui.js shows them as Lowest..High and Auto moves between them):
// res = picture resolution (x devicePixelRatio, capped), most = and at most this many million pixels, shadow = shadow map size,
// every = redraw shadows every Nth frame, fx = share of particles, decor = share of the scenery past the map's edge, post = 0
// none, 1 glow + grade, 2 + AO (the model boards; in the battle a sign of how much there is). The rest is the battle's:
// seek, taps = looks at the shadow map for a shadow's softness and for its edge; sides, steps = ambient occlusion: directions,
// looks along each; air = looks through the air for the sun's shafts, fine = the thin mist they show in; bloom = how wide it
// spreads; dof = depth of field; smaa = smooth edges; water = 0 the sky in it, 1 and what stands round it too; smoke = it throws a
// shadow; rain = how many streaks
export const LEVELS = [
  { res: 0.67, most: 0.7, shadow: 1024, every: 2, fx: 0.25, decor: 0.35, post: 0, seek: 4, taps: 5, sides: 0, steps: 0, air: 0, fine: 0, bloom: 2, dof: 0, smaa: 0, water: 0, smoke: 0, rain: 0.15 },
  { res: 1, most: 1.4, shadow: 1024, every: 1, fx: 0.45, decor: 0.6, post: 0, seek: 5, taps: 6, sides: 1, steps: 3, air: 0, fine: 1, bloom: 3, dof: 0, smaa: 1, water: 0, smoke: 0, rain: 0.3 },
  { res: 1.5, most: 2.1, shadow: 2048, every: 1, fx: 0.7, decor: 1, post: 0, seek: 6, taps: 8, sides: 2, steps: 2, air: 3, fine: 1, bloom: 4, dof: 0, smaa: 1, water: 1, smoke: 1, rain: 0.55 },
  { res: 2, most: 3.7, shadow: 2048, every: 1, fx: 0.85, decor: 1, post: 1, seek: 6, taps: 9, sides: 2, steps: 3, air: 4, fine: 1, bloom: 4, dof: 1, smaa: 1, water: 1, smoke: 1, rain: 0.8 },
  { res: 2, most: 8.3, shadow: 4096, every: 1, fx: 1, decor: 1, post: 2, seek: 8, taps: 12, sides: 2, steps: 4, air: 6, fine: 1, bloom: 4, dof: 1, smaa: 1, water: 1, smoke: 1, rain: 1 }];

export const SKY = { haze: new THREE.Color('#c3cfca'), sun: new THREE.Color('#ffd9a8'), hemiSky: new THREE.Color('#bcd2f0'), hemiGround: new THREE.Color('#857350') };

// A new kind of thing in view needs its shaders written and a pipeline made on the graphics card. three.js does both inside the
// frame, and the card holds the picture until its part is done: 200 ms the first time a new model or effect came into view (GEP
// 2026-12-22, "serious fps issues"; measured on their card). In a battle the new thing waits instead of the picture: the
// pipelines are made aside and the thing is drawn from the first frame that has them, and the shaders are written for a few
// new things a frame (`ms`, more on a slow machine). Effects not in use yet are made ready too, so none starts late.
// (three.js 0.187 internals: compileAsync() does the same, but only for a whole scene at once and while nobody plays.)
function quietStarts(renderer, scene) {
  const N = renderer._nodes, P = renderer._pipelines, G = renderer._geometries, B = renderer._bindings, needs = N.needsRefresh, warm = new WeakSet(), Q = { late: 0, making: 0, built: 0, longest: 0, ms: 8 };
  const aside = { push(p) { Q.making++; p.finally(() => Q.making--); } };
  let spent = 0, last = 0, skip = null, held = [];
  N.needsRefresh = function (ro) {
    if (ro.scene !== scene || built(ro) || N.nodeBuilderCache.has(ro.initialCacheKey)) return needs.call(N, ro);
    if (spent > Q.ms) { skip = ro; Q.late++; return 0; } // (0: nothing to refresh; not ready, so it is not drawn)
    const t = performance.now(); ro.getNodeBuilderState(); const d = performance.now() - t; spent += d; Q.built++; if (d > Q.longest) Q.longest = d;
    return needs.call(N, ro);
  };
  // something that goes, or whose pool grows, before its shader was built: three.js would build it only to clean up after it, outside
  // the picture and so for the wrong targets, and hand that shader to everything like it (GEP's card, 2026-12-22: "Color target has
  // no corresponding fragment stage output", and a page's models stay hidden)
  const built = ro => N.get(ro).nodeBuilderState !== undefined;
  for (const [o, k] of [[G, 'deleteNodeAttributes'], [B, 'deleteForRender']]) { const f = o[k]; o[k] = function (ro) { if (built(ro)) f.call(this, ro); }; }
  P.updateForRender = function (ro) { if (ro === skip) { skip = null; return; } P.getForRender(ro, ro.scene === scene ? aside : null); };
  const idle = m => m.visible === false && !warm.has(m) && (m.isInstancedMesh ? m.count === 0 : m.isMesh && m.geometry.isInstancedBufferGeometry && m.geometry.instanceCount === 0);
  Q.before = () => {
    const now = performance.now(), dt = now - last; last = now; spent = 0; Q.ms = Math.max(8, Math.min(200, dt * 0.5)); Q.late = 0; held = [];
    const hold = m => { held.push(m); m.visible = m.held = true; return held.length > 3; }; // (shown with no copies: made ready, nothing drawn; four a frame)
    for (const c of scene.children) if (idle(c) ? hold(c) : c.isGroup && c.visible && c.children.some(m => idle(m) && hold(m))) break;
  };
  let asked = []; // new models waiting to be made ready (rig.js warmUp): [mesh, done]
  Q.after = () => {
    for (const m of held) { m.visible = m.held = false; if (!Q.late) warm.add(m); } Q.waiting = Q.late + Q.making;
    if (asked.length && !Q.making) asked = asked.filter(([m, done]) => !warm.has(m) || done());
  };
  Q.mesh = make => new Promise(ok => { const m = make(scene); m.visible = false; asked.push([m, () => { ok(); return false; }]); }); // (the empty pool stays: its pipeline goes with its last user)
  return Q;
}

// three.js hands every pass to the card on its own, thirty a frame, and each hand-over costs the browser's graphics process and the
// card a pause of its own (on GEP's PC 2 ms a frame, more than all the passes' work). So while a frame is drawn they are kept, and go
// together. Whatever is written to a buffer or a texture must not reach the passes recorded before it: those go first.
function joinPasses(q) {
  const own = Object.getPrototypeOf(q), kept = []; let on = false; // (its own methods, looked up when they are called: the tests count them)
  const send = () => { if (kept.length) { own.submit.call(q, kept); kept.length = 0; } };
  q.submit = list => { if (on) for (const c of list) kept.push(c); else own.submit.call(q, list); };
  for (const k of ['writeBuffer', 'writeTexture', 'copyExternalImageToTexture', 'onSubmittedWorkDone']) q[k] = function () { send(); return own[k].apply(q, arguments); };
  return { open() { on = true; }, close() { on = false; send(); } };
}

export async function createStage(host, o = {}) {
  const renderer = new THREE.WebGPURenderer({ antialias: !o.storm, depth: !o.storm, powerPreference: 'high-performance', forceWebGL: !!o.forceWebGL });
  renderer.onDeviceLost = info => { if (o.onLost) o.onLost(info); }; // (WebGPU: the graphics device went away)
  // a WebGPU error the renderer did not catch itself (out of graphics memory, a buffer it could not make): one of those can
  // leave every later frame unfinished, so the whole view goes black (GEP 2026-12-21, as an Iron champion stepped out). Start
  // again on WebGL 2 then, as when the device is lost (shim.js relaunch)
  renderer.onError = info => { console.warn('3D view: WebGPU error', info && info.type, info && info.message); if (o.onLost && renderer.backend && renderer.backend.isWebGPUBackend) o.onLost(Object.assign({ reason: 'error' }, info)); };
  await renderer.init();
  const backend = renderer.backend && renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
  const cv = renderer.domElement;
  cv.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;display:block';
  if (o.before) host.insertBefore(cv, o.before); else host.appendChild(cv);
  const storm = !!o.storm; // (the battle's own light and finish)
  const passes = storm && backend === 'WebGPU' ? joinPasses(renderer.backend.device.queue) : null;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(o.fov || 32, 1, 4, 9000);

  const lit = storm ? battleLight(renderer, scene, camera) : boardLight(renderer, scene, camera);

  const quiet = o.quiet ? quietStarts(renderer, scene) : null; if (quiet) WARM.mesh = quiet.mesh;
  const st = {
    renderer, scene, quiet, camera, backend, canvas: cv, level: -1, L: LEVELS[2], frame: 0, storm, SUN_DIR, ...lit.st,
    setLevel(l) {
      l = Math.max(0, Math.min(LEVELS.length - 1, l | 0));
      if (l === st.level) return;
      st.level = l; st.L = LEVELS[l]; lit.level(st.L); st.resize(true);
    },
    pixelRatio() { const d = window.devicePixelRatio || 1, r = st.L.res, k = r >= 1 ? Math.min(r, d) : Math.min(1, d) * r, n = (host.clientWidth || 800) * (host.clientHeight || 500) / 1e6; return storm ? Math.min(k, Math.sqrt(st.L.most / n)) : k; },
    resize(force) {
      const w = host.clientWidth || 800, h = host.clientHeight || 500, dpr = st.pixelRatio();
      if (!force && st._w === w && st._h === h && st._d === dpr) return false;
      st._w = w; st._h = h; st._d = dpr;
      renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); lit.resize(renderer.domElement.width, renderer.domElement.height);
      camera.aspect = w / h; camera.updateProjectionMatrix();
      return true;
    },
    render() {
      st.frame++;
      if (quiet) quiet.before(); if (passes) passes.open();
      try { lit.render(st.L, st.frame); } finally { if (passes) passes.close(); if (quiet) quiet.after(); }
    },
    // three.js gives up half way when the device is already gone (its dispose() is async: nothing to catch at the call), which
    // would keep all of WebGPU's graphics memory next to the WebGL 2 view's: the device itself is what frees it
    dispose() {
      const dev = renderer.backend && renderer.backend.device; renderer.onError = renderer.onDeviceLost = () => {};
      const gone = () => { try { if (dev && dev.destroy) dev.destroy(); } catch (e) { /* gone already */ } };
      Promise.resolve().then(() => renderer.dispose()).then(gone, gone); cv.remove();
    },
    info() { const r = renderer.info.render; return { calls: r.drawCalls || r.calls, tris: r.triangles }; }
  };
  st.setLevel(o.level != null ? o.level : 3);
  return st;
}

// the model boards' sun: from the south-west, fairly low: long soft shadows that show the shape of everything
const SUN_DIR = new THREE.Vector3(-0.62, 0.62, 0.48).normalize();

// ---------------------------------------------------------------- the battle's light
const smooth = (a, b, v) => { v = Math.max(0, Math.min(1, (v - a) / (b - a))); return v * v * (3 - 2 * v); }, mixed = (a, b, t) => a + (b - a) * t;
function battleLight(renderer, scene, camera) {
  markBattle(renderer);
  // (finish.js does the tone mapping and writes sRGB itself: three.js hands its numbers on as they are)
  renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.shadowMap.enabled = false; renderer.setClearColor(0x000000, 0);
  AIR.on.value = 1;
  const again = createAgain(renderer), put = again ? again.draw : (...a) => renderer.renderObject(...a);
  const sky = createSky(), shadow = createShadow(renderer, scene, put), finish = createFinish(renderer, scene, camera, shadow, showPools, put), ground = { low: -14, high: 40, tall: 210 }; // (ground: between which heights what is in view lies, and how high what throws shadows into it stands)
  let first = true, left = 1, bare = 0; // (bare: the lowest level has no thin mist in the air to soften the colours and the shadows; the grade does it there)
  finish.prepare(LEVELS);
  return {
    st: {
      sky, finish, shadow, again, LOOK, ON, SUN, ground, solid: o => new LitMaterial(o), behind, LAMP, // (solid, behind, LAMP: for effects that bring materials of their own, fireball.js)
      // the battle's clock, how much of it this frame brings, which side looks on, the match's own weather; far: how far the camera is
      // from what it looks at
      time(t, dt, turn, seed, far) {
        sky.step(t, dt, turn, seed); const w = SUN.storm.value, low = 1 - smooth(0.25, 0.75, sky.up), dawn = sky.hour < 12 ? 1 - smooth(6.5, 10, sky.hour) : 0.7 * smooth(16.5, 19, sky.hour);
        SUN.dir.value.copy(sky.dir); SUN.col.value.copy(sky.gap); SUN.hue.value.copy(sky.gapHue); SUN.flash.value = 1;
        // by a low sun and by the moon (gold) the land keeps broken light: long shadows and lit sides, or it is one brown or blue veil without a key
        const gold = Math.max(sky.night, 1 - smooth(0.12, 0.5, sky.up)) * (1 - w), day = (1 - gold) * (1 - w);
        // thin air at noon, mist in the morning and the evening, thick weather in a storm
        AIR.far.value = mixed(0.58 + 0.2 * low, 0.66, w); LOW.cover.value = 0.2 + 0.12 * dawn + 0.14 * w; LOW.thin.value = 0.11 + 0.42 * gold * (1 - 0.35 * sky.night) + 0.1 * w; // (the far air has a colour of its own by the hour: sky.js SCRIPT; gold: thick enough by a low light that a tree, a cliff, a column of smoke throws a shaft one can see)
        AIR.mist.value.setRGB(mixed(sky.rim.x, SUN.air.value.x, 0.45) * 0.82, mixed(sky.rim.y, SUN.air.value.y, 0.45) * 0.82, mixed(sky.rim.z, SUN.air.value.z, 0.45) * 0.82);
        const A = SUN.air.value, B = sky.gap, sunny = mixed(0.42, 0.5, Math.max(low, sky.night)); AIR.lit.value.setRGB(A.x * 1.1 + B.x * sunny, A.y * 1.1 + B.y * sunny, A.z * 1.1 + B.z * sunny);
        FRONT.hush.value = (mixed(0.36, 0.3, gold) + 0.26 * sky.night) * (1 - 0.85 * w); FRONT.dusk.value = mixed(0.18, 0.1, Math.max(gold, w)); FRONT.deep.value = 0.6 + 0.2 * sky.night; LOW.glow.value = Math.max(gold, 0.6 * w); LOOK.fight.value = 1.2 + (0.1 * w + 0.18 * gold) * (1 - sky.night) - 0.04 * sky.night; 
        // (ember: as the sun goes under, and before it comes up, its side of the land still glows, and the other is blue already. Gone before the moon takes over, on the other side)
        const H = sky.hour, ember = Math.max(smooth(17.9, 18.7, H) * (1 - smooth(18.95, 19.28, H)), smooth(4.75, 5.1, H) * (1 - smooth(5.4, 6.4, H))) * (1 - w);
        LOOK.side.value = Math.max((0.25 + 0.75 * gold) * (1 - w) * (1 - 0.8 * sky.night), ember); LOOK.glare.value = (0.02 + 0.09 * gold * (1 - 0.8 * sky.night)) * (1 - 0.6 * w) + 0.13 * ember;
        // shafts under the holes in the clouds: a breath of them at noon, more by a low light, most in a storm's thick air; and there the rain behind the fight
        LOW.shafts.value = (0.00008 + 0.00031 * gold * (1 - 0.45 * sky.night)) * (1 - w) + 0.00026 * w * (1 - 0.3 * sky.night); LOW.curtain.value = 0.0008 * sky.rain; LOW.still.value = 0.78 * sky.night;
        { const g = gold * (1 - sky.night), d = 1 - smooth(-0.07, 0.03, sky.up); LOW.gilt.value.set(1 + g * mixed(0.08, 0.04, d), 1 + g * mixed(0.08, 0.06, d), 1 - g * mixed(0.16, 0.06, d)); } // (dust makes gold of it: the light itself is orange, and orange over blue shade is mauve)
        // the edges of shadows: sharp near what throws them, wide under a tall tower or a tree; washed out by a storm's light
        SHADE.soft.value = mixed(0.045, 0.16, w); SHADE.wide.value = Math.min(26, 13 * (1 + w * 0.6) * Math.max(1, far / 1100));
        // the grade. AgX alone leaves the picture between a dark and a pale grey: this stretches it to a true black and a true white.
        // Warm lights over cool shadows early and late, plain at noon, cool and pale in a storm
        const warm = low * (1 - w) * (1 - sky.night), cold = sky.night * (1 - 0.4 * w), white = 1.18 + 0.04 * day, black = mixed(-0.036, -0.022, w) + 0.022 * day * (1 - w) + 0.014 * bare + 0.02 * cold;
        LOOK.gain.value.set(white * (1.015 + 0.025 * warm - 0.02 * w - 0.055 * cold), white * (1 - 0.01 * cold), white * (0.985 - 0.035 * warm + 0.03 * w + 0.1 * cold)); LOOK.lift.value.set(black - 0.003 * warm, black + 0.003 * cold, black + 0.004 + 0.008 * warm + 0.004 * w + 0.012 * cold); LOOK.colour.value = mixed(1.26, 1.06, w) - 0.1 * bare; LOOK.contrast.value = mixed(1.53, 1.5, w) - 0.13 * day * (1 - w) + 0.07 * gold - 0.04 * bare; LOOK.crisp.value = 1.2 + 0.45 * sky.night; LOOK.night.value = sky.night; LOOK.foot.value = 0.32 + 0.06 * gold * (1 - sky.night) + 0.04 * w;
        { const e = camera.matrixWorld.elements, d = sky.dir, x = d.x * e[0] + d.y * e[1] + d.z * e[2], y = d.x * e[4] + d.y * e[5] + d.z * e[6], l = Math.hypot(x, y) || 1, against = Math.max(0, -d.x * e[8] - d.y * e[9] - d.z * e[10]); LOOK.toward.value.set(x / l, -y / l, (0.42 * day + (1.1 - 0.3 * sky.night) * gold + 0.7 * w) * (0.85 + 0.75 * against)); } // (the bright edges: finish.js)
        // (toe was 0.24 by day and a fifth of the picture was black: the armies went under in it. The frames that critics liked best have 1 to 6 in a hundred)
        // a photograph's dark: by day and in a storm the shade goes down and blue, what the sun reaches stays up and warm (the gold hours and the moon have it already)
        LOOK.toe.value = 0.1 * day + (0.06 * w + 0.03 * gold) * (1 - sky.night) - 0.05 * sky.night; { const g = gold * (1 - sky.night); LOOK.cool.value.set(1 - 0.09 * day - 0.12 * w - 0.03 * g, 1 + 0.005 * day + 0.015 * w, 1 + 0.09 * day + 0.07 * w + 0.12 * g); } // (by a low sun too: deep shade is blue and full of the sky, never a green black)
        LOOK.warm.value.set(1 + 0.03 * day, 1, 1 - 0.05 * day + 0.01 * w); LOOK.calm.value = mixed(0.94, 0.68, sky.night * (1 - w)); LOOK.vivid.value = mixed(1.12, 0.94, sky.night); LOOK.grain.value = 0.04 * (1 - 0.5 * sky.night); // (by the moon the eye sees little colour: so the fires have it to themselves)
        // depth of field: from where a battle is watched all of it is sharp. Lower down the skyline goes soft, a little, and what stands right before the lens a
        // lot; the whole fight, a hundred px before and behind its middle, never does
        const p = Math.asin(Math.max(-1, Math.min(1, -V3.set(0, 0, -1).transformDirection(camera.matrixWorld).y))), s = 1 - smooth(0.5, 0.78, p), close = 1 - smooth(200, 430, far); LOOK.focus.value.set(far, 90 + far * 0.45, s * mixed(1.5, 2, close), Math.min(105 + far * 0.2, far * 0.58));
      },
      // lightning: a stroke's light and its shadows for the instant it is the brighter (dir), or a glow in the clouds (dir null)
      strike(k, dir) {
        const c = Math.min(1, k * 1.5); SUN.flash.value = 1 + k * 0.75; AIR.bolt.value.z = k * 0.85;
        if (dir) { SUN.dir.value.copy(dir); SUN.col.value.lerp(V3.set(1.3, 1.45, 1.75).multiplyScalar(0.5 + k), c); SUN.hue.value.lerp(V3.set(0.9, 1.01, 1.23), c); SUN.dim.value = mixed(SUN.dim.value, 1, c); } // (it strikes under the clouds: the whole land stands in it, with hard black shadows)
        const l = AIR.lit.value; l.r += k * 0.32; l.g += k * 0.36; l.b += k * 0.42;
      },
      aimSun() {}
    },
    level(l) { shadow.setSize(l.shadow); first = true; bare = l.fine ? 0 : 1; },
    resize(w, h) { finish.resize(w, h); },
    render(l, n) {
      camera.updateMatrixWorld(); finish.look(); const now = first || l.every <= 1 || n % l.every === 1; first = false;
      if (now) { const e = camera.matrixWorld.elements, t = Math.tan(camera.fov * Math.PI / 360); shadow.fit(camera.position, X3.set(e[0], e[1], e[2]).multiplyScalar(t * camera.aspect), Y3.set(e[4], e[5], e[6]).multiplyScalar(t), Z3.set(-e[8], -e[9], -e[10]), SUN.dir.value, ground.low, ground.high, ground.tall, 5200); }
      sortPools(camera, SUN.dir.value, ground.low);
      scene.updateMatrixWorld(); scene.matrixWorldAutoUpdate = false; try { finish.render(l, now); } finally { scene.matrixWorldAutoUpdate = true; } // (where everything stands: once for all the passes)
      for (const t = performance.now(); left && performance.now() - t < 6;) left = finish.ahead();
    }
  };
}
const V3 = new THREE.Vector3(), X3 = new THREE.Vector3(), Y3 = new THREE.Vector3(), Z3 = new THREE.Vector3();

// ---------------------------------------------------------------- the model boards' light
function boardLight(renderer, scene, camera) {
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.08; renderer.outputColorSpace = THREE.SRGBColorSpace;
  scene.background = SKY.haze.clone(); scene.fog = new THREE.Fog(SKY.haze.clone(), 900, 4200);
  const hemi = new THREE.HemisphereLight(SKY.hemiSky, SKY.hemiGround, 1.35); scene.add(hemi);
  const sun = new THREE.DirectionalLight(SKY.sun, 3.3);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.35; sun.shadow.radius = 2;
  sun.shadow.camera.near = 10; sun.shadow.camera.far = 2600;
  scene.add(sun); scene.add(sun.target);
  const fill = new THREE.DirectionalLight('#9fb8e0', 0.45); fill.position.set(0.6, 0.5, -0.6); scene.add(fill); // (a faint fill from the opposite side keeps the shadow sides from going flat)
  // the finish: scene pass (+ normals for AO) -> AO -> glow -> warm grade + vignette
  let pipe = null, post = -1;
  const grade = Fn(([c]) => { const l = dot(c, vec3(0.299, 0.587, 0.114)), sat = mix(vec3(l, l, l), c, 1.1), warm = sat.mul(vec3(1.03, 1.0, 0.95)); return warm.mul(float(1).sub(smoothstep(0.42, 0.95, length(screenUV.sub(0.5))).mul(0.28))); }); // (a touch more colour, late-afternoon warmth)
  const solidNormal = Fn(builder => vec4(normalView, builder.material.depthWrite ? 1 : 0)); // (what writes no depth leaves the normals behind it as they are)
  function buildPipe(level) {
    if (pipe) { pipe.dispose && pipe.dispose(); pipe = null; }
    if (level <= 0) return;
    pipe = new THREE.RenderPipeline(renderer); const sp = pass(scene, camera); let col;
    if (level >= 2) {
      sp.setMRT(mrt({ output, normal: solidNormal() }).setBlendMode('normal', new THREE.BlendMode(THREE.NormalBlending)));
      const c = sp.getTextureNode('output'), a = ao(sp.getTextureNode('depth'), sp.getTextureNode('normal'), camera); a.resolutionScale = 0.5;
      a.radius.value = 0.55; a.distanceExponent.value = 1.6; a.thickness.value = 6; a.scale.value = 1.05; a.samples.value = 12;
      col = vec4(c.rgb.mul(mix(float(1), a.getTextureNode().sample(screenUV).r, 0.85)), c.a);
    } else col = sp.getTextureNode('output');
    pipe.outputNode = vec4(grade(col.add(bloom(col, 0.32, 0.45, 0.82)).rgb), float(1));
  }
  return {
    st: {
      sun, hemi, fill,
      // look at (tx, tz), span = half-width of ground to cover with the sun's shadow map
      aimSun(tx, tz, span) {
        span = Math.max(120, Math.min(1400, span)); sun.position.set(tx + SUN_DIR.x * 1400, SUN_DIR.y * 1400, tz + SUN_DIR.z * 1400);
        sun.target.position.set(tx, 0, tz); sun.target.updateMatrixWorld();
        const sc = sun.shadow.camera; sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span; sc.near = 200; sc.far = 3000; sc.updateProjectionMatrix();
      }
    },
    level(L) {
      const sz = L.shadow; if (sun.shadow.mapSize.x !== sz) { sun.shadow.mapSize.set(sz, sz); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
      sun.shadow.radius = L.shadow > 2048 ? 3 : L.shadow > 1024 ? 2 : 1; if (L.post !== post) { post = L.post; buildPipe(post); }
    },
    resize() {},
    render(L, n) { sun.shadow.autoUpdate = L.every <= 1; if (L.every > 1) sun.shadow.needsUpdate = n % L.every === 0; if (pipe) pipe.render(); else renderer.render(scene, camera); }
  };
}
