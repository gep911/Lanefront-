// Empires Front 3D view: what floats in the air between the lens and the battle. In a clear, empty picture the eye finds no depth: a few
// specks before the lens, large, soft and faint, and tiny bright ones further off, tell it how far away everything is. So few that
// nobody notices them, only misses them:
//   dust      gold where the sun reaches it, gone in the shade: the shafts between the trees
//   seeds     white fluff over the meadows of men and elves, by day
//   leaves    now and then one tumbles by: gold and green under the elves' trees, brown over the orcs' land, more in a storm
//   crystals  over the dwarves' snow: ice that flashes as it turns
//   ash       grey flakes and glowing embers near a fight, the more has been blown up and burns there
//   midges    dark dots that dance at dusk; by night fireflies that light up now and then
// All of them are one draw: a few hundred little cards in a box that lies before the eye and turns with it, as rain.js does it. The graphics
// card works out where each one is (its own number, the battle's clock, the wind); some twenty numbers are sent to it a frame. From high up,
// where a battle is steered, there are hardly any; with reduced motion none. View only: the sim knows nothing of it.
import * as THREE from 'three/webgpu';
import { Fn, abs, cameraProjectionMatrix, cameraViewMatrix, clamp, cos, dot, float, fract, hash, instanceIndex, length, max, min, mix, normalize, positionGeometry, pow, renderGroup, sin, smoothstep, step, uint, uniform, varyingProperty, vec2, vec3, vec4 } from 'three/tsl';
import { WIND, gustAt } from './air.js';
import { LOOK } from './finish.js';
import { V } from './frame.js';
import { foughtAt } from './front.js';
import { hearthAt } from './hearth.js';
import { skyLight, sunTo } from './light.js';
import { SUN } from './sky.js';

const MOST = 340, KINDS = ['dust', 'seeds', 'leaves', 'ice', 'ash', 'embers', 'midges'];
const all = v => uniform(v).setGroup(renderGroup), wrap = v => v - Math.floor(v), clamp1 = v => v < 0 ? 0 : v > 1 ? 1 : v, smooth = (a, b, v) => { v = clamp1((v - a) / (b - a)); return v * v * (3 - 2 * v); };
const LEAVES = { human: ['#666b30', '#7d6432'], elf: ['#96702f', '#66763a'], orc: ['#5d452d', '#453829'], dwarf: ['#5a666b', '#6b6f70'] };

