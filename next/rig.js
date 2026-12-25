// Lanefront "next" renderer: one material that draws every instanced model (units, buildings, trees, houses, debris) and the
// pools that feed it.
// A pool is one model drawn many times in ONE draw call: per copy 20 floats (position, yaw, scale, walk phase, how much it
// is moving, attack, team colour, hit flash, turret yaw, fall, char, build cut, pitch, and a turret blown off its hull:
// lift, tumble, aside). The vertex shader moves the model's parts (legs, arms, turret, rotors, banners, swaying leaves)
// from those numbers, so hundreds of soldiers cost the CPU one small buffer upload a frame and the GPU a handful of draws.
import { AIR, windAt } from './air.js';
import { WALKER } from './gait.js';
import * as THREE from 'three/webgpu';
import { frontFacing, dFdx, dFdy, log2, sqrt, Fn, If, attribute, positionLocal, normalLocal, positionWorld, positionGeometry, varying, vec2, vec3, vec4, float, sin, cos, abs, floor, mod, mix, min, max, dot, time, uniform, texture, uv, clamp, smoothstep, fract, sign, select, acos, atan, mx_noise_float, normalize, cross, cameraPosition, positionView, normalView } from 'three/tsl';

// ---------------------------------------------------------------- fog of war (shared by every material)
// A small greyscale map of what this side sees (1 seen, 0 not), sampled by world x/z. fogXf maps world x/z to its uv.
const fogData = new Uint8Array(4 * 4).fill(255);
export const fogTex = new THREE.DataTexture(fogData, 4, 4, THREE.RedFormat, THREE.UnsignedByteType);
fogTex.magFilter = fogTex.minFilter = THREE.LinearFilter; fogTex.wrapS = fogTex.wrapT = THREE.ClampToEdgeWrapping; fogTex.needsUpdate = true;
export const U = { fogOn: uniform(0), fogXf: uniform(new THREE.Vector4(0, 0.5, 0, 0.5)), sunTint: uniform(new THREE.Color('#ffffff')) };
export const fogNode = texture(fogTex);
export const seenAt = Fn(([wp]) => {
  const uv = vec2(wp.x.mul(U.fogXf.x).add(U.fogXf.y), wp.z.mul(U.fogXf.z).add(U.fogXf.w));
  return mix(float(1), fogNode.sample(uv).r, U.fogOn);
});
// what is out of sight: darker, greyer, a little blue (the ground, models and water all use it); less dark in the storm, whose
// light is dim already
export const fogged = Fn(([c, k]) => {
  const l = dot(c, vec3(0.299, 0.587, 0.114));
  const dim = mix(vec3(l, l, l), c, 0.4).mul(mix(float(0.34), float(0.45), AIR.on)).add(vec3(0.004, 0.007, 0.016));
  return mix(dim, c, k);
});

// the relief's normal at this pixel: x along the way u grows on the surface, y along v, both across the model's own normal. They come
// from how position and uv change from pixel to pixel, so the packs carry no tangents and a part may turn, stretch or mirror.
// Tilts under lo are dropped and those up to hi softened: the faint waves the modelling left on flat plates and walls
const reliefNormal = Fn(([tex, lo, hi]) => {
  const st = uv(), h = vec2(st.x.mul(0.5), st.y), r = vec2(tex.sample(h).bias(float(-0.5)).r, tex.sample(h.add(vec2(0.5, 0))).bias(float(-0.5)).r).mul(255 / 127).sub(128 / 127), g = r.mul(smoothstep(lo, hi, r.length()));
  const N = normalView, q0 = dFdx(positionView), q1 = dFdy(positionView), s0 = dFdx(st), s1 = dFdy(st), c1 = cross(q1, N), c0 = cross(N, q0);
  const T = c1.mul(s0.x).add(c0.mul(s1.x)), B = c1.mul(s0.y).add(c0.mul(s1.y)), len = (v) => float(1).div(sqrt(max(dot(v, v), float(1e-30))));
  return normalize(T.mul(len(T)).mul(g.x).add(B.mul(len(B)).mul(g.y)).add(N.mul(sqrt(max(float(1).sub(dot(g, g)), float(0.04))))));
});

