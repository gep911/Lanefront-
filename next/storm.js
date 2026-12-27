// Lanefront "next" renderer: the storm over the battle (GEP 2026-12-22: "storm; lightning and gusts"). It moves the numbers in
// air.js and draws what the wind and the sky throw about:
// - gusts: patches of racing air, no two alike: anywhere in the view, small or (seldom) wide, now one alone, now a few in a row,
//   each with its own way, speed and strength. Trees, grass and flags bend under one (rig.js), the grass pales a little
//   (world.js), smoke is swept along (fx.js, toon.js), leaves fly with it. What shows the wind is a few fine lines (wind.js), well
//   apart from each other: some with every gust, and one now and then anywhere in the view. None with reduced motion.
// - lightning: now a glow inside the clouds, now a stroke that comes down outside the lane or on a mountain. The mist lights up round it, the whole
//   field for a tenth of a second, with shadows thrown from the stroke. Never where soldiers fight (a mage's bolt means something
//   there), never behind the menus, and with the system's reduced-motion setting only a slow, faint glow.
// Only a picture: nothing here is read by the sim, so Math.random is fine.
import * as THREE from 'three/webgpu';
import { attribute, cameraProjectionMatrix, cameraViewMatrix, exp, float, max, normalize, uniform, varying, vec2, vec3, vec4, Fn } from 'three/tsl';
import { AIR, WIND } from './air.js';
import { SUN } from './sky.js';
import { createWindLines, past, rocksOf } from './wind.js';
import { createMotes } from './motes.js';
import { Pool } from './rig.js';
import { Kit, F, col } from './kit.js';

const rnd = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const GUST = 430, CALM_WIND = 0.26;          // how fast a gust travels (world px a second, more or less), the wind between gusts
const FLASH = [[0, 1, 0.075], [0.19, 0.7, 0.13]]; // a stroke's light: two pulses (when, how bright, how fast it dies); two in any second at most
// what the wind carries, by the land it blows over
const LEAF = { human: ['#7d7a35', '#8a6a2c', '#5f6b2f'], elf: ['#b08a35', '#9a7a3a', '#6d7f3d'], orc: ['#5a4630', '#6d5136', '#3f362c'], dwarf: ['#6d543c', '#574536', '#7d674c'] };
// a leaf that the wind carries: its rib bent, its halves folded up along it, pointed at both ends, with an upper and an under side
const leafShape = () => {
  const at = [-0.85, -0.42, 0.1, 0.55, 0.95], wide = [0, 0.4, 0.44, 0.24, 0], T = [], p = (i, e) => [at[i], 0.42 * at[i] * at[i] - 0.12 + Math.abs(e) * wide[i] * 0.6, e * wide[i]], tri = (a, b, c) => T.push(...a, ...b, ...c, ...a, ...c, ...b);
  for (let i = 0; i < 4; i++) for (const e of [-1, 1]) { if (i < 3) tri(p(i, 0), p(i + 1, 0), p(i + 1, e)); if (i) tri(p(i, 0), p(i + 1, e), p(i, e)); }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(T, 3));
};

