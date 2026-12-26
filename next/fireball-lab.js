// The fireball's test bench (fireball.html): the effect of fireball.js in the battle's own light and picture (stage.js), on a dark and a
// bright floor, held still, slowed down or dragged through by hand, with a switch for each of its layers. Clay figures as tall
// as the game's soldiers show how big it is, how its light falls and what its smoke hides.
// #webgl: the WebGL 2 renderer instead of WebGPU. The browser test (tools/browser-tests/fireball.js) drives it through window.LAB.
import * as THREE from 'three/webgpu';
import { Fn, abs, cameraViewMatrix, dot, float, floor, fract, fwidth, max, min, mix, mx_noise_float, mx_noise_vec3, normalize, positionWorld, select, sign, sin, smoothstep, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { createStage } from './stage.js';
import { AIR } from './air.js';
import { BEATS, HIT, LAYERS, TOTAL, createFireballs, inLight } from './fireball.js';

const $ = id => document.getElementById(id), flags = location.hash.slice(1).split(','), still = matchMedia('(prefers-reduced-motion: reduce)').matches, small = matchMedia('(pointer: coarse)').matches;
const NAMES = { windup: 'Wind-up', travel: 'Travel', impact: 'Impact', linger: 'Linger', core: 'Core', glow: 'Glow', sparks: 'Sparks', smoke: 'Smoke', scorch: 'Scorch', light: 'Light', shake: 'Shake', heat: 'Heat haze' };
const FROM = { x: -37, y: 11.5, z: 3 }, TO = { x: 17, y: 0, z: 0 };
const FLOORS = { dark: ['#3d3c3e', '#1d1c1e', '#4b4846'], bright: ['#ece4d4', '#a3937a', '#dccfb8'] }; // slab, joint, another slab's tone

const host = $('stage'), st = await createStage(host, { storm: true, level: small ? 3 : 4, forceWebGL: flags.includes('webgl') });
const { scene, camera } = st, plain = o => st.solid ? st.solid({ roughness: 1, ...o }) : new THREE.MeshLambertNodeMaterial(o); // (solid: a stage with a light of its own)
scene.background = AIR.mist.value; AIR.reach.value = 900;

// ---- the floor: stone slabs in rows, each a little lighter, darker or more worn than the next, with rounded edges that catch the light
const slab = uniform(new THREE.Color()), joint = uniform(new THREE.Color()), other = uniform(new THREE.Color());
{
  const m = plain(), rnd = c => fract(sin(dot(c, vec2(12.9898, 78.233))).mul(43758.5453)), W = [17, 10.5];
  const p = positionWorld.xz, row = floor(p.y.div(W[1])), u = vec2(p.x.div(W[0]).add(rnd(vec2(row, 3)).mul(0.5).add(row.mul(0.5))), p.y.div(W[1])), cell = floor(u), f = fract(u).sub(0.5);
  const px = max(fwidth(p.x), fwidth(p.y)).max(0.001), away = smoothstep(1.2, 5, px).oneMinus(), wob = mx_noise_float(vec3(p.mul(0.5), 1)).mul(0.16);
  const d = vec2(W[0], W[1]).mul(float(0.5).sub(abs(f))).add(wob), near = min(d.x, d.y); // (how far from the slab's edge)
  m.colorNode = Fn(() => {
    const one = rnd(cell), wear = mx_noise_float(vec3(p.mul(0.13), 3)).mul(0.5).add(mx_noise_float(vec3(p.mul(0.55), 8)).mul(0.3)).add(mx_noise_float(vec3(p.mul(2.1), 5)).mul(0.2));
    const c = mix(slab, other, fract(one.mul(7.3))).mul(one.mul(0.2).add(0.88)).mul(wear.mul(0.13).add(1));
    return mix(c, joint, smoothstep(float(0.22), float(0.22).add(px).add(0.12), near).oneMinus().mul(away.mul(0.85).add(0.05)));
  })();
  m.normalNode = Fn(() => { const e = smoothstep(0.15, 0.95, near).oneMinus().mul(0.5).mul(away), s = select(d.x.lessThan(d.y), vec2(sign(f.x), 0), vec2(0, sign(f.y))).mul(e), n = mx_noise_vec3(vec3(p.mul(0.9), 2)).mul(0.05).mul(away); return normalize(cameraViewMatrix.mul(vec4(normalize(vec3(s.x.add(n.x), 1, s.y.add(n.z))), 0)).xyz); })();
  const g = new THREE.CircleGeometry(4000, 48); g.rotateX(-Math.PI / 2); const me = new THREE.Mesh(g, m); me.receiveShadow = true; scene.add(me);
}
// ---- figures of clay, 13 px tall like the game's soldiers; the one that throws holds out its hand
const clay = plain({ color: '#8f8378' });
function figure(x, z, face, reach) {
  const g = new THREE.Group(), add = (geo, px, py, pz, rx = 0, rz = 0) => { const m = new THREE.Mesh(geo, clay); m.position.set(px, py, pz); m.rotation.set(rx, 0, rz); m.castShadow = m.receiveShadow = true; g.add(m); };
  const limb = (r, l) => new THREE.CapsuleGeometry(r, l, 6, 14);
  add(new THREE.SphereGeometry(1.45, 24, 18), 0, 11.6, 0); add(limb(1.75, 3.1), 0, 7.4, 0); add(limb(0.72, 4), 0, 2.7, 0.95); add(limb(0.72, 4), 0, 2.7, -0.95);
  if (reach) { add(limb(0.6, 3.6), 2.5, 9.6, 1.9, 0, -1.25); add(limb(0.6, 3.2), 0.3, 7.6, -2.2, 0.35, 0); } else { add(limb(0.6, 3.4), 0.5, 7.4, 2.2, -0.35, 0.2); add(limb(0.6, 3.4), 0.5, 7.4, -2.2, 0.35, 0.2); }
  g.position.set(x, 0, z); g.rotation.y = face; scene.add(g); return g;
}
const crowd = [figure(FROM.x - 5.6, FROM.z - 2, 0, true), figure(TO.x + 13, 9, Math.PI * 0.9), figure(TO.x + 11, -11, Math.PI * 1.15), figure(TO.x - 1, -17, Math.PI * 1.5), figure(TO.x + 27, -1, Math.PI)];

// ---- the effect, with a light and a shake of its own
const lamp = new THREE.PointLight('#ff9a4a', 0, 90, 2); scene.add(lamp);
const shine = (x, y, z, c, k, range) => {
  if (st.LAMP) { const L = st.LAMP; L.n.value = k > 0 ? 1 : 0; L.at[0].set(x, y, z, range); L.hue[0].set(c.r, c.g, c.b, 0).multiplyScalar(k * 5.5); return; } // (a stage with a light of its own has its own lamps)
  lamp.position.set(x, y, z); lamp.color.copy(c); lamp.intensity = k * 1100; lamp.distance = range;
};
const fb = createFireballs(scene, { cap: 2, ...inLight(st), lamp: () => ({ set: shine, free: () => shine(0, 0, 0, lamp.color, 0, 1) }) });
const ball = fb.cast({ from: FROM, to: TO, size: 1, seed: 0.37 });

// ---- the view
const home = () => (host.clientWidth / host.clientHeight > 1.15 ? { yaw: 0.12, pitch: 0.47, dist: Math.max(92, 172 / (host.clientWidth / host.clientHeight)), x: -5, y: 9.5, z: 0 } : { yaw: 0.95, pitch: 0.62, dist: 178 / Math.min(1.1, host.clientWidth / host.clientHeight + 0.18), x: -3, y: 6, z: 0 });
let cam = home(), moved = false;
function look() {
  const [jx, jy] = still ? [0, 0] : fb.jolt(ball, 0.85), c = Math.cos(cam.pitch), r = [Math.cos(cam.yaw), -Math.sin(cam.yaw)];
  const x = cam.x + r[0] * jx, y = cam.y + jy, z = cam.z + r[1] * jx;
  camera.position.set(x + Math.sin(cam.yaw) * c * cam.dist, y + Math.sin(cam.pitch) * cam.dist, z + Math.cos(cam.yaw) * c * cam.dist); camera.lookAt(x, y, z); camera.updateMatrixWorld();
  AIR.focus.value.set(cam.x, cam.z, -Math.sin(cam.yaw), -Math.cos(cam.yaw)); st.aimSun(0, 0, 95);
}
const held = new Map();
host.addEventListener('pointerdown', e => { held.set(e.pointerId, [e.clientX, e.clientY]); host.setPointerCapture(e.pointerId); });
for (const k of ['pointerup', 'pointercancel']) host.addEventListener(k, e => held.delete(e.pointerId));
host.addEventListener('pointermove', e => {
  const was = held.get(e.pointerId); if (!was) return; const now = [e.clientX, e.clientY]; moved = true;
  if (held.size === 2) { const o = [...held].find(([id]) => id !== e.pointerId)[1], d = p => Math.hypot(p[0] - o[0], p[1] - o[1]); cam.dist = Math.min(600, Math.max(40, cam.dist * d(was) / Math.max(1, d(now)))); }
  else { cam.yaw -= (now[0] - was[0]) * 0.006; cam.pitch = Math.min(1.5, Math.max(0.06, cam.pitch + (now[1] - was[1]) * 0.005)); }
  held.set(e.pointerId, now);
});
host.addEventListener('wheel', e => { e.preventDefault(); moved = true; cam.dist = Math.min(600, Math.max(40, cam.dist * Math.exp(e.deltaY * 0.0011))); }, { passive: false });
new ResizeObserver(() => { if (!moved) cam = home(); }).observe(host); // (the desk below takes its room once its buttons are in)

// ---- the desk
const S = { t: 0, play: !still, speed: 1, floor: 'dark', stop: false };
const starts = []; BEATS.reduce((a, [k, d]) => { starts.push([k, a, d]); return a + d; }, 0);
const key = (box, label, on, fn, title) => { const b = document.createElement('button'); b.type = 'button'; b.innerHTML = label; b.setAttribute('aria-pressed', !!on); b.onclick = () => fn(b); if (title) b.title = title; box.append(b); return b; };
const press = (box, b) => { for (const o of box.querySelectorAll('button')) o.setAttribute('aria-pressed', o === b); };
const beatKeys = starts.map(([k, a, d]) => key($('beats'), `${NAMES[k]}<small>${d} s</small>`, false, () => { S.t = a + d * (k === 'impact' ? 0.4 : k === 'linger' ? 0.35 : 0.6); hold(); }, `Hold the ${NAMES[k].toLowerCase()}`));
const speeds = [[1, '1×'], [0.5, '½×'], [0.25, '¼×'], [0.1, '⅒×']].map(([v, l]) => key($('speed'), l, v === 1, b => { S.speed = v; press($('speed'), b); }));
const floors = ['dark', 'bright'].map(k => key($('floor'), k === 'dark' ? 'Dark' : 'Bright', false, () => setFloor(k)));
const layerKeys = LAYERS.map((k, i) => key($('layers'), NAMES[k], true, () => setLayer(k, !fb.on[k]), `Key ${i + 1}`));
function setFloor(k) { S.floor = k; slab.value.set(FLOORS[k][0]); joint.value.set(FLOORS[k][1]); other.value.set(FLOORS[k][2]); floors.forEach((b, i) => b.setAttribute('aria-pressed', ['dark', 'bright'][i] === k)); try { localStorage.fireballFloor = k; } catch (e) { /* not kept */ } }
function setLayer(k, v) { fb.on[k] = v; layerKeys[LAYERS.indexOf(k)].setAttribute('aria-pressed', v); }
const run = v => { S.play = v; $('play').textContent = v ? 'Pause' : 'Play'; }, hold = () => run(false);
const step = d => { hold(); S.t = Math.min(TOTAL - 0.001, Math.max(0, S.t + d)); };
$('play').onclick = () => run(!S.play); $('back').onclick = () => step(-1 / 60); $('fwd').onclick = () => step(1 / 60);
$('time').addEventListener('input', e => { hold(); S.t = +e.target.value; });
addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return; const n = +e.key;
  if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); run(!S.play); } else if (e.key === 'ArrowLeft' && e.target.id !== 'time') step(-1 / 60); else if (e.key === 'ArrowRight' && e.target.id !== 'time') step(1 / 60);
  else if (e.key === 'f') setFloor(S.floor === 'dark' ? 'bright' : 'dark'); else if (n >= 1 && n <= 8) setLayer(LAYERS[n - 1], !fb.on[LAYERS[n - 1]]);
});
let kept = 'dark'; try { kept = localStorage.fireballFloor || 'dark'; } catch (e) { /* none kept */ } setFloor(FLOORS[kept] ? kept : 'dark');
if (still) S.t = HIT + 0.1; run(S.play);

