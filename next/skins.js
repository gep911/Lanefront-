// Lanefront "next" renderer: animated soldiers from real models (assets/next/skins.json, baked by tools/bake-next-skins.js from
// the Quaternius bodies, outfits and animation library and the KayKit weapons GEP uploaded).
//
// Every soldier model is one mesh on the same 65-bone rig, with one texture atlas for all of them. The clips (idle, walk,
// attacks, death) are baked into rows of bone matrices in one small texture; each copy on screen carries which two rows it
// shows and how far it is between them, and the vertex shader skins it:
//   p = sum_i w_i * mix(F[rowA][bone_i], F[rowB][bone_i], t) * Inv[skel][bone_i] * p_bind
// so a whole army of one model is still one instanced draw, and the processor only picks rows (pick() below).
// Until the pack has loaded, or for anything it has no model for, the view keeps drawing the low-poly units (units.js).
import * as THREE from 'three/webgpu';
import { Fn, abs, attribute, normalView, positionLocal, normalLocal, positionWorld, vec3, vec4, float, int, ivec2, mix, dot, sin, cos, uv, texture, textureLoad, max, clamp, time, If } from 'three/tsl';
import { LitMaterial } from './light.js';
import { seenAt, fogged, gemLight, glassPaint, glassLight, unitPaint, unitEdge, wornTop, warmUp } from './rig.js';
import { AIR } from './air.js';
import { RACE_PACKS, raceGlass } from './race-packs.js';
import { ANISO, toCard } from './atlas.js';
import { bytes, fetchPack, pictureOf, slices } from './unpack.js';
import { fireLight } from './rig.js';
import { plantGaits } from './gait.js';
import { bowRoom, strungBows } from './bowhand.js';
import { kindOf, leanOf, packBones, stiffSoles } from './parts.js';
import { posed } from './pose.js';
import { warmFeet } from './steps.js';
import { warmRigs } from './ragdoll.js';
import { rng } from './phys.js';

// The packs: one per Age (assets/next/skins.json = Age 1, skins-a2.json .. skins-a5.json = Ages 2-5), each self-contained: its
// own inverse binds, clip rows, clips, atlas and models. A model knows its pack (mat, clips, skels, fps, seats, riderSeat), so
// every lookup below goes through the model, never a global. Unit keys don't repeat across packs; model keys may (a mount such
// as mnt_horse is copied into each pack that needs it), so a rider's mount is found in its own pack and pools are keyed per pack.
// SKIN.ready / SKIN.failed keep their old meaning (the Age 1 pack); SKIN.packs[age] = { age, state: 'loading'|'ready'|'failed' }.
// A race may have a pack of its own for an Age (race-packs.js, SKIN.packs['3-elf']): a sheet and models only, on the rig, clips and
// skeletons of the Age's pack, which must be in first. Its models take the place of the race's in that pack, unit by unit.
export const SKIN = { ready: false, failed: false, models: new Map(), byUnit: new Map(), packs: {}, clips: null, fps: 24, mat: null };
const packId = (age, race) => (race ? age + '-' + race : age);
export const packState = (age, race) => { const p = SKIN.packs[packId(age, race)]; return (p && p.state) || null; };

