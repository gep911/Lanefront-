// Empires Front 3D view: how things are lit in the battle (GEP 2026-12-26: "soft shadows ... as realistic as possible").
//   - LitMaterial: the material of everything solid. It works out the light of the sun (sky.js), of the whole sky and of the ground
//     round about, a soft shine, light coming through leaves, and the flash of explosions. It writes how bright a spot is when the sun
//     reaches it and, beside that, what share of it is sunlight: the shadows, the shade in corners and the fog are laid over the
//     finished picture afterwards (finish.js), once for every pixel you see instead of once for every triangle under it.
//   - the sun's shadow map: a box drawn close round what the camera sees, so every one of its texels is used, whatever the zoom.
// On the model boards (gallery.js, review.js) LitMaterial is three.js's ordinary standard material.
import * as THREE from 'three/webgpu';
import { Fn, If, Loop, abs, cameraPosition, clamp, diffuseColor, dot, emissive, float, int, ivec2, max, min, mix, normalWorld, normalize, positionWorld, pow, renderGroup, select, smoothstep, step, texture, uniform, uniformArray, vec3, vec4, vogelDiskSample } from 'three/tsl';
import { inBattle } from './frame.js';
import { SUN, skyNode } from './sky.js';
import { HITS, burstsAt, ringsAt } from './drops.js';

const all = (v, t) => uniform(v, t).setGroup(renderGroup);
export const lumOf = c => dot(c, vec3(0.2126, 0.7152, 0.0722));

// ---------------------------------------------------------------- light
// from the whole sky and the ground, on a white surface that faces n
export const skyLight = n => {
  const h = SUN.sh, x = n.x, y = n.y, z = n.z;
  return max(h[0].add(h[1].mul(y)).add(h[2].mul(z)).add(h[3].mul(x)).add(h[4].mul(x.mul(y))).add(h[5].mul(y.mul(z))).add(h[6].mul(z.mul(z).mul(3).sub(1))).add(h[7].mul(x.mul(z))).add(h[8].mul(x.mul(x).sub(y.mul(y)))), vec3(0));
};
// explosions: lamps that burn for a moment (fx.js). Everything near one is lit by it, with no shadows
const LAMPS = 8;
export const LAMP = { n: all(0, 'int'), at: Array.from({ length: LAMPS }, () => new THREE.Vector4(0, -1e5, 0, 1)), hue: Array.from({ length: LAMPS }, () => new THREE.Vector4()), max: LAMPS };
const lampAt = uniformArray(LAMP.at, 'vec4').setGroup(renderGroup), lampHue = uniformArray(LAMP.hue, 'vec4').setGroup(renderGroup);
export const lampLight = Fn(([p, n]) => {
  const out = vec3(0).toVar();
  If(LAMP.n.greaterThan(int(0)), () => {
    Loop({ start: int(0), end: LAMP.n, type: 'int', condition: '<' }, ({ i }) => {
      const a = lampAt.element(i), d = a.xyz.sub(p), q = dot(d, d), k = clamp(float(1).sub(q.div(a.w.mul(a.w))), 0, 1); // (nothing past its reach)
      out.addAssign(lampHue.element(i).xyz.mul(k.mul(k)).mul(dot(n, d).div(q.add(60).sqrt()).mul(0.75).add(0.25).max(0)).div(q.mul(0.004).add(1)));
    });
  });
  return out;
});

// A flat face's normal comes from how the place changes from pixel to pixel. On a sliver seen edge on (a splinter, a blade of grass) that is
// no number at all (NaN), and one such pixel, spread by the glow, stood in the battle as a black square. There it is `other` instead
export const firm = (n, other) => Fn(() => { const v = vec3(n).toVar(); return select(dot(v, v).greaterThan(0.5), v, other); })();