function draw() {
  fb.seek(ball, Math.min(S.t, TOTAL - 1e-4)); fb.step(0); look(); st.resize(); if (st.time) st.time(240, 0, 0, 7, cam.dist); st.render();
  const t = Math.min(S.t, TOTAL), k = (t / TOTAL * 100).toFixed(2) + '%'; $('at').textContent = t.toFixed(2) + ' s'; document.querySelector('#line b').style.width = k; if (document.activeElement !== $('time') || S.play) $('time').value = t;
  beatKeys.forEach((b, i) => { const [, a, d] = starts[i], v = String(t >= a && (t < a + d || i === 3)); if (b.getAttribute('aria-pressed') !== v) b.setAttribute('aria-pressed', v); });
}
let last = 0;
function tick(now) {
  requestAnimationFrame(tick); const dt = Math.min(0.05, (now - last) / 1000 || 0); last = now; if (S.stop) return;
  if (S.play) { S.t += dt * S.speed; if (S.t > TOTAL + 0.4) S.t = 0; }
  draw();
}
$('note').textContent = `Drag to turn, scroll to zoom. ${st.backend}`;
requestAnimationFrame(tick);
window.LAB = { S, st, fb, ball, home: () => { cam = home(); moved = false; }, setCam: c => { cam = { ...cam, ...c }; moved = true; }, setFloor, setLayer, draw, crowd, HIT, TOTAL, LAYERS, lamp };
