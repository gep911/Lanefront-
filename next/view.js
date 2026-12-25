// Lanefront "next" renderer: the battle view. Implements the same View3D interface ui.js already drives (render, onEvent,
// toScreen, pick, zoom, drag, home, fit, gfx...), so the game, its rules and its interface are untouched: the sim owns the
// state, this only draws it. Everything is batched: one draw per model type (units, buildings, trees, debris), animated on
// the GPU from a few numbers per copy (rig.js), so hundreds of soldiers cost a handful of draws.
import * as THREE from 'three/webgpu';
import { createStage, LEVELS } from './stage.js';
import { atlasStart, atlasTick, atlasStats } from './atlas.js';
import { rigMaterial, usesPage, Pools, Pool, fogTex, U as RU } from './rig.js';
import { unitGeometry, unitBob, unitScale, raceKey, raceTwin, rootsGeometry } from './units.js';
import { GUN_WI, newLay, layGun, layShot, gunOf, placed } from './gunlay.js';
import { SKIN, loadSkins, skinFor, animate, startAttack, seatAt, packState, clipRows, beatOf } from './skins.js';
import { skinMouths, skinMouth, onSkin, shipMouths, onModel, pick, ownBlow } from './mouths.js';
import { buildingGeometry, scaffoldGeometry, rubbleGeometry, turretGeometry, bannerGeometry, yardOf, ballistaGeometry, HAS_TURRET, NAVY_KEYS, WAR_KEYS } from './buildings.js';
import { BLD, loadBlds, bldModel, bldGeometry, bldMaterial, bldExtra } from './blds.js';
import { dressOf, dressUp, stoodAt } from './dress.js';
import { BIO } from './biomes.js';
import { seaBuildingGeometry, quayGeometry, hasPier, PIER_X, moored, mooredGeometry } from './naval.js';
import { shipModel, shipGeometry, hullLength } from './ships.js';
import { createMachines } from './machines.js';
import { createWorld } from './world.js';
import { FINE, createWakes } from './water.js';
import { createFx, RAMP } from './fx.js';
import { createVeils } from './veil.js';
import { createSfx } from './sfx.js';
import { AIR } from './air.js';
import { createStorm } from './storm.js';
import { createStormSfx } from './storm-sfx.js';
import { createLowFog } from './mist.js';
import { createCounterfire } from './counterfire.js';
import { Kit, F, M, P, col } from './kit.js';
import { abs, attribute, cameraPosition, dot, mix, normalize, normalWorld, positionWorld, smoothstep, vec3, vec4 } from 'three/tsl';

const HALF = Math.PI / 2, TAU = Math.PI * 2;
const TEAM = [[0.05, 0.2, 0.72], [0.72, 0.06, 0.035]]; // linear: a clear blue and a clear red once lit and tone-mapped
const HOME_GLOW = [1, 0.3, 0.03]; // the ember-orange ring under a unit fighting for its home (sim homeTick); a selection's ring is yellow
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const wrap = a => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
const SAVE_KEY = 'lf.gfx';
const ALT = 1.4; // the view's height per sim altitude unit (aircraft), as the classic view