// one pack: atlas (webp data url, decoded without fetch: the claude.ai viewer refuses fetches of data: urls), the matrix rows,
// models. age: which Age it holds (by its file name; the file's own `age` should say the same). A missing or broken pack fails
// quietly: those units keep their low-poly models.
export async function loadSkins(url, age = 1, race = null) {
  const id = packId(age, race), base = race ? SKIN.packs[age] : null, pk = SKIN.packs[id] = { age, race, url, state: 'loading', models: new Map() };
  try {
    if (race && (!base || base.state !== 'ready')) throw new Error('the Age pack it stands on is not in');
    const P = await fetchPack(url);
    if (P.age && P.age !== age) console.info('next view: ' + url + ' says Age ' + P.age + ', loaded as Age ' + age); // (the file name decides)
    // the walks made again: feet that stay where they are put, longer steps (it may add rows)
    const feet = race ? null : await plantGaits(P, new Uint16Array(bytes(P.anim).buffer), P.seats ? new Int16Array(bytes(P.seats).buffer) : null, slices());
    if (feet) { feet.u16 = bowRoom(P, feet.u16); strungBows(P, feet.u16); } // the archers' strings in their right hands
    const nB = race ? base.nb : P.nb || P.bones.length, W = nB * 3; // the widest rig's bones, 3 texels each
    // rows: one column, or (page) wrapped into columns of `page` rows side by side: row r at (r % page), column r / page
    const page = (race ? base : P).page || 0, cols = page ? Math.ceil(P.rows / page) : 1;
    const anim = race ? base.anim : feet.u16;
    const animTex = race ? base.animTex : new THREE.DataTexture(anim, W * cols, page || P.rows, THREE.RGBAFormat, THREE.HalfFloatType);
    if (!race) { animTex.magFilter = animTex.minFilter = THREE.NearestFilter; animTex.generateMipmaps = false; animTex.needsUpdate = true; }
    const pic = pictureOf(P.atlas), blob = new Blob([pic.u8], { type: pic.type });
    const img = await createImageBitmap(blob, { imageOrientation: 'none' }).catch(() => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = URL.createObjectURL(blob); }));
    const atlas = new THREE.Texture(img); atlas.flipY = false; atlas.colorSpace = THREE.SRGBColorSpace; atlas.anisotropy = ANISO;
    atlas.minFilter = THREE.LinearMipmapLinearFilter; atlas.magFilter = THREE.LinearFilter; atlas.generateMipmaps = true; atlas.needsUpdate = true;
    if (!race) await toCard(animTex, anim.byteLength / 1e6);
    await toCard(atlas, img.width * img.height * 4 * 4 / 3 / 1e6);
    const breath = slices();
    const rig = race ? base : P;
    Object.assign(pk, { mat: skinMaterial(animTex, atlas, { page, W, team: race && RACE_PACKS[race].team, fire: race && RACE_PACKS[race].fire, glass: raceGlass(race, age) }), clips: rig.clips, fps: rig.fps, skels: rig.skels, page, rows: rig.rows, anim, animTex, nb: nB, // (anim, nb: mouths.js follows a muzzle through the clips)
      seats: race ? base.seats : feet.seats, riderSeat: P.riderSeat || (race && base.riderSeat) || [0, 0.6, 0] });
    for (const [k, d] of Object.entries(P.models)) {
      const geoOf = (b64, tris) => {
        const g = decode(bytes(b64), d.posQ || P.posQ, kindOf(d.style), pk), n = g.attributes.position.count;
        // the model's hunch (d.build[2], see buildOf in the bake), the same on every vertex: the material bends the body by it
        // (a float: WebGPU has no one-byte vertex format in three.js 0.187, and one attribute it cannot lay out stops the whole frame, so
        // the view went black with the first soldier on the field: GEP 2026-12-21)
        g.setAttribute('lean', new THREE.BufferAttribute(new Float32Array(n).fill(Math.round(Math.min(1, ((d.build && d.build[2]) || 0) / 0.5) * 255) / 255), 1));
        g.userData.attrs = ['position', 'normal', 'uv', 'bi', 'bw', 'misc', 'lean']; g.userData.tris = tris; g.userData.top = d.h * 7.2 * ((d.build && d.build[0]) || 1); return g;
      };
      const mdl = { key: k, pool: id + ':' + k, pk, geo: geoOf(d.b64, d.tris), style: d.style, dwarf: d.dwarf, h: d.h, riderSeat: d.riderSeat || null, vents: d.vents || null, race: k.slice(0, 3), mountKey: d.mount || null, beast: !!d.beast, fly: !!d.fly, scale: d.scale || 1, build: d.build || null,
        kind: kindOf(d.style), lean: leanOf(d.build) }; // (kind: its skeleton's parts, parts.js)
      // far: the same soldier with about a quarter of the triangles, drawn when small on screen or on low graphics
      mdl.far = d.far ? { ...mdl, key: k + '~far', pool: id + ':' + k + '~far', geo: geoOf(d.far.b64, d.far.tris) } : mdl;
      pk.models.set(k, mdl); await breath();
    }
    const first = [...pk.models.values()][0]; if (first) await warmUp([[first.far.geo, pk.mat]]);
    for (const m of pk.models.values()) if (m.mountKey) m.far.mount = m.mount = pk.models.get(m.mountKey) || (race && base.models.get(m.mountKey)) || null; // a rider's mount (in its own pack, else in the Age's)
    if (race) for (const u of new Set(Object.values(P.models).flatMap(d => d.units || []))) SKIN.byUnit.set(u, (SKIN.byUnit.get(u) || []).filter(m => m.race !== race)); // (in place of the race's models of the shared pack)
    for (const [k, d] of Object.entries(P.models)) for (const u of d.units || []) { if (!SKIN.byUnit.has(u)) SKIN.byUnit.set(u, []); SKIN.byUnit.get(u).push(pk.models.get(k)); }
    for (const m of pk.models.values()) { warmFeet(m); await breath(); } // (their steps worked out now, not when they first come into sight)
    pk.state = 'ready'; warm(pk);
    if (age === 1) { SKIN.models = pk.models; SKIN.mat = pk.mat; SKIN.clips = pk.clips; SKIN.fps = pk.fps; SKIN.skels = pk.skels; SKIN.seats = pk.seats; SKIN.riderSeat = pk.riderSeat; SKIN.ready = true; }
  } catch (e) {
    pk.state = 'failed'; if (age === 1) SKIN.failed = true;
    if (age === 1) console.warn('next view: soldier models not loaded, keeping the low-poly ones', e);
    else console.info('next view: no Age ' + age + (race ? ' ' + race : '') + ' soldier pack (' + (e && e.message) + '), keeping ' + (race ? 'the shared ones' : 'the low-poly ones'));
  }
  return pk;
}
// how each of them falls when it dies is measured on its mesh now, a few milliseconds at a time, and not in the middle of a battle
async function warm(pk) { const breath = slices(); try { for (const _ of warmRigs(pk)) await breath(); pk.measured = true; } catch (e) { console.info('next view: measuring the bodies of Age ' + pk.age, e); } }
function decode(u8, posQ, kind, pk) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), nv = dv.getUint32(0, true), ni = dv.getUint32(4, true), big = dv.getUint32(8, true);
  let o = 16;
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uvs = new Float32Array(nv * 2);
  for (let i = 0; i < nv; i++) { for (let c = 0; c < 3; c++) pos[i * 3 + c] = dv.getInt16(o + c * 2, true) / posQ; o += 8; }
  for (let i = 0; i < nv; i++) { for (let c = 0; c < 3; c++) nor[i * 3 + c] = dv.getInt8(o + c) / 127; o += 4; }
  for (let i = 0; i < nv; i++) { uvs[i * 2] = dv.getUint16(o, true) / 65535; uvs[i * 2 + 1] = dv.getUint16(o + 2, true) / 65535; o += 4; }
  const u8s = (n) => { const a = u8.slice(o, o + n * 4); o += n * 4; return a; };
  const bi = packBones(u8s(nv), kind), bw = u8s(nv), misc = u8s(nv); stiffSoles(pos, bi, bw, misc, pk, kind); // (bi: the bone's number, and in the high byte the part it belongs to)
  const idx = big ? new Uint32Array(ni) : new Uint16Array(ni);
  for (let i = 0; i < ni; i++) { if (big) { idx[i] = dv.getUint32(o, true); o += 4; } else { idx[i] = dv.getUint16(o, true); o += 2; } }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setAttribute('bi', new THREE.BufferAttribute(bi, 4, true));
  g.setAttribute('bw', new THREE.BufferAttribute(bw, 4, true));
  g.setAttribute('misc', new THREE.BufferAttribute(misc, 4, true));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