const rotY = (v, a) => vec3(v.x.mul(cos(a)).add(v.z.mul(sin(a))), v.y, v.z.mul(cos(a)).sub(v.x.mul(sin(a))));
const rotZ = (v, a) => vec3(v.x.mul(cos(a)).sub(v.y.mul(sin(a))), v.x.mul(sin(a)).add(v.y.mul(cos(a))), v.z);
const rotX = (v, a) => vec3(v.x, v.y.mul(cos(a)).sub(v.z.mul(sin(a))), v.y.mul(sin(a)).add(v.z.mul(cos(a))));

// one leg of a big walking machine over its loop (gait.js WALKER). q: the vertex from the hip; piv: hip x, hip height, how far the toes
// reach past the ankle; kn: knee x, knee height, ankle x, how much of the vertex is below the knee; a: the leg's own phase (rad); fwd: 1
// for a knee that bends forward, -1 for a hock. The foot's place comes first and hip and knee follow it: on the ground it goes
// back exactly as fast as the hull goes forward. Returns the vertex from the hip, and in w how far it turned
const walkerLeg = Fn(([q, y, piv, kn, a, mv, fwd]) => {
  const W = WALKER, h = piv.y, toe = piv.z, heel = toe.mul(0.5), ay = h.mul(W.ankle), L = h.mul(W.F + W.B);
  const ph = fract(a.div(Math.PI * 2)), u = ph.div(W.s), t = clamp(ph.sub(W.s).div(1 - W.s), 0, 1), t2 = t.mul(t), t3 = t2.mul(t), air = ph.greaterThan(W.s);
  // where the flat foot's ankle would be, and the foot's pitch about heel (-) or toes (+)
  const m = (W.F + W.B) / W.s * (1 - W.s) * -0.6, ease = t2.mul(3).sub(t3.mul(2));
  const x0 = air.select(h.mul(ease.mul(W.F + W.B).sub(W.B).add(t3.mul(2).sub(t2.mul(3)).add(t).mul(m))), h.mul(W.F).sub(L.mul(u)));
  const k = air.select(mix(float(W.toe), float(-W.heel), ease), smoothstep(0.55, 1, u).mul(W.toe).sub(float(1).sub(smoothstep(0, 0.16, u)).mul(W.heel)));
  const ck = cos(k), sk = sin(k), r = k.greaterThan(0).select(toe, heel.negate());
  const T = vec2(x0.add(r).sub(r.mul(ck)).add(ay.mul(sk)), r.mul(sk).add(ay.mul(ck)).add(t2.mul(float(1).sub(t).pow(2)).mul(16 * W.lift).mul(h)));
  const down = h.mul(cos(a.div(Math.PI * 2).sub(0.04).mul(Math.PI * 4)).mul(W.dip[1]).add(W.dip[0])); // (the hull's own dip: gait.js walkerDip)
  const G = vec2(T.x, T.y.sub(h).add(down)); // from the hip
  const K = vec2(kn.x.sub(piv.x), kn.y.sub(h)), N = vec2(kn.z.sub(kn.x), ay.sub(kn.y)), l1 = K.length(), l2 = N.length(), d = min(G.length(), l1.add(l2).mul(0.9995));
  const bend = acos(clamp(l1.mul(l1).add(d.mul(d)).sub(l2.mul(l2)).div(l1.mul(d).mul(2)), -1, 1)), aim = atan(G.y, G.x), th = aim.add(bend.mul(fwd));
  const kx = cos(th).mul(l1), ky = sin(th).mul(l1), dir = G.div(max(G.length(), 0.001)).mul(d);
  const hip = th.sub(atan(K.y, K.x)).mul(mv), shin = atan(dir.y.sub(ky), dir.x.sub(kx)).sub(atan(N.y, N.x)).mul(mv), foot = k.negate().mul(mv);
  const K3 = vec3(K, 0), N3 = vec3(N, 0), kn1 = rotZ(K3, hip), an1 = kn1.add(rotZ(N3, shin)), isFoot = smoothstep(ay.mul(0.75), ay.mul(1.45), y).oneMinus();
  const p1 = mix(rotZ(q, hip), kn1.add(rotZ(q.sub(K3), shin)), kn.w), p2 = an1.add(rotZ(q.sub(K3).sub(N3), foot));
  return vec4(mix(p1, p2, isFoot), mix(mix(hip, shin, kn.w), foot, isFoot));
});

