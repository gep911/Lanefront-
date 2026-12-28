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
import { Fn, abs, cameraPosition, floor, mod, fract, cross, dFdx, dFdy, length, smoothstep, sqrt, attribute, normalView, normalize, positionLocal, normalLocal, positionWorld, pow, step, varying, vec3, vec4, float, int, ivec2, mix, dot, sin, cos, uv, texture, textureLoad, max, min, clamp, select, time, If } from 'three/tsl';
import { LitMaterial } from './light.js';
import { seenAt, fogged, gemLight, glassPaint, glassLight, lensFade, thinned, unitPaint, unitEdge, wornTop, warmUp } from './rig.js';
import { AIR, windAt } from './air.js';
import { RACE_PACKS, raceGlass } from './race-packs.js';
import { ANISO, toCard } from './atlas.js';
import { bytes, fetchPack, pictureOf, slices } from './unpack.js';
import { fireLight } from './rig.js';
import { plantGaits } from './gait.js';
import { bowRoom, strungBows } from './bowhand.js';
import { broaden, GIANTS } from './giants.js';
import { MAN, PARTS, jointsIn, kindOf, leanOf, packBones, stiffSoles } from './parts.js';
import { posed } from './pose.js';
import { warmFeet } from './steps.js';
import { warmRigs } from './ragdoll.js';
import { rng } from './phys.js';
import { clothed, gearColor, grime, mudColor, paintRelief } from './grime.js';
import { bumped, laidOn, stuff } from './near.js';
import { sackcloth, scrapped } from './scrap.js';
import { living } from './living.js';
import { forged, leant } from './forged.js';
import { RACE_NO, gear } from './gear.js';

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
    const own = race ? base.own : await broaden(P, feet, age, slices()); // the giants' own rows, for shoulders and hips as broad as they are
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
    Object.assign(pk, { mat: skinMaterial(animTex, atlas, { page, W, age, team: race && RACE_PACKS[race].team, fire: race && RACE_PACKS[race].fire, glass: raceGlass(race, age), scrap: race === 'orc' && age > 2, crystal: race === 'elf' && age > 2, forge: race === 'dwf' && age === 5 }), clips: rig.clips, fps: rig.fps, skels: rig.skels, page, rows: rig.rows, anim, animTex, nb: nB, own, // (anim, nb: mouths.js follows a muzzle through the clips)
      seats: race ? base.seats : feet.seats, riderSeat: P.riderSeat || (race && base.riderSeat) || [0, 0.6, 0] });
    for (const [k, d] of Object.entries(P.models)) {
      const mine = own && own[k] ? Object.create(pk, { clips: { value: own[k] } }) : pk; // (a giant's pack: this one, with his own clips under the same names)
      const geoOf = (b64, tris) => {
        const g = decode(bytes(b64), d.posQ || P.posQ, kindOf(d.style), mine);
        // where each vertex is when he stands at rest, and the model's hunch (d.build[2], see buildOf in the bake), by which the material bends the body
        // (WebGPU has no vertex format of one byte alone in three.js 0.187, and one attribute it cannot lay out stops the whole frame: GEP 2026-12-21)
        g.setAttribute('rest', atRest(g, d, mine, Math.round(Math.min(1, ((d.build && d.build[2]) || 0) / 0.5) * 255) / 255, d.beast || k.startsWith('mnt_')));
        { const mi = g.attributes.misc.array, no = RACE_NO[k.slice(0, 3)] || 0; for (let i = 2; i < mi.length; i += 4) mi[i] = (mi[i] > 127 ? 128 : 0) + no; } // (misc.z: 128 where the page holds his side's cloth, and which people he is of; gear.js: + 4 x what a piece of his gear is made of)
        g.userData.attrs = ['position', 'normal', 'uv', 'bi', 'bw', 'misc', 'rest']; g.userData.tris = tris; g.userData.top = d.h * 7.2 * ((d.build && d.build[0]) || 1); return g;
      };
      const mdl = { key: k, pool: id + ':' + k, pk: mine, geo: geoOf(d.b64, d.tris), style: d.style, dwarf: d.dwarf, h: d.h, riderSeat: d.riderSeat || null, vents: d.vents || null, race: k.slice(0, 3), mountKey: d.mount || null, beast: !!d.beast, fly: !!d.fly, scale: d.scale || 1, build: d.build || null,
        kind: kindOf(d.style), lean: leanOf(d.build), room: (mine !== pk && GIANTS[age][k].room) || 0 }; // (kind: its skeleton's parts, parts.js; room: how far to either side a giant's arms reach, where that is past the circle the rules give him, for crowd.js)
      // far: the same soldier with about a quarter of the triangles, drawn when small on screen or on low graphics
      mdl.far = d.far ? { ...mdl, key: k + '~far', pool: id + ':' + k + '~far', geo: geoOf(d.far.b64, d.far.tris) } : mdl;
      pk.models.set(k, mdl); await breath();
    }
    const first = [...pk.models.values()][0]; if (first) await warmUp([[first.far.geo, pk.mat]]);
    for (const m of pk.models.values()) if (m.mountKey) m.far.mount = m.mount = pk.models.get(m.mountKey) || (race && base.models.get(m.mountKey)) || null; // a rider's mount (in its own pack, else in the Age's)
    await manyHeads(pk, breath);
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
// ---------------------------------------------------------------- no two alike: other heads on the same body
// Every man of a kind came with one and the same helmet (critics, 2026-12-27: "one blue knight cloned"). All models of a pack hang on one skeleton and share one page, so the head of one fits the
// neck of another: each foot soldier and rider also carries the heads of two others of his people, and the shader shows the one that his number says (HEAD: skinMaterial); the others shrink to a
// point. No draw call more, some hundred triangles a man. mdl.drawn is what goes to the card; mdl.geo stays as it was for all that measures him (his falls, steps, muzzle).
// And a shield gets a face of its own to be painted on: its corners' 'rest' says where they are on the shield (u, 1.12 + v), not where it is held.
// misc.x: his skeleton + 16 x the heads (of three) that this corner is NOT shown with + 128 on a shield
// (LEADS: who leads, heals, casts or wears a suit of armour all his own keeps his head to himself: by it one knows him)
const LEADS = /marshal|champion|general|chief|lord|priest|mage|marsh|banner|colours|herald|hero|king|saint|templar|caller|witch|weaver|setter|rune|shaman|medic|surgeon|sawbones|stitch|mender|anoint|cantor|anchorite|hierarch|warden|pulse|breacher|coil|brute|_ale|anvil|forge|galvan|keeper|chanter|singer|seer|song/, HATS = { hum_spearman: ['hum_swordsman', 'hum_crossbow'], hum_swordsman: ['hum_crossbow', 'hum_archer'], hum_archer: ['hum_crossbow', 'hum_swordsman'], hum_crossbow: ['hum_archer', 'hum_spearman'], hum_knight: ['hum_swordsman', 'hum_spearman'], hum_scout: ['hum_archer', 'hum_crossbow'] };
async function manyHeads(pk, breath) {
  const all = [...pk.models.values()].filter(m => (m.kind === 'man' || m.kind === 'dwarf') && !m.beast && !m.key.startsWith('mnt_')), fits = (a, b) => a !== b && a.kind === b.kind && a.race === b.race && a.dwarf === b.dwarf && a.geo.attributes.misc.array[0] === b.geo.attributes.misc.array[0] && !LEADS.test(b.key);
  for (const m of all) {
    try {
      const own = HATS[m.key] && HATS[m.key].map(k => pk.models.get(k)).filter(b => b && fits(m, b)), l = all.filter(b => fits(m, b)), at = all.indexOf(m), from = LEADS.test(m.key) ? [] : own && own.length === 2 ? own : [...l.filter(b => all.indexOf(b) > at), ...l].slice(0, 2);
      m.drawn = dressed(m, m.geo, from.map(b => b.geo), pk.age); await breath(); if (m.far !== m) m.far.drawn = dressed(m, m.far.geo, from.map(b => b.far.geo), pk.age, true);
    } catch (e) { console.info('next view: heads of ' + m.key, e); m.drawn = null; if (m.far) m.far.drawn = null; }
    await breath();
  }
}
const ARROWS = 3, HEADPART = 2, NAMES = [['position', 3], ['normal', 3], ['uv', 2], ['bi', 4], ['bw', 4], ['misc', 4], ['rest', 4]];
function dressed(m, g, heads, age, low = false) {
  const A = g.attributes, n = A.position.count, ix = g.index.array, main = (b, w, i) => { let k = 0; for (let j = 1; j < 4; j++) if (w[i * 4 + j] > w[i * 4 + k]) k = j; return b[i * 4 + k] >> 8; };
  const isHead = G => { const b = G.attributes.bi.array, w = G.attributes.bw.array, x = G.index.array, t = []; for (let i = 0; i < x.length; i += 3) if ((main(b, w, x[i]) === HEADPART) + (main(b, w, x[i + 1]) === HEADPART) + (main(b, w, x[i + 2]) === HEADPART) > 1) t.push(i); return t; };
  const own = heads.length ? isHead(g) : [], ownSet = new Set(own), hide = heads.length === 2 ? [6, 5, 3] : [2, 5]; // (three slots; with one other head his own takes two of them)
  const from = [], idx = []; // from: [geometry, corner, slots it is hidden in]
  for (let i = 0; i < n; i++) from.push([g, i, 0]);
  for (let i = 0; i < ix.length; i += 3) if (!ownSet.has(i)) idx.push(ix[i], ix[i + 1], ix[i + 2]);
  const add = (G, tris, mask) => { const at = new Map(), x = G.index.array; for (const t of tris) for (let k = 0; k < 3; k++) { const v = x[t + k]; let q = at.get(v); if (q == null) { at.set(v, q = from.length); from.push([G, v, mask]); } idx.push(q); } };
  if (own.length) { add(g, own, hide[0]); heads.forEach((G, k) => add(G, isHead(G), hide[k + 1])); }
  let kit = null; try { kit = gear(m, g, own.length ? [{ g, hide: hide[0] }, ...heads.map((G, k) => ({ g: G, hide: hide[k + 1] }))] : [{ g, hide: 0 }], main, restOf(m.pk, m.style), age, low); } catch (e) { console.info('next view: gear of ' + m.key, e); } // (cloaks, tusks, horns, trophies: gear.js)
  const out = new THREE.BufferGeometry(), N = from.length, more = N + ARROWS * 14;
  for (const [k, w] of NAMES) { const src = A[k], a = new src.array.constructor((more + (kit ? kit.n : 0)) * w); for (let i = 0; i < N; i++) { const s = from[i][0].attributes[k].array, o = from[i][1] * w; for (let c = 0; c < w; c++) a[i * w + c] = s[o + c]; } out.setAttribute(k, new THREE.BufferAttribute(a, w, src.normalized)); }
  const mi = out.attributes.misc.array, re = out.attributes.rest.array, lean = A.rest.array[3]; for (let i = 0; i < N; i++) if (from[i][2]) { mi[i * 4] += 16 * from[i][2]; if (from[i][0] !== g) re[i * 4 + 3] = Math.round(((Math.max(0, lean) / 32767 * 16) % 1) / 16 * 32767); } // (his own stoop, not the other's)
  out.userData = { ...g.userData }; if (/shield/i.test(m.style.idle)) shields(out, idx, main, N); if (kit) hangOn(out, idx, kit, more, A, main); out.userData.tris = idx.length / 3;
  out.setIndex(new THREE.BufferAttribute(N > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), 1)); return out;
}
// how a bone takes a corner from his own space to where it is at rest: three rows of four (as atRest works it out)
const restOf = (pk, style) => { const page = pk.page || pk.rows, W = pk.nb * 3, wide = W * Math.ceil(pk.rows / page), half = THREE.DataUtils.fromHalfFloat, c = pk.clips[(style && style.idle) || 'idle'], row = (r, b) => { const o = ((r % page) * wide + Math.floor(r / page) * W + b * 3) * 4; return Array.from({ length: 12 }, (_, i) => half(pk.anim[o + i])); };
  return (skel, b) => { if (!c) return null; const I = row(skel, b), F = row(pk.skels + c[0], b); return [0, 1, 2].map(i => [0, 1, 2, 3].map(j => F[i * 4] * I[j] + F[i * 4 + 1] * I[4 + j] + F[i * 4 + 2] * I[8 + j] + (j === 3 ? F[i * 4 + 3] : 0))); }; };
