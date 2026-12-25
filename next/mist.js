// Lanefront "next" renderer: the low fog of the storm (GEP 2026-12-23: "denser, a lot closer to the ground, units who go through
// it momentarily part the fog, the fog closes up behind units, explosions momentarily also split the fog where they explode"; then
// "combat also displaces fog", and its density "down like 10%",
// and "the place where the fog is displaced thinner than what it is now": the gaps a third narrower).
// A thick layer lying on the ground, about as deep as a soldier is high. Hills, trees, walls and houses stand out of it; it
// follows the land, gathers in hollows and thins out on slopes and tops. It is no thing of its own: every material works out how
// much fog lies between the eye and the spot it draws (scene.fogNode), so nothing is sorted and it costs no draw call.
//   land   a coarse map of the ground's height under the fog and of how much fog gathers there, made once a map
//   open   a finer one of where the fog is parted: units, blasts and the fighting push it aside here on the processor, it closes
//          by itself
// The far sides' haze (air.js) lies behind it. It shows only what the player sees: hidden enemies leave no trail.
import * as THREE from 'three/webgpu';
import { Fn, If, abs, cameraPosition, clamp, exp, float, fog, length, max, mix, positionWorld, smoothstep, texture, time, uniform, vec2, vec4 } from 'three/tsl';
import { AIR, gustAt, hazeAt, mistCol, streaks } from './air.js';
import { U, fogNode } from './rig.js';

const TOP = 12;        // how high the fog stands over level ground, about (px: a soldier is 13 tall)
const DENSE = 0.3;     // how fast it hides what is behind it (per px of the way through)
const MOST = 0.87;      // what it hides at its thickest (0.97 until GEP asked for 10% less)
const SUN = [-0.8, -0.6]; // the side its billows are lit from (world x, z)

const map2 = (type, format) => { const t = new THREE.DataTexture(type === THREE.HalfFloatType ? new Uint16Array(4 * 2) : new Uint8Array(4), 2, 2, format, type); t.magFilter = t.minFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; return t; };
const landTex = map2(THREE.HalfFloatType, THREE.RGFormat), openTex = map2(THREE.UnsignedByteType, THREE.RedFormat);
const LOW = { on: uniform(0), land: texture(landTex), landAt: uniform(new THREE.Vector4()), open: texture(openTex), openAt: uniform(new THREE.Vector4()) };
const at = (t, m, q) => t.sample(vec2(q.x.mul(m.x).add(m.y), q.y.mul(m.z).add(m.w))).level(float(0)); // (a fixed level: these are read inside branches)
const noise = q => texture(streaks(), q).level(float(0));