// o.bob: how high a walker bobs per step (infantry, horses); o.fog: false for things drawn over the fog (none yet)
// o.map: a texture atlas (models from blds.js: colour = vcol x texture; vertex flag 8 = the texture's cloth takes the team
// colour where its alpha says so); o.normals: shade with the model's own normals instead of flat faces; o.side: THREE.DoubleSide
// and such; o.leafMip: the atlas size, for leaf cards that keep their cover far away
// o.legs: war machines (machines.js): a second pivot per vertex ('rig2': the knee, and in .w how much of the vertex is below
// it) for walker legs (15), and the parts that turn (turret, wheels, legs) turn their normals too
// o.painted: the team colour keeps the texture's painted light and dark (roof tiles, folds): the buildings' packs
// o.gain: the page is only the painting (grain, joints, edges) of a model in plain colours, over them: up to `gain` times as bright
// (tools/next-blds/paint-kit.py); the team colour takes it whole
// o.relief: the atlas page's fine surface (atlas.js; tools/sharpbake.py relief()): the roof tiles, beams, stones and rivets that the
// model's few thousand triangles cannot hold, as normals; o.plates: a machine's or ship's plates, kept flatter than masonry
// o.solid: a closed shell (the TRELLIS models): through an open gate, a window or a half-built wall its inside shows, dark, not the
// ground behind it
// o.land (world.js scenery in a race's land, GEP 2026-12-21): 'tint' recolours the model by the instance colour as its mv says
// (no team colour: an orc land's withered leaves and rusty rock, an elf land's golden crowns); with any value the instance's
// act lays snow on the faces that look up (a dwarf land's snowed-in woods, rocks and houses), 0 none .. 1 thick
// which texture page a material or texture belongs to (atlas.js: the pages in use). Not enumerable: three.js clones userData as JSON,
// and a page leads back to its texture
export const usesPage = (m, page) => Object.defineProperty(m.userData, 'page', { value: page, enumerable: false, configurable: true });
export function rigMaterial(o = {}) {
  const m = new THREE.MeshStandardNodeMaterial({ flatShading: !o.normals });
  if (o.side != null) m.side = o.side; else if (o.solid) { m.side = THREE.DoubleSide; m.shadowSide = THREE.BackSide; }
  if (o.map && o.map.userData.page) usesPage(m, o.map.userData.page);
  const iA = attribute('iA', 'vec4'), iB = attribute('iB', 'vec4'), iC = attribute('iC', 'vec4'), iD = attribute('iD', 'vec4'), iE = attribute('iE', 'vec4');
  const rg = attribute('rig', 'vec4'), vc = attribute('vcol', 'vec4'), rg2 = o.legs ? attribute('rig2', 'vec4') : null;
  const bob = float(o.bob || 0);
  // track links (code 14, sub 0): where the vertex sits along the belt (x, model space) and which run (above or below the
  // belt's middle), with the distance driven in model units; the fragment draws links that run with it
  const tread = o.legs ? varying(vec4(positionGeometry.x, positionGeometry.y.sub(rg.y), iB.y.div(max(iB.x, 0.01)),
    select(abs(mod(rg.w, 16).sub(14)).lessThan(0.5).and(rg.w.lessThan(16)), float(1), float(0))), 'vTread') : null;
  m.positionNode = Fn(() => {
    const code = rg.w, type = mod(code, 16), sub = floor(code.div(16).add(0.01));
    const piv = rg.xyz, phase = iB.y, mv = iB.z, act = iB.w;
    const spins = iD.z.lessThan(0.5).select(float(1), float(0)); // rotors and propellers stop on a burnt-out wreck (char 0.5 and up)
    const q = positionLocal.sub(piv).toVar();
    const dead = iD.z.greaterThan(0.001).select(float(1), float(0)); // (only the dead and wrecks are charred at all)
    // a dead unit's team disc (kit flag 16); on a textured model (o.map) flag 16 means hot, lava and forge glow (blds packs), and a
    // charred building must keep those parts
    const feet = o.map ? float(0) : mod(floor(floor(vc.w.add(0.5)).mul(1 / 16)), 2).mul(dead);
    const nq = o.normals ? normalLocal.toVar() : null; // the normal turns with its part (turrets, wheels, legs)
    let chain = If(type.lessThan(0.5), () => { /* still */ })
      .ElseIf(type.lessThan(1.5), () => { q.assign(rotZ(q, sin(phase.add(sub.mul(Math.PI))).mul(0.62).mul(mv))); }) // legs
      .ElseIf(type.lessThan(2.5), () => { q.assign(rotZ(q, sin(phase.add(sub.mul(Math.PI))).mul(-0.45).mul(mv))); }) // free arm
      .ElseIf(type.lessThan(3.5), () => { // weapon arm: 0 gun kicks back, 1 chop, 2 thrust, 3 draw
        If(sub.lessThan(0.5), () => { q.x.subAssign(act.mul(1.3)); q.assign(rotZ(q, sin(phase).mul(0.06).mul(mv))); })
          .ElseIf(sub.lessThan(1.5), () => { q.assign(rotZ(q, act.mul(act).mul(2.3).add(sin(phase).mul(0.15).mul(mv)))); })
          .ElseIf(sub.lessThan(2.5), () => { q.x.addAssign(sin(act.mul(Math.PI)).mul(3.2)); })
          .Else(() => { q.x.subAssign(act.mul(0.8)); });
      })
      .ElseIf(type.lessThan(4.5), () => { q.assign(rotY(q, iD.x)); if (o.normals) nq.assign(rotY(nq, iD.x)); }) // turret
      .ElseIf(type.lessThan(5.5), () => { // barrel: recoil, then the turret's turn (sub 1: a casemate gun fixed in the hull, recoil only)
        const ty = sub.lessThan(0.5).select(iD.x, float(0));
        q.x.subAssign(act.mul(1.8)); q.assign(rotY(q, ty)); if (o.normals) nq.assign(rotY(nq, ty));
      })
      .ElseIf(type.lessThan(6.5), () => { q.assign(rotY(q, time.mul(sub.greaterThan(0.5).select(-26, 26)).mul(spins))); }) // rotor
      .ElseIf(type.lessThan(7.5), () => { q.assign(rotX(q, time.mul(sub.greaterThan(0.5).select(sub.mul(0.7), float(32))).mul(spins))); }) // propeller, windmill
      .ElseIf(type.lessThan(8.5), () => { // leaves in the wind (more the higher), stilled once fallen
        const s = q.y.mul(0.028).mul(float(1).sub(abs(iD.y)));
        const w = time.mul(1.3).add(iA.x.mul(0.031)).add(iA.z.mul(0.047));
        // the wind where it stands (air.js; 0 in still air): it bends over downwind, the more the taller, sways wider and shivers
        const W = windAt(iA.xyz), lean = rotY(vec3(AIR.dir.x, 0, AIR.dir.y), iA.w.negate()), y = max(q.y, 0), bend = min(y.mul(y).mul(0.0032).add(y.mul(0.05)), y.mul(0.3)).mul(W).mul(float(1).sub(abs(iD.y)));
        const quake = sin(time.mul(6.3).add(iA.x.mul(0.21)).add(q.y.mul(0.09))).mul(W).mul(0.42);
        q.x.addAssign(sin(w).mul(W.mul(1.1).add(1)).add(quake).mul(s).add(lean.x.mul(bend))); q.z.addAssign(cos(w.mul(0.8).add(1.3)).mul(0.6).mul(W.mul(1.1).add(1)).add(quake.mul(0.7)).mul(s).add(lean.z.mul(bend)));
      })
      .ElseIf(type.lessThan(9.5), () => { q.assign(rotZ(q, sin(phase.mul(1.0).add(sub.mul(Math.PI * 0.5))).mul(0.6).mul(mv))); }) // horse legs
      .ElseIf(type.lessThan(10.5), () => { // cloth: 0 a flag along +x, 1 a banner hanging down
        const W = windAt(iA.xyz); // (a gust makes it snap)
        If(sub.lessThan(0.5), () => { q.z.addAssign(sin(time.mul(5).add(q.x.mul(0.35)).add(iA.x)).mul(0.09).add(sin(time.mul(14).add(q.x.mul(0.9)).add(iA.x)).mul(W).mul(0.07)).mul(q.x)); })
          .Else(() => { q.z.addAssign(sin(time.mul(3).add(q.y.mul(0.4)).add(iA.x)).mul(0.05).add(sin(time.mul(8.5).add(q.y.mul(0.7)).add(iA.x)).mul(W).mul(0.06)).mul(q.y.negate())); });
      })
      .ElseIf(type.lessThan(11.5), () => { // big walker legs: a slow stride that lifts the foot
        const s = sin(phase.add(sub.mul(Math.PI)));
        q.assign(rotZ(q, s.mul(0.36).mul(mv)));
        q.y.addAssign(max(s, 0).mul(mv).mul(1.6));
      })
      .ElseIf(type.lessThan(12.5), () => { q.assign(rotY(q, time.mul(sub.greaterThan(0.5).select(sub.mul(0.6), float(1))))); }) // spinning radar, beacon
      .ElseIf(type.lessThan(13.5), () => { // a wheel rolls by the distance driven (phase, sim px) over its radius (sub / 8, scaled)
        const a = phase.negate().div(max(sub.div(8).mul(iB.x), 0.05));
        q.assign(rotZ(q, a)); if (o.normals) nq.assign(rotZ(nq, a));
      })
      .ElseIf(type.lessThan(14.5), () => { // 2: a jet or rocket flame flickers along its length (-x); 3: a tail rotor (spins
        // about z); 4: a bomb carried under the belly, gone (shrunk to its pivot) once dropped (machines.js: turret channel 1);
        // 0: track links (fragment)
        If(sub.greaterThan(3.5), () => { q.mulAssign(iD.x.greaterThan(0.5).select(float(0), float(1))); })
          .ElseIf(sub.greaterThan(2.5), () => { q.assign(rotZ(q, time.mul(38).mul(spins))); }).ElseIf(sub.greaterThan(1.5), () => {
          const f = sin(time.mul(41).add(iA.x.mul(0.37))).mul(0.1).add(sin(time.mul(67).add(iA.z.mul(0.21))).mul(0.07)).add(0.92);
          q.x.mulAssign(f); q.y.mulAssign(f.mul(0.4).add(0.6)); q.z.mulAssign(f.mul(0.4).add(0.6));
        });
      });
    if (o.legs) chain.Else(() => { // walker legs: hip (pivot), knee and ankle (rig2, see machines.js geometry())
      // sub: leg (0-3: odd legs half a stride behind) + 4 x style (0 legs under the body swinging fore and aft, knees bending
      // back; 1 spider legs out to the sides sweeping round the hip and lifting; 2 as 0 with knees bending forward; 3 wings)
      const li = mod(sub, 4), st = floor(sub.div(4).add(0.01)), a = phase.add(mod(li, 2).mul(Math.PI));
      If(st.lessThan(0.5).or(st.greaterThan(1.5).and(st.lessThan(2.5))), () => {
        const v = walkerLeg(q, positionGeometry.y, piv, rg2, a, mv, st.greaterThan(1.5).select(float(-1), float(1))).toVar();
        q.assign(v.xyz); if (o.normals) nq.assign(rotZ(nq, v.w));
      }).ElseIf(st.lessThan(1.5), () => { // (on the ground half the loop, sweeping back evenly)
        const sg = sign(piv.z), u = fract(a.div(Math.PI * 2)).mul(2), w = u.sub(1), sw = u.lessThan(1).select(float(0.5).sub(u), smoothstep(0, 1, w).sub(0.5)).mul(2);
        const yw = sw.mul(WALKER.spider).mul(mv).mul(sg), lf = sin(max(w, 0).mul(Math.PI)).mul(0.3).mul(mv).mul(sg).negate();
        q.assign(rotX(rotY(q, yw), lf)); if (o.normals) nq.assign(rotX(rotY(nq, yw), lf));
      }).Else(() => { // 3: wings beat up and down about the root (pivot) with a little sweep (machines.js runs the phase by time)
        const sg = sign(piv.z), fl = sin(a).mul(0.55).mul(mv).mul(sg), yw = cos(a).mul(0.12).mul(mv).mul(sg);
        q.assign(rotX(rotY(q, yw), fl)); if (o.normals) nq.assign(rotX(rotY(nq, yw), fl));
      });
    });
    // the dead let their arms fall to their sides (a rifle lies along the body, not pointing at the sky)
    q.assign(rotZ(q, type.greaterThan(1.5).and(type.lessThan(3.5)).select(float(-1.15), float(0)).mul(dead)));
    // a turret (and its gun) blown off a wrecked hull: tumbling about its ring, thrown up (iE.y) and aside (iE.w)
    const off = type.greaterThan(3.5).and(type.lessThan(5.5)).select(float(1), float(0));
    q.assign(rotX(q, iE.z.mul(off))); if (o.normals) nq.assign(rotX(nq, iE.z.mul(off)));
    const p = q.add(piv).mul(float(1).sub(feet)).toVar(); // (the disc shrinks to a point)
    p.y.addAssign(iE.y.mul(off)); p.z.addAssign(iE.w.mul(off));
    p.y.addAssign(abs(sin(phase)).mul(bob).mul(mv));
    p.assign(rotZ(rotX(p, iD.y.mul(Math.PI / 2)), iE.x)); // falls over (and planes bank), then pitch: nose up (+) or down (-)
    p.y.assign(min(p.y, iD.w)); // under construction: cut at the height built so far
    if (o.normals) normalLocal.assign(rotY(rotZ(rotX(nq, iD.y.mul(Math.PI / 2)), iE.x), iA.w));
    return rotY(p, iA.w).mul(iB.x).add(iA.xyz);
  })();
  const fl = floor(vc.w.add(0.5)), glow = mod(floor(fl.mul(0.5)), 2), metal = mod(floor(fl.mul(0.25)), 2), hot = mod(floor(fl.mul(0.0625)), 2);
  let team = mod(fl, 2), base = vc.xyz, heat = float(0), ink = null;
  if (o.map) {
    const tx = o.leafMip ? texture(o.map, uv()) : texture(o.map, uv()).bias(float(-0.5)); // (half a mip sharper at normal zoom; leaf cards count their own mips)
    base = base.mul(tx.rgb);
    if (o.gain) { base = base.mul(o.gain); ink = dot(tx.rgb, vec3(0.299, 0.587, 0.114)).mul(o.gain); }
    team = max(team, mod(floor(fl.mul(0.125)), 2).mul(clamp(float(1).sub(tx.a).div(0.45), 0, 1)));
    // vertex flag 16 (lava and forge buildings): the texture's hot texels glow, bright saturated orange (molten cracks, lit furnace
    // mouths), not gold trim (too yellow) or pale highlights
    const rr = max(tx.r, 0.01);
    heat = hot.mul(smoothstep(0.55, 0.85, tx.r)).mul(smoothstep(0.55, 0.8, tx.r.sub(tx.b).div(rr))).mul(smoothstep(0.3, 0.45, tx.r.sub(tx.g).div(rr)));
    let a = tx.a;
    if (o.leafMip) { // leaf cards: mipmaps average their alpha down and the crowns thin out with distance; raise it per mip level
      const t = uv().mul(o.leafMip), d = max(dot(dFdx(t), dFdx(t)), dot(dFdy(t), dFdy(t)));
      a = a.mul(max(float(0), log2(max(d, float(1e-8))).mul(0.5)).mul(0.32).add(1));
    }
    m.opacityNode = a; m.alphaTest = 0.5; // leaves are cut-outs; team cloth keeps alpha 0.55 and up
  }
  if (o.grain) { // flat-coloured models: a faint mottle in world space (broad patches and a finer grain), so walls and roofs
    // read hand-painted rather than plastic
    const pw = positionWorld;
    base = base.mul(mx_noise_float(pw.mul(0.07)).mul(o.grain).add(mx_noise_float(pw.mul(0.45)).mul(o.grain * 0.55)).add(1));
  }
  if (tread) { // track links: plates with dark gaps between them, running back along the bottom run and forward along the top
    const sx = tread.x.add(tread.z.mul(select(tread.y.lessThan(0), float(1), float(-1))));
    const l = fract(sx.mul(0.8)), plate = smoothstep(0, 0.14, l).mul(smoothstep(1, 0.78, l));
    const tl = dot(base, vec3(0.299, 0.587, 0.114));
    base = mix(base, mix(vec3(tl, tl, tl), base, 0.5).mul(plate.mul(0.62).add(0.38)), tread.w);
  }
  if (o.land === 'tint') { // mv picks how: 0 as painted, 1 the whole model times the colour (red rock), 2 its green parts (leaves,
    // grass) take the colour's hue at their own brightness (withered, golden, silver crowns) and the rest stays as painted
    const lumB = dot(base, vec3(0.3, 0.59, 0.11)), gm = smoothstep(0.012, 0.08, base.g.sub(max(base.r, base.b)));
    const recol = mix(base, iC.xyz.mul(lumB).mul(1.7), gm), mode = iB.z;
    base = mode.lessThan(0.5).select(base, mode.lessThan(1.5).select(base.mul(iC.xyz), recol)); team = float(0);
  }
  if (o.relief) m.normalNode = reliefNormal(texture(o.relief), float(o.plates ? 0.08 : 0.04), float(o.plates ? 0.36 : 0.2));
  const lum = dot(base, vec3(0.299, 0.587, 0.114));
  // o.painted: dark painted cloth and roofs (TRELLIS's navy, 0.02 to 0.15 linear) went flat in the team colour, tiles and folds
  // gone: there the paint's own light and dark sets how bright the team colour is (GEP 2026-12-22, blurry textures)
  const tk = ink ? dot(vc.xyz, vec3(0.299, 0.587, 0.114)).mul(0.62).add(0.5).mul(ink) : lum.mul(0.62).add(0.5), tl = o.painted ? mix(clamp(sqrt(lum).mul(2.5).sub(0.02), 0.18, 1.1), tk, mod(fl, 2)) : tk;
  const tc = iC.xyz.mul(tl);
  const c0 = mix(base, tc, team), ch = iD.z;
  let c0s = c0;
  if (o.land) { // the face's own normal (from the screen-space slope, turned to face the camera), nudged by a noise so the snow's edge is ragged
    const pw = positionWorld, n0 = normalize(cross(dFdx(pw), dFdy(pw))), n = n0.mul(sign(dot(n0, cameraPosition.sub(pw))));
    const up = n.y.add(mx_noise_float(pw.mul(0.33)).mul(0.24));
    c0s = mix(c0, vec3(0.8, 0.835, 0.87), iB.w.mul(smoothstep(0.34, 0.7, up)));
  }
  const c1 = mix(c0s, c0s.mul(0.16).add(vec3(0.012, 0.01, 0.008)), ch);
  const seen = seenAt(positionWorld);
  m.colorNode = fogged(o.solid ? select(frontFacing, c1, c1.mul(0.2)) : c1, seen);
  m.emissiveNode = base.mul(glow.mul(2.6).add(heat.mul(1.6))).mul(float(1).sub(ch)).mul(seen.mul(0.7).add(0.3)).add(c0.mul(2).add(vec3(0.1, 0.085, 0.07)).mul(iC.w)); // a blow taken: it flashes brighter in its own colours (never a white ghost)
  m.roughnessNode = float(0.9).sub(metal.mul(0.42));
  m.metalnessNode = metal.mul(0.55);
  return m;
}

