// Lanefront "next" renderer: the stage. WebGPU renderer (three.js falls back to WebGL 2 on its own when the browser has no
// WebGPU), the light, soft shadows, haze, and the picture's finish (ambient occlusion, glow, grade) by graphics level.
// Two lights: the battle view's storm (view.js asks for it: o.storm; GEP 2026-12-22: dimmer, cooler, soft shadows, calmer
// colours, mist that hides the far sides; storm.js moves it) and the clear late-afternoon sun of the model board (gallery.js).
import * as THREE from 'three/webgpu';
import { pass, mrt, output, normalView, vec2, vec3, vec4, float, uniform, mix, dot, max, min, clamp, smoothstep, length, screenUV, screenCoordinate, texture, reference, interleavedGradientNoise, vogelDiskSample, acesFilmicToneMapping, Fn } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { AIR } from './air.js';
import { mistNode } from './mist.js';
import { WARM } from './rig.js';

// Graphics levels, the same five the old view had (ui.js shows them as Lowest..High and Auto moves between them):
// res = picture resolution (x devicePixelRatio, capped), shadow = shadow map size (0 = none), every = redraw shadows every Nth
// frame, fx = share of particles, decor = share of the scenery past the map's edge, post = 0 none, 1 glow + grade, 2 + AO
export const LEVELS = [
  { res: 0.67, shadow: 1024, every: 2, fx: 0.25, decor: 0.35, post: 0, soft: 1 },
  { res: 1, shadow: 1024, every: 1, fx: 0.45, decor: 0.6, post: 0, soft: 1 },
  { res: 1.5, shadow: 2048, every: 1, fx: 0.7, decor: 1, post: 0, soft: 2 },
  { res: 2, shadow: 2048, every: 1, fx: 0.85, decor: 1, post: 1, soft: 2 },
  { res: 2, shadow: 4096, every: 1, fx: 1, decor: 1, post: 2, soft: 3 }];

export const SKY = { haze: new THREE.Color('#c3cfca'), sun: new THREE.Color('#ffd9a8'), hemiSky: new THREE.Color('#bcd2f0'), hemiGround: new THREE.Color('#857350') };

// the storm's light: a dim, cool sun through the clouds, more light from the whole sky, softer and paler shadows
// (soft: how wide a shadow's edge is, in world px; a soldier is 13 tall)
export const STORM = {
  sun: new THREE.Color('#c4d1e6'), sunK: 2.1, hemiSky: new THREE.Color('#9db0cb'), hemiGround: new THREE.Color('#6a6964'), hemiK: 1.65,
  fill: new THREE.Color('#8ea4cc'), fillK: 0.35, exposure: 0.98, shade: 0.82, soft: 5.5, mist: new THREE.Color('#8391a1'), lit: new THREE.Color(0.6, 0.64, 0.7), bolt: new THREE.Color('#dce7ff')
};
// the storm's grade, part of the tone mapping so every graphics level has it: colours turned down, the greens and yellow-greens
// of grass and woods the most, team colours and fire the least, and a cool cast
const stormTone = Fn(([color, exposure]) => {
  const c = acesFilmicToneMapping(color, exposure), l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  const green = clamp(c.g.sub(max(c.r.mul(0.82), c.b)).div(c.g.add(0.02)).mul(4), 0, 1);
  return max(mix(vec3(l, l, l), c, mix(float(0.88), float(0.64), green)), 0).mul(vec3(0.955, 1, 1.075));
});
// soft shadows: eight taps on a turning disc `radius` texels wide. A wide disc on ground that slopes away from the light would
// shade itself, so the taps are compared along the ground's own slope as the light sees it (tilt)
const softFilter = tilt => Fn(({ depthTexture, shadowCoord, shadow }) => {
  const size = reference('mapSize', 'vec2', shadow), radius = reference('radius', 'float', shadow);
  const phi = interleavedGradientNoise(screenCoordinate.xy).mul(Math.PI * 2); let sum = float(0);
  for (let i = 0; i < 8; i++) {
    const d = vogelDiskSample(i, 8, phi).mul(radius).div(size);
    sum = sum.add(texture(depthTexture, shadowCoord.xy.add(d)).compare(shadowCoord.z.add(min(d.y.mul(tilt), 0))));
  }
  return sum.div(8);
});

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
    const hold = m => { held.push(m); m.visible = true; return held.length > 3; }; // (shown with no copies: made ready, nothing drawn; four a frame)
    for (const c of scene.children) if (idle(c) ? hold(c) : c.isGroup && c.visible && c.children.some(m => idle(m) && hold(m))) break;
  };
  let asked = []; // new models waiting to be made ready (rig.js warmUp): [mesh, done]
  Q.after = () => {
    for (const m of held) { m.visible = false; if (!Q.late) warm.add(m); } Q.waiting = Q.late + Q.making;
    if (asked.length && !Q.making) asked = asked.filter(([m, done]) => !warm.has(m) || done());
  };
  Q.mesh = make => new Promise(ok => { const m = make(scene); m.visible = false; asked.push([m, () => { ok(); return false; }]); }); // (the empty pool stays: its pipeline goes with its last user)
  return Q;
}

