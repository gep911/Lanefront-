// Lanefront "next" renderer: the stage. WebGPU renderer (three.js falls back to WebGL 2 on its own when the browser has no
// WebGPU), the warm late-afternoon light, soft shadows, haze, and the picture's finish (ambient occlusion, glow, grade) by
// graphics level. Used by the battle view (view.js) and the style board (gallery.js).
import * as THREE from 'three/webgpu';
import { pass, mrt, output, normalView, vec3, vec4, float, uniform, mix, dot, smoothstep, length, screenUV, Fn } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';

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
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.08;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = SKY.haze.clone();
  scene.fog = new THREE.Fog(SKY.haze.clone(), 900, 4200);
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

  // ---- the finish: scene pass (+ normals for AO) -> AO -> glow -> warm grade + vignette
  let pipe = null, post = -1, aoNode = null, bloomNode = null;
  const grade = Fn(([c]) => {
    const l = dot(c, vec3(0.299, 0.587, 0.114));
    const sat = mix(vec3(l, l, l), c, 1.1); // a touch more colour
    const warm = sat.mul(vec3(1.03, 1.0, 0.95)); // late-afternoon warmth
    const d = length(screenUV.sub(0.5)), vig = float(1).sub(smoothstep(0.42, 0.95, d).mul(0.28));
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

  const st = {
    renderer, scene, camera, sun, hemi, fill, backend, canvas: cv, level: -1, L: LEVELS[2], frame: 0, SUN_DIR,
    // look at (tx, tz), span = half-width of ground to cover with the sun's shadow map
    aimSun(tx, tz, span) {
      span = Math.max(120, Math.min(1400, span));
      sun.position.set(tx + SUN_DIR.x * 1400, SUN_DIR.y * 1400, tz + SUN_DIR.z * 1400);
      sun.target.position.set(tx, 0, tz); sun.target.updateMatrixWorld();
      const sc = sun.shadow.camera; sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span; sc.near = 200; sc.far = 3000; sc.updateProjectionMatrix();
    },
    setLevel(l) {
      l = Math.max(0, Math.min(LEVELS.length - 1, l | 0));
      if (l === st.level) return;
      st.level = l; const L = st.L = LEVELS[l];
      const sz = L.shadow;
      if (sun.shadow.mapSize.x !== sz) { sun.shadow.mapSize.set(sz, sz); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
      sun.shadow.radius = L.soft;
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
      if (pipe) pipe.render(); else renderer.render(scene, camera);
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
