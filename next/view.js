// Lanefront "next" renderer: the battle view. Implements the same View3D interface ui.js already drives (render, onEvent,
// toScreen, pick, zoom, drag, home, fit, gfx...), so the game, its rules and its interface are untouched: the sim owns the
// state, this only draws it. Everything is batched: one draw per model type (units, buildings, trees, debris), animated on
// the GPU from a few numbers per copy (rig.js), so hundreds of soldiers cost a handful of draws.
import * as THREE from 'three/webgpu';
import { createStage, LEVELS } from './stage.js';
import { createPace } from './pace.js';
import { atlasFor, atlasStart, atlasTick, atlasStats } from './atlas.js';
import { rigMaterial, usesPage, Pools, Pool, SQUASH, fogTex, U as RU } from './rig.js';
import { unitGeometry, unitBob, unitScale, raceKey, raceTwin, rootsGeometry } from './units.js';
import { GUN_WI, newLay, layGun, layShot, gunOf, placed } from './gunlay.js';
import { racePack } from './race-packs.js';
import { SKIN, loadSkins, skinFor, animate, startAttack, seatAt, packState, clipRows, beatOf, beatLeft, windUp } from './skins.js';
import * as POSES from './pose.js';
import { createSteps, turned, shuffles } from './steps.js';
import { createSplash } from './splash.js';
import { createPhys } from './phys.js';
import { createFalls } from './falls.js';
import { skinMouths, skinMouth, ventsOf, onSkin, shipMouths, onModel, pick, ownBlow, bladeOf, bladeAt } from './mouths.js';
import { buildingGeometry, scaffoldGeometry, turretGeometry, bannerGeometry, yardOf, ballistaGeometry, HAS_TURRET, NAVY_KEYS, WAR_KEYS } from './buildings.js';
import { BLD, loadBlds, bldModel, hqReady, bldGeometry, bldMaterial, bldExtra, hasGun } from './blds.js';
import { dressOf, dressUp, stoodAt } from './dress.js';
import { leanOf, roofOf } from './yard-town.js';
import { fray } from './fray.js';
import { createFooting } from './footing.js';
import { BIO } from './biomes.js';
import { seaBuildingGeometry, quayGeometry, hasPier, PIER_X, moored, mooredGeometry } from './naval.js';
import { shipModel, shipGeometry, hullLength } from './ships.js';
import { createMachines } from './machines.js';
import { createWorld } from './world.js';
import { FINE, MIRROR, createWakes } from './water.js';
import { createFx, RAMP } from './fx.js';
import { bladesOf, createExhaust, enginesOf, MISSILES } from './exhaust.js';
import { bombModel } from './bombs.js';
import { createVeils } from './veil.js';
import { createSfx } from './sfx.js';
import { AIR } from './air.js';
import { createStorm } from './storm.js';
import { createRain } from './rain.js';
import { createShapes } from './shapes.js';
import { MARK, createMarks } from './marks.js';
import { createImpact } from './impact.js';
import { CASTERS, createFirecasts } from './firecast.js';
import { createStormSfx } from './storm-sfx.js';
import { createLowFog } from './mist.js';
import { LARGE } from './toon.js';
import { crowd } from './crowd.js';
import { createRings } from './rings.js';
import { createUnderwing } from './underwing.js';
import { createAloft, heightOf } from './aloft.js';
import { LANDS, MUD, mudOf, newLook } from './grime.js';
import { createStandards } from './standards.js';
import { createStrewn } from './strewn.js';
import { createFront } from './front.js';
import { createBlows } from './blows.js';
import { HEARTH, createHearth, hearthAt } from './hearth.js';
import { ACTOR, GLOW } from './light.js';
import { createCounterfire } from './counterfire.js';
import { createBreakup, WALLS } from './breakup.js';
import { createLively } from './lively.js';
import { createShots, SHOT_MODELS } from './shots.js';
import { Kit, F, M, P, col } from './kit.js';
import { abs, attribute, cameraPosition, dot, mix, normalize, normalWorld, positionWorld, smoothstep, vec3, vec4 } from 'three/tsl';

const HALF = Math.PI / 2, TAU = Math.PI * 2;
const TEAM = [[0.05, 0.2, 0.72], [0.72, 0.06, 0.035]]; // linear: a clear blue and a clear red once lit and tone-mapped
const HOME_GLOW = [1, 0.3, 0.03]; // the ember-orange ring under a unit fighting for its home (sim homeTick); a selection's ring is yellow
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const wrap = a => a > Math.PI || a < -Math.PI ? a - TAU * Math.round(a / TAU) : a; // (in one step: a loop never came back from a clock that had jumped)
const SAVE_KEY = 'lf.gfx';
const ALT = 1.4; // the view's height per sim altitude unit (aircraft), as the classic view

export async function createView(host, overlay, S, opt = {}) {
  const TR = S.Terrain || window.LanefrontTerrain;
  let saved = {}; try { saved = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}') || {}; } catch (e) { saved = {}; }
  const st = await createStage(host, { before: overlay, level: saved.level != null ? saved.level : 3, forceWebGL: opt.forceWebGL, storm: true, quiet: true, onLost: info => { dead = true; if (opt.onLost) opt.onLost(info); } });
  let dead = false;
  const { scene, camera, renderer } = st;
  overlay.style.background = 'transparent';
  // the graphics chip: a browser drawing on the processor (SwiftShader, llvmpipe) starts at the lowest level
  const GPU = { name: '', soft: false };
  try {
    if (st.backend === 'WebGPU') { const ad = renderer.backend.adapter, inf = ad && (ad.info || (ad.requestAdapterInfo && await ad.requestAdapterInfo())); GPU.name = inf ? [inf.vendor, inf.architecture, inf.description].filter(Boolean).join(' ') : 'WebGPU'; }
    else { const gl = renderer.backend.gl, ext = gl && gl.getExtension('WEBGL_debug_renderer_info'); GPU.name = gl ? String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '') : ''; }
  } catch (e) { /* unknown */ }
  GPU.soft = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(GPU.name);
  // a first guess for Auto, that finds the level by itself (pace.js): a graphics chip that is part of the processor starts lower
  GPU.small = /intel(?!.*(arc|hpg))|radeon(\(tm\))? (graphics|vega)|vega \d+ graphics|gcn|adreno|qualcomm|mali|powervr|img-tec|\barm\b/i.test(GPU.name);
  let level = saved.level != null ? saved.level : GPU.soft ? 0 : GPU.small ? 1 : 3, auto = saved.auto != null ? !!saved.auto : true;
  st.setLevel(level); atlasStart(level, renderer);

  // ---------------------------------------------------------------- materials, pools, world, effects
  const mat = { inf: rigMaterial({ bob: 0.35, unit: true }), cav: rigMaterial({ bob: 0.7, unit: true }), still: rigMaterial({}) };
  const pools = { inf: new Pools(scene, mat.inf), cav: new Pools(scene, mat.cav), still: new Pools(scene, mat.still), fly: new Pools(scene, mat.still, { shadow: true }) };
  // real soldier models (skins.js): loaded in the background; units without one keep their low-poly model
  pools.skin = new Pools(scene, null);
  // one pack per Age (skins.json, then skins-a2.json ... skins-a5.json), one at a time so a later one never slows the first:
  // Age 2 as soon as Age 1 is in, Age N once any player has reached Age N-1 (the Age being played first when several are due).
  // A pack that is missing fails quietly: its units keep their low-poly models.
  // A race's own pack for an Age (race-packs.js) comes right after that Age's shared one, for the races in the match.
  const skinUrl = (age, race) => new URL('../assets/next/' + (race ? 'skins-a' + age + '-' + race : age === 1 ? 'skins' : 'skins-a' + age) + '.json', import.meta.url).href;
  const racesOf = (g) => new Set(((g && g.players) || []).filter(Boolean).map(P => raceKey(P.race)));
  const skinQ = { busy: false, want: new Set(), off: opt.skins === false };
  const maxAgeOf = (g) => { let m = 1; for (const P of (g && g.players) || []) if (P && P.age > m) m = P.age; return m; };
  function nextSkinPack(maxAge) {
    if (skinQ.off || skinQ.busy) return;
    const due = []; for (let n = 2; n <= 5; n++) if (!packState(n) && (skinQ.want.has(n) || (packState(1) && maxAge >= n - 1))) due.push([n]);
    for (const race of racesOf(game)) for (let n = 1; n <= 5; n++) if (racePack('skins', n, race) && packState(n) === 'ready' && !packState(n, race)) due.push([n, race]);
    if (!due.length) return;
    due.sort(([a, r], [b, q]) => (b === maxAge) - (a === maxAge) || (skinQ.want.has(b) - skinQ.want.has(a)) || !!q - !!r || b - a); // the Age in play first
    const [n, race] = due[0]; skinQ.busy = true; loadSkins(skinUrl(n, race), n, race).finally(() => { skinQ.busy = false; nextSkinPack(maxAge); });
  }
  // (a view that takes over from one whose graphics device was lost finds the packs in memory and does not load them again)
  if (!skinQ.off && !/ready|loading/.test(packState(1))) { skinQ.busy = true; loadSkins(skinUrl(1), 1).finally(() => { skinQ.busy = false; nextSkinPack(maxAgeOf(game)); }); }
  pools.ghost = new Pools(scene, null, { shadow: false, receive: false, order: 6 }); // the building being placed, see-through (drawGhost)
  // real building models (blds.js): the same, for the buildings
  if (opt.blds !== false && !BLD.ready && !BLD.loading) loadBlds(new URL('../assets/next/blds.json', import.meta.url).href);
  const SKIN_S = 7.2; // sim pixels per metre: a 1.8 m soldier stands 13 px, like the low-poly ones
  // From where a battle is watched soldiers are drawn larger than life (off: 0 close up, 1 from there on): at their true size they stood 28
  // pixels tall on a 1920 screen, in Legion TD 2 four times that (GEP's comparison, 2026-12-26). Only the picture: where they stand, how
  // close they come and what hits them is the sim's. Vehicles fill their ground already and grow a little; ships and planes do not
  const LARGER = { inf: 0.95, hinf: 0.8, cav: 0.62, veh: 0.3, arm: 0.18, ring: 0.4 };
  let off = 0, apart = 0; // (apart: from half way there on they already make a little room for each other, still at their true size: crowd.js)
  const larger = d => d.sea || d.plane ? 1 : 1 + (LARGER[d.cls] || 0) * off / Math.max(1, unitScale(d));
  const drawnScale = d => unitScale(d) * larger(d);
  // near soldiers get the full model, far ones (or every one on the two lowest graphics levels) the light copy
  const SKIN_FAR2 = 460 * 460;
  const skinPool = (mdl, x, y, z) => {
    const cp = camera.position, dx = x - cp.x, dy = y - cp.y, dz = z - cp.z;
    if (level <= 1 || dx * dx + dy * dy + dz * dz > SKIN_FAR2) mdl = mdl.far || mdl;
    return pools.skin.had(mdl) || pools.skin.keep(mdl, 's:' + mdl.pool, () => ({ geo: mdl.drawn || mdl.geo, mat: mdl.pk.mat })); // (per pack: a model key may repeat in another pack)
  };
  // Feet, legs, body, head and tail of their own for those near enough to see it (steps.js). ownShare: how much of it a body of size s (against a
  // soldier) at a spot gets: 1 to where a soldier is some 28 pixels tall, none a little further out, outside the picture (nor its shadow in it) or on the
  // two lowest graphics levels
  const steps = createSteps({ poses: POSES, ground: (x, z) => world.hU(x + S.W / 2, z + S.MID) });
  const ownShare = (x, y, z, s) => {
    if (level <= 1) return 0; const e = camera.matrixWorld.elements, p = camera.projectionMatrix.elements, dx = x - e[12], dy = y - e[13], dz = z - e[14], f = -(dx * e[8] + dy * e[9] + dz * e[10]), m = 32 * s; // (f: how far ahead of the camera)
    if (f < -m || Math.abs(dx * e[0] + dy * e[1] + dz * e[2]) > f / p[0] + m || Math.abs(dx * e[4] + dy * e[5] + dz * e[6]) > f / p[5] + m) return 0;
    ownFar = Math.sqrt(dx * dx + dy * dy + dz * dz) / s; return clamp((OWN_FAR - ownFar) / 60, 0, 1);
  };
  let ownFar = 0;
  // ... a unit on its way out of its building, or that jumps for joy (J: lively.js), has none, and gets them back a little after it lands
  const ownNow = (r, J, x, y, z, s) => { if (J) { r.jumpT = clock; return 0; } return ownShare(x, y, z, s) * (r.jumpT == null ? 1 : clamp((clock - r.jumpT) / 0.3, 0, 1)); };
  const OWN_FAR = 900, OT = { x: 0, y: 0, z: 0, yaw: 0, S: 1, sw: 1, sy: 1, c: 1, s1: 0 }, OW = { fr: null, now: 0, w: 0, dir: 0, spd: 0, look: null, lookP: 0, busy: 0, still: false, moving: false, kp: 0, kr: 0 }; // (where it is, what it does: filled for one after the other)
  const ownAt = (x, y, z, yaw, S_, sw, sy) => { OT.x = x; OT.y = y; OT.z = z; OT.yaw = yaw; OT.S = S_; OT.sw = sw; OT.sy = sy; return OT; };
  const ownDoes = (st, a, S_, fr = null) => { OW.fr = fr; OW.now = clock; OW.w = st.own; OW.dir = st.dir; OW.spd = (st.go < 0 ? -1 : 1) * (st.spd || 0) / S_; OW.look = st.look; OW.lookP = st.lookP; OW.busy = a && a.atk >= 0 ? 1 : 0; OW.still = st.still; OW.moving = st.moving; OW.kp = st.kp; OW.kr = st.kr; return OW; };
  // our own physics (phys.js), one world for all that falls, and the dead in it (falls.js, ragdoll.js). The battle's rules never see it
  const PH = createPhys({ ground: (x, z) => world.hS(x + S.W / 2, z + S.MID), water: (x, z) => world.surface(x + S.W / 2, z + S.MID), seed: 1, max: 6000 });
  const falls = createFalls(PH, { poses: POSES, rows: clipRows, level: () => level, seen: (x, y, z) => { _a.set(x, y, z).project(camera); return _a.z < 1 && Math.abs(_a.x) < 1.15 && Math.abs(_a.y) < 1.2; },
    land: (x, y, z, v, big) => { const wl = world.surface(x + S.W / 2, z + S.MID); if (wl != null && y < wl) { splash.fall(x, z, 0.05 * Math.min(2.5, v / 25) * big); return; } fx.dust(x, y + 1, z, (1 + v / 28) * Math.sqrt(big), 0.3); if (lowFog) lowFog.shove(x, z, 9 * Math.sqrt(big), Math.min(1, v / 40)); } }); // (dust, and the low fog parts)
  // Slow motion (GEP 2026-12-26: "a dynamic timeScale (1.0 = normal, 0.05 = slow-motion) and a smooth ramping recovery timer"): PH.timeScale. What falls,
  // flies, burns and smokes all but stands still and comes back to speed; the battle never does, its units and shots go on. Kept for the rare
  // big moments (an HQ falls, an ICBM hits), where the player is looking, and never twice within half a minute
  let slowAt = -1e9, calmed = false;
  function slowmo(x, y, z, wait, hold, back) {
    if (calmed || clock - slowAt < 30) return; _a.set(x, y, z).project(camera); if (_a.z > 1 || Math.abs(_a.x) > 1.1 || Math.abs(_a.y) > 1.1) return;
    slowAt = clock; PH.slowmo(0.05, hold, back, wait); // (wait: until the fire stands and the bodies are in the air)
  }
  // a soldier, or a rider on its mount: the rider sits on the mount's seat as the mount moves in that frame; when the pair
  // dies the mount plays its own death and the rider falls beside it. st.bank: a flying beast's roll into a turn (radians);
  // st.own: how much of a body of its own it gets (ownGait). r.f1 is then the state of whoever is on foot or in the saddle, r.f2 of the
  // mount (steps.js: .at is the place of its parts in the pose texture for this picture)
  // what makes each his own man (grime.js): his number, how tall and broad he is, the mud he walks in, how battered he is
  let strangers = 0; const landAt = (x, z) => (world.map && world.map.lands && TR.landAt(world.map, x + S.W / 2, z + S.MID)) || 'human';
  function ownLook(r, x, z) {
    const q = r.look || (r.look = newLook(r.o && r.o.id != null ? r.o.id : 1e5 + ++strangers, !!(r.o && r.o.def && (r.o.def.commander || r.o.def.r >= 17)), /^orc/.test(r.o && r.o.key))); if (clock - q.t < 0.6 && clock >= q.t) return q;
    q.t = clock; const land = landAt(x, z), u = r.o, clean = u && (u.fly || u.sea || (u.def && u.def.sea)); q.mud = clean ? 0 : mudOf(land); q.land = clean ? 4 : Math.max(0, LANDS.indexOf(land)); // (0, 4: it flies or swims, no mud and no dust comes up there)
    if (u && u.maxHp) q.hurt = Math.max(q.hurt * 0.985, clamp(1 - u.hp / u.maxHp, 0, 1) * 0.85); return q; // (healed, he is still a sight)
  }
  const ownTurns = (q, hurt) => TAU * (1 + Math.floor((q.n % 1) * 31) + 32 * q.land + 160 * Math.floor(hurt * 7.9) + (q.n > 1 ? 1280 : 0)); // (a machine's look rides on its turret's tumble as whole turns: rig.js)
  function drawSkin(r, sk, st, x, y, z, sc, c, k, fl, ch, dt) {
    const me = ownLook(r, x, z), grubby = st.dead ? 1 + clamp((r.t || 0) / 8, 0.05, 1) : me.hurt;
    const S = SKIN_S * sc * (sk.scale || 1), bd = sk.build; // (sk.scale: a giant on a soldier's skeleton)
    const q = (r.j && r.j.q ? 1 + r.j.q : 1) * (r.born ? r.born.tall : 1), qw = 1 / Math.sqrt(q); // (squashed by a blow: impact.js; stretched in a jump: lively.js)
    const sy = (sk.dwarf ? 0.8 : 1) * (bd ? bd[0] : 1) * q * me.tall, sw = (sk.dwarf ? 1.14 : 1) * (bd ? bd[1] : 1) * qw * me.wide; // (bd: the race's build, taller or broader)
    // (each man stands a little differently: turned a few degrees, leaning to one side. Who shoots stands true to his aim, who rides sits straight)
    const foot = !st.dead && !sk.mount && !sk.beast && !sk.fly, yw = r.yaw + (foot ? me.turn * (r.fr ? 1 - 0.75 * r.fr.k : 1) * (sk.style && (sk.style.ready || sk.style.shot || /shoot|cast/i.test(sk.style.attack || '')) ? 0.3 : 1) : 0), lean = foot ? me.tilt : 0;
    let rx = x, ry = y, rz = z;
    const bank = st.bank || 0, own = st.own > 0 && !st.dead && sk.kind && (!sk.mount || sk.mount.kind && !sk.mount.fly);
    let mo = null, seat = null, seat0 = null, ref = 0;
    if (sk.mount) {
      mo = animate(r, sk.mount, st, dt, clock, S, 'sm');
      if (own) ref = steps.beast(r, 'f2', sk.mount, r.sm, mo, ownAt(x, y, z, yw, S, qw, q), ownDoes(st, null, S), dt);
      skinPool(sk.mount, x, y, z).put(x, y, z, yw, S, mo[0], mo[1], mo[2], c[0] * k, c[1] * k, c[2] * k, fl, q, qw, ch, bank, ref, me.n, me.mud, grubby);
      const p0 = st.dead ? [1.1, 0, 0.3] : seatAt(mo, sk.mount.pk), p = q === 1 ? p0 : [p0[0] * qw, p0[1] * q, p0[2] * qw], rs = sk.riderSeat || sk.pk.riderSeat, a = yw + Math.PI / 2; seat = p0; seat0 = rs;
      let ox = st.dead ? p[0] : p[0] - rs[0] * sw, oy = st.dead ? 0 : p[1] - rs[1] * sy + 0.05; const oz = st.dead ? p[2] : p[2] - rs[2] * sw;
      if (bank) { const cb = Math.cos(bank), sb = Math.sin(bank), x0 = ox; ox = x0 * cb - oy * sb; oy = x0 * sb + oy * cb; } // a flying mount's roll carries its rider
      rx = x + (ox * Math.cos(a) + oz * Math.sin(a)) * S; ry = y + oy * S; rz = z + (oz * Math.cos(a) - ox * Math.sin(a)) * S;
    }
    const ro = animate(r, sk, st, dt, clock, S * sw); // (its strides are as long as it is broad: the shader stretches x and z by sw)
    if (own) { const T = ownAt(rx, ry, rz, yw, S, sw, sy), W = ownDoes(st, r.sa, S, r.fr); ref = sk.mount ? steps.rider(r, 'f1', sk, r.sa, ro, T, W, dt, r.f2, seat, seat0) : steps.walker(r, 'f1', sk, r.sa, ro, T, W, dt); }
    skinPool(sk, rx, ry, rz).put(rx, ry, rz, yw, S, ro[0], ro[1], ro[2], c[0] * k, c[1] * k, c[2] * k, fl, sy, sw, ch, bank + lean, ref, me.n, me.mud, grubby);
    if (own && st.rests) keepSkin(r, sk, ro, S, sy, sw, bank + lean); // (rests: the next picture may show him as he is in this one)
    else if (r.kept) r.kept.on = false;
    const T = r.ts || (r.ts = { sk: null, mo: null, b: { sw: 1, sy: 1 }, m: { sw: 1, sy: 1 } }), b = T.b, m = T.m; // where he is drawn, and his mount (bodyMouth)
    T.sk = sk; T.mo = mo; T.ro = ro; b.x = rx; b.y = ry; b.z = rz; b.sy = sy; b.sw = sw; m.sy = q; m.sw = qw; m.x = x; m.y = y; m.z = z; b.yaw = m.yaw = yw; b.s = m.s = S; b.roll = bank + lean; m.roll = bank; b.own = own ? r.f1.at : -1; m.own = own && sk.mount ? r.f2.at : -1; b.ro = ro; m.ro = mo; T.q = q; b.look = m.look = me; // (ro, mo: the frames, q: how squashed he was: who dies falls from there)
  }
  // On a fast screen (over 95 pictures a second) with many bodies on it, those further off are worked out in every other picture, half of them in
  // one, half in the next; in between each stands where and as it did 1/200 s before
  let bodies = 0, flip = 0; const REST_AT = 240, REST_MANY = 60;
  function keepSkin(r, sk, ro, S, sy, sw, bank) { const K = r.kept || (r.kept = { on: false, ro: [0, 0, 0], S: 1, sy: 1, sw: 1, bank: 0, dt: 0, step: 0, hurt: false, t: 0 }); K.on = true; K.t = clock; K.ro[0] = ro[0]; K.ro[1] = ro[1]; K.ro[2] = ro[2]; K.S = S; K.sy = sy; K.sw = sw; K.bank = bank; steps.keep(r.f1); if (sk.mount) steps.keep(r.f2); }
  function sameSkin(r, sk, c, fl) {
    const K = r.kept, b = r.ts.b, m = r.ts.m, ro = K.ro, mo = r.ts.mo;
    if (sk.mount) { skinPool(sk.mount, m.x, m.y, m.z).put(m.x, m.y, m.z, m.yaw, K.S, mo[0], mo[1], mo[2], c[0], c[1], c[2], fl, m.sy, m.sw, 0, K.bank, steps.again(r.f2), b.look.n, b.look.mud, b.look.hurt); m.own = r.f2.at; }
    skinPool(sk, b.x, b.y, b.z).put(b.x, b.y, b.z, b.yaw, K.S, ro[0], ro[1], ro[2], c[0], c[1], c[2], fl, K.sy, K.sw, 0, K.bank, steps.again(r.f1), b.look.n, b.look.mud, b.look.hurt); b.own = r.f1.at;
  }
  // real war machines and aircraft (machines.js): one pack per Age, loaded the first time a unit of that Age is drawn
  const mach = opt.machines !== false ? createMachines(scene, { camera, own: (r, x, z) => { const q = ownLook(r, x, z); return ownTurns(q, q.hurt); }, fx: null, level: () => level, drawSkin, skinFor, race: (u, d) => ownerRace(u, d), steps, groundAt: (x, z) => world.hS(x + S.W / 2, z + S.MID), base: new URL('../assets/next/', import.meta.url).href }) : null;
  const standards = createStandards(pools); // (what leaders and tanks carry over their heads: standards.js)
  const strewn = createStrewn(pools, { ground: (x, z) => world.hS(x + S.W / 2, z + S.MID), wet: (x, z) => world.surface(x + S.W / 2, z + S.MID) != null }); // (spears and shields that stand where men have fallen: strewn.js)
  const rings = createRings(scene, (x, z) => world.hG(x + S.W / 2, z + S.MID)); // (whose they are: rings painted on the ground under them)
  if (mach) mach.tread = (x, z, r) => world.tread(x + S.W / 2, z + S.MID, r); // (a giant's foot comes down)
  if (mach) mach.soil = (x, z) => MUD[Math.max(0, LANDS.indexOf(landAt(x, z)))]; // (what a track throws up)
  const discR = (d) => Math.round(Math.max(3.2, Math.min(9, (d.r || 5) * 0.95)) / ((d && d.scale) || 1) * 2) / 2;
  // a big animated model (a giant, a golem, a war beast: armour-class, drawn at scale 1 at its own height) stands on a ring
  // that fits its footprint, not the low-poly armour's (which shrinks by def.scale)
  const skinDiscR = (d, sk) => d.cls === 'arm' || (sk.h || 0) >= 3 ? Math.round(clamp((d.r || 8) * 0.85, 6, 16) / unitScale(d) * 2) / 2 : discR(d);
  const wctx = { S, TR, fx: null }, world = createWorld(st, wctx);
  const under = createUnderwing(scene, { high: world.sward.high, from: [-S.W / 2, -S.MID - 130], cell: 6, y: (x, z) => world.hG(x + S.W / 2, z + S.MID) }); // (the shade of what flies, on the ground right below it; 130, 6: world.js, MARGIN and GD)
  const fx = createFx(scene, mat.still, { lamps: true }), shapes = createShapes(scene); // (shapes.js: the solid ones)
  if (st.finish) st.finish.smoke.of(fx.cards);
  wctx.fx = fx; if (mach) mach.fx = fx; fx.groundY = (x, z) => world.hS(x + S.W / 2, z + S.MID);
  // combat sounds (sfx.js): played from the same events, placed by where the camera looks
  const sfx = opt.sfx === false ? null : createSfx(S, { map: () => world.map, mine: e => e.side === ME, hits: e => !impact.on || impact.sea(e), spells: e => !(impact.on && throwsFire(e.id)) });
  const marks = createMarks(scene, { groundY: fx.groundY, cap: 1024 }); if (mach) mach.marks = marks; // (and the ruts of tracks: machines.js)
  // the small marks hits leave on the ground

  // the weather: lightning, gusts and what they carry (storm.js)
  const stormSfx = opt.sfx !== false ? createStormSfx() : null;
  const front = createFront(S), lowFog = createLowFog(S), hearth = createHearth(scene, S), rain = createRain(scene, camera, S, TR); fx.onBlast = lowFog.blast; fx.onFire = hearth.fire; // the fog on the ground: units and blasts part it; lamplight at night
  const storm = createStorm(st, { S, scene, camera, fx, world, mat: mat.still, sound: () => stormSfx, level: () => level }), weatherOf = g => ((g.map && g.map.seed) || 7) % 997; // (each match has its own weather)

  // projectile models, built along +Y (the instance's fall and yaw lay them along their flight)
  const PROJ = {
    arrow: () => { const k = new Kit(1); k.cyl(0.17, 0.17, 6.4, 0, -3.2, 0, P.plank, 4); k.cone(0.4, 1, 0, 3.2, 0, P.steel, 4); k.box(0.08, 1.2, 0.75, 0, -3.1, 0, P.linen); k.box(0.75, 1.2, 0.08, 0, -3.1, 0, P.linen); return k.geometry(); }, // about a metre: sized to the real soldiers
    javelin: () => { const k = new Kit(10); k.cyl(0.22, 0.2, 10, 0, -5, 0, P.timberD, 5); k.tbox(0.5, 0.5, 0.05, 0.05, 1.7, 0, 5, 0, P.iron, F.METAL); return k.geometry(); }, // a 1.6 m throwing spear
    bolt: () => { const k = new Kit(2); k.cyl(0.35, 0.35, 5, 0, -2.5, 0, P.timber, 4); k.cone(0.6, 1.2, 0, 2.5, 0, P.iron, 4); k.box(1.2, 1, 0.1, 0, -2.4, 0, P.leather); return k.geometry(); },
    shell: () => { const k = new Kit(3), M = F.METAL; k.cyl(0.86, 0.86, 2.3, 0, -1.6, 0, '#6b6f63', 12, M); k.cyl(0.92, 0.92, 0.3, 0, -1.2, 0, P.brass, 12, M); k.cyl(0.86, 0.6, 0.9, 0, 0.7, 0, '#6b6f63', 12, M); k.cyl(0.6, 0.26, 0.8, 0, 1.6, 0, P.ironD, 10, M); k.cyl(0.2, 0.12, 0.4, 0, 2.4, 0, P.brass, 6, M); return k.geometry(); },
    ball: () => { const k = new Kit(4); k.ball(1.4, 0, 0, 0, P.ironD, 2, F.METAL); return k.geometry(); },
    bomb: bombModel, // (seen big: it falls past the camera: bombs.js)
    plasma: () => { const k = new Kit(7); k.ball(1.7, 0, 0, 0, '#1c7fd0', 1, F.GLOW, null, 1.5); k.ball(1, 0, 1.1, 0, '#58b8ea', 0, F.GLOW, null, 1.4); const g = k.geometry(); g.userData.fire = { r: 1.9, h: 12, y: 0.4, L: 'aether' }; return g; }, // (deep colours: it glows, and a pale one is a white hole; its tail: exhaust.js)
    vesper: () => { const k = new Kit(12); k.ball(3, 0, 0, 0, '#eef9ff', 1, F.GLOW, null, 1.9); k.ball(3.8, 0, -4.5, 0, '#7cc4ff', 1, F.GLOW, null, 2.3); k.ball(2.4, 0, -10, 0, '#9a8cff', 0, F.GLOW, null, 2.2); return k.geometry(); }, // a Vesper bolt: a white-hot head, a blue sheath and a violet tail
    torpedo: () => { const k = new Kit(11); k.cyl(0.55, 0.55, 5.6, 0, -2.8, 0, '#4d5457', 8, F.METAL); k.dome(0.55, 0.9, 0, 2.8, 0, P.brass, 8, F.METAL); for (const a of [0, HALF]) k.box(1.6, 0.9, 0.12, 0, -3.1, 0, P.ironD, 0, { ry: a }); return k.geometry(); },
    flak: () => { const k = new Kit(8); k.cyl(0.6, 0.6, 2.2, 0, -1.1, 0, P.brass, 5, F.METAL); return k.geometry(); },
  };
  Object.assign(PROJ, SHOT_MODELS, MISSILES); // (what the races with shots of their own loose: shots.js; what flies on a flame of its own: exhaust.js)
  const projPool = key => pools.fly.get('p:' + key, () => PROJ[key] ? PROJ[key]() : PROJ.shell());
  // whose shots look how: by the unit or building that fires, and by the player and the Age an event of the sim names; null: the common look
  const shots = createShots({ scene, mat: mat.still, fx, RAMP, shapes, pool: projPool, share: () => fx.share });
  fx.landAt = (x, z) => (world.map && world.map.lands && TR.landAt(world.map, x + S.W / 2, z + S.MID)) || 'human'; // (what a shell digs into)
  const blows = createBlows({ fx, RAMP, shapes, landAt: (x, z) => (world.map && world.map.lands && TR.landAt(world.map, x + S.W / 2, z + S.MID)) || 'human' }); // (what makes a shot and a blow show from afar)
  const lookOf = u => (u ? shots.look(ownerRace(u, u.def), u.age || (u.def && u.def.age)) : null);
  const raceBy = e => { const P = e.pl != null && game && game.players && game.players[e.pl]; return P ? raceKey(P.race) : null; };
  const lookBy = e => { const race = raceBy(e); return race ? shots.look(race, e.ag) : null; };
  // the flames and the smoke of every engine: the ICBM's stages, rockets, interceptors, jets
  const exhaust = createExhaust({ scene, fx, pool: projPool, ground: fx.groundY, wet: (x, z) => { const t = world.map ? TR.typeAt(world.map, x + S.W / 2, z + S.MID) : TR.OPEN; return t === TR.WATER || t === TR.DEEP || t === TR.SEA; }, fog: () => lowFog });
  if (mach) mach.exhaust = exhaust; RU.flame.value = 0; RU.blur.value = 1; // (in place of the flames that are part of the models, and of blades that turn too fast to be seen)
  const sinceStep = () => Math.min(1, (clock - stepAt) / stepGap) / 30; // the battle's time since its last step (30 a second): what is fast glides on in between

  // ---------------------------------------------------------------- overlays: rings, build tiles, aims, covers, domes, beams
  const OV = new THREE.Group(); scene.add(OV);
  const canvasTex = (draw, n = 512) => { const c = document.createElement('canvas'); c.width = c.height = n; draw(c.getContext('2d'), n / 2); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  const ringTex = canvasTex((x, C) => { x.strokeStyle = '#fff'; x.lineWidth = 14; x.beginPath(); x.arc(C, C, C - 10, 0, 7); x.stroke(); x.globalAlpha = 0.3; x.lineWidth = 40; x.beginPath(); x.arc(C, C, C - 30, 0, 7); x.stroke(); }, 256);
  const aimTex = canvasTex((x, C) => {
    const gr = x.createRadialGradient(C, C, 0, C, C, 250); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.7, 'rgba(255,255,255,.04)'); gr.addColorStop(1, 'rgba(255,255,255,.2)'); x.fillStyle = gr; x.beginPath(); x.arc(C, C, 250, 0, 7); x.fill();
    x.strokeStyle = '#fff'; x.lineCap = 'round'; x.lineWidth = 7; x.beginPath(); x.arc(C, C, 246, 0, 7); x.stroke();
    x.globalAlpha = 0.55; x.lineWidth = 3; x.setLineDash([12, 14]); x.beginPath(); x.arc(C, C, 123, 0, 7); x.stroke(); x.setLineDash([]); x.globalAlpha = 1;
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6, r0 = i % 3 === 0 ? 196 : 224; x.lineWidth = i % 3 === 0 ? 7 : 4; x.beginPath(); x.moveTo(C + Math.cos(a) * r0, C + Math.sin(a) * r0); x.lineTo(C + Math.cos(a) * 246, C + Math.sin(a) * 246); x.stroke(); }
    x.lineWidth = 5; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { x.beginPath(); x.moveTo(C + dx * 12, C + dy * 12); x.lineTo(C + dx * 40, C + dy * 40); x.stroke(); }
  });
  const coverTex = {};
  const COVER_TINT = { veil: '#8fd0ff', abm: '#7ef0c2', ram: '#ffb45e' };
  const coverTexOf = kind => coverTex[kind] || (coverTex[kind] = canvasTex((x, C) => {
    const R = 246, gr = x.createRadialGradient(C, C, 0, C, C, R); gr.addColorStop(0, 'rgba(255,255,255,.03)'); gr.addColorStop(0.75, 'rgba(255,255,255,.065)'); gr.addColorStop(1, 'rgba(255,255,255,.2)');
    x.fillStyle = gr; x.beginPath(); x.arc(C, C, R, 0, 7); x.fill();
    x.save(); x.beginPath(); x.arc(C, C, R, 0, 7); x.clip(); x.strokeStyle = 'rgba(255,255,255,.1)'; x.lineWidth = 2;
    if (kind === 'veil') { const h = 26, w = h * Math.sqrt(3); for (let row = -1; row * h * 1.5 < 520; row++) for (let c = -1; c * w < 540; c++) { const cx = c * w + (row % 2 ? w / 2 : 0), cy = row * h * 1.5; x.beginPath(); for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; x.lineTo(cx + Math.cos(a) * h, cy + Math.sin(a) * h); } x.closePath(); x.stroke(); } }
    else { for (const f of [0.33, 0.66]) { x.beginPath(); x.arc(C, C, R * f, 0, 7); x.stroke(); } x.strokeStyle = 'rgba(255,255,255,.5)'; x.lineWidth = 3; x.beginPath(); x.moveTo(C, C); x.lineTo(C + R, C); x.stroke(); }
    x.restore(); x.strokeStyle = '#fff'; x.lineWidth = 8; if (kind !== 'veil') x.setLineDash([30, 18]); x.beginPath(); x.arc(C, C, R, 0, 7); x.stroke();
  }));
  const flatGeo = new THREE.PlaneGeometry(2, 2).rotateX(-HALF);
  const flatMat = (tex, c, o = {}) => { const m = new THREE.MeshBasicNodeMaterial({ map: tex, color: new THREE.Color(c), transparent: true, depthWrite: false, depthTest: o.depthTest !== false, blending: o.add ? THREE.AdditiveBlending : THREE.NormalBlending, toneMapped: false }); m.opacity = o.opacity != null ? o.opacity : 1; m.fog = false; return m; }; // (the player's marks: the mist never hides them)
  const flats = []; let flatN = 0; // a reusable pool of flat overlay planes
  function flat(x, y, z, r, tex, c, opacity, o = {}) {
    let m = flats[flatN];
    if (!m) { m = new THREE.Mesh(flatGeo, flatMat(tex, c, o)); m.renderOrder = 7; OV.add(m); flats[flatN] = m; }
    flatN++;
    const mt = m.material; if (mt.map !== tex) { mt.map = tex; mt.needsUpdate = true; }
    mt.color.set(c); mt.opacity = opacity; mt.depthTest = o.depthTest !== false; mt.blending = o.add ? THREE.AdditiveBlending : THREE.NormalBlending;
    m.position.set(x, y, z); m.scale.set(r * (o.sx || 1), 1, r * (o.sz || 1)); m.rotation.y = o.rot || 0; m.visible = true;
    return m;
  }
  const dashTex = canvasTex((x, C) => { x.fillStyle = '#fff'; x.fillRect(0, 0, 2 * C, 2 * C); }, 8);
  // The build line while nothing is being built: worn chalk in one piece, that only makes the ground under it a little lighter (a fixed white was a row of road marks at night and in the shade)
  const chalkTex = canvasTex((x, C) => { x.fillStyle = '#000'; x.fillRect(0, 0, 2 * C, 2 * C); for (let i = 0; i < 420; i++) { const a = (i * 0.618034) % 1, b = (i * 0.414214) % 1, c = (i * 0.732051) % 1, y = b * 2 * C, r = 1 + 3.4 * c * Math.sin(Math.PI * b); x.fillStyle = `rgba(255,250,235,${0.12 + 0.3 * c})`; x.beginPath(); x.ellipse(C + (a - 0.5) * 1.5 * C, y, r, r * 1.3, a * 3, 0, 7); x.fill(); } }, 64), idle = { m: null, key: '', at: 0 };
  function idleLine(L) {
    const key = [L.x, L.fx, L.y0, L.y1, world.map ? world.map.seed : 0].join(); if (idle.m && idle.key === key && clock - idle.at < 2 && clock >= idle.at) { idle.m.visible = true; return; }
    idle.key = key; idle.at = clock; const P = [], T = [], I = [], n = Math.max(1, Math.round((L.y1 - L.y0) / 20));
    for (const lx of L.fx != null && L.fx !== L.x ? [L.x, L.fx] : [L.x]) for (let i = 0; i < n; i++) {
      const y = L.y0 + (i + 0.5) * (L.y1 - L.y0) / n; if (world.hS(lx, y) < -1) continue; const o = P.length / 3; // (none over water)
      for (let k = 0; k < 3; k++) for (const s of [-1, 1]) { const v = y + (k - 1) * 6.5; P.push(X(lx) + s * 1.7, 0.8 + Math.max(0, world.hS(lx + s * 1.7, v)), Z(v)); T.push(s * 0.5 + 0.5, k / 2); }
      for (let k = 0; k < 2; k++) { const a = o + k * 2; I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    if (!idle.m) { const m = flatMat(chalkTex, '#8a8272'); m.blending = THREE.CustomBlending; m.blendEquation = THREE.AddEquation; m.blendSrc = THREE.DstColorFactor; m.blendDst = THREE.OneFactor; m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor; idle.m = new THREE.Mesh(new THREE.BufferGeometry(), m); idle.m.renderOrder = 7; idle.m.frustumCulled = false; OV.add(idle.m); }
    const G = idle.m.geometry, old = G.getAttribute('position');
    if (old && old.array.length === P.length) { old.array.set(P); old.needsUpdate = true; } else { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); g.setIndex(I); idle.m.geometry = g; G.dispose(); }
    idle.m.visible = P.length > 0;
  }
  const cellTex = canvasTex((x, C) => { x.fillStyle = 'rgba(255,255,255,.05)'; x.fillRect(6, 6, 2 * C - 12, 2 * C - 12); x.strokeStyle = 'rgba(255,255,255,.75)'; x.lineWidth = 4; x.strokeRect(6, 6, 2 * C - 12, 2 * C - 12); }, 64); // a cell of the lock grid
  const wallTex = canvasTex((x, C) => { // a cell of the wall ground (walls and line works only): battlements across it
    x.fillStyle = 'rgba(255,255,255,.07)'; x.fillRect(6, 6, 2 * C - 12, 2 * C - 12); x.strokeStyle = 'rgba(255,255,255,.6)'; x.lineWidth = 4; x.strokeRect(6, 6, 2 * C - 12, 2 * C - 12);
    x.fillStyle = 'rgba(255,255,255,.85)'; x.fillRect(34, 62, 60, 26); for (const a of [34, 57, 80]) x.fillRect(a, 46, 14, 18);
  }, 128);
  const tileTex = canvasTex((x, C) => { x.fillStyle = 'rgba(255,255,255,.07)'; x.fillRect(8, 8, 2 * C - 16, 2 * C - 16); x.strokeStyle = 'rgba(255,255,255,.8)'; x.lineWidth = 5; x.setLineDash([22, 10]); x.strokeRect(8, 8, 2 * C - 16, 2 * C - 16); }, 128);
  const wakes = createWakes(scene); // foam behind ships, rings round whoever wades
  const splash = createSplash({ S, st, scene, camera, world }); wctx.onWater = splash.dried; // the waves, columns and drops of whatever disturbs the water
  fx.onSplash = (x, y, z, k) => splash.blast(x, z, k); fx.inWater = c => { const wl = world.surface(c.x + S.W / 2, c.z + S.MID); return wl != null && c.y < wl && splash.fall(c.x, c.z, 0.03 * c.s * c.s); };
  st.finish.first = () => splash.draw(st.finish.water());
  const inPicture = new THREE.Frustum(), seenM = new THREE.Matrix4(); st.finish.water = () => world.waterIn(inPicture.setFromProjectionMatrix(seenM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem));
  const veils = createVeils(OV, S.VEIL_H || 0.75); // Aegis veils, ward pylons' domes, the barriers round units
  // lance beams
  const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true), beams = [];

  // ---------------------------------------------------------------- camera
  const CW = 1200; let CH = 470;
  const cam = { tx: 0, tz: 0, dist: 600, ry: 0, pitch: 0.92, home: true, side: 0, base: 0 };
  let ME = 0, MEP = 0, shX = 0, shY = 0, shT = 0; // (sh: the shake, how far it moves the view right and up, and its clock)
  const hfov = () => Math.atan(Math.tan(camera.fov * Math.PI / 360) * CW / CH);
  const lean = () => Math.max(0.6, Math.sin(cam.pitch) * 0.95), wideDist = () => S.W * 0.45 / Math.tan(hfov()) * lean();
  const fitDist = () => S.BASES > 2 ? Math.max(wideDist(), S.H * 0.573 / Math.tan(camera.fov * Math.PI / 360) * lean()) : wideDist(); // (the valleys are nearly as deep as they are long: far enough off to see the bases at the top and the bottom at once)
  const yaw = () => (ME ? Math.PI : 0) + cam.ry;
  function clampCam() {
    cam.pitch = clamp(cam.pitch, 0.42, 1.45);
    cam.dist = clamp(cam.dist, 90, fitDist() * 1.15);
    cam.tx = clamp(cam.tx, -S.W / 2 - 260, S.W / 2 + 260); cam.tz = clamp(cam.tz, -S.MID - 140, S.H - S.MID + 140);
  }
  function placeCam() {
    clampCam();
    const y = yaw(), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    const gy = Math.max(0, world.hG(cam.tx + S.W / 2, cam.tz + S.MID) * 0.6); // (the ground's, not a mountain's: the camera does not jump over one)
    camera.position.set(cam.tx + Math.sin(y) * cp * cam.dist, gy + sp * cam.dist, cam.tz + Math.cos(y) * cp * cam.dist);
    camera.lookAt(cam.tx, gy, cam.tz); if (shX || shY) { camera.translateX(shX); camera.translateY(shY); }
    camera.updateMatrixWorld();
    off = clamp((cam.dist - 430) / 380, 0, 1); off = off * off * (3 - 2 * off); apart = clamp((cam.dist - 80) / 120, 0, 1) * (1 - off); RU.read.value = off; RU.eye.value = cam.dist; LARGE.k = 0.95 * off; // (how much units stand out: rig.js unitPaint, drawnScale)
    RU.rim.value = off * (1 - 0.65 * (st.sky ? st.sky.night : 0)) * clamp(1 - (cam.dist - 860) / 500, 0.35, 1); // (the light on their edges: at night, or from so far off that a tank is all edge, it lay over the whole of it like mist)
    { const N = st.sky ? st.sky.night : 0, W = st.sky ? st.sky.storm * (1 - 0.5 * N) : 0; ACTOR.key.value = 0.84 + 0.14 * N + 0.26 * W; ACTOR.shade.value = 0.62 - 0.12 * N; ACTOR.rim.value = 1.3 + 0.9 * N; ACTOR.kick.value = 1 + 0.65 * N + 0.6 * W; } // (who fights stands out from the ground at every hour: by day a warm key and a cool rim, at night the moon's silver and a stronger rim, under a storm the sky's: light.js ACTOR)
    AIR.focus.value.set(cam.tx, cam.tz, -Math.sin(y), -Math.cos(y)); AIR.reach.value = Math.max(330, cam.dist) + 60; AIR.land.value.set(S.W / 2, S.H / 2, 0, S.H / 2 - S.MID); // the mist closes in round what the camera looks at
  }
  // Whom the lens is on. Right down among the soldiers only a part of the picture is sharp (stage.js), and that part goes to whoever stands nearest the middle: measured
  // to the level the camera turns about, on any rise the bushes behind the hero were sharp and he was not. A cameraman pulls it over, he does not jump; after a cut it is there at once
  const LENS = { best: 1e9, to: 0, w: 0, sum: 0, at: 0, cut: 0, x: 0, y: 0, z: 0, dir: new THREE.Vector3() };
  const inLens = (x, y, z, r) => { const c = camera.position, D = LENS.dir, dx = x - c.x, dy = y - c.y, dz = z - c.z, a = dx * D.x + dy * D.y + dz * D.z; if (a < 12) return; const o = Math.max(0, Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - a * a)) - r * 0.5) / a; const k = Math.exp(-o * o / 0.008); LENS.w += k; LENS.sum += k * (a - r * 0.4); if (o < LENS.best) { LENS.best = o; LENS.to = a - r * 0.4; } };
  function lensAt(dt) {
    const L = LENS, c = camera.position; if (cam.dist > 430) { L.best = 1e9; L.w = L.sum = L.at = 0; return cam.dist; }
    if (Math.abs(c.x - L.x) + Math.abs(c.y - L.y) + Math.abs(c.z - L.z) > 25 || !L.at) { L.cut = 3; L.best = 1e9; L.w = L.sum = 0; } L.x = c.x; L.y = c.y; L.z = c.z;
    const h = world.hG(cam.tx + S.W / 2, cam.tz + S.MID), group = clamp((cam.dist - 90) / 90, 0, 1), to = L.best < 0.14 ? L.to + (L.sum / Math.max(L.w, 1e-6) + cam.dist * 0.1 - L.to) * group : cam.dist - (h - Math.max(0, h * 0.6) + 3) / Math.max(0.2, Math.sin(cam.pitch));
    L.at = L.cut > 0 ? to : L.at + (to - L.at) * (1 - Math.exp(-dt * 4)); if (L.cut > 0) L.cut--; L.best = 1e9; L.w = L.sum = 0; camera.getWorldDirection(L.dir); return Math.max(20, L.at);
  }
  // Explosions shake the view only from close by, and only where they can be seen (GEP 2026-12-23): in full up to SHAKE_NEAR from
  // the ground, not at all from SHAKE_FAR on (X shows a fight from about 900, the Base view stands at 1200), and less
  // toward the edges of the screen, nothing beyond them. SHAKE: of the camera's distance, about 3 px of a 1920 wide screen for a
  // strength of 1. A smooth wobble, the same at any frame rate; it stands still while the battle is paused.
  const SHAKE_NEAR = 250, SHAKE_FAR = 700, SHAKE = 0.0016;
  function shakeCam(dt, calm) {
    shX = shY = 0; placeCam(); shT += dt; // (what is on screen is judged from where the camera stands when all is quiet)
    const zoom = clamp((SHAKE_FAR - cam.dist) / (SHAKE_FAR - SHAKE_NEAR), 0, 1); if (calm || !zoom) return;
    const v = zoom * SHAKE * cam.dist * fx.shake((x, y, z) => { _n.set(x, y, z).project(camera); return _n.z > 1 ? 0 : clamp((1 - Math.max(Math.abs(_n.x), Math.abs(_n.y))) / 0.3, 0, 1); });
    if (!v) return;
    shX = v * (0.6 * Math.sin(shT * 67) + 0.4 * Math.sin(shT * 103 + 1)); shY = v * (0.6 * Math.sin(shT * 79 + 2) + 0.4 * Math.sin(shT * 113)); placeCam();
  }
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), _hit = new THREE.Vector3(), _a = new THREE.Vector3();
  const _n = new THREE.Vector3(), ndc = (x, y, h) => { _n.set(X(x), h || 0, Z(y)).project(camera); return { x: _n.x, y: _n.y, behind: _n.z > 1 }; }; // where a sim spot is on screen (-1..1): sounds pan by it
  function pickN(nx, ny, h) { ray.setFromCamera({ x: nx * 2 - 1, y: -(ny * 2 - 1) }, camera); plane.constant = -(h || 0); return ray.ray.intersectPlane(plane, _hit) ? _hit.clone() : null; }
  // the start (and Base) view: as close over the own base as lets its whole depth show between the top bar and the build bar
  // (every build tile can be tapped from it), centred across on the building land, from its back edge (on a map with a sea
  // the ships moored behind it) out to the front of the wall ground; on a 16:9 screen all of it shows
  const _p = new THREE.Vector3();
  const projY = (x, y) => { _p.set(X(x), 0, Z(y)).project(camera); return (1 - _p.y) / 2; };
  const projX = (x, y) => { _p.set(X(x), 0, Z(y)).project(camera); return (1 + _p.x) / 2; };
  // the panels over the right of the view (timers and enemy army at the top; the minimap at the foot is no taller than the build
  // bar, and the island's, which is, hides no more than a corner of the wall ground: under 1% of the base in a small window), as
  // shares of the view: [{ l: left edge, t: top, b: bottom }]
  function panelsR(ids = ['timers', 'foes']) {
    const out = [];
    try {
      const cr = host.getBoundingClientRect(); if (!(cr.width > 0 && cr.height > 0)) return out;
      for (const id of ids) {
        const e = document.getElementById(id); if (!e || e.hidden || e.classList.contains('moved')) continue; // (fixed boxes: no offsetParent to test; one the player has put elsewhere does not shape the view)
        const r = e.getBoundingClientRect(), l = (r.left - cr.left) / cr.width - 0.01; if (!(r.height > 0 && r.width > 0) || l < 0.5) continue;
        out.push({ l, t: (r.top - cr.top) / cr.height - 0.01, b: (r.bottom - cr.top) / cr.height + 0.01 });
      }
    } catch (e) { /* no page */ }
    return out;
  }
  // the guide at the top left, at its own place even while an open building panel has pushed it aside: { r, t, b }, or null
  function panelL() {
    try {
      const cr = host.getBoundingClientRect(), e = document.getElementById('guide'); if (!e || e.hidden || e.classList.contains('moved') || !(cr.width > 0 && cr.height > 0)) return null;
      const r = e.getBoundingClientRect(); if (!(r.height > 0 && r.width > 0)) return null;
      return { r: (12 + r.width) / cr.width + 0.01, t: (r.top - cr.top) / cr.height - 0.01, b: (r.bottom - cr.top) / cr.height + 0.01 };
    } catch (e) { return null; /* no page */ }
  }
  // the share of the view's height left free between the top bar and the build bar (the island HUD has a second row)
  function hudBand() {
    let top = 0.14, bot = 0.79;
    try {
      const cr = host.getBoundingClientRect(); if (!(cr.height > 0)) return [top, bot];
      const vis = el => el && !el.hidden && el.offsetParent !== null && el.getBoundingClientRect().height > 0;
      let t = 0; for (const id of ['topbar', 'topbtns']) { const e = document.getElementById(id); if (vis(e)) t = Math.max(t, e.getBoundingClientRect().bottom); }
      const bb = document.getElementById('buildbar');
      if (t > 0) top = Math.min(0.3, (t - cr.top) / cr.height + 0.02);
      if (vis(bb)) bot = Math.max(top + 0.3, (bb.getBoundingClientRect().top - cr.top) / cr.height - 0.02);
    } catch (e) { /* no page */ }
    return [top, bot];
  }
  function homeView() {
    const LH = S.LANE_H || S.H, sx = S.shoreX && game ? S.shoreX(game, MEP) : null,
      back = sx != null ? (ME ? S.W - sx : sx) - 100 : S.GRID_X0, front = S.FRONT_X || S.BUILD_X, hx = front ? (back + front) / 2 : 300, x = ME ? S.W - hx : hx; // (back: with the quays on the shore behind the base, front: with the wall ground)
    let y0 = (MEP >> 1) * (S.BASE_DY || 0), y1 = y0 + LH;
    // a coast: the shore is the base's too, with its quays, piers and moored ships (GEP 2026-12-20: sea buildings sat under the build bar)
    const sy = world.map && world.map.sea && S.shoreY && game ? S.shoreY(game, MEP) : null; if (sy != null) { if (sy > (y0 + y1) / 2) y1 = Math.max(y1, sy + 108); else y0 = Math.min(y0, sy - 108); }
    const [TOP, BOT] = hudBand(), want = (TOP + BOT) / 2;
    cam.ry = 0; cam.pitch = 0.9; cam.tx = x - S.W / 2; shX = shY = 0;
    const aim = d => { // at this distance, slide the view so the base's depth sits in the middle of the free band; does it fit?
      cam.dist = d; cam.tz = (y0 + y1) / 2 - S.MID;
      let a = 0, b = 1;
      for (let i = 0; i < 4; i++) {
        placeCam(); a = projY(x, y0 + 12); b = projY(x, y1 - 12);
        const span = (b - a) / (y1 - y0 - 24); if (!(Math.abs(span) > 1e-6)) break;
        cam.tz += ((a + b) / 2 - want) / span;
      }
      placeCam(); a = projY(x, y0 + 12); b = projY(x, y1 - 12);
      return Math.min(a, b) >= TOP && Math.max(a, b) <= BOT;
    };
    let lo = 360, hi = 1500;
    if (aim(lo)) hi = lo; else for (let i = 0; i < 12; i++) { const d = (lo + hi) / 2; if (aim(d)) hi = d; else lo = d; }
    aim(hi);
    // across: in a narrower window the land's front edge can slip under the panels on the right. Slide the view so the base
    // moves left while its back edge stays on screen, then pull back a little if that is not enough
    const pn = S.BUILD_X ? panelsR() : [], pl = S.BUILD_X ? panelL() : null; if (!pn.length && !pl) return;
    const fx = ME ? S.W - front : front, bx = ME ? S.W - back : back, dir = ME ? -1 : 1;
    const under = () => { for (let y = y0 + 12; y <= y1 - 12; y += 23) { const sy = projY(fx, y), sx = projX(fx, y); for (const q of pn) if (sy > q.t && sy < q.b && sx > q.l) return true; } return false; };
    const backIn = () => Math.min(projX(bx, y0 + 12), projX(bx, y1 - 12)) >= 0.01;
    for (let i = 0; i < 20 && under(); i++) { cam.tx += dir * 8; placeCam(); if (!backIn()) { cam.tx -= dir * 8; placeCam(); break; } }
    for (let i = 0; i < 12 && under(); i++) aim(cam.dist * 1.03);
    // and the guide over the land's back edge at the left (GEP 2026-12-23: the guide is on the left): slide the base right as far
    // as the front edge allows, pulling back a little for it; a window too small for both keeps the view it had
    const lx = ME ? S.W - S.GRID_X0 : S.GRID_X0, was = { tx: cam.tx, dist: cam.dist };
    const underL = () => { if (pl) for (let y = y0 + 12; y <= y1 - 12; y += 23) { const sy = projY(lx, y); if (sy > pl.t && sy < pl.b && projX(lx, y) < pl.r) return true; } return false; };
    const frontOut = () => under() || Math.max(projX(fx, y0 + 12), projX(fx, y1 - 12)) > 0.99;
    let ok = !underL();
    for (let i = 0; i < 9 && !ok; i++) {
      if (i) aim(cam.dist * 1.03);
      for (let j = 0; j < 40 && underL() && !frontOut(); j++) { cam.tx -= dir * 8; placeCam(); }
      ok = !underL() && !frontOut();
    }
    if (!ok) { cam.tx = was.tx; aim(was.dist); }
  }

  // right-drag turns the view (and tilts it); a right click without a drag stays a right click
  const rot = { on: false, x: 0, y: 0, moved: 0 };
  const L = []; const on = (t, ev, f, c) => { t.addEventListener(ev, f, c); L.push([t, ev, f, c]); };
  on(overlay, 'pointerdown', e => { if (e.button === 2) { rot.on = true; rot.x = e.clientX; rot.y = e.clientY; rot.moved = 0; try { overlay.setPointerCapture(e.pointerId); } catch (er) { /* fine */ } } });
  on(overlay, 'pointermove', e => {
    if (!rot.on) return;
    const dx = e.clientX - rot.x, dy = e.clientY - rot.y; rot.x = e.clientX; rot.y = e.clientY; rot.moved += Math.abs(dx) + Math.abs(dy);
    if (rot.moved < 4) return;
    cam.home = false; cam.ry = wrap(cam.ry - dx * 0.006); cam.pitch = clamp(cam.pitch + dy * 0.004, 0.42, 1.45);
  });
  const rotEnd = e => { if (rot.on && e.button === 2) { rot.on = false; rot.wasDrag = rot.moved >= 4; setTimeout(() => { rot.wasDrag = false; }, 50); } };
  on(overlay, 'pointerup', rotEnd); on(overlay, 'pointercancel', rotEnd);
  on(window, 'contextmenu', e => { if (e.target === overlay && (rot.wasDrag || (rot.on && rot.moved >= 4))) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  // keys: , and . turn the view, / puts it back (ui.js does not use them)
  on(window, 'keydown', e => {
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (e.key === ',' || e.key === '<') { cam.ry = wrap(cam.ry + 0.26); cam.home = false; }
    else if (e.key === '.' || e.key === '>') { cam.ry = wrap(cam.ry - 0.26); cam.home = false; }
    else if (e.key === '/') { cam.ry = 0; cam.pitch = 0.9; }
  });

  // ---------------------------------------------------------------- fog of war (what this side sees): a small map the materials read
  const EDGE = 260; // how wide the edge of the watch strip fades (px)
  let fogAt = 0, fogFor = null, fogData = null, fogOn = false, fogW = 0, fogH = 0, fogBase = null, fogWas = [];
  function updateFog(g) {
    const on = !!(g.fog && !(g.reveal && g.reveal[ME] && g.reveal[ME].all > 0));
    if (on !== fogOn) { fogOn = on; RU.fogOn.value = on ? 1 : 0; }
    if (!on) return;
    const now = performance.now(); if (fogFor === g && now - fogAt < 100 && now >= fogAt) return;
    fogAt = now; fogFor = g;
    const GH = S.H + 260, w = 300, h = Math.round(w * GH / S.W), k = w / S.W;
    if (fogW !== w || fogH !== h) { fogW = w; fogH = h; fogData = new Uint8Array(w * h); fogBase = new Uint8Array(w * h); fogWas = []; fogTex.image = { data: fogData, width: w, height: h }; fogTex.dispose(); }
    // the watch strip and the buildings stand still: they are painted again only when one of them changed
    const wch = (S.watchOf ? S.watchOf(g, ME) : g.players[ME] && g.players[ME].watch) || 0, was = [wch, ME];
    for (const o of g.buildings) if (o.alive && o.side === ME) was.push(o.x, o.y, S.sightOf(o));
    if (was.length !== fogWas.length || was.some((v, i) => v !== fogWas[i])) {
      fogWas = was; fogBase.fill(0);
      if (wch) { const x0 = Math.round(ME ? (S.W - wch) * k : 0), x1 = Math.round(ME ? w : wch * k); for (let y = 0; y < h; y++) fogBase.fill(255, y * w + Math.max(0, x0), y * w + Math.min(w, x1));
        // its edge fades out like a unit's sight does, inward, or it is a hard line right across the map (the pale low fog shows it)
        const soft = wch < S.W ? Math.round(Math.min(EDGE, wch * 0.4) * k) : 0; for (let i = 0; i < soft; i++) { const t = (i + 0.5) / soft, v = t * t * (3 - 2 * t) * 255, x = ME ? x0 + i : x1 - 1 - i; if (x >= 0 && x < w) for (let y = 0; y < h; y++) fogBase[y * w + x] = v; } }
      for (let i = 2; i < was.length; i += 3) blot(fogBase, was[i] * k, (was[i + 1] + 130) * k, was[i + 2] * k);
    }
    fogData.set(fogBase);
    for (const o of g.units) if (o.alive && o.side === ME) blot(fogData, o.x * k, (o.y + 130) * k, S.sightOf(o) * k);
    fogTex.needsUpdate = true;
    RU.fogXf.value.set(1 / S.W, 0.5, 1 / GH, (S.MID + 130) / GH);
  }
  // a round patch of sight: full to 0.7 of its radius, then thinner to nothing. Written by hand: reading a canvas back took 3-7 ms, ten times a second
  function blot(a, x, y, r) {
    if (!(r > 0)) return;
    const w = fogW, q = r * 0.7, y1 = Math.min(fogH - 1, Math.floor(y + r - 0.5));
    for (let j = Math.max(0, Math.ceil(y - r - 0.5)); j <= y1; j++) {
      const dy = j + 0.5 - y, d2 = dy * dy, hw = Math.sqrt(Math.max(0, r * r - d2)), x0 = Math.max(0, Math.ceil(x - hw - 0.5)), x1 = Math.min(w - 1, Math.floor(x + hw - 0.5));
      for (let i = x0, n = j * w + x0; i <= x1; i++, n++) {
        const v = a[n]; if (v === 255) continue;
        const dx = i + 0.5 - x, D = dx * dx + d2;
        if (D <= q * q) a[n] = 255; else { const f = (r - Math.sqrt(D)) / (r - q); if (f > 0) a[n] = v + (255 - v) * f + 0.5; }
      }
    }
  }

  // ---------------------------------------------------------------- units
  const objs = new Map(); // id -> display record
  const corpses = [];
  const X = x => x - S.W / 2, Z = y => y - S.MID;
  // races: a unit or building of an Orc, Elf or Dwarf player (def.race, or its owner's race) gets that race's cut
  const sideAge = side => { let a = 1; if (game && game.players) for (const P of game.players) if (P && (P.side != null ? P.side : 0) === side) a = Math.max(a, P.age || 1); return a; };
  const ownerRace = (o, def) => raceKey((def && def.race) || (game && game.players && (game.players[o.pl != null ? o.pl : o.side] || {}).race));
  const unitPool = (u, look = u.key) => {
    const d = u.def || {}, b = unitBob(d), kind = d.fly ? 'fly' : b >= 0.6 ? 'cav' : b > 0 ? 'inf' : 'still', race = ownerRace(u, d);
    const pool = pools[kind].get('u:' + look + ':' + race, () => unitGeometry(look, d, race, raceTwin(u.key, d, S.UNITS)));
    if (d.sea && look === u.key) { // a ship or submarine with a real model of its race (ships.js), as long as the low-poly hull
      const sm = shipModel(d.age || 1, race, look);
      if (sm) { const p = pools[kind].get('sm:' + sm.id, () => ({ geo: shipGeometry(sm, hullLength(pool.src)), mat: sm.mat })); if (!p.hull) { p.hull = hullLength(pool.src); p.race = race; p.sm = sm; } return p; }
    }
    return pool;
  };
  // engines drawn as a low-poly carriage with an animated crewman (a pseudo unit in the soldiers' pack) at `at` behind it
  // (model: the war machine's own model in the buildings' pack, the crewman further back behind it: atM)
  const CART = { dwf_boltengine: { look: 'dwf_boltengine_cart', model: 'gear:boltengine', crew: 'dwf_boltengine_crew', at: -5.6, atM: -8.2 } };
  const STRIDE = { inf: 0.62, hinf: 0.58, cav: 0.42, arm: 0.2, veh: 0.25, ship: 0.1, sub: 0.1 }; // walk phase per px moved
  // the sea's surface, and the height a shot starts or lands at (over the water: its surface, not the sea bed)
  const surf = (x, y) => Math.max(world.hS(x, y), world.water);
  // a shore building faces its own way along the lane like any other; its pier reaches out to the sea: mirrored for a base
  // whose sea lies the other way (model +z faces the sea). On the shore behind a base (sim quayFace) it stands turned a quarter,
  // its pier away from the field and its front toward the channel, where its ships are bound
  const quayBack = (def, x, y) => !!(def && def.sea && S.quayFace && game && S.quayFace(game, x, y));
  const seaFlip = (def, side, x, y) => { if (!def || !def.sea) return false; const sea = world.map && world.map.sea, south = !sea || sea.y > y; return quayBack(def, x, y) ? (south ? !!side : !side) : side ? south : !south; };
  const bldYaw = (def, side, x, y) => quayBack(def, x, y) ? (world.map.sea.y > y ? -1 : 1) * Math.PI / 2 : side ? Math.PI : 0;
  const bldTurn = (def, side, x, y) => bldYaw(def, side, x, y) + leanOf(def, x, y); // (as it stands: a little askew, yard-town.js)
  // the sim steps at 30 Hz and the screen draws at its own rate: each unit is drawn gliding from its spot before the last
  // step to its spot after it, over the time a step takes (one step behind, never ahead of the sim), so a marching line moves
  // evenly instead of in 30 Hz hops (most visible at 120 Hz and up). stepGap: the real time between steps, smoothed
  let stepT = -1, stepAt = 0, stepGap = 1 / 30;
  // tests (probeUnit): what a unit's legs do
  const walkOf = r => { const a = r.sm || r.sa, c = a && r.skin && (r.skin.mount || r.skin).pk.clips[a.clip]; return r.mk && !r.sa ? { ph: r.lp, per: r.lper, on: r.mv > 0.5 } : a ? { ph: a.ph, per: a.per, on: !!(c && c[5]), fade: a.fade, own: !!r.shuf } : null; };
  const len2 = (x, y) => Math.sqrt(x * x + y * y); // (Math.hypot is several times slower)
  // what a unit with a body of its own does (drawSkin's st): its legs go the way it goes, wherever it looks (backing off: backwards), and turn
  // under it step by step (r.turnT is for the others); dir: that way, rad left of where it faces; look: where its enemy is
  const OG = { moving: false, walk: false, go: 0, spd: 0, hurt: false, own: 0, lead: null, steep: 0, now: 0, dir: 0, look: null, lookP: 0, still: false, kp: 0, kr: 0, rests: false };
  function ownGait(r, u, own, step, moved, gait, hurt, dt) {
    r.shuf = moved && shuffles(r.f2 || r.f1, r.gv / 7.2, r.shuf); if (r.shuf) moved = false;
    if (len2(r.wx, r.wy) > 2) r.way = Math.atan2(-r.wy, r.wx);
    const dir = r.way == null ? 0 : wrap(r.way - r.yaw), L = r.f2 || r.f1; r.back = moved && Math.abs(dir) > (r.back ? 1.45 : 1.75);
    r.rest = step > dt ? 0 : r.rest + dt; // (held up for a moment: it stands still in mid step)
    OG.now = clock; OG.moving = moved; OG.walk = gait.walk && moved; OG.go = r.back ? -step : step; OG.spd = gait.spd; OG.hurt = hurt; OG.own = own; OG.dir = r.back ? wrap(dir + Math.PI) : dir; OG.still = moved && r.rest > 0.06;
    OG.steep = steps.steep(L, r.back); OG.lead = r.f1 && !r.f2 && r.f1.mv < 0.5 ? steps.lead(r.f1, OG.dir) : null; // (which foot sets off)
    OG.kp = -r.kp; OG.kr = r.kr * HALF;
    const e = u.aim && u.aim.alive ? u.aim : null; OG.look = e ? wrap(Math.atan2(-(e.y - u.y), e.x - u.x) - r.yaw) : null;
    OG.lookP = e && e.fly ? -Math.atan2(airOf(e), Math.max(20, len2(e.x - u.x, e.y - u.y))) : 0;
    return OG;
  }
  const drawnAt = o => { const r = o && o.kind !== 'building' && objs.get(o.id); return r && r.kind === 'unit' && r.vx != null ? [r.vx, r.vy] : [o.x, o.y]; };
  // who fights hand to hand, who waits behind him, who looses arrows over their heads: the stance he takes (fray.js). fd: how far off his foe is
  const FO = { dt: 0, clock: 0, big: 0, on: false, far: false, aims: false, atk: -1, beat: 0, clip: '', stab: false };
  function fights(r, u, foe, fd, dt) {
    const sk = r.skin, a = r.sa, w = u.weapons && u.weapons[0]; if (!w || sk.beast || sk.fly || (sk.kind !== 'man' && sk.kind !== 'dwarf')) return; const still = r.mv < 0.45, S1 = sk.style || {};
    FO.dt = dt; FO.clock = clock; FO.big = off; FO.on = !!w.melee && !!foe && still && fd < (w.range || 13) + (u.r || 5) + (foe.r || 5) + 8; FO.far = !!w.melee && !FO.on && still && (foe ? fd < 170 : r.fr != null && r.near > 0.8); FO.aims = !w.melee && /bow/i.test(S1.ready || '') && !!foe && still && !sk.mount;
    if (!FO.on && !FO.far && !FO.aims && !(r.fr && r.fr.k)) return; if (sk.wd === undefined) weaponIn(sk);
    FO.atk = a.atk; FO.clip = a.ac || S1.attack; FO.beat = beatOf(sk.pk, FO.clip); FO.stab = /stab/i.test(FO.clip); fray.think(r, u, sk, FO);
  }
  function weaponIn(sk) { // (which way it points from his hand: measured once a model)
    sk.wd = null; const C = sk.pk.clips, S1 = sk.style, clip = [S1.attack, ...(S1.alt || [])].find(c => c && C[c] && /chop|slice|stab|slash|swing/i.test(c)); if (clip) fray.measure(sk, clipRows(sk.pk, clip, beatOf(sk.pk, clip))[0]);
  }
  const ROOM = { inf: 0.78, hinf: 0.78, cav: 0.94, veh: 0.95, arm: 1 }, standsAt = (r, x, y) => TR.canStand(world.map, r.o.mob != null ? r.o.mob : TR.mobOf(r.o.def), x, y);
  // What the view remembers of a unit. Every field is there from the start: records that grow a field at a time, each in its own order,
  // are read many times slower, and drawUnits() reads some sixty of them a unit.
  const unitRec = u => ({ o: u, kind: 'unit', seen: true, px: u.x, py: u.y, yaw: u.side ? Math.PI : 0, ph: Math.random() * 6, spd: 0.1, mv: 0.1, act: 0.1, fl: 0.1, hp: u.hp, aux: 0.1, bank: 0.1, alt: 0.1,
    ox: 0.1, oy: 0.1, tx: null, ty: 0.1, vx: null, vy: 0.1, bx: null, by: 0.1, ax: 0.1, ay: 0.1, vs: -1, fr: null, room: 0.1, pic: 0, j: null, wu: null, trailT: -9.1, hitAt: undefined, hitBy: null, closing: null, casts: null, shotKey: null, gt: null, gt0: 0.1, goT: null, gv: 0.1, wx: 0.1, wy: 0.1, aimT: 0.1, aimA: 0.1, turnT: 0.1, off: 0.1,
    kx: 0.1, ky: 0.1, kvx: 0.1, kvy: 0.1, kp: 0.1, kpv: 0.1, kr: 0.1, krv: 0.1, shoved: false,
    born: null, skin: null, sa: null, sm: null, saAtk: 0, cart: null, tc: null, ts: null, tm: null, th: null, tf: null, mach: null, mk: null, md: 0.1, lp: 0.1, lper: 0.1, ft: 0.1, ht: 0.1, palt: null, pitch: 0.1, shots: null, muz: null, crew: null, vm: null,
    f1: null, f2: null, kept: null, lk: null, way: null, jumpT: null, shuf: false, back: false, rest: 0.1, stands: false, // (these: steps.js, its own steps near the camera)
    known: null, look: null, gh: null, hm: null, rockT: -9.1, near: 0.1, mob: 0, hitN: 0, climb: 0.1, over: 0.1, wet: 0.1, slosh: 0.1, feet: 0, hd: null, sky: null }); // (known: falls.js, the model whose body has been measured; hitN: impact.js, how many hits it has taken; climb, over: breakup.js, a hull riding over rubble; wet, slosh, feet: splash.js, how long it still drips and which foot was last down; hd: how high the top of it is drawn, for its bar)
  const NUMS = ['spd', 'mv', 'act', 'fl', 'aux', 'bank', 'alt', 'ox', 'oy', 'ty', 'vy', 'by', 'ax', 'ay', 'gt0', 'gv', 'wx', 'wy', 'aimT', 'aimA', 'turnT', 'off', 'kx', 'ky', 'kvx', 'kvy', 'kp', 'kpv', 'kr', 'krv', 'md', 'lp', 'lper', 'ft', 'ht', 'pitch', 'rest', 'near', 'climb', 'over', 'wet', 'slosh']; // (made as fractions, so that the engine keeps them as such; then 0)
  function newUnit(u) { const r = unitRec(u); for (const k of NUMS) r[k] = 0; return r; }
  const ROCK = { y: 0, roll: 0, pitch: 0 }, GAIT = { moving: false, walk: false, go: 0, spd: 0, hurt: false, rests: false, own: 0 }, warded = []; let picture = 0; // (GAIT: what one unit's legs do, filled for one after the other; warded: who walks under a veil or a ward, for drawDomes(); picture: the number of this one, r.pic: of the last one it was in)
  // The air is a stage of its own (aloft.js): every kind of craft has its height, no two lie over each other as the camera sees them, one of them leads. Whoever asks how high one flies asks airOf(): its body
  // and its muzzles, the shots at it, its bar, its fall
  const airOf = u => (u.fly ? heightOf(u, S.altOf(u), ALT) : S.altOf(u) * ALT), lane = (u, k) => ((u.id * k) % 1) * 2 - 1;
  const wing = [], tall = [], aloft = createAloft({ cam, yaw }), aloftAt = r => { const q = r.sky.at; q[0] = X(r.bx == null ? r.o.x : r.bx); q[1] = airOf(r.o); q[2] = Z(r.bx == null ? r.o.y : r.by); return q; };
  function spread(dt) { aloft.step(wing, dt, aloftAt, tall); wing.length = tall.length = 0; }
  function drawUnits(g, o, dt) {
    const stepped = g.t !== stepT, fxDt = o.fxDt || 0; wakes.begin(); picture++; warded.length = 0; spread(dt); for (const c of corpses) if (c.foam != null) wakes.wade(c.x, c.foam + 0.12, c.z, (c.info ? c.info.len * 0.62 : 10) * c.s, 0.34 * clamp(c.life - c.t, 0, 1), c.id); // (foam stands round a wreck in the water)
    crowd.begin(standsAt);
    if (stepped) { if (stepT >= 0 && g.t > stepT) stepGap += (clamp(clock - stepAt, 1 / 250, 0.12) - stepGap) * 0.35; stepT = g.t; stepAt = clock; }
    const glide = Math.min(1, (clock - stepAt) / stepGap); bodies = steps.stat.posed; steps.stat.posed = 0; flip ^= 1; // (bodies: how many bodies of their own the last picture had)
    for (const u of g.units) {
      if (!u.alive || !o.seeable(u)) continue;
      let r = objs.get(u.id);
      if (!r) { objs.set(u.id, r = newUnit(u)); life.arrived(r); }
      r.o = u; r.seen = true; r.pic = picture;
      if (r.tx == null || len2(u.x - r.tx, u.y - r.ty) > 40) { r.ox = r.tx = u.x; r.oy = r.ty = u.y; } // new, or moved too far to glide
      else if (stepped) { r.ox = r.tx; r.oy = r.ty; r.tx = u.x; r.ty = u.y; }
      let ux = r.ox + (r.tx - r.ox) * glide, uy = r.oy + (r.ty - r.oy) * glide; // where it is drawn
      const j = r.j, udt = j ? impact.pace(r, dt, fxDt) : dt; if (j) { impact.hold(r, ux, uy, fxDt); ux += j.dx; uy += j.dy; } // (a hard blow stops it for a moment, its own clock too: impact.js)
      r.bx = ux; r.by = uy; if (u.fly && u.def) { wing.push(r); if (r.sky) { ux += r.sky.x; uy += r.sky.z; } if (aloft.cut) r.vx = null; } else { if (r.ax || r.ay) { ux += r.ax * (off + apart); uy += r.ay * (off + apart); } if (u.def && (u.def.r || 0) > 12 && r.hd) { const h = world.hG(ux, uy); if (r.hd - h > 32) tall.push([X(ux), h, Z(uy), u.def.r, r.hd - h]); } } // (a step aside in a crowd: crowd.js; on the march his legs carry him there too)
      let gx = r.vx == null ? 0 : ux - r.vx, gy = r.vx == null ? 0 : uy - r.vy; if (gx * gx + gy * gy > 1600) gx = gy = 0; // ... and how far that is from the last picture
      r.vx = ux; r.vy = uy;
      if (r.kx) { ux += r.kx; uy += r.ky; } // knocked back by a hit, springing back (knock())
      const foe = u.aim && u.aim.alive ? u.aim : null, fd = foe ? len2(foe.x - u.x, foe.y - u.y) : 1e9; if (r.skin && r.sa && !u.fly) fights(r, u, foe, fd, dt);
      if (r.sa && r.sa.atk >= 0 && r.skin && u.weapons && u.weapons[0] && u.weapons[0].melee) { const q = r.sa.atk - beatOf(r.skin.pk, r.sa.ac), k = clamp(q < 0 ? 1 + q / 0.26 : 1 - (q - 0.3) / 0.45, 0, 1), big = (u.r || 5) + ((foe && foe.r) || 5) - 10, L = (r.skin.mount ? 2.4 : clamp(fd - 14 * (1 + 0.6 * off) - big * 0.8, 2, u.def && u.def.commander ? 9 : 7)) * k * k * (3 - 2 * k); ux += Math.cos(r.yaw) * L; uy -= Math.sin(r.yaw) * L; } // (he throws his weight behind a blow: as long a step in with it as brings his weapon to the foe, and back)
      const d = u.def || {}, dx = u.x - r.px, dy = u.y - r.py, step = len2(gx, gy);
      const simDt = r.gt != null ? g.t - r.gt : 0; r.gt = g.t; // (sim seconds since the last picture: most pictures fall between two steps)
      // On the move: its last steps in the sim took it somewhere (held up for a moment in a column it stays in its stride; while it
      // stands and fights, a nudge from the crowd is no walk). Never ask one picture against the last: at 220 pictures a second the sim
      // (30 Hz) moves it in one of seven, so until 2026-12-24 units on a fast screen counted as standing and glided along without a step.
      // r.gv: how fast it goes, for the choice of its gait
      const halted = u.moving === false, was = r.goT != null && r.gt0 - r.goT < (halted ? 0.07 : 0.2);
      if (stepped && simDt > 0) {
        const v = len2(r.tx - r.ox, r.ty - r.oy) / simDt;
        if (halted ? len2(r.wx, r.wy) > 4 && v > 1 : v > 1) { r.gv = was ? r.gv + (v - r.gv) * Math.min(1, simDt * 3) : v; r.goT = g.t; }
        r.gt0 = g.t;
      }
      const moved = r.goT != null && g.t - r.goT < (halted ? 0.07 : 0.2);
      let want = r.yaw;
      if (u.plane && u.head != null) want = -u.head;
      else if (d.sea && u.hx != null) want = Math.atan2(-u.hy, u.hx); // a ship: the sim's own heading (it turns slowly to lay its guns; a nudge from another hull does not turn it)
      else if (d.sea) { if (moved) want = Math.atan2(-dy, dx); }
      else if (u.fly) { if (moved || r.flyA == null) r.flyA = moved ? Math.atan2(-dy, dx) : r.yaw; want = r.flyA + lane(u, 0.7548777) * 0.24 + Math.sin(clock * 0.27 + u.id * 1.7) * 0.06; } // (no two hold quite the same course)
      else {
        // On land it faces its target while it fights, however the crowd pushes it, and for half a second after (r.aimT); on
        // the way it faces where it is going over a few steps (r.wx, r.wy), never each nudge. Before, a soldier in a crowd
        // twisted to every push (2026-12-22: twice the turning, tools/move-check.js counts it as fidget).
        if (stepped && simDt > 0) { const e = Math.min(1, simDt * 5); r.wx += ((r.tx - r.ox) / simDt - r.wx) * e; r.wy += ((r.ty - r.oy) / simDt - r.wy) * e; }
        const v = len2(r.wx, r.wy), pace = u.spd || d.speed || 20;
        if (u.aim && u.aim.alive) { r.aimT = 0.5; r.aimA = Math.atan2(-(u.aim.y - u.y), u.aim.x - u.x); } else if (r.aimT > 0) r.aimT -= simDt;
        if (r.aimT > 0 && !d.turret && (!u.moving || v < pace * 0.65)) want = r.aimA;
        else if (u.moving !== false && v > pace * 0.25) want = Math.atan2(-r.wy, r.wx);
      }
      const dd = wrap(want - r.yaw), turnRate = dt > 0 ? dd / dt : 0, turning = turned(r.f2 || r.f1, dd, udt);
      r.yaw = wrap(r.yaw + (u.plane ? dd : turning));
      // turning on the spot (a new target behind it): the feet step round, a few paces of the walk, instead of the body
      // spinning on planted feet (r.turnT: how long it still counts as stepping)
      const turn = u.fly ? 0 : Math.abs(turning);
      // how far its feet have to carry it: what it moved along the way it faces (backing off: backwards), and some steps for going sideways
      const cy = Math.cos(r.yaw), sy = Math.sin(r.yaw), along = gx * cy - gy * sy, aside = Math.abs(gx * sy + gy * cy);
      let go = along + (along < 0 ? -1 : 1) * Math.max(0, aside - Math.abs(along) * 0.5);
      if (!moved && dt > 0 && turn / dt > 1.2) { r.turnT = 0.25; go += turn * 3.5; } else if (r.turnT > 0) r.turnT -= dt;
      if (d.sea && u.gunA != null) r.aux += wrap(wrap(-u.gunA - r.yaw) - r.aux) * Math.min(1, dt * 10); // a ship's turrets: the sim's gun bearing (they traverse slowly, and fire once they bear)
      else if (u.aim && u.aim.alive) { const w2 = Math.atan2(-(u.aim.y - u.y), u.aim.x - u.x); r.aux += wrap(w2 - r.yaw - r.aux) * Math.min(1, dt * 4); } else r.aux += -r.aux * Math.min(1, dt * 1.5);
      r.mv += ((moved && !u.fly ? 1 : 0) - r.mv) * Math.min(1, dt * 6);
      r.ph += step * (STRIDE[u.cls] || 0.5);
      r.spd += ((udt > 0 ? step / udt : 0) - r.spd) * Math.min(1, udt * 8);
      const gait = GAIT; gait.moving = moved || r.turnT > 0; gait.walk = moved && u.moving !== false && r.spd > (u.spd || d.speed || 20) * 0.35; gait.go = go; gait.spd = r.gv; gait.rests = false; gait.own = 0;
      r.act = Math.max(0, r.act - udt * (u.cls === 'arm' || u.cls === 'veh' ? 2.2 : 2.8));
      // a blow taken: a warm flash, as strong as the share of its health it lost (a bullet on a tank barely shows). Not for what a hit
      // took: that has its own flash and flinch, when it lands (impact.js: j.told, when the sim last named it in a hit)
      const lost = u.hp < r.hp - 0.5, told = !!j && g.t - j.told < 0.05, hurt = j && j.flinch || lost && !told; if (j) j.flinch = false; gait.hurt = !!hurt;
      if (lost && !told) r.fl = Math.max(r.fl, clamp((r.hp - u.hp) / (u.maxHp || 100) * 2, 0.05, 0.26)); r.hp = u.hp; r.fl = j && j.lit ? j.fk : Math.max(0, r.fl - dt * 6);
      if (stepped) impact.foresee(r, u); // (a blow, a spell or a heavy beam that is coming: he winds up for it)
      const plain = unitScale(d), more = larger(d); // (its true size, and how much larger than life it is drawn)
      r.vs = foe && r.fr && r.fr.k > 0.3 && fd < 34 + (u.r || 5) ? foe.id : -1;
      if (!u.fly && !d.sea) crowd.add(r, Math.max((d.r || 5) * (1 + 0.42 * apart), (r.skin && r.skin.room) || 0) * more * (ROOM[d.cls] || 0.8) * (1 + (r.fr ? r.fr.k : 0) * (0.24 * off + 0.3 * apart)), moved);
      knockStep(r, udt);
      let y; const J = r.born ? life.born(r, u, r.alt || airOf(u)) : null; if (J) { ux += J.x; uy += J.y; } // on its way out of the building that made it, or cheering (lively.js)
      const q0 = u.fly ? r.sky : null; if (q0) q0.flag = aloft.cut ? q0.lead : q0.flag + (q0.lead - q0.flag) * Math.min(1, dt * 1.3);
      const us = plain * more * (J ? J.k : 1) * (q0 ? 1 + 0.1 * q0.flag : 1); // (the one that leads is drawn a tenth larger)
      if (u.fly) {
        const slow = (d.r || 10) > 13, to = Math.max(airOf(u) + (r.sky ? r.sky.y : 0) + (u.plane ? 0 : Math.sin(clock * (slow ? 0.55 : 1.2) + u.id * 2.4) * (slow ? 2.4 : 1.7)), world.ceil(ux, uy) + 9); r.alt = r.alt && !aloft.cut ? r.alt + clamp(to - r.alt, -115 * dt, 80 * dt) : to; // (up and over a mountain; never faster than it could climb)
        y = r.alt;
        if (u.plane) r.bank += (clamp(-turnRate * 0.45, -0.8, 0.8) - r.bank) * Math.min(1, dt * 5);
        else r.bank += (clamp(-turnRate * 0.4, -0.24, 0.24) + Math.sin(clock * (slow ? 0.5 : 1.3) + u.id) * (slow ? 0.03 : 0.05) - r.bank) * Math.min(1, dt * 2.5); // (it leans into its turn, a big one slowly)
      } else if (d.sea) { // afloat: a slow heave and roll (big hulls move less), heeling a little into a turn; a submarine runs awash
        const k = 1 / Math.sqrt(Math.max(1, (d.r || 10) / 8));
        y = world.water + Math.sin(clock * 1.5 + u.id * 1.7) * 0.35 * k - (d.sub ? 0.3 : 0);
        splash.rock(X(ux), Z(uy), r.yaw, Math.sqrt(Math.max(1, (d.r || 10) / 8)), ROCK); y += ROCK.y; r.kp += (ROCK.pitch - r.kp) * Math.min(1, dt * 8); // (a blast's waves reach it)
        r.bank += (Math.sin(clock * 1.1 + u.id) * 0.045 * k + clamp(turnRate * 0.1, -0.1, 0.1) + ROCK.roll - r.bank) * Math.min(1, dt * (4 + 60 * Math.abs(ROCK.roll)));
      } else y = world.hU(ux, uy);
      if (J) y += J.h;
      const c = TEAM[u.side] || TEAM[0], wx = X(ux), wz = Z(uy); // (wx, y, wz: where it stands in the picture's world)
      // an animated model: a flying unit only gets a flying one (fly: true, a beast on the wing), a walker only a walker
      let sk = skinFor(u.key, ownerRace(u, d), u.id); if (sk && !sk.fly !== !u.fly) sk = null;
      const mm = !sk && mach && mach.model(u, d), whole = j && j.q ? SQUASH * (1 + j.q) : 1e5;
      if (mm && !u.fly && !d.sea && !mm.d.legs && !mm.d.hover) y += brk.ride(r, wx, wz, r.yaw, (d.r || 8) * 0.9, dt) - 0.35 * us; // (rubble: it rides up and over; soft ground: tracks and wheels sink in a hand's breadth)
      const cart = !sk && !mm && CART[u.key], crew = cart && skinFor(cart.crew, ownerRace(u, d), u.id);
      if (sk && u.fly) { // a beast on the wing: its flight loop (wing beats) by the clock, banking into turns like a plane
        r.skin = sk;
        drawSkin(r, sk, { moving: u.plane || r.spd > 4, hurt, bank: r.bank }, wx, y, wz, us, c, 1, r.fl, 0, udt); if (!J && cam.dist < 1400) under.put(null, wx, wz, y - world.hG(ux, uy), r.yaw, us, c, 1, 1, (d.r || 9) * 1.5);
      } else if (sk) {
        // (how much of a body of its own it gets goes by its true size, not by how large it is drawn from afar)
        const size = plain * (sk.mount || sk.beast ? 1.5 : 1) * (sk.scale || 1), own = ownNow(r, J, wx, y, wz, size), K = r.kept;
        const rests = own > 0 && dt < 1 / 95 && bodies > REST_MANY && ownFar > REST_AT; // (ownFar: how far off it is, ownShare)
        if (K && K.on && rests && clock - K.t < 0.015 && r.skin === sk && ((u.id + flip) & 1)) { K.dt += udt; K.step += step; K.hurt = K.hurt || hurt; sameSkin(r, sk, c, r.fl); }
        else {
          let dt1 = udt, step1 = step, hurt1 = hurt; if (K) { dt1 += K.dt; step1 += K.step; hurt1 = hurt1 || K.hurt; K.dt = K.step = 0; K.hurt = false; } // (with the time it has rested)
          r.skin = sk; gait.hurt = !!hurt1; const st = own > 0 ? ownGait(r, u, own, step1, moved, gait, hurt1, dt1) : gait; st.rests = rests;
          drawSkin(r, sk, st, wx, y, wz, us, c, 1, r.fl, 0, dt1);
        }
        // (in the thick of others the circle all but goes: whose man he is, his cloth says. A giant, a hero and whoever is picked keep more of theirs)
        const th = clamp((r.near - 0.6) / 2.6, 0, 1) * (o.sel === u ? 0 : d.cls === 'arm' || d.commander ? 0.6 : 1), T = r.ts;
        rings.put(r, wx, wz, skinDiscR(d, sk) * plain * (1 + LARGER.ring * off), c, 1 - 0.93 * th * (2 - th), 0, 1 - 0.12 * th, th);
        if (T && T.sk) r.hd = sk.mount ? T.b.y + 1.5 * T.b.s * T.b.sy : T.b.y + (sk.h || 1.8) * T.b.s * T.b.sy; // (the top of his head: his bar hangs there, api.head)
      } else if (crew) { // a low-poly engine pushed by an animated crewman (the carriage alone, the soldier behind it)
        const gm = cart.model && BLD.ready && BLD.models.get(cart.model), sc = us, lx = (gm ? cart.atM : cart.at) * sc;
        const cp = gm ? pools.still.get('bp:' + cart.model, () => ({ geo: bldGeometry(gm), mat: bldMaterial(gm) })) : unitPool(u, cart.look);
        r.skin = crew; r.cart = { pool: cp, at: lx }; const T = r.tc || (r.tc = {}); T.x = wx; T.y = y; T.z = wz; T.yaw = r.yaw; T.s = sc; // (tc: cartMouth)
        cp.put(wx, y, wz, r.yaw, sc, r.ph, r.mv, r.act, c[0], c[1], c[2], r.fl, r.aux, r.bank / HALF + r.kr, 0, whole, r.kp);
        r.hd = y + 15 * sc; drawSkin(r, crew, gait, wx + lx * Math.cos(r.yaw), y, wz - lx * Math.sin(r.yaw), sc, c, 1, r.fl, 0, udt);
      } else if (mm) { // a real war machine or aircraft
        const own = !u.fly && mach.walks(mm) ? ownNow(r, J, wx, y, wz, clamp((mm.d.top || 13) * plain / 13, 1, 2.5)) : 0;
        mach.draw(r, u, d, mm, wx, y, wz, us, c, udt, o, go, own > 0 ? ownGait(r, u, own, step, moved, gait, hurt, udt) : gait);
        if (u.fly && !J && cam.dist < 1400) under.put(r.mach && r.mach.src, wx, wz, y - world.hG(ux, uy), r.yaw, us, c, 1); // (what flies lays its shade on the ground below it, clouds or not: underwing.js)
        r.hd = y + (mm.d.top || 12) * us; if (!u.fly && !d.sea) {
          const q = r.mach && r.mach.src && /^(tracked|wheeled)$/.test(mm.d.kind) ? geoInfo(r.mach.src) : null;
          if (!q || q.len < q.halfW * 2.3) rings.put(r, wx, wz, clamp((d.r || 9) * 0.95, 5, 20) * us, c, 0, 0, mm.d.hover ? 0.6 : 1.15);
          else { const R = clamp(q.halfW * 1.22, 4, 20) * us, L = Math.min(q.len * 0.27, q.halfW * 1.1) * us, cx = Math.cos(r.yaw) * L, cz = -Math.sin(r.yaw) * L; rings.put(r, wx + cx, wz + cz, R, c, 0, 0, 1.35); rings.put(r.rb || (r.rb = { o: u, gh: null }), wx - cx, wz - cz, R, c, 0, 0, 1.35); } // (one disc under its bow, one under its stern: between them the ground is darkest)
        } // (no ring: it is large and painted. But the ground under it is dark)
      }
      else {
        const pl = unitPool(u); pl.put(wx, y, wz, r.yaw, us, r.ph, r.mv, r.act, c[0], c[1], c[2], r.fl, r.aux, r.bank / HALF + (r.kr || 0), 0, whole, r.kp || 0);
        r.hd = y + (pl.top || 12) * us; if (pl.hull) { const T = r.th || (r.th = {}); T.hull = pl; T.x = wx; T.y = y; T.z = wz; T.yaw = r.yaw; T.s = us; T.aux = r.aux; T.roll = r.bank; } // (a ship: shipMouths)
        if (pl.sm && pl.sm.d.smoke && fxDt > 0) funnels(r, u, d, pl, wx, y, wz, us, fxDt);
      }
      if (cam.dist < 430) inLens(wx, y + 5, wz, d.r || 5);
      if ((d.commander || u.cls === 'arm' || u.cls === 'cav') && !u.fly && !d.sea && !J) standards.put(r, d, wx, y, wz, us, c, udt);
      if (u.home && !u.fly && (u.shotT > g.t || u.hurtT > g.t - 2)) rings.put(r.hm || (r.hm = { o: u, gh: null }), wx, wz, discR(d) * plain * (1.24 + 0.06 * Math.sin(clock * 5 + u.id)), HOME_GLOW, 1, 0.5, 0); // fighting for its home: a warm ring, pulsing
      if (u.rootT > g.t && !u.fly) pools.still.get('fx:roots', rootsGeometry).put(wx, y, wz, clock * 0.2 + u.id, Math.max(0.8, (d.r || 5) / 5) * plain, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1e5); // held by Elf roots
      front.warm(wx, wz, u.fly ? 0 : hurt || r.act > 0.05 || (!moved && u.aim && u.aim.alive) ? 1 : 0.04, fxDt, u.side, d.r, u.aim && u.aim.alive ? u.aim : null); // (where the fight is: the clouds open over it)
      if (!u.fly && !d.sea && !moved && u.aim && u.aim.alive && u.weapons[0] && u.weapons[0].melee && Math.hypot(u.aim.x - u.x, u.aim.y - u.y) < 30) blows.stand(wx, y, wz); // (in a melee their feet stir the ground)
      if (lowFog && !u.fly) lowFog.unit(wx, wz, d.r || 5, r.spd, fxDt, r.act); // it parts the low fog, which closes up behind it
      // in the water (water.js, splash.js): a ship's wake, the foam along its hull and the spray off its bow; the rings round whoever wades, his
      // splashing steps, and once he is out the drops that run off him
      if (d.sea) {
        const L = (d.r || 10) * (d.sub ? 1.3 : 1.15), fwd = splash.sees(wx, y, wz, L * 2);
        if (!d.swim) wakes.ship(wx, world.water + 0.2, wz, r.yaw, L, clamp(r.spd / 6.5, 0, 1) * (d.sub ? 0.7 : 1)); if (fwd) splash.ship(r, wx, wz, r.yaw, L, (d.r || 10) * 0.32, r.spd, fxDt, d.sub || d.swim, fwd < 1100);
      } else if (!u.fly) {
        const wl = world.surface(ux, uy), R = d.r || 5;
        if (wl != null) { const deep = clamp((wl - world.hS(ux, uy) - 0.8) / 3, 0, 1); if (deep > 0) wakes.wade(wx, wl + 0.12, wz, R * 1.7 + 2, clamp(r.spd / 28, 0.1, 0.5) * deep, u.id); /* (no ring of foam on the wet sand at the water's edge) */ const e = splash.sees(wx, y, wz, R * 3); if (e) splash.wade(r, wx, wz, wl, R, r.spd, r.spd > 3 && len2(r.wx, r.wy) > 2 ? Math.atan2(-r.wy, r.wx) : r.yaw, clock, fxDt, u.cls === 'arm' || u.cls === 'veh', e < 700); else r.wet = 0; }
        else if (r.wet > 0) { const e = splash.sees(wx, y, wz, R * 3); if (e && e < 900) splash.drip(r, wx, y, wz, R, 12 * us, r.spd, r.yaw, fxDt, u.cls === 'arm' || u.cls === 'veh', e < 520); else r.wet = 0; }
      }
      // exhaust and dust
      if (fxDt > 0 && moved && (u.cls === 'arm' || u.cls === 'veh') && Math.random() < fxDt * 6) fx.dust(wx - Math.cos(r.yaw) * 8, y + 1, wz + Math.sin(r.yaw) * 8, 3, 0.35);
      // hooves kick up a little dust behind a mount at a trot or faster
      if (fxDt > 0 && moved && sk && r.spd > 14 && !u.fly && world.surface(ux, uy) == null) blows.feet(wx, y, wz, r.yaw, r.spd, (d.r || 5) * us, !!(sk.mount || sk.beast)); // (mud, dust or snow behind running feet: blows.js)
      if (fxDt > 0 && sk && sk.mount && r.spd > 25 && Math.random() < fxDt * 5) {
        const b = rnd(4, 9) * unitScale(d), sd = rnd(-2, 2);
        fx.dust(wx - Math.cos(r.yaw) * b + Math.sin(r.yaw) * sd, y + 2, wz + Math.sin(r.yaw) * b + Math.cos(r.yaw) * sd, 3, 0.2);
      }
      if (sk && fxDt > 0) smoke(r, sk, fxDt);
      if (d.shield && u.shMax > 0 || u.wardT > g.t && u.ward > 0) warded.push(u);
      r.px = u.x; r.py = u.y;
    }
    wakes.end();
    // gone: dead ones leave a body or a wreck; the rest just left our sight
    for (const r of objs.values()) {
      if (r.kind !== 'unit' || r.pic === picture) continue;
      objs.delete(r.o.id);
      if (r.o.alive === false && r.seen) corpse(r);
    }
    crowd.settle(dt, off + apart);
  }
  // ---------------------------------------------------------------- hits: a shove by the weapon's punch against the weight it lands on
  // A unit that is hit is pushed back a little and springs back (only where it is drawn; the sim's spot stays): the shot's
  // punch over the unit's weight, so a rifle bullet jolts a soldier, a cavalry lance shoves him, a shell rocks a tank on its
  // tracks and a bullet does nothing to it. Machines and the low-poly soldiers also tip with the blow (pitch and roll, rig
  // channels iE.x and fall); the soldiers' models flinch. A blast shoves everyone round it away from its middle.
  const PUNCH = { bullet: 1, arrow: 0.7, javelin: 1.6, bolt: 1.8, flak: 1.4, beam: 2, rocket: 8, shell: 11, ball: 9, bomb: 16, plasma: 9, vesper: 12 };
  const MASS = { inf: 1, hinf: 1.7, cav: 6, veh: 16, arm: 40 };
  const massOf = u => { const d = u.def || {}, s = unitScale(d) || 1; return (u.fly ? 10 : MASS[u.cls] || 2) * s * s * (d.r >= 15 && u.cls !== 'arm' && u.cls !== 'veh' ? 2.5 : 1); };
  const share = (dmg, u) => clamp(0.6 + 2 * (dmg || 0) / Math.max(1, u.maxHp || u.hp || 100), 0.6, 2);
  // k: punch over weight; (dx, dy): which way it is pushed (sim units); top: how fast it is thrown back at most (px a second)
  function knock(r, k, dx, dy, top = 60) {
    if (!(k > 0.04)) return;
    const u = r.o, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L; if (u.fly) return;
    const v = Math.min(top, k * 22); r.kvx += ux * v; r.kvy += uy * v; r.kx = r.kx || 1e-6; r.shoved = true;
    // which way that is for the model: along it (pitch: shoved back = nose up) and across it (roll toward the push)
    const f = ux * Math.cos(r.yaw) - uy * Math.sin(r.yaw), l = ux * Math.sin(r.yaw) + uy * Math.cos(r.yaw), w = Math.min(k * 4, 6);
    r.kpv -= f * w; r.krv += l * w / HALF;
  }
  // the shove springs back (a damped spring: quick for soldiers, slower for heavy hulls)
  function knockStep(r, dt) {
    if (!r.shoved || dt <= 0) return;
    const heavy = r.o.cls === 'arm' || r.o.cls === 'veh', W = heavy ? 10 : 13, Z2 = 2 * 0.55 * W;
    for (let i = 0, n = dt > 0.034 ? 2 : 1, h = dt / n; i < n; i++) {
      r.kvx += (-W * W * r.kx - Z2 * r.kvx) * h; r.kvy += (-W * W * r.ky - Z2 * r.kvy) * h; r.kx += r.kvx * h; r.ky += r.kvy * h;
      r.kpv += (-W * W * r.kp - Z2 * r.kpv) * h; r.krv += (-W * W * r.kr - Z2 * r.krv) * h; r.kp += r.kpv * h; r.kr += r.krv * h;
    }
    r.kp = clamp(r.kp, -0.3, 0.3); r.kr = clamp(r.kr, -0.25, 0.25);
    if (Math.abs(r.kx) + Math.abs(r.ky) + Math.abs(r.kvx) + Math.abs(r.kvy) + Math.abs(r.kp) + Math.abs(r.kpv) + Math.abs(r.kr) + Math.abs(r.krv) < 0.004) { r.kx = r.ky = r.kvx = r.kvy = r.kp = r.kpv = r.kr = r.krv = 0; r.shoved = false; }
  }
  // a hit event: the sim names the unit hit (id) and where the shot came from (sx, sy); without them, it came from ahead
  function hitKnock(e, rec) {
    const r = e.id != null ? objs.get(e.id) : null; if (!r || r.kind !== 'unit') return;
    const u = r.o, k = (e.melee ? clamp((e.dmg || 20) / 26, 0.6, 3) : (PUNCH[e.proj] || (e.type === 'blast' ? 9 : 1.2))) * share(e.dmg, u) / massOf(u);
    let dx = Math.cos(r.yaw), dy = -Math.sin(r.yaw); dx = -dx; dy = -dy; // (from the front: pushed back)
    if (e.sx != null) { dx = u.x - e.sx; dy = u.y - e.sy; }
    r.hitBy = { dx, dy, k, melee: !!e.melee, heavy: !e.melee && (PUNCH[e.proj] || 0) >= 7, y: r.hitAt, t: clock }; // (the last blow, for whoever dies of it: which way, how hard, how high up)
    if (rec) { knock(r, k * (1.3 + 2.6 * rec.I), dx, dy, 70 + 70 * rec.I); impact.shoved(r, rec); } else knock(r, k, dx, dy); // (rec: impact.js, which shoves the harder the harder the blow is for its Age, rec.I)
  }
  // recent blasts: who stood round them is shoved, and who died in them is thrown (by corpse())
  const booms = [];
  function blastKnock(e) {
    const R0 = (e.r || 14) * 1.5;
    booms.push({ x: e.x, y: e.y, r: e.r || 14, dmg: e.dmg || 100, t: clock, side: e.side }); if (booms.length > 40) booms.shift();
    for (const [, r] of objs) {
      const u = r.o; if (r.kind !== 'unit' || !u.alive || u.side === e.side) continue;
      const dx = u.x - e.x, dy = u.y - e.y, d = Math.hypot(dx, dy), R = R0 + (u.r || 5); if (d > R) continue;
      const f = 1 - d / R, k = PUNCH.shell * f * share(e.dmg * f, u) / massOf(u);
      knock(r, k, d > 0.5 ? dx : Math.cos(u.id * 2.4), d > 0.5 ? dy : Math.sin(u.id * 2.4)); impact.blasted(r, e, f);
    }
    falls.blast(X(e.x), world.hS(e.x, e.y) + 1, Z(e.y), e.r || 14, e.dmg || 100); // (the bodies lying there fly again)
  }
  const boomNear = (x, y) => { let best = null, bd = 1e9; for (let i = booms.length - 1; i >= 0; i--) { const b = booms[i]; if (clock - b.t > 0.4) break; const d = Math.hypot(x - b.x, y - b.y); if (d < b.r * 1.6 + 6 && d < bd) { bd = d; best = b; } } return best; };

  // ---------------------------------------------------------------- deaths
  // How a unit dies is picked from the blow that killed it (the sim's killType and killProj) and what it was:
  //   fall    shot or cut down: the soldier's own death (crumple to either side, thrown back), a low-poly one tips over
  //   thrown  in a blast: flung away from its middle, tumbling, and lands charred
  //   burn    by fire: falls, and burns for a while (flames, then smoke), blackening
  //   vapor   by energy weapons (Techgothic): a flash, blackened at once, and sinks away in glowing motes
  //   wreck   a vehicle: a fuel-and-ammunition blast, the turret may be blown off its ring and land beside the hull, which
  //           jolts, blackens and burns (flames from the engine deck, a column of black smoke, ammunition cooking off)
  //   topple  a walker or a giant machine: tips over with a crash of dust, then burns as a wreck
  //   plane   an aircraft: keeps flying, noses down in a rolling dive trailing fire and smoke, explodes where it hits the
  //           ground, skids, and burns as a wreck; a helicopter spins down (heli); a balloon or airship sinks burning (sink)
  // Wrecks stay on the field about a minute (soldiers 12 s), then sink into the ground.
  const GINFO = new WeakMap(); // per model geometry: does it have a turret (rig codes 4, 5), legs, its size
  function geoInfo(geo) {
    let g = geo && GINFO.get(geo); if (g) return g;
    g = { turret: false, legs: false, hip: 0, pivY: 6, pivX: 0, tR: 4, tH: 3, tD: 3, halfW: 6, len: 12, top: (geo && geo.userData.top) || 10 };
    const rg = geo && geo.attributes.rig, pos = geo && geo.attributes.position;
    if (rg && pos) {
      let z0 = 1e9, z1 = -1e9, x0 = 1e9, x1 = -1e9, tx0 = 1e9, tx1 = -1e9, ty1 = -1e9, tz0 = 1e9, tz1 = -1e9;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i), ty = Math.round(rg.getW(i)) % 16;
        if (z < z0) z0 = z; if (z > z1) z1 = z; if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (ty === 4 || ty === 5) { g.turret = true; g.pivY = rg.getY(i); g.pivX = rg.getX(i); if (ty === 4) { const y = pos.getY(i); if (x < tx0) tx0 = x; if (x > tx1) tx1 = x; if (y > ty1) ty1 = y; if (z < tz0) tz0 = z; if (z > tz1) tz1 = z; } }
        else if (ty === 1 || ty === 9 || ty === 11 || ty === 15) { g.legs = true; if (ty === 15) g.hip = rg.getY(i); }
      }
      g.halfW = Math.max(2, (z1 - z0) / 2); g.len = Math.max(4, x1 - x0); g.tR = tx1 > tx0 ? (tx1 - tx0) / 2 : 4;
      if (ty1 > -1e9) { g.tH = Math.max(1, ty1 - g.pivY); g.tD = Math.max(1, (tz1 - tz0) / 2); }
    }
    if (geo) GINFO.set(geo, g);
    return g;
  }
  // What a rolled or toppled hull lies on (2026-12-26: turned about the ground between its tracks it lay under the earth, and only its bottom plate showed, "a
  // bare dark slab"): how far it is to be lifted (model px) so that it touches the ground, rolled by a and pitched by p (rad). Thin things, an aerial, a
  // barrel's tip, dig in: the lowest 3 of a hundred of its points are let go
  const LOWS = new Float32Array(900);
  function lieOf(geo, a, p = 0, at = 0.03) { // (at: 0.95: how high its top is instead)
    const P = geo.attributes.position, n = P.count, st = Math.max(1, Math.ceil(n / LOWS.length)), c = Math.cos(a), s = Math.sin(a), cp = Math.cos(p), sp = Math.sin(p); let m = 0;
    for (let i = 0; i < n; i += st) LOWS[m++] = P.getX(i) * sp + (P.getY(i) * c - P.getZ(i) * s) * cp;
    const L = LOWS.subarray(0, m).sort(); return Math.max(0, at > 0.5 ? L[Math.floor(m * at)] : -L[Math.floor(m * at)]);
  }
  // how a hull thrown over comes to rest near the roll a: on its side, on its roof, or leaning on its turret, wherever its weight lies lowest
  const isVeh = u => u.cls === 'arm' || u.cls === 'veh';
  function deathStyle(u, d, info, living) {
    const kt = u.killType || 'blast', kp = u.killProj;
    if (living && u.fly) return 'drop'; // a flying beast and its rider drop out of the sky (drawCorpses)
    if (living && isVeh(u)) return 'fall'; // a giant or a beast falls and lies there: no wreck, fire or scorch
    if (u.fly) return u.plane ? 'plane' : /balloon|airship/.test(u.key) || d.look === 'balloon' ? 'sink' : 'heli';
    if (isVeh(u)) return info && info.legs && !info.turret ? 'topple' : 'wreck';
    if (kt === 'fire') return 'burn';
    if (kt === 'energy' || kp === 'beam' || kp === 'plasma' || kp === 'vesper') return 'vapor';
    if (kt === 'blast' || kp === 'bomb' || (kp === 'shell' && kt !== 'pen') || boomNear(u.x, u.y)) return 'thrown';
    return 'fall';
  }
  const bury = c => { if (c.bodies) { falls.bury(c.bodies); c.bodies = null; } }, room = () => { while (corpses.length > 260) bury(corpses.shift()); };
  // the houses round him stand in his way as he falls; the one he was walking through does not
  const walls = (x, y, z) => { brk.near(x, z, 12); return brk.inside(x, y + 5, z) ? 0xffff ^ WALLS : undefined; };
  function corpse(r) {
    const u = r.o, d = u.def || {}, veh = isVeh(u), ux = r.vx != null ? r.vx : u.x, uy = r.vy != null ? r.vy : u.y, x = X(ux), z = Z(uy);
    if (d.sea) { // a ship settles and rolls over as it goes down, burning; a submarine just sinks (drawCorpses: c.sea)
      room();
      const y = world.water;
      corpses.push({ skin: null, pool: unitPool(u), x, y, z, yaw: r.yaw, s: unitScale(d), t: 0, sea: true, sub: !!d.sub, big: d.r >= 15, life: 16, side: u.side, ph: r.ph,
        fall: (Math.random() < 0.5 ? -1 : 1), bank: r.bank, sx: ux, sy: uy, ch: 0, style: 'ship', len: (d.r || 10) * 1.15, under: false });
      splash.blast(x, z, d.r >= 15 ? 0.9 : 0.5);
      if (!d.sub) fx.blast(x, y + 3, z, d.r >= 15 ? 1.6 : 1, { wet: true, chunks: !d.fish, style: 'fuel', cols: ['#3a3a36', '#4d4a42', '#6b5636'] });
      return;
    }
    const y = u.fly ? r.alt : world.hU(ux, uy), pool = r.skin && r.sa ? null : (r.mach || unitPool(u)), info = pool ? geoInfo(pool.src) : null;
    const style = deathStyle(u, d, info, !!(r.skin && r.sa) && !r.cart);
    room();
    const big = d.r >= 15 || (info && info.len > 34), sc = drawnScale(d);
    const c0 = { skin: r.skin && r.sa ? r.skin : null, look: r.look, sa: r.sa, sm: r.sm, pool, info, style, x, y, z, yaw: r.yaw, s: sc, died: sc, def: d, t: 0, veh, fly: !!u.fly, big,
      life: veh || u.fly ? (big ? 70 : 55) : style === 'vapor' ? 5 : 12, side: u.side, mdl: r.tm && r.tm.mdl, ph: r.ph, fall: (Math.random() < 0.5 ? -1 : 1), bank: r.bank, sx: ux, sy: uy,
      roll: 0, pitch: 0, air: 0, vx: 0, vz: 0, vh: 0, ch: 0, burn: 0, key: u.key, id: u.id, plane: !!u.plane, o: u, aux: r.aux };
    const boom = boomNear(u.x, u.y);
    // a soldier's death clip (when it plays one): thrown off its feet by a blast, else the usual pick (a beast or a golem has only its
    // own: a man's clip on its bones would tear it apart)
    if (c0.skin && !c0.skin.beast && c0.sa && !c0.sa.dc && style === 'thrown') { const pre = (c0.skin.style && c0.skin.style.pre) || ''; const cl = (c0.skin.pk && c0.skin.pk.clips) || SKIN.clips; if (cl && cl[pre + 'death2']) c0.sa.dc = pre + 'death2'; } // (the clips of the skin's own Age pack)
    if (style === 'thrown') { // flung from the blast's middle (or back from where it faced), harder the closer and bigger
      let dx = boom ? u.x - boom.x : -Math.cos(r.yaw), dy = boom ? u.y - boom.y : Math.sin(r.yaw);
      if (Math.hypot(dx, dy) < 0.5) { const a = Math.random() * TAU; dx = Math.cos(a); dy = Math.sin(a); }
      const f = boom ? clamp(1.25 - Math.hypot(u.x - boom.x, u.y - boom.y) / (boom.r * 1.6 + 6), 0.35, 1) * clamp(Math.sqrt(boom.dmg / 150), 0.7, 1.8) : 0.6, v = rnd(26, 40) * f / Math.sqrt(massOf(u));
      c0.vx = dx / Math.hypot(dx, dy) * v; c0.vz = dy / Math.hypot(dx, dy) * v; c0.vh = rnd(24, 38) * f; c0.spin = rnd(5, 9) * (Math.random() < 0.5 ? -1 : 1); c0.ch = 0.3;
      // which way it lands on its back: away from the blast, as the model faces
      const fw = (dx * Math.cos(r.yaw) - dy * Math.sin(r.yaw)) / Math.hypot(dx, dy); c0.back = fw <= 0 ? 1 : -1;
    }
    // soldiers, riders, giants and beasts, those that fly too, fall as real bodies: from here on physics moves them (falls.js). Null: the clip of old
    if (c0.skin && r.ts && r.ts.q && r.ts.q !== 1) { const T = r.ts, q = T.q, w = Math.sqrt(q); T.b.sy /= q; T.b.sw *= w; T.m.sy /= q; T.m.sw *= w; T.q = 1; } // (killed while a blow had him squashed: he does not lie there flattened)
    if (c0.skin) c0.bodies = falls.fall(r, style, massOf(u), r.hitBy && clock - r.hitBy.t < 0.6 ? r.hitBy : null, style === 'thrown' && boom ? { x: X(boom.x), y: world.hS(boom.x, boom.y) + 1, z: Z(boom.y), r: boom.r, dmg: boom.dmg } : null, larger(d), walls(x, y, z));
    let c = c0; // (the one the death's effects play on)
    if (r.cart && c0.skin) { // a crewed engine: the carriage is wrecked where it stood, its crewman falls behind it
      c = { ...c0, skin: null, bodies: null, pool: r.cart.pool, info: geoInfo(r.cart.pool.src), style: 'wreck', life: 40 };
      corpses.push(c, { ...c0, style: 'fall', life: 12, x: x + r.cart.at * Math.cos(r.yaw), z: z - r.cart.at * Math.sin(r.yaw) });
    } else corpses.push(c0);
    if (c0.skin && !r.cart && !u.fly && style !== 'vapor' && (u.age || d.age || 1) <= 2) strewn.fell(c0, d, u.key, ownerRace(u, d));
    // the men who served a gun (machines.js) go down with it: thrown off their feet, away from it, when it blows up
    if (r.mach && r.crew && !u.fly) for (const [i, m] of r.crew.entries()) {
      const b = m.skin && m.sa && m.ts && m.ts.b; if (!b) continue;
      const st = /^(fall|burn|vapor)$/.test(style) ? style : 'thrown', pre = (m.skin.style && m.skin.style.pre) || '', cl = (m.skin.pk && m.skin.pk.clips) || SKIN.clips, q = Math.hypot(b.x - x, b.z - z) || 1, v = st === 'thrown' ? rnd(14, 26) : 0;
      if (st === 'thrown' && !m.sa.dc && cl && cl[pre + 'death2']) m.sa.dc = pre + 'death2';
      const bodies = falls.fall({ ts: m.ts, sa: m.sa, sm: null, spd: r.spd, wx: r.wx, wy: r.wy, o: { id: 1e6 + u.id * 16 + i } }, st, 1, null, st === 'thrown' ? { x, y: world.hS(ux, uy) + 1, z, r: 10, dmg: 150 } : null, larger(d), walls(b.x, b.y, b.z));
      corpses.push({ ...c0, skin: m.skin, bodies, sa: m.sa, sm: null, pool: null, info: null, style: st, life: st === 'vapor' ? 5 : 12, x: b.x, y: b.y, z: b.z, yaw: m.yaw, vx: (b.x - x) / q * v, vz: (b.z - z) / q * v, vh: v ? rnd(16, 28) : 0, back: 1, ch: v ? 0.2 : 0, burn: st === 'burn' ? rnd(2.5, 4) : 0 });
    }
    const ageOf = u.age || d.age || 1, powder = ageOf <= 2, plasma = ageOf >= 5 && (u.killType === 'energy');
    if (c.style === 'drop' || (c.style === 'fall' && c0.skin && veh)) { // a living thing (a giant, a beast, a golem): it falls and lies there, no blast or scorch; a flyer drops first
      if (c.style !== 'drop' && !c0.bodies) fx.dust(x, y + 2, z, c0.big ? 6 : 4, c0.big ? 0.5 : 0.35);
    } else if (c.style === 'wreck' || c.style === 'topple') {
      const k = big ? 2.6 : u.cls === 'arm' ? 2 : 1.4; // (a fireball about the size of the hull)
      fx.blast(x, y + Math.max(3, (info ? info.top * 0.55 : 4) * sc), z, k, { style: plasma ? 'plasma' : 'fuel', cols: ['#2e2d2a', '#45423b', '#5e5a50', '#6b5636'] }); // (from the hull's top half: not hidden in it)
      fx.chunks(x, y + 6, z, big ? 4 : 2, 26, ['#2a2927', '#3c3a35'], { size: 1.6, smoke: true, life: 1.6 });
      world.mark(u.x, u.y, (d.r || 10) * 1.3, 'ash'); world.wreck(u.x, u.y, 13 * k, 160 * k, true); // (what stands beside it goes with it. Ash: the black is dark()'s and goes with the wreck; a scorch left a tarred hole where one had long sunk)
      c.burn = rnd(8, 14) * (big ? 1.4 : 1); c.cook = u.cls === 'arm' ? Math.floor(rnd(1, 3.99)) : Math.floor(rnd(0, 2.5)); c.cookT = rnd(0.7, 1.6);
      // the turret goes up: thrown aside, tumbling, and lands beside the hull (more often off a heavy tank killed by a penetrator)
      const ki = u.killType;
      const ci = c.info;
      if (ci && ci.turret && c.style === 'wreck' && Math.random() < (u.cls === 'arm' ? (ki === 'pen' || ki === 'blast' ? 0.85 : 0.66) : 0.48)) {
        // where it ends: upside down, on its side or upright, beside the hull; its flight is timed to land so
        const side = Math.random() < 0.5 ? -1 : 1, q = Math.random(), end = q < 0.45 ? Math.PI : q < 0.85 ? HALF : 0;
        const rest = -(ci.pivY - (end === Math.PI ? ci.tH : end === HALF ? ci.tD : 0.2)), vh = rnd(55, 80) * (big ? 1.1 : 1);
        const T = (vh + Math.sqrt(vh * vh - 300 * rest)) / 150, turn = side * (end + (Math.random() < 0.35 ? TAU : 0));
        c.pop = { t: 0, T, vh, lift: 0, side: 0, to: side * (ci.halfW + ci.tR + ci.tD) * rnd(0.75, 1.05), turn: 0, end: turn, rest, done: false };
      }
      if (c.style === 'wreck' && u.cls === 'veh' && !c.pop && boom && boom.dmg >= 300 && Math.random() < 0.5) { const roof = Math.random() < 0.16; c.flip = c.fall * (roof ? rnd(1.72, 1.88) : rnd(0.3, 0.46)); c.dug = !roof; c.vh = rnd(18, 30); } // a light vehicle rolled over by a big blast: onto its roof, or heaved up with one side dug in (2026-12-27: never on its edge, where a hull is a bare slab with its belly to the lens)
      c.ch = 0.15; if (c.style === 'wreck') { undermine(c, ux, uy); if (lot(c.id, 107) < 0.4 && LANDS.indexOf(landAt(x, z)) !== 2) world.fallen(ux, uy, ci ? ci.halfW * c.s : 8, c.yaw); } // (its ruts lead up to it: two in five, and none in the snow, where they were black bars that outlasted ten wrecks)
    } else if (style === 'plane' || style === 'heli' || style === 'sink') {
      const sp = Math.max(style === 'plane' ? 70 : 12, r.spd || 0);
      c.vx = Math.cos(r.yaw) * sp; c.vz = -Math.sin(r.yaw) * sp; c.vh = style === 'plane' ? rnd(-4, 6) : 0; c.spinV = style === 'heli' ? rnd(2.5, 3.5) * c.fall : 0;
      c.rollV = style === 'plane' ? rnd(1.2, 2.6) * c.fall : 0; c.pitchV = style === 'plane' ? -rnd(0.45, 0.75) : 0; c.air = 1;
      fx.blast(x, y, z, big ? 1.2 : 0.8, { air: true, style: plasma ? 'plasma' : 'fuel', chunks: false });
      fx.chunks(x, y, z, big ? 3 : 2, 22, ['#3c3a35', '#5e5a50', '#2a2927'], { size: 1.3, smoke: true, life: 1.4 }); // a wing tip, a panel
      c.ch = 0.2;
    } else if (style === 'vapor') {
      fx.flash(x, y + 6, z, '#bfefff', 12, 0.12); fx.motes(x, y + 4, z, 10, '#9fe8ff', 4); fx.spark(x, y + 6, z, 4, 30, '#bfe6ff'); c.ch = 0.75;
    } else if (style === 'burn') {
      c.burn = rnd(2.5, 4); fx.fire(x, y + 1.5, z, 3, 0.6);
    } else if (style === 'thrown') {
      fx.dust(x, y + 2, z, 3, 0.35);
    } else if (!c0.bodies) fx.dust(x, y + 2, z, 2.4, 0.3); // (a real body stirs the dust where it lands)
  }
  // A wreck has a story of its own (by its id): a third blaze out of their hatches and engine deck under a rolling black column, most flare up once and then only lick, the
  // rest go out at once; all of them smoulder for a while, glow in their cracks and at the end smoke thinly. The fire has its seats, one to three places of the hull
  const lot = (id, k) => { const v = Math.sin(id * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
  const SEATS = [[0.24, 0, 0.4], [0.52, 0, 0.3], [0.46, 1, 0.5], [0.78, 0.34, 0.24]]; // how far along the hull from its back, how far out from its middle, how long a bed: engine deck, turret ring, running gear, front hatch (near.js burntOut glows in the same places)
  const storyOf = c => c.story || (c.story = (() => {
    const r = k => lot(c.id, k), q = r(1), kind = q < (c.big ? 0.42 : 0.3) ? 0 : q < 0.74 ? 1 : 2, first = kind ? (r(2) * 4) | 0 : r(2) < 0.65 ? 0 : 1, seats = [first];
    if (kind === 0) seats.push(first ? 0 : 1, r(3) < 0.5 ? 2 : 3); else if (kind === 1 && r(3) < 0.4) seats.push((first + 1 + ((r(4) * 3) | 0)) % 4);
    return { kind, seats, side: c.look ? (Math.floor((c.look.n % 1) * 31) % 2 ? 1 : -1) : r(5) < 0.5 ? 1 : -1, blaze: [12 + 9 * r(6), 1.6 + 1.6 * r(6), 0.8][kind], last: [26 + 11 * r(7), 11 + 11 * r(7), 3][kind], next: [0, 0, 0], at: null, wait: 0, form: [[2.2, 0.5, 0], [0.5, 1.45, 0], [0.9, 0.34, 0], [0.42, 1.5, r(9) < 0.5 ? -0.75 : 0.75]][(r(8) * 4) | 0] }; // (form: a low bed along the hull, one tall lick, embers that only smoulder, a jet of gas blown out of a hatch)
  })());
  const sinceHit = c => c.t - (c.hitT || 0);
  // how hard it burns now, 0 .. 1
  const blazing = c => { const q = storyOf(c), T = sinceHit(c); return (T < q.blaze ? [1, 0.85, 0.6][q.kind] : Math.max(0, 1 - (T - q.blaze) / (q.last - q.blaze)) * [0.85, 0.5, 0.4][q.kind]) * (c.fed == null ? 1 : c.fed) * clamp(1.5 - 2 * (c.sunk || 0), 0, 1); };
  // A dozen burning hulls in one picture lead the eye nowhere (2026-12-27). One of them is the great fire (fx.js great: the widest, nearest to the middle): it burns as it likes, in a lake of its own fuel; the newest three others have a small seat of fire, each less than the one
  // before it, the rest a thread of smoke, the oldest nothing. (fed: how much of its fire a wreck keeps; it goes down over a second or two, never at once)
  const SOOTY = [0.02, 0.018, 0.016], FEDS = [0.5, 0.3, 0.17]; let burners = 0;
  const feed = (c, dt) => { if (c.air || c.gone || !/^(wreck|topple|plane|heli|sink)$/.test(c.style)) return; const inIt = splash.sees(c.x, c.y, c.z, 12), to = inIt ? fx.great(c.fire) ? 1.25 : FEDS[burners] || 0 : 0.6; if (inIt) c.rank = burners++; c.fed = c.fed == null ? Math.max(to, 0.5) : c.fed + (to - c.fed) * Math.min(1, dt * 0.9); };
  // it stands in its own dark: no light gets under it; round it the turf is burnt in ragged tongues, and as it burns down pale ash lies along their ends (rings.js: a glow below 0 says how much)
  const dark = (c, T) => { const k = clamp(1.25 - 1.6 * (c.sunk || 0), 0, 1); rings.put(c.dk || (c.dk = { o: c, gh: null }), c.x, c.z, (c.info ? clamp(c.info.len * 0.5, 6, 34) : 9) * c.s, SOOTY, 0, -0.02 - 0.9 * clamp((T - 3) / 12, 0, 1) * k, 1.45 * Math.min(1, 0.4 + T * 0.5) * k, 1); };
  // How many dead machines a place can bear (2026-12-27: "units, wrecks, craters and bushes share size and contrast: halve the wrecks"). Of all that lie within reach of each other one is the landmark, the largest of
  // the freshest: it lies there whole and burns. Two or three more have lost half their plates and are a third in the earth. The rest goes under: sheet after sheet falls off it, its ribs settle into the ground, in some ten
  // seconds. So does every one at the end of its days (rot: how much of its plating is gone, sunk: how much of its height is in the earth, 0 .. 1. View only, as all of this is)
  const HULK = /^(wreck|topple|plane|heli|sink)$/, hulks = [], REACH2 = 250 * 250, ROT = [0.1, 0.36, 0.52, 0.66], SUNK = [0.05, 0.2, 0.32, 0.44]; let tidied = -9;
  function tidy() {
    if (clock >= tidied && clock - tidied < 0.4) return; tidied = clock; hulks.length = 0;
    for (const c of corpses) if (!c.skin && !c.bodies && !c.sea && !c.gone && !c.air && HULK.test(c.style)) { c.weigh = (c.info ? c.info.len : 20) * c.s * (0.45 + 0.9 * Math.exp(-sinceHit(c) / 14)) * (fx.great(c.fire) ? 1.35 : 1) * (1 - 0.6 * (c.sunk || 0)); hulks.push(c); }
    hulks.sort((a, b) => b.weigh - a.weigh);
    for (let i = 0; i < hulks.length; i++) { const c = hulks[i]; let n = 0; for (let j = 0; j < i && n < 9; j++) { const o = hulks[j], x = o.x - c.x, z = o.z - c.z; if (x * x + z * z < REACH2 && (o.sunk || 0) < 0.9) n++; } c.nth = n; }
  }
  function decay(c, dt) { // -> how far it is in the earth, px of its own height
    const T = sinceHit(c), n = c.nth || 0, age = clamp((T - 12) / 45, 0, 1), end = clamp((c.t - c.life + 17) / 14, 0, 1), off = n > 3; if (c.rot == null) { c.rot = 0; c.sunk = 0; }
    if (T > 2.5 && !c.air) { c.rot += clamp(Math.max(off ? 1 : ROT[n], 0.1 + 0.55 * age, end) - c.rot, 0, dt / (off ? 8 : 14)); c.sunk += clamp(Math.max(off ? (c.rot > 0.45 ? 1 : 0.2) : SUNK[n], 0.3 * age, end) - c.sunk, 0, dt / (off ? 9 : 16)); }
    if (c.sunk > 0.995) c.life = Math.min(c.life, c.t); return c.sunk;
  }
  // Its own weight: it settles into the ground as its tyres and springs burn away, and lists to one side
  // (2026-12-27, "wrecks nearly all at one angle": no two lie alike. It slews round as it is hit; half of them come to rest with a side torn open and dug in, nose or tail high, the others list a little)
  const leans = c => (lot(c.id, 29) < (c.big ? 0.4 : 0.62) ? 1 : 0), slew = c => (lot(c.id, 41) - 0.5) * (c.big ? 0.5 : 1.3);
  // The hole of what killed it lies under the side it leans to: it hangs over the rim (view only, like every crater here)
  const undermine = (c, ux, uy) => {
    const q = c.info, to = c.flip != null ? (c.dug ? c.fall : 0) : leans(c) ? (lot(c.id, 31) < 0.5 ? -1 : 1) : 0; if (!to || !q || !world.dent || world.surface(ux, uy) != null) return;
    const yw = c.yaw + (c.flip != null ? 0 : slew(c)), L = q.halfW * 1.25 * c.s * to; world.dent(ux + Math.sin(yw) * L, uy + Math.cos(yw) * L, clamp(q.halfW * 1.7 * c.s, 7, 26), clamp(q.halfW * 0.42 * c.s, 2, 5));
  };
  // a track shot off its wheels: a ribbon of links that ran out behind the hull, its end thrown over
  const trackOff = () => { const k = new Kit(6), M = F.METAL; let x = 0, z = 0, a = 0; for (let i = 0; i < 16; i++) { const up = i > 11 ? (i - 11) * (i - 11) * 0.2 : 0, o = { ry: a }; k.box(1.12, 0.34, 2.7, x, 0.02 + up, z, i % 5 ? '#211f1d' : '#2e2822', M, o); k.box(0.22, 0.13, 2.74, x, 0.36 + up, z, '#383531', M, o); if (i % 2) k.box(0.3, 0.3, 0.36, x + 0.12, 0.36 + up, z, '#2b2926', M, o); a += i < 4 ? 0.012 : i < 11 ? 0.075 : -0.04; x -= Math.cos(a) * 1.05; z += Math.sin(a) * 1.05; } return k.geometry(); };
  function shed(c) { // (which side it lost it on, and where the ribbon lies: once, when it has come to rest)
    const T = c.track || (c.track = (() => { const q = c.info, k = lot(c.id, 47); if (!q || !c.mdl || !c.mdl.d || c.mdl.d.kind !== 'tracked' || c.flip != null || k > 0.72) return { no: true };
      const yw = c.yaw0 + slew(c), side = lot(c.id, 53) < 0.5 ? -1 : 1, bx = -q.len * 0.3 * c.s, bz = side * q.halfW * 0.86 * c.s, cs = Math.cos(yw), sn = Math.sin(yw), x = c.x + cs * bx + sn * bz, z = c.z - sn * bx + cs * bz, g = (d, y0) => world.hS(x - cs * d + S.W / 2, z + sn * d + S.MID) - y0, y = g(0, 0), s = c.s * clamp(q.halfW / 6.5, 0.8, 1.7), L = 16 * s, e = g(L, y), hump = Math.max(0, g(L / 2, y) - e / 2); // (it lies over a hump of the ground, not under it)
      return { x, z, y: y + 0.12 + hump * 0.8, yaw: yw + side * 0.1, pitch: -Math.atan2(e, L), s }; })());
    if (!T.no) pools.still.get('x:track', () => ({ geo: trackOff(), o: { shadow: false } })).put(T.x, T.y - Math.max(0, (c.sunk || 0) - 0.5) * 3.2, T.z, T.yaw, T.s, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0.35, 1e5, T.pitch);
  }
  // what flew off it lies about it within its own length, half in the earth: a road wheel, a hatch's lid, a bent sheet, a strut (one model, turned and sized another way each time; one draw, no shadow of its own)
  const litter = () => {
    const k = new Kit(11, { jit: 0.16 }), M = F.METAL, S = '#36322e', A = '#625b51', R = '#45372b';
    k.push().at(-2.7, 0.5, 1.3).rot(0.44, 0.3, 0.2); k.cyl(1.9, 1.9, 0.9, 0, -0.45, 0, S, 11, M); k.cyl(1.35, 1.35, 0.16, 0, 0.45, 0, A, 9, M); k.cyl(0.5, 0.42, 0.4, 0, 0.5, 0, S, 6, M); k.pop();
    k.push().at(2.8, 0.4, -1.5).rot(-0.55, 0.8, 0.4); k.cyl(1.5, 1.5, 0.26, 0, -0.1, 0, R, 10, M); k.cyl(1.05, 0.95, 0.16, 0, 0.16, 0, A, 9, M); k.box(0.9, 0.3, 0.24, 0, 0.3, 0, S, M); k.pop();
    k.push().at(0.5, 0, 3).rot(0.22, -0.5, 0.42); k.box(1.9, 0.14, 2.1, -0.4, 0.2, 0, A, M, { ry: 0.14 }); k.box(1.5, 0.14, 1.2, 0.9, 0.24, 0.3, A, M, { ry: -0.3 }); k.box(1.2, 0.14, 1.5, 1.85, 0.52, 0.1, R, M, { rz: 0.7, ry: 0.16 }); k.box(0.7, 0.12, 0.7, 2.35, 1, -0.25, S, M, { rz: 1, ry: -0.35 }); k.pop();
    k.beam([-1.6, 0, -2.7], [2, 1.4, -3.7], 0.32, S, M, 5); k.beam([0.7, 0.95, -3.35], [1.3, 0.1, -2.3], 0.24, A, M, 4);
    for (let i = 0; i < 6; i++) k.box(k.r(0.3, 0.8), k.r(0.2, 0.45), k.r(0.3, 0.6), k.r(-4.2, 4.2), 0, k.r(-4, 4), i % 2 ? S : A, M, { ry: k.r(0, 3), rz: k.r(-0.4, 0.4) });
    return k.geometry(0.9, 0.35);
  };
  function strew(c) {
    const B = c.bits || (c.bits = (() => {
      const l = [], n = c.big ? 4 : 3, half = (c.info ? c.info.len * 0.5 : 10) * c.s, h = (x, z) => world.hS(x + S.W / 2, z + S.MID);
      for (let i = 0; i < n; i++) { const a = TAU * (i / n + lot(c.id, 71 + i) * 0.22 + lot(c.id, 70)), d = half * (0.85 + 0.75 * lot(c.id, 81 + i)) + 3, x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d, y = h(x, z), yaw = TAU * lot(c.id, 91 + i), gx = clamp((h(x + 3, z) - h(x - 3, z)) / 6, -0.7, 0.7), gz = clamp((h(x, z + 3) - h(x, z - 3)) / 6, -0.7, 0.7), cs = Math.cos(yaw), sn = Math.sin(yaw);
        if (world.surface(x + S.W / 2, z + S.MID) == null) l.push([x, y - 0.12, z, yaw, c.s * (c.big ? 1.25 : 0.9) * (0.75 + 0.5 * lot(c.id, 95 + i)), -(gx * sn + gz * cs) / HALF, gx * cs - gz * sn]); }
      return l; })());
    for (const b of B) pools.still.get('x:bits', () => ({ geo: litter(), o: { shadow: false } })).put(b[0], b[1] - Math.max(0, (c.sunk || 0) - 0.45) * 5 * b[4], b[2], b[3], b[4], 0, 0, 0, 1, 1, 1, 0, 0, b[5], 0.3 - 0.22 * clamp((sinceHit(c) - 4) / 14, 0, 1), 1e5, b[6]);
  }
  // its crew got out, or tried to: a hatch stands open on its deck, black inside (one model, one draw)
  const hatch = () => { const k = new Kit(5, { jit: 0.1 }), M = F.METAL; k.cyl(2.25, 2.05, 0.5, 0, -0.1, 0, '#35312d', 12, M); k.cyl(1.72, 1.72, 0.08, 0, 0.38, 0, '#030302', 12); k.push().at(-2.1, 0.45, 0).rot(0, 0, 1.22); k.cyl(1.95, 1.85, 0.34, 1.95, 0, 0, '#3a3530', 12, M); k.cyl(1.2, 1.1, 0.2, 1.95, -0.18, 0, '#1f1d1b', 10, M); k.box(0.5, 0.3, 1.5, 0.05, 0, 0, '#2f2c29', M); k.pop(); return k.geometry(); };
  function gape(c, x, y, z, a, p) { // (where: a third of the way from its middle to its nose, off to one side, as high as its deck is there; it lies as the hull lies)
    const T = sinceHit(c); if (T < 1.5 || c.flip != null || c.style !== 'wreck' || Math.abs(a) > 0.6) return;
    const L = c.lid || (c.lid = (() => { const S0 = c.story, was = S0 && S0.seats; if (!S0 || !c.mdl || !/^(tracked|wheeled|hover)$/.test(c.mdl.d.kind) || lot(c.id, 101) > 0.75) return { no: true }; S0.seats = [c.pop ? 1 : 3]; const q = seatsAt(c, 0, 0)[0]; S0.seats = was; return { at: [q[0], q[1] + 0.35, q[2]], back: lot(c.id, 103) < 0.5 ? 1 : 0 }; })()); if (L.no) return;
    const ca = Math.cos(a), sa = Math.sin(a), cp = Math.cos(p), sp = Math.sin(p), [X0, Y0, Z0] = L.at, h = Y0 * ca - Z0 * sa, lx = X0 * cp - h * sp, ly = X0 * sp + h * cp, lz = Y0 * sa + Z0 * ca, cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
    pools.still.get('x:hatch', () => ({ geo: hatch(), o: { shadow: false } })).put(x + (cs * lx + sn * lz) * c.s, y + ly * c.s, z + (cs * lz - sn * lx) * c.s, c.yaw + L.back * Math.PI, c.s * clamp((c.info ? c.info.halfW : 7) / 8, 0.8, 1.5), 0, 0, 0, 1, 1, 1, 0, 0, (L.back ? -a : a) / HALF, 0.12, 1e5, L.back ? -p : p);
  }
  const settle = c => {
    const u = clamp(sinceHit(c) / 7, 0, 1), k = u * u * (3 - 2 * u), hard = leans(c), e = clamp(sinceHit(c) / 0.7, 0, 1), now = Math.max(k, hard * e * (2 - e)), sg = v => v < 0.5 ? v * 2 - 1 - 0.35 : v * 2 - 1 + 0.35;
    const roll = now * sg(lot(c.id, 31)) * (hard ? (c.big ? 0.2 : 0.33) : 0.11), pitch = now * sg(lot(c.id, 37)) * (hard ? (c.big ? 0.09 : 0.17) : 0.06), hw = c.info ? c.info.halfW : 6, hl = c.info ? c.info.len / 2 : 12;
    if (c.yaw0 == null) c.yaw0 = c.yaw; c.yaw = c.yaw0 + (c.style === 'wreck' ? slew(c) * e * (2 - e) : 0);
    const plain = k * (c.big ? 1.5 : 1.05) * c.s; return { plain, sink: plain - (Math.abs(Math.sin(roll)) * hw + Math.abs(Math.sin(pitch)) * hl) * 0.42 * c.s, roll, pitch };
  };
  // where its seats are, on the hull as it lies now: upright, on its side, on its roof, its turret gone (a: its roll, p: its pitch, rad). They used to stand over the place where an upright
  // hull has its deck: beside a toppled walker or a car on its roof flames burned in the air over nothing
  const SPOTS = new Float32Array(700 * 4), sought = { at: -1, n: 0 };
  function seatsAt(c, a, p) {
    const S0 = storyOf(c), geo = c.pool && c.pool.src, P = geo && geo.attributes.position, rg = geo && geo.attributes.rig, out = []; let m = 0, x0 = 1e9, x1 = -1e9, zz = 2;
    if (P) for (let i = 0, st = Math.max(1, Math.ceil(P.count / 700)); i < P.count && m < 700; i += st) { const ty = rg ? Math.round(rg.getW(i)) % 16 : 0, tower = ty === 4 || ty === 5; if (tower && c.pop) continue; const x = P.getX(i), z = P.getZ(i); if (!tower) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (Math.abs(z) > zz) zz = Math.abs(z); } SPOTS[m * 4] = x; SPOTS[m * 4 + 1] = P.getY(i); SPOTS[m * 4 + 2] = z; SPOTS[m * 4 + 3] = tower ? 1 : 0; m++; }
    if (!m) { x0 = -12; x1 = 12; zz = 6; }
    const ca = Math.cos(a), sa = Math.sin(a), cp = Math.cos(p), sp = Math.sin(p), long = x1 - x0, put = (x, y, z) => { const h = y * ca - z * sa; return [x * cp - h * sp, x * sp + h * cp, y * sa + z * ca]; };
    for (const k of S0.seats) { // (how high the hull is there: most of what lies in reach, not an aerial or a box on it, and not the turret over it)
      const [u, o, w] = SEATS[k], q = put(x0 + long * u, 3, zz * o * S0.side), up = Math.abs(a) < 0.5; let n = 0;
      for (let i = 0; i < m; i++) { const v = put(SPOTS[i * 4], SPOTS[i * 4 + 1], SPOTS[i * 4 + 2]); if ((!up || !SPOTS[i * 4 + 3]) && Math.abs(v[0] - q[0]) < long * 0.11 && Math.abs(v[2] - q[2]) < zz * 0.45 && n < LOWS.length) LOWS[n++] = v[1]; }
      const run = k === 1 ? null : put(1, 0, 0), top = n ? LOWS.subarray(0, n).sort()[Math.floor(n * 0.86)] : q[1];
      out.push([q[0], k === 2 && up ? 2 : top - 0.6, q[2], w * long, run]); // (along the running gear it burns at the wheels' foot; run: the way its bed lies)
    }
    out.long = long; return out;
  }
  function wreckFire(c, dt, x, y, z, roll = 0, pitch = 0) {
    const q = storyOf(c), T = sinceHit(c), f = blazing(c), cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
    if (!q.at || (!q.still && T > 1.4)) { // (worked out as it is hit, and once more when it has come to rest; for two wrecks a frame at most: a nuke leaves twenty at once)
      if (sought.at !== clock) { sought.at = clock; sought.n = 0; }
      if (sought.n++ < 2) { q.at = seatsAt(c, roll, pitch); q.still = T > 1.4; } else if (!q.at) return;
    }
    const on = i => { const s = q.at[i] || q.at[0]; return [x + (cs * s[0] + sn * s[2]) * c.s, y + s[1] * c.s, z + (cs * s[2] - sn * s[0]) * c.s]; };
    if (dt > 0) {
      const L = q.at.long * c.s, A = on(0), fire = c.fire = fx.hold(c.fire, x, y + 6, z, (L + 14) * (c.big ? 1.25 : 1), f > 0.05 ? Math.min(1, f) : 0), great = f > 0.2 && fx.great(fire); // (its place in the order of fires)
      if (great) fx.lake(c.lake || (c.lake = {}), dt, x, y, z, L * 0.5, (c.info ? c.info.halfW : 6) * c.s, cs, sn, Math.min(1, f), fire.i);
      for (let i = 0; i < q.seats.length; i++) { // (its first seat burns longest)
        const k = clamp(f * 1.3 - i * 0.3, 0, 1); if (k < 0.06 || (q.next[i] -= dt) > 0) continue; const a = i ? on(i) : A, life = rnd(1.2, 1.9);
        const F = great ? [1.5, 1.1, 0] : i === 1 ? [1.6, 0.6, 0] : q.form; q.next[i] = life * rnd(0.46, 0.6); fx.seat(a[0] + rnd(-0.03, 0.03) * L, a[1], a[2] + rnd(-0.02, 0.02) * L, q.at[i][3] * c.s * (0.55 + 0.45 * k) * rnd(0.85, 1.15) * F[0], clamp(L, 14, 46) * (0.18 + 0.34 * k) * (q.kind ? 0.85 : 1.35) * (i ? 0.75 : 1) * rnd(0.85, 1.2) * F[1], life, k, q.at[i][4] && [cs * q.at[i][4][0] + sn * q.at[i][4][2], q.at[i][4][1], cs * q.at[i][4][2] - sn * q.at[i][4][0]], F[2], fire.i);
      }
      if (fx.onFire && (f > 0.05 || T < q.last + 12)) fx.onFire(A[0], A[2], dt * Math.max(3, 34 * f) * (c.big ? 1.25 : 0.85) * (great ? 2.2 : 0.8)); // (at night it lights the ground round it: hearth.js)
      if (f > 0.12) c.lamp = fx.lamp(c.lamp, A[0], A[1] + (great ? 30 : 22), A[2] + 4, '#ffa04c', (great ? 17 : c.big ? 4.6 : 3.2) * Math.min(1, f * 1.2) * (0.6 + 0.4 * fire.w) * (0.8 + 0.13 * Math.sin(c.t * 11 + c.id) + 0.09 * Math.sin(c.t * 23.7 + c.id * 3)), great ? 240 : c.big ? 130 : 96); // (its fire lights the ground and whoever stands near, and is never quite still)
      // its smoke: a rolling black column over a blaze, less and less of it, and for the rest of its days a thin thread
      if ((q.wait -= dt) <= 0) {
        const old = clamp(1 - (T - q.last) / 34, 0.25, 1); if ((c.rank > 3 || c.sunk > 0.5) && f < 0.05 && T > 9) { q.wait = 1; return; } // (the oldest lie there cold)
        if (great || f > 0.46 && q.kind === 0) { fx.plume(A[0], A[1] + 4, A[2], great ? 2 : c.big ? 1.3 : 1, great ? 0.8 : 0.6, 1, 6, fire.i); q.wait = 0.075; }
        else if (f > 0.05) { fx.plume(A[0], A[1] + 3, A[2], (c.big ? 1 : 0.75) * (q.kind ? 0.85 : 1), 0.45, 1, 4.2, fire.i); q.wait = rnd(0.16, 0.26); }
        else { fx.wisp(A[0], A[1], A[2], (c.big ? 1.8 : 1.45) * (0.6 + 0.4 * old), 0.26 + 0.16 * old); q.wait = rnd(0.24, 0.38) / (0.4 + 0.6 * old); }
      }
    }
    if (c.cook > 0 && c.t > c.cookT) { // ammunition cooking off
      c.cook--; c.cookT = c.t + rnd(0.8, 2.4);
      const ox = rnd(-4, 4), oz = rnd(-4, 4);
      fx.blast(x + ox, y + 6, z + oz, 0.5, { style: 'fuel', chunks: false, light: true }); fx.spark(x + ox, y + 8, z + oz, 6, 55, '#ffe0a0'); fx.embers(x + ox, y + 8, z + oz, 5, 30);
    }
  }
  // how high a wreck lies, rolled by fall (quarter turns): worked out while it rolls, then kept. It sinks in a little by its own weight
  // (what flew is on the ground now: that land's dust or snow will lie on it)
  const landed = c => { if (c.look) c.look = { ...c.look, land: Math.max(0, LANDS.indexOf(landAt(c.x, c.z))) }; };
  // a body of bare boxes: its own model was not in when he fell, or there is none (2026-12-27: "a black box with gold tubes"). Nobody ever sees it, but for the engines of the first Age, which are built so when they live too: what burns, lies about and blackens the ground tells enough
  const boxes = c => !c.mdl && !c.sea && (!c.veh || (c.def && c.def.age || 1) > 1) && /^u:/.test(c.pool && c.pool.key || '');
  const tallOf = (c, a, p, still) => { if (c.tall != null) return c.tall; const y = c.pool && c.pool.src ? lieOf(c.pool.src, a, p, 0.95) : 12; if (still) c.tall = y; return y; }; // (and how high its top is then, model px)
  const lies = (c, fall, pitch, still) => { if (c.lie != null) return c.lie; const y = c.pool && c.pool.src ? Math.max(0, lieOf(c.pool.src, fall * HALF, pitch) - 0.45) * c.s : 0; if (still) c.lie = y; return y; };
  // (how hot what burns inside still is, at which seat, and how long since, 0 .. 31, and how much of its plating is gone, 0 .. 31: seat + 4 x that + 128 x that + 0.01 + 0.97 x heat. It glows there, and cools long after the last flame: near.js burntOut)
  const heatOf = c => { if (c.air || !/^(wreck|topple|plane|heli|sink)$/.test(c.style)) return 0; const q = storyOf(c), T = sinceHit(c), h = clamp(T * 1.4 - 0.4, 0, 1) * Math.max(blazing(c), [0.95, 0.8, 0.75][q.kind] * Math.exp(-Math.max(0, T - q.blaze) / [17, 14, 12][q.kind])); return q.seats[0] + 4 * Math.min(31, Math.floor(32 * (1 - Math.exp(-Math.max(0, T) / 11)))) + 128 * Math.min(31, Math.floor(32 * (c.rot || 0))) + 0.01 + 0.97 * clamp(h * (0.93 + 0.07 * Math.sin(clock * 5 + c.id)), 0, 1); };
  const tcOf = c => TEAM[c.side] || TEAM[0];
  const BC = [0, 0, 0, 0, 1, 1], putBody = (mdl, x, y, z, at, ro, ref) => { if (BC[4] !== 1) { const g = world.hS(x + S.W / 2, z + S.MID) + brk.rise(x, z); y = g + (y - g) * BC[4]; } skinPool(mdl, x, y, z).put(x, y, z, at.yaw, at.s * BC[4], ro[0], ro[1], ro[2], BC[0], BC[1], BC[2], 0, at.sy, at.sw, BC[3], at.roll, ref, at.look ? at.look.n : 0, at.look ? at.look.mud : 0, BC[5]); }; // (BC: its colour and soot, and how much larger or smaller than when he died: from the ground up)
  function drawBody(c, dt) { // a real body (or a rider's and his mount's): here only what burns and smokes on it, its soot, and its end
    const B = c.bodies, tc = tcOf(c); let ch = c.ch, sink = Math.max(0, c.t - c.life + 2) * 3;
    c.x = B.x; c.z = B.z; if (B.over && c.life > c.t + 2) c.life = c.t + 2;
    if (lowFog && c.t < 7 && B.y < world.hS(c.x + S.W / 2, c.z + S.MID) + 13) lowFog.unit(c.x, c.z, c.big ? 13 : 7, 12 * Math.min(1, (7 - c.t) / 4), dt); // (he parts the low fog as he goes down; it closes over him a while after)
    if (c.style === 'burn') { ch = Math.min(0.9, c.t * 0.5); if (c.burn > 0 && dt > 0) { c.burn -= dt; fx.flames(c.x + rnd(-2, 2), B.y + 1, c.z + rnd(-2, 2), dt * 14 * Math.min(1, c.burn), 0.44); if (Math.random() < dt * 5) fx.plume(c.x, B.y + 3, c.z, 0.5, 0.45, 1, 3); } }
    else if (c.style === 'vapor') { sink = Math.max(0, c.t - 1.9) * 2.8; if (dt > 0 && c.t < 3 && Math.random() < dt * 10) fx.motes(c.x, B.y + 2, c.z, 1, '#9fe8ff', 3); }
    else if (c.style === 'thrown' && dt > 0 && c.t < 1 && Math.random() < dt * 14) fx.smoke(c.x, B.y + 1, c.z, 0.25, 0.3, 1);
    BC[0] = tc[0] * 0.7; BC[1] = tc[1] * 0.7; BC[2] = tc[2] * 0.7; BC[4] = c.s / c.died; BC[3] = Math.min(0.95, Math.min(0.3, c.t * 0.05) + (c.style === 'fall' ? 0 : ch * 0.8)); BC[5] = 1 + clamp(c.t / 7, 0.06, 1); // (the dust settles on him, and he on the ground)
    return falls.draw(B, putBody, sink + 0.7 * clamp((c.t - 2) / 5, 0, 1));
  }
  function drawCorpses(dt, real) { // (real: the time slow motion is counted in)
    brk.step(real); falls.make(); PH.step(real); falls.frame(); tidy();
    for (let i = corpses.length - 1; i >= 0; i--) {
      const c = corpses[i]; c.t += dt; if (i === corpses.length - 1) burners = 0; feed(c, dt); if (c.def) c.s = drawnScale(c.def); // (as large as the living are drawn now: the camera may have come closer since he fell)
      if (c.t > c.life) { bury(c); corpses.splice(i, 1); continue; }
      if (c.bodies) { if (drawBody(c, dt)) continue; bury(c); }
      const gy = world.hS(c.x + S.W / 2, c.z + S.MID) + brk.rise(c.x, c.z);
      if (!c.skin && !c.sea && !c.mdl && c.o && !(c.askT > clock)) { c.askT = clock + 0.5; const m = mach && mach.model(c.o, c.def); if (!m && skinFor(c.key, ownerRace(c.o, c.def), c.id)) { bury(c); corpses.splice(i, 1); continue; } if (m) { c.mdl = m; c.pool = mach.wreckPool(m); c.info = geoInfo(c.pool.src); c.lie = c.tall = null; c.story = null; if (!c.look) c.look = newLook(c.id); landed(c); } } // (killed out of sight, or before its model was in, it lay there a minute long as a heap of bare boxes. A machine gets its own wreck; of a man nobody saw alive nothing is left)
      let y = c.y, fall = 0, ch = c.ch, pitch = 0, yaw = c.yaw, tl = 0, tt = 0, ts = 0, walker = false;
      if (c.sea) { // a ship settles and rolls over as it goes down, burning and smoking; a submarine just sinks
        const u = Math.min(1, c.t / (c.life - 2)), sy = c.y - u * u * (c.big ? 34 : 20), sf = c.fall * Math.min(1, c.t / 7) * (c.sub ? 0.15 : 0.5), sch = Math.min(0.8, c.t * 0.25);
        if (!c.sub && c.t < 7 && Math.random() < dt * 5) fx.smoke(c.x, Math.max(sy, c.y) + 6, c.z, c.big ? 1.6 : 1, 0.55, 1);
        if (!c.sub && c.t < 4 && Math.random() < dt * 8) fx.fire(c.x + rnd(-4, 4), c.y + 3, c.z + rnd(-4, 4), 1, 1);
        splash.sink(c, c.len, u, dt); if (u > 0.62 && !c.under) { c.under = true; if (dt > 0 && splash.sees(c.x, c.y, c.z, c.len * 3)) splash.gulp(c.x, c.z, c.len); } // (the sea closes over it)
        const tc = TEAM[c.side] || TEAM[0];
        c.pool.put(c.x, sy, c.z, c.yaw, c.s, c.ph, 0, 0, tc[0] * 0.7, tc[1] * 0.7, tc[2] * 0.7, 0, 0, sf, sch, 1e5);
        continue;
      }
      if (c.style === 'drop') { // a flying beast drops out of the sky (playing its death), rolling a little, and lands in a cloud of dust
        if (c.y > gy + 0.5) {
          c.vh -= 60 * dt; c.y = Math.max(gy, c.y + c.vh * dt); c.x += Math.cos(c.yaw) * 20 * dt; c.z -= Math.sin(c.yaw) * 20 * dt;
          c.bank = clamp((c.bank || 0) + dt * 1.5 * c.fall, -0.9, 0.9);
          if (c.y <= gy + 0.5) fx.dust(c.x, c.y + 2, c.z, c.big ? 6 : 4, 0.45);
        } else c.bank -= c.bank * Math.min(1, dt * 4); // settles flat on the ground
        y = c.y; ch = 0;
      } else if (c.style === 'plane' || c.style === 'heli' || c.style === 'sink') {
        if (c.air) { // still coming down
          const v = Math.hypot(c.vx, c.vz);
          if (c.style === 'plane') { // a rolling dive: the nose drops, the speed carries it on, trailing fire and black smoke
            c.pitch = Math.max(-1.05, c.pitch + c.pitchV * dt); c.roll += c.rollV * dt;
            c.vh += (Math.sin(c.pitch) * v * 1.6 - c.vh) * Math.min(1, dt * 2.5) - 25 * dt;
          } else if (c.style === 'heli') { // spinning down out of control
            c.spinV += c.fall * 3.5 * dt; c.yaw += c.spinV * dt; c.vh -= 45 * dt; c.vx *= 1 - dt * 0.8; c.vz *= 1 - dt * 0.8;
            c.pitch = Math.sin(c.t * 3.1) * 0.12; c.roll = Math.sin(c.t * 2.3) * 0.12 + c.fall * Math.min(0.25, c.t * 0.12);
          } else { c.vh = Math.max(-16, c.vh - 6 * dt); c.vx *= 1 - dt * 0.5; c.vz *= 1 - dt * 0.5; c.roll += c.fall * 0.1 * dt; } // a balloon sinks
          c.x += c.vx * dt; c.z += c.vz * dt; c.y += c.vh * dt;
          if (dt > 0) { fx.flames(c.x, c.y + 1, c.z, dt * 26, 0.9); if (Math.random() < dt * 22) fx.plume(c.x, c.y + 2, c.z, 0.7, 0.6, 1, 3.5); }
          const wl = c.y < gy + 40 ? world.surface(c.x + S.W / 2, c.z + S.MID) : null;
          if (wl != null && c.y <= wl + 1.5) { // into the water: a column where it hits, and it is gone
            splash.blast(c.x, c.z, c.big ? 2.4 : c.style === 'sink' ? 0.7 : 1.5); fx.blast(c.x, wl + 3, c.z, c.big ? 1.2 : 0.8, { air: true, style: 'fuel', chunks: false });
            c.y = wl; c.air = 0; c.hitT = c.t; c.gone = 1; c.skid = 0; c.vh = 0; c.burn = 0; c.life = c.t + 5; c.restRoll = c.roll; c.pitch0 = c.pitch; c.restPitch = c.pitch;
          } else if (c.y <= gy + 1.5) { // the crash
            c.y = gy; c.air = 0; c.hitT = c.t; landed(c);
            fx.blast(c.x, gy + 2, c.z, c.big ? 2.4 : c.style === 'sink' ? 1.1 : 1.7, { style: 'fuel', cols: ['#2e2d2a', '#5e5a50', '#6b5636', '#4d4036'] });
            world.mark(c.x + S.W / 2, c.z + S.MID, c.big ? 26 : 18, 'ash'); world.wreck(c.x + S.W / 2, c.z + S.MID, c.big ? 34 : 24, c.big ? 600 : 350, true);
            if (world.dent && c.style === 'plane') world.dent(c.x + S.W / 2, c.z + S.MID, c.big ? 12 : 8, 1.6);
            c.burn = rnd(10, 16); c.skid = c.style === 'plane' ? 1 : 0; c.vh = 0;
            c.restRoll = c.style === 'heli' ? c.fall * rnd(0.9, 1.2) : c.style === 'plane' ? (Math.round(c.roll / Math.PI) * Math.PI + c.fall * rnd(0.2, 0.45)) : c.fall * 0.3;
            c.pitch0 = c.pitch; c.restPitch = c.style === 'plane' ? rnd(-0.22, -0.1) : 0.04; // (a plane ends nose down in the dirt, one wing dug in)
          }
          y = c.y; fall = c.roll / HALF; pitch = c.pitch; yaw = c.yaw; ch = Math.min(0.45, c.t * 0.3); // (under 0.5: the rotor still turns)
          if (c.air && c.mdl) { const at = { x: c.x, y, z: c.z, yaw, s: c.s, roll: c.roll, pitch }; exhaust.jets(c, at, enginesOf(c.mdl), 1 - c.t / 1.6); exhaust.spin(at, bladesOf(c.mdl), c.id, 0.7); } // (its engines gutter out as it falls)
        } else { // down: a plane skids on and stops; then the wreck burns
          const u = Math.min(1, (c.t - c.hitT) / 0.5);
          if (c.gone) { c.vx *= Math.max(0, 1 - dt * 2.5); c.vz *= Math.max(0, 1 - dt * 2.5); c.x += c.vx * dt * 0.4; c.z += c.vz * dt * 0.4; c.y -= dt * (3 + 5 * u); if (Math.random() < dt * 5) splash.fall(c.x + rnd(-5, 5), c.z + rnd(-5, 5), 0.02); c.pool.put(c.x, c.y, c.z, c.yaw, c.s, c.ph, 0, 0, tcOf(c)[0] * 0.7, tcOf(c)[1] * 0.7, tcOf(c)[2] * 0.7, 0, 0, c.roll / HALF, 0.6, 1e5, c.pitch, 0, 0, 0); continue; } // (it goes down)
          if (c.skid) { c.vx *= Math.max(0, 1 - dt * 2.6); c.vz *= Math.max(0, 1 - dt * 2.6); c.x += c.vx * dt; c.z += c.vz * dt; if (dt > 0 && Math.hypot(c.vx, c.vz) > 8 && Math.random() < dt * 30) fx.dust(c.x, gy + 2, c.z, 4, 0.5); }
          c.roll += (c.restRoll - c.roll) * Math.min(1, dt * 6); c.pitch = c.pitch0 * (1 - u) + c.restPitch * u;
          y = world.hS(c.x + S.W / 2, c.z + S.MID) + Math.max(0, lies(c, c.restRoll / HALF, c.restPitch, true) - (c.style === 'plane' ? 1.4 * c.s : 0)) * u; fall = c.roll / HALF; pitch = c.pitch; ch = Math.min(0.9, 0.5 + (c.t - c.hitT) * 0.6);
          y -= decay(c, dt) * (tallOf(c, c.restRoll, c.restPitch, u >= 1) + 1) * c.s; wreckFire(c, dt, c.x, y, c.z, c.restRoll, c.restPitch); dark(c, c.t - c.hitT); if (c.t - c.hitT > 1.6) strew(c);
        }
      } else if (c.style === 'wreck' || c.style === 'topple') {
        // the hull jumps with the blast and settles, then burns; a light one may roll over
        let lift = 0;
        if (c.flip != null) { const u = Math.min(1, c.t / 0.9); fall = c.flip * (u < 1 ? 1 - (1 - u) * (1 - u) : 1); lift = Math.max(0, c.vh * c.t - 40 * c.t * c.t) + lies(c, fall, 0, u >= 1) - (c.info ? c.info.halfW * c.s * (c.dug ? 0.62 * Math.sin(Math.abs(fall) * HALF) : 0.12) * u : 0); } // (its low side, or its crushed roof, is in the earth)
        else if (c.style === 'topple') { const u = Math.min(1, c.t / 1.3); fall = c.fall * 0.92 * u * u; lift = lies(c, fall, 0, u >= 1); if (u >= 1 && !c.down) { c.down = 1; fx.ring(c.x, gy, c.z, 6, 40 * c.s, 0.7, 0.5); for (let k = 0; k < 10; k++) fx.dust(c.x + rnd(-16, 16) * c.s, gy + 3, c.z + rnd(-16, 16) * c.s, 8, 0.5); fx.addShake(0.4, c.x, gy, c.z); } }
        else { lift = c.t < 0.3 ? Math.sin(c.t / 0.3 * Math.PI) * (c.big ? 2.2 : 3) : 0; pitch = c.t < 0.6 ? Math.sin(c.t / 0.6 * Math.PI * 2) * 0.05 * (1 - c.t / 0.6) : 0; }
        // it goes with the ground under it, dug out since or not; in a pond it goes down by a third and foam stands round it (2026-12-27: "a wreck hovers over the pond")
        const wl = world.surface(c.x + S.W / 2, c.z + S.MID); c.y += (world.hU(c.x + S.W / 2, c.z + S.MID) - c.y) * Math.min(1, dt * 5); c.foam = wl != null && wl > gy + 1 && c.t > 0.4 ? wl : null;
        if (c.foam != null) { c.deep = Math.min(1, (c.deep || 0) + dt * 0.5); lift -= Math.max(0, c.y - Math.min(gy, wl - 0.36 * (c.info ? c.info.top : 10) * c.s)) * c.deep * (2 - c.deep); }
        y = c.y + lift; ch = Math.min(1, 0.15 + c.t * 1.4);
        if (c.style === 'wreck' && c.flip == null) { const w = settle(c); y -= w.sink; fall += w.roll / HALF; pitch += w.pitch; yaw = c.yaw; } else y -= settle(c).plain * 0.7;
        walker = !!(c.info && c.info.hip && c.mdl && c.mdl.d.kind === 'walker'); if (walker && c.style === 'wreck') { const u = clamp(c.t / 0.9, 0, 1); y -= u * u * 0.4 * c.info.hip * c.s; } // (it breaks down on its knees)
        y -= decay(c, dt) * (tallOf(c, fall * HALF, c.flip == null ? pitch : 0, c.t > 1.4) + 1) * c.s;
        dark(c, c.t); if (c.style === 'wreck' && c.t > 0.3) shed(c); if (c.t > 0.8) strew(c);
        if (c.pop) { // the turret's flight
          const p = c.pop;
          if (!p.done) {
            p.t = Math.min(p.T, p.t + dt); const u = p.t / p.T;
            p.lift = p.vh * p.t - 75 * p.t * p.t; p.side = p.to * u; p.turn = p.end * u;
            if (dt > 0 && Math.random() < dt * 25) fx.plume(c.x + Math.sin(c.yaw) * p.side, c.y + c.info.pivY + p.lift, c.z + Math.cos(c.yaw) * p.side, 0.5, 0.5, 1, 2);
            if (u >= 1) { p.lift = p.rest; p.done = true; const sx = c.x + Math.sin(c.yaw) * p.side, sz = c.z + Math.cos(c.yaw) * p.side; fx.dust(sx, gy + 2, sz, 5, 0.5); fx.chunks(sx, gy + 2, sz, 2, 10, ['#6b5636', '#4d4036']); }
          }
          tl = p.lift; tt = p.turn; ts = p.side;
          { // (it lies on the ground where it came down, however the hull it left leans: turned with a leaning hull it hung in the air beside it, or was under the earth)
            const a = fall * HALF, sa = Math.sin(a), ca = Math.max(0.3, Math.cos(a)), q = c.info.pivY, z1 = ((q + p.rest) * sa + p.side * ca) * c.s, u = p.t / p.T;
            tl += (((world.hS(c.x + Math.sin(yaw) * z1 + S.W / 2, c.z + Math.cos(yaw) * z1 + S.MID) - y) / c.s + p.rest + q - 0.7 - Math.max(0, c.sunk - 0.3) * 1.4 * (c.info.tH + 3) + p.side * sa) / ca - q - p.rest) * u * u;
          }
        }
        wreckFire(c, dt, c.x, y, c.z, fall * HALF, c.flip == null ? pitch : 0); gape(c, c.x, y, c.z, fall * HALF, pitch);
      } else if (c.style === 'thrown') { // flung through the air, tumbling, then it lands and lies there
        if (c.air >= 0 && c.vh !== null) {
          c.x += c.vx * dt; c.z += c.vz * dt; c.air += c.vh * dt; c.vh -= 110 * dt;
          if (c.air <= 0 && c.vh < 0) { c.air = 0; c.vh = null; c.vx *= 0.3; c.vz *= 0.3; if (dt > 0 && !splash.fall(c.x, c.z, 0.12)) fx.dust(c.x, gy + 1, c.z, 2.5, 0.35); }
        } else { c.x += c.vx * dt; c.z += c.vz * dt; c.vx *= Math.max(0, 1 - dt * 8); c.vz *= Math.max(0, 1 - dt * 8); }
        const fl = c.vh !== null ? Math.min(1, c.t * 2.2) : 1;
        y = gy + Math.max(0, c.air); pitch = c.back * HALF * fl; ch = c.ch;
        if (c.vh !== null && dt > 0 && Math.random() < dt * 14) fx.smoke(c.x, y + 3, c.z, 0.25, 0.3, 1);
      } else if (c.style === 'burn' || c.style === 'vapor') {
        const u = Math.min(1, c.t / 0.45); fall = c.fall * u * u; y = gy;
        if (c.style === 'burn') { ch = Math.min(0.9, c.t * 0.5); if (c.burn > 0 && dt > 0) { c.burn -= dt; fx.flames(c.x + rnd(-2, 2), gy + 2, c.z + rnd(-2, 2), dt * 14 * Math.min(1, c.burn), 0.44); if (Math.random() < dt * 5) fx.plume(c.x, gy + 5, c.z, 0.5, 0.45, 1, 3); } }
        else { ch = 0.75; if (c.t > 1.2) y -= (c.t - 1.2) * 2.5; if (dt > 0 && c.t < 3 && Math.random() < dt * 10) fx.motes(c.x, y + 3, c.z, 1, '#9fe8ff', 3); }
      } else { const u = Math.min(1, c.t / 0.45); fall = c.fall * u * u; y = gy; ch = Math.min(0.52, 0.2 + c.t * 0.25); } // (the fallen go dull, so the living stand out among them)
      if (c.t > c.life - 2 && !HULK.test(c.style)) y -= (c.t - c.life + 2) * 3; // sinks away
      const tc = TEAM[c.side] || TEAM[0];
      if (c.skin) { // the soldier plays its death and lies there, then sinks away
        drawSkin(c, c.skin, { dead: true, bank: c.style === 'drop' ? c.bank : 0 }, c.x, y, c.z, c.s, tc, 0.7, 0, Math.min(0.95, Math.min(0.3, c.t * 0.05) + (c.style === 'fall' ? 0 : ch * 0.8)), dt);
        continue;
      }
      if (boxes(c)) continue;
      const limp = walker ? clamp(c.t / 1.1, 0, 1) * (c.style === 'topple' ? 0.9 + 0.6 * lot(c.id, 61) : 1.45 + 0.5 * lot(c.id, 61)) : 0; // (a dead walker's legs lie bent under it, each its own way: caught in mid stride)
      if (c.mdl && HULK.test(c.style)) { const e = camera.position, d = Math.hypot(e.x - c.x, e.y - c.y, e.z - c.z), l = d > (c.lite ? 300 : 350) && (d > 700 || !c.pool.n); if (l !== !!c.lite && !(c.liteT > clock)) { c.lite = l; c.liteT = clock + 1.5; } } // (from where a battle is watched its light copy will do, a quarter of the triangles; but if one of its kind that lives is drawn in full it goes into the same draw)
      (c.lite ? mach.wreckPool(c.mdl, true) : c.pool).put(c.x, y, c.z, yaw, c.s, limp ? TAU * lot(c.id, 67) : c.ph, limp, 0, tc[0] * 0.7, tc[1] * 0.7, tc[2] * 0.7, c.look && c.pool.mat && c.pool.mat.lip ? heatOf(c) : 0, c.pop || !c.info || !c.info.turret ? 0 : (c.aux || 0) + (lot(c.id, 43) - 0.5) * 2 * clamp(c.t * 2, 0, 1), fall, ch, 1e5, pitch, tl, wrap(tt) * 0.999 + (c.look ? ownTurns(c.look, 1) : 0), ts);
    }
  }

  // ---------------------------------------------------------------- buildings
  // the pieces of the buildings that are destroyed (breakup.js): in the same world as the dead (PH)
  PH.onHit = (b, other, x, y, z, v, n) => { const d = b.data && b.data.land ? b.data : other && other.data; if (d && d.land) d.land(b, other, x, y, z, v, n); };
  const brk = createBreakup({ scene, phys: PH, fx, water: world.water, base: () => 0, floor: (x, z) => world.floor(x + S.W / 2, z + S.MID), field: () => [-S.W / 2, -S.MID - 60, S.W / 2, S.H - S.MID + 60], thud(x, z, r) { if (lowFog) lowFog.blast(x, z, r * 1.5); }, standing(x, z, r, f) { for (const [id, q] of objs) if (q.kind === 'bld' && q.pool && q.o.alive !== false && Math.abs(X(q.o.x) - x) < r && Math.abs(Z(q.o.y) - z) < r) f(id, q.pool, X(q.o.x), Z(q.o.y), q.yaw, q.bs, q.o.cons != null ? q.top * q.o.cons : q.top); } });
  PH.onTick = n => brk.tick(n); world.climb((x, y) => brk.rise(x - S.W / 2, y - S.MID)); // (units climb over the rubble)
  const ruinView = new THREE.Frustum(), ruinM = new THREE.Matrix4();
  const bldDef = b => b.hq ? { cat: 'hq', name: 'HQ' } : (b.def || S.BUILDINGS[b.key] || {});
  // a building two cells big is drawn 1.3 times its model's size, a 2 x 2 block 1.7 times (GEP 2026-12-21: the dearer buildings
  // take 2 or 4 cells of the lock grid, S.cellsOf); the HQ, walls and the rest one size
  const BLD_S = [1, 1, 1.3, 1.3, 1.7];
  const bldScale = (b, def) => b && b.hq ? 1 : BLD_S[S.cellsOf ? S.cellsOf(def) : 1] || 1;
  // own: the building's own key (a race building, e.g. windspire), key: the Humanity building it is drawn as (magecollege)
  // an archer tower's crew: the race's own archer (animated, turning to its target, loosing when the tower fires) standing
  // on the model's top; until the soldiers' pack is in, the low-poly archer
  const CREW = { hum: 'archer', elf: 'elf_greenbow', dwf: 'dwf_arbalest', orc: 'orc_javelin' };
  // where they stand (sim units from the top's middle) and what gun stands with them (a castle: a ballista between two archers)
  // (by model first: the Elven tower's top is under its wide roof, so its archer stands out on the eaves, [x, z, up], and
  // walks round them to face its target: orbit)
  const CREW_AT = { tower: { spots: [[0, 0]], gun: null }, castle: { spots: [[-4.2, 4.4], [-4.2, -4.4]], gun: 'ballista' },
    'elf:tower': { spots: [[9.6, 0, 4.2]], gun: null, orbit: true } };
  // (a model that says itself where they stand, crew: [[x, y, z], ...], from the middle of its plot, needs no row here)
  const crewOf = (mdl, key) => mdl.d.crew && mdl.d.turret && CREW_AT[key] ? mdl.cw || (mdl.cw = { spots: mdl.d.crew.map(([x, y, z]) => [x - mdl.d.turret[0], z - mdl.d.turret[2], y - mdl.d.turret[1]]), gun: hasGun(mdl) ? null : CREW_AT[key].gun, orbit: !!mdl.d.orbit }) : CREW_AT[mdl.key] || CREW_AT[key];
  // models with no team colour of their own get a banner in it (sim units from the middle, height)
  const BANNERS = { 'hum:quarry': [[16, 14, 13]], 'elf:quarry': [[16, 14, 13]], 'dwf:quarry': [[16, 14, 11]], 'elf:healingspring': [[12.5, 12.5, 12]], 'elf:thorngrove': [[19, -18, 13]],
    ...Object.fromEntries(['hum', 'elf', 'dwf', 'orc'].map(r => [r + ':trebuchet', [[-17, 9, 14]]])), 'elf:greenbowrange': [[16, -15, 13]] };
  // what a shore building stands on: the Age's painted quay and pier (pack a<age>-works), and the ship it builds moored there, in
  // its race's own model once that is in (a race may have a quay and pier of its own). null: that pack is still on its way
  const dockPools = (own, age, def, race, flip) => {
    const quay = bldModel(race, 'quay', null, age), pier = bldModel(race, 'pier', null, age); if (!quay || !pier) return null;
    const f = flip ? ':f' : '', m = moored(own, def), out = [pools.still.get(quay.key + f, () => ({ geo: bldGeometry(quay, null, { turn: flip }), mat: bldMaterial(quay) }))];
    if (hasPier(own)) out.push(pools.still.get(pier.key + f, () => ({ geo: bldGeometry(pier, null, { turn: flip, at: [PIER_X, 0, 0] }), mat: bldMaterial(pier) })));
    if (m) {
      const sm = shipModel(age, race, m.unit);
      out.push(sm ? pools.still.get('moor:' + own + ':' + sm.id + f, () => ({ geo: shipGeometry(sm, hullLength(unitGeometry(m.unit, S.UNITS[m.unit], race)) * m.s, [m.x, -1.2, flip ? -m.z : m.z]), mat: sm.mat }))
        : pools.still.get('moor:' + own + f, () => mooredGeometry(own, m, flip)));
    }
    return out;
  };
  const bldPool = (key, age, def, race = 'hum', own = key, flip = false) => {
    if (def && def.sea) { // a shore building: its race's own model (pack a<age>-sea) on its dock; until those packs are in (or
      // with no model), the low-poly quay, pier and ship, and the low-poly building (naval.js)
      const sm = bldModel(race, own, key, age, flip), dock = sm && dockPools(own, age, def, race, flip);
      const onTop = () => { if (own !== 'harbortower' || !sm.d.turret || hasGun(sm)) return null; const t = [sm.d.turret[0], sm.d.turret[1] + 1.2, sm.d.turret[2]], gun = BLD.models.get('gear:ballista'); return gun ? bldExtra(gun, t, M.TURRET) : ballistaGeometry(t); }; // (its harbor ballista, like the castle's)
      if (dock) { const p = pools.still.get('sbd:' + sm.key + ':' + own + ':' + race + (flip ? ':f' : ''), () => ({ geo: bldGeometry(sm, onTop(), { at: [0, 1.2, 0] }), mat: bldMaterial(sm) })); p.also = p.dress ? dock.concat(p.dress) : dock; p.yard = !!sm.d.yard; if (sm.d.smoke && !p.smoke) p.smoke = sm.d.smoke.map(q => [q[0], q[1] + 1.2, q[2]]); const D = !sm.d.yard && dressOf(race, own, age); if (D) dressUp(p, D, age, race, pools.still, flip, 1.2); return p; }
      if (sm) return pools.still.get('sbm:' + sm.key + (flip ? ':f' : ''), () => ({ geo: bldGeometry(sm, quayGeometry(own, age, def, flip), { at: [0, 1.2, 0] }), mat: bldMaterial(sm) }));
      return pools.still.get('sb:' + own + ':' + age + ':' + race + (flip ? ':f' : ''), () => seaBuildingGeometry(own, age, race, def, flip));
    }
    const mdl = bldModel(race, own, key, age), D = mdl && mdl.d.yard ? null : dressOf(race, own, age); // (D: what makes it its own: dress-table.js)
    if (mdl) {
      const cw = crewOf(mdl, key), crew = cw && mdl.d.turret && HAS_TURRET.has(key) ? CREW[race] : null;
      const p = pools.still.get('bp:' + mdl.key + (D ? ':' + race + ':' + (own || 'hq') : WAR_KEYS.has(own) ? ':' + own : ''), () => { // a tower keeps its low-poly gun, standing on the model's top
        const gun = BLD.models.get('gear:ballista'); // (the real ballista on its post, turning as the turret; else the low-poly one)
        const t = crew && cw.gun === 'ballista' && age === 1 && !hasGun(mdl) ? (gun ? bldExtra(gun, mdl.d.turret, M.TURRET) : ballistaGeometry(mdl.d.turret))
          : mdl.d.turret && !hasGun(mdl) && HAS_TURRET.has(key) && (!crew || cw.gun) ? turretGeometry(buildingGeometry(key, age, race, def), mdl.d.turret) : mdl.d.yard ? null : NAVY_KEYS.has(own) || WAR_KEYS.has(own) ? yardOf(own, age) : BANNERS[mdl.key] ? bannerGeometry(BANNERS[mdl.key]) : null;
        return { geo: bldGeometry(mdl, t, D && D.body), mat: bldMaterial(mdl) };
      });
      if (mdl.d.smoke && !p.smoke) p.smoke = D && D.body ? mdl.d.smoke.map(q => stoodAt(q, D.body)) : mdl.d.smoke; // chimney mouths (the bake finds them)
      p.yard = !!mdl.d.yard; if (key === 'trebuchet' && !mdl.d.turret) p.spin = true; // one piece from its wheels up: its crew heaves the whole engine round
      if (crew && !p.crew) p.crew = { unit: crew, at: mdl.d.turret, spots: cw.spots, orbit: !!cw.orbit, tur: cw.gun ? null : () => pools.still.get('bt:' + mdl.key, () => turretGeometry(buildingGeometry(key, age, race, def), mdl.d.turret)) };
      if (D) dressUp(p, D, age, race, pools.still); // (its props, once their pack is in)
      return p;
    }
    return pools.still.get('b:' + key + ':' + age + ':' + race, () => buildingGeometry(key, age, race, def));
  };
  const scaffold = pools.still.get('scaffold', () => scaffoldGeometry());
  // ---- a defense's weapons on what they fire at (gunlay.js): the gun on the model, a trebuchet whole, the archers on a tower
  const vtx = (pool, k) => { const a = pool.src && pool.src.attributes[k]; return a && a.array; };
  const gunOn = pool => pool.gun !== undefined ? pool.gun : (pool.gun = pool.spin ? { at: [0, 0, 0], mouth: [0, (pool.top || 20) * 0.95, 0] } : vtx(pool, 'rig') ? gunOf(vtx(pool, 'position'), vtx(pool, 'rig'), pool.src.attributes.position.count) : null);
  // the nearest foe its side sees coming, a little beyond the weapon's reach, that the weapon can hurt: the gun follows it already
  function onTheWay(b, wi) {
    const w = b.weapons[wi]; let best = null, bd = S.rangeOf(b, w) * 1.35 + 60, att = null;
    for (const u of game.units) {
      if (!u.alive || u.side === b.side) continue;
      const dx = Math.abs(u.x - b.x), dy = Math.abs(u.y - b.y); if (dx > bd || dy > bd) continue;
      const d = Math.hypot(dx, dy); if (d >= bd || (w.minRange && d < w.minRange) || !S.visible(game, b.side, u)) continue;
      if (S.damage(att || (att = S.attOf(game, b)), w, u).dmg < u.maxHp * 0.002) continue;
      best = u; bd = d;
    }
    return best;
  }
  const pivotOf = (b, at, yaw, bs) => { const cs = Math.cos(yaw), sn = Math.sin(yaw); return [b.x + (at[0] * cs + at[2] * sn) * bs, b.y + (at[2] * cs - at[0] * sn) * bs]; };
  function layWeapons(r, b, pool, key, x, y, z, yaw, bs, dt) {
    r.tf = { pool, x, y, z, yaw, bs, wi: Math.min(GUN_WI[key] || 0, b.weapons.length - 1) };
    const gun = gunOn(pool);
    if (gun) { const p = pivotOf(b, gun.at, yaw, bs); r.aux = layGun(r.lay || (r.lay = newLay()), b, yaw, p[0], p[1], r.tf.wi, dt, onTheWay); }
    if (pool.crew) { const p = pivotOf(b, pool.crew.at, yaw, bs); r.crewAux = layGun(r.crewLay || (r.crewLay = newLay()), b, yaw, p[0], p[1], 0, dt, onTheWay); }
  }
  // how far its walls stand from its middle, halfway up (model units, along x and z): where a weapon the model does not show (a
  // loophole, a gallery, an HQ's guns) fires from
  function wallsOf(pool) {
    if (pool.walls) return pool.walls;
    const P = vtx(pool, 'position'), top = pool.top || 20, X2 = [], Z2 = [];
    if (P) for (let i = 0; i < P.length; i += 3) if (P[i + 1] > top * 0.25 && P[i + 1] < top * 0.6) { X2.push(Math.abs(P[i])); Z2.push(Math.abs(P[i + 2])); }
    const q = a => a.length ? a.sort((m, n) => m - n)[Math.floor(a.length * 0.9)] : 9;
    return (pool.walls = [q(X2), q(Z2)]);
  }
  // where a weapon the model does not show leaves the building, for a target in the direction h (model units): on the face of the
  // wall itself, from the outermost surface the line of fire meets. Its n-th such weapon has loopholes of its own: the first one's
  // stand left and right of the middle and take turns, the next one's higher up in the middle
  function loophole(pool, bs, h, nth, shot) {
    const q = Math.round(h / TAU * 32), side = nth % 2 ? 0 : shot % 2 ? 1 : -1, id = q + ':' + nth + ':' + side, all = pool.loops || (pool.loops = new Map()); let p = all.get(id); if (p) return p;
    const P = vtx(pool, 'position'), I = pool.src && pool.src.index && pool.src.index.array, top = pool.top || 20, W2 = wallsOf(pool), a = q / 32 * TAU, c = Math.cos(a), s = Math.sin(a), wide = Math.abs(W2[0] * s) + Math.abs(W2[1] * c);
    const y0 = Math.min(24 / bs, top * 0.42) * (nth % 2 ? 1.35 : 1);
    const at = [[1, 0.45], [1, 0.25], [0.75, 0.45], [0.75, 0.25], [1, 0], [0.75, 0], [0.5, 0]].map(([ky, kv]) => [ky, kv * side]);
    for (const ky of [0.75, 0.5]) for (let kv = 0.12; kv < 1; kv += 0.12) at.push([ky, kv], [ky, -kv]); // (a house at the side of its yard or pier)
    for (const [ky, kv] of at) {
      const y = y0 * ky, v = wide * kv; let u = -1e9;
      for (let i = 0, n = I ? I.length : P ? P.length / 3 : 0; i < n; i += 3) { // (the triangles cut by the level of the loophole: how far out its line meets them)
        let u0 = 0, v0 = 0, hit = 0;
        for (let e = 0; e < 3; e++) {
          const m = (I ? I[i + e] : i + e) * 3, k = (I ? I[i + (e + 1) % 3] : i + (e + 1) % 3) * 3, ya = P[m + 1] - y, yb = P[k + 1] - y; if ((ya < 0) === (yb < 0)) continue;
          const f = ya / (ya - yb), x = P[m] + (P[k] - P[m]) * f, z = P[m + 2] + (P[k + 2] - P[m + 2]) * f, ue = x * c - z * s, ve = x * s + z * c;
          if (hit++ && (v0 <= v) !== (ve <= v)) u = Math.max(u, u0 + (ue - u0) * (v - v0) / (ve - v0));
          u0 = ue; v0 = ve;
        }
      }
      if (u > -1e9) { p = [u * c + v * s, y, v * c - u * s]; break; }
    }
    if (!p) { const k = Math.min(W2[0] / Math.max(1e-3, Math.abs(c)), W2[1] / Math.max(1e-3, Math.abs(s))); p = [k * c, y0, -k * s]; }
    all.set(id, p); return p;
  }
  const turn = (r, wi) => { const n = r.shots || (r.shots = []); return (n[wi] = (n[wi] || 0) + 1); }; // (several muzzles take turns)
  // it fires: the gun (or its archers) stands on the line of the shot, and the shot leaves from there. Returns where (world), null
  // for a building not drawn yet
  function bldShot(r, e) {
    const b = r.o, t = r.tf, wi = e.wi || 0, w = b.weapons && b.weapons[wi]; if (!t || !w) return null;
    const cd = w.cd / (b.rof || 1), gun = gunOn(t.pool);
    if (gun && r.lay && wi === t.wi) {
      const p = pivotOf(b, gun.at, t.yaw, t.bs); r.off = layShot(r.lay, t.yaw, p[0], p[1], e.tx, e.ty, cd); r.aux = r.lay.a; r.act = 1;
      return placed(gun.mouth, gun.at, r.aux, t.yaw, t.bs, t.x, t.y, t.z);
    }
    if (r.crew && wi === 0) { // a tower's archers take turns
      const m = r.crew[(r.crewN = (r.crewN || 0) + 1) % r.crew.length], p = pivotOf(b, t.pool.crew.at, t.yaw, t.bs);
      layShot(r.crewLay, t.yaw, p[0], p[1], e.tx, e.ty, cd); r.crewAux = r.crewLay.a; startAttack(m, true);
      if (m.at) return [m.at[0], m.at[1] + 7, m.at[2]];
    }
    const h = wrap(Math.atan2(-(e.ty - b.y), e.tx - b.x) - t.yaw), nth = gun && wi > t.wi ? wi - 1 : wi; // (counted without the weapon its gun stands for)
    return placed(loophole(t.pool, t.bs, h, nth, turn(r, wi)), [0, 0, 0], 0, t.yaw, t.bs, t.x, t.y, t.z);
  }
  // ---- a unit fires weapon e.wi: where that weapon's muzzle is (mouths.js), as the unit is drawn: on its machine, its ship, in its
  // hands or on its beast's back. { at (world), kick: its barrel recoils }, or null where nothing is known of it (a low-poly model)
  const poseOf = (m, clip) => clip ? clipRows(m.pk, clip, beatOf(m.pk, clip)) : clipRows(m.pk, m.style.idle, 0);
  const ownParts = (T) => T.own >= 0 ? { d: POSES.POSE.data, at: T.own } : null; // (as the last picture left them)
  function bodyMouth(r, wi, h) {
    const T = r.ts, sk = T && T.sk, a = r.sa; if (!sk || !a) return null;
    const l = skinMouths(sk, wi, poseOf), m = l && l[pick(l.pts || (l.pts = l.map(q => q.p)), turn(r, wi), h)]; if (!m) return null;
    if (m.mdl !== sk) return onSkin(skinMouth(m, T.mo, ownParts(T.m)), T.m); // (on the beast he rides)
    const ac = a.ac && sk.pk.clips[a.ac] ? a.ac : sk.style.attack, ro = clipRows(sk.pk, ac, Math.max(a.atk, beatOf(sk.pk, ac))); // (the pose of this shot: he is on his way into it)
    return onSkin(skinMouth(m, ro, ownParts(T.b)), T.b);
  }
  // the engines a body carries on its back, or the beast under it (models with `vents`: a race's own packs): a puff out of one of
  // the pipes now and then, more on the move, in the way of its race and Age (shots.js vent)
  function smoke(r, sk, dt) {
    const T = r.ts, on = sk.mount && sk.mount.vents ? sk.mount : sk.vents ? sk : null; if (!on || !T) return;
    const go = r.mv > 0.3 || r.o.fly; if (Math.random() > dt * (on !== sk || on.h >= 3 ? 3 : 0.7) * (go ? 2 : 1)) return;
    const L = lookOf(r.o); if (!L) return;
    const l = ventsOf(on, poseOf), v = l[Math.random() * l.length | 0], at = on === sk ? T.b : T.m, p = onSkin(skinMouth(v, on === sk ? T.ro : T.mo, ownParts(at)), at);
    shots.vent(L, p[0], p[1], p[2], v.r * at.s, go, -Math.cos(r.yaw), Math.sin(r.yaw));
  }
  // a ship's funnels (a model with `smoke`: their mouths, in its own metres), in the way of its race and Age, thicker under way
  function funnels(r, u, d, pl, x, y, z, us, dt) {
    const k = pl.hull / Math.max(1e-3, pl.sm.d.size[0]) * us, cs = Math.cos(r.yaw), sn = Math.sin(r.yaw), go = r.spd > 2, L = lookOf(u), R = clamp(pl.hull / 42, 0.55, 1.25) * us;
    for (const p of pl.sm.d.smoke) {
      if (Math.random() > dt * (go ? 2.2 : 0.8)) continue;
      const a = x + (p[0] * cs + p[2] * sn) * k, b = y + p[1] * k, c = z + (-p[0] * sn + p[2] * cs) * k;
      if (L) shots.vent(L, a, b, c, R, go, -cs, sn); else fx.chimney(a, b, c, R, (d.age || 1) >= 3);
    }
  }
  // the end of a gun on a carriage of its own (the building packs' models): its front-most point, a little up from the middle
  function cartMouth(q, T) {
    const P = vtx(q, 'position');
    if (!q.tip) { const l = []; for (let i = 0; i < P.length; i += 3) l.push([P[i], i]); l.sort((a, b) => b[0] - a[0]); const m = [0, 0, 0], n = Math.min(12, l.length); for (let j = 0; j < n; j++) for (let k = 0; k < 3; k++) m[k] += P[l[j][1] + k] / n; q.tip = m; }
    return onModel(q.tip, null, T);
  }
  function unitMouth(r, wi, tx, tz) {
    const u = r.o, h = wrap(Math.atan2(-(tz - Z(r.vy)), tx - X(r.vx)) - r.yaw); let at = null, kick = true;
    r.muz = null; if (r.vx == null) return null;
    if (r.cart) at = cartMouth(r.cart.pool, r.tc);
    else if (r.ts) at = bodyMouth(r, wi, h);
    else if (r.tm) { const m = mach.mouth(r, wi, tx, tz); if (m) { at = m.at; kick = m.kick; } }
    else if (r.th) { const l = shipMouths(r.th.hull, u.key, wi), m = l && l[pick(l.pts || (l.pts = l.map(q => q.p)), turn(r, wi), h)]; if (m) { at = onModel(m.p, m, r.th); kick = m.barrel; } }
    if (!at) return null;
    // a target closer than the gun is long: from so far along the barrel that the shot still goes forward
    const cx = X(r.vx), cz = Z(r.vy), dx = tx - cx, dz = tz - cz, d2 = dx * dx + dz * dz || 1, f = ((at[0] - cx) * dx + (at[2] - cz) * dz) / d2;
    if (f > 0.7) { const k = 0.7 / f; at[0] = cx + (at[0] - cx) * k; at[2] = cz + (at[2] - cz) * k; }
    r.muz = at; return { at, kick };
  }
  // the blade he strikes with in the blow under way, as it is drawn in this picture (bladeOf): the place of its end and how far in from there
  // its trail reaches, in the world; how fast it goes at the most (px a second); stab: it goes point first; at: how long until the blow
  // lands (s, below 0), mixed: he is still on his way into the clip. null for a machine, a beast, or a blow without one
  function blade(r) {
    const T = r.ts, a = r.sa, sk = T && T.sk, clip = a && a.ac; if (!sk || !T.ro || !clip || sk.beast || !sk.pk.clips[clip]) return null;
    const w = bladeOf(sk, clip, t => clipRows(sk.pk, clip, Math.max(0, beatOf(sk.pk, clip) + t))); if (!w) return null;
    const [p, q] = bladeAt(sk, w, T.ro, ownParts(T.b)); const at = a.atk >= 0 ? a.atk - beatOf(sk.pk, clip) : 1; return { end: onSkin(p, T.b), in: onSkin(q, T.b), top: w.top * T.b.s, stab: w.stab, on: at >= w.from && at <= w.to && !(a.fade > 0) };
  }
  function unitShot(r, e) {
    const wi = e.wi || 0, sk = r.skin;
    startAttack(r, true, sk && ownBlow(sk, wi), wi); // (a shot: a dragoon fires its pistol)
    const m = unitMouth(r, wi, X(e.tx), Z(e.ty)); if (!m || m.kick) r.act = 1; // (only the gun that fires recoils)
    if (m && r.tm && !r.o.fly && !(r.o.def && r.o.def.sea) && r.vx != null) { const w = r.o.weapons[wi], k = clamp(((w && w.dmg) || 0) / 130, 0, 1); if (k > 0.2) knock(r, (r.o.def.r >= 17 ? 0.2 : 0.38) * k, r.vx - e.tx, r.vy - e.ty, 16); } // (a heavy gun rocks the whole hull back on its springs)
    return m && m.at;
  }
  // a caster's lightning leaves the hand he holds out: he casts, and where that hand is (e: a spell's event, id: the caster)
  function castFrom(id, tx, ty) {
    const r = id != null ? objs.get(id) : null; if (!r || r.kind !== 'unit' || !r.o.weapons) return null;
    const wi = Math.max(0, r.o.weapons.findIndex(w => w.spell)); r.act = 1; startAttack(r, true, r.skin && ownBlow(r.skin, wi), wi);
    const m = unitMouth(r, wi, X(tx), Z(ty)); return m && m.at;
  }
  const throwsFire = id => { const r = id != null ? objs.get(id) : null; return !!r && CASTERS.has(r.o.key); };
  // the casters whose spells are fire throw fireballs (firecast.js; onEvent: zap, fork). hand: where that hand is right now, as he is
  // drawn; swing: the clip of his cast, begun so that he lets go in s seconds
  const fires = createFirecasts({ S, scene, fx, view: {
    stage: st, battle: () => game, dist: () => cam.dist, X, Z, units: objs, drawnAt, ground: (x, y) => world.hU(x, y), water: () => world.water, wet: (x, y) => { const t = world.map ? TR.typeAt(world.map, x, y) : TR.OPEN; return t === TR.WATER || t === TR.DEEP || t === TR.SEA || t === TR.FORD; }, fog: () => lowFog,
    hand(r, wi) { const T = r.ts, a = r.sa, m = T && a && T.sk && (skinMouths(T.sk, wi, poseOf) || [])[0]; return m && m.mdl === T.sk ? onSkin(skinMouth(m, clipRows(T.sk.pk, a.clip, a.t), ownParts(T.b)), T.b) : null; },
    swing(r, wi, s) {
      const sk = r.skin, a = r.sa; if (!sk || !a) { r.act = 1; return true; }
      const clip = ownBlow(sk, wi), b = beatOf(sk.pk, clip || sk.style.attack); if (s > b) return false;
      const was = a.atk; startAttack(r, true, clip, wi); if (a.atk !== was) a.atk = Math.max(0, beatOf(sk.pk, a.ac) - Math.max(s, 0.03)); return true;
    },
    land: at => impact.burnt(at) // (a fireball has hit: whoever it hit feels it now)
  } });
  const shotFrom = new WeakMap(); // a shot in the air -> the same shot, but starting at its weapon's muzzle (the sim's start in the middle of whoever fires)
  function leaves(e, w, at) { // (events come in the order of the shots: the oldest of its fresh ones not placed yet)
    for (const p of game.projs) if (p.src && p.src.id === e.id && p.w.name === w.name && !shotFrom.has(p) && p.life > p.max - 0.2) { const sx = at[0] + S.W / 2, sy = at[2] + S.MID; shotFrom.set(p, Object.assign(Object.create(p), { sx, sy, a0: (at[1] - 5 - surf(sx, sy)) / ALT, laid: true })); return; }
  }
  // the life of the base (lively.js): how each building springs and hops, units on their way out, a new Age, a sale, the end
  const life = createLively({ S, fx, world, X, Z, objs, pools, cam, screen: ndc, me: () => ME, seat: () => MEP, fog: lowFog, warm: (b, age) => hqReady(ownerRace(b, bldDef(b)), age),
    ghost: (b, def, x, y, z, s, lid, fl) => ghostPut(def, b.key, b.x, b.y, y, s, lid, fl, 0, leanOf(def, b.x, b.y)) });
  const footing = createFooting({ scene, S, hS: world.hS, level: () => level }); // the earth, stones and weeds at a building's foot
  function drawBuildings(g, o, dt) {
    const seen = new Set();
    for (const b of g.buildings) {
      if (!b.alive || !o.seeable(b)) continue;
      seen.add(b.id);
      const def = bldDef(b), key = b.hq ? null : (def.base || b.key); // a race building is drawn from the Humanity building in its role (def.base), in its race's style
      let r = objs.get(b.id);
      if (!r) { r = { o: b, kind: 'bld', act: 0, aux: 0, hp: b.hp, fl: 0 }; objs.set(b.id, r); if (b.cons == null && b.hp >= b.maxHp && !r.quiet) { /* already standing (a new view) */ } }
      r.o = b; r.seen = true;
      const pool = bldPool(key, life.ageOf(r, b), def, ownerRace(b, def), b.hq ? null : b.key, seaFlip(def, b.side, b.x, b.y)), yaw = bldTurn(def, b.side, b.x, b.y), x = X(b.x), z = Z(b.y), c = TEAM[b.side] || TEAM[0];
      const bs0 = bldScale(b, def), top = (pool.top || 20) * bs0, sz = b.hq ? 2.2 : def.cat === 'wall' ? 0.8 : bs0; // (sz: its scaffold's size)
      const L = life.bld(r, b, def, x, z, yaw, bs0, top, sz, c), bs = bs0 * L.s, gy = L.h; // how it springs and hops now
      r.pool = pool; if (lowFog && b.cons == null) lowFog.plot(x, z, 30 * bs, o.fxDt || 0);
      r.top = top; // (the overlay hangs this building's bars just over its model: api.top)
      r.yaw = yaw; r.bs = bs0;
      if (b.weapons && b.weapons.length) layWeapons(r, b, pool, key, x, gy, z, yaw, bs, b.cons == null ? o.fxDt || 0 : 0);
      else if (def.ram) counter.lay(r, b, pool, x, gy, z, yaw, bs, o.fxDt || 0, g); // counter-artillery: on the shells coming in
      r.act = Math.max(0, r.act - dt * 2.5);
      const j = r.j; if (j) impact.pace(r, dt, o.fxDt || 0); // (a hit's own flash and jolt; what burns or crumbles by itself flashes as before)
      if (b.hp < r.hp - 0.5 && !(j && g.t - j.told < 0.05)) r.fl = 0.5; r.hp = b.hp; r.fl = j && j.lit ? j.fk : Math.max(0, r.fl - dt * 5);
      // health as drawn: a building site starts at 15% and fills up as it is built (sim placeBuilding), so it is measured against
      // what it should have by now; before, every site was charred, smoking and on fire until it was two thirds up
      const hf = b.hp / (b.maxHp * (b.cons != null ? Math.min(1, 0.15 + 0.85 * b.cons) : 1)), ch = hf < 0.5 ? (0.5 - hf) * 0.9 : 0;
      r.ch = ch; const age = life.ageOf(r, b);
      if (!r.how) { // (how it breaks; and what is built where a ruin lies clears the pieces away)
        const wall = def.cat === 'wall', [hx, hz] = b.hq ? S.FOOT.hq : S.footHalf(def); r.how = { race: ownerRace(b, def), age, key, hq: !!b.hq, wall, bs: bs0, cells: S.cellsOf(def) }; brk.clear(x, z, hx, Math.max(hz, 14));
      }
      if (def.cat !== 'mine') { r.how.age = age; brk.want(pool, r.how, hf < 0.75 ? 2 : 1); }
      const jq = j && j.q && b.cons == null ? 1 + j.q : 1, bq = bs / Math.sqrt(jq); // (pressed flat by a hit, and as much broader: impact.js)
      const lid = b.cons != null ? Math.max(0.5, top * b.cons * L.x) / bs : 1e5 * L.st * jq * Math.sqrt(jq); // cut at the height built so far, or stretched
      const wob = def.cat === 'wall' ? ((b.id * 7919 % 101) / 100 - 0.5) * (age === 3 || age === 4 ? 0.4 : 1) : 0; // (no wall is laid by the ruler: each length a little out of line, askew and higher or lower than the next)
      pool.put(x + wob * 1.7, gy, z, pool.spin ? yaw + r.aux : yaw + ((b.id * 31 % 7) / 3 - 1) * wob * 0.07, bq * (1 + Math.abs(wob) * 0.09), clock * 3, r.roof = roofOf(def, ownerRace(b, def), age, b.x, b.y), r.act, c[0], c[1], c[2], r.fl, pool.spin ? 0 : r.aux, 0, ch, lid);
      if (b.cons == null) footing.put(b.id, b.side, pool, x, z, yaw, bs0, ownerRace(b, def), age, def, key);
      const post = def.cat === 'wall' || def.cat === 'defense'; // (guns and walls stand in rows: only every fourth has a light, or they would look like a string of beads)
      if (hearth.lit && b.cons == null && !(b.stunT > g.t) && def.cat !== 'mine' && (!post || b.id % 4 === 0)) // its lights at night (an EMP puts them out)
        hearth.house(b.id, x, z, b.hq ? 42 : def.cat === 'wall' ? 7 : 14 * bs0, world.hS(b.x, b.y), ownerRace(b, def), b.age, b.hq ? 2.5 : post ? 0.4 : 0.7 + 0.25 * bs0, b.hq ? 7 : post || bs0 < 1.4 ? 1 : 2, b.hq ? 14 : def.cat === 'wall' ? 12 : 8, b.hq ? 1 : clamp(top / 110, 0.12, 0.6), ME ? -1 : 1);
      // chimney smoke from a standing building (a burning one smokes all over: below)
      if (pool.smoke && b.cons == null && hf >= 0.6 && o.fxDt > 0) {
        const cs = Math.cos(yaw), sn = Math.sin(yaw), s = b.hq ? 1.5 : bs;
        for (const p of pool.smoke) if (Math.random() < o.fxDt * 1.4) fx.chimney(x + (p[0] * cs + p[2] * sn) * bs, gy + p[1] * bs, z + (-p[0] * sn + p[2] * cs) * bs, s, b.age >= 3);
      }
      if (def.strike && def.strike.kind === 'plasma') vesperCannon(r, b, pool, x, gy, z, yaw, bs, g, o); // the Vesper cannon's muzzle and charge
      if (pool.crew && b.cons == null) {
        const cr = pool.crew, sk = SKIN.ready && skinFor(cr.unit, ownerRace(b, def), b.id), a = cr.at, cs = Math.cos(yaw), sn = Math.sin(yaw);
        if (sk) {
          if (!r.crew) r.crew = cr.spots.map(() => ({ yaw }));
          const ca = yaw + (r.crewAux || 0), oc = cr.orbit ? Math.cos(ca) : cs, os = cr.orbit ? Math.sin(ca) : sn;
          cr.spots.forEach(([dx, dz, dy], i) => {
            const m = r.crew[i]; m.yaw = ca; m.skin = sk;
            const px = x + (a[0] * cs + a[2] * sn + dx * oc + dz * os) * bs, pz = z + (-a[0] * sn + a[2] * cs - dx * os + dz * oc) * bs;
            m.at = [px, gy + (a[1] + (dy || 0)) * bs, pz];
            drawSkin(m, sk, { moving: false }, px, gy + (a[1] + (dy || 0)) * bs, pz, 1 + 0.25 * off, c, 1, r.fl, ch, dt);
          });
        } else if (cr.tur) cr.tur().put(x, gy, z, yaw, bq, clock * 3, 0, r.act, c[0], c[1], c[2], r.fl, r.crewAux || 0, 0, ch, lid);
      }
      if (b.cons != null) {
        scaffold.put(x, 0, z, yaw, sz, 0, 0, 0, c[0], c[1], c[2], 0, 0, 0, 0, Math.min((top * b.cons + 9) / bs0, 1e5));
        if (o.fxDt > 0 && Math.random() < o.fxDt * 3) { if (b.age <= 2) fx.dust(x + rnd(-10, 10), 2, z + rnd(-10, 10), 3, 0.3); else fx.spark(x + rnd(-8, 8), top * b.cons, z + rnd(-8, 8), 2, 18, '#ffe7a0'); }
      }
      // a level or an Age refit under way (upgrade times, GEP 2026-12-21): work sparks (dust in the first two Ages) over it
      if (b.up && o.fxDt > 0 && Math.random() < o.fxDt * 2.2) { if (b.age <= 2) fx.dust(x + rnd(-10, 10), top * 0.6, z + rnd(-10, 10), 2, 0.25); else fx.spark(x + rnd(-8, 8), top * (0.55 + Math.random() * 0.45), z + rnd(-8, 8), 2, 18, '#ffe7a0'); }
      // smoke and fire as it gets knocked about
      if (hf < 0.6 && o.fxDt > 0 && def.cat !== 'wall' && def.cat !== 'mine') {
        const R = b.hq ? 26 : 11 * bs, k = (0.6 - hf) / 0.6;
        if (Math.random() < o.fxDt * (2 + k * 8)) fx.smoke(x + rnd(-R, R), rnd(8, top * 0.9), z + rnd(-R, R), 1.3 + k, 0.5, k > 0.5);
        if (hf < 0.3 && Math.random() < o.fxDt * 14) fx.fire(x + rnd(-R, R) * 0.7, rnd(4, top * 0.7), z + rnd(-R, R) * 0.7, 1, 1.2);
      }
    }
    // remembered enemy buildings, as last seen (the fog shades them)
    if (g.fog && g.seen && g.seen[ME]) for (const [id, mm] of g.seen[ME]) {
      if (seen.has(id)) continue;
      const def = mm.hq ? { cat: 'hq' } : (mm.def || S.BUILDINGS[mm.key] || {}), c = TEAM[1 - ME], race = ownerRace({ side: 1 - ME, pl: mm.pl }, def);
      const pool = bldPool(mm.hq ? null : (def.base || mm.key), mm.age, def, race, mm.hq ? null : mm.key, seaFlip(def, 1 - ME, mm.x, mm.y)); pool.put(X(mm.x), 0, Z(mm.y), bldTurn(def, 1 - ME, mm.x, mm.y), bldScale(mm, def), 0, roofOf(def, race, mm.age, mm.x, mm.y), 0, c[0], c[1], c[2], 0, 0, 0, 0.3, 1e5);
      if (mm.cons == null) footing.put(id, 1 - ME, pool, X(mm.x), Z(mm.y), bldTurn(def, 1 - ME, mm.x, mm.y), bldScale(mm, def), race, mm.age, def, def.base || mm.key);
    }
    footing.end();
    drawGhost(g, o, dt);
    for (const [id, r] of objs) {
      if (r.kind !== 'bld' || seen.has(id)) continue;
      objs.delete(id);
      brk.gone(id); if (r.o.alive === false && r.seen) { if (r.o.sold && r.pool) life.sold(r, r.pool, X(r.o.x), Z(r.o.y), bldTurn(bldDef(r.o), r.o.side, r.o.x, r.o.y) + (r.pool.spin ? r.aux : 0), bldScale(r.o, bldDef(r.o)), TEAM[r.o.side] || TEAM[0], r.pool.spin ? 0 : r.aux); else fallDown(r); } // (sold: taken down, not blown up)
    }
    life.draw();
    // the ruins: their pieces are drawn where the physics left them (it took its step before the dead were drawn)
    ruinView.setFromProjectionMatrix(ruinM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth); brk.draw((o.fxDt || 0) * PH.timeScale, ruinView);
    if (lowFog) for (const q of brk.ruins) lowFog.plot(q.x, q.z, brk.reach(q) * 1.35, o.fxDt || 0, 0.92);
  }
  // The building being placed (GEP 2026-12-21: "show the building model on the cursor"): its own model, see-through, on the spot
  // the panel's ghost locks on to (o.place.at), as big as it will stand; glowing faintly where it fits, dark where it does not.
  const ghostMat = src => {
    const m = src.clone(); if (src.userData.page) usesPage(m, src.userData.page);
    m.transparent = true; m.side = THREE.FrontSide; m.opacity = 0.72; // (its outside only, and that hiding its far side: not its insides through its roof)
    if (src.opacityNode) { m.opacityNode = src.opacityNode.mul(0.72); m.alphaTest = 0.05; }
    return m;
  };
  function ghostPut(def, key, sx, sy, y, s, lid, fl, ch = 0, lean = 0) { // one of the player's own, see-through, at the sim spot (sx, sy), y up
    const who = { side: ME, pl: MEP }, c = TEAM[ME] || TEAM[0], src = bldPool(def.base || key, def.age, def, ownerRace(who, def), key, seaFlip(def, ME, sx, sy));
    const gp = pools.ghost.get(src.key, () => ({ geo: src.src, mat: ghostMat(src.mat) }));
    gp.also = src.also && src.also.map(q => pools.ghost.get(q.key, () => ({ geo: q.src, mat: ghostMat(q.mat), o: { order: -1 } }))); // (its dock first)
    gp.put(X(sx), y, Z(sy), bldYaw(def, ME, sx, sy) + lean, s, 0, 0, 0, c[0], c[1], c[2], fl, 0, 0, ch, lid);
  }
  // It glides from one spot it locks on to to the next instead of jumping there, hangs a little over the ground, and bows as it lands on a new one
  const ghosts = [];
  function drawGhost(g, o, dt) {
    for (const q of o.soon || []) { const d = S.BUILDINGS[q.key]; if (d && d.cat !== 'mine') for (const at of q.ats) ghostPut(d, q.key, at.x + life.aside, at.y, 0, bldScale(null, d), 1e5, 0.05); } // (ordered online, on its way back from the host: ui.js SOON)
    const pl = o.place, def = pl && pl.key && S.BUILDINGS[pl.key];
    if (!pl || !pl.ats || !def || def.cat === 'mine') { ghosts.length = 0; return; }
    const bs = bldScale(null, def), k = o.reduceMotion ? 1 : 1 - Math.exp(-dt * 26); ghosts.length = pl.ats.length;
    pl.ats.forEach((at, i) => {
      let q = ghosts[i]; if (!q || q.key !== pl.key || Math.hypot(q.x - at.x, q.y - at.y) > 260) q = ghosts[i] = { key: pl.key, x: at.x, y: at.y, ax: at.x, ay: at.y, t: 0 }; // (just picked, or thrown across the field: there at once)
      if (q.ax !== at.x || q.ay !== at.y) { q.ax = at.x; q.ay = at.y; q.t = 0; } q.t += dt; q.x += (at.x - q.x) * k; q.y += (at.y - q.y) * k;
      const w = o.reduceMotion ? 0 : Math.exp(-q.t * 9) * Math.cos(q.t * 26) * 0.09, x = 1 - w, s = 1 / Math.sqrt(x); // (w: how far it bows)
      ghostPut(def, pl.key, q.x + life.aside, q.y, at.ok ? 1.2 + 0.8 * Math.sin(clock * 4) : 0, bs * s, 1e5 * x / s, at.ok ? 0.1 + 0.08 * Math.sin(clock * 4) : 0, at.ok ? 0 : 0.7);
    });
  }
  // ---- the blow that brought it down: where it came in, how far it reached and how hard it pushed. The last heavy one counts
  const SHOVE = { ball: 34, shell: 42, rocket: 46, plasma: 50, beam: 26, bolt: 20, bomb: 60, torp: 40 };
  function blow(r, how, x, y, z, reach, dx, dz, k) { const w = r.blow; if (w && clock - w.t < 0.25 && w.k > k) return; r.blow = { how, x, y, z, r: reach, dx, dz, k, t: clock }; }
  function bldHit(r, e) { // a shot, an arrow or an axe on its wall
    if (!r.pool || e.sx == null) return; const b = r.o, dx = e.sx - b.x, dy = e.sy - b.y, l = Math.hypot(dx, dy) || 1, w = wallsOf(r.pool), R = Math.min(w[0], w[1]) * r.bs, top = r.top || 20, k = SHOVE[e.proj] || (e.melee ? 8 : 10);
    blow(r, e.melee ? 'blade' : k > 12 ? 'shot' : 'arrow', X(b.x) + dx / l * R, e.melee ? 5 : top * (0.3 + 0.25 * ((e.id * 7 + (r.nth = (r.nth || 0) + 1) * 3) % 5) / 4), Z(b.y) + dy / l * R, k > 12 ? 10 : 6, -dx / l, -dy / l, k);
  }
  function bldBoom(e) { // a blast beside it or on it. True: it brings one down
    const q = clamp(Math.sqrt((e.dmg || 200) / 300), 0.7, 1.9); let down = false; for (const [, r] of objs) { if (r.kind !== 'bld' || !r.pool) continue; const b = r.o, d = Math.hypot(b.x - e.x, b.y - e.y), R = Math.max(...wallsOf(r.pool)) * r.bs; if (d > (e.r || 14) + R + 6) continue;
      const top = r.top || 20, y = d < R * 0.7 ? top * 0.75 : Math.min(8, top * 0.4); blow(r, 'blast', X(e.x), y, Z(e.y), clamp((e.r || 14) * 0.5, 8, R * 0.9 + 6), 0, 0, 38 * q); if (b.alive === false) down = true; }
    return down;
  }
  // a house bursts into dust and fire, not into the smoke of the powder that hit it: what comes down has to be seen
  const CRUMBLE = { art: ['boomA', 'boomA', 'burstB'], ramp: RAMP.fire, heat: 0, smoke: [[0.4, 0.34, 0.265], [0.62, 0.55, 0.445]], core: [1, 0.62, 0.3], glow: '#ff9a48', dirt: 0.6, fireK: 0.75, puffs: 0.8 };
  function fallDown(r) {
    const b = r.o, def = bldDef(b); if (def.cat === 'mine' || !r.pool) return;
    const x = X(b.x), z = Z(b.y), pool = r.pool, bs = r.bs, wall = def.cat === 'wall', R = b.hq ? 30 : wall ? 8 : 14 * bs, top = r.top || 20, c = TEAM[b.side] || TEAM[0], aux = r.aux, h = r.blow && clock - r.blow.t < 1.5 ? r.blow : { how: 'none', x: x + (b.side ? -1 : 1) * R, y: top * 0.3, z, r: 7, dx: b.side ? 1 : -1, dz: 0, k: 10 }, spin = !!pool.spin;
    const cut = b.cons != null ? Math.max(0.5, top * b.cons) : 1e5, bang = h.how === 'blast' || h.how === 'shot' || b.age >= 3, cols = b.age >= 3 ? ['#8f877a', '#5b5f66', '#a39c8d', '#4d4a42'] : ['#8f877a', '#6b5636', '#a39c8d', '#4d4a42'];
    // the burst where it was hit; the rest of the dust rises as the pieces come down (breakup.js land)
    const burst = (seen = true) => { // (of a whole base coming down, what is out of the picture only marks the ground)
      if (!seen) ; else if (bang) fx.blast(h.x, h.y, h.z, b.hq ? 2.4 : wall ? 0.6 : 1.1, { cols, style: CRUMBLE, air: h.y > 9, wet: world.hS(b.x, b.y) < world.water - 0.5 }); else for (let i = 0; i < 4; i++) fx.dust(h.x + rnd(-3, 3), h.y + rnd(-2, 3), h.z + rnd(-3, 3), 4, 0.6);
      if (seen && !wall) { fx.chunks(h.x, h.y, h.z, b.hq ? 9 : 5, 26, cols, { size: b.hq ? 1.6 : 1.1, smoke: bang, life: 1.5 }); if (b.hq) fx.addShake(0.6, x, 6, z); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; fx.dust(x + Math.cos(a) * R * 0.9, 2, z + Math.sin(a) * R * 0.9, R * 0.32, 0.5); } }
      world.mark(b.x, b.y, R * 1.6, 'scorch'); if (!wall) world.wreck(b.x, b.y, R * 1.5, 300);
    };
    const down = brk.fall({ id: b.id, pool, b: r.how, x, y: 0, z, yaw: r.yaw + (spin ? aux : 0), aux: spin ? 0 : aux, bs, c, top, cut, R, hit: h, char: Math.max(r.ch || 0, h.how === 'blast' ? 0.3 : 0.16), burn: wall ? 0 : b.hq ? 1.6 : 1,
      roof: r.roof, on: burst, draw: () => pool.put(x, 0, z, spin ? r.yaw + aux : r.yaw, bs, clock * 3, r.roof || 0, 0, c[0], c[1], c[2], 0, spin ? 0 : aux, 0, r.ch || 0, cut / bs) });
    if (!down) burst(); // (a ditch: nothing of it stands up)
    if (b.hq) slowmo(x, 20, z, 0.3, 0.6, 1.8);
  }

  // ---------------------------------------------------------------- shots in flight
  // how wide and how far a shot parts the low fog on its way (mist.js)
  const SHOOTS = { bullet: 1, shell: 1, rocket: 1, flak: 1, beam: 1, plasma: 1 }, HEAVY = { shell: 1, rocket: 1, ball: 1, plasma: 1, bolt: 1 }; // (blows.js: what flashes as it is fired; what hits hard)
  const SHOT_FOG = { arrow: [5, 0.5], bolt: [5.5, 0.65], ball: [7, 0.9], shell: [7.5, 1], rocket: [7.5, 1], plasma: [8.5, 1.1] };
  // where a shot in the air is drawn, as a function of how far it has flown (0..1): in the world, y up. The sim lands a shot at a unit on
  // that unit wherever it has gone: so its path ends on him as he is drawn now, not where he stood when it left (an arrow went past, or
  // through him and on, before it hit)
  function flightOf(p) {
    const on = !p.w.splash && !p.block && !p.miss && !p.veil && p.target && p.target.alive ? objs.get(p.target.id) : null, tx = on && on.vx != null ? on.vx : p.tx, ty = on && on.vy != null ? on.vy : p.ty;
    const kind = p.w.proj, d = Math.hypot(tx - p.sx, ty - p.sy); let arc = 0;
    if (kind === 'shell' && p.w.minRange) arc = S.shellLob ? S.shellLob(p.w, d).h : d * 0.25;
    else if (kind === 'shell' || kind === 'ball') arc = d * 0.04;
    else if (kind === 'arrow') arc = d * 0.16; else if (kind === 'bolt') arc = d * 0.06;
    const bomb = kind === 'bomb'; // it leaves the bomber at the bomber's own speed, loses it to the air, and falls faster and faster
    const from = !p.laid && p.a0 > 4 && p.src && p.src.fly ? airOf(p.src) : 0, up = p.a1 > 4 && p.target && p.target.fly ? (on && on.alt) || airOf(p.target) : 0; // (a craft is met, and drops its bombs, where it is drawn: aloft.js)
    return q => { const f = bomb ? 1 - Math.pow(1 - q, 2.8) : q, x = p.sx + (tx - p.sx) * f, y = p.sy + (ty - p.sy) * f, h0 = from || (p.a0 || 0) * ALT + surf(p.sx, p.sy) + 5, h1 = up || (p.a1 || 0) * ALT + surf(tx, ty) + 4 + (p.w.minRange || bomb || p.block || p.miss ? 0 : chest(p.target)); return [X(x), h0 + (h1 - h0) * (bomb ? q * q : q) + arc * 4 * q * (1 - q), Z(y)]; };
  }
  // counter-artillery (counterfire.js): a shell is met where it is drawn
  const counter = createCounterfire({ S, fx, RAMP, beam, path: p => flightOf(shotFrom.get(p) || p), at: pivotOf, gun: gunOn, fog: () => lowFog });
  // A thin smoke trail behind every artillery shell (GEP 2026-12-24), a little thicker for the big guns (exhaust.js). A stone thrown
  // by an engine (Age 1) has no powder in it: it keeps its few loose puffs of dust.
  function shellTrail(q, p, a) { // (no thicker on the screen where the arc comes up close to the camera than down on the ground)
    const E = camera.matrixWorldInverse.elements, near = clamp(-(E[2] * a[0] + E[6] * a[1] + E[10] * a[2] + E[14]) / cam.dist, 0.12, 1); exhaust.shell(q, a[0], a[1], a[2], clamp((p.w.splash || 0) / 45, 1, 1.45) * near * (1 + 0.6 * off));
  }
  const flown = new WeakMap(); // a shot with a look of its own -> where it was drawn last, and how far it has come
  function drawProjs(g, o) {
    const busy = Math.min(1, 70 / (g.projs.length || 1)); // (the sky full of arrows: fewer motes round each)
    const glide = sinceStep();
    for (const q of g.projs) {
      const p = shotFrom.get(q) || q; if (!p.w) continue;
      const kind = p.w.proj, rocket = kind === 'rocket', t = clamp(1 - (p.life - (rocket ? glide : 0)) / p.max, 0, 1);
      if (!kind || kind === 'beam' || kind === 'bullet') continue; // (a bullet: its tracer flies from the 'fire' event)
      if (g.fog && !o.seeable({ side: p.side, x: p.sx + (p.tx - p.sx) * t, y: p.sy + (p.ty - p.sy) * t, kind: 'proj' })) continue;
      const d = Math.hypot(p.tx - p.sx, p.ty - p.sy);
      if (kind === 'torpedo') { // runs just under the surface, a line of foam behind it
        const qx = p.sx + (p.tx - p.sx) * t, qy = p.sy + (p.ty - p.sy) * t, dx = p.tx - p.sx, dz = p.ty - p.sy;
        projPool('torpedo').put(X(qx), world.water - 0.5, Z(qy), Math.atan2(dx, dz), 1, 0, 0, 0, 1, 1, 1, 0, 0, 1, 0, 1e5);
        if (o.fxDt > 0 && Math.random() < 0.8) fx.foam(X(qx) - dx / (d || 1) * 3, world.water + 0.2, Z(qy) - dz / (d || 1) * 3, 0.9, 0.55);
        continue;
      }
      const bomb = kind === 'bomb', pos = flightOf(p);
      const a = pos(t), t0 = Math.min(t, 0.98), a0 = t0 < t ? pos(t0) : a, b = pos(t0 + 0.02);
      const dx = b[0] - a0[0], dy = b[1] - a0[1], dz = b[2] - a0[2], D = Math.hypot(dx, dy, dz) || 1;
      const th = Math.acos(clamp(dy / D, -1, 1)), yw = Math.atan2(dx, dz);
      const key = kind === 'shell' && !p.w.minRange && (p.att && p.att.age === 1) ? 'ball' : kind === 'arrow' && /javelin/i.test(p.w.name || '') ? 'javelin' : PROJ[kind] ? kind : 'shell';
      const L = lookOf(q.src), own = L && shots.model(L, kind, p.w), motor = own && (L.trails[own] || {}).motor;
      const sz = bomb ? clamp((p.w.splash || 0) / 18, 1.6, 3.2) * (1 + 0.2 * off) : (1 + 0.8 * off) * (rocket && !own ? clamp(Math.sqrt((p.w.dmg || 0) / 500), 0.8, 1.5) : 1); // (a missile's size goes by how hard it hits)
      const P = projPool(own || key), fire = P.src.userData.fire; if (!(RU.eye.value > 1 && Math.hypot(a[0] - camera.position.x, a[1] - camera.position.y, a[2] - camera.position.z) < RU.eye.value * 0.39)) P.put(a[0], a[1], a[2], yw, sz, 0, 0, 0, 1, 1, 1, 0, 0, th / HALF, 0, 1e5); // (right before the lens it is out of the picture at once, as an aircraft is there)
      if (fire) exhaust.tail(q, a[0], a[1], a[2], dx / D, dy / D, dz / D, sz, fire); // (the fire a race's own shot drags behind it)
      if (kind === 'arrow' || kind === 'bolt') { const at = p.target && objs.get(p.target.id); if (at) at.shotKey = own || key; } // (what stays stuck in whoever it hits: impact.js)
      if (motor) exhaust.rocket(q, a[0], a[1], a[2], dx / D, dy / D, dz / D, motor.size * sz, motor.burn, motor.back * sz, motor.smoke); // (a race's own rocket: its fire, on the nozzle of the rocket as large as it is drawn)
      else if (rocket && !own) exhaust.rocket(q, a[0], a[1], a[2], dx / D, dy / D, dz / D, sz); // (its flame and its smoke)
      if (!(o.fxDt > 0)) continue;
      const wake = lowFog && SHOT_FOG[kind]; if (wake) { const c = pos(Math.max(0, t - o.fxDt / p.max)), g0 = surf(p.sx + (p.tx - p.sx) * t, p.sy + (p.ty - p.sy) * t); lowFog.furrow(c[0], c[2], a[0], a[2], wake[0], wake[1], c[1] - g0, a[1] - g0); } // it tears the low fog open where it flies through it
      if (!rocket && !bomb && !(own && (L.trails[own] || {}).ribbon)) blows.tail(own ? kind : key, a[0], a[1], a[2], dx / D, dy / D, dz / D, sz, d * t, L ? L.ramp : (p.att && p.att.age <= 2) ? (kind === 'shell' ? RAMP.powder : RAMP.steel) : kind === 'arrow' || kind === 'bolt' ? RAMP.steel : RAMP.fire); // (its tail)
      if (own) { const was = flown.get(q), T = L.trails[own] || {}; if (T.ribbon) { exhaust.ribbon(q, a[0], a[1], a[2], T.ribbon * 0.62 * (1 + 0.5 * off), col(T.c || L.c), T.life || 0.4); if (T.helix) exhaust.braid(q, a, [dx / D, dy / D, dz / D], was ? was.far : 0, T.helix * (1 + 0.5 * off), col(T.c2 || L.c2), (T.life || 0.4) * 1.15); } if (was) { shots.fly(L, own, was.at, a, was.far, busy); was.far += Math.hypot(a[0] - was.at[0], a[1] - was.at[1], a[2] - was.at[2]); was.at = a; } else flown.set(q, { at: a, far: 0 }); if (kind === 'shell' && p.w.minRange && (L.trails[own] || {}).line) shellTrail(q, p, a); continue; }
      const bx = a[0] - dx / D * 4, by = a[1] - dy / D * 4, bz = a[2] - dz / D * 4;
      if (kind === 'plasma') { // a tail of light: one streak a frame, as long as the way it flew in it
        const go = Math.min(t * d, d / p.max * o.fxDt), w = go / 2; if (go > 0.5) fx.emit({ x: bx - dx / D * w, y: by - dy / D * w, z: bz - dz / D * w, vx: dx / D * 1e-3, vy: dy / D * 1e-3, vz: dz / D * 1e-3, life: 0.34, s0: 3.6, s1: 2, a0: 0.5, a1: 0, c0: [0.35, 0.62, 1], c1: [0.1, 0.22, 0.9], drag: 0, spin: 0, str: Math.max(1.01, go * 1.4 / 3.6) }, false);
      } else if (kind === 'shell' && p.w.minRange && !(p.att && p.att.age === 1)) shellTrail(q, p, a);
      else if (((kind === 'shell' && p.w.minRange) || bomb) && Math.random() < o.fxDt * 24) fx.smoke(bx, by, bz, 0.35, 0.45);
    }
  }
  // ICBMs, orbital lances, plasma salvos
  const strikeMarks = [];
  function drawStrikes(g, o) {
    frameN++; const glide = sinceStep();
    for (const k of g.strikes || []) {
      if (!k.alive) continue;
      const f = Math.min(1, k.t / k.flight), ring = k.side !== ME || o.ownStrikes !== false; // (the ring it can hit: always for an enemy's, a warning; for your side's while a strike building is selected)
      if (k.kind === 'icbm' && S.icbmPos) {
        const h0 = world.hS(k.sx, k.sy), h1 = world.hS(k.tx, k.ty); // its two stages, their engines and their smoke: exhaust.js
        exhaust.icbm(k, Math.min(1, (k.t + glide) / k.flight), q => { const p = S.icbmPos(k, q); return [X(p.x), p.h + h0 + (h1 - h0) * q, Z(p.y)]; });
        if (ring) strikeMarks.push([k.tx, k.ty, k.r || 110, '#ff5a3a', (0.45 + 0.35 * Math.sin(clock * (6 + 10 * f))) * Math.min(1, f * 4)]);
      } else if (k.kind === 'orbital') {
        const rr = (k.r || 130) * (1.5 - f * 0.5);
        if (ring) strikeMarks.push([k.tx, k.ty, rr, '#ff5a3a', 0.5 + 0.4 * Math.sin(clock * 12)]);
        if (o.fxDt > 0 && Math.random() < 0.5) fx.tracer(X(k.tx) + rnd(-rr, rr) * 0.6, rnd(200, 600), Z(k.ty) + rnd(-rr, rr) * 0.4, 0, -400, 0, 0.5, '#9fd8ff', 2);
      } else if (k.kind === 'plasma') vesperSalvo(k, o, ring);
    }
    for (const [id, v] of vBolts) if (v.frame !== frameN) vBolts.delete(id); // (landed, or caught on a veil)
  }
  // ---------------------------------------------------------------- the Vesper plasma cannon (Age 5 strike)
  // The sim throws the salvo (sim.js launchSalvo/stepSalvo): 3 bolts on a towering arc (S.plasmaPos), seen by both sides like
  // every strike. Drawn here: the charge gathering in the cannon's mouth through the last seconds before a salvo, the flare of
  // each shot, every bolt in the air (a white-hot head in a blue halo, a wake of plasma along its arc and a faint trace of it,
  // gliding between sim steps, leaving from the mouth as drawn and bending into the sim's arc), the ring the salvo can hit,
  // a mark and a glow on the ground where each bolt is coming down, its burst, and the splash when an Aegis veil holds it.
  const V_HOT = [0.85, 0.95, 1], V_PL = [0.42, 0.82, 1.6], V_PL2 = [0.5, 0.32, 1.25], V_SMOKE = [0.5, 0.56, 0.66];
  const vBolts = new Map(), vFrom = new Map(); // 'salvo id:n' -> the bolt as drawn; 'salvo id:n' -> the mouth it left from (world)
  let frameN = 0;
  // the mouth of a cannon model's barrel (model units): every cannon model points its barrel at +x (the enemy) and up, so the
  // front-most, highest vertices of its top 40% (worked out once per model)
  function muzzleOf(pool) {
    if (pool.muzzle) return pool.muzzle;
    const p = pool.src && pool.src.attributes && pool.src.attributes.position;
    if (!p) return (pool.muzzle = [10, (pool.top || 20) * 0.9, 0]);
    let top = 0; for (let i = 0; i < p.count; i++) top = Math.max(top, p.getY(i));
    const c = []; for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y > top * 0.6) c.push([p.getX(i) + y, i]); }
    c.sort((a, b) => b[0] - a[0]);
    const n = Math.min(24, c.length); let sx = 0, sy = 0, sz = 0;
    for (let j = 0; j < n; j++) { const i = c[j][1]; sx += p.getX(i); sy += p.getY(i); sz += p.getZ(i); }
    return (pool.muzzle = n ? [sx / n, sy / n, sz / n] : [10, top, 0]);
  }
  function vesperCannon(r, b, pool, x, gy, z, yaw, bs, g, o) {
    const m = muzzleOf(pool), cs = Math.cos(yaw), sn = Math.sin(yaw);
    const mx = x + (m[0] * cs + m[2] * sn) * bs, my = gy + m[1] * bs, mz = z + (-m[0] * sn + m[2] * cs) * bs;
    r.vm = [mx, my, mz];
    if (b.cons != null || !(o.fxDt > 0)) return;
    const P = g.players && g.players[b.pl != null ? b.pl : b.side];
    const firing = (g.strikes || []).some(k => k.alive && k.kind === 'plasma' && k.src === b.id && k.shots > 0);
    const left = (S.strikeCycle(b) - (b.timer || 0)) / Math.max(0.05, (P && P.ratio) || 1); // seconds to the next salvo
    if (!firing && !(left < 4)) return;
    // the charge: motes drawn into the mouth from round it, more and faster as it fills, and a glow in it that swells
    const c = firing ? 1 : clamp(1 - left / 4, 0, 1), dt = o.fxDt;
    for (let n = dt * (10 + 36 * c); n > 0; n--) {
      if (n < 1 && Math.random() > n) break;
      const a = rnd(0, TAU), rr = rnd(6, 13) * bs * 0.6, ox = Math.cos(a) * rr, oy = rnd(-rr, rr) * 0.6, oz = Math.sin(a) * rr, life = rnd(0.25, 0.45);
      fx.emit({ x: mx + ox, y: my + oy, z: mz + oz, vx: -ox / life, vy: -oy / life, vz: -oz / life, life, s0: rnd(2, 4), s1: 0.6, c0: V_HOT, c1: V_PL, a0: 1, a1: 0.2, drag: 0, spin: 0 });
    }
    fx.emit({ x: mx, y: my, z: mz, life: 0.06, s0: 5 + 12 * c, s1: 4 + 10 * c, c0: c > 0.7 ? V_HOT : V_PL, a0: 0.4 + 0.5 * c, a1: 0, spin: 0 }, false);
    if (Math.random() < dt * 4) fx.light(mx, my + 8, mz, '#8fd6ff', 1 + 2 * c, 90 + 80 * c, 0.25);
  }
  // where bolt q of salvo k is drawn at f (world): the sim's arc, its heights over the ground it comes down on
  function boltAt(k, q, f) { const p = S.plasmaPos(k, q, f); return [X(p.x), p.h + f * surf(q.x, q.y), Z(p.y)]; }
  function vesperSalvo(k, o, ring) {
    if (ring) strikeMarks.push([k.tx, k.ty, k.r || 195, '#b694ff', 0.42 + 0.22 * Math.sin(clock * 5)]);
    if (!S.plasmaPos) return;
    const glide = sinceStep(), sp = (k.w && k.w.splash) || 70, live = o.fxDt > 0;
    for (const q of k.bolts || []) {
      if (!q.alive) continue;
      const id = k.id + ':' + q.n;
      let v = vBolts.get(id); if (!v) vBolts.set(id, v = { last: null, from: vFrom.get(id) || null });
      v.frame = frameN;
      const f = clamp((q.t + glide) / q.flight, 0, 1), a = boltAt(k, q, f), b = boltAt(k, q, Math.min(1, f + 0.01));
      if (v.from && f < 0.2) { // leaves from the mouth as drawn, bending into the sim's arc
        const p0 = boltAt(k, q, 0), w = (1 - f / 0.2) ** 2, w2 = (1 - Math.min(1, (f + 0.01) / 0.2)) ** 2;
        for (let i = 0; i < 3; i++) { a[i] += (v.from[i] - p0[i]) * w; b[i] += (v.from[i] - p0[i]) * w2; }
      }
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1;
      projPool('vesper').put(a[0], a[1], a[2], Math.atan2(dx, dz), 1.5, 0, 0, 0, 1, 1, 1, 0, 0, Math.acos(clamp(dy / L, -1, 1)) / HALF, 0, 1e5);
      // the spot it is coming down on: a ring that shows once it turns over its apex and tightens as it falls, and a pool of
      // its light on the ground growing under it
      const fall = clamp((f - 0.45) / 0.55, 0, 1);
      if (fall > 0) strikeMarks.push([q.x, q.y, sp * (1.6 - 0.6 * fall), '#8fd6ff', fall * (0.4 + 0.3 * Math.sin(clock * (8 + 14 * fall))), ringTex]);
      if (!live) { v.last = a; continue; } // (paused: the glows hold as they are)
      if (fall > 0.5 && Math.random() < o.fxDt * 18) fx.groundGlow(X(q.x), surf(q.x, q.y), Z(q.y), sp * 0.7 * fall, '#8fd6ff', 0.14, 0.3 * fall);
      // its light: a wide blue halo and a white-hot heart (never thinned out: the bolt must show on every level)
      fx.emit({ x: a[0], y: a[1], z: a[2], life: 0.07, s0: 34, s1: 26, c0: V_PL, a0: 0.5, a1: 0, spin: 0 }, false);
      fx.emit({ x: a[0], y: a[1], z: a[2], life: 0.05, s0: 13, s1: 10, c0: V_HOT, a0: 0.9, a1: 0, spin: 0 }, false);
      // the wake: plasma shed along its path since the last frame, a bright tail and a faint trace of the arc that lingers
      // (streaks laid end to end along the path, one a frame: an unbroken line however far it went since the last one)
      const l0 = v.last || a, d = Math.hypot(a[0] - l0[0], a[1] - l0[1], a[2] - l0[2]), n = Math.min(4, Math.ceil(d / 16));
      for (let i = 0; i < n; i++) {
        const s = (i + Math.random()) / n;
        fx.emit({ x: l0[0] + (a[0] - l0[0]) * s, y: l0[1] + (a[1] - l0[1]) * s, z: l0[2] + (a[2] - l0[2]) * s, vx: rnd(-6, 6), vy: rnd(-6, 6), vz: rnd(-6, 6), drag: 1.5, life: rnd(0.4, 0.8), s0: rnd(10, 16), s1: 1.5, c0: V_PL, c1: V_PL2, a0: 0.6, a1: 0 });
      }
      if (d > 0.5) {
        const e = camera.matrixWorldInverse.elements, ux = (a[0] - l0[0]) / d, uy = (a[1] - l0[1]) / d, uz = (a[2] - l0[2]) / d;
        const seen = Math.hypot(e[0] * ux + e[4] * uy + e[8] * uz, e[1] * ux + e[5] * uy + e[9] * uz) * d; // its length as the camera sees it
        const mx = (a[0] + l0[0]) / 2, my = (a[1] + l0[1]) / 2, mz = (a[2] + l0[2]) / 2;
        fx.emit({ x: mx, y: my, z: mz, vx: ux * 1e-3, vy: uy * 1e-3, vz: uz * 1e-3, drag: 0, life: 0.45, s0: 6, s1: 6, c0: V_HOT, c1: V_PL, a0: 0.85, a1: 0, spin: 0, str: 1.01 + seen * 1.3 / 6 }, false);
        fx.emit({ x: mx, y: my, z: mz, vx: ux * 1e-3, vy: uy * 1e-3, vz: uz * 1e-3, drag: 0, life: rnd(1.6, 2.2), s0: 6, s1: 14, c0: V_PL, c1: V_PL2, a0: 0.32, a1: 0, spin: 0, str: 1.01 + seen * 1.4 / 6 }, false);
      }
      v.last = a;
    }
  }
  // a shot of the salvo: the bolt will leave from the mouth as drawn; a blinding flare there, a spray of plasma along the
  // way it goes, gun smoke and steam, the ground shakes round it
  function vesperShot(e, vis) {
    const r = objs.get(e.src), m = r && r.vm; if (!m) return;
    vFrom.set(e.id + ':' + e.n, m.slice()); if (vFrom.size > 24) vFrom.delete(vFrom.keys().next().value);
    if (!vis) return;
    const k = (game.strikes || []).find(s => s.id === e.id), q = k && k.bolts && k.bolts[e.n];
    let ux = 0.6, uy = 0.8, uz = 0;
    if (q && S.plasmaPos) { const a = boltAt(k, q, 0), b = boltAt(k, q, 0.03), L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1; ux = (b[0] - a[0]) / L; uy = (b[1] - a[1]) / L; uz = (b[2] - a[2]) / L; }
    fx.emit({ x: m[0] + ux * 3, y: m[1] + uy * 3, z: m[2] + uz * 3, life: 0.18, s0: 30, s1: 56, c0: V_HOT, a0: 1, a1: 0, spin: 0 }, false);
    fx.emit({ x: m[0], y: m[1], z: m[2], life: 0.35, s0: 60, s1: 90, c0: V_PL, a0: 0.45, a1: 0, spin: 0 }, false);
    for (let i = 0; i < 26; i++) { const sp = rnd(60, 260), j = 0.35; fx.emit({ x: m[0], y: m[1], z: m[2], vx: (ux + rnd(-j, j)) * sp, vy: (uy + rnd(-j, j)) * sp, vz: (uz + rnd(-j, j)) * sp, drag: 2.6, life: rnd(0.3, 0.7), s0: rnd(6, 14), s1: 1, c0: V_PL, c1: V_PL2, a0: 1, a1: 0 }); }
    for (let i = 0; i < 6; i++) { const sp = rnd(10, 40); fx.exhaust(m[0] + ux * 4, m[1] + uy * 4, m[2] + uz * 4, ux * sp + rnd(-6, 6), uy * sp + rnd(0, 8), uz * sp + rnd(-6, 6), rnd(1.4, 2.6), 6, 20, 0.32, V_SMOKE); }
    if (r.o) for (let i = 0; i < 4; i++) fx.steam(X(r.o.x) + rnd(-14, 14), m[1] * 0.45, Z(r.o.y) + rnd(-14, 14), 1.1, 0.4); // the power cells vent
    fx.light(m[0], m[1] + 10, m[2], '#9fdcff', 5, 300, 0.4); fx.addShake(0.5, m[0], m[1], m[2]);
  }
  // a bolt comes down: a blue-white burst (not a fire: no soot, no napalm), a pillar of light where it struck, a ring of light
  // racing out over the ground, molten droplets; on water, a column of spray and steam
  function vesperBurst(e, x, y, z, k, wet) {
    const r = e.r || 70;
    if (wet) { splash.blast(x, z, k * 1.2, { hot: true }); for (let i = 0; i < 6; i++) fx.steam(x + rnd(-r, r) * 0.4, y, z + rnd(-r, r) * 0.4, 2.2, 0.5); }
    else fx.blast(x, y, z, k, { style: 'plasma', flash: '#5fbcff', light: true });
    fx.nova(x, y, z, r); // (the flash: the pillar of light, lightning, the ring)
    shapes.lume.add({ x, y: y + 22, z, s: r * 3.4, p: 0.01, q: 0.15, life: 1, hot: [0.5, 0.75, 1], glow: 5, cool: [0.25, 0.3, 1] });
    const gy = y + 0.4;
    for (let i = 0; i < 30; i++) { const a = rnd(0, TAU), s = rnd(40, 150); fx.emit({ x: x + Math.cos(a) * r * 0.3, y: y + 10, z: z + Math.sin(a) * r * 0.3, vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: rnd(90, 230), grav: 300, gy, drag: 0.2, life: rnd(0.8, 1.5), s0: rnd(2, 3.6), s1: 1, c0: [0.55, 0.9, 1], c1: V_PL, a0: 1, a1: 0.3, str: 1.6 }); }
    fx.light(x, y + 50, z, '#9fdcff', 8, 560, 1.1);
  }
  // an Aegis veil holds a bolt: it bursts against the dome, plasma running out over the veil (n: the dome's normal there)
  function vesperSplash(e, x, y, z) {
    const vh = S.VEIL_H || 0.75;
    let nx = e.gx != null ? e.x - e.gx : 0, ny = y / (vh * vh), nz = e.gy != null ? e.y - e.gy : 0; const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    let tx = nz, ty = 0, tz = -nx; const tl = Math.hypot(tx, tz); if (tl < 1e-4) { tx = 1; tz = 0; } else { tx /= tl; tz /= tl; } // (up x n)
    const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx; // (n x t)
    const along = (s, out) => { const a = rnd(0, TAU), c = Math.cos(a) * s, d = Math.sin(a) * s; return { vx: tx * c + bx * d + nx * out, vy: ty * c + by * d + ny * out, vz: tz * c + bz * d + nz * out }; };
    fx.emit({ x, y, z, life: 0.24, s0: 60, s1: 110, c0: V_HOT, a0: 1, a1: 0, spin: 0 }, false);
    for (let i = 0; i < 40; i++) fx.emit(Object.assign({ x, y, z, drag: 2.2, life: rnd(0.5, 1.1), s0: rnd(10, 20), s1: 3, c0: V_PL, c1: V_PL2, a0: 1, a1: 0 }, along(rnd(40, 180), rnd(6, 40))));
    for (let i = 0; i < 16; i++) fx.emit(Object.assign({ x, y, z, grav: 160, gy: 0.5, drag: 0.5, life: rnd(0.9, 1.6), s0: rnd(2, 3.5), s1: 0.8, c0: [1, 1, 1], c1: V_PL, a0: 1, a1: 0.2, str: 1.6 }, along(rnd(20, 90), rnd(10, 50))));
    fx.light(x, y, z, '#9fdcff', 6, 480, 0.9); fx.addShake(0.8, x, y, z);
  }
  // what strikes a shield lights the ground, the men and the hulls under it for an instant, in the shield's colour
  const shieldLight = (x, y, z, broke, s, k) => shapes.lume.add({ x, y, z, s, p: 0.01, q: 0, life: 0.3, hot: broke ? [1, 0.5, 0.25] : [0.5, 0.75, 1], glow: k, cool: broke ? [0.8, 0.25, 0.1] : [0.25, 0.5, 1] });
  function lance(x, z, y0 = 0) {
    shapes.lume.add({ x, y: y0 + 2, z, s: 260, p: 400, q: 0.5, life: 0.75, hot: [0.5, 0.75, 1], glow: 5, cool: [0.2, 0.42, 1] }); // (all round stands in its light)
    const mt = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }); mt.fog = false;
    const face = abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld)))); mt.colorNode = vec4(mix(vec3(0.2, 0.55, 1), vec3(0.95, 0.99, 1), smoothstep(0.45, 0.8, face)), smoothstep(0, 0.75, face)); // a white core in a blue sheath, soft at its sides
    const m = new THREE.Mesh(beamGeo, mt);
    m.position.set(x, (900 + y0) / 2, z); m.scale.set(13, 900 - y0, 13); OV.add(m); beams.push({ m, age: 0, life: 0.7 });
  }
  function drawDomes(g, o, dt) {
    veils.begin();
    for (const b of g.buildings) {
      const d = b.alive && b.cons == null && b.def; if (!d || !(d.shield || d.ward) || !(b.shMax > 0) || !o.seeable(b)) continue; // (no dome over a generator still being built)
      veils.put(b.id, X(b.x), Z(b.y), d.shield ? d.shield.radius : d.ward.r, clamp(b.sh / b.shMax, 0, 1), 0, 0, b.side !== ME);
    }
    for (const u of warded) { // the Cathedral colossus' own veil walks with him (GEP 2026-12-25)
      const d = u.def.shield; if (!d || !(u.shMax > 0)) continue;
      const [ux, uy] = drawnAt(u); veils.put(u.id, X(ux), Z(uy), d.radius, clamp(u.sh / u.shMax, 0, 1), d.mid, world.hU(ux, uy), u.side !== ME);
    }
    for (const u of warded) { // a healer's barrier (gold) or a mage's ward (blue) round a unit
      if (!(u.wardT > g.t) || !(u.ward > 0)) continue;
      const r = objs.get(u.id); if (!r) continue;
      const [ux, uy] = drawnAt(u), R = Math.max(7.5, (u.r || 5) * 1.25), y = u.fly ? r.alt || 0 : u.sea ? world.water + 2 : world.hU(ux, uy) + R * 0.55;
      if (u.ward < r.wd - 0.5) r.wt = clock; r.wd = u.ward; // (something has just struck it: it flares up)
      veils.bubble(X(ux), y, Z(uy), R, clamp(u.ward / (u.wardMax || u.ward), 0, 1) * Math.min(1, (u.wardT - g.t) * 3), u.wardK === 1, r.wt ? clamp(1 - (clock - r.wt) * 3, 0, 1) : 0);
    }
    veils.end(dt, camera); veils.bends(st.finish.glass = veils.shown > 0); // (the picture that the rim bends is drawn while a dome is in sight)
  }
  // a dome breaks: every tile flares red and drops out, splinters of light rain down where it stood
  function veilBreak(id, at) {
    veils.flare(id, 1, true); if (!veils.get(id)) return;
    for (let i = 0; i < 46; i++) { const p = veils.spot(id); fx.emit({ x: p[0], y: p[1], z: p[2], vx: rnd(-14, 14), vy: rnd(-4, 22), vz: rnd(-14, 14), grav: 70, gy: 0.5, drag: 0.4, life: rnd(0.7, 1.5), s0: rnd(1.8, 3.4), s1: 0.6, c0: [1, 0.62, 0.35], c1: [1, 0.2, 0.08], a0: 1, a1: 0.1, str: 2.2 }); }
    if (at) for (let i = 0; i < 9; i++) { const p = veils.spot(id, at[0] + rnd(-26, 26), at[2] + rnd(-26, 26)); if (p) shapes.shard.add({ x: p[0], y: p[1], z: p[2], s: rnd(1.2, 2.4), p: -0.4, q: 30, r: world.hS(p[0] + S.W / 2, p[2] + S.MID), life: 1.3, hot: [0.95, 0.42, 0.24], glow: 1.9, cool: [0.3, 0.42, 0.62] }); }
    if (at) { fx.light(at[0], at[1] + 10, at[2], '#ff9a6a', 3, 260, 0.5); fx.addShake(0.4, at[0], at[1], at[2]); }
  }

  // ---------------------------------------------------------------- how far a defense fires (ui.js reachRings)
  // A line on the ground round it, laid over hills and hollows, about as wide on screen at any zoom, with a faint band inside it.
  // Gold: ground targets; blue: aircraft; both by turns: a weapon that fires at both; a sea defense: green for ships, violet for
  // submarines. The inner circle of artillery (too close
  // to fire) is a thin broken line.
  const REACH_N = 240, REACH_C = { ground: new THREE.Color('#ffc94f'), air: new THREE.Color('#5fb4ff'), sea: new THREE.Color('#3fe0b8'), sub: new THREE.Color('#b99bff') }, reaches = []; let reachN = 0;
  function reachMesh() {
    const n = REACH_N + 1, geo = new THREE.BufferGeometry(), idx = [];
    for (const k of [['position', 3], ['rc', 4]]) geo.setAttribute(k[0], new THREE.BufferAttribute(new Float32Array(n * 6 * k[1]), k[1]).setUsage(THREE.StreamDrawUsage));
    for (let i = 0; i < REACH_N; i++) for (const b of [0, 2, 4]) { const p = i * 6 + b; idx.push(p, p + 1, p + 6, p + 6, p + 1, p + 7); } // three bands: the glow, the line, the inner circle
    geo.setIndex(idx); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const mt = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false }); mt.fog = false; mt.forceSinglePass = true; mt.colorNode = attribute('rc', 'vec4');
    const m = new THREE.Mesh(geo, mt); m.renderOrder = 7; m.frustumCulled = false; OV.add(m); return m;
  }
  function reachRing(q) {
    const m = reaches[reachN] || (reaches[reachN] = reachMesh()); reachN++; m.visible = true;
    const wd = clamp(cam.dist * 0.004, 1.4, 9), key = [q.x, q.y, q.r, q.to, q.min, q.ok, wd.toFixed(1)].join();
    if (m.userData.key === key && m.userData.map === world.map) return; m.userData.key = key; m.userData.map = world.map;
    const P = m.geometry.attributes.position, C = m.geometry.attributes.rc, k = q.ok ? 1 : 0.45;
    const rr = [Math.max(0, q.r - wd * 9), q.r - wd, q.r - wd, q.r, q.min ? q.min - wd * 0.7 : 0, q.min || 0], al = [0, 0.16, 0.95, 0.95, 0.75, 0.75];
    for (let i = 0; i <= REACH_N; i++) {
      const a = i / REACH_N * TAU, cs = Math.cos(a), sn = Math.sin(a), c = REACH_C[q.to === 'both' ? (Math.floor(i / 10) % 2 ? 'air' : 'ground') : q.to];
      for (let j = 0; j < 6; j++) {
        const x = q.x + cs * rr[j], y = q.y + sn * rr[j], n = i * 6 + j, inside = x >= 0 && x <= S.W && y >= 0 && y <= S.H;
        P.setXYZ(n, X(x), 1.2 + (inside ? Math.max(0, world.water, world.hU(x, y)) : 0), Z(y));
        C.setXYZW(n, c.r, c.g, c.b, al[j] * k * (inside ? 1 : 0.3) * (j > 3 && (!q.min || i % 6 > 2) ? 0 : 1));
      }
    }
    P.needsUpdate = C.needsUpdate = true;
  }

  // ---------------------------------------------------------------- tiles, selection, aims, cover rings
  let covers = [];
  function drawOverlays(g, o) {
    flatN = 0;
    // my building land (GEP 2026-12-21: no build tiles): the build line on the ground (dashes, none over water), faint while
    // nothing is being built and clear while placing; the footprints of what is being placed (gold
    // where it fits, red where it does not) and a defense's reach round it. In front of the build line lies the wall ground
    // (sim FRONT): its own edge (L.fx) is the bright one while a wall is being placed, the build line for anything else
    if (idle.m && !(g.mode === 'match' && o.land)) idle.m.visible = false;
    if (g.mode === 'match' && o.land) {
      const L = o.land, busy = !!o.place, wall = busy && o.place.key && (S.BUILDINGS[o.place.key] || {}).cat === 'wall', n = Math.max(1, Math.round((L.y1 - L.y0) / 20));
      if (!busy) idleLine(L); else if (idle.m) idle.m.visible = false;
      if (busy) for (const lx of L.fx != null && L.fx !== L.x ? [L.x, L.fx] : [L.x]) for (let i = 0; i < n; i++) {
        const y = L.y0 + (i + 0.5) * (L.y1 - L.y0) / n, h = world.hS(lx, y), on = busy && wall === (lx === L.fx);
        if (h < -1) continue;
        flat(X(lx), 0.8 + Math.max(0, h), Z(y), 1, dashTex, on ? '#ffd35c' : '#f3ead6', on ? 0.9 : 0.35, { sx: 1.6, sz: 6.5 });
      }
      if (o.place) {
        // the lock grid while a building is being placed: every free cell of my land (for a sea building, its quay spots; the wall ground's cells carry battlements, gold while a wall is placed, pale and shut for the rest)
        const gr = o.place.grid, cw = (S.CELL_W || 44) / 2, chh = (S.CELL_H || 40) / 2;
        if (gr) for (const p of gr) {
          const sea = p.w != null, hw = sea ? p.w : cw, hd = sea ? p.d : chh, cy = sea ? p.cy : p.y;
          flat(X(p.x), 0.9 + Math.max(0, world.hS(p.x, cy)), Z(cy), 1, p.wall ? wallTex : cellTex, p.wall && wall ? '#ffd35c' : '#f3ead6', p.wall ? (wall ? 0.7 : 0.26) : 0.4, { sx: hw - 1, sz: hd - 1, depthTest: false });
        }
        for (const f of o.place.feet || []) {
          const cx = (f.x0 + f.x1) / 2, cy = (f.y0 + f.y1) / 2;
          flat(X(cx), 1 + Math.max(0, world.hS(cx, cy)), Z(cy), 1, tileTex, f.ok ? '#ffd35c' : '#ff5a4a', 0.95, { sx: (f.x1 - f.x0) / 2, sz: (f.y1 - f.y0) / 2, depthTest: false });
        }
      }
    }
    // the selection, its group and the selected weapon's reach
    const s = o.sel;
    for (const b of (o.group || [])) if (b && b.alive && b !== s) flat(X(b.x), 1.2, Z(b.y), 22, ringTex, '#ffd35c', 0.7);
    if (s && s.alive) {
      const [sx, sy] = drawnAt(s), r = s.hq ? 40 : s.kind === 'building' ? 22 : s.r + 6, gy = s.fly ? (objs.get(s.id) || {}).alt || 0 : s.sea ? world.water : world.hU(sx, sy);
      flat(X(sx), 1.1 + gy, Z(sy), r, ringTex, '#ffd35c', 0.95, { depthTest: false });
      if (s.kind !== 'building' && s.weapons && s.weapons.length) flat(X(sx), 1 + (s.fly ? 0 : gy), Z(sy), S.rangeOf(s, s.weapons[0]), ringTex, '#ffe9a8', 0.35, { depthTest: false, add: true });
    }
    reachN = 0; for (const q of o.reach || []) reachRing(q);
    for (let i = reachN; i < reaches.length; i++) reaches[i].visible = false;
    // strike marks: aimed, aiming, falling
    const list = (o.aims || []).slice(); if (o.aiming && o.aiming.x != null) list.push(Object.assign({ reticle: true }, o.aiming));
    for (const a of list) { const pulse = a.reticle ? 0.75 + 0.25 * Math.sin(clock * 5) : 1, fl = a.flash || 0; flat(X(a.x), 1.6 + world.hU(a.x, a.y), Z(a.y), a.r * (1 + 0.25 * fl), aimTex, a.col || '#ffffff', (a.reticle ? 0.95 : a.hot ? 0.8 : 0.45) * pulse, { depthTest: false, add: true, rot: a.reticle ? clock * 0.6 : 0 }); }
    for (const [x, y, r, c, op, tex] of strikeMarks) flat(X(x), 1.6 + world.hU(x, y), Z(y), r, tex || aimTex, c, op, { depthTest: false, add: true, rot: clock * 0.4 });
    strikeMarks.length = 0;
    // the rings missile defense and the Aegis veil guard
    for (const c of covers) flat(X(c.x), 0.9 + Math.max(0, world.hU(c.x, c.y)), Z(c.y), c.r, coverTexOf(c.kind), COVER_TINT[c.kind] || COVER_TINT.abm, c.ghost ? 0.75 + 0.25 * Math.sin(clock * 5) : c.hot ? 1 : 0.6, { depthTest: false, add: true, rot: c.kind === 'abm' ? -clock * 1.2 : c.kind === 'ram' ? clock * 0.25 : 0 });
    for (let i = flatN; i < flats.length; i++) flats[i].visible = false;
  }

  // ---------------------------------------------------------------- events -> effects
  // where fire strikes a unit bigger than its model (the Cathedral colossus): his body, not his feet. How high over the ground, more
  // than on the others (0 on them)
  const chest = u => (u && u.def && u.def.size > 1 ? 40 : 0);
  // how high the target of a shot stands (an aircraft where it flies): the unit nearest to where the shot goes
  function targetY(e) {
    const p = objs.get(e.id).o, t = p && (p.aim || (p.ws && p.ws[0] && p.ws[0].target)); if (!t || !t.alive || Math.abs(t.x - e.tx) + Math.abs(t.y - e.ty) > (chest(t) ? 100 : 30)) return 0;
    if (t.fly) return (objs.get(t.id) || {}).alt || airOf(t);
    return t.kind === 'building' ? world.hU(t.x, t.y) + 9 : t.sea ? world.water + 4 : world.hU(t.x, t.y) + (t.cls === 'arm' ? 7 : t.cls === 'cav' ? 10 : 6) + chest(t);
  }
  // what a hit feels like, and the bones of blows, shots and spells (impact.js)
  const impact = createImpact({ S, fx, shapes, marks, world, sfx, lowFog, RAMP, X, Z, ALT, TEAM, objs, unitScale, larger, chest, sideAge, beatLeft, shots, lookOf, lookBy, time: () => (game ? game.t : 0), dist: () => cam.dist,
    windUp: (r, cast, wi, left) => windUp(r, cast, cast && r.skin ? ownBlow(r.skin, wi) : null, wi, left),
    mouth: (r, wi, x, z) => { const m = unitMouth(r, wi, x, z); if (r.shots && r.shots[wi]) r.shots[wi]--; return m && m.at; }, // (only asked: the shot itself takes the turn)
    blade, camera, arrow: (key, x, y, z, yaw, s, fall) => projPool(key).put(x, y, z, yaw, s * (1 + 0.8 * off), 0, 0, 0, 1, 1, 1, 0, 0, fall, 0, 1e5) });
  // how long a bullet's tracer flies: it is there when the sim says it lands (L: how far)
  function tracerTime(e, L) { for (let i = game.projs.length - 1; i >= 0; i--) { const p = game.projs[i]; if (p.src && p.src.id === e.id && p.w.proj === 'bullet') return Math.max(0.05, p.life); } return Math.max(0.05, L / 900); }
  function onEvent(e, see) {
    if (!e || !game) return;
    world.onEvent(e, see);
    const vis = !see || e.x == null || see(e);
    if (sfx) { const o = (e.id != null && (objs.get(e.id) || {}).o) || null; sfx.event(e, vis, o, e.pl != null ? raceBy(e) : o ? ownerRace(o, o.def) : ''); }
    if (impact.on && (e.k === 'zap' || e.k === 'fork')) impact.cast(e, throwsFire(e.id));
    switch (e.k) {
      case 'fire': {
        const r = objs.get(e.id), bld = r && r.kind === 'bld', from = bld ? bldShot(r, e) : r ? unitShot(r, e) : null; // where the shot leaves from: the muzzle of the weapon that fires, laid on its target
        if (bld) r.muz = from;
        if (from && e.proj !== 'bullet' && e.proj !== 'beam') leaves(e, r.o.weapons[e.wi || 0], from);
        if (!vis) break;
        const sh = r && r.o, fly = sh && sh.fly, y0 = from ? from[1] : fly ? r.alt : sh && sh.sea ? world.water + 4 : world.hU(e.x, e.y) + (sh && sh.kind === 'building' ? 14 : 7);
        const dx = from ? X(e.tx) - from[0] : e.tx - e.x, dy = from ? Z(e.ty) - from[2] : e.ty - e.y, L = Math.hypot(dx, dy) || 1, ux = dx / L, uz = dy / L;
        const len = sh && (sh.cls === 'arm' || sh.cls === 'veh') && !fly ? (sh.r || 8) + 3 : 8, mx = from ? from[0] : X(e.x) + ux * len, mz = from ? from[2] : Z(e.y) + uz * len, age = sh ? sh.age || (sh.def && sh.def.age) || 1 : 1;
        const look = lookOf(sh);
        if (r && !bld && !fly && !sh.sea && (sh.cls === 'arm' || sh.cls === 'veh') && /^(shell|rocket|plasma|ball|vesper)$/.test(e.proj)) { // a gun's own blow: the hull rocks back on its tracks, dust jumps off it and out from under it
          const at = clock - (r.rockT || -9) > 0.25; r.rockT = clock; if (at) { knock(r, sh.cls === 'arm' ? 0.62 : 0.8, -ux, -uz, 18); if (cam.dist < 760 && r.vx != null) { const g0 = world.hU(e.x, e.y), R = (sh.r || 10) * 0.95; for (let i = 0; i < 5; i++) { const a = i * 1.257 + (sh.id % 7); fx.dust(X(r.vx) + Math.cos(a) * R, g0 + 1, Z(r.vy) + Math.sin(a) * R * 0.8, 3.4, 0.34); } fx.dust(X(r.vx) + ux * (R + 9), g0 + 1, Z(r.vy) + uz * (R + 9), 4.6, 0.42); } }
        }
        const ty = e.proj === 'beam' || e.proj === 'bullet' || e.type === 'energy' ? (objs.get(e.id) && targetY(e)) || world.hU(e.tx, e.ty) + 5.5 : y0, rise = clamp((ty - y0) / L, -1.2, 1.2);
        if (lowFog) { // the breath of the muzzle, and the way of a bullet or a beam, in the low fog (what flies slower: drawProjs)
          const g0 = world.hU(e.x, e.y), h0 = y0 - g0, ray = e.proj === 'beam' || e.type === 'energy', gun = e.proj === 'shell' || e.proj === 'rocket' || e.proj === 'flak' || e.proj === 'plasma';
          if (h0 < 18 && (ray || gun || e.proj === 'bullet')) { const q = gun ? (e.big ? 22 : 15) : e.big ? 10 : 7.5; lowFog.shove(mx + ux * q * 0.45, mz + uz * q * 0.45, q, gun ? 1.05 : 0.65); }
          if (ray || e.proj === 'bullet') lowFog.furrow(mx, mz, X(e.tx), Z(e.ty), ray ? (e.big ? 8.5 : 6) : e.big ? 6 : 5, ray ? 1.05 : e.big ? 0.65 : 0.5, h0, ty - world.hU(e.tx, e.ty));
        }
        if (SHOOTS[e.proj] && !(bld && from && r.tf.pool.spin)) { // its line of light, its light on the ground, black powder's smoke (blows.js)
          const cold = e.type === 'aa' && e.proj === 'beam';
          blows.shot(mx, y0, mz, X(e.tx), (r && targetY(e)) || world.hU(e.tx, e.ty) + 5.5, Z(e.ty), sh && sh.sea ? world.water : world.hU(e.x, e.y), { proj: e.proj, big: e.big, age, lob: from && (r.o.weapons[e.wi || 0] || {}).minRange,
            ramp: look ? look.ramp : cold ? RAMP.plasma : RAMP.fire, c: look ? look.c : cold ? '#7fd8ff' : '#ffb45a', smoke: !look || look.gun || ownerRace(sh, sh.def) === 'orc' });
        }
        if (impact.on && (e.proj === 'beam' || (e.type === 'energy' && !look))) { // (left: how soon the sim deals its damage)
          const w = r && r.o.weapons[e.wi || 0], shot = w && game.projs.find(p => p.src && p.src.id === e.id && p.w.name === w.name && p.life > p.max - 0.1), st = r && r.o.ws && r.o.ws[e.wi || 0];
          impact.beam(mx, y0, mz, X(e.tx), ty, Z(e.ty), w, e.type === 'aa', shot ? shot.life : 0, st && st.target ? st.target.r || 5 : 5, look); if (vis !== false && e.big && e.type !== 'aa') beamEnd(mx, y0, mz, X(e.tx), ty, Z(e.ty), look);
        }
        if (e.proj === 'shell' && e.type !== 'energy' && from && vis && !(look && look.bloom) && !(bld && r.tf.pool.spin)) { const w = r.o.weapons && r.o.weapons[e.wi || 0]; fx.report(mx, y0, mz, ux, w && w.minRange ? 1.1 : 0.06, uz, clamp(Math.cbrt((w && w.dmg || 120) / 120), 0.7, 2.2), sh && sh.sea ? null : world.hU(e.x, e.y), age <= 2 ? RAMP.powder : RAMP.blast); } // (a big gun: fire, rolling smoke, a ring of dust)
        if (look) { // a race with shots of its own (shots.js)
          const mz0 = e.big || e.proj === 'shell' ? 2 : 1;
          if (impact.on && !look.bloom && !(bld && from && r.tf.pool.spin) && (e.proj === 'bullet' || e.proj === 'shell' || e.proj === 'flak')) impact.muzzle(mx, y0, mz, ux, e.proj === 'bullet' ? rise : e.proj === 'flak' ? 0.8 : from && r.o.weapons[e.wi || 0].minRange ? 1.1 : 0.06, uz, e, r && r.o.weapons[e.wi || 0], age, sh && sh.sea ? world.water : world.hU(e.x, e.y), look); // (powder and fire; the elves' guns shine)
          if (e.proj === 'beam') { shots.beam(look, [mx, y0, mz], [X(e.tx), ty, Z(e.ty)], e.big ? 3 : 1.8, e.big, !impact.on); shots.muzzle(look, mx, y0, mz, ux, uz, e.big ? 1.5 : 0.8, rise, e.proj); }
          else if (e.proj === 'arrow' || e.proj === 'bolt') { if (from) shots.release(look, mx, y0, mz); }
          else if (bld && from && r.tf.pool.spin) fx.dust(X(e.x), world.hU(e.x, e.y) + 1, Z(e.y), 1.3, 0.4); // (a trebuchet: no powder in it)
          else if (e.proj !== 'bomb' && e.proj !== 'torpedo') shots.muzzle(look, mx, y0, mz, ux, uz, mz0, e.proj === 'bullet' ? rise : e.proj === 'flak' ? 0.8 : from && r.o.weapons[e.wi || 0].minRange ? 1.1 : 0.06, e.proj);
          if (e.proj === 'bullet') { const T = tracerTime(e, L), k = 1 / T; if (impact.on) impact.tracer(mx, y0, mz, X(e.tx), ty, Z(e.ty), T, e.big, age, look); else shots.dart(look, mx, y0, mz, (X(e.tx) - mx) * k, (ty - y0) * k, (Z(e.ty) - mz) * k, T, e.big ? 11 : 7.5); }
        } else if (e.proj === 'beam' || e.type === 'energy') {
          const c = e.type === 'aa' ? '#7fd8ff' : '#ff5a3a', rp = e.type === 'aa' ? RAMP.plasma : RAMP.fire;
          if (!impact.on) beam(mx, y0, mz, X(e.tx), ty, Z(e.ty), c, e.big ? 3 : 1.8);
          fx.muzzle(mx, y0, mz, ux, uz, e.big ? 1.4 : 0.8, false, rise, rp, false);
          if (!impact.on) { fx.strike(X(e.tx), ty, Z(e.ty), 'ping', e.big ? 9 : 5, rp); fx.flash(X(e.tx), ty, Z(e.ty), c, e.big ? 9 : 6, 0.12); }
        } else if (e.proj === 'bullet' || e.proj === 'shell' || e.proj === 'rocket' || e.proj === 'flak') {
          if (bld && from && r.tf.pool.spin) fx.dust(X(e.x), world.hU(e.x, e.y) + 1, Z(e.y), 1.3, 0.4); // (a trebuchet: no powder in it)
          else { const up = e.proj === 'bullet' ? rise : e.proj === 'flak' ? 0.8 : from && r.o.weapons[e.wi || 0].minRange ? 1.1 : 0.06; if (!impact.on) fx.muzzle(mx, y0, mz, ux, uz, e.big || e.proj === 'shell' ? 2.2 : 1, age <= 2, up); else impact.muzzle(mx, y0, mz, ux, up, uz, e, r && r.o.weapons[e.wi || 0], age, sh && sh.sea ? world.water : world.hU(e.x, e.y)); }
          if (e.proj === 'bullet') { // its tracer, there when the sim says it lands
            const T = tracerTime(e, L), k = 1 / T; if (impact.on) impact.tracer(mx, y0, mz, X(e.tx), ty, Z(e.ty), T, e.big, age); else fx.dart(mx, y0, mz, (X(e.tx) - mx) * k, (ty - y0) * k, (Z(e.ty) - mz) * k, T, e.big ? 11 : 7.5, age <= 2 ? RAMP.powder : RAMP.fire);
          }
        }
        break;
      }
      case 'ram': counter.ram(e, objs.get(e.id), vis); break; // counter-artillery fires at a shell (GEP 2026-12-24) ...
      case 'shellkill': if (vis) counter.kill(e); break; // ... and hits it
      case 'swing': { const r = objs.get(e.id); if (r) { r.act = 1; startAttack(r); if (vis && r.vx != null && !r.o.fly) blows.melee(X(r.vx), world.hU(r.vx, r.vy), Z(r.vy), 0); } impact.swing(e, r, vis); break; }
      case 'torpkill': if (vis && e.x != null) { fx.splash(X(e.x), world.water, Z(e.y), 1.3); fx.foam(X(e.x), world.water + 0.1, Z(e.y), 5, 0.7); fx.flash(X(e.x), world.water + 1, Z(e.y), '#ffe2a0', 4, 0.1); if (lowFog) lowFog.blast(X(e.x), Z(e.y), 14); } break; // a support ship stopped a torpedo
      case 'launch': if (vis && e.x != null) fx.smoke(X(e.x), world.water + 5, Z(e.y), 0.5, 0.35, 1); break; // an aircraft off a carrier's deck
      case 'hit': {
        if (e.id != null) { const q = objs.get(e.id); if (q && q.kind === 'bld') bldHit(q, e); }
        const felt = impact.on; if (felt) impact.hit(e, vis, hitKnock); else hitKnock(e); // all of it, when the blow lands (impact.js); without it: the shove (hits: knock) and what follows here
        if (!vis || e.x == null) break;
        if (e.block === 'shoal') { fx.splash(X(e.x), world.water, Z(e.y), 1); fx.foam(X(e.x), world.water + 0.1, Z(e.y), 6, 0.8); if (lowFog) lowFog.blast(X(e.x), Z(e.y), 14); break; } // a torpedo run aground on the shallows
        if (lowFog && !e.a) { // every blow and every shot that lands stirs the low fog there, the heavy ones more
          const big = e.type === 'torp' || e.proj === 'shell' || e.proj === 'rocket' || e.proj === 'ball' || e.proj === 'plasma' || (e.proj === 'beam' && e.dmg > 300), k = clamp(Math.sqrt((e.dmg || 60) / 300), 0.7, 1.7);
          lowFog.shove(X(e.x), Z(e.y), e.melee ? 8 : big ? 12 * k : 6.5, e.melee ? 0.8 : big ? 1 : 0.55);
        }
        if (!e.a && !e.block) { // what it does to the ground they stand on (blows.js): a blow throws up snow or dust, a shell its light
          const q = e.melee && e.sx != null ? 0.3 : 0, gx = e.x + ((e.sx || 0) - e.x) * q, gz = e.y + ((e.sy || 0) - e.y) * q;
          if (e.melee) blows.melee(X(gx), world.hU(gx, gz), Z(gz), 1, e.sx != null ? e.x - e.sx : 0, e.sy != null ? e.y - e.sy : 0);
          else if (e.dmg > 150 && (HEAVY[e.proj] || e.type === 'energy')) { const look = lookBy(e); blows.land(X(e.x), world.hU(e.x, e.y), Z(e.y), clamp(Math.sqrt(e.dmg / 400), 0.6, 1.7), look ? look.c : e.type === 'energy' ? '#8fd0ff' : '#ffa050'); }
        }
        if (felt && e.type !== 'torp') break;
        if (e.cls === 'ship' || e.cls === 'sub') { // a hit on a hull: at the waterline
          if (Math.random() < 0.6) { const y = world.water + 2; if (e.type === 'torp') fx.splash(X(e.x), world.water, Z(e.y), 1); else if (e.type === 'pen' || e.type === 'blast' || e.type === 'energy') { fx.strike(X(e.x), y + 1, Z(e.y), 'metal', 9, e.type === 'energy' ? RAMP.plasma : RAMP.fire); fx.spark(X(e.x), y + 1, Z(e.y), 3, 26); fx.smoke(X(e.x), y + 2, Z(e.y), 0.6, 0.4, 1); } else fx.spark(X(e.x), y + 1, Z(e.y), 2, 20, '#ffeec4'); }
          break;
        }
        const look = lookBy(e);
        // a melee blow landing (the swing's impact frame lines up with the hit): steel on armour strikes a few sparks, a blow
        // on cloth or hide a small puff, at chest height (a rider's higher)
        if (e.melee) {
          if (e.a || Math.random() > 0.6) break;
          const y = world.hU(e.x, e.y) + (e.cls === 'cav' ? 12 : 7.5), x = X(e.x) + rnd(-1.5, 1.5), z = Z(e.y) + rnd(-1.5, 1.5);
          if (e.deflect || e.cls === 'hinf' || e.cls === 'cav' || e.cls === 'arm' || e.cls === 'veh') { fx.strike(x, y, z, 'ping', look && e.ag > 2 ? 5.4 : 4.2, look && e.ag > 2 ? look.ramp : RAMP.steel); fx.spark(x, y, z, 2, 22, look && e.ag > 2 ? look.c : '#ffeec4'); }
          else fx.strike(x, y, z, 'flesh', 2.6);
          break;
        }
        // a shot landing: on the side it came from, at the hull's or the chest's height (an aircraft where it flies)
        const tr = e.id != null ? objs.get(e.id) : null, tu = tr && tr.o, armour = e.cls === 'arm' || e.cls === 'veh' || e.cls === 'str';
        const rr = (tu && tu.r) || (armour ? 10 : 4); let ox = 0, oz = 0;
        if (e.sx != null) { const dx = e.sx - e.x, dy = e.sy - e.y, L = Math.hypot(dx, dy) || 1; ox = dx / L * rr * 0.7; oz = dy / L * rr * 0.7; }
        const x = X(e.x) + ox, z = Z(e.y) + oz, y = e.a ? (tr && tr.alt) || world.hS(e.x, e.y) + e.a * ALT : world.hU(e.x, e.y) + (armour ? 6 : e.cls === 'cav' ? 10 : 6) + chest(tu) * rnd(0.6, 1.4);
        const heavy = e.proj === 'shell' || e.proj === 'rocket' || e.proj === 'ball' || e.proj === 'plasma' || e.proj === 'vesper' || (e.proj === 'beam' && e.dmg > 300) || (e.proj === 'bolt' && armour);
        if (look) { if (heavy || armour || e.a || Math.random() < 0.6) shots.strike(look, x, armour ? y : y - 1, z, heavy ? clamp(Math.sqrt((e.dmg || 200) / 400), 0.6, 1.8) : 0, armour, e.deflect); break; }
        if (heavy && armour) { // a penetrator on armour: a bright strike, a spray of sparks, a puff of smoke (a glance throws them off)
          const k = clamp(Math.sqrt((e.dmg || 200) / 400), 0.6, 1.8), c = e.type === 'energy' ? '#bfe6ff' : '#ffe2a8';
          fx.flash(x, y, z, c, (e.deflect ? 5 : 8) * k, 0.07); fx.strike(x, y, z, e.deflect ? 'ping' : 'metal', (e.deflect ? 9 : 12) * k, e.type === 'energy' ? RAMP.plasma : e.deflect ? RAMP.steel : RAMP.fire);
          fx.spark(x, y, z, e.deflect ? 7 : 5, (e.deflect ? 70 : 45) * k, e.type === 'energy' ? '#bfe6ff' : '#ffd890');
          if (!e.deflect) { fx.smoke(x, y + 1, z, 0.6 * k, 0.5, 1); if (k > 1.1) fx.light(x, y + 12, z, '#ffb070', 0.8 * k, 50, 0.15); }
        } else if (heavy) { const k = clamp(Math.sqrt((e.dmg || 200) / 400), 0.5, 1.4); fx.flash(x, y, z, '#ffd8a0', 5 * k, 0.07); fx.strike(x, y, z, 'metal', 8 * k, e.type === 'energy' ? RAMP.plasma : RAMP.fire); fx.dust(x, y, z, 2 * k, 0.45); fx.spark(x, y, z, 3, 30); }
        else if (armour) { if (Math.random() < 0.45) { fx.strike(x, y, z, 'ping', e.deflect ? 5 : 4); fx.spark(x, y, z, e.deflect ? 3 : 2, 34, '#ffe6b0'); } } // bullets on armour: a glint and a spark or two
        else if (e.a) { if (Math.random() < 0.5) { fx.strike(x, y, z, 'ping', 5, RAMP.fire); fx.spark(x, y, z, 2, 28); fx.smoke(x, y, z, 0.3, 0.35, 1); } }
        else if (Math.random() < 0.35) fx.strike(x, y - 2, z, 'flesh', 3); // on cloth and leather: a little dust
        break;
      }
      case 'boom': {
        let felled = false; if (e.x != null && e.type !== 'aa') { blastKnock(e); felled = bldBoom(e); } // (who stands round it is shoved; who dies in it is thrown)
        if (!vis || e.x == null) break;
        const x = X(e.x), z = Z(e.y), y = surf(e.x, e.y);
        const look = lookBy(e);
        if (look && e.type === 'aa') { shots.airburst(look, x, y + 40, z, clamp((e.r || 14) / 14, 0.7, 1.8)); break; }
        if (look && e.type === 'pierce') { shots.strike(look, x, y + 2, z, 0.6, false, false); if (impact.on) impact.canister(e, x, z); break; }
        if (e.type === 'aa') { // a flak burst: a small fireball and a puff of black smoke in the air, splinters
          fx.airburst(x, y + 40, z, clamp((e.r || 14) / 14, 0.7, 1.8)); break;
        }
        if (e.type === 'pierce') { if (impact.on) impact.canister(e, x, z); else fx.dust(x, y + 1, z, 2, 0.4); break; }
        // as big as the ground it covers (sim BLAST_K: 10% wider every Age), and a bit more or less by how hard it hits; a bomb of
        // a stick is never drawn smaller than its blast, so neighbours in the line meet. The base strikes keep their own size.
        const base = !e.proj || e.proj === 'vesper', k = Math.min(12, clamp((e.r || 14) / 14, 0.6, base ? 4 : 8) * clamp(Math.sqrt((e.dmg || 100) / 200), e.proj === 'bomb' ? 1 : 0.6, 1.6));
        const tw = world.map ? TR.typeAt(world.map, e.x, e.y) : TR.OPEN, wet = tw === TR.WATER || tw === TR.DEEP || tw === TR.SEA || tw === TR.FORD;
        if (e.proj === 'vesper') { vesperBurst(e, x, wet ? Math.max(y, world.water) : y, z, k, wet); break; } // a Vesper bolt (seen by both sides, like every strike)
        const icbm = !e.proj && e.type === 'blast' && (e.r || 0) >= 90, sea = wet && splash.blast(x, z, icbm ? Math.min(12, e.r / 14 * 1.35) : k, { hot: icbm || e.proj === 'plasma' }); // (a column of water as big as the crater would be)
        if (sea) { if (lowFog) lowFog.blast(x, z, 22 * k); if (!icbm) { if (k >= 2) fx.addShake(0.12 * k, x, y, z); break; } } // (an ICBM's fire stands over the water as well)
        if (!sea && k >= 0.6 && !(look && look.bloom)) marks.add({ x, z, s: 12.5 * Math.pow(k, 0.74), kind: MARK.soot, life: rnd(20, 30), k: 0.72, delay: 0.1 }); // (scorched earth under it; not where it was all light)
        if (look && e.proj) { shots.blast(look, x, y, z, k); if (impact.on) impact.boom(e, x, y, z, k, look); break; }
        // the look by Age and weapon: black powder before World War, blue-white for Techgothic energy, napalm for fire (a plasma
        // gun that sets cover alight still bursts blue-white)
        const age = sideAge(e.side), pl = e.proj === 'plasma', style = e.type === 'energy' || pl ? 'plasma' : age <= 2 ? 'powder' : 'he', fire = e.burn && !pl;
        // the ICBM (a base strike of its own; 'blast', no proj): the biggest explosion there is, as wide as the ring it was
        // announced with, its cloud climbing over it. (With the bombs growing every Age, it had become smaller than theirs.)
        if (icbm) {
          const flash = '#ff8a34'; // (three flashes over one another: any paler and they would burn out to white)
          if (!fx.nuke(x, sea ? world.water : y, z, e.r, !!sea)) fx.blast(x, sea ? world.water : y, z, Math.min(15, e.r / 14 * 1.7), { style: 'he', cloud: 'mushroom', flash, wet: !!sea, brief: true }); // (over water its skirt is spray)
          if (!sea) fx.ring(x, y + 2.9, z, e.r * 0.6, e.r * 3.4, 0.9, 0.3, '#c9b48a'); fx.flash(x, y + 20, z, '#c85a1c', e.r * 2.2, 0.16); fx.addShake(2, x, y, z); slowmo(x, y + 10, z, 0.28, 0.4, 1.3);
          break;
        }
        // (what it leaves: black powder a white bank of smoke, a bomb a column of earth and smoke, a heavy shell a burning crater; whoever brings a house down none of it: its own dust hangs there, and the pieces want to be seen)
        const he = !fire && style === 'he', bomb = e.proj === 'bomb';
        fx.blast(x, y, z, k, { burn: fire, style: fire ? null : style, cloud: felled ? null : he && bomb ? 'wall' : !fire && style === 'powder' ? 'bank' : null, coals: he && !bomb && k >= 2.5, earth: bomb ? 1.25 : e.proj === 'shell' ? 1.4 : 1 }); if (impact.on) impact.boom(e, x, y, z, k);
        break;
      }
      case fires.spell(game, e, vis) && e.k: break; // (the spell of a fire caster: a fireball, firecast.js)
      case 'zap': case 'fork': {
        const hand = castFrom(e.id, e.x, e.y), look = lookOf((objs.get(e.id) || {}).o), rp = look ? look.ramp : RAMP.plasma, glow = look ? look.c : '#a8d8ff';
        if (!vis) break;
        if (hand) { fx.crackle(hand[0], hand[1], hand[2], 4, 2, rp); if (look) fx.flash(hand[0], hand[1], hand[2], look.c, 7, 0.2); }
        const at = i => (i === 0 && hand) || [X(e.pts[i]), world.hU(e.pts[i], e.pts[i + 1]) + 8, Z(e.pts[i + 1])]; // (pts: x, y, x, y... from the caster's hand on)
        if (e.pts) for (let i = 2; i < e.pts.length; i += 2) { const a = at(i - 2), b = at(i); let wait = 0; if (impact.on) wait = impact.arc(a, b, i / 2 - 1, look); else { fx.bolt(a, b, 11, rp); fx.crackle(b[0], b[1], b[2], 9, 2, rp, wait); } if (look) shots.strike(look, b[0], b[1], b[2], 0.7, false, false); if (lowFog) { lowFog.furrow(a[0], a[2], b[0], b[2], 7, 1); lowFog.shove(b[0], b[2], 12, 1); } } // forked lightning, from one to the next
        else { // a thunderbolt out of the sky
          const b = [X(e.x), world.hS(e.x, e.y) + (e.a || 0) * ALT + 3, Z(e.y)];
          const top = [b[0] + rnd(-30, 30), b[1] + 230, b[2] - 20]; if (impact.on) impact.thunder(top, b, !e.a, look); else { fx.bolt(top, b, 30, rp); fx.crackle(b[0], b[1] + 4, b[2], 14, 3, rp); fx.spark(b[0], b[1] + 3, b[2], 6, 40, look ? look.c : '#bfe6ff'); } fx.flash(b[0], b[1] + 3, b[2], glow, 9, 0.1); fx.light(b[0], b[1] + 16, b[2], look ? look.c : '#9fdcff', 2, 110, 0.16); if (look) shots.strike(look, b[0], b[1], b[2], 1.2, false, false); if (lowFog && !e.a) lowFog.blast(b[0], b[2], 16);
        }
        break;
      }
      case 'heal': case 'massheal': if (vis && e.x != null && lowFog && !e.a) lowFog.shove(X(e.x), Z(e.y), e.k === 'massheal' ? Math.min(60, (e.r || 40) * 0.8) : 13, 0.6);
        if (vis && e.x != null) { const y = (e.fleet ? Math.max(world.hU(e.x, e.y), world.water) : world.hU(e.x, e.y)) + 2; fx.motes(X(e.x), y, Z(e.y), e.k === 'massheal' ? 16 : 5, '#c8ffa8', e.k === 'massheal' ? 10 : 6); if (impact.on) impact.heal(e, X(e.x), y, Z(e.y)); } break;
      case 'root': castFrom(e.id, e.x, e.y); if (vis && e.x != null) { const R = e.r || 40, look = lookOf((objs.get(e.id) || {}).o); if (look) shots.root(look, X(e.x), world.hU(e.x, e.y), Z(e.y), R); else for (let i = 0; i < 26; i++) { const a = Math.random() * TAU, q = Math.sqrt(Math.random()) * R, px = e.x + Math.cos(a) * q, py = e.y + Math.sin(a) * q; fx.tracer(X(px), world.hU(px, py) + 0.5, Z(py), 0, rnd(6, 14), 0, rnd(0.5, 0.9), i % 3 ? '#9fd060' : '#e07ab0', 1.1); } world.mark(e.x, e.y, R * 0.9, 'moss'); if (lowFog) lowFog.shove(X(e.x), Z(e.y), R * 1.1, 1); if (impact.on) impact.roots(e, R, look); } break; // an Elf Thorn-weaver's roots burst from the ground
      case 'emp': castFrom(e.id, e.x, e.y); if (vis && e.x != null) {
        const R = e.r || 90, x = X(e.x), z = Z(e.y), y = world.hU(e.x, e.y); // a wave of blue light over the ground, and arcs crackling where it passed
        const look = lookOf((objs.get(e.id) || {}).o), rp = look ? look.ramp : RAMP.plasma;
        if (lowFog) lowFog.blast(x, z, R); fx.wave(x, y, z, R * 0.3, R * 2.2, 0.55, rp); fx.ring(x, y, z, R * 0.4, R * 2.3, 0.5, 0.9, look ? look.c : '#7fc8ff', true); fx.groundGlow(x, y, z, R * 1.7, look ? look.c : '#5fb4ff', 0.6, 0.4); fx.flash(x, y + 10, z, look ? look.core : '#cfeaff', R * 0.5, 0.18); if (impact.on) impact.emp(e, x, y, z, R, look);
        for (let i = 0; i < 16; i++) { const a = rnd(0, TAU), q = Math.sqrt(Math.random()) * R, px = e.x + Math.cos(a) * q, py = e.y + Math.sin(a) * q; fx.crackle(X(px), world.hU(px, py) + 5, Z(py), rnd(9, 18), 2, rp, 0.1 + q / R * 0.35); }
      } break;
      case 'collapse': if (vis && e.x != null && world.map) { const h = world.map.houses[e.id]; if (h) for (let i = 0; i < 26; i++) { const a = Math.random() * TAU, rr = rnd(0.2, 0.75) * Math.max(h.w, h.d); fx.dust(X(h.x) + Math.cos(a) * rr, world.hS(h.x, h.y) + rnd(1, 10), Z(h.y) + Math.sin(a) * rr, 12, 0.6); } if (h && lowFog) lowFog.blast(X(h.x), Z(h.y), Math.max(h.w, h.d)); fx.addShake(0.6, X(e.x), world.hS(e.x, e.y), Z(e.y)); } break;
      case 'treefall': if (vis && e.x != null && lowFog) lowFog.shove(X(e.x), Z(e.y), 20, 0.8); if (vis && e.x != null) fx.dust(X(e.x), world.hS(e.x, e.y) + 2, Z(e.y), 6, 0.4); break;
      case 'wallbreak': case 'crush': if (vis && e.x != null) { if (lowFog) lowFog.shove(X(e.x), Z(e.y), 18, 0.9); fx.dust(X(e.x), world.hS(e.x, e.y) + 2, Z(e.y), 6, 0.5); fx.chunks(X(e.x), world.hS(e.x, e.y) + 3, Z(e.y), 4, 10, ['#a39c8d', '#8f877a', '#6b4a30']); } break;
      case 'domehit': { const p = veils.spot(e.id, X(e.x), Z(e.y)); if (p) { veils.hit(e.id, p[0], p[1], p[2], 0.4); if (vis) fx.strike(p[0], p[1], p[2], 'ping', 7, RAMP.plasma); } break; } // a shot soaked by a ward pylon's dome
      case 'domebreak': veilBreak(e.id, [X(e.x), 40, Z(e.y)]); break;
      case 'wardbreak': if (vis && e.x != null) { const y = world.hU(e.x, e.y) + 7 + (e.a || 0) * ALT; fx.strike(X(e.x), y, Z(e.y), 'ping', 13, RAMP.plasma); fx.spark(X(e.x), y, Z(e.y), 7, 34, '#bfe6ff'); } break; // the barrier round a unit gives way
      // the Aegis veil at work: a strike caught on its dome (veilhit), a bomb it soaked (shield) and an enemy shot fired from
      // outside that ended on it (veilshot, GEP 2026-12-21) light the dome up where they met it; a veil that breaks flares red
      case 'intercept': { // a missile defense battery sends an interceptor up at an ICBM. Whether it hits is settled there and then (the sim's call); what is seen of both flies on until they meet, or it goes by (exhaust.js)
        const at = exhaust.where(e.id), r = objs.get(e.from); if (!at) break;
        const from = (r && r.kind === 'bld' && bldShot(r, { wi: 0, tx: at[0] + S.W / 2, ty: at[2] + S.MID })) || [X(e.x), world.hU(e.x, e.y) + 14, Z(e.y)], dx = at[0] - from[0], dz = at[2] - from[2], L = Math.hypot(dx, at[1] - from[1], dz) || 1;
        if (vis) fx.muzzle(from[0], from[1], from[2], dx / L, dz / L, 2.6, false, 1.2); // (a battery you cannot see keeps its place to itself)
        exhaust.intercept(e.id, from, e.hit, vis, (x, y, z) => { fx.blast(x, y, z, 2.6, { air: true, flash: '#ffd9a8' }); fx.spark(x, y, z, 26, 110, '#ffe2a8'); }, (x, y, z) => fx.blast(x, y, z, 0.7, { air: true, chunks: false }));
        break;
      }
      case 'veilhit': {
        if (e.x == null) break;
        const x = X(e.x), y = e.h || 0, z = Z(e.y), c = e.broke ? '#ffb08a' : '#a8dcff', big = e.kind === 'icbm' ? 1.6 : 1;
        veils.hit(e.id, x, y, z, 3.4 * big, e.broke); if (e.broke) veilBreak(e.id, [x, y, z]);
        if (!vis) break;
        fx.flash(x, y, z, c, 24 * big, 0.2); fx.strike(x, y, z, 'metal', 26 * big, e.broke ? RAMP.fire : RAMP.plasma); fx.spark(x, y, z, 14, 90, c); fx.crackle(x, y, z, 26 * big, 3); shieldLight(x, y, z, e.broke, 150 * big, 3); // (its flash bleached the whole fortress: half as wide, and a light on what is near in its place)
        if (e.kind === 'orbital') lance(x, z, y);
        if (e.kind === 'icbm' && e.stop) { fx.blast(x, y, z, 3.2, { air: true, flash: '#ffd9a8' }); fx.addShake(0.5, x, y, z); }
        if (e.kind === 'plasma') vesperSplash(e, x, y, z);
        break;
      }
      case 'plasmafire': vesperShot(e, vis); break; // a shot of the Vesper cannon's salvo
      case 'shield': { // a bomb comes down on the dome over the spot
        const p = e.x != null && veils.spot(e.id, X(e.x), Z(e.y)); if (!p) break;
        veils.hit(e.id, p[0], p[1], p[2], 1.5, e.broke); if (e.broke) veilBreak(e.id, p);
        if (vis) { fx.blast(p[0], p[1], p[2], 0.9, { air: true, chunks: false }); fx.flash(p[0], p[1], p[2], e.broke ? '#ffb08a' : '#a8dcff', 14, 0.16); shieldLight(p[0], p[1], p[2], e.broke, 80, 2.4); fx.spark(p[0], p[1], p[2], 8, 60, '#bfe6ff'); }
        break;
      }
      case 'veilshot': {
        if (e.x == null) break;
        let x = X(e.x), z = Z(e.y), y = e.h != null ? e.h : (e.a || 0) * ALT + world.hS(e.x, e.y) + 4; const c = e.broke ? '#ffb08a' : '#a8dcff', hand = e.spell ? castFrom(e.src, e.x, e.y) : null;
        const own = (objs.get(e.id) || {}).o, up = chest(own); // (on the globe a colossus carries: up where he was aimed at, on the glass)
        if (up && e.h == null && !e.a) { const v = own.def.shield, h = up * rnd(0.6, 1.4), f = (h - v.mid) / v.radius, q = Math.sqrt(1 - f * f), [ux, uy] = drawnAt(own); x = X(ux + (e.x - own.x) * q); z = Z(uy + (e.y - own.y) * q); y += h; }
        const shell = e.big || e.proj === 'shell' || e.proj === 'rocket' || e.proj === 'bomb' || e.proj === 'plasma';
        veils.hit(e.id, x, y, z, e.big ? 1.2 : shell ? 0.7 : 0.18, e.broke); if (e.broke) veilBreak(e.id, [x, y, z]);
        if (!vis) break;
        if (e.spell && fires.spell(game, e, vis, [x, y, z])) { /* a fireball, stopped on the dome */ }
        else if (e.spell === 'bolt') fx.bolt([x + rnd(-30, 30), y + 230, z - 20], [x, y, z], 30); // a thunderbolt from the sky, stopped on the dome's top
        else if (e.spell && e.sx != null) fx.bolt(hand || [X(e.sx), world.hU(e.sx, e.sy) + 8, Z(e.sy)], [x, y, z], 12); // forked lightning
        if (shell && !e.spell && e.type !== 'energy' && e.type !== 'pen') fx.blast(x, y, z, 0.6, { air: true, chunks: false });
        else if (shell || Math.random() < 0.6) fx.strike(x, y, z, shell ? 'metal' : 'ping', shell ? 9 : 4, RAMP.plasma);
        if (shell) { fx.flash(x, y, z, c, e.broke ? 24 : 8, 0.14); shieldLight(x, y, z, e.broke, e.broke ? 110 : 46, e.broke ? 3 : 1.8); }
        fx.spark(x, y, z, e.broke ? 24 : shell ? 6 : 2, e.broke ? 90 : 45, c);
        break;
      }
      case 'lance': case 'orbital': if (e.x != null) { lance(X(e.x), Z(e.y)); fx.blast(X(e.x), world.hS(e.x, e.y), Z(e.y), 3, { flash: '#bfe6ff', style: 'plasma' }); } break;
    }
  }
  // where a heavy beam burns in: it throws up drops of what it melts, soil and steam; the smoke stands lit from below for a breath
  function beamEnd(x0, y0, z0, x1, y1, z1, look) {
    const g = world.hS(x1 + S.W / 2, z1 + S.MID), L = Math.hypot(x1 - x0, z1 - z0) || 1, ux = (x1 - x0) / L, uz = (z1 - z0) / L, x = x1 - ux * 4, z = z1 - uz * 4, y = Math.min(y1, g + 9), hot = look ? col(look.c) : [1, 0.42, 0.1];
    shapes.crown.add({ x, y: g - 0.3, z, d: [-ux * 0.7, 1, -uz * 0.7], s: 7.5, p: 0.8, q: 0.075, life: 0.7, delay: 0.05, hot: [0.075, 0.058, 0.045], cool: [0.16, 0.125, 0.095], glow: 1.9 });
    shapes.spike.add({ x, y, z, d: [-ux * 0.5, 0.9, -uz * 0.5], s: 11, p: 0.3, q: 0.03, r: g, life: 0.6, delay: 0.04, hot: [1, 0.86, 0.6], glow: 1.9, cool: hot });
    for (let i = 0; i < 3; i++) fx.card({ sheet: 'puff', fps: 0, x: x + rnd(-2, 2), y: g + 2 + i * 1.5, z: z + rnd(-2, 2), vx: -ux * rnd(2, 7), vy: rnd(7, 13), vz: -uz * rnd(2, 7), life: rnd(1, 1.7), s0: 2.6, s1: rnd(8, 12), ease: 3, a: 0.6, c0: [0.17, 0.155, 0.14], c1: [0.32, 0.3, 0.275], heat: [0.34, -1.5], ramp: look ? look.ramp : RAMP.blast, rot: rnd(0, TAU), spin: rnd(-0.5, 0.5), drag: 1.2, grav: -3, wind: 1.1, hold: 0.1, fade: 0.8, delay: 0.05 + i * 0.08 }, true);
  }
  function beam(x0, y0, z0, x1, y1, z1, c, size, hold = 1) { // a bright streak between two points (a laser, a lightning stroke); hold: how long it stays
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, L = Math.hypot(dx, dy, dz) || 1, e = camera.matrixWorldInverse.elements;
    const vx = e[0] * dx + e[4] * dy + e[8] * dz, vy = e[1] * dx + e[5] * dy + e[9] * dz; // its length as the camera sees it
    for (const [q, w, life] of [[c, size * 2.4, 0.16], ['#ffffff', size, 0.1]]) { // a coloured sheath and a white core
      fx.tracer((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, dx / L * 1e-3, dy / L * 1e-3, dz / L * 1e-3, life * hold, q, w);
      fx.stretchLast(Math.hypot(vx, vy) * 1.3 / w); // (a streak fades towards its ends)
    }
  }
  // ---------------------------------------------------------------- the effects' clock
  // The sim steps 30 times a second, so the sim time a frame brings (fxDt) comes in hops: 1/30 s on one frame and none on the
  // next at 60 Hz, or one frame in four at 120 Hz. Particles, wrecks and crashes play a smoothed share of it every frame
  // (the rate the sim runs at, measured), never more than the sim has done, so they move evenly at any refresh rate and stop
  // with a pause.
  let fxOwe = 0, fxRate = 0;
  function fxTime(fdt, dt) {
    fxOwe += fdt;
    if (dt > 0) fxRate += (fdt / dt - fxRate) * Math.min(1, dt * 5);
    const s = Math.min(fxOwe, Math.max(0, dt * fxRate) + Math.max(0, fxOwe - 0.06) * 0.5);
    fxOwe = Math.max(0, fxOwe - s);
    return s;
  }
  // ---------------------------------------------------------------- frame pacing and the Auto level
  const perf = { cpu: 0, submit: 0 }; // ms per frame: building the frame (JS) and handing it to the GPU
  let clock = 0, game = null, lastL = -1, backdropAt = 0, lastFrame = 0, panelAt = 0, panelKey = '', wantAt = 0;
  const pace = createPace(LEVELS.length - 1);
  function watchFrames(ms) { if (ms && auto) { const l = pace.step(ms, level); if (l !== level) setLevel(l, true); } }
  function setLevel(l, a) {
    level = clamp(l | 0, 0, LEVELS.length - 1); if (a != null) auto = !!a;
    // behind the title screen the stage draws at level 0 and keeps the chosen level in lastL for the match: a level picked
    // there (the Gfx button) goes to lastL, or the match would start at the old one while the button shows the new
    if (lastL >= 0) lastL = level; else st.setLevel(level);
    fx.level(LEVELS[level].fx, level >= 4 ? 6 : level >= 3 ? 4 : 0); world.decor(LEVELS[level].decor, level); FINE.value = level >= 2 ? 1 : 0; MIRROR.value = LEVELS[level].water;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ level, auto })); } catch (e) { /* private mode */ }
    fires.level(LEVELS[level].fx, level >= 3); splash.level(LEVELS[level].fx);
  }
  setLevel(level, auto);

  function resize() {
    const w = host.clientWidth || 800, h = host.clientHeight || Math.round(w * CH / CW);
    if (Math.abs(CW * h / w - CH) > 0.01) { CH = CW * h / w; if (cam.home) homeView(); }
    st.resize();
  }

  GLOW.at = hearthAt; GLOW.on = HEARTH.on; // (in the dark the light of fires falls on men and machines from the side they burn on: light.js)

  // ---------------------------------------------------------------- the api (same shape as view3d.js)
  const api = {
    next: true, st, world, fx, splash, shapes, impact, exhaust, sfx, storm, lowFog, front, hearth, rain, phys: PH, falls, rubble: brk,
    reset() { if (sfx) sfx.reset(); life.reset(); if (storm) storm.reset(); if (lowFog) lowFog.clear(); splash.clear(); front.clear(); hearth.clear(); objs.clear(); corpses.length = 0; strewn.clear(); falls.clear(); brk.reset(); PH.clear(); steps.reset(); slowAt = -1e9; fxOwe = 0; fxRate = 1; fx.clear(); shapes.clear(); impact.clear(); shots.clear(); exhaust.clear(); blows.clear(); counter.reset(); veils.clear(); for (const b of beams) OV.remove(b.m); beams.length = 0; vBolts.clear(); vFrom.clear(); game = null; },
    onEvent, life, // (life: what the interface asks of it: poke a building, end a match)
    groundAt(x, y) { return world.hU(x, y); },
    fires,
    render(g, o) {
      if (!g || dead) return;
      if (g !== game) { if (!o.backdrop) atlasFor(racesOf(g), maxAgeOf(g), performance.now()); /* (their pictures are unpacked while the ground is built) */ api.reset(); game = g; world.build(g); splash.build(); if (lowFog) lowFog.build(world); front.build(); hearth.build(); rain.build(g.map); world.setSeen(p => o.seeable ? o.seeable({ side: -1, x: p.x, y: p.y, kind: 'point' }) : true); world.decor(LEVELS[level].decor); if (cam.home) homeView(); }
      if (o.me != null && o.me !== ME) api.setSide(o.me);
      if (!skinQ.busy) nextSkinPack(maxAgeOf(g)); // the next Age's soldiers, once someone is close to it
      const mp = o.mp != null ? o.mp : ME; if (mp !== MEP) { MEP = mp; if (cam.home) homeView(); }
      const now = performance.now();
      // behind the title and lobby screens: a cheap frame five times a second
      if (o.backdrop) { if (now - backdropAt < 200) return; backdropAt = now; if (lastL < 0) { lastL = level; st.setLevel(0); } }
      else if (lastL >= 0) { st.setLevel(lastL); lastL = -1; }
      // the Base view keeps the land clear of the panels at its sides as they open, close or fold (homeView: a narrower window),
      // but not as the enemy army list or the guide's tips change length, which would nudge the view in the middle of a fight
      if (cam.home && !o.backdrop && now - panelAt > 500) { panelAt = now; const k = panelsR(['timers']).map(q => q.l.toFixed(2) + '|' + q.b.toFixed(2)).join() + (panelL() ? '|guide' : ''); if (k !== panelKey) { panelKey = k; homeView(); } }
      const real = Math.min(0.1, o.dt || 0), slow = life.pace(), dt = real * slow; clock += dt; // (slow: a match just ended, the picture runs slower for a moment)
      o = Object.assign({}, o, { fxDt: fxTime(o.fxDt || 0, real) * slow }); // the effects' time, spread evenly over the frames
      life.begin(g, o.paused || o.backdrop ? 0 : real, o.reduceMotion || o.backdrop, o.fxDt / slow);
      resize();
      if (!o.backdrop) watchFrames(o.frameMs);
      const sdt = (o.fxDt || 0) * PH.timeScale; calmed = !!(o.reduceMotion || o.backdrop); // (sdt: the time of all that is not the battle itself: slower in slow motion)
      st.time(g.t || 0, sdt, ME, weatherOf(g), lensAt(sdt)); // (the sun, the sky and the weather, by the battle's clock)
      if (storm) storm.step(sdt, cam, { calm: !!o.reduceMotion, backdrop: !!o.backdrop }); // (lightning on top of that light)
      shakeCam(Math.min(dt, o.fxDt || 0), o.reduceMotion || o.backdrop || o.still); // (still: the player's Shake button)
      const pours = rain.step((o.fxDt || 0) * PH.timeScale, cam, st.L.rain, !!o.reduceMotion); if (stormSfx) stormSfx.rain(o.backdrop ? 0 : pours);
      updateFog(g);
      for (const k in pools) pools[k].begin();
      if (mach) mach.pools.begin(); rings.begin(); under.begin(cam.pitch);
      falls.keep(objs); POSES.beginPoses();
      if (lowFog) lowFog.begin(sdt); front.look(cam.tx, cam.tz, Math.max(420, cam.dist * 0.75)); front.step(o.fxDt || 0);
      exhaust.begin(o.fxDt || 0); blows.begin(off, sdt);
      impact.step(o.fxDt || 0); drawUnits(g, o, dt); drawCorpses(sdt, o.fxDt || 0); strewn.draw(sdt, TEAM, drawnScale); drawBuildings(g, o, dt); drawProjs(g, o); shots.step(sdt); impact.draw(o.fxDt || 0); counter.frame(o.fxDt || 0); drawStrikes(g, o); exhaust.end(); drawDomes(g, o, o.fxDt || 0); hearth.end(o.fxDt || 0, st.sky ? clamp((st.sky.night - 0.3) / 0.6, 0, 1) : 0, clock);
      if (g.mines) { const c = TEAM[ME]; const mp_ = pools.still.get('mine', () => { const k = new Kit(3); k.cyl(2.2, 2, 0.9, 0, 0, 0, P.ironD, 8, F.METAL); k.cyl(0.6, 0.6, 0.5, 0, 0.9, 0, P.brass, 6, F.TEAM); return k.geometry(); }); for (const m of g.mines) if (m.alive !== false && m.side === ME) { mp_.put(X(m.x), world.hS(m.x, m.y), Z(m.y), 0, 1, 0, 0, 0, c[0], c[1], c[2], 0, 0, 0, 0, 1e5); if (lowFog) lowFog.unit(X(m.x), Z(m.y), 2.5, 0, o.fxDt || 0); } } // (your own mines stay to be found in the fog)
      if (lowFog) { world.clearings((x, z, r, k) => lowFog.plot(x, z, r, (o.fxDt || 0) * k)); lowFog.end(); } // (thinner over the yards' ways and working places, as round their buildings)
      life.end();
      POSES.flushPoses();
      for (const k in pools) pools[k].end();
      if (mach) mach.pools.end(); rings.end(); under.end();
      world.update(g, o, sdt, cam);
      for (const r of objs.values()) if (r.kind === 'unit' && r.vx != null) fx.sight(X(r.vx), r.o.fly ? r.alt : world.hS(r.vx, r.vy) + 5, Z(r.vy), r.o.r || 5); // (smoke opens before whoever fights)
      fx.step(sdt, camera); splash.step(sdt); shapes.step(sdt);
      if (sfx) sfx.frame(g, o, { x: cam.tx + S.W / 2, y: cam.tz + S.MID, dist: cam.dist, h: Math.sin(cam.pitch) * cam.dist, toScreen: ndc, backdrop: !!o.backdrop }, dt);
      for (let i = beams.length - 1; i >= 0; i--) { const b = beams[i]; b.age += sdt; const k = b.age / b.life; b.m.material.opacity = 0.95 * (1 - k); b.m.scale.x = b.m.scale.z = 13 * (1 + k * 0.6); if (k >= 1) { OV.remove(b.m); b.m.material.dispose(); beams.splice(i, 1); } }
      drawOverlays(g, o);
      const t1 = performance.now();
      try { st.render(); } catch (e) { // (a frame the renderer could not finish: on WebGPU every later one fails too and the view stays black)
        if (st.backend === 'WebGPU' && opt.onLost) { console.warn('3D view: a WebGPU frame failed', e); dead = true; opt.onLost({ reason: 'frame', message: String(e && e.message || e) }); return; }
        throw e;
      }
      if (!o.backdrop && now - wantAt > 250) { wantAt = now; atlasFor(racesOf(g), Math.max(maxAgeOf(g), ...skinQ.want), now); } // (which of them this match can need)
      atlasTick(now, level, auto, scene, camera, renderer.domElement.height); // (the models' texture pages: sized by the graphics level and by what is on the map)
      const t2 = performance.now(); perf.cpu += (t1 - now - perf.cpu) * 0.1; perf.submit += (t2 - t1 - perf.submit) * 0.1;
      lastFrame = now;
    },
    toScreen(x, y, h) { _a.set(X(x), h || 0, Z(y)).project(camera); return { x: (_a.x + 1) / 2 * CW, y: (1 - _a.y) / 2 * CH, behind: _a.z > 1 }; },
    drawn(o) { const [x, y] = drawnAt(o); return { x, y }; }, // where a unit is drawn this frame (it glides between sim steps)
    pick(sx, sy, h) {
      let p = pickN(sx / CW, sy / CH, h);
      if (p && h == null) for (let i = 0; i < 3; i++) { const q = pickN(sx / CW, sy / CH, world.hG(p.x + S.W / 2, p.z + S.MID)); if (!q) break; p = q; }
      return p ? { x: p.x + S.W / 2, y: p.z + S.MID } : null;
    },
    height(o) { return airOf(o); },
    barLift(o) { return 1 + 0.65 * ((o ? larger(o.def || {}) : 1 + LARGER.inf * off) - 1); }, // from afar units are drawn larger: how many times higher a unit's bar hangs, or (without one) the words of a fight. (0.65: a bar hangs well over a head, only the head comes nearer to it)
    head(o) { const r = o && o.kind === 'unit' && objs.get(o.id); return r && r.hd != null ? r.hd : null; }, // how high the top of a unit is drawn (null: not drawn): its bar hangs just over it
    top(o) { const r = o && objs.get(o.id); return r && r.kind === 'bld' && r.top ? r.top : null; }, // a building's drawn model height (null: not drawn yet)
    covers(list) { covers = list || []; },
    zoom(f, sx, sy) { cam.home = false; const a = pickN(sx / CW, sy / CH); cam.dist /= f; placeCam(); const b = pickN(sx / CW, sy / CH); if (a && b) { cam.tx += a.x - b.x; cam.tz += a.z - b.z; } placeCam(); },
    dragStart(sx, sy) { return pickN(sx / CW, sy / CH); },
    dragTo(start, sx, sy) { if (!start) return; cam.home = false; const b = pickN(sx / CW, sy / CH); if (b) { cam.tx += start.x - b.x; cam.tz += start.z - b.z; placeCam(); } },
    fit() { cam.home = false; cam.ry = 0; cam.pitch = 0.9; cam.dist = fitDist(); cam.tx = 0; cam.tz = ME ? -10 : 10; },
    home() { cam.home = true; homeView(); },
    setSide(side) { side = side ? 1 : 0; if (side === ME) return; ME = side; if (cam.home) homeView(); },
    side() { return ME; },
    focus(x, width, y) { cam.home = false; cam.dist = width / 2 / Math.tan(hfov()); cam.tx = X(x); cam.tz = y == null ? 0 : Z(y); },
    zoomLevel() { return wideDist() / cam.dist; },
    camera(c) { if (c) { cam.dist = c.dist; cam.tx = c.tx; cam.tz = c.tz; cam.home = !!c.home; if (c.ry != null) cam.ry = c.ry; if (c.pitch != null) cam.pitch = c.pitch; } return { dist: cam.dist, tx: cam.tx, tz: cam.tz, home: !!cam.home, ry: cam.ry, pitch: cam.pitch }; },
    slowmo(to = 0.05, hold = 0.35, back = 1.1, wait = 0) { PH.slowmo(to, hold, back, wait); }, // (for tests, and for whoever shows another big moment)
    quality(q, a) { if (q != null) setLevel(q >= 2 ? 4 : q >= 1 ? 3 : 2, a); return LEVELS[level].post; },
    gpu() { return { name: GPU.name, soft: GPU.soft, backend: st.backend }; },
    gfx(l, a) { if (l != null) setLevel(l, a); return { level, auto, post: LEVELS[level].post, pixelRatio: st.pixelRatio(), avg: +pace.avg.toFixed(1), backend: st.backend }; },
    dispose() { dead = true; if (stormSfx) stormSfx.stop(); for (const [t, ev, f, c] of L) t.removeEventListener(ev, f, c); BLD.onReady.length = BIO.onReady.length = 0; st.dispose(); },
    // the soldier packs: their state by Age ('loading', 'ready', 'failed', or null: not asked for yet); loadSkinPacks([2, 3])
    // asks for those now (tests, boards), still one at a time
    // (an Age is ready once the packs that the races in the match have to themselves are in too)
    skinPacks() { const o = {}; for (let n = 1; n <= 5; n++) { o[n] = packState(n); for (const r of racesOf(game)) if (o[n] === 'ready' && racePack('skins', n, r) && !/ready|failed/.test(packState(n, r))) o[n] = 'loading'; } return o; },
    measured(n = 1) { return api.skinPacks()[n] === 'ready' && Object.values(SKIN.packs).every(k => k.age !== n || k.state === 'failed' || k.measured); }, // (tests) every model of that Age's packs is measured, a few seconds after they are ready: from then on no dead soldier waits for his body
    loadSkinPacks(ages = [2, 3, 4, 5]) { for (const n of ages) if (n > 1) skinQ.want.add(n); nextSkinPack(maxAgeOf(game)); return api.skinPacks(); },
    // tests: what a unit's soldier model plays (clip, its time, the smoothed speed in sim px/s, the mount's clip)
    // (walk: its legs, of the mount if it rides: phase in loops, sim px a loop, whether a walk is what is drawn now; own: held up in a crowd it stands and sets one foot after the other)
    // (model: the soldier model's key, pack: the Age of the pack it came from, bank: a flyer's roll)
    probeGuns(id) { // (tests) a defense's gun as drawn: its model, weapon, pivot on the field and height, the way it points, and whether a tower's archers are up there yet
      const r = objs.get(id), t = r && r.tf, gun = t && gunOn(t.pool), crew = t && t.pool.crew; if (!gun && !crew) return null;
      const at = gun ? gun.at : crew.at, p = pivotOf(r.o, at, t.yaw, t.bs); return { model: t.pool.key, wi: gun ? t.wi : 0, pivot: [p[0], p[1], t.y + at[1] * t.bs], heading: t.yaw + (gun ? r.aux : r.crewAux || 0), manned: !!gun || !!r.crew };
    },
    footing: () => footing.stats(),
    probeBld(id) { const r = objs.get(id), p = r && r.pool; return p ? { model: p.key, also: (p.also || []).map(q => q.key), dressed: !!p.dressed, yard: !!p.yard, top: +(p.top || 0).toFixed(1) } : null; }, // (tests) a building as drawn: its model and what stands with it (yard: the model brings its own)
    probeMuzzle(id) { const r = objs.get(id), m = r && r.muz; return r ? { at: m ? [m[0] + S.W / 2, m[2] + S.MID, m[1]] : null, by: r.kind === 'bld' ? r.tf ? r.tf.pool.key : 'b:' : r.cart ? 'cart' : r.ts ? r.ts.sk.key : r.tm ? r.tm.mdl.key : r.th ? 'ship' : 'low-poly', yaw: r.yaw } : null; }, // (tests) where a unit's last shot left from (field x, y, height), and the model that drew it
    probeUnit(id) { const r = objs.get(id); return r ? { clip: r.sa && r.sa.clip, t: r.sa && +r.sa.t.toFixed(3), spd: +r.spd.toFixed(2), mount: r.sm && r.sm.clip, mt: r.sm && +r.sm.t.toFixed(3), model: r.skin ? r.skin.key : null, pack: r.skin ? r.skin.pk.age : null, crew: r.mach && r.crew ? r.crew.filter(m => m.ts && m.ts.sk).length : 0, bank: +r.bank.toFixed(2), mach: r.mk || null, md: r.md != null ? +r.md.toFixed(1) : null, alt: +(r.alt || 0).toFixed(1), aux: +(r.aux || 0).toFixed(2), act: +(r.act || 0).toFixed(2), walk: walkOf(r), at: [r.vx, r.vy], yaw: r.yaw } : null; },
    // tests: the bodies of animated units (a flyer's falls to the ground: y, and the ground under it)
    probeCorpses() { return corpses.filter(c => c.skin).map(c => ({ model: c.skin.key, pack: c.skin.pk.age, fly: c.fly, clip: c.sa && c.sa.clip, body: c.bodies ? { at: [+c.bodies.x.toFixed(1), +c.bodies.y.toFixed(1), +c.bodies.z.toFixed(1)], still: c.bodies.list.every(b => b.doll && b.doll.asleep), n: c.bodies.list.length } : null, t: +c.t.toFixed(2), sx: Math.round(c.sx), sy: Math.round(c.sy), y: +c.y.toFixed(1), ground: +world.hS(c.sx, c.sy).toFixed(1), bank: +(c.bank || 0).toFixed(2) })); },
    stats() { const r = st.info(); let draws = 0, inst = 0, tris = 0; for (const k in pools) { const s = pools[k].stats(); draws += s.draws; inst += s.inst; tris += s.tris; } return { backend: st.backend, level, calls: r.calls, tris: r.tris, poolDraws: draws, instances: inst, poolTris: tris, fx: fx.stats(), world: world.stats(), corpses: corpses.length, falls: falls.stats(), phys: PH.stats(), timeScale: PH.timeScale, rubble: brk.stats(), atlas: atlasStats(), shaders: st.quiet && { built: st.quiet.built, waiting: st.quiet.waiting, longest: +st.quiet.longest.toFixed(1) }, cpuMs: +perf.cpu.toFixed(2), submitMs: +perf.submit.toFixed(2) }; },
    _cam: cam
  };
  return api;
}