export async function createStage(host, o = {}) {
  const renderer = new THREE.WebGPURenderer({ antialias: true, powerPreference: 'high-performance', forceWebGL: !!o.forceWebGL });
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
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const storm = !!o.storm;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.08;
  if (storm) { renderer.library.addToneMapping(stormTone, THREE.CustomToneMapping); renderer.toneMapping = THREE.CustomToneMapping; renderer.toneMappingExposure = STORM.exposure; }
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = SKY.haze.clone();
  scene.fog = new THREE.Fog(SKY.haze.clone(), 900, 4200);
  if (storm) { scene.fog = null; scene.background = AIR.mist.value; AIR.on.value = 1; AIR.mist.value.copy(STORM.mist); scene.fogNode = mistNode(); }
  const camera = new THREE.PerspectiveCamera(o.fov || 32, 1, 4, 9000);

  const hemi = new THREE.HemisphereLight(SKY.hemiSky, SKY.hemiGround, 1.35); scene.add(hemi);
  const sun = new THREE.DirectionalLight(SKY.sun, 3.3);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.35; sun.shadow.radius = 2;
  sun.shadow.camera.near = 10; sun.shadow.camera.far = 2600;
  scene.add(sun); scene.add(sun.target);
  // the sun comes from the south-west, fairly low: long soft shadows that show the shape of everything
  const SUN_DIR = new THREE.Vector3(-0.62, 0.62, 0.48).normalize();
  // a faint fill from the opposite side keeps the shadow sides from going flat
  const fill = new THREE.DirectionalLight('#9fb8e0', 0.45); fill.position.set(0.6, 0.5, -0.6); scene.add(fill);

  const tilt = uniform(0), ELEV = Math.asin(SUN_DIR.y); // (tilt: how much the ground's depth changes across the shadow map, per map height)
  if (storm) {
    hemi.color.copy(STORM.hemiSky); hemi.groundColor.copy(STORM.hemiGround); hemi.intensity = STORM.hemiK;
    sun.color.copy(STORM.sun); sun.intensity = STORM.sunK; sun.shadow.intensity = STORM.shade; sun.shadow.filterNode = softFilter(tilt); sun.shadow.normalBias = 0.6;
    fill.color.copy(STORM.fill); fill.intensity = STORM.fillK;
  }

  // ---- the finish: scene pass (+ normals for AO) -> AO -> glow -> warm grade + vignette
  let pipe = null, post = -1, aoNode = null, bloomNode = null;
  const grade = Fn(([c]) => {
    const l = dot(c, vec3(0.299, 0.587, 0.114));
    const sat = storm ? c : mix(vec3(l, l, l), c, 1.1); // a touch more colour
    const warm = storm ? c : sat.mul(vec3(1.03, 1.0, 0.95)); // late-afternoon warmth (the storm's grade is in its tone mapping)
    const d = length(screenUV.sub(0.5)), vig = float(1).sub(smoothstep(0.42, 0.95, d).mul(storm ? 0.36 : 0.28));
    return warm.mul(vig);
  });
  // the normals the AO works from are the solid things' only: what writes no depth (smoke, fire, shields, rings, water) leaves
  // those behind it as they are. (GEP 2026-12-22: "black squares appear on either explosions or deaths": each smoke or flame
  // card wrote its own over its whole square, empty corners too, and the AO found them at odds with the ground's depth)
  const solidNormal = Fn(builder => vec4(normalView, builder.material.depthWrite ? 1 : 0));
  function buildPipe(level) {
    if (pipe) { pipe.dispose && pipe.dispose(); pipe = null; }
    aoNode = bloomNode = null;
    if (level <= 0) return;
    pipe = new THREE.RenderPipeline(renderer);
    const sp = pass(scene, camera);
    let col;
    if (level >= 2) {
      sp.setMRT(mrt({ output, normal: solidNormal() }).setBlendMode('normal', new THREE.BlendMode(THREE.NormalBlending)));
      const c = sp.getTextureNode('output'), n = sp.getTextureNode('normal'), dep = sp.getTextureNode('depth');
      aoNode = ao(dep, n, camera); aoNode.resolutionScale = 0.5;
      aoNode.radius.value = 0.55; aoNode.distanceExponent.value = 1.6; aoNode.thickness.value = 6; aoNode.scale.value = 1.05; aoNode.samples.value = 12;
      const a = aoNode.getTextureNode().sample(screenUV).r;
      col = vec4(c.rgb.mul(mix(float(1), a, 0.85)), c.a);
    } else col = sp.getTextureNode('output');
    bloomNode = bloom(col, 0.32, 0.45, 0.82);
    const lit = col.add(bloomNode);
    pipe.outputNode = vec4(grade(lit.rgb), float(1));
    // grade after tone mapping would need a manual output transform; grading in linear before it works well enough here
  }

  const quiet = o.quiet ? quietStarts(renderer, scene) : null; if (quiet) WARM.mesh = quiet.mesh;
  const st = {
    renderer, scene, quiet, camera, sun, hemi, fill, backend, canvas: cv, level: -1, L: LEVELS[2], frame: 0, SUN_DIR, storm,
    lightDir: SUN_DIR.clone(), // where the light comes from now: the sun, or for an instant a stroke of lightning (storm.js; as high as the sun)
    // look at (tx, tz), span = half-width of ground to cover with the sun's shadow map
    aimSun(tx, tz, span) {
      span = Math.max(120, Math.min(1400, span));
      const D = st.lightDir; sun.position.set(tx + D.x * 1400, D.y * 1400, tz + D.z * 1400);
      if (storm) { // the shadows' edges stay as soft at every zoom
        sun.shadow.radius = Math.max(1.5, Math.min(st.L.shadow > 2048 ? 14 : 8, STORM.soft / (2 * span / st.L.shadow)));
        tilt.value = -2 * span / Math.tan(ELEV) / 2800; // (sc.far - sc.near below)
      }
      sun.target.position.set(tx, 0, tz); sun.target.updateMatrixWorld();
      const sc = sun.shadow.camera; sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span; sc.near = 200; sc.far = 3000; sc.updateProjectionMatrix();
    },
    setLevel(l) {
      l = Math.max(0, Math.min(LEVELS.length - 1, l | 0));
      if (l === st.level) return;
      st.level = l; const L = st.L = LEVELS[l];
      const sz = L.shadow;
      if (sun.shadow.mapSize.x !== sz) { sun.shadow.mapSize.set(sz, sz); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
      if (!storm) sun.shadow.radius = L.soft;
      if (L.post !== post) { post = L.post; buildPipe(post); }
      st.resize(true);
    },
    pixelRatio() { const d = window.devicePixelRatio || 1, r = st.L.res; return r >= 1 ? Math.min(r, d) : Math.min(1, d) * r; },
    resize(force) {
      const w = host.clientWidth || 800, h = host.clientHeight || 500, dpr = st.pixelRatio();
      if (!force && st._w === w && st._h === h && st._d === dpr) return false;
      st._w = w; st._h = h; st._d = dpr;
      renderer.setPixelRatio(dpr); renderer.setSize(w, h, false);
      camera.aspect = w / h; camera.updateProjectionMatrix();
      return true;
    },
    render() {
      st.frame++;
      const L = st.L;
      sun.shadow.autoUpdate = L.every <= 1;
      if (L.every > 1) sun.shadow.needsUpdate = st.frame % L.every === 0;
      if (quiet) quiet.before();
      try { if (pipe) pipe.render(); else renderer.render(scene, camera); } finally { if (quiet) quiet.after(); }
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