// ---------------------------------------------------------------- the material
export class LitMaterial extends THREE.MeshStandardNodeMaterial {
  static get type() { return 'LitMaterial'; }
  constructor(o) { super(o); this.leaf = this.relief = this.film = this.soaked = null; this.drinks = 0.3; this.sheen = 0.22; } // (soaked: how wet it is by itself, 0 .. 1, a node: a shore; drinks, sheen: how much darker and how much smoother rain makes it, 0 .. 1; film: how much water stands on it, 0 .. 1, a node; leaf: a number or a node, 0 .. 1: how much sunlight shines through: leaves, grass, cloth; relief: how steep the ground is besides, along x and z)
  setupVariants(builder) { if (!inBattle(builder)) super.setupVariants(builder); }
  setupNormal(builder) { const n = super.setupNormal(builder); return inBattle(builder) ? firm(n, vec3(0, 0, 1)) : n; }
  setupLighting(builder) {
    if (!inBattle(builder)) return super.setupLighting(builder);
    const lit = Fn(() => {
      const film = this.film != null ? float(this.film).toVar() : null, bumps = this.relief && film ? this.relief.mul(film.oneMinus()) : this.relief;
      const n = firm(this.relief ? normalize(normalWorld.sub(vec3(bumps.x, 0, bumps.y))) : normalWorld, vec3(0, 1, 0)).toVar(), pw = positionWorld, eye = normalize(cameraPosition.sub(pw)).toVar(), L = SUN.dir;
      if (film) If(film.mul(HITS).greaterThan(0.01), () => { const r = ringsAt(pw.xz).mul(film).mul(0.5).toVar(); n.assign(normalize(n.sub(vec3(r.x, 0, r.y)))); }); // (drops ring on a puddle)
      // rain: what is wet is darker and smoother. What faces down stays dry
      const wet = (this.soaked != null ? max(SUN.wet, this.soaked) : SUN.wet).mul(clamp(n.y.mul(1.3).add(0.45), 0, 1)).toVar(), dry = diffuseColor.rgb.mul(wet.mul(float(this.drinks)).mul(0.52).oneMinus()), base = (film ? dry.mul(film.mul(0.5).oneMinus()) : dry).toVar(), metal = this.metalnessNode ? float(this.metalnessNode) : float(this.metalness), rough = clamp(this.roughnessNode ? float(this.roughnessNode) : float(this.roughness), 0.2, 1).toVar(); rough.mulAssign(wet.mul(float(this.sheen)).oneMinus()); if (film) rough.assign(mix(rough, float(0.1), film));
      const flat = base.mul(metal.oneMinus()).toVar(), f0 = mix(vec3(0.04), base, metal).toVar();
      const leaf = this.leaf != null ? float(this.leaf).toVar() : null, facing = dot(n, L).toVar();
      // (a leaf, a blade of grass is soft: light runs round it, and it takes the sky's light like the crown or the turf it belongs to)
      const nl = (leaf ? mix(max(facing, 0), clamp(facing.add(0.7).div(1.7), 0, 1), leaf) : max(facing, 0)).toVar(), around = leaf ? normalize(mix(n, vec3(0, 1, 0), leaf.mul(0.7))).toVar() : n, h = normalize(L.add(eye)), nh = max(dot(n, h), 0), lh = max(dot(L, h), 0), nv = clamp(dot(n, eye), 0, 1), a = rough.mul(rough).toVar(), a2 = a.mul(a);
      // the sun's shine (the usual GGX in the short form that phones use), and its light through leaves seen from their shaded side
      const d = nh.mul(nh).mul(a2.sub(1)).add(1.00001), gloss = min(a2.div(d.mul(d).mul(max(lh.mul(lh), 0.1)).mul(a.mul(4).add(2))), film ? film.mul(60).add(12) : 12).mul(wet.mul(SUN.storm).mul(0.88).oneMinus()); // (no sun mirrored in puddles while it pours: it stands behind the clouds. After the storm they flash)
      let sun = flat.add(f0.mul(gloss)).mul(nl);
      if (leaf) { const thru = max(facing.negate(), 0).mul(0.45).add(pow(clamp(dot(eye, L).negate(), 0, 1), 3).mul(0.5)).mul(leaf); sun = sun.add(flat.mul(vec3(1.25, 1.18, 0.5)).mul(thru)); }
      sun = sun.mul(SUN.col).mul(SUN.flash).toVar();
      // the sky's light, and a blurred likeness of the sky in what shines
      const r = eye.negate().reflect(n), env = f0.mul(rough.mul(-0.6).add(1)).add(pow(nv.oneMinus(), 5).mul(0.35).mul(rough.oneMinus().max(0.06)));
      const rest = skyLight(around).mul(flat).add(skyLight(r).mul(env).mul(1.15)).mul(SUN.flash).add(lampLight(pw, n).mul(flat.add(0.02))).toVar();
      if (film) { const f = pow(nv.oneMinus(), 4).mul(0.72).add(0.07).mul(film).toVar(), up = vec3(r.x, max(r.y, 0.05), r.z); rest.assign(rest.mul(f.oneMinus()).add(skyNode.sample(up.xz.div(up.y.add(1)).mul(0.5).add(0.5)).level(float(0)).rgb.mul(SUN.flash).mul(f))); } // (a puddle mirrors the sky)
      if (!leaf) If(HITS.greaterThan(0.01).and(n.y.greaterThan(0.35)), () => { const far = dot(cameraPosition.sub(pw), cameraPosition.sub(pw)); rest.addAssign(skyLight(vec3(0, 1, 0)).mul(SUN.flash).mul(burstsAt(pw.xz)).mul(smoothstep(1000 * 1000, 350 * 350, far)).mul(film ? film.oneMinus().mul(0.5) : 0.5)); }); // (drops burst on it)
      if (this.emissiveNode) { emissive.assign(vec3(this.emissiveNode)); rest.addAssign(emissive); }
      const both = sun.add(rest);
      return vec4(both, lumOf(sun).div(max(lumOf(both), 1e-5)));
    })().toVar();
    this._share = lit.a;
    return lit.rgb;
  }
  // solid things say in alpha what share of their light is the sun's (finish.js lays the shadows over them); a see-through one (a
  // building being placed) keeps its own alpha and stands in the sun
  setupOutput(builder, out) { return !inBattle(builder) ? super.setupOutput(builder, out) : this.transparent ? vec4(out.rgb, diffuseColor.a) : vec4(out.rgb, this._share); }
}

