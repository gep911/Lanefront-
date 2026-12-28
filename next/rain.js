// Empires Front 3D view: rain (GEP 2026-12-26: "as realistic as possible"). While a storm front is overhead (sky.js SUN.rain) it rains:
//   - streaks in the air between the eye and the field, slanting with the wind: thin, pale, seen as a veil that moves more than as
//     lines. Over the dwarves' snow they are flakes that drift down,
//   - each drop bursts on what it hits (the ground, a roof, a tank, a helmet) or makes a ring on ponds and puddles: drops.js.
// The ground, the houses and the soldiers get wet meanwhile and dry after it (SUN.wet: light.js, turf.js).
// Where every drop is is worked out on the graphics card from its number and the battle's clock; only a few numbers are sent to it
// a frame. View only: the sim knows nothing of it. With reduced motion there are no drops; things still get wet.
import * as THREE from 'three/webgpu';
import { Fn, cameraProjectionMatrix, cameraViewMatrix, clamp, cos, fract, hash, instanceIndex, length, max, mix, normalize, positionGeometry, renderGroup, sin, smoothstep, step, uint, uniform, varying, varyingProperty, vec2, vec3, vec4 } from 'three/tsl';
import { WIND } from './air.js';
import { V } from './frame.js';
import { HITS } from './drops.js';
import { hearthAt } from './hearth.js';
import { skyLight } from './light.js';
import { SUN } from './sky.js';

// ---------------------------------------------------------------- what falls through the air
const all = v => uniform(v).setGroup(renderGroup), wrap = v => v - Math.floor(v);
// They fall in a box that lies before the eye and turns with it, just as wide, high and deep as what the picture shows down to the
// ground; what leaves it on one side comes in again on the other. Flying the camera about does not carry them along.
const BOX = { eye: all(new THREE.Vector3()), x: all(new THREE.Vector3()), y: all(new THREE.Vector3()), z: all(new THREE.Vector3()), dist: all(500) };
const SNOWY = [all(new THREE.Vector3()), all(new THREE.Vector3())], EDGE = all(new THREE.Vector2(1e6, 1e6)); // 1 where the land lies under snow: the map's left and right lands, from its far edge to the near one (as many as a side has bases, the last one again up to three); EDGE: the rows (z) where one ends and the next begins
const snowAt = (xz, h) => { const q = mix(SNOWY[0], SNOWY[1], step(0, xz.x.add(h.sub(0.5).mul(150)))); return mix(mix(q.x, q.y, step(EDGE.x, xz.y)), q.z, step(EDGE.y, xz.y)); }; // (at the border a few of each)
const RAIN = { long: 0.02, speed: 0.75, slant: 0.38 }, SNOW = { speed: 0.085, slant: 1.5 }; // (in shares of the camera's distance: they look the same from any height)