// ---------------------------------------------------------------- pools
export const STRIDE = 20; // numbers a copy (Pool.put)
export class Pool {
  // geo from Kit.geometry(); mat from rigMaterial(); o.cap first size, o.shadow casts shadows
  constructor(scene, geo, mat, o = {}) {
    this.scene = scene; this.src = geo; this.mat = mat; this.o = o; this.n = 0; this.cap = 0; this.dirty = true;
    this.top = geo.userData.top || 10; this.tris = geo.userData.tris || 0;
    this._alloc(o.cap || 16);
  }
  _alloc(cap) {
    const arr = new Float32Array(cap * STRIDE);
    if (this.buf) arr.set(this.buf.array.subarray(0, Math.min(this.buf.array.length, arr.length)));
    const buf = new THREE.InstancedInterleavedBuffer(arr, STRIDE); buf.setUsage(THREE.DynamicDrawUsage);
    const g = new THREE.InstancedBufferGeometry();
    for (const k of this.src.userData.attrs || ['position', 'vcol', 'rig']) g.setAttribute(k, this.src.attributes[k]);
    if (this.src.index) g.setIndex(this.src.index);
    g.setAttribute('iA', new THREE.InterleavedBufferAttribute(buf, 4, 0));
    g.setAttribute('iB', new THREE.InterleavedBufferAttribute(buf, 4, 4));
    g.setAttribute('iC', new THREE.InterleavedBufferAttribute(buf, 4, 8));
    g.setAttribute('iD', new THREE.InterleavedBufferAttribute(buf, 4, 12));
    g.setAttribute('iE', new THREE.InterleavedBufferAttribute(buf, 4, 16));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    g.instanceCount = 0;
    if (this.mesh) { const old = this.mesh.geometry; this.mesh.geometry = g; old.dispose(); }
    else {
      this.mesh = new THREE.Mesh(g, this.mat);
      this.mesh.frustumCulled = false; this.mesh.castShadow = this.o.shadow !== false; this.mesh.receiveShadow = this.o.receive !== false;
      if (this.o.order != null) this.mesh.renderOrder = this.o.order;
      this.scene.add(this.mesh);
    }
    this.buf = buf; this.a = arr; this.cap = cap;
  }
  begin() { this.n = 0; }
  // x y z yaw | scale phase move act | r g b flash | aux fall char cut | pitch, a blown-off turret's lift, tumble, aside
  // also: more pools drawn with every copy of this one, in its frame (a shore building's quay, pier and moored ship: view.js)
  put(x, y, z, yaw, s, ph, mv, act, r, g, b, fl, aux, fall, char, cut, pitch = 0, tLift = 0, tTurn = 0, tSide = 0) {
    if (this.also) for (const p of this.also) p.put(x, y, z, yaw, s, ph, mv, act, r, g, b, fl, aux, fall, char, cut, pitch, tLift, tTurn, tSide);
    if (this.n >= this.cap) this._alloc(Math.ceil(this.cap * 1.6) + 8);
    const a = this.a, i = this.n++ * STRIDE;
    a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = yaw;
    a[i + 4] = s; a[i + 5] = ph; a[i + 6] = mv; a[i + 7] = act;
    a[i + 8] = r; a[i + 9] = g; a[i + 10] = b; a[i + 11] = fl;
    a[i + 12] = aux; a[i + 13] = fall; a[i + 14] = char; a[i + 15] = cut;
    a[i + 16] = pitch; a[i + 17] = tLift; a[i + 18] = tTurn; a[i + 19] = tSide;
    this.dirty = true;
    return i;
  }
  // a still copy: position, yaw, scale, tint (for scenery)
  still(x, y, z, yaw, s = 1, fall = 0, char = 0) { return this.put(x, y, z, yaw, s, 0, 0, 0, 1, 1, 1, 0, 0, fall, char, 1e5); }
  end() {
    const g = this.mesh.geometry;
    g.instanceCount = this.n; this.mesh.visible = this.n > 0;
    if (this.n && this.dirty) { this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, this.n * STRIDE); this.buf.needsUpdate = true; }
    this.dirty = false;
  }
  // copy i was changed in place (wreckables.js: scenery a blast broke): only its numbers go to the card, not the whole pool
  touch(i) { if (i < this.n) { this.buf.addUpdateRange(i * STRIDE, STRIDE); this.buf.needsUpdate = true; } }
  dispose() { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); }
}