// ---------------------------------------------------------------- the sun's shadows
// one map, as seen from the sun. Where a spot of the world lies in it: SHADE.x, y, z (each a dot product with (position, 1))
export const SHADE = {
  x: all(new THREE.Vector4()), y: all(new THREE.Vector4()), z: all(new THREE.Vector4()), // u, v, depth (0 .. 1)
  size: all(new THREE.Vector4(1, 1, 1, 1)), // the box: width, height, depth in world px, and one texel in world px
  soft: all(0.04), wide: all(14),           // how fast an edge blurs with the distance from what throws it; at most this wide (world px)
  k: all(1), texels: all(2048)
};
export const inShade = p => { const q = vec4(p, 1); return vec3(dot(SHADE.x, q), dot(SHADE.y, q), dot(SHADE.z, q)); };
// For what is not in the solid things' picture and looks itself up (water.js: its surface, not the bed that is seen through it): how
// much of the sun they let through to p. wide: how soft the edge is (world px), turn: the pixel's own noise, 0 .. 1
const map = texture(new THREE.DepthTexture(1, 1, THREE.UnsignedIntType)), LOOKS = 8;
export const sunTo = (p, wide, turn) => {
  const s = inShade(p).toVar(), out = float(1).toVar();
  If(max(abs(s.x.sub(0.5)), abs(s.y.sub(0.5))).lessThan(0.499).and(s.z.lessThan(1)), () => {
    const r = max(float(wide), SHADE.size.w.mul(1.35)).toVar(), hit = float(0).toVar();
    Loop({ start: int(0), end: int(LOOKS), type: 'int', condition: '<' }, ({ i }) => { hit.addAssign(step(s.z, map.load(ivec2(s.xy.add(vogelDiskSample(i, int(LOOKS), turn.mul(6.28318)).mul(r).div(SHADE.size.xy)).mul(SHADE.texels))).x)); });
    out.assign(hit.div(LOOKS));
  });
  return out;
};

