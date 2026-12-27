// Lanefront "next" renderer: what weather, use and fire do to a building, laid over its own paint by rig.js rigMaterial (o.wear). One for
// every race and Age, so a model comes with clean paint and still stands in the world: its stone and iron are a little warmer here and
// colder there, rain has run down from under its ledges, here and there a piece is chipped off, its feet are damp and dirty. Edges are
// worn light and inner corners hold dirt (from how the surface bends), so buttresses and niches read; very dark stone is lifted a step
// or two for the same reason. Roofs have no stone's grain: rain streaks and moss run down their slope. As it burns, soot creeps over it in
// patches (not one even grey), embers glow in the cracks, and its roof loses tiles down to the rafters.
// What walls and roofs are made of comes from photographs of real ones (masonry below), each stuff at its own size and where the paint says it is.
// The pattern lies on the model's own shape (flat coordinates by the way a face looks), so grain is as fine on a hut as on a keep, never
// swims when a building springs or turns its gun, and two of a kind are not stained alike. Three reads of one small page made here.
import * as THREE from 'three/webgpu';
import { abs, cameraViewMatrix, clamp, cos, dFdx, dFdy, dot, exp, float, fract, int, max, min, mix, normalGeometry, normalize, positionGeometry, pow, select, sin, smoothstep, texture, time, uniform, uv, varying, vec2, vec3, vec4 } from 'three/tsl';

