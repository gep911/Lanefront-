// Lanefront "next" renderer: the low fog of the battle (GEP 2026-12-23: "denser, a lot closer to the ground, units who go through
// it momentarily part the fog, the fog closes up behind units, explosions momentarily also split the fog where they explode"; then
// "combat also displaces fog", its density "down like 10%", and "the place where the fog is displaced thinner than what it is now":
// the gaps a third narrower), and the air over it.
// Since 2026-12-26 ("as realistic as possible") it lies in banks, as fog does: in hollows, over water, in the woods and past the
// field's edge, about as deep as a soldier is high, with open ground between them and long, thin edges; hardly any inside the
// bases. The sun lights it, clouds, houses and trees throw their shadows on it, and it lies thickest in the early morning, in the
// evening and in a storm. It is no thing of its own: once the solid things are drawn, one half-size pass (airPass, for finish.js)
// works out for every pixel how much fog lies between the eye and the spot, so nothing is sorted and it costs no draw call.
//   land   a coarse map of the ground's height under the fog and of where fog gathers, made once a map
//   open   a finer one of where the fog is parted: units, blasts and the fighting push it aside here on the processor, it closes
//          by itself
// The far sides' haze (air.js) lies behind it, and over it a thin mist as high as a house, in which the sun's shafts show. It shows
// only what the player sees: hidden enemies leave no trail.
import * as THREE from 'three/webgpu';
import { Fn, If, abs, clamp, dot, exp, float, ivec2, length, max, min, mix, normalize, pow, renderGroup, screenCoordinate, smoothstep, texture, time, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { AIR, WIND, gustAt, hazeAt, streaks } from './air.js';
import { frontAt, skyLeft } from './front.js';
import { V, load, rayAt } from './frame.js';
import { SUN, cloudTex, skyNode } from './sky.js';
import { U, fogNode } from './rig.js';

const TOP = 12;        // how high the fog stands over level ground, about (px: a soldier is 13 tall)
const DENSE = 0.26;    // how fast it hides what is behind it (per px of the way through)
const MOST = 0.8;      // what it hides at its thickest
export const TALL = 80; // how high the thin mist over it stands

const map2 = (type, format) => { const n = format === THREE.RedFormat ? 1 : 4, t = new THREE.DataTexture(type === THREE.HalfFloatType ? new Uint16Array(4 * n) : new Uint8Array(4 * n), 2, 2, format, type); t.magFilter = t.minFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; return t; };
const landTex = map2(THREE.HalfFloatType, THREE.RGBAFormat), openTex = map2(THREE.UnsignedByteType, THREE.RedFormat);
const all = v => uniform(v).setGroup(renderGroup);
export const LOW = {
  on: all(0), land: texture(landTex), landAt: all(new THREE.Vector4()), open: texture(openTex), openAt: all(new THREE.Vector4()),
  cover: all(0.34), // the share of open country the banks lie on (stage.js sets it by the hour and the weather)
  thin: all(1),     // how thick the thin mist is, beside a fair noon's
  dry: all(0.94),   // how much of it goes where armies fight (front.js)
  white: all(0.3)   // how much of the light falling on it the fog throws back
};
const at = (t, m, q) => t.sample(vec2(q.x.mul(m.x).add(m.y), q.y.mul(m.z).add(m.w))).level(float(0)); // (a fixed level: these are read inside branches)
const noise = q => texture(streaks(), q).level(float(0)), banks = q => texture(cloudTex(), q).level(float(0));

// the low fog between the eye and a spot: how much of it (0 .. 1), how light its billows are there. land: what the land map says
// there; E: the way to the eye; away: how far that is
function lowAt(p, land, E, away) {
  const out = vec2(0, 1).toVar(), h = p.y.sub(land.x).toVar();
  If(h.lessThan(TOP * 1.5).and(LOW.on.greaterThan(0)), () => {
    const up = max(abs(E.y), 0.24);
    // from far off the small billows would be a crumpled pattern: only the broad ones are left
    const fine = smoothstep(480, 1150, away).oneMinus().toVar();
    // looked up where the eye's way through the fog is half done: the billows lie over the ground, not on it
    const q = p.xz.add(E.xz.mul(max(float(TOP).sub(h), 0).mul(0.5).div(up).min(16))).toVar(), a = q.sub(AIR.drift.mul(0.6)).toVar();
    // the banks, drawn out along the wind: where the land gathers fog they lie sooner
    const bank = banks(vec2(a.x.mul(WIND[0]).add(a.y.mul(WIND[1])).mul(1 / 1900), a.y.mul(WIND[0]).sub(a.x.mul(WIND[1])).mul(1 / 1050)).add(0.31)).r.sub(LOW.cover.oneMinus()).add(land.z.mul(0.46)), much = smoothstep(-0.05, 0.3, bank).toVar();
    If(much.greaterThan(0.003), () => {
      // wisps that drift over each other and so keep changing; toward the light they are brighter, away from it darker
      const w = a.add(noise(a.mul(1 / 340)).rg.sub(0.5).mul(30)).toVar(), toSun = SUN.dir.xz.div(max(length(SUN.dir.xz), 0.05)).toVar();
      const broad = o => noise(a.add(o).mul(1 / 700).add(vec2(0.37, time.mul(0.0015)))).r.mul(0.6).add(noise(a.add(o).mul(1 / 290).sub(vec2(time.mul(0.003), 0))).r.mul(0.4));
      const puff = o => noise(w.add(o).mul(1 / 300).add(vec2(time.mul(0.004), 0))).g.mul(0.62).add(noise(w.add(o).mul(1 / 133).sub(vec2(time.mul(0.003), time.mul(0.006)))).g.mul(0.38));
      const wisp = float(0).toVar(), lit = float(0).toVar(); // (lit: what stands between the billow and the light; both are read only where near and far meet)
      If(fine.greaterThan(0), () => { wisp.addAssign(puff(vec2(0)).mul(fine)); lit.addAssign(puff(toSun.mul(14)).mul(fine)); });
      If(fine.lessThan(1), () => { wisp.addAssign(broad(vec2(0)).mul(fine.oneMinus())); lit.addAssign(broad(toSun.mul(36)).mul(fine.oneMinus())); });
      const thick = much.mul(smoothstep(0.16, 0.66, wisp.add(much.mul(0.22)))).toVar(); // (torn into wisps at the edges of a bank, whole in its middle)
      // where it has been pushed aside: ragged, and it only fades out toward the edge. No thicker rim there: that drew a pale line
      // round every unit (GEP: "make that outline invisible, it looks like the unit is being circled")
      const v = at(LOW.open, LOW.openAt, q.add(noise(w.mul(1 / 210)).rg.sub(0.5).mul(10))).r.toVar(), gap = smoothstep(0.04, 0.9, v.add(wisp.sub(0.5).mul(smoothstep(0, 0.5, v)).mul(0.6)));
      const top = thick.mul(0.85).add(0.35).mul(TOP), way = max(top.sub(h), 0).min(TOP * 1.6);
      const deep = way.mul(way).div(top.mul(2)).div(up).mul(thick).mul(land.y).mul(gap.mul(0.95).oneMinus()).mul(gustAt(p).mul(0.4).oneMinus());
      out.x.assign(exp(deep.mul(-DENSE * 1.35)).oneMinus().mul(LOW.on).mul(MOST));
      out.y.assign(clamp(wisp.sub(lit).mul(1.9).add(0.92), 0.5, 1.4));
    });
  });
  return out;
}
// how much more light the mist sends on the way it was going already (1: the same everywhere); g: how much
const onward = (c, g) => float(1 - g * g).div(pow(max(float(1 + g * g).sub(c.mul(2 * g)), 0.02), 1.5));
export const skyToward = d => skyNode.sample(d.xz.div(max(d.y, 0).add(1)).mul(0.5).add(0.5)).level(float(0)).rgb;

// everything between the eye and each pixel: rgb the light it adds, a how much of what is behind still comes through
export const airPass = fine => Fn(() => {
  const p = ivec2(screenCoordinate.xy).toVar(), z = load('far2', p).r, ray = rayAt(vec2(p).mul(2).add(0.5).mul(V.size.zw)).toVar(), P = V.eye.add(ray.mul(min(z, 5200))).toVar(), E = normalize(ray).negate().toVar();
  const veil = load('veil', p).toVar(), land = at(LOW.land, LOW.landAt, P.xz).toVar();
  If(land.w.greaterThan(0.5).and(P.y.lessThan(land.x.sub(0.15))), () => { P.addAssign(E.mul(land.x.sub(P.y).div(max(E.y, 0.1)))); }); // (under water: the fog lies on the sheet, not on the bed)
  const away = length(V.eye.sub(P)).toVar(), h = P.y.sub(land.x), hot = frontAt(P.xz).toVar(), air = SUN.air.mul(skyLeft(hot)).toVar(), low = lowAt(P, land, E, away).mul(vec2(smoothstep(0.02, 0.42, hot).mul(LOW.dry).oneMinus(), 1)).toVar(), far = hazeAt(P, h).mul(AIR.far).toVar(), c = dot(SUN.dir, E).negate().toVar();
  // (out of the player's sight the low fog is dim, like the ground it lies on)
  const seen = mix(float(1), at(fogNode, U.fogXf, P.xz).r, U.fogOn), sun = SUN.col.mul(SUN.flash), rgb = vec3(0).toVar(), a = float(1).toVar(), over = (col, k) => { rgb.assign(mix(rgb, col, k)); a.mulAssign(k.oneMinus()); };
  const strike = P.xz.sub(AIR.bolt.xy).div(AIR.bolt.w), bolt = vec3(0.62, 0.74, 1).mul(AIR.bolt.z).mul(exp(dot(strike, strike).negate()).mul(0.75).add(0.07)); // (lightning lights it up round where it strikes)
  over(sun.mul(veil.r).mul(seen.mul(0.88).add(0.12)).mul(low.y).mul(mix(float(0.8), onward(c, 0.45), 0.35)).add(air.mul(1.7)).add(bolt).mul(LOW.white).mul(mix(U.dark, float(1), seen)), low.x);
  const rim = skyToward(normalize(vec3(E.x.negate(), 0.12, E.z.negate())));
  over(mix(rim, SUN.air, 0.45).mul(0.82).add(sun.mul(veil.b).mul(onward(c, 0.5)).mul(0.1)).add(bolt.mul(0.5)), far);
  // the thin mist: the way through it is as long as the eye looks along the ground
  if (fine) { const way = max(float(TALL).sub(max(h, 0)), 0).div(max(E.y, 0.3)), k = exp(way.mul(LOW.thin).mul(-0.00115)).oneMinus(); over(sun.mul(veil.b).mul(onward(c, 0.4)).mul(0.62).add(air.mul(0.75)).add(bolt.mul(0.4)), k); }
  return vec4(rgb, a);
})();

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
    const near = A.slice(); for (let i = 0; i < 4; i++) { blur(5, 1, w, w, h); blur(5, w, 1, h, w); } // (A: the land a hundred px round about)
    const D = new Uint16Array(n * 4), half = THREE.DataUtils.toHalfFloat, yard = S.FRONT_X || S.BUILD_X || S.BASE_W;
    // the woods on the field hold fog (those past its edge: world.woodsAt)
    const wood = new Float32Array(n); for (const wd of (world.map && world.map.woods) || []) for (const c of wd.blob || []) { const r = c.r + 14, i0 = Math.max(0, Math.floor((c.x - r - x0) / LC)), i1 = Math.min(w - 1, Math.ceil((c.x + r - x0) / LC)), j0 = Math.max(0, Math.floor((c.y - r - y0) / LC)), j1 = Math.min(h - 1, Math.ceil((c.y + r - y0) / LC)); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const d = Math.hypot(x0 + i * LC - c.x, y0 + j * LC - c.y) / r; if (d < 1) wood[j * w + i] = Math.max(wood[j * w + i], sstep((1 - d) * 2)); } }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = j * w + i, g = G[k], x = x0 + i * LC, e = (a, b) => G[b * w + a], sx = e(Math.min(w - 1, i + 1), j) - e(Math.max(0, i - 1), j), sy = e(i, Math.min(h - 1, j + 1)) - e(i, Math.max(0, j - 1)), steep = Math.hypot(sx, sy) / (2 * LC), over = g - near[k];
      const floor = wet[k] ? g : Math.max(g - 5, Math.min(g + 7, near[k]));
      let much = 1 - 0.8 * sstep((steep - 0.3) / 0.7) - 0.3 * sstep(over / 10) - 0.6 * sstep((g - A[k] - 3) / 14); // (it slides off steep sides and thins out on tops)
      if (wet[k]) much *= 0.6; // (the water shows through)
      const y = y0 + j * LC, d = Math.min(x, S.W - x), past = Math.max(Math.max(-x, x - S.W), Math.max(-M - y, y - S.H - M)), home = (1 - sstep((d - yard) / 150)) * (1 - sstep(past / 170)); much *= 1 - 0.55 * home; // (hardly any in the yards: people build there)
      // where it gathers: hollows, water, woods and the land past the field's edge; not on swells and hills, not in the yards
      const trees = inside(x, y) ? wood[k] : world.woodsAt ? world.woodsAt(x, y) : 0;
      let gather = Math.max(-0.7, Math.min(0.75, (near[k] - g) / 9)) - 0.12 * wet[k] + 0.45 * trees + 0.35 * sstep(past / 420) - 0.95 * home - 0.16;
      if (world.map && world.map.roll) gather -= 0.5 * sstep((g - 6) / 20);
      D[k * 4] = half(floor); D[k * 4 + 1] = half(Math.max(0.1, much)); D[k * 4 + 2] = half(Math.max(-1.2, Math.min(1.2, gather))); D[k * 4 + 3] = half(wet[k] ? 1 : 0);
    }
    fill(landTex, D, w, h);
    LOW.landAt.value.set(1 / (LC * w), (-x0 + S.W / 2 + LC / 2) / (LC * w), 1 / (LC * h), (-y0 + S.MID + LC / 2) / (LC * h));
    fresh(); LOW.on.value = 1;
  }

  // ---- where it is parted: 0 closed, 1 open; over 1: open for longer
  // Gone through some thirty times a second, not with every picture: a soldier walks a hand's breadth in that time, and the gaps have soft
  // edges. now: how much time this picture works off; 0: the map rests, only a shove or a shot is entered in it
  let C = 4, w = 0, h = 0, F = null, bytes = null, lo = null, hi = null, dirty = false, owe = 0, now = 0; const M = 130, PACE = 1 / 31, blasts = [], time = dt => dt > 0 ? Math.max(now, dt >= PACE ? dt : 0) : 0;
  function fresh() {
    C = S.W * (S.H + 2 * M) > 3e6 ? 5 : 4; const nw = Math.round(S.W / C), nh = Math.round((S.H + 2 * M) / C);
    if (nw !== w || nh !== h) { w = nw; h = nh; F = new Float32Array(w * h); bytes = new Uint8Array(w * h); lo = new Int32Array(h); hi = new Int32Array(h); fill(openTex, bytes, w, h); }
    LOW.openAt.value.set(1 / (C * w), S.W / 2 / (C * w), 1 / (C * h), (S.MID + M) / (C * h));
    clear();
  }
  function clear() { blasts.length = 0; owe = now = 0; if (!F) return; F.fill(0); bytes.fill(0); lo.fill(w); hi.fill(-1); dirty = false; openTex.needsUpdate = true; }
  // push it aside round (x, z), radius r: up to `v` in the middle, less toward the rim; k: how much of the way there this time;
  // edge: a blast's own ragged outline (ragged())
  function part(x, z, r, v, k, edge) {
    const f = F, cx = (x + S.W / 2) / C - 0.5, cy = (z + S.MID + M) / C - 0.5, q = r / C, q2 = q * q, dv = v / q2, j1 = Math.min(h - 2, Math.floor(cy + q));
    for (let j = Math.max(1, Math.ceil(cy - q)); j <= j1; j++) {
      const dy = j - cy, dy2 = dy * dy, wide = Math.sqrt(Math.max(0, q2 - dy2)), i0 = Math.max(1, Math.ceil(cx - wide)), i1 = Math.min(w - 2, Math.floor(cx + wide)); if (i1 < i0) continue;
      if (i0 < lo[j]) lo[j] = i0; if (i1 > hi[j]) hi[j] = i1;
      let n = j * w + i0, dx = i0 - cx; const end = n + i1 - i0;
      if (!edge) { const top = v - dy2 * dv; for (; n <= end; n++, dx++) { const was = f[n], t = top - dx * dx * dv - was; if (t > 0) f[n] = was + t * k; } continue; } // (six hundred units do this thirty times a second: the plain way round first)
      for (; n <= end; n++, dx++) {
        const s = Math.abs(dx) + Math.abs(dy), p = s > 0 ? dy / s : 0, a = (dx < 0 ? 2 - p : p < 0 ? 4 + p : p) * 32, b = a | 0, d = (dx * dx + dy2) / q2 * (edge[b] + (edge[b + 1] - edge[b]) * (a - b)); if (d >= 1) continue;
        const t = v * (1 - d) - f[n]; if (t > 0) f[n] += t * k;
      }
    }
  }
  // how far a blast reaches (lobes: in each of 32 directions), as part() looks it up: 1 / reach^2, by a stand-in for the angle that costs
  // a division, 0 .. 4 once round (dy / (|dx| + |dy|) in the first quarter): a big blast asks for it ten thousand times
  const ragged = lobes => Float32Array.from({ length: 129 }, (_, i) => { const q = Math.min(3, i >> 5), f = i / 32 - q, a = (q * Math.PI / 2 + Math.atan2(f, 1 - f)) / 6.28319 * 32, b = Math.floor(a), l = lobes[b & 31] + (lobes[(b + 1) & 31] - lobes[b & 31]) * (a - b); return 1 / (l * l); });
  return {
    build, clear, get field() { return { F, w, h, C }; },
    // a frame: it closes a little everywhere, the blasts go on opening
    begin(dt) {
      now = 0; if (!F || !(dt > 0)) return; owe += dt; if (owe < PACE) return; now = dt = Math.min(owe, 0.1); owe = 0; const f = F, less = 0.2 * dt, more = 0.24 * dt;
      for (let j = 0; j < h; j++) {
        let a = lo[j], b = hi[j]; if (a > b) continue;
        const r = j * w; for (let n = r + a, e = r + b; n <= e; n++) { const v = f[n]; if (v > 0) { const u = v - less - more * (v < 1.2 ? v : 1.2); f[n] = u > 0 ? u : 0; } }
        while (a <= b && f[r + a] === 0) bytes[r + a++] = 0; while (b >= a && f[r + b] === 0) bytes[r + b--] = 0;
        if (a > b) { lo[j] = w; hi[j] = -1; } else { lo[j] = a; hi[j] = b; } dirty = true;
      }
      for (let i = blasts.length - 1; i >= 0; i--) { const b = blasts[i]; b.t += dt; const u = Math.min(1, b.t / b.rise); part(b.x, b.z, b.r * (0.35 + 0.65 * u * (2 - u)), b.v, 1, b.edge); if (u >= 1) blasts.splice(i, 1); }
    },
    // someone on the ground at (x, z), r wide, at this speed: whoever stands still only thins it round them; act: 1 as they strike
    // or fire, 0 a third of a second later
    unit(x, z, r, speed, dt, act = 0) { const t = time(dt); if (F && t > 0) part(x, z, 5 + r + 2 * act, 0.4 + 0.72 * Math.min(1, speed / 14 + 0.6 * act), Math.min(1, t * 9)); },
    // a building's plot, r wide: half the fog, for as long as it stands (what stands round it would be lost in it)
    // v: more than half where it has come down and its pieces lie low
    plot(x, z, r, dt, v = 0.66) { const t = time(dt); if (F && t > 0) part(x, z, r, v, Math.min(1, t * 9)); },
    // one shove, r wide: a muzzle's breath, a blow, a shot striking (v: 0.4 thins it for a moment .. 1 clears it)
    shove(x, z, r, v) { if (F) part(x, z, r, v, 0.85); },
    // along the way of a shot or a beam, from h0 to h1 over the ground: only where that runs through the fog
    furrow(x0, z0, x1, z1, r, v, h0 = 0, h1 = 0) {
      const top = TOP + 3; if (!F || (h0 > top && h1 > top)) return;
      const a = h0 > top ? (h0 - top) / (h0 - h1) : 0, b = h1 > top ? (top - h0) / (h1 - h0) : 1, n = Math.min(80, Math.ceil(Math.hypot(x1 - x0, z1 - z0) * (b - a) / (r * 0.6)));
      for (let i = 0; i <= n; i++) { const t = a + (b - a) * (n ? i / n : 1); part(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, r, v, 0.85); }
    },
    // an explosion, its fire s wide
    blast(x, z, s) { if (F) { const r = Math.min(230, 6 + s * 0.78), p = [3, 5, 8, 13].map(n => [n, Math.random() * 6.283]), lobes = Array.from({ length: 32 }, (_, i) => 0.84 + p.reduce((v, [n, o]) => v + Math.sin(i / 32 * 6.28319 * n + o) * (0.13 - n * 0.006), 0)); blasts.push({ x, z, r, edge: ragged(lobes), t: 0, rise: 0.16 + r * 0.0023, v: 1.3 + Math.min(0.7, r / 110) }); if (blasts.length > 60) blasts.shift(); } },
    end() {
      if (!dirty) return; dirty = false; const f = F, to = bytes;
      for (let j = 0; j < h; j++) for (let n = j * w + lo[j], e = j * w + hi[j]; n <= e; n++) { const v = f[n]; to[n] = v >= 1 ? 255 : v * 255; }
      openTex.needsUpdate = true;
    }
  };
}