export async function createView(host, overlay, S, opt = {}) {
  const TR = S.Terrain || window.LanefrontTerrain;
  let saved = {}; try { saved = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}') || {}; } catch (e) { saved = {}; }
  const st = await createStage(host, { before: overlay, level: saved.level != null ? saved.level : 3, forceWebGL: opt.forceWebGL, storm: opt.storm !== false, quiet: true, onLost: info => { dead = true; if (opt.onLost) opt.onLost(info); } });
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
  let level = saved.level != null ? saved.level : GPU.soft ? 0 : 3, auto = saved.auto != null ? !!saved.auto : true;
  st.setLevel(level); atlasStart(level, renderer);

  // ---------------------------------------------------------------- materials, pools, world, effects
  const mat = { inf: rigMaterial({ bob: 0.35 }), cav: rigMaterial({ bob: 0.7 }), still: rigMaterial({}) };
  const pools = { inf: new Pools(scene, mat.inf), cav: new Pools(scene, mat.cav), still: new Pools(scene, mat.still), fly: new Pools(scene, mat.still, { shadow: true }) };
  // real soldier models (skins.js): loaded in the background; units without one keep their low-poly model
  pools.skin = new Pools(scene, null);
  // one pack per Age (skins.json, then skins-a2.json ... skins-a5.json), one at a time so a later one never slows the first:
  // Age 2 as soon as Age 1 is in, Age N once any player has reached Age N-1 (the Age being played first when several are due).
  // A pack that is missing fails quietly: its units keep their low-poly models.
  const skinUrl = (age) => new URL('../assets/next/' + (age === 1 ? 'skins.json' : 'skins-a' + age + '.json'), import.meta.url).href;
  const skinQ = { busy: false, want: new Set(), off: opt.skins === false };
  const maxAgeOf = (g) => { let m = 1; for (const P of (g && g.players) || []) if (P && P.age > m) m = P.age; return m; };
  function nextSkinPack(maxAge) {
    if (skinQ.off || skinQ.busy) return;
    const due = []; for (let n = 2; n <= 5; n++) if (!packState(n) && (skinQ.want.has(n) || (packState(1) && maxAge >= n - 1))) due.push(n);
    if (!due.length) return;
    due.sort((a, b) => (b === maxAge) - (a === maxAge) || (skinQ.want.has(b) - skinQ.want.has(a)) || b - a); // the Age in play first
    skinQ.busy = true; loadSkins(skinUrl(due[0]), due[0]).finally(() => { skinQ.busy = false; nextSkinPack(maxAge); });
  }
  // (a view that takes over from one whose graphics device was lost finds the packs in memory and does not load them again)
  if (!skinQ.off && !/ready|loading/.test(packState(1))) { skinQ.busy = true; loadSkins(skinUrl(1), 1).finally(() => { skinQ.busy = false; nextSkinPack(maxAgeOf(game)); }); }
  pools.ghost = new Pools(scene, null, { shadow: false, receive: false, order: 6 }); // the building being placed, see-through (drawGhost)
  // real building models (blds.js): the same, for the buildings
  if (opt.blds !== false && !BLD.ready && !BLD.loading) loadBlds(new URL('../assets/next/blds.json', import.meta.url).href);
  const SKIN_S = 7.2; // sim pixels per metre: a 1.8 m soldier stands 13 px, like the low-poly ones
  // near soldiers get the full model, far ones (or every one on the two lowest graphics levels) the light copy
  const SKIN_FAR2 = 460 * 460;
  const skinPool = (mdl, x, y, z) => {
    const cp = camera.position, dx = x - cp.x, dy = y - cp.y, dz = z - cp.z;
    if (level <= 1 || dx * dx + dy * dy + dz * dz > SKIN_FAR2) mdl = mdl.far || mdl;
    return pools.skin.get('s:' + mdl.pool, () => ({ geo: mdl.geo, mat: mdl.pk.mat })); // (per pack: a model key may repeat in another pack)
  };
  // a soldier, or a rider on its mount: the rider sits on the mount's seat as the mount moves in that frame; when the pair
  // dies the mount plays its own death and the rider falls beside it. st.bank: a flying beast's roll into a turn (radians)
  function drawSkin(r, sk, st, x, y, z, sc, c, k, fl, ch, dt) {
    const S = SKIN_S * sc * (sk.scale || 1), bd = sk.build; // (sk.scale: a giant on a soldier's skeleton)
    const sy = (sk.dwarf ? 0.8 : 1) * (bd ? bd[0] : 1), sw = (sk.dwarf ? 1.14 : 1) * (bd ? bd[1] : 1); // (bd: the race's build, taller or broader)
    let rx = x, ry = y, rz = z;
    const bank = st.bank || 0;
    let mo = null;
    if (sk.mount) {
      mo = animate(r, sk.mount, st, dt, clock, S, 'sm');
      skinPool(sk.mount, x, y, z).put(x, y, z, r.yaw, S, mo[0], mo[1], mo[2], c[0] * k, c[1] * k, c[2] * k, fl, 1, 1, ch, bank);
      const p = st.dead ? [1.1, 0, 0.3] : seatAt(mo, sk.mount.pk), rs = sk.riderSeat || sk.pk.riderSeat, a = r.yaw + Math.PI / 2;
      let ox = st.dead ? p[0] : p[0] - rs[0] * sw, oy = st.dead ? 0 : p[1] - rs[1] * sy + 0.05; const oz = st.dead ? p[2] : p[2] - rs[2] * sw;
      if (bank) { const cb = Math.cos(bank), sb = Math.sin(bank), x0 = ox; ox = x0 * cb - oy * sb; oy = x0 * sb + oy * cb; } // a flying mount's roll carries its rider
      rx = x + (ox * Math.cos(a) + oz * Math.sin(a)) * S; ry = y + oy * S; rz = z + (oz * Math.cos(a) - ox * Math.sin(a)) * S;
    }
    const ro = animate(r, sk, st, dt, clock, S * sw); // (its strides are as long as it is broad: the shader stretches x and z by sw)
    skinPool(sk, rx, ry, rz).put(rx, ry, rz, r.yaw, S, ro[0], ro[1], ro[2], c[0] * k, c[1] * k, c[2] * k, fl, sy, sw, ch, bank);
    const T = r.ts || (r.ts = { sk: null, mo: null, b: { sw: 1, sy: 1 }, m: { sw: 1, sy: 1 } }), b = T.b, m = T.m; // where he is drawn, and his mount (bodyMouth)
    T.sk = sk; T.mo = mo; b.x = rx; b.y = ry; b.z = rz; b.sy = sy; b.sw = sw; m.x = x; m.y = y; m.z = z; b.yaw = m.yaw = r.yaw; b.s = m.s = S; b.roll = m.roll = bank;
  }
  // real war machines and aircraft (machines.js): one pack per Age, loaded the first time a unit of that Age is drawn
  const mach = opt.machines !== false ? createMachines(scene, { camera, fx: null, level: () => level, drawSkin, skinFor, race: (u, d) => ownerRace(u, d), groundAt: (x, z) => world.hS(x + S.W / 2, z + S.MID), base: new URL('../assets/next/', import.meta.url).href }) : null;
  const discPool = (R) => pools.still.get('disc:' + R, () => { const k = new Kit(7 + R); k.torus(R * 0.88, R * 0.065, 0, 0.14, 0, '#ffffff', 28, F.TEAM); return k.geometry(); });
  const discR = (d) => Math.round(Math.max(3.2, Math.min(9, (d.r || 5) * 0.95)) / ((d && d.scale) || 1) * 2) / 2;
  // a big animated model (a giant, a golem, a war beast: armour-class, drawn at scale 1 at its own height) stands on a ring
  // that fits its footprint, not the low-poly armour's (which shrinks by def.scale)
  const skinDiscR = (d, sk) => d.cls === 'arm' || (sk.h || 0) >= 3 ? Math.round(clamp((d.r || 8) * 0.85, 6, 16) / unitScale(d) * 2) / 2 : discR(d);
  const wctx = { S, TR, fx: null }, world = createWorld(st, wctx);
  const fx = createFx(scene, mat.still);
  wctx.fx = fx; if (mach) mach.fx = fx; fx.groundY = (x, z) => world.hS(x + S.W / 2, z + S.MID);
  // combat sounds (sfx.js): played from the same events, placed by where the camera looks
  const sfx = opt.sfx === false ? null : createSfx(S, { map: () => world.map, mine: e => e.side === ME });

  // the weather: lightning, gusts and what they carry (storm.js)
  const stormSfx = st.storm && opt.sfx !== false ? createStormSfx() : null;
  const lowFog = st.storm ? createLowFog(S) : null; if (lowFog) fx.onBlast = lowFog.blast; // the fog on the ground: units and blasts part it
  const storm = st.storm ? createStorm(st, { S, scene, camera, fx, world, mat: mat.still, sound: () => stormSfx, level: () => level }) : null;

  // projectile models, built along +Y (the instance's fall and yaw lay them along their flight)
  const PROJ = {
    arrow: () => { const k = new Kit(1); k.cyl(0.17, 0.17, 6.4, 0, -3.2, 0, P.plank, 4); k.cone(0.4, 1, 0, 3.2, 0, P.steel, 4); k.box(0.08, 1.2, 0.75, 0, -3.1, 0, P.linen); k.box(0.75, 1.2, 0.08, 0, -3.1, 0, P.linen); return k.geometry(); }, // about a metre: sized to the real soldiers
    javelin: () => { const k = new Kit(10); k.cyl(0.22, 0.2, 10, 0, -5, 0, P.timberD, 5); k.tbox(0.5, 0.5, 0.05, 0.05, 1.7, 0, 5, 0, P.iron, F.METAL); return k.geometry(); }, // a 1.6 m throwing spear
    bolt: () => { const k = new Kit(2); k.cyl(0.35, 0.35, 5, 0, -2.5, 0, P.timber, 4); k.cone(0.6, 1.2, 0, 2.5, 0, P.iron, 4); k.box(1.2, 1, 0.1, 0, -2.4, 0, P.leather); return k.geometry(); },
    shell: () => { const k = new Kit(3); k.cyl(0.9, 0.9, 3, 0, -1.5, 0, P.brass, 6, F.METAL); k.cone(0.9, 1.6, 0, 1.5, 0, P.ironD, 6, F.METAL); return k.geometry(); },
    ball: () => { const k = new Kit(4); k.ball(1.4, 0, 0, 0, P.ironD, 1, F.METAL); return k.geometry(); },
    bomb: () => { const k = new Kit(5); k.cyl(1.3, 1.3, 4, 0, -2, 0, P.steelL, 8, F.METAL); k.cone(1.3, 2, 0, 2, 0, P.ironD, 8, F.METAL); for (const a of [0, HALF]) k.box(3.2, 1.6, 0.2, 0, -2.7, 0, P.iron, 0, { ry: a }); return k.geometry(); }, // (pale, so it shows against the ground)
    rocket: () => { const k = new Kit(6); k.cyl(0.6, 0.6, 5, 0, -2.5, 0, P.grey, 6, F.METAL); k.cone(0.6, 1.4, 0, 2.5, 0, P.red, 6); for (const a of [0, HALF]) k.box(2, 1.2, 0.15, 0, -2.6, 0, P.iron, 0, { ry: a }); k.cone(0.55, 2, 0, -3.2, 0, P.amber, 6, F.GLOW, { rx: Math.PI }); return k.geometry(); },
    plasma: () => { const k = new Kit(7); k.ball(2.2, 0, 0, 0, P.cyan, 1, F.GLOW); k.ball(1.3, 0, -2.4, 0, '#bff3ff', 0, F.GLOW); return k.geometry(); },
    vesper: () => { const k = new Kit(12); k.ball(3, 0, 0, 0, '#eef9ff', 1, F.GLOW, null, 1.9); k.ball(3.8, 0, -4.5, 0, '#7cc4ff', 1, F.GLOW, null, 2.3); k.ball(2.4, 0, -10, 0, '#9a8cff', 0, F.GLOW, null, 2.2); return k.geometry(); }, // a Vesper bolt: a white-hot head, a blue sheath and a violet tail
    torpedo: () => { const k = new Kit(11); k.cyl(0.55, 0.55, 5.6, 0, -2.8, 0, '#4d5457', 8, F.METAL); k.dome(0.55, 0.9, 0, 2.8, 0, P.brass, 8, F.METAL); for (const a of [0, HALF]) k.box(1.6, 0.9, 0.12, 0, -3.1, 0, P.ironD, 0, { ry: a }); return k.geometry(); },
    flak: () => { const k = new Kit(8); k.cyl(0.6, 0.6, 2.2, 0, -1.1, 0, P.brass, 5, F.METAL); return k.geometry(); },
    icbm: () => { const k = new Kit(9); k.cyl(3, 3, 26, 0, -13, 0, P.panel, 10, F.METAL); k.cone(3, 7, 0, 13, 0, P.red, 10); for (const a of [0, HALF]) k.box(9, 6, 0.4, 0, -13, 0, P.grey, 0, { ry: a }); k.cone(2.8, 6, 0, -15, 0, P.amber, 8, F.GLOW, { rx: Math.PI }); return k.geometry(); }
  };
  const projPool = key => pools.fly.get('p:' + key, () => PROJ[key] ? PROJ[key]() : PROJ.shell());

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
  const cellTex = canvasTex((x, C) => { x.fillStyle = 'rgba(255,255,255,.05)'; x.fillRect(6, 6, 2 * C - 12, 2 * C - 12); x.strokeStyle = 'rgba(255,255,255,.75)'; x.lineWidth = 4; x.strokeRect(6, 6, 2 * C - 12, 2 * C - 12); }, 64); // a cell of the lock grid
  const wallTex = canvasTex((x, C) => { // a cell of the wall ground (walls and line works only): battlements across it
    x.fillStyle = 'rgba(255,255,255,.07)'; x.fillRect(6, 6, 2 * C - 12, 2 * C - 12); x.strokeStyle = 'rgba(255,255,255,.6)'; x.lineWidth = 4; x.strokeRect(6, 6, 2 * C - 12, 2 * C - 12);
    x.fillStyle = 'rgba(255,255,255,.85)'; x.fillRect(34, 62, 60, 26); for (const a of [34, 57, 80]) x.fillRect(a, 46, 14, 18);
  }, 128);
  const tileTex = canvasTex((x, C) => { x.fillStyle = 'rgba(255,255,255,.07)'; x.fillRect(8, 8, 2 * C - 16, 2 * C - 16); x.strokeStyle = 'rgba(255,255,255,.8)'; x.lineWidth = 5; x.setLineDash([22, 10]); x.strokeRect(8, 8, 2 * C - 16, 2 * C - 16); }, 128);
  const wakes = createWakes(scene); // foam behind ships, rings round whoever wades
  const veils = createVeils(OV, S.VEIL_H || 0.75); // Aegis veils, ward pylons' domes, the barriers round units
  // lance beams
  const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true), beams = [];

  // ---------------------------------------------------------------- camera
  const CW = 1200; let CH = 470;
  const cam = { tx: 0, tz: 0, dist: 600, ry: 0, pitch: 0.92, home: true, side: 0, base: 0 };
  let ME = 0, MEP = 0, shX = 0, shY = 0, shT = 0; // (sh: the shake, how far it moves the view right and up, and its clock)
  const hfov = () => Math.atan(Math.tan(camera.fov * Math.PI / 360) * CW / CH);
  const fitDist = () => S.W * 0.45 / Math.tan(hfov()) * Math.max(0.6, Math.sin(cam.pitch) * 0.95);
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
    if (scene.fog) { scene.fog.near = cam.dist * 1.1 + 200; scene.fog.far = cam.dist * 3.2 + 1600; } // haze over the far hills, never over the battle
    AIR.focus.value.set(cam.tx, cam.tz, -Math.sin(y), -Math.cos(y)); AIR.reach.value = Math.max(330, cam.dist) + 60; AIR.land.value.set(S.W / 2, S.H / 2, 0, S.H / 2 - S.MID); // the mist closes in round what the camera looks at
    // the sun's shadow box follows what is in view
    const span = Math.min(1300, cam.dist * (1.0 + 0.6 * (1.45 - cam.pitch)) + 140);
    const fwd = 0.25 * cam.dist * cp;
    st.aimSun(cam.tx - Math.sin(y) * fwd, cam.tz - Math.cos(y) * fwd, span);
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
  // the panels over the right of the view (timers and enemy army at the top; the minimap is no taller than the build bar), as
  // shares of the view: [{ l: left edge, t: top, b: bottom }]
  function panelsR(ids = ['timers', 'foes']) {
    const out = [];
    try {
      const cr = host.getBoundingClientRect(); if (!(cr.width > 0 && cr.height > 0)) return out;
      for (const id of ids) {
        const e = document.getElementById(id); if (!e || e.hidden) continue; // (fixed boxes: no offsetParent to test)
        const r = e.getBoundingClientRect(), l = (r.left - cr.left) / cr.width - 0.01; if (!(r.height > 0 && r.width > 0) || l < 0.5) continue;
        out.push({ l, t: (r.top - cr.top) / cr.height - 0.01, b: (r.bottom - cr.top) / cr.height + 0.01 });
      }
    } catch (e) { /* no page */ }
    return out;
  }
  // the guide at the top left, at its own place even while an open building panel has pushed it aside: { r, t, b }, or null
  function panelL() {
    try {
      const cr = host.getBoundingClientRect(), e = document.getElementById('guide'); if (!e || e.hidden || !(cr.width > 0 && cr.height > 0)) return null;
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
  // the sim steps at 30 Hz and the screen draws at its own rate: each unit is drawn gliding from its spot before the last
  // step to its spot after it, over the time a step takes (one step behind, never ahead of the sim), so a marching line moves
  // evenly instead of in 30 Hz hops (most visible at 120 Hz and up). stepGap: the real time between steps, smoothed
  let stepT = -1, stepAt = 0, stepGap = 1 / 30;
  // tests (probeUnit): what a unit's legs do
  const walkOf = r => { const a = r.sm || r.sa, c = a && r.skin && (r.skin.mount || r.skin).pk.clips[a.clip]; return r.mk && !r.sa ? { ph: r.lp, per: r.lper, on: r.mv > 0.5 } : a ? { ph: a.ph, per: a.per, on: !!(c && c[5]), fade: a.fade } : null; };
  const drawnAt = o => { const r = o && o.kind !== 'building' && objs.get(o.id); return r && r.kind === 'unit' && r.vx != null ? [r.vx, r.vy] : [o.x, o.y]; };
  function drawUnits(g, o, dt) {
    const seen = new Set(), stepped = g.t !== stepT; wakes.begin();
    if (stepped) { if (stepT >= 0 && g.t > stepT) stepGap += (clamp(clock - stepAt, 1 / 250, 0.12) - stepGap) * 0.35; stepT = g.t; stepAt = clock; }
    const glide = Math.min(1, (clock - stepAt) / stepGap);
    for (const u of g.units) {
      if (!u.alive || !o.seeable(u)) continue;
      seen.add(u.id);
      let r = objs.get(u.id);
      if (!r) { r = { o: u, px: u.x, py: u.y, yaw: u.side ? Math.PI : 0, ph: Math.random() * 6, spd: 0, mv: 0, act: 0, fl: 0, hp: u.hp, aux: 0, bank: 0, alt: 0, kind: 'unit' }; objs.set(u.id, r); }
      r.o = u; r.seen = true;
      if (r.tx == null || Math.hypot(u.x - r.tx, u.y - r.ty) > 40) { r.ox = r.tx = u.x; r.oy = r.ty = u.y; } // new, or moved too far to glide
      else if (stepped) { r.ox = r.tx; r.oy = r.ty; r.tx = u.x; r.ty = u.y; }
      let ux = r.ox + (r.tx - r.ox) * glide, uy = r.oy + (r.ty - r.oy) * glide; // where it is drawn
      let gx = r.vx == null ? 0 : ux - r.vx, gy = r.vx == null ? 0 : uy - r.vy; if (gx * gx + gy * gy > 1600) gx = gy = 0; // ... and how far that is from the last picture
      r.vx = ux; r.vy = uy;
      if (r.kx) { ux += r.kx; uy += r.ky; } // knocked back by a hit, springing back (knock())
      const d = u.def || {}, dx = u.x - r.px, dy = u.y - r.py, step = Math.hypot(gx, gy);
      const simDt = r.gt != null ? g.t - r.gt : 0; r.gt = g.t; // (sim seconds since the last picture: most pictures fall between two steps)
      // On the move: its last steps in the sim took it somewhere (held up for a moment in a column it stays in its stride; while it
      // stands and fights, a nudge from the crowd is no walk). Never ask one picture against the last: at 220 pictures a second the sim
      // (30 Hz) moves it in one of seven, so until 2026-12-24 units on a fast screen counted as standing and glided along without a step.
      // r.gv: how fast it goes, for the choice of its gait
      const halted = u.moving === false, was = r.goT != null && r.gt0 - r.goT < (halted ? 0.07 : 0.2);
      if (stepped && simDt > 0) {
        const v = Math.hypot(r.tx - r.ox, r.ty - r.oy) / simDt;
        if (halted ? Math.hypot(r.wx || 0, r.wy || 0) > 4 && v > 1 : v > 1) { r.gv = was ? r.gv + (v - r.gv) * Math.min(1, simDt * 3) : v; r.goT = g.t; }
        r.gt0 = g.t;
      }
      const moved = r.goT != null && g.t - r.goT < (halted ? 0.07 : 0.2);
      let want = r.yaw;
      if (u.plane && u.head != null) want = -u.head;
      else if (d.sea && u.hx != null) want = Math.atan2(-u.hy, u.hx); // a ship: the sim's own heading (it turns slowly to lay its guns; a nudge from another hull does not turn it)
      else if (d.sea || u.fly) { if (moved) want = Math.atan2(-dy, dx); }
      else {
        // On land it faces its target while it fights, however the crowd pushes it, and for half a second after (r.aimT); on
        // the way it faces where it is going over a few steps (r.wx, r.wy), never each nudge. Before, a soldier in a crowd
        // twisted to every push (2026-12-22: twice the turning, tools/move-check.js counts it as fidget).
        if (stepped && simDt > 0) { const e = Math.min(1, simDt * 5); r.wx = (r.wx || 0) + ((r.tx - r.ox) / simDt - (r.wx || 0)) * e; r.wy = (r.wy || 0) + ((r.ty - r.oy) / simDt - (r.wy || 0)) * e; }
        const v = Math.hypot(r.wx || 0, r.wy || 0), pace = u.spd || d.speed || 20;
        if (u.aim && u.aim.alive) { r.aimT = 0.5; r.aimA = Math.atan2(-(u.aim.y - u.y), u.aim.x - u.x); } else if (r.aimT > 0) r.aimT -= simDt;
        if (r.aimT > 0 && !d.turret && (!u.moving || v < pace * 0.65)) want = r.aimA;
        else if (u.moving !== false && v > pace * 0.25) want = Math.atan2(-r.wy, r.wx);
      }
      const dd = wrap(want - r.yaw), turnRate = dt > 0 ? dd / dt : 0;
      r.yaw = wrap(r.yaw + (u.plane ? dd : dd * Math.min(1, dt * 7)));
      // turning on the spot (a new target behind it): the feet step round, a few paces of the walk, instead of the body
      // spinning on planted feet (r.turnT: how long it still counts as stepping)
      const turn = u.fly ? 0 : Math.abs(dd * Math.min(1, dt * 7));
      // how far its feet have to carry it: what it moved along the way it faces (backing off: backwards), and some steps for going sideways
      const along = gx * Math.cos(r.yaw) - gy * Math.sin(r.yaw), aside = Math.abs(gx * Math.sin(r.yaw) + gy * Math.cos(r.yaw));
      let go = along + (along < 0 ? -1 : 1) * Math.max(0, aside - Math.abs(along) * 0.5);
      if (!moved && dt > 0 && turn / dt > 1.2) { r.turnT = 0.25; go += turn * 3.5; } else if (r.turnT > 0) r.turnT -= dt;
      if (d.sea && u.gunA != null) r.aux += wrap(wrap(-u.gunA - r.yaw) - r.aux) * Math.min(1, dt * 10); // a ship's turrets: the sim's gun bearing (they traverse slowly, and fire once they bear)
      else if (u.aim && u.aim.alive) { const w2 = Math.atan2(-(u.aim.y - u.y), u.aim.x - u.x); r.aux += wrap(w2 - r.yaw - r.aux) * Math.min(1, dt * 4); } else r.aux += -r.aux * Math.min(1, dt * 1.5);
      r.mv += ((moved && !u.fly ? 1 : 0) - r.mv) * Math.min(1, dt * 6);
      r.ph += step * (STRIDE[u.cls] || 0.5);
      r.spd += ((dt > 0 ? step / dt : 0) - r.spd) * Math.min(1, dt * 8);
      const gait = { moving: moved || r.turnT > 0, walk: moved && u.moving !== false && r.spd > (u.spd || d.speed || 20) * 0.35, go, spd: r.gv || 0 };
      r.act = Math.max(0, r.act - dt * (u.cls === 'arm' || u.cls === 'veh' ? 2.2 : 2.8));
      // a blow taken: a warm flash, as strong as the share of its health it lost (a bullet on a tank barely shows)
      const hurt = u.hp < r.hp - 0.5; if (hurt) r.fl = Math.max(r.fl, clamp((r.hp - u.hp) / (u.maxHp || 100) * 2, 0.05, 0.26)); r.hp = u.hp; r.fl = Math.max(0, r.fl - dt * 6);
      knockStep(r, dt);
      let y;
      if (u.fly) {
        r.alt = Math.max(S.altOf(u) * ALT + (u.plane ? 0 : Math.sin(clock * 2 + u.id) * 1.5), world.ceil(ux, uy) + 9); // (up and over a mountain)
        y = r.alt;
        if (u.plane) r.bank += (clamp(-turnRate * 0.45, -0.8, 0.8) - r.bank) * Math.min(1, dt * 5);
        else r.bank = Math.sin(clock * 1.3 + u.id) * 0.06;
      } else if (d.sea) { // afloat: a slow heave and roll (big hulls move less), heeling a little into a turn; a submarine runs awash
        const k = 1 / Math.sqrt(Math.max(1, (d.r || 10) / 8));
        y = world.water + Math.sin(clock * 1.5 + u.id * 1.7) * 0.35 * k - (d.sub ? 0.3 : 0);
        r.bank += (Math.sin(clock * 1.1 + u.id) * 0.045 * k + clamp(turnRate * 0.1, -0.1, 0.1) - r.bank) * Math.min(1, dt * 4);
      } else y = world.hU(ux, uy);
      const c = TEAM[u.side] || TEAM[0];
      // an animated model: a flying unit only gets a flying one (fly: true, a beast on the wing), a walker only a walker
      let sk = skinFor(u.key, ownerRace(u, d), u.id); if (sk && !sk.fly !== !u.fly) sk = null;
      const cart = !sk && CART[u.key], crew = cart && skinFor(cart.crew, ownerRace(u, d), u.id);
      const mm = !sk && !crew && mach && mach.model(u, d);
      if (sk && u.fly) { // a beast on the wing: its flight loop (wing beats) by the clock, banking into turns like a plane
        r.skin = sk;
        drawSkin(r, sk, { moving: u.plane || r.spd > 4, hurt, bank: r.bank }, X(ux), y, Z(uy), unitScale(d), c, 1, r.fl, 0, dt);
      } else if (sk) {
        const sc = unitScale(d);
        r.skin = sk;
        drawSkin(r, sk, { ...gait, hurt }, X(ux), y, Z(uy), sc, c, 1, r.fl, 0, dt);
        discPool(skinDiscR(d, sk)).put(X(ux), y, Z(uy), 0, sc, 0, 0, 0, c[0], c[1], c[2], 0, 0, 0, 0, 1e5);
      } else if (crew) { // a low-poly engine pushed by an animated crewman (the carriage alone, the soldier behind it)
        const gm = cart.model && BLD.ready && BLD.models.get(cart.model), sc = unitScale(d), lx = (gm ? cart.atM : cart.at) * sc;
        const cp = gm ? pools.still.get('bp:' + cart.model, () => ({ geo: bldGeometry(gm), mat: bldMaterial(gm) })) : unitPool(u, cart.look);
        r.skin = crew; r.cart = { pool: cp, at: lx }; const T = r.tc || (r.tc = {}); T.x = X(ux); T.y = y; T.z = Z(uy); T.yaw = r.yaw; T.s = sc; // (tc: cartMouth)
        cp.put(X(ux), y, Z(uy), r.yaw, sc, r.ph, r.mv, r.act, c[0], c[1], c[2], r.fl, r.aux, r.bank / HALF + (r.kr || 0), 0, 1e5, r.kp || 0);
        drawSkin(r, crew, { ...gait, hurt }, X(ux) + lx * Math.cos(r.yaw), y, Z(uy) - lx * Math.sin(r.yaw), sc, c, 1, r.fl, 0, dt);
      } else if (mm) mach.draw(r, u, d, mm, X(ux), y, Z(uy), unitScale(d), c, dt, o, go, gait); // a real war machine or aircraft
      else {
        const pl = unitPool(u); pl.put(X(ux), y, Z(uy), r.yaw, unitScale(d), r.ph, r.mv, r.act, c[0], c[1], c[2], r.fl, r.aux, r.bank / HALF + (r.kr || 0), 0, 1e5, r.kp || 0);
        if (pl.hull) { const T = r.th || (r.th = {}); T.hull = pl; T.x = X(ux); T.y = y; T.z = Z(uy); T.yaw = r.yaw; T.s = unitScale(d); T.aux = r.aux; T.roll = r.bank; } // (a ship: shipMouths)
      }
      if (u.home && !u.fly && (u.shotT > g.t || u.hurtT > g.t - 2)) discPool(discR(d)).put(X(ux), y + 0.2, Z(uy), 0, unitScale(d) * (1.24 + 0.06 * Math.sin(clock * 5 + u.id)), 0, 0, 0, HOME_GLOW[0], HOME_GLOW[1], HOME_GLOW[2], 0, 0, 0, 0, 1e5); // fighting for its home: a warm ring, pulsing
      if (u.rootT > g.t && !u.fly) pools.still.get('fx:roots', rootsGeometry).put(X(ux), y, Z(uy), clock * 0.2 + u.id, Math.max(0.8, (d.r || 5) / 5) * unitScale(d), 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1e5); // held by Elf roots
      if (lowFog && !u.fly) lowFog.unit(X(ux), Z(uy), d.r || 5, r.spd, o.fxDt || 0, r.act); // it parts the low fog, which closes up behind it
      // in the water: a ship's wake and the foam along its hull, the rings round whoever wades (water.js)
      if (d.sea) { if (!d.swim) wakes.ship(X(ux), world.water + 0.2, Z(uy), r.yaw, (d.r || 10) * (d.sub ? 1.3 : 1.15), clamp(r.spd / 6.5, 0, 1) * (d.sub ? 0.7 : 1)); }
      else if (!u.fly) { const wl = world.surface(ux, uy); if (wl != null) wakes.wade(X(ux), wl + 0.12, Z(uy), (d.r || 5) * 2.1 + 3, clamp(r.spd / 14, 0.15, 1), u.id); }
      // and spray off the stern and the bow, more the faster it goes
      if (d.sea && o.fxDt > 0 && r.spd > 2) {
        const L = (d.r || 10) * (d.sub ? 1.3 : 1.15), cs = Math.cos(r.yaw), sn = Math.sin(r.yaw), wy = world.water + 0.25, sz = Math.min(2.4, 0.6 + (d.r || 10) * 0.06);
        if (Math.random() < o.fxDt * (1.5 + r.spd * 0.15)) fx.foam(X(ux) - cs * L, wy, Z(uy) + sn * L, sz * 0.8, 0.5);
        if (!d.sub && Math.random() < o.fxDt * (2 + r.spd * 0.2)) { const sd = Math.random() < 0.5 ? -1 : 1, b = L * 0.8, w = (d.r || 10) * 0.3; fx.foam(X(ux) + cs * b + sn * w * sd, wy, Z(uy) - sn * b + cs * w * sd, sz * 0.7, 0.5); }
      }
      // exhaust and dust
      if (o.fxDt > 0 && moved && (u.cls === 'arm' || u.cls === 'veh') && Math.random() < o.fxDt * 6) fx.dust(X(ux) - Math.cos(r.yaw) * 8, y + 1, Z(uy) + Math.sin(r.yaw) * 8, 3, 0.35);
      // hooves kick up a little dust behind a mount at a trot or faster
      else if (o.fxDt > 0 && sk && sk.mount && r.spd > 25 && Math.random() < o.fxDt * 5) {
        const b = rnd(4, 9) * unitScale(d), sd = rnd(-2, 2);
        fx.dust(X(ux) - Math.cos(r.yaw) * b + Math.sin(r.yaw) * sd, y + 2, Z(uy) + Math.sin(r.yaw) * b + Math.cos(r.yaw) * sd, 3, 0.2);
      }
      r.px = u.x; r.py = u.y;
    }
    wakes.end();
    // gone: dead ones leave a body or a wreck; the rest just left our sight
    for (const [id, r] of objs) {
      if (r.kind !== 'unit' || seen.has(id)) continue;
      objs.delete(id);
      if (r.o.alive === false && r.seen) corpse(r);
    }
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
  // k: punch over weight; (dx, dy): which way it is pushed (sim units)
  function knock(r, k, dx, dy) {
    if (!(k > 0.04)) return;
    const u = r.o, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
    if (!u.fly) { const v = Math.min(60, k * 22); r.kvx = (r.kvx || 0) + ux * v; r.kvy = (r.kvy || 0) + uy * v; r.kx = r.kx || 1e-6; r.ky = r.ky || 0; }
    // which way that is for the model: along it (pitch: shoved back = nose up) and across it (roll toward the push)
    const f = ux * Math.cos(r.yaw) - uy * Math.sin(r.yaw), l = ux * Math.sin(r.yaw) + uy * Math.cos(r.yaw), w = Math.min(k * 4, u.fly ? 3 : 6);
    r.kpv = (r.kpv || 0) - f * w; r.krv = (r.krv || 0) + l * w / HALF;
    r.kp = r.kp || 0; r.kr = r.kr || 0;
  }
  // the shove springs back (a damped spring: quick for soldiers, slower for heavy hulls)
  function knockStep(r, dt) {
    if (r.kx == null || dt <= 0) return;
    const heavy = r.o.cls === 'arm' || r.o.cls === 'veh', W = heavy ? 10 : 13, Z2 = 2 * 0.55 * W;
    for (let i = 0, n = dt > 0.034 ? 2 : 1, h = dt / n; i < n; i++) {
      r.kvx += (-W * W * r.kx - Z2 * r.kvx) * h; r.kvy += (-W * W * r.ky - Z2 * r.kvy) * h; r.kx += r.kvx * h; r.ky += r.kvy * h;
      r.kpv += (-W * W * r.kp - Z2 * r.kpv) * h; r.krv += (-W * W * r.kr - Z2 * r.krv) * h; r.kp += r.kpv * h; r.kr += r.krv * h;
    }
    r.kp = clamp(r.kp, -0.3, 0.3); r.kr = clamp(r.kr, -0.25, 0.25);
    if (Math.abs(r.kx) + Math.abs(r.ky) + Math.abs(r.kvx) + Math.abs(r.kvy) + Math.abs(r.kp) + Math.abs(r.kpv) + Math.abs(r.kr) + Math.abs(r.krv) < 0.004) r.kx = r.ky = r.kvx = r.kvy = r.kp = r.kpv = r.kr = r.krv = 0;
  }
  // a hit event: the sim names the unit hit (id) and where the shot came from (sx, sy); without them, it came from ahead
  function hitKnock(e) {
    const r = e.id != null ? objs.get(e.id) : null; if (!r || r.kind !== 'unit') return;
    const u = r.o, k = (e.melee ? clamp((e.dmg || 20) / 26, 0.6, 3) : (PUNCH[e.proj] || (e.type === 'blast' ? 9 : 1.2))) * share(e.dmg, u) / massOf(u);
    let dx = Math.cos(r.yaw), dy = -Math.sin(r.yaw); dx = -dx; dy = -dy; // (from the front: pushed back)
    if (e.sx != null) { dx = u.x - e.sx; dy = u.y - e.sy; }
    knock(r, k, dx, dy);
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
      knock(r, k, d > 0.5 ? dx : Math.random() - 0.5, d > 0.5 ? dy : Math.random() - 0.5);
    }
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
    g = { turret: false, legs: false, pivY: 6, pivX: 0, tR: 4, tH: 3, tD: 3, halfW: 6, len: 12, top: (geo && geo.userData.top) || 10 };
    const rg = geo && geo.attributes.rig, pos = geo && geo.attributes.position;
    if (rg && pos) {
      let z0 = 1e9, z1 = -1e9, x0 = 1e9, x1 = -1e9, tx0 = 1e9, tx1 = -1e9, ty1 = -1e9, tz0 = 1e9, tz1 = -1e9;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i), ty = Math.round(rg.getW(i)) % 16;
        if (z < z0) z0 = z; if (z > z1) z1 = z; if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (ty === 4 || ty === 5) { g.turret = true; g.pivY = rg.getY(i); g.pivX = rg.getX(i); if (ty === 4) { const y = pos.getY(i); if (x < tx0) tx0 = x; if (x > tx1) tx1 = x; if (y > ty1) ty1 = y; if (z < tz0) tz0 = z; if (z > tz1) tz1 = z; } }
        else if (ty === 1 || ty === 9 || ty === 11 || ty === 15) g.legs = true;
      }
      g.halfW = Math.max(2, (z1 - z0) / 2); g.len = Math.max(4, x1 - x0); g.tR = tx1 > tx0 ? (tx1 - tx0) / 2 : 4;
      if (ty1 > -1e9) { g.tH = Math.max(1, ty1 - g.pivY); g.tD = Math.max(1, (tz1 - tz0) / 2); }
    }
    if (geo) GINFO.set(geo, g);
    return g;
  }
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
  function corpse(r) {
    const u = r.o, d = u.def || {}, veh = isVeh(u), ux = r.vx != null ? r.vx : u.x, uy = r.vy != null ? r.vy : u.y, x = X(ux), z = Z(uy);
    if (d.sea) { // a ship settles and rolls over as it goes down, burning; a submarine just sinks (drawCorpses: c.sea)
      if (corpses.length > 260) corpses.shift();
      const y = world.water;
      corpses.push({ skin: null, pool: unitPool(u), x, y, z, yaw: r.yaw, s: unitScale(d), t: 0, sea: true, sub: !!d.sub, big: d.r >= 15, life: 16, side: u.side, ph: r.ph,
        fall: (Math.random() < 0.5 ? -1 : 1), bank: r.bank, sx: ux, sy: uy, ch: 0, style: 'ship' });
      fx.splash(x, y, z, d.r >= 15 ? 1.8 : 1.1);
      if (!d.sub) fx.blast(x, y + 3, z, d.r >= 15 ? 1.6 : 1, { chunks: !d.fish, style: 'fuel', cols: ['#3a3a36', '#4d4a42', '#6b5636'] });
      return;
    }
    const y = u.fly ? r.alt : world.hU(ux, uy), pool = r.skin && r.sa ? null : (r.mach || unitPool(u)), info = pool ? geoInfo(pool.src) : null;
    const style = deathStyle(u, d, info, !!(r.skin && r.sa) && !r.cart);
    if (corpses.length > 260) corpses.shift();
    const big = d.r >= 15 || (info && info.len > 34), sc = unitScale(d);
    const c0 = { skin: r.skin && r.sa ? r.skin : null, sa: r.sa, sm: r.sm, pool, info, style, x, y, z, yaw: r.yaw, s: sc, t: 0, veh, fly: !!u.fly, big,
      life: veh || u.fly ? (big ? 70 : 55) : style === 'vapor' ? 5 : 12, side: u.side, ph: r.ph, fall: (Math.random() < 0.5 ? -1 : 1), bank: r.bank, sx: ux, sy: uy,
      roll: 0, pitch: 0, air: 0, vx: 0, vz: 0, vh: 0, ch: 0, burn: 0, key: u.key, plane: !!u.plane };
    const boom = boomNear(u.x, u.y);
    // a soldier's death clip (when it plays one): thrown off its feet by a blast, else the usual pick
    if (c0.skin && c0.sa && !c0.sa.dc && style === 'thrown') { const pre = (c0.skin.style && c0.skin.style.pre) || ''; const cl = (c0.skin.pk && c0.skin.pk.clips) || SKIN.clips; if (cl && cl[pre + 'death2']) c0.sa.dc = pre + 'death2'; } // (the clips of the skin's own Age pack)
    if (style === 'thrown') { // flung from the blast's middle (or back from where it faced), harder the closer and bigger
      let dx = boom ? u.x - boom.x : -Math.cos(r.yaw), dy = boom ? u.y - boom.y : Math.sin(r.yaw);
      if (Math.hypot(dx, dy) < 0.5) { const a = Math.random() * TAU; dx = Math.cos(a); dy = Math.sin(a); }
      const f = boom ? clamp(1.25 - Math.hypot(u.x - boom.x, u.y - boom.y) / (boom.r * 1.6 + 6), 0.35, 1) * clamp(Math.sqrt(boom.dmg / 150), 0.7, 1.8) : 0.6, v = rnd(26, 40) * f / Math.sqrt(massOf(u));
      c0.vx = dx / Math.hypot(dx, dy) * v; c0.vz = dy / Math.hypot(dx, dy) * v; c0.vh = rnd(24, 38) * f; c0.spin = rnd(5, 9) * (Math.random() < 0.5 ? -1 : 1); c0.ch = 0.3;
      // which way it lands on its back: away from the blast, as the model faces
      const fw = (dx * Math.cos(r.yaw) - dy * Math.sin(r.yaw)) / Math.hypot(dx, dy); c0.back = fw <= 0 ? 1 : -1;
    }
    let c = c0; // (the one the death's effects play on)
    if (r.cart && c0.skin) { // a crewed engine: the carriage is wrecked where it stood, its crewman falls behind it
      c = { ...c0, skin: null, pool: r.cart.pool, info: geoInfo(r.cart.pool.src), style: 'wreck', life: 40 };
      corpses.push(c, { ...c0, style: 'fall', life: 12, x: x + r.cart.at * Math.cos(r.yaw), z: z - r.cart.at * Math.sin(r.yaw) });
    } else corpses.push(c0);
    const ageOf = u.age || d.age || 1, powder = ageOf <= 2, plasma = ageOf >= 5 && (u.killType === 'energy');
    if (c.style === 'drop' || (c.style === 'fall' && c0.skin && veh)) { // a living thing (a giant, a beast, a golem): it falls and lies there, no blast or scorch; a flyer drops first
      if (c.style !== 'drop') fx.dust(x, y + 2, z, c0.big ? 6 : 4, c0.big ? 0.5 : 0.35);
    } else if (c.style === 'wreck' || c.style === 'topple') {
      const k = big ? 2.6 : u.cls === 'arm' ? 2 : 1.4; // (a fireball about the size of the hull)
      fx.blast(x, y + Math.max(3, (info ? info.top * 0.55 : 4) * sc), z, k, { style: plasma ? 'plasma' : 'fuel', cols: ['#2e2d2a', '#45423b', '#5e5a50', '#6b5636'] }); // (from the hull's top half: not hidden in it)
      fx.chunks(x, y + 6, z, big ? 4 : 2, 26, ['#2a2927', '#3c3a35'], { size: 1.6, smoke: true, life: 1.6 });
      world.mark(u.x, u.y, (d.r || 10) * 1.5, 'scorch'); world.wreck(u.x, u.y, 13 * k, 160 * k, true); // (what stands beside it goes with it)
      c.burn = rnd(8, 14) * (big ? 1.4 : 1); c.cook = u.cls === 'arm' ? Math.floor(rnd(1, 3.99)) : Math.floor(rnd(0, 2.5)); c.cookT = rnd(0.7, 1.6);
      // the turret goes up: thrown aside, tumbling, and lands beside the hull (more often off a heavy tank killed by a penetrator)
      const ki = u.killType;
      const ci = c.info;
      if (ci && ci.turret && c.style === 'wreck' && Math.random() < (u.cls === 'arm' ? (ki === 'pen' || ki === 'blast' ? 0.6 : 0.35) : 0.25)) {
        // where it ends: upside down, on its side or upright, beside the hull; its flight is timed to land so
        const side = Math.random() < 0.5 ? -1 : 1, q = Math.random(), end = q < 0.45 ? Math.PI : q < 0.85 ? HALF : 0;
        const rest = -(ci.pivY - (end === Math.PI ? ci.tH : end === HALF ? ci.tD : 0.2)), vh = rnd(55, 80) * (big ? 1.1 : 1);
        const T = (vh + Math.sqrt(vh * vh - 300 * rest)) / 150, turn = side * (end + (Math.random() < 0.35 ? TAU : 0));
        c.pop = { t: 0, T, vh, lift: 0, side: 0, to: side * (ci.halfW + ci.tR + ci.tD) * rnd(0.75, 1.05), turn: 0, end: turn, rest, done: false };
      }
      if (c.style === 'wreck' && u.cls === 'veh' && !c.pop && boom && boom.dmg >= 300 && Math.random() < 0.5) { c.flip = c.fall * rnd(1.05, 1.9); c.vh = rnd(18, 30); } // a light vehicle rolled over by a big blast
      c.ch = 0.15;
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
      c.burn = rnd(2.5, 4); fx.fire(x, y + 4, z, 3, 0.8);
    } else if (style === 'thrown') {
      fx.dust(x, y + 2, z, 3, 0.35);
    } else fx.dust(x, y + 2, z, 2.4, 0.3);
  }
  // a wreck burning: flames from its engine deck, smoke rolling up, now and then its ammunition going off
  function wreckFire(c, dt, x, y, z) {
    if (c.burn > 0 && dt > 0) {
      const f = Math.min(1, c.burn / 6), back = (c.info ? c.info.len * 0.25 : 4) * c.s, bx = x - Math.cos(c.yaw) * back, bz = z + Math.sin(c.yaw) * back, top = (c.info ? c.info.top * 0.6 : 6) * c.s;
      c.burn -= dt;
      fx.flames(bx + rnd(-2, 2), y + top, bz + rnd(-2, 2), dt * (c.big ? 30 : 18) * f, (c.big ? 1.4 : 1) * (0.6 + 0.4 * f));
      if (Math.random() < dt * 12) fx.plume(bx, y + top + 3, bz, c.big ? 1.5 : 1.1, 0.65, 1, 6);
    } else if (c.t < 30 && dt > 0 && Math.random() < dt * 2.2 * (1 - c.t / 30)) fx.plume(x, y + 6, z, c.big ? 1.2 : 0.9, 0.4, 1, 5); // smouldering
    if (c.cook > 0 && c.t > c.cookT) { // ammunition cooking off
      c.cook--; c.cookT = c.t + rnd(0.8, 2.4);
      const ox = rnd(-4, 4), oz = rnd(-4, 4);
      fx.blast(x + ox, y + 6, z + oz, 0.5, { style: 'fuel', chunks: false, light: true }); fx.spark(x + ox, y + 8, z + oz, 6, 55, '#ffe0a0'); fx.embers(x + ox, y + 8, z + oz, 5, 30);
    }
  }
  const tcOf = c => TEAM[c.side] || TEAM[0];
  function drawCorpses(dt) {
    for (let i = corpses.length - 1; i >= 0; i--) {
      const c = corpses[i]; c.t += dt;
      if (c.t > c.life) { corpses.splice(i, 1); continue; }
      const gy = world.hS(c.x + S.W / 2, c.z + S.MID);
      let y = c.y, fall = 0, ch = c.ch, pitch = 0, yaw = c.yaw, tl = 0, tt = 0, ts = 0;
      if (c.sea) { // a ship settles and rolls over as it goes down, burning and smoking; a submarine just sinks
        const u = Math.min(1, c.t / (c.life - 2)), sy = c.y - u * u * (c.big ? 34 : 20), sf = c.fall * Math.min(1, c.t / 7) * (c.sub ? 0.15 : 0.5), sch = Math.min(0.8, c.t * 0.25);
        if (!c.sub && c.t < 7 && Math.random() < dt * 5) fx.smoke(c.x, Math.max(sy, c.y) + 6, c.z, c.big ? 1.6 : 1, 0.55, 1);
        if (!c.sub && c.t < 4 && Math.random() < dt * 8) fx.fire(c.x + rnd(-4, 4), c.y + 3, c.z + rnd(-4, 4), 1, 1);
        if (c.t < c.life - 3 && Math.random() < dt * 7) fx.foam(c.x + rnd(-6, 6), c.y + 0.25, c.z + rnd(-6, 6), c.big ? 2.2 : 1.4, 0.6);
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
          if (c.y <= gy + 1.5) { // the crash
            c.y = gy; c.air = 0; c.hitT = c.t;
            fx.blast(c.x, gy + 2, c.z, c.big ? 2.4 : c.style === 'sink' ? 1.1 : 1.7, { style: 'fuel', cols: ['#2e2d2a', '#5e5a50', '#6b5636', '#4d4036'] });
            world.mark(c.x + S.W / 2, c.z + S.MID, c.big ? 26 : 18, 'scorch'); world.wreck(c.x + S.W / 2, c.z + S.MID, c.big ? 34 : 24, c.big ? 600 : 350, true);
            if (world.dent && c.style === 'plane') world.dent(c.x + S.W / 2, c.z + S.MID, c.big ? 12 : 8, 1.6);
            c.burn = rnd(10, 16); c.skid = c.style === 'plane' ? 1 : 0; c.vh = 0;
            c.restRoll = c.style === 'heli' ? c.fall * rnd(0.9, 1.2) : c.style === 'plane' ? (Math.round(c.roll / Math.PI) * Math.PI + c.fall * rnd(0.2, 0.45)) : c.fall * 0.3;
            c.pitch0 = c.pitch; c.restPitch = c.style === 'plane' ? rnd(-0.22, -0.1) : 0.04; // (a plane ends nose down in the dirt, one wing dug in)
          }
          y = c.y; fall = c.roll / HALF; pitch = c.pitch; yaw = c.yaw; ch = Math.min(0.45, c.t * 0.3); // (under 0.5: the rotor still turns)
        } else { // down: a plane skids on and stops; then the wreck burns
          const u = Math.min(1, (c.t - c.hitT) / 0.5);
          if (c.skid) { c.vx *= Math.max(0, 1 - dt * 2.6); c.vz *= Math.max(0, 1 - dt * 2.6); c.x += c.vx * dt; c.z += c.vz * dt; if (dt > 0 && Math.hypot(c.vx, c.vz) > 8 && Math.random() < dt * 30) fx.dust(c.x, gy + 2, c.z, 4, 0.5); }
          c.roll += (c.restRoll - c.roll) * Math.min(1, dt * 6); c.pitch = c.pitch0 * (1 - u) + c.restPitch * u;
          y = world.hS(c.x + S.W / 2, c.z + S.MID) - (c.style === 'plane' ? 1.2 * u : 0); fall = c.roll / HALF; pitch = c.pitch; ch = Math.min(0.9, 0.5 + (c.t - c.hitT) * 0.6);
          wreckFire(c, dt, c.x, y, c.z);
        }
      } else if (c.style === 'wreck' || c.style === 'topple') {
        // the hull jumps with the blast and settles, then burns; a light one may roll over
        let lift = 0;
        if (c.flip != null) { const u = Math.min(1, c.t / 0.9); fall = c.flip * (u < 1 ? 1 - (1 - u) * (1 - u) : 1); lift = Math.max(0, c.vh * c.t - 40 * c.t * c.t); }
        else if (c.style === 'topple') { const u = Math.min(1, c.t / 1.3); fall = c.fall * 0.92 * u * u; if (u >= 1 && !c.down) { c.down = 1; fx.ring(c.x, gy, c.z, 6, 40 * c.s, 0.7, 0.5); for (let k = 0; k < 10; k++) fx.dust(c.x + rnd(-16, 16) * c.s, gy + 3, c.z + rnd(-16, 16) * c.s, 8, 0.5); fx.addShake(0.4, c.x, gy, c.z); } }
        else { lift = c.t < 0.3 ? Math.sin(c.t / 0.3 * Math.PI) * (c.big ? 2.2 : 3) : 0; pitch = c.t < 0.6 ? Math.sin(c.t / 0.6 * Math.PI * 2) * 0.05 * (1 - c.t / 0.6) : 0; }
        y = c.y + lift; ch = Math.min(0.88, 0.15 + c.t * 1.4);
        if (c.pop) { // the turret's flight
          const p = c.pop;
          if (!p.done) {
            p.t = Math.min(p.T, p.t + dt); const u = p.t / p.T;
            p.lift = p.vh * p.t - 75 * p.t * p.t; p.side = p.to * u; p.turn = p.end * u;
            if (dt > 0 && Math.random() < dt * 25) fx.plume(c.x + Math.sin(c.yaw) * p.side, c.y + c.info.pivY + p.lift, c.z + Math.cos(c.yaw) * p.side, 0.5, 0.5, 1, 2);
            if (u >= 1) { p.lift = p.rest; p.done = true; const sx = c.x + Math.sin(c.yaw) * p.side, sz = c.z + Math.cos(c.yaw) * p.side; fx.dust(sx, gy + 2, sz, 5, 0.5); fx.chunks(sx, gy + 2, sz, 2, 10, ['#6b5636', '#4d4036']); }
          }
          tl = p.lift; tt = p.turn; ts = p.side;
        }
        wreckFire(c, dt, c.x, y, c.z);
      } else if (c.style === 'thrown') { // flung through the air, tumbling, then it lands and lies there
        if (c.air >= 0 && c.vh !== null) {
          c.x += c.vx * dt; c.z += c.vz * dt; c.air += c.vh * dt; c.vh -= 110 * dt;
          if (c.air <= 0 && c.vh < 0) { c.air = 0; c.vh = null; c.vx *= 0.3; c.vz *= 0.3; if (dt > 0) fx.dust(c.x, gy + 1, c.z, 2.5, 0.35); }
        } else { c.x += c.vx * dt; c.z += c.vz * dt; c.vx *= Math.max(0, 1 - dt * 8); c.vz *= Math.max(0, 1 - dt * 8); }
        const fl = c.vh !== null ? Math.min(1, c.t * 2.2) : 1;
        y = gy + Math.max(0, c.air); pitch = c.back * HALF * fl; ch = c.ch;
        if (c.vh !== null && dt > 0 && Math.random() < dt * 14) fx.smoke(c.x, y + 3, c.z, 0.25, 0.3, 1);
      } else if (c.style === 'burn' || c.style === 'vapor') {
        const u = Math.min(1, c.t / 0.45); fall = c.fall * u * u; y = gy;
        if (c.style === 'burn') { ch = Math.min(0.9, c.t * 0.5); if (c.burn > 0 && dt > 0) { c.burn -= dt; fx.flames(c.x + rnd(-2, 2), gy + 2, c.z + rnd(-2, 2), dt * 14 * Math.min(1, c.burn), 0.55); if (Math.random() < dt * 5) fx.plume(c.x, gy + 5, c.z, 0.5, 0.45, 1, 3); } }
        else { ch = 0.75; if (c.t > 1.2) y -= (c.t - 1.2) * 2.5; if (dt > 0 && c.t < 3 && Math.random() < dt * 10) fx.motes(c.x, y + 3, c.z, 1, '#9fe8ff', 3); }
      } else { const u = Math.min(1, c.t / 0.45); fall = c.fall * u * u; y = gy; ch = 0.25; }
      if (c.t > c.life - 2) y -= (c.t - c.life + 2) * 3; // sinks away
      const tc = TEAM[c.side] || TEAM[0];
      if (c.skin) { // the soldier plays its death and lies there, then sinks away
        drawSkin(c, c.skin, { dead: true, bank: c.style === 'drop' ? c.bank : 0 }, c.x, y, c.z, c.s, tc, 0.7, 0, Math.min(0.95, Math.min(0.3, c.t * 0.05) + (c.style === 'fall' ? 0 : ch * 0.8)), dt);
        continue;
      }
      c.pool.put(c.x, y, c.z, yaw, c.s, c.ph, 0, 0, tc[0] * 0.7, tc[1] * 0.7, tc[2] * 0.7, 0, 0, fall, ch, 1e5, pitch, tl, tt, ts);
    }
  }

  // ---------------------------------------------------------------- buildings
  const rubble = [];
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
  // models with no team colour of their own get a banner in it (sim units from the middle, height)
  const BANNERS = { 'hum:quarry': [[16, 14, 13]], 'elf:quarry': [[16, 14, 13]], 'dwf:quarry': [[16, 14, 11]], 'elf:healingspring': [[12.5, 12.5, 12]], 'elf:thorngrove': [[19, -18, 13]],
    ...Object.fromEntries(['hum', 'elf', 'dwf', 'orc'].map(r => [r + ':trebuchet', [[-17, 9, 14]]])), 'elf:greenbowrange': [[16, -15, 13]] };
  // what a shore building stands on: the Age's painted quay and pier (pack a<age>-works), and the ship it builds moored there, in
  // its race's own model once that is in. null: that pack is still on its way
  const dockPools = (own, age, def, race, flip) => {
    const quay = bldModel('all', 'quay', null, age), pier = bldModel('all', 'pier', null, age); if (!quay || !pier) return null;
    const f = flip ? ':f' : '', m = moored(own, def), out = [pools.still.get('quay:' + age + f, () => ({ geo: bldGeometry(quay, null, { turn: flip }), mat: bldMaterial(quay) }))];
    if (hasPier(own)) out.push(pools.still.get('pier:' + age + f, () => ({ geo: bldGeometry(pier, null, { turn: flip, at: [PIER_X, 0, 0] }), mat: bldMaterial(pier) })));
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
      const sm = bldModel(race, own, key, age), dock = sm && dockPools(own, age, def, race, flip);
      const onTop = () => { if (own !== 'harbortower' || !sm.d.turret || sm.d.gun != null) return null; const t = [sm.d.turret[0], sm.d.turret[1] + 1.2, sm.d.turret[2]], gun = BLD.models.get('gear:ballista'); return gun ? bldExtra(gun, t, M.TURRET) : ballistaGeometry(t); }; // (its harbor ballista, like the castle's)
      if (dock) { const p = pools.still.get('sbd:' + sm.key + ':' + own + ':' + race + (flip ? ':f' : ''), () => ({ geo: bldGeometry(sm, onTop(), { at: [0, 1.2, 0] }), mat: bldMaterial(sm) })); p.also = p.dress ? dock.concat(p.dress) : dock; if (sm.d.smoke && !p.smoke) p.smoke = sm.d.smoke.map(q => [q[0], q[1] + 1.2, q[2]]); const D = dressOf(race, own, age); if (D) dressUp(p, D, age, race, pools.still, flip, 1.2); return p; }
      if (sm) return pools.still.get('sbm:' + sm.key + (flip ? ':f' : ''), () => ({ geo: bldGeometry(sm, quayGeometry(own, age, def, flip), { at: [0, 1.2, 0] }), mat: bldMaterial(sm) }));
      return pools.still.get('sb:' + own + ':' + age + ':' + race + (flip ? ':f' : ''), () => seaBuildingGeometry(own, age, race, def, flip));
    }
    const mdl = bldModel(race, own, key, age), D = dressOf(race, own, age); // (D: what makes it its own: dress-table.js)
    if (mdl) {
      const cw = CREW_AT[mdl.key] || CREW_AT[key], crew = cw && mdl.d.turret && HAS_TURRET.has(key) ? CREW[race] : null;
      const p = pools.still.get('bp:' + mdl.key + (D ? ':' + race + ':' + (own || 'hq') : WAR_KEYS.has(own) ? ':' + own : ''), () => { // a tower keeps its low-poly gun, standing on the model's top
        const gun = BLD.models.get('gear:ballista'); // (the real ballista on its post, turning as the turret; else the low-poly one)
        const t = crew && cw.gun === 'ballista' && age === 1 ? (gun ? bldExtra(gun, mdl.d.turret, M.TURRET) : ballistaGeometry(mdl.d.turret))
          : mdl.d.turret && mdl.d.gun == null && HAS_TURRET.has(key) && (!crew || cw.gun) ? turretGeometry(buildingGeometry(key, age, race, def), mdl.d.turret) : NAVY_KEYS.has(own) || WAR_KEYS.has(own) ? yardOf(own, age) : BANNERS[mdl.key] ? bannerGeometry(BANNERS[mdl.key]) : null;
        return { geo: bldGeometry(mdl, t, D && D.body), mat: bldMaterial(mdl) };
      });
      if (mdl.d.smoke && !p.smoke) p.smoke = D && D.body ? mdl.d.smoke.map(q => stoodAt(q, D.body)) : mdl.d.smoke; // chimney mouths (the bake finds them)
      if (key === 'trebuchet' && !mdl.d.turret) p.spin = true; // one piece from its wheels up: its crew heaves the whole engine round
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
  function bodyMouth(r, wi, h) {
    const T = r.ts, sk = T && T.sk, a = r.sa; if (!sk || !a) return null;
    const l = skinMouths(sk, wi, poseOf), m = l && l[pick(l.pts || (l.pts = l.map(q => q.p)), turn(r, wi), h)]; if (!m) return null;
    if (m.mdl !== sk) return onSkin(skinMouth(m, T.mo), T.m); // (on the beast he rides)
    const ac = a.ac && sk.pk.clips[a.ac] ? a.ac : sk.style.attack, ro = clipRows(sk.pk, ac, Math.max(a.atk, beatOf(sk.pk, ac))); // (the pose of this shot: he is on his way into it)
    return onSkin(skinMouth(m, ro), T.b);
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
  function unitShot(r, e) {
    const wi = e.wi || 0, sk = r.skin;
    startAttack(r, true, sk && ownBlow(sk, wi), wi); // (a shot: a dragoon fires its pistol)
    const m = unitMouth(r, wi, X(e.tx), Z(e.ty)); if (!m || m.kick) r.act = 1; // (only the gun that fires recoils)
    return m && m.at;
  }
  // a caster's lightning leaves the hand he holds out: he casts, and where that hand is (e: a spell's event, id: the caster)
  function castFrom(id, tx, ty) {
    const r = id != null ? objs.get(id) : null; if (!r || r.kind !== 'unit' || !r.o.weapons) return null;
    const wi = Math.max(0, r.o.weapons.findIndex(w => w.spell)); r.act = 1; startAttack(r, true, r.skin && ownBlow(r.skin, wi), wi);
    const m = unitMouth(r, wi, X(tx), Z(ty)); return m && m.at;
  }
  const shotFrom = new WeakMap(); // a shot in the air -> the same shot, but starting at its weapon's muzzle (the sim's start in the middle of whoever fires)
  function leaves(e, w, at) { // (events come in the order of the shots: the oldest of its fresh ones not placed yet)
    for (const p of game.projs) if (p.src && p.src.id === e.id && p.w.name === w.name && !shotFrom.has(p) && p.life > p.max - 0.2) { const sx = at[0] + S.W / 2, sy = at[2] + S.MID; shotFrom.set(p, Object.assign(Object.create(p), { sx, sy, a0: (at[1] - 5 - surf(sx, sy)) / ALT })); return; }
  }
  function drawBuildings(g, o, dt) {
    const seen = new Set();
    for (const b of g.buildings) {
      if (!b.alive || !o.seeable(b)) continue;
      seen.add(b.id);
      const def = bldDef(b), key = b.hq ? null : (def.base || b.key); // a race building is drawn from the Humanity building in its role (def.base), in its race's style
      let r = objs.get(b.id);
      if (!r) { r = { o: b, kind: 'bld', act: 0, aux: 0, hp: b.hp, fl: 0 }; objs.set(b.id, r); if (b.cons == null && b.hp >= b.maxHp && !r.quiet) { /* already standing (a new view) */ } }
      r.o = b; r.seen = true;
      const pool = bldPool(key, b.age, def, ownerRace(b, def), b.hq ? null : b.key, seaFlip(def, b.side, b.x, b.y)), yaw = bldYaw(def, b.side, b.x, b.y), x = X(b.x), z = Z(b.y), c = TEAM[b.side] || TEAM[0];
      const bs = bldScale(b, def), top = (pool.top || 20) * bs, gy = 0;
      r.pool = pool; if (lowFog && b.cons == null) lowFog.plot(x, z, 30 * bs, o.fxDt || 0);
      r.top = top; // (the overlay hangs this building's bars just over its model: api.top)
      if (b.weapons && b.weapons.length) layWeapons(r, b, pool, key, x, gy, z, yaw, bs, b.cons == null ? o.fxDt || 0 : 0);
      else if (def.ram) counter.lay(r, b, pool, x, gy, z, yaw, bs, o.fxDt || 0, g); // counter-artillery: on the shells coming in
      r.act = Math.max(0, r.act - dt * 2.5);
      if (b.hp < r.hp - 0.5) r.fl = 0.5; r.hp = b.hp; r.fl = Math.max(0, r.fl - dt * 5);
      // health as drawn: a building site starts at 15% and fills up as it is built (sim placeBuilding), so it is measured against
      // what it should have by now; before, every site was charred, smoking and on fire until it was two thirds up
      const hf = b.hp / (b.maxHp * (b.cons != null ? Math.min(1, 0.15 + 0.85 * b.cons) : 1)), ch = hf < 0.5 ? (0.5 - hf) * 0.9 : 0;
      const cut = b.cons != null ? Math.max(0.5, top * b.cons) : 1e5;
      pool.put(x, gy, z, pool.spin ? yaw + r.aux : yaw, bs, clock * 3, 0, r.act, c[0], c[1], c[2], r.fl, pool.spin ? 0 : r.aux, 0, ch, cut / bs);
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
            drawSkin(m, sk, { moving: false }, px, gy + (a[1] + (dy || 0)) * bs, pz, 1, c, 1, r.fl, ch, dt);
          });
        } else if (cr.tur) cr.tur().put(x, gy, z, yaw, bs, clock * 3, 0, r.act, c[0], c[1], c[2], r.fl, r.crewAux || 0, 0, ch, cut / bs);
      }
      if (b.cons != null) {
        const sz = b.hq ? 2.2 : def.cat === 'wall' ? 0.8 : bs;
        scaffold.put(x, 0, z, yaw, sz, 0, 0, 0, c[0], c[1], c[2], 0, 0, 0, 0, Math.min((top * b.cons + 9) / bs, 1e5));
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
      // a fresh rubble heap under it is cleared away
      for (let i = rubble.length - 1; i >= 0; i--) if (Math.abs(rubble[i].sx - b.x) < 8 && Math.abs(rubble[i].sy - b.y) < 8) rubble.splice(i, 1);
    }
    // remembered enemy buildings, as last seen (the fog shades them)
    if (g.fog && g.seen && g.seen[ME]) for (const [id, mm] of g.seen[ME]) {
      if (seen.has(id)) continue;
      const def = mm.hq ? { cat: 'hq' } : (mm.def || S.BUILDINGS[mm.key] || {}), c = TEAM[1 - ME];
      bldPool(mm.hq ? null : (def.base || mm.key), mm.age, def, ownerRace({ side: 1 - ME, pl: mm.pl }, def), mm.hq ? null : mm.key, seaFlip(def, 1 - ME, mm.x, mm.y)).put(X(mm.x), 0, Z(mm.y), bldYaw(def, 1 - ME, mm.x, mm.y), bldScale(mm, def), 0, 0, 0, c[0], c[1], c[2], 0, 0, 0, 0.3, 1e5);
    }
    drawGhost(g, o);
    for (const [id, r] of objs) {
      if (r.kind !== 'bld' || seen.has(id)) continue;
      objs.delete(id);
      if (r.o.alive === false && r.seen) fallDown(r);
    }
    for (let i = rubble.length - 1; i >= 0; i--) {
      const q = rubble[i]; q.t += dt;
      if (q.fall) { const u = Math.min(1, q.t / 1.1); q.src.put(q.x, -u * u * q.top * 0.5, q.z, q.yaw, q.bs || 1, 0, 0, 0, q.c[0], q.c[1], q.c[2], 0, q.aux, q.lean * u * u, 0.6, q.top * (1 - u * 0.95) / (q.bs || 1), q.tip * u * u); /* (it leans as it goes down) */ if (u >= 1) q.fall = false; if (Math.random() < dt * 30 && u < 1) fx.dust(q.x + rnd(-q.R, q.R), rnd(2, q.top * (1 - u)), q.z + rnd(-q.R, q.R), 6, 0.55); }
      q.pool.put(q.x, 0, q.z, q.yaw, q.s, 0, 0, 0, 1, 1, 1, 0, 0, 0, Math.max(0, 0.5 - q.t * 0.01), 1e5);
      if (q.t < 12 && Math.random() < dt * 2) fx.smoke(q.x + rnd(-q.R, q.R) * 0.5, 3, q.z + rnd(-q.R, q.R) * 0.5, 1.2, 0.4, 1);
      if (q.burn > 0 && dt > 0) { q.burn -= dt; const f = Math.min(1, q.burn / 3); fx.flames(q.x + rnd(-q.R, q.R) * 0.5, 2, q.z + rnd(-q.R, q.R) * 0.5, dt * 16 * f, 0.9 + 0.3 * f); if (Math.random() < dt * 6) fx.plume(q.x + rnd(-q.R, q.R) * 0.4, 5, q.z + rnd(-q.R, q.R) * 0.4, q.R / 12, 0.55, 1, 6); } // the ruin burns a while
    }
  }
  // The building being placed (GEP 2026-12-21: "show the building model on the cursor"): its own model, see-through, on the spot
  // the panel's ghost locks on to (o.place.at), as big as it will stand; glowing faintly where it fits, dark where it does not.
  const ghostMat = src => {
    const m = src.clone(); if (src.userData.page) usesPage(m, src.userData.page);
    m.transparent = true; m.side = THREE.FrontSide; m.opacity = 0.72; // (its outside only, and that hiding its far side: not its insides through its roof)
    if (src.opacityNode) { m.opacityNode = src.opacityNode.mul(0.72); m.alphaTest = 0.05; }
    return m;
  };
  function drawGhost(g, o) {
    const pl = o.place, def = pl && pl.key && S.BUILDINGS[pl.key];
    if (!pl || !pl.ats || !def || def.cat === 'mine') return;
    const who = { side: ME, pl: MEP }, c = TEAM[ME] || TEAM[0], bs = bldScale(null, def);
    for (const at of pl.ats) {
      const src = bldPool(def.base || pl.key, def.age, def, ownerRace(who, def), pl.key, seaFlip(def, ME, at.x, at.y));
      const gp = pools.ghost.get(src.key, () => ({ geo: src.src, mat: ghostMat(src.mat) }));
      gp.also = src.also && src.also.map(q => pools.ghost.get(q.key, () => ({ geo: q.src, mat: ghostMat(q.mat), o: { order: -1 } }))); // (its dock first)
      gp.put(X(at.x), 0, Z(at.y), bldYaw(def, ME, at.x, at.y), bs, 0, 0, 0, c[0], c[1], c[2], at.ok ? 0.1 + 0.08 * Math.sin(clock * 4) : 0, 0, 0, at.ok ? 0 : 0.7, 1e5);
    }
  }
  function fallDown(r) {
    const b = r.o, def = bldDef(b), x = X(b.x), z = Z(b.y), src = bldPool(b.hq ? null : (def.base || b.key), b.age, def, ownerRace(b, def), b.hq ? null : b.key, seaFlip(def, b.side, b.x, b.y)), bs = bldScale(b, def), R = b.hq ? 30 : def.cat === 'wall' ? 8 : 14 * bs;
    if (def.cat === 'mine') return;
    const wall = def.cat === 'wall';
    rubble.push({ pool: pools.still.get('rubble:' + b.age + (b.hq ? 'b' : ''), () => rubbleGeometry(b.age, !!b.hq)), src, x, z, sx: b.x, sy: b.y, yaw: bldYaw(def, b.side, b.x, b.y) + (src.spin ? r.aux : 0), s: b.hq ? 1.6 : wall ? 0.6 : bs, bs, t: 0, fall: true, top: (src.top || 20) * bs, aux: src.spin ? 0 : r.aux, R, c: TEAM[b.side] || TEAM[0],
      lean: rnd(-0.16, 0.16), tip: rnd(-0.12, 0.12), burn: wall ? 0 : rnd(4, 9) * (b.hq ? 1.6 : 1) });
    if (rubble.length > 160) rubble.shift();
    fx.blast(x, 6, z, b.hq ? 4 : wall ? 1 : 2, { cols: ['#8f877a', '#6b5636', '#a39c8d', '#4d4a42'], style: b.age <= 2 ? 'powder' : 'he' });
    if (!wall) { // beams, stones and panels thrown out, and a cloud of dust rolling from its foot
      fx.chunks(x, (src.top || 20) * bs * 0.6, z, b.hq ? 9 : 5, 30, ['#8f877a', '#6b5636', '#a39c8d', '#4d4a42'], { size: b.hq ? 2.4 : 1.8, smoke: true, life: 2.2 });
      for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; fx.dust(x + Math.cos(a) * R * 0.8, 3, z + Math.sin(a) * R * 0.8, R * 0.6, 0.6); }
    }
    world.mark(b.x, b.y, R * 1.6, 'scorch'); if (!wall) world.wreck(b.x, b.y, R * 1.5, 300);
  }

  // ---------------------------------------------------------------- shots in flight
  // how wide and how far a shot parts the low fog on its way (mist.js)
  const SHOT_FOG = { arrow: [5, 0.5], bolt: [5.5, 0.65], ball: [7, 0.9], shell: [7.5, 1], rocket: [7.5, 1], plasma: [8.5, 1.1] };
  // where a shot in the air is drawn, as a function of how far it has flown (0..1): in the world, y up
  function flightOf(p) {
    const kind = p.w.proj, d = Math.hypot(p.tx - p.sx, p.ty - p.sy); let arc = 0;
    if (kind === 'shell' && p.w.minRange) arc = S.shellLob ? S.shellLob(p.w, d).h : d * 0.25;
    else if (kind === 'shell' || kind === 'ball') arc = d * 0.04;
    else if (kind === 'arrow') arc = d * 0.16; else if (kind === 'bolt') arc = d * 0.06;
    const bomb = kind === 'bomb'; // it leaves the bomber at the bomber's own speed, loses it to the air, and falls faster and faster
    return q => { const f = bomb ? 1 - Math.pow(1 - q, 2.8) : q, x = p.sx + (p.tx - p.sx) * f, y = p.sy + (p.ty - p.sy) * f, h0 = (p.a0 || 0) * ALT + surf(p.sx, p.sy) + 5, h1 = (p.a1 || 0) * ALT + surf(p.tx, p.ty) + 4 + (p.w.minRange || bomb || p.block || p.miss ? 0 : chest(p.target)); return [X(x), h0 + (h1 - h0) * (bomb ? q * q : q) + arc * 4 * q * (1 - q), Z(y)]; };
  }
  // counter-artillery (counterfire.js): a shell is met where it is drawn
  const counter = createCounterfire({ S, fx, RAMP, beam, path: p => flightOf(shotFrom.get(p) || p), at: pivotOf, gun: gunOn, fog: () => lowFog });
  // A small smoke trail behind every artillery shell (GEP 2026-12-24), a little thicker for the big guns: short streaks end to
  // end along the arc it has flown since the last frame, so the line is whole at any frame rate and game speed. A stone thrown
  // by an engine (Age 1) has no powder in it: it keeps its few loose puffs of dust.
  const smoked = new WeakMap(); // the shell -> how far along its flight (0..1) its trail is laid
  function shellTrail(q, p, t, pos) {
    const from = smoked.has(q) ? smoked.get(q) : t < 0.12 ? 0 : t, a = pos(from), b = pos(t); // (it comes out of the fog of war: from there on)
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz), gap = Math.max(6 / fx.thin, L / 30), n = Math.floor((L - 3) / gap); // (3: clear of the shell itself)
    if (n < 1) { if (!smoked.has(q)) smoked.set(q, from); return; }
    // (no thicker on the screen where the arc comes up close to the camera than down on the ground)
    const near = clamp(Math.hypot(b[0] - camera.position.x, b[1] - camera.position.y, b[2] - camera.position.z) / cam.dist, 0.3, 1), sz = clamp((p.w.splash || 0) / 45, 1, 1.45) * near, step = (t - from) * gap / L;
    for (let i = 0; i < n; i++) { const c = pos(from + step * (i + 0.5)); fx.streak(c[0], c[1], c[2], dx / L, dy / L, dz / L, gap, sz); }
    smoked.set(q, from + step * n);
  }
  function drawProjs(g, o) {
    for (const q of g.projs) {
      const p = shotFrom.get(q) || q; if (!p.w) continue;
      const kind = p.w.proj, t = clamp(1 - p.life / p.max, 0, 1);
      if (!kind || kind === 'beam' || kind === 'bullet') continue; // (a bullet: its tracer flies from the 'fire' event)
      if (g.fog && !o.seeable({ side: p.side, x: p.sx + (p.tx - p.sx) * t, y: p.sy + (p.ty - p.sy) * t, kind: 'proj' })) { smoked.delete(q); continue; }
      const d = Math.hypot(p.tx - p.sx, p.ty - p.sy);
      if (kind === 'torpedo') { // runs just under the surface, a line of foam behind it
        const qx = p.sx + (p.tx - p.sx) * t, qy = p.sy + (p.ty - p.sy) * t, dx = p.tx - p.sx, dz = p.ty - p.sy;
        projPool('torpedo').put(X(qx), world.water - 0.5, Z(qy), Math.atan2(dx, dz), 1, 0, 0, 0, 1, 1, 1, 0, 0, 1, 0, 1e5);
        if (o.fxDt > 0 && Math.random() < 0.8) fx.foam(X(qx) - dx / (d || 1) * 3, world.water + 0.2, Z(qy) - dz / (d || 1) * 3, 0.9, 0.55);
        continue;
      }
      const bomb = kind === 'bomb', pos = flightOf(p);
      const a = pos(t), b = pos(Math.min(1, t + 0.02));
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1;
      const th = Math.acos(clamp(dy / L, -1, 1)), yw = Math.atan2(dx, dz);
      const key = kind === 'shell' && !p.w.minRange && (p.att && p.att.age === 1) ? 'ball' : kind === 'arrow' && /javelin/i.test(p.w.name || '') ? 'javelin' : PROJ[kind] ? kind : 'shell';
      projPool(key).put(a[0], a[1], a[2], yw, bomb ? clamp((p.w.splash || 0) / 18, 1.6, 3.2) : 1, 0, 0, 0, 1, 1, 1, 0, 0, th / HALF, 0, 1e5);
      if (!(o.fxDt > 0)) continue;
      const wake = lowFog && SHOT_FOG[kind]; if (wake) { const c = pos(Math.max(0, t - o.fxDt / p.max)), g0 = surf(p.sx + (p.tx - p.sx) * t, p.sy + (p.ty - p.sy) * t); lowFog.furrow(c[0], c[2], a[0], a[2], wake[0], wake[1], c[1] - g0, a[1] - g0); } // it tears the low fog open where it flies through it
      const bx = a[0] - dx / L * 4, by = a[1] - dy / L * 4, bz = a[2] - dz / L * 4;
      if (kind === 'rocket' || kind === 'plasma') { // fire at its tail, a line of smoke behind it: puffs a few paces apart, however fast it flies
        const go = Math.min(t * d, d / p.max * o.fxDt), n = Math.min(16, Math.floor(go / 2.8 + Math.random()));
        for (let i = 0; i < n; i++) { const w = (i + Math.random()) / n * go, qx = bx - dx / L * w, qy = by - dy / L * w, qz = bz - dz / L * w; if (kind === 'rocket') fx.trail(qx, qy, qz, -dx / L * 14, -dy / L * 14, -dz / L * 14, 1.1); else fx.trail(qx, qy, qz, 0, 0, 0, 1.3, [0.42, 0.56, 0.8], RAMP.plasma); }
      } else if (kind === 'shell' && p.w.minRange && !(p.att && p.att.age === 1)) shellTrail(q, p, t, pos);
      else if (((kind === 'shell' && p.w.minRange) || bomb) && Math.random() < o.fxDt * 24) fx.smoke(bx, by, bz, 0.35, 0.45);
    }
  }
  // ICBMs, orbital lances, plasma salvos
  const strikeMarks = [];
  const icbms = new Map(); // an ICBM on its way -> where it was drawn last (the interceptors that go up at it: 'intercept')
  function drawStrikes(g, o) {
    frameN++; icbms.clear();
    for (const k of g.strikes || []) {
      if (!k.alive) continue;
      const f = Math.min(1, k.t / k.flight), ring = k.side !== ME || o.ownStrikes !== false; // (the ring it can hit: always for an enemy's, a warning; for your side's while a strike building is selected)
      if (k.kind === 'icbm' && S.icbmPos) {
        const p = S.icbmPos(k, f), q = S.icbmPos(k, Math.min(1, f + 0.01)), a = [X(p.x), p.h + f * world.hS(k.tx, k.ty), Z(p.y)], b = [X(q.x), q.h, Z(q.y)];
        const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1;
        icbms.set(k.id, a); projPool('icbm').put(a[0], a[1], a[2], Math.atan2(dx, dz), 1.4, 0, 0, 0, 1, 1, 1, 0, 0, Math.acos(clamp(dy / L, -1, 1)) / HALF, 0, 1e5);
        for (let n = o.fxDt * 90, q = 0; n > 0; n--, q++) { if (n < 1 && Math.random() > n) break; const w = 22 + q * 5; fx.trail(a[0] - dx / L * w, a[1] - dy / L * w, a[2] - dz / L * w, -dx / L * 40, -dy / L * 40, -dz / L * 40, 3.4, null, RAMP.fire, 2.4); } // a tongue of fire and a thick white column behind it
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
    const glide = Math.min(1, (clock - stepAt) / stepGap) / 30, sp = (k.w && k.w.splash) || 70, live = o.fxDt > 0;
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
    if (wet) { fx.splash(x, y, z, Math.min(3, k)); for (let i = 0; i < 6; i++) fx.steam(x + rnd(-r, r) * 0.4, y, z + rnd(-r, r) * 0.4, 2.2, 0.5); }
    else fx.blast(x, y, z, k, { style: 'plasma', flash: '#bfe6ff', light: true });
    // the flash: a dome of white-hot light swelling over the spot, and the pillar: a column of light standing up out of it
    // and thinning as it rises (streaks along the up axis: one unbroken column)
    fx.emit({ x, y: y + r * 0.3, z, life: 0.32, s0: r * 1.1, s1: r * 1.7, c0: V_HOT, c1: V_PL, a0: 0.95, a1: 0, spin: 0 }, false);
    const e2 = camera.matrixWorldInverse.elements, up = Math.hypot(e2[4], e2[5]) || 1; // (how long a stretch of the up axis looks)
    for (const [w0, w1, h, life, c0, c1, a0] of [[r * 0.6, r * 0.25, 300, 0.75, V_PL, V_PL2, 0.5], [r * 0.26, r * 0.08, 340, 0.55, V_HOT, V_PL, 0.95]]) {
      fx.emit({ x, y: y + h * 0.42, z, vy: 1e-3, drag: 0, life, s0: w0, s1: w1, c0, c1, a0, a1: 0, spin: 0, str: 1.01 + h * up / w0 }, false);
    }
    fx.ring(x, y, z, r * 0.3, r * 2.3, 0.6, 0.55, '#9fdcff', true);
    const gy = y + 0.4;
    for (let i = 0; i < 30; i++) { const a = rnd(0, TAU), s = rnd(40, 150); fx.emit({ x: x + Math.cos(a) * r * 0.3, y: y + 10, z: z + Math.sin(a) * r * 0.3, vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: rnd(90, 230), grav: 300, gy, drag: 0.2, life: rnd(0.8, 1.5), s0: rnd(2, 3.6), s1: 1, c0: [1, 1, 1], c1: V_PL, a0: 1, a1: 0.3, str: 1.6 }); }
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
  function lance(x, z, y0 = 0) {
    const mt = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }); mt.fog = false;
    const face = abs(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld)))); mt.colorNode = vec4(mix(vec3(0.2, 0.55, 1), vec3(0.95, 0.99, 1), smoothstep(0.45, 0.8, face)), smoothstep(0, 0.75, face)); // a white core in a blue sheath, soft at its sides
    const m = new THREE.Mesh(beamGeo, mt);
    m.position.set(x, (900 + y0) / 2, z); m.scale.set(13, 900 - y0, 13); OV.add(m); beams.push({ m, age: 0, life: 0.7 });
  }
  function drawDomes(g, o, dt) {
    veils.begin();
    for (const b of g.buildings) {
      const d = b.alive && b.cons == null && b.def; if (!d || !(d.shield || d.ward) || !(b.shMax > 0) || !o.seeable(b)) continue; // (no dome over a generator still being built)
      veils.put(b.id, X(b.x), Z(b.y), d.shield ? d.shield.radius : d.ward.r, clamp(b.sh / b.shMax, 0, 1));
    }
    for (const u of g.units) { // the Cathedral colossus' own veil walks with him (GEP 2026-12-25)
      const d = u.def.shield; if (!d || !(u.shMax > 0) || !u.alive || !o.seeable(u)) continue;
      const [ux, uy] = drawnAt(u); veils.put(u.id, X(ux), Z(uy), d.radius, clamp(u.sh / u.shMax, 0, 1), d.mid, world.hU(ux, uy));
    }
    for (const u of g.units) { // a healer's barrier (gold) or a mage's ward (blue) round a unit
      if (!(u.wardT > g.t) || !(u.ward > 0) || !u.alive || !o.seeable(u)) continue;
      const r = objs.get(u.id); if (!r) continue;
      const [ux, uy] = drawnAt(u), R = Math.max(7.5, (u.r || 5) * 1.25), y = u.fly ? r.alt || 0 : u.sea ? world.water + 2 : world.hU(ux, uy) + R * 0.55;
      veils.bubble(X(ux), y, Z(uy), R, clamp(u.ward / (u.wardMax || u.ward), 0, 1) * Math.min(1, (u.wardT - g.t) * 3), u.wardK === 1);
    }
    veils.end(dt);
  }
  // a dome breaks: every tile flares red and drops out, splinters of light rain down where it stood
  function veilBreak(id, at) {
    veils.flare(id, 1, true); if (!veils.get(id)) return;
    for (let i = 0; i < 46; i++) { const p = veils.spot(id); fx.emit({ x: p[0], y: p[1], z: p[2], vx: rnd(-14, 14), vy: rnd(-4, 22), vz: rnd(-14, 14), grav: 70, gy: 0.5, drag: 0.4, life: rnd(0.7, 1.5), s0: rnd(1.8, 3.4), s1: 0.6, c0: [1, 0.62, 0.35], c1: [1, 0.2, 0.08], a0: 1, a1: 0.1, str: 2.2 }); }
    for (let i = 0; i < 7; i++) { const p = veils.spot(id); fx.crackle(p[0], p[1], p[2], rnd(16, 30), 2, RAMP.fire); }
    if (at) { fx.light(at[0], at[1] + 10, at[2], '#ff9a6a', 3, 260, 0.5); fx.addShake(0.4, at[0], at[1], at[2]); }
  }

  // ---------------------------------------------------------------- how far a defense fires (ui.js reachRings)
  // A line on the ground round it, laid over hills and hollows, about as wide on screen at any zoom, with a faint band inside it.
  // Gold: ground targets; blue: aircraft; both by turns: a weapon that fires at both. The inner circle of artillery (too close
  // to fire) is a thin broken line.
  const REACH_N = 240, REACH_C = { ground: new THREE.Color('#ffc94f'), air: new THREE.Color('#5fb4ff') }, reaches = []; let reachN = 0;
  function reachMesh() {
    const n = REACH_N + 1, geo = new THREE.BufferGeometry(), idx = [];
    for (const k of [['position', 3], ['rc', 4]]) geo.setAttribute(k[0], new THREE.BufferAttribute(new Float32Array(n * 6 * k[1]), k[1]).setUsage(THREE.DynamicDrawUsage));
    for (let i = 0; i < REACH_N; i++) for (const b of [0, 2, 4]) { const p = i * 6 + b; idx.push(p, p + 1, p + 6, p + 6, p + 1, p + 7); } // three bands: the glow, the line, the inner circle
    geo.setIndex(idx); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const mt = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false }); mt.fog = false; mt.colorNode = attribute('rc', 'vec4');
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
    if (g.mode === 'match' && o.land) {
      const L = o.land, busy = !!o.place, wall = busy && o.place.key && (S.BUILDINGS[o.place.key] || {}).cat === 'wall', n = Math.max(1, Math.round((L.y1 - L.y0) / 20));
      for (const lx of L.fx != null && L.fx !== L.x ? [L.x, L.fx] : [L.x]) for (let i = 0; i < n; i++) {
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
    if (t.fly) return (objs.get(t.id) || {}).alt || S.altOf(t) * ALT;
    return t.kind === 'building' ? world.hU(t.x, t.y) + 9 : t.sea ? world.water + 4 : world.hU(t.x, t.y) + (t.cls === 'arm' ? 7 : t.cls === 'cav' ? 10 : 6) + chest(t);
  }
  function onEvent(e, see) {
    if (!e || !game) return;
    world.onEvent(e, see);
    const vis = !see || e.x == null || see(e);
    if (sfx) sfx.event(e, vis, e.id != null ? (objs.get(e.id) || {}).o || null : null);
    switch (e.k) {
      case 'fire': {
        const r = objs.get(e.id), bld = r && r.kind === 'bld', from = bld ? bldShot(r, e) : r ? unitShot(r, e) : null; // where the shot leaves from: the muzzle of the weapon that fires, laid on its target
        if (bld) r.muz = from;
        if (from && e.proj !== 'bullet' && e.proj !== 'beam') leaves(e, r.o.weapons[e.wi || 0], from);
        if (!vis) break;
        const sh = r && r.o, fly = sh && sh.fly, y0 = from ? from[1] : fly ? r.alt : sh && sh.sea ? world.water + 4 : world.hU(e.x, e.y) + (sh && sh.kind === 'building' ? 14 : 7);
        const dx = from ? X(e.tx) - from[0] : e.tx - e.x, dy = from ? Z(e.ty) - from[2] : e.ty - e.y, L = Math.hypot(dx, dy) || 1, ux = dx / L, uz = dy / L;
        const len = sh && (sh.cls === 'arm' || sh.cls === 'veh') && !fly ? (sh.r || 8) + 3 : 8, mx = from ? from[0] : X(e.x) + ux * len, mz = from ? from[2] : Z(e.y) + uz * len, age = sh ? sh.age || (sh.def && sh.def.age) || 1 : 1;
        const ty = e.proj === 'beam' || e.proj === 'bullet' || e.type === 'energy' ? (objs.get(e.id) && targetY(e)) || world.hU(e.tx, e.ty) + 5.5 : y0, rise = clamp((ty - y0) / L, -1.2, 1.2);
        if (lowFog) { // the breath of the muzzle, and the way of a bullet or a beam, in the low fog (what flies slower: drawProjs)
          const g0 = world.hU(e.x, e.y), h0 = y0 - g0, ray = e.proj === 'beam' || e.type === 'energy', gun = e.proj === 'shell' || e.proj === 'rocket' || e.proj === 'flak' || e.proj === 'plasma';
          if (h0 < 18 && (ray || gun || e.proj === 'bullet')) { const q = gun ? (e.big ? 22 : 15) : e.big ? 10 : 7.5; lowFog.shove(mx + ux * q * 0.45, mz + uz * q * 0.45, q, gun ? 1.05 : 0.65); }
          if (ray || e.proj === 'bullet') lowFog.furrow(mx, mz, X(e.tx), Z(e.ty), ray ? (e.big ? 8.5 : 6) : e.big ? 6 : 5, ray ? 1.05 : e.big ? 0.65 : 0.5, h0, ty - world.hU(e.tx, e.ty));
        }
        if (e.proj === 'beam' || e.type === 'energy') {
          const c = e.type === 'aa' ? '#7fd8ff' : '#ff5a3a', rp = e.type === 'aa' ? RAMP.plasma : RAMP.fire;
          beam(mx, y0, mz, X(e.tx), ty, Z(e.ty), c, e.big ? 3 : 1.8);
          fx.muzzle(mx, y0, mz, ux, uz, e.big ? 1.4 : 0.8, false, rise, rp, false);
          fx.strike(X(e.tx), ty, Z(e.ty), 'ping', e.big ? 9 : 5, rp); fx.flash(X(e.tx), ty, Z(e.ty), c, e.big ? 9 : 6, 0.12);
        } else if (e.proj === 'bullet' || e.proj === 'shell' || e.proj === 'rocket' || e.proj === 'flak') {
          if (bld && from && r.tf.pool.spin) fx.dust(X(e.x), world.hU(e.x, e.y) + 1, Z(e.y), 1.3, 0.4); // (a trebuchet: no powder in it)
          else fx.muzzle(mx, y0, mz, ux, uz, e.big || e.proj === 'shell' ? 2.2 : 1, age <= 2, e.proj === 'bullet' ? rise : e.proj === 'flak' ? 0.8 : from && r.o.weapons[e.wi || 0].minRange ? 1.1 : 0.06);
          if (e.proj === 'bullet') { // its tracer, there when the sim says it lands
            let T = L / 900; for (let i = game.projs.length - 1; i >= 0; i--) { const p = game.projs[i]; if (p.src && p.src.id === e.id && p.w.proj === 'bullet') { T = p.life; break; } }
            const k = 1 / (T = Math.max(0.05, T)); fx.dart(mx, y0, mz, (X(e.tx) - mx) * k, (ty - y0) * k, (Z(e.ty) - mz) * k, T, e.big ? 11 : 7.5, age <= 2 ? RAMP.powder : RAMP.fire);
          }
        }
        break;
      }
      case 'ram': counter.ram(e, objs.get(e.id), vis); break; // counter-artillery fires at a shell (GEP 2026-12-24) ...
      case 'shellkill': if (vis) counter.kill(e); break; // ... and hits it
      case 'swing': { const r = objs.get(e.id); if (r) { r.act = 1; startAttack(r); } break; }
      case 'torpkill': if (vis && e.x != null) { fx.splash(X(e.x), world.water, Z(e.y), 1.3); fx.foam(X(e.x), world.water + 0.1, Z(e.y), 5, 0.7); fx.flash(X(e.x), world.water + 1, Z(e.y), '#ffe2a0', 4, 0.1); if (lowFog) lowFog.blast(X(e.x), Z(e.y), 14); } break; // a support ship stopped a torpedo
      case 'launch': if (vis && e.x != null) fx.smoke(X(e.x), world.water + 5, Z(e.y), 0.5, 0.35, 1); break; // an aircraft off a carrier's deck
      case 'hit': {
        hitKnock(e); // the shove (hits: knock)
        if (!vis || e.x == null) break;
        if (e.block === 'shoal') { fx.splash(X(e.x), world.water, Z(e.y), 1); fx.foam(X(e.x), world.water + 0.1, Z(e.y), 6, 0.8); if (lowFog) lowFog.blast(X(e.x), Z(e.y), 14); break; } // a torpedo run aground on the shallows
        if (lowFog && !e.a) { // every blow and every shot that lands stirs the low fog there, the heavy ones more
          const big = e.type === 'torp' || e.proj === 'shell' || e.proj === 'rocket' || e.proj === 'ball' || e.proj === 'plasma' || (e.proj === 'beam' && e.dmg > 300), k = clamp(Math.sqrt((e.dmg || 60) / 300), 0.7, 1.7);
          lowFog.shove(X(e.x), Z(e.y), e.melee ? 8 : big ? 12 * k : 6.5, e.melee ? 0.8 : big ? 1 : 0.55);
        }
        if (e.cls === 'ship' || e.cls === 'sub') { // a hit on a hull: at the waterline
          if (Math.random() < 0.6) { const y = world.water + 2; if (e.type === 'torp') fx.splash(X(e.x), world.water, Z(e.y), 1); else if (e.type === 'pen' || e.type === 'blast' || e.type === 'energy') { fx.strike(X(e.x), y + 1, Z(e.y), 'metal', 9, e.type === 'energy' ? RAMP.plasma : RAMP.fire); fx.spark(X(e.x), y + 1, Z(e.y), 3, 26); fx.smoke(X(e.x), y + 2, Z(e.y), 0.6, 0.4, 1); } else fx.spark(X(e.x), y + 1, Z(e.y), 2, 20, '#ffeec4'); }
          break;
        }
        // a melee blow landing (the swing's impact frame lines up with the hit): steel on armour strikes a few sparks, a blow
        // on cloth or hide a small puff, at chest height (a rider's higher)
        if (e.melee) {
          if (e.a || Math.random() > 0.6) break;
          const y = world.hU(e.x, e.y) + (e.cls === 'cav' ? 12 : 7.5), x = X(e.x) + rnd(-1.5, 1.5), z = Z(e.y) + rnd(-1.5, 1.5);
          if (e.deflect || e.cls === 'hinf' || e.cls === 'cav' || e.cls === 'arm' || e.cls === 'veh') { fx.strike(x, y, z, 'ping', 4.2); fx.spark(x, y, z, 2, 22, '#ffeec4'); }
          else fx.strike(x, y, z, 'flesh', 2.6);
          break;
        }
        // a shot landing: on the side it came from, at the hull's or the chest's height (an aircraft where it flies)
        const tr = e.id != null ? objs.get(e.id) : null, tu = tr && tr.o, armour = e.cls === 'arm' || e.cls === 'veh' || e.cls === 'str';
        const rr = (tu && tu.r) || (armour ? 10 : 4); let ox = 0, oz = 0;
        if (e.sx != null) { const dx = e.sx - e.x, dy = e.sy - e.y, L = Math.hypot(dx, dy) || 1; ox = dx / L * rr * 0.7; oz = dy / L * rr * 0.7; }
        const x = X(e.x) + ox, z = Z(e.y) + oz, y = e.a ? (tr && tr.alt) || world.hS(e.x, e.y) + e.a * ALT : world.hU(e.x, e.y) + (armour ? 6 : e.cls === 'cav' ? 10 : 6) + chest(tu) * rnd(0.6, 1.4);
        const heavy = e.proj === 'shell' || e.proj === 'rocket' || e.proj === 'ball' || e.proj === 'plasma' || e.proj === 'vesper' || (e.proj === 'beam' && e.dmg > 300) || (e.proj === 'bolt' && armour);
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
        if (e.x != null && e.type !== 'aa') blastKnock(e); // (who stands round it is shoved; who dies in it is thrown)
        if (!vis || e.x == null) break;
        const x = X(e.x), z = Z(e.y), y = surf(e.x, e.y);
        if (e.type === 'aa') { // a flak burst: a small fireball and a puff of black smoke in the air, splinters
          fx.airburst(x, y + 40, z, clamp((e.r || 14) / 14, 0.7, 1.8)); break;
        }
        if (e.type === 'pierce') { fx.dust(x, y + 1, z, 2, 0.4); break; }
        // as big as the ground it covers (sim BLAST_K: 10% wider every Age), and a bit more or less by how hard it hits; a bomb of
        // a stick is never drawn smaller than its blast, so neighbours in the line meet. The base strikes keep their own size.
        const base = !e.proj || e.proj === 'vesper', k = Math.min(12, clamp((e.r || 14) / 14, 0.6, base ? 4 : 8) * clamp(Math.sqrt((e.dmg || 100) / 200), e.proj === 'bomb' ? 1 : 0.6, 1.6));
        const tw = world.map ? TR.typeAt(world.map, e.x, e.y) : TR.OPEN, wet = tw === TR.WATER || tw === TR.DEEP || tw === TR.SEA || tw === TR.FORD;
        if (e.proj === 'vesper') { vesperBurst(e, x, wet ? Math.max(y, world.water) : y, z, k, wet); break; } // a Vesper bolt (seen by both sides, like every strike)
        if (wet) { fx.splash(x, Math.max(y, world.water), z, Math.min(2.5, k)); if (lowFog) lowFog.blast(x, z, 22 * k); break; }
        // the look by Age and weapon: black powder before World War, blue-white for Techgothic energy, napalm for fire (a plasma
        // gun that sets cover alight still bursts blue-white)
        const age = sideAge(e.side), pl = e.proj === 'plasma', style = e.type === 'energy' || pl ? 'plasma' : age <= 2 ? 'powder' : 'he', fire = e.burn && !pl;
        // the ICBM (a base strike of its own; 'blast', no proj): the biggest explosion there is, as wide as the ring it was
        // announced with, its cloud climbing over it. (With the bombs growing every Age, it had become smaller than theirs.)
        if (!e.proj && e.type === 'blast' && (e.r || 0) >= 90) {
          fx.blast(x, y, z, Math.min(15, e.r / 14 * 1.7), { style: 'he' });
          fx.blast(x, y + e.r * 0.62, z, 6, { style: 'he', air: true }); fx.blast(x + rnd(-14, 14), y + e.r * 0.95, z, 8, { style: 'he', air: true });
          fx.ring(x, y + 0.4, z, e.r * 0.6, e.r * 3.4, 0.9, 0.3, '#c9b48a'); fx.flash(x, y + 20, z, '#fff1d0', e.r * 2.2, 0.16); fx.addShake(2, x, y, z);
          break;
        }
        fx.blast(x, y, z, k, { burn: fire, style: fire ? null : style });
        break;
      }
      case 'zap': case 'fork': {
        const hand = castFrom(e.id, e.x, e.y);
        if (!vis) break;
        if (hand) fx.crackle(hand[0], hand[1], hand[2], 4, 2);
        const at = i => (i === 0 && hand) || [X(e.pts[i]), world.hU(e.pts[i], e.pts[i + 1]) + 8, Z(e.pts[i + 1])]; // (pts: x, y, x, y... from the caster's hand on)
        if (e.pts) for (let i = 2; i < e.pts.length; i += 2) { const a = at(i - 2), b = at(i); fx.bolt(a, b, 11); fx.crackle(b[0], b[1], b[2], 9, 2); if (lowFog) { lowFog.furrow(a[0], a[2], b[0], b[2], 7, 1); lowFog.shove(b[0], b[2], 12, 1); } } // forked lightning, from one to the next
        else { // a thunderbolt out of the sky
          const b = [X(e.x), world.hS(e.x, e.y) + (e.a || 0) * ALT + 3, Z(e.y)];
          fx.bolt([b[0] + rnd(-30, 30), b[1] + 230, b[2] - 20], b, 30); fx.crackle(b[0], b[1] + 4, b[2], 14, 3); fx.spark(b[0], b[1] + 3, b[2], 6, 40, '#bfe6ff'); fx.flash(b[0], b[1] + 3, b[2], '#a8d8ff', 16, 0.12); fx.light(b[0], b[1] + 16, b[2], '#9fdcff', 2, 110, 0.16); if (lowFog && !e.a) lowFog.blast(b[0], b[2], 16);
        }
        break;
      }
      case 'heal': case 'massheal': if (vis && e.x != null && lowFog && !e.a) lowFog.shove(X(e.x), Z(e.y), e.k === 'massheal' ? Math.min(60, (e.r || 40) * 0.8) : 13, 0.6);
        if (vis && e.x != null) fx.motes(X(e.x), (e.fleet ? Math.max(world.hU(e.x, e.y), world.water) : world.hU(e.x, e.y)) + 2, Z(e.y), e.k === 'massheal' ? 16 : 5, '#c8ffa8', e.k === 'massheal' ? 10 : 6); break;
      case 'root': castFrom(e.id, e.x, e.y); if (vis && e.x != null) { const R = e.r || 40; for (let i = 0; i < 26; i++) { const a = Math.random() * TAU, q = Math.sqrt(Math.random()) * R, px = e.x + Math.cos(a) * q, py = e.y + Math.sin(a) * q; fx.tracer(X(px), world.hU(px, py) + 0.5, Z(py), 0, rnd(6, 14), 0, rnd(0.5, 0.9), i % 3 ? '#9fd060' : '#e07ab0', 1.1); } world.mark(e.x, e.y, R * 0.9, 'moss'); if (lowFog) lowFog.shove(X(e.x), Z(e.y), R * 1.1, 1); } break; // an Elf Thorn-weaver's roots burst from the ground
      case 'emp': castFrom(e.id, e.x, e.y); if (vis && e.x != null) {
        const R = e.r || 90, x = X(e.x), z = Z(e.y), y = world.hU(e.x, e.y); // a wave of blue light over the ground, and arcs crackling where it passed
        if (lowFog) lowFog.blast(x, z, R); fx.wave(x, y, z, R * 0.3, R * 2.2, 0.55); fx.ring(x, y, z, R * 0.4, R * 2.3, 0.5, 0.9, '#7fc8ff', true); fx.groundGlow(x, y, z, R * 1.7, '#5fb4ff', 0.6, 0.4); fx.flash(x, y + 10, z, '#cfeaff', R * 0.5, 0.18);
        for (let i = 0; i < 16; i++) { const a = rnd(0, TAU), q = Math.sqrt(Math.random()) * R, px = e.x + Math.cos(a) * q, py = e.y + Math.sin(a) * q; fx.crackle(X(px), world.hU(px, py) + 5, Z(py), rnd(9, 18), 2, RAMP.plasma, 0.1 + q / R * 0.35); }
      } break;
      case 'built': if (vis && e.x != null) for (let i = 0; i < 8; i++) fx.dust(X(e.x) + rnd(-14, 14), 2, Z(e.y) + rnd(-14, 14), 6, 0.45); break;
      case 'collapse': if (vis && e.x != null && world.map) { const h = world.map.houses[e.id]; if (h) for (let i = 0; i < 26; i++) { const a = Math.random() * TAU, rr = rnd(0.2, 0.75) * Math.max(h.w, h.d); fx.dust(X(h.x) + Math.cos(a) * rr, world.hS(h.x, h.y) + rnd(1, 10), Z(h.y) + Math.sin(a) * rr, 12, 0.6); } if (h && lowFog) lowFog.blast(X(h.x), Z(h.y), Math.max(h.w, h.d)); fx.addShake(0.6, X(e.x), world.hS(e.x, e.y), Z(e.y)); } break;
      case 'treefall': if (vis && e.x != null && lowFog) lowFog.shove(X(e.x), Z(e.y), 20, 0.8); if (vis && e.x != null) fx.dust(X(e.x), world.hS(e.x, e.y) + 2, Z(e.y), 6, 0.4); break;
      case 'wallbreak': case 'crush': if (vis && e.x != null) { if (lowFog) lowFog.shove(X(e.x), Z(e.y), 18, 0.9); fx.dust(X(e.x), world.hS(e.x, e.y) + 2, Z(e.y), 6, 0.5); fx.chunks(X(e.x), world.hS(e.x, e.y) + 3, Z(e.y), 4, 10, ['#a39c8d', '#8f877a', '#6b4a30']); } break;
      case 'domehit': { const p = veils.spot(e.id, X(e.x), Z(e.y)); if (p) { veils.hit(e.id, p[0], p[1], p[2], 0.4); if (vis) fx.strike(p[0], p[1], p[2], 'ping', 7, RAMP.plasma); } break; } // a shot soaked by a ward pylon's dome
      case 'domebreak': veilBreak(e.id, [X(e.x), 40, Z(e.y)]); break;
      case 'wardbreak': if (vis && e.x != null) { const y = world.hU(e.x, e.y) + 7 + (e.a || 0) * ALT; fx.strike(X(e.x), y, Z(e.y), 'ping', 13, RAMP.plasma); fx.spark(X(e.x), y, Z(e.y), 7, 34, '#bfe6ff'); } break; // the barrier round a unit gives way
      // the Aegis veil at work: a strike caught on its dome (veilhit), a bomb it soaked (shield) and an enemy shot fired from
      // outside that ended on it (veilshot, GEP 2026-12-21) light the dome up where they met it; a veil that breaks flares red
      case 'intercept': { // a missile defense battery sends an interceptor up at an ICBM: it leaves the launcher and meets the ICBM there and then (the sim's call), or goes by it
        const at = icbms.get(e.id), r = objs.get(e.from); if (!at) break;
        const from = (r && r.kind === 'bld' && bldShot(r, { wi: 0, tx: at[0] + S.W / 2, ty: at[2] + S.MID })) || [X(e.x), world.hU(e.x, e.y) + 14, Z(e.y)], d = [0, 1, 2].map(i => at[i] - from[i]), L = Math.hypot(...d) || 1, u = d.map(q => q / L), end = e.hit ? 1 : 1.25;
        if (vis) fx.muzzle(from[0], from[1], from[2], u[0], u[2], 2.6, false, 1.2);
        if (vis) fx.dart(from[0], from[1], from[2], d[0] * end / 0.2, d[1] * end / 0.2, d[2] * end / 0.2, 0.2, 18, RAMP.fire);
        for (let i = 0, n = vis ? Math.min(150, Math.ceil(L * end / 5)) : 0; i < n; i++) { // (a battery you cannot see keeps its place to itself)
          const w = (i + Math.random()) / n * L * end; fx.trail(from[0] + u[0] * w, from[1] + u[1] * w, from[2] + u[2] * w, u[0] * 6, u[1] * 6, u[2] * 6, 2.6, null, RAMP.fire, 0.8 + 1.4 * w / L); }
        if (e.hit) { fx.blast(at[0], at[1], at[2], 2.6, { air: true, flash: '#ffd9a8' }); fx.spark(at[0], at[1], at[2], 26, 110, '#ffe2a8'); } else fx.blast(from[0] + d[0] * end, from[1] + d[1] * end, from[2] + d[2] * end, 0.7, { air: true, chunks: false });
        break;
      }
      case 'veilhit': {
        if (e.x == null) break;
        const x = X(e.x), y = e.h || 0, z = Z(e.y), c = e.broke ? '#ffb08a' : '#a8dcff', big = e.kind === 'icbm' ? 1.6 : 1;
        veils.hit(e.id, x, y, z, 3.4 * big, e.broke); if (e.broke) veilBreak(e.id, [x, y, z]);
        if (!vis) break;
        fx.flash(x, y, z, c, 55 * big, 0.3); fx.strike(x, y, z, 'metal', 52 * big, e.broke ? RAMP.fire : RAMP.plasma); fx.spark(x, y, z, 14, 90, c); fx.crackle(x, y, z, 40 * big, 3);
        if (e.kind === 'orbital') lance(x, z, y);
        if (e.kind === 'icbm' && e.stop) { fx.blast(x, y, z, 3.2, { flash: '#ffd9a8' }); fx.addShake(0.5, x, y, z); }
        if (e.kind === 'plasma') vesperSplash(e, x, y, z);
        break;
      }
      case 'plasmafire': vesperShot(e, vis); break; // a shot of the Vesper cannon's salvo
      case 'shield': { // a bomb comes down on the dome over the spot
        const p = e.x != null && veils.spot(e.id, X(e.x), Z(e.y)); if (!p) break;
        veils.hit(e.id, p[0], p[1], p[2], 1.5, e.broke); if (e.broke) veilBreak(e.id, p);
        if (vis) { fx.blast(p[0], p[1], p[2], 0.9, { air: true, chunks: false }); fx.flash(p[0], p[1], p[2], e.broke ? '#ffb08a' : '#a8dcff', 30, 0.22); fx.spark(p[0], p[1], p[2], 8, 60, '#bfe6ff'); }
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
        if (e.spell === 'bolt') fx.bolt([x + rnd(-30, 30), y + 230, z - 20], [x, y, z], 30); // a thunderbolt from the sky, stopped on the dome's top
        else if (e.spell && e.sx != null) fx.bolt(hand || [X(e.sx), world.hU(e.sx, e.sy) + 8, Z(e.sy)], [x, y, z], 12); // forked lightning
        if (shell && !e.spell && e.type !== 'energy' && e.type !== 'pen') fx.blast(x, y, z, 0.6, { air: true, chunks: false });
        else if (shell || Math.random() < 0.6) fx.strike(x, y, z, shell ? 'metal' : 'ping', shell ? 17 : 6, RAMP.plasma);
        if (shell) fx.flash(x, y, z, c, e.broke ? 50 : 18, 0.2);
        fx.spark(x, y, z, e.broke ? 24 : shell ? 6 : 2, e.broke ? 90 : 45, c);
        break;
      }
      case 'lance': case 'orbital': if (e.x != null) { lance(X(e.x), Z(e.y)); fx.blast(X(e.x), world.hS(e.x, e.y), Z(e.y), 3, { flash: '#bfe6ff', style: 'plasma' }); } break;
    }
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
  let clock = 0, game = null, frameAvg = 16, slowT = 0, quickT = 0, upWait = 12, lastL = -1, backdropAt = 0, lastFrame = 0, panelAt = 0, panelKey = '';
  function watchFrames(ms) {
    if (!ms || !auto) return;
    frameAvg += (ms - frameAvg) * 0.08;
    const dt = ms / 1000;
    if (frameAvg > 38) { slowT += dt; quickT = 0; } else if (frameAvg < 21) { quickT += dt; slowT = 0; } else { slowT = Math.max(0, slowT - dt); quickT = Math.max(0, quickT - dt); }
    if (slowT > 2 && level > 0) { setLevel(level - 1, true); slowT = 0; frameAvg = 30; upWait = Math.min(120, upWait * 2); }
    else if (quickT > upWait && level < LEVELS.length - 1) { setLevel(level + 1, true); quickT = 0; frameAvg = 18; }
  }
  function setLevel(l, a) {
    level = clamp(l | 0, 0, LEVELS.length - 1); if (a != null) auto = !!a;
    // behind the title screen the stage draws at level 0 and keeps the chosen level in lastL for the match: a level picked
    // there (the Gfx button) goes to lastL, or the match would start at the old one while the button shows the new
    if (lastL >= 0) lastL = level; else st.setLevel(level);
    fx.level(LEVELS[level].fx, level >= 4 ? 6 : level >= 3 ? 4 : 0); world.decor(LEVELS[level].decor); FINE.value = level >= 2 ? 1 : 0;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ level, auto })); } catch (e) { /* private mode */ }
  }
  setLevel(level, auto);

  function resize() {
    const w = host.clientWidth || 800, h = host.clientHeight || Math.round(w * CH / CW);
    if (Math.abs(CW * h / w - CH) > 0.01) { CH = CW * h / w; if (cam.home) homeView(); }
    st.resize();
  }

  // ---------------------------------------------------------------- the api (same shape as view3d.js)
  const api = {
    next: true, st, world, fx, sfx, storm, lowFog,
    reset() { if (sfx) sfx.reset(); if (storm) storm.reset(); if (lowFog) lowFog.clear(); objs.clear(); corpses.length = 0; rubble.length = 0; fx.clear(); counter.reset(); veils.clear(); for (const b of beams) OV.remove(b.m); beams.length = 0; vBolts.clear(); vFrom.clear(); game = null; },
    onEvent,
    groundAt(x, y) { return world.hU(x, y); },
    render(g, o) {
      if (!g || dead) return;
      if (g !== game) { api.reset(); game = g; world.build(g); if (lowFog) lowFog.build(world); world.setSeen(p => o.seeable ? o.seeable({ side: -1, x: p.x, y: p.y, kind: 'point' }) : true); world.decor(LEVELS[level].decor); if (cam.home) homeView(); }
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
      const dt = Math.min(0.1, o.dt || 0); clock += dt;
      o = Object.assign({}, o, { fxDt: fxTime(o.fxDt || 0, dt) }); // the effects' time, spread evenly over the frames
      resize();
      if (!o.backdrop) watchFrames(o.frameMs);
      if (storm) storm.step(o.fxDt || 0, cam, { calm: !!o.reduceMotion, backdrop: !!o.backdrop }); // (before the camera is placed: it aims the light)
      shakeCam(Math.min(dt, o.fxDt || 0), o.reduceMotion || o.backdrop);
      updateFog(g);
      for (const k in pools) pools[k].begin();
      if (mach) mach.pools.begin();
      if (lowFog) lowFog.begin(o.fxDt || 0);
      drawUnits(g, o, dt); drawCorpses(o.fxDt || 0); drawBuildings(g, o, dt); drawProjs(g, o); counter.frame(o.fxDt || 0); drawStrikes(g, o); drawDomes(g, o, o.fxDt || 0);
      if (g.mines) { const c = TEAM[ME]; const mp_ = pools.still.get('mine', () => { const k = new Kit(3); k.cyl(2.2, 2, 0.9, 0, 0, 0, P.ironD, 8, F.METAL); k.cyl(0.6, 0.6, 0.5, 0, 0.9, 0, P.brass, 6, F.TEAM); return k.geometry(); }); for (const m of g.mines) if (m.alive !== false && m.side === ME) { mp_.put(X(m.x), world.hS(m.x, m.y), Z(m.y), 0, 1, 0, 0, 0, c[0], c[1], c[2], 0, 0, 0, 0, 1e5); if (lowFog) lowFog.unit(X(m.x), Z(m.y), 2.5, 0, o.fxDt || 0); } } // (your own mines stay to be found in the fog)
      if (lowFog) lowFog.end();
      for (const k in pools) pools[k].end();
      if (mach) mach.pools.end();
      world.update(g, o, o.fxDt != null ? o.fxDt : dt);
      fx.step(o.fxDt || 0, camera);
      if (sfx) sfx.frame(g, o, { x: cam.tx + S.W / 2, y: cam.tz + S.MID, dist: cam.dist, h: Math.sin(cam.pitch) * cam.dist, toScreen: ndc, backdrop: !!o.backdrop }, dt);
      for (let i = beams.length - 1; i >= 0; i--) { const b = beams[i]; b.age += o.fxDt || 0; const k = b.age / b.life; b.m.material.opacity = 0.95 * (1 - k); b.m.scale.x = b.m.scale.z = 13 * (1 + k * 0.6); if (k >= 1) { OV.remove(b.m); b.m.material.dispose(); beams.splice(i, 1); } }
      drawOverlays(g, o);
      const t1 = performance.now();
      try { st.render(); } catch (e) { // (a frame the renderer could not finish: on WebGPU every later one fails too and the view stays black)
        if (st.backend === 'WebGPU' && opt.onLost) { console.warn('3D view: a WebGPU frame failed', e); dead = true; opt.onLost({ reason: 'frame', message: String(e && e.message || e) }); return; }
        throw e;
      }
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
    height(o) { return S.altOf(o) * ALT; },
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
    zoomLevel() { return fitDist() / cam.dist; },
    camera(c) { if (c) { cam.dist = c.dist; cam.tx = c.tx; cam.tz = c.tz; cam.home = !!c.home; if (c.ry != null) cam.ry = c.ry; if (c.pitch != null) cam.pitch = c.pitch; } return { dist: cam.dist, tx: cam.tx, tz: cam.tz, home: !!cam.home, ry: cam.ry, pitch: cam.pitch }; },
    quality(q, a) { if (q != null) setLevel(q >= 2 ? 4 : q >= 1 ? 3 : 2, a); return LEVELS[level].post; },
    gpu() { return { name: GPU.name, soft: GPU.soft, backend: st.backend }; },
    gfx(l, a) { if (l != null) setLevel(l, a); return { level, auto, post: LEVELS[level].post, pixelRatio: st.pixelRatio(), avg: +frameAvg.toFixed(1), backend: st.backend }; },
    dispose() { dead = true; if (stormSfx) stormSfx.stop(); for (const [t, ev, f, c] of L) t.removeEventListener(ev, f, c); BLD.onReady.length = BIO.onReady.length = 0; st.dispose(); },
    // the soldier packs: their state by Age ('loading', 'ready', 'failed', or null: not asked for yet); loadSkinPacks([2, 3])
    // asks for those now (tests, boards), still one at a time
    skinPacks() { const o = {}; for (let n = 1; n <= 5; n++) o[n] = packState(n); return o; },
    loadSkinPacks(ages = [2, 3, 4, 5]) { for (const n of ages) if (n > 1) skinQ.want.add(n); nextSkinPack(maxAgeOf(game)); return api.skinPacks(); },
    // tests: what a unit's soldier model plays (clip, its time, the smoothed speed in sim px/s, the mount's clip)
    // (walk: its legs, of the mount if it rides: phase in loops, sim px a loop, whether a walk is what is drawn now)
    // (model: the soldier model's key, pack: the Age of the pack it came from, bank: a flyer's roll)
    probeGuns(id) { // (tests) a defense's gun as drawn: its model, weapon, pivot on the field and height, and the way it points
      const r = objs.get(id), t = r && r.tf, gun = t && gunOn(t.pool), crew = t && t.pool.crew; if (!gun && !crew) return null;
      const at = gun ? gun.at : crew.at, p = pivotOf(r.o, at, t.yaw, t.bs); return { model: t.pool.key, wi: gun ? t.wi : 0, pivot: [p[0], p[1], t.y + at[1] * t.bs], heading: t.yaw + (gun ? r.aux : r.crewAux || 0) };
    },
    probeBld(id) { const r = objs.get(id), p = r && r.pool; return p ? { model: p.key, also: (p.also || []).map(q => q.key), dressed: !!p.dressed, top: +(p.top || 0).toFixed(1) } : null; }, // (tests) a building as drawn: its model and what stands with it
    probeMuzzle(id) { const r = objs.get(id), m = r && r.muz; return r ? { at: m ? [m[0] + S.W / 2, m[2] + S.MID, m[1]] : null, by: r.kind === 'bld' ? r.tf ? r.tf.pool.key : 'b:' : r.cart ? 'cart' : r.ts ? r.ts.sk.key : r.tm ? r.tm.mdl.key : r.th ? 'ship' : 'low-poly', yaw: r.yaw } : null; }, // (tests) where a unit's last shot left from (field x, y, height), and the model that drew it
    probeUnit(id) { const r = objs.get(id); return r ? { clip: r.sa && r.sa.clip, t: r.sa && +r.sa.t.toFixed(3), spd: +r.spd.toFixed(2), mount: r.sm && r.sm.clip, mt: r.sm && +r.sm.t.toFixed(3), model: r.skin ? r.skin.key : null, pack: r.skin ? r.skin.pk.age : null, bank: +r.bank.toFixed(2), mach: r.mk || null, md: r.md != null ? +r.md.toFixed(1) : null, alt: +(r.alt || 0).toFixed(1), aux: +(r.aux || 0).toFixed(2), act: +(r.act || 0).toFixed(2), walk: walkOf(r), at: [r.vx, r.vy], yaw: r.yaw } : null; },
    // tests: the bodies of animated units (a flyer's falls to the ground: y, and the ground under it)
    probeCorpses() { return corpses.filter(c => c.skin).map(c => ({ model: c.skin.key, pack: c.skin.pk.age, fly: c.fly, clip: c.sa && c.sa.clip, t: +c.t.toFixed(2), sx: Math.round(c.sx), sy: Math.round(c.sy), y: +c.y.toFixed(1), ground: +world.hS(c.sx, c.sy).toFixed(1), bank: +(c.bank || 0).toFixed(2) })); },
    stats() { const r = st.info(); let draws = 0, inst = 0, tris = 0; for (const k in pools) { const s = pools[k].stats(); draws += s.draws; inst += s.inst; tris += s.tris; } return { backend: st.backend, level, calls: r.calls, tris: r.tris, poolDraws: draws, instances: inst, poolTris: tris, fx: fx.stats(), world: world.stats(), corpses: corpses.length, rubble: rubble.length, atlas: atlasStats(), shaders: st.quiet && { built: st.quiet.built, waiting: st.quiet.waiting, longest: +st.quiet.longest.toFixed(1) }, cpuMs: +perf.cpu.toFixed(2), submitMs: +perf.submit.toFixed(2) }; },
    _cam: cam
  };
  return api;
}