// R grain and pits, G blotches, B 0.5: nothing, darker: cracks (only here and there), lighter: chips; A runs: each starts sharp under a ledge
// and thins out downwards (v is up). It tiles; the noises lie askew to it and to each other, so no weave shows
let page = null;
export function detail() {
  if (page) return page;
  const n = 256, d = new Uint8Array(n * n * 4); let s = 9176; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const layer = (c, a = 1, b = 0) => { // (a, b whole numbers: turned and made finer, it still tiles)
    const g = Float32Array.from({ length: c * c }, R), w = v => ((v % c) + c) % c;
    return (u, v) => { const x = (a * u + b * v) * c, y = (a * v - b * u) * c, i = Math.floor(x), j = Math.floor(y), p = w(j) * c, q = w(j + 1) * c, i0 = w(i), i1 = w(i + 1); let f = x - i, h = y - j; f = f * f * (3 - 2 * f); h = h * h * (3 - 2 * h); return (g[p + i0] * (1 - f) + g[p + i1] * f) * (1 - h) + (g[q + i0] * (1 - f) + g[q + i1] * f) * h; };
  };
  const b2 = layer(2, 2, 1), b4 = layer(3, 2, -1), b8 = layer(5, 1, 2), b16 = layer(7, 2, 1), b30 = layer(13, 2, -1), b60 = layer(17, 3, 2), b90 = layer(29, 3, -1), b120 = layer(41, 2, 2);
  const c = 7, px = Float32Array.from({ length: c * c }, R), py = Float32Array.from({ length: c * c }, R), wide = (v, k) => Math.max(0, Math.min(255, ((v - 0.5) * k + 0.5) * 255));
  const run = new Float32Array(n * n), chip = new Float32Array(n * n), wrap = v => v - Math.floor(v), near = v => v - Math.round(v);
  const ledge = [0.12, 0.37, 0.58, 0.86];
  for (let q = 0; q < 34; q++) { // the runs
    const x = R(), y = q < 25 ? ledge[q % 4] + (R() - 0.5) * 0.014 : R(), l = 0.09 + R() * R() * 0.38, w = q % 9 === 0 ? 0.035 + R() * 0.03 : 0.006 + R() * 0.012, k = q % 9 === 0 ? 0.5 : 0.55 + R() * 0.45, ph = R() * 6;
    for (let j = 0; j < n; j++) { const t = wrap(y - j / n) / l; if (t > 1) continue; const wt = w * (1 - 0.45 * t), cx = x + Math.sin(ph + t * 5) * 0.0035, m = k * Math.pow(1 - t, 1.25) * Math.min(1, t * l * (q % 9 === 0 ? 11 : 90)); for (let i = Math.floor((cx - wt) * n) - 1; i <= (cx + wt) * n + 1; i++) { const e = 1 - Math.abs(i / n - cx) / wt; if (e <= 0) continue; const o = j * n + ((i % n) + n) % n, v = m * Math.min(1, e * 1.8); if (v > run[o]) run[o] = v; } }
  }
  for (let q = 0; q < 24; q++) { // the chips: small shards with three to five straight sides, a dark line along their upper edge
    const x = R(), y = R(), r = 0.012 + R() * R() * 0.036, m = 3 + (R() * 3 | 0), t0 = R() * 6.283, P = Array.from({ length: m }, (_, i) => { const t = t0 + (i + R() * 0.5) / m * 6.283; return [Math.cos(t), Math.sin(t), r * (0.5 + R() * 0.5)]; });
    for (let j = Math.floor((y - r * 2) * n); j <= (y + r * 2) * n; j++) for (let i = Math.floor((x - r * 2) * n); i <= (x + r * 2) * n; i++) {
      const u = near(i / n - x), v = near(j / n - y); let e = 9, o = 0; for (const [a, b, h] of P) { const f = h - u * a - v * b; if (f < e) { e = f; o = b; } } const k = (((j % n) + n) % n) * n + ((i % n) + n) % n;
      if (Math.hypot(u, v) > r * 1.6) continue; if (e > 0) chip[k] = Math.min(1, e * n * 0.7); else if (e > -0.008 && o > 0.2 && !chip[k]) chip[k] = -0.7;
    }
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = i / n, v = j / n, o = j * n + i, k = o * 4, w = b16(u, v), x = u * c + (w - 0.5) * 0.7, y = v * c + (b8(u, v) - 0.5) * 0.7, xi = Math.floor(x), yi = Math.floor(y); let f1 = 9, f2 = 9; // (cells: a crack runs where two are equally near)
    for (let q = -1; q < 2; q++) for (let p = -1; p < 2; p++) { const cx = ((xi + p) % c + c) % c, cy = ((yi + q) % c + c) % c, m = cy * c + cx, r = Math.hypot(xi + p + px[m] - x, yi + q + py[m] - y); if (r < f1) { f2 = f1; f1 = r; } else if (r < f2) f2 = r; }
    d[k] = wide(b30(u, v) * 0.25 + b60(u, v) * 0.3 + b90(u, v) * 0.25 + b120(u, v) * 0.2, 1.9);
    d[k + 1] = wide(b2(u, v) * 0.2 + b4(u, v) * 0.26 + b8(u, v) * 0.24 + w * 0.18 + b30(u, v) * 0.12, 2.1);
    const crack = (1 - Math.min(1, (f2 - f1) / 0.07)) * (b4(u + 0.31, v) > 0.55 ? 1 : 0.12); d[k + 2] = 127.5 * (chip[o] > 0 ? 1 + chip[o] : Math.min(1 - crack, 1 + chip[o]));
    d[k + 3] = 255 * run[o];
  }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return (page = t);
}

// ---------------------------------------------------------------- the scans (assets/next/masonry.json, tools/bake-masonry.py): photographs of real walls and roofs, brushed over: rough blocks, large
// ashlar, old brick, nailed planks, wooden shingles, mossy tiles, broken plaster, rusted plate, thatch. One picture of nine layers: R how light, G and B the slope to the right and up, A how warm. Until it is in, and
// where it cannot be had, it is an even grey that changes nothing
const LAYERS = 9, LAID = uniform(0); let walls = null; // (LAID: 1 once they are in; until then the models keep their paint)
const layered = (d, n) => { const t = new THREE.DataArrayTexture(d, n, n, LAYERS); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t; };
const rest = () => new Promise(go => setTimeout(go)); // (a little at a time, so that no picture waits for it)
async function readWalls() {
  const doc = await (await fetch(new URL('../assets/next/masonry.json', import.meta.url))).json(), n = doc.size, o = new Uint8Array(n * n * 4 * LAYERS), k = Object.assign(document.createElement('canvas'), { width: n, height: n }), x = k.getContext('2d', { willReadFrequently: true });
  for (let l = 0; l < LAYERS; l++) for (const [key, to] of [['light', [0]], ['bend', [1, 2]], ['warm', [3]]]) {
    const b = atob(doc.layers[l][key]), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); await rest();
    const im = await createImageBitmap(new Blob([u], { type: 'image/webp' }), { colorSpaceConversion: 'none' }); x.drawImage(im, 0, 0, n, n); if (im.close) im.close(); await rest();
    const d = x.getImageData(0, 0, n, n).data, at = l * n * n * 4; for (let i = 0; i < d.length; i += 4) for (let c = 0; c < to.length; c++) o[at + i + to[c]] = d[i + c]; await rest();
  }
  const old = walls.value; walls.value = layered(o, n); LAID.value = 1; old.dispose();
}
export const masonry = () => { if (!walls) { walls = texture(layered(new Uint8Array(4 * 4 * 4 * LAYERS).fill(128), 4)); readWalls().catch(e => console.warn('next view: the buildings keep their plain paint', e)); } return walls; };