// deps: land(x, z) -> whose land lies there; wood(x, z) -> 0 .. 1, how near a wood is
export function createMotes(scene, camera, deps) {
  const BOX = { eye: all(new THREE.Vector3()), x: all(new THREE.Vector3()), y: all(new THREE.Vector3()), z: all(new THREE.Vector3()) };
  // up to which number (0 .. 1) a mote is of which kind; how far each way of drifting has carried them (rising, hanging, falling); the clock; the leaves' two colours
  const upTo = all(new THREE.Vector4()), upTo2 = all(new THREE.Vector4()), rise = all(new THREE.Vector3()), hang = all(new THREE.Vector3()), fall = all(new THREE.Vector3()), clock = all(0), leafA = all(new THREE.Color()), leafB = all(new THREE.Color()), some = all(1), shines = all(0); // (shines: 1 when the midges are fireflies)
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }); m.name = 'Motes'; m.fog = false; m.forceSinglePass = true;
  const h = n => hash(instanceIndex.mul(uint(11)).add(uint(n + 700))), vC = varyingProperty('vec4', 'vMoteC'), vE = varyingProperty('vec4', 'vMoteE');
  m.vertexNode = Fn(() => {
    const r = h(0).toVar(), own = h(1).toVar(), turn = h(2).toVar(), is = (a, b) => step(a, r).mul(step(r, b).mul(step(a.add(0.0005), b))); // (which kind this one is: one of these is 1)
    const dust = is(float(0), upTo.x).toVar(), seed = is(upTo.x, upTo.y).toVar(), leaf = is(upTo.y, upTo.z).toVar(), ice = is(upTo.z, upTo.w).toVar(), ash = is(upTo.w, upTo2.x).toVar(), ember = is(upTo2.x, upTo2.y).toVar(), midge = is(upTo2.y, upTo2.z).toVar();
    // where: in the box, carried along by the air; and its own little dance
    const down = leaf.add(ice).add(ash).toVar(), u = fract(vec3(h(3), h(4), h(5)).add(mix(mix(hang, fall, down), rise, ember))).toVar();
    const P = BOX.eye.add(BOX.x.mul(u.x.sub(0.5))).add(BOX.y.mul(u.y.sub(0.5))).add(BOX.z.mul(u.z.mul(0.94).add(0.06))).toVar();
    const t = clock.mul(own.mul(0.8).add(0.6)).mul(midge.mul(mix(float(7), float(0.4), shines)).add(ember.mul(1.6)).add(1)).add(turn.mul(40)).toVar(), wide = dust.mul(1.6).add(seed.mul(3)).add(leaf.mul(7)).add(ice.mul(2)).add(ash.mul(4)).add(ember.mul(3)).add(midge.mul(shines.mul(5).add(2.2)));
    P.addAssign(vec3(sin(t), sin(t.mul(0.73).add(1)).mul(0.5), cos(t.mul(0.87))).mul(wide)); P.addAssign(vec3(WIND[0], 0.25, WIND[1]).mul(gustAt(P).mul(sin(t.mul(2.3)).mul(3).add(9))));
    const seen = cameraViewMatrix.mul(vec4(P, 1)).toVar(), z = max(seen.z.negate(), 1).toVar(), c = cameraProjectionMatrix.mul(seen).toVar(), px = V.size.y.div(900).toVar();
    // how big: its own size as the lens shows it, and how far out of focus it is
    const size = dust.mul(own.mul(0.12).add(0.08)).add(seed.mul(own.mul(0.13).add(0.17))).add(leaf.mul(own.mul(0.16).add(0.2))).add(ice.mul(own.mul(0.09).add(0.09))).add(ash.mul(own.mul(own).mul(0.38).add(0.13))).add(ember.mul(own.mul(0.12).add(0.09))).add(midge.mul(0.1));
    const real = size.mul(V.lens.w.mul(2)).div(z).toVar(), soft = clamp(LOOK.focus.x.mul(0.82).sub(z).div(z).mul(3.4), 0, 24).mul(px).toVar(), least = px.mul(1.05).toVar(), big = max(real, least).add(soft).toVar();
    // its light: the sun's where that reaches it, most of all looking toward it; the sky's; a lantern's
    const see = normalize(P.sub(V.eye)).toVar(), to = clamp(dot(see, SUN.dir), -1, 1), ahead = min(float(0.7).div(pow(float(1.3).sub(to.mul(1.1)), 1.5)), 3).toVar(), sun = sunTo(P, 3, turn).toVar(), fought = foughtAt(P.xz).toVar();
    const light = skyLight(vec3(0, 1, 0)).add(SUN.col.mul(sun).mul(ahead.mul(0.85).add(0.25))).mul(SUN.flash).add(hearthAt(P).mul(0.12)).toVar();
    const flat = abs(cos(t.mul(1.9).add(own.mul(9)))).toVar(), flash = pow(max(sin(t.mul(2.7).add(turn.mul(20))), 0), 12).toVar(); // (how it turns its flat side to us; ice flashes)
    const own_ = mix(vec3(leafA), vec3(leafB), step(0.5, turn)), paint = vec3(1.1, 0.98, 0.8).mul(dust).add(vec3(1.05, 1.04, 0.98).mul(seed)).add(own_.mul(flat.mul(0.6).add(0.5)).mul(leaf)).add(vec3(0.95, 1.02, 1.12).mul(flash.mul(5).add(0.8)).mul(ice)).add(vec3(0.2, 0.19, 0.185).mul(flat.mul(0.5).add(0.6)).mul(ash)).add(vec3(0.03, 0.028, 0.025).mul(midge));
    const blink = pow(max(sin(clock.mul(own.mul(0.9).add(0.9)).add(turn.mul(40))), 0), 5).toVar(), fly = midge.mul(shines).toVar(), glow = vec3(5.2, 1.5, 0.28).mul(sin(t.mul(5)).mul(0.3).add(0.75)).mul(ember).add(vec3(1.5, 2.2, 0.35).mul(fly).mul(1.6));
    const there = dust.mul(sun.mul(0.75).add(0.05).mul(clamp(ahead, 0.35, 1.3))).add(seed.mul(0.8)).add(leaf.mul(0.95)).add(ice.mul(flash.mul(0.8).add(0.2))).add(ash.add(ember).mul(fought.mul(0.94).add(0.06))).add(midge.mul(mix(float(0.6), blink, shines)));
    // out of focus its light is spread over a wider spot; the smallest far ones fade instead of getting smaller than a pixel. None right on the lens
    const thin = min(real.div(big), 1).toVar(), k = there.mul(thin.mul(thin).mul(1.05).add(thin.mul(0.12))).mul(smoothstep(6, 16, z)).mul(smoothstep(12, 3.5, big.div(px))).mul(smoothstep(0, 0.12, u.z.oneMinus())).mul(some).toVar(); // (one that drifts right before the lens would be a pale disc as big as a man: even 12 px of it looked like a ball somebody threw)
    vC.assign(vec4(paint.mul(light).add(glow), clamp(k, 0, 0.75)));
    const a = turn.mul(6.28318).add(leaf.add(ash).mul(t.mul(0.5))).toVar(), q = positionGeometry.xy.toVar(), thing = leaf.add(ash.mul(0.7)).mul(clamp(soft.div(max(real, 0.01)).mul(-0.6).add(1.1), 0, 1)).toVar();
    vE.assign(vec4(q, thing, clamp(soft.div(big), 0, 1)));
    const narrow = mix(float(1), flat.mul(0.6).add(0.25), thing), o = vec2(q.x.mul(narrow), q.y).mul(big), w = vec2(o.x.mul(cos(a)).sub(o.y.mul(sin(a))), o.x.mul(sin(a)).add(o.y.mul(cos(a))));
    return vec4(c.xy.add(w.div(V.size.xy.mul(0.5)).mul(c.w).mul(step(0.001, k))), c.zw);
  })();
  m.colorNode = Fn(() => {
    // a point of light; the lens' own round spot; a leaf with its rib and its two halves, one of them turned further from the light
    const d = length(vE.xy).toVar(), dot_ = smoothstep(1, 0.1, d), disc = smoothstep(1, 0.38, d).mul(d.mul(0.2).add(0.8)), long = vE.y.mul(0.94).toVar(), bend = vE.x.add(long.mul(long).mul(0.42)).sub(0.16).toVar(), wide = max(long.mul(long).oneMinus(), 0.02).mul(long.mul(-0.16).add(0.5)).toVar();
    const f = abs(bend).div(wide).toVar(), blade = smoothstep(1, vE.w.mul(-1.6).add(0.8), f), side = smoothstep(-0.05, 0.05, bend).mul(0.34).add(0.62), rib = smoothstep(0.09, 0.02, abs(bend)).mul(0.22);
    return vec4(vC.rgb.mul(mix(float(1), side.add(rib).mul(f.mul(-0.2).add(1.06)), vE.z)), vC.a.mul(mix(mix(dot_, disc, vE.w), blade, vE.z)));
  })();
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3)); g.setIndex([0, 1, 2, 2, 1, 3]); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const mesh = new THREE.Mesh(g, m); mesh.name = 'motes'; mesh.frustumCulled = false; mesh.renderOrder = 10; mesh.visible = false; scene.add(mesh);

  const was = new THREE.Vector3(), now = new THREE.Vector3(), way = new THREE.Vector3(), ax = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], is = Object.fromEntries(KINDS.map(k => [k, 0])); let first = true, heat = 0, flames = 0, look = 0, land = 'human', wood = 0, cx = 0, cz = 0, reach = 300;
  const carry = (u, by) => u.value.set(wrap(u.value.x + by.dot(BOX.x.value) / BOX.x.value.lengthSq()), wrap(u.value.y + by.dot(BOX.y.value) / BOX.y.value.lengthSq()), wrap(u.value.z + by.dot(BOX.z.value) / BOX.z.value.lengthSq() / 0.94));
  const near = (x, z) => clamp1(1.6 - Math.hypot(x - cx, z - cz) / reach);
  return {
    mesh,
    // something blew up at (x, z), its fire s wide; a flame burns there this frame
    blast(x, z, s) { heat = Math.min(1.4, heat + near(x, z) * s / 130); },
    fire(x, z) { if (flames < 40) flames += near(x, z); },
    // dt: seconds of the battle this frame brings; cam: view.js's camera; k: how many (stage.js LEVELS `fx`, 0 .. 1); sky: sky.js's; off: none at all (reduced motion, menus)
    step(dt, cam, k, sky, off) {
      heat = Math.max(0, heat - dt / 16); const burns = Math.min(1, flames / 14); flames = 0; heat = Math.max(heat, Math.min(0.75, burns * 0.75)); cx = cam.tx; cz = cam.tz; reach = Math.max(160, cam.dist * 0.7);
      const zoom = 1 - smooth(170, 640, cam.dist), n = off ? 0 : Math.round(MOST * k * (0.2 + 0.8 * zoom)); mesh.visible = n > 0 && cam.dist < 900; if (!mesh.visible) { first = true; return; } g.instanceCount = n; clock.value = (clock.value + dt) % 6283.18;
      if (first || (look -= dt) <= 0) { look = 0.4; land = deps.land(cx, cz); wood = deps.wood(cx, cz); const c = LEAVES[land] || LEAVES.human; leafA.value.set(c[0]); leafB.value.set(c[1]); }
      const night = sky.night, storm = sky.storm, fair = 1 - smooth(0.2, 0.6, storm), low = 1 - smooth(0.2, 0.75, sky.up), day = 1 - night, green = land === 'human' || land === 'elf' ? 1 : 0, dusk = smooth(17.4, 18.4, sky.hour) * (1 - smooth(20.4, 21.6, sky.hour)), go = first ? 1 : Math.min(1, dt * 1.2);
      const want = {
        dust: fair * (land === 'dwarf' ? 0.12 : 0.3 + 0.3 * low) * (0.3 + 0.7 * day), seeds: fair * green * 0.14 * day, leaves: (land === 'elf' ? 0.07 : 0.025) * (1 + 2 * wood) + 0.05 * storm, ice: land === 'dwarf' ? 0.34 * fair : 0,
        ash: 0.24 * heat, embers: 0.17 * heat * (0.6 + 0.4 * night), midges: (0.08 * dusk * (1 - night) + (land === 'elf' ? 0.07 : 0.035) * night) * green * fair }; shines.value = smooth(0.45, 0.8, night);
      let sum = 0; for (const q of KINDS) { is[q] += (Math.max(0, want[q]) - is[q]) * go; sum += is[q]; } const by = sum > 0.98 ? 0.98 / sum : 1; let a = 0; const to = KINDS.map(q => (a += is[q] * by)); upTo.value.set(to[0], to[1], to[2], to[3]); upTo2.value.set(to[4], to[5], to[6], 0); some.value = 0.35 + 0.65 * zoom;
      const d = Math.max(120, Math.min(cam.dist * 1.25, 640)), t = Math.tan(camera.fov * Math.PI / 360); camera.updateMatrixWorld(); camera.matrixWorld.extractBasis(...ax); now.setFromMatrixPosition(camera.matrixWorld); if (first) was.copy(now); first = false;
      BOX.eye.value.copy(now); BOX.x.value.copy(ax[0]).multiplyScalar(2.15 * t * camera.aspect * d); BOX.y.value.copy(ax[1]).multiplyScalar(2.15 * t * d); BOX.z.value.copy(ax[2]).multiplyScalar(-d);
      was.sub(now); const blow = 7 + 34 * storm; // (px a second: a breath of wind)
      carry(hang, way.set(WIND[0] * blow, 0.5, WIND[1] * blow).multiplyScalar(dt).add(was)); carry(fall, way.set(WIND[0] * blow * 1.3, -7, WIND[1] * blow * 1.3).multiplyScalar(dt).add(was)); carry(rise, way.set(WIND[0] * blow * 1.2, 15, WIND[1] * blow * 1.2).multiplyScalar(dt).add(was));
      was.copy(now);
    },
    clear() { heat = flames = 0; first = true; },
    get state() { return { n: mesh.visible ? g.instanceCount : 0, land, heat: +heat.toFixed(2), wood: +wood.toFixed(2), ...Object.fromEntries(KINDS.map(k => [k, +is[k].toFixed(3)])) }; } // (tests)
  };
}