// ---------------------------------------------------------------- the stroke: one ribbon per branch, always turned to the camera
const MAXP = 420;
function createStroke(scene) {
  const g = new THREE.BufferGeometry(), A = (n) => { const a = new THREE.BufferAttribute(new Float32Array(MAXP * 2 * n), n); a.setUsage(THREE.StreamDrawUsage); return a; };
  const pos = A(3), tan = A(3), side = A(2), idx = new Uint16Array(MAXP * 6);
  g.setAttribute('position', pos); g.setAttribute('sTan', tan); g.setAttribute('sSide', side); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.index.setUsage(THREE.StreamDrawUsage);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }); m.fog = false; m.forceSinglePass = true;
  const k = uniform(0), sd = attribute('sSide', 'vec2'), across = varying(sd.x, 'vStroke');
  m.vertexNode = Fn(() => {
    const p = cameraViewMatrix.mul(vec4(attribute('position', 'vec3'), 1)), t = cameraViewMatrix.mul(vec4(attribute('sTan', 'vec3'), 0)).xy;
    const n = normalize(vec2(t.y.negate(), t.x).add(vec2(1e-5, 0))), w = sd.y.mul(max(float(1), p.z.negate().mul(1 / 620))); // (never thinner than a few pixels, however far)
    return cameraProjectionMatrix.mul(vec4(p.xy.add(n.mul(sd.x).mul(w)), p.z, 1));
  })();
  const a2 = across.mul(across); // a white-hot core in a blue glow
  m.colorNode = vec4(vec3(1, 1, 1).mul(exp(a2.mul(-90))).mul(2.6).add(vec3(0.34, 0.5, 1).mul(exp(a2.mul(-7)).sub(0.0009)).mul(0.42)), k);
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 9; mesh.visible = false; scene.add(mesh);
  let np = 0, ni = 0;
  // a jagged path from a to b
  function path(a, b, jag, steps) {
    let p = [a, b];
    for (let s = 0; s < steps; s++) { const q = [p[0]]; for (let i = 1; i < p.length; i++) { const u = p[i - 1], v = p[i], L = Math.hypot(v[0] - u[0], v[1] - u[1], v[2] - u[2]) * jag; q.push([(u[0] + v[0]) / 2 + rnd(-L, L), (u[1] + v[1]) / 2 + rnd(-L, L) * 0.4, (u[2] + v[2]) / 2 + rnd(-L, L)], v); } p = q; }
    return p;
  }
  function ribbon(p, w0, w1) {
    const n0 = np; if (np + p.length > MAXP) return;
    for (let i = 0; i < p.length; i++) {
      const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], w = w0 + (w1 - w0) * i / (p.length - 1);
      for (let s = 0; s < 2; s++) { const v = np * 2 + s; pos.setXYZ(v, ...p[i]); tan.setXYZ(v, b[0] - a[0], b[1] - a[1], b[2] - a[2]); side.setXY(v, s ? 1 : -1, w); }
      if (np > n0) { const v = np * 2; idx.set([v - 2, v - 1, v, v, v - 1, v + 1], ni); ni += 6; }
      np++;
    }
  }
  return {
    mesh, set k(v) { k.value = v; mesh.visible = v > 0.01; },
    // a stroke down to (x, y, z)
    make(x, y, z, size = 1) {
      np = ni = 0;
      const top = [x + rnd(-170, 170), y + 1050, z + rnd(-120, 120)], main = path(top, [x, y, z], 0.13, 6); ribbon(main, 15 * size, 5 * size);
      for (let i = 0, n = 3 + (Math.random() * 3 | 0); i < n; i++) {
        const at = main[(main.length * rnd(0.3, 0.86)) | 0], L = rnd(110, 300), a = rnd(0, 6.283);
        const b = path(at, [at[0] + Math.cos(a) * L * 0.75, Math.max(y + 30, at[1] - L * rnd(0.5, 0.95)), at[2] + Math.sin(a) * L * 0.75], 0.15, 4); ribbon(b, 7 * size, 1.5 * size);
      }
      pos.needsUpdate = tan.needsUpdate = side.needsUpdate = g.index.needsUpdate = true; g.setDrawRange(0, ni);
    }
  };
}