const ss = smoothstep, lum = c => dot(c, vec3(0.2126, 0.7152, 0.0722));
// c: the paint (the owner's colour in it), team: where that colour is, ch: how burnt, iA: the copy's place, map: the page its paint comes from; o (rigMaterial's wear): wall: which scan its grey walls are of, light: which its pale ones, grey: how much colour still counts as grey
// (LAYERS), size: how much larger, laid: how much of it shows, moss: how much grows on its roofs, lift: how far its dark stone is lifted, gain: how light all of it is
// -> { c, burnt: the same after the fire, ember: what glows, rough: how much duller or smoother it is there, bend: the slope of its stones (in the view), even: how far the model's own relief gives way to it }
// roof: which roof this copy has (yard-town.js roofOf): 0 its owner's colour as painted, 1 to 5 other stuffs with a band of its owner's colour painted across them, 6 the colour faded, 7 the colour deep, 8 the HQ's: its owner's colour, and all of it stands in more light than what is round it
const ROOF = [[0.185, 0.2, 0.225], [0.245, 0.165, 0.11], [0.335, 0.135, 0.08], [0.36, 0.285, 0.155], [0.135, 0.235, 0.195]]; // (light enough that a row of houses seen from above does not run together into one dark block)
function roofed(c, team, up, n, across) {
  const l = lum(c), hue = select(n.lessThan(1.5), vec3(...ROOF[0]), select(n.lessThan(2.5), vec3(...ROOF[1]), select(n.lessThan(3.5), vec3(...ROOF[2]), select(n.lessThan(4.5), vec3(...ROOF[3]), vec3(...ROOF[4])))));
  const band = smoothstep(2.3, 2, across), line = smoothstep(2.9, 2.7, across).sub(band), stuff = mix(mix(hue.mul(l.div(0.2)), vec3(0.42, 0.4, 0.35).mul(l.div(0.2)), line.mul(0.75)), c, band.mul(0.92));
  const level = smoothstep(0.93, 0.985, up).mul(smoothstep(0.35, 0.65, team)).mul(smoothstep(0.4, 0.6, n)).mul(smoothstep(7.6, 7.4, n)); // (a flat roof keeps its owner's colour, dull and trodden)
  return mix(mix(c, mix(c, vec3(l), 0.4).mul(0.74), level), select(n.lessThan(5.5), stuff, select(n.lessThan(6.5), mix(c, vec3(l), 0.5), select(n.lessThan(7.5), c.mul(0.66), c.mul(0.86)))), smoothstep(0.35, 0.65, team).mul(smoothstep(0.2, 0.42, up)).mul(smoothstep(0.93, 0.985, up).oneMinus()).mul(smoothstep(0.4, 0.6, n)));
}
// how many px of the building a tile of each scan covers: a man is 13 px high. Stones and tiles are somewhat larger than life, or from where a base is watched they are a grey haze
const SIZE = [38, 27, 27, 21, 40, 26, 40, 32, 15];
export function wear({ c, team, ch, iA, roof: kind, map, o = {} }) {
  const P = positionGeometry, N = normalize(varying(normalGeometry, 'vWear')).toVar(), a = abs(N), up = a.y.greaterThan(0.93), side = a.x.greaterThan(a.z.mul(1.02)), bare = team.oneMinus();
  const flat = v => select(up, v.xz, select(side, v.zy, v.xy)), q = flat(P), dx = dFdx(P).toVar(), dy = dFdy(P).toVar(), qx = flat(dx), qy = flat(dy), own = vec2(iA.x.mul(0.0137), iA.z.mul(0.0091));
  const T = texture(detail()), at = (u, v, e) => { const k = vec2(1 / u, 1 / v); return T.sample(q.mul(k).add(own).add(e)).grad(qx.mul(k), qy.mul(k)).toVar(); };
  const fine = at(23, 23, 0), broad = at(88, 88, 0.37), runs = at(52, 74, 0.61), grain = fine.r, blot = broad.g, wall = ss(0.35, 0.75, a.y).oneMinus(), roof = ss(0.2, 0.42, N.y).mul(ss(0.9, 0.97, N.y).oneMinus()).toVar();
  // what the spot is made of, by its paint and the way it looks: grey is stone (dark grey iron), red brick or tile, brown wood, yellow on a slope thatch; gold, leaves and cloth stay as they are painted
  const mx = max(c.r, max(c.g, c.b)), sat = mx.sub(min(c.r, min(c.g, c.b))).div(max(mx, 0.02)).toVar(), L0 = lum(c).toVar(), rg = c.r.div(max(c.g, 0.008)).toVar(), sloping = roof.greaterThan(0.5), cover = smoothstep(0.35, 0.65, team).mul(roof).toVar();
  const GREY = o.grey || 0.42, isGrey = sat.lessThan(GREY), isRed = rg.greaterThan(1.62), isStraw = sloping.and(rg.lessThan(1.42)), n = kind || float(0), stuff = (l) => vec2(l, 1 / (SIZE[l] * (o.size || 1)));
  const of = select(cover.greaterThan(0.5), select(n.greaterThan(2.5).and(n.lessThan(3.5)), stuff(5), select(n.greaterThan(3.5).and(n.lessThan(4.5)), stuff(8), stuff(4))), select(isGrey, select(sloping, stuff(4), select(L0.lessThan(0.028), stuff(7), o.light ? select(L0.greaterThan(0.24), stuff(o.light), stuff(o.wall || 0)) : stuff(o.wall || 0))), select(isRed, select(sloping, stuff(5), stuff(2)), select(isStraw, stuff(8), stuff(3))))).toVar();
  const sure = select(isGrey, ss(GREY, GREY - 0.12, sat), ss(GREY, GREY + 0.1, sat).mul(ss(0.74, 0.84, sat).mul(ss(0.1, 0.18, L0)).oneMinus())).mul(ss(1.02, 0.94, c.g.div(max(max(c.r, c.b), 0.008)).sub(ss(0.36, 0.2, sat).mul(0.16)))).mul(ss(0.5, 0.2, team)), K = max(sure, cover).mul(o.laid != null ? o.laid : 1).mul(LAID).toVar(); // (K: how much of a scan lies here)
  const lay = v => select(up, v.xz, select(side, v.zy, v.xy)).mul(vec2(1, -1)).mul(select(up, vec2(1, 1), vec2(1, select(sloping, float(1.35), float(1))))).mul(of.y), S = masonry().sample(lay(P).add(own.mul(3))).depth(int(of.x.add(0.5))).grad(lay(dx), lay(dy)).toVar();
  if (kind) c = roofed(c, team, N.y, kind, abs(select(side, P.z, P.x)).add(S.r.sub(0.5).mul(1.1)).add(fine.r.sub(0.5).mul(0.9))).toVar();
  // the paint's own small pattern (bricks all of one size) gives way: how light a spot is comes from a coarse copy of the page, how light its stones are from the scan
  if (map) { const was = lum(texture(map, uv()).rgb), far = lum(texture(map, uv()).bias(3.4).rgb), k = far.add(0.004).div(was.add(0.004)); c = c.mul(pow(clamp(k, 0.45, 2.4), K.mul(mix(float(0.9), float(0.45), team)).mul(ss(5, 3.2, k)))).toVar(); } // (not where it is black: a door, a window)
  const seen = S.r.sub(0.5).toVar(), deepK = K.mul(1.55).toVar(), thatch = of.x.greaterThan(7.5).select(K, float(0)).toVar();
  c = mix(c, vec3(lum(c)).mul(vec3(1.02, 1, 0.98)), cover.mul(ss(0.35, 0.65, team)).mul(ss(0.3, 0.8, S.a.mul(0.6).add(blot.mul(0.4))).mul(0.42).add(0.08))).toVar(); // (its owner's colour on a roof is glaze on slate: some have kept it, some have lost half of it)
  c = mix(c, vec3(1.22, 0.95, 0.72).mul(lum(c)), thatch.mul(0.72)).mul(thatch.mul(blot.mul(0.5).add(0.12)).oneMinus()).toVar(); // (straw goes grey and dark in a winter or two)
  c = c.mul(exp(seen.mul(deepK))).mul(mix(vec3(1), mix(vec3(0.87, 0.98, 1.12), vec3(1.15, 1.02, 0.84), S.a), K.mul(cover.mul(-0.6).add(0.85)))).toVar();
  const plaster = of.x.sub(6).abs().lessThan(0.5), iron = of.x.sub(7).abs().lessThan(0.5); // (where the plaster has fallen off its bricks show; iron rusts)
  c = mix(c, select(plaster, vec3(0.235, 0.12, 0.075), vec3(0.17, 0.072, 0.032)).mul(seen.mul(1.4).add(1)), select(plaster, ss(0.68, 0.78, S.a), select(iron, ss(0.5, 0.7, S.a).mul(0.6), float(0))).mul(K)).toVar();
  // how the surface bends: worn where it stands out, dirty where two faces meet inside
  const nx = dFdx(N), ny = dFdy(N), bend = dot(nx, dx).div(dot(dx, dx).add(1e-4)).add(dot(ny, dy).div(dot(dy, dy).add(1e-4))), edge = ss(0.22, 1.3, bend).mul(ss(0.25, 0.6, grain.mul(0.6).add(blot.mul(0.4)))), nook = ss(0.22, 1.3, bend.negate());
  // very dark stone and iron, one to two steps up (a gentle curve: nothing above a middle grey; true black, a hole, stays)
  const L = lum(c).toVar(), hi = max(c.r, max(c.g, c.b)), grey = ss(0.32, 0.6, hi.sub(min(c.r, min(c.g, c.b))).div(max(hi, 0.02))).oneMinus().mul(bare).toVar(); // (linear: stone, plaster and iron)
  const lift = exp(L.div(-0.17)).mul(0.125 * (o.lift != null ? o.lift * 1.3 : 0.85)).mul(ss(0.01, 0.07, L)).mul(grey.mul(0.7).add(0.3)), c1 = mix(c, mix(c, vec3(L), grey.mul(0.25)).mul(lift.div(max(L, 0.004)).add(1)), bare);
  const crack = fine.b.mul(2).min(1), chip = ss(0.55, 0.8, fine.b).mul(ss(0.46, 0.58, broad.r.mul(0.4).add(blot.mul(0.6)))).mul(grey).mul(K.mul(0.7).oneMinus()), stone = roof.oneMinus();
  let p = c1.mul(mix(vec3(1, 1, 1), mix(vec3(0.86, 0.97, 1.1), vec3(1.16, 1.03, 0.82), blot).mul(mix(float(1), crack.mul(0.3).add(0.74), stone.mul(K.mul(0.8).oneMinus()))), grey)).mul(mix(grain.mul(0.1).add(0.95), grain.mul(0.3).add(0.87), stone));
  p = p.mul(edge.mul(0.55).mul(grey.mul(0.8).add(0.2)).add(1)).add(edge.mul(grey).mul(0.03)).mul(nook.mul(0.5).oneMinus()).add(p.mul(0.38).add(0.035).mul(chip)); // edges, corners, chips
  p = p.mul(runs.a.mul(mix(float(0.24), float(0.42), wall)).mul(ss(0.3, 0.6, blot.mul(0.7).add(broad.r.mul(0.3)))).oneMinus()); // rain and rust, from under the ledges
  const moss = ss(0.55, 0.68, blot.mul(0.6).add(grain.mul(0.14)).add(runs.a.mul(0.3)).sub(seen.mul(0.3))).mul(roof).mul(mix(float(0.75), float(0.4), team)).mul(o.moss != null ? o.moss : 1);
  p = mix(p, mix(vec3(0.05, 0.062, 0.022), vec3(0.13, 0.15, 0.05), grain), moss);
  // it stands in the earth: splashed with mud as high as a man's knee and higher in patches, damp and dark where wall and ground meet
  const y = P.y.add(blot.sub(0.5).mul(9)).add(seen.mul(1.5)), dirt = ss(-1, 8, y).oneMinus().mul(0.72).add(blot.sub(0.45).mul(0.3).mul(ss(0.6, 0.95, N.y)).mul(bare)), foot = ss(0, 4.2, P.y.add(grain.sub(0.5).mul(2.4))).mul(0.42).add(0.58);
  p = mix(p.mul(kind ? mix(float(1.16), float(1.5), ss(7.4, 7.6, kind)).mul(o.gain || 1) : float(1.3 * (o.gain || 1))), vec3(0.13, 0.1, 0.07).mul(grain.mul(0.7).add(0.65)), clamp(dirt.mul(mix(float(0.75), float(1.25), grain)), 0, 0.78)).mul(foot);
  const hot = ss(0, 0.3, ch.mul(2.3).add(blot.sub(1)).add(grain.sub(0.5).mul(0.25))), soot = clamp(max(hot, ch.mul(0.9)), 0, 0.96);
  // hurt, a roof loses its tiles: holes with a ragged edge, black within, the bare rafters across them, embers still in there
  const lost = blot.mul(0.72).add(broad.r.mul(0.28)).add(seen.mul(0.12)).sub(ch.mul(1.25).sub(0.09)).toVar(), hole = ss(0.012, -0.012, lost).mul(roof).mul(ss(0.06, 0.1, ch)).toVar(), beam = ss(0.32, 0.26, abs(fract(select(side, P.z, P.x).div(3.4)).sub(0.5)).mul(1.4)), torn = mix(vec3(0.012, 0.01, 0.009), vec3(0.11, 0.075, 0.05).mul(grain.add(0.4)), beam.mul(0.8));
  const ember = ss(0.1, 0.65, crack).oneMinus().mul(hot).mul(ss(0.04, 0.12, ch)).mul(ss(0.42, 0.75, broad.r.add(sin(time.mul(1.7).add(P.x.mul(0.7)).add(P.y)).mul(0.14)))).add(hole.mul(beam.oneMinus()).mul(ss(0.35, 0.8, grain.add(sin(time.mul(2.3).add(P.x)).mul(0.12)))).mul(ss(0.12, 0.3, ch)).mul(0.7));
  // the slope of its stones, from the model's own directions into the view's (a copy is only turned about its height: rig.js rotY)
  const tilt = S.gb.sub(128 / 255).mul(2.3).mul(K).toVar(), d = select(up, vec3(tilt.x, 0, tilt.y), select(side, vec3(0, tilt.y, tilt.x), vec3(tilt.x, tilt.y, 0))), d1 = d.sub(N.mul(dot(d, N))).toVar(), cs = cos(iA.w), sn = sin(iA.w), turned = vec3(d1.x.mul(cs).add(d1.z.mul(sn)), d1.y, d1.z.mul(cs).sub(d1.x.mul(sn)));
  return { c: p, burnt: mix(mix(p, p.mul(0.13).add(vec3(0.011, 0.0095, 0.008)), soot), torn, hole), ember: vec3(2.1, 0.5, 0.07).mul(ember), rough: grain.sub(0.5).mul(mix(float(0.22), float(0.08), roof)).add(soot.mul(0.25)), bend: cameraViewMatrix.mul(vec4(turned, 0)).xyz.mul(hole.oneMinus()), even: K.mul(mix(float(0.75), float(0.35), team)) };
}