// the low fog between the eye and a spot: how much of it (0 .. 1), how light its billows are there
const lowAt = Fn(([p, land]) => { // (land: what the land map says there)
  const out = vec2(0, 1).toVar(), h = p.y.sub(land.x).toVar();
  If(h.lessThan(TOP * 1.5).and(LOW.on.greaterThan(0)), () => {
    const eye = cameraPosition.sub(p), away = length(eye).toVar(), dir = eye.div(away).toVar(), up = max(abs(dir.y), 0.24);
    // from far off the small billows would be a crumpled pattern: only the broad ones are left, and the ground shows through more
    const fine = smoothstep(480, 1150, away).oneMinus().toVar();
    // looked up where the eye's way through the fog is half done: the billows lie over the ground, not on it
    const q = p.xz.add(dir.xz.mul(max(float(TOP).sub(h), 0).mul(0.5).div(up).min(16))).toVar(), a = q.sub(AIR.drift.mul(0.6)).toVar();
    // broad banks, and wisps that drift over each other and so keep changing
    const bank = noise(a.mul(1 / 900)).r.toVar(), broad = o => noise(a.add(o).mul(1 / 700).add(vec2(0.37, time.mul(0.0015)))).r.mul(0.6).add(noise(a.add(o).mul(1 / 290).sub(vec2(time.mul(0.003), 0))).r.mul(0.4)), w = a.add(noise(a.mul(1 / 340)).rg.sub(0.5).mul(30)).toVar();
    const puff = o => noise(w.add(o).mul(1 / 300).add(vec2(time.mul(0.004), 0))).g.mul(0.62).add(noise(w.add(o).mul(1 / 133).sub(vec2(time.mul(0.003), time.mul(0.006)))).g.mul(0.38));
    // (lit: what stands between the billow and the light; both are read only where near and far meet)
    const wisp = float(0).toVar(), lit = float(0).toVar();
    If(fine.greaterThan(0), () => { wisp.addAssign(puff(vec2(0)).mul(fine)); lit.addAssign(puff(vec2(SUN[0] * 13, SUN[1] * 13)).mul(fine)); });
    If(fine.lessThan(1), () => { wisp.addAssign(broad(vec2(0)).mul(fine.oneMinus())); lit.addAssign(broad(vec2(SUN[0] * 34, SUN[1] * 34)).mul(fine.oneMinus())); });
    const thick = smoothstep(0.21, 0.68, bank.mul(0.5).add(wisp.mul(0.5))).toVar();
    // where it has been pushed aside: ragged, and it only fades out toward the edge. No thicker rim there: that drew a pale line
    // round every unit (GEP: "make that outline invisible, it looks like the unit is being circled")
    const v = at(LOW.open, LOW.openAt, q.add(noise(w.mul(1 / 210)).rg.sub(0.5).mul(10))).r.toVar(), gap = smoothstep(0.04, 0.9, v.add(wisp.sub(0.5).mul(smoothstep(0, 0.5, v)).mul(0.6)));
    const top = thick.mul(0.9).add(0.5).mul(TOP), way = max(top.sub(h), 0).min(TOP * 1.6);
    const much = way.mul(way).div(top.mul(2)).div(up).mul(thick.mul(1.25).add(0.25)).mul(land.y).mul(gap.mul(0.94).oneMinus()).mul(gustAt(p).mul(0.4).oneMinus()).mul(fine.mul(0.42).add(0.58));
    out.x.assign(exp(much.mul(-DENSE)).oneMinus().mul(LOW.on).mul(MOST));
    out.y.assign(clamp(wisp.sub(lit).mul(1.7).add(thick.mul(0.24)).add(0.74), 0.55, 1.25));
  });
  return out;
});
// the scene's fog node (every material with fog on): the low fog, and the far sides' haze behind it
export const mistNode = () => {
  const p = positionWorld, both = Fn(() => {
    const land = at(LOW.land, LOW.landAt, p.xz).rg.toVar(), low = lowAt(p, land).toVar(), far = hazeAt(p, p.y.sub(land.x)).toVar(), k = low.x.oneMinus().mul(far.oneMinus()).oneMinus().toVar();
    // (out of the player's sight the low fog is dim, like the ground it lies on)
    const seen = mix(float(1), at(fogNode, U.fogXf, p.xz).r, U.fogOn), light = mix(float(1), low.y.mul(mix(float(0.42), float(1.06), seen)), low.x.div(max(k, 0.001)));
    return vec4(mistCol(p).mul(light), k);
  })();
  return fog(both.rgb, both.a);
};

// ---------------------------------------------------------------- the maps behind it
const sstep = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
function fill(tex, data, w, h) { tex.image = { data, width: w, height: h }; tex.dispose(); tex.needsUpdate = true; }