// ---------------------------------------------------------------- the storm
// c: { S, scene, camera, fx, world, mat (rig material), sound() -> storm-sfx.js or null, level() }
export function createStorm(st, c) {
  const { S, scene, camera, fx, world } = c, stroke = createStroke(scene);
  const lk = new Kit(3); lk.add(leafShape(), '#ffffff', F.TEAM); const leafPool = new Pool(scene, lk.geometry(), c.mat, { cap: 96, shadow: false });
  const leaves = [];
  let gustIn = rnd(2, 6), boltIn = rnd(6, 12), flash = null, thunder = [], wash = 0;
  const gusts = AIR.gusts.map(g => ({ on: false, at: g.at.value, is: g.is.value })), blowing = () => gusts.filter(g => g.on);
  fx.wind[0] *= 1.5; fx.wind[1] *= 1.5; AIR.calm.value = CALM_WIND; still();
  const X = x => x - S.W / 2, Z = y => y - S.MID, gy = (x, z) => world.ground(x + S.W / 2, z + S.MID);
  const landOf = (x, z) => { const m = world.map, T = S.Terrain || window.LanefrontTerrain; return (m && m.lands && T && T.landAt && T.landAt(m, x + S.W / 2, z + S.MID)) || 'human'; };
  const snowAt = (x, z) => { const u = x + S.W / 2, yard = S.FRONT_X || S.BUILD_X || S.BASE_W; return u > yard && u < S.W - yard && landOf(x, z) === 'dwarf' ? 1 : 0; }; // (a base's yard is swept)
  let rocks = [], rocksFor = null; const rocksNow = () => { if (rocksFor !== world.map) { rocksFor = world.map; rocks = rocksOf(world.map, -S.W / 2, -S.MID); } return rocks; }; // (the wind goes round them)
  const lines = createWindLines(scene, gy, snowAt, rocksNow), due = [], near = []; let lineIn = rnd(0.5, 2); // the lines' waiting list; where the last ones went
  // what floats in the air near the camera (motes.js); a blast and what burns send up ash and embers
  const woodAt = (x, z) => { let k = 0; for (const w of (world.map && world.map.woods) || []) k = Math.max(k, clamp(1.5 - Math.hypot(w.x - S.W / 2 - x, w.y - S.MID - z) / ((w.r || 40) + 60), 0, 1)); return k; };
  const motes = createMotes(scene, camera, { land: landOf, wood: woodAt });
  for (const [k, f] of [['onBlast', motes.blast], ['onFire', motes.fire]]) { const was = fx[k]; fx[k] = (...a) => { if (was) was(...a); f(...a); }; }
  const _v = new THREE.Vector3(), onScreen = (x, y, z) => { _v.set(x, y, z).project(camera); return _v.z < 1 ? _v : null; };

  function still() { for (const g of gusts) { g.on = false; g.is.x = 0; g.at.x = -1e6; } AIR.blows.value = 0; }
  // how clear of the other lines a spot is (lines run beside each other sooner than after each other)
  const clear = (x, z, c0, s0) => { let far = 1e9; for (const q of near) { const rx = x - q.x, rz = z - q.z; far = Math.min(far, Math.hypot((rx * c0 + rz * s0) * 0.45, rz * c0 - rx * s0)); } return far; };
  // a line of wind with its middle at (x, z), heading a: well clear of the others, or none at all
  function line(cam, x, z, a, k) {
    const d = Math.min(cam.dist, 2200), long = d * rnd(0.28, 0.6), c0 = Math.cos(a), s0 = Math.sin(a), life = rnd(1.8, 3.2);
    if (clear(x, z, c0, s0) < d * 0.085 || past(rocksNow(), x, z, c0, s0).q < 1.12) return false;
    near.push({ x, z, t: life * 0.8 });
    lines.add(x, z, a, long, life, { k, high: rnd(9, 20) * clamp(d / 520, 0.7, 2.4) }); return true;
  }
  // one anywhere in the view, where there is the most room for it
  function breeze(cam) {
    const a = Math.atan2(WIND[1], WIND[0]) + rnd(-0.3, 0.3), c0 = Math.cos(a), s0 = Math.sin(a), d = Math.min(cam.dist, 2200), F = AIR.focus.value; let best = null;
    for (let i = 0; i < 6; i++) { const u = rnd(-0.56, 0.56) * d, v = rnd(-0.36, 0.5) * d, x = cam.tx + F.z * v - F.w * u, z = cam.tz + F.w * v + F.z * u, far = past(rocksNow(), x, z, c0, s0).q < 1.12 ? -1 : clear(x, z, c0, s0); if (!best || far > best.far) best = { x, z, far }; }
    line(cam, best.x, best.z, a, rnd(0.8, 1.1));
  }
  // how far the view reaches round where the camera looks
  const viewR = cam => Math.min(1500, cam.dist * 0.75);
  // a new gust somewhere in the view (o: tests: { k strength, wide, x, z } )
  function gust(cam, o = {}) {
    const g = gusts.find(q => !q.on); if (!g) return null;
    const R = viewR(cam), big = Math.random() < 0.08, wide = o.wide || clamp(R * (big ? rnd(0.5, 0.65) : 0.18 + 0.32 * Math.random() ** 1.4), 45, 680), long = clamp(wide * rnd(1.7, 3.8), 130, 1300);
    const a = Math.atan2(WIND[1], WIND[0]) + rnd(-0.4, 0.4), s = rnd(-1, 0.35) * R, w = rnd(-0.8, 0.8) * R;
    g.on = true; g.a = a; g.turn = rnd(-0.14, 0.14); g.v = GUST * rnd(0.6, 1.2) * clamp(Math.sqrt(cam.dist / 700), 0.5, 1.25); g.k = o.k || rnd(0.55, 1.15);
    g.t = 0; g.rise = rnd(0.25, 0.7); g.life = (rnd(0.7, 1.8) * R + long * 0.6) / g.v + g.rise;
    g.at.set(o.x != null ? o.x : cam.tx + s * WIND[0] - w * WIND[1], o.z != null ? o.z : cam.tz + s * WIND[1] + w * WIND[0], Math.cos(a), Math.sin(a)); g.is.set(0, wide, long, rnd(0, 40));
    AIR.blows.value = blowing().length;
    for (let i = 0, n = 4 + Math.round(clamp(wide / R, 0, 0.6) * 10); i < n; i++) due.push({ t: g.rise * 0.6 + i * rnd(0.08, 0.3), g, w: ((i * 2.4 + 0.5) % n / n * 2 - 1) * 1.15 + rnd(-0.15, 0.15), b: rnd(0, 0.55), n: 3 }); // (its lines, side by side across it, not all at once)
    return g;
  }
  // where a stroke comes down: outside the lane or on a mountain (no soldier stands there), on the far side of the view if it can
  // (null: nowhere in view)
  function spot(cam) {
    let best = null; const tops = ((world.map && world.map.mtns) || []).flatMap(m => m.parts);
    for (let i = 0; i < 48; i++) {
      let x, z;
      if (i < tops.length * 3) { const m = tops[i % tops.length]; x = X(m.x + rnd(-0.3, 0.3) * m.rx); z = Z(m.y + rnd(-0.3, 0.3) * m.ry); }
      else {
        const a = rnd(0, 6.283), d = cam.dist * rnd(0.25, 1.3); x = cam.tx + Math.cos(a) * d; z = cam.tz + Math.sin(a) * d;
        if (z + S.MID > -30 && z + S.MID < S.H + 30 && Math.abs(x) < S.W / 2 + 60) continue;
      }
      const p = onScreen(x, gy(x, z), z); if (!p || Math.abs(p.x) > 0.92 || p.y < -0.45 || p.y > 0.8) continue;
      const v = Math.random() * 0.6 - Math.abs(p.y - 0.4); if (!best || v > best.v) best = { x, z, v }; // (low enough in the picture for the stroke above it to show)
    }
    return best;
  }
  function strike(cam, bolt = Math.random() < 0.55) {
    const at = bolt ? spot(cam) : null, a = rnd(0, 6.283), D = Math.min(1500, cam.dist * 0.9 + 300);
    const x = at ? at.x : cam.tx + Math.cos(a) * D, z = at ? at.z : cam.tz + Math.sin(a) * D, far = Math.hypot(x - cam.tx, z - cam.tz) + cam.dist * 0.4;
    flash = { t: 0, k: at ? 1 : rnd(0.3, 0.5), bolt: !!at, dir: new THREE.Vector3(x - cam.tx, 0, z - cam.tz).normalize().multiplyScalar(0.8).setY(0.6) };
    AIR.bolt.value.set(x, z, 0, at ? 420 : 760);
    if (at) { const y = gy(x, z); stroke.make(x, y, z, clamp(cam.dist / 900, 0.55, 1.5)); fx.light(x, y + 40, z, '#cfdcff', 5, 260, 0.35); fx.groundGlow(x, y, z, 60, '#a9c4ff', 0.4, 0.5); fx.spark(x, y + 2, z, 10, 60, '#dfe9ff'); }
    thunder.push({ in: clamp(far / 1500, 0.12, 2.2) + (at ? 0 : rnd(0.6, 1.6)), k: at ? clamp(1.15 - far / 4200, 0.45, 1) : 0.4, x: x + S.W / 2, y: z + S.MID, near: !!at && far < 1500 });
  }
  // k: how bright the lightning is this instant (stage.js has set the sun and the sky for this frame already)
  function light(k, calm) { st.strike(k, flash && flash.bolt && !calm && k > 0.22 ? flash.dir : null); }
  function blow(dt, cam) { // the gusts move on; what flies with them. Returns how hard it blows round the middle of the view
    const R = viewR(cam), size = clamp(cam.dist / 520, 0.7, 2.6), low = c.level() <= 1 ? 0.5 : 1; let here = 0;
    for (const g of blowing()) {
      g.t += dt; g.a += g.turn * dt; const c0 = Math.cos(g.a), s0 = Math.sin(g.a), A = g.at, B = g.is;
      A.set(A.x + c0 * g.v * dt, A.y + s0 * g.v * dt, c0, s0);
      const off = Math.hypot(A.x - c0 * B.z * 0.4 - cam.tx, A.y - s0 * B.z * 0.4 - cam.tz); // (its middle, from the middle of the view)
      if (g.t >= g.life || off > R * 2.6 + B.z) { g.on = false; B.x = 0; A.x = -1e6; continue; } // (spent, or the camera has gone elsewhere)
      B.x = g.k * clamp(g.t / g.rise, 0, 1) * clamp((g.life - g.t) / (g.life * 0.4), 0, 1);
      here = Math.max(here, B.x * clamp(1.35 - off / (R + B.y), 0, 1) * clamp(0.55 + B.y / R, 0, 1));
      // (what it carries lies in the gust's body, more the bigger a part of the view it fills)
      const at = back => { const w = rnd(-0.8, 0.8) * B.y, x = A.x - c0 * back - s0 * w, z = A.y - s0 * back + c0 * w; return [x, gy(x, z), z]; };
      const some = r => { r *= dt * low * B.x * clamp(B.y / R * 2.4, 0.35, 1.6); return Math.floor(r) + (Math.random() < r % 1 ? 1 : 0); };
      if (cam.dist < 1500) for (let i = some(26); i > 0 && leaves.length < 90; i--) {
        const p = at(rnd(-0.05, 0.6) * B.z), cs = LEAF[landOf(p[0], p[2])] || LEAF.human;
        leaves.push({ x: p[0], y: p[1] + (Math.random() < 0.3 ? rnd(30, 75) : rnd(2, 26)), z: p[2], dx: c0, dz: s0, v: rnd(0.55, 1) * g.v, vy: rnd(4, 26), t: 0, life: rnd(1.6, 3), a: rnd(0, 6), sp: rnd(5, 13), s: rnd(0.8, 1.4) * Math.sqrt(size), c: col(cs[(Math.random() * cs.length) | 0]) }); // (some high enough to clear the roofs)
      }
    }
    AIR.blows.value = blowing().length;
    for (let i = near.length - 1; i >= 0; i--) if ((near[i].t -= dt) <= 0) near.splice(i, 1);
    for (let i = due.length - 1; i >= 0; i--) {
      const q = due[i], A = q.g.at, B = q.g.is; if ((q.t -= dt) > 0) continue;
      const w = q.w * B.y, back = q.b * B.z;
      if (!q.g.on || line(cam, A.x - A.z * back - A.w * w, A.y - A.w * back + A.z * w, q.g.a + rnd(-0.16, 0.16), clamp(q.g.k, 0.7, 1.1)) || --q.n <= 0) { due.splice(i, 1); continue; }
      q.t = 0.25; q.w = rnd(-1.3, 1.3); q.b = rnd(-0.2, 0.7); // (no room there: somewhere else in a moment)
    }
    lines.step(dt);
    leafPool.begin(); const hills = rocksNow();
    for (let i = leaves.length - 1; i >= 0; i--) {
      const f = leaves[i]; f.t += dt; if (f.t > f.life) { leaves[i] = leaves[leaves.length - 1]; leaves.pop(); continue; }
      f.v *= 1 - 0.35 * dt; f.vy -= 13 * dt; const w = past(hills, f.x, f.z, f.dx, f.dz); f.x += w.c * f.v * dt; f.z += w.s * f.v * dt + Math.sin(f.t * 4 + f.a) * 14 * dt; f.y += (f.vy + Math.sin(f.t * 6 + f.a) * 12) * dt;
      const g = gy(f.x, f.z) + 0.6; if (f.y < g) { f.y = g; f.vy = rnd(4, 18); f.v *= 0.8; } // (skips along the ground)
      const s = f.s * clamp((f.life - f.t) * 3, 0, 1) * clamp(f.t * 5, 0, 1);
      leafPool.put(f.x, f.y, f.z, f.a + f.t * f.sp * 0.6, s, 0, 0, 0, f.c[0], f.c[1], f.c[2], 0, 0, f.t * f.sp * 0.5, 0, 1e5, Math.sin(f.t * f.sp));
    }
    leafPool.end();
    return here;
  }

  return {
    // dt: the effects' time (0 while paused); o: { calm: reduced motion, backdrop: behind the menus }
    step(dt, cam, o) {
      const rage = clamp((st.sky.storm - 0.3) / 0.45, 0, 1);
      if (!o.backdrop && !o.calm && (gustIn -= dt) <= 0) { gust(cam); gustIn = Math.random() < 0.3 ? rnd(0.3, 1.6) : rnd(2.5, 10); } // (now and then a few in a row)
      if (!o.backdrop && !o.calm && (lineIn -= dt) <= 0) { lineIn = rnd(0.12, 0.34); breeze(cam); } // (between gusts too)
      const here = blow(dt, cam); AIR.drift.value.x += WIND[0] * (16 + here * 40) * dt; AIR.drift.value.y += WIND[1] * (16 + here * 40) * dt;
      if (!o.backdrop && (boltIn -= dt * rage) <= 0) { boltIn = rnd(9, 20); strike(cam, o.calm ? false : undefined); } // (only with a storm overhead, or near)
      let k = 0;
      if (flash) {
        flash.t += dt; const t = flash.t;
        if (o.calm) k = 0.16 * Math.sin(Math.PI * Math.min(1, t / 1.6)); // a slow, faint glow
        else { for (const [at, p, d] of FLASH) if (t >= at) k = Math.max(k, p * Math.exp(-(t - at) / d)); k = Math.max(k, 0.12 * Math.exp(-t / 0.45)) * flash.k; }
        stroke.k = flash.bolt ? clamp(k * 1.7 - 0.13, 0, 1) : 0;
        if (t > (o.calm ? 1.6 : 1.8)) { flash = null; k = 0; stroke.k = 0; }
      }
      light(k, o.calm); motes.step(dt, cam, st.L.fx, st.sky, o.calm || o.backdrop);
      const snd = c.sound(); for (let i = thunder.length - 1; i >= 0; i--) { const q = thunder[i]; q.in -= dt; if (q.in <= 0) { thunder.splice(i, 1); if (snd && !o.backdrop) snd.thunder(q.k, q.near, clamp((q.x - cam.tx - S.W / 2) / cam.dist, -0.8, 0.8)); } }
      wash += (CALM_WIND + here * 0.75 - wash) * Math.min(1, dt * 2.5); if (snd) snd.wind(o.backdrop ? 0 : wash);
    },
    reset() { leaves.length = 0; thunder.length = 0; flash = null; stroke.k = 0; still(); lines.clear(); motes.clear(); due.length = near.length = 0; gustIn = rnd(2, 6); lineIn = rnd(0.5, 2); boltIn = rnd(6, 12); },
    // tests: start one now (cam: view.js's camera)
    gust, strike, motes, get sound() { return c.sound() && { ...c.sound().state, ...c.sound().played }; }, get state() { return { gusts: blowing().map(g => ({ x: g.at.x | 0, z: g.at.y | 0, k: +g.is.x.toFixed(2), wide: g.is.y | 0, long: g.is.z | 0, life: +g.life.toFixed(1) })), next: +gustIn.toFixed(2), blow: +wash.toFixed(2), flash: flash ? +AIR.bolt.value.z.toFixed(3) : 0, bolt: !!(flash && flash.bolt), at: [AIR.bolt.value.x | 0, AIR.bolt.value.y | 0], leaves: leaves.length, lines: near.length, strands: lines.live, sun: +SUN.col.value.length().toFixed(3), hour: +st.sky.hour.toFixed(2), storm: +st.sky.storm.toFixed(2), wind: fx.wind.slice() }; }
  };
}