// put: draws one thing (again.js)
export function createShadow(renderer, scene, put) {
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), X = new THREE.Vector3(), Y = new THREE.Vector3(), M = new THREE.Matrix4(), ray = new THREE.Vector3(), pts = Array.from({ length: 8 }, () => new THREE.Vector3());
  const depth = new THREE.DepthTexture(1024, 1024, THREE.UnsignedIntType); depth.name = 'SunDepth'; depth.minFilter = depth.magFilter = THREE.NearestFilter; depth.compareFunction = null;
  const rt = new THREE.RenderTarget(1024, 1024, { count: 0, depthBuffer: true, depthTexture: depth }); let size = 1024; map.value = depth;
  // what is drawn into it: only where things are, no colours; leaves and hair with their holes
  const mat = new THREE.NodeMaterial(); mat.colorNode = vec4(0, 0, 0, 1); mat.isShadowPassMaterial = true; mat.name = 'SunShadow'; mat.blending = THREE.NoBlending; mat.fog = false; mat.lights = false;
  const known = new WeakMap();
  renderer._getShadowNodes = m => { let c = known.get(m); if (!c || c.version !== m.version) known.set(m, c = { version: m.version, colorNode: m.holes && m.opacityNode ? vec4(0, 0, 0, m.opacityNode) : null, depthNode: null, positionNode: m.castShadowPositionNode || m.positionNode || null }); return c; };
  const draw = (o, sc, c, g, m, group, ln, clip, pass) => { if (o.castShadow) put(o, sc, c, g, m, group, ln, clip, pass); };
  return {
    cam, rt, depth, get size() { return size; },
    setSize(n) { if (n !== size) { size = n; depth.image.width = depth.image.height = n; depth.needsUpdate = true; rt.setSize(n, n); } SHADE.texels.value = n; }, // (a target of depth alone takes its size from the texture)
    // eye: where the camera is; cx, cy, cz: its view rays (finish.js); L: toward the light; low, high: the heights between which what
    // is seen lies; tall: the highest thing that may throw a shadow into it
    fit(eye, cx, cy, cz, L, low, high, tall, reach) {
      Y.copy(cz).setY(0); if (Y.lengthSq() < 1e-6) Y.set(0, 0, -1); Y.normalize(); Y.addScaledVector(L, -Y.dot(L)); if (Y.lengthSq() < 1e-4) Y.set(0, 1, 0).addScaledVector(L, -L.y); Y.normalize(); X.crossVectors(Y, L).normalize();
      let n = 0; for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const h of [low, high]) { ray.copy(cz).addScaledVector(cx, sx).addScaledVector(cy, sy); let t = ray.y < -1e-3 ? (h - eye.y) / ray.y : reach; t = Math.max(0, Math.min(reach, t)); pts[n++].copy(eye).addScaledVector(ray, t); }
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of pts) { const a = p.dot(X), b = p.dot(Y), c = p.dot(L); x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); z0 = Math.min(z0, c); z1 = Math.max(z1, c); }
      // (its size goes in steps and its place in whole texels, so the edges don't crawl as the camera moves)
      const step = w => { const q = 2 ** (Math.floor(Math.log2(Math.max(w, 1))) - 3); return Math.ceil(w / q) * q; }, w = step((x1 - x0) * 1.03 + 24), h = step((y1 - y0) * 1.03 + 24), tx = w / size, ty = h / size;
      const mx = Math.round((x0 + x1) / 2 / tx) * tx, my = Math.round((y0 + y1) / 2 / ty) * ty, near = z1 + Math.min(1800, (tall - low) / Math.max(0.12, L.y)), far = z0 - 30, deep = near - far;
      cam.left = -w / 2; cam.right = w / 2; cam.top = h / 2; cam.bottom = -h / 2; cam.near = 0; cam.far = deep; cam.updateProjectionMatrix();
      cam.position.set(0, 0, 0).addScaledVector(X, mx).addScaledVector(Y, my).addScaledVector(L, near); cam.quaternion.setFromRotationMatrix(M.makeBasis(X, Y, L)); cam.updateMatrixWorld();
      SHADE.x.value.set(X.x / w, X.y / w, X.z / w, 0.5 - mx / w); SHADE.y.value.set(-Y.x / h, -Y.y / h, -Y.z / h, 0.5 + my / h); SHADE.z.value.set(-L.x / deep, -L.y / deep, -L.z / deep, near / deep);
      SHADE.size.value.set(w, h, deep, Math.max(tx, ty));
    },
    render() {
      const bg = scene.background, over = scene.overrideMaterial, fn = renderer.getRenderObjectFunction(), clear = renderer.autoClear, thin = renderer.transparent;
      scene.background = null; scene.overrideMaterial = mat; renderer.autoClear = true; renderer.transparent = false; renderer.setRenderObjectFunction(draw); renderer.setRenderTarget(rt);
      try { renderer.render(scene, cam); } finally { scene.background = bg; scene.overrideMaterial = over; renderer.setRenderObjectFunction(fn); renderer.autoClear = clear; renderer.transparent = thin; renderer.setRenderTarget(null); }
    },
    dispose() { rt.dispose(); depth.dispose(); mat.dispose(); }
  };
}