// A model that has just arrived takes the place of its simple stand-in only when the card can draw it: its shaders are made ready
// first, on a pool with nothing in it (stage.js quietStarts sets WARM.mesh). Before, everything of its kind on the field was gone
// for as long as that took. `mats`: [geometry, material] each. It never waits long: a page in the background draws no frames.
export const WARM = { mesh: null };
export function warmUp(mats) {
  if (!WARM.mesh || !mats.length) return Promise.resolve();
  return Promise.race([Promise.all(mats.map(([geo, mat]) => WARM.mesh(sc => new Pool(sc, geo, mat, { cap: 1 }).mesh))), new Promise(ok => setTimeout(ok, 3000))]);
}

// A family of pools: one per model key, made on first use. get(key, build) -> Pool (build() returns {geo, mat?, o?}).
export class Pools {
  constructor(scene, mat, o = {}) { this.scene = scene; this.mat = mat; this.o = o; this.map = new Map(); this.list = []; }
  get(key, build) {
    let p = this.map.get(key);
    if (!p) { const r = build(); p = new Pool(this.scene, r.geo || r, r.mat || this.mat, Object.assign({}, this.o, r.o)); p.key = p.mesh.name = key; this.map.set(key, p); this.list.push(p); }
    return p;
  }
  begin() { for (const p of this.list) p.begin(); }
  end() { for (const p of this.list) p.end(); }
  stats() { let draws = 0, inst = 0, tris = 0; for (const p of this.list) if (p.n) { draws++; inst += p.n; tris += p.n * p.tris; } return { draws, inst, tris }; }
  clear() { for (const p of this.list) p.dispose(); this.map.clear(); this.list = []; }
}