// ---------------------------------------------------------------- the material
// per copy (16 floats, same layout as rig.js pools): iA x y z yaw | iB scale rowA rowB t | iC team rgb, hit flash | iD height, width, char, roll
// (roll: a flying beast banking into a turn, radians about its own length) | iE.x where its own parts are (pose.js; 0: it has none)
const rotY = (v, a) => vec3(v.x.mul(cos(a)).add(v.z.mul(sin(a))), v.y, v.z.mul(cos(a)).sub(v.x.mul(sin(a))));
const rotZ = (v, a) => vec3(v.x.mul(cos(a)).sub(v.y.mul(sin(a))), v.x.mul(sin(a)).add(v.y.mul(cos(a))), v.z);
// o.page: rows per column when the pack wraps its rows into columns side by side (o.W texels a column), else one column
export function skinMaterial(animTex, atlas, o = {}) {
  const m = new LitMaterial();
  const iA = attribute('iA', 'vec4'), iB = attribute('iB', 'vec4'), iC = attribute('iC', 'vec4'), iD = attribute('iD', 'vec4'), iE = attribute('iE', 'vec4');
  const bn = attribute('bi', 'vec4').mul(65535).add(0.5).floor(), part = bn.div(256).floor(), bi = bn.sub(part.mul(256)), bw = attribute('bw', 'vec4'), misc = attribute('misc', 'vec4');
  const skel = int(misc.x.mul(255).add(0.5)), rowA = int(iB.y), rowB = int(iB.z), t = iB.w;
  const yaw = iA.w.add(Math.PI / 2); // the models face +z, the game's front is +x
  const texel = o.page ? (row, b, k) => { const col = row.div(int(o.page)); return textureLoad(animTex, ivec2(int(b).mul(3).add(k).add(col.mul(int(o.W))), row.sub(col.mul(int(o.page))))); }
    : (row, b, k) => textureLoad(animTex, ivec2(int(b).mul(3).add(k), row));
  // affine rows applied to a point (w 1) or a direction (w 0)
  const ap = (r0, r1, r2, p) => vec3(dot(r0, p), dot(r1, p), dot(r2, p));
  m.positionNode = Fn(() => {
    const p4 = vec4(positionLocal, 1), n4 = vec4(normalLocal, 0);
    const acc = vec3(0).toVar(), nac = vec3(0).toVar();
    for (const c of ['x', 'y', 'z', 'w']) {
      const b = bi[c], w = bw[c];
      const i0 = texel(skel, b, 0), i1 = texel(skel, b, 1), i2 = texel(skel, b, 2);
      const q = vec4(ap(i0, i1, i2, p4), 1), qn = vec4(ap(i0, i1, i2, n4), 0);
      const f0 = mix(texel(rowA, b, 0), texel(rowB, b, 0), t), f1 = mix(texel(rowA, b, 1), texel(rowB, b, 1), t), f2 = mix(texel(rowA, b, 2), texel(rowB, b, 2), t);
      acc.addAssign(ap(f0, f1, f2, q).mul(w));
      nac.addAssign(ap(f0, f1, f2, qn).mul(w));
    }
    // a flame (misc.w, its glow: 0.55 at the foot, 1 at the tips): the tongues sway and leap, each copy out of step
    const sw = max(misc.w.sub(0.5), 0).mul(2), ph = iA.x.mul(0.13).add(iA.z.mul(0.07)), tt = time.add(ph);
    acc.addAssign(vec3(sin(tt.mul(11).add(acc.y.mul(25))).mul(0.035), sin(tt.mul(15)).mul(0.03), cos(tt.mul(9).add(acc.y.mul(21))).mul(0.035)).mul(sw));
    // a hunch (the model's lean, 0..0.5): above the hips (0.8 to 1.25 m, eased in) the body goes forward by lean metres for
    // each metre further up, and down by 0.3 of that: a shear, so what is held level stays level; a body lying down is left
    const ln = attribute('lean', 'float').mul(0.5), sh = clamp(acc.y.sub(0.8).div(0.45), 0, 1).toVar();
    const dd = sh.mul(sh).mul(sh).sub(sh.mul(sh).mul(sh).mul(sh).mul(0.5)).mul(0.45).add(max(acc.y.sub(1.25), 0)).mul(ln).toVar();
    acc.addAssign(vec3(0, dd.mul(-0.3), dd));
    nac.assign(vec3(nac.x, nac.y.sub(nac.z.mul(ln).mul(sh.mul(sh).mul(float(3).sub(sh.mul(2))))), nac.z));
    If(iE.x.greaterThan(0.5), () => { posed(iE.x, part, bw, acc, nac); }); // its own feet, head, tail on top of the clip
    const p = rotZ(vec3(acc.x.mul(iD.y), acc.y.mul(iD.x), acc.z.mul(iD.y)), iD.w);
    normalLocal.assign(rotY(rotZ(nac, iD.w), yaw).normalize());
    return rotY(p, yaw).mul(iB.x).add(iA.xyz);
  })();
  const tex = texture(atlas, uv()); let base = tex.rgb;
  if (o.fire) base = mix(base, fireLight(base), misc.w.greaterThan(0.46).select(float(1), float(0))); // (what glows on a race of smiths, rig.js)
  m.opacityNode = tex.a; m.alphaTest = 0.5; // hair and beards are cards with holes
  const lum = dot(base, vec3(0.299, 0.587, 0.114));
  // team colour: per vertex (misc.y), or per texel where the vertex says so (misc.z: the atlas alpha holds it, 1 - 0.45 k, so
  // it stays above the alpha test)
  const team = max(misc.y, misc.z.greaterThan(0.5).select(clamp(float(1).sub(tex.a).div(0.45), 0, 1), float(0))), tc = iC.xyz.mul(lum.mul(1.5).add(o.team || 0.3)); // (o.team: a race whose blue is painted deep, on crystal, takes a brighter one)
  const up = o.glass ? positionWorld.y.sub(iA.y).div(iB.x.mul(1.5)) : null; if (o.glass) base = glassPaint(o.glass, base, lum, up); // (armour of cut crystal, rig.js)
  const c0 = mix(base, tc, team.mul(0.8)), ch = iD.z;
  const cu = unitPaint(c0, iC.xyz, ch, wornTop()), c1 = mix(cu, cu.mul(0.16).add(vec3(0.012, 0.01, 0.008)), ch);
  const seen = seenAt(positionWorld);
  // a flame lights itself, flickering
  // (a glow of 0.3 .. 0.45 is a crystal's: it shines deep in its own colour, and breathes, slowly, instead of flickering)
  const calm = misc.w.greaterThan(0.25).and(misc.w.lessThan(0.46)), breathe = sin(time.mul(2.1).add(iA.x.mul(0.21)).add(iA.z.mul(0.17))).mul(0.2).add(1.15);
  const flick = calm.select(breathe, sin(time.mul(23).add(iA.x.mul(0.31))).mul(0.12).add(sin(time.mul(37).add(iA.z.mul(0.23))).mul(0.06)).add(0.9));
  m.colorNode = fogged(calm.select(c1.mul(0.35), c1), seen);
  // a blow taken: he lights up in his own colours, brightest along his outline, so he keeps his shape (an even warm glow made a pale
  // ghost of him; steel, bright already, by less than dark cloth; in dark weather by less than in the sun)
  const rim = float(1).sub(abs(normalView.z)), own = c0.mul(3.4), lit = own.div(dot(own, vec3(0.3, 0.6, 0.1)).mul(1.4).add(1)).add(vec3(1, 0.88, 0.72).mul(rim.mul(rim).mul(rim).mul(1.3).add(0.05))).mul(AIR.lit.mul(0.8).add(0.2)).mul(iC.w);
  m.emissiveNode = lit.add(calm.select(gemLight(c0, dot(c0, vec3(0.299, 0.587, 0.114))).mul(0.62), c0).mul(misc.w).mul(flick).mul(float(1).sub(ch)).mul(2.2).mul(seen.mul(0.7).add(0.3))).add(unitEdge(iC.xyz, ch).mul(seen));
  if (o.glass) m.emissiveNode = m.emissiveNode.add(glassLight(o.glass, c0, lum, up, team, iC.xyz).mul(float(1).sub(ch)).mul(seen.mul(0.7).add(0.3)));
  m.roughnessNode = float(0.82 - 0.62 * (o.glass || 0));
  m.metalnessNode = float(0);
  return m;
}