export function createLowFog(S) {
  // ---- the land: the fog's floor is the ground smoothed out, so hollows fill up and ridges stand out
  const LC = 12, PAST = 900;
  function build(world) {
    const M = 130, x0 = -PAST, y0 = -M - PAST, w = Math.round((S.W + 2 * PAST) / LC) + 1, h = Math.round((S.H + 2 * M + 2 * PAST) / LC) + 1, n = w * h;
    const G = new Float32Array(n), wet = new Uint8Array(n), sea = world.map && world.map.sea;
    const far = (x, y) => { const v = world.ground(x, y); return sea && v < world.water ? world.water : v; };
    const inside = (x, y) => x >= 0 && x <= S.W && y >= -M && y <= S.H + M;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const x = x0 + i * LC, y = y0 + j * LC, k = j * w + i;
      if (inside(x, y)) { const s = world.surface(x, y); G[k] = s != null ? s : world.hG ? world.hG(x, y) : world.hS(x, y); wet[k] = s != null ? 1 : 0; }
      else if (!(i % 4) && !(j % 4) || i === w - 1 || j === h - 1) { G[k] = far(x, y); if (sea && G[k] <= world.water + 0.01) wet[k] = 1; }
      else G[k] = NaN;
    }
    // (past the edge the hills are broad: every fourth point, the rest between them)
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = j * w + i; if (G[k] === G[k]) continue;
      const i0 = i - i % 4, j0 = j - j % 4, i1 = Math.min(w - 1, i0 + 4), j1 = Math.min(h - 1, j0 + 4), tx = (i - i0) / Math.max(1, i1 - i0), ty = (j - j0) / Math.max(1, j1 - j0), v = (a, b) => { const q = G[b * w + a]; return q === q ? q : far(x0 + a * LC, y0 + b * LC); };
      G[k] = (v(i0, j0) * (1 - tx) + v(i1, j0) * tx) * (1 - ty) + (v(i0, j1) * (1 - tx) + v(i1, j1) * tx) * ty; if (sea && G[k] <= world.water + 0.01) wet[k] = 1;
    }
    let A = G.slice(), B = new Float32Array(n);
    const blur = (r, dx, dy, W, H) => { for (let b = 0; b < H; b++) { let sum = 0; const g = i => A[(i < 0 ? 0 : i >= W ? W - 1 : i) * dx + b * dy]; for (let i = -r; i <= r; i++) sum += g(i); for (let i = 0; i < W; i++) { B[i * dx + b * dy] = sum / (2 * r + 1); sum += g(i + r + 1) - g(i - r); } } [A, B] = [B, A]; };
    for (let i = 0; i < 2; i++) { blur(2, 1, w, w, h); blur(2, w, 1, h, w); }
    const near = A.slice(); for (let i = 0; i < 2; i++) { blur(8, 1, w, w, h); blur(8, w, 1, h, w); } // (A: the land a hundred px round about)
    const D = new Uint16Array(n * 2), half = THREE.DataUtils.toHalfFloat, yard = S.FRONT_X || S.BUILD_X || S.BASE_W;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = j * w + i, g = G[k], x = x0 + i * LC, e = (a, b) => G[b * w + a], sx = e(Math.min(w - 1, i + 1), j) - e(Math.max(0, i - 1), j), sy = e(i, Math.min(h - 1, j + 1)) - e(i, Math.max(0, j - 1)), steep = Math.hypot(sx, sy) / (2 * LC), over = g - near[k];
      const floor = wet[k] ? g : Math.max(g - 5, Math.min(g + 7, near[k]));
      let much = 1 - 0.8 * sstep((steep - 0.3) / 0.7) - 0.3 * sstep(over / 10) - 0.6 * sstep((g - A[k] - 3) / 14); // (it slides off steep sides and thins out on tops)
      if (wet[k]) much *= 0.6; // (the water shows through)
      if (world.map && world.map.roll) much *= 1 - 0.72 * sstep((g - 5) / 22); // (on the rolling maps it pools in the low ground; the swells and hills stand out of it)
      const y = y0 + j * LC, d = Math.min(x, S.W - x); if (inside(x, y) && d < yard) much *= 0.54 + 0.46 * sstep((d - yard + 60) / 60); // (thinner over the yards: people build there)
      D[k * 2] = half(floor); D[k * 2 + 1] = half(Math.max(0.12, much));
    }
    fill(landTex, D, w, h);
    LOW.landAt.value.set(1 / (LC * w), (-x0 + S.W / 2 + LC / 2) / (LC * w), 1 / (LC * h), (-y0 + S.MID + LC / 2) / (LC * h));
    fresh(); LOW.on.value = 1;
  }

  // ---- where it is parted: 0 closed, 1 open; over 1: open for longer
  let C = 4, w = 0, h = 0, F = null, bytes = null, lo = null, hi = null, dirty = false; const M = 130, blasts = [];
  function fresh() {
    C = S.W * (S.H + 2 * M) > 3e6 ? 5 : 4; const nw = Math.round(S.W / C), nh = Math.round((S.H + 2 * M) / C);
    if (nw !== w || nh !== h) { w = nw; h = nh; F = new Float32Array(w * h); bytes = new Uint8Array(w * h); lo = new Int32Array(h); hi = new Int32Array(h); fill(openTex, bytes, w, h); }
    LOW.openAt.value.set(1 / (C * w), S.W / 2 / (C * w), 1 / (C * h), (S.MID + M) / (C * h));
    clear();
  }
  function clear() { blasts.length = 0; if (!F) return; F.fill(0); bytes.fill(0); lo.fill(w); hi.fill(-1); dirty = false; openTex.needsUpdate = true; }
  // push it aside round (x, z), radius r: up to `v` in the middle, less toward the rim; k: how much of the way there this time;
  // lobes: a blast's own ragged outline (how far it reaches in each of 32 directions)
  function part(x, z, r, v, k, lobes) {
    const cx = (x + S.W / 2) / C - 0.5, cy = (z + S.MID + M) / C - 0.5, q = r / C, j1 = Math.min(h - 2, Math.floor(cy + q));
    for (let j = Math.max(1, Math.ceil(cy - q)); j <= j1; j++) {
      const dy = j - cy, wide = Math.sqrt(Math.max(0, q * q - dy * dy)), i0 = Math.max(1, Math.ceil(cx - wide)), i1 = Math.min(w - 2, Math.floor(cx + wide)); if (i1 < i0) continue;
      if (i0 < lo[j]) lo[j] = i0; if (i1 > hi[j]) hi[j] = i1;
      for (let i = i0, n = j * w + i0; i <= i1; i++, n++) {
        const dx = i - cx; let d = (dx * dx + dy * dy) / (q * q);
        if (lobes) { const a = (Math.atan2(dy, dx) / 6.28319 + 1) * 32, b = Math.floor(a), l = lobes[b & 31] + (lobes[(b + 1) & 31] - lobes[b & 31]) * (a - b); d /= l * l; if (d >= 1) continue; }
        const e = 1 - d, t = v * e - F[n]; if (t > 0) F[n] += t * k;
      }
    }
  }
  return {
    build, clear, get field() { return { F, w, h, C }; },
    // a frame: it closes a little everywhere, the blasts go on opening
    begin(dt) {
      if (!F || !(dt > 0)) return; dt = Math.min(dt, 0.1);
      for (let j = 0; j < h; j++) {
        let a = lo[j], b = hi[j]; if (a > b) continue;
        const r = j * w; for (let n = r + a, e = r + b; n <= e; n++) { const v = F[n]; if (v > 0) F[n] = Math.max(0, v - (0.2 + 0.24 * Math.min(v, 1.2)) * dt); }
        while (a <= b && F[r + a] === 0) bytes[r + a++] = 0; while (b >= a && F[r + b] === 0) bytes[r + b--] = 0;
        if (a > b) { lo[j] = w; hi[j] = -1; } else { lo[j] = a; hi[j] = b; } dirty = true;
      }
      for (let i = blasts.length - 1; i >= 0; i--) { const b = blasts[i]; b.t += dt; const u = Math.min(1, b.t / b.rise); part(b.x, b.z, b.r * (0.35 + 0.65 * u * (2 - u)), b.v, 1, b.lobes); if (u >= 1) blasts.splice(i, 1); }
    },
    // someone on the ground at (x, z), r wide, at this speed: whoever stands still only thins it round them; act: 1 as they strike
    // or fire, 0 a third of a second later
    unit(x, z, r, speed, dt, act = 0) { if (F && dt > 0) part(x, z, 5 + r + 2 * act, 0.4 + 0.72 * Math.min(1, speed / 14 + 0.6 * act), Math.min(1, dt * 9)); },
    // a building's plot, r wide: half the fog, for as long as it stands (what stands round it would be lost in it)
    plot(x, z, r, dt) { if (F && dt > 0) part(x, z, r, 0.66, Math.min(1, dt * 9)); },
    // one shove, r wide: a muzzle's breath, a blow, a shot striking (v: 0.4 thins it for a moment .. 1 clears it)
    shove(x, z, r, v) { if (F) part(x, z, r, v, 0.85); },
    // along the way of a shot or a beam, from h0 to h1 over the ground: only where that runs through the fog
    furrow(x0, z0, x1, z1, r, v, h0 = 0, h1 = 0) {
      const top = TOP + 3; if (!F || (h0 > top && h1 > top)) return;
      const a = h0 > top ? (h0 - top) / (h0 - h1) : 0, b = h1 > top ? (top - h0) / (h1 - h0) : 1, n = Math.min(80, Math.ceil(Math.hypot(x1 - x0, z1 - z0) * (b - a) / (r * 0.6)));
      for (let i = 0; i <= n; i++) { const t = a + (b - a) * (n ? i / n : 1); part(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, r, v, 0.85); }
    },
    // an explosion, its fire s wide
    blast(x, z, s) { if (F) { const r = Math.min(230, 6 + s * 0.78), p = [3, 5, 8, 13].map(n => [n, Math.random() * 6.283]), lobes = Array.from({ length: 32 }, (_, i) => 0.84 + p.reduce((v, [n, o]) => v + Math.sin(i / 32 * 6.28319 * n + o) * (0.13 - n * 0.006), 0)); blasts.push({ x, z, r, lobes, t: 0, rise: 0.16 + r * 0.0023, v: 1.3 + Math.min(0.7, r / 110) }); if (blasts.length > 60) blasts.shift(); } },
    end() {
      if (!dirty) return; dirty = false;
      for (let j = 0; j < h; j++) for (let n = j * w + lo[j], e = j * w + hi[j]; n <= e; n++) { const v = F[n]; bytes[n] = v >= 1 ? 255 : v * 255; }
      openTex.needsUpdate = true;
    }
  };
}