// the gear (gear.js) behind his own corners: it takes a spot of his coat on the page, only to have one that is not a hole; its colour is the shader's
function hangOn(out, idx, kit, first, A, main) {
  const { position: X, normal: Q, uv: U, bi: B, bw: W, misc: I, rest: R } = out.attributes, q = v => Math.max(-32767, Math.min(32767, Math.round(v / 4 * 32767))); let coat = 0; for (let i = 0; i < A.position.count; i++) if (main(A.bi.array, A.bw.array, i) === 1) { coat = i; break; }
  const stoop = (Math.max(0, A.rest.array[3]) / 32767 * 16) % 1, skel = A.misc.array[0] & 15;
  for (let i = 0; i < kit.n; i++) { const o = first + i; X.array.set(kit.pos[i], o * 3); Q.array.set(kit.nor[i], o * 3); U.array[o * 2] = A.uv.array[coat * 2]; U.array[o * 2 + 1] = A.uv.array[coat * 2 + 1]; B.array.set([kit.bi[i][0], kit.bi[i][1], 0, 0], o * 4); W.array.set([kit.bw[i][0], kit.bw[i][1], 0, 0], o * 4); I.array.set([skel + 16 * kit.K[i], 0, kit.race + 4 * kit.S[i], Math.round(60 * kit.D[i])], o * 4); R.array.set([q(kit.rest[i][0]), q(kit.rest[i][1]), q(kit.rest[i][2]), Math.round((kit.H[i] + stoop) / 16 * 32767)], o * 4); }
  for (const i of kit.I) idx.push(first + i);
}
// a shield: a flat piece, broader than a hand's length both ways, that hangs on the left hand or forearm
function shields(g, ix, main, free) {
  const A = g.attributes, P = A.rest.array, X = A.position.array, b = A.bi.array, w = A.bw.array, mi = A.misc.array, n = free, up = Int32Array.from({ length: n }, (_, i) => i), of = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const left = new Uint8Array(n), known = new Map(); for (let i = 0; i < n; i++) { const p = main(b, w, i); if (mi[i * 4] > 15 || (p !== 10 && p !== 11 && p !== 17)) continue; left[i] = 1; const k = X[i * 3].toFixed(4) + X[i * 3 + 1].toFixed(4) + X[i * 3 + 2].toFixed(4), j = known.get(k); if (j == null) known.set(k, i); else up[of(i)] = of(j); }
  for (let t = 0; t < ix.length; t += 3) if (left[ix[t]] && left[ix[t + 1]] && left[ix[t + 2]]) { up[of(ix[t])] = of(ix[t + 1]); up[of(ix[t + 2])] = of(ix[t + 1]); }
  const all = new Map(); for (let i = 0; i < n; i++) if (left[i]) { const k = of(i); if (!all.has(k)) all.set(k, []); all.get(k).push(i); }
  const M = 4 / 32767, put = v => Math.max(-32767, Math.min(32767, Math.round(v / M)));
  for (const l of all.values()) {
    if (l.length < 12) continue; const c = [0, 0, 0]; for (const i of l) for (let k = 0; k < 3; k++) c[k] += P[i * 4 + k] * M / l.length;
    // (the way it is thinnest: the least of the three axes of how its corners are spread)
    const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], E = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; for (const i of l) for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) S[r][q] += (P[i * 4 + r] * M - c[r]) * (P[i * 4 + q] * M - c[q]);
    for (let round = 0; round < 12; round++) for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) { if (Math.abs(S[p][q]) < 1e-9) continue; const th = 0.5 * Math.atan2(2 * S[p][q], S[q][q] - S[p][p]), co = Math.cos(th), si = Math.sin(th); for (let k = 0; k < 3; k++) { const x = S[k][p], y = S[k][q]; S[k][p] = co * x - si * y; S[k][q] = si * x + co * y; } for (let k = 0; k < 3; k++) { const x = S[p][k], y = S[q][k]; S[p][k] = co * x - si * y; S[q][k] = si * x + co * y; } for (let k = 0; k < 3; k++) { const x = E[k][p], y = E[k][q]; E[k][p] = co * x - si * y; E[k][q] = si * x + co * y; } }
    const thin = [0, 1, 2].sort((x, y) => S[x][x] - S[y][y])[0], N = [E[0][thin], E[1][thin], E[2][thin]]; if (Math.abs(N[1]) > 0.86) continue;
    const U = [-N[0] * N[1], 1 - N[1] * N[1], -N[2] * N[1]], ul = Math.hypot(...U); for (let k = 0; k < 3; k++) U[k] /= ul; const R = [U[1] * N[2] - U[2] * N[1], U[2] * N[0] - U[0] * N[2], U[0] * N[1] - U[1] * N[0]];
    const lo = [9, 9, 9], hi = [-9, -9, -9], at = l.map(i => { const d = [0, 1, 2].map(k => P[i * 4 + k] * M - c[k]), v = [R, U, N].map(a => d[0] * a[0] + d[1] * a[1] + d[2] * a[2]); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); } return v; });
    if (hi[0] - lo[0] < 0.3 || hi[1] - lo[1] < 0.36 || hi[2] - lo[2] > 0.6 * (hi[0] - lo[0])) continue;
    l.forEach((i, q) => { P[i * 4] = put(at[q][0] - (lo[0] + hi[0]) / 2); P[i * 4 + 1] = put(1.12 + at[q][1] - (lo[1] + hi[1]) / 2); P[i * 4 + 2] = put(at[q][2]); mi[i * 4] += 128; }); g.userData.shield = (g.userData.shield || 0) + 1;
    // in the shields of one man in three arrows have stuck (shown with the third of the heads): a shaft and two feathers each, along the way the plank looks there, a little askew
    const mine = new Set(l), sg = N[0] * c[0] + N[2] * c[2] < 0 ? -1 : 1, W = (hi[0] - lo[0]) / 2, H = (hi[1] - lo[1]) / 2, T = []; for (let t = 0; t < ix.length; t += 3) if (mine.has(ix[t]) && mine.has(ix[t + 1]) && mine.has(ix[t + 2])) T.push(t);
    let trim = l[0], far = 0; l.forEach((i, q) => { if (Math.abs(at[q][0]) > far) { far = Math.abs(at[q][0]); trim = i; } });
    for (const [u, v, a, e, len] of [[-0.32, 0.3, 0.2, -0.25, 0.46], [0.28, -0.12, -0.3, 0.1, 0.4], [0.05, 0.62, 0.1, 0.35, 0.5]]) {
      if (free + 14 > A.rest.count) break; const x = u * W, y = 1.12 + v * H, q = (i, k) => P[i * 4 + k] * M; let hit = null;
      for (const t of T) { const i = ix[t], j = ix[t + 1], k = ix[t + 2], ax = q(j, 0) - q(i, 0), ay = q(j, 1) - q(i, 1), bx = q(k, 0) - q(i, 0), by = q(k, 1) - q(i, 1), d = ax * by - ay * bx; if (d * sg < 1e-7) continue; const px = x - q(i, 0), py = y - q(i, 1), f = (px * by - py * bx) / d, h = (ax * py - ay * px) / d; if (f >= -0.01 && h >= -0.01 && f + h <= 1.01) { hit = [i, j, k, 1 - f - h, f, h]; break; } }
      if (!hit) continue; const [i, j, k] = hit, V = i2 => [X[i2 * 3], X[i2 * 3 + 1], X[i2 * 3 + 2]], sub = (o, r) => o.map((z, m) => z - r[m]), cr = (o, r) => [o[1] * r[2] - o[2] * r[1], o[2] * r[0] - o[0] * r[2], o[0] * r[1] - o[1] * r[0]], un = o => { const z = Math.hypot(...o) || 1; return o.map(m => m / z); }, A0 = V(i), size = Math.hypot(...sub(V(j), A0)) / Math.max(1e-6, Math.hypot(q(j, 0) - q(i, 0), q(j, 1) - q(i, 1), q(j, 2) - q(i, 2))); // (size: the model's own measure for a metre)
      const at0 = A0.map((z, m) => z * hit[3] + V(j)[m] * hit[4] + V(k)[m] * hit[5]), n0 = un(cr(sub(V(j), A0), sub(V(k), A0))), s0 = un(sub(V(j), A0)), t0 = cr(n0, s0), D = un(n0.map((z, m) => z + s0[m] * a + t0[m] * e)), s1 = un(cr(D, t0)), t1 = cr(D, s1), first = free;
      const vert = (along, r, g2, nr) => { const o = free++; for (let m = 0; m < 3; m++) { X[o * 3 + m] = at0[m] + (D[m] * along + s1[m] * r + t1[m] * g2) * size; A.normal.array[o * 3 + m] = nr[m]; } A.uv.array[o * 2] = A.uv.array[trim * 2]; A.uv.array[o * 2 + 1] = A.uv.array[trim * 2 + 1]; for (let m = 0; m < 4; m++) { b[o * 4 + m] = b[i * 4 + m]; w[o * 4 + m] = w[i * 4 + m]; mi[o * 4 + m] = mi[i * 4 + m]; P[o * 4 + m] = P[i * 4 + m]; } mi[o * 4] = (mi[i * 4] & 15) + 48 + 128; P[o * 4 + 2] = put(sg * (1 + along)); P[o * 4] = put(x + r); return o; }; // (a metre before the shield's face: by that the shader knows them, grime.js)
      for (let m = 0; m < 3; m++) { const an = m * 2.0944, co = Math.cos(an) * 0.013, si = Math.sin(an) * 0.013, nr = un(s1.map((z, h) => z * co + t1[h] * si)); vert(-0.04, co, si, nr); vert(len, co, si, nr); }
      for (let m = 0; m < 3; m++) { const o = first + m * 2, r = first + ((m + 1) % 3) * 2; ix.push(o, r, o + 1, r, r + 1, o + 1, o, o + 1, r, r, o + 1, r + 1); }
      for (const [co, si] of [[1, 0], [0, 1]]) { const nr = co ? t1 : s1, o = vert(len - 0.13, -0.022 * co, -0.022 * si, nr); vert(len - 0.13, 0.022 * co, 0.022 * si, nr); vert(len - 0.01, -0.038 * co, -0.038 * si, nr); vert(len - 0.01, 0.038 * co, 0.038 * si, nr); ix.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o, o + 2, o + 1, o + 1, o + 2, o + 3); }
    }
  }
}
// how each of them falls when it dies is measured on its mesh now, a few milliseconds at a time, and not in the middle of a battle
async function warm(pk) { const breath = slices(); try { for (const _ of warmRigs(pk)) await breath(); pk.measured = true; } catch (e) { console.info('next view: measuring the bodies of Age ' + pk.age, e); } }
// where every vertex is as he stands at rest, in metres over the ground he stands on (the meshes are stored in all kinds of spaces, the dwarves'
// a hundredth as large): what lies on him goes by that, mud to his knees and dust on his shoulders, and stays where it is as he moves (grime.js).
// w: how far below his hips a spot hangs as cloth, in sixteenths, and in what is left of each his hunch; below 0 for a beast. In quarters, to fit 16 bits
function atRest(g, d, pk, lean, beast) {
  const P = g.attributes.position.array, bi = g.attributes.bi.array, bw = g.attributes.bw.array, mi = g.attributes.misc.array, n = P.length / 3, out = new Int16Array(n * 4), W = pk.nb * 3, page = pk.page || pk.rows, wide = W * Math.ceil(pk.rows / page), A = pk.anim, half = THREE.DataUtils.fromHalfFloat;
  const row = (r, b) => { const m = [], o = ((r % page) * wide + Math.floor(r / page) * W + b * 3) * 4; for (let i = 0; i < 12; i++) m.push(half(A[o + i])); return m; }, c = pk.clips[(d.style && d.style.idle) || 'idle'], at = c ? pk.skels + c[0] : -1, known = new Map();
  const bone = (k, b) => { const id = k * 256 + b; let m = known.get(id); if (!m) { const I = row(k, b), F = row(at, b); m = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) m.push(F[i * 4] * I[j] + F[i * 4 + 1] * I[4 + j] + F[i * 4 + 2] * I[8 + j] + (j === 3 ? F[i * 4 + 3] : 0)); known.set(id, m); } return m; };
  const put = v => Math.max(-32767, Math.min(32767, Math.round(v / 4 * 32767)));
  // what hangs: skirts, coat tails, capes, a horse's cloth. The packs do not mark them, but they hang on hips or chest (parts.js) well below these (0 .. 15: how far below)
  const K = PARTS[kindOf(d.style)], J = c && K ? p => row(at, K.at[p])[7] : null, hips = J ? J(0) : 0, hang = (part, Y) => !J || !(hips > 0.2) ? 0 : beast ? (part === 0 ? (0.6 * hips - Y) / (0.34 * hips) : 0) : part === 0 || part === 15 ? (0.8 * hips - Y) / (0.52 * hips) : part === 1 ? (hips - Y) / (0.75 * hips) : 0;
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; let X = 0, Y = 0, Z = 0;
    if (at < 0) { X = x; Y = y; Z = z; } else for (let j = 0; j < 4; j++) { const w = bw[i * 4 + j] / 255; if (!w) continue; const m = bone(mi[i * 4], bi[i * 4 + j] & 255); X += w * (m[0] * x + m[1] * y + m[2] * z + m[3]); Y += w * (m[4] * x + m[5] * y + m[6] * z + m[7]); Z += w * (m[8] * x + m[9] * y + m[10] * z + m[11]); }
    out[i * 4] = put(X); out[i * 4 + 1] = put(Y); out[i * 4 + 2] = put(Z); let main = 0; for (let j = 1; j < 4; j++) if (bw[i * 4 + j] > bw[i * 4 + main]) main = j; const h = Math.round(15 * Math.max(0, Math.min(1, hang(bi[i * 4 + main] >> 8, Y))));
    out[i * 4 + 3] = Math.round((beast ? -0.3 - 0.6 * h / 15 : (h + 0.05 + 0.9 * lean) / 16) * 32767); // (the shader takes it apart again)
  }
  return new THREE.BufferAttribute(out, 4, true);
}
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
  const bn = attribute('bi', 'vec4').mul(65535).add(0.5).floor(), part = bn.div(256).floor(), bi = bn.sub(part.mul(256)), bw = attribute('bw', 'vec4'), misc = attribute('misc', 'vec4'), rest = attribute('rest', 'vec4');
  const own = int(misc.x.mul(255).add(0.5)), skel = own.bitAnd(int(15)), rowA = int(iB.y), rowB = int(iB.z), t = iB.w;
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
    const code = max(rest.w, 0).mul(16).toVar(), ln = max(code.fract().sub(0.05), 0).div(1.8).toVar(), sh = clamp(acc.y.sub(0.8).div(0.45), 0, 1).toVar();
    const dd = sh.mul(sh).mul(sh).sub(sh.mul(sh).mul(sh).mul(sh).mul(0.5)).mul(0.45).add(max(acc.y.sub(1.25), 0)).mul(ln).toVar();
    acc.addAssign(vec3(0, dd.mul(-0.3), dd));
    nac.assign(vec3(nac.x, nac.y.sub(nac.z.mul(ln).mul(sh.mul(sh).mul(float(3).sub(sh.mul(2))))), nac.z));
    If(iE.x.greaterThan(0.5), () => { posed(iE.x, part, bw, acc, nac); }); // its own feet, head, tail on top of the clip
    // cloth that hangs swings: a slow wave round the hem, and out before the wind (the dead's lies still)
    const hang = mix(code.floor().div(15), clamp(rest.w.negate().sub(0.3).div(0.6), 0, 1), step(rest.w, -0.25)).mul(step(1, iE.w).oneMinus()).toVar();
    If(hang.greaterThan(0.01), () => {
      const W = windAt(iA.xyz).toVar(), to = rotY(vec3(AIR.dir.x, 0, AIR.dir.y), yaw.negate()), a = time.mul(2.3).add(ph).add(rest.x.mul(38)).add(rest.z.mul(31)).toVar(), b = time.mul(1.45).add(ph.mul(1.7)).add(rest.x.mul(-17)).add(rest.z.mul(23)).toVar(), k = hang.mul(hang).mul(W.mul(0.9).add(0.5)).toVar();
      acc.addAssign(vec3(sin(a).mul(0.024).add(sin(b).mul(0.03)), sin(a.add(1)).mul(0.008), cos(a.mul(0.9)).mul(0.022).add(sin(b.add(2)).mul(0.034))).mul(k).add(to.mul(W).mul(hang.mul(hang)).mul(0.13)));
      nac.addAssign(vec3(cos(a).mul(0.34), 0, sin(a.mul(0.9)).mul(-0.3)).mul(k));
    });
    // no two are built alike: a belly on one man in two, narrow or broad shoulders with the arms further out, an orc's own stoop (gear.js hangs on the same bones and goes with it)
    If(rest.w.greaterThan(-0.25).and(iE.y.greaterThan(0.001)).and(iE.y.lessThan(1)), () => {
      const orc = step(2.5, float(int(misc.z.mul(255).add(0.5)).bitAnd(int(3)))), amp = mix(float(0.5), float(1), orc), on = f => f(part.x).mul(bw.x).add(f(part.y).mul(bw.y)).add(f(part.z).mul(bw.z)).add(f(part.w).mul(bw.w)), Y = rest.y.mul(4).toVar();
      const arms = on(p => step(8.5, p).mul(select(abs(p.sub(15)).lessThan(0.5), float(0), float(1)))).toVar(), trunk = on(p => select(p.lessThan(1.5).or(abs(p.sub(15)).lessThan(0.5)), float(1), float(0))).toVar();
      const fat = max(fract(iE.y.mul(43.3)).sub(0.45), 0).mul(0.72).mul(amp).toVar(), broad = fract(iE.y.mul(29.7)).sub(0.36).mul(0.34).mul(amp).toVar(), belly = trunk.mul(smoothstep(0.68, 0.98, Y)).mul(smoothstep(1.46, 1.12, Y)).mul(fat).toVar();
      acc.x.mulAssign(belly.add(broad.mul(arms.add(trunk.mul(smoothstep(1.12, 1.4, Y))))).add(1)); acc.x.addAssign(arms.mul(fat).mul(0.16).mul(rest.x.sign())); acc.z.mulAssign(belly.mul(select(acc.z.greaterThan(0), float(1.5), float(0.7))).add(1));
      const bow = fract(iE.y.mul(71.9)).toVar(), st2 = clamp(acc.y.sub(0.85).div(0.5), 0, 1).mul(max(acc.y.sub(0.85), 0)).mul(bow.mul(bow).mul(0.3).mul(orc)).toVar(); acc.z.addAssign(st2); acc.y.addAssign(st2.mul(-0.4));
    });
    // each man stands a little otherwise: the trunk with head and arms turned a few degrees against his legs, the head a little more (who fell lies as he fell)
    If(rest.w.greaterThan(-0.25).and(iE.w.lessThan(1)).and(iE.y.greaterThan(0.001)), () => {
      const over = p => max(step(0.5, p).mul(step(p, 2.5)), step(8.5, p)).mul(select(abs(p.sub(15)).lessThan(0.5), float(0.5), float(1))), k = over(part.x).mul(bw.x).add(over(part.y).mul(bw.y)).add(over(part.z).mul(bw.z)).add(over(part.w).mul(bw.w)), hd = step(abs(part.x.sub(2)), 0.5).mul(bw.x);
      const tw = fract(iE.y.mul(61.3)).sub(0.5).mul(k.mul(0.42)).add(fract(iE.y.mul(23.9)).sub(0.5).mul(hd.mul(0.7))).toVar(); acc.assign(rotY(acc, tw)); nac.assign(rotY(nac, tw));
    });
    // the head he wears (manyHeads): of three, one is his; the other two are drawn as a point
    const which = int(iE.y.greaterThan(1).select(float(0), fract(iE.y.mul(37.7)).mul(3).floor())), off = own.shiftRight(int(4)).bitAnd(int(7)).shiftRight(which).bitAnd(int(1)); acc.assign(select(off.equal(int(1)), vec3(0, 1.2, 0), acc));
    const p = rotZ(vec3(acc.x.mul(iD.y), acc.y.mul(iD.x), acc.z.mul(iD.y)), iD.w);
    normalLocal.assign(rotY(rotZ(nac, iD.w), yaw).normalize());
    return rotY(p, yaw).mul(iB.x).add(iA.xyz);
  })();
  const tex = texture(atlas, uv()), afar = smoothstep(120, 420, length(cameraPosition.sub(positionWorld))).toVar(), page = tex.sample(uv()).bias(afar.mul(1.15)); let base = page.rgb; // (from afar a man is a few broad shapes: the small ones on his page melt into them)
  const sort = mod(floor(misc.z.mul(255).add(0.5)), 128).toVar(), people = mod(sort, 4).toVar(), kit = floor(sort.div(4)).toVar(); base = mix(base, gearColor(kit), step(0.5, kit));
  if (o.fire) base = mix(base, fireLight(base), misc.w.greaterThan(0.46).select(float(1), float(0))); // (what glows on a race of smiths, rig.js)
  m.opacityNode = page.a; m.alphaTest = 0.5; // hair and beards are cards with holes
  const ch = iD.z, isKit = step(0.5, kit), gl = misc.w.mul(isKit.oneMinus()), pleat = misc.w.mul(isKit).mul(255 / 60).clamp(0, 1), beast = step(rest.w, -0.25), mine = varying(vec4(iE.y, iE.w, beast.add(mix(max(rest.w, 0).mul(16).floor().div(15), clamp(rest.w.negate().sub(0.3).div(0.6), 0, 1), beast).mul(0.9)), select(iE.z.lessThan(0.5).and(iE.y.greaterThan(0)), lensFade(iA.xyz), float(1))), 'vMine'), mudc = varying(mudColor(iE.z), 'vMud');
  const at4 = varying(vec4(rest.xyz.mul(4), select(own.greaterThan(int(127)), float(1), float(0))), 'vRest').toVar(), at = at4.xyz.toVar(); // (where on him, at rest, metres; w: on a shield)
  const lum0 = dot(base, vec3(0.299, 0.587, 0.114)), dyed = clothed({ c: base, q: at, seed: mine.x, people, kit, age: o.age || 1, beast: step(0.95, mine.z), shield: at4.w }).toVar(), lum = mix(lum0, lum0.mul(0.6).add(0.17), dyed);
  // team colour: per vertex (misc.y), or per texel where the vertex says so (misc.z: the atlas alpha holds it, 1 - 0.45 k, so
  // it stays above the alpha test)
  const team = max(dyed, max(misc.y, misc.z.greaterThan(0.5).select(clamp(float(1).sub(page.a).div(0.45), 0, 1), float(0)))), tc = iC.xyz.mul(lum.mul(1.5).add(o.team || 0.3)); // (o.team: a race whose blue is painted deep, on crystal, takes a brighter one)
  const up = o.glass ? positionWorld.y.sub(iA.y).div(iB.x.mul(1.5)) : null; const own0 = base; if (o.glass) base = glassPaint(o.glass, base, lum, up); // (armour of cut crystal, rig.js)
  const loose = mine.z.sub(step(0.95, mine.z)).div(0.9).clamp(0, 1), rag = sin(at.x.mul(31).add(mine.x.mul(40))).mul(0.5).add(sin(at.x.mul(73).add(at.y.mul(9)).add(mine.x.mul(90))).mul(0.32)).add(sin(at.x.mul(151)).mul(0.14)), torn = step(abs(kit.sub(3)), 0.5).mul(step(float(1), loose.add(rag.mul(mix(float(0.05), float(0.3), step(2.5, people)))).add(mix(float(-0.02), float(0.16), step(2.5, people))))); // (the hem of a cloak is frayed, an orc's hangs in rags)
  m.opacityNode = thinned(page.a, mine.w).mul(torn.oneMinus());
  // his own shade of everything, and what the war left on him (grime.js); what glows by itself stays as it is
  const giant = step(18, iB.x).toVar(), finer = giant.mul(1.1).add(1).toVar(), lay = laidOn(at.mul(finer), cross(dFdx(at), dFdy(at)), stuff()), off = mine.x.mul(7.3), grey = c => sqrt(dot(c, vec3(0.299, 0.587, 0.114))), drawn = b => grey(tex.sample(uv()).bias(float(b)).rgb), sharp = drawn(-0.5).toVar(), softly = tex.sample(uv()).bias(float(2.4)).rgb.toVar(); // (the small page lies on him as he stands at rest, and goes with him as he moves; w: on a shield)
  const px = length(dFdx(at)).toVar(), close = { s: lay(0.9, 0.9, off).toVar(), soft: lay(0.9, 0.9, off, 2.6).toVar(), wide: lay(1.7, 1.7, off.mul(1.9), 1.5).toVar(), line: sharp.sub(grey(softly)).mul(step(0.005, mine.x)).toVar(), px, shield: smoothstep(0.4, 0.6, at4.w).toVar(), crisp: smoothstep(0.02, 0.007, px).mul(0.85).add(0.15).toVar() }; // (crisp: 1 from right in front of him; where a pixel covers a finger's breadth the weave would be sand all over him)
  const hung = isKit.mul(step(0.5, abs(kit.sub(2)))).toVar(), stone = giant.mul(hung.oneMinus()).toVar(), plates = max(step(0.95, mine.z), giant).mul(hung.oneMinus()).toVar(), faces = normalize(cross(dFdx(at), dFdy(at))).toVar(), S = o.scrap ? scrapped({ page: base, team, side: iC.xyz, q: at.mul(finer), N: faces, n: mine.x.fract(), px: px.mul(finer), s: close.s, wide: close.wide, line: close.line, beast: plates, tall: giant.mul(plates).div(finer), hurt: min(mine.y, 1), gl, now: time }) : null; // (the orcs' plates, on a beast or a giant: scrap.js; hung: what gear.js hung on him, cloth, fur and bone: no plate and no stone)
  const sack = o.scrap ? sackcloth(at.mul(finer), faces, iC.xyz, mine.x.fract(), close.s, close.wide, px.mul(finer), loose).toVar() : null, sacked = step(abs(kit.sub(3)), 0.5).mul(mix(float(0.55), float(1), max(giant, step(1, mine.x)))).toVar(); // (their cloth: coarse, dirty, patched; a leader's and a giant's all of it, a common man's in half)
  const D = o.forge ? forged({ page: base, team, side: iC.xyz, q: at, N: faces, n: mine.x.fract(), px, s: close.s, wide: close.wide, line: close.line, soft: softly, giant: stone, now: time }) : null, mans = S ? S.team.mul(0.8) : D ? team.mul(stone.oneMinus()).mul(0.8) : team.mul(0.8), dressed = mix(S ? S.c : D ? D.c : base, tc, mans); // (the dwarves' stone, iron and fire: forged.js)
  const G = grime({ c: dressed, team: mans, q: at, seed: mine.x, mud: mudc, hurt: mine.y, fur: step(0.95, mine.z), people, kit, side: iC.xyz, hang: mine.z.sub(step(0.95, mine.z)).div(0.9).clamp(0, 1), near: close }), plain = clamp(float(1).sub(gl.mul(4)), 0, 1).mul(1 - (o.glass || 0)).toVar();
  const L = o.crystal ? living({ page: own0, team, side: iC.xyz, q: at, n: mine.x.fract(), up: at.y.div(2), px, s: close.s, wide: close.wide, line: close.line, edge: sharp.sub(drawn(1)), now: time, whole: float(o.glass === 1 ? 1 : 0), rooted: float(o.glass === 1 ? 1 : 0), crown: float(o.glass === 1 ? 1 : 0) }) : null; // (the elves' crystal: living.js. In the last Age they are grown of it, before that they wear it: what their page has in mint and violet)
  const cut = L ? (o.glass === 1 ? float(1) : max(smoothstep(0.02, 0.13, min(own0.g, own0.b.mul(1.2)).sub(own0.r)), smoothstep(0.04, 0.14, min(own0.b, own0.r.mul(1.7)).sub(own0.g.mul(1.2)))).mul(team.oneMinus()).mul(step(0.5, kit).oneMinus())).toVar() : null, worked = mix(dressed, G.c, D ? plain.mul(stone.mul(D.k).mul(G.dirty.mul(0.8).oneMinus()).oneMinus()).mul(D.fire.oneMinus()) : plain), painted = sack ? mix(worked, mix(sack.xyz, G.c, G.dirty.mul(0.8)), sacked) : worked;
  const c0 = (L ? mix(painted, mix(L.c, mudc, G.dirty.mul(0.85)), cut) : painted).mul(pleat.mul(pleat.mul(0.35).add(0.45)).oneMinus()).toVar(); // (the depth of a cloak's folds and its inside lie in the shade: gear.js)
  const cu = unitPaint(c0, iC.xyz, ch, wornTop()), c1 = mix(cu, cu.mul(0.16).add(vec3(0.012, 0.01, 0.008)), ch);
  const seen = seenAt(positionWorld);
  // a flame lights itself, flickering
  // (a glow of 0.3 .. 0.45 is a crystal's: it shines deep in its own colour, and breathes, slowly, instead of flickering)
  const calm = gl.greaterThan(0.25).and(gl.lessThan(0.46)), breathe = sin(time.mul(2.1).add(iA.x.mul(0.21)).add(iA.z.mul(0.17))).mul(0.2).add(1.15);
  const flick = calm.select(breathe, sin(time.mul(23).add(iA.x.mul(0.31))).mul(0.12).add(sin(time.mul(37).add(iA.z.mul(0.23))).mul(0.06)).add(0.9));
  m.colorNode = fogged(calm.select(c1.mul(0.35), c1), seen);
  // a blow taken: for a tenth of a second a thin bright line runs along his outline, and no more (2026-12-27: "the attacker burns to a cream cut-out": a man lit up whole lost his shape and his side)
  const rim = float(1).sub(abs(normalView.z)), blink = smoothstep(0.12, 0.6, iC.w), lit = vec3(1, 0.82, 0.58).mul(pow(rim, 3.2).mul(0.85)).mul(AIR.lit.mul(0.8).add(0.2)).mul(blink);
  // (what burns or glows keeps its colour: as much light as its hue can bear without going white, and only its edge blazes)
  const top = max(c0.r, max(c0.g, c0.b)), ember = pow(c0.div(top.add(0.02)), vec3(1.7)).mul(clamp(top.mul(1.3), 0, 0.62)).mul(rim.mul(rim).mul(1.3).add(0.75));
  const alive = float(1).sub(ch).mul(step(1, mine.y).mul(-0.82).add(1)).mul(seen.mul(0.7).add(0.3)), shine = (S ? calm.select(S.glow, ember.mul(gl).mul(2.2)) : D ? mix(calm.select(gemLight(c0, dot(c0, vec3(0.299, 0.587, 0.114))).mul(0.62), ember).mul(gl).mul(2.2), D.glow, max(D.fire, stone)) : calm.select(gemLight(c0, dot(c0, vec3(0.299, 0.587, 0.114))).mul(0.62), ember).mul(gl).mul(2.2)).mul(flick);
  const halo = lit.add(unitEdge(iC.xyz, ch).mul(seen)); m.emissiveNode = halo.add(shine.mul(alive));
  if (L && o.glass === 1) m.emissiveNode = halo.add(L.glow.mul(gl.mul(1.6).add(0.8)).mul(G.dirty.mul(0.8).oneMinus()).mul(alive));
  else if (o.glass) m.emissiveNode = m.emissiveNode.add(glassLight(o.glass, c0, lum, up, team, iC.xyz).mul(float(1).sub(ch)).mul(seen.mul(0.7).add(0.3)));
  if (L && o.glass !== 1) m.emissiveNode = mix(m.emissiveNode, halo.add(L.glow.mul(alive)), cut);
  m.roughnessNode = mix(float(0.82 - 0.62 * (o.glass || 0)), S ? mix(G.rough, S.rough, S.k.mul(plates)) : D ? mix(G.rough, D.rough, D.k.mul(max(stone, D.fire))) : G.rough, plain); if (S) m.roughnessNode = mix(m.roughnessNode, float(0.14), S.serum); if (L) m.roughnessNode = mix(m.roughnessNode, L.rough, cut);
  m.metalnessNode = float(0); m.sober = !o.glass; m.steel = (S ? max(G.steel, S.steel.mul(G.dirty.oneMinus())) : D ? mix(max(G.steel, D.steel.mul(G.dirty.oneMinus())), D.steel.mul(G.dirty.oneMinus()), D.k.mul(stone)) : G.steel).mul(plain).mul(ch.oneMinus()); m.side = iC.xyz; m.hero = step(1, mine.x); m.flesh = G.flesh.mul(ch.oneMinus()); m.edge = step(1, mine.y).mul(-0.8).add(1).mul(1.25); m.drinks = 0.75; m.sheen = 0.5; // (the dead do not stand out; in the rain he is soaked: dark, and he shines)
  const N1 = bumped((S ? mix(G.high.add(S.high.div(finer)), sack.w.div(finer), sacked) : D ? G.high.mul(stone.mul(0.7).oneMinus()).add(D.high) : G.high).mul(plain), normalize(paintRelief(tex, uv(), normalView, 0.28)), iB.x); m.normalNode = normalize((D ? leant(normalize(N1), D.hx, D.hy, iB.x) : N1).add(G.bend.mul(plain))); // (seams, straps, plates and folds catch the light)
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
function begin(r, S, slot) { const dice = rng(((r.o && r.o.id) || 1e6 + ++strays) * 2 + (slot === 'sm' ? 1 : 0)); return { clip: S.idle, t: dice() * 3, prev: null, fade: 0, atk: -1, gait: null, ph: dice(), new: true, dice, pace: 0.78 + 0.46 * dice(), long: 0.92 + 0.16 * dice() }; } // (pace, long: how fast he breathes and shifts his weight, how long his steps are: no two of a troop stay in step)
// st: { moving, walk (really going somewhere, not nudged by the crowd), dead, go (sim px it went forward since the last picture; backing
// off: negative), spd (sim px per second, evened out) }; pxm: sim px per metre of this model along the way it faces
// slot: the state's key on r ('sa' for the soldier, 'sm' for a rider's mount)
export function animate(r, model, st, dt, clock, pxm, slot = 'sa') {
  const pk = model.pk, C = pk.clips, S = model.style, a = r[slot] || (r[slot] = begin(r, S, slot));
  if (slot === 'sa' && r.saAtk) { a.ac = pickBlow(pk, S, a, r.saAtk === 2); a.atk = strikeFrom(pk, a.ac, r.saAtk === 2); r.saAtk = false; }
  const AT = a.ac || S.attack, hb = slot === 'sa' && !model.beast && !model.mount && !st.dead && !st.moving && /chop|slice|stab|slash|bash|block/i.test(AT || '') ? beatOf(pk, AT) : 0, HOLD = hb ? 0.3 : 0; // this blow's clip (a style may have several; hb, HOLD: a blow is held for a moment where it has landed, at its widest: fray.js)
  // a blow taken while standing (not striking, walking or riding) jolts the body: the library's flinch, at most once a second
  const pre = S.pre || '';
  if (a.hitCool > 0) a.hitCool -= dt;
  // (a beast has its own flinch, S.hit, or none)
  const hit1 = model.beast ? S.hit : pre + 'hit';
  if (st.hurt && slot === 'sa' && !model.mount && !st.dead && !st.moving && a.atk < 0 && !(a.hitCool > 0) && C[hit1]) {
    a.hit = 0; a.hitCool = model.beast ? 2 : 1.1; a.hc = model.beast ? hit1 : pre + (C[pre + 'hit2'] && a.dice() < 0.5 ? 'hit2' : 'hit'); // struck in the chest or the head
  }
  const HIT = a.hc || hit1;
  a.since = (a.since != null ? a.since : 99) + dt; if (a.atk >= 0) { a.since = 0; a.guard = null; }
  // under way again: a blow already dealt, or a flinch, does not hold the legs still while the body goes on
  if (st.walk) { if (a.atk >= 0 && a.atk > strikeFrom(pk, AT) + LEAD + 0.12) a.atk = -1; a.hit = -1; }
  let want = S.ready && a.since < 3.5 && C[S.ready] ? S.ready : S.idle; // fighting: the ready stance (an archer's bow held drawn)
  // a soldier falls one of three ways (crumpling to either side, or thrown back off the feet), picked once; a mount has its own
  if (st.dead) want = a.dc || (a.dc = pickDeath(pk, S, model, pre, a.dice));
  else if (a.atk >= 0 && a.atk < clipDur(pk, AT) + HOLD) want = AT;
  else if (a.hit >= 0 && a.hit < clipDur(pk, HIT)) want = HIT;
  else if (st.moving) want = moveClip(pk, S, a, pxm ? (st.spd || 0) / pxm : 0);
  if (a.hit >= 0) { a.hit += dt; if (a.hit > clipDur(pk, HIT) || want !== HIT) a.hit = -1; }
  // who stands and waits does not stand like his neighbour: now and then one lifts his weapon over his head, shouts, and lets it sink again (raisedOf; a.cry: seconds into it, below 0 until the next)
  let up = null;
  if (slot === 'sa' && !model.beast && !model.mount && !st.dead && !st.moving && a.atk < 0 && !(a.hit >= 0)) {
    const lead = r.o && r.o.def && r.o.def.commander; a.cry = a.cry == null ? -a.dice() * 8 : a.cry + dt; if (a.cry > CRY) a.cry = lead ? -0.6 - a.dice() * 1.5 : -3 - a.dice() * 8; // (who leads has it up most of the time)
    if (a.cry >= 0 && (up = raisedOf(model))) want = up[0];
  } else if (!(a.cry < 0)) a.cry = -2 - a.dice() * 8;
  // between two blows, as long as the fight goes on, three men in four keep their weapon up over the shoulder, ready to strike ("hardly anyone striking: wide weapon poses", 2026-12-27)
  let guard = null; if (slot === 'sa' && !up && !S.ready && a.since > 0 && a.since < 3 && !model.beast && !model.mount && !st.dead && !st.moving && a.atk < 0 && !(a.hit >= 0)) { if (a.guard == null) a.guard = a.dice(); if (a.guard < 0.75 && (guard = raisedOf(model))) want = guard[0]; }
  // setting off: the first step is a half one, with the foot that is free (st.lead: steps.js)
  if (st.lead != null && want !== a.clip && C[want][8] && !C[a.clip][8]) { const q = C[want][8]; a.ph = (q.s + (1 - q.s) * (st.go < 0 ? 0.62 : 0.38) - q.ph[st.lead] + 2) % 1; }
  if (want !== a.clip || (a.again && want === AT)) { a.from = strides(model, C[a.clip]) ? a.clip : null; a.prev = clipRows(pk, a.clip, a.t); a.fade = a.new ? 0 : want === AT || want === HIT ? FADE_STRIKE : FADE; a.fade0 = a.fade; a.clip = want; a.t = want === AT ? a.atk : 0; }
  a.again = a.new = false; // (new: it was not there in the picture before)
  if (a.atk >= 0) { a.atk += dt; if (a.atk > clipDur(pk, AT) + 0.05 + HOLD) a.atk = -1; }
  const c = C[want], stride = strides(model, c);
  if (up) { const k = Math.min(1, a.cry / 0.38, (CRY - a.cry) / 0.5); a.t = up[1] * (k * k * (3 - 2 * k)) * (1 - 0.06 * Math.max(0, Math.sin(a.cry * 11))); } // (up, held with a shake, down)
  else if (guard) a.t = guard[1] * (0.8 + a.guard * 0.24 + 0.05 * Math.sin(clock * 2.6 + a.guard * 40)); // (it sways as he looks for an opening)
  else if (want === AT) { const t = Math.max(0, a.atk), h = hb + 0.02; a.t = !HOLD || t < h ? t : t < h + HOLD ? h + (t - h) * 0.1 : t - HOLD * 0.9; } // a new blow mid-swing starts the swing again
  else if (want === HIT) a.t = Math.max(0, a.hit);
  else if (stride && st.go != null && pxm) { a.k = (st.own ? 1 + (stepLength(a, model, c, (st.spd || 0) / pxm, st.steep || 0, dt) - 1) * st.own : 1) * (slot === 'sa' && !model.beast ? a.long : 1); a.per = pxm * stride * a.k; a.ph = (a.ph + st.go / a.per + 1) % 1; a.t = a.ph * c[2]; } // feet keep pace with the ground (per: sim px a loop)
  else a.t += c[3] && slot === 'sa' && !model.fly && !model.mount ? dt * a.pace : dt;
  const cur = clipRows(pk, a.clip, a.t);
  if (a.fade > 0) {
    if (a.from && stride) a.prev = clipRows(pk, a.from, a.ph * C[a.from][2]); // (one gait into another: both go on stepping)
    a.fade = Math.max(0, a.fade - dt); const k = a.fade / (a.fade0 || FADE); return [cur[0], a.prev[0], k];
  }
  return cur;
}
// the clip in which he swings his weapon highest before he strikes, and when (s): [name, time]; null: he has none that goes over his head, or he shoots (a rifle swung like an axe looks silly)
const CRY = 2.3, RAISED = new WeakMap();
function raisedOf(model) {
  let q = RAISED.get(model); if (q !== undefined) return q; q = null; const pk = model.pk, S = model.style, pre = S.pre || '';
  if ((model.kind === 'man' || model.kind === 'dwarf') && /chop|slice|stab|slash|swing/i.test(S.attack || '')) for (const n of [S.mv === 'sh' ? 'shChop' : /kk2h/.test(S.attack) ? 'kk2hChop' : 'chop', 'chop']) {
    const name = pk.clips[pre + n] ? pre + n : n, c = pk.clips[name]; if (!c || (pre && !name.startsWith(pre))) continue; let top = 0, at = 0; const end = Math.min(c[1] - 1, Math.round((beatOf(pk, name) || c[2] * 0.4) * (c[4] || pk.fps)));
    for (let i = 0; i <= end; i++) { const y = jointsIn(model, [pk.skels + c[0] + i, pk.skels + c[0] + i, 0])[MAN.handR * 3 + 1]; if (y > top) { top = y; at = i / (c[4] || pk.fps); } }
    if (top > 1.4) { q = [name, at]; break; }
  }
  RAISED.set(model, q); return q;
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
const MORE = { stab: ['stab', 'bash'], D_stab: ['D_stab', 'D_bash'] }; // (spear and shield: now and then he shoves with the shield)
function pickBlow(pk, S, a, shot = false) {
  if (!S) return null; if (shot && S.shot && pk.clips[S.shot]) return S.shot; const alt = S.alt || (S.mv === 'sh' && MORE[S.attack]); if (!alt) return S.attack;
  const list = [S.attack, ...alt].filter(n => pk.clips[n]); if (list.length < 2) return S.attack;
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
