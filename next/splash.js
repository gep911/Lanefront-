// Empires Front 3D view: what disturbs the water and what comes of it (GEP 2026-12-26: "How does it interact with units going through,
// explosions": big water columns and spreading waves first, then the shores, whoever wades, the ships).
//   blast()  a shell, a bomb, a strike in the sea, a lake or a pond: a column of froth (spray.js), waves (ripples.js) that run out and wash
//            up on the shore, drops that rain down on land and water; a boiling one steams
//   wade()   legs, hooves, wheels and tracks in the shallows: each foot that comes down splashes, whoever moves pushes a wave before it;
//   drip()   out of the water it drips for a few seconds and leaves a wet trail
//   ship()   a hull lifts the water at its bow and drops it astern, spray flies off the bow; the waves of a blast make it pitch and roll
//   sink()   a ship going down: air boils up round it, and the sea closes over it with a last gush
//   fall()   whatever falls in: a man, an aircraft, a piece of a wreck
// Only the view knows of all this; the battle's rules never see it.
import * as THREE from 'three/webgpu';
import { Fn, abs, dot, float, ivec2, max, min, screenUV, select, smoothstep, texture, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { V, load, spotAt } from './frame.js';
import { SPEED, createRipples, isWater } from './ripples.js';
import { WATERS, createSpray } from './spray.js';
import { GLARE, MIRROR } from './water.js';

const TAU = 6.28318, clamp = (v, a, b) => v < a ? a : v > b ? b : v, rnd = (a, b) => a + Math.random() * (b - a);
const WETFOR = 4.5; // s that who has waded drips

export function createSplash({ S, st, scene, camera, world }) {
  const rip = createRipples(st.renderer, scene), spray = createSpray(scene, { rip, dry: (x, z) => world.surface(x + S.W / 2, z + S.MID) == null });
  // What glares, for the water to mirror (water.js GLARE): flames, beams and blasts are see-through, so the picture of the solid things does not know them. It is
  // taken out of the last frame's whole picture, a quarter as wide: what is hot of hue, and what is brighter than anything the sun shines on
  const last = st.finish && st.finish.picture, glare = last ? new THREE.RenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }) : null, px = uniform(new THREE.Vector2(1, 1)); let shine = null;
  if (glare) {
    const whole = texture(last.texture), m = new THREE.NodeMaterial(); m.name = 'glare'; m.depthTest = m.depthWrite = false; m.blending = THREE.NoBlending; m.fog = false; m.lights = false;
    m.fragmentNode = Fn(() => {
      const sum = vec3(0).toVar();
      for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const v = whole.sample(screenUV.add(px.mul(vec2(x, y)))).toVar(), c = select(abs(dot(v, vec4(1))).lessThan(1e5), v, vec4(0)).rgb.toVar();
        sum.addAssign(min(c, vec3(6)).mul(max(smoothstep(0.3, 0.8, c.r.sub(max(c.g.mul(0.72), c.b.mul(1.15)))), smoothstep(1.3, 2.4, dot(c, vec3(0.2126, 0.7152, 0.0722))))));
      }
      const wet = float(0).toVar(); // (not what glares on the water itself: mirrored again and again the whole lake would catch fire. Nor what touches it on the picture: the outlines of lilies, dead wood and the shore fed on each other in the rain until they glowed red)
      for (const [x, y] of [[0, 0], [-4, 0], [4, 0], [0, -4], [0, 4]]) { const uv = min(max(screenUV.add(px.mul(vec2(x, y))), vec2(0.001)), vec2(0.999)).toVar(); wet.assign(max(wet, isWater(spotAt(uv, load('far', ivec2(uv.mul(V.size.xy))).r)))); }
      return vec4(sum.mul(wet.oneMinus()).mul(0.25), 1);
    })();
    shine = new THREE.QuadMesh(m); GLARE.value = glare.texture;
  }
  let K = 1, clock = 0;
  const waves = []; // the blasts whose waves still run: { x, z, t, k }
  const doing = []; // what goes on for a while: { t, end, run }
  // the water at a spot of the world: how high it stands, how deep it is, whose it is (spray.js WATERS). False: none there
  const at = { y: 0, deep: 0, w: 0 };
  function look(x, z) {
    const sx = x + S.W / 2, sy = z + S.MID, y = world.surface(sx, sy); // (S.W and S.MID change with the map)
    if (y == null) return false;
    at.y = y; at.deep = y - world.hG(sx, sy); at.w = Math.max(0, WATERS.indexOf(world.waterOf(sx, sy))); return true;
  }
  const go = (end, run, wait = 0) => { if (doing.length < 200) doing.push({ t: -wait, end, run }); };
  // drops thrown up in a crown: n of them, up to `out` px/s to the sides and `up` px/s high, size across; dir, wide: only toward one side
  function crown(x, y, z, w, n, out, up, size, r = 0, dir = 0, wide = TAU, push = null) {
    for (let i = 0; i < n; i++) {
      const a = dir + (Math.random() - 0.5) * wide, c = Math.cos(a), s = Math.sin(a), o = out * rnd(0.45, 1), u = up * rnd(0.45, 1.05);
      spray.lump(x + c * r, y + 0.2, z + s * r, c * o + (push ? push[0] : 0), u, s * o + (push ? push[1] : 0), size * rnd(0.6, 1.25), w, y, { c: 0.8, tear: 0.7, grow: 1.25, long: 0.9 });
    }
  }
  // how hard (px/s²) to push water at one end of a stretch a px long either way, so that it stands h px higher there while the push lasts
  const push = (h, a) => h * SPEED * SPEED * 2.47 / (a * a);
  // the waves of a blow of size k on the water: a hollow first, the water rushes back and stands up in the middle, and so on; froth over it
  function blow(x, z, k, shallow = 1) {
    const r = 9 * Math.pow(k, 0.7), P = 0.62 * Math.pow(k, 0.3), A = 880 * Math.pow(k, 0.22) * (0.4 + 0.6 * shallow), seed = Math.random() * 9;
    const last = 7 + 0.45 * k; rip.wake(x, z, r + SPEED * (last - 0.5), last, 1);
    rip.add(P * 2.4, (t, dt) => rip.put(x, z, r * 2.2, r * 2.2, 0, -Math.cos(TAU * t / P) * Math.exp(-t / (P * 0.8)) * A * dt, 0, 0, 0, 0, seed));
    // froth: white under the plume itself, and from there long streaks and a broken ring run out over the dark water and thin as they go
    const L = 1.3 + 0.1 * Math.min(k, 6), arms = Array.from({ length: 5 + Math.round(Math.min(k, 6)) }, (_, i, A) => [(i + rnd(-0.35, 0.35)) / 9 * TAU * 9 / (5 + Math.round(Math.min(k, 6))), rnd(0.7, 1.25), rnd(0.1, 0.24), rnd(0.35, 0.75)]);
    rip.add(L, (t, dt) => {
      const q = t / L, u = Math.sqrt(q), R = r * (0.62 + 0.55 * u); rip.put(x, z, R, R, 0, 0, dt * 3.6 * (1 - q), dt * 2.4 * (1 - q), seed, q > 0.45 ? 0.6 * q : 0, seed);
      for (const [dir, far, wide, long] of arms) { const o = r * (0.6 + 1.9 * u * far); rip.put(x + Math.cos(dir) * o, z + Math.sin(dir) * o, r * long * (0.6 + u), r * wide * (1 + u), 0, 0, dt * 2.3 * (1 - q), 0, -dir, 0, seed + dir); }
    });
    if (k > 0.5) { waves.push({ x, z, t: 0, k }); if (waves.length > 14) waves.shift(); }
  }
  const W = {
    rip, spray, WETFOR,
    build() { rip.build(world.waterMap()); W.clear(); },
    dried(i0, j0, i1, j1) { rip.bed(world.waterMap(), i0, j0, i1, j1); }, // (a pond's water has sunk: world.js)
    // how far from the eye a spot is, 0: outside the picture (m: by how much it may be)
    sees(x, y, z, m) {
      const e = camera.matrixWorld.elements, p = camera.projectionMatrix.elements, dx = x - e[12], dy = y - e[13], dz = z - e[14], f = -(dx * e[8] + dy * e[9] + dz * e[10]);
      return f < -m || Math.abs(dx * e[0] + dy * e[1] + dz * e[2]) > f / p[0] + m || Math.abs(dx * e[4] + dy * e[5] + dz * e[6]) > f / p[5] + m ? 0 : Math.max(1, f);
    },
    clear() { rip.clear(); spray.clear(); waves.length = doing.length = 0; },
    level(k) { K = k; spray.share = k; },
    // a blast of size k (1: a shell) at world (x, z); o.hot: it boils the water (plasma, a base strike). False: there is no water
    blast(x, z, k, o = {}) {
      if (!look(x, z)) return false; const { y, w } = at, shallow = clamp(at.deep / 6, 0.25, 1);
      blow(x, z, k, shallow); spray.column(x, y, z, k * (0.55 + 0.45 * shallow), w);
      if (o.hot) { // it goes on boiling where it struck, under a bank of steam
        const R = 12 * Math.pow(k, 0.7), s = Math.pow(k, 0.6); let n = 0, m = 0;
        go(3.5, (t, dt) => {
          const left = 1 - t / 3.5; for (n += dt * 26 * left; n > 1; n--) { const a = Math.random() * TAU, q = Math.sqrt(Math.random()) * R, b = rnd(3, 7) * s; rip.put(x + Math.cos(a) * q, z + Math.sin(a) * q, b, b, 0, rnd(20, 60), 0.3, 0.3, 0, 0, Math.random() * 9); }
          for (m += dt * 9 * left * K; m > 1; m--) { const a = Math.random() * TAU, q = Math.sqrt(Math.random()) * R; spray.mist(x + Math.cos(a) * q, y + 4 * s, z + Math.sin(a) * q, rnd(-4, 4), rnd(14, 30), rnd(-4, 4), s * rnd(14, 24), rnd(2.4, 4), 0.42, w); }
        }, 0.25);
      }
      return true;
    },
    // something falls into the water at world (x, z), as heavy as a blast of size k. False: there is no water
    fall(x, z, k) {
      if (!look(x, z)) return false;
      if (k >= 0.3) { blow(x, z, k, clamp(at.deep / 6, 0.25, 1)); spray.column(x, at.y, z, k, at.w); return true; }
      const s = Math.pow(k * 10, 0.4); rip.wake(x, z, 60, 3, 1); rip.put(x, z, 6 * s, 6 * s, 0, -90 * s, 0.5, 0.15, 0, 0, Math.random() * 9);
      crown(x, at.y, z, at.w, Math.round(8 * s * K) + 3, 26 * s, 48 * s, 1.5 * s, 1.5 * s); crown(x, at.y, z, at.w, 3, 5, 62 * s, 1.7 * s); return true;
    },
    // one who wades, at world (x, z), the water there at height wl. r: the view's record of it (view.js unitRec); R: how big it is (px across, half);
    // spd: how fast (px/s), yaw: which way it goes, now: the view's clock; heavy: a machine or a beast, near: is it near enough to see drops
    wade(r, x, z, wl, R, spd, yaw, now, dt, heavy, near) {
      r.wet = WETFOR; if (dt <= 0) return; look(x, z); const w = at.w, deep = clamp(at.deep, 0, 3.4) / 3.4, c = Math.cos(yaw), s = -Math.sin(yaw), v = clamp(spd / 18, 0, 1.3), big = Math.sqrt(R / 5);
      if (v < 0.06 && Math.random() > dt * 0.8) return; // (standing still, it moves the water a little now and then)
      rip.wake(x, z, R + 40, 2.2, 1);
      if (v < 0.06) { rip.put(x, z, R, R, 0, -9 * big, 0, 0); return; }
      rip.put(x + c * R * 0.4, z + s * R * 0.4, R * 1.6, R * 1.15, 0, dt * push((heavy ? 0.55 : 0.85) * big * v * deep, R * 1.6), heavy ? dt * 0.7 * v : 0, dt * 0.12 * v, yaw, 0, 0, 1);
      if (!heavy) rip.put(x - c * R * 0.35, z - s * R * 0.35, R * 0.75, R * 0.6, 0, 0, dt * 1.5 * v * deep, dt * 0.5 * v, yaw, 0, Math.random() * 9); // (the froth he leaves behind him)
      // its feet: where they come down, as the view knows them (steps.js), or one every stride
      const L = r.f2 || r.f1; let n = 0;
      if (L && L.now === now && !heavy) { let m = 0; for (let i = 0; i < L.f.length; i++) if (L.f[i].down) m |= 1 << i; const down = m & ~r.feet; r.feet = m; if (down) for (let i = 0; i < L.f.length; i++) if (down & 1 << i) { foot(L.f[i].x, L.f[i].z, i); n++; } }
      else if (!heavy && (r.slosh += spd * dt) > R * 1.3) { r.slosh = 0; r.feet ^= 1; const q = (r.feet & 1 ? 1 : -1) * R * 0.3; foot(x + c * R * 0.4 - s * q, z + s * R * 0.4 + c * q); }
      else if (heavy && (r.slosh += spd * dt) > R * 0.6) { // (a machine's tracks and wheels throw it out to the sides, clear of the hull)
        r.slosh = 0; r.feet ^= 1; const q = r.feet & 1 ? 1 : -1, l = R * rnd(0.1, 1.05), o = q * R * 0.7, px = x + c * l - s * o, pz = z + s * l + c * o, b = big * 1.25;
        rip.put(px, pz, 3 * b, 3 * b, 0, -17 * (0.4 + 0.6 * v), 0.4, 0.14, 0, 0, Math.random() * 9);
        if (near) crown(px, wl, pz, w, Math.round(rnd(3, 6) * (0.5 + 0.5 * v) * K), 13 * b, (9 + 12 * v) * b, 0.6 * b, 0.5 * b, Math.atan2(c * q + 0.5 * s, -s * q + 0.5 * c), 1.7, [c * spd * 0.55, s * spd * 0.55]);
      }
      function foot(fx_, fz) {
        rip.put(fx_, fz, 4.4 * big, 4.4 * big, 0, -34 * (0.4 + 0.6 * v) * (0.3 + 0.7 * deep), 0.45, 0.14, 0, 0, Math.random() * 9);
        if (near) crown(fx_, wl, fz, w, Math.round(rnd(3, 6) * (0.5 + 0.5 * v) * K), 15 * big, (15 + 17 * v) * big, 0.7 * big, 0.8 * big, -yaw, 4.2, [c * spd * 0.55, s * spd * 0.55]);
      }
    },
    // ... and once he is out: h: how tall he is, y: where his feet are
    drip(r, x, y, z, R, h, spd, yaw, dt, heavy, near) {
      if (dt <= 0) return; r.wet -= dt; const k = clamp(r.wet / WETFOR, 0, 1);
      if (near && Math.random() < dt * 22 * k * K * (R / 5)) { const a = Math.random() * TAU, q = R * rnd(0.15, 0.5); spray.lump(x + Math.cos(a) * q, y + h * rnd(0.15, 0.6), z + Math.sin(a) * q, 0, -4, 0, rnd(0.28, 0.5), 0, y, { c: 0.2, tear: 0, grow: 1, long: 1.6 }); }
      if ((r.slosh += spd * dt) > (heavy ? 3 : R * 0.8)) { // his wet feet, or the two lines of a machine's tracks
        r.slosh = 0; r.feet ^= 1; const c = Math.cos(yaw), s = -Math.sin(yaw), b = heavy ? R * 0.24 : clamp(R * 0.42, 2.4, 5);
        for (const q of heavy ? [-1, 1] : [r.feet & 1 ? 1 : -1]) { const o = q * R * (heavy ? 0.6 : 0.26), px = x - s * o, pz = z + c * o; rip.wake(px, pz, b, 0, 2); rip.put(px, pz, b * (heavy ? 1.3 : 1.25), b, 0, 0, 0, (heavy ? 0.6 : 1.1) * k + 0.1, yaw, 0, Math.random() * 9); }
      }
    },
    // a ship under way: L, B: half its length and breadth; sub: awash
    ship(r, x, z, yaw, L, B, spd, dt, sub, near) {
      if (dt <= 0) return; const v = clamp(spd / 9, 0, 1.2); if (v < 0.05) { if (Math.random() < dt * 0.5) { rip.wake(x, z, L + 30, 2.5); rip.put(x, z, L, B * 1.4, 0, rnd(-5, 5), 0, 0, yaw); } return; }
      const c = Math.cos(yaw), s = -Math.sin(yaw), y = world.water, size = Math.sqrt(L / 14);
      rip.wake(x, z, L + 45, 2.6, 1); rip.put(x, z, L * 1.15, B * 1.6, 0, dt * push(0.9 * v * size, L * 1.15), 0, 0, yaw, 0, 0, 1);
      const a = rnd(-1, 1); rip.put(x - c * L + s * a * B * 0.4, z - s * L - c * a * B * 0.4, B * 0.7, B * 0.7, 0, rnd(-1, 1) * 26 * v * size, dt * 2.4 * v, dt * 1.6 * v, 0, 0, Math.random() * 9); // (the screws' water, astern)
      if (!near || sub) return;
      // the bow throws it aside, in bursts as it goes down into a swell
      const dip = Math.max(0, Math.sin(clock * 1.5 + r.o.id * 1.7 + 1.2)); r.slosh += dt * (3 + 24 * dip * dip) * v * K;
      while (r.slosh > 1) { r.slosh--; const q = Math.random() < 0.5 ? -1 : 1, b = rnd(0.72, 0.98), bx = x + c * L * b - s * q * B * (1.05 - b) * 2.2, bz = z + s * L * b + c * q * B * (1.05 - b) * 2.2; crown(bx, y, bz, 0, 2, 17 * size, (14 + 20 * dip) * size, 1.15 * size, 0.6, Math.atan2(c * q, -s * q), 1.3, [c * spd * 0.8, s * spd * 0.8]); }
    },
    // how a blast's waves move what floats at world (x, z), a hull lying along yaw: into o { y: up, roll, pitch }
    rock(x, z, yaw, size, o) {
      o.y = o.roll = o.pitch = 0;
      for (const w of waves) {
        const dx = x - w.x, dz = z - w.z, d = Math.hypot(dx, dz) + 1, u = w.t - d / (SPEED * 1.15); if (u < 0 || u > 5) continue;
        const h = 2.6 * Math.pow(w.k, 0.55) / (1 + d / 60) * Math.min(1, u * 3) * Math.exp(-u * 0.75) / size, p = u * TAU / (1.1 + 0.25 * Math.pow(w.k, 0.3)), t = Math.cos(p) * h * 0.075, c = Math.cos(yaw), s = -Math.sin(yaw);
        o.y += Math.sin(p) * h; o.pitch += t * (dx * c + dz * s) / d * 0.5; o.roll += t * (dz * c - dx * s) / d;
      }
    },
    // a ship going down: u: 0 .. 1 how far it is gone; c: the view's record of the wreck
    sink(c, L, u, dt) {
      if (dt <= 0) return; const y = world.water, a = rnd(-1, 1), q = rnd(-1, 1), cs = Math.cos(c.yaw), sn = -Math.sin(c.yaw), x = c.x + cs * a * L * 0.8 - sn * q * L * 0.25, z = c.z + sn * a * L * 0.8 + cs * q * L * 0.25, size = Math.sqrt(L / 14);
      rip.wake(c.x, c.z, L + 50, 3, 1); const on = Math.min(1, u * 6) * clamp((1 - u) * 5, 0, 1); if (on <= 0) return;
      if (Math.random() < dt * 30 * on) { const b = rnd(2.5, 6) * size; rip.put(x, z, b, b, 0, rnd(-40, 70), 0.45, 0.3, 0, 0, Math.random() * 9); if (Math.random() < 0.5 * K) crown(x, y, z, 0, 3, 9 * size, 26 * size, 1.1 * size, b * 0.4); }
    },
    gulp(x, z, L) { const k = clamp(L / 16, 0.5, 2.2); blow(x, z, k); spray.column(x, world.water, z, k * 0.55, 0); },
    step(dt) {
      clock += dt; for (let i = waves.length - 1; i >= 0; i--) if ((waves[i].t += dt) > 14) waves.splice(i, 1);
      for (let i = doing.length - 1; i >= 0; i--) { const e = doing[i]; e.t += dt; if (e.t < 0) continue; if (dt > 0) e.run(Math.min(e.t, e.end), dt); if (e.t >= e.end) { doing[i] = doing[doing.length - 1]; doing.pop(); } }
      spray.update(dt); rip.tick(dt); rip.damp();
    },
    draw(seen) {
      rip.draw(seen); if (!shine || !seen || !(MIRROR.value > 0)) return; const w = Math.ceil(last.width / 4), h = Math.ceil(last.height / 4);
      if (glare.width !== w || glare.height !== h) { glare.setSize(w, h); px.value.set(1 / last.width, 1 / last.height); }
      st.renderer.setRenderTarget(glare); shine.render(st.renderer); st.renderer.setRenderTarget(null);
    }
  };
  return W;
}