// ---------------------------------------------------------------- which model, which frame
// a unit's models (several for a varied crowd, picked by id); null if the pack has none for it
// (from whichever pack holds it: a pack's units arrive when it has loaded)
export function skinFor(key, race, id) {
  const l = SKIN.byUnit.get(key); if (!l) return null;
  // (asked for every unit in every picture: those of each race are kept beside the list, until it grows)
  let k = OWN.get(l); if (!k || k.n !== l.length) OWN.set(l, k = { n: l.length, of: {} });
  const own = k.of[race] || (k.of[race] = l.filter(m => m.race === race)); if (!own.length) return null;
  return own[(id >>> 0) % own.length];
}
const OWN = new WeakMap();
// the two rows and the blend for a clip of pack pk at time t (s). loop clips wrap; others hold their last frame
export function clipRows(pk, name, t) {
  const c = pk.clips[name]; if (!c) return [pk.skels, pk.skels, 0];
  const [start, n, dur, loop, fps] = c, f = t * (fps || pk.fps); // mounts' clips carry their own (lower) frame rate
  let a, b, k;
  if (loop) { const x = ((f % n) + n) % n; a = Math.floor(x); b = (a + 1) % n; k = x - a; }
  else { const x = Math.max(0, Math.min(n - 1, f)); a = Math.floor(x); b = Math.min(n - 1, a + 1); k = x - a; }
  return [pk.skels + start + a, pk.skels + start + b, k];
}
// where a mount's seat is (metres, model space) for the rows and blend that animate() returned (pk: the mount's pack)
export function seatAt(ro, pk = SKIN.packs[1]) {
  const S = pk && pk.seats; if (!S) return [0, 1.2, 0];
  const a = ro[0] * 3, b = ro[1] * 3, k = ro[2];
  return [(S[a] + (S[b] - S[a]) * k) / 1000, (S[a + 1] + (S[b + 1] - S[a + 1]) * k) / 1000, (S[a + 2] + (S[b + 2] - S[a + 2]) * k) / 1000];
}
export const clipDur = (pk, name) => { const c = pk && pk.clips && pk.clips[name]; return c ? c[2] : 1; };
// per-unit animation state: the clip it plays and when it started, cross-fading into the next one over FADE seconds
const FADE = 0.18;
// a walk or run plays by the distance moved, not by the clock: the clip's stride (metres per loop, exact since gait.js made the
// walk) at pxm sim px per metre, so a planted foot stays put on the ground at any speed. Soldiers pick the gait whose own pace
// (clip[7], metres a second) is nearest their speed, with the weapon carried steady (style mv: walk_sw ...); mounts walk, trot
// or gallop. A gait is kept until another fits clearly better (no flicker between two). All gaits share one phase (a.ph, loops):
// a change of gait goes on with the same leg.
const GAITS = ['walk', 'gait1', 'gait2', 'jog'];
const pace = (pk, n) => { const c = pk.clips[n]; return c && c[5] ? c[7] || c[5] / c[2] : 0; };
// the gaits a style has to choose from: their names and the logs of their paces (null: one walk only)
const CHOICE = new WeakMap();
function choiceOf(pk, S) {
  let q = CHOICE.get(S); if (q !== undefined) return q;
  let list = null; const pre = S.pre || ''; // the dwarves' body plays its own rows of the same clips (D_walk ...)
  if (S.walk === pre + 'walk' || S.walk === pre + 'jog') list = GAITS.map(n => pre + (S.mv ? n + '_' + S.mv : n)).filter(n => pace(pk, n));
  else if (/\.run$/.test(S.walk)) list = ['.walk', '.trot', '.run'].map(n => S.walk.replace(/\.run$/, n)).filter(n => pace(pk, n));
  CHOICE.set(S, q = !list || list.length < 2 ? null : { n: list, p: list.map(n => Math.log(pace(pk, n))) }); return q;
}
function moveClip(pk, S, a, mps) {
  const q = choiceOf(pk, S); if (!q) return S.walk;
  const v = Math.log(Math.max(mps, 0.3)), p = q.p; let b = 0, k = -1;
  for (let i = 0; i < p.length; i++) { if (Math.abs(v - p[i]) < Math.abs(v - p[b])) b = i; if (q.n[i] === a.gait) k = i; }
  if (k >= 0 && Math.abs(v - p[k]) < Math.abs(v - p[b]) + 0.22) b = k;
  return (a.gait = q.n[b]);
}
// where somebody begins in his clips. Each has numbers of his own (dice: seeded with his number in the battle, not Math.random), so that the same
// battle looks the same again: who dies falls from the pose he was in (ragdoll.js)
let strays = 0;
function begin(r, S, slot) { const dice = rng(((r.o && r.o.id) || 1e6 + ++strays) * 2 + (slot === 'sm' ? 1 : 0)); return { clip: S.idle, t: dice() * 3, prev: null, fade: 0, atk: -1, gait: null, ph: dice(), new: true, dice }; }
// st: { moving, walk (really going somewhere, not nudged by the crowd), dead, go (sim px it went forward since the last picture; backing
// off: negative), spd (sim px per second, evened out) }; pxm: sim px per metre of this model along the way it faces
// slot: the state's key on r ('sa' for the soldier, 'sm' for a rider's mount)
export function animate(r, model, st, dt, clock, pxm, slot = 'sa') {
  const pk = model.pk, C = pk.clips, S = model.style, a = r[slot] || (r[slot] = begin(r, S, slot));
  if (slot === 'sa' && r.saAtk) { a.ac = pickBlow(pk, S, a, r.saAtk === 2); a.atk = strikeFrom(pk, a.ac, r.saAtk === 2); r.saAtk = false; }
  const AT = a.ac || S.attack; // this blow's clip (a style may have several)
  // a blow taken while standing (not striking, walking or riding) jolts the body: the library's flinch, at most once a second
  const pre = S.pre || '';
  if (a.hitCool > 0) a.hitCool -= dt;
  // (a beast has its own flinch, S.hit, or none)
  const hit1 = model.beast ? S.hit : pre + 'hit';
  if (st.hurt && slot === 'sa' && !model.mount && !st.dead && !st.moving && a.atk < 0 && !(a.hitCool > 0) && C[hit1]) {
    a.hit = 0; a.hitCool = model.beast ? 2 : 1.1; a.hc = model.beast ? hit1 : pre + (C[pre + 'hit2'] && a.dice() < 0.5 ? 'hit2' : 'hit'); // struck in the chest or the head
  }
  const HIT = a.hc || hit1;
  a.since = (a.since != null ? a.since : 99) + dt; if (a.atk >= 0) a.since = 0;
  // under way again: a blow already dealt, or a flinch, does not hold the legs still while the body goes on
  if (st.walk) { if (a.atk >= 0 && a.atk > strikeFrom(pk, AT) + LEAD + 0.12) a.atk = -1; a.hit = -1; }
  let want = S.ready && a.since < 3.5 && C[S.ready] ? S.ready : S.idle; // fighting: the ready stance (an archer's bow held drawn)
  // a soldier falls one of three ways (crumpling to either side, or thrown back off the feet), picked once; a mount has its own
  if (st.dead) want = a.dc || (a.dc = pickDeath(pk, S, model, pre, a.dice));
  else if (a.atk >= 0 && a.atk < clipDur(pk, AT)) want = AT;
  else if (a.hit >= 0 && a.hit < clipDur(pk, HIT)) want = HIT;
  else if (st.moving) want = moveClip(pk, S, a, pxm ? (st.spd || 0) / pxm : 0);
  if (a.hit >= 0) { a.hit += dt; if (a.hit > clipDur(pk, HIT) || want !== HIT) a.hit = -1; }
  // setting off: the first step is a half one, with the foot that is free (st.lead: steps.js)
  if (st.lead != null && want !== a.clip && C[want][8] && !C[a.clip][8]) { const q = C[want][8]; a.ph = (q.s + (1 - q.s) * (st.go < 0 ? 0.62 : 0.38) - q.ph[st.lead] + 2) % 1; }
  if (want !== a.clip || (a.again && want === AT)) { a.from = strides(model, C[a.clip]) ? a.clip : null; a.prev = clipRows(pk, a.clip, a.t); a.fade = a.new ? 0 : want === AT || want === HIT ? FADE_STRIKE : FADE; a.fade0 = a.fade; a.clip = want; a.t = want === AT ? a.atk : 0; }
  a.again = a.new = false; // (new: it was not there in the picture before)
  if (a.atk >= 0) { a.atk += dt; if (a.atk > clipDur(pk, AT) + 0.05) a.atk = -1; }
  const c = C[want], stride = strides(model, c);
  if (want === AT) a.t = Math.max(0, a.atk); // a new blow mid-swing starts the swing again
  else if (want === HIT) a.t = Math.max(0, a.hit);
  else if (stride && st.go != null && pxm) { a.k = st.own ? 1 + (stepLength(a, model, c, (st.spd || 0) / pxm, st.steep || 0, dt) - 1) * st.own : 1; a.per = pxm * stride * a.k; a.ph = (a.ph + st.go / a.per + 1) % 1; a.t = a.ph * c[2]; } // feet keep pace with the ground (per: sim px a loop)
  else a.t += dt;
  const cur = clipRows(pk, a.clip, a.t);
  if (a.fade > 0) {
    if (a.from && stride) a.prev = clipRows(pk, a.from, a.ph * C[a.from][2]); // (one gait into another: both go on stepping)
    a.fade = Math.max(0, a.fade - dt); const k = a.fade / (a.fade0 || FADE); return [cur[0], a.prev[0], k];
  }
  return cur;
}
// how long the steps are against the clip's own, for a copy with legs of its own (st.own: 0..1, steps.js): slower than the gait's pace it
// takes shorter steps and fewer, faster longer ones and more, as people do; on a slope shorter ones
function stepLength(a, model, c, mps, steep, dt) {
  const to = Math.min(1.1, Math.max(0.64, (model.beast || /^mnt_/.test(model.key) ? 1 : 0.9) * Math.sqrt(Math.max(mps, 0.1) / c[7]))) * (1 - 0.4 * Math.min(1, steep));
  return (a.len = a.len == null || a.fade > 0 && !a.from ? to : a.len + (to - a.len) * (1 - Math.exp(-dt * 5)));
}
// the metres a loop of clip c covers, for one that walks (a flyer's wing beats keep the clock, whatever its air speed)
const strides = (model, c) => !model.fly && c && c[5] || 0;
// the sim deals a blow on the beat it sends the swing (and looses a shot when it sends the fire), so the clip starts just
// before its own impact (the bake's clip[6]: the weapon hand at its fastest): the blade lands as the target flinches
// (a shot: hardly before it, as its flash stands at the muzzle of the aimed gun: mouths.js)
const LEAD = 0.1, SHOT_LEAD = 0.03, FADE_STRIKE = 0.06;
function pickDeath(pk, S, model, pre, dice) {
  const d = S.death || 'death'; if (model.key.startsWith('mnt_') || model.beast) return d;
  const r = dice(), d2 = pre + 'death2', d3 = pre + 'death3';
  return r < 0.35 && pk.clips[d2] ? d2 : r < 0.68 && pk.clips[d3] ? d3 : d;
}
function strikeFrom(pk, n, shot) { const b = beatOf(pk, n); return b ? Math.max(0, b - (shot ? SHOT_LEAD : LEAD)) : 0; }
// a style's blows (attack, then alt): each strike picks one at random, never the same twice running when there is a choice,
// so a melee line does not swing in step
// (a shot: the style's shot clip where it has one, a dragoon's pistol fired from the saddle)
function pickBlow(pk, S, a, shot = false) {
  if (!S) return null; if (shot && S.shot && pk.clips[S.shot]) return S.shot; if (!S.alt) return S.attack;
  const list = [S.attack, ...S.alt].filter(n => pk.clips[n]); if (list.length < 2) return S.attack;
  let i = Math.floor(a.dice() * list.length); if (list[i] === a.ac) i = (i + 1) % list.length;
  return list[i];
}
// (clip, wi: a giant's weapon with an arm of its own is fired with that arm's clip, and his first weapon's breaks into the next one's)
export function startAttack(r, shot = false, clip = null, wi = 0) {
  const a = r.sa; if (!a) { r.saAtk = shot ? 2 : 1; return; }
  const sk = r.skin, pk = sk && sk.pk, S = sk && sk.style, o = strikeFrom(pk, a.ac || (S && S.attack));
  if (a.atk < 0 || a.atk > o + 0.35 || (clip && clip !== a.ac && wi < a.wi)) { a.again = a.atk >= 0; a.ac = clip || pickBlow(pk, S, a, shot); a.atk = strikeFrom(pk, a.ac, shot); a.wi = wi; }
}
// how long until the blow under way lands (s): the clip starts LEAD before its beat, and what is seen and heard of it waits for that
export function beatLeft(r) {
  const a = r.sa, pk = r.skin && r.skin.pk; if (!pk) return 0; if (r.saAtk) return LEAD;
  return a && a.atk >= 0 ? Math.max(0, Math.min(LEAD, beatOf(pk, a.ac) - a.atk)) : 0;
}
// a blow or a spell the view sees coming (its cooldown runs out in `left` seconds: impact.js foresee): its clip starts so that its beat
// falls just then. false: too early for this clip, or he is still busy with the last one
export function windUp(r, shot, clip, wi, left) {
  const a = r.sa, sk = r.skin, pk = sk && sk.pk, S = sk && sk.style; if (!a || !S) return true;
  if (a.atk >= 0 && a.atk < strikeFrom(pk, a.ac || S.attack) + 0.35) return false;
  const n = clip || a.next || (a.next = pickBlow(pk, S, a, shot)), at = beatOf(pk, n) - left; if (at < 0) return false;
  a.next = null; a.again = a.atk >= 0; a.ac = n; a.atk = at; a.wi = wi; return true;
}
// the beat of a clip: when its blow lands or its shot goes off (s). The bake marks where the hand is fastest. That is right for a shot;
// a blade gets there a little later than the hand (measured on the weapon's own end: where it is farthest forward), and two clips
// were marked on the way back: the greatsword's slice (0.88) and the push with the shield (0.54)
const LANDS = { kk2hSlice: 0.44, kkBlock: 0.42, kk2hChop: 0.82, chop: 0.44, shChop: 0.44, shFChop: 0.44, kkSlice: 0.47, kkStab: 0.43, stab: 0.37, stab2: 0.37, rideStab: 0.37, rideStabS: 0.37, rideKkChop: 0.58, rideKkChopS: 0.58 };
export const beatOf = (pk, name) => { const c = name && pk && pk.clips && pk.clips[name]; return c ? LANDS[name.startsWith('D_') ? name.slice(2) : name] || c[6] || 0 : 0; }; // (the dwarves' own rows have the same times)