// S: sim.js (the map's middle row), TR: terrain.js (which land lies where)
export function createRain(scene, camera, S, TR, most = 9000) {
  const geometry = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0]), 3)); g.setIndex([0, 1, 2, 2, 1, 3]); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); return g; };
  const material = name => { const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }); m.name = name; m.fog = false; m.forceSinglePass = true; return m; };
  const h = n => hash(instanceIndex.mul(uint(5)).add(uint(n))), place = flow => { const u = fract(vec3(h(0), h(1), h(2)).add(flow)).toVar(); return { u, P: BOX.eye.add(BOX.x.mul(u.x.sub(0.5))).add(BOX.y.mul(u.y.sub(0.5))).add(BOX.z.mul(u.z.mul(0.92).add(0.08))).toVar() }; };
  const lit = P => skyLight(vec3(0, 1, 0)).add(SUN.col.mul(0.2)).mul(SUN.flash).mul(hearthAt(P).mul(0.8).add(1)); // (what a drop shows of the sky; near a lantern it sparkles)
  const thick = v => V.size.y.mul(v).div(1080); // (screen px on a picture 1080 high)

  // ---- streaks
  const down = all(new THREE.Vector3(0, -1, 0)), flow = all(new THREE.Vector3()), rain = material('Rain'), rk = varyingProperty('float', 'vRainK'), rc = varyingProperty('vec3', 'vRainC');
  rain.vertexNode = Fn(() => {
    const { u, P } = place(flow), seen = cameraProjectionMatrix.mul(cameraViewMatrix), way = normalize(down.add(vec3(h(3).sub(0.5), 0, h(4).sub(0.5)).mul(0.06)));
    const a = seen.mul(vec4(P, 1)).toVar(), b = seen.mul(vec4(P.sub(way.mul(BOX.dist.mul(RAIN.long).mul(h(3).mul(0.7).add(0.65)))), 1)).toVar(), half = V.size.xy.mul(0.5);
    const along = a.xy.div(a.w).sub(b.xy.div(b.w)).mul(half).toVar(), l = max(length(along), 1e-3), side = vec2(along.y.negate(), along.x).div(l), near = u.z.oneMinus();
    const w = thick(mix(0.75, 2.1, near.mul(near))), c = mix(a, b, positionGeometry.y);
    rk.assign(mix(0.25, 0.1, near).mul(smoothstep(0, 0.1, u.z)).mul(h(4).mul(h(4)).mul(0.85).add(0.2)).mul(clamp(l.div(thick(5)), 0.25, 1)).mul(snowAt(P.xz, h(3)).oneMinus()));
    rc.assign(lit(P));
    return vec4(c.xy.add(side.mul(positionGeometry.x).mul(w).div(half).mul(c.w)), c.zw);
  })();
  const e = varying(positionGeometry.xy, 'vRainE');
  rain.colorNode = vec4(rc, rk.mul(e.x.mul(e.x).oneMinus()).mul(e.y.oneMinus()).mul(SUN.rain.mul(0.4).add(0.6)));
  // ---- flakes
  const drift = all(new THREE.Vector3()), snow = material('Snowfall'), sk = varyingProperty('float', 'vSnowK'), sc = varyingProperty('vec3', 'vSnowC');
  snow.vertexNode = Fn(() => {
    const { u, P } = place(drift), t = SUN.pour.mul(h(3).mul(1.4).add(0.8)).add(h(4).mul(40)); P.addAssign(vec3(sin(t), sin(t.mul(0.7)).mul(0.4), cos(t.mul(0.83))).mul(BOX.dist.mul(0.011)));
    const c = cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(P, 1)).toVar(), near = u.z.oneMinus(), w = thick(mix(1.25, 4.2, near.mul(near)).mul(h(3).mul(0.6).add(0.7)));
    sk.assign(mix(0.85, 0.3, near).mul(smoothstep(0, 0.1, u.z)).mul(snowAt(P.xz, h(3)))); sc.assign(lit(P));
    return vec4(c.xy.add(vec2(positionGeometry.x, positionGeometry.y.mul(2).sub(1)).mul(w).div(V.size.xy.mul(0.5)).mul(c.w)), c.zw);
  })();
  const f = varying(vec2(positionGeometry.x, positionGeometry.y.mul(2).sub(1)), 'vSnowE');
  snow.colorNode = vec4(sc, sk.mul(smoothstep(1, 0.25, length(f))));

  const make = (m, name) => { const o = new THREE.Mesh(geometry(), m); o.name = name; o.frustumCulled = false; o.renderOrder = 10; o.visible = false; scene.add(o); return o; };
  const drops = make(rain, 'rain'), flakes = make(snow, 'snowfall'), was = new THREE.Vector3(), now = new THREE.Vector3(), ax = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], fall = new THREE.Vector3(); let snowy = false, rainy = true, first = true, loud = 0;
  const carry = (u, by) => u.value.set(wrap(u.value.x + by.dot(BOX.x.value) / BOX.x.value.lengthSq()), wrap(u.value.y + by.dot(BOX.y.value) / BOX.y.value.lengthSq()), wrap(u.value.z + by.dot(BOX.z.value) / BOX.z.value.lengthSq() / 0.92));
  return {
    // map: the match's (its lands)
    build(map) {
      const l = (map && map.lands) || [], n = map && TR ? TR.bandsOf(map) : 1, on = (side, k) => l[side + 2 * Math.min(k, n - 1)] === 'dwarf' ? 1 : 0;
      for (const side of [0, 1]) SNOWY[side].value.set(on(side, 0), on(side, 1), on(side, 2)); EDGE.value.set(n > 1 ? TR.borderAt(map, 0) - S.MID : 1e6, n > 2 ? TR.borderAt(map, 1) - S.MID : 1e6);
      const s = SNOWY.flatMap(u => u.value.toArray()); snowy = s.some(v => v); rainy = s.some(v => !v); first = true;
    },
    // dt: seconds of the battle this frame brings (fewer in slow motion: the drops hang in the air with all that falls); cam: view.js's camera; k: how many (stage.js LEVELS `rain`, 0 .. 1); calm: reduced motion
    // -> how loud it is where the camera looks, 0 .. 1 (snow falls without a sound)
    step(dt, cam, k, calm) {
      SUN.pour.value += dt; const r = SUN.rain.value, n = calm ? 0 : Math.round(most * k * r), white = SNOWY[cam.tx < 0 ? 0 : 1].value.getComponent(cam.tz < EDGE.value.x ? 0 : cam.tz < EDGE.value.y ? 1 : 2); HITS.value = calm || k < 0.5 ? 0 : r; loud = r * (1 - 0.9 * white);
      drops.visible = n > 0 && rainy; flakes.visible = n > 0 && snowy; if (!n) { first = true; return loud; } drops.geometry.instanceCount = flakes.geometry.instanceCount = n;
      const d = Math.min(cam.dist, 2600), t = Math.tan(camera.fov * Math.PI / 360); camera.updateMatrixWorld(); camera.matrixWorld.extractBasis(...ax); now.setFromMatrixPosition(camera.matrixWorld); if (first) was.copy(now); first = false;
      BOX.eye.value.copy(now); BOX.dist.value = d; BOX.x.value.copy(ax[0]).multiplyScalar(2.3 * t * camera.aspect * d); BOX.y.value.copy(ax[1]).multiplyScalar(2.5 * t * d); BOX.z.value.copy(ax[2]).multiplyScalar(-1.04 * d);
      down.value.set(WIND[0] * RAIN.slant, -1, WIND[1] * RAIN.slant).normalize(); was.sub(now); // (the box moves on with the eye: what is in it stays where it is)
      carry(flow, fall.copy(down.value).multiplyScalar(d * RAIN.speed * dt).add(was));
      if (snowy) carry(drift, fall.set(WIND[0] * SNOW.slant, -1, WIND[1] * SNOW.slant).multiplyScalar(d * SNOW.speed * dt).add(was));
      was.copy(now); return loud;
    },
    get state() { return { drops: drops.visible ? drops.geometry.instanceCount : 0, flakes: flakes.visible ? flakes.geometry.instanceCount : 0, rain: +SUN.rain.value.toFixed(2), loud: +loud.toFixed(2), wet: +SUN.wet.value.toFixed(2) }; } // (tests)
  };
}
